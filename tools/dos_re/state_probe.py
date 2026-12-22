#!/usr/bin/env python3
"""Where does the original program keep its state? Snapshots of the guest's conventional memory and
the differences between them, taken from the host while the unmodified program runs.

    from state_probe import Probe
    p = Probe(s)                     # s = a booted DosSession with window.__mem installed
    p.dos_map()                      # DOS memory blocks: which segment range belongs to which program
    a = p.snap(); ...play...; b = p.snap()
    p.report(a, b)                   # changed byte runs, labelled with their owner and DGROUP offset

Memory is read directly (conventional RAM is one contiguous host block), so a snapshot is one
memcpy and does not touch the emulator. The guest keeps running in between snapshots: memory
that changes by itself (BIOS ticks, stacks, animation counters, the C library's working area)
is measured first as a "volatile" mask, so that report() can leave it out.
"""
from __future__ import annotations

import sys

HERE = __import__("os").path.dirname(__import__("os").path.abspath(__file__))
sys.path.insert(0, HERE)
from dosbox_session import DosSession  # noqa: E402

RAM = 0xA0000
DGROUP_SEG = 0x3815         # file segment where DGROUP starts (DS at run time = exe_base + 0x3815)

JS = r"""() => { window.__probe = {
    snaps: [],
    snap() { const u8 = window.__DOS__.module.HEAPU8, base = window.__mem.base();
        const s = new Uint8Array(0xa0000); s.set(u8.subarray(base, base + 0xa0000)); this.snaps.push(s); return this.snaps.length - 1; },
    drop(n) { this.snaps = this.snaps.slice(n); return n; },
    mask(a, b) { const A = this.snaps[a], B = this.snaps[b], m = new Uint8Array(0xa0000);
        for (let i = 0; i < 0xa0000; i++) if (A[i] !== B[i]) m[i] = 1; return m; },
    union(m) { for (let i = 0; i < 0xa0000; i++) if (m[i]) this.volatile[i] = 1; return this.count(); },
    volatile: new Uint8Array(0xa0000),
    count() { let n = 0; for (let i = 0; i < 0xa0000; i++) n += this.volatile[i]; return n; },
    runs(a, b, gap, useVolatile) { const A = this.snaps[a], B = this.snaps[b], V = this.volatile, out = [];
        let i = 0, skip = 0;
        while (i < 0xa0000) {
            if (A[i] === B[i] || (useVolatile && V[i])) { i++; continue; }
            let j = i, last = i; const vals = [];
            while (j < 0xa0000) { if (A[j] !== B[j] && !(useVolatile && V[j])) { last = j; vals.push([j - i, A[j], B[j]]); } else if (j - last > gap) break; j++; }
            out.push({s: i, e: last + 1, vals}); i = last + 1;
        }
        return out; },
    mcb(exeBase) { // DOS memory control blocks: {seg, paragraphs, owner psp, program name}
        const u8 = window.__DOS__.module.HEAPU8, base = window.__mem.base();
        const w = (a) => u8[base + a] | (u8[base + a + 1] << 8);
        const walk = (seg) => { const out = []; for (let k = 0; k < 400 && seg < 0xa000; k++) {
                const a = seg * 16, id = u8[base + a], sz = w(a + 1), own = w(a + 3);
                if (id !== 0x4d && id !== 0x5a) return null;
                out.push({seg, id: String.fromCharCode(id), size: sz, owner: own});
                if (id === 0x5a) return out; seg += sz + 1; } return null; };
        // the true chain starts low in memory, ends in a 'Z' block and contains the block holding MAIN.EXE
        let chain = null;
        for (let s0 = 0x40; s0 < exeBase && !chain; s0++) { const c = walk(s0);
            if (c && c.some((b) => b.seg < exeBase && exeBase <= b.seg + b.size)) chain = c; }
        if (!chain) return [];
        for (const b of chain) { // the owner's environment ends with the program name
            b.name = '';
            if (b.owner) { const env = w(b.owner * 16 + 0x2c);
                if (env && env < 0xa000) { const ea = env * 16; let n = w(ea + 2), q = ea + 4;
                    while (n > 0 && u8[base + q] && q < ea + 0x8000) { if (u8[base + q] === 0) n--; q++; }
                    if (u8[base + q] === 1) { let r = q + 2; while (u8[base + r] && b.name.length < 60) b.name += String.fromCharCode(u8[base + r++]); } } }
        }
        return chain; },
    read(addr, n) { return window.__mem.read(addr, n); },
    write(addr, data) { return window.__mem.write(addr, data); },
}; return true; }"""


