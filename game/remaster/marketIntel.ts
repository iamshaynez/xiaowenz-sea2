/**
 * Market intelligence display metadata & observed-price ledger (READ-ONLY w.r.t. game state).
 *
 * Hard boundary (project iron rule 1 & 2):
 *  - NO market pricing formulas in TS. Never compute buy/sell unit prices via formula.
 *  - Displayed unit prices come ONLY from kernel-printed screen strings / quote text or actual gold/cargo deltas.
 *  - `catLevel = pr[0x0E+cat] + 50` is a raw kernel byte read (+50, identical to the integer kernel 5412 prints in
 *    its 0x97 '%s的價錢是%d枚金幣。' format). Specialty goods ID is raw byte pr[0x1A]. Thresholds are the raw
 *    10-byte category boundary table at DG[0x784] used by 1FD9:468E (pure data table lookup, not pricing).
 *  - Ledger numbers are recorded observations of real player trade outcomes, persisted in IndexedDB (qolStore).
 */
import { kvGet, kvPut } from './qolStore';
import { GOODS_ICON_NAMES, goodsIconImageUrl } from './assets';

export const MARKET_CAT_NAMES: readonly string[] = [
  '香料', '煙酒', '食品', '纖維', '紡織品', '寶石', '貴金屬', '礦石', '奢侈品', '其他',
];

export const DEFAULT_CAT_THRESHOLDS: readonly number[] = [6, 10, 17, 21, 26, 31, 33, 36, 40, 46];

/** Exact logic of 1FD9:468E over raw threshold bytes: first index i where thr[i] > goodsId (fallback 0). */
export function categoryOfGoodsId(goodsId: number, thr: readonly number[] = DEFAULT_CAT_THRESHOLDS): number {
  const g = Math.max(0, Math.floor(goodsId));
  for (let i = 0; i < 10; i++) {
    if ((thr[i] ?? 46) > g) return i;
  }
  return 0;
}

export function goodsNameOfficial(goodsId: number): string {
  return goodsId >= 0 && goodsId < 46 ? (GOODS_ICON_NAMES[goodsId] ?? `商品${goodsId}`) : `商品${goodsId}`;
}

export function goodsIconForId(goodsId: number): string | null {
  return goodsIconImageUrl(goodsId);
}

export interface PortObservedPrices {
  buy?: number;
  buyDate?: string;
  sell?: number;
  sellDate?: string;
}

export interface LedgerCostRecord {
  totalQty: number;
  totalSpent: number;
  lastUnit: number;
  date: string;
}

interface LedgerPersistShape {
  version: number;
  prices: Record<string, Record<string, PortObservedPrices>>;
  costs: Record<string, LedgerCostRecord>;
  updatedAt: number;
}

/**
 * Persistent observed price & cost ledger, stored per hero index (hero name saved inside for display).
 * Pure JS in-memory map + debounced IndexedDB writes; zero game RAM writes, zero guest rules.
 */
export class TradeLedger {
  private prices: Record<string, Record<string, PortObservedPrices>> = {};
  private costs: Record<string, LedgerCostRecord> = {};
  private loadedKeys = new Set<string>();
  private heroKey = '';
  private heroName = '';
  private dirty = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  get storageKey(): string { return `tradeLedgerV1:${this.heroKey || 'default'}`; }

  /** Switch active ledger scope (hero id + name). Loads persisted data once per key in background. */
  setScope(heroIndex: number, heroName: string): void {
    const key = `${heroIndex}:${heroName}`;
    if (key === this.heroKey) return;
    this.flushNow();
    this.heroKey = key;
    this.heroName = heroName;
    const storageKey = this.storageKey;
    this.prices = {};
    this.costs = {};
    if (this.loadedKeys.has(storageKey)) return;
    this.loadedKeys.add(storageKey);
    void kvGet<LedgerPersistShape>(storageKey).then((data) => {
      // Only apply if scope did not change while async read was in flight
      if (this.storageKey !== storageKey) return;
      if (data && typeof data === 'object') {
        this.prices = { ...this.prices, ...(data.prices || {}) };
        this.costs = { ...this.costs, ...(data.costs || {}) };
      }
    }).catch(() => undefined);
  }

