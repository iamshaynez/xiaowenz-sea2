/**
 * Pure 2:1 Isometric Hand-Painted Pixel Diorama Renderer for Lisbon (640x360).
 *
 * ZERO crude programmatic 3D geometry — matches `tavern_640x360.png` pixel
 * granularity with:
 *  - 8 hand-crafted 45° isometric NB3 Lisbon landmarks (`iso_bldg_*.png`),
 *    aligned strictly to real `PORTMAP[0]` footprints & `ZA_DAT.DAT` doors.
 *  - Pre-baked 2:1 isometric diamond terrain stamps from `tile_cobble/grass/quay/water`
 *    plus vertical textured seawall drop & northern stone ramparts.
 *  - Restored fine NB3 pixel props (`prop_tree`, `prop_well`, `prop_stall`,
 *    `prop_lamp`, `prop_cargo`, `ship_player_*`, `npc_*`, `joao_walk`).
 *  - Plan A WebGL post-pass shader (7 FPS stepped Tagus River waves, shoreline
 *    foam, 4x4 Bayer dithered dusk/night lighting, and 8 nearest warm flickering
 *    lantern/window light pools).
 *  - Zero impact on 1994 MAIN.EXE logic or guest RAM.
 */
import * as THREE from 'three';
import type { ActiveRoute } from './autoWalk';
import type { MoveDir } from './inputGate';
import { timeFromSlot, type ModelSnapshot, type TownDoor } from './model';
import { SCENE_H, SCENE_W } from './sceneRenderer';

const MAP_SIZE = 96;
const TW = 32; // isometric diamond width (logical px)
const TH = 16; // isometric diamond height (logical px, exact 2:1 ratio)
const WALL_DROP = 18; // vertical seawall height (logical px)

interface IsoBuildingPlacement {
  id: string;
  spriteKey: string;
  doorId?: number;
  // Bottom-most front-right corner in tile coordinates (sits along road edge)
  anchorX: number;
  anchorY: number;
  // Fraction of sprite width/height corresponding to the bottom-most building corner
  pivotX: number;
  pivotY: number;
  drawW: number;
  drawH: number;
  sortBias?: number;
  smokeOffset?: [number, number]; // px from top-left of sprite
  lightOffset?: [number, number]; // warm window/door light pool px from top-left
  secret?: boolean;
}

// Verified Lisbon ZA_DAT.DAT (DG+0x904) doors:
//  0 市集(41,59)  1 酒店(54,34)  2 造船廠(79,64)  3 港(54,67)  4 旅店(36,46)  5 皇宮(48,7)
//  6 事務所(38,35) 7 非玩家(69,49) 8 銀行(31,59)  9 商店(14,47) 10 教會(12,62)
const ISO_BUILDINGS: IsoBuildingPlacement[] = [
  { id: 'harbor', spriteKey: 'iso_bldg_harbor', doorId: 3, anchorX: 56.8, anchorY: 67.2, pivotX: 0.62, pivotY: 0.99, drawW: 120, drawH: 117, sortBias: -0.1, lightOffset: [46, 80] },
  { id: 'market', spriteKey: 'iso_bldg_market', doorId: 0, anchorX: 45.2, anchorY: 60.0, pivotX: 0.62, pivotY: 0.99, drawW: 162, drawH: 126, sortBias: -0.15, lightOffset: [64, 86] },
  { id: 'bank', spriteKey: 'iso_bldg_guild', doorId: 8, anchorX: 35.0, anchorY: 60.0, pivotX: 0.56, pivotY: 0.99, drawW: 138, drawH: 122, sortBias: -0.15, lightOffset: [58, 86] },
  { id: 'tavern', spriteKey: 'iso_bldg_tavern', doorId: 1, anchorX: 57.6, anchorY: 35.2, pivotX: 0.55, pivotY: 0.99, drawW: 122, drawH: 122, sortBias: -0.1, smokeOffset: [84, 18], lightOffset: [46, 86] },
  { id: 'inn', spriteKey: 'iso_bldg_inn', doorId: 4, anchorX: 42.6, anchorY: 47.0, pivotX: 0.56, pivotY: 0.99, drawW: 152, drawH: 128, sortBias: -0.15, smokeOffset: [112, 16], lightOffset: [56, 88] },
  { id: 'shipyard', spriteKey: 'iso_bldg_shipyard', doorId: 2, anchorX: 83.2, anchorY: 65.2, pivotX: 0.58, pivotY: 0.99, drawW: 144, drawH: 130, sortBias: -0.1, lightOffset: [52, 86] },
  { id: 'church', spriteKey: 'iso_bldg_church', doorId: 10, anchorX: 16.5, anchorY: 63.0, pivotX: 0.54, pivotY: 0.99, drawW: 156, drawH: 181, sortBias: -0.15, lightOffset: [56, 134] },
  { id: 'guild', spriteKey: 'iso_bldg_guild', doorId: 6, anchorX: 41.8, anchorY: 36.2, pivotX: 0.56, pivotY: 0.99, drawW: 146, drawH: 130, sortBias: -0.15, lightOffset: [58, 92] },
  { id: 'itemshop', spriteKey: 'iso_bldg_tavern', doorId: 9, anchorX: 17.8, anchorY: 48.0, pivotX: 0.55, pivotY: 0.99, drawW: 124, drawH: 124, sortBias: -0.1, secret: true, lightOffset: [46, 86] },
  { id: 'manor', spriteKey: 'iso_bldg_guild', doorId: 7, anchorX: 74.2, anchorY: 50.2, pivotX: 0.56, pivotY: 0.99, drawW: 154, drawH: 136, sortBias: -0.15, lightOffset: [62, 98] },
  { id: 'palace', spriteKey: 'iso_bldg_palace', doorId: 5, anchorX: 54.0, anchorY: 8.6, pivotX: 0.62, pivotY: 0.99, drawW: 196, drawH: 164, sortBias: -0.2, lightOffset: [82, 114] },
  { id: 'watchhouse', spriteKey: 'iso_bldg_harbor', anchorX: 92.6, anchorY: 53.2, pivotX: 0.62, pivotY: 0.99, drawW: 108, drawH: 105, sortBias: -0.1 },
];

