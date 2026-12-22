#!/usr/bin/env python3
"""Browser save persistence (game/kernel/saves.ts): a save written by the unmodified program survives a
reload of the kernel page and loads back to the same state.

    save_test.py [--slot N] [--headed]

Plays on the kernel page with the bridge (events from observe.ts) and with the page's own file sync
switched on (?save=1): Lisbon, new game with Joao, then the program's own save path. In port there is
no save behind any door: the command button (F4, '+' or the fourth button on the right edge, key
0x3D -> facility table entry 15 = sea_menu 1FD9:119E) shows record 46 with the first five items
disabled (委任/出航/靠港/登陸/隨身物), 功能 -> 1FD9:182D -> record 20 環境設定/儲存檔案/取出存檔/結束遊戲
-> 儲存檔案 -> title_flow(0) 0FEA:7042 -> save_game 0FEA:6E50: slot list (10 slots), 現在保存可以嗎？ -> 是.

Then: the emulator's KOUKAI2.DAT vs the copy the page kept in IndexedDB (byte-identical) and vs the
shipped file (exactly one slot block and one header differ; the header carries the date and the port);
the page is reloaded in the same browser context, the game booted again, 繼續航海進度 -> that slot ->
開始載入，可以嗎？ -> 是 (load_game 0FEA:6C9F), and the loaded state (date, money, position, hero,
port) is compared with the state at the moment of saving.
"""
from __future__ import annotations

import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from bridge_driver import BridgeDriver  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
ORIG = open(os.path.join(ROOT, "dos_game", "Uncharted.Waters.2/sea2/KOUKAI2.DAT"), "rb").read()
STATE = ("year_minus_1501", "month_minus_1", "day_minus_1", "time_slot", "money_lo", "money_hi", "hero_index",
         "port_index", "prev_port_index", "town_scroll_x", "town_scroll_y", "town_player_x", "town_player_y",
         "story_block", "story_record", "story_pos", "story_chapter_lo", "story_chapter_hi", "fame_a", "fame_b", "fame_c")
SLOT = 0x8074
FIRST_BLOCK = 1 + 15 * 10                                    # 0x97: ten 15-byte headers follow the first byte


def slot_block(k: int) -> slice:
    return slice(FIRST_BLOCK + k * SLOT, FIRST_BLOCK + (k + 1) * SLOT)


def changed_slots(a: bytes, b: bytes) -> list[int]:
    return [k for k in range(10) if a[slot_block(k)] != b[slot_block(k)]]


def changed_headers(a: bytes, b: bytes) -> list[int]:
    return [k for k in range(10) if a[1 + 15 * k: 1 + 15 * (k + 1)] != b[1 + 15 * k: 1 + 15 * (k + 1)]]


IDB = """async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('xiaowenz-sea2-kernel', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = await new Promise((res, rej) => { const q = db.transaction('files', 'readonly').objectStore('files').getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  db.close();
  return all.map(f => ({path: f.path, bytes: Array.from(f.contents)}));
}"""
FS = "async (p) => Array.from(new Uint8Array(await window.__DOS__.ci.fsReadFile(p)))"
IDB_ONE = """async (p) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('xiaowenz-sea2-kernel', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const got = await new Promise((res, rej) => { const q = db.transaction('files', 'readonly').objectStore('files').get(p); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  db.close(); return got && got.contents ? Array.from(new Uint8Array(got.contents)) : null; }"""


def diff_ranges(a: bytes, b: bytes) -> list[str]:
    """Where two files of the save format differ, named by what lives there (header n / slot n)."""
    out = []
    i, n = 0, min(len(a), len(b))
    while i < n:
        if a[i] != b[i]:
            j = i
            while j < n and a[j] != b[j]:
                j += 1
            k = (i - FIRST_BLOCK) // SLOT if i >= FIRST_BLOCK else -1
            out.append(f"{i:#x}-{j:#x} " + (f"header {i // 15 - 1}" if i < FIRST_BLOCK else f"slot {k}" + (" +buffer" if j > FIRST_BLOCK + (k + 1) * SLOT else "")))
            i = j
        i += 1
    return out


def menu_is(d, count: int, disabled: int | None = None) -> callable:
    def pred():
        st = d.state()
        return st["menu_count"] == count and (disabled is None or st["menu_disabled"] == disabled)
    return pred


