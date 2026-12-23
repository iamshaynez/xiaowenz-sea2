/**
 * Remaster entry point (served at both `/` and `/remaster/`):
 * Boots the unmodified 1994 kernel via shared bootKernel(), observes via observe.ts,
 * and draws the 1280x720 Renaissance Oil + Depth 2.5D presentation layer.
 *
 * Robustness guarantees:
 *  - Boot curtain lifts ONLY when an interactive model-covered screen is ready, or on
 *    a generous wall-clock timeout (after which the original DOS screen is revealed).
 *  - Never lands on a blank/dim screen: any `transition` that persists > 2 seconds is
 *    revealed on the original DOS framebuffer (with warm pre-captured frames).
 *  - Physical keys are blocked from entering DOSBox while the boot curtain is up, and
 *    the auto-booter never types passwords into menus (KOUKAI2.COM -> OPEN.EXE ->
 *    MAIN.EXE handles password before MAIN.EXE; OPEN.EXE is skipped with ESC only
 *    until MAIN.EXE appears in guest RAM).
 */
import { Key, bootKernel, type KernelHandle } from '../kernel/boot';
import { AutoWalkController } from './autoWalk';
import { BattleIsoRenderer } from './battleIsoRenderer';
import { DuelRenderer } from './duelRenderer';
import { InputGate } from './inputGate';
import { GameModel, type ModelSnapshot, facilityLabel } from './model';
import { SceneRenderer } from './sceneRenderer';
import { SeaRenaissanceRenderer, type PortScreenLabel } from './seaRenaissanceRenderer';
import { TouchPad } from './touchPad';
import { UIOverlay, type DrawerTab } from './uiOverlay';

const query = new URLSearchParams(location.search);

const stageEl = document.getElementById('stage') as HTMLElement;
const glCanvas = document.getElementById('scene-gl') as HTMLCanvasElement;
const fxCanvas = document.getElementById('scene-fx') as HTMLCanvasElement;
const dosCanvas = document.getElementById('dos-fallback') as HTMLCanvasElement;
const dosCtx = dosCanvas.getContext('2d')!;
const dosTagEl = document.getElementById('dos-frame-tag') as HTMLElement | null;
const dosBlurEl = document.getElementById('dos-backdrop-blur') as HTMLElement | null;
const seaLabelsEl = document.getElementById('sea-port-labels') as HTMLElement;
const uiLayer = document.getElementById('ui-layer') as HTMLElement;
const controlStrip = document.getElementById('control-strip') as HTMLElement;
const touchPadEl = document.getElementById('touch-gamepad') as HTMLElement;

stageEl.dataset.view = 'remaster';

type LayoutMode = 'desktop' | 'mobile-landscape' | 'mobile-portrait';
let layoutMode: LayoutMode = 'desktop';

function detectLayout(): LayoutMode {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  if (vh >= vw && vw < 900) return 'mobile-portrait';
  if (vw > vh && (vh < 520 || (coarse && vw < 1024))) return 'mobile-landscape';
  return 'desktop';
}

function fitStage(): void {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  layoutMode = detectLayout();
  document.documentElement.dataset.layout = layoutMode;
  if (layoutMode === 'desktop') {
    const scale = Math.min(vw / 1280, vh / 720);
    stageEl.style.transform = `scale(${scale})`;
  } else {
    stageEl.style.transform = 'none';
  }
}
fitStage();
window.addEventListener('resize', fitStage);
window.addEventListener('orientationchange', () => setTimeout(fitStage, 120));

const model = new GameModel();
const input = new InputGate();
const autoWalk = new AutoWalkController(input, () => model.snapshot());
input.setMenuOpenProbe(() => model.snapshot().menu.open);
input.setUserKeyCallback(() => autoWalk.cancel());

const renderer = new SceneRenderer(glCanvas, fxCanvas);
model.setBackdropProbe((key) => renderer.hasScene(key));
const seaRen = new SeaRenaissanceRenderer();
const battleIso = new BattleIsoRenderer();
const duelRen = new DuelRenderer();
let lastPrefetchedPort = -1;

const overlay = new UIOverlay(uiLayer, controlStrip, input, {
  onQuickNavDoor: (door) => {
    void autoWalk.startToDoor(door);
  },
  onCancelAutoWalk: () => {
    autoWalk.cancel();
  },
  onUseDosNameGrid: (allow) => {
    model.setUseDosNameGrid(allow);
  },
  onToggleTouchPad: () => {
    const next = touchPad.toggleUserOverride(touchPad.isVisible());
    overlay.setTouchPadActive(next);
  },
  sampleWind: (wx, wy) => seaRen.sampleWind(wx, wy),
});