const LAMP_POSITIONS: Array<[number, number]> = [
  [44.5, 67.2], [50.4, 67.2], [58.8, 67.2], [66.5, 67.2], [75.0, 67.2],
  [34.5, 61.2], [44.5, 61.2], [47.2, 48.0], [51.5, 48.0], [47.2, 36.8], [51.5, 36.8],
];

const NPC_KEYS = ['npc_sailor', 'npc_woman', 'npc_worker', 'npc_guard'];

interface SmoothActor {
  drawX: number;
  drawY: number;
  targetX: number;
  targetY: number;
  dir: MoveDir;
  movingTimer: number;
  init: boolean;
}

interface HitBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  doorId: number;
}

export type PickResult =
  | { type: 'door'; doorId: number }
  | { type: 'tile'; x: number; y: number }
  | null;

function dirFromNum(n: number): MoveDir {
  if (n === 0) return 'up';
  if (n === 1) return 'right';
  if (n === 3) return 'left';
  return 'down';
}

function isoProj(tx: number, ty: number): [number, number] {
  return [(tx - ty) * (TW / 2), (tx + ty) * (TH / 2)];
}

function isoUnproj(sx: number, sy: number): [number, number] {
  return [sx / TW + sy / TH, sy / TH - sx / TW];
}

export class LisbonTownRenderer {
  private map: Uint8Array | null = null;
  private imgs: Record<string, HTMLImageElement | null> = {};
  private tileStamps: Record<string, HTMLCanvasElement[]> = {};
  private seawallStamp: HTMLCanvasElement | null = null;
  private rampartStamp: HTMLCanvasElement | null = null;
  private minimapBase: HTMLCanvasElement | null = null;
  private trees: Array<{ x: number; y: number }> = [];

  // Offscreen 640x360 pixel buffers fed into the Plan A WebGL post-pass shader
  private colorCanvas: HTMLCanvasElement;
  private colorCtx: CanvasRenderingContext2D;
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private baseTex: THREE.CanvasTexture;
  private maskTex: THREE.CanvasTexture;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;

  private lastHitBoxes: HitBox[] = [];
  private camX = 54.5;
  private camY = 67.5;
  private camInit = false;
  private previewTimeSlot: number | null = null;

  private player: SmoothActor = {
    drawX: 54, drawY: 69, targetX: 54, targetY: 69, dir: 'down', movingTimer: 0, init: false,
  };
  private npcs: SmoothActor[] = [0, 1, 2, 3].map(() => ({
    drawX: 0, drawY: 0, targetX: 0, targetY: 0, dir: 'down', movingTimer: 0, init: false,
  }));

