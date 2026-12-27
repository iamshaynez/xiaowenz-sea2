/**
 * Native 1280x720 Renaissance Oil Hex Naval Battle Diorama (`battleIsoRenderer.ts`).
 *
 * Uses the exact odd/even column-offset hex topology of MAIN.EXE (`DG+0x9C06`):
 *   0=Up, 1=NE, 2=SE, 3=Down, 4=SW, 5=NW
 * with flat-top 2:1 isometric hexes (`HEX_W=84, HEX_H=42, HEX_DX=63`), rendered
 * cleanly at full 1280x720 using high-resolution Renaissance oil ship cutouts
 * (`ship_player.png`, `ship_enemy.png`) with inverted water reflections,
 * dynamic animated ocean glints, glowing emerald/crimson/amber hex highlights,
 * plotted golden path, flagship crown badge, and sharp serif crew pills.
 *
 * Strictly read-only: ZERO writes to guest RAM and ZERO game rules.
 */
import * as THREE from 'three';
import { SEA_TEXTURE_KEYS, resolveBattleShipSprite } from './assets';
import { timeFromSlot, type BattleShip, type BattleSnapshot, type ModelSnapshot } from './model';
import { SCENE_H, SCENE_W } from './sceneRenderer';

const HEX_W = 84;
const HEX_H = 42;
const HEX_DX = HEX_W * 0.75; // 63px

function hexCenter(col: number, row: number): [number, number] {
  return [col * HEX_DX, (row + (col & 1) * 0.5) * HEX_H];
}

function drawHexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number): void {
  const rx2 = rx * 0.5;
  ctx.beginPath();
  ctx.moveTo(cx - rx2, cy - ry);
  ctx.lineTo(cx + rx2, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx + rx2, cy + ry);
  ctx.lineTo(cx - rx2, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
}

interface BattleFxItem {
  kind: 'cannon' | 'splash' | 'dmg';
  col: number;
  row: number;
  bornAt: number;
  duration: number;
  text?: string;
}

export class BattleIsoRenderer {
  private imgs: Record<string, HTMLImageElement | null> = {};
  private prevShips = new Map<number, { crew: number; isOut: boolean; col: number; row: number }>();
  private activeFx: BattleFxItem[] = [];

  private colorCanvas: HTMLCanvasElement;
  private colorCtx: CanvasRenderingContext2D;
  private baseTex: THREE.CanvasTexture;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;
  private previewTimeSlot: number | null = null;
  private lastFocusCol = 0;
  private lastFocusRow = 0;
  private lastScreenCX = 540;
  private lastScreenCY = 360;

  constructor() {
    this.colorCanvas = document.createElement('canvas');
    this.colorCanvas.width = SCENE_W;
    this.colorCanvas.height = SCENE_H;
    this.colorCtx = this.colorCanvas.getContext('2d')!;
    this.colorCtx.imageSmoothingEnabled = true;

    this.baseTex = new THREE.CanvasTexture(this.colorCanvas);
    this.baseTex.magFilter = THREE.LinearFilter;
    this.baseTex.minFilter = THREE.LinearFilter;
    this.baseTex.generateMipmaps = false;
    this.baseTex.colorSpace = THREE.NoColorSpace;

    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tBase: { value: this.baseTex },
        uTime: { value: 0 },
        uMood: { value: 0 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tBase;
        uniform float uTime, uMood;
        varying vec2 vUv;

        void main() {
          vec3 col = texture2D(tBase, vUv).rgb;
          // Gentle vignette framing the tactical sea
          float vig = 1.0 - smoothstep(0.55, 1.02, length((vUv - 0.5) * vec2(1.06, 1.15)));
          col *= mix(0.76, 1.0, vig);
          if (uMood > 0.04) {
            vec3 tint = uMood < 0.55 ? vec3(0.92, 0.72, 0.58) : vec3(0.52, 0.60, 0.84);
            col = mix(col, col * tint, clamp(uMood * 0.45, 0.0, 0.45));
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

  /** Pick the closest tactical hex tile from a 1280x720 canvas click/tap coordinate. */
  pickHexAt(canvasX: number, canvasY: number): { col: number; row: number } | null {
    const [fcx, fcy] = hexCenter(this.lastFocusCol, this.lastFocusRow);
    const wx = canvasX - this.lastScreenCX + fcx;
    const wy = canvasY - this.lastScreenCY + fcy;
    const approxCol = Math.round(wx / HEX_DX);
    const approxRow = Math.round(wy / HEX_H);
    let best: { col: number; row: number } | null = null;
    let bestD2 = (HEX_W * 0.56) ** 2;
    for (let c = Math.max(0, approxCol - 2); c <= Math.min(51, approxCol + 2); c++) {
      for (let r = Math.max(0, approxRow - 2); r <= Math.min(39, approxRow + 2); r++) {
        const [hx, hy] = hexCenter(c, r);
        const sx = this.lastScreenCX + (hx - fcx);
        const sy = this.lastScreenCY + (hy - fcy);
        const d2 = (sx - canvasX) ** 2 + (sy - canvasY) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = { col: c, row: r };
        }
      }
    }
    return best;
  }

  /** Read-only screen position (1280x720 logical canvas coords) of a hex center — inverse of pickHexAt center. */
  screenPosOfHex(col: number, row: number): { x: number; y: number } {
    const [fcx, fcy] = hexCenter(this.lastFocusCol, this.lastFocusRow);
    const [hx, hy] = hexCenter(col, row);
    return { x: this.lastScreenCX + (hx - fcx), y: this.lastScreenCY + (hy - fcy) };
  }

  async preload(): Promise<void> {
    const loadImg = (url: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });

    const shipAndFxKeys = SEA_TEXTURE_KEYS.filter((k) => !k.startsWith('port_'));
    await Promise.all(shipAndFxKeys.map(async (k) => {
      this.imgs[k] = await loadImg(`../assets/renaissance/sea/${k}.webp`);
    }));
  }

  render(
    glRenderer: THREE.WebGLRenderer,
    snap: ModelSnapshot,
    battle: BattleSnapshot,
    timeSec: number,
    isSplit: boolean,
  ): void {
    const ctx = this.colorCtx;

    // Rich deep painterly ocean gradient
    const bg = ctx.createLinearGradient(0, 0, 0, SCENE_H);
    bg.addColorStop(0, '#0f3056');
    bg.addColorStop(0.5, '#194978');
    bg.addColorStop(1, '#0d2948');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, SCENE_W, SCENE_H);

    // Subtle animated ocean sheen bands
    ctx.fillStyle = 'rgba(130, 198, 232, 0.06)';
    for (let i = 0; i < 24; i++) {
      const y = ((i * 34 + timeSec * 12) % (SCENE_H + 40)) - 20;
      const x = ((i * 173 + Math.sin(timeSec + i) * 40) % SCENE_W + SCENE_W) % SCENE_W;
      ctx.beginPath();
      ctx.ellipse(x, y, 68 + (i % 3) * 28, 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    let focusCol = battle.windowCol + 6;
    let focusRow = battle.windowRow + 5.5;
    const allShips: BattleShip[] = [];
    const wreckedShips: BattleShip[] = [];
    let attackerShip: BattleShip | null = null;
    for (const fl of battle.fleets) {
      for (const s of fl.ships) {
        if (s.isOut) wreckedShips.push(s);
        else allShips.push(s);
        if (s.ptr === battle.activeShipPtr && !s.isOut) {
          focusCol = s.col;
          focusRow = s.row;
          attackerShip = s;
        }
      }
    }

    // Reactive combat FX strictly from read-only crew / sunk diffing
    const curIds = new Set<number>();
    for (const fl of battle.fleets) {
      for (const s of fl.ships) {
        curIds.add(s.ptr);
        const prev = this.prevShips.get(s.ptr);
        if (prev && s.crew < prev.crew) {
          const dmg = prev.crew - s.crew;
          if (attackerShip && attackerShip.ptr !== s.ptr) {
            this.activeFx.push({ kind: 'cannon', col: attackerShip.col, row: attackerShip.row, bornAt: timeSec, duration: 0.55 });
          }
          this.activeFx.push({ kind: 'splash', col: s.col, row: s.row, bornAt: timeSec, duration: 0.72 });
          this.activeFx.push({ kind: 'dmg', col: s.col, row: s.row, bornAt: timeSec, duration: 1.15, text: `-${dmg}` });
        }
        this.prevShips.set(s.ptr, { crew: s.crew, isOut: s.isOut, col: s.col, row: s.row });
      }
    }
    if (curIds.size === 0 || this.prevShips.size > 40) this.prevShips.clear();
    this.activeFx = this.activeFx.filter((fx) => timeSec - fx.bornAt < fx.duration);
    const [fcx, fcy] = hexCenter(focusCol, focusRow);
    const screenCX = isSplit ? 290 : 540;
    const screenCY = 360;
    this.lastFocusCol = focusCol;
    this.lastFocusRow = focusRow;
    this.lastScreenCX = screenCX;
    this.lastScreenCY = screenCY;

    const toScreen = (col: number, row: number): [number, number] => {
      const [wx, wy] = hexCenter(col, row);
      return [Math.round(screenCX + (wx - fcx)), Math.round(screenCY + (wy - fcy))];
    };

    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.0);

    // Subtle tactical hex lattice
    const startCol = Math.max(0, Math.floor(focusCol - 12));
    const endCol = Math.min(51, Math.ceil(focusCol + 12));
    const startRow = Math.max(0, Math.floor(focusRow - 10));
    const endRow = Math.min(39, Math.ceil(focusRow + 10));

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(212, 188, 134, 0.16)';
    for (let r = startRow; r <= endRow; r++) {
      for (let c = startCol; c <= endCol; c++) {
        const [sx, sy] = toScreen(c, r);
        if (sx < -HEX_W || sx > SCENE_W + HEX_W || sy < -HEX_H || sy > SCENE_H + HEX_H) continue;
        drawHexPath(ctx, sx, sy, HEX_W / 2 - 2, HEX_H / 2 - 2);
        ctx.stroke();
      }
    }

    // Strict tactical hex highlights ONLY during grid selection
    if (battle.selectingGrid) {
      const isFacingPrompt = battle.promptText.includes('方向');
      const isAttackPrompt = battle.promptText.includes('進攻');
      for (const cf of battle.cellFlags) {
        const [sx, sy] = toScreen(cf.col, cf.row);
        if (sx < -HEX_W || sx > SCENE_W + HEX_W || sy < -HEX_H || sy > SCENE_H + HEX_H) continue;
        if ((cf.flag & 0x42) === 0x42) {
          ctx.fillStyle = `rgba(232, 72, 60, ${0.26 + 0.16 * pulse})`;
          ctx.strokeStyle = '#ff9884';
        } else if ((cf.flag & 0x41) === 0x41) {
          ctx.fillStyle = `rgba(240, 168, 60, ${0.28 + 0.16 * pulse})`;
          ctx.strokeStyle = '#ffd884';
        } else if (isFacingPrompt && (cf.flag & 0x10) !== 0) {
          ctx.fillStyle = 'rgba(92, 200, 248, 0.28)';
          ctx.strokeStyle = '#9fe2ff';
        } else if (!isAttackPrompt && (cf.flag & 0x80) !== 0) {
          ctx.fillStyle = 'rgba(72, 210, 132, 0.24)';
          ctx.strokeStyle = '#8ef5bc';
        } else {
          continue;
        }
        drawHexPath(ctx, sx, sy, HEX_W / 2 - 3, HEX_H / 2 - 3);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // Golden plotted movement path
    if (battle.path.length > 1) {
      ctx.strokeStyle = '#ffe588';
      ctx.lineWidth = 3;
      ctx.beginPath();
      battle.path.forEach((pt, idx) => {
        const [sx, sy] = toScreen(pt.col, pt.row);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      for (const pt of battle.path) {
        const [sx, sy] = toScreen(pt.col, pt.row);
        ctx.fillStyle = '#fff0b2';
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Pulsing antique-brass cursor during hex selection
    if (battle.selectingGrid) {
      const [csx, csy] = toScreen(battle.cursorCol, battle.cursorRow);
      ctx.strokeStyle = (Math.floor(timeSec * 4) & 1) ? '#fff5c8' : '#d6a444';
      ctx.lineWidth = 3;
      drawHexPath(ctx, csx, csy, HEX_W / 2 - 1, HEX_H / 2 - 1);
      ctx.stroke();
    }

    // Sunken / disabled wrecks rendered beneath live ships
    const wreckImg = this.imgs.fx_sinking_wreck;
    if (wreckImg) {
      for (const ws of wreckedShips) {
        const [sx, sy] = toScreen(ws.col, ws.row);
        if (sx < -100 || sx > SCENE_W + 100 || sy < -100 || sy > SCENE_H + 100) continue;
        const size = 78;
        const w = size * (wreckImg.width / Math.max(1, wreckImg.height));
        const bob = Math.sin(timeSec * 1.4 + ws.col) * 2.0;
        ctx.save();
        ctx.globalAlpha = 0.72;
        ctx.drawImage(wreckImg, sx - w / 2, sy - size + 24 + bob, w, size);
        ctx.restore();
      }
    }

    // Painter-sorted high-res Renaissance oil ships (all 16 ship types + 5 headings)
    const sorted = [...allShips].sort((a, b) => toScreen(a.col, a.row)[1] - toScreen(b.col, b.row)[1]);
    for (const s of sorted) {
      const [sx, sy] = toScreen(s.col, s.row);
      if (sx < -120 || sx > SCENE_W + 120 || sy < -120 || sy > SCENE_H + 120) continue;
      const isActive = s.ptr === battle.activeShipPtr;
      const bob = Math.sin(timeSec * 2.2 + s.col + s.row) * 2.5;
      const pick = resolveBattleShipSprite(s.shipType, s.isEnemy, s.isFlagship, s.face);
      const flip = pick.flipX;

      // Soft contact shadow & affiliation halo on sea surface
      ctx.fillStyle = 'rgba(8, 22, 40, 0.45)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 6, 36, 13, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isActive ? '#ffe98a' : s.isEnemy ? '#e86b58' : '#74c8f8';
      ctx.lineWidth = isActive ? 3 : 2;
      ctx.beginPath();
      ctx.ellipse(sx, sy + 6, 39, 15, 0, 0, Math.PI * 2);
      ctx.stroke();

      const img = this.imgs[pick.key] ?? (s.isEnemy ? this.imgs.ship_enemy : this.imgs.ship_player);
      const size = s.isFlagship ? 104 : 88;
      if (img) {
        const w = size * (img.width / Math.max(1, img.height));
        // Inverted wavy translucent water reflection
        ctx.save();
        ctx.globalAlpha = 0.24;
        ctx.translate(sx, sy + 14 + bob * 0.4);
        ctx.scale(flip ? -1 : 1, -0.45);
        ctx.drawImage(img, -w / 2, -size * 0.72, w, size);
        ctx.restore();

        // Crisp oil ship
        ctx.save();
        ctx.translate(sx, sy - size + 24 + bob);
        if (flip) ctx.scale(-1, 1);
        ctx.drawImage(img, -w / 2, 0, w, size);
        ctx.restore();
      }

      // Flagship crown badge
      if (s.isFlagship) {
        ctx.fillStyle = 'rgba(20, 14, 18, 0.88)';
        ctx.fillRect(sx - 12, sy - size + 6 + bob, 24, 14);
        ctx.fillStyle = s.isEnemy ? '#ff7b64' : '#f4d882';
        ctx.beginPath();
        ctx.moveTo(sx - 8, sy - size + 17 + bob);
        ctx.lineTo(sx - 8, sy - size + 9 + bob);
        ctx.lineTo(sx - 3, sy - size + 13 + bob);
        ctx.lineTo(sx, sy - size + 8 + bob);
        ctx.lineTo(sx + 3, sy - size + 13 + bob);
        ctx.lineTo(sx + 8, sy - size + 9 + bob);
        ctx.lineTo(sx + 8, sy - size + 17 + bob);
        ctx.closePath();
        ctx.fill();
      }

      // Clean serif crew pill bar
      const bw = 64;
      const bx = sx - bw / 2;
      const by = sy + 18;
      ctx.fillStyle = 'rgba(18, 12, 16, 0.90)';
      ctx.fillRect(bx - 2, by - 2, bw + 4, 11);
      ctx.strokeStyle = 'rgba(212, 174, 102, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx - 2, by - 2, bw + 4, 11);
      const pct = Math.max(0.05, Math.min(1, s.crew / 120));
      ctx.fillStyle = s.isEnemy ? '#d9604d' : '#58c986';
      ctx.fillRect(bx, by, Math.round(bw * pct), 7);

      ctx.font = 'bold 13px Songti TC, STSong, Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(18, 12, 16, 0.9)';
      ctx.fillText(String(s.crew), sx + 1, by + 12);
      ctx.fillStyle = '#fff3cf';
      ctx.fillText(String(s.crew), sx, by + 11);
    }

    // Active combat FX overlay (cannon flash, water splash, floating crew damage)
    for (const fx of this.activeFx) {
      const t = (timeSec - fx.bornAt) / fx.duration;
      const [sx, sy] = toScreen(fx.col, fx.row);
      const alpha = Math.max(0, 1 - t * t);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (fx.kind === 'cannon' && this.imgs.fx_cannon_flash) {
        const im = this.imgs.fx_cannon_flash;
        const sz = 78 + t * 28;
        const w = sz * (im.width / Math.max(1, im.height));
        ctx.drawImage(im, sx - w / 2, sy - sz * 0.85, w, sz);
      } else if (fx.kind === 'splash' && this.imgs.fx_water_splash) {
        const im = this.imgs.fx_water_splash;
        const sz = 82 + t * 34;
        const w = sz * (im.width / Math.max(1, im.height));
        ctx.drawImage(im, sx - w / 2, sy - sz * 0.82, w, sz);
      } else if (fx.kind === 'dmg' && fx.text) {
        ctx.font = 'bold 22px Songti TC, STSong, Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#1d0d0d';
        ctx.fillText(fx.text, sx + 1, sy - 64 - t * 36 + 1);
        ctx.fillStyle = '#ff9884';
        ctx.fillText(fx.text, sx, sy - 64 - t * 36);
      }
      ctx.restore();
    }

    this.baseTex.needsUpdate = true;
    this.postMat.uniforms.uTime.value = timeSec;
    const effectiveSlot = this.previewTimeSlot ?? snap.hud.timeSlot;
    this.postMat.uniforms.uMood.value = timeFromSlot(effectiveSlot).mood * 0.5;
    glRenderer.render(this.postScene, this.postCam);
  }
}
