/**
 * Standalone 3x2 Visual Comparison Showcase (/showcase/):
 *   Scenes: 'sea' (海洋) | 'town' (里斯本城內) | 'tavern' (酒館室內)
 *   Styles: 'plan1' (1080p HD-2D 像素派) | 'plan2' (文藝復興高精手繪油畫 2.5D)
 */
import * as THREE from 'three';
import { Depth25DDemo, type DebugView } from './depth25dDemo';
import { HD2DSeaDemo, type SeaLocationId } from './hd2dSeaDemo';
import { HD2DTownDemo } from './hd2dTownDemo';

export type SceneTab = 'sea' | 'town' | 'tavern';
export type StyleMode = 'plan1' | 'plan2';

const canvas = document.getElementById('gl-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const seaDemo = new HD2DSeaDemo(renderer);
const townPixelDemo = new HD2DTownDemo(renderer);
const depthDemo = new Depth25DDemo(renderer);

const portLabelsEl = document.getElementById('port-labels')!;
const seaCtrl = document.getElementById('sea-controls')!;
const depthCtrl = document.getElementById('depth-controls')!;
const splitRow = document.getElementById('split-row')!;
const seaHint = document.getElementById('sea-hint')!;
const dlgEl = document.getElementById('showcase-dialogue')!;
const dlgImg = document.getElementById('dlg-portrait-img') as HTMLImageElement;
const dlgFoot = document.getElementById('dlg-foot')!;
const todSlider = document.getElementById('tod-slider') as HTMLInputElement;
const splitSlider = document.getElementById('split-slider') as HTMLInputElement;
const swipeLeft = document.getElementById('swipe-badge-left')!;
const swipeRight = document.getElementById('swipe-badge-right')!;
const btnDof = document.getElementById('btn-dof')!;
const btnHalfSplit = document.getElementById('btn-half-split')!;

let sceneTab: SceneTab = 'sea';
let styleMode: StyleMode = 'plan1';
let dofOn = true;
let currentSplit = 1.0;
let ready = false;

const CULTURE_COLORS = ['#3b74b0', '#b88936', '#9c5b3e', '#9e4b6c', '#3f8772', '#a43b3b', '#4f7f52'];

function handleResize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  seaDemo.resize(w, h);
  townPixelDemo.resize(w, h);
  depthDemo.resize(w, h);
}
window.addEventListener('resize', handleResize);
handleResize();

function syncActiveView(): void {
  document.body.dataset.style = styleMode;
  document.querySelectorAll('.scene-btn').forEach((b) => {
    b.classList.toggle('active', (b as HTMLElement).dataset.scene === sceneTab);
  });
  document.querySelectorAll('.style-btn').forEach((b) => {
    b.classList.toggle('active', (b as HTMLElement).dataset.style === styleMode);
  });

  // Update active renderer mode
  const locBtns = document.querySelectorAll('[data-loc], .ctrl-label');
  if (sceneTab === 'sea') {
    seaDemo.setStyle(styleMode);
    seaCtrl.classList.remove('hidden');
    depthCtrl.classList.add('hidden');
    portLabelsEl.classList.remove('hidden');
    dlgEl.classList.add('hidden');
    locBtns.forEach((el) => (el as HTMLElement).classList.remove('hidden'));
    seaHint.textContent = styleMode === 'plan1'
      ? '方案一：高清像素帆船與建築 + GPU SDF 連續曲線海岸 + 移軸淺景深'
      : '方案二：文藝復興手繪油畫帆船與港口 + 古典海圖油畫紋理海岸';
  } else if (sceneTab === 'town') {
    portLabelsEl.classList.add('hidden');
    dlgEl.classList.add('hidden');
    if (styleMode === 'plan1') {
      seaCtrl.classList.remove('hidden');
      depthCtrl.classList.add('hidden');
      document.querySelectorAll('#sea-controls [data-loc], #sea-controls .ctrl-label').forEach((el) => (el as HTMLElement).classList.add('hidden'));
      seaHint.textContent = '方案一：高清像素建築與人物 + 3D 透視移軸舞台 + 動態塔霍河倒影與雲影';
    } else {
      depthDemo.setScene('town_plan2');
      seaCtrl.classList.add('hidden');
      depthCtrl.classList.remove('hidden');
      splitRow.classList.add('hidden');
    }
  } else {
    portLabelsEl.classList.add('hidden');
    seaCtrl.classList.add('hidden');
    depthCtrl.classList.remove('hidden');
    depthDemo.setScene(styleMode === 'plan1' ? 'tavern_plan1' : 'tavern_plan2');
    splitRow.classList.toggle('hidden', styleMode !== 'plan2');
    dlgEl.classList.remove('hidden');
    if (styleMode === 'plan1') {
      dlgImg.src = '../assets/portraits/cutout/hd_kao_00.png';
      dlgImg.classList.add('pixel-art');
      dlgFoot.textContent = '方案一 · 像素字體 + 像素半身像 + HD-2D 2.5D 法線動態火光';
    } else {
      dlgImg.src = '../assets/showcase/joao_renaissance_portrait.png';
      dlgImg.classList.remove('pixel-art');
      dlgFoot.textContent = '方案二 · 高清襯線繁體 + 文藝復興油畫肖像 + Depth 2.5D 動態光影';
    }
  }
  updateSwipeBadges();
}

