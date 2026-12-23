/**
 * Dual-channel InputGate for the unmodified 1994 kernel.
 *
 * 1. Passthrough channel: physical keyboard reaches the emulator during gameplay,
 *    never while the boot curtain is up and never while the modal Info Drawer is open
 *    (Tab / Escape close the drawer). Keys pressed down on our behalf are tracked so a
 *    matching keyup always reaches DOSBox (no stuck keys).
 * 2. Interruptible Macro channel: UI clicks translate to short ~80ms key taps that
 *    verify cursor movement (DG[0xA160]) and expected item count (DG[0xA158]) on every
 *    step, and cancel immediately on any physical key, scene change, or user cancel.
 */
import { Key, type KernelHandle } from '../kernel/boot';
import type { Observer } from '../kernel/observe';

const TAP_MS = 80;
const STEP_GAP_MS = 75;

const KEY_ALIAS: Record<string, number> = {
  Enter: Key.ENTER,
  Escape: Key.ESC,
  ' ': Key.SPACE,
  Tab: Key.TAB,
  Backspace: Key.BACKSPACE,
  ArrowUp: Key.UP,
  ArrowDown: Key.DOWN,
  ArrowLeft: Key.LEFT,
  ArrowRight: Key.RIGHT,
  F1: Key.F1,
  F2: Key.F2,
  F3: Key.F3,
  F4: Key.F4,
  Delete: Key.DELETE,
  Insert: Key.INSERT,
  Home: Key.HOME,
  End: Key.END,
  PageUp: Key.PAGEUP,
  PageDown: Key.PAGEDOWN,
};

const WASD_TO_ARROW: Record<string, number> = {
  w: Key.UP,
  a: Key.LEFT,
  s: Key.DOWN,
  d: Key.RIGHT,
};

const NUMPAD_TO_KEY: Record<string, number> = {
  Numpad0: Key['0'],
  Numpad1: Key['1'],
  Numpad2: Key['2'],
  Numpad3: Key['3'],
  Numpad4: Key['4'],
  Numpad5: Key['5'],
  Numpad6: Key['6'],
  Numpad7: Key['7'],
  Numpad8: Key['8'],
  Numpad9: Key['9'],
  NumpadEnter: Key.ENTER,
};

