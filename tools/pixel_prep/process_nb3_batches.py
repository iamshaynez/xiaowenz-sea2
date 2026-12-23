#!/usr/bin/env python3
"""Post-process the already-generated NB3 batches in out/nb3_raw (b0, b1, b2) WITHOUT calling NB3.

What it handles for you (deterministically, never touches original masters in out/nb3_raw):
  1. Center-crops the 33 town panoramas (1376x768, ratio 1.7917) to exact 16:9 (1365x768, ratio 1.7773)
     into out/nb3_masters/town_cropped/<key>.png (originals untouched).
  2. Duel 2x2 sheet orientation fix: flips EACH quadrant horizontally IN PLACE (positions never swap!)
     so all 4 poses face screen-left like existing duel_e_slash, then writes
     out/nb3_masters/duel_e_poses_2x2_mirrored.png (on a pure #FF00FF canvas).
  3. Writes combined manifest + wiring tables (exact OIL_CATALOG town entries, TOWN_CITY_OVERRIDES
     with all 24 entries (7 existing + 17 new), and TOWN_HOTSPOTS_BY_BACKDROP skeleton) to out/nb3_masters/.
  4. Unless --dry-run: runs prepare_renaissance_assets.py on the combined manifest (depth/normal via local
     Depth-Anything + 2x2 chroma-key slicing), then backs up all generated source PNGs to
     out/nb3_masters/processed_png_backup/ BEFORE any webp step.
  5. WebP conversion is opt-in via --convert-webp (runs optimize_renaissance_webp.py which deletes source
     PNGs from public assets after verifying backups exist).

Usage:
  python3 tools/pixel_prep/process_nb3_batches.py --dry-run      # safe check + write wiring tables only
  python3 tools/pixel_prep/process_nb3_batches.py                # process PNGs + backup masters, keep PNGs
  python3 tools/pixel_prep/process_nb3_batches.py --convert-webp # also convert new PNGs to WebP & remove source PNGs
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from PIL import Image, ImageOps

ROOT = os.environ.get("UW2_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
RAW_DIR = os.path.join(ROOT, "out", "nb3_raw")
MASTER_DIR = os.path.join(ROOT, "out", "nb3_masters")
PUBLIC_REN = os.path.join(ROOT, "game", "public", "assets", "renaissance")

# Exact portIndex mapping verified against official loaded port_name_record (port 1=塞維爾, 33=阿母斯特丹, 8=熱那亞, ...)
NEW_CITY_PORT_MAP = {
    1: "city_seville",
    33: "city_amsterdam",
    8: "city_genoa",
    3: "city_barcelona",
    7: "city_marseille",
    10: "city_naples",
    35: "city_hamburg",
    32: "city_antwerp",
    16: "city_athens",
    72: "city_aden",
    76: "city_basra",
    85: "city_goa",
    86: "city_malacca",
    94: "city_quanzhou",
    95: "city_macau",
    44: "city_havana",
    48: "city_santodomingo",
}

# Include existing 7 city overrides so wiring_tables.json gives the complete 24-entry TOWN_CITY_OVERRIDES map
EXISTING_CITY_PORT_MAP = {
    0: "lisbon",
    2: "city_istanbul",
    13: "city_venice",
    18: "city_alexandria",
    29: "city_london",
    82: "city_kochi",
    99: "city_nagasaki",
}

EXPECTED_B2_KEYS = [
    "supply_village_west", "supply_village_arid", "supply_village_east", "supply_village_newworld",
    "region_0_med_a", "region_0_north",
    "region_1_mideast_a", "region_1_mideast_b",
    "region_2_africa_a", "region_2_africa_b",
    "region_3_india_a", "region_3_india_b",
    "region_4_seasia_a", "region_5_eastasia_a",
    "region_6_newworld_a", "region_6_newworld_b",
]


def collect_town_sources() -> dict[str, str]:
    """Collect town key -> raw PNG path from manifests, verifying manifest and disk agree."""
    out: dict[str, str] = {}
    for batch in ("b0", "b1", "b2"):
        mf = os.path.join(RAW_DIR, batch, f"manifest_{batch}.json")
        if not os.path.exists(mf):
            raise SystemExit(f"Missing batch manifest: {mf}")
        m = json.load(open(mf, encoding="utf-8"))
        for key, src in m.get("towns", {}).items():
            if not os.path.exists(src):
                # fall back to local batch dir by filename in case of cross-machine absolute path drift
                alt = os.path.join(RAW_DIR, batch, os.path.basename(src))
                if os.path.exists(alt):
                    src = alt
                else:
                    raise SystemExit(f"Missing raw town PNG for key {key}: {src}")
            out[key] = os.path.abspath(src)
    # Verify disk b1/b2/b0 towns don't have unmanifested town images
    for batch in ("b0", "b1", "b2"):
        bdir = os.path.join(RAW_DIR, batch)
        for fn in os.listdir(bdir):
            if fn.startswith("city_") or fn.startswith("region_") or fn.startswith("supply_village_"):
                if fn.endswith(".png"):
                    stem = fn[:-4]
                    if stem not in out:
                        raise SystemExit(f"Raw town PNG on disk but missing from manifest: {bdir}/{fn}")
    # Verify expected exact key sets
    for pid, k in NEW_CITY_PORT_MAP.items():
        if k not in out:
            raise SystemExit(f"Expected new city key {k} (port {pid}) missing from b0/b1 manifests")
    b01_keys = set()
    for batch in ("b0", "b1"):
        m = json.load(open(os.path.join(RAW_DIR, batch, f"manifest_{batch}.json"), encoding="utf-8"))
        b01_keys |= set(m.get("towns", {}).keys())
    if b01_keys != set(NEW_CITY_PORT_MAP.values()):
        raise SystemExit(f"b0+b1 manifest city keys != NEW_CITY_PORT_MAP values: diff={b01_keys ^ set(NEW_CITY_PORT_MAP.values())}")
    for k in EXPECTED_B2_KEYS:
        if k not in out:
            raise SystemExit(f"Expected b2 key {k} missing from manifest")
    return out


def write_wiring_tables(town_sources: dict[str, str]) -> dict:
    all_new_keys = sorted(town_sources.keys())
    oil_town_entries = {
        k: {"basePath": f"../assets/renaissance/towns/{k}", "mode": "town"} for k in all_new_keys
    }
    overrides = dict(EXISTING_CITY_PORT_MAP)
    overrides.update(NEW_CITY_PORT_MAP)
    assert len(overrides) == 24, len(overrides)
    # Default hotspot values copied from current uiOverlay TOWN_HOTSPOTS for per-backdrop tuning
    default_spots = {
        3: {"leftPct": 24, "topPct": 72, "label": "港灣碼頭"},
        0: {"leftPct": 57, "topPct": 62, "label": "市集交易所"},
        1: {"leftPct": 69, "topPct": 44, "label": "海員酒館"},
        6: {"leftPct": 41, "topPct": 46, "label": "航海事務所"},
        8: {"leftPct": 80, "topPct": 49, "label": "銀行"},
        10: {"leftPct": 22, "topPct": 25, "label": "教會"},
        4: {"leftPct": 58, "topPct": 35, "label": "旅店"},
        2: {"leftPct": 11, "topPct": 57, "label": "造船廠"},
        5: {"leftPct": 69, "topPct": 20, "label": "皇宮"},
        9: {"leftPct": 84, "topPct": 68, "label": "商店"},
        7: {"leftPct": 48, "topPct": 28, "label": "民宅"},
        11: {"leftPct": 36, "topPct": 30, "label": "占卜師"},
    }
    tables = {
        "oilCatalogNewTownEntries": oil_town_entries,
        "townCityOverrides24": {str(k): v for k, v in sorted(overrides.items())},
        "townHotspotsByBackdropSkeleton": {k: default_spots for k in all_new_keys},
        "expectedCountsAfterWiring": {
            "newTownKeys": len(all_new_keys),
            "newDuelPoses": 4,
            "oilCatalogBundles": 34 + len(all_new_keys),
            "townsWebpFiles": (13 + len(all_new_keys)) * 3,
            "totalRenaissanceWebpFiles": 302 + len(all_new_keys) * 3 + 4,
            "townCityOverridesEntries": len(overrides),
        },
    }
    os.makedirs(MASTER_DIR, exist_ok=True)
    wp = os.path.join(MASTER_DIR, "wiring_tables.json")
    json.dump(tables, open(wp, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    return tables


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="validate inputs and write wiring tables only (no image processing)")
    ap.add_argument("--convert-webp", action="store_true", help="also run optimize_renaissance_webp.py (deletes source PNGs after backup)")
    args = ap.parse_args()

    town_sources = collect_town_sources()
    tables = write_wiring_tables(town_sources)
    duel_src = os.path.join(RAW_DIR, "b0", "duel_e_poses_2x2.png")
    if not os.path.exists(duel_src):
        raise SystemExit(f"Missing duel raw sheet: {duel_src}")

    # Validate input image formats/sizes
    ratios = set()
    for k, p in town_sources.items():
        with Image.open(p) as im:
            if im.width != 1376 or im.height != 768:
                raise SystemExit(f"Unexpected town size for {k}: {im.size}")
            ratios.add(round(im.width / im.height, 4))
    with Image.open(duel_src) as dim:
        if dim.width % 2 != 0 or dim.height % 2 != 0:
            raise SystemExit(f"Duel sheet not even 2x2: {dim.size}")
        duel_size = dim.size

    print(f"Dry-run input checks OK: {len(town_sources)} town PNGs (ratio set {ratios}), 1 duel 2x2 sheet {duel_size}")
    print("Expected wiring counts:", json.dumps(tables["expectedCountsAfterWiring"]))
    if args.dry_run:
        print(f"Wrote wiring tables to {os.path.join(MASTER_DIR, 'wiring_tables.json')} (--dry-run: nothing written to public assets)")
        return

    # 1. Center-crop towns to exact 16:9 width 1365 (from 1376x768, crop 5px left + 6px right) without touching raw masters
    crop_dir = os.path.join(MASTER_DIR, "town_cropped")
    os.makedirs(crop_dir, exist_ok=True)
    manifest: dict = {"towns": {}, "sheets_2x2": []}
    for k, src in sorted(town_sources.items()):
        im = Image.open(src).convert("RGB")
        left = (im.width - 1365) // 2  # 5 for 1376 (5 left, 6 right -> width 1365)
        cropped = im.crop((left, 0, left + 1365, im.height))
        dst = os.path.join(crop_dir, f"{k}.png")
        cropped.save(dst)
        manifest["towns"][k] = dst

    # 2. Duel 2x2: mirror EACH quadrant in place (do NOT mirror whole image, which would swap TL<->TR and BL<->BR!)
    with Image.open(duel_src).convert("RGB") as raw_im:
        w, h = raw_im.size
        hw, hh = w // 2, h // 2
        canvas = Image.new("RGB", (w, h), (255, 0, 255))
        for r in range(2):
            for c in range(2):
                cell = raw_im.crop((c * hw, r * hh, (c + 1) * hw, (r + 1) * hh))
                cell_m = ImageOps.mirror(cell)
                canvas.paste(cell_m, (c * hw, r * hh))
        duel_mirror = os.path.join(MASTER_DIR, "duel_e_poses_2x2_mirrored.png")
        canvas.save(duel_mirror)

    manifest["sheets_2x2"].append({
        "src": duel_mirror,
        "subdir": "duel",
        "names": ["duel_e_thrust.png", "duel_e_heavy.png", "duel_e_dodge.png", "duel_e_down.png"],
        "max_side": 512,
    })
    mf_out = os.path.join(MASTER_DIR, "manifest_all_b0_b2.json")
    json.dump(manifest, open(mf_out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(f"Wrote combined manifest: {mf_out} (33 cropped towns + mirrored duel sheet)")

    # 3. Run prepare_renaissance_assets.py in a subprocess (clean memory release after Depth-Anything)
    env = dict(os.environ)
    env["UW2_ROOT"] = ROOT
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "pixel_prep", "prepare_renaissance_assets.py"), mf_out],
                   cwd=ROOT, env=env, check=True)

    # 3b. Clean stray disconnected fragments in duel cutouts (neighbor blade tips crossing quadrant border)
    #     and apply gentle warm-coat tone match to match existing duel_e_slash/idle
    import numpy as np
    from scipy import ndimage

    def _coat_mean(arr: np.ndarray) -> np.ndarray:
        m = arr[:, :, 3] > 200
        r, g, b = arr[:, :, 0][m], arr[:, :, 1][m], arr[:, :, 2][m]
        c = (r > g + 15) & (r > b + 18) & (r > 40) & (r < 175)
        return np.array([r[c].mean(), g[c].mean(), b[c].mean()], dtype=np.float32) if c.sum() else np.array([85., 47., 38.])

    ref_a = np.array(Image.open(os.path.join(PUBLIC_REN, "duel", "duel_e_slash.webp")).convert("RGBA"))
    ref_b = np.array(Image.open(os.path.join(PUBLIC_REN, "duel", "duel_e_idle.webp")).convert("RGBA"))
    target_coat = (_coat_mean(ref_a) + _coat_mean(ref_b)) / 2
    for name in ("duel_e_thrust", "duel_e_heavy", "duel_e_dodge", "duel_e_down"):
        cp = os.path.join(PUBLIC_REN, "duel", f"{name}.png")
        arr = np.array(Image.open(cp).convert("RGBA"))
        alpha = arr[:, :, 3] > 40
        lbl, n = ndimage.label(alpha, structure=np.ones((3, 3), dtype=int))
        if n > 1:
            sizes = ndimage.sum(alpha, lbl, range(1, n + 1))
            keep = lbl == (int(np.argmax(sizes)) + 1)
            arr[:, :, 3] = np.where(keep, arr[:, :, 3], 0)
        cm = _coat_mean(arr)
        scale = np.clip(target_coat / np.maximum(cm, 1.0), 0.88, 1.25)
        f = arr.astype(np.float32)
        m = f[:, :, 3] > 0
        f[m, 0] = np.clip(f[m, 0] * scale[0], 0, 255)
        f[m, 1] = np.clip(f[m, 1] * scale[1], 0, 255)
        f[m, 2] = np.clip(f[m, 2] * scale[2], 0, 255)
        Image.fromarray(f.astype(np.uint8), "RGBA").save(cp)

    # 4. Backup ALL generated PNGs before any webp conversion
    bkp_root = os.path.join(MASTER_DIR, "processed_png_backup")
    for sub in ("towns", "duel"):
        bdir = os.path.join(bkp_root, sub)
        os.makedirs(bdir, exist_ok=True)
        for k in town_sources:
            if sub != "towns":
                continue
            for suf in ("color", "depth", "normal"):
                p = os.path.join(PUBLIC_REN, "towns", f"{k}_{suf}.png")
                assert os.path.exists(p), f"Expected processed file missing: {p}"
                shutil.copy2(p, os.path.join(bdir, os.path.basename(p)))
        if sub == "duel":
            for name in ("duel_e_thrust", "duel_e_heavy", "duel_e_dodge", "duel_e_down"):
                p = os.path.join(PUBLIC_REN, "duel", f"{name}.png")
                assert os.path.exists(p), f"Expected duel cutout missing: {p}"
                shutil.copy2(p, os.path.join(bdir, os.path.basename(p)))
    print(f"All processed PNGs backed up under {bkp_root}")

    # 5. Optional WebP conversion (verify backups exist first)
    if args.convert_webp:
        for sub in ("towns", "duel"):
            bdir = os.path.join(bkp_root, sub)
            for fn in os.listdir(bdir):
                if fn.endswith(".png") and os.path.getsize(os.path.join(bdir, fn)) > 0:
                    continue
                raise SystemExit(f"Backup missing for {sub}/{fn}; refusing to delete source PNGs")
        subprocess.run([sys.executable, os.path.join(ROOT, "tools", "pixel_prep", "optimize_renaissance_webp.py")],
                       cwd=ROOT, check=True)
        print("WebP conversion complete and source PNGs removed by optimizer (masters safe in out/nb3_masters/).")
    else:
        print("PNG stage complete. Now register OIL_CATALOG / overrides / duelRenderer in code, then run with --convert-webp or run optimize_renaissance_webp.py after checking backups.")


if __name__ == "__main__":
    main()
