/**
 * SaveRunner: one-click save / load macros via REAL DOS keys through kernel's own save_game / load_game.
 *
 * Verified kernel path (AGENTS §3.4 / save_test.py / remaster_e2e_test.py):
 *  Town F4 -> command_menu 6 items (`功能` index 5, enabled in town) -> system_menu 4 items
 *  (`環境設定(0) / 儲存檔案(1) / 取出存檔(2) / 結束遊戲(3)`) -> kernel save_game / load_game hook opens 10-slot
 *  menu_handler selector (slot card clicks use InputGate.selectMenuItem(index, 10)) -> confirm `yes_no_prompt`
 *  (`selectMenuItem(0, 2)`).
 *
 * Zero guest RAM writes, zero TS rules. Slot contents come from kernel's own save file; load reads via kernel.
 * Owns its own runToken; physical keys / cancel() immediately stop further key delivery.
 */
import { Key } from '../kernel/boot';
import type { Observer } from '../kernel/observe';
import type { InputGate } from './inputGate';
import type { GameModel } from './model';
import { syncSaves } from '../kernel/saves';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface SaveRunnerState {
  active: boolean;
  phase: 'idle' | 'running' | 'done' | 'cancelled' | 'error';
  kind: string;
  note: string;
  slot: number;
  startedAt: number;
  finishedAt: number;
}

export class SaveRunner {
  private obs: Observer | null = null;
  private runToken = 0;
  private phase: SaveRunnerState['phase'] = 'idle';
  private kind = '';
  private note = '';
  private slot = 9;
  private startedAt = 0;
  private finishedAt = 0;
  private quickSlot = 9; // default slot #10 (index 9), remembered in localStorage
  private stateCache: { at: number; val: SaveRunnerState } | null = null;
  private noSave = false;

  constructor(private input: InputGate, private model: GameModel, private getCi: () => { fsReadFile?: unknown } | null, private onAfterSaveSync?: () => void) {
    try {
      const v = Number(localStorage.getItem('remaster_quick_save_slot'));
      if (Number.isFinite(v) && v >= 0 && v <= 9) this.quickSlot = Math.floor(v);
    } catch { /* ignore */ }
  }

  attachObserver(obs: Observer): void { this.obs = obs; }
  setNoSave(ns: boolean): void { this.noSave = ns; }

  getQuickSlot(): number { return this.quickSlot; }
  setQuickSlot(idx: number): void {
    if (!Number.isFinite(idx) || idx < 0 || idx > 9) return;
    this.quickSlot = Math.floor(idx);
    try { localStorage.setItem('remaster_quick_save_slot', String(this.quickSlot)); } catch { /* ignore */ }
    this.stateCache = null;
  }

  isRunningNow(): boolean { return this.phase === 'running'; }

  getState(): SaveRunnerState {
    const now = Date.now();
    if (this.stateCache && now - this.stateCache.at < 100) return this.stateCache.val;
    const val: SaveRunnerState = {
      active: this.phase === 'running', phase: this.phase, kind: this.kind, note: this.note,
      slot: this.slot, startedAt: this.startedAt, finishedAt: this.finishedAt,
    };
    this.stateCache = { at: now, val };
    return val;
  }

  cancel(): void {
    this.runToken += 1;
    if (this.phase === 'running') {
      this.phase = 'cancelled';
      this.note = '快速存/讀檔已由玩家中止（請檢視目前選單狀態）';
      this.finishedAt = Date.now();
      this.input.cancelMacro();
    }
    this.stateCache = null;
  }

  private snap(maxAgeMs = 60) {
    return this.model.snapshot(maxAgeMs);
  }

  private alive(token: number): boolean {
    return token === this.runToken && this.phase === 'running';
  }

