#!/usr/bin/env python3
"""
Post-process Lisbon building facade sheets (2x2 grids on flat #ff00ff magenta)
into crisp high-detail RGBA sprites for the Three.js HD-2D stage:
  --a <path>  Top-left harbor, Top-right market, Bottom-left inn, Bottom-right tavern
  --b <path>  Top-left shipyard, Top-right church, Bottom-left guild, Bottom-right palace
Outputs: game/public/assets/lisbon/bldg_*.png + out/remaster_preview/lisbon_buildings_check.png
"""
from __future__ import annotations

import argparse
import os
import sys
import numpy as np
from PIL import Image, ImageDraw

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
sys.path.insert(0, os.path.join(ROOT, "tools/pixel_prep"))
from prepare_v4_assets import chroma_key_magenta, median_resize_rgba  # noqa: E402

LISBON_OUT = os.path.join(ROOT, "game/public/assets/lisbon")
PREVIEW_DIR = os.path.join(ROOT, "out/remaster_preview")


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
    op = small[:, :, 3] > 128
    nb = op & (small[:, :, 0] < 18) & (small[:, :, 1] < 18) & (small[:, :, 2] < 18)
    small[nb, :3] = [36, 29, 34]
    canvas = np.zeros((out_h, out_w, 4), dtype=np.uint8)
    ox = (out_w - nw) // 2
    oy = out_h - 1 - nh  # bottom-center anchored so doors sit cleanly on y=0 in HD-2D
    canvas[oy:oy + nh, ox:ox + nw] = small
    return canvas


def split_2x2(rgba: np.ndarray) -> list[list[np.ndarray]]:
    h, w, _ = rgba.shape
    alpha = rgba[:, :, 3] > 128
    # Prefer projection bands when clear empty magenta gutters exist
    def bands(proj: np.ndarray, total: int) -> list[tuple[int, int]]:
        mid = total // 2
        # Search for minimum density gutter near middle 25%..75%
        lo, hi = total // 4, (total * 3) // 4
        cut = lo + int(np.argmin(proj[lo:hi]))
        return [(0, cut), (cut, total)]

    rb = bands(alpha.sum(axis=1), h)
    cb = bands(alpha.sum(axis=0), w)
    print(f"2x2 cut rows={rb} cols={cb}")
    return [[rgba[y0:y1, x0:x1] for x0, x1 in cb] for y0, y1 in rb]


def process_sheet(src: str, specs: list[tuple[str, int, int]]) -> list[tuple[str, np.ndarray]]:
    rgb = np.array(Image.open(src).convert("RGB"))
    rgba = chroma_key_magenta(rgb, remove_interior_magenta=True)
    cells = split_2x2(rgba)
    os.makedirs(LISBON_OUT, exist_ok=True)
    out: list[tuple[str, np.ndarray]] = []
    for idx, (name, ow, oh) in enumerate(specs):
        r, c = idx // 2, idx % 2
        sp = trim_and_fit(cells[r][c], ow, oh)
        p = os.path.join(LISBON_OUT, f"{name}.png")
        Image.fromarray(sp).save(p)
        pct = (sp[:, :, 3] == 0).mean() * 100.0
        print(f"saved {p} ({ow}x{oh}, {pct:.1f}% transparent)")
        out.append((name, sp))
    return out


def save_check_sheet(items: list[tuple[str, np.ndarray]]) -> None:
    if not items:
        return
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    cob = np.array(Image.open(os.path.join(LISBON_OUT, "tile_cobble.png")).convert("RGB"))
    cols = 4
    rows = (len(items) + cols - 1) // cols
    cw, ch, pad = 250, 220, 10
    sheet = Image.new("RGB", (cols * cw + (cols + 1) * pad, rows * ch * 2 + (rows * 2 + 1) * pad), (24, 20, 26))
    draw = ImageDraw.Draw(sheet)

    def chk(h: int, w: int) -> np.ndarray:
        pat = ((np.arange(h)[:, None] // 10) + (np.arange(w)[None, :] // 10)) & 1
        return np.where(pat[:, :, None] == 0, [102, 100, 112], [148, 146, 158]).astype(np.uint8)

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

    out_p = os.path.join(PREVIEW_DIR, "lisbon_buildings_check.png")
    sheet.save(out_p)
    print(f"saved {out_p}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--a", default="")
    ap.add_argument("--b", default="")
    args = ap.parse_args()
    items: list[tuple[str, np.ndarray]] = []
    if args.a:
        items.extend(process_sheet(args.a, [
            ("bldg_harbor", 128, 128),
            ("bldg_market", 224, 144),
            ("bldg_inn", 168, 136),
            ("bldg_tavern", 128, 128),
        ]))
    if args.b:
        items.extend(process_sheet(args.b, [
            ("bldg_shipyard", 152, 136),
            ("bldg_church", 176, 192),
            ("bldg_guild", 184, 144),
            ("bldg_palace", 224, 168),
        ]))
    save_check_sheet(items)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
