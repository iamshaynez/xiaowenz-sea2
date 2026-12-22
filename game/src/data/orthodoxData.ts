export type NationId = 'portugal' | 'spain' | 'ottoman' | 'england' | 'italy' | 'holland';
export type CultureRegion = 0 | 1 | 2 | 3 | 4 | 5 | 6;
// 0=Mediterranean/Iberia, 1=North Europe, 2=Islamic/Ottoman, 3=Africa, 4=India/Arabia, 5=East Asia, 6=New World

export type FacilityId =
  | 'harbor'
  | 'market'
  | 'tavern'
  | 'shipyard'
  | 'inn'
  | 'bank'
  | 'itemshop'
  | 'guild'
  | 'palace'
  | 'church';

export interface FacilityDef {
  id: FacilityId;
  name: string;
  openHour: number;  // inclusive (0..23)
  closeHour: number; // exclusive (1..24), or special handling for itemshop 02:00
  secretHour?: number; // 2 = 02:00-02:59 secret stock
  closedHint: string;
  bgKey: 'harbor' | 'tavern' | 'market' | 'shipyard' | 'guild';
  doorTile: { x: number; y: number }; // PORTMAP[0] verified authentic KOEI door tile
  signHint: string;
}

export interface PortDef {
  id: string;
  name: string;
  regionName: string;
  culture: CultureRegion;
  portIndex: number; // index into portmaps.bin (0..100)
  isVillage?: boolean;
  doors?: Record<string, [number, number]>; // exact ZA_DAT.DAT building sign coords
  wx: number; // verified 1080x540 ocean-adjacent coordinate
  wy: number;
  lat: string;
  lon: string;
  nation: NationId;
  commerce: number;
  industry: number;
  specialty: string[];
  desc: string;
}

export interface GoodDef {
  id: string;
  name: string;
  category: 'food' | 'lux' | 'craft' | 'spice';
  basePrice: number;
  originCultures: CultureRegion[];
  demandCultures: CultureRegion[];
}

export interface ShipClassDef {
  id: string;
  name: string;
  price: number;
  maxHull: number;
  totalSpace: number; // shared between crewCap + cannonCap + cargoCap!
  defaultCrew: number;
  defaultCannon: number;
  maxCrewCap: number;
  maxCannonCap: number;
  minCrewToSail: number;
  speed: number;
  turn: number;
  minIndustry: number;
  desc: string;
}

export interface HullMaterialDef {
  id: string;
  name: string;
  priceMult: number;
  hullMult: number;
  speedMod: number;
  minIndustry: number;
  desc: string;
}

export interface CannonTypeDef {
  id: string;
  name: string;
  pricePerUnit: number;
  power: number;
  range: number; // 16x10 grid cells
  desc: string;
}

export interface FigureheadDef {
  id: string;
  name: string;
  price: number;
  luckBonus: number;
  stormResist: number;
  desc: string;
}

export type ItemCategory = 'sword' | 'armor' | 'nav' | 'figurehead' | 'gift' | 'consumable' | 'permit' | 'treasure';

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  price: number;
  atk?: number;
  def?: number;
  visionBonus?: number;
  measureBonus?: number;
  secretOnly?: boolean; // only sold at 02:00-02:59 in Item Shop!
  desc: string;
}

export interface OfficerDef {
  id: string;
  name: string;
  role: string;
  kao: string;
  fee: number;
  salary: number; // monthly wage
  nav: number;
  combat: number;
  trade: number;
  sword: number;
  homePort: string;
  bio: string;
}

export interface DiscoveryDef {
  id: string;
  name: string;
  wx: number;
  wy: number;
  kind: 'wonder' | 'village' | 'ruin';
  fame: number;
  reward: number;
  hint: string;
  desc: string;
}

export interface QuestTemplate {
  id: string;
  type: 'trade' | 'bounty' | 'discovery' | 'chart';
  title: string;
  desc: string;
  targetPort?: string;
  targetGood?: string;
  targetQty?: number;
  targetDiscovery?: string;
  rewardGold: number;
  rewardFame: number;
}

export const WORLD_W = 1080;
export const WORLD_H = 540;
export const SECTOR_COLS = 90; // 1080 / 12
export const SECTOR_ROWS = 45; // 540 / 12
export const TOTAL_SECTORS = SECTOR_COLS * SECTOR_ROWS; // 4050

export const PORT_MAP_SIZE = 96;

export const NATIONS: Record<NationId, { name: string; color: string; flag: string }> = {
  portugal: { name: '葡萄牙', color: '#2b6cb0', flag: '葡' },
  spain: { name: '西班牙', color: '#b7791f', flag: '西' },
  ottoman: { name: '奥斯曼', color: '#2f855a', flag: '奥' },
  england: { name: '英格兰', color: '#9b2c2c', flag: '英' },
  italy: { name: '意大利', color: '#6b46c1', flag: '意' },
  holland: { name: '荷兰', color: '#dd6b20', flag: '荷' },
};

