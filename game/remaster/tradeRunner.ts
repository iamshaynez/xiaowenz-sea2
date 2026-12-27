/**
 * TradeRunner: macro controller for market QoL automation via REAL keys only (zero guest RAM writes).
 *
 * Owns its own runToken (separate from InputGate.macroToken) so nested calls to InputGate.selectMenuItem /
 * selectListItem / selectGridCell (which bump InputGate.macroToken internally) never cancel the outer run.
 * Cancellation: TradeRunner.cancel() bumps runToken AND calls input.cancelMacro(); main.ts also wires physical
 * user keydown (input.setUserKeyCallback) to tradeRunner.cancel() just like quickSupply / seaPilot.
 *
 * Every stage transition is gated on Observer.readMarketLive() (live CPU EBP frame chain with code-byte checks)
 * — never on linear stack() string matches which retain popped frames. Enter delivery is delegated to verified
 * InputGate primitives; ESC is sent strictly ONE bounded pulse per observed screen, never looped blindly into
 * an outer menu or street.
 */
import { Key } from '../kernel/boot';
import type { Observer } from '../kernel/observe';
import type { InputGate } from './inputGate';
import type { GameModel, ModelSnapshot } from './model';
import { MARKET_CAT_NAMES, goodsNameOfficial } from './marketIntel';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface TradeItemResult {
  goodsId: number;
  name: string;
  requested: number;
  done: number;
  note: string;
}

export interface TradeRunnerState {
  active: boolean;
  phase: 'idle' | 'running' | 'done' | 'cancelled' | 'error';
  kind: string;
  progress: number;
  note: string;
  startedAt: number;
  finishedAt: number;
  results: TradeItemResult[];
  autoFoldInfoBoxes: boolean;
}

export class TradeRunner {
  private obs: Observer | null = null;
  private runToken = 0;
  private phase: TradeRunnerState['phase'] = 'idle';
  private kind = '';
  private progress = 0;
  private note = '';
  private startedAt = 0;
  private finishedAt = 0;
  private results: TradeItemResult[] = [];
  private lastFoldAt = 0;
  private autoFoldInfoBoxes = true;
  private stateCache: { at: number; val: TradeRunnerState } | null = null;
  private modalOpenProbe: (() => boolean) | null = null;

  constructor(private input: InputGate, private model: GameModel) {
    try {
      const v = localStorage.getItem('remaster_auto_fold_market_boxes');
      if (v !== null) this.autoFoldInfoBoxes = v === '1';
    } catch { /* ignore */ }
  }

  attachObserver(obs: Observer): void { this.obs = obs; }
  setModalOpenProbe(fn: (() => boolean) | null): void { this.modalOpenProbe = fn; }

  isRunningNow(): boolean { return this.phase === 'running'; }

  isAutoFoldEnabled(): boolean { return this.autoFoldInfoBoxes; }

  setAutoFoldInfoBoxes(on: boolean): void {
    this.autoFoldInfoBoxes = !!on;
    this.stateCache = null;
    try { localStorage.setItem('remaster_auto_fold_market_boxes', this.autoFoldInfoBoxes ? '1' : '0'); } catch { /* ignore */ }
  }

  cancel(): void {
    this.runToken += 1;
    if (this.phase === 'running') {
      this.phase = 'cancelled';
      this.note = '已由玩家中止（後續不再發鍵，請檢視目前畫面）';
      this.finishedAt = Date.now();
      // Only cancel shared InputGate macros when THIS runner was actively driving them.
      // Calling input.cancelMacro() while idle makes user-key callbacks kill sibling macros (e.g. dockAtPort).
      this.input.cancelMacro();
    }
    this.stateCache = null;
  }

  getState(): TradeRunnerState {
    const now = Date.now();
    if (this.stateCache && now - this.stateCache.at < 100) return this.stateCache.val;
    const val: TradeRunnerState = {
      active: this.phase === 'running',
      phase: this.phase,
      kind: this.kind,
      progress: this.progress,
      note: this.note,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      results: this.results.map((r) => ({ ...r })),
      autoFoldInfoBoxes: this.autoFoldInfoBoxes,
    };
    this.stateCache = { at: now, val };
    return val;
  }

  private ml(): ReturnType<Observer['readMarketLive']> | null {
    try {
      if (!this.obs || !this.obs.armed) return null;
      return this.obs.readMarketLive();
    } catch { return null; }
  }

  private snap(maxAgeMs = 60): ModelSnapshot {
    return this.model.snapshot(maxAgeMs);
  }

  private dgU16(off: number): number {
    if (!this.obs) return 0;
    const b = this.obs.readDgroup(off, 2);
    return b.length >= 2 ? (b[0] | (b[1] << 8)) : 0;
  }

