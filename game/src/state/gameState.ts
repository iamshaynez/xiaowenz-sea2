import {
  getPort,
  getShipClass,
  getMaterial,
  getCannon,
  getItem,
  getOfficer,
  getSectorId,
  type FacilityId,
  type NationId,
  PORTS,
  SECTOR_COLS,
  SECTOR_ROWS,
  WORLD_W,
  WORLD_H,
} from '../data/orthodoxData';
import { getProtagonist, type StoryBeat } from '../data/stories';
import type { SndtSession } from '../systems/sndtVm';

export type ScreenMode =
  | 'title'
  | 'charSelect'
  | 'cutscene'
  | 'harbor'
  | 'world'
  | 'battle'
  | 'duel'
  | 'ending';

export type ModalId =
  | null
  | FacilityId
  | 'cmdMenu'
  | 'minimap'
  | 'fleet'
  | 'items'
  | 'journal'
  | 'worldChart'
  | 'seaSupply'
  | 'captureLoot';

export type WingmanOrder = 'attack' | 'protect' | 'retreat' | 'hold';

export interface CrewRatio {
  sailing: number; // %
  lookout: number; // %
  gunnery: number; // %
}

export interface FleetShip {
  id: string;
  name: string;
  classId: string;
  materialId: string;
  cannonTypeId: string;
  figureheadId: string;
  hull: number;
  maxHull: number;
  // Shared totalSpace = crewCap + cannonCap + cargoCap
  crewCap: number;
  cannonCap: number;
  cargoCap: number;
  crew: number;
  cannons: number;
  // Supplies inside cargoCap (1 unit = 1 space)
  water: number;
  food: number;
  lumber: number;
  ammo: number;
  cargo: Record<string, number>; // trade goods also inside cargoCap!
  crewRatio: CrewRatio;
  captainId: string | null; // null = protagonist on flagship
}

export interface ActiveQuest {
  templateId: string;
  acceptedDay: number;
}

export interface CutsceneState {
  title: string;
  beats: StoryBeat[];
  index: number;
  choiceReply: { speaker: string; kao: string; text: string } | null;
  afterAction: 'enterPort' | 'resume' | 'ending';
  onCompleteChapter?: number;
}

export interface BattleUnit {
  id: string;
  name: string;
  classId: string;
  side: 'player' | 'enemy';
  isFlagship: boolean;
  gx: number; // 0..15
  gy: number; // 0..9
  facing: number; // 0..7
  hull: number;
  maxHull: number;
  crew: number;
  maxCrew: number;
  cannons: number;
  cannonRange: number;
  cannonPower: number;
  ammo: number;
  mp: number;
  maxMp: number;
  acted: boolean;
  shipRefId?: string; // links to player FleetShip.id
  materialId: string;
  cannonTypeId: string;
}

export interface CapturedCandidate {
  id: string;
  name: string;
  classId: string;
  materialId: string;
  cannonTypeId: string;
  hull: number;
  maxHull: number;
  crew: number;
  cannons: number;
  lootGold: number;
}

export interface GridBattleState {
  enemyName: string;
  enemyKao: string;
  gridW: number; // 16
  gridH: number; // 10
  windDir: number; // 0..7
  turn: number;
  sideTurn: 'player' | 'enemy';
  units: BattleUnit[];
  selectedUnitId: string | null;
  mode: 'move' | 'fire' | 'board';
  wingmanOrder: WingmanOrder;
  bountyGold: number;
  capturePool: CapturedCandidate[];
  log: string[];
  finished: boolean;
  victory: boolean;
}

export type DuelAttackMove = 'light' | 'heavy' | 'thrust';
export type DuelDefendMove = 'dodge' | 'block' | 'parry';

export interface DuelState {
  enemyName: string;
  enemyKao: string;
  enemyAtk: number;
  enemyDef: number;
  phase: 'attack' | 'defend';
  playerHp: number;
  playerMaxHp: number;
  enemyHp: number;
  enemyMaxHp: number;
  round: number;
  lastPlayerMove: string | null;
  lastEnemyMove: string | null;
  log: string[];
  finished: boolean;
  victory: boolean;
  rewardGold: number;
  fromBattle: boolean;
}

