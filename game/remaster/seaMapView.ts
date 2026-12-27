/**
 * SeaMapView: unified parchment world-map + route-cruise modal ("海图直航 · 点图启航").
 *
 * Shows ONLY discovered ports (input from seaPilot.getDiscoveredPorts() which double-gates port_name_record
 * +0x15 bit 0x10 — identical to original '委任' / 1FD9:008B discovery flag). Never reveals undiscovered port names.
 * Starting cruise delegates to seaPilot.startCruiseToPort which re-checks discovery and real-sails via keys.
 * Zero guest RAM writes, zero game rules.
 */
import type { SeaPilot, SeaCruiseState } from './seaPilot';
import type { SeaSnapshot } from './model';

const WIND_NAMES = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
// Kernel dirVec table DG+0x718 / DG+0x720: 0=N,1=NE,2=E,...
const DIR_VX = [0, 1, 1, 1, 0, -1, -1, -1];
const DIR_VY = [-1, -1, 0, 1, 1, 1, 0, -1];
const CULTURE_NAMES_LOCAL = ['歐洲', '北非', '西非', '東非', '西亞', '東南亞', '東亞/印度'];
const CULTURE_COLORS = ['#5fa8e8', '#e2b65a', '#d08a58', '#d86fa5', '#6ed2b2', '#ff7b68', '#9be37a'];

export interface DiscoveredPortItem {
  id: number;
  name: string;
  x: number;
  y: number;
  cultureRegion: number;
  distance: number;
}

export interface SeaMapViewDeps {
  getSea: () => SeaSnapshot | null;
  getDiscoveredPorts: () => DiscoveredPortItem[];
  getCruise: () => SeaCruiseState;
  getRemainingWaypoints: () => Array<[number, number]>;
  startCruise: (portId: number) => Promise<boolean>;
  cancelCruise: () => void;
  isMenuBusy: () => boolean;
  onClosed?: () => void;
}

const WORLD_W = 2160, WORLD_H = 1080;
const MAP_W = 1080, MAP_H = 540; // 1 canvas px = 2 world units

function wrapDx(a: number, b: number): number {
  let d = a - b;
  if (d > WORLD_W / 2) d -= WORLD_W;
  if (d < -WORLD_W / 2) d += WORLD_W;
  return d;
}

export class SeaMapView {
  private openFlag = false;
  private selectedId = -1;
  private backdrop: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private baseMap: HTMLCanvasElement | null = null;
  private worldData: Uint8Array | null = null;
  private loadingPromise: Promise<void> | null = null;
  private listSig = '';
  private notice = '';

  constructor(private deps: SeaMapViewDeps) {}

  isOpen(): boolean {
    return this.openFlag && !!this.backdrop && this.backdrop.style.display !== 'none';
  }

  open(preselectPortId?: number): void {
    this.ensureDom();
    this.openFlag = true;
    if (this.backdrop) this.backdrop.style.display = '';
    if (typeof preselectPortId === 'number' && Number.isFinite(preselectPortId)) {
      this.selectedId = preselectPortId;
    } else if (this.selectedId < 0) {
      const ports = this.deps.getDiscoveredPorts();
      if (ports.length > 0) this.selectedId = ports[0].id;
    }
    this.notice = '';
    this.listSig = ''; // refresh side list & selection immediately
    void this.ensureWorldMap().then(() => this.refresh());
    this.refresh();
  }

  close(): void {
    this.openFlag = false;
    if (this.backdrop) this.backdrop.style.display = 'none';
    this.deps.onClosed?.();
  }

  toggle(portId?: number): void {
    if (this.isOpen()) this.close(); else this.open(portId);
  }

