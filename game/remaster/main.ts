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
import { SeaPilot } from './seaPilot';
import { QuickSupply } from './quickSupply';
import { BattleIsoRenderer } from './battleIsoRenderer';
import { DuelRenderer } from './duelRenderer';
import { InputGate } from './inputGate';
import { GameModel, type ModelSnapshot, facilityLabel } from './model';
import { SceneRenderer } from './sceneRenderer';
import { SeaRenaissanceRenderer, type PortScreenLabel } from './seaRenaissanceRenderer';
import { TouchPad } from './touchPad';
import { UIOverlay, type DrawerTab } from './uiOverlay';
import { END_THEATER_SLIDES } from './assets';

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
// One-click real-key exit helper for non-newGame DOS name grids (shipyard 船名變更, port 命名, capture naming):
// original name_grid_init (0FEA:3572 / 2E09:27DC) ignores ESC as an exit (ESC only toggles candidate pages), so
// players on DOS could not leave by ESC. Drives real confirmed keys to 「結束」 via finishNameGridWithDefault.
const nameGridFinishBtn = document.createElement('button');
nameGridFinishBtn.type = 'button';
nameGridFinishBtn.id = 'btn-name-grid-finish';
nameGridFinishBtn.textContent = '完成名字輸入';
nameGridFinishBtn.title = '自動將光標移到「結束」並確認（保留目前已輸入的名字）';
nameGridFinishBtn.style.display = 'none';
nameGridFinishBtn.onclick = () => { void input.completeNameGridKeepOriginal(); };
if (dosTagEl && dosTagEl.parentElement) dosTagEl.parentElement.insertBefore(nameGridFinishBtn, dosTagEl.nextSibling);
const autoWalk = new AutoWalkController(input, () => model.snapshot());
const seaPilot = new SeaPilot(input, () => model.snapshot());
const quickSupply = new QuickSupply(input, () => model.snapshot());
input.setMenuOpenProbe(() => model.snapshot().menu.open);
input.setUserKeyCallback(() => { autoWalk.cancel(); seaPilot.cancel(); quickSupply.cancel(); });

const renderer = new SceneRenderer(glCanvas, fxCanvas);
model.setBackdropProbe((key) => renderer.hasScene(key));
// Oil NumberPadDialog stays hidden while quickSupply macro actively types on its own (quickSupply keeps DOS + bar UX).
model.setNumpadOverlayProbe(() => !quickSupply.isRunningNow());
input.setSubscreenCacheClearer(() => model.clearSubscreenTextCache());
input.setVoyageLogRedrawCallback(() => model.noteVoyageLogRedraw());
const seaRen = new SeaRenaissanceRenderer();
const battleIso = new BattleIsoRenderer();
const duelRen = new DuelRenderer();
let lastPrefetchedPort = -1;
let seaGridPreloadKicked = false;
type PowerMode = 'saver' | 'smooth';
let powerMode: PowerMode = query.get('power') === 'smooth' ? 'smooth' : 'saver';

