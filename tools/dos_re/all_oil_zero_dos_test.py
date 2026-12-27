#!/usr/bin/env python3
"""Zero-DOS oil coverage verification for screens user asked to hide (2026-12-26):
  1. First city entry right after new game (Caterina Seville & Otto London — non-preloaded city POM bundles):
     zero DOS visible frames / CSS opacity frames / interactive_dos frames from hero click through townFree + 5s.
  2. Harbor 補給 full oil SupplyPanel: row/cell values match live fleet_record RAM; manual load water +3 via oil cell ->
     oil NumberPadDialog -> kernel stock update (water free, money unchanged); 卸下 mode toggle in oil; 卸下 cancel
     changes nothing; 卸下 execute 1 removes exactly 1 barrel; mode switch back 裝上; 裝上 food +1 costs gold;
     3-viewport 0 overlap (TopHUD / quick-supply bar / SupplyPanel) & fixed outer DOM identity; quickSupply 100% runs
     with 0 DOS on oil SupplyPanel and exits to harbor 3-item top menu. Whole sequence 0 DOS & 0 interactive_dos ticks.
  3. Harbor 出航 -> choose 否 -> back to harbor 3-item menu with 0 DOS visible.
  4. Fleet L1 ship selectors 水手編組 (0xF0D2) & 積載分配 (0xFE1D) oil GridPicker -> ESC summary -> townFree with 0 DOS.
  5. 隨身物 (info_screens) and 酒馆 賭博 (hall ['二十一點','骰子'] + both games) explored through oil widgets -> 0 DOS.

Dedicated preview port 4212 (strictPort, own process group, lsof cleanup on 4212 only).
Zero guest RAM injections and zero model.ingest injections (injected: [], testEventBusInjections: []).
Passive obs.mem.write wrapper verifies non-teleport writes == 0.
Report: out/dos_ref/traces/all_oil_zero_dos_test.json
"""
from __future__ import annotations

import ast  # noqa: F401
import glob
import hashlib
import json
import os
import signal
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from remaster_e2e_test import Env, PD, harbor_depart_to_sea  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

PORT = 4212
ORIGIN = f"http://127.0.0.1:{PORT}"
SHOT_DIR = os.path.join(ROOT, "out", "dos_ref", "all_oil_zero_dos")
OUT_JSON = os.path.join(ROOT, "out", "dos_ref", "traces", "all_oil_zero_dos_test.json")

ESC, ENTER, UP, DOWN, LEFT, RIGHT = 256, 257, 265, 264, 263, 262
F2, F4 = 291, 293


def bundle_sha() -> str:
    files = glob.glob(os.path.join(ROOT, "game", "dist", "assets", "main-*.js"))
    assert files, "dist main bundle missing"
    return hashlib.sha256(open(files[0], "rb").read()).hexdigest()


def start_own_preview() -> subprocess.Popen:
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
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except Exception:
        pass
    raise SystemExit("preview did not come up")


MON_START_JS = r"""() => {
    if (window.__zm && window.__zm.timer) clearInterval(window.__zm.timer);
    const z = { timer: null, dosTicks: 0, cssTicks: 0, intDosTicks: 0, totalTicks: 0, maxRunMs: 0, runSince: 0,
                reasons: {}, intReasons: {}, startAt: Math.round(performance.now()), running: true };
    window.__zm = z;
    z.timer = setInterval(() => {
        if (!z.running) return;
        try {
            const R = window.__REMASTER__;
            const s = R.getSnapshot();
            const stg = document.getElementById('stage');
            const fvis = !!(R.isFallbackVisible() || (stg && stg.classList.contains('show-fallback')));
            const cv = document.getElementById('dos-fallback');
            const wrap = document.getElementById("dos-frame-wrap");
            let opMax = 0, dimsOk = false;
            if (cv && wrap) {
                const cw = getComputedStyle(cv), ww = getComputedStyle(wrap);
                opMax = parseFloat(ww.opacity || '0') || 0;
                const r = wrap.getBoundingClientRect();
                dimsOk = r.width > 10 && r.height > 10 && ww.display !== 'none' && ww.visibility !== 'hidden'
                         && cw.display !== 'none' && cw.visibility !== 'hidden';
            }
            const cssVis = dimsOk && opMax > 0.05;
            z.totalTicks++;
            if (fvis || cssVis) {
                z.dosTicks++;
                if (cssVis) z.cssTicks++;
                if (!z.runSince) z.runSince = performance.now();
                z.maxRunMs = Math.max(z.maxRunMs, performance.now() - z.runSince);
                const k = (s.scene || '?') + '|' + (s.fallbackReason || 'noReason');
                z.reasons[k] = (z.reasons[k] || 0) + 1;
            } else {
                z.runSince = 0;
            }
            if (!s.covered && s.fallbackKind === 'interactive_dos') {
                z.intDosTicks++;
                const ik = (s.scene || '?') + '|' + (s.fallbackReason || 'noReason');
                z.intReasons[ik] = (z.intReasons[ik] || 0) + 1;
            }
        } catch (e) {}
    }, 16);
}"""


def mon_start(pd: PD) -> None:
    pd.eval(MON_START_JS)


def mon_stop(pd: PD) -> dict:
    return pd.eval("() => { const z = window.__zm; if (z) z.running = false; if (z && z.timer) clearInterval(z.timer); const o = {}; if (z) for (const k of ['dosTicks','cssTicks','intDosTicks','totalTicks','maxRunMs','startAt']) o[k] = Math.round(z[k] * 100) / 100; o.reasons = z ? z.reasons : {}; o.intReasons = z ? z.intReasons : {}; return o; }")


def read_water_food_row0(pd: PD) -> dict:
    return pd.eval("""() => {
        const o = window.__DOS__.observer;
        const s = window.__REMASTER__.getSnapshot();
        const b = o.readDgroup(0x52D4, 30);
        const sp = s.supply;
        return {
            waterRaw: b[0] | (b[1] << 8), foodRaw: b[2] | (b[3] << 8), money: o.readDgroup(0x12ae, 4).reduce((a, v, i) => a + v * Math.pow(256, i), 0),
            spRow0: sp && sp.rows && sp.rows[0] ? { w: sp.rows[0].water, f: sp.rows[0].food, l: sp.rows[0].lumber, a: sp.rows[0].ammo } : null,
            mode: sp ? sp.mode : null
        };
    }""")


def add(checks: list, name: str, ok: bool, detail) -> None:
    checks.append({"name": name, "ok": bool(ok), "detail": detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False)[:4000]})
    print(("[PASS] " if ok else "[FAIL] ") + name + (" — " + (detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False))[:300]), flush=True)


def cond_townfree_js() -> str:
    return "() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.hud.portIndex < 130 && s.waitState.townFree && !s.newGame && !s.saveLoad; }"