export interface GameState {
  screen: ScreenMode;
  protagonistId: string;
  scenarioId: number; // 1=Joao, 2=Catalina, 3=Otto, 4=Ernst, 5=Pietro, 6=Ali
  scenarioChapter: number; // 0..N inside SNR{id}.DAT
  scenarioFlags: Record<number, number>;
  firedTriggers: Record<string, number>;
  sndtSession: SndtSession | null;
  chapter: number;
  storyCompleted: boolean;
  cutscene: CutsceneState | null;
  modal: ModalId;
  portraitMode: 'hd' | 'dos';
  soundOn: boolean;
  // Time (24h orthodox clock!)
  day: number;
  hour: number; // 0..23
  minute: number; // 0..59
  // Player core
  gold: number;
  fame: number;
  luck: number;
  morale: number;
  fatigue: number;
  playerHp: number;
  playerMaxHp: number;
  // Banking
  bankDeposit: number;
  bankLoan: number;
  loanDueDay: number;
  // Location
  currentPortId: string;
  // Port town walker coordinates (real 96x96 tile space)
  walkerX: number;
  walkerY: number;
  walkerFacing: 'n' | 's' | 'e' | 'w';
  nearbyFacility: FacilityId | null;
  // World ocean coordinates (real 1080x540 DOS globe)
  shipX: number;
  shipY: number;
  shipHeading: number;
  shipAngle: number; // radians: 0=North, PI/2=East, PI=South, -PI/2=West
  shipSpeedKnots: number; // smoothed speed 0..18
  sailTarget: { wx: number; wy: number; portId?: string } | null;
  worldZoom: number; // allowed steps: 2.4, 3.6, 5.5
  anchored: boolean;
  daysAtSea: number;
  scurvy: boolean;
  // Fleet & Officers
  fleet: FleetShip[];
  officers: string[];
  firstMateId: string | null;
  accountantId: string | null;
  navigatorId: string | null;
  // Equipment & Inventory
  equippedSword: string | null;
  equippedArmor: string | null;
  inventory: Record<string, number>;
  // Diplomacy, Investments & Affinity
  portInvestments: Record<string, { commerce: number; industry: number }>;
  nationRelations: Record<NationId, number>; // -100..100
  waitressAffinity: Record<string, number>;
  // Discovery & Fog of War (90x45 = 4050 sectors)
  visitedPorts: string[];
  discoveredIds: string[];
  exploredSectors: number[]; // sorted unique sector IDs 0..4049
  soldSectorsCount: number;
  bountiesWon: number;
  // Quests & Logs
  activeQuests: ActiveQuest[];
  completedQuestIds: string[];
  rumorsUnlocked: string[];
  messageLog: string[];
  // Active encounters
  battle: GridBattleState | null;
  duel: DuelState | null;
  // Cached dynamic prices per port visit
  portStockMod: Record<string, number>;
  sailTicker: number;
}

const SAVE_KEY = 'xiaowenz_sea2_orthodox_v2';

export const ALL_NATIONS: NationId[] = ['portugal', 'spain', 'ottoman', 'england', 'italy', 'holland'];

export function calcShipUsedSpace(ship: FleetShip): number {
  const cargoSum = Object.values(ship.cargo).reduce((a, b) => a + b, 0);
  return ship.water + ship.food + ship.lumber + ship.ammo + cargoSum;
}

export function calcShipFreeCargo(ship: FleetShip): number {
  return Math.max(0, ship.cargoCap - calcShipUsedSpace(ship));
}

export function calcShipGoodsSum(ship: FleetShip): number {
  return Object.values(ship.cargo).reduce((a, b) => a + b, 0);
}

export function totalFreeCargo(state: GameState): number {
  return state.fleet.reduce((acc, s) => acc + calcShipFreeCargo(s), 0);
}

export function totalGoodInFleet(state: GameState, goodId: string): number {
  return state.fleet.reduce((acc, s) => acc + (s.cargo[goodId] || 0), 0);
}

