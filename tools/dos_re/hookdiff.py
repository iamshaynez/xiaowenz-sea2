#!/usr/bin/env python3
"""Does the observation layer change what the original program shows?

    hookdiff.py [--modes control,control,control,control,control,walk,bridge,hooked] [--keep]
                [--compare-only] [--headed]

Plays one fixed-timing key script once per mode and saves raw frames to out/dos_ref/diff/.
A mode may carry a tag (`hooked@again`) to be played more than once; its frames are then
labelled `<mode>@<tag>`.

  control        no tracer, nothing observed
  tsr            tracer resident, nothing observed              (memory footprint of the tracer)
  walk           no tracer; the test itself walks the first 1 MiB of guest memory through the
                 emulator's page handlers every frame. That is what the bridge did per frame
                 until this experiment showed it changes what the game draws. It is kept here,
                 injected by the test, as a run that MUST fail: an experiment that cannot see
                 that defect proves nothing about the observation modes.
  bridge         tracer + bridge polling an idle tracer, no breakpoint armed
  hook:A,B,...   bridge with only the named hooks armed        (attribution to one hook)
  hooked         tracer + bridge with every hook of game/public/kernel-assets/hooks.json

The key script uses fixed waits only, so no run depends on how "the game is waiting" is detected.

The original program is not deterministic from run to run: it shows a random password hint,
animates water, twinkles and cursors, moves NPCs. The control runs measure that natural
variation; every other run is judged against them. At every step the raw framebuffer is grabbed
twice (0.5 s apart) in each run (out/dos_ref/diff/) and, per pair of runs, the differing pixels
are split into connected components:

  twinkle   at most 4 px wide and 2 px tall (the little highlights that blink on water and gold)
  content   anything else (glyphs, windows, sprites)

A step's content is "settled" when the control runs agree with the first control run except
for twinkles in at least 80% of them. Steps whose content is not settled (random password hint,
scroll animation caught at different moments) cannot be judged.

Verdict per step and observed run (compared with every control run):

  identical      equals a control run, pixel for pixel
  twinkle only   differs from every control run, by twinkles only
  not judged     the step's content is not settled among the control runs
  FAIL           the step's content is settled, and this run's frame shows other content
                 than every control run

Exit status is non-zero if an observation mode FAILs, if the walk run is not detected (the
experiment lost its sensitivity), or if a run logged a console error.
--compare-only judges the frames already in out/dos_ref/diff (nothing is played).

The control runs take most of the time and are reusable: record them once (--keep keeps them)
and run the observed modes against them.
"""
from __future__ import annotations

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dosbox_session import DosSession, OUT  # noqa: E402
import trace_run  # noqa: E402

DIFF = os.path.join(OUT, "diff")
SETTLE = 0.5
KNOWN_BAD = "walk"

# the per-frame memory walk the bridge used to do (Module._dumpMemory(1)); its glue needs the
# 16/32-bit views of wasm memory
WALK_JS = """() => { const m = window.__DOS__.module, buf = m.HEAPU8.buffer;
    m.HEAPU16 = new Uint16Array(buf); m.HEAPU32 = new Uint32Array(buf);
    window.__walks = 0; window.__walk = setInterval(() => { m._dumpMemory(1); window.__walks++; }, 16); }"""
OBSERVED_JS = """() => { const o = window.__DOS__.observer; const c = {text: 0, glyph: 0, hook: 0};
    for (const e of o.events) c[e.kind]++;
    const keys = []; let raw = null;
    for (const e of o.events) { if (e.hook === 'key_raw') raw = e.regs.ax; else if (e.hook === 'key_code') { keys.push([raw, e.regs.ax & 255]); raw = null; } }
    return {events: o.events.length, kinds: c, lost: o.lost, rearm: o.rearm, armed: o.armed, keys,
            hits: o.hooks.map(h => [h.name, o.hookHits(h.name)])}; }"""


def run_labels() -> list[str]:
    """Runs that have frames in out/dos_ref/diff (frames are <label>_<NN step>.png / _b.png)."""
    return sorted({m.group(1) for f in os.listdir(DIFF) for m in [re.match(r"(.*?)_\d\d_", f)] if m})


def snap(s: DosSession, run: str, name: str) -> None:
    s.shot_raw(os.path.join(DIFF, f"{run}_{name}"))
    s.wait(SETTLE)
    s.shot_raw(os.path.join(DIFF, f"{run}_{name}_b"))


