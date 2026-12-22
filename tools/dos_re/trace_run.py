#!/usr/bin/env python3
"""Reference-trajectory runner: drive the original game with scripted input and record
what the unmodified 1994 program does at every input wait point.

    trace_run.py <scenario> [--tag NAME] [--headed]
                           [--hooks FE9:3EE0=wait_input,FEA:4467=menu,...]   (file seg:off of MAIN.EXE)
                           [--hooks-at menu|boot]

With --hooks the tracer TSR (UW2TRACE.COM, tools/dos_re/tsr) is loaded before the game and the
listed breakpoints are armed; every step then also records per-hook hit counts and the newest
record of each hook (registers + caller stack words at function entry).

Every step appends one JSON line to out/dos_ref/traces/<tag>.jsonl:

    {"t": <s since boot>, "step": n, "action": "...", "shot": "<file>", "hash": <frame hash>,
     "nonBlack": <lit pixels>, "cpu": [[cs, ip, hits], ...], "keys": <BIOS kbd head/tail>,
     "hooks": {name: {"hits": n, "new": k, "last": {...record...}}}}

The frames are the ground truth for the new presentation layer; the CPU histogram shows
where the original machine code sits while it waits for the player.
"""
from __future__ import annotations

import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dosbox_session import DosSession, Tracer, OUT  # noqa: E402

TRACES = os.path.join(OUT, "traces")

WAIT_INPUT_HOOK = (0xFEA, 0x3EE0)          # wait_input(): the game sits here while it waits for the player


def build_conf(trace: bool) -> str:
    return """[sdl]
fullscreen=false

[dosbox]
machine=svga_s3
memsize=16

[cpu]
core=auto
cputype=auto
cycles=auto

[sblaster]
sbtype=none
oplmode=opl2

[render]
scaler=none

[autoexec]
@echo off
mount c .
c:
cd GAME
""" + ("UW2TRACE.COM\n" if trace else "") + """FMDRV.COM
MAIN.EXE
"""


def parse_hooks(spec: str) -> list[tuple[int, int, str]]:
    out = []
    for item in spec.split(","):
        item = item.strip()
        if not item:
            continue
        addr, _, name = item.partition("=")
        seg, off = addr.split(":")
        out.append((int(seg, 16), int(off, 16), name or addr))
    return out


class Trace:
    """Records one reference trajectory: every input-wait point with a frame and CPU evidence."""

    def __init__(self, s: DosSession, tag: str, tr: Tracer | None = None):
        self.s = s
        self.tr = tr
        self.tag = tag
        os.makedirs(TRACES, exist_ok=True)
        self.path = os.path.join(TRACES, f"{tag}.jsonl")
        self.f = open(self.path, "w", encoding="utf-8")
        self.n = 0
        self.t0 = time.time()
        self.last_hits = {h["name"]: 0 for h in (tr.hooks if tr else [])}
        self.last_rec: dict[str, dict] = {}
        self.wait_id = next((h["id"] for h in tr.hooks if (h["seg"], h["off"]) == s.seg(*WAIT_INPUT_HOOK)), None) if tr else None

    def hook_state(self, recs: list[dict] | None = None) -> dict:
        """Per-hook hits since the previous step and the newest record of each hook.

        recs = the records already drained for this step (a subclass that consumes them itself
        passes them here); the ring is drained here only when none were given, so no record is
        ever read twice and dropped."""
        if not self.tr:
            return {}
        names = {h["id"]: h["name"] for h in self.tr.hooks}
        for r in (self.tr.read() if recs is None else recs):
            self.last_rec[names.get(r["id"], f"#{r['id']}")] = r
        out = {}
        for h in self.tr.hooks:
            n = self.tr.hook_hits(h["id"])
            out[h["name"]] = {"mode": h["mode"], "hits": n, "new": n - self.last_hits.get(h["name"], 0),
                              "last": self.last_rec.get(h["name"])}
            self.last_hits[h["name"]] = n
        return out

    def _w(self, action: str, shot: str | None = None, **extra) -> dict:
        self.n += 1
        cpu = self.s.cpu_sample(n=12, gap_ms=5)
        w = self.s.is_waiting(n=10, gap_ms=5)
        rec = {"t": round(time.time() - self.t0, 3), "step": self.n, "action": action, "shot": shot,
               "hash": self.s.frame_hash(), "nonBlack": self.s.pixel_stats()["nonBlack"],
               "waiting": w["frac"], "chain": w["chain"], "ip_top": cpu["top"][:4], "kbd": self.s.kbd_buffer()}
        if self.tr:
            rec["hooks"] = self.hook_state()
        rec.update(extra)
        self.f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        self.f.flush()
        return rec

    def shot(self, name: str) -> str:
        """Screenshot + record (name is relative to out/dos_ref)."""
        return self._w("shot", self.s.shot(name))["shot"]

    def press(self, key: str, settle: float = 0.6) -> dict:
        self.s.press(key)
        self.s.wait(settle)
        return self._w(f"press {key}")

    def wait_input(self, timeout: float = 40.0, thresh: float = 0.5, settle: float = 0.3) -> dict:
        """Block until the original code waits for the player again after the last key.

        With a wait_input() hook armed the signal is exact: the game re-enters wait_input once
        the previous key has been fully processed. Screens that use another input loop (name
        entry, the boot password) never do, so the CPU-sampled input path is checked as well."""
        t0 = time.time()
        start = self.tr.hook_hits(self.wait_id) if self.tr and self.wait_id is not None else None
        via, found, ok = None, False, 0
        while time.time() - t0 < timeout:
            time.sleep(settle)
            if start is not None and self.tr.hook_hits(self.wait_id) > start:
                via, found = "hook", True
                break
            ok = ok + 1 if self.s.is_waiting(n=10, gap_ms=5)["frac"] >= thresh else 0
            if ok >= 2:
                via, found = "cpu", True
                break
        return self._w("wait_input", waited=round(time.time() - t0, 2), found=found, via=via)

    def wait_seconds(self, seconds: float, shot: str | None = None) -> dict:
        self.s.wait(seconds)
        return self._w(f"wait {seconds}s", self.s.shot(shot) if shot else None)

    def note(self, text: str, **extra) -> dict:
        return self._w(f"note {text}", **extra)

    def close(self) -> None:
        self.f.close()


