/**
 * Route B kernel page: the original 1994 DOS program runs unmodified inside
 * DOSBox (compiled to WASM). This layer only boots it via boot.ts, mirrors the
 * framebuffer to a canvas, and exposes emulator handles for tooling.
 *
 * Nothing here interprets game rules: menus, economy, sailing and story are
 * whatever the original machine code does.
 *
 * URL options: ?noauto=1  do not boot automatically (tooling calls bootDOS())
 *              ?backend=dosbox|dosbox-x|dosbox-x-debug
 *              ?canvas=1  let the backend render to the canvas itself
 *              ?observe=1 stage the observation tracer (UW2TRACE.COM) before the game and run the
 *                        event bridge (observe.ts): window.__DOS__.observer.events / .on(fn)
 *              &hooks=a,b arm only these hooks (attribution experiments in tools/dos_re/hookdiff.py)
 *              ?nosave=1  do not keep the program's save files in the browser (saves.ts)
 */
import { bootKernel, defaultConf, Key, type BootOptions, type KernelHandle } from './boot';

export { Key, defaultConf, type BootOptions };

const logEl = document.getElementById('log') as HTMLPreElement;
const canvas = document.getElementById('screen') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const lines: string[] = [];
function log(msg: string): void {
  const t = new Date().toISOString().slice(11, 23);
  lines.push(`${t} ${msg}`);
  if (lines.length > 600) lines.shift();
  logEl.textContent = lines.join('\n');
  logEl.scrollTop = logEl.scrollHeight;
}

const query = new URLSearchParams(location.search);

export async function bootDOS(opts: BootOptions = {}): Promise<KernelHandle> {
  return bootKernel({
    ...opts,
    onLog: log,
    onFrame: (img) => {
      if (img.width !== canvas.width || img.height !== canvas.height) {
        canvas.width = img.width;
        canvas.height = img.height;
      }
      ctx.putImageData(img, 0, 0);
    },
    onTick: (events) => {
      for (const e of events) {
        if (e.kind === 'text') log(`text ${e.caller} (${e.x},${e.y}) c${e.color}/a${e.attr} ${JSON.stringify(e.text)}`);
      }
    },
  });
}

const alias: Record<string, number> = {
  Enter: Key.ENTER, Escape: Key.ESC, ' ': Key.SPACE, Tab: Key.TAB, Backspace: Key.BACKSPACE,
  ArrowUp: Key.UP, ArrowDown: Key.DOWN, ArrowLeft: Key.LEFT, ArrowRight: Key.RIGHT,
};
function bindKeyboard(): void {
  const keyboard = (e: KeyboardEvent, pressed: boolean) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k: number | undefined = e.key.length === 1 ? (Key as Record<string, number>)[e.key.toLowerCase()] : alias[e.key];
    if (k === undefined) return;
    e.preventDefault();
    window.__DOS__.ci.sendKeyEvent(k, pressed);
  };
  window.addEventListener('keydown', (e) => window.__DOS__ && keyboard(e, true));
  window.addEventListener('keyup', (e) => window.__DOS__ && keyboard(e, false));
}
(window as any).bootDOS = bootDOS;
(window as any).defaultConf = defaultConf;
bindKeyboard();

if (query.get('noauto') !== '1') {
  bootDOS().catch((e) => log(`boot failed: ${e?.stack ?? e}`));
}
