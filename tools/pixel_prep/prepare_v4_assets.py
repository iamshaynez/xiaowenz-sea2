#!/usr/bin/env python3
"""
v4.0 Pixel Barista V6.2 asset post-processing pipeline:
1. Slice remastered_portraits_extra_2x2 -> hd_kao_{05,06,07,10}.png (192x240)
2. Slice terrain_atlas_4x2_refined -> seamless 64x64 world tiles + chroma-keyed icon_port.png (24x24)
3. Chroma-key ships_sprites_sheet (2x2) -> ship_player_{e,ne,se}.png + ship_enemy.png
4. Chroma-key duelists_sprites_sheet (2x1) -> duelist_player.png + duelist_enemy.png
5. (Optional) Extract title_hero -> title_640x360.png + title_water_mask.png
"""
import os
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, "/Volumes/XW2TB/Development/xiaowenz-sea2/tools/pixel_prep")
from prepare_plan_a_assets import median_downsample_640x360, make_water_mask

BRAIN = "/Users/xiaowenz/.gemini/antigravity/brain/39f52647-74a3-47ff-9177-de2b08b6c27b"
GAME_ASSETS = "/Volumes/XW2TB/Development/xiaowenz-sea2/game/public/assets"

PORTRAITS_OUT = os.path.join(GAME_ASSETS, "portraits")
WORLD_OUT = os.path.join(GAME_ASSETS, "world")
SPRITES_OUT = os.path.join(GAME_ASSETS, "sprites")
SCENES_OUT = os.path.join(GAME_ASSETS, "scenes")
for d in (PORTRAITS_OUT, WORLD_OUT, SPRITES_OUT, SCENES_OUT):
    os.makedirs(d, exist_ok=True)


def median_resize(rgb: np.ndarray, out_w: int, out_h: int) -> np.ndarray:
    h, w, c = rgb.shape
    out = np.zeros((out_h, out_w, c), dtype=np.uint8)
    ys = np.linspace(0, h, out_h + 1).astype(int)
    xs = np.linspace(0, w, out_w + 1).astype(int)
    for y in range(out_h):
        y0, y1 = ys[y], max(ys[y] + 1, ys[y + 1])
        for x in range(out_w):
            x0, x1 = xs[x], max(xs[x] + 1, xs[x + 1])
            patch = rgb[y0:y1, x0:x1]
            out[y, x] = np.median(patch.reshape(-1, c), axis=0)
    return out


def median_resize_rgba(rgba: np.ndarray, out_w: int, out_h: int) -> np.ndarray:
    h, w, _ = rgba.shape
    out = np.zeros((out_h, out_w, 4), dtype=np.uint8)
    ys = np.linspace(0, h, out_h + 1).astype(int)
    xs = np.linspace(0, w, out_w + 1).astype(int)
    for y in range(out_h):
        y0, y1 = ys[y], max(ys[y] + 1, ys[y + 1])
        for x in range(out_w):
            x0, x1 = xs[x], max(xs[x] + 1, xs[x + 1])
            patch = rgba[y0:y1, x0:x1].reshape(-1, 4)
            opaque = patch[patch[:, 3] > 128]
            if len(opaque) * 2 >= len(patch) and len(opaque) > 0:
                rgb_med = np.median(opaque[:, :3], axis=0)
                out[y, x, :3] = np.clip(rgb_med, 0, 255).astype(np.uint8)
                out[y, x, 3] = 255
    return out