def play(s: DosSession, run: str) -> None:
    """Password -> main menu -> new game -> character -> profile -> name entry -> prologue -> port."""
    for k in "12345":
        s.press(k)
        s.wait(0.3)
    snap(s, run, "01_password_typed")
    s.press("enter")
    s.wait(6)
    snap(s, run, "02_main_menu")
    s.press("down")
    s.wait(1.0)
    snap(s, run, "03_menu_new_selected")
    s.press("enter")
    s.wait(2.5)
    snap(s, run, "04_character_select")
    s.press("enter")
    s.wait(2.0)
    snap(s, run, "05_profile_card")
    s.press("enter")
    s.wait(2.0)
    snap(s, run, "06_name_entry")
    s.press("left")
    s.wait(0.8)
    s.press("left")
    s.wait(0.8)
    snap(s, run, "07_name_entry_on_end")
    s.press("enter")
    s.wait(2.0)
    snap(s, run, "08_profile_again")
    s.press("enter")
    s.wait(6)
    snap(s, run, "09_prologue_a")
    for i in range(6):
        s.press("enter")
        s.wait(2.5)
        snap(s, run, f"09_prologue_{i}")
    s.wait(3)
    snap(s, run, "10_port")


def compare(labels: list[str]) -> int:
    import numpy as np
    from PIL import Image
    from scipy import ndimage

    def load(run: str, step: str, suffix: str = "") -> "np.ndarray":
        return np.asarray(Image.open(os.path.join(DIFF, f"{run}_{step}{suffix}.png")).convert("RGB"))

    def split(a, b) -> tuple[int, "np.ndarray"]:
        """(twinkle pixels, content mask) of the difference between two frames."""
        d = (a != b).any(axis=2)
        if not d.any():
            return 0, d
        lab, n = ndimage.label(d, structure=np.ones((3, 3)))
        boxes = ndimage.find_objects(lab)
        heights = np.fromiter((b[0].stop - b[0].start for b in boxes), dtype=int)
        widths = np.fromiter((b[1].stop - b[1].start for b in boxes), dtype=int)
        sizes = np.bincount(lab.ravel(), minlength=n + 1)[1:]
        small = (heights <= 2) & (widths <= 4)
        is_content = np.zeros(n + 1, dtype=bool)
        is_content[1:] = ~small
        return int(sizes[small].sum()), is_content[lab]

    controls = [r for r in labels if r.startswith("control")]
    candidates = [r for r in labels if not r.startswith("control")]
    if not controls or not candidates:
        print("need control frames and at least one observed run in", DIFF)
        return 1
    ref = controls[0] + "_"
    steps = sorted({f[len(ref):-len("_b.png")] for f in os.listdir(DIFF) if f.startswith(ref) and f.endswith("_b.png")})
    tally: dict[str, dict[str, int]] = {c: {} for c in candidates}
    fails = 0
    print(f"\nruns: controls {controls}\n      observed {candidates}")
    print("per step: '.' static, '~' changing between the two grabs (0.5 s apart), one char per run in the order above.\n"
          "per observed run: '=' identical to that control; 't/c' = twinkle/content pixels against it otherwise.")
    for step in steps:
        runs = [r for r in controls + candidates if os.path.exists(os.path.join(DIFF, f"{r}_{step}.png"))]
        frames = {r: (load(r, step), load(r, step, "_b")) for r in runs}
        stable = {r: bool((a == b).all()) for r, (a, b) in frames.items()}
        ref_frame = frames[controls[0]][0]
        odd = [r for r in controls[1:] if split(ref_frame, frames[r][0])[1].any()]
        settled = len(odd) <= 0.2 * len(controls[1:])
        why = "" if settled else f"  (content not settled: {', '.join(odd)} differ)"
        print(f"{step:22s} {''.join('.' if stable[r] else '~' for r in runs)}   "
              f"{'settled' if settled else 'not judgeable'}{why}")
        for cand in candidates:
            if cand not in frames:
                continue
            cells, twink, content, masks = [], [], [], []
            for r in controls:
                t, m = split(frames[r][0], frames[cand][0])
                twink.append(t)
                content.append(int(m.sum()))
                masks.append(m)
                cells.append("=" if t == 0 and content[-1] == 0 else f"{t}/{content[-1]}")
            if min(content) == 0:
                verdict = "identical" if min(twink) == 0 else "twinkle only"
            elif settled:
                verdict = "detected" if cand.split("@")[0] == KNOWN_BAD else "FAIL"
                fails += verdict == "FAIL"
            else:
                verdict = "not judged"
            tally[cand][verdict] = tally[cand].get(verdict, 0) + 1
            line = f"   {cand:20s} {' '.join(cells)}"
            if verdict in ("identical", "twinkle only", "detected"):
                line += f"   {verdict}"
            else:
                line += f"   {verdict}: at most {max(content)} content px against the closest control"
            if verdict == "FAIL":
                m = min(masks, key=lambda x: int(x.sum()))
                ys, xs = np.where(m)
                line += f"  bbox x {xs.min()}..{xs.max()} y {ys.min()}..{ys.max()}"
            print(line)
    print()
    for cand in candidates:
        mark = "  (must be detected)" if cand.split("@")[0] == KNOWN_BAD else ""
        print(f"{cand:20s} {dict(sorted(tally[cand].items()))}{mark}")
    print(f"steps where an observation mode shows other content than every control run: {fails}")
    bad = [c for c in candidates if c.split("@")[0] == KNOWN_BAD]
    if bad and not any(tally[c].get("detected") for c in bad):
        print(f"the injected memory walk ({KNOWN_BAD}) was not detected at any settled step: "
              f"this run cannot tell the defect apart from natural variation, so the passes above prove little")
        fails += 1
    return fails


