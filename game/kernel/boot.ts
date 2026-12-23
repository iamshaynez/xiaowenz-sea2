/**
 * Shared boot module for both the raw kernel page (/kernel/) and the remaster
 * presentation layer (root / and /remaster/).
 *
 * Runs the unmodified 1994 DOS program inside js-dos (dosboxDirect on the main
 * thread), stages UW2TRACE.COM when observing, restores/persists save files in
 * IndexedDB (saves.ts), and pumps frames + observer events.
 *
 * Observation bridge (observe.ts / Observer.create) is attached ASYNCHRONOUSLY in the
 * background with retries and a per-attempt timeout, so slow/failed JSON asset requests
 * can never block the game itself from booting. The pump uses timers (not rAF) by default
 * so the observer keeps draining (and scene/menu state stays fresh) in background tabs.
 *
 * Callers that cover the frame with their own renderer can return false from
 * `shouldCaptureFrame()` to skip the 640x480 ImageData copy while keeping `obs.tick()`
 * draining every tick.
 */
import { Observer, type KernelEvent } from './observe';
import { loadSavedFiles, rememberFiles, syncSaves } from './saves';

declare global {
  interface Window {
    emulators: any;
    __DOS__: any;
    __WASM_EXPORTS__: any;
  }
}

const ROOT = new URL('../', document.baseURI);
const GAME_DIR = new URL('dos-game', ROOT).href;
const EMU_DIR = new URL('emulators/', ROOT).href;
const TOOLS_DIR = new URL('dos-tools', ROOT).href;

/**
 * js-dos v8 key codes = DOSBox `KBD_*` enum (NOT PC scancodes):
 * 0..255 is ASCII (uppercase letters, digits, space, punctuation), specials start at 256.
 */
export const Key = {
  ESC: 256, ENTER: 257, TAB: 258, BACKSPACE: 259, INSERT: 260, DELETE: 261,
  RIGHT: 262, LEFT: 263, DOWN: 264, UP: 265, PAGEUP: 266, PAGEDOWN: 267, HOME: 268, END: 269,
  CAPSLOCK: 280, NUMLOCK: 282, PAUSE: 284,
  SPACE: 32,
  A: 65, B: 66, C: 67, D: 68, E: 69, F: 70, G: 71, H: 72, I: 73,
  J: 74, K: 75, L: 76, M: 77, N: 78, O: 79, P: 80, Q: 81, R: 82,
  S: 83, T: 84, U: 85, V: 86, W: 87, X: 88, Y: 89, Z: 90,
  '0': 48, '1': 49, '2': 50, '3': 51, '4': 52, '5': 53,
  '6': 54, '7': 55, '8': 56, '9': 57,
  F1: 290, F2: 291, F3: 292, F4: 293, F5: 294, F6: 295, F7: 296, F8: 297, F9: 298, F10: 299, F11: 300, F12: 301,
  KP0: 320, KP1: 321, KP2: 322, KP3: 323, KP4: 324, KP5: 325, KP6: 326, KP7: 327, KP8: 328, KP9: 329,
  KPENTER: 335, LSHIFT: 340, LCTRL: 341, LALT: 342, RSHIFT: 344, RCTRL: 345, RALT: 346,
} as const;

export interface BootOptions {
  backend?: 'dosbox' | 'dosbox-x' | 'dosbox-x-debug';
  canvas?: boolean;
  conf?: string;
  autoexec?: string; // custom autoexec command lines (e.g. remaster skips launcher & OPEN.EXE intro)
  cycles?: string; // default cycles for this entry (URL ?cycles= still overrides)
  files?: string[]; // subset of manifest names (defaults to all)
  tools?: string[]; // extra host-built .COM tools from /dos-tools/, staged as GAME/<name>
  observe?: boolean;
  noSave?: boolean;
  hookFilter?: string[];
  shouldCaptureFrame?: () => boolean;
  onFrame?: (img: ImageData) => void;
  onTick?: (events: KernelEvent[]) => void;
  onObserver?: (obs: Observer) => void;
  onLog?: (msg: string) => void;
  useRaf?: boolean;
  exposeDebugGlobals?: boolean;
}

