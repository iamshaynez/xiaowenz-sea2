#!/usr/bin/env python3
"""Offline consistency checks for the observation layer (no emulator needed). Run this first.

    selftest.py

The tracer's layout is written down in three places that must agree: uw2trace.asm (the resident
code), dosbox_session.Tracer (Python host) and game/kernel/observe.ts (browser bridge). This
checks them against each other and against the generated artifacts, so a drift between them is
caught before any game is booted.
"""
from __future__ import annotations

import json
import os
import random
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, "tools", "dos_extract"))
import dosbox_session as ds  # noqa: E402
import text_events as te  # noqa: E402
import gen_hooks  # noqa: E402

ASM = os.path.join(HERE, "tsr", "uw2trace.asm")
TS = os.path.join(ROOT, "game", "kernel", "observe.ts")
ASSETS = os.path.join(ROOT, "game", "public", "kernel-assets")
failures: list[str] = []


def check(cond: bool, what: str) -> None:
    print(("ok    " if cond else "FAIL  ") + what)
    if not cond:
        failures.append(what)


def asm_equ(name: str) -> int:
    m = re.search(rf"^{name}\s+equ\s+([0-9A-Fa-fx]+)", open(ASM).read(), re.M)
    return int(m.group(1), 0) if m else -1


def asm_info_offsets() -> dict[str, int]:
    """Offsets of the labelled fields of the info block, computed from the declarations."""
    src = open(ASM).read()
    block = src[src.index("\ninfo:"):src.index("; ---------------------------------------------------------------- int D1")]
    out: dict[str, int] = {}
    off = 0
    for line in block.splitlines():
        code = line.split(";", 1)[0].strip()
        if not code:
            continue
        label, colon, directive = code.partition(":")         # anonymous lines (`dw 0, 0`) only take space
        if not directive.strip():
            label, directive = "", code
        if label and label != "info":
            out[label] = off
        kind, _, args = directive.strip().partition(" ")
        items = [x for x in args.split(",") if x.strip()]
        if kind == "db":
            off += sum(len(x.strip().strip("'")) for x in items)
        else:
            off += {"dw": 2, "dd": 4}[kind] * len(items)
    return out