def boot_to_menu(s: DosSession, t: Trace) -> None:
    """Password screen -> main menu. The localized build accepts any 5 digits + Enter."""
    s.wait(4)
    t.shot("01_password")
    for k in "12345":
        s.press(k)
        s.wait(0.25)
    s.press("enter")
    s.wait(6)
    t.shot("02_main_menu")


# -- scenarios -----------------------------------------------------------------
def new_game(s: DosSession, t: Trace, character_index: int = 0) -> None:
    """Password -> main menu -> 開始新航海 -> pick a protagonist -> profile 是 -> name entry 結束 -> 是.

    The name-entry grid starts on "1畫" (row 0, col 2); 結束 is row 0, col 0, so two Left presses.
    """
    boot_to_menu(s, t)
    t.wait_input()
    t.press("down")                       # 開始新航海
    t.wait_input()
    t.shot("03_menu_new_selected")
    t.press("enter")
    t.wait_input()
    t.shot("04_character_select")
    for _ in range(character_index):      # default cursor is on João (Lisbon)
        t.press("right", settle=0.3)
    t.press("enter")
    t.wait_input()
    t.shot("05_profile_card")
    t.press("enter")                      # 是
    t.wait_input()
    t.shot("06_name_entry")
    t.press("left", settle=0.5)
    t.press("left", settle=0.5)
    t.wait_input()
    t.shot("07_name_entry_on_end")
    t.press("enter")                      # 結束 = keep the default name
    t.wait_input()
    t.shot("08_profile_again")
    t.press("enter")                      # 是 -> prologue
    # The prologue/cutscene is non-interactive; sample it until the game waits again.
    for i in range(24):
        rec = t.wait_input(timeout=5.0, thresh=0.5)
        t.shot(f"09_prologue_{i:02d}")
        if rec.get("found"):
            break
        t.press("enter", settle=0.8)


SCENARIOS = {"joao_start": new_game, "new_game": new_game}


def main() -> int:
    args = sys.argv[1:]
    headed = "--headed" in args
    tag = None
    if "--tag" in args:
        tag = args[args.index("--tag") + 1]
        args = [a for a in args if a not in ("--tag", tag)]
    hooks: list[tuple[int, int, str]] = []
    if "--hooks" in args:
        hooks = parse_hooks(args[args.index("--hooks") + 1])
        args = [a for a in args if a not in ("--hooks", args[args.index("--hooks") + 1])]
    hooks_at = "menu"
    if "--hooks-at" in args:
        hooks_at = args[args.index("--hooks-at") + 1]
        args = [a for a in args if a not in ("--hooks-at", hooks_at)]
    name = args[0] if args and not args[0].startswith("--") else "joao_start"
    tag = tag or name
    trace = bool(hooks)
    with DosSession(boot_opts={"conf": build_conf(trace), "tools": (["uw2trace.com"] if trace else [])}, headed=headed) as s:
        s.wait(5)
        s.init_mem()
        tr = None
        if trace:
            tr = Tracer(s)
            print("tsr:", tr.attach())
        if tr and hooks_at == "boot":
            for seg, off, hname in hooks:
                tr.add_hook(*s.seg(seg, off), name=hname)
            print("hooks:", [(h["name"], h["mode"], h["why"]) for h in tr.hooks])
        t = Trace(s, tag, tr)
        try:
            if hooks_at == "menu":
                boot = boot_to_menu

                def with_hooks(ss, tt):
                    if tr:
                        for seg, off, hname in hooks:
                            tr.add_hook(*ss.seg(seg, off), name=hname)
                        print("hooks:", [(h["name"], h["mode"], h["why"]) for h in tr.hooks])
                    SCENARIOS[name](ss, tt)
                with_hooks(s, t)
            else:
                SCENARIOS[name](s, t)
        finally:
            t.close()
        print(s.log()[-300:])
    print(t.path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
