#!/usr/bin/env python3
"""
End-to-end Playwright verification & preview capture for:
  1. Three.js HD-2D Lisbon perspective city with 8 hand-crafted NB3 buildings
  2. Zero-risk BFS Auto-Walk Quick-Nav (real Arrow keys -> minimap golden route -> arrival)
  3. Full-Screen Read-Only Info Drawer (Tab): Fleet / Party / Port Economy

Outputs in out/remaster_preview/:
  13_lisbon_hd2d_harbor.png       HD-2D Lisbon harbor with NB3 buildings + Quick-Nav + minimap
  14_lisbon_hd2d_split.png        Side-by-side HD-2D Lisbon vs 1994 DOS
  15_lisbon_autowalk_route.png    Mid-Auto-Walk toward Market/Inn showing golden dotted route
  16_info_drawer_party_port.png   Full-screen Read-Only Info Drawer (Lisbon economy + Quick-Nav)
  17_info_drawer_fleet_slot6.png  Factory Save Slot 6 (Kochi): 2 live ships read from DGROUP
  18_info_drawer_party_slot6.png  Factory Save Slot 6 (Kochi): 7 live party members
"""
from __future__ import annotations

import os
import subprocess
import sys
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


def boot_to_title(page) -> None:
    def tap(code: int, hold_ms: int = 85, after_ms: int = 240) -> None:
        page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, true)", code)
        page.wait_for_timeout(hold_ms)
        page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, false)", code)
        if after_ms:
            page.wait_for_timeout(after_ms)

    def wait_js(expr: str, timeout_s: float = 35.0) -> bool:
        t0 = time.time()
        while time.time() - t0 < timeout_s:
            if page.evaluate(f"() => Boolean({expr})"):
                return True
            page.wait_for_timeout(180)
        return False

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


def run_session_a(pw, errors: list[str]) -> None:
    print("=== Session A: Lisbon HD-2D + Auto-Walk + Info Drawer ===", flush=True)
    browser = pw.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.on("pageerror", lambda e: errors.append(f"[A pageerror] {e}"))
    page.on("console", lambda m: errors.append(f"[A {m.type}] {m.text}") if m.type == "error" else None)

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

    boot_to_title(page)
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
    print("HD-2D Lisbon arrival:", s0["scene"], "covered:", s0["covered"], "pos:", (s0["town"]["playerX"], s0["town"]["playerY"]),
          "eco:", s0["economy"], "party:", len(s0["party"]), "lost:", s0["lost"], flush=True)
    page.screenshot(path=os.path.join(OUT, "13_lisbon_hd2d_harbor.png"))
    print("saved 13_lisbon_hd2d_harbor.png", flush=True)

    page.evaluate("() => window.__REMASTER__.setViewMode('split')")
    page.wait_for_timeout(500)
    page.screenshot(path=os.path.join(OUT, "14_lisbon_hd2d_split.png"))
    print("saved 14_lisbon_hd2d_split.png", flush=True)
    page.evaluate("() => window.__REMASTER__.setViewMode('remaster')")
    page.wait_for_timeout(300)

    # Trigger Auto-Walk to 市集 (doorId 0) and capture mid-route!
    start_pos = (s0["town"]["playerX"], s0["town"]["playerY"])
    started = page.evaluate("() => window.__REMASTER__.navigateToDoor(0)")
    print("Auto-Walk started to Market (0):", started, flush=True)
    page.wait_for_timeout(2600)
    mid = snap()
    route = page.evaluate("() => window.__REMASTER__.getAutoWalkRoute()")
    mid_pos = (mid["town"]["playerX"], mid["town"]["playerY"]) if mid["town"] else None
    print("Auto-Walk mid:", start_pos, "->", mid_pos, "remaining:", len(route["path"]) if route else 0, "lost:", mid["lost"], flush=True)
    page.screenshot(path=os.path.join(OUT, "15_lisbon_autowalk_route.png"))
    print("saved 15_lisbon_autowalk_route.png", flush=True)

    # Cancel Auto-Walk and open full-screen Info Drawer (港口・導覽) via Tab
    page.evaluate("() => window.__REMASTER__.cancelAutoWalk()")
    page.wait_for_timeout(300)
    page.evaluate("() => window.__REMASTER__.toggleDrawer('port')")
    page.wait_for_timeout(500)
    page.screenshot(path=os.path.join(OUT, "16_info_drawer_party_port.png"))
    print("saved 16_info_drawer_party_port.png", flush=True)
    browser.close()


def run_session_b(pw, errors: list[str]) -> None:
    print("=== Session B: Factory Save Slot 6 (Kochi multi-ship fleet & 7 party members) ===", flush=True)
    browser = pw.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.on("pageerror", lambda e: errors.append(f"[B pageerror] {e}"))
    page.on("console", lambda m: errors.append(f"[B {m.type}] {m.text}") if m.type == "error" else None)

    def tap(code: int, hold_ms: int = 85, after_ms: int = 240) -> None:
        page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, true)", code)
        page.wait_for_timeout(hold_ms)
        page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c, false)", code)
        if after_ms:
            page.wait_for_timeout(after_ms)

    def wait_js(expr: str, timeout_s: float = 30.0) -> bool:
        t0 = time.time()
        while time.time() - t0 < timeout_s:
            if page.evaluate(f"() => Boolean({expr})"):
                return True
            page.wait_for_timeout(160)
        return False

    boot_to_title(page)
    # 繼續航海進度 (cursor 0) -> slot list -> press Down 6 times to slot 6 -> Enter -> 是
    tap(257, after_ms=1000)
    wait_js("window.__REMASTER__.getSnapshot().scene === 'slot_select'", 15)
    page.wait_for_timeout(600)
    for _ in range(6):
        tap(264, after_ms=180)
    tap(257, after_ms=900)
    tap(257, after_ms=1500)
    wait_js("window.__REMASTER__.getSnapshot().hud.portIndex === 82", 25)
    page.wait_for_timeout(1000)

    s = page.evaluate("() => window.__REMASTER__.getSnapshot()")
    print("Slot 6 loaded:", s["scene"], "port:", s["hud"]["portIndex"], s["hud"]["portName"],
          "gold:", s["hud"]["money"], "fleet:", len(s["fleet"]), "party:", len(s["party"]),
          "eco:", s["economy"], "lost:", s["lost"], flush=True)
    for sh in s["fleet"]:
        print("  ship:", sh, flush=True)
    print("  party names:", [m["name"] for m in s["party"]], flush=True)

    page.evaluate("() => window.__REMASTER__.toggleDrawer('fleet')")
    page.wait_for_timeout(500)
    page.screenshot(path=os.path.join(OUT, "17_info_drawer_fleet_slot6.png"))
    print("saved 17_info_drawer_fleet_slot6.png", flush=True)

    page.evaluate("() => window.__REMASTER__.setDrawerTab('party')")
    page.wait_for_timeout(500)
    page.screenshot(path=os.path.join(OUT, "18_info_drawer_party_slot6.png"))
    print("saved 18_info_drawer_party_slot6.png", flush=True)
    browser.close()


def main() -> int:
    os.makedirs(OUT, exist_ok=True)
    errors: list[str] = []
    proc = ensure_vite()
    try:
        with sync_playwright() as pw:
            run_session_a(pw, errors)
            run_session_b(pw, errors)
    finally:
        if proc is not None:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except Exception:
                proc.kill()
    print("CONSOLE_ERRORS:", len(errors), errors[:5], flush=True)
    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