  constructor() {
    this.colorCanvas = document.createElement('canvas');
    this.colorCanvas.width = SCENE_W;
    this.colorCanvas.height = SCENE_H;
    this.colorCtx = this.colorCanvas.getContext('2d')!;
    this.colorCtx.imageSmoothingEnabled = false;

    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = SCENE_W;
    this.maskCanvas.height = SCENE_H;
    this.maskCtx = this.maskCanvas.getContext('2d')!;
    this.maskCtx.imageSmoothingEnabled = false;

    this.baseTex = new THREE.CanvasTexture(this.colorCanvas);
    this.baseTex.magFilter = THREE.NearestFilter;
    this.baseTex.minFilter = THREE.NearestFilter;
    this.baseTex.generateMipmaps = false;
    this.baseTex.colorSpace = THREE.NoColorSpace; // Raw ShaderMaterial outputs sRGB 1:1 with no double-gamma darkening!

    this.maskTex = new THREE.CanvasTexture(this.maskCanvas);
    this.maskTex.magFilter = THREE.NearestFilter;
    this.maskTex.minFilter = THREE.NearestFilter;
    this.maskTex.generateMipmaps = false;

    const lightArr = Array.from({ length: 8 }, () => new THREE.Vector3(-2, -2, 0.01));
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tBase: { value: this.baseTex },
        tWater: { value: this.maskTex },
        uTime: { value: 0 },
        uMood: { value: 0 },
        uSize: { value: new THREE.Vector2(SCENE_W, SCENE_H) },
        uLights: { value: lightArr },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tBase, tWater;
        uniform float uTime, uMood;
        uniform vec2 uSize;
        uniform vec3 uLights[8];
        varying vec2 vUv;

        float bayer2(vec2 p) {
          vec2 q = mod(floor(p), 2.0);
          return (q.x + 2.0 * q.y - 2.0 * q.x * q.y) * 0.25;
        }
        float bayer4(vec2 p) {
          vec2 q = mod(floor(p), 4.0);
          return (bayer2(q) * 4.0 + bayer2(floor(q * 0.5))) * 0.25;
        }

        void main() {
          vec2 px = floor(vUv * uSize);
          vec2 uv = (px + 0.5) / uSize;
          vec3 col = texture2D(tBase, uv).rgb;
          vec3 wm = texture2D(tWater, uv).rgb;
          float t7 = floor(uTime * 7.0) / 7.0;
          float th = bayer2(px);
          float th4 = bayer4(px);

          // 7 FPS stepped pixel waves on Tagus River
          if (wm.r > 0.5) {
            float band = sin(px.y * 0.34 + t7 * 2.6 + sin(px.x * 0.09 + t7 * 1.15)) * 0.5 + 0.5;
            float glint = sin(px.x * 0.21 + px.y * 0.14 - t7 * 3.1) * 0.5 + 0.5;
            float foam = step(0.84, band * 0.55 + glint * 0.45 + (th - 0.5) * 0.16);
            col = mix(col, col * vec3(0.92, 0.99, 1.05) + vec3(0.14, 0.25, 0.34) * foam, 0.42);
          }

          // 4x4 Bayer dithered dawn/dusk/night + 8 nearest flickering lantern/window light pools
          if (uMood > 0.02) {
            vec3 tintDark = uMood < 0.62 ? vec3(0.84, 0.50, 0.44) : vec3(0.34, 0.40, 0.72);
            float d = clamp(uMood * 0.98 + (th4 - 0.5) * 0.08, 0.0, 0.76);
            vec3 dark = mix(col, col * tintDark, d);
            float flick = 0.94 + 0.06 * sin(t7 * 17.0);
            float glow = 0.0;
            for (int i = 0; i < 8; i++) {
              vec2 dxy = (uv - uLights[i].xy) * vec2(1.0, uSize.y / uSize.x);
              glow += smoothstep(uLights[i].z * flick, 0.0, length(dxy));
            }
            glow = clamp(glow, 0.0, 1.0);
            col = mix(dark, col * vec3(1.16, 0.96, 0.70) + vec3(0.11, 0.07, 0.01) * glow, glow * clamp(uMood * 1.6, 0.0, 1.0));
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
  }

  async preload(): Promise<void> {
    const loadImg = (url: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });

    const lisbonNames = [
      'tile_cobble', 'tile_grass', 'tile_quay', 'tile_water',
      'tile_wall', 'tile_roof', 'tile_seawall',
      'prop_tree', 'prop_lamp', 'prop_cargo', 'prop_stall', 'prop_well',
      'iso_bldg_harbor', 'iso_bldg_market', 'iso_bldg_tavern', 'iso_bldg_inn',
      'iso_bldg_shipyard', 'iso_bldg_church', 'iso_bldg_guild', 'iso_bldg_palace',
    ];
    const spriteNames = [
      'joao_walk', 'npc_sailor', 'npc_woman', 'npc_worker', 'npc_guard',
      'ship_player_e', 'ship_player_ne', 'ship_player_se',
    ];

    const [pmRes] = await Promise.all([
      fetch('../data/portmaps.bin').then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
      ...lisbonNames.map(async (n) => { this.imgs[n] = await loadImg(`../assets/lisbon/${n}.png`); }),
      ...spriteNames.map(async (n) => { this.imgs[n] = await loadImg(`../assets/sprites/${n}.png`); }),
    ]);

    if (pmRes && pmRes.byteLength >= MAP_SIZE * MAP_SIZE) {
      this.map = new Uint8Array(pmRes, 0, MAP_SIZE * MAP_SIZE);
      this.bakeStampsAndData();
    }
  }

  setPreviewTimeSlot(slot: number | null): void {
    this.previewTimeSlot = slot === null ? null : ((Math.round(slot) % 72) + 72) % 72;
  }

  /** Click-to-walk hit testing in stage CSS coordinates (1280x720). */
  pickClickTarget(stageX: number, stageY: number, isSplit: boolean): PickResult {
    const lx = stageX / 2;
    const ly = stageY / 2;
    if (isSplit && lx >= SCENE_W / 2) return null;

    // Buildings first (reverse paint order = front-most wins)
    for (let i = this.lastHitBoxes.length - 1; i >= 0; i--) {
      const hb = this.lastHitBoxes[i];
      if (lx >= hb.x0 && lx <= hb.x1 && ly >= hb.y0 && ly <= hb.y1) {
        return { type: 'door', doorId: hb.doorId };
      }
    }

    const centerScreenX = isSplit ? SCENE_W / 4 : SCENE_W / 2;
    const centerScreenY = SCENE_H / 2 + 24;
    const [cx, cy] = isoProj(this.camX, this.camY);
    const sx = lx - centerScreenX + cx;
    const sy = ly - centerScreenY + cy;
    const [ftx, fty] = isoUnproj(sx, sy);
    const tx = Math.floor(ftx);
    const ty = Math.floor(fty);
    if (tx >= 1 && tx <= 94 && ty >= 1 && ty <= 72 && !this.isWater(tx, ty)) {
      return { type: 'tile', x: tx, y: ty };
    }
    return null;
  }

  private getTile(tx: number, ty: number): number {
    if (!this.map || tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) return 63;
    return this.map[ty * MAP_SIZE + tx];
  }

  private isWater(tx: number, ty: number): boolean {
    if (ty >= 73) return true;
    const tid = this.getTile(tx, ty);
    if (tid === 63) return true;
    if (tx >= 4 && tx <= 18 && ty >= 30 && ty <= 38 && (tid === 67 || tid === 68 || tid === 69 || tid === 52 || tid === 60 || tid === 61 || (tid >= 144 && tid <= 158))) return true;
    if (tx >= 82 && tx <= 89 && ty >= 47 && ty <= 56 && tid >= 140) return true;
    return false;
  }

  private isQuay(tx: number, ty: number): boolean {
    const tid = this.getTile(tx, ty);
    if (ty >= 66 && ty <= 72 && tx >= 12) return true;
    return tid === 14 || tid === 15 || tid === 78 || tid === 91 || tid === 108;
  }

  private isCobble(tx: number, ty: number): boolean {
    const tid = this.getTile(tx, ty);
    if (tx >= 47 && tx <= 51 && ty >= 10 && ty <= 27) return true;
    return tid <= 9 || tid === 11 || tid === 12 || tid === 13;
  }

  /** Pre-bake 4 seamless 2:1 isometric diamond variants per terrain texture. */
  private bakeDiamondVariants(imgKey: string, fallbackColor: string, edgeShade = false): HTMLCanvasElement[] {
    const src = this.imgs[imgKey];
    const variants: HTMLCanvasElement[] = [];
    for (let v = 0; v < 4; v++) {
      const c = document.createElement('canvas');
      c.width = TW;
      c.height = TH + 2;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(TW / 2, 0);
      ctx.lineTo(TW, TH / 2);
      ctx.lineTo(TW / 2, TH);
      ctx.lineTo(0, TH / 2);
      ctx.closePath();
      ctx.clip();

      if (src && src.naturalWidth > 0) {
        // Exact 2:1 isometric shear so brick/cobble grain follows diamond axes
        const ox = (v & 1) * 32;
        const oy = (v >> 1) * 32;
        ctx.setTransform(0.5, 0.25, -0.5, 0.25, TW / 2, 0);
        ctx.drawImage(src, ox % src.naturalWidth, oy % src.naturalHeight, 32, 32, 0, 0, 32, 32);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      } else {
        ctx.fillStyle = fallbackColor;
        ctx.fillRect(0, 0, TW, TH);
      }

      if (edgeShade) {
        ctx.fillStyle = 'rgba(255, 246, 224, 0.10)';
        ctx.fillRect(0, 0, TW, 1);
      }
      ctx.restore();
      variants.push(c);
    }
    return variants;
  }

  private bakeSeawallFace(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = TW;
    c.height = TH + WALL_DROP;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const sw = this.imgs.tile_seawall;

    // South-facing vertical stone drop along the Down-Left edge (left half of diamond bottom)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, TH / 2);
    ctx.lineTo(TW / 2, TH);
    ctx.lineTo(TW / 2, TH + WALL_DROP);
    ctx.lineTo(0, TH / 2 + WALL_DROP);
    ctx.closePath();
    ctx.clip();
    if (sw && sw.naturalWidth > 0) {
      ctx.setTransform(0.5, 0.25, 0, 1, 0, TH / 2);
      ctx.drawImage(sw, 0, 0, 32, 48, 0, 0, 32, WALL_DROP);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      ctx.fillStyle = '#6e737b';
      ctx.fillRect(0, TH / 2, TW / 2, WALL_DROP + TH / 2);
    }
    // Darken wet waterline bottom
    ctx.fillStyle = 'rgba(24, 38, 52, 0.34)';
    ctx.fillRect(0, TH / 2 + WALL_DROP - 3, TW / 2 + 1, 12);
    ctx.restore();

    // Coping rim highlight & crisp dark ink outline
    ctx.strokeStyle = '#c8c6ba';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, TH / 2 + 0.5);
    ctx.lineTo(TW / 2, TH + 0.5);
    ctx.stroke();

    ctx.strokeStyle = '#241d22';
    ctx.beginPath();
    ctx.moveTo(0, TH / 2 + WALL_DROP - 0.5);
    ctx.lineTo(TW / 2, TH + WALL_DROP - 0.5);
    ctx.stroke();

    // Subtle crisp 1-2px water foam edge right at the waterline
    ctx.strokeStyle = 'rgba(220, 242, 250, 0.78)';
    ctx.setLineDash([4, 2]);
    ctx.beginPath();
    ctx.moveTo(0, TH / 2 + WALL_DROP + 1.0);
    ctx.lineTo(TW / 2, TH + WALL_DROP + 1.0);
    ctx.stroke();
    ctx.setLineDash([]);
    return c;
  }

