import {
  hydrateDosRegistries,
  type CultureRegion,
  type DiscoveryDef,
  type ItemDef,
  type NationId,
  type OfficerDef,
  type PortDef,
  type ShipClassDef,
} from './orthodoxData';
import { seaAudio, type BgmFile } from '../audio/seaAudio';
import { sndtVm } from '../systems/sndtVm';

interface RawDosPort {
  index: number;
  name: string;
  isVillage: boolean;
  culture: number;
  portMapIndex: number;
  wx: number;
  wy: number;
  doors: Record<string, [number, number]>;
}
interface RawDosItem {
  index: number;
  name: string;
  category: ItemDef['category'];
  power: number;
  price: number;
  secretOnly: boolean;
  desc: string;
}
interface RawDosDiscovery {
  index: number;
  name: string;
  grade: number;
  fame: number;
  reward: number;
  desc: string;
}
interface RawDosShip {
  index: number;
  name: string;
  price: number;
  maxHull: number;
  totalSpace: number;
  minCrewToSail: number;
  defaultCrew: number;
  maxCrewCap: number;
  defaultCannon: number;
  maxCannonCap: number;
  speed: number;
  minIndustry: number;
}
interface RawDosChar {
  index: number;
  firstName: string;
  lastName: string;
  name: string;
  kao: string;
  nav: number;
  combat: number;
  trade: number;
  sword: number;
}

export interface DosLoadedStats {
  ports: number;
  villages: number;
  items: number;
  discoveries: number;
  ships: number;
  characters: number;
  menus: number;
  messages: number;
  bgmTracks: number;
  snr1Lines: number;
}

// Stable canonical string aliases for the 6 protagonists' home ports & iconic cities
const PORT_ALIASES: Record<number, string> = {
  0: 'lisbon',
  1: 'seville',
  2: 'istanbul',
  4: 'algiers',
  5: 'tunis',
  6: 'valencia',
  7: 'marseille',
  8: 'genoa',
  10: 'naples',
  13: 'venice',
  18: 'alexandria',
  29: 'london',
  33: 'amsterdam',
  48: 'santo_domingo',
  99: 'nagasaki',
};

const CULTURE_NAMES: Record<number, { region: string; nation: NationId; spec: string[] }> = {
  0: { region: '伊比利亚/地中海', nation: 'portugal', spec: ['olive_oil', 'port_wine', 'wool'] },
  1: { region: '北欧/大西洋', nation: 'england', spec: ['wool_cloth', 'tin', 'timber'] },
  2: { region: '奥斯曼/北非', nation: 'ottoman', spec: ['carpet', 'coral', 'dates'] },
  3: { region: '非洲/新大陆', nation: 'spain', spec: ['gold_dust', 'ivory', 'sugar'] },
  4: { region: '波斯/印度', nation: 'portugal', spec: ['pepper', 'cinnamon', 'pearl'] },
  5: { region: '东亚/东南亚', nation: 'holland', spec: ['cloves', 'porcelain', 'silk'] },
  6: { region: '新大陆', nation: 'spain', spec: ['sugar', 'tobacco', 'coffee'] },
};

let cachedStats: DosLoadedStats | null = null;
let cachedMessages: string[] = [];

export function getDosStats(): DosLoadedStats | null {
  return cachedStats;
}

export function getSystemMessages(): string[] {
  return cachedMessages;
}

function fmtCoord(wx: number, wy: number): { lat: string; lon: string } {
  const lonDeg = Math.round(((wx - 84) / 1080) * 360);
  const wLon = ((lonDeg + 540) % 360) - 180;
  const latDeg = Math.round(90 - (wy / 540) * 180 + 6);
  return {
    lat: latDeg >= 0 ? `N${latDeg}°` : `S${-latDeg}°`,
    lon: wLon >= 0 ? `E${wLon}°` : `W${-wLon}°`,
  };
}

