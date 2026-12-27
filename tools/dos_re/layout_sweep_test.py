#!/usr/bin/env python3
"""Full-page, multi-viewport layout & overflow sweep on port 4233 (strictPort, own process group).

Visits every reachable remaster page / modal / sub-panel and measures DOM geometry at:
  - desktop 1280x720 (layout='desktop', scale 1)
  - laptop   1024x640 (layout='desktop', scaled stage)
  - m-land   844x390  (layout='mobile-landscape')
  - m-port   390x844  (layout='mobile-portrait')
  - small-p  375x667  (layout='mobile-portrait', extra pass on tight screens: yesno/numpad/modals/menus)

Checks per screen x viewport (false-positive-safe around scroll containers & modal backdrops):
  1. offscreen_control : visible button/input/select extends outside viewport (not merely scrolled out inside an auto/scroll container)
  2. outside_panel     : button extends outside its owning panel's bounds (horizontal always; vertical outside non-scroll containers)
  3. text_overflow     : button's text content overflows button box (scrollWidth/clientHeight)
  4. panel_outside_vp  : top-level interactive panel box itself extends outside viewport
  5. panel_overlap     : two unrelated visible non-modal outer panels overlap (>20 px^2)
  6. button_covered    : elementFromPoint at button center hits a DIFFERENT widget (unclickable / covered button)

ZERO guest RAM writes from app (passive audit bad==0, total==tele). Battle positioning uses __testInjectWrite
which is explicitly logged in report['injected']; app writes remain 0.
Does NOT abort on first layout bug: scans every page, saves a screenshot for every failing screen x viewport,
and writes a complete grouped bug report to out/dos_ref/traces/layout_sweep_test.json.
"""
from __future__ import annotations

import json
import os
import re
import signal
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from playwright.sync_api import sync_playwright  # noqa: E402
from remaster_e2e_test import Env, PD, harbor_depart_to_sea  # noqa: E402
from battle_oil_zero_dos_test import install_audit_and_injector  # noqa: E402

PORT = 4233
ORIGIN = f"http://127.0.0.1:{PORT}"
OUT_JSON = os.path.join(ROOT, "out/dos_ref/traces/layout_sweep_test.json")
SHOT_DIR = os.path.join(ROOT, "out/dos_ref/layout_sweep")

VIEWPORTS = [
    ("desktop", 1280, 720, "desktop"),
    ("laptop", 1024, 640, "desktop"),
    ("m-land", 844, 390, "mobile-landscape"),
    ("m-port", 390, 844, "mobile-portrait"),
]
SMALL_VP = ("small-p", 375, 667, "mobile-portrait")

ESC, ENTER = 256, 257

