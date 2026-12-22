#!/usr/bin/env python3
"""
Offline Depth + Tangent-Space Normal map extractor for 方案二 (Depth-based 2.5D).

Reads the full-resolution Renaissance oil illustration (NO pixel downsampling!),
saves `game/public/assets/showcase/tavern_renaissance_color.png`, generates:
  - `tavern_renaissance_depth.png` (tries Depth Anything V2 Small locally via
    transformers; gracefully falls back to architectural isometric depth ramp
    + bilateral luminance relief when offline)
  - `tavern_renaissance_normal.png` (macro depth normal + micro brushstroke relief)
  - (optional) `joao_renaissance_portrait.png` (high-res #FF00FF chroma-keyed bust)
  - `out/showcase_preview/00_depth_normal_check.png` diagnostic contact sheet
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


def try_depth_anything(pil_img: Image.Image) -> np.ndarray | None:
    """Attempt Depth Anything V2 Small via transformers with offline-safe fallback."""
    if "--no-hf" in sys.argv:
        return None
    try:
        from transformers import pipeline
        pipe = pipeline(task="depth-estimation", model="depth-anything/Depth-Anything-V2-Small-hf", device=-1)
        out = pipe(pil_img)
        dep = np.array(out["depth"], dtype=np.float32)
        dep = (dep - dep.min()) / max(1e-5, dep.max() - dep.min())
        print("Depth source: Depth-Anything-V2-Small-hf")
        return dep
    except Exception as exc:
        print(f"Depth-Anything-V2 unavailable ({type(exc).__name__}: {str(exc)[:120]}); using architectural isometric depth fallback.")
        return None


def make_architectural_depth(rgb: np.ndarray) -> np.ndarray:
    """Isometric cutaway room depth map guided by luminance/edge-preserving bilateral filter."""
    h, w, _ = rgb.shape
    bg_dist = np.linalg.norm(rgb.astype(np.float32) - np.median(rgb[:20, :20].reshape(-1, 3), axis=0), axis=2)
    fg = (bg_dist > 18.0).astype(np.float32)
    fg = ndimage.gaussian_filter(ndimage.binary_fill_holes(fg > 0.5).astype(np.float32), sigma=2.5)

    # Vertical isometric room ramp: top back corner (far=0.22) -> bottom front corner (near=0.92)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    ny = yy / max(1, h - 1)
    nx = xx / max(1, w - 1)
    ramp = 0.22 + 0.70 * np.clip(ny * 0.88 + (1.0 - abs(nx - 0.5) * 2.0) * 0.14, 0.0, 1.0)

    # Subtle edge-aware height relief from smoothed luminance
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    smooth = cv2.bilateralFilter(gray, d=9, sigmaColor=0.14, sigmaSpace=14)
    relief = (smooth - ndimage.gaussian_filter(smooth, sigma=18.0)) * 0.28

    dep = np.clip(ramp + relief, 0.12, 1.0) * fg
    dep = cv2.bilateralFilter(dep.astype(np.float32), d=11, sigmaColor=0.12, sigmaSpace=16)
    return np.clip(dep, 0.0, 1.0)


def make_normal_map(rgb: np.ndarray, depth: np.ndarray) -> np.ndarray:
    """Combine macro depth normals with micro brushstroke/brick/woodgrain normals."""
    # Macro normal from smoothed depth
    d_smooth = ndimage.gaussian_filter(depth.astype(np.float32), sigma=2.2)
    dx_d = cv2.Sobel(d_smooth, cv2.CV_32F, 1, 0, ksize=5) * 2.8
    dy_d = cv2.Sobel(d_smooth, cv2.CV_32F, 0, 1, ksize=5) * 2.8

    # Micro normal from luminance surface detail (captures limestone, oak planks, brass)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    gray = cv2.bilateralFilter(gray, d=5, sigmaColor=0.06, sigmaSpace=4)
    dx_m = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3) * 1.45
    dy_m = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3) * 1.45

    nx = -(dx_d + dx_m)
    ny = (dy_d + dy_m)  # +Y up in tangent space
    nz = np.ones_like(nx)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    out = np.stack([(nx / norm) * 0.5 + 0.5, (ny / norm) * 0.5 + 0.5, (nz / norm) * 0.5 + 0.5], axis=-1)
    return np.clip(out * 255.0, 0, 255).astype(np.uint8)


def chroma_key_portrait(src_path: str, out_path: str) -> None:
    arr = np.array(Image.open(src_path).convert("RGB"))
    r = arr[:, :, 0].astype(np.int16)
    g = arr[:, :, 1].astype(np.int16)
    b = arr[:, :, 2].astype(np.int16)
    mag_soft = (r > 135) & (b > 130) & (g < 125) & ((r - g) > 55) & ((b - g) > 55)
    lbl, _ = ndimage.label(mag_soft)
    border = set(lbl[0, :]) | set(lbl[-1, :]) | set(lbl[:, 0]) | set(lbl[:, -1])
    border.discard(0)
    bg = np.isin(lbl, list(border))
    # Soft feather alpha around edges (non-pixel smooth portrait!)
    alpha = np.where(bg, 0.0, 255.0).astype(np.float32)
    alpha = np.clip(ndimage.gaussian_filter(alpha, sigma=0.75), 0, 255)
    # De-spill magenta cast on hair/collar edges
    out = arr.copy().astype(np.float32)
    edge = ndimage.binary_dilation(bg, iterations=3) & (~bg)
    spill = edge & (r > g + 8) & (b > g + 8)
    out[spill, 0] = np.minimum(out[spill, 0], out[spill, 1] * 1.08 + 18)
    out[spill, 2] = np.minimum(out[spill, 2], out[spill, 1] * 1.08 + 18)
    rgba = np.dstack([np.clip(out, 0, 255).astype(np.uint8), alpha.astype(np.uint8)])

    # Tight crop around opaque bust keeping generous full HD resolution
    ys, xs = np.where(rgba[:, :, 3] > 24)
    if len(ys) > 0:
        y0, y1 = max(0, ys.min() - 10), min(rgba.shape[0], ys.max() + 10)
        x0, x1 = max(0, xs.min() - 10), min(rgba.shape[1], xs.max() + 10)
        rgba = rgba[y0:y1, x0:x1]
    Image.fromarray(rgba, mode="RGBA").save(out_path)
    print(f"Saved portrait {out_path} ({rgba.shape[1]}x{rgba.shape[0]})")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("Usage: make_depth_25d.py <tavern_img> [portrait_img]")
    tavern_src = sys.argv[1]
    portrait_src = sys.argv[2] if len(sys.argv) >= 3 and not sys.argv[2].startswith("--") else None

    pil = Image.open(tavern_src).convert("RGB")
    color_out = os.path.join(ASSETS_OUT, "tavern_renaissance_color.png")
    pil.save(color_out)
    rgb = np.array(pil)
    print(f"Saved full-res color {color_out} ({rgb.shape[1]}x{rgb.shape[0]})")

    dep = try_depth_anything(pil)
    if dep is None:
        dep = make_architectural_depth(rgb)
    # Match texture flip/orientation cleanly
    dep_u8 = np.clip(dep * 255.0, 0, 255).astype(np.uint8)
    dep_out = os.path.join(ASSETS_OUT, "tavern_renaissance_depth.png")
    Image.fromarray(dep_u8, mode="L").save(dep_out)
    print(f"Saved depth {dep_out}")

    nrm = make_normal_map(rgb, dep)
    nrm_out = os.path.join(ASSETS_OUT, "tavern_renaissance_normal.png")
    Image.fromarray(nrm, mode="RGB").save(nrm_out)
    print(f"Saved normal {nrm_out}")

    if portrait_src and os.path.exists(portrait_src):
        chroma_key_portrait(portrait_src, os.path.join(ASSETS_OUT, "joao_renaissance_portrait.png"))

    # Diagnostic side-by-side contact sheet (Color | Depth | Normal)
    tw, th = 480, int(round(480 * rgb.shape[0] / rgb.shape[1]))
    sheet = Image.new("RGB", (tw * 3, th))
    sheet.paste(pil.resize((tw, th), Image.Resampling.LANCZOS), (0, 0))
    sheet.paste(Image.fromarray(dep_u8).convert("RGB").resize((tw, th), Image.Resampling.LANCZOS), (tw, 0))
    sheet.paste(Image.fromarray(nrm).resize((tw, th), Image.Resampling.LANCZOS), (tw * 2, 0))
    check_p = os.path.join(PREVIEW_OUT, "00_depth_normal_check.png")
    sheet.save(check_p)
    print(f"Saved check sheet {check_p}")


if __name__ == "__main__":
    main()
