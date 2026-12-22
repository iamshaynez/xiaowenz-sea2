#!/usr/bin/env python3
"""
Bit-exact KOEI-TW (1994 DOS Uncharted Waters 2 Traditional Chinese) -> Unicode codec.
Derived directly from MAIN.EXE (0x489c0 stroke table) + cross-verified against
SNR0..6.MES, MESSAGE.DAT, MENU.DAT, ITEM.MES, COLONY.DAT, NAME.TBL, and DATA1.LZW[15].
"""
import json
import os
import re
import struct

GAME_DIR = "/Volumes/XW2TB/Development/xiaowenz-sea2/dos_game/Uncharted.Waters.2/sea2"
BIG5_TRAILS = list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF))
TRAIL_VALS = (
    list(range(0x30, 0x3A))
    + list(range(0x41, 0x5B))
    + list(range(0x61, 0x7B))
    + list(range(0x80, 0xFE))
)
TRAIL_MAP = {v: i for i, v in enumerate(TRAIL_VALS)}
BASE_L1 = 0x92 * 188 + TRAIL_MAP[0xA0]

BIG5_L1 = [
    bytes([hi, lo]).decode("big5", errors="replace")
    for hi in range(0xA4, 0xC7)
    for lo in BIG5_TRAILS
    if not (hi == 0xC6 and lo > 0x7E)
]
BIG5_L2 = [
    bytes([hi, lo]).decode("big5", errors="replace")
    for hi in range(0xC9, 0xFA)
    for lo in BIG5_TRAILS
    if not (hi == 0xF9 and lo > 0xD5)
]

# Fullwidth punctuation & digits in KOEI-TW 0x81xx / 0x82xx
SYM_MAP = {
    (0x81, 0x30): "　",
    (0x81, 0x31): "，",
    (0x81, 0x32): "、",
    (0x81, 0x33): "；",
    (0x81, 0x34): "。",
    (0x81, 0x35): "・",
    (0x81, 0x47): "・",  # the duel screen (IKKI) separates the captains' names with 0x8147, not 0x8135
    (0x81, 0x36): "：",
    (0x81, 0x37): "：",
    (0x81, 0x38): "？",
    (0x81, 0x39): "！",
    (0x81, 0x42): "—",
    (0x81, 0x45): "…",
    (0x81, 0x54): "（",
    (0x81, 0x55): "）",
    (0x81, 0x62): "〔",
    (0x81, 0x63): "〕",
    (0x81, 0x66): "「",
    (0x81, 0x67): "」",
    (0x81, 0x76): "『",
    (0x81, 0x77): "』",
    (0x81, 0x87): "「",
    (0x81, 0x88): "」",
    (0x81, 0x8A): "『",
    (0x81, 0xB0): "～",
    (0x81, 0xE7): "％",
    (0x82, 0xAA): "Ⅰ",
    (0x82, 0xAB): "Ⅱ",
    (0x82, 0xAC): "Ⅲ",
}
for _i in range(10):
    SYM_MAP[(0x82, 0xA0 + _i)] = str(_i)
# Fullwidth ASCII uppercase/lowercase in 0x82c1..0x82fa
for _i in range(26):
    SYM_MAP[(0x82, 0xC1 + _i)] = chr(ord("A") + _i)
    SYM_MAP[(0x82, 0xE1 + _i)] = chr(ord("a") + _i)

# Special rare chars / Level-2 overrides found directly in DOS data files
EXACT_CODE_OVERRIDES = {
    (0xBF, 0x46): "拉",  # 錫拉庫扎 (Syracuse)
    (0xD7, 0xFB): "囔",  # 嘟嘟囔囔
    (0xD8, 0xC6): "裡",  # 我們這裡 / 在那裡
    (0xD3, 0x51): "蹭",  # 磨蹭
    (0xD1, 0xA5): "盔",  # 盔甲
}

# Verified piecewise shifts between KOEI-TW Level-1 index (0..5400) and CP950 Big5 Level-1 index
# Each tuple: (inclusive_start, inclusive_end, big5_delta)
L1_SHIFTS = [
    (1412, 1834, +1),   # 耄(1412)->耐(1413) ... 翅(1834)->翁(1835); 能(1853)=0
    (3712, 4114, -1),   # 銅(3714)->銀(3713) ... 緯(3971)->練(3970); 靠(4115)=0
    (4649, 4857, -1),   # 謄(4650)->謝(4649) ... 藍(4809)->薩(4808); 離(4859)=0
    (4949, 4955, -1),   # 繭(4950)->繫(4949)
    (4956, 4956, -2),   # 羶(4956)->羅(4954) (single-char swap in KOEI-TW 18-stroke block)
    (4957, 5046, -1),   # 蹼(4987)->贊(4986)
]