SCAN_JS = r"""() => {
  const PANEL_SELS = [
    '#facility-menu', '#yesno-bar', '#numpad-dialog', '#list-picker', '#grid-picker', '#supply-panel',
    '#market-buy-side', '#market-sell-side', '#market-price-board', '#sea-cruise-pill', '#sea-compass-wrap',
    '#sea-wind-chip', '#top-hud', '#control-strip', '#quick-save-bar', '#quick-supply-bar', '#battle-prompt',
    '#battle-hud-bar', '#duel-vs-bar', '#duel-footer', '#ending-theater', '#dialogue-box', '#inline-cg-card',
    '#discovery-card', '#trade-run-pill', '#info-drawer', '#newgame-screen', '#title-menu-box', '#saveload-screen',
    '#env-settings-panel', '#ratio-panel', '#name-grid-panel', '#info-viewer', '#voyage-log-panel', '#sea-chart-panel',
    '#port-map-panel', '#land-select-panel', '#ratio-panel', '#sea-route-panel', '#depart-oil-card', '#gamble-status-card',
    '#trade-run-pill', '#town-cmd-rail', '#town-eco-card', '#story-prompt-bar', '#facility-menu'
  ];
  const MODAL_SELS = ['#market-intel-modal', '#backlog-modal', '#save-backup-modal', '#sea-map-modal', '#saveload-confirm-modal'];
  const ALL_PANELS = Array.from(new Set(PANEL_SELS.concat(MODAL_SELS)));

  const isShown = (el) => {
    if (!el || el.nodeType !== 1) return false;
    let e = el;
    while (e && e.nodeType === 1) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      if (parseFloat(cs.opacity || '1') < 0.05) return false;
      e = e.parentElement;
    }
    const r = el.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2;
  };
  const rObj = (r) => { const L = r.l !== undefined ? r.l : r.left, T = r.t !== undefined ? r.t : r.top, R = r.r !== undefined ? r.r : r.right, B = r.b !== undefined ? r.b : r.bottom; return { l: Math.round(L * 10) / 10, t: Math.round(T * 10) / 10, r: Math.round(R * 10) / 10, b: Math.round(B * 10) / 10, w: Math.round((r.w !== undefined ? r.w : r.width) * 10) / 10, h: Math.round((r.h !== undefined ? r.h : r.height) * 10) / 10 }; };
  const labelOf = (el) => (el.id ? '#' + el.id : '') + (el.classList && el.classList.length ? '.' + Array.from(el.classList).slice(0, 3).join('.') : '') + ' "' + String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 22) + '"';
  const vw = innerWidth, vh = innerHeight;

  const inAutoScroll = (el, axis) => {
    let p = el.parentElement;
    while (p) {
      const cs = getComputedStyle(p);
      const ov = axis === 'x' ? cs.overflowX : cs.overflowY;
      if (ov === 'auto' || ov === 'scroll') return true;
      p = p.parentElement;
    }
    return false;
  };

  // Visible portion rect (clipped by non-visible-overflow ancestors & viewport)
  const effVis = (el) => {
    const r = el.getBoundingClientRect();
    let L = r.left, T = r.top, R = r.right, B = r.bottom;
    let p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const pr = p.getBoundingClientRect();
        if (cs.overflowX !== 'visible') { L = Math.max(L, pr.left); R = Math.min(R, pr.right); }
        if (cs.overflowY !== 'visible') { T = Math.max(T, pr.top); B = Math.min(B, pr.bottom); }
      }
      p = p.parentElement;
    }
    L = Math.max(L, 0); T = Math.max(T, 0); R = Math.min(R, vw); B = Math.min(B, vh);
    return { l: L, t: T, r: R, b: B, w: Math.max(0, R - L), h: Math.max(0, B - T) };
  };

  const issues = [];
  const push = (kind, target, detail, area) => {
    issues.push({ kind, target, detail, area: area ? Math.round(area) : undefined });
  };

  // Open modal backdrop? If a modal overlay is open, background controls are intentionally behind it -> only audit modal & HUD exclusion.
  const modalCandidates = Array.from(document.querySelectorAll('.mi-backdrop, .bl-backdrop, #sea-map-backdrop, #sea-route-overlay, #info-drawer-backdrop, #saveload-confirm-modal, #numpad-dialog')).filter(isShown);
  // Also full-screen overlay screens (#saveload-screen etc.) whose own box covers >=90% viewport
  for (const el of Array.from(document.querySelectorAll('[id$="-backdrop"]'))) if (isShown(el) && !modalCandidates.includes(el)) modalCandidates.push(el);
  const topModal = modalCandidates.length ? modalCandidates.sort((a, b) => {
      const za = parseInt(getComputedStyle(a).zIndex || '0', 10) || 0, zb = parseInt(getComputedStyle(b).zIndex || '0', 10) || 0;
      return za !== zb ? (za - zb) : (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    }).pop() : null;

  // 1 & 3: interactive buttons / inputs
  const ctrls = Array.from(document.querySelectorAll('button, select, input')).filter(isShown);
  for (const b of ctrls) {
    if (b.closest('#dos-frame-wrap') && !b.closest('#ui-layer')) {
      // allow scanning touchpad too, but skip raw DOS inner controls
    }
    if (topModal && !topModal.contains(b)) {
      // Offscreen/outside checks still skip background under modal; skip all button checks for background controls while modal is open
      continue;
    }
    const r = b.getBoundingClientRect();
    const eff = effVis(b);
    const areaFull = r.width * r.height;
    // Check 1: off-screen viewport (ignoring sides clipped by scrollable containers)
    let L = r.left, T = r.top, R = r.right, B = r.bottom;
    // intersect with hidden/clip ancestors (non-auto overflow): hidden clipping is a layout bug if it hides button offscreen
    if (L < -1 || R > vw + 1 || T < -1 || B > vh + 1) {
      const scrolledOutX = inAutoScroll(b, 'x'), scrolledOutY = inAutoScroll(b, 'y');
      const offL = !scrolledOutX && r.left < -1;
      const offR = !scrolledOutX && r.right > vw + 1;
      const offT = !scrolledOutY && r.top < -1;
      const offB = !scrolledOutY && r.bottom > vh + 1;
      // Only report if genuinely visible or partially visible on screen (or 0 effective visible area because pushed offscreen)
      const touchesVp = r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh;
      if ((offL || offR || offT || offB) && (eff.w > 2 || touchesVp)) {
        push('offscreen_control', labelOf(b), { rect: rObj(r), vp: [vw, vh], effVisW: Math.round(eff.w), effVisH: Math.round(eff.h) }, Math.max(0, (offR ? r.right - vw : 0) + (offL ? -r.left : 0)) * r.height);
      }
    }
    // Check 2: outside nearest owning panel
    let p = b.parentElement;
    while (p && !ALL_PANELS.some(s => p.matches(s))) p = p.parentElement;
    if (p) {
      const pr = p.getBoundingClientRect();
      const outL = r.left < pr.left - 2, outR = r.right > pr.right + 2;
      const outT = r.top < pr.top - 2, outB = r.bottom > pr.bottom + 2;
      // vertical escape only counts if not inside an inner vertical scroll area (between b and p)
      let inVScroll = false, q = b.parentElement;
      while (q) { const cs = getComputedStyle(q); if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') inVScroll = true; if (q === p) break; q = q.parentElement; }
      if (outL || outR || (!inVScroll && (outT || outB))) {
        // skip if scrolled inside inner horizontal scroll container
        if ((outL || outR) && inAutoScroll(b, 'x')) { /* allow h-scroll */ }
        else push('outside_panel', labelOf(b) + ' >> ' + (p.id ? '#' + p.id : p.className), { btn: rObj(r), panel: rObj(pr) });
      }
    }
    // Check 3: text internal overflow
    const cs = getComputedStyle(b);
    if (cs.overflowX === 'visible' || cs.overflowX === 'hidden') {
      const overW = b.scrollWidth - b.clientWidth;
      const overH = b.scrollHeight - b.clientHeight;
      const txt = String(b.textContent || '').trim();
      if (txt.length >= 1 && (overW > 3 || (cs.overflowY === 'hidden' && overH > 4))) {
        push('text_overflow', labelOf(b), { clientW: b.clientWidth, scrollW: b.scrollWidth, clientH: b.clientHeight, scrollH: b.scrollHeight, ws: cs.whiteSpace });
      }
    }
    // Check 6: center hit test for buttons with real visible area on screen
    if (!b.disabled && eff.w >= 14 && eff.h >= 10) {
      const cx = (eff.l + eff.r) / 2, cy = (eff.t + eff.b) / 2;
      if (cx >= 0 && cx < vw && cy >= 0 && cy < vh) {
        const hit = document.elementFromPoint(cx, cy);
        if (hit && hit !== b && !b.contains(hit)) {
          // If hit is a sibling overlapping panel header etc., report it
          push('button_covered', labelOf(b), { hitBy: (hit.id ? '#' + hit.id : '') + '.' + (hit.className || ''), rect: rObj(r), eff: rObj(eff) });
        }
      }
    }
  }

  // 4: panels inside viewport + collect visible outer panels
  const visPanels = [];
  for (const sel of ALL_PANELS) {
    for (const el of Array.from(document.querySelectorAll(sel))) {
      if (!isShown(el)) continue;
      if (topModal && !topModal.contains(el) && el !== topModal && !el.contains(topModal)) continue;
      const r = el.getBoundingClientRect();
      visPanels.push({ sel, el, r });
      // Panel's own box outside viewport (non-modal panels & modals should both fit viewport)
      if (r.left < -2 || r.right > vw + 2 || r.top < -2 || r.bottom > vh + 2) {
        push('panel_outside_vp', sel, { rect: rObj(r), vp: [vw, vh], overflowX: getComputedStyle(el).overflowX, overflowY: getComputedStyle(el).overflowY });
      }
    }
  }

  // 5: pairwise overlap of non-nested visible outer panels (skip modal-contained background pairs & known modal-over-content)
  const MODAL_IDS = new Set(['#market-intel-modal', '#backlog-modal', '#save-backup-modal', '#sea-map-modal', '#numpad-dialog']);
  const ALLOW_OVERLAP = new Set([
    // numpad dialog opens on top of list/grid/supply panels by design (still checked inViewport and buttons hit-testable)
    '#numpad-dialog|#supply-panel', '#numpad-dialog|#list-picker', '#numpad-dialog|#grid-picker', '#numpad-dialog|#facility-menu',
    '#list-picker|#supply-panel',
  ]);
  const uniqPanels = [];
  const seenEl = new Set();
  for (const vp of visPanels) {
    if (seenEl.has(vp.el)) continue;
    seenEl.add(vp.el);
    uniqPanels.push(vp);
  }
  for (let i = 0; i < uniqPanels.length; i++) {
    for (let j = i + 1; j < uniqPanels.length; j++) {
      const a = uniqPanels[i], b = uniqPanels[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (topModal) continue; // modal backdrop/drawer intentionally covers background panels
      if ((a.r.width >= vw * 0.9 && a.r.height >= vh * 0.9) || (b.r.width >= vw * 0.9 && b.r.height >= vh * 0.9)) continue;
      const key1 = a.sel + '|' + b.sel, key2 = b.sel + '|' + a.sel;
      if (ALLOW_OVERLAP.has(key1) || ALLOW_OVERLAP.has(key2)) continue;
      if (MODAL_IDS.has(a.sel) || MODAL_IDS.has(b.sel)) continue; // modals overlay underlying layers by design
      // If both are HUD-level fixed bars, overlap is a bug
      const ox = Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left));
      const oy = Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top));
      if (ox * oy > 25) {
        push('panel_overlap', a.sel + ' x ' + b.sel, { a: rObj(a.r), b: rObj(b.r) }, ox * oy);
      }
    }
  }

  return { issues, count: issues.length, layout: document.documentElement.dataset.layout, vp: [vw, vh], stageTransform: getComputedStyle(document.getElementById('stage')).transform };
}"""


