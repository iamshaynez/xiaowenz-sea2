#!/usr/bin/env python3
"""Ancestor chain: which functions (transitively) call the function containing the given address.

    ancestors.py 0FEA:B475 [0000:AD21 ...]

Reads the static call graph of MAIN.EXE (exe_map.py); addresses are file seg:off. Used to find the
scene a function belongs to (the battle loop 0000:AD20 is reached only from 0000:FCF9, ...).
"""
import os
import sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import exe_map
m = exe_map.build()
starts = sorted(m['starts'])
names = m['names']
def func(fo):
    best = None
    for s in starts:
        if s <= fo: best = s
        else: break
    return best
def key(fo):
    seg, off = m['canon'].get(fo, (fo >> 4, fo & 15))
    if seg * 16 + off != fo: seg, off = fo >> 4, fo & 15
    return f"{seg:04X}:{off:04X}"
sites = m['sites']
for a in sys.argv[1:]:
    seg, off = a.split(':'); fo = int(seg,16)*16+int(off,16)
    f = func(fo)
    chain = [[f]]
    seen = {f}
    for depth in range(8):
        nxt = []
        for g in chain[-1]:
            for (site, target, near) in sites:
                if target == g:
                    c = func(site)
                    if c is not None and c not in seen:
                        seen.add(c); nxt.append(c)
        if not nxt: break
        chain.append(sorted(nxt))
    print(f"{a} in {key(f)} {names.get(key(f),'')}")
    for d, lvl in enumerate(chain[1:], 1):
        print(f"  {'  '*d}<- " + ", ".join(f"{key(x)}{(' '+names[key(x)]) if key(x) in names else ''}" for x in lvl[:12]) + (" ..." if len(lvl)>12 else ""))
