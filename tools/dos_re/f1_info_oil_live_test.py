#!/usr/bin/env python3
"""F1 情報十項補完與子界面殘留問題根治專項真機測試（專屬 preview 4197，進程組自清，嚴格串行）。

測試鐵律遵守：
  - 全程 nosave=1，不持久化瀏覽器存檔。
  - 瀏覽器部分零訪客記憶體注入（injected=[]，並在頁面包裝 obs.mem.write 計數器核實 0 調用）、
    零 model.ingest 事件注入（testEventBusInjections=[]），只用真實 UI 點擊與真實 DOS 鍵盤驅動。
  - 報告：out/dos_ref/traces/f1_info_oil_live_test.json；截圖：out/dos_ref/f1_info_oil_live/。

覆蓋範圍（全部基於反匯編 + 真機核實的機器碼契約）：
  1. 人物情報 InfoViewer（D81F 循環：左側 C999 詳情卡 + 右上常驻 list_menu 選人窗不再被居中彈窗遮蓋）：
     - 開啟即覆蓋、無 DOS；點第 3 人後左卡姓名/年齡/7 能力與 char_record 完全一致；DOM 節點不重建。
     - 物理鍵盤 DOWN+ENTER 選人同樣驅動左卡更新；ESC 按鈕乾淨回 F1 10 項菜單。
  2. 艦船情報 InfoViewer（D7E8 循環：C303 船詳情卡 + 選船列表）：切換第二艘船左卡與 S1 船卡圖更新、零 DOS。
  3. 航海圖油畫世界海圖（0FEA:DC2E / 5F74 / 3359）：全程覆蓋不露 DOS；已發現港過濾 (+0x15&0x10) 精確；
     點側欄港真鍵驅動內核游標移動；Enter 放大視圖與返回全圖；在游標模式與局部視圖模式下都能乾淨關閉。
  4. 航海日誌油畫分頁（0FEA:E47E / 38C2 / 382B）：條目重建帶日期、真鍵翻頁改變條目且面板節點不變、ESC 回 F1。
  5. 海港地圖油畫城區圖（0FEA:E10F + 3359 任意鍵兩段等待）：秒開覆蓋不再卡 transition、不露 DOS；一鍵返回。
  6. 發現物情報（slot=18，50 個發現物跨頁列表）：listSlot 上限放寬後變油畫 ListPicker，無 F1 菜單鬼影串字；
     翻頁、選發現物出 D1 發現物油畫卡、點卡關閉回到發現物列表全鏈路無 DOS。
  7. F2 單列 character_select 小選單（船長變更 / 水手比例）：GridPicker 用 post-menu_open print_str 標籤覆蓋、ESC 乾淨回 F2。
  8. 四個新面板三視口（1280×720 / 844×390 / 390×844）0 越界、與 HUD 0 重疊。
  9. 安全：瀏覽過程金錢分文不變、obs.mem.write 調用 0 次、0 console/page error、bundle sha256 記錄。
"""
from __future__ import annotations

import hashlib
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

from remaster_e2e_test import Env, PD, GAME  # noqa: E402
from subui_oil_live_test import viewport_boxes  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

PORT = 4197
ORIGIN = f"http://127.0.0.1:{PORT}"
REPORT_DIR = os.path.join(ROOT, "out", "dos_ref", "traces")
REPORT_P = os.path.join(REPORT_DIR, "f1_info_oil_live_test.json")
SHOT_DIR = os.path.join(ROOT, "out", "dos_ref", "f1_info_oil_live")


def start_own_preview() -> subprocess.Popen:
    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
        cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
    )
    t0 = time.time()
    while time.time() - t0 < 45:
        if proc.poll() is not None:
            raise SystemExit(f"preview exited early on port {PORT}")
        try:
            with urllib.request.urlopen(f"{ORIGIN}/", timeout=1) as r:
                if r.status == 200:
                    return proc
        except Exception:
            pass
        time.sleep(0.4)
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except Exception:
        proc.terminate()
    raise SystemExit(f"preview did not start on port {PORT}")


def add_check(report: dict, group: str, name: str, ok: bool, detail=""):
    report["checks"].append({"group": group, "name": name, "ok": bool(ok), "detail": detail})
    print(f"[{'PASS' if ok else 'FAIL'}] ({group}) {name}" + (f" — {str(detail)[:300]}" if detail else ""), flush=True)


def served_bundle_sha256() -> str:
    with urllib.request.urlopen(f"{ORIGIN}/", timeout=5) as r:
        html = r.read().decode("utf-8", errors="replace")
    m = re.search(r"assets/(main-[^\"]+\.js)", html)
    if not m:
        return "unresolved"
    with urllib.request.urlopen(f"{ORIGIN}/assets/{m.group(1)}", timeout=10) as r:
        return hashlib.sha256(r.read()).hexdigest()


def click_exact_menu_item(pd: PD, label: str, selector: str = "#facility-menu") -> bool:
    return bool(pd.eval(
        """([sel, label]) => {
            const norm = (s) => (s || '').replace(/\\s+/g, '');
            for (const root of document.querySelectorAll(sel)) {
                for (const b of root.querySelectorAll('.menu-item, button')) {
                    if (norm(b.textContent).replace(/^▸/, '') === norm(label) && !b.disabled) { b.click(); return true; }
                }
            }
            return false;
        }""",
        [selector, label],
    ))


