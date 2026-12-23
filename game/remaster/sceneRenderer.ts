/**
 * Native 1280x720 Renaissance Oil + Depth-based 2.5D Scene Renderer.
 *
 * Wired to ALL 34 Collector's Edition Depth-2.5D bundles (21 scenes + 13 towns)
 * via priority preload (`title`, `lisbon`, `harbor`) + non-blocking on-demand
 * LRU texture cache (max 14 resident bundles to stay lean on GPU memory):
 *   - 12-step Parallax Occlusion Mapping (POM) driven by mouse / gentle idle sway
 *   - Real-time 3D normal-mapped lighting across all 12 facilities, duel deck,
 *     story illustrations, and outdoor cultural towns
 *   - Subtle painterly atmospheric particles on `fxCanvas` (sunlit dust motes,
 *     hearth/forge embers, storm rain streaks, golden sea sparkles)
 *
 * ZERO game logic or guest RAM writes live here.
 */
import * as THREE from 'three';
import { OIL_CATALOG, type OilMode } from './assets';
import { timeFromSlot } from './model';

export const SCENE_W = 1280;
export const SCENE_H = 720;

const PINNED_KEYS = new Set(['title', 'lisbon', 'harbor']);
const IS_MOBILE = typeof window !== 'undefined'
  && (window.matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 620);
const MAX_CACHE_SIZE = IS_MOBILE ? 4 : 14;

interface OilBundle {
  color: THREE.Texture;
  depth: THREE.Texture;
  normal: THREE.Texture;
  aspect: number;
  mode: OilMode;
  lastUsedAt: number;
}

interface LightPreset {
  hPos: [number, number, number];
  lPos: [number, number, number];
  hasWater: boolean;
  waterZone: [number, number, number, number];
  particles: 'dust' | 'embers' | 'sparkle' | 'rain' | 'none';
}

const LIGHT_PRESETS: Record<string, LightPreset> = {
  harbor:                { hPos: [-0.22, 0.08, 0.48], lPos: [0.18, 0.04, 0.56], hasWater: true,  waterZone: [0.22, 0.92, 0.0, 0.46],  particles: 'sparkle' },
  market:                { hPos: [-0.14, 0.14, 0.48], lPos: [0.16, 0.10, 0.54], hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'dust' },
  tavern:                { hPos: [-0.18, 0.07, 0.48], lPos: [0.16, 0.08, 0.56], hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'embers' },
  shipyard:              { hPos: [0.26, 0.08, 0.50],  lPos: [-0.16, 0.05, 0.55], hasWater: true, waterZone: [0.46, 0.88, 0.05, 0.36], particles: 'embers' },
  inn:                   { hPos: [0.12, 0.08, 0.48],  lPos: [-0.14, 0.10, 0.54], hasWater: false, waterZone: [0, 0, 0, 0],            particles: 'embers' },
  guild:                 { hPos: [-0.08, 0.12, 0.50], lPos: [0.20, 0.09, 0.55], hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'dust' },
  palace:                { hPos: [0.06, 0.16, 0.52],  lPos: [-0.18, 0.12, 0.56], hasWater: false, waterZone: [0, 0, 0, 0],            particles: 'dust' },
  bank:                  { hPos: [-0.12, 0.11, 0.50], lPos: [0.22, 0.08, 0.54], hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'dust' },
  shop:                  { hPos: [-0.10, 0.10, 0.50], lPos: [0.18, 0.10, 0.54], hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'dust' },
  church:                { hPos: [0.18, 0.16, 0.54],  lPos: [-0.12, 0.10, 0.58], hasWater: false, waterZone: [0, 0, 0, 0],            particles: 'dust' },
  fortune_teller:        { hPos: [-0.06, 0.06, 0.46], lPos: [0.14, 0.12, 0.52], hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'embers' },
  npc_house:             { hPos: [0.14, 0.09, 0.48],  lPos: [-0.14, 0.08, 0.54], hasWater: false, waterZone: [0, 0, 0, 0],            particles: 'dust' },
  duel_deck:             { hPos: [0.0, 0.24, 0.56],   lPos: [-0.28, 0.08, 0.52], hasWater: true,  waterZone: [0.0, 1.0, 0.28, 0.62],  particles: 'none' },
  story_royal_audience:  { hPos: [0.0, 0.18, 0.54],   lPos: [0.24, 0.14, 0.56], hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'dust' },
  story_discovery_ruins: { hPos: [-0.10, 0.22, 0.58], lPos: [0.18, 0.14, 0.54], hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'dust' },
  story_banquet:         { hPos: [-0.05, 0.16, 0.50], lPos: [0.20, 0.14, 0.50], hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'embers' },
  story_storm_sea:       { hPos: [0.0, 0.20, 0.55],   lPos: [0.0, 0.10, 0.55],  hasWater: false, waterZone: [0, 0, 0, 0],             particles: 'rain' },
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
}

