/**
 * Single source of truth for all Collector's Edition Renaissance Oil + Depth 2.5D
 * asset paths and lookup helpers (`game/public/assets/renaissance/`).
 */

export type OilMode = 'title' | 'town' | 'interior';

export interface OilAssetSpec {
  basePath: string;
  mode: OilMode;
}

/** 77 scene bundles (54 legacy + 4 G1 incident CGs + 18 E1 ending epilogues + gamble_hall tavern dice/card hall) + 122 town bundles = 199 native Depth-2.5D oil bundles. */
export const OIL_CATALOG: Record<string, OilAssetSpec> = {
  // Title & oceanic / narrative full-bleed paintings
  gamble_hall:           { basePath: '../assets/renaissance/scenes/gamble_hall',           mode: 'interior' },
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

  // Generated event/story CG oil panoramas (33 keys: 27 story_ev_* + 6 story_g_*, excluding KOEI logo block 60)
  story_ev_01: { basePath: '../assets/renaissance/scenes/story_ev_01', mode: 'title' },
  story_ev_02: { basePath: '../assets/renaissance/scenes/story_ev_02', mode: 'interior' },
  story_ev_03: { basePath: '../assets/renaissance/scenes/story_ev_03', mode: 'title' },
  story_ev_04: { basePath: '../assets/renaissance/scenes/story_ev_04', mode: 'title' },
  story_ev_05: { basePath: '../assets/renaissance/scenes/story_ev_05', mode: 'interior' },
  story_ev_06: { basePath: '../assets/renaissance/scenes/story_ev_06', mode: 'title' },
  story_ev_07: { basePath: '../assets/renaissance/scenes/story_ev_07', mode: 'interior' },
  story_ev_08: { basePath: '../assets/renaissance/scenes/story_ev_08', mode: 'title' },
  story_ev_09: { basePath: '../assets/renaissance/scenes/story_ev_09', mode: 'title' },
  story_ev_10: { basePath: '../assets/renaissance/scenes/story_ev_10', mode: 'interior' },
  story_ev_11: { basePath: '../assets/renaissance/scenes/story_ev_11', mode: 'interior' },
  story_ev_12: { basePath: '../assets/renaissance/scenes/story_ev_12', mode: 'title' },
  story_ev_13: { basePath: '../assets/renaissance/scenes/story_ev_13', mode: 'interior' },
  story_ev_14: { basePath: '../assets/renaissance/scenes/story_ev_14', mode: 'interior' },
  story_ev_15: { basePath: '../assets/renaissance/scenes/story_ev_15', mode: 'interior' },
  story_ev_16: { basePath: '../assets/renaissance/scenes/story_ev_16', mode: 'interior' },
  story_ev_17: { basePath: '../assets/renaissance/scenes/story_ev_17', mode: 'interior' },
  story_ev_18: { basePath: '../assets/renaissance/scenes/story_ev_18', mode: 'title' },
  story_ev_19: { basePath: '../assets/renaissance/scenes/story_ev_19', mode: 'title' },
  story_ev_20: { basePath: '../assets/renaissance/scenes/story_ev_20', mode: 'interior' },
  story_ev_21: { basePath: '../assets/renaissance/scenes/story_ev_21', mode: 'interior' },
  story_ev_22: { basePath: '../assets/renaissance/scenes/story_ev_22', mode: 'title' },
  story_ev_23: { basePath: '../assets/renaissance/scenes/story_ev_23', mode: 'interior' },
  story_ev_24: { basePath: '../assets/renaissance/scenes/story_ev_24', mode: 'title' },
  story_ev_25: { basePath: '../assets/renaissance/scenes/story_ev_25', mode: 'interior' },
  story_ev_26: { basePath: '../assets/renaissance/scenes/story_ev_26', mode: 'interior' },
  story_ev_27: { basePath: '../assets/renaissance/scenes/story_ev_27', mode: 'interior' },
  story_g_57: { basePath: '../assets/renaissance/scenes/story_g_57', mode: 'interior' },
  story_g_58: { basePath: '../assets/renaissance/scenes/story_g_58', mode: 'title' },
  story_g_59: { basePath: '../assets/renaissance/scenes/story_g_59', mode: 'title' },
  story_g_61: { basePath: '../assets/renaissance/scenes/story_g_61', mode: 'title' },
  story_g_63: { basePath: '../assets/renaissance/scenes/story_g_63', mode: 'interior' },
  story_g_64: { basePath: '../assets/renaissance/scenes/story_g_64', mode: 'interior' },
  // G1 missing GRAPH.DAT incident illustrations (blocks 53..56, mode from catalog; block 60 KOEI logo excluded)
  story_g_53: { basePath: '../assets/renaissance/scenes/story_g_53', mode: 'interior' },
  story_g_54: { basePath: '../assets/renaissance/scenes/story_g_54', mode: 'title' },
  story_g_55: { basePath: '../assets/renaissance/scenes/story_g_55', mode: 'title' },
  story_g_56: { basePath: '../assets/renaissance/scenes/story_g_56', mode: 'interior' },

  // E1 ENDGRP.DAT ending epilogue illustrations (18 painted blocks from original END.EXE archive)
  end_cg_00: { basePath: '../assets/renaissance/scenes/end_cg_00', mode: 'title' },
  end_cg_01: { basePath: '../assets/renaissance/scenes/end_cg_01', mode: 'interior' },
  end_cg_02: { basePath: '../assets/renaissance/scenes/end_cg_02', mode: 'interior' },
  end_cg_03: { basePath: '../assets/renaissance/scenes/end_cg_03', mode: 'title' },
  end_cg_04: { basePath: '../assets/renaissance/scenes/end_cg_04', mode: 'title' },
  end_cg_05: { basePath: '../assets/renaissance/scenes/end_cg_05', mode: 'interior' },
  end_cg_06: { basePath: '../assets/renaissance/scenes/end_cg_06', mode: 'interior' },
  end_cg_07: { basePath: '../assets/renaissance/scenes/end_cg_07', mode: 'interior' },
  end_cg_10: { basePath: '../assets/renaissance/scenes/end_cg_10', mode: 'interior' },
  end_cg_11: { basePath: '../assets/renaissance/scenes/end_cg_11', mode: 'interior' },
  end_cg_15: { basePath: '../assets/renaissance/scenes/end_cg_15', mode: 'interior' },
  end_cg_16: { basePath: '../assets/renaissance/scenes/end_cg_16', mode: 'interior' },
  end_cg_23: { basePath: '../assets/renaissance/scenes/end_cg_23', mode: 'interior' },
  end_cg_30: { basePath: '../assets/renaissance/scenes/end_cg_30', mode: 'interior' },
  end_cg_37: { basePath: '../assets/renaissance/scenes/end_cg_37', mode: 'interior' },
  end_cg_38: { basePath: '../assets/renaissance/scenes/end_cg_38', mode: 'interior' },
  end_cg_45: { basePath: '../assets/renaissance/scenes/end_cg_45', mode: 'interior' },
  end_cg_46: { basePath: '../assets/renaissance/scenes/end_cg_46', mode: 'interior' },

  // C4 remaining 76 named-port exclusive panoramas (every normal port 0..99 now has an exclusive city painting)
  city_abidjan: { basePath: '../assets/renaissance/towns/city_abidjan', mode: 'town' },
  city_algiers: { basePath: '../assets/renaissance/towns/city_algiers', mode: 'town' },
  city_ambon: { basePath: '../assets/renaissance/towns/city_ambon', mode: 'town' },
  city_arguim: { basePath: '../assets/renaissance/towns/city_arguim', mode: 'town' },
  city_banda: { basePath: '../assets/renaissance/towns/city_banda', mode: 'town' },
  city_bandar_abbas: { basePath: '../assets/renaissance/towns/city_bandar_abbas', mode: 'town' },
  city_bangka: { basePath: '../assets/renaissance/towns/city_bangka', mode: 'town' },
  city_bathurst: { basePath: '../assets/renaissance/towns/city_bathurst', mode: 'town' },
  city_beirut: { basePath: '../assets/renaissance/towns/city_beirut', mode: 'town' },
  city_bergen: { basePath: '../assets/renaissance/towns/city_bergen', mode: 'town' },
  city_bissau: { basePath: '../assets/renaissance/towns/city_bissau', mode: 'town' },
  city_bordeaux: { basePath: '../assets/renaissance/towns/city_bordeaux', mode: 'town' },
  city_bristol: { basePath: '../assets/renaissance/towns/city_bristol', mode: 'town' },
  city_cairo: { basePath: '../assets/renaissance/towns/city_cairo', mode: 'town' },
  city_calicut: { basePath: '../assets/renaissance/towns/city_calicut', mode: 'town' },
  city_candia: { basePath: '../assets/renaissance/towns/city_candia', mode: 'town' },
  city_caracas: { basePath: '../assets/renaissance/towns/city_caracas', mode: 'town' },
  city_cartagena: { basePath: '../assets/renaissance/towns/city_cartagena', mode: 'town' },
  city_cayenne: { basePath: '../assets/renaissance/towns/city_cayenne', mode: 'town' },
  city_ceuta: { basePath: '../assets/renaissance/towns/city_ceuta', mode: 'town' },
  city_ceylon: { basePath: '../assets/renaissance/towns/city_ceylon', mode: 'town' },
  city_changan: { basePath: '../assets/renaissance/towns/city_changan', mode: 'town' },
  city_copenhagen: { basePath: '../assets/renaissance/towns/city_copenhagen', mode: 'town' },
  city_deli: { basePath: '../assets/renaissance/towns/city_deli', mode: 'town' },
  city_diu: { basePath: '../assets/renaissance/towns/city_diu', mode: 'town' },
  city_dublin: { basePath: '../assets/renaissance/towns/city_dublin', mode: 'town' },
  city_gdansk: { basePath: '../assets/renaissance/towns/city_gdansk', mode: 'town' },
  city_guatemala: { basePath: '../assets/renaissance/towns/city_guatemala', mode: 'town' },
  city_hanoi: { basePath: '../assets/renaissance/towns/city_hanoi', mode: 'town' },
  city_jaffa: { basePath: '../assets/renaissance/towns/city_jaffa', mode: 'town' },
  city_jamaica: { basePath: '../assets/renaissance/towns/city_jamaica', mode: 'town' },
  city_kaffa: { basePath: '../assets/renaissance/towns/city_kaffa', mode: 'town' },
  city_luanda: { basePath: '../assets/renaissance/towns/city_luanda', mode: 'town' },
  city_lubeck: { basePath: '../assets/renaissance/towns/city_lubeck', mode: 'town' },
  city_madera: { basePath: '../assets/renaissance/towns/city_madera', mode: 'town' },
  city_malindi: { basePath: '../assets/renaissance/towns/city_malindi', mode: 'town' },
  city_maracaibo: { basePath: '../assets/renaissance/towns/city_maracaibo', mode: 'town' },
  city_margarita: { basePath: '../assets/renaissance/towns/city_margarita', mode: 'town' },
  city_massawa: { basePath: '../assets/renaissance/towns/city_massawa', mode: 'town' },
  city_mecca: { basePath: '../assets/renaissance/towns/city_mecca', mode: 'town' },
  city_mogadishu: { basePath: '../assets/renaissance/towns/city_mogadishu', mode: 'town' },
  city_mombasa: { basePath: '../assets/renaissance/towns/city_mombasa', mode: 'town' },
  city_mozambique: { basePath: '../assets/renaissance/towns/city_mozambique', mode: 'town' },
  city_muscat: { basePath: '../assets/renaissance/towns/city_muscat', mode: 'town' },
  city_nantes: { basePath: '../assets/renaissance/towns/city_nantes', mode: 'town' },
  city_nicosia: { basePath: '../assets/renaissance/towns/city_nicosia', mode: 'town' },
  city_oslo: { basePath: '../assets/renaissance/towns/city_oslo', mode: 'town' },
  city_palma: { basePath: '../assets/renaissance/towns/city_palma', mode: 'town' },
  city_panama: { basePath: '../assets/renaissance/towns/city_panama', mode: 'town' },
  city_pasai: { basePath: '../assets/renaissance/towns/city_pasai', mode: 'town' },
  city_pernambuco: { basePath: '../assets/renaissance/towns/city_pernambuco', mode: 'town' },
  city_pisa: { basePath: '../assets/renaissance/towns/city_pisa', mode: 'town' },
  city_portobelo: { basePath: '../assets/renaissance/towns/city_portobelo', mode: 'town' },
  city_qatar: { basePath: '../assets/renaissance/towns/city_qatar', mode: 'town' },
  city_quelimane: { basePath: '../assets/renaissance/towns/city_quelimane', mode: 'town' },
  city_ragusa: { basePath: '../assets/renaissance/towns/city_ragusa', mode: 'town' },
  city_riga: { basePath: '../assets/renaissance/towns/city_riga', mode: 'town' },
  city_rio: { basePath: '../assets/renaissance/towns/city_rio', mode: 'town' },
  city_sakai: { basePath: '../assets/renaissance/towns/city_sakai', mode: 'town' },
  city_salonica: { basePath: '../assets/renaissance/towns/city_salonica', mode: 'town' },
  city_sanjorge: { basePath: '../assets/renaissance/towns/city_sanjorge', mode: 'town' },
  city_santacruz: { basePath: '../assets/renaissance/towns/city_santacruz', mode: 'town' },
  city_santiago: { basePath: '../assets/renaissance/towns/city_santiago', mode: 'town' },
  city_siraf: { basePath: '../assets/renaissance/towns/city_siraf', mode: 'town' },
  city_sofala: { basePath: '../assets/renaissance/towns/city_sofala', mode: 'town' },
  city_stockholm: { basePath: '../assets/renaissance/towns/city_stockholm', mode: 'town' },
  city_sunda: { basePath: '../assets/renaissance/towns/city_sunda', mode: 'town' },
  city_syracuse: { basePath: '../assets/renaissance/towns/city_syracuse', mode: 'town' },
  city_tana: { basePath: '../assets/renaissance/towns/city_tana', mode: 'town' },
  city_ternate: { basePath: '../assets/renaissance/towns/city_ternate', mode: 'town' },
  city_timbuktu: { basePath: '../assets/renaissance/towns/city_timbuktu', mode: 'town' },
  city_trebizond: { basePath: '../assets/renaissance/towns/city_trebizond', mode: 'town' },
  city_tripoli: { basePath: '../assets/renaissance/towns/city_tripoli', mode: 'town' },
  city_tunis: { basePath: '../assets/renaissance/towns/city_tunis', mode: 'town' },
  city_valencia: { basePath: '../assets/renaissance/towns/city_valencia', mode: 'town' },
  city_veracruz: { basePath: '../assets/renaissance/towns/city_veracruz', mode: 'town' },
};