const overlay = new UIOverlay(uiLayer, controlStrip, input, {
  onQuickNavDoor: (door) => {
    void autoWalk.startToDoor(door);
  },
  onStartHeroDirect: (heroIndex) => {
    void input.startNewGameDirect(heroIndex);
  },
  onQuickSupplyRun: (pct, scope) => {
    void quickSupply.run(pct, scope);
  },
  onQuickSupplyCancel: () => {
    quickSupply.cancel();
  },
  onInfoViewerRowSelect: (absIndex: number) => {
    model.noteInfoViewerRowSelected(absIndex);
  },
  onSupplyEsc: () => {
    void input.tapKey(Key.ESC, 80);
  },
  onSupplyCell: (cellIdx) => {
    if (!quickSupply.isRunningNow()) void input.selectSupplyCell(cellIdx);
  },
  onSupplyMode: (mode) => {
    if (quickSupply.isRunningNow()) return;
    const sp = model.snapshot().supply;
    if (sp && sp.mode !== mode && sp.mc >= 8) void input.selectSupplyCell(sp.mc - 4);
  },
  onCancelAutoWalk: () => {
    autoWalk.cancel();
    seaPilot.cancel();
  },
  onStartSeaCruise: (portId) => {
    void seaPilot.startCruiseToPort(portId);
  },
  onPauseSeaCruise: (pause) => {
    if (pause) seaPilot.pause();
    else seaPilot.resume();
  },
  onCancelSeaCruise: () => {
    seaPilot.cancel();
  },
  getDiscoveredPortsForSea: () => seaPilot.getDiscoveredPorts(),
  onEndingSlideStep: (delta) => {
    model.endingStepSlide(delta);
  },
  onReturnToTitle: () => {
    // Clean restart of the unmodified kernel back to its title menu (MAIN.EXE already exited to DOS).
    window.location.reload();
  },
  onUseDosNameGrid: (allow) => {
    model.setUseDosNameGrid(allow);
  },
  onToggleTouchPad: () => {
    const next = touchPad.toggleUserOverride(touchPad.isVisible());
    overlay.setTouchPadActive(next);
  },
  onTogglePowerMode: () => {
    powerMode = powerMode === 'saver' ? 'smooth' : 'saver';
    applyPowerMode();
  },
  sampleWind: (wx, wy) => seaRen.sampleWind(wx, wy),
});

function applyPowerMode(): void {
  const saver = powerMode === 'saver';
  renderer.setPowerSaver(saver);
  overlay.setPowerModeLabel(saver);
  document.documentElement.dataset.powerMode = powerMode;
}
applyPowerMode();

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
input.setBootingProbe(() => !bootCompleted || model.isSessionEndActive());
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
let lastDosShotAt = 0;
let dosOverlayVisible = false;
let sessionEndHandled = false;
let freshDosFrames = 0;
let uncovSince = 0;
let dosIntSince = 0;
let lastSeaCanvasHoldAt = -10000;
let lastSeaSnapForHold: ModelSnapshot['sea'] = null;
let uncovReasonKey = '';
let dosCoveredSince = 0;
let lastBackdropKey = 'title';
let lastPrefetchedBackdropKey = '';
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
    case 'name_grid': return '原版姓名/船名輸入字表 · 方向鍵選字 + Enter 輸入，或點「完成名字輸入」直接結束';
    case 'numeric_pad': return '原版數量鍵盤 · 輸入數字後按 Enter 決定（點「手柄」→「鍵盤」可用螢幕數字鍵）';
    case 'title_subscreen': return '環境設定（ESC 返回）';
    case 'system_options': return '環境設定（ESC 返回）';
    case 'character_select':
      return facilityLabel(scene) !== scene
        ? `${facilityLabel(scene)} · 原版選擇畫面（方向鍵移動 / Enter 選擇，ESC 取消）`
        : '原版列表選擇畫面 · 方向鍵移動 / Enter 選擇 / ESC 取消';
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

let lastBootCheckAt = 0;
let lastGlDrawAt = 0;
let lastUiTickAt = 0;
let prevDosOverlayVisible = false;
let lastUiMenuSig = '';
let deferredPreloadStarted = false;
let lastSeaLabels: PortScreenLabel[] = [];
const stageClsMap: Record<string, boolean> = {};

function setStageClass(cls: string, on: boolean): void {
  if (stageClsMap[cls] !== on) {
    stageEl.classList.toggle(cls, on);
    stageClsMap[cls] = on;
  }
}

function scheduleDeferredPreloads(): void {
  if (deferredPreloadStarted) return;
  deferredPreloadStarted = true;
  // Non-essential asset bundles load AFTER the player can already see/play, spaced out so decode
  // and shader compilation never bunch up onto one frame or compete with the opening menu.
  const tasks: Array<() => Promise<unknown>> = [
    () => seaRen.preload(),
    () => autoWalk.preload(),
    () => battleIso.preload(),
    () => duelRen.preload(),
  ];
  let idx = 0;
  const runNext = () => {
    if (idx >= tasks.length) return;
    void tasks[idx++]().then(() => setTimeout(runNext, 350), () => setTimeout(runNext, 350));
  };
  setTimeout(runNext, 2000);
}

