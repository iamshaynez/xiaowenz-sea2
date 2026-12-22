import * as THREE from 'three';
import {
  DISCOVERIES,
  FACILITIES,
  PORT_MAP_SIZE,
  PORTS,
  SECTOR_COLS,
  SECTOR_ROWS,
  WORLD_H,
  WORLD_W,
  getPort,
  shortestDeltaX,
  wrapWorldX,
  type FacilityId,
  type PortDef,
} from '../data/orthodoxData';
import type { GameState } from '../state/gameState';
import { BATTLE_GRID_H, BATTLE_GRID_W, getReachableCells, gridDist } from '../systems/battleSystem';
import type { PortTownSystem } from '../systems/portTownSystem';
import { DIR_VECS, type SailingSystem } from '../systems/sailingSystem';

export const LOGICAL_W = 640;
export const LOGICAL_H = 360;

// 16x10 Battle grid layout in 640x360 logical space
export const GRID_CELL_W = 34;
export const GRID_CELL_H = 23;
export const GRID_OX = Math.floor((LOGICAL_W - BATTLE_GRID_W * GRID_CELL_W) / 2); // 48
export const GRID_OY = 52;

const FACILITY_MODALS = new Set<string>([
  'harbor', 'market', 'tavern', 'shipyard', 'inn', 'bank', 'itemshop', 'guild', 'palace', 'church',
]);

const LIGHT_POOLS: Record<string, Array<[number, number, number]>> = {
  harbor: [[186 / 640, 1 - 196 / 360, 0.09], [274 / 640, 1 - 170 / 360, 0.09], [388 / 640, 1 - 210 / 360, 0.09]],
  tavern: [[214 / 640, 1 - 146 / 360, 0.16], [422 / 640, 1 - 160 / 360, 0.12]],
  market: [[356 / 640, 1 - 150 / 360, 0.14], [480 / 640, 1 - 120 / 360, 0.13]],
  shipyard: [[176 / 640, 1 - 180 / 360, 0.12], [295 / 640, 1 - 245 / 360, 0.1]],
  guild: [[360 / 640, 1 - 148 / 360, 0.15], [220 / 640, 1 - 164 / 360, 0.1]],
  battle: [[116 / 640, 1 - 134 / 360, 0.07]],
  duel: [[160 / 640, 1 - 66 / 360, 0.12]],
};

const CULTURE_TINT: Array<[number, number, number]> = [
  [1.0, 1.0, 1.0],
  [0.95, 0.99, 1.04],
  [1.06, 1.01, 0.92],
  [1.04, 0.98, 0.91],
  [1.05, 1.02, 0.94],
  [0.98, 1.01, 1.03],
  [0.97, 1.03, 1.04],
];

interface CannonFx {
  sx: number; sy: number; ex: number; ey: number; t: number; dur: number;
}
interface SmokeFx {
  x: number; y: number; age: number; max: number;
}

