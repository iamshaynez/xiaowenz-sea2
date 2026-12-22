import { seaAudio } from '../audio/seaAudio';
import {
  CANNON_TYPES,
  DISCOVERIES,
  FACILITIES,
  FIGUREHEADS,
  GOODS,
  HULL_MATERIALS,
  ITEMS,
  NATIONS,
  OFFICERS,
  PORT_MAP_SIZE,
  PORTS,
  QUEST_TEMPLATES,
  SECTOR_COLS,
  SECTOR_ROWS,
  SHIP_CLASSES,
  TOTAL_SECTORS,
  WORLD_H,
  WORLD_W,
  getCannon,
  getFacility,
  getFigurehead,
  getGood,
  getGoodPrice,
  getItem,
  getMaterial,
  getOfficer,
  getPort,
  getPortraitUrl,
  getRankTitle,
  getShipClass,
  isFacilityOpen,
  type FacilityId,
} from '../data/orthodoxData';
import { PROTAGONISTS, getCurrentChapter, getProtagonist } from '../data/stories';
import type { PixelRenderer } from '../engine/pixelRenderer';
import {
  ALL_NATIONS,
  addGoodToFleet,
  advanceClock,
  calcPlayerCombatStats,
  calcShipFreeCargo,
  calcShipGoodsSum,
  calcShipUsedSpace,
  createInitialState,
  createShip,
  getBestSkill,
  getPortEffectiveStats,
  hasSavedGame,
  loadGame,
  pushLog,
  removeGoodFromFleet,
  saveGame,
  totalFreeCargo,
  totalGoodInFleet,
  type FleetShip,
  type GameState,
  type WingmanOrder,
} from '../state/gameState';
import {
  captureCandidateShip,
  endPlayerBattleTurn,
  exitBattleToWorld,
  plunderCandidateShip,
  setWingmanOrder,
} from '../systems/battleSystem';
import {
  exitDuel,
  playDuelAttack,
  playDuelDefend,
  startDeckDuel,
} from '../systems/duelSystem';
import type { PortTownSystem } from '../systems/portTownSystem';
import { DIR_LABELS, type SailingSystem } from '../systems/sailingSystem';
import { sndtVm } from '../systems/sndtVm';

export class UIController {
  private root: HTMLElement;
  private state: GameState;
  private renderer: PixelRenderer;
  private portTown: PortTownSystem;
  private sailing: SailingSystem;
  private onLoadState: (s: GameState) => void;

  // Shipyard draft state for authentic custom ship building
  private buildDraft = {
    classId: 'ship_4',
    materialId: 'cedar',
    cannonTypeId: 'demiculverin',
    figureheadId: 'none',
    crewCap: 45,
    cannonCap: 16,
  };
  private itemShopFilter: 'all' | 'sword' | 'armor' | 'nav' | 'gift' | 'consumable' = 'all';
  private selectedFleetIdx = 0;

  constructor(
    state: GameState,
    renderer: PixelRenderer,
    portTown: PortTownSystem,
    sailing: SailingSystem,
    onLoadState: (s: GameState) => void,
  ) {
    this.root = document.getElementById('ui-root')!;
    this.state = state;
    this.renderer = renderer;
    this.portTown = portTown;
    this.sailing = sailing;
    this.onLoadState = onLoadState;
  }

  public triggerOpeningPublic(): void {
    const sess = sndtVm.triggerOpeningEvent(this.state);
    if (sess) {
      seaAudio.playBgm('port');
      this.render();
    }
  }

  public tryEnterFacility(id: FacilityId): void {
    const res = this.portTown.enterFacility(this.state, id);
    if (res.ok) {
      const p = getPort(this.state.currentPortId);
      // Fire authentic 1994 SNDT facility trigger BEFORE opening facility UI (just like DOS!)
      if (sndtVm.getScenarioCached(this.state.scenarioId)) {
        const sess = sndtVm.triggerFacilityEvent(this.state, p.portIndex, id);
        if (sess) {
          seaAudio.playBell();
          this.render();
          return;
        }
      }
      if (id === 'tavern') seaAudio.playBgm('tavern');
      seaAudio.playBell();
    } else {
      seaAudio.playClick();
    }
    this.render();
  }

  public startDeckDuelPublic(fromBattle: boolean): void {
    startDeckDuel(this.state, fromBattle);
    seaAudio.playBgm('duel');
    this.render();
  }

  public departPort(): void {
    const p = getPort(this.state.currentPortId);
    // Fire authentic 1994 departure trigger (e.g. Joao's stowaway Domingo event!)
    if (sndtVm.getScenarioCached(this.state.scenarioId)) {
      const sess = sndtVm.triggerDepartureEvent(this.state, p.portIndex);
      if (sess) {
        seaAudio.playBell();
        this.render();
        return;
      }
    }
    this.finishDepartPort();
  }

  private finishDepartPort(): void {
    const p = getPort(this.state.currentPortId);
    const water = this.state.fleet.reduce((a, s) => a + s.water, 0);
    const food = this.state.fleet.reduce((a, s) => a + s.food, 0);
    if (water < 2 || food < 2) {
      pushLog(this.state, '警告：淡水或粮食极度不足！建议先在港口栈桥补给后再出海。');
    }
    this.state.shipX = p.wx;
    this.state.shipY = p.wy;
    this.state.shipAngle = Math.PI / 2;
    this.state.shipHeading = 2;
    this.state.shipSpeedKnots = 0;
    this.state.sailTarget = null;
    this.state.worldZoom = this.state.worldZoom || 5.5;
    this.state.daysAtSea = 0;
    this.state.scurvy = false;
    this.state.anchored = false;
    this.state.modal = null;
    this.state.screen = 'world';
    this.renderer.snapWorldCamera(p.wx, p.wy);
    seaAudio.playSplash();
    seaAudio.playBgm('ocean');
    pushLog(this.state, `从 ${p.name} 港扬帆启航！左键点击海面自动领航，WASD 掌舵，空格停泊/入港。`);
    this.render();
  }

  public tryDockOrLandPublic(): void {
    const res = this.sailing.cmdLandOrDock(this.state);
    if (res.dockedPortId) {
      this.state.sailTarget = null;
      this.state.shipSpeedKnots = 0;
      this.state.screen = 'harbor';
      this.state.modal = null;
      this.portTown.spawnAtHarbor(this.state);
      seaAudio.playBell();
    } else {
      seaAudio.playSplash();
    }
    this.checkStoryAdvance();
    this.render();
  }

  private fmtClock(): string {
    const hh = String(this.state.hour).padStart(2, '0');
    const mm = String(this.state.minute).padStart(2, '0');
    return `第${this.state.day}天 ${hh}:${mm}`;
  }

  private timePhaseBadge(): string {
    const h = this.state.hour;
    if (h === 2) return '<span class="hud-pill secret-time">◆ 深夜密商时辰 (02:00)</span>';
    if (h >= 7 && h < 17) return '<span class="hud-pill">昼</span>';
    if (h >= 17 && h < 20) return '<span class="hud-pill">暮</span>';
    return '<span class="hud-pill">夜</span>';
  }

  private checkStoryAdvance(): boolean {
    if (this.state.storyCompleted || this.state.screen === 'cutscene') return false;
    const ch = getCurrentChapter(this.state.protagonistId, this.state.chapter);
    if (!ch || !ch.checkDone(this.state)) return false;
    this.state.gold += ch.rewardGold;
    this.state.fame += ch.rewardFame;
    this.state.cutscene = {
      title: ch.title,
      beats: ch.cutscene,
      index: 0,
      choiceReply: null,
      afterAction: ch.isEnding ? 'ending' : 'resume',
      onCompleteChapter: ch.chapterNum,
    };
    this.state.screen = 'cutscene';
    this.state.modal = null;
    seaAudio.playFanfare();
    return true;
  }

