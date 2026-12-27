/**
 * 1280x720 crisp UI overlay for the remaster presentation layer.
 * Renders from ModelSnapshot only (zero game rules, zero guest writes).
 *
 * Click reliability: button-bearing sections are cached as persistent DOM nodes and
 * updated in place (only classes, textContent, disabled flags are mutated on cursor
 * movement). We never wipe innerHTML on timer/blink ticks.
 */
import { Key } from '../kernel/boot';
import { resolvePortraitAsset, OIL_CATALOG, sceneColorUrl, shipCardImageUrl, discoveryInfo, END_THEATER_SLIDES, doorIconImageUrl, keeperImageUrlForBlock, supplyIconImageUrl, goodsIconImageUrl, GOODS_ICON_NAMES } from './assets';
import type { ActiveRoute } from './autoWalk';
import type { InputGate } from './inputGate';
import type { SeaCruiseState } from './seaPilot';
import type { QuickSupplySnapshot } from './quickSupply';
import type { WindSample } from './seaRenaissanceRenderer';
import type { TradeRunner } from './tradeRunner';
import { MARKET_CAT_NAMES } from './marketIntel';
import type { SaveRunner } from './saveRunner';
import type { SaveBackups, BackupListItem } from './saveBackups';
import type { DialogueHistory } from './dialogueHistory';
import { formatJournalTextHtml } from './dialogueHistory';
import {
  CULTURE_NAMES,
  NATIONALITIES,
  SKILL_LABELS,
  SKILL_TITLES,
  STAT_LABELS,
  doorHoursText,
  compactMenuLabel,
  cultureAccentColor,
  facilityLabel,
  type ModelSnapshot,
  type PortraitState,
  type TownDoor,
} from './model';

export type DrawerTab = 'fleet' | 'party' | 'port';

/** Write HUD row innerHTML only when its markup actually changed (no interactive buttons inside HUD text rows). */
function updateHudRowHtml(el: HTMLElement, parts: string[]): void {
  const html = parts.filter(Boolean).join('<span class="sea-dot">·</span>');
  if (el.dataset.hudHtml !== html) {
    el.dataset.hudHtml = html;
    el.innerHTML = html;
  }
}