// Authentic 1994 DOS KOEI 10 Facilities & exact Lisbon PORTMAP[0] door coordinates
export const FACILITIES: FacilityDef[] = [
  { id: 'harbor', name: '港口栈桥', openHour: 0, closeHour: 24, closedHint: '全天开放', bgKey: 'harbor', doorTile: { x: 55, y: 69 }, signHint: '船锚标志' },
  { id: 'market', name: '交易所', openHour: 8, closeHour: 18, closedHint: '08:00–18:00 营业', bgKey: 'market', doorTile: { x: 42, y: 61 }, signHint: '天平标志' },
  { id: 'tavern', name: '酒馆', openHour: 8, closeHour: 24, closedHint: '08:00–24:00 营业', bgKey: 'tavern', doorTile: { x: 55, y: 36 }, signHint: '酒杯标志' },
  { id: 'shipyard', name: '造船厂', openHour: 8, closeHour: 18, closedHint: '08:00–18:00 营业', bgKey: 'shipyard', doorTile: { x: 79, y: 67 }, signHint: '圆规标志' },
  { id: 'inn', name: '旅馆', openHour: 0, closeHour: 24, closedHint: '全天开放（可歇息至凌晨 02:00）', bgKey: 'tavern', doorTile: { x: 37, y: 48 }, signHint: '宿屋木牌' },
  { id: 'bank', name: '银行', openHour: 8, closeHour: 16, closedHint: '08:00–16:00 营业', bgKey: 'guild', doorTile: { x: 39, y: 37 }, signHint: '金币纹章' },
  { id: 'itemshop', name: '道具店', openHour: 8, closeHour: 20, secretHour: 2, closedHint: '08:00–20:00（传闻 02:00 有密商）', bgKey: 'market', doorTile: { x: 15, y: 49 }, signHint: '宝瓶标志' },
  { id: 'guild', name: '航海公会', openHour: 8, closeHour: 18, closedHint: '08:00–18:00 营业', bgKey: 'guild', doorTile: { x: 70, y: 51 }, signHint: '蓝盾纹章' },
  { id: 'palace', name: '王宫', openHour: 8, closeHour: 17, closedHint: '08:00–17:00 接见', bgKey: 'guild', doorTile: { x: 49, y: 10 }, signHint: '王城拱门' },
  { id: 'church', name: '教会', openHour: 6, closeHour: 20, closedHint: '06:00–20:00 祈祷', bgKey: 'guild', doorTile: { x: 13, y: 64 }, signHint: '十字穹顶' },
];

export function isFacilityOpen(facilityId: FacilityId, hour: number): { open: boolean; secret: boolean; reason: string } {
  const f = FACILITIES.find((x) => x.id === facilityId)!;
  if (facilityId === 'itemshop' && hour === 2) {
    return { open: true, secret: true, reason: '深夜密商（02:00–02:59）' };
  }
  if (hour >= f.openHour && hour < f.closeHour) {
    return { open: true, secret: false, reason: '营业中' };
  }
  return { open: false, secret: false, reason: `已打烊 · ${f.closedHint}` };
}

