/**
 * Production 1280x720 Renaissance Oil GPU SDF Ocean Renderer (`seaRenaissanceRenderer.ts`).
 *
 * Driven 100% live by the unmodified 1994 kernel's `SeaSnapshot`:
 *  - Exact `worldmap_2160x1080.bin` converted on-demand into a rolling 128x128
 *    Euclidean Signed Distance Field (EDT SDF) around the player's ship!
 *  - Smooth continuous coastlines (zero diamond staircases), 4-layer depth sea
 *    palette, 3-ring rolling coastal surf & foam, normal-mapped mountain relief,
 *    drifting `WINDCUR` cloud shadows, warm Renaissance antique-oil finish
 *  - High-res Renaissance oil cutout ships (`ship_player.png`, `ship_enemy.png`)
 *    and cultural miniature ports (`port_europe.png`, `port_india.png`) with
 *    wavy water reflections, foaming V-wakes, and dusk/night lantern glow
 *  - 12-tap Poisson Tilt-Shift shallow Depth-of-Field + soft bloom + vignette
 *  - Returns projected `PortScreenLabel[]` for crisp serif port banners
 *
 * Strictly read-only: ZERO writes to guest RAM and ZERO game rules.
 */
import * as THREE from 'three';
import { PORT_ICON_KEYS, SEA_TEXTURE_KEYS, resolveSeaShipSprite } from './assets';
import { timeFromSlot, type ModelSnapshot, type SeaSnapshot } from './model';
import { SCENE_H, SCENE_W } from './sceneRenderer';

const WORLD_W = 2160;
const WORLD_H = 1080;
const GRID_N = 128;
const CELL_UNIT = 0.5;
const PLANE_SIZE = GRID_N * CELL_UNIT;

const WIND_DIR_NAMES = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
const WIND_VECS: Array<[number, number]> = [
  [0, -1], [0.7, -0.7], [1, 0], [0.7, 0.7],
  [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7],
];

export interface WindSample {
  windDir: number;
  windSpd: number;
  curDir: number;
  curSpd: number;
  windName: string;
  curName: string;
}

export interface PortScreenLabel {
  name: string;
  x: number;
  y: number;
  visible: boolean;
  culture: number;
  id?: number;
}

interface WindCurData {
  layout?: string;
  cols: number;
  rows: number;
  winterWind?: Array<Array<[number, number]>>;
  summerWind?: Array<Array<[number, number]>>;
  current?: Array<Array<[number, number]>>;
  // legacy fallback only (old 30x45 file, no longer generated)
  grid?: Array<Array<[number, number, number, number]>>;
}

function edt1d(f: Float32Array, n: number, d: Float32Array, v: Int32Array, z: Float32Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

function edt2d(mask: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e9;
  const f = new Float32Array(Math.max(w, h));
  const d = new Float32Array(Math.max(w, h));
  const v = new Int32Array(Math.max(w, h));
  const z = new Float32Array(Math.max(w, h) + 1);
  const grid = new Float32Array(w * h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = mask[y * w + x] ? 0 : INF;
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) grid[y * w + x] = Math.sqrt(d[x]);
  }
  return grid;
}

function blur2d(src: Float32Array, w: number, h: number, radius = 2): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const inv = 1 / (radius * 2 + 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) s += src[y * w + Math.max(0, Math.min(w - 1, x + k))];
      tmp[y * w + x] = s * inv;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) s += tmp[Math.max(0, Math.min(h - 1, y + k)) * w + x];
      out[y * w + x] = s * inv;
    }
  }
  return out;
}

interface DynamicEntity {
  group: THREE.Group;
  mesh: THREE.Mesh;
  refl: THREE.Mesh;
  glow: THREE.Mesh;
  wake?: THREE.Mesh;
  baseScale: number;
  texKey: string;
}

export class SeaRenaissanceRenderer {
  private scene3 = new THREE.Scene();
  private cam3 = new THREE.PerspectiveCamera(34, SCENE_W / SCENE_H, 0.5, 200);
  private rt: THREE.WebGLRenderTarget;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;

  private worldMap: Uint8Array | null = null;
  private windCur: WindCurData | null = null;
  private liveWindSampler: (() => { windDir: number; windSpd: number; curDir: number; curSpd: number } | null) | null = null;
  private monthMinus1Provider: (() => number) | null = null;

  /** Provide live kernel wind/current (DG[0xCB1]/[0xCB2]) so particles and HUD match real ship physics. */
  setLiveWindSampler(fn: (() => { windDir: number; windSpd: number; curDir: number; curSpd: number } | null) | null): void {
    this.liveWindSampler = fn;
  }

