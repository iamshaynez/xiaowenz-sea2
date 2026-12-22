/**
 * 方案一：1080p 真 HD-2D 航海舞台（GPU SDF 連續曲線海岸 + 3D 光影移軸景深）
 *
 * Strictly zero crude 3D meshes — uses:
 *  - Exact 1994 WORLDMAP.LZW (`worldmap_2160x1080.bin`) converted in real time
 *    to a 128x128 Euclidean Signed Distance Field (SDF) + elevation/biome map
 *  - Perspective camera tilted ~43° over a continuous GPU shader ocean/terrain plane:
 *      * Domain-warped organic coastlines (ZERO diamond staircases!)
 *      * 4-layer depth ocean gradient + 3-ring rolling coastal surf & shore foam
 *      * 4-octave normal-mapped ocean glints catching dynamic sun/moonlight
 *      * 3D normal-mapped mountain ridges, forests & sandy beaches
 *      * Drifting volumetric cloud shadows moving along real WINDCUR.DAT vector
 *  - 2.5D upright ship & miniature port landmark billboards with wavy water
 *    reflections, animated V-wakes, and warm dusk/night deck lantern glow
 *  - Offscreen WebGLRenderTarget -> 12-tap Poisson Tilt-Shift DoF + bloom + vignette
 */
import * as THREE from 'three';

const WORLD_W = 2160;
const WORLD_H = 1080;
const GRID_N = 128;
const CELL_UNIT = 0.5;
const PLANE_SIZE = GRID_N * CELL_UNIT; // 64 x 64 world units

interface PortRecord {
  index: number;
  name: string;
  culture: number;
  rawX2: number;
  rawY2: number;
}

interface WindCurData {
  cols: number;
  rows: number;
  grid: Array<Array<[number, number, number, number]>>;
}

export interface PortScreenLabel {
  name: string;
  x: number;
  y: number;
  visible: boolean;
  culture: number;
}

export type SeaLocationId = 'kochi' | 'lisbon';

const LOCATIONS: Record<SeaLocationId, { cx: number; cy: number; label: string; ships: Array<{ dx: number; dy: number; key: string; flip: boolean; scale: number; isPlayer: boolean }> }> = {
  kochi: {
    cx: 625,
    cy: 562,
    label: '柯欽・印度西岸',
    ships: [
      { dx: -1.5, dy: 0.2, key: 'ship_player_e', flip: false, scale: 2.8, isPlayer: true },
      { dx: -5.2, dy: 2.6, key: 'ship_player_ne', flip: false, scale: 2.35, isPlayer: true },
      { dx: -10.5, dy: -4.2, key: 'ship_enemy', flip: false, scale: 2.5, isPlayer: false },
    ],
  },
  lisbon: {
    cx: 112,
    cy: 360,
    label: '里斯本・伊比利亞',
    ships: [
      { dx: -2.0, dy: 0.5, key: 'ship_player_ne', flip: false, scale: 2.8, isPlayer: true },
      { dx: -6.0, dy: 3.1, key: 'ship_player_e', flip: false, scale: 2.35, isPlayer: true },
      { dx: -11.5, dy: -5.0, key: 'ship_enemy', flip: false, scale: 2.45, isPlayer: false },
    ],
  },
};

const WIND_VECS: Array<[number, number]> = [
  [0, -1], [0.7, -0.7], [1, 0], [0.7, 0.7],
  [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7],
];

// Exact Felzenszwalb-Huttenlocher 1D squared Euclidean Distance Transform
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

  // Pass 1: columns
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      f[y] = mask[y * w + x] ? 0 : INF;
    }
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  // Pass 2: rows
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
      for (let k = -radius; k <= radius; k++) {
        const xx = Math.max(0, Math.min(w - 1, x + k));
        s += src[y * w + xx];
      }
      tmp[y * w + x] = s * inv;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = Math.max(0, Math.min(h - 1, y + k));
        s += tmp[yy * w + x];
      }
      out[y * w + x] = s * inv;
    }
  }
  return out;
}

interface BillboardEntity {
  group: THREE.Group;
  mesh: THREE.Mesh;
  refl: THREE.Mesh;
  glow: THREE.Mesh;
  wake?: THREE.Mesh;
  baseX: number;
  baseZ: number;
  baseY: number;
  phase: number;
  isShip: boolean;
  isPlayer: boolean;
}

export class HD2DSeaDemo {
  private renderer: THREE.WebGLRenderer;
  private width = 1280;
  private height = 720;

  private scene3 = new THREE.Scene();
  private cam3 = new THREE.PerspectiveCamera(34, 16 / 9, 0.5, 200);
  private rt: THREE.WebGLRenderTarget;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;

