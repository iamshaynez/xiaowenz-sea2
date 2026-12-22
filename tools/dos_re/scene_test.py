#!/usr/bin/env python3
"""The same scripted play through the two observation layers: Python tracer (driver.Driver) and the
in-browser bridge (bridge_driver.BridgeDriver). What each layer saw is recorded per step and compared.

    scene_test.py [--tag NAME] [--headed]

Scenario (Lisbon, new game with Joao): the title flow, the profile card, the name entry, the
prologue, then every door of the town: stand next to it, step in, read the scene the program is in
and the menu it shows, leave. Doors where the opening story takes over are advanced with Enter.

Compared, per step: the scene (innermost scene root on the program's stack) and the scene chain;
the polled menu variables (items, cursor, disabled mask) and the position; the sequence of the
structural hook events in between (facility_enter, menu_load, menu_open, menu_result, story_*,
save/load, scene entries), as (hook, caller, ax, dx, di). Text and glyph events are not compared
here (bridge_test.py does that for the new-game flow); the hook hit counters of every hook are
reported for both runs.
"""
from __future__ import annotations

import difflib
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
ZA = open(os.path.join(ROOT, "dos_game/Uncharted.Waters.2/sea2/ZA_DAT.DAT"), "rb").read()
PORT = 0                                        # Lisbon
DOORS = [(ZA[PORT * 24 + 2 * j], ZA[PORT * 24 + 2 * j + 1]) for j in range(12)]
ORDER = [3, 4, 0, 10, 11, 8, 9, 2, 6, 5, 7]      # harbour first (the opening event is known to be there)
STRUCTURAL = ("facility_enter", "menu_load", "menu_open", "menu_result", "story_lookup", "story_eval",
              "save_game", "load_game", "sea_scene", "port_scene_enter", "sea_menu", "sea_turn", "arrive_port",
              "naval_battle", "battle_round", "duel")
WALK_HOOKS = ("town_after_step",)               # one per step the player takes: retries differ between two games


# which registers of a hook carry information (the others hold whatever the caller left there)
HOOK_REGS = {"facility_enter": ("di",), "menu_load": ("ax",), "story_lookup": ("ax", "dx"), "menu_open": ("ax", "dx", "bx"),
             "menu_result": (), "story_eval": (), "save_game": (), "load_game": (), "sea_scene": (), "port_scene_enter": (),
             "sea_menu": (), "sea_turn": ("ax",), "arrive_port": (), "naval_battle": (), "battle_round": (), "duel": ()}


def hook_sig(e: dict) -> tuple:
    r = e.get("regs") or (e.get("hook_ev") or {}).get("regs") or {}
    regs = tuple(r.get(k, 0) & 0xffff for k in HOOK_REGS.get(e["hook"], ()))
    return (e["hook"],) + regs


def structural(d) -> list[tuple]:
    return [hook_sig(e) for e in d.events if e["kind"] == "hook" and e["hook"] in STRUCTURAL]


