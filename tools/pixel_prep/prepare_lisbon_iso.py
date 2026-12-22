#!/usr/bin/env python3
"""
Post-process the two 2x2 isometric Lisbon building sheets (#ff00ff magenta bg)
into razor-sharp RGBA sprites for the pure 2:1 isometric pixel diorama:
  Sheet A: harbor, market, tavern, inn
  Sheet B: shipyard, church, guild, palace
Outputs:
  game/public/assets/lisbon/iso_bldg_*.png
  out/remaster_preview/lisbon_iso_assets_check.png
"""
from __future__ import annotations

import os
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
sys.path.insert(0, os.path.join(ROOT, "tools/pixel_prep"))
from prepare_v4_assets import chroma_key_magenta, median_resize_rgba  # noqa: E402

LISBON_OUT = os.path.join(ROOT, "game/public/assets/lisbon")
PREVIEW_DIR = os.path.join(ROOT, "out/remaster_preview")

SHEET_A = "/Users/xiaowenz/.gemini/antigravity/brain/21aa92c6-519e-4f78-9fff-7caca7d9827d/lisbon_maritime_buildings_2x2_spritesheet_1797839292040.jpg"
SHEET_B = "/Users/xiaowenz/.gemini/antigravity/brain/21aa92c6-519e-4f78-9fff-7caca7d9827d/lisbon_landmarks_pixelart_v2_1797839401867.jpg"


def strip_pale_pink_smoke(rgba: np.ndarray) -> np.ndarray:
    """Remove pale pinkish-purple translucent smoke wisps (e.g. Tavern chimney) on magenta bg."""
    r = rgba[:, :, 0].astype(np.int16)
    g = rgba[:, :, 1].astype(np.int16)
    b = rgba[:, :, 2].astype(np.int16)
    a = rgba[:, :, 3]
    # Pink/magenta smoke has noticeably higher R and B than G
    is_pinkish = (a > 0) & (r - g > 28) & (b - g > 28) & (r > 155) & (b > 150)
    out = rgba.copy()
    out[is_pinkish, 3] = 0
    return out


def remove_tiny_noise(rgba: np.ndarray, min_area: int = 120) -> np.ndarray:
    alpha = rgba[:, :, 3] > 128
    labeled, n = ndimage.label(alpha)
    if n <= 1:
        return rgba
    counts = np.bincount(labeled.ravel())
    keep = np.zeros(n + 1, dtype=bool)
    for i in range(1, n + 1):
        if counts[i] >= min_area:
            keep[i] = True
    out = rgba.copy()
    out[~keep[labeled], 3] = 0
    return out