  private bakeRampartBlock(): HTMLCanvasElement {
    const H = 30;
    const c = document.createElement('canvas');
    c.width = TW;
    c.height = TH + H;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const wallImg = this.imgs.tile_wall;

    // Top stone walkway
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(TW / 2, 0);
    ctx.lineTo(TW, TH / 2);
    ctx.lineTo(TW / 2, TH);
    ctx.lineTo(0, TH / 2);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = '#bdb4a2';
    ctx.fillRect(0, 0, TW, TH);
    ctx.restore();

    // Down-left lit face
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, TH / 2);
    ctx.lineTo(TW / 2, TH);
    ctx.lineTo(TW / 2, TH + H);
    ctx.lineTo(0, TH / 2 + H);
    ctx.closePath();
    ctx.clip();
    if (wallImg && wallImg.naturalWidth > 0) {
      ctx.setTransform(0.5, 0.25, 0, 1, 0, TH / 2);
      ctx.drawImage(wallImg, 0, 0, 32, 48, 0, 0, 32, H);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      ctx.fillStyle = '#d6ccb8';
      ctx.fillRect(0, 0, TW, TH + H);
    }
    ctx.restore();

    // Down-right shaded face
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(TW / 2, TH);
    ctx.lineTo(TW, TH / 2);
    ctx.lineTo(TW, TH / 2 + H);
    ctx.lineTo(TW / 2, TH + H);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = '#9e9582';
    ctx.fillRect(TW / 2, TH / 2, TW / 2, H + TH);
    ctx.restore();

