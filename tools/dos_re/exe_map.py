#!/usr/bin/env python3
"""Static function map of MAIN.EXE (MS C 6.0, large model) for the unmodified 1994 kernel.

Function entries are the targets of far calls (`lcall`, 9A xx xx xx xx) and near calls
(`call rel16`, E8) found by a byte-pattern sweep of the load image; a function spans from its
entry to the next entry in the same 64 KiB segment. Good enough to answer "which function is
CS:IP in" and "who calls whom", which is all the dynamic tracing needs.

    exe_map.py fn FE9:3EE0 [FE9:4467 ...]     function(s) containing the addresses
    exe_map.py callers FE9:3EE0               call sites that target the function entry
    exe_map.py callees FE9:3EE0               functions called from inside
    exe_map.py hot FE9:3EE0 1BB3:BC50 ...     map a sampled (cs, ip) list to functions
    exe_map.py find 0FEA:3EE0                 (same as fn; file segment, not runtime)

Addresses in arguments are FILE segments (runtime segment = exe_base + file segment) with
16-bit offsets. Names come from tools/dos_re/exe_names.json (grown while reverse-engineering).
"""
from __future__ import annotations

import bisect
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dosbox_session import DosSession  # noqa: E402

HDR = 0x5200
# First bytes of a plausible function start (MS C prologue, register/sreg saves, flag ops, thunks).
PROLOGUE = set([0x55, 0x06, 0x0E, 0x16, 0x1E, 0xFC, 0xFD, 0xFA, 0xFB, 0xE9, 0xEA, 0x9A] + list(range(0x50, 0x58)))
CODE_SEGS = {0x0000, 0x0FEA, 0x1FD9, 0x2E09}      # segments that hold code (from the far pointers in the image)
NAMES_PATH = os.path.join(HERE, "exe_names.json")
_cache: dict | None = None


def load_names() -> dict:
    try:
        return json.load(open(NAMES_PATH, encoding="utf-8"))
    except FileNotFoundError:
        return {}