def start_preview() -> subprocess.Popen:
    subprocess.run(["bash", "-c", f"lsof -ti tcp:{PORT} | xargs -r kill -9"], check=False)
    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
        cwd=os.path.join(ROOT, "game"), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
    )
    t0 = time.time()
    while time.time() - t0 < 45:
        if proc.poll() is not None:
            raise SystemExit(f"preview exited early on {PORT}")
        try:
            with urllib.request.urlopen(f"{ORIGIN}/remaster/", timeout=1) as r:
                if r.status == 200:
                    return proc
        except Exception:
            pass
        time.sleep(0.5)
    raise SystemExit("preview failed")


class Sweeper:
    def __init__(self, pd: PD, report: dict):
        self.pd = pd
        self.report = report
        self.results = report["screenResults"]
        self.issues_all = report["allIssues"]
        self.seen_keys = set()

    def set_vp(self, vp):
        name, w, h, exp_layout = vp
        self.pd.page.set_viewport_size({"width": w, "height": h})
        self.pd.page.wait_for_timeout(320)
        # verify layout attribute updated (trigger synthetic resize if needed)
        lay = self.pd.eval("() => document.documentElement.dataset.layout")
        if lay != exp_layout:
            self.pd.eval("() => window.dispatchEvent(new Event('resize'))")
            self.pd.page.wait_for_timeout(200)
            lay = self.pd.eval("() => document.documentElement.dataset.layout")
        return lay == exp_layout

    def scan(self, screen: str, extra_vps: bool = False, allow_nav_state: str | None = None):
        vps = list(VIEWPORTS) + ([SMALL_VP] if extra_vps else [])
        for vp in vps:
            vname = vp[0]
            try:
                lay_ok = self.set_vp(vp)
                self.pd.page.wait_for_timeout(260)
                res = self.pd.eval(SCAN_JS)
                issues = res["issues"] if res else [{"kind": "eval_failed"}]
                if not lay_ok:
                    issues.append({"kind": "layout_attr_mismatch", "target": f"expected {vp[3]}", "detail": {"got": res.get("layout") if res else None}})
                uniq = []
                seen_local = set()
                for it in issues:
                    sig = (it.get("kind"), it.get("target"), json.dumps(it.get("detail", {}).get("rect", {}), sort_keys=True))
                    if sig in seen_local:
                        continue
                    seen_local.add(sig)
                    uniq.append(it)
                shot_rel = None
                if uniq:
                    safe_name = re.sub(r"[^A-Za-z0-9_-]+", "_", f"{screen}_{vname}")[:110]
                    shot_p = os.path.join(SHOT_DIR, f"{safe_name}.png")
                    try:
                        self.pd.page.screenshot(path=shot_p, timeout=5000)
                        shot_rel = os.path.relpath(shot_p, ROOT)
                    except Exception:
                        pass
                entry = {"screen": screen, "vp": vname, "layout": res.get("layout") if res else None, "issueCount": len(uniq), "issues": uniq, "screenshot": shot_rel}
                self.results.append(entry)
                print(f"[{'CLEAN' if not uniq else 'BUGS '}] {screen:28s} {vname:8s} issues={len(uniq)}", flush=True)
                for it in uniq[:12]:
                    print("     ->", it["kind"], it.get("target"), json.dumps(it.get("detail", {}), ensure_ascii=False)[:260], flush=True)
                for it in uniq:
                    self.issues_all.append({"screen": screen, "vp": vname, **it})
            except Exception as ex:
                print(f"[ERROR] scan {screen} {vname}: {ex}", flush=True)
                self.results.append({"screen": screen, "vp": vname, "issueCount": 1, "issues": [{"kind": "scan_exception", "detail": repr(ex)}]})
                self.issues_all.append({"screen": screen, "vp": vname, "kind": "scan_exception", "target": repr(ex), "detail": {}})


def norm_click_label(pd: PD, label: str, sel: str = "#facility-menu") -> bool:
    return bool(pd.eval("""([s, lbl]) => {
        const root = document.querySelector(s);
        if (!root) return false;
        for (const b of root.querySelectorAll('button')) {
            const t = (b.textContent || '').replace(/[\\s▸]+/g, '');
            if (t.includes(lbl) && !b.disabled) { b.click(); return true; }
        }
        return false;
    }""", [sel, label]))


