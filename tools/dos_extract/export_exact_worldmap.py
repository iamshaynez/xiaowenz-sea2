#!/usr/bin/env python3
"""
Export the exact 1994 MAIN.EXE WORLDMAP.LZW terrain map at full 2160x1080 resolution
(matching port_ships_record & port_name_record coordinates 1:1 with ZERO /2 rounding
and ZERO boxy sector-fill land artifacts).

Uses MAIN.EXE's exact decoding logic verified in sub_1FD9_2D89:
  - 3 vertical strips x 45 rows x 30 cols = 90 x 45 sectors
  - Each sector unpacks to 12x12 tile bytes using the 6 templates in MAIN.EXE DGROUP
    at offset ((u * 0x90 + 0x6734) & 0xFFFF) for u = 0x78..0x7D
  - hdr & 0x80 => solid template, else 18-byte override bitmask + literal bytes
  - Each byte expands to 2x2 sub-cells (total 2160x1080):
      v < 0x10       : 4-bit corner mask (bit3=TL, bit2=TR, bit1=BL, bit0=BR)
      0xAC <= v <= BF: highland / mountain (class 4)
      other v >= 0x10: land (class 2)

Terrain class enum (matches world/tile_*.png indices):
  0 = deep ocean
  1 = shallow / coastal water (4-adjacent to land, wrapping x mod 2160)
  2 = temperate land
  3 = arid / desert land
  4 = highland / mountain
"""
from __future__ import annotations

import os
import struct
import sys

import numpy as np

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
sys.path.insert(0, os.path.join(ROOT, "tools", "dos_extract"))
from extract_preview import unpack_ls11

OUT_PATH = os.path.join(ROOT, "game", "public", "data", "worldmap_2160x1080.bin")


def main() -> None:
    exe = open(os.path.join(ROOT, "dos_game", "Uncharted.Waters.2", "sea2", "MAIN.EXE"), "rb").read()
    hdr_paras = exe[8] | (exe[9] << 8)
    dgroup_off = hdr_paras * 16 + 0x3815 * 16
    templates = {
        u: np.frombuffer(
            exe[dgroup_off + ((u * 0x90 + 0x6734) & 0xFFFF) : dgroup_off + ((u * 0x90 + 0x6734) & 0xFFFF) + 144],
            dtype=np.uint8,
        ).copy()
        for u in range(0x78, 0x7E)
    }

    _, wm = unpack_ls11("WORLDMAP.LZW")
    grid = np.zeros((1080, 2160), dtype=np.uint8)

    for bi in range(3):
        b = wm[bi]
        offs = struct.unpack("<1350H", b[:2700])
        stream = b[2700:]
        for s in range(1350):
            r, c = divmod(s, 30)
            start = offs[s]
            end = offs[s + 1] if s + 1 < 1350 else len(stream)
            ch = stream[start:end]
            if not ch:
                continue
            hdr = ch[0]
            u = hdr & 0x7F
            tmpl = templates.get(u, templates[0x7D])
            if (hdr & 0x80) == 0 and len(ch) >= 19:
                mask = ch[1:19]
                vals = ch[19:]
                raw144 = tmpl.copy()
                vi = 0
                for i in range(144):
                    if (mask[i >> 3] >> (7 - (i & 7))) & 1:
                        if vi < len(vals):
                            raw144[i] = vals[vi]
                        vi += 1
            else:
                raw144 = tmpl

            raw12 = raw144.reshape((12, 12))
            sub = np.zeros((24, 24), dtype=np.uint8)

            # v < 0x10: exact 4-bit corner land/sea mask
            m_coast = raw12 < 0x10
            tl = ((raw12 & 8) != 0) & m_coast
            tr = ((raw12 & 4) != 0) & m_coast
            bl = ((raw12 & 2) != 0) & m_coast
            br = ((raw12 & 1) != 0) & m_coast
            sub[0::2, 0::2] = np.where(tl, 2, 0)
            sub[0::2, 1::2] = np.where(tr, 2, 0)
            sub[1::2, 0::2] = np.where(bl, 2, 0)
            sub[1::2, 1::2] = np.where(br, 2, 0)

            # Mountains / highlands
            m_mtn = (raw12 >= 0xAC) & (raw12 <= 0xBF)
            m_land = (raw12 >= 0x10) & (~m_mtn)
            for oy in (0, 1):
                for ox in (0, 1):
                    sub[oy::2, ox::2] = np.where(m_mtn, 4, sub[oy::2, ox::2])
                    sub[oy::2, ox::2] = np.where(m_land, 2, sub[oy::2, ox::2])

            y0 = r * 24
            x0 = (bi * 30 + c) * 24
            grid[y0 : y0 + 24, x0 : x0 + 24] = sub

    # Subtle arid/desert biome band (Sahara, Arabia, Persia, Thar desert)
    arid_mask = np.zeros_like(grid, dtype=bool)
    arid_mask[380:560, 0:540] = True
    arid_mask[410:510, 540:640] = True
    grid[(grid == 2) & arid_mask] = 3

    # Coastal shallows: deep sea (0) 4-adjacent (x wraps mod 2160) to land (>= 2)
    is_land = grid >= 2
    land_ud = np.pad(is_land, ((1, 1), (0, 0)), mode="edge")
    land_lr = np.pad(is_land, ((0, 0), (1, 1)), mode="wrap")
    near_land = land_ud[:-2, :] | land_ud[2:, :] | land_lr[:, :-2] | land_lr[:, 2:]
    grid[(grid == 0) & near_land] = 1

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "wb") as f:
        f.write(grid.tobytes())

    # Sanity checks
    print(f"Saved {OUT_PATH} ({grid.size:,} bytes)")
    print("Class distribution:", {int(k): int(v) for k, v in zip(*np.unique(grid, return_counts=True))})
    print(f"Kochi port (632,562)={int(grid[562,632])}, ship (625,562)={int(grid[562,625])}")
    print(f"Lisbon port (120,358)={int(grid[358,120])}, west sea (114,358)={int(grid[358,114])}")
    print("Kochi ASCII (x=616..644, y=552..570):")
    for y in range(552, 571):
        row = "".join(".~TA^"[grid[y, x]] for x in range(616, 645))
        print(f"  y={y}: {row}")


if __name__ == "__main__":
    main()
