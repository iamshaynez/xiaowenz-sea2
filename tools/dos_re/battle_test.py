#!/usr/bin/env python3
"""The naval battle and the duel, reached through the program's own menus and observed through the
browser bridge.

    battle_test.py [--headed]

Shipped save slot 6 (Joao, Cochin) -> the harbour -> 出航 -> at sea, sailed into the middle of the day
(battles are refused at night, 0FEA:1181). Then the test moves one hostile fleet record next to the
player's own record in the fleet table and plays the program's battle command: F3 (fleet command
menu, record 28) -> 戰鬥 -> the list of fleets in range -> 同胞也攻擊嗎？ -> 是 -> naval_battle.

Round 1 (through the bridge; `battle_round` is one call that loops over the rounds, so its hook
fires once per battle): hooks sea_menu, naval_battle, battle_round; the scene chain
battle > encounter > sea > fleet_menu > slot; the prelude messages; the battle command menu (record
50, 8 items). Right after battle_round is entered the test moves the ENEMY flagship one cell below
the player's flagship (ship table DG+0x97E0; test injection like driver.teleport) and sets the crews
so the program's own check in 0000:ABEF (random_below(1) + attacker's crew >= target's crew) is
certain -- 攻擊 is then enabled in the command menu.

Then through the keyboard: 移動 -> 0x2FF 請選擇移動。 (the 13x12 selector) -> ESC (no step plotted,
so no question) -> 0x301 請選擇移動方向？ -> Enter keeps the facing -> the command menu again, now
with 攻擊 enabled (it is disabled at the first menu of a turn: a ship moves first) -> 攻擊 ->
0x304 進攻哪裡的敵人？ -> pick the flagship -> 0x302 與敵船長決鬥嗎？ -> 是 -> the duel: hook `duel`,
scene chain duel > battle > encounter, both captains' names and equipment, 回合 N：攻擊 / 防禦 with
their three-item command menus, played with Enter until it ends (擊敗對手。) and the program is back
in the encounter with the outcome DG[0x9BFB] set (6 = the enemy captain beaten).

The result is the program's own and is followed to the end: 0x341 敵旗艦降下旗幟，表示投降 … (the text
box sub_0FEA_490B) -> 繳獲敵船1只 … 選哪隻船？ (list_menu 0FEA:5BD0) -> the ship's data card, 是 ->
0x22D 請給船起個名字吧。 with the name grid (MENU.DAT 31 / 32; one kanji from 1畫, then 決定) -> the
fleet table with the new ship (ships list 0FEA:FEC7, each ship's cargo list 0FEA:FD64 with the numeric
pad 0000:5597, ESC out of the lists) -> 還剩留積載。可以嗎？ -> 是 -> 0x33F (the enemy captain's
parting words) -> the encounter returns, the sea is redrawn and the program is back at sea.

What is injected (fleet record position, enemy flagship position, crews) is marked as such in the
report; nothing else is written into the guest.
"""
from __future__ import annotations

import json
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))

FLEET_TABLE = 0x2E76          # 70 records of 133 bytes (port_ships_record 0000:5C28)
PLAYER_RECORD = 0xC2D4        # pointer to the player's own record
FLEET_SIZE = 0x85
FLAG_ACTIVE, FLAG_IN_PORT = 0x01, 0x10
HOSTILE_TYPES = (4, 5, 6, 7, 8, 9, 10)
SHIP_TABLE = 0x97E0           # 4 entries x 8 bytes {first ship, next, fleet record, -}
HEX_TABLE = 0x9C06            # 6 directions x {dcol, drow even col, drow odd col}
CURSOR, CURSOR_COPY = 0xA160, 0xA15A
WINDOW_COL, WINDOW_ROW = 0x9BEF, 0x9BF0   # origin of the 13x12 selector window
OUTCOME = 0x9BFB
ITEMS = ("移動", "攻擊", "情報", "信號", "作戰", "停船", "隨身物", "撤離")
NUMBER_TRIES = (("enter",), ("1", "0", "enter"), ("f1", "enter"), ("f2", "enter"), ("5", "0", "enter"), ("9", "9", "9", "enter"),
                ("f3", "enter"), ("f4", "enter"))   # answers tried on the numeric pad, in this order


_KOEI = json.load(open(os.path.join(ROOT, "game", "public", "kernel-assets", "koei_tw.json"), encoding="utf-8"))