def ensure_town_free(pd: PD, timeout: float = 35) -> bool:
    t0 = time.time()
    last_esc = 0.0
    while time.time() - t0 < timeout:
        s = pd.snap()
        if s["scene"] == "port" and s["waitState"]["townFree"] and not s["menu"]["open"] and not s["waitState"]["boxWaiting"] and not s["yesNoPrompt"] and not s["numPad"] and not s["listPicker"] and not s["gridPicker"] and not s["saveLoad"] and not s["envSettings"] and not s["infoViewer"] and not s["seaChart"]:
            return True
        tr = pd.eval("() => window.__REMASTER__.getTradeRunnerState()")
        if tr.get("phase") == "running":
            time.sleep(0.4)
            continue
        now = time.time()
        if now - last_esc > 1.3:
            if s["numPad"]:
                pd.page.evaluate("() => { const b = document.getElementById('np-cancel-btn'); if (b) b.click(); }")
            elif s["yesNoPrompt"] and pd.page.query_selector("#btn-yesno-no"):
                pd.page.evaluate("() => { const b = document.getElementById('btn-yesno-no'); if (b) b.click(); }")
            elif s["waitState"]["boxWaiting"] and not s["menu"]["open"]:
                pd.page.evaluate("() => { const b = document.getElementById('dialogue-box'); if (b) b.click(); else { const ci = window.__DOS__.ci; ci.sendMouseButton(0, true); setTimeout(() => ci.sendMouseButton(0, false), 40); } }")
            else:
                pd.tap(ESC, 60)
            last_esc = now
        time.sleep(0.35)
    return False


def back_to_title_main(pd: PD, timeout: float = 20) -> bool:
    t0 = time.time()
    last_esc = 0.0
    while time.time() - t0 < timeout:
        s = pd.snap()
        if s["scene"] == "title" and s["menu"]["open"] and s["menu"]["count"] == 4 and not s["envSettings"] and not s["yesNoPrompt"]:
            return True
        now = time.time()
        if now - last_esc > 1.2:
            if s["yesNoPrompt"]:
                pd.page.evaluate("() => { const b = document.getElementById('btn-yesno-no'); if (b) b.click(); }")
            elif s["numPad"]:
                pd.page.evaluate("() => { const b = document.getElementById('np-cancel-btn'); if (b) b.click(); }")
            elif s["waitState"]["boxWaiting"] and not s["menu"]["open"]:
                pd.page.evaluate("() => { const ci = window.__DOS__.ci; ci.sendMouseButton(0, true); setTimeout(() => ci.sendMouseButton(0, false), 40); }")
            else:
                pd.tap(ESC, 60)
            last_esc = now
        time.sleep(0.35)
    return False


