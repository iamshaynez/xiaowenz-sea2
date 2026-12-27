#!/usr/bin/env python3
"""Batch 3 naval battle & duel QoL live verification on port 4229 (strictPort, own process group).

ZERO remaster guest-RAM writes throughout (passive obs.mem.write audit excludes ONLY explicit
`window.__testInjectWrite` calls, which are all recorded into report['injected'] with full byte lists).
Tests:
  - battle HUD live chips (turn + active ship durability/ammo), Tab never opens drawer in battle, 0 DOS on 8-item menu
  - stepBattleCursorTo exact multi-step movement without Enter; two-stage preview bar (#battle-target-preview)
    換格 clears without Enter, 確認執行 sends exactly one Enter via menu_result hook
  - real mouse clicks on #scene-gl using projected hex centers: 1st click moves cursor + shows preview (0 Enter),
    2nd click on same hex confirms (menu_result increments)
  - 攻擊 -> real cursor to enemy flagship -> Enter -> 決鬥嗎 yes -> real duel; 攻擊 hint stays empty during valid grid
  - duel tug-of-war bar marker, 1/2/3 hotkey card hints, physical keyboard 1/2/3 execute duel moves (menu_result advances)
"""
from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(ROOT if "ROOT" in globals() else HERE, "..", ".."))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from playwright.sync_api import sync_playwright  # noqa: E402
from remaster_e2e_test import Env, PD, harbor_depart_to_sea  # noqa: E402
from battle_oil_zero_dos_test import install_audit_and_injector, mon_start, mon_stop  # noqa: E402

PORT = 4229
ORIGIN = f"http://127.0.0.1:{PORT}"
OUT_JSON = os.path.join(ROOT, "out/dos_ref/traces/battle_duel_qol_test.json")
SHOT_DIR = os.path.join(ROOT, "out/dos_ref/battle_duel_qol")
ESC, ENTER = 256, 257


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
    checks.append({"name": name, "ok": bool(ok), "detail": detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False)[:6000]})
    print(("[PASS] " if ok else "[FAIL] ") + name + (" — " + (detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False))[:380]), flush=True)
    return bool(ok)


def bstate(pd: PD) -> dict:
    return pd.eval("""() => {
        const s = window.__REMASTER__.getSnapshot();
        const b = s.battle;
        return { sc: s.scene, mo: s.menu.open, mc: s.menu.count, yno: s.yesNoPrompt, bw: s.waitState.boxWaiting,
                 sel: !!(b && b.selectingGrid), cc: b ? b.cursorCol : -1, cr: b ? b.cursorRow : -1,
                 wc: b ? b.windowCol : 0, wr: b ? b.windowRow : 0, mcReal: window.__DOS__.observer.readDgroupU16(0xa158),
                 idx: window.__DOS__.observer.readDgroupU16(0xa160) };
    }""")


def back_to_menu(pd: PD, secs: float = 14) -> bool:
    t_b = time.time()
    while time.time() - t_b < secs:
        st = bstate(pd)
        if st["sc"] == "battle" and st["mo"] and st["mc"] == 8 and not st["sel"] and not st["bw"] and not st["yno"]:
            return True
        if st["yno"]:
            if pd.page.query_selector("#btn-yesno-no") and pd.page.is_visible("#btn-yesno-no"):
                try:
                    pd.page.locator("#btn-yesno-no").first.click(timeout=700)
                except Exception:
                    pass
                time.sleep(0.7)
                continue
            pd.tap(ESC, 60)
            time.sleep(0.7)
            continue
        if st["bw"]:
            if pd.page.query_selector("#dialogue-box"):
                try:
                    pd.page.locator("#dialogue-box").first.click(timeout=600)
                except Exception:
                    pass
            else:
                pd.eval("() => { const ci = window.__DOS__.ci; ci.sendMouseButton(0, true); setTimeout(() => ci.sendMouseButton(0, false), 40); }")
            time.sleep(0.7)
            continue
        if st["sc"] == "battle" and (st["sel"] or st["mo"]):
            pd.tap(ESC, 65)
            time.sleep(0.75)
            continue
        time.sleep(0.4)
    st = bstate(pd)
    return st["sc"] == "battle" and st["mo"] and st["mc"] == 8 and not st["sel"]


