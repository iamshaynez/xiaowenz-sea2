#!/usr/bin/env python3
"""
Remaster zero-quota asset refinement pipeline:
1. Transparent bust cutouts for the 8 existing HD portraits (hd_kao_*.png -> cutout/hd_kao_*.png).
   Flood-fill is seeded ONLY from top/left/right edges (never bottom) so collars/torsos are preserved.
2. Side-by-side visual inspection sheet: out/remaster_preview/portraits_cutout_check.png
3. Optional post-processing for newly generated inn scene if a source path is passed via --inn <path>.
"""
from __future__ import annotations

import argparse
import os
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
PORTRAITS_DIR = os.path.join(ROOT, "game/public/assets/portraits")
CUTOUT_DIR = os.path.join(PORTRAITS_DIR, "cutout")
SCENES_DIR = os.path.join(ROOT, "game/public/assets/scenes")
PREVIEW_DIR = os.path.join(ROOT, "out/remaster_preview")

PORTRAIT_IDS = ["00", "01", "02", "04", "05", "06", "07", "10"]
OUTLINE_RGB = np.array([36, 29, 34], dtype=np.uint8)  # #241d22

# Per-portrait tuning (color distance threshold in weighted RGB space).
# Higher = more permissive background removal; tune after visual inspection.
THRESHOLDS: dict[str, float] = {
    "00": 48.0,
    "01": 34.0,
    "02": 48.0,
    "04": 44.0,
    "05": 48.0,
    "06": 48.0,
    "07": 48.0,
    "10": 48.0,
}


def cutout_portrait(rgb: np.ndarray, threshold: float = 48.0, extra_side_frac: float = 0.85,
                    protect_warm_hair: bool = False, clear_bottom_bg: bool = False) -> np.ndarray:
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)

    # Sample flat background color from top-left and top-right 8x8 corners
    corners = np.vstack([f[0:8, 0:8].reshape(-1, 3), f[0:8, w - 8:w].reshape(-1, 3)])
    bg_med = np.median(corners, axis=0)

    # Weighted RGB distance
    diff = f - bg_med[None, None, :]
    dist = np.sqrt(diff[:, :, 0] ** 2 * 1.0 + diff[:, :, 1] ** 2 * 1.2 + diff[:, :, 2] ** 2 * 1.0)
    max_ch = np.max(f, axis=2)

    # Candidate background pixels: close to corner median and not a dark ink outline
    cand = (dist <= threshold) & (max_ch >= 42.0)

    if protect_warm_hair:
        # Catalina (01): protect auburn/brown hair pixels where R > B + 20 and G > 35
        r, g, b = f[:, :, 0], f[:, :, 1], f[:, :, 2]
        warm_hair = (r > b + 20) & (g > 32)
        # Keep only clearly magenta-plum background (B closer to R than brown hair)
        bg_plum = (b > g + 14) & (r > g + 35)
        cand = (cand & (~warm_hair)) | ((dist <= threshold + 16.0) & bg_plum & (max_ch >= 42.0))

    # Seed mask: ONLY top row + left/right edges above extra_side_frac (never blindly bottom edge!)
    seed = np.zeros((h, w), dtype=bool)
    seed[0, :] = True
    side_lim = int(h * extra_side_frac)
    seed[:side_lim, 0] = True
    seed[:side_lim, w - 1] = True

    if clear_bottom_bg:
        # Pietro (04): green bg triangles sit behind shoulders near lower left/right edges
        r, g, b = f[:, :, 0], f[:, :, 1], f[:, :, 2]
        green_bg = (g > r + 4) & (g > b + 22) & (dist <= threshold * 1.25)
        seed[:, 0] |= green_bg[:, 0]
        seed[:, w - 1] |= green_bg[:, w - 1]
        cand = cand | green_bg

    lbl, _ = ndimage.label(cand)
    seed_labels = set(np.unique(lbl[seed]))
    seed_labels.discard(0)
    bg = np.isin(lbl, list(seed_labels))

    # Include 1px anti-aliased fringe pixels adjacent to background that lean close to bg_med
    fringe_band = ndimage.binary_dilation(bg, iterations=1) & (~bg)
    fringe_t = threshold * (1.18 if protect_warm_hair else 1.38)
    fringe = fringe_band & (dist <= fringe_t) & (max_ch >= 48.0)
    if protect_warm_hair:
        r, g, b = f[:, :, 0], f[:, :, 1], f[:, :, 2]
        fringe = fringe & (b > g + 10)
    bg = bg | fringe

    # Also drop tiny interior background pockets inside curls/ears if strongly matching bg_med
    if not protect_warm_hair:
        tiny_bg_lbl, _ = ndimage.label(cand & (~bg))
        tiny_sizes = np.bincount(tiny_bg_lbl.ravel())
        tiny_pockets = (tiny_sizes > 0) & (tiny_sizes <= 120)
        bg = bg | (tiny_pockets[tiny_bg_lbl] & (dist <= threshold * 0.72))

    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[:, :, :3] = rgb
    rgba[:, :, 3] = np.where(bg, 0, 255).astype(np.uint8)

    # Recolor remaining 1px outer silhouette halo pixels tinted toward bg_med to crisp #241d22
    outer_edge = ndimage.binary_dilation(bg, iterations=1) & (~bg)
    halo = outer_edge & (dist <= threshold * 1.65) & (max_ch >= 52.0)
    if protect_warm_hair:
        r, g, b = f[:, :, 0], f[:, :, 1], f[:, :, 2]
        halo = halo & (b > g + 12)
    rgba[halo, :3] = OUTLINE_RGB

    # Clean stray floating specks completely disconnected from the main bust
    op = rgba[:, :, 3] > 0
    op_lbl, _ = ndimage.label(op)
    sizes = np.bincount(op_lbl.ravel())
    if len(sizes) > 1:
        sizes[0] = 0
        keep_lbl = int(np.argmax(sizes))
        tiny = (op_lbl != keep_lbl) & (sizes[op_lbl] < 40)
        rgba[tiny, 3] = 0

    return rgba


