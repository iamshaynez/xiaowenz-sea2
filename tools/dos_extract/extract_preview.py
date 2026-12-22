#!/usr/bin/env python3
"""
Reverse-engineering proof extractor for Uncharted Waters 2 (DOS, KOEI 1994).
Decompresses KOEI LS11 archives and outputs visual proof sheets + asset inventory.
"""
import json
import os
import struct
import numpy as np
from PIL import Image, ImageDraw

GAME_DIR = "/Volumes/XW2TB/Development/xiaowenz-sea2/dos_game/Uncharted.Waters.2/sea2"
OUT_DIR = "/Volumes/XW2TB/Development/xiaowenz-sea2/out/dos_proof"
os.makedirs(OUT_DIR, exist_ok=True)


def dec_ls11(src: bytes, dic: bytes, uncomp_size: int) -> bytes:
    """Bit-exact KOEI LS11 decompressor (verified on WORLDMAP/PORTMAP/KAO/PORTCHIP)."""
    out = bytearray()
    bp = 0
    blen = len(src) * 8

    def read_bit():
        nonlocal bp
        if bp >= blen:
            return -1
        b = (src[bp >> 3] >> (7 - (bp & 7))) & 1
        bp += 1
        return b

    def get_code():
        n = 0
        while True:
            b = read_bit()
            if b <= 0:
                break
            n += 1
        v = 0
        for _ in range(n + 1):
            b = read_bit()
            if b < 0:
                return -1
            v = (v << 1) | b
        return v + (1 << (n + 1)) - 2

    while len(out) < uncomp_size and bp < blen:
        c = get_code()
        if c < 0:
            break
        if c < 256:
            out.append(dic[c])
        else:
            offset = c - 256
            length = get_code() + 3
            for _ in range(length):
                if len(out) >= uncomp_size:
                    break
                idx = len(out) - offset
                out.append(out[idx] if 0 <= idx < len(out) else 0)
    return bytes(out)


def unpack_ls11(filename: str):
    path = os.path.join(GAME_DIR, filename)
    data = open(path, "rb").read()
    magic = data[:4]
    dic = data[16:272]
    first_off = struct.unpack(">III", data[272:284])[2]
    n = (first_off - 272) // 12
    blocks = []
    for i in range(n):
        cs, us, fo = struct.unpack(">III", data[272 + i * 12 : 272 + (i + 1) * 12])
        if cs == 0 and us == 0:
            break
        raw = data[fo : fo + cs]
        blocks.append(dec_ls11(raw, dic, us) if cs != us else raw)
    return magic, blocks


def extract_portraits():
    """Decode KAO.LZW 64x80 3-bit planar portraits (row_b3_grp layout)."""
    _, kao = unpack_ls11("KAO.LZW")
    # Classic KOEI 8-color portrait palette (VGA 16-color subset)
    pal = np.array([
        [10, 10, 18],     # 0 dark ink / bg
        [52, 72, 124],    # 1 deep blue
        [164, 72, 48],    # 2 terracotta / skin shade / warm brown
        [232, 148, 104],  # 3 mid skin / hair
        [60, 116, 78],    # 4 green cloth
        [116, 168, 204],  # 5 cyan / steel / blue eye
        [232, 192, 116],  # 6 blonde / warm highlight
        [246, 238, 224],  # 7 cream white highlight
    ], dtype=np.uint8)

    cols, rows = 4, 4
    scale = 3
    pw, ph = 64, 80
    pad = 10
    sheet = Image.new("RGB", (cols * (pw * scale + pad) + pad, rows * (ph * scale + pad) + pad + 36), (22, 24, 34))
    draw = ImageDraw.Draw(sheet)
    draw.text((pad, 10), f"KAO.LZW LS11 Decoded Portraits (64x80 3-bit planar, first 16 of {len(kao)})", fill=(238, 214, 152))

    # Pick first 16 full-size (1920B) portraits
    full_indices = [i for i, b in enumerate(kao) if len(b) == 1920][:16]
    for k, idx in enumerate(full_indices):
        buf = kao[idx]
        arr = np.zeros((ph, pw), dtype=np.uint8)
        for y in range(ph):
            for cx in range(8):
                o = (y * 8 + cx) * 3
                b0, b1, b2 = buf[o], buf[o + 1], buf[o + 2]
                for bx in range(8):
                    sh = 7 - bx
                    arr[y, cx * 8 + bx] = ((b0 >> sh) & 1) | (((b1 >> sh) & 1) << 1) | (((b2 >> sh) & 1) << 2)
        im = Image.fromarray(pal[arr]).resize((pw * scale, ph * scale), Image.NEAREST)
        r, c = divmod(k, cols)
        x0 = pad + c * (pw * scale + pad)
        y0 = 36 + pad + r * (ph * scale + pad)
        sheet.paste(im, (x0, y0))
        draw.rectangle([x0 - 1, y0 - 1, x0 + pw * scale, y0 + ph * scale], outline=(112, 92, 62))
        draw.text((x0 + 4, y0 + 3), f"#{idx:02d}", fill=(255, 240, 200))

    out_path = os.path.join(OUT_DIR, "dos_portraits_16.png")
    sheet.save(out_path)
    return len(kao), sum(1 for b in kao if len(b) == 1920), sum(1 for b in kao if len(b) != 1920)