def trim_and_fit(rgba: np.ndarray, out_w: int, out_h: int) -> np.ndarray:
    alpha = rgba[:, :, 3] > 128
    ys, xs = np.where(alpha)
    if len(ys) == 0:
        return np.zeros((out_h, out_w, 4), dtype=np.uint8)
    y0, y1 = max(0, int(ys.min()) - 2), min(rgba.shape[0], int(ys.max()) + 3)
    x0, x1 = max(0, int(xs.min()) - 2), min(rgba.shape[1], int(xs.max()) + 3)
    crop = rgba[y0:y1, x0:x1]
    ch, cw = crop.shape[:2]
    scale = min((out_w - 2) / cw, (out_h - 2) / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    small = median_resize_rgba(crop, nw, nh)
    # Harmonize near-black pixels to signature #241d22 ink
    op = small[:, :, 3] > 128
    nb = op & (small[:, :, 0] < 20) & (small[:, :, 1] < 20) & (small[:, :, 2] < 20)
    small[nb, :3] = [36, 29, 34]
    # Remove any faint remaining magenta tint on edge pixels
    r = small[:, :, 0].astype(np.int16)
    g = small[:, :, 1].astype(np.int16)
    b = small[:, :, 2].astype(np.int16)
    fringe = op & (r - g > 38) & (b - g > 32)
    if fringe.any():
        small[fringe, 0] = np.clip(g[fringe] + 18, 0, 255).astype(np.uint8)
        small[fringe, 2] = np.clip(g[fringe] + 18, 0, 255).astype(np.uint8)

    canvas = np.zeros((out_h, out_w, 4), dtype=np.uint8)
    ox = (out_w - nw) // 2
    oy = out_h - 1 - nh  # bottom-center anchored
    canvas[oy:oy + nh, ox:ox + nw] = small
    return canvas


def split_2x2(rgba: np.ndarray) -> list[list[np.ndarray]]:
    h, w, _ = rgba.shape
    alpha = rgba[:, :, 3] > 128

    def bands(proj: np.ndarray, total: int) -> list[tuple[int, int]]:
        lo, hi = total // 4, (total * 3) // 4
        cut = lo + int(np.argmin(proj[lo:hi]))
        return [(0, cut), (cut, total)]

    rb = bands(alpha.sum(axis=1), h)
    cb = bands(alpha.sum(axis=0), w)
    print(f"2x2 cut rows={rb} cols={cb}")
    return [[rgba[y0:y1, x0:x1] for x0, x1 in cb] for y0, y1 in rb]


def process_sheet(src: str, specs: list[tuple[str, int, int, bool]]) -> list[tuple[str, np.ndarray]]:
    rgb = np.array(Image.open(src).convert("RGB"))
    rgba = chroma_key_magenta(rgb, remove_interior_magenta=True)
    cells = split_2x2(rgba)
    os.makedirs(LISBON_OUT, exist_ok=True)
    out: list[tuple[str, np.ndarray]] = []
    for idx, (name, ow, oh, strip_pink) in enumerate(specs):
        r, c = idx // 2, idx % 2
        cell = cells[r][c]
        if strip_pink:
            cell = strip_pale_pink_smoke(cell)
        cell = remove_tiny_noise(cell, min_area=180)
        sp = trim_and_fit(cell, ow, oh)
        p = os.path.join(LISBON_OUT, f"{name}.png")
        Image.fromarray(sp).save(p)
        pct = (sp[:, :, 3] == 0).mean() * 100.0
        print(f"saved {p} ({ow}x{oh}, {pct:.1f}% transparent)")
        out.append((name, sp))
    return out


def save_check_sheet(items: list[tuple[str, np.ndarray]]) -> None:
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    cob = np.array(Image.open(os.path.join(LISBON_OUT, "tile_cobble.png")).convert("RGB"))
    cols = 4
    rows = (len(items) + cols - 1) // cols
    cw, ch, pad = 256, 224, 10
    sheet = Image.new("RGB", (cols * cw + (cols + 1) * pad, rows * ch * 2 + (rows * 2 + 1) * pad), (24, 20, 26))
    draw = ImageDraw.Draw(sheet)

    def chk(h: int, w: int) -> np.ndarray:
        pat = ((np.arange(h)[:, None] // 10) + (np.arange(w)[None, :] // 10)) & 1
        return np.where(pat[:, :, None] == 0, [100, 98, 112], [148, 146, 160]).astype(np.uint8)

    tiled = np.tile(cob, (ch // 64 + 2, cw // 64 + 2, 1))[:ch, :cw]
    for idx, (name, rgba) in enumerate(items):
        r, c = idx // cols, idx % cols
        x = pad + c * (cw + pad)
        y_chk = pad + (r * 2) * (ch + pad)
        y_cob = pad + (r * 2 + 1) * (ch + pad)
        im = Image.fromarray(rgba)
        scale = min((cw - 16) / im.width, (ch - 26) / im.height)
        nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
        im_s = im.resize((nw, nh), Image.NEAREST)

        bg1 = Image.fromarray(chk(ch, cw))
        bg1.paste(im_s, ((cw - nw) // 2, (ch - 20 - nh) // 2), im_s)
        sheet.paste(bg1, (x, y_chk))
        draw.text((x + 6, y_chk + ch - 18), f"{name} ({im.width}x{im.height})", fill=(242, 207, 126))

        bg2 = Image.fromarray(tiled.copy())
        bg2.paste(im_s, ((cw - nw) // 2, (ch - 20 - nh) // 2), im_s)
        sheet.paste(bg2, (x, y_cob))
        draw.text((x + 6, y_cob + ch - 18), f"{name} on cobble", fill=(242, 207, 126))

    out_p = os.path.join(PREVIEW_DIR, "lisbon_iso_assets_check.png")
    sheet.save(out_p)
    print(f"saved {out_p}")


def main() -> int:
    items: list[tuple[str, np.ndarray]] = []
    items.extend(process_sheet(SHEET_A, [
        ("iso_bldg_harbor", 136, 132, False),
        ("iso_bldg_market", 196, 152, False),
        ("iso_bldg_tavern", 140, 140, True),
        ("iso_bldg_inn", 180, 152, False),
    ]))
    items.extend(process_sheet(SHEET_B, [
        ("iso_bldg_shipyard", 160, 144, False),
        ("iso_bldg_church", 172, 200, True),
        ("iso_bldg_guild", 176, 156, False),
        ("iso_bldg_palace", 216, 180, False),
    ]))
    save_check_sheet(items)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