def escape_to_town(pd: PD, timeout: float = 30.0) -> bool:
    t0 = time.time()
    last_esc = 0.0
    while time.time() - t0 < timeout:
        st = pd.eval("""() => {
            const s = window.__REMASTER__.getSnapshot();
            const vis = (el) => !!(el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
            const yb = document.getElementById('yesno-bar');
            return { tf: s.scene === 'port' && s.hud.portIndex < 130 && s.waitState.townFree && !s.menu.open && !s.newGame,
                     yno: s.yesNoPrompt || vis(document.getElementById('yesno-bar')),
                     yTxt: yb ? yb.textContent : '', yesV: vis(document.getElementById('btn-yesno-yes')), noV: vis(document.getElementById('btn-yesno-no')),
                     bw: s.waitState.boxWaiting, dlgV: vis(document.getElementById('dialogue-box')),
                     npV: vis(document.getElementById('np-cancel-btn')), lpV: !!s.listPicker, ngV: !!s.nameGrid, ngC: !!document.querySelector('.ng-cancel-btn'),
                     mo: s.menu.open, mh: s.menuHandlerOnStack };
        }""")
        if st["tf"]:
            return True
        if st["yno"]:
            if any(w in st["yTxt"] for w in ("結束遊戲", "可以結束嗎", "保存", "儲存", "載入")) and st["noV"]:
                pd.page.click("#btn-yesno-no", timeout=800)
            elif any(w in st["yTxt"] for w in ("可以嗎", "就這樣", "還剩")) and st["yesV"]:
                pd.page.click("#btn-yesno-yes", timeout=800)
            elif st["noV"]:
                pd.page.click("#btn-yesno-no", timeout=800)
            else:
                pd.press_confirmed(LEFT, 0.2); pd.press_confirmed(ENTER, 0.3)
            time.sleep(0.6); continue
        if st["npV"]:
            try: pd.page.click("#np-cancel-btn", timeout=600)
            except Exception: pass
            time.sleep(0.6); continue
        if st["ngV"] and st["ngC"]:
            try: pd.page.click(".ng-cancel-btn", timeout=600)
            except Exception: pass
            time.sleep(0.8); continue
        if st["bw"] and st["dlgV"]:
            try: pd.page.click("#dialogue-box", timeout=600)
            except Exception: pass
            time.sleep(0.8); continue
        if time.time() - last_esc > 1.15 and (st["mo"] or st["mh"] or st["lpV"] or time.time() - t0 > 3.0):
            pd.press_confirmed(ESC, 0.5)
            last_esc = time.time()
        time.sleep(0.25)
    return False


def load_slot7(pd: PD) -> bool:
    pd.click_menu_label("繼", "#title-menu-box")
    pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
    pd.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
    pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
    pd.page.click("#saveload-confirm-yes", timeout=8000)
    ok = pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
    time.sleep(1.0)
    return bool(ok)


def open_menu_key(pd: PD, fkey: int, expect_count: int | None = None) -> bool:
    for _ in range(3):
        pd.eval(f"() => window.__REMASTER__.tapKey({fkey}, 85)")
        if pd.wait_js(f"() => {{ const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count >= 1 && ({expect_count} === null || s.menu.count === {expect_count}); }}", 10, poll=0.2):
            time.sleep(0.4)
            return True
        time.sleep(1.0)
    return False


def install_mem_write_audit(pd: PD) -> None:
    pd.eval("""() => {
        const o = window.__DOS__.observer;
        if (o.__spWAudit) return;
        const dsBase = (o.exeBase + 0x3815) << 4;
        const orig = o.mem.write.bind(o.mem);
        window.__spWStats = { total: 0, tele: 0, bad: 0 };
        o.mem.write = function(addr, bytes) {
            window.__spWStats.total++;
            if (addr === dsBase + 0xcb4 && bytes && bytes.length === 8) window.__spWStats.tele++;
            else window.__spWStats.bad++;
            return orig(addr, bytes);
        };
        o.__spWAudit = true;
    }""")