/** Exact 1994 portIndex -> exclusive city panorama (all 100 normal ports 0..99; supply villages 100..129 use regional village art). */
export const TOWN_CITY_OVERRIDES: Record<number, string> = {
  0: 'lisbon', 1: 'city_seville', 2: 'city_istanbul', 3: 'city_barcelona', 4: 'city_algiers',
  5: 'city_tunis', 6: 'city_valencia', 7: 'city_marseille', 8: 'city_genoa', 9: 'city_pisa',
  10: 'city_naples', 11: 'city_syracuse', 12: 'city_palma', 13: 'city_venice', 14: 'city_ragusa',
  15: 'city_candia', 16: 'city_athens', 17: 'city_salonica', 18: 'city_alexandria', 19: 'city_jaffa',
  20: 'city_beirut', 21: 'city_nicosia', 22: 'city_tripoli', 23: 'city_kaffa', 24: 'city_tana',
  25: 'city_trebizond', 26: 'city_ceuta', 27: 'city_bordeaux', 28: 'city_nantes', 29: 'city_london',
  30: 'city_bristol', 31: 'city_dublin', 32: 'city_antwerp', 33: 'city_amsterdam', 34: 'city_copenhagen',
  35: 'city_hamburg', 36: 'city_oslo', 37: 'city_stockholm', 38: 'city_lubeck', 39: 'city_gdansk',
  40: 'city_riga', 41: 'city_bergen', 42: 'city_caracas', 43: 'city_cartagena', 44: 'city_havana',
  45: 'city_margarita', 46: 'city_panama', 47: 'city_portobelo', 48: 'city_santodomingo', 49: 'city_veracruz',
  50: 'city_jamaica', 51: 'city_guatemala', 52: 'city_pernambuco', 53: 'city_rio', 54: 'city_maracaibo',
  55: 'city_santiago', 56: 'city_cayenne', 57: 'city_madera', 58: 'city_santacruz', 59: 'city_sanjorge',
  60: 'city_bissau', 61: 'city_luanda', 62: 'city_arguim', 63: 'city_bathurst', 64: 'city_timbuktu',
  65: 'city_abidjan', 66: 'city_sofala', 67: 'city_malindi', 68: 'city_mogadishu', 69: 'city_mombasa',
  70: 'city_mozambique', 71: 'city_quelimane', 72: 'city_aden', 73: 'city_bandar_abbas', 74: 'city_massawa',
  75: 'city_cairo', 76: 'city_basra', 77: 'city_mecca', 78: 'city_qatar', 79: 'city_siraf',
  80: 'city_muscat', 81: 'city_diu', 82: 'city_kochi', 83: 'city_ceylon', 84: 'city_ambon',
  85: 'city_goa', 86: 'city_malacca', 87: 'city_ternate', 88: 'city_banda', 89: 'city_deli',
  90: 'city_pasai', 91: 'city_sunda', 92: 'city_calicut', 93: 'city_bangka', 94: 'city_quanzhou',
  95: 'city_macau', 96: 'city_hanoi', 97: 'city_changan', 98: 'city_sakai', 99: 'city_nagasaki',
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

/** draw_graphic from story_read_graphic -> `${eventFile}:${blockId}` -> story_ev_* key (32 source blocks -> 27 unique CGs). */
export const EVENT_CG_MAP: Record<string, string> = {
  '0:0': 'story_ev_01',
  '1:0': 'story_ev_02',
  '1:1': 'story_ev_03',
  '1:2': 'story_ev_04',
  '1:3': 'story_ev_05',
  '1:4': 'story_ev_06',
  '2:0': 'story_ev_02',
  '2:1': 'story_ev_03',
  '2:2': 'story_ev_06',
  '2:3': 'story_ev_07',
  '2:4': 'story_ev_08',
  '2:5': 'story_ev_09',
  '3:0': 'story_ev_10',
  '3:1': 'story_ev_11',
  '3:2': 'story_ev_12',
  '3:3': 'story_ev_13',
  '3:4': 'story_ev_01',
  '4:0': 'story_ev_14',
  '4:1': 'story_ev_15',
  '4:2': 'story_ev_16',
  '4:3': 'story_ev_17',
  '4:4': 'story_ev_18',
  '5:0': 'story_ev_19',
  '5:1': 'story_ev_20',
  '5:2': 'story_ev_21',
  '5:3': 'story_ev_22',
  '5:4': 'story_ev_23',
  '5:5': 'story_ev_01',
  '6:0': 'story_ev_24',
  '6:1': 'story_ev_25',
  '6:2': 'story_ev_26',
  '6:3': 'story_ev_27',
};

/** Public GRAPH.DAT incident/exploration illustration blocks: 10 keys (53..59, 61, 63, 64; block 60 KOEI logo deliberately excluded). */
export const GRAPH_EVENT_CG_KEYS: Record<number, string> = {
  53: 'story_g_53',
  54: 'story_g_54',
  55: 'story_g_55',
  56: 'story_g_56',
  57: 'story_g_57',
  58: 'story_g_58',
  59: 'story_g_59',
  61: 'story_g_61',
  63: 'story_g_63',
  64: 'story_g_64',
};

/** Minimal helper for inline <img> illustrations from a POM scene bundle's color channel. */
export function sceneColorUrl(key: string): string | null {
  const spec = OIL_CATALOG[key];
  return spec ? `${spec.basePath}_color.webp` : null;
}

/**
 * All 25 shipTypes (0..24) now have dedicated generated oil shipcard_XX.webp transparent paintings in portraits/.
 */
export const GENERATED_SHIP_CARD_TYPES: readonly number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
  13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
];