  private ensureDom(): void {
    if (this.backdrop) return;
    const wrap = document.createElement('div');
    wrap.id = 'sea-map-backdrop';
    wrap.className = 'sm-backdrop';
    wrap.onclick = (e) => { if (e.target === wrap) this.close(); };

    const panel = document.createElement('div');
    panel.id = 'sea-map-modal';
    panel.className = 'brass-panel sm-panel';
    panel.style.pointerEvents = 'auto';
    panel.onclick = (e) => e.stopPropagation();

    const head = document.createElement('div');
    head.className = 'sm-head';
    const ttl = document.createElement('strong');
    ttl.textContent = '海圖直航 · 點圖啟航（僅標已發現港）';
    head.appendChild(ttl);
    const closeB = document.createElement('button');
    closeB.type = 'button';
    closeB.id = 'sea-map-close-btn';
    closeB.className = 'mi-close';
    closeB.textContent = '關閉 ESC';
    closeB.onclick = () => this.close();
    head.appendChild(closeB);
    panel.appendChild(head);

    const body = document.createElement('div');
    body.className = 'sm-body';
    const mapWrap = document.createElement('div');
    mapWrap.className = 'sm-map-wrap';
    const cv = document.createElement('canvas');
    cv.id = 'sea-map-canvas';
    cv.width = MAP_W;
    cv.height = MAP_H;
    cv.onclick = (ev) => {
      if (!this.canvas) return;
      const r = this.canvas.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const px = ((ev.clientX - r.left) / r.width) * MAP_W;
      const py = ((ev.clientY - r.top) / r.height) * MAP_H;
      const wx = px * 2, wy = py * 2;
      const ports = this.deps.getDiscoveredPorts();
      let best: DiscoveredPortItem | null = null;
      let bestD = 42; // world units click tolerance (~21 canvas px)
      for (const p of ports) {
        const dx = wrapDx(p.x, wx), dy = p.y - wy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) {
        this.selectedId = best.id;
        this.listSig = '';
        this.notice = '';
        this.refresh();
      }
    };
    mapWrap.appendChild(cv);
    this.canvas = cv;

    const legend = document.createElement('div');
    legend.className = 'sm-legend';
    legend.innerHTML = '<span>◆ 金菱：本艦隊</span><span style="color:#ff8c72">● 敵意艦隊</span><span style="color:#d8e6f0">● 其他艦隊</span><span style="color:#9be37a">● 已發現港（點港選擇）</span><span style="color:#ffd978">金線：目前直航剩餘航路</span>';
    mapWrap.append(legend);

    const side = document.createElement('div');
    side.id = 'sea-map-side';
    side.className = 'sm-side';
    side.innerHTML = `
      <div class="sm-sel-card">
        <div class="sm-sel-name" id="sm-sel-name">請點選一座已發現港</div>
        <div class="sm-sel-meta" id="sm-sel-meta"></div>
        <div class="sm-sel-supply" id="sm-sel-supply"></div>
        <div class="sm-notice" id="sm-notice"></div>
        <div class="sm-sel-btns">
          <button type="button" id="sm-sail-btn" class="mbs-primary-btn">開始直航前往</button>
          <button type="button" id="sm-cancel-cruise-btn" class="mbs-mini-btn">取消目前直航</button>
        </div>
      </div>
      <div class="sm-list-title">已發現港（按距離由近到遠）</div>
      <div class="sm-port-list" id="sm-port-list"></div>
    `;
    body.append(mapWrap, side);
    panel.appendChild(body);
    wrap.appendChild(panel);
    document.body.appendChild(wrap);
    this.backdrop = wrap as HTMLDivElement;

    side.querySelector('#sm-sail-btn')?.addEventListener('click', () => {
      if (this.selectedId < 0) return;
      const ports = this.deps.getDiscoveredPorts();
      const p = ports.find((x) => x.id === this.selectedId);
      if (!p) { this.notice = '該港口目前不在已發現清單內'; this.refresh(); return; }
      const sea = this.deps.getSea();
      if (!sea) { this.notice = '目前不在海上，無法直航'; this.refresh(); return; }
      this.close();
      void this.deps.startCruise(p.id);
    });
    side.querySelector('#sm-cancel-cruise-btn')?.addEventListener('click', () => {
      this.deps.cancelCruise();
      this.refresh();
    });
  }