def main() -> int:
    import time
    os.makedirs(DIFF, exist_ok=True)
    if "--compare-only" in sys.argv:
        fails = compare(run_labels())
        return 1 if fails else 0
    modes = sys.argv[sys.argv.index("--modes") + 1].split(",") if "--modes" in sys.argv else ["control", "control", "control", "control", "control", "walk", "bridge", "hooked"]
    if "--keep" not in sys.argv:
        for f in os.listdir(DIFF):
            os.remove(os.path.join(DIFF, f))
    n_control = len({r for r in run_labels() if re.fullmatch(r"control_\d+", r)})
    errors, state = {}, {}
    for spec in modes:
        mode, _, tag = spec.partition("@")
        tracer = mode != "control" and mode != "walk"
        opts = {"conf": trace_run.build_conf(tracer), "tools": ["uw2trace.com"]} if tracer else {"conf": trace_run.build_conf(False)}
        observed = False
        if mode == "control":
            n_control += 1
            label, query, armed = f"control_{n_control}", "", None
        elif mode == "tsr":
            label, query, armed = "tsr", "", None
        elif mode == "walk":
            label, query, armed = "walk", "", None
        elif mode == "bridge":
            label, query, armed, observed = "bridge", "&observe=1&hooks=-", True, True
        elif mode == "hooked":
            label, query, armed, observed = "hooked", "&observe=1", True, True
        elif mode.startswith("hook:"):
            names = mode[len("hook:"):]
            label, query, armed, observed = "hook_" + names.replace(",", "+"), "&observe=1&hooks=" + names, True, True
        else:
            raise SystemExit(f"unknown mode {mode!r}")
        if tag:
            label += "@" + tag
        with DosSession(query=query, boot_opts=opts) as s:
            t0 = time.time()
            if mode == "walk":
                s.page.evaluate(WALK_JS)
            if armed is None:
                s.wait(6)
            else:
                s.page.wait_for_function("() => window.__DOS__ && window.__DOS__.observer && window.__DOS__.observer.armed", timeout=60000)
                s.wait(max(0.0, 6.0 - (time.time() - t0)))
            play(s, label)
            if observed:
                state[label] = s.page.evaluate(OBSERVED_JS)
            elif mode == "walk":
                state[label] = {"walks": s.page.evaluate("() => window.__walks")}
        errors[label] = [c for c in s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
        print(f"{label}: played", {k: v for k, v in state.get(label, {}).items() if k != "keys"} or "", flush=True)
    labels = run_labels()
    errs = {k: len(v) for k, v in errors.items() if v}
    print("console errors:", errs if errs else "none")
    fails = compare(labels)
    return 1 if fails or errs else 0


if __name__ == "__main__":
    sys.exit(main())