export function shipCardImageUrl(shipType: number): string {
  const t = Math.max(0, Math.min(24, Math.floor(shipType)));
  if (GENERATED_SHIP_CARD_TYPES.includes(t)) {
    return `../assets/renaissance/portraits/shipcard_${String(t).padStart(2, '0')}.webp`;
  }
  const sk = SHIP_TYPE_SPRITE[t] ?? 'ship_carrack';
  return `../assets/renaissance/sea/${sk}.webp`;
}

/** I1 item icon URL for original DGROUP icon category byte (DG[0x8248 + itemId*20 + 15], 0..42). */
export function itemIconImageUrl(iconCat: number): string | null {
  if (!Number.isFinite(iconCat)) return null;
  const c = Math.floor(iconCat);
  if (c < 0 || c >= 43) return null;
  return `../assets/renaissance/icons/item_icon_${String(c).padStart(2, '0')}.webp`;
}

// --- Sub-screen UI icon set (110 NB3 batch: goods 46, supplies 6, figureheads 17, skill/attr 12, doors 12, keepers 16) ---

/** Official 46 trade commodity names indexed by goodsId 0..45 (DGROUP 0x728 ptr table, loop bound cmp si,0x2E at 0FEA:6912). */
export const GOODS_ICON_NAMES: readonly string[] = [
  '丁香', '桂皮', '胡椒', '肉豆蔻', '甘椒', '生薑', '煙草', '茶葉', '咖啡', '可可子',
  '砂糖', '乳製品', '魚肉', '穀類', '橄欖油', '葡萄酒', '岩鹽', '絲綢', '木棉', '羊毛',
  '黃麻', '棉織品', '絲織品', '毛織品', '天鵝絨', '麻布', '珊瑚', '琥珀', '象牙', '珍珠',
  '玳瑁甲', '黃金', '白銀', '銅礦石', '錫礦石', '鐵礦石', '美術品', '絨毯', '麝香', '香水',
  '玻璃球', '染料', '陶瓷器', '玻璃器皿', '武器', '木材',
];

