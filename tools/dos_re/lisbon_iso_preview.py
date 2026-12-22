#!/usr/bin/env python3
"""
Playwright visual & functional QA for the pure 2:1 isometric hand-painted
pixel diorama of Lisbon (Route B: ZERO crude programmatic 3D blocks).

Outputs in out/remaster_preview/:
  25_lisbon_iso_harbor.png        Arrival at Lisbon Harbor (08:00 morning)
  26_lisbon_iso_market_plaza.png  Market plaza (45, 62): Market, Inn, Bank, well, stall, cypresses
  27_lisbon_iso_dusk.png          Dusk golden hour (slot 56, visual-only): Bayer twilight + lantern pools
  28_lisbon_iso_click_walk.png    Mid-click-to-walk showing gold isometric diamond & minimap route
  29_lisbon_iso_split.png         Side-by-side 45° isometric pixel Lisbon vs 1994 DOS original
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

            def wait_at_menu(prev_hits: int) -> None:
                wait_js(f"window.__DOS__.observer.hookHits('wait_input') > {prev_hits} || window.__REMASTER__.getSnapshot().waitState.atMenu", 20.0)
                page.wait_for_timeout(450)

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

            # New Game -> João -> Lisbon
            tap(264, after_ms=350)
            h = page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            tap(257, after_ms=900)
            wait_at_menu(h)
            h = page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            tap(257, after_ms=800)
            wait_at_menu(h)
            h = page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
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
            page.wait_for_timeout(1200)

            s0 = snap()
            print("Iso Lisbon arrival:", s0["scene"], "covered:", s0["covered"],
                  "pos:", (s0["town"]["playerX"], s0["town"]["playerY"]), "lost:", s0["lost"], flush=True)

            # 1. Default 45° hand-painted isometric arrival at Lisbon Harbor
            page.screenshot(path=os.path.join(OUT, "25_lisbon_iso_harbor.png"))
            print("saved 25_lisbon_iso_harbor.png", flush=True)

            # 2. Split-screen side-by-side vs 1994 DOS original
            page.evaluate("() => window.__REMASTER__.setViewMode('split')")
            page.wait_for_timeout(500)
            page.screenshot(path=os.path.join(OUT, "29_lisbon_iso_split.png"))
            print("saved 29_lisbon_iso_split.png", flush=True)
            page.evaluate("() => window.__REMASTER__.setViewMode('remaster')")
            page.wait_for_timeout(350)

            # 3. Walk to tile (45, 62) near Market plaza — capture mid-walk first
            page.evaluate("() => window.__REMASTER__.walkToTile(45, 62)")
            page.wait_for_timeout(2000)
            s_mid = snap()
            route = page.evaluate("() => window.__REMASTER__.getAutoWalkRoute()")
            print("Iso click-walk mid:", (s0["town"]["playerX"], s0["town"]["playerY"]),
                  "->", (s_mid["town"]["playerX"], s_mid["town"]["playerY"]),
                  "route:", route and (route["label"], len(route["path"])),
                  "lost:", s_mid["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "28_lisbon_iso_click_walk.png"))
            print("saved 28_lisbon_iso_click_walk.png", flush=True)

            # Wait for arrival at Market plaza
            for _ in range(30):
                r = page.evaluate("() => window.__REMASTER__.getAutoWalkRoute()")
                if not r:
                    break
                page.wait_for_timeout(400)
            page.wait_for_timeout(600)
            s_mkt = snap()
            print("Iso Market plaza:", (s_mkt["town"]["playerX"], s_mkt["town"]["playerY"]), "lost:", s_mkt["lost"], flush=True)
            page.screenshot(path=os.path.join(OUT, "26_lisbon_iso_market_plaza.png"))
            print("saved 26_lisbon_iso_market_plaza.png", flush=True)

            # 4. Dusk golden-hour (visual-only timeSlot 59 = ~19:40 rich twilight)
            page.evaluate("() => window.__REMASTER__.setPreviewTimeSlot(59)")
            page.wait_for_timeout(700)
            page.screenshot(path=os.path.join(OUT, "27_lisbon_iso_dusk.png"))
            print("saved 27_lisbon_iso_dusk.png", flush=True)

            browser.close()
    finally:
        if proc:
            proc.terminate()

    print(f"CONSOLE_ERRORS: {len(errors)} {errors}", flush=True)


if __name__ == "__main__":
    main()