  private worldMap: Uint8Array | null = null;
  private windCur: WindCurData | null = null;
  private ports: PortRecord[] = [];
  private textures: Record<string, THREE.Texture> = {};

  private terrainMat: THREE.ShaderMaterial;
  private sdfTex: THREE.DataTexture;
  private entities: BillboardEntity[] = [];
  private portMarkers: Array<{ name: string; culture: number; pos: THREE.Vector3 }> = [];

  private location: SeaLocationId = 'kochi';
  private style: 'plan1' | 'plan2' = 'plan1';
  private centerX = LOCATIONS.kochi.cx;
  private centerY = LOCATIONS.kochi.cy;
  private timeOfDay = 0.08; // 0=bright morning/noon, 0.68=golden dusk, 1.0=moonlit night
  private dofEnabled = true;
  private yawOffset = 0;
  private zoomOffset = 0;
  private ready = false;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.rt = new THREE.WebGLRenderTarget(1280, 720, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    const dummy = new Uint8Array(GRID_N * GRID_N * 4);
    this.sdfTex = new THREE.DataTexture(dummy, GRID_N, GRID_N, THREE.RGBAFormat);
    this.sdfTex.minFilter = THREE.LinearFilter;
    this.sdfTex.magFilter = THREE.LinearFilter;
    this.sdfTex.wrapS = THREE.ClampToEdgeWrapping;
    this.sdfTex.wrapT = THREE.ClampToEdgeWrapping;

    this.terrainMat = new THREE.ShaderMaterial({
      uniforms: {
        tSdf: { value: this.sdfTex },
        uTime: { value: 0 },
        uOilStyle: { value: 0.0 },
        uWind: { value: new THREE.Vector2(-0.7, 0.35) },
        uTimeOfDay: { value: this.timeOfDay },
        uSunDir: { value: new THREE.Vector3(-0.6, 0.65, -0.45).normalize() },
        uShipPos0: { value: new THREE.Vector2(0, 0) },
        uShipPos1: { value: new THREE.Vector2(0, 0) },
        uPortLight0: { value: new THREE.Vector3(999, 999, 0) },
        uPortLight1: { value: new THREE.Vector3(999, 999, 0) },
        uPortLight2: { value: new THREE.Vector3(999, 999, 0) },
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
        uniform float uTime, uTimeOfDay, uOilStyle;
        uniform vec2 uWind, uShipPos0, uShipPos1;
        uniform vec3 uSunDir, uPortLight0, uPortLight1, uPortLight2;
        varying vec2 vUv;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * vnoise(p);
            p = m * p * 2.04;
            a *= 0.5;
          }
          return v;
        }
        float ridgedFbm(vec2 p) {
          float v = 0.0, a = 0.5;
          mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
            v += a * n * n;
            p = m * p * 2.1;
            a *= 0.5;
          }
          return v;
        }

        float sampleWave(vec2 wp, float t) {
          float w = 0.0;
          w += sin(dot(wp, vec2(0.95, 0.42)) + t * 1.45) * 0.35;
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
          float ridge = ridgedFbm(wp * 0.22 + 3.1) * (0.28 + mtn * 1.55);
          float micro = fbm(wp * 0.65) * 0.14;
          return landMask * (0.15 + smoothstep(0.0, 5.0, sdf) * 0.35 + mtn * 1.25 + ridge + micro);
        }

        void main() {
          vec2 wp = vWorldPos.xz;
          vec4 s = texture2D(tSdf, vUv);
          // Flip V so worldmap y=0 is North (-Z)
          float rawSdf = (s.r - 0.5) * 24.0;
          // Organic domain warp eliminates ALL coarse grid staircases while staying faithful to 1994 coast!
          float warp = (fbm(wp * 0.34 + 7.4) - 0.5) * 0.85 + (vnoise(wp * 1.1) - 0.5) * 0.22;
          float sdf = rawSdf + warp;
          float arid = s.b;
          float mtn = s.g;

          // Day / Dusk / Night palette ramps
          float dusk = smoothstep(0.25, 0.68, uTimeOfDay) * (1.0 - smoothstep(0.68, 1.0, uTimeOfDay));
          float night = smoothstep(0.62, 0.98, uTimeOfDay);
          vec3 sunCol = mix(vec3(1.06, 0.98, 0.86), vec3(1.22, 0.68, 0.38), dusk);
          sunCol = mix(sunCol, vec3(0.46, 0.60, 0.92), night);
          vec3 ambCol = mix(vec3(0.62, 0.72, 0.84), vec3(0.55, 0.42, 0.52), dusk);
          ambCol = mix(ambCol, vec3(0.18, 0.25, 0.44), night);
          vec3 lightDir = normalize(mix(
            mix(vec3(-0.55, 0.72, -0.42), vec3(-0.85, 0.26, -0.40), dusk),
            vec3(0.45, 0.55, -0.68),
            night
          ));

          // Subtle antique cartographic rhumb lines over deep ocean
          float rhumb = 0.0;
          vec2 gUv = fract(wp * 0.08);
          float lineX = 1.0 - smoothstep(0.0, 0.008, min(gUv.x, 1.0 - gUv.x));
          float lineY = 1.0 - smoothstep(0.0, 0.008, min(gUv.y, 1.0 - gUv.y));
          rhumb = max(lineX, lineY) * smoothstep(-1.5, -5.0, sdf) * 0.07;

          // --- Ocean shading ---
          float depthT = clamp(-sdf / 7.5, 0.0, 1.0);
          vec3 cDeep = vec3(0.04, 0.14, 0.28);
          vec3 cMid = vec3(0.08, 0.28, 0.49);
          vec3 cShallow = vec3(0.13, 0.46, 0.64);
          vec3 cTurq = vec3(0.26, 0.68, 0.74);
          vec3 waterCol = mix(cTurq, cShallow, smoothstep(0.0, 0.22, depthT));
          waterCol = mix(waterCol, cMid, smoothstep(0.18, 0.55, depthT));
          waterCol = mix(waterCol, cDeep, smoothstep(0.48, 1.0, depthT));

          // Animated ocean wave normal via finite difference
          float eps = 0.08;
          float h0 = sampleWave(wp, uTime);
          float hx = sampleWave(wp + vec2(eps, 0.0), uTime);
          float hz = sampleWave(wp + vec2(0.0, eps), uTime);
          vec3 wN = normalize(vec3((h0 - hx) * 1.45, 1.0, (h0 - hz) * 1.45));
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 halfV = normalize(lightDir + viewDir);
          float ndl = max(dot(wN, lightDir), 0.0);
          float spec = pow(max(dot(wN, halfV), 0.0), mix(42.0, 28.0, dusk));
          float fresnel = pow(1.0 - max(dot(wN, viewDir), 0.0), 3.4);

          waterCol = waterCol * (ambCol * 0.88 + sunCol * ndl * 0.48) + sunCol * spec * mix(0.68, 1.15, dusk);
          vec3 skyRefl = mix(vec3(0.54, 0.72, 0.90), vec3(0.88, 0.52, 0.38), dusk);
          skyRefl = mix(skyRefl, vec3(0.12, 0.20, 0.38), night);
          waterCol = mix(waterCol, skyRefl, fresnel * 0.36);

          // 3-ring rolling coastal surf & delicate frothy white shore foam
          float surfMask = smoothstep(-2.4, -0.02, sdf);
          float wavePhase = sdf * 4.2 + uTime * 2.1 + fbm(wp * 0.6) * 2.8;
          float surfRing = smoothstep(0.66, 0.96, sin(wavePhase)) * smoothstep(-1.9, -0.1, sdf);
          float shoreEdge = (1.0 - smoothstep(-0.34, 0.06, sdf)) * smoothstep(-0.82, -0.14, sdf);
          float foamNoise = smoothstep(0.32, 0.72, vnoise(wp * 2.6 + vec2(uTime * 0.18, -uTime * 0.12)));
          float foam = clamp(surfRing * 0.42 * surfMask + shoreEdge * (0.45 + 0.55 * foamNoise), 0.0, 1.0);
          vec3 foamCol = mix(vec3(0.88, 0.95, 0.98), vec3(0.96, 0.78, 0.64), dusk * 0.7);
          foamCol = mix(foamCol, vec3(0.45, 0.58, 0.78), night * 0.75);
          waterCol = mix(waterCol, foamCol, foam * 0.76);
          waterCol += vec3(0.52, 0.74, 0.92) * rhumb;

          // Subtle turquoise caustic shimmer right along shallow bed
          float caust = smoothstep(0.52, 0.85, vnoise(wp * 1.9 + uTime * 0.35) * vnoise(wp * 2.3 - uTime * 0.25));
          waterCol += vec3(0.18, 0.42, 0.46) * caust * (1.0 - smoothstep(-1.8, -0.1, -sdf)) * surfMask * (1.0 - night * 0.7);

          // Soft ship lantern reflection shimmer on water at dusk/night
          float lGlowAmt = smoothstep(0.30, 0.82, uTimeOfDay);
          if (lGlowAmt > 0.01) {
            float dS0 = length(wp - uShipPos0);
            float dS1 = length(wp - uShipPos1);
            float flick = 0.9 + 0.1 * sin(uTime * 7.0);
            float sh = (exp(-dS0 * 0.48) + 0.7 * exp(-dS1 * 0.55)) * flick * (0.55 + 0.45 * wN.x);
            waterCol += vec3(1.0, 0.68, 0.28) * sh * lGlowAmt * 0.55;
          }

          // --- Land shading (painterly European map meets normal-mapped relief) ---
          float eStep = 1.0 / 128.0;
          float e0 = sampleElev(vUv, wp);
          float ex = sampleElev(vUv + vec2(eStep, 0.0), wp + vec2(0.5, 0.0));
          float ez = sampleElev(vUv + vec2(0.0, eStep), wp + vec2(0.0, 0.5));
          vec3 lN = normalize(vec3((e0 - ex) * 5.2, 1.0, (e0 - ez) * 5.2));
          float lNdl = max(dot(lN, lightDir), 0.0);

          vec3 sandCol = vec3(0.82, 0.71, 0.48);
          vec3 grassLow = vec3(0.30, 0.46, 0.22);
          vec3 grassHi = vec3(0.17, 0.32, 0.15);
          vec3 aridCol = vec3(0.70, 0.54, 0.33);
          vec3 rockCol = vec3(0.36, 0.31, 0.24);
          vec3 peakCol = vec3(0.58, 0.50, 0.39);

          float fTex = fbm(wp * 0.95);
          float forest = smoothstep(0.46, 0.78, fbm(wp * 1.45 + 1.7));
          vec3 landCol = mix(grassLow, grassHi, forest * 0.85);
          landCol = mix(landCol, aridCol, smoothstep(0.15, 0.85, arid) * (0.7 + 0.3 * fTex));
          landCol = mix(sandCol, landCol, smoothstep(0.08, 0.68, sdf));

          // Mountain relief rock & sunlit ridges (rich warm painterly stone, never chalky grey)
          float rockMask = smoothstep(0.28, 0.78, mtn + (e0 - 0.62) * 0.50);
          landCol = mix(landCol, mix(rockCol, peakCol, smoothstep(0.55, 1.35, e0)), rockMask * 0.80);

          // Tiny subtle forest tree-crown stippling on temperate lowlands
          float stipple = vnoise(wp * 4.2);
          landCol *= mix(0.92, 1.08, stipple);

          // Sun/ambient + subtle warm rim
          landCol = landCol * (ambCol * 0.78 + sunCol * (0.28 + 0.82 * lNdl));

          // Tiny warm port/village lantern pools along shore at dusk/night
          if (lGlowAmt > 0.01) {
            float pg = exp(-length(wp - uPortLight0.xy) * 0.42) * uPortLight0.z
                     + exp(-length(wp - uPortLight1.xy) * 0.42) * uPortLight1.z
                     + exp(-length(wp - uPortLight2.xy) * 0.42) * uPortLight2.z;
            landCol += vec3(1.0, 0.66, 0.28) * pg * lGlowAmt * 0.72;
          }

          // Smooth anti-aliased land/ocean blend (1px feather, zero jagged edge!)
          float landMix = smoothstep(-0.08, 0.14, sdf);
          vec3 col = mix(waterCol, landCol, landMix);

          // Drifting volumetric cumulus cloud shadows across BOTH ocean & land
          vec2 cloudUv = wp * 0.065 - uWind * uTime * 0.14;
          float cloud = smoothstep(0.46, 0.78, fbm(cloudUv + vec2(fbm(cloudUv * 1.4) * 0.35)));
          col *= mix(1.0, 0.72, cloud * (1.0 - night * 0.45));

          // Distance atmospheric horizon mist (warm golden at dusk, cool indigo at night)
          float distFog = smoothstep(18.0, 34.0, length(wp));
          vec3 fogCol = mix(vec3(0.72, 0.82, 0.92), vec3(0.84, 0.56, 0.40), dusk);
          fogCol = mix(fogCol, vec3(0.08, 0.13, 0.25), night);
          col = mix(col, fogCol, distFog * 0.58);

          // 方案二：16th-century Renaissance Oil / Parchment Cartography finish
          if (uOilStyle > 0.5) {
            float stroke = (fbm(wp * 3.8 + vec2(0.0, vnoise(wp * 1.4))) - 0.5) * 0.045;
            vec3 oilTint = mix(vec3(1.05, 0.98, 0.86), vec3(0.95, 0.89, 0.82), night * 0.5);
            float lum = dot(col, vec3(0.299, 0.587, 0.114));
            col = mix(vec3(lum), col, 0.93) * oilTint + stroke * 0.35;
            // Subtle gold antique rhumb line glow
            col += vec3(0.86, 0.72, 0.42) * rhumb * 1.65;
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_SIZE, PLANE_SIZE, 1, 1), this.terrainMat);
    ground.rotation.x = -Math.PI / 2;
    this.scene3.add(ground);

    // Tilt-Shift Bokeh DoF + subtle warm bloom + vignette post-processing pass
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.rt.texture },
        uRes: { value: new THREE.Vector2(1280, 720) },
        uDof: { value: 1.0 },
        uTimeOfDay: { value: this.timeOfDay },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tScene;
        uniform vec2 uRes;
        uniform float uDof, uTimeOfDay;
        varying vec2 vUv;

