/**
 * Pure 2:1 Isometric Hand-Painted Pixel Ocean Diorama (640x360).
 *
 * Renders the unmodified 1994 kernel's live sea state (`SeaSnapshot`) over the
 * exact 1994 WORLDMAP.LZW 2160x1080 terrain (1:1 matching playerX/Y & portX/Y)
 * and `windcur.json` vectors with:
 *  - Pre-baked 2:1 isometric diamond stamps (`TW=24, TH=12`) from NB3 `world/tile_*.png`
 *  - Independent SW / SE coastal cliff faces & crisp 1-2px waterline foam dashes
 *  - Soft blended sapphire ocean base so 7 FPS WebGL waves shine cleanly (no tile ovals)
 *  - Miniature ports (prefers `iso_port_c{0..6}.png`, falls back to `icon_port.png`)
 *  - Bobbing isometric player & NPC ships
 *  - Subtle animated wind streamlines from WINDCUR.DAT
 *  - Plan A WebGL post-pass shader (7 FPS stepped waves, 4x4 Bayer dusk/night + glow)
 *
 * Strictly read-only: ZERO writes to guest RAM and ZERO game rules.
 */
import * as THREE from 'three';
import { timeFromSlot, type ModelSnapshot, type SeaSnapshot } from './model';
import { SCENE_H, SCENE_W } from './sceneRenderer';

const WORLD_W = 2160;
const WORLD_H = 1080;
const TW = 24; // exact 2:1 isometric diamond width (logical px)
const TH = 12; // exact 2:1 isometric diamond height (logical px)
const LAND_ELEV = 6; // elevated miniature land cliff height (logical px)

const WIND_DIR_NAMES = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
const WIND_VECS: Array<[number, number]> = [
  [0, -1], [0.7, -0.7], [1, 0], [0.7, 0.7],
  [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7],
];

const CULTURE_BADGE = [
  '#3a6fa8', '#b88936', '#9c5b3e', '#9e4b6c', '#3f8772', '#a43b3b', '#4f7f52',
];

export interface WindSample {
  windDir: number;
  windSpd: number;
  curDir: number;
  curSpd: number;
  windName: string;
  curName: string;
}

interface WindCurData {
  cols: number;
  rows: number;
  grid: Array<Array<[number, number, number, number]>>;
}

export class SeaIsoRenderer {
  private worldMap: Uint8Array | null = null;
  private windCur: WindCurData | null = null;
  private imgs: Record<string, HTMLImageElement | null> = {};
  private tileStamps: Record<string, HTMLCanvasElement[]> = {};
  private cliffLeftFace: HTMLCanvasElement | null = null;
  private cliffRightFace: HTMLCanvasElement | null = null;

  private colorCanvas: HTMLCanvasElement;
  private colorCtx: CanvasRenderingContext2D;
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private baseTex: THREE.CanvasTexture;
  private maskTex: THREE.CanvasTexture;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;

  private camX = 625;
  private camY = 562;
  private camInit = false;
  private previewTimeSlot: number | null = null;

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
    this.baseTex.colorSpace = THREE.NoColorSpace;

    this.maskTex = new THREE.CanvasTexture(this.maskCanvas);
    this.maskTex.magFilter = THREE.NearestFilter;
    this.maskTex.minFilter = THREE.NearestFilter;
    this.maskTex.generateMipmaps = false;

    const lights = Array.from({ length: 6 }, () => new THREE.Vector3(-2, -2, 0.01));
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tBase: { value: this.baseTex },
        tWater: { value: this.maskTex },
        uTime: { value: 0 },
        uMood: { value: 0 },
        uSize: { value: new THREE.Vector2(SCENE_W, SCENE_H) },
        uLights: { value: lights },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tBase, tWater;
        uniform float uTime, uMood;
        uniform vec2 uSize;
        uniform vec3 uLights[6];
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