// 24 Global Ports — exact coordinates verified by BFS flood-fill on real WORLDMAP.LZW 1080x540
export const PORTS: PortDef[] = [
  { id: 'lisbon', name: '里斯本', regionName: '伊比利亚', culture: 0, portIndex: 0, wx: 57, wy: 173, lat: 'N38°', lon: 'W09°', nation: 'portugal', commerce: 780, industry: 710, specialty: ['olive_oil', 'port_wine', 'rock_salt'], desc: '葡萄牙王室母港，大航海时代的起点。' },
  { id: 'seville', name: '塞维利亚', regionName: '伊比利亚', culture: 0, portIndex: 1, wx: 66, wy: 188, lat: 'N37°', lon: 'W06°', nation: 'spain', commerce: 760, industry: 680, specialty: ['port_wine', 'firearms', 'wool'], desc: '西班牙财富门户，火炮与葡萄酒闻名。' },
  { id: 'madeira', name: '马德拉', regionName: '大西洋', culture: 0, portIndex: 8, wx: 38, wy: 198, lat: 'N32°', lon: 'W16°', nation: 'portugal', commerce: 420, industry: 340, specialty: ['sugar', 'port_wine'], desc: '大西洋明珠，盛产甘蔗与马德拉甜酒。' },
  { id: 'valencia', name: '瓦伦西亚', regionName: '伊比利亚', culture: 0, portIndex: 1, wx: 90, wy: 180, lat: 'N39°', lon: 'W00°', nation: 'spain', commerce: 640, industry: 580, specialty: ['wool', 'olive_oil', 'silverware'], desc: '地中海西岸商港，盛产羊毛与银器。' },
  { id: 'marseille', name: '马赛', regionName: '南法', culture: 0, portIndex: 7, wx: 101, wy: 168, lat: 'N43°', lon: 'E05°', nation: 'italy', commerce: 680, industry: 610, specialty: ['port_wine', 'wool', 'glassware'], desc: '法兰西地中海门户，美酒与毛织品集散地。' },
  { id: 'genoa', name: '热那亚', regionName: '意大利', culture: 0, portIndex: 9, wx: 118, wy: 170, lat: 'N44°', lon: 'E08°', nation: 'italy', commerce: 880, industry: 850, specialty: ['velvet', 'glassware', 'silverware'], desc: '海洋共和国重镇，天鹅绒与造船术享誉全欧。' },
  { id: 'naples', name: '那不勒斯', regionName: '意大利', culture: 0, portIndex: 8, wx: 130, wy: 176, lat: 'N40°', lon: 'E14°', nation: 'italy', commerce: 740, industry: 680, specialty: ['olive_oil', 'velvet', 'glassware'], desc: '维苏威火山脚下的热情海港。' },
  { id: 'venice', name: '威尼斯', regionName: '亚得里亚海', culture: 0, portIndex: 7, wx: 141, wy: 175, lat: 'N45°', lon: 'E12°', nation: 'italy', commerce: 920, industry: 860, specialty: ['glassware', 'velvet', 'silverware'], desc: '水城霸主，连接东西方香料航路。' },
  { id: 'algiers', name: '阿尔及尔', regionName: '北非', culture: 2, portIndex: 2, wx: 97, wy: 190, lat: 'N36°', lon: 'E03°', nation: 'ottoman', commerce: 560, industry: 510, specialty: ['coral', 'copper', 'dates'], desc: '北非海风与香料交汇之地。' },
  { id: 'tunis', name: '突尼斯', regionName: '北非', culture: 2, portIndex: 2, wx: 120, wy: 190, lat: 'N36°', lon: 'E10°', nation: 'ottoman', commerce: 660, industry: 580, specialty: ['gold_dust', 'ivory', 'cinnamon'], desc: '古老迦太基故土，黄金与象牙贸易繁盛。' },
  { id: 'alexandria', name: '亚历山大', regionName: '埃及', culture: 2, portIndex: 9, wx: 174, wy: 200, lat: 'N31°', lon: 'E29°', nation: 'ottoman', commerce: 840, industry: 720, specialty: ['cotton', 'pepper', 'silk'], desc: '尼罗河三角洲重镇，东方珍宝西传之门。' },
  { id: 'istanbul', name: '伊斯坦布尔', regionName: '奥斯曼', culture: 2, portIndex: 2, wx: 177, wy: 167, lat: 'N41°', lon: 'E28°', nation: 'ottoman', commerce: 900, industry: 820, specialty: ['carpet', 'silk', 'cinnamon'], desc: '横跨欧亚的帝国首都，奥斯曼荣耀中心。' },
  { id: 'london', name: '伦敦', regionName: '北海', culture: 1, portIndex: 3, wx: 86, wy: 132, lat: 'N51°', lon: 'W00°', nation: 'england', commerce: 850, industry: 840, specialty: ['tin', 'wool_cloth', 'firearms'], desc: '泰晤士河畔的英格兰王国首都。' },
  { id: 'amsterdam', name: '阿姆斯特丹', regionName: '北海', culture: 1, portIndex: 6, wx: 102, wy: 126, lat: 'N52°', lon: 'E04°', nation: 'holland', commerce: 860, industry: 800, specialty: ['wool_cloth', 'cheese', 'timber'], desc: '荷兰低地联省的商贸与制图学中心。' },
  { id: 'cape_verde', name: '佛得角', regionName: '西非', culture: 3, portIndex: 8, wx: 26, wy: 244, lat: 'N15°', lon: 'W23°', nation: 'portugal', commerce: 360, industry: 280, specialty: ['ivory', 'rock_salt'], desc: '大西洋西非外海的黄金补给跳板。' },
  { id: 'luanda', name: '罗安达', regionName: '西非', culture: 3, portIndex: 6, wx: 119, wy: 335, lat: 'S08°', lon: 'E13°', nation: 'portugal', commerce: 460, industry: 340, specialty: ['ivory', 'gold_dust', 'copper'], desc: '赤道以南西非航路的关键深水港。' },
  { id: 'cape_town', name: '开普敦', regionName: '南非', culture: 3, portIndex: 7, wx: 132, wy: 420, lat: 'S33°', lon: 'E18°', nation: 'holland', commerce: 440, industry: 380, specialty: ['gold_dust', 'copper', 'timber'], desc: '好望角风暴海域的救命补给港。' },
  { id: 'sofala', name: '索法拉', regionName: '东非', culture: 3, portIndex: 8, wx: 192, wy: 398, lat: 'S20°', lon: 'E34°', nation: 'portugal', commerce: 520, industry: 360, specialty: ['gold_dust', 'ivory', 'cinnamon'], desc: '通往印度洋的东非黄金商港。' },
  { id: 'ormuz', name: '霍尔木兹', regionName: '波斯湾', culture: 4, portIndex: 9, wx: 252, wy: 228, lat: 'N27°', lon: 'E56°', nation: 'ottoman', commerce: 780, industry: 580, specialty: ['pearl', 'carpet', 'cloves'], desc: '波斯湾咽喉，珍珠与阿拉伯香料云集。' },
  { id: 'calicut', name: '卡利卡特', regionName: '印度', culture: 4, portIndex: 7, wx: 308, wy: 266, lat: 'N11°', lon: 'E75°', nation: 'portugal', commerce: 860, industry: 660, specialty: ['pepper', 'cinnamon', 'cotton'], desc: '传说中的香料之都，黑胡椒产地。' },
  { id: 'malacca', name: '马六甲', regionName: '东南亚', culture: 5, portIndex: 6, wx: 387, wy: 292, lat: 'N02°', lon: 'E102°', nation: 'portugal', commerce: 800, industry: 640, specialty: ['cloves', 'nutmeg', 'pepper'], desc: '东西洋十字路口，丁香与肉豆蔻集散地。' },
  { id: 'sakai', name: '堺', regionName: '东亚', culture: 5, portIndex: 9, wx: 498, wy: 186, lat: 'N34°', lon: 'E135°', nation: 'portugal', commerce: 880, industry: 820, specialty: ['porcelain', 'silk', 'tea'], desc: '远东自由商港，精绝瓷器与生丝汇聚。' },
  { id: 'santo_domingo', name: '圣多明各', regionName: '新大陆', culture: 6, portIndex: 1, wx: 894, wy: 248, lat: 'N18°', lon: 'W69°', nation: 'spain', commerce: 640, industry: 500, specialty: ['sugar', 'tobacco', 'gold_dust'], desc: '加勒比海新大陆总督驻地。' },
  { id: 'rio', name: '里约热内卢', regionName: '新大陆', culture: 6, portIndex: 3, wx: 1033, wy: 377, lat: 'S22°', lon: 'W43°', nation: 'portugal', commerce: 580, industry: 460, specialty: ['sugar', 'coffee', 'timber'], desc: '南美黄金海湾，远洋补给要地。' },
];

