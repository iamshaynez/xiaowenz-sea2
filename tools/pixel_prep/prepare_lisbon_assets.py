#!/usr/bin/env python3
"""
v4.5 Lisbon Port Town NB3 surface & cypress tree post-processor.
Extracts 7 seamless 64x64 textures + chroma-keyed prop_tree.png from lisbon_texture_atlas_4x2_1797732009541.jpg.
"""
import os
import sys
import numpy as np
from PIL import Image

sys.path.insert(0, "/Volumes/XW2TB/Development/xiaowenz-sea2/tools/pixel_prep")
from prepare_v4_assets import (
    median_resize,
    make_seamless_tile,
    chroma_key_magenta,
    crop_and_fit,
    add_pixel_outline,
)

SRC = "/Users/xiaowenz/.gemini/antigravity/brain/39f52647-74a3-47ff-9177-de2b08b6c27b/lisbon_texture_atlas_4x2_1797732009541.jpg"
OUT = "/Volumes/XW2TB/Development/xiaowenz-sea2/game/public/assets/lisbon"
os.makedirs(OUT, exist_ok=True)


def make_horizontal_seamless(rgb: np.ndarray, out_size: int = 64) -> np.ndarray:
    """Blend left/right edges ONLY so horizontal wall bands & seawalls stay crisp vertically."""
    tile = median_resize(rgb, out_size, out_size).astype(np.float32)
    half = np.roll(tile, out_size // 2, axis=1)
    x = np.arange(out_size)[None, :]
    dx = np.minimum(x, out_size - 1 - x) / (out_size * 0.14)
    w = np.clip(dx, 0.0, 1.0)[..., None]
    blended = tile * w + half * (1.0 - w)
    return np.clip(blended, 0, 255).astype(np.uint8)


def main():
    arr = np.array(Image.open(SRC).convert("RGB"))
    h, w, _ = arr.shape
    cw, ch = w // 4, h // 2
    print(f"Lisbon atlas: {w}x{h} (cell {cw}x{ch})")

    m = 0.05
    def crop_cell(r, c, margin=m):
        y0, y1 = int((r + margin) * ch), int((r + 1 - margin) * ch)
        x0, x1 = int((c + margin) * cw), int((c + 1 - margin) * cw)
        return arr[y0:y1, x0:x1]

    # Row 1: cobble (gentle 8% blend keeps Calçada Portuguesa fan arcs sharp!), grass, quay, water
    cob = median_resize(crop_cell(0, 0, 0.03), 64, 64).astype(np.float32)
    half_c = np.roll(np.roll(cob, 32, axis=0), 32, axis=1)
    yy = np.arange(64)[:, None]
    xx = np.arange(64)[None, :]
    wc = np.clip(np.minimum(np.minimum(xx, 63 - xx), np.minimum(yy, 63 - yy)) / 5.0, 0.0, 1.0)[..., None]
    Image.fromarray(np.clip(cob * wc + half_c * (1.0 - wc), 0, 255).astype(np.uint8)).save(os.path.join(OUT, "tile_cobble.png"))

    for r, c, name in [
        (0, 1, "tile_grass"),
        (0, 2, "tile_quay"),
        (0, 3, "tile_water"),
        (1, 1, "tile_roof"),
    ]:
        t = make_seamless_tile(crop_cell(r, c), 64)
        Image.fromarray(t).save(os.path.join(OUT, f"{name}.png"))
        print(f"Saved {name}.png")

    # Row 2 horizontal-only seamless wall & seawall so azulejo band & coping stay sharp!
    for r, c, name in [(1, 0, "tile_wall"), (1, 2, "tile_seawall")]:
        t = make_horizontal_seamless(crop_cell(r, c, 0.02), 64)
        Image.fromarray(t).save(os.path.join(OUT, f"{name}.png"))
        print(f"Saved {name}.png (h-seamless)")

    # Tree sprite on #ff00ff magenta
    tree_cell = crop_cell(1, 3, 0.02)
    rgba = chroma_key_magenta(tree_cell, remove_interior_magenta=True)
    tree = add_pixel_outline(crop_and_fit(rgba, 44, 60, pad=2))
    Image.fromarray(tree).save(os.path.join(OUT, "prop_tree.png"))
    print(f"Saved prop_tree.png ({(tree[:,:,3]>128).mean()*100:.1f}% opaque)")


if __name__ == "__main__":
    main()