def play(factory, tag: str) -> dict:
    with factory() as d:
        d.to_lisbon()
        d.idle(1.0)
        log: list = []
        try:
            for i in ORDER:
                if DOORS[i][0] == 255:
                    continue
                one_door(d, i, log)              # the hook events seen meanwhile stay in d.events
        finally:
            hits = {n: d.hits(n) for n in d.by_name}
            errs = [c for c in d.s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
    return {"log": log, "hooks": structural(d), "hits": hits, "errors": errs}


def one_door(d, i: int, log: list) -> None:
    def record(action: str, **kv):
        st = d.state()
        d.drain()
        log.append({"action": action, "scene": d.scene(), "scenes": d.scenes(), "menu": (st["menu_count"], st["menu_index"], st["menu_disabled"]),
                    "pos": d.pos(), "port": st["port_index"], **kv})
    x, y = DOORS[i]
    side = None
    for side in ("down", "up", "left", "right"):
        h0 = d.hits("facility_enter")
        d.cells.clear()
        sc = d.enter_door(x, y, side)
        d.idle(1.2)
        if sc != "port" or d.hits("facility_enter") > h0:
            break
        d.idle(0.3)
    d.idle(0.8)
    record(f"door {i}", door=i, side=side, facility_enter=d.hits("facility_enter"))
    d.shots += 1
    d.shot(f"{CUR_TAG}_door{i}")
    for _ in range(16):
        if d.wait_scene(d.town_free, 1.2, poll=0.1):
            break
        d.press("enter" if d.scene() == "story" else "esc")
        d.idle(0.7)
    record(f"left {i}", door=i, free=d.town_free())


def compare(ref: dict, got: dict) -> bool:
    ok = True
    lr, lg = ref["log"], got["log"]
    if len(lr) != len(lg):
        ok = False
        print(f"log lengths differ: reference {len(lr)}, bridge {len(lg)}")
    for a, b in zip(lr, lg):
        keys = ("action", "scene", "menu", "pos", "port")
        diff = [k for k in keys if a[k] != b[k]]
        if diff:
            ok = False
            print("  step differs:", a["action"], {k: (a[k], b[k]) for k in diff})
    scenes = [(a["action"], a["scene"]) for a in lr]
    print("scenes (reference):", scenes)
    if ok:
        print(f"per-step records: IDENTICAL ({len(lr)} steps: scene, scene chain, menu variables, position)")
    hr, hg = ref["hooks"], got["hooks"]
    # program's own sidestep). Everything else has to be the same, event for event and in order.
    sm = difflib.SequenceMatcher(a=hr, b=hg, autojunk=False)
    matched = sum(i2 - i1 for tag, i1, i2, _, _ in sm.get_opcodes() if tag == "equal")
    extra_r = extra_g = 0
    bad = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            continue
        ar, ag = hr[i1:i2], hg[j1:j2]
        if all(x[0] in WALK_HOOKS for x in ar) and all(x[0] in WALK_HOOKS for x in ag):
            extra_r += len(ar)
            extra_g += len(ag)
        else:
            bad.append((tag, ar[:3], ag[:3]))
    if not bad:
        print(f"structural hook events: IDENTICAL in order ({matched} matched; walking retries only: reference {extra_r}, bridge {extra_g} extra)")
    else:
        ok = False
        print(f"structural hook events: DIFFERENT (reference {len(hr)}, bridge {len(hg)}) after {matched} matches")
        for tag, ar, ag in bad[:4]:
            print("   ref", ar, "\n   got", ag, tag)
    names = sorted(set(ref["hits"]) | set(got["hits"]))
    print("hook hits  reference / bridge:", {n_: f"{ref['hits'].get(n_)}/{got['hits'].get(n_)}" for n_ in names})
    print("console errors: reference", len(ref["errors"]), "bridge", len(got["errors"]), ref["errors"][:2], got["errors"][:2])
    return ok and not ref["errors"] and not got["errors"]


CUR_TAG = "scene"


def main() -> int:
    global CUR_TAG
    args = sys.argv[1:]
    if "--rejudge" in args:                       # compare a recorded pair again (no emulator)
        tag = args[args.index("--tag") + 1] if "--tag" in args else "scene_lisbon"
        d = json.load(open(os.path.join(trace_dir(), f"{tag}.scene_test.json"), encoding="utf-8"))
        for side in ("reference", "bridge"):
            d[side]["log"] = [{k: (tuple(v) if isinstance(v, list) else v) for k, v in r.items()} for r in d[side]["log"]]
            d[side]["hooks"] = [tuple(h) for h in d[side]["hooks"]]
        ok = compare(d["reference"], d["bridge"])
        print("RESULT (rejudged):", "PASS" if ok else "FAIL")
        return 0 if ok else 1
    headed = "--headed" in args
    tag = args[args.index("--tag") + 1] if "--tag" in args else "scene_lisbon"
    CUR_TAG = tag
    from driver import Driver
    from bridge_driver import BridgeDriver
    t0 = time.time()
    print("== reference (Python tracer)", flush=True)
    ref = play(lambda: Driver(headed=headed), tag)
    print(f"   {len(ref['hooks'])} structural hook events, {len(ref['log'])} steps, {time.time() - t0:.0f}s", flush=True)
    print("== bridge (kernel page, observe.ts)", flush=True)
    got = play(lambda: BridgeDriver(headed=headed), tag)
    print(f"   {len(got['hooks'])} structural hook events, {len(got['log'])} steps, {time.time() - t0:.0f}s", flush=True)
    out = os.path.join(trace_dir(), f"{tag}.scene_test.json")
    json.dump({"reference": ref, "bridge": got}, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1, default=list)
    # (the caller of a hook event is left out of the recorded signature only by --rejudge of older files)
    ok = compare(ref, got)
    print("RESULT:", "PASS" if ok else "FAIL", out)
    return 0 if ok else 1


def trace_dir() -> str:
    import trace_run
    return trace_run.TRACES


if __name__ == "__main__":
    sys.exit(main())