  /** Provide kernel month-1 byte DG[0x533] (Apr..Sep = 3..8 selects summer wind table). */
  setMonthMinus1Provider(fn: (() => number) | null): void {
    this.monthMinus1Provider = fn;
  }
  private textures: Record<string, THREE.Texture> = {};
  private glowTex: THREE.CanvasTexture;

  private terrainMat: THREE.ShaderMaterial;
  private sdfTex: THREE.DataTexture;
  private sdfCenterX = -9999;
  private sdfCenterY = -9999;

  private playerEnt: DynamicEntity | null = null;
  private npcPool: DynamicEntity[] = [];
  private portPool: DynamicEntity[] = [];
  private previewTimeSlot: number | null = null;

  constructor() {
    this.rt = new THREE.WebGLRenderTarget(SCENE_W, SCENE_H, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    const dummy = new Uint8Array(GRID_N * GRID_N * 4);
    this.sdfTex = new THREE.DataTexture(dummy, GRID_N, GRID_N, THREE.RGBAFormat);
    this.sdfTex.minFilter = THREE.LinearFilter;
    this.sdfTex.magFilter = THREE.LinearFilter;
    this.sdfTex.wrapS = THREE.ClampToEdgeWrapping;
    this.sdfTex.wrapT = THREE.ClampToEdgeWrapping;

    const gc = document.createElement('canvas');
    gc.width = 64;
    gc.height = 64;
    const gctx = gc.getContext('2d')!;
    const grad = gctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 224, 148, 0.92)');
    grad.addColorStop(0.45, 'rgba(255, 168, 68, 0.32)');
    grad.addColorStop(1, 'rgba(255, 140, 40, 0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 64, 64);
    this.glowTex = new THREE.CanvasTexture(gc);

    this.terrainMat = new THREE.ShaderMaterial({
      uniforms: {
        tSdf: { value: this.sdfTex },
        uTime: { value: 0 },
        uWind: { value: new THREE.Vector2(-0.7, 0.35) },
        uTimeOfDay: { value: 0.1 },
        uShipPos: { value: new THREE.Vector2(0, 0) },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D tSdf;
        uniform float uTime, uTimeOfDay;
        uniform vec2 uWind, uShipPos;
        varying vec2 vUv;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = m * p * 2.04; a *= 0.5; }
          return v;
        }
        float ridgedFbm(vec2 p) {
          float v = 0.0, a = 0.5;
          mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
            v += a * n * n; p = m * p * 2.1; a *= 0.5;
          }
          return v;
        }
        float sampleWave(vec2 wp, float t) {
          float w = sin(dot(wp, vec2(0.95, 0.42)) + t * 1.45) * 0.35;
          w += sin(dot(wp, vec2(-0.68, 1.05)) + t * 1.15) * 0.25;
          w += vnoise(wp * 0.55 + uWind * t * 0.35) * 0.45;
          w += vnoise(wp * 1.35 - uWind * t * 0.55) * 0.25;
          return w;
        }
        float sampleElev(vec2 uv, vec2 wp) {
          vec4 s = texture2D(tSdf, uv);
          float sdf = (s.r - 0.5) * 24.0;
          float mtn = s.g;
          float landMask = smoothstep(-0.15, 0.65, sdf);
          float ridge = ridgedFbm(wp * 0.34 + 3.1) * (0.34 + mtn * 1.45);
          float detail = fbm(wp * 0.82 - 1.4) * 0.20;
          return landMask * (0.14 + smoothstep(0.0, 5.5, sdf) * 0.28 + mtn * 0.45 + ridge + detail);
        }

        void main() {
          vec2 wp = vWorldPos.xz;
          vec4 s = texture2D(tSdf, vUv);
          float rawSdf = (s.r - 0.5) * 24.0;
          float warp = (fbm(wp * 0.34 + 7.4) - 0.5) * 0.85 + (vnoise(wp * 1.1) - 0.5) * 0.22;
          float sdf = rawSdf + warp;
          float arid = s.b;
          float mtn = s.g;

          float dusk = smoothstep(0.22, 0.55, uTimeOfDay) * (1.0 - smoothstep(0.58, 0.92, uTimeOfDay));
          float night = smoothstep(0.55, 0.90, uTimeOfDay);
          vec3 sunCol = mix(vec3(1.06, 0.98, 0.86), vec3(1.20, 0.68, 0.38), dusk);
          sunCol = mix(sunCol, vec3(0.46, 0.60, 0.92), night);
          vec3 ambCol = mix(vec3(0.62, 0.72, 0.84), vec3(0.55, 0.42, 0.52), dusk);
          ambCol = mix(ambCol, vec3(0.20, 0.27, 0.46), night);
          vec3 lightDir = normalize(mix(
            mix(vec3(-0.55, 0.72, -0.42), vec3(-0.85, 0.26, -0.40), dusk),
            vec3(0.45, 0.55, -0.68), night
          ));

          vec2 gUv = fract(wp * 0.08);
          float lineX = 1.0 - smoothstep(0.0, 0.008, min(gUv.x, 1.0 - gUv.x));
          float lineY = 1.0 - smoothstep(0.0, 0.008, min(gUv.y, 1.0 - gUv.y));
          float rhumb = max(lineX, lineY) * smoothstep(-1.5, -5.0, sdf) * 0.07;

          float depthT = clamp(-sdf / 7.5, 0.0, 1.0);
          vec3 waterCol = mix(vec3(0.26, 0.68, 0.74), vec3(0.13, 0.46, 0.64), smoothstep(0.0, 0.22, depthT));
          waterCol = mix(waterCol, vec3(0.08, 0.28, 0.49), smoothstep(0.18, 0.55, depthT));
          waterCol = mix(waterCol, vec3(0.04, 0.14, 0.28), smoothstep(0.48, 1.0, depthT));

          float eps = 0.08;
          float h0 = sampleWave(wp, uTime);
          vec3 wN = normalize(vec3((h0 - sampleWave(wp + vec2(eps, 0.0), uTime)) * 1.45, 1.0, (h0 - sampleWave(wp + vec2(0.0, eps), uTime)) * 1.45));
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float ndl = max(dot(wN, lightDir), 0.0);
          float spec = pow(max(dot(wN, normalize(lightDir + viewDir)), 0.0), mix(42.0, 28.0, dusk));
          float fresnel = pow(1.0 - max(dot(wN, viewDir), 0.0), 3.4);

          waterCol = waterCol * (ambCol * 0.88 + sunCol * ndl * 0.48) + sunCol * spec * mix(0.68, 1.15, dusk);
          vec3 skyRefl = mix(vec3(0.54, 0.72, 0.90), vec3(0.88, 0.52, 0.38), dusk);
          skyRefl = mix(skyRefl, vec3(0.12, 0.20, 0.38), night);
          waterCol = mix(waterCol, skyRefl, fresnel * 0.36);

          float surfMask = smoothstep(-2.4, -0.02, sdf);
          float surfRing = smoothstep(0.66, 0.96, sin(sdf * 4.2 + uTime * 2.1 + fbm(wp * 0.6) * 2.8)) * smoothstep(-1.9, -0.1, sdf);
          float shoreEdge = (1.0 - smoothstep(-0.34, 0.06, sdf)) * smoothstep(-0.82, -0.14, sdf);
          float foamNoise = smoothstep(0.32, 0.72, vnoise(wp * 2.6 + vec2(uTime * 0.18, -uTime * 0.12)));
          float foam = clamp(surfRing * 0.42 * surfMask + shoreEdge * (0.45 + 0.55 * foamNoise), 0.0, 1.0);
          vec3 foamCol = mix(vec3(0.88, 0.95, 0.98), vec3(0.96, 0.78, 0.64), dusk * 0.7);
          foamCol = mix(foamCol, vec3(0.45, 0.58, 0.78), night * 0.75);
          waterCol = mix(waterCol, foamCol, foam * 0.76);
          waterCol += vec3(0.86, 0.72, 0.42) * rhumb * 1.4;

          float lGlowAmt = smoothstep(0.28, 0.78, uTimeOfDay);
          if (lGlowAmt > 0.01) {
            float dS = length(wp - uShipPos);
            float flick = 0.9 + 0.1 * sin(uTime * 7.0);
            waterCol += vec3(1.0, 0.68, 0.28) * exp(-dS * 0.55) * flick * lGlowAmt * 0.45;
          }

          float eStep = 1.0 / 128.0;
          float e0 = sampleElev(vUv, wp);
          vec3 lN = normalize(vec3((e0 - sampleElev(vUv + vec2(eStep, 0.0), wp + vec2(0.5, 0.0))) * 5.2, 1.0, (e0 - sampleElev(vUv + vec2(0.0, eStep), wp + vec2(0.0, 0.5))) * 5.2));
          float lNdl = max(dot(lN, lightDir), 0.0);

          float forest = smoothstep(0.46, 0.78, fbm(wp * 1.45 + 1.7));
          vec3 landCol = mix(vec3(0.30, 0.46, 0.22), vec3(0.17, 0.32, 0.15), forest * 0.85);
          landCol = mix(landCol, vec3(0.70, 0.54, 0.33), smoothstep(0.15, 0.85, arid) * 0.85);
          landCol = mix(vec3(0.82, 0.71, 0.48), landCol, smoothstep(0.08, 0.68, sdf));
          float rockMask = smoothstep(0.24, 0.72, mtn * 0.65 + (e0 - 0.52) * 0.92 + (fbm(wp * 1.8) - 0.5) * 0.22);
          vec3 mtnLow = vec3(0.32, 0.35, 0.22);
          vec3 mtnPeak = vec3(0.58, 0.50, 0.37);
          landCol = mix(landCol, mix(mtnLow, mtnPeak, smoothstep(0.42, 1.15, e0)), rockMask * 0.74);
          landCol *= mix(0.92, 1.08, vnoise(wp * 4.2));
          landCol = landCol * (ambCol * 0.78 + sunCol * (0.28 + 0.82 * lNdl));

          vec3 col = mix(waterCol, landCol, smoothstep(-0.08, 0.14, sdf));

          vec2 cloudUv = wp * 0.065 - uWind * uTime * 0.14;
          float cloud = smoothstep(0.46, 0.78, fbm(cloudUv + vec2(fbm(cloudUv * 1.4) * 0.35)));
          col *= mix(1.0, 0.74, cloud * (1.0 - night * 0.45));

          float distFog = smoothstep(18.0, 34.0, length(wp));
          vec3 fogCol = mix(vec3(0.72, 0.82, 0.92), vec3(0.84, 0.56, 0.40), dusk);
          fogCol = mix(fogCol, vec3(0.08, 0.13, 0.25), night);
          col = mix(col, fogCol, distFog * 0.55);

          // Warm antique-oil cartography tone finish (zero moiré weave)
          float stroke = (fbm(wp * 3.8 + vec2(0.0, vnoise(wp * 1.4))) - 0.5) * 0.04;
          vec3 oilTint = mix(vec3(1.04, 0.98, 0.88), vec3(0.95, 0.89, 0.82), night * 0.5);
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(lum), col, 0.94) * oilTint + stroke * 0.30;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_SIZE, PLANE_SIZE, 1, 1), this.terrainMat);
    ground.rotation.x = -Math.PI / 2;
    this.scene3.add(ground);

