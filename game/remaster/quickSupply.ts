/**
 * Quick port supply (快速補給：水食 1:1 拉齊 + 百分比四檔快捷輸入).
 *
 * User-decided semantics (2026-12-23):
 *  - Presets 25% / 50% / 75% / 100% (均衡裝滿), scope default all ships in fleet (or flagship only).
 *  - INCREASE ONLY — never unloads. Target barrel count T_target per ship is raised UP so it is at
 *    least current water AND current food (capped by physical 1:1 hold ceiling T_max), so both water
 *    and food move together toward a common higher 1:1 target instead of skipping the higher stock.
 *  - Food first, then water: food is bought first (it costs gold and can be capped by money); then free
 *    water is raised to match the food level actually achieved whenever water isn't already higher.
 *  - ZERO guest memory writes. Everything runs via real confirmed keys on the original DOS supply
 *    grid (1FD9:80A1, character_select 4-col menu_handler) and numeric keypad (0000:592A / 5597).
 *
 * Machine-code facts used (all verified by disassembly, never approximated as rules in TS):
 *  - Supply grid columns: 0=水, 1=食物, 2=資材, 3=砲彈; cell = row*4 + col. Row's ship slot is
 *    u8(DG[0x538] + 2*row) (from list_fleet_ships). Bottom 4 cells (index >= mc-4) toggle 裝上/卸下
 *    and are NEVER touched by this controller.
 *  - Buy function 1FD9:7CF3 lcalls 0000:592A at 7E20 -> stack return address '1FD9:7E25' (caller CS 1FD9). Unload
 *    7E86's numpad returns at '0000:7F2B' instead — we ONLY type quantities on '0000:7E25' numpads.
 *  - Numpad max limit is also stored by 5597 at DGROUP u32 0xBAF2 (low/high written at 55C5/55C8).
 *    Numpad starts from 0 and enforces 0 <= input <= max itself.
 *  - Stock records: fleet_record (DG + 0x52D4 + slot*30): u16 +0 waterRaw (÷10 = 桶), +2 foodRaw (÷10),
 *    +4 資材, +6 砲彈; +0xC..+0x16 five u16 goods amounts with u8 goods IDs at +0x16..+0x1B (0xFF empty).
 *    Hold usage (0000:5D36) = water + food + 資材 + 砲彈 + goodsAmounts; capacity u16(shipModel+0x14).
 */
import { Key } from '../kernel/boot';
import type { Observer } from '../kernel/observe';
import type { InputGate } from './inputGate';
import type { ModelSnapshot } from './model';

function u16(b: ArrayLike<number>, o: number): number {
  return (b[o] | (b[o + 1] << 8)) >>> 0;
}

