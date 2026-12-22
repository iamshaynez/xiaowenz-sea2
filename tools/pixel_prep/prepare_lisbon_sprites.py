#!/usr/bin/env python3
"""
Post-process Lisbon character & street-prop sprite sheets generated on flat #ff00ff magenta:
  --joao  <path>  3x3 grid (down/up/right x idle/stepL/stepR) -> game/public/assets/sprites/joao_walk.png (72x96 RGBA)
  --props <path>  4x2 grid (4 NPCs + 4 street props) -> npc_*.png (24x32) + lisbon/prop_*.png
  Outputs visual contact sheet: out/remaster_preview/lisbon_sprites_check.png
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

SPRITES_OUT = os.path.join(ROOT, "game/public/assets/sprites")
LISBON_OUT = os.path.join(ROOT, "game/public/assets/lisbon")
PREVIEW_DIR = os.path.join(ROOT, "out/remaster_preview")


def trim_and_fit_bottom(rgba: np.ndarray, out_w: int, out_h: int, pad_x: int = 1, pad_top: int = 1, pad_bot: int = 1) -> np.ndarray:
    """Crop opaque sprite bbox, scale proportionally via median resize, anchor bottom-center."""
    alpha = rgba[:, :, 3] > 128
    ys, xs = np.where(alpha)
    if len(ys) == 0:
        return np.zeros((out_h, out_w, 4), dtype=np.uint8)
    y0, y1 = max(0, int(ys.min()) - 1), min(rgba.shape[0], int(ys.max()) + 2)
    x0, x1 = max(0, int(xs.min()) - 1), min(rgba.shape[1], int(xs.max()) + 2)
    crop = rgba[y0:y1, x0:x1]
    ch, cw = crop.shape[:2]
    avail_w = max(1, out_w - pad_x * 2)
    avail_h = max(1, out_h - pad_top - pad_bot)
    scale = min(avail_w / cw, avail_h / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    small = median_resize_rgba(crop, nw, nh)

    # Enforce #241d22 instead of near-pure-black interior pixels
    op = small[:, :, 3] > 128
    near_black = op & (small[:, :, 0] < 18) & (small[:, :, 1] < 18) & (small[:, :, 2] < 18)
    small[near_black, 0] = 36
    small[near_black, 1] = 29
    small[near_black, 2] = 34

    canvas = np.zeros((out_h, out_w, 4), dtype=np.uint8)
    ox = (out_w - nw) // 2
    oy = out_h - pad_bot - nh
    canvas[oy:oy + nh, ox:ox + nw] = small
    return canvas


def split_grid_bboxes(rgba: np.ndarray, cols: int, rows: int) -> list[list[np.ndarray]]:
    """Slice sheet into rows x cols sub-images using uniform cells first (plus slight bleed tolerance)."""
    h, w, _ = rgba.shape
    alpha = rgba[:, :, 3] > 128
    # Find row gaps and column gaps using density projection to adapt cleanly if spacing isn't exact
    row_sum = alpha.sum(axis=1)
    col_sum = alpha.sum(axis=0)

    def find_bands(proj: np.ndarray, n: int, total: int) -> list[tuple[int, int]]:
        # Try finding non-empty contiguous spans with small gap tolerance
        nz = np.where(proj > 2)[0]
        if len(nz) == 0:
            step = total / n
            return [(int(i * step), int((i + 1) * step)) for i in range(n)]
        spans: list[tuple[int, int]] = []
        s = int(nz[0])
        prev = s
        for p in nz[1:]:
            if p - prev > max(6, total // 60):
                spans.append((s, prev + 1))
                s = int(p)
            prev = int(p)
        spans.append((s, prev + 1))
        # Filter tiny noise spans
        spans = [sp for sp in spans if sp[1] - sp[0] > max(12, total // (n * 8))]
        if len(spans) == n:
            return spans
        # Fallback to equal divisions
        step = total / n
        return [(int(i * step), int((i + 1) * step)) for i in range(n)]

    rb = find_bands(row_sum, rows, h)
    cb = find_bands(col_sum, cols, w)
    print(f"grid {cols}x{rows} bands rows={rb} cols={cb}")
    out: list[list[np.ndarray]] = []
    for y0, y1 in rb:
        row_cells = []
        for x0, x1 in cb:
            row_cells.append(rgba[y0:y1, x0:x1])
        out.append(row_cells)
    return out


def process_joao(src_path: str) -> list[tuple[str, np.ndarray]]:
    rgb = np.array(Image.open(src_path).convert("RGB"))
    rgba = chroma_key_magenta(rgb, remove_interior_magenta=True)
    cells = split_grid_bboxes(rgba, cols=3, rows=3)

    # Consistent scale across all 9 frames using the tallest character cell
    max_h = 1
    for r in cells:
        for c in r:
            ys = np.where(c[:, :, 3] > 128)[0]
            if len(ys):
                max_h = max(max_h, int(ys.max() - ys.min() + 1))

    sheet = np.zeros((32 * 3, 24 * 3, 4), dtype=np.uint8)
    preview: list[tuple[str, np.ndarray]] = []
    labels = ["d0", "d1", "d2", "u0", "u1", "u2", "r0", "r1", "r2"]
    for ri in range(3):
        for ci in range(3):
            cell = cells[ri][ci]
            ys, xs = np.where(cell[:, :, 3] > 128)
            if len(ys):
                y0, y1 = max(0, int(ys.min()) - 1), min(cell.shape[0], int(ys.max()) + 2)
                x0, x1 = max(0, int(xs.min()) - 1), min(cell.shape[1], int(xs.max()) + 2)
                crop = cell[y0:y1, x0:x1]
                ch, cw = crop.shape[:2]
                scale = 29.0 / max_h
                nw = max(1, min(22, int(round(cw * scale))))
                nh = max(1, min(30, int(round(ch * scale))))
                small = median_resize_rgba(crop, nw, nh)
                op = small[:, :, 3] > 128
                nb = op & (small[:, :, 0] < 18) & (small[:, :, 1] < 18) & (small[:, :, 2] < 18)
                small[nb, :3] = [36, 29, 34]
                tile = np.zeros((32, 24, 4), dtype=np.uint8)
                ox = (24 - nw) // 2
                oy = 31 - nh
                tile[oy:oy + nh, ox:ox + nw] = small
            else:
                tile = np.zeros((32, 24, 4), dtype=np.uint8)
            sheet[ri * 32:(ri + 1) * 32, ci * 24:(ci + 1) * 24] = tile
            preview.append((f"joao_{labels[ri * 3 + ci]}", tile))

    os.makedirs(SPRITES_OUT, exist_ok=True)
    out_p = os.path.join(SPRITES_OUT, "joao_walk.png")
    Image.fromarray(sheet).save(out_p)
    print(f"saved {out_p} (72x96)")
    return preview


def process_props(src_path: str) -> list[tuple[str, np.ndarray]]:
    rgb = np.array(Image.open(src_path).convert("RGB"))
    rgba = chroma_key_magenta(rgb, remove_interior_magenta=True)
    cells = split_grid_bboxes(rgba, cols=4, rows=2)

    preview: list[tuple[str, np.ndarray]] = []
    npcs = ["npc_sailor", "npc_woman", "npc_worker", "npc_guard"]
    for i, name in enumerate(npcs):
        sp = trim_and_fit_bottom(cells[0][i], 24, 32, pad_x=1, pad_top=2, pad_bot=1)
        p = os.path.join(SPRITES_OUT, f"{name}.png")
        Image.fromarray(sp).save(p)
        print(f"saved {p} (24x32)")
        preview.append((name, sp))

    props = [
        ("prop_lamp", 24, 40),
        ("prop_cargo", 32, 28),
        ("prop_stall", 44, 36),
        ("prop_well", 32, 32),
    ]
    os.makedirs(LISBON_OUT, exist_ok=True)
    for i, (name, ow, oh) in enumerate(props):
        sp = trim_and_fit_bottom(cells[1][i], ow, oh, pad_x=1, pad_top=1, pad_bot=1)
        p = os.path.join(LISBON_OUT, f"{name}.png")
        Image.fromarray(sp).save(p)
        print(f"saved {p} ({ow}x{oh})")
        preview.append((name, sp))
    return preview


def checkerboard(h: int, w: int, cell: int = 8) -> np.ndarray:
    yy = np.arange(h)[:, None] // cell
    xx = np.arange(w)[None, :] // cell
    pat = (xx + yy) & 1
    return np.where(pat[:, :, None] == 0, [104, 102, 112], [148, 146, 156]).astype(np.uint8)


def save_contact_sheet(items: list[tuple[str, np.ndarray]]) -> None:
    if not items:
        return
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    cob = np.array(Image.open(os.path.join(LISBON_OUT, "tile_cobble.png")).convert("RGB"))
    zoom = 3
    pad = 8
    cols = min(9, len(items))
    rows = (len(items) + cols - 1) // cols
    cell_w = 148
    cell_h = 152
    sheet = Image.new("RGB", (cols * cell_w + (cols + 1) * pad, rows * cell_h + (rows + 1) * pad), (24, 20, 26))
    draw = ImageDraw.Draw(sheet)

    for idx, (label, rgba) in enumerate(items):
        r = idx // cols
        c = idx % cols
        bx = pad + c * (cell_w + pad)
        by = pad + r * (cell_h + pad)
        # Top half: checkerboard, bottom half: cobble
        bg = np.zeros((cell_h - 20, cell_w, 3), dtype=np.uint8)
        ch_h = (cell_h - 20) // 2
        bg[:ch_h] = checkerboard(ch_h, cell_w, 8)
        tiled = np.tile(cob, ((cell_h // 64) + 2, (cell_w // 64) + 2, 1))
        bg[ch_h:] = tiled[:(cell_h - 20 - ch_h), :cell_w]
        canvas = Image.fromarray(bg)

        im = Image.fromarray(rgba)
        im_z = im.resize((rgba.shape[1] * zoom, rgba.shape[0] * zoom), Image.NEAREST)
        canvas.paste(im_z, ((cell_w - im_z.width) // 2, (ch_h - im_z.height) // 2), im_z)
        canvas.paste(im_z, ((cell_w - im_z.width) // 2, ch_h + (ch_h - im_z.height) // 2), im_z)
        sheet.paste(canvas, (bx, by))
        draw.text((bx + 4, by + cell_h - 16), label, fill=(242, 207, 126))

    out_p = os.path.join(PREVIEW_DIR, "lisbon_sprites_check.png")
    sheet.save(out_p)
    print(f"saved {out_p}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--joao", default="")
    ap.add_argument("--props", default="")
    args = ap.parse_args()
    all_items: list[tuple[str, np.ndarray]] = []
    if args.joao:
        all_items.extend(process_joao(args.joao))
    if args.props:
        all_items.extend(process_props(args.props))
    save_contact_sheet(all_items)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