export const GOODS: GoodDef[] = [
  { id: 'olive_oil', name: '橄榄油', category: 'food', basePrice: 44, originCultures: [0], demandCultures: [1, 2, 6] },
  { id: 'port_wine', name: '波尔图酒', category: 'food', basePrice: 68, originCultures: [0], demandCultures: [1, 2, 5] },
  { id: 'rock_salt', name: '海盐', category: 'food', basePrice: 28, originCultures: [0, 3], demandCultures: [1, 4] },
  { id: 'cheese', name: '奶酪', category: 'food', basePrice: 52, originCultures: [1], demandCultures: [0, 2] },
  { id: 'sugar', name: '蔗糖', category: 'food', basePrice: 64, originCultures: [0, 6], demandCultures: [1, 2, 0] },
  { id: 'dates', name: '椰枣', category: 'food', basePrice: 46, originCultures: [2], demandCultures: [0, 1] },
  { id: 'coffee', name: '咖啡豆', category: 'food', basePrice: 120, originCultures: [6, 4], demandCultures: [0, 1, 2] },
  { id: 'tea', name: '茶叶', category: 'food', basePrice: 148, originCultures: [5], demandCultures: [0, 1, 2] },
  { id: 'wool', name: '美利奴羊毛', category: 'craft', basePrice: 56, originCultures: [0], demandCultures: [1, 2] },
  { id: 'wool_cloth', name: '精纺毛呢', category: 'craft', basePrice: 92, originCultures: [1], demandCultures: [0, 2, 3, 6] },
  { id: 'cotton', name: '棉花', category: 'craft', basePrice: 62, originCultures: [2, 4], demandCultures: [0, 1] },
  { id: 'timber', name: '优质木材', category: 'craft', basePrice: 74, originCultures: [1, 3, 6], demandCultures: [0, 2, 4] },
  { id: 'tin', name: '锡矿', category: 'craft', basePrice: 82, originCultures: [1], demandCultures: [0, 2, 4] },
  { id: 'copper', name: '铜矿', category: 'craft', basePrice: 88, originCultures: [2, 3], demandCultures: [0, 1] },
  { id: 'firearms', name: '火绳枪', category: 'craft', basePrice: 152, originCultures: [0, 1], demandCultures: [3, 4, 5, 6] },
  { id: 'tobacco', name: '烟草', category: 'lux', basePrice: 138, originCultures: [6], demandCultures: [0, 1, 2] },
  { id: 'velvet', name: '热那亚天鹅绒', category: 'lux', basePrice: 175, originCultures: [0], demandCultures: [1, 2, 4, 5] },
  { id: 'glassware', name: '水晶玻璃器', category: 'lux', basePrice: 118, originCultures: [0], demandCultures: [1, 2, 3, 6] },
  { id: 'silverware', name: '雕花银器', category: 'lux', basePrice: 146, originCultures: [0], demandCultures: [2, 4, 5] },
  { id: 'carpet', name: '波斯地毯', category: 'lux', basePrice: 192, originCultures: [2, 4], demandCultures: [0, 1] },
  { id: 'coral', name: '红珊瑚', category: 'lux', basePrice: 148, originCultures: [2], demandCultures: [0, 1, 5] },
  { id: 'ivory', name: '象牙', category: 'lux', basePrice: 204, originCultures: [2, 3], demandCultures: [0, 1, 5] },
  { id: 'pearl', name: '波斯珍珠', category: 'lux', basePrice: 245, originCultures: [4], demandCultures: [0, 1, 2] },
  { id: 'gold_dust', name: '沙金', category: 'lux', basePrice: 295, originCultures: [2, 3, 6], demandCultures: [0, 1, 4] },
  { id: 'cinnamon', name: '肉桂', category: 'spice', basePrice: 185, originCultures: [2, 4], demandCultures: [0, 1] },
  { id: 'pepper', name: '黑胡椒', category: 'spice', basePrice: 215, originCultures: [4, 5], demandCultures: [0, 1, 2] },
  { id: 'cloves', name: '丁香', category: 'spice', basePrice: 265, originCultures: [4, 5], demandCultures: [0, 1, 2] },
  { id: 'nutmeg', name: '肉豆蔻', category: 'spice', basePrice: 280, originCultures: [5], demandCultures: [0, 1, 2] },
  { id: 'silk', name: '东方生丝', category: 'lux', basePrice: 260, originCultures: [2, 5], demandCultures: [0, 1] },
  { id: 'porcelain', name: '青花瓷', category: 'craft', basePrice: 220, originCultures: [5], demandCultures: [0, 1, 2] },
];