def build() -> dict:
    """Code discovery by recursive descent.

    Seeds: the EXE entry point and every far pointer of the form `lcall seg:off` found by a byte
    sweep (false seeds in data die after a few garbage instructions). From each seed instructions
    are decoded and followed (jumps, calls, fall-through) until a terminating or indirect
    transfer. Function entries are the targets of direct calls; a function spans from its entry
    to the next entry. Addresses are linear 20-bit (= load-image file offset); `canon` keeps the
    seg:off of the far pointer that first referenced each entry so addresses print the way the
    program spells them (e.g. 0FEA:3EE0)."""
    global _cache
    if _cache is not None:
        return _cache
    from capstone import Cs, CS_ARCH_X86, CS_MODE_16
    raw = open(DosSession.MAIN_EXE, "rb").read()
    img = raw[HDR:]
    n = len(img)
    md = Cs(CS_ARCH_X86, CS_MODE_16)
    e_cs, e_ip = struct.unpack_from("<HH", raw, 0x16)
    canon: dict[int, tuple[int, int]] = {e_cs * 16 + e_ip: (e_cs, e_ip)}
    seeds: list[tuple[int, int, int]] = [(e_cs * 16 + e_ip, e_cs, e_ip)]      # (linear, seg, off)
    i = 0
    while i < n - 5:
        if img[i] == 0x9A:
            off, seg = struct.unpack_from("<HH", img, i + 1)
            t = seg * 16 + off
            # Only pointers into the four code segments whose target starts like a function:
            # `9A` also occurs in data, and a garbage seed would mark data as code.
            if t < n and seg in CODE_SEGS and img[t] in PROLOGUE:
                seeds.append((t, seg, off))
                canon.setdefault(t, (seg, off))
        i += 1
    code: dict[int, object] = {}                 # instruction start -> insn
    sites: list[tuple[int, int, bool]] = []      # (call site, target, far)
    indirect: list[int] = []                     # indirect transfer sites
    entries: set[int] = {e_cs * 16 + e_ip}
    work = list(seeds)
    # Far pointers in the data (menu/facility/scene handler tables): their segment words are
    # fix-ups, so the relocation table of the EXE header says exactly where they are.
    n_rel, = struct.unpack_from("<H", raw, 6)
    tab, = struct.unpack_from("<H", raw, 24)
    tables: list[tuple[int, int, int]] = []        # (where, target, segment of the pointer)
    for i in range(n_rel):
        r, sg = struct.unpack_from("<HH", raw, tab + 4 * i)
        a = sg * 16 + r - 2
        if a < 0 or a + 4 > n:
            continue
        off, seg = struct.unpack_from("<HH", img, a)
        t = seg * 16 + off
        if seg in CODE_SEGS and t < n and img[t] in PROLOGUE:
            tables.append((a, t, seg))
            entries.add(t)
            canon.setdefault(t, (seg, off))
            work.append((t, seg, 0))
    def drain():
        while work:
            fo, cseg, _ = work.pop()
            if not (0 <= fo < n):
                continue
            while 0 <= fo < n:
                if fo in code:
                    break
                try:
                    insn = next(md.disasm(img[fo:fo + 8], (fo - cseg * 16) & 0xFFFF, count=1))
                except StopIteration:
                    break
                code[fo] = insn
                m = insn.mnemonic
                nxt = fo + insn.size
                if m in ("lcall", "call"):
                    t = target_of(insn, fo, cseg)
                    if t is None:
                        indirect.append(fo)
                        break
                    sites.append((fo, t, m == "lcall"))
                    entries.add(t)
                    if m == "lcall":
                        tseg = int(insn.op_str.split(",")[0], 16)
                    else:
                        tseg = cseg                    # a near call never leaves CS
                    canon.setdefault(t, (tseg, t - tseg * 16))
                    work.append((t, tseg, 0))
                    fo = nxt
                    continue
                if m == "jmp":
                    if "[" in insn.op_str or "far" in insn.op_str or "0x" not in insn.op_str:
                        indirect.append(fo)
                        break
                    fo = target_of(insn, fo, cseg)
                    continue
                if m.startswith("j"):
                    t = target_of(insn, fo, cseg)
                    if t is not None:
                        work.append((t, cseg, 0))
                    fo = nxt
                    continue
                if m in ("ret", "retf", "iret", "hlt"):
                    break
                fo = nxt

    drain()
    # Compiled code is laid out function after function: whatever follows a return or an
    # unconditional jump is the next function, even when it is only reached indirectly.
    # Re-seed there until no new instruction appears (garbage seeds die on their own).
    for _ in range(64):
        before = len(code)
        for addr in sorted(code):
            insn = code[addr]
            if insn.mnemonic not in ("ret", "retf", "jmp", "iret"):
                continue
            nxt = addr + insn.size
            while nxt < n and img[nxt] == 0x90 and nxt not in code:    # alignment padding
                nxt += 1
            if nxt >= n or nxt in code or img[nxt] not in PROLOGUE:
                continue
            seg = canon.get(fn_of_cached(addr, sorted(entries)), (None, 0))[0]
            if seg is None or not (seg * 16 <= nxt < seg * 16 + 0x10000):
                continue
            canon.setdefault(nxt, (seg, nxt - seg * 16))
            work.append((nxt, seg, 0))
        drain()
        if len(code) == before:
            break
    # Home segments for entries only reached by near calls (caller and callee share a 64 KiB window).
    order = sorted(entries)
    for _ in range(8):
        added = 0
        for site, t, far in sites:
            if far:
                continue
            known = None
            for x in (fn_of_cached(t, order), fn_of_cached(site, order)):
                if x in canon:
                    known = canon[x][0]
                    break
            if known is None:
                continue
            for x in (site, t):
                e = fn_of_cached(x, order)
                if e not in canon and known * 16 <= e < known * 16 + 0x10000:
                    canon[e] = (known, e - known * 16)
                    added += 1
        if not added:
            break
    # A direct call target is a function start, so it must follow a terminator (or non-code).
    # Targets in the middle of a function come from garbage decode paths: drop them.
    term = {"ret", "retf", "jmp", "iret", "hlt"}
    prev_end: dict[int, int] = {}
    for a, insn in code.items():
        prev_end[a + insn.size] = a
    for e in list(entries):
        if e in canon or e not in code:
            continue
        a = prev_end.get(e)
        if a is not None and code[a].mnemonic not in term:
            entries.discard(e)
    sites = [(a, t, f) for a, t, f in sites if t in entries]
    # Addresses that received a name (exe_names.json) are function entries too: several were found
    # dynamically (hook targets) and are only reached through paths the scan does not follow.
    for k, _ in load_names().items():
        try:
            lin = parse(k)
        except ValueError:
            continue
        if lin < n:
            entries.add(lin)
            canon.setdefault(lin, (int(k.split(":")[0], 16), int(k.split(":")[1], 16)))
    starts = sorted(entries)
    _cache = {"img": img, "starts": starts, "sites": sites, "names": load_names(), "canon": canon, "code": code, "indirect": indirect,
              "tables": tables}
    return _cache