def _l1_to_char(k: int) -> str:
    delta = 0
    for lo, hi, d in L1_SHIFTS:
        if lo <= k <= hi:
            delta = d
            break
    bk = k + delta
    if 0 <= bk < len(BIG5_L1):
        return BIG5_L1[bk]
    return f"<{k}>"


def decode_koei_tw(buf: bytes, stop_at_null: bool = True) -> str:
    """Decode a KOEI-TW byte string into crisp Unicode Traditional Chinese."""
    out = []
    i = 0
    n = len(buf)
    while i < n:
        b = buf[i]
        if b == 0 and stop_at_null:
            break
        if b == 0x0A:
            out.append("\n")
            i += 1
            continue
        if b == 0x0D:
            i += 1
            continue
        if b < 0x80:
            if b >= 0x20:
                out.append(chr(b))
            i += 1
            continue
        if i + 1 < n and buf[i + 1] in TRAIL_MAP:
            lo = buf[i + 1]
            key = (b, lo)
            if key in EXACT_CODE_OVERRIDES:
                out.append(EXACT_CODE_OVERRIDES[key])
            elif key in SYM_MAP:
                out.append(SYM_MAP[key])
            elif b >= 0x92:
                k = b * 188 + TRAIL_MAP[lo] - BASE_L1
                if 0 <= k < len(BIG5_L1):
                    out.append(_l1_to_char(k))
                elif 0 <= k - len(BIG5_L1) < len(BIG5_L2):
                    out.append(BIG5_L2[k - len(BIG5_L1)])
                else:
                    out.append(f"[{b:02x}{lo:02x}]")
            else:
                out.append(f"[{b:02x}{lo:02x}]")
            i += 2
        else:
            i += 1
    return "".join(out)


def decode_mes_file(filename: str) -> list[str]:
    """Decode a KOEI .MES file (big-endian u32 offset table + null-terminated KOEI-TW strings)."""
    raw = open(os.path.join(GAME_DIR, filename), "rb").read()
    first = struct.unpack(">I", raw[:4])[0]
    count = first // 4
    offs = [struct.unpack(">I", raw[i * 4 : (i + 1) * 4])[0] for i in range(count)]
    strings = []
    for i, s in enumerate(offs):
        e = offs[i + 1] if i + 1 < count else len(raw)
        if s >= len(raw):
            strings.append("")
            continue
        strings.append(decode_koei_tw(raw[s:e]))
    return strings


def export_lookup_table():
    out_p = os.path.join(os.path.dirname(__file__), "koei_tw_table.json")
    data = {
        "base_l1": BASE_L1,
        "shifts": L1_SHIFTS,
        "symbols": {f"{h:02x}{l:02x}": v for (h, l), v in SYM_MAP.items()},
        "overrides": {f"{h:02x}{l:02x}": v for (h, l), v in EXACT_CODE_OVERRIDES.items()},
    }
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    return out_p


if __name__ == "__main__":
    import sys
    sys.path.insert(0, os.path.dirname(__file__))
    from extract_preview import unpack_ls11

    export_lookup_table()
    _, d1 = unpack_ls11("DATA1.LZW")
    d15 = d1[15]

    print("=== BENCHMARK CHECK: First 20 Ports ===")
    for i in range(20):
        print(f"  {i:2d}: {decode_koei_tw(d15[0x52b4 + i*22 : 0x52b4 + i*22 + 15])}")

    print("\n=== BENCHMARK CHECK: SNR1[0..15] (Joao) ===")
    s1 = decode_mes_file("SNR1.MES")
    for i in range(16):
        print(f"  [{i:2d}]: {s1[i]}")

    print("\n=== BENCHMARK CHECK: SNR2[0..5] (Catalina) ===")
    s2 = decode_mes_file("SNR2.MES")
    for i in range(6):
        print(f"  [{i:2d}]: {s2[i]}")

    print("\n=== BENCHMARK CHECK: SNR3..6[0..2] ===")
    for si, label in [(3, "Otto"), (4, "Ernst"), (5, "Pietro"), (6, "Ali")]:
        sm = decode_mes_file(f"SNR{si}.MES")
        print(f"  -- {label} (SNR{si}, {len(sm)} lines) --")
        for i in range(3):
            print(f"    [{i}]: {sm[i]}")

    print("\n=== BENCHMARK CHECK: ITEM.MES[0..4] ===")
    im = open(os.path.join(GAME_DIR, "ITEM.MES"), "rb").read()
    for i in range(5):
        print(f"  [{i}]: {decode_koei_tw(im[i*145:(i+1)*145]).strip()}")
