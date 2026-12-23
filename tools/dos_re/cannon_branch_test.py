#!/usr/bin/env python3
"""Live verification of the naval cannon fire branch (0000:AC7D -> 0x42 cannon line -> 0000:E8CC).

Reuses battle_test.py's exact load-slot-6 -> depart Cochin -> daytime -> F3 battle flow to reach
battle_round and the post-move command menu (disabled mask 0x80, 攻擊 enabled). Then places the enemy
flagship at non-adjacent hex offsets paired with player ship facing (per D808/D931 disassembly) and
injects ammo 30 / range byte ship+0x15 = 4 on the current ship, presses 攻擊, reads the kernel's own
0x42 flags buffer at [0x97D4], picks a 0x42 cell and verifies:
  - ammo word [cur_ship+0xE] decreases (E8CC ends with `dec word ptr [bx+0xE]` at E917)
  - duel hook hit count does NOT increase (cannon branch taken instead of melee duel)
All test injections are appended to report["injected"]. Writes
out/dos_ref/traces/cannon_branch_test.json. Strictly serial emulator session.
"""
import json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
os.chdir(ROOT)

import battle_test as BT
from battle_test import load_slot, depart, fleets, battle, rd, wr, lines, inject_adjacency, FLEET_TABLE, FLEET_SIZE, FLAG_ACTIVE, FLAG_IN_PORT, HOSTILE_TYPES
from bridge_driver import BridgeDriver

za = open(os.path.join(ROOT, "dos_game", "Uncharted.Waters.2", "sea2", "ZA_DAT.DAT"), "rb").read()
port = 82
doors = [(za[port * 24 + 2 * j], za[port * 24 + 2 * j + 1]) for j in range(12)]

report = {"injected": [], "attempts": [], "checks": {}}
checks = report["checks"]

def step(d, name):
    st = d.state()
    tx = lines(d, 40)
    rec = {"name": name, "scene": d.scenes(), "menu": (st["menu_count"], st["menu_index"], st["menu_disabled"]), "text": tx, "duel": d.hits("duel")}
    report.setdefault("steps", []).append(rec)
    print(f"{name}: scene={rec['scene']} menu={(st['menu_count'], st['menu_index'], hex(st['menu_disabled']))} duel={rec['duel']}", flush=True)
    for t in tx:
        if any(c in t for c in "？。：艦隊決鬥進攻移動"):
            print("   |", t, flush=True)
    return rec

def read_cannon_flags(d):
    off = int.from_bytes(rd(d, 0x97D4, 2), "little")
    seg = int.from_bytes(rd(d, 0x97D6, 2), "little")
    return list(d.s.phys_read(seg * 16 + off, 0x9C0)) if seg else []