export interface KernelHandle {
  ci: any;
  emulators: any;
  named: Record<string, any>;
  raw: any;
  module: any;
  key: typeof Key;
  press: (...codes: number[]) => void;
  log: (msg: string) => void;
  syncSaves: () => void;
  ready: boolean;
  frameCount: number;
  image?: ImageData;
  observer?: Observer;
  stop: () => void;
}

const DEFAULT_AUTOEXEC = 'KOUKAI2.COM';
const OBSERVER_AUTOEXEC = `UW2TRACE.COM\n${DEFAULT_AUTOEXEC}`;

export function defaultConf(autoexec: string, query: URLSearchParams = new URLSearchParams(location.search), defaultCycles = 'auto'): string {
  return `[sdl]
fullscreen=false
fulldouble=false
sensitivity=100
waitonerror=true
priority=higher,normal
mapperfile=mapper-jsdos.map
usescancodes=true
vsync=false

[dosbox]
machine=${query.get('machine') ?? 'svga_s3'}
language=
captures=capture
memsize=16

[cpu]
core=${query.get('core') ?? 'auto'}
cputype=${query.get('cputype') ?? 'auto'}
cycles=${query.get('cycles') ?? defaultCycles}

[mixer]
nosound=false
rate=44100
blocksize=1024
prebuffer=20

[sblaster]
sbtype=none
oplmode=opl2
oplrate=44100

[render]
scaler=none

[autoexec]
@echo off
mount c .
c:
cd GAME
${autoexec}
`;
}

async function fetchGameEntries(files?: string[], tools: string[] = []): Promise<Array<{ path: string; contents: Uint8Array }>> {
  const names: string[] = files ?? await (await fetch(`${GAME_DIR}/manifest.json`)).json();
  const load = async (dir: string, name: string) => ({
    path: `GAME/${name}`,
    contents: new Uint8Array(await (await fetch(`${dir}/${name}`)).arrayBuffer()),
  });
  return Promise.all([...names.map((name) => load(GAME_DIR, name)), ...tools.map((name) => load(TOOLS_DIR, name))]);
}

function nameWasmExports(_mod: WebAssembly.Module, exports: any, _symbolsFile: string): Record<string, any> {
  const named: Record<string, any> = {};
  for (const name of Object.keys(exports)) named[name] = exports[name];
  return named;
}

function loadScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`cannot load ${url}`));
    document.head.appendChild(s);
  });
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      p,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Runtime-only sync_sleep scheduler on the js-dos Module instance (never edits emulators/ files).
 * Stock initMessageSyncSleep wakes via an immediate postMessage('ws-sync-sleep') loop that spins
 * thousands of times per second until Date.now() >= wakeUpAt. We schedule ONE setTimeout for
 * (wakeUpAt - now) and then send the exact same 'ws-sync-sleep' message; Module.receive and
 * mod.sync_wakeUp stay untouched. If the timer fires 1ms early, stock receive() re-posts ws-sync-sleep
 * itself until wakeUpAt is reached. If a sleep is somehow already active, fall back to stock sync_sleep.
 */
export function installTimerSyncSleep(ci: any): boolean {
  try {
    const mod = ci?.transport?.module;
    if (!mod || typeof mod.sync_sleep !== 'function') return false;
    if (mod.__uwTimerSleep) return true;
    const orig = mod.sync_sleep;
    mod.__uwTimerSleep = true;
    mod.sync_sleep = function timerSyncSleep(this: any, wakeUp: () => void) {
      if (mod.sync_wakeUp) return orig.call(this, wakeUp);
      mod.sync_wakeUp = wakeUp;
      const delay = mod.wakeUpAt !== undefined ? Math.max(0, mod.wakeUpAt - Date.now()) : 0;
      const postWake = () => {
        window.postMessage({ name: 'ws-sync-sleep', props: { sessionId: mod.sessionId } }, '*');
      };
      setTimeout(() => {
        if (!mod.alive) return;
        if (mod.paused === true) {
          const id = setInterval(() => {
            if (!mod.alive || mod.paused === false) {
              clearInterval(id);
              if (mod.alive) postWake();
            }
          }, 32);
        } else {
          postWake();
        }
      }, delay);
    };
    return true;
  } catch {
    return false;
  }
}

