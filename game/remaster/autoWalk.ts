/**
 * Town destination controller (user-selected instant door entry, with faithful BFS walk fallback).
 *
 * Behavior & fidelity guarantees:
 *  - Clicking a building / destination teleports ONLY the 8-byte position block DG[0xCB4..0xCBC)
 *    (scroll x/y + player screen x/y u16 words, via Observer.writeTownPositionBlock — no other guest
 *    memory byte is ever written by remaster code; money/date/items/ships/story flags stay read-only).
 *  - It lands on a WALKABLE NON-DOOR tile adjacent to the target (never on another door, never on an
 *    NPC), then sends ONE real ~80ms arrow-key tap into the target door tile. Door business hours,
 *    retreat step, story_lookup events, reputation branch and facility functions all run 100% inside
 *    the original 1994 MAIN.EXE `town_after_step` — instant travel is skipped walking only.
 *  - Once the step triggers door logic, it NEVER presses Enter or ESC: story cutscenes, closed-door
 *    notices and facility menus are left untouched for the player, and activeRoute is cleared.
 *  - Fallback when observer is not armed yet: classic real-key BFS walking (walkToClassic) with exact
 *    0000:6076 collision row `(ty + 1) * MAP_SIZE`, zero memory writes.
 *  - Cancels immediately on physical user keys, cancel button, token mismatch, or scene leaving 'port'.
 */
import { Key } from '../kernel/boot';
import type { Observer } from '../kernel/observe';
import type { InputGate } from './inputGate';
import { COVERED_FACILITIES, type ModelSnapshot, type TownDoor } from './model';

