#!/usr/bin/env python3
"""Export the web data files used by the Renaissance remaster from the read-only DOS files.

    python3 tools/dos_extract/export_web_data.py

Outputs into game/public/data/:
  - portmaps.bin   101 ports x 96 x 96 tile-index bytes from PORTMAP.LZW (930,816 B)
  - windcur.json   layout 'windcur-3x30x15': winterWind / summerWind (Apr-Sep) / current, each 15 rows x 30 cols [dir,spd] from WINDCUR.DAT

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

    # WINDCUR.DAT (1350 B) = three 30x15 (450 B) grids of packed bytes `(dir << 3) | spd`:
    #   [0..450)    winter wind (months Oct..Mar, kernel checks DG[0x533] < 3 || > 8 at 0FEA:69xx)
    #   [450..900)  summer wind (Apr..Sep, DG[0x533] in 3..8)
    #   [900..1350) ocean current table (30x15, each byte = (curDir<<3)|curSpd; copied verbatim to DG[0xCB2])
    # Runtime live wind DG[0xCB1] = (windDir<<3) | windSpd, current DG[0xCB2] = (curDir<<3)|curSpd
    # (verified via disassembly of 0FEA:A171 weather update, 2E09:345B speed wind-angle row `abs(windDir-heading)*8`,
    # and 2E09:3698 drift `dirVec[(CB2&0x38)>>3] * (CB2&7)`).
    raw = open(os.path.join(GAME_DIR, "WINDCUR.DAT"), "rb").read()
    assert len(raw) == 1350, f"WINDCUR.DAT size {len(raw)} != 1350"

    def decode_grid(block: bytes) -> list[list[list[int]]]:
        out: list[list[list[int]]] = []
        for r in range(15):
            row: list[list[int]] = []
            for c in range(30):
                b = block[r * 30 + c]
                row.append([(b >> 3) & 0x07, b & 0x07])
            out.append(row)
        return out

    payload = {
        "source": "WINDCUR.DAT",
        "layout": "windcur-3x30x15",
        "cols": 30,
        "rows": 15,
        "format": "each cell [dir0to7, spd0to7] from packed byte (dir<<3)|spd",
        "winterWind": decode_grid(raw[0:450]),
        "summerWind": decode_grid(raw[450:900]),
        "current": decode_grid(raw[900:1350]),
    }
    w_path = os.path.join(DATA_OUT, "windcur.json")
    with open(w_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(f"Exported {w_path} ({os.path.getsize(w_path)} B)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