        void main() {
          vec2 texel = 1.0 / uRes;
          // Focus band around screen y = 0.48 (where the flagship & coast sit)
          float distY = abs(vUv.y - 0.48);
          float blurAmt = smoothstep(0.16, 0.52, distY) * uDof;
          float r = blurAmt * 4.2;

          vec3 col = texture2D(tScene, vUv).rgb;
          if (r > 0.15) {
            vec2 taps[12];
            taps[0] = vec2(-0.326, -0.406); taps[1] = vec2(-0.840, -0.074);
            taps[2] = vec2(-0.696, 0.457);  taps[3] = vec2(-0.203, 0.621);
            taps[4] = vec2(0.962, -0.195);  taps[5] = vec2(0.473, -0.480);
            taps[6] = vec2(0.519, 0.767);   taps[7] = vec2(0.185, -0.893);
            taps[8] = vec2(0.507, 0.064);   taps[9] = vec2(0.896, 0.412);
            taps[10] = vec2(-0.322, -0.933); taps[11] = vec2(-0.792, -0.598);
            vec3 acc = col;
            for (int i = 0; i < 12; i++) {
              acc += texture2D(tScene, clamp(vUv + taps[i] * texel * r, 0.0, 1.0)).rgb;
            }
            col = acc / 13.0;
          }

          // Subtle soft highlight bloom (catches sun glints & dusk lanterns)
          vec3 bloom = vec3(0.0);
          for (int i = -1; i <= 1; i++) {
            for (int j = -1; j <= 1; j++) {
              vec3 s = texture2D(tScene, clamp(vUv + vec2(float(i), float(j)) * texel * 5.0, 0.0, 1.0)).rgb;
              float lum = dot(s, vec3(0.299, 0.587, 0.114));
              bloom += s * smoothstep(0.68, 1.05, lum);
            }
          }
          col += (bloom / 9.0) * 0.28;

          // Subtle Renaissance cinematic vignette
          float vig = 1.0 - smoothstep(0.45, 0.96, length((vUv - 0.5) * vec2(1.08, 1.18)));
          col *= mix(0.76, 1.0, vig);

          // Gentle ACES-like filmic tone curve
          col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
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

    const [wmRes, wcRes, portsRes] = await Promise.all([
      fetch('../data/worldmap_2160x1080.bin'),
      fetch('../data/windcur.json'),
      fetch('../data/dos/ports_130.json'),
    ]);
    if (wmRes.ok) this.worldMap = new Uint8Array(await wmRes.arrayBuffer());
    if (wcRes.ok) this.windCur = (await wcRes.json()) as WindCurData;
    if (portsRes.ok) this.ports = (await portsRes.json()) as PortRecord[];

    const texKeys: Array<[string, string, boolean]> = [
      ['ship_player_e', '../assets/sprites/ship_player_e.png', false],
      ['ship_player_ne', '../assets/sprites/ship_player_ne.png', false],
      ['ship_enemy', '../assets/sprites/ship_enemy.png', false],
      ['iso_bldg_harbor', '../assets/lisbon/iso_bldg_harbor.png', false],
      ['iso_bldg_market', '../assets/lisbon/iso_bldg_market.png', false],
      ['iso_bldg_church', '../assets/lisbon/iso_bldg_church.png', false],
      ['oil_ship_player', '../assets/showcase/oil_ship_player.png', true],
      ['oil_ship_enemy', '../assets/showcase/oil_ship_enemy.png', true],
      ['oil_port_europe', '../assets/showcase/oil_port_europe.png', true],
      ['oil_port_india', '../assets/showcase/oil_port_india.png', true],
    ];
    await Promise.all(texKeys.map(async ([k, url, smooth]) => {
      const t = await loadTex(url);
      if (t) {
        if (!smooth) {
          t.minFilter = THREE.NearestFilter;
          t.magFilter = THREE.NearestFilter;
          t.generateMipmaps = false;
        }
        this.textures[k] = t;
      }
    }));

    this.setLocation('kochi');
    this.ready = true;
  }