// 10 Authentic Ship Classes with shared totalSpace (crewCap + cannonCap + cargoCap = totalSpace)
export const SHIP_CLASSES: ShipClassDef[] = [
  { id: 'balsa', name: '轻帆艇', price: 1200, maxHull: 45, totalSpace: 80, defaultCrew: 16, defaultCannon: 4, maxCrewCap: 32, maxCannonCap: 8, minCrewToSail: 6, speed: 7.4, turn: 88, minIndustry: 100, desc: '小巧灵活的沿岸快艇，入门跑商或探查之用。' },
  { id: 'hansa_cog', name: '汉萨柯克船', price: 2400, maxHull: 80, totalSpace: 160, defaultCrew: 30, defaultCannon: 8, maxCrewCap: 60, maxCannonCap: 16, minCrewToSail: 10, speed: 6.2, turn: 70, minIndustry: 200, desc: '结实耐用的老式货船，适合近海入门跑商。' },
  { id: 'caravel_r', name: '轻型卡拉维尔', price: 3800, maxHull: 100, totalSpace: 220, defaultCrew: 45, defaultCannon: 16, maxCrewCap: 80, maxCannonCap: 24, minCrewToSail: 12, speed: 8.4, turn: 82, minIndustry: 300, desc: '葡萄牙远洋主力，兼顾操帆与货舱。' },
  { id: 'caravel_l', name: '拉丁帆卡拉维尔', price: 5400, maxHull: 120, totalSpace: 240, defaultCrew: 55, defaultCannon: 20, maxCrewCap: 90, maxCannonCap: 30, minCrewToSail: 14, speed: 9.8, turn: 90, minIndustry: 450, desc: '逆风性能极佳的三角帆快船，远洋探索利器。' },
  { id: 'nao', name: '瑙船', price: 7800, maxHull: 150, totalSpace: 340, defaultCrew: 65, defaultCannon: 28, maxCrewCap: 120, maxCannonCap: 40, minCrewToSail: 18, speed: 7.6, turn: 68, minIndustry: 550, desc: '大吨位远洋商船，货舱极为宽敞。' },
  { id: 'carrack', name: '卡拉克帆船', price: 10400, maxHull: 180, totalSpace: 420, defaultCrew: 90, defaultCannon: 36, maxCrewCap: 150, maxCannonCap: 56, minCrewToSail: 22, speed: 8.2, turn: 66, minIndustry: 620, desc: '高耸尾楼远洋大帆船，商战两用王者。' },
  { id: 'flemish_galleon', name: '佛拉芒盖伦', price: 14500, maxHull: 215, totalSpace: 480, defaultCrew: 110, defaultCannon: 48, maxCrewCap: 180, maxCannonCap: 70, minCrewToSail: 26, speed: 8.4, turn: 62, minIndustry: 700, desc: '北方海域重型护航战舰。' },
  { id: 'galleon', name: '大型盖伦船', price: 18000, maxHull: 250, totalSpace: 560, defaultCrew: 130, defaultCannon: 60, maxCrewCap: 220, maxCannonCap: 88, minCrewToSail: 30, speed: 8.8, turn: 60, minIndustry: 750, desc: '重装海上堡垒，能轻松压制海盗主力。' },
  { id: 'venetian_galleass', name: '威尼斯大帆船', price: 25000, maxHull: 310, totalSpace: 660, defaultCrew: 160, defaultCannon: 76, maxCrewCap: 260, maxCannonCap: 110, minCrewToSail: 38, speed: 9.2, turn: 58, minIndustry: 820, desc: '地中海终极旗舰，风帆与巨桨并驱的霸主。' },
  { id: 'tekkousen', name: '铁甲船', price: 32000, maxHull: 380, totalSpace: 720, defaultCrew: 200, defaultCannon: 96, maxCrewCap: 300, maxCannonCap: 130, minCrewToSail: 45, speed: 7.9, turn: 52, minIndustry: 800, desc: '远东传奇铁皮巨舰，耐久无敌。' },
];

export const HULL_MATERIALS: HullMaterialDef[] = [
  { id: 'cedar', name: '杉木', priceMult: 1.0, hullMult: 1.0, speedMod: 0, minIndustry: 100, desc: '经济实惠的基础船材。' },
  { id: 'beech', name: '榉木', priceMult: 1.25, hullMult: 1.15, speedMod: 0.2, minIndustry: 300, desc: '韧性良好的欧洲船材。' },
  { id: 'oak', name: '橡木', priceMult: 1.55, hullMult: 1.32, speedMod: 0.0, minIndustry: 550, desc: '海军主力军舰首选硬木。' },
  { id: 'mahogany', name: '桃花心木', priceMult: 1.9, hullMult: 1.48, speedMod: 0.4, minIndustry: 720, desc: '轻盈而坚固的远洋名贵木材。' },
  { id: 'teak', name: '柚木', priceMult: 2.35, hullMult: 1.68, speedMod: 0.5, minIndustry: 800, desc: '防蛀耐浪的终极造船木材。' },
];

