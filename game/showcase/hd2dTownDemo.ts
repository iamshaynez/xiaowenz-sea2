/**
 * 方案一（里斯本城内）：1080p 真 HD-2D 像素移轴微缩舞台
 *
 * Keeps authentic crisp NearestFilter hand-painted pixel art buildings/props/ships,
 * liberated inside a genuine 1080p Three.js 3D Perspective Tilt-Shift stage:
 *  - High-res pixel-sharp ground plaza & carved seawall derived from Lisbon PORTMAP[0]
 *  - Real-time 3D animated Tagus River water shader with specular wave glints & reflections
 *  - Upright 2.5D pixel landmarks, moored caravels, market stalls, cypress trees, citizens
 *  - Directional soft ground contact shadows & drifting cumulus cloud shadows
 *  - Automatic dusk/night warm flickering streetlamp & window glow pools
 *  - 12-tap Poisson Tilt-Shift shallow Depth-of-Field + soft bloom + vignette
 */
import * as THREE from 'three';

const TILE_W = 0.72; // 1 Lisbon tile = 0.72 3D units
const VIEW_MIN_X = 22;
const VIEW_MAX_X = 76;
const VIEW_MIN_Y = 30;
const VIEW_MAX_Y = 82;
const CENTER_X = 48.5;
const CENTER_Y = 60.5;
const SEAWALL_Y = 72.5;

interface SpritePlacement {
  x: number; // tile coord
  y: number;
  key: string;
  scale: number; // world height
  flip?: boolean;
  isShip?: boolean;
  hasLamp?: boolean;
  phase?: number;
}

// Verified Lisbon landmark layout matching ZA_DAT.DAT doors around Market/Harbor/Tavern/Inn
const PLACEMENTS: SpritePlacement[] = [
  // Major landmarks
  { x: 54.0, y: 67.2, key: 'iso_bldg_harbor', scale: 4.8, hasLamp: true },
  { x: 42.5, y: 59.5, key: 'iso_bldg_market', scale: 5.4, hasLamp: true },
  { x: 31.5, y: 59.5, key: 'iso_bldg_guild', scale: 5.1, hasLamp: true },
  { x: 37.8, y: 47.0, key: 'iso_bldg_inn', scale: 5.2, hasLamp: true },
  { x: 54.6, y: 43.0, key: 'iso_bldg_tavern', scale: 4.9, hasLamp: true },
  { x: 65.5, y: 56.5, key: 'iso_bldg_guild', scale: 5.0, hasLamp: true },
  { x: 28.0, y: 50.0, key: 'iso_bldg_church', scale: 6.9, hasLamp: true },
  { x: 70.0, y: 65.0, key: 'iso_bldg_shipyard', scale: 5.0, hasLamp: true },

  // Moored Tagus River caravels
  { x: 46.5, y: 76.2, key: 'ship_player_e', scale: 3.8, isShip: true, phase: 0.4 },
  { x: 60.5, y: 77.2, key: 'ship_player_se', scale: 3.5, flip: true, isShip: true, phase: 2.1 },

  // Plaza centerpiece & market props
  { x: 48.0, y: 60.0, key: 'prop_well', scale: 1.85 },
  { x: 45.2, y: 63.0, key: 'prop_stall', scale: 1.75 },
  { x: 49.5, y: 63.8, key: 'prop_stall', scale: 1.75, flip: true },
  { x: 39.0, y: 64.0, key: 'prop_stall', scale: 1.65 },
  { x: 52.8, y: 70.8, key: 'prop_cargo', scale: 1.15 },
  { x: 57.5, y: 70.5, key: 'prop_cargo', scale: 1.15, flip: true },
  { x: 43.5, y: 70.4, key: 'prop_cargo', scale: 1.1 },

  // Lush Mediterranean cypresses framing plaza & waterfront
  { x: 34.5, y: 67.2, key: 'prop_tree', scale: 2.9 },
  { x: 36.2, y: 55.2, key: 'prop_tree', scale: 2.8 },
  { x: 44.5, y: 51.8, key: 'prop_tree', scale: 2.9 },
  { x: 60.2, y: 58.2, key: 'prop_tree', scale: 2.85 },
  { x: 62.0, y: 68.2, key: 'prop_tree', scale: 2.6 },
  { x: 47.0, y: 69.0, key: 'prop_tree', scale: 2.4 },
  { x: 29.8, y: 66.8, key: 'prop_tree', scale: 2.7 },
  { x: 59.5, y: 49.0, key: 'prop_tree', scale: 2.8 },
  { x: 49.8, y: 47.5, key: 'prop_tree', scale: 2.5 },

  // Streetlamps along seawall & plaza
  { x: 41.0, y: 71.2, key: 'prop_lamp', scale: 1.75, hasLamp: true },
  { x: 49.5, y: 71.2, key: 'prop_lamp', scale: 1.75, hasLamp: true },
  { x: 58.0, y: 71.2, key: 'prop_lamp', scale: 1.75, hasLamp: true },
  { x: 45.2, y: 58.2, key: 'prop_lamp', scale: 1.65, hasLamp: true },
  { x: 52.0, y: 58.2, key: 'prop_lamp', scale: 1.65, hasLamp: true },

  // Townfolk & João
  { x: 48.0, y: 65.5, key: 'npc_sailor', scale: 1.35 },
  { x: 46.2, y: 61.5, key: 'npc_woman', scale: 1.32 },
  { x: 54.0, y: 69.8, key: 'npc_worker', scale: 1.34 },
  { x: 35.8, y: 61.5, key: 'npc_guard', scale: 1.38 },
  { x: 51.0, y: 66.5, key: 'npc_sailor', scale: 1.35, flip: true },
];

