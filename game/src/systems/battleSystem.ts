import { getCannon, getShipClass } from '../data/orthodoxData';
import {
  createShip,
  pushLog,
  type BattleUnit,
  type CapturedCandidate,
  type GameState,
  type GridBattleState,
  type WingmanOrder,
} from '../state/gameState';
import { DIR_VECS } from './sailingSystem';

export const BATTLE_GRID_W = 16;
export const BATTLE_GRID_H = 10;

const PIRATE_FLEETS = [
  { name: '巴巴里劫掠队', kao: '23', bounty: 1200, classes: ['caravel_r', 'hansa_cog'] },
  { name: '红须海盗团', kao: '07', bounty: 1850, classes: ['caravel_l', 'caravel_r'] },
  { name: '地中海私掠舰队', kao: '23', bounty: 2400, classes: ['carrack', 'caravel_l', 'hansa_cog'] },
  { name: '黑暗舰队主力', kao: '07', bounty: 3600, classes: ['galleon', 'carrack', 'caravel_l'] },
];

export function gridDist(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

export function startNavalBattle(state: GameState, windDir = 2): void {
  const tier = Math.min(PIRATE_FLEETS.length - 1, Math.floor((state.bountiesWon + state.chapter - 1) / 1.5));
  const preset = PIRATE_FLEETS[tier];
  const units: BattleUnit[] = [];

  // Player fleet units (left flank)
  state.fleet.slice(0, 5).forEach((s, idx) => {
    const c = getCannon(s.cannonTypeId);
    units.push({
      id: `p_${idx}`,
      name: s.name,
      classId: s.classId,
      side: 'player',
      isFlagship: idx === 0,
      gx: idx === 0 ? 2 : 1,
      gy: Math.min(BATTLE_GRID_H - 1, 2 + idx * 2),
      facing: 2,
      hull: s.hull,
      maxHull: s.maxHull,
      crew: s.crew,
      maxCrew: s.crewCap,
      cannons: s.cannons,
      cannonRange: c.range,
      cannonPower: c.power,
      ammo: s.ammo,
      mp: calcUnitMaxMp(s.classId, windDir, 2),
      maxMp: calcUnitMaxMp(s.classId, windDir, 2),
      acted: false,
      shipRefId: s.id,
      materialId: s.materialId,
      cannonTypeId: s.cannonTypeId,
    });
  });

  // Enemy fleet units (right flank)
  preset.classes.forEach((cid, idx) => {
    const cls = getShipClass(cid);
    const cannonId = idx === 0 && tier >= 2 ? 'culverin' : 'saker';
    const c = getCannon(cannonId);
    units.push({
      id: `e_${idx}`,
      name: idx === 0 ? `${preset.name}旗舰` : `${preset.name} ${idx + 1}号`,
      classId: cid,
      side: 'enemy',
      isFlagship: idx === 0,
      gx: idx === 0 ? 12 : 13 + (idx % 2),
      gy: Math.min(BATTLE_GRID_H - 1, 2 + idx * 2),
      facing: 6,
      hull: Math.round(cls.maxHull * (0.85 + tier * 0.08)),
      maxHull: Math.round(cls.maxHull * (0.85 + tier * 0.08)),
      crew: Math.round(cls.defaultCrew * 0.8),
      maxCrew: cls.defaultCrew,
      cannons: Math.round(cls.defaultCannon * 0.8),
      cannonRange: c.range,
      cannonPower: c.power,
      ammo: 24,
      mp: calcUnitMaxMp(cid, windDir, 6),
      maxMp: calcUnitMaxMp(cid, windDir, 6),
      acted: false,
      materialId: tier >= 2 ? 'oak' : 'cedar',
      cannonTypeId: cannonId,
    });
  });

  const battle: GridBattleState = {
    enemyName: preset.name,
    enemyKao: preset.kao,
    gridW: BATTLE_GRID_W,
    gridH: BATTLE_GRID_H,
    windDir,
    turn: 1,
    sideTurn: 'player',
    units,
    selectedUnitId: units[0].id,
    mode: 'move',
    wingmanOrder: 'attack',
    bountyGold: preset.bounty,
    capturePool: [],
    log: [`遭遇「${preset.name}」！风向修正移动力，点击高亮格移动或炮击敌舰。`],
    finished: false,
    victory: false,
  };
  state.battle = battle;
  state.screen = 'battle';
  state.modal = null;
  pushLog(state, `爆发多舰队海战：迎击「${preset.name}」！`);
}

function calcUnitMaxMp(classId: string, windDir: number, moveFacing: number): number {
  const cls = getShipClass(classId);
  const base = cls.speed >= 9 ? 4 : cls.speed >= 7.5 ? 3 : 2;
  const [wx, wy] = DIR_VECS[windDir];
  const [fx, fy] = DIR_VECS[moveFacing];
  const dot = wx * fx + wy * fy;
  return Math.max(2, Math.min(5, Math.round(base + (dot > 0.35 ? 1 : dot < -0.5 ? -1 : 0))));
}

function isOccupied(battle: GridBattleState, gx: number, gy: number, ignoreId?: string): boolean {
  return battle.units.some((u) => u.hull > 0 && u.crew > 0 && u.id !== ignoreId && u.gx === gx && u.gy === gy);
}

export function getReachableCells(battle: GridBattleState, unit: BattleUnit): Set<string> {
  const res = new Set<string>();
  if (unit.mp <= 0 || unit.hull <= 0) return res;
  const dist = new Map<string, number>();
  const q: Array<{ x: number; y: number; d: number }> = [{ x: unit.gx, y: unit.gy, d: 0 }];
  dist.set(`${unit.gx},${unit.gy}`, 0);

  while (q.length > 0) {
    const cur = q.shift()!;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= battle.gridW || ny >= battle.gridH) continue;
      if (isOccupied(battle, nx, ny, unit.id)) continue;
      const nd = cur.d + 1;
      if (nd > unit.mp) continue;
      const key = `${nx},${ny}`;
      if (!dist.has(key) || dist.get(key)! > nd) {
        dist.set(key, nd);
        res.add(key);
        q.push({ x: nx, y: ny, d: nd });
      }
    }
  }
  return res;
}

