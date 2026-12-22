#!/usr/bin/env python3
"""Differential test of the in-browser event bridge (game/kernel/observe.ts) against the Python
reference capture (textcap.py): the same scripted play, then the two event streams are compared.

    bridge_test.py [--tag txt_joao] [--headed]

The reference trace is out/dos_ref/traces/<tag>.text.jsonl (run textcap.py first, same code).

Streams are text and glyph events in capture order, with the wait_input hits as markers. The rule:

  * up to and including the second-to-last wait_input (everything the program did in reaction to
    the player's keys: menus, character select, profile card, name entry) both streams must be
    identical, event for event and in order;
  * after that (cutscene and port HUD drawn without player input) the glyph drawing order depends
    on emulated timing, so only the multiset has to match, within TAIL_TOL events at the very end
    (the two runs stop draining at slightly different instants).
"""
from __future__ import annotations

import collections
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dosbox_session import DosSession  # noqa: E402
import trace_run  # noqa: E402

OUT = trace_run.TRACES
TAIL_TOL = 4               # completeness is guarded by the hit/event accounting; this only absorbs timing


class BridgeTrace(trace_run.Trace):
    """trace_run.Trace, but input waits are detected with the bridge's own wait_input counter."""

    def __init__(self, s, tag):
        super().__init__(s, tag, None)
        self.last_wait = 0

    def wait_input(self, timeout=40.0, thresh=0.5, settle=0.3):
        t0 = time.time()
        found = False
        while time.time() - t0 < timeout:
            time.sleep(settle)
            n = self.s.page.evaluate("() => window.__DOS__.observer.hookHits('wait_input')")
            if n > self.last_wait:
                self.last_wait = n
                found = True
                break
        return self._w("wait_input", waited=round(time.time() - t0, 2), found=found, via="bridge")


