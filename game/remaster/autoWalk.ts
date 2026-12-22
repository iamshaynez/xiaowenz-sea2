/**
 * Zero-risk BFS Auto-Walk controller for any 96x96 port map (portmaps.bin).
 *
 * Safety guarantees:
 *  - NEVER modifies guest RAM (no teleporting!). Sends ONLY real 80ms keyboard
 *    Arrow taps through InputGate so collision, NPC blocks, business hours,
 *    street story events, and clock ticks run 100% inside 1994 MAIN.EXE.
 *  - Immediately cancels when the user presses ANY physical key, presses ESC,
 *    leaves `port` scene (entered door / story triggered), or clicks cancel.
 *  - Uses TTL-based temporary edge blacklisting + single retry before marking
 *    an edge temporarily blocked so a single flushed key never permanently
 *    poisons narrow 1-tile alleys.
 */
import { Key } from '../kernel/boot';
import type { InputGate } from './inputGate';
import type { ModelSnapshot, TownDoor } from './model';

const MAP_SIZE = 96;
const PORT_BYTES = MAP_SIZE * MAP_SIZE;
const EDGE_BLOCK_TTL = 22;

export interface ActiveRoute {
  label: string;
  goalX: number;
  goalY: number;
  door?: TownDoor;
  path: Array<[number, number]>;
}

