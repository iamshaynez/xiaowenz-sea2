#!/usr/bin/env python3
"""
Process newly generated Renaissance Oil assets into `game/public/assets/renaissance/`:
  - Full-resolution scenes -> `scenes/<key>_{color,depth,normal}.png`
  - Full-resolution towns  -> `towns/<key>_{color,depth,normal}.png`
  - Generic 2x2 sheets     -> feathered #FF00FF cutouts into `sea/`, `portraits/`, or `duel/`
  - CLI `--make-kao-ref <out.png> <id0> <id1> <id2> <id3>`:
      composes 4 original 1994 DOS portraits onto a crisp 512x512 2x2 reference sheet.
  - Dynamic contact sheets in `out/renaissance_assets/`:
      01_scenes_contact.png
      02_sea_and_duel_contact.png
      03_towns_contact.png
      04_portraits_contact.png

Accepts a JSON manifest path as argv[1] so partial batches (after any 429/503 stop)
work seamlessly.
"""
from __future__ import annotations

import json
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

ROOT = os.environ.get("UW2_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
BASE = os.path.join(ROOT, "game", "public", "assets", "renaissance")
DOS_KAO_DIR = os.path.join(ROOT, "out", "dos_ref", "dos_kao")
SCENES_DIR = os.path.join(BASE, "scenes")
TOWNS_DIR = os.path.join(BASE, "towns")
SEA_DIR = os.path.join(BASE, "sea")
PORTRAITS_DIR = os.path.join(BASE, "portraits")
DUEL_DIR = os.path.join(BASE, "duel")
OUT_DIR = os.path.join(ROOT, "out", "renaissance_assets")
for d in (SCENES_DIR, TOWNS_DIR, SEA_DIR, PORTRAITS_DIR, DUEL_DIR, OUT_DIR):
    os.makedirs(d, exist_ok=True)

SUBDIR_MAP = {
    "sea": SEA_DIR,
    "portraits": PORTRAITS_DIR,
    "duel": DUEL_DIR,
}

_PIPE = None


def get_depth_pipe():
    global _PIPE
    if _PIPE is None:
        from transformers import pipeline
        _PIPE = pipeline(
            task="depth-estimation",
            model="depth-anything/Depth-Anything-V2-Small-hf",
            device=-1,
        )
    return _PIPE


def get_font(size: int = 18):
    for fp in (
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
    ):
        if os.path.exists(fp):
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                continue
    return ImageFont.load_default()


_DOS_KAO_CACHE: dict[int, Image.Image] = {}


def dos_kao_path(pid: int) -> str:
    pad = f"{pid:02d}" if pid < 100 else f"{pid:03d}"
    path = os.path.join(DOS_KAO_DIR, f"dos_kao_{pad}.png")
    if not os.path.exists(path):
        # Decode straight from the read-only original KAO.LZW (64x80 3-bit planar portraits)
        try:
            sys.path.insert(0, os.path.join(ROOT, "tools", "dos_extract"))
            from extract_preview import unpack_ls11  # noqa: E402
            if pid not in _DOS_KAO_CACHE:
                _, blocks = unpack_ls11("KAO.LZW")
                planes = [b for b in blocks if len(b) == 1920]
                if pid >= len(planes):
                    return path
                buf = planes[pid]
                arr = np.zeros((80, 64), dtype=np.uint8)
                for y in range(80):
                    for cx in range(8):
                        o = (y * 8 + cx) * 3
                        b0, b1, b2 = buf[o], buf[o + 1], buf[o + 2]
                        for bx in range(8):
                            sh = 7 - bx
                            arr[y, cx * 8 + bx] = ((b0 >> sh) & 1) | (((b1 >> sh) & 1) << 1) | (((b2 >> sh) & 1) << 2)
                pal = np.array([
                    [10, 10, 18], [52, 72, 124], [164, 72, 48], [232, 148, 104],
                    [60, 116, 78], [116, 168, 204], [232, 192, 116], [246, 238, 224],
                ], dtype=np.uint8)
                _DOS_KAO_CACHE[pid] = Image.fromarray(pal[arr])
            os.makedirs(DOS_KAO_DIR, exist_ok=True)
            _DOS_KAO_CACHE[pid].save(path)
        except Exception as exc:  # pragma: no cover - diagnostic helper
            print(f"WARN could not decode DOS KAO {pid} from KAO.LZW: {exc}", file=sys.stderr)
    return path


def make_kao_ref(out_path: str, ids: list[int]) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    sheet = Image.new("RGB", (512, 512), (34, 34, 34))
    draw = ImageDraw.Draw(sheet)
    font = get_font(14)
    cell_w, cell_h = 256, 256
    for i, pid in enumerate(ids[:4]):
        r, c = divmod(i, 2)
        cx = c * cell_w
        cy = r * cell_h
        fp = dos_kao_path(pid)
        if not os.path.exists(fp):
            print(f"WARN missing DOS kao {fp}", file=sys.stderr)
            continue
        im = Image.open(fp).convert("RGB")
        # Crisp Nearest-neighbor upscale (~3x to fit 256x256 with breathing room)
        scale = min(228 / max(1, im.width), 220 / max(1, im.height))
        tw = max(1, int(round(im.width * scale)))
        th = max(1, int(round(im.height * scale)))
        up = im.resize((tw, th), Image.Resampling.NEAREST)
        ox = cx + (cell_w - tw) // 2
        oy = cy + (cell_h - 18 - th) // 2
        sheet.paste(up, (ox, oy))
        draw.text((cx + 8, cy + cell_h - 20), f"#{pid:02d}", fill=(220, 200, 150), font=font)
    sheet.save(out_path)
    print(f"Saved kao ref {out_path} for IDs {ids[:4]}")


def process_color_depth_normal(out_dir: str, key: str, src_path: str, label: str = "scene") -> None:
    pil = Image.open(src_path).convert("RGB")
    color_out = os.path.join(out_dir, f"{key}_color.png")
    pil.save(color_out)
    rgb = np.array(pil)

    pipe = get_depth_pipe()
    out = pipe(pil)
    dep = np.array(out["depth"], dtype=np.float32)
    dep = (dep - dep.min()) / max(1e-5, dep.max() - dep.min())
    dep_u8 = np.clip(dep * 255.0, 0, 255).astype(np.uint8)

    d_smooth = ndimage.gaussian_filter(dep, sigma=2.0)
    dx_d = cv2.Sobel(d_smooth, cv2.CV_32F, 1, 0, ksize=5) * 2.8
    dy_d = cv2.Sobel(d_smooth, cv2.CV_32F, 0, 1, ksize=5) * 2.8

    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    gray = cv2.bilateralFilter(gray, d=5, sigmaColor=0.06, sigmaSpace=4)
    dx_m = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3) * 1.45
    dy_m = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3) * 1.45

    nx = -(dx_d + dx_m)
    ny = dy_d + dy_m
    nz = np.ones_like(nx)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nrm = np.clip(
        np.stack([(nx / norm) * 0.5 + 0.5, (ny / norm) * 0.5 + 0.5, (nz / norm) * 0.5 + 0.5], axis=-1) * 255.0,
        0,
        255,
    ).astype(np.uint8)

    Image.fromarray(dep_u8, mode="L").save(os.path.join(out_dir, f"{key}_depth.png"))
    Image.fromarray(nrm, mode="RGB").save(os.path.join(out_dir, f"{key}_normal.png"))
    print(f"Saved {label} {key} ({pil.width}x{pil.height}) + Depth/Normal")


