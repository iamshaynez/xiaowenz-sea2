#!/usr/bin/env python3
"""Extract MVP NB3 scenes (shipyard, guild, duel) to 640x360 PNG + Water SDF masks."""
import os
import sys
import numpy as np
from PIL import Image

sys.path.insert(0, "/Volumes/XW2TB/Development/xiaowenz-sea2/tools/pixel_prep")
from prepare_plan_a_assets import median_downsample_640x360, make_water_mask

SCENES_OUT = "/Volumes/XW2TB/Development/xiaowenz-sea2/game/public/assets/scenes"
os.makedirs(SCENES_OUT, exist_ok=True)

RAW = {
    "shipyard": "/Users/xiaowenz/.gemini/antigravity/brain/39f52647-74a3-47ff-9177-de2b08b6c27b/shipyard_640x360_1797677904902.jpg",
    "guild": "/Users/xiaowenz/.gemini/antigravity/brain/39f52647-74a3-47ff-9177-de2b08b6c27b/guild_640x360_1797678003940.jpg",
    "duel": "/Users/xiaowenz/.gemini/antigravity/brain/39f52647-74a3-47ff-9177-de2b08b6c27b/galleon_duel_deck_640x360_1797678081274.jpg",
}

for name, path in RAW.items():
    if not os.path.exists(path):
        print(f"SKIP missing: {name}")
        continue
    px = median_downsample_640x360(path)
    out_p = os.path.join(SCENES_OUT, f"{name}_640x360.png")
    Image.fromarray(px).save(out_p)
    print(f"Extracted {out_p}")
    if name in ("shipyard", "duel"):
        wm = make_water_mask(px, "ocean")
        wm_p = os.path.join(SCENES_OUT, f"{name}_water_mask.png")
        Image.fromarray(wm).save(wm_p)
        print(f"  -> {wm_p} ({(wm[:,:,0]>128).mean()*100:.1f}% water)")