export async function loadDosDatabase(): Promise<DosLoadedStats> {
  const [portsRes, itemsRes, discRes, shipsRes, charsRes, msgRes, bgmRes, snr1Res] = await Promise.all([
    fetch('/data/dos/ports_130.json'),
    fetch('/data/dos/items_100.json'),
    fetch('/data/dos/discoveries_100.json'),
    fetch('/data/dos/ships_25.json'),
    fetch('/data/dos/characters.json'),
    fetch('/data/dos/messages.json'),
    fetch('/data/dos/d2_bgm.json'),
    sndtVm.loadScenario(1),
  ]);

  const rawPorts = (await portsRes.json()) as RawDosPort[];
  const rawItems = (await itemsRes.json()) as RawDosItem[];
  const rawDiscs = (await discRes.json()) as RawDosDiscovery[];
  const rawShips = (await shipsRes.json()) as RawDosShip[];
  const rawChars = (await charsRes.json()) as RawDosChar[];
  const msgJson = (await msgRes.json()) as { menuCount: number; messageCount: number; messages: string[] };
  const bgmJson = (await bgmRes.json()) as BgmFile;

  cachedMessages = msgJson.messages || [];
  seaAudio.loadBgmData(bgmJson);
  sndtVm.setCharacterNames(rawChars.map((c) => c.firstName || c.name));

  // Hydrate ALL 100 ports + 30 supply villages
  const ports: PortDef[] = rawPorts.map((rp) => {
    const c = Math.max(0, Math.min(6, rp.culture)) as CultureRegion;
    const cm = CULTURE_NAMES[c] || CULTURE_NAMES[0];
    const ll = fmtCoord(rp.wx, rp.wy);
    const id = PORT_ALIASES[rp.index] || `port_${rp.index}`;
    const nation: NationId =
      rp.index === 0 ? 'portugal'
      : rp.index === 1 ? 'spain'
      : rp.index === 2 ? 'ottoman'
      : rp.index === 8 || rp.index === 13 ? 'italy'
      : rp.index === 29 ? 'england'
      : rp.index === 33 ? 'holland'
      : cm.nation;
    return {
      id,
      name: rp.name,
      regionName: rp.isVillage ? '補給村落' : cm.region,
      culture: c,
      portIndex: rp.portMapIndex,
      isVillage: rp.isVillage,
      doors: rp.doors,
      wx: rp.wx,
      wy: rp.wy,
      lat: ll.lat,
      lon: ll.lon,
      nation,
      commerce: rp.isVillage ? 150 : 420 + ((rp.index * 53) % 480),
      industry: rp.isVillage ? 100 : 380 + ((rp.index * 47) % 500),
      specialty: cm.spec,
      desc: rp.isVillage ? '遠洋沿岸的原住民補給村落。' : `1522年真實 DOS 原版港口（#${rp.index}）。`,
    };
  });

  // Hydrate ALL 100 real items (preserving classic aliases + 02:00 secret shop exclusives)
  const items: ItemDef[] = rawItems.map((ri) => ({
    id: `item_${ri.index}`,
    name: ri.name,
    category: ri.category,
    price: ri.price,
    atk: ri.category === 'sword' ? Math.max(6, ri.power) : undefined,
    def: ri.category === 'armor' ? Math.max(4, ri.power) : undefined,
    visionBonus: ri.category === 'nav' ? 1 : undefined,
    measureBonus: ri.category === 'nav' ? 1 : undefined,
    secretOnly: ri.secretOnly,
    desc: ri.desc || ri.name,
  }));
  // Ensure iconic gameplay utility IDs remain accessible cleanly
  if (!items.some((x) => x.id === 'lime_juice')) {
    items.push({ id: 'lime_juice', name: '青檸汁', category: 'consumable', price: 120, desc: '出海時治癒全艦隊壞血病。' });
  }
  if (!items.some((x) => x.id === 'silk_scarf')) {
    items.push({ id: 'silk_scarf', name: '絲綢圍巾', category: 'gift', price: 240, desc: '送給酒館女招待可套出獨家情報。' });
  }
  if (!items.some((x) => x.id === 'tax_permit')) {
    items.push({ id: 'tax_permit', name: '免稅許可證', category: 'permit', price: 4500, secretOnly: true, desc: '【深夜密售】大幅免除各國港口交易關稅。' });
  }
  if (!items.some((x) => x.id === 'balm')) {
    items.push({ id: 'balm', name: '療傷藥膏', category: 'consumable', price: 180, desc: '恢復船長體力至滿值。' });
  }

  // Hydrate ALL 100 real discoveries from COLONY.DAT placed around real globe coastlines
  const discoveries: DiscoveryDef[] = rawDiscoversToWorld(rawDiscs, ports);

  // Hydrate ALL 25 real ship classes from DATA1[15]
  const ships: ShipClassDef[] = rawShips.map((rs) => ({
    id: `ship_${rs.index}`,
    name: rs.name,
    price: rs.price,
    maxHull: rs.maxHull,
    totalSpace: rs.totalSpace,
    defaultCrew: rs.defaultCrew,
    defaultCannon: rs.defaultCannon,
    maxCrewCap: rs.maxCrewCap,
    maxCannonCap: rs.maxCannonCap,
    minCrewToSail: rs.minCrewToSail,
    speed: rs.speed,
    turn: Math.max(48, 92 - rs.index * 1.4),
    minIndustry: rs.minIndustry,
    desc: `1994 原版艦船（#${rs.index + 1} · 總空間 ${rs.totalSpace}）。`,
  }));

  // Hydrate real 1994 officers/mates (indices 6..45 from DATA1[15] characters)
  const officers: OfficerDef[] = rawChars.slice(6, 46).map((rc, i) => ({
    id: `char_${rc.index}`,
    name: rc.name,
    role: ['航海士', '砲術長', '大副', '會計', '船匠', '領航員'][i % 6],
    kao: rc.kao,
    fee: 380 + (i % 8) * 140,
    salary: 35 + (i % 6) * 15,
    nav: rc.nav,
    combat: rc.combat,
    trade: rc.trade,
    sword: rc.sword,
    homePort: ports[i % 40]?.id || 'lisbon',
    bio: `1994 原版登場航海士（KAO #${rc.kao}）。`,
  }));

  hydrateDosRegistries({ ports, items, discoveries, ships, officers });

  // Preload SNR0 common triggers
  await sndtVm.loadScenario(0);

  cachedStats = {
    ports: ports.length,
    villages: ports.filter((p) => p.isVillage).length,
    items: rawItems.length,
    discoveries: discoveries.length,
    ships: ships.length,
    characters: rawChars.length,
    menus: msgJson.menuCount,
    messages: msgJson.messageCount,
    bgmTracks: bgmJson.trackCount,
    snr1Lines: snr1Res?.lineCount || 0,
  };
  return cachedStats;
}