  private async waitUntil(pred: () => boolean, ms: number, token: number): Promise<boolean> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (!this.alive(token)) return false;
      try { if (pred()) return true; } catch { /* retry */ }
      await sleep(50);
    }
    if (!this.alive(token)) return false;
    try { return pred(); } catch { return false; }
  }

  private begin(kind: string, note: string, slotIdx: number): number | null {
    this.cancel();
    if (!this.obs || !this.obs.armed) return null;
    this.phase = 'running';
    this.kind = kind;
    this.note = note;
    this.slot = slotIdx;
    this.startedAt = Date.now();
    this.finishedAt = 0;
    this.stateCache = null;
    return this.runToken;
  }

  private finish(token: number, ok: boolean, note: string): boolean {
    if (!this.alive(token)) return false;
    this.phase = ok ? 'done' : 'error';
    this.note = note;
    this.finishedAt = Date.now();
    this.stateCache = null;
    return ok;
  }

  /** Return cleanly to town street free state using at most bounded verified ESCs (never during boxes/yes-no). */
  private async ensureTownStreet(token: number): Promise<boolean> {
    for (let i = 0; i < 14 && this.alive(token); i++) {
      const s = this.snap(50);
      if (s.scene === 'port' && s.waitState.townFree && !s.menu.open && !s.saveLoad && !s.yesNoPrompt && !s.waitState.boxWaiting) return true;
      if (s.saveLoad || s.yesNoPrompt || s.waitState.boxWaiting || s.waitState.listWaiting) {
        this.note = '目前有對話框/存讀檔窗/提示框未關閉，請先處理完畢';
        this.stateCache = null;
        return false;
      }
      if (s.menu.open && s.menuHandlerOnStack) {
        await this.input.tapKey(Key.ESC, 70);
        await this.waitUntil(() => !this.snap(40).menu.open || this.snap(40).waitState.townFree, 3500, token);
        await sleep(250);
        continue;
      }
      await sleep(250);
    }
    const s = this.snap(50);
    return s.scene === 'port' && s.waitState.townFree && !s.menu.open;
  }

  async quickSaveToSlot(slotIdx: number): Promise<boolean> {
    if (this.phase === 'running') return false;
    const slot = Math.max(0, Math.min(9, Math.floor(slotIdx)));
    this.setQuickSlot(slot);
    const token = this.begin('quickSave', `準備快速存檔到槽 #${slot + 1}…`, slot);
    if (token === null) return false;

    const okTown = await this.ensureTownStreet(token);
    if (!okTown || !this.alive(token)) {
      return this.finish(token, false, this.note || '請在城鎮自由走動狀態下使用快速存檔');
    }

    const hits0 = this.obs ? this.obs.hookHits('save_game') : 0;
    this.note = `快速存檔：開啟系統功能（槽 #${slot + 1}）…`;
    this.stateCache = null;
    await this.input.tapKey(Key.F4, 90);
    const cmdOk = await this.waitUntil(() => this.input.isMenuLoopActiveNow() && this.input.readMenuLoopCountNow() === 6, 8000, token);
    if (!cmdOk) return this.finish(token, false, '未能打開 F4 指令菜單，快速存檔中止');

    await this.input.selectMenuItem(5, 6); // 功能
    const sysOk = await this.waitUntil(() => {
      if (!this.input.isMenuLoopActiveNow() || this.input.readMenuLoopCountNow() !== 4) return false;
      const its = this.snap(40).menu.items.map((t) => t.replace(/\s+/g, ''));
      return its.some((t) => t.includes('環境') || t.includes('儲存'));
    }, 10000, token);
    if (!sysOk) return this.finish(token, false, '未能打開系統功能 4 項菜單，快速存檔中止');

    await this.input.selectMenuItem(1, 4); // 儲存檔案
    const listOk = await this.waitUntil(() => {
      const sl = this.snap(40).saveLoad;
      return !!(sl && sl.stage === 'list' && sl.ready) || !!(this.obs && this.obs.hookHits('save_game') > hits0);
    }, 15000, token);
    if (!listOk) return this.finish(token, false, '未能進入存檔槽列表');
    await this.waitUntil(() => {
      const sl = this.snap(40).saveLoad;
      return !!(sl && sl.stage === 'list' && sl.ready);
    }, 10000, token);

    this.note = `正在選擇槽 #${slot + 1}…`;
    this.stateCache = null;
    await this.input.selectMenuItem(slot, 10);
    const confOk = await this.waitUntil(() => {
      const sl = this.snap(40).saveLoad;
      return sl ? sl.stage === 'confirm' : false;
    }, 12000, token);
    if (!confOk) return this.finish(token, false, '存檔確認框未出現，請檢視畫面');

    await this.input.selectMenuItem(0, 2); // 是 -> kernel writes KOUKAI2.DAT itself
    this.note = `等待內核寫入槽 #${slot + 1}…`;
    this.stateCache = null;
    await this.waitUntil(() => {
      const s = this.snap(40);
      if (s.saveLoad) return false;
      return (s.menu.open && s.menu.count === 4 && this.input.isMenuLoopActiveNow()) || s.waitState.townFree;
    }, 25000, token);
    // Give DOSBox host file buffer a moment to flush (saves.ts watcher also watches stability)
    await sleep(700);

    if (!this.noSave && this.getCi()) {
      try { await syncSaves(this.getCi(), ['KOUKAI2.DAT']); } catch { /* ignore */ }
      this.onAfterSaveSync?.();
    }

    // Close residual menus back to town street (only when clean menus, never boxes)
    for (let i = 0; i < 4 && this.alive(token); i++) {
      const s = this.snap(50);
      if (s.scene === 'port' && s.waitState.townFree && !s.menu.open) break;
      if (s.saveLoad || s.yesNoPrompt || s.waitState.boxWaiting) break;
      if (s.menu.open) {
        await this.input.tapKey(Key.ESC, 70);
        await this.waitUntil(() => {
          const ss = this.snap(40);
          return !ss.menu.open || ss.waitState.townFree || ss.yesNoPrompt || ss.waitState.boxWaiting;
        }, 3500, token);
        await sleep(220);
      } else {
        await sleep(200);
      }
    }
    const ok = this.alive(token);
    return this.finish(token, ok, ok ? `已存檔到槽 #${slot + 1} 並返回城鎮（已同步瀏覽器存檔）` : '存檔流程已中斷');
  }

  async quickLoadFromSlot(slotIdx: number): Promise<boolean> {
    if (this.phase === 'running') return false;
    const slot = Math.max(0, Math.min(9, Math.floor(slotIdx)));
    this.setQuickSlot(slot);
    const token = this.begin('quickLoad', `準備快速讀取槽 #${slot + 1}…`, slot);
    if (token === null) return false;

    const okTown = await this.ensureTownStreet(token);
    if (!okTown || !this.alive(token)) {
      return this.finish(token, false, this.note || '請在城鎮自由走動狀態下使用快速讀檔');
    }

    await this.input.tapKey(Key.F4, 90);
    const cmdOk = await this.waitUntil(() => this.input.isMenuLoopActiveNow() && this.input.readMenuLoopCountNow() === 6, 8000, token);
    if (!cmdOk) return this.finish(token, false, '未能打開 F4 指令菜單，快速讀檔中止');

    await this.input.selectMenuItem(5, 6); // 功能
    const sysOk = await this.waitUntil(() => {
      if (!this.input.isMenuLoopActiveNow() || this.input.readMenuLoopCountNow() !== 4) return false;
      const its = this.snap(40).menu.items.map((t) => t.replace(/\s+/g, ''));
      return its.some((t) => t.includes('環境') || t.includes('取出'));
    }, 10000, token);
    if (!sysOk) return this.finish(token, false, '未能打開系統功能 4 項菜單，快速讀檔中止');

    await this.input.selectMenuItem(2, 4); // 取出存檔
    await this.waitUntil(() => {
      const sl = this.snap(40).saveLoad;
      return !!(sl && sl.stage === 'list' && sl.ready);
    }, 15000, token);
    const sl = this.snap(40).saveLoad;
    if (!sl || sl.stage !== 'list') return this.finish(token, false, '未能進入讀檔槽列表');

    await this.input.selectMenuItem(slot, 10);
    const confOk = await this.waitUntil(() => {
      const s2 = this.snap(40).saveLoad;
      return !!(s2 && (s2.stage === 'confirm' || s2.stage === 'empty_notice'));
    }, 12000, token);
    if (!confOk) return this.finish(token, false, '讀檔確認框未出現');
    if (this.snap(40).saveLoad?.stage === 'empty_notice') {
      await this.input.tapKey(Key.ENTER, 70);
      await sleep(400);
      return this.finish(token, false, `槽 #${slot + 1} 是空存檔槽，無法讀取`);
    }

    await this.input.selectMenuItem(0, 2); // 是 -> kernel load_game executes and returns to loaded scene
    this.note = `正在載入槽 #${slot + 1}（原版內核讀檔中）…`;
    this.stateCache = null;
    await this.waitUntil(() => {
      const s = this.snap(50);
      return !s.saveLoad && (s.scene === 'port' || s.scene === 'sea') && s.hud.initialized && !s.sessionEnd;
    }, 30000, token);
    await sleep(800);
    const sEnd = this.snap(50);
    const ok = this.alive(token) && !sEnd.saveLoad && (sEnd.scene === 'port' || sEnd.scene === 'sea');
    return this.finish(token, ok, ok ? `已讀取槽 #${slot + 1}：${sEnd.hud.portIndex === 0xff ? '海上' : sEnd.hud.portName} · ${sEnd.hud.year}/${sEnd.hud.month}/${sEnd.hud.day}` : '讀檔未完成');
  }
}