def process_scene(key: str, src_path: str) -> None:
    process_color_depth_normal(SCENES_DIR, key, src_path, label="scene")


def process_town(key: str, src_path: str) -> None:
    process_color_depth_normal(TOWNS_DIR, key, src_path, label="town")


def chroma_key_smooth(rgb: np.ndarray, out_path: str, max_side: int) -> None:
    r = rgb[:, :, 0].astype(np.int16)
    g = rgb[:, :, 1].astype(np.int16)
    b = rgb[:, :, 2].astype(np.int16)
    mag_soft = (r > 130) & (b > 125) & (g < 128) & ((r - g) > 50) & ((b - g) > 50)
    mag_strong = (r > 170) & (b > 165) & (g < 95) & ((r - g) > 90) & ((b - g) > 85)

    lbl, _ = ndimage.label(mag_soft)
    border = set(lbl[0, :]) | set(lbl[-1, :]) | set(lbl[:, 0]) | set(lbl[:, -1])
    border.discard(0)
    bg = np.isin(lbl, list(border)) | mag_strong

    alpha = np.where(bg, 0.0, 255.0).astype(np.float32)
    alpha = np.clip(ndimage.gaussian_filter(alpha, sigma=0.7), 0, 255)

    out = rgb.copy().astype(np.float32)
    edge = ndimage.binary_dilation(bg, iterations=3) & (~bg)
    spill = edge & (r > g + 8) & (b > g + 8)
    out[spill, 0] = np.minimum(out[spill, 0], out[spill, 1] * 1.05 + 16)
    out[spill, 2] = np.minimum(out[spill, 2], out[spill, 1] * 1.05 + 16)
    rgba = np.dstack([np.clip(out, 0, 255).astype(np.uint8), alpha.astype(np.uint8)])

    ys, xs = np.where(rgba[:, :, 3] > 28)
    if len(ys) > 0:
        y0, y1 = max(0, ys.min() - 8), min(rgba.shape[0], ys.max() + 8)
        x0, x1 = max(0, xs.min() - 8), min(rgba.shape[1], xs.max() + 8)
        rgba = rgba[y0:y1, x0:x1]

    img = Image.fromarray(rgba, mode="RGBA")
    if max(img.width, img.height) > max_side:
        scale = max_side / max(img.width, img.height)
        img = img.resize((int(round(img.width * scale)), int(round(img.height * scale))), Image.Resampling.LANCZOS)
    img.save(out_path)
    print(f"Saved cutout {os.path.basename(out_path)} ({img.width}x{img.height})")