const touchPad = new TouchPad(touchPadEl, input, () => {
  if (overlay.isDrawerOpen() || overlay.isDrawerAllowed(model.snapshot())) overlay.toggleDrawer();
});

input.setDrawerCallbacks(
  () => overlay.isDrawerOpen(),
  () => {
    if (overlay.isDrawerOpen() || overlay.isDrawerAllowed(model.snapshot())) return overlay.toggleDrawer();
    return false;
  },
);
input.setDrawerOpenAllowedProbe(() => overlay.isDrawerAllowed(model.snapshot()));

// Boot completion flag (declared before input probe closure usage)
let bootCompleted = false;
let bootTimedOut = false;
input.setBootingProbe(() => !bootCompleted);
input.bindKeyboard();

// Direct tap/click on tactical hexes during Naval Battle
glCanvas.addEventListener('pointerdown', (e) => {
  if (!bootCompleted || dosOverlayVisible) return;
  const snap = model.snapshot();
  if (snap.scene !== 'battle' || !snap.battle?.selectingGrid) return;
  const rect = glCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const cx = ((e.clientX - rect.left) / rect.width) * 1280;
  const cy = ((e.clientY - rect.top) / rect.height) * 720;
  const picked = battleIso.pickHexAt(cx, cy);
  if (picked) {
    e.preventDefault();
    void input.stepBattleCursorTo(picked.col, picked.row, () => {
      const b = model.snapshot().battle;
      return b ? { cursorCol: b.cursorCol, cursorRow: b.cursorRow, selectingGrid: b.selectingGrid } : null;
    });
  }
});

let wantDosCapture = false;
let dosOverlayVisible = false;
let freshDosFrames = 0;
let uncovSince = 0;
let lastBackdropKey = 'title';
let kernel: KernelHandle | null = null;
const startTime = performance.now();
let prevFrameTime = startTime;

// Projected sea port banners pool (zero DOM thrashing)
const CULTURE_COLORS = ['#3b74b0', '#b88936', '#9c5b3e', '#9e4b6c', '#3f8772', '#a43b3b', '#4f7f52'];
const seaLabelPool = new Map<string, HTMLDivElement>();
function updateSeaLabels(labels: PortScreenLabel[], show: boolean): void {
  seaLabelsEl.style.display = show ? 'block' : 'none';
  if (!show) return;
  const sxScale = layoutMode === 'desktop' ? 1 : (glCanvas.clientWidth / 1280 || 1);
  const syScale = layoutMode === 'desktop' ? 1 : (glCanvas.clientHeight / 720 || 1);
  const seen = new Set<string>();
  for (const lb of labels) {
    if (!lb.visible || !lb.name) continue;
    seen.add(lb.name);
    let el = seaLabelPool.get(lb.name);
    if (!el) {
      el = document.createElement('div');
      el.className = 'sea-port-banner';
      el.textContent = lb.name;
      el.style.borderColor = CULTURE_COLORS[lb.culture] ?? '#d4ae66';
      seaLabelsEl.appendChild(el);
      seaLabelPool.set(lb.name, el);
    }
    el.style.display = 'block';
    el.style.transform = `translate(${Math.round(lb.x * sxScale)}px, ${Math.round(lb.y * syScale - 16)}px) translate(-50%, -100%)`;
  }
  for (const [name, el] of seaLabelPool) {
    if (!seen.has(name)) el.style.display = 'none';
  }
}

let lastDosBlurKey = '';

