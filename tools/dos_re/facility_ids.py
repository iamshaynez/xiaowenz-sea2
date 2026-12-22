#!/usr/bin/env python3
"""What each facility function of the port town says and shows: message ids (print_message 2E09:56EE),
background images (sub_0000_8F03) and the menu ids it drives. Doors are indexed by ZA_DAT.DAT order;
the function of door i is entry i of the far-pointer table at DGROUP+0xA612.

    facility_ids.py            table for the 16 table entries
"""
import bisect
import json
import os
import re
import struct
import sys

sys.path.insert(0, '/Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_re')
import exe_map  # noqa: E402
import fptr  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MESSAGES = os.path.join(ROOT, 'game', 'public', 'data', 'dos', 'messages.json')


def range_insns(m, seg, a, b):
    """capstone instructions of [a, b) in one segment, decoded with in-segment addresses."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_16
    md = Cs(CS_ARCH_X86, CS_MODE_16)
    return list(md.disasm(m['img'][seg * 16 + a:seg * 16 + b], a))


def args_before(insns, i, n=8):
    """Immediates pushed / loaded in the n instructions before insns[i] (rough: what the call receives)."""
    out = []
    for ins in insns[max(0, i - n):i]:
        if ins.mnemonic in ('push', 'mov', 'lea') and re.search(r'0x[0-9a-f]+$', ins.op_str):
            out.append(ins.op_str.split(',')[-1].strip())
    return out


def main():
    m = exe_map.build()
    msgs = json.load(open(MESSAGES, encoding='utf-8'))['messages']
    starts = m['starts']
    for i in range(16):
        p = fptr.farptr(0xA612 + 4 * i)
        if p is None:
            continue
        seg, off = p
        e = seg * 16 + off
        end = starts[bisect.bisect_right(starts, e)]
        insns = range_insns(m, seg, off, off + (end - e))
        text = []
        for k, ins in enumerate(insns):
            if ins.mnemonic == 'lcall' and ins.op_str.replace(' ', '') == '0x2e09,0x56ee':
                text.append('msg ' + ','.join(args_before(insns, k, 5)))
            elif ins.mnemonic == 'call' and ins.op_str.replace(' ', '') == '0x8f03':
                text.append('img ' + ','.join(args_before(insns, k, 4)))
            elif ins.mnemonic == 'lcall' and ins.op_str.replace(' ', '') == '0xfea,0xb5ce':
                text.append('menu ' + ','.join(args_before(insns, k, 8)))
        print(f"[{i:2d}] {seg:04X}:{off:04X} ({end - e} B): " + ' | '.join(text)[:400])


if __name__ == '__main__':
    main()