function updateSwipeBadges(): void {
  const show = sceneTab === 'tavern' && styleMode === 'plan2' && currentSplit > 0.05 && currentSplit < 0.95;
  swipeLeft.classList.toggle('hidden', !show);
  swipeRight.classList.toggle('hidden', !show);
}

function setScene(s: SceneTab): void {
  sceneTab = s;
  syncActiveView();
}

function setStyle(st: StyleMode): void {
  styleMode = st;
  syncActiveView();
}

function setTimeOfDay(val: number): void {
  todSlider.value = String(val);
  seaDemo.setTimeOfDay(val);
  townPixelDemo.setTimeOfDay(val);
  depthDemo.setTimeOfDay(val);
  document.querySelectorAll('[data-tod]').forEach((b) => {
    const t = Number((b as HTMLElement).dataset.tod);
    b.classList.toggle('active', Math.abs(t - val) < 0.12);
  });
}

function setLocation(loc: SeaLocationId): void {
  seaDemo.setLocation(loc);
  document.querySelectorAll('[data-loc]').forEach((b) => {
    b.classList.toggle('active', (b as HTMLElement).dataset.loc === loc);
  });
}

function setCompareSplit(x: number): void {
  currentSplit = Math.max(0, Math.min(1, x));
  splitSlider.value = String(currentSplit);
  depthDemo.setSplitX(currentSplit);
  updateSwipeBadges();
}

// Event bindings
document.querySelectorAll('.scene-btn').forEach((b) => {
  b.addEventListener('click', () => setScene((b as HTMLElement).dataset.scene as SceneTab));
});
document.querySelectorAll('.style-btn').forEach((b) => {
  b.addEventListener('click', () => setStyle((b as HTMLElement).dataset.style as StyleMode));
});
document.querySelectorAll('[data-tod]').forEach((b) => {
  b.addEventListener('click', () => setTimeOfDay(Number((b as HTMLElement).dataset.tod)));
});
todSlider.addEventListener('input', () => setTimeOfDay(Number(todSlider.value)));
document.querySelectorAll('[data-loc]').forEach((b) => {
  b.addEventListener('click', () => setLocation((b as HTMLElement).dataset.loc as SeaLocationId));
});
btnDof.addEventListener('click', () => {
  dofOn = !dofOn;
  seaDemo.setDofEnabled(dofOn);
  townPixelDemo.setDofEnabled(dofOn);
  btnDof.classList.toggle('active', dofOn);
  btnDof.textContent = dofOn ? '移軸景深：開' : '移軸景深：關';
});
document.querySelectorAll('[data-dbg]').forEach((b) => {
  b.addEventListener('click', () => {
    const v = (b as HTMLElement).dataset.dbg as DebugView;
    depthDemo.setDebugView(v);
    document.querySelectorAll('[data-dbg]').forEach((x) => {
      x.classList.toggle('active', (x as HTMLElement).dataset.dbg === v);
    });
  });
});
splitSlider.addEventListener('input', () => setCompareSplit(Number(splitSlider.value)));
btnHalfSplit.addEventListener('click', () => setCompareSplit(currentSplit < 0.9 ? 1.0 : 0.5));