  isReady(): boolean {
    return this.ready;
  }

  resize(w: number, h: number): void {
    this.width = w;
    this.height = h;
    this.cam3.aspect = w / Math.max(1, h);
    this.cam3.updateProjectionMatrix();
    this.rt.setSize(w, h);
    this.postMat.uniforms.uRes.value.set(w, h);
  }

  setLocation(loc: SeaLocationId): void {
    this.location = loc;
    this.centerX = LOCATIONS[loc].cx;
    this.centerY = LOCATIONS[loc].cy;
    this.rebuildSdfAndEntities();
  }

  setStyle(st: 'plan1' | 'plan2'): void {
    if (this.style === st) return;
    this.style = st;
    this.terrainMat.uniforms.uOilStyle.value = st === 'plan2' ? 1.0 : 0.0;
    this.rebuildSdfAndEntities();
  }

  setTimeOfDay(t: number): void {
    this.timeOfDay = Math.max(0, Math.min(1, t));
  }

  setDofEnabled(enabled: boolean): void {
    this.dofEnabled = enabled;
  }

  nudgeCamera(dyaw: number, dzoom: number): void {
    this.yawOffset = Math.max(-0.55, Math.min(0.55, this.yawOffset + dyaw));
    this.zoomOffset = Math.max(-5, Math.min(8, this.zoomOffset + dzoom));
  }

