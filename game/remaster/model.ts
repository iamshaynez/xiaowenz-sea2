/**
 * Pure read-only semantic mirror over the unmodified 1994 kernel's events and
 * DGROUP memory. Contains ZERO game rules, prices, formulas, or story data.
 */
import type { KernelEvent, Observer } from '../kernel/observe';
import { resolveTownBackdropKey } from './assets';

export interface ActiveMenu {
  recordId: number | null;
  items: string[];
  cursor: number;
  count: number;
  disabledMask: number;
  open: boolean;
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
  mood: number; // 0 = bright day, 0.45 = dusk/dawn, 0.88 = night
  money: number;
  heroIndex: number;
  heroName: string;
  fame: number;
  fameAdv: number;
  famePir: number;
  fameTrd: number;
  portIndex: number; // 0xFF = at sea
  portName: string;
  areaId: number; // 0..12 from port_record+0x21 (MESSAGE.DAT 0x181+areaId)
  areaName: string;
  cultureRegion: number; // 0..6 mapped accurately from areaId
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
  dir: number; // 0=up, 1=right, 2=down, 3=left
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
  ownerNation: number; // 0..5 nation index, >=6 neutral
  ownerName: string;
  shares: number[]; // 6 nations' exact support shares 0..100 (DG+0x6A80+idx*37+0x08..0x0D)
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
}

export interface PartyMemberSnapshot {
  charId: number;
  name: string;
  isHero: boolean;
  age: number;
  navLv: number;
  batLv: number;
  stats7: number[]; // 統率 / 航海 / 知識 / 直覺 / 勇氣 / 劍術 / 魅力
  skillsMask: number;
  nationality: number;
}

export interface SeaNpcFleet {
  idx: number;
  x: number; // in 2160x1080 world units (divide by 2 for worldmap_1080x540)
  y: number;
  heading: number; // 0..7
  type: number;
  shipType: number; // 0..24 from ship_record, or -1 if unknown
  isHostile: boolean;
}

export interface SeaNearbyPort {
  id: number;
  x: number; // in 2160x1080 world units
  y: number;
  name: string;
  cultureRegion: number;
}

export interface SeaSnapshot {
  playerX: number; // in 2160x1080 world units
  playerY: number;
  heading: number; // 0..7
  flagshipType: number; // 0..24 or -1
  autoSail: boolean;
  destPicked: boolean;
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
  shipType: number; // 0..24 or -1
  col: number;
  row: number;
  pos: number;
  face: number; // 0..5
  flags: number;
  isOut: boolean; // sunk or fled (flags & 0x40)
  crew: number;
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
  flag: number; // 0x80 move, 0x42 cannon, 0x41 melee, 0x10 facing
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
  hexDirs: Array<[number, number, number]>; // 6 x [dcol, drowEven, drowOdd]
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
  playerHp: number;       // 0..200
  enemyHp: number;        // 0..200
  lastDmgPlayer: number;
  lastDmgEnemy: number;
  isPlayerAttacking: boolean;
  playerMove: number;     // last low-2-bit move 0..2
  enemyMove: number;      // last low-2-bit move 0..2
  playerLunge: number;    // s16 lunge X offset
  enemyLunge: number;
  playerHit: boolean;     // hit offset < 0 (0xFFF8)
  enemyHit: boolean;
  finished: boolean;      // playerHp === 0 || enemyHp === 0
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
  cursor: number;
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
  dialogue: DialogueState;
  portraits: { left: PortraitState | null; right: PortraitState | null };
  activeSpeakerSlot: 'left' | 'right' | null;
  graphicId: number | null;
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
};

export function facilityLabel(scene: string): string {
  return FACILITY_TITLES[scene] ?? scene;
}

export const CULTURE_NAMES = [
  '歐洲', '中東', '東非', '印度', '東南亞', '東亞', '新大陸',
];

// Exact 1994 area names matching MAIN.EXE print_message(port_record[0x21] + 0x181)
export const AREA_NAMES = [
  '伊比利', '北歐', '地中海', '北非', '伊斯蘭', '西非',
  '亞美利加', '亞美利加', '東非', '中東', '印度', '東南亞', '東亞',
];

// Map 1994 areaId (0..12) -> visual cultureRegion (0=Europe, 1=ME, 2=Africa, 3=India, 4=SEAsia, 5=EastAsia, 6=NewWorld)
export function cultureFromArea(areaId: number): number {
  switch (areaId) {
    case 0: case 1: case 2: return 0; // Iberia / Northern Europe / Mediterranean
    case 3: case 4: case 9: return 1; // North Africa / Islamic / Middle East
    case 5: case 8: return 2;         // West / East Africa
    case 10: return 3;                // India
    case 11: return 4;                // SE Asia
    case 12: return 5;                // East Asia
    case 6: case 7: return 6;         // Americas
    default: return 0;
  }
}

const CULTURE_ACCENT = [
  '#3a6fa8', // 0 Europe azulejo blue
  '#b88936', // 1 Middle East saffron gold
  '#9c5b3e', // 2 Africa terracotta
  '#9e4b6c', // 3 India crimson-rose
  '#3f8772', // 4 SE Asia jade
  '#a43b3b', // 5 East Asia lacquer red
  '#4f7f52', // 6 New World emerald
];

export const STAT_LABELS = ['統率', '航海', '知識', '直覺', '勇氣', '劍術', '魅力'];
export const SKILL_LABELS = ['測量', '繪圖', '砲術', '劍術', '交涉'];
export const NATIONALITIES = ['葡萄牙', '西班牙', '奧斯曼', '英國', '義大利', '荷蘭', '其他'];