export function moveBattleUnit(state: GameState, unitId: string, gx: number, gy: number): boolean {
  const b = state.battle;
  if (!b || b.finished || b.sideTurn !== 'player') return false;
  const u = b.units.find((x) => x.id === unitId && x.side === 'player' && x.hull > 0);
  if (!u) return false;
  const reach = getReachableCells(b, u);
  if (!reach.has(`${gx},${gy}`)) return false;
  const cost = Math.abs(gx - u.gx) + Math.abs(gy - u.gy);
  u.facing = Math.abs(gx - u.gx) >= Math.abs(gy - u.gy) ? (gx >= u.gx ? 2 : 6) : gy >= u.gy ? 4 : 0;
  u.gx = gx;
  u.gy = gy;
  u.mp = Math.max(0, u.mp - cost);
  b.log.unshift(`${u.name} 驶向 (${gx + 1},${gy + 1})，剩余行动力 ${u.mp}。`);
  return true;
}

export function fireBattleCannon(state: GameState, attackerId: string, targetId: string): boolean {
  const b = state.battle;
  if (!b || b.finished) return false;
  const atk = b.units.find((x) => x.id === attackerId && x.hull > 0 && x.crew > 0);
  const def = b.units.find((x) => x.id === targetId && x.hull > 0 && x.crew > 0);
  if (!atk || !def || atk.side === def.side) return false;
  if (atk.acted) {
    b.log.unshift(`${atk.name} 本回合已行动过。`);
    return false;
  }
  if (atk.ammo <= 0) {
    b.log.unshift(`${atk.name} 炮弹耗尽！请改用接舷白刃！`);
    return false;
  }
  const d = gridDist(atk.gx, atk.gy, def.gx, def.gy);
  if (d > atk.cannonRange) {
    b.log.unshift(`超出 ${atk.name} 火炮射程（${d} > ${atk.cannonRange}）！`);
    return false;
  }

  atk.ammo -= 1;
  atk.acted = true;
  const gunneryMult = atk.side === 'player' && atk.shipRefId
    ? 0.7 + ((state.fleet.find((s) => s.id === atk.shipRefId)?.crewRatio.gunnery || 30) / 100)
    : 1.0;
  const rawDmg = Math.max(8, Math.round(atk.cannons * atk.cannonPower * gunneryMult * (0.65 + Math.random() * 0.35)));
  const crewDmg = Math.max(1, Math.round(rawDmg * 0.14));
  def.hull = Math.max(0, def.hull - rawDmg);
  def.crew = Math.max(0, def.crew - crewDmg);
  b.log.unshift(`${atk.name} 齐射命中 ${def.name}！船体 -${rawDmg}、水手 -${crewDmg}（余弹 ${atk.ammo}）。`);

  checkBattleEnd(state);
  return true;
}

