#!/usr/bin/env python3
"""
Convert all 302 lossless PNG files under game/public/assets/renaissance/ to
right-sized WebP (zero shader changes required — exact same texture semantics).

Profiles:
  - scenes/*_color.png, towns/*_color.png   -> 1280x720 RGB  WebP q=84
  - scenes/*_normal.png, towns/*_normal.png ->  640x360 RGB  WebP q=85
  - scenes/*_depth.png, towns/*_depth.png   ->  640x360 L    WebP q=90
  - portraits/*.png                         -> max 320px RGBA WebP q=82 alpha=90
  - sea/*.png                               -> max 256px RGBA WebP q=85 alpha=95
  - duel/*.png                              -> orig size RGBA WebP q=88 alpha=95

Safety: every generated .webp is re-opened and .load()-verified before ANY
source .png is deleted.
"""
from __future__ import annotations

import os
import sys
from collections import defaultdict
from PIL import Image, features

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ASSET_DIR = os.path.join(ROOT, "game", "public", "assets", "renaissance")


def fit_max(im: Image.Image, max_dim: int) -> Image.Image:
    w, h = im.size
    m = max(w, h)
    if m <= max_dim:
        return im
    scale = max_dim / m
    return im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)


def convert_one(src: str, dst: str, group: str) -> None:
    name = os.path.basename(src)
    with Image.open(src) as im:
        if group in ("scenes", "towns"):
            if name.endswith("_color.png"):
                out = im.convert("RGB").resize((1280, 720), Image.LANCZOS)
                out.save(dst, "WEBP", quality=84, method=6)
            elif name.endswith("_normal.png"):
                out = im.convert("RGB").resize((640, 360), Image.LANCZOS)
                out.save(dst, "WEBP", quality=85, method=6)
            elif name.endswith("_depth.png"):
                out = im.convert("L").resize((640, 360), Image.LANCZOS)
                out.save(dst, "WEBP", quality=90, method=6)
            else:
                raise ValueError(f"Unexpected file in {group}: {name}")
        elif group == "portraits":
            out = fit_max(im.convert("RGBA"), 320)
            out.save(dst, "WEBP", quality=82, alpha_quality=90, method=6)
        elif group == "sea":
            out = fit_max(im.convert("RGBA"), 256)
            out.save(dst, "WEBP", quality=85, alpha_quality=95, method=6)
        elif group == "duel":
            out = im.convert("RGBA")
            out.save(dst, "WEBP", quality=88, alpha_quality=95, method=6)
        else:
            raise ValueError(f"Unexpected group: {group}")


def main() -> None:
    if not features.check("webp"):
        raise SystemExit("Pillow does not have WebP support enabled.")

    targets: list[tuple[str, str, str]] = []
    for group in ("scenes", "towns", "portraits", "sea", "duel"):
        gdir = os.path.join(ASSET_DIR, group)
        if not os.path.isdir(gdir):
            raise SystemExit(f"Missing directory: {gdir}")
        for fn in sorted(os.listdir(gdir)):
            if not fn.lower().endswith(".png"):
                continue
            src = os.path.join(gdir, fn)
            dst = os.path.join(gdir, os.path.splitext(fn)[0] + ".webp")
            targets.append((group, src, dst))

    if not targets:
        raise SystemExit("No PNG files found under game/public/assets/renaissance/.")

    before_by_group: dict[str, int] = defaultdict(int)
    after_by_group: dict[str, int] = defaultdict(int)
    count_by_group: dict[str, int] = defaultdict(int)

    for idx, (group, src, dst) in enumerate(targets, 1):
        before_by_group[group] += os.path.getsize(src)
        convert_one(src, dst, group)
        # Verify output immediately
        with Image.open(dst) as check_im:
            check_im.load()
            if check_im.format != "WEBP" or check_im.width <= 0 or check_im.height <= 0:
                raise SystemExit(f"Verification failed for {dst}")
        after_by_group[group] += os.path.getsize(dst)
        count_by_group[group] += 1
        if idx % 50 == 0 or idx == len(targets):
            print(f"Converted & verified {idx}/{len(targets)}...", flush=True)

    # All verified -> remove source PNGs
    for _, src, _ in targets:
        os.remove(src)

    tot_before = sum(before_by_group.values())
    tot_after = sum(after_by_group.values())
    print("\n=== Renaissance WebP Optimization Summary ===")
    for group in ("scenes", "towns", "portraits", "sea", "duel"):
        b = before_by_group[group]
        a = after_by_group[group]
        c = count_by_group[group]
        pct = (1.0 - a / b) * 100 if b else 0.0
        print(f"  {group:10s}: {c:3d} files | {b/1048576:6.2f} MB -> {a/1048576:5.2f} MB  (-{pct:.1f}%)")
    pct_tot = (1.0 - tot_after / tot_before) * 100 if tot_before else 0.0
    print(f"  {'TOTAL':10s}: {len(targets):3d} files | {tot_before/1048576:6.2f} MB -> {tot_after/1048576:5.2f} MB  (-{pct_tot:.1f}%)")


if __name__ == "__main__":
    main()