def load_slot(pd: PD, slot_idx: int, expected_port: int | None = None) -> bool:
    pd.page.goto(f"{ORIGIN}/?nosave=1", wait_until="load")
    ok_boot = pd.boot_title(90)
    if not ok_boot:
        return False
    # Install zero-write guard counter on obs.mem.write (bound wrapper, never blocks legitimate calls)
    pd.eval("""() => {
        const obs = window.__OBS__;
        window.__memWriteCalls = 0;
        if (obs && obs.mem && typeof obs.mem.write === 'function' && !obs.mem.write.__counted) {
            const orig = obs.mem.write.bind(obs.mem);
            const wrapped = (...args) => { window.__memWriteCalls += 1; return orig(...args); };
            wrapped.__counted = true;
            obs.mem.write = wrapped;
        }
    }""")
    pd.click_menu_label("繼續", "#title-menu-box")
    pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
    pd.page.click(f'.slot-card[data-slot-index="{slot_idx}"]', timeout=8000)
    pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
    pd.page.click("#saveload-confirm-yes", timeout=8000)
    cond = "() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.waitState.townFree && s.covered; }"
    if expected_port is not None:
        cond = f"() => {{ const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === {expected_port} && s.waitState.townFree && s.covered; }}"
    ok_in = pd.advance_until(cond, timeout=60)
    time.sleep(0.6)
    return bool(ok_in)


def st_brief(pd: PD) -> dict:
    return pd.eval(
        """() => {
            const s = window.__REMASTER__.getSnapshot();
            const u32 = (o) => { const b = window.__OBS__.readDgroup(o,4); return (b[0]|b[1]<<8) + (b[2]|b[3]<<8)*65536; };
            return {
                scene: s.scene, covered: s.covered, fbKind: s.fallbackKind, fbReason: s.fallbackReason,
                dosVis: window.__REMASTER__.isFallbackVisible(),
                menuOpen: s.menu.open, menuCount: s.menu.count, menuVerified: s.menu.verified,
                menuItems: s.menu.items, townFree: s.waitState.townFree, box: s.waitState.boxWaiting,
                iv: !!s.infoViewer, lp: !!s.listPicker, gp: !!s.gridPicker, vl: !!s.voyageLog, sc: !!s.seaChart, pm: !!s.portMap,
                st: window.__OBS__.stack().slice(0, 8), money: u32(0x12ae),
            };
        }"""
    )


def clean_to_town(pd: PD, max_s: float = 26.0) -> bool:
    t0 = time.time()
    last_esc = 0.0
    while time.time() - t0 < max_s:
        b = st_brief(pd)
        if b["townFree"] and not b["menuOpen"] and not (b["iv"] or b["lp"] or b["gp"] or b["vl"] or b["sc"] or b["pm"]) and not b["box"]:
            return True
        now = time.time()
        if now - last_esc < 0.7:
            time.sleep(0.15)
            continue
        # Prefer clicking dedicated oil exit buttons (real UI click -> real DOS key macros)
        clicked = pd.eval(
            """() => {
                const q = (s) => { const b = document.querySelector(s); return !!(b && !b.disabled && b.offsetParent !== null); };
                if (q('#info-viewer .sub-esc-btn')) { document.querySelector('#info-viewer .sub-esc-btn').click(); return 'iv'; }
                if (q('#list-picker .sub-esc-btn')) { document.querySelector('#list-picker .sub-esc-btn').click(); return 'lp'; }
                if (q('#grid-picker .sub-esc-btn')) { document.querySelector('#grid-picker .sub-esc-btn').click(); return 'gp'; }
                if (q('#vl-close-btn')) { document.querySelector('#vl-close-btn').click(); return 'vl'; }
                if (q('#sc-close-btn')) { document.querySelector('#sc-close-btn').click(); return 'sc'; }
                if (q('#pm-close-btn')) { document.querySelector('#pm-close-btn').click(); return 'pm'; }
                const yes = document.getElementById('btn-yesno-no') || [...document.querySelectorAll('button')].find(x => x.textContent.replace(/\\s+/g,'') === '否' && x.offsetParent !== null);
                if (yes) { yes.click(); return 'no'; }
                return '';
            }"""
        )
        if not clicked:
            pd.tap(256, 60)
        last_esc = now
    b = st_brief(pd)
    print(f"  [clean_to_town warn] scene={b['scene']} townFree={b['townFree']} menu={b['menuOpen']}/{b['menuCount']} st={b['st'][:5]}", flush=True)
    return False


def open_f1_label(pd: PD, label: str) -> bool:
    clean_to_town(pd)
    pd.tap(290, 70)
    ok = pd.wait_js("() => { const m = window.__REMASTER__.getSnapshot().menu; return m.open && m.verified && m.count === 10; }", 12)
    if not ok:
        return False
    time.sleep(0.25)
    return click_exact_menu_item(pd, label, "#facility-menu")


def f1_back_to_menu_then_town(pd: PD) -> bool:
    # From a state expected to be F1 menu or townFree, ESC once if F1 menu open to reach townFree
    t0 = time.time()
    while time.time() - t0 < 12:
        b = st_brief(pd)
        if b["townFree"] and not b["menuOpen"]:
            return True
        pd.tap(256, 60)
        time.sleep(0.9)
    return bool(st_brief(pd)["townFree"])