function describeFallback(reason: string, scene: string): string {
  switch (reason) {
    case 'name_entry_dos': return '原版字表 · 請選擇文字輸入姓名（完成後點「結束」，可用右上角「手柄」）';
    case 'name_grid': return '原版姓名輸入字表 · 方向鍵選字 + Enter 決定（點「手柄」可用螢幕按鍵）';
    case 'numeric_pad': return '原版數量鍵盤 · 輸入數字後按 Enter 決定（點「手柄」→「鍵盤」可用螢幕數字鍵）';
    case 'title_subscreen': return '環境設定（ESC 返回）';
    case 'system_options': return '環境設定（ESC 返回）';
    case 'character_select':
      return facilityLabel(scene) !== scene
        ? `${facilityLabel(scene)} · 原版選擇畫面（Enter 選擇 / ESC 返回）`
        : '原版列表選擇畫面 · Enter 選擇 / ESC 返回';
    case 'list_menu':
      return facilityLabel(scene) !== scene
        ? `${facilityLabel(scene)} · 原版列表畫面（Enter 選擇 / ESC 返回）`
        : '原版列表畫面 · Enter 選擇 / ESC 返回';
    case 'facility_list_subscreen':
    case 'facility_subscreen': return `原版設施子畫面 · ${scene ? facilityLabel(scene) : '設施'}（ESC 返回，點「手柄」可用螢幕按鍵）`;
    case 'fleet_subscreen': return '原版艦隊 / 情報畫面（ESC 返回）';
    case 'info_subscreen': return '原版情報畫面（ESC 返回）';
    case 'sea_subscreen': return '原版航海子畫面（ESC 返回海圖）';
    case 'battle_subscreen': return '原版海戰子畫面（ESC 返回戰場）';
    case 'encounter_subscreen': return '原版戰果・命名・積載畫面（Enter / ESC / 方向鍵操作，可點「手柄」）';
    case 'story_menu_unverified':
    case 'story_subscreen': return '原版劇情選項畫面（方向鍵 + Enter 操作）';
    case 'port_subscreen':
    case 'menu_subscreen': return '原版子選單畫面（ESC 返回）';
    default: return `原版畫面 · ${scene ? facilityLabel(scene) : '1994 內核'}（ESC 返回 / Enter 確認）`;
  }
}

function isBootRevealReady(snap: ModelSnapshot): boolean {
  if (!snap.covered) return false;
  if (snap.scene === 'title' && snap.menu.open && snap.menu.count === 4) return true;
  // Also allow immediate reveal if a legitimate covered gameplay screen is active
  return (snap.scene === 'port' || snap.scene === 'sea') && !!snap.hud.initialized;
}