/** Pure UI business-hour indicator matching MAIN.EXE town_after_step (0FEA:B85C). */
export function isDoorOpenAtSlot(doorId: number, timeSlot: number): { isOpen: boolean; isSecretHour: boolean } {
  const h = Math.floor((((timeSlot % 72) + 72) % 72) / 3);
  if (doorId === 3 || doorId === 5) return { isOpen: true, isSecretHour: false }; // 港 / 皇宮全天
  if (doorId === 1) return { isOpen: h >= 8, isSecretHour: false }; // 酒店 08-23
  if (doorId === 7) return { isOpen: h >= 6 && h < 20, isSecretHour: false }; // 非玩家 06-19
  if (doorId === 8) return { isOpen: h >= 4, isSecretHour: false }; // 銀行 04-23
  if (doorId === 9) return { isOpen: h >= 4 || h === 2, isSecretHour: h === 2 }; // 商店 04 起 + 02:00 密商
  if (doorId === 11) return { isOpen: h < 16, isSecretHour: false }; // 占卜師 00-15
  return { isOpen: h >= 4 && h < 20, isSecretHour: false }; // 市集/造船廠/旅店/事務所/教會 04-19
}

export function cultureAccentColor(region: number): string {
  return CULTURE_ACCENT[region] ?? CULTURE_ACCENT[0];
}

/** MENU.DAT pads CJK items with ASCII/fullwidth spaces (e.g. "繼  續  航  海  進  度"). */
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

