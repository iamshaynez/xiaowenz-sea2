#!/usr/bin/env python3
"""
Capture the true 3x2 Visual Comparison Matrix in out/showcase_preview/:
  - 11_sea_plan1_hd2d_pixel.png        / 12_sea_plan2_renaissance_oil.png        -> compare_01_sea.png
  - 13_town_plan1_hd2d_pixel.png       / 14_town_plan2_renaissance_oil.png       -> compare_02_lisbon_town.png
  - 15_tavern_plan1_hd2d_pixel.png     / 16_tavern_plan2_renaissance_oil.png     -> compare_03_tavern.png
"""
from __future__ import annotations

import os
import subprocess
import time
import urllib.request

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
GAME = os.path.join(ROOT, "game")
OUT = os.path.join(ROOT, "out", "showcase_preview")
URL = "http://127.0.0.1:5277/showcase/"


def is_ours() -> bool:
    try:
        with urllib.request.urlopen(URL, timeout=1) as r:
            return "3×2 同場景對比" in r.read().decode("utf-8", "replace")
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


def make_plate(left_path: str, right_path: str, out_path: str, title: str) -> None:
    l_img = Image.open(left_path).convert("RGB")
    r_img = Image.open(right_path).convert("RGB")
    w, h = l_img.size
    header_h = 46
    plate = Image.new("RGB", (w * 2 + 10, h + header_h), (18, 14, 20))
    draw = ImageDraw.Draw(plate)
    font = None
    for fp in (
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
    ):
        if os.path.exists(fp):
            try:
                font = ImageFont.truetype(fp, 22)
                break
            except Exception:
                continue
    if font is None:
        font = ImageFont.load_default()
    draw.rectangle([0, 0, plate.width, header_h], fill=(28, 22, 28))
    draw.text((22, 11), f"{title}  |  左：方案一 1080p 真 HD-2D 像素派", fill=(160, 212, 255), font=font)
    draw.text((w + 26, 11), "右：方案二 文藝復興高精手繪油畫 2.5D", fill=(248, 216, 144), font=font)
    draw.rectangle([w, header_h, w + 10, h + header_h], fill=(212, 174, 102))
    plate.paste(l_img, (0, header_h))
    plate.paste(r_img, (w + 10, header_h))
    plate.save(out_path)
    print(f"saved plate {os.path.basename(out_path)} ({plate.width}x{plate.height})", flush=True)


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    proc = ensure_vite()
    errors: list[str] = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
            page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
            page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)

            page.goto(URL, wait_until="load")
            page.wait_for_function("() => window.__SHOWCASE__ && window.__SHOWCASE__.isReady()", timeout=45000)
            page.wait_for_timeout(1000)

            shots = [
                ("11_sea_plan1_hd2d_pixel.png", "window.__SHOWCASE__.setScene('sea'); window.__SHOWCASE__.setStyle('plan1'); window.__SHOWCASE__.setLocation('kochi'); window.__SHOWCASE__.setTimeOfDay(0.12);"),
                ("12_sea_plan2_renaissance_oil.png", "window.__SHOWCASE__.setScene('sea'); window.__SHOWCASE__.setStyle('plan2'); window.__SHOWCASE__.setLocation('kochi'); window.__SHOWCASE__.setTimeOfDay(0.12);"),
                ("13_town_plan1_hd2d_pixel.png", "window.__SHOWCASE__.setScene('town'); window.__SHOWCASE__.setStyle('plan1'); window.__SHOWCASE__.setTimeOfDay(0.12);"),
                ("14_town_plan2_renaissance_oil.png", "window.__SHOWCASE__.setScene('town'); window.__SHOWCASE__.setStyle('plan2'); window.__SHOWCASE__.setTimeOfDay(0.12); window.__SHOWCASE__.setParallax(0.25, -0.15);"),
                ("15_tavern_plan1_hd2d_pixel.png", "window.__SHOWCASE__.setScene('tavern'); window.__SHOWCASE__.setStyle('plan1'); window.__SHOWCASE__.setTimeOfDay(0.12); window.__SHOWCASE__.setParallax(0.25, -0.15);"),
                ("16_tavern_plan2_renaissance_oil.png", "window.__SHOWCASE__.setScene('tavern'); window.__SHOWCASE__.setStyle('plan2'); window.__SHOWCASE__.setCompareSplit(1.0); window.__SHOWCASE__.setTimeOfDay(0.12); window.__SHOWCASE__.setParallax(0.25, -0.15);"),
            ]
            for fname, js in shots:
                page.evaluate(f"() => {{ {js} }}")
                page.wait_for_timeout(800)
                page.screenshot(path=os.path.join(OUT, fname))
                print(f"saved {fname}", flush=True)

            browser.close()
    finally:
        if proc:
            proc.terminate()

    make_plate(os.path.join(OUT, "11_sea_plan1_hd2d_pixel.png"), os.path.join(OUT, "12_sea_plan2_renaissance_oil.png"), os.path.join(OUT, "compare_01_sea.png"), "① 航海海洋（柯欽）")
    make_plate(os.path.join(OUT, "13_town_plan1_hd2d_pixel.png"), os.path.join(OUT, "14_town_plan2_renaissance_oil.png"), os.path.join(OUT, "compare_02_lisbon_town.png"), "② 里斯本城內")
    make_plate(os.path.join(OUT, "15_tavern_plan1_hd2d_pixel.png"), os.path.join(OUT, "16_tavern_plan2_renaissance_oil.png"), os.path.join(OUT, "compare_03_tavern.png"), "③ 酒館室內")
    print(f"CONSOLE_ERRORS: {len(errors)} {errors}", flush=True)


if __name__ == "__main__":
    main()