def slice_2x2(src_path: str, out_dir: str, names: list[str], max_side: int) -> None:
    arr = np.array(Image.open(src_path).convert("RGB"))
    h, w, _ = arr.shape
    hw, hh = w // 2, h // 2
    pad = 10
    for i, fname in enumerate(names):
        if not fname:
            continue
        r, c = divmod(i, 2)
        cell = arr[r * hh + pad : (r + 1) * hh - pad, c * hw + pad : (c + 1) * hw - pad]
        chroma_key_smooth(cell, os.path.join(out_dir, fname), max_side=max_side)


def save_rgb_grid(items: list[tuple[str, str]], out_path: str, cols: int = 2, cw: int = 480, ch: int = 270) -> None:
    if not items:
        return
    font = get_font(15)
    bar = 26
    rows = (len(items) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * (cw + 8) + 8, rows * (ch + bar + 8) + 8), (20, 16, 22))
    draw = ImageDraw.Draw(sheet)
    for i, (lbl, p) in enumerate(items):
        ri, ci = divmod(i, cols)
        x = 8 + ci * (cw + 8)
        y = 8 + ri * (ch + bar + 8)
        im = Image.open(p).convert("RGB")
        draw.rectangle([x, y, x + cw, y + bar], fill=(34, 28, 34))
        draw.text((x + 8, y + 4), f"{lbl}  [{im.width}x{im.height}]", fill=(244, 216, 146), font=font)
        sheet.paste(im.resize((cw, ch), Image.Resampling.LANCZOS), (x, y + bar))
    sheet.save(out_path)
    print(f"Saved {out_path} ({len(items)} items)")