def main() -> int:
    T = ds.Tracer
    asm_text = open(ASM).read()
    ts = open(TS, encoding="utf-8").read()

    # 1. the Python host still has its whole API (a refactor once removed add_hook unnoticed)
    methods = ["attach", "add_hook", "relocate", "relocate_len", "rearm", "remove_hooks", "read", "string_of", "hook_hits", "counters"]
    check(all(callable(getattr(T, m, None)) for m in methods), f"Tracer API complete: {', '.join(methods)}")
    check(callable(ds.relocate_prologue), "relocate_prologue is a module-level function")

    # 2. sizes: asm == python == typescript
    def ts_const(name: str) -> int:
        return int(re.search(rf"\b{name} = (\d+)", ts).group(1))

    check(asm_equ("REC_SIZE") == T.REC_SIZE == ts_const("REC_SIZE"), f"record size: asm={asm_equ('REC_SIZE')} python={T.REC_SIZE} ts={ts_const('REC_SIZE')}")
    check(asm_equ("ENTRY_SIZE") == T.ENTRY_SIZE == ts_const("ENTRY_SIZE"), f"entry size: asm={asm_equ('ENTRY_SIZE')} python={T.ENTRY_SIZE} ts={ts_const('ENTRY_SIZE')}")
    check(asm_equ("STUB_SIZE") == T.STUB_SIZE == ts_const("STUB_SIZE"), f"stub size: asm={asm_equ('STUB_SIZE')} python={T.STUB_SIZE} ts={ts_const('STUB_SIZE')}")
    check(asm_equ("MAX_HOOKS") == T.MAX_HOOKS == ts_const("MAX_HOOKS"), f"max hooks: asm={asm_equ('MAX_HOOKS')} python={T.MAX_HOOKS} ts={ts_const('MAX_HOOKS')}")
    check(asm_equ("STR_MAX") == T.STR_MAX, f"max string: asm={asm_equ('STR_MAX')} python={T.STR_MAX}")
    check(re.search(r"new Array<number>\(REC_SIZE / 2\)", ts) is not None, "typescript unpacks the record as 16-bit words")
    check(16 + 8 + T.MAX_FETCH + 2 == T.REC_SIZE // 2, f"record = 16 regs + 8 stack + {T.MAX_FETCH} fetch + 2 string words")
    check(asm_equ("RING_RECORDS") * asm_equ("REC_SIZE") + asm_equ("ARENA_SIZE") + 0x100 < 0x10000, "tracer image fits one 64 KiB segment")

    # 3. info block field offsets: asm labels == python F_* == typescript F map
    info = asm_info_offsets()
    py_f = {"ver": T.F_VER, "ring": T.F_RING, "ring_off": T.F_RING_OFF, "cnt": T.F_CNT, "wr": T.F_WR, "tot": T.F_TOT, "nhk": T.F_NHK,
            "arena": T.F_ARENA, "asz": T.F_ASZ, "tab": T.F_TAB, "hits": T.F_HITS, "found": T.F_FOUND, "stubs": T.F_STUBS, "hhits": T.F_HHITS}
    ts_f = {k: int(v) for k, v in re.findall(r"(\w+): (\d+)", re.search(r"const F = \{([^}]*)\}", ts).group(1))}
    ts_name = {"ring_off": "ringOff"}
    for k, v in py_f.items():          # all three are offsets from the start of the info block ('UW2T')
        ts_v = ts_f.get(ts_name.get(k, k), "not used")
        check(info.get("i_" + k) == v and ts_v in (v, "not used"),
              f"info field {k}: asm=+{info.get('i_' + k)} python=+{v} ts=+{ts_v}")
    check(re.search(r"mov dx, arena_end[^\n]*\n\s+int 0x27", asm_text) is not None, "resident end (int 27h) covers the string arena")

    # 4. generated hooks: file bytes and prologue relocation
    specs = json.load(open(os.path.join(ASSETS, "hooks.json"), encoding="utf-8"))
    img = open(ds.DosSession.MAIN_EXE, "rb").read()[0x5200:]
    check(specs == gen_hooks.hook_specs(), f"hooks.json is what gen_hooks.py produces now ({len(specs)} hooks)")
    for s in specs:
        code = img[s["seg"] * 16 + s["off"]: s["seg"] * 16 + s["off"] + 16]
        orig, stub, _ = ds.relocate_prologue(code, s["seg"], T.RELOC_MNEMONICS, T.MAX_DISPLACED, T.MAX_STUB_CODE)
        check(s["orig"] == code[:2].hex() and bytes.fromhex(s["prologue"]) == orig and bytes.fromhex(s["stub"]) == stub
              and s["displaced"] == len(orig) and s["flags"] & 1 == 1 and s["flags"] >> 8 == len(orig) and len(stub) <= T.STUB_SIZE - 10,
              f"hook {s['name']} {s['seg']:04X}:{s['off']:04X}: displaced {s['displaced']}, stub {s['stub']}")
    check([s["name"] for s in specs if s["flags"] & 2] == ["print_str"], "only print_str captures strings")

    # 5. character table and the decoder
    from koei_tw_codec import decode_koei_tw
    table = json.load(open(os.path.join(ASSETS, "koei_tw.json"), encoding="utf-8"))
    random.seed(7)
    sample = random.sample(list(table), 300)
    check(all(decode_koei_tw(bytes([int(c) >> 8, int(c) & 255])) == table[c] for c in sample),
          f"koei_tw.json agrees with the codec on 300 sampled codes ({len(table)} codes)")
    name = decode_koei_tw(bytes.fromhex("aea6a960"))              # any two double-byte characters
    toks = te.tokenize(b"\x1bC0\x1bB7" + bytes.fromhex("aea6a960") + b" \x1b=r!\x1bM3A\x1bW\r\n")
    check([list(t)[0] for t in toks] == ["attr", "b", "t", "at", "color", "t", "wait", "cr", "lf"]
          and toks[0] == {"attr": 0} and toks[1] == {"b": 7} and toks[2]["t"] == name + " " and toks[3] == {"at": [(0x72 - 0x20) * 8, (0x21 - 0x20) * 8]}
          and toks[4] == {"color": 3} and toks[5] == {"t": "A"}, f"tokenize: {[list(t)[0] for t in toks]}")
    check(te.plain_text(toks) == name + " \nA", f"plain_text: {te.plain_text(toks)!r}")
    check(te.CELL_W == 8 and "x: r.fetch[0] * 8" in ts, "x cell unit is 8 px in python and typescript")

    # 6. names file addresses resolve to function entries in the static map
    import exe_map
    names = json.load(open(os.path.join(HERE, "exe_names.json"), encoding="utf-8"))
    unresolved = [k for k in names if exe_map.fn_of(exe_map.parse(k))[0] != exe_map.parse(k)]
    check(not unresolved, f"exe_names.json: {len(names)} names, all function entries {unresolved[:4]}")

    # 7. both hosts serve conventional RAM directly. The handler walk (`_dumpMemory(1)`) changes what
    #    the game draws (hookdiff.py), so it may only be reachable for addresses above that RAM.
    def body(src: str, head: str, end: str) -> str:
        return src[src.index(head):src.index(end, src.index(head))]

    ts_read = body(ts, "  read(addr: number, n: number): Uint8Array {", "  write(addr: number, data: ArrayLike<number>): number {")
    ts_write = body(ts, "  write(addr: number, data: ArrayLike<number>): number {", "\n  }\n")
    py_mem = ds.DosSession.JS_MEM                             # already an f-string result: single braces
    ds_source = open(ds.__file__, encoding="utf-8").read()
    py_read = body(py_mem, "        read(addr, n) {", "        write(addr, data) {")
    py_write = body(py_mem, "        write(addr, data) {", "        handlers() {")
    check("<= CONVENTIONAL_END)" in ts_read and ts_read.index("<= CONVENTIONAL_END)") < ts_read.index("this.refresh()")
          and "<= CONVENTIONAL_END)" in ts_write and ts_write.index("<= CONVENTIONAL_END)") < ts_write.index("this.refresh()")
          and ts.count("this.refresh()") == 2 and "this.mem.refresh()" not in ts,
          "observe.ts: the memory walk is only reachable above conventional RAM (read/write fallbacks)")
    check("<= 0xa0000)" in py_read and py_read.index("<= 0xa0000)") < py_read.index("this.touch()")
          and "<= 0xa0000)" in py_write and py_write.index("<= 0xa0000)") < py_write.index("this.touch()")
          and "begin() { this.batch = true; }" in py_mem,
          "dosbox_session.py: JS_MEM read/write take the direct path below 0xa0000")

    # 8. the generated tables are the ones gen_hooks.py computes, and the scene table describes the
    #    program: facility roots are the entries of the port town's far-pointer table DG+0xA612.
    import fptr
    scenes = json.load(open(os.path.join(ASSETS, "scenes.json"), encoding="utf-8"))
    check(scenes == json.loads(json.dumps({"roots": gen_hooks.scene_roots()})), "scenes.json is what gen_hooks.scene_roots() computes")
    fields = json.load(open(os.path.join(ASSETS, "state_fields.json"), encoding="utf-8"))
    # the save routine writes DGROUP[0xCA4..0x8778) (32,164 bytes with the 0x300-byte buffer): a polled
    # variable inside that range is part of the saved state; one outside is a working variable
    inside = [f for f in fields["fields"] if 0xCA4 <= f["off"] < 0x8778]
    fits = all(f["off"] + f.get("stride", 0) * 255 + 1 <= 0x8778 for f in inside)
    check(len(inside) >= 8 and fits and fields["dgroup_seg"] == gen_hooks.DGROUP_SEG,
          f"state_fields.json: {len(fields['fields'])} DGROUP variables, {len(inside)} of them in the saved state block [0xCA4, 0x8778)")
    fac = [r for r in scenes["roots"] if r.get("tw")]
    table_ok = all(fptr.farptr(0xA612 + 4 * i) == (r["ranges"][0][0], r["ranges"][0][1]) for i, r in enumerate(fac))
    ordered = all(a < b for r in scenes["roots"] for _, a, b in r["ranges"])
    names_ = [r["name"] for r in scenes["roots"]]
    check(len(fac) == 12 and table_ok and ordered and all(n in names_ for n in ("duel", "battle", "sea", "story", "port", "title", "slot_select", "new_game", "game_over"))
          and len(set(names_)) == len(names_),
          "scene roots: the twelve facilities are the door function table entries in order, ranges are sane, sea/story/port/game_over/command_menu/system_menu present")
    check("title" in names_ and "system_menu" in names_ and "command_menu" in names_ and "info_menu" in names_ and "fleet_menu" in names_
          and (0x1FD9, 0x119E, 0x125C) in [tuple(x) for r in scenes["roots"] if r["name"] == "command_menu" for x in r["ranges"]]
          and (0x1FD9, 0x1361, 0x13C1) in [tuple(x) for r in scenes["roots"] if r["name"] == "port" for x in r["ranges"]],
          "scene roots: the port's four buttons and the save/load menu are their own scenes; port_read_key belongs to the port")
    # the scene table describes real code: the ranges lie inside the code segments, do not overlap each
    # other, and the names the program gives the doors (MENU.DAT record 58) match the facility order
    import exe_map
    m = exe_map.build()
    code_ok = all(sg in (0x0000, 0x0FEA, 0x1FD9, 0x2E09) for r in scenes["roots"] for sg, _, _ in r["ranges"])
    ivs = sorted((sg, a, b, r["name"]) for r in scenes["roots"] for sg, a, b in r["ranges"])
    overlap = [(x[2], x[3], y[2], y[3]) for x, y in zip(ivs, ivs[1:]) if y[0] == x[0] and y[1] < x[2]]
    menu = open(os.path.join(ROOT, "dos_game", "Uncharted.Waters.2", "sea2", "MENU.DAT"), "rb").read()
    import struct
    from koei_tw_codec import decode_koei_tw
    blk = struct.unpack_from(">H", menu, 2 * 58)[0]
    names58 = [decode_koei_tw(p) for p in menu[blk + 2:struct.unpack_from(">H", menu, 2 * 59)[0]].split(b"\0") if p]
    check(code_ok and not overlap and names58 == [r["tw"] for r in fac],
          f"scene roots: inside code segments, no overlapping ranges, MENU.DAT record 58 names the doors in order: {' '.join(names58)}")
    names = {h["name"]: (h["seg"], h["off"]) for h in gen_hooks.hook_specs()}
    fe = names.get("facility_enter")
    check(fe is not None and fe[0] == 0x0FEA and 0xB81A <= fe[1] < 0xBA27, "facility_enter hook lies inside town_after_step (0FEA:B81A..)")
    scan = body(ts, "  private stackFrames(): string[] {", "  private pollScene()")
    check("refresh(" not in scan and "u8[base + (a & 0xfffff)]" in scan and ts.count("this.refresh()") == 2,
          "observe.ts: the stack scan reads conventional RAM directly and never walks the page handlers")

    # 9. the program's save files: kept in the browser for playing, never by tooling sessions
    bt = open(os.path.join(ROOT, "game", "kernel", "boot.ts"), encoding="utf-8").read()
    kt = open(os.path.join(ROOT, "game", "kernel", "kernel.ts"), encoding="utf-8").read()
    check(os.path.exists(os.path.join(ROOT, "game", "kernel", "saves.ts"))
          and "import { loadSavedFiles, rememberFiles, syncSaves }" in bt
          and "saveChangedAt && now - saveChangedAt > 6000" in bt
          and bt.index("const saved = NO_SAVE") < bt.index("const all = [...entries, ...saved, conf]")
          and "import { bootKernel" in kt,
          "boot.ts / kernel.ts: stored save files are appended after the pristine ones (they override)")
    check('"&nosave=1"' in ds_source, "dosbox_session.py: tooling sessions boot with nosave=1 (no file sync in the background)")

    # 10. remaster presentation layer contains zero game-logic imports
    remaster_dir = os.path.join(ROOT, "game", "remaster")
    if os.path.isdir(remaster_dir):
        bad_imports = []
        forbidden = ("orthodoxData", "gameState", "systems/", "src/data/", "src/state/")
        for fn in sorted(os.listdir(remaster_dir)):
            if not fn.endswith((".ts", ".tsx", ".js")):
                continue
            txt = open(os.path.join(remaster_dir, fn), encoding="utf-8").read()
            for tok in forbidden:
                if tok in txt:
                    bad_imports.append(f"{fn}:{tok}")
        check(not bad_imports, f"remaster/: zero imports of old game logic/data ({bad_imports[:4]})")

    # 11. current architecture & kernel-fidelity guards (Renaissance remaster, zero guest RAM teleport)
    game_dir = os.path.join(ROOT, "game")
    check(not os.path.isdir(os.path.join(game_dir, "src"))
          and not os.path.isdir(os.path.join(game_dir, "showcase"))
          and not os.path.isdir(os.path.join(ROOT, "demos")),
          "legacy TypeScript rewrite (game/src), showcase demo and demos/ are removed")
    ts_cfg = json.load(open(os.path.join(game_dir, "tsconfig.json"), encoding="utf-8"))
    inc = ts_cfg.get("include", [])
    check("kernel" in inc and "remaster" in inc and "src" not in inc,
          f"tsconfig.json type-checks kernel/ and remaster/ ({inc})")
    pkg = json.load(open(os.path.join(game_dir, "package.json"), encoding="utf-8"))
    check("tsc --noEmit" in pkg.get("scripts", {}).get("build", ""), "npm run build runs tsc --noEmit before vite build")
    aw = open(os.path.join(game_dir, "remaster", "autoWalk.ts"), encoding="utf-8").read()
    ob_src = open(os.path.join(game_dir, "kernel", "observe.ts"), encoding="utf-8").read()
    wpos_body = body(ob_src, "writeTownPositionBlock(data: Uint8Array): boolean", "decodeKoeiTw")
    check("mem.write" not in aw and "phys_write" not in aw and "_dumpMemory" not in aw and "(ty + 1) * MAP_SIZE" in aw
          and "writeTownPositionBlock" in aw and "writeTownPositionBlock" in ob_src
          and "data.length !== 8" in wpos_body and "0xcb4" in wpos_body.lower()
          and "0x12ae" not in wpos_body.lower() and "0x532" not in wpos_body,
          "remaster RAM writes restricted to the 8-byte position block via Observer.writeTownPositionBlock; autoWalk uses exact 0x6076 row")
    mt = open(os.path.join(game_dir, "remaster", "main.ts"), encoding="utf-8").read()
    check("'0FEA:635D'" in mt and "12345" not in mt and "2000" in mt,
          "main.ts handles startup password via stack return 0FEA:635D (Enter only), no 12345 typing, has 2s transition DOS safety valve")
    md = open(os.path.join(game_dir, "remaster", "model.ts"), encoding="utf-8").read()
    hrs = body(md, "export function isDoorOpenAtSlot", "export function cultureAccentColor")
    check("doorId === 3 || doorId === 4 || doorId === 7" in hrs and "h < 4 || h >= 8" in hrs
          and "h === 2" in hrs and "doorId === 10" in hrs and "doorId === 11" in hrs,
          "isDoorOpenAtSlot matches disassembled 0FEA:B85C jump-table hours (24h harbor/inn/npc, 02:00 shop secret, etc.)")
    dead_renderers = ["lisbonTownRenderer.ts", "seaIsoRenderer.ts"]
    check(all(not os.path.exists(os.path.join(game_dir, "remaster", f)) for f in dead_renderers),
          "unwired pixel renderers (lisbonTownRenderer / seaIsoRenderer) removed")

    # 12. QoL batch guards (trade / save / backup / backlog / sea map / quick supply column macros):
    #     ZERO guest RAM writes anywhere in game/remaster outside autoWalk's 8-byte position block;
    #     file-layer save restore only touches GAME/KOUKAI2.DAT via ci.fsWriteFile;
    #     QoL IndexedDB is separate from kernel save mirror DB (version stays 1).
    ram_write_hits = []
    tp_callers = []
    fs_write_files = []
    for fn in sorted(os.listdir(remaster_dir)):
        if not fn.endswith(".ts"):
            continue
        txt = open(os.path.join(remaster_dir, fn), encoding="utf-8").read()
        for tok in ("mem.write(", "_dumpMemory", "phys_write", "HEAPU8["):
            if tok in txt:
                ram_write_hits.append(f"{fn}:{tok}")
        if "writeTownPositionBlock" in txt:
            tp_callers.append(fn)
        if "fsWriteFile(" in txt:
            fs_write_files.append(fn)
    check(not ram_write_hits and tp_callers == ["autoWalk.ts"],
          f"all game/remaster modules perform zero guest RAM writes (teleport via autoWalk only): {ram_write_hits}, {tp_callers}")
    check(fs_write_files == ["saveBackups.ts"],
          f"fsWriteFile only used by file-level save backup restore ({fs_write_files})")
    sb_src = open(os.path.join(remaster_dir, "saveBackups.ts"), encoding="utf-8").read()
    check("fsWriteFile('GAME/KOUKAI2.DAT'" in sb_src and "bytesEqual" in sb_src and "328991" in sb_src,
          "saveBackups restores only verbatim 328991-byte GAME/KOUKAI2.DAT with read-back byte equality check")
    qol_src = open(os.path.join(remaster_dir, "qolStore.ts"), encoding="utf-8").read()
    sv_src = open(os.path.join(game_dir, "kernel", "saves.ts"), encoding="utf-8").read()
    check("const DB_NAME = 'xiaowenz-sea2-qol'" in qol_src
          and "const DB_NAME = 'xiaowenz-sea2-kernel'" in sv_src and "indexedDB.open(DB_NAME, 1)" in sv_src,
          "QoL IndexedDB uses separate 'xiaowenz-sea2-qol' DB; kernel 'xiaowenz-sea2-kernel' DB stays at version 1")
    mbg = body(ob_src, "readMarketBuyGoodsLive():", "readMarketLive():")
    check("0x728" not in mbg.replace("0x728` is the goods NAME pointer table", "")
          and "0x728 + " not in mbg and "0x728+" not in mbg and "mem.write" not in mbg and "_dumpMemory" not in mbg
          and "readMarketLive" in ob_src,
          "readMarketBuyGoodsLive never derives prices from 0x728 name pointer table and stays read-only")
    ig_src = open(os.path.join(remaster_dir, "inputGate.ts"), encoding="utf-8").read()
    npk = body(ig_src, "private async tapNumpadKey(", "numpadMaxFill(): Promise<void>")
    check("'key_code'" in npk and "'key_raw'" in npk and "Date.now()" in npk,
          "tapNumpadKey confirms delivery via key_raw + key_code sum and uses Date.now() wall clock")
    uio = open(os.path.join(remaster_dir, "uiOverlay.ts"), encoding="utf-8").read()
    check("Key['5']" in uio,
          "sea compass center destination button sends ASCII '5' (kernel 2E09:310B destination picker)")
    tr_src = open(os.path.join(remaster_dir, "tradeRunner.ts"), encoding="utf-8").read()
    check("0x728" not in tr_src,
          "tradeRunner uses zero 0x728 references (all prices from kernel screen/live fields only)")

    print(f"\n{len(failures)} failure(s)" if failures else "\nall checks passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