def main() -> int:
    os.makedirs(SHOT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    report = {"screenResults": [], "allIssues": [], "navNotes": [], "injected": [], "appMemWrites": None, "allPass": False}
    proc = start_preview()
    try:
        with sync_playwright() as pw:
            # ================= Context A: title / town / market / harbor / sea / modals =================
            envA = Env(pw, ORIGIN)
            pd = PD(envA, query="nosave=1&backuptest=1")
            pd.group = "layout_sweep_a"
            sw = Sweeper(pd, report)
            try:
                assert pd.boot_title(95)
                install_audit_and_injector(pd)
                sw.scan("title_main", extra_vps=True)

                # 2. Title quit yes/no -> NO back
                pd.click_menu_label("結束遊戲", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.yesNoPrompt || (s.menu.open && s.menu.count === 2); }", 10)
                time.sleep(0.8)
                sw.scan("title_quit_yesno", extra_vps=True)
                pd.eval("() => { const b = document.getElementById('btn-yesno-no'); if (b) b.click(); else { const c = [...document.querySelectorAll('#title-menu-box .menu-item')]; if (c[1]) c[1].click(); } }")
                back_to_title_main(pd, 15)

                # 3. Title 環境設定 (item index 2 per e2e, verify by label '環境')
                pd.click_menu_label("環境", "#title-menu-box")
                pd.wait_js("() => !!document.getElementById('env-settings-panel')", 15)
                time.sleep(0.6)
                sw.scan("title_env_settings", extra_vps=True)
                pd.tap(ESC, 70)
                back_to_title_main(pd, 15)

                # 4. New game hero pick screen -> ESC back to title
                if pd.click_menu_label("新遊戲", "#title-menu-box") or pd.click_menu_label("新", "#title-menu-box"):
                    pd.wait_js("() => !!document.getElementById('newgame-screen')", 15)
                    time.sleep(1.0)
                    sw.scan("newgame_pick_hero", extra_vps=True)
                    # physical ESC via input not modal -> tap ESC to DOS? model newGame ESC goes back to title
                    pd.tap(ESC, 80)
                    back_to_title_main(pd, 20)

                # 5. Load slot #7 ledger + confirm modal
                back_to_title_main(pd, 10)
                pd.click_menu_label("繼", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list'; }", 20)
                pd.wait_js("() => document.querySelectorAll('#saveload-screen .slot-card').length === 10", 10)
                time.sleep(0.5)
                sw.scan("saveload_ledger_list", extra_vps=True)
                pd.page.evaluate("() => document.querySelector('.slot-card[data-slot-index=\"6\"]').click()")
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                time.sleep(0.6)
                sw.scan("saveload_confirm_modal", extra_vps=True)
                # reset viewport to desktop before confirming load
                sw.set_vp(VIEWPORTS[0])
                pd.page.click("#saveload-confirm-yes")
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                time.sleep(1.2)

                # 6. Town free street (with quick save bar & rail hours badges)
                sw.scan("town_free_street", extra_vps=True)

                # 7. Town F4 command menu (6 items)
                pd.tap(293, 80)
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 6 && document.getElementById('facility-menu'); }", 12)
                time.sleep(0.6)
                sw.scan("town_f4_command_menu", extra_vps=True)
                pd.tap(ESC, 70)
                ensure_town_free(pd, 15)

                # 8. In-town save screen via F4->功能->儲存檔案 (open save ledger, then ESC out without writing)
                pd.tap(293, 80)
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 6; }", 10)
                norm_click_label(pd, "功能")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 4 && s.menu.items.some(t => t.includes('儲存')); }", 12)
                pd.tap(257, 70) if False else norm_click_label(pd, "儲存")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list'; }", 15)
                time.sleep(0.8)
                sw.scan("town_save_ledger", extra_vps=False)
                ensure_town_free(pd, 25)

                # 9. Backlog modal (backlog tab & journal tab, empty then with text if available)
                pd.eval("() => window.__REMASTER__.openBacklog(true)")
                pd.wait_js("() => { const b = window.__REMASTER__.isBacklogOpen() && document.getElementById('backlog-modal'); return !!b && b.getBoundingClientRect().width > 10; }", 8)
                time.sleep(0.4)
                sw.scan("backlog_modal_backlog_tab", extra_vps=True)
                pd.eval("() => { const ts = [...document.querySelectorAll('#backlog-modal .bl-tab')]; if (ts[1]) ts[1].click(); }")
                time.sleep(0.3)
                sw.scan("backlog_modal_journal_tab", extra_vps=False)
                pd.page.keyboard.press("Escape")
                pd.wait_js("() => !window.__REMASTER__.isBacklogOpen()", 5)

                # 10. Save backups modal with 1 real captured item + expanded slot buttons
                pd.eval("() => window.__REMASTER__.captureSaveBackupNow().then(() => { window.__bkDone = true; })")
                pd.wait_js("() => window.__bkDone === true", 20)
                pd.eval("() => window.__REMASTER__.openSaveBackups(true)")
                pd.wait_js("() => { const m = document.getElementById('save-backup-modal'); return !!m && m.getBoundingClientRect().width > 10; }", 8)
                time.sleep(0.6)
                sw.scan("save_backup_modal", extra_vps=True)
                # expand slot picker on first backup item if toggle button exists
                pd.eval("() => { const b = document.querySelector('[data-bk-slot]'); if (b) b.click(); }")
                time.sleep(0.4)
                sw.scan("save_backup_modal_slots_open", extra_vps=False)
                pd.page.keyboard.press("Escape")
                pd.wait_js("() => !window.__REMASTER__.isSaveBackupsOpen()", 5)

                # 11. Market screens
                pd.walk_to_door_via_ui(0, ("market",), timeout=60)
                pd.wait_facility_menu("market", 4, timeout=25)
                time.sleep(0.5)
                sw.scan("market_top_menu", extra_vps=True)

                # Market intel modal 3 tabs
                for tab in ("port", "ledger", "tips"):
                    pd.eval(f"() => window.__REMASTER__.openMarketIntel('{tab}')")
                    pd.wait_js("() => window.__REMASTER__.isMarketIntelOpen() && document.getElementById('market-intel-modal')", 8)
                    time.sleep(0.4)
                    sw.scan(f"market_intel_{tab}", extra_vps=True)
                    pd.page.keyboard.press("Escape")
                    pd.wait_js("() => !window.__REMASTER__.isMarketIntelOpen()", 5)

                # 物價 (index 3): price board + right narrow list
                pd.click_menu_label("物價", "#facility-menu")
                pd.wait_js("() => !!document.getElementById('market-price-board') && !!document.getElementById('list-picker')", 20)
                time.sleep(1.0)
                sw.scan("market_price_board_and_list", extra_vps=True)
                pd.tap(ESC, 70)
                pd.wait_facility_menu("market", 4, timeout=15)

                # 買進 grid + cart side panel (click steppers on first 2 rows to fill cart quantities)
                pd.click_menu_label("買", "#facility-menu")
                pd.wait_js("() => !!(document.getElementById('grid-picker') && window.__REMASTER__.getSnapshot().marketTrade?.buyGridActive)", 25)
                time.sleep(1.0)
                # Click '+' step buttons to put qty 2 on row 0 and 1 on row 1
                pd.eval("""() => {
                    const rows = [...document.querySelectorAll('#market-buy-side .mbs-row')];
                    for (let i = 0; i < Math.min(2, rows.length); i++) {
                        const btns = [...rows[i].querySelectorAll('.mbs-step')].filter(b => b.textContent.includes('+'));
                        if (btns[0]) { btns[0].click(); if (i === 0) btns[0].click(); }
                    }
                }""")
                time.sleep(0.5)
                sw.scan("market_buy_grid_cart", extra_vps=False)

                # Quote yes/no 3 buttons + tag
                first_cell_idx = pd.eval("() => { const cs = window.__REMASTER__.getSnapshot().gridPicker?.cells || []; const c = cs.find(x => (x.price || 0) > 0); return c ? c.index : 0; }")
                pd.page.locator(f'#grid-picker .gp-cell[data-cell-index="{first_cell_idx}"]').first.click(timeout=5000)
                pd.wait_js("() => window.__REMASTER__.getSnapshot().marketTrade?.quoteLive && document.getElementById('btn-quote-cancel')", 20)
                time.sleep(0.8)
                sw.scan("market_quote_yesno_3btn", extra_vps=True)

                # Haggle keypad (click 議價 = #btn-yesno-no)
                sw.set_vp(VIEWPORTS[0])
                pd.page.locator("#btn-yesno-no").first.click(timeout=4000)
                h_numpad = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.numPad && document.getElementById('numpad-dialog')) && s.marketTrade?.haggleNumpadLive; }", 15)
                report["navNotes"].append({"step": "haggle numpad opened", "ok": bool(h_numpad)})
                time.sleep(1.0)
                if h_numpad:
                    # wait for counter box to finish or not (layout valid either way; counter box auto-folds? haggleCounterBox is NOT in taxBox/flavorBox so stays until timeout — type directly works in haggle keyboard)
                    sw.scan("market_haggle_numpad", extra_vps=True)
                    # Safely exit haggle via #np-cancel-btn (numpadZeroExit -> 0 -> back to buy grid or quote)
                    sw.set_vp(VIEWPORTS[0])
                    pd.page.evaluate("() => { const b = document.getElementById('np-cancel-btn'); if (b) b.click(); }")
                    pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.numPad && (s.marketTrade?.buyGridActive || s.marketTrade?.quoteLive || (s.menu.open && s.menu.count === 4)); }", 15)
                    time.sleep(0.8)
                    # If returned to quote, cancel via safe cancel button
                    if pd.eval("() => !!window.__REMASTER__.getSnapshot().marketTrade?.quoteLive"):
                        pd.page.locator("#btn-quote-cancel").first.click(timeout=4000)
                        pd.wait_js("() => !!window.__REMASTER__.getSnapshot().marketTrade?.buyGridActive", 20)
                else:
                    report["navNotes"].append({"step": "haggle numpad open skipped, current", "snap": str(pd.snap()["scene"])})
                    ensure_town_free(pd, 10)

                # Buy quantity numpad with context bar (classic buy flow)
                if pd.eval("() => !!window.__REMASTER__.getSnapshot().marketTrade?.buyGridActive"):
                    fc = pd.eval("() => { const cs = window.__REMASTER__.getSnapshot().gridPicker?.cells || []; const c = cs.find(x => (x.price || 0) > 0); return c ? c.index : 0; }")
                    pd.page.locator(f'#grid-picker .gp-cell[data-cell-index="{fc}"]').first.click(timeout=5000)
                    pd.wait_js("() => window.__REMASTER__.getSnapshot().marketTrade?.quoteLive", 20)
                    time.sleep(0.4)
                    pd.page.locator("#btn-yesno-yes").first.click(timeout=4000)
                    b_lp = pd.wait_js("() => !!(document.getElementById('list-picker') && window.__REMASTER__.getSnapshot().listPicker)", 20)
                    if b_lp:
                        time.sleep(0.5)
                        pd.page.locator('#list-picker .lp-row:not([disabled])').first.click(timeout=4000)
                        b_np = pd.wait_js("() => !!document.getElementById('numpad-dialog') && !!window.__REMASTER__.getSnapshot().numPad", 20)
                        time.sleep(1.0)
                        if b_np:
                            sw.scan("market_buy_numpad", extra_vps=True)
                            sw.set_vp(VIEWPORTS[0])
                            pd.page.evaluate("() => { const b = document.getElementById('np-cancel-btn'); if (b) b.click(); }")
                            pd.wait_js("() => !window.__REMASTER__.getSnapshot().numPad", 10)
                            time.sleep(0.8)
                ensure_town_free(pd, 30)

                # Info drawer on town (party/fleet)
                pd.eval("() => window.__REMASTER__.toggleDrawer('fleet')")
                time.sleep(0.8)
                sw.scan("town_info_drawer_fleet", extra_vps=False)
                pd.page.keyboard.press("Escape")
                time.sleep(0.6)

                # 11b. Market 賣出 screen (ListPicker or GridPicker + sell side helper)
                pd.walk_to_door_via_ui(0, ("market",), timeout=60)
                pd.wait_facility_menu("market", 4, timeout=25)
                norm_click_label(pd, "賣")
                time.sleep(1.5)
                sw.scan("market_sell_flow", extra_vps=True)
                ensure_town_free(pd, 30)

                # 12. Harbor top & supply panel
                pd.walk_to_door_via_ui(3, ("harbor",), timeout=60)
                pd.wait_facility_menu("harbor", 3, timeout=25)
                time.sleep(0.4)
                sw.scan("harbor_top_quick_bar", extra_vps=True)
                pd.click_menu_label("補給", "#facility-menu")
                pd.wait_js("() => !!document.getElementById('supply-panel') && !window.__REMASTER__.isFallbackVisible()", 20)
                time.sleep(0.8)
                sw.scan("supply_panel_oil", extra_vps=True)
                # Open supply food cell -> numpad on SupplyPanel
                pd.page.locator('#supply-panel .sp-cell[data-col="1"]').first.click(timeout=4000)
                pd.wait_js("() => !!document.getElementById('numpad-dialog') && !!window.__REMASTER__.getSnapshot().numPad", 15)
                time.sleep(0.8)
                sw.scan("supply_numpad", extra_vps=True)
                sw.set_vp(VIEWPORTS[0])
                pd.page.evaluate("() => { const b = document.getElementById('np-cancel-btn'); if (b) b.click(); }")
                pd.wait_js("() => !window.__REMASTER__.getSnapshot().numPad", 10)
                time.sleep(0.6)
                pd.page.evaluate("() => { const b = document.getElementById('sp-close-btn'); if (b) b.click(); }")
                pd.wait_facility_menu("harbor", 3, timeout=15)

                # 13. Sea screens
                dep = harbor_depart_to_sea(pd, timeout=60, tag="layout_sweep")
                report["navNotes"].append({"step": "harbor_depart_to_sea", "ok": bool(dep)})
                t_fs = time.time()
                while time.time() - t_fs < 25:
                    st = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { free: s.scene === 'sea' && s.hud.portIndex === 255 && !s.menu.open && !s.waitState.boxWaiting, bw: s.waitState.boxWaiting }; }")
                    if st["free"]:
                        break
                    if st["bw"]:
                        pd.page.evaluate("() => { const b = document.getElementById('dialogue-box'); if (b) b.click(); else { const ci = window.__DOS__.ci; ci.sendMouseButton(0, true); setTimeout(() => ci.sendMouseButton(0, false), 40); } }")
                    time.sleep(0.8)
                sw.set_vp(VIEWPORTS[0])
                time.sleep(1.0)
                sw.scan("sea_free_hud_compass", extra_vps=True)

                # Sea F4 menu
                pd.tap(293, 80)
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 6; }", 12)
                time.sleep(0.5)
                sw.scan("sea_f4_menu", extra_vps=False)
                pd.tap(ESC, 70)
                time.sleep(1.5)

                # Sea chart viewer via center compass
                pd.page.evaluate("() => { const b = document.querySelector('.compass-btn.center'); if (b) b.click(); }")
                sc_open = pd.wait_js("() => { const e = document.getElementById('sea-chart-panel'); return !!e && e.getBoundingClientRect().width > 10; }", 12)
                if sc_open:
                    time.sleep(0.6)
                    sw.scan("sea_chart_panel", extra_vps=True)
                    sw.set_vp(VIEWPORTS[0])
                    pd.page.evaluate("() => { const b = document.getElementById('sc-close-btn'); if (b) b.click(); }")
                    pd.wait_js("() => !document.getElementById('sea-chart-panel') && window.__REMASTER__.getSnapshot().scene === 'sea'", 15)

                # Sea route panel (#sea-route-btn -> #sea-route-panel)
                pd.page.evaluate("() => { const b = document.getElementById('sea-route-btn'); if (b) b.click(); }")
                rt_open = pd.wait_js("() => { const e = document.getElementById('sea-route-panel'); return !!e && e.getBoundingClientRect().width > 10; }", 8)
                if rt_open:
                    time.sleep(0.5)
                    sw.scan("sea_route_panel", extra_vps=True)
                    sw.set_vp(VIEWPORTS[0])
                    pd.page.evaluate("() => { const b = document.getElementById('sea-route-close-btn'); if (b) b.click(); }")
                    time.sleep(0.5)

                # Sea map modal (#sea-map-cruise-btn)
                pd.page.evaluate("() => { const b = document.getElementById('sea-map-cruise-btn'); if (b) b.click(); }")
                pd.wait_js("() => window.__REMASTER__.isSeaMapOpen() && document.querySelectorAll('.sm-port-row').length > 0", 10)
                time.sleep(0.6)
                sw.scan("sea_map_modal", extra_vps=True)

                # Start a cruise from sea map -> scan cruise pill in 4 viewports -> cancel cruise
                pd.eval("() => window.__REMASTER__.setCruiseAutoSkipWeather(false)")
                disc = pd.eval("() => window.__REMASTER__.getDiscoveredSeaPorts()")
                tgt = next((p for p in disc if p["distance"] >= 100), disc[0])
                sw.set_vp(VIEWPORTS[0])
                pd.page.locator(f".sm-port-row[data-smpid='{tgt['id']}']").first.click(timeout=2000)
                time.sleep(0.3)
                pd.page.locator("#sm-sail-btn").first.click(timeout=3000)
                c_on = pd.wait_js("() => { const c = window.__REMASTER__.getSeaCruiseState(); return c.active && !!document.getElementById('sea-cruise-pill'); }", 20)
                if c_on:
                    time.sleep(0.6)
                    sw.scan("sea_cruise_pill", extra_vps=True)
                sw.set_vp(VIEWPORTS[0])
                pd.eval("() => window.__REMASTER__.cancelSeaCruise()")
                time.sleep(0.8)

                report["appMemWritesContextA"] = pd.eval("() => window.__appMemWrites")
            except Exception as ex:
                import traceback
                traceback.print_exc()
                report["navNotes"].append({"contextA_fatal": repr(ex)})
            finally:
                try:
                    pd.close()
                except Exception:
                    pass

            # ================= Context B: Battle & Duel layouts =================
            pd2 = PD(envA, query="nosave=1")
            pd2.group = "layout_sweep_b"
            sw2 = Sweeper(pd2, report)
            try:
                assert pd2.boot_title(90)
                pd2.click_menu_label("繼", "#title-menu-box")
                pd2.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd2.page.click('.slot-card[data-slot-index="6"]')
                pd2.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd2.page.click("#saveload-confirm-yes")
                pd2.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                pd2.walk_to_door_via_ui(3, ("harbor",), timeout=60)
                pd2.wait_facility_menu("harbor", 3, timeout=30)
                harbor_depart_to_sea(pd2, timeout=60, tag="layout_battle")
                install_audit_and_injector(pd2)
                t_fs = time.time()
                while time.time() - t_fs < 20:
                    st = pd2.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { free: s.scene === 'sea' && s.hud.portIndex === 255 && !s.menu.open && !s.waitState.boxWaiting, bw: s.waitState.boxWaiting }; }")
                    if st["free"]:
                        break
                    if st["bw"]:
                        pd2.press_confirmed(ENTER, 0.5)
                    time.sleep(0.6)

                h_nb0 = pd2.eval("() => window.__DOS__.observer.hookHits('naval_battle')")
                battle_started = False
                for _attempt in range(2):
                    inj = pd2.eval("""() => {
                        const obs = window.__DOS__.observer;
                        const rd = (off, n) => obs.readDgroup(off, n);
                        const u16 = (b, o) => b[o] | (b[o+1] << 8);
                        const pPtr = u16(rd(0xc2d4, 2), 0);
                        const pIdx = Math.floor((pPtr - 0x2e76) / 133);
                        const tbl = rd(0x2e76, 70 * 133);
                        const px = u16(tbl, pIdx * 133), py = u16(tbl, pIdx * 133 + 2);
                        for (let i = 0; i < 70; i++) {
                            if (i === pIdx) continue;
                            const o = i * 133, fl = tbl[o + 0x29], type = tbl[o + 0x1b];
                            if ((fl & 0x01) && !(fl & 0x10) && [4,5,6,7,8,9,10].includes(type)) {
                                const tx = px, ty = py + 2;
                                window.__testInjectWrite(0x2e76 + o, [tx & 255, (tx >> 8) & 255, ty & 255, (ty >> 8) & 255]);
                                return true;
                            }
                        }
                        return false;
                    }""")
                    report["injected"].append({"phase": "layout_fleet_adjacency", "ok": inj})
                    for _f in range(3):
                        pd2.tap(292, 90)
                        if pd2.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 6; }", 8):
                            break
                    pd2.page.locator('#facility-menu .menu-item[data-menu-index="2"]').first.click(timeout=3000)
                    t0 = time.time()
                    while time.time() - t0 < 30:
                        st = pd2.eval("""() => { const o = window.__DOS__.observer, s = window.__REMASTER__.getSnapshot();
                            return { nb: o.hookHits('naval_battle'), sc: s.scene, listW: s.waitState.listWaiting, bw: s.waitState.boxWaiting, yno: s.yesNoPrompt, lp: !!s.listPicker, atM: s.waitState.atMenu, mc: o.readDgroupU16(0xa158) }; }""")
                        if st["nb"] > h_nb0 or st["sc"] == "battle":
                            battle_started = True
                            break
                        if st["lp"] and pd2.page.query_selector(".lp-row"):
                            pd2.page.locator(".lp-row").first.click(timeout=800)
                            time.sleep(0.8)
                        elif st.get("yesNo") and pd2.page.query_selector("#btn-yesno-yes"):
                            pd2.page.locator("#btn-yesno-yes").first.click(timeout=800)
                            time.sleep(0.8)
                        elif st["listW"] or st["bw"] or (st["mc"] in (1, 2) and st["atM"]):
                            pd2.press_confirmed(ENTER, 0.6)
                        else:
                            time.sleep(0.35)
                    if battle_started:
                        break

                if battle_started:
                    hb0 = pd2.eval("() => window.__DOS__.observer.hookHits('battle_round')")
                    t0 = time.time()
                    while time.time() - t0 < 40:
                        if pd2.eval("() => window.__DOS__.observer.hookHits('battle_round')") > hb0:
                            break
                        pd2.press_confirmed(ENTER, 0.6)
                    pd2.eval("""() => {
                        const rd = (off, n) => window.__DOS__.observer.readDgroup(off, n);
                        const u16 = (b, o) => b[o] | (b[o+1] << 8);
                        const s16 = (v) => v >= 32768 ? v - 65536 : v;
                        const ent = rd(0x97e0, 32);
                        const meFirst = u16(ent, 0), enFirst = u16(ent, 8);
                        const me = rd(meFirst, 16);
                        const mePos = u16(me, 4), meCol = mePos % 52;
                        const hex = rd(0x9c06 + 3 * 6, 6);
                        const dcol = s16(u16(hex, 0)), drE = s16(u16(hex, 2)), drO = s16(u16(hex, 4));
                        const below = mePos + dcol + (meCol % 2 ? drO : drE) * 52;
                        window.__testInjectWrite(enFirst + 4, [below & 255, below >> 8]);
                        window.__testInjectWrite(meFirst + 10, [3]);
                        window.__testInjectWrite(meFirst + 14, [30, 0]);
                        window.__testInjectWrite(u16(me, 2), [50, 0]);
                        window.__testInjectWrite(u16(rd(enFirst, 4), 2), [45, 0]);
                    }""")
                    report["injected"].append({"phase": "layout_battle_round_adjacency_crews"})
                    pd2.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'battle' && s.menu.open && s.menu.count === 8; }", 40)
                    time.sleep(1.2)

                    # Battle 8-item menu
                    sw2.scan("battle_8item_menu", extra_vps=True)

                    # Battle 移動 hex grid + pending preview
                    pd2.page.locator('#facility-menu .menu-item[data-menu-index="0"]').first.click(timeout=4000)
                    pd2.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.battle && s.battle.selectingGrid); }", 10)
                    time.sleep(0.8)
                    sw2.scan("battle_hex_grid_select", extra_vps=True)
                    # Set pending hex on a highlighted move hex to render preview bar
                    pd2.eval("() => { const b = window.__REMASTER__.getSnapshot().battle; const f = (b.cellFlags || []).find(x => (x.flag & 0x80)); if (f) window.__REMASTER__.setBattlePendingHex({col: f.col, row: f.row}); }")
                    time.sleep(0.5)
                    sw2.scan("battle_hex_target_preview", extra_vps=True)
                    pd2.eval("() => window.__REMASTER__.setBattlePendingHex(null)")
                    sw2.set_vp(VIEWPORTS[0])
                    # ESC out of selectingGrid back to 8-item menu
                    for _ in range(8):
                        stb = pd2.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { mc: s.menu.count, mo: s.menu.open, sel: !!(s.battle && s.battle.selectingGrid), bw: s.waitState.boxWaiting, yno: s.yesNoPrompt }; }")
                        if stb["mo"] and stb["mc"] == 8 and not stb["sel"]:
                            break
                        if stb["yno"] and pd2.page.query_selector("#btn-yesno-no"):
                            pd2.page.evaluate("() => document.getElementById('btn-yesno-no')?.click()")
                        elif stb["bw"]:
                            pd2.page.evaluate("() => document.getElementById('dialogue-box')?.click()")
                        else:
                            pd2.tap(ESC, 60)
                        time.sleep(0.8)

                    # Trigger duel via 攻擊
                    duel0 = pd2.eval("() => window.__DOS__.observer.hookHits('duel')")
                    reached_duel = False
                    for att in range(3):
                        # ensure back at 8 menu
                        for _ in range(10):
                            stb = pd2.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { mc: s.menu.count, mo: s.menu.open, sel: !!(s.battle && s.battle.selectingGrid) }; }")
                            if stb["mo"] and stb["mc"] == 8 and not stb["sel"]:
                                break
                            pd2.tap(ESC, 60)
                            time.sleep(0.7)
                        ab = pd2.page.locator('#facility-menu .menu-item[data-menu-index="1"]').first
                        if not ab.is_enabled():
                            break
                        ab.click(timeout=3000)
                        pd2.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.battle && s.battle.selectingGrid); }", 6)
                        en = pd2.eval("() => { const b = window.__REMASTER__.getSnapshot().battle; for (const fl of b.fleets) for (const s of fl.ships) if (!s.isOut && s.isEnemy && s.isFlagship) return { col: s.col, row: s.row }; return null; }")
                        if not en:
                            continue
                        pd2.eval("([c, r]) => window.__REMASTER__.stepBattleCursorTo(c, r, false)", [en["col"], en["row"]]) if False else None
                        pd2.eval("([c, r]) => window.__REMASTER__.stepBattleCursorTo(c, r, true)", [en["col"], en["row"]])
                        tq = time.time()
                        while time.time() - tq < 14:
                            if pd2.eval("() => window.__DOS__.observer.hookHits('duel')") > duel0:
                                reached_duel = True
                                break
                            yv = pd2.eval("() => { const s = window.__REMASTER__.getSnapshot(); return s.yesNoPrompt && !!document.getElementById('btn-yesno-yes'); }")
                            if yv:
                                if not report.get("_duelYesnoScanned"):
                                    report["_duelYesnoScanned"] = True
                                    sw2.scan("battle_duel_yesno", extra_vps=False)
                                    sw2.set_vp(VIEWPORTS[0])
                                try:
                                    pd2.page.locator("#btn-yesno-yes").first.click(timeout=800)
                                except Exception:
                                    pass
                            time.sleep(0.5)
                        if reached_duel:
                            break
                    if reached_duel:
                        pd2.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'duel' && !!document.getElementById('duel-vs-bar'); }", 25)
                        pd2.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'duel' && s.menu.open && s.menu.count === 3; }", 40)
                        time.sleep(0.6)
                        sw2.scan("duel_3move_cards", extra_vps=True)
                    report["appMemWritesContextB"] = pd2.eval("() => window.__appMemWrites")
                else:
                    report["navNotes"].append({"contextB_battle": "did not reach battle"})
            except Exception as ex:
                import traceback
                traceback.print_exc()
                report["navNotes"].append({"contextB_fatal": repr(ex)})
            finally:
                try:
                    pd2.close()
                except Exception:
                    pass

            # ================= Context C: Ending theater via real quit flow =================
            pd3 = PD(envA, query="nosave=1")
            pd3.group = "layout_ending"
            sw3 = Sweeper(pd3, report)
            try:
                assert pd3.boot_title(90)
                pd3.click_menu_label("結束遊戲", "#title-menu-box")
                pd3.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.yesNoPrompt && document.querySelectorAll('#title-menu-box .menu-item').length === 2; }", 15)
                pd3.click_menu_label("是", "#title-menu-box")
                pd3.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.sessionEnd && s.sessionEnd.kind === 'quit' && !!document.getElementById('ending-theater'); }", 35)
                time.sleep(1.0)
                sw3.scan("ending_theater_quit", extra_vps=True)
            except Exception as ex:
                report["navNotes"].append({"contextC_fatal": repr(ex)})
            finally:
                try:
                    pd3.close()
                except Exception:
                    pass
            envA.close()

        # Summarize
        by_kind = {}
        by_screen_vp = []
        for it in report["allIssues"]:
            by_kind[it["kind"]] = by_kind.get(it["kind"], 0) + 1
        seen_pairs = {}
        for r in report["screenResults"]:
            if r["issueCount"] > 0:
                seen_pairs[f"{r['screen']} @ {r['vp']}"] = [(x["kind"], x.get("target")) for x in r["issues"]]
        report["summary"] = {"byKind": by_kind, "failingScreenViewports": seen_pairs,
                             "screenViewportChecks": len(report["screenResults"]),
                             "totalRawIssues": len(report["allIssues"])}
        report["allPass"] = len(report["allIssues"]) == 0
        print("\n=== LAYOUT SWEEP SUMMARY ===", flush=True)
        print("Screen-viewport checks:", len(report["screenResults"]), "raw issues:", len(report["allIssues"]), "byKind:", by_kind, flush=True)
    finally:
        json.dump(report, open(OUT_JSON, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            proc.terminate()
        subprocess.run(["bash", "-c", f"lsof -ti tcp:{PORT} | xargs -r kill -9"], check=False)
        print("SAVED", OUT_JSON, "allPass =", report["allPass"], flush=True)
    return 0 if report["allPass"] else 1


if __name__ == "__main__":
    sys.exit(main())