let dragging = false;
let lastX = 0;
canvas.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; });
window.addEventListener('pointerup', () => { dragging = false; });
window.addEventListener('pointermove', (e) => {
  const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
  const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  const usesDepth = sceneTab === 'tavern' || (sceneTab === 'town' && styleMode === 'plan2');
  if (usesDepth) {
    depthDemo.setPointerNormalized(nx, ny);
  } else if (dragging) {
    const dx = (e.clientX - lastX) * -0.004;
    if (sceneTab === 'sea') seaDemo.nudgeCamera(dx, 0);
    else townPixelDemo.nudgeCamera(dx, 0);
    lastX = e.clientX;
  }
});
canvas.addEventListener('wheel', (e) => {
  if (sceneTab === 'sea') seaDemo.nudgeCamera(0, e.deltaY * 0.01);
  else if (sceneTab === 'town' && styleMode === 'plan1') townPixelDemo.nudgeCamera(0, e.deltaY * 0.01);
}, { passive: true });

(window as any).__SHOWCASE__ = {
  isReady: () => ready,
  setScene,
  setStyle,
  setTimeOfDay,
  setLocation,
  setCompareSplit,
  setDebugView: (v: DebugView) => depthDemo.setDebugView(v),
  setParallax: (nx: number, ny: number) => depthDemo.setParallax(nx, ny),
  setDialogueVisible: (show: boolean) => dlgEl.classList.toggle('hidden', !show),
};

const labelPool = new Map<string, HTMLDivElement>();
function renderPortLabels(labels: Array<{ name: string; x: number; y: number; visible: boolean; culture: number }>): void {
  const seen = new Set<string>();
  for (const lb of labels) {
    if (!lb.visible) continue;
    seen.add(lb.name);
    let el = labelPool.get(lb.name);
    if (!el) {
      el = document.createElement('div');
      el.className = 'port-banner';
      el.textContent = lb.name;
      el.style.borderColor = CULTURE_COLORS[lb.culture] ?? '#c9a156';
      portLabelsEl.appendChild(el);
      labelPool.set(lb.name, el);
    }
    el.style.display = 'block';
    el.style.transform = `translate(${Math.round(lb.x)}px, ${Math.round(lb.y - 26)}px) translate(-50%, -100%)`;
  }
  for (const [name, el] of labelPool) {
    if (!seen.has(name)) el.style.display = 'none';
  }
}

const t0 = performance.now();
let lastT = t0;
function loop(): void {
  const now = performance.now();
  const dt = Math.min(0.08, (now - lastT) / 1000);
  lastT = now;
  const timeSec = (now - t0) / 1000;

  if (sceneTab === 'sea') {
    const labels = seaDemo.render(timeSec);
    renderPortLabels(labels);
  } else if (sceneTab === 'town' && styleMode === 'plan1') {
    townPixelDemo.render(timeSec);
  } else {
    depthDemo.render(timeSec, dt);
  }
  requestAnimationFrame(loop);
}

Promise.all([seaDemo.preload(), townPixelDemo.preload(), depthDemo.preload()]).then(() => {
  ready = true;
  syncActiveView();
  requestAnimationFrame(loop);
}).catch((err) => {
  console.error('[showcase] preload failed', err);
});