export function boardBattleUnit(state: GameState, attackerId: string, targetId: string): boolean {
  const b = state.battle;
  if (!b || b.finished) return false;
  const atk = b.units.find((x) => x.id === attackerId && x.hull > 0 && x.crew > 0);
  const def = b.units.find((x) => x.id === targetId && x.hull > 0 && x.crew > 0);
  if (!atk || !def || atk.side === def.side) return false;
  if (atk.acted) return false;
  if (gridDist(atk.gx, atk.gy, def.gx, def.gy) > 1) {
    b.log.unshift('需贴近敌舰（距离 ≤ 1）方可接舷白刃！');
    return false;
  }
  atk.acted = true;
  const aLoss = Math.max(1, Math.round(def.crew * 0.16 * (0.7 + Math.random() * 0.4)));
  const dLoss = Math.max(2, Math.round(atk.crew * 0.28 * (0.75 + Math.random() * 0.4)));
  atk.crew = Math.max(0, atk.crew - aLoss);
  def.crew = Math.max(0, def.crew - dLoss);
  b.log.unshift(`${atk.name} 接舷突击 ${def.name}！敌方 -${dLoss} 水手，我方 -${aLoss} 水手。`);
  if (def.crew <= 0) {
    def.hull = 0;
    b.log.unshift(`${def.name} 水手溃散，被我方控制！`);
  }
  checkBattleEnd(state);
  return true;
}

export function setWingmanOrder(state: GameState, order: WingmanOrder): void {
  if (!state.battle) return;
  state.battle.wingmanOrder = order;
  const labels: Record<WingmanOrder, string> = {
    attack: '全军突击',
    protect: '掩护旗舰',
    retreat: '向西撤退',
    hold: '原地待命',
  };
  state.battle.log.unshift(`僚舰指令变更为：【${labels[order]}】。`);
}

function stepUnitToward(b: GridBattleState, u: BattleUnit, tx: number, ty: number): void {
  while (u.mp > 0) {
    let best: [number, number] | null = null;
    let bestDist = gridDist(u.gx, u.gy, tx, ty);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = u.gx + dx;
      const ny = u.gy + dy;
      if (nx < 0 || ny < 0 || nx >= b.gridW || ny >= b.gridH) continue;
      if (isOccupied(b, nx, ny, u.id)) continue;
      const d = gridDist(nx, ny, tx, ty);
      if (d < bestDist) {
        bestDist = d;
        best = [nx, ny];
      }
    }
    if (!best) break;
    u.gx = best[0];
    u.gy = best[1];
    u.mp -= 1;
  }
}