export const CANNON_TYPES: CannonTypeDef[] = [
  { id: 'demiculverin', name: '轻型蛇炮', pricePerUnit: 80, power: 1.0, range: 3, desc: '射程较近，价格低廉。' },
  { id: 'saker', name: '猎鹰炮', pricePerUnit: 135, power: 1.35, range: 3, desc: '均衡的中型舷炮。' },
  { id: 'culverin', name: '长管蛇炮', pricePerUnit: 210, power: 1.65, range: 4, desc: '射程远，适合上风风筝。' },
  { id: 'demicannon', name: '半加农炮', pricePerUnit: 320, power: 2.15, range: 4, desc: '重型近战杀器。' },
  { id: 'cannon', name: '重型加农炮', pricePerUnit: 480, power: 2.8, range: 5, desc: '轰碎敌船龙骨的海上巨炮。' },
];

export const FIGUREHEADS: FigureheadDef[] = [
  { id: 'none', name: '无船首像', price: 0, luckBonus: 0, stormResist: 0, desc: '朴素的船首。' },
  { id: 'dolphin', name: '海豚像', price: 900, luckBonus: 6, stormResist: 0.12, desc: '保佑舰队顺风顺水。' },
  { id: 'mermaid', name: '人鱼像', price: 2400, luckBonus: 14, stormResist: 0.25, desc: '大幅降低坏血病与暴风威胁。' },
  { id: 'goddess', name: '女神像', price: 6800, luckBonus: 26, stormResist: 0.45, desc: '传说中的守护圣像。' },
];

export const ITEMS: ItemDef[] = [
  // Swords
  { id: 'sabre', name: '水手弯刀', category: 'sword', price: 320, atk: 8, desc: '单挑基础佩剑（攻击 +8）。' },
  { id: 'rapier', name: '托莱多细剑', category: 'sword', price: 1100, atk: 18, desc: '名匠打造的灵巧刺剑（攻击 +18）。' },
  { id: 'damascus', name: '大马士革钢剑', category: 'sword', price: 3200, atk: 30, secretOnly: true, desc: '【深夜密售】吹毛断发的神兵（攻击 +30）。' },
  { id: 'flamberge', name: '圣焰双手剑', category: 'sword', price: 7800, atk: 44, secretOnly: true, desc: '【深夜密售】王室禁卫秘藏名剑（攻击 +44）。' },
  // Armors
  { id: 'leather_coat', name: '厚革皮甲', category: 'armor', price: 280, def: 6, desc: '基础防身护甲（防御 +6）。' },
  { id: 'chain_mail', name: '精钢锁子甲', category: 'armor', price: 1400, def: 15, desc: '可靠抵御挥砍（防御 +15）。' },
  { id: 'plate_cuirass', name: '米兰板甲', category: 'armor', price: 4200, def: 28, secretOnly: true, desc: '【深夜密售】大师级全身胸甲（防御 +28）。' },
  // Nav gear
  { id: 'quadrant', name: '象限仪', category: 'nav', price: 850, measureBonus: 1, desc: '提高海上经纬度测量精度。' },
  { id: 'sextant', name: '六分仪', category: 'nav', price: 2600, measureBonus: 2, secretOnly: true, desc: '【深夜密售】远洋精确测绘神器。' },
  { id: 'telescope', name: '黄铜望远镜', category: 'nav', price: 1800, visionBonus: 1, desc: '扩大迷雾探索视野与发现概率。' },
  // Gifts / Consumables / Permit
  { id: 'silk_scarf', name: '丝绸围巾', category: 'gift', price: 240, desc: '送给酒馆女招待可套出独家情报。' },
  { id: 'ruby_ring', name: '红宝石戒指', category: 'gift', price: 960, desc: '贵重礼物，大幅博取好感与秘闻。' },
  { id: 'lime_juice', name: '青柠汁', category: 'consumable', price: 120, desc: '出海时治愈全舰队坏血病。' },
  { id: 'balm', name: '疗伤药膏', category: 'consumable', price: 180, desc: '单挑前或受损后恢复船长体力。' },
  { id: 'tax_permit', name: '免税许可证', category: 'permit', price: 4500, secretOnly: true, desc: '【深夜密售】大幅免除各国港口交易关税。' },
];

export const OFFICERS: OfficerDef[] = [
  { id: 'rocco', name: '洛克·阿伦克尔', role: '首席大副', kao: '22', fee: 400, salary: 40, nav: 84, combat: 88, trade: 65, sword: 82, homePort: 'lisbon', bio: '效忠法雷尔家三十年的老水手，航海与剑术俱佳。' },
  { id: 'ali_m', name: '阿里·阿卜杜拉', role: '领航员', kao: '05', fee: 550, salary: 55, nav: 92, combat: 58, trade: 78, sword: 56, homePort: 'seville', bio: '精通北非季风与星象测距的天才领航员。' },
  { id: 'enrique', name: '恩里克·门德斯', role: '首席船匠', kao: '06', fee: 480, salary: 48, nav: 72, combat: 62, trade: 70, sword: 60, homePort: 'lisbon', bio: '能大幅降低修理与改装费用的传奇技师。' },
  { id: 'balboa', name: '巴尔博亚', role: '炮术长', kao: '07', fee: 650, salary: 65, nav: 68, combat: 94, trade: 50, sword: 90, homePort: 'algiers', bio: '经验丰富的老炮手，齐射伤害显著提升。' },
  { id: 'carlos', name: '卡洛斯·迪亚斯', role: '大账房', kao: '10', fee: 600, salary: 60, nav: 66, combat: 60, trade: 96, sword: 52, homePort: 'genoa', bio: '热那亚商会出身的理财专家，买进卖出更划算。' },
  { id: 'matthew', name: '马修·霍金斯', role: '副官', kao: '18', fee: 700, salary: 70, nav: 82, combat: 86, trade: 68, sword: 84, homePort: 'london', bio: '英格兰海军军官出身，擅长僚舰指挥。' },
  { id: 'mercator', name: '墨卡托', role: '制图学者', kao: '16', fee: 900, salary: 85, nav: 98, combat: 45, trade: 82, sword: 40, homePort: 'amsterdam', bio: '世界地图大师，出售海图回报大幅提高。' },
  { id: 'catalina_o', name: '卡特琳娜·埃兰特', role: '客座舰长', kao: '01', fee: 1200, salary: 120, nav: 88, combat: 96, trade: 72, sword: 94, homePort: 'valencia', bio: '西班牙传奇女船长，海战与单挑的王牌。' },
  { id: 'sinan', name: '西楠·帕夏', role: '海战专家', kao: '23', fee: 980, salary: 95, nav: 84, combat: 92, trade: 64, sword: 88, homePort: 'istanbul', bio: '奥斯曼著名舰队指挥官。' },
  { id: 'vasco', name: '瓦斯科·努涅斯', role: '探险家', kao: '20', fee: 760, salary: 75, nav: 90, combat: 76, trade: 66, sword: 74, homePort: 'tunis', bio: '热衷于发掘未知奇观与部落的勇士。' },
];

