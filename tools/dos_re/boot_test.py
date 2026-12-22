#!/usr/bin/env python3
"""Boot the original game in the browser emulator (headless) and grab frames.

Usage: boot_test.py [seconds] [--keys KEY:wait,KEY:wait,...]

Starts a Vite dev server if nothing is listening on the port, opens the kernel
page, waits for DOSBox to boot and saves one screenshot per second to
out/dos_ref/ along with the emulator log.
"""
import os
import subprocess
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
GAME = os.path.join(ROOT, "game")
OUT = os.path.join(ROOT, "out/dos_ref")
PORT = 5277
URL = f"http://127.0.0.1:{PORT}/kernel/"


def ensure_server() -> subprocess.Popen | None:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/kernel/", timeout=1) as r:
            if "原版内核" in r.read().decode("utf-8", "replace"):
                return None  # our server is already up
        raise SystemExit(f"port {PORT} is used by another server; refusing to touch it")
    except urllib.error.URLError:
        pass
    proc = subprocess.Popen(
        ["npx", "vite", "--port", str(PORT), "--strictPort", "--host", "127.0.0.1"],
        cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/kernel/", timeout=1) as r:
                if "原版内核" in r.read().decode("utf-8", "replace"):
                    return proc
        except Exception:
            time.sleep(0.5)
    raise SystemExit("vite dev server did not start")


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    seconds = int(args[0]) if args else 12
    script = []
    for a in sys.argv[1:]:
        if a.startswith("--keys="):
            # "0x1c:1.5,0xc8:0.5" = press key, then wait seconds
            for part in a[len("--keys="):].split(","):
                k, w = part.split(":")
                script.append((int(k, 0), float(w)))

    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.startswith("boot_") or f == "boot_log.txt":
            os.remove(os.path.join(OUT, f))
    server = ensure_server()
    console: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 680})
            page.on("console", lambda m: console.append(f"[{m.type}] {m.text}"))
            page.on("pageerror", lambda e: console.append(f"[pageerror] {e}"))
            page.goto(URL, wait_until="load")
            page.wait_for_function("() => window.__DOS__ && window.__DOS__.ready", timeout=90000)
            print("emulator ready")
            for i in range(seconds):
                page.wait_for_timeout(1000)
                fc = page.evaluate("() => window.__DOS__.frameCount ?? -1")
                page.locator("#screen").screenshot(path=os.path.join(OUT, f"boot_{i:02d}.png"))
                print(f"t={i + 1}s frames={fc}")
            for code, wait in script:
                page.evaluate(f"() => window.__DOS__.press({code})")
                page.wait_for_timeout(int(wait * 1000))
                page.locator("#screen").screenshot(path=os.path.join(OUT, f"boot_key_{code:02x}_{int(wait * 1000)}.png"))
            text = page.evaluate("() => document.getElementById('log').textContent")
            browser.close()
    finally:
        if server is not None:
            server.terminate()
    with open(os.path.join(OUT, "boot_log.txt"), "w", encoding="utf-8") as f:
        f.write(text + "\n\n--- browser console ---\n" + "\n".join(console[-200:]))
    print("\n".join(text.splitlines()[-25:]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