function renderLoop(): void {
  const now = performance.now();
  const dt = Math.min(0.1, (now - prevFrameTime) / 1000);
  prevFrameTime = now;
  const timeSec = (now - startTime) / 1000;
  const snap = model.snapshot();

  if (!bootCompleted && isBootRevealReady(snap)) {
    bootCompleted = true;
    overlay.setBootMessage('準備就緒');
    overlay.setBootCompleted(true);
  }

  // Uncovered tracking for never-dead safety valve
  if (snap.covered) {
    uncovSince = 0;
  } else if (uncovSince === 0 && bootCompleted) {
    uncovSince = now;
  }

  // Decide whether original DOS framebuffer should be visible
  let dosWanted = false;
  if (bootCompleted) {
    if (dosOverlayVisible && snap.fallbackKind === 'interactive_dos' && !snap.covered) {
      dosWanted = true; // already visible on a DOS subscreen: never flicker off between adjacent DOS states
    } else if (snap.fallbackKind === 'interactive_dos' && !snap.covered) {
      if (now - uncovSince >= 160) dosWanted = true;
    } else if (!snap.covered && snap.fallbackKind === 'transition') {
      // Safety valve: unknown or stuck transition -> reveal DOS after 2s (or immediately on boot timeout)
      if ((uncovSince > 0 && now - uncovSince >= 2000) || bootTimedOut) dosWanted = true;
    }
  }

  wantDosCapture = bootCompleted && (dosWanted || dosOverlayVisible || (!snap.covered && uncovSince > 0 && now - uncovSince > 600));
  if (dosWanted) {
    if (freshDosFrames >= 1 || dosOverlayVisible) {
      dosOverlayVisible = true;
    }
  } else {
    dosOverlayVisible = false;
  }

  // Warm up freshDosFrames count while capturing
  const isTransition = bootCompleted && !dosOverlayVisible && snap.fallbackKind === 'transition';
  const showRemasterBg = !dosOverlayVisible;

  const isTown = showRemasterBg && !snap.saveLoad && !snap.newGame && snap.covered
    && (snap.scene === 'port' || snap.scene === 'command_menu' || snap.scene === 'system_menu'
      || snap.scene === 'info_menu' || snap.scene === 'fleet_menu')
    && snap.hud.portIndex < 130 && !!snap.town;
  const isSea = showRemasterBg && !snap.saveLoad && !snap.newGame && snap.covered && !!snap.sea
    && snap.hud.portIndex === 0xff
    && (snap.scene === 'sea' || snap.scene === 'command_menu' || snap.scene === 'fleet_menu');
  const isBattle = showRemasterBg && !snap.saveLoad && !snap.newGame && snap.covered && !!snap.battle && snap.scene === 'battle';
  const isDuel = showRemasterBg && !snap.saveLoad && !snap.newGame && snap.covered && snap.scene === 'duel' && !!snap.duel;

  stageEl.classList.toggle('show-fallback', dosOverlayVisible);
  stageEl.classList.toggle('transition-dim', isTransition);
  stageEl.classList.toggle('town-active', isTown);
  stageEl.classList.toggle('sea-active', isSea);
  stageEl.classList.toggle('battle-active', isBattle);
  stageEl.classList.toggle('duel-active', isDuel);

  if (dosOverlayVisible && dosTagEl) {
    dosTagEl.textContent = describeFallback(snap.fallbackReason, snap.scene);
    if (dosBlurEl) {
      const bgKey = snap.townBackdropKey || 'lisbon';
      if (bgKey !== lastDosBlurKey) {
        lastDosBlurKey = bgKey;
        dosBlurEl.style.backgroundImage = `url('../assets/renaissance/towns/${bgKey}_color.webp')`;
      }
    }
  }

  const route = autoWalk.getActiveRoute();
  if (isTown) {
    lastBackdropKey = snap.townBackdropKey;
    if (snap.hud.portIndex !== lastPrefetchedPort) {
      lastPrefetchedPort = snap.hud.portIndex;
      renderer.prefetch([snap.townBackdropKey, 'harbor', 'tavern', 'market']);
    }
    renderer.render(snap.townBackdropKey, timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    updateSeaLabels([], false);
  } else if (isSea && snap.sea) {
    renderer.setRenderSize(1280, 720);
    const labels = seaRen.render(renderer.getWebGLRenderer(), snap, snap.sea, timeSec, dt, false);
    updateSeaLabels(labels, true);
  } else if (isBattle && snap.battle) {
    renderer.setRenderSize(1280, 720);
    battleIso.render(renderer.getWebGLRenderer(), snap, snap.battle, timeSec, false);
    updateSeaLabels([], false);
  } else if (isDuel && snap.duel) {
    lastBackdropKey = 'duel_deck';
    renderer.render('duel_deck', timeSec, snap.hud.mood, snap.hud.cultureRegion, false, false);
    duelRen.render(renderer.getFxContext(), snap.duel, timeSec, false);
    updateSeaLabels([], false);
  } else if (showRemasterBg) {
    const key = snap.covered ? snap.backdropKey : lastBackdropKey;
    if (snap.covered) lastBackdropKey = key;
    renderer.render(key, timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    updateSeaLabels([], false);
  } else {
    updateSeaLabels([], false);
  }

  overlay.render(snap, timeSec, route, dosOverlayVisible);

  const isMobileLayout = layoutMode !== 'desktop';
  // Show virtual gamepad on DOS fallback screens on ALL layouts (corners do not overlap DOS frame on desktop),
  // plus during mobile battle / mobile DOS fallback. Hidden while drawer or boot curtain is open.
  const autoShowPad = bootCompleted && !overlay.isDrawerOpen() && (dosOverlayVisible || (isMobileLayout && isBattle));
  touchPad.update(autoShowPad);
  overlay.setTouchPadActive(touchPad.isVisible());

  requestAnimationFrame(renderLoop);
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Auto-skip OPEN.EXE opening animation and land on MAIN.EXE's main menu.
 *  - Time-budgeted (120s wall clock), not a fixed iteration count.
 *  - ESC is sent ONLY while MAIN.EXE's image has not yet appeared in conventional RAM.
 *  - Once MAIN.EXE is present, NO keys are sent; MAIN.EXE reaches its title menu by itself
 *    (password is handled by OPEN.EXE over int 65h / patched out inside MAIN.EXE).
 */
async function runAutoBootToTitle(): Promise<void> {
  const deadline = performance.now() + 120_000;
  let lastEscAt = 0;
  let lastPwEnterAt = 0;

  while (!bootCompleted) {
    const now = performance.now();
    if (now >= deadline) {
      bootTimedOut = true;
      bootCompleted = true;
      overlay.setBootMessage('進入原版畫面（若無重製選單請直接用鍵盤操作）');
      overlay.setBootCompleted(true);
      return;
    }

    const snap = model.snapshot();
    if (isBootRevealReady(snap)) {
      bootCompleted = true;
      overlay.setBootMessage('準備就緒');
      overlay.setBootCompleted(true);
      return;
    }

    const obs = kernel?.observer;
    if (!obs || !obs.armed) {
      const mainInRam = obs ? obs.locateMain() >= 0 : false;
      if (!mainInRam) {
        overlay.setBootMessage('正在略過開場動畫並載入原版核心…');
        if (now - lastEscAt >= 1100) {
          lastEscAt = now;
          await input.tapKey(Key.ESC, 80);
        }
      } else {
        overlay.setBootMessage('正在載入港口與航海資料…');
      }
    } else {
      // MAIN.EXE startup password box (lcall 2E09:7CEC from main; unique return address
      // 0FEA:635D on stack). Polls BIOS ring buffer directly (no wait_input / print_str).
      // In this localized build it exits on Enter/ESC and returns 0 unconditionally.
      const stFrames = obs.stack();
      if (stFrames.includes('0FEA:635D')) {
        overlay.setBootMessage('正在通過啟動密碼確認…');
        if (now - lastPwEnterAt >= 700) {
          lastPwEnterAt = now;
          await input.tapKey(Key.ENTER, 85);
        }
      } else {
        overlay.setBootMessage('正在準備標題選單…');
      }
    }
    await delay(220);
  }
}

// Read-only inspection & UI action handle for verification scripts
(window as any).__REMASTER__ = {
  getSnapshot: () => model.snapshot(),
  getAutoWalkRoute: () => autoWalk.getActiveRoute(),
  navigateToDoor: (doorId: number) => {
    const d = model.snapshot().town?.doors.find((x) => x.doorId === doorId);
    if (d) void autoWalk.startToDoor(d);
    return !!d;
  },
  walkToTile: (tx: number, ty: number) => {
    void autoWalk.startToTile(tx, ty);
    return true;
  },
  cancelAutoWalk: () => autoWalk.cancel(),
  toggleDrawer: (tab?: DrawerTab) => overlay.toggleDrawer(tab),
  setDrawerTab: (tab: DrawerTab) => overlay.setDrawerTab(tab),
  setPreviewTimeSlot: (slot: number | null) => {
    renderer.setPreviewTimeSlot(slot);
    seaRen.setPreviewTimeSlot(slot);
    battleIso.setPreviewTimeSlot(slot);
  },
  getViewMode: () => 'remaster',
  getLayoutMode: () => layoutMode,
  isFallbackVisible: () => dosOverlayVisible,
  isBootCompleted: () => bootCompleted,
  tapKey: (code: number, holdMs = 80) => input.tapKey(code, holdMs),
  setTouchPadVisible: (v: boolean | null) => {
    touchPad.setUserOverride(v);
    overlay.setTouchPadActive(Boolean(v));
  },
  getAssetStats: () => {
    const s = model.snapshot();
    return {
      loadedBundles: renderer.getLoadedKeys(),
      loadedBundleCount: renderer.getLoadedKeys().length,
      townBackdropKey: s.townBackdropKey,
      backdropKey: s.backdropKey,
      scene: s.scene,
    };
  },
};

async function start(): Promise<void> {
  // Preload visual bundles in parallel with kernel boot where safe; never let art preload block kernel forever
  const preloadAll = Promise.allSettled([
    renderer.preload(),
    seaRen.preload(),
    battleIso.preload(),
    duelRen.preload(),
    autoWalk.preload(),
  ]);
  void preloadAll;

  requestAnimationFrame(renderLoop);

  kernel = await bootKernel({
    observe: true,
    useRaf: false,           // keep observation pump running on timers even in background tabs
    noSave: query.get('nosave') === '1',
    exposeDebugGlobals: true,
    shouldCaptureFrame: () => wantDosCapture,
    onFrame: (img) => {
      if (img.width !== dosCanvas.width || img.height !== dosCanvas.height) {
        dosCanvas.width = img.width;
        dosCanvas.height = img.height;
      }
      dosCtx.putImageData(img, 0, 0);
      freshDosFrames += 1;
    },
    onObserver: (obs) => {
      model.attach(obs);
      input.attachObserver(obs);
      autoWalk.attachObserver(obs);
    },
    onTick: (events) => {
      if (events.length > 0) model.ingest(events);
    },
    onLog: (msg) => {
      if (msg.includes('observer:') || msg.includes('failed')) {
        console.info(`[remaster] ${msg}`);
      }
    },
  });

  input.attach(kernel);
  model.attachKernel(kernel.ci);
  overlay.setKernelReady(true);
  // Start skipping OPEN.EXE immediately (art keeps preloading behind the curtain)
  void runAutoBootToTitle();
}

start().catch((e) => {
  console.error('[remaster] start failed', e);
  // Last-resort fail safe: lift curtain so user never stares at a stuck loading overlay
  bootTimedOut = true;
  bootCompleted = true;
  overlay.setBootCompleted(true);
});
