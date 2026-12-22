/**
 * Multi-scene Depth-based 2.5D Renderer supporting:
 *  - `tavern_plan1`: 方案一 crisp 640x360 pixel tavern + Depth-Anything-V2 2.5D POM & normal lighting
 *  - `tavern_plan2`: 方案二 Renaissance oil tavern + Depth-Anything-V2 2.5D POM & normal lighting
 *  - `town_plan2`:   方案二 Renaissance oil Lisbon waterfront + Depth-Anything-V2 2.5D POM & outdoor lighting
 *
 * Includes interactive vertical brass swipe divider (`uSplitX`) on Tavern comparing
 * Left (油画 2.5D) vs Right (像素 2.5D) live!
 */
import * as THREE from 'three';

export type DebugView = 'lit' | 'depth' | 'normal';
export type DepthSceneId = 'tavern_plan1' | 'tavern_plan2' | 'town_plan2';

interface SceneBundle {
  color: THREE.Texture | null;
  depth: THREE.Texture | null;
  normal: THREE.Texture | null;
  aspect: number;
  isPixel: boolean;
  isOutdoor: boolean;
}

export class Depth25DDemo {
  private renderer: THREE.WebGLRenderer;
  private scene3 = new THREE.Scene();
  private cam3 = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  private bundles: Record<DepthSceneId, SceneBundle> = {
    tavern_plan1: { color: null, depth: null, normal: null, aspect: 16 / 9, isPixel: true, isOutdoor: false },
    tavern_plan2: { color: null, depth: null, normal: null, aspect: 16 / 9, isPixel: false, isOutdoor: false },
    town_plan2: { color: null, depth: null, normal: null, aspect: 16 / 9, isPixel: false, isOutdoor: true },
  };
  private dummy: THREE.DataTexture;
  private ready = false;

