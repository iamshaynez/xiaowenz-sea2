#!/usr/bin/env python3
"""Compose captured frames into one labelled contact sheet (for quick review).

Usage: contact_sheet.py OUT.png COLS IN1.png IN2.png ...
"""
import sys

from PIL import Image, ImageDraw


def main() -> int:
    out, cols = sys.argv[1], int(sys.argv[2])
    files = sys.argv[3:]
    tw, th = 426, 320
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * tw, rows * (th + 16)), (24, 20, 28))
    d = ImageDraw.Draw(sheet)
    for i, f in enumerate(files):
        im = Image.open(f).convert("RGB").resize((tw - 2, th - 2), Image.NEAREST)
        x, y = (i % cols) * tw, (i // cols) * (th + 16)
        sheet.paste(im, (x + 1, y + 1))
        d.text((x + 4, y + th + 2), f.rsplit("/", 1)[-1], fill=(230, 220, 200))
    sheet.save(out)
    print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