export function addGoodToFleet(state: GameState, goodId: string, qty: number): number {
  let remaining = qty;
  for (const s of state.fleet) {
    const free = calcShipFreeCargo(s);
    if (free <= 0) continue;
    const put = Math.min(free, remaining);
    s.cargo[goodId] = (s.cargo[goodId] || 0) + put;
    remaining -= put;
    if (remaining <= 0) break;
  }
  return qty - remaining;
}

export function removeGoodFromFleet(state: GameState, goodId: string, qty: number): number {
  let remaining = qty;
  for (const s of state.fleet) {
    const have = s.cargo[goodId] || 0;
    if (have <= 0) continue;
    const take = Math.min(have, remaining);
    s.cargo[goodId] = have - take;
    if (s.cargo[goodId] === 0) delete s.cargo[goodId];
    remaining -= take;
    if (remaining <= 0) break;
  }
  return qty - remaining;
}

export function calcPlayerCombatStats(state: GameState): { atk: number; def: number } {
  const hero = getProtagonist(state.protagonistId);
  const swordAtk = state.equippedSword ? getItem(state.equippedSword).atk || 0 : 0;
  const armorDef = state.equippedArmor ? getItem(state.equippedArmor).def || 0 : 0;
  return {
    atk: Math.round(hero.stats.combat * 0.35 + swordAtk),
    def: Math.round(hero.stats.combat * 0.22 + armorDef),
  };
}

export function getBestSkill(state: GameState, kind: 'nav' | 'combat' | 'trade'): number {
  const hero = getProtagonist(state.protagonistId);
  let best = hero.stats[kind];
  for (const oid of state.officers) {
    const o = getOfficer(oid);
    if (o[kind] > best) best = o[kind];
  }
  if (kind === 'nav' && state.navigatorId) best = Math.max(best, getOfficer(state.navigatorId).nav + 4);
  if (kind === 'trade' && state.accountantId) best = Math.max(best, getOfficer(state.accountantId).trade + 4);
  if (kind === 'combat' && state.firstMateId) best = Math.max(best, getOfficer(state.firstMateId).combat + 4);
  return best;
}

export function getVisionRadius(state: GameState): number {
  const flag = state.fleet[0];
  const lookoutPct = flag ? flag.crewRatio.lookout : 30;
  const hasTelescope = (state.inventory['telescope'] || 0) > 0 ? 1 : 0;
  const navBonus = getBestSkill(state, 'nav') >= 88 ? 1 : 0;
  return 1 + (lookoutPct >= 40 ? 1 : 0) + hasTelescope + navBonus; // in sectors (each 12x12 world pixels)
}

export function revealFogAround(state: GameState, wx: number, wy: number, radiusSectors?: number): number {
  const r = radiusSectors ?? getVisionRadius(state);
  const cx = Math.floor((((Math.floor(wx) % WORLD_W) + WORLD_W) % WORLD_W) / 12);
  const cy = Math.max(0, Math.min(SECTOR_ROWS - 1, Math.floor(wy / 12)));
  const set = new Set(state.exploredSectors);
  let added = 0;
  for (let dy = -r; dy <= r; dy++) {
    const ny = cy + dy;
    if (ny < 0 || ny >= SECTOR_ROWS) continue;
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + 1) continue;
      const nx = ((cx + dx) % SECTOR_COLS + SECTOR_COLS) % SECTOR_COLS;
      const sid = ny * SECTOR_COLS + nx;
      if (!set.has(sid)) {
        set.add(sid);
        added++;
      }
    }
  }
  if (added > 0) {
    state.exploredSectors = Array.from(set).sort((a, b) => a - b);
  }
  return added;
}

