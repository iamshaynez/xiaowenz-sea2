/**
 * Remaster entry point (/remaster/):
 * Boots the unmodified 1994 kernel via shared bootKernel(), skips screenshot
 * copies while covered scenes are rendered in WebGL, and drives the native
 * 1280x720 Renaissance Oil + Depth 2.5D + GPU SDF Ocean presentation layer:
 *   - Title Screen: Golden-hour Belém Tower & caravel oil painting
 *   - Lisbon Town (解法 A): Living 2.5D oil panorama + interactive building hotspots
 *     that trigger real BFS Auto-Walk via InputGate key taps (ZERO teleport!)
 *   - Interiors (Harbor/Market/Tavern/Shipyard): Depth-Anything-V2 2.5D POM + dynamic lighting
 *     (Inn/Guild etc. fall back gracefully to legacy 640x360 until oil art lands)
 *   - Sea: Live rolling 128x128 GPU SDF ocean + oil ships & cultural ports
 *   - Battle: Native 1280x720 Renaissance oil ships over exact DG+0x9C06 hex lattice
 */
import { bootKernel, type KernelHandle } from '../kernel/boot';
import { AutoWalkController } from './autoWalk';
import { BattleIsoRenderer } from './battleIsoRenderer';
import { DuelRenderer } from './duelRenderer';
import { InputGate } from './inputGate';
import { GameModel } from './model';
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
const touchPad = new TouchPad(touchPadEl, input, () => overlay.toggleDrawer());

// Direct tap/click on tactical hexes during Naval Battle
glCanvas.addEventListener('pointerdown', (e) => {
  const snap = model.snapshot();
  if (snap.scene !== 'battle' || !snap.battle?.selectingGrid) return;
  const rect = glCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const cx = ((e.clientX - rect.left) / rect.width) * 1280;
  const cy = ((e.clientY - rect.top) / rect.height) * 720;
  const picked = battleIso.pickHexAt(cx, cy);
  if (picked) {
    e.preventDefault();
    void input.stepBattleCursorTo(picked.col, picked.row, () => model.snapshot().battle);
  }
});

const overlay = new UIOverlay(uiLayer, controlStrip, input, {
  onQuickNavDoor: (door) => {
    void autoWalk.startToDoor(door);
  },
  onCancelAutoWalk: () => {
    autoWalk.cancel();
  },
  onToggleTouchPad: () => {
    const next = touchPad.toggleUserOverride(touchPad.isVisible());
    overlay.setTouchPadActive(next);
  },
  sampleWind: (wx, wy) => seaRen.sampleWind(wx, wy),
});

input.setDrawerCallbacks(
  () => overlay.isDrawerOpen(),
  () => overlay.toggleDrawer(),
);
input.bindKeyboard();

let lastCovered = false;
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

function describeFallback(reason: string, scene: string): string {
  switch (reason) {
    case 'title_subscreen': return '原版選單 · 選擇存檔 / 建立提督 / 環境設定';
    case 'facility_list_subscreen':
    case 'facility_subscreen': return `原版子畫面 · ${scene || '設施'}（ESC 返回）`;
    case 'sea_subscreen': return '原版航海子畫面（ESC 返回海圖）';
    case 'battle_subscreen': return '原版海戰子畫面（ESC 返回戰場）';
    case 'encounter_subscreen': return '原版戰果・命名・積載畫面（Enter / ESC 操作）';
    case 'story_subscreen': return '原版劇情選項畫面';
    default: return '原版畫面 · 1994 MAIN.EXE';
  }
}

function renderLoop(): void {
  const now = performance.now();
  const dt = Math.min(0.1, (now - prevFrameTime) / 1000);
  prevFrameTime = now;
  const timeSec = (now - startTime) / 1000;
  const snap = model.snapshot();
  lastCovered = snap.covered;

  const showFallback = !snap.covered;
  const isTown = snap.covered
    && (snap.scene === 'port' || snap.scene === 'command_menu' || snap.scene === 'system_menu')
    && snap.hud.portIndex < 130 && !!snap.town;
  const isSea = snap.covered && !!snap.sea
    && (snap.scene === 'sea' || ((snap.scene === 'command_menu' || snap.scene === 'fleet_menu') && snap.hud.portIndex === 0xff));
  const isBattle = snap.covered && !!snap.battle && snap.scene === 'battle';
  const isDuel = snap.covered && snap.scene === 'duel' && !!snap.duel;

  stageEl.classList.toggle('show-fallback', showFallback);
  stageEl.classList.toggle('town-active', isTown);
  stageEl.classList.toggle('sea-active', isSea);
  stageEl.classList.toggle('battle-active', isBattle);
  stageEl.classList.toggle('duel-active', isDuel);

  if (showFallback && dosTagEl) {
    dosTagEl.textContent = describeFallback(snap.fallbackReason, snap.scene);
  }

  const route = autoWalk.getActiveRoute();
  if (isTown) {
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
    renderer.render('duel_deck', timeSec, snap.hud.mood, snap.hud.cultureRegion, false, false);
    duelRen.render(renderer.getFxContext(), snap.duel, timeSec, false);
    updateSeaLabels([], false);
  } else if (snap.covered) {
    renderer.render(snap.backdropKey, timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    updateSeaLabels([], false);
  } else {
    updateSeaLabels([], false);
  }
  overlay.render(snap, timeSec, route);

  const isMobileLayout = layoutMode !== 'desktop';
  const autoShowPad = isMobileLayout && (!snap.covered || isBattle) && !overlay.isDrawerOpen();
  touchPad.update(autoShowPad);
  overlay.setTouchPadActive(touchPad.isVisible());

  requestAnimationFrame(renderLoop);
}

async function start(): Promise<void> {
  await Promise.all([
    renderer.preload(),
    seaRen.preload(),
    battleIso.preload(),
    duelRen.preload(),
    autoWalk.preload(),
  ]);
  requestAnimationFrame(renderLoop);

  kernel = await bootKernel({
    observe: true,
    useRaf: true,
    noSave: query.get('nosave') === '1',
    exposeDebugGlobals: true,
    shouldCaptureFrame: () => !lastCovered,
    onFrame: (img) => {
      if (img.width !== dosCanvas.width || img.height !== dosCanvas.height) {
        dosCanvas.width = img.width;
        dosCanvas.height = img.height;
      }
      dosCtx.putImageData(img, 0, 0);
    },
    onObserver: (obs) => {
      model.attach(obs);
      input.attachObserver(obs);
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
  overlay.setKernelReady(true);
}

start().catch((e) => {
  console.error('[remaster] start failed', e);
});