def decode_port_tiles(buf: bytes) -> np.ndarray:
    """Decode PORTCHIP.LZW 16x16 4-bit planar tiles (plane_seq: 4 planes x 32 bytes)."""
    nt = len(buf) // 128
    tiles = np.zeros((nt, 16, 16), dtype=np.uint8)
    for t in range(nt):
        tb = buf[t * 128 : (t + 1) * 128]
        for p in range(4):
            for y in range(16):
                for cx in range(2):
                    b = tb[p * 32 + y * 2 + cx]
                    for bx in range(8):
                        if (b >> (7 - bx)) & 1:
                            tiles[t, y, cx * 8 + bx] |= (1 << p)
    return tiles


def extract_lisbon_port():
    """Render PORTMAP[0] (Lisbon 96x96) using PORTCHIP[0] (Mediterranean tileset)."""
    _, pc = unpack_ls11("PORTCHIP.LZW")
    _, pm = unpack_ls11("PORTMAP.LZW")

    # Tuned Mediterranean 16-color palette matching DOS UW2 harbor feel
    pal16 = np.array([
        [18, 22, 34],     # 0 dark outline/shadow
        [34, 78, 146],    # 1 deep sea blue
        [164, 72, 48],    # 2 terracotta roof / brick
        [192, 128, 72],   # 3 timber / warm stone
        [52, 118, 72],    # 4 deep green foliage
        [68, 138, 192],   # 5 mid ocean blue
        [218, 188, 118],  # 6 warm sand / plaster
        [228, 222, 206],  # 7 light limestone
        [72, 74, 88],     # 8 slate grey
        [56, 112, 178],   # 9 water ripple
        [188, 92, 62],    # 10 bright tile roof
        [218, 158, 108],  # 11 sunlit masonry
        [88, 160, 88],    # 12 bright foliage
        [118, 192, 218],  # 13 coastal surf / shallows
        [240, 220, 154],  # 14 bright sand / highlight
        [244, 240, 232],  # 15 whitewash / foam
    ], dtype=np.uint8)

    tiles = decode_port_tiles(pc[0])
    # First inspect tile usage frequency & check if map is 96x96 row-major
    p0 = np.frombuffer(pm[0], dtype=np.uint8).reshape((96, 96))

    # Render full 96x96 tilemap at 16px/tile = 1536x1536, crop interesting harbor center & downscale
    full = np.zeros((96 * 16, 96 * 16, 3), dtype=np.uint8)
    for y in range(96):
        for x in range(96):
            tid = int(p0[y, x])
            if tid < len(tiles):
                full[y * 16 : (y + 1) * 16, x * 16 : (x + 1) * 16] = pal16[tiles[tid]]

    # Find a good harbor crop (where water/land/buildings meet) and also include full minimap
    full_img = Image.fromarray(full)
    overview = full_img.resize((576, 576), Image.NEAREST)
    # Crop a 36x36 tile (576x576) region centered around the highest tile diversity
    best_score, bx, by = -1, 30, 30
    for cy in range(0, 96 - 36, 4):
        for cx in range(0, 96 - 36, 4):
            patch = p0[cy : cy + 36, cx : cx + 36]
            score = len(np.unique(patch))
            if score > best_score:
                best_score, bx, by = score, cx, cy
    zoom = full_img.crop((bx * 16, by * 16, (bx + 36) * 16, (by + 36) * 16))

    canvas = Image.new("RGB", (1200, 636), (20, 22, 32))
    draw = ImageDraw.Draw(canvas)
    draw.text((20, 14), f"PORTMAP.LZW[0] + PORTCHIP.LZW[0] — 101 Ports x 96x96 tiles (16x16 4-bit planar) | Zoom tile ({bx},{by})..({bx+36},{by+36}) uniq={best_score}", fill=(238, 214, 152))
    canvas.paste(overview, (20, 44))
    draw.rectangle([19, 43, 596, 620], outline=(112, 92, 62))
    # Draw zoom box on overview
    sx, sy = 20 + bx * 6, 44 + by * 6
    draw.rectangle([sx, sy, sx + 36 * 6, sy + 36 * 6], outline=(255, 210, 80), width=2)
    draw.text((26, 48), "Full 96x96 Port Map", fill=(255, 240, 200))

    canvas.paste(zoom, (604, 44))
    draw.rectangle([603, 43, 1180, 620], outline=(112, 92, 62))
    draw.text((610, 48), "1:1 Native DOS Pixels (36x36 tiles)", fill=(255, 240, 200))

    out_path = os.path.join(OUT_DIR, "dos_lisbon_map.png")
    canvas.save(out_path)
    return len(pm), len(pc) // 2, int(len(tiles))


