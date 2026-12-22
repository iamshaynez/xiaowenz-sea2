/**
 * Dual-channel InputGate for the unmodified 1994 kernel.
 *
 * 1. Passthrough channel: physical keyboard events always reach the emulator
 *    during fallback scenes, unknown wait states, and town walking — never locks
 *    out the player.
 * 2. Interruptible Macro channel: UI clicks translate to short 80ms key taps
 *    that verify cursor movement (`DG[0xA160]`) on each step and cancel immediately
 *    on any user input, scene change, or menu closure.
 */
import { Key, type KernelHandle } from '../kernel/boot';
import type { Observer } from '../kernel/observe';

const TAP_MS = 80;
const STEP_GAP_MS = 65;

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
  private onUserKeyFn: (() => void) | null = null;
  private onToggleDrawerFn: (() => boolean) | null = null;
  private isDrawerOpenFn: () => boolean = () => false;

  attach(dos: KernelHandle): void {
    this.dos = dos;
  }

  attachObserver(obs: Observer): void {
    this.obs = obs;
  }

  setMenuOpenProbe(fn: () => boolean): void {
    this.isMenuOpenFn = fn;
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

  bindKeyboard(): void {
    const handle = (e: KeyboardEvent, pressed: boolean) => {
      if (!this.dos) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // Read-only Info Drawer: intercept Tab (toggle) and Escape (close) so DOSBox never sees them
      if (pressed && e.key === 'Tab' && this.obs?.armed && this.obs.scene !== 'title') {
        if (this.onToggleDrawerFn && this.onToggleDrawerFn()) {
          e.preventDefault();
          this.cancelMacro();
          this.onUserKeyFn?.();
          return;
        }
      }
      if (this.isDrawerOpenFn()) {
        if (pressed && e.key === 'Escape') {
          this.onToggleDrawerFn?.();
        }
        e.preventDefault();
        return;
      }
      if (e.key === 'Tab' && this.obs?.armed && this.obs.scene !== 'title') {
        e.preventDefault();
        return;
      }

      const lower = e.key.length === 1 ? e.key.toLowerCase() : '';
      const inPortFree = this.obs?.scene === 'port' && !this.isMenuOpenFn() && !this.isDrawerOpenFn();

      let code: number | undefined;
      // Optional WASD walking ONLY while freely walking in port (never during name entry / password!)
      if (inPortFree && lower in WASD_TO_ARROW) {
        code = WASD_TO_ARROW[lower];
      } else if (e.code in NUMPAD_TO_KEY) {
        code = NUMPAD_TO_KEY[e.code];
      } else if (e.key in KEY_ALIAS) {
        code = KEY_ALIAS[e.key];
      } else if (e.key.length === 1) {
        code = (Key as Record<string, number>)[e.key.toUpperCase()];
      }
      if (code === undefined) return;

      if (pressed) {
        this.cancelMacro(); // User always wins over an in-flight UI macro
        this.onUserKeyFn?.(); // Cancel any active Auto-Walk on physical key press
        if (code === Key.UP) this.lastMoveDir = 'up';
        else if (code === Key.DOWN) this.lastMoveDir = 'down';
        else if (code === Key.LEFT) this.lastMoveDir = 'left';
        else if (code === Key.RIGHT) this.lastMoveDir = 'right';
      }
      e.preventDefault();
      this.dos.ci.sendKeyEvent(code, pressed);
    };
    window.addEventListener('keydown', (e) => handle(e, true));
    window.addEventListener('keyup', (e) => handle(e, false));
  }

  async tapKey(code: number, holdMs = TAP_MS): Promise<void> {
    if (!this.dos) return;
    this.dos.ci.sendKeyEvent(code, true);
    await sleep(holdMs);
    this.dos.ci.sendKeyEvent(code, false);
  }

  /** Step menu cursor via UP/DOWN (with LEFT/RIGHT fallback) until DG[0xA160] == targetIdx, then confirm with Enter. */
  async selectMenuItem(targetIdx: number, expectedCount?: number): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    let st0 = this.obs.readState();
    let count = st0.menu_count ?? 0;
    const needWait = (c: number) => expectedCount !== undefined ? c !== expectedCount : (c <= 0 || targetIdx >= c);
    // If a sub-screen (e.g. 10-slot ledger or 6-hero gallery) is still fading in / initializing menu_count, wait cleanly
    for (let w = 0; w < 60 && needWait(count); w++) {
      await sleep(75);
      if (token !== this.macroToken) return;
      st0 = this.obs.readState();
      count = st0.menu_count ?? 0;
    }
    const disabled = st0.menu_disabled ?? 0;
    if (count <= 0 || targetIdx < 0 || targetIdx >= count) return;
    if (expectedCount !== undefined && count !== expectedCount) return;
    if ((disabled & (1 << targetIdx)) !== 0) return;

    for (let attempt = 0; attempt < count + 3; attempt++) {
      if (token !== this.macroToken) return;
      const st = this.obs.readState();
      if ((st.menu_count ?? 0) !== count) return;
      const cur = st.menu_index ?? 0;
      if (cur === targetIdx) break;
      const dir = cur < targetIdx ? Key.DOWN : Key.UP;
      await this.tapKey(dir);
      await sleep(STEP_GAP_MS + 35);
      if (token !== this.macroToken) return;
      const after = this.obs.readState();
      if ((after.menu_count ?? 0) !== count) return;
      if ((after.menu_index ?? 0) === cur) {
        const hdir = cur < targetIdx ? Key.RIGHT : Key.LEFT;
        await this.tapKey(hdir);
        await sleep(STEP_GAP_MS + 35);
      }
    }

    if (token !== this.macroToken) return;
    const finalSt = this.obs.readState();
    if ((finalSt.menu_count ?? 0) !== count) return;
    const finalIdx = finalSt.menu_index ?? -1;
    if (finalIdx === targetIdx) {
      await this.tapKey(Key.ENTER);
    }
  }

  async advanceDialogue(): Promise<void> {
    this.cancelMacro();
    await this.tapKey(Key.ENTER);
  }

  async cancel(): Promise<void> {
    this.cancelMacro();
    await this.tapKey(Key.ESC);
  }

  /** Exit name_grid_init (menu_count == 0x75) keeping the hero's default name across 1 or 2 passes. */
  async finishNameGridWithDefault(): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    for (let w = 0; w < 45; w++) {
      if (token !== this.macroToken) return;
      if ((this.obs.readState().menu_count ?? 0) === 0x75) break;
      await sleep(80);
    }
    for (let pass = 0; pass < 2; pass++) {
      if (token !== this.macroToken) return;
      if ((this.obs.readState().menu_count ?? 0) !== 0x75) return;
      for (let step = 0; step < 10; step++) {
        if (token !== this.macroToken) return;
        const st = this.obs.readState();
        if ((st.menu_count ?? 0) !== 0x75) break;
        const cur = st.menu_index ?? 10;
        if (cur === 0) {
          await this.tapKey(Key.ENTER, 85);
          await sleep(450);
          break;
        }
        await this.tapKey(Key.LEFT, 80);
        await sleep(160);
      }
      if ((this.obs.readState().menu_count ?? 0) !== 0x75) return;
    }
  }

  /** One-click Dock macro: opens sea_menu (ESC) and selects 靠港 (index 2). */
  async dockAtPort(): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    this.onUserKeyFn?.();
    await this.tapKey(Key.ESC);
    for (let i = 0; i < 12; i++) {
      await sleep(80);
      if (token !== this.macroToken) return;
      const st = this.obs.readState();
      if (st.menu_count === 6) {
        if (((st.menu_disabled ?? 0) & (1 << 2)) !== 0) return;
        await this.selectMenuItem(2);
        return;
      }
    }
  }

  /** Direct tap-to-hex macro in Naval Battle: steps cursor to (col, row), or confirms if already there. */
  async stepBattleCursorTo(
    targetCol: number,
    targetRow: number,
    getBattle: () => { cursorCol: number; cursorRow: number; selectingGrid: boolean } | null,
  ): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    const b0 = getBattle();
    if (!b0 || !b0.selectingGrid) return;
    if (b0.cursorCol === targetCol && b0.cursorRow === targetRow) {
      await this.tapKey(Key.ENTER);
      return;
    }
    const token = ++this.macroToken;
    for (let step = 0; step < 26; step++) {
      if (token !== this.macroToken) return;
      const cur = getBattle();
      if (!cur || !cur.selectingGrid) return;
      const dx = targetCol - cur.cursorCol;
      const dy = targetRow - cur.cursorRow;
      if (dx === 0 && dy === 0) break;
      const key = Math.abs(dx) >= Math.abs(dy)
        ? (dx > 0 ? Key.RIGHT : Key.LEFT)
        : (dy > 0 ? Key.DOWN : Key.UP);
      await this.tapKey(key, 60);
      await sleep(55);
    }
  }

  pressAndHoldStart(code: number): void {
    if (!this.dos) return;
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
      if (this.holdCode !== null) void this.tapKey(this.holdCode, 75);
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
