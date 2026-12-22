#!/usr/bin/env python3
"""Export real DOS WINDCUR.DAT JSON, all 128 KAO.LZW DOS portraits, and 2x2 extra HD ref sheet."""
import json
import os
import sys
import numpy as np
from PIL import Image

sys.path.insert(0, "/Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_extract")
from extract_preview import GAME_DIR, unpack_ls11

DATA_OUT = "/Volumes/XW2TB/Development/xiaowenz-sea2/game/public/data"
PORTRAIT_OUT = "/Volumes/XW2TB/Development/xiaowenz-sea2/game/public/assets/portraits"
REF_OUT = "/Volumes/XW2TB/Development/xiaowenz-sea2/out/mvp_forge"
os.makedirs(DATA_OUT, exist_ok=True)
os.makedirs(PORTRAIT_OUT, exist_ok=True)
os.makedirs(REF_OUT, exist_ok=True)

PAL = np.array([
    [10, 10, 18],     # 0 dark ink / bg
    [52, 72, 124],    # 1 deep blue
    [164, 72, 48],    # 2 terracotta / skin shade
    [232, 148, 104],  # 3 mid skin / hair
    [60, 116, 78],    # 4 green cloth
    [116, 168, 204],  # 5 cyan / steel / blue eye
    [232, 192, 116],  # 6 blonde / warm highlight
    [246, 238, 224],  # 7 cream white highlight
], dtype=np.uint8)


def decode_kao(buf: bytes) -> Image.Image:
    pw, ph = 64, 80
    arr = np.zeros((ph, pw), dtype=np.uint8)
    for y in range(ph):
        for cx in range(8):
            o = (y * 8 + cx) * 3
            b0, b1, b2 = buf[o], buf[o + 1], buf[o + 2]
            for bx in range(8):
                sh = 7 - bx
                arr[y, cx * 8 + bx] = ((b0 >> sh) & 1) | (((b1 >> sh) & 1) << 1) | (((b2 >> sh) & 1) << 2)
    return Image.fromarray(PAL[arr])


def export_windcur():
    raw = open(os.path.join(GAME_DIR, "WINDCUR.DAT"), "rb").read()
    rows, cols = 30, 45
    grid = np.frombuffer(raw, dtype=np.uint8).reshape((rows, cols))
    # 8 compass directions (dx, dy) in world map space (0=N, 1=NE, ..., 7=NW)
    cells = []
    for r in range(rows):
        row = []
        for c in range(cols):
            b = int(grid[r, c])
            w_dir = b & 0x07
            w_spd = 2 if ((b >> 3) & 1) else 1
            c_dir = (b >> 4) & 0x07
            c_spd = 1 if ((b >> 7) & 1) else 0
            row.append([w_dir, w_spd, c_dir, c_spd])
        cells.append(row)
    payload = {
        "source": "WINDCUR.DAT",
        "cols": cols,
        "rows": rows,
        "format": "[windDir0to7, windSpd1to2, currentDir0to7, currentSpd0to1]",
        "grid": cells,
    }
    out_p = os.path.join(DATA_OUT, "windcur.json")
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(f"Exported {out_p} ({os.path.getsize(out_p)} B)")


def export_all_portraits():
    _, kao = unpack_ls11("KAO.LZW")
    count = 0
    full_map = {}
    for idx, buf in enumerate(kao):
        if len(buf) == 1920:
            im = decode_kao(buf)
            full_map[idx] = im
            im.resize((192, 240), Image.NEAREST).save(os.path.join(PORTRAIT_OUT, f"dos_kao_{idx:02d}.png"))
            count += 1
    print(f"Exported {count} authentic 1994 DOS KAO.LZW portraits")

    # Build 2x2 extra HD portrait reference sheet: #05 Ali, #06 Shipwright, #07 Guild Master, #10 Rival/Carlos
    targets = [5, 6, 7, 10]
    pw, ph, gap = 384, 480, 16
    sheet = Image.new("RGB", (pw * 2 + gap * 3, ph * 2 + gap * 3), (36, 30, 38))
    pos = [(targets[0], gap, gap), (targets[1], gap * 2 + pw, gap), (targets[2], gap, gap * 2 + ph), (targets[3], gap * 2 + pw, gap * 2 + ph)]
    for tid, x, y in pos:
        if tid in full_map:
            sheet.paste(full_map[tid].resize((pw, ph), Image.NEAREST), (x, y))
    ref_p = os.path.join(REF_OUT, "ref_portraits_extra_2x2.png")
    sheet.save(ref_p)
    print(f"Saved extra 2x2 portrait ref sheet {ref_p} ({sheet.size})")


if __name__ == "__main__":
    export_windcur()
    export_all_portraits()