interface LiveSprite {
  group: THREE.Group;
  mesh: THREE.Mesh;
  refl?: THREE.Mesh;
  glow?: THREE.Mesh;
  baseY: number;
  isShip: boolean;
  phase: number;
}

export class HD2DTownDemo {
  private renderer: THREE.WebGLRenderer;
  private width = 1280;
  private height = 720;
  private scene3 = new THREE.Scene();
  private cam3 = new THREE.PerspectiveCamera(34, 16 / 9, 0.5, 200);
  private rt: THREE.WebGLRenderTarget;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;

  private waterMat: THREE.ShaderMaterial;
  private groundMat: THREE.MeshStandardMaterial | null = null;
  private dirLight: THREE.DirectionalLight;
  private ambLight: THREE.AmbientLight;
  private hemiLight: THREE.HemisphereLight;
  private sprites: LiveSprite[] = [];
  private timeOfDay = 0.12;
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

    this.ambLight = new THREE.AmbientLight(0xf6ecd8, 0.65);
    this.hemiLight = new THREE.HemisphereLight(0xdce8f8, 0x5c4c3c, 0.55);
    this.dirLight = new THREE.DirectionalLight(0xfff1d4, 1.35);
    this.dirLight.position.set(-18, 26, -12);
    this.scene3.add(this.ambLight, this.hemiLight, this.dirLight);

