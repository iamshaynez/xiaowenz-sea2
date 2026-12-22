#!/usr/bin/env python3
"""
Playwright visual & functional QA for the pure 2:1 isometric Sea Sailing &
Hex Naval Battle dioramas (+ graceful fallback check on missing facility interior).

Uses Factory Save Slot 6 (João, Kochi, port 82) with ?nosave=1 on Vite port 5277.
NOTE: Fleet record / enemy flagship adjacency injection in the test script ONLY
mirrors tools/dos_re/battle_test.py; zero guest RAM writes exist in production code.

Outputs in out/remaster_preview/:
  30_facility_bank_fallback.png   Bank (no NB3 interior yet -> clean DOS fallback)
  31_sea_iso_kochi.png            2:1 isometric ocean leaving Kochi with wind & compass
  32_sea_iso_split.png            Side-by-side isometric sea vs 1994 DOS original
  33_battle_iso_cmd.png           2:1 isometric hex naval battle command menu
  34_battle_iso_move_hex.png      2:1 isometric hex move selector (emerald reachables)
  35_battle_iso_split.png         Side-by-side isometric hex battle vs 1994 DOS original
"""
from __future__ import annotations

import os
import subprocess
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
GAME = os.path.join(ROOT, "game")
OUT = os.path.join(ROOT, "out/remaster_preview")
URL = "http://127.0.0.1:5277/remaster/"

FLEET_TABLE = 0x2E76
PLAYER_RECORD = 0xC2D4
FLEET_SIZE = 0x85
FLAG_ACTIVE, FLAG_IN_PORT = 0x01, 0x10
HOSTILE_TYPES = {4, 5, 6, 7, 8, 9, 10}
SHIP_TABLE = 0x97E0
HEX_TABLE = 0x9C06


