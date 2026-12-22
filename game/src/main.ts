import './styles/main.css';
import { seaAudio } from './audio/seaAudio';
import { getDosStats, loadDosDatabase, type DosLoadedStats } from './data/dosLoader';
import { LOGICAL_H, LOGICAL_W, PixelRenderer } from './engine/pixelRenderer';
import { createInitialState, type GameState } from './state/gameState';
import {
  boardBattleUnit,
  fireBattleCannon,
  moveBattleUnit,
  startNavalBattle,
} from './systems/battleSystem';
import { PortTownSystem } from './systems/portTownSystem';
import { SailingSystem } from './systems/sailingSystem';
import { UIController } from './ui/uiController';

declare global {
  interface Window {
    __READY__?: boolean;
    __GAME__?: {
      getState: () => GameState;
      enterFacilityDirect: (id: string) => void;
      startTestBattle: () => void;
      startTestDuel: () => void;
      setClock: (hour: number, minute?: number) => void;
      departPort: () => void;
      forceRefresh: () => void;
      getDosStats: () => DosLoadedStats | null;
      triggerOpening: () => void;
      triggerFacility: (id: string) => void;
      setWorldZoom: (z: number) => void;
      clickSailTo: (wx: number, wy: number, portId?: string) => void;
    };
  }
}

