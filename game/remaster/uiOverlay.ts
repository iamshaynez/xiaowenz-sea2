/**
 * 1280x720 crisp 2x UI overlay renderer for the remaster presentation layer.
 * Renders purely from ModelSnapshot — zero game rules or writes live here.
 *
 * Includes:
 *  - Title screen, Facility command menu, Dialogue & transparent cutout portrait
 *  - Lisbon Town HUD: Top status bar, Right-side Quick-Nav (Auto-Walk) + Info Drawer
 *    button + compact F1-F4 keys, Bottom-left door/route hint, Bottom-right minimap
 *  - Full-Screen Read-Only Info Drawer (Tab): 艦隊 / 人物 / 港口
 */
import { Key } from '../kernel/boot';
import { resolvePortraitAsset } from './assets';
import type { ActiveRoute } from './autoWalk';
import type { InputGate } from './inputGate';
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
  onCancelAutoWalk: () => void;
  onUseDosNameGrid?: (allow: boolean) => void;
  onToggleTouchPad?: () => void;
  sampleWind?: (wx: number, wy: number) => WindSample;
}

// Preferred practical order for town Quick-Nav grid
const DOOR_ORDER = [3, 0, 1, 2, 4, 8, 6, 9, 10, 5, 7, 11];

// Visual landmark hotspot coordinates (%) mapped onto the shared Renaissance oil town panorama template
const TOWN_HOTSPOTS: Record<number, { leftPct: number; topPct: number; label?: string }> = {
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

function portraitUrl(
  id: number,
  dialogueText?: string,
  isActiveSpeaker = false,
): { src: string; isDos: boolean; isOil: boolean } {
  return resolvePortraitAsset(id, 'hd', dialogueText, isActiveSpeaker);
}

function formatMoney(n: number): string {
  return n.toLocaleString('en-US');
}

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export class UIOverlay {
  private root: HTMLElement;
  private input: InputGate;
  private cb: OverlayCallbacks;
  private readonly portraitMode = 'hd' as const;

  private drawerOpen = false;
  private drawerTab: DrawerTab = 'fleet';
  private drawerEl: HTMLElement | null = null;

  private controlStrip: HTMLElement;
  private padBtn: HTMLButtonElement;
  private healthDot: HTMLElement;
  private healthText: HTMLElement;
  private fameExpanded = false;

  private contentEl: HTMLElement;
  private bootBanner: HTMLElement;
  private bootSubEl: HTMLElement;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private bootCompleted = false;
  private lastKey = '';
  private lastDrawerKey = '';
  private blinkFrame = 0;

  constructor(root: HTMLElement, controlHost: HTMLElement, input: InputGate, cb: OverlayCallbacks) {
    this.root = root;
    this.input = input;
    this.cb = cb;

    this.contentEl = document.createElement('div');
    this.contentEl.style.position = 'absolute';
    this.contentEl.style.inset = '0';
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

    // Compact top-right control strip (touchpad toggle + kernel health)
    this.controlStrip = controlHost;
    this.controlStrip.innerHTML = '';

    const brand = document.createElement('span');
    brand.className = 'ctrl-brand';
    brand.textContent = '大航海時代 II';
    this.controlStrip.appendChild(brand);

    this.padBtn = document.createElement('button');
    this.padBtn.className = 'ctrl-btn';
    this.padBtn.textContent = '手柄';
    this.padBtn.title = '顯示 / 隱藏虛擬手柄與數字鍵盤';
    this.padBtn.onclick = () => {
      this.cb.onToggleTouchPad?.();
    };
    this.controlStrip.appendChild(this.padBtn);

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
    // Boot curtain stays visible until auto-boot lands on the Title / gameplay screen
  }

  setBootCompleted(done: boolean): void {
    this.bootCompleted = done;
    this.bootBanner.classList.toggle('done', done);
  }

  setBootMessage(msg: string): void {
    if (this.bootSubEl && this.bootSubEl.textContent !== msg) {
      this.bootSubEl.textContent = msg;
    }
  }

  setTouchPadActive(active: boolean): void {
    this.padBtn.classList.toggle('active', active);
  }

  isDrawerOpen(): boolean {
    return this.drawerOpen;
  }

  toggleDrawer(tab?: DrawerTab): boolean {
    if (tab) {
      if (this.drawerOpen && this.drawerTab === tab) this.drawerOpen = false;
      else { this.drawerOpen = true; this.drawerTab = tab; }
    } else {
      this.drawerOpen = !this.drawerOpen;
    }
    this.lastDrawerKey = '';
    if (!this.drawerOpen && this.drawerEl) {
      this.drawerEl.remove();
      this.drawerEl = null;
    }
    return true;
  }

  setDrawerTab(tab: DrawerTab): void {
    this.drawerTab = tab;
    this.lastDrawerKey = '';
  }

  getMinimapCanvas(): HTMLCanvasElement | null {
    return this.minimapCanvas;
  }

  render(snap: ModelSnapshot, timeSec: number, route: ActiveRoute | null, dosVisible = false): void {
    this.bootBanner.classList.toggle('done', this.bootCompleted);

    const blink = Math.floor(timeSec * 3) & 1;
    const lostErr = snap.lost > 0;
    this.healthDot.className = 'health-dot' + (lostErr ? ' err' : !snap.armed ? ' warn' : '');
    const scLabel = snap.scene || 'boot';
    this.healthText.textContent = lostErr ? `${scLabel} lost:${snap.lost}` : `${scLabel} · lost:0`;

    this.root.style.setProperty('--azulejo', cultureAccentColor(snap.hud.cultureRegion));

    // Render full-screen Read-Only Info Drawer (independent of scene coverage!)
    this.renderInfoDrawer(snap);

    if (dosVisible) {
      if (this.lastKey !== 'hidden') {
        this.contentEl.innerHTML = '';
        this.minimapCanvas = null;
        this.lastKey = 'hidden';
      }
      return;
    }
    if (!snap.covered) {
      // During transient frames, hold the last rendered Remaster UI under the transition veil (ZERO flicker!)
      return;
    }

    const isTown = (snap.scene === 'port' || snap.scene === 'command_menu' || snap.scene === 'system_menu')
      && snap.hud.portIndex < 130 && !!snap.town;
    const isTownMenu = isTown && (snap.scene === 'command_menu' || snap.scene === 'system_menu');
    const isSea = !!snap.sea && snap.hud.portIndex === 0xff
      && (snap.scene === 'sea' || snap.scene === 'command_menu' || snap.scene === 'fleet_menu');
    const isBattle = !!snap.battle && snap.scene === 'battle';
    const isDuel = !!snap.duel && snap.scene === 'duel';
    const renderKey = JSON.stringify({
      scene: snap.scene,
      town: isTown ? [
        snap.hud.portIndex,
        snap.town!.nearDoor?.doorId ?? -1,
        snap.town!.playerX, snap.town!.playerY,
        snap.town!.doors.map((d) => [d.doorId, d.isOpen, d.isSecretHour]),
        snap.economy ? [snap.economy.commercialValue, snap.economy.commercialInvest, snap.economy.industrialValue, snap.economy.industrialInvest, snap.economy.avgPricePct, snap.economy.ownerNation] : null,
        route ? [route.label, route.path.length, route.door?.doorId ?? -1] : null,
      ] : null,
      sea: isSea ? [
        snap.sea!.playerX, snap.sea!.playerY,
        snap.sea!.heading, snap.sea!.autoSail, snap.sea!.destPicked,
        snap.sea!.speedKnots, snap.sea!.daysAtSea, snap.sea!.supplyDaysEst,
        snap.sea!.shipCount, snap.sea!.totalCrew, snap.sea!.totalWater, snap.sea!.totalFood,
        snap.sea!.totalLumber, snap.sea!.totalShot,
        snap.sea!.npcFleets.length,
        snap.sea!.nearbyPorts.some((p) => Math.hypot(p.x - snap.sea!.playerX, p.y - snap.sea!.playerY) <= 5),
      ] : null,
      battle: isBattle ? [
        snap.battle!.activeSide, snap.battle!.activeShipPtr,
        snap.battle!.selectingGrid, snap.battle!.promptText,
        snap.battle!.fleets.map((f) => [f.isEnemy, f.aliveCount, f.totalCrew]),
      ] : null,
      duel: isDuel ? [
        snap.duel!.playerName, snap.duel!.enemyName,
        snap.duel!.playerWeapon, snap.duel!.playerArmor,
        snap.duel!.enemyWeapon, snap.duel!.enemyArmor,
        snap.duel!.playerHp, snap.duel!.enemyHp,
        snap.duel!.lastDmgPlayer, snap.duel!.lastDmgEnemy,
        snap.duel!.isPlayerAttacking, snap.duel!.finished,
        snap.duel!.logLines,
      ] : null,
      hud: [snap.hud.year, snap.hud.month, snap.hud.day, snap.hud.timeText, snap.hud.money, snap.hud.heroName, snap.hud.fameAdv, snap.hud.famePir, snap.hud.fameTrd, snap.hud.portName, snap.hud.cultureRegion],
      fameExp: this.fameExpanded,
      menu: [snap.menu.open, snap.menu.cursor, snap.menu.disabledMask, snap.menu.items],
      sl: snap.saveLoad ? [snap.saveLoad.mode, snap.saveLoad.stage, snap.saveLoad.ready, snap.saveLoad.cursor, snap.saveLoad.slots.map((s) => [s.empty, s.dateText, s.portName, s.heroName, s.money])] : null,
      ng: snap.newGame ? [snap.newGame.stage, snap.newGame.ready, snap.newGame.cursor, snap.newGame.selectedHero, snap.newGame.allowDosNameGrid, snap.newGame.heroes.map((h) => h.name)] : null,
      dlg: [snap.dialogue.open, snap.dialogue.lines, snap.dialogue.waiting],
      p: [snap.portraits.left?.id, snap.portraits.right?.id, snap.activeSpeakerSlot],
      blink,
    });
    if (renderKey === this.lastKey) return;
    this.lastKey = renderKey;
    this.blinkFrame = blink;

    this.contentEl.innerHTML = '';
    this.minimapCanvas = null;

    if (snap.saveLoad) {
      this.contentEl.appendChild(this.buildSaveLoadScreen(snap));
      return;
    }

    if (snap.newGame) {
      this.contentEl.appendChild(this.buildNewGameScreen(snap));
      return;
    }

    if (snap.scene === 'title') {
      this.contentEl.appendChild(this.buildTitleScreen(snap));
      return;
    }

    if (snap.hud.initialized) {
      this.contentEl.appendChild(this.buildTopHud(snap));
    }

    if (isTown) {
      if (!isTownMenu) {
        this.contentEl.appendChild(this.buildTownHubPins(snap, route));
        if (snap.economy) {
          this.contentEl.appendChild(this.buildTownEcoCard(snap));
        }
      } else if (snap.menu.open && snap.menu.items.length > 0) {
        this.contentEl.appendChild(this.buildFacilityMenu(snap));
      }
      this.contentEl.appendChild(this.buildTownRail(snap));
      this.contentEl.appendChild(this.buildTownHint(snap, route));
      return;
    }

    if (isSea && snap.sea) {
      this.contentEl.appendChild(this.buildSeaHud(snap));
      if (snap.menu.open && snap.menu.items.length > 0) {
        this.contentEl.appendChild(this.buildFacilityMenu(snap));
      }
      this.contentEl.appendChild(this.buildSeaCompass(snap));
      return;
    }

    if (isBattle && snap.battle) {
      this.contentEl.appendChild(this.buildBattleHud(snap));
      if (snap.menu.open && snap.menu.count <= 20 && snap.menu.items.length > 0) {
        this.contentEl.appendChild(this.buildFacilityMenu(snap));
      }
      this.contentEl.appendChild(this.buildBattlePrompt(snap));
      return;
    }

    if (isDuel && snap.duel) {
      this.contentEl.appendChild(this.buildDuelHud(snap));
      this.contentEl.appendChild(this.buildDuelFooter(snap));
      return;
    }

    if (snap.scene !== 'story' && snap.scene !== 'encounter' && snap.scene !== 'game_over') {
      const hdr = document.createElement('div');
      hdr.id = 'facility-header';
      hdr.className = 'brass-panel';
      hdr.innerHTML = `<span class="fac-title">${escHtml(facilityLabel(snap.scene))}</span><span class="fac-sub">${escHtml(snap.hud.portName || '')}</span>`;
      this.contentEl.appendChild(hdr);

      if (snap.menu.open && snap.menu.items.length > 0) {
        this.contentEl.appendChild(this.buildFacilityMenu(snap));
      }
    } else if (snap.menu.open && snap.menu.items.length > 0) {
      this.contentEl.appendChild(this.buildFacilityMenu(snap));
    }

    if (snap.dialogue.lines.length > 0 || snap.portraits.left || snap.portraits.right) {
      this.contentEl.appendChild(this.buildDialoguePanel(snap));
    }
  }

  private renderInfoDrawer(snap: ModelSnapshot): void {
    if (!this.drawerOpen) {
      if (this.drawerEl) { this.drawerEl.remove(); this.drawerEl = null; }
      return;
    }
    const key = JSON.stringify({
      tab: this.drawerTab,
      pm: this.portraitMode,
      hud: [snap.hud.portName, snap.hud.timeText, snap.hud.money, snap.hud.fame],
      eco: snap.economy,
      fleet: snap.fleet,
      party: snap.party,
      doors: snap.town?.doors.map((d) => [d.doorId, d.isOpen]),
    });
    if (key === this.lastDrawerKey && this.drawerEl) return;
    this.lastDrawerKey = key;

    if (!this.drawerEl) {
      this.drawerEl = document.createElement('div');
      this.drawerEl.id = 'info-drawer-backdrop';
      this.drawerEl.onclick = (e) => {
        if (e.target === this.drawerEl) this.toggleDrawer();
      };
      // Mount on #stage (sibling of #ui-layer / #control-strip) so it covers #control-strip and isn't clipped in Split View
      (this.controlStrip.parentElement ?? this.root).appendChild(this.drawerEl);
    }

    const panel = document.createElement('div');
    panel.id = 'info-drawer';
    panel.className = 'brass-panel';

    // Header + tabs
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

    // Body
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
      navCard.innerHTML = `<div class="info-card-head"><span class="info-card-title">城內設施快速導覽</span><span class="info-card-meta">點擊直達</span></div>`;
      const doorList = document.createElement('div');
      doorList.className = 'port-door-list';
      const sortedDoors = this.sortDoors(snap.town?.doors ?? []);
      for (const d of sortedDoors) {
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
    const scrollHint = this.drawerTab === 'party' && snap.party.length > 4
      ? ` · 向下捲動檢視全部 ${snap.party.length} 人`
      : '';
    note.innerHTML = `<span>唯讀情報總覽（不修改原版邏輯與存檔） · 變更編制或交易請透過原版選單操作${scrollHint}</span><span>${escHtml(snap.hud.year + '年' + snap.hud.month + '月' + snap.hud.day + '日 ' + snap.hud.timeText)} · 金幣 ${formatMoney(snap.hud.money)}</span>`;
    panel.appendChild(note);

    this.drawerEl.innerHTML = '';
    this.drawerEl.appendChild(panel);
  }

  private sortDoors(doors: TownDoor[]): TownDoor[] {
    return [...doors].sort((a, b) => DOOR_ORDER.indexOf(a.doorId) - DOOR_ORDER.indexOf(b.doorId));
  }

  private buildTopHud(snap: ModelSnapshot): HTMLElement {
    const h = snap.hud;
    const bar = document.createElement('div');
    bar.id = 'top-hud';
    bar.className = 'brass-panel';
    const culture = h.portIndex === 0xff ? '海域' : (h.areaName || CULTURE_NAMES[h.cultureRegion] || '歐洲');
    bar.innerHTML = [
      `<div class="hud-item hud-date"><span class="hud-label">日期</span><span class="hud-value">${h.year}/${h.month}/${h.day} ${h.timeText}</span></div>`,
      `<div class="hud-sep"></div>`,
      `<div class="hud-item"><span class="culture-chip">${culture}</span><span class="hud-value">${escHtml(h.portName || '—')}</span></div>`,
      `<div class="hud-sep"></div>`,
      `<div class="hud-item hud-hero"><span class="hud-label">提督</span><span class="hud-value">${escHtml(h.heroName || `#${h.heroIndex + 1}`)}</span></div>`,
      `<div class="hud-sep"></div>`,
      `<div class="hud-item"><span class="hud-label">金幣</span><span class="hud-value">${formatMoney(h.money)}</span></div>`,
      `<div class="hud-sep"></div>`,
    ].join('');

    const fameItem = document.createElement('button');
    fameItem.className = 'hud-item hud-fame-btn';
    fameItem.title = `冒險 ${h.fameAdv} · 海盜 ${h.famePir} · 交易 ${h.fameTrd}（點擊展開）`;
    fameItem.innerHTML = `<span class="hud-label">聲望</span><span class="hud-value">${h.fame}</span><span class="hud-fame-caret">${this.fameExpanded ? '▴' : '▾'}</span>`;
    fameItem.onclick = () => {
      this.fameExpanded = !this.fameExpanded;
      this.lastKey = '';
    };
    bar.appendChild(fameItem);

    if (this.fameExpanded) {
      const pop = document.createElement('div');
      pop.className = 'fame-popover brass-panel';
      pop.innerHTML = `<span>冒險 <strong>${h.fameAdv}</strong></span><span>海盜 <strong>${h.famePir}</strong></span><span>交易 <strong>${h.fameTrd}</strong></span>`;
      bar.appendChild(pop);
    }
    return bar;
  }

  /** Always-visible compact port economy card matching original 1994 right-side panel. */
  private buildTownEcoCard(snap: ModelSnapshot): HTMLElement {
    const eco = snap.economy!;
    const card = document.createElement('button');
    card.id = 'town-eco-card';
    card.className = 'brass-panel';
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
  }

  private buildSaveLoadScreen(snap: ModelSnapshot): HTMLElement {
    const sl = snap.saveLoad!;
    const wrap = document.createElement('div');
    wrap.id = 'saveload-screen';

    const hdr = document.createElement('div');
    hdr.className = 'setup-header';
    const title = document.createElement('div');
    title.className = 'setup-title';
    title.innerHTML = sl.mode === 'load'
      ? `<span>選擇航海進度 · 讀取存檔</span><span class="setup-sub">共 10 個存檔槽 · 點擊欄位直接載入</span>`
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
      const active = sl.stage === 'list' && sl.cursor === s.index;
      card.className = 'slot-card' + (s.empty ? ' empty' : '') + (active ? ' selected' : '');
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
        if (sl.stage !== 'list') return;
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
      const curSlot = sl.slots[sl.cursor];
      const msg = sl.mode === 'load'
        ? `確定要載入 #${String(sl.cursor + 1).padStart(2, '0')}「${curSlot?.heroName || ''} · ${curSlot?.portName || ''}」的進度嗎？`
        : `確定要將目前進度${curSlot && !curSlot.empty ? '覆蓋' : ''}儲存到 #${String(sl.cursor + 1).padStart(2, '0')} 欄位嗎？`;
      box.innerHTML = `<div class="setup-modal-title">${sl.mode === 'load' ? '確認讀取' : '確認儲存'}</div><div class="setup-modal-msg">${escHtml(msg)}</div>`;
      const row = document.createElement('div');
      row.className = 'setup-modal-actions';
      const yes = document.createElement('button');
      yes.className = 'setup-btn primary';
      yes.textContent = '確認';
      yes.onclick = () => void this.input.selectMenuItem(0, 2);
      const no = document.createElement('button');
      no.className = 'setup-btn';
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
      ok.textContent = '確定';
      ok.onclick = () => void this.input.tapKey(Key.ENTER);
      row.appendChild(ok);
      box.appendChild(row);
      modal.appendChild(box);
      wrap.appendChild(modal);
    }
    return wrap;
  }

  private buildNewGameScreen(snap: ModelSnapshot): HTMLElement {
    const ng = snap.newGame!;
    const wrap = document.createElement('div');
    wrap.id = 'newgame-screen';

    const hdr = document.createElement('div');
    hdr.className = 'setup-header';
    const title = document.createElement('div');
    title.className = 'setup-title';
    title.innerHTML = ng.stage === 'pick_hero'
      ? `<span>選擇主角 · 開啟全新航海篇章</span><span class="setup-sub">六位傳奇提督 · 各自擁有獨立主線劇情</span>`
      : ng.stage === 'name_entry'
        ? `<span>確認提督姓名</span><span class="setup-sub">可直接使用經典原名，或切換原版字表自訂</span>`
        : `<span>提督履歷確認</span><span class="setup-sub">${ng.stage === 'confirm_final' ? '一切就緒，準備揚帆起航' : '確定以此提督身分開啟航程嗎？'}</span>`;
    const back = document.createElement('button');
    back.className = 'setup-back-btn';
    back.textContent = ng.stage === 'pick_hero' ? '返回標題 [ESC]' : '返回 [ESC]';
    back.onclick = () => this.input.cancel();
    hdr.append(title, back);
    wrap.appendChild(hdr);

    if (ng.stage === 'pick_hero') {
      const grid = document.createElement('div');
      grid.className = 'hero-grid';
      for (const h of ng.heroes) {
        const card = document.createElement('button');
        const active = ng.cursor === h.index;
        card.className = 'hero-card' + (active ? ' selected' : '');
        const pSrc = resolvePortraitAsset(h.index, 'hd').src;
        card.innerHTML = `
          <img class="hero-card-img" src="${pSrc}" alt="${escHtml(h.name)}" />
          <div class="hero-card-meta">
            <div class="hero-card-name">${escHtml(h.name)}</div>
            <div class="hero-card-tags"><span>${escHtml(h.nationality)}</span><span>${h.age}歲</span></div>
            <div class="hero-card-bio">${escHtml(h.bio)}</div>
          </div>
        `;
        card.onclick = () => void this.input.selectMenuItem(h.index, 6);
        grid.appendChild(card);
      }
      wrap.appendChild(grid);

      const sel = ng.heroes[Math.max(0, Math.min(5, ng.cursor))] ?? ng.heroes[0];
      if (sel) {
        const foot = document.createElement('div');
        foot.className = 'brass-panel hero-detail-bar';
        const statsHtml = STAT_LABELS.map((lbl, i) => `
          <div class="hd-stat"><span class="hd-lbl">${lbl}</span><span class="hd-val">${sel.stats7[i] ?? 0}</span></div>
        `).join('');
        foot.innerHTML = `<div class="hd-name">${escHtml(sel.name)}</div><div class="hd-stats">${statsHtml}</div>`;
        const goBtn = document.createElement('button');
        goBtn.className = 'setup-btn primary';
        goBtn.textContent = '選擇這位提督';
        goBtn.onclick = () => void this.input.selectMenuItem(sel.index, 6);
        foot.appendChild(goBtn);
        wrap.appendChild(foot);
      }
      return wrap;
    }

    const h = ng.heroes[ng.selectedHero] ?? ng.heroes[0];
    const pSrc = resolvePortraitAsset(h.index, 'hd').src;
    const panel = document.createElement('div');
    panel.className = 'brass-panel hero-confirm-panel';
    const statBars = STAT_LABELS.map((lbl, i) => {
      const val = h.stats7[i] ?? 0;
      return `
        <div class="stat-bar-row">
          <span class="stat-name">${lbl}</span>
          <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${Math.min(100, val)}%"></div></div>
          <span class="stat-val">${val}</span>
        </div>
      `;
    }).join('');
    panel.innerHTML = `
      <div class="hc-main">
        <img class="hc-portrait" src="${pSrc}" alt="${escHtml(h.name)}" />
        <div class="hc-info">
          <div class="hc-head">
            <span class="hc-name">${escHtml(h.name)}</span>
            <span class="hc-badge">${escHtml(h.nationality)} · ${h.age}歲</span>
          </div>
          <div class="hc-bio">${escHtml(h.bio)}</div>
          <div class="hc-stats">${statBars}</div>
        </div>
      </div>
    `;
    const actions = document.createElement('div');
    actions.className = 'setup-modal-actions';

    if (ng.stage === 'name_entry') {
      const keepBtn = document.createElement('button');
      keepBtn.className = 'setup-btn primary';
      keepBtn.textContent = '使用預設姓名・繼續';
      keepBtn.onclick = () => {
        void this.input.finishNameGridWithDefault();
      };
      const customBtn = document.createElement('button');
      customBtn.className = 'setup-btn';
      customBtn.textContent = '使用原版字表自訂姓名';
      customBtn.onclick = () => this.cb.onUseDosNameGrid?.(true);
      actions.append(keepBtn, customBtn);
    } else {
      const yes = document.createElement('button');
      yes.className = 'setup-btn primary';
      yes.textContent = ng.stage === 'confirm_final' ? '正式啟航！' : '確認選擇';
      yes.onclick = () => void this.input.selectMenuItem(0, 2);
      const no = document.createElement('button');
      no.className = 'setup-btn';
      no.textContent = ng.stage === 'confirm_final' ? '返回修改' : '重新挑選';
      no.onclick = () => void this.input.selectMenuItem(1, 2);
      actions.append(yes, no);
    }

    panel.appendChild(actions);
    wrap.appendChild(panel);
    return wrap;
  }

  private buildTitleScreen(snap: ModelSnapshot): HTMLElement {
    const wrap = document.createElement('div');
    wrap.id = 'title-ui';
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
    box.appendChild(this.buildMenuButtons(snap));
    wrap.appendChild(box);
    return wrap;
  }

  private buildFacilityMenu(snap: ModelSnapshot): HTMLElement {
    const box = document.createElement('div');
    box.id = 'facility-menu';
    box.className = 'brass-panel';
    const title = document.createElement('div');
    title.className = 'menu-box-title';
    const label = document.createElement('span');
    label.textContent = '指令';
    const esc = document.createElement('button');
    esc.className = 'menu-esc-btn';
    esc.textContent = '離開 ESC';
    esc.onclick = () => this.input.cancel();
    title.append(label, esc);
    box.appendChild(title);
    box.appendChild(this.buildMenuButtons(snap));
    return box;
  }

  private buildMenuButtons(snap: ModelSnapshot): HTMLElement {
    const list = document.createElement('div');
    list.className = 'menu-list';
    snap.menu.items.forEach((text, idx) => {
      const btn = document.createElement('button');
      const selected = idx === snap.menu.cursor;
      const disabled = (snap.menu.disabledMask & (1 << idx)) !== 0;
      btn.className = 'menu-item' + (selected ? ' selected' : '');
      btn.disabled = disabled;
      const arrow = document.createElement('span');
      arrow.className = 'cursor-arrow' + (selected && this.blinkFrame ? ' blink-shift' : '');
      arrow.textContent = selected ? '▸' : '';
      const span = document.createElement('span');
      span.textContent = compactMenuLabel(text);
      btn.append(arrow, span);
      btn.onclick = () => this.input.selectMenuItem(idx);
      list.appendChild(btn);
    });
    return list;
  }

  private buildPortraitSlot(p: PortraitState, active: boolean, dialogueText: string): HTMLElement {
    const slot = document.createElement('div');
    slot.className = 'portrait-slot' + (active ? '' : ' inactive');
    const info = portraitUrl(p.id, dialogueText, active);
    const img = document.createElement('img');
    img.src = info.src;
    img.alt = p.charName || `portrait_${p.id}`;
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
    } else if (info.isDos) {
      badge.textContent = `DOS #${p.id}`;
      slot.appendChild(badge);
    }
    return slot;
  }

  private buildDialoguePanel(snap: ModelSnapshot): HTMLElement {
    const wrap = document.createElement('div');
    wrap.id = 'dialogue-wrap';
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
  }

  private buildTownRail(snap: ModelSnapshot): HTMLElement {
    const rail = document.createElement('div');
    rail.id = 'town-cmd-rail';
    rail.className = 'brass-panel';

    const title = document.createElement('div');
    title.className = 'town-panel-title';
    title.innerHTML = `<span>城內導覽</span><span style="font-size:10px;color:#9e9182;">點擊直達</span>`;
    rail.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'town-nav-grid';
    for (const d of this.sortDoors(snap.town?.doors ?? [])) {
      const btn = document.createElement('button');
      btn.className = 'town-nav-btn' + (d.isSecretHour ? ' secret' : !d.isOpen ? ' closed' : '');
      const dotCls = d.isSecretHour ? 'door-dot secret' : d.isOpen ? 'door-dot' : 'door-dot closed';
      btn.innerHTML = `<span>${escHtml(d.name.slice(0, 3))}</span><span class="${dotCls}"></span>`;
      btn.title = `${d.name} (${d.x},${d.y}) ${d.isSecretHour ? '密商營業' : d.isOpen ? '營業中' : '打烊'}`;
      btn.onclick = () => this.cb.onQuickNavDoor(d);
      grid.appendChild(btn);
    }
    rail.appendChild(grid);

    const drawerBtn = document.createElement('button');
    drawerBtn.className = 'town-drawer-btn';
    drawerBtn.textContent = '艦隊・人物 [Tab]';
    drawerBtn.onclick = () => this.toggleDrawer('fleet');
    rail.appendChild(drawerBtn);

    const saveBtn = document.createElement('button');
    saveBtn.className = 'town-save-btn';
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
        this.input.tapKey(code);
      };
      fnRow.appendChild(fb);
    }
    rail.appendChild(fnRow);
    return rail;
  }

  private buildTownHint(snap: ModelSnapshot, route: ActiveRoute | null): HTMLElement {
    const wrap = document.createElement('div');
    wrap.id = 'town-hint-wrap';
    if (route) {
      const pill = document.createElement('div');
      pill.id = 'town-autowalk-pill';
      pill.className = 'brass-panel';
      const txt = document.createElement('span');
      txt.textContent = `自動導航 → ${route.label} (剩餘 ${route.path.length} 步)`;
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
      const status = snap.town.nearDoor.isSecretHour ? '（密商營業）' : snap.town.nearDoor.isOpen ? '' : '（已打烊）';
      badge.textContent = `走入門口 · ${snap.town.nearDoor.name}${status}`;
      wrap.appendChild(badge);
    }
    const hint = document.createElement('div');
    hint.id = 'town-keys-hint';
    hint.textContent = '點擊畫面中的建築標牌或右側按鈕立即進入 · Tab 艦隊人物總覽';
    wrap.appendChild(hint);
    return wrap;
  }

  /** 解法 A: Interactive landmark hotspot pins directly over ANY Renaissance oil town panorama. */
  private buildTownHubPins(snap: ModelSnapshot, route: ActiveRoute | null): HTMLElement {
    const layer = document.createElement('div');
    layer.id = 'lisbon-hub-pins';
    const doors = snap.town?.doors ?? [];
    for (const d of doors) {
      const spot = TOWN_HOTSPOTS[d.doorId];
      if (!spot) continue;
      const isNavTarget = route?.door?.doorId === d.doorId;
      const btn = document.createElement('button');
      btn.className = 'hub-pin'
        + (d.isSecretHour ? ' secret' : !d.isOpen ? ' closed' : '')
        + (isNavTarget ? ' navigating' : '');
      btn.dataset.door = String(d.doorId);
      btn.style.left = `${spot.leftPct}%`;
      btn.style.top = `${spot.topPct}%`;
      const dotCls = d.isSecretHour ? 'door-dot secret' : d.isOpen ? 'door-dot' : 'door-dot closed';
      btn.innerHTML = `<span class="${dotCls}"></span><span class="hub-pin-text">${escHtml(spot.label ?? d.name)}</span>`;
      btn.title = `${d.name} · 點擊立即進入（${d.isSecretHour ? '密商營業' : d.isOpen ? '營業中' : '已打烊'}）`;
      btn.onclick = () => this.cb.onQuickNavDoor(d);
      layer.appendChild(btn);
    }
    return layer;
  }

  private buildTownMinimap(snap: ModelSnapshot): HTMLElement {
    const wrap = document.createElement('div');
    wrap.id = 'town-minimap-wrap';
    wrap.className = 'brass-panel';
    const c = document.createElement('canvas');
    c.id = 'town-minimap';
    c.width = 144;
    c.height = 144;
    this.minimapCanvas = c;
    wrap.appendChild(c);
    const cap = document.createElement('div');
    cap.className = 'town-minimap-cap';
    cap.textContent = `(${snap.town?.playerX ?? 0}, ${snap.town?.playerY ?? 0})`;
    wrap.appendChild(cap);
    return wrap;
  }

  private buildSeaHud(snap: ModelSnapshot): HTMLElement {
    const sea = snap.sea!;
    const wind = this.cb.sampleWind ? this.cb.sampleWind(sea.playerX, sea.playerY) : null;
    const headingNames = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
    const wrap = document.createElement('div');
    wrap.id = 'sea-wind-chip';
    wrap.className = 'brass-panel';
    const row1 = [
      `<span><span class="hud-label">位置</span> ${sea.latText} ${sea.lonText}</span>`,
      `<span><span class="hud-label">航向</span> ${headingNames[sea.heading & 7]}</span>`,
      `<span><span class="hud-label">航速</span> <strong>${sea.speedKnots}</strong> 節</span>`,
      `<span><span class="hud-label">航行</span> ${sea.daysAtSea} 日</span>`,
    ];
    if (wind) {
      row1.push(`<span><span class="hud-label">風流</span> ${wind.windName}(${wind.windSpd}) / ${wind.curName}</span>`);
    }
    if (sea.autoSail) {
      row1.push(`<span class="sea-auto-tag">自動航行</span>`);
    }
    const warnLow = sea.supplyDaysEst <= 7 ? ' low-supply' : '';
    const row2 = [
      `<span><span class="hud-label">艦隊</span> ${sea.shipCount}艦 · 水手 ${sea.totalCrew}</span>`,
      `<span><span class="hud-label">水/糧</span> ${sea.totalWater}/${sea.totalFood} <em class="sea-days${warnLow}">(約${sea.supplyDaysEst}日)</em></span>`,
      `<span><span class="hud-label">資材/砲彈</span> ${sea.totalLumber}/${sea.totalShot}</span>`,
    ];
    wrap.innerHTML = `<div class="sea-hud-row">${row1.join('<span class="sea-dot">·</span>')}</div><div class="sea-hud-row sub">${row2.join('<span class="sea-dot">·</span>')}</div>`;
    return wrap;
  }

  private buildSeaCompass(snap: ModelSnapshot): HTMLElement {
    const sea = snap.sea!;
    const wrap = document.createElement('div');
    wrap.id = 'sea-compass-wrap';
    wrap.className = 'brass-panel';

    const title = document.createElement('div');
    title.className = 'town-panel-title';
    title.innerHTML = `<span>羅盤航向</span><span style="font-size:10px;color:#9e9182;">附近艦隊 ${sea.npcFleets.length}</span>`;
    wrap.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'compass-grid';
    // Maps directly to MAIN.EXE DG+0xA9D8 keycodes ('1'..'9')
    const dirs: Array<[string, string, number, number]> = [
      ['西北', '7', Key['7'], 7], ['北', '8', Key['8'], 0], ['東北', '9', Key['9'], 1],
      ['西', '4', Key['4'], 6], ['定點', '5', Key.ENTER, -1], ['東', '6', Key['6'], 2],
      ['西南', '1', Key['1'], 5], ['南', '2', Key['2'], 4], ['東南', '3', Key['3'], 3],
    ];
    for (const [label, hk, keyCode, headingIdx] of dirs) {
      const b = document.createElement('button');
      b.className = 'compass-btn' + (headingIdx === sea.heading ? ' active' : '') + (headingIdx === -1 ? ' center' : '');
      b.innerHTML = `<span class="compass-hk">${hk}</span>${label}`;
      b.title = headingIdx === -1 ? '指定目的地航行 (Enter)' : `航向${label} (${hk})`;
      b.onclick = () => { void this.input.tapKey(keyCode); };
      grid.appendChild(b);
    }
    wrap.appendChild(grid);

    const nearPort = sea.nearbyPorts.some((p) => Math.hypot(p.x - sea.playerX, p.y - sea.playerY) <= 5);
    if (nearPort) {
      const dockBtn = document.createElement('button');
      dockBtn.className = 'town-dock-btn';
      dockBtn.textContent = '靠近港口 · 一鍵靠港';
      dockBtn.onclick = () => { void this.input.dockAtPort(); };
      wrap.appendChild(dockBtn);
    }

    const actions = document.createElement('div');
    actions.className = 'compass-actions';
    const cmdBtn = document.createElement('button');
    cmdBtn.className = 'town-drawer-btn';
    cmdBtn.textContent = '指令 [ESC]';
    cmdBtn.onclick = () => { void this.input.tapKey(Key.ESC); };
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
  }

  private buildBattleHud(snap: ModelSnapshot): HTMLElement {
    const b = snap.battle!;
    let allyShips = 0;
    let allyCrew = 0;
    let enemyShips = 0;
    let enemyCrew = 0;
    for (const fl of b.fleets) {
      if (fl.isEnemy) {
        enemyShips += fl.aliveCount;
        enemyCrew += fl.totalCrew;
      } else {
        allyShips += fl.aliveCount;
        allyCrew += fl.totalCrew;
      }
    }
    const bar = document.createElement('div');
    bar.id = 'battle-hud-bar';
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
  }

  private buildBattlePrompt(snap: ModelSnapshot): HTMLElement {
    const b = snap.battle!;
    const box = document.createElement('div');
    box.id = 'battle-prompt';
    box.className = 'brass-panel';
    const text = b.promptText
      || (b.selectingGrid ? '請以方向鍵移動六角格游標，Enter 確認，ESC 取消。' : snap.menu.open ? '請選擇海戰指令。' : '海戰進行中……');
    const txtEl = document.createElement('span');
    txtEl.className = 'btl-prompt-text';
    txtEl.textContent = text;
    txtEl.onclick = () => { void this.input.advanceDialogue(); };
    box.appendChild(txtEl);

    const actions = document.createElement('span');
    actions.className = 'btl-prompt-actions';
    if (b.selectingGrid) {
      const coord = document.createElement('span');
      coord.className = 'btl-prompt-hint';
      coord.textContent = `(${b.cursorCol},${b.cursorRow})`;
      const ok = document.createElement('button');
      ok.className = 'btl-action-btn ok';
      ok.textContent = '確認 Enter';
      ok.onclick = () => { void this.input.tapKey(Key.ENTER); };
      const cancel = document.createElement('button');
      cancel.className = 'btl-action-btn';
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
    return box;
  }

  private buildDuelHud(snap: ModelSnapshot): HTMLElement {
    const d = snap.duel!;
    const pPort = resolvePortraitAsset(Math.max(0, d.playerCharId), this.portraitMode, '', d.isPlayerAttacking);
    const ePort = d.enemyCharId >= 0
      ? resolvePortraitAsset(d.enemyCharId, this.portraitMode, '', !d.isPlayerAttacking)
      : { src: '../assets/renaissance/portraits/kao_24.webp', isDos: false, isOil: true };

    const bar = document.createElement('div');
    bar.id = 'duel-vs-bar';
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
          <div class="duel-name-row"><span class="duel-name">${escHtml(d.playerName)}</span><span class="duel-hp-num">${pDmgHtml}${d.playerHp} / 200</span></div>
          <div class="duel-hp-track"><div class="duel-hp-fill player" style="width:${pPct}%"></div></div>
          ${pGear ? `<div class="duel-gear-row">${escHtml(pGear)}</div>` : ''}
        </div>
      </div>
      <div class="duel-phase-pill ${phaseCls}">${phaseTxt}</div>
      <div class="duel-side enemy">
        <div class="duel-meta right">
          <div class="duel-name-row"><span class="duel-hp-num">${d.enemyHp} / 200${eDmgHtml}</span><span class="duel-name">${escHtml(d.enemyName)}</span></div>
          <div class="duel-hp-track"><div class="duel-hp-fill enemy" style="width:${ePct}%"></div></div>
          ${eGear ? `<div class="duel-gear-row right">${escHtml(eGear)}</div>` : ''}
        </div>
        <img class="duel-avatar${ePort.isOil ? ' oil' : ''}" src="${ePort.src}" alt="${escHtml(d.enemyName)}" />
      </div>
    `;
    return bar;
  }

  private buildDuelFooter(snap: ModelSnapshot): HTMLElement {
    const d = snap.duel!;
    const wrap = document.createElement('div');
    wrap.id = 'duel-footer';

    if (snap.menu.open && snap.menu.items.length > 0) {
      const deck = document.createElement('div');
      deck.id = 'duel-move-deck';
      snap.menu.items.forEach((txt, idx) => {
        const card = document.createElement('button');
        const selected = idx === snap.menu.cursor;
        const disabled = (snap.menu.disabledMask & (1 << idx)) !== 0;
        card.className = 'duel-move-card' + (selected ? ' selected' : '') + (d.isPlayerAttacking ? ' atk' : ' def');
        card.disabled = disabled;
        card.innerHTML = `<span class="duel-move-key">${idx + 1}</span><span class="duel-move-label">${escHtml(compactMenuLabel(txt))}</span>`;
        card.onclick = () => { void this.input.selectMenuItem(idx); };
        deck.appendChild(card);
      });
      wrap.appendChild(deck);
    }

    const log = document.createElement('div');
    log.id = 'duel-log';
    log.className = 'brass-panel';
    log.onclick = () => { void this.input.advanceDialogue(); };
    const text = d.logLines.length > 0 ? d.logLines.join(' · ') : (snap.menu.open ? '請選擇本回合招式' : '單挑進行中……');
    log.innerHTML = `<span class="duel-log-text">${escHtml(text)}</span><span class="duel-log-hint">點擊 / Enter 推進</span>`;
    wrap.appendChild(log);
    return wrap;
  }
}