def extract_world_wind():
    """Visualize WINDCUR.DAT (45x30 global wind/current grid) and WORLDMAP.LZW sector density."""
    wc = open(os.path.join(GAME_DIR, "WINDCUR.DAT"), "rb").read()
    # 45 x 30 = 1350 bytes: upper nibble = current/wind, lower nibble = wind/current
    grid = np.frombuffer(wc, dtype=np.uint8).reshape((30, 45))

    _, wm = unpack_ls11("WORLDMAP.LZW")
    # Note: offs[s] are the 1,351 uint16 chunk offsets inside each WORLDMAP.LZW block (45x30 sectors),
    # with the final entry referencing an expanded buffer sentinel.
    # For clean visualization, mark open-ocean uniform chunks (d==1) vs land/coastline chunks (d>1).
    sector_activity = np.zeros((30, 45), dtype=np.float32)
    for bi in range(3):
        b = wm[bi]
        offs = struct.unpack("<1351H", b[:2702])
        for s in range(1350):
            d = offs[s + 1] - offs[s]
            if d == 1:
                pass
            elif 1 < d < 512:
                r, c = divmod(s, 45)
                sector_activity[r, c] += 1.0
    norm = np.clip(sector_activity / 3.0, 0.0, 1.0)

    cw, ch = 1200, 560
    canvas = Image.new("RGB", (cw, ch), (18, 22, 32))
    draw = ImageDraw.Draw(canvas)
    draw.text((20, 14), "WINDCUR.DAT (45x30 Global Wind & Current) + WORLDMAP.LZW (3x1,350 Sectors Complexity Mask)", fill=(238, 214, 152))

    # Draw 45x30 cells scaled 25x16
    cell_w, cell_h = 25, 16
    ox, oy = 38, 52
    dirs = [
        (0, -1), (0.7, -0.7), (1, 0), (0.7, 0.7),
        (0, 1), (-0.7, 0.7), (-1, 0), (-0.7, -0.7),
    ]
    for r in range(30):
        for c in range(45):
            x0, y0 = ox + c * cell_w, oy + r * cell_h
            val = norm[r, c]
            # Blend deep ocean blue -> turquoise coast -> warm parchment land complexity
            if val < 0.08:
                col = (24, 52, 92)
            elif val < 0.35:
                t = (val - 0.08) / 0.27
                col = (int(24 + 54 * t), int(52 + 104 * t), int(92 + 76 * t))
            else:
                t = (val - 0.35) / 0.65
                col = (int(84 + 126 * t), int(146 + 42 * t), int(76 + 38 * t))
            draw.rectangle([x0, y0, x0 + cell_w - 1, y0 + cell_h - 1], fill=col)

            # Wind arrow from WINDCUR.DAT low nibble (dir 0..7)
            byte = int(grid[r, c])
            wdir = byte & 0x07
            wspd = (byte >> 3) & 0x01
            dx, dy = dirs[wdir]
            cx, cy = x0 + cell_w // 2, y0 + cell_h // 2
            length = 6 if wspd == 0 else 9
            ex, ey = cx + dx * length, cy + dy * length
            acol = (248, 232, 168) if wspd else (168, 214, 240)
            draw.line([cx - dx * 3, cy - dy * 3, ex, ey], fill=acol, width=1)
            draw.ellipse([ex - 1, ey - 1, ex + 1, ey + 1], fill=acol)

    draw.rectangle([ox - 1, oy - 1, ox + 45 * cell_w, oy + 30 * cell_h], outline=(112, 92, 62))
    draw.text((ox, oy + 30 * cell_h + 8), "Legend: Deep blue = open ocean sector | Green/Gold = high coastline/land byte density | Arrows = WINDCUR.DAT trade wind vectors", fill=(196, 206, 222))

    out_path = os.path.join(OUT_DIR, "dos_world_wind.png")
    canvas.save(out_path)
    return len(wc), [len(b) for b in wm]