async function boot() {
  const glCanvas = document.getElementById('gl-canvas') as HTMLCanvasElement;
  const fxCanvas = document.getElementById('fx-canvas') as HTMLCanvasElement;

  const renderer = new PixelRenderer(glCanvas, fxCanvas);
  const portTown = new PortTownSystem();
  const sailing = new SailingSystem();

  await Promise.all([renderer.preload(), portTown.load(), sailing.load(), loadDosDatabase()]);
  const state = createInitialState('joao');
  renderer.setSystems(portTown, sailing);
  portTown.spawnAtHarbor(state);

  const ui = new UIController(state, renderer, portTown, sailing, (loaded) => {
    Object.assign(state, loaded);
    seaAudio.setMuted(!state.soundOn);
    portTown.ensureDoors(state.currentPortId);
    ui.render();
  });

  ui.render();

  const keys = new Set<string>();
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    keys.add(k);
    seaAudio.unlock();

    if (state.screen === 'harbor' && state.modal === null) {
      if ((k === ' ' || k === 'enter') && state.nearbyFacility) {
        e.preventDefault();
        ui.tryEnterFacility(state.nearbyFacility);
      } else if (k === 'm') {
        state.modal = 'minimap';
        ui.render();
      } else if (k === 'c') {
        state.modal = 'cmdMenu';
        ui.render();
      }
    } else if (state.screen === 'world' && state.modal === null) {
      if (k === ' ' || k === 'enter') {
        e.preventDefault();
        const dock = sailing.getNearbyDockablePort(state);
        if (dock) {
          ui.tryDockOrLandPublic();
        } else if (k === ' ') {
          sailing.cmdToggleAnchor(state);
          seaAudio.playSplash();
          ui.render();
        }
      } else if (k === '+' || k === '=') {
        state.worldZoom = state.worldZoom < 3.0 ? 3.6 : 5.5;
        ui.updateLiveHud();
      } else if (k === '-' || k === '_') {
        state.worldZoom = state.worldZoom > 4.5 ? 3.6 : 2.4;
        ui.updateLiveHud();
      } else if (k === 'm') {
        state.modal = 'worldChart';
        ui.render();
      }
    } else if (k === 'escape' && state.modal !== null && state.modal !== 'captureLoot') {
      state.modal = null;
      ui.render();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.key.toLowerCase());
  });

  window.addEventListener('resize', () => renderer.resize());

  // Mouse wheel smooth zoom on World Map
  window.addEventListener('wheel', (e) => {
    if (state.screen !== 'world' || state.modal !== null) return;
    const steps = [2.4, 3.6, 5.5];
    let idx = steps.findIndex((v) => Math.abs(v - state.worldZoom) < 0.3);
    if (idx < 0) idx = 2;
    if (e.deltaY < 0 && idx < steps.length - 1) idx += 1;
    else if (e.deltaY > 0 && idx > 0) idx -= 1;
    state.worldZoom = steps[idx];
    ui.updateLiveHud();
  }, { passive: true });

  // Canvas pointer click & drag handler (town walking + world click-to-sail + 16x10 battle grid!)
  let isWorldDragging = false;

  const isUiClickTarget = (tgt: HTMLElement) =>
    Boolean(tgt.closest('.modal-card, .btn, .koei-btn, .top-hud, .bottom-hud, .cmd-drawer, #title-overlay, .char-card, .cutscene-box, .world-compass-widget, .door-prompt'));

  window.addEventListener('pointerdown', (e) => {
    const tgt = e.target as HTMLElement;
    if (isUiClickTarget(tgt)) return;
    seaAudio.unlock();
    const rect = fxCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * LOGICAL_W;
    const py = ((e.clientY - rect.top) / rect.height) * LOGICAL_H;

    if (state.screen === 'harbor' && state.modal === null) {
      const tile = renderer.screenToTownTile(state, px, py);
      portTown.setWalkTarget(state, tile.x, tile.y);
      seaAudio.playClick();
    } else if (state.screen === 'world' && state.modal === null) {
      const clickedPort = renderer.findClickedPort(state, px, py);
      if (clickedPort) {
        const dock = sailing.getNearbyDockablePort(state);
        if (dock && dock.port.id === clickedPort.id) {
          ui.tryDockOrLandPublic();
          return;
        }
        sailing.setSailTarget(state, clickedPort.wx, clickedPort.wy, clickedPort.id);
      } else {
        const worldPt = renderer.screenToWorldCoords(state, px, py);
        sailing.setSailTarget(state, worldPt.wx, worldPt.wy);
        isWorldDragging = true;
      }
      seaAudio.playClick();
      ui.updateLiveHud();
    } else if (state.screen === 'battle' && state.battle && !state.battle.finished && state.battle.sideTurn === 'player') {
      const cell = renderer.screenToBattleCell(px, py);
      if (!cell) return;
      const b = state.battle;
      const clickedUnit = b.units.find((u) => u.hull > 0 && u.crew > 0 && u.gx === cell.gx && u.gy === cell.gy);
      if (clickedUnit && clickedUnit.side === 'player') {
        b.selectedUnitId = clickedUnit.id;
        seaAudio.playClick();
        ui.render();
        return;
      }
      const sel = b.units.find((u) => u.id === b.selectedUnitId && u.side === 'player' && u.hull > 0);
      if (!sel) return;
      if (clickedUnit && clickedUnit.side === 'enemy') {
        if (b.mode === 'board') {
          if (boardBattleUnit(state, sel.id, clickedUnit.id)) {
            seaAudio.playCannon();
          }
        } else {
          if (fireBattleCannon(state, sel.id, clickedUnit.id)) {
            renderer.spawnCannonFx(sel.gx, sel.gy, clickedUnit.gx, clickedUnit.gy);
            seaAudio.playCannon();
          }
        }
        ui.render();
        return;
      }
      if (b.mode === 'move') {
        if (moveBattleUnit(state, sel.id, cell.gx, cell.gy)) {
          seaAudio.playClick();
          ui.render();
        }
      }
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (!isWorldDragging || state.screen !== 'world' || state.modal !== null) return;
    const rect = fxCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * LOGICAL_W;
    const py = ((e.clientY - rect.top) / rect.height) * LOGICAL_H;
    const worldPt = renderer.screenToWorldCoords(state, px, py);
    sailing.setSailTarget(state, worldPt.wx, worldPt.wy);
  });

  window.addEventListener('pointerup', () => {
    isWorldDragging = false;
  });

  let last = performance.now();
  let hudTick = 0;

  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;

    if (state.screen === 'harbor' && state.modal === null) {
      const doorChanged = portTown.step(state, dt, keys);
      hudTick += dt;
      if (doorChanged || hudTick > 0.35) {
        hudTick = 0;
        ui.updateLiveHud();
      }
    } else if (state.screen === 'world' && state.modal === null) {
      const dockChanged = sailing.step(state, dt, keys, () => {
        const w = sailing.getWindAt(state.shipX, state.shipY);
        startNavalBattle(state, w.windDir);
        ui.render();
      });
      hudTick += dt;
      if (dockChanged || hudTick > 0.14) {
        hudTick = 0;
        ui.updateLiveHud();
      }
    }

    renderer.render(state, t, dt);
    requestAnimationFrame(loop);
  };

  window.__GAME__ = {
    getState: () => state,
    enterFacilityDirect: (id: string) => {
      ui.tryEnterFacility(id as any);
    },
    startTestBattle: () => {
      const w = sailing.getWindAt(state.shipX, state.shipY);
      startNavalBattle(state, w.windDir);
      ui.render();
    },
    startTestDuel: () => {
      ui.startDeckDuelPublic(false);
    },
    setClock: (hour: number, minute = 0) => {
      state.hour = hour;
      state.minute = minute;
      ui.render();
    },
    departPort: () => {
      ui.departPort();
    },
    forceRefresh: () => ui.render(),
    getDosStats: () => getDosStats(),
    triggerOpening: () => ui.triggerOpeningPublic(),
    triggerFacility: (id: string) => ui.tryEnterFacility(id as any),
    setWorldZoom: (z: number) => {
      state.worldZoom = z;
      ui.updateLiveHud();
    },
    clickSailTo: (wx: number, wy: number, portId?: string) => {
      sailing.setSailTarget(state, wx, wy, portId);
      ui.updateLiveHud();
    },
  };

  window.__READY__ = true;
  requestAnimationFrame(loop);
}

boot();