export function endPlayerBattleTurn(state: GameState): void {
  const b = state.battle;
  if (!b || b.finished || b.sideTurn !== 'player') return;

  // 1. Wingman AI executes for unacted player consorts
  const enemies = b.units.filter((u) => u.side === 'enemy' && u.hull > 0 && u.crew > 0);
  const pFlag = b.units.find((u) => u.side === 'player' && u.isFlagship);
  for (const w of b.units.filter((u) => u.side === 'player' && !u.isFlagship && u.hull > 0 && u.crew > 0 && !u.acted)) {
    if (enemies.length === 0) break;
    if (b.wingmanOrder === 'hold') continue;
    if (b.wingmanOrder === 'retreat') {
      stepUnitToward(b, w, 0, w.gy);
      w.acted = true;
      continue;
    }
    if (b.wingmanOrder === 'protect' && pFlag) {
      stepUnitToward(b, w, pFlag.gx, Math.min(b.gridH - 1, pFlag.gy + 1));
    }
    const target = enemies.sort((a, c) => gridDist(w.gx, w.gy, a.gx, a.gy) - gridDist(w.gx, w.gy, c.gx, c.gy))[0];
    if (b.wingmanOrder === 'attack') {
      if (gridDist(w.gx, w.gy, target.gx, target.gy) > w.cannonRange) {
        stepUnitToward(b, w, target.gx, target.gy);
      }
    }
    if (w.ammo > 0 && gridDist(w.gx, w.gy, target.gx, target.gy) <= w.cannonRange) {
      fireBattleCannon(state, w.id, target.id);
    } else if (gridDist(w.gx, w.gy, target.gx, target.gy) <= 1) {
      boardBattleUnit(state, w.id, target.id);
    }
    if (b.finished) return;
  }

  // 2. Enemy AI turn
  b.sideTurn = 'enemy';
  const players = b.units.filter((u) => u.side === 'player' && u.hull > 0 && u.crew > 0);
  for (const e of b.units.filter((u) => u.side === 'enemy' && u.hull > 0 && u.crew > 0)) {
    e.acted = false;
    e.mp = calcUnitMaxMp(e.classId, b.windDir, 6);
    if (players.length === 0) break;
    const target = players.sort((a, c) => gridDist(e.gx, e.gy, a.gx, a.gy) - gridDist(e.gx, e.gy, c.gx, c.gy))[0];
    if (gridDist(e.gx, e.gy, target.gx, target.gy) > e.cannonRange) {
      stepUnitToward(b, e, target.gx, target.gy);
    }
    if (gridDist(e.gx, e.gy, target.gx, target.gy) <= 1) {
      boardBattleUnit(state, e.id, target.id);
    } else if (e.ammo > 0 && gridDist(e.gx, e.gy, target.gx, target.gy) <= e.cannonRange) {
      fireBattleCannon(state, e.id, target.id);
    }
    if (b.finished) return;
  }

  // 3. Next player turn
  b.turn += 1;
  b.sideTurn = 'player';
  for (const p of b.units.filter((u) => u.side === 'player' && u.hull > 0 && u.crew > 0)) {
    p.acted = false;
    p.mp = calcUnitMaxMp(p.classId, b.windDir, 2);
  }
  if (b.log.length > 24) b.log.length = 24;
}

export function syncFleetFromBattle(state: GameState): void {
  const b = state.battle;
  if (!b) return;
  for (const u of b.units.filter((x) => x.side === 'player' && x.shipRefId)) {
    const s = state.fleet.find((f) => f.id === u.shipRefId);
    if (s) {
      s.hull = Math.max(8, u.hull);
      s.crew = Math.max(4, u.crew);
      s.ammo = Math.max(0, u.ammo);
    }
  }
}

