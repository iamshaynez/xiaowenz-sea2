"""Cross-reference helper over MAIN.EXE: far pointers (relocation table) and code immediates (exe_map's scan).

    xref.py ptrs <seg> [seg_hi]      far pointers in the image whose segment is in the range
    xref.py imm <value>              instructions whose immediate equals value (DGROUP offsets, constants)
    xref.py str <off> [n]            NUL-terminated string(s) in DGROUP at DS offset (format strings, names)
    xref.py dw <off> <n>             16-bit words in DGROUP at DS offset
    xref.py dptr <value>             far pointers in the data whose 16-bit offset equals value
    xref.py dis|callers|callees ...  passed to exe_map

DGROUP (MS C large model: DS stays on it, so near pointers are 16-bit offsets into it) starts at
file segment 3815 (observed DS); the 'C:' file-name table is at DGROUP+0x970 (file seg 38AC).
"""
import re
import struct
import sys

sys.path.insert(0, '/Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_re')
import exe_map  # noqa: E402

IMG = open(exe_map.DosSession.MAIN_EXE, 'rb').read()
HDR = exe_map.HDR
BODY = IMG[HDR:]
DGROUP = 0x3815
_n, = struct.unpack('<H', IMG[6:8])
_taboff, = struct.unpack('<H', IMG[24:26])
# relocation entries are (offset, segment) of the segment word; the far pointer is at offset - 2
FP = []
for _i in range(_n):
    _r, _seg = struct.unpack('<HH', IMG[_taboff + 4 * _i:_taboff + 4 * _i + 4])
    _off, = struct.unpack_from('<H', BODY, _r - 2)
    FP.append((_r - 2, _seg, _off))


def name(fo):
    seg, off = exe_map.build()['canon'].get(fo, (fo >> 4, fo & 15))
    return f"{seg:04X}:{off:04X}"


def code():
    m = exe_map.build()
    for fo in sorted(m['code']):
        yield fo, m['code'][fo]


def ptrs(lo, hi=None):
    hi = lo if hi is None else hi
    for o, s, off in FP:
        if lo <= s <= hi:
            print(f"data {o >> 4:04X}:{o & 15:04X}  -> {s:04X}:{off:04X}")


def dptr(v):
    """Far pointers in the data (callback/handler tables) whose offset equals v."""
    for o, s, off in FP:
        if off == v:
            tgt_seg, tgt_off = s, off
            f = exe_map.fn_of(tgt_seg * 16 + tgt_off)
            print(f"data {o >> 4:04X}:{o & 15:04X}  -> {s:04X}:{off:04X}   function {exe_map.fmt(f[0])}")


def imm(v):
    pat = re.compile(r'(^|[^0-9a-f])0x' + format(v, 'x') + r'($|h|[^0-9a-f])', re.I)
    for fo, ins in code():
        if pat.search(' ' + ins.op_str + ' '):
            print(f"{name(fo)}  {ins.mnemonic} {ins.op_str}   (in {exe_map.fmt(exe_map.fn_of(fo)[0])})")




def dstr(off, n=1):
    """NUL-terminated strings in DGROUP at DS offset `off` (file segment of DGROUP + offset)."""
    base = DGROUP * 16
    for k in range(n):
        a = base + off
        e = BODY.index(b'\0', a)
        print(f"DG+{off + (a - base - off) * k:#06x}: {BODY[a:e]!r}  ->  {BODY[a:e].decode('latin1')!r}")
        off = off + (e + 1 - a)


def dwords(off, n):
    base = DGROUP * 16
    for k in range(n):
        print(f"DG+{off + 2 * k:#06x}: {struct.unpack_from('<H', BODY, base + off + 2 * k)[0]:#06x}")


if __name__ == '__main__':
    c = sys.argv[1]
    if c == 'ptrs':
        ptrs(int(sys.argv[2], 16), int(sys.argv[3], 16) if len(sys.argv) > 3 else None)
    elif c == 'dptr':
        dptr(int(sys.argv[2], 16))
    elif c == 'str':
        dstr(int(sys.argv[2], 16), int(sys.argv[3]) if len(sys.argv) > 3 else 1)
    elif c == 'dw':
        dwords(int(sys.argv[2], 16), int(sys.argv[3]))
    elif c == 'imm':
        imm(int(sys.argv[2], 16))
    elif c in ('dis', 'callers', 'callees', 'fn'):
        getattr(exe_map, 'cmd_' + (c if c != 'fn' else 'fn'))(sys.argv[2:])
