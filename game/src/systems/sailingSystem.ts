import {
  DISCOVERIES,
  PORTS,
  WORLD_H,
  WORLD_W,
  getFigurehead,
  getItem,
  getPort,
  shortestDeltaX,
  wrapWorldX,
  type DiscoveryDef,
  type PortDef,
} from '../data/orthodoxData';
import {
  advanceClock,
  getBestSkill,
  getShipComputedSpeed,
  getVisionRadius,
  pushLog,
  revealFogAround,
  type GameState,
} from '../state/gameState';
import { getShipClass } from '../data/orthodoxData';

export interface WindCell {
  windDir: number; // 0=N, 1=NE, ..., 7=NW
  windSpd: number; // 1..2
  currentDir: number;
  currentSpd: number; // 0..1
}

export const DIR_VECS: Array<[number, number]> = [
  [0, -1],
  [0.707, -0.707],
  [1, 0],
  [0.707, 0.707],
  [0, 1],
  [-0.707, 0.707],
  [-1, 0],
  [-0.707, -0.707],
];

export const DIR_LABELS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];

export class SailingSystem {
  private terrain: Uint8Array | null = null;
  private windGrid: number[][][][] | null = null;
  private windCols = 45;
  private windRows = 30;
  private seaAccum = 0;
  private lastDockPortId: string | null = null;

  async load(): Promise<void> {
    const [wmRes, wcRes] = await Promise.all([
      fetch('/data/worldmap_1080x540.bin'),
      fetch('/data/windcur.json'),
    ]);
    if (wmRes.ok) {
      const buf = await wmRes.arrayBuffer();
      this.terrain = new Uint8Array(buf);
    }
    if (wcRes.ok) {
      const json = (await wcRes.json()) as { cols: number; rows: number; grid: number[][][][] };
      this.windCols = json.cols;
      this.windRows = json.rows;
      this.windGrid = json.grid;
    }
  }

  getTerrainArray(): Uint8Array | null {
    return this.terrain;
  }

  getTerrainAt(wx: number, wy: number): number {
    if (!this.terrain) return 0;
    const ix = wrapWorldX(Math.floor(wx));
    const iy = Math.max(0, Math.min(WORLD_H - 1, Math.floor(wy)));
    return this.terrain[iy * WORLD_W + ix];
  }

  isOceanTile(wx: number, wy: number): boolean {
    if (wy < 4 || wy >= WORLD_H - 12) return false;
    return this.getTerrainAt(wx, wy) <= 1;
  }

