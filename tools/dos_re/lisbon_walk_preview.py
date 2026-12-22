#!/usr/bin/env python3
"""
Live Playwright verification & preview capture for walking Captain João inside the
remastered 96x96 Lisbon city (/remaster/).
Saves crisp 1280x720 screenshots in out/remaster_preview/:
  09_lisbon_harbor_plaza.png    Harbor quay arrival (remastered Lisbon + HUD + F1-F4 rail + minimap)
  10_lisbon_split.png           Side-by-side split comparison (new Lisbon vs 1994 DOS town)
  11_lisbon_walk_streets.png    After walking with real Arrow keys past Market/Plaza
  12_lisbon_enter_inn.png       Seamless transition into Inn facility from remastered town
"""
from __future__ import annotations

import os
import struct
import subprocess
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dosbox_session import DosSession  # noqa: E402

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
GAME = os.path.join(ROOT, "game")
OUT = os.path.join(ROOT, "out/remaster_preview")
ZA = open(os.path.join(ROOT, "dos_game/Uncharted.Waters.2/sea2/ZA_DAT.DAT"), "rb").read()
LISBON_DOORS = [(ZA[2 * j], ZA[2 * j + 1]) for j in range(12)]
URL = "http://127.0.0.1:5277/remaster/"


def is_ours() -> bool:
    try:
        with urllib.request.urlopen(URL, timeout=1) as r:
            return "重製表現層" in r.read().decode("utf-8", "replace")
    except Exception:
        return False


