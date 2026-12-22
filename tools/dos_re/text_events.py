#!/usr/bin/env python3
"""Text events of the unmodified 1994 kernel (observation only; nothing here interprets rules).

Every piece of text the original program writes goes through one pipeline (MAIN.EXE, file segs):

    print_str(bx = DS-relative NUL-terminated string)               0000:4B9C
      -> for each byte: put_char(al)                                0000:49BD
           -> draw_glyph(char, cx = colour << 8 | attr,             0000:46E0
                         ax = x in 8-px cells, dx = y in pixels)

Coordinates are those of the game's 640x400 screens, which the emulator shows starting 40 rows
below the top of its 640x480 frame (so frame y = y + 40 on those screens). The password screen is
laid out differently: its prompt sits in the top rows of the frame. The program is not
deterministic from run to run (random password hint, animation phases).

put_char keeps the text state in DS globals (DS = file seg 0x3815 + exe_base at run time):

    [0x8a1a] x in 4-px cells (0..79)   [0x8a1c] y in pixels (0..400)   [0x8a1e] line height
    [0x8a20] left margin (CR x)        [0x8a22] right wrap bound       [0x8a2a] pending lead byte
    [0x8a26] colour                    [0x8a27] attr (0..7)            [0x8a28] / [0x8a29] extra bytes

In-string codes (verified from the dispatch table at 0000:49D4):

    ESC = r c   goto y = (r-0x20)*8 px, then x = (c-0x20) cells    ESC W   wait for the player
    ESC M n     colour  = n-0x30                                 ESC C n attr    = n-0x30 (0..7)
    ESC B n     [0x8a28] = n-0x30                                ESC R n left margin = n-0x20
    ESC F n     [0x8a29] = n-0x30
    0x07 bell, 0x08 backspace, 0x0A/0x0B newline, 0x0D carriage return, 0x1B escape

A hook on print_str (UW2TRACE v5, string=True) therefore yields the complete semantic text
event: the exact bytes the program printed, where the cursor was when it started and with
which colour. Hooks on draw_glyph yield the per-glyph events (code, x, y, colour) for text that
does not come through print_str (the engine module in 2E09 has its own printers).
"""
from __future__ import annotations

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "dos_extract"))
from koei_tw_codec import decode_koei_tw  # noqa: E402

PRINT_STR, PUT_CHAR, DRAW_GLYPH = (0x0000, 0x4B9C), (0x0000, 0x49BD), (0x0000, 0x46E0)
TEXT_X, TEXT_Y, TEXT_COLOR, TEXT_ATTR = 0x8A1A, 0x8A1C, 0x8A26, 0x8A27
TEXT_MARGIN, TEXT_WRAP, TEXT_EXTRA8, TEXT_EXTRA9 = 0x8A20, 0x8A22, 0x8A28, 0x8A29
# print_str hooks fetch these four DS words at entry. The words overlap byte-wise:
#   [0x8a1a] x   [0x8a1c] y   [0x8a26] colour | attr << 8   [0x8a27] attr | extra8 << 8
FETCH_PRINT_STR = (TEXT_X, TEXT_Y, TEXT_COLOR, TEXT_ATTR)
CELL_W = 8                               # x unit of the text cursor: one half-width cell = 8 px (verified on frames)


def tokenize(raw: bytes) -> list[dict]:
    """Split a raw print_str string into text runs and the codes listed in the module docstring."""
    out: list[dict] = []
    run = bytearray()
    i, n = 0, len(raw)
    while i < n:
        b = raw[i]
        if b == 0x1B and i + 1 < n:
            c = raw[i + 1]
            if run:                                   # the text before a code belongs before it
                out.append({"t": decode_koei_tw(bytes(run))})
                run = bytearray()
            i += 2
            if c == 0x57:                                   # ESC W
                out.append({"wait": True})
            elif c == 0x3D:                                 # ESC = row col (y first, then x)
                if i + 1 < n:
                    out.append({"at": [(raw[i] - 0x20) * 8, (raw[i + 1] - 0x20) * CELL_W]})   # px
                    i += 2
            elif c in (0x42, 0x43, 0x46, 0x4D, 0x52):       # ESC B/C/F/M/R n
                if i < n:
                    key = {0x42: "b", 0x43: "attr", 0x46: "f", 0x4D: "color", 0x52: "margin"}[c]
                    out.append({key: raw[i] - (0x20 if c == 0x52 else 0x30)})
                    i += 1
            else:
                out.append({"esc": c})
            continue
        if b < 0x20:
            if run:
                out.append({"t": decode_koei_tw(bytes(run))})
                run = bytearray()
            out.append({{0x07: "bel", 0x08: "bs", 0x0A: "lf", 0x0B: "lf", 0x0D: "cr"}.get(b, f"ctl{b:02x}"): True})
            i += 1
            continue
        if b >= 0x81 and i + 1 < n:                          # double-byte KOEI-TW character
            run += raw[i:i + 2]
            i += 2
            continue
        run.append(b)
        i += 1
    if run:
        out.append({"t": decode_koei_tw(bytes(run))})
    return out


def plain_text(tokens: list[dict]) -> str:
    """Tokens as readable text: runs joined, line breaks for CR+LF / LF / positioning codes."""
    out: list[str] = []
    pending_cr = False
    for tk in tokens:
        if "t" in tk:
            if pending_cr:
                out.append("\n")
            pending_cr = False
            out.append(tk["t"])
        elif tk.get("cr"):
            pending_cr = True
        elif tk.get("lf"):
            out.append("\n")
            pending_cr = False
        elif "at" in tk:
            out.append("\n" if out else "")
    return "".join(out).strip("\n")


def string_event(rec: dict, raw: bytes, exe_base: int) -> dict:
    """Semantic text event for one print_str hit (record + captured string)."""
    cs, ip = rec["stack"][1], rec["stack"][0]
    x, y, cpair, apair = rec["fetch"][:4]
    color, attr, extra8 = cpair & 0xFF, apair & 0xFF, apair >> 8     # [0x8a26], [0x8a27], [0x8a28]
    toks = tokenize(raw)
    return {"seg": rec["ds"], "off": rec["bx"], "caller": f"{cs - exe_base:04X}:{ip:04X}",
            "x": x * CELL_W, "y": y, "color": color, "extra8": extra8, "attr": attr & 0xFF,
            # the byte draw_glyph receives as its colour: extra8 (ESC B) when set, else colour (ESC M)
            "glyph_color": extra8 if extra8 else color,
            "text": plain_text(toks), "tokens": toks, "raw": raw.hex(),
            "ticks": rec["ticks"]}


def glyph_event(rec: dict) -> dict:
    """One draw_glyph hit -> {code (KOEI-TW), x (px), y (px), color, attr, chr}.

    put_char calls it near: `mov ax,[x]; mov dx,[y]; mov bx,cx; mov si,cx; push cs; push di;
    call draw_glyph` with cx = colour byte << 8 | attr, di = the character. At entry the stack is
    near return offset, the pushed CS, the character (draw_glyph reads it as [bp+6])."""
    code = rec["stack"][2]
    return {"code": code, "x": rec["ax"] * CELL_W, "y": rec["dx"],
            "color": rec["bx"] >> 8, "attr": rec["bx"] & 0xFF,
            "chr": decode_koei_tw(bytes([code >> 8, code & 0xFF])) if code >= 0x100 else decode_koei_tw(bytes([code]))}
