#!/usr/bin/env python3
"""Export individual 1994 DOS KAO.LZW portraits (#00, #01, #02, #04) and a 2x2 NB3 ref sheet."""
import os
import sys
import numpy as np
from PIL import Image

sys.path.insert(0, "/Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_extract")
from extract_preview import unpack_ls11

OUT_ASSETS = "/Volumes/XW2TB/Development/xiaowenz-sea2/demos/demo-a-complete/assets"
OUT_REF = "/Volumes/XW2TB/Development/xiaowenz-sea2/out/demos/plan_a_complete"
os.makedirs(OUT_ASSETS, exist_ok=True)
os.makedirs(OUT_REF, exist_ok=True)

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

def main():
    _, kao = unpack_ls11("KAO.LZW")
    targets = [0, 1, 2, 4]  # Joao, Catalina, Rocco, Merchant/Innkeeper
    imgs = {}
    for idx in targets:
        im = decode_kao(kao[idx])
        im_scaled = im.resize((192, 240), Image.NEAREST)
        out_p = os.path.join(OUT_ASSETS, f"dos_kao_{idx:02d}.png")
        im_scaled.save(out_p)
        imgs[idx] = im

    # Compose crisp 2x2 reference sheet (800x1000) with thin neutral divider for NB3 HD portrait reforge
    pw, ph = 384, 480
    gap = 16
    sheet = Image.new("RGB", (pw * 2 + gap * 3, ph * 2 + gap * 3), (36, 30, 38))
    positions = [(0, gap, gap), (1, gap * 2 + pw, gap), (2, gap, gap * 2 + ph), (4, gap * 2 + pw, gap * 2 + ph)]
    for idx, x, y in positions:
        sheet.paste(imgs[idx].resize((pw, ph), Image.NEAREST), (x, y))
    ref_path = os.path.join(OUT_REF, "ref_portraits_2x2.png")
    sheet.save(ref_path)
    print(f"Exported 4 DOS portraits to {OUT_ASSETS} and 2x2 sheet ({sheet.size}) to {ref_path}")

if __name__ == "__main__":
    main()