export interface OverlayCallbacks {
  onQuickNavDoor: (door: TownDoor) => void;
  onStartHeroDirect?: (heroIndex: number) => void;
  onQuickSupplyRun?: (pct: number, scope: 'all' | 'flagship') => void;
  onQuickSupplyCancel?: () => void;
  onOpenSeaMap?: () => void;
  onToggleCruiseWeatherSkip?: () => void;
  onSupplyColumnFill?: (kind: 'ammo' | 'lumber') => void;
  onInfoViewerRowSelect?: (absIndex: number) => void;
  onSupplyEsc?: () => void;
  onSupplyCell?: (cellIdx: number) => void;
  onSupplyMode?: (mode: number) => void;
  onCancelAutoWalk: () => void;
  onUseDosNameGrid?: (allow: boolean) => void;
  onToggleTouchPad?: () => void;
  onTogglePowerMode?: () => void;
  sampleWind?: (wx: number, wy: number) => WindSample;
  onStartSeaCruise?: (portId: number) => void;
  onPauseSeaCruise?: (pause: boolean) => void;
  onCancelSeaCruise?: () => void;
  getDiscoveredPortsForSea?: () => Array<{ id: number; name: string; x: number; y: number; cultureRegion: number; distance: number }>;
  onEndingSlideStep?: (delta: number) => void;
  onReturnToTitle?: () => void;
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
  city_aden: { 0: { leftPct: 56, topPct: 54, label: '市集' }, 1: { leftPct: 28, topPct: 46, label: '酒館' }, 2: { leftPct: 23, topPct: 60, label: '造船廠' }, 3: { leftPct: 23, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 30, label: '旅店' }, 5: { leftPct: 80, topPct: 13, label: '皇宮' }, 6: { leftPct: 44, topPct: 43, label: '事務所' }, 7: { leftPct: 37, topPct: 32, label: '民宅' }, 8: { leftPct: 78, topPct: 50, label: '銀行' }, 9: { leftPct: 90, topPct: 63, label: '商店' }, 10: { leftPct: 18, topPct: 26, label: '教會' }, 11: { leftPct: 28, topPct: 24, label: '占卜師' } },
  city_amsterdam: { 0: { leftPct: 56, topPct: 62, label: '市集' }, 1: { leftPct: 30, topPct: 36, label: '酒館' }, 2: { leftPct: 15, topPct: 50, label: '造船廠' }, 3: { leftPct: 28, topPct: 63, label: '港灣碼頭' }, 4: { leftPct: 60, topPct: 30, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' }, 6: { leftPct: 52, topPct: 45, label: '事務所' }, 7: { leftPct: 52, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 43, label: '銀行' }, 9: { leftPct: 86, topPct: 76, label: '商店' }, 10: { leftPct: 38, topPct: 16, label: '教會' }, 11: { leftPct: 25, topPct: 18, label: '占卜師' } },
  city_antwerp: { 0: { leftPct: 55, topPct: 47, label: '市集' }, 1: { leftPct: 22, topPct: 36, label: '酒館' }, 2: { leftPct: 23, topPct: 60, label: '造船廠' }, 3: { leftPct: 28, topPct: 76, label: '港灣碼頭' }, 4: { leftPct: 42, topPct: 44, label: '旅店' }, 5: { leftPct: 44, topPct: 16, label: '皇宮' }, 6: { leftPct: 80, topPct: 20, label: '事務所' }, 7: { leftPct: 64, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 38, label: '銀行' }, 9: { leftPct: 80, topPct: 56, label: '商店' }, 10: { leftPct: 14, topPct: 16, label: '教會' }, 11: { leftPct: 70, topPct: 64, label: '占卜師' } },
  city_athens: { 0: { leftPct: 44, topPct: 56, label: '市集' }, 1: { leftPct: 23, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 85, label: '造船廠' }, 3: { leftPct: 40, topPct: 76, label: '港灣碼頭' }, 4: { leftPct: 62, topPct: 44, label: '旅店' }, 5: { leftPct: 74, topPct: 20, label: '皇宮' }, 6: { leftPct: 74, topPct: 60, label: '事務所' }, 7: { leftPct: 52, topPct: 38, label: '民宅' }, 8: { leftPct: 32, topPct: 46, label: '銀行' }, 9: { leftPct: 54, topPct: 68, label: '商店' }, 10: { leftPct: 14, topPct: 26, label: '教會' }, 11: { leftPct: 34, topPct: 22, label: '占卜師' } },
  city_barcelona: { 0: { leftPct: 65, topPct: 65, label: '市集' }, 1: { leftPct: 53, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' }, 3: { leftPct: 30, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 32, topPct: 35, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' }, 6: { leftPct: 40, topPct: 47, label: '事務所' }, 7: { leftPct: 64, topPct: 25, label: '民宅' }, 8: { leftPct: 80, topPct: 52, label: '銀行' }, 9: { leftPct: 91, topPct: 83, label: '商店' }, 10: { leftPct: 12, topPct: 18, label: '教會' }, 11: { leftPct: 39, topPct: 25, label: '占卜師' } },
  city_basra: { 0: { leftPct: 68, topPct: 56, label: '市集' }, 1: { leftPct: 24, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 58, label: '造船廠' }, 3: { leftPct: 30, topPct: 76, label: '港灣碼頭' }, 4: { leftPct: 63, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 18, label: '皇宮' }, 6: { leftPct: 44, topPct: 47, label: '事務所' }, 7: { leftPct: 44, topPct: 30, label: '民宅' }, 8: { leftPct: 80, topPct: 50, label: '銀行' }, 9: { leftPct: 88, topPct: 80, label: '商店' }, 10: { leftPct: 12, topPct: 14, label: '教會' }, 11: { leftPct: 30, topPct: 20, label: '占卜師' } },
  city_genoa: { 0: { leftPct: 48, topPct: 58, label: '市集' }, 1: { leftPct: 72, topPct: 45, label: '酒館' }, 2: { leftPct: 26, topPct: 62, label: '造船廠' }, 3: { leftPct: 23, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 68, topPct: 33, label: '旅店' }, 5: { leftPct: 80, topPct: 14, label: '皇宮' }, 6: { leftPct: 22, topPct: 48, label: '事務所' }, 7: { leftPct: 56, topPct: 25, label: '民宅' }, 8: { leftPct: 80, topPct: 44, label: '銀行' }, 9: { leftPct: 85, topPct: 76, label: '商店' }, 10: { leftPct: 10, topPct: 26, label: '教會' }, 11: { leftPct: 40, topPct: 22, label: '占卜師' } },
  city_goa: { 0: { leftPct: 60, topPct: 58, label: '市集' }, 1: { leftPct: 24, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' }, 3: { leftPct: 48, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 66, topPct: 36, label: '旅店' }, 5: { leftPct: 78, topPct: 14, label: '皇宮' }, 6: { leftPct: 42, topPct: 47, label: '事務所' }, 7: { leftPct: 50, topPct: 28, label: '民宅' }, 8: { leftPct: 80, topPct: 42, label: '銀行' }, 9: { leftPct: 86, topPct: 76, label: '商店' }, 10: { leftPct: 20, topPct: 25, label: '教會' }, 11: { leftPct: 38, topPct: 20, label: '占卜師' } },
  city_hamburg: { 0: { leftPct: 55, topPct: 52, label: '市集' }, 1: { leftPct: 20, topPct: 40, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' }, 3: { leftPct: 38, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 44, topPct: 42, label: '旅店' }, 5: { leftPct: 80, topPct: 14, label: '皇宮' }, 6: { leftPct: 48, topPct: 24, label: '事務所' }, 7: { leftPct: 65, topPct: 25, label: '民宅' }, 8: { leftPct: 80, topPct: 44, label: '銀行' }, 9: { leftPct: 92, topPct: 78, label: '商店' }, 10: { leftPct: 25, topPct: 16, label: '教會' }, 11: { leftPct: 40, topPct: 22, label: '占卜師' } },
  city_havana: { 0: { leftPct: 70, topPct: 64, label: '市集' }, 1: { leftPct: 56, topPct: 50, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' }, 3: { leftPct: 30, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 50, topPct: 38, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' }, 6: { leftPct: 18, topPct: 44, label: '事務所' }, 7: { leftPct: 36, topPct: 28, label: '民宅' }, 8: { leftPct: 80, topPct: 48, label: '銀行' }, 9: { leftPct: 90, topPct: 78, label: '商店' }, 10: { leftPct: 20, topPct: 24, label: '教會' }, 11: { leftPct: 72, topPct: 14, label: '占卜師' } },
  city_macau: { 0: { leftPct: 56, topPct: 66, label: '市集' }, 1: { leftPct: 30, topPct: 48, label: '酒館' }, 2: { leftPct: 12, topPct: 54, label: '造船廠' }, 3: { leftPct: 30, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 65, topPct: 48, label: '旅店' }, 5: { leftPct: 80, topPct: 20, label: '皇宮' }, 6: { leftPct: 68, topPct: 24, label: '事務所' }, 7: { leftPct: 62, topPct: 20, label: '民宅' }, 8: { leftPct: 80, topPct: 50, label: '銀行' }, 9: { leftPct: 88, topPct: 78, label: '商店' }, 10: { leftPct: 16, topPct: 24, label: '教會' }, 11: { leftPct: 43, topPct: 25, label: '占卜師' } },
  city_malacca: { 0: { leftPct: 44, topPct: 54, label: '市集' }, 1: { leftPct: 28, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 81, label: '造船廠' }, 3: { leftPct: 42, topPct: 72, label: '港灣碼頭' }, 4: { leftPct: 46, topPct: 40, label: '旅店' }, 5: { leftPct: 66, topPct: 26, label: '皇宮' }, 6: { leftPct: 66, topPct: 50, label: '事務所' }, 7: { leftPct: 58, topPct: 38, label: '民宅' }, 8: { leftPct: 22, topPct: 42, label: '銀行' }, 9: { leftPct: 58, topPct: 62, label: '商店' }, 10: { leftPct: 14, topPct: 26, label: '教會' }, 11: { leftPct: 30, topPct: 24, label: '占卜師' } },
  city_marseille: { 0: { leftPct: 60, topPct: 56, label: '市集' }, 1: { leftPct: 24, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 64, label: '造船廠' }, 3: { leftPct: 23, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 40, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 12, label: '皇宮' }, 6: { leftPct: 42, topPct: 47, label: '事務所' }, 7: { leftPct: 62, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 46, label: '銀行' }, 9: { leftPct: 90, topPct: 78, label: '商店' }, 10: { leftPct: 16, topPct: 24, label: '教會' }, 11: { leftPct: 28, topPct: 28, label: '占卜師' } },
  city_naples: { 0: { leftPct: 64, topPct: 62, label: '市集' }, 1: { leftPct: 50, topPct: 52, label: '酒館' }, 2: { leftPct: 23, topPct: 66, label: '造船廠' }, 3: { leftPct: 32, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 32, topPct: 38, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' }, 6: { leftPct: 24, topPct: 48, label: '事務所' }, 7: { leftPct: 62, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 50, label: '銀行' }, 9: { leftPct: 88, topPct: 82, label: '商店' }, 10: { leftPct: 16, topPct: 24, label: '教會' }, 11: { leftPct: 40, topPct: 20, label: '占卜師' } },
  city_quanzhou: { 0: { leftPct: 60, topPct: 60, label: '市集' }, 1: { leftPct: 76, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' }, 3: { leftPct: 32, topPct: 76, label: '港灣碼頭' }, 4: { leftPct: 38, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 14, label: '皇宮' }, 6: { leftPct: 52, topPct: 42, label: '事務所' }, 7: { leftPct: 56, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 58, label: '銀行' }, 9: { leftPct: 92, topPct: 82, label: '商店' }, 10: { leftPct: 24, topPct: 18, label: '教會' }, 11: { leftPct: 33, topPct: 24, label: '占卜師' } },
  city_santodomingo: { 0: { leftPct: 58, topPct: 58, label: '市集' }, 1: { leftPct: 20, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' }, 3: { leftPct: 23, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 54, topPct: 34, label: '旅店' }, 5: { leftPct: 78, topPct: 20, label: '皇宮' }, 6: { leftPct: 42, topPct: 46, label: '事務所' }, 7: { leftPct: 34, topPct: 30, label: '民宅' }, 8: { leftPct: 80, topPct: 62, label: '銀行' }, 9: { leftPct: 68, topPct: 84, label: '商店' }, 10: { leftPct: 14, topPct: 24, label: '教會' }, 11: { leftPct: 32, topPct: 18, label: '占卜師' } },
  city_seville: { 0: { leftPct: 62, topPct: 64, label: '市集' }, 1: { leftPct: 18, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' }, 3: { leftPct: 28, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 70, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 22, label: '皇宮' }, 6: { leftPct: 40, topPct: 42, label: '事務所' }, 7: { leftPct: 56, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 52, label: '銀行' }, 9: { leftPct: 90, topPct: 84, label: '商店' }, 10: { leftPct: 14, topPct: 26, label: '教會' }, 11: { leftPct: 27, topPct: 19, label: '占卜師' } },
  region_0_med_a: { 0: { leftPct: 72, topPct: 60, label: '市集' }, 1: { leftPct: 36, topPct: 32, label: '酒館' }, 2: { leftPct: 23, topPct: 62, label: '造船廠' }, 3: { leftPct: 26, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 78, topPct: 32, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' }, 6: { leftPct: 58, topPct: 42, label: '事務所' }, 7: { leftPct: 62, topPct: 22, label: '民宅' }, 8: { leftPct: 80, topPct: 56, label: '銀行' }, 9: { leftPct: 86, topPct: 84, label: '商店' }, 10: { leftPct: 20, topPct: 16, label: '教會' }, 11: { leftPct: 6, topPct: 20, label: '占卜師' } },
  region_0_north: { 0: { leftPct: 68, topPct: 68, label: '市集' }, 1: { leftPct: 20, topPct: 56, label: '酒館' }, 2: { leftPct: 23, topPct: 72, label: '造船廠' }, 3: { leftPct: 26, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 32, topPct: 46, label: '旅店' }, 5: { leftPct: 80, topPct: 20, label: '皇宮' }, 6: { leftPct: 52, topPct: 52, label: '事務所' }, 7: { leftPct: 54, topPct: 34, label: '民宅' }, 8: { leftPct: 80, topPct: 46, label: '銀行' }, 9: { leftPct: 92, topPct: 86, label: '商店' }, 10: { leftPct: 22, topPct: 20, label: '教會' }, 11: { leftPct: 44, topPct: 22, label: '占卜師' } },
  region_1_mideast_a: { 0: { leftPct: 62, topPct: 62, label: '市集' }, 1: { leftPct: 42, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 64, label: '造船廠' }, 3: { leftPct: 30, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 72, topPct: 36, label: '旅店' }, 5: { leftPct: 80, topPct: 22, label: '皇宮' }, 6: { leftPct: 24, topPct: 52, label: '事務所' }, 7: { leftPct: 56, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 52, label: '銀行' }, 9: { leftPct: 88, topPct: 84, label: '商店' }, 10: { leftPct: 18, topPct: 28, label: '教會' }, 11: { leftPct: 36, topPct: 22, label: '占卜師' } },
  region_1_mideast_b: { 0: { leftPct: 66, topPct: 56, label: '市集' }, 1: { leftPct: 34, topPct: 40, label: '酒館' }, 2: { leftPct: 23, topPct: 64, label: '造船廠' }, 3: { leftPct: 30, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 66, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' }, 6: { leftPct: 46, topPct: 48, label: '事務所' }, 7: { leftPct: 50, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 46, label: '銀行' }, 9: { leftPct: 88, topPct: 72, label: '商店' }, 10: { leftPct: 18, topPct: 22, label: '教會' }, 11: { leftPct: 6, topPct: 24, label: '占卜師' } },
  region_2_africa_a: { 0: { leftPct: 80, topPct: 56, label: '市集' }, 1: { leftPct: 36, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' }, 3: { leftPct: 30, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 70, topPct: 36, label: '旅店' }, 5: { leftPct: 62, topPct: 24, label: '皇宮' }, 6: { leftPct: 64, topPct: 56, label: '事務所' }, 7: { leftPct: 50, topPct: 38, label: '民宅' }, 8: { leftPct: 92, topPct: 72, label: '銀行' }, 9: { leftPct: 90, topPct: 88, label: '商店' }, 10: { leftPct: 34, topPct: 24, label: '教會' }, 11: { leftPct: 20, topPct: 33, label: '占卜師' } },
  region_2_africa_b: { 0: { leftPct: 70, topPct: 60, label: '市集' }, 1: { leftPct: 14, topPct: 50, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' }, 3: { leftPct: 32, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 30, topPct: 44, label: '旅店' }, 5: { leftPct: 80, topPct: 18, label: '皇宮' }, 6: { leftPct: 48, topPct: 50, label: '事務所' }, 7: { leftPct: 62, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 54, label: '銀行' }, 9: { leftPct: 86, topPct: 86, label: '商店' }, 10: { leftPct: 24, topPct: 24, label: '教會' }, 11: { leftPct: 38, topPct: 26, label: '占卜師' } },
  region_3_india_a: { 0: { leftPct: 46, topPct: 62, label: '市集' }, 1: { leftPct: 28, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' }, 3: { leftPct: 34, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 36, label: '旅店' }, 5: { leftPct: 80, topPct: 22, label: '皇宮' }, 6: { leftPct: 66, topPct: 48, label: '事務所' }, 7: { leftPct: 64, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 56, label: '銀行' }, 9: { leftPct: 88, topPct: 78, label: '商店' }, 10: { leftPct: 18, topPct: 22, label: '教會' }, 11: { leftPct: 36, topPct: 20, label: '占卜師' } },
  region_3_india_b: { 0: { leftPct: 78, topPct: 54, label: '市集' }, 1: { leftPct: 18, topPct: 52, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' }, 3: { leftPct: 32, topPct: 84, label: '港灣碼頭' }, 4: { leftPct: 80, topPct: 34, label: '旅店' }, 5: { leftPct: 80, topPct: 18, label: '皇宮' }, 6: { leftPct: 42, topPct: 52, label: '事務所' }, 7: { leftPct: 46, topPct: 28, label: '民宅' }, 8: { leftPct: 80, topPct: 44, label: '銀行' }, 9: { leftPct: 84, topPct: 86, label: '商店' }, 10: { leftPct: 22, topPct: 24, label: '教會' }, 11: { leftPct: 62, topPct: 24, label: '占卜師' } },
  region_4_seasia_a: { 0: { leftPct: 62, topPct: 60, label: '市集' }, 1: { leftPct: 72, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 64, label: '造船廠' }, 3: { leftPct: 30, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 48, label: '旅店' }, 5: { leftPct: 78, topPct: 24, label: '皇宮' }, 6: { leftPct: 26, topPct: 48, label: '事務所' }, 7: { leftPct: 60, topPct: 34, label: '民宅' }, 8: { leftPct: 80, topPct: 56, label: '銀行' }, 9: { leftPct: 86, topPct: 80, label: '商店' }, 10: { leftPct: 24, topPct: 22, label: '教會' }, 11: { leftPct: 42, topPct: 24, label: '占卜師' } },
  region_5_eastasia_a: { 0: { leftPct: 68, topPct: 62, label: '市集' }, 1: { leftPct: 32, topPct: 44, label: '酒館' }, 2: { leftPct: 23, topPct: 68, label: '造船廠' }, 3: { leftPct: 30, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 44, label: '旅店' }, 5: { leftPct: 80, topPct: 18, label: '皇宮' }, 6: { leftPct: 20, topPct: 56, label: '事務所' }, 7: { leftPct: 64, topPct: 24, label: '民宅' }, 8: { leftPct: 80, topPct: 58, label: '銀行' }, 9: { leftPct: 92, topPct: 80, label: '商店' }, 10: { leftPct: 18, topPct: 22, label: '教會' }, 11: { leftPct: 38, topPct: 16, label: '占卜師' } },
  region_6_newworld_a: { 0: { leftPct: 62, topPct: 58, label: '市集' }, 1: { leftPct: 18, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 66, label: '造船廠' }, 3: { leftPct: 30, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 60, topPct: 32, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' }, 6: { leftPct: 42, topPct: 50, label: '事務所' }, 7: { leftPct: 42, topPct: 28, label: '民宅' }, 8: { leftPct: 80, topPct: 50, label: '銀行' }, 9: { leftPct: 82, topPct: 86, label: '商店' }, 10: { leftPct: 18, topPct: 14, label: '教會' }, 11: { leftPct: 38, topPct: 22, label: '占卜師' } },
  region_6_newworld_b: { 0: { leftPct: 68, topPct: 60, label: '市集' }, 1: { leftPct: 16, topPct: 48, label: '酒館' }, 2: { leftPct: 23, topPct: 66, label: '造船廠' }, 3: { leftPct: 30, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 40, topPct: 36, label: '旅店' }, 5: { leftPct: 80, topPct: 16, label: '皇宮' }, 6: { leftPct: 44, topPct: 52, label: '事務所' }, 7: { leftPct: 56, topPct: 26, label: '民宅' }, 8: { leftPct: 80, topPct: 52, label: '銀行' }, 9: { leftPct: 86, topPct: 84, label: '商店' }, 10: { leftPct: 28, topPct: 22, label: '教會' }, 11: { leftPct: 18, topPct: 24, label: '占卜師' } },
  supply_village_arid: { 0: { leftPct: 38, topPct: 68, label: '市集' }, 1: { leftPct: 23, topPct: 66, label: '酒館' }, 2: { leftPct: 23, topPct: 78, label: '造船廠' }, 3: { leftPct: 28, topPct: 82, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 50, label: '旅店' }, 5: { leftPct: 56, topPct: 42, label: '皇宮' }, 6: { leftPct: 72, topPct: 56, label: '事務所' }, 7: { leftPct: 62, topPct: 72, label: '民宅' }, 8: { leftPct: 44, topPct: 44, label: '銀行' }, 9: { leftPct: 62, topPct: 62, label: '商店' }, 10: { leftPct: 62, topPct: 46, label: '教會' }, 11: { leftPct: 28, topPct: 44, label: '占卜師' } },
  supply_village_east: { 0: { leftPct: 32, topPct: 68, label: '市集' }, 1: { leftPct: 42, topPct: 50, label: '酒館' }, 2: { leftPct: 23, topPct: 72, label: '造船廠' }, 3: { leftPct: 24, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 28, topPct: 50, label: '旅店' }, 5: { leftPct: 52, topPct: 34, label: '皇宮' }, 6: { leftPct: 64, topPct: 42, label: '事務所' }, 7: { leftPct: 80, topPct: 50, label: '民宅' }, 8: { leftPct: 72, topPct: 66, label: '銀行' }, 9: { leftPct: 86, topPct: 78, label: '商店' }, 10: { leftPct: 80, topPct: 56, label: '教會' }, 11: { leftPct: 12, topPct: 50, label: '占卜師' } },
  supply_village_newworld: { 0: { leftPct: 42, topPct: 64, label: '市集' }, 1: { leftPct: 48, topPct: 46, label: '酒館' }, 2: { leftPct: 24, topPct: 66, label: '造船廠' }, 3: { leftPct: 36, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 58, topPct: 56, label: '旅店' }, 5: { leftPct: 76, topPct: 24, label: '皇宮' }, 6: { leftPct: 68, topPct: 46, label: '事務所' }, 7: { leftPct: 62, topPct: 80, label: '民宅' }, 8: { leftPct: 72, topPct: 64, label: '銀行' }, 9: { leftPct: 50, topPct: 68, label: '商店' }, 10: { leftPct: 46, topPct: 38, label: '教會' }, 11: { leftPct: 80, topPct: 48, label: '占卜師' } },
  supply_village_west: { 0: { leftPct: 52, topPct: 66, label: '市集' }, 1: { leftPct: 32, topPct: 48, label: '酒館' }, 2: { leftPct: 24, topPct: 70, label: '造船廠' }, 3: { leftPct: 40, topPct: 80, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 56, label: '旅店' }, 5: { leftPct: 80, topPct: 14, label: '皇宮' }, 6: { leftPct: 42, topPct: 52, label: '事務所' }, 7: { leftPct: 66, topPct: 58, label: '民宅' }, 8: { leftPct: 44, topPct: 44, label: '銀行' }, 9: { leftPct: 62, topPct: 68, label: '商店' }, 10: { leftPct: 70, topPct: 42, label: '教會' }, 11: { leftPct: 22, topPct: 38, label: '占卜師' } },
  city_algiers: { 0: { leftPct: 48, topPct: 42, label: '市集' }, 1: { leftPct: 35, topPct: 45, label: '酒館' }, 2: { leftPct: 26, topPct: 59, label: '造船廠' }, 3: { leftPct: 46, topPct: 53, label: '港灣碼頭' }, 4: { leftPct: 33, topPct: 33, label: '旅店' }, 5: { leftPct: 44, topPct: 17, label: '皇宮' }, 6: { leftPct: 64, topPct: 48, label: '事務所' }, 7: { leftPct: 27, topPct: 22, label: '民宅' }, 8: { leftPct: 64, topPct: 32, label: '銀行' }, 9: { leftPct: 58, topPct: 40, label: '商店' }, 10: { leftPct: 19, topPct: 32, label: '教會' }, 11: { leftPct: 11, topPct: 44, label: '占卜師' } },
  city_tunis: { 0: { leftPct: 50, topPct: 48, label: '市集' }, 1: { leftPct: 24, topPct: 36, label: '酒館' }, 2: { leftPct: 40, topPct: 62, label: '造船廠' }, 3: { leftPct: 55, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 40, topPct: 38, label: '旅店' }, 5: { leftPct: 30, topPct: 52, label: '皇宮' }, 6: { leftPct: 65, topPct: 48, label: '事務所' }, 7: { leftPct: 22, topPct: 22, label: '民宅' }, 8: { leftPct: 58, topPct: 40, label: '銀行' }, 9: { leftPct: 50, topPct: 58, label: '商店' }, 10: { leftPct: 34, topPct: 25, label: '教會' }, 11: { leftPct: 66, topPct: 26, label: '占卜師' } },
  city_valencia: { 0: { leftPct: 38, topPct: 48, label: '市集' }, 1: { leftPct: 44, topPct: 62, label: '酒館' }, 2: { leftPct: 46, topPct: 71, label: '造船廠' }, 3: { leftPct: 60, topPct: 64, label: '港灣碼頭' }, 4: { leftPct: 26, topPct: 42, label: '旅店' }, 5: { leftPct: 62, topPct: 30, label: '皇宮' }, 6: { leftPct: 58, topPct: 44, label: '事務所' }, 7: { leftPct: 40, topPct: 28, label: '民宅' }, 8: { leftPct: 52, topPct: 52, label: '銀行' }, 9: { leftPct: 30, topPct: 56, label: '商店' }, 10: { leftPct: 16, topPct: 22, label: '教會' }, 11: { leftPct: 50, topPct: 24, label: '占卜師' } },
  city_pisa: { 0: { leftPct: 44, topPct: 46, label: '市集' }, 1: { leftPct: 26, topPct: 48, label: '酒館' }, 2: { leftPct: 24, topPct: 24, label: '造船廠' }, 3: { leftPct: 30, topPct: 32, label: '港灣碼頭' }, 4: { leftPct: 46, topPct: 60, label: '旅店' }, 5: { leftPct: 60, topPct: 36, label: '皇宮' }, 6: { leftPct: 60, topPct: 54, label: '事務所' }, 7: { leftPct: 70, topPct: 48, label: '民宅' }, 8: { leftPct: 40, topPct: 34, label: '銀行' }, 9: { leftPct: 56, topPct: 68, label: '商店' }, 10: { leftPct: 76, topPct: 16, label: '教會' }, 11: { leftPct: 50, topPct: 22, label: '占卜師' } },
  city_syracuse: { 0: { leftPct: 34, topPct: 44, label: '市集' }, 1: { leftPct: 23, topPct: 59, label: '酒館' }, 2: { leftPct: 42, topPct: 72, label: '造船廠' }, 3: { leftPct: 54, topPct: 56, label: '港灣碼頭' }, 4: { leftPct: 62, topPct: 28, label: '旅店' }, 5: { leftPct: 76, topPct: 18, label: '皇宮' }, 6: { leftPct: 56, topPct: 40, label: '事務所' }, 7: { leftPct: 36, topPct: 30, label: '民宅' }, 8: { leftPct: 26, topPct: 36, label: '銀行' }, 9: { leftPct: 48, topPct: 64, label: '商店' }, 10: { leftPct: 10, topPct: 18, label: '教會' }, 11: { leftPct: 46, topPct: 16, label: '占卜師' } },
  city_palma: { 0: { leftPct: 48, topPct: 47, label: '市集' }, 1: { leftPct: 56, topPct: 58, label: '酒館' }, 2: { leftPct: 64, topPct: 66, label: '造船廠' }, 3: { leftPct: 42, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 24, topPct: 50, label: '旅店' }, 5: { leftPct: 76, topPct: 24, label: '皇宮' }, 6: { leftPct: 36, topPct: 54, label: '事務所' }, 7: { leftPct: 26, topPct: 36, label: '民宅' }, 8: { leftPct: 62, topPct: 48, label: '銀行' }, 9: { leftPct: 26, topPct: 59, label: '商店' }, 10: { leftPct: 46, topPct: 38, label: '教會' }, 11: { leftPct: 66, topPct: 32, label: '占卜師' } },
  city_ragusa: { 0: { leftPct: 54, topPct: 36, label: '市集' }, 1: { leftPct: 28, topPct: 52, label: '酒館' }, 2: { leftPct: 18, topPct: 56, label: '造船廠' }, 3: { leftPct: 48, topPct: 56, label: '港灣碼頭' }, 4: { leftPct: 42, topPct: 34, label: '旅店' }, 5: { leftPct: 22, topPct: 36, label: '皇宮' }, 6: { leftPct: 38, topPct: 46, label: '事務所' }, 7: { leftPct: 32, topPct: 22, label: '民宅' }, 8: { leftPct: 64, topPct: 30, label: '銀行' }, 9: { leftPct: 60, topPct: 46, label: '商店' }, 10: { leftPct: 48, topPct: 24, label: '教會' }, 11: { leftPct: 70, topPct: 14, label: '占卜師' } },
  city_candia: { 0: { leftPct: 62, topPct: 38, label: '市集' }, 1: { leftPct: 30, topPct: 52, label: '酒館' }, 2: { leftPct: 20, topPct: 56, label: '造船廠' }, 3: { leftPct: 52, topPct: 60, label: '港灣碼頭' }, 4: { leftPct: 42, topPct: 52, label: '旅店' }, 5: { leftPct: 76, topPct: 20, label: '皇宮' }, 6: { leftPct: 72, topPct: 44, label: '事務所' }, 7: { leftPct: 40, topPct: 34, label: '民宅' }, 8: { leftPct: 54, topPct: 50, label: '銀行' }, 9: { leftPct: 64, topPct: 56, label: '商店' }, 10: { leftPct: 66, topPct: 22, label: '教會' }, 11: { leftPct: 56, topPct: 14, label: '占卜師' } },
  city_salonica: { 0: { leftPct: 50, topPct: 48, label: '市集' }, 1: { leftPct: 32, topPct: 58, label: '酒館' }, 2: { leftPct: 22, topPct: 56, label: '造船廠' }, 3: { leftPct: 50, topPct: 58, label: '港灣碼頭' }, 4: { leftPct: 36, topPct: 42, label: '旅店' }, 5: { leftPct: 44, topPct: 12, label: '皇宮' }, 6: { leftPct: 60, topPct: 34, label: '事務所' }, 7: { leftPct: 26, topPct: 44, label: '民宅' }, 8: { leftPct: 64, topPct: 43, label: '銀行' }, 9: { leftPct: 64, topPct: 52, label: '商店' }, 10: { leftPct: 44, topPct: 34, label: '教會' }, 11: { leftPct: 28, topPct: 34, label: '占卜師' } },
  city_jaffa: { 0: { leftPct: 52, topPct: 44, label: '市集' }, 1: { leftPct: 34, topPct: 56, label: '酒館' }, 2: { leftPct: 24, topPct: 59, label: '造船廠' }, 3: { leftPct: 48, topPct: 62, label: '港灣碼頭' }, 4: { leftPct: 30, topPct: 34, label: '旅店' }, 5: { leftPct: 62, topPct: 14, label: '皇宮' }, 6: { leftPct: 66, topPct: 40, label: '事務所' }, 7: { leftPct: 28, topPct: 43, label: '民宅' }, 8: { leftPct: 44, topPct: 52, label: '銀行' }, 9: { leftPct: 58, topPct: 54, label: '商店' }, 10: { leftPct: 62, topPct: 30, label: '教會' }, 11: { leftPct: 40, topPct: 30, label: '占卜師' } },
  city_beirut: { 0: { leftPct: 36, topPct: 52, label: '市集' }, 1: { leftPct: 22, topPct: 56, label: '酒館' }, 2: { leftPct: 40, topPct: 71, label: '造船廠' }, 3: { leftPct: 42, topPct: 62, label: '港灣碼頭' }, 4: { leftPct: 28, topPct: 36, label: '旅店' }, 5: { leftPct: 62, topPct: 20, label: '皇宮' }, 6: { leftPct: 62, topPct: 36, label: '事務所' }, 7: { leftPct: 46, topPct: 28, label: '民宅' }, 8: { leftPct: 48, topPct: 38, label: '銀行' }, 9: { leftPct: 52, topPct: 52, label: '商店' }, 10: { leftPct: 32, topPct: 18, label: '教會' }, 11: { leftPct: 52, topPct: 16, label: '占卜師' } },
  city_nicosia: { 0: { leftPct: 44, topPct: 44, label: '市集' }, 1: { leftPct: 26, topPct: 52, label: '酒館' }, 2: { leftPct: 36, topPct: 59, label: '造船廠' }, 3: { leftPct: 48, topPct: 60, label: '港灣碼頭' }, 4: { leftPct: 36, topPct: 34, label: '旅店' }, 5: { leftPct: 24, topPct: 38, label: '皇宮' }, 6: { leftPct: 64, topPct: 48, label: '事務所' }, 7: { leftPct: 30, topPct: 26, label: '民宅' }, 8: { leftPct: 56, topPct: 38, label: '銀行' }, 9: { leftPct: 54, topPct: 52, label: '商店' }, 10: { leftPct: 40, topPct: 14, label: '教會' }, 11: { leftPct: 62, topPct: 20, label: '占卜師' } },
  city_tripoli: { 0: { leftPct: 36, topPct: 38, label: '市集' }, 1: { leftPct: 22, topPct: 54, label: '酒館' }, 2: { leftPct: 56, topPct: 58, label: '造船廠' }, 3: { leftPct: 38, topPct: 59, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 34, label: '旅店' }, 5: { leftPct: 44, topPct: 46, label: '皇宮' }, 6: { leftPct: 28, topPct: 46, label: '事務所' }, 7: { leftPct: 52, topPct: 24, label: '民宅' }, 8: { leftPct: 58, topPct: 34, label: '銀行' }, 9: { leftPct: 62, topPct: 48, label: '商店' }, 10: { leftPct: 24, topPct: 26, label: '教會' }, 11: { leftPct: 68, topPct: 22, label: '占卜師' } },
  city_kaffa: { 0: { leftPct: 38, topPct: 44, label: '市集' }, 1: { leftPct: 44, topPct: 54, label: '酒館' }, 2: { leftPct: 18, topPct: 56, label: '造船廠' }, 3: { leftPct: 40, topPct: 63, label: '港灣碼頭' }, 4: { leftPct: 28, topPct: 52, label: '旅店' }, 5: { leftPct: 30, topPct: 22, label: '皇宮' }, 6: { leftPct: 64, topPct: 44, label: '事務所' }, 7: { leftPct: 22, topPct: 34, label: '民宅' }, 8: { leftPct: 54, topPct: 38, label: '銀行' }, 9: { leftPct: 58, topPct: 52, label: '商店' }, 10: { leftPct: 44, topPct: 28, label: '教會' }, 11: { leftPct: 74, topPct: 24, label: '占卜師' } },
  city_tana: { 0: { leftPct: 44, topPct: 36, label: '市集' }, 1: { leftPct: 28, topPct: 56, label: '酒館' }, 2: { leftPct: 18, topPct: 56, label: '造船廠' }, 3: { leftPct: 44, topPct: 60, label: '港灣碼頭' }, 4: { leftPct: 24, topPct: 44, label: '旅店' }, 5: { leftPct: 34, topPct: 16, label: '皇宮' }, 6: { leftPct: 38, topPct: 48, label: '事務所' }, 7: { leftPct: 26, topPct: 32, label: '民宅' }, 8: { leftPct: 58, topPct: 34, label: '銀行' }, 9: { leftPct: 56, topPct: 50, label: '商店' }, 10: { leftPct: 50, topPct: 22, label: '教會' }, 11: { leftPct: 68, topPct: 20, label: '占卜師' } },
  city_trebizond: { 0: { leftPct: 56, topPct: 52, label: '市集' }, 1: { leftPct: 20, topPct: 56, label: '酒館' }, 2: { leftPct: 56, topPct: 66, label: '造船廠' }, 3: { leftPct: 42, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 30, topPct: 56, label: '旅店' }, 5: { leftPct: 18, topPct: 30, label: '皇宮' }, 6: { leftPct: 66, topPct: 56, label: '事務所' }, 7: { leftPct: 68, topPct: 44, label: '民宅' }, 8: { leftPct: 44, topPct: 50, label: '銀行' }, 9: { leftPct: 74, topPct: 64, label: '商店' }, 10: { leftPct: 52, topPct: 36, label: '教會' }, 11: { leftPct: 38, topPct: 42, label: '占卜師' } },
  city_ceuta: { 0: { leftPct: 42, topPct: 48, label: '市集' }, 1: { leftPct: 28, topPct: 59, label: '酒館' }, 2: { leftPct: 56, topPct: 66, label: '造船廠' }, 3: { leftPct: 44, topPct: 64, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 40, label: '旅店' }, 5: { leftPct: 36, topPct: 28, label: '皇宮' }, 6: { leftPct: 64, topPct: 52, label: '事務所' }, 7: { leftPct: 26, topPct: 48, label: '民宅' }, 8: { leftPct: 54, topPct: 42, label: '銀行' }, 9: { leftPct: 68, topPct: 62, label: '商店' }, 10: { leftPct: 24, topPct: 32, label: '教會' }, 11: { leftPct: 56, topPct: 24, label: '占卜師' } },
  city_bordeaux: { 0: { leftPct: 42, topPct: 65, label: '市集' }, 1: { leftPct: 24, topPct: 59, label: '酒館' }, 2: { leftPct: 62, topPct: 72, label: '造船廠' }, 3: { leftPct: 48, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 50, topPct: 53, label: '旅店' }, 5: { leftPct: 28, topPct: 24, label: '皇宮' }, 6: { leftPct: 64, topPct: 44, label: '事務所' }, 7: { leftPct: 46, topPct: 44, label: '民宅' }, 8: { leftPct: 60, topPct: 54, label: '銀行' }, 9: { leftPct: 34, topPct: 57, label: '商店' }, 10: { leftPct: 36, topPct: 48, label: '教會' }, 11: { leftPct: 54, topPct: 34, label: '占卜師' } },
  city_nantes: { 0: { leftPct: 38, topPct: 52, label: '市集' }, 1: { leftPct: 20, topPct: 56, label: '酒館' }, 2: { leftPct: 60, topPct: 60, label: '造船廠' }, 3: { leftPct: 44, topPct: 62, label: '港灣碼頭' }, 4: { leftPct: 26, topPct: 44, label: '旅店' }, 5: { leftPct: 12, topPct: 24, label: '皇宮' }, 6: { leftPct: 58, topPct: 42, label: '事務所' }, 7: { leftPct: 28, topPct: 24, label: '民宅' }, 8: { leftPct: 44, topPct: 30, label: '銀行' }, 9: { leftPct: 54, topPct: 52, label: '商店' }, 10: { leftPct: 50, topPct: 18, label: '教會' }, 11: { leftPct: 62, topPct: 24, label: '占卜師' } },
  city_bristol: { 0: { leftPct: 46, topPct: 54, label: '市集' }, 1: { leftPct: 40, topPct: 64, label: '酒館' }, 2: { leftPct: 24, topPct: 59, label: '造船廠' }, 3: { leftPct: 56, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 52, label: '旅店' }, 5: { leftPct: 50, topPct: 38, label: '皇宮' }, 6: { leftPct: 62, topPct: 58, label: '事務所' }, 7: { leftPct: 74, topPct: 50, label: '民宅' }, 8: { leftPct: 56, topPct: 48, label: '銀行' }, 9: { leftPct: 66, topPct: 67, label: '商店' }, 10: { leftPct: 68, topPct: 24, label: '教會' }, 11: { leftPct: 76, topPct: 34, label: '占卜師' } },
  city_dublin: { 0: { leftPct: 32, topPct: 52, label: '市集' }, 1: { leftPct: 40, topPct: 72, label: '酒館' }, 2: { leftPct: 45, topPct: 80, label: '造船廠' }, 3: { leftPct: 50, topPct: 64, label: '港灣碼頭' }, 4: { leftPct: 20, topPct: 44, label: '旅店' }, 5: { leftPct: 44, topPct: 47, label: '皇宮' }, 6: { leftPct: 49, topPct: 55, label: '事務所' }, 7: { leftPct: 16, topPct: 56, label: '民宅' }, 8: { leftPct: 42, topPct: 38, label: '銀行' }, 9: { leftPct: 40, topPct: 63, label: '商店' }, 10: { leftPct: 24, topPct: 32, label: '教會' }, 11: { leftPct: 8, topPct: 44, label: '占卜師' } },
  city_copenhagen: { 0: { leftPct: 44, topPct: 54, label: '市集' }, 1: { leftPct: 40, topPct: 72, label: '酒館' }, 2: { leftPct: 64, topPct: 64, label: '造船廠' }, 3: { leftPct: 56, topPct: 72, label: '港灣碼頭' }, 4: { leftPct: 28, topPct: 40, label: '旅店' }, 5: { leftPct: 18, topPct: 28, label: '皇宮' }, 6: { leftPct: 56, topPct: 56, label: '事務所' }, 7: { leftPct: 18, topPct: 54, label: '民宅' }, 8: { leftPct: 33, topPct: 48, label: '銀行' }, 9: { leftPct: 48, topPct: 64, label: '商店' }, 10: { leftPct: 38, topPct: 30, label: '教會' }, 11: { leftPct: 54, topPct: 40, label: '占卜師' } },
  city_oslo: { 0: { leftPct: 48, topPct: 56, label: '市集' }, 1: { leftPct: 28, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 74, label: '造船廠' }, 3: { leftPct: 46, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 26, topPct: 44, label: '旅店' }, 5: { leftPct: 36, topPct: 26, label: '皇宮' }, 6: { leftPct: 60, topPct: 48, label: '事務所' }, 7: { leftPct: 44, topPct: 38, label: '民宅' }, 8: { leftPct: 36, topPct: 46, label: '銀行' }, 9: { leftPct: 56, topPct: 64, label: '商店' }, 10: { leftPct: 56, topPct: 32, label: '教會' }, 11: { leftPct: 68, topPct: 40, label: '占卜師' } },
  city_stockholm: { 0: { leftPct: 46, topPct: 68, label: '市集' }, 1: { leftPct: 24, topPct: 56, label: '酒館' }, 2: { leftPct: 60, topPct: 84, label: '造船廠' }, 3: { leftPct: 50, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 40, topPct: 76, label: '旅店' }, 5: { leftPct: 62, topPct: 32, label: '皇宮' }, 6: { leftPct: 72, topPct: 66, label: '事務所' }, 7: { leftPct: 64, topPct: 58, label: '民宅' }, 8: { leftPct: 58, topPct: 66, label: '銀行' }, 9: { leftPct: 66, topPct: 76, label: '商店' }, 10: { leftPct: 36, topPct: 58, label: '教會' }, 11: { leftPct: 48, topPct: 48, label: '占卜師' } },
  city_lubeck: { 0: { leftPct: 44, topPct: 44, label: '市集' }, 1: { leftPct: 23, topPct: 59, label: '酒館' }, 2: { leftPct: 52, topPct: 66, label: '造船廠' }, 3: { leftPct: 40, topPct: 64, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 54, label: '旅店' }, 5: { leftPct: 26, topPct: 44, label: '皇宮' }, 6: { leftPct: 66, topPct: 48, label: '事務所' }, 7: { leftPct: 38, topPct: 32, label: '民宅' }, 8: { leftPct: 58, topPct: 38, label: '銀行' }, 9: { leftPct: 56, topPct: 56, label: '商店' }, 10: { leftPct: 18, topPct: 18, label: '教會' }, 11: { leftPct: 54, topPct: 16, label: '占卜師' } },
  city_gdansk: { 0: { leftPct: 46, topPct: 46, label: '市集' }, 1: { leftPct: 20, topPct: 56, label: '酒館' }, 2: { leftPct: 56, topPct: 65, label: '造船廠' }, 3: { leftPct: 40, topPct: 62, label: '港灣碼頭' }, 4: { leftPct: 38, topPct: 35, label: '旅店' }, 5: { leftPct: 56, topPct: 44, label: '皇宮' }, 6: { leftPct: 30, topPct: 52, label: '事務所' }, 7: { leftPct: 28, topPct: 38, label: '民宅' }, 8: { leftPct: 62, topPct: 36, label: '銀行' }, 9: { leftPct: 52, topPct: 56, label: '商店' }, 10: { leftPct: 68, topPct: 20, label: '教會' }, 11: { leftPct: 40, topPct: 26, label: '占卜師' } },
  city_riga: { 0: { leftPct: 46, topPct: 50, label: '市集' }, 1: { leftPct: 23, topPct: 59, label: '酒館' }, 2: { leftPct: 56, topPct: 71, label: '造船廠' }, 3: { leftPct: 42, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 36, topPct: 58, label: '旅店' }, 5: { leftPct: 18, topPct: 26, label: '皇宮' }, 6: { leftPct: 66, topPct: 54, label: '事務所' }, 7: { leftPct: 28, topPct: 44, label: '民宅' }, 8: { leftPct: 56, topPct: 38, label: '銀行' }, 9: { leftPct: 56, topPct: 62, label: '商店' }, 10: { leftPct: 38, topPct: 32, label: '教會' }, 11: { leftPct: 64, topPct: 30, label: '占卜師' } },
  city_bergen: { 0: { leftPct: 64, topPct: 62, label: '市集' }, 1: { leftPct: 34, topPct: 58, label: '酒館' }, 2: { leftPct: 40, topPct: 66, label: '造船廠' }, 3: { leftPct: 54, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 44, topPct: 56, label: '旅店' }, 5: { leftPct: 64, topPct: 36, label: '皇宮' }, 6: { leftPct: 72, topPct: 54, label: '事務所' }, 7: { leftPct: 54, topPct: 59, label: '民宅' }, 8: { leftPct: 58, topPct: 50, label: '銀行' }, 9: { leftPct: 69, topPct: 70, label: '商店' }, 10: { leftPct: 76, topPct: 40, label: '教會' }, 11: { leftPct: 46, topPct: 34, label: '占卜師' } },
  city_caracas: { 0: { leftPct: 48, topPct: 62, label: '市集' }, 1: { leftPct: 40, topPct: 70, label: '酒館' }, 2: { leftPct: 50, topPct: 76, label: '造船廠' }, 3: { leftPct: 40, topPct: 79, label: '港灣碼頭' }, 4: { leftPct: 26, topPct: 52, label: '旅店' }, 5: { leftPct: 28, topPct: 32, label: '皇宮' }, 6: { leftPct: 58, topPct: 68, label: '事務所' }, 7: { leftPct: 38, topPct: 56, label: '民宅' }, 8: { leftPct: 62, topPct: 52, label: '銀行' }, 9: { leftPct: 68, topPct: 62, label: '商店' }, 10: { leftPct: 52, topPct: 42, label: '教會' }, 11: { leftPct: 66, topPct: 26, label: '占卜師' } },
  city_cartagena: { 0: { leftPct: 46, topPct: 52, label: '市集' }, 1: { leftPct: 22, topPct: 56, label: '酒館' }, 2: { leftPct: 56, topPct: 72, label: '造船廠' }, 3: { leftPct: 40, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 30, topPct: 46, label: '旅店' }, 5: { leftPct: 20, topPct: 42, label: '皇宮' }, 6: { leftPct: 58, topPct: 44, label: '事務所' }, 7: { leftPct: 38, topPct: 36, label: '民宅' }, 8: { leftPct: 32, topPct: 58, label: '銀行' }, 9: { leftPct: 66, topPct: 56, label: '商店' }, 10: { leftPct: 64, topPct: 26, label: '教會' }, 11: { leftPct: 48, topPct: 28, label: '占卜師' } },
  city_margarita: { 0: { leftPct: 48, topPct: 56, label: '市集' }, 1: { leftPct: 30, topPct: 44, label: '酒館' }, 2: { leftPct: 26, topPct: 59, label: '造船廠' }, 3: { leftPct: 60, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 39, label: '旅店' }, 5: { leftPct: 68, topPct: 38, label: '皇宮' }, 6: { leftPct: 20, topPct: 46, label: '事務所' }, 7: { leftPct: 44, topPct: 42, label: '民宅' }, 8: { leftPct: 56, topPct: 30, label: '銀行' }, 9: { leftPct: 38, topPct: 56, label: '商店' }, 10: { leftPct: 44, topPct: 30, label: '教會' }, 11: { leftPct: 22, topPct: 18, label: '占卜師' } },
  city_panama: { 0: { leftPct: 56, topPct: 48, label: '市集' }, 1: { leftPct: 14, topPct: 38, label: '酒館' }, 2: { leftPct: 24, topPct: 59, label: '造船廠' }, 3: { leftPct: 54, topPct: 64, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 32, label: '旅店' }, 5: { leftPct: 74, topPct: 30, label: '皇宮' }, 6: { leftPct: 48, topPct: 40, label: '事務所' }, 7: { leftPct: 60, topPct: 20, label: '民宅' }, 8: { leftPct: 68, topPct: 44, label: '銀行' }, 9: { leftPct: 44, topPct: 54, label: '商店' }, 10: { leftPct: 38, topPct: 26, label: '教會' }, 11: { leftPct: 24, topPct: 24, label: '占卜師' } },
  city_portobelo: { 0: { leftPct: 48, topPct: 50, label: '市集' }, 1: { leftPct: 40, topPct: 68, label: '酒館' }, 2: { leftPct: 24, topPct: 59, label: '造船廠' }, 3: { leftPct: 54, topPct: 64, label: '港灣碼頭' }, 4: { leftPct: 36, topPct: 46, label: '旅店' }, 5: { leftPct: 20, topPct: 34, label: '皇宮' }, 6: { leftPct: 62, topPct: 46, label: '事務所' }, 7: { leftPct: 68, topPct: 32, label: '民宅' }, 8: { leftPct: 56, topPct: 30, label: '銀行' }, 9: { leftPct: 66, topPct: 56, label: '商店' }, 10: { leftPct: 34, topPct: 24, label: '教會' }, 11: { leftPct: 74, topPct: 42, label: '占卜師' } },
  city_veracruz: { 0: { leftPct: 62, topPct: 50, label: '市集' }, 1: { leftPct: 14, topPct: 42, label: '酒館' }, 2: { leftPct: 28, topPct: 59, label: '造船廠' }, 3: { leftPct: 62, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 24, topPct: 50, label: '旅店' }, 5: { leftPct: 74, topPct: 22, label: '皇宮' }, 6: { leftPct: 52, topPct: 56, label: '事務所' }, 7: { leftPct: 58, topPct: 32, label: '民宅' }, 8: { leftPct: 72, topPct: 42, label: '銀行' }, 9: { leftPct: 42, topPct: 62, label: '商店' }, 10: { leftPct: 40, topPct: 34, label: '教會' }, 11: { leftPct: 18, topPct: 26, label: '占卜師' } },
  city_jamaica: { 0: { leftPct: 32, topPct: 58, label: '市集' }, 1: { leftPct: 14, topPct: 54, label: '酒館' }, 2: { leftPct: 40, topPct: 68, label: '造船廠' }, 3: { leftPct: 52, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 40, label: '旅店' }, 5: { leftPct: 32, topPct: 28, label: '皇宮' }, 6: { leftPct: 58, topPct: 56, label: '事務所' }, 7: { leftPct: 56, topPct: 32, label: '民宅' }, 8: { leftPct: 68, topPct: 48, label: '銀行' }, 9: { leftPct: 40, topPct: 48, label: '商店' }, 10: { leftPct: 26, topPct: 42, label: '教會' }, 11: { leftPct: 74, topPct: 36, label: '占卜師' } },
  city_guatemala: { 0: { leftPct: 56, topPct: 48, label: '市集' }, 1: { leftPct: 36, topPct: 56, label: '酒館' }, 2: { leftPct: 26, topPct: 59, label: '造船廠' }, 3: { leftPct: 44, topPct: 72, label: '港灣碼頭' }, 4: { leftPct: 20, topPct: 48, label: '旅店' }, 5: { leftPct: 66, topPct: 44, label: '皇宮' }, 6: { leftPct: 64, topPct: 58, label: '事務所' }, 7: { leftPct: 52, topPct: 32, label: '民宅' }, 8: { leftPct: 42, topPct: 38, label: '銀行' }, 9: { leftPct: 74, topPct: 52, label: '商店' }, 10: { leftPct: 28, topPct: 24, label: '教會' }, 11: { leftPct: 76, topPct: 32, label: '占卜師' } },
  city_pernambuco: { 0: { leftPct: 54, topPct: 34, label: '市集' }, 1: { leftPct: 14, topPct: 40, label: '酒館' }, 2: { leftPct: 24, topPct: 59, label: '造船廠' }, 3: { leftPct: 52, topPct: 58, label: '港灣碼頭' }, 4: { leftPct: 28, topPct: 44, label: '旅店' }, 5: { leftPct: 76, topPct: 32, label: '皇宮' }, 6: { leftPct: 66, topPct: 38, label: '事務所' }, 7: { leftPct: 64, topPct: 24, label: '民宅' }, 8: { leftPct: 48, topPct: 44, label: '銀行' }, 9: { leftPct: 36, topPct: 52, label: '商店' }, 10: { leftPct: 48, topPct: 14, label: '教會' }, 11: { leftPct: 20, topPct: 28, label: '占卜師' } },
  city_rio: { 0: { leftPct: 58, topPct: 42, label: '市集' }, 1: { leftPct: 24, topPct: 38, label: '酒館' }, 2: { leftPct: 32, topPct: 56, label: '造船廠' }, 3: { leftPct: 54, topPct: 60, label: '港灣碼頭' }, 4: { leftPct: 38, topPct: 44, label: '旅店' }, 5: { leftPct: 44, topPct: 14, label: '皇宮' }, 6: { leftPct: 74, topPct: 38, label: '事務所' }, 7: { leftPct: 66, topPct: 28, label: '民宅' }, 8: { leftPct: 72, topPct: 48, label: '銀行' }, 9: { leftPct: 46, topPct: 52, label: '商店' }, 10: { leftPct: 56, topPct: 28, label: '教會' }, 11: { leftPct: 76, topPct: 22, label: '占卜師' } },
  city_maracaibo: { 0: { leftPct: 48, topPct: 60, label: '市集' }, 1: { leftPct: 36, topPct: 54, label: '酒館' }, 2: { leftPct: 23, topPct: 59, label: '造船廠' }, 3: { leftPct: 40, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 44, label: '旅店' }, 5: { leftPct: 26, topPct: 50, label: '皇宮' }, 6: { leftPct: 68, topPct: 56, label: '事務所' }, 7: { leftPct: 64, topPct: 36, label: '民宅' }, 8: { leftPct: 58, topPct: 64, label: '銀行' }, 9: { leftPct: 44, topPct: 42, label: '商店' }, 10: { leftPct: 18, topPct: 28, label: '教會' }, 11: { leftPct: 44, topPct: 28, label: '占卜師' } },
  city_santiago: { 0: { leftPct: 46, topPct: 54, label: '市集' }, 1: { leftPct: 24, topPct: 50, label: '酒館' }, 2: { leftPct: 24, topPct: 59, label: '造船廠' }, 3: { leftPct: 40, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 38, topPct: 44, label: '旅店' }, 5: { leftPct: 50, topPct: 24, label: '皇宮' }, 6: { leftPct: 68, topPct: 44, label: '事務所' }, 7: { leftPct: 42, topPct: 34, label: '民宅' }, 8: { leftPct: 60, topPct: 36, label: '銀行' }, 9: { leftPct: 58, topPct: 62, label: '商店' }, 10: { leftPct: 24, topPct: 24, label: '教會' }, 11: { leftPct: 74, topPct: 30, label: '占卜師' } },
  city_cayenne: { 0: { leftPct: 46, topPct: 56, label: '市集' }, 1: { leftPct: 24, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 76, label: '造船廠' }, 3: { leftPct: 46, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 22, topPct: 50, label: '旅店' }, 5: { leftPct: 64, topPct: 46, label: '皇宮' }, 6: { leftPct: 56, topPct: 58, label: '事務所' }, 7: { leftPct: 26, topPct: 30, label: '民宅' }, 8: { leftPct: 48, topPct: 44, label: '銀行' }, 9: { leftPct: 34, topPct: 54, label: '商店' }, 10: { leftPct: 36, topPct: 42, label: '教會' }, 11: { leftPct: 14, topPct: 36, label: '占卜師' } },
  city_madera: { 0: { leftPct: 40, topPct: 60, label: '市集' }, 1: { leftPct: 24, topPct: 59, label: '酒館' }, 2: { leftPct: 14, topPct: 56, label: '造船廠' }, 3: { leftPct: 40, topPct: 78, label: '港灣碼頭' }, 4: { leftPct: 64, topPct: 60, label: '旅店' }, 5: { leftPct: 58, topPct: 46, label: '皇宮' }, 6: { leftPct: 68, topPct: 44, label: '事務所' }, 7: { leftPct: 34, topPct: 52, label: '民宅' }, 8: { leftPct: 46, topPct: 68, label: '銀行' }, 9: { leftPct: 60, topPct: 72, label: '商店' }, 10: { leftPct: 48, topPct: 40, label: '教會' }, 11: { leftPct: 76, topPct: 56, label: '占卜師' } },
  city_santacruz: { 0: { leftPct: 44, topPct: 46, label: '市集' }, 1: { leftPct: 28, topPct: 52, label: '酒館' }, 2: { leftPct: 40, topPct: 70, label: '造船廠' }, 3: { leftPct: 48, topPct: 62, label: '港灣碼頭' }, 4: { leftPct: 64, topPct: 44, label: '旅店' }, 5: { leftPct: 22, topPct: 40, label: '皇宮' }, 6: { leftPct: 66, topPct: 56, label: '事務所' }, 7: { leftPct: 58, topPct: 34, label: '民宅' }, 8: { leftPct: 54, topPct: 50, label: '銀行' }, 9: { leftPct: 38, topPct: 56, label: '商店' }, 10: { leftPct: 46, topPct: 28, label: '教會' }, 11: { leftPct: 76, topPct: 44, label: '占卜師' } },
  city_sanjorge: { 0: { leftPct: 38, topPct: 42, label: '市集' }, 1: { leftPct: 24, topPct: 52, label: '酒館' }, 2: { leftPct: 34, topPct: 59, label: '造船廠' }, 3: { leftPct: 48, topPct: 64, label: '港灣碼頭' }, 4: { leftPct: 30, topPct: 32, label: '旅店' }, 5: { leftPct: 62, topPct: 20, label: '皇宮' }, 6: { leftPct: 68, topPct: 42, label: '事務所' }, 7: { leftPct: 74, topPct: 28, label: '民宅' }, 8: { leftPct: 54, topPct: 46, label: '銀行' }, 9: { leftPct: 64, topPct: 56, label: '商店' }, 10: { leftPct: 44, topPct: 30, label: '教會' }, 11: { leftPct: 14, topPct: 28, label: '占卜師' } },
  city_bissau: { 0: { leftPct: 44, topPct: 48, label: '市集' }, 1: { leftPct: 28, topPct: 58, label: '酒館' }, 2: { leftPct: 18, topPct: 56, label: '造船廠' }, 3: { leftPct: 40, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 46, topPct: 34, label: '旅店' }, 5: { leftPct: 24, topPct: 46, label: '皇宮' }, 6: { leftPct: 58, topPct: 42, label: '事務所' }, 7: { leftPct: 58, topPct: 32, label: '民宅' }, 8: { leftPct: 34, topPct: 38, label: '銀行' }, 9: { leftPct: 56, topPct: 54, label: '商店' }, 10: { leftPct: 74, topPct: 44, label: '教會' }, 11: { leftPct: 14, topPct: 36, label: '占卜師' } },
  city_luanda: { 0: { leftPct: 46, topPct: 56, label: '市集' }, 1: { leftPct: 24, topPct: 52, label: '酒館' }, 2: { leftPct: 40, topPct: 77, label: '造船廠' }, 3: { leftPct: 40, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 36, topPct: 40, label: '旅店' }, 5: { leftPct: 26, topPct: 28, label: '皇宮' }, 6: { leftPct: 62, topPct: 36, label: '事務所' }, 7: { leftPct: 52, topPct: 44, label: '民宅' }, 8: { leftPct: 66, topPct: 56, label: '銀行' }, 9: { leftPct: 58, topPct: 66, label: '商店' }, 10: { leftPct: 74, topPct: 46, label: '教會' }, 11: { leftPct: 44, topPct: 24, label: '占卜師' } },
  city_arguim: { 0: { leftPct: 36, topPct: 42, label: '市集' }, 1: { leftPct: 20, topPct: 56, label: '酒館' }, 2: { leftPct: 40, topPct: 77, label: '造船廠' }, 3: { leftPct: 40, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 30, topPct: 52, label: '旅店' }, 5: { leftPct: 46, topPct: 38, label: '皇宮' }, 6: { leftPct: 48, topPct: 54, label: '事務所' }, 7: { leftPct: 64, topPct: 36, label: '民宅' }, 8: { leftPct: 64, topPct: 52, label: '銀行' }, 9: { leftPct: 70, topPct: 66, label: '商店' }, 10: { leftPct: 58, topPct: 44, label: '教會' }, 11: { leftPct: 24, topPct: 34, label: '占卜師' } },
  city_bathurst: { 0: { leftPct: 46, topPct: 48, label: '市集' }, 1: { leftPct: 24, topPct: 58, label: '酒館' }, 2: { leftPct: 40, topPct: 71, label: '造船廠' }, 3: { leftPct: 45, topPct: 79, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 38, label: '旅店' }, 5: { leftPct: 24, topPct: 46, label: '皇宮' }, 6: { leftPct: 60, topPct: 42, label: '事務所' }, 7: { leftPct: 48, topPct: 32, label: '民宅' }, 8: { leftPct: 60, topPct: 60, label: '銀行' }, 9: { leftPct: 40, topPct: 62, label: '商店' }, 10: { leftPct: 74, topPct: 38, label: '教會' }, 11: { leftPct: 14, topPct: 34, label: '占卜師' } },
  city_timbuktu: { 0: { leftPct: 50, topPct: 54, label: '市集' }, 1: { leftPct: 28, topPct: 50, label: '酒館' }, 2: { leftPct: 42, topPct: 70, label: '造船廠' }, 3: { leftPct: 26, topPct: 59, label: '港灣碼頭' }, 4: { leftPct: 68, topPct: 36, label: '旅店' }, 5: { leftPct: 22, topPct: 28, label: '皇宮' }, 6: { leftPct: 76, topPct: 48, label: '事務所' }, 7: { leftPct: 32, topPct: 36, label: '民宅' }, 8: { leftPct: 62, topPct: 44, label: '銀行' }, 9: { leftPct: 64, topPct: 62, label: '商店' }, 10: { leftPct: 50, topPct: 22, label: '教會' }, 11: { leftPct: 12, topPct: 44, label: '占卜師' } },
  city_abidjan: { 0: { leftPct: 46, topPct: 48, label: '市集' }, 1: { leftPct: 24, topPct: 54, label: '酒館' }, 2: { leftPct: 34, topPct: 59, label: '造船廠' }, 3: { leftPct: 46, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 26, label: '旅店' }, 5: { leftPct: 66, topPct: 32, label: '皇宮' }, 6: { leftPct: 56, topPct: 38, label: '事務所' }, 7: { leftPct: 20, topPct: 42, label: '民宅' }, 8: { leftPct: 34, topPct: 38, label: '銀行' }, 9: { leftPct: 60, topPct: 56, label: '商店' }, 10: { leftPct: 62, topPct: 20, label: '教會' }, 11: { leftPct: 22, topPct: 26, label: '占卜師' } },
  city_sofala: { 0: { leftPct: 43, topPct: 40, label: '市集' }, 1: { leftPct: 28, topPct: 50, label: '酒館' }, 2: { leftPct: 44, topPct: 68, label: '造船廠' }, 3: { leftPct: 28, topPct: 59, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 32, label: '旅店' }, 5: { leftPct: 62, topPct: 30, label: '皇宮' }, 6: { leftPct: 56, topPct: 46, label: '事務所' }, 7: { leftPct: 40, topPct: 52, label: '民宅' }, 8: { leftPct: 68, topPct: 42, label: '銀行' }, 9: { leftPct: 58, topPct: 56, label: '商店' }, 10: { leftPct: 20, topPct: 30, label: '教會' }, 11: { leftPct: 32, topPct: 18, label: '占卜師' } },
  city_malindi: { 0: { leftPct: 54, topPct: 44, label: '市集' }, 1: { leftPct: 26, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 74, label: '造船廠' }, 3: { leftPct: 48, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 44, topPct: 28, label: '旅店' }, 5: { leftPct: 32, topPct: 36, label: '皇宮' }, 6: { leftPct: 68, topPct: 44, label: '事務所' }, 7: { leftPct: 36, topPct: 54, label: '民宅' }, 8: { leftPct: 20, topPct: 46, label: '銀行' }, 9: { leftPct: 62, topPct: 56, label: '商店' }, 10: { leftPct: 62, topPct: 22, label: '教會' }, 11: { leftPct: 12, topPct: 36, label: '占卜師' } },
  city_mogadishu: { 0: { leftPct: 46, topPct: 56, label: '市集' }, 1: { leftPct: 28, topPct: 52, label: '酒館' }, 2: { leftPct: 52, topPct: 76, label: '造船廠' }, 3: { leftPct: 40, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 34, label: '旅店' }, 5: { leftPct: 76, topPct: 46, label: '皇宮' }, 6: { leftPct: 64, topPct: 40, label: '事務所' }, 7: { leftPct: 40, topPct: 64, label: '民宅' }, 8: { leftPct: 56, topPct: 32, label: '銀行' }, 9: { leftPct: 58, topPct: 62, label: '商店' }, 10: { leftPct: 16, topPct: 44, label: '教會' }, 11: { leftPct: 24, topPct: 30, label: '占卜師' } },
  city_mombasa: { 0: { leftPct: 46, topPct: 44, label: '市集' }, 1: { leftPct: 34, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 74, label: '造船廠' }, 3: { leftPct: 50, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 20, topPct: 24, label: '旅店' }, 5: { leftPct: 74, topPct: 38, label: '皇宮' }, 6: { leftPct: 62, topPct: 50, label: '事務所' }, 7: { leftPct: 24, topPct: 52, label: '民宅' }, 8: { leftPct: 38, topPct: 36, label: '銀行' }, 9: { leftPct: 56, topPct: 58, label: '商店' }, 10: { leftPct: 32, topPct: 28, label: '教會' }, 11: { leftPct: 22, topPct: 38, label: '占卜師' } },
  city_mozambique: { 0: { leftPct: 48, topPct: 52, label: '市集' }, 1: { leftPct: 34, topPct: 56, label: '酒館' }, 2: { leftPct: 44, topPct: 68, label: '造船廠' }, 3: { leftPct: 24, topPct: 59, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 34, label: '旅店' }, 5: { leftPct: 40, topPct: 14, label: '皇宮' }, 6: { leftPct: 72, topPct: 54, label: '事務所' }, 7: { leftPct: 26, topPct: 46, label: '民宅' }, 8: { leftPct: 62, topPct: 44, label: '銀行' }, 9: { leftPct: 60, topPct: 62, label: '商店' }, 10: { leftPct: 46, topPct: 38, label: '教會' }, 11: { leftPct: 66, topPct: 32, label: '占卜師' } },
  city_quelimane: { 0: { leftPct: 52, topPct: 40, label: '市集' }, 1: { leftPct: 16, topPct: 40, label: '酒館' }, 2: { leftPct: 28, topPct: 59, label: '造船廠' }, 3: { leftPct: 30, topPct: 48, label: '港灣碼頭' }, 4: { leftPct: 36, topPct: 30, label: '旅店' }, 5: { leftPct: 76, topPct: 20, label: '皇宮' }, 6: { leftPct: 64, topPct: 34, label: '事務所' }, 7: { leftPct: 44, topPct: 56, label: '民宅' }, 8: { leftPct: 68, topPct: 50, label: '銀行' }, 9: { leftPct: 58, topPct: 62, label: '商店' }, 10: { leftPct: 64, topPct: 22, label: '教會' }, 11: { leftPct: 76, topPct: 32, label: '占卜師' } },
  city_bandar_abbas: { 0: { leftPct: 56, topPct: 50, label: '市集' }, 1: { leftPct: 34, topPct: 56, label: '酒館' }, 2: { leftPct: 42, topPct: 72, label: '造船廠' }, 3: { leftPct: 24, topPct: 59, label: '港灣碼頭' }, 4: { leftPct: 62, topPct: 36, label: '旅店' }, 5: { leftPct: 30, topPct: 20, label: '皇宮' }, 6: { leftPct: 72, topPct: 54, label: '事務所' }, 7: { leftPct: 76, topPct: 36, label: '民宅' }, 8: { leftPct: 64, topPct: 64, label: '銀行' }, 9: { leftPct: 48, topPct: 60, label: '商店' }, 10: { leftPct: 48, topPct: 42, label: '教會' }, 11: { leftPct: 30, topPct: 44, label: '占卜師' } },
  city_massawa: { 0: { leftPct: 44, topPct: 48, label: '市集' }, 1: { leftPct: 30, topPct: 59, label: '酒館' }, 2: { leftPct: 58, topPct: 72, label: '造船廠' }, 3: { leftPct: 44, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 32, topPct: 34, label: '旅店' }, 5: { leftPct: 76, topPct: 42, label: '皇宮' }, 6: { leftPct: 66, topPct: 56, label: '事務所' }, 7: { leftPct: 66, topPct: 32, label: '民宅' }, 8: { leftPct: 24, topPct: 48, label: '銀行' }, 9: { leftPct: 52, topPct: 56, label: '商店' }, 10: { leftPct: 58, topPct: 24, label: '教會' }, 11: { leftPct: 76, topPct: 26, label: '占卜師' } },
  city_cairo: { 0: { leftPct: 52, topPct: 44, label: '市集' }, 1: { leftPct: 24, topPct: 59, label: '酒館' }, 2: { leftPct: 45, topPct: 82, label: '造船廠' }, 3: { leftPct: 40, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 40, topPct: 36, label: '旅店' }, 5: { leftPct: 24, topPct: 18, label: '皇宮' }, 6: { leftPct: 76, topPct: 50, label: '事務所' }, 7: { leftPct: 44, topPct: 22, label: '民宅' }, 8: { leftPct: 68, topPct: 36, label: '銀行' }, 9: { leftPct: 58, topPct: 60, label: '商店' }, 10: { leftPct: 18, topPct: 34, label: '教會' }, 11: { leftPct: 34, topPct: 28, label: '占卜師' } },
  city_mecca: { 0: { leftPct: 52, topPct: 50, label: '市集' }, 1: { leftPct: 28, topPct: 59, label: '酒館' }, 2: { leftPct: 58, topPct: 78, label: '造船廠' }, 3: { leftPct: 40, topPct: 76, label: '港灣碼頭' }, 4: { leftPct: 36, topPct: 44, label: '旅店' }, 5: { leftPct: 24, topPct: 16, label: '皇宮' }, 6: { leftPct: 76, topPct: 62, label: '事務所' }, 7: { leftPct: 22, topPct: 38, label: '民宅' }, 8: { leftPct: 68, topPct: 52, label: '銀行' }, 9: { leftPct: 54, topPct: 66, label: '商店' }, 10: { leftPct: 68, topPct: 34, label: '教會' }, 11: { leftPct: 54, topPct: 22, label: '占卜師' } },
  city_qatar: { 0: { leftPct: 46, topPct: 42, label: '市集' }, 1: { leftPct: 22, topPct: 54, label: '酒館' }, 2: { leftPct: 46, topPct: 74, label: '造船廠' }, 3: { leftPct: 40, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 28, label: '旅店' }, 5: { leftPct: 16, topPct: 32, label: '皇宮' }, 6: { leftPct: 64, topPct: 42, label: '事務所' }, 7: { leftPct: 42, topPct: 26, label: '民宅' }, 8: { leftPct: 54, topPct: 52, label: '銀行' }, 9: { leftPct: 66, topPct: 56, label: '商店' }, 10: { leftPct: 30, topPct: 32, label: '教會' }, 11: { leftPct: 10, topPct: 44, label: '占卜師' } },
  city_siraf: { 0: { leftPct: 30, topPct: 38, label: '市集' }, 1: { leftPct: 36, topPct: 56, label: '酒館' }, 2: { leftPct: 26, topPct: 59, label: '造船廠' }, 3: { leftPct: 52, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 44, label: '旅店' }, 5: { leftPct: 12, topPct: 20, label: '皇宮' }, 6: { leftPct: 74, topPct: 50, label: '事務所' }, 7: { leftPct: 68, topPct: 36, label: '民宅' }, 8: { leftPct: 24, topPct: 46, label: '銀行' }, 9: { leftPct: 66, topPct: 62, label: '商店' }, 10: { leftPct: 44, topPct: 32, label: '教會' }, 11: { leftPct: 58, topPct: 26, label: '占卜師' } },
  city_muscat: { 0: { leftPct: 56, topPct: 56, label: '市集' }, 1: { leftPct: 32, topPct: 56, label: '酒館' }, 2: { leftPct: 50, topPct: 68, label: '造船廠' }, 3: { leftPct: 40, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 38, topPct: 44, label: '旅店' }, 5: { leftPct: 56, topPct: 28, label: '皇宮' }, 6: { leftPct: 64, topPct: 48, label: '事務所' }, 7: { leftPct: 24, topPct: 44, label: '民宅' }, 8: { leftPct: 48, topPct: 48, label: '銀行' }, 9: { leftPct: 68, topPct: 62, label: '商店' }, 10: { leftPct: 68, topPct: 36, label: '教會' }, 11: { leftPct: 22, topPct: 26, label: '占卜師' } },
  city_diu: { 0: { leftPct: 48, topPct: 44, label: '市集' }, 1: { leftPct: 34, topPct: 52, label: '酒館' }, 2: { leftPct: 40, topPct: 74, label: '造船廠' }, 3: { leftPct: 48, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 60, topPct: 22, label: '旅店' }, 5: { leftPct: 16, topPct: 40, label: '皇宮' }, 6: { leftPct: 76, topPct: 50, label: '事務所' }, 7: { leftPct: 66, topPct: 40, label: '民宅' }, 8: { leftPct: 46, topPct: 24, label: '銀行' }, 9: { leftPct: 62, topPct: 58, label: '商店' }, 10: { leftPct: 32, topPct: 20, label: '教會' }, 11: { leftPct: 74, topPct: 30, label: '占卜師' } },
  city_ceylon: { 0: { leftPct: 50, topPct: 38, label: '市集' }, 1: { leftPct: 52, topPct: 62, label: '酒館' }, 2: { leftPct: 38, topPct: 59, label: '造船廠' }, 3: { leftPct: 40, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 64, topPct: 44, label: '旅店' }, 5: { leftPct: 14, topPct: 40, label: '皇宮' }, 6: { leftPct: 76, topPct: 54, label: '事務所' }, 7: { leftPct: 42, topPct: 50, label: '民宅' }, 8: { leftPct: 28, topPct: 52, label: '銀行' }, 9: { leftPct: 66, topPct: 66, label: '商店' }, 10: { leftPct: 32, topPct: 32, label: '教會' }, 11: { leftPct: 56, topPct: 26, label: '占卜師' } },
  city_ambon: { 0: { leftPct: 52, topPct: 44, label: '市集' }, 1: { leftPct: 48, topPct: 64, label: '酒館' }, 2: { leftPct: 30, topPct: 59, label: '造船廠' }, 3: { leftPct: 40, topPct: 72, label: '港灣碼頭' }, 4: { leftPct: 58, topPct: 36, label: '旅店' }, 5: { leftPct: 20, topPct: 52, label: '皇宮' }, 6: { leftPct: 76, topPct: 60, label: '事務所' }, 7: { leftPct: 66, topPct: 50, label: '民宅' }, 8: { leftPct: 32, topPct: 42, label: '銀行' }, 9: { leftPct: 62, topPct: 62, label: '商店' }, 10: { leftPct: 44, topPct: 28, label: '教會' }, 11: { leftPct: 76, topPct: 32, label: '占卜師' } },
  city_ternate: { 0: { leftPct: 50, topPct: 42, label: '市集' }, 1: { leftPct: 20, topPct: 50, label: '酒館' }, 2: { leftPct: 40, topPct: 72, label: '造船廠' }, 3: { leftPct: 28, topPct: 59, label: '港灣碼頭' }, 4: { leftPct: 62, topPct: 36, label: '旅店' }, 5: { leftPct: 44, topPct: 58, label: '皇宮' }, 6: { leftPct: 68, topPct: 46, label: '事務所' }, 7: { leftPct: 34, topPct: 44, label: '民宅' }, 8: { leftPct: 58, topPct: 52, label: '銀行' }, 9: { leftPct: 64, topPct: 64, label: '商店' }, 10: { leftPct: 28, topPct: 36, label: '教會' }, 11: { leftPct: 36, topPct: 26, label: '占卜師' } },
  city_banda: { 0: { leftPct: 50, topPct: 48, label: '市集' }, 1: { leftPct: 40, topPct: 58, label: '酒館' }, 2: { leftPct: 30, topPct: 59, label: '造船廠' }, 3: { leftPct: 48, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 44, topPct: 34, label: '旅店' }, 5: { leftPct: 64, topPct: 22, label: '皇宮' }, 6: { leftPct: 66, topPct: 50, label: '事務所' }, 7: { leftPct: 58, topPct: 36, label: '民宅' }, 8: { leftPct: 30, topPct: 40, label: '銀行' }, 9: { leftPct: 58, topPct: 60, label: '商店' }, 10: { leftPct: 76, topPct: 38, label: '教會' }, 11: { leftPct: 16, topPct: 40, label: '占卜師' } },
  city_deli: { 0: { leftPct: 46, topPct: 52, label: '市集' }, 1: { leftPct: 40, topPct: 66, label: '酒館' }, 2: { leftPct: 40, topPct: 75, label: '造船廠' }, 3: { leftPct: 52, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 24, topPct: 58, label: '旅店' }, 5: { leftPct: 44, topPct: 26, label: '皇宮' }, 6: { leftPct: 64, topPct: 50, label: '事務所' }, 7: { leftPct: 30, topPct: 46, label: '民宅' }, 8: { leftPct: 74, topPct: 44, label: '銀行' }, 9: { leftPct: 58, topPct: 62, label: '商店' }, 10: { leftPct: 62, topPct: 34, label: '教會' }, 11: { leftPct: 16, topPct: 36, label: '占卜師' } },
  city_pasai: { 0: { leftPct: 44, topPct: 48, label: '市集' }, 1: { leftPct: 32, topPct: 58, label: '酒館' }, 2: { leftPct: 40, topPct: 68, label: '造船廠' }, 3: { leftPct: 66, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 64, topPct: 32, label: '旅店' }, 5: { leftPct: 24, topPct: 28, label: '皇宮' }, 6: { leftPct: 64, topPct: 48, label: '事務所' }, 7: { leftPct: 26, topPct: 46, label: '民宅' }, 8: { leftPct: 76, topPct: 40, label: '銀行' }, 9: { leftPct: 50, topPct: 60, label: '商店' }, 10: { leftPct: 40, topPct: 34, label: '教會' }, 11: { leftPct: 48, topPct: 22, label: '占卜師' } },
  city_sunda: { 0: { leftPct: 44, topPct: 50, label: '市集' }, 1: { leftPct: 26, topPct: 59, label: '酒館' }, 2: { leftPct: 52, topPct: 74, label: '造船廠' }, 3: { leftPct: 40, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 58, topPct: 40, label: '旅店' }, 5: { leftPct: 56, topPct: 24, label: '皇宮' }, 6: { leftPct: 56, topPct: 58, label: '事務所' }, 7: { leftPct: 28, topPct: 44, label: '民宅' }, 8: { leftPct: 70, topPct: 50, label: '銀行' }, 9: { leftPct: 68, topPct: 62, label: '商店' }, 10: { leftPct: 40, topPct: 34, label: '教會' }, 11: { leftPct: 22, topPct: 26, label: '占卜師' } },
  city_calicut: { 0: { leftPct: 46, topPct: 48, label: '市集' }, 1: { leftPct: 26, topPct: 59, label: '酒館' }, 2: { leftPct: 52, topPct: 74, label: '造船廠' }, 3: { leftPct: 40, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 28, label: '旅店' }, 5: { leftPct: 76, topPct: 26, label: '皇宮' }, 6: { leftPct: 58, topPct: 40, label: '事務所' }, 7: { leftPct: 28, topPct: 38, label: '民宅' }, 8: { leftPct: 14, topPct: 46, label: '銀行' }, 9: { leftPct: 60, topPct: 58, label: '商店' }, 10: { leftPct: 72, topPct: 44, label: '教會' }, 11: { leftPct: 18, topPct: 32, label: '占卜師' } },
  city_bangka: { 0: { leftPct: 44, topPct: 46, label: '市集' }, 1: { leftPct: 28, topPct: 52, label: '酒館' }, 2: { leftPct: 40, topPct: 66, label: '造船廠' }, 3: { leftPct: 54, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 36, topPct: 32, label: '旅店' }, 5: { leftPct: 28, topPct: 22, label: '皇宮' }, 6: { leftPct: 66, topPct: 42, label: '事務所' }, 7: { leftPct: 24, topPct: 36, label: '民宅' }, 8: { leftPct: 46, topPct: 56, label: '銀行' }, 9: { leftPct: 62, topPct: 56, label: '商店' }, 10: { leftPct: 62, topPct: 24, label: '教會' }, 11: { leftPct: 48, topPct: 26, label: '占卜師' } },
  city_hanoi: { 0: { leftPct: 38, topPct: 44, label: '市集' }, 1: { leftPct: 24, topPct: 54, label: '酒館' }, 2: { leftPct: 34, topPct: 59, label: '造船廠' }, 3: { leftPct: 42, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 52, topPct: 38, label: '旅店' }, 5: { leftPct: 20, topPct: 22, label: '皇宮' }, 6: { leftPct: 76, topPct: 52, label: '事務所' }, 7: { leftPct: 24, topPct: 38, label: '民宅' }, 8: { leftPct: 64, topPct: 44, label: '銀行' }, 9: { leftPct: 56, topPct: 58, label: '商店' }, 10: { leftPct: 44, topPct: 24, label: '教會' }, 11: { leftPct: 68, topPct: 26, label: '占卜師' } },
  city_changan: { 0: { leftPct: 60, topPct: 44, label: '市集' }, 1: { leftPct: 28, topPct: 59, label: '酒館' }, 2: { leftPct: 64, topPct: 74, label: '造船廠' }, 3: { leftPct: 44, topPct: 76, label: '港灣碼頭' }, 4: { leftPct: 68, topPct: 34, label: '旅店' }, 5: { leftPct: 44, topPct: 56, label: '皇宮' }, 6: { leftPct: 62, topPct: 56, label: '事務所' }, 7: { leftPct: 26, topPct: 34, label: '民宅' }, 8: { leftPct: 30, topPct: 48, label: '銀行' }, 9: { leftPct: 56, topPct: 66, label: '商店' }, 10: { leftPct: 46, topPct: 34, label: '教會' }, 11: { leftPct: 18, topPct: 56, label: '占卜師' } },
  city_sakai: { 0: { leftPct: 56, topPct: 44, label: '市集' }, 1: { leftPct: 28, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 78, label: '造船廠' }, 3: { leftPct: 46, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 34, label: '旅店' }, 5: { leftPct: 76, topPct: 32, label: '皇宮' }, 6: { leftPct: 76, topPct: 56, label: '事務所' }, 7: { leftPct: 24, topPct: 50, label: '民宅' }, 8: { leftPct: 66, topPct: 50, label: '銀行' }, 9: { leftPct: 60, topPct: 62, label: '商店' }, 10: { leftPct: 34, topPct: 38, label: '教會' }, 11: { leftPct: 68, topPct: 24, label: '占卜師' } },
  city_istanbul: { 0: { leftPct: 52, topPct: 40, label: '市集' }, 1: { leftPct: 32, topPct: 48, label: '酒館' }, 2: { leftPct: 26, topPct: 59, label: '造船廠' }, 3: { leftPct: 44, topPct: 58, label: '港灣碼頭' }, 4: { leftPct: 38, topPct: 30, label: '旅店' }, 5: { leftPct: 66, topPct: 20, label: '皇宮' }, 6: { leftPct: 66, topPct: 44, label: '事務所' }, 7: { leftPct: 28, topPct: 24, label: '民宅' }, 8: { leftPct: 20, topPct: 32, label: '銀行' }, 9: { leftPct: 56, topPct: 54, label: '商店' }, 10: { leftPct: 50, topPct: 16, label: '教會' }, 11: { leftPct: 36, topPct: 16, label: '占卜師' } },
  city_london: { 0: { leftPct: 42, topPct: 52, label: '市集' }, 1: { leftPct: 28, topPct: 54, label: '酒館' }, 2: { leftPct: 40, topPct: 74, label: '造船廠' }, 3: { leftPct: 48, topPct: 66, label: '港灣碼頭' }, 4: { leftPct: 34, topPct: 34, label: '旅店' }, 5: { leftPct: 22, topPct: 22, label: '皇宮' }, 6: { leftPct: 60, topPct: 48, label: '事務所' }, 7: { leftPct: 46, topPct: 38, label: '民宅' }, 8: { leftPct: 76, topPct: 40, label: '銀行' }, 9: { leftPct: 58, topPct: 60, label: '商店' }, 10: { leftPct: 68, topPct: 30, label: '教會' }, 11: { leftPct: 50, topPct: 18, label: '占卜師' } },
  city_alexandria: { 0: { leftPct: 44, topPct: 52, label: '市集' }, 1: { leftPct: 32, topPct: 58, label: '酒館' }, 2: { leftPct: 40, topPct: 76, label: '造船廠' }, 3: { leftPct: 48, topPct: 68, label: '港灣碼頭' }, 4: { leftPct: 60, topPct: 44, label: '旅店' }, 5: { leftPct: 64, topPct: 24, label: '皇宮' }, 6: { leftPct: 68, topPct: 52, label: '事務所' }, 7: { leftPct: 26, topPct: 38, label: '民宅' }, 8: { leftPct: 44, topPct: 34, label: '銀行' }, 9: { leftPct: 58, topPct: 60, label: '商店' }, 10: { leftPct: 20, topPct: 26, label: '教會' }, 11: { leftPct: 76, topPct: 36, label: '占卜師' } },
  city_venice: { 0: { leftPct: 50, topPct: 56, label: '市集' }, 1: { leftPct: 34, topPct: 59, label: '酒館' }, 2: { leftPct: 60, topPct: 74, label: '造船廠' }, 3: { leftPct: 44, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 24, topPct: 52, label: '旅店' }, 5: { leftPct: 66, topPct: 40, label: '皇宮' }, 6: { leftPct: 74, topPct: 52, label: '事務所' }, 7: { leftPct: 22, topPct: 32, label: '民宅' }, 8: { leftPct: 36, topPct: 44, label: '銀行' }, 9: { leftPct: 58, topPct: 64, label: '商店' }, 10: { leftPct: 44, topPct: 22, label: '教會' }, 11: { leftPct: 60, topPct: 26, label: '占卜師' } },
  city_kochi: { 0: { leftPct: 44, topPct: 56, label: '市集' }, 1: { leftPct: 23, topPct: 59, label: '酒館' }, 2: { leftPct: 56, topPct: 74, label: '造船廠' }, 3: { leftPct: 42, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 54, topPct: 46, label: '旅店' }, 5: { leftPct: 36, topPct: 42, label: '皇宮' }, 6: { leftPct: 72, topPct: 54, label: '事務所' }, 7: { leftPct: 48, topPct: 32, label: '民宅' }, 8: { leftPct: 24, topPct: 50, label: '銀行' }, 9: { leftPct: 64, topPct: 64, label: '商店' }, 10: { leftPct: 18, topPct: 24, label: '教會' }, 11: { leftPct: 62, topPct: 38, label: '占卜師' } },
  city_nagasaki: { 0: { leftPct: 42, topPct: 50, label: '市集' }, 1: { leftPct: 28, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 78, label: '造船廠' }, 3: { leftPct: 46, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 50, topPct: 42, label: '旅店' }, 5: { leftPct: 16, topPct: 22, label: '皇宮' }, 6: { leftPct: 72, topPct: 50, label: '事務所' }, 7: { leftPct: 30, topPct: 32, label: '民宅' }, 8: { leftPct: 14, topPct: 40, label: '銀行' }, 9: { leftPct: 60, topPct: 60, label: '商店' }, 10: { leftPct: 62, topPct: 36, label: '教會' }, 11: { leftPct: 76, topPct: 34, label: '占卜師' } },
  region_1_mideast: { 0: { leftPct: 50, topPct: 52, label: '市集' }, 1: { leftPct: 32, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 78, label: '造船廠' }, 3: { leftPct: 48, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 58, topPct: 40, label: '旅店' }, 5: { leftPct: 38, topPct: 32, label: '皇宮' }, 6: { leftPct: 68, topPct: 46, label: '事務所' }, 7: { leftPct: 64, topPct: 30, label: '民宅' }, 8: { leftPct: 24, topPct: 42, label: '銀行' }, 9: { leftPct: 62, topPct: 62, label: '商店' }, 10: { leftPct: 30, topPct: 18, label: '教會' }, 11: { leftPct: 44, topPct: 24, label: '占卜師' } },
  region_2_africa: { 0: { leftPct: 48, topPct: 52, label: '市集' }, 1: { leftPct: 28, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 79, label: '造船廠' }, 3: { leftPct: 44, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 58, topPct: 36, label: '旅店' }, 5: { leftPct: 32, topPct: 38, label: '皇宮' }, 6: { leftPct: 62, topPct: 46, label: '事務所' }, 7: { leftPct: 50, topPct: 28, label: '民宅' }, 8: { leftPct: 16, topPct: 42, label: '銀行' }, 9: { leftPct: 74, topPct: 56, label: '商店' }, 10: { leftPct: 14, topPct: 22, label: '教會' }, 11: { leftPct: 34, topPct: 20, label: '占卜師' } },
  region_3_india: { 0: { leftPct: 44, topPct: 52, label: '市集' }, 1: { leftPct: 24, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 79, label: '造船廠' }, 3: { leftPct: 40, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 58, topPct: 38, label: '旅店' }, 5: { leftPct: 40, topPct: 24, label: '皇宮' }, 6: { leftPct: 68, topPct: 48, label: '事務所' }, 7: { leftPct: 46, topPct: 36, label: '民宅' }, 8: { leftPct: 26, topPct: 40, label: '銀行' }, 9: { leftPct: 58, topPct: 60, label: '商店' }, 10: { leftPct: 20, topPct: 20, label: '教會' }, 11: { leftPct: 62, topPct: 24, label: '占卜師' } },
  region_4_seasia: { 0: { leftPct: 46, topPct: 52, label: '市集' }, 1: { leftPct: 26, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 79, label: '造船廠' }, 3: { leftPct: 42, topPct: 70, label: '港灣碼頭' }, 4: { leftPct: 56, topPct: 38, label: '旅店' }, 5: { leftPct: 34, topPct: 30, label: '皇宮' }, 6: { leftPct: 64, topPct: 46, label: '事務所' }, 7: { leftPct: 42, topPct: 38, label: '民宅' }, 8: { leftPct: 22, topPct: 42, label: '銀行' }, 9: { leftPct: 76, topPct: 54, label: '商店' }, 10: { leftPct: 18, topPct: 22, label: '教會' }, 11: { leftPct: 50, topPct: 24, label: '占卜師' } },
  region_5_eastasia: { 0: { leftPct: 44, topPct: 56, label: '市集' }, 1: { leftPct: 30, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 78, label: '造船廠' }, 3: { leftPct: 52, topPct: 74, label: '港灣碼頭' }, 4: { leftPct: 62, topPct: 46, label: '旅店' }, 5: { leftPct: 28, topPct: 38, label: '皇宮' }, 6: { leftPct: 68, topPct: 56, label: '事務所' }, 7: { leftPct: 48, topPct: 40, label: '民宅' }, 8: { leftPct: 20, topPct: 56, label: '銀行' }, 9: { leftPct: 62, topPct: 66, label: '商店' }, 10: { leftPct: 44, topPct: 26, label: '教會' }, 11: { leftPct: 14, topPct: 20, label: '占卜師' } },
  region_6_newworld: { 0: { leftPct: 54, topPct: 56, label: '市集' }, 1: { leftPct: 28, topPct: 59, label: '酒館' }, 2: { leftPct: 40, topPct: 81, label: '造船廠' }, 3: { leftPct: 44, topPct: 72, label: '港灣碼頭' }, 4: { leftPct: 48, topPct: 40, label: '旅店' }, 5: { leftPct: 32, topPct: 44, label: '皇宮' }, 6: { leftPct: 68, topPct: 48, label: '事務所' }, 7: { leftPct: 64, topPct: 32, label: '民宅' }, 8: { leftPct: 16, topPct: 50, label: '銀行' }, 9: { leftPct: 66, topPct: 66, label: '商店' }, 10: { leftPct: 24, topPct: 30, label: '教會' }, 11: { leftPct: 58, topPct: 18, label: '占卜師' } },
  lisbon: DEFAULT_TOWN_HOTSPOTS,
};

function hotspotsForBackdrop(backdropKey: string): Record<number, HotspotPoint> {
  return TOWN_HOTSPOTS_BY_BACKDROP[backdropKey] ?? DEFAULT_TOWN_HOTSPOTS;
}

/** Public read-only accessor for measured 12-door panorama hotspots (verification & debugging). */
export function townHotspotsForBackdrop(backdropKey: string): Record<number, { leftPct: number; topPct: number; label?: string }> {
  return hotspotsForBackdrop(backdropKey);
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
  private endingAutoPlay = false;
  private endingAutoNextAt = 0;
  private endingHeadlineEl: HTMLElement | null = null;
  private endingSubEl: HTMLElement | null = null;
  private endingCountEl: HTMLElement | null = null;
  private endingAutoBtn: HTMLButtonElement | null = null;
  private seaRoutePanelOpen = false;
  private seaRouteRegionFilter = -1;
  private ngDetailIdx = 0;
  private currentCruise: SeaCruiseState | null = null;
  private quickSupplyState: QuickSupplySnapshot | null = null;
  private supplyOilActive = false;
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
  private seaChartSelPort: number | null = null;
  private seaChartBase: HTMLCanvasElement | null = null;
  private seaChartLastDrawAt = -1e9;
  private seaChartForceDraw = true;
  private portMapSelDoor: number | null = null;
  private portMapLastDrawAt = -1e9;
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
    void this.loadSeaChartWorld();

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

    const blTopBtn = document.createElement('button');
    blTopBtn.className = 'ctrl-btn';
    blTopBtn.id = 'ctrl-backlog-btn';
    blTopBtn.textContent = '記錄';
    blTopBtn.title = '查看對話記錄與航海見聞錄（重看剛才看過的原文）';
    blTopBtn.onclick = () => this.setBacklogOpen(true);
    this.controlStrip.appendChild(blTopBtn);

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
    return this.bootCompleted && snap.armed && !snap.newGame && !snap.saveLoad && !snap.sessionEnd
      && snap.scene !== 'title' && snap.scene !== 'story' && snap.scene !== 'duel' && snap.scene !== 'battle'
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
    // Fast path: already identical in both length and element identity at every position.
    let same = this.contentEl.childElementCount === kids.length;
    if (same) {
      for (let i = 0; i < kids.length; i++) {
        if (this.contentEl.children[i] !== kids[i]) { same = false; break; }
      }
    }
    if (same) return;
    // Minimal-diff in-place reconciliation: NEVER blanket replaceChildren (which detaches already-mounted
    // buttons mid-click even when their own node identity didn't change). Remove only unwanted nodes, then
    // insert/move only out-of-place nodes via insertBefore so settled siblings are never touched by the DOM.
    const wantSet = new Set(kids);
    for (const c of Array.from(this.contentEl.children) as HTMLElement[]) {
      if (!wantSet.has(c)) this.contentEl.removeChild(c);
    }
    let domPos = 0;
    for (let i = 0; i < kids.length; i++) {
      const want = kids[i];
      const atPos = this.contentEl.children[domPos] || null;
      if (atPos === want) { domPos++; continue; }
      this.contentEl.insertBefore(want, atPos);
      domPos++;
    }
    this.lastContentSignature = kids.length ? 'mounted' : '';
  }

  render(snap: ModelSnapshot, timeSec: number, route: ActiveRoute | null, dosVisible = false, seaCruise: SeaCruiseState | null = null): void {
    this.lastSnap = snap;
    this.currentCruise = seaCruise;
    void timeSec;
    // Hide sea compass (and mobile wind chip) while a menu / yes-no / text box is active on sea so overlay menus are never covered.
    const seaMenuOpenNow = !!snap.sea && snap.hud.portIndex === 0xff && snap.scene !== 'battle' && snap.scene !== 'duel'
      && (snap.menu.open || !!snap.yesNoPrompt || !!snap.waitState.boxWaiting || !!snap.menuHandlerOnStack);
    if (typeof document !== 'undefined') document.documentElement.classList.toggle('sea-menu-open', seaMenuOpenNow);
    this.bootBanner.classList.toggle('done', this.bootCompleted);

    const lostErr = snap.lost > 0;
    this.healthDot.className = 'health-dot' + (lostErr ? ' err' : !snap.armed ? ' warn' : '');
    // Hide internal debug scene/fallback tags from normal players (keep health dot); show text only with ?debug=1
    const debugOn = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === '1';
    const scLabel = snap.scene || 'boot';
    const healthLabel = !debugOn ? '' : (lostErr ? `${scLabel} lost:${snap.lost}` : `${scLabel}${snap.fallbackReason && snap.fallbackKind !== 'none' ? ' · ' + snap.fallbackReason : ''}`);
    if (this.healthText.textContent !== healthLabel) this.healthText.textContent = healthLabel;
    this.supplyOilActive = !!snap.supply;

    this.root.style.setProperty('--azulejo', cultureAccentColor(snap.hud.cultureRegion));

    // Drawer policy: never left open over title, story, save/load, new game, or boot
    if (this.drawerOpen && !this.isDrawerAllowed(snap)) {
      this.drawerOpen = false;
      if (this.drawerEl) { this.drawerEl.remove(); this.drawerEl = null; }
    }
    this.renderInfoDrawer(snap);
    this.renderMarketIntelModal(snap);
    this.renderTradeRunPill();
    this.renderBacklogModal(snap);
    this.renderSaveBackupsModal(snap);

    if (snap.sessionEnd) {
      this.mountChildren([this.buildEndingTheater(snap)]);
      this.renderEndingLive(snap);
      this.minimapCanvas = null;
      this.minimapCtx = null;
      this.playerMarkerEl = null;
      return;
    }

    if (dosVisible || !snap.covered) {
      this.supplyOilActive = false;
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
    if (snap.scene === 'title' && !snap.envSettings && !snap.ratioPanel && !snap.nameGrid && !snap.landSelect && !snap.listPicker && !snap.gridPicker && !snap.numPad) {
      nodes.push(this.buildTitleScreen(snap));
      this.mountChildren(nodes);
      return;
    }

    if (snap.supply) {
      // Full-oil harbor 補給: dedicated oil supply grid + optional modal oil numeric keypad on top,
      // plus the existing quick-supply bar (all nodes are section-cached references).
      // Omit TopHUD in this branch so portrait HUD (fixed below canvas at y~261) never overlaps the panel.
      this.minimapCanvas = null; this.minimapCtx = null; this.playerMarkerEl = null;
      nodes.push(this.buildSupplyPanel(snap));
      if (snap.numPad) nodes.push(this.buildNumPadDialog(snap));
      if (this.quickSupplyState?.contextOpen) nodes.push(this.buildQuickSupplyBar(this.quickSupplyState));
      this.mountChildren(nodes);
      return;
    }

    // Title menu dispatch (0FEA:72CF call -> return IP 0x72D2) stays on stack for all title subscreens (title 環境設定 etc. report scene 'system_menu'/'command_menu').
    const inTitleFlowStack = snap.scene === 'title' || (snap.frames || []).some((f) => f === '0FEA:72D2' || f === '0FEA:72D3');
    // Omit redundant global TopHUD on full oil sub-panels/modals and on battle/duel (which have dedicated HUD bars).
    const omitGlobalHud = inTitleFlowStack || !!snap.envSettings || !!snap.seaChart || !!snap.portMap || snap.scene === 'battle' || snap.scene === 'duel';
    if (snap.hud.initialized && !omitGlobalHud) nodes.push(this.buildTopHud(snap));

    // Dedicated F1 oil sub-screen panels (each owns its full panel layout; no overlapping rails/compass/dialogue).
    if (snap.infoViewer) {
      this.minimapCanvas = null; this.minimapCtx = null; this.playerMarkerEl = null;
      nodes.push(this.buildInfoViewer(snap));
      this.mountChildren(nodes);
      return;
    }
    if (snap.voyageLog) {
      this.minimapCanvas = null; this.minimapCtx = null; this.playerMarkerEl = null;
      nodes.push(this.buildVoyageLog(snap));
      this.mountChildren(nodes);
      return;
    }
    if (snap.seaChart) {
      this.minimapCanvas = null; this.minimapCtx = null; this.playerMarkerEl = null;
      nodes.push(this.buildSeaChart(snap));
      this.mountChildren(nodes);
      return;
    }
    if (snap.portMap) {
      this.minimapCanvas = null; this.minimapCtx = null; this.playerMarkerEl = null;
      nodes.push(this.buildPortMap(snap));
      this.mountChildren(nodes);
      return;
    }

    // Oil sub-screen widgets (name grid, env settings, ratio sliders, list_menu selector, numeric keypad,
    // character_select grid) take precedence over menus/rails/compass/dialogue so nothing overlaps.
    if (snap.nameGrid || snap.envSettings || snap.ratioPanel || snap.listPicker || snap.numPad || snap.gridPicker) {
      const w = snap.nameGrid
        ? this.buildNameGridPanel(snap)
        : snap.envSettings
          ? this.buildEnvSettingsPanel(snap)
          : snap.ratioPanel
            ? this.buildRatioPanel(snap)
            : snap.numPad
              ? this.buildNumPadDialog(snap)
              : snap.listPicker
                ? this.buildListPicker(snap)
                : this.buildGridPicker(snap);
      if (w) {
        if (snap.listPicker) w.classList.toggle('lp-price-mode', !!snap.marketTrade?.priceListLive);
        if (snap.gridPicker) {
          const dock = !!(snap.marketTrade?.buyGridActive || snap.marketTrade?.sellGoodsGridLive);
          w.classList.toggle('gp-side-docked', dock);
          nodes.push(w);
          if (snap.marketTrade?.buyGridActive) nodes.push(this.buildMarketBuySidePanel(snap));
          else if (snap.marketTrade?.sellGoodsGridLive) nodes.push(this.buildMarketSellSidePanel(snap));
        } else {
          nodes.push(w);
          if (snap.listPicker && snap.marketTrade?.priceListLive) nodes.push(this.buildMarketPriceBoard(snap));
        }
      }
      this.mountChildren(nodes);
      return;
    }

    if (snap.gambleOil) {
      // Gambling oil fallback branch (only reached when no higher-priority subpanel widget is mounted above).
      this.minimapCanvas = null; this.minimapCtx = null; this.playerMarkerEl = null;
      if (snap.yesNoPrompt) {
        nodes.push(this.buildYesNoBar(snap));
      } else if (snap.numPad) {
        nodes.push(this.buildNumPadDialog(snap));
      } else if (snap.menu.open && snap.menu.verified && this.isRenderableMenu(snap) && snap.menu.kind !== 'yesno' && !snap.waitState.boxWaiting) {
        nodes.push(this.buildFacilityMenu(snap));
      } else if (snap.waitState.boxWaiting) {
        this.pushDialogueWithCg(nodes, snap);
      } else {
        nodes.push(this.buildGambleStatusCard(snap));
      }
      this.mountChildren(nodes);
      return;
    }

    if (snap.landSelect) {
      this.minimapCanvas = null; this.minimapCtx = null; this.playerMarkerEl = null;
      nodes.push(this.buildLandSelectPanel(snap));
      this.mountChildren(nodes);
      return;
    }

    if (snap.infoScreensOil || snap.infoMenuOil) {
      // 隨身物 info_screens scope: verified sub-menus, prompts and text boxes in oil; item card redraw gaps show
      // clean town/ocean oil backdrop only (a few hundred ms until sub_menu_run/list_menu opens), never DOS.
      this.minimapCanvas = null; this.minimapCtx = null; this.playerMarkerEl = null;
      if (snap.yesNoPrompt) {
        nodes.push(this.buildYesNoBar(snap));
      } else if (snap.menu.open && snap.menu.verified && this.isRenderableMenu(snap) && snap.menu.kind !== 'yesno' && !snap.waitState.boxWaiting) {
        nodes.push(this.buildFacilityMenu(snap));
      } else if (snap.waitState.boxWaiting) {
        this.pushDialogueWithCg(nodes, snap);
      }
      this.mountChildren(nodes);
      return;
    }

    if (snap.departOil) {
      // Harbor 出航 flow: yes/no prompt, verified menu, text box, or oil status card on harbor backdrop.
      this.minimapCanvas = null; this.minimapCtx = null; this.playerMarkerEl = null;
      if (snap.yesNoPrompt) {
        nodes.push(this.buildYesNoBar(snap));
      } else if (snap.menu.open && snap.menu.verified && this.isRenderableMenu(snap) && snap.menu.kind !== 'yesno' && !snap.waitState.boxWaiting) {
        nodes.push(this.buildFacilityMenu(snap));
      } else if (snap.waitState.boxWaiting) {
        this.pushDialogueWithCg(nodes, snap);
      } else {
        nodes.push(this.buildDepartStatusCard(snap));
      }
      this.mountChildren(nodes);
      return;
    }

    if (isTown) {
      // When a command/system/info/fleet menu or verified facility menu is open on the right side,
      // never mount the town door rail / hint / pins on top of it (they would cover menu labels).
      const menuOverlayActive = isTownMenu(snap) || snap.menu.open || snap.yesNoPrompt;
      // User opted out of the town simulated minimap (2026-12-26): it covered too much of the oil panorama.
      // Never mount #town-minimap-wrap (and keep minimap canvas refs null so zero per-frame minimap redraw work).
      const sidePanelsActive = !menuOverlayActive && !snap.waitState.boxWaiting;
      this.minimapCanvas = null;
      this.minimapCtx = null;
      if (sidePanelsActive) {
        nodes.push(this.buildTownPinsAndMarker(snap, route));
        if (snap.economy) nodes.push(this.buildTownEcoCard(snap));
      } else {
        this.playerMarkerEl = null;
      }
      if (snap.yesNoPrompt) {
        nodes.push(this.buildYesNoBar(snap));
      } else if (snap.menu.open && !snap.waitState.boxWaiting && this.isRenderableMenu(snap) && snap.menu.kind !== 'yesno') {
        nodes.push(this.buildFacilityMenu(snap));
      }
      if (sidePanelsActive) {
        nodes.push(this.buildTownRail(snap));
        if (snap.hud.portIndex < 130 && snap.scene === 'port') nodes.push(this.buildQuickSaveBar(snap));
        nodes.push(this.buildTownHint(snap, route));
      }
      if (snap.waitState.boxWaiting && !snap.yesNoPrompt) {
        this.pushDialogueWithCg(nodes, snap);
      }
      this.mountChildren(nodes);
      this.updateTownLiveElements(snap, route);
      return;
    }

    if (isSea && snap.sea) {
      nodes.push(this.buildSeaHud(snap));
      if (snap.waitState.boxWaiting && !snap.menu.open && !snap.yesNoPrompt) {
        this.pushDialogueWithCg(nodes, snap);
      }
      if (snap.menu.open && !snap.waitState.boxWaiting && this.isRenderableMenu(snap)) {
        if (snap.yesNoPrompt) nodes.push(this.buildYesNoBar(snap));
        else nodes.push(this.buildFacilityMenu(snap));
      } else if (snap.yesNoPrompt) {
        nodes.push(this.buildYesNoBar(snap));
      }
      if (!snap.waitState.boxWaiting) nodes.push(this.buildSeaCompass(snap));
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
      } else if (snap.yesNoPrompt) {
        nodes.push(this.buildYesNoBar(snap));
      }
      // On mobile layouts, when 8-item menu or yes/no bar is open, omit bottom prompt bar so menu/yesno never overlaps it.
      const nonDeskLay = typeof document !== 'undefined' && document.documentElement.dataset.layout !== 'desktop';
      if (!(nonDeskLay && ((snap.menu.open && !(snap.battle && snap.battle.selectingGrid)) || snap.yesNoPrompt))) {
        nodes.push(this.buildBattlePrompt(snap));
      }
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
      } else if (snap.yesNoPrompt) {
        nodes.push(this.buildYesNoBar(snap));
      } else {
        this.pushDialogueWithCg(nodes, snap);
      }
      this.mountChildren(nodes);
      return;
    }
    // Mutually exclusive overlay choices: never stack #yesno-bar / #facility-menu on top of #dialogue-box,
    // and never mount a fake non-waiting dialogue box just because dialogue.lines still holds old text.
    if (snap.yesNoPrompt) {
      nodes.push(this.buildYesNoBar(snap));
    } else if (snap.menu.open && this.isRenderableMenu(snap) && snap.menu.kind !== 'yesno' && !snap.waitState.boxWaiting) {
      nodes.push(this.buildFacilityMenu(snap));
    } else if (snap.waitState.boxWaiting) {
      this.pushDialogueWithCg(nodes, snap);
    }
    if (this.quickSupplyState?.contextOpen) {
      nodes.push(this.buildQuickSupplyBar(this.quickSupplyState));
    }
    this.mountChildren(nodes);
  }

  private buildLandSelectPanel(snap: ModelSnapshot): HTMLElement {
    const ls = snap.landSelect!;
    const el = this.section('landSelectPanel', 'landSelectFixedV1', () => {
      const box = document.createElement('div');
      box.id = 'land-select-panel';
      box.dataset.secId = 'landSelectPanel';
      box.className = 'brass-panel ls-panel';
      box.style.pointerEvents = 'auto';
      const h = document.createElement('div');
      h.className = 'ls-head';
      const title = document.createElement('div');
      title.className = 'ls-title';
      title.textContent = '登陸 · 選擇登陸點';
      const closeB = document.createElement('button');
      closeB.type = 'button';
      closeB.className = 'ls-close-btn menu-esc-btn';
      closeB.textContent = '取消登陸 [ESC]';
      closeB.onclick = () => this.input.closeLandSelector();
      h.append(title, closeB);
      const hint = document.createElement('div');
      hint.className = 'ls-hint';
      hint.dataset.lsHint = '1';
      const grid = document.createElement('div');
      grid.className = 'ls-grid';
      grid.dataset.lsGrid = '1';
      box.append(h, hint, grid);
      return box;
    });
    const hintEl = el.querySelector<HTMLElement>('[data-ls-hint]');
    if (hintEl) hintEl.textContent = `附近海域偵測到 ${ls.count} 個可登陸點（內核機器碼候選）：點選後由原創判斷登陸與是否發現補給村`;
    const grid = el.querySelector<HTMLElement>('[data-ls-grid]')!;
    if (grid.childElementCount !== ls.count) {
      grid.replaceChildren();
      for (let i = 0; i < ls.count; i++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ls-card';
        b.dataset.landIdx = String(i);
        const nm = document.createElement('div');
        nm.className = 'ls-card-title';
        nm.textContent = `登陸點 ${i + 1}`;
        const xy = document.createElement('div');
        xy.className = 'ls-card-xy';
        xy.dataset.lsXy = '1';
        b.append(nm, xy);
        b.onclick = () => { void this.input.selectLandCandidate(i); };
        grid.appendChild(b);
      }
    }
    const cards = grid.querySelectorAll<HTMLButtonElement>('.ls-card');
    cards.forEach((b, i) => {
      const p = ls.points[i];
      const xy = b.querySelector<HTMLElement>('[data-ls-xy]');
      const t = p ? `局部圖座標 (${p.x}, ${p.y})` : '';
      if (xy && xy.textContent !== t) xy.textContent = t;
      b.classList.toggle('selected', i === ls.cursor);
    });
    return el;
  }

  private buildDepartStatusCard(snap: ModelSnapshot): HTMLElement {
    const el = this.section('departStatusCard', 'departStatusCardFixedV1', () => {
      const box = document.createElement('div');
      box.id = 'depart-oil-card';
      box.dataset.secId = 'departStatusCard';
      box.className = 'brass-panel gamble-status-card';
      box.style.pointerEvents = 'auto';
      const t = document.createElement('div');
      t.className = 'gs-title';
      t.textContent = '港 · 出航準備';
      const n = document.createElement('div');
      n.className = 'gs-note';
      n.textContent = '正在由原版核對艦隊水糧、船員與可航行天數…';
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'depart-continue-btn';
      b.textContent = '繼續 [Enter]';
      b.onclick = () => { void this.input.advanceDialogue(); };
      box.append(t, n, b);
      return box;
    });
    return el;
  }

  private buildGambleStatusCard(snap: ModelSnapshot): HTMLElement {
    const el = this.section('gambleStatusCard', 'gambleStatusCardFixedV1', () => {
      const box = document.createElement('div');
      box.id = 'gamble-status-card';
      box.dataset.secId = 'gambleStatusCard';
      box.className = 'brass-panel gamble-status-card';
      box.style.pointerEvents = 'auto';
      const t = document.createElement('div');
      t.className = 'gs-title';
      t.textContent = '酒館賭局 · 動畫與結算中';
      const n = document.createElement('div');
      n.className = 'gs-note';
      n.textContent = '正在執行原版骰子 / 牌局與結算流程…若停在此畫面請點下方按鈕繼續。';
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'gs-continue-btn';
      b.textContent = '繼續 [Enter]';
      b.onclick = () => { void this.input.advanceDialogue(); };
      box.append(t, n, b);
      return box;
    });
    return el;
  }

  private buildSupplyPanel(snap: ModelSnapshot): HTMLElement {
    const sp = snap.supply!;
    const el = this.section('supplyPanel', 'supplyPanelFixedOuterV1', () => {
      const panel = document.createElement('div');
      panel.id = 'supply-panel';
      panel.dataset.secId = 'supplyPanel';
      panel.className = 'brass-panel sp-panel';
      panel.style.pointerEvents = 'auto';

      const head = document.createElement('div');
      head.className = 'sp-head';
      const title = document.createElement('div');
      title.className = 'sp-title';
      title.textContent = '港口補給 · 水糧資材裝卸';
      const money = document.createElement('span');
      money.className = 'sp-money';
      money.dataset.spMoney = '1';
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.id = 'sp-close-btn';
      closeBtn.textContent = '返回港菜單 [ESC]';
      closeBtn.onclick = () => this.cb.onSupplyEsc?.();
      head.append(title, money, closeBtn);

      const modeBar = document.createElement('div');
      modeBar.className = 'sp-mode-bar';
      const mLoad = document.createElement('button');
      mLoad.type = 'button';
      mLoad.id = 'sp-mode-load';
      mLoad.textContent = '裝上（補充上船）';
      mLoad.onclick = () => { if (!this.currentQsActive()) this.cb.onSupplyMode?.(0); };
      const mUnload = document.createElement('button');
      mUnload.type = 'button';
      mUnload.id = 'sp-mode-unload';
      mUnload.textContent = '卸下（從船取出）';
      mUnload.onclick = () => { if (!this.currentQsActive()) this.cb.onSupplyMode?.(1); };
      const mHint = document.createElement('span');
      mHint.className = 'sp-mode-hint';
      mHint.dataset.spModeHint = '1';
      modeBar.append(mLoad, mUnload, mHint);

      const tableWrap = document.createElement('div');
      tableWrap.className = 'sp-table-wrap';
      const thead = document.createElement('div');
      thead.className = 'sp-row sp-thead';
      for (const t of ['船名', '艙位(用/容)', '水(桶)', '食物(桶)', '資材', '砲彈']) {
        const c = document.createElement('span');
        c.textContent = t;
        thead.appendChild(c);
      }
      const body = document.createElement('div');
      body.className = 'sp-body';
      body.dataset.spBody = '1';
      tableWrap.append(thead, body);

      const foot = document.createElement('div');
      foot.className = 'sp-foot';
      const ftTxt = document.createElement('div');
      ftTxt.className = 'sp-foot-text';
      ftTxt.textContent = '點數量格由原版開數量鍵盤：水免費，食物與資材/砲彈由原版按港價計費。「卸下」請先切到卸下模式再點格。';
      const exBar = document.createElement('div');
      exBar.className = 'sp-extra-bar';
      const fa = document.createElement('button');
      fa.type = 'button';
      fa.id = 'sp-fill-ammo';
      fa.className = 'mbs-mini-btn';
      fa.textContent = '補滿砲彈';
      fa.title = '走內核「裝上」購買頁把各船砲彈補到內核允許上限（只增不減，彈藥收費由內核計價扣款）';
      fa.onclick = () => { if (!this.currentQsActive()) this.cb.onSupplyColumnFill?.('ammo'); };
      const fl = document.createElement('button');
      fl.type = 'button';
      fl.id = 'sp-fill-lumber';
      fl.className = 'mbs-mini-btn';
      fl.textContent = '補滿資材';
      fl.title = '走內核「裝上」購買頁補資材到內核允許上限（只增不減，收費由內核計價扣款）';
      fl.onclick = () => { if (!this.currentQsActive()) this.cb.onSupplyColumnFill?.('lumber'); };
      const scopeNote = document.createElement('span');
      scopeNote.className = 'sp-scope-note';
      scopeNote.textContent = '範圍跟隨上方快速補給（全艦隊/僅旗艦）';
      exBar.append(fa, fl, scopeNote);
      const bal = document.createElement('div');
      bal.className = 'sp-balance-line';
      bal.dataset.spBalance = '1';
      foot.append(ftTxt, exBar, bal);

      panel.append(head, modeBar, tableWrap, foot);
      return panel;
    });

    const qa = this.currentQsActive();
    const moneyEl = el.querySelector<HTMLElement>('[data-sp-money]');
    if (moneyEl) {
      const mt = `持有金幣 ${sp.money}`;
      if (moneyEl.textContent !== mt) moneyEl.textContent = mt;
    }
    const mLoad = el.querySelector<HTMLButtonElement>('#sp-mode-load');
    const mUnload = el.querySelector<HTMLButtonElement>('#sp-mode-unload');
    if (mLoad) {
      mLoad.classList.toggle('active', sp.mode === 0);
      if (mLoad.disabled !== qa) mLoad.disabled = qa;
    }
    if (mUnload) {
      mUnload.classList.toggle('active', sp.mode === 1);
      if (mUnload.disabled !== qa) mUnload.disabled = qa;
    }
    const mHint = el.querySelector<HTMLElement>('[data-sp-mode-hint]');
    if (mHint) {
      const ht = qa ? '快速補給執行中（手動格已暫時鎖定）' : (sp.mode === 0 ? '目前內核模式：裝上（追加裝船）' : '目前內核模式：卸下（從船艙取出）');
      if (mHint.textContent !== ht) mHint.textContent = ht;
    }

    const body = el.querySelector<HTMLElement>('[data-sp-body]')!;
    if (body.childElementCount !== sp.rows.length) {
      body.replaceChildren();
      for (let r = 0; r < sp.rows.length; r++) {
        const rowEl = document.createElement('div');
        rowEl.className = 'sp-row sp-item-row';
        rowEl.dataset.row = String(r);
        const nm = document.createElement('span');
        nm.className = 'sp-name';
        nm.dataset.spName = '1';
        const cap = document.createElement('span');
        cap.className = 'sp-cap';
        cap.dataset.spCap = '1';
        rowEl.append(nm, cap);
        for (let c = 0; c < 4; c++) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'sp-cell';
          b.dataset.cellIdx = String(r * 4 + c);
          b.dataset.col = String(c);
          const v = document.createElement('span');
          v.className = 'sp-cell-val';
          v.dataset.spVal = '1';
          b.appendChild(v);
          b.onclick = () => {
            if (b.disabled) return;
            const idx = Number(b.dataset.cellIdx);
            if (Number.isFinite(idx)) this.cb.onSupplyCell?.(idx);
          };
          rowEl.appendChild(b);
        }
        body.appendChild(rowEl);
      }
    }
    const cols = ['water', 'food', 'lumber', 'ammo'] as const;
    const rowEls = Array.from(body.children) as HTMLElement[];
    sp.rows.forEach((row, r) => {
      const rowEl = rowEls[r];
      if (!rowEl) return;
      const nm = rowEl.querySelector<HTMLElement>('[data-sp-name]');
      if (nm && nm.textContent !== row.name) nm.textContent = row.name;
      const cap = rowEl.querySelector<HTMLElement>('[data-sp-cap]');
      const capTxt = `${row.used}/${row.cap}`;
      if (cap && cap.textContent !== capTxt) cap.textContent = capTxt;
      const btns = rowEl.querySelectorAll<HTMLButtonElement>('.sp-cell');
      btns.forEach((b, c) => {
        const idx = row.row * 4 + c;
        b.dataset.cellIdx = String(idx);
        const val = row[cols[c]];
        const vs = String(val);
        const vEl = b.querySelector<HTMLElement>('[data-sp-val]');
        if (vEl && vEl.textContent !== vs) vEl.textContent = vs;
        const dis = qa || row.cap <= 0;
        if (b.disabled !== dis) b.disabled = dis;
        b.classList.toggle('selected', !qa && idx === sp.cursor);
      });
    });
    const ammoB = el.querySelector<HTMLButtonElement>('#sp-fill-ammo');
    const lumB = el.querySelector<HTMLButtonElement>('#sp-fill-lumber');
    const colDis = qa || sp.mode !== 0;
    if (ammoB) ammoB.disabled = colDis;
    if (lumB) lumB.disabled = colDis;
    const balEl = el.querySelector<HTMLElement>('[data-sp-balance]');
    if (balEl) {
      const mins = sp.rows.map((r) => ({ name: r.name, w: r.water, f: r.food }));
      const zeroish = mins.filter((r) => r.w === 0 || r.f === 0 || Math.min(r.w, r.f) < 5);
      const fleetMinDur = snap.fleet.length > 0 ? Math.min(...snap.fleet.map((f) => f.durability)) : 100;
      const ammoTot = sp.rows.reduce((a, r) => a + r.ammo, 0);
      const lumTot = sp.rows.reduce((a, r) => a + r.lumber, 0);
      let line = `資材共 ${lumTot} · 砲彈共 ${ammoTot} · 艦隊最低耐久 ${fleetMinDur}%`;
      if (zeroish.length > 0) {
        line += ` · ⚠ 缺水/缺糧警報：${zeroish.map((r) => `${r.name}(水${r.w}/食${r.f})`).join('、')}`;
      } else if (mins.length > 0) {
        const mw = Math.min(...mins.map((r) => r.w)), mf = Math.min(...mins.map((r) => r.f));
        line += ` · 各船最低水 ${mw} / 食 ${mf} 桶`;
      }
      if (balEl.textContent !== line) balEl.textContent = line;
      balEl.classList.toggle('warn', zeroish.length > 0);
    }
    // Highlight water/food cells with critically low buckets (<5) in subtle amber so per-ship imbalance is visible
    el.querySelectorAll<HTMLElement>('.sp-item-row').forEach((rowEl) => {
      const rIdx = Number(rowEl.dataset.row || -1);
      const r = sp.rows[rIdx];
      if (!r) return;
      rowEl.querySelectorAll<HTMLButtonElement>('.sp-cell').forEach((cb) => {
        const col = Number(cb.dataset.col || -1);
        const low = (col === 0 && r.water < 5) || (col === 1 && r.food < 5);
        cb.classList.toggle('sp-low-supply', low);
      });
    });
    return el;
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

    el.classList.toggle('in-dos', qs.contextInDos && !this.supplyOilActive);
    el.classList.toggle('in-covered', !qs.contextInDos && !this.supplyOilActive);
    el.classList.toggle('in-supply-oil', this.supplyOilActive);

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

  private pinnedMenuCursor(snap: ModelSnapshot): number {
    const p = this.input.activeMacroTarget;
    if (p && p.kind === 'menu' && performance.now() - p.at < 8000) return p.index;
    return snap.menu.cursor;
  }

  private pinnedListAbs(absIdx: number, fallback: number): boolean {
    const p = this.input.activeMacroTarget;
    if (p && p.kind === 'list' && performance.now() - p.at < 8000) return absIdx === p.index;
    return absIdx === fallback;
  }

  private pinnedGridIdx(idx: number, fallback: number): boolean {
    const p = this.input.activeMacroTarget;
    if (p && p.kind === 'grid' && performance.now() - p.at < 8000) return idx === p.index;
    return idx === fallback;
  }

  private updateMenuButtonStates(box: HTMLElement, snap: ModelSnapshot): void {
    // Reconcile item button nodes ONLY when item count changes (different menu structure). Same-count label
    // refinements / scene flicker / cursor moves NEVER recreate button nodes (prevents click loss between
    // mousedown and mouseup and avoids transient #facility-menu empty querySelector windows for scripts).
    const wantCount = snap.menu.items.length;
    if (wantCount > 0) {
      const listEl = box.querySelector('.menu-list');
      if (listEl && listEl.querySelectorAll(':scope > .menu-item').length !== wantCount) {
        listEl.replaceWith(this.buildMenuListElement(snap));
      }
    }
    const cur = this.pinnedMenuCursor(snap);
    const btns = Array.from(box.querySelectorAll<HTMLButtonElement>('.menu-item'));
    btns.forEach((btn, idx) => {
      const selected = idx === cur;
      btn.dataset.menuIndex = String(idx);
      btn.classList.toggle('selected', selected);
      const dis = (snap.menu.disabledMask & (1 << idx)) !== 0;
      if (btn.disabled !== dis) btn.disabled = dis;
      const arrow = btn.querySelector('.cursor-arrow') as HTMLElement | null;
      if (arrow) {
        const want = selected ? '▸' : '';
        if (arrow.textContent !== want) arrow.textContent = want;
      }
      const lblSpan = btn.querySelector<HTMLElement>('.menu-item-label') ?? (btn.children[1] as HTMLElement | undefined) ?? null;
      if (lblSpan && snap.menu.items[idx] !== undefined) {
        const wantLbl = compactMenuLabel(snap.menu.items[idx]);
        if (lblSpan.textContent !== wantLbl) lblSpan.textContent = wantLbl;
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
          const cargoPct = s.cargoCap > 0 ? Math.min(100, Math.round((s.cargoUsed / s.cargoCap) * 100)) : 0;
          const goodsHtml = s.goods && s.goods.length > 0
            ? `<div class="ship-goods-row">${s.goods.map((g) => {
                const ico = g.goodsId < 46 ? goodsIconImageUrl(g.goodsId) : null;
                const nm = g.goodsId < 46 ? (GOODS_ICON_NAMES[g.goodsId] ?? `商品${g.goodsId}`) : `貨物${g.goodsId}`;
                return `<span class="ship-goods-chip" title="${escHtml(nm)} ×${g.qty}">${ico ? `<img src="${ico}" alt="" style="width:20px;height:20px;vertical-align:middle;margin-right:2px;">` : ''}${escHtml(nm)} ×${g.qty}</span>`;
              }).join('')}</div>`
            : '<div class="info-card-meta" style="margin-top:4px;">貨艙無貿易商品</div>';
          card.innerHTML = `
            <div class="info-card-head">
              <span class="info-card-title">#${s.slot + 1} ${escHtml(s.name)}</span>
              <span class="info-card-meta">船長：${escHtml(s.captainName)}</span>
            </div>
            <img class="fleet-ship-thumb" src="${shipCardImageUrl(s.shipType)}" alt="" />
            <div class="stat-row"><span>耐久度</span><div class="stat-bar-bg"><div class="stat-bar-fill ${durCls}" style="width:${s.durability}%"></div></div><span>${s.durability}%</span></div>
            <div class="stat-row"><span>艙位</span><div class="stat-bar-bg"><div class="stat-bar-fill gold" style="width:${cargoPct}%"></div></div><span>${s.cargoUsed}/${s.cargoCap}</span></div>
            <div class="supply-pills">
              <div class="supply-pill"><span>水手</span><span>${s.crew}</span></div>
              <div class="supply-pill"><span>火炮</span><span>${s.guns}</span></div>
              <div class="supply-pill"><span>砲彈</span><span>${s.shot}</span></div>
              <div class="supply-pill"><span>淡水</span><span>${s.water}</span></div>
              <div class="supply-pill"><span>糧食</span><span>${s.food}</span></div>
              <div class="supply-pill"><span>木材</span><span>${s.lumber}</span></div>
            </div>
            ${goodsHtml}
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
          return `<span class="skill-pill${has ? ' has' : ''}" title="${escHtml(SKILL_TITLES[idx] ?? sl)}">${sl}</span>`;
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
      navCard.innerHTML = `<div class="info-card-head"><span class="info-card-title">城內設施快速導覽</span><span class="info-card-meta">點選立即前往（門劇情由內核執行）</span></div>`;
      const doorList = document.createElement('div');
      doorList.className = 'port-door-list';
      for (const d of this.sortDoors(snap.town?.doors ?? [])) {
        const row = document.createElement('div');
        row.className = 'port-door-row';
        const statusTxt = d.isSecretHour ? '密商' : d.isOpen ? '營業中' : '打烊';
        const dotCls = d.isSecretHour ? 'door-dot secret' : d.isOpen ? 'door-dot' : 'door-dot closed';
        row.innerHTML = `<span style="display:flex;align-items:center;gap:6px;"><span class="${dotCls}"></span>${escHtml(d.name)} <span class="info-card-meta">${statusTxt} · ${escHtml(doorHoursText(d.doorId))}</span></span>`;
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
          // Never pre-drop clicks on throttled lastSnap: selectMenuItem live-checks menu_loop and count=10 itself.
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
    const ynIdx = this.pinnedMenuCursor(snap);
    el.querySelector<HTMLButtonElement>('#saveload-confirm-yes')?.classList.toggle('selected', ynIdx === 0);
    el.querySelector<HTMLButtonElement>('#saveload-confirm-no')?.classList.toggle('selected', ynIdx === 1);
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
    const itemKey = 'titleUiStableFixedSectionKey';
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
      span.className = 'menu-item-label';
      span.textContent = compactMenuLabel(text);
      btn.append(arrow, span);
      btn.onclick = () => {
        // Delegate directly to selectMenuItem: it validates LIVE DGROUP menu_count, disabled mask and menu_loop
        // presence itself -- never drop a click via a stale closure expectedCount or cached snapshot.
        const liveIdx = Number(btn.dataset.menuIndex ?? String(idx));
        const lbl = (btn.querySelector('.menu-item-label')?.textContent || btn.textContent || '').replace(/[▸\s]/g, '');
        if (this.lastSnap?.scene === 'battle' && lbl.includes('攻擊')) this.lastBattleAttackAt = Date.now();
        void this.input.selectMenuItem(liveIdx);
      };
      list.appendChild(btn);
    });
    return list;
  }

  /** Update embedded keeper oil badge inside a panel header only when block id changes (never churns DOM). */
  private renderSubKeeperThumb(holder: HTMLElement | null, keeperBlock: number | null): void {
    if (!holder) return;
    const want = keeperBlock && keeperImageUrlForBlock(keeperBlock) ? keeperBlock : 0;
    const prev = Number(holder.dataset.keeperBlock || '0');
    if (prev === want) return;
    holder.dataset.keeperBlock = String(want);
    holder.replaceChildren();
    if (want) {
      const img = document.createElement('img');
      img.className = 'sub-keeper-thumb';
      img.alt = '掌柜';
      img.src = keeperImageUrlForBlock(want)!;
      holder.appendChild(img);
    }
  }

  private buildSubHeader(titleClass: string, titleText: string, onClose: (() => void) | null, closeLabel = 'ESC'): { head: HTMLElement; titleEl: HTMLElement; keeperSlot: HTMLElement } {
    const head = document.createElement('div');
    head.className = 'lp-head';
    const left = document.createElement('div');
    left.className = 'lp-head-left';
    const titleEl = document.createElement('span');
    titleEl.className = titleClass;
    titleEl.textContent = titleText;
    left.appendChild(titleEl);
    const keeperSlot = document.createElement('span');
    keeperSlot.className = 'lp-keeper-slot';
    head.append(left, keeperSlot);
    if (onClose) {
      const b = document.createElement('button');
      b.className = 'menu-esc-btn sub-esc-btn';
      b.textContent = closeLabel;
      b.onclick = onClose;
      head.appendChild(b);
    }
    return { head, titleEl, keeperSlot };
  }

  // ---------------------------------------------------------------------------
  // F1 sub-screen oil panels: InfoViewer (person/ship detail + side list), VoyageLog, SeaChart, PortMap.
  // All sections use fixed keys and update text/highlight/disabled in place so buttons
  // are NEVER destroyed while a player click is being delivered.
  // ---------------------------------------------------------------------------

  private personCardHtml(p: ModelSnapshot['infoViewer'] extends infer T ? (T extends { person: infer P } ? NonNullable<P> : never) : never): string {
    const stats = p.stats7.map((st) => {
      const w = Math.max(0, Math.min(100, st.value));
      const ico = st.iconUrl ? `<img class="iv-mini-ico" src="${escHtml(st.iconUrl)}" alt="" />` : '';
      return `<div class="iv-stat"><span class="iv-stat-name">${ico}${escHtml(st.name)}</span><div class="iv-bar"><div class="iv-bar-fill" style="width:${w}%"></div></div><span class="iv-stat-val">${st.value}</span></div>`;
    }).join('');
    const skillBadges = p.skills.length > 0
      ? p.skills.map((sk) => `<span class="iv-skill-badge">${sk.iconUrl ? `<img class="iv-mini-ico" src="${escHtml(sk.iconUrl)}" alt="" />` : ''}${escHtml(sk.name)}</span>`).join('')
      : '<span class="iv-muted">尚未習得技能</span>';
    const rankLine = p.rankText ? `<span class="iv-chip">爵位：${escHtml(p.rankText)}</span>` : '';
    const wageLine = p.wage !== null ? `<div class="iv-info-line">工資：<b>金幣 ${p.wage} 枚</b></div>` : '';
    return `
      <div class="iv-hero-head">
        <div class="iv-portrait-frame"><img class="iv-portrait" src="${escHtml(p.portraitUrl)}" alt="${escHtml(p.name)}" /></div>
        <div class="iv-head-meta">
          <div class="iv-name">${escHtml(p.name)}</div>
          <div class="iv-chips">
            <span class="iv-chip">${escHtml(p.nation)}</span>
            <span class="iv-chip">${escHtml(p.job)}</span>
            <span class="iv-chip">${p.age} 歲</span>
            ${rankLine}
          </div>
          <div class="iv-info-line">座船：${p.shipName ? escHtml(p.shipName) : '—'}</div>
          ${wageLine}
          <div class="iv-lv-grid">
            <div class="iv-lv-box">航海水平 <b>${p.navLv}</b><span>經驗 ${p.navExp}</span></div>
            <div class="iv-lv-box">戰鬥水平 <b>${p.batLv}</b><span>經驗 ${p.batExp}</span></div>
          </div>
        </div>
      </div>
      <div class="iv-sec-title">七項能力</div>
      <div class="iv-stats">${stats}</div>
      <div class="iv-sec-title">技能</div>
      <div class="iv-skills">${skillBadges}</div>
    `;
  }

  private shipCardHtml(s: NonNullable<NonNullable<ModelSnapshot['infoViewer']>['ship']>): string {
    const rows = s.stats7.map((r) => {
      const pct = r.max > 0 ? Math.max(0, Math.min(100, Math.round((r.cur / r.max) * 100))) : 0;
      return `<div class="iv-stat iv-ship-stat"><span class="iv-stat-name">${escHtml(r.label)}</span><div class="iv-bar"><div class="iv-bar-fill" style="width:${pct}%"></div></div><span class="iv-stat-val iv-ship-val">${r.cur} / ${r.max}</span></div>`;
    }).join('');
    return `
      <div class="iv-hero-head">
        <div class="iv-ship-frame"><img class="iv-ship-card" src="${escHtml(s.shipCardUrl)}" alt="${escHtml(s.name)}" /></div>
        <div class="iv-head-meta">
          <div class="iv-name">${escHtml(s.name)}</div>
          <div class="iv-chips"><span class="iv-chip">${escHtml(s.classLine)}</span></div>
          <div class="iv-info-line">船長：<b>${escHtml(s.captainLine || '—')}</b></div>
          <div class="iv-info-line">武裝：<b>${escHtml(s.armLine)}</b></div>
          <div class="iv-info-line">${escHtml(s.crewText)}</div>
        </div>
      </div>
      <div class="iv-sec-title">艦船性能（當前 / 上限）</div>
      <div class="iv-stats">${rows}</div>
    `;
  }

  private buildInfoViewer(snap: ModelSnapshot): HTMLElement {
    const iv = snap.infoViewer!;
    const el = this.section('infoViewerPanel', 'infoViewerFixed', () => {
      const box = document.createElement('div');
      box.id = 'info-viewer';
      box.dataset.secId = 'infoViewerPanel';
      box.className = 'brass-panel sub-oil-panel iv-panel';
      box.style.pointerEvents = 'auto';

      const { head } = this.buildSubHeader('iv-title', iv.title, () => { void this.input.cancel(); }, 'ESC');
      box.appendChild(head);

      const sub = document.createElement('div');
      sub.className = 'iv-subtitle';
      box.appendChild(sub);

      const body = document.createElement('div');
      body.className = 'iv-body';
      const detail = document.createElement('div');
      detail.className = 'iv-detail';
      const side = document.createElement('div');
      side.className = 'iv-side';
      const sideHead = document.createElement('div');
      sideHead.className = 'iv-side-head';
      sideHead.innerHTML = `<span class="iv-list-title">選擇列表</span><span class="iv-page-info"></span>`;
      const rowsWrap = document.createElement('div');
      rowsWrap.className = 'lp-rows iv-rows';
      side.append(sideHead, rowsWrap);

      const foot = document.createElement('div');
      foot.className = 'lp-foot';
      const hint = document.createElement('span');
      hint.className = 'lp-hint';
      hint.textContent = '點項目切換左側詳情・ESC 離開';
      const btns = document.createElement('div');
      btns.className = 'lp-page-btns iv-page-btns';
      const prev = document.createElement('button');
      prev.type = 'button';
      prev.id = 'iv-prev-btn';
      prev.className = 'lp-page-btn';
      prev.textContent = '上一頁';
      prev.onclick = () => { void this.input.listPageStep(-1); };
      const next = document.createElement('button');
      next.type = 'button';
      next.id = 'iv-next-btn';
      next.className = 'lp-page-btn';
      next.textContent = '下一頁';
      next.onclick = () => { void this.input.listPageStep(1); };
      btns.append(prev, next);
      foot.append(hint, btns);
      side.appendChild(foot);

      body.append(detail, side);
      box.appendChild(body);
      return box;
    });

    const titleEl = el.querySelector('.iv-title');
    if (titleEl && titleEl.textContent !== iv.title) titleEl.textContent = iv.title;
    const subEl = el.querySelector('.iv-subtitle');
    if (subEl && subEl.textContent !== iv.subtitle) subEl.textContent = iv.subtitle;

    // Left detail card: no buttons inside -> safe to replace innerHTML only when card content signature changes.
    const detailEl = el.querySelector('.iv-detail') as HTMLElement;
    const sig = iv.kind === 'person' && iv.person ? JSON.stringify(iv.person) : (iv.ship ? JSON.stringify(iv.ship) : '');
    if (detailEl.dataset.detailKey !== sig) {
      detailEl.dataset.detailKey = sig;
      detailEl.innerHTML = iv.kind === 'person' && iv.person
        ? this.personCardHtml(iv.person)
        : (iv.ship ? this.shipCardHtml(iv.ship) : '');
    }

    // Right selector rows: update in place whenever visCount unchanged; rebuild only on row-count change.
    const lp = iv.list;
    const rowsWrap = el.querySelector('.iv-rows') as HTMLElement;
    if (rowsWrap.dataset.visCount !== String(lp.visCount)) {
      rowsWrap.dataset.visCount = String(lp.visCount);
      rowsWrap.replaceChildren();
      for (let i = 0; i < lp.visCount; i++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'lp-row iv-row';
        const img = document.createElement('img');
        img.className = 'lp-ico';
        img.alt = '';
        img.style.display = 'none';
        const txt = document.createElement('span');
        txt.className = 'lp-text';
        b.append(img, txt);
        b.onclick = () => {
          const idx = Number(b.dataset.absIndex ?? '-1');
          if (Number.isFinite(idx) && idx >= 0) {
            this.cb.onInfoViewerRowSelect?.(idx);
            void this.input.selectListItem(idx);
          }
        };
        rowsWrap.appendChild(b);
      }
    }
    const btns = rowsWrap.querySelectorAll('.iv-row');
    for (let i = 0; i < btns.length; i++) {
      const b = btns[i] as HTMLButtonElement;
      const row = lp.rows[i];
      if (!row) { b.style.display = 'none'; continue; }
      b.style.display = '';
      b.dataset.absIndex = String(row.absIndex);
      b.classList.toggle('selected', this.pinnedListAbs(row.absIndex, lp.selectedAbs));
      const txt = b.querySelector('.lp-text') as HTMLElement | null;
      const want = row.text || '…';
      if (txt && txt.textContent !== want) txt.textContent = want;
      const img = b.querySelector('.lp-ico') as HTMLImageElement | null;
      if (img) {
        img.style.display = row.iconUrl ? '' : 'none';
        if (row.iconUrl && img.getAttribute('src') !== row.iconUrl) img.src = row.iconUrl;
      }
    }
    const pinfo = el.querySelector('.iv-page-info');
    const pTxt = `第 ${lp.rows.length ? lp.pageStart + 1 : 0}–${Math.min(lp.total, lp.pageStart + lp.rows.length)} / 共 ${lp.total} 項`;
    if (pinfo && pinfo.textContent !== pTxt) pinfo.textContent = pTxt;
    const prev = el.querySelector('#iv-prev-btn') as HTMLButtonElement | null;
    const next = el.querySelector('#iv-next-btn') as HTMLButtonElement | null;
    const multiPage = lp.total > lp.visCount;
    const pgWrap = el.querySelector('.iv-page-btns') as HTMLElement | null;
    if (pgWrap) pgWrap.style.display = multiPage ? '' : 'none';
    if (prev) prev.disabled = !multiPage || lp.pageStart <= 0;
    if (next) next.disabled = !multiPage || lp.pageStart + lp.visCount >= lp.total;
    return el;
  }

  private buildVoyageLog(snap: ModelSnapshot): HTMLElement {
    const el = this.section('voyageLogPanel', 'voyageLogFixed', () => {
      const box = document.createElement('div');
      box.id = 'voyage-log-panel';
      box.dataset.secId = 'voyageLogPanel';
      box.className = 'brass-panel sub-oil-panel vl-panel';
      box.style.pointerEvents = 'auto';

      const { head } = this.buildSubHeader('vl-title', '航海日誌', () => { void this.input.cancel(); }, 'ESC');
      box.appendChild(head);

      const entriesEl = document.createElement('div');
      entriesEl.className = 'vl-entries';
      box.appendChild(entriesEl);

      const foot = document.createElement('div');
      foot.className = 'vl-foot';
      const hint = document.createElement('span');
      hint.className = 'vl-hint';
      hint.textContent = '點擊下方按鈕翻頁（原版內核判定頁數），ESC 返回情報選單';
      const btns = document.createElement('div');
      btns.className = 'vl-btns';
      const prev = document.createElement('button');
      prev.type = 'button';
      prev.id = 'vl-prev-btn';
      prev.className = 'vl-btn';
      prev.textContent = '◀ 前頁';
      prev.onclick = () => {
        const cur = this.lastSnap?.voyageLog;
        if (cur && cur.prevIndex !== null) void this.input.voyageLogSelectIndex(cur.prevIndex);
      };
      const next = document.createElement('button');
      next.type = 'button';
      next.id = 'vl-next-btn';
      next.className = 'vl-btn';
      next.textContent = '後頁 ▶';
      next.onclick = () => {
        const cur = this.lastSnap?.voyageLog;
        if (cur && cur.nextIndex !== null) void this.input.voyageLogSelectIndex(cur.nextIndex);
      };
      const close = document.createElement('button');
      close.type = 'button';
      close.id = 'vl-close-btn';
      close.className = 'vl-btn vl-close';
      close.textContent = '返回 [ESC]';
      close.onclick = () => { void this.input.cancel(); };
      btns.append(prev, next, close);
      foot.append(hint, btns);
      box.appendChild(foot);
      return box;
    });

    const entriesEl = el.querySelector('.vl-entries') as HTMLElement;
    const key = snap.voyageLog!.entries.join('\n');
    if (entriesEl.dataset.entriesKey !== key) {
      entriesEl.dataset.entriesKey = key;
      if (snap.voyageLog!.entries.length === 0) {
        entriesEl.innerHTML = '<div class="vl-empty">（目前尚無航海日誌記錄）</div>';
      } else {
        entriesEl.innerHTML = snap.voyageLog!.entries.map((line) => {
          const m = line.match(/^(\d{3,4}\s*\/\s*\d{1,2}\s*\/\s*\d{1,2})\s+([\s\S]*)$/);
          if (m) {
            return `<div class="vl-entry"><span class="vl-date">${escHtml(m[1])}</span><span class="vl-text">${escHtml(m[2])}</span></div>`;
          }
          return `<div class="vl-entry vl-no-date"><span class="vl-text">${escHtml(line)}</span></div>`;
        }).join('');
      }
    }
    const vlNow = snap.voyageLog!;
    const prev = el.querySelector('#vl-prev-btn') as HTMLButtonElement | null;
    const next = el.querySelector('#vl-next-btn') as HTMLButtonElement | null;
    if (prev) { prev.disabled = !vlNow.hasPrev || vlNow.prevIndex === null; prev.classList.toggle('selected', vlNow.prevIndex !== null && vlNow.cursorIndex === vlNow.prevIndex && vlNow.hasPrev); }
    if (next) { next.disabled = !vlNow.hasNext || vlNow.nextIndex === null; next.classList.toggle('selected', vlNow.nextIndex !== null && vlNow.cursorIndex === vlNow.nextIndex && vlNow.hasNext); }
    return el;
  }

  private async loadSeaChartWorld(): Promise<void> {
    try {
      const res = await fetch('../data/worldmap_2160x1080.bin');
      if (!res.ok) return;
      const wm = new Uint8Array(await res.arrayBuffer());
      if (wm.length < 2160 * 1080) return;
      // Pre-render parchment coastline base once (world byte < 2 = water, >= 2 = land, matching seaPilot).
      const cv = document.createElement('canvas');
      cv.width = 1080; cv.height = 540;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      const img = ctx.createImageData(1080, 540);
      const d = img.data;
      for (let py = 0; py < 540; py++) {
        const wy = py * 2;
        for (let px = 0; px < 1080; px++) {
          const wx = px * 2;
          const water = wm[wy * 2160 + wx] < 2;
          const nearCoast = water && (wm[wy * 2160 + Math.min(2159, wx + 3)] >= 2 || wm[Math.min(1079, wy + 3) * 2160 + wx] >= 2);
          const o = (py * 1080 + px) * 4;
          if (water) {
            const shade = ((px * 7 + py * 13) % 17 === 0) ? 6 : 0;
            d[o] = nearCoast ? 92 : (48 + shade);
            d[o + 1] = nearCoast ? 104 : (78 + shade);
            d[o + 2] = nearCoast ? 104 : (84 + shade);
          } else {
            const shade = ((px * 11 + py * 5) % 13 === 0) ? -7 : 0;
            d[o] = 212 + shade;
            d[o + 1] = 190 + shade;
            d[o + 2] = 145 + shade;
          }
          d[o + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      ctx.strokeStyle = 'rgba(70, 48, 24, 0.16)';
      ctx.lineWidth = 1;
      for (let x = 0; x < 1080; x += 45) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 540); ctx.stroke(); }
      for (let y = 0; y < 540; y += 45) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1080, y); ctx.stroke(); }
      this.seaChartBase = cv;
      this.seaChartForceDraw = true;
    } catch {
      /* base map optional: live redraw fills fallback parchment */
    }
  }

  private buildSeaChart(snap: ModelSnapshot): HTMLElement {
    const scInit = snap.seaChart!;
    const el = this.section('seaChartPanel', 'seaChartFixed', () => {
      const box = document.createElement('div');
      box.id = 'sea-chart-panel';
      box.dataset.secId = 'seaChartPanel';
      box.className = 'brass-panel sub-oil-panel sc-panel';
      box.style.pointerEvents = 'auto';

      const { head } = this.buildSubHeader('sc-title', '航海圖', () => { void this.input.closeSeaChart(); }, '關閉');
      box.appendChild(head);

      const body = document.createElement('div');
      body.className = 'sc-body';
      const mapWrap = document.createElement('div');
      mapWrap.className = 'sc-map-wrap';
      const cv = document.createElement('canvas');
      cv.id = 'sea-chart-canvas';
      cv.width = 1080;
      cv.height = 540;
      cv.onclick = (ev) => {
        const sc = this.lastSnap?.seaChart;
        if (!sc) return;
        const r = cv.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) return;
        const relX = Math.max(0, Math.min(0.9999, (ev.clientX - r.left) / r.width));
        const relY = Math.max(0, Math.min(0.9999, (ev.clientY - r.top) / r.height));
        const col = Math.floor(relX * sc.cols);
        const row = Math.floor(relY * sc.rows);
        void this.input.seaChartMoveToCell(col, row);
      };
      cv.ondblclick = (ev) => {
        ev.preventDefault();
        void this.input.seaChartZoomCursor();
      };
      mapWrap.appendChild(cv);
      const hint = document.createElement('div');
      hint.className = 'sc-map-hint';
      hint.textContent = '單擊海圖移動游標・雙擊或點「視點移至游標」放大該海域・ESC 關閉海圖';
      mapWrap.appendChild(hint);

      const side = document.createElement('div');
      side.className = 'sc-side';
      const badge = document.createElement('div');
      badge.className = 'sc-mode-badge';
      const status = document.createElement('div');
      status.className = 'sc-status';
      const btns = document.createElement('div');
      btns.className = 'sc-btns';
      const zoom = document.createElement('button');
      zoom.type = 'button'; zoom.id = 'sc-zoom-btn'; zoom.className = 'sc-btn sc-gold';
      zoom.textContent = '視點移至游標 [Enter]';
      zoom.onclick = () => { void this.input.seaChartZoomCursor(); };
      const back = document.createElement('button');
      back.type = 'button'; back.id = 'sc-back-view-btn'; back.className = 'sc-btn';
      back.textContent = '返回全圖游標';
      back.onclick = () => { void this.input.seaChartBackToCursor(); };
      const close = document.createElement('button');
      close.type = 'button'; close.id = 'sc-close-btn'; close.className = 'sc-btn sc-close';
      close.textContent = '關閉海圖 [ESC]';
      close.onclick = () => { void this.input.closeSeaChart(); };
      btns.append(zoom, back, close);

      const portHead = document.createElement('div');
      portHead.className = 'sc-port-head';
      const portList = document.createElement('div');
      portList.className = 'sc-port-list';
      side.append(badge, status, btns, portHead, portList);

      body.append(mapWrap, side);
      box.appendChild(body);
      this.seaChartForceDraw = true;
      return box;
    });

    // Port list buttons rebuilt only when port id set changes (never per-frame DOM churn)
    const pl = el.querySelector('.sc-port-list') as HTMLElement;
    const pk = scInit.ports.map((p) => `${p.id}:${p.name}`).join('|');
    if (pl.dataset.portKey !== pk) {
      pl.dataset.portKey = pk;
      pl.replaceChildren();
      for (const p of scInit.ports) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sc-port-btn';
        b.dataset.portId = String(p.id);
        b.textContent = p.name;
        b.title = `移動海圖游標至 ${p.name}（再點「視點移至游標」放大）`;
        b.onclick = () => {
          const cur = this.lastSnap?.seaChart;
          const port = cur?.ports.find((x) => x.id === p.id);
          if (!port || !cur) return;
          this.seaChartSelPort = port.id;
          this.seaChartForceDraw = true;
          const col = Math.max(0, Math.min(cur.cols - 1, Math.floor(port.x / 24)));
          const row = Math.max(0, Math.min(cur.rows - 1, Math.floor(port.y / 24)));
          void this.input.seaChartMoveToCell(col, row);
        };
        pl.appendChild(b);
      }
    }
    this.updateSeaChartLive(el, snap.seaChart);
    return el;
  }

  private updateSeaChartLive(el: HTMLElement, sc: ModelSnapshot['seaChart']): void {
    if (!sc) return;
    const badge = el.querySelector('.sc-mode-badge');
    if (badge) {
      badge.textContent = sc.mode === 'cursor' ? '全圖游標模式' : '局部海圖視圖檢視中';
      badge.classList.toggle('is-view', sc.mode === 'view');
    }
    const st = el.querySelector('.sc-status');
    const stTxt = sc.mode === 'cursor'
      ? `游標格 (${sc.cursorCol}, ${sc.cursorRow}) · 方向鍵亦可移動`
      : '正在檢視局部海域 — 點「返回全圖游標」或按任意鍵返回';
    if (st && st.textContent !== stTxt) st.textContent = stTxt;
    const zoom = el.querySelector('#sc-zoom-btn') as HTMLButtonElement | null;
    if (zoom) zoom.disabled = sc.mode !== 'cursor';
    const back = el.querySelector('#sc-back-view-btn') as HTMLButtonElement | null;
    if (back) back.style.display = sc.mode === 'view' ? '' : 'none';
    const ph = el.querySelector('.sc-port-head');
    const pht = `已發現港（${sc.ports.length}）· 點名移游標`;
    if (ph && ph.textContent !== pht) ph.textContent = pht;
    const portBtns = el.querySelectorAll('.sc-port-btn');
    for (let i = 0; i < portBtns.length; i++) {
      const b = portBtns[i] as HTMLButtonElement;
      b.classList.toggle('selected', Number(b.dataset.portId) === this.seaChartSelPort);
    }

    const now = performance.now();
    if (!this.seaChartForceDraw && now - this.seaChartLastDrawAt < 80) return;
    this.seaChartLastDrawAt = now;
    this.seaChartForceDraw = false;
    const cv = el.querySelector('#sea-chart-canvas') as HTMLCanvasElement | null;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const W = cv.width, H = cv.height;
    if (this.seaChartBase) {
      ctx.drawImage(this.seaChartBase, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#335259';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e8d7ab';
      ctx.font = '16px serif';
      ctx.fillText('正在載入海圖底圖…', W / 2 - 80, H / 2);
    }
    const toX = (wx: number) => (wx / 2160) * W;
    const toY = (wy: number) => (wy / 1080) * H;

    // Discovered ports dots + greedy non-overlapping labels
    ctx.font = 'bold 11px "Noto Serif TC", "Songti TC", serif';
    ctx.textBaseline = 'middle';
    const placed: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
    const ordered = sc.ports.slice().sort((a, b) => {
      if (a.id === this.seaChartSelPort) return -1;
      if (b.id === this.seaChartSelPort) return 1;
      const da = Math.hypot(a.x - sc.playerX, a.y - sc.playerY);
      const db = Math.hypot(b.x - sc.playerX, b.y - sc.playerY);
      return da - db;
    });
    for (const p of ordered) {
      const px = toX(p.x), py = toY(p.y);
      ctx.fillStyle = p.id === this.seaChartSelPort ? '#ffdf78' : '#b83528';
      ctx.beginPath(); ctx.arc(px, py, p.id === this.seaChartSelPort ? 4.5 : 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,248,225,0.85)'; ctx.lineWidth = 1; ctx.stroke();
      const tw = ctx.measureText(p.name).width + 6;
      const cand = [
        { x0: px + 5, y0: py - 7, x1: px + 5 + tw, y1: py + 7 },
        { x0: px - tw - 5, y0: py - 7, x1: px - 5, y1: py + 7 },
      ];
      const box = cand.find((c) => c.x0 >= 0 && c.x1 <= W && !placed.some((q) => !(c.x1 < q.x0 || c.x0 > q.x1 || c.y1 < q.y0 || c.y0 > q.y1)));
      if (box) {
        placed.push(box);
        ctx.fillStyle = 'rgba(244, 230, 196, 0.82)';
        ctx.fillRect(box.x0 - 2, box.y0, box.x1 - box.x0 + 4, box.y1 - box.y0);
        ctx.fillStyle = '#2a1d12';
        ctx.fillText(p.name, box.x0 + 1, (box.y0 + box.y1) / 2);
      }
    }

    // Player fleet marker (gold diamond)
    const fx = toX(sc.playerX), fy = toY(sc.playerY);
    ctx.save();
    ctx.translate(fx, fy);
    ctx.fillStyle = '#ffd34d';
    ctx.strokeStyle = '#3a2408';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(6, 0); ctx.lineTo(0, 8); ctx.lineTo(-6, 0);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Kernel 5F74 cursor cell highlight (cell = 24 world px -> W/cols x H/rows)
    const cw = W / sc.cols, ch = H / sc.rows;
    const cx = sc.cursorCol * cw, cy = sc.cursorRow * ch;
    ctx.strokeStyle = 'rgba(255, 230, 140, 0.45)';
    ctx.lineWidth = 5;
    ctx.strokeRect(cx - 2, cy - 2, cw + 4, ch + 4);
    ctx.strokeStyle = '#fff0b8';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(cx - 1, cy - 1, cw + 2, ch + 2);
    ctx.strokeStyle = 'rgba(40, 26, 10, 0.65)';
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 1); ctx.lineTo(cx + cw + 7, cy - 1);
    ctx.moveTo(cx - 7, cy + ch + 1); ctx.lineTo(cx + cw + 7, cy + ch + 1);
    ctx.stroke();

    // Legend box
    ctx.fillStyle = 'rgba(28, 20, 14, 0.72)';
    ctx.fillRect(8, H - 26, 286, 20);
    ctx.fillStyle = '#f5e6bd';
    ctx.font = '11px serif';
    ctx.fillText('紅點：已發現港   金菱：本艦隊   金框：海圖游標', 15, H - 16);
  }

  private buildPortMap(snap: ModelSnapshot): HTMLElement {
    const pm = snap.portMap!;
    const el = this.section('portMapPanel', 'portMapFixed', () => {
      const box = document.createElement('div');
      box.id = 'port-map-panel';
      box.dataset.secId = 'portMapPanel';
      box.className = 'brass-panel sub-oil-panel pm-panel';
      box.style.pointerEvents = 'auto';

      const { head } = this.buildSubHeader('pm-title', pm.title, () => { void this.input.closePortMap(); }, '返回');
      box.appendChild(head);

      const body = document.createElement('div');
      body.className = 'pm-body';
      const mapWrap = document.createElement('div');
      mapWrap.className = 'pm-map-wrap';
      const cv = document.createElement('canvas');
      cv.id = 'port-map-canvas';
      cv.width = 432; cv.height = 432;
      cv.style.cursor = 'pointer';
      cv.title = '點擊地圖返回城鎮（原版地圖按任意鍵關閉）';
      cv.onclick = () => { void this.input.closePortMap(); };
      mapWrap.appendChild(cv);
      const hint = document.createElement('div');
      hint.className = 'pm-hint';
      hint.textContent = '點擊地圖任意處或按任意鍵關閉（與原版一致）';
      mapWrap.appendChild(hint);

      const side = document.createElement('div');
      side.className = 'pm-side';
      const dh = document.createElement('div');
      dh.className = 'pm-side-title';
      dh.textContent = '城內設施位置（點名標亮）';
      const dl = document.createElement('div');
      dl.className = 'pm-door-list';
      side.append(dh, dl);
      const close = document.createElement('button');
      close.type = 'button';
      close.id = 'pm-close-btn';
      close.className = 'sc-btn sc-gold pm-close-btn';
      close.textContent = '返回城鎮';
      close.onclick = () => { void this.input.closePortMap(); };
      side.appendChild(close);

      body.append(mapWrap, side);
      box.appendChild(body);
      return box;
    });

    const tEl = el.querySelector('.pm-title');
    if (tEl && tEl.textContent !== pm.title) tEl.textContent = pm.title;
    const dl = el.querySelector('.pm-door-list') as HTMLElement;
    const dk = pm.doors.map((d) => `${d.doorId}:${d.name}`).join('|');
    if (dl.dataset.doorKey !== dk) {
      dl.dataset.doorKey = dk;
      dl.replaceChildren();
      for (const d of pm.doors) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pm-door-btn';
        b.dataset.doorId = String(d.doorId);
        b.textContent = d.name;
        b.onclick = () => { this.portMapSelDoor = d.doorId; };
        dl.appendChild(b);
      }
    }
    this.updatePortMapLive(el, pm);
    return el;
  }

  private updatePortMapLive(el: HTMLElement, pm: ModelSnapshot['portMap']): void {
    if (!pm) return;
    const dBtns = el.querySelectorAll('.pm-door-btn');
    for (let i = 0; i < dBtns.length; i++) {
      const b = dBtns[i] as HTMLButtonElement;
      const id = Number(b.dataset.doorId);
      b.classList.toggle('selected', id === this.portMapSelDoor);
      const d = pm.doors.find((x) => x.doorId === id);
      if (d) b.classList.toggle('closed', !d.isOpen);
    }
    const now = performance.now();
    if (now - this.portMapLastDrawAt < 90) return;
    this.portMapLastDrawAt = now;
    const cv = el.querySelector('#port-map-canvas') as HTMLCanvasElement | null;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const W = cv.width, scale = W / 96;
    ctx.fillStyle = '#1b1712';
    ctx.fillRect(0, 0, W, W);
    const data = this.portMaps;
    const off = pm.portIndex * 96 * 96;
    for (let y = 0; y < 96; y++) {
      for (let x = 0; x < 96; x++) {
        const t = data && off + y * 96 + x < data.length ? data[off + y * 96 + x] : 0;
        const walk = t < 22 || t >= 120;
        ctx.fillStyle = walk ? ((t % 3 === 0) ? '#d9c49a' : '#cfb88d') : '#463a2e';
        ctx.fillRect(x * scale, y * scale, scale + 0.3, scale + 0.3);
      }
    }
    ctx.strokeStyle = '#5b4628';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, W - 3, W - 3);

    // Doors: brass pins + greedy labels
    ctx.font = 'bold 11px "Noto Serif TC", serif';
    ctx.textBaseline = 'middle';
    const placed: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
    const ordered = pm.doors.slice().sort((a, b) => (a.doorId === this.portMapSelDoor ? -1 : b.doorId === this.portMapSelDoor ? 1 : 0));
    for (const d of ordered) {
      const px = d.x * scale, py = d.y * scale;
      ctx.fillStyle = d.doorId === this.portMapSelDoor ? '#ffdf78' : (d.isOpen ? '#c9962b' : '#7d6c52');
      ctx.beginPath(); ctx.arc(px, py, d.doorId === this.portMapSelDoor ? 6 : 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#2b1c0d'; ctx.lineWidth = 1.5; ctx.stroke();
      const tw = ctx.measureText(d.name).width + 6;
      const cand = [
        { x0: px + 7, y0: py - 7, x1: px + 7 + tw, y1: py + 7 },
        { x0: px - tw - 7, y0: py - 7, x1: px - 7, y1: py + 7 },
      ];
      const box = cand.find((c) => c.x0 >= 2 && c.x1 <= W - 2 && !placed.some((q) => !(c.x1 < q.x0 || c.x0 > q.x1 || c.y1 < q.y0 || c.y0 > q.y1)));
      if (box) {
        placed.push(box);
        ctx.fillStyle = 'rgba(250, 238, 208, 0.88)';
        ctx.fillRect(box.x0 - 1, box.y0, box.x1 - box.x0 + 2, box.y1 - box.y0);
        ctx.fillStyle = '#24180c';
        ctx.fillText(d.name, box.x0 + 2, (box.y0 + box.y1) / 2);
      }
    }
    // Player marker
    const px = pm.playerX * scale, py = pm.playerY * scale;
    ctx.fillStyle = '#38d8ff';
    ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#082630'; ctx.lineWidth = 2; ctx.stroke();
  }

  private buildListPicker(snap: ModelSnapshot): HTMLElement {
    const lp = snap.listPicker!;
    const key = JSON.stringify(['listPickerPanel', lp.total, lp.visCount]);
    const el = this.section('listPickerPanel', key, () => {
      const box = document.createElement('div');
      box.id = 'list-picker';
      box.dataset.secId = 'listPickerPanel';
      box.className = 'brass-panel sub-oil-panel lp-panel';
      box.style.pointerEvents = 'auto';

      const { head, keeperSlot } = this.buildSubHeader('lp-title', lp.title, () => { void this.input.cancel(); }, 'ESC');
      const subInfo = document.createElement('div');
      subInfo.className = 'lp-page-info';
      head.querySelector('.lp-head-left')?.appendChild(subInfo);
      head.dataset.keeperSlot = '1';
      void keeperSlot;
      box.appendChild(head);

      const rowsWrap = document.createElement('div');
      rowsWrap.className = 'lp-rows';
      for (let i = 0; i < lp.visCount; i++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'lp-row';
        b.dataset.rowSlot = String(i);
        const img = document.createElement('img');
        img.className = 'lp-ico';
        img.alt = '';
        img.style.display = 'none';
        const txt = document.createElement('span');
        txt.className = 'lp-text';
        b.append(img, txt);
        b.onclick = () => {
          const idx = Number(b.dataset.absIndex ?? '-1');
          if (Number.isFinite(idx) && idx >= 0) void this.input.selectListItem(idx);
        };
        rowsWrap.appendChild(b);
      }
      box.appendChild(rowsWrap);

      const foot = document.createElement('div');
      foot.className = 'lp-foot';
      const hint = document.createElement('span');
      hint.className = 'lp-hint';
      hint.textContent = '點行選取・方向鍵/翻頁・ESC 返回（部分強制步驟需選一項繼續）';
      const btns = document.createElement('div');
      btns.className = 'lp-page-btns';
      const prev = document.createElement('button');
      prev.type = 'button';
      prev.id = 'list-prev-btn';
      prev.className = 'lp-page-btn';
      prev.textContent = '上一頁';
      prev.onclick = () => { void this.input.listPageStep(-1); };
      const next = document.createElement('button');
      next.type = 'button';
      next.id = 'list-next-btn';
      next.className = 'lp-page-btn';
      next.textContent = '下一頁';
      next.onclick = () => { void this.input.listPageStep(1); };
      btns.append(prev, next);
      foot.append(hint, btns);
      box.appendChild(foot);
      return box;
    });
    this.updateListPickerLive(el, snap);
    return el;
  }

  private updateListPickerLive(el: HTMLElement, snap: ModelSnapshot): void {
    const lp = snap.listPicker;
    if (!lp) return;
    const titleEl = el.querySelector('.lp-title');
    if (titleEl && titleEl.textContent !== (lp.title || '選擇項目')) titleEl.textContent = lp.title || '選擇項目';
    const infoEl = el.querySelector('.lp-page-info');
    const from = lp.rows.length > 0 ? lp.pageStart + 1 : 0;
    const to = Math.min(lp.total, lp.pageStart + lp.rows.length);
    const infoTxt = `第 ${from}–${to} 項 / 共 ${lp.total} 項`;
    if (infoEl && infoEl.textContent !== infoTxt) infoEl.textContent = infoTxt;

    const rowBtns = el.querySelectorAll('.lp-row');
    for (let i = 0; i < rowBtns.length; i++) {
      const btn = rowBtns[i] as HTMLButtonElement;
      const row = lp.rows[i];
      if (!row) { btn.style.display = 'none'; continue; }
      btn.style.display = '';
      btn.dataset.absIndex = String(row.absIndex);
      btn.classList.toggle('selected', this.pinnedListAbs(row.absIndex, lp.selectedAbs));
      const txtEl = btn.querySelector('.lp-text') as HTMLElement | null;
      const want = row.text || '…';
      if (txtEl && txtEl.textContent !== want) txtEl.textContent = want;
      const img = btn.querySelector('.lp-ico') as HTMLImageElement | null;
      if (img) {
        img.style.display = row.iconUrl ? '' : 'none';
        if (row.iconUrl && img.getAttribute('src') !== row.iconUrl) img.src = row.iconUrl;
      }
    }
    const prev = el.querySelector('#list-prev-btn') as HTMLButtonElement | null;
    const next = el.querySelector('#list-next-btn') as HTMLButtonElement | null;
    if (prev) prev.disabled = lp.pageStart <= 0;
    if (next) next.disabled = lp.pageStart + lp.visCount >= lp.total;
    this.renderSubKeeperThumb(el.querySelector('.lp-keeper-slot'), lp.keeperBlock);
  }

  private buildNumPadDialog(snap: ModelSnapshot): HTMLElement {
    const np = snap.numPad!;
    const el = this.section('numPadPanel', `numPadPanel|${np.max}`, () => {
      const box = document.createElement('div');
      box.id = 'numpad-dialog';
      box.dataset.secId = 'numPadPanel';
      box.className = 'brass-panel sub-oil-panel np-panel';
      box.style.pointerEvents = 'auto';

      const { head } = this.buildSubHeader('np-title', '數值輸入', null);
      const maxBadge = document.createElement('span');
      maxBadge.className = 'np-max-badge';
      maxBadge.textContent = `上限 ${np.max.toLocaleString('en-US')}`;
      head.insertBefore(maxBadge, head.children[1] ?? null);
      box.appendChild(head);

      const prompt = document.createElement('div');
      prompt.className = 'np-prompt';
      box.appendChild(prompt);

      const ctxBar = document.createElement('div');
      ctxBar.className = 'np-context-bar';
      ctxBar.style.display = 'none';
      box.appendChild(ctxBar);

      const echoWrap = document.createElement('div');
      echoWrap.className = 'np-echo-wrap';
      const goldImg = document.createElement('img');
      goldImg.className = 'np-gold-ico';
      goldImg.alt = '';
      goldImg.src = supplyIconImageUrl('gold');
      const echo = document.createElement('div');
      echo.className = 'np-echo';
      echo.id = 'numpad-echo';
      echoWrap.append(goldImg, echo);
      box.appendChild(echoWrap);

      const grid = document.createElement('div');
      grid.className = 'np-grid';
      const runKeyBusy = (btn: HTMLButtonElement, p: Promise<void>) => {
        btn.disabled = true;
        p.catch(() => undefined).finally(() => { btn.disabled = false; });
      };
      const runConfirmBusy = (p: Promise<void>) => {
        const all = Array.from(box.querySelectorAll<HTMLButtonElement>('button'));
        all.forEach((b) => { b.disabled = true; });
        p.catch(() => undefined).finally(() => { all.forEach((b) => { b.disabled = false; }); });
      };
      for (const d of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'np-key np-digit';
        b.dataset.digit = String(d);
        b.textContent = String(d);
        b.onclick = () => { runKeyBusy(b, this.input.numpadDigit(d)); };
        grid.appendChild(b);
      }
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.id = 'np-clear-btn';
      clearBtn.className = 'np-key np-clear';
      clearBtn.textContent = '清零';
      clearBtn.onclick = () => { runKeyBusy(clearBtn, this.input.numpadClear()); };
      const zeroBtn = document.createElement('button');
      zeroBtn.type = 'button';
      zeroBtn.className = 'np-key np-digit';
      zeroBtn.dataset.digit = '0';
      zeroBtn.textContent = '0';
      zeroBtn.onclick = () => { runKeyBusy(zeroBtn, this.input.numpadDigit(0)); };
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.id = 'np-confirm-btn';
      okBtn.className = 'np-key np-ok';
      okBtn.textContent = '確定';
      okBtn.onclick = () => { runConfirmBusy(this.input.numpadConfirm()); };
      grid.append(clearBtn, zeroBtn, okBtn);
      box.appendChild(grid);

      const quickRow = document.createElement('div');
      quickRow.className = 'np-quick-row';
      const maxB = document.createElement('button');
      maxB.type = 'button';
      maxB.id = 'np-max-btn';
      maxB.className = 'np-quick-btn';
      maxB.textContent = 'MAX';
      maxB.title = '原版鍵盤原生填上限鍵（PageUp -> 0x3F），填入後可自行核對再按確定';
      maxB.onclick = () => { runKeyBusy(maxB, this.input.numpadMaxFill()); };
      const maxOkB = document.createElement('button');
      maxOkB.type = 'button';
      maxOkB.id = 'np-max-confirm-btn';
      maxOkB.className = 'np-quick-btn primary';
      maxOkB.textContent = 'MAX並確認';
      maxOkB.title = '一次填入內核允許上限並立即確認（存取款全額、全買、全賣）';
      maxOkB.onclick = () => { runConfirmBusy(this.input.numpadMaxConfirm()); };
      quickRow.append(maxB, maxOkB);
      for (const [lbl, delta] of [['-10', -10], ['-1', -1], ['+1', 1], ['+10', 10]] as Array<[string, number]>) {
        const sb = document.createElement('button');
        sb.type = 'button';
        sb.className = 'np-quick-btn np-step-btn';
        sb.dataset.delta = String(delta);
        sb.textContent = lbl;
        sb.onclick = () => {
          const echoTxt = box.querySelector('#numpad-echo')?.textContent || '0';
          runKeyBusy(sb, this.input.numpadAdjust(echoTxt, delta));
        };
        quickRow.appendChild(sb);
      }
      box.appendChild(quickRow);

      const hgRow = document.createElement('div');
      hgRow.className = 'np-haggle-row';
      hgRow.style.display = 'none';
      const addHg = (id: string, label: string, k: 'counter' | 'pct95' | 'pct90' | 'askMax') => {
        const hb = document.createElement('button');
        hb.type = 'button';
        hb.id = id;
        hb.className = 'np-quick-btn';
        hb.textContent = label;
        hb.onclick = () => {
          if (!this.tradeRunner || !this.tradeRunner.isRunningNow()) {
            if (this.tradeRunner) this.tradeRunner.haggleQuickFill(k);
            else if (k === 'askMax') void this.input.numpadMaxFill();
          }
        };
        hgRow.appendChild(hb);
      };
      addHg('np-hg-counter', '老闆還價', 'counter');
      addHg('np-hg-95', '還價95折', 'pct95');
      addHg('np-hg-90', '還價9折', 'pct90');
      addHg('np-hg-ask', '按原價', 'askMax');
      box.appendChild(hgRow);

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.id = 'np-cancel-btn';
      cancelBtn.className = 'np-cancel';
      cancelBtn.textContent = '取消本次輸入（輸入 0 退出，不改變數值）';
      cancelBtn.onclick = () => {
        const all = Array.from(box.querySelectorAll<HTMLButtonElement>('button'));
        all.forEach((b) => { b.disabled = true; });
        this.input.numpadZeroExit().catch(() => undefined).finally(() => { all.forEach((b) => { b.disabled = false; }); });
      };
      box.appendChild(cancelBtn);
      return box;
    });
    this.updateNumPadLive(el, snap);
    return el;
  }

  private updateNumPadLive(el: HTMLElement, snap: ModelSnapshot): void {
    const np = snap.numPad;
    if (!np) return;
    const prompt = el.querySelector('.np-prompt');
    const pTxt = np.promptLines.length > 0 ? np.promptLines.join(' ') : '請輸入數值（由原版內核判定範圍）';
    if (prompt && prompt.textContent !== pTxt) prompt.textContent = pTxt;
    const badge = el.querySelector<HTMLElement>('.np-max-badge');
    const minV = np.min ?? 0;
    const bTxt = minV > 0
      ? `範圍 ${minV.toLocaleString('en-US')}~${np.max.toLocaleString('en-US')}`
      : `上限 ${np.max.toLocaleString('en-US')}`;
    if (badge && badge.textContent !== bTxt) badge.textContent = bTxt;
    const cancelBtn = el.querySelector<HTMLButtonElement>('#np-cancel-btn');
    const cTxt = minV > 0
      ? `退出本次輸入（輸入最小允許值 ${minV} 關閉；原版鍵盤無 ESC 取消）`
      : '取消本次輸入（輸入 0 退出，不改變數值）';
    if (cancelBtn && cancelBtn.textContent !== cTxt) cancelBtn.textContent = cTxt;
    const echo = el.querySelector('#numpad-echo');
    const eTxt = np.echo !== '' ? np.echo : '0';
    if (echo && echo.textContent !== eTxt) echo.textContent = eTxt;
    this.renderSubKeeperThumb(el.querySelector('.lp-keeper-slot'), np.keeperBlock);
    const ctxBar = el.querySelector<HTMLElement>('.np-context-bar');
    if (ctxBar) {
      let ctxt = np.contextLabel || '';
      const uEcho = Number(String(eTxt).replace(/\D/g, '')) || 0;
      if (np.contextUnitPrice !== null && np.contextUnitPrice !== undefined && uEcho >= 0) {
        ctxt += ` · 預估${np.contextLabel && np.contextLabel.startsWith('賣出') ? '回款' : '貨款'}約 ${formatMoney(Math.round(np.contextUnitPrice * uEcho))}`;
      }
      ctxBar.style.display = ctxt ? '' : 'none';
      if (ctxBar.textContent !== ctxt) ctxBar.textContent = ctxt;
    }
    const hgRow = el.querySelector<HTMLElement>('.np-haggle-row');
    if (hgRow) {
      const inHg = !!this.lastSnap?.marketTrade?.haggleNumpadLive;
      hgRow.style.display = inHg ? 'flex' : 'none';
      const counter = np.haggleCounterOffer ?? this.lastSnap?.marketTrade?.haggleCounterOffer ?? null;
      const cBtn = hgRow.querySelector<HTMLButtonElement>('#np-hg-counter');
      if (cBtn) {
        cBtn.disabled = counter === null;
        cBtn.textContent = counter !== null ? `老闆還價 ${counter}` : '老闆未還價';
      }
      const c95 = hgRow.querySelector<HTMLButtonElement>('#np-hg-95');
      const c90 = hgRow.querySelector<HTMLButtonElement>('#np-hg-90');
      if (c95) c95.disabled = counter === null;
      if (c90) c90.disabled = counter === null;
    }
  }

  private buildGridPicker(snap: ModelSnapshot): HTMLElement {
    const gp = snap.gridPicker!;
    // Fixed outer section key + fixed pool of 64 buttons: node references NEVER change while open.
    // Labels/icons/.selected/disabled/visibility/cols all update in place in updateGridPickerLive.
    const el = this.section('gridPickerPanel', 'gridPickerPanelFixedOuterV2', () => {
      const box = document.createElement('div');
      box.id = 'grid-picker';
      box.dataset.secId = 'gridPickerPanel';
      box.className = 'brass-panel sub-oil-panel gp-panel';
      box.style.pointerEvents = 'auto';

      const { head } = this.buildSubHeader('lp-title', gp.title, () => { void this.input.closeCharacterSelectOnce(); }, 'ESC');
      box.appendChild(head);

      const sub = document.createElement('div');
      sub.className = 'gp-sub';
      sub.dataset.gpSub = '1';
      sub.style.display = 'none';
      box.appendChild(sub);

      const grid = document.createElement('div');
      grid.className = 'gp-grid';
      box.appendChild(grid);
      return box;
    });
    this.updateGridPickerLive(el, snap);
    return el;
  }

  private makeGridCellButton(): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gp-cell';
    const num = document.createElement('span');
    num.className = 'gp-idx';
    const img = document.createElement('img');
    img.className = 'gp-ico';
    img.alt = '';
    img.style.display = 'none';
    const lbl = document.createElement('span');
    lbl.className = 'gp-label';
    b.append(img, lbl, num);
    b.onclick = () => {
      if (b.disabled) return;
      const idx = Number(b.dataset.cellIndex ?? '-1');
      if (Number.isFinite(idx) && idx >= 0) void this.input.selectGridCell(idx);
    };
    return b;
  }

  private updateGridPickerLive(el: HTMLElement, snap: ModelSnapshot): void {
    const gp = snap.gridPicker;
    if (!gp) return;
    const titleEl = el.querySelector<HTMLElement>('.lp-title');
    if (titleEl && titleEl.textContent !== gp.title) titleEl.textContent = gp.title;
    const escBtn = el.querySelector<HTMLButtonElement>('.lp-head .menu-esc-btn');
    if (escBtn) {
      escBtn.style.display = gp.escAllowed === false ? 'none' : '';
      const et = gp.escLabel || 'ESC';
      if (escBtn.textContent !== et) escBtn.textContent = et;
    }
    const subEl = el.querySelector<HTMLElement>('[data-gp-sub]');
    if (subEl) {
      const st = gp.subtitle || '';
      if (subEl.textContent !== st) subEl.textContent = st;
      const sd = st ? '' : 'none';
      if (subEl.style.display !== sd) subEl.style.display = sd;
    }
    const grid = el.querySelector<HTMLElement>('.gp-grid');
    if (!grid) return;
    // Reconcile button children ONLY when item count changes; labels/cursor/disabled always in place.
    if (grid.childElementCount !== gp.cells.length) {
      const want: HTMLElement[] = gp.cells.map(() => this.makeGridCellButton());
      grid.replaceChildren(...want);
    }
    const wantCols = `repeat(${Math.max(1, Math.min(8, gp.cols))}, minmax(0, 1fr))`;
    if (grid.style.gridTemplateColumns !== wantCols) grid.style.gridTemplateColumns = wantCols;
    grid.classList.toggle('gp-single', gp.cols <= 1);
    const cells = el.querySelectorAll<HTMLButtonElement>('.gp-cell');
    for (let i = 0; i < cells.length; i++) {
      const btn = cells[i];
      const cell = gp.cells[i];
      if (!cell) { btn.style.display = 'none'; continue; }
      btn.style.display = '';
      btn.dataset.cellIndex = String(cell.index);
      btn.classList.toggle('selected', this.pinnedGridIdx(cell.index, gp.cursor));
      btn.disabled = !!cell.disabled;
      const num = btn.querySelector<HTMLElement>('.gp-idx');
      if (num && num.textContent !== String(cell.index + 1)) num.textContent = String(cell.index + 1);
      const lbl = btn.querySelector<HTMLElement>('.gp-label');
      if (lbl && lbl.textContent !== cell.text) lbl.textContent = cell.text;
      const img = btn.querySelector<HTMLImageElement>('.gp-ico');
      if (img) {
        img.style.display = cell.iconUrl ? '' : 'none';
        if (cell.iconUrl && img.getAttribute('src') !== cell.iconUrl) img.src = cell.iconUrl;
      }
    }
    this.renderSubKeeperThumb(el.querySelector('.lp-keeper-slot'), gp.keeperBlock);
  }

  /** Oil name_grid_init (2E09:26A5) panel: drives hidden DOS grid via real direction keys + ONE Enter. */
  private buildNameGridPanel(snap: ModelSnapshot): HTMLElement {
    const el = this.section('nameGridPanel', 'nameGridOilFixedOuterV1', () => {
      const box = document.createElement('div');
      box.id = 'name-grid-panel';
      box.dataset.secId = 'nameGridPanel';
      box.className = 'brass-panel sub-oil-panel ng-panel';
      box.style.pointerEvents = 'auto';

      const { head } = this.buildSubHeader('lp-title', '名字輸入', null);
      box.appendChild(head);

      const sub = document.createElement('div');
      sub.className = 'ng-subtitle';
      box.appendChild(sub);

      const inputCard = document.createElement('div');
      inputCard.className = 'ng-input-card';
      const inputHead = document.createElement('div');
      inputHead.className = 'ng-input-head';
      inputHead.textContent = '目前輸入的名字';
      const maxBadge = document.createElement('span');
      maxBadge.className = 'ng-max-badge';
      inputHead.appendChild(maxBadge);
      const slots = document.createElement('div');
      slots.className = 'ng-slots';
      for (let i = 0; i < 12; i++) {
        const s = document.createElement('span');
        s.className = 'ng-slot';
        slots.appendChild(s);
      }
      inputCard.append(inputHead, slots);
      box.appendChild(inputCard);

      const gridLabel = document.createElement('div');
      gridLabel.className = 'ng-sec-label';
      gridLabel.textContent = '字格（點字輸入）';
      box.appendChild(gridLabel);
      const charGrid = document.createElement('div');
      charGrid.className = 'ng-char-grid';
      for (let i = 0; i < 60; i++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ng-char-btn';
        b.dataset.c = String(30 + i);
        b.onclick = () => {
          if (b.disabled) return;
          void this.input.nameGridActivate(Number(b.dataset.c ?? '30'));
        };
        charGrid.appendChild(b);
      }
      box.appendChild(charGrid);

      const catLabel = document.createElement('div');
      catLabel.className = 'ng-sec-label';
      catLabel.textContent = '分類檢字（筆畫 / 英數）';
      box.appendChild(catLabel);
      const catGrid = document.createElement('div');
      catGrid.className = 'ng-cat-grid';
      for (let k = 0; k < 20; k++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ng-cat-btn';
        b.dataset.c = String(10 + k);
        b.onclick = () => void this.input.nameGridActivate(Number(b.dataset.c ?? '10'));
        catGrid.appendChild(b);
      }
      box.appendChild(catGrid);

      const controls = document.createElement('div');
      controls.className = 'ng-controls';
      const mkCtrl = (cls: string, label: string, c: number, title: string) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ng-ctrl-btn ' + cls;
        b.textContent = label;
        b.title = title;
        b.dataset.c = String(c);
        b.onclick = () => { if (!b.disabled) void this.input.nameGridActivate(c); };
        controls.appendChild(b);
        return b;
      };
      mkCtrl('ng-ctrl-prev', '上一頁', 90, '字表上一頁 (<<)');
      mkCtrl('ng-ctrl-next', '下一頁', 91, '字表下一頁 (>>)');
      mkCtrl('ng-ctrl-alnum', '英數', 1, '切換英數字元分類');
      mkCtrl('ng-ctrl-left', '左移', 5, '名字插入光標左移');
      mkCtrl('ng-ctrl-right', '右移', 6, '名字插入光標右移');
      mkCtrl('ng-ctrl-space', '空格', 7, '插入一個全形空格');
      box.appendChild(controls);

      const actions = document.createElement('div');
      actions.className = 'ng-actions';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ng-action-btn ng-cancel-btn';
      cancelBtn.textContent = '保留原名（結束）';
      cancelBtn.onclick = () => void this.input.nameGridActivate(0);
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'ng-action-btn ng-ok-btn';
      okBtn.textContent = '決定（確認名字）';
      okBtn.onclick = () => { if (!okBtn.disabled) void this.input.nameGridActivate(2); };
      actions.append(cancelBtn, okBtn);
      box.appendChild(actions);
      return box;
    });
    this.updateNameGridLive(el, snap);
    return el;
  }

  private updateNameGridLive(el: HTMLElement, snap: ModelSnapshot): void {
    const ng = snap.nameGrid;
    if (!ng) return;
    const titleEl = el.querySelector<HTMLElement>('.lp-title');
    if (titleEl && titleEl.textContent !== ng.title) titleEl.textContent = ng.title;
    this.renderSubKeeperThumb(el.querySelector('.lp-keeper-slot'), ng.keeperBlock);
    const sub = el.querySelector<HTMLElement>('.ng-subtitle');
    const subText = ng.charCount === 0
      ? (ng.mode === 'force' ? `${ng.subtitle}（尚未輸入文字，「決定」暫時置灰）` : ng.subtitle)
      : ng.subtitle;
    if (sub && sub.textContent !== subText) sub.textContent = subText;
    const badge = el.querySelector<HTMLElement>('.ng-max-badge');
    const badgeText = `最多 ${ng.maxChars} 字`;
    if (badge && badge.textContent !== badgeText) badge.textContent = badgeText;

    const chars = Array.from(ng.name);
    const hlC = this.input.nameGridHighlightC ?? ng.cursor;
    const slots = el.querySelectorAll<HTMLElement>('.ng-slot');
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (i >= ng.maxChars) { s.style.display = 'none'; continue; }
      s.style.display = '';
      const ch = chars[i] ?? '';
      if (s.textContent !== ch) s.textContent = ch;
      s.classList.toggle('caret', i === ng.caretPos);
    }

    const charBtns = el.querySelectorAll<HTMLButtonElement>('.ng-char-btn');
    for (let i = 0; i < charBtns.length; i++) {
      const b = charBtns[i];
      const txt = ng.cells[i] ?? '';
      if (b.textContent !== txt) b.textContent = txt;
      b.disabled = !txt;
      b.classList.toggle('empty', !txt);
      b.classList.toggle('selected', hlC === 30 + i);
    }
    const catBtns = el.querySelectorAll<HTMLButtonElement>('.ng-cat-btn');
    for (let k = 0; k < catBtns.length; k++) {
      const b = catBtns[k];
      const label = ng.categories[k] ?? '';
      if (b.textContent !== label) b.textContent = label;
      b.classList.toggle('selected', hlC === 10 + k);
    }
    const ctrlBtns = el.querySelectorAll<HTMLButtonElement>('.ng-ctrl-btn');
    for (const b of ctrlBtns) b.classList.toggle('selected', Number(b.dataset.c) === hlC);

    const cancelBtn = el.querySelector<HTMLButtonElement>('.ng-cancel-btn');
    if (cancelBtn) cancelBtn.style.display = ng.mode === 'cancelable' ? '' : 'none';
    const okBtn = el.querySelector<HTMLButtonElement>('.ng-ok-btn');
    if (okBtn) {
      okBtn.disabled = ng.charCount === 0;
      okBtn.classList.toggle('disabled', ng.charCount === 0);
      okBtn.classList.toggle('selected', hlC === 2);
    }
  }

  private buildRatioPanel(snap: ModelSnapshot): HTMLElement {
    const rp = snap.ratioPanel!;
    const rowCount = rp.kind === 'food' ? 2 : 3;
    // Section key contains only structural kind (never HP/text/cursor); buttons DOM nodes are never rebuilt.
    const el = this.section('ratioPanel', 'ratioPanelFixed|' + rp.kind, () => {
      const box = document.createElement('div');
      box.id = 'ratio-panel';
      box.dataset.secId = 'ratioPanel';
      box.className = 'brass-panel sub-oil-panel ratio-panel';
      box.style.pointerEvents = 'auto';

      const { head } = this.buildSubHeader('lp-title', rp.title, () => { void this.input.closeCharacterSelectOnce(); }, '完成 ESC');
      box.appendChild(head);

      const list = document.createElement('div');
      list.className = 'ratio-rows';
      for (let r = 0; r < rowCount; r++) {
        const row = document.createElement('div');
        row.className = 'ratio-row';
        const lbl = document.createElement('div');
        lbl.className = 'ratio-label';
        const trackWrap = document.createElement('div');
        trackWrap.className = 'ratio-mid';
        const track = document.createElement('div');
        track.className = 'ratio-track';
        const fill = document.createElement('div');
        fill.className = 'ratio-fill';
        track.appendChild(fill);
        const detail = document.createElement('div');
        detail.className = 'ratio-detail';
        trackWrap.append(track, detail);

        const minus = document.createElement('button');
        minus.type = 'button';
        minus.className = 'ratio-btn ratio-minus';
        minus.textContent = '−';
        minus.title = '減少（真鍵移動光標後確認一次）';
        minus.onclick = () => { const c = Number(minus.dataset.c ?? '-1'); if (c >= 0) void this.input.selectGridCellQueued(c); };
        const plus = document.createElement('button');
        plus.type = 'button';
        plus.className = 'ratio-btn ratio-plus';
        plus.textContent = '＋';
        plus.title = '增加（真鍵移動光標後確認一次）';
        plus.onclick = () => { const c = Number(plus.dataset.c ?? '-1'); if (c >= 0) void this.input.selectGridCellQueued(c); };

        // Order: label | minus | bar+detail | plus
        row.append(lbl, minus, trackWrap, plus);
        list.appendChild(row);
      }
      box.appendChild(list);

      const hint = document.createElement('div');
      hint.className = 'ratio-hint';
      hint.textContent = '數值與規則由原版內核計算，調整完按「完成 ESC」返回。';
      box.appendChild(hint);
      return box;
    });
    this.updateRatioPanelLive(el, snap);
    return el;
  }

  private updateRatioPanelLive(el: HTMLElement, snap: ModelSnapshot): void {
    const rp = snap.ratioPanel;
    if (!rp) return;
    const titleEl = el.querySelector<HTMLElement>('.lp-title');
    if (titleEl && titleEl.textContent !== rp.title) titleEl.textContent = rp.title;
    this.renderSubKeeperThumb(el.querySelector('.lp-keeper-slot'), rp.keeperBlock);
    const rows = el.querySelectorAll<HTMLElement>('.ratio-row');
    for (let r = 0; r < rows.length; r++) {
      const rowEl = rows[r];
      const item = rp.rows[r];
      if (!item) { rowEl.style.display = 'none'; continue; }
      rowEl.style.display = '';
      const lbl = rowEl.querySelector<HTMLElement>('.ratio-label');
      if (lbl && lbl.textContent !== item.label) lbl.textContent = item.label;
      const det = rowEl.querySelector<HTMLElement>('.ratio-detail');
      if (det && det.textContent !== item.detail) det.textContent = item.detail;
      const fill = rowEl.querySelector<HTMLElement>('.ratio-fill');
      const pct = item.pct !== null ? Math.max(0, Math.min(100, item.pct)) : null;
      if (fill && pct !== null) fill.style.width = `${pct}%`;
      const minus = rowEl.querySelector<HTMLButtonElement>('.ratio-minus');
      const plus = rowEl.querySelector<HTMLButtonElement>('.ratio-plus');
      if (minus) {
        minus.dataset.c = String(item.minusC);
        minus.classList.toggle('selected', rp.cursor === item.minusC);
      }
      if (plus) {
        plus.dataset.c = String(item.plusC);
        plus.classList.toggle('selected', rp.cursor === item.plusC);
      }
    }
  }

  private buildEnvSettingsPanel(snap: ModelSnapshot): HTMLElement {
    const el = this.section('envSettingsPanel', 'envSettingsOilFixedOuterV1', () => {
      const box = document.createElement('div');
      box.id = 'env-settings-panel';
      box.dataset.secId = 'envSettingsPanel';
      box.className = 'brass-panel sub-oil-panel env-panel';
      box.style.pointerEvents = 'auto';

      const { head } = this.buildSubHeader('lp-title', '環境設定', () => { void this.input.closeCharacterSelectOnce(); }, '完成 ESC');
      box.appendChild(head);

      const list = document.createElement('div');
      list.className = 'env-rows';
      const addToggleRow = (key: string, label: string, c: number) => {
        const row = document.createElement('div');
        row.className = 'env-row env-toggle-row';
        row.dataset.rowKey = key;
        const lbl = document.createElement('span');
        lbl.className = 'env-label';
        lbl.textContent = label;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'env-toggle-btn';
        btn.dataset.c = String(c);
        btn.onclick = () => { const ci = Number(btn.dataset.c ?? c); void this.input.selectGridCellQueued(ci); };
        row.append(lbl, btn);
        list.appendChild(row);
      };
      addToggleRow('effect', '表示效果', 0);
      addToggleRow('bgm', '背景音樂 BGM', 2);

      const addSliderRow = (key: string, label: string, minusC: number, plusC: number) => {
        const row = document.createElement('div');
        row.className = 'env-row env-slider-row';
        row.dataset.rowKey = key;
        row.dataset.minC = String(minusC);
        row.dataset.maxC = String(plusC);
        const lbl = document.createElement('span');
        lbl.className = 'env-label';
        lbl.textContent = label;
        const minus = document.createElement('button');
        minus.type = 'button';
        minus.className = 'env-step-btn env-minus';
        minus.textContent = '−';
        minus.onclick = () => { const ci = Number(row.dataset.minC ?? minusC); void this.input.selectGridCellQueued(ci); };
        const track = document.createElement('div');
        track.className = 'ratio-track env-track';
        const fill = document.createElement('div');
        fill.className = 'ratio-fill';
        track.appendChild(fill);
        const val = document.createElement('span');
        val.className = 'env-val';
        const plus = document.createElement('button');
        plus.type = 'button';
        plus.className = 'env-step-btn env-plus';
        plus.textContent = '＋';
        plus.onclick = () => { const ci = Number(row.dataset.maxC ?? plusC); void this.input.selectGridCellQueued(ci); };
        row.append(lbl, minus, track, val, plus);
        list.appendChild(row);
      };
      addSliderRow('mouse', '滑鼠靈敏度', 4, 5);
      addSliderRow('seaMove', '海上移動值', 6, 7);
      addSliderRow('seaSpeed', '海上速度', 8, 9);
      box.appendChild(list);

      const hint = document.createElement('div');
      hint.className = 'ratio-hint';
      hint.textContent = '所有設定修改由原版內核即時執行；完成後按「完成 ESC」關閉。';
      box.appendChild(hint);
      return box;
    });
    this.updateEnvSettingsLive(el, snap);
    return el;
  }

  private updateEnvSettingsLive(el: HTMLElement, snap: ModelSnapshot): void {
    const es = snap.envSettings;
    if (!es) return;
    this.renderSubKeeperThumb(el.querySelector('.lp-keeper-slot'), es.keeperBlock);
    const toggles = el.querySelectorAll<HTMLButtonElement>('.env-toggle-btn');
    const tVals = [es.effectOn, es.bgmOn];
    const tCs = [0, 2];
    for (let i = 0; i < toggles.length; i++) {
      const b = toggles[i];
      const on = tVals[i] ? true : false;
      const txt = on ? '開啟' : '關閉';
      if (b.textContent !== txt) b.textContent = txt;
      b.classList.toggle('on', on);
      b.classList.toggle('selected', es.cursor === tCs[i] || es.cursor === tCs[i] + 1);
    }
    const vals = [es.mouseVal, es.seaMoveVal, es.seaSpeedVal];
    const maxs = [4, 10, 10];
    const minCs = [4, 6, 8];
    const plusCs = [5, 7, 9];
    const srows = el.querySelectorAll<HTMLElement>('.env-slider-row');
    for (let i = 0; i < srows.length; i++) {
      const row = srows[i];
      const v = vals[i] ?? 0;
      const valEl = row.querySelector<HTMLElement>('.env-val');
      if (valEl && valEl.textContent !== String(v)) valEl.textContent = String(v);
      const fill = row.querySelector<HTMLElement>('.ratio-fill');
      if (fill) fill.style.width = `${Math.max(0, Math.min(100, (v / (maxs[i] || 10)) * 100))}%`;
      const minus = row.querySelector<HTMLButtonElement>('.env-minus');
      const plus = row.querySelector<HTMLButtonElement>('.env-plus');
      if (minus) minus.classList.toggle('selected', es.cursor === minCs[i]);
      if (plus) plus.classList.toggle('selected', es.cursor === plusCs[i]);
    }
  }

  private buildFacilityMenu(snap: ModelSnapshot): HTMLElement {
    if (snap.menu.kind === 'yesno' || snap.yesNoPrompt) return this.buildYesNoBar(snap);
    // Fixed section key: outer #facility-menu and its header ESC button are NEVER destroyed/rebuilt while
    // open. Item count changes reconcile inner .menu-list only; label text updates in place in updateMenuButtonStates.
    const key = 'facMenuStableOuterFixedKey';
    const el = this.section('facilityMenu', key, () => {
      const box = document.createElement('div');
      box.id = 'facility-menu';
      box.dataset.secId = 'facilityMenu';
      box.className = 'brass-panel';
      box.style.pointerEvents = 'auto';
      const title = document.createElement('div');
      title.className = 'menu-box-title';
      const label = document.createElement('span');
      label.className = 'menu-title-label';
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
    const labelEl = el.querySelector<HTMLElement>('.menu-title-label');
    const compactItems = snap.menu.items.map((t) => t.replace(/\s+/g, ''));
    const isBlackjackRound = compactItems.length === 2 && compactItems[0] === '發牌' && compactItems[1] === '停牌';
    const wantTitle = isBlackjackRound ? '二十一點 · 發牌 / 停牌（請選項結算）' : (snap.scene === 'title' ? '主選單' : facilityLabel(snap.scene));
    if (labelEl && labelEl.textContent !== wantTitle) labelEl.textContent = wantTitle;
    const escBtn = el.querySelector<HTMLElement>('.menu-esc-btn');
    const wantEscDisp = isBlackjackRound ? 'none' : '';
    if (escBtn && escBtn.style.display !== wantEscDisp) escBtn.style.display = wantEscDisp;
    // Market 行情羅盤 entry button (single persistent child on cached node; display toggled in place)
    if (!el.querySelector('#facility-market-intel-btn')) {
      const ib = document.createElement('button');
      ib.type = 'button';
      ib.id = 'facility-market-intel-btn';
      ib.className = 'town-drawer-btn facility-intel-btn';
      ib.textContent = '行情羅盤 · 買賣助手';
      ib.style.marginTop = '6px';
      ib.style.width = '100%';
      ib.onclick = () => this.setMarketIntelOpen(true, 'port');
      el.appendChild(ib);
    }
    const fib = el.querySelector<HTMLElement>('#facility-market-intel-btn');
    if (fib) {
      const itemsC = snap.menu.items.map((x) => x.replace(/\s+/g, ''));
      const showIb = snap.scene === 'market' && snap.menu.count === 4 && (itemsC.some((t) => t.includes('物價')) || itemsC.some((t) => t.includes('買進')));
      fib.style.display = showIb ? '' : 'none';
    }
    this.updateMenuButtonStates(el, snap);
    return el;
  }

  private lastYesNoPromptText = '';
  private lastYesNoPromptAt = 0;

  /** Standalone Yes/No bar for covered yes_no_prompt screens (items fixed ['是', '否']). */
  private buildYesNoBar(snap: ModelSnapshot): HTMLElement {
    // Fixed section key: typewriter prompt text updates in place; Yes/No buttons are NEVER rebuilt while typing.
    const cleanTxt = (snap.dialogue.lines || []).slice(-2).join(' ').trim();
    if (cleanTxt && cleanTxt !== '是 否') {
      this.lastYesNoPromptText = cleanTxt;
      this.lastYesNoPromptAt = Date.now();
    }
    const text = cleanTxt || (Date.now() - this.lastYesNoPromptAt < 4000 ? this.lastYesNoPromptText : '請確認選擇');
    const el = this.section('yesNoBar', 'yesNoBarFixed', () => {
      const bar = document.createElement('div');
      bar.id = 'yesno-bar';
      bar.dataset.secId = 'yesNoBar';
      bar.className = 'brass-panel';
      bar.style.pointerEvents = 'auto';
      const prompt = document.createElement('div');
      prompt.className = 'yesno-prompt';
      prompt.textContent = text;
      const extraTag = document.createElement('div');
      extraTag.className = 'yesno-extra-tag';
      extraTag.style.display = 'none';
      bar.appendChild(prompt);
      bar.appendChild(extraTag);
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
      const qc = document.createElement('button');
      qc.className = 'setup-btn yesno-btn yesno-quote-cancel';
      qc.id = 'btn-quote-cancel';
      qc.style.display = 'none';
      qc.textContent = '放棄不買';
      qc.onclick = () => {
        if (!this.tradeRunner || this.tradeRunner.isRunningNow()) return;
        void this.tradeRunner.declineQuoteSafely();
      };
      row.append(yes, no, qc);
      bar.appendChild(row);
      return bar;
    });
    const promptEl = el.querySelector('.yesno-prompt');
    if (promptEl && promptEl.textContent !== text) promptEl.textContent = text;
    const mt = snap.marketTrade;
    const qLive = !!mt?.quoteLive;
    const yesB = el.querySelector<HTMLButtonElement>('#btn-yesno-yes');
    const noB = el.querySelector<HTMLButtonElement>('#btn-yesno-no');
    const qcB = el.querySelector<HTMLButtonElement>('#btn-quote-cancel');
    const tag = el.querySelector<HTMLElement>('.yesno-extra-tag');
    if (yesB) {
      const yTxt = qLive ? '按價買入' : '是';
      if (yesB.textContent !== yTxt) yesB.textContent = yTxt;
    }
    if (noB) {
      const nTxt = qLive ? '議價砍價' : '否';
      if (noB.textContent !== nTxt) noB.textContent = nTxt;
    }
    if (qcB) {
      const d = qLive ? '' : 'none';
      if (qcB.style.display !== d) qcB.style.display = d;
      const dis = !!(this.tradeRunner && this.tradeRunner.isRunningNow());
      if (qcB.disabled !== dis) qcB.disabled = dis;
    }
    if (tag) {
      if (qLive && mt) {
        const parts: string[] = [];
        if (mt.merchantFlavorText) parts.push(`掌櫃：${mt.merchantFlavorText}`);
        if (mt.taxFree === true) parts.push('免稅證 ✓');
        else if (mt.taxFree === false) parts.push('含 20% 購買稅');
        const h = parts.join(' · ');
        tag.style.display = h ? '' : 'none';
        if (tag.textContent !== h) tag.textContent = h;
        tag.dataset.mood = mt.merchantFlavorMood || '';
      } else {
        tag.style.display = 'none';
      }
    }
    const selIdx = this.pinnedMenuCursor(snap);
    el.querySelector('#btn-yesno-yes')?.classList.toggle('selected', selIdx === 0);
    el.querySelector('#btn-yesno-no')?.classList.toggle('selected', selIdx === 1);
    return el;
  }

  private tradeRunner: TradeRunner | null = null;
  private cruiseSkipEnabled = false;
  private cruiseSkipNotes: string[] = [];
  private lastSeaNoticeText = '';
  private lastSeaNoticeAt = 0;
  battlePendingHex: { col: number; row: number } | null = null;
  private lastBattleAttackAt = -100000;

  setCruiseSkipState(enabled: boolean, notes: string[]): void {
    this.cruiseSkipEnabled = enabled;
    this.cruiseSkipNotes = notes.slice();
  }

  getQuickSupplyScopePref(): 'all' | 'flagship' {
    return this.qsScopeAll ? 'all' : 'flagship';
  }
  private marketIntelOpen = false;
  private marketIntelTab: 'port' | 'ledger' | 'tips' = 'port';
  private marketIntelEl: HTMLElement | null = null;
  private marketPriceBoardFilterCat = -1;
  private cartDraft = new Map<number, number>();
  crossPortProvider: ((cat: number) => string) | null = null;
  private miSelectedCat = 0;

  setTradeController(tr: TradeRunner | null): void { this.tradeRunner = tr; }

  isMarketIntelOpen(): boolean {
    return this.marketIntelOpen && !!this.marketIntelEl && this.marketIntelEl.style.display !== 'none';
  }

  setMarketIntelOpen(open: boolean, tab?: 'port' | 'ledger' | 'tips' | 'cross'): void {
    this.marketIntelOpen = !!open;
    if (tab === 'port') this.marketIntelTab = 'port';
    else if (tab === 'ledger' || tab === 'cross') this.marketIntelTab = 'ledger';
    else if (tab === 'tips') this.marketIntelTab = 'tips';
    if (!open && this.marketIntelEl) this.marketIntelEl.style.display = 'none';
  }

  private renderTradeRunPill(): void {
    const tr = this.tradeRunner;
    const st = tr ? tr.getState() : null;
    let pill = document.getElementById('trade-run-pill') as HTMLElement | null;
    if (!st || st.phase !== 'running') {
      if (pill) pill.style.display = 'none';
      return;
    }
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'trade-run-pill';
      pill.className = 'brass-panel';
      pill.style.pointerEvents = 'auto';
      const note = document.createElement('div');
      note.className = 'trp-note';
      const foot = document.createElement('div');
      foot.className = 'trp-foot';
      const prog = document.createElement('span');
      prog.className = 'trp-prog';
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.id = 'trade-run-cancel-btn';
      cancel.textContent = '中止';
      cancel.onclick = () => tr?.cancel();
      foot.append(prog, cancel);
      pill.append(note, foot);
      (this.root.parentElement || document.body).appendChild(pill);
    }
    pill.style.display = '';
    const n = pill.querySelector('.trp-note');
    const t = st.note || '執行中…';
    if (n && n.textContent !== t) n.textContent = t;
    const pg = pill.querySelector('.trp-prog');
    const pt = `${st.progress}% · 按物理鍵或點中止即停`;
    if (pg && pg.textContent !== pt) pg.textContent = pt;
  }

  private buildMarketBuySidePanel(snap: ModelSnapshot): HTMLElement {
    const buyGoods = snap.marketTrade?.buyGoods ?? [];
    const goodsSig = buyGoods.map((g) => `${g.index}:${g.goodsId}`).join(',');
    const el = this.section('marketBuySide', `marketBuySide|${goodsSig}`, () => {
      const box = document.createElement('div');
      box.id = 'market-buy-side';
      box.className = 'brass-panel sub-oil-panel mbs-panel';
      box.style.pointerEvents = 'auto';

      const head = document.createElement('div');
      head.className = 'mbs-head';
      head.innerHTML = '<strong>買進購物車</strong>';
      const swBtn = document.createElement('button');
      swBtn.type = 'button';
      swBtn.id = 'mb-switch-sell';
      swBtn.className = 'mbs-mini-btn';
      swBtn.textContent = '切去賣出 →';
      swBtn.onclick = () => { if (this.tradeRunner && !this.tradeRunner.isRunningNow()) void this.tradeRunner.switchMarketMode('sell'); };
      head.appendChild(swBtn);
      box.appendChild(head);

      const optRow = document.createElement('div');
      optRow.className = 'mbs-opt-row';
      const foldB = document.createElement('button');
      foldB.type = 'button';
      foldB.id = 'mb-autofold-toggle';
      foldB.className = 'mbs-link-btn';
      foldB.onclick = () => this.tradeRunner?.setAutoFoldInfoBoxes(!this.tradeRunner.isAutoFoldEnabled());
      optRow.appendChild(foldB);
      const intelB = document.createElement('button');
      intelB.type = 'button';
      intelB.id = 'mb-open-intel';
      intelB.className = 'mbs-link-btn';
      intelB.textContent = '行情羅盤';
      intelB.onclick = () => this.setMarketIntelOpen(true, 'port');
      optRow.appendChild(intelB);
      box.appendChild(optRow);

      const taxLine = document.createElement('div');
      taxLine.className = 'mbs-tax-line';
      box.appendChild(taxLine);

      const rowsWrap = document.createElement('div');
      rowsWrap.className = 'mbs-rows';
      for (const bg of buyGoods) {
        const gid = bg.goodsId;
        const r = document.createElement('div');
        r.className = 'mbs-row';
        r.dataset.gid = String(gid);
        const info = document.createElement('div');
        info.className = 'mbs-info';
        const img = document.createElement('img');
        img.className = 'mbs-ico';
        img.alt = '';
        if (gid < 46) img.src = goodsIconImageUrl(gid)!;
        const nm = document.createElement('span');
        nm.className = 'mbs-name';
        nm.textContent = gid < 46 ? GOODS_ICON_NAMES[gid] : `商品${gid}`;
        const pr = document.createElement('span');
        pr.className = 'mbs-price';
        info.append(img, nm, pr);
        const ctr = document.createElement('div');
        ctr.className = 'mbs-ctrl';
        const qv = document.createElement('span');
        qv.className = 'mbs-qty';
        ctr.appendChild(qv);
        for (const [lbl, d] of [['-10', -10], ['-1', -1], ['+1', 1], ['+10', 10]] as Array<[string, number]>) {
          const sb = document.createElement('button');
          sb.type = 'button';
          sb.className = 'mbs-step';
          sb.textContent = lbl;
          sb.onclick = () => {
            const cur = this.cartDraft.get(gid) || 0;
            this.cartDraft.set(gid, Math.max(0, Math.min(99999, cur + d)));
          };
          ctr.appendChild(sb);
        }
        r.append(info, ctr);
        rowsWrap.appendChild(r);
      }
      box.appendChild(rowsWrap);

      const foot = document.createElement('div');
      foot.className = 'mbs-foot';
      const clearB = document.createElement('button');
      clearB.type = 'button';
      clearB.id = 'mc-clear-cart';
      clearB.textContent = '清空清單';
      clearB.onclick = () => { this.cartDraft.clear(); };
      const runB = document.createElement('button');
      runB.type = 'button';
      runB.id = 'mc-run-buy-cart';
      runB.className = 'mbs-primary-btn';
      runB.textContent = '一鍵採購';
      runB.onclick = () => {
        if (!this.tradeRunner || this.tradeRunner.isRunningNow()) return;
        const items: Array<{ goodsId: number; qty: number }> = [];
        for (const [gid, qty] of this.cartDraft.entries()) if (qty > 0) items.push({ goodsId: gid, qty });
        if (!items.length) return;
        this.cartDraft.clear();
        void this.tradeRunner.buyCart(items);
      };
      foot.append(clearB, runB);
      box.appendChild(foot);

      const status = document.createElement('div');
      status.className = 'mbs-status';
      box.appendChild(status);
      return box;
    });

    const cellsByIdx = new Map<number, { price?: number; text: string }>();
    for (const c of snap.gridPicker?.cells || []) cellsByIdx.set(c.index, c);
    el.querySelectorAll<HTMLElement>('.mbs-row').forEach((r) => {
      const gid = Number(r.dataset.gid);
      const bg = buyGoods.find((g) => g.goodsId === gid);
      const cell = bg ? cellsByIdx.get(bg.index) : undefined;
      const pr = r.querySelector<HTMLElement>('.mbs-price');
      if (pr) {
        const pt = cell && cell.price !== undefined ? `@${cell.price}` : '';
        if (pr.textContent !== pt) pr.textContent = pt;
      }
      const q = r.querySelector<HTMLElement>('.mbs-qty');
      if (q) {
        const qt = String(this.cartDraft.get(gid) || 0);
        if (q.textContent !== qt) q.textContent = qt;
        q.classList.toggle('nonzero', qt !== '0');
      }
    });
    const mt = snap.marketTrade;
    const taxLine = el.querySelector<HTMLElement>('.mbs-tax-line');
    if (taxLine) {
      const taxTxt = mt?.taxFree === true ? '持免稅證：免 20% 購買稅' : mt?.taxFree === false ? '購買稅 +20%（內核已計入單價）' : '稅則由內核自動計入單價';
      if (taxLine.textContent !== taxTxt) taxLine.textContent = taxTxt;
    }
    const foldB = el.querySelector<HTMLButtonElement>('#mb-autofold-toggle');
    if (foldB) {
      const on = this.tradeRunner ? this.tradeRunner.isAutoFoldEnabled() : true;
      const ft = `略過稅則/客套框：${on ? '開' : '關'}`;
      if (foldB.textContent !== ft) foldB.textContent = ft;
    }
    const runB = el.querySelector<HTMLButtonElement>('#mc-run-buy-cart');
    const st = this.tradeRunner ? this.tradeRunner.getState() : null;
    const running = !!st && st.phase === 'running';
    let totalQ = 0;
    for (const q of this.cartDraft.values()) totalQ += q;
    if (runB) {
      runB.disabled = running || totalQ === 0;
      const bt = totalQ > 0 ? `一鍵採購（${totalQ}件）` : '一鍵採購';
      if (runB.textContent !== bt) runB.textContent = bt;
    }
    const swBtn = el.querySelector<HTMLButtonElement>('#mb-switch-sell');
    if (swBtn) swBtn.disabled = running;
    const status = el.querySelector<HTMLElement>('.mbs-status');
    if (status) {
      let html = '';
      if (st && st.phase !== 'idle' && st.kind !== 'autoFold') {
        const resHtml = st.results.length > 0
          ? `<div class="mbs-res-list">${st.results.slice(-5).map((r) => `<div>${escHtml(r.name)}：${r.done}/${r.requested}${r.note ? ' · ' + escHtml(r.note) : ''}</div>`).join('')}</div>`
          : '';
        html = `<div class="mbs-status-line">${escHtml(st.note)}</div>${resHtml}`;
      } else {
        html = '<div class="mbs-hint-sm">點左側商品走原流程；這裡配量後可一鍵買多種（全程真鍵，金幣艙位由內核判）。</div>';
      }
      if (status.dataset.mbsHtml !== html) { status.dataset.mbsHtml = html; status.innerHTML = html; }
    }
    return el;
  }

  private buildMarketSellSidePanel(snap: ModelSnapshot): HTMLElement {
    const cells = snap.gridPicker?.cells || [];
    const cellSig = cells.map((c) => `${c.index}:${c.goodsId ?? c.text}`).join(',');
    const el = this.section('marketSellSide', `marketSellSide|${cellSig}`, () => {
      const box = document.createElement('div');
      box.id = 'market-sell-side';
      box.className = 'brass-panel sub-oil-panel mss-panel';
      box.style.pointerEvents = 'auto';
      const head = document.createElement('div');
      head.className = 'mbs-head';
      head.innerHTML = '<strong>賣出助手</strong>';
      const swB = document.createElement('button');
      swB.type = 'button';
      swB.id = 'ms-switch-buy';
      swB.className = 'mbs-mini-btn';
      swB.textContent = '切去買進 →';
      swB.onclick = () => { if (this.tradeRunner && !this.tradeRunner.isRunningNow()) void this.tradeRunner.switchMarketMode('buy'); };
      head.appendChild(swB);
      box.appendChild(head);

      const hint = document.createElement('div');
      hint.className = 'mbs-hint-sm';
      hint.textContent = '點左側貨品行輸量（小鍵盤可按 MAX 填上限）；下方「全賣此貨」兩次點擊確認後由宏跨船賣出該商品全部持貨。';
      box.appendChild(hint);

      const list = document.createElement('div');
      list.className = 'mss-list';
      for (const c of cells) {
        const gid = c.goodsId ?? -1;
        const row = document.createElement('div');
        row.className = 'mss-row';
        const lbl = document.createElement('span');
        lbl.className = 'mss-lbl';
        lbl.textContent = c.text;
        row.appendChild(lbl);
        if (gid >= 0) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'mss-sell-btn';
          b.dataset.gid = String(gid);
          b.textContent = '全賣此貨';
          b.onclick = () => {
            const now = Date.now();
            const armedUntil = Number(b.dataset.armUntil || 0);
            if (now > armedUntil) {
              el.querySelectorAll<HTMLButtonElement>('.mss-sell-btn').forEach((ob) => { delete ob.dataset.armUntil; });
              b.dataset.armUntil = String(now + 3200);
              return;
            }
            delete b.dataset.armUntil;
            if (this.tradeRunner && !this.tradeRunner.isRunningNow()) {
              void this.tradeRunner.sellGoodsPlan([{ goodsId: gid }]);
            }
          };
          row.appendChild(b);
        }
        list.appendChild(row);
      }
      box.appendChild(list);

      const foot = document.createElement('div');
      foot.className = 'mbs-opt-row';
      const intelB = document.createElement('button');
      intelB.type = 'button';
      intelB.className = 'mbs-link-btn';
      intelB.textContent = '行情羅盤 / 帳本';
      intelB.onclick = () => this.setMarketIntelOpen(true, 'ledger');
      foot.appendChild(intelB);
      box.appendChild(foot);
      return box;
    });
    const now = Date.now();
    const running = this.tradeRunner ? this.tradeRunner.isRunningNow() : false;
    const swB = el.querySelector<HTMLButtonElement>('#ms-switch-buy');
    if (swB) swB.disabled = running;
    el.querySelectorAll<HTMLButtonElement>('.mss-sell-btn').forEach((b) => {
      b.disabled = running;
      const armed = Number(b.dataset.armUntil || 0) > now;
      if (b.disabled) { delete b.dataset.armUntil; }
      b.textContent = armed && !b.disabled ? '再點確認全賣' : '全賣此貨';
      b.classList.toggle('armed', armed && !b.disabled);
    });
    return el;
  }

  private buildMarketPriceBoard(snap: ModelSnapshot): HTMLElement {
    const el = this.section('marketPriceBoard', 'marketPriceBoardFixedOuter', () => {
      const box = document.createElement('div');
      box.id = 'market-price-board';
      box.className = 'brass-panel sub-oil-panel mpb-panel';
      box.style.pointerEvents = 'auto';
      const head = document.createElement('div');
      head.className = 'mpb-head';
      const ttl = document.createElement('strong');
      ttl.textContent = '本港物價行情板';
      head.appendChild(ttl);
      const syncB = document.createElement('button');
      syncB.type = 'button';
      syncB.id = 'mpb-sync-btn';
      syncB.className = 'mbs-primary-btn';
      syncB.textContent = '同步全部 10 類';
      syncB.title = '用真實按鍵依次打開物價 10 類並讀取內核印出的買價/賣價，完成後回到市集菜單';
      syncB.onclick = () => {
        if (!this.tradeRunner || this.tradeRunner.isRunningNow()) return;
        void this.tradeRunner.syncMarketPrices();
      };
      const intelB = document.createElement('button');
      intelB.type = 'button';
      intelB.id = 'mpb-open-intel';
      intelB.className = 'mbs-mini-btn';
      intelB.textContent = '行情羅盤';
      intelB.onclick = () => this.setMarketIntelOpen(true, 'port');
      head.append(syncB, intelB);
      box.appendChild(head);

      const chips = document.createElement('div');
      chips.className = 'mpb-chips';
      const mkChip = (label: string, cat: number) => {
        const cb = document.createElement('button');
        cb.type = 'button';
        cb.className = 'mpb-chip';
        cb.dataset.cat = String(cat);
        cb.textContent = label;
        cb.onclick = () => {
          this.marketPriceBoardFilterCat = cat;
          if (cat >= 0) void this.input.selectListItem(cat);
        };
        chips.appendChild(cb);
      };
      mkChip('全部', -1);
      for (let i = 0; i < 10; i++) mkChip(MARKET_CAT_NAMES[i] ?? `類${i}`, i);
      box.appendChild(chips);

      const note = document.createElement('div');
      note.className = 'mpb-note';
      box.appendChild(note);

      const body = document.createElement('div');
      body.className = 'mpb-body';
      box.appendChild(body);
      return box;
    });

    el.querySelectorAll<HTMLButtonElement>('.mpb-chip').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.cat) === this.marketPriceBoardFilterCat);
    });
    const st = this.tradeRunner ? this.tradeRunner.getState() : null;
    const running = !!st && st.phase === 'running';
    const syncB = el.querySelector<HTMLButtonElement>('#mpb-sync-btn');
    if (syncB) {
      syncB.disabled = running;
      syncB.textContent = running && st.kind === 'syncPrices' ? `同步中 ${st.progress}%` : '同步全部 10 類';
    }
    const note = el.querySelector<HTMLElement>('.mpb-note');
    if (note) {
      const nt = running ? st.note : (st && st.phase !== 'idle' && st.kind === 'syncPrices' ? st.note : '右側點類別查看；「同步全部 10 類」一次讀取本港全部商品內核報價，完成自動回市集菜單。');
      if (note.textContent !== nt) note.textContent = nt;
    }
    const ti = snap.tradeIntel;
    const bodyEl = el.querySelector<HTMLElement>('.mpb-body');
    if (bodyEl && ti) {
      const rows = ti.rows
        .filter((r) => (this.marketPriceBoardFilterCat < 0 || r.cat === this.marketPriceBoardFilterCat) && (r.buyPrice !== null || r.sellPrice !== null || r.heldQty > 0 || r.isSpecialty))
        .sort((a, b) => (a.cat - b.cat) || (a.goodsId - b.goodsId));
      const html = rows.length > 0
        ? rows.map((r) => `<div class="mpb-row${r.isSpecialty ? ' spec' : ''}">
            <span class="mpb-g">${r.iconUrl ? `<img src="${r.iconUrl}" alt="" class="mpb-ico">` : ''}${escHtml(r.name)}${r.isSpecialty ? '<em class="mpb-spec">名產</em>' : ''}</span>
            <span class="mpb-cat">${escHtml(r.catName)} ${r.catLevel}</span>
            <span class="mpb-p">買 ${r.buyPrice !== null ? formatMoney(r.buyPrice) : '—'}</span>
            <span class="mpb-s">收 ${r.sellPrice !== null ? formatMoney(r.sellPrice) : '—'}</span>
            <span class="mpb-h">${r.heldQty > 0 ? `持 ${r.heldQty}` : ''}</span>
          </div>`).join('')
        : '<div class="mpb-empty">尚未採集到本港分類價目——點右側任一類別，或按上方「同步全部 10 類」自動讀取全部價格。</div>';
      if (bodyEl.dataset.mpbHtml !== html) { bodyEl.dataset.mpbHtml = html; bodyEl.innerHTML = html; }
    } else if (bodyEl) {
      bodyEl.textContent = '本港行情快照準備中…';
    }
    return el;
  }

  private renderMarketIntelModal(snap: ModelSnapshot): void {
    const allowed = this.marketIntelOpen && this.bootCompleted && !snap.sessionEnd && !snap.newGame && !snap.saveLoad && snap.scene !== 'title' && snap.scene !== 'duel';
    if (!allowed) {
      if (this.marketIntelEl && this.marketIntelEl.style.display !== 'none') this.marketIntelEl.style.display = 'none';
      return;
    }
    if (!this.marketIntelEl) {
      const wrap = document.createElement('div');
      wrap.id = 'market-intel-backdrop';
      wrap.className = 'mi-backdrop';
      wrap.onclick = (e) => { if (e.target === wrap) this.setMarketIntelOpen(false); };
      const panel = document.createElement('div');
      panel.id = 'market-intel-modal';
      panel.className = 'brass-panel mi-panel';
      panel.style.pointerEvents = 'auto';
      panel.onclick = (e) => e.stopPropagation();

      const hdr = document.createElement('div');
      hdr.className = 'mi-head';
      const title = document.createElement('strong');
      title.className = 'mi-title';
      title.textContent = '行情羅盤 · 航貿情報';
      hdr.appendChild(title);
      const tabs = document.createElement('div');
      tabs.className = 'mi-tabs';
      for (const [t, lbl] of [['port', '本港行情'], ['ledger', '帳本與跨港行情'], ['tips', '賺錢指南']] as Array<[string, string]>) {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.className = 'mi-tab';
        tb.dataset.mitab = t;
        tb.textContent = lbl;
        tb.onclick = () => {
          this.marketIntelTab = t as 'port' | 'ledger' | 'tips';
        };
        tabs.appendChild(tb);
      }
      hdr.appendChild(tabs);
      const closeB = document.createElement('button');
      closeB.type = 'button';
      closeB.id = 'mi-close-btn';
      closeB.className = 'mi-close';
      closeB.textContent = '關閉 ESC';
      closeB.onclick = () => this.setMarketIntelOpen(false);
      hdr.appendChild(closeB);
      panel.appendChild(hdr);

      const body = document.createElement('div');
      body.className = 'mi-body';
      panel.appendChild(body);
      wrap.appendChild(panel);
      (this.root.parentElement || document.body).appendChild(wrap);
      this.marketIntelEl = wrap;
    }
    this.marketIntelEl.style.display = '';
    this.marketIntelEl.querySelectorAll<HTMLElement>('.mi-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.mitab === this.marketIntelTab);
    });

    const body = this.marketIntelEl.querySelector<HTMLElement>('.mi-body')!;
    const ti = snap.tradeIntel;
    const st = this.tradeRunner ? this.tradeRunner.getState() : null;
    const sortMode = (this as unknown as { miSort?: string }).miSort || 'default';
    const sigParts: Array<string | number> = [this.marketIntelTab, snap.hud.portIndex, sortMode, this.miSelectedCat,
      ti ? (ti.syncStamp || '') : '', st ? `${st.phase}|${st.progress}|${st.note}` : ''];
    if (ti) sigParts.push(ti.rows.map((r) => `${r.buyPrice}:${r.sellPrice}:${r.heldQty}:${r.avgCost ? Math.round(r.avgCost) : 0}`).join(','));
    sigParts.push(snap.hud.money, `${snap.hud.year}/${snap.hud.month}/${snap.hud.day} ${snap.hud.timeText}`);
    const crossSig = this.marketIntelTab === 'ledger' ? String(this.crossPortVersionFn ? this.crossPortVersionFn() : 0) : '';
    const sig = JSON.stringify(sigParts) + crossSig;
    if (body.dataset.miSig === sig) return;
    body.dataset.miSig = sig;

    if (this.marketIntelTab === 'port') {
      if (!ti) {
        body.innerHTML = `<div class="mi-empty">目前不在普通港口內（海上航行可切到「帳本與跨港行情」查看歷史記錄與已發現港分類行情）。靠港後即可查看本港全部買價與收購價。</div>`;
        return;
      }
      let rows = ti.rows.slice();
      if (sortMode === 'catLow') rows.sort((a, b) => a.catLevel - b.catLevel || (a.buyPrice ?? 999999) - (b.buyPrice ?? 999999));
      else if (sortMode === 'spec') rows.sort((a, b) => (a.isSpecialty === b.isSpecialty ? a.goodsId - b.goodsId : a.isSpecialty ? -1 : 1));
      else if (sortMode === 'held') rows.sort((a, b) => b.heldQty - a.heldQty || a.goodsId - b.goodsId);

      const syncHtml = `<div class="mi-toolbar">
          <button type="button" class="mbs-primary-btn" id="mi-sync-btn" ${st && st.phase === 'running' ? 'disabled' : ''}>${st && st.phase === 'running' && st.kind === 'syncPrices' ? `同步中 ${st.progress}%` : '同步本港全部行情'}</button>
          <button type="button" class="mbs-mini-btn" id="mi-sort-cat">類別行情低→高</button>
          <button type="button" class="mbs-mini-btn" id="mi-sort-spec">名產優先</button>
          <button type="button" class="mbs-mini-btn" id="mi-sort-held">持貨優先</button>
          <span class="mi-sync-note">${escHtml(st && st.phase !== 'idle' && st.kind === 'syncPrices' ? st.note : (ti.syncStamp ? `上次同步：${ti.syncStamp}` : '買價/收價皆抄自內核屏顯或物價同步，非公式推算。'))}</span>
        </div>`;
      const catStrip = `<div class="mi-cat-strip">${ti.catNames.map((cn, i) => {
        const lv = ti.catLevels[i] ?? 100;
        const cls = lv <= 95 ? 'low' : lv >= 106 ? 'high' : '';
        return `<span class="mi-cat-chip ${cls}" title="內核 port_record 第 ${i} 類行情原值 +50">${escHtml(cn)} ${lv}</span>`;
      }).join('')}</div>`;
      const specBanner = ti.specialtyGoodsId !== null
        ? `<div class="mi-spec-banner">本港名產：<strong>${escHtml(ti.specialtyName || '')}</strong>。原版機制：在原產地賣本地名產收購分母為 200（半價回收土產），運往不以它為名產的外港則按正常外貨行情收購。</div>`
        : '<div class="mi-spec-banner">本港無特殊名產標記（port_record +0x1A = 0xFF）。</div>';

      const trRows = rows.map((r) => {
        const clsLv = r.catLevel <= 95 ? 'low' : r.catLevel >= 106 ? 'high' : '';
        const spread = (r.buyPrice !== null && r.bestObsSellPrice !== null) ? r.bestObsSellPrice - r.buyPrice : null;
        return `<tr class="${r.isSpecialty ? 'spec-row' : ''}">
          <td><span class="mi-gcell">${r.iconUrl ? `<img src="${r.iconUrl}" alt="">` : ''}${escHtml(r.name)}${r.isSpecialty ? '<em class="mpb-spec">名產</em>' : ''}</span></td>
          <td><span class="mi-lv ${clsLv}">${escHtml(r.catName)} ${r.catLevel}</span></td>
          <td class="num">${r.buyPrice !== null ? formatMoney(r.buyPrice) : '—'}</td>
          <td class="num">${r.sellPrice !== null ? formatMoney(r.sellPrice) : '—'}</td>
          <td class="num">${r.heldQty}</td>
          <td class="num">${r.avgCost !== null ? r.avgCost.toFixed(1) : '—'}</td>
          <td class="num">${r.bestObsSellPrice !== null ? `${escHtml(r.bestObsSellPortName || '')} ${formatMoney(r.bestObsSellPrice)}` : '—'}${spread !== null && spread !== 0 ? `<small class="${spread > 0 ? 'pos' : 'neg'}"> (${spread > 0 ? '+' : ''}${formatMoney(spread)})</small>` : ''}</td>
        </tr>`;
      }).join('');
      body.innerHTML = `${syncHtml}${catStrip}${specBanner}
        <div class="mi-table-wrap"><table class="mi-table">
          <thead><tr><th>商品</th><th>類別行情</th><th>本港買價</th><th>本港收價</th><th>持貨</th><th>均買成本</th><th>其他港已見最高收價（親歷）</th></tr></thead>
          <tbody>${trRows}</tbody>
        </table></div>`;
      body.querySelector('#mi-sync-btn')?.addEventListener('click', () => {
        if (this.tradeRunner && !this.tradeRunner.isRunningNow()) {
          this.setMarketIntelOpen(false);
          setTimeout(() => { void this.tradeRunner?.syncMarketPrices(); }, 80);
        }
      });
      const setSort = (m: string) => { (this as unknown as { miSort?: string }).miSort = m; body.dataset.miSig = ''; this.renderMarketIntelModal(this.lastSnap!); };
      body.querySelector('#mi-sort-cat')?.addEventListener('click', () => setSort('catLow'));
      body.querySelector('#mi-sort-spec')?.addEventListener('click', () => setSort('spec'));
      body.querySelector('#mi-sort-held')?.addEventListener('click', () => setSort('held'));
      return;
    }

    if (this.marketIntelTab === 'ledger') {
      const crossHtml = this.crossPortProvider ? this.crossPortProvider(this.miSelectedCat) : '';
      let goodsSummaryHtml = '';
      if (ti) {
        const withAny = ti.rows.filter((r) => r.buyPrice !== null || r.sellPrice !== null || r.bestObsSellPrice !== null || r.avgCost !== null);
        goodsSummaryHtml = `<h4 class="mi-sub-h">本港與已見報價對照（只算真實見過的價，非保證即時成交）</h4>
          <div class="mi-table-wrap small"><table class="mi-table">
          <thead><tr><th>商品</th><th>本港買 / 收</th><th>其他港已見最高收價（日期）</th><th>我的均買成本</th><th>本港收價 - 均買成本</th></tr></thead>
          <tbody>${withAny.map((r) => {
            const net = (r.sellPrice !== null && r.avgCost !== null) ? r.sellPrice - r.avgCost : null;
            return `<tr><td>${escHtml(r.name)}</td><td class="num">${r.buyPrice ?? '—'} / ${r.sellPrice ?? '—'}</td>
              <td class="num">${r.bestObsSellPrice !== null ? `${escHtml(r.bestObsSellPortName || '')} @ ${r.bestObsSellPrice}（${escHtml(r.bestObsSellDate || '')}）` : '尚無其他港記錄'}</td>
              <td class="num">${r.avgCost !== null ? r.avgCost.toFixed(1) : '—'}</td>
              <td class="num">${net !== null ? `<span class="${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : ''}${net.toFixed(1)}</span>` : '—'}</td></tr>`;
          }).join('')}</tbody></table></div>`;
      }
      const catChips = `<h4 class="mi-sub-h">各已發現港分類行情比較（內核 port_record 即時直讀原值 +50）</h4>
        <div class="mi-cat-strip selectable">${MARKET_CAT_NAMES.map((cn, i) => `<button type="button" class="mi-cat-chip-btn${i === this.miSelectedCat ? ' active' : ''}" data-micat="${i}">${escHtml(cn)}</button>`).join('')}</div>
        <div class="mi-cross-box" data-cat="${this.miSelectedCat}">${crossHtml}</div>`;
      body.innerHTML = `${goodsSummaryHtml}${catChips}`;
      body.querySelectorAll<HTMLButtonElement>('[data-micat]').forEach((b) => {
        b.addEventListener('click', () => {
          this.miSelectedCat = Number(b.dataset.micat) || 0;
          body.dataset.miSig = '';
          this.renderMarketIntelModal(this.lastSnap!);
        });
      });
      body.querySelectorAll<HTMLButtonElement>('[data-sail-port]').forEach((b) => {
        b.addEventListener('click', () => {
          const pid = Number(b.dataset.sailPort);
          if (!Number.isFinite(pid)) return;
          window.dispatchEvent(new CustomEvent('remaster:sail-to-port', { detail: { portId: pid } }));
          this.setMarketIntelOpen(false);
        });
      });
      return;
    }

    body.innerHTML = `
      <div class="mi-tips">
        <h3>怎樣看這些資料賺錢（全部來自原版內核真實數據）</h3>
        <ul>
          <li><strong>「本港買價 / 本港收價」</strong>：來自內核在買進/賣出畫面或「物價」分類表親自印出的數字（已含稅與本港行情），重製層不用任何公式推算。</li>
          <li><strong>「類別行情」</strong>：內核每港 10 類商品的行情係數（香料/煙酒/食品/纖維/紡織品/寶石/貴金屬/礦石/奢侈品/其他），是買賣價格共同乘的基數。一般來說係數低的港買進成本低、係數高的港收購價更高；「帳本與跨港行情」頁可看所有已發現港的即時分類行情係數並從海上直接起航。</li>
          <li><strong>名產機制（原版機器碼）</strong>：在原產地賣「本港名產」時內核收購分母是 200（半價回收自家土產），運到「不以它為名產」的外港賣則分母是 100。所以最賺錢的路線是<strong>在行情低的港買貨，確認不是對方名產後運去行情高、有需求的港賣</strong>。</li>
          <li><strong>議價</strong>：報價框「議價砍價（否）」進入原版砍價。老闆還價的數字會常駐顯示在油畫小鍵盤上，還可一鍵填「老闆還價 / 95折 / 原價」。隊伍裡的「會計」「交涉」技能影響議價分支（Tab 抽屜已修正會計標籤）。</li>
          <li><strong>會計建議（內核原生）</strong>：按 F1 → 「積載一覽表」選一種船上有載的商品，內核會按「會計」技能給出「據了解 X 在 Y 港能賣好價錢」建議。</li>
          <li><strong>航貿帳本</strong>：只記錄你親自買賣成交或同步時看到的價格，標明港口與遊戲日期；物價會隨原版市場浮動，歷史價僅供參考。</li>
        </ul>
      </div>`;
  }

  private saveRunner: SaveRunner | null = null;
  private saveBackups: SaveBackups | null = null;
  private dialogueHistory: DialogueHistory | null = null;
  knownPortNamesFn: (() => string[]) | null = null;

  private backlogOpen = false;
  private backlogTab: 'backlog' | 'journal' = 'backlog';
  private backlogSearch = '';
  private backlogStarOnly = false;
  private backlogEl: HTMLElement | null = null;

  private saveBackupsOpen = false;
  private saveBackupsEl: HTMLElement | null = null;
  private sbVersion = 0;
  private sbLastRenderedVersion = -1;
  private sbPickForId: string | null = null;

  setBatch2Controllers(opts: { saveRunner: SaveRunner | null; saveBackups: SaveBackups | null; dialogueHistory: DialogueHistory | null }): void {
    this.saveRunner = opts.saveRunner;
    this.saveBackups = opts.saveBackups;
    this.dialogueHistory = opts.dialogueHistory;
    if (this.saveBackups) {
      this.saveBackups.onChange(() => { this.sbVersion++; });
    }
  }

  isBacklogOpen(): boolean {
    return this.backlogOpen && !!this.backlogEl && this.backlogEl.style.display !== 'none';
  }

  setBacklogOpen(open: boolean): void {
    this.backlogOpen = !!open;
    if (open) {
      this.marketIntelOpen = false;
      if (this.marketIntelEl) this.marketIntelEl.style.display = 'none';
      this.setSaveBackupsOpen(false);
      try { this.dialogueHistory?.flushJournalNow(); } catch { /* ignore */ }
    }
    if (!open && this.backlogEl) this.backlogEl.style.display = 'none';
  }

  isSaveBackupsOpen(): boolean {
    return this.saveBackupsOpen && !!this.saveBackupsEl && this.saveBackupsEl.style.display !== 'none';
  }

  setSaveBackupsOpen(open: boolean): void {
    this.saveBackupsOpen = !!open;
    if (open) {
      this.marketIntelOpen = false;
      if (this.marketIntelEl) this.marketIntelEl.style.display = 'none';
      this.backlogOpen = false;
      if (this.backlogEl) this.backlogEl.style.display = 'none';
      this.sbVersion++;
      if (this.saveBackups) void this.saveBackups.refreshList();
    }
    if (!open && this.saveBackupsEl) this.saveBackupsEl.style.display = 'none';
  }

  /** Combined custom modal state for InputGate keyboard guard & test helpers. */
  isAnyQoLModalOpen(): boolean {
    return this.isMarketIntelOpen() || this.isBacklogOpen() || this.isSaveBackupsOpen();
  }

  closeAnyQoLModal(): void {
    this.setMarketIntelOpen(false);
    this.setBacklogOpen(false);
    this.setSaveBackupsOpen(false);
  }

  private buildQuickSaveBar(snap: ModelSnapshot): HTMLElement {
    const el = this.section('quickSaveBar', 'quickSaveBarFixedOuterV1', () => {
      const bar = document.createElement('div');
      bar.id = 'quick-save-bar';
      bar.className = 'brass-panel qsb-bar';
      bar.style.pointerEvents = 'auto';
      const sel = document.createElement('select');
      sel.id = 'quick-slot-select';
      sel.className = 'qsb-select';
      for (let i = 0; i < 10; i++) {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `槽 #${i + 1}`;
        sel.appendChild(opt);
      }
      sel.onchange = () => {
        const v = Number(sel.value);
        if (Number.isFinite(v)) this.saveRunner?.setQuickSlot(v);
      };
      const sv = document.createElement('button');
      sv.type = 'button';
      sv.id = 'btn-quick-save';
      sv.className = 'qsb-btn primary';
      sv.textContent = '快速存檔';
      sv.onclick = () => {
        if (!this.saveRunner || this.saveRunner.isRunningNow()) return;
        void this.saveRunner.quickSaveToSlot(this.saveRunner.getQuickSlot());
      };
      const ld = document.createElement('button');
      ld.type = 'button';
      ld.id = 'btn-quick-load';
      ld.className = 'qsb-btn';
      ld.textContent = '快速讀檔';
      ld.onclick = () => {
        if (!this.saveRunner || this.saveRunner.isRunningNow()) return;
        void this.saveRunner.quickLoadFromSlot(this.saveRunner.getQuickSlot());
      };
      const bk = document.createElement('button');
      bk.type = 'button';
      bk.id = 'btn-open-save-backups';
      bk.className = 'qsb-btn';
      bk.textContent = '保險箱';
      bk.title = '存檔覆蓋前自動備份與時光回溯（恢復文件後由原版內核讀檔）';
      bk.onclick = () => this.setSaveBackupsOpen(true);
      const st = document.createElement('span');
      st.className = 'qsb-status';
      bar.append(sel, sv, ld, bk, st);
      return bar;
    });
    const sr = this.saveRunner;
    const st = sr ? sr.getState() : null;
    const running = !!st && st.phase === 'running';
    const sel = el.querySelector<HTMLSelectElement>('#quick-slot-select');
    if (sel && sr) {
      const want = String(sr.getQuickSlot());
      if (sel.value !== want) sel.value = want;
      sel.disabled = running;
    }
    const svB = el.querySelector<HTMLButtonElement>('#btn-quick-save');
    const ldB = el.querySelector<HTMLButtonElement>('#btn-quick-load');
    if (svB) {
      svB.disabled = running;
      svB.textContent = running && st.kind === 'quickSave' ? '存檔中…' : '快速存檔';
    }
    if (ldB) {
      ldB.disabled = running;
      ldB.textContent = running && st.kind === 'quickLoad' ? '讀檔中…' : '快速讀檔';
    }
    const stEl = el.querySelector<HTMLElement>('.qsb-status');
    if (stEl) {
      const txt = st && st.phase !== 'idle' ? st.note : '自動存進指定槽位並回城（原版機制）';
      if (stEl.textContent !== txt) stEl.textContent = txt;
      stEl.classList.toggle('qsb-err', !!st && st.phase === 'error');
      stEl.title = txt;
    }
    return el;
  }

  private renderBacklogModal(snap: ModelSnapshot): void {
    if (!this.backlogOpen || !this.bootCompleted || snap.sessionEnd) {
      if (this.backlogEl && this.backlogEl.style.display !== 'none') this.backlogEl.style.display = 'none';
      return;
    }
    if (!this.backlogEl) {
      const wrap = document.createElement('div');
      wrap.id = 'backlog-backdrop';
      wrap.className = 'bl-backdrop';
      wrap.onclick = (e) => { if (e.target === wrap) this.setBacklogOpen(false); };
      const panel = document.createElement('div');
      panel.id = 'backlog-modal';
      panel.className = 'brass-panel bl-panel';
      panel.style.pointerEvents = 'auto';
      panel.onclick = (e) => e.stopPropagation();

      const head = document.createElement('div');
      head.className = 'bl-head';
      const ttl = document.createElement('strong');
      ttl.textContent = '📜 對話記錄與航海見聞錄';
      head.appendChild(ttl);
      const tabs = document.createElement('div');
      tabs.className = 'bl-tabs';
      const t1 = document.createElement('button');
      t1.type = 'button';
      t1.className = 'bl-tab';
      t1.dataset.bltab = 'backlog';
      t1.textContent = '本次對話記錄';
      t1.onclick = () => { this.backlogTab = 'backlog'; this.sbLastRenderedVersion = -1; };
      const t2 = document.createElement('button');
      t2.type = 'button';
      t2.className = 'bl-tab';
      t2.dataset.bltab = 'journal';
      t2.textContent = '見聞錄（長期保存）';
      t2.onclick = () => { this.backlogTab = 'journal'; this.sbLastRenderedVersion = -1; };
      tabs.append(t1, t2);
      head.appendChild(tabs);
      const closeB = document.createElement('button');
      closeB.type = 'button';
      closeB.id = 'backlog-close-btn';
      closeB.className = 'mi-close';
      closeB.textContent = '關閉 ESC';
      closeB.onclick = () => this.setBacklogOpen(false);
      head.appendChild(closeB);
      panel.appendChild(head);

      const toolbar = document.createElement('div');
      toolbar.className = 'bl-toolbar';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.id = 'backlog-search';
      inp.placeholder = '搜尋港名、人名或關鍵字…';
      inp.value = this.backlogSearch;
      inp.oninput = () => { this.backlogSearch = inp.value; };
      const starOnlyLbl = document.createElement('label');
      starOnlyLbl.className = 'bl-star-only';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = 'journal-star-only';
      cb.onchange = () => { this.backlogStarOnly = cb.checked; };
      starOnlyLbl.append(cb, document.createTextNode(' 只看星標'));
      const clearB = document.createElement('button');
      clearB.type = 'button';
      clearB.id = 'backlog-clear-btn';
      clearB.className = 'mbs-mini-btn';
      clearB.textContent = '清空本次記錄';
      clearB.onclick = () => { this.dialogueHistory?.clearBacklog(); };
      toolbar.append(inp, starOnlyLbl, clearB);
      panel.appendChild(toolbar);

      const hint = document.createElement('div');
      hint.className = 'bl-hint';
      hint.textContent = '高亮標記（金底）為原版已知港名；「⭐ 收藏」把任何一句存入長期見聞錄（保存在瀏覽器本地，不改遊戲存檔）。';
      panel.appendChild(hint);

      const list = document.createElement('div');
      list.id = 'backlog-list';
      list.className = 'bl-list';
      panel.appendChild(list);
      wrap.appendChild(panel);
      (this.root.parentElement || document.body).appendChild(wrap);
      this.backlogEl = wrap;
    }
    this.backlogEl.style.display = '';
    this.backlogEl.querySelectorAll<HTMLElement>('.bl-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.bltab === this.backlogTab);
    });
    const inp = this.backlogEl.querySelector<HTMLInputElement>('#backlog-search');
    if (inp && document.activeElement !== inp && inp.value !== this.backlogSearch) inp.value = this.backlogSearch;
    const cb = this.backlogEl.querySelector<HTMLInputElement>('#journal-star-only');
    if (cb) cb.checked = this.backlogStarOnly;
    const clearB = this.backlogEl.querySelector<HTMLElement>('#backlog-clear-btn');
    if (clearB) clearB.style.display = this.backlogTab === 'backlog' ? '' : 'none';
    const starOnlyLbl = this.backlogEl.querySelector<HTMLElement>('.bl-star-only');
    if (starOnlyLbl) starOnlyLbl.style.display = this.backlogTab === 'journal' ? '' : 'none';

    const dh = this.dialogueHistory;
    const q = this.backlogSearch.trim();
    const names = this.knownPortNamesFn ? this.knownPortNamesFn() : [];
    const list = this.backlogEl.querySelector<HTMLElement>('#backlog-list')!;
    if (!dh) {
      list.textContent = '記錄模組尚未就緒';
      return;
    }
    const entriesRaw = this.backlogTab === 'backlog'
      ? dh.getBacklog().slice().reverse().filter((e) => !q || e.text.includes(q)).slice(0, 150)
      : dh.getJournal().slice().reverse().filter((e) => (!q || e.text.includes(q)) && (!this.backlogStarOnly || e.starred)).slice(0, 150);
    const keyFull = JSON.stringify(entriesRaw.map((e: { id: number | string }) => e.id)) + '|' + this.backlogTab + '|' + q + '|' + this.backlogStarOnly;
    if (list.dataset.blKey === keyFull) return;
    list.dataset.blKey = keyFull;
    if (entriesRaw.length === 0) {
      list.innerHTML = `<div class="bl-empty">${this.backlogTab === 'backlog' ? (q ? '沒有符合搜尋條件的對話記錄。' : '本次尚未記錄到對話頁面（讀過的劇情或對話框會自動記在這裡，最多保留最近 300 頁）。') : (q ? '見聞錄中沒有符合的句子。' : '見聞錄會自動收錄你讀過的主線劇情原話，也可在「本次對話記錄」按 ⭐ 收藏重要線索。')}</div>`;
      return;
    }
    list.innerHTML = entriesRaw.map((e: { id: number | string; text: string; dateText: string; place: string }) => {
      const bId = (e as unknown as { id: number | string }).id;
      const starred = (e as unknown as { starred?: boolean }).starred;
      const btnHtml = this.backlogTab === 'backlog'
        ? `<button type="button" class="bl-star-btn" data-star-bl="${bId}">⭐ 收藏</button>`
        : `<button type="button" class="bl-star-btn${starred ? ' on' : ''}" data-star-j="${bId}">${starred ? '★ 已星標' : '☆ 星標'}</button>`;
      return `<div class="bl-entry">
        <div class="bl-meta"><span>${escHtml(e.dateText || '')} · ${escHtml(e.place || '')}</span>${btnHtml}</div>
        <div class="bl-text">${formatJournalTextHtml(e.text, names)}</div>
      </div>`;
    }).join('');
    list.querySelectorAll<HTMLButtonElement>('[data-star-bl]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = Number(b.dataset.starBl);
        const curSnap = this.lastSnap;
        const dt = curSnap ? `${curSnap.hud.year}/${curSnap.hud.month}/${curSnap.hud.day}` : '';
        dh.starBacklogEntry(id, dt, curSnap?.hud.portName || '');
        b.textContent = '已收入見聞錄 ✓';
        (b as HTMLButtonElement).disabled = true;
      });
    });
    list.querySelectorAll<HTMLButtonElement>('[data-star-j]').forEach((b) => {
      b.addEventListener('click', () => {
        dh.toggleJournalStar(String(b.dataset.starJ));
        list.dataset.blKey = '';
      });
    });
  }

  private renderSaveBackupsModal(snap: ModelSnapshot): void {
    if (!this.saveBackupsOpen || !this.bootCompleted || snap.sessionEnd) {
      if (this.saveBackupsEl && this.saveBackupsEl.style.display !== 'none') this.saveBackupsEl.style.display = 'none';
      return;
    }
    if (!this.saveBackupsEl) {
      const wrap = document.createElement('div');
      wrap.id = 'save-backup-backdrop';
      wrap.className = 'bl-backdrop';
      wrap.style.zIndex = '86';
      wrap.onclick = (e) => { if (e.target === wrap) this.setSaveBackupsOpen(false); };
      const panel = document.createElement('div');
      panel.id = 'save-backup-modal';
      panel.className = 'brass-panel bl-panel sb-panel';
      panel.style.pointerEvents = 'auto';
      panel.onclick = (e) => e.stopPropagation();

      const head = document.createElement('div');
      head.className = 'bl-head';
      const ttl = document.createElement('strong');
      ttl.textContent = '🛡 存檔時光保險箱（文件層自動備份）';
      head.appendChild(ttl);
      const closeB = document.createElement('button');
      closeB.type = 'button';
      closeB.id = 'sb-close-btn';
      closeB.className = 'mi-close';
      closeB.textContent = '關閉 ESC';
      closeB.onclick = () => this.setSaveBackupsOpen(false);
      head.appendChild(closeB);
      panel.appendChild(head);

      const toolbar = document.createElement('div');
      toolbar.className = 'sb-toolbar';
      const nowB = document.createElement('button');
      nowB.type = 'button';
      nowB.id = 'sb-backup-now';
      nowB.className = 'mbs-primary-btn';
      nowB.textContent = '立即備份當前存檔文件';
      nowB.onclick = () => { void this.saveBackups?.capture('manual'); };
      const autoB = document.createElement('button');
      autoB.type = 'button';
      autoB.id = 'sb-autobackup-toggle';
      autoB.className = 'mbs-mini-btn';
      autoB.onclick = () => {
        if (this.saveBackups) this.saveBackups.setAutoOverwrite(!this.saveBackups.isAutoOverwriteEnabled());
      };
      const refB = document.createElement('button');
      refB.type = 'button';
      refB.id = 'sb-refresh-btn';
      refB.className = 'mbs-mini-btn';
      refB.textContent = '重新整理';
      refB.onclick = () => { if (this.saveBackups) void this.saveBackups.refreshList(); };
      const st = document.createElement('span');
      st.className = 'sb-status-note';
      toolbar.append(nowB, autoB, refB, st);
      panel.appendChild(toolbar);

      const explain = document.createElement('div');
      explain.className = 'bl-hint';
      explain.textContent = '原理：每次原版 save_game 寫檔前（或手動點擊），把原版自己寫出的 KOUKAI2.DAT 完整複製到瀏覽器 IndexedDB。恢復只會把這份原檔原樣寫回模擬器 C 盤並逐字節核對，之後由原版內核自己的讀檔功能讀入——零記憶體寫入、零規則修改。';
      panel.appendChild(explain);

      const list = document.createElement('div');
      list.id = 'sb-list';
      list.className = 'bl-list sb-list';
      panel.appendChild(list);
      wrap.appendChild(panel);
      (this.root.parentElement || document.body).appendChild(wrap);
      this.saveBackupsEl = wrap;
    }
    this.saveBackupsEl.style.display = '';
    const sb = this.saveBackups;
    const autoB = this.saveBackupsEl.querySelector<HTMLButtonElement>('#sb-autobackup-toggle');
    if (autoB) autoB.textContent = `save_game 覆蓋前自動備份：${sb && sb.isAutoOverwriteEnabled() ? '開' : '關'}`;
    const stNote = this.saveBackupsEl.querySelector<HTMLElement>('.sb-status-note');
    if (stNote) stNote.textContent = sb ? sb.note : '';
    const nowBtn = this.saveBackupsEl.querySelector<HTMLButtonElement>('#sb-backup-now');
    if (nowBtn) nowBtn.disabled = !!(sb && sb.isBusy());

    const items = sb ? sb.listItems() : [];
    const list = this.saveBackupsEl.querySelector<HTMLElement>('#sb-list')!;
    const key = `${this.sbVersion}|${this.sbPickForId || ''}|${items.map((i) => i.id + ':' + i.previews.map((p) => (p.empty ? '0' : p.dateText)).join('.')).join(',')}`;
    if (list.dataset.sbKey === key && this.sbLastRenderedVersion === this.sbVersion) return;
    list.dataset.sbKey = key;
    this.sbLastRenderedVersion = this.sbVersion;

    if (!items.length) {
      list.innerHTML = '<div class="bl-empty">保險箱裡還沒有備份。點上方「立即備份當前存檔文件」即可手動建立第一份；平時每次用原版存檔覆蓋前也會自動留存舊檔。</div>';
      return;
    }
    list.innerHTML = items.map((it) => {
      const dt = new Date(it.createdAt);
      const hhmmss = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:${String(dt.getSeconds()).padStart(2, '0')}`;
      const why = it.reason === 'manual' ? '手動備份' : (it.reason === 'overwrite-before' ? '覆蓋前自動留存' : '快速存檔前備份');
      const slotsHtml = it.previews.filter((p) => !p.empty).map((p) => `<button type="button" class="sb-slot-btn" data-bk-slot="${p.index}" data-bk-id="${it.id}">讀槽 #${p.index + 1}（${escHtml(p.dateText)} · 港${p.portIndex === 0xff ? '海上' : p.portIndex}）</button>`).join('');
      const pickerHtml = this.sbPickForId === it.id
        ? `<div class="sb-slot-pick">${slotsHtml || '<span>此備份中所有槽位皆為空，請先重玩存檔或使用其它備份。</span>'}</div>`
        : '';
      return `<div class="sb-item">
        <div class="sb-item-head">
          <span class="sb-time">${hhmmss} · ${why} · ${escHtml(it.label)}</span>
          <span class="sb-ops">
            <button type="button" class="mbs-primary-btn sb-restore-btn" data-bk-restore="${it.id}">恢復並讀檔…</button>
            <button type="button" class="mbs-mini-btn sb-del-btn" data-bk-del="${it.id}">刪除</button>
          </span>
        </div>
        ${pickerHtml}
      </div>`;
    }).join('');

    list.querySelectorAll<HTMLButtonElement>('[data-bk-restore]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.dataset.bkRestore || '';
        this.sbPickForId = this.sbPickForId === id ? null : id;
        list.dataset.sbKey = '';
        this.renderSaveBackupsModal(this.lastSnap!);
      });
    });
    list.querySelectorAll<HTMLButtonElement>('[data-bk-del]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.dataset.bkDel || '';
        if (this.saveBackups) void this.saveBackups.remove(id);
      });
    });
    list.querySelectorAll<HTMLButtonElement>('[data-bk-slot]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.dataset.bkId || '';
        const slot = Number(b.dataset.bkSlot);
        if (!this.saveBackups || !this.saveRunner || this.saveRunner.isRunningNow()) return;
        this.setSaveBackupsOpen(false);
        void (async () => {
          const ok = await this.saveBackups!.restoreFileToEmulator(id);
          if (ok) await this.saveRunner!.quickLoadFromSlot(slot);
        })();
      });
    });
  }

  crossPortVersionFn: (() => number) | null = null;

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
      box.onclick = () => void this.input.advanceDialogue(true);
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
      rightMeta.textContent = snap.dialogue.waiting ? '點擊翻頁（記錄可查）' : 'Enter 翻頁';
      const blBtn = document.createElement('button');
      blBtn.type = 'button';
      blBtn.className = 'dlg-backlog-btn';
      blBtn.title = '打開對話記錄，重看剛才的原文（不翻頁）';
      blBtn.textContent = '📜 記錄';
      blBtn.onclick = (e) => { e.stopPropagation(); this.setBacklogOpen(true); };
      const rightWrap = document.createElement('span');
      rightWrap.style.display = 'inline-flex';
      rightWrap.style.alignItems = 'center';
      rightWrap.style.gap = '8px';
      rightWrap.append(blBtn, rightMeta);
      footer.append(leftMeta, rightWrap);
      box.appendChild(footer);
      wrap.appendChild(box);
      if (snap.portraits.right) wrap.appendChild(this.buildPortraitSlot(snap.portraits.right, snap.activeSpeakerSlot === 'right', dText));
      return wrap;
    });
  }

  private buildInlineCgCard(cgKey: string): HTMLElement | null {
    const url = sceneColorUrl(cgKey);
    if (!url || !(cgKey in OIL_CATALOG)) return null;
    return this.section('inlineCgCard', cgKey, () => {
      const el = document.createElement('div');
      el.id = 'inline-cg-card';
      el.dataset.secId = 'inlineCgCard';
      el.className = 'brass-panel';
      el.style.pointerEvents = 'auto';
      el.title = '點擊繼續（Enter）';
      el.onclick = (e) => { e.stopPropagation(); void this.input.advanceDialogue(true); };
      const img = document.createElement('img');
      img.className = 'inline-cg-img';
      img.alt = '';
      img.src = url;
      el.appendChild(img);
      return el;
    });
  }

  private pushDialogueWithCg(nodes: HTMLElement[], snap: ModelSnapshot): void {
    if (snap.discoveryIndex !== null && snap.discoveryIndex !== undefined) {
      const dc = this.buildDiscoveryCard(snap.discoveryIndex);
      if (dc) nodes.push(dc);
    } else if (snap.inlineCgKey) {
      const card = this.buildInlineCgCard(snap.inlineCgKey);
      if (card) nodes.push(card);
    }
    nodes.push(this.buildDialoguePanel(snap));
  }

  /** D1 discovery square oil card (keyed ONLY by discovery index so text typing never rebuilds DOM). */
  private buildDiscoveryCard(discIndex: number): HTMLElement | null {
    const info = discoveryInfo(discIndex);
    if (!info) return null;
    return this.section('discoveryCard', `disc|${discIndex}`, () => {
      const el = document.createElement('div');
      el.id = 'discovery-card';
      el.dataset.secId = 'discoveryCard';
      el.dataset.discoveryIndex = String(discIndex);
      el.className = 'brass-panel';
      el.style.pointerEvents = 'auto';
      el.title = info.desc || '點擊繼續（Enter）';
      el.onclick = (e) => { e.stopPropagation(); void this.input.advanceDialogue(true); };
      const img = document.createElement('img');
      img.className = 'discovery-card-img';
      img.alt = info.name;
      img.src = info.imageUrl;
      const cap = document.createElement('div');
      cap.className = 'discovery-card-cap';
      cap.textContent = info.name;
      el.append(img, cap);
      return el;
    });
  }

  /**
   * E1 ending / quit full-screen oil theater. Section key is ONLY sessionEnd.kind so slide index,
   * auto-play toggle and captions update in place (DOM node identity preserved -> clicks never lost).
   */
  private buildEndingTheater(snap: ModelSnapshot): HTMLElement {
    const kind = snap.sessionEnd!.kind;
    this.endingAutoPlay = kind !== 'quit';
    this.endingAutoNextAt = Date.now() + 7000;
    return this.section('endingTheater', `ending|${kind}`, () => {
      const wrap = document.createElement('div');
      wrap.id = 'ending-theater';
      wrap.dataset.secId = 'endingTheater';
      wrap.dataset.kind = kind;
      wrap.style.pointerEvents = 'auto';

      const badge = document.createElement('div');
      badge.className = 'ending-top-badge brass-panel';
      badge.innerHTML = `
        <div class="ending-badge-title">大航海時代 II · 終章油畫劇場</div>
        <div class="ending-badge-credit">Original ©1993 KOEI CO.,LTD. · Renaissance Edition</div>
      `;

      const bar = document.createElement('div');
      bar.className = 'ending-bar brass-panel';
      const info = document.createElement('div');
      info.className = 'ending-info';
      const headline = document.createElement('div');
      headline.className = 'ending-headline';
      headline.id = 'ending-headline';
      const sub = document.createElement('div');
      sub.className = 'ending-sub';
      sub.id = 'ending-sub';
      const count = document.createElement('div');
      count.className = 'ending-slide-count';
      count.id = 'ending-slide-count';
      info.append(headline, sub, count);

      const controls = document.createElement('div');
      controls.className = 'ending-controls';
      const mkBtn = (id: string, label: string, cls: string, fn: () => void) => {
        const b = document.createElement('button');
        b.id = id;
        b.type = 'button';
        b.className = 'ctrl-btn ending-btn ' + cls;
        b.textContent = label;
        b.onclick = (ev) => { ev.stopPropagation(); fn(); };
        return b;
      };
      const prevB = mkBtn('btn-ending-prev', '上一幅', '', () => {
        this.endingAutoNextAt = Date.now() + 7000;
        this.cb.onEndingSlideStep?.(-1);
      });
      const nextB = mkBtn('btn-ending-next', '下一幅', '', () => {
        this.endingAutoNextAt = Date.now() + 7000;
        this.cb.onEndingSlideStep?.(1);
      });
      const autoB = mkBtn('btn-ending-auto', '自動播放', '', () => {
        this.endingAutoPlay = !this.endingAutoPlay;
        this.endingAutoNextAt = Date.now() + 7000;
        this.syncEndingAutoBtn();
      });
      const backB = mkBtn('btn-ending-reload', '返回標題畫面', 'primary', () => {
        this.cb.onReturnToTitle?.();
      });
      controls.append(prevB, nextB, autoB, backB);
      bar.append(info, controls);
      wrap.append(badge, bar);

      this.endingHeadlineEl = headline;
      this.endingSubEl = sub;
      this.endingCountEl = count;
      this.endingAutoBtn = autoB;
      return wrap;
    });
  }

  private syncEndingAutoBtn(): void {
    if (!this.endingAutoBtn) return;
    const label = this.endingAutoPlay ? '自動播放：開' : '自動播放：關';
    if (this.endingAutoBtn.textContent !== label) this.endingAutoBtn.textContent = label;
    this.endingAutoBtn.classList.toggle('active', this.endingAutoPlay);
  }

  private renderEndingLive(snap: ModelSnapshot): void {
    const e = snap.sessionEnd!;
    const headline = e.kind === 'victory' ? '偉大航海的終章' : e.kind === 'gameover' ? '航海的終章' : '航程圓滿落幕';
    const sub = e.kind === 'quit'
      ? '謝謝你與我們一同揚帆七海。願下一段航程，依舊風帆滿溢。'
      : `${e.heroName ? e.heroName + ' 提督 · ' : ''}這段橫跨大洋的傳奇，將被後人永遠傳頌。`;
    if (this.endingHeadlineEl && this.endingHeadlineEl.textContent !== headline) this.endingHeadlineEl.textContent = headline;
    if (this.endingSubEl && this.endingSubEl.textContent !== sub) this.endingSubEl.textContent = sub;
    const cText = `第 ${e.slideIndex + 1} / ${END_THEATER_SLIDES.length} 幅 · ${e.kind === 'quit' ? '結局畫廊' : '完結篇插畫'}`;
    if (this.endingCountEl && this.endingCountEl.textContent !== cText) this.endingCountEl.textContent = cText;
    this.syncEndingAutoBtn();
    if (this.endingAutoPlay && Date.now() >= this.endingAutoNextAt) {
      this.endingAutoNextAt = Date.now() + 7000;
      this.cb.onEndingSlideStep?.(1);
    }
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
      title.innerHTML = `<span>城內導覽</span><span style="font-size:10px;color:#9e9182;">點選立即前往 · 劇情自管</span>`;
      rail.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'town-nav-grid';
      for (const d of this.sortDoors(snap.town?.doors ?? [])) {
        const btn = document.createElement('button');
        btn.className = 'town-nav-btn';
        btn.dataset.doorId = String(d.doorId);
        const dIco = doorIconImageUrl(d.doorId);
        const dIcoHtml = dIco ? `<img class="door-nav-ico" src="${dIco}" alt="">` : '';
        btn.innerHTML = `${dIcoHtml}<span>${escHtml(d.name.slice(0, 3))}</span><span class="door-dot"></span>`;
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

      const intelBtn = document.createElement('button');
      intelBtn.type = 'button';
      intelBtn.id = 'town-market-intel-btn';
      intelBtn.className = 'town-drawer-btn';
      intelBtn.textContent = '行情羅盤 · 航貿帳本';
      intelBtn.onclick = () => this.setMarketIntelOpen(true, 'port');
      rail.appendChild(intelBtn);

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
        const closedNow = !d.isOpen && !d.isSecretHour;
        rb.classList.toggle('closed', closedNow);
        rb.classList.toggle('secret', !!d.isSecretHour);
        rb.title = `${d.name} (${d.x},${d.y}) · ${status} · 營業時間 ${doorHoursText(d.doorId)}`;
        const wantAttr = d.isSecretHour ? '密商' : (closedNow ? '打烊' : '');
        if (rb.dataset.hours !== wantAttr) rb.dataset.hours = wantAttr;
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
    // Fixed outer section key: rebuild DOM never on lat/lon/heading ticks; all text updated in place below.
    const key = 'seaHudFixedShellV2';
    const el = this.section('seaHud', key, () => {
      const wrap = document.createElement('div');
      wrap.id = 'sea-wind-chip';
      wrap.dataset.secId = 'seaHud';
      wrap.className = 'brass-panel';
      wrap.innerHTML = '<div class="sea-hud-row sea-row-1"></div><div class="sea-hud-row sub sea-row-2"></div>';
      return wrap;
    });
    const headingNames = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
    const r1 = el.querySelector<HTMLElement>('.sea-row-1');
    const r2 = el.querySelector<HTMLElement>('.sea-row-2');
    if (r1) {
      const wd = sea.windDir & 7, cd = sea.curDir & 7;
      const windHtml = `<span><span class="hud-label">風</span> <strong>吹向${headingNames[wd]} · ${sea.windSpd}</strong></span><span><span class="hud-label">洋流</span> ${sea.curSpd > 0 ? `流向${headingNames[cd]} · ${sea.curSpd}` : '平緩'}</span>`;
      const stateTag = sea.isStopped ? '<span class="sea-auto-tag sea-stop-tag" style="background:#7a3324;color:#ffe6c8;">已停船</span>' : sea.autoSail ? '<span class="sea-auto-tag">自動委任</span>' : '';
      updateHudRowHtml(r1, [
        `<span><span class="hud-label">位置</span> ${sea.latText} ${sea.lonText}</span>`,
        `<span><span class="hud-label">航向</span> ${headingNames[sea.heading & 7]}</span>`,
        `<span><span class="hud-label">航速</span> <strong>${sea.speedKnots}</strong> 節 <small style="opacity:.75">(推進 ${sea.realSpeed})</small></span>`,
        `<span><span class="hud-label">航行</span> ${sea.daysAtSea} 日</span>`,
        windHtml,
        stateTag,
      ]);
    }
    if (r2) {
      const warnLow = sea.supplyDaysEst <= 7 ? ' low-supply' : '';
      updateHudRowHtml(r2, [
        `<span><span class="hud-label">艦隊</span> ${sea.shipCount}艦 · 水手 ${sea.totalCrew}</span>`,
        `<span><span class="hud-label">水/糧</span> ${sea.totalWater}/${sea.totalFood} <em class="sea-days${warnLow}">(約${sea.supplyDaysEst}日)</em></span>`,
        `<span><span class="hud-label">資材/砲彈</span> ${sea.totalLumber}/${sea.totalShot}</span>`,
      ]);
    }
    return el;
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
        ['西', '4', Key['4'], 6], ['定點', '5', Key['5'], -1], ['東', '6', Key['6'], 2],
        ['西南', '1', Key['1'], 5], ['南', '2', Key['2'], 4], ['東南', '3', Key['3'], 3],
      ];
      for (const [label, hk, keyCode, headingIdx] of dirs) {
        const b = document.createElement('button');
        b.dataset.hidx = String(headingIdx);
        b.className = 'compass-btn' + (headingIdx === sea.heading ? ' active' : '') + (headingIdx === -1 ? ' center' : '');
        b.innerHTML = `<span class="compass-hk">${hk}</span>${label}`;
        b.title = headingIdx === -1 ? '指定目的地航行 (按鍵 5 開啟原版海圖)' : `航向${label} (${hk})`;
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

      const mapBtn = document.createElement('button');
      mapBtn.type = 'button';
      mapBtn.id = 'sea-map-cruise-btn';
      mapBtn.className = 'town-dock-btn sea-map-entry-btn';
      mapBtn.textContent = '海圖直航 · 點圖啟航';
      mapBtn.title = '打開羊皮紙世界海圖，直接點已發現港規劃直航（僅顯示已發現港）';
      mapBtn.onclick = () => {
        if (this.cb.onOpenSeaMap) this.cb.onOpenSeaMap();
      };
      wrap.appendChild(mapBtn);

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
      const nt = document.createElement('div');
      nt.id = 'sea-dock-notice';
      nt.className = 'sea-notice-line';
      nt.style.cssText = 'font-size:10px;color:#ffcf99;text-align:center;line-height:1.25;';
      wrap.appendChild(nt);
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
    const db = wrap.querySelector<HTMLButtonElement>('#btn-dock-port');
    if (db && db.disabled !== menuBusy) db.disabled = menuBusy;
    const rb = wrap.querySelector<HTMLButtonElement>('#sea-route-btn');
    if (rb && rb.disabled !== menuBusy) rb.disabled = menuBusy;
    const cb = wrap.querySelector<HTMLButtonElement>('#sea-cmd-btn');
    if (cb && cb.disabled !== menuBusy) cb.disabled = menuBusy;
    const mb = wrap.querySelector<HTMLButtonElement>('#sea-map-cruise-btn');
    if (mb && mb.disabled !== menuBusy) mb.disabled = menuBusy;
    const dbBtn = wrap.querySelector<HTMLButtonElement>('#btn-dock-port');
    if (dbBtn) {
      const npName = sea.nearbyPorts && sea.nearbyPorts[0] ? sea.nearbyPorts[0].name : '';
      const titleTxt = npName ? `附近已發現港：${npName} · 點擊執行 F4→靠港（由內核判定可停靠港）` : '駛近港口碼頭可執行靠港';
      if (dbBtn.title !== titleTxt) dbBtn.title = titleTxt;
    }
    const nt = this.input.consumeActionNotice();
    if (nt) { this.lastSeaNoticeText = nt; this.lastSeaNoticeAt = Date.now(); }
    const ntEl = wrap.querySelector<HTMLElement>('#sea-dock-notice');
    if (ntEl) {
      const show = Date.now() - this.lastSeaNoticeAt < 5000 ? this.lastSeaNoticeText : '';
      if (ntEl.textContent !== show) ntEl.textContent = show;
    }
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
      const wBtn = document.createElement('button');
      wBtn.type = 'button';
      wBtn.id = 'sea-cruise-weather-btn';
      wBtn.className = 'town-drawer-btn sea-weather-btn';
      wBtn.title = '啟用後僅在巡航中自動略過純暴風雨季風提示框（保留最近略過記錄在下方）；劇情、發現新港、戰鬥、選單仍立即停船交給玩家';
      wBtn.onclick = () => this.cb.onToggleCruiseWeatherSkip?.();
      btns.append(pauseBtn, cancelBtn, wBtn);
      const skipNote = document.createElement('div');
      skipNote.className = 'sea-cruise-skip-note';
      skipNote.style.cssText = 'font-size:10px;color:#c7b691;margin-top:3px;line-height:1.3;max-width:320px;';
      wrap.append(title, meta, btns, skipNote);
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
    const wBtn = el.querySelector<HTMLButtonElement>('#sea-cruise-weather-btn');
    if (wBtn) {
      const wt = this.cruiseSkipEnabled ? '略過天氣框：開' : '略過天氣框：關';
      if (wBtn.textContent !== wt) wBtn.textContent = wt;
      wBtn.classList.toggle('active', this.cruiseSkipEnabled);
    }
    const sn = el.querySelector<HTMLElement>('.sea-cruise-skip-note');
    if (sn) {
      const st = this.cruiseSkipNotes.length > 0 ? `最近略過：${this.cruiseSkipNotes[this.cruiseSkipNotes.length - 1]}` : '';
      if (sn.textContent !== st) sn.textContent = st;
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
    const el = this.section('battleHud', key, () => {
      const bar = document.createElement('div');
      bar.id = 'battle-hud-bar';
      bar.dataset.secId = 'battleHud';
      bar.className = 'brass-panel';
      bar.innerHTML = `
        <span class="btl-ally">我方 <strong>${allyShips}</strong>艦/${allyCrew}人</span>
        <span class="btl-vs">VS</span>
        <span class="btl-enemy">敵方 <strong>${enemyShips}</strong>艦/${enemyCrew}人</span>
        <span id="battle-turn-chip" class="btl-turn-chip"></span>
        <span id="battle-active-ship-stats" class="btl-active-stats"></span>
        <span class="btl-legend">
          <span class="lg-dot move"></span>移動
          <span class="lg-dot cannon"></span>砲擊
          <span class="lg-dot melee"></span>接舷
        </span>
      `;
      return bar;
    });
    // Note: keep ally text close to original wording for compatibility while adding chips
    this.updateBattleHudLive(el, snap);
    return el;
  }

  private updateBattleHudLive(el: HTMLElement, snap: ModelSnapshot): void {
    const b = snap.battle;
    if (!b) return;
    // Restore classic full labels if element created by us (only update text if exact current known string differs)
    const allyEl = el.querySelector<HTMLElement>('.btl-ally');
    const enEl = el.querySelector<HTMLElement>('.btl-enemy');
    let allyShips = 0, allyCrew = 0, enemyShips = 0, enemyCrew = 0;
    for (const fl of b.fleets) {
      if (fl.isEnemy) { enemyShips += fl.aliveCount; enemyCrew += fl.totalCrew; }
      else { allyShips += fl.aliveCount; allyCrew += fl.totalCrew; }
    }
    if (allyEl) {
      const t = `我方艦隊 ${allyShips} 艦 · 水手 ${allyCrew}`;
      if (allyEl.textContent !== t) allyEl.textContent = t;
    }
    if (enEl) {
      const t = `敵方艦隊 ${enemyShips} 艦 · 水手 ${enemyCrew}`;
      if (enEl.textContent !== t) enEl.textContent = t;
    }
    const tc = el.querySelector<HTMLElement>('#battle-turn-chip');
    if (tc) {
      const t = snap.menu.open ? '我方指令' : b.selectingGrid ? '選格指令' : '戰鬥進行';
      if (tc.textContent !== t) tc.textContent = t;
      tc.classList.toggle('my-turn', snap.menu.open || b.selectingGrid);
    }
    const st = el.querySelector<HTMLElement>('#battle-active-ship-stats');
    if (st) {
      let active: { durability: number; ammo: number; crew: number } | null = null;
      for (const fl of b.fleets) {
        for (const s of fl.ships) {
          if (s.ptr === b.activeShipPtr) { active = s; break; }
        }
        if (active) break;
      }
      if (!active) {
        const own = b.fleets.find((f) => !f.isEnemy);
        if (own && own.ships[0]) active = own.ships[0];
      }
      const txt = active ? `當前艦 耐久${active.durability}% · 砲彈${active.ammo} · 水手${active.crew}` : '';
      if (st.textContent !== txt) st.textContent = txt;
    }
  }

  private buildBattlePrompt(snap: ModelSnapshot): HTMLElement {
    const el = this.section('battlePrompt', 'battlePromptFixedStable', () => {
      const box = document.createElement('div');
      box.id = 'battle-prompt';
      box.dataset.secId = 'battlePrompt';
      box.className = 'brass-panel';
      box.style.pointerEvents = 'auto';
      const txtEl = document.createElement('span');
      txtEl.className = 'btl-prompt-text';
      txtEl.onclick = () => { void this.input.advanceDialogue(); };
      box.appendChild(txtEl);

      const gridActions = document.createElement('span');
      gridActions.className = 'btl-prompt-actions btl-grid-actions';
      const coord = document.createElement('span');
      coord.className = 'btl-prompt-hint btl-prompt-coord';
      gridActions.appendChild(coord);
      const dirs: Array<[string, string, number]> = [
        ['←', 'btl-dir-left', Key.LEFT],
        ['↑', 'btl-dir-up', Key.UP],
        ['↓', 'btl-dir-down', Key.DOWN],
        ['→', 'btl-dir-right', Key.RIGHT],
      ];
      for (const [label, cls, keyCode] of dirs) {
        const db = document.createElement('button');
        db.type = 'button';
        db.className = `btl-action-btn btl-dir-btn ${cls}`;
        db.dataset.dirKey = String(keyCode);
        db.textContent = label;
        db.onclick = () => { void this.input.tapKey(keyCode, 65); };
        gridActions.appendChild(db);
      }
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
      gridActions.append(ok, cancel);

      const waitActions = document.createElement('span');
      waitActions.className = 'btl-prompt-actions btl-wait-actions';
      const hint = document.createElement('span');
      hint.className = 'btl-prompt-hint';
      hint.textContent = '點擊或 Enter 推進';
      hint.onclick = () => { void this.input.advanceDialogue(); };
      waitActions.appendChild(hint);

      const prevBox = document.createElement('span');
      prevBox.id = 'battle-target-preview';
      prevBox.className = 'btl-target-preview';
      prevBox.style.display = 'none';
      const pvTxt = document.createElement('span');
      pvTxt.className = 'btp-text';
      const pvOk = document.createElement('button');
      pvOk.type = 'button';
      pvOk.id = 'battle-confirm-target';
      pvOk.className = 'btl-action-btn btp-confirm';
      pvOk.textContent = '確認執行';
      pvOk.onclick = (e) => {
        e.stopPropagation();
        if (!this.battlePendingHex) return;
        this.battlePendingHex = null;
        void this.input.tapKey(Key.ENTER, 80);
      };
      const pvCancel = document.createElement('button');
      pvCancel.type = 'button';
      pvCancel.id = 'battle-preview-clear';
      pvCancel.className = 'btl-action-btn btp-clear';
      pvCancel.textContent = '換格';
      pvCancel.onclick = (e) => { e.stopPropagation(); this.battlePendingHex = null; };
      prevBox.append(pvTxt, pvOk, pvCancel);
      const atkHint = document.createElement('span');
      atkHint.id = 'btl-attack-hint';
      atkHint.className = 'btl-attack-hint';

      box.append(gridActions, waitActions, prevBox, atkHint);
      return box;
    });
    this.updateBattlePromptLive(snap, el);
    return el;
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
    // Toggle visibility in place only -- button DOM nodes themselves are NEVER destroyed or re-created.
    const gridActions = box.querySelector<HTMLElement>('.btl-grid-actions');
    const waitActions = box.querySelector<HTMLElement>('.btl-wait-actions');
    const wantGridDisp = b.selectingGrid ? '' : 'none';
    const wantWaitDisp = b.selectingGrid ? 'none' : '';
    if (gridActions && gridActions.style.display !== wantGridDisp) gridActions.style.display = wantGridDisp;
    if (waitActions && waitActions.style.display !== wantWaitDisp) waitActions.style.display = wantWaitDisp;

    // Two-stage target preview panel
    const prevBox = box.querySelector<HTMLElement>('#battle-target-preview');
    if (prevBox) {
      if (!b.selectingGrid) this.battlePendingHex = null;
      const hp = b.selectingGrid ? this.battlePendingHex : null;
      prevBox.style.display = hp ? 'inline-flex' : 'none';
      if (hp) {
        const pvTxt = prevBox.querySelector<HTMLElement>('.btp-text');
        const cf = b.cellFlags.find((f) => f.col === hp.col && f.row === hp.row);
        const kindTxt = cf ? ((cf.flag & 0x02) !== 0 ? '砲擊格（耗1發砲彈）' : ((cf.flag & 0x01) !== 0 ? '接舷格（挑戰決鬥）' : '移動/路徑格')) : '選格目標';
        let shipTxt = '';
        for (const fl of b.fleets) {
          const s = fl.ships.find((sh) => !sh.isOut && sh.col === hp.col && sh.row === hp.row);
          if (s) { shipTxt = ` · ${s.isEnemy ? '敵' : '我'}${s.isFlagship ? '旗艦' : '艦'} 耐久${s.durability}%/彈${s.ammo}`; break; }
        }
        const t = `(${hp.col},${hp.row}) ${kindTxt}${shipTxt}`;
        if (pvTxt && pvTxt.textContent !== t) pvTxt.textContent = t;
      }
    }
    // Explain silent 攻擊 no-op (kernel A40A returns immediately when 0 cannon/melee hexes marked)
    const hintEl = box.querySelector<HTMLElement>('#btl-attack-hint');
    if (hintEl) {
      const dtAtk = Date.now() - this.lastBattleAttackAt;
      const showHint = !b.selectingGrid && snap.menu.open && !snap.yesNoPrompt && !snap.waitState.boxWaiting && dtAtk > 1100 && dtAtk < 8000;
      const ht = showHint ? '提示：剛才「攻擊」直接彈回——通常是目標不在船頭扇區射程內（需距離≥2格；相鄰格只能接舷）或砲彈不足。可先調整朝向或移動靠近。' : '';
      if (hintEl.textContent !== ht) hintEl.textContent = ht;
    }
  }

  private buildDuelHud(snap: ModelSnapshot): HTMLElement {
    const d = snap.duel!;
    const key = JSON.stringify([
      'duelHud', d.playerName, d.enemyName, d.playerWeapon, d.playerArmor, d.enemyWeapon, d.enemyArmor,
      d.playerWeaponIcon, d.playerArmorIcon, d.enemyWeaponIcon, d.enemyArmorIcon,
      d.playerHp, d.enemyHp, d.lastDmgPlayer, d.lastDmgEnemy, d.isPlayerAttacking, d.finished,
    ]);
    const el = this.section('duelHud', key, () => {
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

      const gearItem = (name: string, icon: string | null) => {
        if (!name) return '';
        const im = icon ? `<img class="duel-gear-icon" src="${icon}" alt="" />` : '';
        return `<span class="duel-gear-item">${im}${escHtml(name)}</span>`;
      };
      const pGear = gearItem(d.playerWeapon, d.playerWeaponIcon) + gearItem(d.playerArmor, d.playerArmorIcon);
      const eGear = gearItem(d.enemyWeapon, d.enemyWeaponIcon) + gearItem(d.enemyArmor, d.enemyArmorIcon);
      const pDmgHtml = d.lastDmgPlayer > 0 ? `<span class="duel-dmg-pill">-${d.lastDmgPlayer}</span>` : '';
      const eDmgHtml = d.lastDmgEnemy > 0 ? `<span class="duel-dmg-pill">-${d.lastDmgEnemy}</span>` : '';

      bar.innerHTML = `
        <div class="duel-side player">
          <img class="duel-avatar${pPort.isOil ? ' oil' : ''}" src="${pPort.src}" alt="${escHtml(d.playerName)}" />
          <div class="duel-meta">
            <div class="duel-name-row"><span class="duel-name">${escHtml(d.playerName)}</span><span class="duel-hp-num" data-hp="p">${pDmgHtml}${d.playerHp} / 200</span></div>
            <div class="duel-hp-track"><div class="duel-hp-fill player" style="width:${pPct}%"></div></div>
            ${pGear ? `<div class="duel-gear-row">${pGear}</div>` : ''}
          </div>
        </div>
        <div class="duel-phase-pill ${phaseCls}">${phaseTxt}</div>
        <div class="duel-side enemy">
          <div class="duel-meta right">
            <div class="duel-name-row"><span class="duel-hp-num" data-hp="e">${d.enemyHp} / 200${eDmgHtml}</span><span class="duel-name">${escHtml(d.enemyName)}</span></div>
            <div class="duel-hp-track"><div class="duel-hp-fill enemy" style="width:${ePct}%"></div></div>
            ${eGear ? `<div class="duel-gear-row right">${eGear}</div>` : ''}
          </div>
          <img class="duel-avatar${ePort.isOil ? ' oil' : ''}" src="${ePort.src}" alt="${escHtml(d.enemyName)}" />
        </div>
      `;
      const tug = document.createElement('div');
      tug.className = 'duel-tug-wrap';
      tug.innerHTML = '<div class="duel-tug-bar"><div class="duel-tug-center"></div><div class="duel-tug-marker"></div></div><div class="duel-tug-cap">決鬥優勢拉鋸 · 刻度越靠右代表我方越佔上風</div>';
      bar.appendChild(tug);
      return bar;
    });
    const mk = el.querySelector<HTMLElement>('.duel-tug-marker');
    if (mk) {
      const pPct = Math.max(0, Math.min(100, (d.playerHp / 200) * 100));
      mk.style.left = `calc(${pPct.toFixed(1)}% - 4px)`;
    }
    return el;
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
      lh.textContent = '點擊推進 · 鍵盤 1/2/3 直接選招';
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
          card.title = `${compactMenuLabel(txt)} · 點擊卡片或按鍵盤數字 ${idx + 1} 出招（成敗與傷害由武器、劍術及內核交鋒判定）`;
          card.innerHTML = `<span class="duel-move-key">${idx + 1}</span><span class="duel-move-label">${escHtml(compactMenuLabel(txt))}</span>`;
          card.onclick = () => { void this.input.selectMenuItem(idx, expectedCount); };
          deckEl.appendChild(card);
        });
        return deckEl;
      });
      dEl.querySelectorAll<HTMLButtonElement>('.duel-move-card').forEach((card, idx) => {
        card.classList.toggle('selected', idx === this.pinnedMenuCursor(snap));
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
