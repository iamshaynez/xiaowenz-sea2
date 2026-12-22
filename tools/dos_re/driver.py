#!/usr/bin/env python3
"""Scripted play of the unmodified 1994 kernel driven by what the kernel does, not by timing.

    from driver import Driver
    with Driver() as d:
        d.to_lisbon()                      # password -> main menu -> new game (João) -> prologue -> Lisbon
        print(d.text())                    # what the text pipeline last wrote, as a screen of cells
        d.probe...                         # tools/dos_re/state_probe.py

Boot: the reference environment (UW2TRACE.COM, FMDRV.COM, MAIN.EXE) with the standard hooks
(gen_hooks.HOOKS). Every key is confirmed by the kernel itself: `press` waits until the key
reaches translate_key (hook key_raw) and, for menu screens, until the game is back in
wait_input. `text()` rebuilds the text cells (80 columns x 50 rows) from the glyph events, so
scripts can act on what the original program wrote. Nothing here interprets rules.
"""
from __future__ import annotations

import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dosbox_session import DosSession, K, Tracer  # noqa: E402
import gen_hooks  # noqa: E402
import exe_map  # noqa: E402
import text_events as te  # noqa: E402
import trace_run  # noqa: E402

ROWS, COLS = 50, 80
# code ranges (file seg, first, last+1) that identify what the kernel is doing while it idles
MENU_WAIT = (0x0FEA, 0x3EE0, 0x3F70)        # wait_input / menu_loop
PORT_INPUT = (0x0FEA, 0xBA28, 0xBCAB)       # port key translation .. port_wait_frame (the town's input loop)
PORT_SCENE = (0x0FEA, 0xB303, 0xBE00)       # port town: draw_port_view, town_scene, the input functions

# Live return addresses on the kernel's stack: from SS:SP upwards every word pair whose segment is
# a code segment of MAIN.EXE and whose offset follows a call instruction (E8 near, 9A far, FF /2 /3
# indirect: the port town calls a facility with `lcall [bp-0xa]`). This does not depend on BP frames,
# which not every function of the program sets up. 2048 words = 4 KiB: functions reserve up to 270 bytes.
STACK_JS = """() => { const m = window.__DOS__.module, u32 = window.__mem.u32(); let u16 = m.HEAPU16;
    if (!u16 || u16.buffer !== u32.buffer) m.HEAPU16 = u16 = new Uint16Array(u32.buffer);
    const u8 = m.HEAPU8, base = window.__mem.base(), rb = %d >> 2, sg = %d >> 1, exeBase = %d;
    const cs = u16[sg + 1], ip = u32[rb + 8] & 0xffff, ss = u16[sg + 2], sp = u16[rb * 2 + 8];
    const codeSeg = (x) => { for (const f of [0, 0xfea, 0x1fd9, 0x2e09]) if (x === exeBase + f) return f; return -1; };
    const w = (a) => u8[base + (a & 0xfffff)] | (u8[base + ((a + 1) & 0xfffff)] << 8);
    const out = [], top = ss * 16;
    for (let i = 0; i < 2048; i++) {
        const a = top + ((sp + 2 * i) & 0xffff), off = w(a), seg = w(a + 2), f = codeSeg(seg);
        if (f < 0 || off < 6) continue;
        const c = seg * 16 + off;
        let via = u8[base + ((c - 3) & 0xfffff)] === 0xe8 || u8[base + ((c - 5) & 0xfffff)] === 0x9a;
        for (const len of [2, 3, 4]) if (u8[base + ((c - len) & 0xfffff)] === 0xff && [2, 3].includes((u8[base + ((c - len + 1) & 0xfffff)] >> 3) & 7)) via = true;
        if (via) out.push([f, off]);
    }
    return [cs - exeBase, ip & 0xffff, out]; }""" % (DosSession.REGS_G, DosSession.SEGS_G, 0)