function rawDiscoversToWorld(rawDiscs: RawDosDiscovery[], ports: PortDef[]): DiscoveryDef[] {
  const realPorts = ports.filter((p) => !p.isVillage);
  return rawDiscs.map((rd, i) => {
    // Anchor real known discoveries accurately near their real-world region!
    let wx = realPorts[i % realPorts.length]?.wx ?? 60;
    let wy = realPorts[i % realPorts.length]?.wy ?? 178;
    if (rd.name.includes('斯通亨奇')) { wx = 86; wy = 132; }
    else if (rd.name.includes('羅塞塔') || rd.name.includes('金字塔')) { wx = 182; wy = 212; }
    else if (rd.name.includes('直布羅陀')) { wx = 68; wy = 190; }
    else {
      // Deterministic gentle coastal offset so discoveries stay strictly hidden near global shores
      wx = (wx + ((i * 7) % 9) - 4 + 1080) % 1080;
      wy = Math.max(16, Math.min(520, wy + ((i * 5) % 9) - 4));
    }
    return {
      id: `disc_${rd.index}`,
      name: rd.name,
      wx,
      wy,
      kind: rd.name.includes('村') || rd.name.includes('部落') ? 'village' : rd.grade >= 4 ? 'wonder' : 'ruin',
      fame: rd.fame,
      reward: rd.reward,
      hint: `星級 ${'★'.repeat(rd.grade)} · 傳聞位於全球沿岸未知地帶`,
      desc: rd.desc,
    };
  });
}