function u32(b: ArrayLike<number>, o: number): number {
  return ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface QuickSupplySummary {
  row: number;
  slot: number;
  waterBefore: number;
  foodBefore: number;
  waterAfter: number;
  foodAfter: number;
  aligned: boolean;
}

export interface QuickSupplySnapshot {
  active: boolean;
  phase: 'idle' | 'running' | 'done' | 'cancelled' | 'error';
  contextOpen: boolean;
  contextInDos: boolean;
  pct: number;
  scope: 'all' | 'flagship';
  currentIdx: number;
  totalCount: number;
  note: string;
  lastMoneyDelta: number | null;
  summaries: QuickSupplySummary[];
  finishedAt: number;
}

export class QuickSupply {
  private input: InputGate;
  private getSnap: () => ModelSnapshot;
  private obs: Observer | null = null;
  private promptTexts: Array<{ seq: number; text: string; at: number }> = [];
  private promptSeq = 0;

  private runToken = 0;
  private active = false;
  private phase: QuickSupplySnapshot['phase'] = 'idle';
  private pct = 100;
  private scope: 'all' | 'flagship' = 'all';
  private currentIdx = 0;
  private totalCount = 0;
  private note = '';
  private lastMoneyDelta: number | null = null;
  private summaries: QuickSupplySummary[] = [];
  private finishedAt = 0;

  constructor(input: InputGate, getSnap: () => ModelSnapshot) {
    this.input = input;
    this.getSnap = getSnap;
  }

  attachObserver(obs: Observer): void {
    if (this.obs === obs) return;
    this.obs = obs;
    obs.on((e) => {
      const t = (e as { text?: unknown }).text;
      if (e.kind === 'text' && typeof t === 'string' && t.trim()) {
        this.promptSeq += 1;
        this.promptTexts.push({ seq: this.promptSeq, text: t, at: Date.now() });
        if (this.promptTexts.length > 40) this.promptTexts.splice(0, this.promptTexts.length - 40);
      }
    });
  }

  /** Pure field read (NEVER calls getSnapshot/model.snapshot) so model.numpadOverlayProbe cannot recurse. */
  isRunningNow(): boolean {
    return this.active && this.phase === 'running';
  }

  cancel(): void {
    this.runToken += 1;
    if (this.active) {
      this.active = false;
      this.phase = 'cancelled';
      this.note = '已中止快速補給（已裝船部分保留，未執行部分不再敲鍵）';
    }
  }

  private isInSupplyFunction(): boolean {
    if (this.portIndex() === 0xff) return false;
    return this.hasStackReturnSegRange(0x1fd9, 0x80a1, 0x81a4);
  }

  private qsCtxInSupplyFn = false;
  private qsCtxCheckAt = 0;

  getSnapshot(): QuickSupplySnapshot {
    const now = performance.now();
    if (this.qsCtxCheckAt === 0 || now - this.qsCtxCheckAt >= 120 || this.active) {
      this.qsCtxCheckAt = now;
      this.qsCtxInSupplyFn = this.isInSupplyFunction();
    }
    const inSupplyFn = this.qsCtxInSupplyFn;
    const s = this.getSnap();
    const onHarborTop = s.scene === 'harbor' && s.menu.open && s.menu.count === 3;
    return {
      active: this.active,
      phase: this.phase,
      contextOpen: this.active || inSupplyFn || onHarborTop,
      contextInDos: inSupplyFn,
      pct: this.pct,
      scope: this.scope,
      currentIdx: this.currentIdx,
      totalCount: this.totalCount,
      note: this.note,
      lastMoneyDelta: this.lastMoneyDelta,
      summaries: this.summaries,
      finishedAt: this.finishedAt,
    };
  }

  private portIndex(): number {
    const obs = this.obs;
    if (!obs || !obs.armed) return 0xff;
    return obs.readDgroupU8(0xcae);
  }

  private menuCount(): number {
    const obs = this.obs;
    if (!obs || !obs.armed) return 0;
    return obs.readDgroupU16(0xa158);
  }

  private cursorLive(): number {
    const obs = this.obs;
    if (!obs || !obs.armed) return -1;
    return obs.readDgroupU16(0xa160);
  }

  private menuOnStack(): boolean {
    const obs = this.obs;
    if (!obs || !obs.armed) return false;
    const st = obs.stack();
    for (let i = 0; i < Math.min(st.length, 40); i++) {
      const [ss, os] = st[i].split(':');
      if (parseInt(ss, 16) === 0x0fea) {
        const off = parseInt(os, 16);
        if (off >= 0x3ee0 && off < 0x44c4) return true;
      }
    }
    return false;
  }

  private isNumpadOpen(): boolean {
    const obs = this.obs;
    if (!obs || !obs.armed) return false;
    const st = obs.stack();
    for (let i = 0; i < Math.min(st.length, 30); i++) {
      const [ss, os] = st[i].split(':');
      if (parseInt(ss, 16) === 0) {
        const off = parseInt(os, 16);
        if (off >= 0x5597 && off < 0x592a) return true;
      }
    }
    return false;
  }

  private hasStackReturn(seg: number, off: number): boolean {
    const obs = this.obs;
    if (!obs || !obs.armed) return false;
    const st = obs.stack();
    for (let i = 0; i < Math.min(st.length, 40); i++) {
      const [ss, os] = st[i].split(':');
      if (parseInt(ss, 16) === seg && parseInt(os, 16) === off) return true;
    }
    return false;
  }

  /** Supply grid = harbor supply fn 80A1..81A4 on stack, menu_handler active, 4-col grid not numpad. */
  isSupplyGridNow(): boolean {
    if (this.portIndex() === 0xff) return false;
    const mc = this.menuCount();
    if (mc < 8 || mc > 48 || mc % 4 !== 0) return false;
    if (!this.menuOnStack() || this.isNumpadOpen()) return false;
    return this.hasStackReturnSegRange(0x1fd9, 0x80a1, 0x81a4);
  }

  private hasStackReturnSegRange(seg: number, a: number, b: number): boolean {
    const obs = this.obs;
    if (!obs || !obs.armed) return false;
    const st = obs.stack();
    for (let i = 0; i < Math.min(st.length, 40); i++) {
      const [ss, os] = st[i].split(':');
      if (parseInt(ss, 16) === seg) {
        const off = parseInt(os, 16);
        if (off >= a && off < b) return true;
      }
    }
    return false;
  }

  private supplySlotForRow(row: number): number {
    const obs = this.obs!;
    const b = obs.readDgroup(0x538 + row * 2, 2);
    return b.length === 2 ? b[0] : -1;
  }

  private readShipSupply(slot: number) {
    const obs = this.obs!;
    const fpB = obs.readDgroup(0xc2d4, 2);
    const fleetPtr = fpB.length === 2 ? u16(fpB, 0) : 0x2e76;
    const sr = obs.readDgroup(fleetPtr + 0x2b + 9 * slot, 9);
    const modelIdx = sr.length === 9 ? sr[7] : 0;
    const mRec = obs.readDgroup(0x5892 + modelIdx * 22, 22);
    const cap = mRec.length === 22 ? u16(mRec, 0x14) : 0;
    const fr = obs.readDgroup(0x52d4 + slot * 30, 30);
    const waterRaw = fr.length === 30 ? u16(fr, 0) : 0;
    const foodRaw = fr.length === 30 ? u16(fr, 2) : 0;
    const lumber = fr.length === 30 ? u16(fr, 4) : 0;
    const ammo = fr.length === 30 ? u16(fr, 6) : 0;
    let goods = 0;
    for (let i = 0; i < 5; i++) {
      if (fr.length === 30 && fr[0x16 + i] !== 0xff) goods += u16(fr, 0x0c + 2 * i);
    }
    const water = Math.floor(waterRaw / 10);
    const food = Math.floor(foodRaw / 10);
    const baseUsed = lumber + ammo + goods;
    const tMax = Math.max(0, Math.floor((cap - baseUsed) / 2));
    const shipName = (mRec.length >= 13 ? obs.decodeKoeiTw(mRec.subarray(0, 13)) : '').replace(/\s+/g, '');
    return { slot, water, food, lumber, ammo, goods, baseUsed, cap, tMax, shipName: shipName || `船位${slot}` };
  }

  private readMoney(): number {
    const obs = this.obs!;
    const b = obs.readDgroup(0x12ae, 4);
    return b.length === 4 ? u32(b, 0) : 0;
  }

  private readNumpadMax(): number | null {
    const obs = this.obs;
    if (!obs) return null;
    const b = obs.readDgroup(0xbaf2, 4);
    if (b.length !== 4) return null;
    const v = u32(b, 0);
    return v <= 1000000 ? v : null;
  }

  private readPromptMaxAfter(seqAfter: number): number | null {
    for (let i = this.promptTexts.length - 1; i >= 0; i--) {
      const p = this.promptTexts[i];
      if (p.seq <= seqAfter) break;
      if (Date.now() - p.at > 12_000) continue;
      const s = p.text.replace(/\s+/g, '');
      if (s.includes('取多少') || s.includes('裝多少') || s.includes('装多少')) {
        const m = s.match(/0-(\d+)/);
        if (m) return parseInt(m[1], 10);
      }
    }
    return null;
  }

  private async waitUntil(pred: () => boolean, ms: number, token: number): Promise<boolean> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (token !== this.runToken) return false;
      try {
        if (pred()) return true;
      } catch {
        // transient read race
      }
      await sleep(100);
    }
    return false;
  }

  private gridDist(a: number, b: number): number {
    return Math.abs((a % 4) - (b % 4)) + Math.abs(Math.floor(a / 4) - Math.floor(b / 4));
  }

  /** Move cursor to exact 4-column grid cell via confirmed arrow keys with live readback. */
  private async moveGridCursor(targetIdx: number, mc: number, token: number): Promise<boolean> {
    for (let step = 0; step < 36; step++) {
      if (token !== this.runToken) return false;
      const cur = this.cursorLive();
      if (cur === targetIdx) {
        await sleep(140);
        if (token !== this.runToken) return false;
        if (this.cursorLive() === targetIdx && this.menuOnStack()) return true;
      }
      if (cur < 0 || cur >= mc) {
        if (!(await this.waitUntil(() => this.menuOnStack() && this.cursorLive() >= 0 && this.cursorLive() < mc, 3000, token))) return false;
        continue;
      }
      const curD = this.gridDist(cur, targetIdx);
      const cands: Array<[number, number, number]> = [
        [Key.LEFT, -1, 0], [Key.RIGHT, 1, 0], [Key.UP, 0, -1], [Key.DOWN, 0, 1],
      ];
      cands.sort((x, y) => {
        const nx1 = ((cur % 4) + x[1] + 4) % 4, ny1 = Math.floor(cur / 4) + x[2];
        const nx2 = ((cur % 4) + y[1] + 4) % 4, ny2 = Math.floor(cur / 4) + y[2];
        const d1 = Math.abs(nx1 - (targetIdx % 4)) + Math.abs(ny1 - Math.floor(targetIdx / 4));
        const d2 = Math.abs(nx2 - (targetIdx % 4)) + Math.abs(ny2 - Math.floor(targetIdx / 4));
        return d1 - d2;
      });
      let improved = false;
      for (const [key] of cands) {
        if (token !== this.runToken) return false;
        await this.input.tapConfirmed(key, undefined, 210);
        const after = this.cursorLive();
        if (after >= 0 && after < mc && this.gridDist(after, targetIdx) < curD) {
          improved = true;
          break;
        }
      }
      if (!improved) return false;
    }
    return this.cursorLive() === targetIdx;
  }

  /** Open one grid cell, verify buy numpad ('0000:7E25'), type exact quantity and confirm. */
  private async execCellInput(row: number, col: number, qty: number, mc: number, token: number): Promise<'ok' | 'safety_abort' | 'fail'> {
    if (token !== this.runToken || !this.isSupplyGridNow()) return 'fail';
    const cell = row * 4 + col;
    const moved = await this.moveGridCursor(cell, mc, token);
    if (!moved || token !== this.runToken || !this.isSupplyGridNow()) return 'fail';
    if (this.cursorLive() !== cell) return 'fail'; // never press Enter on the wrong item column!

    const seqBefore = this.promptSeq;
    await this.input.tapConfirmed(Key.ENTER, undefined, 300);

    const opened = await this.waitUntil(() => this.isNumpadOpen(), 8000, token);
    if (!opened || token !== this.runToken) return 'fail';
    await sleep(240); // let prompt print_str event arrive

    // HARD SAFETY: only type quantities on 7CF3 buy numpad (caller 1FD9:7E25 on stack), never on unload 1FD9:7F2B.
    if (!this.hasStackReturn(0x1fd9, 0x7e25)) {
      this.note = '偵測到非「裝上」購買鍵盤，已輸入 0 安全退出，未做任何裝卸';
      await this.typeZeroAndExitNumpad(token);
      return 'safety_abort';
    }

    const maxRam = this.readNumpadMax();
    const maxPrompt = this.readPromptMaxAfter(seqBefore);
    let maxAllowed: number | null = maxRam;
    if (maxAllowed === null || (maxAllowed === 0 && maxPrompt !== null && maxPrompt > 0)) {
      maxAllowed = maxPrompt;
    } else if (maxPrompt !== null) {
      maxAllowed = Math.min(maxAllowed, maxPrompt);
    }

    const finalQty = Math.max(0, maxAllowed !== null ? Math.min(qty, maxAllowed) : qty);
    const ok = await this.input.numpadFillAndConfirm(finalQty, () => token === this.runToken && this.isNumpadOpen());
    if (token !== this.runToken) return 'fail';
    const closed = await this.waitUntil(() => !this.isNumpadOpen(), 6000, token);
    if (!closed || !ok) {
      if (this.isNumpadOpen()) await this.typeZeroAndExitNumpad(token);
      this.note = '輸入超出內核上限被拒絕，已以安全值退出該格';
      return 'fail';
    }
    await this.waitUntil(() => this.isSupplyGridNow(), 8000, token);
    return (token === this.runToken && this.isSupplyGridNow()) ? 'ok' : 'fail';
  }

  private async typeZeroAndExitNumpad(token: number): Promise<void> {
    if (token !== this.runToken || !this.isNumpadOpen()) return;
    await this.input.numpadZeroExit();
    await this.waitUntil(() => !this.isNumpadOpen(), 5000, token);
  }

  async run(pct: number, scope: 'all' | 'flagship'): Promise<boolean> {
    this.cancel();
    const token = this.runToken;
    this.pct = pct;
    this.scope = scope;
    this.summaries = [];
    this.lastMoneyDelta = null;
    this.currentIdx = 0;
    this.totalCount = 0;

    const obs = this.obs;
    if (!obs || !obs.armed || obs.exeBase <= 0) {
      this.phase = 'error';
      this.note = '觀測橋尚未就緒';
      return false;
    }

    this.active = true;
    this.phase = 'running';
    this.note = '正在打開港口補給畫面…';

    if (!this.isSupplyGridNow()) {
      // On harbor top menu (3 items: 出航/補給/船塢) -> real menu select 補給 (index 1)
      if (this.menuCount() === 3 && this.menuOnStack() && this.getSnap().scene === 'harbor') {
        await this.input.selectMenuItem(1, 3);
        if (token !== this.runToken) return false;
      }
      const okOpen = await this.waitUntil(() => this.isSupplyGridNow(), 12_000, token);
      if (!okOpen || token !== this.runToken) {
        if (token === this.runToken) {
          this.active = false;
          this.phase = 'error';
          this.note = '未能進入補給格窗（請先從港菜單進入「補給」，或確認在港頂菜單）';
        }
        return false;
      }
    }

    const mc = this.menuCount();
    const nRows = (mc - 4) >> 2;
    if (nRows < 1 || nRows > 10) {
      this.active = false;
      this.phase = 'error';
      this.note = `補給網格列數異常（mc=${mc}）`;
      return false;
    }

    const rows: number[] = [];
    if (scope === 'flagship') rows.push(0);
    else for (let r = 0; r < nRows; r++) rows.push(r);

    this.totalCount = rows.length;
    const moneyBefore = this.readMoney();

    for (let i = 0; i < rows.length; i++) {
      if (token !== this.runToken) return false;
      if (!this.isSupplyGridNow()) {
        // Give a brief grace window in case a box / redraw sits on stack; otherwise treat as player interrupt
        const back = await this.waitUntil(() => this.isSupplyGridNow() || token !== this.runToken, 4000, token);
        if (!back || token !== this.runToken || !this.isSupplyGridNow()) {
          this.active = false;
          this.phase = token === this.runToken ? 'cancelled' : this.phase;
          this.note = '補給畫面狀態改變（可能被手動操作切換），快速補給已中止';
          return false;
        }
      }

      this.currentIdx = i + 1;
      const row = rows[i];
      const slot = this.supplySlotForRow(row);
      if (slot < 0 || slot > 9) continue;
      const info0 = this.readShipSupply(slot);

      // User rule: only increase; raise target UP so it >= current water AND current food, capped by 1:1 hold ceiling tMax
      const tIdeal = Math.floor((info0.tMax * pct) / 100);
      const tTarget = Math.min(info0.tMax, Math.max(tIdeal, info0.water, info0.food));
      const addFood = Math.max(0, tTarget - info0.food);

      this.note = `${info0.shipName}：食物目標補至約 ${tTarget} 桶（現水 ${info0.water} / 現食 ${info0.food}，均衡上限 ${info0.tMax}）`;
      // 1. Buy food first (col 1)
      if (addFood > 0) {
        const rF = await this.execCellInput(row, 1, addFood, mc, token);
        if (token !== this.runToken) return false;
        if (rF === 'safety_abort') {
          this.active = false;
          this.phase = 'error';
          return false;
        }
      }

      const infoMid = this.readShipSupply(slot);
      // 2. Align free water to the food level actually achieved (increase-only, never unload):
      // when foodAfter >= curW, water is raised to exactly foodAfter -> strict 1:1!
      const waterTarget = infoMid.food >= infoMid.water ? infoMid.food : infoMid.water;
      const addWater = Math.max(0, waterTarget - infoMid.water);

      this.note = `${info0.shipName}：食物現為 ${infoMid.food} 桶，補水至對齊（加 ${addWater} 桶）`;
      if (addWater > 0) {
        const rW = await this.execCellInput(row, 0, addWater, mc, token);
        if (token !== this.runToken) return false;
        if (rW === 'safety_abort') {
          this.active = false;
          this.phase = 'error';
          return false;
        }
      }

      const infoEnd = this.readShipSupply(slot);
      const sum = {
        row,
        slot,
        waterBefore: info0.water,
        foodBefore: info0.food,
        waterAfter: infoEnd.water,
        foodAfter: infoEnd.food,
        aligned: infoEnd.water === infoEnd.food,
      };
      this.summaries.push(sum);
      const tag = sum.aligned ? '1:1 已拉齊' : '（原水較高或受金幣/艙位限制）';
      this.note = `${info0.shipName}：水 ${sum.waterBefore}→${sum.waterAfter}，食 ${sum.foodBefore}→${sum.foodAfter} ${tag}`;
    }

    if (token !== this.runToken) return false;
    this.lastMoneyDelta = Math.max(0, moneyBefore - this.readMoney());
    const alignedCount = this.summaries.filter((s) => s.aligned).length;
    this.active = false;
    this.phase = 'done';
    this.finishedAt = Date.now();
    this.note = `完成：${alignedCount}/${this.summaries.length} 艘達到水食 1:1 拉齊，本次共花費 ${this.lastMoneyDelta} 金（水免費）。可核對表格後返回港菜單。`;
    return true;
  }

  /**
   * Fill 資材 (col 2) or 砲彈 (col 3) up to kernel buy limit (or given pct of kernel limit), INCREASE-ONLY.
   * Uses the exact same hard guards as water/food run: buy numpad stack return '1FD9:7E25' only, live max from
   * kernel 0xBAF2/prompt, non-buy keypad => type 0 & abort. Uses dual-hook numpadFillAndConfirm for exact digits.
   */
  async runSupplyColumn(kind: 'ammo' | 'lumber', scope: 'all' | 'flagship' = 'all', pct = 100): Promise<boolean> {
    this.cancel();
    const token = this.runToken;
    const colIdx = kind === 'ammo' ? 3 : 2;
    const kindName = kind === 'ammo' ? '砲彈' : '資材';
    this.pct = pct;
    this.scope = scope;
    this.summaries = [];
    this.lastMoneyDelta = null;
    this.currentIdx = 0;
    this.totalCount = 0;

    const obs = this.obs;
    if (!obs || !obs.armed || obs.exeBase <= 0) {
      this.phase = 'error';
      this.note = '觀測橋尚未就緒';
      return false;
    }
    this.active = true;
    this.phase = 'running';
    this.note = `正在準備補充${kindName}（只增不減，全走「裝上」購買頁）…`;

    if (!this.isSupplyGridNow()) {
      if (this.menuCount() === 3 && this.menuOnStack() && this.getSnap().scene === 'harbor') {
        await this.input.selectMenuItem(1, 3);
        if (token !== this.runToken) return false;
      }
      const okOpen = await this.waitUntil(() => this.isSupplyGridNow(), 12_000, token);
      if (!okOpen || token !== this.runToken) {
        if (token === this.runToken) {
          this.active = false;
          this.phase = 'error';
          this.note = `未能進入補給格窗，${kindName}補充未開始`;
        }
        return false;
      }
    }

    const mc = this.menuCount();
    const nRows = (mc - 4) >> 2;
    if (nRows < 1 || nRows > 10) {
      this.active = false;
      this.phase = 'error';
      this.note = `補給格數異常（mc=${mc}）`;
      return false;
    }
    const rows: number[] = [];
    if (scope === 'flagship') rows.push(0); else for (let r = 0; r < nRows; r++) rows.push(r);
    this.totalCount = rows.length;
    const moneyBefore = this.readMoney();
    let okCells = 0;

    for (let i = 0; i < rows.length; i++) {
      if (token !== this.runToken) return false;
      this.currentIdx = i + 1;
      const row = rows[i];
      this.note = `正在補充第 ${i + 1}/${rows.length} 艘船的${kindName}（列 ${colIdx}）…`;
      const r = await this.execColumnCellFast(row, colIdx, pct, mc, token);
      if (token !== this.runToken) return false;
      if (r === 'safety_abort') {
        this.active = false;
        this.phase = 'error';
        this.lastMoneyDelta = Math.max(0, moneyBefore - this.readMoney());
        return false;
      }
      if (r === 'ok') okCells++;
    }

    this.lastMoneyDelta = Math.max(0, moneyBefore - this.readMoney());
    this.active = false;
    this.phase = 'done';
    this.finishedAt = Date.now();
    this.note = `完成${kindName}補充（${okCells}/${rows.length} 格已處理），共花費 ${this.lastMoneyDelta} 金（由內核計價與扣款）。`;
    return true;
  }

  private async execColumnCellFast(row: number, col: number, pct: number, mc: number, token: number): Promise<'ok' | 'safety_abort' | 'fail'> {
    if (token !== this.runToken || !this.isSupplyGridNow()) return 'fail';
    const cell = row * 4 + col;
    const moved = await this.moveGridCursor(cell, mc, token);
    if (!moved || token !== this.runToken || !this.isSupplyGridNow() || this.cursorLive() !== cell) return 'fail';

    await this.input.tapConfirmed(Key.ENTER, undefined, 260);
    const opened = await this.waitUntil(() => this.isNumpadOpen(), 8000, token);
    if (!opened || token !== this.runToken) return 'fail';
    await sleep(240);

    if (!this.hasStackReturn(0x1fd9, 0x7e25)) {
      this.note = '偵測到非「裝上」購買鍵盤，已輸入 0 安全退出，未做任何裝卸';
      await this.typeZeroAndExitNumpad(token);
      return 'safety_abort';
    }

    const maxRam = this.readNumpadMax() ?? 0;
    const finalQty = pct >= 100 ? maxRam : Math.max(0, Math.min(maxRam, Math.floor((maxRam * pct) / 100)));
    if (finalQty <= 0) {
      await this.input.numpadZeroExit();
      await this.waitUntil(() => !this.isNumpadOpen(), 6000, token);
      await this.waitUntil(() => this.isSupplyGridNow(), 6000, token);
      return (token === this.runToken && this.isSupplyGridNow()) ? 'ok' : 'fail';
    }
    const ok = await this.input.numpadFillAndConfirm(finalQty, () => token === this.runToken && this.isNumpadOpen());
    if (token !== this.runToken) return 'fail';
    const closed = await this.waitUntil(() => !this.isNumpadOpen(), 6000, token);
    if (!closed || !ok) {
      if (this.isNumpadOpen()) await this.typeZeroAndExitNumpad(token);
      return 'fail';
    }
    await this.waitUntil(() => this.isSupplyGridNow(), 8000, token);
    return (token === this.runToken && this.isSupplyGridNow()) ? 'ok' : 'fail';
  }
}