def fn_of_cached(fo: int, order: list[int]) -> int:
    """Largest known entry <= fo."""
    i = bisect.bisect_right(order, fo) - 1
    return order[i] if i >= 0 else fo


def target_of(insn, fo: int, cseg: int) -> int | None:
    """Linear target of a direct call/jump at fo (capstone prints lcall as `seg, off`)."""
    try:
        ops = [int(x, 16) for x in insn.op_str.replace("far", "").split(",")]
    except ValueError:
        return None
    if insn.mnemonic == "lcall":
        return ops[0] * 16 + ops[1]
    return cseg * 16 + (ops[0] & 0xFFFF)      # capstone does not wrap near targets at 64 KiB


def fn_of(fo: int) -> tuple[int, int, int]:
    """(entry, end, index) of the function containing file offset fo, or (fo, fo, -1)."""
    m = build()
    starts = m["starts"]
    i = bisect.bisect_right(starts, fo) - 1
    if i < 0:
        return fo, fo, -1
    e = starts[i]
    end = starts[i + 1] if i + 1 < len(starts) else len(m["img"])
    return e, end, i


def key(fo: int) -> str:
    seg, off = build()["canon"].get(fo, (None, fo))
    return f"{seg:04X}:{off:04X}" if seg is not None else f"@{fo:05X}"


def fmt(fo: int) -> str:
    """Display a file offset as seg:off relative to the canonical segment of its function."""
    m = build()
    e, _, _ = fn_of(fo)
    seg = m["canon"].get(e, (None, 0))[0]
    name = m["names"].get(key(e)) if e != fo else m["names"].get(key(fo))
    if seg is None or not (seg * 16 <= fo < seg * 16 + 0x10000):
        return f"@{fo:05X}" + (f" ({name})" if name else "")
    return f"{seg:04X}:{fo - seg * 16:04X}" + (f" ({name})" if name else "")


def parse(a: str) -> int:
    seg, off = a.split(":")[:2]
    return int(seg, 16) * 16 + int(off, 16)


def cmd_fn(args: list[str]) -> None:
    m = build()
    for a in args:
        lin = parse(a)
        e, end, idx = fn_of(lin)
        name = m["names"].get(key(e), "")
        callers = sorted({s for s, t, _ in m["sites"] if t == e})
        print(f"{a} -> function {key(e)}{(' (' + name + ')') if name else ''} size {end - e} bytes")
        print(f"   callers ({len(callers)}): " + ", ".join(fmt(c) for c in callers[:24]) + (" ..." if len(callers) > 24 else ""))


def cmd_callers(args: list[str]) -> None:
    m = build()
    for a in args:
        lin = parse(a)
        sites = sorted({(s, far) for s, t, far in m["sites"] if t == lin})
        print(f"{fmt(lin)}: {len(sites)} call site(s)")
        for s, far in sites[:60]:
            print(f"   {'lcall' if far else 'call '} at {fmt(s)}   in {fmt(fn_of(s)[0])}")