/** Figurehead names indexed by fleet_record+0x1D byte 0..17 (DGROUP 0x93C ptr table; 0 is empty = no figurehead). */
export const FIGUREHEAD_NAMES: readonly string[] = [
  '', '海獸', '船長', '獨角獸', '獅子', '鷹', '偉人', '海神', '海龍', '天使',
  '女神', '財寶', '土人', '珍獸', '植物', '遺跡', '怪物', '自然',
];

/** 12 skill/attribute names in DGROUP 0x8EC pointer-table order (0..4 = 5 skills; 5..11 = 7 attributes). */
export const SKILL_ATTR_NAMES: readonly string[] = [
  '測量', '地圖製作', '砲術', '會計', '交涉',
  '統禦力', '航海術', '知識', '直覺', '勇氣', '劍術', '魅力',
];

export function goodsIconImageUrl(goodsId: number): string | null {
  if (!Number.isFinite(goodsId)) return null;
  const g = Math.floor(goodsId);
  if (g < 0 || g >= 46) return null;
  return `../assets/renaissance/icons/goods_icon_${String(g).padStart(2, '0')}.webp`;
}

export function supplyIconImageUrl(kind: 'water' | 'food' | 'material' | 'ammo' | 'gold' | 'crate'): string {
  const file = kind === 'water' ? 'supply_water'
    : kind === 'food' ? 'supply_food'
      : kind === 'material' ? 'supply_material'
        : kind === 'ammo' ? 'supply_ammo'
          : kind === 'gold' ? 'gold_coin' : 'cargo_crate';
  return `../assets/renaissance/icons/${file}.webp`;
}

