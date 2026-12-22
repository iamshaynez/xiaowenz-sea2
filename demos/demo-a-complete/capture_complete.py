#!/usr/bin/env python3
"""Capture all 6 screens of Plan A Complete Demo with Playwright Chromium (0 errors check)."""
import functools
import http.server
import os
import socketserver
import threading
from playwright.sync_api import sync_playwright

DEMOS_DIR = "/Volumes/XW2TB/Development/xiaowenz-sea2/demos"
OUT_DIR = "/Volumes/XW2TB/Development/xiaowenz-sea2/out/demos/plan_a_complete"
os.makedirs(OUT_DIR, exist_ok=True)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    handler = functools.partial(Quiet, directory=DEMOS_DIR)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    shots = [
        ("demo-a-complete/index.html?scene=harbor&mood=day", "01_harbor_day.png"),
        ("demo-a-complete/index.html?scene=harbor&mood=night", "01b_harbor_night.png"),
        ("demo-a-complete/index.html?scene=tavern&mood=day", "02_tavern_dialogue.png"),
        ("demo-a-complete/index.html?scene=market&mood=day", "03_market_trade.png"),
        ("demo-a-complete/index.html?scene=ocean&mood=day", "04_ocean_voyage.png"),
        ("demo-a-complete/index.html?scene=battle&mood=day&fx=1", "05_naval_battle.png"),
    ]

    with sync_playwright() as p:
        b = p.chromium.launch(
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
            ]
        )
        for route, name in shots:
            errs = []
            page = b.new_page(viewport={"width": 1280, "height": 720})
            page.on("console", lambda m, e=errs: e.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
            page.on("pageerror", lambda ex, e=errs: e.append(f"pageerror: {ex}"))
            page.goto(f"http://127.0.0.1:{port}/{route}")
            page.wait_for_function("window.__READY__ === true", timeout=20000)
            page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
            page.screenshot(path=os.path.join(OUT_DIR, name))
            page.close()
            print(f"Captured {name} | errors={len(errs)}", errs if errs else "")
        b.close()
    httpd.shutdown()


if __name__ == "__main__":
    main()
