#!/usr/bin/env python3
"""Post-process Nano Banana 3 art-gap batches into game/public/assets/renaissance/ WITHOUT touching
existing WebPs, without deleting unrelated PNGs, and without overwriting out/nb3_raw masters.

Supports:
  - C1 / C2 scene POM bundles (33 keys: story_ev_01..27, story_g_57/58/59/61/63/64):
      exact integer-ratio 16:9 center crop -> local Depth-Anything-V2-Small depth & normal maps ->
      _color.webp 1280x720 RGB q84, _depth.webp 640x360 L q90, _normal.webp 640x360 RGB q85 (method=6).
  - O1 optional ship card transparent sprites (shipcard_00..24):
      single-image #FF00FF chroma-key cutout + tiny-island despeckle -> corner-alpha verified ->
      RGBA WebP max 512px q88 alpha_quality=95 into portraits/shipcard_XX.webp.

Usage:
  python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/c1_event_cg/manifest.json --dry-run
  python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/c1_event_cg/manifest.json
  python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/o1_ship_cards/manifest.json --batch o1

Manifest format (write/append after each successful NB3 call so 429/503 resumes are lossless):
  {
    "batch": "c1_event_cg",
    "items": {
      "story_ev_01": "/absolute/path/to/out/nb3_raw/c1_event_cg/story_ev_01.png",
      ...
    }
  }
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from collections import Counter

import numpy as np
from PIL import Image, features
from scipy import ndimage

ROOT = os.environ.get("UW2_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "tools", "pixel_prep"))
import prepare_renaissance_assets as pra  # noqa: E402

MASTER_BASE = os.path.join(ROOT, "out", "nb3_masters", "art_gaps")
SCENES_DIR = os.path.join(ROOT, "game", "public", "assets", "renaissance", "scenes")
PORTRAITS_DIR = os.path.join(ROOT, "game", "public", "assets", "renaissance", "portraits")


def crop_exact_16x9(im: Image.Image) -> Image.Image:
    w, h = im.size
    k = min(w // 16, h // 9)
    if k < 16:
        raise ValueError(f"image too small for 16:9 crop: {w}x{h}")
    tw, th = 16 * k, 9 * k
    x0, y0 = (w - tw) // 2, (h - th) // 2
    return im.crop((x0, y0, x0 + tw, y0 + th))


def verify_webp(path: str, expect_size: tuple[int, int], expect_mode: str | None = None) -> None:
    with Image.open(path) as im:
        im.load()
        if im.format != "WEBP" or im.size != expect_size:
            raise RuntimeError(f"WebP verify failed {path}: format={im.format} size={im.size} expected={expect_size}")
        if expect_mode and im.mode != expect_mode:
            raise RuntimeError(f"WebP mode mismatch {path}: {im.mode} != {expect_mode}")


def process_scene_item(key: str, raw_png: str) -> list[str]:
    if not os.path.isfile(raw_png):
        raise FileNotFoundError(f"missing raw NB3 PNG for {key}: {raw_png}")
    if key == "story_g_60" or "koei" in key.lower():
        raise ValueError(f"forbidden key (KOEI logo or invalid): {key}")
    os.makedirs(MASTER_BASE, exist_ok=True)
    os.makedirs(os.path.join(MASTER_BASE, "png_backup"), exist_ok=True)
    master_16x9 = os.path.join(MASTER_BASE, f"{key}_src_16x9.png")
    im = Image.open(raw_png).convert("RGB")
    cropped = crop_exact_16x9(im)
    cropped.save(master_16x9)

    # Reuse repo's Depth-Anything-V2 + Sobel/bilateral normal generator; it writes 3 PNGs into SCENES_DIR.
    pra.process_color_depth_normal(SCENES_DIR, key, master_16x9, label="scene")

    color_png = os.path.join(SCENES_DIR, f"{key}_color.png")
    depth_png = os.path.join(SCENES_DIR, f"{key}_depth.png")
    normal_png = os.path.join(SCENES_DIR, f"{key}_normal.png")
    backup_dir = os.path.join(MASTER_BASE, "png_backup")
    os.makedirs(backup_dir, exist_ok=True)

    color_webp = os.path.join(SCENES_DIR, f"{key}_color.webp")
    depth_webp = os.path.join(SCENES_DIR, f"{key}_depth.webp")
    normal_webp = os.path.join(SCENES_DIR, f"{key}_normal.webp")

    # _color.webp resized directly from the exact 16:9 master PNG for maximum sharpness
    cropped.resize((1280, 720), Image.Resampling.LANCZOS).save(color_webp, "WEBP", quality=84, method=6)
    Image.open(depth_png).convert("L").resize((640, 360), Image.Resampling.LANCZOS).save(depth_webp, "WEBP", quality=90, method=6)
    Image.open(normal_png).convert("RGB").resize((640, 360), Image.Resampling.LANCZOS).save(normal_webp, "WEBP", quality=85, method=6)

    verify_webp(color_webp, (1280, 720), "RGB")
    # Lossy WebP grayscale decodes back as RGB in Pillow (same as existing title_depth.webp)
    verify_webp(depth_webp, (640, 360), None)
    verify_webp(normal_webp, (640, 360), "RGB")
    # Guard against black/blank color texture
    arr = np.array(Image.open(color_webp).convert("RGB"), dtype=np.float32)
    if float(arr.std()) < 8.0:
        raise RuntimeError(f"suspiciously flat/blank color image for {key} (std={arr.std():.2f})")

    # Back up all 3 PNG masters and verify before deleting ONLY this item's PNGs from public
    for p in (color_png, depth_png, normal_png):
        bp = os.path.join(backup_dir, os.path.basename(p))
        shutil.copy2(p, bp)
        if not (os.path.isfile(bp) and os.path.getsize(bp) > 100):
            raise RuntimeError(f"backup failed for {p}")
    for p in (color_png, depth_png, normal_png):
        os.remove(p)
    return [color_webp, depth_webp, normal_webp]


def process_ship_item(key: str, raw_png: str) -> str:
    if not os.path.isfile(raw_png):
        raise FileNotFoundError(f"missing raw ship PNG: {raw_png}")
    os.makedirs(MASTER_BASE, exist_ok=True)
    png_master = os.path.join(MASTER_BASE, f"{key}_cutout.png")
    pra.chroma_key_smooth(np.array(Image.open(raw_png).convert("RGB")), png_master, 512)

    im = Image.open(png_master).convert("RGBA")
    arr = np.array(im)
    alpha = arr[:, :, 3]
    # Remove tiny isolated specks (< 0.15% of main ship pixels) without touching rigging near ship body
    lbl, n = ndimage.label(alpha > 32)
    if n > 1:
        sizes = Counter(lbl.ravel())
        main_label, main_area = max(((k, v) for k, v in sizes.items() if k != 0), key=lambda kv: kv[1])
        for k, cnt in sizes.items():
            if k != 0 and k != main_label and cnt < max(24, main_area * 0.0015):
                arr[lbl == k, 3] = 0

    # Four corners must be (nearly) transparent -> proves #FF00FF background was truly removed
    corners = [int(arr[0, 0, 3]), int(arr[0, -1, 3]), int(arr[-1, 0, 3]), int(arr[-1, -1, 3])]
    if max(corners) > 16:
        raise RuntimeError(f"{key} corners not transparent {corners}; redraw on pure #FF00FF background")

    out = Image.fromarray(arr, mode="RGBA")
    out.save(png_master)
    webp = os.path.join(PORTRAITS_DIR, f"{key}.webp")
    out.save(webp, "WEBP", quality=88, alpha_quality=95, method=6)
    with Image.open(webp) as chk:
        chk.load()
        if chk.format != "WEBP" or chk.mode != "RGBA" or max(chk.size) > 512:
            raise RuntimeError(f"ship WebP verify failed: {webp} {chk.format} {chk.mode} {chk.size}")
    return webp


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True, help="JSON manifest with items {key: abs_raw_png_path}")
    ap.add_argument("--batch", choices=["scenes", "o1"], default="scenes")
    ap.add_argument("--dry-run", action="store_true", help="validate inputs & crop sizes only, touch nothing in public/")
    args = ap.parse_args()

    data = json.load(open(args.manifest, encoding="utf-8"))
    items = data["items"]
    if not items:
        raise SystemExit("manifest items is empty")
    if not args.dry_run and not features.check("webp"):
        raise SystemExit("Pillow lacks WebP support")

    ok, outputs = 0, []
    for key, path in items.items():
        if args.dry_run:
            im = Image.open(path).convert("RGB")
            c = crop_exact_16x9(im)
            print(f"[DRY OK] {key}: raw={im.size} -> 16:9 master={c.size} ({path})")
            ok += 1
            continue
        try:
            outs = process_scene_item(key, path) if args.batch == "scenes" else [process_ship_item(key, path)]
            outputs.extend(outs)
            ok += 1
            print(f"[OK] {key} -> {len(outs)} WebP file(s)", flush=True)
        except Exception as e:
            print(f"[FAIL] {key}: {e}", flush=True)
            raise

    # Verify zero stray PNG files in public asset root subdirectories
    stray = []
    for sub in ("scenes", "towns", "portraits", "sea", "duel"):
        d = os.path.join(ROOT, "game", "public", "assets", "renaissance", sub)
        stray.extend(os.path.join(d, f) for f in os.listdir(d) if f.endswith(".png"))
    if stray:
        raise RuntimeError(f"unexpected PNG files left in public assets: {stray}")

    print(f"Done: {ok}/{len(items)} items processed. public WebP files written/updated: {len(outputs)}")


if __name__ == "__main__":
    main()
