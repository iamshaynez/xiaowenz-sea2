#!/usr/bin/env python3
"""Reusable headless DOSBox session around the kernel page.

Usage (from another script):

    from dosbox_session import DosSession
    with DosSession() as s:                 # starts vite + chromium, boots DOSBox
        s.wait(5)
        s.shot("opening")
        s.press("enter"); s.wait(2)
        s.shot("after_enter")
        print(s.log())

Keys are js-dos v8 key codes (DOSBox KBD_* enum: ASCII for letters/digits, 256+ for
specials); DosSession.K maps names ("enter", "up", "esc", "y"...) to codes.
"""
from __future__ import annotations

import os
import struct
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
GAME = os.path.join(ROOT, "game")
OUT = os.path.join(ROOT, "out/dos_ref")
PORT = 5277
URL = f"http://127.0.0.1:{PORT}/kernel/"

K = {
    "esc": 256, "enter": 257, "tab": 258, "backspace": 259, "insert": 260, "delete": 261,
    "right": 262, "left": 263, "down": 264, "up": 265, "pageup": 266, "pagedown": 267,
    "home": 268, "end": 269, "space": 32,
    **{chr(c): c for c in range(48, 58)},                     # digits: ASCII
    **{chr(c): c - 32 for c in range(97, 123)},              # letters: KBD_a = 65 (uppercase ASCII)
    "f1": 290, "f2": 291, "f3": 292, "f4": 293, "f5": 294, "f6": 295,
    "f7": 296, "f8": 297, "f9": 298, "f10": 299, "f11": 300, "f12": 301,
    "kp_enter": 335, "lshift": 340, "lctrl": 341, "lalt": 342,
}


