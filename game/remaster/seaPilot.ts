/**
 * Sea route autopilot (路線 A：城市之間航點自動巡航，只允許已發現港口).
 *
 * Rules & fidelity:
 *  - ZERO guest memory writes. Every steering input is a real digit-key tap ('1'..'9' compass layout)
 *    through InputGate, and docking runs the real F4 -> 靠港 -> 是 menu via real keys.
 *  - Discovered-port gate is identical to the original 「委任」 list builder at 0FEA:321A:
 *    port_name_record[i] (+0x15 byte & 0x10) for i in 0..129, read live from DGROUP. Undiscovered
 *    ports are never listed and are rejected again inside startCruiseToPort.
 *  - Routing uses ONLY the exact WORLDMAP water cells (worldmap_2160x1080.bin, 1:1 with fleet x/y
 *    world units) with center-water + >=11/16 water block test, restricted to the main global ocean
 *    connected component, plus no-corner-cutting diagonal moves.
 *  - Heading keys use the kernel's sea_turn table DG+0xA9D8 (verified numpad compass layout):
 *    N(0)='8', NE(1)='9', E(2)='6', SE(3)='3', S(4)='2', SW(5)='1', W(6)='4', NW(7)='7'.
 *    Manual digit keys also clear kernel auto-sail bits in DG[0x1005] (1FD9:1260) so controllers never fight.
 *  - Pauses immediately on battle / encounter / story / menus / dialogue boxes and hands control to
 *    the player. Auto-resumes when back on free sea unless user manually paused or cancelled.
 */
import { Key } from '../kernel/boot';
import type { Observer } from '../kernel/observe';
import type { InputGate } from './inputGate';
import { cultureFromArea, type ModelSnapshot } from './model';

const WORLD_W = 2160;
const WORLD_H = 1080;
const CELL = 4;
const GW = WORLD_W / CELL; // 540
const GH = WORLD_H / CELL; // 270
const GN = GW * GH;

const PORT_NAME_OFF = 0x5f54;
const PORT_NAME_STRIDE = 22;
const PORT_REC_OFF = 0x6a80;
const PORT_REC_STRIDE = 37;
const DISCOVERED_FLAG = 0x10; // verified in 0FEA:321A (test byte [rec+0x15], 0x10)

// heading index h (0=N,1=NE,2=E,3=SE,4=S,5=SW,6=W,7=NW) -> digit key code
const DIGIT_KEY_BY_HEADING = [Key['8'], Key['9'], Key['6'], Key['3'], Key['2'], Key['1'], Key['4'], Key['7']];
// atan2 octant (0=E,1=SE,2=S,3=SW,4=W,5=NW,6=N,7=NE) -> heading index h
const HEADING_BY_OCTANT = [2, 3, 4, 5, 6, 7, 0, 1];
// heading h: 0=N,1=NE,2=E,3=SE,4=S,5=SW,6=W,7=NW -> unit direction (world x east, y south)
const DIR_BY_HEADING: Array<[number, number]> = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];

function u16(b: ArrayLike<number>, o: number): number {
  return (b[o] | (b[o + 1] << 8)) >>> 0;
}

function wrapWorldX(x: number): number {
  const m = x % WORLD_W;
  return m < 0 ? m + WORLD_W : m;
}

function wrapDx(dx: number): number {
  let d = dx % WORLD_W;
  if (d > WORLD_W / 2) d -= WORLD_W;
  else if (d < -WORLD_W / 2) d += WORLD_W;
  return d;
}

