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
  /** UI-only highlight pin while a macro converges real kernel cursor (never written to guest RAM). */
  public activeMacroTarget: { kind: 'menu' | 'list' | 'grid' | 'land'; index: number; at: number } | null = null;
  private subCacheClearer: (() => void) | null = null;
  private voyageLogRedrawCb: (() => void) | null = null;
  private numpadChain: Promise<void> = Promise.resolve();
  private ngRunToken = 0;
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

  private nameGridQueueEpoch = 0;
  private nameGridChain: Promise<void> = Promise.resolve();
  /** Live target cursor highlight while an oil name-grid macro runs (UI reads `nameGridHighlightC ?? snap.cursor`). */
  nameGridHighlightC: number | null = null;
  private lastCsEscAt = 0;

  private macroCancelSeq = 0;
  private gridTapChain: Promise<void> = Promise.resolve();
  private gridTapEpoch = 0;
  private modalOpenGuardFn: (() => boolean) | null = null;
  private modalCloseGuardFn: (() => void) | null = null;
  private duelMoveProbeFn: (() => boolean) | null = null;
  setDuelMoveProbe(fn: (() => boolean) | null): void { this.duelMoveProbeFn = fn; }
  private actionNotice = '';
  consumeActionNotice(): string { const n = this.actionNotice; this.actionNotice = ''; return n; }

  /** Register a custom full-screen modal that swallows physical keys (ESC closes modal) while open. */
  setModalKeyGuard(isOpen: () => boolean, onClose: () => void): void {
    this.modalOpenGuardFn = isOpen;
    this.modalCloseGuardFn = onClose;
  }

  cancelMacro(): void {
    this.macroToken += 1;
    this.macroCancelSeq += 1;
    this.ngRunToken += 1;
    this.nameGridQueueEpoch += 1;
    this.gridTapEpoch += 1;
    this.nameGridHighlightC = null;
    this.activeMacroTarget = null;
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

      if (this.modalOpenGuardFn && this.modalOpenGuardFn()) {
        const tgt = e.target as HTMLElement | null;
        const isFormField = !!tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT');
        if (isFormField) {
          // Let search boxes & selects work normally; Escape still closes modal
          if (pressed && e.key === 'Escape') {
            (tgt as HTMLInputElement).blur?.();
            this.modalCloseGuardFn?.();
          }
          return;
        }
        if (pressed && e.key === 'Escape') this.modalCloseGuardFn?.();
        e.preventDefault();
        return;
      }

      // Duel 3-move cards display real 1/2/3 hotkey badges -> make them genuinely work (never forwarded to DOS).
      if (this.duelMoveProbeFn && this.duelMoveProbeFn() && (e.key === '1' || e.key === '2' || e.key === '3')) {
        e.preventDefault();
        if (pressed) void this.selectMenuItem(Number(e.key) - 1, 3);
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
  /** True when menu_loop (0FEA:3F50) is actively running under menu_handler. Its caller return address
   *  0FEA:4467 (0x4464 call menu_loop) sits on the stack for menu_loop's ENTIRE lifetime and disappears
   *  the instant menu_loop returns -- unlike menuOnStack() which is already true during initial drawing. */
  /** True when menu_loop (0FEA:3F50) is actively running under menu_handler. Its caller return address
   *  0FEA:4467 (0x4464 call menu_loop) sits on the stack for menu_loop's ENTIRE lifetime and disappears
   *  the instant menu_loop returns -- unlike menuOnStack() which is already true during initial drawing.
   *  Note: Observer.stack() falls back to the previous scan's frames for one sample whenever CPU CS is
   *  inside a BIOS/DOS interrupt handler; callers on critical paths should use menuLoopActiveSoft(). */
  private menuLoopActive(): boolean {
    if (!this.obs || !this.obs.armed) return false;
    const stack = this.obs.stack();
    for (let i = 0; i < Math.min(stack.length, 40); i++) {
      const [sStr, oStr] = stack[i].split(':');
      if (parseInt(sStr, 16) !== 0x0fea) continue;
      const off = parseInt(oStr, 16);
      if (off === 0x4467 || (off >= 0x3f50 && off < 0x442d)) return true;
    }
    return false;
  }

  /** Tolerant liveness check: one true sample is enough; requires `tries` consecutive false samples
   *  spaced `gapMs` apart before concluding menu_loop is really gone (immune to single ISR-frame blips). */
  private async menuLoopActiveSoft(tries = 4, gapMs = 55): Promise<boolean> {
    for (let i = 0; i < tries; i++) {
      if (this.menuLoopActive()) return true;
      if (i + 1 < tries) await sleep(gapMs);
    }
    return false;
  }

  private async menuPresentSoft(tries = 3, gapMs = 45): Promise<boolean> {    for (let i = 0; i < tries; i++) {
      if (this.menuOnStack()) return true;
      if (i + 1 < tries) await sleep(gapMs);
    }
    return false;
  }

  private inflightMenuSelect: { key: string; promise: Promise<void> } | null = null;

  /** Step menu cursor until live DG[0xA160] == targetIdx, then confirm Enter with menu-loop/result
   *  verification. Pure real keys confirmed via TSR hook counters; never presses Enter off target.
   *  Idempotent for repeat clicks on the SAME item of the SAME still-unanswered menu (double clicks or script
   *  retry timers must never cancel/restart an in-flight cursor/Enter macro via ++macroToken). Clicking a
   *  DIFFERENT item still preempts and switches immediately. */
  selectMenuItem(targetIdx: number, expectedCount?: number, preferKey?: number): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return Promise.resolve();
    const key = `${targetIdx}|${expectedCount ?? ''}|${preferKey ?? ''}|${this.macroCancelSeq}|${this.obs.hookHits('menu_open')}|${this.obs.hookHits('menu_result')}`;
    if (this.inflightMenuSelect && this.inflightMenuSelect.key === key) return this.inflightMenuSelect.promise;
    const entry: { key: string; promise: Promise<void> } = { key, promise: Promise.resolve() };
    entry.promise = this.runSelectMenuItem(targetIdx, expectedCount, preferKey).finally(() => {
      if (this.inflightMenuSelect === entry) this.inflightMenuSelect = null;
    });
    this.inflightMenuSelect = entry;
    return entry.promise;
  }

  private async runSelectMenuItem(targetIdx: number, expectedCount?: number, preferKey?: number): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;

    // Wait until target menu's interactive menu_loop is live (not merely menu_handler drawing frames).
    // Polling naturally tolerates isolated stale-lastFrames samples because it keeps sampling.
    for (let w = 0; w < 100; w++) {
      if (token !== this.macroToken) return;
      const c = this.readLiveMenuCount();
      const okCount = expectedCount !== undefined ? c === expectedCount : (c > 0 && targetIdx >= 0 && targetIdx < c && c !== 0x75);
      if (okCount && this.menuOnStack() && this.menuLoopActive()) break;
      await sleep(70);
    }
    if (token !== this.macroToken) return;
    const count = this.readLiveMenuCount();
    if (expectedCount !== undefined && count !== expectedCount) return;
    if (count <= 0 || count > 30 || count === 0x75 || targetIdx < 0 || targetIdx >= count) return;

    const disBuf = this.obs.readDgroup(0xa14c, 2);
    let disabled = disBuf.length === 2 ? (disBuf[0] | (disBuf[1] << 8)) : (this.obs.readState().menu_disabled ?? 0);
    if (targetIdx < 16 && (disabled & (1 << targetIdx)) !== 0) {
      // Transient stale mask during menu open transition: re-verify once after 150ms before dropping click.
      await sleep(150);
      if (token !== this.macroToken) return;
      const b2 = this.obs.readDgroup(0xa14c, 2);
      disabled = b2.length === 2 ? (b2[0] | (b2[1] << 8)) : 0;
      if ((disabled & (1 << targetIdx)) !== 0) return;
    }

    const pin = { kind: 'menu' as const, index: targetIdx, at: performance.now() };
    this.activeMacroTarget = pin;
    try {
      // Conditional settle: skip the full fixed 220ms when cursor already sits on target; keep settle when moving
      await sleep(this.readLiveCursor() === targetIdx ? 60 : 120);
      if (token !== this.macroToken || this.readLiveMenuCount() !== count) return;

      // Cursor / Enter budget starts AFTER menu_loop readiness + settle, never eaten by pre-loop waits.
      const tLoopStart = performance.now();
      const budgetMs = 20_000;
      const DOWN = Key.DOWN, UP = Key.UP, RIGHT = Key.RIGHT, LEFT = Key.LEFT;
      let incKey: number | null = preferKey ?? null;
      let decKey: number | null = preferKey === DOWN ? UP : preferKey === RIGHT ? LEFT : null;
      let bfsMisses = 0;

      for (let step = 0; step < 120 && performance.now() - tLoopStart < budgetMs; step++) {
        if (token !== this.macroToken || this.readLiveMenuCount() !== count) return;
        if (!(await this.menuPresentSoft())) {
          if (token !== this.macroToken || this.readLiveMenuCount() !== count) return;
          await sleep(120);
          continue;
        }

        // If a transient draw/animation or ISR stale-lastFrames sample sits above menu_loop, require soft
        // consecutive confirmation (3 samples ~45ms apart) before skipping a step -- single ISR samples never stall.
        if (!this.menuLoopActive()) {
          if (!(await this.menuLoopActiveSoft(3, 45))) {
            if (token !== this.macroToken || this.readLiveMenuCount() !== count) return;
            await sleep(60);
            continue;
          }
        }

        const cur = this.readLiveCursor();
        if (cur === targetIdx) {
          // Two hard invariants:
          //  (1) BEFORE an Enter tap is confirmed delivered, never give up on a single transient
          //      menuLoopActive false sample (Observer.stack() ISR stale-lastFrames blips) and never
          //      press Enter while menu_loop is not confirmed on stack.
          //  (2) AFTER a confirmed Enter tap, as soon as menu_result/menu_open counters change, count
          //      changes, OR menu_loop leaves the stack across several consecutive scans, STOP and
          //      hand control back immediately -- never press extra Enters into a new sub-screen such
          //      as the naval battle hex selector (poll_key 0x358D, not menu_loop).
          const obs = this.obs;
          const r0 = obs.hookHits('menu_result');
          const o0 = obs.hookHits('menu_open');
          const responded = (): boolean =>
            obs.hookHits('menu_result') !== r0 || obs.hookHits('menu_open') !== o0;
          // Bounded per-attempt delivery (single Enter per tapKeyUntil, max ~380ms wait — never stalls 3.3s on
          // one attempt), but PERSISTENT across flush_keys / entrance animation windows: keep retrying while
          // the same unchanged menu_loop is active and budget lasts (up to 40 attempts within 20s). Returns
          // immediately on menu_result/menu_open response, count change, or menu_loop departure.
          for (let ent = 0; ent < 40 && performance.now() - tLoopStart < budgetMs; ent++) {
            if (token !== this.macroToken || this.readLiveMenuCount() !== count || responded()) return;
            const ready = (await this.menuLoopActiveSoft(6, 50)) && (await this.menuPresentSoft(3, 40));
            if (token !== this.macroToken || this.readLiveMenuCount() !== count || responded()) return;
            if (!ready) {
              // Menu still hasn't confirmed menu_loop before any Enter: wait and retry while budget lasts.
              if (performance.now() - tLoopStart >= budgetMs) return;
              await sleep(120);
              continue;
            }
            // Single bounded Enter tap (never tapConfirmed's 3x800ms internal retries which can burn 3.3s per
            // attempt and silently eat the whole 20s budget on a swallowing redraw). Confirm delivery via key_raw
            // AND/OR menu response / menu_loop departure within 380ms.
            await this.tapKeyUntil(
              Key.ENTER,
              token,
              () => responded() || this.readLiveMenuCount() !== count || !this.menuLoopActive(),
              380,
              70,
            );
            if (token !== this.macroToken || this.readLiveMenuCount() !== count || responded()) return;
            if (!this.menuLoopActive()) {
              let gone = 0;
              for (let g = 0; g < 3; g++) {
                if (!this.menuLoopActive()) gone += 1; else { gone = 0; break; }
                await sleep(40);
              }
              if (gone >= 3 || !this.menuLoopActive()) return;
            } else {
              // Brief bounded grace (~300ms) for menu transition to pop before deciding retry is needed.
              const tEnd = Math.min(tLoopStart + budgetMs, performance.now() + 300);
              let goneSamples = 0;
              while (performance.now() < tEnd) {
                if (token !== this.macroToken || this.readLiveMenuCount() !== count || responded()) return;
                if (!this.menuLoopActive()) {
                  goneSamples += 1;
                  if (goneSamples >= 3) return;
                } else {
                  goneSamples = 0;
                }
                await sleep(40);
              }
            }
            if (performance.now() - tLoopStart >= budgetMs) return;
          }
          return;
        }

        // Exact menu_loop cursor BFS from live stack-frame params P ([bp-6]) and DL ([bp-4]).
        // Machine-code verified at 0FEA:431F..0x43E7 (P != 13): for P==1 UP/DOWN move +/-1 mod count and
        // LEFT/RIGHT are no-ops; for P>=2 UP/DOWN step by P (on 1-row prompts like yes_no_prompt P=2, count=2
        // net move is ZERO -> UP/DOWN never move cursor there!), while LEFT/RIGHT wrap horizontally within
        // the row by step DL. BFS finds the exact shortest real-key sequence and verifies DG[0xA160] after
        // every key. This fixes clicking 「否」 on all oil yes/no bars and multi-column menu grids.
        const mlp = this.obs.readMenuLoopParams();
        if (mlp && mlp.p !== 13) {
          const path = InputGate.planMenuKeyPath(cur, targetIdx, mlp.p, mlp.dl, count, preferKey);
          if (path.length > 0) {
            const key = path[0];
            const expected = InputGate.menuCursorAfter(cur, key, mlp.p, mlp.dl, count);
            await this.tapKeyUntil(key, token, () => this.readLiveCursor() === expected && this.menuLoopActive(), 260, 30);
            if (token !== this.macroToken || this.readLiveMenuCount() !== count) return;
            let after = this.readLiveCursor();
            if (after !== cur && after >= 0 && after < count) { bfsMisses = 0; continue; }
            if (after === cur) {
              // Swallowed by flush_keys/redraw: ONE bounded direct-key retry (never 3.3s tapConfirmed retry).
              await this.tapKeyUntil(key, token, () => this.readLiveCursor() !== cur && this.menuLoopActive(), 280, 50);
              if (token !== this.macroToken || this.readLiveMenuCount() !== count) return;
              after = this.readLiveCursor();
              if (after !== cur && after >= 0 && after < count) { bfsMisses = 0; continue; }
            }
            bfsMisses += 1;
            if (bfsMisses < 3) {
              await sleep(60);
              continue;
            }
            bfsMisses = 0; // fall through to conservative adaptive pool below for this iteration
          }
          // path.length === 0 (unexpected graph shape): never spin in place -- fall through to adaptive pool.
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

        let moved = false;
        for (const key of orderedPool) {
          if (token !== this.macroToken || this.readLiveMenuCount() !== count) return;
          if (!this.menuOnStack() || !this.menuLoopActive()) break;
          const curNow = this.readLiveCursor();
          if (curNow === targetIdx) { moved = true; break; }
          await this.tapKeyUntil(key, token, () => this.readLiveCursor() !== curNow, 300, 45);
          if (token !== this.macroToken) return;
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
          // Swallowed during initial cursor animation / NPC redraw: never give up after one pass, retry
          await sleep(180);
        }
      }
    } finally {
      // Pin identity alone protects newer macros' pins; requiring macroToken === token here leaked stale pins
      // whenever an external ++macroToken aborted the macro, sticking isMenuMacroActive() permanently true.
      if (this.activeMacroTarget === pin) this.activeMacroTarget = null;
    }
  }

  /**
   * Exact next-cursor simulation of `menu_loop` (`0FEA:3F50`, general `P != 13` branch `0FEA:431F..0x43E7`).
   * P = AL column stride passed to `menu_handler`, H = horizontal step DL (0 if P==1 else 1), n = count (`DG[0xA158]`).
   * All branches end at `0x43D7` clamp: out-of-range (`<0` or `>=n`) resets cursor to 0.
   */
  private static menuCursorAfter(cur: number, key: number, p: number, h: number, n: number): number {
    let c = cur;
    const hs = h === 0 ? 0 : 1;
    if (key === Key.RIGHT) { // 0x1C -> 0x434F
      if (((c + 1) % p !== 0) && (c + 1 < n)) c += hs;
      else c -= (p - 1);
    } else if (key === Key.LEFT) { // 0x1D -> 0x4376
      if (c % p !== 0) c -= hs;
      else if (c - n + 1 !== 0) c += (p - 1);
      else c -= hs;
    } else if (key === Key.UP) { // 0x1E -> 0x43A1
      if (p <= c) c -= p;
      else c += (n - p);
    } else if (key === Key.DOWN) { // 0x1F -> 0x43B4
      if (p + c < n) c += p;
      else c += (p - n);
    }
    if (c < 0 || c >= n) c = 0;
    return c;
  }

  /** BFS shortest real direction-key sequence from `cur` to `target` under exact `menuCursorAfter` transitions. */
  private static planMenuKeyPath(cur: number, target: number, p: number, h: number, n: number, preferKey?: number): number[] {
    if (cur === target || n <= 1 || cur < 0 || cur >= n || target < 0 || target >= n || p < 1) return [];
    const baseOrder: number[] = [Key.DOWN, Key.UP, Key.RIGHT, Key.LEFT];
    const order = preferKey !== undefined && baseOrder.includes(preferKey)
      ? [preferKey, ...baseOrder.filter((k) => k !== preferKey)]
      : baseOrder;
    const prev = new Int16Array(n).fill(-1);
    const prevKey = new Int16Array(n).fill(0);
    const q: number[] = [cur];
    prev[cur] = cur;
    for (let qi = 0; qi < q.length; qi++) {
      const c = q[qi];
      for (const k of order) {
        const nx = InputGate.menuCursorAfter(c, k, p, h, n);
        if (nx === c || nx < 0 || nx >= n || prev[nx] !== -1) continue;
        prev[nx] = c;
        prevKey[nx] = k;
        if (nx === target) {
          const out: number[] = [];
          let x = target;
          while (x !== cur) { out.push(prevKey[x]); x = prev[x]; }
          return out.reverse();
        }
        q.push(nx);
      }
    }
    return [];
  }

  /**
   * Fast cursor-step delivery: press a real key briefly (30ms), then poll every 8ms until BOTH the TSR key_raw
   * counter confirms the kernel consumed this key AND `ready()` holds (target cursor reached and inner loop
   * back in its poll point). Replaces fixed 115-260ms sleeps with kernel-state handshakes. Zero RAM writes;
   * Enter delivery itself still uses tapConfirmed.
   */
  private async tapKeyUntil(key: number, token: number, ready: () => boolean, timeoutMs = 260, holdMs = 30): Promise<boolean> {
    if (token !== this.macroToken || !this.dos || !this.obs || !this.obs.armed) return false;
    const kr0 = this.obs.hookHits('key_raw');
    await this.tapKey(key, holdMs);
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs) {
      if (token !== this.macroToken) return false;
      if (this.obs.hookHits('key_raw') !== kr0 && ready()) return true;
      await sleep(8);
    }
    return false;
  }

  /** Tap a key and verify via TSR key_raw counter that DOS actually read it (never fooled by flush_keys). */
  async tapConfirmed(code: number, token?: number, settleMs = 420): Promise<boolean> {
    if (!this.dos || !this.obs) return false;
    const obs = this.obs;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (token !== undefined && token !== this.macroToken) return false;
      const before = obs.hookHits('key_raw');
      await this.tapKey(code, 85);
      const t0 = performance.now();
      while (performance.now() - t0 < 800) {
        if (token !== undefined && token !== this.macroToken) return false;
        if (obs.hookHits('key_raw') !== before) {
          // Key reached translate_key: now let the menu's cursor move/draw + flush_keys settle
          await sleep(settleMs);
          return true;
        }
        await sleep(40);
      }
      await sleep(220);
    }
    return false;
  }

  private lastAdvanceAt = 0;

  async advanceDialogue(fromClick = false): Promise<void> {
    const now = Date.now();
    // Mouse double-click merge on dialogue cards: ignore accidental second click within 560ms; keyboard path 480ms.
    const minGap = fromClick ? 560 : 480;
    if (now - this.lastAdvanceAt < minGap) return;
    this.lastAdvanceAt = now;
    this.cancelMacro();
    if (this.menuLoopActive()) {
      await this.tapKey(Key.ENTER, 85);
      return;
    }
    // Non-menu waits (0FEA:3359 poll_input loops e.g. gambling settle/double prompts, 490B text boxes) spin on
    // flush_keys() which drains BIOS keyboard ring buffer and swallows 85ms key taps. poll_input_source checks
    // mouse_input (int 33h level button state) FIRST and flush_keys never touches mouse buttons, so a clean
    // 150ms left-button press+release is caught on the very next poll and maps to 0x0D Enter in poll_input.
    if (this.dos && typeof this.dos.ci.sendMouseButton === 'function') {
      this.dos.ci.sendMouseButton(0, true);
      await sleep(150);
      this.dos.ci.sendMouseButton(0, false);
      await sleep(90);
      return;
    }
    await this.tapKey(Key.ENTER, 85);
  }

  async cancel(): Promise<void> {
    this.cancelMacro();
    await this.tapKey(Key.ESC);
  }

  // ---------------------------------------------------------------------------
  // Sub-screen drivers for oil ListPicker / NumberPadDialog / GridPicker.
  // Pure real-key delivery via tapConfirmed (TSR key_raw confirmed), zero RAM writes.
  // All delivered Enters return immediately (never auto-answer follow-up dialogs).
  // ---------------------------------------------------------------------------

  /** Register a callback to clear cached screen-glyph text before a page-turn / keypad clear redraw. */
  setSubscreenCacheClearer(fn: (() => void) | null): void {
    this.subCacheClearer = fn;
  }

  setVoyageLogRedrawCallback(fn: (() => void) | null): void {
    this.voyageLogRedrawCb = fn;
  }

  private readDgU16Safe(off: number): number {
    if (!this.obs) return 0;
    const b = this.obs.readDgroup(off, 2);
    return b.length === 2 ? b[0] | (b[1] << 8) : 0;
  }

  /** stack[] helper: true if any of first `depth` return addresses has segment `seg` and offset in [lo, hi). */
  private stackHasRange(seg: number, lo: number, hi: number, depth = 24): boolean {
    if (!this.obs || !this.obs.armed) return false;
    const stack = this.obs.stack();
    for (let i = 0; i < Math.min(stack.length, depth); i++) {
      const [sStr, oStr] = stack[i].split(':');
      if (parseInt(sStr, 16) !== seg) continue;
      const off = parseInt(oStr, 16);
      if (off >= lo && off < hi) return true;
    }
    return false;
  }

  /** list_menu inner loop (0FEA:5AA6..0x5BD0) is running (covers cursor redraw & key-poll call frames). */
  private listLoopActive(): boolean {
    return this.stackHasRange(0x0fea, 0x5aa6, 0x5bd0, 24);
  }

  /** Authoritative list key-poll point (matches model.detectWaitState.listWaiting: 0x5AC4..0x5AD0 in top 10). */
  private listPollingNow(): boolean {
    return this.stackHasRange(0x0fea, 0x5ac4, 0x5ad0, 10);
  }

  private async listLoopActiveSoft(tries = 4, gapMs = 50): Promise<boolean> {
    for (let i = 0; i < tries; i++) {
      if (this.listLoopActive()) return true;
      if (i + 1 < tries) await sleep(gapMs);
    }
    return false;
  }

  private async listPollingSoft(tries = 4, gapMs = 50): Promise<boolean> {
    for (let i = 0; i < tries; i++) {
      if (this.listPollingNow()) return true;
      if (i + 1 < tries) await sleep(gapMs);
    }
    return false;
  }

  private readListLive(): { total: number; pageStart: number; visCount: number; cur: number } | null {
    const listSlot = this.readDgU16Safe(0xbd94);
    if (listSlot > 20) return null;
    const total = this.readDgU16Safe(0xbcd2);
    const visCount = this.readDgU16Safe(0xa158);
    const pageStart = this.readDgU16Safe(0x10b0 + 10 * listSlot);
    const cur = this.readDgU16Safe(0xa160);
    return { total, pageStart, visCount, cur };
  }

  /** Select absolute item index in a list_menu: page with LEFT/RIGHT, move cursor with UP/DOWN, deliver ONE Enter. */
  async selectListItem(targetAbsIdx: number): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const target = Math.floor(targetAbsIdx);
    if (!Number.isFinite(target) || target < 0) return;
    const token = ++this.macroToken;
    const pin = { kind: 'list' as const, index: target, at: performance.now() };
    this.activeMacroTarget = pin;
    try {
      const tStart = performance.now();
      const budgetMs = 12_000;
      for (let step = 0; step < 90 && performance.now() - tStart < budgetMs; step++) {
        if (token !== this.macroToken) return;
        // Lifetime-stable list_menu inner loop liveness (0x5AA6..0x5BD0 covers BOTH key-poll 0x5AC4 frames and
        // post-key cursor redraw / flush_keys frames like 0x5B62/0x5B79). Never drop a user's click on a transient frame.
        if (!this.listLoopActive()) {
          if (!await this.listLoopActiveSoft(4, 45)) {
            await sleep(80);
            continue;
          }
          if (token !== this.macroToken) return;
        }
        const st = this.readListLive();
        if (!st || st.total < 1 || st.total > 2000 || target >= st.total || st.visCount < 1 || st.visCount > 30) {
          await sleep(60);
          continue;
        }
        const localTarget = target - st.pageStart;
        if (localTarget < 0 || localTarget >= st.visCount) {
          const key = st.pageStart > target ? Key.LEFT : Key.RIGHT;
          this.subCacheClearer?.();
          await this.tapKeyUntil(key, token, () => {
            if (!this.listLoopActive()) return false;
            const curSt = this.readListLive();
            return !!curSt && curSt.pageStart !== st.pageStart;
          }, 380, 30);
          if (token !== this.macroToken) return;
          continue;
        }
        if (st.cur !== localTarget) {
          const stepKey = st.cur < localTarget ? Key.DOWN : Key.UP;
          const nextLocal = st.cur + (st.cur < localTarget ? 1 : -1);
          // listPollingNow() (0x5AC4..0x5AD0) true only AFTER list_menu finished post-key redraw & flush_keys
          await this.tapKeyUntil(stepKey, token, () => this.listPollingNow() && this.readLiveCursor() === nextLocal, 240, 30);
          continue;
        }
        // Cursor exact on target: soft-confirm inner loop still alive, exact recheck, deliver ONE Enter then return.
        if (!this.listLoopActive() && !await this.listLoopActiveSoft(5, 45)) continue;
        if (token !== this.macroToken || !this.listLoopActive()) continue;
        const st2 = this.readListLive();
        if (!st2 || st2.pageStart + st2.cur !== target) continue;
        await this.tapConfirmed(Key.ENTER, token, 360);
        return;
      }
    } finally {
      // Pin identity alone protects newer macros' pins; requiring macroToken === token here leaked stale pins
      // whenever an external ++macroToken aborted the macro, sticking isMenuMacroActive() permanently true.
      if (this.activeMacroTarget === pin) this.activeMacroTarget = null;
    }
  }

  /** Turn list_menu one page (dir = 1 next page RIGHT, -1 previous page LEFT). */
  async listPageStep(dir: -1 | 1): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    if (!await this.listLoopActiveSoft(3, 50)) return;
    this.subCacheClearer?.();
    await this.tapConfirmed(dir > 0 ? Key.RIGHT : Key.LEFT, token, 300);
  }

  private lastNumpadLiveAt = -10000;

  private numpadActiveNow(): boolean {
    // Live EBP chain only (never linear stack words which keep popped 0x5597/0x5453 residues for tens of seconds).
    // Short 120ms falling-edge hold covers microsecond 592A outer-loop gaps and transient BIOS ISR SS switches.
    if (this.obs && this.obs.isInNumberPadLive?.()) {
      this.lastNumpadLiveAt = performance.now();
      return true;
    }
    return performance.now() - this.lastNumpadLiveAt < 120;
  }

  private enqueueNumpad<T>(task: () => Promise<T>): Promise<T> {
    const run: Promise<T> = this.numpadChain.then(task, task);
    this.numpadChain = run.then(() => undefined, () => undefined);
    return run;
  }

  /**
   * Deliver one key to original numpad `542E` reader, which starts each key with `0FEA:3343` (flush BIOS keyboard
   * buffer until empty) before waiting in `poll_input_source` for a fresh key. A single 85ms press frequently gets
   * swallowed by that `3343` flush stage, so `tapConfirmed` wastes 800ms per failed attempt and callers race ahead.
   * Instead pulse short 60ms presses every ~150ms (between pulses BIOS buffer is empty so `3343` exits into the
   * non-flushing `poll_input_source` wait) and STOP starting new pulses the instant `key_raw` increments — one key
   * per call, typically <250ms, never double-typing digits. Zero RAM writes.
   */
  private async tapNumpadKey(code: number, maxMs = 1800): Promise<boolean> {
    if (!this.dos || !this.obs) return false;
    const obs = this.obs;
    // 0000:542E keypad reader calls `read_key` (0000:4054 -> `key_code` hook at 0x405E), NOT translate_key (`key_raw`).
    // Watch BOTH counters: whichever hook increments proves the kernel consumed this key -> stop pulsing immediately.
    const hits = () => obs.hookHits('key_raw') + (obs.hookHits('key_code') || 0);
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs) {
      if (!this.numpadActiveNow()) return false;
      const before = hits();
      await this.tapKey(code, 50);
      if (hits() !== before) return true;
      const pEnd = Date.now() + 90;
      while (Date.now() < pEnd) {
        if (hits() !== before) return true;
        await sleep(12);
      }
    }
    return false;
  }

  /** Send one digit 0..9 to the active numeric keypad (serialized so rapid taps never interleave). */
  numpadDigit(digit: number): Promise<void> {
    const d = Math.max(0, Math.min(9, Math.floor(digit)));
    return this.enqueueNumpad(async () => {
      if (!this.obs || !this.obs.armed) return;
      if (!this.numpadActiveNow() && !(await this.waitNumpadReady(1500))) return;
      await this.tapNumpadKey(Key['0'] + d);
    });
  }

  /** Confirm current numeric input with real ENTER (592A itself validates min..max and re-prompts on out-of-range). */
  numpadConfirm(): Promise<void> {
    return this.enqueueNumpad(async () => {
      if (!this.obs || !this.obs.armed) return;
      if (!this.numpadActiveNow() && !(await this.waitNumpadReady(1500))) return;
      await this.tapNumpadKey(Key.ENTER);
    });
  }

  /** Clear current numpad entry buffer (5597 maps 0x3E -> clear buffer; PageDown scan 0x51 maps to 0x3E). */
  numpadClear(): Promise<void> {
    return this.enqueueNumpad(async () => {
      if (!this.obs || !this.obs.armed) return;
      if (!this.numpadActiveNow() && !(await this.waitNumpadReady(1500))) return;
      this.subCacheClearer?.();
      await this.tapNumpadKey(Key.PAGEDOWN);
    });
  }

  /**
   * Close original numeric keypad 592A safely via real keys. Original 5597/592A has NO ESC handler and outer 592A
   * rejects any value outside [min, max] back to input — so typing hardcoded '0' loops forever whenever min > 0
   * (e.g. gambling bet numpad 2E09:17E3/01E8 where min = 10 gold, shipyard sliders). Read live min from 592A's EBP
   * stack frame via obs.readNumberPadRange() and enter `min` (always accepted by kernel). At most 2 attempts.
   */
  private async waitNumpadReady(ms: number): Promise<boolean> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (!this.obs || !this.obs.armed) return false;
      if (this.numpadActiveNow()) return true;
      await sleep(40);
    }
    return this.numpadActiveNow();
  }

  numpadZeroExit(): Promise<void> {
    return this.enqueueNumpad(async () => {
      await this.waitNumpadReady(2500);
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!this.obs || !this.obs.armed) return;
        if (!await this.waitNumpadReady(1800)) return;
        const range = this.obs.readNumberPadRange?.() ?? null;
        let exitVal = 0;
        if (range && Number.isFinite(range.min) && Number.isFinite(range.max) && range.min <= range.max) {
          exitVal = Math.trunc(range.min);
          if (exitVal < 0) exitVal = 0;
          if (range.max >= 0 && exitVal > range.max) exitVal = Math.trunc(range.max);
        }
        this.subCacheClearer?.();
        await this.tapNumpadKey(Key.PAGEDOWN);
        const digits = String(exitVal);
        for (const ch of digits) {
          if (!this.numpadActiveNow()) break;
          await this.tapNumpadKey(Key['0'] + Number(ch));
        }
        if (!this.numpadActiveNow()) return;
        await this.tapNumpadKey(Key.ENTER);
        await sleep(160);
        if (!this.numpadActiveNow()) return;
      }
    });
  }

  private lastBoxMouseAt = -10000;

  /**
   * Close a pure 490B information box via a real LEFT MOUSE click ONLY (never Enter, never cancelMacro()).
   * Synchronous guard immediately before sendMouseButton is atomic w.r.t. guest CPU on main-thread dosboxDirect:
   * checks `isStillBox()` and `!menuLoopActive()` in the same task so a box closing into a menu can NEVER turn
   * this click/Enter into a stray menu Enter. Returns true only if the mouse press was dispatched.
   */
  dismissBoxMouseOnly(isStillBox: () => boolean, throttleMs = 550): Promise<boolean> {
    return this.boxMouseChainTask(isStillBox, throttleMs);
  }

  private boxMouseChain: Promise<void> = Promise.resolve();

  private boxMouseChainTask(isStillBox: () => boolean, throttleMs: number): Promise<boolean> {
    let ok = false;
    const p = this.boxMouseChain.then(async () => {
      const waitMs = Math.max(0, throttleMs - (Date.now() - this.lastBoxMouseAt));
      if (waitMs > 0) await sleep(waitMs);
      if (!this.dos || !this.obs || !this.obs.armed) return;
      if (!isStillBox() || this.menuLoopActive()) return;
      // Atomic synchronous section w.r.t. guest CPU: verify & press in same JS turn (no await between check and press)
      const still = isStillBox() && !this.menuLoopActive();
      if (!still) return;
      this.lastBoxMouseAt = Date.now();
      this.dos.ci.sendMouseButton(0, true);
      await sleep(30);
      this.dos.ci.sendMouseButton(0, false);
      ok = true;
    });
    this.boxMouseChain = p.catch(() => undefined);
    return p.then(() => ok, () => false);
  }

  /** Read-only wrappers for sibling macro controllers (tradeRunner / saveRunner / seaPilot helpers). */
  isMenuLoopActiveNow(): boolean { return this.menuLoopActive(); }
  isListLoopActiveNow(): boolean { return this.listLoopActive(); }
  isNumpadActiveNowPublic(): boolean { return this.numpadActiveNow(); }
  readMenuLoopCountNow(): number { return this.readLiveMenuCount(); }

  /**
   * Fill MAX on the original 592A/5597 keypad using its NATIVE '0x3F' key (BIOS PageUp scan 0x49 -> 0x3F at 0x402F,
   * copies saved max argument words into entry and redraws at 0x5686). Does NOT press Enter (user reviews then confirms).
   */
  numpadMaxFill(): Promise<void> {
    return this.enqueueNumpad(async () => {
      if (!this.obs || !this.obs.armed) return;
      if (!this.numpadActiveNow() && !(await this.waitNumpadReady(1500))) return;
      this.subCacheClearer?.();
      await this.tapNumpadKey(Key.PAGEUP);
    });
  }

  /** Native MAX (PAGEUP -> 0x3F) immediately followed by ENTER. Serialized so PAGEUP and ENTER never race. */
  numpadMaxConfirm(): Promise<void> {
    return this.enqueueNumpad(async () => {
      if (!this.obs || !this.obs.armed || !this.numpadActiveNow()) return;
      this.subCacheClearer?.();
      await this.tapNumpadKey(Key.PAGEUP);
      await sleep(80);
      if (!this.numpadActiveNow()) return;
      await this.tapNumpadKey(Key.ENTER);
    });
  }

  private clampNumpadTarget(value: number): number | null {
    if (!this.obs) return null;
    const r = this.obs.readNumberPadRange?.() ?? null;
    let v = Math.max(0, Math.trunc(Number.isFinite(value) ? value : 0));
    if (r && Number.isFinite(r.min) && Number.isFinite(r.max) && r.min <= r.max) {
      if (r.min >= 0 && v < r.min) v = Math.trunc(r.min);
      if (v > r.max) v = Math.trunc(r.max);
    }
    return v;
  }

  /** Clear entry then type `value` clamped to kernel [min,max]; does NOT press Enter (user confirms). */
  numpadSetValue(value: number): Promise<void> {
    return this.enqueueNumpad(async () => {
      if (!this.obs || !this.obs.armed) return;
      if (!this.numpadActiveNow() && !(await this.waitNumpadReady(1500))) return;
      const target = this.clampNumpadTarget(value);
      if (target === null) return;
      this.subCacheClearer?.();
      await this.tapNumpadKey(Key.PAGEDOWN);
      for (const ch of String(target)) {
        if (!this.numpadActiveNow()) return;
        await this.tapNumpadKey(Key['0'] + Number(ch));
      }
    });
  }

  /** Adjust current echoed value by signed delta (clamped to kernel [min,max]); stays open for review. */
  numpadAdjust(currentEcho: string, delta: number): Promise<void> {
    const cur = Math.max(0, parseInt(String(currentEcho || '0').replace(/\D/g, ''), 10) || 0);
    return this.numpadSetValue(cur + Math.trunc(delta));
  }

  /**
   * Atomic runner helper: clear + type clamped value + ENTER on the serialized numpad chain, with up to 2 retries
   * only while the SAME keypad is still open (outer 592A rejects out-of-range values by re-opening input).
   * Zero memory writes; aborts early if `isStillValid` returns false or keypad closes.
   */
  numpadFillAndConfirm(value: number, isStillValid?: () => boolean): Promise<boolean> {
    return this.enqueueNumpad(async () => {
      const hasLiveVal = typeof (this.obs as unknown as { readNumberPadLiveValue?: unknown })?.readNumberPadLiveValue === 'function';
      await this.waitNumpadReady(2500);
      for (let attempt = 0; attempt < 4; attempt++) {
        if (!this.obs || !this.obs.armed) return false;
        if (!this.numpadActiveNow() && !(await this.waitNumpadReady(1800))) {
          // Keypad may have already closed normally (e.g. value accepted and left 592A)
          return !(isStillValid && isStillValid());
        }
        if (isStillValid && !isStillValid()) return false;
        const target = this.clampNumpadTarget(value);
        if (target === null) return false;
        this.subCacheClearer?.();
        await this.tapNumpadKey(Key.PAGEDOWN);
        for (const ch of String(target)) {
          if (!this.numpadActiveNow() && !(await this.waitNumpadReady(900))) return !(isStillValid && isStillValid());
          if (isStillValid && !isStillValid()) return false;
          await this.tapNumpadKey(Key['0'] + Number(ch));
        }
        if (!this.numpadActiveNow()) return !(isStillValid && isStillValid());
        if (isStillValid && !isStillValid()) return false;
        // Verify kernel stack value actually equals target BEFORE pressing ENTER:
        // 542E's initial flush_keys can swallow early pulses while key_code still increments, leaving 0 in buffer.
        if (hasLiveVal) {
          const vFn = () => (this.obs as unknown as { readNumberPadLiveValue: () => number | null }).readNumberPadLiveValue();
          const tV = Date.now();
          let matched = false;
          while (Date.now() - tV < 650) {
            const v = vFn();
            if (v !== null && v === target) { matched = true; break; }
            if (!this.numpadActiveNow() && !(await this.waitNumpadReady(300))) return !(isStillValid && isStillValid());
            await sleep(30);
          }
          if (!matched) continue; // re-clear & re-type on next attempt; never ENTER an unverified wrong value (e.g. swallowed 0)
        }
        if (isStillValid && !isStillValid()) return false;
        await this.tapNumpadKey(Key.ENTER);
        await sleep(150);
        if (!this.numpadActiveNow()) return true;
      }
      return !this.numpadActiveNow();
    });
  }

  private inSupplyFnStack(): boolean {
    return this.stackHasRange(0x1fd9, 0x80a1, 0x81a4, 32);
  }

  /** Sea 登陸 landing-point selector (0FEA:37D1 loop): linear cursor 0xA160 (0..0xA158-1),
   *  ASCII '4' (keycode 52) decrements (wrap), ASCII '6' (keycode 54) increments (wrap), Enter 0x0D confirms,
   *  ESC 0x1B cancels (returns 0xFF). Uses read_key 0x4054 (not translate_key key_raw) -> single tapKey + poll 0xA160. */
  async selectLandCandidate(targetIdx: number): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const target = Math.floor(targetIdx);
    if (!Number.isFinite(target) || target < 0) return;
    const token = ++this.macroToken;
    try {
      for (let step = 0; step < 32; step++) {
        if (token !== this.macroToken) return;
        if (!this.stackHasRange(0x0fea, 0x37d1, 0x382b, 24)) return;
        const count = this.readDgU16Safe(0xa158);
        const cur = this.readDgU16Safe(0xa160);
        if (count < 1 || count > 8 || target >= count) return;
        if (cur === target) {
          if (!this.stackHasRange(0x0fea, 0x37d1, 0x382b, 24) || this.readDgU16Safe(0xa160) !== target) continue;
          await this.tapKey(Key.ENTER, 50);
          await sleep(150);
          return;
        }
        const fwd = (target - cur + count) % count;
        const back = (cur - target + count) % count;
        const key = fwd <= back ? 54 : 52; // '6' (+1) vs '4' (-1)
        const expected = fwd <= back ? ((cur + 1) % count) : ((cur - 1 + count) % count);
        await this.tapKey(key, 40);
        const t0 = performance.now();
        while (performance.now() - t0 < 320) {
          if (token !== this.macroToken || !this.stackHasRange(0x0fea, 0x37d1, 0x382b, 24)) return;
          const nowC = this.readDgU16Safe(0xa160);
          if (nowC === expected) break;
          await sleep(25);
        }
      }
    } finally {
      if (this.activeMacroTarget && this.activeMacroTarget.kind === 'land') this.activeMacroTarget = null;
    }
  }

  private lastLandEscAt = 0;

  closeLandSelector(): void {
    const now = performance.now();
    if (now - this.lastLandEscAt < 320) return;
    if (!this.stackHasRange(0x0fea, 0x37d1, 0x382b, 24)) return;
    this.lastLandEscAt = now;
    this.macroToken++;
    void this.tapKey(Key.ESC, 60);
  }

  /** Move cursor on harbor 補給 supply grid (1FD9:80A1, P=4) and press Enter ONCE. Never types into an open 592A keypad. */
  async selectSupplyCell(targetIdx: number): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    if (this.obs.readDgroupU8(0xcae) === 0xff) return;
    const target = Math.floor(targetIdx);
    if (!Number.isFinite(target) || target < 0) return;
    const token = ++this.macroToken;
    const pin = { kind: 'grid' as const, index: target, at: performance.now() };
    this.activeMacroTarget = pin;
    try {
      for (let step = 0; step < 56; step++) {
        if (token !== this.macroToken) return;
        if (!this.stackHasRange(0x1fd9, 0x80a1, 0x81a4, 32)) return;
        if (this.numpadActiveNow()) return;
        const count = this.readDgU16Safe(0xa158);
        const cur = this.readDgU16Safe(0xa160);
        if (count < 8 || count > 48 || count % 4 !== 0 || target >= count) return;
        if (cur === target) {
          if (!this.menuLoopActive() && !(await this.menuLoopActiveSoft(3, 45))) return;
          if (token !== this.macroToken || !this.menuLoopActive() || this.numpadActiveNow()) return;
          if (!this.stackHasRange(0x1fd9, 0x80a1, 0x81a4, 32) || this.readDgU16Safe(0xa160) !== target) continue;
          await this.tapConfirmed(Key.ENTER, token, 380);
          return; // ONE Enter only: next state is either 592A numpad or mode toggle back on supply grid
        }
        const mlp = this.obs.readMenuLoopParams();
        const p = mlp && mlp.p !== 13 ? mlp.p : 4;
        const hStep = mlp ? mlp.dl : 1;
        const path = InputGate.planMenuKeyPath(cur, target, p, hStep, count);
        const key = path.length > 0 ? path[0] : (cur < target ? Key.DOWN : Key.UP);
        const expected = InputGate.menuCursorAfter(cur, key, p, hStep, count);
        await this.tapKeyUntil(key, token, () => this.menuLoopActive() && this.readLiveCursor() === expected, 240, 30);
        if (token !== this.macroToken || this.numpadActiveNow()) return;
        if (this.readDgU16Safe(0xa160) === cur) {
          await this.tapConfirmed(key, token, 180);
        }
      }
    } finally {
      // Pin identity alone protects newer macros' pins; requiring macroToken === token here leaked stale pins
      // whenever an external ++macroToken aborted the macro, sticking isMenuMacroActive() permanently true.
      if (this.activeMacroTarget === pin) this.activeMacroTarget = null;
    }
  }

  /**
   * Queued version of `selectGridCell` for in-place stepper/toggle panels (RatioPanel, EnvSettings).
   * Rapid clicks are serialized on a promise chain instead of cancelling each other via macroToken,
   * so clicking '＋' 3 times reliably applies 3 increments. Explicit cancelMacro()/physical key clears pending items.
   */
  selectGridCellQueued(targetIdx: number): Promise<void> {
    const epoch = this.gridTapEpoch;
    const run = this.gridTapChain.then(async () => {
      if (epoch !== this.gridTapEpoch) return;
      await this.selectGridCell(targetIdx);
      await sleep(90); // let kernel slider redraw and return to poll point before next queued click
    });
    this.gridTapChain = run.catch(() => undefined);
    return run;
  }

  /** Select cell `targetIdx` (0-based linear) in a character_select grid via real direction keys + ONE Enter. */
  async selectGridCell(targetIdx: number): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const target = Math.floor(targetIdx);
    if (!Number.isFinite(target) || target < 0) return;
    const token = ++this.macroToken;
    const pin = { kind: 'grid' as const, index: target, at: performance.now() };
    this.activeMacroTarget = pin;
    try {
      for (let step = 0; step < 60; step++) {
        if (token !== this.macroToken) return;
        if (!this.stackHasRange(0x0fea, 0x46c7, 0x46d0, 16)) return; // left character_select
        if (this.inSupplyFnStack()) return; // supply grid belongs to quickSupply / manual DOS flow
        const count = this.readDgU16Safe(0xa158);
        const rawCols = this.readDgU16Safe(0xa156);
        const cur = this.readDgU16Safe(0xa160);
        if (count < 1 || count > 64 || target >= count) return;
        if (cur === target) {
          if (!this.menuLoopActive()) {
            if (!await this.menuLoopActiveSoft(4, 50)) return;
          }
          if (token !== this.macroToken || !this.menuLoopActive()) continue;
          if (this.readDgU16Safe(0xa160) !== target || !this.stackHasRange(0x0fea, 0x46c7, 0x46d0, 16)) continue;
          await this.tapConfirmed(Key.ENTER, token, 380);
          return; // never send a second Enter into a follow-up prompt
        }
        // character_select always sets DG[0xA156]=0 (0x46A5) and passes real column stride via AL to menu_handler;
        // read exact P from live menu_loop stack frame instead of 0xA156.
        const mlp = this.obs.readMenuLoopParams();
        const p = mlp && mlp.p !== 13 ? mlp.p : (rawCols >= 1 && rawCols <= 20 ? rawCols : 1);
        const hStep = mlp ? mlp.dl : (p === 1 ? 0 : 1);
        const path = InputGate.planMenuKeyPath(cur, target, p, hStep, count);
        const key = path.length > 0
          ? path[0]
          : (cur < target ? Key.DOWN : Key.UP);
        const expected = InputGate.menuCursorAfter(cur, key, p, hStep, count);
        await this.tapKeyUntil(key, token, () => this.menuLoopActive() && this.readLiveCursor() === expected, 240, 30);
        if (token !== this.macroToken) return;
        const after = this.readDgU16Safe(0xa160);
        if (after === cur) {
          await this.tapConfirmed(key, token, 200);
          if (token !== this.macroToken) return;
        }
      }
    } finally {
      // Pin identity alone protects newer macros' pins; requiring macroToken === token here leaked stale pins
      // whenever an external ++macroToken aborted the macro, sticking isMenuMacroActive() permanently true.
      if (this.activeMacroTarget === pin) this.activeMacroTarget = null;
    }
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

  /**
   * Exact cursor transition of `name_grid_init` (2E09:26A5) arrows and ESC table toggle.
   * Machine-code verified from 2E09:27F1 (RIGHT), 0x285B (LEFT), 0x28AF (UP), 0x28EF (DOWN), 0x27DC (ESC):
   * cursor index c in DG[0xA160]: 0..7 bottom function bar (0 = 結束 returning code 2, 2 = 決定 returning code 1),
   * 10..29 candidate strip (stride 5), 30..89 main character grid (stride 12 over 30..77), 89/90/91 side buttons.
   * ESC never closes this grid; it only switches cursor between 30 (main) and 10 (candidate).
   */
  private static nameGridStep(c: number, key: number): number {
    let nx = c;
    if (key === Key.ESC) {
      nx = c < 30 ? 30 : 10;
    } else if (key === Key.RIGHT) {
      if (c === 89) nx = 91;
      else if (c === 90) nx = 30;
      else if (c === 91) nx = 90;
      else if (c < 30) nx = c <= 24 ? c + 5 : c - 25;
      else nx = (c - 30) % 12 === 11 ? c - 11 : c + 1;
    } else if (key === Key.LEFT) {
      if (c === 30) nx = 90;
      else if (c === 90) nx = 91;
      else if (c === 91) nx = 89;
      else if (c >= 30) nx = (c - 30) % 12 === 0 ? c + 11 : c - 1;
      else nx = c >= 5 ? c - 5 : c + 25;
    } else if (key === Key.UP) {
      if (c > 89) nx = c;
      else if (c >= 30) nx = c < 42 ? c + 48 : c - 12;
      else nx = c % 5 === 0 ? c + 4 : c - 1;
    } else if (key === Key.DOWN) {
      if (c > 89) nx = c;
      else if (c >= 30) nx = c <= 77 ? c + 12 : c - 48;
      else nx = c % 5 === 4 ? c - 4 : c + 1;
    }
    return nx >= 0 && nx <= 91 ? nx : c;
  }

  private static planNameGridPath(cur: number, target: number): number[] {
    if (cur === target) return [];
    if (cur < 0 || cur > 91) return [];
    const order = [Key.UP, Key.LEFT, Key.DOWN, Key.RIGHT, Key.ESC];
    const prev = new Int16Array(92).fill(-1);
    const prevKey = new Int16Array(92).fill(0);
    const q: number[] = [cur];
    prev[cur] = cur;
    for (let qi = 0; qi < q.length; qi++) {
      const c = q[qi];
      for (const k of order) {
        const nx = InputGate.nameGridStep(c, k);
        if (nx === c || prev[nx] !== -1) continue;
        prev[nx] = c;
        prevKey[nx] = k;
        if (nx === target) {
          const out: number[] = [];
          let x = target;
          while (x !== cur) { out.push(prevKey[x]); x = prev[x]; }
          return out.reverse();
        }
        q.push(nx);
      }
    }
    return [];
  }

  /** True while original name_grid_init (2E09:26A5, mc=0x75) is running. */
  isNameGridOilActive(): boolean {
    return !!this.obs && this.obs.armed && this.readDgU16Safe(0xa158) === 0x75
      && this.stackHasRange(0x2e09, 0x26a5, 0x2aa0, 24);
  }

  /** Force-naming outer loops where name_grid_init return AL=2 (結束) or AL=3 (empty) re-opens the grid immediately. */
  private nameGridForceContext(): boolean {
    return this.stackHasRange(0x1fd9, 0xb11c, 0xb11d, 24)   // ship build delivery 1FD9:B11E jne loop
      || this.stackHasRange(0x1fd9, 0xab26, 0xab27, 24)     // palace 船舶援助 1FD9:AB26 jne loop
      || this.stackHasRange(0x0fea, 0x0289, 0x028a, 24);    // capture naming 0FEA:0289 jne loop
  }

  /**
   * Oil NameGridPicker click: move cursor c (DG[0xA160]) to `targetC` using exact nameGridStep BFS with
   * SINGLE real key taps (name_grid uses read_key 0x4054, NOT translate_key key_raw -> never tapConfirmed here),
   * then send exactly ONE real Enter at targetC and stop (no follow-up Enter ever).
   * Serialized on a promise chain so rapid clicks never interleave keystrokes; physical keys / cancelMacro()
   * bump macroToken and nameGridQueueEpoch and cancel both the running step loop and queued items immediately.
   */
  nameGridActivate(targetC: number): Promise<void> {
    const target = Math.floor(targetC);
    if (!Number.isFinite(target) || target < 0 || target > 91) return Promise.resolve();
    const enqueueEpoch = this.nameGridQueueEpoch;
    const run = this.nameGridChain.then(async () => {
      if (enqueueEpoch !== this.nameGridQueueEpoch) return;
      await this.runNameGridActivateStep(target);
    }).catch(() => undefined);
    this.nameGridChain = run;
    return run;
  }

  private async runNameGridActivateStep(target: number): Promise<void> {
    if (!this.obs || !this.obs.armed || !this.isNameGridOilActive()) return;
    const token = this.macroToken; // do NOT increment macroToken: later queued clicks must not kill this run
    const epoch = this.nameGridQueueEpoch;
    const alive = () => token === this.macroToken && epoch === this.nameGridQueueEpoch && this.isNameGridOilActive();
    this.nameGridHighlightC = target;
    try {
      const tStart = performance.now();
      for (let step = 0; step < 70 && performance.now() - tStart < 12_000; step++) {
        if (!alive()) return;
        const cur = this.readLiveCursor();
        if (cur === target) break;
        const path = InputGate.planNameGridPath(cur, target);
        if (path.length === 0) { await sleep(60); continue; }
        const key = path[0];
        const expected = InputGate.nameGridStep(cur, key);
        await this.tapKey(key, 40);
        const tK = performance.now();
        let moved = false;
        while (performance.now() - tK < 300) {
          if (!alive()) return;
          if (this.readLiveCursor() === expected) { moved = true; break; }
          await sleep(10);
        }
        if (!moved) await sleep(45);
      }
      if (!alive() || this.readLiveCursor() !== target) return;
      // Single Enter tap; never retry Enter blindly into follow-up screens.
      await this.tapKey(Key.ENTER, 50);
      await sleep(120);
    } finally {
      if (epoch === this.nameGridQueueEpoch && this.nameGridHighlightC === target) this.nameGridHighlightC = null;
    }
  }

  /** Safe single ESC for oil character_select panels (env settings, ratio sliders, GridPicker). Never double-exits. */
  async closeCharacterSelectOnce(): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const now = performance.now();
    if (now - this.lastCsEscAt < 600) return;
    this.lastCsEscAt = now;
    this.cancelMacro();
    // Multi-toggle grids (e.g. dice keep loop 13E1) briefly leave character_select between toggles; wait up to
    // 1.4s for its live menu_loop before delivering ONE confirmed ESC so clicks right after a toggle still land.
    const t0 = performance.now();
    while (performance.now() - t0 < 1400) {
      if (this.stackHasRange(0x0fea, 0x46c7, 0x46d0, 16) && this.menuLoopActive()) {
        await this.tapConfirmed(Key.ESC, undefined, 220);
        return;
      }
      await sleep(70);
    }
  }

  /**
   * DOS-fallback name grid helper (only reached when oil NameGridPicker is not active, e.g. captureNaming inside
   * encounter). On cancelable flows drives to 「結束」 (c=0, AL=2). On FORCE flows (AL=2 re-opens forever!), drives
   * to 「決定」 (c=2) and presses Enter ONLY if draft buffer (u16 0xBB40) is non-empty; if empty, moves cursor to
   * first available character cell and returns without Enter so the player can pick a character and confirm.
   */
  async completeNameGridKeepOriginal(): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    const forceCtx = this.nameGridForceContext();
    const inGrid = () => this.readLiveMenuCount() === 0x75 && this.stackHasRange(0x0fea, 0x3572, 0x35dc, 24);
    const firstCharC = (): number => {
      const cb = this.obs ? this.obs.readDgroup(0xb5da, 120) : new Uint8Array(0);
      const lastIdx = Math.min(59, Math.max(0, this.readDgU16Safe(0xbb56)));
      for (let i = 0; i <= lastIdx && i < 60; i++) {
        const w = cb[i * 2] | (cb[i * 2 + 1] << 8);
        if (w !== 0 && w !== 0xffff) return 30 + i;
      }
      return 30;
    };
    const moveTo = async (target: number): Promise<boolean> => {
      const tStart = performance.now();
      let misses = 0;
      for (let step = 0; step < 70 && performance.now() - tStart < 12_000; step++) {
        if (token !== this.macroToken || !inGrid()) return false;
        const cur = this.readLiveCursor();
        if (cur === target) return true;
        const path = InputGate.planNameGridPath(cur, target);
        if (path.length === 0) { await sleep(80); continue; }
        const key = path[0];
        const expected = InputGate.nameGridStep(cur, key);
        await this.tapKey(key, 40);
        const tK = performance.now();
        let moved = false;
        while (performance.now() - tK < 320) {
          if (token !== this.macroToken) return false;
          if (!inGrid() || this.readLiveCursor() === expected) { moved = true; break; }
          await sleep(10);
        }
        if (moved) { misses = 0; continue; }
        misses += 1;
        if (misses >= 3) { await sleep(160); misses = 0; }
      }
      return inGrid() && this.readLiveCursor() === target;
    };

    if (forceCtx && this.readDgU16Safe(0xbb40) === 0) {
      await moveTo(firstCharC());
      return; // never press Enter on empty force-name draft (kernel would return AL=3 and reopen forever)
    }
    const targetC = forceCtx ? 2 : 0;
    if (!await moveTo(targetC)) return;
    if (!inGrid() || token !== this.macroToken) return;
    if (forceCtx && this.readDgU16Safe(0xbb40) === 0) return;
    await this.tapKey(Key.ENTER, 45);
    const tWait = performance.now();
    while (performance.now() - tWait < 1800) {
      if (token !== this.macroToken || !inGrid()) return;
      await sleep(30);
    }
  }

  /**
   * One-click new game with the original default hero name and non-interactive prologue skipped.
   * Uses ONLY real key presses confirmed via key_raw. The original kernel always opens its name grid
   * after confirming a hero (0FEA:66C4 -> 0FEA:6617, prompt: choose 結束 to keep default name); we drive
   * that grid automatically to 結束 so the player never sees or edits a name dialog. After the final
   * 「可以了嗎？」=是 we advance non-interactive prologue pages via confirmed Enter and STOP the instant
   * the port town loop is idle, leaving all port/door stories to the player. Physical keys cancel via
   * cancelMacro() -> ngRunToken bump.
   */
  async startNewGameDirect(heroIndex: number): Promise<boolean> {
    if (!this.dos || !this.obs || !this.obs.armed || heroIndex < 0 || heroIndex > 5) return false;
    const runId = ++this.ngRunToken;
    const alive = () => this.ngRunToken === runId && !!this.obs && this.obs.armed;

    const waitCond = async (pred: () => boolean, ms: number): Promise<boolean> => {
      const t0 = performance.now();
      while (performance.now() - t0 < ms) {
        if (!alive()) return false;
        try {
          if (pred()) return true;
        } catch {
          // transient stack/DGROUP read race: retry
        }
        await sleep(90);
      }
      return false;
    };

    const onSix = await waitCond(() => this.readLiveMenuCount() === 6 && this.menuOnStack(), 6_000);
    if (!onSix || !alive()) return false;
    await this.selectMenuItem(heroIndex, 6, Key.RIGHT);
    if (!alive()) return false;

    const gotConfirm1 = await waitCond(() => this.readLiveMenuCount() === 2 && this.menuOnStack(), 15_000);
    if (!gotConfirm1 || !alive()) return false;
    await sleep(150);
    if (!alive() || this.readLiveMenuCount() !== 2) return false;
    await this.selectMenuItem(0, 2);
    if (!alive()) return false;

    const gotNameGrid = await waitCond(() => this.readLiveMenuCount() === 0x75, 15_000);
    if (!gotNameGrid || !alive()) return false;
    await this.finishNameGridWithDefault();
    if (!alive()) return false;
    await waitCond(() => this.readLiveMenuCount() !== 0x75, 10_000);
    if (!alive()) return false;

    const gotConfirm2 = await waitCond(() => this.readLiveMenuCount() === 2 && this.menuOnStack(), 15_000);
    if (!gotConfirm2 || !alive()) return false;
    await sleep(150);
    if (!alive() || this.readLiveMenuCount() !== 2) return false;
    await this.selectMenuItem(0, 2);
    if (!alive()) return false;

    const inTownLoop = (): boolean => {
      try {
        if (!this.obs) return false;
        if ((this.obs.readDgroup(0xcae, 1)[0] ?? 0xff) === 0xff) return false;
        const st = this.obs.stack();
        for (let j = 0; j < Math.min(st.length, 16); j++) {
          const [ss, os] = st[j].split(':');
          if (parseInt(ss, 16) === 0x0fea) {
            const off = parseInt(os, 16);
            if (off >= 0xba28 && off < 0xbcab) return true;
          }
        }
        return false;
      } catch {
        return false;
      }
    };

    const tStart = performance.now();
    while (performance.now() - tStart < 65_000 && alive()) {
      if (inTownLoop()) {
        await sleep(350);
        if (inTownLoop() && alive()) return true;
      }
      await this.tapConfirmed(Key.ENTER, this.macroToken);
      await sleep(240);
    }
    return inTownLoop();
  }

  /** One-click Dock macro: at sea opens sea_menu via F4 (0x19 -> 0x3D, sea_turn item 12) and picks 靠港 (index 2). */
  async dockAtPort(): Promise<void> {
    if (!this.dos || !this.obs || !this.obs.armed) return;
    if ((this.obs.readDgroup(0xcae, 1)[0] ?? 0xff) !== 0xff) return;
    this.onUserKeyFn?.();
    const token = ++this.macroToken;
    await this.tapKey(Key.F4, 90);
    for (let i = 0; i < 40; i++) {
      await sleep(90);
      if (token !== this.macroToken) return;
      // Require menu_loop itself (0x4467 / 0x3F50..0x442D), not broad menuOnStack() which includes shared
      // wait_input (0x3EE0) frames present on idle sea even when no menu is open.
      if (!this.menuLoopActive()) continue;
      const mc = this.readLiveMenuCount();
      if (mc === 6) {
        const disB = this.obs.readDgroup(0xa14c, 2);
        const dis = disB.length === 2 ? (disB[0] | (disB[1] << 8)) : 0;
        if ((dis & (1 << 2)) !== 0) { this.actionNotice = '內核判斷目前不可在此靠港（靠港項被禁用），請再駛近碼頭或先停船'; return; } // 靠港 disabled by kernel
        await this.selectMenuItem(2, 6);
        return;
      }
    }
  }

  /**
   * Move battle 13x12 window cursor to board-absolute hex (targetCol, targetRow) via fast verified arrow keys.
   * Uses live window origin (u8 0x9BEF/0x9BF0) and live cursor index DG[0xA160] every step, only non-wrapping
   * directional moves toward the target window cell with key_raw/key_code + cursor-change confirmation.
   * NEVER writes RAM. By default (`pressEnter = false`) stops highlight on target so UI can preview & confirm.
   */
  async stepBattleCursorTo(
    targetCol: number,
    targetRow: number,
    getBattle: () => { cursorCol: number; cursorRow: number; selectingGrid: boolean } | null,
    pressEnter = false,
  ): Promise<boolean> {
    if (!this.dos || !this.obs || !this.obs.armed) return false;
    const token = ++this.macroToken;
    const tc = Math.floor(targetCol), tr = Math.floor(targetRow);
    if (!Number.isFinite(tc) || !Number.isFinite(tr) || tc < 0 || tr < 0 || tc >= 52 || tr >= 48) return false;
    const u8d = (o: number) => this.obs!.readDgroup(o, 1)[0] ?? 0;
    const u16d = (o: number) => { const b = this.obs!.readDgroup(o, 2); return b.length >= 2 ? (b[0] | (b[1] << 8)) : 0; };
    let stuckCount = 0;

    for (let step = 0; step < 64; step++) {
      if (token !== this.macroToken) return false;
      const cur = getBattle();
      if (!cur || !cur.selectingGrid) return false;
      const twc = u8d(0x9bef), twr = u8d(0x9bf0);
      const curIdx = u16d(0xa160);
      if (curIdx > 155) { await sleep(60); continue; }
      const inWin = tc >= twc && tc < twc + 13 && tr >= twr && tr < twr + 12;
      const wantIdx = inWin ? ((tc - twc) + (tr - twr) * 13) : (Math.max(0, Math.min(12, tc - twc)) + Math.max(0, Math.min(11, tr - twr)) * 13);
      const realCol = twc + (curIdx % 13), realRow = twr + Math.floor(curIdx / 13);
      if (curIdx === wantIdx && realCol === tc && realRow === tr) {
        if (pressEnter) {
          if (!this.menuLoopActive() && !await this.menuLoopActiveSoft(3, 40)) return false;
          if (token !== this.macroToken) return false;
          await this.tapKey(Key.ENTER, 75);
        }
        return true;
      }

      const ccx = curIdx % 13, ccy = Math.floor(curIdx / 13);
      const tcx = wantIdx % 13, tcy = Math.floor(wantIdx / 13);
      // Strictly non-wrapping steps toward target window coords (never wrap rows/columns in menu_loop P=13)
      let key: number = Key.RIGHT;
      if (ccx < tcx) key = Key.RIGHT;
      else if (ccx > tcx) key = Key.LEFT;
      else if (ccy < tcy) key = Key.DOWN;
      else if (ccy > tcy) key = Key.UP;

      await this.tapKeyUntil(key, token, () => {
        if (!this.menuLoopActive()) return false;
        const ni = u16d(0xa160);
        const nwin = u8d(0x9bef) | (u8d(0x9bf0) << 8);
        return ni !== curIdx || nwin !== (twc | (twr << 8));
      }, 200, 30);
      if (token !== this.macroToken) return false;
      await sleep(32);
      const afterIdx = u16d(0xa160);
      const afterWin = u8d(0x9bef) | (u8d(0x9bf0) << 8);
      if (afterIdx === curIdx && afterWin === (twc | (twr << 8))) {
        stuckCount++;
        if (stuckCount % 2 === 0) {
          // One direct pulse retry on stuck (may have hit flush_keys window)
          await this.tapKey(key, 40);
          await sleep(70);
        }
        if (stuckCount >= 8) return false; // never wander or press Enter off-target
      } else {
        stuckCount = 0;
      }
    }
    const fin = getBattle();
    return !!(fin && fin.selectingGrid && fin.cursorCol === tc && fin.cursorRow === tr);
  }

  // ---------------------------------------------------------------------------
  // Oil Sea Chart / Port Map / Voyage Log drivers (F1 sub-screens with custom loops).
  // Pure real-key delivery; zero guest RAM writes; every loop re-checks live context
  // before sending so no stray key ever leaks into the parent menu after closing.
  // ---------------------------------------------------------------------------

  /** F1 航海圖 (info_sea_chart 0FEA:DC2E) active: caller return 1FD9:0FBB or internal 0FEA:DC2E..0xDE70 frames. */
  seaChartActiveNow(): boolean {
    return this.stackHasRange(0x1fd9, 0x0fbb, 0x0fbc, 44) || this.stackHasRange(0x0fea, 0xdc2e, 0xde70, 30)
      || this.stackHasRange(0x0fea, 0x5ed0, 0x6111, 36);
  }

  /** Inside the 5F74/5ED6 grid-cursor loop (direction keys move 0xA160 cursor; ESC returns -1). */
  seaChartCursorModeNow(): boolean {
    return this.stackHasRange(0x0fea, 0x5ed0, 0x6111, 36);
  }

  /** Move the kernel's 5F74 chart cursor to grid cell (col,row) using real compass arrow keys. */
  async seaChartMoveToCell(targetCol: number, targetRow: number): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    for (let step = 0; step < 64; step++) {
      if (token !== this.macroToken || !this.seaChartActiveNow()) return;
      if (!this.seaChartCursorModeNow()) {
        // In zoomed 3359 view (or initial chart draw): short Enter returns to 5F74 cursor mode
        await this.tapKey(Key.ENTER, 60);
        await sleep(320);
        continue;
      }
      const rawCols = this.readDgU16Safe(0xbafe);
      const rawRows = this.readDgU16Safe(0xbb00);
      const cols = rawCols >= 10 && rawCols <= 200 ? rawCols : 90;
      const rows = rawRows >= 5 && rawRows <= 100 ? rawRows : 45;
      const tc = Math.max(0, Math.min(cols - 1, Math.floor(targetCol)));
      const tr = Math.max(0, Math.min(rows - 1, Math.floor(targetRow)));
      const cur = this.readDgU16Safe(0xa160);
      const cc = cur % cols;
      const cr = Math.floor(cur / cols);
      if (cc === tc && cr === tr && cur < cols * rows) return;
      // Prefer closing larger axis error first (col +/-1, row +/-cols per machine-code 5F74 branches)
      let key: number;
      if (cc !== tc && Math.abs(tc - cc) >= (cr !== tr ? 2 : 1)) {
        key = cc < tc ? Key.RIGHT : Key.LEFT;
      } else if (cr !== tr) {
        key = cr < tr ? Key.DOWN : Key.UP;
      } else {
        key = cc < tc ? Key.RIGHT : Key.LEFT;
      }
      const before = cur;
      await this.tapConfirmed(key, token, 110);
      if (token !== this.macroToken) return;
      const after = this.readDgU16Safe(0xa160);
      if (after === before) {
        // Boundary clamp or swallowed key: try other axis next pass instead of hammering same key
        await sleep(80);
        const cur2 = this.readDgU16Safe(0xa160);
        if (cur2 === before) {
          // Nudge along remaining axis if any so we never stall on a wrapped column edge
          const cr2 = Math.floor(cur2 / cols);
          if (cr2 !== tr) {
            await this.tapConfirmed(cr2 < tr ? Key.DOWN : Key.UP, token, 120);
          } else if (tc !== (cur2 % cols)) {
            await this.tapConfirmed(Key.RIGHT, token, 120);
          }
        }
      }
    }
  }

  /** Press Enter once in 5F74 cursor mode so kernel centers/zooms chart to current cursor cell. */
  async seaChartZoomCursor(): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    if (!this.seaChartActiveNow()) return;
    if (!this.seaChartCursorModeNow()) {
      // Already in zoomed view: toggle back to cursor mode first if requested while view active
      await this.seaChartBackToCursor();
      return;
    }
    await this.tapConfirmed(Key.ENTER, token, 380);
  }

  /** Leave 3359 any-key zoomed view and return to interactive 5F74 cursor mode. */
  async seaChartBackToCursor(): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    for (let i = 0; i < 10; i++) {
      if (token !== this.macroToken || !this.seaChartActiveNow()) return;
      if (this.seaChartCursorModeNow()) return;
      await this.tapKey(Key.ENTER, 60);
      await sleep(380);
    }
  }

  /** Close F1 航海圖 cleanly from either 5F74 cursor mode (ESC) or 3359 view (any key -> 5F74 -> ESC). */
  async closeSeaChart(): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    for (let i = 0; i < 12; i++) {
      if (token !== this.macroToken || !this.seaChartActiveNow()) return;
      // Short 60ms taps avoid 3359 two-stage flush swallowing; stop as soon as context leaves stack.
      await this.tapKey(Key.ESC, 60);
      await sleep(440);
    }
  }

  /** F1 海港地圖 (0FEA:E10F) active: waits in 3359 any-key loop (caller 1FD9:0FC9). */
  portMapActiveNow(): boolean {
    return this.stackHasRange(0x1fd9, 0x0fc9, 0x0fca, 44) || this.stackHasRange(0x0fea, 0xe10f, 0xe35f, 24);
  }

  /** Close F1 海港地圖 via 3359 any-key with short taps (ENTER never harms F1 menu if exited, and we stop on exit). */
  async closePortMap(): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const token = ++this.macroToken;
    for (let i = 0; i < 8; i++) {
      if (token !== this.macroToken || !this.portMapActiveNow()) return;
      await this.tapKey(Key.ENTER, 60);
      await sleep(450);
    }
  }

  /** F1 航海日誌 (0FEA:E47E) active (caller 1FD9:0FC2). */
  voyageLogActiveNow(): boolean {
    return this.stackHasRange(0x1fd9, 0x0fc2, 0x0fc3, 44) || this.stackHasRange(0x0fea, 0xe47e, 0xe788, 24);
  }

  /** Select paging button index (0 or 1 per live 0xA158 count) in voyage log's 38C2/382B button selector. */
  async voyageLogSelectIndex(targetIdx: number): Promise<void> {
    if (!this.obs || !this.obs.armed) return;
    const target = Math.floor(targetIdx);
    if (!Number.isFinite(target) || target < 0 || target > 1) return;
    const token = ++this.macroToken;
    if (!this.voyageLogActiveNow()) return;
    for (let step = 0; step < 8; step++) {
      if (token !== this.macroToken || !this.voyageLogActiveNow()) return;
      const count = this.readDgU16Safe(0xa158);
      if (count < 1 || count > 2 || target >= count) return;
      const cur = this.readDgU16Safe(0xa160);
      if (cur === target) {
        this.subCacheClearer?.();
        this.voyageLogRedrawCb?.();
        await this.tapConfirmed(Key.ENTER, token, 380);
        return; // one Enter only; page redraw happens in kernel, never auto-close
      }
      await this.tapConfirmed(cur < target ? Key.DOWN : Key.UP, token, 150);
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