def save_in_port(d, slot: int) -> None:
    """The program's save path from the town: command button -> 功能 -> 儲存檔案 -> slot -> 是."""
    assert d.wait_scene(d.town_free, 20.0), "the town is not waiting for input\n" + d.text()
    d.press("f4")                                             # 0x16 -> port_read_key -> 0x3D: the command button
    assert d.wait_scene(menu_is(d, 6, 0x1F), 10.0), "command menu did not open\n" + d.text()
    d.menu_select(5)                                          # 功能
    d.menu_key("enter")
    assert d.wait_scene(menu_is(d, 4), 10.0), "system menu did not open\n" + d.text()
    d.menu_select(1)                                          # 儲存檔案
    d.cells.clear()
    h0 = d.hits("save_game")
    d.menu_key("enter")
    assert d.wait_hook("save_game", start=h0, timeout=15.0), "save_game was not entered"
    assert d.wait_scene(menu_is(d, 10), 15.0), "slot list did not appear\n" + d.text()
    d.idle(0.8)
    list_text = d.text()
    d.menu_select(slot)
    d.cells.clear()
    d.idle(0.2)
    d.menu_key("enter")                                       # the slot
    assert d.wait_scene(menu_is(d, 2), 10.0), "no confirmation\n" + d.text()
    d.idle(0.5)
    ask = d.text()
    d.menu_key("enter")                                       # 現在保存可以嗎？ -> 是
    assert d.wait_scene(menu_is(d, 4), 15.0), "not back in the system menu after saving\n" + d.text()
    assert "現在保存可以嗎" in ask.replace(" ", ""), ask
    d.saved_list_text = list_text                              # type: ignore[attr-defined]
    for _ in range(4):                                        # back to the town: ESC closes both menus
        if d.wait_scene(d.town_free, 1.5):
            break
        d.press("esc")
        d.idle(0.6)
    assert d.town_free(), "menus did not close\n" + d.text()


def load_from_menu(d, slot: int) -> str:
    """After a fresh boot: 繼續航海進度 -> slot -> 開始載入，可以嗎？ -> 是."""
    h0 = d.hits("load_game")                                  # entered as soon as the slot list opens
    d.menu_select(0)                                          # 繼續航海進度
    d.cells.clear()
    d.menu_key("enter")
    assert d.wait_scene(menu_is(d, 10), 15.0), "slot list did not appear\n" + d.text()
    assert d.wait_hook("load_game", start=h0, timeout=5.0), "load_game was not entered"
    d.idle(0.5)
    list_text = d.text()
    d.menu_select(slot)
    d.cells.clear()
    d.menu_key("enter")
    assert d.wait_scene(menu_is(d, 2), 10.0), "no confirmation\n" + d.text()
    d.idle(0.6)                                               # the question box finishes opening (keys are flushed before)
    ask = d.text()
    d.menu_key("enter")                                       # 是
    ok = d.wait_scene(d.in_town, 60.0)
    d.idle(2.0)
    assert "開始載入" in ask.replace(" ", ""), ask
    return list_text


