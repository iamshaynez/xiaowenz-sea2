#!/usr/bin/env python3
"""Read the Ghidra decompilation of MAIN.EXE the way the other tools name things.

    decomp.py build                          (re)build out/ghidra/decomp.c from decomp_raw.c (after run_decomp.sh)
    decomp.py fn 0FEA:7042 [0FEA:723C ...]   decompiled C of those functions (file seg:off, or a name)
    decomp.py grep REGEX [REGEX ...]         functions whose C matches every regular expression
    decomp.py xref DG[0xcb8] [...]           functions that touch those DGROUP variables
    decomp.py callers 0FEA:7042              functions whose C calls it
    decomp.py list [TEXT]                    function index (address / name / size) containing TEXT

Ghidra loads the image at segment 0x1000 (file segment s = Ghidra segment s + 0x1000) and is told
that DS = DGROUP (file segment 3815), so DS-relative references come out as DAT_4815_xxxx; this
prints them DG[0xxxx] (offset in DGROUP). Functions are named from tools/dos_re/exe_names.json
when known, otherwise sub_<seg>_<off>. Input: tools/dos_re/ghidra/run_decomp.sh.
"""
from __future__ import annotations

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import exe_map  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
RAW = os.path.join(ROOT, "out", "ghidra", "decomp_raw.c")
OUT = os.path.join(ROOT, "out", "ghidra", "decomp.c")
LOAD_SEG = 0x1000                    # Ghidra segment of file segment 0
HEADER = re.compile(r"// ===== ([0-9a-f]+):([0-9a-f]+) (\S+) \((\d+) bytes\)")
TOKEN = re.compile(r"\b(thunk_)?(FUN|DAT|LAB)_([0-9a-f]{1,4})_([0-9a-f]{1,4})\b")


def gh_to_key(seg_hex: str, off_hex: str) -> tuple[str, int, int]:
    seg, off = int(seg_hex, 16) - LOAD_SEG, int(off_hex, 16)
    return f"{seg:04X}:{off:04X}", seg, off


def load_raw() -> list[tuple[str, str, str, list[str]]]:
    funcs, cur = [], None
    for line in open(RAW, encoding="utf-8", errors="replace"):
        m = HEADER.match(line)
        if m:
            key, _, _ = gh_to_key(m.group(1), m.group(2))
            cur = [key, m.group(3), m.group(4), []]
            funcs.append(cur)
            continue
        if line.startswith("// block ") or line.startswith("// image base"):
            continue
        if cur is not None:
            cur[3].append(line.rstrip("\n"))
    if not funcs:
        raise SystemExit(f"nothing in {RAW} (run tools/dos_re/ghidra/run_decomp.sh first)")
    return funcs


def names() -> dict:
    return exe_map.build()["names"]


def title_of(key: str, nm: dict) -> str:
    if key in nm:
        return f"{key} {nm[key]}"
    seg, off = key.split(":")
    return f"{key} sub_{seg}_{off}"


def convert() -> int:
    nm = names()

    def sub(m: re.Match) -> str:
        thunk, kind, seg_hex, off_hex = m.groups()
        key, seg, off = gh_to_key(seg_hex, off_hex)
        if kind == "FUN":
            return (thunk or "") + (nm[key] if key in nm else f"sub_{seg:04X}_{off:04X}")
        if kind == "DAT" and seg == 0x3815:
            return f"DG[0x{off:x}]"
        return m.group(0)

    funcs = load_raw()
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("// MAIN.EXE decompiled with Ghidra. Addresses are file seg:off; DG[0x..] = DGROUP variable (DS offset).\n")
        for key, gname, size, text in funcs:
            f.write(f"// ===== {title_of(key, nm)}  ({size} bytes)\n")
            for line in text:
                f.write(TOKEN.sub(sub, line) + "\n")
    print(f"{len(funcs)} functions -> {OUT}")
    return 0


def functions() -> list[tuple[str, str, str]]:
    """[(title, key, text)] from the converted file."""
    out, title, key, buf = [], None, None, []
    for line in open(OUT, encoding="utf-8"):
        m = re.match(r"// ===== ([0-9A-F]{4}:[0-9A-F]{4}) (.*?)  \(\d+ bytes\)", line)
        if m:
            if title is not None:
                out.append((title, key, "".join(buf)))
            title, key, buf = f"{m.group(1)} {m.group(2)}", m.group(1), []
        elif title is not None:
            buf.append(line)
    if title is not None:
        out.append((title, key, "".join(buf)))
    return out


def main() -> int:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "build"
    if cmd == "build" or not os.path.exists(OUT) or os.path.getmtime(OUT) < os.path.getmtime(RAW):
        convert()
        if cmd == "build":
            return 0
    funcs = functions()
    nm = names()

    def resolve(a: str) -> str:
        """'0FEA:7042' or a known function name -> its key."""
        if ":" in a:
            seg, off = a.upper().split(":")
            return f"{int(seg, 16):04X}:{int(off, 16):04X}"
        hits = [k for k, v in nm.items() if v == a]
        if len(hits) != 1:
            raise SystemExit(f"{a!r}: {len(hits)} functions with that name")
        return hits[0]

    def sub_name(key: str) -> str:
        return nm.get(key) or f"sub_{key.split(':')[0]}_{key.split(':')[1]}"

    if cmd == "fn":
        for a in sys.argv[2:]:
            want = resolve(a)
            for title, key, text in funcs:
                if key == want:
                    print(f"// ===== {title}\n{text}")
    elif cmd in ("grep", "xref"):
        pats = [re.compile(p if cmd == "grep" else re.escape(p), re.I) for p in sys.argv[2:]]
        n = 0
        for title, key, text in funcs:
            if all(p.search(text) for p in pats):
                n += 1
                print(title)
        print(f"{n} function(s)")
    elif cmd == "callers":
        targets = {resolve(a): sub_name(resolve(a)) for a in sys.argv[2:]}
        for title, key, text in funcs:
            called = [t for t in targets.values() if re.search(r"\b" + re.escape(t) + r"\(", text)]
            if called:
                print(f"{title}  ->  {', '.join(called)}")
    elif cmd == "list":
        sub_s = sys.argv[2].lower() if len(sys.argv) > 2 else ""
        for title, key, text in funcs:
            if sub_s in title.lower():
                print(title)
    return 0


if __name__ == "__main__":
    sys.exit(main())
