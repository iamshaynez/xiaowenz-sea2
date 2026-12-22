#!/usr/bin/env python3
"""
Live Playwright verification & preview capture for the dual-resolution remaster (/remaster/).
Saves crisp 1280x720 screenshots in out/remaster_preview/:
  01_title_remaster.png         Title screen (640x360 WebGL + 1280x720 Fusion Pixel UI)
  02_title_split.png            Title screen side-by-side split comparison
  03_fallback_new_game.png      Profile card / new game seamless DOS 640x400 fallback
  04_lisbon_story_hd.png        Opening story dialogue with HD transparent cutout portrait
  05_lisbon_story_dos.png       Same story dialogue toggled to DOS original portrait
  06_inn_remaster.png           New Inn (旅店) facility remaster view + Fusion Pixel menu
  07_inn_split.png              New Inn facility split comparison (remaster vs 1994 DOS)
  08_town_fallback.png          Port town walking seamless DOS fallback view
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
            print("remaster kernel ready", flush=True)

            def tap(code: int, hold_ms: int = 80, after_ms: int = 220) -> None:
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

            # 1. Pass OPEN.EXE logo/opening with ESC (safer than Enter so we never accidentally pick a menu item!)
            page.wait_for_timeout(5000)
            for i in range(18):
                if page.evaluate("() => Boolean(window.__DOS__.observer && window.__DOS__.observer.armed)"):
                    break
                tap(256, after_ms=1100)
            if not wait_js("window.__DOS__.observer && window.__DOS__.observer.armed", 35):
                pshot("debug_not_armed.png")
                print("FAILED: observer not armed", page.evaluate("() => ({seg: window.__DOS__.observer?.seg, exeBase: window.__DOS__.observer?.exeBase})"))
                return 1
            print("observer armed!", flush=True)

            page.evaluate(DosSession.JS_MEM)
            exe_base = page.evaluate("() => window.__DOS__.observer.exeBase")
            dgroup_phys = ((exe_base + 0x3815) << 4)

            def qa_teleport(tx: int, ty: int) -> None:
                sx, sy = max(0, min(96 - 20, tx - 10)), max(0, min(96 - 16, ty - 8))
                px, py = tx - sx, ty - sy
                data = list(struct.pack("<HHHH", sx, sy, px, py))
                page.evaluate("(a) => window.__mem.write(a[0], a[1])", [dgroup_phys + 0xCB4, data])
                page.wait_for_timeout(350)

            # 2. Wait briefly for Title menu directly; only type password if not yet at Title!
            if not wait_js("window.__REMASTER__.getSnapshot().scene === 'title' && window.__REMASTER__.getSnapshot().menu.open", 6):
                wait_js("window.__DOS__.observer.hookHits('wait_input') > 0", 30)
                if get_snap()["scene"] != "title":
                    page.wait_for_timeout(600)
                    for ch in "12345":
                        tap(ord(ch), after_ms=260)
                    tap(257, after_ms=1400)
            if not wait_js("window.__REMASTER__.getSnapshot().scene === 'title' && window.__REMASTER__.getSnapshot().menu.open", 25):
                pshot("debug_pre_title.png")
                print("FAILED title:", get_snap())
                return 1
            page.wait_for_timeout(700)
            ts = get_snap()
            print("TITLE:", ts["scene"], "covered:", ts["covered"], "reason:", ts["fallbackReason"],
                  "menu:", ts["menu"]["items"], "cursor:", ts["menu"]["cursor"], "lost:", ts["lost"], flush=True)
            pshot("01_title_remaster.png")

            page.evaluate("() => window.__REMASTER__.setViewMode('split')")
            page.wait_for_timeout(450)
            pshot("02_title_split.png")
            page.evaluate("() => window.__REMASTER__.setViewMode('remaster')")
            page.wait_for_timeout(250)

            # 3. Start New Game (driver.py:to_lisbon exact key flow)
            def wait_at_menu(prev_hits: int, timeout_s: float = 20.0) -> None:
                wait_js(f"window.__DOS__.observer.hookHits('wait_input') > {prev_hits} || window.__REMASTER__.getSnapshot().waitState.atMenu", timeout_s)
                page.wait_for_timeout(450)

            tap(264, after_ms=350)  # Down to 開始新航海
            h = page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            tap(257, after_ms=900)  # Enter -> character select
            wait_at_menu(h)
            page.wait_for_timeout(800)
            ns = get_snap()
            print("NEW_GAME fallback:", ns["scene"], "covered:", ns["covered"], "reason:", ns["fallbackReason"], flush=True)
            pshot("03_fallback_new_game.png")

            # Joao profile -> Enter -> profile 是 -> name entry -> Left, Left, Enter (結束) -> 是 -> prologue
            h = page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            tap(257, after_ms=800)  # pick Joao
            wait_at_menu(h)
            h = page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            tap(257, after_ms=800)  # confirm profile 是
            wait_at_menu(h)
            # Name entry: grid starts at 1畫, 結束 is 2 cells left
            tap(263, after_ms=450)  # Left
            tap(263, after_ms=450)  # Left
            tap(257, after_ms=900)  # Enter on 結束
            page.wait_for_timeout(800)
            tap(257, after_ms=900)  # Enter on 是 -> prologue

            # Advance prologue until port town
            for _ in range(36):
                cur = get_snap()
                if cur["scene"] == "port" and cur["waitState"]["townFree"]:
                    break
                tap(257, after_ms=850)
            wait_js("window.__REMASTER__.getSnapshot().scene === 'port'", 25)
            page.wait_for_timeout(1200)
            # Dismiss any opening step event in town
            tap(264, after_ms=1000)
            for _ in range(10):
                cur = get_snap()
                if cur["scene"] == "port" and cur["waitState"]["townFree"]:
                    break
                tap(257, after_ms=850)
            page.wait_for_timeout(1000)
            ps = get_snap()
            print("PORT fallback:", ps["scene"], "covered:", ps["covered"], "hud:", ps["hud"], "lost:", ps["lost"], flush=True)
            pshot("08_town_fallback.png")

            # 4. Step into Lisbon Market (door 0) -> opening story dialogue with portrait!
            mx, my = LISBON_DOORS[0]
            print("Market door:", (mx, my), flush=True)
            qa_teleport(mx, my + 1)
            tap(265, after_ms=1800)
            wait_js("window.__REMASTER__.getSnapshot().scene === 'story' || window.__REMASTER__.getSnapshot().scene === 'market'", 15)
            # Advance up to 5 times if the opening cutscene hasn't shown text/portrait yet
            for _ in range(5):
                ss0 = get_snap()
                if ss0["dialogue"]["lines"] and (ss0["portraits"]["left"] or ss0["portraits"]["right"]):
                    break
                if ss0["dialogue"]["lines"]:
                    page.wait_for_timeout(400)
                    break
                page.wait_for_timeout(600)
                tap(257, after_ms=900)
            ss = get_snap()
            print("STORY/MKT:", ss["scene"], "covered:", ss["covered"], "reason:", ss["fallbackReason"],
                  "portraits:", ss["portraits"], "dialogue:", ss["dialogue"], "lost:", ss["lost"], flush=True)
            pshot("04_lisbon_story_hd.png")

            page.evaluate("() => window.__REMASTER__.setPortraitMode('dos')")
            page.wait_for_timeout(450)
            pshot("05_lisbon_story_dos.png")
            page.evaluate("() => window.__REMASTER__.setPortraitMode('hd')")

            # Also dump recent story text/glyph coords to verify bounds if empty
            if not ss["dialogue"]["lines"] or not (ss["portraits"]["left"] or ss["portraits"]["right"]):
                dbg = page.evaluate("""() => {
                    const ev = window.__DOS__.observer.events.slice(-60);
                    return ev.filter(e => e.kind === 'text' || e.kind === 'glyph' || e.hook === 'draw_portrait' || e.hook === 'story_text_clear')
                        .slice(-20)
                        .map(e => ({k: e.kind, h: e.hook, x: e.x, y: e.y, t: e.text || e.chr, p: e.portraitId, r: e.regs?.bx}));
                }""")
                print("STORY_EVENTS_DBG:", dbg, flush=True)

            # Leave story/market
            for _ in range(18):
                cur = get_snap()
                if cur["scene"] == "port" and cur["waitState"]["townFree"]:
                    break
                tap(257 if cur["scene"] == "story" else 256, after_ms=700)
            page.wait_for_timeout(800)

            # 5. Step into Lisbon Inn (door 4) -> showcases brand new inn_640x360.png + Fusion Pixel menu!
            ix, iy = LISBON_DOORS[4]
            print("Inn door:", (ix, iy), flush=True)
            qa_teleport(ix, iy + 1)
            tap(265, after_ms=1800)
            for _ in range(18):
                cur = get_snap()
                if cur["scene"] == "inn" and cur["menu"]["open"]:
                    break
                if cur["scene"] == "story":
                    tap(257, after_ms=800)
                else:
                    page.wait_for_timeout(300)
            page.wait_for_timeout(900)
            isnap = get_snap()
            print("INN:", isnap["scene"], "covered:", isnap["covered"], "reason:", isnap["fallbackReason"],
                  "backdrop:", isnap["backdropKey"], "menu:", isnap["menu"], "dialogue:", isnap["dialogue"], "lost:", isnap["lost"], flush=True)
            pshot("06_inn_remaster.png")

            page.evaluate("() => window.__REMASTER__.setViewMode('split')")
            page.wait_for_timeout(450)
            pshot("07_inn_split.png")

            # Also test clicking into another scene / final hook stats
            stats = page.evaluate("""() => {
                const o = window.__DOS__.observer;
                const names = ['draw_graphic', 'draw_portrait', 'window_draw', 'window_pop', 'text_window_init', 'story_text_clear', 'play_music', 'facility_enter', 'story_lookup', 'story_eval'];
                return { lost: o.lost, rearm: o.rearm, hits: Object.fromEntries(names.map(n => [n, o.hookHits(n)])) };
            }""")
            print("HOOK_STATS:", stats, flush=True)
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
