/**
 * Single source of truth for all Collector's Edition Renaissance Oil + Depth 2.5D
 * asset paths and lookup helpers (`game/public/assets/renaissance/`).
 */

export type OilMode = 'title' | 'town' | 'interior';

export interface OilAssetSpec {
  basePath: string;
  mode: OilMode;
}

/** 21 scene paintings + 46 town panoramas (13 original + 33 generated) = 67 native Depth-2.5D oil bundles. */
export const OIL_CATALOG: Record<string, OilAssetSpec> = {
  // Title & oceanic / narrative full-bleed paintings
  title:                 { basePath: '../assets/renaissance/scenes/title',                 mode: 'title' },
  event_ocean:           { basePath: '../assets/renaissance/scenes/event_ocean',           mode: 'title' },
  story_storm_sea:       { basePath: '../assets/renaissance/scenes/story_storm_sea',       mode: 'title' },
  story_shipwreck:       { basePath: '../assets/renaissance/scenes/story_shipwreck',       mode: 'title' },
  story_ending_voyage:   { basePath: '../assets/renaissance/scenes/story_ending_voyage',   mode: 'title' },

  // 7 cultural region town panoramas + 6 famous historic cities (13 total)
  lisbon:                { basePath: '../assets/renaissance/towns/lisbon',                 mode: 'town' },
  region_1_mideast:      { basePath: '../assets/renaissance/towns/region_1_mideast',       mode: 'town' },
  region_2_africa:       { basePath: '../assets/renaissance/towns/region_2_africa',        mode: 'town' },
  region_3_india:        { basePath: '../assets/renaissance/towns/region_3_india',         mode: 'town' },
  region_4_seasia:       { basePath: '../assets/renaissance/towns/region_4_seasia',        mode: 'town' },
  region_5_eastasia:     { basePath: '../assets/renaissance/towns/region_5_eastasia',      mode: 'town' },
  region_6_newworld:     { basePath: '../assets/renaissance/towns/region_6_newworld',      mode: 'town' },
  city_venice:           { basePath: '../assets/renaissance/towns/city_venice',            mode: 'town' },
  city_london:           { basePath: '../assets/renaissance/towns/city_london',            mode: 'town' },
  city_istanbul:         { basePath: '../assets/renaissance/towns/city_istanbul',          mode: 'town' },
  city_alexandria:       { basePath: '../assets/renaissance/towns/city_alexandria',        mode: 'town' },
  city_kochi:            { basePath: '../assets/renaissance/towns/city_kochi',             mode: 'town' },
  city_nagasaki:         { basePath: '../assets/renaissance/towns/city_nagasaki',          mode: 'town' },

  // 12 facilities + deck duel + 3 interior/landscape narrative illustrations (16 total)
  harbor:                { basePath: '../assets/renaissance/scenes/harbor',                mode: 'interior' },
  market:                { basePath: '../assets/renaissance/scenes/market',                mode: 'interior' },
  tavern:                { basePath: '../assets/renaissance/scenes/tavern',                mode: 'interior' },
  shipyard:              { basePath: '../assets/renaissance/scenes/shipyard',              mode: 'interior' },
  inn:                   { basePath: '../assets/renaissance/scenes/inn',                   mode: 'interior' },
  guild:                 { basePath: '../assets/renaissance/scenes/guild',                 mode: 'interior' },
  palace:                { basePath: '../assets/renaissance/scenes/palace',                mode: 'interior' },
  bank:                  { basePath: '../assets/renaissance/scenes/bank',                  mode: 'interior' },
  shop:                  { basePath: '../assets/renaissance/scenes/shop',                  mode: 'interior' },
  church:                { basePath: '../assets/renaissance/scenes/church',                mode: 'interior' },
  fortune_teller:        { basePath: '../assets/renaissance/scenes/fortune_teller',        mode: 'interior' },
  npc_house:             { basePath: '../assets/renaissance/scenes/npc_house',             mode: 'interior' },
  duel_deck:             { basePath: '../assets/renaissance/scenes/duel_deck',             mode: 'interior' },
  story_royal_audience:  { basePath: '../assets/renaissance/scenes/story_royal_audience',  mode: 'interior' },
  story_discovery_ruins: { basePath: '../assets/renaissance/scenes/story_discovery_ruins', mode: 'interior' },
  story_banquet:         { basePath: '../assets/renaissance/scenes/story_banquet',         mode: 'interior' },

  // Generated famous-city panoramas (17 keys)
  city_aden: { basePath: '../assets/renaissance/towns/city_aden', mode: 'town' },
  city_amsterdam: { basePath: '../assets/renaissance/towns/city_amsterdam', mode: 'town' },
  city_antwerp: { basePath: '../assets/renaissance/towns/city_antwerp', mode: 'town' },
  city_athens: { basePath: '../assets/renaissance/towns/city_athens', mode: 'town' },
  city_barcelona: { basePath: '../assets/renaissance/towns/city_barcelona', mode: 'town' },
  city_basra: { basePath: '../assets/renaissance/towns/city_basra', mode: 'town' },
  city_genoa: { basePath: '../assets/renaissance/towns/city_genoa', mode: 'town' },
  city_goa: { basePath: '../assets/renaissance/towns/city_goa', mode: 'town' },
  city_hamburg: { basePath: '../assets/renaissance/towns/city_hamburg', mode: 'town' },
  city_havana: { basePath: '../assets/renaissance/towns/city_havana', mode: 'town' },
  city_macau: { basePath: '../assets/renaissance/towns/city_macau', mode: 'town' },
  city_malacca: { basePath: '../assets/renaissance/towns/city_malacca', mode: 'town' },
  city_marseille: { basePath: '../assets/renaissance/towns/city_marseille', mode: 'town' },
  city_naples: { basePath: '../assets/renaissance/towns/city_naples', mode: 'town' },
  city_quanzhou: { basePath: '../assets/renaissance/towns/city_quanzhou', mode: 'town' },
  city_santodomingo: { basePath: '../assets/renaissance/towns/city_santodomingo', mode: 'town' },
  city_seville: { basePath: '../assets/renaissance/towns/city_seville', mode: 'town' },
  // Generated cultural-region variant panoramas (12 keys)
  region_0_med_a: { basePath: '../assets/renaissance/towns/region_0_med_a', mode: 'town' },
  region_0_north: { basePath: '../assets/renaissance/towns/region_0_north', mode: 'town' },
  region_1_mideast_a: { basePath: '../assets/renaissance/towns/region_1_mideast_a', mode: 'town' },
  region_1_mideast_b: { basePath: '../assets/renaissance/towns/region_1_mideast_b', mode: 'town' },
  region_2_africa_a: { basePath: '../assets/renaissance/towns/region_2_africa_a', mode: 'town' },
  region_2_africa_b: { basePath: '../assets/renaissance/towns/region_2_africa_b', mode: 'town' },
  region_3_india_a: { basePath: '../assets/renaissance/towns/region_3_india_a', mode: 'town' },
  region_3_india_b: { basePath: '../assets/renaissance/towns/region_3_india_b', mode: 'town' },
  region_4_seasia_a: { basePath: '../assets/renaissance/towns/region_4_seasia_a', mode: 'town' },
  region_5_eastasia_a: { basePath: '../assets/renaissance/towns/region_5_eastasia_a', mode: 'town' },
  region_6_newworld_a: { basePath: '../assets/renaissance/towns/region_6_newworld_a', mode: 'town' },
  region_6_newworld_b: { basePath: '../assets/renaissance/towns/region_6_newworld_b', mode: 'town' },
  // Generated supply-village panoramas (4 keys for portIndex 100..129)
  supply_village_arid: { basePath: '../assets/renaissance/towns/supply_village_arid', mode: 'town' },
  supply_village_east: { basePath: '../assets/renaissance/towns/supply_village_east', mode: 'town' },
  supply_village_newworld: { basePath: '../assets/renaissance/towns/supply_village_newworld', mode: 'town' },
  supply_village_west: { basePath: '../assets/renaissance/towns/supply_village_west', mode: 'town' },
};

