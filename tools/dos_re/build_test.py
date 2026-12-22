#!/usr/bin/env python3
"""Production build verification.

    python3 tools/dos_re/build_test.py [--skip-build] [--headed]

1. Runs `npm run build` in game/ (which runs `tsc --noEmit` over kernel/ + remaster/ and
   `vite build`). Requires dist/index.html, dist/remaster/index.html and dist/kernel/index.html.
2. Serves dist/ with `vite preview` on port 4173 (strictPort).
3. Remaster entry (built, from vite preview):
   - `/` (root) and `/remaster/` with `?nosave=1` auto-boot to the covered, verified 4-item title menu
     with zero page/console errors.
4. Bare kernel page (built):
   - `/kernel/` with no query params boots the unmodified DOS program (`window.__DOS__.ready`),
     pumps frames, renders a non-blank screen, has NO observer, and raises no errors.
   - `/kernel/` driven by BridgeDriver reaches Lisbon new-game town and opens the port F4 command
     menu (6 items, 委任/出航/靠港 disabled in port, scenes command_menu > port), then ESC returns.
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
BASE_ORIGIN = f"http://127.0.0.1:{PREVIEW_PORT}"
BASE_KERNEL = f"{BASE_ORIGIN}/kernel/"


def run_build() -> bool:
    p = subprocess.run(["npm", "run", "build"], cwd=GAME, capture_output=True, text=True)
    out = (p.stdout + p.stderr).strip().splitlines()
    print("\n".join("   " + l for l in out[-16:]), flush=True)
    return p.returncode == 0


def start_preview() -> subprocess.Popen:
    proc = subprocess.Popen(["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PREVIEW_PORT), "--strictPort"],
                            cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    t0 = time.time()
    while time.time() - t0 < 60:
        try:
            with urllib.request.urlopen(BASE_KERNEL, timeout=1) as r:
                if r.status == 200 and "原版内核" in r.read().decode("utf-8", "replace"):
                    return proc
        except Exception:
            time.sleep(0.5)
    proc.terminate()
    raise SystemExit("vite preview did not serve dist/ on port 4173")


def check_remaster_entry(pw, url: str, label: str) -> bool:
    browser = pw.chromium.launch(headless=True)
    try:
        ctx = browser.new_context(viewport={"width": 1280, "height": 720})
        page = ctx.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
        page.on("console", lambda m: errors.append(f"[console.error] {m.text}") if m.type == "error" else None)
        page.goto(url, wait_until="load")
        page.wait_for_function(
            "() => window.__REMASTER__ && window.__REMASTER__.isBootCompleted()"
            " && window.__REMASTER__.getSnapshot().scene === 'title'"
            " && window.__REMASTER__.getSnapshot().menu.open"
            " && window.__REMASTER__.getSnapshot().menu.verified",
            timeout=90_000,
        )
        page.wait_for_timeout(800)
        snap = page.evaluate("() => { const s = window.__REMASTER__.getSnapshot(); return {scene: s.scene, items: s.menu.items, covered: s.covered, title: document.title}; }")
        page.locator("#stage").screenshot(path=os.path.join(ROOT, "out", "dos_ref", f"build_{label}.png"))
        ok = (snap["scene"] == "title" and snap["covered"] and len(snap["items"]) == 4 and not errors)
        print(f"{label}: {snap} errors={errors[:3]} -> {'ok' if ok else 'FAIL'}", flush=True)
        return ok
    finally:
        browser.close()


def plain_kernel_page(pw, errors: list[str]) -> dict:
    browser = pw.chromium.launch(headless=True)
    try:
        ctx = browser.new_context(viewport={"width": 1440, "height": 680})
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
        page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.goto(BASE_KERNEL, wait_until="load")
        page.wait_for_function("() => window.__DOS__ && window.__DOS__.ready", timeout=120000)
        page.wait_for_function("() => (window.__DOS__.frameCount || 0) > 120", timeout=60000)
        page.wait_for_timeout(5000)
        stats = page.evaluate("""() => { const img = window.__DOS__.image; const d = img.data; const hist = new Set(); let lit = 0, n = 0;
            for (let i = 0; i < d.length; i += 4 * 7) { n++; const v = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; if (d[i] + d[i + 1] + d[i + 2] > 24) lit++; hist.add(v); }
            return { frames: window.__DOS__.frameCount, colours: hist.size, lit: +(lit / n).toFixed(3), observer: !!window.__DOS__.observer }; }""")
        page.locator("#screen").screenshot(path=os.path.join(ROOT, "out", "dos_ref", "build_plain_page.png"))
        return stats
    finally:
        browser.close()


def main() -> int:
    args = sys.argv[1:]
    headed = "--headed" in args
    ok = True
    os.makedirs(os.path.join(ROOT, "out", "dos_ref"), exist_ok=True)
    if "--skip-build" not in args:
        print("== npm run build", flush=True)
        ok &= run_build()
        if not ok:
            print("RESULT: FAIL (build)")
            return 1
    for rel in ("index.html", "remaster/index.html", "kernel/index.html"):
        there = os.path.exists(os.path.join(GAME, "dist", rel))
        print(f"dist/{rel}: {'present' if there else 'MISSING'}")
        ok &= there
    for rel in ("index.html", "remaster/index.html", "kernel/index.html"):
        html = open(os.path.join(GAME, "dist", rel), encoding="utf-8").read()
        rel_assets = all(not m.startswith("/") for m in re.findall(r'(?:src|href)="([^"]+)"', html))
        print(f"dist/{rel} uses relative script/style paths:", rel_assets)
        ok &= rel_assets
    if os.path.isdir(os.path.join(GAME, "dist", "showcase")):
        print("note: old dist/showcase directory present from a previous build (cleaned on fresh dist).")

    proc = start_preview()
    try:
        from playwright.sync_api import sync_playwright
        pw = sync_playwright().start()
        try:
            ok &= check_remaster_entry(pw, f"{BASE_ORIGIN}/?nosave=1", "remaster_root")
            ok &= check_remaster_entry(pw, f"{BASE_ORIGIN}/remaster/?nosave=1", "remaster_subpath")
            errs: list[str] = []
            stats = plain_kernel_page(pw, errs)
            print("plain kernel page:", stats, "errors:", errs[:3], flush=True)
            ok &= stats["frames"] > 120 and (stats["colours"] > 8 or stats["lit"] > 0.02) and not stats["observer"] and not errs
        finally:
            pw.stop()

        from bridge_driver import BridgeDriver
        with BridgeDriver(headed=headed, query="&nosave=1", url=BASE_KERNEL) as d:
            d.to_lisbon()
            d.idle(1.0)
            in_town = d.town_free() and d.scene() == "port"
            print("in Lisbon town after new game:", in_town, "scene:", d.scene(), d.scenes(), "pos:", d.pos(), flush=True)
            ok &= in_town
            d.press("f4")
            got_menu = d.wait_scene(lambda: d.state()["menu_count"] == 6, 10.0)
            st = d.state()
            port_disabled = (st["menu_disabled"] & 0x07) == 0x07
            print("F4 in town -> command menu:", st["menu_index"], "/", st["menu_count"], "disabled", hex(st["menu_disabled"]), "scenes", d.scenes(), flush=True)
            ok &= got_menu and port_disabled and d.scenes()[:2] == ["command_menu", "port"]
            d.s.shot("build_command_menu")
            d.press("esc")
            back_free = d.wait_scene(d.town_free, 10.0)
            ok &= back_free
            berrs = [c for c in d.s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
            print("console errors (driven kernel page):", len(berrs), berrs[:2], flush=True)
            ok &= not berrs
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
    print("RESULT:", "PASS" if ok else "FAIL", flush=True)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
