/**
 * Pure read-only semantic mirror over the unmodified 1994 kernel's events and
 * DGROUP memory. Contains ZERO game rules, prices, formulas, or story data.
 *
 * Design rules:
 *  - Never writes guest memory (except the observation bridge's own breakpoint bytes,
 *    which live in kernel/observe.ts and never touch game data).
 *  - `menu.items` is only trusted (`menu.verified === true`) when it comes from the
 *    screen's own print_str batch (caller 0FEA:3A6E, emitted by menu_draw_items right
 *    before menu_open), from yes_no_prompt's fixed ['是', '否'] (caller 0FEA:48EC),
 *    or from a matching MENU.DAT record for the same item count.
 *  - Coverage is conservative: complex subscreens (list_menu, character_select,
 *    numeric pad, name grids outside New Game, unverified menus) are shown on the
 *    original DOS framebuffer so the player can always operate them.
 */
import type { KernelEvent, Observer } from '../kernel/observe';
import {
  resolveTownBackdropKey, EVENT_CG_MAP, GRAPH_EVENT_CG_KEYS, itemIconImageUrl, END_THEATER_SLIDES,
  shipCardImageUrl, goodsIconImageUrl, supplyIconImageUrl, figureheadImageUrl, skillIconImageUrl, discoveryInfo,
  GOODS_ICON_NAMES, FIGUREHEAD_NAMES, SKILL_ATTR_NAMES, DISCOVERY_ITEMS, resolvePortraitAsset,
} from './assets';

export type MenuKind = 'none' | 'standard' | 'yesno' | 'charselect' | 'grid';

import {
  TradeLedger, MARKET_CAT_NAMES, DEFAULT_CAT_THRESHOLDS, categoryOfGoodsId, goodsNameOfficial,
} from './marketIntel';

export interface ActiveMenu {
  recordId: number | null;
  items: string[];
  cursor: number;
  count: number;
  disabledMask: number;
  open: boolean;
  verified: boolean;
  kind: MenuKind;
}

export interface PortraitState {
  id: number;
  x: number;
  y: number;
  slot: 'left' | 'right';
  charName?: string;
}

export interface DialogueState {
  open: boolean;
  lines: string[];
  rawLines: string[];
  waiting: boolean;
  source: 'story' | 'facility' | 'none';
}

export interface HudSnapshot {
  initialized: boolean;
  year: number;
  month: number;
  day: number;
  timeSlot: number;
  timeText: string;
  mood: number;
  money: number;
  heroIndex: number;
  heroName: string;
  fame: number;
  fameAdv: number;
  famePir: number;
  fameTrd: number;
  portIndex: number; // 0xFF = at sea
  portName: string;
  areaId: number;
  areaName: string;
  cultureRegion: number;
}

export interface TownDoor {
  doorId: number;
  x: number;
  y: number;
  name: string;
  isOpen: boolean;
  isSecretHour?: boolean;
}

export interface TownNpc {
  id: number;
  x: number;
  y: number;
  dir: number;
}

export interface TownSnapshot {
  playerX: number;
  playerY: number;
  scrollX: number;
  scrollY: number;
  doors: TownDoor[];
  npcs: TownNpc[];
  nearDoor: TownDoor | null;
  walkThresholds: [number, number, number];
}

export interface PortEconomySnapshot {
  commercialValue: number;
  commercialInvest: number;
  industrialValue: number;
  industrialInvest: number;
  avgPricePct: number;
  areaId: number;
  ownerNation: number;
  ownerName: string;
  shares: number[];
}

export interface FleetShipSnapshot {
  slot: number;
  name: string;
  shipType: number;
  captainId: number;
  captainName: string;
  durability: number;
  crew: number;
  water: number;
  food: number;
  lumber: number;
  shot: number;
  guns: number;
  cargoCap: number;
  cargoUsed: number;
  goods: Array<{ goodsId: number; qty: number }>;
}

export interface PartyMemberSnapshot {
  charId: number;
  name: string;
  isHero: boolean;
  age: number;
  navLv: number;
  batLv: number;
  stats7: number[];
  skillsMask: number;
  nationality: number;
}

export interface SeaNpcFleet {
  idx: number;
  x: number; // 2160x1080 world units
  y: number;
  heading: number;
  type: number;
  shipType: number;
  isHostile: boolean;
}

export interface SeaNearbyPort {
  id: number;
  x: number; // 2160x1080 world units
  y: number;
  name: string;
  cultureRegion: number;
  isDiscovered: boolean;
}

export interface SeaSnapshot {
  playerX: number;
  playerY: number;
  heading: number;
  flagshipType: number;
  autoSail: boolean;
  destPicked: boolean;
  isStopped: boolean;
  destX: number;
  destY: number;
  windDir: number;    // live DG[0xCB1] bits 3..5: direction wind blows TOWARD (0=N,1=NE,.., same index as heading/dirVec)
  windSpd: number;    // live DG[0xCB1] bits 0..2: wind strength 0..7
  curDir: number;     // live DG[0xCB2] bits 3..5: current flow direction 0..7
  curSpd: number;     // live DG[0xCB2] bits 0..2: current speed 0..7
  realSpeed: number;  // live u8(DG[0xBDAC]) true displacement speed used by 2E09:3698 integrator
  scrollX: number;
  scrollY: number;
  npcFleets: SeaNpcFleet[];
  nearbyPorts: SeaNearbyPort[];
  totalCrew: number;
  totalWater: number;
  totalFood: number;
  totalLumber: number;
  totalShot: number;
  supplyDaysEst: number;
  speedKnots: number;
  canDockNow: boolean;
  daysAtSea: number;
  latText: string;
  lonText: string;
  shipCount: number;
}

export interface BattleShip {
  ptr: number;
  fleetIdx: number;
  isEnemy: boolean;
  isFlagship: boolean;
  shipType: number;
  col: number;
  row: number;
  pos: number;
  face: number;
  flags: number;
  isOut: boolean;
  crew: number;
  durability: number; // dataPtr+2 current durability % (0000:srBuf+2)
  ammo: number;       // ship struct +0xE u16 cannonballs
  range: number;      // ship struct +0x15 u8 cannon range byte
}

export interface BattleFleet {
  fleetIdx: number;
  isEnemy: boolean;
  ships: BattleShip[];
  totalCrew: number;
  aliveCount: number;
}

export interface BattleCellFlag {
  col: number;
  row: number;
  flag: number;
}

export interface BattleSnapshot {
  fleets: BattleFleet[];
  activeSide: number;
  activeShipPtr: number;
  windowCol: number;
  windowRow: number;
  cursorIdx: number;
  cursorCol: number;
  cursorRow: number;
  steps: number;
  path: Array<{ col: number; row: number }>;
  cellFlags: BattleCellFlag[];
  hexDirs: Array<[number, number, number]>;
  outcome: number;
  selectingGrid: boolean;
  promptText: string;
}

export interface DuelSnapshot {
  playerName: string;
  enemyName: string;
  playerCharId: number;
  enemyCharId: number;
  playerWeapon: string;
  playerArmor: string;
  enemyWeapon: string;
  enemyArmor: string;
  playerWeaponIcon: string | null;
  playerArmorIcon: string | null;
  enemyWeaponIcon: string | null;
  enemyArmorIcon: string | null;
  playerHp: number;       // 0..200 (original HUD tug-of-war value for player's side)
  enemyHp: number;        // 0..200 (200 - playerHp)
  lastDmgPlayer: number;
  lastDmgEnemy: number;
  isPlayerAttacking: boolean;
  playerMove: number;
  enemyMove: number;
  playerLunge: number;
  enemyLunge: number;
  playerHit: boolean;
  enemyHit: boolean;
  finished: boolean;
  logLines: string[];
}

export type FallbackKind = 'none' | 'transition' | 'interactive_dos';

export interface SaveSlotEntry {
  index: number;
  empty: boolean;
  dateText: string;
  portIndex: number;
  portName: string;
  heroIndex: number;
  heroName: string;
  money: number;
}

export interface SaveLoadSnapshot {
  mode: 'load' | 'save';
  stage: 'list' | 'confirm' | 'empty_notice';
  ready: boolean;
  cursor: number;      // selected slot index (frozen to last list cursor during confirm)
  slots: SaveSlotEntry[];
}

export interface HeroProfileCard {
  index: number;
  name: string;
  age: number;
  nationality: string;
  stats7: number[];
  bio: string;
}

export interface NewGameSnapshot {
  stage: 'pick_hero' | 'confirm_hero' | 'name_entry' | 'confirm_final';
  ready: boolean;
  cursor: number;
  selectedHero: number;
  heroes: HeroProfileCard[];
  allowDosNameGrid: boolean;
}

export interface SessionEndSnapshot {
  kind: 'victory' | 'gameover' | 'quit';
  heroIndex: number;
  heroName: string;
  localE: number;
  rank: number;
  seq: number;
  slideIndex: number;
  backdropKey: string;
}

export interface ListPickerRow {
  absIndex: number;
  text: string;
  iconUrl: string | null;
}
export interface ListPickerSnapshot {
  total: number;
  pageStart: number;
  visCount: number;
  cursor: number;      // page-local cursor (DG[0xA160] within current page)
  selectedAbs: number; // pageStart + cursor
  title: string;
  rows: ListPickerRow[];
  keeperBlock: number | null;
}
export interface NumPadSnapshot {
  max: number;
  min?: number;
  echo: string;
  promptLines: string[];
  keeperBlock: number | null;
  contextLabel?: string | null;
  contextUnitPrice?: number | null;
  haggleCounterOffer?: number | null;
}
export interface GridPickerCell {
  index: number;
  text: string;
  iconUrl: string | null;
  disabled?: boolean;
  slotIdx?: number;
  goodsId?: number;
  price?: number;
  qty?: number;
  cargoSlot?: number;
}
export interface GridPickerSnapshot {
  count: number;
  cols: number;
  cursor: number;
  title: string;
  cells: GridPickerCell[];
  keeperBlock: number | null;
  escAllowed?: boolean;
  escLabel?: string;
  subtitle?: string;
}
export interface NameGridSnapshot {
  mode: 'cancelable' | 'force';
  title: string;
  subtitle: string;
  maxChars: number;
  name: string;
  charCount: number;
  caretPos: number;
  cursor: number;
  cells: string[];       // 60 slots for cursor c=30..89; '' = empty slot (sync DGROUP 0xB5DA + valid count 0xBB56+1)
  categories: string[];  // 20 stroke categories for cursor c=10..29 (MENU.DAT record 32)
  keeperBlock: number | null;
}
export interface RatioPanelRow { label: string; detail: string; pct: number | null; minusC: number; plusC: number; }
export interface RatioPanelSnapshot {
  kind: 'food' | 'sailor';
  title: string;
  rows: RatioPanelRow[];
  count: number;
  cursor: number;
  keeperBlock: number | null;
}
export interface EnvSettingsSnapshot {
  effectOn: boolean;
  bgmOn: boolean;
  mouseVal: number;
  seaMoveVal: number;
  seaSpeedVal: number;
  cursor: number;
  keeperBlock: number | null;
}

export interface PersonStatItem { name: string; value: number; iconUrl: string | null; }
export interface PersonSkillItem { name: string; iconUrl: string | null; }
export interface PersonDetailCard {
  charId: number;
  name: string;
  portraitUrl: string;
  job: string;
  nation: string;
  age: number;
  rankText: string | null;
  wage: number | null;
  shipName: string | null;
  navLv: number;
  navExp: number;
  batLv: number;
  batExp: number;
  stats7: PersonStatItem[];
  skills: PersonSkillItem[];
}
export interface ShipStatPair { label: string; cur: number; max: number; }
export interface ShipDetailCard {
  slot: number;
  name: string;
  shipType: number;
  shipCardUrl: string;
  classLine: string;
  captainLine: string;
  armLine: string;
  stats7: ShipStatPair[];
  cargoLine: string;
  crewText: string;
}
export interface InfoViewerSnapshot {
  kind: 'person' | 'ship';
  title: string;
  subtitle: string;
  list: ListPickerSnapshot;
  person: PersonDetailCard | null;
  ship: ShipDetailCard | null;
}
export interface VoyageLogSnapshot {
  title: string;
  entries: string[];
  hasPrev: boolean;
  hasNext: boolean;
  prevIndex: number | null;
  nextIndex: number | null;
  cursorIndex: number;
}
export interface SeaChartPortItem { id: number; name: string; x: number; y: number; }
export interface SeaChartSnapshot {
  title: string;
  cols: number;
  rows: number;
  cursorCol: number;
  cursorRow: number;
  mode: 'cursor' | 'view';
  playerX: number;
  playerY: number;
  playerHeading: number;
  ports: SeaChartPortItem[];
}
export interface PortMapDoorItem { doorId: number; name: string; x: number; y: number; isOpen: boolean; }
export interface PortMapSnapshot {
  title: string;
  portIndex: number;
  playerX: number;
  playerY: number;
  doors: PortMapDoorItem[];
}

export interface LandSelectSnapshot {
  count: number;
  cursor: number;
  points: Array<{ x: number; y: number }>;
}

export interface SupplyShipRow {
  row: number; slot: number; name: string;
  water: number; food: number; lumber: number; ammo: number;
  used: number; cap: number; freeCap: number;
}
export interface SupplyPanelSnapshot {
  mode: number; mc: number; cursor: number; money: number; rows: SupplyShipRow[];
}

export interface MarketTradeUiSnapshot {
  inBuyScope: boolean;
  buyGridActive: boolean;
  buyGoods: Array<{ index: number; slotIdx: number; goodsId: number }>;
  quoteLive: boolean;
  quoteGoodsId: number | null;
  quoteUnitPrice: number | null;
  merchantFlavorText: string | null;
  merchantFlavorMood: 'cheap' | 'fair' | 'high' | null;
  taxFree: boolean | null;
  taxBoxLive: boolean;
  flavorBoxLive: boolean;
  buyShipListLive: boolean;
  buyQtyLive: boolean;
  inHaggle: boolean;
  haggleNumpadLive: boolean;
  haggleCounterOffer: number | null;
  haggleCounterBoxLive: boolean;
  inSellScope: boolean;
  sellShipListLive: boolean;
  sellGoodsGridLive: boolean;
  sellQtyLive: boolean;
  sellCargoSlot: number | null;
  priceListLive: boolean;
}

export interface TradeIntelRow {
  goodsId: number;
  name: string;
  iconUrl: string | null;
  cat: number;
  catName: string;
  catLevel: number;
  isSpecialty: boolean;
  heldQty: number;
  buyPrice: number | null;
  sellPrice: number | null;
  buyDate: string | null;
  sellDate: string | null;
  avgCost: number | null;
  bestObsSellPrice: number | null;
  bestObsSellPortId: number | null;
  bestObsSellPortName: string | null;
  bestObsSellDate: string | null;
}

export interface TradeIntelSnapshot {
  portId: number;
  portName: string;
  dateText: string;
  catLevels: number[];
  catNames: string[];
  specialtyGoodsId: number | null;
  specialtyName: string | null;
  rows: TradeIntelRow[];
  syncStamp: string | null;
  ledgerHeroName: string;
}

export interface ModelSnapshot {
  scene: string;
  scope: string;
  frames: string[];
  backdropKey: string;
  townBackdropKey: string;
  hud: HudSnapshot;
  town: TownSnapshot | null;
  sea: SeaSnapshot | null;
  battle: BattleSnapshot | null;
  duel: DuelSnapshot | null;
  economy: PortEconomySnapshot | null;
  fleet: FleetShipSnapshot[];
  party: PartyMemberSnapshot[];
  saveLoad: SaveLoadSnapshot | null;
  newGame: NewGameSnapshot | null;
  menu: ActiveMenu;
  menuHandlerOnStack: boolean;
  yesNoPrompt: boolean;
  dialogue: DialogueState;
  portraits: { left: PortraitState | null; right: PortraitState | null };
  activeSpeakerSlot: 'left' | 'right' | null;
  graphicId: number | null;
  inlineCgKey: string | null;   // C2 illustration key (use sceneColorUrl(key) for <img>), only while boxWaiting covered
  discoveryIndex: number | null; // D1 discovery index 0..99 while discovery text box (stack 2E09:680C) is waiting
  sessionEnd: SessionEndSnapshot | null; // E1 ending/quit oil theater latch (ENDIPC mailbox or clean MAIN.EXE exit)
  listPicker: ListPickerSnapshot | null; // oil list_menu selector (cursor DG[0xA160] page-local, pageStart u16(0x10B0+10*slot))
  numPad: NumPadSnapshot | null;         // oil numeric keypad 592A/5597 overlay (inactive while quickSupply macro runs)
  gridPicker: GridPickerSnapshot | null; // oil character_select grid (non-supply, non-battle, non-name-grid)
  nameGrid: NameGridSnapshot | null;     // oil name_grid_init 2E09:26A5 cover (non-newGame, non-captureNaming)
  envSettings: EnvSettingsSnapshot | null; // oil 環境設定 cover (system_menu 1FD9:173F character_select 0x17B3)
  ratioPanel: RatioPanelSnapshot | null; // oil slider panels for 糧食分配 (1FD9:0B1F) / 水手比例 L2 (0FEA:F3BA)
  supply: SupplyPanelSnapshot | null;   // oil harbor 補給 grid cover (1FD9:80A1, real cell keys + real 592A keys)
  gambleOil: { money: number } | null;  // full tavern gambling oil context (hall 1FD9:7701..0x7802, games 2E09:085D.. / 2E09:1BD0..)
  infoScreensOil: boolean;             // 隨身物 info_screens (1FD9:9CBC..0x9D3D) oil context scope
  infoMenuOil: boolean;                // F1 info_menu (1FD9:0E33..0x0FDC) full oil context scope
  landSelect: LandSelectSnapshot | null; // sea 登陸 landing-point selector (0FEA:37D1 loop, keys '4'/'6'/Enter/ESC)
  departOil: { money: number } | null; // harbor 出航确认全上下文 (1FD9:7CD3..0x7CF3) oil scope
  reportLines: string[];                 // full column-preserving lines for land info/report text pages (e.g. 主公情報)
  marketTrade?: MarketTradeUiSnapshot | null;
  tradeIntel?: TradeIntelSnapshot | null;
  infoViewer: InfoViewerSnapshot | null;   // F1 人物情報 / 艦船情報: side-by-side detail card + persistent selector list (D81F / D7E8 loops)
  voyageLog: VoyageLogSnapshot | null;     // F1 航海日誌 (0FEA:E47E) oil journal page with real-key prev/next buttons
  seaChart: SeaChartSnapshot | null;       // F1 航海圖 (0FEA:DC2E) oil world chart driving the real 5F74 / 3359 loops
  portMap: PortMapSnapshot | null;         // F1 海港地圖 (0FEA:E10F) oil town map driving 3359 close
  musicId: number | null;
  waitState: {
    atMenu: boolean;
    boxWaiting: boolean;
    listWaiting: boolean;
    townFree: boolean;
    anyKnownWait: boolean;
  };
  covered: boolean;
  fallbackKind: FallbackKind;
  fallbackReason: string;
  lost: number;
  armed: boolean;
  lastUpdatedAt: number;
}

const HERO_BIOS = [
  '葡萄牙公爵之子，性格熱血正直。為了尋找失落的祭司約翰之國與證明自我，毅然駕船駛向未知大洋。',
  '前西班牙海軍軍官，因家門遭海盜所害而辭去軍職，化身為復仇的紅髮女海盜，縱橫地中海與新大陸。',
  '英格蘭出身的私掠船長與海軍騎士，在狂風巨浪與砲火間為國家而戰，書寫海上傳奇。',
  '荷蘭出身的製圖師與學者，以繪製完整世界海圖與探索古代遺跡為畢生使命。',
  '熱愛自由與冒險的義大利航海家，憑藉過人的勇氣與機智，在七海之中追尋財富、名聲與真相。',
  '奧斯曼帝國的遠航商人，精通交易與投資之道。立志打造橫跨東西方海域的偉大商業帝國。',
];

const DOOR_TO_FACILITY: Record<number, string> = {
  0: 'market', 1: 'tavern', 2: 'shipyard', 3: 'harbor', 4: 'inn', 5: 'palace',
  6: 'guild', 7: 'npc_house', 8: 'bank', 9: 'shop', 10: 'church', 11: 'fortune_teller',
};

export const COVERED_FACILITIES = new Set([
  'harbor', 'market', 'tavern', 'shipyard', 'guild', 'inn',
  'palace', 'bank', 'shop', 'church', 'fortune_teller', 'npc_house',
]);

const GOODS_MATCH_ORDER = GOODS_ICON_NAMES.map((name, id) => ({ name, id })).sort((a, b) => b.name.length - a.name.length);
const SKILL_MATCH_ORDER = SKILL_ATTR_NAMES.map((name, idx) => ({ name, idx })).sort((a, b) => b.name.length - a.name.length);
const DISC_MATCH_ORDER = DISCOVERY_ITEMS.map((d, idx) => ({ name: d[0], idx }))
  .filter((x) => x.name.length >= 2)
  .sort((a, b) => b.name.length - a.name.length);

const FACILITY_TITLES: Record<string, string> = {
  harbor: '港灣碼頭',
  market: '市集交易所',
  tavern: '海員酒館',
  shipyard: '造船廠',
  guild: '航海事務所',
  inn: '旅店',
  palace: '皇宮',
  bank: '銀行',
  shop: '商店',
  church: '教會',
  fortune_teller: '占卜師',
  npc_house: '民宅',
  command_menu: '航海指令',
  fleet_menu: '艦隊指令',
  info_menu: '情報總覽',
  system_menu: '系統功能',
  info: '隨身物',
  story: '劇情事件',
  battle: '海上決戰',
  duel: '甲板單挑',
  encounter: '海上遭遇',
  sea: '航海',
  title: '主選單',
};

export function facilityLabel(scene: string): string {
  return FACILITY_TITLES[scene] ?? scene;
}

export const CULTURE_NAMES = [
  '歐洲', '中東', '東非', '印度', '東南亞', '東亞', '新大陸',
];

export const AREA_NAMES = [
  '伊比利', '北歐', '地中海', '北非', '伊斯蘭', '西非',
  '亞美利加', '亞美利加', '東非', '中東', '印度', '東南亞', '東亞',
];

export function cultureFromArea(areaId: number): number {
  switch (areaId) {
    case 0: case 1: case 2: return 0;
    case 3: case 4: case 9: return 1;
    case 5: case 8: return 2;
    case 10: return 3;
    case 11: return 4;
    case 12: return 5;
    case 6: case 7: return 6;
    default: return 0;
  }
}

const CULTURE_ACCENT = [
  '#3a6fa8', '#b88936', '#9c5b3e', '#9e4b6c', '#3f8772', '#a43b3b', '#4f7f52',
];

export const STAT_LABELS = ['統率', '航海', '知識', '直覺', '勇氣', '劍術', '魅力'];
/** Five character skills in cr[0x30] bits 0x10,0x08,0x04,0x02,0x01: matches buildPersonCard and SKILL_ATTR_NAMES. */
export const SKILL_LABELS = ['測量', '地圖製作', '砲術', '會計', '交涉'];
export const SKILL_TITLES = [
  '測量：影響海上委任航行與探索情報',
  '地圖製作：影響航海圖與地圖繪製相關判定',
  '砲術：影響海戰砲擊表現',
  '會計：影響市集議價與行情建議（0x4932 / D062）',
  '交涉：影響交涉與議價相關分支',
];
export const NATIONALITIES = ['葡萄牙', '西班牙', '奧斯曼', '英國', '義大利', '荷蘭', '其他'];

/** Static display label for a door's business hours (pure UI text, mirrors isDoorOpenAtSlot hours table). */
export function doorHoursText(doorId: number): string {
  if (doorId === 3 || doorId === 4 || doorId === 7) return '全天 24h';
  if (doorId === 1) return '08–24 / 00–04時';
  if (doorId === 9) return '08–20時（02–03密商）';
  if (doorId === 10) return '04–24時';
  if (doorId === 11) return '16–24時';
  return '04–20時';
}

/**
 * Pure UI business-hour indicator matching MAIN.EXE town_after_step jump table 0FEA:B85C
 * (verified instruction-by-instruction from 0FEA:B874..0xB8BC).
 *   doors 3 (港), 4 (旅店), 7 (非玩家): open all 24 hours (target 0xB8C0).
 *   door  1 (酒店): 00:00-03:59 and 08:00-23:59 (closed 04:00-07:59).
 *   door  9 (商店): 08:00-19:59 plus secret 02:00-02:59.
 *   door 10 (教會): 04:00-23:59.
 *   door 11 (占卜師): 16:00-23:59.
 *   doors 0,2,5,6,8 (市集/造船廠/皇宮/事務所/銀行): 04:00-19:59.
 */
export function isDoorOpenAtSlot(doorId: number, timeSlot: number): { isOpen: boolean; isSecretHour: boolean } {
  const s = ((timeSlot % 72) + 72) % 72;
  const h = Math.floor(s / 3);
  if (doorId === 3 || doorId === 4 || doorId === 7) return { isOpen: true, isSecretHour: false };
  if (doorId === 1) return { isOpen: h < 4 || h >= 8, isSecretHour: false };
  if (doorId === 9) {
    const secret = h === 2;
    return { isOpen: (h >= 8 && h < 20) || secret, isSecretHour: secret };
  }
  if (doorId === 10) return { isOpen: h >= 4, isSecretHour: false };
  if (doorId === 11) return { isOpen: h >= 16, isSecretHour: false };
  return { isOpen: h >= 4 && h < 20, isSecretHour: false };
}

export function cultureAccentColor(region: number): string {
  return CULTURE_ACCENT[region] ?? CULTURE_ACCENT[0];
}

export function compactMenuLabel(s: string): string {
  return s.replace(/[\s\u3000]+/g, '');
}

function u16(b: Uint8Array, o: number): number {
  return (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8);
}