def main() -> int:
    args = sys.argv[1:]
    slot = int(args[args.index("--slot") + 1]) if "--slot" in args else 0
    headed = "--headed" in args
    report: dict = {}
    t0 = time.time()
    good = True
    with BridgeDriver(headed=headed, query="&save=1") as d:
        d.to_lisbon()
        d.idle(1.0)
        save_in_port(d, slot)
        d.idle(1.0)
        before = {k: v for k, v in d.state().items() if k in STATE}
        report["before"] = before
        print("saved in port through the program's own menus, menus closed, back in town; state:", before, flush=True)
        page = d.s.page
        # the page itself copies the file 2.5 s after the save_game hook (kernel.ts, saves.ts): wait for it
        # (the page copies at every change until the file has been stable: allow it a little time)
        t_sync = time.time()
        for _ in range(40):
            emu = bytes(page.evaluate(FS, "GAME/KOUKAI2.DAT"))
            kept = page.evaluate(IDB_ONE, "GAME/KOUKAI2.DAT")
            kept = bytes(kept) if kept else None
            if kept == emu and changed_slots(ORIG, emu):
                break
            page.wait_for_timeout(500)
        stored = {f["path"]: bytes(f["bytes"]) for f in page.evaluate(IDB)}
        same = kept == emu and stored.get("GAME/KOUKAI2.DAT") == emu
        print(f"the page kept the file {time.time() - t_sync:.1f}s after the save menu closed", flush=True)
        slots, headers = changed_slots(ORIG, emu), changed_headers(ORIG, emu)
        hdr = emu[1 + 15 * slot: 1 + 15 * (slot + 1)]         # 11 chars day/month/year, NUL, port, flag, 0
        if not same:
            print("emulator vs kept copy differ at:", diff_ranges(emu, kept or b""), "| kept vs shipped:", diff_ranges(ORIG, kept or b""), flush=True)
        print(f"emulator file {len(emu)} B (shipped {len(ORIG)} B); IndexedDB copies: " +
              ", ".join(f"{p} {len(b)} B" for p, b in stored.items()) + f"; identical to the emulator's: {same}")
        print(f"differs from the shipped file in slots {slots}, headers {headers}; header {slot}: date {hdr[:11].decode('ascii')!r} port {hdr[12]} flag {hdr[13]}", flush=True)
        report.update(emulator_file=len(emu), stored={p: len(b) for p, b in stored.items()}, identical=same,
                      slots=slots, headers=headers, header=list(hdr), saved_list=d.saved_list_text)
        hdr_date = hdr[:11].decode("ascii").replace(" ", "")
        # the list shown while saving is what is on disk at that moment: the shipped header of the slot
        old_hdr = ORIG[1 + 15 * slot: 1 + 15 * (slot + 1)]
        shown = old_hdr[:11].decode("ascii").replace(" ", "") in d.saved_list_text.replace(" ", "")
        print("slot list shown when saving (the file before the save):", [l.strip() for l in d.saved_list_text.split("\n") if l[3:].strip()][:12], flush=True)
        good &= same and slots == [slot] and headers == [slot] and shown
        # the page is reloaded like a player would; the emulator starts again with the kept file
        d.reload()
        d.boot_password()
        emu2 = bytes(page.evaluate(FS, "GAME/KOUKAI2.DAT"))
        print("after the reload the emulator booted with the kept file:", emu2 == emu, flush=True)
        good &= emu2 == emu
        list_text = load_from_menu(d, slot)
        after = {k: v for k, v in d.state().items() if k in STATE}
        report["after"] = after
        report["load_list"] = list_text
        print("state after load :", after)
        listed = hdr_date in list_text.replace(" ", "")
        errs = [c for c in d.s.console if c.startswith("[pageerror]") or c.startswith("[error]")]
        report["errors"] = errs
        # DG[0xCAF] is the program's own "how the scene was entered" marker, not part of what the
        # player sees: the save menu sets it to 0x82 (1FD9:189F) and the running game keeps that until
        # the next scene entry; a load starts with scene_dispatch, where port_scene_enter consumes it
        # (0x82 = not "from the sea", so the saved position is kept) and sets it to the current port.
        marker_ok = before.get("prev_port_index") == 0x82 and after.get("prev_port_index") == after.get("port_index")
        rest = lambda st: {k: v for k, v in st.items() if k != "prev_port_index"}  # noqa: E731
        good &= rest(before) == rest(after) and marker_ok and listed and not errs
        if not marker_ok:
            print("scene-entry marker unexpected:", before.get("prev_port_index"), after.get("prev_port_index"))
        print(f"slot list shown when loading: saved header listed: {listed}; console errors: {len(errs)} {errs[:2]}")
    report["checks"] = {"kept copy identical": same, "one slot": slots == [slot], "one header": headers == [slot], "list before saving shows the shipped header": shown,
                        "booted with the kept file": emu2 == emu, "state restored": rest(before) == rest(after), "scene-entry marker": marker_ok,
                        "header listed when loading": listed, "no console errors": not errs}
    print("checks:", report["checks"])
    print(f"RESULT: {'PASS' if good else 'FAIL'} ({time.time() - t0:.0f}s)")
    out = os.path.join(ROOT, "out", "dos_ref", "traces", "save_test.json")
    json.dump(report, open(out, "w", encoding="utf-8"), indent=1, default=str, ensure_ascii=False)
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(main())
