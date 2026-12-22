#!/usr/bin/env python3
"""The scripted driver (driver.py) reading the in-browser bridge instead of the Python tracer.

    from bridge_driver import BridgeDriver
    with BridgeDriver() as d: ...

Same page, same inputs, same decisions as driver.Driver; only the source of events differs: the
kernel page runs with ?observe=1, and everything the driver acts on (keys read, text cells, hook hit
counts) comes from window.__DOS__.observer (game/kernel/observe.ts). tools/dos_re/scene_test.py
plays one scenario with both drivers and compares what they saw.
"""
from __future__ import annotations

import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dosbox_session import DosSession, URL  # noqa: E402
import driver  # noqa: E402
import gen_hooks  # noqa: E402
import trace_run  # noqa: E402


class BridgeDriver(driver.Driver):
    def __init__(self, headed: bool = False, hooks: list[str] | None = None, boot: bool = True, query: str = "", url: str = ""):
        self.query = query
        self.url = url
        self.open(headed, hooks, boot)

    def open(self, headed: bool, hooks: list[str] | None, boot: bool) -> None:
        q = "&observe=1" + (f"&hooks={','.join(hooks)}" if hooks else "") + self.query
        self.s = DosSession(headed=headed, query=q, boot_opts={"conf": trace_run.build_conf(True)}, base_url=self.url or URL)
        self.s.__enter__()
        self.s.wait(5)
        self.s.init_mem()
        self.s.page.wait_for_function("() => window.__DOS__ && window.__DOS__.observer && window.__DOS__.observer.armed", timeout=90000)
        # where MAIN.EXE was loaded: the bridge found it when it armed the tracer (no Python tracer here)
        # (init_mem's own search fails here: the armed hooks have patched the first bytes of functions)
        self.s._exe_base = self.s.page.evaluate("() => window.__DOS__.observer.exeBase")
        assert self.s.exe_base and self.s.exe_base != 0x2CC, f"exe base {self.s.exe_base:#x}"
        self.by_name: dict[str, dict] = {s["name"]: {} for s in gen_hooks.hook_specs() if hooks is None or s["name"] in hooks}
        self.cells: dict[tuple[int, int], tuple[str, int, int]] = {}
        self.events: list[dict] = []
        self.shots = 0
        self.scene_roots = driver.scene_roots()
        self.verbose = False
        spec = json.load(open(os.path.join(HERE, "..", "..", "game", "public", "kernel-assets", "state_fields.json"), encoding="utf-8"))
        self.fields = spec["fields"]
        self.dgroup = self.s.exe_base + spec["dgroup_seg"]
        self._seen = 0

    def close(self) -> None:
        self.s.__exit__(None, None, None)

    def reload(self) -> None:
        """Load the kernel page again in the same browser context (what a player does): the emulator
        starts from scratch (the page is opened with ?noauto=1, so tooling boots it again), the files
        the page kept in IndexedDB come back with it."""
        page = self.s.page
        page.evaluate("() => window.__DOS__ && window.__DOS__.exit && window.__DOS__.exit()") if page.evaluate(
            "() => !!(window.__DOS__ && window.__DOS__.exit)") else None
        page.wait_for_timeout(500)
        page.reload(wait_until="load")
        page.wait_for_function("() => typeof window.bootDOS === 'function'", timeout=30000)
        opts = dict(self.s.boot_opts)
        opts.setdefault("backend", self.s.backend)
        page.evaluate("(o) => { window.__DOS__ = null; window.bootDOS(o); }", opts)
        page.wait_for_function("() => window.__DOS__ && window.__DOS__.ready", timeout=120000)
        self.s.init_mem()
        page.wait_for_function("() => window.__DOS__.observer && window.__DOS__.observer.armed", timeout=90000)
        self.s._exe_base = page.evaluate("() => window.__DOS__.observer.exeBase")
        self.cells = {}
        self.events = []
        self._seen = 0

    def add_hook(self, *a, **k):                       # the bridge arms the hooks itself
        raise RuntimeError("BridgeDriver uses the hooks the kernel page armed")

    def drain(self) -> list[dict]:
        page = self.s.page
        new = page.evaluate("(n) => window.__DOS__.observer.events.slice(n)", self._seen) or []
        self._seen += len(new)
        out = []
        for e in new:
            if e["kind"] == "text":
                ev = {"kind": "text", "hook": "print_str", "hook_ev": e, "text": e.get("text"), "x": e.get("x"), "y": e.get("y"),
                      "color": e.get("color"), "attr": e.get("attr"), "caller": e.get("caller"), "tokens": e.get("tokens")}
            elif e["kind"] == "glyph":
                ev = {"kind": "glyph", "hook": "draw_glyph", "hook_ev": e, "code": e.get("code"), "chr": e.get("chr"), "x": e.get("x"),
                      "y": e.get("y"), "color": e.get("color"), "attr": e.get("attr")}
                self._cell(ev)
            else:
                ev = {"kind": e["kind"], "hook": e.get("hook", ""), "caller": e.get("caller", ""), "regs": e.get("regs"),
                      "fetch": e.get("fetch"), "stack": e.get("stack"), "hook_ev": e}
            out.append(ev)
        self.events.extend(out)
        return out

    def hits(self, name: str) -> int:
        return self.s.page.evaluate("(n) => window.__DOS__.observer.hookHits(n)", name)

    def remove_hooks(self):
        pass