def build_inventory(kao_total, kao_full, kao_small, n_ports, n_regions, tiles_per_region, wc_len, wm_lens):
    files = []
    total_bytes = 0
    for fn in sorted(os.listdir(GAME_DIR)):
        p = os.path.join(GAME_DIR, fn)
        if os.path.isfile(p):
            sz = os.path.getsize(p)
            total_bytes += sz
            with open(p, "rb") as f:
                hdr = f.read(4)
            files.append({"name": fn, "bytes": sz, "magic": hdr.hex()})

    inv = {
        "game_dir": GAME_DIR,
        "total_files": len(files),
        "total_bytes": total_bytes,
        "decoded_proofs": {
            "KAO.LZW": {"total_blocks": kao_total, "portraits_64x80": kao_full, "small_blocks_864B": kao_small},
            "PORTMAP.LZW": {"ports": n_ports, "grid_size": "96x96"},
            "PORTCHIP.LZW": {"cultural_regions": n_regions, "tiles_per_region": tiles_per_region, "tile_spec": "16x16 4-bit planar"},
            "WINDCUR.DAT": {"bytes": wc_len, "grid_size": "45x30"},
            "WORLDMAP.LZW": {"blocks": len(wm_lens), "uncompressed_sizes": wm_lens, "sectors_per_block": 1350},
        },
        "files": files,
    }
    with open(os.path.join(OUT_DIR, "inventory.json"), "w", encoding="utf-8") as f:
        json.dump(inv, f, indent=2, ensure_ascii=False)


if __name__ == "__main__":
    kao_total, kao_full, kao_small = extract_portraits()
    n_ports, n_regions, tiles_per_region = extract_lisbon_port()
    wc_len, wm_lens = extract_world_wind()
    build_inventory(kao_total, kao_full, kao_small, n_ports, n_regions, tiles_per_region, wc_len, wm_lens)
    print(f"OK: portraits={kao_full}/{kao_total}, ports={n_ports}, regions={n_regions}x{tiles_per_region} tiles, wind={wc_len}B, wm={wm_lens}")