export function figureheadImageUrl(figId: number): string | null {
  if (!Number.isFinite(figId)) return null;
  const f = Math.floor(figId);
  if (f < 1 || f > 17) return null;
  return `../assets/renaissance/icons/figurehead_${String(f).padStart(2, '0')}.webp`;
}

export function skillIconImageUrl(tableIndex: number): string | null {
  if (!Number.isFinite(tableIndex)) return null;
  const s = Math.floor(tableIndex);
  if (s < 0 || s > 11) return null;
  return `../assets/renaissance/icons/skill_icon_${String(s).padStart(2, '0')}.webp`;
}

export function doorIconImageUrl(doorIndex: number): string | null {
  if (!Number.isFinite(doorIndex)) return null;
  const d = Math.floor(doorIndex);
  if (d < 0 || d > 11) return null;
  return `../assets/renaissance/icons/door_icon_${String(d).padStart(2, '0')}.webp`;
}

/** Keeper square oil card for GRAPH.DAT facility-keeper blocks 6..21 (slotSi = graphicId - 6). */
export function keeperImageUrlForBlock(graphicId: number): string | null {
  if (!Number.isFinite(graphicId)) return null;
  const g = Math.floor(graphicId);
  if (g < 6 || g > 21) return null;
  return `../assets/renaissance/keepers/keeper_${String(g - 6).padStart(2, '0')}.webp`;
}

/**
 * D1 official discovery table from original COLONY.DAT (100 entries indexed by discovery index 0..99):
 * tuple = [officialZhName, discoveryArtImageS (0..84 art slot), officialZhDescription].
 * Multiple discovery indices can share an imageS illustration; all 85 unique art WebPs exist in discovery/.
 */