const DIRS: Array<[number, number, number]> = [
  [0, -1, Key.UP],
  [1, 0, Key.RIGHT],
  [0, 1, Key.DOWN],
  [-1, 0, Key.LEFT],
];

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export class AutoWalkController {
  private portMaps: Uint8Array | null = null;
  private activeRoute: ActiveRoute | null = null;
  private runToken = 0;
  private getSnap: () => ModelSnapshot;
  private input: InputGate;

  constructor(input: InputGate, getSnap: () => ModelSnapshot) {
    this.input = input;
    this.getSnap = getSnap;
  }

  async preload(): Promise<void> {
    try {
      const buf = await fetch('../data/portmaps.bin').then((r) => (r.ok ? r.arrayBuffer() : null));
      if (buf) this.portMaps = new Uint8Array(buf);
    } catch {
      this.portMaps = null;
    }
  }

  getActiveRoute(): ActiveRoute | null {
    return this.activeRoute;
  }

  cancel(): void {
    this.runToken += 1;
    this.activeRoute = null;
  }

  private getPortSlice(portIndex: number): Uint8Array | null {
    if (!this.portMaps || portIndex < 0) return null;
    const off = portIndex * PORT_BYTES;
    if (off + PORT_BYTES > this.portMaps.byteLength) return null;
    return this.portMaps.subarray(off, off + PORT_BYTES);
  }

  /** Verbatim walkability check matching MAIN.EXE 0000:6116 (town_tile_occupied). */
  private isTileWalkable(map: Uint8Array, tx: number, ty: number, thresh: [number, number, number]): boolean {
    if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) return false;
    const [t79, t7A, t7B] = thresh;
    const tid = map[ty * MAP_SIZE + tx];
    const tidR = tx + 1 < MAP_SIZE ? map[ty * MAP_SIZE + tx + 1] : 255;
    if (t7A === 0 && t7B === 0) return true; // thresholds not yet loaded
    return tid < t7A && (tidR < t79 || tidR >= t7A) && tidR < t7B;
  }

  computePath(
    portIndex: number,
    startX: number,
    startY: number,
    goalX: number,
    goalY: number,
    thresh: [number, number, number],
    tempBlocked: Map<string, number>,
    stepIndex: number,
    npcTiles: Set<string>,
  ): Array<[number, number]> | null {
    const map = this.getPortSlice(portIndex);
    if (!map) return null;

    const startKey = startY * MAP_SIZE + startX;
    const goalKey = goalY * MAP_SIZE + goalX;
    if (startKey === goalKey) return [[goalX, goalY]];

    const prev = new Int32Array(MAP_SIZE * MAP_SIZE);
    prev.fill(-1);
    prev[startKey] = startKey;
    const queue: number[] = [startKey];
    let qHead = 0;

    while (qHead < queue.length) {
      const cur = queue[qHead++];
      const cx = cur % MAP_SIZE;
      const cy = Math.floor(cur / MAP_SIZE);
      if (cur === goalKey) break;

      for (const [dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        const nk = ny * MAP_SIZE + nx;
        if (prev[nk] !== -1) continue;
        const edgeKey = `${cx},${cy}>${nx},${ny}`;
        const blockedAt = tempBlocked.get(edgeKey);
        if (blockedAt !== undefined && stepIndex - blockedAt < EDGE_BLOCK_TTL) continue;
        const isGoal = nk === goalKey;
        if (!isGoal) {
          if (!this.isTileWalkable(map, nx, ny, thresh)) continue;
          if (npcTiles.has(`${nx},${ny}`)) continue;
        }
        prev[nk] = cur;
        queue.push(nk);
      }
    }

    if (prev[goalKey] === -1) return null;
    const path: Array<[number, number]> = [];
    let node = goalKey;
    while (node !== startKey) {
      path.push([node % MAP_SIZE, Math.floor(node / MAP_SIZE)]);
      node = prev[node];
    }
    path.reverse();
    return path;
  }

  async startToDoor(door: TownDoor): Promise<void> {
    await this.walkTo(door.name, door.x, door.y, door);
  }

  async startToTile(tx: number, ty: number): Promise<void> {
    await this.walkTo(`(${tx}, ${ty})`, tx, ty);
  }

  private async walkTo(label: string, goalX: number, goalY: number, door?: TownDoor): Promise<void> {
    this.cancel();
    const token = ++this.runToken;
    const edgeFails = new Map<string, number>();
    const tempBlocked = new Map<string, number>();
    const visitCounts = new Map<string, number>();

    const buildNpcSet = (s: ModelSnapshot) => {
      const set = new Set<string>();
      for (const n of s.town?.npcs ?? []) set.add(`${n.x},${n.y}`);
      return set;
    };

    const s0 = this.getSnap();
    if (!s0.town || s0.scene !== 'port') return;
    let path = this.computePath(
      s0.hud.portIndex,
      s0.town.playerX,
      s0.town.playerY,
      goalX,
      goalY,
      s0.town.walkThresholds,
      tempBlocked,
      0,
      buildNpcSet(s0),
    );
    // Fallback without strict threshold check if kernel threshold bytes weren't initialized cleanly
    if (!path) {
      path = this.computePath(
        s0.hud.portIndex,
        s0.town.playerX,
        s0.town.playerY,
        goalX,
        goalY,
        [255, 255, 255],
        tempBlocked,
        0,
        new Set(),
      );
    }
    if (!path || path.length === 0) return;

    this.activeRoute = { label, goalX, goalY, door, path };
    let retries = 0;

    for (let safety = 0; safety < 340; safety++) {
      if (token !== this.runToken) return;
      // Expire old temporary edge blocks
      for (const [k, at] of tempBlocked) {
        if (safety - at >= EDGE_BLOCK_TTL) tempBlocked.delete(k);
      }

      const snap = this.getSnap();
      if (snap.scene !== 'port' || !snap.town) {
        this.activeRoute = null;
        return;
      }
      const px = snap.town.playerX;
      const py = snap.town.playerY;
      if (px === goalX && py === goalY) {
        this.activeRoute = null;
        return;
      }

      // Wait briefly until town input loop is free (keys sent during animation are flushed by MAIN.EXE)
      let waited = 0;
      while (waited < 16 && token === this.runToken) {
        const cur = this.getSnap();
        if (cur.scene !== 'port') {
          this.activeRoute = null;
          return;
        }
        if (cur.waitState.townFree) break;
        await sleep(50);
        waited++;
      }
      if (token !== this.runToken) return;

      // Recompute path from live position if drifted or empty
      if (!path || path.length === 0 || Math.abs(path[0][0] - px) + Math.abs(path[0][1] - py) !== 1) {
        path = this.computePath(
          snap.hud.portIndex, px, py, goalX, goalY,
          snap.town.walkThresholds, tempBlocked, safety, buildNpcSet(snap),
        );
        if (!path && tempBlocked.size > 0) {
          tempBlocked.clear();
          path = this.computePath(
            snap.hud.portIndex, px, py, goalX, goalY,
            snap.town.walkThresholds, tempBlocked, safety, buildNpcSet(snap),
          );
        }
        if (!path) {
          path = this.computePath(
            snap.hud.portIndex, px, py, goalX, goalY,
            snap.town.walkThresholds, tempBlocked, safety, new Set(),
          );
        }
        if (!path || path.length === 0) {
          this.activeRoute = null;
          return;
        }
      }

      this.activeRoute = { label, goalX, goalY, door, path };
      const [nx, ny] = path[0];
      const dx = nx - px;
      const dy = ny - py;
      const key = dx === 1 ? Key.RIGHT : dx === -1 ? Key.LEFT : dy === 1 ? Key.DOWN : Key.UP;
      this.input.lastMoveDir = dx === 1 ? 'right' : dx === -1 ? 'left' : dy === 1 ? 'down' : 'up';

      await this.input.tapKey(key, 80);

      // Wait up to 520ms (20 x 26ms) for player tile to advance OR scene to change (door entered!)
      let moved = false;
      let newX = px;
      let newY = py;
      for (let w = 0; w < 20; w++) {
        await sleep(26);
        if (token !== this.runToken) return;
        const after = this.getSnap();
        if (after.scene !== 'port' || !after.town) {
          this.activeRoute = null;
          return;
        }
        if (after.town.playerX !== px || after.town.playerY !== py) {
          moved = true;
          newX = after.town.playerX;
          newY = after.town.playerY;
          break;
        }
      }

      const edgeKey = `${px},${py}>${nx},${ny}`;
      if (moved) {
        retries = 0;
        const posKey = `${newX},${newY}`;
        const visits = (visitCounts.get(posKey) ?? 0) + 1;
        visitCounts.set(posKey, visits);
        // Clear any prior failure entries originating from previous tile
        for (const k of edgeFails.keys()) {
          if (k.startsWith(`${px},${py}>`)) edgeFails.delete(k);
        }
        if (visits >= 3) {
          // Likely oscillating around a wandering NPC — pause briefly & let NPC clear the alley
          tempBlocked.set(`${newX},${newY}>${px},${py}`, safety);
          await sleep(600);
          path = null;
        } else if (newX === nx && newY === ny) {
          path.shift();
        } else {
          // Lateral slide happened in MAIN.EXE — recompute cleanly from actual new tile
          path = null;
        }
      } else {
        const fails = (edgeFails.get(edgeKey) ?? 0) + 1;
        edgeFails.set(edgeKey, fails);
        retries++;
        if (fails >= 2) {
          tempBlocked.set(edgeKey, safety);
          edgeFails.delete(edgeKey);
          path = null;
        } else {
          // First miss: wait briefly for townFree and retry the same step once before blacklisting
          await sleep(160);
        }
        if (retries >= 24) {
          this.activeRoute = null;
          return;
        }
      }
    }
    this.activeRoute = null;
  }
}
