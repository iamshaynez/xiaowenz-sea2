#!/usr/bin/env python3
"""
Generate offline assets for the 3x2 Visual Showcase Matrix:
  1. Depth + Tangent-Space Normal maps for `tavern_640x360.png` (方案一 HD-2D pixel tavern 2.5D)
  2. Depth + Tangent-Space Normal maps for `lisbon_town_renaissance_color.png` (方案二 oil town 2.5D)
  3. High-res feathered chroma-keyed cutouts for 2x2 oil ships & miniature ports sheet
  4. Contact sheet `out/showcase_preview/00_matrix_assets_check.png`
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
ASSETS_OUT = os.path.join(ROOT, "game", "public", "assets", "showcase")
PREVIEW_OUT = os.path.join(ROOT, "out", "showcase_preview")
os.makedirs(ASSETS_OUT, exist_ok=True)
os.makedirs(PREVIEW_OUT, exist_ok=True)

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


def extract_depth_normal(src_path: str, prefix: str, micro_strength: float = 1.45) -> tuple[Image.Image, np.ndarray, np.ndarray]:
    pil = Image.open(src_path).convert("RGB")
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
    dx_m = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3) * micro_strength
    dy_m = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3) * micro_strength

    nx = -(dx_d + dx_m)
    ny = dy_d + dy_m
    nz = np.ones_like(nx)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nrm = np.clip(np.stack([(nx / norm) * 0.5 + 0.5, (ny / norm) * 0.5 + 0.5, (nz / norm) * 0.5 + 0.5], axis=-1) * 255.0, 0, 255).astype(np.uint8)

    Image.fromarray(dep_u8, mode="L").save(os.path.join(ASSETS_OUT, f"{prefix}_depth.png"))
    Image.fromarray(nrm, mode="RGB").save(os.path.join(ASSETS_OUT, f"{prefix}_normal.png"))
    print(f"Saved {prefix}_{{depth,normal}}.png ({rgb.shape[1]}x{rgb.shape[0]})")
    return pil, dep_u8, nrm


def chroma_key_smooth(rgb: np.ndarray, out_path: str, max_side: int = 384) -> Image.Image:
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
    print(f"Saved cutout {out_path} ({img.width}x{img.height})")
    return img


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit("Usage: make_showcase_matrix_assets.py <lisbon_oil_img> <ships_ports_2x2_img>")
    lisbon_src = sys.argv[1]
    sheet_src = sys.argv[2]

    # 1. Pixel tavern depth + normal (gentle micro_strength keeps pixel lines clean)
    pix_src = os.path.join(ROOT, "game", "public", "assets", "scenes", "tavern_640x360.png")
    _, pix_dep, pix_nrm = extract_depth_normal(pix_src, "tavern_pixel", micro_strength=0.95)

    # 2. Lisbon oil full-res color + depth + normal
    lis_pil = Image.open(lisbon_src).convert("RGB")
    lis_out = os.path.join(ASSETS_OUT, "lisbon_town_renaissance_color.png")
    lis_pil.save(lis_out)
    print(f"Saved full-res color {lis_out} ({lis_pil.width}x{lis_pil.height})")
    lis_pil, lis_dep, lis_nrm = extract_depth_normal(lis_out, "lisbon_town_renaissance", micro_strength=1.5)

    # 3. Slice 2x2 oil ships & ports sheet
    sheet = np.array(Image.open(sheet_src).convert("RGB"))
    h, w, _ = sheet.shape
    hw, hh = w // 2, h // 2
    quads = [
        (0, 0, "oil_ship_player.png"),
        (0, 1, "oil_ship_enemy.png"),
        (1, 0, "oil_port_europe.png"),
        (1, 1, "oil_port_india.png"),
    ]
    cutouts = []
    for r, c, fname in quads:
        pad = 12
        cell = sheet[r * hh + pad : (r + 1) * hh - pad, c * hw + pad : (c + 1) * hw - pad]
        img = chroma_key_smooth(cell, os.path.join(ASSETS_OUT, fname), max_side=384)
        cutouts.append(img)

    # 4. Build diagnostic contact sheet
    tw, th = 420, 236
    canvas = Image.new("RGB", (tw * 3, th * 2), (24, 20, 26))
    canvas.paste(lis_pil.resize((tw, th), Image.Resampling.LANCZOS), (0, 0))
    canvas.paste(Image.fromarray(lis_dep).convert("RGB").resize((tw, th), Image.Resampling.LANCZOS), (tw, 0))
    canvas.paste(Image.fromarray(lis_nrm).resize((tw, th), Image.Resampling.LANCZOS), (tw * 2, 0))

    canvas.paste(Image.fromarray(pix_dep).convert("RGB").resize((tw, th), Image.Resampling.LANCZOS), (0, th))
    canvas.paste(Image.fromarray(pix_nrm).resize((tw, th), Image.Resampling.LANCZOS), (tw, th))

    # 2x2 cutouts preview on subtle dark checkerboard
    chk = Image.new("RGB", (tw, th), (40, 36, 44))
    arr_c = np.array(chk)
    yy, xx = np.mgrid[0:th, 0:tw]
    arr_c[((xx // 16) + (yy // 16)) % 2 == 1] = [56, 52, 62]
    chk = Image.fromarray(arr_c)
    for i, img in enumerate(cutouts):
        ri, ci = divmod(i, 2)
        thumb = img.copy()
        thumb.thumbnail((tw // 2 - 12, th // 2 - 10), Image.Resampling.LANCZOS)
        ox = ci * (tw // 2) + (tw // 2 - thumb.width) // 2
        oy = ri * (th // 2) + (th // 2 - thumb.height) // 2
        chk.paste(thumb, (ox, oy), thumb)
    canvas.paste(chk, (tw * 2, th))

    check_p = os.path.join(PREVIEW_OUT, "00_matrix_assets_check.png")
    canvas.save(check_p)
    print(f"Saved check sheet {check_p}")


if __name__ == "__main__":
    main()