/** Compute time text and 4x4 Bayer mood strictly from the kernel's 20-minute slot (0..71). */
export function timeFromSlot(slot: number): { text: string; mood: number } {
  const s = ((slot % 72) + 72) % 72;
  const hour24 = Math.floor(s / 3);
  const minute = (s % 3) * 20;
  const text = `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  // Daytime 07:00..16:59 (slots 21..50) = 0.0 pure daylight passthrough (Plan A norm)
  let mood = 0.0;
  if (s >= 51 && s <= 59) mood = ((s - 50) / 10) * 0.52;        // dusk
  else if (s >= 60 || s <= 14) mood = 0.85;                      // night
  else if (s >= 15 && s <= 20) mood = ((21 - s) / 6) * 0.45;     // dawn
  return { text, mood };
}

export class GameModel {
  private obs: Observer | null = null;
  private scene = '';
  private scope = '';
  private frames: string[] = [];
  private lastFacility = 'harbor';

  private menu: ActiveMenu = {
    recordId: null, items: [], cursor: 0, count: 0, disabledMask: 0, open: false,
  };
  private dialogue: DialogueState = {
    open: false, lines: [], rawLines: [], waiting: false, source: 'none',
  };
  private glyphBuffer = new Map<string, string>(); // "row:col" for current active box
  private glyphDirty = false;
  private lastGlyphAt = 0;

  private portraits: { left: PortraitState | null; right: PortraitState | null } = {
    left: null, right: null,
  };
  private activeSpeakerSlot: 'left' | 'right' | null = null;
  private popupDepth = 0;
  private menuOpenDepth = -1;
  private graphicId: number | null = null;
  private musicId: number | null = null;
  private inSubWindow = false;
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
  private reachedTitleOnce = false;
  private lastMenuResultAt = 0;
  private seenNameGridInNewGame = false;
  private useDosNameGrid = false;
  private lastNewGameActive = false;

  attach(obs: Observer): void {
    this.obs = obs;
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
            const first = this.obs.decodeKoeiTw(raw.subarray(cOff, cOff + 13));
            const last = this.obs.decodeKoeiTw(raw.subarray(cOff + 13, cOff + 26));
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
      // KOUKAI2.DAT not written yet or busy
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

  private handleEvent(e: KernelEvent): void {
    this.lastUpdatedAt = performance.now();

    if (e.kind === 'scene') {
      const prev = this.scene;
      this.scene = e.scene ?? '';
      this.scope = e.scope ?? '';
      this.frames = e.frames ?? [];
      if (COVERED_FACILITIES.has(this.scene)) {
        this.lastFacility = this.scene;
        this.popupDepth = 0;
        this.inSubWindow = false;
      }
      if (this.scene === 'title') {
        this.clearDialogue();
        this.portraits = { left: null, right: null };
        this.activeSpeakerSlot = null;
        this.popupDepth = 0;
        this.inSubWindow = false;
      } else if (prev === 'story' && this.scene !== 'story') {
        this.clearDialogue();
        this.portraits = { left: null, right: null };
        this.activeSpeakerSlot = null;
        this.popupDepth = 0;
      }
      if (prev !== this.scene && !COVERED_FACILITIES.has(this.scene) && this.scene !== 'story') {
        this.clearDialogue();
        this.portraits = { left: null, right: null };
        this.menu.open = false;
        this.popupDepth = 0;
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

    // Capture only inside the main dialogue viewport (exclude left status panel x < 152 and right panel x >= 472)
    if (e.kind === 'text') {
      const txt = (e.text ?? '').trim();
      if (!txt) return;
      if (this.scene === 'story' || COVERED_FACILITIES.has(this.scene)) {
        const x = e.x ?? 0;
        const y = e.y ?? 0;
        if (x >= 152 && x < 472 && y >= 16 && y < 328) {
          this.appendDialogueLine(txt, this.scene === 'story' ? 'story' : 'facility');
        }
      } else if (this.scene === 'battle') {
        const x = e.x ?? 0;
        const y = e.y ?? 0;
        if (x < 472 && (y >= 240 || txt.includes('請選擇') || txt.includes('進攻') || txt.includes('艦隊') || txt.includes('決鬥'))) {
          this.appendDialogueLine(txt, 'facility');
        }
      } else if (this.scene === 'duel' || this.scene === 'encounter' || this.scene === 'game_over') {
        const x = e.x ?? 0;
        const y = e.y ?? 0;
        if (x < 620 && y < 392) {
          this.appendDialogueLine(txt, this.scene === 'encounter' ? 'story' : 'facility');
        }
      }
      return;
    }

    if (e.kind === 'glyph') {
      // Sub-box dialogue lines (e.g. sub_0FEA_490B) emit glyphs without print_str.
      const y = e.y ?? -1;
      const x = e.x ?? -1;
      const chr = e.chr ?? '';
      if (this.scene === 'battle') {
        if (chr && y >= 288 && y < 392 && x >= 16 && x < 490) {
          const row = Math.floor(y / 16);
          const col = Math.floor(x / 8);
          this.glyphBuffer.set(`${row}:${col}`, chr);
          this.glyphDirty = true;
          this.lastGlyphAt = performance.now();
          this.dialogue.open = true;
          this.dialogue.source = 'facility';
        }
        return;
      }
      if (this.scene === 'duel') {
        if (chr && y >= 256 && y < 392 && x >= 16 && x < 620) {
          const row = Math.floor(y / 16);
          const col = Math.floor(x / 8);
          this.glyphBuffer.set(`${row}:${col}`, chr);
          this.glyphDirty = true;
          this.lastGlyphAt = performance.now();
          this.dialogue.open = true;
          this.dialogue.source = 'facility';
        }
        return;
      }
      if (this.scene === 'encounter' || this.scene === 'game_over') {
        if (chr && y >= 16 && y < 392 && x >= 16 && x < 620) {
          const row = Math.floor(y / 16);
          const col = Math.floor(x / 8);
          this.glyphBuffer.set(`${row}:${col}`, chr);
          this.glyphDirty = true;
          this.lastGlyphAt = performance.now();
          this.dialogue.open = true;
          this.dialogue.source = 'story';
        }
        return;
      }
      // Exclude left status panel (8:40 A.M / 金幣 / 聲望 at x < 152) and right port/menu panel (x >= 472)
      if (y < 16 || y >= 328 || x < 152 || x >= 472) return;
      if (this.scene !== 'story' && !COVERED_FACILITIES.has(this.scene)) return;
      const row = Math.floor(y / 16);
      const col = Math.floor(x / 8);
      if (chr) {
        this.glyphBuffer.set(`${row}:${col}`, chr);
        this.glyphDirty = true;
        this.lastGlyphAt = performance.now();
        this.dialogue.open = true;
        this.dialogue.source = this.scene === 'story' ? 'story' : 'facility';
      }
      return;
    }

    if (e.kind === 'hook') {
      switch (e.hook) {
        case 'menu_load': {
          const rec = e as KernelEvent & { menu?: number; items?: string[] };
          if (Array.isArray(rec.items)) {
            this.menu.recordId = rec.menu ?? null;
            this.menu.items = rec.items;
            this.menu.count = rec.items.length;
          }
          break;
        }
        case 'menu_open': {
          if (e.fetch) {
            this.menu.count = e.fetch[0] ?? this.menu.count;
            this.menu.disabledMask = e.fetch[1] ?? this.menu.disabledMask;
            this.menu.cursor = e.fetch[2] ?? this.menu.cursor;
          }
          this.menu.open = true;
          this.menuOpenDepth = this.popupDepth;
          // Facility top-level menu returning clears any previous sub-window state
          if (COVERED_FACILITIES.has(this.scene) && this.popupDepth <= 1) {
            this.inSubWindow = false;
          }
          break;
        }
        case 'menu_result': {
          this.menu.open = false;
          this.menuOpenDepth = -1;
          this.lastMenuResultAt = performance.now();
          if (this.scene === 'battle') {
            this.clearDialogue();
          }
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
            if (COVERED_FACILITIES.has(this.scene) && (e.w ?? 0) >= 240 && (e.h ?? 0) >= 120) {
              this.inSubWindow = true;
            }
          }
          break;
        }
        case 'window_pop': {
          if (this.popupDepth > 0) this.popupDepth -= 1;
          if (this.menu.open && this.menuOpenDepth >= 0 && this.popupDepth < this.menuOpenDepth) {
            this.menu.open = false;
            this.menuOpenDepth = -1;
          }
          if (this.popupDepth === 0) {
            this.inSubWindow = false;
          }
          // In story mode, clearing back to base window clears stale glyphs for next line
          if (this.scene === 'story' && this.glyphBuffer.size > 0 && performance.now() - this.lastGlyphAt > 120) {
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
          this.clearDialogue();
          this.dialogue.open = true;
          this.dialogue.source = 'story';
          const ptr = e.fetch?.[0] ?? 0;
          const slot0 = e.fetch?.[2] ?? 0xff;
          const slot1 = e.fetch?.[3] ?? 0xff;
          if (ptr && slot0 !== 0xff) {
            // DG[0xB874] = DG[0xB814] + 0x18 * activeSlot
            this.activeSpeakerSlot = slot1 !== 0xff && ((ptr - 0xb814) % 24 === 0) && Math.floor((ptr - 0xb814) / 24) === slot1
              ? 'right'
              : 'left';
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
          break;
        }
        case 'draw_portrait': {
          const pid = e.portraitId ?? e.regs?.bx ?? -1;
          const x = e.x ?? 0;
          const y = e.y ?? 0;
          if (pid >= 0 && pid < 128) {
            const slot: 'left' | 'right' = x < 320 ? 'left' : 'right';
            // Only map char_record names for the 6 protagonists (0..5); higher KAO indices are shared face IDs!
            const charName = pid <= 5 ? (this.readCharName(pid) || undefined) : undefined;
            this.portraits[slot] = { id: pid, x, y, slot, charName };
            this.activeSpeakerSlot = slot;
          }
          break;
        }
        case 'draw_graphic': {
          this.graphicId = e.graphicId ?? null;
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
    this.dialogue.open = false;
    this.dialogue.lines = [];
    this.dialogue.rawLines = [];
    this.dialogue.waiting = false;
    this.glyphBuffer.clear();
    this.glyphDirty = false;
  }

  private appendDialogueLine(line: string, source: 'story' | 'facility'): void {
    this.dialogue.open = true;
    this.dialogue.source = source;
    if (this.dialogue.rawLines[this.dialogue.rawLines.length - 1] === line) return;
    this.dialogue.rawLines.push(line);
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
      const line = cols.map(([, c]) => c).join('').trim();
      if (line) out.push(line);
    }
    return out.slice(-4);
  }

  /** Read-only wait-state detection ported from tools/dos_re/driver.py. */
  private detectWaitState(): ModelSnapshot['waitState'] {
    if (!this.obs || !this.obs.armed) {
      return { atMenu: false, boxWaiting: false, listWaiting: false, townFree: false, anyKnownWait: false };
    }
    const stack = this.obs.stack(); // ["0FEA:3EE0", ...]
    let atMenu = false;
    let boxWaiting = false;
    let listWaiting = false;
    let townFree = false;

    for (let i = 0; i < Math.min(stack.length, 14); i++) {
      const parts = stack[i].split(':');
      const seg = parseInt(parts[0], 16);
      const off = parseInt(parts[1], 16);
      if (seg === 0x0fea) {
        if (i < 10 && off >= 0x3ee0 && off < 0x3f70) atMenu = true;
        if (i < 6 && off >= 0x3581 && off < 0x3592) atMenu = true;
        if (i < 8 && (off === 0x4994 || off === 0x49bf)) boxWaiting = true;
        if (i < 10 && off >= 0x5ac4 && off < 0x5ad0) listWaiting = true;
        if (this.scene === 'port' && i >= 1 && i < 13 && !(off >= 0x3312 && off < 0x3390)) {
          if (off >= 0xba28 && off < 0xbcab) townFree = true;
          break;
        }
      }
    }
    return {
      atMenu,
      boxWaiting,
      listWaiting,
      townFree,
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

    // Character name from char_record (DG+0x12B6, 50B each) - hero 0..5 share index with char_record
    const charBuf = this.obs.readDgroup(0x12b6 + heroIndex * 50, 18);
    const heroName = charBuf.length > 0 ? this.obs.decodeKoeiTw(charBuf) : '';

    const portIndex = st.port_index ?? 0xff;
    let portName = '';
    let areaId = 0;
    let areaName = '';
    let cultureRegion = 0;
    if (portIndex < 130) {
      const pn = this.obs.readDgroup(0x5f54 + portIndex * 22, 22);
      if (pn.length === 22) {
        portName = this.obs.decodeKoeiTw(pn.subarray(4, 19));
      }
      // Exact 1994 areaId from port_record DG+0x6A80 + idx*37 + 0x21 (pn[21]&7 is port owner nation!)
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

    // Door table DG+0x904: 12 x (u8 x, u8 y) loaded from ZA_DAT.DAT; names in MENU.DAT record 58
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

    // Patrolling NPC table DG+0xCBC: 4 x (u8 x, u8 y, u8 dir)
    const npcBytes = this.obs.readDgroup(0xcbc, 12);
    const npcs: TownNpc[] = [];
    for (let i = 0; i < 4; i++) {
      const nx = npcBytes[i * 3] ?? 255;
      const ny = npcBytes[i * 3 + 1] ?? 255;
      const nd = (npcBytes[i * 3 + 2] ?? 2) & 3;
      if (nx < 96 && ny < 96) {
        npcs.push({ id: i, x: nx, y: ny, dir: nd });
      }
    }

    // Walkability thresholds DG+0xBD79..0xBD7B (MAIN.EXE 0000:6116)
    const tb = this.obs.readDgroup(0xbd79, 3);
    const walkThresholds: [number, number, number] = tb.length === 3 ? [tb[0], tb[1], tb[2]] : [255, 255, 255];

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
    if (!this.obs || itemId < 0 || itemId >= 120) return '';
    // Verified from 0000:5CDE: (itemId * 0x14 - 0x7DB8) & 0xFFFF == 0x8248 + itemId * 20
    const off = (0x8248 + itemId * 20) & 0xffff;
    const b = this.obs.readDgroup(off, 14);
    return b.length > 0 ? this.obs.decodeKoeiTw(b).trim() : '';
  }

  private readCharName(cid: number): string {
    if (!this.obs || cid < 0 || cid >= 120) return '';
    const b = this.obs.readDgroup(0x12b6 + cid * 50, 13);
    return b.length > 0 ? this.obs.decodeKoeiTw(b) : '';
  }

  private readCharFullName(ptr: number): string {
    if (!this.obs || ptr < 0x12b6 || ptr > 0x3000) return '';
    const firstB = this.obs.readDgroup(ptr, 13);
    const lastB = this.obs.readDgroup(ptr + 0x0d, 13);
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
      const recName = nameIdx < 64 ? this.obs.readDgroup(0x5892 + nameIdx * 22, 16) : new Uint8Array(0);
      const rawName = recName.length ? this.obs.decodeKoeiTw(recName) : '';
      const shipType = this.readShipType(nameIdx);
      const fl = this.obs.readDgroup(0x52d4 + i * 30, 30);
      const capId = fl.length >= 29 ? fl[0x1b] : heroIndex;
      const durability = fl.length >= 29 ? fl[0x1c] : sr[2];
      const capName = this.readCharName(capId) || (capId === heroIndex ? this.readCharName(heroIndex) : `#${capId}`);
      ships.push({
        slot: i,
        name: rawName || `艦船 ${i + 1}`,
        shipType,
        captainId: capId,
        captainName: capName,
        durability: Math.min(100, durability),
        crew: u16(sr, 0),
        water: fl.length >= 4 ? Math.floor(u16(fl, 0) / 10) : sr[2],
        food: fl.length >= 4 ? Math.floor(u16(fl, 2) / 10) : sr[3],
        lumber: fl.length >= 6 ? u16(fl, 4) : sr[4],
        shot: fl.length >= 8 ? u16(fl, 6) : sr[5],
        guns: sr[6],
      });
    }
    return ships;
  }

  private readParty(heroIndex: number): PartyMemberSnapshot[] {
    if (!this.obs || !this.obs.armed) return [];
    const seen = new Set<number>();
    const ids: number[] = [];
    if (heroIndex >= 0 && heroIndex < 120) { seen.add(heroIndex); ids.push(heroIndex); }
    const mates = this.obs.readDgroup(0x2e1b, 30);
    for (let i = 0; i < mates.length; i++) {
      const cid = mates[i];
      if (cid !== 0xff && cid < 120 && !seen.has(cid)) {
        seen.add(cid);
        ids.push(cid);
      }
    }
    const out: PartyMemberSnapshot[] = [];
    for (const cid of ids) {
      const cr = this.obs.readDgroup(0x12b6 + cid * 50, 50);
      if (cr.length < 50 || cr[0] === 0) continue;
      out.push({
        charId: cid,
        name: this.obs.decodeKoeiTw(cr.subarray(0, 13)),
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

    // Nearby active NPC fleets (port_ships_record DG+0x2E76, 70 x 133B)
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

    // Nearby ports (port_name_record DG+0x5F54, 130 x 22B; true areaId from port_record DG+0x6A80+i*37+0x21)
    const nearbyPorts: SeaNearbyPort[] = [];
    const pn = this.obs.readDgroup(0x5f54, 130 * 22);
    const prAll = this.obs.readDgroup(0x6a80, 100 * 37);
    if (pn.length === 130 * 22) {
      for (let i = 0; i < 130; i++) {
        const o = i * 22;
        const px = u16(pn, o);
        const py = u16(pn, o + 2);
        if (px === 0 && py === 0) continue;
        if (Math.abs(wrapDx(px, playerX)) <= 130 && Math.abs(py - playerY) <= 90) {
          const areaId = i < 100 && prAll.length >= (i * 37 + 0x22) ? prAll[i * 37 + 0x21] : 0;
          nearbyPorts.push({
            id: i,
            x: px,
            y: py,
            name: this.obs.decodeKoeiTw(pn.subarray(o + 4, o + 19)),
            cultureRegion: i < 100 ? cultureFromArea(areaId) : 0,
          });
        }
      }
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
    const supplyDaysEst = Math.max(0, Math.min(999, Math.floor((Math.min(totalWater, totalFood) * 10) / Math.max(1, totalCrew))));
    const speedRaw = this.obs.readDgroup(0xbdca, 1);
    const speedKnots = speedRaw.length === 1 ? Math.min(40, speedRaw[0]) : 0;
    const daysBuf = this.obs.readDgroup(0x2e18, 1);
    const daysAtSea = daysBuf.length === 1 ? daysBuf[0] : 0;
    const lonDeg = Math.round(((((playerX - 180) % 2160) + 2160 + 1080) % 2160 - 1080) / 6);
    const latDeg = Math.round((600 - playerY) / 6);
    const lonText = lonDeg >= 0 ? `東經 ${lonDeg}°` : `西經 ${-lonDeg}°`;
    const latText = latDeg >= 0 ? `北緯 ${latDeg}°` : `南緯 ${-latDeg}°`;

    return {
      playerX,
      playerY,
      heading,
      flagshipType: fleet[0]?.shipType ?? -1,
      autoSail: (autoByte & 0x80) !== 0,
      destPicked: (autoByte & 0x20) !== 0,
      scrollX,
      scrollY,
      npcFleets,
      nearbyPorts,
      totalCrew,
      totalWater,
      totalFood,
      totalLumber,
      totalShot,
      supplyDaysEst,
      speedKnots,
      daysAtSea,
      latText,
      lonText,
      shipCount: fleet.length,
    };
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
        const r = this.obs.readDgroup(sPtr, 14);
        if (r.length < 14) break;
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
        });
        sPtr = u16(r, 8);
      }
      if (ships.length > 0) {
        fleets.push({ fleetIdx: fi, isEnemy, ships, totalCrew, aliveCount });
      }
    }

    const activeSide = this.obs.readDgroup(0x9bc0, 1)[0] ?? 0;
    const activeShipPtr = u16(this.obs.readDgroup(0x9bc2, 2), 0);
    const windowCol = this.obs.readDgroup(0x9bef, 1)[0] ?? 0;
    const windowRow = u16(this.obs.readDgroup(0x9bf0, 2), 0);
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

    // 6-dir odd/even offset hex table (DG+0x9C06)
    const hb = this.obs.readDgroup(0x9c06, 36);
    const hexDirs: Array<[number, number, number]> = [];
    if (hb.length === 36) {
      for (let k = 0; k < 6; k++) {
        hexDirs.push([s16(hb, k * 6), s16(hb, k * 6 + 2), s16(hb, k * 6 + 4)]);
      }
    }

    // Read cell flag map from far pointer DG[0x97D4..0x97D7] (only within conventional RAM < 0xA0000!)
    const cellFlags: BattleCellFlag[] = [];
    const fp = this.obs.readDgroup(0x97d4, 4);
    const exeBase = (this.obs as unknown as { exeBase?: number }).exeBase ?? 0;
    if (fp.length === 4 && exeBase > 0) {
      const farOff = u16(fp, 0);
      const farSeg = u16(fp, 2);
      const dsSeg = exeBase + 0x3815;
      const mapSeg = farSeg || dsSeg;
      const relBase = (mapSeg - dsSeg) * 16 + farOff;
      const dsPhys = dsSeg << 4;
      const winStartRow = Math.max(0, windowRow);
      const winEndRow = Math.min(39, windowRow + 11);
      const firstCell = winStartRow * 52;
      const readLen = (winEndRow - winStartRow + 1) * 52;
      const physStart = dsPhys + relBase + firstCell;
      if (relBase + firstCell >= 0 && physStart >= 0 && physStart + readLen <= 0xa0000) {
        const flagsBuf = this.obs.readDgroup(relBase + firstCell, readLen);
        if (flagsBuf.length === readLen) {
          for (let r = winStartRow; r <= winEndRow; r++) {
            for (let c = Math.max(0, windowCol); c < Math.min(52, windowCol + 13); c++) {
              const fl = flagsBuf[(r - winStartRow) * 52 + c];
              if (fl & 0xd3) { // 0x80 move | 0x40 target | 0x10 facing | 0x02 cannon | 0x01 melee
                cellFlags.push({ col: c, row: r, flag: fl });
              }
            }
          }
        }
      }
    }

    const outcome = this.obs.readDgroup(0x9bfb, 1)[0] ?? 0;
    const promptText = dialogueCopy.lines.join(' ');
    const isGridSelector = !this.menu.open || this.menu.count > 20;
    const selectingGrid = isGridSelector && cellFlags.length > 0;

    return {
      fleets,
      activeSide,
      activeShipPtr,
      windowCol,
      windowRow,
      cursorIdx,
      cursorCol,
      cursorRow,
      steps,
      path,
      cellFlags,
      hexDirs,
      outcome,
      selectingGrid,
      promptText,
    };
  }

  private readDuel(heroIndex: number, dialogueCopy: DialogueState): DuelSnapshot | null {
    if (!this.obs || !this.obs.armed) return null;
    const duelBlock = this.obs.readDgroup(0x9d44, 0x14);
    if (duelBlock.length < 0x14) return null;
    const ptrA = u16(duelBlock, 0x00); // DG[0x9D44]
    const ptrB = u16(duelBlock, 0x02); // DG[0x9D46]
    const playerFirst = u16(duelBlock, 0x04) !== 0; // DG[0x9D48]
    const histA = duelBlock[0x06] ?? 0; // DG[0x9D4A]
    const histB = duelBlock[0x07] ?? 0; // DG[0x9D4B]
    const turnParity = u16(duelBlock, 0x0a); // DG[0x9D4E]
    const offA = s16(duelBlock, 0x0c); // DG[0x9D50]
    const hitA = s16(duelBlock, 0x0e); // DG[0x9D52]
    const offB = s16(duelBlock, 0x10); // DG[0x9D54]
    const hitB = s16(duelBlock, 0x12); // DG[0x9D56]
    const hpGauge = this.obs.readDgroup(0x9c2a, 1)[0] ?? 100;

    const heroPtr = 0x12b6 + heroIndex * 50;
    const isAPlayer = ptrA === heroPtr ? true : ptrB === heroPtr ? false : playerFirst;
    const pPtr = isAPlayer ? ptrA : ptrB;
    const ePtr = isAPlayer ? ptrB : ptrA;
    const ptrToCharId = (ptr: number, fallback: number): number => {
      if (ptr >= 0x12b6 && ptr < 0x12b6 + 128 * 50 && (ptr - 0x12b6) % 50 === 0) {
        return Math.floor((ptr - 0x12b6) / 50);
      }
      return fallback;
    };
    const playerCharId = ptrToCharId(pPtr, heroIndex);
    const enemyCharId = ptrToCharId(ePtr, -1);

    const playerName = this.readCharFullName(pPtr) || this.readCharName(heroIndex) || '提督';
    const enemyName = this.readCharFullName(ePtr) || '敵方船長';
    const playerHp = Math.max(0, Math.min(200, isAPlayer ? hpGauge : 200 - hpGauge));
    const enemyHp = Math.max(0, Math.min(200, 200 - playerHp));
    if (this.prevDuelPlayerHp >= 0 && playerHp < this.prevDuelPlayerHp) {
      this.lastDmgPlayer = this.prevDuelPlayerHp - playerHp;
    }
    if (this.prevDuelEnemyHp >= 0 && enemyHp < this.prevDuelEnemyHp) {
      this.lastDmgEnemy = this.prevDuelEnemyHp - enemyHp;
    }
    this.prevDuelPlayerHp = playerHp;
    this.prevDuelEnemyHp = enemyHp;

    // Equipment IDs from 0FEA:25F0: 2 x 7B records at DG[0xA01E..0xA02B]
    const eqBuf = this.obs.readDgroup(0xa01e, 14);
    const pSlot = playerFirst ? 1 : 0;
    const eSlot = 1 - pSlot;
    const playerWeapon = eqBuf.length >= 14 ? this.readItemName(eqBuf[pSlot * 7]) : '';
    const playerArmor = eqBuf.length >= 14 ? this.readItemName(eqBuf[pSlot * 7 + 1]) : '';
    const enemyWeapon = eqBuf.length >= 14 ? this.readItemName(eqBuf[eSlot * 7]) : '';
    const enemyArmor = eqBuf.length >= 14 ? this.readItemName(eqBuf[eSlot * 7 + 1]) : '';

    const isPlayerAttacking = ((turnParity + (isAPlayer ? 1 : 0)) & 1) === 0;
    const playerMove = (isAPlayer ? histA : histB) & 3;
    const enemyMove = (isAPlayer ? histB : histA) & 3;
    const playerLunge = isAPlayer ? offA : offB;
    const enemyLunge = isAPlayer ? offB : offA;
    const playerHit = (isAPlayer ? hitA : hitB) < 0;
    const enemyHit = (isAPlayer ? hitB : hitA) < 0;

    return {
      playerName,
      enemyName,
      playerCharId,
      enemyCharId,
      playerWeapon,
      playerArmor,
      enemyWeapon,
      enemyArmor,
      playerHp,
      enemyHp,
      lastDmgPlayer: this.lastDmgPlayer,
      lastDmgEnemy: this.lastDmgEnemy,
      isPlayerAttacking,
      playerMove,
      enemyMove,
      playerLunge,
      enemyLunge,
      playerHit,
      enemyHit,
      finished: playerHp === 0 || enemyHp === 0 || dialogueCopy.lines.some((l) => l.includes('擊敗') || l.includes('平手')),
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

  private resolveBackdropKey(hud: HudSnapshot, lines: string[]): string {
    if (this.scene === 'title') return 'title';
    if (this.scene === 'port' || ((this.scene === 'command_menu' || this.scene === 'system_menu') && hud.portIndex < 130)) {
      return resolveTownBackdropKey(hud.portIndex, hud.cultureRegion);
    }
    if (COVERED_FACILITIES.has(this.scene)) {
      if (!this.backdropProbe || this.backdropProbe(this.scene)) return this.scene;
      return 'harbor';
    }
    if (this.scene === 'story') {
      return this.resolveStoryBackdrop(hud, lines);
    }
    if (this.scene === 'duel') return 'duel_deck';
    if (this.scene === 'encounter') return 'event_ocean';
    if (this.scene === 'game_over') {
      const joined = lines.join(' ');
      return /失敗|溺死|遇難|破產|沉沒/.test(joined) ? 'story_shipwreck' : 'story_ending_voyage';
    }
    if (this.scene === 'sea') {
      return hud.portIndex < 130 ? this.resolveStoryBackdrop(hud, lines) : 'event_ocean';
    }
    if (this.scene === 'battle') return 'event_ocean';
    return 'harbor';
  }

  snapshot(): ModelSnapshot {
    const hud = this.readHud();
    const town = this.readTown(hud.portIndex, hud.timeSlot);
    const economy = this.readEconomy(hud.portIndex);
    const fleet = this.readFleet(hud.heroIndex);
    const party = this.readParty(hud.heroIndex);
    const waitState = this.detectWaitState();
    const stack = this.obs?.armed ? this.obs.stack() : [];
    const st = this.obs?.armed ? this.obs.readState() : {};
    const menuCursor = st.menu_index ?? this.menu.cursor;
    const now = performance.now();

    if (this.scene === 'title' && this.menu.open && this.menu.count === 4) {
      this.reachedTitleOnce = true;
    }

    // Save / Load 10-slot Ledger detection from stack
    let saveLoadMode: 'load' | 'save' | null = null;
    for (let i = 0; i < Math.min(stack.length, 16); i++) {
      const [sStr, oStr] = stack[i].split(':');
      const seg = parseInt(sStr, 16);
      const off = parseInt(oStr, 16);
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
      const liveMenuCount = st.menu_count ?? this.menu.count;
      const stage: SaveLoadSnapshot['stage'] = waitState.boxWaiting
        ? 'empty_notice'
        : (this.menu.open && liveMenuCount === 2) || (liveMenuCount === 2 && waitState.atMenu)
          ? 'confirm'
          : 'list';
      // Refresh port names from DGROUP once armed in case cache was parsed early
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
      const slReady = stage !== 'list' || liveMenuCount === 10;
      saveLoad = { mode: saveLoadMode, stage, ready: slReady, cursor: slReady ? menuCursor : 0, slots };
    }

    // New Game (profile_card / name_entry) detection from stack
    let inNewGame = this.scene === 'new_game';
    let inNameGrid = false;
    for (let i = 0; i < Math.min(stack.length, 16); i++) {
      const [sStr, oStr] = stack[i].split(':');
      const seg = parseInt(sStr, 16);
      const off = parseInt(oStr, 16);
      if (seg === 0x2e09 && off >= 0x26a5 && off < 0x2aa0) { inNameGrid = true; inNewGame = true; }
      if (seg === 0x0fea && off >= 0x663a && off < 0x697a) { inNewGame = true; }
    }
    let newGame: NewGameSnapshot | null = null;
    if (inNewGame && !saveLoad) {
      const liveMenuCount = st.menu_count ?? this.menu.count;
      if (inNameGrid) this.seenNameGridInNewGame = true;
      if (liveMenuCount === 6 && !inNameGrid) {
        this.seenNameGridInNewGame = false;
        this.useDosNameGrid = false;
      }
      if (!inNameGrid) this.useDosNameGrid = false;
      const stage: NewGameSnapshot['stage'] = inNameGrid
        ? 'name_entry'
        : (liveMenuCount === 6)
          ? 'pick_hero'
          : (liveMenuCount === 2)
            ? (this.seenNameGridInNewGame ? 'confirm_final' : 'confirm_hero')
            : (this.seenNameGridInNewGame ? 'confirm_final' : 'pick_hero');
      const heroes: HeroProfileCard[] = [];
      for (let i = 0; i < 6; i++) {
        const cr = this.obs?.armed ? this.obs.readDgroup(0x12b6 + i * 50, 50) : new Uint8Array(0);
        const first = cr.length >= 13 ? this.obs!.decodeKoeiTw(cr.subarray(0, 13)) : `主角${i + 1}`;
        const last = cr.length >= 26 ? this.obs!.decodeKoeiTw(cr.subarray(13, 26)) : '';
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
      const selectedHero = this.obs?.armed ? (this.obs.readDgroup(0x12b5, 1)[0] ?? menuCursor) : 0;
      const ngReady = stage === 'pick_hero'
        ? liveMenuCount === 6
        : stage === 'name_entry'
          ? true
          : liveMenuCount === 2;
      newGame = {
        stage,
        ready: ngReady,
        cursor: ngReady ? menuCursor : 0,
        selectedHero: Math.max(0, Math.min(5, selectedHero)),
        heroes,
        allowDosNameGrid: this.useDosNameGrid,
      };
      this.lastNewGameActive = true;
    } else if (this.lastNewGameActive) {
      this.seenNameGridInNewGame = false;
      this.useDosNameGrid = false;
      this.lastNewGameActive = false;
    }

    // Merge glyph-only dialogue lines when print_str has not provided them
    if (this.glyphDirty && this.dialogue.rawLines.length === 0) {
      this.dialogue.lines = this.rebuildGlyphLines();
      this.glyphDirty = false;
    } else if (this.glyphBuffer.size > 0 && this.dialogue.rawLines.length === 0) {
      this.dialogue.lines = this.rebuildGlyphLines();
    }

    const dialogueCopy: DialogueState = {
      ...this.dialogue,
      waiting: this.dialogue.waiting || waitState.boxWaiting,
      lines: [...this.dialogue.lines],
      rawLines: [...this.dialogue.rawLines],
    };

    const isSeaScene = hud.portIndex === 0xff
      && (this.scene === 'sea' || this.scene === 'command_menu' || this.scene === 'fleet_menu');
    const sea = isSeaScene ? this.readSea(hud.heroIndex, fleet) : null;
    const isBattleScene = this.scene === 'battle' && !this.frames.includes('duel');
    const battle = isBattleScene ? this.readBattle(dialogueCopy) : null;
    const isDuelScene = this.scene === 'duel';
    const duel = isDuelScene ? this.readDuel(hud.heroIndex, dialogueCopy) : null;
    const townBackdropKey = resolveTownBackdropKey(hud.portIndex, hud.cultureRegion);

    // Coverage predicate & zero-flash fallback classification
    let covered = false;
    let fallbackKind: FallbackKind = 'transition';
    let fallbackReason = 'scene_transition';

    if (!this.obs?.armed) {
      fallbackReason = 'observer_booting';
      fallbackKind = 'transition';
    } else if (saveLoad) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (newGame) {
      if (newGame.stage === 'name_entry' && newGame.allowDosNameGrid) {
        covered = false;
        fallbackKind = 'interactive_dos';
        fallbackReason = 'name_entry_dos';
      } else {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      }
    } else if (this.scene === 'title') {
      const hasMainMenu = this.menu.open && this.menu.count === 4 && this.menu.items.length >= 4
        && compactMenuLabel(this.menu.items[0]).includes('繼續');
      if (hasMainMenu) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (this.reachedTitleOnce && !this.frames.includes('slot_select') && waitState.atMenu && (now - this.lastMenuResultAt > 350)) {
        // Environment settings (demo_or_option) inside title menu
        fallbackReason = 'title_subscreen';
        fallbackKind = 'interactive_dos';
      } else {
        fallbackReason = 'title_transition';
        fallbackKind = 'transition';
      }
    } else if (this.scene === 'port' && hud.portIndex < 130) {
      if (!this.menu.open && !waitState.listWaiting && !this.inSubWindow) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (waitState.listWaiting || (this.inSubWindow && (waitState.atMenu || waitState.boxWaiting))) {
        fallbackReason = 'port_subscreen';
        fallbackKind = 'interactive_dos';
      } else {
        fallbackReason = 'port_transition';
        fallbackKind = 'transition';
      }
    } else if ((this.scene === 'command_menu' || this.scene === 'system_menu') && hud.portIndex < 130) {
      if (this.menu.open && !waitState.listWaiting && !this.inSubWindow) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (this.scene === 'system_menu' && !this.menu.open && waitState.atMenu && (now - this.lastMenuResultAt > 350)) {
        fallbackReason = 'system_options';
        fallbackKind = 'interactive_dos';
      } else {
        fallbackReason = 'port_menu_transition';
        fallbackKind = 'transition';
      }
    } else if (isSeaScene && sea) {
      if (!waitState.listWaiting && !this.inSubWindow) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else {
        fallbackReason = 'sea_subscreen';
        fallbackKind = 'interactive_dos';
      }
    } else if (isDuelScene && duel) {
      covered = true;
      fallbackKind = 'none';
      fallbackReason = '';
    } else if (isBattleScene && battle && battle.fleets.length > 0) {
      if (!waitState.listWaiting && !this.inSubWindow) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else {
        fallbackReason = 'battle_subscreen';
        fallbackKind = 'interactive_dos';
      }
    } else if (this.scene === 'encounter') {
      if (!waitState.listWaiting && !this.inSubWindow && (this.menu.open || dialogueCopy.open)) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (waitState.listWaiting || (this.inSubWindow && waitState.atMenu)) {
        fallbackReason = 'encounter_subscreen';
        fallbackKind = 'interactive_dos';
      } else {
        fallbackReason = 'encounter_transition';
        fallbackKind = 'transition';
      }
    } else if (this.scene === 'game_over') {
      if (!waitState.listWaiting && !this.inSubWindow && (this.menu.open || dialogueCopy.open)) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else {
        fallbackReason = 'game_over_transition';
        fallbackKind = 'transition';
      }
    } else if (this.scene === 'story') {
      if (!waitState.listWaiting && !this.inSubWindow) {
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else {
        fallbackReason = 'story_subscreen';
        fallbackKind = 'interactive_dos';
      }
    } else if (COVERED_FACILITIES.has(this.scene)) {
      if (this.backdropProbe && !this.backdropProbe(this.scene)) {
        fallbackReason = 'missing_backdrop';
        fallbackKind = 'transition';
      } else if (!waitState.listWaiting && !this.inSubWindow) {
        // Keep the Renaissance oil facility backdrop steady during top-level menu, dialogue, and exit transitions!
        covered = true;
        fallbackKind = 'none';
        fallbackReason = '';
      } else if (waitState.listWaiting || (this.inSubWindow && (waitState.atMenu || waitState.boxWaiting))) {
        fallbackReason = waitState.listWaiting ? 'facility_list_subscreen' : 'facility_subscreen';
        fallbackKind = 'interactive_dos';
      } else {
        fallbackReason = 'facility_transition';
        fallbackKind = 'transition';
      }
    } else if (this.scene === 'info_menu' || this.scene === 'fleet_menu') {
      fallbackReason = 'fleet_subscreen';
      fallbackKind = 'interactive_dos';
    } else {
      fallbackReason = 'scene_transition';
      fallbackKind = 'transition';
    }

    return {
      scene: this.scene,
      scope: this.scope,
      frames: [...this.frames],
      backdropKey: this.resolveBackdropKey(hud, dialogueCopy.lines),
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
      menu: {
        ...this.menu,
        items: this.menu.count > 0 ? this.menu.items.slice(0, this.menu.count) : [...this.menu.items],
      },
      dialogue: dialogueCopy,
      portraits: {
        left: this.portraits.left ? { ...this.portraits.left } : null,
        right: this.portraits.right ? { ...this.portraits.right } : null,
      },
      activeSpeakerSlot: this.activeSpeakerSlot,
      graphicId: this.graphicId,
      musicId: this.musicId,
      waitState,
      covered,
      fallbackKind,
      fallbackReason,
      lost: this.obs?.lost ?? 0,
      armed: this.obs?.armed ?? false,
      lastUpdatedAt: this.lastUpdatedAt,
    };
  }
}