def checkerboard(h: int, w: int, cell: int = 8) -> np.ndarray:
    yy = (np.arange(h)[:, None] // cell)
    xx = (np.arange(w)[None, :] // cell)
    pat = ((xx + yy) & 1).astype(np.uint8)
    c0 = np.array([110, 108, 118], dtype=np.uint8)
    c1 = np.array([154, 152, 162], dtype=np.uint8)
    return np.where(pat[:, :, None] == 0, c0, c1)


def composite(rgba: np.ndarray, bg_rgb: np.ndarray) -> np.ndarray:
    a = rgba[:, :, 3:4].astype(np.float32) / 255.0
    out = rgba[:, :, :3].astype(np.float32) * a + bg_rgb.astype(np.float32) * (1.0 - a)
    return np.clip(out, 0, 255).astype(np.uint8)


def process_portraits() -> None:
    os.makedirs(CUTOUT_DIR, exist_ok=True)
    os.makedirs(PREVIEW_DIR, exist_ok=True)

    pw, ph = 192, 240
    gap = 6
    cols = len(PORTRAIT_IDS)
    sheet_w = cols * pw + (cols + 1) * gap
    sheet_h = 3 * ph + 4 * gap + 22
    sheet = Image.new("RGB", (sheet_w, sheet_h), (24, 20, 26))
    draw = ImageDraw.Draw(sheet)

    chk = checkerboard(ph, pw, 8)
    parch = np.full((ph, pw, 3), [38, 30, 36], dtype=np.uint8)  # #261e24

    for idx, pid in enumerate(PORTRAIT_IDS):
        src = os.path.join(PORTRAITS_DIR, f"hd_kao_{pid}.png")
        dst = os.path.join(CUTOUT_DIR, f"hd_kao_{pid}.png")
        rgb = np.array(Image.open(src).convert("RGB"))
        rgba = cutout_portrait(
            rgb,
            THRESHOLDS.get(pid, 48.0),
            protect_warm_hair=(pid == "01"),
            clear_bottom_bg=(pid == "04"),
        )
        Image.fromarray(rgba).save(dst)

        alpha_pct = (rgba[:, :, 3] == 0).mean() * 100.0
        print(f"cutout hd_kao_{pid}.png -> {alpha_pct:.1f}% transparent")

        x = gap + idx * (pw + gap)
        sheet.paste(Image.fromarray(rgb), (x, gap))
        sheet.paste(Image.fromarray(composite(rgba, chk)), (x, gap * 2 + ph))
        sheet.paste(Image.fromarray(composite(rgba, parch)), (x, gap * 3 + ph * 2))
        draw.text((x + 4, sheet_h - 18), f"kao_{pid} ({alpha_pct:.0f}%)", fill=(242, 207, 126))

    out_sheet = os.path.join(PREVIEW_DIR, "portraits_cutout_check.png")
    sheet.save(out_sheet)
    print(f"saved {out_sheet}")


def process_inn(src_path: str) -> None:
    sys.path.insert(0, os.path.join(ROOT, "tools/pixel_prep"))
    from prepare_plan_a_assets import median_downsample_640x360

    os.makedirs(PREVIEW_DIR, exist_ok=True)
    px = median_downsample_640x360(src_path)
    out_p = os.path.join(SCENES_DIR, "inn_640x360.png")
    Image.fromarray(px).save(out_p)
    print(f"saved {out_p}")

    # Side-by-side comparison with tavern & market
    tav = Image.open(os.path.join(SCENES_DIR, "tavern_640x360.png")).convert("RGB")
    mkt = Image.open(os.path.join(SCENES_DIR, "market_640x360.png")).convert("RGB")
    inn = Image.fromarray(px)
    w, h = 640, 360
    sheet = Image.new("RGB", (w * 3 + 16, h + 28), (20, 16, 22))
    draw = ImageDraw.Draw(sheet)
    for i, (label, im) in enumerate([("tavern_640x360", tav), ("inn_640x360 (NEW)", inn), ("market_640x360", mkt)]):
        x = 4 + i * (w + 4)
        sheet.paste(im, (x, 4))
        draw.text((x + 6, h + 8), label, fill=(242, 207, 126))
    check_p = os.path.join(PREVIEW_DIR, "inn_scene_check.png")
    sheet.save(check_p)
    print(f"saved {check_p}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--inn", default="", help="Optional raw image path for inn scene post-processing")
    args = ap.parse_args()
    process_portraits()
    if args.inn:
        process_inn(args.inn)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
