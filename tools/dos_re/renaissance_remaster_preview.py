#!/usr/bin/env python3
"""
Full live 1994-kernel Playwright visual QA for the Renaissance Oil + Depth 2.5D
+ 解法 A Lisbon Living Hub + 1280x720 GPU SDF Oil Ocean integration in /remaster/.

Runs sequential sessions inside one browser (never parallel emulators!):
  Session A (Desktop 1280x720, New Game -> Lisbon):
    40_ren_title.png         Title screen (real 1994 menu over sunrise oil painting)
    41_ren_lisbon_hub.png    Lisbon arrival (解法 A living oil panorama + eco card + interactive pins)
    43_ren_tavern_oil.png    Click `.hub-pin[data-door="1"]` -> AutoWalk -> Oil Tavern/Story + João Oil Portrait!
  Session B (Desktop 1280x720, Factory Save Slot 6 Kochi -> Town Hub -> Port Drawer -> Harbor -> Sea -> Battle -> Duel):
    44_ren_kochi_hub.png     Kochi Famous City Panorama (city_kochi) + eco card + live interactive pins
    49_ren_port_drawer.png   Kochi Port Info Drawer (6-nation support bars + commercial/industrial investment)
    45_ren_harbor_oil.png    Kochi Harbor (Depth 2.5D Oil Harbor + live 1994 command menu)
    46_ren_sea_kochi.png     1280x720 GPU SDF Oil Ocean + 2-row full telemetry (knots/lat-lon/days/lumber/shot/supply)
    47_ren_battle_oil.png    1280x720 Oil Ship-Type Hex Battle + clickable serif Command Menu
    48_ren_duel_oil.png      1280x720 Depth 2.5D Duel Deck + weapons/armor + damage delta + 3-Move Deck
  Session C (Mobile Portrait 390x844, has_touch=True):
    51_mob_portrait_fallback_pad.png  Load-game DOS slot list + auto-visible brass Virtual Gamepad
    50_mob_portrait_lisbon.png        Lisbon Hub vertical two-zone portrait layout
  Session D (Mobile Landscape 844x390, has_touch=True):
    52_mob_landscape_kochi.png        Kochi Hub landscape layout
    53_mob_landscape_sea.png          Sea sailing landscape layout
"""
from __future__ import annotations

import os
import subprocess
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
GAME = os.path.join(ROOT, "game")
OUT = os.path.join(ROOT, "out", "remaster_preview")
URL = "http://127.0.0.1:5277/remaster/"

FLEET_TABLE = 0x2E76
PLAYER_RECORD = 0xC2D4
FLEET_SIZE = 0x85
FLAG_ACTIVE, FLAG_IN_PORT = 0x01, 0x10
HOSTILE_TYPES = {4, 5, 6, 7, 8, 9, 10}


def is_ours() -> bool:
    try:
        with urllib.request.urlopen(URL, timeout=1) as r:
            return "文藝復興油畫重製版" in r.read().decode("utf-8", "replace")
    except Exception:
        return False