export const DISCOVERY_ITEMS: ReadonlyArray<readonly [string, number, string]> = [
  ['斯通亨奇列石', 57, '中央部位並排著環狀列石的古代巨石建築物，由巨大的直立石柱和其上部水平排列的石樑構成，把它看成天文臺的說法最為有力。'],
  ['羅塞塔石', 31, '記有古埃及文字的黑色玄武石石板，上面順序刻有聖刻文字、民眾文字、希臘語三種文字。'],
  ['金字塔', 26, '古代埃及胡夫法老的陵墓，以每邊長230公尺、高150公尺的威容而聞名。'],
  ['大鱷魚', 72, '全長有6公尺的大型爬行動物，性情凶暴，喜食家畜和人類，全身蟠有硬皮，子彈也打不透，嘴很大，能一口將人的身蹕咬斷。'],
  ['努比亞金字塔', 33, '古代黑人王國喀什人的金字塔，基底的每邊長約10公尺的小型尖塔，但斜面的角度較陡，故給人以鋁角的印象。'],
  ['德西塞大瀑布', 42, '地處青尼羅河水源附近的落差40公尺的大瀑布。'],
  ['努瓦人', 15, '居住在尼羅河沿岸的土著人，喜愛摔跤，摔跤者比賽時在全身塗上刺槐的灰。'],
  ['禽龍', 45, '具有與蝙蝠相同羽毛的黑褐色怪鳥，翼長2公尺以上，又大又突出的嘴中並排著鋁利的牙齒。'],
  ['維多利亞湖', 40, '被稱為尼羅河水源的湖，從贊比亞河流入的水流形成巨大的瀑布。'],
  ['迪歐哥石碑', 32, '高大的石碑，上面刻有拉丁語、葡萄牙語、阿拉伯語三種語言的碑文，迪歐哥漢發現剛果時立的。'],
  ['都根人', 15, '把天狼星當作神來崇拜的奇怪的種族，流傳著關於各個星星的奇怪的神話。'],
  ['馬察意人', 15, '生活在草原上的土著人，性格勇猛，有很高的榮譽感。'],
  ['吪荖', 6, '背部蟠蓋著堅硬的骨質鱗片的中型野獺，受其他動物襲擊時會把身子蜷成一團以自衛。'],
  ['蛇頸龍', 20, '至今還生存在提雷湖的，體長4至5公尺的恐龍，有粗大的身蹕，頸部細長，是草食動物。'],
  ['矮黑人', 15, '身高只有130公分左右的矮小民族，在熱帶雨林中打獵或採集樹果，過著原始生活。'],
  ['叢林人', 77, '身高約150公分的身材短小的種族，以打獵為主過著原始生活，性格勇敢，擅射，發聲類似鳥叫。'],
  ['迪亞士石碑', 32, '由巴脫羅繆・迪亞士在非洲最南端的好望角上建的石柱，這個碑作為我們航海者的驕傲，將會永遠存在下去。'],
  ['霍屯督人', 13, '居住在非洲南部的土著人，喜歡與人交往，身材矮胖。'],
  ['人面獺', 71, '臉與人臉極相似的猴，臉的顏色與紅臉廬的人一模一樣，並留有與成年人一樣的絡腮鬍鬚，臀部紫色，短尾。'],
  ['渡渡鳥', 1, '比鴨子大兩倍的怪鳥，巨大的頭部好像戴著兜幅，不會飛，也不會游泳，只能搖搖晃晃地走。'],
  ['變色龍', 49, '尾部發達的爬行動物，能在瞬間伸出長舌，捕食昆蟬，根據環境的變化，能把體色改變為與周圍相近的顏色。'],
  ['紙莎草紙', 23, '被古埃及人當作造紙原料的草，把莖上的纖維縱橫交疊，壓縮乾燥後使用。'],
  ['燃水', 61, '沙漠中偶而湧出的奇妙的水，黑色，貥糊狀，有臭味，遇火時劇烈燃燒。'],
  ['摩亨約達羅', 74, '印度文明的城市遺跡，城市建在丘陵上，規劃得很整齊，丘陵的最上部安置有舍利塔。'],
  ['眼鏡王蛇', 46, '帶有劇毒的蛇，威嚇時揚起它那鐮刀狀的脖子，並把上身擴成扇形。'],
  ['矮人', 15, '散居在東南亞的少數民族，現在仍然保持著太古的文化和生活，所有人都用混有貥土的染料把臉部和手描出左右對稱的花紋。'],
  ['釋加牟尼佛像', 29, '暹邏王國建有各式各樣的佛教寺廟以及佛像，這一佛像就是其中的一個。'],
  ['犀鳥', 82, '嘴上長有大瘤的鳥，威嚇時從嘴裡發出像噴發蒸氣的聲音，體長1。5公尺，易於親近人。'],
  ['吳哥窟', 28, '中世紀高棉人的建築遺跡，含意為首都之寺，具有東西820公尺、南北1040公尺的寬度，其內側有被3層迴廊圍著的殿堂。'],
  ['迦陵頻伽', 83, '傳說中的鳥，有美麗少女般的面廬，叫聲非常優美，據說聽過它鳴叫的的人連自己的名字也會忘記。'],
  ['冬蟬夏草', 24, '冬天作為蟬子活動，一到夏天就會發芽，從而變成草的奇異的生物，難道是從種子發育成生物的嗎？關於這個問題至今還留有很多疑問。'],
  ['登呂遺跡', 74, '公元前3世紀左右的農耕遺跡，村落以堅固的田埂劃分，以大規模的水田和高床式倉庫為中心生活。'],
  ['剝鬼', 18, '這一帶流傳著一個專吃壟小孩的鬼的故事，現在演變成一種祭祀活動，就是男人們裝扮成鬼去嚇唬小孩子，使他們陷入極端恐懼之中。'],
  ['乾陵', 56, '武則天的陵墓，利用周圍40公里的天然山形修築的陵墓，據說埋藏著許多財寶。'],
  ['萬里長城', 55, '公元前，由幾代的皇帝修造的巨大建築物，是為了防範北方的遊牧民族入侵而建造的，長約2400公里。'],
  ['刺镼', 67, '全身長有硬刺的鼠，遇到攻擊時蜷起身子保護自己。'],
  ['熊貓', 4, '生活在人跡未至的深山中的大熊，身上由黑色和白色的體毛組成奇異的花紋，性情溫順，喜歡與人接近，愛吃矮竹葉。'],
  ['候鴿', 2, '翅膀閃牘幽光，美麗的大鳥，上百萬只聚在一起活動，看來這種鳥永遠不會絕種。'],
  ['印第安人', 14, '居住在新大陸北部一帶的土著，擅射，主要以獵取美國野牛為生。衣服用美麗的羽毛修飾，很漂亮。'],
  ['翡翠面具', 34, '埋有打碎的翡翠石片的假面具，微睜的眼睛讓人感到不自在。'],
  ['瓜達維達湖', 41, '是穆斯卡族的聖地，有國王即位時向湖中拋黃金和綠寶石的習慣。'],
  ['仙人掌', 78, '高度約為2公尺的多肉植物，表皮長有尖鋁的針，內部為粉紅色，富有水份。'],
  ['鬣蜥', 84, '全長2公尺左右的大蜥蜴，背部有發達的槍狀突起，使人想起恐龍，全身被細小的鱗片蟠蓋，性格比它的外貌要溫順得多。'],
  ['捕蠅草', 64, '食虫植物，葉子由前端帶刺的兩枚葉片合曠而成，當有虫子觸到補蠅葉時，補蠅葉迅速閉合，直到把虫子完全消化才張開。'],
  ['尼亞加拉大瀑布', 42, '寬度1公里，落差50公尺的雄偉的瀑布。'],
  ['王蓮', 21, '蓮科植物，葉子直徑在2公尺以上，小孩能坐在其上，花大味香。'],
  ['森喤', 47, '體長4公尺以上的大蛇，經常在水邊出沒，用巨大的身體纏住前來飲水的鹿、野豬等動物，等其窒息後吞掉。'],
  ['亞馬遜河大潮', 60, '在亞馬遜河，每年發一次大水，據當地人說，海嘯般的波濤湧來時，岸邊會被洗劫一空。'],
  ['髭龜', 51, '全身長刺的怪形龜，頭部呈菱形，龜殼不規則，有很多隆起的地方。'],
  ['葦草筏', 37, '在筏子上建的小屋，只掛有四角帆的原始的船，看來當地的商人們是用這種船跟附近的部族進行交易的。'],
  ['顛茄', 79, '小球狀多肉植物，當地人祭祀時用它產生幻覺，他們相信它能與神交換信息。'],
  ['狼蛛', 53, '全身蟠蓋著硬毛的大型毒蜘蛛，捕食小動物或小型鳥類。'],
  ['亞馬遜女族人', 16, '居住在亞馬遜河深處的女人部族，都是神箭手，為了便於拉弓，她們不惜割去一側的乳房。每年一次從別的部落掠來男人，待懶孕後再把男人殺掉。'],
  ['金蛙', 68, '全身鮮艷金黃的小蛙，手腳細長，身體瘦小而奢華，皮膚有毒，當地人奉它為附近黃金鄉的保護神。'],
  ['巨嘴鳥', 81, '體長約50公分的鳥，嘴大而美麗，叫聲響亮，1公里外都能聽見。主食是果子，嘴裡發出的聲音比任何樂器都嘹揃。'],
  ['怪獺泥像', 38, '怪獺的泥像，頭部巨大，滿嘴大牙。'],
  ['大樹懵', 19, '身長6公尺的巨獺，慢步爬行，以樹枝和樹葉為食，全身長有厚毛，動作極為緩慢，手腳的利爪很危險。'],
  ['食蟻獺', 70, '身長2公尺多的動物，但其中一半是長有密毛的尾巴，臉細長，伸出長舌舔食蟻塚裡的螞蟻，沒有牙，前爪有力，很危險。'],
  ['萊昂企鵝', 9, '大小與鵝差不多的鳥，不會飛，20多年前葡萄牙的航海家萊昂・法雷爾發現的。擅長游泳，喜群居。'],
  ['吸血蝙蝠', 52, '翼長約30公分的大型蝙蝠，用鋁利的牙齒撕咬獵物的皮膚，然後慢慢地舔食流下的血。'],
  ['的的喀喀湖', 41, '據說湖裡住著阿斯特克人信奉的神。'],
  ['瓦田索神壇遺跡', 27, '建立在中央安第斯的金字塔型神殿，正面有臺階，使人們能登上最頂部的神殿，高度超過100公尺。'],
  ['梯拉可拓神像', 30, '用象牙出色地雕出的當地人信奉的梯拉可拓神的像，看來這一地區有著高度的文化。'],
  ['巨型石球', 63, '直徑2公尺左右的用石頭造成的完整的球體，不知道這東西到底有什麼用。'],
  ['馬爾尼克壁畫', 39, '描繪戰士和獵神的壁畫。'],
  ['波波儒手抄本', 62, '記載瑪雅人自古流傳下來的傳說的手抄本。'],
  ['水晶人頭', 35, '為了使被上供給邪神的活物鎳靜而製作的精巧的水晶製頭骨。'],
  ['石頭像', 29, '從特諾奇第特蘭出土的石製頭像。'],
  ['太陽石', 36, '表現太陽和四個時代的圓盤狀石牌，表現著阿斯特克人的宇宙觀。'],
  ['毒蜥', 50, '體長約80公分的短粗蜥蜴，在黑底上有黃色的花紋，具有細小鱗片的下顎，有毒腺，用它來捕獲獵物。'],
  ['北美野牛', 3, '大型的野性牛，當地人不僅把它當作肉食，並把它的皮廣泛用於很多方面，在平原大群棲息，這個物種不會有滅絕的可能吧。'],
  ['土撥鼠', 66, '30公分左右高的大型松鼠，在草原上挖掘很深的迷宮式的隧洞，住在其中，平常後腿直立時的樣子很可愛。'],
  ['波拉布德佛殿', 75, '石造的大型佛教建築，底部呈正方，邊長120公尺，是8層的佛壇，頂部是塔型，整個建築上布滿浮雕。'],
  ['網紋蟆蛇', 47, '棲息在森林地帶的大蛇，顎部的力量很大，用巨大的身體咬住獵物，待其窒息後整個吞下去。'],
  ['科摩多島巨蜥', 5, '棲息在絕海孤島上的大型爬行動物，外表很可怕，動作緩慢滯重，尾巴很發達，不能小看它的一擊。'],
  ['阿波吉尼人', 15, '居住在密林深處的土著人，性情兇猛，是典型的食人族，常把部落間衝突時殺死的敵人吃掉。'],
  ['摺鰓蜥', 69, '全長約70公分的蜥蜴，脖子周圍有圍巾狀的膜，遇到敵人時直立起來把膜張開，威嚇敵人後，只用兩只後腿迅速逃跑。'],
  ['變色岩', 43, '傳說這個大陸的中央有一塊紅色的巨石。'],
  ['塔斯馬尼魔鬼', 54, '體長約80公分的動物，棲息在荒野上，喜食動物死屍，晚上出來活動，白天呆在石洞或朽木中。'],
  ['考拉', 7, '棲息在眛樹林中，基本上在樹上生活，只愛吃眛樹葉，但幼仔吃的是母親的排泄物。'],
  ['無翼鳥', 10, '嘴細長，不長羽毛的鳥，身體短粗，嘴的四周長著剛毛，叫聲如尖鋁的笛聲，主要在夜間活動。'],
  ['極樂鳥', 80, '頭部金黃色，頸部羽毛深綠色，尾部羽毛很美麗的鳥，但它沒有腳，不能停在樹枝上，所以一生下來就朝著太陽，持續永遠地飛行。'],
  ['火山岩大佛', 30, '依山形雕刻出的大佛像。'],
  ['豬籠草', 22, '食蟬植物，用有蓋的壺狀葉子捕捉蟬子為食，外觀呈蔓生植物狀。'],
  ['樹蛇', 48, '體長約1公尺的細身長蛇，主要在樹上活動，有時為了移到別的樹枝上可以滑翔過去。'],
  ['伊洛哥特人', 58, '菲律賓的砍頭族，有祭事時，離開部落開始砍頭之行，把最初遇到的人砍下頭來，當作球拋著玩。'],
  ['恐鳥', 0, '身長有12英尺以上的大怪鳥，翅膀已退化，不能飛行，但腳異常發達，能快速行走。'],
  ['格陵蘭海鳥', 9, '在格陵蘭島周圍棲息的鳥，不會飛，體長約60公分，有肥大的蹕體和退化的翅膀，肉鮮美，是當地漁民的佳餚。'],
  ['極光', 73, '散布兩極天空的黃褐色彩色光，帶狀的光幕不斷變幻著形狀，其壯觀美麗讓人覺得此物不是凡間之物。另外，此時指南針會失去作用。'],
  ['海牛', 8, '體長10公尺的大型海生哺乳動物，上身像海獅，下身像魚，當地人說它的肉甘美，但沒人忍心捕殺它。'],
  ['愛斯基摩人', 76, '居住在地球最北端的民族，生活在冰屋裡，以生肉為主食，性格大方，用狗拉雪橇代步，平時戴著他們特製的木質眼鏡以防強烈的太陽反射光。'],
  ['猛瑪象', 44, '傳說這一帶有一種全身長著褐色長毛，牙齒極長而且彎曲的巨象。'],
  ['劍齒虎', 17, '體長2公尺的大型食肉動物，上顎有佩刀狀的巨大牙齒突出，極其兇猛。'],
  ['拉德羅納人', 15, '居住太平洋小島上的土著人，性格友善，但喜歡偷東西。'],
  ['虎斑寶貝', 59, '在深海偶而才能採到的一種美麗的貝，當地的族長用它當裝飾品，掛在脖子上。'],
  ['鼻行獺', 11, '傳說用發達的鼻子倒立著行走，模樣像老鼠，很可能是當地人喝醉酒後的幻覺。'],
  ['加拉帕戈斯象龜', 65, '龜殼長1。5公尺的巨龜，皮膚像象皮，動作極為緩慢，是陸生動物。'],
  ['巨石雕', 25, '5[81c3]10公尺高的巨石像，石像身蹕短粗，耳朵奇大。這個島正大量興建著這種石像，可能是為了某種宗教目的吧。'],
  ['大航海時代', 62, 'JNDH公司在1990年11月出售的遊戲軟體，是福澤榮二的處女作。'],
  ['大航海時代Ⅱ', 62, 'JNDH公司在1993年2月10日出售的遊戲軟體，即本遊戲軟體，於1994年9月改成中文版，由第三波文化事業代理發行。'],
];