def _is_ours(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/kernel/", timeout=1) as r:
            return "原版内核" in r.read().decode("utf-8", "replace")
    except Exception:
        return False


class DosSession:
    def __init__(self, backend: str = "dosbox", boot_opts: dict | None = None, headed: bool = False,
                 out_dir: str = OUT, query: str = "", base_url: str = URL):
        self.base_url = base_url                  # another kernel page (the built one from vite preview) for tools/dos_re/build_test.py
        self.backend = backend
        self.boot_opts = boot_opts or {}
        self.headed = headed
        self.out_dir = out_dir
        self.query = query
        self.proc = None
        self.console: list[str] = []
        self._exe_base = 0x2CC

    # -- lifecycle ---------------------------------------------------------
    def __enter__(self) -> "DosSession":
        os.makedirs(self.out_dir, exist_ok=True)
        if self.base_url == URL and not _is_ours(PORT):      # the dev server is this project's own (port 5277)
            self.proc = __import__("subprocess").Popen(
                ["npx", "vite", "--port", str(PORT), "--strictPort", "--host", "127.0.0.1"],
                cwd=GAME, stdout=__import__("subprocess").DEVNULL, stderr=__import__("subprocess").DEVNULL)
            for _ in range(80):
                if _is_ours(PORT):
                    break
                time.sleep(0.5)
            else:
                raise SystemExit("vite dev server did not start")
        self._pw = sync_playwright().start()
        self.browser = self._pw.chromium.launch(headless=not self.headed)
        self.page = self.browser.new_page(viewport={"width": 1440, "height": 680})
        self.page.on("console", lambda m: self.console.append(f"[{m.type}] {m.text}"))
        self.page.on("pageerror", lambda e: self.console.append(f"[pageerror] {e}"))
        # tooling never keeps the program's save files in the browser (game/kernel/saves.ts), unless asked
        q = self.query if ("nosave" in self.query or "save=1" in self.query) else self.query + "&nosave=1"
        self.page.goto(self.base_url + "?noauto=1" + q, wait_until="load")
        self.page.wait_for_function("() => typeof window.bootDOS === 'function'", timeout=30000)
        opts = dict(self.boot_opts)
        opts.setdefault("backend", self.backend)
        self.page.evaluate("(o) => { window.__DOS__ = null; window.bootDOS(o); }", opts)
        self.page.wait_for_function("() => window.__DOS__ && window.__DOS__.ready", timeout=120000)
        return self

    def __exit__(self, *exc) -> None:
        try:
            self.browser.close()
        finally:
            self._pw.stop()
            if self.proc is not None:
                self.proc.terminate()
                self.proc = None

    # -- helpers -----------------------------------------------------------
    def wait(self, seconds: float) -> None:
        self.page.wait_for_timeout(int(seconds * 1000))

    def eval(self, js: str, arg=None):
        return self.page.evaluate(js, arg) if arg is not None else self.page.evaluate(js)

    def press(self, key: str | int, hold: float = 0.08) -> None:
        code = K[key] if isinstance(key, str) else key
        self.page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c[0], true)", [code])
        self.wait(hold)
        self.page.evaluate("(c) => window.__DOS__.ci.sendKeyEvent(c[0], false)", [code])

    def shot(self, name: str) -> str:
        path = os.path.join(self.out_dir, f"{name}.png")
        self.page.locator("#screen").screenshot(path=path)
        return path

    def shot_full(self, name: str) -> str:
        path = os.path.join(self.out_dir, f"{name}.png")
        self.page.screenshot(path=path)
        return path

    def shot_raw(self, name: str) -> str:
        """The emulator framebuffer itself (640x480 RGBA, no CSS scaling) as a PNG."""
        import base64
        path = os.path.join(self.out_dir, f"{name}.png")
        url = self.page.evaluate("""() => { const src = window.__DOS__.image; const c = document.createElement('canvas');
            c.width = src.width; c.height = src.height; c.getContext('2d').putImageData(src, 0, 0); return c.toDataURL('image/png'); }""")
        with open(path, "wb") as f:
            f.write(base64.b64decode(url.split(",", 1)[1]))
        return path

    def log(self) -> str:
        return self.page.evaluate("() => document.getElementById('log').textContent")

    def pixel_stats(self) -> dict:
        return self.page.evaluate("""() => {
            const d = window.__DOS__.image.data; let nz = 0, sum = 0;
            for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i+1] + d[i+2]; if (v) nz++; sum += v; }
            return { w: window.__DOS__.image.width, h: window.__DOS__.image.height, nonBlack: nz, mean: Math.round(sum / (d.length / 4)) };
        }""")

    def frame_hash(self) -> int:
        """Cheap hash of the current frame (animated cursors still change it)."""
        return self.page.evaluate("""() => {
            const d = window.__DOS__.image.data; let h = 0x811c9dc5;
            for (let i = 0; i < d.length; i += 4 * 53) { h ^= d[i] + (d[i+1] << 8) + (d[i+2] << 16); h = Math.imul(h, 0x01000193) >>> 0; }
            return h;
        }""")

    def wait_stable(self, stable: float = 1.5, timeout: float = 40.0) -> float:
        """Block until the frame stops changing for `stable` seconds. Returns seconds waited."""
        t0 = time.time()
        last_change = time.time()
        prev = self.frame_hash()
        while time.time() - t0 < timeout:
            time.sleep(0.1)
            h = self.frame_hash()
            if h != prev:
                prev = h
                last_change = time.time()
            elif time.time() - last_change >= stable:
                break
        return time.time() - t0

    # -- guest memory access (wdosbox internals, verified from its wasm) -------------
    # RAM block: host pointer MemBase = *(MEMBASE_G); RAM page p (4 KiB) lives at MemBase + p*4096.
    # mem_readb(addr) first consults a per-page READ link table (entry = *(RMAP + page*4): the byte is
    # at entry + addr), mem_writeb the WRITE link table (WMAP), else both fall back to the page handler
    # tables (RHAND / WHAND). The game enables CPU paging, after which DOSBox's lazy TLB leaves pages
    # unlinked (entry 0, handler = tlb-miss) until the emulated CPU touches them.
    # None of that matters for conventional RAM: below 0xA0000 every page is that one RAM block, so the
    # byte at physical address a is at MemBase + a and is read/written directly (JS_MEM.read/write).
    # Module._dumpMemory(1) (mem_readb over the first 1 MiB, i.e. through the page handlers) is only
    # needed for pages that are not RAM (video, EMS frame, ROM). Never call it on a live game as a
    # "refresh": tools/dos_re/hookdiff.py showed it changes what the game draws, because it walks the
    # video/EMS handlers while the emulated program is in the middle of using them.
    MEMBASE_IDX = 25676080 >> 2          # MemBase host pointer
    RMAP_IDX = 491200 >> 2               # read links  (PAGING_LinkPage: store offset=491200)
    WMAP_IDX = 4685504 >> 2              # write links (store offset=4685504)
    RHAND_IDX = 8879808 >> 2             # read PageHandler* per page  (mem_readb: offset=8388624)
    WHAND_IDX = 13074112 >> 2            # write PageHandler* per page (mem_writeb: offset=12582928)
    PAGING_ENABLED_G = 21594884          # wdosbox `paging.enabled` byte
    PTAB_IDX, HANDLERS_IDX = RMAP_IDX, RHAND_IDX   # legacy names

    def dump(self, snapshot: bool = False) -> dict:
        """Snapshot CPU registers / segment values (and optionally the first 1 MiB).

        wdosbox exposes _dumpMemory(copyDosMemory); its JS glue needs HEAPU16/HEAPU32
        views that the stock glue only keeps in closure scope, so we attach them first.
        With snapshot=True `module.memoryContents.memoryCopy` is a Uint8Array of phys 0..1MiB
        read through the page handlers (so it includes video RAM and BIOS ROM).
        """
        return self.page.evaluate("""(a) => {
            const m = window.__DOS__.module;
            const buf = m.HEAPU8.buffer;
            m.HEAPU16 = new Uint16Array(buf); m.HEAPU32 = new Uint32Array(buf);
            m._dumpMemory(a[0] ? 1 : 0);
            const mc = m.memoryContents;
            return { ip: mc.ip, flags: mc.flags, regs: mc.registers, segs: mc.segments_values,
                     segsPhys: mc.segments_physical, hasCopy: !!mc.memoryCopy };
        }""", [1 if snapshot else 0])

    JS_MEM = f"""window.__mem = {{
        memBaseIdx: {MEMBASE_IDX}, rmapIdx: {RMAP_IDX}, wmapIdx: {WMAP_IDX}, rhandIdx: {RHAND_IDX}, whandIdx: {WHAND_IDX},
        pagingEnabledG: {PAGING_ENABLED_G}, ramHandler: 0, refreshes: 0,
        // HEAPU16/HEAPU32 views must be rebuilt whenever wasm memory grows (old buffer detaches).
        u32() {{ const m = window.__DOS__.module; if (!m.HEAPU32 || m.HEAPU32.buffer !== m.HEAPU8.buffer) {{
            m.HEAPU16 = new Uint16Array(m.HEAPU8.buffer); m.HEAPU32 = new Uint32Array(m.HEAPU8.buffer); }} return m.HEAPU32; }},
        base() {{ return this.u32()[this.memBaseIdx]; }},
        init() {{ this.ramHandler = this.u32()[this.rhandIdx + 4]; return this.ramHandler; }},
        // Walk guest memory through the emulator's page handlers: live snapshot (memoryCopy) of
        // video/ROM pages. Only for addresses above RAM; see the note next to MEMBASE_IDX.
        refresh() {{ const m = window.__DOS__.module; this.u32(); m._dumpMemory(1); this.refreshes++; return this.refreshes; }},
        begin() {{ this.batch = true; }},
        end() {{ this.batch = false; }},
        touch() {{ if (!this.batch) this.refresh(); }},
        byte(a) {{
            const m = window.__DOS__.module; const u8 = m.HEAPU8, u32 = this.u32(); const pg = a >>> 12;
            const e = u32[this.rmapIdx + pg]; if (e) return u8[e + a];
            if (u32[this.rhandIdx + pg] === this.ramHandler) return u8[this.base() + a];
            const cp = m.memoryContents && m.memoryContents.memoryCopy; return cp ? cp[a & 0xfffff] : -1; }},
        canWrite(a) {{
            const u32 = this.u32(); const pg = a >>> 12;
            return !!(u32[this.wmapIdx + pg] || u32[this.rmapIdx + pg] || u32[this.rhandIdx + pg] === this.ramHandler); }},
        read(addr, n) {{
            const u8 = window.__DOS__.module.HEAPU8, base = this.base();
            if (((addr + n) >>> 0) <= 0xa0000) return Array.from(u8.subarray(base + addr, base + addr + n));
            this.touch(); const o = []; for (let i = 0; i < n; i++) o.push(this.byte((addr + i) >>> 0)); return o; }},
        write(addr, data) {{
            const u8 = window.__DOS__.module.HEAPU8, base = this.base();
            if (((addr + data.length) >>> 0) <= 0xa0000) {{ u8.set(data, base + addr); return data.length; }}
            this.touch();
            const m = window.__DOS__.module; const u32 = this.u32(); let done = 0;
            for (let i = 0; i < data.length; i++) {{ const a = (addr + i) >>> 0; const pg = a >>> 12;
                const w = u32[this.wmapIdx + pg], r = u32[this.rmapIdx + pg];
                if (w) u8[w + a] = data[i] & 255;
                else if (r) u8[r + a] = data[i] & 255;
                else if (u32[this.rhandIdx + pg] === this.ramHandler) u8[this.base() + a] = data[i] & 255;
                else continue;
                done++; }}
            return done; }},
        handlers() {{ const u32 = this.u32(); const o = []; for (let i = 0; i < 256; i++) o.push([u32[this.rmapIdx + i], u32[this.rhandIdx + i], u32[this.wmapIdx + i], u32[this.whandIdx + i]]); return o; }},
        paging() {{ return this.u32()[this.pagingEnabledG >> 2] >>> ((this.pagingEnabledG & 3) * 8) & 255; }},
    }};"""

    MAIN_EXE = "/Volumes/XW2TB/Development/xiaowenz-sea2/dos_game/Uncharted.Waters.2/sea2/MAIN.EXE"

    def init_mem(self, locate_main: bool = True) -> int:
        """Install the memory accessor. Returns the RAM page handler id. No memory walk: everything the
        tools read is conventional RAM, served directly. With locate_main, sets exe_base to the segment
        MAIN.EXE was loaded at (TSRs shift it)."""
        self.dump()
        self.page.evaluate(self.JS_MEM)
        rh = self.page.evaluate("() => window.__mem.init()")
        if locate_main:
            img = open(self.MAIN_EXE, "rb").read()
            hdr = struct.unpack("<14H", img[2:30])[3] * 16
            base = self.locate_exe(img, hdr)
            if base is not None:
                self._exe_base = base
        return rh

    def seg(self, file_seg: int, off: int) -> tuple[int, int]:
        """Runtime seg:off of a MAIN.EXE address given as (file segment, offset)."""
        return self._exe_base + file_seg, off

    def mem_base(self) -> int:
        return self.page.evaluate("() => window.__mem.base()")

    def check_direct_ram(self, probes=((0x0, 0x300), (0x50, 0x100), (0x7000, 0x1234), (0x9000, 0x4321))) -> dict:
        """One-off proof that serving conventional RAM directly is the same as going through the emulator's
        page handlers, at this moment of the run. Compares all 640 KiB with the handler-walk snapshot and
        flips some bytes through both paths (restored before returning). Disturbs the game like every
        walk does (see the note next to MEMBASE_IDX): only for throwaway sessions, after other checks."""
        return self.page.evaluate("""(probes) => {
            const m = window.__DOS__.module, mem = window.__mem, u8 = m.HEAPU8, u32 = mem.u32();
            let unlinked = 0;                                  // before the walk: most pages sit unlinked
            for (let p = 0; p < 0xa0; p++) if (!u32[mem.rmapIdx + p]) unlinked++;
            mem.refresh();
            const cp = m.memoryContents.memoryCopy, base = mem.base(), direct = u8.subarray(base, base + 0xa0000);
            let diff = 0, first = -1;
            for (let a = 0; a < 0xa0000; a++) if (direct[a] !== cp[a]) { diff++; if (first < 0) first = a; }
            const flips = [];
            for (const [seg, off] of probes) { const a = (seg << 4) + off; const orig = mem.byte(a);
                mem.write(a, [orig ^ 0xa5]); const seen = mem.byte(a); mem.write(a, [orig]);
                flips.push([seg, off, orig, seen, mem.byte(a)]); }
            return { bytes: 0xa0000, diff, first, unlinked_pages: unlinked, paging: mem.paging(), flips };
        }""", [list(p) for p in probes])

    def phys_read(self, addr: int, n: int) -> list[int]:
        return self.page.evaluate("(a) => window.__mem.read(a[0], a[1])", [addr, n])

    def phys_write(self, addr: int, data: list[int]) -> int:
        return self.page.evaluate("(a) => window.__mem.write(a[0], a[1])", [addr, data])

    def mem_read(self, seg: int, off: int, n: int) -> list[int]:
        """Read n bytes at real-mode seg:off (physical address wrapped to 20 bits)."""
        return self.phys_read(((seg << 4) + off) & 0xFFFFF, n)

    def mem_write(self, seg: int, off: int, data: list[int]) -> int:
        return self.phys_write(((seg << 4) + off) & 0xFFFFF, data)

    def page_handlers(self) -> list[tuple[int, int, int, int]]:
        """Per 4 KiB page of the first 1 MiB: (read link, read PageHandler*, write link, write PageHandler*)."""
        return [tuple(x) for x in self.page.evaluate("() => window.__mem.handlers()")]

    def paging_enabled(self) -> bool:
        """wdosbox `paging.enabled`: once the guest turns on paging, untouched pages sit behind the TLB-miss handler."""
        return bool(self.page.evaluate("() => window.__mem.paging()"))

    # CPU state lives in wdosbox globals (layout verified in dumpMemory's wasm): 32-bit slots at
    # REGS_G in the order ax,cx,dx,bx,sp,bp,si,di,ip,flags; segment values (es,cs,ss,ds,fs,gs)
    # as u16 at SEGS_G.
    REGS_G = 21595272
    SEGS_G = 21595464

    def cpu_sample(self, n: int = 30, gap_ms: int = 8, stack_depth: int = 96) -> dict:
        """Time-profile CS:IP: n samples with real gaps (the emulator only advances between JS
        tasks, so synchronous loops would sample one instant). Returns the most frequent
        (cs, ip, hits), a register snapshot and, per sample, the far return addresses found on
        the stack (the call chain that led to the wait loop), restricted to MAIN.EXE's range
        [exe_base, exe_base + 0x4480)."""
        lo = self._exe_base or 0x2CC
        return self.page.evaluate("""async ([n, gap, rb, sg, depth, lo, hi]) => {
            const mem = window.__mem; const u32 = mem.u32(); let u16 = window.__DOS__.module.HEAPU16;
            if (!u16 || u16.buffer !== u32.buffer) window.__DOS__.module.HEAPU16 = u16 = new Uint16Array(u32.buffer);
            const hist = new Map(); const chains = new Map(); let last = null;
            for (let i = 0; i < n; i++) {
                await new Promise((r) => setTimeout(r, gap));
                const cs = u16[sg + 1], ip = u32[rb + 8] & 0xffff, ss = u16[sg + 2], sp = u16[rb * 2 + 8];
                const k = cs * 65536 + ip; hist.set(k, (hist.get(k) || 0) + 1);
                const key = (() => {
                    // Microsoft C large-model frames are BP-chained: [bp]=saved bp, [bp+2..4]=far return address.
                    let bp = u16[rb * 2 + 10], prev = -1; const parts = [];
                    for (let d = 0; d < 12 && bp > prev && bp < 0xfff0; d++) {
                        const a = ((ss << 4) + bp) & 0xfffff;
                        const nb = mem.byte(a) | (mem.byte(a + 1) << 8);
                        const off = mem.byte(a + 2) | (mem.byte(a + 3) << 8);
                        const seg = mem.byte(a + 4) | (mem.byte(a + 5) << 8);
                        if (seg >= lo && seg < hi) parts.push(seg.toString(16) + ':' + off.toString(16));
                        prev = bp; bp = nb;
                    }
                    return parts.join('>');
                })();
                chains.set(key, (chains.get(key) || 0) + 1);
                last = { cs, ip, ss, sp };
            }
            const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, c]) => [k >>> 16, k & 0xffff, c]);
            const w = (i) => u16[rb * 2 + i];
            const cur = { ax: w(0), cx: w(2), dx: w(4), bx: w(6), sp: w(8), bp: w(10), si: w(12), di: w(14), ip: w(16), flags: w(18) };
            const segs = {}; ['es', 'cs', 'ss', 'ds', 'fs', 'gs'].forEach((k, i) => { segs[k] = u16[sg + i]; });
            const topChains = [...chains.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, c]) => [c, k]);
            return { top, cur, segs, chains: topChains, last };
        }""", [n, gap_ms, self.REGS_G >> 2, self.SEGS_G >> 1, stack_depth, lo, lo + 0x4480])

    def locate_exe(self, image: bytes, header_size: int) -> int | None:
        """Find the real-mode segment where an EXE's load image was placed (scans conventional RAM)."""
        # The image starts with 48 zero bytes (no signature): use the code of print_str instead.
        sig_at = 0x4B9C
        sig = list(image[header_size + sig_at:header_size + sig_at + 24])
        found = self.page.evaluate("""([sig, sigAt]) => {
            const u8 = window.__DOS__.module.HEAPU8; const base = window.__mem.base(); const n = sig.length;
            for (let seg = 0x60; seg < 0x9c00; seg++) { const o = base + seg * 16 + sigAt; let ok = true;
                for (let i = 0; i < n; i++) { if (u8[o + i] !== sig[i]) { ok = false; break; } } if (ok) return seg; }
            return -1; }""", [sig, sig_at])
        return None if found < 0 else found

    def kbd_buffer(self) -> dict:
        """BIOS keyboard ring buffer (40:1A head, 40:1C tail, 16 entries from 40:1E)."""
        u8 = self.mem_read(0x40, 0x10, 0x74)
        u16 = lambda o: u8[o - 0x10] | (u8[o - 0x10 + 1] << 8)
        head, tail, start, end = u16(0x1a), u16(0x1c), u16(0x80), u16(0x82)
        entries, p = [], head
        while p != tail:
            entries.append(u16(p) if start <= p < end else None)
            p = start if p + 2 >= end else p + 2
            if len(entries) > 16:
                break
        return {"head": head, "tail": tail, "start": start, "end": end, "entries": entries,
                "shift": u8[0x16 - 0x10], "flags1": u8[0x17 - 0x10]}

    def ivt(self) -> list[int]:
        """Interrupt vector table as 256 far pointers (seg<<16|off)."""
        raw = self.phys_read(0, 1024)
        return [raw[i * 4] | (raw[i * 4 + 1] << 8) | (raw[i * 4 + 2] << 16) | (raw[i * 4 + 3] << 24) for i in range(256)]
    # -- "is the game waiting for the player?" --------------------------------------
    # Input path of the original (file segments; runtime = exe_base + seg):
    #   0FEA:3EE0 wait_input -> 0FEA:336C poll -> 0FEA:3312 source -> 0000:507E any mouse button
    #   / 0000:3FA8 key available (int 16h AH=1) -> 0000:4054 read key -> 0000:3FC5 translate.
    #   port town: 0FEA:B390 loop -> 0FEA:BC67 poll -> 0FEA:BAC6 (mouse buttons + 1FD9:1361 keys)
    #   name entry: 0FEA:3F50 loop -> ... -> 0FEA:358D; boot password: 2E09:7E02 / 2E09:833C
    INPUT_FRAMES = {0xFEA: [(0x3312, 0x336D), (0x3EE0, 0x3EE0 + 112), (0x3F50, 0x3F50 + 1245), (0x3572, 0x3572 + 201),
                            (0xBAC6, 0xBAC6 + 417), (0xBC67, 0xBC67 + 67)],
                    0x1FD9: [(0x1361, 0x1361 + 64)],
                    0x000: [(0x2AAF, 0x2ADA), (0x3FAE, 0x406C), (0x507E, 0x5092)],
                    0x2E09: [(0x7E02, 0x7E70), (0x833C, 0x8361)]}   # boot password prompt

    def is_waiting(self, n: int = 16, gap_ms: int = 6) -> dict:
        """Fraction of time samples spent inside the game's input-poll path, and the
        share of pixels that changed since the previous call (animation detector)."""
        frames = {seg: rngs for seg, rngs in self.INPUT_FRAMES.items()}
        return self.page.evaluate("""async ([n, gap, rb, sg, frames, base]) => {
            const u32 = window.__mem.u32(); let u16 = window.__DOS__.module.HEAPU16;
            if (!u16 || u16.buffer !== u32.buffer) window.__DOS__.module.HEAPU16 = u16 = new Uint16Array(u32.buffer);
            const inFrames = (seg, off) => { const r = frames[(seg - base) & 0xffff]; if (!r) return false; for (const [a, b] of r) if (off >= a && off < b) return true; return false; };
            let hits = 0, lastChain = '';
            for (let i = 0; i < n; i++) {
                await new Promise((r) => setTimeout(r, gap));
                const cs = u16[sg + 1], ip = u32[rb + 8] & 0xffff, ss = u16[sg + 2];
                let w = inFrames(cs, ip) || (cs === 0xf000 && ip >= 0x11c0 && ip < 0x11d0) || (cs === 0xc7ff);
                const parts = []; let bp = u16[rb * 2 + 10], prev = -1;
                for (let d = 0; d < 14 && bp > prev && bp < 0xfff0; d++) {
                    const a = ((ss << 4) + bp) & 0xfffff;
                    const nb = window.__mem.byte(a) | (window.__mem.byte(a + 1) << 8);
                    const off = window.__mem.byte(a + 2) | (window.__mem.byte(a + 3) << 8);
                    const seg = window.__mem.byte(a + 4) | (window.__mem.byte(a + 5) << 8);
                    if (seg >= base && seg < base + 0x4500) { parts.push(seg.toString(16) + ':' + off.toString(16)); if (inFrames(seg, off)) w = true; }
                    prev = bp; bp = nb;
                }
                if (w) hits++; if (i === n - 1) lastChain = parts.join('>');
            }
            return { frac: hits / n, chain: lastChain };
        }""", [n, gap_ms, self.REGS_G >> 2, self.SEGS_G >> 1, {str(k): v for k, v in frames.items()}, self.exe_base or 0x2CC])

    def frame_change(self) -> float:
        """Share of sampled pixels that differ from the previous frame_change() call."""
        return self.page.evaluate("""() => {
            const img = window.__DOS__.image; const d = img.data; const prev = window.__prevFrame;
            if (!prev || prev.length * 4 !== d.length || window.__prevW !== img.width) {
                window.__prevFrame = new Uint8Array(d.length / 4); window.__prevW = img.width; let k = 0;
                for (let i = 0; i < d.length; i += 4) window.__prevFrame[k++] = (d[i] & 0xe0) | (d[i+1] & 0xe0) >> 3 | (d[i+2] & 0xe0) >> 6;
                return 1; }
            let changed = 0, k = 0, total = 0;
            for (let i = 0; i < d.length; i += 4) { const v = (d[i] & 0xe0) | (d[i+1] & 0xe0) >> 3 | (d[i+2] & 0xe0) >> 6; if (v !== prev[k]) { changed++; prev[k] = v; } total++; k++; }
            return changed / total; }""")

    @property
    def exe_base(self) -> int:
        return self._exe_base