export function createShip(
  id: string,
  name: string,
  classId: string,
  materialId = 'cedar',
  cannonTypeId = 'demiculverin',
  figureheadId = 'none',
): FleetShip {
  const cls = getShipClass(classId);
  const mat = getMaterial(materialId);
  const maxHull = Math.round(cls.maxHull * mat.hullMult);
  const crewCap = cls.defaultCrew;
  const cannonCap = cls.defaultCannon;
  const cargoCap = cls.totalSpace - crewCap - cannonCap;
  return {
    id,
    name,
    classId,
    materialId,
    cannonTypeId,
    figureheadId,
    hull: maxHull,
    maxHull,
    crewCap,
    cannonCap,
    cargoCap,
    crew: Math.min(crewCap, Math.max(cls.minCrewToSail + 8, Math.round(crewCap * 0.72))),
    cannons: Math.min(cannonCap, Math.round(cannonCap * 0.65)),
    water: Math.min(28, Math.floor(cargoCap * 0.18)),
    food: Math.min(28, Math.floor(cargoCap * 0.18)),
    lumber: 4,
    ammo: Math.min(18, Math.floor(cargoCap * 0.12)),
    cargo: {},
    crewRatio: { sailing: 45, lookout: 25, gunnery: 30 },
    captainId: null,
  };
}

export function advanceClock(state: GameState, minutes: number): void {
  let totalMin = state.hour * 60 + state.minute + minutes;
  const daysAdd = Math.floor(totalMin / 1440);
  totalMin = ((totalMin % 1440) + 1440) % 1440;
  if (daysAdd > 0) {
    state.day += daysAdd;
    // Daily bank interest (approx 0.1% deposit, 0.25% loan)
    if (state.bankDeposit > 0) {
      state.bankDeposit += Math.floor(state.bankDeposit * 0.001 * daysAdd);
    }
    if (state.bankLoan > 0) {
      state.bankLoan += Math.ceil(state.bankLoan * 0.0025 * daysAdd);
    }
    // Monthly wages every 30 days
    if (state.day % 30 === 0) {
      const wages = state.officers.reduce((acc, oid) => acc + getOfficer(oid).salary, 0);
      if (wages > 0) {
        if (state.gold >= wages) {
          state.gold -= wages;
          pushLog(state, `支付航海士月薪 ${wages}G。`);
        } else {
          state.morale = Math.max(20, state.morale - 10);
          pushLog(state, `资金不足支付月薪 ${wages}G，全舰士气下降！`);
        }
      }
    }
  }
  state.hour = Math.floor(totalMin / 60);
  state.minute = totalMin % 60;
}

export function getPortEffectiveStats(state: GameState, portId: string): { commerce: number; industry: number } {
  const p = getPort(portId);
  const inv = state.portInvestments[portId] || { commerce: 0, industry: 0 };
  return {
    commerce: Math.min(1000, p.commerce + inv.commerce),
    industry: Math.min(1000, p.industry + inv.industry),
  };
}

const HERO_SCENARIO_ID: Record<string, number> = {
  joao: 1,
  catalina: 2,
  otto: 3,
  ernst: 4,
  pietro: 5,
  ali: 6,
};

export function createInitialState(protagonistId = 'joao'): GameState {
  const hero = getProtagonist(protagonistId);
  const port = getPort(hero.startPortId);
  // Prefer authentic hydrated DOS starter gear/ship if loaded
  const starterShipCls = hero.id === 'joao' ? 'ship_5' : hero.id === 'catalina' ? 'ship_4' : hero.id === 'otto' ? 'ship_8' : hero.id === 'ernst' ? 'ship_4' : hero.id === 'pietro' ? 'ship_3' : 'ship_1';
  const flagship = createShip('flagship', hero.startShipName, starterShipCls, 'cedar', 'demiculverin', 'none');

  const initOfficers: string[] = [];
  const state: GameState = {
    screen: 'title',
    protagonistId: hero.id,
    scenarioId: HERO_SCENARIO_ID[hero.id] || 1,
    scenarioChapter: 0,
    scenarioFlags: {},
    firedTriggers: {},
    sndtSession: null,
    chapter: 1,
    storyCompleted: false,
    cutscene: null,
    modal: null,
    portraitMode: 'hd',
    soundOn: true,
    day: 1,
    hour: 9,
    minute: 0,
    gold: hero.startGold,
    fame: 40,
    luck: 60,
    morale: 92,
    fatigue: 0,
    playerHp: 100,
    playerMaxHp: 100,
    bankDeposit: 0,
    bankLoan: 0,
    loanDueDay: 0,
    currentPortId: port.id,
    walkerX: 55,
    walkerY: 66,
    walkerFacing: 'n',
    nearbyFacility: null,
    shipX: port.wx,
    shipY: port.wy,
    shipHeading: 2,
    shipAngle: Math.PI / 2,
    shipSpeedKnots: 0,
    sailTarget: null,
    worldZoom: 5.5,
    anchored: false,
    daysAtSea: 0,
    scurvy: false,
    fleet: [flagship],
    officers: initOfficers,
    firstMateId: null,
    accountantId: null,
    navigatorId: null,
    equippedSword: 'item_1',
    equippedArmor: 'item_18',
    inventory: {
      item_0: 1,
      item_1: 1,
      item_18: 1,
      lime_juice: 2,
      silk_scarf: 1,
    },
    portInvestments: {},
    nationRelations: {
      portugal: 40,
      spain: 10,
      ottoman: 0,
      england: 10,
      italy: 20,
      holland: 15,
    },
    waitressAffinity: {},
    visitedPorts: [port.id],
    discoveredIds: [],
    exploredSectors: [],
    soldSectorsCount: 0,
    bountiesWon: 0,
    activeQuests: [],
    completedQuestIds: [],
    rumorsUnlocked: [],
    messageLog: [`1522年 · ${hero.name} 从${port.name}启航，原教旨航海生涯正式开始。`],
    battle: null,
    duel: null,
    portStockMod: {},
    sailTicker: 0,
  };
  // Set hero nation affinity high
  const natKey = (port.nation as NationId) || 'portugal';
  state.nationRelations[natKey] = 65;
  // Reveal initial fog around home port & Mediterranean starter coastline
  revealFogAround(state, port.wx, port.wy, 3);
  return state;
}

