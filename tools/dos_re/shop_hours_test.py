#!/usr/bin/env python3
"""Live boundary check for shop (door 9) business hours at 0000:0FEA:B85C.

Door 9 (商店) opens when slot in [24, 60) (08:00-19:59) OR slot in [6, 9) (02:00-02:59 secret
night market), where slot = DG[0x535] (20 game minutes per slot, hour = slot // 3).

Uses factory save slot 0 (Seville, door 9 from live DG+0x904 door table). Pure test injections
(time_slot DG[0x535] and adjacent-tile placement inside driver.enter_door/step helper) are all
recorded in report["injected"]. Asserts with exact kernel hooks:
  - town_after_step hook fired (proves the hero stepped onto the door tile and ran door logic)
  - facility_enter hook fired (or 'shop' on the scene stack) iff the slot is inside an open window
Writes out/dos_ref/traces/shop_hours_branch_test.json. Strictly serial emulator session.
"""
from __future__ import annotations

import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from battle_test import load_slot, rd, wr  # noqa: E402
from bridge_driver import BridgeDriver  # noqa: E402

# (slot, expected_open, label)
CASES = [
    (5, False, "01:40 just before 02:00 secret window"),
    (6, True, "02:00 secret night market opens"),
    (8, True, "02:40 still inside 02:00-02:59 secret window"),
    (9, False, "03:00 secret window closed"),
    (11, False, "03:40 before 04:00 (still closed for shop)"),
    (24, True, "08:00 daytime shop window opens"),
    (59, True, "19:40 last daytime slot"),
    (60, False, "20:00 daytime window closed"),
]


def is_open_formula(slot: int) -> bool:
    # 0FEA:B85C jump table for door 9: OPEN iff slot in [24, 60) or slot in [6, 9)
    return (24 <= slot < 60) or (6 <= slot < 9)


def main() -> int:
    out_json = os.path.join(ROOT, "out", "dos_ref", "traces", "shop_hours_branch_test.json")
    report: dict = {"cases": [], "injected": [], "all_pass": False, "console_errors": []}
    with BridgeDriver(headed=False, query="&nosave=1") as d:
        try:
            load_slot(d, 0)
            st = d.state()
            assert st["port_index"] != 0xFF, "slot 0 should be in a port"
            door_bytes = rd(d, 0x904, 24)
            doors = [(door_bytes[2 * i], door_bytes[2 * i + 1]) for i in range(12)]
            assert doors[9][0] != 255, f"door 9 missing: {doors}"
            dx, dy = doors[9]
            report["port_index"] = st["port_index"]
            report["hero_index"] = st["hero_index"]
            report["door9"] = [dx, dy]
            print(f"slot 0 loaded: port={st['port_index']} hero={st['hero_index']} door9=({dx},{dy})", flush=True)

            for slot, expected_open, label in CASES:
                ok_case = False
                attempt_log = []
                # leave any previous shop/message/story first
                d.leave_scene(keys=("esc",), timeout=30.0)
                for side in ("down", "up", "left", "right"):
                    if not d.wait_scene(d.town_free, 15.0):
                        d.leave_scene(keys=("esc", "enter"), timeout=20.0)
                    sdirs = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}
                    ox, oy = sdirs[side]
                    ax, ay = dx + ox, dy + oy
                    d.teleport(ax, ay)
                    report["injected"].append({"kind": "driver.teleport_adjacent_to_door", "to": [ax, ay], "door": [dx, dy]})
                    d.idle(0.35)
                    if not d.town_free():
                        continue
                    d.drain()
                    h_tas = d.hits("town_after_step")
                    h_fac = d.hits("facility_enter")
                    pos_before = d.pos()
                    wr(d, 0x535, [slot])
                    report["injected"].append({"kind": "time_slot_DG_0x535", "value": slot, "label": label})
                    key = {"down": "up", "up": "down", "left": "right", "right": "left"}[side]
                    r = d.step(key, timeout=3.0)
                    d.idle(1.5)
                    tas_now = d.hits("town_after_step")
                    fac_now = d.hits("facility_enter")
                    slot_now = d.state()["time_slot"]
                    attempt_log.append({"side": side, "pos_before": list(pos_before), "step_ret": r,
                                        "pos_after": list(d.pos()), "town_after_step_hits": [h_tas, tas_now],
                                        "facility_enter_hits": [h_fac, fac_now], "slot_now": slot_now})
                    if tas_now <= h_tas:
                        # did not step onto the door tile (blocked / NPC / lateral slide); try next side
                        continue
                    entered = (fac_now > h_fac) or ("shop" in d.scenes())
                    expected_here = is_open_formula(slot_now)
                    assert expected_here == expected_open, f"clock advanced across window boundary: {slot} -> {slot_now}"
                    # if entered shop, leave cleanly back to town free; if closed, verify town loop recovers
                    back_free = d.leave_scene(keys=("esc",), timeout=30.0)
                    closed_recovers = back_free and d.town_free() and d.scene() == "port"
                    open_back_ok = back_free
                    ok_case = (entered == expected_open) and (open_back_ok if expected_open else closed_recovers)
                    report["cases"].append({
                        "slot": slot, "label": label, "expected_open": expected_open, "slot_at_check": slot_now,
                        "entered": entered, "back_to_town_free": back_free, "scene_after_step": d.scenes(),
                        "pass": ok_case,
                    })
                    print(f"slot={slot:2d} ({label}) expected_open={expected_open} entered={entered} "
                          f"back_free={back_free} tas={tas_now - h_tas} fac={fac_now - h_fac} -> {'PASS' if ok_case else 'FAIL'}", flush=True)
                    break
                if not ok_case and not any(c["slot"] == slot for c in report["cases"]):
                    report["cases"].append({"slot": slot, "label": label, "expected_open": expected_open,
                                            "pass": False, "error": "never triggered town_after_step from any side",
                                            "attempts": attempt_log})
                    print(f"slot={slot:2d} FAIL: never stepped onto door tile {attempt_log}", flush=True)

            report["all_pass"] = (len(report["cases"]) == len(CASES) and all(c["pass"] for c in report["cases"]))
        except Exception as ex:
            import traceback
            report["exception"] = repr(ex)
            report["traceback"] = traceback.format_exc()
            print("EXCEPTION:", repr(ex), flush=True)
        finally:
            report["console_errors"] = [c for c in d.s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
            report["zero_console_errors"] = not report["console_errors"]
            os.makedirs(os.path.dirname(out_json), exist_ok=True)
            json.dump(report, open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
            print("SAVED", out_json, "all_pass =", report["all_pass"], "console_errors =", len(report["console_errors"]), flush=True)
    return 0 if (report["all_pass"] and report.get("zero_console_errors")) else 1


if __name__ == "__main__":
    sys.exit(main())
