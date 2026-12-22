/**
 * Vintage Brass Virtual Gamepad (`touchPad.ts`).
 *
 * Mounted outside the scaled `#stage` so touch targets ALWAYS stay native
 * 44–52px CSS pixels on mobile phones & tablets.
 * Auto-appears on touch devices whenever a DOS fallback subscreen is active
 * (e.g. market trade tables, save/load slots, name grid, password prompt, numpad)
 * or during naval battle; can also be toggled anytime from `#control-strip`.
 */
import { Key } from '../kernel/boot';
import type { InputGate } from './inputGate';

export class TouchPad {
  private root: HTMLElement;
  private input: InputGate;
  private onToggleDrawer: () => void;
  private numpadOpen = false;
  private numpadEl: HTMLElement;
  private userOverride: boolean | null = null;
  private lastVisible = false;

  constructor(root: HTMLElement, input: InputGate, onToggleDrawer: () => void) {
    this.root = root;
    this.input = input;
    this.onToggleDrawer = onToggleDrawer;
    this.numpadEl = this.buildNumpad();
    this.build();
  }

  private bindTap(btn: HTMLButtonElement, code: number): void {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add('pressed');
      void this.input.tapKey(code, 80);
    });
    const clear = () => btn.classList.remove('pressed');
    btn.addEventListener('pointerup', clear);
    btn.addEventListener('pointercancel', clear);
    btn.addEventListener('pointerleave', clear);
  }

  private bindHold(btn: HTMLButtonElement, code: number): void {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add('pressed');
      this.input.pressAndHoldStart(code);
    });
    const stop = () => {
      btn.classList.remove('pressed');
      this.input.pressAndHoldStop();
    };
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('pointerleave', stop);
  }

  private buildNumpad(): HTMLElement {
    const pad = document.createElement('div');
    pad.className = 'pad-numpad-drawer';
    pad.style.display = 'none';

    const fnRow = document.createElement('div');
    fnRow.className = 'pad-numpad-row fn';
    for (const [label, code] of [['F1', Key.F1], ['F2', Key.F2], ['F3', Key.F3], ['F4', Key.F4]] as Array<[string, number]>) {
      const b = document.createElement('button');
      b.className = 'pad-key';
      b.textContent = label;
      this.bindTap(b, code);
      fnRow.appendChild(b);
    }
    pad.appendChild(fnRow);

    const grid = document.createElement('div');
    grid.className = 'pad-numpad-grid';
    const keys: Array<[string, number]> = [
      ['7', Key['7']], ['8', Key['8']], ['9', Key['9']],
      ['4', Key['4']], ['5', Key['5']], ['6', Key['6']],
      ['1', Key['1']], ['2', Key['2']], ['3', Key['3']],
      ['0', Key['0']], ['←退', Key.BACKSPACE], ['空格', Key.SPACE],
    ];
    for (const [label, code] of keys) {
      const b = document.createElement('button');
      b.className = 'pad-key';
      b.textContent = label;
      this.bindTap(b, code);
      grid.appendChild(b);
    }
    pad.appendChild(grid);
    return pad;
  }

  private build(): void {
    this.root.innerHTML = '';

    // Left cluster: D-Pad
    const dpad = document.createElement('div');
    dpad.className = 'pad-dpad';
    const slots: Array<[string, number | null, string]> = [
      ['', null, 'empty'], ['↑', Key.UP, 'up'], ['', null, 'empty'],
      ['←', Key.LEFT, 'left'], ['', null, 'empty'], ['→', Key.RIGHT, 'right'],
      ['', null, 'empty'], ['↓', Key.DOWN, 'down'], ['', null, 'empty'],
    ];
    for (const [label, code, cls] of slots) {
      if (code === null) {
        const sp = document.createElement('div');
        sp.className = 'pad-dpad-spacer';
        dpad.appendChild(sp);
      } else {
        const b = document.createElement('button');
        b.className = `pad-dir ${cls}`;
        b.textContent = label;
        b.setAttribute('aria-label', cls);
        this.bindHold(b, code);
        dpad.appendChild(b);
      }
    }

    // Right cluster: Action buttons + keypad toggle
    const actions = document.createElement('div');
    actions.className = 'pad-actions';

    const okBtn = document.createElement('button');
    okBtn.className = 'pad-act ok';
    okBtn.textContent = '確認';
    this.bindTap(okBtn, Key.ENTER);

    const escBtn = document.createElement('button');
    escBtn.className = 'pad-act esc';
    escBtn.textContent = '取消';
    this.bindTap(escBtn, Key.ESC);

    const tabBtn = document.createElement('button');
    tabBtn.className = 'pad-act sub';
    tabBtn.textContent = '總覽';
    tabBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onToggleDrawer();
    });

    const numBtn = document.createElement('button');
    numBtn.className = 'pad-act sub';
    numBtn.textContent = '鍵盤';
    numBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.numpadOpen = !this.numpadOpen;
      this.numpadEl.style.display = this.numpadOpen ? 'flex' : 'none';
      numBtn.classList.toggle('active', this.numpadOpen);
    });

    actions.append(numBtn, tabBtn, escBtn, okBtn);
    this.root.append(dpad, this.numpadEl, actions);
  }

  setUserOverride(v: boolean | null): void {
    this.userOverride = v;
  }

  toggleUserOverride(currentlyVisible: boolean): boolean {
    const next = !currentlyVisible;
    this.userOverride = next;
    return next;
  }

  isVisible(): boolean {
    return this.lastVisible;
  }

  update(autoShouldShow: boolean): void {
    const visible = this.userOverride !== null ? this.userOverride : autoShouldShow;
    if (visible !== this.lastVisible) {
      this.lastVisible = visible;
      this.root.classList.toggle('visible', visible);
      if (!visible) {
        this.input.pressAndHoldStop();
      }
    }
  }
}