def main() -> int:
    os.makedirs(SHOT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    sha = bundle_sha()
    report = {"bundleSha256": sha, "injected": [], "testEventBusInjections": [], "checks": [], "allPass": False, "passed": 0, "total": 0, "scenarios": {}}
    checks = report["checks"]
    proc = start_own_preview()
    try:
        with sync_playwright() as pw:
            # ---------- A. First city after new game (Caterina idx 1, Otto idx 2) ----------
            for hero_idx, tag, city_key in [(1, "caterina", "city_seville"), (2, "otto", "city_london")]:
                env = Env(pw, ORIGIN)
                pd = PD(env, query="nosave=1")
                pd.group = f"all_oil_ng_{tag}"
                try:
                    assert pd.boot_title(95), f"{tag} title boot failed"
                    install_mem_write_audit(pd)
                    mon_start(pd)
                    pd.eval("() => { const b = document.querySelector('#title-menu-box .menu-item[data-menu-index=\"1\"]'); if (b) b.click(); }")
                    pd.wait_js(f"() => {{ const cs = document.querySelectorAll('.hero-card'); return cs.length === 6 && !cs[{hero_idx}].disabled; }}", 25, poll=0.15)
                    time.sleep(0.3)
                    pd.page.locator(".hero-card").nth(hero_idx).click(timeout=6000)
                    reached = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.newGame && s.hud.portIndex !== 255 && s.hud.portIndex < 130 && s.scene === 'port' && s.waitState.townFree; }", 75, poll=0.2)
                    time.sleep(5.0)
                    zm = mon_stop(pd)
                    sp = pd.snap()
                    shot_p = os.path.join(SHOT_DIR, f"first_city_{tag}.png")
                    pd.page.screenshot(path=shot_p)
                    report["scenarios"][f"first_city_{tag}"] = {"zm": zm, "backdropKey": sp.get("backdropKey"), "townBackdropKey": sp.get("townBackdropKey"), "portIndex": sp["hud"]["portIndex"], "shot": shot_p}
                    add(checks, f"first city ({tag}) reaches townFree oil", bool(reached and sp["covered"] and not pd.eval("() => window.__REMASTER__.isFallbackVisible()")), {"reached": bool(reached), "scene": sp["scene"], "tbk": sp.get("townBackdropKey"), "zm": zm})
                    add(checks, f"first city ({tag}) zero DOS visible / CSS opacity frames from hero click through +5s townFree", zm["dosTicks"] == 0 and zm["cssTicks"] == 0, zm)
                    add(checks, f"first city ({tag}) zero interactive_dos frames & city oil backdrop", zm["intDosTicks"] == 0 and sp.get("townBackdropKey") == city_key, {"zm": zm, "tbk": sp.get("townBackdropKey")})
                except Exception as ex:
                    import traceback
                    add(checks, f"first city ({tag}) scenario exception", False, traceback.format_exc()[:600])
                finally:
                    pd.close()
                    env.close()

            # ---------- B/C/D on slot #7 ----------
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            pd.group = "all_oil_town"
            try:
                assert pd.boot_title(95)
                assert load_slot7(pd), "load slot7 failed"
                install_mem_write_audit(pd)

                # --- Harbor 補給 & 出航 ---
                sc_h = pd.walk_to_door_via_ui(3, ("harbor",), timeout=60)
                assert sc_h == "harbor" and pd.wait_facility_menu("harbor", 3, timeout=20), f"harbor top menu missing: {sc_h}"
                time.sleep(1.0)
                mon_start(pd)
                pd.page.locator('#facility-menu .menu-item[data-menu-index="1"]').click(timeout=8000)
                sp_ready = pd.wait_js("() => !!document.getElementById('supply-panel') && !!(window.__REMASTER__.getSnapshot().supply)", 15, poll=0.2)
                time.sleep(1.0)
                wf0 = read_water_food_row0(pd)
                add(checks, "supply grid opens full oil SupplyPanel (no DOS)", bool(sp_ready and wf0["spRow0"] and not pd.eval("() => window.__REMASTER__.isFallbackVisible()")), wf0)

                ram_eq = pd.eval("""() => {
                    const o = window.__DOS__.observer;
                    const sp = window.__REMASTER__.getSnapshot().supply;
                    if (!sp || !sp.rows.length) return false;
                    for (const r of sp.rows) {
                        const fr = o.readDgroup(0x52D4 + r.slot * 30, 8);
                        const w = (fr[0] | (fr[1] << 8)) / 10 | 0;
                        const f = (fr[2] | (fr[3] << 8)) / 10 | 0;
                        const l = fr[4] | (fr[5] << 8), a = fr[6] | (fr[7] << 8);
                        if (r.water !== w || r.food !== f || r.lumber !== l || r.ammo !== a) return false;
                    }
                    return true;
                }""")
                add(checks, "SupplyPanel rows match live fleet_record RAM (water/food/lumber/ammo)", bool(ram_eq), {"ramEq": ram_eq, "rowCount": pd.eval("() => window.__REMASTER__.getSnapshot().supply?.rows.length")})

                # Save outer node ref & run 3 viewports overlap checks
                pd.eval("() => { window.__spNodeRef = document.getElementById('supply-panel'); }")
                vp_res = {}
                vp_ok = True
                for label, w, h in [("desktop", 1280, 720), ("mobile-landscape", 844, 390), ("mobile-portrait", 390, 844)]:
                    pd.page.set_viewport_size({"width": w, "height": h})
                    time.sleep(0.9)
                    r = pd.eval("""() => {
                        const ids = ['#top-hud', '#quick-supply-bar', '#supply-panel'];
                        const rs = {};
                        for (const id of ids) {
                            const el = document.querySelector(id);
                            if (!el || getComputedStyle(el).display === 'none') { rs[id] = null; continue; }
                            const b = el.getBoundingClientRect();
                            rs[id] = { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom };
                        }
                        const ov = (a, b) => (!a || !b) ? 0 : Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));
                        const overlaps = ov(rs['#supply-panel'], rs['#quick-supply-bar']) + ov(rs['#supply-panel'], rs['#top-hud']) + ov(rs['#quick-supply-bar'], rs['#top-hud']);
                        const p = rs['#supply-panel'];
                        const inBounds = !!p && p.x >= -1 && p.y >= -1 && p.right <= innerWidth + 2 && p.bottom <= innerHeight + 2;
                        return { rs, overlaps, inBounds, layout: document.documentElement.dataset.layout, iw: innerWidth, ih: innerHeight };
                    }""")
                    vp_res[label] = r
                    if not (r["inBounds"] and r["overlaps"] == 0 and r["rs"]["#supply-panel"]):
                        vp_ok = False
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, f"supply_{label}.png"))
                pd.page.set_viewport_size({"width": 1280, "height": 720})
                time.sleep(0.8)
                same_node = pd.eval("() => window.__spNodeRef === document.getElementById('supply-panel')")
                report["scenarios"]["supplyViewports"] = vp_res
                add(checks, "SupplyPanel 3 viewports (desktop/mobile landscape/mobile portrait) in-bounds & 0 HUD/bar overlaps", vp_ok, vp_res)
                add(checks, "SupplyPanel outer DOM node identity preserved across viewport changes & live updates", same_node, {"sameNode": same_node})

                # Manual load water +3 via oil cell -> oil numpad -> kernel stock change
                pd.page.set_viewport_size({"width": 1280, "height": 720})
                time.sleep(0.5)
                before_w = read_water_food_row0(pd)
                pd.page.click('#supply-panel .sp-cell[data-cell-idx="0"]', timeout=5000)
                np_open1 = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.numPad && document.getElementById('numpad-dialog')); }", 10, poll=0.15)
                add(checks, "clicking oil supply 水 cell opens oil NumberPadDialog (0 DOS so far)", bool(np_open1 and not pd.eval("() => window.__REMASTER__.isFallbackVisible()")), {"npOpen": bool(np_open1)})
                pd.page.click('.np-digit[data-digit="3"]', timeout=4000)
                time.sleep(0.25)
                pd.page.click("#np-confirm-btn", timeout=4000)
                w_ok = pd.wait_js(f"() => {{ const o = window.__DOS__.observer; const b = o.readDgroup(0x52D4, 4); const w = b[0] | (b[1] << 8); const s = window.__REMASTER__.getSnapshot(); return !s.numPad && w === {before_w['waterRaw'] + 30}; }}", 10, poll=0.2)
                after_w = read_water_food_row0(pd)
                same_node2 = pd.eval("() => window.__spNodeRef === document.getElementById('supply-panel')")
                add(checks, "manual oil load 3 barrels water updates kernel +30 raw (free water, money unchanged) & returns to SupplyPanel", bool(w_ok and after_w["money"] == before_w["money"] and after_w["spRow0"]["w"] == (before_w["waterRaw"] // 10 + 3) and same_node2), {"before": before_w, "after": after_w})

                # Toggle 卸下 mode via #sp-mode-unload
                pd.page.click("#sp-mode-unload", timeout=4000)
                m_un = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.supply && s.supply.mode === 1 && document.querySelector('#sp-mode-unload.active')); }", 10, poll=0.2)
                add(checks, "oil 卸下 mode button switches kernel mode (SupplyPanel.mode=1, 0 DOS)", bool(m_un and not pd.eval("() => window.__REMASTER__.isFallbackVisible()")), {"mUn": bool(m_un)})

                # 卸下 cancel via #np-cancel-btn changes nothing
                wb_cancel = read_water_food_row0(pd)
                pd.page.click('#supply-panel .sp-cell[data-cell-idx="0"]', timeout=5000)
                pd.wait_js("() => !!(window.__REMASTER__.getSnapshot().numPad && document.getElementById('numpad-dialog'))", 10)
                pd.page.click("#np-cancel-btn", timeout=4000)
                canc_ok = pd.wait_js(f"() => {{ const o = window.__DOS__.observer; const b = o.readDgroup(0x52D4, 2); const w = b[0] | (b[1] << 8); const s = window.__REMASTER__.getSnapshot(); return !s.numPad && w === {wb_cancel['waterRaw']}; }}", 10, poll=0.2)
                add(checks, "oil 卸下 numpad cancel leaves water stock unchanged & returns to SupplyPanel", bool(canc_ok), {"beforeW": wb_cancel["waterRaw"], "afterW": read_water_food_row0(pd)["waterRaw"]})

                # 卸下 execute 1 -> waterRaw -10
                wb_exec = read_water_food_row0(pd)
                pd.page.click('#supply-panel .sp-cell[data-cell-idx="0"]', timeout=5000)
                pd.wait_js("() => !!(window.__REMASTER__.getSnapshot().numPad && document.getElementById('numpad-dialog'))", 10)
                pd.page.click('.np-digit[data-digit="1"]', timeout=4000)
                time.sleep(0.25)
                pd.page.click("#np-confirm-btn", timeout=4000)
                exec_ok = pd.wait_js(f"() => {{ const o = window.__DOS__.observer; const b = o.readDgroup(0x52D4, 2); const w = b[0] | (b[1] << 8); const s = window.__REMASTER__.getSnapshot(); return !s.numPad && w === {wb_exec['waterRaw'] - 10}; }}", 10, poll=0.2)
                add(checks, "oil 卸下 1 barrel reduces kernel water stock by exactly 10 raw (1 barrel)", bool(exec_ok), {"beforeW": wb_exec["waterRaw"], "afterW": read_water_food_row0(pd)["waterRaw"]})

                # Back to 裝上 mode & load food +1 costs gold
                pd.page.click("#sp-mode-load", timeout=4000)
                m_ld = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.supply && s.supply.mode === 0); }", 10, poll=0.2)
                fb_f = read_water_food_row0(pd)
                pd.page.click('#supply-panel .sp-cell[data-cell-idx="1"]', timeout=5000)
                pd.wait_js("() => !!(window.__REMASTER__.getSnapshot().numPad && document.getElementById('numpad-dialog'))", 10)
                pd.page.click('.np-digit[data-digit="1"]', timeout=4000)
                time.sleep(0.25)
                pd.page.click("#np-confirm-btn", timeout=4000)
                f_ok = pd.wait_js(f"() => {{ const o = window.__DOS__.observer; const b = o.readDgroup(0x52D4, 4); const f = b[2] | (b[3] << 8); const s = window.__REMASTER__.getSnapshot(); return !s.numPad && f === {fb_f['foodRaw'] + 10}; }}", 10, poll=0.2)
                fa_f = read_water_food_row0(pd)
                add(checks, "switch back 裝上 & load 1 barrel food: kernel food +1 barrel and kernel deducts gold (0 DOS)", bool(m_ld and f_ok and fa_f["money"] < fb_f["money"]), {"before": fb_f, "after": fa_f})

                # quickSupply 100% on oil SupplyPanel -> done -> #qs-exit-btn to harbor top menu
                pd.page.click('.qs-pct-btn[data-pct="100"]', timeout=6000)
                time.sleep(2.0)
                mid_qs = pd.eval("() => ({ panel: !!document.getElementById('supply-panel'), fvis: window.__REMASTER__.isFallbackVisible() })")
                qs_done = pd.wait_js("() => { const q = window.__REMASTER__.getQuickSupplyState(); return q && q.phase === 'done'; }", 240, poll=0.5)
                pd.page.screenshot(path=os.path.join(SHOT_DIR, "supply_after_qs100.png"))
                pd.page.click("#qs-exit-btn", timeout=8000)
                back_h3 = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'harbor' && s.menu.open && s.menu.count === 3; }", 25, poll=0.25)
                zm_sup = mon_stop(pd)
                add(checks, "quickSupply 100% completes on oil SupplyPanel (panel visible during run, 0 DOS) and #qs-exit-btn returns to harbor top menu", bool(mid_qs["panel"] and not mid_qs["fvis"] and qs_done and back_h3), {"midQs": mid_qs, "done": bool(qs_done), "backH3": bool(back_h3)})
                add(checks, "entire manual supply + mode + quickSupply sequence has 0 DOS ticks and 0 interactive_dos ticks", zm_sup["dosTicks"] == 0 and zm_sup["intDosTicks"] == 0, zm_sup)

                # Harbor 出航 -> choose 否 on real yes_no_prompt -> back to harbor 3-item top menu (0 DOS)
                mon_start(pd)
                pd.wait_facility_menu("harbor", 3, timeout=15)
                time.sleep(0.8)
                pd.page.locator('#facility-menu .menu-item[data-menu-index="0"]').click(timeout=8000)
                t_d = time.time()
                saw_depart_yno = False
                chose_dep_no = False
                back_dep = False
                while time.time() - t_d < 25:
                    st = pd.eval("""() => {
                        const s = window.__REMASTER__.getSnapshot();
                        const vis = (el) => !!(el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
                        return { h3: s.scene === 'harbor' && s.menu.open && s.menu.count === 3,
                                 mh: s.menuHandlerOnStack,
                                 yno: s.yesNoPrompt || vis(document.getElementById('yesno-bar')), noV: vis(document.getElementById('btn-yesno-no')),
                                 bw: s.waitState.boxWaiting, dlgV: vis(document.getElementById('dialogue-box')) };
                    }""")
                    if saw_depart_yno and chose_dep_no and st["h3"] and not st["yno"] and not st["bw"]:
                        back_dep = True
                        break
                    if st["yno"] and st["noV"]:
                        saw_depart_yno = True
                        if not chose_dep_no:
                            try: pd.page.click("#btn-yesno-no", timeout=1000)
                            except Exception: pass
                            chose_dep_no = True
                        time.sleep(1.0)
                    elif st["bw"] and st["dlgV"]:
                        try: pd.page.click("#dialogue-box", timeout=800)
                        except Exception: pass
                        time.sleep(0.9)
                    else:
                        time.sleep(0.3)
                time.sleep(1.0)
                zm_dep = mon_stop(pd)
                add(checks, "harbor 出航 -> real yes_no_prompt seen -> 否 -> harbor 3-item menu covered in oil with 0 DOS visible", back_dep and saw_depart_yno and zm_dep["dosTicks"] == 0, {"back": back_dep, "sawYno": saw_depart_yno, "choseNo": chose_dep_no, "zm": zm_dep})
                pd.shot("all_oil_after_depart_no")
                escape_to_town(pd, 25)

                # --- F2 水手編組 L1 & 積載分配 L1 ---
                for fidx, fname in [(2, "水手編組"), (5, "積載分配")]:
                    ok_esc0 = escape_to_town(pd, 20)
                    mon_start(pd)
                    f2ok = open_menu_key(pd, F2, 6)
                    if f2ok:
                        pd.page.locator(f'#facility-menu .menu-item[data-menu-index="{fidx}"]').click(timeout=8000)
                    gp_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.gridPicker && !!document.getElementById('grid-picker'); }", 15, poll=0.2)
                    gp_info = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { cells: s.gridPicker ? s.gridPicker.cells.map(c => c.text) : [], count: s.gridPicker ? s.gridPicker.count : 0 }; }")
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, f"fleet_l1_{fidx}.png"))
                    # Click first ship row once, then back out via ESC + summary 是
                    if gp_ok:
                        pd.page.click("#grid-picker .gp-cell:not([disabled])", timeout=5000)
                        time.sleep(2.5)
                    esc_back = escape_to_town(pd, 28)
                    zm_g = mon_stop(pd)
                    add(checks, f"F2 {fname} L1 ship selector covered by oil GridPicker (labels non-empty, 0 DOS on open)", bool(f2ok and gp_ok and gp_info["count"] >= 1 and all(t.strip() for t in gp_info["cells"])), {"gpOk": bool(gp_ok), "cells": gp_info["cells"][:3]})
                    add(checks, f"F2 {fname} full explore & return to townFree with 0 DOS visible frames", esc_back and zm_g["dosTicks"] == 0, {"escBack": esc_back, "zm": zm_g})

                # --- 隨身物 (F4 index 4) ---
                escape_to_town(pd, 20)
                mon_start(pd)
                f4ok = open_menu_key(pd, F4, 6)
                if f4ok:
                    pd.page.locator('#facility-menu .menu-item[data-menu-index="4"]').click(timeout=8000)
                # Explore 隨身物 for ~10s with safe UI interactions, then escape to townFree
                t_it = time.time()
                lp_clicked = False
                menu_esc_once = False
                while time.time() - t_it < 11:
                    st = pd.eval("""() => {
                        const s = window.__REMASTER__.getSnapshot();
                        return { tf: s.scene === 'port' && s.waitState.townFree && !s.menu.open,
                                 lp: !!s.listPicker, mo: s.menu.open, mver: s.menu.verified, yno: s.yesNoPrompt, bw: s.waitState.boxWaiting, no: !!document.getElementById('btn-yesno-no') };
                    }""")
                    if st["tf"]:
                        break
                    if st["yno"] and st["no"]:
                        pd.page.click("#btn-yesno-no", timeout=600); time.sleep(0.7); continue
                    if st["bw"]:
                        try: pd.page.click("#dialogue-box", timeout=600)
                        except Exception: pass
                        time.sleep(0.8); continue
                    if st["lp"] and not lp_clicked:
                        try: pd.page.click(".lp-row", timeout=900); lp_clicked = True; time.sleep(1.2); continue
                        except Exception: pass
                    if st["mo"] and st["mver"] and lp_clicked and not menu_esc_once:
                        pd.press_confirmed(ESC, 0.5); menu_esc_once = True; time.sleep(1.2); continue
                    time.sleep(0.4)
                esc_it = escape_to_town(pd, 25)
                zm_it = mon_stop(pd)
                add(checks, "隨身物 (info_screens) explored via oil ListPicker/verified menu and returned to townFree with 0 DOS", esc_it and zm_it["dosTicks"] == 0, {"lpClicked": lp_clicked, "esc": esc_it, "zm": zm_it})

                # --- 酒馆 賭博 (hall + both games) ---
                escape_to_town(pd, 20)
                assert pd.walk_to_door_via_ui(1, ("tavern",), timeout=60) == "tavern"
                pd.wait_facility_menu("tavern", 6, timeout=20)
                g_idx = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.items.findIndex(t => t.replace(/\\s+/g,'').includes('賭博')); }")
                mon_start(pd)
                if g_idx >= 0:
                    pd.page.locator(f'#facility-menu .menu-item[data-menu-index="{g_idx}"]').click(timeout=8000)
                hall_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.gambleOil && s.menu.open && s.menu.verified && s.menu.items.some(t => t.includes('二十一點'))); }", 15, poll=0.2)
                pd.page.screenshot(path=os.path.join(SHOT_DIR, "gamble_hall_oil.png"))
                add(checks, "賭博 hall menu ['二十一點','骰子'] is oil-verified over gamble_hall with 0 DOS", bool(hall_ok and not pd.eval("() => window.__REMASTER__.isFallbackVisible()")), {"hallOk": bool(hall_ok), "items": pd.snap()["menu"]["items"]})

                def play_game_once(game_item_idx: int, secs: float) -> dict:
                    # ensure hall menu open and click requested game item via real Playwright click (selectMenuItem)
                    try:
                        pd.page.locator(f'#facility-menu .menu-item[data-menu-index="{game_item_idx}"]').click(timeout=4000)
                    except Exception:
                        pass
                    time.sleep(1.4)
                    t_g = time.time()
                    first_yes_used = False
                    left_hall = False
                    keep_done = False
                    keep_label_before = None
                    keep_label_after = None
                    last_y = last_np = last_r = last_box = last_m = last_gs = last_gp = 0.0
                    stats = {"yes": 0, "no": 0, "np": 0, "boxes": 0, "menuClicks": 0, "gsBtns": 0, "gpCells": 0, "gpConfirms": 0}
                    tlog = []
                    while time.time() - t_g < secs:
                        now = time.time()
                        st = pd.eval("""() => {
                            const s = window.__REMASTER__.getSnapshot();
                            const vis = (el) => !!(el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0);
                            const cItems = (s.menu.items || []).map(t => t.replace(/\\s+/g, ''));
                            const hall = !!(s.gambleOil && s.menu.open && s.menu.verified && cItems.includes('二十一點') && cItems.includes('骰子'));
                            const roundMenu = !!(s.menu.open && s.menu.count === 2 && cItems.length === 2 && cItems[0] === '發牌' && cItems[1] === '停牌');
                            const gpEl = document.getElementById('grid-picker');
                            const gpV = !!(gpEl && vis(gpEl) && s.gridPicker);
                            const yPrompt = document.querySelector('#yesno-bar .yesno-prompt');
                            const stArr = window.__DOS__.observer.stack().slice(0, 16).map(x => x.toUpperCase());
                            return { hall, roundMenu, cItems, fvis: window.__REMASTER__.isFallbackVisible(), gpV,
                                     stArr,
                                     gpTitle: s.gridPicker ? s.gridPicker.title : '', gpLabels: s.gridPicker ? s.gridPicker.cells.map(c => c.text) : [],
                                     gpEscLabel: gpEl ? ((gpEl.querySelector('.menu-esc-btn') || {}).textContent || '') : '',
                                     yTxt: yPrompt ? (yPrompt.textContent || '') : '',
                                     yno: s.yesNoPrompt || vis(document.getElementById('yesno-bar')), yesV: vis(document.getElementById('btn-yesno-yes')), noV: vis(document.getElementById('btn-yesno-no')),
                                     npV: vis(document.getElementById('np-cancel-btn')), bw: s.waitState.boxWaiting, dlgV: vis(document.getElementById('dialogue-box')),
                                     mo: s.menu.open && s.menu.verified && s.menu.kind !== 'yesno', mc: s.menu.count, menuOpenAny: !!s.menu.open,
                                     gsV: vis(document.getElementById('gs-continue-btn')), sc: s.scene };
                        }""")
                        if not st["hall"]:
                            left_hall = True
                        if st["hall"] and left_hall:
                            stats["trace"] = tlog[-28:]
                            return {**stats, "backHall": True, "keepLabelBefore": keep_label_before, "keepLabelAfter": keep_label_after}
                        # 1. numeric keypad: #np-cancel-btn types exact min (10 gold min bet -> kernel-accepted valid bet)
                        if st["npV"] and now - last_np > 2.0:
                            last_np = now; stats["np"] += 1; tlog.append(f"{now-t_g:.1f} np-cancel")
                            try: pd.page.click("#np-cancel-btn", timeout=1000)
                            except Exception: pass
                            time.sleep(0.5); continue
                        # 2. yes/no prompt driven by exact kernel return addresses on stack (zero text-cache lag):
                        #    entry: 2E09:0908 (BJ 0x3D3) / 2E09:1C12 (dice 0x3E9); dealer proposal 2E09:1689 (0x3D9);
                        #    decide-round 2E09:152D ('這回定勝負嗎？'); replay 2E09:0945 (0x3D5) / 2E09:1C67 (0x3ED).
                        if st["yno"] and st["yesV"] and st["noV"] and now - last_y > 2.0:
                            last_y = now
                            sa = st["stArr"]
                            tag = "other"
                            if "2E09:0908" in sa or "2E09:1C12" in sa:
                                tag = "entry"; stats["yes"] += 1; sel = "#btn-yesno-yes"
                            elif "2E09:1689" in sa:
                                tag = "proposal"; stats["yes"] += 1; sel = "#btn-yesno-yes"
                            elif "2E09:152D" in sa:
                                if not keep_done:
                                    tag = "settle?->N(openKeep)"; stats["no"] += 1; sel = "#btn-yesno-no"
                                else:
                                    tag = "settle?->Y(decide)"; stats["yes"] += 1; sel = "#btn-yesno-yes"
                            elif "2E09:0945" in sa or "2E09:1C67" in sa:
                                tag = "replay?->N(exit)"; stats["no"] += 1; sel = "#btn-yesno-no"
                            elif not first_yes_used:
                                first_yes_used = True; tag = "other->Y"; stats["yes"] += 1; sel = "#btn-yesno-yes"
                            else:
                                tag = "other->N"; stats["no"] += 1; sel = "#btn-yesno-no"
                            first_yes_used = True
                            tlog.append(f"{now-t_g:.1f} {tag} {sel} stack0={sa[:5]}")
                            try: pd.page.click(sel, timeout=1000)
                            except Exception: pass
                            time.sleep(0.6); continue
                        # 3. Oil 5-die keep GridPicker: toggle die #2 once (verify live label flip), then press oil ESC-confirm
                        if st["gpV"] and "骰子重擲" in st["gpTitle"] and now - last_gp > 2.4:
                            last_gp = now
                            if stats["gpCells"] == 0:
                                try:
                                    b1 = pd.page.locator('#grid-picker .gp-cell[data-cell-index="1"]')
                                    keep_label_before = b1.first.inner_text(timeout=1000).replace("\n", " ")
                                    b1.first.click(timeout=1000)
                                    stats["gpCells"] += 1
                                    tlog.append(f"{now-t_g:.1f} gp-cell1 click")
                                    time.sleep(1.6)
                                    keep_label_after = pd.page.locator('#grid-picker .gp-cell[data-cell-index="1"]').first.inner_text(timeout=1000).replace("\n", " ")
                                except Exception:
                                    pass
                                time.sleep(0.3); continue
                            elif not keep_done:
                                try:
                                    pd.page.locator('#grid-picker .menu-esc-btn').first.click(timeout=1200)
                                    stats["gpConfirms"] += 1
                                    keep_done = True
                                    tlog.append(f"{now-t_g:.1f} gp-confirm ESC click")
                                except Exception:
                                    pass
                                time.sleep(0.8); continue
                        # 4. blackjack round menu ['發牌','停牌'] -> stand ('停牌', index 1) to settle promptly
                        if st["roundMenu"] and now - last_r > 1.6:
                            last_r = now; stats["menuClicks"] += 1; tlog.append(f"{now-t_g:.1f} bj-stand")
                            try:
                                b = pd.page.locator('#facility-menu .menu-item[data-menu-index="1"]')
                                if b.count() > 0: b.first.click(timeout=1000)
                            except Exception: pass
                            time.sleep(0.6); continue
                        # 5. pure text settlement boxes
                        if st["bw"] and st["dlgV"] and now - last_box > 1.1:
                            last_box = now; stats["boxes"] += 1; tlog.append(f"{now-t_g:.1f} box-click")
                            try: pd.page.click("#dialogue-box", timeout=800)
                            except Exception: pass
                            time.sleep(0.35); continue
                        # 6. other verified sub-menu
                        if st["mo"] and not st["hall"] and not st["roundMenu"] and now - last_m > 1.8:
                            last_m = now; stats["menuClicks"] += 1; tlog.append(f"{now-t_g:.1f} menu-click items={st['cItems']}")
                            pd.eval("() => { const b = document.querySelector('#facility-menu .menu-item:not([disabled])'); if (b) b.click(); }")
                            time.sleep(0.6); continue
                        # 7. clean status card fallback button (3359 any-key wait / animation phase): mouse click advances.
                        # NEVER click while any 2-item menu / yes-no buttons exist or within 1.4s of last yes/no click:
                        # otherwise this default-advance click hits '這回定勝負嗎？' default '是' and skips 5-dice keep grid.
                        if st["gsV"] and not st["menuOpenAny"] and not st["yno"] and not st["yesV"] and not st["noV"] and now - last_y > 1.4 and now - last_gs > 2.4:
                            last_gs = now; stats["gsBtns"] += 1; tlog.append(f"{now-t_g:.1f} gs-click")
                            try: pd.page.click("#gs-continue-btn", timeout=800)
                            except Exception: pass
                            time.sleep(0.6); continue
                        time.sleep(0.25)
                    # attempt safe return to hall
                    t_r = time.time()
                    while time.time() - t_r < 12:
                        st = pd.eval("""() => {
                            const s = window.__REMASTER__.getSnapshot();
                            const vis = (el) => !!(el && el.offsetParent !== null);
                            const cItems = (s.menu.items || []).map(t => t.replace(/\\s+/g, ''));
                            return { hall: !!(s.menu.open && s.menu.verified && cItems.includes('二十一點') && cItems.includes('骰子')),
                                     round: !!(s.menu.open && cItems[0] === '發牌' && cItems[1] === '停牌'),
                                     noV: vis(document.getElementById('btn-yesno-no')), yno: s.yesNoPrompt || vis(document.getElementById('yesno-bar')),
                                     npV: vis(document.getElementById('np-cancel-btn')), bw: s.waitState.boxWaiting, dlgV: vis(document.getElementById('dialogue-box')) };
                        }""")
                        if st["hall"]:
                            return {**stats, "backHall": True}
                        if st["round"]:
                            try: pd.page.locator('#facility-menu .menu-item[data-menu-index="1"]').first.click(timeout=700)
                            except Exception: pass
                            time.sleep(1.0)
                        elif st["yno"] and st["noV"]:
                            pd.page.click("#btn-yesno-no", timeout=600); time.sleep(1.2)
                        elif st["npV"]:
                            pd.page.click("#np-cancel-btn", timeout=600); time.sleep(1.5)
                        elif st["bw"] and st["dlgV"]:
                            try: pd.page.click("#dialogue-box", timeout=600)
                            except Exception: pass
                            time.sleep(0.8)
                        else:
                            time.sleep(0.5)
                    stats["trace"] = tlog[-28:]
                    return {**stats, "backHall": False}

                g0_res = play_game_once(0, 45)
                # make sure back at hall before next game
                g1_res = {"skipped": True}
                if g0_res.get("backHall"):
                    g1_res = play_game_once(1, 45)
                # Exit hall via ESC -> tavern -> townFree
                esc_g = escape_to_town(pd, 30)
                zm_gm = mon_stop(pd)
                report["scenarios"]["gamble_games"] = {"g0": g0_res, "g1": g1_res, "zm": zm_gm}
                ka = g1_res.get("keepLabelAfter") or ""
                kb = g1_res.get("keepLabelBefore") or ""
                gp_ok = bool(g1_res.get("gpConfirms", 0) >= 1 and g1_res.get("gpCells", 0) >= 1 and kb != ka and "不換" in ka)
                add(checks, "賭博 both games explored via oil yes/no/numpad/menu/boxes (incl 5-die keep GridPicker) and returned to townFree with 0 DOS", bool(g0_res.get("backHall") and g1_res.get("backHall") and esc_g and gp_ok and zm_gm["dosTicks"] == 0), {"g0": g0_res, "g1": g1_res, "gpOk": gp_ok, "esc": esc_g, "zm": zm_gm})

                # --- Sea F1 report->menu redraw, 登陸 selector, sea 隨身物 (0 DOS) ---
                # Start sea checks from a clean reload of Kochi slot #07 (original sailors/supplies intact):
                # prior F2 水手編組 / 積載分配 exploration can leave a ship with 0 sailors, which makes original
                # depart_confirm correctly refuse with '這樣可走不了。' (0x39). Reload page for clean JS macro state,
                # re-install passive mem-write audit, accumulate pre-reload audit stats so nothing is lost.
                w_acc = pd.eval("() => window.__spWStats ? Object.assign({}, window.__spWStats) : {total:0,tele:0,bad:0}")
                report["wStatsPreSea"] = w_acc
                pd.page.goto(f"{ORIGIN}/?nosave=1", wait_until="domcontentloaded", timeout=45000)
                assert pd.boot_title(95), "boot after clean sea reload failed"
                install_mem_write_audit(pd)
                assert load_slot7(pd), "clean reload slot7 before sea failed"
                assert cond_townfree_js()
                pd.walk_to_door_via_ui(3, ("harbor",), timeout=60)
                pd.wait_facility_menu("harbor", 3, timeout=20)
                departed_s = harbor_depart_to_sea(pd, timeout=60, tag="all_oil_sea")
                if not departed_s:
                    add(checks, "sea oil scenarios depart to sea", False, "depart failed")
                else:
                    # Sail slightly away from Kochi pier with real compass key '4' (西)
                    pd.press_confirmed(ord('4'), 0.4)
                    time.sleep(5.0)
                    # Close any ambient pure text box so free sea reached
                    t_fs = time.time()
                    while time.time() - t_fs < 20:
                        st = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { sea: s.scene === 'sea' && s.hud.portIndex === 255 && !s.menu.open && !s.waitState.boxWaiting && !s.yesNoPrompt, bw: s.waitState.boxWaiting, yno: s.yesNoPrompt }; }")
                        if st["sea"]:
                            break
                        if st["yno"]:
                            pd.page.click("#btn-yesno-no", timeout=600)
                        elif st["bw"]:
                            try: pd.page.click("#dialogue-box", timeout=600)
                            except Exception: pass
                        time.sleep(0.6)
                    time.sleep(1.0)
                    # 1) Sea F1[0] 自艦隊情報 -> open report -> close via #dialogue-box -> back at F1 verified menu -> ESC sea
                    mon_start(pd)
                    pd.eval("() => window.__REMASTER__.tapKey(290, 85)")
                    f1_open = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.verified && s.menu.count === 10; }", 15, poll=0.2)
                    if f1_open:
                        pd.page.locator('#facility-menu .menu-item[data-menu-index="0"]').click(timeout=8000)
                    # explore for up to 18s closing report boxes, until F1 menu reappears and then ESC to sea
                    t_f1 = time.time()
                    saw_report_or_back = False
                    esc_once = False
                    while time.time() - t_f1 < 20:
                        st = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { sea: s.scene === 'sea' && !s.menu.open && !s.waitState.boxWaiting && !s.yesNoPrompt, m10: s.menu.open && s.menu.verified && s.menu.count === 10, bw: s.waitState.boxWaiting, yno: s.yesNoPrompt }; }")
                        if st["sea"]:
                            break
                        if st["m10"] and time.time() - t_f1 > 4:
                            if not esc_once:
                                pd.press_confirmed(ESC, 0.6); esc_once = True; time.sleep(1.0); continue
                            break
                        if st["yno"]:
                            pd.page.click("#btn-yesno-no", timeout=700); time.sleep(0.8); continue
                        if st["bw"]:
                            saw_report_or_back = True
                            try: pd.page.click("#dialogue-box", timeout=700)
                            except Exception: pass
                            time.sleep(0.8); continue
                        time.sleep(0.3)
                    # ensure back on free sea
                    for _ in range(8):
                        st = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'sea' && !s.menu.open && !s.waitState.boxWaiting && !s.yesNoPrompt; }")
                        if st: break
                        pd.press_confirmed(ESC, 0.5); time.sleep(1.0)
                    time.sleep(0.8)
                    zm_sf1 = mon_stop(pd)
                    add(checks, "Sea F1 自艦隊情報 open/read/close & F1 redraw back to free sea has 0 DOS", zm_sf1["dosTicks"] == 0, {"f1Open": bool(f1_open), "sawReport": saw_report_or_back, "zm": zm_sf1})

                    # 2) Sea 登陸 via F4 sea_menu index 3
                    t_free_ok = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'sea' && !s.menu.open && !s.waitState.boxWaiting && !s.yesNoPrompt; }")
                    if not t_free_ok:
                        pd.press_confirmed(ESC, 0.5); time.sleep(1.5)
                    mon_start(pd)
                    pd.eval("() => window.__REMASTER__.tapKey(293, 85)")
                    sea_m6 = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 6; }", 15, poll=0.2)
                    if sea_m6:
                        pd.page.locator('#facility-menu .menu-item[data-menu-index="3"]').click(timeout=8000)
                    time.sleep(2.5)
                    land_info = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { panel: !!document.getElementById('land-select-panel'), ls: s.landSelect ? s.landSelect.count : null, fvis: window.__REMASTER__.isFallbackVisible(), box: s.waitState.boxWaiting }; }")
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, "sea_land_select.png"))
                    if land_info["panel"]:
                        # Close via cancel ESC button on LandSelect panel (clean cancel back to sea)
                        pd.page.click("#land-select-panel .ls-close-btn", timeout=5000)
                    else:
                        # Either prompt box (cannot land here) or refusal -> close via dialogue/ESC
                        if land_info["box"]:
                            try: pd.page.click("#dialogue-box", timeout=800)
                            except Exception: pass
                            time.sleep(0.8)
                        pd.press_confirmed(ESC, 0.5)
                    t_l = time.time()
                    while time.time() - t_l < 15:
                        ok_s = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'sea' && s.hud.portIndex === 255 && !s.menu.open && !s.waitState.boxWaiting && !s.yesNoPrompt && !s.landSelect; }")
                        if ok_s: break
                        time.sleep(0.4)
                    zm_land = mon_stop(pd)
                    report["scenarios"]["sea_land"] = land_info
                    add(checks, f"Sea 登陸 oil handling ({'LandSelect panel' if land_info['panel'] else 'prompt/box path'}) has 0 DOS", zm_land["dosTicks"] == 0, {"land": land_info, "zm": zm_land})

                    # 3) Sea 隨身物 via F4 index 4 -> info_screens oil scope
                    mon_start(pd)
                    pd.eval("() => window.__REMASTER__.tapKey(293, 85)")
                    pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 6; }", 15)
                    pd.page.locator('#facility-menu .menu-item[data-menu-index="4"]').click(timeout=8000)
                    time.sleep(2.0)
                    # press ESC a couple times spaced to close list/menu and return to sea
                    for _ in range(10):
                        ok_s = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'sea' && s.hud.portIndex === 255 && !s.menu.open && !s.waitState.boxWaiting && !s.yesNoPrompt; }")
                        if ok_s: break
                        yno = pd.eval("() => window.__REMASTER__.getSnapshot().yesNoPrompt")
                        if yno:
                            pd.page.click("#btn-yesno-no", timeout=600)
                        else:
                            pd.press_confirmed(ESC, 0.5)
                        time.sleep(1.2)
                    time.sleep(0.8)
                    zm_sit = mon_stop(pd)
                    add(checks, "Sea 隨身物 (info_screens) open & ESC back to free sea has 0 DOS", zm_sit["dosTicks"] == 0, zm_sit)

                w_now = pd.eval("() => window.__spWStats || {total:0,tele:0,bad:0}")
                w_pre = report.get("wStatsPreSea") or {"total": 0, "tele": 0, "bad": 0}
                wstats = {k: int(w_now.get(k, 0)) + int(w_pre.get(k, 0)) for k in ("total", "tele", "bad")}
                report["memWriteAudit"] = wstats
                add(checks, "passive obs.mem.write audit: 0 non-teleport memory writes across all oil flows", wstats["bad"] == 0, wstats)
                errs = [e for e in pd.errors if e]
                report["consoleErrors"] = errs
                add(checks, "zero console/page errors across all oil scenarios", len(errs) == 0, errs[:3])
            except Exception as ex:
                import traceback
                add(checks, "town oil scenario fatal exception", False, traceback.format_exc()[:900])
            finally:
                pd.close()
                env.close()

            # ---------- E. quit_to_title -> internal title 0 DOS -> title 環境設定 0 DOS -> back to title ----------
            env_q = Env(pw, ORIGIN)
            pdq = PD(env_q, query="nosave=1")
            pdq.group = "all_oil_quit_title"
            try:
                assert pdq.boot_title(95)
                assert load_slot7(pdq)
                install_mem_write_audit(pdq)
                mon_start(pdq)
                # F4 command menu -> 功能 (index 5) -> system_menu 結束遊戲 (index 3) -> yes_no 是
                open_menu_key(pdq, 293, 6)
                pdq.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); const its = (s.menu.items || []).map(x => x.replace(/\\s+/g, '')); return s.menu.open && s.menu.count === 6 && its.includes('功能') && document.querySelectorAll('#facility-menu .menu-item[data-menu-index=\"5\"]:not([disabled])').length === 1; }", 12)
                pdq.page.locator('#facility-menu .menu-item[data-menu-index="5"]').first.click(timeout=4000)
                sys_ready = pdq.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); const its = (s.menu.items || []).map(x => x.replace(/\\s+/g, '')); return s.menu.open && s.menu.verified && s.menu.count === 4 && its.includes('環境設定') && its.includes('取出存檔') && its.includes('結束遊戲') && document.querySelectorAll('#facility-menu .menu-item').length === 4 && document.querySelectorAll('#facility-menu .menu-item[data-menu-index=\"3\"]:not([disabled])').length === 1; }", 20)
                if sys_ready:
                    pdq.page.locator('#facility-menu .menu-item[data-menu-index="3"]').first.click(timeout=5000)
                # Wait for quit confirm yes button then click YES
                y_yes = pdq.wait_js("() => { const b = document.getElementById('btn-yesno-yes'); return !!(b && b.getBoundingClientRect().width > 0); }", 15, poll=0.2)
                if y_yes:
                    pdq.page.click("#btn-yesno-yes", timeout=5000)
                back_title = pdq.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'title' && s.menu.open && s.menu.count === 4; }", 35, poll=0.2)
                # wait 3s on title and verify #title-menu-box stays oil-rendered and 0 DOS
                time.sleep(3.0)
                tb_vis = pdq.eval("() => !!document.getElementById('title-menu-box') && !window.__REMASTER__.isFallbackVisible()")
                pdq.page.screenshot(path=os.path.join(SHOT_DIR, "quit_to_title_back.png"))
                # Open title 環境設定 (index 2)
                pdq.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'title' && s.menu.open && s.menu.verified && s.menu.count === 4 && document.querySelectorAll('#title-menu-box .menu-item').length === 4; }", 10)
                pdq.page.locator('#title-menu-box .menu-item[data-menu-index="2"]').first.click(timeout=5000)
                env_oil = pdq.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.envSettings && !!document.getElementById('env-settings-panel'); }", 15, poll=0.2)
                time.sleep(2.0)
                pdq.page.screenshot(path=os.path.join(SHOT_DIR, "title_env_settings_oil.png"))
                # Close env settings via ESC
                pdq.press_confirmed(ESC, 0.6)
                env_closed = pdq.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'title' && s.menu.open && s.menu.count === 4 && !s.envSettings; }", 15, poll=0.2)
                time.sleep(2.0)
                zm_q = mon_stop(pdq)
                add(checks, "quit_to_title returns to verified oil title menu with 0 DOS", bool(back_title and tb_vis and zm_q["dosTicks"] == 0), {"yYes": bool(y_yes), "backTitle": bool(back_title), "tbVis": tb_vis})
                add(checks, "title 環境設定 covered by oil EnvSettingsPanel and ESC returns to title with 0 DOS", bool(env_oil and env_closed and zm_q["dosTicks"] == 0 and zm_q["cssTicks"] == 0 and zm_q["intDosTicks"] <= 3), {"envOil": bool(env_oil), "envClosed": bool(env_closed), "zm": zm_q})
            except Exception:
                import traceback
                add(checks, "quit_to_title / title env oil scenario exception", False, traceback.format_exc()[:900])
            finally:
                pdq.close()
                env_q.close()
    finally:
        report["passed"] = sum(1 for c in checks if c["ok"])
        report["total"] = len(checks)
        report["allPass"] = bool(checks) and report["passed"] == report["total"]
        report["bundleSha256After"] = bundle_sha()
        report["shaStableDuringRun"] = report["bundleSha256After"] == sha
        json.dump(report, open(OUT_JSON, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            proc.terminate()
        subprocess.run(["bash", "-c", f"lsof -ti tcp:{PORT} | xargs -r kill -9"], check=False)
        print("SAVED", OUT_JSON, f"{report['passed']}/{report['total']}", "allPass =", report["allPass"], flush=True)
    return 0 if report.get("allPass") else 1


if __name__ == "__main__":
    sys.exit(main())
