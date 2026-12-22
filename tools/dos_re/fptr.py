#!/usr/bin/env python3
"""Far-pointer tables in DGROUP (menu handlers, scene tables): `fptr.py <DG offset hex> [count]`.

The segment words of these tables are fix-ups (relocation entries), so they are read from the
relocation table of MAIN.EXE, not from the raw image. Output: entry index, where it points (file
seg:off), and the function's name when known."""
import struct
import sys

sys.path.insert(0, '/Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_re')
import exe_map  # noqa: E402

DGROUP = 0x3815
IMG = open(exe_map.DosSession.MAIN_EXE, 'rb').read()
HDR = exe_map.HDR
BODY = IMG[HDR:]
_n, = struct.unpack('<H', IMG[6:8])
_taboff, = struct.unpack('<H', IMG[24:26])
RELOC = set()
for _i in range(_n):
    _r, _seg = struct.unpack('<HH', IMG[_taboff + 4 * _i:_taboff + 4 * _i + 4])
    RELOC.add(_seg * 16 + _r)            # linear address of the segment word (entries are not normalised)


def farptr(dg_off):
    """Far pointer stored at DGROUP+dg_off as (seg, off) or None when its segment word is not a fix-up."""
    a = DGROUP * 16 + dg_off
    off, seg = struct.unpack_from('<HH', BODY, a)
    return (seg, off) if (a + 2) in RELOC else None


def name(seg, off):
    k = f"{seg:04X}:{off:04X}"
    return exe_map.build()['names'].get(k, '')


def main():
    start = int(sys.argv[1], 16)
    count = int(sys.argv[2]) if len(sys.argv) > 2 else 16
    for i in range(count):
        p = farptr(start + 4 * i)
        if p is None:
            print(f"[{i:2d}] DG+{start + 4 * i:#06x}: not a far pointer")
            continue
        seg, off = p
        print(f"[{i:2d}] DG+{start + 4 * i:#06x}: {seg:04X}:{off:04X}  {name(seg, off)}")


if __name__ == '__main__':
    main()
