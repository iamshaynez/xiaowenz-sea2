#!/usr/bin/env python3
"""Re-capture the original 1994 DOS CG reference PNGs (27 unique EVENT blocks + 6 GRAPH blocks)
directly from unmodified MAIN.EXE running in js-dos.

Already produced once on 2026-12-23 (34/34 triggerOk=True, restoreOk=True, 0 console error);
references are already saved in tools/pixel_prep/nb3_refs/. Run this ONLY if those PNGs are missing.

How it works (test-script-only injection, all logged in report["injected"], nosave=1):
- Overwrites 15 bytes at runtime 0000:8050..805E (function body entry of draw_ship, a far `lcall` leaf)
  with a stack-neutral 15-byte stub:
    mov ax, xPx (3B) ; mov dx, yPx (3B) ; mov bx, block (3B) ; lcall target (5B) ; retf CB (1B)
  retf returns directly to 8050's caller without touching 805F+ epilogue or 8067 next function.
  Original 15 bytes are restored and verified right after each capture, plus again in finally.
- Trigger: real UI keys enter F1 -> 自艦隊情報 (info_own_fleet 0FEA:D7BE -> D248 calls 8050 per ship).
  draw_graphic is an armed TSR breakpoint; once hookHits('draw_graphic') increments and the call has
  returned out of 5B5D, the block is on VGA. Screen top-left (16,16) region stays clear of bottom text.
- crop: ci.screenshot() is 640x480 with the 640x400 active VGA viewport at yOffset=40.
  Crop box = (xPx, 40+yPx, xPx+w, 40+yPx+h), where w/h are LE u16 at each block header (verified 97/97).

Usage:
  python3 tools/dos_re/capture_cg_refs.py            # all 33 (27 story_ev_* + 6 story_g_*)
  python3 tools/dos_re/capture_cg_refs.py --limit 2  # smoke test first 2 only
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import signal
import struct
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
from remaster_e2e_test import Env, PD, GAME  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402
from PIL import Image  # noqa: E402

G_DIR = os.path.join(ROOT, "dos_game", "Uncharted.Waters.2", "sea2")
REF_DIR = os.path.join(ROOT, "tools", "pixel_prep", "nb3_refs")
OUT_DIR = os.path.join(ROOT, "out", "nb3_raw", "refs", "art_gaps")
PORT = 4189
ORIGIN = f"http://127.0.0.1:{PORT}"
ESC, ENTER, F1 = 256, 257, 290
ORIG_8050_15B = [0x55, 0x8B, 0xEC, 0x52, 0xB1, 0x03, 0xD3, 0xE0, 0x8D, 0x5F, 0x1C, 0x8B, 0x56, 0xFE, 0x90]
GRAPH_BLOCKS_C2 = [57, 58, 59, 61, 63, 64]  # NEVER include block 60: it is the KOEI logo!


def event_blocks():
    out = {}
    for n in range(7):
        b = open(os.path.join(G_DIR, f"EVENT{n}.DAT"), "rb").read()
        nb = struct.unpack_from(">I", b, 0)[0] // 4
        offs = [struct.unpack_from(">I", b, 4 * i)[0] for i in range(nb)]
        for i in range(nb):
            s = offs[i]
            e = offs[i + 1] if i + 1 < nb else len(b)
            w, h = struct.unpack_from("<HH", b, s)
            assert 1 <= w <= 640 and 1 <= h <= 400
            out[(n, i)] = {"w": w, "h": h, "md5": hashlib.md5(b[s:e]).hexdigest()}
    return out


def graph_blocks():
    b = open(os.path.join(G_DIR, "GRAPH.DAT"), "rb").read()
    nb = struct.unpack_from(">I", b, 0)[0] // 4
    offs = [struct.unpack_from(">I", b, 4 * i)[0] for i in range(nb)]
    out = {}
    for i in range(nb):
        s = offs[i]
        e = offs[i + 1] if i + 1 < nb else len(b)
        w, h = struct.unpack_from("<HH", b, s)
        assert 1 <= w <= 640 and 1 <= h <= 400
        out[i] = {"w": w, "h": h}
    return out


def build_capture_plan():
    ev = event_blocks()
    groups: dict[str, list[tuple[int, int]]] = {}
    order: list[str] = []
    for n in range(7):
        nb = max(i for (fn, i) in ev if fn == n) + 1
        for i in range(nb):
            h = ev[(n, i)]["md5"]
            if h not in groups:
                groups[h] = []
                order.append(h)
            groups[h].append((n, i))
    assert len(order) == 27, f"expected 27 unique EVENT CGs, got {len(order)}"
    items = []
    for idx, h in enumerate(order, 1):
        aliases = groups[h]
        non_zero = next((a for a in aliases if a[0] >= 1), None)
        ev_num, blk = non_zero if non_zero else (0, aliases[0][1])
        items.append({
            "name": f"story_ev_{idx:02d}", "kind": "event", "block": blk, "eventNum": ev_num,
            "w": ev[(ev_num, blk)]["w"], "h": ev[(ev_num, blk)]["h"],
            "aliases": [{"eventFile": f"EVENT{n}.DAT", "block": b} for n, b in aliases],
        })
    # Cross-check canonical keys & alias mapping against existing catalog.json if present
    cat_p = os.path.join(REF_DIR, "catalog.json")
    if os.path.exists(cat_p):
        cat = json.load(open(cat_p, encoding="utf-8"))
        ev_cat = {it["key"]: it for it in cat["items"] if it["group"] == "C1"}
        for it in items:
            ref = ev_cat[it["name"]]
            want = sorted((a["eventFile"], a["block"]) for a in it["aliases"])
            got = sorted((a["eventFile"], a["block"]) for a in ref["aliases"])
            assert want == got, f"alias mismatch for {it['name']}: {want} != {got}"
    gr = graph_blocks()
    for g in GRAPH_BLOCKS_C2:
        items.append({"name": f"story_g_{g}", "kind": "graph", "block": g, "eventNum": 1,
                      "w": gr[g]["w"], "h": gr[g]["h"], "aliases": [{"file": "GRAPH.DAT", "block": g}]})
    return items


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(REF_DIR, exist_ok=True)
    plan = build_capture_plan()
    if args.limit:
        plan = plan[: args.limit]
    report = {"date": time.strftime("%Y-%m-%d %H:%M:%S"), "injectionsNote": "Test-only code/RAM patches, all restored; nosave=1, dos_game untouched.", "injected": [], "captures": []}
    report_p = os.path.join(OUT_DIR, "reference_capture_report.json")

    def save_rep():
        with open(report_p, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=1)

    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
        cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
    )
    t0 = time.time()
    up = False
    while time.time() - t0 < 40:
        try:
            with urllib.request.urlopen(f"{ORIGIN}/", timeout=1) as r:
                if r.status == 200:
                    up = True
                    break
        except Exception:
            pass
        time.sleep(0.5)
    if not up:
        os.killpg(proc.pid, signal.SIGTERM)
        raise SystemExit("preview 4189 failed to start")

    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            code_phys_box = []

            def restore_now():
                if not code_phys_box:
                    return
                pd.page.evaluate("""(phys) => {
                    const o = window.__DOS__.observer;
                    o.mem.write(phys, [0x55, 0x8B, 0xEC, 0x52, 0xB1, 0x03, 0xD3, 0xE0, 0x8D, 0x5F, 0x1C, 0x8B, 0x56, 0xFE, 0x90]);
                    if (window.__savedA89 !== undefined) {
                        const dsBase = (o.exeBase + 0x3815) << 4;
                        o.mem.write(dsBase + 0xa89, [window.__savedA89]);
                        window.__savedA89 = undefined;
                    }
                }""", code_phys_box[0])
                if code_phys_box:
                    rb = pd.page.evaluate("(p) => Array.from(window.__DOS__.observer.mem.read(p, 15))", code_phys_box[0])
                    report["injected"].append({"op": "restore_8050", "ok": rb == ORIG_8050_15B})

            try:
                assert pd.boot_title(90), "title boot failed"
                pd.click_menu_label("繼續", "#title-menu-box")
                assert pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes", timeout=8000)
                assert pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)

                def leave_to_town():
                    end = time.time() + 30
                    lk = 0.0
                    while time.time() < end:
                        s = pd.snap()
                        if s["scene"] == "port" and s["waitState"]["townFree"] and not s["menu"]["open"] and not s["waitState"]["boxWaiting"]:
                            pd.eval("() => window.__REMASTER__.cancelAutoWalk()")
                            time.sleep(0.25)
                            return True
                        if time.time() - lk > 0.95:
                            lk = time.time()
                            if s["waitState"]["boxWaiting"] and not s["menu"]["open"]:
                                pd.press_confirmed(ENTER, 0.5)
                            else:
                                pd.tap(ESC, 80)
                        else:
                            time.sleep(0.15)
                    return False

                def trigger_draw():
                    leave_to_town()
                    pd.tap(F1, 85)
                    if not pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 10; }", 10):
                        return False
                    time.sleep(0.3)
                    if not pd.eval("() => { const b = document.querySelector('#facility-menu .menu-item'); if (b && !b.disabled) { b.click(); return true; } return false; }"):
                        return False
                    t_end = time.time() + 25
                    h0 = pd.eval("() => window.__dgHits0")
                    while time.time() < t_end:
                        done = pd.page.evaluate("""(h0) => {
                            const o = window.__DOS__.observer;
                            if (o.hookHits('draw_graphic') === h0) return false;
                            for (const s of o.stack().slice(0, 4)) {
                                if (s.startsWith('0000:')) {
                                    const ip = parseInt(s.slice(5), 16);
                                    if (ip >= 0x5b5d && ip < 0x5bde) return false;
                                }
                            }
                            return true;
                        }""", h0)
                        if done:
                            time.sleep(0.5)
                            return True
                        time.sleep(0.05)
                    return False

                for it in plan:
                    x_px, y_px = (16, 16) if it["kind"] == "event" else (8, 16)
                    info = pd.page.evaluate("""([kind, blk, x, y, evNum]) => {
                        const o = window.__DOS__.observer;
                        const dsBase = (o.exeBase + 0x3815) << 4;
                        const phys = (o.exeBase << 4) + 0x8050;
                        const orig = Array.from(o.mem.read(phys, 15));
                        let seg, off;
                        if (kind === 'graph') { seg = o.exeBase; off = 0x5B5D; }
                        else {
                            seg = (o.exeBase + 0x2E09) & 0xffff; off = 0x3DF1;
                            window.__savedA89 = o.readDgroup(0xa89, 1)[0];
                            o.mem.write(dsBase + 0xa89, [0x30 + evNum]);
                        }
                        const stub = [0xB8, x & 255, (x >> 8) & 255, 0xBA, y & 255, (y >> 8) & 255,
                                      0xBB, blk & 255, (blk >> 8) & 255, 0x9A, off & 255, (off >> 8) & 255,
                                      seg & 255, (seg >> 8) & 255, 0xCB];
                        o.mem.write(phys, stub);
                        const rb = Array.from(o.mem.read(phys, 15));
                        window.__dgHits0 = o.hookHits('draw_graphic');
                        return { phys, stubOk: rb.every((v, i) => v === stub[i]) };
                    }""", [it["kind"], it["block"], x_px, y_px, it["eventNum"]])
                    code_phys_box.append(info["phys"])
                    report["injected"].append({"op": "patch_8050_stub", "name": it["name"], "phys": info["phys"], "kind": it["kind"], "block": it["block"], "eventNum": it["eventNum"], "stubOk": info["stubOk"]})
                    assert info["stubOk"]
                    ok_trig = trigger_draw()
                    b64 = pd.page.evaluate("""async () => {
                        const img = await window.__DOS__.ci.screenshot();
                        const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
                        cv.getContext('2d').putImageData(img, 0, 0);
                        return cv.toDataURL('image/png').split(',')[1];
                    }""")
                    restore_now()
                    full_p = os.path.join(OUT_DIR, it["name"] + "_full.png")
                    with open(full_p, "wb") as f:
                        f.write(base64.b64decode(b64))
                    ref_p = os.path.join(OUT_DIR, it["name"] + "_ref.png")
                    Image.open(full_p).crop((x_px, 40 + y_px, x_px + it["w"], 40 + y_px + it["h"])).save(ref_p)
                    report["captures"].append({"name": it["name"], "triggerOk": ok_trig, "refPng": ref_p, "fullPng": full_p, "w": it["w"], "h": it["h"]})
                    save_rep()
                    print(f"[CAP] {it['name']} trig={ok_trig}", flush=True)
                    code_phys_box.clear()
                report["consoleErrors"] = pd.errors[:20]
                save_rep()
            finally:
                try:
                    restore_now()
                except Exception:
                    pass
                save_rep()
                pd.close()
                env.close()
    finally:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except Exception:
            pass
        time.sleep(1)


if __name__ == "__main__":
    main()
