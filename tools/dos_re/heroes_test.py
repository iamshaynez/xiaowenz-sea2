#!/usr/bin/env python3
"""The six protagonists' openings, each played through the browser bridge.

    heroes_test.py [--headed] [--only 0,1,2]

For every protagonist: a fresh kernel page (?observe=1&nosave=1), the password, 開始新航海, the profile
card (cursor moved right k times), 是, the name entry (結束 = the default name), 是, the prologue, the
first step in town. Read through the bridge: the protagonist the program chose (DG[0x12B5]) and the
port it started in (DG[0xCAE], name decoded from port_name_record), the scenes it passed on the way
(title, new_game, the prologue = no scene root, port), the text printed so far (print_str events).

Then the opening story: the doors of the home port (ZA_DAT.DAT) are tried in order -- the player is
put next to the door (driver.teleport, a test injection of the two position variables, nothing else)
and steps into it -- until the program runs a story event (story_lookup / story_eval hit, scene
`story`). Its text is recorded from the bridge and the event is paged through (Enter / ESC) until the
program is back in the town loop. The expected home ports below are the original game's; the run
reports what the program itself did.
"""
from __future__ import annotations

import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "out", "dos_ref")

HEROES = [  # (profile card position, protagonist, home port index in DATA1, home port name)
    (0, "約翰", 0, "里斯本"),
    (1, "卡特琳娜", 1, "塞維爾"),
    (2, "奧托", 29, "倫敦"),
    (3, "恩斯特", 33, "阿母斯特丹"),
    (4, "皮耶德", 8, "熱那亞"),
    (5, "阿蘭", 2, "伊斯坦堡"),
]
HOOKS = ("story_lookup", "story_eval", "port_scene_enter", "facility_enter", "menu_load", "print_str", "sea_scene")
KOEI = json.load(open(os.path.join(ROOT, "game", "public", "kernel-assets", "koei_tw.json"), encoding="utf-8"))
ZA = open(os.path.join(ROOT, "dos_game", "Uncharted.Waters.2", "sea2", "ZA_DAT.DAT"), "rb").read()


def koei(b: bytes) -> str:
    out, i = [], 0
    while i < len(b) and b[i]:
        if b[i] >= 0x80 and i + 1 < len(b):
            out.append(KOEI.get(str((b[i] << 8) | b[i + 1]), "?"))
            i += 2
        else:
            out.append(chr(b[i]))
            i += 1
    return "".join(out)


def port_name(d, k: int) -> str:
    """port_name_record 0000:5C9A: DG+0x5F54, 22 bytes each (u16 x, u16 y, 15 bytes name)."""
    return koei(bytes(d.s.phys_read(d.dgroup * 16 + 0x5F54 + 22 * k, 22))[4:19])


def doors_of(port: int) -> list[tuple[int, tuple[int, int]]]:
    """(door number, (x, y)) of the port's doors; ZA_DAT.DAT holds 12 (x, y) pairs per port, 255 = none."""
    return [(j, (ZA[port * 24 + 2 * j], ZA[port * 24 + 2 * j + 1])) for j in range(12) if ZA[port * 24 + 2 * j] != 255]


def scene_events(d) -> list[str]:
    scenes: list[str] = []
    for e in d.events:
        if e["kind"] == "scene" and (sc := (e.get("hook_ev") or {}).get("scene")):
            if not scenes or scenes[-1] != sc:
                scenes.append(sc)
    return scenes


def texts_of(d, i0: int = 0) -> list[str]:
    return [e["text"].strip() for e in d.events[i0:] if e["kind"] == "text" and (e.get("text") or "").strip()]