export function resolveBattleVictoryFromDuel(state: GameState): void {
  const b = state.battle;
  if (!b) return;
  const eFlag = b.units.find((u) => u.side === 'enemy' && u.isFlagship);
  if (eFlag) {
    eFlag.hull = 0;
    eFlag.crew = 0;
  }
  b.log.unshift('敌方提督在甲板单挑中落败！敌舰队投降！');
  finishVictory(state);
}

function finishVictory(state: GameState): void {
  const b = state.battle!;
  b.finished = true;
  b.victory = true;
  syncFleetFromBattle(state);
  state.bountiesWon += 1;
  state.fame += 95;
  state.gold += b.bountyGold;

  // Build capture candidates from all enemy ships
  b.capturePool = b.units
    .filter((u) => u.side === 'enemy')
    .map((u, i): CapturedCandidate => {
      const cls = getShipClass(u.classId);
      return {
        id: `cap_${Date.now()}_${i}`,
        name: `俘获·${cls.name}`,
        classId: u.classId,
        materialId: u.materialId,
        cannonTypeId: u.cannonTypeId,
        hull: Math.max(20, Math.round(u.maxHull * 0.55)),
        maxHull: u.maxHull,
        crew: Math.max(8, Math.round(cls.minCrewToSail + 6)),
        cannons: Math.max(4, Math.round(u.cannons * 0.5)),
        lootGold: Math.round(cls.price * 0.35),
      };
    });
  state.modal = 'captureLoot';
  pushLog(state, `海战大捷！击败「${b.enemyName}」，获赏金 ${b.bountyGold}G，可决定俘虏或掠夺敌船！`);
}

function checkBattleEnd(state: GameState): void {
  const b = state.battle;
  if (!b || b.finished) return;
  const eFlag = b.units.find((u) => u.side === 'enemy' && u.isFlagship);
  const enemiesAlive = b.units.some((u) => u.side === 'enemy' && u.hull > 0 && u.crew > 0);
  const pFlag = b.units.find((u) => u.side === 'player' && u.isFlagship);
  if (!enemiesAlive || !eFlag || eFlag.hull <= 0 || eFlag.crew <= 0) {
    finishVictory(state);
    return;
  }
  if (!pFlag || pFlag.hull <= 0 || pFlag.crew <= 0) {
    b.finished = true;
    b.victory = false;
    syncFleetFromBattle(state);
    state.gold = Math.max(0, state.gold - 400);
    state.morale = Math.max(25, state.morale - 15);
    pushLog(state, '旗舰重创撤退！损失 400G 应急修理费。');
  }
}

export function captureCandidateShip(state: GameState, candidateId: string): boolean {
  const b = state.battle;
  if (!b) return false;
  if (state.fleet.length >= 5) {
    pushLog(state, '舰队已满（上限 5 艘），只能选择掠夺拆毁换取金币！');
    return false;
  }
  const idx = b.capturePool.findIndex((c) => c.id === candidateId);
  if (idx < 0) return false;
  const c = b.capturePool.splice(idx, 1)[0];
  const ship = createShip(c.id, c.name, c.classId, c.materialId, c.cannonTypeId, 'none');
  ship.hull = c.hull;
  ship.crew = Math.min(ship.crewCap, c.crew);
  ship.cannons = Math.min(ship.cannonCap, c.cannons);
  state.fleet.push(ship);
  pushLog(state, `俘虏「${c.name}」编入舰队！`);
  return true;
}

export function plunderCandidateShip(state: GameState, candidateId: string): boolean {
  const b = state.battle;
  if (!b) return false;
  const idx = b.capturePool.findIndex((c) => c.id === candidateId);
  if (idx < 0) return false;
  const c = b.capturePool.splice(idx, 1)[0];
  state.gold += c.lootGold;
  pushLog(state, `掠夺并拆毁「${c.name}」，获得 ${c.lootGold}G 财物！`);
  return true;
}

export function exitBattleToWorld(state: GameState): void {
  syncFleetFromBattle(state);
  state.battle = null;
  state.modal = null;
  state.screen = 'world';
}