  private ensureWorldMap(): Promise<void> {
    if (this.worldData && this.baseMap) return Promise.resolve();
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      try {
        const res = await fetch('../data/worldmap_2160x1080.bin');
        if (!res.ok) return;
        const arr = new Uint8Array(await res.arrayBuffer());
        if (arr.length < WORLD_W * WORLD_H) return;
        this.worldData = arr;
        // Pre-render parchment base map once (1px = 2 world units)
        const off = document.createElement('canvas');
        off.width = MAP_W;
        off.height = MAP_H;
        const ctx = off.getContext('2d');
        if (!ctx) return;
        const img = ctx.createImageData(MAP_W, MAP_H);
        for (let y = 0; y < MAP_H; y++) {
          for (let x = 0; x < MAP_W; x++) {
            const t = arr[y * 2 * WORLD_W + x * 2] ?? 0;
            const o = (y * MAP_W + x) * 4;
            if (t < 2) {
              // Ocean: deep Renaissance sea blue
              img.data[o] = 42; img.data[o + 1] = 84; img.data[o + 2] = 110; img.data[o + 3] = 255;
            } else {
              // Land: parchment sand / forest tone by terrain byte
              const shade = t === 4 ? -18 : t === 3 ? 6 : 0;
              img.data[o] = Math.max(0, 206 + shade);
              img.data[o + 1] = Math.max(0, 180 + shade);
              img.data[o + 2] = Math.max(0, 132 + shade);
              img.data[o + 3] = 255;
            }
          }
        }
        ctx.putImageData(img, 0, 0);
        this.baseMap = off;
      } catch { /* ignore */ }
    })();
    return this.loadingPromise;
  }

  refresh(): void {
    if (!this.isOpen() || !this.canvas) return;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const sea = this.deps.getSea();
    const ports = this.deps.getDiscoveredPorts();
    const cruise = this.deps.getCruise();

    if (this.selectedId >= 0 && !ports.some((p) => p.id === this.selectedId)) {
      this.selectedId = ports.length ? ports[0].id : -1;
    }

    // 1. Map layers
    ctx.clearRect(0, 0, MAP_W, MAP_H);
    if (this.baseMap) ctx.drawImage(this.baseMap, 0, 0);
    else {
      ctx.fillStyle = '#2a546e';
      ctx.fillRect(0, 0, MAP_W, MAP_H);
    }

    const toMapX = (wx: number) => ((((wx % WORLD_W) + WORLD_W) % WORLD_W) / WORLD_W) * MAP_W;
    const toMapY = (wy: number) => Math.max(0, Math.min(MAP_H, (wy / WORLD_H) * MAP_H));

    // NPC fleets (small dots)
    if (sea) {
      for (const f of sea.npcFleets) {
        const x = toMapX(f.x), y = toMapY(f.y);
        ctx.fillStyle = f.isHostile ? '#ff5f4a' : 'rgba(230,236,242,0.8)';
        ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Active cruise route polyline (remaining waypoints; skip >240px wrap jumps)
    if (cruise.active || cruise.phase === 'cruising' || cruise.phase === 'paused') {
      const wps = this.deps.getRemainingWaypoints();
      if (wps.length > 0) {
        ctx.save();
        ctx.strokeStyle = '#ffd978';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        let prevX: number | null = sea ? toMapX(sea.playerX) : null;
        let prevY: number | null = sea ? toMapY(sea.playerY) : null;
        for (const [wx, wy] of wps) {
          const mx = toMapX(wx), my = toMapY(wy);
          if (prevX !== null && prevY !== null) {
            let dx = mx - prevX;
            if (dx > MAP_W / 2) dx -= MAP_W;
            if (dx < -MAP_W / 2) dx += MAP_W;
            ctx.moveTo(prevX, prevY);
            ctx.lineTo(prevX + dx, my);
            prevX = prevX + dx;
          } else {
            ctx.moveTo(mx, my);
            prevX = mx;
          }
          prevY = my;
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Ports (discovered only)
    ctx.font = 'bold 10px serif';
    for (const p of ports) {
      const x = toMapX(p.x), y = toMapY(p.y);
      const col = CULTURE_COLORS[p.cultureRegion % CULTURE_COLORS.length] ?? '#9be37a';
      const isSel = p.id === this.selectedId;
      if (isSel) {
        ctx.strokeStyle = '#ffe28a';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fill();
      if (isSel || cruise.targetPortId === p.id) {
        ctx.fillStyle = '#fff4cf';
        ctx.fillText(p.name, x + 7, y - 4);
      }
    }

    // Player ship gold diamond + heading arrow
    if (sea) {
      const px = toMapX(sea.playerX), py = toMapY(sea.playerY);
      ctx.save();
      ctx.translate(px, py);
      ctx.fillStyle = '#ffd978';
      ctx.strokeStyle = '#2b1a08';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -6); ctx.lineTo(5, 0); ctx.lineTo(0, 6); ctx.lineTo(-5, 0); ctx.closePath();
      ctx.fill(); ctx.stroke();
      const hd = sea.heading & 7;
      ctx.strokeStyle = '#ffeaa8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(DIR_VX[hd] * 13, DIR_VY[hd] * 13);
      ctx.stroke();
      ctx.restore();

      // Preview line to selected port (shortest wrap direction)
      const sel = ports.find((p) => p.id === this.selectedId);
      if (sel) {
        const dx = wrapDx(sel.x, sea.playerX);
        const dy = sel.y - sea.playerY;
        const tx = px + (dx / WORLD_W) * MAP_W, ty = py + (dy / WORLD_H) * MAP_H;
        if (Math.abs(tx - px) < MAP_W / 2) {
          ctx.save();
          ctx.strokeStyle = 'rgba(255,255,255,0.65)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 4]);
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tx, ty); ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Wind rose chip at map top-left
    ctx.save();
    ctx.fillStyle = 'rgba(16, 18, 24, 0.78)';
    ctx.fillRect(8, 8, 188, 44);
    ctx.strokeStyle = 'rgba(212,174,102,0.6)';
    ctx.strokeRect(8, 8, 188, 44);
    ctx.fillStyle = '#f4dfb0';
    ctx.font = '11px sans-serif';
    if (sea) {
      const wd = sea.windDir & 7;
      ctx.fillText(`即時風：吹向${WIND_NAMES[wd]} · 力 ${sea.windSpd}`, 16, 25);
      ctx.fillText(sea.curSpd > 0 ? `洋流：流向${WIND_NAMES[sea.curDir & 7]} · ${sea.curSpd}` : '洋流：平緩', 16, 43);
      // Wind direction arrow
      const ax = 176, ay = 30;
      const vx = DIR_VX[wd], vy = DIR_VY[wd];
      ctx.strokeStyle = '#ffd978';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(ax - vx * 9, ay - vy * 9); ctx.lineTo(ax + vx * 9, ay + vy * 9); ctx.stroke();
      ctx.fillStyle = '#ffd978';
      ctx.beginPath(); ctx.arc(ax + vx * 9, ay + vy * 9, 2.5, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillText('海圖資料準備中', 16, 32);
    }
    ctx.restore();

    // 2. Side panel live updates
    const sel = ports.find((p) => p.id === this.selectedId) || null;
    const nameEl = document.getElementById('sm-sel-name');
    const metaEl = document.getElementById('sm-sel-meta');
    const supEl = document.getElementById('sm-sel-supply');
    const noteEl = document.getElementById('sm-notice');
    const sailBtn = document.getElementById('sm-sail-btn') as HTMLButtonElement | null;
    const cancelBtn = document.getElementById('sm-cancel-cruise-btn') as HTMLButtonElement | null;
    if (nameEl) nameEl.textContent = sel ? sel.name : '請點選一座已發現港';
    if (metaEl) {
      if (sel) {
        const reg = sel.id >= 100 ? '補給村' : (CULTURE_NAMES_LOCAL[sel.cultureRegion] ?? `文化${sel.cultureRegion}`);
        // Bearing from player ship to port
        let brgTxt = '';
        if (sea) {
          const dx = wrapDx(sel.x, sea.playerX), dy = sel.y - sea.playerY;
          let ang = Math.atan2(dx, -dy) * 180 / Math.PI; // 0=N, 90=E
          if (ang < 0) ang += 360;
          const hIdx = Math.round(ang / 45) % 8;
          brgTxt = ` · 方位${WIND_NAMES[hIdx]}`;
        }
        metaEl.textContent = `${reg} · 直線距離約 ${Math.round(sel.distance)}${brgTxt}`;
      } else metaEl.textContent = '';
    }
    if (supEl) {
      supEl.textContent = sea
        ? `目前水糧約可航行 ${sea.supplyDaysEst} 天（水 ${sea.totalWater} / 糧 ${sea.totalFood}）。長途航程受風向與海流影響，請預留補給餘量；航行中遇戰鬥或劇情會自動暫停交您處理。`
        : '目前不在自由海面（進港後請先在海上打開海圖直航）。';
    }
    if (noteEl) {
      const cruiseTxt = cruise.active ? `目前直航：${cruise.targetName}（距目標約 ${cruise.distanceToTarget}）` : '';
      noteEl.textContent = this.notice || cruiseTxt;
    }
    if (sailBtn) {
      sailBtn.textContent = sel ? `直航前往「${sel.name}」` : '開始直航前往';
      sailBtn.disabled = !sel || !sea;
    }
    if (cancelBtn) {
      (cancelBtn as HTMLElement).style.display = cruise.active ? '' : 'none';
    }

    // Port list (only rebuild when selection or list membership/order changes)
    const lsig = this.selectedId + '|' + ports.map((p) => `${p.id}`).join(',');
    const listEl = document.getElementById('sm-port-list');
    if (listEl && listEl.dataset.lsig !== lsig) {
      listEl.dataset.lsig = lsig;
      listEl.innerHTML = ports.map((p) => `<button type="button" class="sm-port-row${p.id === this.selectedId ? ' active' : ''}" data-smpid="${p.id}"><span>${p.name}${p.id >= 100 ? '（補村）' : ''}</span><span class="sm-pdist">${Math.round(p.distance)}</span></button>`).join('');
      listEl.querySelectorAll<HTMLButtonElement>('[data-smpid]').forEach((b) => {
        b.addEventListener('click', () => {
          this.selectedId = Number(b.dataset.smpid);
          listEl.dataset.lsig = '';
          this.notice = '';
          this.refresh();
        });
      });
    }
  }
}