/** Exact 1994 portIndex -> famous city panorama override. */
/** Exact 1994 portIndex -> famous city panorama override (24 ports incl. all 6 protagonists home ports). */
export const TOWN_CITY_OVERRIDES: Record<number, string> = {
  0: 'lisbon', 1: 'city_seville', 2: 'city_istanbul', 3: 'city_barcelona',
  7: 'city_marseille', 8: 'city_genoa', 10: 'city_naples', 13: 'city_venice',
  16: 'city_athens', 18: 'city_alexandria', 29: 'city_london', 32: 'city_antwerp',
  33: 'city_amsterdam', 35: 'city_hamburg', 44: 'city_havana', 48: 'city_santodomingo',
  72: 'city_aden', 76: 'city_basra', 82: 'city_kochi', 85: 'city_goa',
  86: 'city_malacca', 94: 'city_quanzhou', 95: 'city_macau', 99: 'city_nagasaki',
};
export const TOWN_REGION_KEYS = [
  'lisbon',
  'region_1_mideast',
  'region_2_africa',
  'region_3_india',
  'region_4_seasia',
  'region_5_eastasia',
  'region_6_newworld',
] as const;

/** Deterministic region variant pools for non-override ports (keys all registered in OIL_CATALOG). */
export const REGION_VARIANT_POOLS: Record<number, readonly string[]> = {
  1: ['region_1_mideast', 'region_1_mideast_a', 'region_1_mideast_b'],
  2: ['region_2_africa', 'region_2_africa_a', 'region_2_africa_b'],
  3: ['region_3_india', 'region_3_india_a', 'region_3_india_b'],
  4: ['region_4_seasia', 'region_4_seasia_a'],
  5: ['region_5_eastasia', 'region_5_eastasia_a'],
  6: ['region_6_newworld', 'region_6_newworld_a', 'region_6_newworld_b'],
};