export function pushLog(state: GameState, msg: string): void {
  const hh = String(state.hour).padStart(2, '0');
  const mm = String(state.minute).padStart(2, '0');
  state.messageLog.unshift(`[D${state.day} ${hh}:${mm}] ${msg}`);
  if (state.messageLog.length > 36) state.messageLog.pop();
}

export function saveGame(state: GameState): void {
  try {
    const clean = { ...state, battle: null, duel: null, cutscene: null, sndtSession: null, modal: null, sailTarget: null };
    localStorage.setItem(SAVE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
}

export function hasSavedGame(): boolean {
  try {
    return Boolean(localStorage.getItem(SAVE_KEY));
  } catch {
    return false;
  }
}

export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GameState;
    if (!parsed.fleet || parsed.fleet.length === 0) return null;
    if (!parsed.exploredSectors) parsed.exploredSectors = [];
    if (!parsed.inventory) parsed.inventory = {};
    if (!parsed.nationRelations) parsed.nationRelations = { portugal: 40, spain: 10, ottoman: 0, england: 10, italy: 20, holland: 15 };
    if (!parsed.portInvestments) parsed.portInvestments = {};
    if (!parsed.scenarioId) parsed.scenarioId = HERO_SCENARIO_ID[parsed.protagonistId] || 1;
    if (parsed.scenarioChapter === undefined) parsed.scenarioChapter = 0;
    if (!parsed.scenarioFlags) parsed.scenarioFlags = {};
    if (!parsed.firedTriggers) parsed.firedTriggers = {};
    if (parsed.shipAngle === undefined) parsed.shipAngle = ((parsed.shipHeading ?? 2) * Math.PI) / 4;
    if (parsed.shipSpeedKnots === undefined) parsed.shipSpeedKnots = 0;
    parsed.sailTarget = null;
    if (!parsed.worldZoom) parsed.worldZoom = 5.5;
    parsed.sndtSession = null;
    parsed.screen = 'harbor';
    parsed.modal = null;
    return parsed;
  } catch {
    return null;
  }
}

export function getShipComputedSpeed(ship: FleetShip): number {
  const cls = getShipClass(ship.classId);
  const mat = getMaterial(ship.materialId);
  const crewFactor = ship.crew >= cls.minCrewToSail ? 1.0 : 0.45;
  return Math.max(2.5, (cls.speed + mat.speedMod) * crewFactor);
}

export function getCannonInfo(ship: FleetShip) {
  return getCannon(ship.cannonTypeId);
}

// Keep unused imports quiet if needed
export { getSectorId, PORTS };
