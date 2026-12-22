#!/usr/bin/env python3
"""The production build plays: `npm run build` makes dist/ with both entry pages, and the built kernel
page -- served by `vite preview` from dist/, not by the dev server -- boots the unmodified program,
reaches the town and opens its command menu.

    build_test.py [--skip-build] [--headed]

1. `npm run build` in game/ (skipped with --skip-build); dist/index.html (the old rewrite) and
   dist/kernel/index.html (the kernel page) must both exist.
2. Plain player page: http://127.0.0.1:4173/kernel/ without any query: boots (window.__DOS__.ready),
   frames are pumped, the screen is not blank, no page errors.
3. The same built page with ?observe=1&nosave=1, driven by tools/dos_re/bridge_driver.py: the
   password, the main menu, a new game with Joao, the town of Lisbon, F4 opens the command menu
   (6 items, only 功能 enabled), ESC closes it again.
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
GAME = os.path.join(ROOT, "game")
PREVIEW_PORT = 4173
BASE = f"http://127.0.0.1:{PREVIEW_PORT}/kernel/"


def run_build() -> bool:
    p = subprocess.run(["npm", "run", "build"], cwd=GAME, capture_output=True, text=True)
    out = (p.stdout + p.stderr).strip().splitlines()
    print("\n".join("   " + l for l in out[-14:]))
    return p.returncode == 0


def start_preview() -> subprocess.Popen:
    proc = subprocess.Popen(["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PREVIEW_PORT), "--strictPort"],
                            cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    t0 = time.time()
    while time.time() - t0 < 60:
        try:
            with urllib.request.urlopen(BASE, timeout=1) as r:
                if r.status == 200 and "原版内核" in r.read().decode("utf-8", "replace"):
                    return proc
        except Exception:
            time.sleep(0.5)
    proc.terminate()
    raise SystemExit("vite preview did not serve the kernel page")


def plain_page(pw, errors: list[str]) -> dict:
    """The built page as a player opens it: no observation, no tooling."""
    browser = pw.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 680})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
    page.goto(BASE, wait_until="load")
    page.wait_for_function("() => window.__DOS__ && window.__DOS__.ready", timeout=120000)
    page.wait_for_function("() => (window.__DOS__.frameCount || 0) > 120", timeout=60000)
    page.wait_for_timeout(8000)                                   # the launcher: sound driver, OPEN.EXE (password screen)
    # every 7th pixel: the KOEI logo alone is two colours on a sixth of the screen, the password/title art many more
    stats = page.evaluate("""() => { const img = window.__DOS__.image; const d = img.data; const hist = new Set(); let lit = 0, n = 0;
        for (let i = 0; i < d.length; i += 4 * 7) { n++; const v = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; if (d[i] + d[i + 1] + d[i + 2] > 24) lit++; hist.add(v); }
        return { frames: window.__DOS__.frameCount, colours: hist.size, lit: +(lit / n).toFixed(3), observer: !!window.__DOS__.observer }; }""")
    os.makedirs(os.path.join(ROOT, "out", "dos_ref"), exist_ok=True)
    page.locator("#screen").screenshot(path=os.path.join(ROOT, "out", "dos_ref", "build_plain_page.png"))
    browser.close()
    return stats


def main() -> int:
    args = sys.argv[1:]
    headed = "--headed" in args
    ok = True
    if "--skip-build" not in args:
        print("== npm run build", flush=True)
        ok &= run_build()
        if not ok:
            print("RESULT: FAIL (build)")
            return 1
    for rel in ("index.html", "kernel/index.html"):
        there = os.path.exists(os.path.join(GAME, "dist", rel))
        print(f"dist/{rel}: {'present' if there else 'MISSING'}")
        ok &= there
    html = open(os.path.join(GAME, "dist", "kernel", "index.html"), encoding="utf-8").read()
    rel_assets = all(not m.startswith("/") for m in re.findall(r'(?:src|href)="([^"]+)"', html))
    print("kernel page refers to its scripts by relative path:", rel_assets)
    ok &= rel_assets
    proc = start_preview()
    try:
        from playwright.sync_api import sync_playwright
        pw = sync_playwright().start()
        errors: list[str] = []
        stats = plain_page(pw, errors)
        print("plain page:", stats, "errors:", errors[:3])
        ok &= stats["frames"] > 120 and (stats["colours"] > 8 or stats["lit"] > 0.02) and not stats["observer"] and not errors
        pw.stop()
        from bridge_driver import BridgeDriver
        with BridgeDriver(headed=headed, query="&nosave=1", url=BASE) as d:
            d.boot_password()
            menu = d.text()
            print("main menu shows:", [l.strip() for l in menu.split("\n") if l[3:].strip()][:4])
            ok &= bool(d.find("繼續航海") or d.find("開始新航海"))
            d.to_lisbon()
            d.idle(1.0)
            ok &= d.town_free() and d.scene() == "port"
            print("in town:", d.scene(), d.scenes(), "position", d.pos())
            d.press("f4")
            ok &= d.wait_scene(lambda: d.state()["menu_count"] == 6, 10.0)
            st = d.state()
            print("F4 in town -> command menu:", st["menu_index"], "/", st["menu_count"], "disabled", hex(st["menu_disabled"]), "scene", d.scenes())
            ok &= st["menu_disabled"] == 0x1F and d.scenes()[:2] == ["command_menu", "port"]
            d.shots += 1
            d.s.shot("build_command_menu")
            d.press("esc")
            ok &= d.wait_scene(d.town_free, 10.0)
            errs = [c for c in d.s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
            print("console errors (driven page):", len(errs), errs[:2])
            ok &= not errs
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