def ensure_vite():
    if is_ours():
        return None
    proc = subprocess.Popen(
        ["npx", "vite", "--port", "5277", "--strictPort", "--host", "127.0.0.1"],
        cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for _ in range(60):
        if is_ours():
            return proc
        time.sleep(0.5)
    proc.terminate()
    raise SystemExit("vite dev server did not start on 5277")


def boot_to_title(page, tap, wait_js) -> None:
    page.goto(URL + "?nosave=1", wait_until="load")
    page.wait_for_function("() => window.__DOS__ && window.__DOS__.ready", timeout=120000)
    page.wait_for_timeout(4500)
    for _ in range(18):
        if page.evaluate("() => Boolean(window.__DOS__.observer && window.__DOS__.observer.armed)"):
            break
        tap(256, after_ms=1100)
    page.wait_for_function("() => window.__DOS__.observer && window.__DOS__.observer.armed", timeout=35000)
    if not wait_js("window.__REMASTER__.getSnapshot().scene === 'title' && window.__REMASTER__.getSnapshot().menu.open", 6):
        wait_js("window.__DOS__.observer.hookHits('wait_input') > 0", 30)
        if page.evaluate("() => window.__REMASTER__.getSnapshot().scene") != "title":
            page.wait_for_timeout(600)
            for ch in "12345":
                tap(ord(ch), after_ms=260)
            tap(257, after_ms=1400)
    if not wait_js("window.__REMASTER__.getSnapshot().scene === 'title' && window.__REMASTER__.getSnapshot().menu.open", 25):
        raise SystemExit("did not reach title")
    page.wait_for_timeout(800)


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    proc = ensure_vite()
    errors: list[str] = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
            page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)

            def tap(code: int, hold_ms: int = 85, after_ms: int = 240) -> None:
                page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, true)", code)
                page.wait_for_timeout(hold_ms)
                page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, false)", code)
                if after_ms:
                    page.wait_for_timeout(after_ms)

            def snap() -> dict:
                return page.evaluate("() => window.__REMASTER__.getSnapshot()")

            def wait_js(expr: str, timeout_s: float = 30.0) -> bool:
                t0 = time.time()
                while time.time() - t0 < timeout_s:
                    if page.evaluate(f"() => Boolean({expr})"):
                        return True
                    page.wait_for_timeout(160)
                return False

            def wait_at_menu(prev_hits: int) -> None:
                wait_js(f"window.__DOS__.observer.hookHits('wait_input') > {prev_hits} || window.__REMASTER__.getSnapshot().waitState.atMenu", 20.0)
                page.wait_for_timeout(450)

            def hook_hits(name: str) -> int:
                return page.evaluate("(n) => window.__DOS__.observer.hookHits(n)", name)

            def rd_dg(off: int, n: int) -> list[int]:
                return page.evaluate(
                    """([off, n]) => {
                        const obs = window.__DOS__.observer;
                        const base = obs.exeBase + 0x3815;
                        return Array.from(obs.mem.read(((base << 4) + off) & 0xfffff, n));
                    }""",
                    [off, n],
                )

            def wr_dg(off: int, data: list[int]) -> None:
                page.evaluate(
                    """([off, data]) => {
                        const obs = window.__DOS__.observer;
                        const base = obs.exeBase + 0x3815;
                        obs.mem.write(((base << 4) + off) & 0xfffff, data);
                    }""",
                    [off, data],
                )

            def u16(b: list[int], o: int) -> int:
                return b[o] | (b[o + 1] << 8)

            # === SESSION A: Title -> Lisbon Hub -> Click Tavern Hotspot ===
            boot_to_title(page, tap, wait_js)
            st = snap()
            print("Title:", st["scene"], "covered:", st["covered"], "lost:", st["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "40_ren_title.png"))
            print("saved 40_ren_title.png", flush=True)

            # New Game -> João -> Lisbon
            tap(264, after_ms=350)
            h = hook_hits("wait_input")
            tap(257, after_ms=900)
            wait_at_menu(h)
            h = hook_hits("wait_input")
            tap(257, after_ms=800)
            wait_at_menu(h)
            h = hook_hits("wait_input")
            tap(257, after_ms=800)
            wait_at_menu(h)
            tap(263, after_ms=450)
            tap(263, after_ms=450)
            tap(257, after_ms=900)
            page.wait_for_timeout(800)
            tap(257, after_ms=900)
            for _ in range(36):
                cur = snap()
                if cur["scene"] == "port" and cur["waitState"]["townFree"]:
                    break
                tap(257, after_ms=850)
            wait_js("window.__REMASTER__.getSnapshot().scene === 'port' && window.__REMASTER__.getSnapshot().town !== null", 25)
            page.wait_for_timeout(1200)
            tap(264, after_ms=900)
            for _ in range(10):
                cur = snap()
                if cur["scene"] == "port" and cur["waitState"]["townFree"]:
                    break
                tap(257, after_ms=850)
            page.wait_for_timeout(900)

            s_lis = snap()
            print("Lisbon hub:", s_lis["scene"], "port:", s_lis["hud"]["portIndex"],
                  "fame3:", (s_lis["hud"].get("fameAdv"), s_lis["hud"].get("famePir"), s_lis["hud"].get("fameTrd")),
                  "eco:", s_lis.get("economy"),
                  "layout:", page.evaluate("() => window.__REMASTER__.getLayoutMode()"),
                  "covered:", s_lis["covered"], "lost:", s_lis["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "41_ren_lisbon_hub.png"))
            print("saved 41_ren_lisbon_hub.png", flush=True)

            # Click the interactive Tavern hotspot pin directly (real AutoWalk -> 1994 door!)
            pin = page.locator('.hub-pin[data-door="1"]')
            if pin.count() > 0:
                pin.click()
            else:
                page.evaluate("() => window.__REMASTER__.navigateToDoor(1)")
            # Wait for arrival into tavern or story (Lisbon harbor->tavern is ~35 BFS tiles)
            entered_tav = False
            for i in range(140):
                cur = snap()
                if cur["scene"] in ("tavern", "story"):
                    entered_tav = True
                    break
                if i % 20 == 0:
                    rt = page.evaluate("() => window.__REMASTER__.getAutoWalkRoute()")
                    print(f"  autowalk t={i*0.5:.1f}s scene={cur['scene']} pos=({cur['town']['playerX'] if cur['town'] else '?'},{cur['town']['playerY'] if cur['town'] else '?'}) route={rt['path'].__len__() if rt else None}", flush=True)
                page.wait_for_timeout(500)
            if entered_tav:
                page.wait_for_timeout(1800)
            s_tav = snap()
            print("Tavern click result:", s_tav["scene"], "backdrop:", s_tav["backdropKey"],
                  "covered:", s_tav["covered"], "portraits:", s_tav["portraits"],
                  "dlg:", s_tav["dialogue"]["lines"], "lost:", s_tav["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "43_ren_tavern_oil.png"))
            print("saved 43_ren_tavern_oil.png", flush=True)

            # === SESSION B: Factory Save Slot 6 Kochi -> Town Hub -> Harbor -> Sea -> Battle -> Duel ===
            boot_to_title(page, tap, wait_js)
            h0 = hook_hits("load_game")
            tap(257, after_ms=900)
            assert wait_js(f"window.__DOS__.observer.hookHits('load_game') > {h0}", 12), "load_game not hit"
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 10", 15), "slot list not shown"
            for _ in range(6):
                tap(264, after_ms=260)
            page.wait_for_timeout(250)
            tap(257, after_ms=700)
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 2", 12), "no load confirm"
            tap(257, after_ms=1000)
            assert wait_js("window.__REMASTER__.getSnapshot().scene === 'port' && window.__REMASTER__.getSnapshot().town !== null", 45), "not in Kochi"
            page.wait_for_timeout(1400)
            for _ in range(4):
                s = snap()
                if s["waitState"]["townFree"]:
                    break
                tap(256 if s["menu"]["open"] else 257, after_ms=500)

            s_kochi = snap()
            stats_kochi = page.evaluate("() => window.__REMASTER__.getAssetStats()")
            print("Kochi hub:", s_kochi["scene"], "port:", s_kochi["hud"]["portIndex"],
                  "townKey:", s_kochi["townBackdropKey"],
                  "eco:", s_kochi.get("economy"),
                  "covered:", s_kochi["covered"],
                  "loaded:", stats_kochi["loadedBundleCount"], "lost:", s_kochi["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "44_ren_kochi_hub.png"))
            print("saved 44_ren_kochi_hub.png", flush=True)

            # Open Port Eco Card -> Info Drawer (6-nation support bars)
            eco_card = page.locator("#town-eco-card")
            if eco_card.count() > 0 and eco_card.is_visible():
                eco_card.click()
                page.wait_for_timeout(450)
                page.screenshot(path=os.path.join(OUT, "49_ren_port_drawer.png"))
                print("saved 49_ren_port_drawer.png", flush=True)
                close_btn = page.locator("#info-drawer .drawer-close")
                if close_btn.count() > 0 and close_btn.is_visible():
                    close_btn.click()
                    page.wait_for_timeout(250)

            # Enter Kochi Harbor (step UP from 29,57 -> 29,56)
            for _ in range(10):
                if snap()["scene"] == "harbor":
                    break
                tap(265, after_ms=550)
            assert snap()["scene"] == "harbor", f"did not reach harbor ({snap()['scene']})"
            page.wait_for_timeout(1000)
            s_har = snap()
            print("Harbor oil:", s_har["scene"], "area:", s_har["hud"]["areaName"],
                  "cult:", s_har["hud"]["cultureRegion"], "backdrop:", s_har["backdropKey"],
                  "covered:", s_har["covered"], "lost:", s_har["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "45_ren_harbor_oil.png"))
            print("saved 45_ren_harbor_oil.png", flush=True)

            # Depart Kochi -> Sea
            tap(257, after_ms=700)
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 2", 12), "no depart confirm"
            page.wait_for_timeout(350)
            tap(257, after_ms=1000)
            assert wait_js("window.__REMASTER__.getSnapshot().scene === 'sea' && window.__REMASTER__.getSnapshot().sea !== null", 35), "not at sea"
            page.wait_for_timeout(1000)
            tap(52, after_ms=1200)  # Sail west
            page.wait_for_timeout(700)
            if not wait_js("window.__REMASTER__.getSnapshot().sea !== null", 10):
                for _ in range(6):
                    tap(257, after_ms=600)
                    if page.evaluate("() => window.__REMASTER__.getSnapshot().sea !== null"):
                        break

            s_sea = snap()
            print("Sea oil:", s_sea["scene"], "covered:", s_sea["covered"],
                  "sea:", s_sea["sea"],
                  "lost:", s_sea["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "46_ren_sea_kochi.png"))
            print("saved 46_ren_sea_kochi.png", flush=True)

            # Advance to daytime & trigger Naval Battle (test-script-only adjacency injection)
            for i in range(60):
                sl = snap()["hud"]["timeSlot"]
                if 0x12 <= sl <= 0x32:
                    break
                tap(52 if i % 2 == 0 else 54, after_ms=800)

            h_nb = hook_hits("naval_battle")
            h_br = hook_hits("battle_round")
            tap(292, after_ms=1100)  # F3
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 6", 12), "fleet menu missing"
            tbl = rd_dg(FLEET_TABLE, FLEET_SIZE * 70)
            p = u16(rd_dg(PLAYER_RECORD, 2), 0)
            pidx = (p - FLEET_TABLE) // FLEET_SIZE
            px = u16(tbl, FLEET_SIZE * pidx)
            py = u16(tbl, FLEET_SIZE * pidx + 2)
            for i in range(70):
                fl = tbl[FLEET_SIZE * i + 0x29]
                tp = tbl[FLEET_SIZE * i + 0x1B]
                if (fl & FLAG_ACTIVE) and not (fl & FLAG_IN_PORT) and i != pidx and tp in HOSTILE_TYPES:
                    wr_dg(FLEET_TABLE + FLEET_SIZE * i, [px & 255, px >> 8, (py + 2) & 255, (py + 2) >> 8])
                    break
            tap(264, after_ms=260)
            tap(264, after_ms=260)
            tap(257, after_ms=1000)
            for _ in range(12):
                if hook_hits("naval_battle") > h_nb:
                    break
                if snap()["menu"]["count"] in (1, 2):
                    tap(257, after_ms=800)
                else:
                    page.wait_for_timeout(450)
            assert wait_js(f"window.__DOS__.observer.hookHits('naval_battle') > {h_nb}", 20), "naval_battle not entered"
            for _ in range(20):
                if hook_hits("battle_round") > h_br:
                    break
                tap(257, after_ms=800)
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 8 && window.__REMASTER__.getSnapshot().scene === 'battle'", 25), "battle cmd missing"
            page.wait_for_timeout(900)

            s_btl = snap()
            print("Battle oil:", s_btl["scene"], "covered:", s_btl["covered"], "lost:", s_btl["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "47_ren_battle_oil.png"))
            print("saved 47_ren_battle_oil.png", flush=True)

            # === Trigger Captain Duel (same proven battle_test.py test-only adjacency setup) ===
            ent = rd_dg(0x97E0, 16)
            p_ship = u16(ent, 0)
            e_ship = u16(ent, 8)
            p_rec = rd_dg(p_ship, 14)
            e_rec = rd_dg(e_ship, 14)
            p_pos = u16(p_rec, 4)
            p_col, p_row = p_pos % 52, p_pos // 52
            e_pos = (p_row + 1) * 52 + p_col
            wr_dg(e_ship + 4, [e_pos & 255, e_pos >> 8])
            wr_dg(p_ship + 10, [3])  # face down toward enemy
            p_data = u16(p_rec, 2)
            e_data = u16(e_rec, 2)
            wr_dg(p_data, [50, 0])
            wr_dg(e_data, [10, 0])

            # First menu: select 移動 (index 0) -> ESC (0 steps) -> Enter (keep facing)
            tap(257, after_ms=650)
            wait_js("window.__REMASTER__.getSnapshot().battle && window.__REMASTER__.getSnapshot().battle.selectingGrid", 8)
            tap(256, after_ms=650)
            tap(257, after_ms=900)
            # Second menu: select 攻擊 (index 1)
            if wait_js("window.__REMASTER__.getSnapshot().menu.open && window.__REMASTER__.getSnapshot().menu.count === 8", 12):
                tap(264, after_ms=300)
                tap(257, after_ms=700)
                # Confirm enemy target cell (DOWN -> Enter) and answer Yes to duel prompt
                page.wait_for_timeout(600)
                tap(264, after_ms=300)
                tap(257, after_ms=800)
                for _ in range(10):
                    s = snap()
                    if s["scene"] == "duel":
                        break
                    if s["menu"]["count"] in (1, 2):
                        tap(257, after_ms=800)
                    else:
                        tap(257, after_ms=500)
            if wait_js("window.__REMASTER__.getSnapshot().scene === 'duel' && window.__REMASTER__.getSnapshot().duel !== null", 15):
                # Advance past duel intro banner until the 3 clickable move cards appear
                for _ in range(10):
                    s_cur = snap()
                    if s_cur["menu"]["open"] and len(s_cur["menu"]["items"]) == 3:
                        break
                    tap(257, after_ms=700)
                page.wait_for_timeout(500)
                s_duel = snap()
                eq_raw = rd_dg(0xA01E, 14)
                print("Duel oil:", s_duel["scene"], "covered:", s_duel["covered"],
                      "eqRaw:", eq_raw,
                      "menu:", s_duel["menu"], "duel:", s_duel["duel"], "lost:", s_duel["lost"], flush=True)
                page.screenshot(path=os.path.join(OUT, "48_ren_duel_oil.png"))
                print("saved 48_ren_duel_oil.png", flush=True)
            else:
                s_d = snap()
                print("WARN duel not reached:", s_d["scene"], s_d["menu"], s_d["dialogue"]["lines"], flush=True)
                page.screenshot(path=os.path.join(OUT, "48_ren_duel_oil.png"))

            # Close desktop page before opening mobile contexts (strictly sequential!)
            page.close()

            def make_mobile_helpers(p):
                p.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
                p.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)

                def m_tap(code: int, hold_ms: int = 85, after_ms: int = 240) -> None:
                    p.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, true)", code)
                    p.wait_for_timeout(hold_ms)
                    p.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, false)", code)
                    if after_ms:
                        p.wait_for_timeout(after_ms)

                def m_snap() -> dict:
                    return p.evaluate("() => window.__REMASTER__.getSnapshot()")

                def m_wait(expr: str, timeout_s: float = 30.0) -> bool:
                    t0 = time.time()
                    while time.time() - t0 < timeout_s:
                        if p.evaluate(f"() => Boolean({expr})"):
                            return True
                        p.wait_for_timeout(160)
                    return False

                return m_tap, m_snap, m_wait

            # === SESSION C: Mobile Portrait (390x844, has_touch=True) ===
            ctx_p = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
            pp = ctx_p.new_page()
            p_tap, p_snap, p_wait = make_mobile_helpers(pp)
            boot_to_title(pp, p_tap, p_wait)
            p_h0 = pp.evaluate("() => window.__DOS__.observer.hookHits('load_game')")
            p_tap(257, after_ms=900)
            p_wait(f"window.__DOS__.observer.hookHits('load_game') > {p_h0}", 12)
            p_wait("window.__REMASTER__.getSnapshot().menu.count === 10", 15)
            pp.wait_for_timeout(600)
            print("Mob portrait fallback:", p_snap()["scene"], "covered:", p_snap()["covered"],
                  "layout:", pp.evaluate("() => window.__REMASTER__.getLayoutMode()"),
                  "padVisible:", pp.locator("#touch-gamepad").is_visible(), flush=True)
            pp.screenshot(path=os.path.join(OUT, "51_mob_portrait_fallback_pad.png"))
            print("saved 51_mob_portrait_fallback_pad.png", flush=True)

            # ESC back to title -> New Game -> Lisbon Portrait
            p_tap(256, after_ms=700)
            p_wait("window.__REMASTER__.getSnapshot().scene === 'title' && window.__REMASTER__.getSnapshot().menu.open", 15)
            p_tap(264, after_ms=350)
            h_wi = pp.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            p_tap(257, after_ms=900)
            p_wait(f"window.__DOS__.observer.hookHits('wait_input') > {h_wi} || window.__REMASTER__.getSnapshot().waitState.atMenu", 20)
            pp.wait_for_timeout(450)
            h_wi = pp.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            p_tap(257, after_ms=800)
            p_wait(f"window.__DOS__.observer.hookHits('wait_input') > {h_wi} || window.__REMASTER__.getSnapshot().waitState.atMenu", 20)
            pp.wait_for_timeout(450)
            h_wi = pp.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            p_tap(257, after_ms=800)
            p_wait(f"window.__DOS__.observer.hookHits('wait_input') > {h_wi} || window.__REMASTER__.getSnapshot().waitState.atMenu", 20)
            pp.wait_for_timeout(450)
            p_tap(263, after_ms=450)
            p_tap(263, after_ms=450)
            p_tap(257, after_ms=900)
            pp.wait_for_timeout(800)
            p_tap(257, after_ms=900)
            for _ in range(36):
                cur = p_snap()
                if cur["scene"] == "port" and cur["waitState"]["townFree"]:
                    break
                p_tap(257, after_ms=850)
            p_wait("window.__REMASTER__.getSnapshot().scene === 'port' && window.__REMASTER__.getSnapshot().town !== null", 25)
            pp.wait_for_timeout(1200)
            p_tap(264, after_ms=900)
            for _ in range(10):
                cur = p_snap()
                if cur["scene"] == "port" and cur["waitState"]["townFree"]:
                    break
                p_tap(257, after_ms=850)
            pp.wait_for_timeout(800)
            print("Mob portrait lisbon:", p_snap()["scene"], "port:", p_snap()["hud"]["portIndex"],
                  "layout:", pp.evaluate("() => window.__REMASTER__.getLayoutMode()"),
                  "covered:", p_snap()["covered"], "lost:", p_snap()["lost"], flush=True)
            pp.screenshot(path=os.path.join(OUT, "50_mob_portrait_lisbon.png"))
            print("saved 50_mob_portrait_lisbon.png", flush=True)
            ctx_p.close()

            # === SESSION D: Mobile Landscape (844x390, has_touch=True) ===
            ctx_l = browser.new_context(viewport={"width": 844, "height": 390}, has_touch=True, is_mobile=True)
            pl = ctx_l.new_page()
            l_tap, l_snap, l_wait = make_mobile_helpers(pl)
            boot_to_title(pl, l_tap, l_wait)
            l_h0 = pl.evaluate("() => window.__DOS__.observer.hookHits('load_game')")
            l_tap(257, after_ms=900)
            assert l_wait(f"window.__DOS__.observer.hookHits('load_game') > {l_h0}", 12), "land load_game not hit"
            assert l_wait("window.__REMASTER__.getSnapshot().menu.count === 10", 15), "land slot list not shown"
            for _ in range(6):
                l_tap(264, after_ms=260)
            pl.wait_for_timeout(250)
            l_tap(257, after_ms=700)
            assert l_wait("window.__REMASTER__.getSnapshot().menu.count === 2", 12), "land no load confirm"
            l_tap(257, after_ms=1000)
            assert l_wait("window.__REMASTER__.getSnapshot().scene === 'port' && window.__REMASTER__.getSnapshot().town !== null", 45), "land not in Kochi"
            pl.wait_for_timeout(1200)
            for _ in range(4):
                s = l_snap()
                if s["waitState"]["townFree"]:
                    break
                l_tap(256 if s["menu"]["open"] else 257, after_ms=500)
            print("Mob landscape kochi:", l_snap()["scene"], "port:", l_snap()["hud"]["portIndex"],
                  "layout:", pl.evaluate("() => window.__REMASTER__.getLayoutMode()"),
                  "covered:", l_snap()["covered"], "lost:", l_snap()["lost"], flush=True)
            pl.screenshot(path=os.path.join(OUT, "52_mob_landscape_kochi.png"))
            print("saved 52_mob_landscape_kochi.png", flush=True)

            # Enter Harbor -> Depart -> Sea Landscape
            for _ in range(10):
                if l_snap()["scene"] == "harbor":
                    break
                l_tap(265, after_ms=550)
            assert l_snap()["scene"] == "harbor", f"land did not reach harbor ({l_snap()['scene']})"
            pl.wait_for_timeout(700)
            l_tap(257, after_ms=700)
            assert l_wait("window.__REMASTER__.getSnapshot().menu.count === 2", 12), "land no depart confirm"
            l_tap(257, after_ms=1000)
            assert l_wait("window.__REMASTER__.getSnapshot().scene === 'sea' && window.__REMASTER__.getSnapshot().sea !== null", 35), "land not at sea"
            pl.wait_for_timeout(1000)
            l_tap(52, after_ms=1200)
            pl.wait_for_timeout(600)
            print("Mob landscape sea:", l_snap()["scene"],
                  "layout:", pl.evaluate("() => window.__REMASTER__.getLayoutMode()"),
                  "covered:", l_snap()["covered"], "lost:", l_snap()["lost"], flush=True)
            pl.screenshot(path=os.path.join(OUT, "53_mob_landscape_sea.png"))
            print("saved 53_mob_landscape_sea.png", flush=True)
            ctx_l.close()

            browser.close()
    finally:
        if proc:
            proc.terminate()

    print(f"CONSOLE_ERRORS: {len(errors)} {errors}", flush=True)


if __name__ == "__main__":
    main()