export function discoveryImageUrl(discIndex: number): string | null {
  if (!Number.isInteger(discIndex) || discIndex < 0 || discIndex >= DISCOVERY_ITEMS.length) return null;
  const imageS = DISCOVERY_ITEMS[discIndex][1];
  return `../assets/renaissance/discovery/discovery_${String(imageS).padStart(2, '0')}.webp`;
}

export function discoveryInfo(discIndex: number): { name: string; desc: string; imageUrl: string } | null {
  if (!Number.isInteger(discIndex) || discIndex < 0 || discIndex >= DISCOVERY_ITEMS.length) return null;
  const row = DISCOVERY_ITEMS[discIndex];
  const url = discoveryImageUrl(discIndex)!;
  return { name: row[0], desc: row[2], imageUrl: url };
}

/** E1 ending theater slideshow sequence (all 18 ENDGRP oil bundles, curated narrative arc for display). */
export const END_THEATER_SLIDES: readonly string[] = [
  'end_cg_00', 'end_cg_01', 'end_cg_02', 'end_cg_03', 'end_cg_04', 'end_cg_05',
  'end_cg_06', 'end_cg_07', 'end_cg_10', 'end_cg_11', 'end_cg_15', 'end_cg_16',
  'end_cg_23', 'end_cg_30', 'end_cg_37', 'end_cg_38', 'end_cg_45', 'end_cg_46',
];