const MED_VARIANT_POOL = ['region_0_med_a', 'lisbon'] as const;

export function resolveTownBackdropKey(portIndex: number, cultureRegion: number, areaId?: number): string {
  // Supply villages (100..129) show small settlement paintings rather than big-city panoramas
  if (portIndex >= 100 && portIndex < 130) {
    if (cultureRegion === 6) return 'supply_village_newworld';
    if (cultureRegion === 1 || cultureRegion === 2) return 'supply_village_arid';
    if (cultureRegion === 3 || cultureRegion === 4 || cultureRegion === 5) return 'supply_village_east';
    return 'supply_village_west';
  }
  if (portIndex in TOWN_CITY_OVERRIDES) return TOWN_CITY_OVERRIDES[portIndex];
  if (cultureRegion === 0) {
    // Northern Europe (areaId 1) non-override ports get the Northern harbor panorama rather than Lisbon
    if (areaId === 1) return 'region_0_north';
    return MED_VARIANT_POOL[Math.abs(portIndex * 7) % MED_VARIANT_POOL.length];
  }
  const pool = REGION_VARIANT_POOLS[cultureRegion];
  if (pool && pool.length > 0) {
    // Stable hash on portIndex only: identical across frames and page reloads (never flickers)
    return pool[Math.abs(portIndex * 7) % pool.length];
  }
  return TOWN_REGION_KEYS[cultureRegion] ?? 'lisbon';
}

export const PORT_ICON_KEYS = [
  'port_europe',
  'port_mideast',
  'port_africa',
  'port_india',
  'port_seasia',
  'port_eastasia',
  'port_newworld',
] as const;

/** All 36 transparent sea/battle sprite textures (relative to public/assets/renaissance/sea/). */
export const SEA_TEXTURE_KEYS = [
  // 7 cultural miniature ports
  'port_europe', 'port_mideast', 'port_africa', 'port_india',
  'port_seasia', 'port_eastasia', 'port_newworld',
  // 10 directional flagship / enemy sprites
  'ship_player', 'ship_player_n', 'ship_player_ne', 'ship_player_se', 'ship_player_s',
  'ship_enemy', 'ship_enemy_n', 'ship_enemy_ne', 'ship_enemy_se', 'ship_enemy_s',
  // 16 ship-type class hulls
  'ship_sloop', 'ship_lateen', 'ship_brigantine', 'ship_carrack',
  'ship_frigate', 'ship_galleon', 'ship_fullrig', 'ship_junk',
  'ship_hansa', 'ship_galley', 'ship_pirate_galleass', 'ship_xebec',
  'ship_ironclad', 'ship_atakebune', 'ship_dhow', 'ship_barge',
  // 3 combat FX
  'fx_cannon_flash', 'fx_water_splash', 'fx_sinking_wreck',
] as const;

/** All 25 UW2 ship indices (ships_25.json) -> sprite texture key. */
export const SHIP_TYPE_SPRITE: Record<number, string> = {
  0: 'ship_sloop',        // 輕木帆船
  1: 'ship_sloop',        // 單桅帆船
  2: 'ship_lateen',       // 單桅三角帆船
  3: 'ship_brigantine',   // 多桅帆船
  4: 'ship_lateen',       // 三角帆船
  5: 'ship_lateen',       // 多桅三角帆船
  6: 'ship_carrack',      // 多桅橫帆船
  7: 'ship_brigantine',   // 多桅小型帆船
  8: 'ship_carrack',      // 中型帆船
  9: 'ship_frigate',      // 武裝帆船
  10: 'ship_galleon',     // 西班牙大帆船
  11: 'ship_fullrig',     // 三桅帆船
  12: 'ship_sloop',       // 輕型帆船
  13: 'ship_sloop',       // 單桅快船
  14: 'ship_frigate',     // 武裝快船
  15: 'ship_fullrig',     // 三桅大型帆船
  16: 'ship_fullrig',     // 大型輪船
  17: 'ship_junk',        // 中國式帆船
  18: 'ship_lateen',      // 輕型三角帆船
  19: 'ship_hansa',       // 佛蘭德帆船
  20: 'ship_galley',      // 威尼斯炮艦
  21: 'ship_xebec',       // 混合式快船
  22: 'ship_ironclad',    // 鐵甲船
  23: 'ship_atakebune',   // 安宅船
  24: 'ship_atakebune',   // 關船
};

const ICONIC_SEA_TYPES = new Set([17, 19, 20, 21, 22, 23, 24]);