          // 7 FPS stepped ocean swells & sunlit glints
          if (wm.r > 0.5) {
            float swell = sin(px.y * 0.26 + t7 * 2.4 + sin(px.x * 0.055 + t7 * 0.9)) * 0.5 + 0.5;
            float sparkle = sin(px.x * 0.17 - px.y * 0.12 - t7 * 2.8) * 0.5 + 0.5;
            float crest = step(0.84, swell * 0.58 + sparkle * 0.42 + (th - 0.5) * 0.15);
            if (wm.g > 0.4) {
              // Coastal shallows — luminous turquoise shimmer
              col = mix(col, col * vec3(0.95, 1.04, 1.07) + vec3(0.16, 0.28, 0.32) * crest, 0.45);
            } else {
              col = mix(col, col * vec3(0.92, 0.99, 1.06) + vec3(0.12, 0.22, 0.34) * crest, 0.48);
            }
          }

          if (uMood > 0.02) {
            vec3 tintDark = uMood < 0.62 ? vec3(0.86, 0.54, 0.46) : vec3(0.32, 0.40, 0.74);
            float d = clamp(uMood * 0.92 + (th4 - 0.5) * 0.08, 0.0, 0.74);
            vec3 dark = mix(col, col * tintDark, d);
            float flick = 0.94 + 0.06 * sin(t7 * 15.0);
            float glow = 0.0;
            for (int i = 0; i < 6; i++) {
              vec2 dxy = (uv - uLights[i].xy) * vec2(1.0, uSize.y / uSize.x);
              glow += smoothstep(uLights[i].z * flick, 0.0, length(dxy));
            }
            glow = clamp(glow, 0.0, 1.0);
            col = mix(dark, col * vec3(1.18, 0.97, 0.72) + vec3(0.10, 0.06, 0.01) * glow, glow * clamp(uMood * 1.5, 0.0, 1.0));
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
  }

  setPreviewTimeSlot(slot: number | null): void {
    this.previewTimeSlot = slot;
  }

  async preload(): Promise<void> {
    const loadImg = (url: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });

    const [wmRes, wcRes] = await Promise.all([
      fetch('../data/worldmap_2160x1080.bin'),
      fetch('../data/windcur.json'),
    ]);
    if (wmRes.ok) this.worldMap = new Uint8Array(await wmRes.arrayBuffer());
    if (wcRes.ok) this.windCur = (await wcRes.json()) as WindCurData;

    const worldAssets = [
      'tile_ocean', 'tile_shallows', 'tile_temperate', 'tile_arid', 'tile_highland', 'tile_coast',
      'icon_port',
      'iso_port_c0', 'iso_port_c1', 'iso_port_c2', 'iso_port_c3', 'iso_port_c4', 'iso_port_c5', 'iso_port_c6',
    ];
    const spriteAssets = [
      'ship_player_e', 'ship_player_ne', 'ship_player_se', 'ship_enemy',
      'iso_ship_player_ne', 'iso_ship_player_se', 'iso_ship_player_e', 'iso_ship_player_s',
      'iso_ship_enemy_ne', 'iso_ship_enemy_se', 'iso_ship_enemy_e', 'iso_ship_enemy_s',
    ];

    await Promise.all([
      ...worldAssets.map(async (k) => { this.imgs[k] = await loadImg(`../assets/world/${k}.png`); }),
      ...spriteAssets.map(async (k) => { this.imgs[k] = await loadImg(`../assets/sprites/${k}.png`); }),
    ]);