def is_ours() -> bool:
    try:
        with urllib.request.urlopen(URL, timeout=1) as r:
            return "重製表現層" in r.read().decode("utf-8", "replace")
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

            def s16(v: int) -> int:
                return v - 65536 if v >= 32768 else v

            def hook_hits(name: str) -> int:
                return page.evaluate("(n) => window.__DOS__.observer.hookHits(n)", name)

            page.goto(URL + "?nosave=1", wait_until="load")
            page.wait_for_function("() => window.__DOS__ && window.__DOS__.ready", timeout=120000)
            page.wait_for_timeout(5000)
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

            # Load Factory Save Slot 6 (Kochi, port 82)
            h0 = hook_hits("load_game")
            tap(257, after_ms=900)  # 繼續航海進度
            assert wait_js(f"window.__DOS__.observer.hookHits('load_game') > {h0}", 12), "load_game not hit"
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 10", 15), "slot list not shown"
            for _ in range(6):
                tap(264, after_ms=260)
            page.wait_for_timeout(250)
            tap(257, after_ms=700)
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 2", 12), "no load confirm"
            tap(257, after_ms=1000)
            assert wait_js("window.__REMASTER__.getSnapshot().scene === 'port' && window.__REMASTER__.getSnapshot().town !== null", 45), "not in Kochi"
            page.wait_for_timeout(1200)
            for _ in range(4):
                s = snap()
                if s["waitState"]["townFree"]:
                    break
                if s["menu"]["open"]:
                    tap(256, after_ms=500)
                else:
                    tap(257, after_ms=500)
            s_kochi = snap()
            print("Loaded Kochi:", s_kochi["hud"]["portName"], "port:", s_kochi["hud"]["portIndex"],
                  "pos:", (s_kochi["town"]["playerX"], s_kochi["town"]["playerY"]), "lost:", s_kochi["lost"], flush=True)

            # 1. Capture Kochi port graceful fallback (non-Lisbon port stays original DOS)
            print("Kochi port fallback:", s_kochi["scene"], "covered:", s_kochi["covered"], "reason:", s_kochi["fallbackReason"], "lost:", s_kochi["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "30_kochi_port_fallback.png"))
            print("saved 30_kochi_port_fallback.png", flush=True)

            # 2. Step UP directly into Kochi Harbor (João spawns at 29,57 right below harbor door 29,56) -> 出航
            doors = {d["doorId"]: (d["x"], d["y"]) for d in s_kochi["town"]["doors"]}
            for _ in range(10):
                cur = snap()
                if cur["scene"] == "harbor":
                    break
                tap(265, after_ms=550)
            if snap()["scene"] != "harbor":
                hx, hy = doors[3]
                cur = snap()
                print("Harbor not entered from", (cur["town"]["playerX"], cur["town"]["playerY"]), "harbor is", (hx, hy), flush=True)
                raise SystemExit(f"did not reach harbor (scene={cur['scene']})")

            page.wait_for_timeout(700)
            tap(257, after_ms=700)  # 出航
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 2", 12), "no depart confirm"
            page.wait_for_timeout(350)
            tap(257, after_ms=1000)  # 是
            assert wait_js("window.__REMASTER__.getSnapshot().scene === 'sea' && window.__REMASTER__.getSnapshot().sea !== null", 35), "not at sea"
            page.wait_for_timeout(1200)

            # Sail slightly west ('4' = 52) to set heading and move off coast
            tap(52, after_ms=1200)
            s_sea = snap()
            print("At sea:", s_sea["scene"], "covered:", s_sea["covered"],
                  "xy:", (s_sea["sea"]["playerX"], s_sea["sea"]["playerY"]),
                  "heading:", s_sea["sea"]["heading"],
                  "water/food:", (s_sea["sea"]["totalWater"], s_sea["sea"]["totalFood"]),
                  "ports:", len(s_sea["sea"]["nearbyPorts"]),
                  "npcs:", len(s_sea["sea"]["npcFleets"]),
                  "slot:", s_sea["hud"]["timeSlot"],
                  "lost:", s_sea["lost"], flush=True)

            # 3. Capture isometric sea full-screen & split
            page.screenshot(path=os.path.join(OUT, "31_sea_iso_kochi.png"))
            print("saved 31_sea_iso_kochi.png", flush=True)
            page.evaluate("() => window.__REMASTER__.setViewMode('split')")
            page.wait_for_timeout(500)
            page.screenshot(path=os.path.join(OUT, "32_sea_iso_split.png"))
            print("saved 32_sea_iso_split.png", flush=True)
            page.evaluate("() => window.__REMASTER__.setViewMode('remaster')")
            page.wait_for_timeout(350)

            # 4. Advance into daytime if needed (battle refused at night: slot < 0x0F || > 0x3B)
            for i in range(60):
                sl = snap()["hud"]["timeSlot"]
                if 0x12 <= sl <= 0x32:
                    break
                tap(52 if i % 2 == 0 else 54, after_ms=800)
            sl = snap()["hud"]["timeSlot"]
            print("Daytime slot:", sl, flush=True)

            # Test injection: move one hostile fleet record within range 2 of player
            def inject_fleet() -> dict:
                tbl = rd_dg(FLEET_TABLE, FLEET_SIZE * 70)
                p = u16(rd_dg(PLAYER_RECORD, 2), 0)
                pidx = (p - FLEET_TABLE) // FLEET_SIZE
                px = u16(tbl, FLEET_SIZE * pidx)
                py = u16(tbl, FLEET_SIZE * pidx + 2)
                for i in range(70):
                    fl = tbl[FLEET_SIZE * i + 0x29]
                    tp = tbl[FLEET_SIZE * i + 0x1B]
                    if (fl & FLAG_ACTIVE) and not (fl & FLAG_IN_PORT) and i != pidx and tp in HOSTILE_TYPES:
                        tx, ty = px, py + 2
                        wr_dg(FLEET_TABLE + FLEET_SIZE * i, [tx & 255, tx >> 8, ty & 255, ty >> 8])
                        return {"target": i, "tx": tx, "ty": ty, "px": px, "py": py}
                raise SystemExit("no hostile fleet active at sea")

            h_nb = hook_hits("naval_battle")
            h_br = hook_hits("battle_round")
            tap(292, after_ms=1100)  # F3 -> fleet command menu (record 28)
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 6", 12), "fleet command menu not open"
            inj = inject_fleet()
            print("Injected fleet adjacency (test only):", inj, flush=True)
            # Select 戰鬥 (index 2)
            tap(264, after_ms=260)
            tap(264, after_ms=260)
            tap(257, after_ms=1000)

            # Confirm target list & question(s) until naval_battle fires
            for _ in range(12):
                if hook_hits("naval_battle") > h_nb:
                    break
                cur = snap()
                if cur["menu"]["count"] in (1, 2):
                    tap(257, after_ms=800)
                else:
                    page.wait_for_timeout(450)
            assert wait_js(f"window.__DOS__.observer.hookHits('naval_battle') > {h_nb}", 20), "naval_battle not entered"
            page.wait_for_timeout(700)

            # Advance prelude quotes until battle_round
            for _ in range(20):
                if hook_hits("battle_round") > h_br:
                    break
                tap(257, after_ms=800)
            assert wait_js(f"window.__DOS__.observer.hookHits('battle_round') > {h_br}", 15), "battle_round not entered"

            # Wait for battle command menu (record 50, 8 items)
            assert wait_js("window.__REMASTER__.getSnapshot().menu.count === 8 && window.__REMASTER__.getSnapshot().scene === 'battle'", 25), "battle cmd menu missing"
            page.wait_for_timeout(700)

            s_btl = snap()
            b = s_btl["battle"]
            print("Battle cmd:", s_btl["scene"], "covered:", s_btl["covered"],
                  "fleets:", b and [(f["isEnemy"], f["aliveCount"], f["totalCrew"]) for f in b["fleets"]],
                  "cellFlags:", b and len(b["cellFlags"]),
                  "lost:", s_btl["lost"], flush=True)

            # 5. Capture isometric battle command menu & split
            page.screenshot(path=os.path.join(OUT, "33_battle_iso_cmd.png"))
            print("saved 33_battle_iso_cmd.png", flush=True)
            page.evaluate("() => window.__REMASTER__.setViewMode('split')")
            page.wait_for_timeout(500)
            page.screenshot(path=os.path.join(OUT, "35_battle_iso_split.png"))
            print("saved 35_battle_iso_split.png", flush=True)
            page.evaluate("() => window.__REMASTER__.setViewMode('remaster')")
            page.wait_for_timeout(350)

            # 6. Enter 移動 (index 0) -> show emerald reachable move hexes!
            tap(257, after_ms=1400)
            wait_js("window.__REMASTER__.getSnapshot().battle && window.__REMASTER__.getSnapshot().battle.selectingGrid", 8)
            page.wait_for_timeout(700)
            s_mv = snap()
            mv_hist = {}
            for cf in (s_mv["battle"]["cellFlags"] if s_mv["battle"] else []):
                mv_hist[hex(cf["flag"])] = mv_hist.get(hex(cf["flag"]), 0) + 1
            print("Battle move hex:", s_mv["scene"], "covered:", s_mv["covered"],
                  "menuOpen:", s_mv["menu"]["open"],
                  "selectingGrid:", s_mv["battle"] and s_mv["battle"]["selectingGrid"],
                  "cellFlags:", s_mv["battle"] and len(s_mv["battle"]["cellFlags"]),
                  "hist:", mv_hist,
                  "prompt:", s_mv["battle"] and s_mv["battle"]["promptText"],
                  "lost:", s_mv["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "34_battle_iso_move_hex.png"))
            print("saved 34_battle_iso_move_hex.png", flush=True)

            browser.close()
    finally:
        if proc:
            proc.terminate()

    print(f"CONSOLE_ERRORS: {len(errors)} {errors}", flush=True)


if __name__ == "__main__":
    main()
