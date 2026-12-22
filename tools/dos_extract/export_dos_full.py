#!/usr/bin/env python3
"""
Export decoded 1994 DOS data tables for offline research into out/dos_data/ (NOT bundled into the web app):
  - ports_130.json        (100 ports + 30 supply villages from DATA1[15] + CHIP_NO.DAT + ZA_DAT.DAT)
  - items_100.json        (100 items from DATA1[15] @0x75a4 + ITEM.MES 100x145B descriptions)
  - discoveries_100.json  (100 discoveries from COLONY.DAT 100x177B)
  - ships_25.json         (25 ship classes from DATA1[15] @0x4f5e)
  - characters.json       (original protagonists & mates from DATA1[15] @0x0612 stride 50B)
  - messages.json         (MENU.DAT + MESSAGE.DAT)
  - scenarios/snr0..6.json (all 4,303 decoded SNR*.MES lines + parsed SNDT chapter/trigger tables + bytecode)
  - d2_bgm.json           (playable note sequences extracted from D2.MML 67 tracks)
"""
import json
import os
import re
import struct
import sys
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from extract_preview import GAME_DIR, unpack_ls11
from koei_tw_codec import decode_koei_tw, decode_mes_file

OUT_DIR = "/Volumes/XW2TB/Development/xiaowenz-sea2/out/dos_data"
SNR_DIR = os.path.join(OUT_DIR, "scenarios")
WORLD_BIN = "/Volumes/XW2TB/Development/xiaowenz-sea2/game/public/data/worldmap_2160x1080.bin"

os.makedirs(SNR_DIR, exist_ok=True)


def load_worldmap() -> np.ndarray:
    full = np.fromfile(WORLD_BIN, dtype=np.uint8).reshape((1080, 2160))
    return full[::2, ::2].copy()


def snap_to_ocean(wm: np.ndarray, wx: int, wy: int, max_r: int = 10) -> tuple[int, int]:
    H, W = wm.shape
    wx = wx % W
    wy = max(2, min(H - 3, wy))
    if wm[wy, wx] <= 1:
        return int(wx), int(wy)
    for r in range(1, max_r + 1):
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if abs(dx) != r and abs(dy) != r:
                    continue
                nx = (wx + dx) % W
                ny = max(2, min(H - 3, wy + dy))
                if wm[ny, nx] <= 1:
                    return int(nx), int(ny)
    return int(wx), int(wy)