def make_seamless_tile(rgb: np.ndarray, out_size: int = 64) -> np.ndarray:
    """Create a clean seamless tile via subtle edge cross-blend after core-median downscale."""
    tile = median_resize(rgb, out_size, out_size).astype(np.float32)
    # Offset half-tile blend in narrow border strips so repeating across 2160x1080 shows zero hard seams
    half = np.roll(np.roll(tile, out_size // 2, axis=0), out_size // 2, axis=1)
    y = np.arange(out_size)[:, None]
    x = np.arange(out_size)[None, :]
    dx = np.minimum(x, out_size - 1 - x) / (out_size * 0.14)
    dy = np.minimum(y, out_size - 1 - y) / (out_size * 0.14)
    w = np.clip(np.minimum(dx, dy), 0.0, 1.0)[..., None]
    blended = tile * w + half * (1.0 - w)
    return np.clip(blended, 0, 255).astype(np.uint8)


def chroma_key_magenta(rgb: np.ndarray, remove_interior_magenta: bool = True) -> np.ndarray:
    """Remove flat #ff00ff background with perimeter flood-fill + optional rigging pockets + halo de-fringe."""
    r = rgb[:, :, 0].astype(np.int16)
    g = rgb[:, :, 1].astype(np.int16)
    b = rgb[:, :, 2].astype(np.int16)

    # Liberal magenta match for JPEG-compressed #ff00ff (safe against crimson/brown because crimson has low B)
    mag_soft = (r > 135) & (b > 130) & (g < 125) & ((r - g) > 55) & ((b - g) > 55)
    # Strong magenta match for enclosed holes between masts/rigging/legs
    mag_strong = (r > 175) & (b > 165) & (g < 95) & ((r - g) > 95) & ((b - g) > 90)

    # Perimeter flood-fill on mag_soft
    lbl, _ = ndimage.label(mag_soft)
    border_labels = set(lbl[0, :]) | set(lbl[-1, :]) | set(lbl[:, 0]) | set(lbl[:, -1])
    border_labels.discard(0)
    bg = np.isin(lbl, list(border_labels))

    if remove_interior_magenta:
        bg = bg | mag_strong

    # Remove tiny 1px magenta fringe adjacent to removed bg
    bg_dil = ndimage.binary_dilation(bg, iterations=2)
    fringe = bg_dil & (~bg) & (b > g + 22) & (r > g + 22)
    bg = bg | fringe

    rgba = np.zeros((rgb.shape[0], rgb.shape[1], 4), dtype=np.uint8)
    rgba[:, :, :3] = rgb
    rgba[:, :, 3] = np.where(bg, 0, 255).astype(np.uint8)

    # De-spill any remaining faint pink/magenta cast on edge pixels -> crisp #241d22 outline
    edge_near = ndimage.binary_dilation(bg, iterations=2) & (rgba[:, :, 3] > 0)
    pink_cast = edge_near & (b > g + 10) & (r > g + 10) & (b > 75)
    rgba[pink_cast, 0] = 36
    rgba[pink_cast, 1] = 29
    rgba[pink_cast, 2] = 34

    return rgba


def add_pixel_outline(rgba: np.ndarray, rgb=(36, 29, 34)) -> np.ndarray:
    """Add crisp 1px #241d22 outline around opaque pixels for tiny map icons."""
    out = rgba.copy()
    op = out[:, :, 3] > 128
    dil = ndimage.binary_dilation(op, iterations=1)
    ring = dil & (~op)
    out[ring, 0] = rgb[0]
    out[ring, 1] = rgb[1]
    out[ring, 2] = rgb[2]
    out[ring, 3] = 255
    return out


def crop_and_fit(rgba: np.ndarray, max_w: int, max_h: int, pad: int = 1) -> np.ndarray:
    alpha = rgba[:, :, 3] > 128
    ys, xs = np.where(alpha)
    if len(ys) == 0:
        return np.zeros((max_h, max_w, 4), dtype=np.uint8)
    y0, y1 = max(0, ys.min() - 2), min(rgba.shape[0], ys.max() + 3)
    x0, x1 = max(0, xs.min() - 2), min(rgba.shape[1], xs.max() + 3)
    cropped = rgba[y0:y1, x0:x1]
    ch, cw = cropped.shape[:2]
    scale = min((max_w - pad * 2) / cw, (max_h - pad * 2) / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    small = median_resize_rgba(cropped, nw, nh)

    # Crisp 1px #241d22 outline check on any pure black pixels inside sprite
    op = small[:, :, 3] > 128
    near_black = op & (small[:, :, 0] < 18) & (small[:, :, 1] < 18) & (small[:, :, 2] < 18)
    small[near_black, 0] = 36
    small[near_black, 1] = 29
    small[near_black, 2] = 34

    canvas = np.zeros((max_h, max_w, 4), dtype=np.uint8)
    oy = (max_h - nh) // 2
    ox = (max_w - nw) // 2
    canvas[oy:oy + nh, ox:ox + nw] = small
    return canvas


def process_portraits():
    src = os.path.join(BRAIN, "remastered_portraits_extra_2x2_1797730310466.jpg")
    if not os.path.exists(src):
        print("SKIP portraits: missing", src)
        return
    arr = np.array(Image.open(src).convert("RGB"))
    # Exact verified borderless quadrant bounds (864x1152)
    quads = {
        "05": (18, 18, 423, 567),
        "06": (441, 18, 846, 567),
        "07": (18, 585, 423, 1134),
        "10": (441, 585, 846, 1134),
    }
    for kid, (x0, y0, x1, y1) in quads.items():
        cell = arr[y0:y1, x0:x1]
        out = median_resize(cell, 192, 240)
        p = os.path.join(PORTRAITS_OUT, f"hd_kao_{kid}.png")
        Image.fromarray(out).save(p)
        print(f"Saved portrait {p} ({out.shape[1]}x{out.shape[0]})")


def process_world_atlas():
    src = os.path.join(BRAIN, "terrain_atlas_4x2_refined_1797730388266.jpg")
    if not os.path.exists(src):
        print("SKIP world atlas: missing", src)
        return
    arr = np.array(Image.open(src).convert("RGB"))
    h, w, _ = arr.shape
    cw = w // 4
    ch = h // 2
    print(f"World atlas size: {w}x{h} (cell {cw}x{ch})")
    names = [
        (0, 0, "tile_ocean"),
        (0, 1, "tile_shallows"),
        (0, 2, "tile_temperate"),
        (0, 3, "tile_arid"),
        (1, 0, "tile_highland"),
        (1, 1, "tile_coast"),
        (1, 2, "tile_fog"),
    ]
    margin = 0.06
    for r, c, name in names:
        y0 = int((r + margin) * ch)
        y1 = int((r + 1 - margin) * ch)
        x0 = int((c + margin) * cw)
        x1 = int((c + 1 - margin) * cw)
        cell = arr[y0:y1, x0:x1]
        tile = make_seamless_tile(cell, 64)
        p = os.path.join(WORLD_OUT, f"{name}.png")
        Image.fromarray(tile).save(p)
        print(f"Saved tile {p}")

    # Port town icon at (1, 3) on magenta
    iy0, iy1 = int(1.03 * ch), int(1.97 * ch)
    ix0, ix1 = int(3.03 * cw), int(3.97 * cw)
    icon_cell = arr[iy0:iy1, ix0:ix1]
    rgba = chroma_key_magenta(icon_cell, remove_interior_magenta=True)
    icon = add_pixel_outline(crop_and_fit(rgba, 26, 26, pad=2))
    ip = os.path.join(WORLD_OUT, "icon_port.png")
    Image.fromarray(icon).save(ip)
    print(f"Saved port icon {ip} ({(icon[:,:,3]>128).mean()*100:.1f}% opaque)")


def process_ships():
    src = os.path.join(BRAIN, "age_of_discovery_ships_2x2_pixelart_final_1797730506482.jpg")
    if not os.path.exists(src):
        print("SKIP ships: missing", src)
        return
    arr = np.array(Image.open(src).convert("RGB"))
    h, w, _ = arr.shape
    cw, ch = w // 2, h // 2
    print(f"Ship sheet size: {w}x{h} (quad {cw}x{ch})")
    mapping = [
        (0, 0, "ship_player_e"),
        (0, 1, "ship_player_ne"),
        (1, 0, "ship_player_se"),
        (1, 1, "ship_enemy"),
    ]
    for r, c, name in mapping:
        cell = arr[r * ch:(r + 1) * ch, c * cw:(c + 1) * cw]
        rgba = chroma_key_magenta(cell, remove_interior_magenta=True)
        # Keep high-precision crisp sprite (72x72) so both world close-up & battle grid look razor sharp
        spr = crop_and_fit(rgba, 72, 64, pad=2)
        p = os.path.join(SPRITES_OUT, f"{name}.png")
        Image.fromarray(spr).save(p)
        print(f"Saved ship sprite {p} ({(spr[:,:,3]>128).mean()*100:.1f}% opaque)")


def process_duelists():
    src = os.path.join(BRAIN, "dueling_captains_sprite_sheet_v3_1797730629696.jpg")
    if not os.path.exists(src):
        print("SKIP duelists: missing", src)
        return
    arr = np.array(Image.open(src).convert("RGB"))
    h, w, _ = arr.shape
    mid = w // 2
    print(f"Duelist sheet size: {w}x{h} (split {mid})")
    for side, (x0, x1) in [("duelist_player", (0, mid)), ("duelist_enemy", (mid, w))]:
        cell = arr[:, x0:x1]
        rgba = chroma_key_magenta(cell, remove_interior_magenta=True)
        spr = crop_and_fit(rgba, 128, 128, pad=2)
        p = os.path.join(SPRITES_OUT, f"{side}.png")
        Image.fromarray(spr).save(p)
        print(f"Saved duelist sprite {p} ({(spr[:,:,3]>128).mean()*100:.1f}% opaque)")


def process_title_hero(hero_path: str | None = None):
    if not hero_path or not os.path.exists(hero_path):
        print("SKIP title hero (not provided yet)")
        return
    px = median_downsample_640x360(hero_path)
    out_p = os.path.join(SCENES_OUT, "title_640x360.png")
    Image.fromarray(px).save(out_p)
    wm = make_water_mask(px, "ocean")
    wm_p = os.path.join(SCENES_OUT, "title_water_mask.png")
    Image.fromarray(wm).save(wm_p)
    print(f"Extracted {out_p} + water mask ({(wm[:,:,0]>128).mean()*100:.1f}% water)")


def main():
    hero_path = sys.argv[1] if len(sys.argv) > 1 else None
    process_portraits()
    process_world_atlas()
    process_ships()
    process_duelists()
    process_title_hero(hero_path)


if __name__ == "__main__":
    main()
