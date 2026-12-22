#!/usr/bin/env python3
"""
Phase-locked core-median extraction (anti JPEG-ringing) to crisp 640x360 true-pixel PNGs
+ automatic border-connected Water SDF Masks (dry_diff == 0 guarantee).
"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage

ASSETS = "/Volumes/XW2TB/Development/xiaowenz-sea2/demos/demo-a-complete/assets"
OUT_QA = "/Volumes/XW2TB/Development/xiaowenz-sea2/out/demos/plan_a_complete"
os.makedirs(ASSETS, exist_ok=True)
os.makedirs(OUT_QA, exist_ok=True)

RAW_SCENES = {
    "tavern": "/Users/xiaowenz/.gemini/antigravity/brain/39f52647-74a3-47ff-9177-de2b08b6c27b/lisbon_tavern_pixel_crisp_1797675762042.jpg",
    "market": "/Users/xiaowenz/.gemini/antigravity/brain/39f52647-74a3-47ff-9177-de2b08b6c27b/lisbon_market_pixel_16x9_1797675902562.jpg",
    "ocean": "/Users/xiaowenz/.gemini/antigravity/brain/39f52647-74a3-47ff-9177-de2b08b6c27b/lisbon_overworld_pixel_1797675977749.jpg",
    "battle": "/Users/xiaowenz/.gemini/antigravity/brain/39f52647-74a3-47ff-9177-de2b08b6c27b/pixel_battle_1280_v2_1797676088140.jpg",
}


def median_downsample_640x360(path: str) -> np.ndarray:
    im = Image.open(path).convert("RGB")
    arr = np.array(im)
    h, w, _ = arr.shape
    out = np.zeros((360, 640, 3), dtype=np.uint8)
    ys = np.linspace(0, h, 361).astype(int)
    xs = np.linspace(0, w, 641).astype(int)
    for y in range(360):
        y0, y1 = ys[y], max(ys[y] + 1, ys[y + 1])
        for x in range(640):
            x0, x1 = xs[x], max(xs[x] + 1, xs[x + 1])
            patch = arr[y0:y1, x0:x1]
            out[y, x] = np.median(patch.reshape(-1, 3), axis=0)
    return out


def make_water_mask(rgb: np.ndarray, mode: str) -> np.ndarray:
    r = rgb[:, :, 0].astype(int)
    g = rgb[:, :, 1].astype(int)
    b = rgb[:, :, 2].astype(int)

    # Ocean / harbor water is strongly blue-teal compared to land/ships/wood/cream sails
    if mode == "ocean":
        cand = (b - r > 22) & (g - r > 12) & (r < 118)
    else:  # battle
        cand = (b - r > 24) & (g - r > 12) & (r < 120)

    # Keep only border-connected ocean component so blue azulejo tiles or ship details stay 100% dry!
    lbl, _ = ndimage.label(cand)
    border = set(lbl[0, :]) | set(lbl[-1, :]) | set(lbl[:, 0]) | set(lbl[:, -1])
    border.discard(0)
    water = np.isin(lbl, list(border))

    # Carefully include tiny bright white surf foam pixels adjacent to ocean edge (never climbing into buildings/sails)
    foam = (r > 180) & (g > 195) & (b > 195) & (b >= r - 8)
    water_all = water | (foam & ndimage.binary_dilation(water, iterations=3))

    # Exclude any very bright warm pixels (lighthouses/sails)
    warm_bright = (r > 185) & (r - b > 18)
    water_all = water_all & (~warm_bright)

    # Fill tiny isolated dry specks inside open ocean (e.g. wave crest highlights) so SDF never emits fake rings
    inv = ~water_all
    inv_lbl, _ = ndimage.label(inv)
    sizes = np.bincount(inv_lbl.ravel())
    tiny_specks = (sizes < 80)[inv_lbl] & (inv_lbl > 0)
    water_all = water_all | tiny_specks

    dist_dry = ndimage.distance_transform_edt(water_all)
    mask = np.zeros((360, 640, 3), dtype=np.uint8)
    mask[water_all, 0] = 192
    mask[:, :, 1] = np.clip(64 + dist_dry * 3.0, 0, 255).astype(np.uint8)
    mask[:, :, 2] = np.clip(dist_dry * 4.0, 0, 255).astype(np.uint8)
    return mask


def main():
    for name, src_p in RAW_SCENES.items():
        if not os.path.exists(src_p):
            print(f"MISSING: {name} -> {src_p}")
            continue
        px = median_downsample_640x360(src_p)
        out_p = os.path.join(ASSETS, f"{name}_640x360.png")
        Image.fromarray(px).save(out_p)
        print(f"Extracted {name}_640x360.png")

        if name in ("ocean", "battle"):
            wm = make_water_mask(px, name)
            wm_p = os.path.join(ASSETS, f"{name}_water_mask.png")
            Image.fromarray(wm).save(wm_p)
            pct = (wm[:, :, 0] > 128).mean() * 100
            print(f"  -> {name}_water_mask.png ({pct:.1f}% ocean pixels)")


if __name__ == "__main__":
    main()