const MAP_SIZE = 96;
const PORT_BYTES = MAP_SIZE * MAP_SIZE;
const EDGE_BLOCK_TTL = 18;
const ROUTE_TIMEOUT_MS = 120_000;
const INSTANT_BUDGET_MS = 25_000;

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
  private routeMode: 'none' | 'instant' | 'classic' = 'none';
  private runToken = 0;
  private getSnap: () => ModelSnapshot;
  private input: InputGate;
  private obs: Observer | null = null;

  constructor(input: InputGate, getSnap: () => ModelSnapshot) {
    this.input = input;
    this.getSnap = getSnap;
  }

  attachObserver(obs: Observer): void {
    this.obs = obs;
  }

  async preload(): Promise<void> {
    try {
      const buf = await fetch('../data/portmaps.bin').then((r) => (r.ok ? r.arrayBuffer() : null));
      if (buf && buf.byteLength >= 101 * PORT_BYTES) this.portMaps = new Uint8Array(buf);
      else if (buf && buf.byteLength >= PORT_BYTES) this.portMaps = new Uint8Array(buf);
    } catch {
      this.portMaps = null;
    }
  }

  getActiveRoute(): ActiveRoute | null {
    if (this.activeRoute) {
      // Atomic with the caller's read: the moment town is no longer free of menus/boxes (or scene left
      // 'port'), report no active route even if the async watch loop hasn't run its next tick yet.
      const s = this.getSnap();
      const takenOver = s.scene !== 'port' || s.menu.open || s.menuHandlerOnStack
        || s.waitState.atMenu || (this.routeMode === 'instant' && s.waitState.boxWaiting);
      if (takenOver) {
        this.activeRoute = null;
        this.routeMode = 'none';
      }
    }
    return this.activeRoute;
  }

  cancel(): void {
    this.runToken += 1;
    this.activeRoute = null;
    this.routeMode = 'none';
  }

  /** Prefer the live 96x96 collision map in guest RAM (identical to portmaps.bin when loaded). */
  private getPortMap(portIndex: number): Uint8Array | null {
    const obs = this.obs;
    if (obs && obs.armed && obs.exeBase > 0) {
      try {
        const ptr = obs.readDgroup(0x3f4, 4);
        if (ptr.length === 4) {
          const mOff = ptr[0] | (ptr[1] << 8);
          const mSeg = ptr[2] | (ptr[3] << 8);
          if (mSeg >= 0x50 && mSeg < 0xa000) {
            // physical = mSeg*16 + mOff = dsPhys + relOff  (pure read via readDgroup's conventional-RAM path)
            const relOff = (mSeg - (obs.exeBase + 0x3815)) * 16 + mOff;
            if (relOff >= -(0x10000 * 40) && relOff < 0x90000) {
              const live = obs.readDgroup(relOff, PORT_BYTES);
              if (live.length === PORT_BYTES && live.some((b) => b !== 0)) return live;
            }
          }
        }
      } catch {
        // fall through to cached portmaps.bin
      }
    }
    if (!this.portMaps || portIndex < 0) return null;
    const off = portIndex * PORT_BYTES;
    if (off + PORT_BYTES > this.portMaps.byteLength) return null;
    return this.portMaps.subarray(off, off + PORT_BYTES);
  }

  /** Verbatim MAIN.EXE 0000:6076 terrain predicate for standing on (tx, ty). */
  private isTileWalkable(map: Uint8Array, tx: number, ty: number, thresh: [number, number, number]): boolean {
    if (tx < 0 || ty < 0 || tx >= MAP_SIZE - 1 || ty >= MAP_SIZE - 1) return false;
    const [t79, t7A, t7B] = thresh;
    if (t7A === 0 && t7B === 0) return true;
    const rowBelow = (ty + 1) * MAP_SIZE;
    const a = map[rowBelow + tx];
    const b = map[rowBelow + tx + 1];
    return a < t7A && (b < t79 || b >= t7A) && b < t7B;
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
    avoidTiles: Set<string>,
  ): Array<[number, number]> | null {
    const map = this.getPortMap(portIndex);
    if (!map) return null;
    if (startX === goalX && startY === goalY) return [];

    const startKey = startY * MAP_SIZE + startX;
    const goalKey = goalY * MAP_SIZE + goalX;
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
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE - 1 || ny >= MAP_SIZE - 1) continue;
        const nk = ny * MAP_SIZE + nx;
        if (prev[nk] !== -1) continue;
        const edgeKey = `${cx},${cy}>${nx},${ny}`;
        const blockedAt = tempBlocked.get(edgeKey);
        if (blockedAt !== undefined && stepIndex - blockedAt < EDGE_BLOCK_TTL) continue;
        const isGoal = nk === goalKey;
        if (!isGoal) {
          if (avoidTiles.has(`${nx},${ny}`)) continue;
          if (!this.isTileWalkable(map, nx, ny, thresh)) continue;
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

  /** Click a building -> instant-move next to its door and take one real step in (story left to player). */
  async startToDoor(door: TownDoor): Promise<void> {
    await this.instantTo(door.name, door.x, door.y, door, true);
  }

  async startToTile(tx: number, ty: number): Promise<void> {
    await this.instantTo(`(${tx}, ${ty})`, tx, ty, undefined, false);
  }

  private clearRouteIfToken(token: number): void {
    if (token === this.runToken) {
      this.activeRoute = null;
      this.routeMode = 'none';
    }
  }

  /** Write ONLY DG[0xCB4..0xCBC) (scroll x/y, screen player x/y) so hero lands on map tile (x, y). */
  private placeTownPositionOnly(x: number, y: number): boolean {
    const obs = this.obs;
    if (!obs || !obs.armed || obs.exeBase <= 0) return false;
    const sx = Math.min(Math.max(x - 12, 0), 0x48);
    const sy = Math.min(Math.max(y - 12, 0), 0x48);
    const px = x - sx;
    const py = y - sy;
    if (px < 0 || py < 0 || px > 0xff || py > 0xff || sx > 0xff || sy > 0xff) return false;
    const buf = new Uint8Array([
      sx & 0xff, (sx >> 8) & 0xff,
      sy & 0xff, (sy >> 8) & 0xff,
      px & 0xff, (px >> 8) & 0xff,
      py & 0xff, (py >> 8) & 0xff,
    ]);
    try {
      return obs.writeTownPositionBlock(buf);
    } catch {
      return false;
    }
  }

  /** Live absolute tile position from DG[0xCB4..0xCBB] (no state-poll lag). */
  private readLiveTile(): [number, number] | null {
    const obs = this.obs;
    if (!obs || !obs.armed) return null;
    try {
      const b = obs.readDgroup(0xcb4, 8);
      if (b.length !== 8) return null;
      const sx = b[0] | (b[1] << 8);
      const sy = b[2] | (b[3] << 8);
      const px = b[4] | (b[5] << 8);
      const py = b[6] | (b[7] << 8);
      return [sx + px, sy + py];
    } catch {
      return null;
    }
  }

  /** Before placing position, wait for free town loop; only pre-existing non-story street boxes paged. */
  private async waitIdleBeforePlace(token: number, maxWaitMs: number): Promise<'ready' | 'abort' | 'timeout'> {
    const t0 = Date.now();
    while (Date.now() - t0 < maxWaitMs) {
      if (token !== this.runToken) return 'abort';
      const s = this.getSnap();
      if (s.scene !== 'port' || s.menu.open || s.menuHandlerOnStack || s.waitState.atMenu) return 'abort';
      if (s.waitState.townFree && !s.waitState.boxWaiting) return 'ready';
      if (s.waitState.boxWaiting) {
        // Same guard as classic walk: resumeAfterBoxes refuses scene != 'port', menus and story dialogs
        const ok = await this.resumeAfterBoxes(token);
        if (!ok || token !== this.runToken) return 'abort';
        return 'ready';
      }
      await sleep(110);
    }
    return 'timeout';
  }

  /**
   * Instant travel: write only position block onto an adjacent walkable non-door tile, then send ONE
   * real direction key onto the target. Kernel's town_after_step handles hours/story/facility itself.
   */
  private async instantTo(label: string, goalX: number, goalY: number, door: TownDoor | undefined, isDoor: boolean): Promise<void> {
    this.cancel();
    const token = ++this.runToken;
    const obs = this.obs;
    const s0 = this.getSnap();
    if (!s0.town || s0.scene !== 'port') return;
    if (!obs || !obs.armed || obs.exeBase <= 0) {
      await this.walkToClassic(label, goalX, goalY, door);
      return;
    }

    this.activeRoute = { label, goalX, goalY, door, path: [] };
    this.routeMode = 'instant';
    const startedAt = Date.now();
    // [offsetX from goal, offsetY from goal] for standing tile; step direction derived from live pos
    const sideOffsets: Array<[number, number]> = [
      [0, 1],   // south of door -> press UP
      [-1, 0],  // west of door -> press RIGHT
      [1, 0],   // east of door -> press LEFT
      [0, -1],  // north of door -> press DOWN
    ];
    let rotate = 0;
    let outerRounds = 0;
    let doorLogicObserved = false;

    while (Date.now() - startedAt < INSTANT_BUDGET_MS && outerRounds < 3 && token === this.runToken) {
      outerRounds += 1;
      const ready = await this.waitIdleBeforePlace(token, 6_000);
      if (ready === 'abort' || token !== this.runToken) {
        this.clearRouteIfToken(token);
        return;
      }
      if (ready !== 'ready') continue;

      const cur = this.getSnap();
      if (!cur.town || cur.scene !== 'port') {
        this.clearRouteIfToken(token);
        return;
      }
      if (!isDoor && cur.town.playerX === goalX && cur.town.playerY === goalY) {
        this.clearRouteIfToken(token);
        return;
      }

      const avoid = this.otherDoorTiles(cur, door?.doorId);
      const map = this.getPortMap(cur.hud.portIndex);
      const thresh = cur.town.walkThresholds;
      // Merge live NPC table DG[0xCBC] (8 x 3 bytes x,y,dir) with snapshot NPCs so daytime NPC
      // movement between snapshots does not place hero onto an occupied tile or into a blocking NPC.
      const npcSet = new Set(cur.town.npcs.map((n) => `${n.x},${n.y}`));
      try {
        const nb = obs.readDgroup(0x0cbc, 24);
        if (nb.length === 24) {
          for (let k = 0; k < 8; k++) {
            const nx = nb[k * 3], ny = nb[k * 3 + 1];
            if (nx < 96 && ny < 96 && !(nx === 0 && ny === 0)) npcSet.add(`${nx},${ny}`);
          }
        }
      } catch { /* fall back to snapshot npcSet */ }
      if (npcSet.has(`${goalX},${goalY}`)) {
        // NPC currently standing on target door tile: give it half a second to step away before placing
        await sleep(500);
        continue;
      }
      const candidates: Array<[number, number]> = [];
      for (let i = 0; i < sideOffsets.length; i++) {
        const [ox, oy] = sideOffsets[(i + rotate) % sideOffsets.length];
        const ax = goalX + ox;
        const ay = goalY + oy;
        if (ax < 1 || ay < 1 || ax >= MAP_SIZE - 1 || ay >= MAP_SIZE - 1) continue;
        if (avoid.has(`${ax},${ay}`) || npcSet.has(`${ax},${ay}`)) continue;
        if (map && !this.isTileWalkable(map, ax, ay, thresh)) continue;
        candidates.push([ax, ay]);
      }
      rotate += 1;
      if (candidates.length === 0) {
        this.clearRouteIfToken(token);
        return;
      }

      let retryOuter = false;
      for (const [ax, ay] of candidates) {
        if (token !== this.runToken || Date.now() - startedAt >= INSTANT_BUDGET_MS) break;
        const tas0 = obs.hookHits('town_after_step');
        if (!this.placeTownPositionOnly(ax, ay)) continue;
        await sleep(240);

        const posNow = this.readLiveTile();
        if (!posNow) continue;
        const [px, py] = posNow;
        let stepKey: number | null = null;
        if (px + 1 === goalX && py === goalY) stepKey = Key.RIGHT;
        else if (px - 1 === goalX && py === goalY) stepKey = Key.LEFT;
        else if (px === goalX && py + 1 === goalY) stepKey = Key.DOWN;
        else if (px === goalX && py - 1 === goalY) stepKey = Key.UP;
        else if (px === goalX && py === goalY && !isDoor) {
          // Already on non-door goal tile: nothing left to do
          this.clearRouteIfToken(token);
          return;
        }
        if (stepKey === null) continue; // placement nudged away from adjacency; try next side

        const beforeStep = this.getSnap();
        if (token !== this.runToken || beforeStep.scene !== 'port') {
          this.clearRouteIfToken(token);
          return;
        }
        if (!beforeStep.waitState.townFree || beforeStep.menu.open || beforeStep.waitState.atMenu) continue;

        await this.input.tapKey(stepKey, 80);

        // Watch outcome. Never send any key after stepping on the door. If town_after_step has NOT
        // fired and hero has not reached the door tile within ~0.9s (swallowed step key / NPC block or
        // slide), bail out of THIS side immediately to try the next candidate instead of burning 4.8s.
        const tStep = Date.now();
        let tasFirstAt = 0;
        let sideFailedFast = false;
        while (Date.now() - tStep < 2_600 && token === this.runToken) {
          const s = this.getSnap();
          if (s.scene !== 'port') {
            this.clearRouteIfToken(token);
            return; // facility entered or story cutscene started -> hand over immediately
          }
          if (s.menu.open || s.waitState.atMenu || s.waitState.listWaiting || s.waitState.boxWaiting) {
            // Story dialogue / closed-door notice / facility menu -> leave untouched for player
            this.clearRouteIfToken(token);
            return;
          }
          if (obs.hookHits('town_after_step') > tas0) {
            doorLogicObserved = true;
            if (!tasFirstAt) tasFirstAt = Date.now();
            else if (Date.now() - tasFirstAt >= 1_100) {
              // Door logic ran and settled back into free town with no box/menu (closed refusal without box).
              this.clearRouteIfToken(token);
              return;
            }
          } else if (Date.now() - tStep >= 900) {
            const lp = this.readLiveTile();
            if (!lp || (isDoor && (lp[0] !== goalX || lp[1] !== goalY))) {
              sideFailedFast = true;
              break; // never reached door tile -> try next candidate side right away
            }
          }
          await sleep(80);
        }
        void sideFailedFast;

        // Timed out on this side (key flushed or NPC blocked so town_after_step never ran)
        if (token !== this.runToken) return;
        const sAfter = this.getSnap();
        if (sAfter.scene !== 'port') {
          this.clearRouteIfToken(token);
          return;
        }
        if (sAfter.menu.open || sAfter.menuHandlerOnStack || sAfter.waitState.atMenu) {
          this.clearRouteIfToken(token);
          return;
        }
        if (!sAfter.waitState.townFree || sAfter.waitState.boxWaiting) {
          retryOuter = true;
          break; // outer loop re-checks boxes/idle before trying next rotated side
        }
        // Still idle and door logic never fired -> try next candidate side right away
      }
      if (doorLogicObserved) {
        // Original door logic already ran and returned to plain town (closed-hours refusal): never re-slam.
        break;
      }
      // None of the sides triggered door logic yet (keys swallowed / NPC blocking): continue to next
      // rotated outer round within budget rather than aborting after only outerRounds == 1.
      await sleep(retryOuter ? 300 : 200);
    }
    this.clearRouteIfToken(token);
  }

  private otherDoorTiles(snap: ModelSnapshot, targetDoorId?: number): Set<string> {
    const s = new Set<string>();
    for (const d of snap.town?.doors ?? []) {
      if (d.doorId !== targetDoorId) s.add(`${d.x},${d.y}`);
    }
    return s;
  }

  private async walkToClassic(label: string, goalX: number, goalY: number, door?: TownDoor): Promise<void> {
    this.cancel();
    const token = ++this.runToken;
    const startedAt = Date.now();
    const edgeFails = new Map<string, number>();
    const tempBlocked = new Map<string, number>();
    const visitCounts = new Map<string, number>();
    let stepsDone = 0;
    let stallAt = '';
    let stallCount = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    let sinceImprove = 0;

    const s0 = this.getSnap();
    if (!s0.town || s0.scene !== 'port') return;

    // Initial thresholds fallback if kernel hasn't populated them yet
    let thresh = s0.town.walkThresholds;
    let path = this.computePath(s0.hud.portIndex, s0.town.playerX, s0.town.playerY, goalX, goalY, thresh, tempBlocked, 0, this.otherDoorTiles(s0, door?.doorId));
    if (!path) {
      path = this.computePath(s0.hud.portIndex, s0.town.playerX, s0.town.playerY, goalX, goalY, [21, 22, 27], tempBlocked, 0, this.otherDoorTiles(s0, door?.doorId));
      if (path) thresh = [21, 22, 27];
    }
    if (!path) return;
    if (path.length === 0) {
      // Already on the door tile; take one small real step off and back onto it only if not in a menu
      this.activeRoute = null;
    this.routeMode = 'classic';
      return;
    }

    bestDist = Math.abs(s0.town.playerX - goalX) + Math.abs(s0.town.playerY - goalY);
    this.activeRoute = { label, goalX, goalY, door, path };

    while (Date.now() - startedAt < ROUTE_TIMEOUT_MS && stepsDone < 320) {
      if (token !== this.runToken) return;
      const snap = this.getSnap();
      if (snap.scene !== 'port' || !snap.town) {
        this.activeRoute = null;
        return;
      }
      // Entered any facility (target door or accidental side door): navigation ends naturally
      if (COVERED_FACILITIES.has(snap.scene)) {
        this.activeRoute = null;
        return;
      }
      // Street-only pure text chatter boxes (in port, no menu) can be paged through and resumed.
      // Any story cutscene, choice menu, or prompt belongs to the player: stop route immediately so we
      // NEVER auto-answer plot questions or step back onto a door tile and re-trigger its story forever.
      if (!snap.waitState.townFree || snap.waitState.boxWaiting) {
        const okResume = await this.resumeAfterBoxes(token);
        if (!okResume || token !== this.runToken) {
          this.activeRoute = null;
          return;
        }
        continue; // re-read live position and replan BFS cleanly
      }
      if (snap.menu.open) {
        this.activeRoute = null;
        return;
      }

      const px = snap.town.playerX;
      const py = snap.town.playerY;
      // Net-progress watchdog: lateral slides or NPC shuffles move off-tile (resetting naive per-tile stall counters)
      // without ever getting closer to goal. Count only improvements to best Manhattan distance as real progress.
      const distNow = Math.abs(px - goalX) + Math.abs(py - goalY);
      if (distNow < bestDist) {
        bestDist = distNow;
        sinceImprove = 0;
      } else {
        sinceImprove += 1;
        if (sinceImprove >= 22) {
          // Boxed in by NPCs / oscillating between adjacent tiles for ~20s: hand control back cleanly
          this.activeRoute = null;
          return;
        }
      }
      if (px === goalX && py === goalY) {
        // Reached the goal tile; for a door the original town_after_step fires on arrival.
        this.activeRoute = null;
        return;
      }

      // Expire stale temporary edge blocks
      for (const [k, at] of tempBlocked) {
        if (stepsDone - at >= EDGE_BLOCK_TTL) tempBlocked.delete(k);
      }

      const curSnap = this.getSnap();
      if (!curSnap.town) { this.activeRoute = null; return; }
      const cx0 = curSnap.town.playerX;
      const cy0 = curSnap.town.playerY;

      // Recompute from live position when path is stale or drifted
      if (!path || path.length === 0 || Math.abs(path[0][0] - cx0) + Math.abs(path[0][1] - cy0) !== 1) {
        const avoid = this.otherDoorTiles(curSnap, door?.doorId);
        path = this.computePath(curSnap.hud.portIndex, cx0, cy0, goalX, goalY, curSnap.town.walkThresholds, tempBlocked, stepsDone, avoid);
        if (!path && tempBlocked.size > 0) {
          tempBlocked.clear();
          path = this.computePath(curSnap.hud.portIndex, cx0, cy0, goalX, goalY, curSnap.town.walkThresholds, tempBlocked, stepsDone, avoid);
        }
        if (!path) {
          // Last resort: allow walking over intermediate non-target door tiles? Never — wrong door entry changes rules.
          this.activeRoute = null;
          return;
        }
      }

      this.activeRoute = { label, goalX, goalY, door, path };
      const [nx, ny] = path[0];
      const dx = nx - cx0;
      const dy = ny - cy0;
      const key = dx === 1 ? Key.RIGHT : dx === -1 ? Key.LEFT : dy === 1 ? Key.DOWN : Key.UP;
      this.input.lastMoveDir = dx === 1 ? 'right' : dx === -1 ? 'left' : dy === 1 ? 'down' : 'up';

      // Abort cleanly if the player hasn't left the same tile for 12 attempts in a row
      const posSig = `${cx0},${cy0}`;
      if (posSig === stallAt) stallCount += 1;
      else { stallAt = posSig; stallCount = 1; }
      if (stallCount >= 12) {
        this.activeRoute = null;
        return;
      }

      await this.input.tapKey(key, 80);
      stepsDone += 1;

      // Watch for position change or leaving port scene
      let moved = false;
      let leftScene = false;
      for (let w = 0; w < 22; w++) {
        await sleep(28);
        if (token !== this.runToken) return;
        const after = this.getSnap();
        if (after.scene !== 'port' || !after.town) {
          leftScene = true;
          break;
        }
        if (after.town.playerX !== cx0 || after.town.playerY !== cy0) {
          moved = true;
          break;
        }
      }
      if (token !== this.runToken) return;
      if (leftScene) {
        this.activeRoute = null;
        return;
      }

      // Let bump / step animation settle before reading final tile
      const after = this.getSnap();
      if (!after.town || after.scene !== 'port') { this.activeRoute = null; return; }
      const ax = after.town.playerX;
      const ay = after.town.playerY;
      const edgeKey = `${cx0},${cy0}>${nx},${ny}`;

      if (ax === goalX && ay === goalY) {
        this.activeRoute = null;
        return;
      }

      if (moved || ax !== cx0 || ay !== cy0) {
        const posKey = `${ax},${ay}`;
        const visits = (visitCounts.get(posKey) ?? 0) + 1;
        visitCounts.set(posKey, visits);
        if (visits >= 4) {
          // Oscillating around an obstacle or NPC: blacklist the edge we just took for a while
          tempBlocked.set(`${ax},${ay}>${cx0},${cy0}`, stepsDone);
          tempBlocked.set(edgeKey, stepsDone);
          path = null;
          await sleep(400);
        } else if (ax === nx && ay === ny) {
          path.shift();
          edgeFails.delete(edgeKey);
        } else {
          // Lateral slide by MAIN.EXE: treat as a miss on this edge and replan from actual tile
          const fails = (edgeFails.get(edgeKey) ?? 0) + 1;
          edgeFails.set(edgeKey, fails);
          if (fails >= 1) tempBlocked.set(edgeKey, stepsDone);
          path = null;
        }
      } else {
        // Completely blocked: one retry, then temporary blacklist (handles wandering NPCs)
        const fails = (edgeFails.get(edgeKey) ?? 0) + 1;
        edgeFails.set(edgeKey, fails);
        if (fails >= 2) {
          tempBlocked.set(edgeKey, stepsDone);
          edgeFails.delete(edgeKey);
          path = null;
        } else {
          await sleep(180);
        }
      }
    }
    this.activeRoute = null;
  }

  /**
   * While a route is active, handle non-interactive text boxes by sending real Enter keys to MAIN.EXE.
   * NEVER answers choice menus: if a menu / non-text prompt opens, returns false so auto-walk stops
   * and lets the human decide. Returns true when the free town input loop is back.
   */
  private async resumeAfterBoxes(token: number): Promise<boolean> {
    const start = Date.now();
    let lastEnter = 0;
    while (Date.now() - start < 15_000) {
      if (token !== this.runToken) return false;
      const s = this.getSnap();
      // NEVER touch story cutscenes, facility menus, or non-port scenes
      if (s.scene !== 'port') return false;
      if (s.menu.open || s.menuHandlerOnStack || s.waitState.atMenu) return false;
      if (s.waitState.townFree && !s.waitState.boxWaiting) return true;
      if (s.waitState.boxWaiting) {
        const now = Date.now();
        if (now - lastEnter >= 760) {
          lastEnter = now;
          await this.input.tapKey(Key.ENTER, 80);
        }
      }
      await sleep(140);
    }
    return false;
  }

  private isTownHubMenu(_snap: ModelSnapshot): boolean {
    return false; // in town any open menu means walking must stop
  }
}