def main() -> int:
    os.makedirs(REPORT_DIR, exist_ok=True)
    os.makedirs(SHOT_DIR, exist_ok=True)
    report = {
        "allPass": False,
        "checks": [],
        "injected": [],
        "testEventBusInjections": [],
        "bundleSha256": "",
        "startedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    proc = start_own_preview()
    t_start = time.time()
    try:
        report["bundleSha256"] = served_bundle_sha256()
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            try:
                # ================= SLOT #07 (Kochi, 7 people, 2 ships) =================
                ok_load7 = load_slot(pd, 6, expected_port=82)
                add_check(report, "setup", "Load Kochi slot #07 via real UI (nosave=1, zero RAM write)", ok_load7, st_brief(pd) if not ok_load7 else "")
                if ok_load7:
                    money7 = st_brief(pd)["money"]

                    # ---- A. 人物情報 InfoViewer ----
                    try:
                        clicked = open_f1_label(pd, "人物情報")
                        ok_iv = pd.wait_js("() => !!window.__REMASTER__.getSnapshot().infoViewer && !!document.getElementById('info-viewer')", 15)
                        time.sleep(0.5)
                        s_iv = pd.eval(
                            """() => {
                                const s = window.__REMASTER__.getSnapshot();
                                const iv = s.infoViewer;
                                const img = document.querySelector('#info-viewer .iv-portrait');
                                return {
                                    kind: iv && iv.kind, title: iv && iv.list.title, covered: s.covered, dosVis: window.__REMASTER__.isFallbackVisible(),
                                    name0: document.querySelector('#info-viewer .iv-name')?.textContent || '',
                                    statBars: document.querySelectorAll('#info-viewer .iv-detail .iv-stat').length,
                                    portOk: !!(img && img.complete && img.naturalWidth > 0),
                                    hasStandaloneListPicker: !!document.getElementById('list-picker'),
                                    rowCount: document.querySelectorAll('.iv-row').length,
                                    nameExpected2: iv ? (iv.list.rows[2] || {}).text : '',
                                };
                            }"""
                        )
                        add_check(report, "live-person", "F1 人物情報 opens side-by-side #info-viewer (not standalone modal) with portrait & 7 bars, 0 DOS",
                                  clicked and ok_iv and s_iv["kind"] == "person" and s_iv["covered"] and not s_iv["dosVis"]
                                  and s_iv["portOk"] and s_iv["statBars"] == 7 and not s_iv["hasStandaloneListPicker"] and s_iv["rowCount"] >= 3,
                                  json.dumps(s_iv, ensure_ascii=False))
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "person_iv_initial.png"))

                        # DOM identity markers before click
                        pd.eval("""() => {
                            window.__ivRef = document.getElementById('info-viewer');
                            window.__ivEscRef = document.querySelector('#info-viewer .sub-esc-btn');
                            window.__ivRowRefs = [...document.querySelectorAll('#info-viewer .iv-row')];
                        }""")
                        pd.page.locator("#info-viewer .iv-row").nth(2).click(timeout=4000)
                        t0 = time.time()
                        ok_switched = False
                        after2 = None
                        while time.time() - t0 < 8:
                            time.sleep(0.3)
                            after2 = pd.eval(
                                """() => {
                                    const s = window.__REMASTER__.getSnapshot();
                                    const p = s.infoViewer && s.infoViewer.person;
                                    if (!p || !s.infoViewer) return { name: '', person: null };
                                    const obs = window.__OBS__;
                                    const cr = obs.readDgroup(0x12b6 + p.charId * 50, 50);
                                    const stats = Array.from(cr.slice(0x1c, 0x23));
                                    return {
                                        name: document.querySelector('#info-viewer .iv-name')?.textContent || '',
                                        person: { name: p.name, charId: p.charId, age: p.age, navLv: p.navLv, batLv: p.batLv, stats: p.stats7.map(x => x.value) },
                                        cr: { age: cr[0x2a], navLv: cr[0x24], batLv: cr[0x25], stats },
                                        covered: s.covered, dosVis: window.__REMASTER__.isFallbackVisible(),
                                    };
                                }"""
                            )
                            if after2["name"] and after2["person"] and s_iv["nameExpected2"] and (
                                after2["name"] == s_iv["nameExpected2"] or s_iv["nameExpected2"].startswith(after2["name"].split("・")[0])
                            ):
                                ok_switched = True
                                break
                        cr_match = bool(after2 and after2.get("person") and after2["person"]["age"] == after2["cr"]["age"]
                                        and after2["person"]["navLv"] == after2["cr"]["navLv"] and after2["person"]["batLv"] == after2["cr"]["batLv"]
                                        and after2["person"]["stats"] == after2["cr"]["stats"])
                        add_check(report, "live-person", "Clicking specific person (row 3) updates left detail card to that person (no 'nothing happens')",
                                  ok_switched and after2 is not None and after2["covered"] and not after2["dosVis"],
                                  json.dumps({"expect": s_iv["nameExpected2"], "got": after2["name"] if after2 else None}, ensure_ascii=False))
                        add_check(report, "live-person", "Left person card numbers exactly equal kernel char_record bytes (age, nav/bat Lv, 7 stats)",
                                  cr_match, json.dumps(after2, ensure_ascii=False) if not cr_match else f"charId={after2['person']['charId']} name={after2['name']}")

                        dom_stable = pd.eval(
                            """() => {
                                const curRows = [...document.querySelectorAll('#info-viewer .iv-row')];
                                const sameRows = curRows.length === window.__ivRowRefs.length && curRows.every((b, i) => b === window.__ivRowRefs[i]);
                                return {
                                    ivSame: document.getElementById('info-viewer') === window.__ivRef,
                                    escSame: document.querySelector('#info-viewer .sub-esc-btn') === window.__ivEscRef,
                                    sameRows,
                                    title: window.__REMASTER__.getSnapshot().infoViewer?.list.title || '',
                                };
                            }"""
                        )
                        t_clean = re.sub(r"\s+", "", dom_stable["title"])
                        title_ok = not re.search(r"(.)\1{3,}", t_clean) and len(t_clean) <= 18
                        add_check(report, "live-person", "InfoViewer panel/rows/ESC DOM nodes identical after switching persons; list title clean (no ghost strings)",
                                  dom_stable["ivSame"] and dom_stable["escSame"] and dom_stable["sameRows"] and title_ok,
                                  json.dumps(dom_stable, ensure_ascii=False))
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "person_iv_switched_3rd.png"))

                        # Keyboard selection via real DOWN + ENTER updates card too (verify cursor moved & settle past flush_keys)
                        prev_name = after2["name"] if after2 else ""
                        cur_before_kb = pd.eval("() => { const b = window.__OBS__.readDgroup(0xa160,2); return b[0]|b[1]<<8; }")
                        pd.tap(264, 60)
                        pd.wait_js(f"() => {{ const b = window.__OBS__.readDgroup(0xa160,2); return (b[0]|b[1]<<8) !== {cur_before_kb}; }}", 4)
                        time.sleep(0.5)
                        pd.tap(257, 70)
                        t0 = time.time()
                        kb_changed = False
                        kb_name = ""
                        while time.time() - t0 < 8:
                            time.sleep(0.35)
                            kst = pd.eval("""() => {
                                const s = window.__REMASTER__.getSnapshot();
                                const p = s.infoViewer && s.infoViewer.person;
                                if (!p) return { name: '', domName: '', cid: -1, iv: false, dos: false };
                                return { name: p.name, domName: document.querySelector('#info-viewer .iv-name')?.textContent || '', cid: p.charId, iv: true, dos: window.__REMASTER__.isFallbackVisible() };
                            }""")
                            kb_name = kst["name"]
                            if kst["iv"] and not kst["dos"] and kst["cid"] >= 0:
                                kb_changed = kst["name"] != prev_name and kst.get("domName") == kst["name"]
                                if kb_changed:
                                    break
                        add_check(report, "live-person", "Physical keyboard DOWN+Enter selection also refreshes left person card (kernel-verified)",
                                  kb_changed, f"{prev_name} -> {kb_name}")

                        # Close via ESC button -> F1 10-item menu -> ESC to townFree
                        pd.page.click("#info-viewer .sub-esc-btn", timeout=3000)
                        ok_f1m = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.infoViewer && s.menu.open && s.menu.verified && s.menu.count === 10; }", 10)
                        add_check(report, "live-person", "InfoViewer ESC button closes cleanly back to oil F1 menu (0 DOS)",
                                  ok_f1m and not pd.eval("() => window.__REMASTER__.isFallbackVisible()"), st_brief(pd))
                        f1_back_to_menu_then_town(pd)
                    except Exception as e:
                        add_check(report, "live-person", "Person InfoViewer section ran without exception", False, str(e))
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "person_iv_error.png"))
                        clean_to_town(pd)

                    # ---- B. 艦船情報 InfoViewer ----
                    try:
                        open_f1_label(pd, "艦船情報")
                        ok_siv = pd.wait_js("() => { const iv = window.__REMASTER__.getSnapshot().infoViewer; return iv && iv.kind === 'ship' && !!document.querySelector('#info-viewer .iv-ship-card'); }", 15)
                        time.sleep(0.6)
                        sh0 = pd.eval(
                            """() => {
                                const iv = window.__REMASTER__.getSnapshot().infoViewer;
                                const img = document.querySelector('#info-viewer .iv-ship-card');
                                return {
                                    kind: iv && iv.kind, name: document.querySelector('#info-viewer .iv-name')?.textContent || '',
                                    rowText: iv ? (iv.list.rows[1] || iv.list.rows[0] || {}).text : '',
                                    shipImgOk: !!(img && img.complete && img.naturalWidth > 0),
                                    statBars: document.querySelectorAll('#info-viewer .iv-ship-stat').length,
                                    dosVis: window.__REMASTER__.isFallbackVisible(), total: iv ? iv.list.total : 0,
                                };
                            }"""
                        )
                        add_check(report, "live-ship", "F1 艦船情報 opens ship InfoViewer with S1 ship oil card image and 7 stat bars (0 DOS)",
                                  ok_siv and sh0["kind"] == "ship" and sh0["shipImgOk"] and sh0["statBars"] == 7 and not sh0["dosVis"],
                                  json.dumps(sh0, ensure_ascii=False))
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "ship_iv_initial.png"))
                        if sh0["total"] >= 2:
                            pd.eval("() => { window.__shipIvRef = document.getElementById('info-viewer'); }")
                            pd.page.locator("#info-viewer .iv-row").nth(1).click(timeout=4000)
                            t0 = time.time()
                            sh_switched = False
                            sh_got = ""
                            while time.time() - t0 < 7:
                                time.sleep(0.3)
                                sh_got = pd.eval("() => document.querySelector('#info-viewer .iv-name')?.textContent || ''")
                                if sh_got and sh0["rowText"] and (sh_got == sh0["rowText"] or sh_got in sh0["rowText"] or sh0["rowText"].replace("號", "") in sh_got):
                                    sh_switched = True
                                    break
                            same_iv = pd.eval("() => document.getElementById('info-viewer') === window.__shipIvRef")
                            add_check(report, "live-ship", "Clicking 2nd ship row updates left ship detail card (stays in same viewer, 0 DOS)",
                                      sh_switched and same_iv and not pd.eval("() => window.__REMASTER__.isFallbackVisible()"),
                                      json.dumps({"expect": sh0["rowText"], "got": sh_got}, ensure_ascii=False))
                            pd.page.screenshot(path=os.path.join(SHOT_DIR, "ship_iv_switched.png"))
                        pd.page.click("#info-viewer .sub-esc-btn", timeout=3000)
                        pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.infoViewer && (s.menu.open || s.waitState.townFree); }", 10)
                        f1_back_to_menu_then_town(pd)
                    except Exception as e:
                        add_check(report, "live-ship", "Ship InfoViewer section ran without exception", False, str(e))
                        clean_to_town(pd)

                    # ---- C. 航海圖 SeaChart ----
                    try:
                        pd.eval("""() => {
                            window.__scDosLeaks = 0;
                            if (!window.__scMon) {
                                window.__scMon = setInterval(() => {
                                    const p = document.getElementById('sea-chart-panel');
                                    if (p) {
                                        const s = window.__REMASTER__.getSnapshot();
                                        if (window.__REMASTER__.isFallbackVisible()) window.__scDosLeaks++;
                                    }
                                }, 35);
                            }
                        }""")
                        clicked_sc = open_f1_label(pd, "航海圖")
                        ok_sc = pd.wait_js("() => !!window.__REMASTER__.getSnapshot().seaChart && !!document.getElementById('sea-chart-canvas')", 20)
                        time.sleep(0.6)
                        sc0 = pd.eval(
                            """() => {
                                const s = window.__REMASTER__.getSnapshot();
                                const sc = s.seaChart;
                                const cv = document.getElementById('sea-chart-canvas');
                                let landPx = 0;
                                if (cv) {
                                    const ctx = cv.getContext('2d');
                                    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
                                    for (let i = 0; i < d.length; i += 64) {
                                        if (d[i] > 175 && d[i+1] > 150 && d[i+2] < 185) landPx++;
                                    }
                                }
                                // Verify all listed ports really have +0x15 & 0x10 discovery bit in kernel DGROUP
                                const obs = window.__OBS__;
                                const notDisc = sc ? sc.ports.filter(p => (obs.readDgroup(0x5f54 + 22*p.id + 0x15, 1)[0] & 0x10) === 0).map(p => p.id) : [-1];
                                return {
                                    has: !!sc, covered: s.covered, dosVis: window.__REMASTER__.isFallbackVisible(),
                                    mode: sc && sc.mode, portsN: sc ? sc.ports.length : 0, notDisc, landPx,
                                    portBtns: document.querySelectorAll('.sc-port-btn').length,
                                    cur0: sc ? [sc.cursorCol, sc.cursorRow] : null,
                                };
                            }"""
                        )
                        add_check(report, "live-seachart", "F1 航海圖 opens oil world sea chart immediately with 0 DOS fallback (no DOS return)",
                                  clicked_sc and ok_sc and sc0["has"] and sc0["covered"] and not sc0["dosVis"], json.dumps(sc0, ensure_ascii=False)[:260])
                        ok_mode1 = pd.wait_js("() => window.__REMASTER__.getSnapshot().seaChart?.mode === 'cursor'", 15)
                        time.sleep(0.4)
                        sc_base_ok = pd.eval(
                            """() => {
                                const cv = document.getElementById('sea-chart-canvas');
                                const ctx = cv.getContext('2d');
                                const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
                                let landPx = 0;
                                for (let i = 0; i < d.length; i += 64) if (d[i] > 175 && d[i+1] > 150 && d[i+2] < 185) landPx++;
                                return { landPx, mode: window.__REMASTER__.getSnapshot().seaChart?.mode };
                            }"""
                        )
                        add_check(report, "live-seachart", "Sea chart canvas renders coastline map and discovered-only port markers (kernel +0x15&0x10 verified)",
                                  ok_mode1 and sc_base_ok["landPx"] > 1500 and sc0["portsN"] > 0 and sc0["notDisc"] == [] and sc0["portBtns"] == sc0["portsN"],
                                  json.dumps({"mode": sc_base_ok["mode"], "landPx": sc_base_ok["landPx"], "ports": sc0["portsN"], "notDisc": sc0["notDisc"]}))
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "sea_chart_initial.png"))

                        # Click a sidebar port -> moves kernel 5F74 cursor (real arrow keys)
                        before_cur = pd.eval("() => { const s = window.__REMASTER__.getSnapshot().seaChart; return [s.cursorCol, s.cursorRow]; }")
                        pd.page.locator(".sc-port-btn").nth(min(2, sc0["portsN"] - 1)).click(timeout=3000)
                        t0 = time.time()
                        moved_cur = False
                        after_cur = before_cur
                        while time.time() - t0 < 10:
                            time.sleep(0.35)
                            after_cur = pd.eval("() => { const s = window.__REMASTER__.getSnapshot().seaChart; return s ? [s.cursorCol, s.cursorRow] : null; }")
                            if after_cur and after_cur != before_cur:
                                moved_cur = True
                                break
                        add_check(report, "live-seachart", "Clicking discovered port in sidebar moves kernel 5F74 cursor via real arrow keys",
                                  moved_cur, f"{before_cur} -> {after_cur}")

                        # Zoom to view mode (Enter): kernel only zooms revealed chart cells (3x3 bitmap DG[0xDE8] != 0;
                        # else info_sea_chart DD11 jumps straight back to 5F74 cursor loop). Click map at player ship
                        # position (always revealed) via real canvas click, then click zoom button (retry if swallowed).
                        pmap_pos = pd.eval("""() => {
                            const s = window.__REMASTER__.getSnapshot().seaChart;
                            const cv = document.getElementById('sea-chart-canvas');
                            const r = cv.getBoundingClientRect();
                            return { x: r.left + (s.playerX / 2160) * r.width, y: r.top + (s.playerY / 1080) * r.height };
                        }""")
                        if pmap_pos and pmap_pos["x"] > 0:
                            pd.page.mouse.click(pmap_pos["x"], pmap_pos["y"])
                            time.sleep(1.2)
                        ok_view = False
                        for _ztry in range(3):
                            if pd.eval("() => { const s = window.__REMASTER__.getSnapshot().seaChart; return !!s && s.mode === 'cursor'; }"):
                                pd.page.click("#sc-zoom-btn", timeout=3000)
                            ok_view = pd.wait_js("() => window.__REMASTER__.getSnapshot().seaChart?.mode === 'view'", 12)
                            if ok_view:
                                break
                        time.sleep(0.5)
                        view_no_dos = not pd.eval("() => window.__REMASTER__.isFallbackVisible()")
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "sea_chart_view_mode.png"))
                        # While in view mode, close 海圖 directly (tests 3359 two-stage close!)
                        pd.page.click("#sc-close-btn", timeout=3000)
                        ok_closed_from_view = pd.wait_js("() => !window.__REMASTER__.getSnapshot().seaChart && !document.getElementById('sea-chart-panel')", 12)
                        time.sleep(1.2)
                        leaks_after_view_close = pd.eval("() => window.__scDosLeaks")
                        add_check(report, "live-seachart", "Enter zoom enters local view mode without DOS and close button exits 3359 view cleanly",
                                  ok_view and view_no_dos and ok_closed_from_view and leaks_after_view_close == 0,
                                  json.dumps({"okView": ok_view, "viewNoDos": view_no_dos, "closed": ok_closed_from_view, "dosLeaks": leaks_after_view_close}))
                        f1_back_to_menu_then_town(pd)

                        # Also test reopen + move cursor by map click + close from cursor mode
                        open_f1_label(pd, "航海圖")
                        ok_sc2 = pd.wait_js("() => window.__REMASTER__.getSnapshot().seaChart?.mode === 'cursor' && !!document.getElementById('sea-chart-canvas')", 20)
                        if ok_sc2:
                            box = pd.page.locator("#sea-chart-canvas").bounding_box()
                            if box and box["width"] > 50:
                                pd.page.mouse.click(box["x"] + box["width"] * 0.35, box["y"] + box["height"] * 0.42)
                            time.sleep(1.2)
                            pd.page.click("#sc-close-btn", timeout=3000)
                            ok_closed_cur = pd.wait_js("() => !window.__REMASTER__.getSnapshot().seaChart && !document.getElementById('sea-chart-panel')", 12)
                            time.sleep(1.0)
                        else:
                            ok_closed_cur = False
                        leaks_total = pd.eval("() => window.__scDosLeaks")
                        add_check(report, "live-seachart", "Reopen sea chart, map click cursor move and cursor-mode close: 0 DOS leak frames across entire session",
                                  ok_sc2 and ok_closed_cur and leaks_total == 0, f"okSc2={ok_sc2} closed={ok_closed_cur} dosLeaks={leaks_total}")
                        f1_back_to_menu_then_town(pd)
                    except Exception as e:
                        add_check(report, "live-seachart", "SeaChart section ran without exception", False, str(e))
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "sea_chart_error.png"))
                        clean_to_town(pd)

                    # ---- D. 航海日誌 VoyageLog ----
                    try:
                        open_f1_label(pd, "航海日誌")
                        ok_vl = pd.wait_js("() => !!window.__REMASTER__.getSnapshot().voyageLog && !!document.getElementById('voyage-log-panel')", 18)
                        time.sleep(0.6)
                        vl0 = pd.eval(
                            """() => {
                                const s = window.__REMASTER__.getSnapshot();
                                const vl = s.voyageLog;
                                return {
                                    entries: vl ? vl.entries : [], hasPrev: vl ? vl.hasPrev : false, hasNext: vl ? vl.hasNext : false,
                                    prevIdx: vl ? vl.prevIndex : null, nextIdx: vl ? vl.nextIndex : null,
                                    covered: s.covered, dosVis: window.__REMASTER__.isFallbackVisible(),
                                    domEntries: document.querySelectorAll('.vl-entry').length,
                                };
                            }"""
                        )
                        first_date_ok = bool(vl0["entries"] and re.search(r"\d{4}\s*/\s*\d{1,2}\s*/\s*\d{1,2}", vl0["entries"][0]))
                        add_check(report, "live-log", "F1 航海日誌 opens oil journal (date-prefixed entries) with 0 DOS fallback",
                                  ok_vl and vl0["covered"] and not vl0["dosVis"] and len(vl0["entries"]) >= 2 and vl0["domEntries"] == len(vl0["entries"]) and first_date_ok,
                                  json.dumps({"n": len(vl0["entries"]), "first": vl0["entries"][:1], "hasPrev": vl0["hasPrev"], "hasNext": vl0["hasNext"]}, ensure_ascii=False))
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "voyage_log_initial.png"))

                        # Flip page via whichever button is enabled
                        btn_sel = "#vl-prev-btn" if (vl0["hasPrev"] and vl0["prevIdx"] is not None) else "#vl-next-btn"
                        if (btn_sel == "#vl-prev-btn" and vl0["hasPrev"]) or (btn_sel == "#vl-next-btn" and vl0["hasNext"]):
                            before_txt = "|".join(vl0["entries"])
                            pd.eval("() => { window.__vlRef = document.getElementById('voyage-log-panel'); }")
                            pd.page.click(btn_sel, timeout=3000)
                            t0 = time.time()
                            flipped = False
                            new_entries = []
                            while time.time() - t0 < 7:
                                time.sleep(0.35)
                                st_vl = pd.eval("() => ({ e: window.__REMASTER__.getSnapshot().voyageLog?.entries || [], dos: window.__REMASTER__.isFallbackVisible(), open: !!window.__REMASTER__.getSnapshot().voyageLog })")
                                new_entries = st_vl["e"]
                                if st_vl["open"] and not st_vl["dos"] and "|".join(new_entries) != before_txt and len(new_entries) > 0:
                                    flipped = True
                                    break
                            vl_same_node = pd.eval("() => document.getElementById('voyage-log-panel') === window.__vlRef")
                            add_check(report, "live-log", "VoyageLog real-key page turn changes entries while keeping panel DOM & 0 DOS",
                                      flipped and vl_same_node, f"flipped={flipped} sampleNew={new_entries[:1]}")
                            pd.page.screenshot(path=os.path.join(SHOT_DIR, "voyage_log_flipped.png"))

                        pd.page.click("#vl-close-btn", timeout=3000)
                        ok_vl_closed = pd.wait_js("() => !window.__REMASTER__.getSnapshot().voyageLog && (window.__REMASTER__.getSnapshot().menu.open || window.__REMASTER__.getSnapshot().waitState.townFree)", 10)
                        add_check(report, "live-log", "VoyageLog close button exits cleanly (0 DOS)", ok_vl_closed and not pd.eval("() => window.__REMASTER__.isFallbackVisible()"), st_brief(pd))
                        f1_back_to_menu_then_town(pd)
                    except Exception as e:
                        add_check(report, "live-log", "VoyageLog section ran without exception", False, str(e))
                        clean_to_town(pd)

                    # ---- E. 海港地圖 PortMap ----
                    try:
                        open_f1_label(pd, "海港地圖")
                        ok_pm = pd.wait_js("() => !!window.__REMASTER__.getSnapshot().portMap && !!document.getElementById('port-map-canvas')", 10)
                        t0 = time.time()
                        pm_dos_any = False
                        while time.time() - t0 < 3.0:
                            if pd.eval("() => window.__REMASTER__.isFallbackVisible() || !window.__REMASTER__.getSnapshot().covered"):
                                pm_dos_any = True
                            time.sleep(0.1)
                        pm_info = pd.eval(
                            """() => {
                                const s = window.__REMASTER__.getSnapshot();
                                const pm = s.portMap;
                                return {
                                    doorsN: pm ? pm.doors.length : 0, domBtns: document.querySelectorAll('.pm-door-btn').length,
                                    covered: s.covered, dosVis: window.__REMASTER__.isFallbackVisible(),
                                    st: window.__OBS__.stack().slice(0, 6),
                                };
                            }"""
                        )
                        add_check(report, "live-portmap", "F1 海港地圖 opens oil town map without DOS or stuck transition",
                                  ok_pm and pm_info["covered"] and not pm_info["dosVis"] and not pm_dos_any and pm_info["doorsN"] >= 8 and pm_info["domBtns"] == pm_info["doorsN"],
                                  json.dumps(pm_info, ensure_ascii=False))
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "port_map_oil.png"))
                        pd.page.click("#pm-close-btn", timeout=3000)
                        ok_pm_closed = pd.wait_js("() => !window.__REMASTER__.getSnapshot().portMap && (window.__REMASTER__.getSnapshot().menu.open || window.__REMASTER__.getSnapshot().waitState.townFree)", 10)
                        time.sleep(0.8)
                        add_check(report, "live-portmap", "PortMap close button exits cleanly through 3359 (0 DOS)",
                                  ok_pm_closed and not pd.eval("() => window.__REMASTER__.isFallbackVisible()"), st_brief(pd))
                        f1_back_to_menu_then_town(pd)
                    except Exception as e:
                        add_check(report, "live-portmap", "PortMap section ran without exception", False, str(e))
                        clean_to_town(pd)

                    # ---- F. F2 character_select small selector oil coverage ----
                    try:
                        for lbl in ["船長變更", "水手比例"]:
                            clean_to_town(pd)
                            pd.tap(291, 70)
                            okf2 = pd.wait_js("() => { const m = window.__REMASTER__.getSnapshot().menu; return m.open && m.verified && m.count === 6; }", 12)
                            time.sleep(0.25)
                            clicked_f2 = click_exact_menu_item(pd, lbl, "#facility-menu")
                            ok_gp = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.gridPicker && s.gridPicker.cells.length >= 1; }", 10)
                            time.sleep(0.4)
                            ginfo = pd.eval(
                                """() => {
                                    const s = window.__REMASTER__.getSnapshot();
                                    const gp = s.gridPicker;
                                    return {
                                        count: gp ? gp.count : 0, cols: gp ? gp.cols : 0,
                                        labels: gp ? gp.cells.map(c => c.text) : [],
                                        covered: s.covered, dosVis: window.__REMASTER__.isFallbackVisible(),
                                    };
                                }"""
                            )
                            labels_ok = bool(ginfo["labels"]) and all(t and t != "…" for t in ginfo["labels"])
                            add_check(report, "live-f2grid", f"F2 {lbl} character_select covered by oil GridPicker with real drawn labels (0 DOS)",
                                      okf2 and clicked_f2 and ok_gp and labels_ok and ginfo["covered"] and not ginfo["dosVis"] and pd.page.is_visible("#grid-picker"),
                                      json.dumps(ginfo, ensure_ascii=False))
                            pd.page.screenshot(path=os.path.join(SHOT_DIR, f"f2_grid_{lbl}.png"))
                            # Close via GridPicker header ESC button -> F2 6-item menu
                            pd.page.click("#grid-picker .sub-esc-btn", timeout=3000)
                            ok_back_f2 = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.gridPicker && s.menu.open && s.menu.verified && s.menu.count === 6; }", 10)
                            add_check(report, "live-f2grid", f"F2 {lbl} GridPicker ESC returns to F2 6-item menu", ok_back_f2, st_brief(pd))
                            clean_to_town(pd)
                    except Exception as e:
                        add_check(report, "live-f2grid", "F2 GridPicker section ran without exception", False, str(e))
                        clean_to_town(pd)

                    # ---- L1. 3-viewport bounds for 4 panels ----
                    try:
                        checks_layout = {}
                        for key, open_fn, sel in [
                            ("infoViewer", lambda: open_f1_label(pd, "人物情報"), "#info-viewer"),
                            ("seaChart", lambda: open_f1_label(pd, "航海圖"), "#sea-chart-panel"),
                            ("voyageLog", lambda: open_f1_label(pd, "航海日誌"), "#voyage-log-panel"),
                            ("portMap", lambda: open_f1_label(pd, "海港地圖"), "#port-map-panel"),
                        ]:
                            open_fn()
                            ok_open = pd.wait_js(f"() => !!document.querySelector('{sel}')", 18)
                            time.sleep(0.7)
                            vp_ok = {}
                            for label, w, h in [("desktop", 1280, 720), ("landscape", 844, 390), ("portrait", 390, 844)]:
                                pd.page.set_viewport_size({"width": w, "height": h})
                                time.sleep(0.55)
                                vp_ok[label] = viewport_boxes(pd, sel)
                            pd.page.set_viewport_size({"width": 1280, "height": 720})
                            time.sleep(0.5)
                            all_ok = ok_open and all(v.get("present") and v.get("inViewport") and v.get("overlapHud") == 0 for v in vp_ok.values())
                            checks_layout[key] = all_ok
                            add_check(report, "layout", f"Panel {key} fits 1280x720 / 844x390 / 390x844 in bounds with 0 HUD overlap",
                                      all_ok, json.dumps({k: (v.get("inViewport"), v.get("overlapHud"), v.get("rect")) for k, v in vp_ok.items()}, ensure_ascii=False)[:420])
                            clean_to_town(pd)
                    except Exception as e:
                        add_check(report, "layout", "Layout section ran without exception", False, str(e))
                        pd.page.set_viewport_size({"width": 1280, "height": 720})
                        clean_to_town(pd)

                    money7_end = st_brief(pd)["money"]
                    mw7 = pd.eval("() => window.__memWriteCalls || 0")
                    add_check(report, "safety", "Slot #07 browsing never spends money and never calls obs.mem.write",
                              money7_end == money7 and mw7 == 0, f"money {money7} -> {money7_end}, mem.write calls={mw7}")
                else:
                    add_check(report, "setup", "Slot #07 tests skipped because load failed", False, "")

                # ================= SLOT #02 (50 discoveries, listSlot=18) =================
                try:
                    ok_load2 = load_slot(pd, 2)
                    add_check(report, "setup", "Load slot #2 with 50 discoveries via real UI", ok_load2, "" if ok_load2 else st_brief(pd))
                    if ok_load2:
                        money2 = st_brief(pd)["money"]
                        open_f1_label(pd, "發現物情報")
                        ok_dlp = pd.wait_js("() => { const lp = window.__REMASTER__.getSnapshot().listPicker; return lp && lp.total === 50 && !!document.getElementById('list-picker'); }", 15)
                        time.sleep(0.6)
                        dl0 = pd.eval(
                            """() => {
                                const s = window.__REMASTER__.getSnapshot();
                                const lp = s.listPicker;
                                return {
                                    total: lp ? lp.total : 0, rows: lp ? lp.rows.map(r => r.text) : [], title: lp ? lp.title : '',
                                    covered: s.covered, dosVis: window.__REMASTER__.isFallbackVisible(), pageStart: lp ? lp.pageStart : -1,
                                };
                            }"""
                        )
                        f1_strings = ["自艦隊情報", "艦船情報", "人物情報", "主公情報", "積載情報", "積載一覽表", "發現物情報", "航海圖", "航海日誌", "海港地圖"]
                        ghost_rows = [r for r in dl0["rows"] if any(fs in r for fs in f1_strings)]
                        non_empty_rows = sum(1 for r in dl0["rows"] if r.strip())
                        title_clean = not re.search(r"(.)\1{3,}", re.sub(r"\s+", "", dl0["title"]))
                        add_check(report, "live-disc", "F1 發現物情報 (listSlot=18, 50 items) opens oil ListPicker without F1-menu ghost text",
                                  ok_dlp and dl0["total"] == 50 and non_empty_rows >= 5 and ghost_rows == [] and title_clean and dl0["covered"] and not dl0["dosVis"],
                                  json.dumps({"total": dl0["total"], "rows": dl0["rows"][:6], "title": dl0["title"], "ghosts": ghost_rows}, ensure_ascii=False))
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "disc_list_oil.png"))

                        # Page next via UI button -> pageStart changes
                        prev_ps = dl0["pageStart"]
                        next_enabled = pd.eval("() => { const b = document.getElementById('list-next-btn'); return !!(b && !b.disabled); }")
                        page_moved = False
                        if next_enabled:
                            pd.page.click("#list-next-btn", timeout=3000)
                            t0 = time.time()
                            while time.time() - t0 < 6:
                                time.sleep(0.3)
                                ps = pd.eval("() => window.__REMASTER__.getSnapshot().listPicker?.pageStart ?? -1")
                                if ps != prev_ps and ps >= 0:
                                    page_moved = True
                                    break
                        add_check(report, "live-disc", "Discovery ListPicker page-next button turns kernel list page via real RIGHT key",
                                  next_enabled and page_moved, f"pageStart {prev_ps} -> {pd.eval('() => window.__REMASTER__.getSnapshot().listPicker?.pageStart')}")

                        # Select a discovery -> D1 card shows (0 DOS), click card to close -> back to discovery list
                        pd.page.locator("#list-picker .lp-row").nth(0).click(timeout=4000)
                        ok_dcard = pd.wait_js("() => !!window.__REMASTER__.getSnapshot().discoveryIndex && !!document.getElementById('discovery-card') && window.__REMASTER__.getSnapshot().covered", 12)
                        dimg_ok = pd.wait_js("() => { const i = document.querySelector('#discovery-card img'); return !!(i && i.complete && i.naturalWidth > 0); }", 5)
                        time.sleep(0.4)
                        d_dos = pd.eval("() => window.__REMASTER__.isFallbackVisible()")
                        add_check(report, "live-disc", "Selecting a discovery opens D1 oil discovery card (decoded image, 0 DOS)",
                                  ok_dcard and dimg_ok and not d_dos, f"dimg={dimg_ok} dos={d_dos}")
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "disc_card_from_info.png"))
                        pd.page.click("#discovery-card", timeout=3000)
                        ok_back_dlp = pd.wait_js("() => { const lp = window.__REMASTER__.getSnapshot().listPicker; return !window.__REMASTER__.getSnapshot().discoveryIndex && lp && lp.total === 50; }", 10)
                        add_check(report, "live-disc", "Clicking D1 discovery card closes detail and returns to discovery oil ListPicker (full viewer loop works)",
                                  ok_back_dlp and not pd.eval("() => window.__REMASTER__.isFallbackVisible()"), st_brief(pd))
                        clean_to_town(pd)

                        money2_end = st_brief(pd)["money"]
                        mw2 = pd.eval("() => window.__memWriteCalls || 0")
                        add_check(report, "safety", "Slot #2 discovery browsing never spends money and never calls obs.mem.write",
                                  money2_end == money2 and mw2 == 0, f"money {money2} -> {money2_end}, mem.write calls={mw2}")
                    else:
                        add_check(report, "setup", "Slot #2 tests skipped because load failed", False, "")
                except Exception as e:
                    add_check(report, "live-disc", "Discovery section ran without exception", False, str(e))

                add_check(report, "safety", "Zero console / page errors across entire test run", len(pd.errors) == 0, json.dumps(pd.errors[:5], ensure_ascii=False))
            finally:
                pd.close()
                env.close()
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            proc.kill()
        passed = sum(1 for c in report["checks"] if c["ok"])
        report["passed"] = passed
        report["total"] = len(report["checks"])
        report["allPass"] = passed == len(report["checks"]) and len(report["checks"]) > 0
        report["elapsedSec"] = round(time.time() - t_start, 1)
        with open(REPORT_P, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
    print(f"\nRESULT: {report['passed']}/{report['total']} passed, allPass={report['allPass']} ({report['elapsedSec']}s), sha={report['bundleSha256'][:16]}", flush=True)
    return 0 if report["allPass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