def save_rgba_grid(items: list[tuple[str, str]], out_path: str, cols: int = 4, cw: int = 240, ch: int = 220) -> None:
    if not items:
        return
    font = get_font(13)
    bar = 24
    rows = (len(items) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * (cw + 8) + 8, rows * (ch + bar + 8) + 8), (20, 16, 22))
    draw = ImageDraw.Draw(sheet)
    yy, xx = np.mgrid[0:ch, 0:cw]
    chk_arr = np.full((ch, cw, 3), 38, dtype=np.uint8)
    chk_arr[((xx // 16) + (yy // 16)) % 2 == 1] = 56
    chk_base = Image.fromarray(chk_arr)
    for i, (lbl, p) in enumerate(items):
        ri, ci = divmod(i, cols)
        x = 8 + ci * (cw + 8)
        y = 8 + ri * (ch + bar + 8)
        im = Image.open(p).convert("RGBA")
        cell = chk_base.copy()
        thumb = im.copy()
        thumb.thumbnail((cw - 12, ch - 12), Image.Resampling.LANCZOS)
        cell.paste(thumb, ((cw - thumb.width) // 2, (ch - thumb.height) // 2), thumb)
        draw.rectangle([x, y, x + cw, y + bar], fill=(34, 28, 34))
        draw.text((x + 6, y + 3), lbl, fill=(244, 216, 146), font=font)
        sheet.paste(cell, (x, y + bar))
    sheet.save(out_path)
    print(f"Saved {out_path} ({len(items)} items)")


def build_contact_sheets() -> None:
    def list_stems(d: str, suffix: str) -> list[tuple[str, str]]:
        items = []
        pngs = {f[:-len(suffix) - 4] for f in os.listdir(d) if f.endswith(suffix + ".png")}
        webps = {f[:-len(suffix) - 5] for f in os.listdir(d) if f.endswith(suffix + ".webp")}
        for stem in sorted(pngs | webps):
            ext = ".png" if stem in pngs else ".webp"
            items.append((stem, os.path.join(d, stem + suffix + ext)))
        return items

    scene_items = list_stems(SCENES_DIR, "_color")
    save_rgb_grid(scene_items, os.path.join(OUT_DIR, "01_scenes_contact.png"), cols=2, cw=480, ch=270)

    town_items = list_stems(TOWNS_DIR, "_color")
    save_rgb_grid(town_items, os.path.join(OUT_DIR, "03_towns_contact.png"), cols=2, cw=480, ch=270)

    def list_plain(d: str, prefix: str) -> list[tuple[str, str]]:
        out = []
        stems = {f[:-4] for f in os.listdir(d) if f.endswith(".png")} | {f[:-5] for f in os.listdir(d) if f.endswith(".webp")}
        for st in sorted(stems):
            ext = ".png" if os.path.exists(os.path.join(d, st + ".png")) else ".webp"
            out.append((prefix + st, os.path.join(d, st + ext)))
        return out

    sea_items = list_plain(SEA_DIR, "sea/") + list_plain(DUEL_DIR, "duel/")
    save_rgba_grid(sea_items, os.path.join(OUT_DIR, "02_sea_and_duel_contact.png"), cols=4, cw=240, ch=220)

    port_items = list_plain(PORTRAITS_DIR, "")
    save_rgba_grid(port_items, os.path.join(OUT_DIR, "04_portraits_contact.png"), cols=4, cw=220, ch=240)


def main() -> None:
    if len(sys.argv) >= 2 and sys.argv[1] == "--make-kao-ref":
        if len(sys.argv) < 7:
            raise SystemExit("usage: prepare_renaissance_assets.py --make-kao-ref <out.png> <id0> <id1> <id2> <id3>")
        make_kao_ref(sys.argv[2], [int(x) for x in sys.argv[3:7]])
        return

    if len(sys.argv) >= 2 and os.path.exists(sys.argv[1]):
        manifest = json.load(open(sys.argv[1], encoding="utf-8"))
        for key, path in manifest.get("scenes", {}).items():
            if path and os.path.exists(path):
                process_scene(key, path)
        for key, path in manifest.get("towns", {}).items():
            if path and os.path.exists(path):
                process_town(key, path)
        if manifest.get("ports_sheet") and os.path.exists(manifest["ports_sheet"]):
            slice_2x2(
                manifest["ports_sheet"],
                SEA_DIR,
                ["port_mideast.png", "port_africa.png", "port_seasia.png", "port_eastasia.png"],
                max_side=384,
            )
        if manifest.get("portraits_sheet") and os.path.exists(manifest["portraits_sheet"]):
            slice_2x2(
                manifest["portraits_sheet"],
                PORTRAITS_DIR,
                ["kao_01_catalina.png", "kao_10_rocco.png", "kao_04_ernst.png", "kao_02_otto.png"],
                max_side=512,
            )
        for entry in manifest.get("sheets_2x2", []):
            src = entry.get("src", "")
            subdir = entry.get("subdir", "sea")
            names = entry.get("names", [])
            max_side = int(entry.get("max_side", 384))
            out_dir = SUBDIR_MAP.get(subdir)
            if out_dir and src and os.path.exists(src):
                slice_2x2(src, out_dir, names, max_side=max_side)
    build_contact_sheets()


if __name__ == "__main__":
    main()