    this.bakeStamps();
  }

  private bakeStamps(): void {
    const tileKeys = ['tile_ocean', 'tile_shallows', 'tile_temperate', 'tile_arid', 'tile_highland', 'tile_coast'];
    const baseColors: Record<string, string> = {
      tile_ocean: '#1b4776',
      tile_shallows: '#2d7fa1',
      tile_temperate: '#5d8b49',
      tile_arid: '#c5a066',
      tile_highland: '#7e715f',
      tile_coast: '#8c965c',
    };

    for (const k of tileKeys) {
      const img = this.imgs[k];
      const variants: HTMLCanvasElement[] = [];
      for (let v = 0; v < 4; v++) {
        const c = document.createElement('canvas');
        c.width = TW;
        c.height = TH;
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

        ctx.fillStyle = baseColors[k] ?? '#1b4776';
        ctx.fillRect(0, 0, TW, TH);

        if (img) {
          const sx = (v * 13) % Math.max(1, img.width - TW);
          const sy = (v * 9) % Math.max(1, img.height - TH);
          if (k === 'tile_ocean') {
            // Soft blend so repeating tile ovals disappear & 7 FPS shader swells read cleanly
            ctx.globalAlpha = 0.28;
            ctx.drawImage(img, sx, sy, TW, TH, 0, 0, TW, TH);
            ctx.globalAlpha = 1;
          } else if (k === 'tile_shallows') {
            ctx.globalAlpha = 0.42;
            ctx.drawImage(img, sx, sy, TW, TH, 0, 0, TW, TH);
            ctx.globalAlpha = 1;
          } else {
            ctx.drawImage(img, sx, sy, TW, TH, 0, 0, TW, TH);
          }
        }

        if (k === 'tile_highland') {
          ctx.fillStyle = 'rgba(255, 244, 212, 0.1)';
          ctx.fillRect(0, 0, TW / 2, TH);
        }
        ctx.restore();
        variants.push(c);
      }
      this.tileStamps[k] = variants;
    }

    // Independent left-facing (SW, exposed when y+1 is water) cliff drop face
    const lf = document.createElement('canvas');
    lf.width = TW / 2 + 1;
    lf.height = TH / 2 + LAND_ELEV + 2;
    const lctx = lf.getContext('2d')!;
    lctx.imageSmoothingEnabled = false;
    lctx.fillStyle = '#927350';
    lctx.beginPath();
    lctx.moveTo(0, 0);
    lctx.lineTo(TW / 2, TH / 2);
    lctx.lineTo(TW / 2, TH / 2 + LAND_ELEV);
    lctx.lineTo(0, LAND_ELEV);
    lctx.closePath();
    lctx.fill();
    // Subtle dark strata band
    lctx.fillStyle = '#73583c';
    lctx.beginPath();
    lctx.moveTo(0, LAND_ELEV - 2);
    lctx.lineTo(TW / 2, TH / 2 + LAND_ELEV - 2);
    lctx.lineTo(TW / 2, TH / 2 + LAND_ELEV);
    lctx.lineTo(0, LAND_ELEV);
    lctx.closePath();
    lctx.fill();
    // Crisp dark waterline edge
    lctx.strokeStyle = '#241d22';
    lctx.lineWidth = 1;
    lctx.beginPath();
    lctx.moveTo(0, LAND_ELEV + 0.5);
    lctx.lineTo(TW / 2, TH / 2 + LAND_ELEV + 0.5);
    lctx.stroke();
    // Delicate 1-2px foam dashes
    lctx.fillStyle = '#d4eef6';
    lctx.fillRect(2, LAND_ELEV + 2, 2, 1);
    lctx.fillRect(7, LAND_ELEV + 4, 2, 1);
    this.cliffLeftFace = lf;

    // Independent right-facing (SE, exposed when x+1 is water) cliff drop face
    const rf = document.createElement('canvas');
    rf.width = TW / 2 + 1;
    rf.height = TH / 2 + LAND_ELEV + 2;
    const rctx = rf.getContext('2d')!;
    rctx.imageSmoothingEnabled = false;
    rctx.fillStyle = '#5e4733';
    rctx.beginPath();
    rctx.moveTo(0, TH / 2);
    rctx.lineTo(TW / 2, 0);
    rctx.lineTo(TW / 2, LAND_ELEV);
    rctx.lineTo(0, TH / 2 + LAND_ELEV);
    rctx.closePath();
    rctx.fill();
    rctx.fillStyle = '#473526';
    rctx.beginPath();
    rctx.moveTo(0, TH / 2 + LAND_ELEV - 2);
    rctx.lineTo(TW / 2, LAND_ELEV - 2);
    rctx.lineTo(TW / 2, LAND_ELEV);
    rctx.lineTo(0, TH / 2 + LAND_ELEV);
    rctx.closePath();
    rctx.fill();
    rctx.strokeStyle = '#241d22';
    rctx.lineWidth = 1;
    rctx.beginPath();
    rctx.moveTo(0, TH / 2 + LAND_ELEV + 0.5);
    rctx.lineTo(TW / 2, LAND_ELEV + 0.5);
    rctx.stroke();
    rctx.fillStyle = '#c4e4f0';
    rctx.fillRect(3, TH / 2 + LAND_ELEV - 1 + 1, 2, 1);
    rctx.fillRect(8, LAND_ELEV + 4, 2, 1);
    this.cliffRightFace = rf;
  }

  sampleWind(worldX2160: number, worldY1080: number): WindSample {
    if (!this.windCur) {
      return { windDir: 0, windSpd: 1, curDir: 0, curSpd: 0, windName: '北', curName: '無' };
    }
    const wx = ((worldX2160 % WORLD_W) + WORLD_W) % WORLD_W;
    const wy = Math.max(0, Math.min(WORLD_H - 1, worldY1080));
    const gx = Math.min(this.windCur.cols - 1, Math.floor((wx / WORLD_W) * this.windCur.cols));
    const gy = Math.min(this.windCur.rows - 1, Math.floor((wy / WORLD_H) * this.windCur.rows));
    const cell = this.windCur.grid[gy]?.[gx] ?? [0, 1, 0, 0];
    return {
      windDir: cell[0] & 7,
      windSpd: cell[1],
      curDir: cell[2] & 7,
      curSpd: cell[3],
      windName: WIND_DIR_NAMES[cell[0] & 7] ?? '北',
      curName: cell[3] > 0 ? `${WIND_DIR_NAMES[cell[2] & 7]}流` : '無明顯洋流',
    };
  }

  private sampleTerrain(mx: number, my: number): number {
    if (!this.worldMap) return 0;
    if (my < 0 || my >= WORLD_H) return 0;
    const wx = ((mx % WORLD_W) + WORLD_W) % WORLD_W;
    return this.worldMap[my * WORLD_W + wx] ?? 0;
  }

  private wrapDx(a: number, b: number): number {
    let d = a - b;
    if (d > WORLD_W / 2) d -= WORLD_W;
    if (d < -WORLD_W / 2) d += WORLD_W;
    return d;
  }

  private pickShipSprite(isEnemy: boolean, heading: number): { img: HTMLImageElement | null; flip: boolean } {
    const prefix = isEnemy ? 'iso_ship_enemy' : 'iso_ship_player';
    if (this.imgs[`${prefix}_ne`]) {
      const h = heading & 7;
      if (h === 1 || h === 0) return { img: this.imgs[`${prefix}_ne`], flip: false };
      if (h === 7) return { img: this.imgs[`${prefix}_ne`], flip: true };
      if (h === 2) return { img: this.imgs[`${prefix}_e`], flip: false };
      if (h === 6) return { img: this.imgs[`${prefix}_e`], flip: true };
      if (h === 3) return { img: this.imgs[`${prefix}_se`], flip: false };
      if (h === 5) return { img: this.imgs[`${prefix}_se`], flip: true };
      return { img: this.imgs[`${prefix}_s`], flip: false };
    }
    if (isEnemy) {
      return { img: this.imgs.ship_enemy, flip: heading >= 5 && heading <= 7 };
    }
    const h = heading & 7;
    if (h === 0 || h === 1) return { img: this.imgs.ship_player_ne, flip: false };
    if (h === 7) return { img: this.imgs.ship_player_ne, flip: true };
    if (h === 2) return { img: this.imgs.ship_player_e, flip: false };
    if (h === 6) return { img: this.imgs.ship_player_e, flip: true };
    if (h === 5) return { img: this.imgs.ship_player_se, flip: true };
    return { img: this.imgs.ship_player_se, flip: false };
  }

  render(
    glRenderer: THREE.WebGLRenderer,
    snap: ModelSnapshot,
    sea: SeaSnapshot,
    timeSec: number,
    dt: number,
    isSplit: boolean,
  ): void {
    const px = sea.playerX;
    const py = sea.playerY;
    if (!this.camInit || Math.abs(this.wrapDx(px, this.camX)) > 60 || Math.abs(py - this.camY) > 60) {
      this.camX = px;
      this.camY = py;
      this.camInit = true;
    } else {
      const alpha = Math.min(1, dt * 6);
      this.camX = ((this.camX + this.wrapDx(px, this.camX) * alpha) % WORLD_W + WORLD_W) % WORLD_W;
      this.camY += (py - this.camY) * alpha;
    }

    const ctx = this.colorCtx;
    const mctx = this.maskCtx;
    ctx.fillStyle = '#1b4776';
    ctx.fillRect(0, 0, SCENE_W, SCENE_H);
    mctx.fillStyle = '#ff0000';
    mctx.fillRect(0, 0, SCENE_W, SCENE_H);

    const centerX = isSplit ? 160 : 320;
    const centerY = 188;
    const toScreen = (wx: number, wy: number): [number, number] => {
      const dx = this.wrapDx(wx, this.camX);
      const dy = wy - this.camY;
      return [
        Math.round(centerX + (dx - dy) * (TW / 2)),
        Math.round(centerY + (dx + dy) * (TH / 2)),
      ];
    };

    // Full-viewport isometric diamond loop (half=34 fills all 4 corners of 640x360 with zero cutoff!)
    const cx0 = Math.round(this.camX);
    const cy0 = Math.round(this.camY);
    const half = 34;
    const terrainKeys = ['tile_ocean', 'tile_shallows', 'tile_temperate', 'tile_arid', 'tile_highland', 'tile_coast'];

    const drawList: Array<{ key: number; draw: () => void }> = [];

    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        const mx = ((cx0 + dx) % WORLD_W + WORLD_W) % WORLD_W;
        const my = cy0 + dy;
        const [sx, sy] = toScreen(cx0 + dx, my);
        if (sx < -TW || sx > SCENE_W + TW || sy < -TH * 2 || sy > SCENE_H + TH * 2) continue;

        const t = this.sampleTerrain(mx, my);
        const isLand = t >= 2;
        const elev = isLand ? LAND_ELEV : 0;
        const tKey = terrainKeys[Math.min(5, t)] ?? 'tile_ocean';
        const variant = (mx * 13 + my * 7) & 3;
        const stamp = this.tileStamps[tKey]?.[variant];
        if (!stamp) continue;

        const drawX = sx - TW / 2;
        const drawY = sy - TH / 2 - elev;
        ctx.drawImage(stamp, drawX, drawY);

        if (isLand) {
          // Clear water shader mask over elevated land diamond
          mctx.fillStyle = '#000000';
          mctx.beginPath();
          mctx.moveTo(sx, sy - TH / 2 - elev);
          mctx.lineTo(sx + TW / 2, sy - elev);
          mctx.lineTo(sx, sy + TH / 2 - elev);
          mctx.lineTo(sx - TW / 2, sy - elev);
          mctx.closePath();
          mctx.fill();

          // Independent SW and SE exposed vertical cliff faces
          const swWater = this.sampleTerrain(mx, my + 1) < 2;
          const seWater = this.sampleTerrain(mx + 1, my) < 2;
          if (swWater && this.cliffLeftFace) {
            ctx.drawImage(this.cliffLeftFace, drawX, sy - elev);
            mctx.fillStyle = '#000000';
            mctx.beginPath();
            mctx.moveTo(drawX, sy - elev);
            mctx.lineTo(sx, sy + TH / 2 - elev);
            mctx.lineTo(sx, sy + TH / 2);
            mctx.lineTo(drawX, sy);
            mctx.closePath();
            mctx.fill();
          }
          if (seWater && this.cliffRightFace) {
            ctx.drawImage(this.cliffRightFace, sx, sy - elev);
            mctx.fillStyle = '#000000';
            mctx.beginPath();
            mctx.moveTo(sx, sy + TH / 2 - elev);
            mctx.lineTo(sx + TW / 2, sy - elev);
            mctx.lineTo(sx + TW / 2, sy);
            mctx.lineTo(sx, sy + TH / 2);
            mctx.closePath();
            mctx.fill();
          }

          // Subtle highland ridge peak
          if (t === 4 && ((mx + my) % 3 === 0)) {
            ctx.fillStyle = '#5c4f41';
            ctx.beginPath();
            ctx.moveTo(sx, drawY - 4);
            ctx.lineTo(sx + 7, drawY + 5);
            ctx.lineTo(sx - 7, drawY + 5);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#9a8c76';
            ctx.beginPath();
            ctx.moveTo(sx, drawY - 4);
            ctx.lineTo(sx - 1, drawY + 5);
            ctx.lineTo(sx - 7, drawY + 5);
            ctx.closePath();
            ctx.fill();
          }
        } else if (t === 1) {
          mctx.fillStyle = '#ffaa00';
          mctx.beginPath();
          mctx.moveTo(sx, sy - TH / 2);
          mctx.lineTo(sx + TW / 2, sy);
          mctx.lineTo(sx, sy + TH / 2);
          mctx.lineTo(sx - TW / 2, sy);
          mctx.closePath();
          mctx.fill();
        }
      }
    }

    const lightScreen: Array<[number, number, number]> = [];
    const frame7 = Math.floor(timeSec * 7);
    const bob = (frame7 & 1) ? -1 : 0;

    // Ports in viewport (1:1 coordinates matching worldmap_2160x1080.bin)
    for (const p of sea.nearbyPorts) {
      const [sx, sy] = toScreen(p.x, p.y);
      if (sx < -40 || sx > SCENE_W + 40 || sy < -30 || sy > SCENE_H + 30) continue;
      if (lightScreen.length < 5) lightScreen.push([sx, sy - 6, 0.14]);
      const depth = this.wrapDx(p.x, this.camX) + (p.y - this.camY);
      drawList.push({
        key: depth - 0.1,
        draw: () => {
          const icon = this.imgs[`iso_port_c${p.cultureRegion}`] ?? this.imgs.icon_port;
          const baseY = sy - LAND_ELEV;
          if (icon) {
            const w = icon.width > 30 ? 30 : 22;
            const h = icon.width > 30 ? 27 : 22;
            ctx.drawImage(icon, Math.round(sx - w / 2), Math.round(baseY - h + 5), w, h);
          } else {
            ctx.fillStyle = CULTURE_BADGE[p.cultureRegion] ?? '#c9a156';
            ctx.fillRect(sx - 4, baseY - 5, 8, 7);
          }
          if (p.name) {
            ctx.font = '10px FusionPixel12, monospace';
            const tw = Math.ceil(ctx.measureText(p.name).width);
            const px0 = Math.round(sx - tw / 2 - 4);
            const py0 = Math.round(baseY + 5);
            ctx.fillStyle = 'rgba(24, 18, 24, 0.90)';
            ctx.fillRect(px0, py0, tw + 8, 13);
            ctx.strokeStyle = CULTURE_BADGE[p.cultureRegion] ?? '#c9a156';
            ctx.lineWidth = 1;
            ctx.strokeRect(px0 + 0.5, py0 + 0.5, tw + 7, 12);
            ctx.fillStyle = '#ffe9a8';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(p.name, Math.round(sx), py0 + 2);
          }
        },
      });
    }

    // NPC fleets
    for (const f of sea.npcFleets) {
      const [sx, sy] = toScreen(f.x, f.y);
      if (sx < -40 || sx > SCENE_W + 40 || sy < -30 || sy > SCENE_H + 30) continue;
      const depth = this.wrapDx(f.x, this.camX) + (f.y - this.camY);
      const npcBob = ((frame7 + f.idx) & 1) ? -1 : 0;
      drawList.push({
        key: depth,
        draw: () => {
          const { img, flip } = this.pickShipSprite(f.isHostile, f.heading);
          this.drawShipSprite(ctx, img, sx, sy + npcBob, flip, f.isHostile ? '#e86b58' : '#e6c882', 36, 32);
        },
      });
    }

    // Player flagship
    const [psx, psy] = toScreen(px, py);
    lightScreen.unshift([psx, psy - 10, 0.22]);
    drawList.push({
      key: this.wrapDx(px, this.camX) + (py - this.camY) + 0.05,
      draw: () => {
        ctx.fillStyle = 'rgba(218, 242, 252, 0.55)';
        ctx.fillRect(psx - 9, psy + 3 + bob, 18, 2);
        ctx.fillRect(psx - 5, psy + 6 + bob, 10, 1);
        const { img, flip } = this.pickShipSprite(false, sea.heading);
        this.drawShipSprite(ctx, img, psx, psy + bob, flip, '#ffe9a8', 44, 39);
      },
    });

    drawList.sort((a, b) => a.key - b.key);
    for (const item of drawList) item.draw();

    // Subtle animated wind streamlines from WINDCUR.DAT
    const wind = this.sampleWind(sea.playerX, sea.playerY);
    const [wvx, wvy] = WIND_VECS[wind.windDir] ?? [0, -1];
    ctx.strokeStyle = 'rgba(224, 244, 255, 0.24)';
    ctx.lineWidth = 1;
    const speed = 18 + wind.windSpd * 10;
    for (let i = 0; i < 8; i++) {
      const seedX = ((i * 97 + Math.floor(timeSec * speed * wvx)) % SCENE_W + SCENE_W) % SCENE_W;
      const seedY = ((i * 61 + Math.floor(timeSec * speed * wvy)) % SCENE_H + SCENE_H) % SCENE_H;
      ctx.beginPath();
      ctx.moveTo(seedX, seedY);
      ctx.lineTo(Math.round(seedX + wvx * (10 + wind.windSpd * 6)), Math.round(seedY + wvy * (10 + wind.windSpd * 6)));
      ctx.stroke();
    }

    this.baseTex.needsUpdate = true;
    this.maskTex.needsUpdate = true;
    this.postMat.uniforms.uTime.value = timeSec;
    const effectiveSlot = this.previewTimeSlot ?? snap.hud.timeSlot;
    this.postMat.uniforms.uMood.value = timeFromSlot(effectiveSlot).mood;
    const lUniforms = this.postMat.uniforms.uLights.value as THREE.Vector3[];
    for (let i = 0; i < 6; i++) {
      const p = lightScreen[i];
      if (p) lUniforms[i].set(p[0] / SCENE_W, 1 - p[1] / SCENE_H, p[2]);
      else lUniforms[i].set(-2, -2, 0.01);
    }

    glRenderer.render(this.postScene, this.postCam);
  }

  private drawShipSprite(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement | null,
    sx: number,
    sy: number,
    flip: boolean,
    ringColor: string,
    w: number,
    h: number,
  ): void {
    ctx.fillStyle = 'rgba(12, 26, 46, 0.45)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + 2, 11, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 2, 12, 5, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (img) {
      ctx.save();
      ctx.translate(Math.round(sx), Math.round(sy - h + 10));
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(img, -Math.round(w / 2), 0, w, h);
      ctx.restore();
    } else {
      ctx.fillStyle = ringColor;
      ctx.fillRect(sx - 5, sy - 12, 10, 10);
    }
  }
}