def cmd_callees(args: list[str]) -> None:
    m = build()
    for a in args:
        lin = parse(a)
        e, end, _ = fn_of(lin)
        out: dict[int, list[tuple[int, bool]]] = {}
        for s, t, far in m["sites"]:
            if e <= s < end:
                out.setdefault(t, []).append((s, far))
        print(f"{fmt(e)}..+{end - e} calls {len(out)} function(s):")
        for t, ss in sorted(out.items()):
            print(f"   {'lcall' if any(f for _, f in ss) else 'call '} {fmt(t)}  x{len(ss)} from " + ", ".join(fmt(x[0]) for x in ss[:4]))


def cmd_hot(args: list[str]) -> None:
    """Map sampled cs:ip pairs (seg:off[:count]) to functions with aggregated samples."""
    agg: dict[int, int] = {}
    for a in args:
        parts = a.split(":")
        cnt = int(parts[2]) if len(parts) == 3 else 1
        lin = int(parts[0], 16) * 16 + int(parts[1], 16)
        agg[lin] = agg.get(lin, 0) + cnt
    per_fn: dict[int, int] = {}
    for lin, c in agg.items():
        e, _, _ = fn_of(lin)
        per_fn[e] = per_fn.get(e, 0) + c
    for e, c in sorted(per_fn.items(), key=lambda kv: -kv[1]):
        print(f"{c:6d}  {fmt(e)}")


def cmd_dis(args: list[str]) -> None:
    m = build()
    for a in args:
        fo = parse(a)
        e, end, _ = fn_of(fo)
        seg = m["canon"].get(e, (None, 0))[0]
        n = min(end - fo, 140)
        print(f"; {a} (function {fmt(e)}, {end - e} bytes)")
        addr = fo
        while addr < fo + n:
            insn = m["code"].get(addr)
            if insn is None:
                print(f"{addr:05X}h  {m['img'][addr]:02x}             (not reached by the code scan)")
                addr += 1
                continue
            mark = "  <entry" if addr == e else ("  <" if addr == fo else "")
            extra = ""
            if insn.mnemonic in ("call", "lcall"):
                t = target_of(insn, addr, seg if seg is not None else addr // 16)
                if t is not None:
                    extra = f"   ;; -> {fmt(t)}"
            name = f"{seg:04X}:{(addr - seg * 16) & 0xFFFF:04X}" if seg is not None else f"{addr:05X}h"
            print(f"{name}  {insn.bytes.hex():<14s} {insn.mnemonic} {insn.op_str}{mark}{extra}")
            addr += insn.size


def cmd_range(args: list[str]) -> None:
    """Linear disassembly of [first, last) (seg:off addresses in the same 64 KiB segment), no function limit."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_16
    m = build()
    md = Cs(CS_ARCH_X86, CS_MODE_16)
    def addr(a: str) -> tuple[int, int]:
        """'SSSS:OOOO' -> (linear, segment); a bare offset keeps the segment of the first address."""
        if ":" in a:
            sg, of = a.split(":")
            return int(sg, 16) * 16 + int(of, 16), int(sg, 16)
        return parse(a), 0

    a0, seg = addr(args[0])
    if len(args) > 1:
        a1 = parse(args[1]) if ":" in args[1] else seg * 16 + int(args[1], 16)
    else:
        a1 = a0 + 0x100
    img = m["img"]
    # decode with in-segment offsets as addresses, like build(), so capstone's near targets are in-segment too
    for insn in md.disasm(img[a0:a1], (a0 - seg * 16) & 0xFFFF):
        addr = seg * 16 + insn.address
        extra = ""
        if insn.mnemonic in ("call", "lcall", "jmp", "ljmp"):
            t = target_of(insn, addr, seg)
            if t is not None:
                extra = f"   ;; -> {fmt(t)}"
        nm = m["names"].get(key(addr), "")
        print(f"{seg:04X}:{insn.address:04X}  {insn.bytes.hex():<14s} {insn.mnemonic} {insn.op_str}{'  <' + nm + '>' if nm else ''}{extra}")


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("fn", "callers", "callees", "hot", "dis", "find", "range"):
        print(__doc__)
        sys.exit(1)
    {"fn": cmd_fn, "find": cmd_fn, "callers": cmd_callers, "callees": cmd_callees, "hot": cmd_hot, "dis": cmd_dis, "range": cmd_range}[sys.argv[1]](sys.argv[2:])
