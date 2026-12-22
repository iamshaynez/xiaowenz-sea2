#!/usr/bin/env python3
"""Visual check of glyph events against the frame the original program produced.

    glyph_cells.py <tag>.text.jsonl [max_cells]

For every step that recorded draw_glyph events, the cells (x, y, 16x16) are cropped from the next
raw framebuffer (out/dos_ref/*_raw.png, 640x480; the 640x400 game screens start 40 rows down) and tiled in event order
into out/dos_ref/glyph_cells_<step>.png; the decoded characters are printed in the same order.
A correct tile shows exactly the printed character: that proves code, x unit and y offset.
"""
import json
import os
import sys

from PIL import Image

OUT = "/Volumes/XW2TB/Development/xiaowenz-sea2/out/dos_ref"
FRAME_TOP = 40        # the game's 640x400 screens start 40 rows below the top of the emulator's 640x480 frame
                      # (the password screen is laid out differently: its prompt is in the top rows)


def main() -> int:
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(OUT, "traces", "txt_joao.text.jsonl")
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else 80
    rows = [json.loads(l) for l in open(path, encoding="utf-8")]
    for i, r in enumerate(rows):
        # glyphs drawn by a step are on screen from the next screenshot on
        raw = next((x["raw"] for x in rows[i:] if x.get("raw")), None)
        glyphs = [e for e in r["events"] if e["kind"] == "glyph"][:limit]
        if not glyphs or not raw:
            continue
        im = Image.open(raw).convert("RGB")
        sheet = Image.new("RGB", (len(glyphs) * 18, 18), (255, 0, 255))
        for i, e in enumerate(glyphs):
            y = e["y"] + FRAME_TOP
            sheet.paste(im.crop((e["x"], y, e["x"] + 16, y + 16)), (i * 18 + 1, 1))
        sheet = sheet.resize((sheet.width * 3, sheet.height * 3), Image.NEAREST)
        out = os.path.join(OUT, f"glyph_cells_{r['step']:02d}.png")
        sheet.save(out)
        print(f"step {r['step']} ({r['action']}) frame {os.path.basename(raw)} -> {os.path.basename(out)}")
        print("   " + "".join(e["chr"] if e["chr"] else "?" for e in glyphs))
        print("   " + " ".join(f"{e['x']},{e['y']}" for e in glyphs[:12]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