def play(k: int, headed: bool) -> dict:
    from bridge_driver import BridgeDriver
    t0 = time.time()
    r: dict = {"k": k}
    with BridgeDriver(headed=headed, query="&nosave=1") as d:
        d.boot_password()
        d.to_lisbon(k)
        d.idle(1.0)
        d.drain()
        st = d.state()
        r.update({"hero_index": st["hero_index"], "port_index": st["port_index"], "port_name": port_name(d, st["port_index"]),
                  "scene": d.scene(), "scenes": scene_events(d), "texts": texts_of(d), "hooks": {n: d.hits(n) for n in HOOKS}})
        r["n_text"] = len(r["texts"])
        d.shots += 1
        d.s.shot(f"hero_{k}")
        # -- the opening story: the first door of the home port that starts a story event
        tried = []
        r["story"] = None
        for j, (x, y) in doors_of(st["port_index"]):
            i0 = len(d.events)
            h0 = d.hits("story_lookup"), d.hits("story_eval")
            sc = None
            for side in ("down", "up", "left", "right"):
                try:
                    sc = d.enter_door(x, y, side)
                except Exception as ex:                               # noqa: BLE001 - no route / a message in the way
                    tried.append({"door": j, "side": side, "error": repr(ex)[:120]})
                    d.leave_scene(timeout=10.0)
                    continue
                tried.append({"door": j, "side": side, "scene": sc})
                if sc != "port":
                    break
            d.idle(1.5)
            d.drain()
            hit = d.hits("story_lookup") > h0[0] or d.hits("story_eval") > h0[1] or d.scene() == "story"
            if hit:
                back = d.leave_scene(timeout=90.0)
                d.idle(1.0)
                d.drain()
                r["story"] = {"door": j, "door_xy": [x, y], "scene": sc, "scenes": scene_events(d)[len(r["scenes"]):],
                              "texts": texts_of(d, i0), "back_in_town": back and d.town_free()}
                d.shots += 1
                d.s.shot(f"hero_{k}_story")
                break
            if sc != "port":
                d.leave_scene(timeout=30.0)
        r["doors_tried"] = tried
        r["hooks"] = {n: d.hits(n) for n in HOOKS}
        r["errors"] = [c for c in d.s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
        r["back_in_town"] = d.town_free()
    r["seconds"] = round(time.time() - t0)
    return r


def main() -> int:
    args = sys.argv[1:]
    headed = "--headed" in args
    only = [int(x) for x in args[args.index("--only") + 1].split(",")] if "--only" in args else None
    report: dict = {"heroes": []}
    ok = True
    for k, hero_name, port, port_cn in HEROES:
        if only is not None and k not in only:
            continue
        try:
            r = play(k, headed)
        except Exception as ex:                                   # noqa: BLE001 - the run itself failed
            r = {"k": k, "error": f"{type(ex).__name__}: {ex}", "texts": []}
        hooks = r.get("hooks") or {}
        story = r.get("story") or {}
        checks = {"protagonist": r.get("hero_index") == k, "home port": r.get("port_index") == port,
                  "port name": r.get("port_name") == port_cn, "in town": r.get("scene") == "port",
                  "scenes title > new_game > prologue > port": r.get("scenes", [])[:4] == ["title", "new_game", "?", "port"],
                  "text printed on the way": r.get("n_text", 0) > 0,
                  "opening story ran": bool(story) and hooks.get("story_eval", 0) > 0 and len(story.get("texts", [])) > 0,
                  "back in town after the story": bool(story) and bool(story.get("back_in_town")),
                  "no console errors": r.get("errors") == []}
        r["hero"] = hero_name
        r["expected_port"] = port
        r["checks"] = checks
        report["heroes"].append(r)
        print(f"hero {k} {hero_name}: index {r.get('hero_index')} port {r.get('port_index')} ({r.get('port_name')}) scene {r.get('scene')} "
              f"scenes {r.get('scenes')} hooks {hooks} texts {r.get('n_text')} errors {len(r.get('errors') or [])} "
              f"{r.get('seconds', '')}s {r.get('error', '')}", flush=True)
        print("   checks:", checks, flush=True)
        if story:
            print(f"   opening story at door {story.get('door')} {story.get('door_xy')} scene {story.get('scene')}: "
                  f"{len(story.get('texts', []))} lines", flush=True)
            for t in story.get("texts", [])[:14]:
                print("      |", t[:90], flush=True)
        else:
            print("   doors tried:", json.dumps(r.get("doors_tried"), ensure_ascii=False)[:600], flush=True)
        ok &= all(checks.values())
    os.makedirs(os.path.join(OUT, "traces"), exist_ok=True)
    json.dump(report, open(os.path.join(OUT, "traces", "heroes_test.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