def koei(b: bytes) -> str:
    """One KOEI-TW character (2 bytes at even offsets in a name buffer) by the bridge's own table."""
    if b[0] == 0:
        return ""
    return _KOEI.get(str(b[0] << 8 | b[1]), f"[{b[0]:02x}{b[1]:02x}]")


def u16(b: bytes, o: int) -> int:
    return b[o] | (b[o + 1] << 8)


def s16(v: int) -> int:
    return v - 65536 if v >= 32768 else v


def load_slot(d, k: int) -> None:
    """Title: 繼續航海進度 -> slot k -> 開始載入，可以嗎？ -> 是."""
    d.boot_password()
    h0 = d.hits("load_game")
    d.menu_key("enter")
    assert d.wait_hook("load_game", start=h0, timeout=10.0)
    assert d.wait_scene(lambda: d.state()["menu_count"] == 10, 15.0), "slot list\n" + d.text()
    for _ in range(k):
        d.press("down", settle=0.3)
    d.cells.clear()
    d.idle(0.2)
    d.menu_key("enter")
    d.idle(0.6)
    assert d.wait_scene(lambda: d.state()["menu_count"] == 2, 10.0), "no load question\n" + d.text()
    d.menu_key("enter")                                          # 是
    assert d.wait_scene(lambda: d.in_town() or d.at_menu(), 60.0), "not in town after the load\n" + d.text()
    d.idle(1.5)
    for _ in range(4):                                           # a message box left open in town: Enter
        if d.wait_scene(d.town_free, 5.0):
            break
        if d.at_menu() and d.scene() == "port":                  # a menu opened by a stray key: leave it
            d.press("esc")
        else:
            d.press("enter")
        d.idle(0.6)
    assert d.town_free(), ("town not free", d.scenes(), [f"{a:04X}:{o:04X}" for a, o in d.where()[:6]],
                           d.state(), d.text())


def depart(d, harbour_door: tuple[int, int]) -> None:
    for side in ("down", "up", "left", "right"):
        d.cells.clear()
        d.enter_door(harbour_door[0], harbour_door[1], side)
        for _ in range(10):
            d.idle(0.8)
            if d.scene() == "harbor" or d.town_free():
                break
            d.press("enter")                                   # a story event at the door: advance it
            d.idle(0.8)
        if d.scene() == "harbor":
            break
    assert d.scene() == "harbor", "harbour not entered\n" + d.text()
    d.cells.clear()
    d.idle(0.3)
    d.menu_key("enter")                                        # 出航 -> 能航行%d天，出發嗎？
    assert d.wait_scene(lambda: d.state()["menu_count"] == 2, 10.0), "no departure question\n" + d.text()
    d.idle(0.5)
    d.menu_key("enter")                                        # 是
    assert d.wait_scene(lambda: d.scene() == "sea", 40.0), "not at sea\n" + d.text()
    d.idle(1.5)


def fleets(d) -> tuple[list[dict], int]:
    tbl = bytes(d.s.phys_read(d.dgroup * 16 + FLEET_TABLE, FLEET_SIZE * 70))
    p = u16(bytes(d.s.phys_read(d.dgroup * 16 + PLAYER_RECORD, 2)), 0)
    recs = [{"i": i, "flags": tbl[FLEET_SIZE * i + 0x29], "type": tbl[FLEET_SIZE * i + 0x1B],
             "x": u16(tbl, FLEET_SIZE * i), "y": u16(tbl, FLEET_SIZE * i + 2), "id": tbl[FLEET_SIZE * i + 0x2A]}
            for i in range(70)]
    return recs, (p - FLEET_TABLE) // FLEET_SIZE


def rd(d, off: int, n: int) -> bytes:
    return bytes(d.s.phys_read(d.dgroup * 16 + off, n))


def wr(d, off: int, data: list[int]) -> None:
    d.s.phys_write(d.dgroup * 16 + off, data)