    return c;
  }

  private bakeStampsAndData(): void {
    this.tileStamps.cobble = this.bakeDiamondVariants('tile_cobble', '#c8bea8', true);
    this.tileStamps.grass = this.bakeDiamondVariants('tile_grass', '#588a46', false);
    this.tileStamps.quay = this.bakeDiamondVariants('tile_quay', '#959ba4', true);
    this.tileStamps.water = this.bakeDiamondVariants('tile_water', '#245c92', false);
    this.seawallStamp = this.bakeSeawallFace();
    this.rampartStamp = this.bakeRampartBlock();

    // 96x96 Minimap base
    const mm = document.createElement('canvas');
    mm.width = MAP_SIZE;
    mm.height = MAP_SIZE;
    const mctx = mm.getContext('2d')!;
    const mimg = mctx.createImageData(MAP_SIZE, MAP_SIZE);
    for (let ty = 0; ty < MAP_SIZE; ty++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const o = (ty * MAP_SIZE + tx) * 4;
        if (this.isWater(tx, ty)) {
          mimg.data[o] = 42; mimg.data[o + 1] = 104; mimg.data[o + 2] = 158; mimg.data[o + 3] = 255;
        } else if (this.isQuay(tx, ty)) {
          mimg.data[o] = 158; mimg.data[o + 1] = 164; mimg.data[o + 2] = 172; mimg.data[o + 3] = 255;
        } else if (this.isCobble(tx, ty)) {
          mimg.data[o] = 208; mimg.data[o + 1] = 194; mimg.data[o + 2] = 164; mimg.data[o + 3] = 255;
        } else {
          mimg.data[o] = 92; mimg.data[o + 1] = 136; mimg.data[o + 2] = 74; mimg.data[o + 3] = 255;
        }
      }
    }
    mctx.putImageData(mimg, 0, 0);
    mctx.fillStyle = '#a8543c';
    for (const b of ISO_BUILDINGS) {
      mctx.fillRect(Math.round(b.anchorX - 5), Math.round(b.anchorY - 4), 5, 4);
    }
    this.minimapBase = mm;

    // Fine NB3 cypress trees from real PORTMAP[0] tid === 114
    this.trees = [];
    for (let ty = 12; ty < 70; ty++) {
      let lastTx = -99;
      for (let tx = 2; tx < MAP_SIZE - 2; tx++) {
        if (this.getTile(tx, ty) === 114 && tx - lastTx >= 3) {
          const nearDoor =
            (tx >= 51 && tx <= 58 && ty >= 61 && ty <= 69) ||
            (tx >= 27 && tx <= 46 && ty >= 51 && ty <= 61) ||
            (tx >= 76 && tx <= 84 && ty >= 58 && ty <= 66) ||
            (tx >= 32 && tx <= 42 && ty >= 42 && ty <= 48);
          if (!nearDoor) {
            this.trees.push({ x: tx + 0.5, y: ty + 0.5 });
            lastTx = tx;
          }
        }
      }
    }
    for (const [ex, ey] of [[48.5, 65.2], [61.2, 65.2], [25.5, 64.5], [46.0, 31.0], [52.0, 31.0]]) {
      if (!this.trees.some((tr) => Math.hypot(tr.x - ex, tr.y - ey) < 2.5)) this.trees.push({ x: ex, y: ey });
    }
  }

  private updateActor(a: SmoothActor, tx: number, ty: number, dir: MoveDir, dt: number): void {
    if (!a.init || Math.hypot(tx - a.drawX, ty - a.drawY) > 3.5) {
      a.drawX = tx; a.drawY = ty; a.targetX = tx; a.targetY = ty;
      a.dir = dir; a.movingTimer = 0; a.init = true;
      return;
    }
    if (tx !== a.targetX || ty !== a.targetY) {
      const dx = tx - a.targetX;
      const dy = ty - a.targetY;
      if (Math.abs(dx) >= Math.abs(dy)) a.dir = dx > 0 ? 'right' : 'left';
      else a.dir = dy > 0 ? 'down' : 'up';
      a.targetX = tx; a.targetY = ty; a.movingTimer = 0.25;
    } else {
      a.dir = dir;
    }
    const k = Math.min(1, dt * 11.5);
    a.drawX += (a.targetX - a.drawX) * k;
    a.drawY += (a.targetY - a.drawY) * k;
    if (Math.hypot(a.targetX - a.drawX, a.targetY - a.drawY) < 0.03) {
      a.drawX = a.targetX; a.drawY = a.targetY;
    }
    if (a.movingTimer > 0) a.movingTimer = Math.max(0, a.movingTimer - dt);
  }

  render(
    renderer: THREE.WebGLRenderer,
    snap: ModelSnapshot,
    timeSec: number,
    dt: number,
    lastInputDir: MoveDir,
    isSplit = false,
    route: ActiveRoute | null = null,
  ): void {
    if (!this.map || !snap.town) return;

    const effSlot = this.previewTimeSlot ?? snap.hud.timeSlot;
    const mood = this.previewTimeSlot !== null ? timeFromSlot(this.previewTimeSlot).mood : snap.hud.mood;
    const t7 = Math.floor(timeSec * 7) / 7;

    // 1. Update live kernel positions
    this.updateActor(this.player, snap.town.playerX, snap.town.playerY, lastInputDir, dt);
    for (let i = 0; i < 4; i++) {
      const data = snap.town.npcs.find((n) => n.id === i);
      if (data) this.updateActor(this.npcs[i], data.x, data.y, dirFromNum(data.dir), dt);
    }

    // 2. Smooth isometric camera tracking João
    const goalX = Math.max(12, Math.min(MAP_SIZE - 12, this.player.drawX + 0.5));
    const goalY = Math.max(8, Math.min(MAP_SIZE - 12, this.player.drawY - 0.5));
    if (!this.camInit || Math.hypot(goalX - this.camX, goalY - this.camY) > 6) {
      this.camX = goalX; this.camY = goalY; this.camInit = true;
    } else {
      const k = Math.min(1, dt * 8.0);
      this.camX += (goalX - this.camX) * k;
      this.camY += (goalY - this.camY) * k;
    }

    const centerScreenX = isSplit ? SCENE_W / 4 : SCENE_W / 2;
    const centerScreenY = SCENE_H / 2 + 24;
    const [camPx, camPy] = isoProj(this.camX, this.camY);
    const toScreen = (tx: number, ty: number): [number, number] => {
      const [ix, iy] = isoProj(tx, ty);
      return [Math.round(ix - camPx + centerScreenX), Math.round(iy - camPy + centerScreenY)];
    };

    const ctx = this.colorCtx;
    const mctx = this.maskCtx;
    ctx.fillStyle = '#1f5384';
    ctx.fillRect(0, 0, SCENE_W, SCENE_H);
    mctx.fillStyle = '#ff0000';
    mctx.fillRect(0, 0, SCENE_W, SCENE_H);

    // 3. Draw visible 2:1 isometric ground tiles in diagonal Painter's order
    const minSum = Math.floor(this.camX + this.camY - 26);
    const maxSum = Math.ceil(this.camX + this.camY + 26);
    const minDiff = Math.floor(this.camX - this.camY - 28);
    const maxDiff = Math.ceil(this.camX - this.camY + 28);

    const drawTileDiamond = (tx: number, ty: number) => {
      const [sx, sy] = toScreen(tx, ty);
      if (sx < -TW || sx > SCENE_W + TW || sy < -WALL_DROP - TH || sy > SCENE_H + TH) return;
      const hash = ((tx * 7 + ty * 13) & 3);
      if (this.isWater(tx, ty)) {
        const wy = sy + (ty >= 73 ? WALL_DROP : 0);
        const st = this.tileStamps.water[hash];
        if (st) ctx.drawImage(st, sx - TW / 2, wy);
        mctx.fillStyle = '#ff0000';
        mctx.beginPath();
        mctx.moveTo(sx, wy);
        mctx.lineTo(sx + TW / 2, wy + TH / 2);
        mctx.lineTo(sx, wy + TH);
        mctx.lineTo(sx - TW / 2, wy + TH / 2);
        mctx.closePath();
        mctx.fill();
        return;
      }

      // Land clears water mask
      mctx.fillStyle = '#000000';
      mctx.beginPath();
      mctx.moveTo(sx, sy);
      mctx.lineTo(sx + TW / 2, sy + TH / 2);
      mctx.lineTo(sx, sy + TH);
      mctx.lineTo(sx - TW / 2, sy + TH / 2);
      mctx.closePath();
      mctx.fill();

      const key = this.isQuay(tx, ty) ? 'quay' : this.isCobble(tx, ty) ? 'cobble' : 'grass';
      const st = this.tileStamps[key]?.[hash];
      if (st) ctx.drawImage(st, sx - TW / 2, sy);

      // Vertical stone seawall drop along southern harbor edge
      if (ty === 72 && tx >= 12 && this.seawallStamp) {
        ctx.drawImage(this.seawallStamp, sx - TW / 2, sy);
        if (tx % 5 === 0) {
          ctx.fillStyle = '#4a311f';
          ctx.fillRect(sx - 10, sy + TH / 2 + 4, 4, WALL_DROP + 4);
          ctx.fillStyle = '#241d22';
          ctx.fillRect(sx - 11, sy + TH / 2 + 4, 1, WALL_DROP + 4);
        }
      }
    };

    for (let sum = Math.max(0, minSum); sum <= Math.min((MAP_SIZE - 1) * 2, maxSum); sum++) {
      const xStart = Math.max(0, Math.floor((sum + minDiff) / 2));
      const xEnd = Math.min(MAP_SIZE - 1, Math.ceil((sum + maxDiff) / 2));
      for (let tx = xStart; tx <= xEnd; tx++) {
        const ty = sum - tx;
        if (ty >= 0 && ty < MAP_SIZE) drawTileDiamond(tx, ty);
      }
    }

    // 4. Pulsing golden 2:1 isometric Auto-Walk destination diamond
    if (route) {
      const [rx, ry] = toScreen(route.goalX, route.goalY);
      const pulse = 0.68 + Math.sin(timeSec * 7) * 0.32;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 224, 96, ${pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rx, ry + 1);
      ctx.lineTo(rx + TW / 2 - 2, ry + TH / 2);
      ctx.lineTo(rx, ry + TH - 1);
      ctx.lineTo(rx - TW / 2 + 2, ry + TH / 2);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // 5. Gather & depth-sort all isometric landmarks, ramparts, fine props, ships, NPCs, João
    type DrawItem = { sort: number; draw: () => void };
    const queue: DrawItem[] = [];
    const lightPoolCandidates: Array<{ x: number; y: number; r: number }> = [];
    const hitBoxes: HitBox[] = [];

    // Northern stone city ramparts (x=0..46 and x=52..96 along y=21)
    if (this.rampartStamp) {
      for (let rx = 2; rx < MAP_SIZE - 2; rx += 2) {
        if (rx >= 46 && rx <= 51) continue;
        const [sx, sy] = toScreen(rx, 21);
        if (sx < -40 || sx > SCENE_W + 40 || sy < -60 || sy > SCENE_H + 60) continue;
        queue.push({
          sort: rx + 21,
          draw: () => ctx.drawImage(this.rampartStamp!, sx - TW / 2, sy - 30),
        });
      }
    }

    // 12 Hand-crafted 2:1 isometric Lisbon buildings
    for (const b of ISO_BUILDINGS) {
      const im = this.imgs[b.spriteKey];
      if (!im || im.naturalWidth === 0) continue;
      const [sx, sy] = toScreen(b.anchorX, b.anchorY);
      const dx = Math.round(sx - b.drawW * b.pivotX);
      const dy = Math.round(sy - b.drawH * b.pivotY);
      if (dx + b.drawW < -16 || dx > SCENE_W + 16 || dy + b.drawH < -16 || dy > SCENE_H + 16) continue;
      if (b.doorId !== undefined) {
        hitBoxes.push({ x0: dx + 10, y0: dy + 14, x1: dx + b.drawW - 10, y1: dy + b.drawH, doorId: b.doorId });
      }
      if (b.lightOffset) {
        lightPoolCandidates.push({
          x: dx + b.lightOffset[0],
          y: dy + b.lightOffset[1],
          r: 0.125,
        });
      }
      queue.push({
        sort: b.anchorX + b.anchorY + (b.sortBias ?? 0),
        draw: () => {
          ctx.fillStyle = 'rgba(26, 20, 28, 0.24)';
          ctx.beginPath();
          ctx.ellipse(dx + b.drawW * 0.52, sy - 8, b.drawW * 0.44, 14, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.drawImage(im, dx, dy, b.drawW, b.drawH);
          // Chimney smoke puffs on Tavern & Inn
          if (b.smokeOffset) {
            for (let k = 0; k < 3; k++) {
              const cyc = (timeSec * 0.5 + k * 0.33) % 1.0;
              const px = Math.round(dx + b.smokeOffset[0] + cyc * 9);
              const py = Math.round(dy + b.smokeOffset[1] - cyc * 24);
              const sz = Math.round(4 + cyc * 5);
              ctx.fillStyle = `rgba(242, 236, 224, ${(1 - cyc) * 0.52})`;
              ctx.fillRect(px, py, sz, sz - 1);
            }
          }
          // Secret shop purple glow at 02:00
          if (b.secret && Math.floor(effSlot / 3) === 2) {
            ctx.fillStyle = 'rgba(204, 120, 255, 0.32)';
            ctx.beginPath();
            ctx.ellipse(dx + 46, dy + 86, 22, 12, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        },
      });
    }

    // Restored fine NB3 cypress trees
    const treeImg = this.imgs.prop_tree;
    if (treeImg) {
      for (const tr of this.trees) {
        const [sx, sy] = toScreen(tr.x, tr.y);
        if (sx < -32 || sx > SCENE_W + 32 || sy < -52 || sy > SCENE_H + 32) continue;
        queue.push({
          sort: tr.x + tr.y,
          draw: () => {
            ctx.fillStyle = 'rgba(24, 18, 26, 0.28)';
            ctx.beginPath();
            ctx.ellipse(sx, sy + 7, 10, 4, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.drawImage(treeImg, sx - 16, sy - 34, 32, 42);
          },
        });
      }
    }

    // Restored fine NB3 Plaza Well & Market Stall (clear of (45, 62))
    const wellImg = this.imgs.prop_well;
    if (wellImg) {
      const [sx, sy] = toScreen(42.2, 63.4);
      queue.push({
        sort: 42.2 + 63.4,
        draw: () => ctx.drawImage(wellImg, sx - 18, sy - 28, 36, 36),
      });
    }
    const stallImg = this.imgs.prop_stall;
    if (stallImg) {
      const [sx, sy] = toScreen(38.8, 63.4);
      queue.push({
        sort: 38.8 + 63.4,
        draw: () => ctx.drawImage(stallImg, sx - 24, sy - 32, 48, 40),
      });
    }

    // Restored fine NB3 Cargo Clusters on Quay
    const cargoImg = this.imgs.prop_cargo;
    if (cargoImg) {
      for (const [cx, cy] of [[49.2, 69.8], [60.6, 69.6], [71.5, 69.5], [84.0, 67.2]]) {
        const [sx, sy] = toScreen(cx, cy);
        if (sx < -32 || sx > SCENE_W + 32 || sy < -32 || sy > SCENE_H + 32) continue;
        queue.push({
          sort: cx + cy,
          draw: () => ctx.drawImage(cargoImg, sx - 16, sy - 20, 32, 28),
        });
      }
    }

    // Restored fine NB3 Street Lamps + warm dusk/night light pool anchors
    const lampImg = this.imgs.prop_lamp;
    for (const [lx, ly] of LAMP_POSITIONS) {
      const [sx, sy] = toScreen(lx, ly);
      if (sx < -32 || sx > SCENE_W + 32 || sy < -44 || sy > SCENE_H + 32) continue;
      lightPoolCandidates.push({ x: sx, y: sy - 26, r: 0.135 });
      if (lampImg) {
        queue.push({
          sort: lx + ly,
          draw: () => {
            ctx.fillStyle = 'rgba(24, 18, 26, 0.25)';
            ctx.beginPath();
            ctx.ellipse(sx, sy + 7, 7, 3, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.drawImage(lampImg, sx - 12, sy - 34, 24, 42);
            if (mood > 0.18) {
              ctx.fillStyle = `rgba(255, 224, 128, ${Math.min(0.9, mood)})`;
              ctx.fillRect(sx - 2, sy - 28, 4, 5);
            }
          },
        });
      }
    }

    // Restored fine NB3 Moored Caravels on the lowered Tagus River
    const ships: Array<[number, number, string, boolean]> = [
      [28.0, 75.8, 'ship_player_e', false],
      [48.5, 75.4, 'ship_player_se', false],
      [69.5, 75.8, 'ship_player_ne', true],
    ];
    for (let i = 0; i < ships.length; i++) {
      const [tx, ty, key, flip] = ships[i];
      const im = this.imgs[key];
      if (!im) continue;
      const [sx, sy] = toScreen(tx, ty);
      const bob = Math.round(Math.sin(t7 * 2.2 + i * 1.9) * 2);
      if (sx < -80 || sx > SCENE_W + 80 || sy < -80 || sy > SCENE_H + 80) continue;
      queue.push({
        sort: tx + ty + 2,
        draw: () => {
          ctx.save();
          if (flip) {
            ctx.translate(sx, sy + WALL_DROP + bob - 44);
            ctx.scale(-1, 1);
            ctx.drawImage(im, -36, 0, 72, 64);
          } else {
            ctx.drawImage(im, sx - 36, sy + WALL_DROP + bob - 44, 72, 64);
          }
          ctx.restore();
        },
      });
    }

    // 4 Fine NB3 Live Kernel Patrolling NPCs (DG+0xCBC)
    for (let i = 0; i < 4; i++) {
      const data = snap.town.npcs.find((n) => n.id === i);
      const im = this.imgs[NPC_KEYS[i]];
      if (!data || !im) continue;
      const a = this.npcs[i];
      const [sx, sy] = toScreen(a.drawX + 0.5, a.drawY + 0.5);
      if (sx < -24 || sx > SCENE_W + 24 || sy < -40 || sy > SCENE_H + 24) continue;
      const flip = a.dir === 'left' || a.dir === 'down';
      queue.push({
        sort: a.drawX + a.drawY + 1.0,
        draw: () => {
          ctx.fillStyle = 'rgba(24, 18, 26, 0.34)';
          ctx.beginPath();
          ctx.ellipse(sx, sy + 7, 8, 3, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.save();
          if (flip) {
            ctx.translate(sx, sy - 25);
            ctx.scale(-1, 1);
            ctx.drawImage(im, -12, 0, 24, 32);
          } else {
            ctx.drawImage(im, sx - 12, sy - 25, 24, 32);
          }
          ctx.restore();
        },
      });
    }

    // Captain João (`joao_walk.png` 3x3 animated NB3 sprite sheet)
    const joaoImg = this.imgs.joao_walk;
    if (joaoImg) {
      const [sx, sy] = toScreen(this.player.drawX + 0.5, this.player.drawY + 0.5);
      const row = this.player.dir === 'down' ? 0 : this.player.dir === 'up' ? 1 : 2;
      const col = this.player.movingTimer > 0 ? [1, 0, 2, 0][Math.floor(timeSec * 10) % 4] : 0;
      const flip = this.player.dir === 'left';
      queue.push({
        sort: this.player.drawX + this.player.drawY + 1.05,
        draw: () => {
          ctx.fillStyle = 'rgba(24, 18, 26, 0.42)';
          ctx.beginPath();
          ctx.ellipse(sx, sy + 7, 9, 4, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.save();
          if (flip) {
            ctx.translate(sx, sy - 27);
            ctx.scale(-1, 1);
            ctx.drawImage(joaoImg, col * 24, row * 32, 24, 32, -13, 0, 26, 35);
          } else {
            ctx.drawImage(joaoImg, col * 24, row * 32, 24, 32, sx - 13, sy - 27, 26, 35);
          }
          ctx.restore();
        },
      });
    }

    queue.sort((a, b) => a.sort - b.sort);
    for (const item of queue) item.draw();
    this.lastHitBoxes = hitBoxes;

    // 6. Crisp pixel V-wing seagulls drifting over Tagus
    for (let i = 0; i < 3; i++) {
      const gx = Math.round(((timeSec * (14 + i * 5) + i * 190) % (SCENE_W + 60)) - 30);
      const gy = Math.round(SCENE_H - 58 + i * 14 + Math.sin(timeSec * 2 + i) * 3);
      const flap = (Math.floor(t7 * 7 + i) & 1) ? 1 : -1;
      ctx.fillStyle = '#241d22';
      ctx.fillRect(gx - 4, gy + (flap > 0 ? 0 : 1), 3, 2);
      ctx.fillRect(gx + 1, gy + (flap > 0 ? 0 : 1), 3, 2);
      ctx.fillStyle = '#f8f2e6';
      ctx.fillRect(gx - 3, gy, 3, 1);
      ctx.fillRect(gx, gy + 1, 1, 1);
      ctx.fillRect(gx + 1, gy, 3, 1);
    }

    // 7. Upload 640x360 offscreen canvases and execute Plan A WebGL post-pass shader
    this.baseTex.needsUpdate = true;
    this.maskTex.needsUpdate = true;
    this.postMat.uniforms.uTime.value = timeSec;
    this.postMat.uniforms.uMood.value = mood;

    const uLights = this.postMat.uniforms.uLights.value as THREE.Vector3[];
    const nearest = lightPoolCandidates
      .filter((l) => l.x >= -20 && l.x <= SCENE_W + 20 && l.y >= -20 && l.y <= SCENE_H + 20)
      .sort((a, b) => Math.hypot(a.x - centerScreenX, a.y - centerScreenY) - Math.hypot(b.x - centerScreenX, b.y - centerScreenY))
      .slice(0, 8);
    for (let i = 0; i < 8; i++) {
      const l = nearest[i];
      if (l && mood > 0.16) uLights[i].set(l.x / SCENE_W, 1.0 - l.y / SCENE_H, l.r);
      else uLights[i].set(-2, -2, 0.01);
    }

    renderer.render(this.postScene, this.postCam);
  }

  /** Draw crisp 96x96 minimap with doors, live Auto-Walk route, and João dot. */
  renderMinimap(
    target: HTMLCanvasElement,
    doors: TownDoor[],
    playerX: number,
    playerY: number,
    timeSec: number,
    route: ActiveRoute | null,
  ): void {
    const ctx = target.getContext('2d');
    if (!ctx || !this.minimapBase) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.minimapBase, 0, 0, target.width, target.height);
    const sx = target.width / MAP_SIZE;
    const sy = target.height / MAP_SIZE;

    if (route && route.path.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(playerX * sx, playerY * sy);
      for (const [rx, ry] of route.path) ctx.lineTo((rx + 0.5) * sx, (ry + 0.5) * sy);
      ctx.strokeStyle = '#241d22';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#ffd43b';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#241d22';
      ctx.fillRect(Math.round(route.goalX * sx) - 4, Math.round(route.goalY * sy) - 4, 9, 9);
      ctx.fillStyle = '#ff5442';
      ctx.fillRect(Math.round(route.goalX * sx) - 3, Math.round(route.goalY * sy) - 3, 7, 7);
      ctx.fillStyle = '#ffe97d';
      ctx.fillRect(Math.round(route.goalX * sx) - 1, Math.round(route.goalY * sy) - 1, 3, 3);
    }

    for (const d of doors) {
      ctx.fillStyle = d.isOpen ? '#ffe082' : '#7b727a';
      ctx.fillRect(Math.round(d.x * sx) - 1, Math.round(d.y * sy) - 1, 3, 3);
    }
    if ((Math.floor(timeSec * 4) & 1) === 0) {
      ctx.fillStyle = '#241d22';
      ctx.fillRect(Math.round(playerX * sx) - 3, Math.round(playerY * sy) - 3, 7, 7);
      ctx.fillStyle = '#5cf2ff';
      ctx.fillRect(Math.round(playerX * sx) - 2, Math.round(playerY * sy) - 2, 5, 5);
    }
  }
}