function directionalSuffix8(heading8: number): { suffix: string; flipX: boolean } {
  const h = heading8 & 7;
  // 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW
  switch (h) {
    case 0: return { suffix: '_n', flipX: false };
    case 1: return { suffix: '_ne', flipX: false };
    case 2: return { suffix: '', flipX: false };
    case 3: return { suffix: '_se', flipX: false };
    case 4: return { suffix: '_s', flipX: false };
    case 5: return { suffix: '_se', flipX: true };
    case 6: return { suffix: '', flipX: true };
    case 7: return { suffix: '_ne', flipX: true };
    default: return { suffix: '', flipX: false };
  }
}

export function resolveSeaShipSprite(
  shipType: number,
  isEnemy: boolean,
  heading8: number,
  fleetType?: number,
  cultureRegion?: number,
): { key: string; flipX: boolean } {
  const h = heading8 & 7;
  const flipSide = h >= 5 && h <= 7;
  if (ICONIC_SEA_TYPES.has(shipType)) {
    const key = shipType === 20 && isEnemy ? 'ship_pirate_galleass' : SHIP_TYPE_SPRITE[shipType];
    return { key, flipX: flipSide };
  }
  // Regional merchant hulls for NPC merchant fleets (type 0 or 1)
  if (fleetType === 0 || fleetType === 1) {
    if (cultureRegion === 1 || cultureRegion === 2 || cultureRegion === 3) {
      return { key: 'ship_dhow', flipX: flipSide };
    }
    if (cultureRegion === 4 || cultureRegion === 5) {
      return { key: 'ship_junk', flipX: flipSide };
    }
    if (fleetType === 1) {
      return { key: 'ship_barge', flipX: flipSide };
    }
  }
  const { suffix, flipX } = directionalSuffix8(h);
  const base = isEnemy ? 'ship_enemy' : 'ship_player';
  return { key: `${base}${suffix}`, flipX };
}

export function resolveBattleShipSprite(
  shipType: number,
  isEnemy: boolean,
  _isFlagship: boolean,
  face6: number,
): { key: string; flipX: boolean } {
  const f = ((face6 % 6) + 6) % 6;
  const flipHex = f === 4 || f === 5;
  if (shipType >= 0 && shipType < 25 && shipType in SHIP_TYPE_SPRITE) {
    const key = shipType === 20 && isEnemy ? 'ship_pirate_galleass' : SHIP_TYPE_SPRITE[shipType];
    return { key, flipX: flipHex };
  }
  const base = isEnemy ? 'ship_enemy' : 'ship_player';
  // 0=Up, 1=NE, 2=SE, 3=Down, 4=SW, 5=NW
  switch (f) {
    case 0: return { key: `${base}_n`, flipX: false };
    case 1: return { key: `${base}_ne`, flipX: false };
    case 2: return { key: `${base}_se`, flipX: false };
    case 3: return { key: `${base}_s`, flipX: false };
    case 4: return { key: `${base}_se`, flipX: true };
    case 5: return { key: `${base}_ne`, flipX: true };
    default: return { key: base, flipX: false };
  }
}

export type PortraitEmotion = 'angry' | 'shocked' | 'happy' | 'determined';

function detectEmotion(text: string): PortraitEmotion | null {
  if (/[！!]|可惡|該死|混蛋|憤怒|開火|別想|竟敢|殺|滾|敵人|投降|騙子/.test(text)) return 'angry';
  if (/甚麼|什麼|怎麼會|不可能|竟然|原來如此|糟糕|驚|啊！|天啊|不好了|\?!|？！/.test(text)) return 'shocked';
  if (/太好了|恭喜|乾杯|感謝|高興|哈哈|笑|歡迎|榮幸|太棒|順利|勝利/.test(text)) return 'happy';
  if (/出發|啟航|航向|決心|一定|誓|交給我|明白|走吧|準備好|航海/.test(text)) return 'determined';
  return null;
}

export function resolvePortraitAsset(
  charId: number,
  _mode: 'hd' | 'dos' = 'hd',
  dialogueText?: string,
  isActiveSpeaker = false,
): { src: string; isDos: boolean; isOil: boolean } {
  const safeId = Math.max(0, Math.min(127, charId));
  const pad = String(safeId).padStart(2, '0');
  if (isActiveSpeaker && safeId >= 0 && safeId <= 5 && dialogueText) {
    const emo = detectEmotion(dialogueText);
    if (emo) {
      return { src: `../assets/renaissance/portraits/expr_${pad}_${emo}.webp`, isDos: false, isOil: true };
    }
  }
  if (safeId === 0) {
    return { src: '../assets/renaissance/portraits/kao_00_joao.webp', isDos: false, isOil: true };
  }
  return { src: `../assets/renaissance/portraits/kao_${pad}.webp`, isDos: false, isOil: true };
}