function u32(b: Uint8Array, o: number): number {
  return (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0;
}

function s16(b: Uint8Array, o: number): number {
  const v = u16(b, o);
  return v >= 0x8000 ? v - 0x10000 : v;
}

const HOSTILE_FLEET_TYPES = new Set([4, 5, 6, 7, 8, 9, 10]);

export function timeFromSlot(slot: number): { text: string; mood: number } {
  const s = ((slot % 72) + 72) % 72;
  const hour24 = Math.floor(s / 3);
  const minute = (s % 3) * 20;
  const text = `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  let mood = 0.0;
  if (s >= 51 && s <= 59) mood = ((s - 50) / 10) * 0.52;
  else if (s >= 60 || s <= 14) mood = 0.85;
  else if (s >= 15 && s <= 20) mood = ((21 - s) / 6) * 0.45;
  return { text, mood };
}

interface PrintRecord {
  x: number;
  y: number;
  text: string;
  at: number;
  caller: string;
}

export class GameModel {
  private obs: Observer | null = null;
  private snapCache: ModelSnapshot | null = null;
  private snapCacheAt = 0;
  private slowCacheAt = 0;
  private slowEconomy: PortEconomySnapshot | null = null;
  private slowFleet: FleetShipSnapshot[] | null = null;
  private slowParty: PartyMemberSnapshot[] | null = null;
  private menuItemsMismatchTicks = 0;
  private scene = '';
  private scope = '';
  private frames: string[] = [];
  private lastFacility = 'harbor';

  private menu: ActiveMenu = {
    recordId: null, items: [], cursor: 0, count: 0, disabledMask: 0, open: false, verified: false, kind: 'none',
  };
  private menuLoadItems: string[] = [];
  private menuLoadRecordId: number | null = null;
  private lastMenuLoadAt = 0;
  private lastMenuOpenAt = 0;
  private lastMenuResultAt = 0;
  private menuGoneFrames = 0;
  private recentPrints: PrintRecord[] = [];
  private recentGlyphs: Array<{ x: number; y: number; chr: string; at: number }> = [];
  private boxClearAt = 0;
  private wasBoxWaiting = false;
  private lastBoxEndAt = 0;
  private saveLoadConfirmSince = 0;

  private dialogue: DialogueState = {
    open: false, lines: [], rawLines: [], waiting: false, source: 'none',
  };
  private storyLines: string[] = [];
  private pendingStoryReplace = false;
  private lastStoryLineAt = 0;
  private glyphBuffer = new Map<string, string>();
  private glyphDirty = false;
  private lastGlyphAt = 0;

  private portraits: { left: PortraitState | null; right: PortraitState | null } = {
    left: null, right: null,
  };
  private portraitSideTime = { left: -1e9, right: -1e9 };
  private activeSpeakerSlot: 'left' | 'right' | null = null;
  private graphicId: number | null = null;
  private storyCgKey: string | null = null;   // C1 story backdrop key active only inside scene === 'story'
  private storyCgAt = 0;
  private inlineCgKey: string | null = null;  // C2 dialogue illustration card key
  private inlineCgAt = 0;
  private musicId: number | null = null;
  private inSubWindow = false;
  private popupDepth = 0;
  private lastUpdatedAt = 0;
  private backdropProbe: ((key: string) => boolean) | null = null;

  private prevDuelPlayerHp = -1;
  private prevDuelEnemyHp = -1;
  private lastDmgPlayer = 0;
  private lastDmgEnemy = 0;

  private kernelCi: { fsReadFile(path: string): Promise<Uint8Array> } | null = null;
  private saveSlotsCache: SaveSlotEntry[] = Array.from({ length: 10 }, (_, index) => ({
    index, empty: true, dateText: '', portIndex: 0xff, portName: '', heroIndex: 0, heroName: '', money: 0,
  }));
  private lastSaveLoadMode: 'load' | 'save' | null = null;
  private saveSlotsRefreshing = false;
  private lastSaveSlotsFetchAt = 0;
  private lastSaveListCursor = 0;

  private reachedTitleOnce = false;
  private sessionEndLatched: SessionEndSnapshot | null = null;
  private endingSlideIdx = 0;
  private endSeqBaseline = -1;
  private endPollCache: { at: number; mb: ReturnType<Observer['endIpcMailbox']>; segs: ReturnType<Observer['cpuSegments']> } | null = null;
  private offDosIdleSince = 0;
  private inNewGamePrev = false;
  private seenNameGridInNewGame = false;
  private useDosNameGrid = false;
  private pickedHero = 0;

  // Sticky DOS fallback inside complex subflows so screens never ping-pong on every click
  private facilitySubscreen = false;
  private encounterDosFlow = false;

  // Sub-screen oil UI helpers (all read-only: screen glyph cache + DGROUP cursor/count reads)
  private numpadOverlayProbe: (() => boolean) | null = null;
  private screenGrid = new Map<string, { x: number; y: number; ch: string; at: number; src: 'text' | 'glyph' }>();
  private charSelectTexts: Array<{ x: number; y: number; text: string; at: number; caller: string }> = [];
  private lastLeftPortrait: { pid: number; at: number } | null = null;
  private viewerSessionKind: 'person' | 'ship' | '' = '';
  private viewerSessionStartAt = -1e9;
  private viewerConfirmedCharId: number | null = null;
  private viewerConfirmedShipRow: number | null = null;
  private viewerOptimistic: { kind: 'person' | 'ship'; row: number; at: number } | null = null;
  private lastInfoViewerSnap: InfoViewerSnapshot | null = null;
  private lastInfoViewerAt = -1e9;
  private listPageCutoffAt = 0;
  private lastGoodListSnap: ListPickerSnapshot | null = null;
  private lastListPageStartVal = -1;
  private voyageLogPrevIn = false;
  private voyageLogEnteredAt = -1e9;
  private voyageLogRedrawAt = -1e9;
  private portMapNamesCache: Array<{ id: number; name: string; x: number; y: number }> | null = null;
  private portMapNamesCacheAt = -1e9;
  private listWaitingPrev = false;
  private listEnteredAt = 0;
  private gridSelStable = false;
  private gridSelOffSince = -1;
  private boxWaitingPrev = false;
  private boxEnteredAt = -10000;
  private numpadPrev = false;
  private lastNumPadLiveAt = -10000;
  private numpadEnteredAt = 0;
  private lastKeeperBlock = 0;
  private lastKeeperAt = 0;
  private lastShipPreviewType = -1;
  private lastShipPreviewAt = 0;
  private lastGambleBgAt = -1;
  private iconLookupCacheAt = 0;
  private itemNameIconPairs: Array<{ name: string; url: string }> = [];
  private shipNameTypePairs: Array<{ name: string; type: number }> = [];

  attach(obs: Observer): void {
    this.obs = obs;
  }

  /** True once an ending or quit theater has latched (used by InputGate to block DOS-bound keys). */
  isSessionEndActive(): boolean {
    return this.sessionEndLatched !== null;
  }

  /** Advance/rewind the E1 ending theater slide (pure display navigation; never touches DOS). */
  endingStepSlide(delta: number): void {
    const n = END_THEATER_SLIDES.length;
    this.endingSlideIdx = ((this.endingSlideIdx + Math.trunc(delta)) % n + n) % n;
    if (this.sessionEndLatched) {
      this.sessionEndLatched = {
        ...this.sessionEndLatched,
        slideIndex: this.endingSlideIdx,
        backdropKey: END_THEATER_SLIDES[this.endingSlideIdx],
      };
      this.snapCacheAt = 0;
    }
  }

  /**
   * Observe session termination strictly read-only (zero guest writes):
   *  - Story / victory ending (MAIN.EXE game_over AX=0x00..0x0F) writes KOEI's official int 0x65 mailbox
   *    4 times (21B name string, slot0/slot1, encoded local_e) immediately before exit(1). ENDIPC.COM
   *    provides the exact KOUKAI2.COM mailbox at IVT[0x65] and exports it via Observer.endIpcMailbox().
   *    decoded = slot2 ^ 0x1565 -> local_e = decoded >> 7 (>= 0x100 means victory with heroIndex = local_e & 0xFF),
   *    rank/nibble = decoded & 0xF. Latched as soon as the mailbox write happens so DOS pixel fade never shows.
   *  - Title menu '結束遊戲' -> game_over(0x80) -> exit(0): no mailbox writes, process exits to DOS prompt
   *    (CPU sits in BIOS int16 idle CS=0xF000 on DOS stack SS != DGROUP for >= 2s continuously). Latched as 'quit'.
   *  - Town system_menu '結束遊戲' (quit_to_title sets DG[0x3EA]=0x88) only returns to title inside the game
   *    and keeps SS on the game stack: never latches sessionEnd (correctly left to normal title flow).
   */
  private readSessionEnd(now: number, hud: HudSnapshot): SessionEndSnapshot | null {
    if (this.sessionEndLatched) return { ...this.sessionEndLatched };
    if (!this.obs?.armed || !this.reachedTitleOnce) return null;
    if (typeof this.obs.endIpcMailbox !== 'function' || typeof this.obs.cpuSegments !== 'function') return null;

    if (!this.endPollCache || now - this.endPollCache.at >= 90) {
      this.endPollCache = {
        at: now,
        mb: this.obs.endIpcMailbox(),
        segs: this.obs.cpuSegments(),
      };
    }
    const { mb, segs } = this.endPollCache;

    if (mb) {
      if (this.endSeqBaseline < 0) this.endSeqBaseline = mb.seq;
      if (mb.seq - this.endSeqBaseline >= 4) {
        const dec = (mb.slots[2] ^ 0x1565) & 0xffff;
        const localE = dec >> 7;
        const rank = dec & 0xf;
        const victory = localE >= 0x100;
        const heroIndex = victory ? (localE & 0xff) : hud.heroIndex;
        this.endingSlideIdx = 0;
        this.sessionEndLatched = {
          kind: victory ? 'victory' : 'gameover',
          heroIndex,
          heroName: mb.str || hud.heroName,
          localE, rank, seq: mb.seq,
          slideIndex: 0,
          backdropKey: END_THEATER_SLIDES[0],
        };
        return { ...this.sessionEndLatched };
      }
    }

    const dosIdlePrompt = segs.cs === 0xf000 && segs.ss !== segs.gameSs;
    if (dosIdlePrompt) {
      if (this.offDosIdleSince === 0) {
        this.offDosIdleSince = now;
      } else if (now - this.offDosIdleSince >= 2000) {
        this.endingSlideIdx = 0;
        this.sessionEndLatched = {
          kind: 'quit',
          heroIndex: hud.heroIndex,
          heroName: hud.heroName || '',
          localE: 0x80,
          rank: 0,
          seq: mb?.seq ?? 0,
          slideIndex: 0,
          backdropKey: END_THEATER_SLIDES[0],
        };
        return { ...this.sessionEndLatched };
      }
    } else {
      this.offDosIdleSince = 0;
    }
    return null;
  }

  attachKernel(ci: { fsReadFile(path: string): Promise<Uint8Array> }): void {
    this.kernelCi = ci;
    void this.refreshSaveSlots();
  }

  setUseDosNameGrid(allow: boolean): void {
    this.useDosNameGrid = allow;
  }

  async refreshSaveSlots(): Promise<void> {
    if (!this.kernelCi || this.saveSlotsRefreshing) return;
    this.saveSlotsRefreshing = true;
    this.lastSaveSlotsFetchAt = performance.now();
    try {
      const buf = await this.kernelCi.fsReadFile('GAME/KOUKAI2.DAT');
      const raw = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
      const parsed: SaveSlotEntry[] = [];
      for (let s = 0; s < 10; s++) {
        const hOff = 1 + s * 15;
        if (hOff + 15 > raw.length || raw[hOff] === 0) {
          parsed.push({
            index: s, empty: true, dateText: '', portIndex: 0xff, portName: '', heroIndex: 0, heroName: '', money: 0,
          });
          continue;
        }
        const portHdr = raw[hOff + 12];
        let heroIndex = 0;
        let money = 0;
        let portIndex = portHdr;
        let dateText = '';
        let heroName = '';
        const base = 0x97 + s * 0x8074;
        if (base + 0x1500 <= raw.length) {
          heroIndex = raw[base + (0x12b5 - 0xca4)] ?? 0;
          money = u32(raw, base + (0x12ae - 0xca4));
          portIndex = raw[base + (0xcae - 0xca4)] ?? portHdr;
          const yr = 1501 + (raw[base + (0xcaa - 0xca4)] ?? 0);
          const mo = 1 + (raw[base + (0xcab - 0xca4)] ?? 0);
          const dy = 1 + (raw[base + (0xcac - 0xca4)] ?? 0);
          dateText = `${yr}/${mo}/${dy}`;
          const cOff = base + (0x12b6 - 0xca4) + heroIndex * 50;
          if (this.obs && cOff + 26 <= raw.length) {
            const first = this.obs.decodeKoeiTw(raw.subarray(cOff, cOff + 13)).trim();
            const last = this.obs.decodeKoeiTw(raw.subarray(cOff + 13, cOff + 26)).trim();
            heroName = last ? `${first}・${last}` : first;
          }
        }
        let portName = '';
        if (portIndex === 0xff) {
          portName = '海上';
        } else if (this.obs && this.obs.armed && portIndex < 130) {
          const pn = this.obs.readDgroup(0x5f54 + portIndex * 22 + 4, 15);
          portName = this.obs.decodeKoeiTw(pn);
        }
        parsed.push({
          index: s,
          empty: false,
          dateText,
          portIndex,
          portName: portName || (portIndex < 130 ? `港#${portIndex}` : '海上'),
          heroIndex,
          heroName: heroName || `提督#${heroIndex + 1}`,
          money,
        });
      }
      this.saveSlotsCache = parsed;
    } catch {
      // file not written yet or busy
    } finally {
      this.saveSlotsRefreshing = false;
    }
  }

  setBackdropProbe(probe: (key: string) => boolean): void {
    this.backdropProbe = probe;
  }

  ingest(events: KernelEvent[]): void {
    for (const e of events) this.handleEvent(e);
  }

  /** Extract the contiguous menu_draw_items print_str batch (caller 0FEA:3A6E) right before menu_open. */
  private captureDrawnMenuBatch(now: number): string[] {
    return this.captureDrawnMenuBatchGap(now, now + 5, 220, 3500);
  }

  private captureDrawnMenuBatchRelaxed(now: number): string[] {
    // Late rescue only adopts prints belonging to THIS menu_open window (never later cursor reprints).
    return this.captureDrawnMenuBatchGap(now, this.lastMenuOpenAt + 80, 360, 4500);
  }

  private captureDrawnMenuBatchGap(refNow: number, maxAllowedAt: number, maxGapMs: number, maxAgeMs: number): string[] {
    const batch: PrintRecord[] = [];
    // Hard lower bound: parent menu item labels are printed BEFORE parent menu_result, whereas child menu
    // labels are drawn AFTER parent menu_result. Excluding anything older than lastMenuResultAt prevents
    // stale parent 4-item subsets from matching a child menu with count == 4.
    const minAt = Math.max(refNow - maxAgeMs, this.lastMenuResultAt - 20);
    for (let i = this.recentPrints.length - 1; i >= 0; i--) {
      const p = this.recentPrints[i];
      if (p.at < minAt) break;
      if (p.at > maxAllowedAt) continue;
      if (p.caller === '0FEA:3A6E') {
        if (batch.length > 0 && batch[batch.length - 1].at - p.at > maxGapMs) break;
        batch.push(p);
      }
    }
    batch.reverse();
    return batch.map((p) => p.text).filter((t) => compactMenuLabel(t).length > 0);
  }

  private handleEvent(e: KernelEvent): void {
    const now = performance.now();
    this.lastUpdatedAt = now;

    if (e.kind === 'text') {
      this.recentPrints.push({ x: e.x ?? 0, y: e.y ?? 0, text: e.text ?? '', at: now, caller: e.caller ?? '' });
      if (this.recentPrints.length > 200) this.recentPrints.splice(0, this.recentPrints.length - 200);
    }

    if (e.kind === 'scene') {
      const prev = this.scene;
      this.scene = e.scene ?? '';
      this.scope = e.scope ?? '';
      this.frames = e.frames ?? [];
      if (this.scene !== 'story' && this.scene !== '?') this.storyCgKey = null;
      if (COVERED_FACILITIES.has(this.scene)) {
        this.lastFacility = this.scene;
        this.facilitySubscreen = false;
      } else if (prev !== this.scene) {
        this.facilitySubscreen = false;
      }
      if (this.scene !== 'encounter' && !(this.scene === 'battle' && this.frames.includes('encounter'))) {
        this.encounterDosFlow = false;
      }
      if (prev === 'story' && this.scene !== 'story') {
        this.storyLines = [];
        this.pendingStoryReplace = false;
      }
      if (this.scene === 'title') {
        this.storyLines = [];
        this.clearDialogue();
        this.portraits = { left: null, right: null };
        this.activeSpeakerSlot = null;
        this.popupDepth = 0;
        this.inSubWindow = false;
      } else if (prev !== this.scene && !COVERED_FACILITIES.has(this.scene) && this.scene !== 'story') {
        // Clear portraits on real scene changes, but KEEP dialogue text so 3-frame stack debounce
        // between port/story never erases an open text box's lines.
        this.portraits = { left: null, right: null };
        this.popupDepth = 0;
        this.inSubWindow = false;
      }
      if (this.scene !== 'duel') {
        this.prevDuelPlayerHp = -1;
        this.prevDuelEnemyHp = -1;
        this.lastDmgPlayer = 0;
        this.lastDmgEnemy = 0;
      }
      return;
    }

    if (e.kind === 'state' && e.changes) {
      for (const ch of e.changes) {
        if (ch.name === 'menu_index') this.menu.cursor = ch.value;
        else if (ch.name === 'menu_count') this.menu.count = ch.value;
        else if (ch.name === 'menu_disabled') this.menu.disabledMask = ch.value;
      }
      return;
    }

    // Capture menu items / dialogue lines from print_str (positions exclude left status x<152 and right panel x>=472)
    if (e.kind === 'text') {
      const txt = (e.text ?? '').trim();
      if (!txt) return;
      const x = e.x ?? 0;
      const y = e.y ?? 0;
      const caller = e.caller ?? '';
      if (caller !== '0FEA:3A6E') {
        this.recordTextToGrid(e.text ?? txt, x, y, now);
        if (txt.replace(/\s+/g, '').length > 0) {
          // Labels for character_select / custom lists are often printed BEFORE their menu_open hook; keep all
          // non-menu print_str labels and scope them in the builder by lastMenuResultAt / lastMenuOpenAt window.
          this.charSelectTexts.push({ x, y, text: txt, at: now, caller });
          if (this.charSelectTexts.length > 120) this.charSelectTexts.splice(0, 30);
        }
      }
      if (caller !== '0FEA:3A6E') {
        // story_print_text (2E09:3DA7) carries a full, clean dialogue page straight from DG+0x41E.
        // Capture it immediately (before 3-frame scene debounce flips this.scene to 'story').
        const isStoryPrint = caller === '2E09:3DA7';
        if (isStoryPrint || this.scene === 'story' || this.frames.includes('story')) {
          if (x >= 100 && x < 510 && y >= 12 && y < 366) {
            const parts = txt.split(/\n+/).map((t) => t.trim()).filter(Boolean);
            if (parts.length > 0) {
              this.storyLines = (isStoryPrint || this.pendingStoryReplace)
                ? parts.slice(0, 4)
                : [...this.storyLines, ...parts].slice(-4);
              this.pendingStoryReplace = false;
              this.lastStoryLineAt = now;
              this.dialogue.open = true;
              this.dialogue.source = 'story';
              if (isStoryPrint) this.activeSpeakerSlot = y >= 120 ? 'right' : 'left';
            }
          }
          if (isStoryPrint || this.scene === 'story' || this.frames.includes('story')) return;
        }
      }
      if (COVERED_FACILITIES.has(this.scene) || this.scene === 'command_menu' || this.scene === 'system_menu') {
        if (x >= 80 && x < 476 && y >= 20 && y < 348) {
          // Do not mix menu item labels (printed by menu_draw_items) into dialogue text
          if (caller !== '0FEA:3A6E') this.appendDialogueLine(txt, 'facility');
        }
      } else if (this.scene === 'battle') {
        if (x < 472 && (y >= 240 || txt.includes('請選擇') || txt.includes('進攻') || txt.includes('艦隊') || txt.includes('決鬥'))) {
          if (e.caller !== '0FEA:3A6E') this.appendDialogueLine(txt, 'facility');
        }
      } else if (this.scene === 'duel' || this.scene === 'encounter' || this.scene === 'game_over') {
        if (x < 620 && y < 392 && e.caller !== '0FEA:3A6E') {
          this.appendDialogueLine(txt, this.scene === 'encounter' || this.scene === 'game_over' ? 'story' : 'facility');
        }
      }
      return;
    }

    if (e.kind === 'glyph') {
      const y = e.y ?? -1;
      const x = e.x ?? -1;
      const chr = e.chr ?? '';
      if (!chr) return;
      this.recordCharToGrid(x, y, chr, now);
      this.recentGlyphs.push({ x, y, chr, at: now });
      if (this.recentGlyphs.length > 1800) this.recentGlyphs.splice(0, 600);
      if (this.scene === 'battle') {
        if (y >= 280 && y < 396 && x >= 16 && x < 490) {
          this.glyphBuffer.set(`${Math.round(y / 8)}:${Math.round(x / 8)}`, chr);
          this.glyphDirty = true;
          this.lastGlyphAt = now;
          this.dialogue.open = true;
          this.dialogue.source = 'facility';
        }
        return;
      }
      if (this.scene === 'duel') {
        if (y >= 250 && y < 396 && x >= 16 && x < 620) {
          this.glyphBuffer.set(`${Math.round(y / 8)}:${Math.round(x / 8)}`, chr);
          this.glyphDirty = true;
          this.lastGlyphAt = now;
          this.dialogue.open = true;
          this.dialogue.source = 'facility';
        }
        return;
      }
      if (this.scene === 'encounter' || this.scene === 'game_over') {
        if (y >= 16 && y < 392 && x >= 16 && x < 620) {
          this.glyphBuffer.set(`${Math.round(y / 8)}:${Math.round(x / 8)}`, chr);
          this.glyphDirty = true;
          this.lastGlyphAt = now;
          this.dialogue.open = true;
          this.dialogue.source = 'story';
        }
        return;
      }
      if (y < 16 || y >= 336 || x < 152 || x >= 472) return;
      if (this.scene !== 'story' && !COVERED_FACILITIES.has(this.scene)) return;
      this.glyphBuffer.set(`${Math.round(y / 16)}:${Math.round(x / 8)}`, chr);
      this.glyphDirty = true;
      this.lastGlyphAt = now;
      this.dialogue.open = true;
      this.dialogue.source = this.scene === 'story' ? 'story' : 'facility';
      return;
    }

    if (e.kind === 'hook') {
      switch (e.hook) {
        case 'menu_load': {
          const rec = e as KernelEvent & { menu?: number; items?: string[] };
          if (Array.isArray(rec.items)) {
            this.menuLoadRecordId = rec.menu ?? null;
            this.menuLoadItems = rec.items;
            this.menu.recordId = rec.menu ?? null;
            this.lastMenuLoadAt = now;
          }
          break;
        }
        case 'menu_open': {
          const fetch = e.fetch ?? [];
          const count = fetch[0] ?? (this.obs?.readState().menu_count ?? this.menu.count);
          const disabledMask = fetch[1] ?? this.menu.disabledMask;
          const cursor = fetch[2] ?? this.menu.cursor;
          const st0Off = (e.stack && e.stack.length > 0 ? e.stack[0] : 0) & 0xffff;

          this.menu.count = count;
          this.menu.disabledMask = disabledMask;
          this.menu.cursor = cursor;
          this.menu.open = true;
          this.lastMenuOpenAt = now;
          this.menuGoneFrames = 0;

          if (st0Off === 0x48ec) {
            // yes_no_prompt (0FEA:47FC -> menu_handler with count=2, ['是', '否'], index 0 = 是)
            this.menu.kind = 'yesno';
            this.menu.items = ['是', '否'];
            this.menu.count = 2;
            this.menu.verified = count === 2 || count === 0;
            if (count === 2 || count === 0) this.menu.count = 2;
            this.menu.recordId = null;
          } else if (st0Off === 0x46c7) {
            // character_select wrapper (0FEA:4684): custom drawn item lists, except 13x12 hex grid (count 156)
            this.menu.kind = count > 20 ? 'grid' : 'charselect';
            this.menu.items = [];
            this.menu.verified = false;
            this.menu.recordId = null;
          } else {
            this.menu.items = [];
            const batch = this.captureDrawnMenuBatch(now);
            if (count > 20) {
              this.menu.kind = 'grid';
              this.menu.verified = false;
            } else if (count >= 1 && batch.length === count) {
              this.menu.kind = 'standard';
              this.menu.items = batch;
              this.menu.verified = true;
            } else if (count >= 1 && batch.length >= count && batch.length <= count + 2) {
              this.menu.kind = 'standard';
              this.menu.items = batch.slice(batch.length - count);
              this.menu.verified = true;
            } else if (count >= 1 && count <= 30 && this.menuLoadItems.length >= count && now - this.lastMenuLoadAt < 2500) {
              this.menu.kind = 'standard';
              this.menu.items = this.menuLoadItems.slice(0, count);
              this.menu.verified = true;
              if (this.menuLoadRecordId !== null) this.menu.recordId = this.menuLoadRecordId;
            } else {
              this.menu.kind = count > 20 ? 'grid' : 'standard';
              this.menu.verified = false;
            }
          }
          if (COVERED_FACILITIES.has(this.scene) && this.isFacilityTopMenuStack()) {
            this.facilitySubscreen = false;
          }
          break;
        }
        case 'menu_result': {
          this.charSelectTexts = [];
          this.menu.open = false;
          this.menu.verified = false;
          this.menu.kind = 'none';
          this.menu.items = [];
          this.lastMenuResultAt = now;
          if (this.scene === 'battle') this.clearDialogue();
          break;
        }
        case 'save_game':
        case 'load_game': {
          void this.refreshSaveSlots();
          break;
        }
        case 'window_draw': {
          const caller = e.caller ?? '';
          const isTextWinInit = caller.startsWith('0000:8F');
          const isStoryWinSetup = caller.startsWith('2E09:3C');
          if (!isTextWinInit && !isStoryWinSetup) {
            this.popupDepth += 1;
            if ((e.w ?? 0) >= 200 && (e.h ?? 0) >= 50) {
              this.boxClearAt = now;
            }
            if ((COVERED_FACILITIES.has(this.scene) || this.scene === 'encounter') && (e.w ?? 0) >= 220 && (e.h ?? 0) >= 100) {
              this.inSubWindow = true;
              if (COVERED_FACILITIES.has(this.scene)) this.facilitySubscreen = true;
            }
          }
          break;
        }
        case 'window_pop': {
          // Window pop restores saved pixels without emitting glyph/print_str events; purge screenGrid so
          // closed-window glyphs never linger as ghosts in ListPicker titles or land report lines.
          this.screenGrid.clear();
          if (this.popupDepth > 0) this.popupDepth -= 1;
          if (this.popupDepth === 0) this.inSubWindow = false;
          if (this.scene === 'story' && this.glyphBuffer.size > 0 && now - this.lastGlyphAt > 120) {
            this.glyphBuffer.clear();
            this.glyphDirty = false;
          }
          break;
        }
        case 'text_window_init': {
          this.clearDialogue();
          this.dialogue.open = true;
          this.dialogue.source = 'facility';
          this.popupDepth = 0;
          this.inSubWindow = false;
          break;
        }
        case 'story_text_clear': {
          // Text window is being cleared right before story_print_text writes the next page.
          // Mark replacement pending and keep current lines on screen so the box never blanks out.
          this.pendingStoryReplace = true;
          this.dialogue.open = true;
          this.dialogue.source = 'story';
          const ptr = e.fetch?.[0] ?? 0;
          const slot1 = e.fetch?.[3] ?? 0xff;
          if (ptr && slot1 !== 0xff) {
            this.activeSpeakerSlot = ((ptr - 0xb814) % 24 === 0 && Math.floor((ptr - 0xb814) / 24) === slot1) ? 'right' : 'left';
          }
          break;
        }
        case 'story_lookup': {
          const doorId = (e.regs?.dx ?? 0xff) & 0xff;
          const fac = DOOR_TO_FACILITY[doorId];
          if (fac) this.lastFacility = fac;
          break;
        }
        case 'facility_enter': {
          const doorId = Math.floor((e.regs?.di ?? 0) / 4);
          const fac = DOOR_TO_FACILITY[doorId];
          if (fac) this.lastFacility = fac;
          this.facilitySubscreen = false;
          break;
        }
        case 'draw_portrait': {
          const pid = e.portraitId ?? e.regs?.bx ?? -1;
          const x = e.x ?? 0;
          const y = e.y ?? 0;
          if (pid >= 0 && pid < 128) {
            if (x < 400) this.lastLeftPortrait = { pid, at: now };
            const slot: 'left' | 'right' = x < 320 ? 'left' : 'right';
            const charName = pid <= 5 ? (this.readCharName(pid) || undefined) : undefined;
            this.portraits[slot] = { id: pid, x, y, slot, charName };
            this.portraitSideTime[slot] = now;
            this.activeSpeakerSlot = slot;
          }
          break;
        }
        case 'draw_graphic': {
          this.graphicId = e.graphicId ?? null;
          const gid = this.graphicId ?? -1;
          if (e.caller === '2E09:3E22') {
            // Story illustration drawn by story_read_graphic from EVENT<eventFile>.DAT block gid.
            // Non-matching graphic on a later page replaces/clears prior illustration (never sticky forever).
            const ef = e.eventFile ?? 0;
            this.storyCgKey = EVENT_CG_MAP[`${ef}:${gid}`] ?? null;
            this.storyCgAt = now;
            this.inlineCgKey = null;
          } else {
            this.storyCgKey = null;
            this.inlineCgKey = GRAPH_EVENT_CG_KEYS[gid] ?? null;
            this.inlineCgAt = now;
            if (gid >= 6 && gid <= 21) { this.lastKeeperBlock = gid; this.lastKeeperAt = now; }
            if (gid >= 28 && gid <= 52) { this.lastShipPreviewType = gid - 28; this.lastShipPreviewAt = now; }
            if (gid === 27) { this.lastGambleBgAt = now; }
          }
          break;
        }
        case 'play_music': {
          this.musicId = e.tuneId ?? null;
          break;
        }
        case 'message_wait': {
          this.dialogue.waiting = true;
          break;
        }
        default:
          break;
      }
    }
  }

  private clearDialogue(): void {
    this.boxClearAt = performance.now();
    this.dialogue.open = false;
    this.dialogue.lines = [];
    this.dialogue.rawLines = [];
    this.dialogue.waiting = false;
    this.glyphBuffer.clear();
    this.glyphDirty = false;
  }

  private isHudStatusLine(line: string): boolean {
    const c = line.replace(/\s/g, '');
    if (!c) return true;
    if (/^[\d./-]+$/.test(c)) return true;
    if (c.includes('駕駛') && c.includes('瞭望')) return true;
    if (c.includes('積載') && c.includes('食物')) return true;
    if (c.includes('轉向力') || c.includes('推進力') || c.includes('吃水量') || c.includes('瞭望範圍')) return true;
    return false;
  }

  private appendDialogueLine(line: string, source: 'story' | 'facility'): void {
    this.dialogue.open = true;
    this.dialogue.source = source;
    const clean = line.trim();
    if (!clean || this.isHudStatusLine(clean)) return;
    if (this.dialogue.rawLines[this.dialogue.rawLines.length - 1] === clean) return;
    this.dialogue.rawLines.push(clean);
    if (this.dialogue.rawLines.length > 4) this.dialogue.rawLines.shift();
    this.dialogue.lines = [...this.dialogue.rawLines];
  }

  private rebuildGlyphLines(): string[] {
    if (this.glyphBuffer.size === 0) return [];
    const byRow = new Map<number, Array<[number, string]>>();
    for (const [k, ch] of this.glyphBuffer) {
      const [rStr, cStr] = k.split(':');
      const r = Number(rStr);
      const c = Number(cStr);
      let arr = byRow.get(r);
      if (!arr) { arr = []; byRow.set(r, arr); }
      arr.push([c, ch]);
    }
    const rows = [...byRow.keys()].sort((a, b) => a - b);
    const out: string[] = [];
    for (const r of rows) {
      const cols = byRow.get(r)!.sort((a, b) => a[0] - b[0]);
      let line = '';
      let prevCol = -1;
      for (const [c, ch] of cols) {
        if (prevCol >= 0 && c > prevCol + 2) line += ' ';
        line += ch;
        prevCol = c + (ch.charCodeAt(0) > 255 ? 2 : 1) - 1;
      }
      line = line.trim();
      if (line) out.push(line);
    }
    return out.slice(-4);
  }

  /** Reconstruct current text-box lines from recent draw_glyph events (all text passes draw_glyph). */
  private buildBoxLinesFromGlyphs(now: number): string[] {
    const cutoff = Math.max(this.boxClearAt, now - 3200);
    const pts = this.recentGlyphs.filter((g) => g.at >= cutoff && g.x >= 128 && g.x < 500 && g.y >= 14 && g.y < 340);
    if (pts.length === 0) return [];
    // Cluster by y within 4px
    const rows: Array<{ y: number; items: Array<{ x: number; chr: string }> }> = [];
    for (const p of pts.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      let r = rows.find((rr) => Math.abs(rr.y - p.y) <= 4);
      if (!r) { r = { y: p.y, items: [] }; rows.push(r); }
      r.items.push({ x: p.x, chr: p.chr });
    }
    rows.sort((a, b) => a.y - b.y);
    const out: string[] = [];
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      // Deduplicate overdraw at the same x (cursor redraws / reprints).
      // CJK glyphs are 16px wide (2 columns of 8px); ASCII glyphs are 8px (1 column).
      const byCol = new Map<number, string>();
      for (const it of r.items) byCol.set(Math.round(it.x / 8), it.chr);
      const cols = [...byCol.keys()].sort((a, b) => a - b);
      let line = '';
      let nextCol = -10;
      for (const c of cols) {
        const ch = byCol.get(c)!;
        if (nextCol >= 0 && c > nextCol && c - nextCol <= 8) {
          const gap = Math.min(4, c - nextCol);
          line += ' '.repeat(gap);
        }
        line += ch;
        const cp = ch.codePointAt(0) ?? 0;
        const wide = ch !== ' ' && cp > 0x2e7f;
        nextCol = c + (wide ? 2 : 1);
      }
      line = line.trim();
      if (line) out.push(line);
    }
    return out.slice(-5);
  }

  /** Stack ranges (file seg:off strings from obs.stack(), innermost return addresses first). */
  private stackParsed(): Array<[number, number]> {
    if (!this.obs || !this.obs.armed) return [];
    return this.obs.stackPairs(20);
  }

  private static inStack(st: Array<[number, number]>, seg: number, lo: number, hi: number, maxDepth = 22): boolean {
    for (let i = 0; i < Math.min(st.length, maxDepth); i++) {
      if (st[i][0] === seg && st[i][1] >= lo && st[i][1] < hi) return true;
    }
    return false;
  }

  private isFacilityTopMenuStack(stack?: Array<[number, number]>): boolean {
    const st = stack ?? this.stackParsed();
    return GameModel.inStack(st, 0x0fea, 0xb5ce, 0xb5f4) || GameModel.inStack(st, 0x1fd9, 0x0d7c, 0x0dda);
  }

  /** Read-only wait-state detection matching tools/dos_re/driver.py. */
  private detectWaitState(st?: Array<[number, number]>): ModelSnapshot['waitState'] {
    if (!this.obs || !this.obs.armed) {
      return { atMenu: false, boxWaiting: false, listWaiting: false, townFree: false, anyKnownWait: false };
    }
    const stack = st ?? this.stackParsed();
    const atMenu = stack.some(([seg, off]) => seg === 0x0fea && off >= 0x3ee0 && off < 0x3f70)
      || stack.slice(0, 8).some(([seg, off]) => seg === 0x0fea && off >= 0x3581 && off < 0x3592);
    const boxWaiting = stack.slice(0, 8).some(([seg, off]) => seg === 0x0fea && (off === 0x4994 || off === 0x49bf));
    const listWaiting = stack.slice(0, 10).some(([seg, off]) => seg === 0x0fea && off >= 0x5ac4 && off < 0x5ad0);

    // driver.py town_free(): check frames past (cs,ip); obs.stack() holds return addresses only -> indices 0..11
    let townFree = false;
    if (this.scene === 'port') {
      for (const [seg, off] of stack.slice(0, 12)) {
        if (seg !== 0x0fea) continue;
        if (off >= 0x3312 && off < 0x3390) continue;
        townFree = off >= 0xba28 && off < 0xbcab;
        break;
      }
    }
    return {
      atMenu, boxWaiting, listWaiting, townFree,
      anyKnownWait: atMenu || boxWaiting || listWaiting || townFree,
    };
  }

  private readHud(): HudSnapshot {
    const empty: HudSnapshot = {
      initialized: false, year: 1522, month: 5, day: 17, timeSlot: 24,
      timeText: '08:00', mood: 0, money: 0, heroIndex: 0, heroName: '',
      fame: 0, fameAdv: 0, famePir: 0, fameTrd: 0,
      portIndex: 0xff, portName: '', areaId: 0, areaName: '', cultureRegion: 0,
    };
    if (!this.obs || !this.obs.armed) return empty;
    const st = this.obs.readState();
    const year = 1501 + (st.year_minus_1501 ?? 21);
    const month = 1 + (st.month_minus_1 ?? 4);
    const day = 1 + (st.day_minus_1 ?? 16);
    const timeSlot = st.time_slot ?? 24;
    const { text: timeText, mood } = timeFromSlot(timeSlot);

    const moneyBuf = this.obs.readDgroup(0x12ae, 4);
    const money = moneyBuf.length === 4 ? u32(moneyBuf, 0) : ((st.money_lo ?? 0) | ((st.money_hi ?? 0) << 16)) >>> 0;

    const heroIndex = st.hero_index ?? 0;
    const heroRec = this.obs.readDgroup(0x125a + heroIndex * 14, 14);
    const fameAdv = heroRec.length >= 2 ? u16(heroRec, 0) : (st.fame_a ?? 0);
    const famePir = heroRec.length >= 4 ? u16(heroRec, 2) : (st.fame_b ?? 0);
    const fameTrd = heroRec.length >= 6 ? u16(heroRec, 4) : (st.fame_c ?? 0);
    const fame = Math.max(fameAdv, famePir, fameTrd);

    const charBuf = this.obs.readDgroup(0x12b6 + heroIndex * 50, 26);
    const first = charBuf.length > 0 ? this.obs.decodeKoeiTw(charBuf.subarray(0, 13)) : '';
    const last = charBuf.length >= 26 ? this.obs.decodeKoeiTw(charBuf.subarray(13, 26)) : '';
    const heroName = last ? `${first}・${last}` : first;

    const portIndex = st.port_index ?? 0xff;
    let portName = '';
    let areaId = 0;
    let areaName = '';
    let cultureRegion = 0;
    if (portIndex < 130) {
      const pn = this.obs.readDgroup(0x5f54 + portIndex * 22, 22);
      if (pn.length === 22) {
        portName = this.obs.decodeKoeiTw(pn.subarray(4, 19));
        // Supply villages (100..129) take culture region directly from port_name_record +0x15 low 3 bits (display only)
        if (portIndex >= 100) cultureRegion = pn[0x15] & 7;
      }
      if (portIndex < 100) {
        const prArea = this.obs.readDgroup(0x6a80 + portIndex * 37 + 0x21, 1);
        if (prArea.length === 1 && prArea[0] < AREA_NAMES.length) {
          areaId = prArea[0];
          areaName = AREA_NAMES[areaId];
          cultureRegion = cultureFromArea(areaId);
        }
      }
    } else if (portIndex === 0xff) {
      portName = '海上';
      areaName = '海域';
    }

    return {
      initialized: this.obs.armed && month >= 1 && month <= 12 && day >= 1 && day <= 31,
      year, month, day, timeSlot, timeText, mood, money, heroIndex, heroName,
      fame, fameAdv, famePir, fameTrd,
      portIndex, portName, areaId, areaName, cultureRegion,
    };
  }

  private readTown(portIndex: number, timeSlot: number): TownSnapshot | null {
    if (!this.obs || !this.obs.armed || portIndex >= 130) return null;
    const st = this.obs.readState();
    const scrollX = st.town_scroll_x ?? 0;
    const scrollY = st.town_scroll_y ?? 0;
    const playerX = scrollX + (st.town_player_x ?? 0);
    const playerY = scrollY + (st.town_player_y ?? 0);

    const doorBytes = this.obs.readDgroup(0x904, 24);
    const names58 = this.obs.menuRecord(58)?.items ?? [];
    const doors: TownDoor[] = [];
    for (let i = 0; i < 12; i++) {
      const dx = doorBytes[i * 2] ?? 255;
      const dy = doorBytes[i * 2 + 1] ?? 255;
      if (dx === 255 || dy === 255 || dx >= 96 || dy >= 96) continue;
      const hrs = isDoorOpenAtSlot(i, timeSlot);
      doors.push({
        doorId: i,
        x: dx,
        y: dy,
        name: compactMenuLabel(names58[i] ?? `門${i}`),
        isOpen: hrs.isOpen,
        isSecretHour: hrs.isSecretHour,
      });
    }

    // NPC table DG+0xCBC: 8 entries x 3 bytes (x, y, dir), loop bound cmp bx,8 in 0000:6172
    const npcBytes = this.obs.readDgroup(0xcbc, 24);
    const npcs: TownNpc[] = [];
    for (let i = 0; i < 8; i++) {
      const nx = npcBytes[i * 3] ?? 255;
      const ny = npcBytes[i * 3 + 1] ?? 255;
      const nd = (npcBytes[i * 3 + 2] ?? 2) & 3;
      if (nx > 0 && ny > 0 && nx < 96 && ny < 96) {
        npcs.push({ id: i, x: nx, y: ny, dir: nd });
      }
    }

    const tb = this.obs.readDgroup(0xbd79, 3);
    const walkThresholds: [number, number, number] = tb.length === 3 ? [tb[0], tb[1], tb[2]] : [21, 22, 27];

    let nearDoor: TownDoor | null = null;
    let bestDist = 3;
    for (const d of doors) {
      const dist = Math.abs(d.x - playerX) + Math.abs(d.y - playerY);
      if (dist <= 2 && dist < bestDist) {
        bestDist = dist;
        nearDoor = d;
      }
    }

    return { playerX, playerY, scrollX, scrollY, doors, npcs, nearDoor, walkThresholds };
  }

  private readEconomy(portIndex: number): PortEconomySnapshot | null {
    if (!this.obs || !this.obs.armed || portIndex >= 100) return null;
    const pr = this.obs.readDgroup(0x6a80 + portIndex * 37, 37);
    if (pr.length < 37) return null;
    const pnFlag = this.obs.readDgroup(0x5f54 + portIndex * 22 + 0x15, 1);
    const ownerNation = pnFlag.length === 1 ? (pnFlag[0] & 7) : 7;
    const ownerName = ownerNation < 6 ? NATIONALITIES[ownerNation] : '中立';
    const shares = [pr[8], pr[9], pr[10], pr[11], pr[12], pr[13]];
    // 0FEA:B5AA sums pr[0x0E..0x17] / 10, draw_status_panel adds +50 (0x32)
    let priceSum = 0;
    for (let i = 0; i < 10; i++) priceSum += pr[0x0e + i];
    return {
      commercialValue: u16(pr, 0),
      commercialInvest: u16(pr, 2),
      industrialValue: u16(pr, 4),
      industrialInvest: u16(pr, 6),
      avgPricePct: Math.floor(priceSum / 10) + 50,
      areaId: pr[0x21],
      ownerNation,
      ownerName,
      shares,
    };
  }

  private readItemName(itemId: number): string {
    if (!this.obs || itemId < 0 || itemId >= 120 || itemId === 0xff) return '';
    // 0000:5CDE: 0x8248 + itemId * 20 (0x14)
    const off = 0x8248 + itemId * 20;
    const b = this.obs.readDgroup(off, 14);
    return b.length > 0 ? this.obs.decodeKoeiTw(b).trim() : '';
  }

  private readCharName(cid: number): string {
    if (!this.obs || cid < 0 || cid >= 120) return '';
    const b = this.obs.readDgroup(0x12b6 + cid * 50, 13);
    return b.length > 0 ? this.obs.decodeKoeiTw(b) : '';
  }

  private readCharFullName(ptr: number): string {
    if (!this.obs || ptr < 0x12b6 || ptr >= 0x12b6 + 120 * 50) return '';
    const firstB = this.obs.readDgroup(ptr, 13);
    const lastB = this.obs.readDgroup(ptr + 13, 13);
    const first = firstB.length > 0 ? this.obs.decodeKoeiTw(firstB).trim() : '';
    const last = lastB.length > 0 ? this.obs.decodeKoeiTw(lastB).trim() : '';
    if (first && last) return `${first}・${last}`;
    return first || last;
  }

  private readShipType(nameIdx: number): number {
    if (!this.obs || nameIdx < 0 || nameIdx >= 64) return -1;
    const tb = this.obs.readDgroup(0x5892 + nameIdx * 22 + 0x0f, 1);
    const t = tb.length === 1 ? tb[0] : 0xff;
    return t < 25 ? t : -1;
  }

  private readFleet(heroIndex: number): FleetShipSnapshot[] {
    if (!this.obs || !this.obs.armed) return [];
    const heroFleetIdx = [0, 10, 20, 30, 40, 50][heroIndex] ?? 0;
    const ptrBytes = this.obs.readDgroup(0xc2d4, 2);
    const rawPtr = ptrBytes.length === 2 ? u16(ptrBytes, 0) : 0;
    const fleetPtr = rawPtr >= 0x2e76 && rawPtr < 0x2e76 + 133 * 70
      ? rawPtr
      : 0x2e76 + 133 * heroFleetIdx;

    const ships: FleetShipSnapshot[] = [];
    for (let i = 0; i < 10; i++) {
      const sr = this.obs.readDgroup(fleetPtr + 0x2b + i * 9, 9);
      if (sr.length < 9 || (sr[8] & 0x30) !== 0x10) continue;
      const nameIdx = sr[7];
      const recName = nameIdx < 64 ? this.obs.readDgroup(0x5892 + nameIdx * 22, 22) : new Uint8Array(0);
      const decodedName = recName.length ? this.obs.decodeKoeiTw(recName.subarray(0, 16)).trim() : '';
      const shipType = this.readShipType(nameIdx);
      const guns = recName.length > 0x11 ? recName[0x11] : sr[6]; // 武器數 at ship_name_record+0x11 (0FEA:2B7)
      const fl = this.obs.readDgroup(0x52d4 + i * 30, 30);
      const capId = fl.length >= 29 ? fl[0x1b] : heroIndex;
      // 耐久度 = sr[2] / sr[3] (verified in ship card 1FD9:B299/B293 and battle panel 0000:C4E8)
      const durCur = sr[2];
      const durMax = Math.max(1, sr[3]);
      const durability = Math.max(0, Math.min(100, Math.round((durCur / durMax) * 100)));
      const capName = this.readCharName(capId) || (capId === heroIndex ? this.readCharName(heroIndex) : '');
      const name = decodedName
        ? (decodedName.endsWith('號') ? decodedName : `${decodedName}號`)
        : `艦船${i + 1}`;
      const goods: Array<{ goodsId: number; qty: number }> = [];
      let goodsQtySum = 0;
      if (fl.length >= 30) {
        for (let k = 0; k < 5; k++) {
          const gid = fl[0x16 + k];
          if (gid === 0xff || gid >= 0x80) continue;
          const q = u16(fl, 0x0c + 2 * k);
          goods.push({ goodsId: gid, qty: q });
          goodsQtySum += q;
        }
      }
      const waterB = fl.length >= 2 ? Math.floor(u16(fl, 0) / 10) : 0;
      const foodB = fl.length >= 4 ? Math.floor(u16(fl, 2) / 10) : 0;
      const lumberB = fl.length >= 6 ? u16(fl, 4) : 0;
      const shotB = fl.length >= 8 ? u16(fl, 6) : 0;
      const cargoCap = recName.length === 22 ? u16(recName, 0x14) : 0;
      ships.push({
        slot: i,
        name,
        shipType,
        captainId: capId,
        captainName: capName || `#${capId}`,
        durability,
        crew: u16(sr, 0),
        water: waterB,
        food: foodB,
        lumber: lumberB,
        shot: shotB,
        guns,
        cargoCap,
        cargoUsed: waterB + foodB + lumberB + shotB + goodsQtySum,
        goods,
      });
    }
    return ships;
  }

  private readParty(heroIndex: number): PartyMemberSnapshot[] {
    if (!this.obs || !this.obs.armed) return [];
    const seen = new Set<number>();
    const ids: number[] = [];
    if (heroIndex >= 0 && heroIndex < 120) { seen.add(heroIndex); ids.push(heroIndex); }
    // Companion char-id list at DG+0x2E1B (0xFF terminated)
    const mates = this.obs.readDgroup(0x2e1b, 30);
    for (let i = 0; i < mates.length; i++) {
      const cid = mates[i];
      if (cid === 0xff) {
        // 0xFF marks empty tail once past the first entry; keep scanning a couple bytes for non-FF in case of holes
        continue;
      }
      if (cid !== 0xff && cid < 120 && !seen.has(cid)) {
        seen.add(cid);
        ids.push(cid);
      }
    }
    const out: PartyMemberSnapshot[] = [];
    for (const cid of ids) {
      const cr = this.obs.readDgroup(0x12b6 + cid * 50, 50);
      if (cr.length < 50 || cr[0] === 0) continue;
      const first = this.obs.decodeKoeiTw(cr.subarray(0, 13)).trim();
      const last = this.obs.decodeKoeiTw(cr.subarray(13, 26)).trim();
      out.push({
        charId: cid,
        name: last ? `${first}・${last}` : first,
        isHero: cid === heroIndex,
        age: cr[0x2a],
        navLv: cr[0x24],
        batLv: cr[0x25],
        stats7: [cr[0x1c], cr[0x1d], cr[0x1e], cr[0x1f], cr[0x20], cr[0x21], cr[0x22]],
        skillsMask: cr[0x30],
        nationality: cr[0x31] & 0x0f,
      });
    }
    return out;
  }

  private readSea(heroIndex: number, fleet: FleetShipSnapshot[]): SeaSnapshot | null {
    if (!this.obs || !this.obs.armed) return null;
    const heroFleetIdx = [0, 10, 20, 30, 40, 50][heroIndex] ?? 0;
    const ptrBytes = this.obs.readDgroup(0xc2d4, 2);
    const rawPtr = ptrBytes.length === 2 ? u16(ptrBytes, 0) : 0;
    const fleetPtr = rawPtr >= 0x2e76 && rawPtr < 0x2e76 + 133 * 70
      ? rawPtr
      : 0x2e76 + 133 * heroFleetIdx;
    const playerRecIdx = Math.floor((fleetPtr - 0x2e76) / 133);

    const pr = this.obs.readDgroup(fleetPtr, 0x2c);
    if (pr.length < 0x2c) return null;
    const playerX = u16(pr, 0);
    const playerY = u16(pr, 2);
    const heading = pr[0x1a] & 7;

    const autoFlags = this.obs.readDgroup(0x1005, 5);
    const autoByte = autoFlags[0] ?? 0;
    const scrollX = autoFlags.length >= 3 ? u16(autoFlags, 1) : 0;
    const scrollY = autoFlags.length >= 5 ? u16(autoFlags, 3) : 0;

    const npcFleets: SeaNpcFleet[] = [];
    const tbl = this.obs.readDgroup(0x2e76, 70 * 133);
    const wrapDx = (a: number, b: number) => {
      let d = a - b;
      if (d > 1080) d -= 2160;
      if (d < -1080) d += 2160;
      return d;
    };
    if (tbl.length === 70 * 133) {
      for (let i = 0; i < 70; i++) {
        if (i === playerRecIdx) continue;
        const o = i * 133;
        const flags = tbl[o + 0x29];
        if ((flags & 0x01) === 0 || (flags & 0x10) !== 0) continue;
        const fx = u16(tbl, o);
        const fy = u16(tbl, o + 2);
        if (Math.abs(wrapDx(fx, playerX)) <= 120 && Math.abs(fy - playerY) <= 80) {
          const type = tbl[o + 0x1b];
          const firstShipNameIdx = tbl[o + 0x2b + 7];
          const shipType = this.readShipType(firstShipNameIdx);
          npcFleets.push({
            idx: i,
            x: fx,
            y: fy,
            heading: tbl[o + 0x1a] & 7,
            type,
            shipType,
            isHostile: HOSTILE_FLEET_TYPES.has(type),
          });
        }
      }
    }

    const nearbyPorts: SeaNearbyPort[] = [];
    const pn = this.obs.readDgroup(0x5f54, 130 * 22);
    const prAll = this.obs.readDgroup(0x6a80, 100 * 37);
    if (pn.length === 130 * 22) {
      for (let i = 0; i < 130; i++) {
        const o = i * 22;
        const px = u16(pn, o);
        const py = u16(pn, o + 2);
        if (px === 0 && py === 0) continue;
        // Original discovery gate (1FD9:008B / seaPilot): only discovered ports (+0x15 bit 0x10) may show names on sea
        const isDiscovered = (pn[o + 0x15] & 0x10) !== 0;
        if (!isDiscovered) continue;
        if (Math.abs(wrapDx(px, playerX)) <= 130 && Math.abs(py - playerY) <= 90) {
          const areaId = i < 100 && prAll.length >= (i * 37 + 0x22) ? prAll[i * 37 + 0x21] : 0;
          nearbyPorts.push({
            id: i,
            x: px,
            y: py,
            name: this.obs.decodeKoeiTw(pn.subarray(o + 4, o + 19)),
            cultureRegion: i < 100 ? cultureFromArea(areaId) : 0,
            isDiscovered,
          });
        }
      }
    }

    // Exact arrive_port_check (0FEA:C0D9) harbor-tile check: local 96x96 sector map (DG[0x3F4] far ptr)
    // around ship; checks 12 neighbor offsets (near ptr at DG[0xBB2E], table DG+0xA6E8) for tile 0x74 or 0x78.
    let canDockNow = false;
    try {
      const mp = this.obs.readDgroup(0x3f4, 4);
      if (mp.length === 4) {
        const mOff = u16(mp, 0), mSeg = u16(mp, 2);
        if (mSeg >= 0x50 && mSeg < 0xa000) {
          const map = this.obs.readPhys(((mSeg << 4) + mOff) & 0xfffff, 96 * 96);
          if (map.length === 96 * 96) {
            const diRaw = ((Math.floor(playerX / 24)) % 30) - 1;
            const bxRaw = ((Math.floor(playerY / 24)) % 45) - 1;
            const di = Math.max(0, Math.min(0x1b, diRaw));
            const bx = Math.max(0, Math.min(0x2a, bxRaw));
            const cCol = (playerX % 720) - 24 * di;
            const cRow = playerY - 24 * bx;
            const offs = this.obs.readDgroup(0xa6e8, 24); // fixed 12 pair offsets table (0xBB2E is loop cursor)
            if (offs.length === 24) {
              const s8 = (v: number) => (v >= 128 ? v - 256 : v);
              for (let k = 0; k < 12 && !canDockNow; k++) {
                const tx = cCol + s8(offs[2 * k]);
                const ty = cRow + s8(offs[2 * k + 1]);
                if (tx >= 0 && tx < 96 && ty >= 0 && ty < 96) {
                  const tile = map[ty * 96 + tx];
                  if (tile === 0x74 || tile === 0x78) canDockNow = true;
                }
              }
            }
          }
        }
      }
    } catch {
      canDockNow = false;
    }

    let totalCrew = 0;
    let rawWater10 = 0;
    let rawFood10 = 0;
    let totalLumber = 0;
    let totalShot = 0;
    for (const s of fleet) {
      totalCrew += s.crew;
      totalLumber += s.lumber;
      totalShot += s.shot;
      const fl = this.obs.readDgroup(0x52d4 + s.slot * 30, 4);
      if (fl.length >= 4) {
        rawWater10 += u16(fl, 0);
        rawFood10 += u16(fl, 2);
      }
    }
    const totalWater = Math.floor(rawWater10 / 10);
    const totalFood = Math.floor(rawFood10 / 10);
    // depart_confirm 1FD9:7BF9..7C12: days = min(sum raw water, sum raw food) / max(1, total crew)
    const supplyDaysEst = totalCrew > 0 ? Math.max(0, Math.min(999, Math.floor(Math.min(rawWater10, rawFood10) / Math.max(1, totalCrew)))) : 0;
    const speedRaw = this.obs.readDgroup(0xbdca, 2);
    const speedKnots = speedRaw.length === 2 ? u16(speedRaw, 0) : 0;
    const daysBuf = this.obs.readDgroup(0x2e18, 1);
    const daysAtSea = daysBuf.length === 1 ? daysBuf[0] : 0;
    const lonDeg = Math.round(((((playerX - 180) % 2160) + 2160 + 1080) % 2160 - 1080) / 6);
    const latDeg = Math.round((600 - playerY) / 6);
    const lonText = lonDeg >= 0 ? `東經 ${lonDeg}°` : `西經 ${-lonDeg}°`;
    const latText = latDeg >= 0 ? `北緯 ${latDeg}°` : `南緯 ${-latDeg}°`;

    const wByte = this.dgU8At(0xcb1);
    const cByte = this.dgU8At(0xcb2);
    const returnSea: SeaSnapshot = {
      playerX, playerY, heading,
      flagshipType: fleet[0]?.shipType ?? -1,
      autoSail: (autoByte & 0x80) !== 0,
      destPicked: (autoByte & 0x20) !== 0,
      isStopped: (autoByte & 0x20) !== 0,
      destX: u16(pr, 4),
      destY: u16(pr, 6),
      windDir: (wByte & 0x38) >> 3,
      windSpd: wByte & 7,
      curDir: (cByte & 0x38) >> 3,
      curSpd: cByte & 7,
      realSpeed: this.dgU8At(0xbdac),
      scrollX, scrollY,
      npcFleets, nearbyPorts,
      totalCrew, totalWater, totalFood, totalLumber, totalShot,
      supplyDaysEst, speedKnots, canDockNow, daysAtSea,
      latText, lonText,
      shipCount: fleet.length,
    };
    return returnSea;
  }

  /** Live weather scalars for sea particle rendering (zero TypedArray allocation, safe when unarmed). */
  readLiveWind(): { windDir: number; windSpd: number; curDir: number; curSpd: number } | null {
    if (!this.obs || !this.obs.armed) return null;
    const w = this.dgU8At(0xcb1), c = this.dgU8At(0xcb2);
    return { windDir: (w & 0x38) >> 3, windSpd: w & 7, curDir: (c & 0x38) >> 3, curSpd: c & 7 };
  }

  /** Kernel month-1 byte DG[0x533] (Apr..Sep = 3..8) for seasonal wind table lookup. */
  readMonthMinus1(): number {
    return this.dgU8At(0x533) & 0x0f;
  }

  private readBattle(dialogueCopy: DialogueState): BattleSnapshot | null {
    if (!this.obs || !this.obs.armed) return null;
    const ent = this.obs.readDgroup(0x97e0, 32);
    if (ent.length < 32) return null;

    const fleets: BattleFleet[] = [];
    for (let fi = 0; fi < 4; fi++) {
      const first = u16(ent, fi * 8);
      const isEnemy = fi === 1 || fi === 3;
      const ships: BattleShip[] = [];
      let sPtr = first;
      let totalCrew = 0;
      let aliveCount = 0;
      const seen = new Set<number>();
      while (sPtr !== 0 && sPtr < 0xfff0 && ships.length < 10 && !seen.has(sPtr)) {
        seen.add(sPtr);
        const r = this.obs.readDgroup(sPtr, 0x16);
        if (r.length < 0x16) break;
        const pos = u16(r, 4);
        const dataPtr = u16(r, 2);
        const srBuf = dataPtr > 0 && dataPtr < 0xfff0 ? this.obs.readDgroup(dataPtr, 9) : new Uint8Array(0);
        const crew = srBuf.length >= 2 ? u16(srBuf, 0) : 0;
        const shipType = srBuf.length >= 8 ? this.readShipType(srBuf[7]) : -1;
        const flags = r[12];
        const isOut = (flags & 0x40) !== 0;
        if (!isOut) {
          totalCrew += crew;
          aliveCount += 1;
        }
        ships.push({
          ptr: sPtr,
          fleetIdx: fi,
          isEnemy,
          isFlagship: ships.length === 0,
          shipType,
          col: pos % 52,
          row: Math.floor(pos / 52),
          pos,
          face: r[10] % 6,
          flags,
          isOut,
          crew,
          durability: srBuf.length >= 3 ? srBuf[2] : 0,
          ammo: u16(r, 0x0e),
          range: r[0x15],
        });
        sPtr = u16(r, 8);
      }
      if (ships.length > 0) fleets.push({ fleetIdx: fi, isEnemy, ships, totalCrew, aliveCount });
    }

    const activeSide = this.obs.readDgroup(0x9bc0, 1)[0] ?? 0;
    const activeShipPtr = u16(this.obs.readDgroup(0x9bc2, 2), 0);
    // DG[0x9BEF] and DG[0x9BF0] are single BYTE variables (0000:A71E / A727 etc.)
    const windowCol = this.obs.readDgroup(0x9bef, 1)[0] ?? 0;
    const windowRow = this.obs.readDgroup(0x9bf0, 1)[0] ?? 0;
    const cursorIdx = u16(this.obs.readDgroup(0xa160, 2), 0);
    const cursorCol = windowCol + (cursorIdx % 13);
    const cursorRow = windowRow + Math.floor(cursorIdx / 13);
    const stepsRaw = this.obs.readDgroup(0x9bee, 1)[0] ?? 0;
    const steps = Math.min(9, stepsRaw);
    const pathBuf = this.obs.readDgroup(0x9bd0, (steps + 1) * 2);
    const path: Array<{ col: number; row: number }> = [];
    for (let i = 0; i <= steps && i * 2 + 1 < pathBuf.length; i++) {
      const p = u16(pathBuf, i * 2);
      if (p < 52 * 40) path.push({ col: p % 52, row: Math.floor(p / 52) });
    }

    const hb = this.obs.readDgroup(0x9c06, 36);
    const hexDirs: Array<[number, number, number]> = [];
    if (hb.length === 36) {
      for (let k = 0; k < 6; k++) hexDirs.push([s16(hb, k * 6), s16(hb, k * 6 + 2), s16(hb, k * 6 + 4)]);
    }

    const cellFlags: BattleCellFlag[] = [];
    const fp = this.obs.readDgroup(0x97d4, 4);
    const exeBase = this.obs.exeBase ?? 0;
    if (fp.length === 4 && exeBase > 0) {
      const farOff = u16(fp, 0);
      const farSeg = u16(fp, 2);
      const dsSeg = exeBase + 0x3815;
      const mapSeg = farSeg || dsSeg;
      const relBase = (mapSeg - dsSeg) * 16 + farOff;
      const dsPhys = dsSeg << 4;
      const winStartRow = Math.max(0, windowRow);
      const winEndRow = Math.min(39, windowRow + 11);
      if (winEndRow >= winStartRow) {
        const firstCell = winStartRow * 52;
        const readLen = (winEndRow - winStartRow + 1) * 52;
        const physStart = dsPhys + relBase + firstCell;
        if (relBase + firstCell >= 0 && physStart >= 0 && physStart + readLen <= 0xa0000) {
          const flagsBuf = this.obs.readDgroup(relBase + firstCell, readLen);
          if (flagsBuf.length === readLen) {
            for (let r = winStartRow; r <= winEndRow; r++) {
              for (let c = Math.max(0, windowCol); c < Math.min(52, windowCol + 13); c++) {
                const fl = flagsBuf[(r - winStartRow) * 52 + c];
                if (fl & 0xd3) cellFlags.push({ col: c, row: r, flag: fl });
              }
            }
          }
        }
      }
    }

    const outcome = this.obs.readDgroup(0x9bfb, 1)[0] ?? 0;
    const promptText = dialogueCopy.lines.join(' ');
    const isGridSelector = !this.menu.open || this.menu.count > 20;
    // Enter immediately on grid selector with highlighted cells. Exit ONLY when the battle command menu
    // (or a small menu_handler menu <=20 items) is back open -- never on transient cellFlags redraw gaps,
    // so selectingGrid stays stable for the whole grid-selection phase (no DOM button churn).
    const backAtCommandMenu = this.menu.open && this.menu.count >= 1 && this.menu.count <= 20;
    if (!this.gridSelStable && isGridSelector && (cellFlags.length > 0 || this.menu.count > 20)) {
      this.gridSelStable = true;
    } else if (this.gridSelStable && backAtCommandMenu) {
      this.gridSelStable = false;
    }
    this.gridSelOffSince = -1;
    const selectingGrid = this.gridSelStable;

    return {
      fleets, activeSide, activeShipPtr, windowCol, windowRow,
      cursorIdx, cursorCol, cursorRow, steps, path, cellFlags, hexDirs,
      outcome, selectingGrid, promptText,
    };
  }

  private readDuel(heroIndex: number, dialogueCopy: DialogueState, now: number): DuelSnapshot | null {
    if (!this.obs || !this.obs.armed) return null;
    const duelBlock = this.obs.readDgroup(0x9d44, 0x14);
    if (duelBlock.length < 0x14) return null;
    const ptrA = u16(duelBlock, 0x00);      // DG[0x9D44]
    const ptrB = u16(duelBlock, 0x02);      // DG[0x9D46]
    const d48 = u16(duelBlock, 0x04);       // DG[0x9D48] (0 or 1 orientation flag)
    const histA = duelBlock[0x06] ?? 0;     // DG[0x9D4A]
    const histB = duelBlock[0x07] ?? 0;     // DG[0x9D4B]
    const turnParity = u16(duelBlock, 0x0a); // DG[0x9D4E]
    const offA = s16(duelBlock, 0x0c);      // DG[0x9D50]
    const hitA = s16(duelBlock, 0x0e);      // DG[0x9D52]
    const offB = s16(duelBlock, 0x10);      // DG[0x9D54]
    const hitB = s16(duelBlock, 0x12);      // DG[0x9D56]
    const gauge = Math.max(0, Math.min(200, this.obs.readDgroup(0x9c2a, 1)[0] ?? 100));

    const heroPtr = 0x12b6 + heroIndex * 50;
    const isAPlayer = ptrA === heroPtr ? true : ptrB === heroPtr ? false : true;
    const pPtr = isAPlayer ? ptrA : ptrB;
    const ePtr = isAPlayer ? ptrB : ptrA;
    const ptrToCharId = (ptr: number, fallback: number): number => {
      if (ptr >= 0x12b6 && ptr < 0x12b6 + 120 * 50 && (ptr - 0x12b6) % 50 === 0) {
        return Math.floor((ptr - 0x12b6) / 50);
      }
      return fallback;
    };
    const playerCharId = ptrToCharId(pPtr, heroIndex);
    const enemyCharId = ptrToCharId(ePtr, -1);

    const playerName = this.readCharFullName(pPtr) || this.readCharName(heroIndex) || '提督';
    const enemyName = this.readCharFullName(ePtr) || '敵方船長';

    // Original HUD (0FEA:15EA) prints left=(g48==0 ? 200-gauge : gauge), right=(g48==0 ? gauge : 200-gauge).
    // Determine which screen side the player occupies from recent draw_portrait positions (self-calibrating).
    let playerOnLeft: boolean | null = null;
    if (this.portraits.left && now - this.portraitSideTime.left < 20000 && this.portraits.left.id === playerCharId) playerOnLeft = true;
    if (this.portraits.right && now - this.portraitSideTime.right < 20000 && this.portraits.right.id === playerCharId) playerOnLeft = false;
    if (playerOnLeft === null) {
      // Fallback: ptrA side matches g48 orientation (verified for g48==0 where ptrA displayed right = gauge)
      playerOnLeft = isAPlayer ? d48 !== 0 : d48 === 0;
    }
    const leftVal = d48 === 0 ? 200 - gauge : gauge;
    const rightVal = d48 === 0 ? gauge : 200 - gauge;
    const playerHp = Math.max(0, Math.min(200, playerOnLeft ? leftVal : rightVal));
    const enemyHp = Math.max(0, Math.min(200, playerOnLeft ? rightVal : leftVal));

    if (this.prevDuelPlayerHp >= 0 && playerHp < this.prevDuelPlayerHp) this.lastDmgPlayer = this.prevDuelPlayerHp - playerHp;
    else if (playerHp >= this.prevDuelPlayerHp) this.lastDmgPlayer = 0;
    if (this.prevDuelEnemyHp >= 0 && enemyHp < this.prevDuelEnemyHp) this.lastDmgEnemy = this.prevDuelEnemyHp - enemyHp;
    else if (enemyHp >= this.prevDuelEnemyHp) this.lastDmgEnemy = 0;
    this.prevDuelPlayerHp = playerHp;
    this.prevDuelEnemyHp = enemyHp;

    // Equipment (0FEA:25F0 verified): slot 0 = ptrA, slot 1 = ptrB at DG[0xA01E + slot*7]; [0]=weapon ID, [1]=armor ID
    const eqBuf = this.obs.readDgroup(0xa01e, 14);
    const pSlot = isAPlayer ? 0 : 1;
    const eSlot = 1 - pSlot;
    const playerWeapon = eqBuf.length >= 14 ? this.readItemName(eqBuf[pSlot * 7]) : '';
    const playerArmor = eqBuf.length >= 14 ? this.readItemName(eqBuf[pSlot * 7 + 1]) : '';
    const enemyWeapon = eqBuf.length >= 14 ? this.readItemName(eqBuf[eSlot * 7]) : '';
    const enemyArmor = eqBuf.length >= 14 ? this.readItemName(eqBuf[eSlot * 7 + 1]) : '';
    // I1 item icons: icon category byte at DG[0x8248 + itemId*20 + 15] (verified 0 mismatches across all 100 items)
    const iconUrl = (itemId: number): string | null => {
      if (!this.obs || itemId < 0 || itemId >= 100) return null;
      return itemIconImageUrl(this.obs.readDgroupU8(0x8248 + itemId * 20 + 15));
    };
    const playerWeaponIcon = iconUrl(eqBuf[pSlot * 7]);
    const playerArmorIcon = iconUrl(eqBuf[pSlot * 7 + 1]);
    const enemyWeaponIcon = iconUrl(eqBuf[eSlot * 7]);
    const enemyArmorIcon = iconUrl(eqBuf[eSlot * 7 + 1]);

    const isPlayerAttacking = ((turnParity + (isAPlayer ? 1 : 0)) & 1) === 0;
    const playerMove = (isAPlayer ? histA : histB) & 3;
    const enemyMove = (isAPlayer ? histB : histA) & 3;
    const playerLunge = isAPlayer ? offA : offB;
    const enemyLunge = isAPlayer ? offB : offA;
    const playerHit = (isAPlayer ? hitA : hitB) < 0;
    const enemyHit = (isAPlayer ? hitB : hitA) < 0;

    return {
      playerName, enemyName, playerCharId, enemyCharId,
      playerWeapon, playerArmor, enemyWeapon, enemyArmor,
      playerWeaponIcon, playerArmorIcon, enemyWeaponIcon, enemyArmorIcon,
      playerHp, enemyHp,
      lastDmgPlayer: this.lastDmgPlayer, lastDmgEnemy: this.lastDmgEnemy,
      isPlayerAttacking, playerMove, enemyMove,
      playerLunge, enemyLunge, playerHit, enemyHit,
      finished: gauge === 0 || gauge >= 200 || dialogueCopy.lines.some((l) => l.includes('擊敗') || l.includes('平手')),
      logLines: dialogueCopy.lines,
    };
  }

  private resolveStoryBackdrop(hud: HudSnapshot, lines: string[]): string {
    const joined = lines.join(' ');
    if (/暴風雨|狂風|大浪|雷電|颶風|海浪/.test(joined)) return 'story_storm_sea';
    if (/遇難|沉船|漂流|擱淺|破船/.test(joined)) return 'story_shipwreck';
    if (/遺跡|神殿|金字塔|遺址|石碑|發現物/.test(joined)) return 'story_discovery_ruins';
    if (/宴會|慶功|乾杯|祝賀|饗宴/.test(joined)) return 'story_banquet';
    if (/國王|陛下|爵位|授勳|敕命|公主|女王|皇帝/.test(joined)) return 'story_royal_audience';
    if (/酒館|酒店|紅鯨亭|酒吧|女老闆|女侍|葡萄酒|乾杯|賭/.test(joined)) return 'tavern';
    if (/造船|船塢|修理船/.test(joined)) return 'shipyard';
    if (/教會|神父|禮拜|祈禱/.test(joined)) return 'church';
    if (/銀行|存款|貸款|借款/.test(joined)) return 'bank';
    if (/旅店|就寢|休息一晚/.test(joined)) return 'inn';
    if (/交易所|市集|買進|賣出|物價/.test(joined)) return 'market';
    if (hud.portIndex === 0xff) return 'event_ocean';
    if (COVERED_FACILITIES.has(this.lastFacility) && (!this.backdropProbe || this.backdropProbe(this.lastFacility))) {
      return this.lastFacility;
    }
    return 'harbor';
  }

  /** Probe installed by main.ts: returns true when oil NumberPadDialog may overlay numericPad (false while quickSupply macro drives). */
  setNumpadOverlayProbe(fn: (() => boolean) | null): void {
    this.numpadOverlayProbe = fn;
  }

  /** UI-only optimistic highlight feedback for InfoViewer row clicks (kernel draw_portrait / glyphs still confirm). */
  noteInfoViewerRowSelected(absRow: number): void {
    if (this.viewerSessionKind !== 'person' && this.viewerSessionKind !== 'ship') return;
    if (!Number.isFinite(absRow) || absRow < 0) return;
    this.viewerOptimistic = { kind: this.viewerSessionKind, row: Math.floor(absRow), at: performance.now() };
  }

  /** Called by InputGate before delivering a page-turn Enter in F1 航海日誌: clears old page rows so new page draws clean. */
  noteVoyageLogRedraw(): void {
    this.voyageLogRedrawAt = performance.now();
    this.clearSubscreenTextCache();
  }

  /** Clear cached screen-character grid (called before page-turn / keypad-clear redraws so stale rows never linger). */
  clearSubscreenTextCache(): void {
    this.screenGrid.clear();
  }

  private dg16(off: number): number {
    if (!this.obs) return 0;
    const b = this.obs.readDgroup(off, 2);
    return b.length >= 2 ? b[0] | (b[1] << 8) : 0;
  }

  private dg32(off: number): number {
    if (!this.obs) return 0;
    const b = this.obs.readDgroup(off, 4);
    return b.length >= 4 ? ((b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0) : 0;
  }

  private recordCharToGrid(x: number, y: number, ch: string, now: number, src: 'text' | 'glyph' = 'glyph'): void {
    if (x < 0 || x >= 640 || y < 0 || y >= 400 || !ch) return;
    const cx = Math.round(x / 8);
    const cy = Math.round(y / 8);
    const key = `${cy}:${cx}`;
    const one = ch[0];
    this.screenGrid.set(key, { x: cx * 8, y: cy * 8, ch: one, at: now, src });
    if (this.screenGrid.size > 8000) {
      for (const [k, v] of this.screenGrid) {
        if (now - v.at > 15000) this.screenGrid.delete(k);
      }
    }
  }

  private recordTextToGrid(txt: string, x: number, y: number, now: number): void {
    if (!txt || x < 0 || y < 0 || x >= 640 || y >= 400) return;
    const lines = txt.split('\n');
    for (let li = 0; li < lines.length; li++) {
      let px = x;
      const py = y + li * 16;
      for (const ch of lines[li]) {
        if (ch === ' ') { px += 8; continue; }
        if (ch === '\r') continue;
        this.recordCharToGrid(px, py, ch, now, 'text');
        px += ch.charCodeAt(0) > 255 ? 16 : 8;
      }
    }
  }

  private formatEntriesOnRow(entries: Array<{ x: number; y: number; ch: string; at: number }>, maxSpaces: number): string {
    const sorted = entries.slice().sort((a, b) => (a.x - b.x) || (a.at - b.at));
    let out = '';
    let prevEnd = -1;
    for (const e of sorted) {
      const col = Math.round(e.x / 8);
      if (prevEnd >= 0 && col < prevEnd) continue; // skip left-over half of previous wide glyph / overdrawn cell
      if (prevEnd >= 0 && col > prevEnd) {
        const spaces = Math.max(1, Math.min(maxSpaces, col - prevEnd));
        out += ' '.repeat(spaces);
      }
      out += e.ch;
      prevEnd = col + (e.ch.charCodeAt(0) > 255 ? 2 : 1);
    }
    return out.trim();
  }

  private readGridLineNearY(targetY: number, minX: number, maxX: number, cutoffAt: number, tolY = 7, maxSpaces = 4): string {
    const hits: Array<{ x: number; y: number; ch: string; at: number }> = [];
    for (const e of this.screenGrid.values()) {
      if (Math.abs(e.y - targetY) <= tolY && e.x >= minX && e.x < maxX && e.at >= cutoffAt) hits.push(e);
    }
    return this.formatEntriesOnRow(hits, maxSpaces);
  }

  private readGridRowsInBand(yMin: number, yMax: number, minX: number, maxX: number, cutoffAt: number, maxSpaces = 6): string[] {
    const all = Array.from(this.screenGrid.values())
      .filter((e) => e.y >= yMin && e.y < yMax && e.x >= minX && e.x < maxX && e.at >= cutoffAt)
      .sort((a, b) => (a.y - b.y) || (a.x - b.x));
    // Greedy y-clustering with <=10px tolerance (merges two-column report lines with slight baseline offset,
    // never merges two separate 16px-pitch text rows).
    const clusters: Array<Array<{ x: number; y: number; ch: string; at: number }>> = [];
    for (const e of all) {
      const last = clusters[clusters.length - 1];
      if (last) {
        const avg = last.reduce((sum, t) => sum + t.y, 0) / last.length;
        if (Math.abs(e.y - avg) <= 10) { last.push(e); continue; }
      }
      clusters.push([e]);
    }
    const rows: Array<{ y: number; text: string }> = [];
    for (const arr of clusters) {
      const avgY = arr.reduce((s, e) => s + e.y, 0) / arr.length;
      let text = this.formatEntriesOnRow(arr, maxSpaces);
      // Strip clock/date fragments that may sit on the same scanline band as a dialog title ('8.10', '14:00 P.M')
      text = text.replace(/\d{1,2}[:：]\d{2}\s*(?:P\.?M\.?|A\.?M\.?)?/gi, ' ').replace(/(?:P\.?M\.?|A\.?M\.?)/gi, ' ');
      text = text.replace(/(?:^|\s)\d{1,2}\.\d{1,2}(?=\s|$)/g, ' ').replace(/\s{2,}/g, (m) => (m.length >= 4 ? m : ' ')).trim();
      if (text && text.length >= 2 && !this.isHudStatusLine(text)) rows.push({ y: avgY, text });
    }
    rows.sort((a, b) => a.y - b.y);
    return rows.map((r) => r.text);
  }

  private ensureIconCaches(now: number): void {
    if (!this.obs || !this.obs.armed) return;
    if (now - this.iconLookupCacheAt < 5000 && this.itemNameIconPairs.length > 0) return;
    this.iconLookupCacheAt = now;
    // 100 equipment/prop items: 20B stride at DGROUP 0x8248 (14B NUL-padded name, iconCat byte at +15)
    const raw = this.obs.readDgroup(0x8248, 100 * 20);
    const pairs: Array<{ name: string; url: string }> = [];
    if (raw.length >= 2000) {
      for (let i = 0; i < 100; i++) {
        const base = i * 20;
        const nameBytes = raw.subarray(base, base + 14);
        const nul = nameBytes.indexOf(0);
        const slice = nul >= 0 ? nameBytes.subarray(0, nul) : nameBytes;
        const name = this.obs.decodeKoeiTw(slice).trim();
        const iconCat = raw[base + 15];
        const url = itemIconImageUrl(iconCat);
        if (name.length >= 2 && url && !/[\[<>\ufffd]/.test(name)) pairs.push({ name, url });
      }
    }
    pairs.sort((a, b) => b.name.length - a.name.length);
    this.itemNameIconPairs = pairs;

    // 25 ship name/type records at DG+0x5892 (22B stride: name at +0..+14, shipType byte at +0x0F)
    const sraw = this.obs.readDgroup(0x5892, 25 * 22);
    const spairs: Array<{ name: string; type: number }> = [];
    if (sraw.length >= 25 * 22) {
      for (let idx = 0; idx < 25; idx++) {
        const rec = sraw.subarray(idx * 22, idx * 22 + 22);
        const nb = rec.subarray(0, 14);
        const nul = nb.indexOf(0);
        const slice = nul >= 0 ? nb.subarray(0, nul) : nb;
        const txt = this.obs.decodeKoeiTw(slice);
        const m = txt.match(/[\u4e00-\u9fff]{2,}/);
        const name = m ? m[0] : '';
        const st = rec[0x0f];
        if (name.length >= 2 && st >= 0 && st <= 24) spairs.push({ name, type: st });
      }
    }
    spairs.sort((a, b) => b.name.length - a.name.length);
    this.shipNameTypePairs = spairs;
  }

  /** Pure display icon chooser for list rows: matches row label text against official names, never affects logic. */
  private matchIconUrlForText(line: string, now: number): string | null {
    const compact = line.replace(/\s+/g, '');
    if (!compact) return null;
    // 1. Trade goods 0..45 (longest official name first)
    for (const g of GOODS_MATCH_ORDER) {
      if (compact.includes(g.name)) return goodsIconImageUrl(g.id);
    }
    // 2. Figureheads (exact short label match so '船長名' or '船長變更' never misfires)
    for (let fid = 1; fid < FIGUREHEAD_NAMES.length; fid++) {
      if (compact === FIGUREHEAD_NAMES[fid]) return figureheadImageUrl(fid);
    }
    // 3. Skills & attributes (exact compact or short row inclusion)
    for (const s of SKILL_MATCH_ORDER) {
      if (compact === s.name || (compact.length <= 10 && compact.includes(s.name))) return skillIconImageUrl(s.idx);
    }
    // 4. Discoveries (official COLONY names -> D1 square art)
    for (const d of DISC_MATCH_ORDER) {
      if (compact.includes(d.name)) {
        const info = discoveryInfo(d.idx);
        if (info?.imageUrl) return info.imageUrl;
      }
    }
    this.ensureIconCaches(now);
    // 5. Equipment / personal item icons (I1 43 icons)
    for (const p of this.itemNameIconPairs) {
      if (compact.includes(p.name.replace(/\s+/g, ''))) return p.url;
    }
    // 6. Ship type cards (S1) for rows containing a ship-class / ship name
    for (const s of this.shipNameTypePairs) {
      if (compact.includes(s.name)) return shipCardImageUrl(s.type);
    }
    return null;
  }

  private listGeom(slot: number): { xStart: number; xMin: number; xMax: number; baseY: number; colWidth: number } {
    const colStart = this.dg16(0x10a8 + 10 * slot);
    const y0 = this.dg16(0x10aa + 10 * slot);
    const colWidth = this.dg16(0x10ac + 10 * slot);
    // Machine-code list_menu layout (0FEA:5C09-5C19): row pixel x = (colStart+1)*8, column stride = colWidth*8,
    // row 0 pixel y = y0 + 0x20. Bounds strictly follow this window so adjacent cards / F1 menus never bleed in.
    const xStart = (colStart + 1) * 8;
    const xMin = Math.max(4, xStart - 6);
    // Real kernel list slots all have colWidth 6..29; guard colWidth<3 (uninitialized) with a wide default span.
    const spanW = colWidth >= 3 ? colWidth * 8 : 260;
    const xMax = Math.min(632, xStart + spanW + 8);
    let baseY = y0 + 0x20;
    if (baseY < 16 || baseY > 380) baseY = 64;
    return { xStart, xMin, xMax, baseY, colWidth };
  }

  private buildListPickerSnapshot(now: number, keeperBlock: number | null): ListPickerSnapshot | null {
    if (!this.obs || !this.obs.armed) return null;
    const listSlot = this.dg16(0xbd94);
    // Preset list slot descriptors at DGROUP 0x10A8 are 10 bytes apart for slots 0..20 (0x00..0x14),
    // including slot 18 (0x12) used by F1 發現物情報 with COLONY.DAT open hook.
    if (listSlot > 20) return null;
    const total = this.dg16(0xbcd2);
    const visCount = this.dg16(0xa158);
    const pageStart = this.dg16(0x10b0 + 10 * listSlot);
    const cur = this.dg16(0xa160);
    if (total < 1 || total > 500 || visCount < 1 || visCount > 20 || pageStart >= total) return null;
    const cutoff = Math.max(0, this.listPageCutoffAt > 0 ? Math.min(this.listPageCutoffAt, this.listEnteredAt - 120) : (this.listEnteredAt - 260));
    const { xMin, xMax, baseY } = this.listGeom(listSlot);
    const rows: ListPickerRow[] = [];
    for (let r = 0; r < visCount; r++) {
      const absIndex = pageStart + r;
      if (absIndex >= total) break;
      const text = this.readGridLineNearY(baseY + 16 * r, xMin, xMax, cutoff, 5, 4);
      rows.push({ absIndex, text, iconUrl: text ? this.matchIconUrlForText(text, now) : null });
    }
    const titleLines = this.readGridRowsInBand(baseY - 34, baseY - 6, xMin, xMax, cutoff, 4)
      .filter((t) => !/^\s*(.)\1{3,}\s*$/.test(t));
    const fallbackTitle = this.scene === 'fleet_menu' ? '艦隊項目' : (this.scene !== '?' && this.scene ? facilityLabel(this.scene) : '選擇項目');
    const title = titleLines.length > 0 && titleLines[0].replace(/\s+/g, '').length >= 1
      ? titleLines.join('  ')
      : (fallbackTitle && fallbackTitle !== 'info_menu' && fallbackTitle !== '?' ? fallbackTitle : '選擇項目');
    return {
      total,
      pageStart,
      visCount,
      cursor: cur,
      selectedAbs: pageStart + cur,
      title,
      rows,
      keeperBlock,
    };
  }

  private buildNumPadSnapshot(now: number, keeperBlock: number | null): NumPadSnapshot {
    const maxVal = this.dg32(0xbaf2);
    const menuLabels = new Set(this.menu.items.map((m) => m.replace(/\s+/g, '')).filter(Boolean));
    const menuCompact = this.menuLoadItems.map((m) => String(m).replace(/\s+/g, '')).filter(Boolean);
    for (const m of menuCompact) menuLabels.add(m);
    const isMenuLabelLine = (line: string): boolean => {
      const parts = line.split(/\s{2,}/).map((t) => t.replace(/\s+/g, '')).filter(Boolean);
      return parts.length > 0 && parts.every((part) => menuLabels.has(part) || /^\d+$/.test(part));
    };
    const promptCutoff = this.numpadEnteredAt > 0 ? Math.max(0, this.numpadEnteredAt - 20000) : Math.max(0, now - 15000);
    const fromGrid = this.readGridRowsInBand(12, 210, 24, 488, promptCutoff, 4)
      .filter((s) => !/^\d+$/.test(s.replace(/\s/g, '')) && !isMenuLabelLine(s));
    const dlgRaw = this.dialogue.rawLines.map((s) => s.trim()).filter((s) => s && !isMenuLabelLine(s) && !/^\d+$/.test(s.replace(/\s/g, ''))).slice(-2);
    const promptLines = fromGrid.length > 0 ? fromGrid.slice(-2) : dlgRaw;
    // Live keypad echo line: pure digits row with most recent glyph redraw (5597 reprints its entry line on each tap).
    let bestEcho = '';
    let bestAt = -1;
    const byY = new Map<number, Array<{ x: number; y: number; ch: string; at: number }>>();
    for (const e of this.screenGrid.values()) {
      if (e.at < now - 3500) continue;
      const bk = Math.round(e.y / 8);
      const arr = byY.get(bk);
      if (arr) arr.push(e);
      else byY.set(bk, [e]);
    }
    for (const arr of byY.values()) {
      const xs = arr.map((e) => e.x);
      const span = xs.length ? Math.max(...xs) - Math.min(...xs) : 999;
      if (span > 96) continue; // exclude sparse 3-column keypad button rows (1 2 3); entry echo is a compact run
      const txt = this.formatEntriesOnRow(arr, 1).replace(/\s+/g, '');
      if (!/^\d{1,10}$/.test(txt)) continue;
      const mx = arr.reduce((m, e) => Math.max(m, e.at), 0);
      if (mx > bestAt) { bestAt = mx; bestEcho = txt; }
    }
    const npCtx = this.buildNumPadContext();
    return {
      max: maxVal, min: this.readNumPadMinCached(now, maxVal), echo: bestEcho, promptLines, keeperBlock,
      contextLabel: npCtx.contextLabel, contextUnitPrice: npCtx.contextUnitPrice, haggleCounterOffer: npCtx.haggleCounterOffer,
    };
  }

  private numPadMinCache = { v: 0, at: -1 };
  private readNumPadMinCached(now: number, maxVal: number): number {
    if (now - this.numPadMinCache.at < 250) return this.numPadMinCache.v;
    this.numPadMinCache.at = now;
    const r = this.obs?.readNumberPadRange?.() ?? null;
    if (r && r.min >= 0 && r.min <= r.max && r.max === maxVal) this.numPadMinCache.v = r.min;
    return this.numPadMinCache.v;
  }

  readonly marketLedger = new TradeLedger();
  private buyGridHoldUntil = 0;
  private sellGridHoldUntil = 0;
  private lastStableBuyGoods: Array<{ index: number; slotIdx: number; goodsId: number }> = [];
  private lastSellRowsParsed: Array<{ cargoSlot: number; goodsId: number; name: string; qty: number; price: number }> = [];
  private mlTaxFree: boolean | null = null;
  private mlTaxFreePort = -1;
  private mlFlavor: { text: string; mood: 'cheap' | 'fair' | 'high'; at: number } | null = null;
  private mlHaggleCounter: number | null = null;
  private portPriceCache = new Map<string, { buy?: number; sell?: number; buyDate?: string; sellDate?: string }>();
  private tradeIntelSlowCache = { at: 0, portId: -1, dateText: '', val: null as TradeIntelSnapshot | null };
  private portNameReadCache = new Map<number, string>();
  private lastSyncStamp: string | null = null;
  private tradeWatch = { at: 0, portId: -1, inBuy: false, inSell: false, money: 0, held: new Map<number, number>() };
  private lastGridSnapForPriceHarvest: GridPickerSnapshot | null = null;

  private readMarketLiveSafe(): ReturnType<Observer['readMarketLive']> | null {
    try {
      if (!this.obs || !this.obs.armed || typeof this.obs.readMarketLive !== 'function') return null;
      return this.obs.readMarketLive();
    } catch { return null; }
  }

  private catThresholdsLive(): number[] {
    const b = this.obs ? this.obs.readDgroup(0x784, 10) : new Uint8Array(0);
    if (b.length === 10 && b[9] === 46 && b[0] >= 4) return Array.from(b);
    return Array.from(DEFAULT_CAT_THRESHOLDS);
  }

  private gameDateText(): string {
    if (!this.obs) return '';
    return `${this.dgU8At(0x532) + 1501}/${this.dgU8At(0x533) + 1}/${this.dgU8At(0x534) + 1}`;
  }

  private readPortNameById(pid: number): string {
    const cached = this.portNameReadCache.get(pid);
    if (cached) return cached;
    if (!this.obs || pid < 0 || pid >= 130) return `港口${pid}`;
    const pn = this.obs.readDgroup(0x5f54 + 22 * pid, 22);
    const nm = pn.length >= 19 ? this.obs.decodeKoeiTw(pn.subarray(4, 19)).replace(/\u0000.*$/s, '').trim() : '';
    const out = nm || `港${pid}`;
    this.portNameReadCache.set(pid, out);
    return out;
  }

  readHeldGoodsTotals(): Map<number, number> {
    const out = new Map<number, number>();
    if (!this.obs || !this.obs.armed) return out;
    const fpB = this.obs.readDgroup(0xc2d4, 2);
    const fleetPtr = fpB.length === 2 ? (fpB[0] | (fpB[1] << 8)) : 0x2e76;
    const basePtr = fleetPtr >= 0x2e76 && fleetPtr < 0x2e76 + 133 * 70 ? fleetPtr : 0x2e76;
    const shipArea = this.obs.readDgroup(basePtr + 0x2b, 10 * 9);
    if (shipArea.length < 90) return out;
    for (let i = 0; i < 10; i++) {
      if ((shipArea[i * 9 + 8] & 0x30) !== 0x10) continue;
      const fr = this.obs.readDgroup(0x52d4 + i * 30, 30);
      if (fr.length < 30) continue;
      for (let k = 0; k < 5; k++) {
        const gid = fr[0x16 + k];
        if (gid === 0xff || gid >= 0x80) continue;
        const q = fr[0x0c + 2 * k] | (fr[0x0d + 2 * k] << 8);
        out.set(gid, (out.get(gid) || 0) + q);
      }
    }
    return out;
  }

  /**
   * Read kernel's own 5412 (物價 category detail) printed 2-column price table from screenGrid.
   * Exact layout from 1FD9:5412 assembly: set_cursor(x_charcol = (si%2)*23 + 14, y_px = floor(si/2)*24 + 168).
   * name '%-10s' = 80px at xBase; 賣價 (shop sells to player) 40px at xBase+80; 買價 (player sell price, 4EF8 always numeric)
   * after that at xBase+120. Pure screen observation — never computes a price via formula.
   */
  scrapeMarketCategoryPrices(cat: number, minAt = 0, srcArr?: Array<{ x: number; y: number; ch: string; at: number }>): Array<{ goodsId: number; name: string; buyPrice: number | null; sellPrice: number | null }> {
    if (cat < 0 || cat > 9) return [];
    const thr = this.catThresholdsLive();
    const startG = cat === 0 ? 0 : thr[cat - 1];
    const endG = thr[cat];
    const countInCat = Math.max(0, Math.min(12, endG - startG));
    const all = srcArr || Array.from(this.screenGrid.values());
    const out: Array<{ goodsId: number; name: string; buyPrice: number | null; sellPrice: number | null }> = [];
    for (let si = 0; si < countInCat; si++) {
      const sy = 168 + 24 * Math.floor(si / 2);
      const xBase = si % 2 === 0 ? 112 : 296;
      const names: Array<{ x: number; y: number; ch: string; at: number }> = [];
      const bChars: Array<{ x: number; ch: string }> = [];
      const sChars: Array<{ x: number; ch: string }> = [];
      for (const e of all) {
        if (Math.abs(e.y - sy) > 4 || e.at < minAt) continue;
        if (e.x >= xBase - 2 && e.x < xBase + 80) names.push(e);
        else if (e.x >= xBase + 80 && e.x < xBase + 120) bChars.push({ x: e.x, ch: e.ch });
        else if (e.x >= xBase + 120 && e.x < xBase + 176) sChars.push({ x: e.x, ch: e.ch });
      }
      const name = this.formatEntriesOnRow(names, 1).replace(/\s+/g, '');
      bChars.sort((a, b) => a.x - b.x);
      sChars.sort((a, b) => a.x - b.x);
      const bTxt = bChars.map((c) => c.ch).join('').replace(/\s+/g, '');
      const sTxt = sChars.map((c) => c.ch).join('').replace(/\s+/g, '');
      const buyPrice = bTxt.includes('-') || bTxt === '' ? null : (/^\d{1,7}$/.test(bTxt) ? Number(bTxt) : null);
      const sellPrice = /^\d{1,7}$/.test(sTxt) ? Number(sTxt) : null;
      out.push({ goodsId: startG + si, name, buyPrice, sellPrice });
    }
    return out;
  }

  isPlausibleCategoryScrape(cat: number, rows: Array<{ goodsId: number; name: string; sellPrice: number | null }>): boolean {
    void cat;
    if (rows.length < 2) return false;
    let sellOk = 0, nameOk = 0;
    for (const r of rows) {
      if (r.sellPrice !== null) sellOk++;
      const exp = goodsNameOfficial(r.goodsId).replace(/蔻/g, '');
      const nm = r.name.replace(/踧/g, '').replace(/蔻/g, '');
      if (nm.length >= 2 && (nm.startsWith(exp.slice(0, 2)) || exp.startsWith(nm.slice(0, 2)) || nm.includes(exp.slice(0, 1)))) nameOk++;
    }
    return sellOk === rows.length && nameOk >= Math.ceil(rows.length * 0.7);
  }

  private buildNumPadContext(): { contextLabel: string | null; contextUnitPrice: number | null; haggleCounterOffer: number | null } {
    const ml = this.readMarketLiveSafe();
    if (!ml) return { contextLabel: null, contextUnitPrice: null, haggleCounterOffer: this.mlHaggleCounter };
    if (ml.haggleNumpadLive) {
      if (ml.haggleCounterBoxLive) this.captureHaggleCounterText();
      return { contextLabel: '議價出價（金幣單價）', contextUnitPrice: null, haggleCounterOffer: this.mlHaggleCounter };
    }
    if (ml.buyQtyNumpadLive && ml.buyCommitGoodsId !== null) {
      const g = ml.buyCommitGoodsId;
      const shipPart = ml.buyCommitShipSlot !== null ? ` · 船 #${ml.buyCommitShipSlot + 1}` : '';
      return { contextLabel: `買進裝船 · ${goodsNameOfficial(g)}${shipPart}`, contextUnitPrice: ml.buyCommitUnitPrice, haggleCounterOffer: null };
    }
    if (ml.sellQtyNumpadLive && ml.sellCargoSlot !== null) {
      const slot = ml.sellCargoSlot;
      const row = this.lastSellRowsParsed.find((r) => r.cargoSlot === slot);
      if (row) return { contextLabel: `賣出回款 · ${row.name}`, contextUnitPrice: row.price, haggleCounterOffer: null };
      return { contextLabel: '賣出數量（單價由內核結算）', contextUnitPrice: null, haggleCounterOffer: null };
    }
    return { contextLabel: null, contextUnitPrice: null, haggleCounterOffer: this.mlHaggleCounter };
  }

  private captureHaggleCounterText(): void {
    const txt = this.dialogue.lines.join(' ');
    const m = txt.match(/(\d+)\s*枚金幣/);
    if (m) {
      const v = Number(m[1]);
      if (Number.isFinite(v) && v >= 0 && v < 100000000) { this.mlHaggleCounter = v; return; }
    }
    const rows = this.readGridRowsInBand(24, 210, 120, 520, 0, 4).join(' ');
    const m2 = rows.match(/(\d+)\s*枚金幣/);
    if (m2) this.mlHaggleCounter = Number(m2[1]);
  }

  private buildMarketTradeUi(now: number, dialogueLines: string[]): MarketTradeUiSnapshot | null {
    const ml = this.readMarketLiveSafe();
    if (!ml) return null;
    const portId = this.dgU8At(0xcae);
    if (ml.taxBoxLive) {
      const t = [...dialogueLines, ...this.buildBoxLinesFromGlyphs(now)].join(' ') || this.readGridRowsInBand(0, 400, 64, 600, 0, 4).join(' ');
      if (t.includes('購買稅') && (t.includes('沒有免稅') || t.includes('2 0') || t.includes('20'))) { this.mlTaxFree = false; this.mlTaxFreePort = portId; }
      else if (t.includes('免稅證') && !t.includes('沒有免稅')) { this.mlTaxFree = true; this.mlTaxFreePort = portId; }
    }
    if (ml.flavorBoxLive) {
      const t = ([...dialogueLines, ...this.buildBoxLinesFromGlyphs(now)].join(' ') || this.readGridRowsInBand(0, 400, 64, 600, 0, 4).join(' ')).trim();
      if (t.includes('便宜') || t.includes('貴了點') || t.includes('這個價還可以')) {
        const mood: 'cheap' | 'fair' | 'high' = t.includes('便宜') ? 'cheap' : (t.includes('貴了點') ? 'high' : 'fair');
        const shortT = t.includes('便宜') ? '便宜，快買吧' : (t.includes('貴了點') ? '價錢貴了點' : '這個價還可以');
        this.mlFlavor = { text: shortT, mood, at: now };
      }
    }
    if (!ml.inBuy4AEA) this.mlFlavor = null;
    if (ml.haggleCounterBoxLive) this.captureHaggleCounterText();
    if (!ml.inHaggle) this.mlHaggleCounter = null;
    if (!ml.inSell502F) this.lastSellRowsParsed = [];

    let quoteUnitPrice: number | null = null;
    if (ml.quoteLive) {
      const qtxt = dialogueLines.join(' ');
      const m = qtxt.match(/價錢是\s*(\d+)\s*枚金幣/) || qtxt.match(/(\d+)\s*枚金幣/);
      if (m) quoteUnitPrice = Number(m[1]);
    }

    // Bridge microsecond ISR stack switches where readMarketLive transiently reports empty (ss !== gameSs).
    // Hold only while still inside buy/sell grid scope (never over quote / ship list / numpad / haggle / price list / opposite grid),
    // so GridPicker docking class and #market-buy-side DOM node never flicker/unmount for a single sample frame.
    const wNow = Date.now();
    if (ml.buyGridLive) this.buyGridHoldUntil = wNow + 600;
    if (ml.sellGoodsGridLive) this.sellGridHoldUntil = wNow + 600;
    const buyGridStable = ml.buyGridLive || (wNow < this.buyGridHoldUntil
      && !ml.quoteLive && !ml.inHaggle && !ml.priceListLive && !ml.buyShipListLive && !ml.buyQtyNumpadLive && !ml.sellGoodsGridLive && !ml.sellQtyNumpadLive && !ml.sellShipListLive);
    const sellGridStable = ml.sellGoodsGridLive || (wNow < this.sellGridHoldUntil
      && !ml.sellQtyNumpadLive && !ml.sellShipListLive && !ml.quoteLive && !ml.buyGridLive);
    if (buyGridStable && ml.buyRows.length > 0) {
      this.lastStableBuyGoods = ml.buyRows.map((r) => ({ index: r.index, slotIdx: r.slotIdx, goodsId: r.goodsType }));
    } else if (!buyGridStable) {
      this.lastStableBuyGoods = [];
    }
    const buyGoods = buyGridStable && this.lastStableBuyGoods.length > 0
      ? this.lastStableBuyGoods
      : ml.buyRows.map((r) => ({ index: r.index, slotIdx: r.slotIdx, goodsId: r.goodsType }));
    return {
      inBuyScope: ml.inBuy4AEA || buyGridStable,
      buyGridActive: buyGridStable,
      buyGoods,
      quoteLive: ml.quoteLive,
      quoteGoodsId: ml.quoteGoodsId,
      quoteUnitPrice,
      merchantFlavorText: this.mlFlavor ? this.mlFlavor.text : null,
      merchantFlavorMood: this.mlFlavor ? this.mlFlavor.mood : null,
      taxFree: this.mlTaxFree,
      taxBoxLive: ml.taxBoxLive,
      flavorBoxLive: ml.flavorBoxLive,
      buyShipListLive: ml.buyShipListLive,
      buyQtyLive: ml.buyQtyNumpadLive,
      inHaggle: ml.inHaggle,
      haggleNumpadLive: ml.haggleNumpadLive,
      haggleCounterOffer: this.mlHaggleCounter,
      haggleCounterBoxLive: ml.haggleCounterBoxLive,
      inSellScope: ml.inSell502F,
      sellShipListLive: ml.sellShipListLive,
      sellGoodsGridLive: sellGridStable,
      sellQtyLive: ml.sellQtyNumpadLive,
      sellCargoSlot: ml.sellCargoSlot,
      priceListLive: ml.priceListLive,
    };
  }

  private recordPortObservedPrice(portId: number, goodsId: number, kind: 'buy' | 'sell', price: number, dateText: string): void {
    if (price < 0 || price > 10000000 || portId < 0 || portId >= 130) return;
    const key = `${portId}:${goodsId}`;
    const prev = this.portPriceCache.get(key) || {};
    if (kind === 'buy') prev.buy = Math.round(price); else prev.sell = Math.round(price);
    if (kind === 'buy') prev.buyDate = dateText; else prev.sellDate = dateText;
    this.portPriceCache.set(key, prev);
    this.marketLedger.recordPrice(goodsId, portId, kind, Math.round(price), dateText);
  }

  private sampleTradeTransactionWatch(now: number, hud: HudSnapshot, ml: ReturnType<Observer['readMarketLive']> | null): void {
    if (!ml) return;
    const inBuy = ml.inBuy4AEA, inSell = ml.inSell502F;
    if (now - this.tradeWatch.at < 260) return;
    const w = this.tradeWatch;
    if (!inBuy && !inSell) {
      if (w.inBuy || w.inSell) { w.inBuy = false; w.inSell = false; w.held = new Map(); }
      w.at = now;
      return;
    }
    const money = this.dg32(0x12ae);
    const held = this.readHeldGoodsTotals();
    if (w.at > 0 && w.portId === hud.portIndex && (w.inBuy || w.inSell)) {
      const changed: Array<{ g: number; dq: number }> = [];
      const keys = new Set<number>([...w.held.keys(), ...held.keys()]);
      for (const g of keys) {
        const dq = (held.get(g) || 0) - (w.held.get(g) || 0);
        if (dq !== 0) changed.push({ g, dq });
      }
      const dt = this.gameDateText();
      if (inBuy && money < w.money && changed.length === 1 && changed[0].dq > 0) {
        const { g, dq } = changed[0];
        const spent = w.money - money;
        this.marketLedger.recordBuyCost(g, dq, spent, dt);
      } else if (inSell && money > w.money && changed.length === 1 && changed[0].dq < 0) {
        const { g, dq } = changed[0];
        const qty = -dq, earned = money - w.money;
        if (qty > 0 && earned >= 0) this.recordPortObservedPrice(hud.portIndex, g, 'sell', Math.round(earned / qty), dt);
      }
    }
    w.at = now; w.portId = hud.portIndex; w.inBuy = inBuy; w.inSell = inSell; w.money = money; w.held = held;
  }

  private buildTradeIntelSnapshot(now: number, hud: HudSnapshot, ml: ReturnType<Observer['readMarketLive']> | null): TradeIntelSnapshot | null {
    if (!this.obs || !this.obs.armed || hud.portIndex < 0 || hud.portIndex >= 100) return null;
    this.marketLedger.setScope(hud.heroIndex, hud.heroName);
    const portId = hud.portIndex;
    const dateText = this.gameDateText() || `${hud.year}/${hud.month}/${hud.day}`;

    if (ml?.priceListLive) {
      const sgArr = Array.from(this.screenGrid.values());
      for (let cat = 0; cat < 10; cat++) {
        const rows = this.scrapeMarketCategoryPrices(cat, 0, sgArr);
        if (this.isPlausibleCategoryScrape(cat, rows)) {
          for (const r of rows) {
            if (r.sellPrice !== null) this.recordPortObservedPrice(portId, r.goodsId, 'sell', r.sellPrice, dateText);
            if (r.buyPrice !== null) this.recordPortObservedPrice(portId, r.goodsId, 'buy', r.buyPrice, dateText);
          }
        }
      }
    }
    if (ml?.buyGridLive && this.lastGridSnapForPriceHarvest && this.lastGridSnapForPriceHarvest.title.includes('市集買進')) {
      for (const c of this.lastGridSnapForPriceHarvest.cells) {
        if (c.goodsId !== undefined && c.price !== undefined) this.recordPortObservedPrice(portId, c.goodsId, 'buy', c.price, dateText);
      }
    }
    if (ml?.sellGoodsGridLive) {
      for (const r of this.lastSellRowsParsed) this.recordPortObservedPrice(portId, r.goodsId, 'sell', r.price, dateText);
    }
    this.sampleTradeTransactionWatch(now, hud, ml);

    const cached = this.tradeIntelSlowCache;
    if (cached.val && cached.portId === portId && now - cached.at < 300 && cached.dateText === dateText) return cached.val;

    const pr = this.obs.readDgroup(0x6a80 + portId * 37, 37);
    if (pr.length < 37) return cached.val;
    const catLevels: number[] = [];
    for (let i = 0; i < 10; i++) catLevels.push(pr[0x0e + i] + 50);
    const specRaw = pr[0x1a];
    const specId = specRaw < 46 ? specRaw : null;
    const thr = this.catThresholdsLive();

    const held = this.readHeldGoodsTotals();
    const rows: TradeIntelRow[] = [];
    for (let g = 0; g < 46; g++) {
      const cat = categoryOfGoodsId(g, thr);
      const key = `${portId}:${g}`;
      const sess = this.portPriceCache.get(key);
      const led = this.marketLedger.observedAt(g, portId);
      const buyPrice = sess?.buy ?? led?.buy ?? null;
      const sellPrice = sess?.sell ?? led?.sell ?? null;
      const bestSellArr = this.marketLedger.observedSellPorts(g, portId);
      const bestS = bestSellArr.length > 0 ? bestSellArr[0] : null;
      rows.push({
        goodsId: g,
        name: goodsNameOfficial(g),
        iconUrl: goodsIconImageUrl(g),
        cat, catName: MARKET_CAT_NAMES[cat] ?? '', catLevel: catLevels[cat] ?? 100,
        isSpecialty: specId === g,
        heldQty: held.get(g) || 0,
        buyPrice, sellPrice,
        buyDate: sess?.buyDate ?? led?.buyDate ?? null,
        sellDate: sess?.sellDate ?? led?.sellDate ?? null,
        avgCost: this.marketLedger.avgCostOf(g),
        bestObsSellPrice: bestS ? bestS.price : null,
        bestObsSellPortId: bestS ? bestS.portId : null,
        bestObsSellPortName: bestS ? this.readPortNameById(bestS.portId) : null,
        bestObsSellDate: bestS ? bestS.date : null,
      });
    }
    const snapOut: TradeIntelSnapshot = {
      portId, portName: hud.portName, dateText: dateText,
      catLevels, catNames: MARKET_CAT_NAMES.slice() as string[],
      specialtyGoodsId: specId, specialtyName: specId !== null ? goodsNameOfficial(specId) : null,
      rows, syncStamp: this.lastSyncStamp,
      ledgerHeroName: hud.heroName,
    };
    this.tradeIntelSlowCache = { at: now, portId, dateText: dateText, val: snapOut };
    return snapOut;
  }

  /** Immediate sticky hint capture (bypasses 45ms snapshot cache) so auto-fold never closes before harvesting text. */
  captureMarketHintsNow(): void {
    this.buildMarketTradeUi(performance.now(), this.dialogue.lines);
  }

  ingestSyncedMarketPrices(portId: number, rows: Array<{ goodsId: number; buyPrice: number | null; sellPrice: number | null }>, dateText: string): void {
    for (const r of rows) {
      if (r.sellPrice !== null) this.recordPortObservedPrice(portId, r.goodsId, 'sell', r.sellPrice, dateText);
      if (r.buyPrice !== null) this.recordPortObservedPrice(portId, r.goodsId, 'buy', r.buyPrice, dateText);
    }
    this.tradeIntelSlowCache.at = 0;
    try { this.marketLedger.flushNow(); } catch { /* ignore */ }
  }

  /** Cross-port category levels over DISCOVERED ports only (+0x15 bit 0x10): raw port_record bytes, zero pricing formula. */
  readDiscoveredCrossCategory(cat: number): Array<{ portId: number; name: string; level: number; specGoodsId: number | null; specInCat: boolean; pnFlag: number }> {
    const out: Array<{ portId: number; name: string; level: number; specGoodsId: number | null; specInCat: boolean; pnFlag: number }> = [];
    if (!this.obs || !this.obs.armed || cat < 0 || cat > 9) return out;
    const pn = this.obs.readDgroup(0x5f54, 130 * 22);
    const prAll = this.obs.readDgroup(0x6a80, 100 * 37);
    if (pn.length < 130 * 22 || prAll.length < 100 * 37) return out;
    const thr = this.catThresholdsLive();
    const curPort = this.dgU8At(0xcae);
    for (let i = 0; i < 100; i++) {
      const flag = pn[i * 22 + 0x15];
      if ((flag & 0x10) === 0) continue; // discovered ports only
      const lvl = prAll[i * 37 + 0x0e + cat] + 50;
      const sp = prAll[i * 37 + 0x1a];
      const specGoodsId = sp < 46 ? sp : null;
      const specInCat = specGoodsId !== null && categoryOfGoodsId(specGoodsId, thr) === cat;
      out.push({
        portId: i,
        name: this.readPortNameById(i),
        level: lvl,
        specGoodsId,
        specInCat,
        pnFlag: (i === curPort ? 1 : 0) | ((flag & 0x40) ? 2 : 0),
      });
    }
    return out;
  }

  private knownPortNamesCache: string[] | null = null;
  /** Official names of all port_name_record entries (0..129) for pure string highlight in 见闻录/Backlog UI. */
  getKnownPortNames(): string[] {
    if (this.knownPortNamesCache) return this.knownPortNamesCache;
    if (!this.obs || !this.obs.armed) return [];
    const pn = this.obs.readDgroup(0x5f54, 130 * 22);
    if (pn.length < 130 * 22) return [];
    const out: string[] = [];
    for (let i = 0; i < 130; i++) {
      const nm = this.obs.decodeKoeiTw(pn.subarray(i * 22 + 4, i * 22 + 19)).replace(/\u0000.*$/s, '').trim();
      if (nm && nm.replace(/\s+/g, '').length >= 2) out.push(nm);
    }
    this.knownPortNamesCache = out;
    return out;
  }

  noteMarketSyncStamp(label: string): void {
    this.lastSyncStamp = label;
    this.tradeIntelSlowCache.at = 0;
  }

  invalidateTradeIntelCache(): void {
    this.tradeIntelSlowCache.at = 0;
  }

  private buildGridPickerSnapshot(now: number, keeperBlock: number | null, stack: Array<[number, number]>): GridPickerSnapshot | null {
    if (!this.obs || !this.obs.armed) return null;
    const count = this.dg16(0xa158);
    const curRaw = this.dg16(0xa160);
    if (count < 1 || count > 64) return null;
    const cur = curRaw < count ? curRaw : 0;
    const escAllowed = this.dg16(0xa152) !== 0;

    // Market 買進 goods selector (1FD9:4AEA -> lcall character_select at 1FD9:4D2F -> '1FD9:4D34', P=2 cols, ESC allowed).
    // Label/price text comes ONLY from kernel's own printed screen glyphs (screenGrid clustered to each 0xBDCC item rect
    // by nearest rect center — never computes or guesses any price in TS). Icon uses goodsType (icon only).
    if (count >= 1 && count <= 20 && GameModel.inStack(stack, 0x1fd9, 0x4d34, 0x4d35, 24)) {
      const rb = this.obs.readDgroup(0xbdcc, count * 8);
      const rs = rb.length >= count * 8
        ? Array.from({ length: count }, (_, i) => {
            const b = i * 8;
            return { x0: rb[b] | (rb[b + 1] << 8), x1: rb[b + 2] | (rb[b + 3] << 8), y0: rb[b + 4] | (rb[b + 5] << 8), y1: rb[b + 6] | (rb[b + 7] << 8) };
          })
        : Array.from({ length: count }, (_, i) => ({ x0: 128 + (i & 1) * 176, x1: 256 + (i & 1) * 176, y0: 168 + (i >> 1) * 24, y1: 184 + (i >> 1) * 24 }));
      const all = Array.from(this.screenGrid.values());
      let buyRows = this.obs.readMarketBuyGoodsLive?.() ?? null;
      // Bridge microsecond ISR stack switches (ss !== gameSs makes readMarketBuyGoodsLive null for one sample):
      // reuse last verified goods-id list for same port & same item count for up to 3s wall time (never prices).
      const wpId = this.dgU8At(0xcae);
      const wNow = Date.now();
      if (buyRows && buyRows.length === count) {
        this.lastBuyGoodsLiveCache = { count, portId: wpId, rows: buyRows, wallAt: wNow };
      } else if (this.lastBuyGoodsLiveCache.count === count && this.lastBuyGoodsLiveCache.portId === wpId
        && wNow - this.lastBuyGoodsLiveCache.wallAt < 3000 && this.lastBuyGoodsLiveCache.rows.length === count) {
        buyRows = this.lastBuyGoodsLiveCache.rows;
      }
      const disMask = this.dg16(0xa14c);
      const cells: GridPickerCell[] = [];
      for (let i = 0; i < count; i++) {
        const r = rs[i];
        const x0 = Math.max(0, r.x0 - 8);
        let x1 = Math.min(640, r.x1 + 8);
        for (let j = 0; j < count; j++) {
          if (j === i) continue;
          const o = rs[j];
          if (Math.abs((o.y0 + o.y1) - (r.y0 + r.y1)) <= 8 && o.x0 > r.x0) x1 = Math.min(x1, o.x0 - 2);
        }
        const myCy = (r.y0 + r.y1) * 0.5;
        const ents = all.filter((e) => {
          if (e.x < x0 || e.x >= x1 || Math.abs(e.y - myCy) > 15) return false;
          for (let j = 0; j < count; j++) {
            if (j === i) continue;
            const oCy = (rs[j].y0 + rs[j].y1) * 0.5;
            if (Math.abs(e.y - oCy) < Math.abs(e.y - myCy)) return false;
          }
          return true;
        });
        let txt = ents.length ? this.formatEntriesOnRow(ents, 3).replace(/\s+/g, ' ').trim() : '';
        if (txt.length >= 2) this.marketBuyTextCache.set(i, { text: txt, at: now });
        else {
          const prev = this.marketBuyTextCache.get(i);
          if (prev && now - prev.at < 4000) txt = prev.text;
        }
        const gt = buyRows && buyRows.length === count ? buyRows[i].goodsType : -1;
        let iconUrl = txt ? this.matchIconUrlForText(txt, now) : null;
        if (gt >= 0) {
          if (gt < 46) iconUrl = goodsIconImageUrl(gt);
          else if (gt === 0x80) iconUrl = supplyIconImageUrl('water');
          else if (gt === 0x81) iconUrl = supplyIconImageUrl('food');
          else if (gt === 0x82) iconUrl = supplyIconImageUrl('material');
          else if (gt === 0x83) iconUrl = supplyIconImageUrl('ammo');
        }
        const pm = txt ? txt.match(/(\d+)\s*$/) : null;
        cells.push({
          index: i, text: txt || `商品 ${i + 1}`, iconUrl, disabled: i < 16 && (disMask & (1 << i)) !== 0,
          goodsId: gt >= 0 && gt < 46 ? gt : undefined,
          price: pm ? Number(pm[1]) : undefined,
          slotIdx: buyRows && buyRows.length === count ? buyRows[i].slotIdx : undefined,
        });
      }
      return {
        count, cols: 2, cursor: cur, title: '市集買進 · 選擇商品',
        cells, keeperBlock, escAllowed: true, escLabel: '返回市集 [ESC]',
        subtitle: '名稱與價格均直接讀自原版畫面顯示；點擊商品由原版核對金錢並進入報價（可議價）與裝船數量流程。',
      };
    }

    // Market 賣出 held-goods list (1FD9:4F5A -> lcall character_select at 1FD9:5024 -> '1FD9:5029', DL=1 P=1, BL=1 ESC):
    // format '%10s   %5d %5d' = goods name, cargo qty, unit price at rects x=0xB8..0x178, y=0xA0+24*i. Labels via nearest row.
    if (count >= 1 && count <= 9 && GameModel.inStack(stack, 0x1fd9, 0x5029, 0x502a, 24)) {
      const rb = this.obs.readDgroup(0xbdcc, count * 8);
      if (rb.length >= count * 8) {
        const rs = Array.from({ length: count }, (_, i) => {
          const b = i * 8;
          return { x0: rb[b] | (rb[b + 1] << 8), x1: rb[b + 2] | (rb[b + 3] << 8), y0: rb[b + 4] | (rb[b + 5] << 8), y1: rb[b + 6] | (rb[b + 7] << 8) };
        });
        const all = Array.from(this.screenGrid.values());
        const cells: GridPickerCell[] = [];
        const parsedSellRows: Array<{ cargoSlot: number; goodsId: number; name: string; qty: number; price: number }> = [];
        for (let i = 0; i < count; i++) {
          const r = rs[i];
          const x0 = r.x0 >= 0 && r.x0 < r.x1 ? Math.max(0, r.x0 - 6) : 170;
          const x1 = r.x1 <= 640 && r.x1 > r.x0 ? Math.min(640, r.x1 + 16) : 392;
          const ents = all.filter((e) => {
            if (e.x < x0 || e.x >= x1 || e.y < r.y0 - 14 || e.y >= r.y1 + 14) return false;
            const myDist = Math.abs(e.y - (r.y0 + 4));
            for (let j = 0; j < count; j++) {
              if (j === i) continue;
              if (Math.abs(e.y - (rs[j].y0 + 4)) < myDist) return false;
            }
            return true;
          });
          const raw = ents.length ? this.formatEntriesOnRow(ents, 2).trim() : '';
          const clean = raw.replace(/\u001b/g, '').replace(/C[0-9A-F]/g, '').replace(/\s{2,}/g, '  ').trim();
          const txt = clean || `船上商品 ${i + 1}`;
          const matchTxt = clean.replace(/\s+/g, '').replace(/踧/g, '蔻');
          let goodsId = -1;
          for (let g = 0; g < 46; g++) {
            const nm = GOODS_ICON_NAMES[g];
            if (nm && matchTxt.includes(nm)) { if (goodsId < 0 || nm.length > GOODS_ICON_NAMES[goodsId].length) goodsId = g; }
          }
          const nums = clean.match(/\d+/g) || [];
          const qty = nums.length >= 2 ? Number(nums[nums.length - 2]) : undefined;
          const unitP = nums.length >= 1 ? Number(nums[nums.length - 1]) : undefined;
          const cargoSlot = this.dg16(0x538 + 2 * i);
          cells.push({ index: i, text: txt, iconUrl: goodsId >= 0 ? goodsIconImageUrl(goodsId) : this.matchIconUrlForText(txt, now), disabled: false, goodsId: goodsId >= 0 ? goodsId : undefined, price: unitP, qty, cargoSlot });
          if (goodsId >= 0 && unitP !== undefined) {
            parsedSellRows.push({ cargoSlot, goodsId, name: GOODS_ICON_NAMES[goodsId], qty: qty ?? 0, price: unitP });
          }
        }
        this.lastSellRowsParsed = parsedSellRows;
        return {
          count, cols: 1, cursor: cur, title: '市集賣出 · 選擇船上商品',
          cells, keeperBlock, escAllowed: true, escLabel: '返回選船 [ESC]',
          subtitle: '每行顯示原版「商品名 · 積載量 · 價格」；點擊商品由原版進入出售數量與金幣結算。',
        };
      }
    }

    // Naval battle 信號 formation/tactic toggle grid (0000:B30F -> lcall character_select at 0000:B400 -> '0000:B405'):
    // AL=3, DL=3 (P=3 single row), BL=1 (ESC allowed). Toggles 3 signal bits on flagship struct (ptr DG[0x9BC2] near offset):
    //   idx0 bit 0x08 ('撤離' vs '----'), idx1 bit 0x04 ('集結' vs '分散'), idx2 bit 0x01 ('攻勢' vs '守勢').
    // Enter toggles bit and re-opens character_select; ESC propagates signals to fleet sub-ships and returns to battle menu.
    if (count === 3 && GameModel.inStack(stack, 0x0000, 0xb405, 0xb406, 24)) {
      const curShipOff = this.dg16(0x9bc2);
      const f = curShipOff > 0 && curShipOff < 0xfff0 ? this.dgU8At(curShipOff + 0x0c) : 0;
      const labels = [
        `撤退旗號：${(f & 8) ? '撤離' : '----（未下達）'}`,
        `隊形旗號：${(f & 4) ? '集結' : '分散'}`,
        `戰法旗號：${(f & 1) ? '攻勢' : '守勢'}`,
      ];
      const cells: GridPickerCell[] = labels.map((t, i) => ({ index: i, text: t, iconUrl: null, disabled: false }));
      return {
        count: 3, cols: 1, cursor: cur,
        title: '海戰信號 · 艦隊旗號設定',
        cells, keeperBlock, escAllowed: true,
        escLabel: '完成信號設定 [ESC]',
        subtitle: '點擊旗號列切換當前艦隊旗號（由原版內核切換旗號位），調整好後按「完成信號設定 [ESC]」下達全隊並返回海戰指令。',
      };
    }

    // Tavern 5-die keep/reroll selector (2E09:13E1 -> lcall character_select at 2E09:1589 -> '2E09:158E', or
    // inside toggle call 0x0C18 returning '2E09:159B'). Flag[i] u16 = 1 prints '不換' (keep), 0 = blank (reroll).
    // Enter toggles one die and re-opens character_select; ESC confirms selection and kernel re-rolls unkept dice.
    if (count === 5 && (GameModel.inStack(stack, 0x2e09, 0x158e, 0x158f, 24) || GameModel.inStack(stack, 0x2e09, 0x159b, 0x159c, 24))) {
      const keeps = this.obs.readDiceKeepFlagsLive?.() ?? null;
      const cells: GridPickerCell[] = Array.from({ length: 5 }, (_, i) => {
        const k = keeps && keeps.length === 5 ? keeps[i] : false;
        return { index: i, text: `第 ${i + 1} 顆骰 · ${k ? '不換（保留）' : '重擲'}`, iconUrl: null, disabled: false };
      });
      return {
        count: 5, cols: 1, cursor: cur,
        title: '骰子重擲 · 選擇不換的骰子',
        cells, keeperBlock, escAllowed: true,
        escLabel: '完成選擇並重擲 [ESC]',
        subtitle: '點骰子列切換「不換／重擲」（每次點擊由原版切換一顆骰子）；保留的骰子會標示「不換」。選好後按上方「完成選擇並重擲」開始重擲。',
      };
    }

    // Fleet 人事變更 (loop 0FEA:EE8D calls character_select at 0xEED9 -> return address '0FEA:EEDC' on stack,
    // count fixed to 3, roles 助手/會計/水手長 from DG[0xA87E..0xA880] + char_record).
    if (count === 3 && GameModel.inStack(stack, 0x0fea, 0xeedc, 0xeedd, 24)) {
      const roles = ['助手', '會計', '水手長'];
      const cells: GridPickerCell[] = roles.map((role, i) => {
        const cid = this.dgU8At(0xa87e + i);
        const nm = cid < 120 ? this.dgCStrAt(0x12b6 + cid * 50, 13) : '';
        return { index: i, text: `${role}：${nm || '空缺'}`, iconUrl: null, disabled: false };
      });
      return { count: 3, cols: 1, cursor: cur, title: '人事變更 · 職務指派', cells, keeperBlock, escAllowed };
    }

    // Fleet ship single-column selector (0FEA:EA15 writes rects and 0xA158 = list_fleet_ships count; caller uses
    // character_select P=1 and maps selected index i -> ship slot u16(DG[0x538 + 2*i]), verified at 0xF0DC and 0xFE33):
    //  - 水手編組 L1 caller return '0FEA:F0D2' (0xF0A5 loop)
    //  - 積載分配 L1 caller return '0FEA:FE1D' (0xFDA3 loop)
    // Labels come 1:1 from the exact 0x538 slot table (never from pixel glyph y positions).
    if (count >= 1 && count <= 10 && (GameModel.inStack(stack, 0x0fea, 0xf0d2, 0xf0d3, 24) || GameModel.inStack(stack, 0x0fea, 0xfe1d, 0xfe1e, 24) || GameModel.inStack(stack, 0x0fea, 0xfec7, 0xfec8, 24))) {
      const fpB = this.obs.readDgroup(0xc2d4, 2);
      const fleetPtr = fpB.length === 2 ? (fpB[0] | (fpB[1] << 8)) : 0x2e76;
      const isSpoilsCargo = GameModel.inStack(stack, 0x0fea, 0xfec7, 0xfec8, 24);
      const isCargo = isSpoilsCargo || GameModel.inStack(stack, 0x0fea, 0xfe1d, 0xfe1e, 24);
      const cells: GridPickerCell[] = [];
      for (let i = 0; i < count; i++) {
        const slotB = this.obs.readDgroup(0x538 + i * 2, 2);
        const slot = slotB.length === 2 ? slotB[0] : i;
        const sr = this.obs.readDgroup(fleetPtr + 0x2b + 9 * slot, 9);
        const crew = sr.length >= 2 ? (sr[0] | (sr[1] << 8)) : 0;
        const modelIdx = sr.length === 9 ? sr[7] : 0;
        const mRec = this.obs.readDgroup(0x5892 + modelIdx * 22, 22);
        const nm = mRec.length >= 13 ? this.obs.decodeKoeiTw(mRec.subarray(0, 15)).replace(/\s+/g, '') : '';
        cells.push({ index: i, text: `${nm || `船位${slot}`}（水手 ${crew}人）`, iconUrl: null, disabled: false });
      }
      const titleL1 = isSpoilsCargo ? '貨物裝載 · 選擇船隻' : (isCargo ? '積載分配 · 選擇船隻' : '水手編組 · 選擇船隻');
      return { count, cols: 1, cursor: cur, title: titleL1, cells, keeperBlock, escAllowed };
    }

    // Spoils per-ship supply allocation rows (0FEA:FCCE caller return '0FEA:FD64'; rects at x=192..320, y=112+16i):
    // nearest-rect row assignment so all glyphs of a row cluster to exactly one row regardless of baseline offset.
    if (count >= 1 && count <= 9 && GameModel.inStack(stack, 0x0fea, 0xfd64, 0xfd65, 24)) {
      const rb = this.obs.readDgroup(0xbdcc, count * 8);
      if (rb.length >= count * 8) {
        const rs = Array.from({ length: count }, (_, i) => {
          const b = i * 8;
          return { x0: rb[b] | (rb[b + 1] << 8), x1: rb[b + 2] | (rb[b + 3] << 8), y0: rb[b + 4] | (rb[b + 5] << 8), y1: rb[b + 6] | (rb[b + 7] << 8) };
        });
        let geomOk = rs.every((r) => r.x0 >= 0 && r.x0 < r.x1 && r.x1 <= 640 && r.y0 >= 0 && r.y0 < r.y1 && r.y1 <= 480);
        for (let i = 0; i < count && geomOk; i++) {
          for (let j = i + 1; j < count; j++) {
            const oy = Math.min(rs[i].y1, rs[j].y1) - Math.max(rs[i].y0, rs[j].y0);
            const ox = Math.min(rs[i].x1, rs[j].x1) - Math.max(rs[i].x0, rs[j].x0);
            if (ox > 8 && oy > 8) { geomOk = false; break; }
          }
        }
        if (geomOk) {
          const all = Array.from(this.screenGrid.values());
          const fallbackCols = ['水', '糧食', '資材', '彈藥'];
          const cells: GridPickerCell[] = [];
          for (let i = 0; i < count; i++) {
            const r = rs[i];
            const ents = all.filter((e) => {
              if (e.x < r.x0 - 4 || e.x >= r.x1 + 12 || e.y < r.y0 - 14 || e.y >= r.y1 + 14) return false;
              const myDist = Math.abs(e.y - (r.y0 + 4));
              for (let j = 0; j < count; j++) {
                if (j === i) continue;
                if (Math.abs(e.y - (rs[j].y0 + 4)) < myDist) return false;
              }
              return true;
            });
            const txt = (ents.length ? this.formatEntriesOnRow(ents, 2).trim() : '') || fallbackCols[i] || '';
            if (!txt) continue;
            cells.push({ index: i, text: txt, iconUrl: this.matchIconUrlForText(txt, now), disabled: false });
          }
          if (cells.length >= Math.max(1, count - 2)) {
            return { count, cols: 1, cursor: cur, title: '貨物裝載 · 補給分配', cells, keeperBlock, escAllowed };
          }
        }
      }
    }

    // Spoils per-item allocation column selector inside 0FEA:FA9D (called by FCCE at 0xFD7B after picking a cargo group;
    // FA9D `push cs; call near 4684` at 0xFB8C -> return address '0FEA:FB8F'; AL=count 1..9, DL=1 (P=1), BL=1 ESC-allowed).
    // Kernel writes `count` rects at 0xBDCC + 8*i: x0=0x1E0 (480), x1=0x260 (608), y0=(i+7)*16 (112+16i), y1=y0+16.
    // Selecting a row opens original 592A quantity numpad (covered by oil NumberPadDialog); ESC returns to outer FCCE list.
    if (count >= 1 && count <= 9 && GameModel.inStack(stack, 0x0fea, 0xfb8f, 0xfb90, 24)) {
      const rb = this.obs.readDgroup(0xbdcc, count * 8);
      if (rb.length >= count * 8) {
        const rs = Array.from({ length: count }, (_, i) => {
          const b = i * 8;
          return { x0: rb[b] | (rb[b + 1] << 8), x1: rb[b + 2] | (rb[b + 3] << 8), y0: rb[b + 4] | (rb[b + 5] << 8), y1: rb[b + 6] | (rb[b + 7] << 8) };
        });
        const all = Array.from(this.screenGrid.values());
        const cells: GridPickerCell[] = [];
        for (let i = 0; i < count; i++) {
          const r = rs[i];
          const x0 = Math.min(r.x0, 480) > 0 && r.x0 >= 420 ? r.x0 - 6 : 464;
          const x1 = r.x1 <= 640 && r.x1 > x0 ? r.x1 + 12 : 620;
          const ents = all.filter((e) => {
            if (e.x < x0 || e.x >= x1 || e.y < r.y0 - 14 || e.y >= r.y1 + 14) return false;
            const myDist = Math.abs(e.y - (r.y0 + 4));
            for (let j = 0; j < count; j++) {
              if (j === i) continue;
              if (Math.abs(e.y - (rs[j].y0 + 4)) < myDist) return false;
            }
            return true;
          });
          const txt = (ents.length ? this.formatEntriesOnRow(ents, 2).trim() : '') || `分配列 ${i + 1}`;
          cells.push({ index: i, text: txt, iconUrl: this.matchIconUrlForText(txt, now), disabled: false });
        }
        return {
          count, cols: 1, cursor: cur, title: '貨物裝載 · 選擇要分配數量的項目',
          cells, keeperBlock, escAllowed,
          escLabel: '返回上一層 [ESC]',
          subtitle: '點擊項目由原版打開數量鍵盤輸入分配量；完成或按「返回上一層」退出本列。',
        };
      }
    }

    // Primary label source: kernel's own per-item highlight / mouse-hit rectangle table DG[0xBDCC + 8*i]
    // (u16 x0, x1, y0, y1). Written by menu_draw_items (0x39DA) and custom character_select drawers, and read
    // directly by cursor highlight fn 0FEA:33D8 (`[0xA160]*8 + 0xBDCC`) and mouse hit test 0FEA:3513.
    // Read text strictly inside each item's rect from deduplicated `screenGrid` (glyph+text last-write-wins).
    // Never overlap other rects and never let adjacent column / header text leak into the cell.
    const menuDisabled = this.dg16(0xa14c);
    const mlp = this.obs.readMenuLoopParams();
    const mlpCols = mlp && mlp.p >= 1 && mlp.p <= 8 ? mlp.p : 0;
    const rb = this.obs.readDgroup(0xbdcc, count * 8);
    if (rb.length >= count * 8) {
      const rects: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
      let geomOk = true;
      for (let i = 0; i < count; i++) {
        const b = i * 8;
        const x0 = rb[b] | (rb[b + 1] << 8), x1 = rb[b + 2] | (rb[b + 3] << 8);
        const y0 = rb[b + 4] | (rb[b + 5] << 8), y1 = rb[b + 6] | (rb[b + 7] << 8);
        if (x0 < 0 || x0 >= x1 || x1 > 640 || y0 < 0 || y0 >= y1 || y1 > 480 || (x1 - x0) < 10 || (y1 - y0) < 10) geomOk = false;
        rects.push({ x0, x1, y0, y1 });
      }
      // Two non-empty cells sharing substantially the same rectangle means layout table is not per-item
      // (e.g. ON/OFF toggle pair 0/1 sharing one rect) -> leave that specialized panel to its dedicated UI.
      if (geomOk) {
        for (let i = 0; i < count && geomOk; i++) {
          for (let j = i + 1; j < count; j++) {
            const a = rects[i], b = rects[j];
            const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
            const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
            if (ox > 0 && oy > 0) {
              const inter = ox * oy;
              const minArea = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
              if (inter * 2 > minArea) { geomOk = false; break; }
            }
          }
        }
      }
      if (geomOk) {
        const all = Array.from(this.screenGrid.values());
        const rectCells: GridPickerCell[] = [];
        for (let i = 0; i < count; i++) {
          const r = rects[i];
          // Right bound: never cross into a horizontally adjacent same-row rect.
          let xRight = r.x1 + 2;
          for (let j = 0; j < count; j++) {
            if (j === i) continue;
            const o = rects[j];
            if (Math.abs(o.y0 - r.y0) <= 6 && o.x0 > r.x0) xRight = Math.min(xRight, o.x0 - 1);
          }
          const ents = all.filter((e) => e.x >= r.x0 - 2 && e.x < xRight && e.y >= r.y0 - 3 && e.y < r.y1);
          const text = ents.length ? this.formatEntriesOnRow(ents, 3).trim() : '';
          if (!text) continue; // never draw unlabeled phantom buttons
          const disabled = i < 16 && (menuDisabled & (1 << i)) !== 0;
          rectCells.push({ index: i, text, iconUrl: this.matchIconUrlForText(text, now), disabled });
        }
        const minNeeded = count <= 6 ? Math.max(1, count - 1) : Math.ceil(count * 0.6);
        if (rectCells.length >= minNeeded) {
          // Sticky-merge by kernel index for this `mc` grid session: text/icon/disabled refresh in place,
          // and brief redraw blanks never drop a cell (keeps cells[] index list and length constant -> zero DOM rebuild).
          const sameSession = this.lastRectGridKey === count && now - this.lastRectGridAt < 2500;
          let outCells = rectCells;
          if (sameSession && this.lastRectGridCells.length > 0) {
            const byIdx = new Map<number, GridPickerCell>();
            for (const c of rectCells) byIdx.set(c.index, c);
            const merged: GridPickerCell[] = [];
            for (const old of this.lastRectGridCells) {
              const fresh = byIdx.get(old.index);
              if (fresh) { merged.push(fresh); byIdx.delete(old.index); }
              else merged.push(old);
            }
            for (const extra of byIdx.values()) {
              if (!merged.some((m) => m.index === extra.index)) merged.push(extra);
            }
            merged.sort((a, b) => a.index - b.index);
            outCells = merged;
          }
          this.lastRectGridKey = count;
          this.lastRectGridCells = outCells;
          this.lastRectGridAt = now;
          const distinctCols = new Set(rects.filter((r, i) => outCells.some((c) => c.index === i)).map((r) => Math.round(r.x0 / 8))).size;
          const cols = mlpCols || Math.max(1, Math.min(8, distinctCols)) || 1;
          const title = this.scene === 'fleet_menu' ? '艦隊人事指令' : (this.scene && this.scene !== '?' ? facilityLabel(this.scene) : '選擇項目');
          return {
            count,
            cols: Math.max(1, Math.min(8, cols)),
            cursor: cur,
            title: title === '?' ? '選擇項目' : title,
            cells: outCells,
            keeperBlock,
            escAllowed,
          };
        }
      }
    }

    // Fallback: single-column caller-grouped print_str labels (verified unique group matching count).
    const groups = new Map<string, Map<string, { x: number; y: number; text: string; at: number }>>();
    const labelCutoff = Math.max(this.lastMenuResultAt - 30, this.lastMenuOpenAt - 1800);
    for (const e of this.charSelectTexts) {
      if (e.at < labelCutoff || !e.caller) continue;
      const clean = e.text.trim();
      if (!clean || clean.includes('：') || clean.length > 40) continue;
      let g = groups.get(e.caller);
      if (!g) { g = new Map(); groups.set(e.caller, g); }
      const cellKey = `${Math.round(e.x / 4)}:${Math.round(e.y / 4)}`;
      g.set(cellKey, { x: e.x, y: e.y, text: clean, at: e.at });
    }
    const matched: Array<Array<{ x: number; y: number; text: string }>> = [];
    for (const g of groups.values()) {
      const arr = Array.from(g.values()).sort((a, b) => a.y - b.y);
      if (arr.length !== count) continue;
      const x0 = arr[0].x;
      if (!arr.every((e) => Math.abs(e.x - x0) <= 6)) continue;
      let mono = true;
      for (let i = 1; i < arr.length; i++) if (arr[i].y - arr[i - 1].y < 8) { mono = false; break; }
      if (mono) matched.push(arr.map((e) => ({ x: e.x, y: e.y, text: e.text })));
    }
    if (matched.length !== 1) return null;
    const labels = matched[0].map((e) => e.text);

    const cells: GridPickerCell[] = [];
    for (let i = 0; i < count; i++) {
      cells.push({ index: i, text: labels[i], iconUrl: this.matchIconUrlForText(labels[i], now), disabled: i < 16 && (menuDisabled & (1 << i)) !== 0 });
    }
    const title = this.scene === 'fleet_menu' ? '艦隊人事指令' : (this.scene !== '?' && this.scene ? facilityLabel(this.scene) : '選擇項目');
    return {
      count,
      cols: 1,
      cursor: cur,
      title,
      cells,
      keeperBlock,
      escAllowed,
    };
  }

  private koikCharCache = new Map<number, string>();
  private lastRectGridKey = 0;
  private lastRectGridCells: GridPickerCell[] = [];
  private lastRectGridAt = 0;

  /** Decode a KOEI u16 code stored little-endian in word tables (0xB5DA): string bytes are [hi, lo]. */
  private decodeKoikU16(w: number): string {
    if (w === 0 || w === 0xffff) return '';
    const hit = this.koikCharCache.get(w);
    if (hit !== undefined) return hit;
    if (!this.obs) return '';
    const s = this.obs.decodeKoeiTw(new Uint8Array([w >> 8, w & 0xff])).replace(/\u0000/g, '').trim();
    if (this.koikCharCache.size > 1024) this.koikCharCache.clear();
    this.koikCharCache.set(w, s);
    return s;
  }

  private buildNameGridSnapshot(stack: Array<[number, number]>): NameGridSnapshot | null {
    if (!this.obs || !this.obs.armed) return null;
    // Precise outer return addresses for name_grid_init (2E09:26A5) callers (verified via capstone disassembly):
    //  - shipyard 船名變更 1FD9:C88F -> '1FD9:C894' (cancelable: AL!=1 restores original ship name)
    //  - port naming (港 MENU R57 命名) 1FD9:8884 -> '1FD9:8889' (cancelable: AL=2 restores port name)
    //  - ship build delivery 1FD9:B117 -> '1FD9:B11C' (FORCE loop while AL!=1)
    //  - palace 船舶援助 gift 1FD9:AB21 -> '1FD9:AB26' (FORCE loop while AL!=1)
    // captureNaming ('0FEA:0289') handled below as FORCE loop ('dec al; jne 0x026f' exits only on AL==1 non-empty);
    // hero naming stays on its dedicated startNewGameDirect flow.
    let mode: 'cancelable' | 'force' | null = null;
    let title = '名字輸入';
    let subtitle = '';
    if (GameModel.inStack(stack, 0x1fd9, 0xc894, 0xc895, 24)) {
      mode = 'cancelable';
      title = '造船廠 · 船名變更';
      subtitle = '點下方字格輸入新船名，再按「決定」；不更名請按「保留原名」。';
    } else if (GameModel.inStack(stack, 0x1fd9, 0x8889, 0x888a, 24)) {
      mode = 'cancelable';
      title = '港口 · 命名';
      subtitle = '為港灣取一個好名字（不可與現有港口同名），完成後按「決定」。';
    } else if (GameModel.inStack(stack, 0x1fd9, 0xb11c, 0xb11d, 24)) {
      mode = 'force';
      title = '新船下水 · 命名';
      subtitle = '這艘新船必須有名才能入列：請選字輸入名字（至少 1 字）後按「決定」。';
    } else if (GameModel.inStack(stack, 0x1fd9, 0xab26, 0xab27, 24)) {
      mode = 'force';
      title = '皇宮贈船 · 命名';
      subtitle = '陛下賜予的新船需要名字：請選字輸入名字（至少 1 字）後按「決定」。';
    } else if (GameModel.inStack(stack, 0x0fea, 0x0289, 0x028a, 24)) {
      mode = 'force';
      title = '俘獲船 · 命名';
      subtitle = '新俘獲的船需要名字：請選字輸入船名（至少 1 字）後按「決定」。';
    }
    if (!mode) return null;
    if (this.dg16(0xa158) !== 0x75 || !GameModel.inStack(stack, 0x2e09, 0x26a5, 0x2aa0, 24)) return null;

    const maxChars = Math.max(1, Math.min(12, (this.dg16(0xbb42) - 1) >> 1));
    const charCountRaw = this.dg16(0xbb40);
    const charCount = Math.min(maxChars, charCountRaw);
    const raw = charCount > 0 ? this.obs.readDgroup(0xbb44, charCount * 2) : new Uint8Array(0);
    let nul = raw.indexOf(0);
    if (nul < 0) nul = raw.length;
    const name = charCount > 0 && nul > 0 ? this.obs.decodeKoeiTw(raw.subarray(0, nul)).replace(/\u0000/g, '') : '';
    const caretPos = Math.min(maxChars, this.dg16(0xbb54));

    // Sync char cell array written by name_grid_draw (2E09:2456): 0xB5DA + 2*i holds KOEI code for drawn
    // cell i; u16(0xBB56) is last valid index (0xBB56+1 = count of non-skipped cells on page, 60 on full page).
    // Slots above lastIdx are NOT redrawn by kernel on short pages -> always render '' for them (never stale).
    const lastIdx = Math.min(59, Math.max(-1, this.dg16(0xbb56)));
    const cb = this.obs.readDgroup(0xb5da, 120);
    const cells: string[] = [];
    for (let i = 0; i < 60; i++) {
      if (i > lastIdx || cb.length < (i + 1) * 2) { cells.push(''); continue; }
      const w = cb[i * 2] | (cb[i * 2 + 1] << 8);
      cells.push(this.decodeKoikU16(w));
    }

    return {
      mode,
      title,
      subtitle,
      maxChars,
      name,
      charCount,
      caretPos,
      cursor: this.dg16(0xa160),
      cells,
      categories: GameModel.NAME_GRID_CATEGORIES,
      keeperBlock: null,
    };
  }

  private static readonly TITLE_RECORD56_FOUR = ['繼  續  航  海  進  度', '\u3000開    始    新    航    海', '環    境    設    定', '結    束    遊    戲'];

  private static readonly NAME_GRID_CATEGORIES = [
    '1畫', '2畫', '3畫', '4畫', '5畫', '6畫', '7畫', '8畫', '9畫', '10畫',
    '11畫', '12畫', '13畫', '14畫', '15畫', '16畫', '17畫', '18畫', '19畫', '其他',
  ];

  private lastGoodRatioRows = new Map<'sailor', RatioPanelRow[]>();
  private lastGoodRatioAt = 0;
  private supplyModeCache = 0;
  private supplyFnPrev = false;
  private lastSupplyRowsCache: SupplyShipRow[] = [];
  private marketBuyTextCache = new Map<number, { text: string; at: number }>();
  private lastBuyGoodsLiveCache: { count: number; portId: number; rows: Array<{ slotIdx: number; goodsType: number }>; wallAt: number } = { count: -1, portId: -1, rows: [], wallAt: 0 };
  private gambleOilPrev = false;
  private departOilPrev = false;

  /** Read-only harbor 補給 snapshot (1FD9:80A1). Display-only fields mirror fleet_record / ship name model cap;
   *  all load/unload mutations happen inside unmodified MAIN.EXE 7CF3 / 7E86 via real keys. */
  private buildSupplyPanelSnapshot(mc: number, cursor: number, now: number): SupplyPanelSnapshot {
    const obs = this.obs;
    const mb = obs ? obs.readDgroup(0x12ae, 4) : new Uint8Array(4);
    const money = mb.length === 4 ? ((mb[0] | (mb[1] << 8) | (mb[2] << 16) | (mb[3] << 24)) >>> 0) : 0;
    let rows: SupplyShipRow[] = [];
    if (mc >= 8 && mc <= 48 && mc % 4 === 0 && obs) {
      const shipCount = Math.max(0, Math.min(10, (mc - 4) / 4));
      const fpB = obs.readDgroup(0xc2d4, 2);
      const fleetPtr = fpB.length === 2 ? (fpB[0] | (fpB[1] << 8)) : 0x2e76;
      for (let r = 0; r < shipCount; r++) {
        const slotB = obs.readDgroup(0x538 + r * 2, 2);
        const slot = slotB.length === 2 ? slotB[0] : r;
        const sr = obs.readDgroup(fleetPtr + 0x2b + 9 * slot, 9);
        const modelIdx = sr.length === 9 ? sr[7] : 0;
        const mRec = obs.readDgroup(0x5892 + modelIdx * 22, 22);
        const cap = mRec.length === 22 ? (mRec[0x14] | (mRec[0x15] << 8)) : 0;
        const rawName = mRec.length >= 13 ? obs.decodeKoeiTw(mRec.subarray(0, 15)).replace(/\s+/g, '') : '';
        const name = rawName || `船位${slot}`;
        const fr = obs.readDgroup(0x52d4 + slot * 30, 30);
        const u16b = (o: number) => (fr.length >= o + 2 ? (fr[o] | (fr[o + 1] << 8)) : 0);
        const water = Math.floor(u16b(0) / 10);
        const food = Math.floor(u16b(2) / 10);
        const lumber = u16b(4);
        const ammo = u16b(6);
        let goods = 0;
        for (let i = 0; i < 5; i++) {
          if (fr.length >= 0x1c && fr[0x16 + i] !== 0xff) goods += u16b(0x0c + 2 * i);
        }
        // 0000:5D36 hold usage formula (display only; kernel enforces limits itself)
        const used = water + food + lumber + ammo + goods;
        rows.push({ row: r, slot, name, water, food, lumber, ammo, used, cap, freeCap: Math.max(0, cap - used) });
      }
      if (rows.length > 0) this.lastSupplyRowsCache = rows;
    }
    if (rows.length === 0 && this.lastSupplyRowsCache.length > 0) rows = this.lastSupplyRowsCache;
    return { mode: this.supplyModeCache, mc: mc >= 8 ? mc : rows.length * 4 + 4, cursor, money, rows };
  }

  private buildRatioPanelSnapshot(kind: 'food' | 'sailor', now: number): RatioPanelSnapshot | null {
    const cursor = this.dg16(0xa160);
    if (kind === 'food') {
      // 1FD9:0B1F 糧食分配: DG[0x2E19]=水分配%, DG[0x2E1A]=糧食分配% (0..100). Buttons: c=0 水- c=1 水+ c=2 糧食- c=3 糧食+.
      const w = Math.min(100, this.dgU8At(0x2e19));
      const f = Math.min(100, this.dgU8At(0x2e1a));
      return {
        kind: 'food',
        title: '糧食分配 · 水與糧食配額',
        rows: [
          { label: '水', detail: `${w}%`, pct: w, minusC: 0, plusC: 1 },
          { label: '糧食', detail: `${f}%`, pct: f, minusC: 2, plusC: 3 },
        ],
        count: 4,
        cursor,
        keeperBlock: null,
      };
    }
    // 0FEA:F3BA 水手比例 second stage: 3 jobs 駕駛/瞭望/甲板, each row has left/right 16x16 buttons (c=0/1, 2/3, 4/5).
    // 0xF387 verified: odd idx (1,3,5) = +1 increase, even idx (0,2,4) = -1 decrease -> minusC=2r, plusC=2r+1.
    // Detail text (e.g. '23人: 50%') sits on its own line at y ≈ rect0.y0 + 16 + 32*r; narrow y band [y0+7, y0+28) isolates it.
    const labels = ['駕駛', '瞭望', '甲板'];
    const rb = this.obs ? this.obs.readDgroup(0xbdcc, 8) : new Uint8Array(0);
    const yBase0 = rb.length >= 8 ? (rb[4] | (rb[5] << 8)) : 240;
    const prev = this.lastGoodRatioRows.get('sailor');
    const prevAt = this.lastGoodRatioAt;
    const rows: RatioPanelRow[] = [];
    let anyFresh = false;
    for (let r = 0; r < 3; r++) {
      const y0 = (yBase0 >= 180 && yBase0 < 330 ? yBase0 : 240) + 32 * r;
      const bandLines = this.readGridRowsInBand(y0 + 7, y0 + 28, 480, 635, now - 9000, 2);
      let detail = '';
      let pct: number | null = null;
      for (const ln of bandLines) {
        if (ln.includes('%') || /\d+\s*人/.test(ln)) { detail = ln; break; }
      }
      if (detail) {
        const m = detail.match(/(\d{1,3})\s*%/);
        if (m) pct = Math.min(100, Number(m[1]));
        anyFresh = true;
      } else if (prev && prev[r] && now - prevAt < 1500) {
        detail = prev[r].detail;
        pct = prev[r].pct;
      }
      rows.push({ label: labels[r], detail: detail || '目前比例調整中', pct, minusC: 2 * r, plusC: 2 * r + 1 });
    }
    if (anyFresh) {
      this.lastGoodRatioRows.set('sailor', rows);
      this.lastGoodRatioAt = now;
    } else if (prev && now - prevAt < 1500) {
      // Keep cursor live even when reusing sticky row text
      return { kind: 'sailor', title: '水手比例 · 崗位配員比例', rows: prev.map((p) => ({ ...p })), count: 6, cursor, keeperBlock: null };
    }
    return { kind: 'sailor', title: '水手比例 · 崗位配員比例', rows, count: 6, cursor, keeperBlock: null };
  }

  private buildEnvSettingsSnapshot(): EnvSettingsSnapshot | null {
    // 1FD9:173F 環境設定: DG[0xCA4] bit0 = 表示效果 (0x1635 xor 1), bit2 = BGM (0x1635 xor 4; bit set = play music).
    // Sliders (0x16A2): u8(0xCA8) 滑鼠靈敏度 (idx 4=−,5=+), u8(0xCA9) 海上移動值 (idx 6=−,7=+), u8(0xCA6) 海上速度 (idx 8=−,9=+).
    const flags = this.dgU8At(0xca4);
    return {
      effectOn: (flags & 1) !== 0,
      bgmOn: (flags & 4) !== 0,
      mouseVal: this.dgU8At(0xca8),
      seaMoveVal: this.dgU8At(0xca9),
      seaSpeedVal: this.dgU8At(0xca6),
      cursor: this.dg16(0xa160),
      keeperBlock: null,
    };
  }

  private dgU8At(off: number): number {
    if (!this.obs || off < 0 || off >= 0x10000) return 0;
    const b = this.obs.readDgroup(off, 1);
    return b.length ? b[0] : 0;
  }

  private dgCStrAt(dgOff: number, maxLen = 28): string {
    if (!this.obs || dgOff < 0 || dgOff >= 0x10000) return '';
    const b = this.obs.readDgroup(dgOff, maxLen);
    if (!b.length) return '';
    const nul = b.indexOf(0);
    const slice = nul >= 0 ? b.subarray(0, nul) : b;
    return this.obs.decodeKoeiTw(slice).trim();
  }

  private dgStrViaPtrTable(tableOff: number, idx: number, maxCount: number): string {
    if (idx < 0 || idx >= maxCount) return '';
    const ptr = this.dg16(tableOff + 2 * idx);
    if (!ptr || ptr >= 0xf000) return '';
    return this.dgCStrAt(ptr, 28);
  }

  private shipRecOff(slot: number): number {
    const rawPtr = this.dg16(0xc2d4);
    const fleetPtr = rawPtr >= 0x2e76 && rawPtr < 0x2e76 + 133 * 70 ? rawPtr : 0x2e76;
    return slot < 10 ? (fleetPtr + 0x2b + 9 * slot) : (0x572a + 9 * slot);
  }

  /** C999 person detail card (fields verified in 0FEA:C999..0xCD71 against char_record 0x12B6+50*charId). */
  private buildPersonCard(charId: number): PersonDetailCard | null {
    if (!this.obs || charId < 0 || charId >= 120) return null;
    const cr = this.obs.readDgroup(0x12b6 + charId * 50, 50);
    if (cr.length < 50 || cr[0] === 0) return null;
    const first = this.obs.decodeKoeiTw(cr.subarray(0, 13)).trim();
    const last = this.obs.decodeKoeiTw(cr.subarray(13, 26)).trim();
    const name = last ? `${first}・${last}` : first;
    const pBlock = (cr[0x1a] | (cr[0x1b] << 8)) & 0x7f;
    const portraitUrl = resolvePortraitAsset(pBlock).src;
    const nation = this.dgStrViaPtrTable(0x8de, cr[0x31] & 0x0f, 7);
    const job = this.dgStrViaPtrTable(0x81c, cr[0x2e], 12);
    const skillsMask = cr[0x30];
    const stats7: PersonStatItem[] = [];
    for (let i = 0; i < 7; i++) {
      stats7.push({ name: SKILL_ATTR_NAMES[5 + i] ?? '', value: cr[0x1c + i], iconUrl: skillIconImageUrl(5 + i) });
    }
    const skills: PersonSkillItem[] = [];
    for (let i = 0; i < 5; i++) {
      if ((skillsMask & (0x10 >> i)) !== 0) {
        skills.push({ name: SKILL_ATTR_NAMES[i] ?? '', iconUrl: skillIconImageUrl(i) });
      }
    }
    // Wage (0FEA:CD3C-CD55): find slot i in 0..29 with captain seat table DG[0x2E1B+i] === charId, wage = 10 * DG[0x2E39+i].
    let wage: number | null = null;
    const seats = this.obs.readDgroup(0x2e1b, 30);
    for (let i = 0; i < 30; i++) {
      if (seats[i] === charId) {
        wage = this.dgU8At(0x2e39 + i) * 10;
        break;
      }
    }
    // Ship captained by this char (0FEA:CA28-CA88: in-fleet ship_record flag and fleet_record+0x1B captain charId).
    let shipName: string | null = null;
    for (let i = 0; i < 10; i++) {
      const sr = this.obs.readDgroup(this.shipRecOff(i), 9);
      if (sr.length < 9 || (sr[8] & 0x30) !== 0x10) continue;
      const fl = this.obs.readDgroup(0x52d4 + 30 * i, 30);
      if (fl.length < 30 || fl[0x1b] !== charId) continue;
      const sn = this.obs.readDgroup(0x5892 + sr[7] * 22, 22);
      if (sn.length >= 16) {
        const nm = this.obs.decodeKoeiTw(sn.subarray(0, 16)).trim();
        if (nm) shipName = nm.endsWith('號') ? nm : `${nm}號`;
      }
      break;
    }
    // Rank string only for main hero (0FEA:CBDA-CD2D: pool 0x82A European nobility / 0x884 Ottoman title, stride 9; hr+0xD byte).
    let rankText: string | null = null;
    const heroIdx = this.dgU8At(0x12b5);
    if (charId === heroIdx && heroIdx < 6) {
      const heroRec = this.obs.readDgroup(0x125a + 14 * heroIdx, 14);
      const rIdx = heroRec.length >= 14 ? heroRec[0x0d] : 0;
      if (rIdx === 0) {
        rankText = '沒有'; // hero_record title byte 0 -> 沒有 branch (C999 CBF6 -> CD23 message 0x384)
      } else {
        rankText = this.dgCStrAt((heroIdx === 5 ? 0x884 : 0x82a) + 9 * rIdx, 20) || null;
      }
    }
    return {
      charId,
      name,
      portraitUrl,
      job: job || '—',
      nation: nation || '—',
      age: cr[0x2a],
      rankText,
      wage,
      shipName,
      navLv: cr[0x24],
      navExp: this.dg16(0x12b6 + charId * 50 + 0x26),
      batLv: cr[0x25],
      batExp: this.dg16(0x12b6 + charId * 50 + 0x28),
      stats7,
      skills,
    };
  }

  /** C303 ship detail card (0FEA:C303..0xC7B2 stack locals verified against ship_record / fleet_record / shipNameRec / shiptype). */
  private buildShipCard(slot: number): ShipDetailCard | null {
    if (!this.obs || slot < 0 || slot >= 40) return null;
    const sr = this.obs.readDgroup(this.shipRecOff(slot), 9);
    if (sr.length < 9 || (sr[8] & 0x30) !== 0x10) return null;
    const fl = this.obs.readDgroup(0x52d4 + 30 * slot, 30);
    const sn = this.obs.readDgroup(0x5892 + sr[7] * 22, 22);
    if (fl.length < 30 || sn.length < 22) return null;
    const shipType = sn[0x0f];
    const st = this.obs.readDgroup(0x5e28 + shipType * 12, 12); // shiptype_record (0000:5C8A)
    const u16le = (arr: Uint8Array, o: number) => arr[o] | (arr[o + 1] << 8);
    const rawNm = this.obs.decodeKoeiTw(sn.subarray(0, 16)).trim();
    const name = rawNm ? (rawNm.endsWith('號') ? rawNm : `${rawNm}號`) : `艦船 ${slot + 1}`;
    const clsBase = this.dgCStrAt(0x5892 + (shipType + 0x28) * 22, 16);
    const classLine = clsBase ? `${clsBase}級` : '—';
    const capId = fl[0x1b];
    const captainLine = this.readCharName(capId) || '';
    const armName = this.dgStrViaPtrTable(0x7cc, sr[8] & 7, 8) || '未裝備';
    const armLine = armName;
    // 0000:5D36 used cargo = waterRaw/10 + foodRaw/10 + lumber + shot + sum(goods qty)
    let usedCargo = Math.floor(u16le(fl, 0) / 10) + Math.floor(u16le(fl, 2) / 10) + u16le(fl, 4) + u16le(fl, 6);
    for (let g = 0; g < 5; g++) {
      if (fl[0x16 + g] !== 0xff) usedCargo += u16le(fl, 0x0c + 2 * g);
    }
    const crew = u16le(sr, 0);
    const minCrew = u16le(sn, 0x12);
    // Exact C303 arrA/arrB 7 pairs (-0x26+2i / -0x34+2i); row labels are MENU.DAT record 41.
    const statLabels = ['耐久度', '軀向力', '推進力', '水手數', '狀態', '補給量', '總積載量'];
    const pairsCur = [sr[2], sr[4], sr[5], crew, fl[0x1c], usedCargo, usedCargo + crew + sr[6]];
    const pairsMax = [Math.max(1, sr[3]), st.length >= 4 ? st[2] : 0, st.length >= 4 ? st[3] : 0, minCrew, 100, u16le(sn, 0x14), st.length >= 8 ? u16le(st, 6) : 0];
    const stats7: ShipStatPair[] = statLabels.map((label, i) => ({ label, cur: pairsCur[i], max: pairsMax[i] }));
    return {
      slot,
      name,
      shipType,
      shipCardUrl: shipCardImageUrl(shipType),
      classLine,
      captainLine,
      armLine,
      stats7,
      cargoLine: `艙位占用 ${usedCargo} / ${pairsMax[6]}`,
      crewText: `水手 ${crew} / 額定 ${minCrew} 名`,
    };
  }

  private buildInfoViewerSnapshot(kind: 'person' | 'ship', list: ListPickerSnapshot, now: number): InfoViewerSnapshot | null {
    if (!this.obs) return null;
    const idsBuf = this.obs.readDgroup(0x538, 64);
    if (idsBuf.length < 64) return null;
    let person: PersonDetailCard | null = null;
    let ship: ShipDetailCard | null = null;

    if (kind === 'person') {
      // Candidate charIds from list_menu id table DG[0x538] u16 stride (0FEA:D79B uses u16 array of charIds).
      const candIds: number[] = [];
      for (let k = 0; k < Math.min(list.total, 31); k++) {
        const cid = idsBuf[2 * k] | (idsBuf[2 * k + 1] << 8);
        if (cid < 120 && !candIds.includes(cid)) candIds.push(cid);
      }
      let chosenCid: number | null = null;
      let matchedByPortrait = false;
      // 1. draw_portrait event emitted by C999 via 0x7D39 -> draw_portrait(0x7CDD): BX = KAO block ID = u16(char+0x1A), x < 400 left card.
      if (this.lastLeftPortrait && this.lastLeftPortrait.at >= this.viewerSessionStartAt - 50 && now - this.lastLeftPortrait.at < 8000) {
        const pid = this.lastLeftPortrait.pid;
        let matches = candIds.filter((cid) => {
          const cr = this.obs!.readDgroup(0x12b6 + cid * 50, 50);
          if (cr.length < 50 || (cr[0x1b] & 0xc0) !== 0) return false;
          return (cr[0x1a] | (cr[0x1b] << 8)) === pid;
        });
        if (matches.length > 1) {
          // Disambiguate shared KAO portraits using C999's printed name line in left band (contains '・').
          const nameLines = this.readGridRowsInBand(34, 68, 185, 402, Math.max(0, this.viewerSessionStartAt - 200), 1).filter((l) => l.includes('・') || matches.some((cid) => l.includes(this.readCharName(cid))));
          const narrowed = matches.filter((cid) => {
            const cr = this.obs!.readDgroup(0x12b6 + cid * 50, 14);
            const first = this.obs!.decodeKoeiTw(cr.subarray(0, 13)).trim();
            return first.length > 0 && nameLines.some((l) => l.includes(first));
          });
          if (narrowed.length === 1) matches = narrowed;
        }
        if (matches.length === 1) { chosenCid = matches[0]; matchedByPortrait = true; }
      }
      // 2. Optimistic UI click (latest click within 2.5s) while kernel confirmation is still drawing.
      const opt = this.viewerOptimistic;
      if (chosenCid === null && opt && opt.kind === 'person' && now - opt.at < 2500) {
        const r = opt.row;
        if (r >= 0 && r < list.total) {
          const cid = idsBuf[2 * r] | (idsBuf[2 * r + 1] << 8);
          if (cid < 120) chosenCid = cid;
        }
      }
      // 3. Sticky confirmed person from earlier in this viewer session.
      if (chosenCid === null && this.viewerConfirmedCharId !== null) chosenCid = this.viewerConfirmedCharId;
      // 4. Default preview of current list cursor row (so panel is never blank even before first click).
      if (chosenCid === null) {
        const r = Math.min(Math.max(0, list.selectedAbs), Math.max(0, list.total - 1));
        const cid = r >= 0 && 2 * r + 1 < idsBuf.length ? (idsBuf[2 * r] | (idsBuf[2 * r + 1] << 8)) : -1;
        if (cid >= 0 && cid < 120) chosenCid = cid;
      }
      if (chosenCid !== null) {
        if (matchedByPortrait) this.viewerConfirmedCharId = chosenCid;
        person = this.buildPersonCard(chosenCid);
      }
    } else {
      // Ship selector D767 stores ship slot numbers in DG[0x538] u16 array (D790-0xD792 reads byte at 0x538+2*idx).
      const total = list.total;
      const slotForRow = (r: number) => (r >= 0 && 2 * r < idsBuf.length ? idsBuf[2 * r] : 0);
      let chosenRow: number | null = null;
      // 1. Match left detail card ship name line in screenGrid (x in [125,392]) against candidate ship names.
      const leftLines = this.readGridRowsInBand(150, 182, 125, 392, Math.max(0, this.viewerSessionStartAt - 500), 2);
      if (leftLines.length > 0) {
        for (let k = 0; k < total; k++) {
          const sc = slotForRow(k);
          const sn = this.obs.readDgroup(0x5892 + (this.obs.readDgroup(this.shipRecOff(sc), 9)[7] ?? 0) * 22, 22);
          if (sn.length < 16) continue;
          const raw = this.obs.decodeKoeiTw(sn.subarray(0, 16)).trim();
          if (!raw) continue;
          const want1 = raw.endsWith('號') ? raw : `${raw}號`;
          if (leftLines.some((l) => l.includes(raw) || l.includes(want1))) { chosenRow = k; break; }
        }
      }
      if (chosenRow === null && this.viewerOptimistic && this.viewerOptimistic.kind === 'ship' && now - this.viewerOptimistic.at < 2500) {
        const r = this.viewerOptimistic.row;
        if (r >= 0 && r < total) chosenRow = r;
      }
      if (chosenRow === null && this.viewerConfirmedShipRow !== null && this.viewerConfirmedShipRow < total) {
        chosenRow = this.viewerConfirmedShipRow;
      }
      if (chosenRow === null) {
        const r = Math.min(Math.max(0, list.selectedAbs), Math.max(0, total - 1));
        chosenRow = r;
      }
      if (chosenRow !== null && leftLines.length > 0) this.viewerConfirmedShipRow = chosenRow;
      if (chosenRow !== null) ship = this.buildShipCard(slotForRow(chosenRow));
    }

    if (kind === 'person' && !person) return null;
    if (kind === 'ship' && !ship) return null;
    return {
      kind,
      title: kind === 'person' ? '人物情報' : '艦船情報',
      subtitle: kind === 'person' ? '左側檢視人物詳情，右側點選切換人物；按 ESC 返回情報選單' : '左側檢視艦船詳情，右側點選切換艦船；按 ESC 返回情報選單',
      list,
      person,
      ship,
    };
  }

  private buildVoyageLogSnapshot(now: number): VoyageLogSnapshot {
    // E47E log entries: 6 slots per page, row 1 pixel y = 0x28 + 0x30*i (40 + 48*i), wrap continuation at +16 with x >= 210;
    // paging buttons '前頁' (DG 0xA803) / '後頁' (DG 0xA808) printed at y = 0x148 (328).
    const buildLines = (cutoff: number): string[] => {
      const out: string[] = [];
      for (let i = 0; i < 6; i++) {
        const y0 = 40 + 48 * i;
        const l1 = this.readGridLineNearY(y0, 128, 448, cutoff, 5, 3);
        const l2 = this.readGridLineNearY(y0 + 16, 208, 448, cutoff, 5, 3);
        const merged = (l1 + (l2 ? l2.replace(/^\s+/, '') : '')).replace(/\s{2,}/g, ' ').trim();
        if (merged.length >= 2) out.push(merged);
      }
      return out;
    };
    const cutoff = Math.max(0, Math.max(this.voyageLogEnteredAt, this.voyageLogRedrawAt) - 350);
    let entries = buildLines(cutoff);
    if (entries.length === 0) entries = buildLines(Math.max(0, now - 5000));
    const prevLabel = this.dgCStrAt(0xa803, 8) || '前頁';
    const nextLabel = this.dgCStrAt(0xa808, 8) || '後頁';
    void prevLabel; void nextLabel;
    const footerTxt = this.readGridRowsInBand(320, 342, 125, 300, Math.max(0, this.voyageLogEnteredAt - 400), 3).join(' ');
    const count = this.dg16(0xa158);
    const cur = this.dg16(0xa160);
    let hasPrev = false, hasNext = false, prevIndex: number | null = null, nextIndex: number | null = null;
    if (count >= 2) {
      hasPrev = true; hasNext = true; prevIndex = 0; nextIndex = 1;
    } else if (footerTxt.includes('前') && footerTxt.includes('後')) {
      hasPrev = true; hasNext = true; prevIndex = 0; nextIndex = 1;
    } else if (footerTxt.includes('前') || (footerTxt === '' && count === 1)) {
      hasPrev = true; prevIndex = 0;
    } else if (footerTxt.includes('後')) {
      hasNext = true; nextIndex = 0;
    }
    return {
      title: '航海日誌',
      entries: entries.slice(0, 6),
      hasPrev,
      hasNext,
      prevIndex,
      nextIndex,
      cursorIndex: cur,
    };
  }

  private buildSeaChartSnapshot(_now: number): SeaChartSnapshot {
    const rawCols = this.dg16(0xbafe);
    const rawRows = this.dg16(0xbb00);
    const cols = rawCols >= 10 && rawCols <= 200 ? rawCols : 90;
    const rows = rawRows >= 5 && rawRows <= 100 ? rawRows : 45;
    const inCursor = GameModel.inStack(this.stackPairsNow(), 0x0fea, 0x5ed0, 0x6111, 36);
    const curIdx = this.dg16(0xa160);
    const cc = curIdx < cols * rows ? curIdx % cols : 0;
    const cr = curIdx < cols * rows ? Math.floor(curIdx / cols) : 0;
    const rawPtr = this.dg16(0xc2d4);
    const fleetPtr = rawPtr >= 0x2e76 && rawPtr < 0x2e76 + 133 * 70 ? rawPtr : 0x2e76;
    const pr = this.obs!.readDgroup(fleetPtr, 0x1c);
    const playerX = pr.length >= 4 ? (pr[0] | (pr[1] << 8)) : 0;
    const playerY = pr.length >= 4 ? (pr[2] | (pr[3] << 8)) : 0;
    const playerHeading = pr.length >= 0x1b ? pr[0x1a] : 0;

    // Discovered ports only: port_name_record +0x15 bit 0x10 (exact filter used by original 委任 port list 0FEA:321A).
    if (!this.portMapNamesCache || performance.now() - this.portMapNamesCacheAt > 5000) {
      const raw = this.obs!.readDgroup(0x5f54, 22 * 130);
      const out: Array<{ id: number; name: string; x: number; y: number }> = [];
      for (let i = 0; i < 130; i++) {
        const o = i * 22;
        if (raw.length < o + 22) break;
        if ((raw[o + 0x15] & 0x10) === 0) continue;
        const x = raw[o] | (raw[o + 1] << 8);
        const y = raw[o + 2] | (raw[o + 3] << 8);
        const nb = raw.subarray(o + 4, o + 19);
        const nul = nb.indexOf(0);
        const name = this.obs!.decodeKoeiTw(nul >= 0 ? nb.subarray(0, nul) : nb).trim();
        if (name) out.push({ id: i, name, x, y });
      }
      this.portMapNamesCache = out;
      this.portMapNamesCacheAt = performance.now();
    }
    return {
      title: '航海圖',
      cols, rows,
      cursorCol: cc, cursorRow: cr,
      mode: inCursor ? 'cursor' : 'view',
      playerX, playerY, playerHeading,
      ports: (this.portMapNamesCache ?? []).map((p) => ({ ...p })),
    };
  }

  /** Numeric [seg,off] stack pairs for stack range helpers when snapshot() hasn't passed `stack` in. */
  private stackPairsNow(): Array<[number, number]> {
    if (!this.obs || !this.obs.armed) return [];
    const st = this.obs.stack();
    const out: Array<[number, number]> = [];
    for (const s of st) {
      const idx = s.indexOf(':');
      if (idx <= 0) continue;
      const seg = parseInt(s.slice(0, idx), 16);
      const off = parseInt(s.slice(idx + 1), 16);
      if (Number.isFinite(seg) && Number.isFinite(off)) out.push([seg, off]);
    }
    return out;
  }

  private buildPortMapSnapshot(town: TownSnapshot, hud: HudSnapshot): PortMapSnapshot {
    return {
      title: `${hud.portName || ''} · 海港地圖`,
      portIndex: hud.portIndex,
      playerX: town.playerX,
      playerY: town.playerY,
      doors: town.doors.map((d) => ({ doorId: d.doorId, name: d.name, x: d.x, y: d.y, isOpen: d.isOpen })),
    };
  }

  private resolveBackdropKey(hud: HudSnapshot, lines: string[], subActive = false): string {
    if (this.scene === 'title') return 'title';
    if (this.gambleOilPrev && hud.portIndex < 130) {
      if (!this.backdropProbe || this.backdropProbe('gamble_hall')) return 'gamble_hall';
    }
    if (this.departOilPrev && hud.portIndex < 130) return 'harbor';
    // Tavern gambling full-screen painted hall (GRAPH block 27) drives the oil backdrop while its context is active.
    if (hud.portIndex < 130 && (this.scene === 'tavern' || this.scene === '?')
        && this.lastGambleBgAt > 0 && performance.now() - this.lastGambleBgAt < 30000 && !(this.menu.open && this.isFacilityTopMenuStack())) {
      if (!this.backdropProbe || this.backdropProbe('gamble_hall')) return 'gamble_hall';
    }
    if (subActive && hud.portIndex < 130) {
      if (this.scene && COVERED_FACILITIES.has(this.scene) && (!this.backdropProbe || this.backdropProbe(this.scene))) {
        return this.scene;
      }
      if (this.lastFacility && COVERED_FACILITIES.has(this.lastFacility) && (!this.backdropProbe || this.backdropProbe(this.lastFacility))) {
        return this.lastFacility;
      }
      return resolveTownBackdropKey(hud.portIndex, hud.cultureRegion, hud.areaId);
    }
    if (this.scene === 'info') {
      return hud.portIndex < 130 ? resolveTownBackdropKey(hud.portIndex, hud.cultureRegion, hud.areaId) : 'event_ocean';
    }
    if (this.scene === 'port' || ((this.scene === 'command_menu' || this.scene === 'system_menu' || this.scene === 'info_menu' || this.scene === 'fleet_menu') && hud.portIndex < 130)) {
      return resolveTownBackdropKey(hud.portIndex, hud.cultureRegion, hud.areaId);
    }
    if (COVERED_FACILITIES.has(this.scene)) {
      if (!this.backdropProbe || this.backdropProbe(this.scene)) return this.scene;
      return 'harbor';
    }
    if (this.scene === 'story' || (this.scene === '?' && this.storyCgKey)) {
      if (this.storyCgKey && performance.now() - this.storyCgAt < 120000
          && (!this.backdropProbe || this.backdropProbe(this.storyCgKey))) {
        return this.storyCgKey;
      }
      return this.resolveStoryBackdrop(hud, lines);
    }
    if (this.scene === 'duel') return 'duel_deck';
    if (this.scene === 'encounter') return 'event_ocean';
    if (this.scene === 'game_over') {
      const joined = lines.join(' ');
      return /失敗|溺死|遇難|破產|沉沒/.test(joined) ? 'story_shipwreck' : 'story_ending_voyage';
    }
    if (this.scene === 'sea') return hud.portIndex < 130 ? this.resolveStoryBackdrop(hud, lines) : 'event_ocean';
    if (this.scene === 'battle') return 'event_ocean';
    return 'harbor';
  }

  /**
   * Snapshot of observed state. Default maxAgeMs = 0 ALWAYS computes live (tests / scripts / macros
   * get un-cached ground truth). UI loop passes a small maxAgeMs (e.g. 45) to share one snapshot
   * across ticks and reuse slow-changing fleet/party/economy blocks for <=300ms, cutting DGROUP reads.
   */
  snapshot(maxAgeMs = 0): ModelSnapshot {
    const now = performance.now();
    if (maxAgeMs > 0 && this.snapCache && now - this.snapCacheAt < maxAgeMs) return this.snapCache;
    const hud = this.readHud();
    const sessionEnd = this.readSessionEnd(now, hud);
    if (sessionEnd) {
      const endSnap: ModelSnapshot = {
        scene: 'session_end',
        scope: this.scope,
        frames: [...this.frames],
        backdropKey: sessionEnd.backdropKey,
        townBackdropKey: 'title',
        hud,
        town: null, sea: null, battle: null, duel: null, economy: null,
        fleet: [], party: [], saveLoad: null, newGame: null,
        menu: { recordId: null, items: [], cursor: 0, count: 0, disabledMask: 0, open: false, verified: false, kind: 'none' },
        menuHandlerOnStack: false,
        yesNoPrompt: false,
        dialogue: { open: false, lines: [], rawLines: [], waiting: false, source: 'none' },
        portraits: { left: null, right: null },
        activeSpeakerSlot: null,
        graphicId: null,
        inlineCgKey: null,
        discoveryIndex: null,
        sessionEnd,
        listPicker: null,
        numPad: null,
        gridPicker: null,
        nameGrid: null,
        envSettings: null,
        ratioPanel: null,
        supply: null,
        gambleOil: null,
        infoScreensOil: false,
        infoMenuOil: false,
        landSelect: null,
        departOil: null,
        reportLines: [],
        infoViewer: null,
        voyageLog: null,
        seaChart: null,
        portMap: null,
        musicId: this.musicId,
        waitState: { atMenu: false, boxWaiting: false, listWaiting: false, townFree: false, anyKnownWait: false },
        covered: true,
        fallbackKind: 'none',
        fallbackReason: '',
        lost: this.obs?.lost ?? 0,
        armed: this.obs?.armed ?? false,
        lastUpdatedAt: now,
      };
      if (maxAgeMs > 0) { this.snapCache = endSnap; this.snapCacheAt = now; }
      return endSnap;
    }
    const town = this.readTown(hud.portIndex, hud.timeSlot);
    const useSlow = maxAgeMs > 0 && this.slowFleet !== null && now - this.slowCacheAt < 300;
    let economy: PortEconomySnapshot | null;
    let fleet: FleetShipSnapshot[];
    let party: PartyMemberSnapshot[];
    if (useSlow) {
      economy = this.slowEconomy;
      fleet = this.slowFleet!;
      party = this.slowParty!;
    } else {
      economy = this.readEconomy(hud.portIndex);
      fleet = this.readFleet(hud.heroIndex);
      party = this.readParty(hud.heroIndex);
      if (maxAgeMs > 0) {
        this.slowCacheAt = now;
        this.slowEconomy = economy;
        this.slowFleet = fleet;
        this.slowParty = party;
      }
    }

    const stack = this.stackParsed();
    const waitState = this.detectWaitState(stack);
    const st = this.obs?.armed ? this.obs.readState() : {};
    // Read menu variables directly from DGROUP (no polling-frame lag)
    const liveMenuCount = this.obs?.armed ? this.obs.readDgroupU16(0xa158) : (st.menu_count ?? this.menu.count);
    const menuCursor = this.obs?.armed ? this.obs.readDgroupU16(0xa160) : (st.menu_index ?? this.menu.cursor);
    const menuDisabled = this.obs?.armed ? this.obs.readDgroupU16(0xa14c) : (st.menu_disabled ?? this.menu.disabledMask);

    // menu loop / handler liveness on stack: 0FEA:0x3EE0..0x44C4 (40 deep to survive redraw frames)
    // menu_loop / menu_handler liveness on stack: 0FEA:0x3F50..0x44C4 (40 deep to survive redraw frames).
    // Deliberately EXCLUDES wait_input (0x3EE0..0x3F4F): 490B text boxes also call wait_input, and counting
    // 0x3EE0 frames here kept menuHandlerOnStack=true (and stale menu.open) during pure text boxes, stacking
    // menu buttons over dialogue and blocking landReportCovered. menu_loop via wait_input still exposes 0x3F5C.
    const menuHandlerOnStack = GameModel.inStack(stack, 0x0fea, 0x3f50, 0x44c4, 40);
    if (this.menu.open && !menuHandlerOnStack) {
      this.menuGoneFrames += 1;
      // Self-heal if menu_result was lost from ring or menu aborted without normal exit
      if (now - this.lastMenuOpenAt > 400 && this.menuGoneFrames >= 3) {
        this.menu.open = false;
        this.menu.verified = false;
        this.menu.kind = 'none';
      }
    } else {
      this.menuGoneFrames = 0;
    }
    if (menuHandlerOnStack && this.menu.open && liveMenuCount !== this.menu.count && this.menu.kind !== 'yesno') {
      this.menu.count = liveMenuCount;
    }

    // Stack signatures for un-representable screens
    const isTwoYesNoItems = liveMenuCount === 2 && this.menu.items.length >= 2
      && compactMenuLabel(this.menu.items[0]) === '是' && compactMenuLabel(this.menu.items[1]) === '否';
    // Whole yes_no_prompt function body range (0FEA:47FC..0x490B) on stack: true during its typewriter/draw phase
    // BEFORE menu_loop starts, not only after 0x48EC menu_handler call frame appears.
    const inYesNoPromptFn = !!(this.obs && this.obs.isInYesNoPromptLive?.());
    const yesNoPrompt = (inYesNoPromptFn
        && this.scene !== 'duel' && this.scene !== 'game_over' && this.scene !== 'story')
      || (this.menu.open && liveMenuCount === 2 && (
        (this.menu.kind === 'yesno' && GameModel.inStack(stack, 0x0fea, 0x48ec, 0x490b, 40))
        || isTwoYesNoItems
      ))
      || (GameModel.inStack(stack, 0x0fea, 0x48ec, 0x490b, 40) && menuHandlerOnStack && liveMenuCount === 2)
      || (inYesNoPromptFn && menuHandlerOnStack);
    const npLiveNow = this.obs && typeof this.obs.isInNumberPadLive === 'function' ? this.obs.isInNumberPadLive() : false;
    if (npLiveNow) this.lastNumPadLiveAt = now;
    const numericPad = npLiveNow || (now - this.lastNumPadLiveAt < 120);
    const nameGridOnStack = GameModel.inStack(stack, 0x2e09, 0x26a5, 0x2aa0, 16)
      || GameModel.inStack(stack, 0x0fea, 0x0121, 0x0298, 18)
      || liveMenuCount === 0x75;
    const captureNaming = GameModel.inStack(stack, 0x0fea, 0x0121, 0x0298, 18);
    // Authoritative list_menu wait-loop point (matches driver.py list_waiting). Avoid the wide
    // 0x5A24..0x5D20 heuristic stack sweep which false-triggers interactive_dos from stale stack words.
    const listMenuActive = waitState.listWaiting;
    const charSelectActive = GameModel.inStack(stack, 0x0fea, 0x46c7, 0x46d0, 16);

    // Save / Load detection from stack (save_game 0x6E50.., load_game 0x6C9F.., slot_list 0x6B63..)
    let saveLoadMode: 'load' | 'save' | null = null;
    for (let i = 0; i < Math.min(stack.length, 18); i++) {
      const [seg, off] = stack[i];
      if (seg === 0x0fea) {
        if (off >= 0x6c9f && off < 0x6e50) { saveLoadMode = 'load'; break; }
        if (off >= 0x6e50 && off < 0x7042) { saveLoadMode = 'save'; break; }
      }
    }
    if (saveLoadMode && (saveLoadMode !== this.lastSaveLoadMode || now - this.lastSaveSlotsFetchAt > 4000)) {
      void this.refreshSaveSlots();
    }
    this.lastSaveLoadMode = saveLoadMode;

    let saveLoad: SaveLoadSnapshot | null = null;
    if (saveLoadMode) {
      const isYesNoHere = GameModel.inStack(stack, 0x0fea, 0x48ec, 0x490b, 40) && liveMenuCount === 2;
      let stage: SaveLoadSnapshot['stage'] = isYesNoHere
        ? 'confirm'
        : (waitState.boxWaiting && !isYesNoHere)
          ? 'empty_notice'
          : 'list';
      // Hysteresis: once in confirm, hold for >=450ms unless clearly left menu_handler entirely
      if (stage === 'confirm') this.saveLoadConfirmSince = now;
      else if (this.saveLoadConfirmSince > 0 && now - this.saveLoadConfirmSince < 450 && liveMenuCount <= 2) {
        stage = 'confirm';
      }
      if (stage !== 'confirm' && stage !== 'empty_notice' && this.lastSaveLoadMode !== saveLoadMode) {
        this.saveLoadConfirmSince = 0;
      }
      if (stage === 'list' && liveMenuCount === 10) {
        this.lastSaveListCursor = Math.max(0, Math.min(9, menuCursor));
      }
      const slots = this.saveSlotsCache.map((sl) => {
        if (sl.empty || (sl.portName && !sl.portName.startsWith('港#'))) return sl;
        if (sl.portIndex === 0xff) return { ...sl, portName: '海上' };
        if (this.obs?.armed && sl.portIndex < 130) {
          const pn = this.obs.readDgroup(0x5f54 + sl.portIndex * 22 + 4, 15);
          const decoded = this.obs.decodeKoeiTw(pn);
          if (decoded) return { ...sl, portName: decoded };
        }
        return sl;
      });
      const slReady = stage !== 'list' || (liveMenuCount === 10 && (menuHandlerOnStack || this.menu.open || waitState.atMenu));
      saveLoad = { mode: saveLoadMode, stage, ready: slReady, cursor: this.lastSaveListCursor, slots };
    }

    // New Game detection from stack
    let inNewGame = this.scene === 'new_game';
    let inNameGrid = false;
    for (let i = 0; i < Math.min(stack.length, 16); i++) {
      const [seg, off] = stack[i];
      // 0x2E09:[0x26A5,0x2AA0) is name_grid_init + shared inner name-grid code used by BOTH hero naming AND shipyard 船名變更
      // (caller '1FD9:C894'). Only set inNameGrid here; hero naming is proven by its unique caller return '0FEA:663A'
      // (0x6635 lcall 2E09:2A38) in 0FEA:[0x663A,0x697A) below. Never let ship rename masquerade as newGame.
      if (seg === 0x2e09 && off >= 0x26a5 && off < 0x2aa0 && !captureNaming) { inNameGrid = true; }
      if (seg === 0x0fea && off >= 0x663a && off < 0x697a) { inNewGame = true; }
    }
    // Do not confuse captured-ship naming inside encounter with new-game name entry
    if (captureNaming || this.scene === 'encounter') inNewGame = false;

    if (inNewGame && !this.inNewGamePrev) {
      this.seenNameGridInNewGame = false;
      this.useDosNameGrid = false;
    }
    let newGame: NewGameSnapshot | null = null;
    if (inNewGame && !saveLoad) {
      if (inNameGrid) this.seenNameGridInNewGame = true;
      if (liveMenuCount === 6) this.pickedHero = Math.max(0, Math.min(5, menuCursor));
      if (inNameGrid) {
        // keep useDosNameGrid as chosen by user
      } else {
        this.useDosNameGrid = false;
      }
      const stage: NewGameSnapshot['stage'] = inNameGrid
        ? 'name_entry'
        : liveMenuCount === 6
          ? 'pick_hero'
          : liveMenuCount === 2
            ? (this.seenNameGridInNewGame ? 'confirm_final' : 'confirm_hero')
            : (this.seenNameGridInNewGame ? 'confirm_final' : 'pick_hero');
      const heroes: HeroProfileCard[] = [];
      for (let i = 0; i < 6; i++) {
        const cr = this.obs?.armed ? this.obs.readDgroup(0x12b6 + i * 50, 50) : new Uint8Array(0);
        const first = cr.length >= 13 ? this.obs!.decodeKoeiTw(cr.subarray(0, 13)).trim() : `主角${i + 1}`;
        const last = cr.length >= 26 ? this.obs!.decodeKoeiTw(cr.subarray(13, 26)).trim() : '';
        const age = cr.length > 0x2a ? cr[0x2a] : 18;
        const natIdx = cr.length > 0x31 ? (cr[0x31] & 0x0f) : i;
        const stats7 = cr.length >= 0x23
          ? [cr[0x1c], cr[0x1d], cr[0x1e], cr[0x1f], cr[0x20], cr[0x21], cr[0x22]]
          : [70, 70, 70, 70, 70, 70, 70];
        heroes.push({
          index: i,
          name: last ? `${first}・${last}` : first,
          age,
          nationality: NATIONALITIES[natIdx] ?? NATIONALITIES[i] ?? '其他',
          stats7,
          bio: HERO_BIOS[i] ?? '',
        });
      }
      const ngReady = stage === 'pick_hero'
        ? (liveMenuCount === 6 && this.menu.open && menuHandlerOnStack)
        : stage === 'name_entry'
          ? true
          : (liveMenuCount === 2 && menuHandlerOnStack);
      newGame = {
        stage,
        ready: ngReady,
        cursor: stage === 'pick_hero' && ngReady ? menuCursor : this.pickedHero,
        selectedHero: this.pickedHero,
        heroes,
        allowDosNameGrid: this.useDosNameGrid,
      };
      this.inNewGamePrev = true;
    } else {
      if (this.inNewGamePrev) {
        this.seenNameGridInNewGame = false;
        this.useDosNameGrid = false;
      }
      this.inNewGamePrev = false;
    }

    if (waitState.boxWaiting && !this.wasBoxWaiting && now - this.lastBoxEndAt > 250) {
      // New text box starting to type: keep only glyphs from the last 120ms (new box border/first chars)
      this.boxClearAt = now - 120;
    }
    if (!waitState.boxWaiting) { this.lastBoxEndAt = now; this.inlineCgKey = null; }
    this.wasBoxWaiting = waitState.boxWaiting;

    let bestLines = [...this.dialogue.lines];
    const boxLines = this.buildBoxLinesFromGlyphs(now);
    const inStory = this.scene === 'story' || this.frames.includes('story');
    if (yesNoPrompt) {
      // Filter fleet/cargo stat table lines (e.g. '250名 125名 125名 100% 212 212') so prompt text stays clean.
      const notStatRow = (l: string) => !/^\s*\d+\s*名/.test(l) && !/\d+\s*%/.test(l) && !/^\s*\d{2,}\s+\d+\s+\d+/.test(l);
      const bl = boxLines.filter((l) => !this.isHudStatusLine(l) && notStatRow(l));
      const rl = this.dialogue.rawLines.filter((l) => !this.isHudStatusLine(l) && notStatRow(l));
      const blAll = boxLines.filter((l) => !this.isHudStatusLine(l));
      bestLines = (bl.length > 0 ? bl : (rl.length > 0 ? rl : blAll)).slice(-2);
    } else if (inStory) {
      if (this.storyLines.length > 0) bestLines = [...this.storyLines];
      else if (boxLines.length > 0) bestLines = boxLines;
    } else if (waitState.boxWaiting) {
      if (boxLines.length > 0) bestLines = boxLines;
      else if (this.dialogue.rawLines.length > 0) bestLines = [...this.dialogue.rawLines].slice(-5);
    } else if (bestLines.length === 0 && boxLines.length > 0 && now - this.lastBoxEndAt < 3000) {
      bestLines = boxLines;
    } else if (this.dialogue.rawLines.length === 0 && this.glyphBuffer.size > 0) {
      const gl = this.rebuildGlyphLines();
      if (gl.length > 0) bestLines = gl;
    }
    const dlgOpen = this.scene === 'story' ? true : waitState.boxWaiting;
    this.dialogue.lines = bestLines;
    this.dialogue.open = dlgOpen;
    const dialogueCopy: DialogueState = {
      ...this.dialogue,
      open: dlgOpen,
      waiting: this.scene === 'story' ? true : waitState.boxWaiting,
      lines: [...bestLines],
      rawLines: [...this.dialogue.rawLines],
    };

    // Sea pure text prompt boxes (e.g. 發現新港口 sub_0FEA_490B) can leave stack scene name as '?':
    // when at sea with a pure box waiting and no menu on stack, still treat as sea scene for oil overlay.
    const isSeaBoxPage = waitState.boxWaiting && !this.menu.open && !menuHandlerOnStack;
    // DG[0xCAE] === 0xFF is ground-truth "at sea". Heuristic stack roots can report '?' for 20-60ms when
    // CPU runs an unnamed sea helper or a transient interrupt/data word on stack; keep sea context then.
    const seaNonInteractiveBlip = this.scene === '?' && !this.menu.open && !menuHandlerOnStack
      && !waitState.atMenu && !waitState.listWaiting;
    const isSeaScene = hud.portIndex === 0xff
      && (this.scene === 'sea' || this.scene === 'command_menu' || this.scene === 'system_menu'
        || this.scene === 'fleet_menu' || this.scene === 'info_menu' || isSeaBoxPage || seaNonInteractiveBlip);
    // F1 info_menu outer function scope (1FD9:0E33..0x0FDC): runs sub_menu_run 10-item menu plus sea/port_scene_enter &
    // scene_redraw after reports; keeping it covered avoids the >2s transition DOS valve on F1 report->menu redraws.
    const inInfoMenuFn = !saveLoad && !newGame && GameModel.inStack(stack, 0x1fd9, 0x0e33, 0x0fdc, 44);
    const sea = (isSeaScene || (inInfoMenuFn && hud.portIndex === 0xff)) ? this.readSea(hud.heroIndex, fleet) : null;
    const isBattleScene = this.scene === 'battle' && !this.frames.includes('duel');
    if (!isBattleScene) { this.gridSelStable = false; this.gridSelOffSince = -1; }
    const battle = isBattleScene ? this.readBattle(dialogueCopy) : null;
    const isDuelScene = this.scene === 'duel';
    const duel = isDuelScene ? this.readDuel(hud.heroIndex, dialogueCopy, now) : null;
    const townBackdropKey = resolveTownBackdropKey(hud.portIndex, hud.cultureRegion, hud.areaId);

    const menuView: ActiveMenu = {
      ...this.menu,
      count: this.menu.kind === 'yesno' ? 2 : liveMenuCount,
      cursor: menuCursor,
      disabledMask: menuDisabled,
      items: (() => {
        const cnt = this.menu.kind === 'yesno' ? 2 : liveMenuCount;
        if (this.menu.items.length >= cnt && cnt > 0) return this.menu.items.slice(0, cnt);
        return this.menu.items;
      })(),
    };
    // Only drop verified after several consecutive item-count mismatches (never on one transient
    // DGROUP read during menu redraw). Real close still clears immediately via menu_result / stack loss.
    if (menuView.kind !== 'yesno' && this.menu.open && menuView.verified && menuView.items.length !== menuView.count) {
      this.menuItemsMismatchTicks += 1;
      if (this.menuItemsMismatchTicks >= 4 || menuView.count > 30 || menuView.count === 0x75) menuView.verified = false;
    } else {
      this.menuItemsMismatchTicks = 0;
    }

    // Late verification rescue: if menu_open's batch check missed by a hair (single print interval jitter or
    // menu_load older than 2.5s), an open standard menu_loop with stable live count can still adopt its own
    // 0x3A6E menu_draw_items batch instead of falling back to DOS menu_subscreen for the entire menu session.
    if (this.menu.open && !menuView.verified && menuView.kind === 'standard' && menuHandlerOnStack
        && liveMenuCount >= 1 && liveMenuCount <= 20 && menuView.count === liveMenuCount) {
      const batchNow = this.captureDrawnMenuBatchRelaxed(now);
      if (batchNow.length === liveMenuCount) {
        this.menu.items = batchNow;
        this.menu.verified = true;
        menuView.items = batchNow.slice();
        menuView.verified = true;
      }
    }

    // Blackjack round menu (2E09:0695 -> lcall facility_menu_handler at 2E09:0739 -> return '2E09:073E'):
    // fixed DGROUP labels 0xB534='發牌' (idx 0 -> kernel deals card and loops) and 0xB539='停牌' (idx 1 -> kernel settles).
    // ESC (0xFF) is deliberately ignored by caller (`073E dec al; jne loop`) and redraws WITHOUT fresh 0x3A6E print_str
    // labels, which otherwise leaves items=[] and verified=false forever on a kernel-waiting menu. Exact return-IP pin.
    if (menuHandlerOnStack && liveMenuCount === 2 && !yesNoPrompt
        && GameModel.inStack(stack, 0x2e09, 0x073e, 0x073f, 40)) {
      menuView.items = ['發牌', '停牌'];
      menuView.count = 2;
      menuView.kind = 'standard';
      menuView.verified = true;
      menuView.disabledMask = 0;
      this.menu.items = menuView.items.slice();
      this.menu.verified = true;
    }

    const topMenuStack = this.isFacilityTopMenuStack(stack);
    // Track facility subscreens (entered when leaving top menu inside a facility scene)
    if (COVERED_FACILITIES.has(this.scene)) {
      if (topMenuStack && this.menu.open && this.menu.verified) this.facilitySubscreen = false;
      else if (!topMenuStack && (this.menu.open || waitState.listWaiting || listMenuActive || this.inSubWindow || this.facilitySubscreen)) {
        this.facilitySubscreen = true;
      }
    }

    const menuVerifiedOk = menuView.open && menuView.verified && menuView.count >= 1 && menuView.count <= 20;
    // Naval battle hex-grid cursor selection (`character_select` mc=156, 13x12) belongs on the Three.js
    // battleIso sand table with real-key cursor stepping / canvas hex picking, never on DOS.
    const battleHexSelectIn = isBattleScene && this.scene === 'battle' && charSelectActive
      && (liveMenuCount > 20 || !!battle?.selectingGrid);
    const complexBlocker = numericPad || nameGridOnStack || listMenuActive || (charSelectActive && !battleHexSelectIn);

    // Sub-screen oil widgets (all read-only; excluded scopes fall straight through to original fallback rules below):
    // Excluded scopes: saveLoad/newGame (handled above), duel/encounter/game_over/story/title, captureNaming, nameGridOnStack.
    // Lifetime-stable list_menu loop presence across deep row redraws: 0x5AA6..0x5CD1 spans 5AA6 inner loop,
    // key poll (0x5AC4), post-key cursor redraw (0x5B62) and list_menu outer loop return (0x5C95). Unlike narrow
    // top-10 0x5AC4 listWaiting, it never drops false while list_menu 4F47 calls deep price/goods format callbacks.
    const listLoopStable = GameModel.inStack(stack, 0x0fea, 0x5aa6, 0x5cd1, 44);
    const lsSlotNow = listLoopStable ? this.dg16(0xbd94) : 0;
    const pageStartNow = listLoopStable ? this.dg16(0x10b0 + 10 * lsSlotNow) : -1;
    const listEntryEdge = listLoopStable && !this.listWaitingPrev;
    const listPageEdge = listLoopStable && !listEntryEdge && this.lastListPageStartVal !== -1 && pageStartNow !== this.lastListPageStartVal;
    this.lastListPageStartVal = listLoopStable ? pageStartNow : -1;
    if (listEntryEdge || listPageEdge) {
      this.listEnteredAt = now;
      this.listPageCutoffAt = Math.max(0, now - 320);
      if (listEntryEdge) this.lastGoodListSnap = null;
      // Purge ONLY stale cells (older than cutoff) inside list window rectangle.
      if (lsSlotNow <= 20) {
        const g = this.listGeom(lsSlotNow);
        const vis = Math.min(20, Math.max(1, this.dg16(0xa158)));
        const maxRows = this.dg16(0x10ae + 10 * lsSlotNow);
        const yBottom = g.baseY + 16 * Math.max(vis, Math.min(20, Math.max(vis, maxRows))) + 8;
        for (const [k, v] of this.screenGrid) {
          if (v.x >= g.xMin - 8 && v.x < g.xMax + 4 && v.y >= g.baseY - 38 && v.y < yBottom && v.at < this.listPageCutoffAt) this.screenGrid.delete(k);
        }
      }
    }
    this.listWaitingPrev = listLoopStable;
    if (!listLoopStable) this.lastGoodListSnap = null;
    if (waitState.boxWaiting && !this.boxWaitingPrev && (this.boxEnteredAt < 0 || now - this.boxEnteredAt > 600)) this.boxEnteredAt = now;
    this.boxWaitingPrev = waitState.boxWaiting;
    if (numericPad && !this.numpadPrev) { this.numpadEnteredAt = now; this.numPadMinCache.at = -1; }
    this.numpadPrev = numericPad;
    // Post-battle spoils (encounter) now also use verified oil sub-widgets (list_menu with real rows,
    // 0xBDCC character_select rects, verified menus, 592A numpad, 0FEA:0289 capture naming, yes_no).
    const subOverlayScopeOk = !saveLoad && !newGame && !captureNaming && !nameGridOnStack
      && this.scene !== 'duel' && this.scene !== 'game_over'
      && this.scene !== 'title' && this.scene !== 'story';
    const inSupplyGridStack = GameModel.inStack(stack, 0x1fd9, 0x80a1, 0x81a0, 32);
    const inSupplyFnFull = GameModel.inStack(stack, 0x1fd9, 0x80a1, 0x81a4, 32);
    if (inSupplyFnFull && !this.supplyFnPrev) this.supplyModeCache = 0;
    this.supplyFnPrev = inSupplyFnFull;
    if (inSupplyFnFull) {
      // Mode label is printed by kernel at set_cursor(0x10, 0x30) inside toggle rect (128..192, 48..64):
      // '裝  上' (0xB024) = mode 0 裝上, '卸  下' (0xB02D) = mode 1 卸下.
      const mt = this.readGridRowsInBand(40, 70, 118, 198, now - 5000, 2).join('');
      if (mt.includes('卸')) this.supplyModeCache = 1;
      else if (mt.includes('裝')) this.supplyModeCache = 0;
    }
    const keeperGuess = (this.lastKeeperBlock >= 6 && this.lastKeeperAt > 0 && now - this.lastKeeperAt < 60000) ? this.lastKeeperBlock : null;
    // 592A/5597 numeric keypad is the exact same kernel routine in town, sea, battle, encounter and story:
    // oil NumberPadDialog covers all of them (except saveLoad/newGame custom scopes and active quickSupply macro).
    const numPadSnap: NumPadSnapshot | null = (numericPad && !saveLoad && !newGame
      && (!this.numpadOverlayProbe || this.numpadOverlayProbe()))
      ? this.buildNumPadSnapshot(now, keeperGuess) : null;

    // Phase 1+2 dedicated oil covers (all zero guest RAM writes; real keys only):
    // - nameGrid: name_grid_init (2E09:26A5) outside newGame / captureNaming (captureNaming left on DOS until Phase 4).
    // - envSettings: system_menu 環境設定 character_select (stack return '1FD9:17B3', count 10).
    // - ratioPanel: 糧食分配 4-button water/food slider (stack return '1FD9:0B93', count 4) and
    //   水手比例 L2 6-button 3-job ratio slider (stack return '0FEA:F3EB', count 6).
    const nameGridSnap: NameGridSnapshot | null = (!saveLoad && !newGame && (!captureNaming || GameModel.inStack(stack, 0x0fea, 0x0289, 0x028a, 24)) && !numericPad
      && liveMenuCount === 0x75 && GameModel.inStack(stack, 0x2e09, 0x26a5, 0x2aa0, 24) && !waitState.boxWaiting)
      ? this.buildNameGridSnapshot(stack) : null;
    // 環境設定 1FD9:173F (demo_or_option) fixed 10-index panel (0..1 表示效果, 2..3 BGM, 4/5 滑鼠, 6/7 海上移動, 8/9 海上速度).
    // Cover the whole function stack range so initial ems_image_to_screen / row draw (0x1773..0x17A3, before charSelectActive)
    // and slider redraw windows also stay on oil EnvSettings (including when opened from title main menu).
    const envSettingsSnap: EnvSettingsSnapshot | null = (!nameGridSnap && !saveLoad && !newGame && !numericPad && !listLoopStable && !waitState.boxWaiting
      && GameModel.inStack(stack, 0x1fd9, 0x173f, 0x17ef, 40) && (charSelectActive || !this.menu.open || liveMenuCount === 10))
      ? this.buildEnvSettingsSnapshot() : null;
    const ratioFoodIn = charSelectActive && liveMenuCount === 4 && GameModel.inStack(stack, 0x1fd9, 0x0b93, 0x0b94, 30);
    const ratioSailorIn = charSelectActive && liveMenuCount === 6 && GameModel.inStack(stack, 0x0fea, 0xf3eb, 0xf3ec, 30);
    const ratioPanelSnap: RatioPanelSnapshot | null = (!nameGridSnap && !envSettingsSnap && !saveLoad && !newGame && !numericPad && !listLoopStable && !waitState.boxWaiting
      && (ratioFoodIn || ratioSailorIn))
      ? this.buildRatioPanelSnapshot(ratioFoodIn ? 'food' : 'sailor', now) : null;
    // F1 viewer loops (人物情報 D81F / 艦船情報 D7E8): side-by-side detail card + persistent list_menu selector.
    const inPersonViewerLoop = GameModel.inStack(stack, 0x0fea, 0xd827, 0xd840, 40);
    const inShipViewerLoop = GameModel.inStack(stack, 0x0fea, 0xd806, 0xd81b, 40);
    const viewerKind: 'person' | 'ship' | '' = inPersonViewerLoop ? 'person' : (inShipViewerLoop ? 'ship' : '');
    if (viewerKind !== this.viewerSessionKind) {
      this.viewerSessionKind = viewerKind;
      this.viewerSessionStartAt = viewerKind ? now : -1e9;
      this.viewerConfirmedCharId = null;
      this.viewerConfirmedShipRow = null;
      this.viewerOptimistic = null;
      this.lastInfoViewerSnap = null;
    }
    let infoViewerSnap: InfoViewerSnapshot | null = null;
    if (subOverlayScopeOk && !numericPad && viewerKind) {
      if (listLoopStable) {
        const freshList = this.buildListPickerSnapshot(now, keeperGuess);
        if (freshList && (freshList.rows.some((r) => r.text.trim().length > 0) || now - this.listEnteredAt < 700)) {
          const built = this.buildInfoViewerSnapshot(viewerKind, freshList, now);
          if (built) {
            infoViewerSnap = built;
            this.lastInfoViewerSnap = built;
            this.lastInfoViewerAt = now;
          }
        } else if (this.lastInfoViewerSnap && now - this.lastInfoViewerAt < 2500) {
          infoViewerSnap = this.lastInfoViewerSnap;
        }
      } else if (this.lastInfoViewerSnap && now - this.lastInfoViewerAt < 2000) {
        // 60ms C999/C303 draw window between list_menu sessions: keep last panel + refresh card without flicker.
        const prev = this.lastInfoViewerSnap;
        const mergedList: ListPickerSnapshot = { ...prev.list, cursor: this.dg16(0xa160) };
        const refreshed = this.buildInfoViewerSnapshot(viewerKind, mergedList, now);
        infoViewerSnap = refreshed ?? prev;
      }
    }

    const listSnapRaw: ListPickerSnapshot | null = (!numPadSnap && !infoViewerSnap && listLoopStable && subOverlayScopeOk && !numericPad)
      ? this.buildListPickerSnapshot(now, keeperGuess) : null;
    let listSnap: ListPickerSnapshot | null = null;
    if (!numPadSnap && !infoViewerSnap && listLoopStable && subOverlayScopeOk) {
      if (listSnapRaw && listSnapRaw.rows.some((r) => r.text.trim().length > 0)) {
        listSnap = listSnapRaw;
        this.lastGoodListSnap = listSnapRaw;
      } else if (this.lastGoodListSnap) {
        // Brief redraw/typewriter gap where fresh row text is momentarily empty: keep last good rows with live cursor.
        const good = this.lastGoodListSnap;
        const liveCur = this.dg16(0xa160);
        const mergedPageStart = listSnapRaw ? listSnapRaw.pageStart : good.pageStart;
        listSnap = { ...good, cursor: liveCur, pageStart: mergedPageStart, selectedAbs: mergedPageStart + liveCur };
      } else if (listSnapRaw && now - this.listEnteredAt < 2000) {
        // Initial open grace (up to 2s): show list panel while rows are still being drawn.
        listSnap = listSnapRaw;
      }
      // Else: genuinely empty list for >2s with no valid rows -> listSnap stays null -> complexBlocker shows DOS safely.
    }
    const diceKeepLoopIn = !saveLoad && !newGame && this.scene !== 'story' && !waitState.boxWaiting && !numericPad
      && GameModel.inStack(stack, 0x2e09, 0x1589, 0x15a0, 24);
    const signalToggleLoopIn = isBattleScene && !waitState.boxWaiting && !numericPad
      && GameModel.inStack(stack, 0x0000, 0xb400, 0xb406, 24);
    const gridSnap: GridPickerSnapshot | null = (!numPadSnap && !listSnap && !infoViewerSnap && (charSelectActive || diceKeepLoopIn || signalToggleLoopIn) && subOverlayScopeOk
      && !nameGridSnap && !envSettingsSnap && !ratioPanelSnap
      && (this.scene !== 'battle' || signalToggleLoopIn) && this.scene !== 'system_menu' && !inSupplyGridStack && !inSupplyFnFull)
      ? this.buildGridPickerSnapshot(now, keeperGuess, stack) : null;
    this.lastGridSnapForPriceHarvest = gridSnap;
    const supplySnap: SupplyPanelSnapshot | null = (inSupplyFnFull && hud.portIndex < 0xff && !saveLoad && !newGame
      && !captureNaming && this.scene !== 'story' && !waitState.boxWaiting
      && (liveMenuCount >= 8 || this.lastSupplyRowsCache.length > 0))
      ? this.buildSupplyPanelSnapshot(liveMenuCount, menuCursor, now) : null;
    // Initial session scene_dispatch (callers: game_start 0x76C1->0x76C4 and quit-to-title return 0x770E->0x7713):
    // pure initial port_scene_enter / sea_scene_enter draw after title_flow. Never let its 2s uncovered window
    // trip the never-dead DOS valve (new game first town used to flash DOS for ~2.7s).
    const inMainMenuHandler = GameModel.inStack(stack, 0x0fea, 0x465e, 0x465f, 30) && GameModel.inStack(stack, 0x0fea, 0x72d2, 0x72d3, 30) && liveMenuCount === 4 && !yesNoPrompt;
    const sessionSceneEnterIn = !saveLoad && !newGame && !listMenuActive && !numericPad
      && (GameModel.inStack(stack, 0x0fea, 0x76c4, 0x76c5, 40) || GameModel.inStack(stack, 0x0fea, 0x7713, 0x7714, 40));
    // Post-battle / encounter return-to-sea pure scene redraw (0FEA:1181 wrapper calls encounter at 0x1206 -> ret '0FEA:1209';
    // encounter calls sea_scene_enter at 0x1175 -> ret '0FEA:117A' and play_music). Non-interactive draw+music lasting ~2.9s
    // previously fell into encounter_transition and tripped the 2s DOS safety valve -> 3s DOS flash at spoils exit.
    const postBattleSeaEnterIn = !saveLoad && !newGame && hud.portIndex === 0xff && !listMenuActive && !numericPad
      && GameModel.inStack(stack, 0x0fea, 0x1209, 0x120a, 44);
    // Tavern gambling hall & both games (verified stack function ranges from exe_map):
    // hall 1FD9:7701..0x7802 (257B), dice 2E09:085D..0x09C7 (362B), cards 2E09:1BD0..0x1D2C (348B).
    const gambleOilIn = !saveLoad && !newGame && hud.portIndex < 0xff && this.scene !== 'story'
      && (GameModel.inStack(stack, 0x1fd9, 0x7701, 0x7802, 44)
        || GameModel.inStack(stack, 0x2e09, 0x085d, 0x09c7, 44)
        || GameModel.inStack(stack, 0x2e09, 0x1bd0, 0x1d2c, 44));
    this.gambleOilPrev = gambleOilIn;
    const landCount = liveMenuCount;
    const landSelectSnap: LandSelectSnapshot | null = (GameModel.inStack(stack, 0x0fea, 0x37d1, 0x382b, 24) && landCount >= 1 && landCount <= 8 && !waitState.boxWaiting && !numericPad && hud.portIndex === 0xff)
      ? (() => {
          const pts: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < landCount; i++) pts.push({ x: this.dg16(0x538 + 2 * i), y: this.dg16(0x53a + 2 * i) });
          const cur = menuCursor < landCount ? menuCursor : 0;
          return { count: landCount, cursor: cur, points: pts };
        })()
      : null;
    const infoScreensIn = !saveLoad && !newGame && this.scene !== 'story'
      && GameModel.inStack(stack, 0x1fd9, 0x9cbc, 0x9d3d, 44);
    const departOilIn = !saveLoad && !newGame && this.scene !== 'story' && this.scene !== 'title'
      && GameModel.inStack(stack, 0x1fd9, 0x7a72, 0x7cf3, 44);
    this.departOilPrev = departOilIn;

    // F1 航海日誌 (0FEA:E47E)
    const voyageLogIn = subOverlayScopeOk && !waitState.boxWaiting && !this.menu.open
      && (GameModel.inStack(stack, 0x1fd9, 0x0fc2, 0x0fc3, 44) || GameModel.inStack(stack, 0x0fea, 0xe47e, 0xe788, 24));
    if (voyageLogIn && !this.voyageLogPrevIn) {
      this.voyageLogEnteredAt = now;
      this.voyageLogRedrawAt = -1e9;
    }
    this.voyageLogPrevIn = voyageLogIn;
    const voyageLogSnap: VoyageLogSnapshot | null = voyageLogIn ? this.buildVoyageLogSnapshot(now) : null;

    // F1 航海圖 (0FEA:DC2E) + shared 5F74/5ED6 map-grid viewer loop (also used by sea 定點 '5' at 2E09:3192 and
    // sea F3 偵察 map view via 1FD9:000C -> caller 1FD9:004A). Never let bare scene==='sea' oil cover hide it.
    const seaChartIn = subOverlayScopeOk && !this.menu.open && !waitState.boxWaiting && !listMenuActive && !numericPad
      && (GameModel.inStack(stack, 0x1fd9, 0x0fbb, 0x0fbc, 44) || GameModel.inStack(stack, 0x0fea, 0xdc2e, 0xde70, 30)
        || GameModel.inStack(stack, 0x0fea, 0x5ed0, 0x6111, 40));
    const seaChartSnap: SeaChartSnapshot | null = seaChartIn ? this.buildSeaChartSnapshot(now) : null;

    // F1 海港地圖 (0FEA:E10F)
    const portMapIn = subOverlayScopeOk && !this.menu.open && !waitState.boxWaiting && hud.portIndex < 130
      && (GameModel.inStack(stack, 0x1fd9, 0x0fc9, 0x0fca, 44) || GameModel.inStack(stack, 0x0fea, 0xe10f, 0xe35f, 24));
    const portMapSnap: PortMapSnapshot | null = (portMapIn && town) ? this.buildPortMapSnapshot(town, hud) : null;
    let landReportCovered = false;

    let covered = false;
    let fallbackKind: FallbackKind = 'transition';
    let fallbackReason = 'scene_transition';

    if (!this.obs?.armed) {
      fallbackReason = 'observer_booting';
      fallbackKind = 'transition';
    } else if (saveLoad) {
      // Custom 10-slot ledger + confirm modal; only fall back if an unknown sub-window is active
      if (!numericPad && !listMenuActive) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else {
        fallbackKind = 'interactive_dos';
        fallbackReason = 'saveload_subscreen';
      }
    } else if (newGame) {
      if (nameGridOnStack) {
        if (newGame.allowDosNameGrid) {
          covered = false;
          fallbackKind = 'interactive_dos';
          fallbackReason = 'name_entry_dos';
        } else {
          covered = true;
          fallbackKind = 'none';
          fallbackReason = '';
        }
      } else if (numericPad || listMenuActive) {
        covered = false;
        fallbackKind = 'interactive_dos';
        fallbackReason = 'newgame_subscreen';
      } else {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      }
    } else if (numPadSnap) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (nameGridSnap) {
      // name_grid_init cursor loop runs on its own read_key loop (not menu_loop); oil NameGridPicker drives
      // real direction keys + ONE Enter. Never fall through to complexBlocker DOS name_grid.
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (envSettingsSnap || ratioPanelSnap) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (infoViewerSnap) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (voyageLogSnap) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (seaChartSnap) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (portMapSnap) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (listSnap) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (gridSnap) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if ((sessionSceneEnterIn || postBattleSeaEnterIn) && !this.menu.open && !menuHandlerOnStack && !waitState.boxWaiting && !yesNoPrompt) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (supplySnap) {
      // Harbor 補給 entire 1FD9:80A1 function scope stays on oil SupplyPanel (and oil NumberPad when manual):
      // grid redraws and 裝上/卸下 sub-calls never fall into complexBlocker / facilitySubscreen DOS.
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (inSupplyFnFull) {
      // Brief 80A1 entry window before kernel populates supply grid item count (mc still old top-menu value):
      // stay oil-covered without mounting an empty 0-row panel; SupplyPanel mounts next tick with real rows.
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (gambleOilIn) {
      // Gambling hall + game animation/transition gaps stay on oil gamble_hall + oil prompt/menu/numpad/status UI.
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (landSelectSnap) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (infoScreensIn || inInfoMenuFn) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (departOilIn) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (complexBlocker) {
      // Universal hard rule: name grid (outside NG), numeric pad, list_menu, character_select -> show DOS
      covered = false;
      fallbackKind = 'interactive_dos';
      fallbackReason = numericPad ? 'numeric_pad' : nameGridOnStack ? 'name_grid' : listMenuActive ? 'list_menu' : 'character_select';
    } else if (yesNoPrompt && subOverlayScopeOk) {
      // yes_no_prompt (repair quote / spend confirm etc.) is now oil-covered via buildYesNoBar;
      // post-battle encounter, newGame, saveLoad, story, duel are excluded via subOverlayScopeOk.
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (menuVerifiedOk && menuView.kind === 'standard' && !yesNoPrompt && subOverlayScopeOk) {
      // Verified non-top menu_handler sub-menus (shipyard conversion rec 23, tavern girl topics, system options, etc.)
      // carry exact 0x3A6E item labels + matching count, so they are safe to draw as oil buttons.
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (waitState.boxWaiting && !this.menu.open && !menuHandlerOnStack && hud.portIndex < 130 && subOverlayScopeOk
        && !inYesNoPromptFn // never steal a yes_no_prompt typewriter/draw frame into a multi-column report box
        && !stack.some(([seg, off]) => seg === 0x2e09 && off === 0x680c)) { // D1 discovery has its own #discovery-card; keep legacy bubble height (0 overlap)
      // Land pure text / multi-column report boxes (e.g. F1 主公情報, tax notice, tavern rumor, fortune text) -> oil dialogue/report.
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
      landReportCovered = true;
    } else if (inMainMenuHandler) {
      menuView.open = true;
      menuView.kind = 'standard';
      menuView.items = GameModel.TITLE_RECORD56_FOUR.slice();
      menuView.count = 4;
      menuView.verified = true;
      menuView.disabledMask = menuDisabled;
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
      // Main menu handler frames also prove the normal title main menu was reached (must precede/inside chain,
      // otherwise clean boot straight onto main menu never sets reachedTitleOnce and blocks sessionEnd latching).
      this.reachedTitleOnce = true;
    } else if (this.scene === 'title') {
      const hasMainMenu = menuVerifiedOk && menuView.count === 4
        && menuView.items.length >= 4 && compactMenuLabel(menuView.items[0]).includes('繼續');
      if (hasMainMenu) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (yesNoPrompt) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (this.reachedTitleOnce && !this.frames.includes('slot_select') && waitState.atMenu) {
        fallbackReason = 'title_subscreen';
        fallbackKind = 'interactive_dos';
      } else {
        fallbackReason = 'title_transition';
        fallbackKind = 'transition';
      }
      if (hasMainMenu) this.reachedTitleOnce = true;
    } else if (this.scene === 'port' && hud.portIndex < 130) {
      if (topMenuStack && menuVerifiedOk) {
        // command menus from hub are command_menu scene; port scene with a menu is usually a prompt
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (yesNoPrompt) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (!this.menu.open && !waitState.atMenu && !this.inSubWindow && !this.facilitySubscreen) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (menuVerifiedOk && !topMenuStack && waitState.boxWaiting) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else {
        fallbackReason = 'port_subscreen';
        fallbackKind = 'interactive_dos';
      }
    } else if (hud.portIndex < 130 && !this.menu.open && !waitState.boxWaiting && subOverlayScopeOk && !numericPad && !listMenuActive && !yesNoPrompt
        && GameModel.inStack(stack, 0x1fd9, 0x0f28, 0x0f37, 44)) {
      // F1 自艦隊情報 land exit port_scene_enter redraw window (1FD9:0F2F lcall port_scene_enter -> return 0xF34).
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if ((hud.portIndex < 130 || (hud.portIndex === 0xff && !isBattleScene)) && !this.menu.open && !waitState.boxWaiting && subOverlayScopeOk && !numericPad && !listMenuActive && !yesNoPrompt
        && (GameModel.inStack(stack, 0x0fea, 0xd248, 0xd36c, 44) || GameModel.inStack(stack, 0x0fea, 0xd7be, 0xd7e8, 44))) {
      // F1 自艦隊情報 (0FEA:D7BE -> call D248 at 0xD7DB) report draw window before sub_0FEA_490B opens boxWaiting.
      // Disassembly of D248 verifies zero menu/list/character_select/keypad calls inside (only drawing + print_message
      // + 490B text box at 0xD368), so holding oil cover here eliminates the ~1s DOS flash during report draw.
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if ((this.scene === 'command_menu' || this.scene === 'system_menu' || this.scene === 'info_menu' || this.scene === 'fleet_menu') && hud.portIndex < 130) {
      if (menuVerifiedOk) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (yesNoPrompt) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (!this.menu.open && !waitState.atMenu && !this.inSubWindow) {
        // Brief moment between choosing an item and sub-screen opening: give DOS fallback after hysteresis
        fallbackReason = 'port_menu_transition';
        fallbackKind = 'transition';
      } else {
        fallbackReason = this.scene === 'system_menu' ? 'system_options' : 'menu_subscreen';
        fallbackKind = 'interactive_dos';
      }
    } else if (isSeaScene && sea) {
      if (numericPad || nameGridOnStack) {
        fallbackReason = 'sea_hard_subscreen';
        fallbackKind = 'interactive_dos';
      } else if (isSeaBoxPage && !numericPad && !nameGridOnStack) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (this.scene === 'sea' && !this.menu.open && !this.inSubWindow && !this.facilitySubscreen) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (this.menu.open && !menuView.verified && !yesNoPrompt && menuView.kind !== 'yesno') {
        // Genuinely unverified sea menu stays on DOS so items are never drawn wrong
        fallbackReason = 'sea_menu_unverified';
        fallbackKind = 'interactive_dos';
      } else if (menuVerifiedOk || yesNoPrompt || isSeaBoxPage || waitState.boxWaiting) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (!this.menu.open && !waitState.listWaiting) {
        // Brief unnamed stack frame / menu transition at sea: keep fallbackKind='transition' (retains the
        // 2000ms never-dead DOS valve against real stuck screens), while main.ts keeps drawing the live
        // ocean + sea HUD without dimming or revealing DOS for transient <2s blips.
        fallbackReason = seaNonInteractiveBlip ? 'sea_unknown_frame' : 'sea_transition';
        fallbackKind = 'transition';
      } else {
        fallbackReason = 'sea_subscreen';
        fallbackKind = 'interactive_dos';
      }
    } else if (isDuelScene && duel) {
      if (menuView.open && !menuView.verified && menuView.count <= 20 && menuView.count > 0 && !yesNoPrompt) {
        fallbackReason = 'duel_menu_unverified';
        fallbackKind = 'interactive_dos';
      } else if (numericPad) {
        fallbackReason = 'duel_subscreen';
        fallbackKind = 'interactive_dos';
      } else {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      }
    } else if (isBattleScene && battle && battle.fleets.length > 0) {
      if (battleHexSelectIn || battle.selectingGrid || (this.scene === 'battle' && !this.menu.open && menuView.count > 20 && menuHandlerOnStack)) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (menuVerifiedOk || yesNoPrompt || waitState.boxWaiting) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (!this.menu.open && !this.inSubWindow) {
        fallbackReason = 'battle_active';
        fallbackKind = 'transition';
      } else {
        fallbackReason = 'battle_subscreen';
        fallbackKind = 'interactive_dos';
      }
    } else if (this.scene === 'encounter' || this.scene === 'game_over') {
      const plainTextPage = waitState.boxWaiting && !this.menu.open && !menuHandlerOnStack;
      if (this.scene === 'encounter') {
        // Post-battle spoils widgets (nameGrid/listPicker/gridPicker/numPad/yesNo/verified menus) were already
        // handled by branches above. Between them keep a clean oil transition (2000ms never-dead valve intact)
        // instead of sticky encounterDosFlow interactive_dos DOS flashes between steps.
        if (plainTextPage) {
          covered = true;
          fallbackKind = 'none';
          fallbackReason = '';
        } else {
          covered = false;
          fallbackKind = 'transition';
          fallbackReason = 'encounter_transition';
        }
      } else if (menuVerifiedOk && this.scene === 'game_over') {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (!this.menu.open && !waitState.atMenu && !this.inSubWindow && !this.dialogue.open) {
        fallbackReason = 'encounter_transition';
        fallbackKind = 'transition';
      } else {
        fallbackReason = 'game_over_subscreen';
        fallbackKind = 'transition';
      }
    } else if (this.scene === 'story') {
      if (menuVerifiedOk || yesNoPrompt || !this.menu.open) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else {
        fallbackReason = 'story_menu_unverified';
        fallbackKind = 'interactive_dos';
      }
    } else if (COVERED_FACILITIES.has(this.scene)) {
      if (this.backdropProbe && !this.backdropProbe(this.scene)) {
        fallbackReason = 'missing_backdrop';
        fallbackKind = 'interactive_dos';
      } else if (GameModel.inStack(stack, 0x0fea, 0xb5ce, 0xb5f4, 40) && !this.menu.open && !waitState.boxWaiting
          && !numericPad && !nameGridOnStack && !listMenuActive && !charSelectActive) {
        // Back on the facility_menu top wrapper (0FEA:B5CE..B5F4) mid-redraw before menu.open fires:
        // never emit 200ms interactive_dos 'facility_subscreen' / 'facility_transition' here.
        this.facilitySubscreen = false;
        covered = false;
        fallbackKind = 'transition';
        fallbackReason = 'top_menu_redraw';
      } else if (GameModel.inStack(stack, 0x0fea, 0xb6e0, 0xb6ed, 32) && !this.menu.open && !waitState.boxWaiting
          && !numericPad && !nameGridOnStack && !listMenuActive && !charSelectActive) {
        // facility_menu_redraw between sub-item return and facility_menu re-open: stay off 200ms DOS valve.
        this.facilitySubscreen = false;
        covered = false;
        fallbackKind = 'transition';
        fallbackReason = 'top_menu_redraw';
      } else if (this.facilitySubscreen || (!topMenuStack && (this.menu.open || this.inSubWindow))) {
        // Inside a facility sub-screen (buy/sell/shipyard/inn sleep prompt etc.): keep DOS until back at top menu
        if (yesNoPrompt && !topMenuStack) {
          // During a facility sub-screen, keep context on DOS unless it's a lone prompt with no other window
          covered = false;
          fallbackKind = 'interactive_dos';
          fallbackReason = 'facility_subscreen';
        } else if (!this.menu.open && !waitState.atMenu && !waitState.boxWaiting && !this.inSubWindow && !topMenuStack) {
          // Command handler running animation/message before returning to top menu; brief transition
          fallbackReason = 'facility_transition';
          fallbackKind = 'transition';
        } else {
          covered = false;
          fallbackKind = 'interactive_dos';
          fallbackReason = 'facility_subscreen';
        }
      } else if (menuVerifiedOk || yesNoPrompt) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (!this.menu.open && !waitState.atMenu && !this.inSubWindow) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else {
        fallbackReason = 'facility_transition';
        fallbackKind = 'interactive_dos';
      }
    } else if (this.scene === 'info' || this.scene === 'info_menu' || this.scene === 'fleet_menu') {
      if (menuVerifiedOk) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else {
        fallbackReason = 'info_subscreen';
        fallbackKind = 'interactive_dos';
      }
    } else {
      // Unknown or transitional scene: let the transition safety valve reveal DOS if it persists
      fallbackReason = 'scene_transition';
      fallbackKind = 'transition';
    }

    const activeInlineCg = this.inlineCgKey
      && (now - this.inlineCgAt < 60000)
      && waitState.boxWaiting
      && !this.menu.open
      ? this.inlineCgKey
      : null;

    // D1 discovery illustration card: sub_0FEA_490B text box called at 2E09:6807 -> return addr '2E09:680C'
    // inside discovery info renderer 2E09:6710; discIndex lives in DG[0x8246] (written by wrapper 2E09:681C).
    const rawDiscIdx = waitState.boxWaiting && !this.menu.open && stack.some(([seg, off]) => seg === 0x2e09 && off === 0x680c)
      ? (this.obs?.armed ? this.obs.readDgroupU8(0x8246) : 0xff)
      : 0xff;
    const activeDiscoveryIndex = rawDiscIdx < 100 ? rawDiscIdx : null;
    if (activeDiscoveryIndex !== null) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    }

    let reportLines: string[] = [];
    if (landReportCovered) {
      const rawRows = this.readGridRowsInBand(16, 332, 112, 624, Math.max(0, this.boxEnteredAt - 1200), 8);
      const reportLabels = new Set([...this.menu.items, ...this.menuLoadItems].map((m) => String(m).replace(/\s+/g, '')).filter(Boolean));
      const rows = rawRows.filter((r) => !reportLabels.has(r.replace(/\s+/g, '')));
      // Never shrink already-typed lines while typewriter/blips are still emitting characters.
      if (rows.length > 0 && rows.join('').length >= dialogueCopy.lines.join('').length) {
        reportLines = rows;
        dialogueCopy.lines = rows;
        dialogueCopy.open = true;
        dialogueCopy.waiting = true;
      } else if (dialogueCopy.lines.length > 0) {
        reportLines = dialogueCopy.lines.slice();
      }
    }
    const specialOilActive = !!(infoViewerSnap || voyageLogSnap || seaChartSnap || portMapSnap || nameGridSnap || envSettingsSnap || ratioPanelSnap);
    const subWidgetActive = !!(numPadSnap || listSnap || gridSnap || specialOilActive);
    const keeperForOverlay = subWidgetActive || landReportCovered || (covered && menuView.open && menuView.kind === 'standard' && hud.portIndex < 130);
    const keeperBlockOut = keeperForOverlay && this.lastKeeperBlock >= 6 && this.lastKeeperAt > 0 && (now - this.lastKeeperAt < 60000) ? this.lastKeeperBlock : null;
    if (numPadSnap) numPadSnap.keeperBlock = keeperBlockOut;
    if (listSnap) listSnap.keeperBlock = keeperBlockOut;
    if (gridSnap) gridSnap.keeperBlock = keeperBlockOut;
    if (nameGridSnap) nameGridSnap.keeperBlock = keeperBlockOut;
    if (envSettingsSnap) envSettingsSnap.keeperBlock = keeperBlockOut;
    if (ratioPanelSnap) ratioPanelSnap.keeperBlock = keeperBlockOut;
    const backdropKey = this.resolveBackdropKey(hud, dialogueCopy.lines, subWidgetActive || landReportCovered || (sessionSceneEnterIn && hud.portIndex < 130));

    const mlForIntel = this.readMarketLiveSafe();
    const marketTradeSnap = this.buildMarketTradeUi(now, dialogueCopy.lines);
    const tradeIntelSnap = this.buildTradeIntelSnapshot(now, hud, mlForIntel);
    const result: ModelSnapshot = {
      marketTrade: marketTradeSnap,
      tradeIntel: tradeIntelSnap,
      scene: this.scene,
      scope: this.scope,
      frames: [...this.frames],
      backdropKey,
      townBackdropKey,
      hud,
      town,
      sea,
      battle,
      duel,
      economy,
      fleet,
      party,
      saveLoad,
      newGame,
      menu: menuView,
      menuHandlerOnStack,
      yesNoPrompt,
      dialogue: dialogueCopy,
      portraits: {
        left: this.portraits.left ? { ...this.portraits.left } : null,
        right: this.portraits.right ? { ...this.portraits.right } : null,
      },
      activeSpeakerSlot: this.activeSpeakerSlot,
      graphicId: this.graphicId,
      inlineCgKey: activeInlineCg,
      discoveryIndex: activeDiscoveryIndex,
      sessionEnd: null,
      listPicker: (!covered || specialOilActive) ? null : listSnap,
      numPad: (covered && !specialOilActive) ? numPadSnap : null,
      gridPicker: (!covered || specialOilActive) ? null : gridSnap,
      nameGrid: covered ? nameGridSnap : null,
      envSettings: (covered && !nameGridSnap) ? envSettingsSnap : null,
      ratioPanel: (covered && !nameGridSnap && !envSettingsSnap) ? ratioPanelSnap : null,
      supply: (covered && !nameGridSnap && !envSettingsSnap && !ratioPanelSnap && !infoViewerSnap && !listSnap) ? supplySnap : null,
      gambleOil: (covered && gambleOilIn) ? { money: (this.obs ? ((b => (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0)(this.obs.readDgroup(0x12ae, 4))) : 0) } : null,
      infoScreensOil: (covered && infoScreensIn && !nameGridSnap && !listSnap && !gridSnap && !numPadSnap && !ratioPanelSnap),
      landSelect: (covered && landSelectSnap && !numPadSnap) ? landSelectSnap : null,
      infoMenuOil: (covered && inInfoMenuFn && !infoViewerSnap && !voyageLogSnap && !seaChartSnap && !portMapSnap && !nameGridSnap && !listSnap && !gridSnap && !numPadSnap && !ratioPanelSnap),
      departOil: (covered && departOilIn && this.scene !== 'sea') ? { money: (this.obs ? ((b => (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0)(this.obs.readDgroup(0x12ae, 4))) : 0) } : null,
      reportLines,
      infoViewer: covered ? infoViewerSnap : null,
      voyageLog: covered ? voyageLogSnap : null,
      seaChart: covered ? seaChartSnap : null,
      portMap: covered ? portMapSnap : null,
      musicId: this.musicId,
      waitState,
      covered,
      fallbackKind,
      fallbackReason,
      lost: this.obs?.lost ?? 0,
      armed: this.obs?.armed ?? false,
      lastUpdatedAt: this.lastUpdatedAt,
    };
    if (maxAgeMs > 0) {
      this.snapCache = result;
      this.snapCacheAt = now;
    }
    return result;
  }
}