export async function bootKernel(opts: BootOptions = {}): Promise<KernelHandle> {
  const query = new URLSearchParams(location.search);
  const observe = opts.observe ?? (query.get('observe') === '1');
  const NO_SAVE = opts.noSave ?? (query.get('nosave') === '1');
  const hookFilter = opts.hookFilter ?? query.get('hooks')?.split(',');
  const log = opts.onLog ?? (() => {});
  const shouldCaptureFrame = opts.shouldCaptureFrame ?? (() => true);
  const exposeDebugGlobals = opts.exposeDebugGlobals ?? true;

  if (!window.emulators) await loadScript(new URL('emulators/emulators.js', ROOT).href);
  const emulators = window.emulators;
  emulators.pathPrefix = EMU_DIR;
  emulators.pathSuffix = '';
  const backend = opts.backend ?? (query.get('backend') as BootOptions['backend']) ?? 'dosbox';
  const symbols = backend.startsWith('dosbox-x') ? 'wdosbox-x.js.symbols' : 'wdosbox.js.symbols';

  const modules = await emulators.wasmModules();
  const wasm = await (backend === 'dosbox' ? modules.dosbox()
    : backend === 'dosbox-x-debug' ? modules.dosboxxDebug() : modules.dosboxx());

  wasm.instantiateWasm = (info: any, receiveInstance: any) =>
    WebAssembly.instantiate(wasm.wasmModule, info).then((source) => {
      const instance = source as unknown as WebAssembly.Instance;
      window.__WASM_EXPORTS__ = instance.exports;
      return receiveInstance(instance, wasm.wasmModule);
    });

  const tools = opts.tools ?? [...(query.get('tools')?.split(',') ?? []), ...(observe ? ['uw2trace.com'] : [])];
  const entries = await fetchGameEntries(opts.files, tools);
  // save files the program wrote in earlier sessions come last: the emulator writes the entries in
  // order, so these replace the pristine copies of the same names
  const saved = NO_SAVE ? [] : await loadSavedFiles();
  if (saved.length) log(`restored ${saved.map((f) => f.path).join(', ')}`);
  const conf = opts.conf ?? (query.get('conf') ? await (await fetch(query.get('conf')!)).text() : defaultConf(opts.autoexec ?? (observe ? OBSERVER_AUTOEXEC : DEFAULT_AUTOEXEC), query, opts.cycles ?? 'auto'));
  log(`staged ${entries.length} files, booting ${backend} ${emulators.version}`);
  const all = [...entries, ...saved, conf];
  const ci = backend === 'dosbox' ? await emulators.dosboxDirect(all, {}) : await emulators.dosboxXDirect(all, {});
  installTimerSyncSleep(ci);

  ci.events().onExit(() => log('exit'));
  ci.events().onMessage((type: string, ...args: any[]) => log(`[${type}] ${args.join(' ')}`));
  ci.events().onStdout((m: string) => log(`[stdout] ${m}`));
  ci.events().onFrameSize((w: number, h: number) => log(`frame ${w}x${h}`));

  const named = nameWasmExports(wasm.wasmModule, window.__WASM_EXPORTS__, symbols);
  let stopped = false;

  // Save files (KOUKAI2.DAT, USERNAME.DAT) are copied out of the emulator into IndexedDB.
  let saveWatch: ReturnType<typeof setInterval> | null = null;
  let saveInterval: ReturnType<typeof setInterval> | null = null;
  let watchTimer: ReturnType<typeof setInterval> | null = null;
  let saveWatchEnd = 0;
  let saveChangedAt = 0;
  const stopWatch = () => { if (saveWatch) clearInterval(saveWatch); saveWatch = null; };
  let syncing = false;
  const sync = (_why: 'watch' | 'exit' | 'pagehide' | 'interval' | 'manual') => {
    if (syncing || NO_SAVE) return;
    syncing = true;
    syncSaves(ci).then((names: string[]) => {
      if (names.length) log(`kept ${names.join(', ')} (browser storage)`);
      if (names.length) saveChangedAt = Date.now();
    })
      .catch((e: any) => log(`keeping save files failed: ${e?.message ?? e}`))
      .finally(() => { syncing = false; });
  };

  // Establish baseline signatures BEFORE any save watcher can store pre-existing factory files.
  if (!NO_SAVE) {
    await rememberFiles(ci).catch(() => undefined);
  }

  const dos: KernelHandle = {
    ci, emulators, named, raw: window.__WASM_EXPORTS__, module: ci.transport?.module ?? null,
    key: Key,
    press: (...codes: number[]) => { ci.simulateKeyPress(...codes); },
    log,
    syncSaves: () => sync('manual'),
    ready: true,
    frameCount: 0,
    stop: () => {
      stopped = true;
      stopWatch();
      if (saveInterval) clearInterval(saveInterval);
      if (watchTimer) clearInterval(watchTimer);
    },
  };
  if (exposeDebugGlobals) window.__DOS__ = dos;

  if (!NO_SAVE) {
    ci.events().onExit(() => sync('exit'));
    window.addEventListener('pagehide', () => sync('pagehide'));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') sync('pagehide'); });
    if (observe) {
      // Watch right after save_game for multi-step writes, PLUS a slow periodic sweep as safety net
      const attachSaveWatch = () => {
        const obs = dos.observer;
        if (!obs) return;
        obs.on((e) => {
          if (e.kind !== 'hook' || e.hook !== 'save_game') return;
          stopWatch();
          saveChangedAt = 0;
          saveWatchEnd = Date.now() + 10 * 60 * 1000;
          saveWatch = setInterval(() => {
            const now = Date.now();
            if (now > saveWatchEnd || (saveChangedAt && now - saveChangedAt > 6000)) stopWatch();
            else sync('watch');
          }, 500);
        });
      };
      watchTimer = setInterval(() => {
        if (dos.observer) {
          if (watchTimer) clearInterval(watchTimer);
          watchTimer = null;
          attachSaveWatch();
        } else if (stopped && watchTimer) {
          clearInterval(watchTimer);
          watchTimer = null;
        }
      }, 250);
    }
    saveInterval = setInterval(() => sync('interval'), 20000);
  }

  const nextFrame = () =>
    opts.useRaf
      ? new Promise<void>((r) => requestAnimationFrame(() => r()))
      : new Promise<void>((r) => setTimeout(r, opts.useRaf === false ? 8 : 16));

  const pump = async () => {
    while (!stopped) {
      if (shouldCaptureFrame()) {
        try {
          const img: ImageData = await ci.screenshot();
          dos.frameCount += 1;
          dos.image = img;
          opts.onFrame?.(img);
        } catch {
          // transient screenshot failure must never kill the observation pump
        }
      }
      const obs = dos.observer;
      if (obs) {
        try {
          const evs = obs.tick();
          if (opts.onTick) opts.onTick(evs);
        } catch (e: any) {
          // keep pumping; log once in a while via onStatus
          log(`observer tick error: ${e?.message ?? e}`);
          await sleep(500);
        }
      }
      await nextFrame();
    }
  };

  log(`ready (${Object.keys(named).length} named wasm exports)`);
  void pump();

  // Attach observation bridge in the background (never blocks returning the kernel handle).
  // Retries indefinitely on fetch/parse failures so transient network stalls self-heal.
  if (observe) {
    void (async () => {
      let attempt = 0;
      while (!stopped && !dos.observer) {
        attempt += 1;
        try {
          const obs = await withTimeout(
            Observer.create(dos, new URL('kernel-assets/', ROOT).href, GAME_DIR),
            30_000,
            'Observer.create',
          );
          if (stopped || dos.observer) return;
          obs.hookFilter = hookFilter;
          if (exposeDebugGlobals) (window as any).__OBS__ = obs;
          obs.onStatus = (msg) => log(`observer: ${msg}`);
          dos.observer = obs;
          opts.onObserver?.(obs);
          return;
        } catch (e: any) {
          log(`observer create attempt ${attempt} failed: ${e?.message ?? e}; retrying in 5s`);
          await sleep(5000);
        }
      }
    })();
  }

  return dos;
}
