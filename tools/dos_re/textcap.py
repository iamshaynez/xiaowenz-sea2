#!/usr/bin/env python3
"""Record the text events the unmodified kernel emits while a scripted action is played.

    textcap.py <scenario> [--tag NAME] [--headed]

Hooks: print_str (string + cursor/colour at entry) and draw_glyph (per glyph). For every step
of the scenario the decoded strings are printed with the calling function (file seg:off) and
appended to out/dos_ref/traces/<tag>.text.jsonl, next to the raw frame taken at that step, so
each event can be checked against what the original program put on screen.

At the end every hook's tracer-side hit counter is compared with the number of events written:
a hit that never became an event fails the run (exit status 2).
"""
from __future__ import annotations

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dosbox_session import DosSession, Tracer  # noqa: E402
import text_events as te  # noqa: E402
import trace_run  # noqa: E402

OUT = trace_run.TRACES


class TextTrace(trace_run.Trace):
    """trace_run.Trace plus decoded text events per step."""

    def __init__(self, s, tag, tr, exe_base):
        super().__init__(s, tag, tr)
        self.exe_base = exe_base
        self.by_name = {h["name"]: h for h in tr.hooks}
        self.written: dict[str, int] = {h["name"]: 0 for h in tr.hooks}     # events per hook
        self._step_recs: list[dict] = []
        self.text_path = os.path.join(OUT, f"{tag}.text.jsonl")
        self.tf = open(self.text_path, "w", encoding="utf-8")

    def hook_state(self):
        return super().hook_state(self._step_recs)        # the step's records were drained in _w

    def _w(self, action, shot=None, **extra):
        self._step_recs = self.tr.read()
        events = []
        for r in self._step_recs:
            name = self.tr.hooks[r["id"]]["name"]
            self.written[name] += 1
            if name == "print_str":
                raw = self.tr.string_of(r)
                events.append({"kind": "str", **te.string_event(r, raw or b"", self.exe_base), "string_ok": raw is not None})
            elif name == "draw_glyph":
                events.append({"kind": "glyph", **te.glyph_event(r)})
            else:
                events.append({"kind": "hook", "id": r["id"], "name": name, "ax": r["ax"], "bx": r["bx"], "cx": r["cx"],
                               "dx": r["dx"], "cs": f"{(r['cs'] - self.exe_base) & 0xffff:04X}", "ip": f"{r['ip']:04X}",
                               "caller": f"{(r['stack'][1] - self.exe_base) & 0xffff:04X}:{r['stack'][0]:04X}"})
        rec = super()._w(action, shot, texts=len(events), **extra)
        if shot:
            rec["raw"] = self.s.shot_raw(os.path.splitext(os.path.basename(shot))[0] + "_raw")
        self.tf.write(json.dumps({"step": self.n, "action": action, "shot": shot, "raw": rec.get("raw"), "events": events},
                                 ensure_ascii=False) + "\n")
        self.tf.flush()
        for e in events:
            if e["kind"] == "str":
                codes = "".join(f"[{k}={v}]" if not isinstance(v, bool) else f"[{k}]" for t in e["tokens"] for k, v in t.items() if k != "t")
                print(f"  [{self.n}] {e['caller']} ({e['x']:>3},{e['y']:>3}) col{e['color']}/x{e['extra8']}/attr{e['attr']} "
                      f"{codes}{e['text']!r}", flush=True)
            elif e["kind"] == "hook":
                print(f"  [{self.n}] {e['name']} <- {e['caller']} ax={e['ax']:04x} bx={e['bx']:04x}", flush=True)
        return rec

    def close(self):
        self.s.wait(0.6)                                  # a hit is counted just before its record is written
        self._w("final drain")
        self.tf.close()
        super().close()

    def accounting(self) -> dict:
        """Events written per hook vs the tracer's own hit counters (never lost, never double counted)."""
        return {name: (n, self.tr.hook_hits(self.by_name[name]["id"])) for name, n in self.written.items()}


def main() -> int:
    args = sys.argv[1:]
    headed = "--headed" in args
    tag = None
    if "--tag" in args:
        tag = args[args.index("--tag") + 1]
        args = [a for a in args if a not in ("--tag", tag)]
    name = args[0] if args and not args[0].startswith("--") else "joao_start"
    tag = tag or name
    with DosSession(boot_opts={"conf": trace_run.build_conf(True), "tools": ["uw2trace.com"]}, headed=headed) as s:
        s.wait(5)
        s.init_mem()
        tr = Tracer(s)
        print("tsr:", tr.attach(), flush=True)
        tr.add_hook(*s.seg(0xFEA, 0x3EE0), name="wait_input")
        tr.add_hook(*s.seg(*te.PRINT_STR), name="print_str", fetch=te.FETCH_PRINT_STR, string=True)
        tr.add_hook(*s.seg(*te.DRAW_GLYPH), name="draw_glyph")
        print("hooks:", [(h["name"], h["mode"], h["why"]) for h in tr.hooks], flush=True)
        t = TextTrace(s, tag, tr, s.exe_base)
        try:
            trace_run.SCENARIOS[name](s, t)
        finally:
            t.close()
        acc = t.accounting()
    ok = all(written == hits for written, hits in acc.values())
    print("hits -> events:", {k: f"{w}/{h}" for k, (w, h) in acc.items()}, "OK" if ok else "MISMATCH", flush=True)
    print(t.text_path)
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