  public updateLiveHud(): void {
    // Lightweight DOM patch for smooth 60fps walking/sailing without tearing open modals
    const clockEl = this.root.querySelector('[data-live="clock"]');
    if (clockEl) clockEl.textContent = this.fmtClock();
    const posEl = this.root.querySelector('[data-live="pos"]');
    if (posEl && this.state.screen === 'world') {
      const days = this.sailing.getSupplyDaysLeft(this.state);
      posEl.textContent = `水${days.waterDays}日 / 粮${days.foodDays}日`;
    }
    const windEl = this.root.querySelector('[data-live="wind"]');
    if (windEl && this.state.screen === 'world') {
      const w = this.sailing.getWindAt(this.state.shipX, this.state.shipY);
      windEl.textContent = `风:${DIR_LABELS[w.windDir]}${w.windSpd}级 流:${DIR_LABELS[w.currentDir]}`;
    }
    const compassSlot = this.root.querySelector('[data-live="world-compass"]');
    if (compassSlot && this.state.screen === 'world') {
      compassSlot.innerHTML = this.renderWorldCompassHtml();
      compassSlot.querySelectorAll('[data-act="setZoom"]').forEach((el) => {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const z = parseFloat((el as HTMLElement).dataset.id || '5.5');
          this.state.worldZoom = z;
          seaAudio.playClick();
          this.updateLiveHud();
        });
      });
    }
    const dockSlot = this.root.querySelector('[data-live="dock-prompt"]');
    if (dockSlot && this.state.screen === 'world' && this.state.modal === null) {
      dockSlot.innerHTML = this.renderDockPromptHtml();
      dockSlot.querySelector('[data-act="seaLandQuick"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.tryDockOrLandPublic();
      });
    }
    const seaLandBtn = this.root.querySelector('[data-act="seaLand"]') as HTMLButtonElement | null;
    if (seaLandBtn && this.state.screen === 'world') {
      const near = this.sailing.getNearbyDockablePort(this.state);
      seaLandBtn.textContent = near ? `入港:${near.port.name}` : '入港·登陆';
      seaLandBtn.classList.toggle('primary', Boolean(near));
    }
    const logEl = this.root.querySelector('.hud-log-line');
    if (logEl && this.state.screen === 'world') {
      logEl.textContent = this.state.messageLog[0] || '';
    }
    const promptSlot = this.root.querySelector('[data-live="door-prompt"]');
    if (promptSlot && this.state.screen === 'harbor' && this.state.modal === null) {
      promptSlot.innerHTML = this.renderDoorPromptHtml();
      this.bindDoorPrompt();
    }
  }

  public render(): void {
    const s = this.state;
    let html = '';

    if (s.screen === 'title') html = this.renderTitle();
    else if (s.screen === 'charSelect') html = this.renderCharSelect();
    else if (s.screen === 'cutscene') html = this.renderCutscene();
    else if (s.screen === 'ending') html = this.renderEnding();
    else if (s.screen === 'harbor') html = this.renderPortTownScreen();
    else if (s.screen === 'world') html = this.renderWorldScreen();
    else if (s.screen === 'battle') html = this.renderBattleScreen();
    else if (s.screen === 'duel') html = this.renderDuelScreen();

    if (s.modal && (s.screen === 'harbor' || s.screen === 'world' || s.screen === 'battle')) {
      html += this.renderActiveModal();
    }

    this.root.innerHTML = html;
    this.bindEvents();
    this.drawModalCanvases();
  }

  private renderTitle(): string {
    const canContinue = hasSavedGame();
    return `
      <div id="title-overlay">
        <div class="title-crest">
          <div class="title-kicker">KOEI 1994 · ORTHODOX PIXEL REMAKE</div>
          <div class="title-main">大航海时代 II</div>
          <div class="title-sub">
            原教旨零简化像素重制版 · 真实 WORLDMAP 1080×540 地球<br/>
            101 港 96×96 实景城镇 · 10 大设施 24h 营业制 · 16×10 战棋海战 · 双阶段甲板单挑
          </div>
          <div class="title-actions">
            <button class="koei-btn primary" data-act="newGame">◆ 开始新航程</button>
            ${canContinue ? '<button class="koei-btn" data-act="continueSave">▶ 继续上次存档</button>' : ''}
          </div>
        </div>
      </div>
    `;
  }

  private renderCharSelect(): string {
    const cards = PROTAGONISTS.map((p) => {
      const home = getPort(p.startPortId);
      const url = getPortraitUrl(p.kao, this.state.portraitMode);
      return `
        <div class="char-card" data-act="pickHero" data-id="${p.id}">
          <img src="${url}" alt="${p.name}" />
          <div class="char-meta">
            <h4>${p.name}</h4>
            <div class="sub">${p.nation} · 母港：${home.name}</div>
            <div class="perk">★ ${p.perk}</div>
            <div class="desc">${p.summary}</div>
            <div class="char-stats">
              <span>航海 ${p.stats.nav}</span>
              <span>战斗 ${p.stats.combat}</span>
              <span>贸易 ${p.stats.trade}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
    return `
      <div class="char-select-wrap">
        <div class="char-select-title">选择你的航海主角（还原 1994 六大母港剧本）</div>
        <div class="char-grid">${cards}</div>
        <div style="margin-top:14px;display:flex;gap:10px;">
          <button class="koei-btn" data-act="togglePortrait">立绘模式：${this.state.portraitMode === 'hd' ? 'HD 重制' : '1994 DOS 原版'}</button>
          <button class="koei-btn" data-act="backTitle">返回标题</button>
        </div>
      </div>
    `;
  }

  private renderCutscene(): string {
    // 1. Authentic 1994 KOEI dual-portrait SNDT dialogue session!
    const sess = this.state.sndtSession;
    if (sess) {
      const b = sess.currentBeat;
      const leftUrl = b.leftKao ? getPortraitUrl(b.leftKao, this.state.portraitMode) : '';
      const rightUrl = b.rightKao ? getPortraitUrl(b.rightKao, this.state.portraitMode) : '';
      return `
        <div class="dual-stage">
          ${leftUrl ? `<img src="${leftUrl}" class="${b.activeSlot === 1 ? 'active' : 'dim'}" alt="左立绘" />` : '<span></span>'}
          ${rightUrl ? `<img src="${rightUrl}" class="${b.activeSlot === 2 ? 'active' : 'dim'}" alt="右立绘" />` : '<span></span>'}
        </div>
        <div class="cutscene-box">
          <div class="cutscene-body">
            <div class="cutscene-title">◆ 1994 原版劇本 SNR${sess.scenarioId} · Ch${sess.chapter} (${sess.triggerKey} #${b.msgId}) · ${sess.title}</div>
            <div class="cutscene-speaker">${b.speaker}</div>
            <div class="cutscene-text">${b.text.replace(/\n/g, '<br/>')}</div>
            <div class="cutscene-actions">
              <button class="koei-btn" data-act="sndtSkip">跳過本段</button>
              <button class="koei-btn primary" data-act="sndtNext">繼續 ▶</button>
            </div>
          </div>
        </div>
      `;
    }

    // 2. Fallback scripted cutscene
    const cs = this.state.cutscene;
    if (!cs) return '';
    const beat = cs.beats[cs.index];
    const reply = cs.choiceReply;
    const speaker = reply ? reply.speaker : beat.speaker;
    const kao = reply ? reply.kao : beat.kao;
    const text = reply ? reply.text : beat.text;
    const showChoices = !reply && beat.choices && beat.choices.length > 0;
    return `
      <div class="cutscene-box">
        <img class="cutscene-portrait" src="${getPortraitUrl(kao, this.state.portraitMode)}" alt="${speaker}" />
        <div class="cutscene-body">
          <div class="cutscene-title">◆ ${cs.title}</div>
          <div class="cutscene-speaker">${speaker}</div>
          <div class="cutscene-text">${text}</div>
          <div class="cutscene-actions">
            ${showChoices
              ? beat.choices!.map((c, idx) => `<button class="koei-btn primary" data-act="csChoice" data-idx="${idx}">${c.label}</button>`).join('')
              : `<button class="koei-btn primary" data-act="csNext">${cs.index + 1 >= cs.beats.length ? '继续航程 ▶' : '下一句 ▶'}</button>`
            }
          </div>
        </div>
      </div>
    `;
  }

  private renderEnding(): string {
    const hero = getProtagonist(this.state.protagonistId);
    return `
      <div id="title-overlay">
        <div class="title-crest">
          <div class="title-kicker">VOYAGE COMPLETE · ${hero.nation}</div>
          <div class="title-main">传奇落幕 · 荣耀永恒</div>
          <div class="title-sub">${hero.endingSummary}</div>
          <div style="margin:12px 0;font-size:13px;color:#f6df98;">
            航行天数：${this.state.day} 天 · 资产：${this.state.gold}G · 声望：${this.state.fame}（${getRankTitle(this.state.fame)}）<br/>
            探索海域：${this.state.exploredSectors.length}/${TOTAL_SECTORS} · 发现奇观：${this.state.discoveredIds.length}/${DISCOVERIES.length}
          </div>
          <div class="title-actions">
            <button class="koei-btn primary" data-act="continueFree">继续自由航海</button>
            <button class="koei-btn" data-act="newGame">重开新主角</button>
          </div>
        </div>
      </div>
    `;
  }

  private renderTopHud(isSea: boolean): string {
    const s = this.state;
    const p = getPort(s.currentPortId);
    const nat = NATIONS[p.nation];
    const hero = getProtagonist(s.protagonistId);
    const days = this.sailing.getSupplyDaysLeft(s);
    const wind = this.sailing.getWindAt(s.shipX, s.shipY);
    return `
      <div class="top-hud">
        <div class="hud-group">
          <span class="hud-pill">
            ${isSea
              ? `<strong>外海航行</strong> · ${s.anchored ? '已停泊' : '航行中'}`
              : `<span class="nation-flag" style="background:${nat.color}">${nat.flag}</span><strong>${p.name}</strong>`
            }
          </span>
          <span class="hud-pill" data-live="clock">${this.fmtClock()}</span>
          ${this.timePhaseBadge()}
          ${s.scurvy ? '<span class="hud-pill scurvy">⚠ 坏血病蔓延</span>' : ''}
          ${isSea ? `<span class="wind-rose" data-live="wind">风:${DIR_LABELS[wind.windDir]}${wind.windSpd}级 流:${DIR_LABELS[wind.currentDir]}</span>` : ''}
        </div>
        <div class="hud-group">
          <span class="hud-pill">船长 <strong>${hero.name}</strong>（${getRankTitle(s.fame)}）</span>
          <span class="hud-pill">资金 <strong>${s.gold}G</strong></span>
          <span class="hud-pill">声望 <strong>${s.fame}</strong></span>
          <span class="hud-pill">舰队 <strong>${s.fleet.length}/5</strong></span>
          <span class="hud-pill" data-live="pos">水${days.waterDays}日 / 粮${days.foodDays}日</span>
        </div>
      </div>
    `;
  }

  private renderDoorPromptHtml(): string {
    const nf = this.state.nearbyFacility;
    if (!nf) return '';
    const fac = getFacility(nf);
    const st = isFacilityOpen(nf, this.state.hour);
    const cls = st.secret ? 'secret' : st.open ? '' : 'closed';
    return `
      <div class="door-prompt ${cls}">
        <span>${st.secret ? '◆' : '▸'} <strong>${fac.name}</strong>（${st.reason}）</span>
        <button class="koei-btn sm ${st.secret ? 'secret' : st.open ? 'primary' : ''}" data-act="enterNear" data-id="${nf}">
          ${st.open ? '进门 [空格]' : '查看打烊'}
        </button>
      </div>
    `;
  }

  private renderPortTownScreen(): string {
    const lastLog = this.state.messageLog[0] || '';
    return `
      ${this.renderTopHud(false)}
      <div data-live="door-prompt">${this.state.modal === null ? this.renderDoorPromptHtml() : ''}</div>
      <div class="bottom-hud">
        <div class="hud-log-line">${lastLog}</div>
        <div class="cmd-strip">
          <button class="koei-btn primary" data-act="openModal" data-id="cmdMenu">◆ 指令菜单</button>
          <button class="koei-btn" data-act="openModal" data-id="minimap">城镇图 [M]</button>
          <button class="koei-btn" data-act="openModal" data-id="fleet">舰队配舱</button>
          <button class="koei-btn" data-act="openModal" data-id="items">装备道具</button>
          <button class="koei-btn" data-act="togglePortrait">${this.state.portraitMode === 'hd' ? 'HD' : 'DOS'}</button>
          <button class="koei-btn" data-act="toggleSound">${this.state.soundOn ? '音效:开' : '音效:关'}</button>
        </div>
      </div>
    `;
  }

  private renderWorldCompassHtml(): string {
    const s = this.state;
    const w = this.sailing.getWindAt(s.shipX, s.shipY);
    const rel = this.sailing.getWindRelativeInfo(s.shipAngle, w.windDir);
    const windDeg = w.windDir * 45;
    const shipDeg = Math.round((s.shipAngle * 180) / Math.PI);
    const knots = s.shipSpeedKnots.toFixed(1);
    const z = s.worldZoom || 5.5;
    const sailText = s.anchored ? '收帆停泊' : s.sailTarget ? '自动领航中' : '扬帆巡航';
    return `
      <div class="world-compass-widget">
        <div class="compass-top">
          <svg class="compass-svg" viewBox="0 0 64 64" width="54" height="54">
            <circle cx="32" cy="32" r="28" fill="#211b22" stroke="#c9a156" stroke-width="2.5"/>
            <circle cx="32" cy="32" r="22" fill="none" stroke="rgba(201,161,86,0.35)" stroke-width="1"/>
            <text x="32" y="13" text-anchor="middle" fill="#ffe28c" font-size="8" font-weight="bold">N</text>
            <text x="32" y="57" text-anchor="middle" fill="#a89882" font-size="7">S</text>
            <text x="53" y="35" text-anchor="middle" fill="#a89882" font-size="7">E</text>
            <text x="11" y="35" text-anchor="middle" fill="#a89882" font-size="7">W</text>
            <g transform="rotate(${windDeg} 32 32)">
              <line x1="32" y1="45" x2="32" y2="18" stroke="#5eb9e6" stroke-width="2.5"/>
              <polygon points="32,12 27,22 37,22" fill="#5eb9e6"/>
            </g>
            <g transform="rotate(${shipDeg} 32 32)">
              <polygon points="32,14 28,34 32,30 36,34" fill="#ffe278" stroke="#241d22" stroke-width="1"/>
              <circle cx="32" cy="32" r="2.5" fill="#e86b58"/>
            </g>
          </svg>
          <div class="compass-readout">
            <div class="knots-val">${knots} <span>节</span></div>
            <div class="wind-tag" style="color:${rel.color}">${rel.label} · ${DIR_LABELS[w.windDir]}${w.windSpd}级</div>
            <div class="sail-state">${sailText}</div>
          </div>
        </div>
        <div class="zoom-strip">
          <button class="koei-btn sm ${z >= 4.5 ? 'active' : ''}" data-act="setZoom" data-id="5.5">近景</button>
          <button class="koei-btn sm ${z >= 3.0 && z < 4.5 ? 'active' : ''}" data-act="setZoom" data-id="3.6">巡航</button>
          <button class="koei-btn sm ${z < 3.0 ? 'active' : ''}" data-act="setZoom" data-id="2.4">远景</button>
        </div>
        <div class="compass-hint">左键点海领航 · WASD掌舵 · 空格停泊/入港</div>
      </div>
    `;
  }

  private renderDockPromptHtml(): string {
    const near = this.sailing.getNearbyDockablePort(this.state);
    if (!near) return '';
    return `
      <div class="door-prompt">
        <span>▸ 抵近 <strong>${near.port.name}</strong>（${near.port.regionName}）</span>
        <button class="koei-btn sm primary" data-act="seaLandQuick">驶入港口 [空格]</button>
      </div>
    `;
  }

  private renderWorldScreen(): string {
    const lastLog = this.state.messageLog[0] || '';
    const near = this.sailing.getNearbyDockablePort(this.state);
    const canDock = Boolean(near);
    return `
      ${this.renderTopHud(true)}
      <div data-live="world-compass">${this.renderWorldCompassHtml()}</div>
      <div data-live="dock-prompt">${this.state.modal === null ? this.renderDockPromptHtml() : ''}</div>
      <div class="bottom-hud">
        <div class="hud-log-line">${lastLog}</div>
        <div class="cmd-strip">
          <button class="koei-btn" data-act="seaMeasure">测量</button>
          <button class="koei-btn" data-act="seaLookout">瞭望</button>
          <button class="koei-btn ${canDock ? 'primary' : ''}" data-act="seaLand">${canDock ? `入港:${near!.port.name}` : '入港·登陆'}</button>
          <button class="koei-btn" data-act="seaAnchor">${this.state.anchored ? '扬帆起航' : '收帆停泊'}</button>
          <button class="koei-btn" data-act="openModal" data-id="worldChart">世界海图</button>
          <button class="koei-btn" data-act="openModal" data-id="seaSupply">舰队补给</button>
          <button class="koei-btn" data-act="seaLime">青柠治疗(${this.state.inventory['lime_juice'] || 0})</button>
        </div>
      </div>
    `;
  }

  private renderBattleScreen(): string {
    const b = this.state.battle;
    if (!b) return '';
    const sel = b.units.find((u) => u.id === b.selectedUnitId && u.hull > 0);
    const windText = `风向:${DIR_LABELS[b.windDir]}`;
    const canBoardOrDuel = sel && sel.side === 'player' && b.units.some(
      (e) => e.side === 'enemy' && e.hull > 0 && Math.max(Math.abs(e.gx - sel.gx), Math.abs(e.gy - sel.gy)) <= 1,
    );
    return `
      <div class="top-hud">
        <div class="hud-group">
          <span class="hud-pill"><strong>海战 · 第 ${b.turn} 回合</strong>（${b.sideTurn === 'player' ? '我方行动' : '敌方行动'}）</span>
          <span class="wind-rose">${windText}</span>
          <span class="hud-pill">敌方：<strong>${b.enemyName}</strong></span>
        </div>
        <div class="hud-group">
          ${sel ? `<span class="hud-pill"><strong>${sel.name}</strong> 耐久 ${sel.hull}/${sel.maxHull} · 水手 ${sel.crew} · 炮弹 ${sel.ammo} · 行动力 ${sel.mp}</span>` : ''}
        </div>
      </div>
      <div class="battle-log-strip">
        ${b.log.slice(0, 6).map((l) => `<div>${l}</div>`).join('')}
      </div>
      <div class="bottom-hud">
        <div class="cmd-strip">
          <span class="small-note">僚舰指令:</span>
          ${(['attack', 'protect', 'retreat', 'hold'] as WingmanOrder[]).map((o) => {
            const lbl = { attack: '突击', protect: '掩护', retreat: '撤退', hold: '待命' }[o];
            return `<button class="koei-btn sm ${b.wingmanOrder === o ? 'active' : ''}" data-act="bOrder" data-id="${o}">${lbl}</button>`;
          }).join('')}
        </div>
        <div class="cmd-strip">
          <button class="koei-btn ${b.mode === 'move' ? 'active' : ''}" data-act="bMode" data-id="move">移动</button>
          <button class="koei-btn ${b.mode === 'fire' ? 'active' : ''}" data-act="bMode" data-id="fire">炮击</button>
          <button class="koei-btn ${b.mode === 'board' ? 'active' : ''}" data-act="bMode" data-id="board">接舷白刃</button>
          <button class="koei-btn ${canBoardOrDuel ? 'primary' : ''}" data-act="bDuel">船长单挑</button>
          <button class="koei-btn primary" data-act="bEndTurn">结束回合</button>
          <button class="koei-btn danger" data-act="bRetreat">撤退</button>
        </div>
      </div>
    `;
  }

  private renderDuelScreen(): string {
    const d = this.state.duel;
    if (!d) return '';
    const hero = getProtagonist(this.state.protagonistId);
    const pStats = calcPlayerCombatStats(this.state);
    const pPct = Math.round((d.playerHp / d.playerMaxHp) * 100);
    const ePct = Math.round((d.enemyHp / d.enemyMaxHp) * 100);
    const swordName = this.state.equippedSword ? getItem(this.state.equippedSword).name : '徒手';
    const armorName = this.state.equippedArmor ? getItem(this.state.equippedArmor).name : '布衣';
    return `
      <div class="top-hud">
        <div class="hud-group">
          <span class="hud-pill"><strong>双阶段甲板单挑</strong> · 第 ${d.round} 回合</span>
          <span class="hud-pill">武器: <strong>${swordName}</strong>（攻 ${pStats.atk}）</span>
          <span class="hud-pill">防具: <strong>${armorName}</strong>（防 ${pStats.def}）</span>
        </div>
        <div class="hud-group">
          <span class="hud-pill">敌方: <strong>${d.enemyName}</strong>（攻 ${d.enemyAtk} / 防 ${d.enemyDef}）</span>
        </div>
      </div>
      <div class="duel-panel">
        <div class="duel-bars">
          <div>
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;">
              <strong>${hero.name}</strong><span>HP ${d.playerHp}/${d.playerMaxHp}</span>
            </div>
            <div class="hp-track"><div class="hp-fill" style="width:${pPct}%"></div></div>
          </div>
          <div class="duel-phase-badge ${d.phase}">
            ${d.finished ? (d.victory ? '◆ 胜利 ◆' : '✕ 战败') : d.phase === 'attack' ? '【进攻回合】' : '【防守回合】'}
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;">
              <span>HP ${d.enemyHp}/${d.enemyMaxHp}</span><strong>${d.enemyName}</strong>
            </div>
            <div class="hp-track"><div class="hp-fill enemy" style="width:${ePct}%"></div></div>
          </div>
        </div>
        <div class="small-note" style="text-align:center;">${d.log[0] || ''}</div>
        <div class="duel-moves">
          ${d.finished
            ? `<button class="koei-btn primary" data-act="duelExit">结束单挑</button>`
            : d.phase === 'attack'
              ? `
                <button class="koei-btn primary" data-act="duelAtk" data-id="light">轻击（克招架）</button>
                <button class="koei-btn primary" data-act="duelAtk" data-id="heavy">重击（克格挡）</button>
                <button class="koei-btn primary" data-act="duelAtk" data-id="thrust">突刺（克闪避）</button>
              `
              : `
                <button class="koei-btn active" data-act="duelDef" data-id="dodge">闪避（克重击）</button>
                <button class="koei-btn active" data-act="duelDef" data-id="block">格挡（克轻击）</button>
                <button class="koei-btn active" data-act="duelDef" data-id="parry">招架（克突刺）</button>
              `
          }
        </div>
      </div>
    `;
  }

  // ===== MODALS =====
  private renderActiveModal(): string {
    const m = this.state.modal;
    if (!m) return '';
    if (m === 'cmdMenu') return this.modalCmdMenu();
    if (m === 'minimap') return this.modalMinimap();
    if (m === 'fleet' || m === 'seaSupply') return this.modalFleet();
    if (m === 'items') return this.modalItems();
    if (m === 'journal') return this.modalJournal();
    if (m === 'worldChart') return this.modalWorldChart();
    if (m === 'captureLoot') return this.modalCaptureLoot();
    if (m === 'harbor') return this.modalHarbor();
    if (m === 'market') return this.modalMarket();
    if (m === 'tavern') return this.modalTavern();
    if (m === 'shipyard') return this.modalShipyard();
    if (m === 'inn') return this.modalInn();
    if (m === 'bank') return this.modalBank();
    if (m === 'itemshop') return this.modalItemShop();
    if (m === 'guild') return this.modalGuild();
    if (m === 'palace') return this.modalPalace();
    if (m === 'church') return this.modalChurch();
    return '';
  }

  private wrapModal(title: string, body: string, opts?: { wide?: boolean; narrow?: boolean; secret?: boolean; footer?: string; noClose?: boolean }): string {
    return `
      <div class="modal-backdrop" ${opts?.noClose ? '' : 'data-act="backdropClose"'}>
        <div class="modal-card ${opts?.wide ? 'wide' : ''} ${opts?.narrow ? 'narrow' : ''} ${opts?.secret ? 'secret-border' : ''}" data-stop="1">
          <div class="modal-header">
            <h3>${title}</h3>
            ${opts?.noClose ? '' : '<button class="koei-btn sm" data-act="closeModal">关闭 [Esc]</button>'}
          </div>
          <div class="modal-body">${body}</div>
          ${opts?.footer ? `<div class="modal-footer">${opts.footer}</div>` : ''}
        </div>
      </div>
    `;
  }

  private modalCmdMenu(): string {
    const ch = getCurrentChapter(this.state.protagonistId, this.state.chapter);
    return this.wrapModal('◆ 城镇指令菜单', `
      <div class="small-note">原教旨操作：请步行至各建筑门前按【空格】进入（或打开城镇图设定步行目标）。</div>
      <div class="cmd-menu-grid">
        <button class="koei-btn" data-act="openModal" data-id="minimap">城镇地图 / 寻路</button>
        <button class="koei-btn" data-act="openModal" data-id="fleet">舰队与配舱</button>
        <button class="koei-btn" data-act="openModal" data-id="items">装备与道具</button>
        <button class="koei-btn" data-act="openModal" data-id="journal">航海日志 / 主线</button>
        <button class="koei-btn" data-act="saveQuick">快速存档</button>
        <button class="koei-btn" data-act="togglePortrait">立绘: ${this.state.portraitMode === 'hd' ? 'HD' : 'DOS'}</button>
      </div>
      ${ch ? `<div class="card-sub"><div class="section-title">主线目标：${ch.title}</div><div>${ch.objectiveText}</div></div>` : ''}
    `, { narrow: true });
  }

  private modalMinimap(): string {
    const p = getPort(this.state.currentPortId);
    const list = FACILITIES.map((f) => {
      const st = isFacilityOpen(f.id, this.state.hour);
      const tag = st.secret ? '<span class="tag-secret">密商!</span>' : st.open ? '<span class="tag-ok">营业</span>' : '<span class="tag-warn">打烊</span>';
      return `<button class="koei-btn sm" data-act="walkToFac" data-id="${f.id}">${f.name} ${tag}</button>`;
    }).join('');
    return this.wrapModal(`${p.name} · 96×96 实景城镇图（点击设施步行前往）`, `
      <div class="minimap-layout">
        <canvas class="minimap-canvas" id="town-minimap-canvas" width="${PORT_MAP_SIZE}" height="${PORT_MAP_SIZE}"></canvas>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <div class="small-note">当前时间：${this.fmtClock()}。选择任一设施后，主角将沿真实道路步行至其门前（期间时间正常流逝）。</div>
          <div class="fac-dir-list">${list}</div>
          <div class="small-note">图例：<span style="color:#ffdf6b;">◆ 黄点=设施入口</span> · <span style="color:#78f0ff;">● 蓝点=主角位置</span></div>
        </div>
      </div>
    `, { wide: true });
  }

  private modalFleet(): string {
    const ships = this.state.fleet.map((s, idx) => {
      const cls = getShipClass(s.classId);
      const mat = getMaterial(s.materialId);
      const c = getCannon(s.cannonTypeId);
      const fig = getFigurehead(s.figureheadId);
      const used = calcShipUsedSpace(s);
      const goods = calcShipGoodsSum(s);
      const capName = s.captainId ? getOfficer(s.captainId).name : '主角亲驾';
      return `
        <div class="card-sub">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>#${idx + 1} ${s.name}（${cls.name} · ${mat.name}）</strong>
            <span>耐久 ${s.hull}/${s.maxHull} · 舰长：${capName}</span>
          </div>
          <div class="small-note">
            配舱：水手舱 ${s.crewCap} / 炮舱 ${s.cannonCap}（${c.name} × ${s.cannons}） / 货舱 ${s.cargoCap}（已用 ${used}：水${s.water} 粮${s.food} 木${s.lumber} 弹${s.ammo} 货${goods}） · 船首像：${fig.name}
          </div>
          <div class="small-note">水手 ${s.crew}/${s.crewCap} · 分工：航行 ${s.crewRatio.sailing}% / 瞭望 ${s.crewRatio.lookout}% / 炮手 ${s.crewRatio.gunnery}%</div>
        </div>
      `;
    }).join('');
    return this.wrapModal('◆ 舰队编成与舱位总览', `
      <div class="small-note">
        大副：${this.state.firstMateId ? getOfficer(this.state.firstMateId).name : '空缺'} ·
        会计：${this.state.accountantId ? getOfficer(this.state.accountantId).name : '空缺'} ·
        领航员：${this.state.navigatorId ? getOfficer(this.state.navigatorId).name : '空缺'}
      </div>
      ${ships}
    `, { wide: true });
  }

  private modalItems(): string {
    const owned = Object.entries(this.state.inventory).filter(([, qty]) => qty > 0);
    const rows = owned.map(([id, qty]) => {
      const it = getItem(id);
      const equipped = this.state.equippedSword === id || this.state.equippedArmor === id;
      let btn = '';
      if (it.category === 'sword' || it.category === 'armor') {
        btn = `<button class="koei-btn sm ${equipped ? 'active' : 'primary'}" data-act="equipItem" data-id="${id}">${equipped ? '已装备' : '装备'}</button>`;
      } else if (id === 'lime_juice') {
        btn = `<button class="koei-btn sm" data-act="seaLime">使用治疗</button>`;
      } else if (id === 'balm') {
        btn = `<button class="koei-btn sm" data-act="useBalm">恢复体力</button>`;
      }
      return `
        <div class="table-row item">
          <span><strong>${it.name}</strong> ${it.secretOnly ? '<span class="tag-secret">稀</span>' : ''}</span>
          <span>× ${qty}</span>
          <span class="small-note">${it.desc}</span>
          <div class="btn-row">${btn}</div>
        </div>
      `;
    }).join('') || '<div class="small-note">行囊空空如也。</div>';
    const st = calcPlayerCombatStats(this.state);
    return this.wrapModal(`◆ 装备与道具（攻 ${st.atk} / 防 ${st.def} / HP ${this.state.playerHp}/${this.state.playerMaxHp}）`, `
      <div class="table-list">${rows}</div>
    `);
  }

  private modalJournal(): string {
    const ch = getCurrentChapter(this.state.protagonistId, this.state.chapter);
    const scenFile = sndtVm.getScenarioCached(this.state.scenarioId);
    const logs = this.state.messageLog.slice(0, 14).map((l) => `<div class="small-note">${l}</div>`).join('');
    const flagsSet = Object.entries(this.state.scenarioFlags).filter(([, v]) => v !== 0).length;
    const realPortCount = PORTS.filter((p) => !p.isVillage).length;
    const villageCount = PORTS.filter((p) => p.isVillage).length;
    return this.wrapModal('◆ 航海日誌與原版劇情進度', `
      <div class="card-sub">
        <div class="section-title">1994 原版劇本引擎（SNR${this.state.scenarioId}.DAT / .MES）</div>
        <div class="small-note">
          當前章節：<strong>第 ${this.state.scenarioChapter + 1} / ${scenFile?.chapterCount || '?'} 章</strong> ·
          已觸發事件旗標：<strong>${flagsSet}</strong> ·
          原版台詞庫：<strong>${scenFile?.lineCount || 0} 句</strong>
        </div>
      </div>
      ${ch ? `<div class="card-sub"><div class="section-title">航行階段目標：${ch.title}</div><div>${ch.objectiveText}</div><div class="small-note">獎勵：${ch.rewardGold}G / 聲望 +${ch.rewardFame}</div></div>` : '<div class="tag-ok">全部主線章節已達成！</div>'}
      <div class="small-note">已訪港口：${this.state.visitedPorts.length}/${realPortCount} 港（另 ${villageCount} 補給村） · 探索扇區：${this.state.exploredSectors.length}/${TOTAL_SECTORS} · COLONY 發現物：${this.state.discoveredIds.length}/${DISCOVERIES.length}</div>
      <div class="section-title">最近傳聞（${this.state.rumorsUnlocked.length}）</div>
      ${this.state.rumorsUnlocked.map((r) => `<div class="small-note">★ ${r}</div>`).join('') || '<div class="small-note">在酒館請水手喝酒或向女招待送禮可獲取獨家情報。</div>'}
      <div class="section-title">航行記錄</div>
      <div class="card-sub" style="max-height:150px;overflow-y:auto;">${logs}</div>
    `);
  }

  private modalWorldChart(): string {
    const pct = ((this.state.exploredSectors.length / TOTAL_SECTORS) * 100).toFixed(1);
    return this.wrapModal(`◆ 世界航海全图（战争迷雾 · 已探索 ${this.state.exploredSectors.length}/${TOTAL_SECTORS} 扇区 / ${pct}%）`, `
      <canvas class="worldchart-canvas" id="worldchart-canvas" width="540" height="270"></canvas>
      <div class="small-note">
        ■ 仅显示已探索扇区与已发现奇观（禁止预标未知发现物）。回港口【航海公会】可出售未呈报的 ${Math.max(0, this.state.exploredSectors.length - this.state.soldSectorsCount)} 个新扇区海图换取重金与声望！
      </div>
    `, { wide: true });
  }

  private modalCaptureLoot(): string {
    const b = this.state.battle;
    if (!b) return '';
    const rows = b.capturePool.map((c) => `
      <div class="table-row ship-opt">
        <span><strong>${c.name}</strong>（耐久 ${c.hull}/${c.maxHull}）</span>
        <span>船员 ${c.crew}</span>
        <span>火炮 ${c.cannons}</span>
        <span>掠夺 ${c.lootGold}G</span>
        <div class="btn-row">
          <button class="koei-btn sm primary" data-act="bCapture" data-id="${c.id}" ${this.state.fleet.length >= 5 ? 'disabled' : ''}>俘虏编队</button>
          <button class="koei-btn sm" data-act="bPlunder" data-id="${c.id}">掠夺财物</button>
        </div>
      </div>
    `).join('') || '<div class="tag-ok">全部战利品已处理完毕！</div>';
    return this.wrapModal(`◆ 海战大捷 · 战利品处置（当前舰队 ${this.state.fleet.length}/5）`, `
      <div class="small-note">已击败「${b.enemyName}」，获得赏金 ${b.bountyGold}G。请选择俘虏敌船（占用舰队槽位）或拆毁掠夺财物：</div>
      <div class="table-list">${rows}</div>
    `, {
      noClose: true,
      footer: `<span class="small-note">剩余待处理：${b.capturePool.length} 艘</span><button class="koei-btn primary" data-act="bFinish">返回外海</button>`,
    });
  }

  // ===== 10 ORTHODOX FACILITY MODALS =====
  private modalHarbor(): string {
    const p = getPort(this.state.currentPortId);
    const flag = this.state.fleet[0];
    const free = flag ? calcShipFreeCargo(flag) : 0;
    const officerOpts = (current: string | null) =>
      `<option value="">— 空缺 —</option>` +
      this.state.officers.map((oid) => `<option value="${oid}" ${current === oid ? 'selected' : ''}>${getOfficer(oid).name}</option>`).join('');
    return this.wrapModal(`⚓ ${p.name} · 港口栈桥`, `
      <div class="npc-bar">
        <img src="${getPortraitUrl('22', this.state.portraitMode)}" alt="港务官" />
        <p>船长，出港前务必配齐淡水、粮食、木材与炮弹（全部占用剩余货舱！当前旗舰余舱 <strong>${free}</strong>）。也可调整水手分工与副官任命。</p>
      </div>
      <div class="two-col">
        <div class="card-sub">
          <div class="section-title">补给装载（旗舰余舱 ${free}）</div>
          <div class="small-note">当前：水 ${flag.water} · 粮 ${flag.food} · 木 ${flag.lumber} · 弹 ${flag.ammo}</div>
          <div class="btn-row" style="flex-wrap:wrap;">
            <button class="koei-btn sm" data-act="buySupply" data-id="water">淡水+10 (10G)</button>
            <button class="koei-btn sm" data-act="buySupply" data-id="food">粮食+10 (20G)</button>
            <button class="koei-btn sm" data-act="buySupply" data-id="lumber">木材+5 (45G)</button>
            <button class="koei-btn sm" data-act="buySupply" data-id="ammo">炮弹+10 (60G)</button>
          </div>
          <button class="koei-btn sm primary" data-act="fillSupply">一键补足 20 日水粮</button>
        </div>
        <div class="card-sub">
          <div class="section-title">水手分工比例（合计 100%）</div>
          <div class="slider-row"><span>航行操帆</span><input type="range" min="10" max="80" value="${flag.crewRatio.sailing}" data-ratio="sailing" /><span>${flag.crewRatio.sailing}%</span></div>
          <div class="slider-row"><span>瞭望警戒</span><input type="range" min="10" max="80" value="${flag.crewRatio.lookout}" data-ratio="lookout" /><span>${flag.crewRatio.lookout}%</span></div>
          <div class="slider-row"><span>火炮操演</span><input type="range" min="10" max="80" value="${flag.crewRatio.gunnery}" data-ratio="gunnery" /><span>${flag.crewRatio.gunnery}%</span></div>
        </div>
      </div>
      <div class="card-sub">
        <div class="section-title">任命舰队核心副官</div>
        <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;">
          <label>大副 <select class="select-inline" data-role="firstMateId">${officerOpts(this.state.firstMateId)}</select></label>
          <label>会计 <select class="select-inline" data-role="accountantId">${officerOpts(this.state.accountantId)}</select></label>
          <label>领航员 <select class="select-inline" data-role="navigatorId">${officerOpts(this.state.navigatorId)}</select></label>
        </div>
      </div>
    `, {
      wide: true,
      footer: `<span class="small-note">船队 ${this.state.fleet.length}/5 艘 · 资金 ${this.state.gold}G</span><button class="koei-btn primary" data-act="departPort">▶ 扬帆出港</button>`,
    });
  }

  private modalMarket(): string {
    const p = getPort(this.state.currentPortId);
    const stats = getPortEffectiveStats(this.state, p.id);
    const tradeSkill = getBestSkill(this.state, 'trade');
    const hasPermit = (this.state.inventory['tax_permit'] || 0) > 0;
    const freeCargo = totalFreeCargo(this.state);
    // Show local specialties + high-demand goods + currently carried goods
    const showGoods = GOODS.filter((g) =>
      p.specialty.includes(g.id) ||
      g.originCultures.includes(p.culture) ||
      g.demandCultures.includes(p.culture) ||
      totalGoodInFleet(this.state, g.id) > 0,
    ).slice(0, 14);
    const rows = showGoods.map((g) => {
      const buyP = getGoodPrice(p, g, this.state.day, true, tradeSkill, hasPermit);
      const sellP = getGoodPrice(p, g, this.state.day, false, tradeSkill, hasPermit);
      const idxPct = Math.round((sellP / g.basePrice) * 100);
      const have = totalGoodInFleet(this.state, g.id);
      return `
        <div class="table-row market">
          <span><strong>${g.name}</strong> ${p.specialty.includes(g.id) ? '<span class="tag-ok">特产</span>' : ''}</span>
          <span>买 ${buyP}</span>
          <span>卖 ${sellP} (${idxPct}%)</span>
          <span>存 ${have}</span>
          <div class="btn-row">
            <button class="koei-btn sm" data-act="buyGood" data-id="${g.id}" data-qty="1">买1</button>
            <button class="koei-btn sm" data-act="buyGood" data-id="${g.id}" data-qty="10">买10</button>
            <button class="koei-btn sm primary" data-act="sellGood" data-id="${g.id}" data-qty="10" ${have <= 0 ? 'disabled' : ''}>卖10</button>
            <button class="koei-btn sm danger" data-act="sellAll" data-id="${g.id}" ${have <= 0 ? 'disabled' : ''}>全卖</button>
          </div>
        </div>
      `;
    }).join('');
    return this.wrapModal(`⚖ ${p.name} · 交易所（商业度 ${stats.commerce} · 关税 ${hasPermit ? '免税!' : '6%'}）`, `
      <div class="npc-bar">
        <img src="${getPortraitUrl('04', this.state.portraitMode)}" alt="掌柜" />
        <p>欢迎光临交易所！剩余可用货舱：<strong>${freeCargo}</strong> 吨。提示：购买「商业投资」可提升本港商业度与母国好感。</p>
      </div>
      <div class="table-row market head"><span>商品</span><span>买价</span><span>卖价(行情)</span><span>舱存</span><span>交易操作</span></div>
      <div class="table-list">${rows}</div>
    `, {
      wide: true,
      footer: `<span class="small-note">当前资金：${this.state.gold}G</span><button class="koei-btn primary" data-act="investCommerce">商业投资 500G（商业度+35）</button>`,
    });
  }

  private modalTavern(): string {
    const p = getPort(this.state.currentPortId);
    const flag = this.state.fleet[0];
    const hasScarf = (this.state.inventory['silk_scarf'] || 0) > 0;
    const hasRing = (this.state.inventory['ruby_ring'] || 0) > 0;
    const aff = this.state.waitressAffinity[p.id] || 0;
    const localOfficers = OFFICERS.filter((o) => !this.state.officers.includes(o.id) && (o.homePort === p.id || Math.abs(o.fee % 3) === p.portIndex % 3));
    const hireRows = localOfficers.map((o) => `
      <div class="table-row officer">
        <img src="${getPortraitUrl(o.kao, this.state.portraitMode)}" style="width:36px;height:45px;image-rendering:pixelated;border:1px solid #c9a156;" />
        <span><strong>${o.name}</strong> · ${o.role}</span>
        <span class="small-note">航${o.nav} 战${o.combat} 贸${o.trade} · 薪${o.salary}G/月</span>
        <div class="btn-row"><button class="koei-btn sm primary" data-act="hireOfficer" data-id="${o.id}">招募 ${o.fee}G</button></div>
      </div>
    `).join('') || '<div class="small-note">今日酒馆暂无空闲航海士。</div>';
    return this.wrapModal(`🍷 ${p.name} · 酒馆（士气 ${this.state.morale} · 女招待好感 ${aff}）`, `
      <div class="npc-bar">
        <img src="${getPortraitUrl('19', this.state.portraitMode)}" alt="女招待" />
        <p>远道而来的船长，想听听最新的发现物线索还是招募可靠的水手呢？送件小礼物的话，我或许知道点秘密喔。</p>
      </div>
      <div class="two-col">
        <div class="card-sub">
          <div class="section-title">打听情报与招待水手</div>
          <div class="btn-row" style="flex-wrap:wrap;">
            <button class="koei-btn sm" data-act="treatSailors">请水手喝酒 (60G)</button>
            <button class="koei-btn sm" data-act="giftWaitress" data-id="silk_scarf" ${!hasScarf ? 'disabled' : ''}>送丝绸围巾</button>
            <button class="koei-btn sm secret" data-act="giftWaitress" data-id="ruby_ring" ${!hasRing ? 'disabled' : ''}>送红宝石戒指</button>
          </div>
        </div>
        <div class="card-sub">
          <div class="section-title">水手招募（旗舰 ${flag.crew}/${flag.crewCap}）</div>
          <div class="btn-row" style="flex-wrap:wrap;">
            <button class="koei-btn sm primary" data-act="recruitCrew" data-qty="5">招 5 人 (50G)</button>
            <button class="koei-btn sm primary" data-act="recruitCrew" data-qty="15">招 15 人 (150G)</button>
            <button class="koei-btn sm" data-act="dismissCrew" data-qty="5">解雇 5 人</button>
          </div>
        </div>
      </div>
      <div class="section-title">酒馆中的航海士</div>
      <div class="table-list">${hireRows}</div>
    `, { wide: true });
  }

  private modalShipyard(): string {
    const p = getPort(this.state.currentPortId);
    const stats = getPortEffectiveStats(this.state, p.id);
    const cls = getShipClass(this.buildDraft.classId);
    const mat = getMaterial(this.buildDraft.materialId);
    const can = getCannon(this.buildDraft.cannonTypeId);
    const fig = getFigurehead(this.buildDraft.figureheadId);
    const crewCap = Math.max(cls.minCrewToSail, Math.min(cls.maxCrewCap, this.buildDraft.crewCap));
    const cannonCap = Math.max(0, Math.min(cls.maxCannonCap, cls.totalSpace - crewCap, this.buildDraft.cannonCap));
    const cargoCap = Math.max(20, cls.totalSpace - crewCap - cannonCap);
    const buildCost = Math.round(cls.price * mat.priceMult + cannonCap * can.pricePerUnit * 0.4 + fig.price);
    const activeShip: FleetShip = this.state.fleet[Math.min(this.selectedFleetIdx, this.state.fleet.length - 1)];
    const repairMissing = activeShip.maxHull - activeShip.hull;
    const repairCost = Math.round(repairMissing * 8);

    const classOpts = SHIP_CLASSES.map((s) =>
      `<option value="${s.id}" ${this.buildDraft.classId === s.id ? 'selected' : ''} ${s.minIndustry > stats.industry ? 'disabled' : ''}>${s.name} (${s.price}G · 工业≥${s.minIndustry})</option>`,
    ).join('');
    const matOpts = HULL_MATERIALS.map((m) =>
      `<option value="${m.id}" ${this.buildDraft.materialId === m.id ? 'selected' : ''} ${m.minIndustry > stats.industry ? 'disabled' : ''}>${m.name} (耐久×${m.hullMult} · 工业≥${m.minIndustry})</option>`,
    ).join('');
    const canOpts = CANNON_TYPES.map((c) =>
      `<option value="${c.id}" ${this.buildDraft.cannonTypeId === c.id ? 'selected' : ''}>${c.name} (射程${c.range})</option>`,
    ).join('');
    const figOpts = FIGUREHEADS.map((f) =>
      `<option value="${f.id}" ${this.buildDraft.figureheadId === f.id ? 'selected' : ''}>${f.name} (${f.price}G)</option>`,
    ).join('');

    return this.wrapModal(`📐 ${p.name} · 造船厂（工业度 ${stats.industry}）`, `
      <div class="npc-bar">
        <img src="${getPortraitUrl('06', this.state.portraitMode)}" alt="船匠" />
        <p>选材、定舱位、装火炮与船首像——每一艘远洋巨舰都能按船长的意愿亲手打造！</p>
      </div>
      <div class="two-col">
        <div class="card-sub">
          <div class="section-title">新建舰船（舰队 ${this.state.fleet.length}/5）</div>
          <label class="small-note">船型 <select class="select-inline" data-draft="classId">${classOpts}</select></label>
          <label class="small-note">材质 <select class="select-inline" data-draft="materialId">${matOpts}</select></label>
          <label class="small-note">火炮 <select class="select-inline" data-draft="cannonTypeId">${canOpts}</select></label>
          <label class="small-note">船首像 <select class="select-inline" data-draft="figureheadId">${figOpts}</select></label>
          <div class="slider-row"><span>水手舱(${cls.minCrewToSail}-${cls.maxCrewCap})</span><input type="range" min="${cls.minCrewToSail}" max="${cls.maxCrewCap}" value="${crewCap}" data-draft="crewCap" /><span>${crewCap}</span></div>
          <div class="slider-row"><span>炮舱(0-${cls.maxCannonCap})</span><input type="range" min="0" max="${cls.maxCannonCap}" value="${cannonCap}" data-draft="cannonCap" /><span>${cannonCap}</span></div>
          <div class="small-note">自动剩余货舱：<strong>${cargoCap}</strong> / 总空间 ${cls.totalSpace}</div>
          <button class="koei-btn primary" data-act="buildShip" ${this.state.fleet.length >= 5 || this.state.gold < buildCost ? 'disabled' : ''}>建造新船（${buildCost}G）</button>
        </div>
        <div class="card-sub">
          <div class="section-title">修理与改造现有船只</div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            ${this.state.fleet.map((s, i) => `<button class="koei-btn sm ${i === this.selectedFleetIdx ? 'active' : ''}" data-act="pickShipIdx" data-idx="${i}">${s.name}</button>`).join('')}
          </div>
          <div class="small-note">当前：${getShipClass(activeShip.classId).name} · 耐久 ${activeShip.hull}/${activeShip.maxHull} · 炮 ${activeShip.cannons}/${activeShip.cannonCap} (${getCannon(activeShip.cannonTypeId).name})</div>
          <div class="btn-row" style="flex-wrap:wrap;">
            <button class="koei-btn sm primary" data-act="repairShip" ${repairMissing <= 0 ? 'disabled' : ''}>完全修理 (${repairCost}G)</button>
            <button class="koei-btn sm" data-act="addCannons">装填火炮+4 (320G)</button>
            <button class="koei-btn sm danger" data-act="sellShip" ${this.state.fleet.length <= 1 ? 'disabled' : ''}>出售二手船</button>
          </div>
          <button class="koei-btn sm" data-act="investIndustry">工业投资 500G（工业度+40）</button>
        </div>
      </div>
    `, { wide: true });
  }

  private modalInn(): string {
    const p = getPort(this.state.currentPortId);
    const hasSave = hasSavedGame();
    return this.wrapModal(`🛏 ${p.name} · 旅馆`, `
      <div class="npc-bar">
        <img src="${getPortraitUrl('19', this.state.portraitMode)}" alt="店主" />
        <p>船长辛苦了！在此歇息可恢复全额体力。另外……听说每到<strong>凌晨 02:00</strong>，城西的道具店会悄悄打开侧门喔。</p>
      </div>
      <div class="cmd-menu-grid">
        <button class="koei-btn primary" data-act="restTo" data-hour="6">歇息至黎明（06:00 · 30G）</button>
        <button class="koei-btn" data-act="restTo" data-hour="20">歇息至夜晚（20:00 · 30G）</button>
        <button class="koei-btn secret" data-act="restTo" data-hour="2">◆ 歇息至凌晨（02:00 · 密商！）</button>
        <button class="koei-btn" data-act="saveQuick">手动存档</button>
        ${hasSave ? '<button class="koei-btn" data-act="loadQuick">读取存档</button>' : ''}
      </div>
    `, { narrow: true });
  }

  private modalBank(): string {
    const p = getPort(this.state.currentPortId);
    return this.wrapModal(`🏦 ${p.name} · 银行（每日计息）`, `
      <div class="two-col">
        <div class="card-sub">
          <div class="section-title">活期存款（日息 0.1%）</div>
          <div>当前存款：<strong>${this.state.bankDeposit}G</strong></div>
          <div class="btn-row" style="flex-wrap:wrap;">
            <button class="koei-btn sm primary" data-act="bankOp" data-op="dep500">存 500G</button>
            <button class="koei-btn sm" data-act="bankOp" data-op="depAll">全存</button>
            <button class="koei-btn sm" data-act="bankOp" data-op="wd500">取 500G</button>
            <button class="koei-btn sm" data-act="bankOp" data-op="wdAll">全取</button>
          </div>
        </div>
        <div class="card-sub">
          <div class="section-title">航海贷款（日息 0.25%）</div>
          <div>当前负债：<strong>${this.state.bankLoan}G</strong> ${this.state.bankLoan > 0 ? `(到期日 D${this.state.loanDueDay})` : ''}</div>
          <div class="btn-row" style="flex-wrap:wrap;">
            <button class="koei-btn sm primary" data-act="bankOp" data-op="loan1000">借 1,000G</button>
            <button class="koei-btn sm" data-act="bankOp" data-op="repay500">还 500G</button>
            <button class="koei-btn sm danger" data-act="bankOp" data-op="repayAll">还清贷款</button>
          </div>
        </div>
      </div>
      <div class="small-note">手头现金：${this.state.gold}G</div>
    `);
  }

  private modalItemShop(): string {
    const p = getPort(this.state.currentPortId);
    const isSecret = this.state.hour === 2;
    const baseStock = ITEMS.filter((it) => (isSecret ? true : !it.secretOnly));
    const stock = this.itemShopFilter === 'all'
      ? baseStock
      : baseStock.filter((it) => it.category === this.itemShopFilter);
    const rows = stock.slice(0, 40).map((it) => {
      const owned = this.state.inventory[it.id] || 0;
      return `
        <div class="table-row item">
          <span><strong>${it.name}</strong> ${it.secretOnly ? '<span class="tag-secret">深夜限定</span>' : ''} ${owned > 0 ? `<span class="small-note">(持${owned})</span>` : ''}</span>
          <span>${it.price}G</span>
          <span class="small-note">${it.desc}</span>
          <div class="btn-row">
            <button class="koei-btn sm ${it.secretOnly ? 'secret' : 'primary'}" data-act="buyItem" data-id="${it.id}" ${this.state.gold < it.price ? 'disabled' : ''}>購買</button>
          </div>
        </div>
      `;
    }).join('');
    const tabs: Array<[typeof this.itemShopFilter, string]> = [
      ['all', `全部(${baseStock.length})`],
      ['sword', '武器'],
      ['armor', '防具'],
      ['nav', '航海具'],
      ['gift', '禮物'],
      ['consumable', '消耗品'],
    ];
    return this.wrapModal(
      isSecret ? `◆ ${p.name} · 道具店【深夜密商 02:00】` : `🗡 ${p.name} · 道具店（原版 100 道具庫）`,
      `
        ${isSecret ? '<div class="banner-secret">◆ 深夜 02:00 秘密營業中！原版傳說名劍、盔甲、航海儀器與免稅許可證限時現身！</div>' : ''}
        <div class="btn-row" style="flex-wrap:wrap;">
          ${tabs.map(([k, lbl]) => `<button class="koei-btn sm ${this.itemShopFilter === k ? 'active' : ''}" data-act="itemFilter" data-id="${k}">${lbl}</button>`).join('')}
        </div>
        <div class="table-list">${rows}</div>
      `,
      { wide: true, secret: isSecret, footer: `<span class="small-note">當前資金：${this.state.gold}G · 顯示 ${Math.min(40, stock.length)}/${stock.length} 件</span>` },
    );
  }

  private modalGuild(): string {
    const p = getPort(this.state.currentPortId);
    const unsold = Math.max(0, this.state.exploredSectors.length - this.state.soldSectorsCount);
    const chartValue = unsold * 18;
    const chartFame = Math.floor(unsold * 1.6);
    const qRows = QUEST_TEMPLATES.map((q) => {
      const accepted = this.state.activeQuests.some((a) => a.templateId === q.id);
      const done = this.state.completedQuestIds.includes(q.id);
      let ready = false;
      if (accepted && !done) {
        if (q.type === 'bounty' && this.state.bountiesWon >= 1) ready = true;
        if (q.type === 'discovery' && q.targetDiscovery && this.state.discoveredIds.includes(q.targetDiscovery)) ready = true;
        if (q.type === 'chart' && this.state.soldSectorsCount >= 60) ready = true;
        if (q.type === 'trade' && q.targetPort === p.id && q.targetGood && totalGoodInFleet(this.state, q.targetGood) >= (q.targetQty || 1)) ready = true;
      }
      return `
        <div class="table-row item">
          <span><strong>${q.title}</strong></span>
          <span>${q.rewardGold}G</span>
          <span class="small-note">${q.desc}</span>
          <div class="btn-row">
            ${done ? '<span class="tag-ok">已完成</span>' : ready
              ? `<button class="koei-btn sm primary" data-act="claimQuest" data-id="${q.id}">领奖</button>`
              : accepted ? '<span class="small-note">进行中</span>'
              : `<button class="koei-btn sm" data-act="acceptQuest" data-id="${q.id}">承接</button>`}
          </div>
        </div>
      `;
    }).join('');
    return this.wrapModal(`🛡 ${p.name} · 航海公会`, `
      <div class="npc-bar">
        <img src="${getPortraitUrl('07', this.state.portraitMode)}" alt="会长" />
        <p>航海家，公会高价收购你新测绘的未知海域海图！也可以在此承接贸易、讨伐与探索委托。</p>
      </div>
      <div class="card-sub">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span><strong>呈报新海图</strong>（未出售新扇区：<strong>${unsold}</strong> 个）</span>
          <button class="koei-btn sm primary" data-act="sellCharts" ${unsold < 1 ? 'disabled' : ''}>出售海图（+${chartValue}G / +${chartFame}声望）</button>
        </div>
      </div>
      <div class="section-title">公会委托榜</div>
      <div class="table-list">${qRows}</div>
    `, { wide: true });
  }

  private modalPalace(): string {
    const p = getPort(this.state.currentPortId);
    const natRows = ALL_NATIONS.map((nid) => {
      const n = NATIONS[nid];
      const rel = this.state.nationRelations[nid];
      return `<div class="table-row" style="grid-template-columns:1fr 80px 120px;"><span><span class="nation-flag" style="background:${n.color}">${n.flag}</span>${n.name}</span><span>友好度 ${rel}</span><span>${rel >= 60 ? '同盟友邦' : rel >= 20 ? '友好通商' : '中立'}</span></div>`;
    }).join('');
    return this.wrapModal(`👑 ${p.name} · 王宫`, `
      <div class="npc-bar">
        <img src="${getPortraitUrl('20', this.state.portraitMode)}" alt="总督" />
        <p>尊贵的 <strong>${getRankTitle(this.state.fame)}</strong>，当前声望 <strong>${this.state.fame}</strong>。继续探索新航路、提升本国商业与工业度，王室必有厚赏。</p>
      </div>
      <div class="section-title">各国势力外交友好度</div>
      <div class="table-list">${natRows}</div>
    `);
  }

  private modalChurch(): string {
    const p = getPort(this.state.currentPortId);
    return this.wrapModal(`✝ ${p.name} · 教会`, `
      <div class="card-sub">
        <div>愿星辰与海风庇佑远航者。当前运气指数：<strong>${this.state.luck}</strong> · 舰队士气：<strong>${this.state.morale}</strong></div>
        <div class="btn-row" style="margin-top:6px;">
          <button class="koei-btn primary" data-act="churchPray">虔诚祈祷（士气+6 / 运气+2）</button>
          <button class="koei-btn" data-act="churchDonate">奉献捐款 200G（运气+8 / 声望+25）</button>
        </div>
      </div>
    `, { narrow: true });
  }

  private drawModalCanvases(): void {
    // 1. Town Minimap Canvas (96x96 PORTMAP)
    const mm = document.getElementById('town-minimap-canvas') as HTMLCanvasElement | null;
    if (mm && this.portTown.isLoaded()) {
      const ctx = mm.getContext('2d')!;
      const map = this.portTown.getActiveMapSlice(this.state.currentPortId);
      if (map) {
        for (let y = 0; y < PORT_MAP_SIZE; y++) {
          for (let x = 0; x < PORT_MAP_SIZE; x++) {
            const tid = map[y * PORT_MAP_SIZE + x];
            if (tid === 63) ctx.fillStyle = '#265896';
            else if (this.portTown.isWalkableTile(tid)) ctx.fillStyle = tid <= 5 ? '#d8c296' : '#a8bd98';
            else ctx.fillStyle = '#6c5244';
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
      for (const d of this.portTown.getDoors(this.state.currentPortId)) {
        ctx.fillStyle = '#241d22';
        ctx.fillRect(d.x - 1, d.y - 1, 3, 3);
        ctx.fillStyle = d.facilityId === 'itemshop' && this.state.hour === 2 ? '#e08eff' : '#ffdf6b';
        ctx.fillRect(d.x, d.y, 1, 1);
      }
      ctx.fillStyle = '#78f0ff';
      ctx.fillRect(Math.round(this.state.walkerX) - 1, Math.round(this.state.walkerY) - 1, 3, 3);
    }

    // 2. Global Fog-of-War World Chart Canvas (540x270)
    const wc = document.getElementById('worldchart-canvas') as HTMLCanvasElement | null;
    if (wc) {
      const ctx = wc.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      const base = this.renderer.getWorldBaseCanvas();
      if (base) ctx.drawImage(base, 0, 0, base.width, base.height, 0, 0, 540, 270);
      // Draw Fog of War over unexplored sectors
      const exp = new Set(this.state.exploredSectors);
      for (let sr = 0; sr < SECTOR_ROWS; sr++) {
        for (let sc = 0; sc < SECTOR_COLS; sc++) {
          if (!exp.has(sr * SECTOR_COLS + sc)) {
            ctx.fillStyle = 'rgba(30, 24, 34, 0.86)';
            ctx.fillRect(sc * 6, sr * 6, 6, 6);
          }
        }
      }
      // Plot visited / explored ports
      for (const p of PORTS) {
        const sid = Math.floor(p.wy / 12) * SECTOR_COLS + Math.floor(p.wx / 12);
        if (!exp.has(sid) && !this.state.visitedPorts.includes(p.id)) continue;
        ctx.fillStyle = this.state.visitedPorts.includes(p.id) ? '#ffdf6b' : '#d2c29d';
        ctx.fillRect(Math.round(p.wx / 2) - 2, Math.round(p.wy / 2) - 2, 4, 4);
      }
      // Plot discovered wonders ONLY
      for (const d of DISCOVERIES) {
        if (!this.state.discoveredIds.includes(d.id)) continue;
        ctx.fillStyle = '#7bf5b8';
        ctx.fillRect(Math.round(d.wx / 2) - 2, Math.round(d.wy / 2) - 2, 4, 4);
      }
      // Player ship dot
      ctx.fillStyle = '#ff6b5b';
      ctx.fillRect(Math.round(this.state.shipX / 2) - 3, Math.round(this.state.shipY / 2) - 3, 6, 6);
    }
  }

  private bindDoorPrompt(): void {
    const btn = this.root.querySelector('[data-act="enterNear"]') as HTMLElement | null;
    if (btn) {
      btn.onclick = () => {
        const id = btn.dataset.id as FacilityId;
        this.tryEnterFacility(id);
      };
    }
  }

  private bindEvents(): void {
    this.root.querySelectorAll('[data-act]').forEach((el) => {
      const h = el as HTMLElement;
      h.addEventListener('click', (e) => {
        const act = h.dataset.act!;
        if (act === 'backdropClose') {
          if (e.target !== h) return;
          this.state.modal = null;
          this.render();
          return;
        }
        e.stopPropagation();
        seaAudio.unlock();
        this.handleAction(act, h.dataset.id || '', h.dataset.qty || '', h.dataset.idx || '', h.dataset.hour || '', h.dataset.op || '');
      });
    });

    // Crew ratio sliders in Harbor
    this.root.querySelectorAll('input[data-ratio]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const t = e.target as HTMLInputElement;
        const flag = this.state.fleet[0];
        if (!flag) return;
        const key = t.dataset.ratio as 'sailing' | 'lookout' | 'gunnery';
        const val = Math.max(10, Math.min(80, parseInt(t.value, 10) || 30));
        const rem = 100 - val;
        const others = (['sailing', 'lookout', 'gunnery'] as const).filter((k) => k !== key);
        flag.crewRatio[key] = val;
        flag.crewRatio[others[0]] = Math.floor(rem / 2);
        flag.crewRatio[others[1]] = rem - flag.crewRatio[others[0]];
        this.render();
      });
    });

    // Officer role dropdowns in Harbor
    this.root.querySelectorAll('select[data-role]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const t = e.target as HTMLSelectElement;
        const role = t.dataset.role as 'firstMateId' | 'accountantId' | 'navigatorId';
        this.state[role] = t.value || null;
        seaAudio.playClick();
        this.render();
      });
    });

    // Shipyard build draft controls
    this.root.querySelectorAll('[data-draft]').forEach((ctrl) => {
      ctrl.addEventListener('change', (e) => {
        const t = e.target as HTMLInputElement | HTMLSelectElement;
        const key = t.dataset.draft as keyof typeof this.buildDraft;
        if (key === 'crewCap' || key === 'cannonCap') {
          this.buildDraft[key] = parseInt(t.value, 10) || 0;
        } else {
          this.buildDraft[key] = t.value;
          if (key === 'classId') {
            const cls = getShipClass(t.value);
            this.buildDraft.crewCap = cls.defaultCrew;
            this.buildDraft.cannonCap = cls.defaultCannon;
          }
        }
        this.render();
      });
    });
  }

  private handleAction(act: string, id: string, qtyStr: string, idxStr: string, hourStr: string, op: string): void {
    const s = this.state;
    const p = getPort(s.currentPortId);
    const qty = parseInt(qtyStr, 10) || 1;

    switch (act) {
      case 'newGame':
        s.screen = 'charSelect';
        seaAudio.playClick();
        break;
      case 'backTitle':
        s.screen = 'title';
        break;
      case 'continueSave': {
        const loaded = loadGame();
        if (loaded) {
          this.onLoadState(loaded);
          seaAudio.playFanfare();
          return;
        }
        break;
      }
      case 'pickHero': {
        const fresh = createInitialState(id);
        fresh.portraitMode = s.portraitMode;
        fresh.soundOn = s.soundOn;
        Object.assign(s, fresh);
        this.portTown.spawnAtHarbor(s);
        seaAudio.playFanfare();
        // Load authentic 1994 SNR{1..6}.DAT & .MES and launch REAL opening scene!
        sndtVm.preloadForHero(s.scenarioId).then(() => {
          const sess = sndtVm.triggerOpeningEvent(s);
          if (sess) {
            seaAudio.playBgm('port');
            this.render();
            return;
          }
          // Safety fallback if trigger had zero dialogue beats
          s.screen = 'harbor';
          this.portTown.spawnAtHarbor(s);
          this.render();
        });
        return;
      }
      case 'sndtNext': {
        const res = sndtVm.nextBeat(s);
        if (res.done) {
          if (res.afterAction === 'departPort') {
            this.finishDepartPort();
            return;
          }
          s.screen = 'harbor';
          if (res.afterAction === 'enterFacility' && res.afterFacility) {
            s.modal = res.afterFacility;
            if (res.afterFacility === 'tavern') seaAudio.playBgm('tavern');
          } else {
            this.portTown.spawnAtHarbor(s);
            seaAudio.playBgm('port');
          }
        }
        seaAudio.playClick();
        break;
      }
      case 'sndtSkip': {
        const sess = s.sndtSession;
        const after = sess?.afterAction || 'harbor';
        const fac = sess?.afterFacility;
        s.sndtSession = null;
        if (after === 'departPort') {
          this.finishDepartPort();
          return;
        }
        s.screen = 'harbor';
        if (after === 'enterFacility' && fac) s.modal = fac;
        else this.portTown.spawnAtHarbor(s);
        seaAudio.playClick();
        break;
      }
      case 'itemFilter':
        this.itemShopFilter = id as typeof this.itemShopFilter;
        seaAudio.playClick();
        break;
      case 'csChoice': {
        if (!s.cutscene) break;
        const beat = s.cutscene.beats[s.cutscene.index];
        const c = beat.choices?.[parseInt(idxStr, 10)];
        if (c) {
          if (c.bonusGold) s.gold += c.bonusGold;
          if (c.bonusFame) s.fame += c.bonusFame;
          if (c.bonusMorale) s.morale = Math.min(100, s.morale + c.bonusMorale);
          s.cutscene.choiceReply = {
            speaker: c.replySpeaker || beat.speaker,
            kao: c.replyKao || beat.kao,
            text: c.reply,
          };
          seaAudio.playCoin();
        }
        break;
      }
      case 'csNext': {
        if (!s.cutscene) break;
        s.cutscene.choiceReply = null;
        s.cutscene.index += 1;
        if (s.cutscene.index >= s.cutscene.beats.length) {
          const after = s.cutscene.afterAction;
          if (s.cutscene.onCompleteChapter) {
            if (after === 'ending') s.storyCompleted = true;
            else s.chapter += 1;
          }
          s.cutscene = null;
          if (after === 'ending') s.screen = 'ending';
          else {
            s.screen = 'harbor';
            this.portTown.spawnAtHarbor(s);
          }
        }
        seaAudio.playClick();
        break;
      }
      case 'continueFree':
        s.screen = 'harbor';
        break;
      case 'togglePortrait':
        s.portraitMode = s.portraitMode === 'hd' ? 'dos' : 'hd';
        seaAudio.playClick();
        break;
      case 'toggleSound':
        s.soundOn = !s.soundOn;
        seaAudio.setMuted(!s.soundOn);
        if (s.soundOn) seaAudio.playBgm(s.screen === 'world' ? 'ocean' : s.screen === 'battle' ? 'battle' : s.screen === 'duel' ? 'duel' : 'port');
        break;
      case 'openModal':
        s.modal = id as GameState['modal'];
        seaAudio.playClick();
        break;
      case 'closeModal':
        s.modal = null;
        seaAudio.playClick();
        break;
      case 'enterNear':
        this.tryEnterFacility(id as FacilityId);
        return;
      case 'walkToFac':
        this.portTown.walkToFacility(s, id as FacilityId);
        s.modal = null;
        pushLog(s, `步行前往「${getFacility(id as FacilityId).name}」……`);
        seaAudio.playClick();
        break;
      case 'departPort':
        this.departPort();
        return;
      case 'saveQuick':
        saveGame(s);
        pushLog(s, '航海进度已保存！');
        seaAudio.playCoin();
        break;
      case 'loadQuick': {
        const loaded = loadGame();
        if (loaded) {
          this.onLoadState(loaded);
          seaAudio.playFanfare();
          return;
        }
        break;
      }
      // Harbor supplies
      case 'buySupply': {
        const f = s.fleet[0];
        if (!f) break;
        const cfg: Record<string, { amt: number; cost: number; label: string }> = {
          water: { amt: 10, cost: 10, label: '淡水' },
          food: { amt: 10, cost: 20, label: '粮食' },
          lumber: { amt: 5, cost: 45, label: '木材' },
          ammo: { amt: 10, cost: 60, label: '炮弹' },
        };
        const item = cfg[id];
        if (!item) break;
        const free = calcShipFreeCargo(f);
        const add = Math.min(free, item.amt);
        if (add <= 0) {
          pushLog(s, '货舱已满！请腾出空间或改造货舱。');
          break;
        }
        if (s.gold < item.cost) {
          pushLog(s, '资金不足！');
          break;
        }
        s.gold -= item.cost;
        if (id === 'water') f.water += add;
        if (id === 'food') f.food += add;
        if (id === 'lumber') f.lumber += add;
        if (id === 'ammo') f.ammo += add;
        pushLog(s, `装填 ${item.label} +${add}（花费 ${item.cost}G）。`);
        seaAudio.playCoin();
        break;
      }
      case 'fillSupply': {
        const f = s.fleet[0];
        if (!f) break;
        const needW = Math.max(0, 40 - f.water);
        const needF = Math.max(0, 40 - f.food);
        const free = calcShipFreeCargo(f);
        const addW = Math.min(free, needW);
        const addF = Math.min(free - addW, needF);
        const cost = addW + addF * 2;
        if (s.gold >= cost) {
          s.gold -= cost;
          f.water += addW;
          f.food += addF;
          pushLog(s, `补足淡水 +${addW}、粮食 +${addF}（-${cost}G）。`);
          seaAudio.playCoin();
        }
        break;
      }
      // Market
      case 'buyGood': {
        const g = getGood(id);
        const price = getGoodPrice(p, g, s.day, true, getBestSkill(s, 'trade'), (s.inventory['tax_permit'] || 0) > 0);
        const maxAfford = Math.floor(s.gold / price);
        const put = Math.min(qty, maxAfford, totalFreeCargo(s));
        if (put <= 0) {
          pushLog(s, '资金或剩余货舱不足！');
          break;
        }
        const added = addGoodToFleet(s, id, put);
        s.gold -= added * price;
        advanceClock(s, 15);
        pushLog(s, `购入 ${g.name} ×${added}（-${added * price}G）。`);
        seaAudio.playCoin();
        this.checkStoryAdvance();
        break;
      }
      case 'sellGood':
      case 'sellAll': {
        const g = getGood(id);
        const have = totalGoodInFleet(s, id);
        const take = act === 'sellAll' ? have : Math.min(have, qty);
        if (take <= 0) break;
        const price = getGoodPrice(p, g, s.day, false, getBestSkill(s, 'trade'), (s.inventory['tax_permit'] || 0) > 0);
        removeGoodFromFleet(s, id, take);
        s.gold += take * price;
        advanceClock(s, 15);
        pushLog(s, `售出 ${g.name} ×${take}（+${take * price}G）。`);
        seaAudio.playCoin();
        this.checkStoryAdvance();
        break;
      }
      case 'investCommerce': {
        if (s.gold < 500) break;
        s.gold -= 500;
        const inv = s.portInvestments[p.id] || { commerce: 0, industry: 0 };
        inv.commerce += 35;
        s.portInvestments[p.id] = inv;
        s.nationRelations[p.nation] = Math.min(100, s.nationRelations[p.nation] + 4);
        s.fame += 15;
        pushLog(s, `投资 ${p.name} 商业 500G！商业度 +35，${NATIONS[p.nation].name}好感 +4。`);
        seaAudio.playCoin();
        break;
      }
      // Tavern
      case 'treatSailors': {
        if (s.gold < 60) break;
        s.gold -= 60;
        s.morale = Math.min(100, s.morale + 8);
        advanceClock(s, 30);
        const undisc = DISCOVERIES.find((d) => !s.discoveredIds.includes(d.id) && !s.rumorsUnlocked.includes(`${d.name}：${d.hint}`));
        if (undisc) {
          const r = `${undisc.name}：${undisc.hint}`;
          s.rumorsUnlocked.push(r);
          pushLog(s, `请水手喝酒士气+8！听到传闻：「${r}」`);
        } else {
          pushLog(s, '请水手痛饮一番，士气 +8！');
        }
        seaAudio.playCoin();
        break;
      }
      case 'giftWaitress': {
        if ((s.inventory[id] || 0) <= 0) break;
        s.inventory[id] -= 1;
        s.waitressAffinity[p.id] = (s.waitressAffinity[p.id] || 0) + (id === 'ruby_ring' ? 40 : 18);
        const undisc = DISCOVERIES.find((d) => !s.discoveredIds.includes(d.id) && !s.rumorsUnlocked.includes(`${d.name}：${d.hint}`));
        if (undisc) {
          const r = `${undisc.name}：${undisc.hint}`;
          s.rumorsUnlocked.push(r);
          pushLog(s, `女招待嫣然一笑，悄悄告诉你秘密：「${r}」`);
        } else {
          s.rumorsUnlocked.push('道具店传闻：每逢凌晨 02:00 城西道具店会悄悄出售传说兵器与免税证！');
          pushLog(s, '女招待低声提醒：「凌晨 02:00 记得去道具店看看！」');
        }
        seaAudio.playBell();
        break;
      }
      case 'recruitCrew': {
        const f = s.fleet[0];
        const canAdd = Math.min(qty, f.crewCap - f.crew);
        const cost = canAdd * 10;
        if (canAdd <= 0 || s.gold < cost) break;
        s.gold -= cost;
        f.crew += canAdd;
        pushLog(s, `招募水手 ${canAdd} 名（-${cost}G）。`);
        seaAudio.playCoin();
        break;
      }
      case 'dismissCrew': {
        const f = s.fleet[0];
        const minC = getShipClass(f.classId).minCrewToSail;
        f.crew = Math.max(minC, f.crew - qty);
        pushLog(s, `解雇多余水手，当前 ${f.crew} 名。`);
        break;
      }
      case 'hireOfficer': {
        const o = getOfficer(id);
        if (s.gold < o.fee || s.officers.includes(id)) break;
        s.gold -= o.fee;
        s.officers.push(id);
        pushLog(s, `招募航海士「${o.name}」（${o.role}）！`);
        seaAudio.playFanfare();
        break;
      }
      // Shipyard
      case 'pickShipIdx':
        this.selectedFleetIdx = parseInt(idxStr, 10) || 0;
        break;
      case 'buildShip': {
        if (s.fleet.length >= 5) break;
        const cls = getShipClass(this.buildDraft.classId);
        const mat = getMaterial(this.buildDraft.materialId);
        const can = getCannon(this.buildDraft.cannonTypeId);
        const fig = getFigurehead(this.buildDraft.figureheadId);
        const crewCap = Math.max(cls.minCrewToSail, Math.min(cls.maxCrewCap, this.buildDraft.crewCap));
        const cannonCap = Math.max(0, Math.min(cls.maxCannonCap, cls.totalSpace - crewCap, this.buildDraft.cannonCap));
        const cargoCap = Math.max(20, cls.totalSpace - crewCap - cannonCap);
        const cost = Math.round(cls.price * mat.priceMult + cannonCap * can.pricePerUnit * 0.4 + fig.price);
        if (s.gold < cost) break;
        s.gold -= cost;
        const ship = createShip(`ship_${Date.now()}`, `${cls.name}#${s.fleet.length + 1}`, cls.id, mat.id, can.id, fig.id);
        ship.crewCap = crewCap;
        ship.cannonCap = cannonCap;
        ship.cargoCap = cargoCap;
        ship.crew = Math.min(crewCap, cls.minCrewToSail + 8);
        ship.cannons = Math.min(cannonCap, Math.floor(cannonCap * 0.5));
        s.fleet.push(ship);
        advanceClock(s, 180);
        pushLog(s, `在 ${p.name} 造船厂建成「${ship.name}」（${mat.name} / 货舱 ${cargoCap}）！`);
        seaAudio.playFanfare();
        this.checkStoryAdvance();
        break;
      }
      case 'repairShip': {
        const sh = s.fleet[Math.min(this.selectedFleetIdx, s.fleet.length - 1)];
        const cost = (sh.maxHull - sh.hull) * 8;
        if (cost <= 0 || s.gold < cost) break;
        s.gold -= cost;
        sh.hull = sh.maxHull;
        pushLog(s, `${sh.name} 已完全修复！`);
        seaAudio.playCoin();
        break;
      }
      case 'addCannons': {
        const sh = s.fleet[Math.min(this.selectedFleetIdx, s.fleet.length - 1)];
        const add = Math.min(4, sh.cannonCap - sh.cannons);
        if (add <= 0 || s.gold < 320) break;
        s.gold -= 320;
        sh.cannons += add;
        pushLog(s, `${sh.name} 加装火炮 +${add} 门。`);
        seaAudio.playCannon();
        break;
      }
      case 'sellShip': {
        if (s.fleet.length <= 1) break;
        const idx = Math.min(this.selectedFleetIdx, s.fleet.length - 1);
        const [removed] = s.fleet.splice(idx, 1);
        const refund = Math.round(getShipClass(removed.classId).price * 0.55);
        s.gold += refund;
        this.selectedFleetIdx = 0;
        pushLog(s, `出售二手船「${removed.name}」获 ${refund}G。`);
        seaAudio.playCoin();
        break;
      }
      case 'investIndustry': {
        if (s.gold < 500) break;
        s.gold -= 500;
        const inv = s.portInvestments[p.id] || { commerce: 0, industry: 0 };
        inv.industry += 40;
        s.portInvestments[p.id] = inv;
        s.fame += 15;
        pushLog(s, `投资 ${p.name} 工业 500G！工业度 +40。`);
        seaAudio.playCoin();
        break;
      }
      // Inn
      case 'restTo': {
        if (s.gold < 30) break;
        s.gold -= 30;
        const target = parseInt(hourStr, 10);
        const curMin = s.hour * 60 + s.minute;
        const tgtMin = target * 60;
        const delta = tgtMin > curMin ? tgtMin - curMin : 1440 - curMin + tgtMin;
        advanceClock(s, delta);
        s.playerHp = s.playerMaxHp;
        s.fatigue = 0;
        saveGame(s);
        pushLog(s, `在旅馆歇息至 ${String(s.hour).padStart(2, '0')}:00，体力完全恢复并自动存档。`);
        seaAudio.playBell();
        break;
      }
      // Bank
      case 'bankOp': {
        if (op === 'dep500' && s.gold >= 500) { s.gold -= 500; s.bankDeposit += 500; }
        if (op === 'depAll' && s.gold > 0) { s.bankDeposit += s.gold; s.gold = 0; }
        if (op === 'wd500' && s.bankDeposit >= 500) { s.bankDeposit -= 500; s.gold += 500; }
        if (op === 'wdAll' && s.bankDeposit > 0) { s.gold += s.bankDeposit; s.bankDeposit = 0; }
        if (op === 'loan1000') { s.bankLoan += 1000; s.gold += 1000; s.loanDueDay = s.day + 90; }
        if (op === 'repay500' && s.gold >= 500 && s.bankLoan > 0) {
          const pay = Math.min(500, s.bankLoan);
          s.gold -= pay; s.bankLoan -= pay;
        }
        if (op === 'repayAll' && s.bankLoan > 0 && s.gold >= s.bankLoan) {
          s.gold -= s.bankLoan; s.bankLoan = 0;
        }
        seaAudio.playCoin();
        break;
      }
      // Item Shop
      case 'buyItem': {
        const it = getItem(id);
        if (s.gold < it.price) break;
        s.gold -= it.price;
        s.inventory[id] = (s.inventory[id] || 0) + 1;
        if (it.category === 'sword' && !s.equippedSword) s.equippedSword = id;
        if (it.category === 'armor' && !s.equippedArmor) s.equippedArmor = id;
        pushLog(s, `购入「${it.name}」（-${it.price}G）！`);
        seaAudio.playCoin();
        break;
      }
      case 'equipItem': {
        const it = getItem(id);
        if (it.category === 'sword') s.equippedSword = id;
        if (it.category === 'armor') s.equippedArmor = id;
        pushLog(s, `已装备「${it.name}」。`);
        seaAudio.playClick();
        break;
      }
      case 'useBalm': {
        if ((s.inventory['balm'] || 0) <= 0) break;
        s.inventory['balm'] -= 1;
        s.playerHp = s.playerMaxHp;
        pushLog(s, '使用疗伤药膏，体力恢复至满值！');
        seaAudio.playBell();
        break;
      }
      // Guild
      case 'sellCharts': {
        const unsold = Math.max(0, s.exploredSectors.length - s.soldSectorsCount);
        if (unsold <= 0) break;
        const gold = unsold * 18;
        const fame = Math.floor(unsold * 1.6);
        s.soldSectorsCount = s.exploredSectors.length;
        s.gold += gold;
        s.fame += fame;
        pushLog(s, `向公会出售 ${unsold} 扇区新海图：+${gold}G、声望 +${fame}！`);
        seaAudio.playFanfare();
        this.checkStoryAdvance();
        break;
      }
      case 'acceptQuest':
        s.activeQuests.push({ templateId: id, acceptedDay: s.day });
        pushLog(s, `承接委托：${QUEST_TEMPLATES.find((q) => q.id === id)?.title}`);
        seaAudio.playClick();
        break;
      case 'claimQuest': {
        const q = QUEST_TEMPLATES.find((x) => x.id === id);
        if (!q) break;
        if (q.type === 'trade' && q.targetGood && q.targetQty) {
          removeGoodFromFleet(s, q.targetGood, q.targetQty);
        }
        s.gold += q.rewardGold;
        s.fame += q.rewardFame;
        s.completedQuestIds.push(id);
        s.activeQuests = s.activeQuests.filter((a) => a.templateId !== id);
        pushLog(s, `完成委托「${q.title}」：+${q.rewardGold}G、声望 +${q.rewardFame}！`);
        seaAudio.playFanfare();
        this.checkStoryAdvance();
        break;
      }
      // Church
      case 'churchPray':
        s.morale = Math.min(100, s.morale + 6);
        s.luck = Math.min(100, s.luck + 2);
        advanceClock(s, 30);
        pushLog(s, '在教会虔诚祈祷，士气 +6、运气 +2。');
        seaAudio.playBell();
        break;
      case 'churchDonate':
        if (s.gold < 200) break;
        s.gold -= 200;
        s.luck = Math.min(100, s.luck + 8);
        s.fame += 25;
        pushLog(s, '向教会捐款 200G，运气 +8、声望 +25。');
        seaAudio.playBell();
        break;
      // Sea commands
      case 'seaMeasure':
        this.sailing.cmdMeasure(s);
        seaAudio.playClick();
        break;
      case 'seaLookout':
        this.sailing.cmdLookout(s);
        seaAudio.playBell();
        this.checkStoryAdvance();
        break;
      case 'seaLand':
      case 'seaLandQuick':
        this.tryDockOrLandPublic();
        return;
      case 'setZoom':
        s.worldZoom = parseFloat(id || '5.5');
        seaAudio.playClick();
        this.updateLiveHud();
        return;
      case 'seaAnchor':
        this.sailing.cmdToggleAnchor(s);
        seaAudio.playSplash();
        break;
      case 'seaLime':
        this.sailing.cmdUseLimeJuice(s);
        seaAudio.playBell();
        break;
      // Battle commands
      case 'bMode':
        if (s.battle) s.battle.mode = id as 'move' | 'fire' | 'board';
        seaAudio.playClick();
        break;
      case 'bOrder':
        setWingmanOrder(s, id as WingmanOrder);
        seaAudio.playClick();
        break;
      case 'bEndTurn':
        endPlayerBattleTurn(s);
        seaAudio.playCannon();
        break;
      case 'bDuel':
        startDeckDuel(s, true);
        seaAudio.playSword();
        break;
      case 'bRetreat':
        exitBattleToWorld(s);
        pushLog(s, '舰队脱离海战返回外海。');
        break;
      case 'bCapture':
        captureCandidateShip(s, id);
        seaAudio.playFanfare();
        break;
      case 'bPlunder':
        plunderCandidateShip(s, id);
        seaAudio.playCoin();
        break;
      case 'bFinish':
        exitBattleToWorld(s);
        this.checkStoryAdvance();
        break;
      // Duel commands
      case 'duelAtk':
        playDuelAttack(s, id as 'light' | 'heavy' | 'thrust');
        this.renderer.triggerDuelFlash();
        seaAudio.playSword();
        break;
      case 'duelDef':
        playDuelDefend(s, id as 'dodge' | 'block' | 'parry');
        this.renderer.triggerDuelFlash();
        seaAudio.playSword();
        break;
      case 'duelExit':
        exitDuel(s);
        this.checkStoryAdvance();
        break;
    }
    this.render();
  }
}
