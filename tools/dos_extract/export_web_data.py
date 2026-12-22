#!/usr/bin/env python3
"""Export the web data files used by the Renaissance remaster from the read-only DOS files.

    python3 tools/dos_extract/export_web_data.py

Outputs into game/public/data/:
  - portmaps.bin   101 ports x 96 x 96 tile-index bytes from PORTMAP.LZW (930,816 B)
  - windcur.json   45x30 global wind/current table from WINDCUR.DAT

(The ocean renderer's pixel-exact 2160x1080 terrain map is exported separately by
 tools/dos_extract/export_exact_worldmap.py into game/public/data/worldmap_2160x1080.bin.)
"""
from __future__ import annotations

import json
import os
import numpy as np

from extract_preview import GAME_DIR, unpack_ls11

DATA_OUT = "/Volumes/XW2TB/Development/xiaowenz-sea2/game/public/data"


def main() -> int:
    os.makedirs(DATA_OUT, exist_ok=True)
    _, pm = unpack_ls11("PORTMAP.LZW")
    maps = [buf for buf in pm if len(buf) == 96 * 96]
    if len(maps) != 101:
        raise SystemExit(f"expected 101 port maps of 9216 B, got {len(maps)}")
    pm_path = os.path.join(DATA_OUT, "portmaps.bin")
    with open(pm_path, "wb") as f:
        f.write(b"".join(maps))
    print(f"Exported {pm_path} ({len(maps)} ports x 96x96 = {len(maps)*9216} B)")

    raw = open(os.path.join(GAME_DIR, "WINDCUR.DAT"), "rb").read()
    grid = np.frombuffer(raw, dtype=np.uint8).reshape((30, 45))
    cells = []
    for r in range(30):
        row = []
        for c in range(45):
            b = int(grid[r, c])
            w_dir = b & 0x07
            w_spd = 2 if ((b >> 3) & 1) else 1
            c_dir = (b >> 4) & 0x07
            c_spd = 1 if ((b >> 7) & 1) else 0
            row.append([w_dir, w_spd, c_dir, c_spd])
        cells.append(row)
    payload = {
        "source": "WINDCUR.DAT",
        "cols": 45,
        "rows": 30,
        "format": "[windDir0to7, windSpd1to2, currentDir0to7, currentSpd0to1]",
        "grid": cells,
    }
    w_path = os.path.join(DATA_OUT, "windcur.json")
    with open(w_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(f"Exported {w_path} ({os.path.getsize(w_path)} B)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