function distWrap(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(wrapDx(bx - ax), by - ay);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface DiscoveredSeaPort {
  id: number;
  name: string;
  x: number;
  y: number;
  cultureRegion: number;
  distance: number;
}

export type SeaCruisePhase = 'idle' | 'routing' | 'cruising' | 'docking' | 'paused' | 'arrived';

export interface SeaCruiseState {
  active: boolean;
  targetPortId: number;
  targetName: string;
  phase: SeaCruisePhase;
  userPaused: boolean;
  pausedReason: string;
  waypointsLeft: number;
  currentWaypoint?: [number, number] | null;
  distanceToTarget: number;
  etaSeconds: number | null;
  elapsedSeconds: number;
  note: string;
  arrivedAt: number;
  steerHeading?: number;
}

interface GridCell {
  gx: number;
  gy: number;
  dist: number;
}

export class SeaPilot {
  private input: InputGate;
  private getSnap: () => ModelSnapshot;
  private obs: Observer | null = null;

  private gridPromise: Promise<boolean> | null = null;
  private pass: Uint8Array | null = null;
  private mainComp: Uint8Array | null = null;
  private wmBytes: Uint8Array | null = null;

  private runToken = 0;
  private active = false;
  private userPaused = false;
  private wasAutoPaused = false;
  private phase: SeaCruisePhase = 'idle';
  private pausedReason = '';
  private note = '';
  private targetPortId = -1;
  private targetName = '';
  private targetX = 0;
  private targetY = 0;
  private arrivedAt = 0;

  private waypoints: Array<[number, number]> = [];
  private suffixLen: number[] = [];
  private wpIdx = 0;
  private lastPlanAt = 0;
  private replanNeeded = true;
  private goalCandidates: GridCell[] = [];
  private goalCandIdx = 0;
  private lastKeyAt = 0;
  private dockAttempts = 0;
  private lastApproachChangeAt = 0;
  private startedAt = 0;
  private distSamples: Array<{ t: number; x: number; y: number }> = [];
  private lastShipPos: { x: number; y: number } | null = null;
  private lastMoveAt = 0;
  private lastMoveRefPos: { x: number; y: number } | null = null;
  private lastSteerHeading = -1;

  constructor(input: InputGate, getSnap: () => ModelSnapshot) {
    try { this.cruiseAutoSkipWeather = localStorage.getItem('remaster_cruise_auto_skip') === '1'; } catch { /* ignore */ }
    this.input = input;
    this.getSnap = getSnap;
  }

  attachObserver(obs: Observer): void {
    this.obs = obs;
  }

  /** Lazy load & precompute ocean passability + main connected component once. */
  async preload(): Promise<boolean> {
    if (this.pass && this.mainComp) return true;
    if (!this.gridPromise) {
      this.gridPromise = this.buildGrid().catch(() => false);
    }
    return this.gridPromise;
  }

  private async buildGrid(): Promise<boolean> {
    const res = await fetch('../data/worldmap_2160x1080.bin');
    if (!res.ok) return false;
    const wm = new Uint8Array(await res.arrayBuffer());
    if (wm.length < WORLD_W * WORLD_H) return false;
    this.wmBytes = wm;

    const pass = new Uint8Array(GN);
    for (let gy = 0; gy < GH; gy++) {
      for (let gx = 0; gx < GW; gx++) {
        let wet = 0;
        for (let dy = 0; dy < CELL; dy++) {
          const rowOff = (gy * CELL + dy) * WORLD_W + gx * CELL;
          for (let dx = 0; dx < CELL; dx++) {
            if (wm[rowOff + dx] < 2) wet += 1;
          }
        }
        const centerWet = wm[(gy * CELL + 2) * WORLD_W + (gx * CELL + 2)] < 2;
        pass[gy * GW + gx] = centerWet && wet >= 11 ? 1 : 0; // 11/16 == 0.688 (>= 0.65)
      }
    }

    // Label 8-connected components (no diagonal corner cutting); keep the single global ocean component.
    const comp = new Int32Array(GN).fill(-1);
    const queue = new Int32Array(GN);
    const sizes: number[] = [];
    const neighbors: Array<[number, number]> = [
      [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1],
    ];
    let cid = 0;
    for (let start = 0; start < GN; start++) {
      if (!pass[start] || comp[start] !== -1) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      comp[start] = cid;
      while (head < tail) {
        const u = queue[head++];
        const x = u % GW;
        const y = (u - x) / GW;
        for (const [dx, dy] of neighbors) {
          const nx = (x + dx + GW) % GW;
          const ny = y + dy;
          if (ny < 0 || ny >= GH) continue;
          const v = ny * GW + nx;
          if (!pass[v] || comp[v] !== -1) continue;
          if (dx !== 0 && dy !== 0 && (!pass[y * GW + nx] || !pass[ny * GW + x])) continue;
          comp[v] = cid;
          queue[tail++] = v;
        }
      }
      sizes.push(tail);
      cid += 1;
    }
    let bestCid = 0;
    for (let c = 1; c < sizes.length; c++) {
      if (sizes[c] > sizes[bestCid]) bestCid = c;
    }
    const mainComp = new Uint8Array(GN);
    for (let i = 0; i < GN; i++) {
      if (pass[i] && comp[i] === bestCid) mainComp[i] = 1;
    }
    this.pass = pass;
    this.mainComp = mainComp;
    return true;
  }

  /** Live discovered ports only (exact 0FEA:321A rule: port_name_record[+0x15] & 0x10, i in 0..129). */
  getDiscoveredPorts(): DiscoveredSeaPort[] {
    const obs = this.obs;
    if (!obs || !obs.armed) return [];
    const pn = obs.readDgroup(PORT_NAME_OFF, 130 * PORT_NAME_STRIDE);
    if (pn.length !== 130 * PORT_NAME_STRIDE) return [];
    const pr = obs.readDgroup(PORT_REC_OFF, 100 * PORT_REC_STRIDE);
    const ship = this.readShipLive();
    const sx = ship ? ship.x : (this.getSnap().sea?.playerX ?? 0);
    const sy = ship ? ship.y : (this.getSnap().sea?.playerY ?? 0);
    const out: DiscoveredSeaPort[] = [];
    for (let i = 0; i < 130; i++) {
      const o = i * PORT_NAME_STRIDE;
      if ((pn[o + 0x15] & DISCOVERED_FLAG) === 0) continue;
      const px = u16(pn, o);
      const py = u16(pn, o + 2);
      if (px === 0 && py === 0) continue;
      const name = obs.decodeKoeiTw(pn.subarray(o + 4, o + 19));
      if (!name) continue;
      const areaId = i < 100 && pr.length >= (i * PORT_REC_STRIDE + 0x22) ? pr[i * PORT_REC_STRIDE + 0x21] : 0;
      out.push({
        id: i,
        name,
        x: px,
        y: py,
        cultureRegion: cultureFromArea(areaId),
        distance: distWrap(sx, sy, px, py),
      });
    }
    out.sort((a, b) => a.distance - b.distance);
    return out;
  }

  isDiscovered(portId: number): boolean {
    const obs = this.obs;
    if (!obs || !obs.armed || portId < 0 || portId >= 130) return false;
    const b = obs.readDgroup(PORT_NAME_OFF + portId * PORT_NAME_STRIDE + 0x15, 1);
    return b.length === 1 && (b[0] & DISCOVERED_FLAG) !== 0;
  }

  private uiStateCache: SeaCruiseState | null = null;
  private uiStateCacheAt = 0;

  /** Read-only remaining A* waypoints ([x,y] world units) for oil map route preview. */
  getRemainingWaypoints(): Array<[number, number]> {
    if (this.wpIdx >= this.waypoints.length) return [];
    return this.waypoints.slice(this.wpIdx).map(([x, y]) => [x, y]);
  }

  /** Cruise weather auto-skip (default OFF; opt-in toggle). Only pure storm text boxes in whitelist. */
  private cruiseAutoSkipWeather = false;
  private lastWeatherSkipAttemptAt = 0;
  private skippedWeatherNotes: string[] = [];

  isCruiseAutoSkipOn(): boolean { return this.cruiseAutoSkipWeather; }

  setCruiseAutoSkip(on: boolean): void {
    this.cruiseAutoSkipWeather = !!on;
    try { localStorage.setItem('remaster_cruise_auto_skip', this.cruiseAutoSkipWeather ? '1' : '0'); } catch { /* ignore */ }
  }

  getSkippedWeatherNotes(): string[] { return this.skippedWeatherNotes.slice(); }

  /** Auto-dismiss ONLY storm/rudder-loss weather 490B boxes during an active cruise when user enabled the toggle. */
  tickCruiseAutoSkip(): void {
    if (!this.cruiseAutoSkipWeather || !this.obs || !this.obs.armed) return;
    const st = this.getState();
    if (!st.active || st.userPaused) return;
    if (st.phase !== 'cruising' && st.phase !== 'paused') return;
    const now = Date.now();
    if (now - this.lastWeatherSkipAttemptAt < 1800) return;
    const s = this.getSnap();
    if (!s.waitState.boxWaiting || s.menu.open || s.yesNoPrompt || s.scene === 'story') return;
    const txt = (s.dialogue?.lines || []).join(' ').trim();
    // Narrow machine-verified storm box text (AGENTS §5: '船長，暴風雨來了。舵已經不管用了。') — never touch story/discovery
    if (!txt.includes('暴風雨') || !txt.includes('不管用')) return;
    this.lastWeatherSkipAttemptAt = now;
    void this.input.dismissBoxMouseOnly(() => {
      const cur = this.getSnap();
      const t2 = (cur.dialogue?.lines || []).join(' ');
      return !!(cur.waitState.boxWaiting && t2.includes('暴風雨'));
    }, 1500).then((ok) => {
      if (ok) {
        this.skippedWeatherNotes.push(txt.slice(0, 60));
        if (this.skippedWeatherNotes.length > 3) this.skippedWeatherNotes.shift();
      }
    }).catch(() => undefined);
  }

  getState(): SeaCruiseState {
    const now = performance.now();
    if (this.uiStateCache && now - this.uiStateCacheAt < 120) {
      if (this.startedAt) this.uiStateCache.elapsedSeconds = Math.round((Date.now() - this.startedAt) / 1000);
      return this.uiStateCache;
    }
    const pos = this.readShipLive();
    let dist = 0;
    if (this.targetPortId >= 0 && pos) dist = distWrap(pos.x, pos.y, this.targetX, this.targetY);
    else if (this.lastShipPos && this.targetPortId >= 0) dist = distWrap(this.lastShipPos.x, this.lastShipPos.y, this.targetX, this.targetY);
    let eta: number | null = null;
    if (this.active && this.phase === 'cruising' && this.waypoints.length > 0) {
      const remUnits = this.remainingUnits(pos);
      const ups = this.measuredUnitsPerSec();
      if (ups !== null && ups > 0.05) eta = remUnits / ups;
    }
    const st: SeaCruiseState = {
      active: this.active,
      targetPortId: this.targetPortId,
      targetName: this.targetName,
      phase: this.phase,
      userPaused: this.userPaused,
      pausedReason: this.pausedReason,
      waypointsLeft: Math.max(0, this.waypoints.length - this.wpIdx),
      currentWaypoint: this.wpIdx < this.waypoints.length ? [Math.round(this.waypoints[this.wpIdx][0]), Math.round(this.waypoints[this.wpIdx][1])] : null,
      distanceToTarget: Math.round(dist),
      etaSeconds: eta !== null ? Math.round(eta) : null,
      elapsedSeconds: this.startedAt ? Math.round((Date.now() - this.startedAt) / 1000) : 0,
      note: this.note,
      arrivedAt: this.arrivedAt,
      steerHeading: this.lastSteerHeading,
    };
    this.uiStateCache = st;
    this.uiStateCacheAt = now;
    return st;
  }

  async startCruiseToPort(portId: number): Promise<boolean> {
    this.cancel();
    const token = this.runToken;
    const obs = this.obs;
    if (!obs || !obs.armed || obs.exeBase <= 0) {
      this.note = '觀測橋尚未就緒，稍後再試';
      this.phase = 'idle';
      return false;
    }
    // Hard discovered-only gate (checked twice: list building and here)
    if (!this.isDiscovered(portId)) {
      this.note = '只能選擇已經發現的城市（該港尚未發現）';
      this.phase = 'idle';
      return false;
    }
    if (this.portIndexLive() !== 0xff) {
      this.note = '請先出航到海面再使用航路直航';
      this.phase = 'idle';
      return false;
    }
    const okGrid = await this.preload();
    if (!okGrid || token !== this.runToken) {
      if (token === this.runToken) {
        this.note = '海圖資料尚未載入完成，請稍後再試';
        this.phase = 'idle';
      }
      return false;
    }

    const pn = obs.readDgroup(PORT_NAME_OFF + portId * PORT_NAME_STRIDE, PORT_NAME_STRIDE);
    const px = u16(pn, 0);
    const py = u16(pn, 2);
    const name = obs.decodeKoeiTw(pn.subarray(4, 19)) || `港口 ${portId}`;
    const ship = this.readShipLive();
    if (!ship) return false;

    this.targetPortId = portId;
    this.targetName = name;
    this.targetX = px;
    this.targetY = py;
    this.userPaused = false;
    this.wasAutoPaused = false;
    this.pausedReason = '';
    this.note = `已規劃前往 ${name}（真實航向鍵巡航，遇戰鬥/劇情自動暫停）`;
    this.phase = 'routing';
    this.startedAt = Date.now();
    this.arrivedAt = 0;
    this.dockAttempts = 0;
    this.goalCandIdx = 0;
    this.distSamples = [];
    this.lastMoveAt = Date.now();
    this.lastMoveRefPos = { x: ship.x, y: ship.y };
    this.lastSteerHeading = -1;
    this.active = true;

    this.goalCandidates = this.buildGoalCandidates(px, py);
    if (this.goalCandidates.length === 0) {
      this.note = `${name} 附近找不到可航行的主水道入口`;
      this.active = false;
      this.phase = 'idle';
      return false;
    }

    const planned = this.replanFromLive(ship.x, ship.y);
    if (!planned) {
      this.note = `暫時無法為 ${name} 規劃航路`;
      this.active = false;
      this.phase = 'idle';
      return false;
    }
    this.phase = 'cruising';
    void this.loop(token);
    return true;
  }

  pause(): void {
    if (!this.active) return;
    this.userPaused = true;
  }

  resume(): void {
    if (!this.active) return;
    this.userPaused = false;
    this.replanNeeded = true;
  }

  cancel(): void {
    this.uiStateCacheAt = 0;
    this.runToken += 1;
    this.active = false;
    this.userPaused = false;
    this.wasAutoPaused = false;
    this.phase = 'idle';
    this.pausedReason = '';
    this.waypoints = [];
    this.suffixLen = [];
    this.wpIdx = 0;
    this.targetPortId = -1;
  }

  private markArrived(): void {
    this.phase = 'arrived';
    this.active = false;
    this.userPaused = false;
    this.arrivedAt = Date.now();
    this.pausedReason = '';
    this.note = `已抵達 ${this.targetName}（入港後劇情與流程交由您處理）`;
    this.targetPortId = this.targetPortId;
  }

  private remainingUnits(pos: { x: number; y: number } | null): number {
    if (!pos || this.wpIdx >= this.waypoints.length) {
      return this.targetPortId >= 0 && pos ? distWrap(pos.x, pos.y, this.targetX, this.targetY) : 0;
    }
    const [wx, wy] = this.waypoints[this.wpIdx];
    const tail = this.suffixLen[this.wpIdx] ?? 0;
    return distWrap(pos.x, pos.y, wrapWorldX(wx), wy) + tail;
  }

  private measuredUnitsPerSec(): number | null {
    const s = this.distSamples;
    if (s.length < 6) return null;
    const first = s[0];
    const last = s[s.length - 1];
    const dt = (last.t - first.t) / 1000;
    if (dt < 3) return null;
    // Sum successive segment distances so X wrap-around never produces negative jumps
    let total = 0;
    for (let i = 1; i < s.length; i++) {
      total += distWrap(s[i - 1].x, s[i - 1].y, s[i].x, s[i].y);
    }
    return total / dt;
  }

  private buildGoalCandidates(px: number, py: number): GridCell[] {
    const mc = this.mainComp;
    if (!mc) return [];
    const out: GridCell[] = [];
    const rCells = Math.ceil(90 / CELL);
    const cx0 = Math.floor(px / CELL);
    const cy0 = Math.floor(py / CELL);
    for (let dy = -rCells; dy <= rCells; dy++) {
      const gy = cy0 + dy;
      if (gy < 0 || gy >= GH) continue;
      for (let dx = -rCells; dx <= rCells; dx++) {
        const gx = (((cx0 + dx) % GW) + GW) % GW;
        if (!mc[gy * GW + gx]) continue;
        const wx = gx * CELL + 2;
        const wy = gy * CELL + 2;
        const d = distWrap(px, py, wx, wy);
        if (d <= 90) out.push({ gx, gy, dist: d });
      }
    }
    out.sort((a, b) => a.dist - b.dist);
    // De-duplicate near-identical clusters so retries explore distinct water pockets around pier
    const picked: GridCell[] = [];
    for (const c of out) {
      const cxw = c.gx * CELL + 2, cyw = c.gy * CELL + 2;
      if (picked.every((p) => distWrap(p.gx * CELL + 2, p.gy * CELL + 2, cxw, cyw) >= 12)) {
        picked.push(c);
        if (picked.length >= 12) break;
      }
    }
    return picked.length > 0 ? picked : out.slice(0, 12);
  }

  private findNearestMainCell(wx: number, wy: number, maxRadius = 120): GridCell | null {
    const mc = this.mainComp;
    if (!mc) return null;
    const rCells = Math.ceil(maxRadius / CELL);
    const cx0 = Math.floor(wx / CELL);
    const cy0 = Math.floor(wy / CELL);
    let best: GridCell | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (let dy = -rCells; dy <= rCells; dy++) {
      const gy = cy0 + dy;
      if (gy < 0 || gy >= GH) continue;
      for (let dx = -rCells; dx <= rCells; dx++) {
        const gx = (((cx0 + dx) % GW) + GW) % GW;
        if (!mc[gy * GW + gx]) continue;
        const cxw = gx * CELL + 2;
        const cyw = gy * CELL + 2;
        const d = distWrap(wx, wy, cxw, cyw);
        if (d < bestD) {
          bestD = d;
          best = { gx, gy, dist: d };
        }
      }
    }
    return best;
  }

  /** A* on main ocean grid with wrap-X and no corner cutting; returns unwrapped world waypoints. */
  private findPath(start: GridCell, goal: GridCell): Array<[number, number]> | null {
    const pass = this.mainComp;
    if (!pass) return null;
    const gScore = new Float64Array(GN).fill(Number.POSITIVE_INFINITY);
    const parent = new Int32Array(GN).fill(-1);
    const closed = new Uint8Array(GN);
    const heapF: number[] = [];
    const heapN: number[] = [];

    const push = (f: number, n: number) => {
      let i = heapF.length;
      heapF.push(f);
      heapN.push(n);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= f) break;
        heapF[i] = heapF[p];
        heapN[i] = heapN[p];
        i = p;
      }
      heapF[i] = f;
      heapN[i] = n;
    };
    const pop = (): number => {
      const topN = heapN[0];
      const lastF = heapF.pop()!;
      const lastN = heapN.pop()!;
      const len = heapF.length;
      if (len > 0) {
        let i = 0;
        while (true) {
          let c = i * 2 + 1;
          if (c >= len) break;
          if (c + 1 < len && heapF[c + 1] < heapF[c]) c += 1;
          if (heapF[c] >= lastF) break;
          heapF[i] = heapF[c];
          heapN[i] = heapN[c];
          i = c;
        }
        heapF[i] = lastF;
        heapN[i] = lastN;
      }
      return topN;
    };

    const hOf = (gx: number, gy: number): number => {
      let dx = Math.abs(gx - goal.gx);
      dx = Math.min(dx, GW - dx);
      const dy = Math.abs(gy - goal.gy);
      return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy);
    };

    const startIdx = start.gy * GW + start.gx;
    const goalIdx = goal.gy * GW + goal.gx;
    gScore[startIdx] = 0;
    push(hOf(start.gx, start.gy), startIdx);

    const dirs: Array<[number, number, number]> = [
      [-1, -1, 1.4142], [0, -1, 1], [1, -1, 1.4142], [-1, 0, 1],
      [1, 0, 1], [-1, 1, 1.4142], [0, 1, 1], [1, 1, 1.4142],
    ];

    let found = false;
    while (heapF.length > 0) {
      const u = pop();
      if (closed[u]) continue;
      closed[u] = 1;
      if (u === goalIdx) {
        found = true;
        break;
      }
      const ux = u % GW;
      const uy = (u - ux) / GW;
      for (const [dx, dy, cost] of dirs) {
        const nx = (ux + dx + GW) % GW;
        const ny = uy + dy;
        if (ny < 0 || ny >= GH) continue;
        const v = ny * GW + nx;
        if (!pass[v] || closed[v]) continue;
        if (dx !== 0 && dy !== 0 && (!pass[uy * GW + nx] || !pass[ny * GW + ux])) continue;
        const ng = gScore[u] + cost;
        if (ng < gScore[v]) {
          gScore[v] = ng;
          parent[v] = u;
          push(ng + hOf(nx, ny), v);
        }
      }
    }
    if (!found) return null;

    const cells: Array<[number, number]> = [];
    let cur = goalIdx;
    while (cur !== -1) {
      cells.push([cur % GW, Math.floor(cur / GW)]);
      if (cur === startIdx) break;
      cur = parent[cur];
    }
    cells.reverse();

    // Convert to unwrapped continuous world points & merge straight runs of identical octant direction
    const out: Array<[number, number]> = [];
    if (cells.length === 0) return out;
    let unwrappedX = cells[0][0] * CELL + 2;
    let prevX = unwrappedX;
    let prevY = cells[0][1] * CELL + 2;
    let lastDir = '';
    for (let i = 1; i < cells.length; i++) {
      let sx = cells[i][0] - cells[i - 1][0];
      if (sx > GW / 2) sx -= GW;
      else if (sx < -GW / 2) sx += GW;
      const sy = cells[i][1] - cells[i - 1][1];
      const dirKey = `${sx},${sy}`;
      unwrappedX += sx * CELL;
      if (dirKey !== lastDir) {
        if (i > 1) out.push([prevX, prevY]);
        lastDir = dirKey;
      }
      prevX = unwrappedX;
      prevY = cells[i][1] * CELL + 2;
    }
    out.push([prevX, prevY]);

    this.suffixLen = new Array(out.length).fill(0);
    let acc = 0;
    for (let i = out.length - 2; i >= 0; i--) {
      acc += distWrap(wrapWorldX(out[i][0]), out[i][1], wrapWorldX(out[i + 1][0]), out[i + 1][1]);
      this.suffixLen[i] = acc;
    }
    return out;
  }

  /** True when straight line a->b crosses zero land pixels on the exact 2160x1080 world map. */
  private lineClearOfLand(ax: number, ay: number, bx: number, by: number): boolean {
    const wm = this.wmBytes;
    if (!wm) return false;
    const dx = wrapDx(bx - ax);
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return true;
    const steps = Math.ceil(len * 1.5);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = Math.round(wrapWorldX(ax + dx * t)) % WORLD_W;
      const y = Math.max(0, Math.min(WORLD_H - 1, Math.round(ay + dy * t)));
      if (wm[y * WORLD_W + x] >= 2) return false;
    }
    return true;
  }

  /** Ray check on the exact 2160x1080 world map along one of the 8 discrete compass headings. */
  private rayClearWorld(x0: number, y0: number, h: number, units: number): boolean {
    const wm = this.wmBytes;
    if (!wm || h < 0 || h > 7) return false;
    const [dx, dy] = DIR_BY_HEADING[h];
    const inv = 1 / Math.hypot(dx, dy);
    const ux = dx * inv, uy = dy * inv;
    const steps = Math.ceil(units * 2);
    for (let i = 1; i <= steps; i++) {
      const t = (units * i) / steps;
      const x = Math.floor(wrapWorldX(x0 + ux * t)) % WORLD_W;
      const y = Math.floor(y0 + uy * t);
      if (y < 0 || y >= WORLD_H) return false;
      if (wm[y * WORLD_W + x] >= 2) return false;
    }
    return true;
  }

  /**
   * The original helm accepts ONLY 8 discrete headings (45 deg apart). A waypoint bearing of e.g. 76 deg
   * rounds to E (90 deg) and can drive straight into a sandbar tip 2px east even when the A* polyline is
   * clear. Pick the heading closest in angle to desiredH whose actual ray is verified water.
   * Ray clearance requires BOTH worldmap pixels AND the kernel's own live 96x96 local-map <0x34 2x2 rule
   * (2E09:32CC) — worldmap coarse shallow/pier expansion can mark pier-adjacent diagonals as water `1`
   * while the kernel blocks them, which previously left ships at Kochi depart (630,562) frozen facing SE.
   */
  private chooseWaterClearHeading(pos: { x: number; y: number }, desiredH: number, lookahead: number): number {
    if (desiredH < 0 || desiredH > 7 || !this.wmBytes) return desiredH;
    const offsets = [0, 1, -1, 2, -2, 3, -3, 4];
    for (const look of [lookahead, Math.max(6, lookahead * 0.5), 4]) {
      for (const off of offsets) {
        const h = ((desiredH + off) % 8 + 8) % 8;
        if (this.headingRayClear(pos.x, pos.y, h, look)) return h;
      }
    }
    return desiredH;
  }

  /**
   * Pick a water-clear heading that is DIFFERENT from `currentH` whenever possible, so a ship stuck facing a
   * blocked heading never gets sent the exact same compass digit again (sending '3' while rawHeading already 3
   * leaves fleet+0x1A unchanged and never turns away from a wall). Falls back to chooseWaterClearHeading only
   * if every alternative fails ray checks. Read-only ray checks + one caller-sent real key.
   */
  private pickTurnAwayHeading(pos: { x: number; y: number }, desiredH: number, currentH: number, look: number): number {
    const offsets = [0, 1, -1, 2, -2, 3, -3, 4];
    for (const lk of [look, Math.max(4, Math.round(look * 0.6)), 4]) {
      for (const off of offsets) {
        const h = ((desiredH + off) % 8 + 8) % 8;
        if (h === currentH) continue;
        if (this.headingRayClear(pos.x, pos.y, h, lk)) return h;
      }
    }
    return this.chooseWaterClearHeading(pos, desiredH, look);
  }

  private localMapCache: { bda6: number; bdaa: number; map: Uint8Array; at: number } | null = null;

  private getKernelLocalMap(): { bda6: number; bdaa: number; map: Uint8Array } | null {
    const now = Date.now();
    if (this.localMapCache && now - this.localMapCache.at < 180) return this.localMapCache;
    const obs = this.obs;
    if (!obs || !obs.armed) return null;
    try {
      const mp = obs.readDgroup(0x3f4, 4);
      if (mp.length !== 4) return null;
      const mOff = u16(mp, 0), mSeg = u16(mp, 2);
      if (mSeg < 0x50 || mSeg >= 0xa000) return null;
      const map = obs.readPhys(((mSeg << 4) + mOff) & 0xfffff, 96 * 96);
      if (map.length !== 96 * 96) return null;
      const bb = obs.readDgroup(0xbda6, 4);
      if (bb.length !== 4) return null;
      const entry = { bda6: u16(bb, 0), bdaa: u16(bb, 2), map, at: now };
      this.localMapCache = entry;
      return entry;
    } catch {
      return null;
    }
  }

  /** Exact 2E09:32CC check: 2x2 local map cells all < 0x34. null = outside loaded 96x96 window. */
  private kernelPointPassable(lm: { bda6: number; bdaa: number; map: Uint8Array }, x: number, y: number): boolean | null {
    const fx = Math.floor(x), fy = Math.floor(y);
    const xr = ((fx % 720) + 720) % 720;
    const col = xr - lm.bda6, row = fy - lm.bdaa;
    if (col < 0 || col > 94 || row < 0 || row > 94) return null;
    const i = row * 96 + col;
    const m = lm.map;
    return m[i] < 0x34 && m[i + 1] < 0x34 && m[i + 96] < 0x34 && m[i + 97] < 0x34;
  }

  private headingRayClear(x0: number, y0: number, h: number, units: number): boolean {
    if (!this.rayClearWorld(x0, y0, h, units)) return false;
    const lm = this.getKernelLocalMap();
    if (!lm || h < 0 || h > 7) return true;
    const [dx, dy] = DIR_BY_HEADING[h];
    const inv = 1 / Math.hypot(dx, dy);
    const ux = dx * inv, uy = dy * inv;
    const steps = Math.ceil(units * 2);
    for (let i = 1; i <= steps; i++) {
      const t = (units * i) / steps;
      if (this.kernelPointPassable(lm, x0 + ux * t, y0 + uy * t) === false) return false;
    }
    return true;
  }

  /**
   * Advance a waypoint ONLY when (a) physically on top of it (<3 units), or (b) near it and the direct
   * straight line to the NEXT waypoint is verified 100% free of land pixels. This makes it geometrically
   * impossible to skip a short dogleg (e.g. go 8 units south to clear a spit before heading east) and
   * steer straight into the land corner that dogleg existed to avoid.
   */
  private advanceWaypointIfReached(pos: { x: number; y: number }): void {
    while (this.wpIdx < this.waypoints.length) {
      const [wxRaw, wy] = this.waypoints[this.wpIdx];
      const wx = wrapWorldX(wxRaw);
      const dist = distWrap(pos.x, pos.y, wx, wy);
      let advance = dist <= 3.0;
      if (!advance && this.wpIdx + 1 < this.waypoints.length && dist <= 16) {
        const [nxRaw, ny] = this.waypoints[this.wpIdx + 1];
        advance = this.lineClearOfLand(pos.x, pos.y, wrapWorldX(nxRaw), ny);
      }
      if (advance) this.wpIdx += 1;
      else break;
    }
  }

  private replanFromLive(shipX: number, shipY: number): boolean {
    if (this.goalCandidates.length === 0) return false;
    const goalCell = this.goalCandidates[this.goalCandIdx % this.goalCandidates.length];
    const startCell = this.findNearestMainCell(shipX, shipY, 120);
    if (!startCell) return false;
    const path = this.findPath(startCell, goalCell);
    if (!path || path.length === 0) return false;
    this.waypoints = path;
    this.wpIdx = 0;
    this.lastPlanAt = Date.now();
    this.lastApproachChangeAt = Date.now();
    this.replanNeeded = false;
    return true;
  }

  private portIndexLive(): number {
    const obs = this.obs;
    if (!obs || !obs.armed) return 0xff;
    return obs.readDgroupU8(0xcae);
  }

  private readShipLive(): { x: number; y: number; rawHeading: number } | null {
    const obs = this.obs;
    if (!obs || !obs.armed) return null;
    const ptrB = obs.readDgroup(0xc2d4, 2);
    if (ptrB.length !== 2) return null;
    const fp = u16(ptrB, 0);
    if (fp < 0x2e76 || fp >= 0x2e76 + 133 * 70) return null;
    const b = obs.readDgroup(fp, 0x1b);
    if (b.length < 0x1b) return null;
    return { x: u16(b, 0), y: u16(b, 2), rawHeading: b[0x1a] };
  }

  private checkCanDockLive(x: number, y: number): boolean {
    const obs = this.obs;
    if (!obs || !obs.armed) return false;
    try {
      const mp = obs.readDgroup(0x3f4, 4);
      if (mp.length !== 4) return false;
      const mOff = u16(mp, 0), mSeg = u16(mp, 2);
      if (mSeg < 0x50 || mSeg >= 0xa000) return false;
      const map = obs.readPhys(((mSeg << 4) + mOff) & 0xfffff, 96 * 96);
      if (map.length !== 96 * 96) return false;
      const di = Math.max(0, Math.min(0x1b, ((Math.floor(x / 24)) % 30) - 1));
      const bx = Math.max(0, Math.min(0x2a, ((Math.floor(y / 24)) % 45) - 1));
      const cCol = (x % 720) - 24 * di;
      const cRow = y - 24 * bx;
      const offs = obs.readDgroup(0xa6e8, 24);
      if (offs.length !== 24) return false;
      for (let k = 0; k < 12; k++) {
        const tx = cCol + (offs[2 * k] >= 128 ? offs[2 * k] - 256 : offs[2 * k]);
        const ty = cRow + (offs[2 * k + 1] >= 128 ? offs[2 * k + 1] - 256 : offs[2 * k + 1]);
        if (tx >= 0 && tx < 96 && ty >= 0 && ty < 96) {
          const t = map[ty * 96 + tx];
          if (t === 0x74 || t === 0x78) return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  private isFreeSeaIdleNow(): boolean {
    const s = this.getSnap();
    return this.portIndexLive() === 0xff
      && s.scene === 'sea'
      && !s.menu.open
      && !s.menuHandlerOnStack
      && !s.waitState.atMenu
      && !s.waitState.listWaiting
      && !s.waitState.boxWaiting;
  }

  private pauseReasonLabel(s: ModelSnapshot): string {
    if (s.scene === 'battle' || s.scene === 'duel' || s.scene === 'encounter') return '海戰或遭遇處理中，交給您指揮（結束後自動續航）';
    if (s.scene === 'story') return '海上劇情事件進行中，交給您閱讀（結束後自動續航）';
    if (s.scene === 'saveLoad') return '存讀檔畫面中，巡航已暫停';
    if (s.menu.open || s.menuHandlerOnStack) return '菜單打開中，巡航暫停（關閉菜單後自動繼續）';
    if (s.waitState.boxWaiting) return '對話或提示框顯示中，交給您確認（關閉後自動繼續）';
    return `場景切換中（${s.scene}），巡航暫停等待回到海面`;
  }

  private menuCountLive(): number {
    const obs = this.obs;
    if (!obs || !obs.armed) return 0;
    return obs.readDgroupU16(0xa158);
  }

  private menuOnStackLive(): boolean {
    const obs = this.obs;
    if (!obs || !obs.armed) return false;
    const stack = obs.stack();
    for (let i = 0; i < Math.min(stack.length, 30); i++) {
      const [ss, os] = stack[i].split(':');
      if (parseInt(ss, 16) === 0x0fea) {
        const off = parseInt(os, 16);
        if (off >= 0x3ee0 && off < 0x44c4) return true;
      }
    }
    return false;
  }

  private declinedWrongPort = false;

  private async doDockSequence(token: number): Promise<boolean> {
    this.phase = 'docking';
    this.declinedWrongPort = false;
    if (!this.isFreeSeaIdleNow() || token !== this.runToken) {
      if (token === this.runToken) this.phase = 'cruising';
      return false;
    }
    await this.input.tapKey(Key.F4, 90);

    // Wait for the 6-item sea_menu
    const t0 = Date.now();
    let found6 = false;
    while (Date.now() - t0 < 6_000) {
      if (token !== this.runToken) return false;
      if (this.portIndexLive() !== 0xff) {
        this.markArrived();
        return true;
      }
      if (this.menuCountLive() === 6 && this.menuOnStackLive()) {
        found6 = true;
        break;
      }
      await sleep(100);
    }
    if (!found6 || token !== this.runToken) {
      if (token === this.runToken && this.menuOnStackLive()) {
        await this.input.tapKey(Key.ESC, 80);
        await sleep(300);
      }
      return false;
    }

    // 靠港 is item index 2 in sea_menu (bit 0x04 in disabled mask)
    const disB = this.obs ? this.obs.readDgroup(0xa14c, 2) : new Uint8Array(2);
    const dis = disB.length === 2 ? u16(disB, 0) : 0;
    if ((dis & (1 << 2)) !== 0) {
      await this.input.tapKey(Key.ESC, 80);
      await sleep(350);
      this.note = `${this.targetName} 的「靠港」被原版規則禁用（准入或艦隊狀態限制），換位再試`;
      return false;
    }

    try {
      await this.input.selectMenuItem(2, 6);
    } catch {
      return false;
    }

    // Wait for the 2-item 「在XX靠港…可以嗎？」 prompt (or direct arrival)
    const t1 = Date.now();
    let promptOpen = false;
    while (Date.now() - t1 < 8_000) {
      if (token !== this.runToken) return false;
      if (this.portIndexLive() !== 0xff) {
        this.markArrived();
        return true;
      }
      if (this.menuCountLive() === 2 && this.menuOnStackLive()) {
        promptOpen = true;
        break;
      }
      await sleep(90);
    }

    if (promptOpen && token === this.runToken) {
      // Verify the port named by the kernel prompt is our target port: nearby ports share piers in
      // local chunks (e.g. docking port 90 while cruising to Malacca 86). Read prompt text for up to
      // 600ms once box opens; only confirm 是 when it names targetName. Otherwise choose 否.
      const targetCompact = this.targetName.replace(/\s+/g, '');
      const tRead = Date.now();
      let promptText = '';
      while (Date.now() - tRead < 600) {
        const txt = (this.getSnap().dialogue.lines || []).join('').replace(/\s+/g, '');
        if (txt) { promptText = txt; break; }
        await sleep(90);
      }
      if (token !== this.runToken) return false;
      const wrongPort = promptText.length > 0 && targetCompact.length > 0
        && !promptText.includes(targetCompact) && /靠港/.test(promptText);
      if (wrongPort) {
        this.note = `附近碼頭不是目標港（${promptText.slice(0, 16)}），已選「否」繼續前往 ${this.targetName}`;
        try { await this.input.selectMenuItem(1, 2); } catch { /* ignore */ }
        this.declinedWrongPort = true;
        await sleep(500);
        return false;
      }
      try {
        await this.input.selectMenuItem(0, 2); // 0 = 是
      } catch {
        // original yes/no self-close quirk: handled by timeout checks below
      }
    }

    const t2 = Date.now();
    while (Date.now() - t2 < 30_000) {
      if (token !== this.runToken) return false;
      if (this.portIndexLive() !== 0xff) {
        this.markArrived();
        return true;
      }
      await sleep(150);
    }

    if (token === this.runToken && this.menuOnStackLive() && this.menuCountLive() === 2) {
      await this.input.tapKey(Key.ESC, 80);
      await sleep(300);
    }
    return false;
  }

  private headingToward(fromX: number, fromY: number, toX: number, toY: number): number {
    const dx = wrapDx(toX - fromX);
    const dy = toY - fromY;
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return 8;
    const oct = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    return HEADING_BY_OCTANT[((oct % 8) + 8) % 8];
  }

  private async loop(token: number): Promise<void> {
    let lastStuckCheckAt = Date.now();
    let lastStuckPos: { x: number; y: number } | null = null;
    let stuckStrikes = 0;
    let sceneBlipSince = 0;

    while (token === this.runToken && this.active) {
      if (this.userPaused) {
        this.phase = 'paused';
        this.pausedReason = '手動暫停（可點「繼續巡航」或「取消」）';
        await sleep(250);
        continue;
      }

      const scene = this.getSnap().scene;
      if (scene === 'title' || scene === 'game_over') {
        this.cancel();
        return;
      }

      if (this.portIndexLive() !== 0xff) {
        this.markArrived();
        return;
      }

      if (!this.isFreeSeaIdleNow()) {
        const s = this.getSnap();
        // Pure unnamed-frame blip (e.g. brief 0.2s coast-step / script work with no menu/box on stack):
        // debounce <900ms without flipping cruise state or triggering an A* replan storm. Real battles,
        // story boxes, menus and prompts still pause IMMEDIATELY on this same tick.
        const pureBlip = s.scene === '?'
          && !s.menu.open && !s.menuHandlerOnStack
          && !s.waitState.atMenu && !s.waitState.listWaiting && !s.waitState.boxWaiting;
        if (pureBlip) {
          if (sceneBlipSince === 0) sceneBlipSince = Date.now();
          if (Date.now() - sceneBlipSince < 900) {
            lastStuckPos = null;
            lastStuckCheckAt = Date.now();
            await sleep(140);
            continue;
          }
        } else {
          sceneBlipSince = 0;
        }
        this.phase = 'paused';
        this.pausedReason = this.pauseReasonLabel(s);
        this.wasAutoPaused = true;
        await sleep(280);
        continue;
      }
      sceneBlipSince = 0;

      if (this.wasAutoPaused) {
        this.wasAutoPaused = false;
        this.replanNeeded = true;
        this.note = `已回到海面，繼續自動前往 ${this.targetName}`;
        lastStuckPos = null;
        stuckStrikes = 0;
      }

      this.phase = 'cruising';
      this.pausedReason = '';
      const ship = this.readShipLive();
      if (!ship) {
        await sleep(300);
        continue;
      }

      const now = Date.now();
      this.distSamples.push({ t: now, x: ship.x, y: ship.y });
      while (this.distSamples.length > 2 && now - this.distSamples[0].t > 15_000) this.distSamples.shift();

      const distTarget = distWrap(ship.x, ship.y, this.targetX, this.targetY);
      const canDock = this.checkCanDockLive(ship.x, ship.y);

      // Stuck watchdog (runs while freely cruising): never just replan the identical A* point into the
      // same sandbar -- immediately steer a verified water-clear compass heading AND replan from live.
      if (!lastStuckPos) {
        lastStuckPos = { x: ship.x, y: ship.y };
        lastStuckCheckAt = now;
      } else if (now - lastStuckCheckAt >= 6_500) {
        const moved = distWrap(lastStuckPos.x, lastStuckPos.y, ship.x, ship.y);
        if (moved < 6) {
          stuckStrikes += 1;
          if (stuckStrikes >= 2 && distTarget <= 120) {
            this.goalCandIdx = (this.goalCandIdx + 1) % Math.max(1, this.goalCandidates.length);
            this.lastApproachChangeAt = now;
          }
          {
            // Stuck escape: short 10-unit clear ray toward target (local water only, never long-coast rejection),
            // and prefer a heading != current ship heading so pressing key actually turns rudder.
            const tgtBearing = this.headingToward(ship.x, ship.y, this.targetX, this.targetY);
            const escH = this.pickTurnAwayHeading(ship, tgtBearing, ship.rawHeading, 10);
            if (escH < 8 && this.isFreeSeaIdleNow() && token === this.runToken) {
              await this.input.tapKey(DIGIT_KEY_BY_HEADING[escH], 80);
              this.lastKeyAt = Date.now();
            }
          }
          this.replanNeeded = true;
        } else {
          stuckStrikes = 0;
        }
        lastStuckPos = { x: ship.x, y: ship.y };
        lastStuckCheckAt = now;
      }

      if (canDock && distTarget <= 115) {
        const docked = await this.doDockSequence(token);
        if (token !== this.runToken) return;
        if (docked) return;
        if (this.declinedWrongPort) {
          this.declinedWrongPort = false;
          this.dockAttempts = 0;
          this.replanNeeded = true;
          await sleep(350);
          continue;
        }
        this.dockAttempts += 1;
        this.goalCandIdx = (this.goalCandIdx + 1) % Math.max(1, this.goalCandidates.length);
        this.replanNeeded = true;
        if (this.dockAttempts >= 5) {
          this.userPaused = true;
          this.phase = 'paused';
          this.pausedReason = '多次嘗試靠港未成功，已暫停交您手動靠岸（可點「取消」交還羅盤）';
          this.note = '靠港被原版規則拒絕或目標碼頭需特定角度，請手動試靠';
          continue;
        }
        await sleep(350);
        continue;
      }

      // Advance past reached waypoints (radius shrinks with next leg so corners are never cut)
      this.advanceWaypointIfReached(ship);

      // Re-plan periodically from live position, or if path consumed / stale
      if (this.replanNeeded || now - this.lastPlanAt > 8_000 || this.wpIdx >= this.waypoints.length) {
        const ok = this.replanFromLive(ship.x, ship.y);
        if (!ok) {
          this.note = '海流偏移後重新計算航路中…';
          await sleep(800);
          continue;
        }
        this.advanceWaypointIfReached(ship);
      }

      let targetPt: [number, number];
      if (this.wpIdx < this.waypoints.length) {
        const [wx, wy] = this.waypoints[this.wpIdx];
        targetPt = [wrapWorldX(wx), wy];
      } else {
        // On final goal water cell: direct short push toward port anchor/pier while scanning for canDockNow
        targetPt = [this.targetX, this.targetY];
        if (now - this.lastApproachChangeAt > 8_000 && distTarget > 10 && this.goalCandidates.length > 1) {
          this.goalCandIdx = (this.goalCandIdx + 1) % this.goalCandidates.length;
          this.lastApproachChangeAt = now;
          this.replanNeeded = true;
        }
      }

      const desiredHeading = this.headingToward(ship.x, ship.y, targetPt[0], targetPt[1]);
      const wpDist = Math.max(1, distWrap(ship.x, ship.y, targetPt[0], targetPt[1]));
      // Uniform short bow horizon (<=8 units): rejects only land immediately in front of the ship
      // (sandbars 2-5 units away), never rejects a pier approach lane that is clear nearby but has coast further out.
      const lookahead = Math.min(8, Math.max(4, wpDist));
      const steerHeading = this.chooseWaterClearHeading(ship, desiredHeading, lookahead);
      const currentHeading = ship.rawHeading; // 0..7 compass, 8 stopped
      // Liveness tracker based on actual world displacement (never based solely on heading-byte equality):
      // if a ship has heading byte == steerHeading while pressed against a wall, heading-byte comparison alone
      // would stay silent forever; with no >=1.5 unit progress for 1.6s force a heading change away from wall.
      if (!this.lastMoveRefPos || distWrap(ship.x, ship.y, this.lastMoveRefPos.x, this.lastMoveRefPos.y) >= 1.5) {
        this.lastMoveRefPos = { x: ship.x, y: ship.y };
        this.lastMoveAt = Date.now();
      }
      const noProgress = Date.now() - this.lastMoveAt > 1_600;
      let sendHeading = steerHeading;
      if (noProgress && (sendHeading === currentHeading || sendHeading >= 8)) {
        sendHeading = this.pickTurnAwayHeading(ship, desiredHeading, currentHeading, Math.min(10, Math.max(6, lookahead)));
      }
      this.lastSteerHeading = sendHeading;
      if (sendHeading < 8 && (sendHeading !== currentHeading || currentHeading === 8 || noProgress) && now - this.lastKeyAt >= 950) {
        if (this.isFreeSeaIdleNow() && token === this.runToken) {
          await this.input.tapKey(DIGIT_KEY_BY_HEADING[sendHeading], 80);
          this.lastKeyAt = Date.now();
        }
      }

      await sleep(200);
    }
  }
}