with BridgeDriver(headed=False) as d:
    try:
        load_slot(d, 6)
        depart(d, doors[3])
        step(d, "at sea")
        for _ in range(200):
            if 0x12 <= d.state()["time_slot"] <= 0x30:
                break
            d.press("6" if _ % 2 == 0 else "4")
            d.idle(1.2)
        assert 0x12 <= d.state()["time_slot"] <= 0x30, "still not daytime"
        def inject_fleet():
            recs, player = fleets(d)
            assert 0 <= player < 70 and recs[player]["id"] == d.state()["hero_index"]
            hostile = [r for r in recs if (r["flags"] & FLAG_ACTIVE) and not (r["flags"] & FLAG_IN_PORT)
                       and r["i"] != player and r["type"] in HOSTILE_TYPES]
            target = hostile[0]
            x, y = recs[player]["x"], recs[player]["y"] + 2
            wr(d, FLEET_TABLE + FLEET_SIZE * target["i"], [x & 255, x >> 8, y & 255, y >> 8])
            inj = {"record": target["i"], "type": target["type"], "x": x, "y": y}
            report["injected"].append({"kind": "fleet_record_to_xy", **inj})
            return inj

        h = {n: d.hits(n) for n in ("naval_battle", "battle_round")}
        for attempt in range(3):
            if d.scene() != "fleet_menu":
                d.press("f3")
                d.idle(1.6)
                assert d.wait_scene(lambda: d.state()["menu_count"] == 6, 10.0), "fleet command menu\n" + d.text()
            report["injected"].append({"kind": "fleet_record_near_player", "detail": inject_fleet()})
            d.menu_select(2)
            d.cells.clear()
            d.idle(0.2)
            d.menu_key("enter")
            assert d.wait_scene(lambda: d.scene() == "encounter", 15.0), "battle command did not reach 0FEA:1181\n" + d.text()
            d.idle(0.8)
            first = step(d, "battle command")
            if "周圍沒有艦隊可開戰" in "".join(first["text"]) and attempt < 2:
                d.cells.clear()
                for _ in range(6):
                    d.drain()
                    if d.scene() == "fleet_menu" and d.hits("naval_battle") == h["naval_battle"]:
                        break
                    if d.at_menu():
                        d.press("enter", settle=0.8)
                    d.idle(0.5)
                continue
            break
        d.cells.clear()
        for _ in range(6):
            if d.hits("naval_battle") > h["naval_battle"]:
                break
            st = d.state()
            if st["menu_count"] in (1, 2):
                d.idle(0.5)
                step(d, "choose")
                d.cells.clear()
                d.menu_key("enter")
                d.idle(0.8)
            else:
                d.idle(0.5)
        assert d.wait_hook("naval_battle", start=h["naval_battle"], timeout=20.0), "naval_battle not reached"
        step(d, "naval battle")
        for _ in range(24):
            if d.hits("battle_round") > h["battle_round"]:
                break
            if d.state()["menu_count"] == 2 or d.wait_scene(d.at_menu, 0.6):
                d.press("enter")
            d.idle(0.9)
        assert d.wait_hook("battle_round", start=h["battle_round"], timeout=10.0), "battle_round not reached"
        report["injected"].append({"kind": "battle_test.inject_adjacency", "detail": inject_adjacency(d)})
        t_wait = time.time()
        while d.state()["menu_count"] != 8 and time.time() - t_wait < 40.0:
            d.idle(0.3)
        d.idle(0.6)
        cmd = step(d, "battle command menu")
        checks["cmd1_8_and_0x82"] = cmd["menu"][0] == 8 and (cmd["menu"][2] & 0x82) == 0x82

        # verbatim move -> facing -> own cell
        d.menu_select(0)
        d.cells.clear()
        d.idle(0.2)
        d.menu_key("enter")
        t_wait = time.time()
        while "請選擇移動" not in d.text() and time.time() - t_wait < 15.0:
            d.idle(0.3)
        d.idle(0.8)
        mv = step(d, "move selection")
        d.press("esc", settle=1.2)
        t_wait = time.time()
        while "移動方向" not in d.text() and time.time() - t_wait < 15.0:
            d.idle(0.3)
        d.idle(0.6)
        fc = step(d, "facing selection")
        b = battle(d)
        me = b["fleets"][0]["ships"][0]
        assert BT.pick(d, me["pos"]), "me pos outside window"
        t_wait = time.time()
        while d.state()["menu_count"] != 8 and time.time() - t_wait < 20.0:
            d.idle(0.3)
        d.idle(0.6)
        cmd2 = step(d, "after move cmd")
        checks["cmd2_attack_enabled_0x80"] = cmd2["menu"][0] == 8 and cmd2["menu"][2] == 0x80
        assert checks["cmd2_attack_enabled_0x80"], f"cmd2 disabled={hex(cmd2['menu'][2])}"

        # now place enemy at non-adjacent positions for cannon; player has already moved
        b = battle(d)
        me = b["fleets"][0]["ships"][0]
        en = b["fleets"][1]["ships"][0]
        me_ptr, en_ptr = me["ptr"], en["ptr"]
        me_data, en_data = me["data"], en["data"]
        wr(d, me_data, [150, 0])
        wr(d, en_data, [150, 0])
        wr(d, en_data + 2, [100])
        report["injected"].append({"kind": "crews/durability boost + ship facing/range/ammo tuning", "crews": 150, "enemy_dur": 100})
        cur_ship = int.from_bytes(rd(d, 0x9BC2, 2), "little")
        print(f"DIAG me_ptr={hex(me_ptr)} cur_ship={hex(cur_ship)} en_ptr={hex(en_ptr)}", flush=True)
        print("DIAG me raw[0..24]:", list(rd(d, me_ptr, 24)), flush=True)
        print("DIAG cur_ship raw[0..24]:", list(rd(d, cur_ship, 24)), flush=True)
        print("DIAG en raw[0..24]:", list(rd(d, en_ptr, 24)), flush=True)
        print("DIAG 0x9BC0(cur_fleet?) & 0x9BC2:", list(rd(d, 0x9BC0, 4)), "0x97E0..:", list(rd(d, 0x97E0, 32)), flush=True)

        # pairs guaranteed to satisfy D808 sector geometry (verified from disassembly)
        pairs = [
            (0, 2, 0), (0, -2, 0), (0, 3, 0), (0, -3, 0),
            (3, 2, 0), (3, -2, 0),
            (1, 2, 2), (1, -2, -2), (1, 3, 3), (1, -3, -3), (1, 2, 3), (1, -2, -3),
            (4, 2, 2), (4, -2, -2),
            (2, 2, -2), (2, -2, 2), (2, 3, -3), (2, -3, 3),
            (5, 2, -2), (5, -2, 2),
        ]

        cannon_done = False
        for (face, dx, dy) in pairs:
            st = d.state()
            if st["menu_count"] != 8:
                t0 = time.time()
                while d.state()["menu_count"] != 8 and time.time() - t0 < 8.0:
                    d.idle(0.3)
                if d.state()["menu_count"] != 8:
                    print("WARNING menu_count != 8 and did not recover:", d.state(), flush=True)
                    break
            b = battle(d)
            cur_ship = int.from_bytes(rd(d, 0x9BC2, 2), "little")
            c0, r0 = b["fleets"][0]["ships"][0]["col"], b["fleets"][0]["ships"][0]["row"]
            c1, r1 = c0 + dx, r0 + dy
            epos = c1 + r1 * 52
            # inject on BOTH me_ptr and cur_ship to be certain current ship gets params
            pos_me = b["fleets"][0]["ships"][0]["pos"]
            for sp in {me_ptr, cur_ship}:
                wr(d, sp + 4, [pos_me & 255, pos_me >> 8])
                wr(d, sp + 10, [face])
                wr(d, sp + 0xE, [30, 0])
                wr(d, sp + 0x15, [4])
            wr(d, en_ptr + 4, [epos & 255, epos >> 8])
            wr(d, en_ptr + 10, [face])
            wr(d, en_data, [150, 0])
            wr(d, en_data + 2, [100])
            d.idle(0.2)
            rb_ammo = int.from_bytes(rd(d, cur_ship + 0xE, 2), "little")
            rb_range = rd(d, cur_ship + 0x15, 1)[0]
            rb_pos = int.from_bytes(rd(d, cur_ship + 4, 2), "little")
            rb_epos = int.from_bytes(rd(d, en_ptr + 4, 2), "little")

            d.menu_select(1)
            d.cells.clear()
            d.idle(0.2)
            d.drain()
            d.menu_key("enter")
            t0 = time.time()
            selector_open = False
            while time.time() - t0 < 5.0:
                if "進攻哪裡" in d.text():
                    selector_open = True
                    break
                if d.state()["menu_count"] == 8 and time.time() - t0 > 1.8:
                    break
                d.idle(0.2)
            flags = read_cannon_flags(d)
            c42 = [p for p in range(min(len(flags), 0x9C0)) if flags[p] & 2]
            c41 = [p for p in range(min(len(flags), 0x9C0)) if flags[p] & 0x41 == 0x41]
            att_rec = {"face": face, "dx": dx, "dy": dy, "epos": epos, "selector": selector_open, "n42": len(c42), "n41": len(c41),
                       "rb_ammo": rb_ammo, "rb_range": rb_range, "rb_pos": rb_pos, "rb_epos": rb_epos,
                       "menu_after": (d.state()["menu_count"], d.state()["menu_index"], d.state()["menu_disabled"]),
                       "text_after": lines(d, 45)[:12]}
            report["attempts"].append(att_rec)
            print("ATTEMPT:", json.dumps(att_rec, ensure_ascii=False), flush=True)
            if not selector_open:
                d.idle(0.2)
                continue
            if not c42:
                d.press("esc", settle=1.0)
                d.idle(0.5)
                continue
            bw = battle(d)
            wc, wr_ = bw["window"]
            in_win = [p for p in c42 if 0 <= (p % 52) - wc < 13 and 0 <= (p // 52) - wr_ < 12]
            target_cell = epos if epos in in_win else (in_win[0] if in_win else None)
            if target_cell is None:
                d.press("esc", settle=1.0)
                d.idle(0.5)
                continue
            ammo_before = int.from_bytes(rd(d, cur_ship + 0xE, 2), "little")
            duel_before = d.hits("duel")
            en_dur_before = rd(d, en_data + 2, 1)[0]
            print(f"PICK 0x42 cell={target_cell} (c={target_cell%52},r={target_cell//52}) flags={flags[target_cell]:#x} ammo_before={ammo_before}", flush=True)
            d.s.shot("cannon_before_pick")
            assert BT.pick(d, target_cell), "target not in window"
            ammo_after = ammo_before
            duel_after = duel_before
            t0 = time.time()
            while time.time() - t0 < 22.0:
                ammo_after = int.from_bytes(rd(d, cur_ship + 0xE, 2), "little")
                duel_after = d.hits("duel")
                if ammo_after < ammo_before or duel_after > duel_before or "決鬥嗎" in d.text():
                    d.idle(1.2)
                    ammo_after = int.from_bytes(rd(d, cur_ship + 0xE, 2), "little")
                    break
                d.idle(0.25)
            new_txt = [e["text"] for e in d.drain() if e.get("kind") == "text" and e.get("text")]
            en_dur_after = rd(d, en_data + 2, 1)[0]
            rec = {"target_cell": target_cell, "ammo_before": ammo_before, "ammo_after": ammo_after,
                   "duel_before": duel_before, "duel_after": duel_after, "en_dur_before": en_dur_before,
                   "en_dur_after": en_dur_after, "texts": new_txt, "scene": d.scenes(), "window": [wc, wr_],
                   "text_screen": lines(d, 45)}
            report["result"] = rec
            d.s.shot("cannon_after_shot")
            print("AFTER CANNON PICK:", json.dumps(rec, ensure_ascii=False), flush=True)
            checks["cannon_ammo_decreased"] = (ammo_after < ammo_before)
            checks["cannon_no_duel_triggered"] = (duel_after == duel_before)
            cannon_done = checks["cannon_ammo_decreased"]
            break

        checks["cannon_branch_completed"] = cannon_done
    except Exception as ex:
        import traceback
        report["exception"] = repr(ex)
        report["traceback"] = traceback.format_exc()
        print("EXCEPTION:", repr(ex), flush=True)
    finally:
        berrs = [c for c in d.s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
        report["console_errors"] = berrs
        out_json = os.path.join(ROOT, "out", "dos_ref", "traces", "cannon_branch_test.json")
        json.dump(report, open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print("SAVED", out_json, "checks=", checks, flush=True)
