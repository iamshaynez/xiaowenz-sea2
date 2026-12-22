#!/usr/bin/env python3
"""Capture all three visual remake DEMOs over local HTTP with Playwright Chromium."""
import functools
import http.server
import os
import socketserver
import threading
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

DEMOS_DIR = "/Volumes/XW2TB/Development/xiaowenz-sea2/demos"
OUT_DIR = "/Volumes/XW2TB/Development/xiaowenz-sea2/out/demos"
os.makedirs(OUT_DIR, exist_ok=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def main():
    handler = functools.partial(QuietHandler, directory=DEMOS_DIR)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()

    targets = [
        ("demo-a-pixel-barista/index.html", "demo_a_pixel_barista_port.png"),
        ("demo-b-hd2d-port/index.html?mood=golden", "demo_b_hd2d_golden.png"),
        ("demo-b-hd2d-port/index.html?mood=day", "demo_b_hd2d_day.png"),
        ("demo-c-ocean-voyage/index.html", "demo_c_ocean_voyage.png"),
    ]

    all_errors = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
            ]
        )
        for route, out_name in targets:
            errs = []
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on(
                "console",
                lambda m, e=errs: e.append(f"console.{m.type}: {m.text}")
                if m.type == "error"
                else None,
            )
            page.on("pageerror", lambda ex, e=errs: e.append(f"pageerror: {ex}"))
            page.goto(f"http://127.0.0.1:{port}/{route}")
            page.wait_for_function("window.__READY__ === true", timeout=20000)
            # Wait 2 RAF frames so shader + HUD projections stabilize
            page.evaluate(
                "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
            )
            out_path = os.path.join(OUT_DIR, out_name)
            page.screenshot(path=out_path)
            page.close()
            all_errors[out_name] = errs
            print(f"Captured {out_name} | errors={len(errs)}", errs if errs else "")
        browser.close()
    httpd.shutdown()

    # Build 3-panel Demo A pipeline comparison sheet
    g_col = Image.open(os.path.join(OUT_DIR, "demo_a_greybox_color.png")).convert("RGB")
    g_wtr = Image.open(os.path.join(OUT_DIR, "demo_a_greybox_water.png")).convert("RGB")
    w_sdf = Image.open(os.path.join(DEMOS_DIR, "demo-a-pixel-barista/lisbon_water_mask_640x360.png")).convert("RGB")
    final_a = Image.open(os.path.join(DEMOS_DIR, "demo-a-pixel-barista/lisbon_pixel_640x360.png")).convert("RGB")

    pw, ph = 420, 236
    pad = 12
    sheet = Image.new("RGB", (pw * 3 + pad * 4, ph + 54), (20, 22, 30))
    draw = ImageDraw.Draw(sheet)
    panels = [
        (g_col.resize((pw, ph), Image.NEAREST), "1. Three.js 2:1 Orthographic Greybox (30°)"),
        (w_sdf.resize((pw, ph), Image.NEAREST), "2. Water SDF Mask (R=192 Ocean, G=Shore Dist)"),
        (final_a.resize((pw, ph), Image.NEAREST), "3. Pixel Barista Reforge (640x360 True Pixel)"),
    ]
    for i, (im, label) in enumerate(panels):
        x = pad + i * (pw + pad)
        sheet.paste(im, (x, 38))
        draw.rectangle([x - 1, 37, x + pw, 38 + ph], outline=(188, 152, 86))
        draw.text((x + 4, 14), label, fill=(242, 220, 162))
    sheet.save(os.path.join(OUT_DIR, "demo_a_pipeline.png"))
    print("Saved demo_a_pipeline.png")


if __name__ == "__main__":
    main()