  private money(): number {
    if (!this.obs) return 0;
    const b = this.obs.readDgroup(0x12ae, 4);
    return b.length >= 4 ? ((b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0) : 0;
  }

  private dateText(): string {
    if (!this.obs) return '';
    const b = this.obs.readDgroup(0x532, 4);
    if (b.length < 4) return '';
    return `${b[0] + 1501}/${b[1] + 1}/${b[2] + 1}`;
  }

  private portId(): number {
    return this.obs ? this.obs.readDgroupU8(0xcae) : 0xff;
  }

  private alive(token: number): boolean {
    return token === this.runToken && this.phase === 'running';
  }

  private async waitUntil(pred: () => boolean, ms: number, token: number): Promise<boolean> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (!this.alive(token)) return false;
      try { if (pred()) return true; } catch { /* retry */ }
      await sleep(45);
    }
    if (!this.alive(token)) return false;
    try { return pred(); } catch { return false; }
  }

  private beginRun(kind: string, initialNote: string): number | null {
    this.cancel();
    if (!this.obs || !this.obs.armed) return null;
    this.phase = 'running';
    this.kind = kind;
    this.progress = 0;
    this.note = initialNote;
    this.results = [];
    this.startedAt = Date.now();
    this.finishedAt = 0;
    this.stateCache = null;
    return this.runToken;
  }

  private endRun(token: number, ok: boolean, note: string): boolean {
    if (!this.alive(token)) return false;
    this.phase = ok ? 'done' : 'error';
    this.note = note;
    this.progress = ok ? 100 : this.progress;
    this.finishedAt = Date.now();
    this.stateCache = null;
    try { this.model.marketLedger.flushNow(); } catch { /* ignore */ }
    try { this.model.invalidateTradeIntelCache(); } catch { /* ignore */ }
    return ok;
  }

  private isPriceListLoopNow(): boolean {
    const m = this.ml();
    if (!m || !m.priceListLive) return false;
    if (!this.input.isListLoopActiveNow()) return false;
    return this.dgU16(0xbd94) === 8 && this.dgU16(0xbcd2) === 10;
  }

  private isMarketTopMenuNow(): boolean {
    const s = this.snap(60);
    if (s.menu.open && s.menu.count === 4 && s.menu.verified && !s.waitState.boxWaiting) {
      const items = s.menu.items.map((x) => x.replace(/\s+/g, ''));
      if (items.some((t) => t.includes('物價')) || items.some((t) => t.includes('買進'))) return true;
      // Fallback: scene market & 4 items verified
      if (s.scene === 'market' && items.length === 4) return true;
    }
    return false;
  }

  /**
   * Auto-fold white-listed pure informational 490B boxes (tax notice '1FD9:4E6C' and merchant flavor '1FD9:4DEF').
   * Called periodically from main.ts; never touches story, quote, yes/no, menu or trade outcome boxes.
   */
  tickAutoFold(): void {
    if (!this.autoFoldInfoBoxes || this.phase === 'running') return;
    if (this.modalOpenProbe && this.modalOpenProbe()) return;
    const now = Date.now();
    if (now - this.lastFoldAt < 1000) return;
    const m = this.ml();
    if (!m || (!m.taxBoxLive && !m.flavorBoxLive)) return;
    const s = this.snap(60);
    if (s.menu.open || s.yesNoPrompt || s.sessionEnd) return;
    this.lastFoldAt = now;
    try { this.model.captureMarketHintsNow(); } catch { /* ignore */ }
    void this.input.dismissBoxMouseOnly(() => { const mm = this.ml(); return !!(mm && (mm.taxBoxLive || mm.flavorBoxLive)) || (this.snap(60).waitState.boxWaiting && !this.snap(60).yesNoPrompt && !(mm && mm.quoteLive)); });
  }

  /** Internal helper: press ONE real ESC only when `stillThere()` still holds afterwards. */
  private async escOnceIfStill(stillThere: () => boolean, token: number, waitMs = 3500): Promise<void> {
    if (!this.alive(token) || !stillThere()) return;
    await this.input.tapKey(Key.ESC, 70);
    await this.waitUntil(() => !stillThere(), waitMs, token);
  }

  /** Internal: dismiss haggle via quote 否 -> offer 0 (kernel's native offer==0 exit back to buy grid). */
  private async runDeclineQuoteInner(token: number): Promise<boolean> {
    // Poll instead of single microsecond read: ss !== gameSs on an ISR sample makes m.quoteLive momentarily false
    // (observed 0ms abort where zero keys were sent, leaving ESC-disabled quote stuck on screen).
    const preOk = await this.waitUntil(() => {
      const m = this.ml();
      return !!m && (m.quoteLive || m.buyGridLive);
    }, 1500, token);
    if (!this.alive(token) || !preOk) return false;
    if (this.ml()?.buyGridLive && !this.ml()?.quoteLive) return true;
    this.note = '正在退出本次報價（選否後由內核議價輸 0 安全返回）';
    this.stateCache = null;
    await this.input.selectMenuItem(1, 2);
    if (!this.alive(token)) return false;
    await this.waitUntil(() => {
      const m = this.ml();
      return !!m && (m.haggleNumpadLive || m.buyGridLive);
    }, 7000, token);
    if (!this.alive(token)) return false;
    if (this.ml()?.buyGridLive && !this.ml()?.haggleNumpadLive) return true;
    if (this.ml()?.haggleNumpadLive) {
      this.note = '正在議價鍵盤輸入 0 退出（原版安全路徑）';
      this.stateCache = null;
      await this.input.numpadZeroExit();
      await this.waitUntil(() => {
        const m = this.ml();
        return !!m && m.buyGridLive && !m.haggleNumpadLive && !this.input.isNumpadActiveNowPublic();
      }, 9000, token);
      // In case a 490B info page appeared on the way back, dismiss once and re-check
      if (this.alive(token) && !this.ml()?.buyGridLive && this.snap(60).waitState.boxWaiting) {
        await this.input.dismissBoxMouseOnly(() => { const mm = this.ml(); return !!(mm && (mm.taxBoxLive || mm.flavorBoxLive)) || (this.snap(60).waitState.boxWaiting && !this.snap(60).yesNoPrompt && !(mm && mm.quoteLive)); });
        await this.waitUntil(() => !!this.ml()?.buyGridLive, 4000, token);
      }
    }
    return !!(this.alive(token) && this.ml()?.buyGridLive);
  }

  /** Public UI action: quote card「放棄不買（輸 0 退出）」button. */
  async declineQuoteSafely(): Promise<boolean> {
    if (this.phase === 'running') return false;
    const token = this.beginRun('quoteCancel', '準備放棄本次報價…');
    if (token === null) return false;
    const ok = await this.runDeclineQuoteInner(token);
    return this.endRun(token, ok, ok ? '已放棄該商品，回到商品選擇（金幣未變）' : '放棄未完成，請手動操作');
  }

  /** Public UI action: buy haggle keypad quick buttons (fill suggested price without Enter, or confirm). */
  haggleQuickFill(kind: 'counter' | 'pct95' | 'pct90' | 'askMax'): void {
    const s = this.snap(50);
    const np = s.numPad;
    if (!np || !this.ml()?.haggleNumpadLive) return;
    if (kind === 'counter' && this.model && s.marketTrade?.haggleCounterOffer != null) {
      void this.input.numpadSetValue(s.marketTrade.haggleCounterOffer);
    } else if (kind === 'pct95' && s.marketTrade?.haggleCounterOffer != null) {
      void this.input.numpadSetValue(Math.max(1, Math.floor(s.marketTrade.haggleCounterOffer * 0.95)));
    } else if (kind === 'pct90' && s.marketTrade?.haggleCounterOffer != null) {
      void this.input.numpadSetValue(Math.max(1, Math.floor(s.marketTrade.haggleCounterOffer * 0.9)));
    } else if (kind === 'askMax') {
      void this.input.numpadMaxFill();
    }
  }

  /** Return from market buy/sell sub-flows to the verified market 4-item top menu via bounded real keys. */
  private async stepBackToMarketTop4(token: number): Promise<boolean> {
    for (let iter = 0; iter < 24; iter++) {
      if (!this.alive(token)) return false;
      if (this.isMarketTopMenuNow()) return true;
      const m = this.ml();
      if (m?.quoteLive) {
        const ok = await this.runDeclineQuoteInner(token);
        if (!ok) await sleep(400);
        continue;
      }
      if (m && (m.buyQtyNumpadLive || m.sellQtyNumpadLive || m.haggleNumpadLive) && this.input.isNumpadActiveNowPublic()) {
        // All three market keypads have min=0 (buy 4814, sell 50A2, haggle 49C4): numpadZeroExit types 0 safely
        await this.input.numpadZeroExit();
        await this.waitUntil(() => !this.input.isNumpadActiveNowPublic(), 5000, token);
        continue;
      }
      if (m?.taxBoxLive || m?.flavorBoxLive || this.snap(60).waitState.boxWaiting) {
        await this.input.dismissBoxMouseOnly(() => { const mm = this.ml(); return !!(mm && (mm.taxBoxLive || mm.flavorBoxLive)) || (this.snap(60).waitState.boxWaiting && !this.snap(60).yesNoPrompt && !(mm && mm.quoteLive)); });
        await sleep(420);
        continue;
      }
      if (m?.sellShipListLive && this.input.isListLoopActiveNow()) {
        await this.escOnceIfStill(() => !!(this.ml()?.sellShipListLive && this.input.isListLoopActiveNow()), token, 3000);
        await sleep(350);
        continue;
      }
      if (m?.buyGridLive) {
        await this.escOnceIfStill(() => !!this.ml()?.buyGridLive, token, 3000);
        await sleep(350);
        continue;
      }
      if (m?.sellGoodsGridLive) {
        await this.escOnceIfStill(() => !!this.ml()?.sellGoodsGridLive, token, 3000);
        await sleep(350);
        continue;
      }
      await sleep(300);
    }
    return this.isMarketTopMenuNow();
  }

  private async enterBuyGridFromTop(token: number): Promise<boolean> {
    if (!this.isMarketTopMenuNow()) return false;
    const s = this.snap(60);
    const idx = s.menu.items.findIndex((t) => t.replace(/\s+/g, '').includes('買進'));
    const targetIdx = idx >= 0 ? idx : 0;
    if ((s.menu.disabledMask & (1 << targetIdx)) !== 0) {
      this.note = '目前沒有可買入貨物的艦船（買進已被內核禁用）';
      this.stateCache = null;
      return false;
    }
    await this.input.selectMenuItem(targetIdx, 4);
    if (!this.alive(token)) return false;
    // Wait for tax box, buy grid, or refusal box (e.g. cargo full / money 0 from 4609 gate)
    await this.waitUntil(() => {
      const m = this.ml();
      return !!(m && (m.taxBoxLive || m.buyGridLive)) || (this.snap(60).waitState.boxWaiting);
    }, 9000, token);
    // Dismiss tax box (and if kernel gate refused with a 490B reason, close it too)
    for (let k = 0; k < 3; k++) {
      if (!this.alive(token)) return false;
      if (this.ml()?.buyGridLive) return true;
      if (this.snap(60).waitState.boxWaiting) {
        await this.input.dismissBoxMouseOnly(() => { const mm = this.ml(); return !!(mm && (mm.taxBoxLive || mm.flavorBoxLive)) || (this.snap(60).waitState.boxWaiting && !this.snap(60).yesNoPrompt && !(mm && mm.quoteLive)); });
        await this.waitUntil(() => !!this.ml()?.buyGridLive || (!this.snap(60).waitState.boxWaiting && !this.ml()?.taxBoxLive), 5000, token);
        await sleep(250);
      } else {
        await sleep(200);
      }
    }
    return !!this.ml()?.buyGridLive;
  }

  private async enterSellShipListFromTop(token: number): Promise<boolean> {
    if (!this.isMarketTopMenuNow()) return false;
    const s = this.snap(60);
    const idx = s.menu.items.findIndex((t) => t.replace(/\s+/g, '').includes('賣出'));
    const targetIdx = idx >= 0 ? idx : 1;
    if ((s.menu.disabledMask & (1 << targetIdx)) !== 0) {
      this.note = '目前沒有可賣出商品的艦船（賣出已被內核禁用）';
      this.stateCache = null;
      return false;
    }
    await this.input.selectMenuItem(targetIdx, 4);
    if (!this.alive(token)) return false;
    await this.waitUntil(() => {
      const m = this.ml();
      return !!(m && (m.sellShipListLive || m.sellGoodsGridLive)) || this.snap(60).waitState.boxWaiting;
    }, 9000, token);
    return !!(this.ml()?.sellShipListLive || this.ml()?.sellGoodsGridLive);
  }

  /** Public UI action: switch between 買進 and 賣出 from any market buy/sell sub-screen. */
  async switchMarketMode(target: 'buy' | 'sell'): Promise<boolean> {
    if (this.phase === 'running') return false;
    const token = this.beginRun('switchMode', target === 'buy' ? '正在切換到買進…' : '正在切換到賣出…');
    if (token === null) return false;
    let ok = await this.stepBackToMarketTop4(token);
    if (ok && this.alive(token)) {
      ok = target === 'buy' ? await this.enterBuyGridFromTop(token) : await this.enterSellShipListFromTop(token);
    }
    return this.endRun(token, ok, ok ? (target === 'buy' ? '已切換到買進商品列表' : '已切換到賣出選船列表') : '切換未完成，請查看畫面');
  }

  /** Return to buy goods grid (4D34) from any market sub-screen (used by cart UI). */
  async returnToBuyGrid(): Promise<boolean> {
    if (this.phase === 'running') return false;
    const token = this.beginRun('switchMode', '正在回到買進商品列表…');
    if (token === null) return false;
    const okBack = await this.stepBackToMarketTop4(token);
    const ok = okBack && (this.ml()?.buyGridLive ? true : await this.enterBuyGridFromTop(token));
    return this.endRun(token, ok, ok ? '已回到買進商品列表' : '回到買進未完成');
  }

  /** Public UI action: open 賣出 ship list from market top menu or switch to it. */
  async openSellFlow(): Promise<boolean> {
    return this.switchMarketMode('sell');
  }

  /** Public UI action: open 買進 goods grid from market top menu or switch to it. */
  async openBuyFlow(): Promise<boolean> {
    return this.switchMarketMode('buy');
  }

  /**
   * Sync ALL 10 market categories' kernel-printed prices (5412 screen output) into model + persistent ledger.
   * Pure real-key sequence: enters 物價 (list_menu slot 8), selects category absolute index cat (0..9; kernel stores
   * cat IDs 0..9 into DG[0x538] at 1FD9:5548), waits for 5BD0 to REOPEN after 5412 draws the 2-column table, then
   * verifies fresh glyphs (timestamp >= click time) by goodsId name and complete numeric sell-price column.
   * At end sends ONE ESC to leave 物價 list_menu back to market 4-item menu and never ESCs the market menu itself.
   */
  async syncMarketPrices(): Promise<boolean> {
    if (this.phase === 'running') return false;
    const pid = this.portId();
    if (pid === 0xff || pid >= 100) {
      const token = this.beginRun('syncPrices', '同步失敗');
      return this.endRun(token ?? 0, false, '請在城鎮市集內使用「同步本港行情」');
    }
    const token = this.beginRun('syncPrices', '正在準備讀取本港物價…');
    if (token === null) return false;

    // 1. Navigate to 物價 list_menu
    if (!this.isPriceListLoopNow()) {
      if (!this.isMarketTopMenuNow()) {
        this.note = '正在返回市集主菜單以進入物價…';
        this.stateCache = null;
        const back = await this.stepBackToMarketTop4(token);
        if (!back || !this.alive(token)) return this.endRun(token, false, '未能回到市集主菜單，同步已取消（未寫入任何價格）');
      }
      const s = this.snap(60);
      const idx = s.menu.items.findIndex((t) => t.replace(/\s+/g, '').includes('物價'));
      const targetIdx = idx >= 0 ? idx : 3;
      await this.input.selectMenuItem(targetIdx, 4);
      if (!this.alive(token)) return false;
      const opened = await this.waitUntil(() => this.isPriceListLoopNow(), 9000, token);
      if (!opened) return this.endRun(token, false, '未能打開物價列表，同步已取消');
    }

    // Sanity check: DG[0x538 + 2*i] == i for i=0..9 (kernel 1FD9:5548 stores category IDs 0..9)
    let catMapOk = true;
    for (let i = 0; i < 10; i++) {
      if (this.dgU16(0x538 + 2 * i) !== i) { catMapOk = false; break; }
    }
    if (!catMapOk) {
      await this.leavePriceListToMarketTop(token);
      return this.endRun(token, false, '物價列表槽位映射與預期不符，為安全起見已退出同步（未寫入價格）');
    }

    const collected = new Map<number, { goodsId: number; name: string; buyPrice: number | null; sellPrice: number | null }>();
    let catsDone = 0;
    for (let cat = 0; cat < 10; cat++) {
      if (!this.alive(token)) return false;
      // Ensure list loop active before clicking next category
      const readyList = await this.waitUntil(() => this.isPriceListLoopNow(), 5000, token);
      if (!readyList) {
        await this.leavePriceListToMarketTop(token);
        return this.endRun(token, false, `物價列表在第 ${cat + 1} 類前失去輪詢狀態，已安全中止（已採集 ${catsDone} 類保留）`);
      }
      const clickAt = Date.now();
      this.note = `正在讀取第 ${cat + 1}/10 類（${MARKET_CAT_NAMES[cat] ?? cat}）…`;
      this.stateCache = null;
      await this.input.selectListItem(cat);
      if (!this.alive(token)) return false;

      // 5412 draws rows synchronously then 553F re-opens list_menu; require BOTH reopened list and fresh rows
      let rows: ReturnType<GameModel['scrapeMarketCategoryPrices']> = [];
      await this.waitUntil(() => {
        const m = this.ml();
        if (!m || !m.priceListLive || !this.input.isListLoopActiveNow()) return false;
        const cand = this.model.scrapeMarketCategoryPrices(cat, clickAt);
        if (this.model.isPlausibleCategoryScrape(cat, cand)) { rows = cand; return true; }
        return false;
      }, 4500, token);

      if (rows.length === 0 || !this.model.isPlausibleCategoryScrape(cat, rows)) {
        // Fallback without timestamp bound (screenGrid dedupes cells by x/y; window_pop clears on close)
        rows = this.model.scrapeMarketCategoryPrices(cat, 0);
        if (!this.model.isPlausibleCategoryScrape(cat, rows)) {
          await this.leavePriceListToMarketTop(token);
          return this.endRun(token, false, `第 ${cat + 1} 類價目表未能完整核對，已安全退出同步（保留已完成 ${catsDone} 類，絕不寫入錯列數據）`);
        }
      }
      this.ingestRowsToModel(rows, pid, this.dateText());
      for (const r of rows) collected.set(r.goodsId, r);
      catsDone++;
      this.progress = Math.round((catsDone / 10) * 100);
      this.note = `已讀取 ${catsDone}/10 類 · 累計 ${collected.size} 種商品`;
      this.stateCache = null;
      await sleep(120);
    }

    await this.leavePriceListToMarketTop(token);
    this.progress = 100;
    const ok = catsDone === 10 && this.alive(token);
    return this.endRun(token, ok, `已同步本港全部 10 類 · ${collected.size} 種商品行情（來自內核物價屏顯原值）`);
  }

  private ingestRowsToModel(rows: Array<{ goodsId: number; name: string; buyPrice: number | null; sellPrice: number | null }>, portId: number, dateText: string): void {
    this.model.ingestSyncedMarketPrices(portId, rows, dateText || this.dateText());
  }

  private async leavePriceListToMarketTop(token: number): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!this.alive(token)) return;
      if (!this.ml()?.priceListLive) break;
      await this.input.tapKey(Key.ESC, 70);
      const left = await this.waitUntil(() => !this.ml()?.priceListLive, 3500, token);
      if (left) break;
    }
    // Wait passively for market 4-item top menu redraw (NEVER send ESC here)
    await this.waitUntil(() => this.isMarketTopMenuNow() || this.snap(60).waitState.boxWaiting, 5000, token);
  }

  /**
   * One-key cart purchase from market buy grid (real keys through 4AEA quote -> 476D ship list -> 592A qty).
   * For each item: finds the live grid cell whose kernel goodsType == goodsId; drives quote Yes (index 0), picks a
   * ship list row with positive free capacity (cycling to another ship if kernel silently re-opens the list via
   * 45B0), reads 592A live max and types min(qty, max) via tapNumpadKey. Stops cleanly on refusal boxes with
   * partial report. Returns to buy goods grid at the end.
   */
  async buyCart(items: Array<{ goodsId: number; qty: number }>): Promise<boolean> {
    if (this.phase === 'running') return false;
    const cleanItems = items
      .map((it) => ({ goodsId: Math.floor(it.goodsId), qty: Math.max(0, Math.floor(it.qty)) }))
      .filter((it) => it.goodsId >= 0 && it.goodsId < 46 && it.qty > 0);
    if (cleanItems.length === 0) return false;

    const token = this.beginRun('buyCart', '準備一鍵採購…');
    if (token === null) return false;

    // Ensure on buy goods grid
    if (!this.ml()?.buyGridLive) {
      if (!this.isMarketTopMenuNow()) {
        const back = await this.stepBackToMarketTop4(token);
        if (!back || !this.alive(token)) return this.endRun(token, false, '未能回到市集主菜單，採購未開始');
      }
      const okOpen = await this.enterBuyGridFromTop(token);
      if (!okOpen || !this.alive(token)) return this.endRun(token, false, '未能進入買進商品列表，採購未開始');
    }

    let doneGoods = 0;
    for (let i = 0; i < cleanItems.length; i++) {
      if (!this.alive(token)) break;
      const item = cleanItems[i];
      this.progress = Math.round((i / cleanItems.length) * 100);
      const gName = goodsNameOfficial(item.goodsId);
      this.note = `採購 (${i + 1}/${cleanItems.length})：${gName} ×${item.qty}…`;
      this.stateCache = null;

      // Make sure we are on 4D34 goods grid before starting this item
      if (!this.ml()?.buyGridLive) {
        const backGrid = await this.recoverToBuyGrid(token);
        if (!backGrid || !this.alive(token)) {
          this.results.push({ goodsId: item.goodsId, name: gName, requested: item.qty, done: 0, note: '未能回到商品列表，後續項目停止' });
          break;
        }
      }

      const buyRows = this.ml()?.buyRows || [];
      const rowMatch = buyRows.find((r) => r.goodsType === item.goodsId);
      if (!rowMatch) {
        this.results.push({ goodsId: item.goodsId, name: gName, requested: item.qty, done: 0, note: '本港未販售此商品' });
        continue;
      }

      const money0 = this.money();
      const held0 = this.model.readHeldGoodsTotals().get(item.goodsId) || 0;
      const itemRes: TradeItemResult = { goodsId: item.goodsId, name: gName, requested: item.qty, done: 0, note: '' };
      this.results.push(itemRes);

      await this.input.selectGridCell(rowMatch.index);
      if (!this.alive(token)) break;

      const triedShipAbs = new Set<number>();
      let sawDownstream = false;
      const tStart = Date.now();
      while (this.alive(token) && Date.now() - tStart < 42000) {
        const m = this.ml();
        const s = this.snap(70);
        if (!m) { await sleep(100); continue; }

        if (!m.buyGridLive) sawDownstream = true;
        // Done when we left goods grid into purchase sub-flow (or refusal) and are back on clean goods grid
        if (sawDownstream && m.buyGridLive && !m.quoteLive && !m.buyShipListLive && !m.buyQtyNumpadLive && !m.taxBoxLive && !m.flavorBoxLive && !s.waitState.boxWaiting && !this.input.isNumpadActiveNowPublic()) {
          break;
        }

        if (m.taxBoxLive || m.flavorBoxLive) {
          await this.input.dismissBoxMouseOnly(() => { const mm = this.ml(); return !!(mm && (mm.taxBoxLive || mm.flavorBoxLive)) || (this.snap(60).waitState.boxWaiting && !this.snap(60).yesNoPrompt && !(mm && mm.quoteLive)); });
          await sleep(220);
          continue;
        }

        if (m.quoteLive) {
          sawDownstream = true;
          if (m.quoteGoodsId !== null && m.quoteGoodsId !== item.goodsId) {
            await this.runDeclineQuoteInner(token);
            itemRes.note = '報價商品不一致，已安全放棄';
            await sleep(250);
            continue;
          }
          this.note = `採購 ${gName}：確認內核報價…`;
          this.stateCache = null;
          await this.input.selectMenuItem(0, 2);
          await sleep(220);
          continue;
        }

        if (m.buyShipListLive && this.input.isListLoopActiveNow()) {
          sawDownstream = true;
          const lp = s.listPicker;
          const candidates: Array<{ abs: number; freeCap: number }> = [];
          if (lp && lp.rows.length > 0) {
            for (const r of lp.rows) {
              const mm = r.text.match(/(\d+)\s*$/);
              const fc = mm ? Number(mm[1]) : 0;
              candidates.push({ abs: r.absIndex, freeCap: fc });
            }
          }
          if (candidates.length === 0) {
            const liveTot = this.dgU16(0xbcd2);
            const pageS = this.dgU16(0x10b0 + 10 * this.dgU16(0xbd94));
            for (let k = 0; k < Math.min(6, Math.max(1, liveTot)); k++) {
              candidates.push({ abs: Math.min(Math.max(0, liveTot - 1), pageS + k), freeCap: 0 });
            }
          }
          const untried = candidates.filter((c) => !triedShipAbs.has(c.abs));
          if (untried.length === 0) {
            this.note = `採購 ${gName}：沒有可容納的船艙（已嘗試 ${triedShipAbs.size} 艘）`;
            this.stateCache = null;
            await this.escOnceIfStill(() => !!(this.ml()?.buyShipListLive && this.input.isListLoopActiveNow()), token, 3500);
            if (!itemRes.note) itemRes.note = '船艙不足';
            await sleep(250);
            continue;
          }
          untried.sort((a, b) => {
            const aFit = a.freeCap >= item.qty ? 1 : 0, bFit = b.freeCap >= item.qty ? 1 : 0;
            if (aFit !== bFit) return bFit - aFit;
            return b.freeCap - a.freeCap;
          });
          const pick = untried[0];
          triedShipAbs.add(pick.abs);
          this.note = `採購 ${gName}：選擇第 ${pick.abs + 1} 艘船裝船…`;
          this.stateCache = null;
          await this.input.selectListItem(pick.abs);
          await this.waitUntil(() => {
            if (!this.alive(token)) return true;
            const mm = this.ml();
            return !!(mm && (mm.buyQtyNumpadLive || mm.buyGridLive || (mm.buyShipListLive && this.input.isListLoopActiveNow())));
          }, 4500, token);
          await sleep(380);
          continue;
        }

        if (m.buyQtyNumpadLive && this.input.isNumpadActiveNowPublic()) {
          sawDownstream = true;
          let maxQ = -1;
          const range = this.obs?.readNumberPadRange() ?? null;
          if (range) maxQ = range.max;
          else if (this.obs) {
            const b4 = this.obs.readDgroup(0xbaf2, 4);
            if (b4.length === 4) maxQ = (b4[0] | (b4[1] << 8) | (b4[2] << 16) | (b4[3] << 24)) >>> 0;
          }
          if (maxQ < 0) { await sleep(120); continue; }
          const want = Math.max(0, Math.min(item.qty, maxQ));
          this.note = `採購 ${gName}：輸入數量 ${want}（內核上限 ${maxQ}）…`;
          this.stateCache = null;
          if (want <= 0 && !itemRes.note) itemRes.note = '金幣或艙位不足（內核上限 0）';
          await this.input.numpadFillAndConfirm(want, () => this.alive(token) && !!this.ml()?.buyQtyNumpadLive);
          await this.waitUntil(() => !this.input.isNumpadActiveNowPublic(), 6000, token);
          await sleep(260);
          continue;
        }

        if (s.waitState.boxWaiting && !m.taxBoxLive && !m.flavorBoxLive && !m.quoteLive) {
          sawDownstream = true;
          const snippet = s.dialogue.lines.slice(-2).join(' ').slice(0, 32);
          await this.input.dismissBoxMouseOnly(() => { const mm = this.ml(); return !!(mm && (mm.taxBoxLive || mm.flavorBoxLive)) || (this.snap(60).waitState.boxWaiting && !this.snap(60).yesNoPrompt && !(mm && mm.quoteLive)); });
          await sleep(320);
          if (!itemRes.note) itemRes.note = snippet || '內核拒絕本次購買';
          continue;
        }

        await sleep(90);
      }

      const money1 = this.money();
      const held1 = this.model.readHeldGoodsTotals().get(item.goodsId) || 0;
      itemRes.done = Math.max(0, held1 - held0);
      itemRes.requested = item.qty;
      const spent = Math.max(0, money0 - money1);
      if (itemRes.done > 0) {
        doneGoods++;
        itemRes.note = `成交 ${itemRes.done} 件，實付 ${spent.toLocaleString('en-US')} 金幣`;
      } else if (!itemRes.note) {
        itemRes.note = '未完成成交（金幣、艙位或超時）';
      }
      this.results = this.results.slice();
      this.stateCache = null;
    }

    // End on buy goods grid if possible (recover passively / via bounded steps; never blind keys)
    if (this.alive(token) && !this.ml()?.buyGridLive) {
      await this.recoverToBuyGrid(token);
    }
    const totalDone = this.results.reduce((acc, r) => acc + r.done, 0);
    return this.endRun(token, totalDone > 0 || this.results.every((r) => r.done >= 0), `一鍵採購結束：共成交 ${totalDone} 件商品`);
  }

  private async recoverToBuyGrid(token: number): Promise<boolean> {
    if (this.ml()?.buyGridLive) return true;
    // If on buy ship list -> one ESC back to 4AEA grid; if on ship sell list etc. -> stepBackToMarketTop4 then enterBuy
    for (let i = 0; i < 8 && this.alive(token); i++) {
      const m = this.ml();
      if (m?.buyGridLive) return true;
      if (m?.quoteLive) { await this.runDeclineQuoteInner(token); continue; }
      if (m && (m.buyQtyNumpadLive || m.haggleNumpadLive) && this.input.isNumpadActiveNowPublic()) {
        await this.input.numpadZeroExit();
        await this.waitUntil(() => !this.input.isNumpadActiveNowPublic(), 5000, token);
        continue;
      }
      if (m?.buyShipListLive) {
        await this.escOnceIfStill(() => !!this.ml()?.buyShipListLive, token, 3000);
        continue;
      }
      if (this.snap(60).waitState.boxWaiting) {
        await this.input.dismissBoxMouseOnly(() => { const mm = this.ml(); return !!(mm && (mm.taxBoxLive || mm.flavorBoxLive)) || (this.snap(60).waitState.boxWaiting && !this.snap(60).yesNoPrompt && !(mm && mm.quoteLive)); });
        await sleep(350);
        continue;
      }
      break;
    }
    if (this.ml()?.buyGridLive) return true;
    const backTop = await this.stepBackToMarketTop4(token);
    return !!(backTop && this.alive(token) && await this.enterBuyGridFromTop(token));
  }

  /**
   * Batch sell specified goods across ships (or all held trade goods if plan covers them) via real keys:
   * market 賣出 -> outer ship list_menu (slot 2, '1FD9:5050') -> per-ship 4F5A goods grid ('1FD9:5029') -> 592A ('1FD9:50A2').
   * qty omitted => sell kernel max (all held on that ship). Returns to market 4-item menu with ONE ESC per open list.
   */
  async sellGoodsPlan(plan: Array<{ goodsId: number; qty?: number }>): Promise<boolean> {
    if (this.phase === 'running') return false;
    const wantByGoods = new Map<number, number | undefined>();
    for (const p of plan) {
      const g = Math.floor(p.goodsId);
      if (g < 0 || g >= 46) continue;
      wantByGoods.set(g, p.qty === undefined ? undefined : Math.max(0, Math.floor(p.qty)));
    }
    const activeGoods = Array.from(wantByGoods.keys()).filter((g) => wantByGoods.get(g) !== 0);
    if (activeGoods.length === 0) return false;

    const token = this.beginRun('sellBatch', '準備批次賣出…');
    if (token === null) return false;

    // If starting on a specific ship's sell goods grid, step out once to sell ship list for deterministic outer loop
    if (this.ml()?.sellGoodsGridLive && !this.ml()?.sellShipListLive) {
      await this.escOnceIfStill(() => !!this.ml()?.sellGoodsGridLive, token, 3500);
      await this.waitUntil(() => !!(this.ml()?.sellShipListLive || this.isMarketTopMenuNow()), 4000, token);
    }
    // Navigate to sell ship list
    if (!this.ml()?.sellShipListLive) {
      if (!this.isMarketTopMenuNow()) {
        const back = await this.stepBackToMarketTop4(token);
        if (!back || !this.alive(token)) return this.endRun(token, false, '未能回到市集主菜單，賣出未開始');
      }
      const okS = await this.enterSellShipListFromTop(token);
      if (!okS || !this.alive(token)) {
        // Maybe nothing to sell -> kernel showed box
        if (this.snap(60).waitState.boxWaiting) await this.input.dismissBoxMouseOnly(() => { const mm = this.ml(); return !!(mm && (mm.taxBoxLive || mm.flavorBoxLive)) || (this.snap(60).waitState.boxWaiting && !this.snap(60).yesNoPrompt && !(mm && mm.quoteLive)); });
        return this.endRun(token, false, '目前沒有可賣出的商品（或賣出未開啟）');
      }
    }

    const moneyStart = this.money();
    const soldByGoods = new Map<number, number>();
    const totalShips = this.dgU16(0xbcd2); // live list_menu total items in kernel RAM (no snapshot cache dependency)

    for (let shipAbs = 0; shipAbs < totalShips && this.alive(token); shipAbs++) {
      const listReady = await this.waitUntil(() => !!(this.ml()?.sellShipListLive && this.input.isListLoopActiveNow()), 5000, token);
      if (!listReady || !this.alive(token)) break;
      const liveTotal = this.dgU16(0xbcd2);
      if (liveTotal > 0 && shipAbs >= liveTotal) break;
      if (!activeGoods.some((g) => (wantByGoods.get(g) ?? 1) > 0)) break;

      this.note = `賣出：檢查第 ${shipAbs + 1}/${Math.max(1, liveTotal || totalShips)} 艘船…`;
      this.stateCache = null;
      await this.input.selectListItem(shipAbs);
      if (!this.alive(token)) break;

      await this.waitUntil(() => {
        const m = this.ml();
        return !!(m && (m.sellGoodsGridLive || m.sellShipListLive)) || this.snap(60).waitState.boxWaiting;
      }, 7000, token);
      await sleep(250);

      let innerGuard = 0;
      while (this.alive(token) && innerGuard < 24) {
        innerGuard++;
        const m = this.ml();
        if (this.snap(60).waitState.boxWaiting && !m?.sellGoodsGridLive && !m?.sellShipListLive) {
          await this.input.dismissBoxMouseOnly(() => { const mm = this.ml(); return !!(mm && (mm.taxBoxLive || mm.flavorBoxLive)) || (this.snap(60).waitState.boxWaiting && !this.snap(60).yesNoPrompt && !(mm && mm.quoteLive)); });
          await sleep(350);
          continue;
        }
        if (m?.sellShipListLive) break; // ship cargo emptied -> kernel returned to ship list itself
        if (!m?.sellGoodsGridLive) {
          // Maybe transitional; wait a bit
          const okGrid = await this.waitUntil(() => !!(this.ml()?.sellGoodsGridLive || this.ml()?.sellShipListLive), 2500, token);
          if (!okGrid || this.ml()?.sellShipListLive) break;
          continue;
        }
        await this.waitUntil(() => (this.snap(50).gridPicker?.cells.length ?? 0) > 0, 2000, token);
        const s = this.snap(50);
        let cells = (s.gridPicker && s.gridPicker.cells.length > 0) ? s.gridPicker.cells : [];
        const inPlan = (cid: number | undefined): boolean => {
          if (cid === undefined || !wantByGoods.has(cid)) return false;
          const w = wantByGoods.get(cid);
          return w === undefined || w > 0;
        };
        let targetCell = cells.find((c) => inPlan(c.goodsId));
        if (!targetCell) {
          await sleep(350);
          cells = this.snap(50).gridPicker?.cells ?? [];
          targetCell = cells.find((c) => inPlan(c.goodsId));
          if (!targetCell) break;
        }
        const gId = targetCell.goodsId!;
        const wq = wantByGoods.get(gId);
        const soldActual = await this.sellOneGridCell(targetCell.index, gId, wq, token, soldByGoods);
        if (wq !== undefined && soldActual > 0) {
          wantByGoods.set(gId, Math.max(0, wq - soldActual));
        }
        if (soldActual <= 0) break; // nothing sold for this good here; move on instead of spinning on same cell
      }

      // Exit ship's 4F5A goods grid with ONE bounded ESC back to ship list (never extra ESC)
      if (this.alive(token) && this.ml()?.sellGoodsGridLive) {
        await this.escOnceIfStill(() => !!this.ml()?.sellGoodsGridLive, token, 3500);
        await this.waitUntil(() => !!(this.ml()?.sellShipListLive || this.isMarketTopMenuNow()), 4000, token);
      }
    }

    // Exit sell ship list back to market 4-item menu if still open
    if (this.alive(token) && this.ml()?.sellShipListLive) {
      await this.escOnceIfStill(() => !!this.ml()?.sellShipListLive, token, 3500);
    }
    this.progress = 100;
    const moneyEnd = this.money();
    const earned = Math.max(0, moneyEnd - moneyStart);
    let totalSold = 0;
    for (const v of soldByGoods.values()) totalSold += v;
    const ok = totalSold > 0 || earned > 0;
    return this.endRun(token, ok, ok ? `賣出完成：共售出 ${totalSold} 件，金幣增加 ${earned.toLocaleString('en-US')}` : '本次未賣出任何商品');
  }

  /** Helper for sellGoodsPlan single item attempt; returns ACTUAL quantity sold (held count delta) and records into results. */
  private async sellOneGridCell(cellIndex: number, goodsId: number, wantQty: number | undefined, token: number, soldByGoods: Map<number, number>): Promise<number> {
    const heldBefore = this.model.readHeldGoodsTotals().get(goodsId) || 0;
    const moneyBefore = this.money();
    await this.input.selectGridCell(cellIndex);
    if (!this.alive(token)) return 0;
    const opened = await this.waitUntil(() => !!(this.ml()?.sellQtyNumpadLive && this.input.isNumpadActiveNowPublic()), 6000, token);
    if (!opened) return 0;
    const range = this.obs?.readNumberPadRange() ?? null;
    const maxQ = range ? range.max : 0;
    const want = wantQty === undefined ? maxQ : Math.max(0, Math.min(wantQty, maxQ));
    this.note = `賣出 ${goodsNameOfficial(goodsId)} ×${want}…`;
    this.stateCache = null;
    if (want <= 0) {
      await this.input.numpadZeroExit();
    } else {
      await this.input.numpadFillAndConfirm(want, () => this.alive(token) && !!this.ml()?.sellQtyNumpadLive);
    }
    await this.waitUntil(() => !this.input.isNumpadActiveNowPublic(), 6000, token);
    await this.waitUntil(() => !!(this.ml()?.sellGoodsGridLive || this.ml()?.sellShipListLive), 5000, token);
    await sleep(320);
    const heldAfter = this.model.readHeldGoodsTotals().get(goodsId) || 0;
    const soldActual = Math.max(0, heldBefore - heldAfter);
    const earned = Math.max(0, this.money() - moneyBefore);
    soldByGoods.set(goodsId, (soldByGoods.get(goodsId) || 0) + soldActual);
    this.results.push({
      goodsId, name: goodsNameOfficial(goodsId),
      requested: wantQty === undefined ? soldActual : Math.min(wantQty, maxQ),
      done: soldActual,
      note: soldActual > 0 ? `回款 +${earned.toLocaleString('en-US')} 金幣` : '該船未成交此貨',
    });
    this.results = this.results.slice();
    this.stateCache = null;
    return soldActual;
  }
}
