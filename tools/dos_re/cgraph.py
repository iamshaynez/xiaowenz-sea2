#!/usr/bin/env python3
"""Call tree from given functions (static, direct calls only).

    cgraph.py <seg:off|name> [depth=3] [min_size=0]

Each line: function, its size in bytes and, indented, what it calls. Functions called by more
than `show_fanin` others (library-like helpers) are still listed; use min_size to hide leaf
helpers. Indirect calls (tables) are not followed: `fptr.py <table>` lists those tables."""
import __main__
import sys

sys.path.insert(0, '/Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_re')
import exe_map  # noqa: E402


def calls_of(m, e, end):
    """Distinct direct call targets of the function [e, end), in order of first call."""
    out, seen = [], set()
    for fo in sorted(m["code"]):
        if fo < e or fo >= end:
            continue
        insn = m["code"][fo]
        if insn.mnemonic in ("call", "lcall"):
            e0 = exe_map.fn_of(fo)[0]
            cseg = m["canon"].get(e0, (fo >> 4, fo & 15))[0]
            t = exe_map.target_of(insn, fo, cseg)
            if t is None:
                continue
            t2 = exe_map.fn_of(t)[0]
            if t2 not in seen:
                seen.add(t2)
                out.append(t2)
    return out


def main():
    m = exe_map.build()
    starts = m["starts"]
    import bisect

    def size(e):
        i = bisect.bisect_right(starts, e)
        return (starts[i] if i < len(starts) else len(m["img"])) - e

    roots = [exe_map.parse(a) if ":" in a else exe_map.parse(next(k for k, v in m["names"].items() if v == a)) for a in sys.argv[1:2] or ["0FEA:76A6"]]
    depth = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    min_size = int(sys.argv[3]) if len(sys.argv) > 3 else 0

    def walk(e, d, path):
        seg, off = m["canon"].get(e, (e >> 4, e & 15))
        nm = m["names"].get(f"{seg:04X}:{off:04X}", "")
        print("  " * d + f"{seg:04X}:{off:04X}{' ' + nm if nm else ''} [{size(e)}B]" + ("  (recursive)" if e in path else ""))
        if d >= depth or e in path or size(e) < min_size:
            return
        for t in calls_of(m, e, e + size(e)):
            walk(t, d + 1, path + [e])

    for r in roots:
        walk(r, 0, [])


if __name__ == "__main__":
    main()
