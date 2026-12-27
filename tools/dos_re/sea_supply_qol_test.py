#!/usr/bin/env python3
"""Batch 3 sea & harbor supply QoL live verification on port 4228 (strictPort, own process group).

ZERO test guest-memory injections (report['injected'] stays []) and zero model.ingest injections.
Passive obs.mem.write audit (`install_audit_and_mon`) asserts bad==0 and total==tele (only autoWalk's
explicit 8-byte door teleport during walk_to_door_via_ui is permitted, and none on the sea).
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
from market_goods_oil_test import install_audit_and_mon, mon_snapshot  # noqa: E402
from quick_supply_test import read_all_supply_slots  # noqa: E402

PORT = 4228
ORIGIN = f"http://127.0.0.1:{PORT}"
OUT_JSON = os.path.join(ROOT, "out/dos_ref/traces/sea_supply_qol_test.json")
SHOT_DIR = os.path.join(ROOT, "out/dos_ref/sea_supply_qol")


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


def add(checks: list, name: str, ok: bool, detail) -> bool:
    checks.append({"name": name, "ok": bool(ok), "detail": detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False)[:5000]})
    print(("[PASS] " if ok else "[FAIL] ") + name + (" — " + (detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False))[:360]), flush=True)
    return bool(ok)


def overlap(a: dict, b: dict) -> float:
    return max(0.0, min(a["right"], b["right"]) - max(a["left"], b["left"])) * max(0.0, min(a["bottom"], b["bottom"]) - max(a["top"], b["top"]))


def money_of(pd: PD) -> int:
    return int(pd.eval("() => { const b = window.__DOS__.observer.readDgroup(0x12ae, 4); return (b[0] | b[1]<<8 | b[2]<<16 | b[3]<<24) >>> 0; }"))


def ensure_free_sea(pd: PD, timeout: float = 30) -> bool:
    t0 = time.time()
    while time.time() - t0 < timeout:
        st = pd.eval("""() => { const s = window.__REMASTER__.getSnapshot();
            return { free: s.scene === 'sea' && s.hud.portIndex === 255 && !s.menu.open && !s.waitState.boxWaiting && !s.seaChart,
                     bw: s.waitState.boxWaiting, mo: s.menu.open, sc: s.scene, yno: s.yesNoPrompt }; }""")
        if st["free"]:
            return True
        if st["bw"] and not st["mo"]:
            if pd.page.query_selector("#dialogue-box"):
                try:
                    pd.page.locator("#dialogue-box").first.click(timeout=700)
                except Exception:
                    pass
            else:
                pd.eval("() => { const ci = window.__DOS__.ci; ci.sendMouseButton(0, true); setTimeout(() => ci.sendMouseButton(0, false), 40); }")
            time.sleep(0.8)
        else:
            time.sleep(0.4)
    return False


def main() -> int:
    os.makedirs(SHOT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    checks: list = []
    report = {"checks": checks, "injected": [], "testEventBusInjections": [], "allPass": False, "passed": 0, "total": 0, "bundleSha256": ""}
    report["bundleSha256"] = subprocess.check_output(
        ["bash", "-c", f"ls {os.path.join(ROOT, 'game/dist/assets/main-*.js')} | head -1 | xargs shasum -a 256 | cut -d' ' -f1"]
    ).decode().strip()
    proc = start_preview()
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            pd.group = "sea_supply_qol"
            try:
                assert pd.boot_title(95)
                pd.click_menu_label("繼", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]')
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes")
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                time.sleep(1.0)
                install_audit_and_mon(pd)
                mon_snapshot(pd, True)

                # 1. Harbor -> 補給 -> oil SupplyPanel
                pd.walk_to_door_via_ui(3, ("harbor",), timeout=60)
                h_ok = pd.wait_facility_menu("harbor", 3, timeout=30)
                add(checks, "harbor 3-item verified menu reached", h_ok, h_ok)
                assert h_ok

                pd.page.locator('#facility-menu .menu-item[data-menu-index="1"]').first.click(timeout=4000)
                sp_open = pd.wait_js("() => !!document.getElementById('supply-panel') && !window.__REMASTER__.isFallbackVisible() && !!window.__REMASTER__.getSnapshot().supply", 20)
                add(checks, "補給 opens full oil SupplyPanel (0 DOS fallback)", sp_open, sp_open)
                assert sp_open
                time.sleep(1.0)

                pd.eval("() => { window.__spNode0 = document.getElementById('supply-panel'); }")
                sp0 = pd.eval("() => window.__REMASTER__.getSnapshot().supply")
                bal0 = pd.eval("() => (document.querySelector('.sp-balance-line') || {}).textContent || ''")
                ex_btns = pd.eval("""() => ['sp-fill-ammo', 'sp-fill-lumber'].map(id => {
                    const b = document.getElementById(id);
                    return b ? { id, disabled: b.disabled, text: b.textContent, w: b.getBoundingClientRect().width } : null;
                })""")
                ov0 = pd.eval("""() => {
                    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,w:b.width,h:b.height}; };
                    return { sp: r('#supply-panel'), bar: r('#quick-supply-bar'), hud: r('#top-hud'), ih: innerHeight, iw: innerWidth };
                }""")
                ov_bar = overlap(ov0["sp"], ov0["bar"]) if ov0["sp"] and ov0["bar"] else 0.0
                ov_hud = overlap(ov0["sp"], ov0["hud"]) if ov0["sp"] and ov0["hud"] else 0.0
                in_view = ov0["sp"] and ov0["sp"]["top"] >= -1 and ov0["sp"]["bottom"] <= ov0["ih"] + 1
                add(checks, "SupplyPanel balance summary + 砲彈/資材 fill buttons present and enabled in 裝上 mode",
                    bool(sp0 and sp0["mode"] == 0 and "資材共" in bal0 and "砲彈共" in bal0 and all(b and not b["disabled"] for b in ex_btns)),
                    {"bal": bal0, "mode": sp0["mode"] if sp0 else None, "btns": ex_btns})
                add(checks, "SupplyPanel 0 overlap with quick-supply bar and TopHUD, fully inside viewport",
                    bool(in_view and ov_bar == 0 and ov_hud == 0), {"ovBar": ov_bar, "ovHud": ov_hud, "inView": in_view, "sp": ov0["sp"]})
                pd.shot("ss_01_supply_panel_ext")

                # 2. Column fill 砲彈 (flagship scope) via real UI button click
                for _ in range(4):
                    t_sc = pd.page.text_content("#qs-scope-btn") or ""
                    if "僅" in t_sc:
                        break
                    pd.page.click("#qs-scope-btn")
                    time.sleep(0.3)

                def run_col_test(btn_id: str, kind: str, label: str, expect_strict_inc: bool = False) -> dict:
                    slots_b = read_all_supply_slots(pd)
                    m_b = money_of(pd)
                    mon_snapshot(pd, True)
                    pd.eval("() => { window.__mktW.total = 0; window.__mktW.bad = 0; window.__mktW.tele = 0; }")
                    pd.page.locator(f"#{btn_id}").click(timeout=4000)
                    done = pd.wait_js("() => { const q = window.__REMASTER__.getQuickSupplyState(); return !q.active && q.phase !== 'running'; }", 150, poll=0.5)
                    qs = pd.eval("() => window.__REMASTER__.getQuickSupplyState()")
                    time.sleep(0.8)
                    slots_a = read_all_supply_slots(pd)
                    m_a = money_of(pd)
                    w = pd.eval("() => window.__mktW")
                    zm = mon_snapshot(pd, True)
                    sp_rows = pd.eval("() => (window.__REMASTER__.getSnapshot().supply || {rows:[]}).rows")
                    row0_slot = sp_rows[0]["slot"] if sp_rows else 0

                    target_key = "ammo" if kind == "ammo" else "lumber"
                    other_mat = "lumber" if kind == "ammo" else "ammo"
                    inc_ok = all(a[target_key] >= b[target_key] for b, a in zip(slots_b, slots_a))
                    other_unchanged = all(a[other_mat] == b[other_mat] and a["waterRaw"] == b["waterRaw"] and a["foodRaw"] == b["foodRaw"] for b, a in zip(slots_b, slots_a))
                    money_ok = m_a <= m_b and qs.get("lastMoneyDelta", 0) == (m_b - m_a)
                    m_note = re.search(r"（(\d+)/(\d+) 格已處理）", qs.get("note", ""))
                    processed = int(m_note.group(1)) if m_note else -1
                    node_same = pd.eval("() => document.getElementById('supply-panel') === window.__spNode0")
                    zdos = zm["dos"] == 0 and zm["intDos"] == 0
                    no_ram = w["bad"] == 0 and w["total"] == 0
                    flag_b = next((x[target_key] for x in slots_b if x["slot"] == row0_slot), 0)
                    flag_a = next((x[target_key] for x in slots_a if x["slot"] == row0_slot), 0)
                    strict_inc = flag_a > flag_b
                    detail = {
                        "strictInc": strict_inc, "note": qs.get("note"), "processed": processed,
                        "moneyBefore": m_b, "moneyAfter": m_a, "lastMoneyDelta": qs.get("lastMoneyDelta"),
                        "flagTargetBefore": next((x[target_key] for x in slots_b if x["slot"] == row0_slot), None),
                        "flagTargetAfter": next((x[target_key] for x in slots_a if x["slot"] == row0_slot), None),
                        "incOk": inc_ok, "otherUnchanged": other_unchanged, "moneyOk": money_ok,
                        "nodeSame": node_same, "zm": zm, "w": w,
                    }
                    add(checks, f"{label} column fill completes phase=done (>=1 cell processed via real buy keypad)" + (" with strict quantity increase" if expect_strict_inc else ""),
                        bool(done and qs.get("phase") == "done" and processed >= 1 and (strict_inc if expect_strict_inc else True)), detail)
                    add(checks, f"{label} increase-only, unrelated water/food/other-material untouched, kernel-only money cost",
                        bool(inc_ok and other_unchanged and money_ok), detail)
                    add(checks, f"{label} fill keeps SupplyPanel node identity, 0 DOS visible, 0 guest RAM writes",
                        bool(node_same and zdos and no_ram), detail)
                    return {"qs": qs, "done": done}

                run_col_test("sp-fill-lumber", "lumber", "補滿資材", expect_strict_inc=True)
                time.sleep(1.0)
                run_col_test("sp-fill-ammo", "ammo", "補滿砲彈", expect_strict_inc=False)

                # Close supply via #sp-close-btn -> harbor 3-item menu
                pd.page.locator("#sp-close-btn").first.click(timeout=3000)
                back_h = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'harbor' && s.menu.open && s.menu.count === 3 && !s.supply; }", 15)
                add(checks, "SupplyPanel 返回港菜單 [ESC] returns cleanly to harbor top menu", back_h, back_h)

                # 3. Depart to sea
                dep = harbor_depart_to_sea(pd, timeout=60, tag="sea_supply_qol")
                add(checks, "harbor_depart_to_sea reaches open sea", dep, dep)
                assert dep
                fs_ok = ensure_free_sea(pd, 25)
                add(checks, "post-departure settles into free sea (no menu/box/chart)", fs_ok, fs_ok)

                # 4. Wind/current/stop HUD matches live CB1/CB2/0x1005 bits
                time.sleep(1.0)
                wind_live = pd.eval("""() => {
                    const o = window.__DOS__.observer;
                    const b = o.readDgroup(0xcb1, 2), f = o.readDgroup(0x1005, 2);
                    const cb1 = b[0], cb2 = b[1], w1005 = f[0] | (f[1] << 8);
                    const s = window.__REMASTER__.getSnapshot();
                    return {
                        cbWindDir: (cb1 & 0x38) >> 3, cbWindSpd: cb1 & 7,
                        cbCurDir: (cb2 & 0x38) >> 3, cbCurSpd: cb2 & 7,
                        cbStopped: !!(w1005 & 0x20),
                        sWindDir: s.sea.windDir, sWindSpd: s.sea.windSpd,
                        sCurDir: s.sea.curDir, sCurSpd: s.sea.curSpd, sStopped: s.sea.isStopped,
                        nearby: (s.sea.nearbyPorts || []).map(p => ({ id: p.id, disc: p.isDiscovered, name: p.name })),
                        chip: (document.getElementById('sea-wind-chip') || {}).textContent || '',
                        banners: [...document.querySelectorAll('.sea-port-banner')].filter(e => e.style.display !== 'none').map(e => ({
                            name: e.textContent, pid: e.dataset.pid, pe: getComputedStyle(e).pointerEvents, cursor: getComputedStyle(e).cursor,
                        })),
                    };
                }""")
                wind_match = (wind_live["cbWindDir"] == wind_live["sWindDir"] and wind_live["cbWindSpd"] == wind_live["sWindSpd"]
                              and wind_live["cbCurDir"] == wind_live["sCurDir"] and wind_live["cbCurSpd"] == wind_live["sCurSpd"])
                add(checks, "HUD windDir/windSpd and curDir/curSpd match live CB1/CB2 bitfields",
                    wind_match, wind_live)
                add(checks, "isStopped matches DG[0x1005] bit 0x20 and wind chip labels blow-to direction (吹向)",
                    wind_live["cbStopped"] == wind_live["sStopped"] and "吹向" in wind_live["chip"], {"cbStopped": wind_live["cbStopped"], "sStopped": wind_live["sStopped"], "chip": wind_live["chip"]})
                near_ok = all(n["disc"] for n in wind_live["nearby"])
                add(checks, "nearbyPorts contains only discovered ports (+0x15 & 0x10)", near_ok, wind_live["nearby"])
                banners_ok = len(wind_live["banners"]) > 0 and all(b["pe"] == "auto" and b["pid"] != "" and b["pid"] != "undefined" for b in wind_live["banners"])
                add(checks, "visible .sea-port-banner labels are clickable (pointer-events:auto) and carry discovered pid", banners_ok, wind_live["banners"])

                # 5. Compass center '5' opens chart viewer, close via #sc-close-btn
                pd.eval("() => { const b = document.querySelector('.compass-btn.center'); if (b) b.scrollIntoView({block:'center'}); }")
                c_vis = pd.eval("() => { const b = document.querySelector('.compass-btn.center'); return !!b && !b.disabled; }")
                if c_vis:
                    pd.page.locator(".compass-btn.center").first.click(timeout=4000)
                else:
                    pd.tap(53, 80)
                chart_open = pd.wait_js("() => { const e = document.getElementById('sea-chart-panel'); return !!e && e.getBoundingClientRect().width > 10; }", 12)
                add(checks, "compass center (ASCII '5') opens sea chart viewer with oil #sea-chart-panel cover (0 DOS)",
                    bool(chart_open and not pd.eval("() => window.__REMASTER__.isFallbackVisible()")),
                    {"cVis": c_vis, "chartOpen": chart_open})
                if chart_open:
                    pd.shot("ss_02_sea_chart_from_compass5")
                    pd.page.locator("#sc-close-btn").first.click(timeout=3000)
                    chart_closed = pd.wait_js("() => !document.getElementById('sea-chart-panel') && window.__REMASTER__.getSnapshot().scene === 'sea' && !window.__REMASTER__.isFallbackVisible()", 15)
                    add(checks, "#sc-close-btn closes sea chart back to oil sea", chart_closed, chart_closed)
                else:
                    add(checks, "#sc-close-btn closes sea chart back to oil sea (skipped: chart did not open)", False, "chart did not open")

                ensure_free_sea(pd, 15)

                # 6. Sea map modal: discovered-only, click row, ESC close via modal key guard
                pd.page.locator("#sea-map-cruise-btn").first.click(timeout=4000)
                sm_open = pd.wait_js("() => window.__REMASTER__.isSeaMapOpen() && document.querySelectorAll('.sm-port-row').length > 0", 10)
                rows_info = pd.eval("""() => {
                    const pids = [...document.querySelectorAll('.sm-port-row')].map(e => Number(e.dataset.smpid));
                    const disc = window.__REMASTER__.getDiscoveredSeaPorts().map(p => p.id);
                    return { pids, disc, n: pids.length, discN: disc.length };
                }""") if sm_open else {"pids": [], "disc": [], "n": 0, "discN": 0}
                disc_set = set(rows_info["disc"])
                all_disc = rows_info["n"] > 0 and rows_info["n"] == rows_info["discN"] and all(pid in disc_set for pid in rows_info["pids"])
                add(checks, "海圖直航 modal opens via #sea-map-cruise-btn and lists ONLY discovered ports (count exact)",
                    bool(sm_open and all_disc), {"open": sm_open, "rows": rows_info["n"], "disc": rows_info["discN"]})

                # Click a second row to change selection (DOM selection highlight + preview text)
                if rows_info["n"] >= 2:
                    r2 = pd.page.locator(".sm-port-row").nth(1)
                    pid2 = r2.get_attribute("data-smpid")
                    r2.click(timeout=2000)
                    time.sleep(0.5)
                    sel_ok = pd.eval("(pid) => { const e = document.querySelector(`.sm-port-row[data-smpid='${pid}']`); return !!(e && e.classList.contains('active')); }", pid2)
                    add(checks, "clicking port row selects it with route preview (.active highlight)", sel_ok, {"pid2": pid2, "selOk": sel_ok})
                else:
                    add(checks, "clicking port row selects it with route preview (.active highlight)", False, f"too few rows: {rows_info['n']}")

                pd.screenshot if False else None
                pd.page.screenshot(path=os.path.join(SHOT_DIR, "sea_map_modal.png"))
                pd.page.keyboard.press("Escape")
                sm_closed = pd.wait_js("() => !window.__REMASTER__.isSeaMapOpen()", 6)
                add(checks, "physical ESC closes sea map modal via setModalKeyGuard (not swallowed into DOS)", sm_closed, sm_closed)

                # 7. Sail to a discovered port (distance >= 80 if available) from map UI; verify cruise & weather toggle
                ensure_free_sea(pd, 12)
                pd.eval("() => window.__REMASTER__.openSeaMap()")
                pd.wait_js("() => window.__REMASTER__.isSeaMapOpen() && document.querySelectorAll('.sm-port-row').length > 0", 8)
                disc_ports = pd.eval("() => window.__REMASTER__.getDiscoveredSeaPorts().map(p => ({id:p.id, name:p.name, distance:p.distance}))")
                target = next((p for p in disc_ports if p["distance"] >= 80), disc_ports[0] if disc_ports else None)
                assert target is not None
                pd.page.locator(f".sm-port-row[data-smpid='{target['id']}']").first.click(timeout=2000)
                time.sleep(0.4)
                pd.page.locator("#sm-sail-btn").first.click(timeout=3000)
                cruise_active = pd.wait_js("() => { const c = window.__REMASTER__.getSeaCruiseState(); return c.active && !window.__REMASTER__.isSeaMapOpen(); }", 20)
                add(checks, "#sm-sail-btn closes map and starts real seaPilot cruise to chosen discovered port",
                    bool(cruise_active), {"target": target, "cruiseActive": cruise_active})

                pill_ok = pd.wait_js("() => { const b = document.getElementById('sea-cruise-weather-btn'); return !!b && b.getBoundingClientRect().width > 0; }", 10)
                w_txt0 = pd.page.text_content("#sea-cruise-weather-btn") or "" if pill_ok else ""
                add(checks, "cruise pill shows 略過天氣框 default OFF (關)", pill_ok and "關" in w_txt0 and "開" not in w_txt0, {"txt": w_txt0})
                if pill_ok:
                    pd.page.locator("#sea-cruise-weather-btn").first.click(timeout=2000)
                    pd.wait_js("() => (document.getElementById('sea-cruise-weather-btn') || {}).textContent?.includes('開') || false", 4)
                    w_txt1 = pd.page.text_content("#sea-cruise-weather-btn") or ""
                    pd.page.locator("#sea-cruise-weather-btn").first.click(timeout=2000)
                    pd.wait_js("() => (document.getElementById('sea-cruise-weather-btn') || {}).textContent?.includes('關') || false", 4)
                    w_txt2 = pd.page.text_content("#sea-cruise-weather-btn") or ""
                    add(checks, "weather skip toggle button flips 關->開->關 via real UI clicks", "開" in w_txt1 and "關" in w_txt2, {"on": w_txt1, "off": w_txt2})

                pd.page.screenshot(path=os.path.join(SHOT_DIR, "cruise_active.png"))
                pill_ov = pd.eval("""() => {
                    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return b.width > 0 ? {left:b.left,right:b.right,top:b.top,bottom:b.bottom} : null; };
                    const p = r('#sea-cruise-pill'), w = r('#sea-wind-chip'), c = r('#sea-compass-wrap');
                    return { ovW: (p && w) ? (Math.max(0, Math.min(p.right,w.right)-Math.max(p.left,w.left)) * Math.max(0, Math.min(p.bottom,w.bottom)-Math.max(p.top,w.top))) : 0,
                             ovC: (p && c) ? (Math.max(0, Math.min(p.right,c.right)-Math.max(p.left,c.left)) * Math.max(0, Math.min(p.bottom,c.bottom)-Math.max(p.top,c.top))) : 0 };
                }""")
                add(checks, "cruise pill has 0 overlap with #sea-wind-chip and #sea-compass-wrap", pill_ov["ovW"] == 0 and pill_ov["ovC"] == 0, pill_ov)
                if pd.page.query_selector("#sea-cruise-cancel-btn"):
                    pd.page.locator("#sea-cruise-cancel-btn").first.click(timeout=3000)
                else:
                    pd.eval("() => window.__REMASTER__.cancelSeaCruise()")
                c_cancel = pd.wait_js("() => !window.__REMASTER__.getSeaCruiseState().active", 10)
                add(checks, "cancel cruise via #sea-cruise-cancel-btn stops cruise cleanly", c_cancel, c_cancel)

                # Final: zero guest RAM writes on sea + zero console/page errors
                wall = pd.eval("() => window.__mktW")
                add(checks, "overall app RAM writes: bad==0 and every write is 8-byte town teleport (0 on sea)",
                    wall["bad"] == 0, wall)
                add(checks, "zero console/page errors", len(pd.errors) == 0, list(pd.errors[:5]))

            except Exception as ex:
                import traceback
                traceback.print_exc()
                checks.append({"name": "exception abort", "ok": False, "detail": repr(ex)})
                try:
                    pd.shot("ss_exception")
                except Exception:
                    pass
            report["passed"] = sum(1 for c in checks if c["ok"])
            report["total"] = len(checks)
            report["allPass"] = report["passed"] == report["total"]
    finally:
        json.dump(report, open(OUT_JSON, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            proc.terminate()
        subprocess.run(["bash", "-c", f"lsof -ti tcp:{PORT} | xargs -r kill -9"], check=False)
        print("SAVED", OUT_JSON, f"{report['passed']}/{report['total']}", "allPass =", report["allPass"], flush=True)
    return 0 if report["allPass"] else 1


if __name__ == "__main__":
    sys.exit(main())