def scene_roots() -> list[tuple[str, list[tuple[int, int, int]]]]:
    """The same scene table the browser bridge uses (gen_hooks.scene_roots -> scenes.json):
    [(name, [(file seg, first, last+1), ...]), ...]."""
    return [(r["name"], [tuple(rng) for rng in r["ranges"]]) for r in gen_hooks.scene_roots()]


class Driver:
    def __init__(self, headed: bool = False, hooks: list[str] | None = None, boot: bool = True):
        self.open(headed, hooks, boot)

    # -- lifecycle -----------------------------------------------------------
    def open(self, headed: bool, hooks: list[str] | None, boot: bool) -> None:
        self.s = DosSession(headed=headed, boot_opts={"conf": trace_run.build_conf(True), "tools": ["uw2trace.com"]})
        self.s.__enter__()
        self.s.wait(5)
        self.s.init_mem()
        self.tr = Tracer(self.s)
        info = self.tr.attach()
        if info.get("ver") != 5:
            raise RuntimeError(f"tracer not resident: {info}")
        self.by_name: dict[str, dict] = {}
        for spec in gen_hooks.hook_specs():
            if hooks is not None and spec["name"] not in hooks:
                continue
            hid = self.tr.add_hook(*self.s.seg(spec["seg"], spec["off"]), name=spec["name"], fetch=spec["fetch"], string=bool(spec["flags"] & 2))
            self.by_name[spec["name"]] = self.tr.hooks[hid]
        self.cells: dict[tuple[int, int], tuple[str, int, int]] = {}
        self.events: list[dict] = []
        self.shots = 0
        self.scene_roots = scene_roots()
        self.verbose = False
        spec = json.load(open(os.path.join(os.path.dirname(HERE), "..", "game", "public", "kernel-assets", "state_fields.json"), encoding="utf-8"))
        self.fields = spec["fields"]
        self.dgroup = self.s.exe_base + spec["dgroup_seg"]

    def close(self) -> None:
        try:
            self.tr.remove_hooks()
        except Exception as e:                     # the page is gone (closed, reloaded by the dev server)
            print(f"tracer not removed: {str(e).splitlines()[0][:120]}")
        self.s.__exit__(None, None, None)

    def __enter__(self) -> "Driver":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def add_hook(self, seg: int, off: int, name: str, fetch=(), string: bool = False) -> int:
        """One more breakpoint (file seg:off of MAIN.EXE); its hits are drained like the others."""
        hid = self.tr.add_hook(*self.s.seg(seg, off), name=name, fetch=fetch, string=string)
        self.by_name[name] = self.tr.hooks[hid]
        return hid

    # -- events --------------------------------------------------------------
    def drain(self) -> list[dict]:
        """Records the tracer has since the last call, as events (also folded into the text cells)."""
        exe_base = self.s.exe_base
        out = []
        for r in self.tr.read():
            name = self.tr.hooks[r["id"]]["name"]
            if name == "print_str":
                raw = self.tr.string_of(r)
                ev = {"kind": "text", "hook": name, **te.string_event(r, raw or b"", exe_base)}
            elif name == "draw_glyph":
                ev = {"kind": "glyph", "hook": name, **te.glyph_event(r)}
                self._cell(ev)
            else:
                ev = {"kind": "hook", "hook": name, "regs": {k: r[k] for k in ("ax", "bx", "cx", "dx", "si", "di", "bp", "ds", "cs", "ip")},
                      "caller": f"{(r['stack'][1] - exe_base) & 0xffff:04X}:{r['stack'][0]:04X}", "stack": r["stack"], "fetch": r["fetch"]}
            out.append(ev)
        self.events.extend(out)
        return out

    def _cell(self, g: dict) -> None:
        code = g["code"]
        if g["x"] is None or g["y"] is None:
            return
        col, row = g["x"] // te.CELL_W, g["y"] // 8
        if not (0 <= row < ROWS and 0 <= col < COLS):
            return
        wide = code >= 0x81 or (code < 0x20 and code != 0x20)   # double-byte characters are 16 px wide
        ch = g["chr"] if g["chr"] else " "
        self.cells[(row, col)] = (ch, g["color"], g["attr"])
        if wide and col + 1 < COLS:
            self.cells[(row, col + 1)] = ("", g["color"], g["attr"])

    def hits(self, name: str) -> int:
        return self.tr.hook_hits(self.by_name[name]["id"])

    def wait_hook(self, name: str, start: int | None = None, timeout: float = 30.0) -> bool:
        """Block until hook `name` is hit again (start = hit count to exceed; default: now)."""
        start = self.hits(name) if start is None else start
        t0 = time.time()
        while time.time() - t0 < timeout:
            time.sleep(0.05)
            if self.hits(name) > start:
                time.sleep(0.15)
                self.drain()
                return True
        return False

    def idle(self, seconds: float) -> None:
        end = time.time() + seconds
        while time.time() < end:
            time.sleep(0.1)
            self.drain()

    # -- where the kernel is -------------------------------------------------
    def scene(self) -> str:
        """Innermost scene on the kernel's call chain (facility name, "port", "sea", "title", ...; "" when
        none is on the stack). town_scene / slot_loop ("slot") are shared by land and sea: the program's
        own port variable DG[0xCAE] (0xFF = at sea) decides, as in scene_dispatch."""
        sc = self.scenes()
        if sc and sc[0] == "slot":
            sc = ["sea" if self.state()["port_index"] == 0xFF else "port"] + sc[1:]
        return sc[0] if sc else ""

    def scenes(self) -> list[str]:
        """The scene functions on the kernel's call chain, innermost first (the browser bridge's `frames`)."""
        where = self.where()
        out = []
        for seg, off in where:
            for name, ranges in self.scene_roots:
                if any(seg == s and a <= off < b for s, a, b in ranges):
                    if name not in out:
                        out.append(name)
                    break
        return out

    def town_free(self) -> bool:
        """The town loop is waiting for a key: port scene, no facility/story/menu function on the stack,
        and a live return address inside the town's input functions above nothing but the loop's own
        per-frame work. port_read_input redraws the NPCs and the clock itself (0000:BC22/BC31/BC3E
        call 0000:60E0 .. 0000:17C5), which nests up to six frames deep, so the input frame is not
        always among the first two: walk down past frames of the other code segments and stop at the
        first 0FEA frame -- inside the input loop (0FEA:BA28..BCAB) the town is idle, anything else
        (menu driver, prompt, list screen, town_after_step) means it is not."""
        if self.scene() != "port":
            return False
        for seg, off in self.where()[1:13]:
            if seg != 0x0FEA:                                       # the loop's own per-frame redraw (0000 / 1FD9 / 2E09)
                continue
            if 0x3312 <= off < 0x3390:                             # wait-for-release / poll (0FEA:3343): transient
                continue
            if PORT_INPUT[1] <= off < PORT_INPUT[2]:
                return True
            return False                                          # a menu / prompt / anything else above the loop
        return False

    def where(self) -> list[tuple[int, int]]:
        """(file seg, off) of where the kernel is and of the live return addresses on its stack (innermost first).
        While DOS runs a file request the CPU is on the DOS kernel's stack, where none of this is
        visible; the reading is then repeated until the program itself has the machine again (and the
        last good reading is kept if that takes longer)."""
        js = STACK_JS.replace("exeBase = 0", f"exeBase = {self.s.exe_base}")
        t0 = time.time()
        while True:
            cs, ip, parts = self.s.page.evaluate(js)
            if cs in (0, 0xFEA, 0x1FD9, 0x2E09) or time.time() - t0 > 1.0:
                if cs in (0, 0xFEA, 0x1FD9, 0x2E09) or not getattr(self, "_last_where", None):
                    self._last_where = [(cs, ip)] + [tuple(p) for p in parts]
                return self._last_where
            time.sleep(0.02)

    def box_waiting(self) -> bool:
        """The generic text box sub_0FEA_490B (323 call sites) is typing its text out or waiting for a
        key: it polls the input through 0000:5A1B -> 0000:59D7, not through wait_input, so neither at_menu
        nor the message_wait hook (0000:59C1) sees it, and the key that pages it is swallowed there
        (no key_raw). Seen at its two poll sites 0FEA:4994 (while typing) and 0FEA:49BF (waiting)."""
        return any(seg == 0x0FEA and off in (0x4994, 0x49BF) for seg, off in self.where()[:8])

    def list_waiting(self) -> bool:
        """The list box list_menu 0FEA:5BD0 (-> 0FEA:5AA6 -> 0FEA:5A24) is waiting for a key: it polls
        through poll_input 0FEA:336C in its own loop, with a random delay between polls, so it is not in
        wait_input and no hook sees it; recognised by its poll site 0FEA:5AC4 (Enter takes the item)."""
        return any(seg == 0x0FEA and 0x5AC4 <= off < 0x5AD0 for seg, off in self.where()[:10])

    @staticmethod
    def in_range(where: list[tuple[int, int]], rng: tuple[int, int, int]) -> bool:
        return any(seg == rng[0] and rng[1] <= off < rng[2] for seg, off in where)

    def at_menu(self) -> bool:
        """A menu-like screen is waiting for a key: wait_input / menu_loop (the generic menu driver), or
        the generic poll_key 0FEA:3572, which the name grid (2E09:26A5) and the other direct-input screens
        use instead (recognised by its poll site 0FEA:358D)."""
        w = self.where()
        return self.in_range(w, MENU_WAIT) or any(seg == 0x0FEA and 0x3581 <= off < 0x3592 for seg, off in w[:6])

    def in_town(self) -> bool:
        return self.in_range(self.where(), PORT_SCENE)

    def wait_scene(self, pred, timeout: float, poll: float = 0.1) -> bool:
        """Block until pred() holds on two consecutive samples."""
        t0, ok = time.time(), 0
        while time.time() - t0 < timeout:
            time.sleep(poll)
            self.drain()
            ok = ok + 1 if pred() else 0
            if ok >= 2:
                return True
        return False

    # -- polled state --------------------------------------------------------
    def state(self) -> dict[str, int]:
        """The guest variables of state_fields.json (the same table the browser bridge polls)."""
        end = max(f["off"] + (1 if f["type"] == "u8" else 2) + f.get("stride", 0) * 255 for f in self.fields)
        mem = self.s.page.evaluate("(a) => window.__mem.read(a[0], a[1])", [self.dgroup * 16, end])
        out = {}
        for f in self.fields:
            off = f["off"] + (f.get("stride", 0) * out[f["index"]] + f.get("element", 0) if "index" in f else 0)
            out[f["name"]] = mem[off] if f["type"] == "u8" else mem[off] | (mem[off + 1] << 8)
        return out

    def menu_select(self, index: int) -> None:
        """Move the menu cursor (DG[0xA160]) to item `index` with Up/Down keys."""
        for _ in range(60):
            cur = self.state()["menu_index"]
            if cur == index:
                return
            self.menu_key("down" if cur < index else "up", timeout=5)
        raise RuntimeError(f"menu cursor did not reach item {index}: {self.state()}")

    # -- text ----------------------------------------------------------------
    def text(self, rows: range | None = None, trim: bool = True) -> str:
        rows = rows or range(ROWS)
        out = []
        for row in rows:
            line = "".join(self.cells.get((row, c), (" ", 0, 0))[0] for c in range(COLS))
            out.append(f"{row:2d} {line.rstrip()}" if trim else f"{row:2d} {line}")
        return "\n".join(out)

    def row_text(self, row: int) -> str:
        return "".join(self.cells.get((row, c), (" ", 0, 0))[0] for c in range(COLS)).strip()

    def find(self, needle: str, start_row: int = 0) -> tuple[int, int] | None:
        """(row, col) of the first text that spells `needle`; spacing cells are ignored on both sides."""
        key = "".join(ch for ch in needle if not ch.isspace())
        for row in range(start_row, ROWS):
            line, cols = [], []
            for c in range(COLS):
                ch = self.cells.get((row, c), (" ", 0, 0))[0]
                if not ch.isspace():
                    line.append(ch)
                    cols.append(c)
            c = "".join(line).find(key)
            if c >= 0:
                return row, cols[c]
        return None

    # -- input ---------------------------------------------------------------
    def press(self, key: str, settle: float = 0.45, confirm: bool = True, timeout: float = 3.0) -> bool:
        """Send a key and wait until the kernel has translated it (hook key_raw) and settled."""
        start = self.hits("key_raw")
        self.s.press(key)
        ok = True
        if confirm and "key_raw" in self.by_name:
            t0 = time.time()
            while self.hits("key_raw") == start and time.time() - t0 < timeout:
                time.sleep(0.03)
            ok = self.hits("key_raw") > start
        self.idle(settle)
        return ok

    def menu_key(self, key: str, timeout: float = 20.0) -> bool:
        """Key on a menu screen: confirmed when the kernel is back in the menu wait."""
        ok = self.press(key, settle=0.25)
        back = self.wait_scene(self.at_menu, timeout)
        self.idle(0.35)
        return ok and back

    def shot(self, name: str) -> str:
        self.shots += 1
        return self.s.shot(f"drv_{name}")

    # -- flows ---------------------------------------------------------------
    def boot_password(self) -> None:
        """The localized build accepts any digits + Enter; then MAIN.EXE shows its main menu."""
        self.wait_hook("wait_input", start=-1, timeout=60)
        self.idle(1.0)
        for k in "12345":
            self.press(k, settle=0.3)
        self.menu_key("enter", timeout=60)
        self.idle(1.5)
        assert self.find("繼續航海") or self.find("開始新航海"), "main menu not reached\n" + self.text()

    def to_lisbon(self, character: int = 0) -> None:
        """Main menu -> 開始新航海 -> protagonist `character` -> profile 是 -> name entry 結束 -> 是 -> prologue."""
        if not (self.find("繼續航海") or self.find("開始新航海")):
            self.boot_password()
        self.menu_select(1)                    # 開始新航海 (the cursor itself is a sprite: no text)
        self.cells.clear()
        self.menu_key("enter")
        self.idle(1.0)
        for _ in range(character):
            self.menu_key("right", timeout=5)
        self.menu_key("enter")                 # protagonist
        self.cells.clear()
        self.menu_key("enter")                 # 是
        self.cells.clear()
        # name entry: the grid starts on "1畫"; 結束 is two cells to the left
        self.menu_key("left")
        self.menu_key("left")
        self.cells.clear()
        self.menu_key("enter")                 # 結束 = keep the default name
        self.cells.clear()
        self.menu_key("enter")                 # 是 -> prologue
        self.prologue()

    def prologue(self, max_enter: int = 30) -> None:
        """Advance the non-interactive prologue until the kernel sits in the port town loop."""
        self.cells.clear()
        for _ in range(max_enter):
            if self.wait_scene(self.in_town, 1.5):
                break
            self.s.press("enter")
            self.idle(0.9)
        self.cells.clear()
        assert self.wait_scene(self.in_town, 3.0), "prologue did not end in the port town\n" + self.text()
        self.idle(1.0)
        self.opening()

    def opening(self) -> None:
        """The first step in town starts the opening story event; advance it until the town is free again."""
        self.step("down")
        self.dismiss()

    def dismiss(self, tries: int = 12) -> None:
        """Advance whatever message is still open (Enter) until a step towards the harbour door moves the player."""
        for _ in range(tries):
            self.idle(0.8)
            if self.town_free():
                return
            self.s.press("enter")
            self.idle(0.9)
        raise RuntimeError("messages do not end\n" + self.text())

    # -- walking in port -----------------------------------------------------
    DIRS = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}

    def pos(self) -> tuple[int, int]:
        """Player's tile in the 96x96 port map (scroll + screen position)."""
        st = self.state()
        return st["town_scroll_x"] + st["town_player_x"], st["town_scroll_y"] + st["town_player_y"]

    def step(self, key: str, timeout: float = 2.0):
        """One tile in direction key; the new tile, the same tile when blocked, "scene" when a door took
        the kernel elsewhere. The key is sent only once the town loop is waiting for one: the program
        flushes the keyboard buffer while it animates, so keys sent earlier are lost."""
        self.wait_scene(self.town_free, 6.0, poll=0.03)
        p0 = self.pos()
        code = K[key]
        page = self.s.page
        key_event = "(c) => window.__DOS__.ci.sendKeyEvent(c[0], c[1])"
        # a short tap: the emulator repeats a key held longer than ~0.4 s, and a move blocked by a
        # message would then queue repeats that the program plays back later
        page.evaluate(key_event, [code, True])
        time.sleep(0.08)
        page.evaluate(key_event, [code, False])
        t0 = time.time()
        while time.time() - t0 < timeout:
            time.sleep(0.03)
            self.drain()
            if self.left_port() or self.pos() != p0:
                break
        if self.pos() == p0:
            time.sleep(0.3)                       # keys arriving now are emulator repeats of a stuck key
            h = self.hits("key_raw")
            time.sleep(0.3)
            if self.hits("key_raw") > h + 2:
                for k in self.DIRS:
                    page.evaluate(key_event, [K[k], False])
        # A blocked move is a 20-phase bump animation in which the tile variables take intermediate
        # values before they are restored: the result is the position once the town loop is idle again.
        settled, last = 0, None
        for _ in range(100):
            time.sleep(0.04)
            self.drain()
            if self.left_port():
                break
            p = self.pos()
            settled = settled + 1 if (p == last and self.town_free()) else 0
            last = p
            if settled >= 6:
                break
        return "scene" if self.left_port() else self.pos()

    def left_port(self, timeout: float = 1.0) -> bool:
        """The kernel is (and stays) in a facility or story event: a door took it out of the town loop."""
        t0 = time.time()
        while time.time() - t0 < timeout:
            sc = self.scene()
            if sc == "port":
                return False
            if sc:
                return True
            time.sleep(0.05)
        return False

    def route(self, a, b, blocked: set) -> list[str] | None:
        """Shortest key sequence from tile a to tile b, avoiding edges known to be blocked."""
        from collections import deque
        prev = {a: None}
        q = deque([a])
        while q:
            c = q.popleft()
            if c == b:
                break
            for k, (dx, dy) in self.DIRS.items():
                n = (c[0] + dx, c[1] + dy)
                if not (0 <= n[0] < 96 and 0 <= n[1] < 96) or n in prev or ((c, k) in blocked):
                    continue
                prev[n] = (c, k)
                q.append(n)
        if b not in prev:
            return None
        path, c = [], b
        while prev[c]:
            c, k = prev[c]
            path.append(k)
        return path[::-1]

    def walk_to(self, tx: int, ty: int, timeout: float = 120.0, blocked: set | None = None, avoid=()):
        """Walk to tile (tx, ty); returns True when there, "scene" when a door took the kernel elsewhere.
        Tiles in `avoid` (the other doors) are never stepped on."""
        # edges learned by earlier walks stay; the doors to avoid are only kept out of this walk's routes
        blocked = set() if blocked is None else blocked
        bars = set(blocked)
        for t in avoid:
            if t != (tx, ty):
                for k in self.DIRS:
                    bars.add(((t[0] - self.DIRS[k][0], t[1] - self.DIRS[k][1]), k))
        t0 = time.time()
        while time.time() - t0 < timeout:
            x, y = self.pos()
            if (x, y) == (tx, ty):
                return True
            path = self.route((x, y), (tx, ty), bars)
            if not path:
                raise RuntimeError(f"no route from {(x, y)} to {(tx, ty)}: {len(blocked)} blocked edges")
            if not self.wait_scene(self.town_free, 3.0, poll=0.05):
                if self.scene() != "port":
                    return "scene"
                self.dismiss()               # a message opened while walking (time of day, a sign, ...)
            t0 = time.time()
            r = self.step(path[0])
            if r == (x, y) and not self.town_free():
                # the step never reached the walk loop (a message or an event had the kernel)
                self.leave_scene(timeout=20.0)
                r = self.step(path[0])
            if self.verbose:
                print(f"    walk {path[0]:5s} from {(x, y)} -> {r}  {time.time() - t0:.1f}s  scene={self.scene()} free={self.town_free()}")
            if r == "scene":
                return "scene"
            dx, dy = self.DIRS[path[0]]
            if r != (x + dx, y + dy):
                # No move, or the program's own sidestep: a blocked step slides the player one tile
                # towards the nearer open side (town_move 0000:66BE), which is not progress here.
                blocked.add(((x, y), path[0]))
                bars.add(((x, y), path[0]))
        return False

    def teleport(self, x: int, y: int) -> None:
        """Test tooling only: put the player on tile (x, y) by writing the two position variables
        (screen tile = absolute - camera) while the town loop is idle. The program then continues from
        there exactly as after a step; nothing else is touched."""
        self.wait_scene(self.town_free, 6.0, poll=0.03)
        sx, sy = self.state()["town_scroll_x"], self.state()["town_scroll_y"]
        if not (2 <= x - sx <= 20 and 2 <= y - sy <= 20):
            sx = min(max(x - 12, 0), 0x48)
            sy = min(max(y - 12, 0), 0x48)
        w = lambda v: [v & 255, v >> 8]
        # DG+0xCB4 scroll x, DG+0xCB6 scroll y, DG+0xCB8 player x, DG+0xCBA player y (words)
        self.s.page.evaluate("(a) => window.__mem.write(a[0], a[1])", [self.dgroup * 16 + 0xCB4, w(sx) + w(sy) + w(x - sx) + w(y - sy)])
        self.idle(0.3)
        self.drain()

    def enter_door(self, x: int, y: int, side: str = "down") -> str:
        """Stand next to door tile (x, y) (on the `side` opposite to the door), step into it, and
        return the scene the kernel went to."""
        dx, dy = self.DIRS[side]
        self.teleport(x + dx, y + dy)
        key = {"down": "up", "up": "down", "left": "right", "right": "left"}[side]
        r = self.step(key)
        self.idle(1.0)
        return self.scene() if r == "scene" or self.scene() != "port" else "port"

    def leave_scene(self, keys=("esc", "enter"), timeout: float = 60.0) -> bool:
        """Press keys until the kernel is back in the town loop (leaving whatever facility or story
        event it was in). Between the pages of a message the town loop looks idle for a moment, so
        the free state has to last."""
        t0 = time.time()
        while time.time() - t0 < timeout:
            if self.wait_scene(self.town_free, 2.0, poll=0.1):
                return True
            for k in keys:
                self.s.press(k)
                self.idle(1.0)
                if self.wait_scene(self.town_free, 2.0, poll=0.1):
                    return True
        return False

    def load_game(self) -> None:
        """Main menu with the cursor on 繼續航海 (first item): Enter loads the save in KOUKAI2.DAT."""
        if not (self.find("繼續航海") or self.find("開始新航海")):
            self.boot_password()
        self.cells.clear()
        self.menu_key("enter", timeout=60)
        self.idle(2.0)


if __name__ == "__main__":
    with Driver() as d:
        d.to_lisbon()
        d.idle(1.0)
        print(d.text())
        d.shot("to_lisbon")