  private sampleTerrain(mx: number, my: number): number {
    if (!this.worldMap) return 0;
    if (my < 0 || my >= WORLD_H) return 0;
    const wx = ((Math.floor(mx) % WORLD_W) + WORLD_W) % WORLD_W;
    return this.worldMap[Math.floor(my) * WORLD_W + wx] ?? 0;
  }

  private rebuildSdfAndEntities(): void {
    // 1. Build 128x128 binary land/water masks centered on (centerX, centerY)
    const half = GRID_N / 2;
    const isLand = new Uint8Array(GRID_N * GRID_N);
    const isWater = new Uint8Array(GRID_N * GRID_N);
    const mtnRaw = new Float32Array(GRID_N * GRID_N);
    const aridRaw = new Float32Array(GRID_N * GRID_N);

    for (let gy = 0; gy < GRID_N; gy++) {
      // Plane UV v=1 is North (-Z), v=0 is South (+Z) -> DataTexture row 0 is v=0 (South)
      const wy = Math.round(this.centerY + (half - 1 - gy));
      for (let gx = 0; gx < GRID_N; gx++) {
        const wx = Math.round(this.centerX + (gx - half));
        const t = this.sampleTerrain(wx, wy);
        const idx = gy * GRID_N + gx;
        if (t >= 2) {
          isLand[idx] = 1;
          if (t === 4) mtnRaw[idx] = 1.0;
          if (t === 3) aridRaw[idx] = 1.0;
        } else {
          isWater[idx] = 1;
        }
      }
    }

    const dToLand = edt2d(isLand, GRID_N, GRID_N);
    const dToWater = edt2d(isWater, GRID_N, GRID_N);
    const mtnBlur = blur2d(mtnRaw, GRID_N, GRID_N, 3);
    const aridBlur = blur2d(aridRaw, GRID_N, GRID_N, 2);

    const data = this.sdfTex.image.data as Uint8Array;
    for (let i = 0; i < GRID_N * GRID_N; i++) {
      const sdf = dToWater[i] - dToLand[i]; // >0 inside land, <0 in ocean
      const nSdf = Math.max(0, Math.min(1, sdf / 24.0 + 0.5));
      // Add gentle natural inland mountain swell even away from raw '4' peaks
      const elev = Math.min(1, mtnBlur[i] * 2.1 + Math.max(0, Math.min(0.45, (sdf - 4) * 0.04)));
      data[i * 4 + 0] = Math.round(nSdf * 255);
      data[i * 4 + 1] = Math.round(elev * 255);
      data[i * 4 + 2] = Math.round(Math.min(1, aridBlur[i] * 1.4) * 255);
      data[i * 4 + 3] = 255;
    }
    this.sdfTex.needsUpdate = true;

    // Wind vector from WINDCUR.DAT
    if (this.windCur) {
      const wx = ((this.centerX % WORLD_W) + WORLD_W) % WORLD_W;
      const gx = Math.min(this.windCur.cols - 1, Math.floor((wx / WORLD_W) * this.windCur.cols));
      const gy = Math.min(this.windCur.rows - 1, Math.floor((this.centerY / WORLD_H) * this.windCur.rows));
      const cell = this.windCur.grid[gy]?.[gx] ?? [6, 1, 0, 0];
      const vec = WIND_VECS[cell[0] & 7] ?? [-0.7, 0.3];
      this.terrainMat.uniforms.uWind.value.set(vec[0], vec[1]);
    }

    // 2. Clear previous billboard entities
    for (const e of this.entities) this.scene3.remove(e.group);
    this.entities = [];
    this.portMarkers = [];

    // 3. Add ships for this preset (pixel sprites for plan1, oil-painted high-res ships for plan2)
    const cfg = LOCATIONS[this.location];
    cfg.ships.forEach((s, i) => {
      const desiredKey = this.style === 'plan2'
        ? (s.isPlayer ? 'oil_ship_player' : 'oil_ship_enemy')
        : s.key;
      const tex = this.textures[desiredKey] ?? this.textures[s.key];
      if (!tex) return;
      const sc = this.style === 'plan2' ? s.scale * 1.18 : s.scale;
      const ent = this.createBillboard(s.dx, s.dy, tex, sc, s.flip, true, s.isPlayer, i * 1.7);
      this.entities.push(ent);
      this.scene3.add(ent.group);
      if (i === 0) this.terrainMat.uniforms.uShipPos0.value.set(s.dx, s.dy);
      if (i === 1) this.terrainMat.uniforms.uShipPos1.value.set(s.dx, s.dy);
    });

    // 4. Add real nearby ports from ports_130.json
    const portLightUniforms = [
      this.terrainMat.uniforms.uPortLight0.value as THREE.Vector3,
      this.terrainMat.uniforms.uPortLight1.value as THREE.Vector3,
      this.terrainMat.uniforms.uPortLight2.value as THREE.Vector3,
    ];
    for (const u of portLightUniforms) u.set(999, 999, 0);

    let pIdx = 0;
    const nearby = this.ports.filter((p) => {
      if (!p.name) return false;
      let dx = p.rawX2 - this.centerX;
      if (dx > WORLD_W / 2) dx -= WORLD_W;
      if (dx < -WORLD_W / 2) dx += WORLD_W;
      const dy = p.rawY2 - this.centerY;
      return Math.abs(dx) < 34 && Math.abs(dy) < 26;
    });
    for (const p of nearby) {
      let dx = p.rawX2 - this.centerX;
      if (dx > WORLD_W / 2) dx -= WORLD_W;
      if (dx < -WORLD_W / 2) dx += WORLD_W;
      const dy = p.rawY2 - this.centerY;
      const wx = dx * CELL_UNIT;
      const wz = dy * CELL_UNIT;
      const bKey = this.style === 'plan2'
        ? (this.location === 'kochi' ? 'oil_port_india' : 'oil_port_europe')
        : (pIdx % 3 === 0 ? 'iso_bldg_harbor' : pIdx % 3 === 1 ? 'iso_bldg_market' : 'iso_bldg_church');
      const tex = this.textures[bKey] ?? this.textures.iso_bldg_harbor;
      if (tex) {
        const ent = this.createBillboard(wx, wz, tex, this.style === 'plan2' ? 2.75 : 2.35, false, false, false, pIdx);
        this.entities.push(ent);
        this.scene3.add(ent.group);
      }
      if (pIdx < 3) portLightUniforms[pIdx].set(wx, wz, 1.0);
      this.portMarkers.push({
        name: p.name,
        culture: p.culture,
        pos: new THREE.Vector3(wx, 1.85, wz),
      });
      pIdx++;
    }
  }

