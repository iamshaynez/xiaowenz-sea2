#!/usr/bin/env python3
"""Stage the pristine DOS game files and the browser emulator into game/public/.

The dos_game/ directory is read-only (never modified). This copies the game into
game/public/dos-game/ with a manifest, and the js-dos emulator backends into
game/public/emulators/ so the kernel page can be served by Vite.
"""
import json
import os
import shutil
import sys

ROOT = "/Volumes/XW2TB/Development/xiaowenz-sea2"
SRC_GAME = os.path.join(ROOT, "dos_game/Uncharted.Waters.2/sea2")
DST_GAME = os.path.join(ROOT, "game/public/dos-game")
SRC_EMU = os.path.join(ROOT, "game/node_modules/js-dos/dist/emulators")
DST_EMU = os.path.join(ROOT, "game/public/emulators")
EMU_FILES = [
    "emulators.js",
    "wdosbox.js", "wdosbox.wasm",
    "wdosbox-x.js", "wdosbox-x.wasm",
    "wdosbox-x-dbg.js", "wdosbox-x-dbg.wasm",
    "wdosbox.js.symbols", "wdosbox-x.js.symbols",
]
# Player notes / icon are not part of the game.
SKIP_EXT = (".txt", ".ico", ".bat")


def main() -> int:
    os.makedirs(DST_GAME, exist_ok=True)
    names = []
    for n in sorted(os.listdir(SRC_GAME)):
        src = os.path.join(SRC_GAME, n)
        if not os.path.isfile(src) or n.lower().endswith(SKIP_EXT):
            continue
        shutil.copy2(src, os.path.join(DST_GAME, n))
        names.append(n)
    with open(os.path.join(DST_GAME, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(names, f, ensure_ascii=False, indent=1)
    print(f"staged {len(names)} game files -> {DST_GAME}")

    os.makedirs(DST_EMU, exist_ok=True)
    copied = 0
    for n in EMU_FILES:
        src_e = os.path.join(SRC_EMU, n)
        if os.path.isfile(src_e):
            shutil.copy2(src_e, os.path.join(DST_EMU, n))
            copied += 1
        else:
            print(f"note: optional emulator file not in js-dos dist, skipped: {n}")
    print(f"staged {copied} emulator files -> {DST_EMU}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