    // Live animated Tagus River water shader (south of seawall)
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uTimeOfDay: { value: this.timeOfDay },
      },
      vertexShader: `varying vec2 vUv; varying vec3 vWp; void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWp = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `
        uniform float uTime, uTimeOfDay;
        varying vec2 vUv;
        varying vec3 vWp;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }

        void main() {
          float dusk = smoothstep(0.25, 0.68, uTimeOfDay) * (1.0 - smoothstep(0.68, 1.0, uTimeOfDay));
          float night = smoothstep(0.60, 0.96, uTimeOfDay);
          vec2 wp = vWp.xz;
          float w = sin(wp.x * 1.1 + uTime * 1.6) * 0.4 + sin(wp.y * 1.8 - uTime * 2.1) * 0.3 + noise(wp * 0.9 + uTime * 0.25) * 0.5;
          float shore = smoothstep(3.0, 0.0, vUv.y * 14.0);
          vec3 col = mix(vec3(0.09, 0.30, 0.50), vec3(0.18, 0.52, 0.64), shore * 0.75);
          col *= mix(vec3(1.0), vec3(0.95, 0.68, 0.56), dusk * 0.6);
          col *= mix(vec3(1.0), vec3(0.32, 0.42, 0.70), night * 0.85);
          float glint = pow(smoothstep(0.55, 1.15, w), 2.5);
          vec3 gCol = mix(vec3(0.86, 0.96, 1.0), vec3(1.0, 0.76, 0.48), dusk);
          gCol = mix(gCol, vec3(0.45, 0.62, 0.92), night);
          col += gCol * glint * 0.36;
          // Shoreline foam line along seawall
          float foam = smoothstep(0.35, 0.0, vUv.y * 14.0 + sin(wp.x * 2.2 + uTime * 2.4) * 0.08);
          col = mix(col, vec3(0.85, 0.95, 0.98), foam * 0.55 * (1.0 - night * 0.5));
          // Cloud shadow across Tagus
          float c = smoothstep(0.45, 0.78, noise(wp * 0.08 + uTime * 0.05));
          col *= mix(1.0, 0.78, c * (1.0 - night * 0.5));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.rt.texture },
        uRes: { value: new THREE.Vector2(1280, 720) },
        uDof: { value: 1.0 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tScene;
        uniform vec2 uRes;
        uniform float uDof;
        varying vec2 vUv;

        void main() {
          vec2 texel = 1.0 / uRes;
          float distY = abs(vUv.y - 0.50);
          float r = smoothstep(0.18, 0.52, distY) * uDof * 4.0;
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
          // Soft highlight bloom (warm dusk lamps & river sun glints)
          vec3 bloom = vec3(0.0);
          for (int i = -1; i <= 1; i++) {
            for (int j = -1; j <= 1; j++) {
              vec3 s = texture2D(tScene, clamp(vUv + vec2(float(i), float(j)) * texel * 5.0, 0.0, 1.0)).rgb;
              float lum = dot(s, vec3(0.299, 0.587, 0.114));
              bloom += s * smoothstep(0.68, 1.05, lum);
            }
          }
          col += (bloom / 9.0) * 0.25;
          float vig = 1.0 - smoothstep(0.48, 0.98, length((vUv - 0.5) * vec2(1.06, 1.16)));
          col *= mix(0.78, 1.0, vig);
          col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
  }

  private tileToWorld(tx: number, ty: number): [number, number] {
    return [(tx - CENTER_X) * TILE_W, (ty - CENTER_Y) * TILE_W];
  }

  async preload(): Promise<void> {
    const loadImg = (url: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });

    const loadTex = (img: HTMLImageElement) => {
      const t = new THREE.Texture(img);
      t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.NearestFilter;
      t.magFilter = THREE.NearestFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    };

    const [pmRes, cobble, grass, quay, seawall] = await Promise.all([
      fetch('../data/portmaps.bin'),
      loadImg('../assets/lisbon/tile_cobble.png'),
      loadImg('../assets/lisbon/tile_grass.png'),
      loadImg('../assets/lisbon/tile_quay.png'),
      loadImg('../assets/lisbon/tile_seawall.png'),
    ]);
    const portMap = pmRes.ok ? new Uint8Array(await pmRes.arrayBuffer()) : null;

    // 1. Bake crisp pixel ground canvas covering Lisbon waterfront & plaza
    const cols = VIEW_MAX_X - VIEW_MIN_X;
    const rows = Math.floor(SEAWALL_Y - VIEW_MIN_Y);
    const cellPx = 16;
    const gc = document.createElement('canvas');
    gc.width = cols * cellPx;
    gc.height = rows * cellPx;
    const gctx = gc.getContext('2d')!;
    gctx.imageSmoothingEnabled = false;

    for (let r = 0; r < rows; r++) {
      const ty = VIEW_MIN_Y + r;
      for (let c = 0; c < cols; c++) {
        const tx = VIEW_MIN_X + c;
        const tid = portMap ? portMap[ty * 96 + tx] : 0;
        let img = cobble;
        if (ty >= 67) img = quay;
        else if (tid >= 16 && tid <= 32) img = grass;
        else if ((tx < 36 && ty > 55) || (tx > 60 && ty < 52)) {
          img = ((tx + ty) % 3 === 0) ? grass : cobble;
        }
        const ox = c * cellPx;
        const oy = r * cellPx;
        if (img) {
          gctx.drawImage(img, ((tx * 7) % 16), ((ty * 11) % 16), cellPx, cellPx, ox, oy, cellPx, cellPx);
        } else {
          gctx.fillStyle = ty >= 67 ? '#c2b49a' : '#d2c2a3';
          gctx.fillRect(ox, oy, cellPx, cellPx);
        }
      }
    }

    // Subtle cobblestone plaza ring & warm pathways
    const [pcx, pcy] = [(48 - VIEW_MIN_X) * cellPx, (60 - VIEW_MIN_Y) * cellPx];
    gctx.strokeStyle = 'rgba(130, 108, 82, 0.45)';
    gctx.lineWidth = 4;
    gctx.beginPath();
    gctx.arc(pcx, pcy, 44, 0, Math.PI * 2);
    gctx.stroke();

    const groundTex = new THREE.CanvasTexture(gc);
    groundTex.colorSpace = THREE.SRGBColorSpace;
    groundTex.minFilter = THREE.NearestFilter;
    groundTex.magFilter = THREE.NearestFilter;
    groundTex.generateMipmaps = false;

    const gw = cols * TILE_W;
    const gh = rows * TILE_W;
    const [gx0, gz0] = this.tileToWorld(VIEW_MIN_X + cols / 2, VIEW_MIN_Y + rows / 2);
    this.groundMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.96, metalness: 0.0 });
    const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), this.groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(gx0, 0.35, gz0);
    this.scene3.add(groundMesh);

    // Vertical carved stone seawall drop
    const wallH = 1.05;
    const wallTex = seawall ? loadTex(seawall) : null;
    if (wallTex) {
      wallTex.wrapS = THREE.RepeatWrapping;
      wallTex.repeat.set(16, 1);
    }
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      color: wallTex ? 0xffffff : 0x8f806b,
      roughness: 0.95,
    });
    const wallMesh = new THREE.Mesh(new THREE.PlaneGeometry(gw, wallH), wallMat);
    const [, wz] = this.tileToWorld(CENTER_X, SEAWALL_Y);
    wallMesh.position.set(gx0, 0.35 - wallH / 2, wz);
    this.scene3.add(wallMesh);

    // Animated Tagus River water plane south of seawall
    const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(gw + 30, 26), this.waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.set(gx0, -0.35, wz + 13);
    this.scene3.add(waterMesh);

    // 2. Load crisp pixel sprites
    const keys = [...new Set(PLACEMENTS.map((p) => p.key))];
    const imgMap = new Map<string, HTMLImageElement>();
    await Promise.all(keys.map(async (k) => {
      const folder = k.startsWith('iso_bldg_') || k.startsWith('prop_') ? 'lisbon' : 'sprites';
      const img = await loadImg(`../assets/${folder}/${k}.png`);
      if (img) imgMap.set(k, img);
    }));

    // Soft circular contact shadow texture
    const shC = document.createElement('canvas');
    shC.width = 64;
    shC.height = 64;
    const sctx = shC.getContext('2d')!;
    const sgrad = sctx.createRadialGradient(32, 32, 6, 32, 32, 30);
    sgrad.addColorStop(0, 'rgba(20, 14, 18, 0.52)');
    sgrad.addColorStop(1, 'rgba(20, 14, 18, 0)');
    sctx.fillStyle = sgrad;
    sctx.fillRect(0, 0, 64, 64);
    const shadowTex = new THREE.CanvasTexture(shC);

    // Warm radial lantern glow texture
    const glC = document.createElement('canvas');
    glC.width = 64;
    glC.height = 64;
    const gctx2 = glC.getContext('2d')!;
    const ggrad = gctx2.createRadialGradient(32, 32, 2, 32, 32, 30);
    ggrad.addColorStop(0, 'rgba(255, 224, 140, 0.95)');
    ggrad.addColorStop(0.45, 'rgba(255, 160, 56, 0.36)');
    ggrad.addColorStop(1, 'rgba(255, 128, 32, 0)');
    gctx2.fillStyle = ggrad;
    gctx2.fillRect(0, 0, 64, 64);
    const glowTex = new THREE.CanvasTexture(glC);

    for (const p of PLACEMENTS) {
      const img = imgMap.get(p.key);
      if (!img) continue;
      const tex = loadTex(img);
      const aspect = img.height > 0 ? img.width / img.height : 1;
      const h = p.scale;
      const w = h * aspect;

      const [wx, wz2] = this.tileToWorld(p.x, p.y);
      const group = new THREE.Group();
      group.position.set(wx, p.isShip ? -0.32 : 0.35, wz2);

      const geo = new THREE.PlaneGeometry(w, h);
      if (p.flip) {
        const uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      }
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.14, side: THREE.DoubleSide }),
      );
      mesh.position.y = h * (p.isShip ? 0.42 : 0.47);
      group.add(mesh);

      // Soft contact shadow disc on ground (non-ships)
      if (!p.isShip) {
        const sh = new THREE.Mesh(
          new THREE.PlaneGeometry(w * 0.95, w * 0.42),
          new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
        );
        sh.rotation.x = -Math.PI / 2;
        sh.position.set(0.18, 0.02, 0.12);
        group.add(sh);
      }

      // Wavy ship water reflection
      let refl: THREE.Mesh | undefined;
      if (p.isShip) {
        refl = new THREE.Mesh(
          geo.clone(),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.28, color: 0x6ea6c6, depthWrite: false, side: THREE.DoubleSide }),
        );
        refl.scale.y = -0.6;
        refl.position.y = -h * 0.16;
        group.add(refl);
      }

      // Warm dusk/night glow halo for lamps & major buildings
      let glow: THREE.Mesh | undefined;
      if (p.hasLamp) {
        const gs = p.key === 'prop_lamp' ? 2.4 : 4.2;
        glow = new THREE.Mesh(
          new THREE.PlaneGeometry(gs, gs),
          new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }),
        );
        glow.position.y = p.key === 'prop_lamp' ? h * 0.8 : h * 0.42;
        group.add(glow);
      }

      this.sprites.push({ group, mesh, refl, glow, baseY: group.position.y, isShip: !!p.isShip, phase: p.phase ?? Math.random() * 6 });
      this.scene3.add(group);
    }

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

  setTimeOfDay(t: number): void {
    this.timeOfDay = Math.max(0, Math.min(1, t));
  }

  setDofEnabled(enabled: boolean): void {
    this.dofEnabled = enabled;
  }

  nudgeCamera(dyaw: number, dzoom: number): void {
    this.yawOffset = Math.max(-0.45, Math.min(0.45, this.yawOffset + dyaw));
    this.zoomOffset = Math.max(-5, Math.min(8, this.zoomOffset + dzoom));
  }

  render(timeSec: number): void {
    const dusk = Math.max(0, Math.min(1, (this.timeOfDay - 0.25) / 0.43)) * (1 - Math.max(0, Math.min(1, (this.timeOfDay - 0.68) / 0.32)));
    const night = Math.max(0, Math.min(1, (this.timeOfDay - 0.60) / 0.36));

    const dist = 24.5 + this.zoomOffset;
    const elev = 17.5 + this.zoomOffset * 0.45;
    const yaw = this.yawOffset + Math.sin(timeSec * 0.16) * 0.035;
    this.cam3.position.set(Math.sin(yaw) * dist, elev, Math.cos(yaw) * dist + 4.5);
    this.cam3.lookAt(0, 1.0, 2.5);

    this.waterMat.uniforms.uTime.value = timeSec;
    this.waterMat.uniforms.uTimeOfDay.value = this.timeOfDay;

    // Day/Dusk/Night light harmony
    const sunCol = new THREE.Color(0xfff1d4).lerp(new THREE.Color(0xff9b5e), dusk).lerp(new THREE.Color(0x6b88cc), night);
    this.dirLight.color.copy(sunCol);
    this.dirLight.intensity = 1.45 - night * 0.95;
    this.ambLight.intensity = 0.78 - night * 0.42;
    this.ambLight.color.setHex(0xffffff).lerp(new THREE.Color(0xdca080), dusk * 0.5).lerp(new THREE.Color(0x455888), night);

    const tintR = 1.0 - night * 0.48 + dusk * 0.10;
    const tintG = 1.0 - night * 0.40 - dusk * 0.10;
    const tintB = 1.0 - night * 0.12 - dusk * 0.24;
    const glowOp = Math.min(0.75, Math.max(0, (this.timeOfDay - 0.34) * 1.3));

    for (const s of this.sprites) {
      s.mesh.rotation.y = yaw;
      (s.mesh.material as THREE.MeshBasicMaterial).color.setRGB(tintR, tintG, tintB);
      if (s.refl) s.refl.rotation.y = yaw;
      if (s.glow) {
        s.glow.rotation.y = yaw;
        (s.glow.material as THREE.MeshBasicMaterial).opacity = glowOp * (0.88 + 0.12 * Math.sin(timeSec * 6.0 + s.phase));
      }
      if (s.isShip) {
        s.group.position.y = s.baseY + Math.sin(timeSec * 2.1 + s.phase) * 0.06;
        s.mesh.rotation.z = Math.sin(timeSec * 1.6 + s.phase) * 0.025;
      }
    }

    const bgDay = new THREE.Color(0x9fc2d8);
    const bgDusk = new THREE.Color(0xc47a54);
    const bgNight = new THREE.Color(0x10182b);
    this.renderer.setClearColor(bgDay.clone().lerp(bgDusk, dusk).lerp(bgNight, night), 1);

    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene3, this.cam3);
    this.renderer.setRenderTarget(null);

    this.postMat.uniforms.uDof.value = this.dofEnabled ? 1.0 : 0.0;
    this.renderer.render(this.postScene, this.postCam);
  }
}