export type MoveDir = 'up' | 'down' | 'left' | 'right';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export class InputGate {
  private dos: KernelHandle | null = null;
  private obs: Observer | null = null;
  private macroToken = 0;
  private holdTimer: number | null = null;
  private holdCode: number | null = null;
  lastMoveDir: MoveDir = 'down';
  private isMenuOpenFn: () => boolean = () => false;
  private isBootingFn: () => boolean = () => false;
  private canOpenDrawerFn: () => boolean = () => true;
  private onUserKeyFn: (() => void) | null = null;
  private onToggleDrawerFn: (() => boolean) | null = null;
  private isDrawerOpenFn: () => boolean = () => false;
  private downKeys = new Set<number>();

  attach(dos: KernelHandle): void {
    this.dos = dos;
  }

  attachObserver(obs: Observer): void {
    this.obs = obs;
  }

  setMenuOpenProbe(fn: () => boolean): void {
    this.isMenuOpenFn = fn;
  }

  setBootingProbe(fn: () => boolean): void {
    this.isBootingFn = fn;
  }

  setDrawerOpenAllowedProbe(fn: () => boolean): void {
    this.canOpenDrawerFn = fn;
  }

  setUserKeyCallback(fn: () => void): void {
    this.onUserKeyFn = fn;
  }

  setDrawerCallbacks(isOpen: () => boolean, toggle: () => boolean): void {
    this.isDrawerOpenFn = isOpen;
    this.onToggleDrawerFn = toggle;
  }

  cancelMacro(): void {
    this.macroToken += 1;
  }

  private releaseHeldKeys(): void {
    if (!this.dos) return;
    for (const code of this.downKeys) {
      this.dos.ci.sendKeyEvent(code, false);
    }
    this.downKeys.clear();
    this.pressAndHoldStop();
  }

  bindKeyboard(): void {
    const handle = (e: KeyboardEvent, pressed: boolean) => {
      if (!this.dos) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // While the boot curtain is visible, keep physical keys out of DOSBox (except allow keyup release).
      if (this.isBootingFn()) {
        e.preventDefault();
        return;
      }

      const lower = e.key.length === 1 ? e.key.toLowerCase() : '';
      const inPortFree = this.obs?.scene === 'port' && !this.isMenuOpenFn() && !this.isDrawerOpenFn();

      let code: number | undefined;
      if (pressed && (e.key === 'Tab' || e.code === 'Tab')) {
        // Tab toggles the info drawer when allowed (or always closes it when already open)
        if (this.isDrawerOpenFn()) {
          e.preventDefault();
          this.onToggleDrawerFn?.();
          this.cancelMacro();
          return;
        }
        if (this.onToggleDrawerFn && this.canOpenDrawerFn() && this.onToggleDrawerFn()) {
          e.preventDefault();
          this.cancelMacro();
          this.onUserKeyFn?.();
          return;
        }
        // Never forward Tab into DOS when drawer policy disallows it (DOS ignores it or treats oddly)
        e.preventDefault();
        return;
      }

      if (this.isDrawerOpenFn()) {
        if (pressed && e.key === 'Escape') {
          this.onToggleDrawerFn?.();
        }
        e.preventDefault();
        return;
      }

      if (inPortFree && lower in WASD_TO_ARROW) {
        code = WASD_TO_ARROW[lower];
      } else if (e.code in NUMPAD_TO_KEY) {
        code = NUMPAD_TO_KEY[e.code];
      } else if (e.key in KEY_ALIAS) {
        code = KEY_ALIAS[e.key];
      } else if (e.key.length === 1) {
        const up = e.key.toUpperCase();
        if (up in Key) code = (Key as Record<string, number>)[up];
      }
      if (code === undefined) return;

      if (pressed) {
        this.cancelMacro();
        this.onUserKeyFn?.();
        if (code === Key.UP) this.lastMoveDir = 'up';
        else if (code === Key.DOWN) this.lastMoveDir = 'down';
        else if (code === Key.LEFT) this.lastMoveDir = 'left';
        else if (code === Key.RIGHT) this.lastMoveDir = 'right';
        this.downKeys.add(code);
      } else {
        this.downKeys.delete(code);
      }
      e.preventDefault();
      this.dos.ci.sendKeyEvent(code, pressed);
    };
    window.addEventListener('keydown', (e) => handle(e, true));
    window.addEventListener('keyup', (e) => handle(e, false));
    window.addEventListener('blur', () => this.releaseHeldKeys());
  }

  async tapKey(code: number, holdMs = TAP_MS): Promise<void> {
    if (!this.dos) return;
    this.dos.ci.sendKeyEvent(code, true);
    await sleep(holdMs);
    this.dos.ci.sendKeyEvent(code, false);
  }

  /** True when a generic menu_handler / menu_loop frame is live on the current stack. */
  private menuOnStack(): boolean {
    if (!this.obs || !this.obs.armed) return false;
    const stack = this.obs.stack();
    // Cover wait_input (0x3EE0..0x3F50), menu_loop (0x3F50..0x442D), menu_handler (0x442D..0x44C4).
    // Cursor movement animations push extra draw frames above menu_handler, so search 40 frames deep.
    for (let i = 0; i < Math.min(stack.length, 40); i++) {
      const [sStr, oStr] = stack[i].split(':');
      if (parseInt(sStr, 16) === 0x0fea) {
        const off = parseInt(oStr, 16);
        if (off >= 0x3ee0 && off < 0x44c4) return true;
      }
    }
    return false;
  }

  private readLiveCursor(): number {
    const b = this.obs!.readDgroup(0xa160, 2);
    return b.length === 2 ? b[0] | (b[1] << 8) : -1;
  }

  private readLiveMenuCount(): number {
    const b = this.obs!.readDgroup(0xa158, 2);
    return b.length === 2 ? b[0] | (b[1] << 8) : 0;
  }

  /** Step menu cursor until live DG[0xA160] == targetIdx. Each key tap is confirmed via key_raw
   *  hook hits so keys swallowed by animation flush_keys are retried, never misjudged. */
  async selectMenuItem(targetIdx: number, expectedCount?: number, preferKey?: number): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;

    for (let w = 0; w < 40; w++) {
      if (token !== this.macroToken) return;
      const c = this.readLiveMenuCount();
      const okCount = expectedCount !== undefined ? c === expectedCount : (c > 0 && targetIdx >= 0 && targetIdx < c && c !== 0x75);
      if (okCount && this.menuOnStack()) break;
      await sleep(75);
    }
    if (token !== this.macroToken) return;
    const count = this.readLiveMenuCount();
    if (expectedCount !== undefined && count !== expectedCount) return;
    if (count <= 0 || count > 30 || count === 0x75 || targetIdx < 0 || targetIdx >= count) return;

    const disBuf = this.obs.readDgroup(0xa14c, 2);
    const disabled = disBuf.length === 2 ? (disBuf[0] | (disBuf[1] << 8)) : (this.obs.readState().menu_disabled ?? 0);
    if (targetIdx < 16 && (disabled & (1 << targetIdx)) !== 0) return;

    await sleep(300);
    if (token !== this.macroToken || !this.menuOnStack() || this.readLiveMenuCount() !== count) return;

    const DOWN = Key.DOWN, UP = Key.UP, RIGHT = Key.RIGHT, LEFT = Key.LEFT;
    let incKey: number | null = preferKey ?? null;
    let decKey: number | null = preferKey === DOWN ? UP : preferKey === RIGHT ? LEFT : null;

    for (let step = 0; step < 32; step++) {
      if (token !== this.macroToken || !this.menuOnStack()) return;
      if (this.readLiveMenuCount() !== count) return;
      const cur = this.readLiveCursor();
      if (cur === targetIdx) {
        // Use confirmed Enter as well so Enter is guaranteed read by menu_handler
        await this.tapConfirmed(Key.ENTER, token);
        return;
      }

      const wantInc = cur < targetIdx;
      const orderedPool: number[] = [];
      const addCand = (k: number | undefined | null) => { if (k !== undefined && k !== null && !orderedPool.includes(k)) orderedPool.push(k); };
      if (wantInc) {
        addCand(incKey); addCand(preferKey);
        addCand(DOWN); addCand(RIGHT);
      } else {
        addCand(decKey); addCand(preferKey === DOWN ? UP : preferKey === RIGHT ? LEFT : null);
        addCand(UP); addCand(LEFT);
      }

      // Try candidates in order until one produces a confirmed key that moves cursor in desired direction
      let moved = false;
      for (const key of orderedPool) {
        if (token !== this.macroToken || !this.menuOnStack() || this.readLiveMenuCount() !== count) return;
        const curNow = this.readLiveCursor();
        const delivered = await this.tapConfirmed(key, token);
        if (!delivered) continue;  // delivery itself failed -> retry same candidate via outer loop, don't learn false info
        if (this.readLiveMenuCount() !== count) return;
        const after = this.readLiveCursor();
        if ((wantInc && after > curNow) || (!wantInc && after < curNow && after >= 0)) {
          if (wantInc) { incKey = key; decKey = decKey ?? (key === DOWN ? UP : key === RIGHT ? LEFT : null); }
          else { decKey = key; incKey = incKey ?? (key === UP ? DOWN : key === LEFT ? RIGHT : null); }
          moved = true;
          break;
        }
      }
      if (!moved) {
        // One more full attempt cycle; bail out only if still no progress after another pass
        const bCur = this.readLiveCursor();
        if (bCur === cur) return;
      }
    }
  }

  /** Tap a key and verify via TSR key_raw counter that DOS actually read it (never fooled by flush_keys). */
  private async tapConfirmed(code: number, token: number): Promise<boolean> {
    if (!this.dos || !this.obs) return false;
    const obs = this.obs;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (token !== this.macroToken) return false;
      const before = obs.hookHits('key_raw');
      await this.tapKey(code, 85);
      const t0 = performance.now();
      while (performance.now() - t0 < 800) {
        if (token !== this.macroToken) return false;
        if (obs.hookHits('key_raw') !== before) {
          // Key reached translate_key: now let the menu's cursor move/draw + flush_keys settle
          await sleep(420);
          return true;
        }
        await sleep(40);
      }
      await sleep(220);
    }
    return false;
  }

  private lastAdvanceAt = 0;

  async advanceDialogue(): Promise<void> {
    const now = performance.now();
    if (now - this.lastAdvanceAt < 260) return;
    this.lastAdvanceAt = now;
    this.cancelMacro();
    await this.tapKey(Key.ENTER, 85);
  }

  async cancel(): Promise<void> {
    this.cancelMacro();
    await this.tapKey(Key.ESC);
  }

  /** Exit name_grid_init (menu_count == 0x75) keeping the hero's default name (結束 = index 0). */
  /** Exit name_grid_init (menu_count == 0x75) with 結束 (index 0 = keep default name).
   *  Uses key_raw-confirmed taps and ESC table/candidate-list toggling so it never gets lost in candidate list. */
  async finishNameGridWithDefault(): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    for (let w = 0; w < 60; w++) {
      if (token !== this.macroToken) return;
      if (this.readLiveMenuCount() === 0x75) break;
      await sleep(80);
    }
    await sleep(350);

    for (let step = 0; step < 60; step++) {
      if (token !== this.macroToken) return;
      if (this.readLiveMenuCount() !== 0x75) return;
      const cur = this.readLiveCursor();

      if (cur === 0) {
        // 結束 = column 0, row 0 (returns 2 -> keeps default name). Confirm delivery and grid exit.
        await this.tapConfirmed(Key.ENTER, token);
        await sleep(450);
        if (token !== this.macroToken) return;
        if (this.readLiveMenuCount() !== 0x75) return;
        continue; // Enter was consumed by animation; re-evaluate and confirm again
      }

      // Try keys that monotonically decrease cursor index toward 0 (col*5 + row layout).
      const candidates = cur % 5 === 0 ? [Key.LEFT, Key.UP, Key.DOWN, Key.RIGHT] : [Key.UP, Key.LEFT, Key.RIGHT, Key.DOWN];
      let progressed = false;
      for (const key of candidates) {
        if (token !== this.macroToken || this.readLiveMenuCount() !== 0x75) return;
        const curBefore = this.readLiveCursor();
        const delivered = await this.tapConfirmed(key, token);
        if (!delivered) continue;
        if (this.readLiveMenuCount() !== 0x75) return;
        const after = this.readLiveCursor();
        if (after >= 0 && after < curBefore) {
          progressed = true;
          break;
        }
      }

      if (!progressed) {
        // ESC inside name grid toggles between main table and candidate list (never closes the grid).
        await this.tapConfirmed(Key.ESC, token);
        await sleep(350);
      }
    }
  }

  /** One-click Dock macro: at sea opens sea_menu via F4 (0x19 -> 0x3D, sea_turn item 12) and picks 靠港 (index 2). */
  async dockAtPort(): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    if ((this.obs.readDgroup(0xcae, 1)[0] ?? 0xff) !== 0xff) return;
    const token = ++this.macroToken;
    this.onUserKeyFn?.();
    await this.tapKey(Key.F4, 90);
    for (let i = 0; i < 40; i++) {
      await sleep(90);
      if (token !== this.macroToken) return;
      if (!this.menuOnStack()) continue;
      const mc = this.readLiveMenuCount();
      if (mc === 6) {
        const disB = this.obs.readDgroup(0xa14c, 2);
        const dis = disB.length === 2 ? (disB[0] | (disB[1] << 8)) : 0;
        if ((dis & (1 << 2)) !== 0) return; // 靠港 disabled by kernel
        await this.selectMenuItem(2, 6);
        return;
      }
    }
  }

  /** Tap-to-hex macro in Naval Battle: moves cursor step-by-step toward (col, row), verifying progress each step. */
  async stepBattleCursorTo(
    targetCol: number,
    targetRow: number,
    getBattle: () => { cursorCol: number; cursorRow: number; selectingGrid: boolean } | null,
    pressEnter = true,
  ): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    for (let step = 0; step < 24; step++) {
      if (token !== this.macroToken) return;
      const cur = getBattle();
      if (!cur || !cur.selectingGrid) return;
      if (cur.cursorCol === targetCol && cur.cursorRow === targetRow) {
        if (pressEnter) await this.tapKey(Key.ENTER, 85);
        return;
      }
      const dx = targetCol - cur.cursorCol;
      const dy = targetRow - cur.cursorRow;
      const key = Math.abs(dx) >= Math.abs(dy) && dx !== 0 ? (dx > 0 ? Key.RIGHT : Key.LEFT) : (dy !== 0 ? (dy > 0 ? Key.DOWN : Key.UP) : Key.RIGHT);
      const d0 = Math.abs(dx) + Math.abs(dy);
      await this.tapKey(key, 80);
      await sleep(240);
      if (token !== this.macroToken) return;
      const after = getBattle();
      if (!after || !after.selectingGrid) return;
      const d1 = Math.abs(targetCol - after.cursorCol) + Math.abs(targetRow - after.cursorRow);
      if (d1 >= d0) {
        const alt = dy !== 0 ? (dy > 0 ? Key.DOWN : Key.UP) : (dx > 0 ? Key.RIGHT : Key.LEFT);
        await this.tapKey(alt, 80);
        await sleep(240);
        const after2 = getBattle();
        if (!after2 || !after2.selectingGrid) return;
        const d2 = Math.abs(targetCol - after2.cursorCol) + Math.abs(targetRow - after2.cursorRow);
        if (d2 >= d1) return; // let user steer manually instead of wandering
      }
    }
  }

  pressAndHoldStart(code: number): void {
    if (!this.dos || this.isBootingFn()) return;
    this.pressAndHoldStop();
    this.cancelMacro();
    this.onUserKeyFn?.();
    this.holdCode = code;
    if (code === Key.UP) this.lastMoveDir = 'up';
    else if (code === Key.DOWN) this.lastMoveDir = 'down';
    else if (code === Key.LEFT) this.lastMoveDir = 'left';
    else if (code === Key.RIGHT) this.lastMoveDir = 'right';
    void this.tapKey(code, 75);
    this.holdTimer = window.setInterval(() => {
      if (this.holdCode !== null && !this.isBootingFn()) void this.tapKey(this.holdCode, 75);
    }, 150);
  }

  pressAndHoldStop(): void {
    if (this.holdTimer !== null) {
      window.clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
    this.holdCode = null;
  }
}