export class PixelRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene3 = new THREE.Scene();
  private cam3 = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  private fx: CanvasRenderingContext2D;
  private textures: Record<string, { base: THREE.Texture; mask: THREE.Texture; hasWater: boolean }> = {};
  private dummyMask: THREE.Texture;

  private portTown: PortTownSystem | null = null;
  private sailing: SailingSystem | null = null;
  private worldBaseCanvas: HTMLCanvasElement | null = null;
  private worldBaseReady = false;
  private worldTilesReady = false;

  // v4.0 NB3 2D Pixel Barista sprites & seamless world textures
  private worldImgs: Record<string, HTMLImageElement | null> = {};
  private sprites: Record<string, HTMLImageElement | null> = {};
  private fogPattern: CanvasPattern | null = null;

  // v4.5 Lisbon full NB3-textured town remaster
  private lisbonImgs: Record<string, HTMLImageElement | null> = {};
  private lisbonPatterns: Record<string, CanvasPattern | null> = {};
  private lisbonGroundCanvas: HTMLCanvasElement | null = null;
  private lisbonTrees: Array<{ x: number; y: number }> = [];
  private lisbonTownCamInit = false;

  // Smooth world camera & ship wake trail
  private worldCamX = 57;
  private worldCamY = 173;
  private worldCamInit = false;
  private wakeTrail: Array<{ wx: number; wy: number; age: number }> = [];
  private wakeAccum = 0;

  private cannonFx: CannonFx[] = [];
  private smokeFx: SmokeFx[] = [];
  private townCamTileX = 48;
  private townCamTileY = 58;
  private duelFlash = 0;

  constructor(glCanvas: HTMLCanvasElement, fxCanvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    glCanvas.width = LOGICAL_W;
    glCanvas.height = LOGICAL_H;
    fxCanvas.width = LOGICAL_W;
    fxCanvas.height = LOGICAL_H;
    this.resize();
    this.fx = fxCanvas.getContext('2d')!;
    this.fx.imageSmoothingEnabled = false;

    const dc = document.createElement('canvas');
    dc.width = 1; dc.height = 1;
    this.dummyMask = new THREE.CanvasTexture(dc);
    this.dummyMask.magFilter = THREE.NearestFilter;
    this.dummyMask.minFilter = THREE.NearestFilter;

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tBase: { value: this.dummyMask },
        tWater: { value: this.dummyMask },
        uTime: { value: 1.2 },
        uSize: { value: new THREE.Vector2(LOGICAL_W, LOGICAL_H) },
        uHasWater: { value: 0.0 },
        uMood: { value: 0.0 },
        uTint: { value: new THREE.Vector3(1, 1, 1) },
        uLight0: { value: new THREE.Vector3(-1, -1, 0.01) },
        uLight1: { value: new THREE.Vector3(-1, -1, 0.01) },
        uLight2: { value: new THREE.Vector3(-1, -1, 0.01) },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tBase, tWater;
        uniform float uTime, uHasWater, uMood;
        uniform vec2 uSize;
        uniform vec3 uTint, uLight0, uLight1, uLight2;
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
          vec2 snapUv = clamp((px + 0.5) / uSize, 0.0, 1.0);
          vec3 col = texture2D(tBase, snapUv).rgb * uTint;
          float t7 = floor(uTime * 7.0) / 7.0;
          float th = bayer2(px);
          float th4 = bayer4(px);

          if (uHasWater > 0.5) {
            vec3 wm = texture2D(tWater, snapUv).rgb;
            if (wm.r > 0.5) {
              float band = sin(px.y * 0.45 + t7 * 2.8 + sin(px.x * 0.08 + t7 * 1.1)) * 0.5 + 0.5;
              float ripple = sin(px.x * 0.22 + px.y * 0.16 - t7 * 3.4) * 0.5 + 0.5;
              float foam = step(0.84, band * 0.55 + ripple * 0.45 + (th - 0.5) * 0.16);
              if (wm.g > 0.4) {
                col = mix(col, vec3(0.86, 0.94, 0.98), foam * 0.35);
              } else {
                col = mix(col, col * vec3(0.92, 0.98, 1.04) + vec3(0.06, 0.11, 0.15) * foam, 0.32);
              }
            }
          }

          if (uMood > 0.02) {
            vec3 tintDark = uMood < 0.6
              ? vec3(0.94, 0.72, 0.58)
              : vec3(0.42, 0.48, 0.76);
            float d = clamp(uMood * 0.65 + (th4 - 0.5) * 0.08, 0.0, 0.72);
            vec3 nightCol = mix(col, col * tintDark, d);
            float l0 = smoothstep(uLight0.z, 0.0, distance(vUv, uLight0.xy));
            float l1 = smoothstep(uLight1.z, 0.0, distance(vUv, uLight1.xy));
            float l2 = smoothstep(uLight2.z, 0.0, distance(vUv, uLight2.xy));
            float glow = clamp(l0 + l1 + l2, 0.0, 1.0);
            col = mix(nightCol, col * vec3(1.12, 0.96, 0.76), glow * uMood * 0.85);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.scene3.add(quad);
  }

  setSystems(portTown: PortTownSystem, sailing: SailingSystem): void {
    this.portTown = portTown;
    this.sailing = sailing;
    this.buildWorldBaseCanvas();
  }

  private buildWorldBaseCanvas(): void {
    if (!this.sailing) return;
    const terrain = this.sailing.getTerrainArray();
    if (!terrain) return;

    const scale = 2; // 2160x1080 high-precision textured world map!
    const bw = WORLD_W * scale;
    const bh = WORLD_H * scale;
    const c = document.createElement('canvas');
    c.width = bw;
    c.height = bh;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(bw, bh);
    const data = img.data;

    // Extract pixel data from loaded NB3 64x64 seamless tiles (graceful fallback palette if missing)
    const extractTileData = (key: string): Uint8ClampedArray | null => {
      const im = this.worldImgs[key];
      if (!im || !im.complete || im.naturalWidth === 0) return null;
      const tc = document.createElement('canvas');
      tc.width = 64;
      tc.height = 64;
      const tctx = tc.getContext('2d')!;
      tctx.drawImage(im, 0, 0, 64, 64);
      return tctx.getImageData(0, 0, 64, 64).data;
    };

    const tileKeys = ['tile_ocean', 'tile_shallows', 'tile_temperate', 'tile_arid', 'tile_highland', 'tile_coast'];
    const tileDatas = tileKeys.map(extractTileData);

    const pal: Array<[number, number, number]> = [
      [26, 62, 114],    // 0 deep ocean
      [48, 108, 158],   // 1 shallow/coastal water
      [96, 134, 72],    // 2 temperate land
      [168, 146, 94],   // 3 arid / steppe / sand
      [126, 108, 76],   // 4 highland / interior
      [194, 176, 120],  // 5 coast / river
    ];

    const isLand = (tx: number, ty: number) => {
      const ix = ((tx % WORLD_W) + WORLD_W) % WORLD_W;
      const iy = Math.max(0, Math.min(WORLD_H - 1, ty));
      return terrain[iy * WORLD_W + ix] >= 2;
    };

    for (let ty = 0; ty < WORLD_H; ty++) {
      for (let tx = 0; tx < WORLD_W; tx++) {
        const tid = terrain[ty * WORLD_W + tx];
        const tIdx = tid < 6 ? tid : 0;
        const td = tileDatas[tIdx];
        const land = tid >= 2;
        const borderWater = land && (!isLand(tx - 1, ty) || !isLand(tx + 1, ty) || !isLand(tx, ty - 1) || !isLand(tx, ty + 1));
        const borderLand = !land && (isLand(tx - 1, ty) || isLand(tx + 1, ty) || isLand(tx, ty - 1) || isLand(tx, ty + 1));
        const nearLand2 = !land && !borderLand && (isLand(tx - 2, ty) || isLand(tx + 2, ty) || isLand(tx, ty - 2) || isLand(tx, ty + 2));
        // NW sunlight bevel vs SE shadow on interior relief
        const shade = land && !isLand(tx - 1, ty - 1) ? 1.12 : land && !isLand(tx + 1, ty + 1) ? 0.88 : 1.0;

        for (let sy = 0; sy < scale; sy++) {
          const py = ty * scale + sy;
          const tileY = py & 63;
          for (let sx = 0; sx < scale; sx++) {
            const px = tx * scale + sx;
            const tileX = px & 63;
            let r: number, g: number, b: number;
            if (td) {
              const to = (tileY * 64 + tileX) * 4;
              r = td[to];
              g = td[to + 1];
              b = td[to + 2];
            } else {
              const rgb = pal[tIdx];
              r = rgb[0];
              g = rgb[1];
              b = rgb[2];
            }

            if (borderWater && (sx === 0 || sy === 0 || sx === 1 && !isLand(tx + 1, ty) || sy === 1 && !isLand(tx, ty + 1))) {
              // Crisp #241d22 1px dark-plum coastline outline
              r = 36; g = 29; b = 34;
            } else if (borderLand) {
              // Sunlit turquoise surf foam hugging every real landmass!
              const foam = ((px * 13 + py * 7) & 3) === 0;
              if (foam) {
                r = Math.min(255, Math.round(r * 0.45 + 216 * 0.55));
                g = Math.min(255, Math.round(g * 0.45 + 244 * 0.55));
                b = Math.min(255, Math.round(b * 0.45 + 255 * 0.55));
              } else {
                r = Math.round(r * 0.65 + 78 * 0.35);
                g = Math.round(g * 0.65 + 168 * 0.35);
                b = Math.round(b * 0.65 + 206 * 0.35);
              }
            } else if (nearLand2) {
              // Gentle shallow reef blend
              r = Math.round(r * 0.8 + 56 * 0.2);
              g = Math.round(g * 0.8 + 132 * 0.2);
              b = Math.round(b * 0.8 + 178 * 0.2);
            } else if (land && shade !== 1.0) {
              r = Math.min(255, Math.round(r * shade));
              g = Math.min(255, Math.round(g * shade));
              b = Math.min(255, Math.round(b * shade));
            }

            const o = (py * bw + px) * 4;
            data[o] = r;
            data[o + 1] = g;
            data[o + 2] = b;
            data[o + 3] = 255;
          }
        }
      }
    }

    ctx.putImageData(img, 0, 0);
    this.worldBaseCanvas = c;
    this.worldBaseReady = true;
    this.worldTilesReady = tileDatas.some(Boolean);
  }

  snapWorldCamera(wx: number, wy: number): void {
    this.worldCamX = wrapWorldX(wx);
    this.worldCamY = wy;
    this.worldCamInit = true;
    this.wakeTrail = [];
  }

  getWorldBaseCanvas(): HTMLCanvasElement | null {
    if (!this.worldBaseReady) this.buildWorldBaseCanvas();
    return this.worldBaseCanvas;
  }

  resize(): void {
    this.renderer.setSize(LOGICAL_W, LOGICAL_H, false);
  }

  async preload(): Promise<void> {
    const loader = new THREE.TextureLoader();
    const loadTex = (url: string) =>
      new Promise<THREE.Texture | null>((resolve) => {
        loader.load(
          url,
          (t) => {
            t.magFilter = THREE.NearestFilter;
            t.minFilter = THREE.NearestFilter;
            t.generateMipmaps = false;
            t.colorSpace = THREE.SRGBColorSpace;
            resolve(t);
          },
          undefined,
          () => resolve(null),
        );
      });

    const entries: Array<[string, boolean]> = [
      ['title', true],
      ['harbor', true],
      ['tavern', false],
      ['market', false],
      ['shipyard', true],
      ['guild', false],
      ['ocean', true],
      ['battle', true],
      ['duel', true],
    ];

    const loadImg = (url: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });

    const worldTileNames = ['tile_ocean', 'tile_shallows', 'tile_temperate', 'tile_arid', 'tile_highland', 'tile_coast', 'tile_fog', 'icon_port'];
    const spriteNames = ['ship_player_e', 'ship_player_ne', 'ship_player_se', 'ship_enemy', 'duelist_player', 'duelist_enemy'];
    const lisbonNames = ['tile_cobble', 'tile_grass', 'tile_quay', 'tile_water', 'tile_wall', 'tile_roof', 'tile_seawall', 'prop_tree'];

    await Promise.all([
      ...entries.map(async ([key, hasWater]) => {
        const base = await loadTex(`/assets/scenes/${key}_640x360.png`);
        if (!base) return;
        let mask = this.dummyMask;
        if (hasWater) {
          const m = await loadTex(`/assets/scenes/${key}_water_mask.png`);
          if (m) mask = m;
        }
        this.textures[key] = { base, mask, hasWater };
      }),
      ...worldTileNames.map(async (name) => {
        this.worldImgs[name] = await loadImg(`/assets/world/${name}.png`);
      }),
      ...spriteNames.map(async (name) => {
        this.sprites[name] = await loadImg(`/assets/sprites/${name}.png`);
      }),
      ...lisbonNames.map(async (name) => {
        this.lisbonImgs[name] = await loadImg(`/assets/lisbon/${name}.png`);
      }),
    ]);

    const fogImg = this.worldImgs['tile_fog'];
    if (fogImg) {
      this.fogPattern = this.fx.createPattern(fogImg, 'repeat');
    }
    for (const key of ['tile_cobble', 'tile_grass', 'tile_quay', 'tile_water', 'tile_wall', 'tile_roof', 'tile_seawall']) {
      const im = this.lisbonImgs[key];
      if (im) this.lisbonPatterns[key] = this.fx.createPattern(im, 'repeat');
    }
    if (this.sailing) {
      this.buildWorldBaseCanvas();
    }
  }

  spawnCannonFx(fromGx: number, fromGy: number, toGx: number, toGy: number): void {
    const sx = GRID_OX + fromGx * GRID_CELL_W + GRID_CELL_W / 2;
    const sy = GRID_OY + fromGy * GRID_CELL_H + GRID_CELL_H / 2;
    const ex = GRID_OX + toGx * GRID_CELL_W + GRID_CELL_W / 2;
    const ey = GRID_OY + toGy * GRID_CELL_H + GRID_CELL_H / 2;
    this.cannonFx.push({ sx, sy, ex, ey, t: 0, dur: 0.34 });
  }

  triggerDuelFlash(): void {
    this.duelFlash = 0.25;
  }

  private getMoodFromHour(hour: number): number {
    if (hour >= 7 && hour < 17) return 0.0; // crisp pure daylight 1.0
    if (hour >= 17 && hour < 20) return 0.42; // golden dusk
    if (hour === 2) return 0.86; // mystical 2am secret shop hour
    return 0.78; // deep moonlit night
  }

  private resolveBgKey(state: GameState): string {
    if ((state.screen === 'title' || state.screen === 'charSelect') && this.textures['title']) {
      return 'title';
    }
    if (state.screen === 'cutscene') {
      if (state.sndtSession && this.textures[state.sndtSession.bgKey]) {
        return state.sndtSession.bgKey;
      }
      if (state.cutscene) {
        const b = state.cutscene.beats[state.cutscene.index];
        if (b && this.textures[b.bg]) return b.bg;
      }
    }
    if (state.screen === 'harbor' && state.modal && FACILITY_MODALS.has(state.modal)) {
      const fac = FACILITIES.find((f) => f.id === state.modal);
      if (fac && this.textures[fac.bgKey]) return fac.bgKey;
    }
    if (state.screen === 'battle') return 'battle';
    if (state.screen === 'duel') return 'duel';
    if (state.screen === 'world') return 'ocean';
    return 'harbor';
  }

  render(state: GameState, t: number, dt: number): void {
    // 1. Update WebGL Pixel Barista backdrop shader
    const bgKey = this.resolveBgKey(state);
    const entry = this.textures[bgKey] || this.textures['harbor'];
    if (entry) {
      this.mat.uniforms.tBase.value = entry.base;
      this.mat.uniforms.tWater.value = entry.mask;
      this.mat.uniforms.uHasWater.value = entry.hasWater ? 1.0 : 0.0;
    }
    const mood = state.screen === 'title' || state.screen === 'charSelect' ? 0.0 : this.getMoodFromHour(state.hour);
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uMood.value = mood;

    const port = getPort(state.currentPortId);
    const tint = CULTURE_TINT[port.culture] || CULTURE_TINT[0];
    this.mat.uniforms.uTint.value.set(tint[0], tint[1], tint[2]);
    const pools = LIGHT_POOLS[bgKey] || LIGHT_POOLS['harbor'];
    this.mat.uniforms.uLight0.value.set(pools[0]?.[0] ?? -1, pools[0]?.[1] ?? -1, pools[0]?.[2] ?? 0.01);
    this.mat.uniforms.uLight1.value.set(pools[1]?.[0] ?? -1, pools[1]?.[1] ?? -1, pools[1]?.[2] ?? 0.01);
    this.mat.uniforms.uLight2.value.set(pools[2]?.[0] ?? -1, pools[2]?.[1] ?? -1, pools[2]?.[2] ?? 0.01);

    this.renderer.render(this.scene3, this.cam3);

    // 2. Render crisp 2D pixel game layer on fx-canvas
    const ctx = this.fx;
    ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);

    if (state.screen === 'harbor' && !(state.modal && FACILITY_MODALS.has(state.modal))) {
      this.renderPortTown96(ctx, state, t, dt, mood);
    } else if (state.screen === 'world') {
      this.renderWorldGlobe(ctx, state, t, dt);
    } else if (state.screen === 'battle') {
      this.renderBattleGrid(ctx, state, t, dt);
    } else if (state.screen === 'duel') {
      this.renderDuelScene(ctx, state, t, dt);
    }
  }

  private getTownTilePx(state: GameState): number {
    const port = getPort(state.currentPortId);
    if (port.portIndex === 0 && this.lisbonImgs['tile_cobble']) return 20;
    return 16;
  }

  screenToTownTile(state: GameState, px: number, py: number): { x: number; y: number } {
    const tilePx = this.getTownTilePx(state);
    const viewTilesW = LOGICAL_W / tilePx;
    const viewTilesH = LOGICAL_H / tilePx;
    const originX = this.townCamTileX - viewTilesW / 2;
    const originY = this.townCamTileY - viewTilesH / 2;
    return {
      x: Math.max(0, Math.min(PORT_MAP_SIZE - 1, originX + px / tilePx)),
      y: Math.max(0, Math.min(PORT_MAP_SIZE - 1, originY + py / tilePx)),
    };
  }

  screenToBattleCell(px: number, py: number): { gx: number; gy: number } | null {
    const gx = Math.floor((px - GRID_OX) / GRID_CELL_W);
    const gy = Math.floor((py - GRID_OY) / GRID_CELL_H);
    if (gx < 0 || gy < 0 || gx >= BATTLE_GRID_W || gy >= BATTLE_GRID_H) return null;
    return { gx, gy };
  }

  private buildLisbonGroundCanvas(map: Uint8Array): void {
    const tilePx = 20;
    const size = PORT_MAP_SIZE * tilePx; // 1920x1920
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    const getTile = (tx: number, ty: number) => {
      if (tx < 0 || ty < 0 || tx >= PORT_MAP_SIZE || ty >= PORT_MAP_SIZE) return 63;
      return map[ty * PORT_MAP_SIZE + tx];
    };

    const drawPatternTile = (key: string, tx: number, ty: number) => {
      const im = this.lisbonImgs[key];
      const dx = tx * tilePx;
      const dy = ty * tilePx;
      if (im) {
        const sx = (dx & 63);
        const sy = (dy & 63);
        const w1 = Math.min(tilePx, 64 - sx);
        const h1 = Math.min(tilePx, 64 - sy);
        ctx.drawImage(im, sx, sy, w1, h1, dx, dy, w1, h1);
        if (w1 < tilePx) ctx.drawImage(im, 0, sy, tilePx - w1, h1, dx + w1, dy, tilePx - w1, h1);
        if (h1 < tilePx) ctx.drawImage(im, sx, 0, w1, tilePx - h1, dx, dy + h1, w1, tilePx - h1);
        if (w1 < tilePx && h1 < tilePx) ctx.drawImage(im, 0, 0, tilePx - w1, tilePx - h1, dx + w1, dy + h1, tilePx - w1, tilePx - h1);
      } else {
        ctx.fillStyle = key === 'tile_water' ? '#245c92' : key === 'tile_grass' ? '#588a46' : '#c2b9a8';
        ctx.fillRect(dx, dy, tilePx, tilePx);
      }
    };

    const isLisbonWater = (tx: number, ty: number): boolean => {
      if (ty >= 73) return true;
      const tid = getTile(tx, ty);
      if (tid === 63) return true;
      // Western decorative pond basin
      if (tx >= 4 && tx <= 18 && ty >= 30 && ty <= 38 && (tid === 63 || tid === 67 || tid === 68 || tid === 69 || tid === 52 || tid === 60 || tid === 61 || tid === 144 || tid === 145 || tid === 147 || tid === 149 || tid === 153 || tid === 154 || tid === 157 || tid === 158)) return true;
      // Eastern shipyard drydock basin
      if (tx >= 82 && tx <= 89 && ty >= 47 && ty <= 56 && (tid === 63 || tid >= 140)) return true;
      return false;
    };

    const isQuayZone = (tx: number, ty: number): boolean => {
      const tid = getTile(tx, ty);
      if (ty >= 66 && ty <= 71 && tx >= 12) return true;
      if (tid === 14 || tid === 15 || tid === 78 || tid === 91 || tid === 108) return true;
      return false;
    };

    const isCobble = (tx: number, ty: number): boolean => {
      const tid = getTile(tx, ty);
      // Central royal archway & road beneath city wall
      if (tx >= 47 && tx <= 51 && ty >= 10 && ty <= 27) return true;
      return tid <= 9 || tid === 11 || tid === 12 || tid === 13;
    };

    // Pass 1: Paint 100% seamless NB3 textures across all 96x96 tiles (ZERO raw DOS tiles!)
    for (let ty = 0; ty < PORT_MAP_SIZE; ty++) {
      for (let tx = 0; tx < PORT_MAP_SIZE; tx++) {
        const dx = tx * tilePx;
        const dy = ty * tilePx;

        if (isLisbonWater(tx, ty)) {
          drawPatternTile('tile_water', tx, ty);
          // Subtle shoreline depth shadow immediately under seawall
          if (ty === 73 && tx >= 12) {
            ctx.fillStyle = 'rgba(18, 32, 54, 0.36)';
            ctx.fillRect(dx, dy, tilePx, 5);
            ctx.fillStyle = 'rgba(196, 232, 250, 0.28)';
            ctx.fillRect(dx + ((tx * 7) % 6), dy + 5, 10, 1);
          }
          continue;
        }

        if ((ty === 72 && tx >= 12) || (ty === 71 && isLisbonWater(tx, ty + 1))) {
          const sw = this.lisbonImgs['tile_seawall'];
          if (sw) {
            ctx.drawImage(sw, (dx & 63) % 32, 0, 20, 64, dx, dy, tilePx, tilePx + 4);
          } else {
            ctx.fillStyle = '#6c727a';
            ctx.fillRect(dx, dy, tilePx, tilePx);
          }
          ctx.fillStyle = '#241d22';
          ctx.fillRect(dx, dy, tilePx, 1);
          ctx.fillStyle = '#c2c8d0';
          ctx.fillRect(dx, dy + 1, tilePx, 2);
          continue;
        }

        if (isQuayZone(tx, ty)) {
          drawPatternTile('tile_quay', tx, ty);
          // Raised cool granite curb along north edge of quay
          if (ty === 66 && tx >= 12 && !isQuayZone(tx, ty - 1)) {
            ctx.fillStyle = '#241d22';
            ctx.fillRect(dx, dy, tilePx, 1);
            ctx.fillStyle = '#bcc3cc';
            ctx.fillRect(dx, dy + 1, tilePx, 2);
          }
          continue;
        }

        if (isCobble(tx, ty)) {
          drawPatternTile('tile_cobble', tx, ty);
          // Crisp curb trim where Calçada Portuguesa meets grass
          const adjGrassT = ty > 0 && getTile(tx, ty - 1) === 10;
          const adjGrassB = ty < PORT_MAP_SIZE - 1 && getTile(tx, ty + 1) === 10;
          const adjGrassL = tx > 0 && getTile(tx - 1, ty) === 10;
          const adjGrassR = tx < PORT_MAP_SIZE - 1 && getTile(tx + 1, ty) === 10;
          if (adjGrassT) { ctx.fillStyle = '#4a403c'; ctx.fillRect(dx, dy, tilePx, 1); ctx.fillStyle = '#e6dec9'; ctx.fillRect(dx, dy + 1, tilePx, 1); }
          if (adjGrassB) { ctx.fillStyle = '#4a403c'; ctx.fillRect(dx, dy + tilePx - 1, tilePx, 1); }
          if (adjGrassL) { ctx.fillStyle = '#4a403c'; ctx.fillRect(dx, dy, 1, tilePx); ctx.fillStyle = '#e6dec9'; ctx.fillRect(dx + 1, dy, 1, tilePx); }
          if (adjGrassR) { ctx.fillStyle = '#4a403c'; ctx.fillRect(dx + tilePx - 1, dy, 1, tilePx); }
          continue;
        }

        // Everything else starts as sunlit Mediterranean grass
        drawPatternTile('tile_grass', tx, ty);
      }
    }

    // Pass 2: Paint Lisbon Medieval City Wall (y=17..26) & Palace Flanking Battlements (y=0..9)
    const wallImg = this.lisbonImgs['tile_wall'];
    const drawCityWallBand = (x0: number, x1: number, yTop: number, yBot: number) => {
      const px = x0 * tilePx;
      const py = yTop * tilePx;
      const pw = (x1 - x0) * tilePx;
      const ph = (yBot - yTop) * tilePx;
      // Drop shadow onto grass below wall
      ctx.fillStyle = 'rgba(28, 22, 28, 0.34)';
      ctx.fillRect(px, py + ph, pw, 9);
      // Wall body using NB3 limestone + azulejo band
      if (wallImg) {
        for (let wy = py; wy < py + ph; wy += 64) {
          const hh = Math.min(64, py + ph - wy);
          for (let wx = px; wx < px + pw; wx += 64) {
            const ww = Math.min(64, px + pw - wx);
            ctx.drawImage(wallImg, 0, 0, ww, hh, wx, wy, ww, hh);
          }
        }
      } else {
        ctx.fillStyle = '#ddd4c0';
        ctx.fillRect(px, py, pw, ph);
      }
      // Upper parapet walkway & crenellations
      ctx.fillStyle = '#b4b8be';
      ctx.fillRect(px, py, pw, 16);
      ctx.fillStyle = '#241d22';
      ctx.fillRect(px, py, pw, 2);
      ctx.fillRect(px, py + ph - 2, pw, 2);
      for (let cx = px + 4; cx < px + pw - 8; cx += 24) {
        ctx.fillStyle = '#e6decb';
        ctx.fillRect(cx, py - 5, 14, 10);
        ctx.strokeStyle = '#241d22';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + 0.5, py - 4.5, 13, 9);
      }
    };
    drawCityWallBand(0, 46.5, 17, 25.5);
    drawCityWallBand(51.5, 96, 17, 25.5);
    drawCityWallBand(0, 41.2, 0.5, 9.5);
    drawCityWallBand(56.2, 96, 0.5, 9.5);

    // Subtle warm drop shadow strip immediately beneath building doors (no pale box over cool-gray quay!)
    const aprons: Array<[number, number, number, number]> = [
      [52.8, 68.1, 4.6, 0.35],
      [27.8, 60.5, 17.6, 0.35],
      [77.4, 65.3, 5.2, 0.35],
      [51.8, 35.3, 5.6, 0.35],
      [29.8, 47.3, 13.4, 0.35],
      [59.8, 50.3, 20.4, 0.35],
    ];
    for (const [ax, ay, aw, ah] of aprons) {
      ctx.fillStyle = 'rgba(28, 22, 28, 0.22)';
      ctx.fillRect(Math.round(ax * tilePx), Math.round(ay * tilePx), Math.round(aw * tilePx), Math.round(ah * tilePx));
    }

    // Collect lush cypress tree promenade spots directly from real PORTMAP[0] tid===114 (spaced >=2.4 tiles apart)
    this.lisbonTrees = [];
    for (let ty = 12; ty < 70; ty++) {
      let lastTx = -99;
      for (let tx = 2; tx < PORT_MAP_SIZE - 2; tx++) {
        if (getTile(tx, ty) === 114 && tx - lastTx >= 3) {
          // Keep clear of main building fronts and quay walkway center
          const nearDoor =
            (tx >= 51 && tx <= 58 && ty >= 62 && ty <= 69) ||
            (tx >= 27 && tx <= 46 && ty >= 51 && ty <= 61) ||
            (tx >= 76 && tx <= 84 && ty >= 58 && ty <= 66);
          if (!nearDoor) {
            this.lisbonTrees.push({ x: tx + 0.5, y: ty + 0.5 });
            lastTx = tx;
          }
        }
      }
    }
    // Add curated cypress accents framing the Harbor promenade & Royal Avenue
    const extraTrees: Array<[number, number]> = [
      [48.5, 65.2], [60.8, 65.2], [25.5, 64.5], [46.0, 31.0], [52.0, 31.0], [45.0, 14.5], [53.0, 14.5],
    ];
    for (const [ex, ey] of extraTrees) {
      if (!this.lisbonTrees.some((tr) => Math.hypot(tr.x - ex, tr.y - ey) < 2.2)) {
        this.lisbonTrees.push({ x: ex, y: ey });
      }
    }

    this.lisbonGroundCanvas = c;
  }

  private drawLisbonBuilding(
    ctx: CanvasRenderingContext2D,
    cfg: {
      id: string;
      x0: number; y0: number; x1: number; y1: number;
      roofPct: number;
      doors: number[]; // tile X centers for arched oak doors
      emblem: 'anchor' | 'scales' | 'shield' | 'compass' | 'cross' | 'goblet' | 'bed' | 'coin' | 'potion' | 'globe' | 'crown';
      awning?: string;
      towers?: boolean;
      crane?: boolean;
      royal?: boolean;
      secretGlow?: boolean;
      banner?: string;
    },
    originX: number,
    originY: number,
    tilePx: number,
    mood: number,
    t: number,
  ): void {
    const px = Math.round((cfg.x0 - originX) * tilePx);
    const py = Math.round((cfg.y0 - originY) * tilePx);
    const pw = Math.round((cfg.x1 - cfg.x0) * tilePx);
    const ph = Math.round((cfg.y1 - cfg.y0) * tilePx);
    if (px + pw < -40 || px > LOGICAL_W + 40 || py + ph < -40 || py > LOGICAL_H + 40) return;

    const roofH = Math.round(ph * cfg.roofPct);
    const wallY = py + roofH;
    const wallH = ph - roofH;

    // Ground ambient occlusion contact shadow
    ctx.fillStyle = 'rgba(26, 20, 26, 0.34)';
    ctx.fillRect(px + 4, py + ph - 2, pw + 2, 10);

    // 1. Whitewashed Limestone + Cobalt Azulejo Front Facade (NB3 tile_wall pattern)
    const wallPat = this.lisbonPatterns['tile_wall'];
    ctx.save();
    ctx.translate(px, wallY);
    ctx.fillStyle = wallPat || '#e4dac5';
    ctx.fillRect(0, 0, pw, wallH);
    ctx.restore();

    // Subtle warm sunlit lower plinth & side shading
    ctx.fillStyle = 'rgba(36, 29, 34, 0.08)';
    ctx.fillRect(px + pw - 8, wallY, 8, wallH);
    ctx.fillStyle = '#8b9098';
    ctx.fillRect(px, py + ph - 7, pw, 7);
    ctx.fillStyle = '#241d22';
    ctx.fillRect(px, py + ph - 8, pw, 1);

    // Architectural corner limestone quoins
    ctx.fillStyle = '#d8ceba';
    for (let qy = wallY + 2; qy < py + ph - 9; qy += 10) {
      ctx.fillRect(px + 1, qy, 5, 6);
      ctx.fillRect(px + pw - 6, qy, 5, 6);
    }

    // 2. Pitched Terracotta Barrel-Tile Roof (NB3 tile_roof pattern)
    const roofPat = this.lisbonPatterns['tile_roof'];
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(px + 8, py);
    ctx.lineTo(px + pw - 8, py);
    ctx.lineTo(px + pw + 4, wallY + 4);
    ctx.lineTo(px - 4, wallY + 4);
    ctx.closePath();
    ctx.clip();
    ctx.translate(px, py);
    ctx.fillStyle = roofPat || '#b85438';
    ctx.fillRect(-6, 0, pw + 12, roofH + 6);
    // Sunlit ridge & shadowed eaves
    ctx.fillStyle = 'rgba(255, 224, 170, 0.18)';
    ctx.fillRect(-6, 0, pw + 12, 8);
    ctx.fillStyle = 'rgba(36, 22, 24, 0.34)';
    ctx.fillRect(-6, roofH - 4, pw + 12, 10);
    ctx.restore();

    // Crisp #241d22 roof outline + terracotta ridge beam + eaves shadow
    ctx.strokeStyle = '#241d22';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px + 8, py);
    ctx.lineTo(px + pw - 8, py);
    ctx.lineTo(px + pw + 4, wallY + 4);
    ctx.lineTo(px - 4, wallY + 4);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#d8825a';
    ctx.fillRect(px + 10, py + 1, Math.max(8, pw - 20), 3);
    ctx.fillStyle = 'rgba(28, 18, 22, 0.32)';
    ctx.fillRect(px, wallY + 4, pw, 5);

    // Wall outer border
    ctx.strokeStyle = '#241d22';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, wallY + 3.5, pw - 1, wallH - 3.5);

    // Special architectural landmarks: Cathedral belltowers & Rose Window, Shipyard crane, Palace towers!
    if (cfg.towers) {
      for (const txOff of [px + 2, px + pw - 32]) {
        const th = roofH + 18;
        ctx.fillStyle = wallPat || '#e4dac5';
        ctx.fillRect(txOff, py - 18, 30, th + 24);
        ctx.strokeStyle = '#241d22';
        ctx.strokeRect(txOff + 0.5, py - 17.5, 29, th + 23);
        // Pointed terracotta cap
        ctx.fillStyle = '#a84a32';
        ctx.beginPath();
        ctx.moveTo(txOff - 2, py - 18);
        ctx.lineTo(txOff + 15, py - 38);
        ctx.lineTo(txOff + 32, py - 18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Bronze cross finial
        ctx.fillStyle = '#f2cf78';
        ctx.fillRect(txOff + 14, py - 48, 2, 11);
        ctx.fillRect(txOff + 10, py - 44, 10, 2);
        // Arched belfry window
        ctx.fillStyle = '#2e2428';
        ctx.fillRect(txOff + 9, py - 10, 12, 16);
        ctx.fillStyle = '#d8b468';
        ctx.fillRect(txOff + 12, py - 6, 6, 6);
      }
      // Luminous stained-glass Rose Window in center
      const rx = px + pw / 2;
      const ry = wallY + 26;
      ctx.fillStyle = '#241d22';
      ctx.beginPath();
      ctx.arc(rx, ry, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = mood > 0.25 ? '#ffca6b' : '#4a88c8';
      ctx.beginPath();
      ctx.arc(rx, ry, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e06048';
      ctx.beginPath();
      ctx.arc(rx, ry, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe688';
      ctx.fillRect(rx - 1, ry - 13, 2, 26);
      ctx.fillRect(rx - 13, ry - 1, 26, 2);
    }

    if (cfg.crane) {
      // Wooden shipyard crane boom projecting over right quay
      ctx.fillStyle = '#241d22';
      ctx.fillRect(px + pw - 6, py + 12, 42, 6);
      ctx.fillStyle = '#8b5a34';
      ctx.fillRect(px + pw - 5, py + 13, 40, 4);
      ctx.strokeStyle = '#3a2518';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px + pw + 30, py + 18);
      ctx.lineTo(px + pw + 30, py + 58);
      ctx.stroke();
      ctx.fillStyle = '#d8a656';
      ctx.fillRect(px + pw + 26, py + 54, 8, 6);
    }

    if (cfg.royal) {
      // Blue-and-gold Portuguese royal banners flanking triumphal arch
      for (const bx of [px + 18, px + pw - 34]) {
        ctx.fillStyle = '#241d22';
        ctx.fillRect(bx, wallY + 8, 16, 34);
        ctx.fillStyle = '#1f4f94';
        ctx.fillRect(bx + 1, wallY + 9, 14, 28);
        ctx.fillStyle = '#f2cf78';
        ctx.fillRect(bx + 6, wallY + 15, 4, 10);
        ctx.fillRect(bx + 3, wallY + 18, 10, 4);
      }
    }

    // 3. Arched Shuttered Windows (glow warm amber at dusk/night!)
    const winLit = mood > 0.25;
    const winGlow = cfg.secretGlow ? '#d88aff' : winLit ? '#ffcf6b' : '#3a5470';
    const cols = Math.max(2, Math.floor(pw / 44));
    for (let i = 0; i < cols; i++) {
      const wx = Math.round(px + 18 + (i * (pw - 36)) / Math.max(1, cols - 1) - 7);
      const wy = wallY + 16;
      if (cfg.towers && Math.abs(wx + 7 - (px + pw / 2)) < 26) continue;
      if (cfg.doors.some((dx) => Math.abs((dx - originX) * tilePx - (wx + 7)) < 16) && wallH < 56) continue;
      ctx.fillStyle = '#241d22';
      ctx.fillRect(wx - 2, wy - 2, 18, 22);
      ctx.fillStyle = '#5c3c28'; // wooden shutters
      ctx.fillRect(wx - 1, wy - 1, 16, 20);
      ctx.fillStyle = winGlow;
      ctx.fillRect(wx + 2, wy + 2, 10, 14);
      ctx.fillStyle = '#241d22';
      ctx.fillRect(wx + 6, wy + 2, 2, 14);
      ctx.fillRect(wx + 2, wy + 8, 10, 2);
      // Wrought iron balcony sill
      ctx.fillStyle = '#36323a';
      ctx.fillRect(wx - 3, wy + 18, 20, 3);
    }

    // Optional striped merchant canopy awning above ground doors
    if (cfg.awning) {
      const ay = py + ph - 36;
      const startX = px + 14;
      const endX = px + pw - 16;
      let sIdx = 0;
      for (let ax = startX; ax < endX; ax += 8) {
        ctx.fillStyle = sIdx % 2 === 0 ? cfg.awning : '#f4ecd8';
        ctx.fillRect(ax, ay, Math.min(8, endX - ax), 10);
        // Subtle scalloped bottom shadow
        ctx.fillStyle = sIdx % 2 === 0 ? 'rgba(36,20,24,0.28)' : 'rgba(180,165,140,0.32)';
        ctx.fillRect(ax, ay + 8, Math.min(8, endX - ax), 3);
        sIdx++;
      }
      ctx.strokeStyle = '#241d22';
      ctx.lineWidth = 1;
      ctx.strokeRect(startX + 0.5, ay + 0.5, endX - startX - 1, 10);
    }

    // 4. Recessed Arched Oak Double Doors aligned straight above ZA_DAT.DAT walkable doorways!
    cfg.doors.forEach((doorTileX, dIdx) => {
      const dx = Math.round((doorTileX - originX + 0.5) * tilePx);
      const dy = py + ph - 26;
      // Stone arch frame
      ctx.fillStyle = '#241d22';
      ctx.fillRect(dx - 13, dy - 4, 26, 30);
      ctx.fillStyle = '#cec5b2';
      ctx.fillRect(dx - 12, dy - 3, 24, 28);
      // Dark oak double doorway
      ctx.fillStyle = '#4e2e1d';
      ctx.fillRect(dx - 9, dy, 18, 25);
      ctx.fillStyle = '#6c422a';
      ctx.fillRect(dx - 8, dy + 1, 7, 23);
      ctx.fillRect(dx + 1, dy + 1, 7, 23);
      ctx.fillStyle = '#241d22';
      ctx.fillRect(dx - 1, dy, 2, 25);
      ctx.fillStyle = '#f2cf78'; // brass door rings
      ctx.fillRect(dx - 3, dy + 12, 2, 2);
      ctx.fillRect(dx + 2, dy + 12, 2, 2);
      // Stone welcome step
      ctx.fillStyle = '#9ea4ac';
      ctx.fillRect(dx - 14, py + ph - 2, 28, 5);
      ctx.fillStyle = '#241d22';
      ctx.fillRect(dx - 14, py + ph + 3, 28, 1);

      // Hanging brass guild plaque next to doorway
      const emType = cfg.id === 'market_manor' && dIdx === 0 ? 'shield' : cfg.emblem;
      this.drawFacilityEmblem(ctx, dx + 18, dy + 4, emType, t, Boolean(cfg.secretGlow));
    });

    // Small quay barrels / rope beside Harbor & Tavern
    if (cfg.id === 'harbor' || cfg.id === 'tavern') {
      this.drawBarrels(ctx, px + 8, py + ph - 12);
    }
  }

  private drawFacilityEmblem(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    kind: string,
    t: number,
    secretGlow: boolean,
  ): void {
    const bob = Math.round(Math.sin(t * 2.4 + x * 0.1) * 0.6);
    ctx.fillStyle = '#241d22';
    ctx.fillRect(x - 7, y - 7 + bob, 14, 14);
    ctx.fillStyle = secretGlow ? '#70309e' : '#323e54';
    ctx.fillRect(x - 6, y - 6 + bob, 12, 12);
    ctx.strokeStyle = secretGlow ? '#e08eff' : '#f2cf78';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 5.5, y - 5.5 + bob, 11, 11);
    ctx.fillStyle = secretGlow ? '#f4c8ff' : '#ffe484';
    if (kind === 'anchor') {
      ctx.fillRect(x - 1, y - 4 + bob, 2, 7);
      ctx.fillRect(x - 2, y - 5 + bob, 4, 1);
      ctx.fillRect(x - 3, y - 2 + bob, 6, 1);
      ctx.fillRect(x - 4, y + 1 + bob, 2, 2);
      ctx.fillRect(x + 2, y + 1 + bob, 2, 2);
      ctx.fillRect(x - 3, y + 3 + bob, 6, 1);
    } else if (kind === 'scales') {
      ctx.fillRect(x - 1, y - 3 + bob, 2, 7);
      ctx.fillRect(x - 4, y - 2 + bob, 8, 1);
      ctx.fillRect(x - 4, y + 1 + bob, 2, 2);
      ctx.fillRect(x + 2, y + 1 + bob, 2, 2);
    } else if (kind === 'cross') {
      ctx.fillRect(x - 1, y - 4 + bob, 2, 8);
      ctx.fillRect(x - 3, y - 1 + bob, 6, 2);
    } else if (kind === 'goblet') {
      ctx.fillRect(x - 3, y - 3 + bob, 6, 3);
      ctx.fillRect(x - 1, y + bob, 2, 3);
      ctx.fillRect(x - 2, y + 3 + bob, 4, 1);
    } else if (kind === 'compass') {
      ctx.fillRect(x - 1, y - 4 + bob, 2, 4);
      ctx.fillRect(x - 3, y + bob, 2, 4);
      ctx.fillRect(x + 1, y + bob, 2, 4);
    } else {
      ctx.fillRect(x - 2, y - 2 + bob, 4, 4);
    }
  }

  private drawBarrels(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    for (const [ox, oy] of [[0, 0], [10, 2]]) {
      ctx.fillStyle = '#241d22';
      ctx.fillRect(x + ox, y + oy, 9, 11);
      ctx.fillStyle = '#8b5630';
      ctx.fillRect(x + ox + 1, y + oy + 1, 7, 9);
      ctx.fillStyle = '#3c363e';
      ctx.fillRect(x + ox + 1, y + oy + 3, 7, 1);
      ctx.fillRect(x + ox + 1, y + oy + 7, 7, 1);
    }
  }

  private drawCargoCluster(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    // Ground shadow
    ctx.fillStyle = 'rgba(26, 20, 26, 0.34)';
    ctx.fillRect(x - 16, y + 5, 34, 6);
    // Wooden crate
    ctx.fillStyle = '#241d22';
    ctx.fillRect(x - 14, y - 8, 16, 15);
    ctx.fillStyle = '#9c6e3c';
    ctx.fillRect(x - 13, y - 7, 14, 13);
    ctx.fillStyle = '#6c4824';
    ctx.fillRect(x - 13, y - 1, 14, 1);
    ctx.fillRect(x - 7, y - 7, 1, 13);
    // Small crate stacked
    ctx.fillStyle = '#241d22';
    ctx.fillRect(x - 11, y - 16, 11, 9);
    ctx.fillStyle = '#b6844c';
    ctx.fillRect(x - 10, y - 15, 9, 7);
    // Wine barrels beside crate
    this.drawBarrels(ctx, x + 3, y - 4);
  }

  private drawStreetLamp(ctx: CanvasRenderingContext2D, x: number, y: number, lit: boolean): void {
    ctx.fillStyle = 'rgba(26, 20, 26, 0.35)';
    ctx.fillRect(x - 5, y + 2, 10, 4);
    ctx.fillStyle = '#241d22';
    ctx.fillRect(x - 2, y - 28, 4, 32);
    ctx.fillStyle = '#48454e';
    ctx.fillRect(x - 1, y - 27, 2, 30);
    // Base pedestal
    ctx.fillStyle = '#241d22';
    ctx.fillRect(x - 4, y - 2, 8, 5);
    // Lantern glass head
    ctx.fillStyle = '#241d22';
    ctx.fillRect(x - 4, y - 34, 8, 8);
    ctx.fillStyle = lit ? '#ffdc78' : '#96bcc8';
    ctx.fillRect(x - 3, y - 33, 6, 6);
    if (lit) {
      ctx.fillStyle = '#fff8cf';
      ctx.fillRect(x - 1, y - 31, 2, 2);
    }
    ctx.fillStyle = '#241d22';
    ctx.fillRect(x - 5, y - 36, 10, 2);
  }

  private drawHeroWalker(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    facing: 'n' | 's' | 'e' | 'w',
    moving: boolean,
    t: number,
  ): void {
    const stride = moving ? Math.round(Math.sin(t * 14) * 2) : 0;
    const flip = facing === 'w' ? -1 : 1;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    // Soft oval contact shadow
    ctx.fillStyle = 'rgba(26, 20, 26, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 8, 9, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.scale(flip, 1);

    // Flowing navy cape
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-8, -8, 6, 14);
    ctx.fillStyle = '#1f4478';
    ctx.fillRect(-7, -7, 4, 12);

    // Striding leather boots
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-5, 2 + stride, 5, 7);
    ctx.fillRect(1, 2 - stride, 5, 7);
    ctx.fillStyle = '#5c3824';
    ctx.fillRect(-4, 3 + stride, 3, 5);
    ctx.fillRect(2, 3 - stride, 3, 5);

    // Royal blue velvet captain doublet + gold trim
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-7, -9, 14, 13);
    ctx.fillStyle = '#2a64ad';
    ctx.fillRect(-6, -8, 12, 11);
    ctx.fillStyle = '#f2cf78'; // gold buttons & belt
    ctx.fillRect(-6, -1, 12, 2);
    ctx.fillRect(-1, -8, 2, 7);
    // White ruffled cravat collar
    if (facing !== 'n') {
      ctx.fillStyle = '#f6efe0';
      ctx.fillRect(-2, -9, 4, 3);
    }

    // Head & blond shoulder-length hair
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-6, -19, 12, 11);
    ctx.fillStyle = '#d4a652'; // blond hair
    ctx.fillRect(-5, -18, 10, 9);
    if (facing !== 'n') {
      ctx.fillStyle = '#f0be96'; // face
      const fx = facing === 'e' || facing === 'w' ? -2 : -4;
      ctx.fillRect(fx, -16, 8, 6);
      ctx.fillStyle = '#241d22';
      ctx.fillRect(fx + 2, -14, 1, 2);
      ctx.fillRect(fx + 5, -14, 1, 2);
    }

    // Feathered dark-blue renaissance hat
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-8, -22, 16, 5);
    ctx.fillStyle = '#243a62';
    ctx.fillRect(-7, -21, 14, 3);
    ctx.fillStyle = '#f4f0e4'; // crisp white plume
    ctx.fillRect(-7, -25, 6, 3);
    ctx.fillRect(-9, -23, 3, 2);

    ctx.restore();
  }

  private drawNpcWalker(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    coat: string,
    hat: string,
    flip: 1 | -1,
    bob: number,
  ): void {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y - bob));
    ctx.fillStyle = 'rgba(26, 20, 26, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 7 + bob, 7, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.scale(flip, 1);
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-5, -14, 10, 21);
    ctx.fillStyle = '#4e3528';
    ctx.fillRect(-4, 3, 3, 3);
    ctx.fillRect(1, 3, 3, 3);
    ctx.fillStyle = coat;
    ctx.fillRect(-4, -6, 8, 9);
    ctx.fillStyle = '#e8b68c';
    ctx.fillRect(-3, -12, 6, 6);
    ctx.fillStyle = hat;
    ctx.fillRect(-5, -15, 10, 4);
    ctx.restore();
  }

  private renderLisbonRemaster(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    map: Uint8Array,
    t: number,
    dt: number,
    mood: number,
  ): void {
    if (!this.lisbonGroundCanvas) {
      this.buildLisbonGroundCanvas(map);
    }
    const ground = this.lisbonGroundCanvas!;
    const tilePx = 20;
    const viewW = LOGICAL_W / tilePx; // 32 tiles
    const viewH = LOGICAL_H / tilePx; // 18 tiles

    const targetCamX = Math.max(viewW / 2, Math.min(PORT_MAP_SIZE - viewW / 2, state.walkerX));
    const targetCamY = Math.max(viewH / 2, Math.min(PORT_MAP_SIZE - viewH / 2, state.walkerY));
    if (!this.lisbonTownCamInit) {
      this.townCamTileX = targetCamX;
      this.townCamTileY = targetCamY;
      this.lisbonTownCamInit = true;
    } else {
      const lerp = Math.min(1, dt * 10);
      this.townCamTileX += (targetCamX - this.townCamTileX) * lerp;
      this.townCamTileY += (targetCamY - this.townCamTileY) * lerp;
    }

    const originX = this.townCamTileX - viewW / 2;
    const originY = this.townCamTileY - viewH / 2;

    // 1. Blit pre-baked 1920x1920 NB3-textured Lisbon ground canvas
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      ground,
      Math.round(originX * tilePx),
      Math.round(originY * tilePx),
      LOGICAL_W,
      LOGICAL_H,
      0,
      0,
      LOGICAL_W,
      LOGICAL_H,
    );

    // 2. 7 FPS stepped Tagus River wave shimmer
    const t7 = Math.floor(t * 7) / 7;
    ctx.fillStyle = 'rgba(208, 240, 255, 0.28)';
    for (let i = 0; i < 36; i++) {
      const wx = ((i * 3.1 + t7 * 0.45) % 92) + 2;
      const wy = 73.6 + (i % 6) * 1.1;
      const sx = Math.round((wx - originX) * tilePx);
      const sy = Math.round((wy - originY) * tilePx);
      if (sx < -20 || sx > LOGICAL_W + 20 || sy < -8 || sy > LOGICAL_H + 8) continue;
      ctx.fillRect(sx, sy, 10 + (i % 4) * 3, 1);
    }

    // 3. Stone mooring bollards along seawall lip (y=71.3)
    for (let bx = 18; bx <= 90; bx += 6) {
      const sx = Math.round((bx - originX) * tilePx);
      const sy = Math.round((71.3 - originY) * tilePx);
      if (sx < -16 || sx > LOGICAL_W + 16 || sy < -16 || sy > LOGICAL_H + 16) continue;
      ctx.fillStyle = '#241d22';
      ctx.fillRect(sx - 3, sy - 5, 7, 8);
      ctx.fillStyle = '#9aa0a8';
      ctx.fillRect(sx - 2, sy - 4, 5, 6);
      ctx.fillStyle = '#c8ced6';
      ctx.fillRect(sx - 2, sy - 5, 5, 2);
    }

    // 4. Y-sorted Buildings, Trees, Cargo, Lamps, NPCs & Hero Captain João
    const isLit = mood > 0.25;
    const isSecret = state.hour === 2;
    type DrawItem = { sortY: number; fn: () => void };
    const queue: DrawItem[] = [];

    const buildings = [
      { id: 'harbor', x0: 52.6, y0: 62.6, x1: 57.6, y1: 68.2, roofPct: 0.36, doors: [54.6], emblem: 'anchor' as const },
      { id: 'market_manor', x0: 27.6, y0: 51.8, x1: 45.6, y1: 60.6, roofPct: 0.34, doors: [31.2, 41.2], emblem: 'scales' as const, awning: '#a63c32' },
      { id: 'shipyard', x0: 77.2, y0: 58.6, x1: 82.8, y1: 65.4, roofPct: 0.34, doors: [79.5], emblem: 'compass' as const, crane: true },
      { id: 'church', x0: 8.8, y0: 52.6, x1: 17.6, y1: 63.4, roofPct: 0.30, doors: [12.5], emblem: 'cross' as const, towers: true },
      { id: 'tavern', x0: 51.6, y0: 27.8, x1: 57.6, y1: 35.4, roofPct: 0.36, doors: [54.2], emblem: 'goblet' as const, awning: '#2f65a4' },
      { id: 'inn', x0: 29.8, y0: 39.8, x1: 43.2, y1: 47.4, roofPct: 0.34, doors: [36.2], emblem: 'bed' as const, awning: '#3e784e' },
      { id: 'bank', x0: 29.8, y0: 28.8, x1: 42.2, y1: 36.4, roofPct: 0.32, doors: [38.2], emblem: 'coin' as const },
      { id: 'itemshop', x0: 5.8, y0: 40.8, x1: 18.2, y1: 48.4, roofPct: 0.36, doors: [14.2], emblem: 'potion' as const, awning: '#74368a', secretGlow: isSecret },
      { id: 'guild', x0: 59.8, y0: 36.8, x1: 80.2, y1: 50.4, roofPct: 0.30, doors: [69.2], emblem: 'globe' as const },
      { id: 'palace', x0: 41.2, y0: 0.6, x1: 56.2, y1: 9.8, roofPct: 0.28, doors: [48.2], emblem: 'crown' as const, royal: true },
    ];
    for (const b of buildings) {
      queue.push({
        sortY: b.y1,
        fn: () => this.drawLisbonBuilding(ctx, b, originX, originY, tilePx, mood, t),
      });
    }

    // Lush Mediterranean cypress & citrus trees (NB3 prop_tree.png)
    const treeImg = this.lisbonImgs['prop_tree'];
    for (const tr of this.lisbonTrees) {
      const sx = Math.round((tr.x - originX) * tilePx);
      const sy = Math.round((tr.y - originY) * tilePx);
      if (sx < -32 || sx > LOGICAL_W + 32 || sy < -64 || sy > LOGICAL_H + 32) continue;
      queue.push({
        sortY: tr.y,
        fn: () => {
          ctx.fillStyle = 'rgba(24, 20, 22, 0.30)';
          ctx.beginPath();
          ctx.ellipse(sx, sy + 2, 11, 4, 0, 0, Math.PI * 2);
          ctx.fill();
          if (treeImg) {
            ctx.drawImage(treeImg, sx - 16, sy - 42, 32, 44);
          }
        },
      });
    }

    // Quay cargo clusters
    const cargos: Array<[number, number]> = [[49.2, 69.8], [60.6, 69.6], [71.5, 69.5], [84.0, 67.2], [44.2, 62.6]];
    for (const [cx, cy] of cargos) {
      const sx = Math.round((cx - originX) * tilePx);
      const sy = Math.round((cy - originY) * tilePx);
      if (sx < -30 || sx > LOGICAL_W + 30 || sy < -30 || sy > LOGICAL_H + 30) continue;
      queue.push({ sortY: cy, fn: () => this.drawCargoCluster(ctx, sx, sy) });
    }

    // Ornate street lamp posts (emit warm golden pools at Dusk/Night!)
    const lamps: Array<[number, number]> = [
      [44.5, 67.2], [51.2, 67.2], [59.0, 67.2], [66.5, 67.2], [75.0, 67.2],
      [34.5, 61.5], [44.5, 61.5], [47.2, 48.0], [51.5, 48.0], [47.2, 36.8], [51.5, 36.8],
    ];
    for (const [lx, ly] of lamps) {
      const sx = Math.round((lx - originX) * tilePx);
      const sy = Math.round((ly - originY) * tilePx);
      if (sx < -30 || sx > LOGICAL_W + 30 || sy < -50 || sy > LOGICAL_H + 30) continue;
      queue.push({ sortY: ly, fn: () => this.drawStreetLamp(ctx, sx, sy, isLit) });
    }

    // 3 living patrolling Lisbon NPCs
    const patrol1 = 50 + Math.sin(t * 0.45) * 6.5;
    const f1: 1 | -1 = Math.cos(t * 0.45) >= 0 ? 1 : -1;
    queue.push({
      sortY: 70.1,
      fn: () => this.drawNpcWalker(ctx, (patrol1 - originX) * tilePx, (70.1 - originY) * tilePx, '#2b6b9e', '#c93c34', f1, Math.abs(Math.sin(t * 7)) * 1.2),
    });
    const patrol2 = 38 + Math.sin(t * 0.35 + 1.2) * 3.8;
    const f2: 1 | -1 = Math.cos(t * 0.35 + 1.2) >= 0 ? 1 : -1;
    queue.push({
      sortY: 62.4,
      fn: () => this.drawNpcWalker(ctx, (patrol2 - originX) * tilePx, (62.4 - originY) * tilePx, '#c4623e', '#f2e4c4', f2, Math.abs(Math.sin(t * 6)) * 1.0),
    });
    const patrol3 = 69 + Math.sin(t * 0.5 + 2.4) * 3.6;
    const f3: 1 | -1 = Math.cos(t * 0.5 + 2.4) >= 0 ? 1 : -1;
    queue.push({
      sortY: 68.6,
      fn: () => this.drawNpcWalker(ctx, (patrol3 - originX) * tilePx, (68.6 - originY) * tilePx, '#466248', '#8a5a34', f3, Math.abs(Math.sin(t * 6.5)) * 1.1),
    });

    // Protagonist Captain João Franco!
    const pt = this.portTown;
    const moving = Boolean(pt && pt.hasActivePath());
    const px = Math.round((state.walkerX - originX + 0.5) * tilePx);
    const py = Math.round((state.walkerY - originY + 0.5) * tilePx);
    queue.push({
      sortY: state.walkerY + 0.5,
      fn: () => this.drawHeroWalker(ctx, px, py, state.walkerFacing, moving, t),
    });

    // Sort back-to-front by Y baseline and draw
    queue.sort((a, b) => a.sortY - b.sortY);
    for (const item of queue) item.fn();

    // 5. Moored NB3 Sailing Ships bobbing in Tagus River right beneath Lisbon quay!
    const ships: Array<{ x: number; y: number; key: string; w: number; bollardX: number }> = [
      { x: 42.5, y: 74.8, key: 'ship_player_e', w: 88, bollardX: 46 },
      { x: 63.2, y: 75.0, key: 'ship_player_se', w: 82, bollardX: 60 },
      { x: 24.0, y: 75.6, key: 'ship_player_ne', w: 74, bollardX: 28 },
    ];
    for (const sh of ships) {
      const spr = this.sprites[sh.key];
      if (!spr) continue;
      const sx = Math.round((sh.x - originX) * tilePx);
      const sy = Math.round((sh.y - originY) * tilePx + Math.sin(t * 2.2 + sh.x) * 2);
      if (sx < -100 || sx > LOGICAL_W + 100 || sy < -80 || sy > LOGICAL_H + 80) continue;
      const h = Math.round(sh.w * (64 / 72));
      // Mooring rope tied up to stone bollard on seawall
      const bx = Math.round((sh.bollardX - originX) * tilePx);
      const by = Math.round((71.3 - originY) * tilePx);
      ctx.strokeStyle = 'rgba(218, 198, 152, 0.72)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(sx - 12, sy - 6);
      ctx.stroke();
      // Subtle water contact reflection shadow
      ctx.fillStyle = 'rgba(18, 36, 62, 0.42)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 12, sh.w * 0.42, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.drawImage(spr, sx - sh.w / 2, sy - h + 18, sh.w, h);
    }

    // 6. Crisp glowing doorway indicators & nameplates
    const doors = pt ? pt.getDoors(state.currentPortId) : [];
    const pulse = Math.sin(t * 4.5) * 2;
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    for (const d of doors) {
      const sx = Math.round((d.x - originX + 0.5) * tilePx);
      const sy = Math.round((d.y - originY + 0.5) * tilePx);
      if (sx < -36 || sy < -36 || sx > LOGICAL_W + 36 || sy > LOGICAL_H + 36) continue;
      const isNear = state.nearbyFacility === d.facilityId;
      const fac = FACILITIES.find((f) => f.id === d.facilityId)!;
      const showLabel = isNear || Math.hypot(d.x - state.walkerX, d.y - state.walkerY) < 8.5;
      if (isNear || (d.facilityId === 'itemshop' && isSecret)) {
        ctx.fillStyle = '#241d22';
        ctx.fillRect(sx - 4, sy - 28 + pulse, 8, 8);
        ctx.fillStyle = d.facilityId === 'itemshop' && isSecret ? '#e08eff' : '#ffdf6b';
        ctx.fillRect(sx - 3, sy - 27 + pulse, 6, 6);
      }
      if (showLabel) {
        const lw = fac.name.length * 10 + 10;
        const labelY = sy - (isNear ? 58 : 48) + (isNear ? pulse : 0);
        ctx.fillStyle = isNear ? 'rgba(36, 29, 34, 0.94)' : 'rgba(36, 29, 34, 0.80)';
        ctx.fillRect(sx - lw / 2, labelY, lw, 13);
        ctx.strokeStyle = isNear ? '#ffdf6b' : '#b89452';
        ctx.lineWidth = 1;
        ctx.strokeRect(sx - lw / 2 + 0.5, labelY + 0.5, lw - 1, 12);
        ctx.fillStyle = isNear ? '#ffe896' : '#f2e8cf';
        ctx.fillText(fac.name, sx, labelY + 10);
      }
    }

    // 7. 24-Hour Atmospheric Dusk/Night/02:00 Lighting + Warm Radial Lantern Pools!
    if (mood > 0.02) {
      const tintColor = isSecret
        ? `rgba(38, 20, 64, ${mood * 0.62})`
        : mood < 0.6
          ? `rgba(116, 56, 28, ${mood * 0.36})`
          : `rgba(16, 24, 58, ${mood * 0.60})`;
      ctx.fillStyle = tintColor;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

      // Warm amber pools around every visible street lamp
      for (const [lx, ly] of lamps) {
        const sx = (lx - originX) * tilePx;
        const sy = (ly - originY) * tilePx - 28;
        if (sx < -80 || sx > LOGICAL_W + 80 || sy < -80 || sy > LOGICAL_H + 80) continue;
        const g = ctx.createRadialGradient(sx, sy, 4, sx, sy, 68);
        g.addColorStop(0, 'rgba(255, 214, 118, 0.42)');
        g.addColorStop(1, 'rgba(255, 214, 118, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(sx - 68, sy - 68, 136, 136);
      }

      // Personal warm lantern glow around Captain João
      const hg = ctx.createRadialGradient(px, py - 8, 8, px, py - 8, 76);
      hg.addColorStop(0, 'rgba(255, 224, 144, 0.30)');
      hg.addColorStop(1, 'rgba(255, 224, 144, 0)');
      ctx.fillStyle = hg;
      ctx.fillRect(px - 76, py - 84, 152, 152);
    }
  }

  private renderPortTown96(ctx: CanvasRenderingContext2D, state: GameState, t: number, dt: number, mood: number): void {
    const pt = this.portTown;
    if (!pt || !pt.isLoaded()) return;
    const port = getPort(state.currentPortId);
    const map = pt.getActiveMapSlice(state.currentPortId);
    if (!map) return;

    // v4.5 Lisbon Full NB3-Textured Remaster!
    if (port.portIndex === 0 && this.lisbonImgs['tile_cobble']) {
      this.renderLisbonRemaster(ctx, state, map, t, dt, mood);
      return;
    }

    const chip = pt.getChipImage(port.culture);
    if (!chip) return;

    const viewW = LOGICAL_W / 16; // 40 tiles
    const viewH = LOGICAL_H / 16; // 22.5 tiles
    const targetCamX = Math.max(viewW / 2, Math.min(PORT_MAP_SIZE - viewW / 2, state.walkerX));
    const targetCamY = Math.max(viewH / 2, Math.min(PORT_MAP_SIZE - viewH / 2, state.walkerY));
    const lerp = Math.min(1, dt * 10);
    this.townCamTileX += (targetCamX - this.townCamTileX) * lerp;
    this.townCamTileY += (targetCamY - this.townCamTileY) * lerp;

    const originX = this.townCamTileX - viewW / 2;
    const originY = this.townCamTileY - viewH / 2;
    const tx0 = Math.max(0, Math.floor(originX));
    const ty0 = Math.max(0, Math.floor(originY));
    const tx1 = Math.min(PORT_MAP_SIZE - 1, Math.ceil(originX + viewW));
    const ty1 = Math.min(PORT_MAP_SIZE - 1, Math.ceil(originY + viewH));

    // Base fill matches Mediterranean water / dark ink
    ctx.fillStyle = '#224e8e';
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Draw visible tiles from real PORTMAP.LZW + PORTCHIP.LZW region atlas
    const waterFrame = Math.floor(t * 7) % 2;
    for (let ty = ty0; ty <= ty1; ty++) {
      const dy = Math.round((ty - originY) * 16);
      for (let tx = tx0; tx <= tx1; tx++) {
        const dx = Math.round((tx - originX) * 16);
        const tid = map[ty * PORT_MAP_SIZE + tx];
        const sx = (tid % 16) * 16;
        const sy = Math.floor(tid / 16) * 16;
        ctx.drawImage(chip, sx, sy, 16, 16, dx, dy, 16, 16);
        // Subtle 7 FPS stepped water shimmer on harbor sea tiles (tile 63)
        if (tid === 63 && ((tx + ty + waterFrame) % 4 === 0)) {
          ctx.fillStyle = 'rgba(182, 224, 246, 0.22)';
          ctx.fillRect(dx + 3 + (waterFrame * 2), dy + 7, 6, 1);
        }
      }
    }

    // Draw crisp doorway indicators & labels for all 10 orthodox facilities
    const doors = pt.getDoors(state.currentPortId);
    const pulse = Math.sin(t * 4.5) * 2;
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    for (const d of doors) {
      const sx = Math.round((d.x - originX + 0.5) * 16);
      const sy = Math.round((d.y - originY + 0.5) * 16);
      if (sx < -32 || sy < -32 || sx > LOGICAL_W + 32 || sy > LOGICAL_H + 32) continue;
      const isNear = state.nearbyFacility === d.facilityId;
      const fac = FACILITIES.find((f) => f.id === d.facilityId)!;
      // Glowing marker diamond
      ctx.fillStyle = '#241d22';
      ctx.fillRect(sx - 4, sy - 14 + (isNear ? pulse : 0), 8, 8);
      ctx.fillStyle = isNear ? '#ffdf6b' : d.facilityId === 'itemshop' && state.hour === 2 ? '#e08eff' : '#d8b468';
      ctx.fillRect(sx - 3, sy - 13 + (isNear ? pulse : 0), 6, 6);
      if (isNear || Math.hypot(d.x - state.walkerX, d.y - state.walkerY) < 7.5) {
        const lw = fac.name.length * 10 + 8;
        ctx.fillStyle = isNear ? 'rgba(36, 29, 34, 0.92)' : 'rgba(36, 29, 34, 0.72)';
        ctx.fillRect(sx - lw / 2, sy - 29 + (isNear ? pulse : 0), lw, 13);
        ctx.strokeStyle = isNear ? '#ffdf6b' : '#b89452';
        ctx.lineWidth = 1;
        ctx.strokeRect(sx - lw / 2 + 0.5, sy - 28.5 + (isNear ? pulse : 0), lw - 1, 12);
        ctx.fillStyle = isNear ? '#ffe896' : '#f2e8cf';
        ctx.fillText(fac.name, sx, sy - 19 + (isNear ? pulse : 0));
      }
    }

    // Draw pixel protagonist sprite (14x20 with #241d22 1px outline)
    const px = Math.round((state.walkerX - originX + 0.5) * 16);
    const py = Math.round((state.walkerY - originY + 0.5) * 16);
    const bob = Math.abs(Math.sin(t * 9)) * (pt.hasActivePath() ? 1.5 : 0.4);
    this.drawWalkerSprite(ctx, px, py - bob, state.walkerFacing);

    // Dusk / Night / 2AM atmospheric overlay with lantern halo around player
    if (mood > 0.02) {
      const tintColor = state.hour === 2
        ? `rgba(40, 22, 68, ${mood * 0.58})`
        : mood < 0.6
          ? `rgba(110, 58, 32, ${mood * 0.36})`
          : `rgba(18, 26, 62, ${mood * 0.58})`;
      ctx.fillStyle = tintColor;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
      // Warm lantern glow around player
      const g = ctx.createRadialGradient(px, py - 4, 8, px, py - 4, 72);
      g.addColorStop(0, 'rgba(255, 220, 140, 0.28)');
      g.addColorStop(1, 'rgba(255, 220, 140, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(px - 72, py - 76, 144, 144);
    }
  }

  private drawWalkerSprite(ctx: CanvasRenderingContext2D, x: number, y: number, facing: 'n' | 's' | 'e' | 'w'): void {
    // Ground shadow
    ctx.fillStyle = 'rgba(36, 29, 34, 0.42)';
    ctx.fillRect(x - 5, y + 4, 10, 3);
    // Outline
    ctx.fillStyle = '#241d22';
    ctx.fillRect(x - 5, y - 13, 10, 18);
    // Cloak / coat (royal blue captain tunic)
    ctx.fillStyle = '#2f65a8';
    ctx.fillRect(x - 4, y - 6, 8, 8);
    // Belt / brass trim
    ctx.fillStyle = '#e5bd67';
    ctx.fillRect(x - 4, y - 2, 8, 1);
    // Boots
    ctx.fillStyle = '#5a3a28';
    ctx.fillRect(x - 3, y + 2, 2, 2);
    ctx.fillRect(x + 1, y + 2, 2, 2);
    // Head
    ctx.fillStyle = '#e8b48a';
    ctx.fillRect(x - 3, y - 11, 6, 5);
    // Hat / hair
    ctx.fillStyle = '#4e2f24';
    ctx.fillRect(x - 4, y - 13, 8, 3);
    if (facing !== 'n') {
      ctx.fillStyle = '#241d22';
      const ex = facing === 'e' ? 1 : facing === 'w' ? -2 : 0;
      ctx.fillRect(x - 1 + ex, y - 9, 1, 1);
      ctx.fillRect(x + 1 + ex, y - 9, 1, 1);
    }
  }

  screenToWorldCoords(state: GameState, px: number, py: number): { wx: number; wy: number } {
    const zoom = state.worldZoom || 5.5;
    const viewW = LOGICAL_W / zoom;
    const viewH = LOGICAL_H / zoom;
    const leftX = this.worldCamX - viewW / 2;
    const topY = Math.max(0, Math.min(WORLD_H - viewH, this.worldCamY - viewH / 2));
    return {
      wx: wrapWorldX(leftX + px / zoom),
      wy: Math.max(4, Math.min(WORLD_H - 13, topY + py / zoom)),
    };
  }

  findClickedPort(state: GameState, px: number, py: number): PortDef | null {
    const zoom = state.worldZoom || 5.5;
    const viewW = LOGICAL_W / zoom;
    const viewH = LOGICAL_H / zoom;
    const topY = Math.max(0, Math.min(WORLD_H - viewH, this.worldCamY - viewH / 2));
    const explored = new Set(state.exploredSectors);
    let best: PortDef | null = null;
    let bestD = 18;
    for (const p of PORTS) {
      const sid = Math.floor(p.wy / 12) * SECTOR_COLS + Math.floor(p.wx / 12);
      if (!explored.has(sid) && !state.visitedPorts.includes(p.id)) continue;
      const dx = shortestDeltaX(this.worldCamX, p.wx);
      const sx = LOGICAL_W / 2 + dx * zoom;
      const sy = (p.wy - topY) * zoom;
      if (sx < -20 || sx > LOGICAL_W + 20 || sy < -20 || sy > LOGICAL_H + 20) continue;
      const d = Math.hypot(px - sx, py - sy);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private renderWorldGlobe(ctx: CanvasRenderingContext2D, state: GameState, t: number, dt: number): void {
    const worldCanvas = this.getWorldBaseCanvas();
    if (!worldCanvas) return;
    if (!this.worldTilesReady && this.worldImgs['tile_ocean']) {
      this.buildWorldBaseCanvas();
    }

    const zoom = state.worldZoom || 5.5;
    const viewW = LOGICAL_W / zoom;
    const viewH = LOGICAL_H / zoom;

    // Smooth sub-pixel camera follow with slight forward look-ahead along heading!
    const lead = state.anchored ? 0 : Math.min(4.2, state.shipSpeedKnots * 0.28);
    const targetX = wrapWorldX(state.shipX + Math.sin(state.shipAngle) * lead);
    const targetY = Math.max(viewH / 2, Math.min(WORLD_H - viewH / 2, state.shipY - Math.cos(state.shipAngle) * lead));
    if (!this.worldCamInit) {
      this.worldCamX = targetX;
      this.worldCamY = targetY;
      this.worldCamInit = true;
    } else {
      const follow = Math.min(1, dt * 6.5);
      this.worldCamX = wrapWorldX(this.worldCamX + shortestDeltaX(this.worldCamX, targetX) * follow);
      this.worldCamY += (targetY - this.worldCamY) * follow;
    }
    const camYClamped = Math.max(viewH / 2, Math.min(WORLD_H - viewH / 2, this.worldCamY));
    const leftX = this.worldCamX - viewW / 2;
    const topY = camYClamped - viewH / 2;

    // 1. Blit 2x textured NB3 Pixel Barista globe with seamless E-W wraparound
    ctx.imageSmoothingEnabled = false;
    const scale = worldCanvas.width / WORLD_W; // 2
    const sx0 = wrapWorldX(leftX);
    const chunk1W = Math.min(viewW, WORLD_W - sx0);
    ctx.drawImage(
      worldCanvas,
      sx0 * scale, topY * scale, chunk1W * scale, viewH * scale,
      0, 0, chunk1W * zoom, viewH * zoom,
    );
    if (chunk1W < viewW) {
      const remW = viewW - chunk1W;
      ctx.drawImage(
        worldCanvas,
        0, topY * scale, remW * scale, viewH * scale,
        chunk1W * zoom, 0, remW * zoom, viewH * zoom,
      );
    }

    const toScreen = (wx: number, wy: number): { sx: number; sy: number } | null => {
      const dx = shortestDeltaX(this.worldCamX, wx);
      const sx = LOGICAL_W / 2 + dx * zoom;
      const sy = (wy - topY) * zoom;
      if (sx < -48 || sx > LOGICAL_W + 48 || sy < -36 || sy > LOGICAL_H + 36) return null;
      return { sx, sy };
    };

    // 2. World-locked 7 FPS wind-drift ocean glints so sailing speed feels tangible!
    const wind = this.sailing?.getWindAt(state.shipX, state.shipY) || { windDir: 2, windSpd: 1, currentDir: 2, currentSpd: 0 };
    const [wxv, wyv] = DIR_VECS[wind.windDir];
    const t7 = Math.floor(t * 7) / 7;
    ctx.fillStyle = 'rgba(220, 242, 255, 0.24)';
    for (let i = 0; i < 24; i++) {
      const gwx = (((i * 97 + t7 * wxv * 3.5 * wind.windSpd) % WORLD_W) + WORLD_W) % WORLD_W;
      const gwy = (((i * 59 + t7 * wyv * 3.5 * wind.windSpd) % WORLD_H) + WORLD_H) % WORLD_H;
      if (this.sailing && !this.sailing.isOceanTile(gwx, gwy)) continue;
      const sp = toScreen(gwx, gwy);
      if (!sp) continue;
      ctx.fillRect(Math.round(sp.sx), Math.round(sp.sy), Math.round(7 + wind.windSpd * 3), 1);
    }

    // 3. Organic Feathered Parchment Fog of War (world-space locked NB3 cloud bank!)
    const explored = new Set(state.exploredSectors);
    const sc0 = Math.floor(leftX / 12) - 1;
    const sc1 = Math.ceil((leftX + viewW) / 12) + 1;
    const sr0 = Math.max(0, Math.floor(topY / 12));
    const sr1 = Math.min(SECTOR_ROWS - 1, Math.ceil((topY + viewH) / 12));
    const secPx = 12 * zoom;

    ctx.save();
    if (this.fogPattern) {
      const offX = -wrapWorldX(leftX) * zoom;
      const offY = -topY * zoom;
      ctx.translate(offX, offY);
      ctx.fillStyle = this.fogPattern;
      for (let sr = sr0; sr <= sr1; sr++) {
        for (let sc = sc0; sc <= sc1; sc++) {
          const wsc = ((sc % SECTOR_COLS) + SECTOR_COLS) % SECTOR_COLS;
          if (!explored.has(sr * SECTOR_COLS + wsc)) {
            const px = Math.floor((sc * 12 - leftX) * zoom) - offX;
            const py = Math.floor((sr * 12 - topY) * zoom) - offY;
            ctx.fillRect(px, py, Math.ceil(secPx) + 1, Math.ceil(secPx) + 1);
          }
        }
      }
      ctx.restore();
    } else {
      ctx.fillStyle = '#282430';
      for (let sr = sr0; sr <= sr1; sr++) {
        for (let sc = sc0; sc <= sc1; sc++) {
          const wsc = ((sc % SECTOR_COLS) + SECTOR_COLS) % SECTOR_COLS;
          if (!explored.has(sr * SECTOR_COLS + wsc)) {
            const px = Math.floor((sc * 12 - leftX) * zoom);
            const py = Math.floor((sr * 12 - topY) * zoom);
            ctx.fillRect(px, py, Math.ceil(secPx) + 1, Math.ceil(secPx) + 1);
          }
        }
      }
      ctx.restore();
    }

    // Feathered cloud-puff frontier & faint brass nautical chart rhumb line
    for (let sr = sr0; sr <= sr1; sr++) {
      const py = Math.floor((sr * 12 - topY) * zoom);
      for (let sc = sc0; sc <= sc1; sc++) {
        const wsc = ((sc % SECTOR_COLS) + SECTOR_COLS) % SECTOR_COLS;
        const sid = sr * SECTOR_COLS + wsc;
        const px = Math.floor((sc * 12 - leftX) * zoom);
        if (!explored.has(sid)) {
          // Subtle antique chart crossline inside fog
          ctx.fillStyle = 'rgba(210, 184, 130, 0.08)';
          ctx.fillRect(px, py, Math.ceil(secPx), 1);
          ctx.fillRect(px, py, 1, Math.ceil(secPx));
          continue;
        }
        const wL = ((wsc - 1 + SECTOR_COLS) % SECTOR_COLS);
        const wR = ((wsc + 1) % SECTOR_COLS);
        const hasFogL = !explored.has(sr * SECTOR_COLS + wL);
        const hasFogR = !explored.has(sr * SECTOR_COLS + wR);
        const hasFogT = sr > 0 && !explored.has((sr - 1) * SECTOR_COLS + wsc);
        const hasFogB = sr < SECTOR_ROWS - 1 && !explored.has((sr + 1) * SECTOR_COLS + wsc);
        // Dithered warm parchment mist fringe softening square sector seams
        ctx.fillStyle = 'rgba(64, 56, 70, 0.52)';
        const puff = Math.max(4, Math.round(secPx * 0.14));
        if (hasFogL) {
          for (let i = 0; i < secPx; i += 8) ctx.fillRect(px - 1, py + i, puff + ((i + sr * 5) % 5), 7);
        }
        if (hasFogR) {
          for (let i = 0; i < secPx; i += 8) ctx.fillRect(px + Math.ceil(secPx) - puff - ((i + sr * 3) % 5), py + i, puff + 6, 7);
        }
        if (hasFogT) {
          for (let i = 0; i < secPx; i += 8) ctx.fillRect(px + i, py - 1, 7, puff + ((i + wsc * 5) % 5));
        }
        if (hasFogB) {
          for (let i = 0; i < secPx; i += 8) ctx.fillRect(px + i, py + Math.ceil(secPx) - puff - ((i + wsc * 3) % 5), 7, puff + 6);
        }
        // Subtle golden chart frontier highlight
        ctx.fillStyle = 'rgba(232, 198, 128, 0.28)';
        if (hasFogL) ctx.fillRect(px, py, 1, Math.ceil(secPx));
        if (hasFogR) ctx.fillRect(px + Math.ceil(secPx) - 1, py, 1, Math.ceil(secPx));
        if (hasFogT) ctx.fillRect(px, py, Math.ceil(secPx), 1);
        if (hasFogB) ctx.fillRect(px, py + Math.ceil(secPx) - 1, Math.ceil(secPx), 1);
      }
    }

    // 4. Ship wake foam trail
    if (state.shipSpeedKnots > 1.2 && !state.anchored) {
      this.wakeAccum += dt;
      if (this.wakeAccum >= 0.08) {
        this.wakeAccum = 0;
        const backX = state.shipX - Math.sin(state.shipAngle) * 1.1;
        const backY = state.shipY + Math.cos(state.shipAngle) * 1.1;
        this.wakeTrail.push({ wx: wrapWorldX(backX), wy: backY, age: 0 });
        if (this.wakeTrail.length > 26) this.wakeTrail.shift();
      }
    }
    this.wakeTrail = this.wakeTrail.filter((p) => {
      p.age += dt;
      if (p.age >= 1.6) return false;
      const sp = toScreen(p.wx, p.wy);
      if (!sp) return true;
      const u = p.age / 1.6;
      const alpha = (1 - u) * 0.55;
      const sz = Math.max(2, Math.round((2 + u * 5) * (zoom / 4.5)));
      ctx.fillStyle = `rgba(225, 248, 255, ${alpha.toFixed(2)})`;
      ctx.fillRect(Math.round(sp.sx - sz / 2), Math.round(sp.sy - 1), sz, 2);
      return true;
    });

    // 5. Dotted brass course line & pulsing compass ring when navigating to a waypoint!
    const shipPt = toScreen(state.shipX, state.shipY);
    if (state.sailTarget && shipPt) {
      const tgtPt = toScreen(state.sailTarget.wx, state.sailTarget.wy);
      const tdx = shortestDeltaX(state.shipX, state.sailTarget.wx) * zoom;
      const tdy = (state.sailTarget.wy - state.shipY) * zoom;
      const steps = Math.max(4, Math.min(36, Math.floor(Math.hypot(tdx, tdy) / 10)));
      for (let i = 1; i <= steps; i++) {
        const f = i / steps;
        const dotX = Math.round(shipPt.sx + tdx * f);
        const dotY = Math.round(shipPt.sy + tdy * f);
        if (dotX < 0 || dotX > LOGICAL_W || dotY < 0 || dotY > LOGICAL_H) continue;
        ctx.fillStyle = i % 2 === 0 ? '#ffe484' : 'rgba(36, 29, 34, 0.72)';
        ctx.fillRect(dotX - 1, dotY - 1, 3, 3);
      }
      if (tgtPt) {
        const r = 6 + Math.sin(t * 5.5) * 2;
        ctx.strokeStyle = '#ffe278';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(Math.round(tgtPt.sx), Math.round(tgtPt.sy), r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffe278';
        ctx.fillRect(Math.round(tgtPt.sx - 2), Math.round(tgtPt.sy - 2), 4, 4);
      }
    }

    // 6. Discovered Ports & Supply Villages (using NB3 icon_port.png!)
    const dockNear = this.sailing?.getNearbyDockablePort(state)?.port.id || null;
    const portIcon = this.worldImgs['icon_port'];
    const placedLabels: Array<[number, number, number]> = [];
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';

    for (const p of PORTS) {
      const sid = Math.floor(p.wy / 12) * SECTOR_COLS + Math.floor(p.wx / 12);
      if (!explored.has(sid) && !state.visitedPorts.includes(p.id)) continue;
      const sp = toScreen(p.wx, p.wy);
      if (!sp) continue;
      const sx = Math.round(sp.sx);
      const sy = Math.round(sp.sy);
      const isDock = p.id === dockNear;

      if (isDock) {
        const ringR = 11 + Math.sin(t * 6) * 2.5;
        ctx.strokeStyle = '#ffea7a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (p.isVillage) {
        ctx.fillStyle = '#241d22';
        ctx.fillRect(sx - 4, sy - 4, 8, 8);
        ctx.fillStyle = '#6bd692';
        ctx.fillRect(sx - 3, sy - 3, 6, 6);
      } else if (portIcon && portIcon.complete && portIcon.naturalWidth > 0) {
        const sz = zoom >= 4.5 ? 18 : 14;
        ctx.drawImage(portIcon, sx - sz / 2, sy - sz / 2 - 2, sz, sz);
      } else {
        ctx.fillStyle = '#241d22';
        ctx.fillRect(sx - 5, sy - 5, 10, 10);
        ctx.fillStyle = state.visitedPorts.includes(p.id) ? '#ffe072' : '#d2c29d';
        ctx.fillRect(sx - 4, sy - 4, 8, 8);
      }

      // Clean non-overlapping port nameplate
      const mustLabel = isDock || state.visitedPorts.includes(p.id) || !p.isVillage;
      if (mustLabel && (zoom >= 3.2 || isDock || state.visitedPorts.includes(p.id))) {
        const nw = p.name.length * 9 + 8;
        const ly = sy - (zoom >= 4.5 ? 21 : 17);
        const collides = !isDock && placedLabels.some(([ox, oy, ow]) => Math.abs(ox - sx) < (ow + nw) * 0.5 && Math.abs(oy - ly) < 13);
        if (!collides) {
          placedLabels.push([sx, ly, nw]);
          ctx.fillStyle = isDock ? 'rgba(48, 34, 22, 0.94)' : 'rgba(36, 29, 34, 0.84)';
          ctx.fillRect(sx - nw / 2, ly, nw, 12);
          ctx.strokeStyle = isDock ? '#ffe06b' : 'rgba(201, 161, 86, 0.65)';
          ctx.lineWidth = 1;
          ctx.strokeRect(sx - nw / 2 + 0.5, ly + 0.5, nw - 1, 11);
          ctx.fillStyle = isDock ? '#fff4b0' : '#f4e6be';
          ctx.fillText(p.name, sx, ly + 9);
        }
      }
    }

    // 7. ALREADY discovered wonders/villages ONLY (never pre-mark hidden discoveries!)
    for (const d of DISCOVERIES) {
      if (!state.discoveredIds.includes(d.id)) continue;
      const sp = toScreen(d.wx, d.wy);
      if (!sp) continue;
      ctx.fillStyle = '#241d22';
      ctx.fillRect(Math.round(sp.sx - 4), Math.round(sp.sy - 4), 8, 8);
      ctx.fillStyle = '#7bf5b8';
      ctx.fillRect(Math.round(sp.sx - 3), Math.round(sp.sy - 3), 6, 6);
    }

    // 8. Crisp NB3 Caravel Player Ship!
    if (shipPt) {
      const bob = Math.floor(Math.sin(t * 4.5) * 1.4);
      this.drawWorldShipSprite(ctx, Math.round(shipPt.sx), Math.round(shipPt.sy) + bob, state.shipHeading, state.shipAngle, state.anchored, zoom);
    }
  }

  private drawWorldShipSprite(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    heading: number,
    shipAngle: number,
    anchored: boolean,
    zoom: number,
  ): void {
    // Subtle heading arrow ahead of bow so player always feels steering instantly
    if (!anchored) {
      const ax = x + Math.sin(shipAngle) * (zoom >= 4.5 ? 20 : 15);
      const ay = y - Math.cos(shipAngle) * (zoom >= 4.5 ? 18 : 13);
      ctx.fillStyle = '#241d22';
      ctx.fillRect(Math.round(ax - 2), Math.round(ay - 2), 5, 5);
      ctx.fillStyle = '#ffe67a';
      ctx.fillRect(Math.round(ax - 1), Math.round(ay - 1), 3, 3);
    }

    // Choose crisp NB3 3-angle sprite (flipped horizontally for West headings 5,6,7)
    const sprKey =
      heading === 0 || heading === 1 || heading === 7
        ? 'ship_player_ne'
        : heading === 3 || heading === 4 || heading === 5
          ? 'ship_player_se'
          : 'ship_player_e';
    const spr = this.sprites[sprKey];
    const flip = heading >= 5 && heading <= 7 ? -1 : 1;

    // Soft water contact shadow beneath hull
    ctx.fillStyle = 'rgba(18, 34, 62, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x, y + (zoom >= 4.5 ? 9 : 7), zoom >= 4.5 ? 13 : 10, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    if (spr && spr.complete && spr.naturalWidth > 0) {
      const w = zoom >= 4.5 ? 36 : zoom >= 3.2 ? 28 : 22;
      const h = Math.round(w * (64 / 72));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(flip, 1);
      ctx.globalAlpha = anchored ? 0.92 : 1.0;
      ctx.drawImage(spr, -w / 2, -h + 10, w, h);
      ctx.restore();
      if (anchored) {
        ctx.fillStyle = '#241d22';
        ctx.fillRect(x - 10, y + 4, 8, 8);
        ctx.fillStyle = '#ffcf5c';
        ctx.fillRect(x - 9, y + 5, 6, 6);
        ctx.fillStyle = '#241d22';
        ctx.fillRect(x - 7, y + 7, 2, 2);
      }
      return;
    }

    // Procedural fallback
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flip, 1);
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-9, 1, 18, 6);
    ctx.fillStyle = '#8b522e';
    ctx.fillRect(-8, 2, 16, 4);
    ctx.fillStyle = '#4d2c1b';
    ctx.fillRect(-1, -11, 2, 13);
    if (!anchored) {
      ctx.fillStyle = '#f6ecd2';
      ctx.fillRect(-5, -9, 10, 7);
    }
    ctx.restore();
  }

  private renderBattleGrid(ctx: CanvasRenderingContext2D, state: GameState, t: number, dt: number): void {
    const b = state.battle;
    if (!b) return;

    // Crisp ocean tactical table overlay (keeps atmospheric backdrop subtle so grid ships pop!)
    ctx.fillStyle = 'rgba(16, 40, 74, 0.72)';
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    const t7b = Math.floor(t * 7) / 7;
    ctx.fillStyle = 'rgba(130, 194, 232, 0.18)';
    for (let i = 0; i < 18; i++) {
      const wx = GRID_OX + ((i * 61 + Math.round(t7b * 20)) % (BATTLE_GRID_W * GRID_CELL_W - 14));
      const wy = GRID_OY + ((i * 37) % (BATTLE_GRID_H * GRID_CELL_H - 4));
      ctx.fillRect(wx, wy, 12, 1);
    }

    const sel = b.units.find((u) => u.id === b.selectedUnitId && u.hull > 0 && u.crew > 0);
    const reachable = sel && sel.side === 'player' && b.sideTurn === 'player' && b.mode === 'move'
      ? getReachableCells(b, sel)
      : new Set<string>();

    // Draw 16x10 grid cells
    for (let gy = 0; gy < BATTLE_GRID_H; gy++) {
      for (let gx = 0; gx < BATTLE_GRID_W; gx++) {
        const cx = GRID_OX + gx * GRID_CELL_W;
        const cy = GRID_OY + gy * GRID_CELL_H;
        const key = `${gx},${gy}`;
        if (reachable.has(key)) {
          ctx.fillStyle = 'rgba(72, 198, 232, 0.34)';
          ctx.fillRect(cx + 1, cy + 1, GRID_CELL_W - 2, GRID_CELL_H - 2);
          ctx.strokeStyle = 'rgba(156, 234, 255, 0.72)';
          ctx.lineWidth = 1;
          ctx.strokeRect(cx + 1.5, cy + 1.5, GRID_CELL_W - 3, GRID_CELL_H - 3);
        } else if (sel && sel.side === 'player' && b.mode === 'fire' && gridDist(sel.gx, sel.gy, gx, gy) <= sel.cannonRange && !(gx === sel.gx && gy === sel.gy)) {
          ctx.fillStyle = 'rgba(232, 92, 74, 0.16)';
          ctx.fillRect(cx + 1, cy + 1, GRID_CELL_W - 2, GRID_CELL_H - 2);
        }
        ctx.strokeStyle = 'rgba(220, 236, 255, 0.18)';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + 0.5, cy + 0.5, GRID_CELL_W, GRID_CELL_H);
      }
    }

    // Draw grid border frame
    ctx.strokeStyle = '#c8a662';
    ctx.lineWidth = 2;
    ctx.strokeRect(GRID_OX, GRID_OY, BATTLE_GRID_W * GRID_CELL_W, BATTLE_GRID_H * GRID_CELL_H);

    // Draw alive ships
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    for (const u of b.units) {
      if (u.hull <= 0 || u.crew <= 0) continue;
      const cx = GRID_OX + u.gx * GRID_CELL_W + GRID_CELL_W / 2;
      const cy = GRID_OY + u.gy * GRID_CELL_H + GRID_CELL_H / 2;
      const bob = Math.sin(t * 3 + u.gx) * 1;
      const isSelected = u.id === b.selectedUnitId;

      if (isSelected) {
        ctx.strokeStyle = '#ffe270';
        ctx.lineWidth = 2;
        ctx.strokeRect(GRID_OX + u.gx * GRID_CELL_W + 2, GRID_OY + u.gy * GRID_CELL_H + 2, GRID_CELL_W - 4, GRID_CELL_H - 4);
      } else if (sel && sel.side === 'player' && u.side === 'enemy' && b.mode === 'fire' && gridDist(sel.gx, sel.gy, u.gx, u.gy) <= sel.cannonRange) {
        ctx.strokeStyle = '#ff6b5b';
        ctx.lineWidth = 2;
        ctx.strokeRect(GRID_OX + u.gx * GRID_CELL_W + 2, GRID_OY + u.gy * GRID_CELL_H + 2, GRID_CELL_W - 4, GRID_CELL_H - 4);
      }

      // Crisp NB3 ship sprite on 16x10 tactical grid (graceful fallback if missing)
      const spr = this.sprites[u.side === 'player' ? 'ship_player_e' : 'ship_enemy'];
      if (spr && spr.complete && spr.naturalWidth > 0) {
        ctx.fillStyle = 'rgba(196, 232, 255, 0.32)';
        ctx.fillRect(cx - 12, cy + 5, 24, 2);
        ctx.drawImage(spr, Math.round(cx - 17), Math.round(cy - 18 + bob), 34, 29);
        if (u.isFlagship) {
          ctx.fillStyle = '#ffdf6b';
          ctx.fillRect(cx - 2, cy - 20 + bob, 4, 4);
        }
      } else {
        const dir = u.side === 'player' ? 1 : -1;
        ctx.save();
        ctx.translate(cx, cy + bob);
        ctx.scale(dir, 1);
        ctx.fillStyle = '#241d22';
        ctx.fillRect(-13, -2, 26, 8);
        ctx.fillStyle = u.side === 'player' ? '#7a4927' : '#3d2824';
        ctx.fillRect(-12, -1, 24, 6);
        ctx.fillStyle = u.side === 'player' ? '#f8edd2' : '#4a2e2e';
        ctx.fillRect(-6, -11, 12, 7);
        ctx.restore();
      }
      // HP bar
      const pct = Math.max(0, u.hull / Math.max(1, u.maxHull));
      ctx.fillStyle = '#241d22';
      ctx.fillRect(cx - 13, cy + 8, 26, 3);
      ctx.fillStyle = u.side === 'player' ? '#63e38a' : '#ff6f5c';
      ctx.fillRect(cx - 12, cy + 9, Math.round(24 * pct), 1);
      if (u.acted && u.side === 'player') {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillText('完', cx + 12, cy - 6);
      }
    }

    // Update cannonball projectiles & explosions
    this.cannonFx = this.cannonFx.filter((p) => {
      p.t += dt;
      const u = Math.min(1, p.t / p.dur);
      const px = p.sx + (p.ex - p.sx) * u;
      const py = p.sy + (p.ey - p.sy) * u - Math.sin(u * Math.PI) * 18;
      ctx.fillStyle = '#241d22';
      ctx.fillRect(px - 3, py - 3, 6, 6);
      ctx.fillStyle = '#ffd26b';
      ctx.fillRect(px - 2, py - 2, 4, 4);
      if (u >= 1) {
        this.smokeFx.push({ x: p.ex, y: p.ey, age: 0, max: 0.45 });
        return false;
      }
      return true;
    });

    this.smokeFx = this.smokeFx.filter((s) => {
      s.age += dt;
      const r = 4 + (s.age / s.max) * 14;
      ctx.fillStyle = `rgba(255, 198, 92, ${1 - s.age / s.max})`;
      ctx.fillRect(s.x - r / 2, s.y - r / 2, r, r);
      return s.age < s.max;
    });
  }

  private renderDuelScene(ctx: CanvasRenderingContext2D, state: GameState, t: number, dt: number): void {
    const d = state.duel;
    if (!d) return;
    if (this.duelFlash > 0) this.duelFlash = Math.max(0, this.duelFlash - dt);

    const bob = Math.sin(t * 4) * 2;
    const lunge = this.duelFlash > 0 ? 18 : 0;

    const pSpr = this.sprites['duelist_player'];
    const eSpr = this.sprites['duelist_enemy'];
    if (pSpr && pSpr.complete && pSpr.naturalWidth > 0 && eSpr && eSpr.complete && eSpr.naturalWidth > 0) {
      // Soft deck contact shadows
      ctx.fillStyle = 'rgba(28, 20, 26, 0.45)';
      ctx.beginPath();
      ctx.ellipse(258 + lunge, 232, 34, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(384 - lunge, 238, 36, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      // High-precision NB3 duelist captains!
      ctx.drawImage(pSpr, Math.round(202 + lunge), Math.round(126 + bob), 112, 112);
      ctx.drawImage(eSpr, Math.round(326 - lunge), Math.round(132 - bob), 112, 112);
    } else {
      // Fallback
      this.drawDuelist(ctx, 256 + lunge, 198 + bob, '#2f6ec4', '#f2cf78', '#1e4278', 1);
      this.drawDuelist(ctx, 386 - lunge, 208 - bob, '#b83c34', '#d8d0c8', '#681e1c', -1);
    }

    if (this.duelFlash > 0) {
      ctx.fillStyle = `rgba(255, 240, 175, ${this.duelFlash * 2.5})`;
      ctx.fillRect(306, 178, 28, 4);
      ctx.fillRect(318, 166, 4, 28);
    }
  }

  private drawDuelist(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    coat: string,
    trim: string,
    cape: string,
    dir: 1 | -1,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir, 1);
    // Soft oval deck shadow
    ctx.fillStyle = 'rgba(36, 29, 34, 0.48)';
    ctx.fillRect(-16, 26, 32, 6);
    // Flowing cape
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-19, -12, 10, 32);
    ctx.fillStyle = cape;
    ctx.fillRect(-18, -10, 8, 28);
    // Boots & stance legs
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-12, 14, 9, 14);
    ctx.fillRect(3, 14, 9, 14);
    ctx.fillStyle = '#4a3228';
    ctx.fillRect(-11, 18, 7, 9);
    ctx.fillRect(4, 18, 7, 9);
    // Torso coat
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-13, -15, 26, 31);
    ctx.fillStyle = coat;
    ctx.fillRect(-11, -13, 22, 27);
    // Sash / brass belt
    ctx.fillStyle = trim;
    ctx.fillRect(-11, 3, 22, 3);
    ctx.fillRect(-3, -13, 4, 16);
    // Head + eyes
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-8, -32, 16, 18);
    ctx.fillStyle = '#e8b68c';
    ctx.fillRect(-6, -30, 12, 14);
    ctx.fillStyle = '#241d22';
    ctx.fillRect(0, -25, 2, 2);
    ctx.fillRect(4, -25, 2, 2);
    // Tricorne / captain hat + plume
    ctx.fillStyle = '#241d22';
    ctx.fillRect(-11, -36, 22, 7);
    ctx.fillStyle = '#3f2924';
    ctx.fillRect(-9, -35, 18, 5);
    ctx.fillStyle = trim;
    ctx.fillRect(-8, -38, 7, 3);
    // Guard arm & steel blade
    ctx.fillStyle = '#241d22';
    ctx.fillRect(10, -7, 38, 5);
    ctx.fillStyle = '#e4effa';
    ctx.fillRect(12, -6, 34, 2);
    ctx.fillStyle = '#b4c8dc';
    ctx.fillRect(12, -4, 30, 1);
    ctx.fillStyle = trim;
    ctx.fillRect(9, -12, 4, 15);
    ctx.restore();
  }
}
