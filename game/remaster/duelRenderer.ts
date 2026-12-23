/**
 * Native 1280x720 Renaissance Deck Duel Stage Renderer (`duelRenderer.ts`).
 *
 * Draws the 12 high-resolution transparent oil duelist poses on `#scene-fx`
 * directly over the Depth-2.5D `duel_deck` WebGL backdrop:
 *   - Player (facing right): duel_p_{idle,slash,thrust,heavy,parry,dodge,hit,down}
 *   - Enemy  (facing left):  duel_e_{idle,slash,thrust,heavy,parry,dodge,hit,down}
 *
 * Strictly read-only: driven 100% by `DuelSnapshot` from `MAIN.EXE`.
 */
import type { DuelSnapshot } from './model';
import { SCENE_H, SCENE_W } from './sceneRenderer';

const PLAYER_KEYS = [
  'duel_p_idle', 'duel_p_slash', 'duel_p_thrust', 'duel_p_heavy',
  'duel_p_parry', 'duel_p_dodge', 'duel_p_hit', 'duel_p_down',
] as const;

const ENEMY_KEYS = [
  'duel_e_idle', 'duel_e_slash', 'duel_e_parry', 'duel_e_hit',
  'duel_e_thrust', 'duel_e_heavy', 'duel_e_dodge', 'duel_e_down',
] as const;

export class DuelRenderer {
  private imgs: Record<string, HTMLImageElement | null> = {};

  async preload(): Promise<void> {
    const loadImg = (url: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });
    const keys = [...PLAYER_KEYS, ...ENEMY_KEYS];
    await Promise.all(keys.map(async (k) => {
      this.imgs[k] = await loadImg(`../assets/renaissance/duel/${k}.webp`);
    }));
  }

  private resolvePlayerPose(duel: DuelSnapshot): string {
    if (duel.finished && duel.playerHp <= 0) return 'duel_p_down';
    if (duel.playerHit) return 'duel_p_hit';
    if (duel.playerLunge !== 0 || duel.enemyHit) {
      if (duel.isPlayerAttacking) {
        if (duel.playerMove === 0) return 'duel_p_slash';
        if (duel.playerMove === 1) return 'duel_p_thrust';
        return 'duel_p_heavy';
      }
      return duel.playerMove === 2 ? 'duel_p_dodge' : 'duel_p_parry';
    }
    return duel.isPlayerAttacking ? 'duel_p_idle' : 'duel_p_parry';
  }

  private resolveEnemyPose(duel: DuelSnapshot): string {
    if (duel.finished && duel.enemyHp <= 0) return 'duel_e_down';
    if (duel.enemyHit) return 'duel_e_hit';
    if (duel.enemyLunge !== 0 || duel.playerHit) {
      if (!duel.isPlayerAttacking) {
        // enemyMove is low 2 bits of kernel duel exchange history (0/1/2): cycle 3 attack poses
        if (duel.enemyMove === 1) return 'duel_e_thrust';
        if (duel.enemyMove === 2 || duel.enemyMove === 3) return 'duel_e_heavy';
        return 'duel_e_slash';
      }
      // Enemy defending against player's attack
      return duel.playerMove === 2 ? 'duel_e_dodge' : 'duel_e_parry';
    }
    return duel.isPlayerAttacking ? 'duel_e_parry' : 'duel_e_idle';
  }

  render(ctx: CanvasRenderingContext2D, duel: DuelSnapshot, timeSec: number, isSplit: boolean): void {
    ctx.clearRect(0, 0, SCENE_W, SCENE_H);

    const centerX = isSplit ? 320 : 640;
    const spread = isSplit ? 124 : 186;
    const groundY = isSplit ? 548 : 596;
    const figH = isSplit ? 275 : 356;

    const breathe = Math.sin(timeSec * 3.1) * 4;
    const clashActive = duel.playerLunge !== 0 || duel.enemyLunge !== 0 || duel.playerHit || duel.enemyHit;
    const pShift = duel.playerLunge !== 0 ? Math.sign(duel.playerLunge) * (isSplit ? 42 : 76) : (duel.enemyHit ? (isSplit ? 36 : 64) : 0);
    const eShift = duel.enemyLunge !== 0 ? -Math.sign(duel.enemyLunge) * (isSplit ? 42 : 76) : (duel.playerHit ? -(isSplit ? 36 : 64) : 0);

    const px = centerX - spread + pShift;
    const ex = centerX + spread + eShift;

    // Soft contact shadows anchored to the timber deck
    ctx.fillStyle = 'rgba(10, 8, 12, 0.48)';
    ctx.beginPath();
    ctx.ellipse(px, groundY - 4, isSplit ? 68 : 96, isSplit ? 15 : 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(ex, groundY - 4, isSplit ? 68 : 96, isSplit ? 15 : 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Draw player
    const pImg = this.imgs[this.resolvePlayerPose(duel)] ?? this.imgs.duel_p_idle;
    if (pImg) {
      const pw = figH * (pImg.width / Math.max(1, pImg.height));
      ctx.save();
      if (duel.playerHit) ctx.filter = 'brightness(1.35) sepia(0.45) hue-rotate(-30deg)';
      ctx.drawImage(pImg, px - pw / 2, groundY - figH + breathe * (duel.finished ? 0.2 : 1), pw, figH);
      ctx.restore();
    }

    // Draw enemy
    const eImg = this.imgs[this.resolveEnemyPose(duel)] ?? this.imgs.duel_e_idle;
    if (eImg) {
      const ew = figH * (eImg.width / Math.max(1, eImg.height));
      ctx.save();
      if (duel.enemyHit) ctx.filter = 'brightness(1.35) sepia(0.45) hue-rotate(-30deg)';
      ctx.drawImage(eImg, ex - ew / 2, groundY - figH - breathe * 0.8, ew, figH);
      ctx.restore();
    }

    // Steel clash spark burst at center during active exchange
    if (clashActive) {
      const sx = (px + ex) * 0.5;
      const sy = groundY - figH * 0.52;
      const r = isSplit ? 54 : 84;
      const grad = ctx.createRadialGradient(sx, sy, 2, sx, sy, r);
      grad.addColorStop(0, 'rgba(255, 250, 210, 0.92)');
      grad.addColorStop(0.35, 'rgba(255, 200, 92, 0.55)');
      grad.addColorStop(1, 'rgba(255, 140, 42, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 244, 190, 0.85)';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + timeSec * 4.2;
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(ang) * 14, sy + Math.sin(ang) * 14);
        ctx.lineTo(sx + Math.cos(ang) * (r * 0.95), sy + Math.sin(ang) * (r * 0.95));
        ctx.stroke();
      }
    }

    // Dramatic crimson vignette pulse when player is hit
    if (duel.playerHit) {
      const vig = ctx.createRadialGradient(centerX, SCENE_H * 0.5, 120, centerX, SCENE_H * 0.5, 760);
      vig.addColorStop(0, 'rgba(180, 30, 20, 0)');
      vig.addColorStop(1, 'rgba(180, 30, 20, 0.34)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, SCENE_W, SCENE_H);
    }
  }
}