    const isMobileFast = typeof window !== 'undefined'
      && (window.matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 620);
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.rt.texture },
        uRes: { value: new THREE.Vector2(SCENE_W, SCENE_H) },
        uMobileFast: { value: isMobileFast ? 1.0 : 0.0 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tScene;
        uniform vec2 uRes;
        uniform float uMobileFast;
        varying vec2 vUv;
        void main() {
          vec2 texel = 1.0 / uRes;
          float r = smoothstep(0.18, 0.52, abs(vUv.y - 0.48)) * 3.6;
          vec3 col = texture2D(tScene, vUv).rgb;
          if (uMobileFast < 0.5 && r > 0.15) {
            vec2 taps[12];
            taps[0] = vec2(-0.326, -0.406); taps[1] = vec2(-0.840, -0.074);
            taps[2] = vec2(-0.696, 0.457);  taps[3] = vec2(-0.203, 0.621);
            taps[4] = vec2(0.962, -0.195);  taps[5] = vec2(0.473, -0.480);
            taps[6] = vec2(0.519, 0.767);   taps[7] = vec2(0.185, -0.893);
            taps[8] = vec2(0.507, 0.064);   taps[9] = vec2(0.896, 0.412);
            taps[10] = vec2(-0.322, -0.933); taps[11] = vec2(-0.792, -0.598);
            vec3 acc = col;
            for (int i = 0; i < 12; i++) acc += texture2D(tScene, clamp(vUv + taps[i] * texel * r, 0.0, 1.0)).rgb;
            col = acc / 13.0;
          }
          vec3 bloom = vec3(0.0);
          for (int i = -1; i <= 1; i++) {
            for (int j = -1; j <= 1; j++) {
              vec3 s = texture2D(tScene, clamp(vUv + vec2(float(i), float(j)) * texel * 5.0, 0.0, 1.0)).rgb;
              bloom += s * smoothstep(0.70, 1.05, dot(s, vec3(0.299, 0.587, 0.114)));
            }
          }
          col += (bloom / 9.0) * 0.24;
          col *= mix(0.80, 1.0, 1.0 - smoothstep(0.48, 0.98, length((vUv - 0.5) * vec2(1.06, 1.16))));
          col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
  }

  setPreviewTimeSlot(slot: number | null): void {
    this.previewTimeSlot = slot;
  }

  async preload(): Promise<void> {
    const loader = new THREE.TextureLoader();
    const loadTex = (url: string) =>
      new Promise<THREE.Texture | null>((resolve) => {
        loader.load(
          url,
          (t) => {
            t.colorSpace = THREE.SRGBColorSpace;
            t.minFilter = THREE.LinearMipmapLinearFilter;
            t.magFilter = THREE.LinearFilter;
            t.anisotropy = 4;
            resolve(t);
          },
          undefined,
          () => resolve(null),
        );
      });

    const [wmRes, wcRes] = await Promise.all([
      fetch('../data/worldmap_2160x1080.bin'),
      fetch('../data/windcur.json'),
    ]);
    if (wmRes.ok) this.worldMap = new Uint8Array(await wmRes.arrayBuffer());
    if (wcRes.ok) this.windCur = (await wcRes.json()) as WindCurData;

    await Promise.all(SEA_TEXTURE_KEYS.map(async (k) => {
      const t = await loadTex(`../assets/renaissance/sea/${k}.webp`);
      if (t) this.textures[k] = t;
    }));

    if (this.textures.ship_player) {
      this.playerEnt = this.createEntity(this.textures.ship_player, 'ship_player', 3.05, true);
      this.scene3.add(this.playerEnt.group);
    }
  }

  sampleWind(worldX2160: number, worldY1080: number): WindSample {
    if (this.liveWindSampler) {
      const live = this.liveWindSampler();
      if (live) {
        const wd = live.windDir & 7, cd = live.curDir & 7;
        return {
          windDir: wd, windSpd: Math.max(0, Math.min(7, live.windSpd)),
          curDir: cd, curSpd: Math.max(0, Math.min(7, live.curSpd)),
          windName: WIND_DIR_NAMES[wd] ?? '北',
          curName: live.curSpd > 0 ? `${WIND_DIR_NAMES[cd] ?? ''}流` : '無明顯洋流',
        };
      }
    }
    if (!this.windCur) return { windDir: 0, windSpd: 1, curDir: 0, curSpd: 0, windName: '北', curName: '無' };
    const wx = ((worldX2160 % WORLD_W) + WORLD_W) % WORLD_W;
    const wy = Math.max(0, Math.min(WORLD_H - 1, worldY1080));
    if (this.windCur.layout === 'windcur-3x30x15' && this.windCur.winterWind && this.windCur.summerWind && this.windCur.current) {
      const gx = Math.min(29, Math.floor((wx / WORLD_W) * 30));
      const gy = Math.min(14, Math.floor((wy / WORLD_H) * 15));
      const mm = this.monthMinus1Provider ? this.monthMinus1Provider() : 6; // DG[0x533] month-1 (Apr..Sep = 3..8)
      const useSummer = mm >= 3 && mm <= 8;
      const wc = (useSummer ? this.windCur.summerWind : this.windCur.winterWind)[gy]?.[gx] ?? [0, 1];
      const cc = this.windCur.current[gy]?.[gx] ?? [0, 0];
      const wd = wc[0] & 7, cd = cc[0] & 7;
      return {
        windDir: wd, windSpd: wc[1] & 7,
        curDir: cd, curSpd: cc[1] & 7,
        windName: WIND_DIR_NAMES[wd] ?? '北',
        curName: cc[1] > 0 ? `${WIND_DIR_NAMES[cd] ?? ''}流` : '無明顯洋流',
      };
    }
    if (!this.windCur.grid) return { windDir: 0, windSpd: 1, curDir: 0, curSpd: 0, windName: '北', curName: '無' };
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

  private wrapDx(a: number, b: number): number {
    let d = a - b;
    if (d > WORLD_W / 2) d -= WORLD_W;
    if (d < -WORLD_W / 2) d += WORLD_W;
    return d;
  }

  private sampleTerrain(mx: number, my: number): number {
    if (!this.worldMap || my < 0 || my >= WORLD_H) return 0;
    const wx = ((Math.floor(mx) % WORLD_W) + WORLD_W) % WORLD_W;
    return this.worldMap[Math.floor(my) * WORLD_W + wx] ?? 0;
  }

  private rebuildSdf(cx: number, cy: number): void {
    this.sdfCenterX = cx;
    this.sdfCenterY = cy;
    const half = GRID_N / 2;
    const isLand = new Uint8Array(GRID_N * GRID_N);
    const isWater = new Uint8Array(GRID_N * GRID_N);
    const mtnRaw = new Float32Array(GRID_N * GRID_N);
    const aridRaw = new Float32Array(GRID_N * GRID_N);

    for (let gy = 0; gy < GRID_N; gy++) {
      const wy = Math.round(cy + (half - 1 - gy));
      for (let gx = 0; gx < GRID_N; gx++) {
        const wx = Math.round(cx + (gx - half));
        const t = this.sampleTerrain(wx, wy);
        const idx = gy * GRID_N + gx;
        if (t >= 2) {
          isLand[idx] = 1;
          if (t === 4) mtnRaw[idx] = 1;
          if (t === 3) aridRaw[idx] = 1;
        } else {
          isWater[idx] = 1;
        }
      }
    }

    const dToLand = edt2d(isLand, GRID_N, GRID_N);
    const dToWater = edt2d(isWater, GRID_N, GRID_N);
    const mtnBlur = blur2d(mtnRaw, GRID_N, GRID_N, 2);
    const aridBlur = blur2d(aridRaw, GRID_N, GRID_N, 2);

    const data = this.sdfTex.image.data as Uint8Array;
    for (let i = 0; i < GRID_N * GRID_N; i++) {
      const sdf = dToWater[i] - dToLand[i];
      data[i * 4 + 0] = Math.round(Math.max(0, Math.min(1, sdf / 24 + 0.5)) * 255);
      data[i * 4 + 1] = Math.round(Math.min(1, mtnBlur[i] * 1.65 + Math.max(0, Math.min(0.42, (sdf - 4.5) * 0.045))) * 255);
      data[i * 4 + 2] = Math.round(Math.min(1, aridBlur[i] * 1.4) * 255);
      data[i * 4 + 3] = 255;
    }
    this.sdfTex.needsUpdate = true;

    const w = this.sampleWind(cx, cy);
    const vec = WIND_VECS[w.windDir] ?? [-0.7, 0.3];
    this.terrainMat.uniforms.uWind.value.set(vec[0], vec[1]);
  }

  private textureAspect(tex: THREE.Texture): number {
    const img = tex.image as HTMLImageElement | undefined;
    return img && img.height > 0 ? img.width / img.height : 1.0;
  }

  private applyEntityTex(ent: DynamicEntity, key: string, tex: THREE.Texture, flipX: boolean, isShip: boolean): void {
    const aspect = this.textureAspect(tex);
    const h = ent.baseScale;
    const w = h * aspect;
    if (ent.texKey !== key) {
      ent.texKey = key;
      const mm = ent.mesh.material as THREE.MeshBasicMaterial;
      mm.map = tex;
      mm.needsUpdate = true;
      const rm = ent.refl.material as THREE.MeshBasicMaterial;
      rm.map = tex;
      rm.needsUpdate = true;
    }
    ent.mesh.scale.set(flipX ? -w : w, h, 1);
    ent.mesh.position.y = h * (isShip ? 0.44 : 0.46);
    ent.refl.scale.set(flipX ? -w : w, -h * 0.6, 1);
    ent.refl.position.y = -h * 0.18;
  }

  private createEntity(tex: THREE.Texture, texKey: string, scale: number, isShip: boolean): DynamicEntity {
    const group = new THREE.Group();
    const aspect = this.textureAspect(tex);
    const h = scale;
    const w = h * aspect;

    // Unit plane scaled dynamically per texture natural aspect (prevents narrow N/S ships from stretching!)
    const geo = new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.10, side: THREE.DoubleSide }),
    );
    mesh.scale.set(w, h, 1);
    mesh.position.y = h * (isShip ? 0.44 : 0.46);
    group.add(mesh);

    const refl = new THREE.Mesh(
      geo.clone(),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: isShip ? 0.28 : 0.0, color: 0x6ea8c8, depthWrite: false, side: THREE.DoubleSide }),
    );
    refl.scale.set(w, -h * 0.6, 1);
    refl.position.y = -h * 0.18;
    refl.visible = isShip;
    group.add(refl);

    let wake: THREE.Mesh | undefined;
    if (isShip) {
      const wakeMat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform float uTime; varying vec2 vUv;
          void main() {
            float x = vUv.x; float y = abs(vUv.y - 0.5) * 2.0;
            float spread = (1.0 - x) * 0.72 + 0.10;
            float arm = smoothstep(0.20, 0.02, abs(y - spread)) * smoothstep(0.0, 0.82, x) * (1.0 - smoothstep(0.84, 1.0, x));
            gl_FragColor = vec4(0.86, 0.96, 1.0, arm * (0.65 + 0.35 * sin(x * 26.0 + uTime * 7.0)) * 0.50);
          }
        `,
      });
      wake = new THREE.Mesh(new THREE.PlaneGeometry(h * 1.9, h * 0.82), wakeMat);
      wake.rotation.x = -Math.PI / 2;
      wake.position.set(-h * 0.45, 0.04, 0);
      group.add(wake);
    }

    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(isShip ? 1.85 : 1.7, isShip ? 1.85 : 1.7),
      new THREE.MeshBasicMaterial({ map: this.glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }),
    );
    glow.position.y = h * (isShip ? 0.58 : 0.42);
    group.add(glow);

    return { group, mesh, refl, glow, wake, baseScale: scale, texKey };
  }

  private ensurePool(pool: DynamicEntity[], count: number, tex: THREE.Texture, texKey: string, scale: number, isShip: boolean): void {
    while (pool.length < count) {
      const e = this.createEntity(tex, texKey, scale, isShip);
      pool.push(e);
      this.scene3.add(e.group);
    }
    for (let i = 0; i < pool.length; i++) pool[i].group.visible = i < count;
  }

  render(
    glRenderer: THREE.WebGLRenderer,
    snap: ModelSnapshot,
    sea: SeaSnapshot,
    timeSec: number,
    _dt: number,
    isSplit: boolean,
  ): PortScreenLabel[] {
    // Recompute SDF only when ship drifts > 6 worldmap cells from window center
    if (
      Math.abs(this.wrapDx(sea.playerX, this.sdfCenterX)) > 6
      || Math.abs(sea.playerY - this.sdfCenterY) > 6
    ) {
      this.rebuildSdf(sea.playerX, sea.playerY);
    }

    const effectiveSlot = this.previewTimeSlot ?? snap.hud.timeSlot;
    const mood = timeFromSlot(effectiveSlot).mood;
    const dusk = Math.max(0, Math.min(1, (mood - 0.05) / 0.4)) * (1 - Math.max(0, Math.min(1, (mood - 0.5) / 0.35)));
    const night = Math.max(0, Math.min(1, (mood - 0.45) / 0.4));

    const pwx = this.wrapDx(sea.playerX, this.sdfCenterX) * CELL_UNIT;
    const pwz = (sea.playerY - this.sdfCenterY) * CELL_UNIT;

    // Position camera tracking player (shift right in Split View so fleet centers in left 0..640 half!)
    const yaw = Math.sin(timeSec * 0.14) * 0.03;
    const lookX = pwx + (isSplit ? 6.2 : 0.6);
    const lookZ = pwz - 0.4;
    this.cam3.position.set(lookX + Math.sin(yaw) * 23.5, 16.8, lookZ + Math.cos(yaw) * 23.5);
    this.cam3.lookAt(lookX, 0.3, lookZ);

    this.terrainMat.uniforms.uTime.value = timeSec;
    this.terrainMat.uniforms.uTimeOfDay.value = mood;
    this.terrainMat.uniforms.uShipPos.value.set(pwx, pwz);

    const tintR = 1.0 - night * 0.45 + dusk * 0.10;
    const tintG = 1.0 - night * 0.38 - dusk * 0.08;
    const tintB = 1.0 - night * 0.10 - dusk * 0.22;
    const glowOp = Math.min(0.62, Math.max(0, (mood - 0.28) * 1.1));

    // Player flagship (uses 5-directional headings or iconic hull sprite with natural aspect ratio)
    if (this.playerEnt) {
      const pick = resolveSeaShipSprite(sea.flagshipType, false, sea.heading);
      const tex = this.textures[pick.key] ?? this.textures.ship_player;
      if (tex) this.applyEntityTex(this.playerEnt, pick.key, tex, pick.flipX, true);
      this.playerEnt.group.position.set(pwx, 0.06 + Math.sin(timeSec * 2.2) * 0.08, pwz);
      this.playerEnt.mesh.rotation.y = yaw;
      this.playerEnt.refl.rotation.y = yaw;
      this.playerEnt.mesh.rotation.z = Math.sin(timeSec * 1.8) * 0.03;
      (this.playerEnt.mesh.material as THREE.MeshBasicMaterial).color.setRGB(tintR, tintG, tintB);
      this.playerEnt.glow.rotation.y = yaw;
      (this.playerEnt.glow.material as THREE.MeshBasicMaterial).opacity = glowOp;
      if (this.playerEnt.wake) {
        (this.playerEnt.wake.material as THREE.ShaderMaterial).uniforms.uTime.value = timeSec;
        this.playerEnt.wake.scale.x = pick.flipX ? -1 : 1;
        this.playerEnt.wake.position.x = pick.flipX ? 1.5 : -1.5;
      }
    }

    // Dynamic NPC fleets (cultural merchant hulls, iconic warships, and 5-heading corsairs)
    const visibleNpcs = sea.npcFleets.filter((f) => {
      const dx = Math.abs(this.wrapDx(f.x, this.sdfCenterX));
      const dy = Math.abs(f.y - this.sdfCenterY);
      return dx < 50 && dy < 40;
    });
    const npcTex = this.textures.ship_enemy ?? this.textures.ship_player;
    const regionHint = sea.nearbyPorts[0]?.cultureRegion ?? snap.hud.cultureRegion;
    if (npcTex) {
      this.ensurePool(this.npcPool, visibleNpcs.length, npcTex, 'ship_enemy', 2.85, true);
      visibleNpcs.forEach((f, i) => {
        const e = this.npcPool[i];
        const fx = this.wrapDx(f.x, this.sdfCenterX) * CELL_UNIT;
        const fz = (f.y - this.sdfCenterY) * CELL_UNIT;
        const pick = resolveSeaShipSprite(f.shipType, f.isHostile, f.heading, f.type, regionHint);
        const tex = this.textures[pick.key] ?? npcTex;
        this.applyEntityTex(e, pick.key, tex, pick.flipX, true);
        e.group.position.set(fx, 0.06 + Math.sin(timeSec * 2.1 + f.idx) * 0.08, fz);
        e.mesh.rotation.y = yaw;
        e.refl.rotation.y = yaw;
        (e.mesh.material as THREE.MeshBasicMaterial).color.setRGB(tintR, tintG, tintB);
        if (e.wake) {
          (e.wake.material as THREE.ShaderMaterial).uniforms.uTime.value = timeSec;
          e.wake.scale.x = pick.flipX ? -1 : 1;
          e.wake.position.x = pick.flipX ? 1.3 : -1.3;
        }
      });
    }

    // Only discovered ports get port icons + name banners on the oil sea (kernel 1FD9:008B tests +0x15 bit 0x10)
    const labels: PortScreenLabel[] = [];
    const visiblePorts = sea.nearbyPorts.filter((p) => {
      if (p.isDiscovered === false) return false;
      const dx = Math.abs(this.wrapDx(p.x, this.sdfCenterX));
      const dy = Math.abs(p.y - this.sdfCenterY);
      return dx < 54 && dy < 44;
    });
    const defPortTex = this.textures.port_europe ?? this.textures.port_india;
    if (defPortTex) {
      this.ensurePool(this.portPool, visiblePorts.length, defPortTex, 'port_europe', 2.45, false);
      visiblePorts.forEach((p, i) => {
        const e = this.portPool[i];
        const px = this.wrapDx(p.x, this.sdfCenterX) * CELL_UNIT;
        const pz = (p.y - this.sdfCenterY) * CELL_UNIT;
        const pKey = PORT_ICON_KEYS[p.cultureRegion] ?? 'port_europe';
        const pTex = this.textures[pKey] ?? defPortTex;
        this.applyEntityTex(e, pKey, pTex, false, false);
        (e.mesh.material as THREE.MeshBasicMaterial).color.setRGB(tintR, tintG, tintB);
        e.group.position.set(px, 0.25, pz);
        e.mesh.rotation.y = yaw;
        e.glow.rotation.y = yaw;
        (e.glow.material as THREE.MeshBasicMaterial).opacity = glowOp;

        const proj = new THREE.Vector3(px, 1.95, pz).project(this.cam3);
        const sx = (proj.x * 0.5 + 0.5) * SCENE_W;
        const sy = (-proj.y * 0.5 + 0.5) * SCENE_H;
        const maxSX = isSplit ? 580 : 1220;
        const visible = proj.z < 1 && sx > 40 && sx < maxSX && sy > 80 && sy < 680;
        labels.push({ name: p.name, culture: p.cultureRegion, x: sx, y: sy, visible, id: p.id });
      });
    }

    const cDay = new THREE.Color(0x9ec0d8);
    const cDusk = new THREE.Color(0xc88058);
    const cNight = new THREE.Color(0x111a30);
    glRenderer.setClearColor(cDay.clone().lerp(cDusk, dusk).lerp(cNight, night), 1);

    glRenderer.setRenderTarget(this.rt);
    glRenderer.render(this.scene3, this.cam3);
    glRenderer.setRenderTarget(null);
    glRenderer.render(this.postScene, this.postCam);

    return labels;
  }
}