def main() -> int:
    os.makedirs(OUT, exist_ok=True)
    errors: list[str] = []

    proc = None
    if not is_ours():
        proc = subprocess.Popen(
            ["npx", "vite", "--port", "5277", "--strictPort", "--host", "127.0.0.1"],
            cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        for _ in range(60):
            if is_ours():
                break
            time.sleep(0.5)
        else:
            proc.terminate()
            raise SystemExit("vite dev server did not start on 5277")

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
            page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)

            page.goto(URL + "?nosave=1", wait_until="load")
            page.wait_for_function("() => window.__DOS__ && window.__DOS__.ready", timeout=120000)

            def tap(code: int, hold_ms: int = 90, after_ms: int = 240) -> None:
                page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, true)", code)
                page.wait_for_timeout(hold_ms)
                page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, false)", code)
                if after_ms:
                    page.wait_for_timeout(after_ms)

            def get_snap() -> dict:
                return page.evaluate("() => window.__REMASTER__.getSnapshot()")

            def wait_js(expr: str, timeout_s: float = 40.0) -> bool:
                t0 = time.time()
                while time.time() - t0 < timeout_s:
                    if page.evaluate(f"() => Boolean({expr})"):
                        return True
                    page.wait_for_timeout(180)
                return False

            def pshot(name: str) -> None:
                page.screenshot(path=os.path.join(OUT, name))
                print(f"saved {name}", flush=True)

            # 1. Pass OPEN.EXE with ESC
            page.wait_for_timeout(5000)
            for _ in range(18):
                if page.evaluate("() => Boolean(window.__DOS__.observer && window.__DOS__.observer.armed)"):
                    break
                tap(256, after_ms=1100)
            page.wait_for_function("() => window.__DOS__.observer && window.__DOS__.observer.armed", timeout=35000)

            page.evaluate(DosSession.JS_MEM)
            exe_base = page.evaluate("() => window.__DOS__.observer.exeBase")
            dgroup_phys = ((exe_base + 0x3815) << 4)

            def qa_teleport(tx: int, ty: int) -> None:
                sx, sy = max(0, min(96 - 20, tx - 10)), max(0, min(96 - 16, ty - 8))
                px, py = tx - sx, ty - sy
                data = list(struct.pack("<HHHH", sx, sy, px, py))
                page.evaluate("(a) => window.__mem.write(a[0], a[1])", [dgroup_phys + 0xCB4, data])
                page.wait_for_timeout(450)

            # 2. Title -> New Game (João) -> Lisbon (exact timing verified in remaster_preview.py)
            def wait_at_menu(prev_hits: int, timeout_s: float = 20.0) -> None:
                wait_js(f"window.__DOS__.observer.hookHits('wait_input') > {prev_hits} || window.__REMASTER__.getSnapshot().waitState.atMenu", timeout_s)
                page.wait_for_timeout(450)

            if not wait_js("window.__REMASTER__.getSnapshot().scene === 'title' && window.__REMASTER__.getSnapshot().menu.open", 6):
                wait_js("window.__DOS__.observer.hookHits('wait_input') > 0", 30)
                if get_snap()["scene"] != "title":
                    page.wait_for_timeout(600)
                    for ch in "12345":
                        tap(ord(ch), after_ms=260)
                    tap(257, after_ms=1400)
            if not wait_js("window.__REMASTER__.getSnapshot().scene === 'title' && window.__REMASTER__.getSnapshot().menu.open", 25):
                pshot("debug_walk_pre_title.png")
                raise SystemExit(f"did not reach title: {get_snap()['scene']}")
            tap(264, after_ms=350)  # 開始新航海
            h = page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            tap(257, after_ms=900)  # Enter -> character select
            wait_at_menu(h)
            h = page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            tap(257, after_ms=800)  # João
            wait_at_menu(h)
            h = page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            tap(257, after_ms=800)  # 是
            wait_at_menu(h)
            tap(263, after_ms=450)  # Left
            tap(263, after_ms=450)  # Left
            tap(257, after_ms=900)  # 結束
            page.wait_for_timeout(800)
            tap(257, after_ms=900)  # 是

            for _ in range(36):
                cur = get_snap()
                if cur["scene"] == "port" and cur["waitState"]["townFree"]:
                    break
                tap(257, after_ms=850)
            if not wait_js("window.__REMASTER__.getSnapshot().scene === 'port' && window.__REMASTER__.getSnapshot().town !== null", 25):
                pshot("debug_walk_not_port.png")
                raise SystemExit(f"did not reach Lisbon port: {get_snap()}")
            page.wait_for_timeout(1200)
            tap(264, after_ms=1000)
            for _ in range(10):
                cur = get_snap()
                if cur["scene"] == "port" and cur["waitState"]["townFree"]:
                    break
                tap(257, after_ms=850)
            page.wait_for_timeout(1000)

            s0 = get_snap()
            print("LISBON ARRIVAL:", s0["scene"], "covered:", s0["covered"], "town:", s0["town"]["playerX"], s0["town"]["playerY"],
                  "npcs:", s0["town"]["npcs"], "nearDoor:", s0["town"]["nearDoor"], "lost:", s0["lost"], flush=True)
            pshot("09_lisbon_harbor_plaza.png")

            # Split comparison vs real 1994 DOS town
            page.evaluate("() => window.__REMASTER__.setViewMode('split')")
            page.wait_for_timeout(500)
            pshot("10_lisbon_split.png")
            page.evaluate("() => window.__REMASTER__.setViewMode('remaster')")
            page.wait_for_timeout(300)

            # Walk around Lisbon streets using real keyboard Arrow keys (confirm kernel actually moves João!)
            start_pos = (s0["town"]["playerX"], s0["town"]["playerY"])
            for key_code in [263, 263, 263, 263, 265, 265, 263, 263, 263, 263, 263, 263, 265, 265, 265, 265]:
                page.keyboard.down({263: "ArrowLeft", 265: "ArrowUp", 262: "ArrowRight", 264: "ArrowDown"}[key_code])
                page.wait_for_timeout(90)
                page.keyboard.up({263: "ArrowLeft", 265: "ArrowUp", 262: "ArrowRight", 264: "ArrowDown"}[key_code])
                page.wait_for_timeout(320)
            page.wait_for_timeout(600)
            s1 = get_snap()
            end_pos = (s1["town"]["playerX"], s1["town"]["playerY"])
            print(f"WALKED: {start_pos} -> {end_pos} (moved={start_pos != end_pos}) nearDoor={s1['town']['nearDoor']} lost={s1['lost']}", flush=True)
            pshot("11_lisbon_walk_streets.png")

            # Step into Inn door (36,46) -> confirm seamless remastered town -> facility transition
            ix, iy = LISBON_DOORS[4]
            qa_teleport(ix, iy + 1)
            tap(265, after_ms=1600)
            for _ in range(12):
                cur = get_snap()
                if cur["scene"] == "inn" and cur["menu"]["open"]:
                    break
                if cur["scene"] == "story":
                    tap(257, after_ms=700)
                else:
                    page.wait_for_timeout(300)
            page.wait_for_timeout(700)
            s2 = get_snap()
            print("ENTERED INN:", s2["scene"], "covered:", s2["covered"], "lost:", s2["lost"], flush=True)
            pshot("12_lisbon_enter_inn.png")

            # Press ESC to return cleanly to remastered Lisbon town
            tap(256, after_ms=1200)
            s3 = get_snap()
            print("RETURNED TO PORT:", s3["scene"], "covered:", s3["covered"], "lost:", s3["lost"], flush=True)
            print("CONSOLE_ERRORS:", len(errors), errors[:5], flush=True)
            browser.close()
    finally:
        if proc is not None:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except Exception:
                proc.kill()
    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