def main() -> int:
    os.makedirs(SHOT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    checks: list = []
    report = {"checks": checks, "injected": [], "testEventBusInjections": [], "allPass": False, "passed": 0, "total": 0}
    proc = start_preview()
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            pd.group = "battle_duel_qol"
            try:
                assert pd.boot_title(95)
                pd.click_menu_label("繼", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]')
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes")
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                time.sleep(1.0)
                pd.walk_to_door_via_ui(3, ("harbor",), timeout=60)
                pd.wait_facility_menu("harbor", 3, timeout=30)
                departed = harbor_depart_to_sea(pd, timeout=60, tag="battle_duel_qol")
                assert departed, "harbor_depart_to_sea failed"
                install_audit_and_injector(pd)

                # Close post-departure text boxes to free sea
                t_fs = time.time()
                while time.time() - t_fs < 20:
                    st = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { free: s.scene === 'sea' && s.hud.portIndex === 255 && !s.menu.open && !s.waitState.boxWaiting, bw: s.waitState.boxWaiting }; }")
                    if st["free"]:
                        break
                    if st["bw"]:
                        pd.press_confirmed(ENTER, 0.5)
                    time.sleep(0.6)

                # Start battle from F3 -> 戰鬥 with declared adjacent hostile fleet injection
                battle_started = False
                h_nb0 = pd.eval("() => window.__DOS__.observer.hookHits('naval_battle')")
                for attempt in range(3):
                    for _ in range(8):
                        st0 = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { mo: s.menu.open, bw: s.waitState.boxWaiting, sc: s.scene }; }")
                        if st0["mo"] and st0["sc"] != "fleet_menu":
                            pd.tap(ESC, 80)
                            time.sleep(0.7)
                            continue
                        if st0["bw"]:
                            pd.press_confirmed(ENTER, 0.6)
                            time.sleep(0.6)
                            continue
                        break
                    inj = pd.eval("""() => {
                        const obs = window.__DOS__.observer;
                        const rd = (off, n) => obs.readDgroup(off, n);
                        const u16 = (b, o) => b[o] | (b[o+1] << 8);
                        const pPtr = u16(rd(0xc2d4, 2), 0);
                        const pIdx = Math.floor((pPtr - 0x2e76) / 133);
                        const tbl = rd(0x2e76, 70 * 133);
                        const px = u16(tbl, pIdx * 133), py = u16(tbl, pIdx * 133 + 2);
                        const hostile = [4, 5, 6, 7, 8, 9, 10];
                        for (let i = 0; i < 70; i++) {
                            if (i === pIdx) continue;
                            const o = i * 133;
                            const fl = tbl[o + 0x29], type = tbl[o + 0x1b];
                            if ((fl & 0x01) && !(fl & 0x10) && hostile.includes(type)) {
                                const tx = px, ty = py + 2;
                                window.__testInjectWrite(0x2e76 + o, [tx & 255, (tx >> 8) & 255, ty & 255, (ty >> 8) & 255]);
                                const back = rd(0x2e76 + o, 4);
                                return { record: i, type, x: tx, y: ty, ok: u16(back, 0) === tx && u16(back, 2) === ty };
                            }
                        }
                        return null;
                    }""")
                    report["injected"].append({"phase": "fleet_adjacency_for_test_setup", "data": inj})
                    assert inj and inj["ok"]
                    fm_ok = False
                    for _f in range(3):
                        pd.tap(292, 90)
                        if pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 6; }", 8):
                            fm_ok = True
                            break
                    if not fm_ok:
                        continue
                    pd.page.locator('#facility-menu .menu-item[data-menu-index="2"]').first.click(timeout=3000)
                    t0 = time.time()
                    while time.time() - t0 < 35:
                        st = pd.eval("""() => {
                            const o = window.__DOS__.observer;
                            const s = window.__REMASTER__.getSnapshot();
                            return { nb: o.hookHits('naval_battle'), sc: s.scene, mc: o.readDgroupU16(0xa158),
                                     listW: s.waitState.listWaiting, atM: s.waitState.atMenu, boxW: s.waitState.boxWaiting,
                                     mOpen: s.menu.open, yesNo: s.yesNoPrompt, lp: !!s.listPicker };
                        }""")
                        if st["nb"] > h_nb0 or st["sc"] == "battle":
                            battle_started = True
                            break
                        if st["lp"] and pd.page.query_selector(".lp-row"):
                            try:
                                pd.page.locator(".lp-row").first.click(timeout=900)
                            except Exception:
                                pass
                            time.sleep(1.0)
                        elif st["listW"] or (st["mc"] in (1, 2) and st["atM"]) or st["boxW"]:
                            pd.press_confirmed(ENTER, 0.7)
                        elif st["yesNo"] and pd.page.query_selector("#btn-yesno-yes"):
                            try:
                                pd.page.click("#btn-yesno-yes", timeout=1200)
                                time.sleep(1.0)
                            except Exception:
                                pd.press_confirmed(ENTER, 0.8)
                        else:
                            time.sleep(0.35)
                    if battle_started:
                        break
                assert battle_started, "battle did not start"

                # Wait battle_round and inject adjacent flagship geometry + ammo (all declared & logged)
                hb0 = pd.eval("() => window.__DOS__.observer.hookHits('battle_round')")
                t0 = time.time()
                while time.time() - t0 < 40:
                    if pd.eval("() => window.__DOS__.observer.hookHits('battle_round')") > hb0:
                        break
                    pd.press_confirmed(ENTER, 0.6)
                adj = pd.eval("""() => {
                    const rd = (off, n) => window.__DOS__.observer.readDgroup(off, n);
                    const u16 = (b, o) => b[o] | (b[o+1] << 8);
                    const s16 = (v) => v >= 32768 ? v - 65536 : v;
                    const ent = rd(0x97e0, 32);
                    const meFirst = u16(ent, 0), enFirst = u16(ent, 8);
                    const me = rd(meFirst, 16), en = rd(enFirst, 16);
                    const mePos = u16(me, 4), meCol = mePos % 52;
                    const hex = rd(0x9c06 + 3 * 6, 6);
                    const dcol = s16(u16(hex, 0)), drE = s16(u16(hex, 2)), drO = s16(u16(hex, 4));
                    const below = mePos + dcol + (meCol % 2 ? drO : drE) * 52;
                    window.__testInjectWrite(enFirst + 4, [below & 255, below >> 8]);
                    window.__testInjectWrite(meFirst + 10, [3]);
                    window.__testInjectWrite(meFirst + 14, [30, 0]);
                    const meData = u16(me, 2), enData = u16(en, 2);
                    window.__testInjectWrite(meData, [50, 0]);
                    window.__testInjectWrite(enData, [45, 0]);
                    const backPos = u16(rd(enFirst, 6), 4);
                    const backAmmo = u16(rd(meFirst, 16), 14);
                    return { ok: backPos === below && backAmmo === 30, mePos, enPos: below, ammo: backAmmo };
                }""")
                report["injected"].append({"phase": "battle_round_adjacency_ammo_crews_for_test_setup", "data": adj})
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'battle' && s.menu.open && s.menu.count === 8; }", 40)
                time.sleep(1.0)
                ok8 = back_to_menu(pd, 15)
                add(checks, "reaches clean 8-item battle command menu after declared test setup", ok8 and adj.get("ok"), {"ok8": ok8, "adj": adj})
                assert ok8

                # 1. HUD chips + Tab guard + 0 DOS on battle menu
                mon_start(pd)
                time.sleep(1.2)
                zm8 = mon_stop(pd)
                hud = pd.eval("""() => ({
                    turn: (document.getElementById('battle-turn-chip') || {}).textContent || '',
                    stats: (document.getElementById('battle-active-ship-stats') || {}).textContent || '',
                    dosVis: window.__REMASTER__.isFallbackVisible(),
                })""")
                pd.page.keyboard.press("Tab")
                time.sleep(0.6)
                tab_chk = pd.eval("""() => {
                    const d = document.getElementById('info-drawer');
                    const vis = !!(d && d.getBoundingClientRect().width > 10);
                    const s = window.__REMASTER__.getSnapshot();
                    return { vis, sc: s.scene, mo: s.menu.open, mc: s.menu.count };
                }""")
                add(checks, "battle HUD shows live turn chip and active ship durability/ammo stats",
                    bool(hud["turn"].strip() and "耐久" in hud["stats"] and "砲彈" in hud["stats"] and not hud["dosVis"]), hud)
                add(checks, "Tab during battle does NOT open info drawer or swallow into broken menu state",
                    bool(not tab_chk["vis"] and tab_chk["sc"] == "battle" and tab_chk["mo"] and tab_chk["mc"] == 8), tab_chk)
                add(checks, "battle 8-item menu 0 visible DOS ticks (monitor)", zm8["dosTicks"] == 0 and zm8["totalTicks"] >= 20, zm8)

                # 2. 移動 -> stepBattleCursorTo exact multi-step movement (no Enter) + preview buttons
                pd.page.locator('#facility-menu .menu-item[data-menu-index="0"]').first.click(timeout=4000)
                sel_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.battle && s.battle.selectingGrid && document.getElementById('battle-prompt')); }", 10)
                assert sel_ok, "move hex grid did not open"
                time.sleep(0.5)
                b0 = pd.eval("() => { const b = window.__REMASTER__.getSnapshot().battle; return { cc: b.cursorCol, cr: b.cursorRow, wc: b.windowCol, wr: b.windowRow, cf: b.cellFlags }; }")
                # Pick target 2..5 Chebyshev steps away within current window, prefer highlighted 0x80 move hex
                cands = []
                for f in b0["cf"]:
                    d = max(abs(f["col"] - b0["cc"]), abs(f["row"] - b0["cr"]))
                    in_w = b0["wc"] <= f["col"] < b0["wc"] + 13 and b0["wr"] <= f["row"] < b0["wr"] + 12
                    if in_w and (f["flag"] & 0x80) and 2 <= d <= 5:
                        cands.append((d, f["col"], f["row"]))
                if not cands:
                    for dc, dr in [(2, 0), (-2, 0), (0, 2), (0, -2), (3, 1), (-3, -1), (2, 2)]:
                        cc, cr = b0["cc"] + dc, b0["cr"] + dr
                        if b0["wc"] <= cc < b0["wc"] + 13 and b0["wr"] <= cr < b0["wr"] + 12:
                            cands.append((max(abs(dc), abs(dr)), cc, cr))
                cands.sort(key=lambda x: -x[0])
                tc, tr = (cands[0][1], cands[0][2]) if cands else (b0["wc"] + 2, b0["wr"] + 2)
                assert (tc, tr) != (b0["cc"], b0["cr"]), "need distinct target hex for cursor movement test"

                mr0 = pd.eval("() => window.__DOS__.observer.hookHits('menu_result')")
                mv_ok = pd.eval("([c, r]) => window.__REMASTER__.stepBattleCursorTo(c, r, false)", [tc, tr])
                st_after_mv = bstate(pd)
                mr1 = pd.eval("() => window.__DOS__.observer.hookHits('menu_result')")
                add(checks, f"stepBattleCursorTo moves cursor from ({b0['cc']},{b0['cr']}) to ({tc},{tr}) via real keys without Enter",
                    bool(mv_ok and st_after_mv["cc"] == tc and st_after_mv["cr"] == tr and st_after_mv["sel"] and mr1 == mr0),
                    {"ret": mv_ok, "cur": (st_after_mv["cc"], st_after_mv["cr"]), "target": (tc, tr), "mrDelta": mr1 - mr0})

                # Two-stage preview bar: 換格 clears preview without Enter, 確認執行 sends Enter (menu_result increments)
                pd.eval("([c, r]) => window.__REMASTER__.setBattlePendingHex({col: c, row: r})", [tc, tr])
                pv_shown = pd.wait_js("() => { const e = document.getElementById('battle-target-preview'); return !!e && e.style.display !== 'none' && (e.querySelector('.btp-text') || {}).textContent?.includes('('); }", 4)
                mr_before_clear = pd.eval("() => window.__DOS__.observer.hookHits('menu_result')")
                pd.page.locator("#battle-preview-clear").first.click(timeout=2000)
                time.sleep(0.5)
                pv_cleared = pd.eval("() => { const e = document.getElementById('battle-target-preview'); return !!e && e.style.display === 'none'; }")
                mr_after_clear = pd.eval("() => window.__DOS__.observer.hookHits('menu_result')")
                st_clr = bstate(pd)
                add(checks, "two-stage preview bar appears on pending hex and 換格 clears it with 0 Enter",
                    bool(pv_shown and pv_cleared and mr_after_clear == mr_before_clear and st_clr["sel"] and st_clr["cc"] == tc and st_clr["cr"] == tr),
                    {"pvShown": pv_shown, "pvCleared": pv_cleared, "mrDelta": mr_after_clear - mr_before_clear, "cur": (st_clr["cc"], st_clr["cr"])})

                # Confirm via 確認執行 button (re-ensure cursor at tc,tr then click)
                pd.eval("([c, r]) => window.__REMASTER__.stepBattleCursorTo(c, r, false)", [tc, tr])
                pd.eval("([c, r]) => window.__REMASTER__.setBattlePendingHex({col: c, row: r})", [tc, tr])
                pd.wait_js("() => document.getElementById('battle-target-preview')?.style.display !== 'none'", 3)
                mr_bef_conf = pd.eval("() => window.__DOS__.observer.hookHits('menu_result')")
                pd.page.locator("#battle-confirm-target").first.click(timeout=2000)
                t_c = time.time()
                mr_inc = False
                while time.time() - t_c < 8:
                    if pd.eval("() => window.__DOS__.observer.hookHits('menu_result')") > mr_bef_conf:
                        mr_inc = True
                        break
                    time.sleep(0.2)
                add(checks, "#battle-confirm-target sends real Enter for previewed hex (menu_result increments)",
                    mr_inc, {"mrBefore": mr_bef_conf, "mrIncreased": mr_inc})

                # 3. Real canvas two-stage click test on another 移動 selection
                back_mv = back_to_menu(pd, 14)
                if back_mv:
                    pd.page.locator('#facility-menu .menu-item[data-menu-index="0"]').first.click(timeout=4000)
                    cv_sel = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.battle && s.battle.selectingGrid); }", 8)
                    if cv_sel:
                        time.sleep(0.5)
                        # Find a highlighted move hex whose projected screen point is unobstructed #scene-gl
                        pt_info = pd.eval("""() => {
                            const b = window.__REMASTER__.getSnapshot().battle;
                            const cv = document.getElementById('scene-gl');
                            const r = cv.getBoundingClientRect();
                            for (const f of b.cellFlags) {
                                if (!(f.flag & 0x80)) continue;
                                if (f.col < b.windowCol || f.col >= b.windowCol + 13 || f.row < b.windowRow || f.row >= b.windowRow + 12) continue;
                                const p = window.__REMASTER__.projectBattleHex(f.col, f.row);
                                const x = r.left + (p.x / 1280) * r.width, y = r.top + (p.y / 720) * r.height;
                                const el = document.elementFromPoint(x, y);
                                if (el && el.id === 'scene-gl') {
                                    return { col: f.col, row: f.row, x, y };
                                }
                            }
                            return null;
                        }""")
                        if pt_info:
                            mr_cv0 = pd.eval("() => window.__DOS__.observer.hookHits('menu_result')")
                            pd.page.mouse.click(pt_info["x"], pt_info["y"])
                            pv_after_c1 = pd.wait_js(
                                f"() => {{ const e = document.getElementById('battle-target-preview'); return !!e && e.style.display !== 'none' && (e.querySelector('.btp-text') || {{}}).textContent?.includes('({pt_info['col']},{pt_info['row']})'); }}",
                                4.0,
                            )
                            # Wait for cursor to arrive at clicked hex (without Enter)
                            cur_arrived = False
                            t_w = time.time()
                            while time.time() - t_w < 10:
                                stw = bstate(pd)
                                if stw["cc"] == pt_info["col"] and stw["cr"] == pt_info["row"]:
                                    cur_arrived = True
                                    break
                                time.sleep(0.2)
                            mr_cv1 = pd.eval("() => window.__DOS__.observer.hookHits('menu_result')")
                            # Second click on the SAME pixel confirms with real Enter
                            pd.page.mouse.click(pt_info["x"], pt_info["y"])
                            t_c2 = time.time()
                            mr_cv2 = False
                            while time.time() - t_c2 < 8:
                                if pd.eval("() => window.__DOS__.observer.hookHits('menu_result')") > mr_cv1:
                                    mr_cv2 = True
                                    break
                                time.sleep(0.2)
                            add(checks, "real canvas click #1 moves highlight to hex & shows preview with 0 Enter; click #2 confirms via Enter",
                                bool(pv_after_c1 and cur_arrived and mr_cv1 == mr_cv0 and mr_cv2),
                                {"target": (pt_info["col"], pt_info["row"]), "pvAfter1": pv_after_c1, "curArrived": cur_arrived, "mrBefore": mr_cv0, "mrAfter1": mr_cv1, "mrAfter2Increased": mr_cv2})
                        else:
                            add(checks, "real canvas click #1 moves highlight to hex & shows preview with 0 Enter; click #2 confirms via Enter", False, "no unobstructed hex screen point found")
                    else:
                        add(checks, "real canvas click #1 moves highlight to hex & shows preview with 0 Enter; click #2 confirms via Enter", False, "second 移動 grid did not open")
                else:
                    add(checks, "real canvas click #1 moves highlight to hex & shows preview with 0 Enter; click #2 confirms via Enter", False, "back_to_menu after confirm failed")

                # 4. Duel trigger via 攻擊 -> cursor to enemy flagship -> confirm -> 決鬥嗎 -> duel
                duel0 = pd.eval("() => window.__DOS__.observer.hookHits('duel')")
                reached_duel = False
                duel_attempts_info = []
                for attempt in range(3):
                    ok_m = back_to_menu(pd, 16)
                    if not ok_m:
                        duel_attempts_info.append({"attempt": attempt, "why": "not back at 8-item menu"})
                        continue
                    if pd.eval("() => window.__DOS__.observer.hookHits('duel')") > duel0:
                        reached_duel = True
                        break
                    atk_btn = pd.page.locator('#facility-menu .menu-item[data-menu-index="1"]').first
                    if not atk_btn.is_enabled():
                        duel_attempts_info.append({"attempt": attempt, "why": "攻擊 disabled"})
                        break
                    atk_btn.click(timeout=3000)
                    in_grid = False
                    t_g = time.time()
                    while time.time() - t_g < 7:
                        stg = bstate(pd)
                        if stg["sel"]:
                            in_grid = True
                            break
                        if pd.eval("() => window.__DOS__.observer.hookHits('duel')") > duel0:
                            reached_duel = True
                            break
                        time.sleep(0.25)
                    if reached_duel:
                        break
                    if not in_grid:
                        # Hint should appear after silent return (within 1.1..8s window)
                        hint_txt = ""
                        t_h = time.time()
                        while time.time() - t_h < 5:
                            hint_txt = pd.eval("() => (document.getElementById('btl-attack-hint') || {}).textContent || ''")
                            if hint_txt.strip():
                                break
                            time.sleep(0.4)
                        duel_attempts_info.append({"attempt": attempt, "inGrid": False, "hint": hint_txt})
                        continue

                    hint_during_sel = pd.eval("() => (document.getElementById('btl-attack-hint') || {}).textContent || ''")
                    en_info = pd.eval("""() => {
                        const b = window.__REMASTER__.getSnapshot().battle;
                        let ship = null;
                        for (const fl of b.fleets) {
                            for (const s of fl.ships) {
                                if (!s.isOut && s.isEnemy && s.isFlagship) { ship = s; break; }
                            }
                            if (ship) break;
                        }
                        if (!ship) {
                            for (const fl of b.fleets) for (const s of fl.ships) if (!s.isOut && s.isEnemy && !ship) ship = s;
                        }
                        if (!ship) return null;
                        const cf = b.cellFlags.find(f => f.col === ship.col && f.row === ship.row) || null;
                        return { col: ship.col, row: ship.row, flag: cf ? cf.flag : 0, dur: ship.durability, ammo: ship.ammo };
                    }""")
                    if not en_info:
                        duel_attempts_info.append({"attempt": attempt, "why": "no enemy ship in snapshot"})
                        continue
                    c_mv = pd.eval("([c, r]) => window.__REMASTER__.stepBattleCursorTo(c, r, false)", [en_info["col"], en_info["row"]])
                    st_ec = bstate(pd)
                    cursor_on_enemy = st_ec["cc"] == en_info["col"] and st_ec["cr"] == en_info["row"]
                    attackable = (en_info["flag"] & 0x03) != 0
                    duel_attempts_info.append({"attempt": attempt, "inGrid": True, "en": en_info, "curMoveOk": c_mv, "cursorOnEnemy": cursor_on_enemy, "hintDuringSel": hint_during_sel})

                    # Confirm with preview + 確認執行 (real Enter)
                    pd.eval("([c, r]) => window.__REMASTER__.setBattlePendingHex({col: c, row: r})", [en_info["col"], en_info["row"]])
                    time.sleep(0.3)
                    if pd.page.query_selector("#battle-confirm-target") and pd.page.is_visible("#battle-confirm-target"):
                        try:
                            pd.page.locator("#battle-confirm-target").first.click(timeout=2000)
                        except Exception:
                            pd.eval("([c, r]) => window.__REMASTER__.stepBattleCursorTo(c, r, true)", [en_info["col"], en_info["row"]])
                    else:
                        pd.eval("([c, r]) => window.__REMASTER__.stepBattleCursorTo(c, r, true)", [en_info["col"], en_info["row"]])

                    # Wait duel question menu (0x302 與敵船長決鬥嗎？ -> menu_open hook starts) with battle_test anti-self-close handling
                    t_q = time.time()
                    got_q = False
                    while time.time() - t_q < 14:
                        if pd.eval("() => window.__DOS__.observer.hookHits('duel')") > duel0:
                            reached_duel = True
                            break
                        yv = pd.eval("""() => { const s = window.__REMASTER__.getSnapshot();
                            return { yno: s.yesNoPrompt, txt: (s.yesNoPrompt && s.yesNoPrompt.text) || s.dialogue.lines.join(' ') || '', btn: !!document.getElementById('btn-yesno-yes') }; }""")
                        if yv["yno"] and ("決鬥" in yv["txt"] or yv["btn"]):
                            got_q = True
                            break
                        time.sleep(0.25)
                    if reached_duel:
                        break
                    if got_q:
                        # Wait menu started (menu_loop active) or press 是 once with bounded retries
                        m_q0 = pd.eval("() => window.__DOS__.observer.hookHits('menu_open')")
                        t_w = time.time()
                        while time.time() - t_w < 5 and pd.eval("() => window.__DOS__.observer.hookHits('menu_open')") == m_q0:
                            time.sleep(0.05)
                        time.sleep(0.25)
                        for _try in range(3):
                            if pd.eval("() => window.__DOS__.observer.hookHits('duel')") > duel0:
                                reached_duel = True
                                break
                            try:
                                if pd.page.query_selector("#btn-yesno-yes") and pd.page.is_visible("#btn-yesno-yes"):
                                    pd.page.locator("#btn-yesno-yes").first.click(timeout=1000)
                                else:
                                    pd.tap(ENTER, 60)
                            except Exception:
                                pd.tap(ENTER, 60)
                            t_d = time.time()
                            while time.time() - t_d < 5:
                                if pd.eval("() => window.__DOS__.observer.hookHits('duel')") > duel0:
                                    reached_duel = True
                                    break
                                time.sleep(0.2)
                            if reached_duel:
                                break
                    if reached_duel:
                        break
                add(checks, "攻擊 -> cursor on enemy flagship -> Enter -> 與敵船長決鬥嗎？ 是 reaches real duel",
                    bool(reached_duel), {"reached": reached_duel, "attempts": duel_attempts_info})
                assert reached_duel, f"duel not reached: {duel_attempts_info}"

                # 5. Duel UI (tug bar, hints) + physical 1/2/3 hotkeys
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'duel' && !!document.getElementById('duel-vs-bar'); }", 25)
                time.sleep(1.0)
                duel_ui = pd.eval("""() => {
                    const mk = document.querySelector('.duel-tug-marker');
                    const bar = document.querySelector('.duel-tug-bar');
                    return {
                        mk: !!mk, mkLeft: mk ? mk.style.left : '',
                        bar: !!bar, vsTxt: (document.getElementById('duel-vs-bar') || {}).textContent || '',
                        logHint: (document.querySelector('#duel-log .duel-log-hint') || {}).textContent || '',
                    };
                }""")
                pd.shot("bd_01_duel_ui")
                add(checks, "duel oil screen shows tug-of-war bar + marker position and 1/2/3 hint",
                    bool(duel_ui["mk"] and duel_ui["mkLeft"] and duel_ui["bar"] and "1/2/3" in duel_ui["logHint"]), duel_ui)

                moves_done = []
                hotkey_attempts = 0
                hotkey_success = 0
                card_title_checked = False
                t_duel = time.time()
                last_menu_press_at = 0.0
                duel_gone_since = 0.0
                duel_ended_naturally = False
                while time.time() - t_duel < 120 and len(moves_done) < 3:
                    st = pd.eval("""() => { const s = window.__REMASTER__.getSnapshot();
                        return { sc: s.scene, mo: s.menu.open, mc: s.menu.count, ver: s.menu.verified, fin: s.duel ? s.duel.finished : false,
                                 hasDuel: !!s.duel, bw: s.waitState.boxWaiting, yno: s.yesNoPrompt }; }""")
                    now_t = time.time()
                    if not st["hasDuel"] or st["sc"] != "duel":
                        if duel_gone_since == 0.0:
                            duel_gone_since = now_t
                        elif now_t - duel_gone_since > 2.5:
                            duel_ended_naturally = True
                            break
                        time.sleep(0.4)
                        continue
                    duel_gone_since = 0.0
                    if st["fin"] and not st["mo"]:
                        duel_ended_naturally = True
                        break
                    if st["sc"] == "duel" and st["mo"] and st["mc"] == 3:
                        if not card_title_checked:
                            card_title_checked = pd.eval("() => { const c = document.querySelector('.duel-move-card'); return !!c && c.title.includes('鍵盤數字'); }")
                        mr_b = pd.eval("() => window.__DOS__.observer.hookHits('menu_result')")
                        key = ["1", "2", "3"][len(moves_done) % 3]
                        hotkey_attempts += 1
                        t_press = time.time()
                        pd.page.keyboard.press(key)
                        ok_adv = False
                        while time.time() - t_press < 7:
                            mr_n = pd.eval("() => window.__DOS__.observer.hookHits('menu_result')")
                            stn = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { mo: s.menu.open, sc: s.scene, hasDuel: !!s.duel }; }")
                            if mr_n > mr_b or not stn["mo"] or stn["sc"] != "duel" or not stn["hasDuel"]:
                                ok_adv = True
                                break
                            time.sleep(0.15)
                        if ok_adv:
                            hotkey_success += 1
                            moves_done.append({"key": key, "afterSec": round(time.time() - t_duel, 1)})
                            time.sleep(1.0)
                        else:
                            time.sleep(0.6)
                    else:
                        # Non-menu message_wait or auxiliary prompt on duel screen: advance safely with short Enter every >=1.5s
                        now_w = time.time()
                        if now_w - last_menu_press_at >= 1.5:
                            pd.tap(ENTER, 60)
                            last_menu_press_at = now_w
                        time.sleep(0.25)

                report["duelLoopEndState"] = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { sc: s.scene, mo: s.menu.open, mc: s.menu.count, ver: s.menu.verified, kind: s.menu.kind, bw: s.waitState.boxWaiting, yno: s.yesNoPrompt, duel: s.duel ? { fin: s.duel.finished, pHp: s.duel.playerHp, eHp: s.duel.enemyHp } : null }; }")
                add(checks, "duel move cards carry 1/2/3 keyboard hint title and physical keys 1/2/3 each trigger a real duel move",
                    bool(card_title_checked and hotkey_attempts >= 1 and hotkey_success == hotkey_attempts and (len(moves_done) >= 3 or duel_ended_naturally)),
                    {"cardTitleOk": card_title_checked, "movesDone": moves_done, "hotkeyAttempts": hotkey_attempts, "hotkeySuccess": hotkey_success, "duelEndedNaturally": duel_ended_naturally})

                w_app = pd.eval("() => window.__appMemWrites")
                w_ti = pd.eval("() => window.__testInjectLog")
                report["injected"] = [{"phase": "all_declared_test_injections_auto_log", "entries": w_ti, "count": len(w_ti)}] + report["injected"]
                report["appMemWrites"] = w_app
                add(checks, "zero non-test obs.mem.write from remaster/app across all battle/duel flows (test injections separately logged)",
                    w_app["bad"] == 0 and w_app["total"] == 0 and len(w_ti) > 0, {"appWrites": w_app, "testInjectWrites": len(w_ti)})
                add(checks, "zero console/page errors across battle/duel flows", len(pd.errors) == 0, list(pd.errors[:5]))

            except Exception as ex:
                import traceback
                traceback.print_exc()
                try:
                    w_ti = pd.eval("() => window.__testInjectLog || []")
                    report["injected"].append({"phase": "partial_on_exception", "entries": w_ti})
                    report["appMemWrites"] = pd.eval("() => window.__appMemWrites")
                except Exception:
                    pass
                checks.append({"name": "exception abort", "ok": False, "detail": repr(ex)})
                try:
                    pd.shot("bd_exception")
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