function renderLoop(): void {
  requestAnimationFrame(renderLoop);
  const now = performance.now();
  prevFrameTime = prevFrameTime || now;
  if (document.hidden) {
    prevFrameTime = now;
    return;
  }

  // Boot curtain up: never draw hidden WebGL or mount hidden UI panels behind it; just poll readiness.
  if (!bootCompleted) {
    prevFrameTime = now;
    if (now - lastBootCheckAt < 80) return;
    lastBootCheckAt = now;
    const bsnap = model.snapshot(60);
    if (isBootRevealReady(bsnap)) {
      bootCompleted = true;
      overlay.setBootMessage('準備就緒');
      overlay.setBootCompleted(true);
      lastGlDrawAt = 0;
      lastUiTickAt = 0;
      scheduleDeferredPreloads();
    }
    return;
  }
  scheduleDeferredPreloads();

  const dt = Math.min(0.1, (now - prevFrameTime) / 1000);
  prevFrameTime = now;
  const timeSec = (now - startTime) / 1000;
  const snap = model.snapshot(45);

  if (snap.sessionEnd) {
    if (!sessionEndHandled) {
      sessionEndHandled = true;
      autoWalk.cancel();
      seaPilot.cancel();
      quickSupply.cancel();
      input.cancelMacro();
      renderer.prefetch([...END_THEATER_SLIDES]);
    }
    dosOverlayVisible = false;
    dosCoveredSince = 0;
  } else if (sessionEndHandled) {
    sessionEndHandled = false;
  }

  // Uncovered tracking: reset clock whenever the uncovered REASON changes, so alternating
  // transition <-> interactive_dos blips never accumulate toward a DOS reveal threshold.
  const uncovKey = `${snap.fallbackKind}|${snap.fallbackReason}`;
  if (snap.covered) {
    uncovSince = 0;
    uncovReasonKey = '';
  } else if (uncovSince === 0 || uncovReasonKey !== uncovKey) {
    uncovSince = now;
    uncovReasonKey = uncovKey;
  }

  // Decide whether original DOS framebuffer should be visible (entry hysteresis + 500ms exit hysteresis)
  let dosWanted = false;
  // DOS entry/keep-visible Schmitt hysteresis: interactive_dos must hold CONTINUOUSLY >=200ms even when
  // dosOverlayVisible is already true (single-frame menu_subscreen blips inside scene redraws must not
  // re-arm DOS or reset the 500ms fade-out clock). Real DOS screens stay interactive_dos continuously,
  // so they never reach the 500ms exit timer. Transition safety valve (2000ms) is unchanged.
  const isIntDos = !snap.covered && snap.fallbackKind === 'interactive_dos';
  if (isIntDos) {
    if (dosIntSince === 0) dosIntSince = now;
  } else {
    dosIntSince = 0;
  }
  if (isIntDos) {
    if (now - dosIntSince >= 200) dosWanted = true;
  } else if (!snap.covered && snap.fallbackKind === 'transition') {
    // Never-dead safety valve: persistent unknown transition >=2000ms still reveals DOS
    if ((uncovSince > 0 && now - uncovSince >= 2000) || bootTimedOut) dosWanted = true;
  }

  wantDosCapture = dosWanted || dosOverlayVisible || (!snap.covered && uncovSince > 0 && now - uncovSince > 600);
  if (dosWanted) {
    if (freshDosFrames >= 1 || dosOverlayVisible) {
      dosOverlayVisible = true;
    }
    dosCoveredSince = 0;
  } else if (dosOverlayVisible) {
    // Hold DOS visible until covered & clean continuously for >=500ms (eliminates fade-in/out ghost loops)
    if (dosCoveredSince === 0) dosCoveredSince = now;
    if (now - dosCoveredSince >= 500) {
      dosOverlayVisible = false;
      dosCoveredSince = 0;
    }
  } else {
    dosOverlayVisible = false;
    dosCoveredSince = 0;
  }

  const seaSceneOpen = snap.hud.portIndex === 0xff && !snap.saveLoad && !snap.newGame
    && snap.scene !== 'battle' && snap.scene !== 'duel' && !!snap.sea;
  // Keep live oil ocean canvas & sea-active class over brief non-combat/non-story sea scan transients
  // (e.g. a few frames where pollScene reports 'encounter' or snap.sea momentarily null while turning).
  // Real battle/duel/story/DOS never wait on this hold.
  if (seaSceneOpen && snap.sea) { lastSeaCanvasHoldAt = now; lastSeaSnapForHold = snap.sea; }
  const seaCanvasHold = !dosOverlayVisible && snap.hud.portIndex === 0xff && !snap.saveLoad && !snap.newGame
    && snap.scene !== 'battle' && snap.scene !== 'duel' && snap.scene !== 'story'
    && (seaSceneOpen || (now - lastSeaCanvasHoldAt < 600));
  const isTransition = !dosOverlayVisible && !snap.covered && snap.fallbackKind === 'transition' && !seaSceneOpen && snap.fallbackReason !== 'top_menu_redraw' && snap.fallbackReason !== 'encounter_transition';
  const showRemasterBg = !dosOverlayVisible;

  const isTown = showRemasterBg && !snap.saveLoad && !snap.newGame && snap.covered
    && (snap.scene === 'port' || snap.scene === 'command_menu' || snap.scene === 'system_menu'
      || snap.scene === 'info_menu' || snap.scene === 'fleet_menu')
    && snap.hud.portIndex < 130 && !!snap.town;
  const isSea = showRemasterBg && snap.covered && seaSceneOpen;
  const isBattle = showRemasterBg && !snap.saveLoad && !snap.newGame && snap.covered && !!snap.battle && snap.scene === 'battle';
  const isDuel = showRemasterBg && !snap.saveLoad && !snap.newGame && snap.covered && snap.scene === 'duel' && !!snap.duel;

  setStageClass('show-fallback', dosOverlayVisible);
  setStageClass('transition-dim', isTransition);
  setStageClass('town-active', isTown);
  setStageClass('sea-active', seaCanvasHold);
  setStageClass('battle-active', isBattle);
  setStageClass('duel-active', isDuel);
  setStageClass('ending-active', !!snap.sessionEnd);

  const saver = powerMode === 'saver';
  // Frame budget: static oil panoramas 20fps in saver (40fps smooth); dynamic sea/battle/duel ~24fps (45fps smooth).
  const dynamicScene = isSea || isBattle || isDuel;
  const glInterval = dynamicScene ? (saver ? 42 : 22) : (saver ? 50 : 25);
  const dosChanged = dosOverlayVisible !== prevDosOverlayVisible;
  prevDosOverlayVisible = dosOverlayVisible;
  // Immediate UI render on structural menu/panel open-count flips (eliminates the ~50ms gap where model menu
  // is already verified but #facility-menu is not mounted yet). Steady-state stays 20Hz power-saver throttled.
  const uiMenuSig = `${snap.menu.open}|${snap.menu.count}|${snap.covered}|${!!snap.saveLoad}|${!!snap.listPicker}|${!!snap.gridPicker}|${!!snap.numPad}|${!!snap.nameGrid}|${!!snap.envSettings}|${!!snap.ratioPanel}|${!!snap.supply}`;
  const uiFlip = uiMenuSig !== lastUiMenuSig;
  lastUiMenuSig = uiMenuSig;
  const uiDue = dosChanged || uiFlip || now - lastUiTickAt >= 50;
  const glDue = showRemasterBg && (dosChanged || now - lastGlDrawAt >= glInterval);

  // Keep the full-screen 2D FX layer out of the compositor tree unless duel sprites need it (or smooth mode).
  renderer.setFxOverlayVisible(isDuel || !saver);

  if (dosOverlayVisible && dosTagEl && uiDue) {
    dosTagEl.textContent = describeFallback(snap.fallbackReason, snap.scene);
    nameGridFinishBtn.style.display = (snap.fallbackReason === 'name_grid' && !snap.newGame) ? 'block' : 'none';
    if (nameGridFinishBtn.style.display === 'block') {
      nameGridFinishBtn.textContent = '名字完成輔助（結束/決定）';
      nameGridFinishBtn.title = '可取消的字表移至「結束」保留原名；強制命名移至「決定」（空名時先去字格選字，絕不死循環）';
    }
    if (dosBlurEl) {
      const bgKey = snap.townBackdropKey || 'lisbon';
      if (bgKey !== lastDosBlurKey) {
        lastDosBlurKey = bgKey;
        dosBlurEl.style.backgroundImage = `url('../assets/renaissance/towns/${bgKey}_color.webp')`;
      }
    }
  } else if (uiDue && nameGridFinishBtn.style.display !== 'none') {
    nameGridFinishBtn.style.display = 'none';
  }

  if (glDue) {
    lastGlDrawAt = now;
    if (snap.sessionEnd) {
      lastBackdropKey = snap.sessionEnd.backdropKey;
      renderer.render(snap.sessionEnd.backdropKey, timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    } else if (snap.gambleOil) {
      lastBackdropKey = 'gamble_hall';
      renderer.render('gamble_hall', timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    } else if (snap.departOil) {
      lastBackdropKey = 'harbor';
      renderer.render('harbor', timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    } else if (isTown) {
      lastBackdropKey = snap.townBackdropKey;
      if (snap.hud.portIndex !== lastPrefetchedPort) {
        lastPrefetchedPort = snap.hud.portIndex;
        renderer.prefetch([snap.townBackdropKey, 'harbor', 'tavern', 'market']);
      }
      renderer.render(snap.townBackdropKey, timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    } else if (seaCanvasHold && (snap.sea || lastSeaSnapForHold)) {
      // Always render the live ocean while in sea context (never flash a static oil panorama mid-sail)
      const seaRenderSnap = snap.sea ?? lastSeaSnapForHold!;
      renderer.setRenderSize(1280, 720);
      lastSeaLabels = seaRen.render(renderer.getWebGLRenderer(), snap, seaRenderSnap, timeSec, dt, false);
    } else if (isBattle && snap.battle) {
      renderer.setRenderSize(1280, 720);
      battleIso.render(renderer.getWebGLRenderer(), snap, snap.battle, timeSec, false);
    } else if (isDuel && snap.duel) {
      lastBackdropKey = 'duel_deck';
      renderer.render('duel_deck', timeSec, snap.hud.mood, snap.hud.cultureRegion, false, false);
      duelRen.render(renderer.getFxContext(), snap.duel, timeSec, false);
    } else {
      const key = snap.covered ? snap.backdropKey : lastBackdropKey;
      if (snap.covered) lastBackdropKey = key;
      if (snap.covered && key !== lastPrefetchedBackdropKey) {
        lastPrefetchedBackdropKey = key;
        renderer.prefetch([key]);
      }
      renderer.render(key, timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    }
  }

  if (uiDue) {
    lastUiTickAt = now;
    updateSeaLabels(isSea ? lastSeaLabels : [], isSea);
    const route = autoWalk.getActiveRoute();
    overlay.setQuickSupply(quickSupply.getSnapshot());
    overlay.render(snap, timeSec, route, dosOverlayVisible, seaPilot.getState());
    const isMobileLayout = layoutMode !== 'desktop';
    const autoShowPad = !overlay.isDrawerOpen() && (dosOverlayVisible || (isMobileLayout && isBattle));
    touchPad.update(autoShowPad);
    overlay.setTouchPadActive(touchPad.isVisible());
  }

  if (snap.hud.portIndex === 0xff && !seaGridPreloadKicked) {
    seaGridPreloadKicked = true;
    void seaPilot.preload();
  }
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
  // Direct MAIN.EXE boot: no OPEN.EXE intro runs, so never send ESC (ESC at the MAIN.EXE password box
  // would exit it prematurely). The password box at 2E09:7CEC holds for a key and stays on stack with
  // return address '0FEA:635D', which guarantees the observer finishes arming before we press Enter —
  // so MAIN.EXE's 0x3A6E title menu items are always drawn AFTER hooks are armed (verified menu).
  const deadline = performance.now() + 90_000;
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
    if (obs && obs.armed) {
      overlay.setBootMessage('正在載入港口與航海資料…');
      if (obs.stack().includes('0FEA:635D') && now - lastPwEnterAt >= 650) {
        lastPwEnterAt = now;
        overlay.setBootMessage('正在通過啟動密碼確認…');
        await input.tapKey(Key.ENTER, 85);
      }
    } else {
      overlay.setBootMessage('正在載入原版核心…');
    }
    await delay(150);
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
  quickSupplyRun: (pct: number, scope: 'all' | 'flagship' = 'all') => quickSupply.run(pct, scope),
  getQuickSupplyState: () => quickSupply.getSnapshot(),
  cancelQuickSupply: () => quickSupply.cancel(),
  startNewGameDirect: (heroIndex: number) => input.startNewGameDirect(heroIndex),
  getDiscoveredSeaPorts: () => seaPilot.getDiscoveredPorts(),
  startSeaCruiseToPort: (portId: number) => seaPilot.startCruiseToPort(portId),
  getSeaCruiseState: () => seaPilot.getState(),
  pauseSeaCruise: (pause: boolean) => { if (pause) seaPilot.pause(); else seaPilot.resume(); },
  cancelSeaCruise: () => seaPilot.cancel(),
  toggleDrawer: (tab?: DrawerTab) => overlay.toggleDrawer(tab),
  setDrawerTab: (tab: DrawerTab) => overlay.setDrawerTab(tab),
  setPreviewTimeSlot: (slot: number | null) => {
    renderer.setPreviewTimeSlot(slot);
    seaRen.setPreviewTimeSlot(slot);
    battleIso.setPreviewTimeSlot(slot);
  },
  setPowerMode: (mode: 'saver' | 'smooth') => {
    powerMode = mode === 'smooth' ? 'smooth' : 'saver';
    applyPowerMode();
    return powerMode;
  },
  getPowerMode: () => powerMode,
  getPomSteps: () => renderer.getPomSteps(),
  getViewMode: () => 'remaster',
  getLayoutMode: () => layoutMode,
  isFallbackVisible: () => dosOverlayVisible,
  isMenuMacroActive: () => input.activeMacroTarget !== null, // read-only cursor macro busy flag for e2e/audit scripts
  isBootCompleted: () => bootCompleted,
  tapKey: (code: number, holdMs = 80) => input.tapKey(code, holdMs),
  cancelNewGameMacro: () => { input.cancelMacro(); },
  ingestTestEvents: (events: any[]) => { model.ingest(events); },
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
  // Only the title-critical oil bundles (title/lisbon/harbor) preload during kernel boot;
  // sea/battle/duel/walk bundles are deferred until after the title reveals.
  void renderer.preload().catch(() => undefined);

  requestAnimationFrame(renderLoop);

  kernel = await bootKernel({
    observe: true,
    // Direct MAIN.EXE boot (same as kernel reference trace_run): skips KOUKAI2.COM launcher and
    // OPEN.EXE intro ship animation entirely while still loading FMDRV sound driver and UW2TRACE TSR.
    autoexec: 'UW2TRACE.COM\nENDIPC.COM\nFMDRV.COM\nMAIN.EXE',
    // Pass explicit tools list so observer TSR is still staged alongside the int 0x65 mailbox TSR
    // (passing tools overrides bootKernel's default ['uw2trace.com']).
    tools: ['uw2trace.com', 'endipc.com'],
    // Batch 2: fixed 12000 cycles for faster emulation on remaster pages only (URL ?cycles= overrides;
    // /kernel/ defaultConf keeps 'auto'). URL 'cycles' is read back in defaultConf with higher priority.
    cycles: 'fixed 12000',
    useRaf: false,           // keep observation pump running on timers even in background tabs
    noSave: query.get('nosave') === '1',
    exposeDebugGlobals: true,
    shouldCaptureFrame: () => {
      if (!wantDosCapture) return false;
      const t = performance.now();
      if (t - lastDosShotAt < 50) return false;
      lastDosShotAt = t;
      return true;
    },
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
      seaPilot.attachObserver(obs);
      quickSupply.attachObserver(obs);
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