// 12 Hidden Global Discoveries & Villages — NEVER pre-shown on the map! Discovered via lookout/landSearch!
export const DISCOVERIES: DiscoveryDef[] = [
  { id: 'gibraltar', name: '直布罗陀巨岩', wx: 64, wy: 190, kind: 'wonder', fame: 180, reward: 1600, hint: '伊比利亚最南端海峡北岸', desc: '传说中赫拉克勒斯立下的大西洋之门巨岩。' },
  { id: 'laurisilva', name: '马德拉月桂林', wx: 39, wy: 196, kind: 'wonder', fame: 220, reward: 2000, hint: '马德拉岛近海云雾缭绕之处', desc: '古老而郁郁葱葱的亚热带原始月桂林。' },
  { id: 'carthage', name: '迦太基遗迹', wx: 121, wy: 191, kind: 'ruin', fame: 300, reward: 2800, hint: '突尼斯港外海岬角', desc: '汉尼拔古帝国留下的断壁残垣与大理石柱。' },
  { id: 'stonehenge', name: '巨石阵', wx: 83, wy: 131, kind: 'ruin', fame: 280, reward: 2600, hint: '英格兰南岸高地附近', desc: '远古先民立下的神秘环状巨石遗迹。' },
  { id: 'vesuvius', name: '维苏威火山', wx: 132, wy: 175, kind: 'wonder', fame: 320, reward: 3000, hint: '那不勒斯海湾东南侧', desc: '终年升腾着白烟的著名地中海活火山。' },
  { id: 'pyramids', name: '吉萨金字塔', wx: 174, wy: 202, kind: 'ruin', fame: 420, reward: 4200, hint: '亚历山大港以南尼罗河畔', desc: '巍然屹立于沙漠中的古埃及法老陵墓。' },
  { id: 'sahara_oasis', name: '西非补给村', wx: 28, wy: 248, kind: 'village', fame: 120, reward: 800, hint: '佛得角附近的沿海村落', desc: '友好土著村落，可免费补充淡水与粮食。' },
  { id: 'victoria_falls', name: '好望角巨浪碑', wx: 134, wy: 422, kind: 'wonder', fame: 380, reward: 3600, hint: '非洲大陆最南端', desc: '大西洋与印度洋风暴交汇的传奇海岬。' },
  { id: 'zanzibar_spice', name: '东非丁香谷', wx: 194, wy: 392, kind: 'village', fame: 260, reward: 2200, hint: '索法拉东北侧海岸', desc: '香气四溢的神秘沿岸村落。' },
  { id: 'taj_preview', name: '马拉巴尔神庙', wx: 310, wy: 268, kind: 'ruin', fame: 440, reward: 4500, hint: '卡利卡特近海', desc: '雕工繁复的印度古老石窟神庙。' },
  { id: 'fuji_view', name: '富士圣峰', wx: 500, wy: 184, kind: 'wonder', fame: 520, reward: 5500, hint: '远东堺港以东海面遥望', desc: '雪顶直插云霄的东方绝景。' },
  { id: 'mayan_ruin', name: '玛雅神殿', wx: 890, wy: 250, kind: 'ruin', fame: 540, reward: 6000, hint: '圣多明各以西加勒比岸边', desc: '隐藏在热带丛林中的阶梯金字塔。' },
];

export const QUEST_TEMPLATES: QuestTemplate[] = [
  { id: 'q_oil_tunis', type: 'trade', title: '运送橄榄油至突尼斯', desc: '购入 15 吨橄榄油并停靠突尼斯港交付。', targetPort: 'tunis', targetGood: 'olive_oil', targetQty: 15, rewardGold: 1800, rewardFame: 140 },
  { id: 'q_velvet_lisbon', type: 'trade', title: '向里斯本运送天鹅绒', desc: '运送 10 吨热那亚天鹅绒回里斯本。', targetPort: 'lisbon', targetGood: 'velvet', targetQty: 10, rewardGold: 2600, rewardFame: 190 },
  { id: 'q_pirate_bounty', type: 'bounty', title: '清剿地中海海盗', desc: '出海击败任意一支海盗舰队并返回汇报。', rewardGold: 2400, rewardFame: 240 },
  { id: 'q_disc_gibraltar', type: 'discovery', title: '测绘直布罗陀巨岩', desc: '在塞维利亚外海使用【瞭望】发现直布罗陀巨岩。', targetDiscovery: 'gibraltar', rewardGold: 1600, rewardFame: 200 },
  { id: 'q_chart_sale', type: 'chart', title: '呈报 60 扇区新海图', desc: '出海探索未知迷雾后回航海公会出售海图。', rewardGold: 1800, rewardFame: 180 },
];

