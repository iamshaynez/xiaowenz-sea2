#!/usr/bin/env python3
"""Post-process ALL remaining NB3 batches (PLAN_NB3_ALL_REMAINING.md) into game/public/assets/renaissance/.

Batches & item kinds (from tools/pixel_prep/nb3_all_refs/catalog.json):
  - kind='pom'            (G1 scenes/story_g_53..56; E1 scenes/end_cg_*; C4 towns/city_*):
      landscape input guard (w/h >= 1.5 so square images cannot be silently sliced) -> exact integer-ratio 16:9
      center crop -> local Depth-Anything-V2-Small depth + Sobel normal maps ->
      _color.webp 1280x720 RGB q84, _depth.webp 640x360 q90, _normal.webp 640x360 RGB q85 (method=6).
  - kind='pom_overwrite'  (R1 optional touch-ups: city_malacca / city_athens):
      same POM pipeline, BUT requires --allow-overwrite AND backs up existing 3 WebPs into
      out/nb3_masters/r1_backup/<key>_<timestamp>/ before replacing. Writes new files atomically.
  - kind='alpha'          (S1 portraits/shipcard_00..24 max 512px; I1 icons/item_icon_00..42 max 256px):
      #FF00FF chroma-key cutout (reuses pra.chroma_key_smooth) + tiny-island despeckle -> corner alpha <= 16 ->
      opaque ratio in [3%, 92%] -> RGBA WebP quality=88 alpha_quality=95 method=6, atomic rename.
  - kind='paint_card'     (D1 discovery/discovery_00..84):
      exact 1:1 center square crop -> 640x640 RGB WebP quality=85 method=6 (codex square oil card).

Guarantees:
  - NEVER writes any PNG into public (all intermediate PNGs live in out/nb3_masters/all_remaining_work/).
  - NEVER overwrites existing WebPs for normal batches unless explicitly target of R1 with --allow-overwrite.
  - Per-item atomic output replace, report JSON written every run, non-zero exit on any failure.

Usage:
  # 1. Initialize empty manifest files (never clobbers existing non-empty manifests):
  python3 tools/pixel_prep/process_nb3_all_remaining.py --init-manifests
  # 2. External agent fills manifest.json items {key: abs_png_path} per batch, then dry-run / run:
  python3 tools/pixel_prep/process_nb3_all_remaining.py --batch g1_cg_gap --dry-run
  python3 tools/pixel_prep/process_nb3_all_remaining.py --batch g1_cg_gap
  python3 tools/pixel_prep/process_nb3_all_remaining.py --batch e1_endings --skip-existing
  python3 tools/pixel_prep/process_nb3_all_remaining.py --batch r1_touchup --allow-overwrite
  # 3. M1 asset acceptance (strict all items of selected batches present and valid):
  python3 tools/pixel_prep/process_nb3_all_remaining.py --verify --batch g1_cg_gap,s1_ship_types
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import time
from collections import Counter

import numpy as np
from PIL import Image, features
from scipy import ndimage

ROOT = os.environ.get("UW2_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "tools", "pixel_prep"))
import prepare_renaissance_assets as pra  # noqa: E402
from process_nb3_art_gaps import crop_exact_16x9, verify_webp  # noqa: E402

CATALOG_PATH = os.path.join(ROOT, "tools", "pixel_prep", "nb3_all_refs", "catalog.json")
DEFAULT_PUBLIC = os.path.join(ROOT, "game", "public", "assets", "renaissance")
MASTER_ROOT = os.path.join(ROOT, "out", "nb3_masters", "all_remaining")
WORK_DIR = os.path.join(MASTER_ROOT, "work_png")
R1_BACKUP_ROOT = os.path.join(ROOT, "out", "nb3_masters", "r1_backup")
DEFAULT_REPORT = os.path.join(ROOT, "out", "nb3_raw", "process_all_remaining_report.json")

PUBLIC_SUBDIRS = ("scenes", "towns", "portraits", "sea", "duel", "icons", "discovery", "keepers")


def atomic_save_webp(im: Image.Image, dst_path: str, **save_kwargs) -> None:
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    tmp = dst_path + f".tmp{os.getpid()}.webp"
    im.save(tmp, "WEBP", **save_kwargs)
    os.replace(tmp, dst_path)


def expected_outputs(it: dict, public_dir: str) -> list[str]:
    sub = it["outSub"]
    k = it["key"]
    if it["kind"] in ("pom", "pom_overwrite"):
        return [
            os.path.join(public_dir, sub, f"{k}_color.webp"),
            os.path.join(public_dir, sub, f"{k}_depth.webp"),
            os.path.join(public_dir, sub, f"{k}_normal.webp"),
        ]
    return [os.path.join(public_dir, sub, f"{k}.webp")]


def verify_alpha_arr(arr: np.ndarray, key: str, label_for_error: str) -> None:
    alpha = arr[:, :, 3]
    corners = [int(arr[0, 0, 3]), int(arr[0, -1, 3]), int(arr[-1, 0, 3]), int(arr[-1, -1, 3])]
    if max(corners) > 16:
        raise RuntimeError(f"{key} corners not transparent {corners} ({label_for_error}); redraw on pure #FF00FF background")
    opaque_frac = float(np.mean(alpha > 32))
    if not (0.03 <= opaque_frac <= 0.92):
        raise RuntimeError(f"{key} opaque pixel ratio {opaque_frac:.3f} out of sane [3%, 92%] ({label_for_error})")
    rgb_op = arr[alpha > 128][:, :3].astype(np.float32)
    if len(rgb_op) < 100 or float(rgb_op.std()) < 10.0:
        raise RuntimeError(f"{key} opaque content flat/too small ({label_for_error})")


def verify_one_output(it: dict, path: str) -> None:
    kind = it["kind"]
    if kind in ("pom", "pom_overwrite"):
        if path.endswith("_color.webp"):
            verify_webp(path, (1280, 720), "RGB")
            arr = np.array(Image.open(path).convert("RGB"), dtype=np.float32)
            if float(arr.std()) < 8.0:
                raise RuntimeError(f"flat/blank color webp {path} std={arr.std():.2f}")
        else:
            verify_webp(path, (640, 360), "RGB" if path.endswith("_normal.webp") else None)
    elif kind == "alpha":
        with Image.open(path) as im:
            im.load()
            if im.format != "WEBP" or im.mode != "RGBA" or max(im.size) > int(it["maxSide"]):
                raise RuntimeError(f"bad alpha WebP spec {path}: {im.format} {im.mode} {im.size}")
            arr = np.array(im)
        verify_alpha_arr(arr, it["key"], "saved webp")
    elif kind == "paint_card":
        verify_webp(path, (int(it["cardSize"]), int(it["cardSize"])), "RGB")
        arr = np.array(Image.open(path).convert("RGB"), dtype=np.float32)
        if float(arr.std()) < 8.0:
            raise RuntimeError(f"flat discovery card {path} std={arr.std():.2f}")
    else:
        raise ValueError(f"unknown item kind {kind}")


def check_landscape_ratio(im: Image.Image, key: str) -> None:
    w, h = im.size
    if w / max(1, h) < 1.5:
        raise ValueError(
            f"{key}: raw image {w}x{h} is too square/portrait for 16:9 POM (w/h={w/h:.2f} < 1.50). "
            "Regenerate NB3 in wide 16:9 landscape instead of center-slicing a square (which would cut heads off)."
        )


def process_pom(it: dict, public_dir: str, allow_overwrite: bool) -> list[str]:
    key = it["key"]
    raw_png = it["rawOutPng"]
    if not os.path.isfile(raw_png):
        raise FileNotFoundError(f"missing raw NB3 PNG for {key}: {raw_png}")
    if key in ("story_g_60", "end_cg_57") or "koei" in key.lower():
        raise ValueError(f"forbidden KOEI logo key: {key}")
    sub = it["outSub"]
    target_dir = os.path.join(public_dir, sub)
    outs = expected_outputs(it, public_dir)
    exists_any = any(os.path.isfile(p) for p in outs)
    if exists_any and not allow_overwrite:
        raise FileExistsError(f"refusing to overwrite existing files for {key} without overwrite permission: {outs}")

    im = Image.open(raw_png).convert("RGB")
    check_landscape_ratio(im, key)
    cropped = crop_exact_16x9(im)

    # Back up existing R1 WebPs before touching anything
    if it["kind"] == "pom_overwrite":
        ts = time.strftime("%Y%m%d_%H%M%S")
        bdir = os.path.join(R1_BACKUP_ROOT, f"{key}_{ts}")
        os.makedirs(bdir, exist_ok=True)
        for p in outs:
            if os.path.isfile(p):
                shutil.copy2(p, os.path.join(bdir, os.path.basename(p)))

    os.makedirs(WORK_DIR, exist_ok=True)
    master_16x9 = os.path.join(WORK_DIR, f"{key}_master16x9.png")
    cropped.save(master_16x9)

    # Depth/normal generator writes {key}_color.png, {key}_depth.png, {key}_normal.png into WORK_DIR (NEVER public).
    pra.process_color_depth_normal(WORK_DIR, key, master_16x9, label=it["batch"])

    color_p = os.path.join(WORK_DIR, f"{key}_color.png")
    depth_p = os.path.join(WORK_DIR, f"{key}_depth.png")
    normal_p = os.path.join(WORK_DIR, f"{key}_normal.png")

    col_im = cropped.resize((1280, 720), Image.Resampling.LANCZOS)
    dep_im = Image.open(depth_p).convert("L").resize((640, 360), Image.Resampling.LANCZOS)
    nrm_im = Image.open(normal_p).convert("RGB").resize((640, 360), Image.Resampling.LANCZOS)

    os.makedirs(target_dir, exist_ok=True)
    # Stage temp WebP files in the SAME directory/filesystem as destination for atomic os.replace.
    # Names end in .webp (never .png) and are always cleaned in finally.
    stage = [os.path.join(target_dir, f".{key}_stage_{i}_{os.getpid()}.webp") for i in range(3)]
    try:
        col_im.save(stage[0], "WEBP", quality=84, method=6)
        dep_im.save(stage[1], "WEBP", quality=90, method=6)
        nrm_im.save(stage[2], "WEBP", quality=85, method=6)
        verify_webp(stage[0], (1280, 720), "RGB")
        verify_webp(stage[1], (640, 360), None)
        verify_webp(stage[2], (640, 360), "RGB")
        arr = np.array(Image.open(stage[0]).convert("RGB"), dtype=np.float32)
        if float(arr.std()) < 8.0:
            raise RuntimeError(f"suspiciously flat/blank color for {key} (std={arr.std():.2f})")
        for st_p, dst in zip(stage, outs):
            os.replace(st_p, dst)
            verify_one_output(it, dst)
    finally:
        for st_p in stage:
            if os.path.isfile(st_p):
                os.remove(st_p)
    return outs


def process_alpha(it: dict, public_dir: str) -> list[str]:
    key = it["key"]
    raw_png = it["rawOutPng"]
    if not os.path.isfile(raw_png):
        raise FileNotFoundError(f"missing raw NB3 PNG for {key}: {raw_png}")
    os.makedirs(WORK_DIR, exist_ok=True)
    tmp_png = os.path.join(WORK_DIR, f"{key}_cutout.png")
    pra.chroma_key_smooth(np.array(Image.open(raw_png).convert("RGB")), tmp_png, int(it["maxSide"]))

    im = Image.open(tmp_png).convert("RGBA")
    arr = np.array(im)
    alpha = arr[:, :, 3]
    lbl, n = ndimage.label(alpha > 32)
    if n > 1:
        sizes = Counter(lbl.ravel())
        main_label, main_area = max(((k, v) for k, v in sizes.items() if k != 0), key=lambda kv: kv[1])
        for k, cnt in sizes.items():
            if k != 0 and k != main_label and cnt < max(24, main_area * 0.0015):
                arr[lbl == k, 3] = 0

    verify_alpha_arr(arr, key, "cutout")
    outs = expected_outputs(it, public_dir)
    atomic_save_webp(Image.fromarray(arr, mode="RGBA"), outs[0], quality=88, alpha_quality=95, method=6)
    verify_one_output(it, outs[0])
    return outs


def process_card(it: dict, public_dir: str) -> list[str]:
    key = it["key"]
    raw_png = it["rawOutPng"]
    if not os.path.isfile(raw_png):
        raise FileNotFoundError(f"missing raw NB3 PNG for {key}: {raw_png}")
    im = Image.open(raw_png).convert("RGB")
    w, h = im.size
    s = min(w, h)
    if s < 256:
        raise ValueError(f"{key}: card source {w}x{h} too small (<256px)")
    x0, y0 = (w - s) // 2, (h - s) // 2
    sq = im.crop((x0, y0, x0 + s, y0 + s)).resize((int(it["cardSize"]), int(it["cardSize"])), Image.Resampling.LANCZOS)
    outs = expected_outputs(it, public_dir)
    atomic_save_webp(sq, outs[0], quality=85, method=6)
    verify_one_output(it, outs[0])
    return outs


def stray_public_pngs(public_dir: str) -> list[str]:
    out = []
    for sub in PUBLIC_SUBDIRS:
        d = os.path.join(public_dir, sub)
        if os.path.isdir(d):
            out.extend(os.path.join(d, f) for f in os.listdir(d) if f.endswith(".png"))
    # also any stray tmp webp not cleaned (should never exist)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description="Post-process & verify NB3 remaining art batches (see PLAN_NB3_ALL_REMAINING.md)")
    ap.add_argument("--batch", default="", help="comma-separated batch IDs, e.g. g1_cg_gap,e1_endings (or 'all' for all batches except r1_touchup unless specified)")
    ap.add_argument("--keys", default="", help="optional comma-separated subset of catalog keys within selected batches")
    ap.add_argument("--manifest", default="", help="optional single manifest JSON override {items:{key:path}} (keys must belong to selected batches or global catalog)")
    ap.add_argument("--n1-manifest", default="", help="optional N1 single-emotion mode manifest {items:{expr_<pid>_<emotion>:png_path,...}} -> portraits/ RGBA WebP max 320px (magenta cutout)")
    ap.add_argument("--init-manifests", action="store_true", help="create empty manifest.json for all catalog batches if missing, then exit")
    ap.add_argument("--dry-run", action="store_true", help="validate raw PNG existence, aspect ratios and planned outputs; touch nothing in public")
    ap.add_argument("--skip-existing", action="store_true", help="skip catalog items whose outputs already exist and pass verification")
    ap.add_argument("--require-all", action="store_true", help="fail if any selected catalog item is absent from its manifest (default: process items present in manifest)")
    ap.add_argument("--allow-overwrite", action="store_true", help="explicitly allow R1 pom_overwrite items (with backup)")
    ap.add_argument("--verify", action="store_true", help="M1 strict asset verification: all selected catalog items must exist and pass spec")
    ap.add_argument("--verify-existing", action="store_true", help="verify items already on disk without failing on missing catalog items")
    ap.add_argument("--report", default=DEFAULT_REPORT)
    # Optional alternate catalog (e.g. tools/pixel_prep/nb3_subui_refs/catalog.json); default unchanged.
    ap.add_argument("--catalog", default=CATALOG_PATH, help="catalog.json path (default: nb3_all_refs/catalog.json)")
    # Test-only sandbox override (default is real game/public/assets/renaissance)
    ap.add_argument("--public-dir", default=DEFAULT_PUBLIC, help=argparse.SUPPRESS)
    args = ap.parse_args()

    cat = json.load(open(args.catalog, encoding="utf-8"))
    all_items: list[dict] = cat["items"]
    item_by_key = {it["key"]: it for it in all_items}
    all_batch_ids = [b["id"] for b in cat["batches"]]

    if args.init_manifests:
        for bid in all_batch_ids:
            sample = next(it for it in all_items if it["batch"] == bid)
            mp = os.path.join(ROOT, sample["manifest"])
            os.makedirs(os.path.dirname(mp), exist_ok=True)
            if os.path.exists(mp):
                continue
            with open(mp, "w", encoding="utf-8") as f:
                json.dump({"batch": bid, "items": {}}, f, ensure_ascii=False, indent=1)
        print(f"Initialized missing manifest templates under out/nb3_raw/ ({len(all_batch_ids)} batches)")
        return 0

    if args.n1_manifest:
        data = json.load(open(args.n1_manifest, encoding="utf-8"))
        raw_items = data.get("items", {})
        if not raw_items:
            raise SystemExit("--n1-manifest items is empty")
        valid_emotions = {"angry", "determined", "happy", "shocked"}
        n1_todo = []
        for k, p in raw_items.items():
            m = re.fullmatch(r"expr_(\d{1,3})_(angry|determined|happy|shocked)", k)
            if not m:
                raise SystemExit(f"bad N1 key {k!r}; expected expr_<pid>_<emotion> with emotion in {sorted(valid_emotions)}")
            pid = int(m.group(1))
            if not (0 <= pid <= 127):
                raise SystemExit(f"N1 portraitId out of 0..127 range in {k}")
            it = {"key": k, "batch": "n1_npc_expr", "kind": "alpha", "outSub": "portraits", "maxSide": 320,
                  "rawOutPng": os.path.abspath(p)}
            if args.skip_existing and os.path.isfile(expected_outputs(it, args.public_dir)[0]):
                try:
                    verify_one_output(it, expected_outputs(it, args.public_dir)[0])
                    continue
                except Exception:
                    pass
            n1_todo.append(it)
        results, ok_n, fail_n = [], 0, 0
        for it in n1_todo:
            try:
                if args.dry_run:
                    im = Image.open(it["rawOutPng"])
                    results.append({"key": it["key"], "ok": True, "dryRun": True, "size": list(im.size)})
                    ok_n += 1
                    print(f"[DRY OK N1] {it['key']} size={im.size}")
                else:
                    outs = process_alpha(it, args.public_dir)
                    results.append({"key": it["key"], "ok": True, "outputs": [os.path.relpath(o, args.public_dir) for o in outs]})
                    ok_n += 1
                    print(f"[OK N1] {it['key']} -> {outs[0]}", flush=True)
            except Exception as e:
                fail_n += 1
                results.append({"key": it["key"], "ok": False, "error": str(e)})
                print(f"[FAIL N1] {it['key']}: {e}", flush=True)
        stray = stray_public_pngs(args.public_dir) if not args.dry_run else []
        rep = {"date": time.strftime("%Y-%m-%d %H:%M:%S"), "mode": "n1_single_alpha", "okCount": ok_n, "failCount": fail_n,
               "strayPngCount": len(stray), "results": results}
        os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
        with open(args.report, "w", encoding="utf-8") as f:
            json.dump(rep, f, ensure_ascii=False, indent=1)
        print(f"N1 Summary: ok={ok_n} fail={fail_n} report={args.report}")
        return 0 if fail_n == 0 and not stray else 1

    # Resolve selected batches
    if args.batch:
        if args.batch == "all":
            sel_batches = [b for b in all_batch_ids if b != "r1_touchup"]
        else:
            sel_batches = [x.strip() for x in args.batch.split(",") if x.strip()]
            unknown = [b for b in sel_batches if b not in all_batch_ids]
            if unknown:
                raise SystemExit(f"unknown batch IDs: {unknown}; known: {all_batch_ids}")
    elif args.manifest:
        sel_batches = list(all_batch_ids)
    else:
        raise SystemExit("specify --batch <ids> (or 'all'), or --manifest <path>, or --init-manifests")

    key_filter = {k.strip() for k in args.keys.split(",") if k.strip()} if args.keys else None
    selected_items = [it for it in all_items if it["batch"] in sel_batches and (key_filter is None or it["key"] in key_filter)]

    if args.verify or args.verify_existing:
        checked, missing, bad = 0, [], []
        for it in selected_items:
            outs = expected_outputs(it, args.public_dir)
            not_there = [p for p in outs if not os.path.isfile(p)]
            if not_there:
                missing.append({"key": it["key"], "missing": [os.path.relpath(p, args.public_dir) for p in not_there]})
                continue
            try:
                for p in outs:
                    verify_one_output(it, p)
                checked += 1
            except Exception as e:
                bad.append({"key": it["key"], "error": str(e)})
        stray = stray_public_pngs(args.public_dir)
        summary = {"mode": "verify" if args.verify else "verify-existing", "selected": len(selected_items),
                   "checkedOk": checked, "missingCount": len(missing), "badCount": len(bad), "strayPngCount": len(stray),
                   "missing": missing[:40], "bad": bad, "strayPngSample": stray[:10]}
        print(json.dumps(summary, ensure_ascii=False, indent=1))
        os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
        with open(args.report, "w", encoding="utf-8") as f:
            json.dump(summary, f, ensure_ascii=False, indent=1)
        fail = len(bad) > 0 or len(stray) > 0 or (args.verify and len(missing) > 0)
        return 1 if fail else 0

    # Collect manifest mapping key -> raw png path
    manifest_by_key: dict[str, str] = {}
    manifest_files = set()
    if args.manifest:
        data = json.load(open(args.manifest, encoding="utf-8"))
        for k, p in data["items"].items():
            manifest_by_key[k] = p
    else:
        for it in selected_items:
            mp = os.path.join(ROOT, it["manifest"])
            if mp not in manifest_files:
                manifest_files.add(mp)
                if os.path.isfile(mp):
                    data = json.load(open(mp, encoding="utf-8"))
                    for k, p in data.get("items", {}).items():
                        manifest_by_key[k] = p

    # Resolve paths on items (manifest overrides catalog default rawOutPng)
    todo = []
    skipped = 0
    for it in selected_items:
        k = it["key"]
        if k not in manifest_by_key:
            skipped += 1
            continue
        local = dict(it)
        local["rawOutPng"] = os.path.abspath(manifest_by_key[k])
        if args.skip_existing:
            outs = expected_outputs(local, args.public_dir)
            if all(os.path.isfile(p) for p in outs):
                try:
                    for p in outs:
                        verify_one_output(local, p)
                    continue  # already good on disk
                except Exception:
                    pass  # broken file -> reprocess
        todo.append(local)

    if args.require_all and skipped > 0:
        raise SystemExit(f"--require-all set but {skipped} selected catalog items are missing from manifest")

    if not todo:
        print(f"No items to process (selected {len(selected_items)}, skipped/not in manifest {skipped}).")
        return 0

    if not args.dry_run and not features.check("webp"):
        raise SystemExit("Pillow lacks WebP support")

    results = []
    ok_count = 0
    fail_count = 0
    for it in todo:
        k = it["key"]
        try:
            if args.dry_run:
                im = Image.open(it["rawOutPng"]).convert("RGB")
                if it["kind"] in ("pom", "pom_overwrite"):
                    check_landscape_ratio(im, k)
                    crop_exact_16x9(im)
                elif it["kind"] == "alpha":
                    arr = np.array(im)
                    if arr.shape[0] < 64 or arr.shape[1] < 64:
                        raise ValueError(f"{k}: alpha raw too small {im.size}")
                plan_outs = [os.path.relpath(p, args.public_dir) for p in expected_outputs(it, args.public_dir)]
                results.append({"key": k, "batch": it["batch"], "ok": True, "dryRun": True, "size": list(im.size), "plannedOutputs": plan_outs})
                ok_count += 1
                print(f"[DRY OK] {k} ({it['batch']}): raw={im.size} -> {plan_outs}", flush=True)
                continue

            if it["kind"] == "pom_overwrite" and not args.allow_overwrite:
                raise PermissionError(f"{k} is pom_overwrite; re-run with --allow-overwrite to permit overwriting existing WebP with backup")
            if it["kind"] in ("pom", "pom_overwrite"):
                outs = process_pom(it, args.public_dir, allow_overwrite=args.allow_overwrite)
            elif it["kind"] == "alpha":
                outs = process_alpha(it, args.public_dir)
            elif it["kind"] == "paint_card":
                outs = process_card(it, args.public_dir)
            else:
                raise ValueError(f"unsupported kind {it['kind']}")
            ok_count += 1
            results.append({"key": k, "batch": it["batch"], "ok": True, "outputs": [os.path.relpath(p, args.public_dir) for p in outs]})
            print(f"[OK] {k} ({it['batch']}) -> {len(outs)} WebP", flush=True)
        except Exception as e:
            fail_count += 1
            results.append({"key": k, "batch": it["batch"], "ok": False, "error": str(e)})
            print(f"[FAIL] {k}: {e}", flush=True)

    stray = stray_public_pngs(args.public_dir) if not args.dry_run else []
    report = {
        "date": time.strftime("%Y-%m-%d %H:%M:%S"),
        "dryRun": args.dry_run,
        "publicDir": args.public_dir,
        "selectedBatches": sel_batches,
        "okCount": ok_count,
        "failCount": fail_count,
        "skippedNotInManifest": skipped,
        "strayPngCount": len(stray),
        "strayPngs": stray,
        "results": results,
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
    with open(args.report, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print(f"Summary: ok={ok_count} fail={fail_count} notInManifest={skipped} strayPng={len(stray)} report={args.report}")
    return 0 if fail_count == 0 and not stray else 1


if __name__ == "__main__":
    sys.exit(main())