  private activeId: DepthSceneId = 'tavern_plan2';
  private px = 0;
  private py = 0;
  private targetPx = 0;
  private targetPy = 0;
  private timeOfDay = 0.14;
  private splitX = 1.0;
  private debugView: DebugView = 'lit';
  private manualParallax = false;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.dummy = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    this.dummy.needsUpdate = true;

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.dummy },
        tDepth: { value: this.dummy },
        tNormal: { value: this.dummy },
        tLegacy: { value: this.dummy },
        tLegacyDepth: { value: this.dummy },
        tLegacyNormal: { value: this.dummy },
        uHasLegacy: { value: 0.0 },
        uIsPixel: { value: 0.0 },
        uIsOutdoor: { value: 0.0 },
        uParallax: { value: new THREE.Vector2(0, 0) },
        uTime: { value: 0 },
        uTimeOfDay: { value: this.timeOfDay },
        uSplitX: { value: this.splitX },
        uDebug: { value: 0 },
        uAspect: { value: 16 / 9 },
        uTexAspect: { value: 16 / 9 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tColor, tDepth, tNormal, tLegacy, tLegacyDepth, tLegacyNormal;
        uniform float uHasLegacy, uIsPixel, uIsOutdoor, uTime, uTimeOfDay, uSplitX, uAspect, uTexAspect;
        uniform vec2 uParallax;
        uniform int uDebug;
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
          return clamp(outUv, 0.002, 0.998);
        }

        vec2 pomUv(sampler2D depTex, vec2 baseUv, vec2 dir, float strength) {
          float layers = 12.0;
          float layerDepth = 1.0 / layers;
          float curDepth = 0.0;
          vec2 deltaUv = dir * strength / layers;
          vec2 uv = baseUv;
          float mapDepth = 1.0 - texture2D(depTex, uv).r;
          for (int i = 0; i < 12; i++) {
            if (curDepth >= mapDepth) break;
            uv -= deltaUv;
            mapDepth = 1.0 - texture2D(depTex, clamp(uv, 0.002, 0.998)).r;
            curDepth += layerDepth;
          }
          vec2 prevUv = uv + deltaUv;
          float afterD = mapDepth - curDepth;
          float beforeD = (1.0 - texture2D(depTex, clamp(prevUv, 0.002, 0.998)).r) - curDepth + layerDepth;
          float w = clamp(afterD / max(0.0001, afterD - beforeD), 0.0, 1.0);
          return clamp(mix(uv, prevUv, w), 0.002, 0.998);
        }

        vec3 shadeInterior(vec3 albedo, float depth, vec3 normal, vec2 uv, float isPix) {
          float dusk = smoothstep(0.26, 0.68, uTimeOfDay) * (1.0 - smoothstep(0.68, 1.0, uTimeOfDay));
          float night = smoothstep(0.58, 0.96, uTimeOfDay);
          float flick1 = 0.90 + 0.10 * sin(uTime * 8.2) + 0.04 * sin(uTime * 19.7);
          float flick2 = 0.93 + 0.07 * sin(uTime * 5.4 + 1.3);

          vec3 surfPos = vec3((uv - 0.5) * vec2(uAspect, 1.0), depth * 0.65);
          vec3 amb = mix(vec3(0.96, 0.94, 0.91), vec3(0.72, 0.56, 0.50), dusk);
          amb = mix(amb, vec3(0.22, 0.26, 0.40), night);
          vec3 lit = albedo * amb;

          vec3 winDir = normalize(vec3(0.55, 0.48, 0.68));
          vec3 winCol = mix(vec3(0.32, 0.30, 0.25), vec3(0.52, 0.28, 0.16), dusk);
          winCol = mix(winCol, vec3(0.14, 0.22, 0.40), night);
          lit += albedo * winCol * max(dot(normal, winDir), 0.0) * 0.72;

          vec3 hearthPos = vec3((-0.18) * uAspect, 0.07, 0.48);
          vec3 toH = hearthPos - surfPos;
          float attH = 1.0 / (1.0 + dot(toH, toH) * 6.5);
          float ndlH = max(dot(normal, normalize(toH)), 0.0);
          float hBoost = mix(0.65, 1.85, night) * flick1;
          lit += albedo * vec3(1.45, 0.72, 0.24) * attH * (0.28 + 0.92 * ndlH) * hBoost;

          vec3 lampPos = vec3(0.16 * uAspect, 0.08, 0.56);
          vec3 toL = lampPos - surfPos;
          float attL = 1.0 / (1.0 + dot(toL, toL) * 8.0);
          float ndlL = max(dot(normal, normalize(toL)), 0.0);
          lit += albedo * vec3(1.28, 0.92, 0.44) * attL * (0.28 + 0.82 * ndlL) * mix(0.45, 1.45, night) * flick2;

          if (isPix < 0.5) {
            vec3 viewDir = normalize(vec3(uParallax * 0.5, 1.0));
            float specH = pow(max(dot(normal, normalize(normalize(toH) + viewDir)), 0.0), 22.0);
            lit += vec3(1.0, 0.68, 0.30) * specH * attH * hBoost * 0.16;
          }

          float beamCoord = (uv.x - 0.54) + (uv.y - 0.66) * 0.62;
          float beam = exp(-beamCoord * beamCoord * 42.0) * smoothstep(0.18, 0.76, uv.y) * smoothstep(0.92, 0.48, uv.x);
          vec3 rayCol = mix(vec3(1.0, 0.90, 0.66), vec3(1.0, 0.64, 0.34), dusk);
          rayCol = mix(rayCol, vec3(0.45, 0.62, 0.95), night);
          lit += rayCol * beam * mix(0.12, 0.05, night) * smoothstep(0.15, 0.45, depth);

          // Floating dust motes + rising hearth embers
          float sparkAcc = 0.0;
          for (int i = 0; i < 8; i++) {
            float fi = float(i);
            float life = fract(uTime * 0.38 + fi * 0.17);
            vec2 sp = vec2(0.32 + sin(life * 8.0 + fi) * 0.014, 0.49 + life * 0.12);
            sparkAcc += smoothstep(0.0042, 0.0007, length((uv - sp) * vec2(uAspect, 1.0))) * (1.0 - life);
          }
          lit += vec3(1.0, 0.68, 0.22) * sparkAcc * (0.4 + night * 0.8);
          return lit;
        }

        vec3 shadeOutdoorTown(vec3 albedo, float depth, vec3 normal, vec2 uv) {
          float dusk = smoothstep(0.26, 0.68, uTimeOfDay) * (1.0 - smoothstep(0.68, 1.0, uTimeOfDay));
          float night = smoothstep(0.58, 0.96, uTimeOfDay);
          float flick = 0.92 + 0.08 * sin(uTime * 7.0);

          vec3 amb = mix(vec3(0.98, 0.97, 0.94), vec3(0.84, 0.60, 0.48), dusk);
          amb = mix(amb, vec3(0.24, 0.30, 0.48), night);
          vec3 sunDir = normalize(mix(vec3(-0.55, 0.62, 0.56), vec3(-0.82, 0.28, 0.48), dusk));
          vec3 sunCol = mix(vec3(0.24, 0.22, 0.18), vec3(0.42, 0.24, 0.14), dusk);
          sunCol = mix(sunCol, vec3(0.08, 0.14, 0.30), night);

          vec3 lit = albedo * (amb + sunCol * max(dot(normal, sunDir), 0.0) * 0.65);

          // Subtle shimmering Tagus River glints in lower-left water region
          float waterArea = smoothstep(0.48, 0.12, uv.x) * smoothstep(0.42, 0.08, uv.y) * smoothstep(0.68, 0.32, albedo.r / max(0.01, albedo.b + 0.08));
          float glint = pow(max(0.0, sin(uv.x * 160.0 + uTime * 2.2) * sin(uv.y * 120.0 - uTime * 1.7)), 6.0);
          lit += mix(vec3(0.9, 0.96, 1.0), vec3(1.0, 0.72, 0.40), dusk) * glint * waterArea * 0.24;

          // Warm harbor/plaza streetlamp & window pools turning on at dusk & night
          float lAmt = smoothstep(0.28, 0.85, uTimeOfDay);
          if (lAmt > 0.01) {
            vec2 lamps[4];
            lamps[0] = vec2(0.36, 0.38);
            lamps[1] = vec2(0.52, 0.44);
            lamps[2] = vec2(0.66, 0.48);
            lamps[3] = vec2(0.44, 0.58);
            float g = 0.0;
            for (int i = 0; i < 4; i++) {
              float d = length((uv - lamps[i]) * vec2(uAspect, 1.0));
              g += exp(-d * d * 24.0);
            }
            lit += vec3(1.0, 0.70, 0.28) * g * lAmt * flick * 0.65;
          }

          // Subtle drifting cumulus cloud shadows
          float cloud = smoothstep(0.35, 0.78, sin(uv.x * 6.0 + uTime * 0.14) * sin(uv.y * 5.0 - uTime * 0.09) * 0.5 + 0.5);
          lit *= mix(1.0, 0.88, cloud * (1.0 - night * 0.5));
          return lit;
        }

        void main() {
          vec2 baseUv = coverUv(vUv);

          // Split comparison right side -> HD-2D Pixel Tavern (with its own Depth 2.5D lighting!)
          if (uHasLegacy > 0.5 && vUv.x > uSplitX) {
            vec2 lUv = pomUv(tLegacyDepth, baseUv, uParallax, 0.022);
            vec2 snapUv = (floor(lUv * vec2(640.0, 360.0)) + 0.5) / vec2(640.0, 360.0);
            vec3 lCol = texture2D(tLegacy, snapUv).rgb;
            float lDep = texture2D(tLegacyDepth, lUv).r;
            vec3 lNrm = normalize(texture2D(tLegacyNormal, lUv).rgb * 2.0 - 1.0);
            vec3 litR = shadeInterior(lCol, lDep, lNrm, lUv, 1.0);
            if (abs(vUv.x - uSplitX) < 0.0024) {
              gl_FragColor = vec4(0.95, 0.81, 0.49, 1.0);
              return;
            }
            gl_FragColor = vec4(clamp(litR, 0.0, 1.0), 1.0);
            return;
          }

          vec2 uv = pomUv(tDepth, baseUv, uParallax, uIsOutdoor > 0.5 ? 0.020 : 0.026);
          vec2 sampleUv = uIsPixel > 0.5
            ? (floor(uv * vec2(640.0, 360.0)) + 0.5) / vec2(640.0, 360.0)
            : uv;
          vec3 albedo = texture2D(tColor, sampleUv).rgb;
          float depth = texture2D(tDepth, uv).r;
          vec3 normal = normalize(texture2D(tNormal, uv).rgb * 2.0 - 1.0);

          if (uDebug == 1) {
            gl_FragColor = vec4(vec3(depth), 1.0);
            return;
          }
          if (uDebug == 2) {
            gl_FragColor = vec4(normal * 0.5 + 0.5, 1.0);
            return;
          }

          vec3 lit = uIsOutdoor > 0.5
            ? shadeOutdoorTown(albedo, depth, normal, uv)
            : shadeInterior(albedo, depth, normal, uv, uIsPixel);

          float vig = 1.0 - smoothstep(0.52, 0.98, length((vUv - 0.5) * vec2(1.04, 1.15)));
          lit *= mix(0.86, 1.0, vig);

          if (uHasLegacy > 0.5 && uSplitX < 0.995 && abs(vUv.x - uSplitX) < 0.0024) {
            lit = vec3(0.95, 0.81, 0.49);
          }

          gl_FragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
        }
      `,
    });
    this.scene3.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
  }

  async preload(): Promise<void> {
    const loader = new THREE.TextureLoader();
    const loadTex = (url: string, srgb: boolean, smooth: boolean) =>
      new Promise<THREE.Texture | null>((resolve) => {
        loader.load(
          url,
          (t) => {
            t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            t.minFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
            t.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
            t.generateMipmaps = false;
            resolve(t);
          },
          undefined,
          () => resolve(null),
        );
      });

    const loadBundle = async (id: DepthSceneId, colUrl: string, depUrl: string, nrmUrl: string) => {
      const b = this.bundles[id];
      const [c, d, n] = await Promise.all([
        loadTex(colUrl, true, !b.isPixel),
        loadTex(depUrl, false, true),
        loadTex(nrmUrl, false, true),
      ]);
      b.color = c;
      b.depth = d;
      b.normal = n;
      const img = c?.image as HTMLImageElement | undefined;
      if (img && img.height > 0) b.aspect = img.width / img.height;
    };

    await Promise.all([
      loadBundle(
        'tavern_plan1',
        '../assets/scenes/tavern_640x360.png',
        '../assets/showcase/tavern_pixel_depth.png',
        '../assets/showcase/tavern_pixel_normal.png',
      ),
      loadBundle(
        'tavern_plan2',
        '../assets/showcase/tavern_renaissance_color.png',
        '../assets/showcase/tavern_renaissance_depth.png',
        '../assets/showcase/tavern_renaissance_normal.png',
      ),
      loadBundle(
        'town_plan2',
        '../assets/showcase/lisbon_town_renaissance_color.png',
        '../assets/showcase/lisbon_town_renaissance_depth.png',
        '../assets/showcase/lisbon_town_renaissance_normal.png',
      ),
    ]);

    const lp = this.bundles.tavern_plan1;
    if (lp.color) {
      this.mat.uniforms.tLegacy.value = lp.color;
      this.mat.uniforms.tLegacyDepth.value = lp.depth ?? this.dummy;
      this.mat.uniforms.tLegacyNormal.value = lp.normal ?? this.dummy;
    }

    this.setScene('tavern_plan2');
    this.ready = Boolean(this.bundles.tavern_plan2.color);
  }

  isReady(): boolean {
    return this.ready;
  }

  setScene(id: DepthSceneId): void {
    this.activeId = id;
    const b = this.bundles[id];
    this.mat.uniforms.tColor.value = b.color ?? this.dummy;
    this.mat.uniforms.tDepth.value = b.depth ?? this.dummy;
    this.mat.uniforms.tNormal.value = b.normal ?? this.dummy;
    this.mat.uniforms.uTexAspect.value = b.aspect;
    this.mat.uniforms.uIsPixel.value = b.isPixel ? 1.0 : 0.0;
    this.mat.uniforms.uIsOutdoor.value = b.isOutdoor ? 1.0 : 0.0;
    this.mat.uniforms.uHasLegacy.value = id === 'tavern_plan2' && this.bundles.tavern_plan1.color ? 1.0 : 0.0;
  }

  resize(w: number, h: number): void {
    this.mat.uniforms.uAspect.value = w / Math.max(1, h);
  }

  setPointerNormalized(nx: number, ny: number): void {
    this.manualParallax = false;
    this.targetPx = Math.max(-1, Math.min(1, nx));
    this.targetPy = Math.max(-1, Math.min(1, ny));
  }

  setParallax(nx: number, ny: number): void {
    this.manualParallax = true;
    this.px = nx;
    this.py = ny;
    this.targetPx = nx;
    this.targetPy = ny;
  }

  setTimeOfDay(t: number): void {
    this.timeOfDay = Math.max(0, Math.min(1, t));
  }

  setSplitX(x: number): void {
    this.splitX = Math.max(0, Math.min(1, x));
  }

  setDebugView(v: DebugView): void {
    this.debugView = v;
  }

  render(timeSec: number, dt: number): void {
    if (!this.manualParallax) {
      const idleX = Math.sin(timeSec * 0.48) * 0.22;
      const idleY = Math.cos(timeSec * 0.36) * 0.14;
      const gx = this.targetPx === 0 && this.targetPy === 0 ? idleX : this.targetPx;
      const gy = this.targetPx === 0 && this.targetPy === 0 ? idleY : this.targetPy;
      const alpha = Math.min(1, dt * 5.0);
      this.px += (gx - this.px) * alpha;
      this.py += (gy - this.py) * alpha;
    }

    this.mat.uniforms.uParallax.value.set(this.px, -this.py);
    this.mat.uniforms.uTime.value = timeSec;
    this.mat.uniforms.uTimeOfDay.value = this.timeOfDay;
    this.mat.uniforms.uSplitX.value = this.activeId === 'tavern_plan2' ? this.splitX : 1.0;
    this.mat.uniforms.uDebug.value = this.debugView === 'depth' ? 1 : this.debugView === 'normal' ? 2 : 0;

    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene3, this.cam3);
  }
}