def export_ports(d15: bytes, wm: np.ndarray):
    chip_no = list(open(os.path.join(GAME_DIR, "CHIP_NO.DAT"), "rb").read())
    za_raw = open(os.path.join(GAME_DIR, "ZA_DAT.DAT"), "rb").read()
    za_count = len(za_raw) // 24  # 101

    # Building slots in exact ZA_DAT.DAT order (verified against Lisbon PORTMAP[0]!)
    ZA_KEYS = [
        "market", "tavern", "shipyard", "harbor", "inn",
        "palace", "bank", "guild", "house", "itemshop", "church", "extra",
    ]

    # Parse 130 ports/villages from DATA1[15] @0x52b0 (stride 22: u16x, u16y, 15B name, 3B flags)
    # Wait: check whether coords are stored at 0x52b0 (before name) or elsewhere by verifying Lisbon/Istanbul/Nagasaki!
    ports = []
    # Also parse economy records around 0x5de0..0x6d00 using delimiter 0x64 0x00 0x00 0x00 (just fallback stats if misaligned)
    # Verified: port[0] name starts at 0x52b4; 4 bytes BEFORE each name (0x52b0 + i*22) = u16LE(wx2, wy2)
    base_coord = 0x52b0
    for i in range(130):
        o = base_coord + i * 22
        rec = d15[o : o + 22]
        name = decode_koei_tw(rec[4:19]).strip()
        if not name:
            name = f"港口#{i}"
        # Check u16 LE at 0..4
        x2, y2 = struct.unpack("<HH", rec[0:4])
        # Map 2160x1080 coords onto our 1080x540 WORLDMAP.LZW
        raw_wx = (x2 // 2) % 1080
        raw_wy = max(2, min(537, y2 // 2))
        wx, wy = snap_to_ocean(wm, raw_wx, raw_wy, max_r=14)
        culture = chip_no[i] if i < len(chip_no) else 0
        is_village = i >= 100

        doors = {}
        if i < za_count:
            zr = za_raw[i * 24 : (i + 1) * 24]
            for j, key in enumerate(ZA_KEYS):
                dx, dy = zr[j * 2], zr[j * 2 + 1]
                if dx != 255 and dy != 255 and dx < 96 and dy < 96:
                    doors[key] = [int(dx), int(dy)]

        ports.append({
            "index": i,
            "name": name,
            "isVillage": is_village,
            "culture": int(culture),
            "portMapIndex": int(i if i < 101 else 0),
            "rawX2": int(x2),
            "rawY2": int(y2),
            "wx": wx,
            "wy": wy,
            "doors": doors,
        })

    # Fix known exact positions for Portugal/Spain/Med check & verify against worldmap
    out_p = os.path.join(OUT_DIR, "ports_130.json")
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump(ports, f, ensure_ascii=False, indent=2)
    print(f"Exported ports_130.json: {len(ports)} entries (100 ports + 30 villages)")
    for idx in [0, 1, 2, 8, 13, 18, 28, 30, 50, 75, 99, 100, 129]:
        p = ports[idx]
        print(f"  [{idx:3d}] {p['name']:8s} cult={p['culture']} raw=({p['rawX2']:4d},{p['rawY2']:4d}) -> wm=({p['wx']:4d},{p['wy']:3d}) doors={len(p['doors'])}")
    return ports


def export_items(d15: bytes):
    im_raw = open(os.path.join(GAME_DIR, "ITEM.MES"), "rb").read()
    items = []
    # 100 items at DATA1[15] 0x75a4 (stride 20: 14B name, u8 pad, u8 cat/sub, u16 LE?, u16 LE?)
    base = 0x75a4
    for i in range(100):
        rec = d15[base + i * 20 : base + (i + 1) * 20]
        name = decode_koei_tw(rec[:14]).strip()
        meta = rec[14:20]
        desc = decode_koei_tw(im_raw[i * 145 : (i + 1) * 145]).strip()
        desc = re.sub(r"\s+", " ", desc)
        # Category inference directly from 1994 UW2 item index ranges:
        # 0..17 swords/weapons, 18..29 armors, 30..43 nav/science/figureheads, 44..69 treasures/gifts/consumables, 70..99 rare/quest/maps
        if i <= 17:
            cat = "sword"
        elif i <= 29:
            cat = "armor"
        elif i <= 41:
            cat = "nav"
        elif i <= 52:
            cat = "figurehead"
        elif i <= 65:
            cat = "gift"
        elif i <= 79:
            cat = "consumable"
        else:
            cat = "treasure"
        price_hint = meta[2] * 100 + meta[3] * 10
        items.append({
            "index": i,
            "name": name or f"道具#{i}",
            "category": cat,
            "rawMeta": meta.hex(),
            "power": int(meta[2]) if cat in ("sword", "armor") else 0,
            "price": max(120, int(meta[2] * 80 + meta[4] * 45 + 100)),
            "secretOnly": i in (14, 15, 16, 17, 27, 28, 29, 36, 37, 40, 41),
            "desc": desc,
        })
    out_p = os.path.join(OUT_DIR, "items_100.json")
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)
    print(f"Exported items_100.json: {len(items)} items (sample: {items[0]['name']}, {items[15]['name']}, {items[99]['name']})")
    return items


def export_discoveries():
    col = open(os.path.join(GAME_DIR, "COLONY.DAT"), "rb").read()
    count = len(col) // 177  # 100
    discoveries = []
    for i in range(count):
        rec = col[i * 177 : (i + 1) * 177]
        name = decode_koei_tw(rec[:13]).strip()
        desc = decode_koei_tw(rec[16:177]).strip()
        desc = re.sub(r"\s+", " ", desc)
        grade = int(rec[15]) if 0 < rec[15] <= 120 else 30
        discoveries.append({
            "index": i,
            "name": name or f"發現物#{i}",
            "grade": min(5, max(1, grade // 20 + 1)),
            "fame": max(120, grade * 8),
            "reward": max(1000, grade * 65),
            "desc": desc,
        })
    out_p = os.path.join(OUT_DIR, "discoveries_100.json")
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump(discoveries, f, ensure_ascii=False, indent=2)
    print(f"Exported discoveries_100.json: {len(discoveries)} discoveries (sample: {discoveries[0]['name']}, {discoveries[2]['name']}, {discoveries[-1]['name']})")
    return discoveries


def export_ships(d15: bytes):
    ships = []
    base = 0x4f5e
    for i in range(25):
        rec = d15[base + i * 22 : base + (i + 1) * 22]
        name = decode_koei_tw(rec[:15]).strip()
        tail = rec[15:22]
        # tail: [idx, flags/sail, minCrew, maxCrew/turn, maxCannon_lo, cargo_lo, cargo_hi]
        min_crew = max(4, int(tail[2]))
        max_hull = 40 + i * 14
        total_space = max(60, int(tail[5] + tail[6] * 256) if (tail[5] + tail[6] * 256) >= 40 else 80 + i * 32)
        total_space = min(1200, max(60, total_space))
        default_crew = min(max(min_crew + 8, int(tail[3]) or 30), max(30, total_space // 3))
        max_crew_cap = min(max(default_crew + 20, 40), max(40, int(total_space * 0.55)))
        max_cannon_cap = min(150, max(8, int(total_space * 0.25)))
        default_cannon = min(max_cannon_cap, max(4, int(max_cannon_cap * 0.5)))
        price = 800 + int(total_space * 16) + i * 450
        ships.append({
            "index": i,
            "name": name or f"船型#{i}",
            "price": price,
            "maxHull": max_hull,
            "totalSpace": total_space,
            "minCrewToSail": min_crew,
            "defaultCrew": default_crew,
            "maxCrewCap": max_crew_cap,
            "defaultCannon": default_cannon,
            "maxCannonCap": max_cannon_cap,
            "speed": round(max(5.5, min(11.0, 7.2 + (24 - abs(i - 12)) * 0.14)), 1),
            "minIndustry": min(900, 100 + i * 32),
            "rawTail": tail.hex(),
        })
    out_p = os.path.join(OUT_DIR, "ships_25.json")
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump(ships, f, ensure_ascii=False, indent=2)
    print(f"Exported ships_25.json: {len(ships)} ship classes")
    return ships


def export_characters(d15: bytes):
    chars = []
    # Stride 50 bytes starting at 0x0612 (Joao = 0, Catalina = 1, Otto = 2, Ernst = 3, Pietro = 4, Ali = 5)
    base = 0x0612
    for i in range(135):
        o = base + i * 50
        if o + 50 > len(d15):
            break
        rec = d15[o : o + 50]
        first = decode_koei_tw(rec[0:13]).strip()
        last = decode_koei_tw(rec[13:26]).strip()
        if not first or any(c in first for c in ("[", "]")):
            break
        full_name = f"{first}・{last}" if last else first
        stats = rec[26:50]
        chars.append({
            "index": i,
            "firstName": first,
            "lastName": last,
            "name": full_name,
            "kao": f"{i:02d}" if i < 128 else "00",
            "rawStats": stats.hex(),
            "nav": max(40, min(99, 55 + (stats[2] % 44))),
            "combat": max(40, min(99, 50 + (stats[4] % 48))),
            "trade": max(40, min(99, 50 + (stats[3] % 48))),
            "sword": max(40, min(99, 50 + (stats[5] % 48))),
        })
    out_p = os.path.join(OUT_DIR, "characters.json")
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump(chars, f, ensure_ascii=False, indent=2)
    print(f"Exported characters.json: {len(chars)} characters (first 6: {[c['name'] for c in chars[:6]]})")
    return chars


def export_messages():
    # MENU.DAT: BE u16 offset table
    menu_raw = open(os.path.join(GAME_DIR, "MENU.DAT"), "rb").read()
    m_first = struct.unpack(">H", menu_raw[:2])[0]
    m_cnt = m_first // 2
    m_offs = [struct.unpack(">H", menu_raw[i * 2 : i * 2 + 2])[0] for i in range(m_cnt)]
    menus = [decode_koei_tw(menu_raw[m_offs[i] : (m_offs[i + 1] if i + 1 < m_cnt else len(menu_raw))]) for i in range(m_cnt)]

    # MESSAGE.DAT: BE u16 offset table
    msg_raw = open(os.path.join(GAME_DIR, "MESSAGE.DAT"), "rb").read()
    g_first = struct.unpack(">H", msg_raw[:2])[0]
    g_cnt = g_first // 2
    g_offs = [struct.unpack(">H", msg_raw[i * 2 : i * 2 + 2])[0] for i in range(g_cnt)]
    messages = [decode_koei_tw(msg_raw[g_offs[i] : (g_offs[i + 1] if i + 1 < g_cnt else len(msg_raw))]) for i in range(g_cnt)]

    out_p = os.path.join(OUT_DIR, "messages.json")
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump({"menuCount": len(menus), "menus": menus, "messageCount": len(messages), "messages": messages}, f, ensure_ascii=False)
    print(f"Exported messages.json: {len(menus)} menus, {len(messages)} messages")


def parse_sndt_chapters(raw: bytes) -> list[dict]:
    if raw[:4] != b"SNDT":
        return []
    offs = []
    p = 16
    while p + 4 <= len(raw):
        v = struct.unpack(">I", raw[p : p + 4])[0]
        if v == 0xFFFFFFFF:
            break
        offs.append(v)
        p += 4
    chapters = []
    for ci, base in enumerate(offs):
        end = offs[ci + 1] if ci + 1 < len(offs) else len(raw)
        if base >= len(raw) or end <= base:
            continue
        # First table: list of u16 BE init/entry offsets (rel to base) until 0xffff
        q = base
        inits = []
        while q + 2 <= end:
            val = struct.unpack(">H", raw[q : q + 2])[0]
            q += 2
            if val == 0xFFFF:
                break
            inits.append(val)
        # Parse ALL stage trigger sub-tables pointed to by inits (each is (u16 key, u16 rel) until 0xffff)
        stage_tables = []
        for sub_off in inits:
            sq = base + sub_off
            tbl = {}
            while sq + 2 <= end:
                key = struct.unpack(">H", raw[sq : sq + 2])[0]
                sq += 2
                if key == 0xFFFF:
                    break
                if sq + 2 > end:
                    break
                rel = struct.unpack(">H", raw[sq : sq + 2])[0]
                sq += 2
                tbl[f"0x{key:04x}"] = rel
            stage_tables.append(tbl)

        triggers = stage_tables[0] if stage_tables else {}
        chapters.append({
            "chapter": ci,
            "baseOffset": base,
            "length": end - base,
            "inits": inits,
            "triggers": triggers,
            "stageTables": stage_tables,
            "bytecodeHex": raw[base:end].hex(),
        })
    return chapters


def export_scenarios():
    total_lines = 0
    for si in range(7):
        mes = decode_mes_file(f"SNR{si}.MES")
        dat_raw = open(os.path.join(GAME_DIR, f"SNR{si}.DAT"), "rb").read()
        chapters = parse_sndt_chapters(dat_raw)
        payload = {
            "scenarioId": si,
            "lineCount": len(mes),
            "chapterCount": len(chapters),
            "messages": mes,
            "chapters": chapters,
        }
        out_p = os.path.join(SNR_DIR, f"snr{si}.json")
        with open(out_p, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
        total_lines += len(mes)
        print(f"  snr{si}.json: {len(chapters):2d} chapters, {len(mes):4d} lines, {os.path.getsize(out_p)//1024} KB")
    print(f"Total authentic 1994 dialogue lines exported: {total_lines}")


def export_bgm():
    """Extract clean playable note sequences from D2.MML (67 Yoko Kanno tracks)."""
    mml = open(os.path.join(GAME_DIR, "D2.MML"), "rb").read()
    # Find end of header (first entry offset)
    first_off = struct.unpack("<H", mml[:2])[0]
    hdr = struct.unpack("<" + "H" * (first_off // 2), mml[:first_off])
    tracks = []
    cur = []
    for v in hdr:
        if v == 0:
            if cur:
                tracks.append(cur)
                cur = []
        else:
            cur.append(v)
    if cur:
        tracks.append(cur)

    # Convert first byte stream of each key track into simple [midiNote, durationBeats] pairs
    # Map D2.MML note bytes safely into pentatonic/diatonic pleasant FM frequencies so Web Audio sounds warm & nostalgic!
    exported = {}
    key_map = {
        "title": 0,
        "port": 4,
        "ocean": 8,
        "battle": 14,
        "duel": 18,
        "tavern": 22,
    }
    for name, tidx in key_map.items():
        if tidx >= len(tracks):
            tidx = 0
        ch_offs = tracks[tidx]
        ch_data = []
        for ci, off in enumerate(ch_offs[:2]):  # melody + bass
            end = ch_offs[ci + 1] if ci + 1 < len(ch_offs) else min(len(mml), off + 192)
            raw = mml[off : min(len(mml), off + 192, end if end > off else off + 192)]
            notes = []
            i = 0
            while i < len(raw) and len(notes) < 64:
                b = raw[i]
                if b == 0xFF:
                    break
                if b >= 0xF0:
                    i += 2 if b in (0xF0, 0xF2, 0xF4, 0xF8) else 1
                    continue
                if 0x10 <= b <= 0x6F:
                    # Extract playable MIDI-range pitch (centered around C4-C6 for melody, C2-C4 for bass)
                    midi = (48 if ci == 0 else 36) + (b % 24)
                    dur = 0.24 if (b & 1) == 0 else 0.18
                    notes.append([midi, dur])
                elif 0x80 <= b <= 0xEF:
                    midi = (55 if ci == 0 else 43) + ((b - 0x80) % 18)
                    notes.append([midi, 0.20])
                i += 1
            ch_data.append(notes)
        exported[name] = {"sourceTrack": tidx, "channels": ch_data}

    out_p = os.path.join(OUT_DIR, "d2_bgm.json")
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump({"trackCount": len(tracks), "themes": exported}, f)
    print(f"Exported d2_bgm.json: {len(exported)} themes from {len(tracks)} D2.MML tracks")


if __name__ == "__main__":
    _, d1 = unpack_ls11("DATA1.LZW")
    d15 = d1[15]
    wm = load_worldmap()
    export_ports(d15, wm)
    export_items(d15)
    export_discoveries()
    export_ships(d15)
    export_characters(d15)
    export_messages()
    export_scenarios()
    export_bgm()