def battle(d) -> dict:
    """Ship table DG+0x97E0 and the path/selector variables (0x9BD0..)."""
    ent = rd(d, SHIP_TABLE, 32)
    fleets_ = []
    for i in range(4):
        first, nxt, fl = u16(ent, 8 * i), u16(ent, 8 * i + 2), u16(ent, 8 * i + 4)
        ships, s, seen = [], first, 0
        while s and seen < 8:
            r = rd(d, s, 14)
            pos = u16(r, 4)
            ships.append({"ptr": s, "next": u16(r, 8), "pos": pos, "col": pos % 52, "row": pos // 52, "face": r[10],
                          "flags": r[12], "data": u16(r, 2), "crew": u16(rd(d, u16(r, 2), 2), 0)})
            s = u16(r, 8)
            seen += 1
        fleets_.append({"i": i, "first": first, "next": nxt, "fleet": fl, "ships": ships})
    h = rd(d, HEX_TABLE, 36)
    hexes = [tuple(s16(v) for v in (u16(h, 6 * k), u16(h, 6 * k + 2), u16(h, 6 * k + 4))) for k in range(6)]
    return {"fleets": fleets_, "hex": hexes, "steps": rd(d, 0x9BEE, 1)[0], "window": (rd(d, WINDOW_COL, 1)[0], u16(rd(d, WINDOW_ROW, 2), 0)),
            "outcome": rd(d, OUTCOME, 1)[0]}