export class SceneRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene3 = new THREE.Scene();
  private cam3 = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private oilMat: THREE.ShaderMaterial;
  private quad: THREE.Mesh;
  private fx: CanvasRenderingContext2D;
  private fxCanvasEl: HTMLCanvasElement;
  private dummyColor: THREE.DataTexture;
  private loader = new THREE.TextureLoader();

  private oilBundles: Record<string, OilBundle> = {};
  private loadingKeys = new Set<string>();
  private lastReadyKey = 'title';

  private pointerX = 0;
  private pointerY = 0;
  private smoothPx = 0;
  private smoothPy = 0;
  private lastTimeSec = 0;
  private curW = SCENE_W;
  private curH = SCENE_H;
  private previewTimeSlot: number | null = null;
  private particles: Particle[] = [];

  constructor(glCanvas: HTMLCanvasElement, fxCanvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(SCENE_W, SCENE_H, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    glCanvas.width = SCENE_W;
    glCanvas.height = SCENE_H;
    fxCanvas.width = SCENE_W;
    fxCanvas.height = SCENE_H;

    this.fx = fxCanvas.getContext('2d')!;
    this.fxCanvasEl = fxCanvas;
    this.dummyColor = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    this.dummyColor.needsUpdate = true;

    for (let i = 0; i < 42; i++) {
      this.particles.push({
        x: Math.random() * SCENE_W,
        y: Math.random() * SCENE_H,
        vx: (Math.random() - 0.5) * 18,
        vy: -(8 + Math.random() * 20),
        size: 1.5 + Math.random() * 2.5,
        alpha: 0.25 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
      });
    }

    this.oilMat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.dummyColor },
        tDepth: { value: this.dummyColor },
        tNormal: { value: this.dummyColor },
        uMode: { value: 0 }, // 0=title, 1=town, 2=interior
        uTime: { value: 0 },
        uMood: { value: 0 },
        uPomSteps: { value: 12 },
        uParallax: { value: new THREE.Vector2(0, 0) },
        uAspect: { value: SCENE_W / SCENE_H },
        uTexAspect: { value: 16 / 9 },
        uSplitShift: { value: 0 },
        uLightH: { value: new THREE.Vector3(-0.18, 0.07, 0.48) },
        uLightL: { value: new THREE.Vector3(0.16, 0.08, 0.56) },
        uHasWater: { value: 0 },
        uWaterZone: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tColor, tDepth, tNormal;
        uniform int uMode;
        uniform float uTime, uMood, uAspect, uTexAspect, uSplitShift, uHasWater, uPomSteps;
        uniform vec2 uParallax;
        uniform vec3 uLightH, uLightL;
        uniform vec4 uWaterZone;
        varying vec2 vUv;

        vec2 coverUv(vec2 uv) {
          vec2 outUv = uv;
          if (uAspect > uTexAspect) {
            float s = uTexAspect / uAspect;
            outUv.y = (uv.y - 0.5) * s + 0.5;
          } else {
            float s = uAspect / uTexAspect;
            outUv.x = (uv.x - 0.5) * s + 0.5;
          }
          outUv.x = outUv.x + uSplitShift;
          return clamp(outUv, 0.002, 0.998);
        }

        vec2 pomUv(vec2 baseUv, vec2 dir, float strength) {
          float layers = max(1.0, uPomSteps);
          float layerDepth = 1.0 / layers;
          float curDepth = 0.0;
          vec2 deltaUv = dir * strength / layers;
          vec2 uv = baseUv;
          float mapDepth = 1.0 - texture2D(tDepth, uv).r;
          for (int i = 0; i < 12; i++) {
            if (float(i) >= uPomSteps || curDepth >= mapDepth) break;
            uv -= deltaUv;
            mapDepth = 1.0 - texture2D(tDepth, clamp(uv, 0.002, 0.998)).r;
            curDepth += layerDepth;
          }
          vec2 prevUv = uv + deltaUv;
          float afterD = mapDepth - curDepth;
          float beforeD = (1.0 - texture2D(tDepth, clamp(prevUv, 0.002, 0.998)).r) - curDepth + layerDepth;
          float w = clamp(afterD / max(0.0001, afterD - beforeD), 0.0, 1.0);
          return clamp(mix(uv, prevUv, w), 0.002, 0.998);
        }

        float waveHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float waveNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(waveHash(i), waveHash(i + vec2(1.0, 0.0)), f.x),
            mix(waveHash(i + vec2(0.0, 1.0)), waveHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        float oceanShimmer(vec2 uv, float t) {
          vec2 a = vec2(uv.x * 16.0 + t * 0.45, uv.y * 88.0 - t * 0.35);
          vec2 b = vec2(uv.x * 29.0 - t * 0.32, uv.y * 145.0 + t * 0.24);
          float n = waveNoise(a) * 0.6 + waveNoise(b) * 0.4;
          return smoothstep(0.68, 0.94, n);
        }

        void main() {
          vec2 baseUv = coverUv(vUv);
          float strength = (uMode == 0) ? 0.014 : (uMode == 1 ? 0.018 : 0.024);
          vec2 uv = pomUv(baseUv, uParallax, strength);
          vec3 albedo = texture2D(tColor, uv).rgb;
          float depth = texture2D(tDepth, uv).r;
          vec3 normal = normalize(texture2D(tNormal, uv).rgb * 2.0 - 1.0);

          float dusk = smoothstep(0.05, 0.45, uMood) * (1.0 - smoothstep(0.50, 0.85, uMood));
          float night = smoothstep(0.45, 0.85, uMood);
          float flick1 = 0.91 + 0.09 * sin(uTime * 7.8) + 0.03 * sin(uTime * 19.3);
          float flick2 = 0.93 + 0.07 * sin(uTime * 5.2 + 1.1);

          vec3 lit = albedo;
          if (uMode == 0) {
            float seaMask = smoothstep(0.36, 0.14, uv.y) * smoothstep(0.06, 0.24, dot(albedo, vec3(0.299, 0.587, 0.114)));
            float glint = oceanShimmer(uv, uTime * 1.15);
            lit += vec3(1.0, 0.86, 0.56) * glint * seaMask * 0.16;
            float sunSweep = exp(-pow((uv.x - 0.34 - sin(uTime * 0.18) * 0.03), 2.0) * 6.0) * smoothstep(0.25, 0.85, uv.y);
            lit += vec3(1.0, 0.82, 0.48) * sunSweep * 0.08;
          } else if (uMode == 1) {
            vec3 amb = mix(vec3(1.0, 0.99, 0.96), vec3(0.86, 0.62, 0.50), dusk);
            amb = mix(amb, vec3(0.26, 0.32, 0.52), night);
            vec3 sunDir = normalize(mix(vec3(-0.52, 0.64, 0.56), vec3(-0.84, 0.26, 0.48), dusk));
            vec3 sunCol = mix(vec3(0.16, 0.15, 0.12), vec3(0.38, 0.22, 0.12), dusk);
            sunCol = mix(sunCol, vec3(0.08, 0.14, 0.30), night);
            lit = albedo * (amb + sunCol * max(dot(normal, sunDir), 0.0) * 0.62);

            float waterArea = smoothstep(0.46, 0.12, uv.x) * smoothstep(0.34, 0.06, uv.y)
                            * smoothstep(0.06, 0.22, albedo.b)
                            * smoothstep(0.01, 0.12, albedo.b - albedo.r * 0.90);
            float wGlint = oceanShimmer(uv * vec2(1.15, 1.35), uTime * 1.4);
            lit += mix(vec3(0.92, 0.97, 1.0), vec3(1.0, 0.72, 0.40), dusk) * wGlint * waterArea * 0.20;

            float lAmt = clamp(uMood * 1.25, 0.0, 1.0);
            if (lAmt > 0.04) {
              vec2 lamps[5];
              lamps[0] = vec2(0.31, 0.36);
              lamps[1] = vec2(0.53, 0.38);
              lamps[2] = vec2(0.68, 0.44);
              lamps[3] = vec2(0.44, 0.52);
              lamps[4] = vec2(0.24, 0.26);
              float g = 0.0;
              for (int i = 0; i < 5; i++) {
                float d = length((uv - lamps[i]) * vec2(uAspect, 1.0));
                g += exp(-d * d * 26.0);
              }
              lit += vec3(1.0, 0.70, 0.28) * g * lAmt * flick1 * 0.72;
            }

            float cloud = smoothstep(0.36, 0.78, sin(uv.x * 5.8 + uTime * 0.14) * sin(uv.y * 4.8 - uTime * 0.08) * 0.5 + 0.5);
            lit *= mix(1.0, 0.90, cloud * (1.0 - night * 0.5));
          } else {
            vec3 surfPos = vec3((uv - 0.5) * vec2(uAspect, 1.0), depth * 0.65);
            vec3 amb = mix(vec3(0.97, 0.95, 0.92), vec3(0.74, 0.58, 0.52), dusk);
            amb = mix(amb, vec3(0.24, 0.28, 0.42), night);
            lit = albedo * amb;

            vec3 winDir = normalize(vec3(0.55, 0.48, 0.68));
            vec3 winCol = mix(vec3(0.30, 0.28, 0.23), vec3(0.48, 0.26, 0.14), dusk);
            winCol = mix(winCol, vec3(0.14, 0.22, 0.40), night);
            lit += albedo * winCol * max(dot(normal, winDir), 0.0) * 0.68;

            vec3 toH = vec3(uLightH.x * uAspect, uLightH.y, uLightH.z) - surfPos;
            float attH = 1.0 / (1.0 + dot(toH, toH) * 6.5);
            float ndlH = max(dot(normal, normalize(toH)), 0.0);
            float hBoost = mix(0.60, 1.85, night) * flick1;
            lit += albedo * vec3(1.42, 0.72, 0.24) * attH * (0.28 + 0.88 * ndlH) * hBoost;

            vec3 toL = vec3(uLightL.x * uAspect, uLightL.y, uLightL.z) - surfPos;
            float attL = 1.0 / (1.0 + dot(toL, toL) * 8.0);
            float ndlL = max(dot(normal, normalize(toL)), 0.0);
            lit += albedo * vec3(1.26, 0.90, 0.44) * attL * (0.28 + 0.80 * ndlL) * mix(0.42, 1.45, night) * flick2;

            vec3 viewDir = normalize(vec3(uParallax * 0.5, 1.0));
            float spec = pow(max(dot(normal, normalize(normalize(toH) + viewDir)), 0.0), 22.0);
            lit += vec3(1.0, 0.70, 0.32) * spec * attH * hBoost * 0.14;

            if (uHasWater > 0.5) {
              float inBox = step(uWaterZone.x, uv.x) * step(uv.x, uWaterZone.y)
                          * step(uWaterZone.z, uv.y) * step(uv.y, uWaterZone.w);
              float isBlue = smoothstep(0.14, 0.30, albedo.b)
                           * smoothstep(0.03, 0.14, max(albedo.b, albedo.g) - albedo.r);
              float wg = oceanShimmer(uv * vec2(1.2, 1.45), uTime * 1.5);
              lit += vec3(0.84, 0.96, 1.0) * wg * inBox * isBlue * 0.20;
            }

            float beamCoord = (uv.x - 0.54) + (uv.y - 0.66) * 0.62;
            float beam = exp(-beamCoord * beamCoord * 42.0) * smoothstep(0.18, 0.76, uv.y) * smoothstep(0.92, 0.48, uv.x);
            vec3 rayCol = mix(vec3(1.0, 0.90, 0.66), vec3(1.0, 0.64, 0.34), dusk);
            rayCol = mix(rayCol, vec3(0.45, 0.62, 0.95), night);
            lit += rayCol * beam * mix(0.10, 0.04, night) * smoothstep(0.15, 0.45, depth);
          }

          float vig = 1.0 - smoothstep(0.56, 0.99, length((vUv - 0.5) * vec2(1.02, 1.12)));
          lit *= mix(0.86, 1.0, vig);

          gl_FragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
        }
      `,
    });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.oilMat);
    this.scene3.add(this.quad);

    window.addEventListener('pointermove', (e) => {
      this.pointerX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      this.pointerY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    });
  }

  setPreviewTimeSlot(slot: number | null): void {
    this.previewTimeSlot = slot === null ? null : ((Math.round(slot) % 72) + 72) % 72;
  }

  private loadTex(url: string, srgb: boolean): Promise<THREE.Texture | null> {
    return new Promise((resolve) => {
      this.loader.load(
        url,
        (t) => {
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.minFilter = THREE.LinearFilter;
          t.magFilter = THREE.LinearFilter;
          t.generateMipmaps = false;
          resolve(t);
        },
        undefined,
        () => resolve(null),
      );
    });
  }

  private evictIfNeeded(): void {
    const keys = Object.keys(this.oilBundles);
    if (keys.length <= MAX_CACHE_SIZE) return;
    const candidates = keys
      .filter((k) => !PINNED_KEYS.has(k) && k !== this.lastReadyKey)
      .sort((a, b) => this.oilBundles[a].lastUsedAt - this.oilBundles[b].lastUsedAt);
    while (Object.keys(this.oilBundles).length > MAX_CACHE_SIZE && candidates.length > 0) {
      const victim = candidates.shift()!;
      const b = this.oilBundles[victim];
      if (!b) continue;
      b.color.dispose();
      if (b.depth !== this.dummyColor) b.depth.dispose();
      if (b.normal !== this.dummyColor) b.normal.dispose();
      delete this.oilBundles[victim];
    }
  }

  private async loadBundle(key: string): Promise<void> {
    const spec = OIL_CATALOG[key];
    if (!spec || key in this.oilBundles || this.loadingKeys.has(key)) return;
    this.loadingKeys.add(key);
    try {
      const [color, depth, normal] = await Promise.all([
        this.loadTex(`${spec.basePath}_color.webp`, true),
        this.loadTex(`${spec.basePath}_depth.webp`, false),
        this.loadTex(`${spec.basePath}_normal.webp`, false),
      ]);
      if (!color) return;
      const img = color.image as HTMLImageElement;
      const aspect = img && img.height > 0 ? img.width / img.height : 16 / 9;
      this.oilBundles[key] = {
        color,
        depth: depth ?? this.dummyColor,
        normal: normal ?? this.dummyColor,
        aspect,
        mode: spec.mode,
        lastUsedAt: performance.now(),
      };
      this.evictIfNeeded();
    } finally {
      this.loadingKeys.delete(key);
    }
  }

  ensureLoaded(key: string): void {
    if (key in OIL_CATALOG && !(key in this.oilBundles) && !this.loadingKeys.has(key)) {
      void this.loadBundle(key);
    }
  }

  prefetch(keys: string[]): void {
    for (const k of keys) this.ensureLoaded(k);
  }

  async preload(): Promise<void> {
    await Promise.all(['title', 'lisbon', 'harbor'].map((k) => this.loadBundle(k)));
  }

  hasScene(key: string): boolean {
    return key in OIL_CATALOG;
  }

  hasRenaissance(key: string): boolean {
    return key in OIL_CATALOG;
  }

  getLoadedKeys(): string[] {
    return Object.keys(this.oilBundles);
  }

  getWebGLRenderer(): THREE.WebGLRenderer {
    return this.renderer;
  }

  getFxContext(): CanvasRenderingContext2D {
    return this.fx;
  }

  setRenderSize(w: number, h: number): void {
    if (w === this.curW && h === this.curH) return;
    this.curW = w;
    this.curH = h;
    this.renderer.setSize(w, h, false);
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.setScissorTest(false);
  }

  private renderParticles(kind: LightPreset['particles'], timeSec: number, dt: number, isSplit: boolean): void {
    const ctx = this.fx;
    ctx.clearRect(0, 0, SCENE_W, SCENE_H);
    if (kind === 'none') return;
    const maxW = isSplit ? SCENE_W * 0.5 : SCENE_W;

    for (const p of this.particles) {
      if (kind === 'rain') {
        p.x -= 220 * dt;
        p.y += 680 * dt;
        if (p.y > SCENE_H || p.x < -20) {
          p.x = Math.random() * (maxW + 180);
          p.y = -30 - Math.random() * 80;
        }
        ctx.strokeStyle = `rgba(195, 222, 245, ${p.alpha * 0.42})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - 10, p.y + 32);
        ctx.stroke();
      } else if (kind === 'embers') {
        p.x += (p.vx + Math.sin(timeSec * 1.4 + p.phase) * 14) * dt;
        p.y += p.vy * 1.35 * dt;
        if (p.y < -10 || p.x < 0 || p.x > maxW) {
          p.x = Math.random() * maxW;
          p.y = SCENE_H + Math.random() * 20;
        }
        const a = p.alpha * (0.45 + 0.55 * Math.sin(timeSec * 4.0 + p.phase)) * 0.44;
        ctx.fillStyle = `rgba(255, 196, 102, ${a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.9, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // dust or sparkle
        p.x += (p.vx * 0.5 + Math.sin(timeSec * 0.7 + p.phase) * 6) * dt;
        p.y += (kind === 'sparkle' ? Math.sin(timeSec * 0.8 + p.phase) * 5 : p.vy * 0.25) * dt;
        if (p.y < -10) p.y = SCENE_H + 10;
        if (p.y > SCENE_H + 10) p.y = -10;
        if (p.x < -10) p.x = maxW + 10;
        if (p.x > maxW + 10) p.x = -10;
        const a = p.alpha * (0.5 + 0.5 * Math.sin(timeSec * 2.2 + p.phase)) * 0.34;
        ctx.fillStyle = kind === 'sparkle'
          ? `rgba(255, 240, 198, ${a})`
          : `rgba(255, 232, 174, ${a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Saver mode uses 4 POM layers (vs 10 in smooth) and no MSAA/backbuffer retention. */
  setPowerSaver(saver: boolean): void {
    this.oilMat.uniforms.uPomSteps.value = saver ? 4 : 10;
  }

  getPomSteps(): number {
    return this.oilMat.uniforms.uPomSteps.value as number;
  }

  /** Hide the full-screen 2D FX canvas from compositing when unused (only duel draws on it). */
  setFxOverlayVisible(visible: boolean): void {
    const want = visible ? '' : 'none';
    if (this.fxCanvasEl.style.display !== want) this.fxCanvasEl.style.display = want;
  }

  render(
    backdropKey: string,
    timeSec: number,
    mood: number,
    _cultureRegion: number,
    isSplit = false,
    drawParticles = true,
  ): void {
    this.setRenderSize(SCENE_W, SCENE_H);
    const dt = Math.min(0.08, Math.max(0.001, timeSec - this.lastTimeSec));
    this.lastTimeSec = timeSec;

    this.ensureLoaded(backdropKey);
    const effectiveMood = this.previewTimeSlot !== null ? timeFromSlot(this.previewTimeSlot).mood : mood;

    const oil = this.oilBundles[backdropKey] ?? this.oilBundles[this.lastReadyKey] ?? this.oilBundles.harbor ?? this.oilBundles.title;
    if (!oil) return;
    if (backdropKey in this.oilBundles) {
      oil.lastUsedAt = performance.now();
      this.lastReadyKey = backdropKey;
    }

    const idleX = Math.sin(timeSec * 0.42) * 0.16;
    const idleY = Math.cos(timeSec * 0.31) * 0.10;
    const gx = Math.abs(this.pointerX) < 0.01 && Math.abs(this.pointerY) < 0.01 ? idleX : this.pointerX;
    const gy = Math.abs(this.pointerX) < 0.01 && Math.abs(this.pointerY) < 0.01 ? idleY : this.pointerY;
    const a = Math.min(1, dt * 4.5);
    this.smoothPx += (gx - this.smoothPx) * a;
    this.smoothPy += (gy - this.smoothPy) * a;

    this.quad.material = this.oilMat;
    this.oilMat.uniforms.tColor.value = oil.color;
    this.oilMat.uniforms.tDepth.value = oil.depth;
    this.oilMat.uniforms.tNormal.value = oil.normal;
    this.oilMat.uniforms.uMode.value = oil.mode === 'title' ? 0 : oil.mode === 'town' ? 1 : 2;
    this.oilMat.uniforms.uTime.value = timeSec;
    this.oilMat.uniforms.uMood.value = effectiveMood;
    this.oilMat.uniforms.uParallax.value.set(this.smoothPx, -this.smoothPy);
    this.oilMat.uniforms.uTexAspect.value = oil.aspect;
    this.oilMat.uniforms.uSplitShift.value = isSplit ? (oil.mode === 'title' ? 0.24 : 0.18) : 0.0;

    const preset = LIGHT_PRESETS[this.lastReadyKey];
    if (preset) {
      this.oilMat.uniforms.uLightH.value.set(...preset.hPos);
      this.oilMat.uniforms.uLightL.value.set(...preset.lPos);
      this.oilMat.uniforms.uHasWater.value = preset.hasWater ? 1.0 : 0.0;
      this.oilMat.uniforms.uWaterZone.value.set(...preset.waterZone);
    } else {
      this.oilMat.uniforms.uHasWater.value = 0.0;
    }

    this.renderer.render(this.scene3, this.cam3);

    if (drawParticles) {
      const pKind = preset?.particles ?? (oil.mode === 'town' || oil.mode === 'title' ? 'sparkle' : 'dust');
      this.renderParticles(pKind, timeSec, dt, isSplit);
    }
  }
}