  private scheduleFlush(): void {
    this.dirty = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushNow();
    }, 2500);
  }

  flushNow(): void {
    if (!this.dirty) return;
    this.dirty = false;
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null; }
    if (!this.heroKey) return;
    const payload: LedgerPersistShape = {
      version: 1,
      prices: this.prices,
      costs: this.costs,
      updatedAt: Date.now(),
    };
    void kvPut(this.storageKey, payload).catch(() => undefined);
  }

  /** Record a kernel-printed or actual-outcome unit price observed by the player at a specific port. */
  recordPrice(goodsId: number, portId: number, kind: 'buy' | 'sell', unitPrice: number, dateText: string): void {
    if (goodsId < 0 || goodsId >= 46 || portId < 0 || portId >= 130) return;
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 10000000) return;
    const p = Math.round(unitPrice);
    const gk = String(goodsId), pk = String(portId);
    if (!this.prices[gk]) this.prices[gk] = {};
    const prev = this.prices[gk][pk] || {};
    if (kind === 'buy') {
      if (prev.buy === p && prev.buyDate === dateText) return;
      this.prices[gk][pk] = { ...prev, buy: p, buyDate: dateText };
    } else {
      if (prev.sell === p && prev.sellDate === dateText) return;
      this.prices[gk][pk] = { ...prev, sell: p, sellDate: dateText };
    }
    this.scheduleFlush();
  }

  recordBuyCost(goodsId: number, qty: number, totalPaid: number, dateText: string): void {
    if (goodsId < 0 || goodsId >= 46 || qty <= 0 || totalPaid < 0) return;
    const key = String(goodsId);
    const prev = this.costs[key] || { totalQty: 0, totalSpent: 0, lastUnit: 0, date: dateText };
    const nextQty = prev.totalQty + Math.round(qty);
    if (nextQty <= 0) return;
    this.costs[key] = {
      totalQty: nextQty,
      totalSpent: prev.totalSpent + Math.max(0, Math.round(totalPaid)),
      lastUnit: Math.max(0, Math.round(totalPaid / qty)),
      date: dateText,
    };
    this.scheduleFlush();
  }

  avgCostOf(goodsId: number): number | null {
    const c = this.costs[String(goodsId)];
    if (!c || c.totalQty <= 0) return null;
    return c.totalSpent / c.totalQty;
  }

  costRecordOf(goodsId: number): LedgerCostRecord | null {
    return this.costs[String(goodsId)] || null;
  }

  observedAt(goodsId: number, portId: number): PortObservedPrices | null {
    return (this.prices[String(goodsId)] && this.prices[String(goodsId)][String(portId)]) || null;
  }

  /** Ports where this goods has an observed sell price (best/highest real observed first). Never predicts prices. */
  observedSellPorts(goodsId: number, excludePortId?: number): Array<{ portId: number; price: number; date: string }> {
    const byPort = this.prices[String(goodsId)] || {};
    const out: Array<{ portId: number; price: number; date: string }> = [];
    for (const pk of Object.keys(byPort)) {
      const pid = Number(pk);
      if (!Number.isFinite(pid) || pid === excludePortId) continue;
      const rec = byPort[pk];
      if (rec && typeof rec.sell === 'number') out.push({ portId: pid, price: rec.sell, date: rec.sellDate || '' });
    }
    out.sort((a, b) => b.price - a.price);
    return out;
  }

  /** Ports where this goods has an observed buy price (cheapest real observed first). */
  observedBuyPorts(goodsId: number, excludePortId?: number): Array<{ portId: number; price: number; date: string }> {
    const byPort = this.prices[String(goodsId)] || {};
    const out: Array<{ portId: number; price: number; date: string }> = [];
    for (const pk of Object.keys(byPort)) {
      const pid = Number(pk);
      if (!Number.isFinite(pid) || pid === excludePortId) continue;
      const rec = byPort[pk];
      if (rec && typeof rec.buy === 'number') out.push({ portId: pid, price: rec.buy, date: rec.buyDate || '' });
    }
    out.sort((a, b) => a.price - b.price);
    return out;
  }

  /** All goods that have any recorded observation (for ledger overview tab). */
  recordedGoodsIds(): number[] {
    const set = new Set<string>([...Object.keys(this.prices), ...Object.keys(this.costs)]);
    return Array.from(set).map((s) => Number(s)).filter((n) => Number.isFinite(n) && n >= 0 && n < 46).sort((a, b) => a - b);
  }
}