  private createBillboard(
    x: number,
    z: number,
    tex: THREE.Texture,
    scale: number,
    flip: boolean,
    isShip: boolean,
    isPlayer: boolean,
    phase: number,
  ): BillboardEntity {
    const group = new THREE.Group();
    group.position.set(x, isShip ? 0.06 : 0.25, z);

    const img = tex.image as HTMLImageElement | undefined;
    const aspect = img && img.height > 0 ? img.width / img.height : 1.1;
    const h = scale;
    const w = h * aspect;

    // Upright billboard sprite
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      alphaTest: 0.12,
      side: THREE.DoubleSide,
    });
    const geo = new THREE.PlaneGeometry(w, h);
    if (flip) {
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = h * 0.44;
    group.add(mesh);

    // Inverted translucent water reflection (for ships)
    const reflMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: isShip ? 0.30 : 0.0,
      color: isShip ? 0x6ea8c8 : 0x000000,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const refl = new THREE.Mesh(geo.clone(), reflMat);
    refl.scale.y = -0.62;
    refl.position.y = -h * 0.18;
    refl.visible = isShip;
    group.add(refl);

    // Animated V-shaped bow wake behind ships
    let wake: THREE.Mesh | undefined;
    if (isShip) {
      const wakeGeo = new THREE.PlaneGeometry(w * 2.1, h * 0.85);
      const wakeMat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform float uTime;
          varying vec2 vUv;
          void main() {
            float x = vUv.x; // 0 = rear tail, 1 = bow
            float y = abs(vUv.y - 0.5) * 2.0;
            float spread = (1.0 - x) * 0.72 + 0.10;
            float arm = smoothstep(0.20, 0.02, abs(y - spread)) * smoothstep(0.0, 0.82, x) * (1.0 - smoothstep(0.84, 1.0, x));
            float ripple = 0.65 + 0.35 * sin(x * 26.0 + uTime * 7.0);
            float a = arm * ripple * 0.52;
            gl_FragColor = vec4(0.86, 0.96, 1.0, a);
          }
        `,
      });
      wake = new THREE.Mesh(wakeGeo, wakeMat);
      wake.rotation.x = -Math.PI / 2;
      wake.position.set(-w * 0.55, 0.04, 0);
      group.add(wake);
    }

    // Soft warm lantern halo sprite (visible at dusk & night)
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 64;
    glowCanvas.height = 64;
    const gctx = glowCanvas.getContext('2d')!;
    const grad = gctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 224, 148, 0.95)');
    grad.addColorStop(0.45, 'rgba(255, 168, 68, 0.35)');
    grad.addColorStop(1, 'rgba(255, 140, 40, 0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 64, 64);
    const glowTex = new THREE.CanvasTexture(glowCanvas);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(isShip ? 1.85 : 1.7, isShip ? 1.85 : 1.7),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0,
      }),
    );
    glow.position.y = h * (isShip ? 0.58 : 0.42);
    group.add(glow);

    return { group, mesh, refl, glow, wake, baseX: x, baseZ: z, baseY: group.position.y, phase, isShip, isPlayer };
  }

  render(timeSec: number): PortScreenLabel[] {
    const dusk = Math.max(0, Math.min(1, (this.timeOfDay - 0.25) / 0.43)) * (1 - Math.max(0, Math.min(1, (this.timeOfDay - 0.68) / 0.32)));
    const night = Math.max(0, Math.min(1, (this.timeOfDay - 0.62) / 0.36));

    // Gently sway camera for cinematic breathing
    const dist = 25.5 + this.zoomOffset;
    const elev = 18.2 + this.zoomOffset * 0.5;
    const yaw = this.yawOffset + Math.sin(timeSec * 0.14) * 0.04;
    this.cam3.position.set(Math.sin(yaw) * dist, elev, Math.cos(yaw) * dist);
    this.cam3.lookAt(0.2, 0.4, -0.5);

    this.terrainMat.uniforms.uTime.value = timeSec;
    this.terrainMat.uniforms.uTimeOfDay.value = this.timeOfDay;

    // Update billboards (face camera yaw, bob gently on waves, tint by time-of-day)
    const tintR = 1.0 - night * 0.48 + dusk * 0.12;
    const tintG = 1.0 - night * 0.38 - dusk * 0.08;
    const tintB = 1.0 - night * 0.10 - dusk * 0.24;
    const glowOp = Math.min(0.60, Math.max(0, (this.timeOfDay - 0.38) * 1.05));

    for (const e of this.entities) {
      e.mesh.rotation.y = yaw;
      e.refl.rotation.y = yaw;
      e.glow.rotation.y = yaw;
      (e.mesh.material as THREE.MeshBasicMaterial).color.setRGB(tintR, tintG, tintB);
      (e.glow.material as THREE.MeshBasicMaterial).opacity = glowOp * (0.86 + 0.14 * Math.sin(timeSec * 6.5 + e.phase));
      if (e.isShip) {
        e.group.position.y = e.baseY + Math.sin(timeSec * 2.2 + e.phase) * 0.09;
        e.mesh.rotation.z = Math.sin(timeSec * 1.8 + e.phase) * 0.032;
        if (e.wake) (e.wake.material as THREE.ShaderMaterial).uniforms.uTime.value = timeSec;
      }
    }

    // Sky/horizon clear color matching time of day
    const clearDay = new THREE.Color(0x9ec0d8);
    const clearDusk = new THREE.Color(0xca8058);
    const clearNight = new THREE.Color(0x111a30);
    const clearCol = clearDay.clone().lerp(clearDusk, dusk).lerp(clearNight, night);
    this.renderer.setClearColor(clearCol, 1);

    // Render 3D scene -> RenderTarget -> Tilt-Shift DoF + Bloom + Vignette
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene3, this.cam3);
    this.renderer.setRenderTarget(null);

    this.postMat.uniforms.uDof.value = this.dofEnabled ? 1.0 : 0.0;
    this.postMat.uniforms.uTimeOfDay.value = this.timeOfDay;
    this.renderer.render(this.postScene, this.postCam);

    // Project port banners into normalized screen pixels
    const labels: PortScreenLabel[] = [];
    for (const pm of this.portMarkers) {
      const p = pm.pos.clone().project(this.cam3);
      const visible = p.z < 1 && p.x > -0.96 && p.x < 0.96 && p.y > -0.92 && p.y < 0.92;
      labels.push({
        name: pm.name,
        culture: pm.culture,
        visible,
        x: (p.x * 0.5 + 0.5) * this.width,
        y: (-p.y * 0.5 + 0.5) * this.height,
      });
    }
    return labels;
  }
}
