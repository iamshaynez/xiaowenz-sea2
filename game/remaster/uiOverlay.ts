/**
 * 1280x720 crisp UI overlay for the remaster presentation layer.
 * Renders from ModelSnapshot only (zero game rules, zero guest writes).
 *
 * Click reliability: button-bearing sections are cached as persistent DOM nodes and
 * updated in place (only classes, textContent, disabled flags are mutated on cursor
 * movement). We never wipe innerHTML on timer/blink ticks.
 */
import { Key } from '../kernel/boot';
import { resolvePortraitAsset } from './assets';
import type { ActiveRoute } from './autoWalk';
import type { InputGate } from './inputGate';
import type { SeaCruiseState } from './seaPilot';
import type { QuickSupplySnapshot } from './quickSupply';
import type { WindSample } from './seaRenaissanceRenderer';
import {
  CULTURE_NAMES,
  NATIONALITIES,
  SKILL_LABELS,
  STAT_LABELS,
  compactMenuLabel,
  cultureAccentColor,
  facilityLabel,
  type ModelSnapshot,
  type PortraitState,
  type TownDoor,
} from './model';

export type DrawerTab = 'fleet' | 'party' | 'port';

export interface OverlayCallbacks {
  onQuickNavDoor: (door: TownDoor) => void;
  onStartHeroDirect?: (heroIndex: number) => void;
  onQuickSupplyRun?: (pct: number, scope: 'all' | 'flagship') => void;
  onQuickSupplyCancel?: () => void;
  onSupplyEsc?: () => void;
  onCancelAutoWalk: () => void;
  onUseDosNameGrid?: (allow: boolean) => void;
  onToggleTouchPad?: () => void;
  onTogglePowerMode?: () => void;
  sampleWind?: (wx: number, wy: number) => WindSample;
  onStartSeaCruise?: (portId: number) => void;
  onPauseSeaCruise?: (pause: boolean) => void;
  onCancelSeaCruise?: () => void;
  getDiscoveredPortsForSea?: () => Array<{ id: number; name: string; x: number; y: number; cultureRegion: number; distance: number }>;
}

const DOOR_ORDER = [3, 0, 1, 2, 4, 8, 6, 9, 10, 5, 7, 11];

// Visual landmark hotspot coordinates (%) on the town oil panorama template
const DEFAULT_TOWN_HOTSPOTS: Record<number, { leftPct: number; topPct: number; label?: string }> = {
  3:  { leftPct: 24, topPct: 72, label: '港灣碼頭' },
  0:  { leftPct: 57, topPct: 62, label: '市集交易所' },
  1:  { leftPct: 69, topPct: 44, label: '海員酒館' },
  6:  { leftPct: 41, topPct: 46, label: '航海事務所' },
  8:  { leftPct: 80, topPct: 49, label: '銀行' },
  10: { leftPct: 22, topPct: 25, label: '教會' },
  4:  { leftPct: 58, topPct: 35, label: '旅店' },
  2:  { leftPct: 11, topPct: 57, label: '造船廠' },
  5:  { leftPct: 69, topPct: 20, label: '皇宮' },
  9:  { leftPct: 84, topPct: 68, label: '商店' },
  7:  { leftPct: 48, topPct: 28, label: '民宅' },
  11: { leftPct: 36, topPct: 30, label: '占卜師' },
};

type HotspotPoint = { leftPct: number; topPct: number; label?: string };