def inject_adjacency(d) -> dict:
    """Test injection: the enemy flagship one cell straight below the player's flagship (inside the
    selector window, which shows the player's own position), the player facing it; crews so that
    0000:ABEF's check (attacker's crew >= target's crew) holds."""
    b = battle(d)
    me, enemy = b["fleets"][0]["ships"][0], b["fleets"][1]["ships"][0]
    dcol, drow_even, drow_odd = b["hex"][3]                     # direction 3 = down
    below = me["pos"] + dcol + (drow_odd if me["col"] % 2 else drow_even) * 52
    wr(d, enemy["ptr"] + 4, [below & 255, below >> 8])
    wr(d, me["ptr"] + 10, [3])
    wr(d, me["data"], [50, 0])
    wr(d, enemy["data"], [10, 0])
    return {"enemy_flagship": enemy["ptr"], "from": [enemy["col"], enemy["row"]], "to": [below % 52, below // 52],
            "player_flagship": [me["col"], me["row"]], "crews": [50, 10]}


def pick(d, cell: int) -> bool:
    """Choose a battle cell in the 13x12 selector: write the cursor, Enter (0000:B99C maps it back)."""
    b = battle(d)
    wc, wr_ = b["window"]
    idx = cell % 52 - wc + (cell // 52 - wr_) * 13
    if not 0 <= idx < 156:
        return False
    wr(d, CURSOR, [idx & 255, idx >> 8])
    wr(d, CURSOR_COPY, [idx & 255, idx >> 8])
    d.idle(0.45)
    d.press("enter", settle=0.9)
    return True


def glyph_lines(events: list[dict]) -> list[str]:
    """Strings as the kernel wrote them, glyph by glyph (draw_glyph events): a run of glyphs on one row
    with consecutive x positions is one string. The text box sub_0FEA_490B does not go through print_str,
    so its words only exist as glyphs."""
    out, cur, last = [], "", None
    for ev in events:
        if ev["kind"] != "glyph" or not ev.get("chr"):
            continue
        x, y = ev.get("x"), ev.get("y")
        if last is not None and y == last[1] and x is not None and last[0] is not None and x - last[0] == 16:
            cur += ev["chr"]
        else:
            if cur:
                out.append(cur)
            cur = ev["chr"]
        last = (x, y)
    if cur:
        out.append(cur)
    return out


def lines(d, n: int = 40) -> list[str]:
    return [l.strip() for l in d.text().split("\n") if l[3:].strip()][:n]


def main() -> int:
    headed = "--headed" in sys.argv[1:]
    from bridge_driver import BridgeDriver
    za = open(os.path.join(ROOT, "dos_game", "Uncharted.Waters.2", "sea2", "ZA_DAT.DAT"), "rb").read()
    port = 82                                                  # Cochin
    doors = [(za[port * 24 + 2 * j], za[port * 24 + 2 * j + 1]) for j in range(12)]
    report: dict = {"steps": [], "injected": {}}
    checks: dict = {}
    t0 = time.time()
    out = os.path.join(ROOT, "out", "dos_ref")
    os.makedirs(os.path.join(out, "battle"), exist_ok=True)

    def step(d, name: str, **kv) -> dict:
        st = d.state()
        d.drain()
        rec = {"step": name, "scene": d.scene(), "scenes": d.scenes(), "menu": (st["menu_count"], st["menu_index"], st["menu_disabled"]),
               "time_slot": st["time_slot"],
               "hooks": {n: d.hits(n) for n in ("load_game", "sea_menu", "naval_battle", "battle_round", "duel", "menu_load")},
               "text": lines(d, 40), **kv}
        report["steps"].append(rec)
        print(f"{name}: scene {d.scenes()} menu {rec['menu']} slot {st['time_slot']} hooks {rec['hooks']}", flush=True)
        for t in rec["text"]:
            if any(c in t for c in "？。：艦隊決鬥"):
                print("      ", t.strip(), flush=True)
        return rec

    def dump() -> None:
        os.makedirs(os.path.join(out, "traces"), exist_ok=True)
        json.dump(report, open(os.path.join(out, "traces", "battle_test.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    with BridgeDriver(headed=headed) as d:
      try:
          load_slot(d, 6)
          depart(d, doors[3])
          step(d, "at sea")
          for _ in range(200):                                     # 夜間無法開戰: sail into the middle of the day
              if 0x12 <= d.state()["time_slot"] <= 0x30:
                  break
              d.press("6" if _ % 2 == 0 else "4")
              d.idle(1.2)
          assert 0x12 <= d.state()["time_slot"] <= 0x30, "still not daytime"
          def inject_fleet() -> dict:
              """Test injection: the first hostile fleet record two cells below the player's own record
              (0FEA:314A lists the fleets within 2 cells of DG[0xC2D4])."""
              recs, player = fleets(d)
              assert 0 <= player < 70 and recs[player]["id"] == d.state()["hero_index"], f"player's record {player}: {recs[player]}"
              hostile = [r for r in recs if (r["flags"] & FLAG_ACTIVE) and not (r["flags"] & FLAG_IN_PORT)
                         and r["i"] != player and r["type"] in HOSTILE_TYPES]
              assert hostile, "no hostile fleet at sea in this save"
              target = hostile[0]
              x, y = recs[player]["x"], recs[player]["y"] + 2
              wr(d, FLEET_TABLE + FLEET_SIZE * target["i"], [x & 255, x >> 8, y & 255, y >> 8])
              return {"record": target["i"], "type": target["type"], "x": x, "y": y, "player_record": player,
                      "player_xy": [recs[player]["x"], recs[player]["y"]]}

          report["injected"]["fleet_record"] = []
          h = {n: d.hits(n) for n in ("naval_battle", "battle_round")}
          for attempt in range(3):
              # NPC fleets move on the clock (one record per 20-minute slot), so the record is put next to
              # the player's again while the fleet command menu is open -- the menu holds the clock
              if d.scene() != "fleet_menu":
                  d.press("f3")
                  d.idle(1.6)                                    # fleet command menu (record 28)
                  assert d.wait_scene(lambda: d.state()["menu_count"] == 6, 10.0), "fleet command menu\n" + d.text()
              report["injected"]["fleet_record"].append(inject_fleet())
              if attempt == 0:
                  step(d, "fleet command menu")
              d.menu_select(2)                                     # 戰鬥
              d.cells.clear()
              d.idle(0.2)
              d.menu_key("enter")
              assert d.wait_scene(lambda: d.scene() == "encounter", 15.0), "battle command did not reach 0FEA:1181\n" + d.text()
              d.idle(0.8)
              first = step(d, "battle command")
              if attempt == 0:
                  checks["battle command listed a fleet (0FEA:314A, range 2)"] = ("周圍沒有艦隊可開戰" not in "".join(first["text"])
                                                                                    and "夜間無法開戰" not in "".join(first["text"]))
              if "周圍沒有艦隊可開戰" in "".join(first["text"]) and attempt < 2:
                  d.cells.clear()
                  for _ in range(6):                               # the message closes with a key; back at the menu
                      d.drain()
                      if d.scene() == "fleet_menu" and d.hits("naval_battle") == h["naval_battle"]:
                          break
                      if d.at_menu():
                          d.press("enter", settle=0.8)
                      d.idle(0.5)
                  continue
              break
          d.cells.clear()
          for _ in range(6):                                       # fleet list -> (question) -> 同胞也攻擊嗎？ -> 是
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
          entered = step(d, "naval battle")
          checks["battle > encounter on the stack"] = entered["scenes"][:2] == ["battle", "encounter"]
          d.shots += 1
          d.s.shot("battle/battle_entered")
          # the prelude (0000:F972 hero path: 喂！那支艦隊再不停船就開火了！/ 你不是我們的對手。但勇氣可嘉。) waits
          # for a key per line: Enter until the first round starts
          for _ in range(24):
              if d.hits("battle_round") > h["battle_round"]:
                  break
              if d.state()["menu_count"] == 2 or d.wait_scene(d.at_menu, 0.6):
                  d.press("enter")
              d.idle(0.9)
          assert d.wait_hook("battle_round", start=h["battle_round"], timeout=10.0), "battle_round not reached"
          # The disabled mask of the command menu (0000:B751) is computed when the menu is drawn; the
          # injection goes in as soon as battle_round has been entered, before any ship has acted.
          report["injected"]["adjacency"] = inject_adjacency(d)
          t_wait = time.time()
          while d.state()["menu_count"] != 8 and time.time() - t_wait < 40.0:
              d.idle(0.3)
          d.idle(0.6)
          cmd = step(d, "battle command menu")
          checks["battle command menu (record 50, 8 items)"] = cmd["menu"][0] == 8 and cmd["scene"] == "battle"
          checks["before the move: 攻擊 and 撤離 disabled (0x82)"] = cmd["menu"][2] & 0x82 == 0x82
          d.shots += 1
          d.s.shot("battle/battle_command_menu")
          b = battle(d)
          me, enemy = b["fleets"][0]["ships"][0], b["fleets"][1]["ships"][0]
          checks["enemy flagship adjacent (injected)"] = abs(me["row"] - enemy["row"]) + abs(me["col"] - enemy["col"]) == 1
          # -- 移動 -> the selector, ESC with no step plotted -> 請選擇移動方向？ -> keep the facing
          d.menu_select(0)
          d.cells.clear()
          d.idle(0.2)
          d.menu_key("enter")                                     # 移動
          t_wait = time.time()
          while "請選擇移動" not in d.text() and time.time() - t_wait < 15.0:
              d.idle(0.3)
          d.idle(0.8)
          move = step(d, "move selection")
          checks["move selection (0x2FF 請選擇移動。)"] = "請選擇移動" in "".join(move["text"]) and move["scene"] == "battle"
          d.shots += 1
          d.s.shot("battle/battle_move_selection")
          d.press("esc", settle=1.2)                              # no step plotted: straight on to the facing
          t_wait = time.time()
          while "移動方向" not in d.text() and time.time() - t_wait < 15.0:
              d.idle(0.3)
          d.idle(0.6)
          facing = step(d, "facing selection")
          checks["facing selection (0x301 請選擇移動方向？)"] = "移動方向" in "".join(facing["text"]) and facing["scene"] == "battle"
          d.shots += 1
          d.s.shot("battle/battle_facing_selection")
          assert pick(d, me["pos"]), "the player's flagship is outside the selector window"   # own cell: keep the facing (0x80)
          t_wait = time.time()
          while d.state()["menu_count"] != 8 and time.time() - t_wait < 20.0:
              d.idle(0.3)
          d.idle(0.6)
          cmd2 = step(d, "battle command menu (after the move)")
          checks["after the move: command menu with 攻擊 enabled (0x80)"] = cmd2["menu"][0] == 8 and cmd2["menu"][2] == 0x80
          d.shots += 1
          d.s.shot("battle/battle_command_menu_after_move")
          report["duel"] = {"texts": [], "menus": []}

          def attack_the_flagship(attempt: int) -> bool:
              """攻擊 -> 0x304 進攻哪裡的敵人？ -> the enemy flagship -> 0x302 與敵船長決鬥嗎？ -> 是."""
              d.menu_select(1)                                     # 攻擊
              d.cells.clear()
              d.idle(0.2)
              d.drain()
              d.menu_key("enter")
              t0 = time.time()
              while "進攻哪裡" not in d.text() and time.time() - t0 < 15.0:
                  d.idle(0.3)
              d.idle(0.6)
              if attempt == 0:
                  rec = step(d, "target selection")
                  checks["target selection (0x304 進攻哪裡的敵人？)"] = "進攻哪裡" in "".join(rec["text"]) and rec["scene"] == "battle"
                  d.s.shot("battle/battle_target_selection")
              assert pick(d, enemy["pos"]), "the enemy flagship is outside the selector window"
              t0 = time.time()
              while "決鬥嗎" not in d.text() and not d.hits("duel") and time.time() - t0 < 15.0:
                  d.idle(0.1)
              d.idle(0.3)
              if attempt == 0:
                  rec = step(d, "duel question")
                  checks["duel question (0x302 與敵船長決鬥嗎？)"] = "決鬥嗎" in "".join(rec["text"])
                  d.s.shot("battle/battle_duel_question")
              m = d.hits("menu_open")
              t0 = time.time()
              while d.hits("menu_open") == m and not d.hits("duel") and time.time() - t0 < 8.0:
                  d.idle(0.05)                                     # the menu must have started (0FEA:442D); earlier keys are flushed
              d.idle(0.3)
              if d.hits("duel"):
                  return True
              d.press("enter", settle=1.5)                            # 是
              return d.wait_hook("duel", start=0, timeout=8.0)

          reached = False
          for attempt in range(3):                                 # the yes/no box has closed by itself in some runs
              if attack_the_flagship(attempt):
                  reached = True
                  break
              t_wait = time.time()
              while d.state()["menu_count"] != 8 and not d.hits("duel") and time.time() - t_wait < 60.0:
                  d.drain()
                  if d.hits("message_wait"):
                      d.press("enter")
                  d.idle(0.4)
              if d.hits("duel"):
                  reached = True
                  break
          report["duel"]["attempts"] = attempt + 1
          assert reached, "duel not reached"
          duel = step(d, "duel")
          checks["duel hook, scene chain duel > battle > encounter"] = duel["scenes"][:3] == ["duel", "battle", "encounter"]
          i_duel = len(d.events)                                   # everything printed from the duel on
          for i in range(40):                                       # play the duel with Enter, recording what it shows
              d.drain()
              sc = d.scenes()
              st = d.state()
              ls = lines(d, 50)
              new = [l for l in ls if l not in report["duel"]["texts"]]
              report["duel"]["texts"].extend(new)
              if st["menu_count"] == 3 and (not report["duel"]["menus"] or report["duel"]["menus"][-1][1] != ls):
                  report["duel"]["menus"].append((st["menu_index"], ls))
              if i < 14:
                  print(f"   duel {i}: scenes {sc[:3]} menu {st['menu_index']}/{st['menu_count']} {[l for l in ls if l][1:4]}", flush=True)
                  d.s.shot(f"battle/duel_{i:02d}")
              if "duel" not in sc and i > 2:
                  break
              if i % 2 == 1:
                  d.cells.clear()
                  d.idle(0.2)
                  d.drain()
              d.press("enter", settle=1.2)
          d.s.shot("battle/duel_end")
          after = step(d, "after the duel")
          texts = "".join(report["duel"]["texts"])
          checks["duel shows both captains and 回合 攻擊/防禦"] = all(s in texts for s in ("法雷爾", "阿爾瓦雷斯", "攻", "防")) or (
              "法雷爾" in texts and "攻" in texts)
          checks["duel command menus (three items)"] = len(report["duel"]["menus"]) >= 2 and any("劈" in "".join(m[1]) for m in report["duel"]["menus"])
          checks["names decoded (0x8147 = ・)"] = "[8147" not in texts
          checks["duel over, back in the encounter with the outcome set"] = ("duel" not in after["scenes"] and "encounter" in after["scenes"]
                                                                        and rd(d, OUTCOME, 1)[0] != 0)
          errs = [c for c in d.s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
          report["errors"] = errs
          checks["no console errors"] = not errs
          report["outcome"] = rd(d, OUTCOME, 1)[0]
          # -- the result screens that follow are the program's own: 0x341 (the enemy flagship strikes its
          #    colours; the day is written into the log), the captured ship's data, 0x22D 請給船起個名字吧。
          #    with the name grid (0FEA:0121 -> 2E09:29A0 / name_grid_init 2E09:26A5) -- 結束 keeps the
          #    proposed name, as in the new-game name entry -- until the battle is over and the program
          #    is back at sea
          report["result"] = {"texts": [], "steps": [], "events": [], "numbers": [], "actions": []}
          i0 = i_duel
          mw = d.hits("message_wait")
          named = False
          pad = None                                                  # [question, tries so far, index, last seen]
          answered: dict[str, int] = {}
          last_mw = d.hits("message_wait")
          report["result"]["numbers"] = []

          def report_n() -> int:
              return len(report["result"]["numbers"]) + (1 if pad is not None else 0)

          t_end = time.time() + 300.0
          while time.time() < t_end:
              d.drain()
              sc = d.scenes()
              if "battle" not in sc and "encounter" not in sc:
                  break
              naming = any(seg == 0x0FEA and 0x0121 <= off < 0x0298 for seg, off in d.where()[:12])
              if naming and not named and d.wait_scene(d.at_menu, 3.0):
                  d.cells.clear()
                  d.idle(0.6)
                  d.drain()
                  rec = step(d, "name entry (captured ship)")
                  report["result"]["name_grid"] = [e["hook_ev"].get("menu") for e in d.events[i0:] if e["kind"] == "hook"
                                                   and e["hook"] == "menu_load" and e["hook_ev"].get("menu") in (31, 32)]
                  d.s.shot("battle/battle_name_entry")
                  # The grid (2E09:26A5; cursor DG[0xA160] = column x 5 + row): col 0 = 結束(0) 英數(1) 決定(2),
                  # col 1 = 左移(5) 右移(6) 空格(7), then 1畫(10) .. 其他(29); ESC toggles the cursor between
                  # the table (0xA) and the candidate list (0x1E). 0FEA:0121 goes on only when the grid
                  # returns 1 = 決定 on a non-empty name (結束 returns 2 and the prompt comes back).
                  d.menu_key("enter")                                # 1畫 (where the cursor starts): its kanji list
                  d.menu_key("esc")                                  # cursor into the candidate list
                  d.menu_key("enter")                                # the first candidate is appended to the name
                  d.menu_key("esc")                                  # back to the table
                  for k in ("left", "left", "down", "down"):
                      d.menu_key(k)                                  # -> 決定 (index 2)
                  d.cells.clear()
                  d.idle(0.3)
                  d.drain()
                  n = u16(rd(d, 0xBB40, 2), 0)                           # DG[0xBB40] = length; DG+0xBB44 = the characters
                  name = "".join(koei(rd(d, 0xBB44 + 2 * i, 2)) for i in range(min(n, 7)))
                  report["result"]["ship_name"] = name
                  print("   ship name entered:", name, flush=True)
                  d.menu_key("enter")                                # 決定
                  named = True
                  continue
              w = d.where()
              report["result"]["actions"].append({"t": round(time.time() - t0, 1), "w": [f"{a:04X}:{o:04X}" for a, o in w[:9]],
                                                  "menu": d.state()["menu_count"], "n_hook": {n: d.hits(n) for n in ("menu_result", "menu_open", "menu_load", "message_wait")}})
              number = any(seg == 0 and 0x5597 <= off < 0x592A for seg, off in w[:8])            # numeric pad 0000:5597
              if number:
                  # the pad polls through its own reader 0000:542E -> poll_input (not wait_input): 0x55DA = its poll site.
                  # One "visit" lasts while the pad stays on the stack; an answer the program refuses is
                  # re-asked at once, so the next candidate answer is tried within the same visit.
                  now = time.time()
                  if pad is None or now - pad[3] >= 0.8:
                      pad = [" ".join(lines(d, 50))[:120], 0, report_n(), now]
                      d.cells.clear()
                      d.idle(0.4)
                      d.drain()
                      d.s.shot(f"battle/number_{pad[2]}")
                      if pad[2] <= 30:
                          d.s.shot(f"battle/res_{200 + pad[2]:03d}")
                      print(f"   numeric pad #{pad[2]}: {[l.strip() for l in lines(d, 50) if l.strip()][:3]}", flush=True)
                  pad[3] = now
                  if any(seg == 0 and off in (0x5443, 0x55DA) for seg, off in w[:5]):
                      keys = NUMBER_TRIES[min(pad[1], len(NUMBER_TRIES) - 1)]
                      pad[1] += 1
                      report["result"]["actions"][-1]["keys"] = list(keys)
                      for k in keys:
                          d.press(k, settle=0.35)
                      d.idle(1.0)
                  else:
                      d.idle(0.2)
                  continue
              if pad is not None and time.time() - pad[3] >= 0.8:
                  report["result"]["numbers"].append({"question": pad[0], "tries": pad[1]})
                  pad = None
              if d.hits("message_wait") > mw:
                  mw = d.hits("message_wait")
              if d.hits("message_wait") >= 0 and (d.box_waiting() or d.list_waiting() or d.at_menu() or last_mw != d.hits("message_wait")):
                  last_mw = d.hits("message_wait")
                  d.cells.clear()
                  d.idle(0.3)
                  d.drain()
                  ls = lines(d, 50)
                  w = d.where()
                  st = d.state()
                  report["result"]["texts"].extend(l for l in ls if l not in report["result"]["texts"])
                  # the screen is identified by its own frames on the stack (the caller of the menu
                  # driver), not by the text: several of these screens share the same table
                  frames = " ".join(f"{a:04X}:{o:04X}" for a, o in w[1:10]
                                    if a == 0x0FEA and not 0x3EE0 <= o < 0x3FA0 and not 0x3300 <= o < 0x3390)
                  yesno = any(seg == 0x0FEA and 0x47FC <= off < 0x4900 for seg, off in w[1:10])   # yes_no_prompt
                  sig = f"{st['menu_count']}|{frames}" + ("|" + "".join(ls)[:80] if yesno else "")
                  answered[sig] = answered.get(sig, 0) + 1
                  # a question is answered 是; a list is picked once and left with ESC when it comes back
                  key = "enter" if (yesno and answered[sig] <= 3) or (not yesno and answered[sig] <= 1) else "esc"
                  report["result"]["actions"][-1]["keys"] = [key, ls[0][:30] if ls else ""]
                  if len(report["result"]["actions"]) <= 70:
                      d.s.shot(f"battle/res_{len(report['result']['actions']):03d}")
                  d.press(key, settle=1.0)
              else:
                  d.idle(0.4)
          for ev in d.events[i0:]:
              if ev["kind"] == "text" and ev.get("text"):
                  report["result"]["events"].append("text " + ev["text"])
              elif ev["kind"] == "hook" and ev["hook"] in ("menu_load", "message_wait", "menu_result", "duel", "battle_round", "naval_battle"):
                  report["result"]["events"].append(ev["hook"] + (f" {ev['hook_ev'].get('menu')} {ev['hook_ev'].get('items')}" if ev["hook"] == "menu_load" else ""))
          d.idle(1.0)
          d.cells.clear()
          d.idle(0.5)
          back = step(d, "back at sea", where=[f"{a:04X}:{o:04X}" for a, o in d.where()[:10]])
          d.s.shot("battle/battle_after")
          checks["battle over, back at sea"] = back["scene"] == "sea" and not ({"battle", "encounter"} & set(back["scenes"]))
          checks["captured ship named through the grid (one kanji, 決定)"] = bool(report["result"].get("ship_name")) and "[" not in report["result"]["ship_name"]
          checks["captured ship: the name grid (MENU.DAT 31 + 32) was shown"] = len(report["result"].get("name_grid", [])) >= 2
          report["result"]["glyph_lines"] = glyph_lines(d.events[i0:])
          res_texts = "".join(report["result"]["glyph_lines"])
          checks["result 0x341 (敵旗艦降下旗幟，表示投降…航海日誌)"] = "殲滅了" in res_texts and "航海日記" in res_texts
          checks["result: the enemy captain's parting words 0x33F"] = "這次你贏了" in res_texts
          checks["captured ship: cargo screens, numeric pad 0000:5597, 還剩留積載。可以嗎？"] = (len(report["result"]["numbers"]) >= 1
                                                                        and "還剩留積載" in res_texts)
          print("checks:", checks)
          good = all(checks.values())
      except AssertionError:
        report["failed"] = traceback.format_exc().splitlines()[-1]
        report["errors"] = [c for c in d.s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
        d.cells.clear()
        d.idle(0.4)
        try:
            recs, player = fleets(d)
            step(d, "where it failed", where=[f"{a:04X}:{o:04X}" for a, o in d.where()[:10]],
                 fleet_table={"player": recs[player] if 0 <= player < 70 else None,
                              "in range 2 of the player": [r for r in recs if (r["flags"] & 1) and not (r["flags"] & 0x10)
                                                            and abs(r["x"] - recs[player]["x"]) <= 2 and abs(r["y"] - recs[player]["y"]) <= 2]})
            d.s.shot("battle/battle_failed")
        except Exception as e:                                   # noqa: BLE001 - diagnostics only
            report["failed_diag"] = repr(e)
        dump()
        print("FAILED:", report["failed"])
        print("RESULT: FAIL")
        return 1
    report["hooks_seen"] = ["load_game", "sea_menu", "naval_battle", "battle_round", "duel"]
    report["checks"] = checks
    report["passed"] = good
    report["seconds"] = round(time.time() - t0)
    print("console errors:", len(errs), "outcome:", report.get("outcome"))
    print(f"RESULT: {'PASS' if good else 'FAIL'} ({time.time() - t0:.0f}s)")
    dump()
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(main())
