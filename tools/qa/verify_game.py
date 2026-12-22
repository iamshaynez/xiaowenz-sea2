#!/usr/bin/env python3
"""End-to-end Playwright QA for Uncharted Waters 2 v3.0 Full DOS Binary Fidelity."""
import os
import re
from playwright.sync_api import sync_playwright

OUT_DIR = "/Volumes/XW2TB/Development/xiaowenz-sea2/out/qa_mvp"
os.makedirs(OUT_DIR, exist_ok=True)
URL = "http://127.0.0.1:4173/"


def main():
    console_errors = []
    page_errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
            ],
        )
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        page.goto(URL, wait_until="networkidle")
        page.wait_for_function("() => window.__READY__ === true", timeout=15000)
        page.wait_for_timeout(400)

        # 0. Verify ALL authentic 1994 DOS databases hydrated cleanly + capture v4.0 Title Key Art!
        stats = page.evaluate("() => window.__GAME__.getDosStats()")
        print("DOS DB stats:", stats)
        assert stats["ports"] == 130, f"Expected 130 ports/villages, got {stats['ports']}"
        assert stats["villages"] == 30, f"Expected 30 villages, got {stats['villages']}"
        assert stats["items"] == 100, f"Expected 100 items, got {stats['items']}"
        assert stats["discoveries"] == 100, f"Expected 100 discoveries, got {stats['discoveries']}"
        assert stats["ships"] == 25, f"Expected 25 ships, got {stats['ships']}"
        assert stats["characters"] >= 120, f"Expected >=120 chars, got {stats['characters']}"
        assert stats["snr1Lines"] == 1176, f"Expected 1176 SNR1 lines, got {stats['snr1Lines']}"
        page.screenshot(path=os.path.join(OUT_DIR, "00_title_hero_v4.png"))
        print("00_title_hero_v4.png OK")

        # 1. João (SNR1) real 1994 opening scene via SNDT VM + HD Butler Mike (#06)!
        page.click('[data-act="newGame"]')
        page.wait_for_selector('[data-act="pickHero"][data-id="joao"]')
        page.click('[data-act="pickHero"][data-id="joao"]')
        page.wait_for_selector('.cutscene-box', timeout=10000)
        page.wait_for_timeout(450)
        joao_txt = page.locator(".cutscene-box").inner_text()
        print("SNR1 João opening:", joao_txt.replace("\n", " | "))
        assert "SNR1" in joao_txt, "Not executing real SNR1 bytecode!"
        assert "管家麥克" in joao_txt or "不許您進家門" in joao_txt, f"Unexpected SNR1 line: {joao_txt}"
        assert not re.search(r"\[[0-9a-f]{4}\]", joao_txt), f"Garbled hex token in SNR1: {joao_txt}"
        hd_imgs = page.evaluate("""() => Array.from(document.querySelectorAll('.dual-stage img')).map(el => ({src: el.getAttribute('src'), w: el.naturalWidth}))""")
        print("Cutscene portraits:", hd_imgs)
        assert any("hd_kao_06.png" in (i["src"] or "") and i["w"] > 0 for i in hd_imgs), f"HD Butler Mike not loaded: {hd_imgs}"
        page.screenshot(path=os.path.join(OUT_DIR, "01_snr1_real_dialogue.png"))
        print("01_snr1_real_dialogue.png OK")

        # Advance through remaining SNR1 dialogue lines into Lisbon port town
        for _ in range(10):
            if page.locator('[data-act="sndtNext"]').count() > 0:
                page.click('[data-act="sndtNext"]')
                page.wait_for_timeout(120)
            else:
                break
        page.wait_for_timeout(400)

        # 2. Lisbon 96x96 Remastered Town using exact ZA_DAT.DAT doorways (NO bottom shortcut tabs!)
        bottom_text = page.locator(".bottom-hud").inner_text()
        assert "酒馆" not in bottom_text and "交易所" not in bottom_text and "造船厂" not in bottom_text
        assert page.evaluate("() => window.__GAME__.getState().currentPortId") == "lisbon"
        page.wait_for_timeout(350)
        page.screenshot(path=os.path.join(OUT_DIR, "02_port_town_za_dat.png"))
        print("02_port_town_za_dat.png OK (v4.5 Lisbon Harbor Waterfront)")

        # 2b. Lisbon central Calçada Portuguesa plaza (Market/Manor + Inn + Tavern + Bank + Guild)
        page.evaluate("() => { const s = window.__GAME__.getState(); s.walkerX = 46; s.walkerY = 53; s.walkerFacing = 'n'; }")
        page.wait_for_timeout(650)
        page.screenshot(path=os.path.join(OUT_DIR, "02b_lisbon_plaza_walk.png"))
        print("02b_lisbon_plaza_walk.png OK (v4.5 Lisbon Plaza)")

        # 2c. Lisbon harbor waterfront at 21:00 night with warm lantern pools & moored caravels!
        page.evaluate("() => { const s = window.__GAME__.getState(); s.walkerX = 54; s.walkerY = 69; s.walkerFacing = 's'; window.__GAME__.setClock(21, 0); }")
        page.wait_for_timeout(650)
        page.screenshot(path=os.path.join(OUT_DIR, "02c_lisbon_night_lanterns.png"))
        print("02c_lisbon_night_lanterns.png OK (v4.5 Lisbon Night Lanterns)")
        page.evaluate("() => window.__GAME__.setClock(10, 0)")

        # Verify tavern trigger fires genuine SNR1 Carola / Lucia dialogue!
        page.evaluate("() => window.__GAME__.triggerFacility('tavern')")
        page.wait_for_timeout(350)
        if page.locator('.cutscene-box').count() > 0:
            tav_txt = page.locator('.cutscene-box').inner_text()
            print("SNR1 Tavern trigger:", tav_txt.replace("\n", " | ")[:120])
            page.click('[data-act="sndtSkip"]')
            page.wait_for_timeout(200)

        # 3. Rest at Inn to 02:00 -> Secret Item Shop (100 real items + ITEM.MES!)
        page.evaluate("() => { window.__GAME__.setClock(2, 0); window.__GAME__.getState().firedTriggers['ch0_0x0009'] = 1; window.__GAME__.enterFacilityDirect('itemshop'); }")
        page.wait_for_timeout(350)
        shop_txt = page.locator(".modal-card").inner_text()
        assert "深夜密商" in shop_txt and "100" in shop_txt or "匕首" in shop_txt, f"Item shop mismatch: {shop_txt[:150]}"
        page.screenshot(path=os.path.join(OUT_DIR, "03_itemshop_2am_100.png"))
        print("03_itemshop_2am_100.png OK")

        # 4. Shipyard (ALL 25 real DOS ship classes!)
        page.evaluate("() => { window.__GAME__.setClock(10, 0); window.__GAME__.getState().firedTriggers['ch0_0x0002'] = 1; window.__GAME__.enterFacilityDirect('shipyard'); }")
        page.wait_for_timeout(300)
        opt_count = page.locator('select[data-draft="classId"] option').count()
        assert opt_count == 25, f"Expected 25 DOS ship classes, got {opt_count}"
        page.screenshot(path=os.path.join(OUT_DIR, "04_shipyard_25ships.png"))
        print(f"04_shipyard_25ships.png OK ({opt_count} ship classes)")

        # 5. Depart -> v4.0 Textured World Globe + Click-to-Sail Autopilot + Wake + Compass Rose!
        page.evaluate("() => { window.__GAME__.getState().modal = null; window.__GAME__.departPort(); }")
        page.wait_for_timeout(350)
        if page.locator('.cutscene-box').count() > 0:
            dep_txt = page.locator('.cutscene-box').inner_text()
            print("SNR1 Departure trigger (Domingo!):", dep_txt.replace("\n", " | ")[:120])
            page.click('[data-act="sndtSkip"]')
            page.wait_for_timeout(300)
        # Verify dock prompt appears when right outside Lisbon
        dock_txt = page.locator('[data-live="dock-prompt"]').inner_text()
        print("Dock prompt near Lisbon:", dock_txt.replace("\n", " "))
        assert "里斯本" in dock_txt, f"Expected dock prompt near Lisbon, got: {dock_txt}"

        # Set sail into open Atlantic ocean (autopilot + wake + course line!)
        page.evaluate("() => window.__GAME__.clickSailTo(32, 184)")
        page.wait_for_timeout(1900)
        sail_st = page.evaluate("() => ({ x: window.__GAME__.getState().shipX, y: window.__GAME__.getState().shipY, spd: window.__GAME__.getState().shipSpeedKnots, tgt: window.__GAME__.getState().sailTarget })")
        print("Autopilot sailing state:", sail_st)
        assert sail_st["spd"] > 1.5, f"Expected ship moving under autopilot, got {sail_st}"
        assert sail_st["x"] < 56.5, f"Expected ship moving west from Lisbon (57), got {sail_st['x']}"
        page.screenshot(path=os.path.join(OUT_DIR, "05_world_100ports_fog.png"))
        print("05_world_100ports_fog.png OK (zoom=5.5 close sailing)")

        # Switch to wide cruise view (zoom=3.6)
        page.evaluate("() => window.__GAME__.setWorldZoom(3.6)")
        page.wait_for_timeout(350)
        page.screenshot(path=os.path.join(OUT_DIR, "05b_world_wide_cruise.png"))
        print("05b_world_wide_cruise.png OK (zoom=3.6 cruise view)")

        # Verify Space docking near Lisbon returns cleanly to harbor!
        lisbon_pos = page.evaluate("""() => {
            const s = window.__GAME__.getState();
            const d = window.__GAME__.getDosStats();
            s.anchored = true;
            s.shipSpeedKnots = 0;
            s.sailTarget = null;
            return { x: s.shipX, y: s.shipY, cur: s.currentPortId, ports: d.ports };
        }""")
        print("Before Space dock test:", lisbon_pos)
        page.evaluate("""() => {
            const s = window.__GAME__.getState();
            s.shipX = 57; s.shipY = 173; s.anchored = true; s.shipSpeedKnots = 0; s.sailTarget = null;
        }""")
        page.wait_for_timeout(200)
        page.keyboard.press("Space")
        page.wait_for_timeout(350)
        docked_scr = page.evaluate("() => ({ screen: window.__GAME__.getState().screen, log: window.__GAME__.getState().messageLog[0] })")
        print("After Space near Lisbon:", docked_scr)
        assert docked_scr["screen"] == "harbor", f"Expected Space to dock into Lisbon harbor, got {docked_scr}"

        # 6. Multi-ship 16x10 Grid Naval Battle
        page.evaluate("() => window.__GAME__.startTestBattle()")
        page.wait_for_timeout(400)
        page.screenshot(path=os.path.join(OUT_DIR, "06_naval_battle_grid.png"))
        print("06_naval_battle_grid.png OK")

        # 7. Two-phase Equipment Sword Duel
        page.evaluate("() => window.__GAME__.startTestDuel()")
        page.wait_for_timeout(350)
        page.click('[data-act="duelAtk"][data-id="heavy"]')
        page.wait_for_timeout(300)
        assert page.evaluate("() => window.__GAME__.getState().duel.phase") == "defend"
        page.screenshot(path=os.path.join(OUT_DIR, "07_duel_two_phase.png"))
        print("07_duel_two_phase.png OK")

        # Verify Catalina (SNR2) real 1994 Seville opening scene!
        page.goto(URL, wait_until="networkidle")
        page.wait_for_function("() => window.__READY__ === true")
        page.click('[data-act="newGame"]')
        page.wait_for_selector('[data-act="pickHero"][data-id="catalina"]')
        page.click('[data-act="pickHero"][data-id="catalina"]')
        page.wait_for_selector('.cutscene-box', timeout=10000)
        page.wait_for_timeout(350)
        cat_txt = page.locator(".cutscene-box").inner_text()
        print("SNR2 Catalina opening:", cat_txt.replace("\n", " | ")[:140])
        assert "SNR2" in cat_txt and not re.search(r"\[[0-9a-f]{4}\]", cat_txt)

        browser.close()

    print(f"V3.0 ORTHODOX QA COMPLETE | console_errors={len(console_errors)} | page_errors={len(page_errors)}")
    for e in console_errors:
        print("CONSOLE ERROR:", e)
    for e in page_errors:
        print("PAGE ERROR:", e)
    assert len(console_errors) == 0 and len(page_errors) == 0, "Runtime errors detected!"


if __name__ == "__main__":
    main()