export const HD_PORTRAITS_AVAILABLE = new Set(['00', '01', '02', '04', '05', '06', '07', '10']);

export function getPort(id: string): PortDef {
  return PORTS.find((p) => p.id === id) || PORTS[0];
}
export function getPortByIndex(idx: number): PortDef {
  return PORTS.find((p) => p.portIndex === idx) || PORTS[0];
}
export function hydrateDosRegistries(payload: {
  ports: PortDef[];
  items: ItemDef[];
  discoveries: DiscoveryDef[];
  ships: ShipClassDef[];
  officers: OfficerDef[];
}): void {
  if (payload.ports.length > 0) {
    PORTS.splice(0, PORTS.length, ...payload.ports);
  }
  if (payload.items.length > 0) {
    ITEMS.splice(0, ITEMS.length, ...payload.items);
  }
  if (payload.discoveries.length > 0) {
    DISCOVERIES.splice(0, DISCOVERIES.length, ...payload.discoveries);
  }
  if (payload.ships.length > 0) {
    SHIP_CLASSES.splice(0, SHIP_CLASSES.length, ...payload.ships);
  }
  if (payload.officers.length > 0) {
    OFFICERS.splice(0, OFFICERS.length, ...payload.officers);
  }
}
export function getGood(id: string): GoodDef {
  return GOODS.find((g) => g.id === id) || GOODS[0];
}
export function getShipClass(id: string): ShipClassDef {
  return SHIP_CLASSES.find((s) => s.id === id) || SHIP_CLASSES[2];
}
export function getMaterial(id: string): HullMaterialDef {
  return HULL_MATERIALS.find((m) => m.id === id) || HULL_MATERIALS[0];
}
export function getCannon(id: string): CannonTypeDef {
  return CANNON_TYPES.find((c) => c.id === id) || CANNON_TYPES[0];
}
export function getFigurehead(id: string): FigureheadDef {
  return FIGUREHEADS.find((f) => f.id === id) || FIGUREHEADS[0];
}
export function getItem(id: string): ItemDef {
  return ITEMS.find((i) => i.id === id) || ITEMS[0];
}
export function getOfficer(id: string): OfficerDef {
  return OFFICERS.find((o) => o.id === id) || OFFICERS[0];
}
export function getFacility(id: FacilityId): FacilityDef {
  return FACILITIES.find((f) => f.id === id) || FACILITIES[0];
}

export function getRankTitle(fame: number): string {
  if (fame >= 3000) return '公爵';
  if (fame >= 1800) return '侯爵';
  if (fame >= 1100) return '伯爵';
  if (fame >= 650) return '子爵';
  if (fame >= 350) return '男爵';
  if (fame >= 150) return '准男爵';
  return '骑士';
}

export function getPortraitUrl(kaoId: string, mode: 'hd' | 'dos'): string {
  if (mode === 'hd' && HD_PORTRAITS_AVAILABLE.has(kaoId)) {
    return `/assets/portraits/hd_kao_${kaoId}.png`;
  }
  return `/assets/portraits/dos_kao_${kaoId}.png`;
}

export function getSectorId(wx: number, wy: number): number {
  const sx = ((Math.floor(wx) % WORLD_W) + WORLD_W) % WORLD_W;
  const sy = Math.max(0, Math.min(WORLD_H - 1, Math.floor(wy)));
  return Math.floor(sy / 12) * SECTOR_COLS + Math.floor(sx / 12);
}

export function wrapWorldX(x: number): number {
  return ((x % WORLD_W) + WORLD_W) % WORLD_W;
}

export function shortestDeltaX(fromX: number, toX: number): number {
  let d = toX - fromX;
  if (d > WORLD_W / 2) d -= WORLD_W;
  if (d < -WORLD_W / 2) d += WORLD_W;
  return d;
}

export function getGoodPrice(port: PortDef, good: GoodDef, day: number, isBuy: boolean, tradeSkill: number, hasPermit: boolean): number {
  let mult = 1.0;
  if (good.originCultures.includes(port.culture)) mult *= 0.62;
  if (good.demandCultures.includes(port.culture)) mult *= 1.54;
  if (port.specialty.includes(good.id)) mult *= 0.72;
  // Market index cycle (deterministic 16-day wave per port+good)
  const wave = Math.sin((day * 0.42) + good.id.length * 1.7 + port.portIndex * 0.9 + port.commerce * 0.01);
  mult *= 1 + wave * 0.14;
  const skillBonus = Math.min(0.18, tradeSkill * 0.0014);
  const tax = hasPermit ? 0 : 0.06;
  if (isBuy) {
    mult *= 1.04 - skillBonus + tax;
  } else {
    mult *= 0.94 + skillBonus - tax * 0.5;
  }
  return Math.max(12, Math.round(good.basePrice * mult));
}