class Probe:
    def __init__(self, s: DosSession):
        self.s = s
        s.init_mem()
        s.page.evaluate(JS)
        self.exe_base = s.exe_base
        self.blocks = self.dos_map()
        self.main_psp = next((b["owner"] for b in self.blocks if b["seg"] < self.exe_base <= b["seg"] + b["size"]), None)

    # -- memory blocks -------------------------------------------------------
    def dos_map(self) -> list[dict]:
        """DOS memory blocks (MCB chain) with their owner program, from the PSP's environment."""
        return self.s.page.evaluate("(x) => window.__probe.mcb(x)", self.exe_base)

    def dump(self, addr: int, n: int, snaps: list[int], width: int = 8) -> None:
        """Hex dump of one region in several snapshots side by side (16-bit words, little endian)."""
        cols = [self.s.page.evaluate("(x) => Array.from(window.__probe.snaps[x[0]].subarray(x[1], x[1] + x[2]))", [k, addr, n]) for k in snaps]
        print(f"region {self.label(addr)}  snapshots {snaps}  (words)")
        for o in range(0, n - 1, 2 * width):
            row = [f"{addr + o:#07x}:"]
            for c in cols:
                row.append(" ".join(f"{c[o + i] | (c[o + i + 1] << 8):04x}" for i in range(0, min(2 * width, n - o - 1), 2)))
            print("  " + "  | ".join(row))

    def owner(self, addr: int) -> str:
        seg = addr >> 4
        best = None
        for b in self.blocks:
            if b["seg"] <= seg <= b["seg"] + b["size"]:
                best = b
        if best is None:
            return ""
        lo, hi = best["seg"] + 1, best["seg"] + best["size"]
        where = f"{(seg - lo):#06x}" if seg >= lo else " PSP"
        return f"{best['name'] or ('psp ' + str(best['owner']))}+{where}"

    def label(self, addr: int) -> str:
        seg, off = addr >> 4, addr & 15
        dg = self.exe_base + DGROUP_SEG
        parts = [f"seg {seg:04X} off {off:04X}"]
        if dg * 16 <= addr < (self.exe_base + 0x43A4) * 16:       # DGROUP spans file segments 38AC..43A4
            parts.append(f"DGROUP+{(addr - dg * 16):#07x}")
        o = self.owner(addr)
        if o:
            parts.append(o)
        return "  ".join(parts)

    # -- snapshots -----------------------------------------------------------
    def snap(self) -> int:
        return self.s.page.evaluate("() => window.__probe.snap()")

    def drop(self, n: int) -> None:
        self.s.page.evaluate("(n) => window.__probe.drop(n)", n)

    def read(self, addr: int, n: int) -> list[int]:
        return self.s.page.evaluate("(a) => window.__probe.read(a[0], a[1])", [addr, n])

    def write(self, addr: int, data: list[int]) -> int:
        return self.s.page.evaluate("(a) => window.__probe.write(a[0], a[1])", [addr, data])

    def runs(self, a: int, b: int, gap: int = 4, volatile: bool = True) -> list[dict]:
        return self.s.page.evaluate("(x) => window.__probe.runs(x[0], x[1], x[2], x[3])", [a, b, gap, volatile])

    def learn_volatile(self, a: int, b: int) -> int:
        """Bytes that changed between two snapshots with no player input change by themselves."""
        self.s.page.evaluate("(x) => window.__probe.union(window.__probe.mask(x[0], x[1]))", [a, b])
        return self.s.page.evaluate("() => window.__probe.count()")

    def in_main(self, addr: int) -> bool:
        seg = addr >> 4
        return any(b["owner"] == self.main_psp and b["seg"] < seg <= b["seg"] + b["size"] for b in self.blocks)

    def report(self, a: int, b: int, gap: int = 4, volatile: bool = True, max_runs: int = 60, show: int = 8,
               main_only: bool = False) -> list[dict]:
        """Print what changed between two snapshots, leaving volatile bytes out."""
        rs = self.runs(a, b, gap, volatile)
        if main_only:
            rs = [r for r in rs if self.in_main(r["s"])]
        print(f"--- snapshot {a} -> {b}: {len(rs)} changed region(s){' (volatile left out)' if volatile else ''}")
        for r in rs[:max_runs]:
            vals = r["vals"]
            words = " ".join(f"{r['s'] + o:#07x}:{old:02x}>{new:02x}" for o, old, new in vals[:show])
            print(f"  {self.label(r['s'])}  [{r['e'] - r['s']} B, {len(vals)} changed]  {words}{' ...' if len(vals) > show else ''}")
        if len(rs) > max_runs:
            print(f"  ... {len(rs) - max_runs} more")
        return rs