def relocate_prologue(code: bytes, seg: int, mnemonics: set, max_displaced: int, max_stub_code: int) -> tuple[bytes, bytes, str]:
    """Relocate the first instructions of a function so they can run inside the tracer's stub.

    code = the function's first 16 bytes as the file has them (the DOS loader only relocates the
    segment words of far pointers, which never sit in these prologues), seg = its segment. Whole
    instructions from a whitelist, covering >= 2 bytes, no CS-relative or 32-bit operands, no
    control transfer, nothing that loads SS. `push cs` becomes `push imm16` with the segment.
    Returns (displaced bytes, stub bytes, last decoded instruction)."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_16
    md = Cs(CS_ARCH_X86, CS_MODE_16)
    out = bytearray()
    n = 0
    for insn in md.disasm(code, 0):
        m, ops = insn.mnemonic, insn.op_str
        if m not in mnemonics:
            raise ValueError(f"{m} {ops}")
        if "cs:" in ops or any(tok.rstrip(",[]") in ("eax", "ecx", "edx", "ebx", "esp", "ebp", "esi", "edi")
                               for tok in ops.replace(",", " ").split()):
            raise ValueError(f"cs/32-bit operand in {m} {ops}")
        toks = ops.replace(",", " ").split()
        if "cs" in toks and not (m == "push" and toks == ["cs"]):
            raise ValueError(f"cs operand in {m} {ops}")
        if "ss" in toks and m in ("pop", "mov") and (m == "pop" or toks[0] == "ss"):
            raise ValueError(f"stack segment load {m} {ops}")
        if m == "push" and toks == ["cs"]:
            out += bytes([0x68]) + struct.pack("<H", seg)      # push imm16: the guest's CS
        else:
            out += insn.bytes
        n += insn.size
        if len(out) > max_stub_code:
            raise ValueError("stub code too long")
        if n >= 2:
            return code[:n], bytes(out), f"{m} {ops}"
        if n >= max_displaced:
            break
    raise ValueError("no complete instruction in 8 bytes")


class Tracer:
    """Host side of UW2TRACE.COM (tools/dos_re/tsr/uw2trace.asm), the observation-only
    breakpoint tracer resident in the guest. A breakpoint is armed by patching `CD D1` over
    the first two bytes of a function in the game's RAM; every hit is logged to a DOS ring
    buffer that this class drains.

    Permanent (stub) hooks need the displaced prologue to be relocatable: whole instructions
    covering >= 2 bytes from a whitelist of entry instructions with no CS-relative or control
    transfer semantics. The host copies them into a stub inside the TSR that executes them on
    the guest's own stack and then re-pushes the interrupt frame. Anything else falls back to
    a one-shot hook (original bytes restored on the first hit; the caller re-arms).

    Record = 30 words: id, ax, cx, dx, bx, sp, bp, si, di, ds, es, ss, cs, ip, flags, ticks,
    then 8 caller-stack words (for MS C large model the arguments start at stack word 0 =
    the interrupted [sp]), the hook's 4 fetch words (values of DS-relative variables read through
    the interrupted program's DS at hit time; 0xFFFF when not configured) and, for hooks armed
    with string=True, the offset and length of the NUL-terminated string at guest DS:BX that the
    TSR copied into its string arena at hit time (TSR v5).
    """

    MAGIC_OFF = 0x104
    ENTRY_SIZE, STUB_SIZE, MAX_HOOKS, REC_SIZE = 24, 32, 64, 60
    MAX_FETCH = 4
    STR_MAX = 511
    # Instructions that may execute verbatim in the stub (guest regs/segments, CS differs):
    # no flags *reads* at entry matter to compiled code, but nothing here reads flags anyway.
    RELOC_MNEMONICS = {"push", "pop", "nop", "mov", "lea", "sub", "add", "and", "or", "xor", "cmp", "test",
                       "inc", "dec", "xchg", "cld", "std", "clc", "stc", "cli", "sti", "cbw", "cwd", "pusha", "popa"}
    MAX_DISPLACED, MAX_STUB_CODE = 8, 12

    def __init__(self, s: "DosSession"):
        self.s = s
        self.seg: int | None = None
        self.ring = 0
        self.ring_off = 0
        self.count = 0
        self.tab = 0
        self.stubs = 0
        self.read_total = 0
        self.hooks: list[dict] = []
        try:
            from capstone import Cs, CS_ARCH_X86, CS_MODE_16
            self._md = Cs(CS_ARCH_X86, CS_MODE_16)
        except Exception:  # pragma: no cover
            self._md = None

    # info block (PSP-relative MAGIC_OFF = 0x104), little-endian words:
    #   +0 'UW2T' +4 ver +6 ring_seg +8 ring_off +10 ring_count +12 write_idx +14 total(u32)
    #   +18 hook_count +20 pending +22 enabled +24 rec_size +26 old D1 +30 arena offset +32 arena size
    #   +34 hook_table_off +36 hits +38 found +40..44 debug +50 stub far ptr +54 stub area offset
    #   +56 per-hook counters
    F_VER, F_RING, F_RING_OFF, F_CNT, F_WR, F_TOT, F_NHK, F_EN, F_REC, F_TAB, F_HITS, F_FOUND, F_STUBS, F_HHITS = \
        4, 6, 8, 10, 12, 14, 18, 22, 24, 34, 36, 38, 54, 56
    F_ARENA, F_ASZ = 30, 32

    def attach(self) -> dict:
        ivt = self.s.ivt()
        seg = ivt[0xD1] >> 16
        info = bytes(self.s.mem_read(seg, self.MAGIC_OFF, 64))
        if info[:4] != b"UW2T":
            raise RuntimeError("UW2TRACE.COM is not resident (IVT[0xD1] has no UW2T block)")
        self.seg = seg
        u = lambda o: struct.unpack_from("<H", info, o)[0]
        self.ring, self.ring_off, self.count = u(self.F_RING), u(self.F_RING_OFF), u(self.F_CNT)
        self.tab, self.stubs, self.hhits = u(self.F_TAB), u(self.F_STUBS), u(self.F_HHITS)
        self.arena, self.asz = u(self.F_ARENA), u(self.F_ASZ)
        self.read_total = u(self.F_TOT) | (u(self.F_TOT + 2) << 16)
        self.hooks = []
        return {"seg": seg, "ver": u(self.F_VER), "ring": (self.ring, self.ring_off), "count": self.count, "arena": (self.arena, self.asz),
                "hooks": u(self.F_NHK), "enabled": u(self.F_EN), "table": self.tab, "stubs": self.stubs, "hits_table": self.hhits}

    def _u16(self, off: int) -> int:
        return struct.unpack("<H", bytes(self.s.mem_read(self.seg, off, 2)))[0]

    def _w16(self, off: int, val: int) -> int:
        return self.s.mem_write(self.seg, off, list(struct.pack("<H", val)))

    def set_enabled(self, on: bool) -> None:
        self._w16(self.MAGIC_OFF + self.F_EN, 1 if on else 0)

    def hook_hits(self, hook_id: int) -> int:
        """Total hits of one hook since it was armed (TSR-side counter, never lost)."""
        return self._u16(self.hhits + hook_id * 2)

    def counters(self) -> dict:
        """TSR-side counters (plain reads of guest RAM)."""
        return {"hooks": self._u16(self.MAGIC_OFF + self.F_NHK), "hits": self._u16(self.MAGIC_OFF + self.F_HITS),
                "found": self._u16(self.MAGIC_OFF + self.F_FOUND), "wr": self._u16(self.MAGIC_OFF + self.F_WR)}

    # -- prologue relocation ---------------------------------------------------------
    def relocate(self, seg: int, off: int) -> tuple[bytes, bytes, str]:
        """(original prologue bytes covering >= 2 whole instructions (<= MAX_DISPLACED), the
        bytes to execute instead inside the stub, last decoded instruction). Raises ValueError
        with the reason when the prologue cannot be relocated."""
        code = bytes(self.s.mem_read(seg, off, 16))
        return relocate_prologue(code, seg, self.RELOC_MNEMONICS, self.MAX_DISPLACED, self.MAX_STUB_CODE)

    def add_hook(self, seg: int, off: int, permanent: bool = True, name: str = "", fetch=(), string: bool = False) -> int:
        """Arm a breakpoint at real-mode seg:off. Returns the hook id (entry index).

        permanent=True (default) builds a stub hook when the prologue is relocatable, else a
        one-shot hook; the chosen mode is recorded in self.hooks[-1]["mode"].
        fetch = up to 4 DS-relative word offsets sampled through the guest's DS at every hit.
        string=True also copies the NUL-terminated string at guest DS:BX into the TSR's arena
        at every hit (read it with string_of())."""
        fetch = [int(x) for x in fetch][: self.MAX_FETCH]
        if len(fetch) < self.MAX_FETCH:
            fetch += [0xFFFF] * (self.MAX_FETCH - len(fetch))
        idx = self._u16(self.MAGIC_OFF + self.F_NHK)
        if idx >= self.MAX_HOOKS:
            raise RuntimeError("hook table full")
        cur = bytes(self.s.mem_read(seg, off, 2))
        mode, stub_code, why, n = "oneshot", b"", "", 0
        if permanent and self._md is not None:
            try:
                _, stub_code, _ = self.relocate(seg, off)
                n = self.relocate_len(seg, off)
                mode = "stub"
            except ValueError as e:
                why = str(e)
        ent = self.tab + idx * self.ENTRY_SIZE
        stub = self.stubs + idx * self.STUB_SIZE
        flags = ((1 | (n << 8)) if mode == "stub" else 0) | (2 if string else 0)
        if mode == "stub":
            code = bytearray(stub_code)
            for fld in (10, 12, 14):                                  # push word [cs:ent+fld]: flags, cs, ip
                code += bytes([0x2E, 0xFF, 0x36]) + struct.pack("<H", ent + fld)   # 2E = CS override
            code += b"\xCF"                                           # iret
            if len(code) > self.STUB_SIZE:
                raise RuntimeError("stub overflow")
            w = self.s.mem_write(self.seg, stub, list(code))
            if w != len(code):
                raise RuntimeError("stub write did not land")
        # entry = off, seg, orig2, flags, stub off, workspace (flags, cs, ip), then the 4 fetch offsets
        entry = struct.pack("<8H", off, seg, cur[0] | (cur[1] << 8), flags, stub if mode == "stub" else 0, 0, 0, 0) \
            + struct.pack("<4H", *fetch)
        n_w = self.s.mem_write(self.seg, ent, list(entry))
        n_w += self._w16(self.MAGIC_OFF + self.F_NHK, idx + 1)
        n_w += self.s.mem_write(seg, off, [0xCD, 0xD1])
        # (A one-shot hook on a hot path may already have fired and restored its bytes here.)
        if n_w != self.ENTRY_SIZE + 4 or self._u16(self.MAGIC_OFF + self.F_NHK) != idx + 1:
            raise RuntimeError(f"hook {name} did not land in guest memory")
        self.hooks.append({"id": idx, "seg": seg, "off": off, "name": name, "orig": cur, "mode": mode,
                           "why": why, "stub": stub, "entry": entry, "fetch": list(fetch), "string": string})
        return idx

    def relocate_len(self, seg: int, off: int) -> int:
        return len(self.relocate(seg, off)[0])

    def rearm(self, hook_id: int | None = None) -> int:
        """Re-arm one-shot hooks whose breakpoint has been consumed (original bytes are back)."""
        done = 0
        for h in self.hooks:
            if h["mode"] != "oneshot" or (hook_id is not None and h["id"] != hook_id):
                continue
            if bytes(self.s.mem_read(h["seg"], h["off"], 2)) == bytes(h["orig"]):
                self.s.mem_write(h["seg"], h["off"], [0xCD, 0xD1])
                done += 1
        return done

    def remove_hooks(self) -> None:
        """Restore all displaced bytes and empty the table."""
        for h in self.hooks:
            self.s.mem_write(h["seg"], h["off"], h["orig"])
        self.hooks = []
        self._w16(self.MAGIC_OFF + self.F_NHK, 0)

    def read(self, keep: int = 0) -> list[dict]:
        """Drain records written since the previous call (oldest kept if the ring overwrote some).

        The TSR ring holds `count` records; i_tot is a 32-bit monotonically increasing counter,
        so the unread window is [read_total, tot) clamped to the last `count` records. The window
        may wrap around the end of the ring and is then fetched in two chunks."""
        info = bytes(self.s.mem_read(self.seg, self.MAGIC_OFF + self.F_WR, 6))
        wr, tot = struct.unpack("<HI", info[:6])
        new = tot - self.read_total
        if new <= 0:
            return []
        if new > self.count:
            new = self.count
            start = wr                      # ring wrapped: take the newest full ring
        else:
            start = self.read_total % self.count
        self.read_total = tot
        first = min(new, self.count - start)
        raw = bytes(self.s.mem_read(self.ring, self.ring_off + start * self.REC_SIZE, first * self.REC_SIZE))
        if first < new:
            raw += bytes(self.s.mem_read(self.ring, self.ring_off, (new - first) * self.REC_SIZE))
        out = []
        for i in range(new):
            w = struct.unpack_from("<30H", raw, i * self.REC_SIZE)
            if w[0] >= len(self.hooks):
                continue                    # record being written right now (or stale)
            out.append({"id": w[0], "ax": w[1], "cx": w[2], "dx": w[3], "bx": w[4], "sp": w[5], "bp": w[6], "si": w[7],
                        "di": w[8], "ds": w[9], "es": w[10], "ss": w[11], "cs": w[12], "ip": w[13], "flags": w[14],
                                                "ticks": w[15], "stack": w[16:24], "fetch": w[24:28], "str_off": w[28], "str_len": w[29]})
        return out

    def string_of(self, rec: dict) -> bytes | None:
        """The string a string=True hook captured with this record (raw KOEI-TW bytes), or None.

        The record carries the arena offset as an absolute offset in the TSR segment. Strings are
        consumed in capture order, so a record whose offset is not where the previous consumption
        ended belongs to a string the arena has already overwritten: None (stale)."""
        n, off = rec.get("str_len", 0xFFFF), rec.get("str_off", 0)
        if n == 0xFFFF:
            return None
        expect = getattr(self, "_arena_next", None)
        if expect is not None and off != expect:
            self._arena_next = None
            return None
        self._arena_next = off + n
        if self._arena_next >= self.arena + self.asz:
            self._arena_next = self.arena
        first = min(n, self.arena + self.asz - off)
        raw = bytes(self.s.mem_read(self.seg, off, first)) if first > 0 else b""
        if first < n:
            raw += bytes(self.s.mem_read(self.seg, self.arena, n - first))
        return raw