  isAdjacentToLand(wx: number, wy: number): boolean {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (this.getTerrainAt(wx + dx, wy + dy) >= 2) return true;
      }
    }
    return false;
  }

  getWindAt(wx: number, wy: number): WindCell {
    if (!this.windGrid) return { windDir: 2, windSpd: 1, currentDir: 2, currentSpd: 0 };
    const c = Math.max(0, Math.min(this.windCols - 1, Math.floor((wrapWorldX(wx) / WORLD_W) * this.windCols)));
    const r = Math.max(0, Math.min(this.windRows - 1, Math.floor((Math.max(0, Math.min(WORLD_H - 1, wy)) / WORLD_H) * this.windRows)));
    const raw = (this.windGrid[r]?.[c] as unknown as [number, number, number, number]) || [2, 1, 2, 0];
    return { windDir: raw[0] & 7, windSpd: raw[1], currentDir: raw[2] & 7, currentSpd: raw[3] };
  }

  getNearestPort(wx: number, wy: number, maxDist = 9999): { port: PortDef; dist: number } | null {
    let best: PortDef | null = null;
    let bestD = maxDist;
    for (const p of PORTS) {
      const dx = shortestDeltaX(wx, p.wx);
      const dy = p.wy - wy;
      const d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best ? { port: best, dist: bestD } : null;
  }

  formatLatLon(wx: number, wy: number): string {
    // Calibrated so Lisbon (57, 173) reads ~N38° W09° matching real DOS coordinates
    const lonDeg = Math.round(((wrapWorldX(wx) - 84) / WORLD_W) * 360);
    const wrappedLon = ((lonDeg + 540) % 360) - 180;
    const latDeg = Math.round(90 - (wy / WORLD_H) * 180 + 6);
    const ns = latDeg >= 0 ? `N${latDeg}°` : `S${-latDeg}°`;
    const ew = wrappedLon >= 0 ? `E${wrappedLon}°` : `W${-wrappedLon}°`;
    return `${ns} ${ew}`;
  }

  private estimateDailySupplyUse(state: GameState): { water: number; food: number } {
    const totalCrew = state.fleet.reduce((acc, s) => acc + s.crew, 0);
    const base = Math.max(1, Math.ceil(totalCrew / 22));
    return { water: base, food: base };
  }

  getSupplyDaysLeft(state: GameState): { waterDays: number; foodDays: number } {
    const use = this.estimateDailySupplyUse(state);
    const w = state.fleet.reduce((acc, s) => acc + s.water, 0);
    const f = state.fleet.reduce((acc, s) => acc + s.food, 0);
    return { waterDays: Math.floor(w / use.water), foodDays: Math.floor(f / use.food) };
  }

  consumeDailySupplies(state: GameState): void {
    const use = this.estimateDailySupplyUse(state);
    let wLeft = use.water;
    let fLeft = use.food;
    for (const s of state.fleet) {
      const takeW = Math.min(s.water, wLeft);
      s.water -= takeW;
      wLeft -= takeW;
      const takeF = Math.min(s.food, fLeft);
      s.food -= takeF;
      fLeft -= takeF;
    }
    if (wLeft > 0 || fLeft > 0) {
      state.morale = Math.max(10, state.morale - 12);
      for (const s of state.fleet) {
        s.crew = Math.max(1, s.crew - 2);
      }
      pushLog(state, '【严重告警】淡水或粮食耗尽！水手渴饿难耐，士气与人数锐减！');
    }

    // Scurvy check after 14 continuous days at sea (reduced by figurehead)
    state.daysAtSea += 1;
    const flag = state.fleet[0];
    const fig = flag ? getFigurehead(flag.figureheadId) : null;
    if (state.daysAtSea >= 14 && !state.scurvy) {
      const chance = Math.max(0.03, 0.14 * (1 - (fig?.stormResist || 0)));
      if (Math.random() < chance) {
        state.scurvy = true;
        pushLog(state, '【坏血病爆发】长期漂泊海上导致坏血病蔓延！请使用【青柠汁】或尽快入港治疗。');
      }
    }
    if (state.scurvy) {
      state.morale = Math.max(12, state.morale - 5);
      for (const s of state.fleet) s.crew = Math.max(1, s.crew - 1);
    }

    // Storm risk
    const stormChance = Math.max(0.01, 0.045 * (1 - (fig?.stormResist || 0)) - state.luck * 0.0002);
    if (Math.random() < stormChance) {
      const dmg = Math.max(3, Math.round(8 - getBestSkill(state, 'nav') * 0.04));
      for (const s of state.fleet) {
        s.hull = Math.max(5, s.hull - dmg);
      }
      state.morale = Math.max(20, state.morale - 4);
      pushLog(state, `遭遇海上暴风雨！全舰队船体受损 -${dmg}。`);
    }
  }

  getWindRelativeInfo(shipAngle: number, windDir: number): { label: string; align: number; color: string } {
    const dx = Math.sin(shipAngle);
    const dy = -Math.cos(shipAngle);
    const [wx, wy] = DIR_VECS[windDir & 7];
    const align = dx * wx + dy * wy;
    if (align >= 0.45) return { label: '顺风', align, color: '#67d690' };
    if (align >= -0.2) return { label: '横风', align, color: '#f6df98' };
    return { label: '逆风', align, color: '#e86b58' };
  }

  setSailTarget(state: GameState, wx: number, wy: number, portId?: string): void {
    state.sailTarget = {
      wx: wrapWorldX(wx),
      wy: Math.max(4, Math.min(WORLD_H - 13, wy)),
      portId,
    };
    state.anchored = false;
  }

  getNearbyDockablePort(state: GameState): { port: PortDef; dist: number } | null {
    return this.getNearestPort(state.shipX, state.shipY, 6.5);
  }

  private normalizeAngleDelta(delta: number): number {
    let d = delta;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  private steerTowardAngle(state: GameState, desiredAngle: number, turnRate: number, dt: number): void {
    const diff = this.normalizeAngleDelta(desiredAngle - state.shipAngle);
    const maxStep = turnRate * dt;
    if (Math.abs(diff) <= maxStep) state.shipAngle = desiredAngle;
    else state.shipAngle += Math.sign(diff) * maxStep;
  }

  private findClearAngle(wx: number, wy: number, baseAngle: number): number {
    const offsets = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8];
    for (const off of offsets) {
      const a = baseAngle + off;
      const sx = Math.sin(a);
      const sy = -Math.cos(a);
      if (this.isOceanTile(wx + sx * 1.6, wy + sy * 1.6) && this.isOceanTile(wx + sx * 3.2, wy + sy * 3.2)) {
        return a;
      }
    }
    return baseAngle;
  }

  step(state: GameState, dt: number, keys: Set<string>, onEncounter: () => void): boolean {
    // 1. Read keyboard rudder / heading input
    let kx = 0;
    let ky = 0;
    if (keys.has('w') || keys.has('arrowup')) ky -= 1;
    if (keys.has('s') || keys.has('arrowdown')) ky += 1;
    if (keys.has('a') || keys.has('arrowleft')) kx -= 1;
    if (keys.has('d') || keys.has('arrowright')) kx += 1;

    const flag = state.fleet[0];
    const shipCls = flag ? getShipClass(flag.classId) : null;
    const turnRate = 3.2 + ((shipCls?.turn ?? 75) / 100) * 1.9; // rad/s

    if (kx !== 0 || ky !== 0) {
      state.sailTarget = null;
      state.anchored = false;
      const desiredAngle = Math.atan2(kx, -ky);
      this.steerTowardAngle(state, desiredAngle, turnRate, dt);
    } else if (state.sailTarget && !state.anchored) {
      const tdx = shortestDeltaX(state.shipX, state.sailTarget.wx);
      const tdy = state.sailTarget.wy - state.shipY;
      const dist = Math.hypot(tdx, tdy);
      if (dist < 1.8) {
        const tgtPortId = state.sailTarget.portId;
        state.sailTarget = null;
        if (tgtPortId) {
          const p = getPort(tgtPortId);
          state.anchored = true;
          state.shipSpeedKnots *= 0.2;
          pushLog(state, `已抵近 ${p.name} 港外锚地，按 [空格] 或点击提示即可入港！`);
        }
      } else {
        const baseAngle = Math.atan2(tdx, -tdy);
        const clearAngle = this.findClearAngle(state.shipX, state.shipY, baseAngle);
        this.steerTowardAngle(state, clearAngle, turnRate, dt);
      }
    }
    // Else: Authentic 1994 UW2 autopilot — ship continues cruising smoothly on shipAngle when not anchored!

    state.shipHeading = ((Math.round(state.shipAngle / (Math.PI / 4)) % 8) + 8) % 8;

    // 2. Smooth velocity & wind physics
    const dx = Math.sin(state.shipAngle);
    const dy = -Math.cos(state.shipAngle);
    const baseSpeed = flag ? getShipComputedSpeed(flag) : 6.0;
    const sailPct = flag ? flag.crewRatio.sailing : 45;
    const wind = this.getWindAt(state.shipX, state.shipY);
    const [wx, wy] = DIR_VECS[wind.windDir];
    const align = dx * wx + dy * wy; // -1 headwind .. +1 tailwind
    const windFactor = 1 + align * 0.30 * wind.windSpd;
    const [cx, cy] = DIR_VECS[wind.currentDir];

    const targetKnots = state.anchored
      ? 0
      : Math.max(3.2, (baseSpeed * 0.95) * (0.68 + sailPct / 115) * windFactor);
    state.shipSpeedKnots += (targetKnots - state.shipSpeedKnots) * Math.min(1, dt * 4.5);

    if (state.shipSpeedKnots >= 0.15) {
      const mx = (dx * state.shipSpeedKnots * 0.72 + cx * wind.currentSpd * 0.65) * dt * 1.45;
      const my = (dy * state.shipSpeedKnots * 0.72 + cy * wind.currentSpd * 0.65) * dt * 1.45;

      const nx = wrapWorldX(state.shipX + mx);
      const ny = Math.max(4, Math.min(WORLD_H - 13, state.shipY + my));

      // Smooth coastal sliding collision against real WORLDMAP.LZW terrain
      let moved = false;
      if (this.isOceanTile(nx, ny)) {
        state.shipX = nx;
        state.shipY = ny;
        moved = true;
      } else if (this.isOceanTile(nx, state.shipY)) {
        state.shipX = nx;
        moved = true;
      } else if (this.isOceanTile(state.shipX, ny)) {
        state.shipY = ny;
        moved = true;
      } else {
        // Gentle tangent nudge so headlands never snag rigidly
        const perpX = -dy * 0.65;
        const perpY = dx * 0.65;
        if (this.isOceanTile(state.shipX + perpX, state.shipY + perpY)) {
          state.shipX = wrapWorldX(state.shipX + perpX);
          state.shipY = Math.max(4, Math.min(WORLD_H - 13, state.shipY + perpY));
          moved = true;
        } else if (this.isOceanTile(state.shipX - perpX, state.shipY - perpY)) {
          state.shipX = wrapWorldX(state.shipX - perpX);
          state.shipY = Math.max(4, Math.min(WORLD_H - 13, state.shipY - perpY));
          moved = true;
        } else {
          state.shipSpeedKnots *= 0.35;
          if (state.sailTarget && !state.sailTarget.portId) {
            state.sailTarget = null;
          }
        }
      }

      if (moved) {
        revealFogAround(state, state.shipX, state.shipY);
      }

      // Calm, readable time pacing (+1h every ~0.42s scaled by ship speed)
      const speedRatio = Math.max(0.4, state.shipSpeedKnots / 8.0);
      this.seaAccum += dt * speedRatio;
      state.sailTicker += dt;
      if (this.seaAccum >= 0.42) {
        this.seaAccum -= 0.42;
        const prevDay = state.day;
        advanceClock(state, 60);
        if (state.day > prevDay) {
          this.consumeDailySupplies(state);
          const nearPort = this.getNearestPort(state.shipX, state.shipY, 10);
          if (!nearPort && state.sailTicker > 4.5 && Math.random() < 0.085) {
            state.sailTicker = 0;
            onEncounter();
          }
        }
      }
    }

    const dockPort = this.getNearbyDockablePort(state);
    const dockId = dockPort?.port.id || null;
    const changed = dockId !== this.lastDockPortId;
    this.lastDockPortId = dockId;
    return changed;
  }

  cmdMeasure(state: GameState): string {
    advanceClock(state, 30);
    const hasSextant = (state.inventory['sextant'] || 0) > 0;
    const hasQuadrant = (state.inventory['quadrant'] || 0) > 0;
    const pos = this.formatLatLon(state.shipX, state.shipY);
    const wind = this.getWindAt(state.shipX, state.shipY);
    const near = this.getNearestPort(state.shipX, state.shipY);
    const prec = hasSextant ? '六分仪精确测定' : hasQuadrant ? '象限仪测定' : '粗略星象估算';
    const portInfo = near ? `最近港口：${near.port.name}（约 ${Math.round(near.dist * 12)} 海里）` : '';
    const msg = `【${prec}】坐标 ${pos} · 风向${DIR_LABELS[wind.windDir]}（风力${wind.windSpd}级）· 洋流${DIR_LABELS[wind.currentDir]}。${portInfo}`;
    pushLog(state, msg);
    return msg;
  }

  cmdLookout(state: GameState): { found: DiscoveryDef | null; message: string } {
    advanceClock(state, 40);
    const r = getVisionRadius(state) * 12 + 4; // in world pixels
    const added = revealFogAround(state, state.shipX, state.shipY, getVisionRadius(state) + 1);
    for (const d of DISCOVERIES) {
      if (state.discoveredIds.includes(d.id)) continue;
      const dist = Math.hypot(shortestDeltaX(state.shipX, d.wx), d.wy - state.shipY);
      if (dist <= r) {
        state.discoveredIds.push(d.id);
        state.fame += d.fame;
        state.gold += d.reward;
        const msg = `【瞭望发现！】「${d.name}」！${d.desc}（获赏 ${d.reward}G，声望 +${d.fame}）`;
        pushLog(state, msg);
        return { found: d, message: msg };
      }
    }
    const nearPort = this.getNearestPort(state.shipX, state.shipY, r);
    const portHint = nearPort ? `隐约望见 ${nearPort.port.name} 的灯塔轮廓！` : '四顾茫茫，唯有海鸥与碧波。';
    const msg = `【瞭望】拨开迷雾 +${added} 扇区。${portHint}`;
    pushLog(state, msg);
    return { found: null, message: msg };
  }

  cmdLandOrDock(state: GameState): { dockedPortId: string | null; discovery: DiscoveryDef | null; message: string } {
    const near = this.getNearestPort(state.shipX, state.shipY, 6.5);
    if (near) {
      state.currentPortId = near.port.id;
      state.daysAtSea = 0;
      state.scurvy = false;
      state.anchored = false;
      if (!state.visitedPorts.includes(near.port.id)) {
        state.visitedPorts.push(near.port.id);
        state.fame += 25;
      }
      // Restore slight morale on safe harbor arrival
      state.morale = Math.min(100, state.morale + 5);
      const msg = `安全驶入 ${near.port.name} 港！长期航行的坏血病风险已解除。`;
      pushLog(state, msg);
      return { dockedPortId: near.port.id, discovery: null, message: msg };
    }

    if (!this.isAdjacentToLand(state.shipX, state.shipY)) {
      const msg = '附近没有港口或可供登陆的海岸！请靠近陆地后再试。';
      pushLog(state, msg);
      return { dockedPortId: null, discovery: null, message: msg };
    }

    advanceClock(state, 180);
    // Check hidden coastal discovery/village
    for (const d of DISCOVERIES) {
      if (state.discoveredIds.includes(d.id)) continue;
      const dist = Math.hypot(shortestDeltaX(state.shipX, d.wx), d.wy - state.shipY);
      if (dist <= 16) {
        state.discoveredIds.push(d.id);
        state.fame += d.fame;
        state.gold += d.reward;
        if (d.kind === 'village') {
          for (const s of state.fleet) {
            s.water = Math.max(s.water, Math.min(25, s.cargoCap));
            s.food = Math.max(s.food, Math.min(25, s.cargoCap - s.water));
          }
          state.scurvy = false;
        }
        const msg = `【登陆探索发现】「${d.name}」！${d.desc}（+${d.reward}G，声望 +${d.fame}）`;
        pushLog(state, msg);
        return { dockedPortId: null, discovery: d, message: msg };
      }
    }

    // Standard shoreline foraging
    const flag = state.fleet[0];
    if (flag) {
      flag.water = Math.min(flag.cargoCap - flag.food - flag.lumber - flag.ammo, flag.water + 6);
    }
    const msg = '靠岸登陆探查：发现一处甘泉，补充了少量淡水（+6）。未发现未知遗迹。';
    pushLog(state, msg);
    return { dockedPortId: null, discovery: null, message: msg };
  }

  cmdToggleAnchor(state: GameState): string {
    state.anchored = !state.anchored;
    const msg = state.anchored ? '已下锚收帆，舰队原地停泊。' : '已起锚扬帆，继续航行！';
    pushLog(state, msg);
    return msg;
  }

  cmdUseLimeJuice(state: GameState): boolean {
    if ((state.inventory['lime_juice'] || 0) <= 0) {
      pushLog(state, '船上没有青柠汁了！');
      return false;
    }
    state.inventory['lime_juice'] -= 1;
    state.scurvy = false;
    state.morale = Math.min(100, state.morale + 10);
    pushLog(state, '向全舰队分发青柠汁！坏血病治愈，士气 +10！');
    return true;
  }

  getItemVisionBonus(state: GameState): number {
    let b = 0;
    for (const [id, qty] of Object.entries(state.inventory)) {
      if (qty > 0) b += getItem(id).visionBonus || 0;
    }
    return b;
  }

  getNearestPortInfo(state: GameState): { port: PortDef; dist: number } | null {
    return this.getNearestPort(state.shipX, state.shipY);
  }

  getCurrentPort(state: GameState): PortDef {
    return getPort(state.currentPortId);
  }
}