def run() -> list[dict]:
    """Play the scenario on the kernel page with the bridge; returns every event it produced."""
    with DosSession(query="&observe=1", boot_opts={"conf": trace_run.build_conf(True)}) as s:
        s.wait(5)
        s.init_mem()
        s.page.wait_for_function("() => window.__DOS__ && window.__DOS__.observer && window.__DOS__.observer.armed", timeout=60000)
        t = BridgeTrace(s, "bridge_joao")
        try:
            trace_run.new_game(s, t)
        finally:
            t.close()
        fields = ("kind", "hook", "caller", "x", "y", "color", "attr", "extra8", "text", "code", "chr", "regs")
        pick = "e => ({" + ", ".join(f"{k}: e.{k}" for k in fields) + "})"
        # every hit the tracer counted must have reached the event list before it is read
        for _ in range(20):
            s.wait(0.5)
            ev = s.page.evaluate("() => window.__DOS__.observer.events.map(" + pick + ")")
            hits = s.page.evaluate("() => window.__DOS__.observer.hooks.map(h => [h.name, window.__DOS__.observer.hookHits(h.name)])")
            counted = collections.Counter(e["hook"] for e in ev if e["kind"] != "text" and e["kind"] != "glyph")
            counted["print_str"] += sum(1 for e in ev if e["kind"] == "text")
            counted["draw_glyph"] += sum(1 for e in ev if e["kind"] == "glyph")
            if all(counted[name] >= n for name, n in hits):
                break
        acc = {name: f"{counted[name]}/{n}" for name, n in hits}
        state = s.page.evaluate("() => { const o = window.__DOS__.observer; return {lost: o.lost, rearm: o.rearm}; }")
        errs = [c for c in s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
        print("bridge:", len(ev), "events", {k: sum(1 for e in ev if e["kind"] == k) for k in ("text", "glyph", "hook")},
              "hits -> events:", acc, state, "console errors:", len(errs), errs[:3], flush=True)
        ram = s.check_direct_ram()                # last: the handler walk it does disturbs the game
        flips_ok = all(seen == orig ^ 0xa5 and back == orig for _, _, orig, seen, back in ram["flips"])
        print(f"direct RAM access == page handlers: {ram['bytes']} bytes, {ram['diff']} differ, "
              f"{ram['unlinked_pages']} of 160 pages were not linked in the emulator's TLB (direct access does not depend on it); "
              f"writes through one path seen and restored through the other: {'OK' if flips_ok else 'FAILED'}", flush=True)
        ok = ram["diff"] == 0 and flips_ok and all(a.split("/")[0] == a.split("/")[1] for a in acc.values())
        if not ok:
            print("RESULT: FAIL", "(hits that never became events)" if not all(a.split("/")[0] == a.split("/")[1] for a in acc.values()) else "")
            sys.exit(2)
    json.dump(ev, open(os.path.join(OUT, "bridge_joao.events.json"), "w", encoding="utf-8"), ensure_ascii=False)
    return ev


def text_sig(caller, x, y, color, attr, extra8, text):
    return ("text", caller, x, y, color, attr, extra8, text)


def glyph_sig(code, x, y, color, attr):
    return ("glyph", code, x, y, color, attr)


WAIT = ("hook", "wait_input")


def load_reference(tag: str) -> list[tuple]:
    out = []
    for line in open(os.path.join(OUT, f"{tag}.text.jsonl"), encoding="utf-8"):
        for e in json.loads(line)["events"]:
            if e["kind"] == "str":
                out.append(text_sig(e["caller"], e["x"], e["y"], e["color"], e["attr"], e["extra8"], e["text"]))
            elif e["kind"] == "glyph":
                out.append(glyph_sig(e["code"], e["x"], e["y"], e["color"], e["attr"]))
            elif e["kind"] == "hook" and e["id"] == 0:
                out.append(WAIT)
    return out


def bridge_stream(ev: list[dict]) -> list[tuple]:
    out = []
    for e in ev:
        if e["kind"] == "text":
            out.append(text_sig(e["caller"], e["x"], e["y"], e["color"], e["attr"], e["extra8"], e["text"]))
        elif e["kind"] == "glyph":
            out.append(glyph_sig(e["code"], e["x"], e["y"], e["color"], e["attr"]))
        elif e["hook"] == "wait_input":
            out.append(WAIT)
    return out


def cut(stream: list[tuple]) -> int:
    """Index of the second-to-last wait_input (the last player-driven screen)."""
    idx = [i for i, x in enumerate(stream) if x == WAIT]
    return idx[-2] if len(idx) >= 2 else (idx[-1] if idx else -1)


def compare(ref: list[tuple], got: list[tuple]) -> bool:
    cr, cg = cut(ref), cut(got)
    head_r, head_g = ref[:cr + 1], got[:cg + 1]
    ok = True
    n = min(len(head_r), len(head_g))
    first = next((i for i in range(n) if head_r[i] != head_g[i]), None)
    if first is None and len(head_r) == len(head_g):
        print(f"player-driven part: IDENTICAL, {len(head_r)} events in order (up to the second-to-last wait_input)")
    else:
        ok = False
        first = n if first is None else first
        print(f"player-driven part: DIFFERENT (reference {len(head_r)} events, bridge {len(head_g)} events) at #{first}")
        for i in range(max(0, first - 2), min(n, first + 3)):
            print("   ref", head_r[i], "\n   got", head_g[i])
    tail_r = collections.Counter(x for x in ref[cr + 1:] if x != WAIT)
    tail_g = collections.Counter(x for x in got[cg + 1:] if x != WAIT)
    only_r, only_g = tail_r - tail_g, tail_g - tail_r
    extra = sum(only_r.values()) + sum(only_g.values())
    print(f"non-interactive tail (cutscene, port HUD): reference {sum(tail_r.values())} events, bridge {sum(tail_g.values())} events, "
          f"differing {extra} (tolerance {TAIL_TOL})")
    for x, c in list(only_r.items())[:4]:
        print("   only in reference:", x, "x", c)
    for x, c in list(only_g.items())[:4]:
        print("   only in bridge   :", x, "x", c)
    if extra > TAIL_TOL:
        ok = False
    return ok


def main() -> int:
    tag = sys.argv[sys.argv.index("--tag") + 1] if "--tag" in sys.argv else "txt_joao"
    ev = run()
    ok = compare(load_reference(tag), bridge_stream(ev))
    raw = ["%04x" % e["regs"]["ax"] for e in ev if e["hook"] == "key_raw"]
    code = ["%02x" % (e["regs"]["ax"] & 0xff) for e in ev if e["hook"] == "key_code"]
    print(f"keys read by the kernel ({len(raw)}): BIOS scan<<8|ascii", " ".join(raw))
    print(f"                              translated game key", " ".join(code))
    texts = [e["text"] for e in ev if e["kind"] == "text" and e["text"]]
    print(f"text events with content ({len(texts)}):", " | ".join(texts))
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
