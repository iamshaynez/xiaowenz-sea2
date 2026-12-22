import {
  PORT_MAP_SIZE,
  getPort,
  isFacilityOpen,
  type FacilityId,
  FACILITIES,
} from '../data/orthodoxData';
import { advanceClock, pushLog, type GameState } from '../state/gameState';

const SIGN_TO_FACILITY: Record<number, FacilityId> = {
  80: 'market',
  81: 'tavern',
  83: 'shipyard',
  100: 'harbor',
  215: 'inn',
  224: 'bank',
  233: 'guild',
  234: 'palace',
  235: 'itemshop',
  236: 'church',
};

export interface TownDoor {
  facilityId: FacilityId;
  x: number; // walkable tile in front of door
  y: number;
  signX: number;
  signY: number;
}

export class PortTownSystem {
  private portMaps: Uint8Array | null = null;
  private chipImages: Map<number, HTMLImageElement> = new Map();
  private loaded = false;
  private currentPortIndex = -1;
  private doors: TownDoor[] = [];
  private walkPath: Array<{ x: number; y: number }> = [];
  private stepAccum = 0;

  async load(): Promise<void> {
    if (this.loaded) return;
    const res = await fetch('/data/portmaps.bin');
    if (res.ok) {
      const buf = await res.arrayBuffer();
      this.portMaps = new Uint8Array(buf);
    }
    const loads = Array.from({ length: 7 }, (_, i) => {
      return new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          this.chipImages.set(i, img);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = `/assets/portchips/region_${i}.png`;
      });
    });
    await Promise.all(loads);
    this.loaded = true;
  }

  isLoaded(): boolean {
    return this.loaded && this.portMaps !== null;
  }

  getChipImage(regionIndex: number): HTMLImageElement | null {
    return this.chipImages.get(regionIndex) || this.chipImages.get(0) || null;
  }

  getActiveMapSlice(portId: string): Uint8Array | null {
    if (!this.portMaps) return null;
    const p = getPort(portId);
    const stride = PORT_MAP_SIZE * PORT_MAP_SIZE;
    const maxIdx = Math.floor(this.portMaps.length / stride) - 1;
    const idx = Math.max(0, Math.min(maxIdx, p.portIndex));
    const start = idx * stride;
    return this.portMaps.subarray(start, start + stride);
  }

  getTile(map: Uint8Array, x: number, y: number): number {
    if (x < 0 || y < 0 || x >= PORT_MAP_SIZE || y >= PORT_MAP_SIZE) return 63;
    return map[y * PORT_MAP_SIZE + x];
  }

  isWalkableTile(tid: number): boolean {
    // Verified on Lisbon PORTMAP[0]: roads=[3,4,5], ground=[0,1,2,3,4,5,7,8,10], quay=[14], water=[63]
    // Tile 11..15 are stone quay/edge pavements; keep walls/roofs/water blocked.
    if (tid <= 10) return true;
    if (tid === 14 || tid === 15) return true;
    return false;
  }

  isWalkable(portId: string, x: number, y: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 1 || iy < 2 || ix >= PORT_MAP_SIZE - 1 || iy >= PORT_MAP_SIZE - 1) return false;
    const map = this.getActiveMapSlice(portId);
    if (!map) return true;
    // Allow standing right on any detected doorway tile
    if (this.doors.some((d) => Math.abs(d.x - ix) <= 0 && Math.abs(d.y - iy) <= 0)) return true;
    return this.isWalkableTile(this.getTile(map, ix, iy));
  }

  private findNearestWalkable(map: Uint8Array, cx: number, cy: number): { x: number; y: number } {
    for (let r = 0; r <= 8; r++) {
      for (let dy = 0; dy <= r; dy++) {
        for (const sdy of dy === 0 ? [0] : [dy, -dy]) {
          for (let dx = -r; dx <= r; dx++) {
            const nx = Math.max(2, Math.min(PORT_MAP_SIZE - 3, cx + dx));
            const ny = Math.max(3, Math.min(PORT_MAP_SIZE - 3, cy + sdy));
            if (this.isWalkableTile(this.getTile(map, nx, ny))) {
              return { x: nx, y: ny };
            }
          }
        }
      }
    }
    return { x: cx, y: cy };
  }

  ensureDoors(portId: string): TownDoor[] {
    const p = getPort(portId);
    if (this.currentPortIndex === p.portIndex && this.doors.length > 0) return this.doors;
    this.currentPortIndex = p.portIndex;
    this.doors = [];
    const map = this.getActiveMapSlice(portId);
    if (!map) {
      this.doors = FACILITIES.map((f) => ({
        facilityId: f.id,
        x: f.doorTile.x,
        y: f.doorTile.y,
        signX: f.doorTile.x,
        signY: f.doorTile.y - 2,
      }));
      return this.doors;
    }

    const found = new Map<FacilityId, TownDoor>();
    // 1. Prefer EXACT 1994 ZA_DAT.DAT building coordinates from ports_130.json!
    if (p.doors) {
      for (const f of FACILITIES) {
        const pair = p.doors[f.id];
        if (!pair) continue;
        const [sx, sy] = pair;
        const target = this.findNearestWalkable(map, Math.max(2, sx), Math.min(PORT_MAP_SIZE - 3, sy + 2));
        found.set(f.id, { facilityId: f.id, x: target.x, y: target.y, signX: sx, signY: sy });
      }
    }

    // 2. Fill any missing slots via authentic KOEI signage tile scan
    for (let y = 0; y < PORT_MAP_SIZE; y++) {
      for (let x = 0; x < PORT_MAP_SIZE; x++) {
        const tid = map[y * PORT_MAP_SIZE + x];
        const fac = SIGN_TO_FACILITY[tid];
        if (!fac || found.has(fac)) continue;
        const target = this.findNearestWalkable(map, Math.max(2, x - 1), Math.min(PORT_MAP_SIZE - 3, y + 2));
        found.set(fac, { facilityId: fac, x: target.x, y: target.y, signX: x, signY: y });
      }
    }

    // For Lisbon (portIndex 0), keep exact verified castle-gate palace coordinate
    if (p.portIndex === 0) {
      const palacePos = this.findNearestWalkable(map, 49, 10);
      found.set('palace', { facilityId: 'palace', x: palacePos.x, y: palacePos.y, signX: 49, signY: 8 });
      const guildSrc = map[49 * PORT_MAP_SIZE + 71];
      if (guildSrc === 233) {
        const gPos = this.findNearestWalkable(map, 70, 51);
        found.set('guild', { facilityId: 'guild', x: gPos.x, y: gPos.y, signX: 71, signY: 49 });
      }
    }

    // Ensure all 10 orthodox facilities have a valid doorway in every port
    const harborPos = found.get('harbor') || { facilityId: 'harbor' as FacilityId, x: 55, y: 69, signX: 56, signY: 67 };
    for (const f of FACILITIES) {
      if (!found.has(f.id)) {
        const fallback = this.findNearestWalkable(
          map,
          Math.min(PORT_MAP_SIZE - 6, Math.max(6, harborPos.x + (f.doorTile.x - 55) / 2 | 0)),
          Math.min(PORT_MAP_SIZE - 6, Math.max(12, harborPos.y - 12)),
        );
        found.set(f.id, { facilityId: f.id, x: fallback.x, y: fallback.y, signX: fallback.x, signY: fallback.y - 1 });
      }
    }

    this.doors = Array.from(found.values());
    return this.doors;
  }

  getDoors(portId: string): TownDoor[] {
    return this.ensureDoors(portId);
  }

  getDoor(portId: string, facilityId: FacilityId): TownDoor {
    const doors = this.ensureDoors(portId);
    return doors.find((d) => d.facilityId === facilityId) || doors[0];
  }

  spawnAtHarbor(state: GameState): void {
    this.walkPath = [];
    const harbor = this.getDoor(state.currentPortId, 'harbor');
    state.walkerX = harbor.x;
    state.walkerY = harbor.y;
    state.walkerFacing = 'n';
    state.nearbyFacility = 'harbor';
  }

  setWalkTarget(state: GameState, targetX: number, targetY: number): boolean {
    const map = this.getActiveMapSlice(state.currentPortId);
    if (!map) return false;
    const sx = Math.round(state.walkerX);
    const sy = Math.round(state.walkerY);
    const goal = this.findNearestWalkable(
      map,
      Math.max(2, Math.min(PORT_MAP_SIZE - 3, Math.round(targetX))),
      Math.max(2, Math.min(PORT_MAP_SIZE - 3, Math.round(targetY))),
    );
    const gx = goal.x;
    const gy = goal.y;
    if (sx === gx && sy === gy) {
      this.walkPath = [];
      return true;
    }

    // BFS shortest path over real 96x96 town map
    const total = PORT_MAP_SIZE * PORT_MAP_SIZE;
    const prev = new Int32Array(total).fill(-1);
    const visited = new Uint8Array(total);
    const q = new Int32Array(total);
    let head = 0;
    let tail = 0;
    const startIdx = sy * PORT_MAP_SIZE + sx;
    const goalIdx = gy * PORT_MAP_SIZE + gx;
    q[tail++] = startIdx;
    visited[startIdx] = 1;

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let found = false;
    while (head < tail) {
      const cur = q[head++];
      if (cur === goalIdx) {
        found = true;
        break;
      }
      const cx = cur % PORT_MAP_SIZE;
      const cy = (cur / PORT_MAP_SIZE) | 0;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 1 || ny < 2 || nx >= PORT_MAP_SIZE - 1 || ny >= PORT_MAP_SIZE - 1) continue;
        const ni = ny * PORT_MAP_SIZE + nx;
        if (visited[ni]) continue;
        if (ni !== goalIdx && !this.isWalkableTile(map[ni]) && !this.doors.some((d) => d.x === nx && d.y === ny)) {
          continue;
        }
        visited[ni] = 1;
        prev[ni] = cur;
        q[tail++] = ni;
      }
    }

    if (!found) {
      // Fallback: direct gentle move if isolated by decorative border tile
      this.walkPath = [{ x: gx, y: gy }];
      return false;
    }

    const path: Array<{ x: number; y: number }> = [];
    let cur = goalIdx;
    while (cur !== startIdx && cur !== -1) {
      path.push({ x: cur % PORT_MAP_SIZE, y: (cur / PORT_MAP_SIZE) | 0 });
      cur = prev[cur];
    }
    path.reverse();
    this.walkPath = path;
    return true;
  }

  walkToFacility(state: GameState, facilityId: FacilityId): void {
    const door = this.getDoor(state.currentPortId, facilityId);
    this.setWalkTarget(state, door.x, door.y);
  }

  clearWalkPath(): void {
    this.walkPath = [];
  }

  hasActivePath(): boolean {
    return this.walkPath.length > 0;
  }

  step(state: GameState, dt: number, keys: Set<string>): boolean {
    this.ensureDoors(state.currentPortId);
    let dx = 0;
    let dy = 0;
    if (keys.has('w') || keys.has('arrowup')) dy -= 1;
    if (keys.has('s') || keys.has('arrowdown')) dy += 1;
    if (keys.has('a') || keys.has('arrowleft')) dx -= 1;
    if (keys.has('d') || keys.has('arrowright')) dx += 1;

    const speed = 11.5; // tiles/sec for crisp responsive town walking
    let moved = 0;

    if (dx !== 0 || dy !== 0) {
      this.walkPath = [];
      const len = Math.hypot(dx, dy);
      const nx = state.walkerX + (dx / len) * speed * dt;
      const ny = state.walkerY + (dy / len) * speed * dt;
      const ox = state.walkerX;
      const oy = state.walkerY;
      if (this.isWalkable(state.currentPortId, nx, ny)) {
        state.walkerX = nx;
        state.walkerY = ny;
      } else if (this.isWalkable(state.currentPortId, nx, state.walkerY)) {
        state.walkerX = nx;
      } else if (this.isWalkable(state.currentPortId, state.walkerX, ny)) {
        state.walkerY = ny;
      }
      moved = Math.hypot(state.walkerX - ox, state.walkerY - oy);
      if (Math.abs(dx) >= Math.abs(dy)) state.walkerFacing = dx > 0 ? 'e' : 'w';
      else state.walkerFacing = dy > 0 ? 's' : 'n';
    } else if (this.walkPath.length > 0) {
      const next = this.walkPath[0];
      const tx = next.x - state.walkerX;
      const ty = next.y - state.walkerY;
      const dist = Math.hypot(tx, ty);
      const stepDist = speed * 1.15 * dt;
      if (dist <= stepDist) {
        state.walkerX = next.x;
        state.walkerY = next.y;
        this.walkPath.shift();
        moved = dist;
      } else {
        state.walkerX += (tx / dist) * stepDist;
        state.walkerY += (ty / dist) * stepDist;
        moved = stepDist;
      }
      if (Math.abs(tx) >= Math.abs(ty)) state.walkerFacing = tx > 0 ? 'e' : 'w';
      else state.walkerFacing = ty > 0 ? 's' : 'n';
    }

    if (moved > 0) {
      this.stepAccum += moved;
      if (this.stepAccum >= 6) {
        const ticks = Math.floor(this.stepAccum / 6);
        this.stepAccum -= ticks * 6;
        advanceClock(state, ticks * 5); // +5 game min per ~6 tiles walked
      }
    }

    // Update nearby facility door proximity
    let closest: FacilityId | null = null;
    let bestD = 2.6;
    for (const d of this.doors) {
      const dist = Math.hypot(d.x - state.walkerX, d.y - state.walkerY);
      if (dist < bestD) {
        bestD = dist;
        closest = d.facilityId;
      }
    }
    const changed = state.nearbyFacility !== closest;
    state.nearbyFacility = closest;
    return changed;
  }

  enterFacility(state: GameState, facilityId: FacilityId): { ok: boolean; secret: boolean; message: string } {
    const status = isFacilityOpen(facilityId, state.hour);
    if (!status.open) {
      pushLog(state, `${FACILITIES.find((f) => f.id === facilityId)?.name}：${status.reason}`);
      return { ok: false, secret: false, message: status.reason };
    }
    state.modal = facilityId;
    if (status.secret) {
      pushLog(state, '【传闻应验】道具店深夜秘密开门，稀有珍品正在低语等待买主！');
    }
    return { ok: true, secret: status.secret, message: status.reason };
  }
}