/** Measured landmark hotspots per generated backdrop key (doorId -> position in % of painting). */
/** Measured landmark hotspots per generated backdrop key (doorId -> position in % of painting). */
/** Measured landmark hotspots per generated backdrop key (doorId -> position in % of painting). */
const TOWN_HOTSPOTS_BY_BACKDROP: Record<string, Record<number, HotspotPoint>> = {
  city_aden: {
    0: { leftPct: 56, topPct: 54, label: '市集' }, 1: { leftPct: 28, topPct: 46, label: '酒館' }, 2: { leftPct: 23, topPct: 60, label: '造船廠' },
    3: { leftPct: 23, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 30, label: '旅店' }, 5: { leftPct: 80, topPct: 13, label: '皇宮' },
    6: { leftPct: 44, topPct: 43, label: '事務所' }, 7: { leftPct: 37, topPct: 32, label: '民宅' }, 8: { leftPct: 78, topPct: 50, label: '銀行' },
    9: { leftPct: 90, topPct: 63, label: '商店' }, 10: { leftPct: 18, topPct: 26, label: '教會' }, 11: { leftPct: 28, topPct: 24, label: '占卜師' },
  },
  city_amsterdam: {
    0: { leftPct: 56, topPct: 62, label: '市集' }, 1: { leftPct: 30, topPct: 36, label: '酒館' }, 2: { leftPct: 15, topPct: 50, label: '造船廠' },
    3: { leftPct: 28, topPct: 63, label: '港灣碼頭' }, 4: { leftPct: 60, topPct: 30, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' },
    6: { leftPct: 52, topPct: 45, label: '事務所' }, 7: { leftPct: 52, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 43, label: '銀行' },
    9: { leftPct: 86, topPct: 76, label: '商店' }, 10: { leftPct: 38, topPct: 16, label: '教會' }, 11: { leftPct: 25, topPct: 18, label: '占卜師' },
  },
  city_antwerp: {
    0: { leftPct: 55, topPct: 47, label: '市集' }, 1: { leftPct: 22, topPct: 36, label: '酒館' }, 2: { leftPct: 23, topPct: 60, label: '造船廠' },
    3: { leftPct: 28, topPct: 76, label: '港灣碼頭' }, 4: { leftPct: 42, topPct: 44, label: '旅店' }, 5: { leftPct: 44, topPct: 16, label: '皇宮' },
    6: { leftPct: 80, topPct: 20, label: '事務所' }, 7: { leftPct: 64, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 38, label: '銀行' },
    9: { leftPct: 80, topPct: 56, label: '商店' }, 10: { leftPct: 14, topPct: 16, label: '教會' }, 11: { leftPct: 70, topPct: 64, label: '占卜師' },
  },
  city_athens: {
    0: { leftPct: 60, topPct: 63, label: '市集' }, 1: { leftPct: 75, topPct: 44, label: '酒館' }, 2: { leftPct: 14, topPct: 55, label: '造船廠' },
    3: { leftPct: 28, topPct: 72, label: '港灣碼頭' }, 4: { leftPct: 30, topPct: 38, label: '旅店' }, 5: { leftPct: 80, topPct: 13, label: '皇宮' },
    6: { leftPct: 52, topPct: 45, label: '事務所' }, 7: { leftPct: 48, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 55, label: '銀行' },
    9: { leftPct: 90, topPct: 82, label: '商店' }, 10: { leftPct: 14, topPct: 23, label: '教會' }, 11: { leftPct: 33, topPct: 19, label: '占卜師' },
  },
  city_barcelona: {
    0: { leftPct: 65, topPct: 65, label: '市集' }, 1: { leftPct: 53, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' },
    3: { leftPct: 30, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 32, topPct: 35, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' },
    6: { leftPct: 40, topPct: 47, label: '事務所' }, 7: { leftPct: 64, topPct: 25, label: '民宅' }, 8: { leftPct: 80, topPct: 52, label: '銀行' },
    9: { leftPct: 91, topPct: 83, label: '商店' }, 10: { leftPct: 12, topPct: 18, label: '教會' }, 11: { leftPct: 39, topPct: 25, label: '占卜師' },
  },
  city_basra: {
    0: { leftPct: 68, topPct: 56, label: '市集' }, 1: { leftPct: 24, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 58, label: '造船廠' },
    3: { leftPct: 30, topPct: 76, label: '港灣碼頭' }, 4: { leftPct: 63, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 18, label: '皇宮' },
    6: { leftPct: 44, topPct: 47, label: '事務所' }, 7: { leftPct: 44, topPct: 30, label: '民宅' }, 8: { leftPct: 80, topPct: 50, label: '銀行' },
    9: { leftPct: 88, topPct: 80, label: '商店' }, 10: { leftPct: 12, topPct: 14, label: '教會' }, 11: { leftPct: 30, topPct: 20, label: '占卜師' },
  },
  city_genoa: {
    0: { leftPct: 48, topPct: 58, label: '市集' }, 1: { leftPct: 72, topPct: 45, label: '酒館' }, 2: { leftPct: 26, topPct: 62, label: '造船廠' },
    3: { leftPct: 23, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 68, topPct: 33, label: '旅店' }, 5: { leftPct: 80, topPct: 14, label: '皇宮' },
    6: { leftPct: 22, topPct: 48, label: '事務所' }, 7: { leftPct: 56, topPct: 25, label: '民宅' }, 8: { leftPct: 80, topPct: 44, label: '銀行' },
    9: { leftPct: 85, topPct: 76, label: '商店' }, 10: { leftPct: 10, topPct: 26, label: '教會' }, 11: { leftPct: 40, topPct: 22, label: '占卜師' },
  },
  city_goa: {
    0: { leftPct: 60, topPct: 58, label: '市集' }, 1: { leftPct: 24, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' },
    3: { leftPct: 48, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 66, topPct: 36, label: '旅店' }, 5: { leftPct: 78, topPct: 14, label: '皇宮' },
    6: { leftPct: 42, topPct: 47, label: '事務所' }, 7: { leftPct: 50, topPct: 28, label: '民宅' }, 8: { leftPct: 80, topPct: 42, label: '銀行' },
    9: { leftPct: 86, topPct: 76, label: '商店' }, 10: { leftPct: 20, topPct: 25, label: '教會' }, 11: { leftPct: 38, topPct: 20, label: '占卜師' },
  },
  city_hamburg: {
    0: { leftPct: 55, topPct: 52, label: '市集' }, 1: { leftPct: 20, topPct: 40, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' },
    3: { leftPct: 38, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 44, topPct: 42, label: '旅店' }, 5: { leftPct: 80, topPct: 14, label: '皇宮' },
    6: { leftPct: 48, topPct: 24, label: '事務所' }, 7: { leftPct: 65, topPct: 25, label: '民宅' }, 8: { leftPct: 80, topPct: 44, label: '銀行' },
    9: { leftPct: 92, topPct: 78, label: '商店' }, 10: { leftPct: 25, topPct: 16, label: '教會' }, 11: { leftPct: 40, topPct: 22, label: '占卜師' },
  },
  city_havana: {
    0: { leftPct: 70, topPct: 64, label: '市集' }, 1: { leftPct: 56, topPct: 50, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' },
    3: { leftPct: 30, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 50, topPct: 38, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' },
    6: { leftPct: 18, topPct: 44, label: '事務所' }, 7: { leftPct: 36, topPct: 28, label: '民宅' }, 8: { leftPct: 80, topPct: 48, label: '銀行' },
    9: { leftPct: 90, topPct: 78, label: '商店' }, 10: { leftPct: 20, topPct: 24, label: '教會' }, 11: { leftPct: 72, topPct: 14, label: '占卜師' },
  },
  city_macau: {
    0: { leftPct: 56, topPct: 66, label: '市集' }, 1: { leftPct: 30, topPct: 48, label: '酒館' }, 2: { leftPct: 12, topPct: 54, label: '造船廠' },
    3: { leftPct: 30, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 65, topPct: 48, label: '旅店' }, 5: { leftPct: 80, topPct: 20, label: '皇宮' },
    6: { leftPct: 68, topPct: 24, label: '事務所' }, 7: { leftPct: 62, topPct: 20, label: '民宅' }, 8: { leftPct: 80, topPct: 50, label: '銀行' },
    9: { leftPct: 88, topPct: 78, label: '商店' }, 10: { leftPct: 16, topPct: 24, label: '教會' }, 11: { leftPct: 43, topPct: 25, label: '占卜師' },
  },
  city_malacca: {
    0: { leftPct: 46, topPct: 45, label: '市集' }, 1: { leftPct: 26, topPct: 40, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' },
    3: { leftPct: 32, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 70, topPct: 36, label: '旅店' }, 5: { leftPct: 80, topPct: 14, label: '皇宮' },
    6: { leftPct: 78, topPct: 62, label: '事務所' }, 7: { leftPct: 56, topPct: 28, label: '民宅' }, 8: { leftPct: 80, topPct: 50, label: '銀行' },
    9: { leftPct: 90, topPct: 82, label: '商店' }, 10: { leftPct: 24, topPct: 18, label: '教會' }, 11: { leftPct: 14, topPct: 20, label: '占卜師' },
  },
  city_marseille: {
    0: { leftPct: 60, topPct: 56, label: '市集' }, 1: { leftPct: 24, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 64, label: '造船廠' },
    3: { leftPct: 23, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 40, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 12, label: '皇宮' },
    6: { leftPct: 42, topPct: 47, label: '事務所' }, 7: { leftPct: 62, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 46, label: '銀行' },
    9: { leftPct: 90, topPct: 78, label: '商店' }, 10: { leftPct: 16, topPct: 24, label: '教會' }, 11: { leftPct: 28, topPct: 28, label: '占卜師' },
  },
  city_naples: {
    0: { leftPct: 64, topPct: 62, label: '市集' }, 1: { leftPct: 50, topPct: 52, label: '酒館' }, 2: { leftPct: 23, topPct: 66, label: '造船廠' },
    3: { leftPct: 32, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 32, topPct: 38, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' },
    6: { leftPct: 24, topPct: 48, label: '事務所' }, 7: { leftPct: 62, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 50, label: '銀行' },
    9: { leftPct: 88, topPct: 82, label: '商店' }, 10: { leftPct: 16, topPct: 24, label: '教會' }, 11: { leftPct: 40, topPct: 20, label: '占卜師' },
  },
  city_quanzhou: {
    0: { leftPct: 60, topPct: 60, label: '市集' }, 1: { leftPct: 76, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' },
    3: { leftPct: 32, topPct: 76, label: '港灣碼頭' }, 4: { leftPct: 38, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 14, label: '皇宮' },
    6: { leftPct: 52, topPct: 42, label: '事務所' }, 7: { leftPct: 56, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 58, label: '銀行' },
    9: { leftPct: 92, topPct: 82, label: '商店' }, 10: { leftPct: 24, topPct: 18, label: '教會' }, 11: { leftPct: 33, topPct: 24, label: '占卜師' },
  },
  city_santodomingo: {
    0: { leftPct: 58, topPct: 58, label: '市集' }, 1: { leftPct: 20, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' },
    3: { leftPct: 23, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 54, topPct: 34, label: '旅店' }, 5: { leftPct: 78, topPct: 20, label: '皇宮' },
    6: { leftPct: 42, topPct: 46, label: '事務所' }, 7: { leftPct: 34, topPct: 30, label: '民宅' }, 8: { leftPct: 80, topPct: 62, label: '銀行' },
    9: { leftPct: 68, topPct: 84, label: '商店' }, 10: { leftPct: 14, topPct: 24, label: '教會' }, 11: { leftPct: 32, topPct: 18, label: '占卜師' },
  },
  city_seville: {
    0: { leftPct: 62, topPct: 64, label: '市集' }, 1: { leftPct: 18, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' },
    3: { leftPct: 28, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 70, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 22, label: '皇宮' },
    6: { leftPct: 40, topPct: 42, label: '事務所' }, 7: { leftPct: 56, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 52, label: '銀行' },
    9: { leftPct: 90, topPct: 84, label: '商店' }, 10: { leftPct: 14, topPct: 26, label: '教會' }, 11: { leftPct: 27, topPct: 19, label: '占卜師' },
  },
  region_0_med_a: {
    0: { leftPct: 72, topPct: 60, label: '市集' }, 1: { leftPct: 36, topPct: 32, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' },
    3: { leftPct: 26, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 78, topPct: 32, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' },
    6: { leftPct: 58, topPct: 42, label: '事務所' }, 7: { leftPct: 62, topPct: 22, label: '民宅' }, 8: { leftPct: 80, topPct: 56, label: '銀行' },
    9: { leftPct: 86, topPct: 84, label: '商店' }, 10: { leftPct: 20, topPct: 16, label: '教會' }, 11: { leftPct: 6, topPct: 20, label: '占卜師' },
  },
  region_0_north: {
    0: { leftPct: 68, topPct: 68, label: '市集' }, 1: { leftPct: 20, topPct: 56, label: '酒館' }, 2: { leftPct: 23, topPct: 72, label: '造船廠' },
    3: { leftPct: 26, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 32, topPct: 46, label: '旅店' }, 5: { leftPct: 80, topPct: 20, label: '皇宮' },
    6: { leftPct: 52, topPct: 52, label: '事務所' }, 7: { leftPct: 54, topPct: 34, label: '民宅' }, 8: { leftPct: 80, topPct: 46, label: '銀行' },
    9: { leftPct: 92, topPct: 86, label: '商店' }, 10: { leftPct: 22, topPct: 20, label: '教會' }, 11: { leftPct: 44, topPct: 22, label: '占卜師' },
  },
  region_1_mideast_a: {
    0: { leftPct: 62, topPct: 62, label: '市集' }, 1: { leftPct: 42, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 64, label: '造船廠' },
    3: { leftPct: 30, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 72, topPct: 36, label: '旅店' }, 5: { leftPct: 80, topPct: 22, label: '皇宮' },
    6: { leftPct: 24, topPct: 52, label: '事務所' }, 7: { leftPct: 56, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 52, label: '銀行' },
    9: { leftPct: 88, topPct: 84, label: '商店' }, 10: { leftPct: 18, topPct: 28, label: '教會' }, 11: { leftPct: 36, topPct: 22, label: '占卜師' },
  },
  region_1_mideast_b: {
    0: { leftPct: 66, topPct: 56, label: '市集' }, 1: { leftPct: 34, topPct: 40, label: '酒館' }, 2: { leftPct: 23, topPct: 64, label: '造船廠' },
    3: { leftPct: 30, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 66, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' },
    6: { leftPct: 46, topPct: 48, label: '事務所' }, 7: { leftPct: 50, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 46, label: '銀行' },
    9: { leftPct: 88, topPct: 72, label: '商店' }, 10: { leftPct: 18, topPct: 22, label: '教會' }, 11: { leftPct: 6, topPct: 24, label: '占卜師' },
  },
  region_2_africa_a: {
    0: { leftPct: 80, topPct: 56, label: '市集' }, 1: { leftPct: 36, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' },
    3: { leftPct: 30, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 70, topPct: 36, label: '旅店' }, 5: { leftPct: 62, topPct: 24, label: '皇宮' },
    6: { leftPct: 64, topPct: 56, label: '事務所' }, 7: { leftPct: 50, topPct: 38, label: '民宅' }, 8: { leftPct: 92, topPct: 72, label: '銀行' },
    9: { leftPct: 90, topPct: 88, label: '商店' }, 10: { leftPct: 34, topPct: 24, label: '教會' }, 11: { leftPct: 20, topPct: 33, label: '占卜師' },
  },
  region_2_africa_b: {
    0: { leftPct: 70, topPct: 60, label: '市集' }, 1: { leftPct: 14, topPct: 50, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' },
    3: { leftPct: 32, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 30, topPct: 44, label: '旅店' }, 5: { leftPct: 80, topPct: 18, label: '皇宮' },
    6: { leftPct: 48, topPct: 50, label: '事務所' }, 7: { leftPct: 62, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 54, label: '銀行' },
    9: { leftPct: 86, topPct: 86, label: '商店' }, 10: { leftPct: 24, topPct: 24, label: '教會' }, 11: { leftPct: 38, topPct: 26, label: '占卜師' },
  },
  region_3_india_a: {
    0: { leftPct: 46, topPct: 62, label: '市集' }, 1: { leftPct: 28, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' },
    3: { leftPct: 34, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 36, label: '旅店' }, 5: { leftPct: 80, topPct: 22, label: '皇宮' },
    6: { leftPct: 66, topPct: 48, label: '事務所' }, 7: { leftPct: 64, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 56, label: '銀行' },
    9: { leftPct: 88, topPct: 78, label: '商店' }, 10: { leftPct: 18, topPct: 22, label: '教會' }, 11: { leftPct: 36, topPct: 20, label: '占卜師' },
  },
  region_3_india_b: {
    0: { leftPct: 78, topPct: 54, label: '市集' }, 1: { leftPct: 18, topPct: 52, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' },
    3: { leftPct: 32, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 80, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 18, label: '皇宮' },
    6: { leftPct: 42, topPct: 52, label: '事務所' }, 7: { leftPct: 46, topPct: 28, label: '民宅' }, 8: { leftPct: 80, topPct: 44, label: '銀行' },
    9: { leftPct: 84, topPct: 86, label: '商店' }, 10: { leftPct: 22, topPct: 24, label: '教會' }, 11: { leftPct: 62, topPct: 24, label: '占卜師' },
  },
  region_4_seasia_a: {
    0: { leftPct: 62, topPct: 60, label: '市集' }, 1: { leftPct: 72, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 64, label: '造船廠' },
    3: { leftPct: 30, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 48, label: '旅店' }, 5: { leftPct: 78, topPct: 24, label: '皇宮' },
    6: { leftPct: 26, topPct: 48, label: '事務所' }, 7: { leftPct: 60, topPct: 34, label: '民宅' }, 8: { leftPct: 80, topPct: 56, label: '銀行' },
    9: { leftPct: 86, topPct: 80, label: '商店' }, 10: { leftPct: 24, topPct: 22, label: '教會' }, 11: { leftPct: 42, topPct: 24, label: '占卜師' },
  },
  region_5_eastasia_a: {
    0: { leftPct: 68, topPct: 62, label: '市集' }, 1: { leftPct: 32, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' },
    3: { leftPct: 30, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 44, label: '旅店' }, 5: { leftPct: 80, topPct: 18, label: '皇宮' },
    6: { leftPct: 20, topPct: 56, label: '事務所' }, 7: { leftPct: 64, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 58, label: '銀行' },
    9: { leftPct: 92, topPct: 80, label: '商店' }, 10: { leftPct: 18, topPct: 22, label: '教會' }, 11: { leftPct: 38, topPct: 16, label: '占卜師' },
  },
  region_6_newworld_a: {
    0: { leftPct: 62, topPct: 58, label: '市集' }, 1: { leftPct: 18, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 66, label: '造船廠' },
    3: { leftPct: 30, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 60, topPct: 32, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' },
    6: { leftPct: 42, topPct: 50, label: '事務所' }, 7: { leftPct: 42, topPct: 28, label: '民宅' }, 8: { leftPct: 80, topPct: 50, label: '銀行' },
    9: { leftPct: 82, topPct: 86, label: '商店' }, 10: { leftPct: 18, topPct: 14, label: '教會' }, 11: { leftPct: 38, topPct: 22, label: '占卜師' },
  },
  region_6_newworld_b: {
    0: { leftPct: 68, topPct: 60, label: '市集' }, 1: { leftPct: 16, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 66, label: '造船廠' },
    3: { leftPct: 30, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 40, topPct: 36, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' },
    6: { leftPct: 44, topPct: 52, label: '事務所' }, 7: { leftPct: 56, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 52, label: '銀行' },
    9: { leftPct: 86, topPct: 84, label: '商店' }, 10: { leftPct: 28, topPct: 22, label: '教會' }, 11: { leftPct: 18, topPct: 24, label: '占卜師' },
  },
  supply_village_arid: {
    0: { leftPct: 38, topPct: 68, label: '補給場' }, 1: { leftPct: 23, topPct: 66, label: '酒館' }, 2: { leftPct: 23, topPct: 78, label: '造船廠' },
    3: { leftPct: 28, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 50, label: '旅店' }, 5: { leftPct: 56, topPct: 42, label: '瞭望台' },
    6: { leftPct: 72, topPct: 56, label: '營地帳屋' }, 7: { leftPct: 62, topPct: 72, label: '民宅' }, 8: { leftPct: 44, topPct: 44, label: '儲物棚' },
    9: { leftPct: 62, topPct: 62, label: '商店' }, 10: { leftPct: 62, topPct: 46, label: '小祠' }, 11: { leftPct: 28, topPct: 44, label: '占卜師' },
  },
  supply_village_east: {
    0: { leftPct: 32, topPct: 68, label: '補給場' }, 1: { leftPct: 42, topPct: 50, label: '酒館' }, 2: { leftPct: 23, topPct: 72, label: '造船廠' },
    3: { leftPct: 24, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 28, topPct: 50, label: '旅店' }, 5: { leftPct: 52, topPct: 34, label: '瞭望台' },
    6: { leftPct: 64, topPct: 42, label: '營地帳屋' }, 7: { leftPct: 80, topPct: 50, label: '民宅' }, 8: { leftPct: 72, topPct: 66, label: '儲物棚' },
    9: { leftPct: 86, topPct: 78, label: '商店' }, 10: { leftPct: 80, topPct: 56, label: '小祠' }, 11: { leftPct: 12, topPct: 50, label: '占卜師' },
  },
  supply_village_newworld: {
    0: { leftPct: 42, topPct: 64, label: '補給場' }, 1: { leftPct: 48, topPct: 46, label: '酒館' }, 2: { leftPct: 24, topPct: 66, label: '造船廠' },
    3: { leftPct: 36, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 58, topPct: 56, label: '旅店' }, 5: { leftPct: 76, topPct: 24, label: '瞭望台' },
    6: { leftPct: 68, topPct: 46, label: '營地帳屋' }, 7: { leftPct: 62, topPct: 80, label: '民宅' }, 8: { leftPct: 72, topPct: 64, label: '儲物棚' },
    9: { leftPct: 50, topPct: 68, label: '商店' }, 10: { leftPct: 46, topPct: 38, label: '小祠' }, 11: { leftPct: 80, topPct: 48, label: '占卜師' },
  },
  supply_village_west: {
    0: { leftPct: 52, topPct: 66, label: '補給場' }, 1: { leftPct: 32, topPct: 48, label: '酒館' }, 2: { leftPct: 24, topPct: 70, label: '造船廠' },
    3: { leftPct: 40, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 56, label: '旅店' }, 5: { leftPct: 80, topPct: 14, label: '瞭望台' },
    6: { leftPct: 42, topPct: 52, label: '營地帳屋' }, 7: { leftPct: 66, topPct: 58, label: '民宅' }, 8: { leftPct: 44, topPct: 44, label: '儲物棚' },
    9: { leftPct: 62, topPct: 68, label: '商店' }, 10: { leftPct: 70, topPct: 42, label: '小祠' }, 11: { leftPct: 22, topPct: 38, label: '占卜師' },
  },
};
function hotspotsForBackdrop(backdropKey: string): Record<number, HotspotPoint> {
  return TOWN_HOTSPOTS_BY_BACKDROP[backdropKey] ?? DEFAULT_TOWN_HOTSPOTS;
}

function portraitUrl(id: number, dialogueText?: string, isActiveSpeaker = false): { src: string; isDos: boolean; isOil: boolean } {
  return resolvePortraitAsset(id, 'hd', dialogueText, isActiveSpeaker);
}

function formatMoney(n: number): string {
  return n.toLocaleString('en-US');
}

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Solve 3x3 linear system A*x = b (Gaussian elimination with partial pivoting). */
function solve3(A: number[][], b: number[]): [number, number, number] | null {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-9) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let k = col; k < 4; k++) M[r][k] -= f * M[col][k];
    }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

/** Least-squares affine projection from 96x96 town grid coords to panorama (left%, top%). */
function fitTownProjection(
  doors: TownDoor[],
  spots: Record<number, HotspotPoint> = DEFAULT_TOWN_HOTSPOTS,
): ((tx: number, ty: number) => [number, number]) | null {
  const buildPts = (sp: Record<number, HotspotPoint>) => {
    const out: Array<[number, number, number, number]> = [];
    for (const d of doors) {
      const spot = sp[d.doorId];
      if (spot) out.push([d.x, d.y, spot.leftPct, spot.topPct]);
    }
    return out;
  };
  let pts = buildPts(spots);
  if (pts.length < 3 && spots !== DEFAULT_TOWN_HOTSPOTS) pts = buildPts(DEFAULT_TOWN_HOTSPOTS);
  if (pts.length < 3) return null;
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, n = pts.length;
  for (const [x, y] of pts) {
    sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y;
  }
  let plxX = 0, plxY = 0, plx1 = 0, ptyX = 0, ptyY = 0, pty1 = 0;
  for (const [x, y, lx, ty] of pts) {
    plxX += x * lx; plxY += y * lx; plx1 += lx;
    ptyX += x * ty; ptyY += y * ty; pty1 += ty;
  }
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const ax = solve3(A, [plxX, plxY, plx1]);
  const ay = solve3(A, [ptyX, ptyY, pty1]);
  if (!ax || !ay) return null;
  return (tx: number, ty: number): [number, number] => {
    const lx = Math.max(3, Math.min(95, ax[0] * tx + ax[1] * ty + ax[2]));
    const ly = Math.max(5, Math.min(92, ay[0] * tx + ay[1] * ty + ay[2]));
    return [lx, ly];
  };
}

interface CachedSection {
  key: string;
  el: HTMLElement;
}

export class UIOverlay {
  private root: HTMLElement;
  private input: InputGate;
  private cb: OverlayCallbacks;
  private readonly portraitMode = 'hd' as const;

  private drawerOpen = false;
  private seaRoutePanelOpen = false;
  private seaRouteRegionFilter = -1;
  private ngDetailIdx = 0;
  private currentCruise: SeaCruiseState | null = null;
  private quickSupplyState: QuickSupplySnapshot | null = null;
  private qsScopeAll = true;
  private drawerTab: DrawerTab = 'fleet';
  private drawerEl: HTMLElement | null = null;

  private controlStrip: HTMLElement;
  private padBtn: HTMLButtonElement;
  private powerBtn!: HTMLButtonElement;
  private healthDot: HTMLElement;
  private healthText: HTMLElement;
  private fameExpanded = false;

  private contentEl: HTMLElement;
  private bootBanner: HTMLElement;
  private bootSubEl: HTMLElement;
  private bootCompleted = false;
  private lastContentSignature = '';
  private sections = new Map<string, CachedSection>();

  // Persistent minimap state (canvas kept alive inside its section)
  private minimapCanvas: HTMLCanvasElement | null = null;
  private minimapCtx: CanvasRenderingContext2D | null = null;
  private portMaps: Uint8Array | null = null;
  private lastMinimapDrawAt = 0;
  private lastSnap: ModelSnapshot | null = null;
  private lastTownPortraitDots: Array<{ x: number; y: number; color: string }> = [];

  // Town live DOM refs updated without rebuilding buttons
  private playerMarkerEl: HTMLElement | null = null;
  private playerMarkerLabel: HTMLElement | null = null;
  private doorPinEls = new Map<number, HTMLButtonElement>();
  private doorRailBtns = new Map<number, HTMLButtonElement>();

  constructor(root: HTMLElement, controlHost: HTMLElement, input: InputGate, cb: OverlayCallbacks) {
    this.root = root;
    this.input = input;
    this.cb = cb;

    this.contentEl = document.createElement('div');
    this.contentEl.style.position = 'absolute';
    this.contentEl.style.inset = '0';
    this.contentEl.style.pointerEvents = 'none';
    this.root.appendChild(this.contentEl);

    this.bootBanner = document.createElement('div');
    this.bootBanner.id = 'boot-banner';
    this.bootBanner.innerHTML = `
      <div class="boot-card">
        <div class="boot-eyebrow">UNCHARTED WATERS II · NEW HORIZONS</div>
        <div class="boot-title">大航海時代 II</div>
        <div class="boot-bar"><div class="boot-bar-fill"></div></div>
        <div class="boot-sub">正在啟動航海核心，準備揚帆起航…</div>
      </div>
    `;
    this.bootSubEl = this.bootBanner.querySelector('.boot-sub') as HTMLElement;
    this.root.appendChild(this.bootBanner);

    void fetch('../data/portmaps.bin')
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => { if (b) this.portMaps = new Uint8Array(b); })
      .catch(() => undefined);

    this.controlStrip = controlHost;
    this.controlStrip.innerHTML = '';
    const brand = document.createElement('span');
    brand.className = 'ctrl-brand';
    brand.textContent = '大航海時代 II';
    this.controlStrip.appendChild(brand);

    this.padBtn = document.createElement('button');
    this.padBtn.className = 'ctrl-btn';
    this.padBtn.id = 'btn-toggle-pad';
    this.padBtn.textContent = '手柄';
    this.padBtn.title = '顯示 / 隱藏虛擬手柄與數字鍵盤（原版畫面時可用）';
    this.padBtn.onclick = () => this.cb.onToggleTouchPad?.();
    this.controlStrip.appendChild(this.padBtn);

    this.powerBtn = document.createElement('button');
    this.powerBtn.className = 'ctrl-btn';
    this.powerBtn.id = 'btn-power-mode';
    this.powerBtn.textContent = '省電';
    this.powerBtn.title = '目前省電模式（限幀+精簡特效）；點擊切換省電 / 流暢';
    this.powerBtn.onclick = () => this.cb.onTogglePowerMode?.();
    this.controlStrip.appendChild(this.powerBtn);

    const health = document.createElement('div');
    health.className = 'health-badge';
    this.healthDot = document.createElement('span');
    this.healthDot.className = 'health-dot';
    this.healthText = document.createElement('span');
    this.healthText.textContent = 'boot';
    health.append(this.healthDot, this.healthText);
    this.controlStrip.appendChild(health);
  }

  setKernelReady(_ready: boolean): void {
    // Boot curtain stays until auto-boot lands on an interactive screen
  }

  setBootCompleted(done: boolean): void {
    this.bootCompleted = done;
    this.bootBanner.classList.toggle('done', done);
  }

  isBootCompleted(): boolean {
    return this.bootCompleted;
  }

  setBootMessage(msg: string): void {
    if (this.bootSubEl && this.bootSubEl.textContent !== msg) this.bootSubEl.textContent = msg;
  }

  setPowerModeLabel(saver: boolean): void {
    if (!this.powerBtn) return;
    const label = saver ? '省電' : '流暢';
    if (this.powerBtn.textContent !== label) this.powerBtn.textContent = label;
    this.powerBtn.classList.toggle('active', saver);
    this.powerBtn.dataset.mode = saver ? 'saver' : 'smooth';
    this.powerBtn.title = saver
      ? '目前省電模式（限幀+精簡特效）；點擊切換為流暢模式'
      : '目前流暢模式（高幀率）；點擊切換為省電模式';
  }

  setTouchPadActive(active: boolean): void {
    this.padBtn.classList.toggle('active', active);
  }

  isDrawerOpen(): boolean {
    return this.drawerOpen;
  }

  isDrawerAllowed(snap: ModelSnapshot): boolean {
    return this.bootCompleted && snap.armed && !snap.newGame && !snap.saveLoad
      && snap.scene !== 'title' && snap.scene !== 'story' && snap.scene !== 'duel'
      && snap.scene !== 'new_game' && snap.hud.initialized;
  }

  toggleDrawer(tab?: DrawerTab): boolean {
    if (tab) {
      if (this.drawerOpen && this.drawerTab === tab) this.drawerOpen = false;
      else { this.drawerOpen = true; this.drawerTab = tab; }
    } else {
      this.drawerOpen = !this.drawerOpen;
    }
    if (!this.drawerOpen && this.drawerEl) {
      this.drawerEl.remove();
      this.drawerEl = null;
    }
    return true;
  }

  setDrawerTab(tab: DrawerTab): void {
    this.drawerTab = tab;
  }

  /** Persistent DOM section helper: rebuilds element only when `key` changes. */
  private section(name: string, key: string, build: () => HTMLElement): HTMLElement {
    const hit = this.sections.get(name);
    if (hit && hit.key === key) return hit.el;
    const el = build();
    this.sections.set(name, { key, el });
    return el;
  }

  setQuickSupply(s: QuickSupplySnapshot | null): void {
    this.quickSupplyState = s;
  }

  private mountChildren(nodes: HTMLElement[]): void {
    const kids = nodes.filter(Boolean);
    // Compare actual element identity: cached sections rebuild fresh elements on key change,
    // so string labels alone would miss a swap between two stages of the same panel.
    let same = this.contentEl.childElementCount === kids.length;
    if (same) {
      for (let i = 0; i < kids.length; i++) {
        if (this.contentEl.children[i] !== kids[i]) { same = false; break; }
      }
    }
    if (!same) {
      this.contentEl.replaceChildren(...kids);
      this.lastContentSignature = kids.length ? 'mounted' : '';
    }
  }

  render(snap: ModelSnapshot, timeSec: number, route: ActiveRoute | null, dosVisible = false, seaCruise: SeaCruiseState | null = null): void {
    this.lastSnap = snap;
    this.currentCruise = seaCruise;
    void timeSec;
    this.bootBanner.classList.toggle('done', this.bootCompleted);

    const lostErr = snap.lost > 0;
    this.healthDot.className = 'health-dot' + (lostErr ? ' err' : !snap.armed ? ' warn' : '');
    const scLabel = snap.scene || 'boot';
    const healthLabel = lostErr ? `${scLabel} lost:${snap.lost}` : `${scLabel}${snap.fallbackReason && snap.fallbackKind !== 'none' ? ' · ' + snap.fallbackReason : ''}`;
    if (this.healthText.textContent !== healthLabel) this.healthText.textContent = healthLabel;

    this.root.style.setProperty('--azulejo', cultureAccentColor(snap.hud.cultureRegion));

    // Drawer policy: never left open over title, story, save/load, new game, or boot
    if (this.drawerOpen && !this.isDrawerAllowed(snap)) {
      this.drawerOpen = false;
      if (this.drawerEl) { this.drawerEl.remove(); this.drawerEl = null; }
    }
    this.renderInfoDrawer(snap);

    if (dosVisible || !snap.covered) {
      const qsNodes = this.quickSupplyState?.contextOpen ? [this.buildQuickSupplyBar(this.quickSupplyState)] : [];
      this.mountChildren(qsNodes);
      // Clear persistent town refs when hidden so next show rebuilds cleanly
      this.minimapCanvas = null;
      this.minimapCtx = null;
      this.playerMarkerEl = null;
      return;
    }

    const nodes: HTMLElement[] = [];
    const isTown = (snap.scene === 'port' || snap.scene === 'command_menu' || snap.scene === 'system_menu'
      || snap.scene === 'info_menu' || snap.scene === 'fleet_menu')
      && snap.hud.portIndex < 130 && !!snap.town;
    const isTownFree = isTown && (snap.scene === 'port') && !snap.menu.open;
    const isSea = !!snap.sea && snap.hud.portIndex === 0xff
      && snap.scene !== 'battle' && snap.scene !== 'duel';
    const isBattle = !!snap.battle && snap.scene === 'battle';
    const isDuel = !!snap.duel && snap.scene === 'duel';
    if (this.seaRoutePanelOpen && !(isSea && !snap.menu.open && !dosVisible && !snap.saveLoad && !snap.newGame)) {
      this.seaRoutePanelOpen = false;
    }

    if (snap.saveLoad) {
      nodes.push(this.buildSaveLoadScreen(snap));
      this.mountChildren(nodes);
      return;
    }
    if (snap.newGame) {
      nodes.push(this.buildNewGameScreen(snap));
      this.mountChildren(nodes);
      return;
    }
    if (snap.scene === 'title') {
      nodes.push(this.buildTitleScreen(snap));
      this.mountChildren(nodes);
      return;
    }

    if (snap.hud.initialized) nodes.push(this.buildTopHud(snap));

    if (isTown) {
      // When a command/system/info/fleet menu or verified facility menu is open on the right side,
      // never mount the town door rail / hint / pins on top of it (they would cover menu labels).
      const menuOverlayActive = isTownMenu(snap) || snap.menu.open || snap.yesNoPrompt;
      if (!menuOverlayActive) {
        nodes.push(this.buildTownPinsAndMarker(snap, route));
        if (snap.economy) nodes.push(this.buildTownEcoCard(snap));
        nodes.push(this.buildTownMinimapWrap(snap));
      } else {
        this.minimapCanvas = null;
        this.minimapCtx = null;
        this.playerMarkerEl = null;
      }
      if (snap.yesNoPrompt && this.isRenderableMenu(snap)) {
        nodes.push(this.buildYesNoBar(snap));
      } else if (snap.menu.open && this.isRenderableMenu(snap) && snap.menu.kind !== 'yesno') {
        nodes.push(this.buildFacilityMenu(snap));
      }
      if (!menuOverlayActive) {
        nodes.push(this.buildTownRail(snap));
        nodes.push(this.buildTownHint(snap, route));
      }
      if (snap.waitState.boxWaiting || (!snap.menu.open && !snap.waitState.townFree && snap.dialogue.lines.length > 0)) {
        nodes.push(this.buildDialoguePanel(snap));
      }
      this.mountChildren(nodes);
      this.updateTownLiveElements(snap, route);
      return;
    }

    if (isSea && snap.sea) {
      nodes.push(this.buildSeaHud(snap));
      if (snap.waitState.boxWaiting && !snap.menu.open) {
        nodes.push(this.buildDialoguePanel(snap));
      }
      if (snap.menu.open && this.isRenderableMenu(snap)) {
        if (snap.yesNoPrompt) nodes.push(this.buildYesNoBar(snap));
        else nodes.push(this.buildFacilityMenu(snap));
      } else if (snap.yesNoPrompt && this.isRenderableMenu(snap)) {
        nodes.push(this.buildYesNoBar(snap));
      }
      nodes.push(this.buildSeaCompass(snap));
      if (seaCruise && (seaCruise.active || (seaCruise.phase === 'arrived' && Date.now() - seaCruise.arrivedAt < 8000))) {
        nodes.push(this.buildSeaCruisePill(seaCruise));
      }
      if (this.seaRoutePanelOpen && !snap.menu.open) {
        nodes.push(this.buildSeaRoutePanel(snap));
      }
      this.mountChildren(nodes);
      this.updateSeaCompassLive(snap);
      return;
    }

    if (isBattle && snap.battle) {
      nodes.push(this.buildBattleHud(snap));
      if (snap.menu.open && this.isRenderableMenu(snap) && snap.menu.count <= 20 && snap.menu.kind !== 'yesno') {
        nodes.push(this.buildFacilityMenu(snap));
      } else if (snap.yesNoPrompt && this.isRenderableMenu(snap)) {
        nodes.push(this.buildYesNoBar(snap));
      }
      nodes.push(this.buildBattlePrompt(snap));
      this.mountChildren(nodes);
      this.updateBattlePromptLive(snap);
      return;
    }

    if (isDuel && snap.duel) {
      nodes.push(this.buildDuelHud(snap));
      nodes.push(this.buildDuelFooter(snap));
      this.mountChildren(nodes);
      return;
    }

    // Facilities, story, encounter text pages, game_over text pages
    if (snap.scene !== 'story' && snap.scene !== 'encounter' && snap.scene !== 'game_over') {
      nodes.push(this.section('facilityHeader', snap.scene + '|' + snap.hud.portName, () => {
        const hdr = document.createElement('div');
        hdr.id = 'facility-header';
        hdr.dataset.secId = 'facilityHeader';
        hdr.className = 'brass-panel';
        hdr.innerHTML = `<span class="fac-title">${escHtml(facilityLabel(snap.scene))}</span><span class="fac-sub">${escHtml(snap.hud.portName || '')}</span>`;
        return hdr;
      }));
    }
    if (snap.scene === 'story') {
      if (snap.menu.open && this.isRenderableMenu(snap) && !snap.yesNoPrompt && snap.menu.kind !== 'yesno') {
        nodes.push(this.buildStoryPromptBar(snap));
        nodes.push(this.buildFacilityMenu(snap));
      } else if (snap.yesNoPrompt && this.isRenderableMenu(snap)) {
        nodes.push(this.buildYesNoBar(snap));
      } else {
        nodes.push(this.buildDialoguePanel(snap));
      }
      this.mountChildren(nodes);
      return;
    }
    if (snap.menu.open && this.isRenderableMenu(snap) && !snap.yesNoPrompt && snap.menu.kind !== 'yesno') {
      nodes.push(this.buildFacilityMenu(snap));
    } else if (snap.yesNoPrompt && this.isRenderableMenu(snap)) {
      nodes.push(this.buildYesNoBar(snap));
    }
    if (snap.waitState.boxWaiting || (!snap.menu.open && (snap.dialogue.lines.length > 0 || snap.portraits.left || snap.portraits.right))) {
      nodes.push(this.buildDialoguePanel(snap));
    }
    if (this.quickSupplyState?.contextOpen) {
      nodes.push(this.buildQuickSupplyBar(this.quickSupplyState));
    }
    this.mountChildren(nodes);
  }

  private buildQuickSupplyBar(qs: QuickSupplySnapshot): HTMLElement {
    const el = this.section('quickSupply', 'quickSupplyBar', () => {
      const wrap = document.createElement('div');
      wrap.id = 'quick-supply-bar';
      wrap.dataset.secId = 'quickSupply';
      wrap.className = 'brass-panel';
      wrap.style.pointerEvents = 'auto';

      const row = document.createElement('div');
      row.className = 'qs-main-row';
      const lbl = document.createElement('span');
      lbl.className = 'qs-label';
      lbl.textContent = '快速補給（水食1:1）';
      row.appendChild(lbl);

      for (const p of [25, 50, 75, 100] as const) {
        const b = document.createElement('button');
        b.className = 'qs-pct-btn';
        b.dataset.pct = String(p);
        b.textContent = p === 100 ? '100%裝滿' : `${p}%`;
        b.title = `把選中範圍每艘船的水和食一起拉齊補到不少於 ${p}% 均衡滿艙的共同桶數（只增不減）`;
        b.onclick = () => {
          this.cb.onQuickSupplyRun?.(p, this.qsScopeAll ? 'all' : 'flagship');
        };
        row.appendChild(b);
      }

      const scopeBtn = document.createElement('button');
      scopeBtn.id = 'qs-scope-btn';
      scopeBtn.title = '切換快速補給作用的範圍：全艦隊每艘船，或僅旗艦（第 1 艘）';
      scopeBtn.onclick = () => {
        if (this.currentQsActive()) return;
        this.qsScopeAll = !this.qsScopeAll;
        scopeBtn.textContent = this.qsScopeAll ? '全艦隊' : '僅旗艦';
      };
      row.appendChild(scopeBtn);

      const cancelBtn = document.createElement('button');
      cancelBtn.id = 'qs-cancel-btn';
      cancelBtn.textContent = '中止';
      cancelBtn.onclick = () => this.cb.onQuickSupplyCancel?.();
      row.appendChild(cancelBtn);

      const exitBtn = document.createElement('button');
      exitBtn.id = 'qs-exit-btn';
      exitBtn.textContent = '返回港菜單 [ESC]';
      exitBtn.onclick = () => this.cb.onSupplyEsc?.();
      row.appendChild(exitBtn);

      const note = document.createElement('div');
      note.className = 'qs-note';
      note.dataset.qsNote = '1';
      const sum = document.createElement('div');
      sum.className = 'qs-sum';
      sum.dataset.qsSum = '1';

      wrap.append(row, note, sum);
      return wrap;
    });

    el.classList.toggle('in-dos', qs.contextInDos);
    el.classList.toggle('in-covered', !qs.contextInDos);

    el.querySelectorAll<HTMLButtonElement>('.qs-pct-btn').forEach((b) => {
      if (b.disabled !== qs.active) b.disabled = qs.active;
    });
    const scopeBtn = el.querySelector<HTMLButtonElement>('#qs-scope-btn');
    if (scopeBtn) {
      const st = this.qsScopeAll ? '全艦隊' : '僅旗艦';
      if (scopeBtn.textContent !== st) scopeBtn.textContent = st;
      if (scopeBtn.disabled !== qs.active) scopeBtn.disabled = qs.active;
    }
    const cancelBtn = el.querySelector<HTMLButtonElement>('#qs-cancel-btn');
    if (cancelBtn) cancelBtn.style.display = qs.active ? '' : 'none';
    const exitBtn = el.querySelector<HTMLButtonElement>('#qs-exit-btn');
    if (exitBtn) exitBtn.style.display = (!qs.active && qs.contextInDos) ? '' : 'none';

    const noteEl = el.querySelector<HTMLElement>('[data-qs-note]');
    if (noteEl) {
      const sumShort = (!qs.active && qs.summaries.length > 0)
        ? '（' + qs.summaries.map((s) => `${s.waterAfter}/${s.foodAfter}${s.aligned ? '✓' : '!'}`).join(' ') + '）'
        : '';
      const txt = (qs.active
        ? `[${qs.currentIdx}/${qs.totalCount}] ${qs.note}`
        : (qs.note || '點百分比即發真實按鍵：只增不減，水食一起往更高目標拉齊到 1:1')) + (qs.summaries.length <= 6 ? sumShort : '');
      if (noteEl.textContent !== txt) noteEl.textContent = txt;
      noteEl.title = txt;
    }
    const sumEl = el.querySelector<HTMLElement>('[data-qs-sum]');
    if (sumEl) sumEl.style.display = 'none';
    return el;
  }

  private currentQsActive(): boolean {
    return !!this.quickSupplyState?.active;
  }

  private buildStoryPromptBar(snap: ModelSnapshot): HTMLElement {
    const text = snap.dialogue.lines.slice(-2).join(' ') || '請選擇';
    const key = `storyPrompt|${text}`;
    return this.section('storyPrompt', key, () => {
      const bar = document.createElement('div');
      bar.id = 'story-prompt-bar';
      bar.dataset.secId = 'storyPrompt';
      bar.className = 'brass-panel';
      bar.style.pointerEvents = 'auto';
      bar.textContent = text;
      bar.onclick = () => { void this.input.advanceDialogue(); };
      return bar;
    });
  }

  private isRenderableMenu(snap: ModelSnapshot): boolean {
    const m = snap.menu;
    if (!m.open) return false;
    if (m.kind === 'yesno') return m.items.length === 2 && m.count === 2;
    if (m.count < 1 || m.count > 20 || m.count === 0x75) return false;
    if (!m.verified || m.items.length !== m.count) return false;
    return true;
  }

  private updateMenuButtonStates(box: HTMLElement, snap: ModelSnapshot): void {
    const btns = Array.from(box.querySelectorAll<HTMLButtonElement>('.menu-item'));
    btns.forEach((btn, idx) => {
      const selected = idx === snap.menu.cursor;
      btn.classList.toggle('selected', selected);
      const dis = (snap.menu.disabledMask & (1 << idx)) !== 0;
      if (btn.disabled !== dis) btn.disabled = dis;
      const arrow = btn.querySelector('.cursor-arrow') as HTMLElement | null;
      if (arrow) {
        const want = selected ? '▸' : '';
        if (arrow.textContent !== want) arrow.textContent = want;
      }
    });
  }

  private renderInfoDrawer(snap: ModelSnapshot): void {
    if (!this.drawerOpen) {
      if (this.drawerEl) { this.drawerEl.remove(); this.drawerEl = null; }
      return;
    }
    const key = JSON.stringify({
      tab: this.drawerTab,
      hud: [snap.hud.portName, snap.hud.timeText, snap.hud.money, snap.hud.fame],
      eco: snap.economy,
      fleet: snap.fleet,
      party: snap.party,
      doors: snap.town?.doors.map((d) => [d.doorId, d.isOpen]),
    });
    if (this.drawerEl && this.drawerEl.dataset.drawerKey === key) return;

    if (!this.drawerEl) {
      this.drawerEl = document.createElement('div');
      this.drawerEl.id = 'info-drawer-backdrop';
      this.drawerEl.onclick = (e) => {
        if (e.target === this.drawerEl) this.toggleDrawer();
      };
      (this.controlStrip.parentElement ?? this.root).appendChild(this.drawerEl);
    }
    this.drawerEl.dataset.drawerKey = key;

    const panel = document.createElement('div');
    panel.id = 'info-drawer';
    panel.className = 'brass-panel';

    const hdr = document.createElement('div');
    hdr.className = 'drawer-header';
    const tabs = document.createElement('div');
    tabs.className = 'drawer-tabs';
    for (const [id, label] of [['fleet', '艦隊・補給'], ['party', '提督・航海士'], ['port', '港口・導覽']] as Array<[DrawerTab, string]>) {
      const b = document.createElement('button');
      b.className = 'drawer-tab' + (this.drawerTab === id ? ' active' : '');
      b.textContent = label;
      b.onclick = () => this.setDrawerTab(id);
      tabs.appendChild(b);
    }
    const closeBtn = document.createElement('button');
    closeBtn.className = 'drawer-close';
    closeBtn.textContent = '關閉 (Tab / ESC)';
    closeBtn.onclick = () => this.toggleDrawer();
    hdr.append(tabs, closeBtn);
    panel.appendChild(hdr);

    const body = document.createElement('div');
    body.className = 'drawer-body';

    if (this.drawerTab === 'fleet') {
      if (snap.fleet.length === 0) {
        body.innerHTML = `<div class="info-card"><div class="info-card-title">目前尚無出港艦船</div><div class="info-card-meta">可前往「造船廠」造船／購船，或於遊戲中編組艦隊後在此即時檢視所有數值。</div></div>`;
      } else {
        const grid = document.createElement('div');
        grid.className = 'fleet-grid';
        for (const s of snap.fleet) {
          const card = document.createElement('div');
          card.className = 'info-card';
          const durCls = s.durability >= 70 ? 'green' : s.durability >= 40 ? 'gold' : 'red';
          card.innerHTML = `
            <div class="info-card-head">
              <span class="info-card-title">#${s.slot + 1} ${escHtml(s.name)}</span>
              <span class="info-card-meta">船長：${escHtml(s.captainName)}</span>
            </div>
            <div class="stat-row"><span>耐久度</span><div class="stat-bar-bg"><div class="stat-bar-fill ${durCls}" style="width:${s.durability}%"></div></div><span>${s.durability}%</span></div>
            <div class="supply-pills">
              <div class="supply-pill"><span>水手</span><span>${s.crew}</span></div>
              <div class="supply-pill"><span>火炮</span><span>${s.guns}</span></div>
              <div class="supply-pill"><span>砲彈</span><span>${s.shot}</span></div>
              <div class="supply-pill"><span>淡水</span><span>${s.water}</span></div>
              <div class="supply-pill"><span>糧食</span><span>${s.food}</span></div>
              <div class="supply-pill"><span>木材</span><span>${s.lumber}</span></div>
            </div>
          `;
          grid.appendChild(card);
        }
        body.appendChild(grid);
      }
    } else if (this.drawerTab === 'party') {
      const grid = document.createElement('div');
      grid.className = 'party-grid';
      for (const m of snap.party) {
        const card = document.createElement('div');
        card.className = 'info-card';
        const pInfo = portraitUrl(m.charId);
        const nat = NATIONALITIES[m.nationality] ?? '其他';
        const statRows = m.stats7.map((v, idx) => {
          const cls = idx === 1 ? '' : idx === 4 || idx === 5 ? 'red' : 'gold';
          return `<div class="stat-row"><span>${STAT_LABELS[idx]}</span><div class="stat-bar-bg"><div class="stat-bar-fill ${cls}" style="width:${Math.min(100, v)}%"></div></div><span>${v}</span></div>`;
        }).join('');
        const skillPills = SKILL_LABELS.map((sl, idx) => {
          const has = (m.skillsMask & (0x10 >> idx)) !== 0;
          return `<span class="skill-pill${has ? ' has' : ''}">${sl}</span>`;
        }).join('');
        card.innerHTML = `
          <div class="info-card-head">
            <span class="info-card-title">${escHtml(m.name)}${m.isHero ? ' ★' : ''}</span>
            <span class="info-card-meta">${nat} · ${m.age}歲 · 航海Lv.${m.navLv} / 戰鬥Lv.${m.batLv}</span>
          </div>
          <div class="member-card-inner">
            <div class="member-portrait"><img class="${pInfo.isOil ? 'oil-portrait' : ''}" src="${pInfo.src}" alt="${escHtml(m.name)}" /></div>
            <div class="member-stats">${statRows}<div class="skill-row">${skillPills}</div></div>
          </div>
        `;
        grid.appendChild(card);
      }
      body.appendChild(grid);
    } else {
      const grid = document.createElement('div');
      grid.className = 'port-eco-grid';
      const ecoCard = document.createElement('div');
      ecoCard.className = 'info-card';
      const eco = snap.economy;
      const culture = snap.hud.areaName || CULTURE_NAMES[snap.hud.cultureRegion] || '歐洲';
      if (eco) {
        const sharesHtml = eco.shares.map((val, idx) => {
          const isOwner = eco.ownerNation === idx;
          return `<div class="share-row"><span>${NATIONALITIES[idx]}${isOwner ? ' ★' : ''}</span><div class="stat-bar-bg"><div class="stat-bar-fill${isOwner ? ' gold' : ''}" style="width:${Math.min(100, val)}%"></div></div><span>${val}%</span></div>`;
        }).join('');
        ecoCard.innerHTML = `
          <div class="info-card-head">
            <span class="info-card-title">${escHtml(snap.hud.portName || '港口')}</span>
            <span class="culture-chip">${culture} · ${escHtml(eco.ownerName)}</span>
          </div>
          <div class="stat-row"><span>商業</span><div class="stat-bar-bg"><div class="stat-bar-fill gold" style="width:${Math.min(100, eco.commercialValue / 10)}%"></div></div><span>${eco.commercialValue}</span></div>
          <div class="stat-row"><span>工業</span><div class="stat-bar-bg"><div class="stat-bar-fill green" style="width:${Math.min(100, eco.industrialValue / 10)}%"></div></div><span>${eco.industrialValue}</span></div>
          <div class="supply-pills">
            <div class="supply-pill"><span>商業投資</span><span>${eco.commercialInvest}</span></div>
            <div class="supply-pill"><span>工業投資</span><span>${eco.industrialInvest}</span></div>
            <div class="supply-pill"><span>物價指數</span><span>${eco.avgPricePct}%</span></div>
          </div>
          <div class="port-shares-title">各國支持度（★ 同盟港）</div>
          <div class="port-shares-list">${sharesHtml}</div>
          <div class="info-card-meta">以上數據全數即時唯讀自 1994 MAIN.EXE DGROUP 記憶體（零修改）。</div>
        `;
      } else {
        ecoCard.innerHTML = `<div class="info-card-title">${escHtml(snap.hud.portName || '海上航行中')}</div><div class="info-card-meta">目前不在港口內。</div>`;
      }
      grid.appendChild(ecoCard);

      const navCard = document.createElement('div');
      navCard.className = 'info-card';
      navCard.innerHTML = `<div class="info-card-head"><span class="info-card-title">城內設施快速導覽</span><span class="info-card-meta">真實步行前往</span></div>`;
      const doorList = document.createElement('div');
      doorList.className = 'port-door-list';
      for (const d of this.sortDoors(snap.town?.doors ?? [])) {
        const row = document.createElement('div');
        row.className = 'port-door-row';
        const statusTxt = d.isSecretHour ? '密商' : d.isOpen ? '營業中' : '打烊';
        const dotCls = d.isSecretHour ? 'door-dot secret' : d.isOpen ? 'door-dot' : 'door-dot closed';
        row.innerHTML = `<span style="display:flex;align-items:center;gap:6px;"><span class="${dotCls}"></span>${escHtml(d.name)} <span class="info-card-meta">${statusTxt}</span></span>`;
        if (snap.scene === 'port') {
          const go = document.createElement('button');
          go.className = 'port-go-btn';
          go.textContent = '前往';
          go.onclick = () => {
            this.toggleDrawer();
            this.cb.onQuickNavDoor(d);
          };
          row.appendChild(go);
        }
        doorList.appendChild(row);
      }
      navCard.appendChild(doorList);
      grid.appendChild(navCard);
      body.appendChild(grid);
    }

    panel.appendChild(body);
    const note = document.createElement('div');
    note.className = 'drawer-note';
    note.innerHTML = `<span>唯讀情報總覽（不修改原版邏輯與存檔） · 變更編制或交易請透過原版選單操作</span><span>${escHtml(snap.hud.year + '年' + snap.hud.month + '月' + snap.hud.day + '日 ' + snap.hud.timeText)} · 金幣 ${formatMoney(snap.hud.money)}</span>`;
    panel.appendChild(note);

    this.drawerEl.replaceChildren(panel);
  }

  private sortDoors(doors: TownDoor[]): TownDoor[] {
    return [...doors].sort((a, b) => DOOR_ORDER.indexOf(a.doorId) - DOOR_ORDER.indexOf(b.doorId));
  }

  private buildTopHud(snap: ModelSnapshot): HTMLElement {
    const h = snap.hud;
    const culture = h.portIndex === 0xff ? '海域' : (h.areaName || CULTURE_NAMES[h.cultureRegion] || '歐洲');
    const key = `topHud|${culture}|${h.portName}|${this.fameExpanded}`;
    const el = this.section('topHud', key, () => {
      const bar = document.createElement('div');
      bar.id = 'top-hud';
      bar.dataset.secId = 'topHud';
      bar.className = 'brass-panel';
      bar.style.pointerEvents = 'auto';
      bar.innerHTML = [
        `<div class="hud-item hud-date"><span class="hud-label">日期</span><span class="hud-value" data-h="date"></span></div>`,
        `<div class="hud-sep"></div>`,
        `<div class="hud-item"><span class="culture-chip">${escHtml(culture)}</span><span class="hud-value" data-h="port">${escHtml(h.portName || '—')}</span></div>`,
        `<div class="hud-sep"></div>`,
        `<div class="hud-item hud-hero"><span class="hud-label">提督</span><span class="hud-value" data-h="hero"></span></div>`,
        `<div class="hud-sep"></div>`,
        `<div class="hud-item"><span class="hud-label">金幣</span><span class="hud-value" data-h="money"></span></div>`,
        `<div class="hud-sep"></div>`,
      ].join('');
      const fameItem = document.createElement('button');
      fameItem.className = 'hud-item hud-fame-btn';
      fameItem.innerHTML = `<span class="hud-label">聲望</span><span class="hud-value" data-h="fame"></span><span class="hud-fame-caret">${this.fameExpanded ? '▴' : '▾'}</span>`;
      fameItem.onclick = () => {
        this.fameExpanded = !this.fameExpanded;
      };
      bar.appendChild(fameItem);
      if (this.fameExpanded) {
        const pop = document.createElement('div');
        pop.className = 'fame-popover brass-panel';
        pop.innerHTML = `<span>冒險 <strong data-h="fa"></strong></span><span>海盜 <strong data-h="fp"></strong></span><span>交易 <strong data-h="ft"></strong></span>`;
        bar.appendChild(pop);
      }
      return bar;
    });
    const setTxt = (sel: string, val: string) => {
      const n = el.querySelector<HTMLElement>(sel);
      if (n && n.textContent !== val) n.textContent = val;
    };
    setTxt('[data-h="date"]', `${h.year}/${h.month}/${h.day} ${h.timeText}`);
    setTxt('[data-h="port"]', h.portName || '—');
    setTxt('[data-h="hero"]', h.heroName || `#${h.heroIndex + 1}`);
    setTxt('[data-h="money"]', formatMoney(h.money));
    setTxt('[data-h="fame"]', String(h.fame));
    setTxt('[data-h="fa"]', String(h.fameAdv));
    setTxt('[data-h="fp"]', String(h.famePir));
    setTxt('[data-h="ft"]', String(h.fameTrd));
    const fameBtn = el.querySelector<HTMLElement>('.hud-fame-btn');
    if (fameBtn) fameBtn.title = `冒險 ${h.fameAdv} · 海盜 ${h.famePir} · 交易 ${h.fameTrd}（點擊展開）`;
    return el;
  }

  private buildTownEcoCard(snap: ModelSnapshot): HTMLElement {
    const eco = snap.economy!;
    const key = `townEco|${snap.hud.portIndex}|${eco.commercialValue}|${eco.commercialInvest}|${eco.industrialValue}|${eco.industrialInvest}|${eco.avgPricePct}|${eco.ownerNation}`;
    return this.section('townEco', key, () => {
      const card = document.createElement('button');
      card.id = 'town-eco-card';
      card.dataset.secId = 'townEco';
      card.className = 'brass-panel';
      card.style.pointerEvents = 'auto';
      card.title = '點擊展開完整各國支持度與港口詳情 [Tab]';
      const priceCls = eco.avgPricePct > 110 ? 'high' : eco.avgPricePct < 90 ? 'low' : '';
      card.innerHTML = `
        <div class="eco-head">
          <span class="eco-owner">${escHtml(eco.ownerName)}${eco.ownerNation < 6 ? '同盟' : '港'}</span>
          <span class="eco-price ${priceCls}">物價 ${eco.avgPricePct}%</span>
        </div>
        <div class="eco-grid">
          <div class="eco-cell"><span class="eco-lbl">商業</span><span class="eco-val">${eco.commercialValue}</span><span class="eco-inv">投${eco.commercialInvest}</span></div>
          <div class="eco-cell"><span class="eco-lbl">工業</span><span class="eco-val">${eco.industrialValue}</span><span class="eco-inv">投${eco.industrialInvest}</span></div>
        </div>
      `;
      card.onclick = () => this.toggleDrawer('port');
      return card;
    });
  }

  private buildSaveLoadScreen(snap: ModelSnapshot): HTMLElement {
    const sl = snap.saveLoad!;
    const key = JSON.stringify([
      'saveLoad', sl.mode, sl.stage, sl.slots.map((s) => [s.empty, s.dateText, s.portName, s.heroName, s.money]),
    ]);
    const el = this.section('saveLoad', key, () => {
      const wrap = document.createElement('div');
      wrap.id = 'saveload-screen';
      wrap.dataset.secId = 'saveLoad';
      wrap.style.pointerEvents = 'auto';

      const hdr = document.createElement('div');
      hdr.className = 'setup-header';
      const title = document.createElement('div');
      title.className = 'setup-title';
      title.innerHTML = sl.mode === 'load'
        ? `<span>選擇航海進度 · 讀取存檔</span><span class="setup-sub">共 10 個存檔槽 · 點擊欄位直接選擇</span>`
        : `<span>航海日誌 · 儲存目前進度</span><span class="setup-sub">選擇要寫入或覆蓋的欄位</span>`;
      const back = document.createElement('button');
      back.className = 'setup-back-btn';
      back.textContent = '返回 [ESC]';
      back.onclick = () => this.input.cancel();
      hdr.append(title, back);
      wrap.appendChild(hdr);

      const grid = document.createElement('div');
      grid.className = 'slot-grid';
      for (const s of sl.slots) {
        const card = document.createElement('button');
        card.dataset.slotIndex = String(s.index);
        card.className = 'slot-card' + (s.empty ? ' empty' : '');
        const numStr = String(s.index + 1).padStart(2, '0');
        if (s.empty) {
          card.innerHTML = `
            <span class="slot-num">#${numStr}</span>
            <div class="slot-empty-text">${sl.mode === 'save' ? '空白欄位 · 點擊儲存' : '空存檔槽'}</div>
          `;
        } else {
          const pSrc = resolvePortraitAsset(Math.max(0, Math.min(5, s.heroIndex)), 'hd').src;
          card.innerHTML = `
            <span class="slot-num">#${numStr}</span>
            <img class="slot-avatar" src="${pSrc}" alt="${escHtml(s.heroName)}" />
            <div class="slot-body">
              <div class="slot-row-top">
                <span class="slot-hero">${escHtml(s.heroName)}</span>
                <span class="slot-port">${escHtml(s.portName)}</span>
              </div>
              <div class="slot-row-bot">
                <span class="slot-date">${escHtml(s.dateText)}</span>
                <span class="slot-gold">金幣 ${formatMoney(s.money)}</span>
              </div>
            </div>
          `;
        }
        card.onclick = () => {
          const cur = this.lastSnap;
          if (!cur || !cur.saveLoad || cur.saveLoad.stage !== 'list' || !cur.saveLoad.ready || !cur.menuHandlerOnStack) return;
          void this.input.selectMenuItem(s.index, 10);
        };
        grid.appendChild(card);
      }
      wrap.appendChild(grid);

      if (sl.stage === 'confirm') {
        const modal = document.createElement('div');
        modal.className = 'setup-modal-backdrop';
        const box = document.createElement('div');
        box.className = 'brass-panel setup-modal';
        box.id = 'saveload-confirm-modal';
        const curSlot = sl.slots[sl.cursor];
        const msg = sl.mode === 'load'
          ? `確定要載入 #${String(sl.cursor + 1).padStart(2, '0')}「${curSlot?.heroName || ''} · ${curSlot?.portName || ''}」的進度嗎？`
          : `將目前進度（${snap.hud.heroName || curSlot?.heroName || '提督'}）儲存到 #${String(sl.cursor + 1).padStart(2, '0')} 欄位${curSlot && !curSlot.empty ? `，覆蓋原存檔（${curSlot.heroName}）` : ''}，可以嗎？`;
        box.innerHTML = `<div class="setup-modal-title">${sl.mode === 'load' ? '確認讀取' : '確認儲存'}</div><div class="setup-modal-msg">${escHtml(msg)}</div>`;
        const row = document.createElement('div');
        row.className = 'setup-modal-actions';
        const yes = document.createElement('button');
        yes.className = 'setup-btn primary';
        yes.id = 'saveload-confirm-yes';
        yes.textContent = '確認';
        yes.onclick = () => void this.input.selectMenuItem(0, 2);
        const no = document.createElement('button');
        no.className = 'setup-btn';
        no.id = 'saveload-confirm-no';
        no.textContent = '取消';
        no.onclick = () => void this.input.selectMenuItem(1, 2);
        row.append(yes, no);
        box.appendChild(row);
        modal.appendChild(box);
        wrap.appendChild(modal);
      } else if (sl.stage === 'empty_notice') {
        const modal = document.createElement('div');
        modal.className = 'setup-modal-backdrop';
        const box = document.createElement('div');
        box.className = 'brass-panel setup-modal';
        box.innerHTML = `<div class="setup-modal-title">尚無資料</div><div class="setup-modal-msg">此存檔欄位為空，請選擇其他有紀錄的存檔槽。</div>`;
        const row = document.createElement('div');
        row.className = 'setup-modal-actions';
        const ok = document.createElement('button');
        ok.className = 'setup-btn primary';
        ok.id = 'saveload-empty-ok';
        ok.textContent = '確定';
        ok.onclick = () => void this.input.tapKey(Key.ENTER);
        row.appendChild(ok);
        box.appendChild(row);
        modal.appendChild(box);
        wrap.appendChild(modal);
      }
      return wrap;
    });
    // Update selected highlight in place on persistent cards
    const cards = Array.from(el.querySelectorAll<HTMLButtonElement>('.slot-card'));
    cards.forEach((c) => {
      const idx = Number(c.dataset.slotIndex);
      c.classList.toggle('selected', sl.stage === 'list' && idx === sl.cursor);
      const dis = !(sl.stage === 'list' && sl.ready);
      if (c.disabled !== dis) c.disabled = dis;
    });
    return el;
  }

  private buildNewGameScreen(snap: ModelSnapshot): HTMLElement {
    const ng = snap.newGame!;
    // Keep DOM node constant across the internal automatic confirm/name steps (no modal re-mounts!)
    const key = `newGameDirect|${ng.heroes.map((h) => h.name).join(',')}`;
    const isPick = ng.stage === 'pick_hero';
    const detailIdx = isPick ? ng.cursor : ng.selectedHero;
    this.ngDetailIdx = Math.max(0, Math.min(5, detailIdx));
    const sel = ng.heroes[this.ngDetailIdx] ?? ng.heroes[0];

    const el = this.section('newGame', key, () => {
      const wrap = document.createElement('div');
      wrap.id = 'newgame-screen';
      wrap.dataset.secId = 'newGame';
      wrap.style.pointerEvents = 'auto';

      const hdr = document.createElement('div');
      hdr.className = 'setup-header';
      const title = document.createElement('div');
      title.className = 'setup-title';
      const mainSpan = document.createElement('span');
      mainSpan.dataset.ngTitle = '1';
      const subSpan = document.createElement('span');
      subSpan.className = 'setup-sub';
      subSpan.dataset.ngSub = '1';
      title.append(mainSpan, subSpan);
      const back = document.createElement('button');
      back.className = 'setup-back-btn';
      back.textContent = '返回 [ESC]';
      back.onclick = () => { void this.input.cancel(); };
      hdr.append(title, back);
      wrap.appendChild(hdr);

      const grid = document.createElement('div');
      grid.className = 'hero-grid';
      for (const h of ng.heroes) {
        const card = document.createElement('button');
        card.className = 'hero-card';
        card.dataset.heroIndex = String(h.index);
        const pSrc = resolvePortraitAsset(h.index, 'hd').src;
        card.innerHTML = `
          <img class="hero-card-img" src="${pSrc}" alt="${escHtml(h.name)}" />
          <div class="hero-card-meta">
            <div class="hero-card-name">${escHtml(h.name)}</div>
            <div class="hero-card-tags"><span>${escHtml(h.nationality)}</span><span>${h.age}歲</span></div>
            <div class="hero-card-bio">${escHtml(h.bio)}</div>
          </div>
        `;
        card.onclick = () => {
          const s = this.lastSnap;
          if (!s || !s.newGame || s.newGame.stage !== 'pick_hero' || !s.newGame.ready || !s.menuHandlerOnStack || s.menu.count !== 6) return;
          this.cb.onStartHeroDirect?.(h.index);
        };
        grid.appendChild(card);
      }
      wrap.appendChild(grid);

      if (sel) {
        const foot = document.createElement('div');
        foot.className = 'brass-panel hero-detail-bar';
        const statsHtml = STAT_LABELS.map((lbl, i) => `
          <div class="hd-stat"><span class="hd-lbl">${lbl}</span><span class="hd-val" data-stat="${i}">${sel.stats7[i] ?? 0}</span></div>
        `).join('');
        foot.innerHTML = `<div class="hd-name" data-hero-detail-name>${escHtml(sel.name)}</div><div class="hd-stats">${statsHtml}</div>`;
        const goBtn = document.createElement('button');
        goBtn.className = 'setup-btn primary';
        goBtn.id = 'btn-ng-direct-start';
        goBtn.textContent = '以原名立即出航';
        goBtn.onclick = () => {
          const s = this.lastSnap;
          if (!s || !s.newGame || s.newGame.stage !== 'pick_hero' || !s.newGame.ready || !s.menuHandlerOnStack) return;
          this.cb.onStartHeroDirect?.(this.ngDetailIdx);
        };
        foot.appendChild(goBtn);
        wrap.appendChild(foot);
      }
      return wrap;
    });

    // In-place text & state updates (no section rebuild on cursor/stage ticks)
    const mainTitle = el.querySelector<HTMLElement>('[data-ng-title]');
    const subTitle = el.querySelector<HTMLElement>('[data-ng-sub]');
    if (mainTitle) {
      const t = isPick ? '選擇主角 · 直接以原版姓名啟航' : '正在以原版姓名準備啟航…';
      if (mainTitle.textContent !== t) mainTitle.textContent = t;
    }
    if (subTitle) {
      const st = isPick
        ? '點任意提督卡片即出發：使用原版預設姓名（不改名），自動略過序章動畫抵達母港'
        : '自動保留原版預設姓名並略過序章中…（如需中止可按 ESC 或右上方返回）';
      if (subTitle.textContent !== st) subTitle.textContent = st;
    }
    const cardsDisabled = !isPick || !ng.ready;
    el.querySelectorAll<HTMLButtonElement>('.hero-card').forEach((c) => {
      const idx = Number(c.dataset.heroIndex);
      c.classList.toggle('selected', idx === this.ngDetailIdx);
      if (c.disabled !== cardsDisabled) c.disabled = cardsDisabled;
    });
    const goBtn = el.querySelector<HTMLButtonElement>('#btn-ng-direct-start');
    if (goBtn && goBtn.disabled !== cardsDisabled) goBtn.disabled = cardsDisabled;
    const curSel = ng.heroes[this.ngDetailIdx] ?? ng.heroes[0];
    if (curSel) {
      const nameEl = el.querySelector('[data-hero-detail-name]');
      if (nameEl && nameEl.textContent !== curSel.name) nameEl.textContent = curSel.name;
      curSel.stats7.forEach((v, i) => {
        const n = el.querySelector(`[data-stat="${i}"]`);
        if (n && n.textContent !== String(v)) n.textContent = String(v);
      });
    }
    return el;
  }

  private buildTitleScreen(snap: ModelSnapshot): HTMLElement {
    const itemKey = JSON.stringify(snap.menu.items);
    const boxWrap = this.section('titleMenuBox', itemKey, () => {
      const wrap = document.createElement('div');
      wrap.id = 'title-ui';
      wrap.dataset.secId = 'title';
      wrap.style.pointerEvents = 'auto';
      const crest = document.createElement('div');
      crest.className = 'title-crest';
      crest.innerHTML = `
        <div class="title-eyebrow">UNCHARTED WATERS II · NEW HORIZONS</div>
        <div class="title-heading">大航海時代 II</div>
        <div class="title-sub">1994 原版核心 · 文藝復興油畫 2.5D 重製</div>
      `;
      wrap.appendChild(crest);
      const box = document.createElement('div');
      box.className = 'brass-panel title-menu-box';
      box.id = 'title-menu-box';
      box.appendChild(this.buildMenuListElement(snap));
      wrap.appendChild(box);
      return wrap;
    });
    const box = boxWrap.querySelector('#title-menu-box') as HTMLElement;
    this.updateMenuButtonStates(box, snap);
    return boxWrap;
  }

  private buildMenuListElement(snap: ModelSnapshot): HTMLElement {
    const list = document.createElement('div');
    list.className = 'menu-list';
    const expectedCount = snap.menu.count;
    snap.menu.items.forEach((text, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-item';
      btn.dataset.menuIndex = String(idx);
      const disabled = (snap.menu.disabledMask & (1 << idx)) !== 0;
      btn.disabled = disabled;
      const arrow = document.createElement('span');
      arrow.className = 'cursor-arrow';
      arrow.textContent = idx === snap.menu.cursor ? '▸' : '';
      const span = document.createElement('span');
      span.textContent = compactMenuLabel(text);
      btn.append(arrow, span);
      btn.onclick = () => {
        // Delegate directly to selectMenuItem: it validates LIVE DGROUP menu_count (== expectedCount),
        // disabled mask and menu_loop presence itself -- never drop a click due to a cached snapshot.
        void this.input.selectMenuItem(idx, expectedCount);
      };
      list.appendChild(btn);
    });
    return list;
  }

  private buildFacilityMenu(snap: ModelSnapshot): HTMLElement {
    if (snap.menu.kind === 'yesno' || snap.yesNoPrompt) return this.buildYesNoBar(snap);
    const key = JSON.stringify(['facMenu', snap.scene, snap.menu.recordId, snap.menu.items, snap.menu.count]);
    const el = this.section('facilityMenu', key, () => {
      const box = document.createElement('div');
      box.id = 'facility-menu';
      box.dataset.secId = 'facilityMenu';
      box.className = 'brass-panel';
      box.style.pointerEvents = 'auto';
      const title = document.createElement('div');
      title.className = 'menu-box-title';
      const label = document.createElement('span');
      label.textContent = snap.scene === 'title' ? '主選單' : facilityLabel(snap.scene);
      const esc = document.createElement('button');
      esc.className = 'menu-esc-btn';
      esc.textContent = '離開 ESC';
      esc.onclick = () => this.input.cancel();
      title.append(label, esc);
      box.appendChild(title);
      box.appendChild(this.buildMenuListElement(snap));
      return box;
    });
    this.updateMenuButtonStates(el, snap);
    return el;
  }

  /** Standalone Yes/No bar for covered yes_no_prompt screens (items fixed ['是', '否']). */
  private buildYesNoBar(snap: ModelSnapshot): HTMLElement {
    const text = snap.dialogue.lines.slice(-2).join(' ') || '請確認選擇';
    const key = `yesNo|${text}`;
    return this.section('yesNoBar', key, () => {
      const bar = document.createElement('div');
      bar.id = 'yesno-bar';
      bar.dataset.secId = 'yesNoBar';
      bar.className = 'brass-panel';
      bar.style.pointerEvents = 'auto';
      const prompt = document.createElement('div');
      prompt.className = 'yesno-prompt';
      prompt.textContent = text;
      const row = document.createElement('div');
      row.className = 'yesno-buttons';
      const yes = document.createElement('button');
      yes.className = 'setup-btn primary yesno-btn';
      yes.id = 'btn-yesno-yes';
      yes.textContent = '是';
      yes.onclick = () => void this.input.selectMenuItem(0, 2);
      const no = document.createElement('button');
      no.className = 'setup-btn yesno-btn';
      no.id = 'btn-yesno-no';
      no.textContent = '否';
      no.onclick = () => void this.input.selectMenuItem(1, 2);
      row.append(yes, no);
      bar.append(prompt, row);
      return bar;
    });
  }

  private buildPortraitSlot(p: PortraitState, active: boolean, dialogueText: string): HTMLElement {
    const slot = document.createElement('div');
    slot.className = 'portrait-slot' + (active ? '' : ' inactive');
    const info = portraitUrl(p.id, dialogueText, active);
    const img = document.createElement('img');
    img.src = info.src;
    img.alt = p.charName || `portrait_${p.id}`;
    img.onerror = () => { img.style.visibility = 'hidden'; };
    if (info.isDos) img.classList.add('dos-fallback-kao');
    else if (info.isOil) img.classList.add('oil-portrait');
    slot.appendChild(img);
    const badge = document.createElement('div');
    badge.className = 'portrait-badge';
    const bracketMatch = dialogueText.match(/〔([^〕]+)〕/);
    const speaker = p.charName || (active && bracketMatch ? bracketMatch[1] : '');
    if (speaker) {
      badge.textContent = speaker;
      slot.appendChild(badge);
    }
    return slot;
  }

  private buildDialoguePanel(snap: ModelSnapshot): HTMLElement {
    const key = JSON.stringify([
      'dlg', snap.scene, snap.dialogue.lines, snap.dialogue.waiting,
      snap.portraits.left?.id ?? -1, snap.portraits.right?.id ?? -1, snap.activeSpeakerSlot,
    ]);
    return this.section('dialogue', key, () => {
      const wrap = document.createElement('div');
      wrap.id = 'dialogue-wrap';
      wrap.dataset.secId = 'dialogue';
      wrap.style.pointerEvents = 'auto';
      const dText = snap.dialogue.lines.join(' ');
      if (snap.portraits.left) wrap.appendChild(this.buildPortraitSlot(snap.portraits.left, snap.activeSpeakerSlot !== 'right', dText));
      const box = document.createElement('div');
      box.id = 'dialogue-box';
      box.className = 'brass-panel';
      box.onclick = () => this.input.advanceDialogue();
      const text = document.createElement('div');
      text.className = 'dialogue-text';
      text.textContent = snap.dialogue.lines.length > 0 ? snap.dialogue.lines.join('\n') : '……';
      box.appendChild(text);
      const footer = document.createElement('div');
      footer.className = 'dialogue-footer';
      const leftMeta = document.createElement('span');
      leftMeta.textContent = snap.scene === 'story' ? '劇情對話' : snap.scene === 'encounter' ? '海戰交涉' : snap.scene === 'game_over' ? '航海終章' : facilityLabel(snap.scene);
      const rightMeta = document.createElement('span');
      rightMeta.className = snap.dialogue.waiting ? 'continue-indicator' : '';
      rightMeta.textContent = snap.dialogue.waiting ? '點擊 / Enter 繼續 ▼' : 'Enter 推進';
      footer.append(leftMeta, rightMeta);
      box.appendChild(footer);
      wrap.appendChild(box);
      if (snap.portraits.right) wrap.appendChild(this.buildPortraitSlot(snap.portraits.right, snap.activeSpeakerSlot === 'right', dText));
      return wrap;
    });
  }

  private buildTownRail(snap: ModelSnapshot): HTMLElement {
    const key = `townRail|${snap.hud.portIndex}`;
    const el = this.section('townRail', key, () => {
      const rail = document.createElement('div');
      rail.id = 'town-cmd-rail';
      rail.dataset.secId = 'townRail';
      rail.className = 'brass-panel';
      rail.style.pointerEvents = 'auto';

      const title = document.createElement('div');
      title.className = 'town-panel-title';
      title.innerHTML = `<span>城內導覽</span><span style="font-size:10px;color:#9e9182;">真實步行至門口</span>`;
      rail.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'town-nav-grid';
      for (const d of this.sortDoors(snap.town?.doors ?? [])) {
        const btn = document.createElement('button');
        btn.className = 'town-nav-btn';
        btn.dataset.doorId = String(d.doorId);
        btn.innerHTML = `<span>${escHtml(d.name.slice(0, 3))}</span><span class="door-dot"></span>`;
        btn.onclick = () => {
          const cur = (this.lastTownDoors ?? []).find((x) => x.doorId === d.doorId) ?? d;
          this.cb.onQuickNavDoor(cur);
        };
        grid.appendChild(btn);
        this.doorRailBtns.set(d.doorId, btn);
      }
      rail.appendChild(grid);

      const drawerBtn = document.createElement('button');
      drawerBtn.className = 'town-drawer-btn';
      drawerBtn.textContent = '艦隊・人物 [Tab]';
      drawerBtn.onclick = () => this.toggleDrawer('fleet');
      rail.appendChild(drawerBtn);

      const saveBtn = document.createElement('button');
      saveBtn.className = 'town-save-btn';
      saveBtn.id = 'town-save-btn';
      saveBtn.textContent = '系統 / 存檔 [F4]';
      saveBtn.onclick = () => {
        this.cb.onCancelAutoWalk();
        this.input.cancelMacro();
        void this.input.tapKey(Key.F4);
      };
      rail.appendChild(saveBtn);

      const fnRow = document.createElement('div');
      fnRow.className = 'town-fn-row';
      for (const [label, code] of [['F1', Key.F1], ['F2', Key.F2], ['F3', Key.F3], ['F4', Key.F4]] as Array<[string, number]>) {
        const fb = document.createElement('button');
        fb.className = 'town-fn-btn';
        fb.textContent = label;
        fb.onclick = () => {
          this.cb.onCancelAutoWalk();
          this.input.cancelMacro();
          void this.input.tapKey(code);
        };
        fnRow.appendChild(fb);
      }
      rail.appendChild(fnRow);
      return rail;
    });
    this.doorRailBtns.clear();
    el.querySelectorAll<HTMLButtonElement>('.town-nav-btn').forEach((b) => {
      const id = Number(b.dataset.doorId);
      this.doorRailBtns.set(id, b);
    });
    return el;
  }

  private lastTownDoors: TownDoor[] | null = null;

  private buildTownPinsAndMarker(snap: ModelSnapshot, _route: ActiveRoute | null): HTMLElement {
    const key = `townPins|${snap.hud.portIndex}|${snap.townBackdropKey}`;
    const el = this.section('townPins', key, () => {
      const layer = document.createElement('div');
      layer.id = 'lisbon-hub-pins';
      layer.dataset.secId = 'townPins';
      const spots = hotspotsForBackdrop(snap.townBackdropKey);
      for (const d of snap.town?.doors ?? []) {
        const spot = spots[d.doorId];
        if (!spot) continue;
        const btn = document.createElement('button');
        btn.className = 'hub-pin';
        btn.dataset.door = String(d.doorId);
        btn.style.left = `${spot.leftPct}%`;
        btn.style.top = `${spot.topPct}%`;
        btn.innerHTML = `<span class="door-dot"></span><span class="hub-pin-text">${escHtml(spot.label ?? d.name)}</span>`;
        btn.onclick = () => {
          const cur = (this.lastTownDoors ?? []).find((x) => x.doorId === d.doorId) ?? d;
          this.cb.onQuickNavDoor(cur);
        };
        layer.appendChild(btn);
      }
      const marker = document.createElement('div');
      marker.id = 'town-player-marker';
      marker.innerHTML = `<div class="tpm-ring"></div><div class="tpm-label">提督位置</div>`;
      layer.appendChild(marker);
      return layer;
    });
    this.doorPinEls.clear();
    el.querySelectorAll<HTMLButtonElement>('.hub-pin').forEach((b) => {
      this.doorPinEls.set(Number(b.dataset.door), b);
    });
    this.playerMarkerEl = el.querySelector('#town-player-marker') as HTMLElement | null;
    this.playerMarkerLabel = markerLabelOf(this.playerMarkerEl);
    return el;
  }

  private buildTownHint(snap: ModelSnapshot, route: ActiveRoute | null): HTMLElement {
    const hasRoute = !!route;
    const nearId = snap.town?.nearDoor?.doorId ?? -1;
    const key = `townHint|${hasRoute}|${nearId}|${route?.label ?? ''}`;
    const el = this.section('townHint', key, () => {
      const wrap = document.createElement('div');
      wrap.id = 'town-hint-wrap';
      wrap.dataset.secId = 'townHint';
      if (hasRoute) {
        const pill = document.createElement('div');
        pill.id = 'town-autowalk-pill';
        pill.className = 'brass-panel';
        pill.style.pointerEvents = 'auto';
        const txt = document.createElement('span');
        txt.dataset.routeText = '1';
        const cancel = document.createElement('button');
        cancel.id = 'town-autowalk-cancel';
        cancel.textContent = '取消';
        cancel.onclick = () => this.cb.onCancelAutoWalk();
        pill.append(txt, cancel);
        wrap.appendChild(pill);
      } else if (snap.town?.nearDoor) {
        const badge = document.createElement('div');
        badge.id = 'town-door-badge';
        badge.className = 'brass-panel';
        wrap.appendChild(badge);
      }
      const hint = document.createElement('div');
      hint.id = 'town-keys-hint';
      hint.textContent = '點建築標牌或右側按鈕立即瞬移進門 · 方向鍵/WASD 步行 · Tab 總覽';
      wrap.appendChild(hint);
      return wrap;
    });
    const txt = el.querySelector('[data-route-text]');
    if (txt && route) txt.textContent = route.path.length > 0 ? `步行前往 → ${route.label} (剩餘約 ${route.path.length} 步)` : `瞬移前往 → ${route.label}`;
    const badge = el.querySelector('#town-door-badge');
    if (badge && snap.town?.nearDoor) {
      const nd = snap.town.nearDoor;
      badge.textContent = `走入門口 · ${nd.name}${nd.isSecretHour ? '（密商營業）' : nd.isOpen ? '' : '（已打烊）'}`;
    }
    return el;
  }

  private buildTownMinimapWrap(snap: ModelSnapshot): HTMLElement {
    const el = this.section('townMinimap', `minimap|${snap.hud.portIndex}`, () => {
      const wrap = document.createElement('div');
      wrap.id = 'town-minimap-wrap';
      wrap.dataset.secId = 'townMinimap';
      wrap.className = 'brass-panel';
      const c = document.createElement('canvas');
      c.id = 'town-minimap';
      c.width = 144;
      c.height = 144;
      wrap.appendChild(c);
      const cap = document.createElement('div');
      cap.className = 'town-minimap-cap';
      wrap.appendChild(cap);
      return wrap;
    });
    this.minimapCanvas = el.querySelector('#town-minimap') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    return el;
  }

  private updateTownLiveElements(snap: ModelSnapshot, route: ActiveRoute | null): void {
    const town = snap.town;
    if (!town) return;
    this.lastTownDoors = town.doors;

    for (const d of town.doors) {
      const cls = d.isSecretHour ? 'door-dot secret' : d.isOpen ? 'door-dot' : 'door-dot closed';
      const status = d.isSecretHour ? '密商營業' : d.isOpen ? '營業中' : '打烊（仍會依原版規則處理）';
      const pin = this.doorPinEls.get(d.doorId);
      if (pin) {
        pin.classList.toggle('closed', !d.isOpen && !d.isSecretHour);
        pin.classList.toggle('secret', !!d.isSecretHour);
        const routeTarget = route?.door?.doorId === d.doorId;
        pin.classList.toggle('navigating', !!routeTarget);
        pin.title = `${d.name} (${d.x},${d.y}) · ${status} · 點擊瞬移前往`;
        const dot = pin.querySelector('.door-dot') as HTMLElement | null;
        if (dot && dot.className !== cls) dot.className = cls;
      }
      const rb = this.doorRailBtns.get(d.doorId);
      if (rb) {
        rb.classList.toggle('closed', !d.isOpen && !d.isSecretHour);
        rb.classList.toggle('secret', !!d.isSecretHour);
        rb.title = `${d.name} (${d.x},${d.y}) ${status}`;
        const dot = rb.querySelector('.door-dot') as HTMLElement | null;
        if (dot && dot.className !== cls) dot.className = cls;
      }
    }

    // Panorama player position beacon via least-squares projection from real door grid coords
    if (this.playerMarkerEl) {
      const proj = fitTownProjection(town.doors, hotspotsForBackdrop(snap.townBackdropKey));
      if (proj) {
        const [lx, ly] = proj(town.playerX, town.playerY);
        this.playerMarkerEl.style.left = `${lx.toFixed(2)}%`;
        this.playerMarkerEl.style.top = `${ly.toFixed(2)}%`;
        this.playerMarkerEl.style.display = 'block';
      } else {
        this.playerMarkerEl.style.display = 'none';
      }
      if (this.playerMarkerLabel) {
        const label = route ? `步行中 (${town.playerX},${town.playerY})` : `(${town.playerX},${town.playerY})`;
        if (this.playerMarkerLabel.textContent !== label) this.playerMarkerLabel.textContent = label;
      }
    }

    // Minimap at ~12 Hz (canvas draw, zero DOM churn)
    const now = performance.now();
    if (this.minimapCtx && this.minimapCanvas && now - this.lastMinimapDrawAt > 80) {
      this.lastMinimapDrawAt = now;
      const ctx = this.minimapCtx;
      const W = 144, scale = W / 96;
      ctx.fillStyle = '#15121a';
      ctx.fillRect(0, 0, W, W);
      const pm = this.portMaps;
      const off = snap.hud.portIndex * 96 * 96;
      if (pm && off + 96 * 96 <= pm.length) {
        for (let y = 0; y < 96; y += 1) {
          for (let x = 0; x < 96; x += 1) {
            const t = pm[off + y * 96 + x];
            // distinguish open ground vs obstacles coarsely with thresholds
            const walk = t < 22 || t >= 120;
            ctx.fillStyle = walk ? '#2d3b3a' : '#1b2129';
            ctx.fillRect(x * scale, y * scale, scale, scale);
          }
        }
      }
      if (route && route.path.length > 0) {
        ctx.strokeStyle = 'rgba(242, 207, 126, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(town.playerX * scale + 1, town.playerY * scale + 1);
        for (const [rx, ry] of route.path) ctx.lineTo(rx * scale + 1, ry * scale + 1);
        ctx.stroke();
      }
      for (const d of town.doors) {
        ctx.fillStyle = d.isSecretHour ? '#d987ff' : d.isOpen ? '#f2cf7e' : '#7b6c5a';
        ctx.fillRect(d.x * scale - 1, d.y * scale - 1, 3.5, 3.5);
      }
      ctx.fillStyle = '#5ee8ff';
      ctx.beginPath();
      ctx.arc(town.playerX * scale + 1, town.playerY * scale + 1, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#141016';
      ctx.lineWidth = 1;
      ctx.stroke();
      const cap = this.minimapCanvas.parentElement?.querySelector('.town-minimap-cap');
      if (cap) {
        const txt = `城內位置 (${town.playerX}, ${town.playerY})`;
        if (cap.textContent !== txt) cap.textContent = txt;
      }
    }
  }

  private buildSeaHud(snap: ModelSnapshot): HTMLElement {
    const sea = snap.sea!;
    const wind = this.cb.sampleWind ? this.cb.sampleWind(sea.playerX, sea.playerY) : null;
    const key = JSON.stringify([
      'seaHud', sea.latText, sea.lonText, sea.heading, sea.speedKnots, sea.daysAtSea,
      wind ? [wind.windName, wind.windSpd, wind.curName] : null, sea.autoSail,
      sea.shipCount, sea.totalCrew, sea.totalWater, sea.totalFood, sea.supplyDaysEst, sea.totalLumber, sea.totalShot,
    ]);
    return this.section('seaHud', key, () => {
      const headingNames = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
      const wrap = document.createElement('div');
      wrap.id = 'sea-wind-chip';
      wrap.dataset.secId = 'seaHud';
      wrap.className = 'brass-panel';
      const row1 = [
        `<span><span class="hud-label">位置</span> ${sea.latText} ${sea.lonText}</span>`,
        `<span><span class="hud-label">航向</span> ${headingNames[sea.heading & 7]}</span>`,
        `<span><span class="hud-label">航速</span> <strong>${sea.speedKnots}</strong> 節</span>`,
        `<span><span class="hud-label">航行</span> ${sea.daysAtSea} 日</span>`,
      ];
      if (wind) row1.push(`<span><span class="hud-label">風流</span> ${wind.windName}(${wind.windSpd}) / ${wind.curName}</span>`);
      if (sea.autoSail) row1.push(`<span class="sea-auto-tag">自動航行</span>`);
      const warnLow = sea.supplyDaysEst <= 7 ? ' low-supply' : '';
      const row2 = [
        `<span><span class="hud-label">艦隊</span> ${sea.shipCount}艦 · 水手 ${sea.totalCrew}</span>`,
        `<span><span class="hud-label">水/糧</span> ${sea.totalWater}/${sea.totalFood} <em class="sea-days${warnLow}">(約${sea.supplyDaysEst}日)</em></span>`,
        `<span><span class="hud-label">資材/砲彈</span> ${sea.totalLumber}/${sea.totalShot}</span>`,
      ];
      wrap.innerHTML = `<div class="sea-hud-row">${row1.join('<span class="sea-dot">·</span>')}</div><div class="sea-hud-row sub">${row2.join('<span class="sea-dot">·</span>')}</div>`;
      return wrap;
    });
  }

  private buildSeaCompass(snap: ModelSnapshot): HTMLElement {
    const sea = snap.sea!;
    const nearPort = !!sea.canDockNow;
    const key = `seaCompass|${nearPort}`;
    const el = this.section('seaCompass', key, () => {
      const wrap = document.createElement('div');
      wrap.id = 'sea-compass-wrap';
      wrap.dataset.secId = 'seaCompass';
      wrap.className = 'brass-panel';
      wrap.style.pointerEvents = 'auto';

      const title = document.createElement('div');
      title.className = 'town-panel-title';
      title.innerHTML = `<span>羅盤航向</span><span class="sea-npc-count" style="font-size:10px;color:#9e9182;"></span>`;
      wrap.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'compass-grid';
      const dirs: Array<[string, string, number, number]> = [
        ['西北', '7', Key['7'], 7], ['北', '8', Key['8'], 0], ['東北', '9', Key['9'], 1],
        ['西', '4', Key['4'], 6], ['定點', '5', Key.ENTER, -1], ['東', '6', Key['6'], 2],
        ['西南', '1', Key['1'], 5], ['南', '2', Key['2'], 4], ['東南', '3', Key['3'], 3],
      ];
      for (const [label, hk, keyCode, headingIdx] of dirs) {
        const b = document.createElement('button');
        b.dataset.hidx = String(headingIdx);
        b.className = 'compass-btn' + (headingIdx === sea.heading ? ' active' : '') + (headingIdx === -1 ? ' center' : '');
        b.innerHTML = `<span class="compass-hk">${hk}</span>${label}`;
        b.title = headingIdx === -1 ? '指定目的地航行 (Enter)' : `航向${label} (${hk})`;
        b.onclick = () => {
          this.cb.onCancelAutoWalk();
          void this.input.tapKey(keyCode);
        };
        grid.appendChild(b);
      }
      wrap.appendChild(grid);

      const routeBtn = document.createElement('button');
      routeBtn.className = 'town-dock-btn sea-route-entry-btn';
      routeBtn.id = 'sea-route-btn';
      routeBtn.textContent = '航路直航 · 已發現城市';
      routeBtn.title = '選擇一座已發現城市自動規劃海路並駕船前往';
      routeBtn.onclick = () => {
        this.seaRoutePanelOpen = !this.seaRoutePanelOpen;
      };
      wrap.appendChild(routeBtn);

      if (nearPort) {
        const dockBtn = document.createElement('button');
        dockBtn.className = 'town-dock-btn';
        dockBtn.id = 'btn-dock-port';
        dockBtn.textContent = '可靠港 · 立即靠岸';
        dockBtn.onclick = () => { void this.input.dockAtPort(); };
        wrap.appendChild(dockBtn);
      } else {
        const hint = document.createElement('div');
        hint.className = 'sea-dock-hint';
        hint.style.cssText = 'font-size:11px;color:#b8a88e;text-align:center;padding:2px 0;';
        hint.textContent = '駛近港口碼頭後即可靠港';
        wrap.appendChild(hint);
      }

      const actions = document.createElement('div');
      actions.className = 'compass-actions';
      const cmdBtn = document.createElement('button');
      cmdBtn.className = 'town-drawer-btn';
      cmdBtn.id = 'sea-cmd-btn';
      cmdBtn.textContent = '指令 [F4]';
      cmdBtn.onclick = () => { void this.input.tapKey(Key.F4, 90); };
      const drawerBtn = document.createElement('button');
      drawerBtn.className = 'town-drawer-btn';
      drawerBtn.textContent = '艦隊・人物 [Tab]';
      drawerBtn.onclick = () => this.toggleDrawer('fleet');
      actions.append(cmdBtn, drawerBtn);
      wrap.appendChild(actions);

      const fnRow = document.createElement('div');
      fnRow.className = 'town-fn-row';
      for (const [label, code] of [['F1', Key.F1], ['F2', Key.F2], ['F3', Key.F3], ['F4', Key.F4]] as Array<[string, number]>) {
        const fb = document.createElement('button');
        fb.className = 'town-fn-btn';
        fb.textContent = label;
        fb.onclick = () => { void this.input.tapKey(code); };
        fnRow.appendChild(fb);
      }
      wrap.appendChild(fnRow);
      return wrap;
    });
    return el;
  }

  private updateSeaCompassLive(snap: ModelSnapshot): void {
    const sea = snap.sea;
    if (!sea) return;
    const wrap = this.contentEl.querySelector<HTMLElement>('#sea-compass-wrap');
    if (!wrap) return;
    wrap.querySelectorAll<HTMLButtonElement>('.compass-btn').forEach((b) => {
      const hidx = Number(b.dataset.hidx ?? -99);
      b.classList.toggle('active', hidx === sea.heading);
    });
    const cnt = wrap.querySelector<HTMLElement>('.sea-npc-count');
    if (cnt) {
      const t = `附近艦隊 ${sea.npcFleets.length}`;
      if (cnt.textContent !== t) cnt.textContent = t;
    }
    // While a menu is open on sea, arrow number keys / F keys belong to the menu: guard compass & F1-F4 buttons
    const menuBusy = snap.menu.open || snap.menuHandlerOnStack || snap.waitState.boxWaiting;
    wrap.querySelectorAll<HTMLButtonElement>('.compass-btn').forEach((b) => {
      const want = menuBusy && !(b as HTMLButtonElement & { __force?: boolean }).__force;
      if (b.disabled !== want) b.disabled = want;
    });
    wrap.querySelectorAll<HTMLButtonElement>('.town-fn-btn').forEach((b) => {
      if (b.disabled !== menuBusy) b.disabled = menuBusy;
    });
    const rb = wrap.querySelector<HTMLButtonElement>('#sea-route-btn');
    if (rb && rb.disabled !== menuBusy) rb.disabled = menuBusy;
  }

  private buildSeaCruisePill(cruise: SeaCruiseState): HTMLElement {
    const el = this.section('seaCruisePill', 'seaCruisePill', () => {
      const wrap = document.createElement('div');
      wrap.id = 'sea-cruise-pill';
      wrap.dataset.secId = 'seaCruisePill';
      wrap.className = 'brass-panel';
      const title = document.createElement('div');
      title.className = 'sea-cruise-title';
      title.dataset.crTitle = '1';
      const meta = document.createElement('div');
      meta.className = 'sea-cruise-meta';
      meta.dataset.crMeta = '1';
      const btns = document.createElement('div');
      btns.className = 'sea-cruise-btns';
      const pauseBtn = document.createElement('button');
      pauseBtn.id = 'sea-cruise-pause-btn';
      pauseBtn.className = 'town-drawer-btn';
      pauseBtn.onclick = () => {
        const c = this.currentCruise;
        if (c && c.active) this.cb.onPauseSeaCruise?.(!c.userPaused);
      };
      const cancelBtn = document.createElement('button');
      cancelBtn.id = 'sea-cruise-cancel-btn';
      cancelBtn.className = 'town-drawer-btn';
      cancelBtn.textContent = '取消直航';
      cancelBtn.onclick = () => {
        this.cb.onCancelSeaCruise?.();
      };
      btns.append(pauseBtn, cancelBtn);
      wrap.append(title, meta, btns);
      return wrap;
    });

    const phaseText: Record<string, string> = {
      routing: '規劃航路中', cruising: '航行中', docking: '靠港確認中', paused: '已暫停', arrived: '已抵達', idle: '待命',
    };
    const titleEl = el.querySelector<HTMLElement>('[data-cr-title]');
    const metaEl = el.querySelector<HTMLElement>('[data-cr-meta]');
    const pauseBtn = el.querySelector<HTMLButtonElement>('#sea-cruise-pause-btn');
    if (titleEl) {
      const t = cruise.phase === 'arrived'
        ? `✓ 已抵達 ${cruise.targetName}`
        : `直航 → ${cruise.targetName}（${phaseText[cruise.phase] ?? cruise.phase}）`;
      if (titleEl.textContent !== t) titleEl.textContent = t;
    }
    if (metaEl) {
      let m = '';
      if (cruise.phase === 'arrived') {
        m = cruise.note || '入港完成，後續劇情與停靠由您接管';
      } else if (cruise.phase === 'paused') {
        m = cruise.pausedReason || cruise.note || '巡航暫停';
      } else {
        const etaTxt = cruise.etaSeconds !== null
          ? `預估剩餘約 ${Math.max(1, Math.round(cruise.etaSeconds))} 秒`
          : '航速估算中';
        m = `距目標約 ${cruise.distanceToTarget} · ${etaTxt} · 已航行 ${cruise.elapsedSeconds}s`;
        if (cruise.note && cruise.phase === 'routing') m = cruise.note;
      }
      if (metaEl.textContent !== m) metaEl.textContent = m;
    }
    if (pauseBtn) {
      pauseBtn.style.display = cruise.active ? '' : 'none';
      const pt = cruise.userPaused ? '繼續巡航' : '暫停巡航';
      if (pauseBtn.textContent !== pt) pauseBtn.textContent = pt;
    }
    return el;
  }

  private buildSeaRoutePanel(snap: ModelSnapshot): HTMLElement {
    const allPorts = this.cb.getDiscoveredPortsForSea ? this.cb.getDiscoveredPortsForSea() : [];
    const filter = this.seaRouteRegionFilter;
    const shown = filter < 0 ? allPorts : allPorts.filter((p) => p.cultureRegion === filter);
    const listKey = shown.map((p) => p.id).join(',');
    const el = this.section('seaRouteOverlay', `seaRouteOverlay|${filter}|${listKey}`, () => {
      const overlay = document.createElement('div');
      overlay.id = 'sea-route-overlay';
      overlay.dataset.secId = 'seaRouteOverlay';
      overlay.onclick = (e) => {
        if (e.target === overlay) this.seaRoutePanelOpen = false;
      };
      const panel = document.createElement('div');
      panel.id = 'sea-route-panel';
      panel.className = 'brass-panel';

      const head = document.createElement('div');
      head.className = 'sea-route-head';
      const htitle = document.createElement('div');
      htitle.className = 'sea-route-title';
      htitle.textContent = `航路直航 · 已發現城市（共 ${allPorts.length} 座）`;
      const closeBtn = document.createElement('button');
      closeBtn.id = 'sea-route-close-btn';
      closeBtn.className = 'town-drawer-btn';
      closeBtn.textContent = '關閉';
      closeBtn.onclick = () => { this.seaRoutePanelOpen = false; };
      head.append(htitle, closeBtn);

      const sub = document.createElement('div');
      sub.className = 'sea-route-sub';
      const sea = snap.sea;
      const daysTxt = sea ? `目前補給約可航行 ${sea.supplyDaysEst} 天` : '';
      sub.textContent = `只列出已發現的港口（與原版「委任」名單同源，不含未探索城市）· 由真實航向鍵駕船前往，途中風帆、補給與遭遇照常 · ${daysTxt}`;

      const filterRow = document.createElement('div');
      filterRow.className = 'sea-route-filter-row';
      const filters: Array<[string, number]> = [['全部', -1]];
      for (let c = 0; c < CULTURE_NAMES.length; c++) filters.push([CULTURE_NAMES[c], c]);
      for (const [label, c] of filters) {
        const fb = document.createElement('button');
        fb.className = 'route-filter-chip' + (filter === c ? ' active' : '');
        fb.dataset.cultureFilter = String(c);
        fb.textContent = label;
        fb.onclick = () => { this.seaRouteRegionFilter = c; };
        filterRow.appendChild(fb);
      }

      const list = document.createElement('div');
      list.id = 'sea-route-list';
      if (shown.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'sea-route-empty';
        empty.textContent = '此區域目前沒有已發現的港口，可切換上方「全部」查看其他海域。';
        list.appendChild(empty);
      } else {
        for (const p of shown) {
          const row = document.createElement('button');
          row.className = 'sea-route-port-row';
          row.dataset.portId = String(p.id);
          const left = document.createElement('span');
          left.className = 'srp-left';
          const nm = document.createElement('span');
          nm.className = 'srp-name';
          nm.textContent = p.name;
          const meta = document.createElement('span');
          meta.className = 'srp-meta';
          const regionName = p.id >= 100 ? '補給村' : (CULTURE_NAMES[p.cultureRegion] ?? '');
          meta.textContent = `${regionName} · 直線距離約 `;
          const distSpan = document.createElement('span');
          distSpan.dataset.prDist = '1';
          distSpan.textContent = `${Math.round(p.distance)}`;
          meta.appendChild(distSpan);
          left.append(nm, meta);
          const go = document.createElement('span');
          go.className = 'srp-go';
          go.textContent = '啟航 →';
          row.append(left, go);
          row.onclick = () => {
            this.seaRoutePanelOpen = false;
            this.cb.onStartSeaCruise?.(p.id);
          };
          list.appendChild(row);
        }
      }

      panel.append(head, sub, filterRow, list);
      overlay.appendChild(panel);
      return overlay;
    });

    // Update distances in place so ticking never rebuilds button DOM
    const distById = new Map(allPorts.map((p) => [p.id, Math.round(p.distance)]));
    el.querySelectorAll<HTMLElement>('.sea-route-port-row').forEach((row) => {
      const id = Number(row.dataset.portId ?? -1);
      const ds = row.querySelector<HTMLElement>('[data-pr-dist]');
      if (ds) {
        const t = `${distById.get(id) ?? 0}`;
        if (ds.textContent !== t) ds.textContent = t;
      }
    });
    return el;
  }

  private buildBattleHud(snap: ModelSnapshot): HTMLElement {
    const b = snap.battle!;
    let allyShips = 0, allyCrew = 0, enemyShips = 0, enemyCrew = 0;
    for (const fl of b.fleets) {
      if (fl.isEnemy) { enemyShips += fl.aliveCount; enemyCrew += fl.totalCrew; }
      else { allyShips += fl.aliveCount; allyCrew += fl.totalCrew; }
    }
    const key = `battleHud|${allyShips}|${allyCrew}|${enemyShips}|${enemyCrew}`;
    return this.section('battleHud', key, () => {
      const bar = document.createElement('div');
      bar.id = 'battle-hud-bar';
      bar.dataset.secId = 'battleHud';
      bar.className = 'brass-panel';
      bar.innerHTML = `
        <span class="btl-ally">我方艦隊 <strong>${allyShips}</strong> 艦 · 水手 <strong>${allyCrew}</strong></span>
        <span class="btl-vs">VS</span>
        <span class="btl-enemy">敵方艦隊 <strong>${enemyShips}</strong> 艦 · 水手 <strong>${enemyCrew}</strong></span>
        <span class="btl-legend">
          <span class="lg-dot move"></span>移動
          <span class="lg-dot cannon"></span>砲擊
          <span class="lg-dot melee"></span>接舷
        </span>
      `;
      return bar;
    });
  }

  private buildBattlePrompt(snap: ModelSnapshot): HTMLElement {
    const b = snap.battle!;
    const key = `battlePrompt|${b.selectingGrid}`;
    return this.section('battlePrompt', key, () => {
      const box = document.createElement('div');
      box.id = 'battle-prompt';
      box.dataset.secId = 'battlePrompt';
      box.className = 'brass-panel';
      box.style.pointerEvents = 'auto';
      const txtEl = document.createElement('span');
      txtEl.className = 'btl-prompt-text';
      txtEl.onclick = () => { void this.input.advanceDialogue(); };
      box.appendChild(txtEl);

      const actions = document.createElement('span');
      actions.className = 'btl-prompt-actions';
      if (b.selectingGrid) {
        const coord = document.createElement('span');
        coord.className = 'btl-prompt-hint btl-prompt-coord';
        const ok = document.createElement('button');
        ok.className = 'btl-action-btn ok';
        ok.id = 'battle-confirm-enter';
        ok.textContent = '確認 Enter';
        ok.onclick = () => { void this.input.tapKey(Key.ENTER, 85); };
        const cancel = document.createElement('button');
        cancel.className = 'btl-action-btn';
        cancel.id = 'battle-cancel-esc';
        cancel.textContent = '取消 ESC';
        cancel.onclick = () => { void this.input.cancel(); };
        actions.append(coord, ok, cancel);
      } else {
        const hint = document.createElement('span');
        hint.className = 'btl-prompt-hint';
        hint.textContent = 'Enter 推進 / Tab 總覽';
        hint.onclick = () => { void this.input.advanceDialogue(); };
        actions.appendChild(hint);
      }
      box.appendChild(actions);
      this.updateBattlePromptLive(snap, box);
      return box;
    });
  }

  private updateBattlePromptLive(snap: ModelSnapshot, root?: HTMLElement): void {
    const b = snap.battle;
    const box = root ?? this.contentEl.querySelector<HTMLElement>('#battle-prompt');
    if (!b || !box) return;
    const text = b.promptText
      || (b.selectingGrid ? '請以方向鍵選擇高亮格，Enter 確認，ESC 取消。' : snap.menu.open ? '請選擇海戰指令。' : '海戰進行中……');
    const txtEl = box.querySelector<HTMLElement>('.btl-prompt-text');
    if (txtEl && txtEl.textContent !== text) txtEl.textContent = text;
    const coord = box.querySelector<HTMLElement>('.btl-prompt-coord');
    if (coord) {
      const ct = `(${b.cursorCol},${b.cursorRow})`;
      if (coord.textContent !== ct) coord.textContent = ct;
    }
  }

  private buildDuelHud(snap: ModelSnapshot): HTMLElement {
    const d = snap.duel!;
    const key = JSON.stringify([
      'duelHud', d.playerName, d.enemyName, d.playerWeapon, d.playerArmor, d.enemyWeapon, d.enemyArmor,
      d.playerHp, d.enemyHp, d.lastDmgPlayer, d.lastDmgEnemy, d.isPlayerAttacking, d.finished,
    ]);
    return this.section('duelHud', key, () => {
      const pPort = resolvePortraitAsset(Math.max(0, d.playerCharId), this.portraitMode, '', d.isPlayerAttacking);
      const ePort = d.enemyCharId >= 0
        ? resolvePortraitAsset(d.enemyCharId, this.portraitMode, '', !d.isPlayerAttacking)
        : { src: '../assets/renaissance/portraits/kao_24.webp', isDos: false, isOil: true };

      const bar = document.createElement('div');
      bar.id = 'duel-vs-bar';
      bar.dataset.secId = 'duelHud';
      bar.className = 'brass-panel';
      const pPct = Math.max(0, Math.min(100, Math.round((d.playerHp / 200) * 100)));
      const ePct = Math.max(0, Math.min(100, Math.round((d.enemyHp / 200) * 100)));
      const phaseTxt = d.finished ? '勝負已分' : d.isPlayerAttacking ? '進攻回合' : '防禦回合';
      const phaseCls = d.finished ? 'done' : d.isPlayerAttacking ? 'atk' : 'def';

      const pGear = [d.playerWeapon, d.playerArmor].filter(Boolean).join(' / ');
      const eGear = [d.enemyWeapon, d.enemyArmor].filter(Boolean).join(' / ');
      const pDmgHtml = d.lastDmgPlayer > 0 ? `<span class="duel-dmg-pill">-${d.lastDmgPlayer}</span>` : '';
      const eDmgHtml = d.lastDmgEnemy > 0 ? `<span class="duel-dmg-pill">-${d.lastDmgEnemy}</span>` : '';

      bar.innerHTML = `
        <div class="duel-side player">
          <img class="duel-avatar${pPort.isOil ? ' oil' : ''}" src="${pPort.src}" alt="${escHtml(d.playerName)}" />
          <div class="duel-meta">
            <div class="duel-name-row"><span class="duel-name">${escHtml(d.playerName)}</span><span class="duel-hp-num" data-hp="p">${pDmgHtml}${d.playerHp} / 200</span></div>
            <div class="duel-hp-track"><div class="duel-hp-fill player" style="width:${pPct}%"></div></div>
            ${pGear ? `<div class="duel-gear-row">${escHtml(pGear)}</div>` : ''}
          </div>
        </div>
        <div class="duel-phase-pill ${phaseCls}">${phaseTxt}</div>
        <div class="duel-side enemy">
          <div class="duel-meta right">
            <div class="duel-name-row"><span class="duel-hp-num" data-hp="e">${d.enemyHp} / 200${eDmgHtml}</span><span class="duel-name">${escHtml(d.enemyName)}</span></div>
            <div class="duel-hp-track"><div class="duel-hp-fill enemy" style="width:${ePct}%"></div></div>
            ${eGear ? `<div class="duel-gear-row right">${escHtml(eGear)}</div>` : ''}
          </div>
          <img class="duel-avatar${ePort.isOil ? ' oil' : ''}" src="${ePort.src}" alt="${escHtml(d.enemyName)}" />
        </div>
      `;
      return bar;
    });
  }

  private buildDuelFooter(snap: ModelSnapshot): HTMLElement {
    const wrap = this.section('duelFooterWrap', 'duelFooterWrap', () => {
      const el = document.createElement('div');
      el.id = 'duel-footer';
      el.dataset.secId = 'duelFooter';
      el.style.pointerEvents = 'auto';
      const host = document.createElement('div');
      host.className = 'duel-deck-host';
      const log = document.createElement('div');
      log.id = 'duel-log';
      log.className = 'brass-panel';
      log.onclick = () => { void this.input.advanceDialogue(); };
      const lt = document.createElement('span');
      lt.className = 'duel-log-text';
      const lh = document.createElement('span');
      lh.className = 'duel-log-hint';
      lh.textContent = '點擊 / Enter 推進';
      log.append(lt, lh);
      el.append(host, log);
      return el;
    });

    const host = wrap.querySelector<HTMLElement>('.duel-deck-host')!;
    let deck: HTMLElement | null = null;
    if (snap.menu.open && this.isRenderableMenu(snap) && snap.menu.items.length > 0 && snap.menu.kind !== 'yesno') {
      const key = JSON.stringify(['duelDeck', snap.menu.items, snap.menu.count]);
      const dEl = this.section('duelDeck', key, () => {
        const deckEl = document.createElement('div');
        deckEl.id = 'duel-move-deck';
        const expectedCount = snap.menu.count;
        snap.menu.items.forEach((txt, idx) => {
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'duel-move-card';
          card.dataset.duelIdx = String(idx);
          card.innerHTML = `<span class="duel-move-key">${idx + 1}</span><span class="duel-move-label">${escHtml(compactMenuLabel(txt))}</span>`;
          card.onclick = () => { void this.input.selectMenuItem(idx, expectedCount); };
          deckEl.appendChild(card);
        });
        return deckEl;
      });
      dEl.querySelectorAll<HTMLButtonElement>('.duel-move-card').forEach((card, idx) => {
        card.classList.toggle('selected', idx === snap.menu.cursor);
        card.classList.toggle('atk', !!snap.duel?.isPlayerAttacking);
        card.classList.toggle('def', !snap.duel?.isPlayerAttacking);
        card.disabled = (snap.menu.disabledMask & (1 << idx)) !== 0;
      });
      deck = dEl;
    }
    if (deck) {
      if (host.firstElementChild !== deck || host.childElementCount !== 1) host.replaceChildren(deck);
    } else if (host.childElementCount > 0) {
      host.replaceChildren();
    }

    const d = snap.duel;
    const log = wrap.querySelector<HTMLElement>('#duel-log')!;
    const lt = log.querySelector<HTMLElement>('.duel-log-text')!;
    const text = d && d.logLines.length > 0 ? d.logLines.join(' · ') : (snap.menu.open ? '請選擇本回合招式' : '單挑進行中……');
    if (lt.textContent !== text) lt.textContent = text;
    return wrap;
  }
}

function markerLabelOf(marker: HTMLElement | null): HTMLElement | null {
  return marker ? (marker.querySelector('.tpm-label') as HTMLElement | null) : null;
}

function isTownMenu(snap: ModelSnapshot): boolean {
  return snap.scene === 'command_menu' || snap.scene === 'system_menu' || snap.scene === 'info_menu' || snap.scene === 'fleet_menu'
    || (snap.menu.open && snap.menu.items.length > 0 && snap.menu.count !== 2);
}
