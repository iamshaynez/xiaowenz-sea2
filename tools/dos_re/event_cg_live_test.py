#!/usr/bin/env python3
"""Live + unit verification of C1/C2 event CG art wiring (PLAN_NB3_ART_GAPS.md §8.3).

Strictly serial emulator sessions on dedicated preview port 4190 (process-group cleanup in finally).
Layers:
  A. Pure Node GameModel unit checks (bundled by local esbuild into a temp dir, no DOSBox running):
     - All 32 EVENT_CG_MAP source keys resolve exact story_ev_* backdrop, survive '?' transient
       scene blips, clear on leaving story to a named scene and on a subsequent non-CG draw_graphic.
     - GRAPH map has 6 keys and never maps KOEI logo block 60; snapshot().inlineCgKey is active
       only while boxWaiting covered & !menu.open and cleared when box closes (no stale reuse).
  B. Browser asset + real WebGL POM checks (zero memory injection):
     - Verified 4-item title <20s; all 33x3 WebP channels HTTP 200; Chromium Image.decode on all
       33 _color.webp; real SceneRenderer WebGL render of 8 new bundles -> non-blank PNGs saved.
  C. Live unmodified-game TSR & story rendering checks:
     - Passive draw_graphic events during normal startNewGameDirect: pixel x/y bounds (r.ax fix).
     - C2a (test-only reversible guest writes, logged in report['injected'] and restored+verified in
       finally per item): load factory Kochi slot #7 (2 ships -> D248 calls 8050), patch the 15-byte
       8050 body with a lcall story_read_graphic(ef, block, x=333, y=44) stub and set DGROUP[0xA89]
       to ASCII '0'+ef so the UNMODIFIED story_read_graphic opens C:EVENT<ef>.DAT and lcalls
       draw_graphic at 2E09:3E1D -> real TSR int D1 breakpoint captures caller='2E09:3E22',
       eventFile=ef, graphicId=block, x=333 (proves AX pixel x fix, not AX*8). Searches only
       window.__tsrAll.slice(window.__tsrBaseline) per iteration.
     - C2b (pure JS model.ingest via __REMASTER__.ingestTestEvents, zero guest RAM writes / zero DOS
       keys, logged in report['testEventBusInjections']): on a real door-0 story context, feed the
       real-TSR-derived draw_graphic events -> app model + sceneRenderer renders >=3 distinct
       story_ev_* WebGL POM backgrounds; non-CG draw_graphic clears back to non-story_ev_ backdrop.
     - C2c (pure JS model.ingest): with a real boxWaiting story dialogue open, feed C2 draw_graphic
       (graphicId 58, non-2E09:3E22 caller) -> #inline-cg-card REALLY mounts in DOM (asserted
       cardPresent=true, img naturalWidth>0), node reference reused across renders, and has zero
       overlap with #dialogue-wrap on desktop 1280x720, mobile-landscape 844x390 and mobile-portrait
       390x844 (screenshots saved); non-CG draw_graphic unmounts #inline-cg-card cleanly.
     - Independent clean door-0 story read-through via UI (zero guest injection) checks no backdrop
       leak into townFree. Zero console/page errors throughout.

Report: out/dos_ref/traces/event_cg_live_test.json
"""
from __future__ import annotations

import base64
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
from remaster_e2e_test import Env, PD, GAME  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

PORT = 4190
ORIGIN = f"http://127.0.0.1:{PORT}"
REPORT_DIR = os.path.join(ROOT, "out", "dos_ref", "traces")
REPORT_P = os.path.join(REPORT_DIR, "event_cg_live_test.json")
RENDER_DIR = os.path.join(ROOT, "out", "dos_ref", "art_cg_renders")
EVENT_NBLOCKS = {0: 1, 1: 5, 2: 6, 3: 5, 4: 5, 5: 6, 6: 4}


def start_preview() -> subprocess.Popen:
    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
        cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
    )
    t0 = time.time()
    while time.time() - t0 < 45:
        if proc.poll() is not None:
            raise SystemExit(f"preview exited early on port {PORT}")
        try:
            with urllib.request.urlopen(f"{ORIGIN}/", timeout=1) as r:
                if r.status == 200:
                    return proc
        except Exception:
            pass
        time.sleep(0.5)
    os.killpg(proc.pid, signal.SIGTERM)
    raise SystemExit("preview 4190 did not come up")


def parse_ts_maps():
    a = open(os.path.join(ROOT, "game/remaster/assets.ts"), encoding="utf-8").read()
    emap_blk = a[a.index("export const EVENT_CG_MAP"):a.index("export const GRAPH_EVENT_CG_KEYS")]
    emap = dict(re.findall(r"'([^']+)':\s*'([^']+)'", emap_blk))
    gblk = a[a.index("export const GRAPH_EVENT_CG_KEYS"):]
    gblk = gblk[:gblk.index("};")]
    gmap = {int(k): v for k, v in re.findall(r"(\d+):\s*'([^']+)'", gblk)}
    ocat_blk = re.search(r"export const OIL_CATALOG[^=]*=\s*(\{.*?\n\});", a, re.S).group(1)
    oil_keys = re.findall(r"^\s*([A-Za-z0-9_]+)\s*:", ocat_blk, re.M)
    return emap, gmap, oil_keys


def run_node_model_unit_checks(report, tmpdir):
    unit_ts = os.path.join(tmpdir, "unit.ts")
    unit_out_js = os.path.join(tmpdir, "unit.cjs")
    unit_res_json = os.path.join(tmpdir, "unit_result.json")
    model_path = os.path.join(ROOT, "game/remaster/model.ts")
    assets_path = os.path.join(ROOT, "game/remaster/assets.ts")
    ts_src = f"""
import fs from 'node:fs';
import {{ GameModel }} from {json.dumps(model_path)};
import {{ EVENT_CG_MAP, GRAPH_EVENT_CG_KEYS }} from {json.dumps(assets_path)};

const checks: any[] = [];
const ck = (name: string, ok: boolean, detail: string = '') => checks.push({{ name, ok, detail }});

let okAll = true;
const details: string[] = [];
for (const [k, expected] of Object.entries(EVENT_CG_MAP)) {{
  const [efStr, blkStr] = k.split(':');
  const m: any = new GameModel();
  m.scene = 'story';
  m.setBackdropProbe((key: string) => true);
  m.handleEvent({{ kind: 'hook', hook: 'draw_graphic', seq: 1, ticks: 0, caller: '2E09:3E22', graphicId: Number(blkStr), eventFile: Number(efStr) }});
  const b1 = m.resolveBackdropKey({{ portIndex: 5 }}, []);
  m.handleEvent({{ kind: 'scene', scene: '?', prev: 'story', scope: '', frames: [], seq: 2, ticks: 0 }});
  const b2 = m.resolveBackdropKey({{ portIndex: 5 }}, []);
  m.handleEvent({{ kind: 'scene', scene: 'story', prev: '?', scope: '', frames: ['story'], seq: 3, ticks: 0 }});
  const b3 = m.resolveBackdropKey({{ portIndex: 5 }}, []);
  m.handleEvent({{ kind: 'scene', scene: 'port', prev: 'story', scope: '', frames: ['port'], seq: 4, ticks: 0 }});
  const b4 = m.resolveBackdropKey({{ portIndex: 5 }}, []);
  m.scene = 'story';
  m.handleEvent({{ kind: 'hook', hook: 'draw_graphic', seq: 5, ticks: 0, caller: '2E09:3E22', graphicId: Number(blkStr), eventFile: Number(efStr) }});
  m.handleEvent({{ kind: 'hook', hook: 'draw_graphic', seq: 6, ticks: 0, caller: '1FD9:1234', graphicId: 22, eventFile: undefined }});
  const sAfterOther = m.storyCgKey;
  const pass = b1 === expected && b2 === expected && b3 === expected && b4 !== expected && sAfterOther === null && expected.startsWith('story_ev_');
  if (!pass) {{ okAll = false; details.push(`${{k}}->${{expected}}: ${{b1}}/${{b2}}/${{b3}}/${{b4}}/other=${{sAfterOther}}`); }}
}}
ck('C1 all 32 EVENT_CG_MAP entries resolve exact story_ev_* backdrop, survive ? blips, clear on leave/other draw_graphic', okAll, details.join('; '));
ck('C1 EVENT_CG_MAP has exactly 32 source keys -> 27 unique targets',
   Object.keys(EVENT_CG_MAP).length === 32 && new Set(Object.values(EVENT_CG_MAP)).size === 27);
ck('C2 GRAPH map excludes KOEI logo block 60 and has exact 10 blocks (53..59, 61, 63, 64)',
   !(60 in GRAPH_EVENT_CG_KEYS) && Object.keys(GRAPH_EVENT_CG_KEYS).length === 10
     && [53,54,55,56,57,58,59,61,63,64].every(g => g in GRAPH_EVENT_CG_KEYS));

let mockStack: Array<[number, number]> = [];
const mockObs: any = {{
  armed: true, exeBase: 0x1000, lost: 0,
  readDgroup: (_off: number, n: number) => new Uint8Array(n),
  readDgroupU16: () => 0,
  isInNumberPadLive: () => false,
  isInYesNoPromptLive: () => false,
  readNumberPadRange: () => null,
  readDiceKeepFlagsLive: () => null,
  readState: () => ({{ year_minus_1501: 21, month_minus_1: 4, day_minus_1: 16, time_slot: 24, port_index: 0xff, hero_index: 0 }}),
  decodeKoeiTw: () => '',
  stackPairs: () => mockStack,
}};
for (const gid of Object.keys(GRAPH_EVENT_CG_KEYS).map(Number)) {{
  const m: any = new GameModel();
  m.setBackdropProbe(() => true);
  m.attach(mockObs);
  m.scene = 'sea';
  m.handleEvent({{ kind: 'hook', hook: 'draw_graphic', seq: 1, ticks: 0, caller: '0FEA:9516', graphicId: gid }});
  // Start with an OPEN boxWaiting text box (never sample closed box first, as close clears card by design)
  mockStack = [[0x0fea, 0x49bf]];
  const sOpen = m.snapshot().inlineCgKey;
  const sCovered = m.snapshot().covered;
  // While menu opens on top, card hidden but field retained while box alive
  m.menu.open = true;
  const sMenuHidden = m.snapshot().inlineCgKey;
  m.menu.open = false;
  const sOpenAgain = m.snapshot().inlineCgKey;
  // Closing box clears field; reopening box without a new draw_graphic must NOT resurrect stale card
  mockStack = [];
  const sClosed = m.snapshot().inlineCgKey;
  mockStack = [[0x0fea, 0x49bf]];
  const sReopenStale = m.snapshot().inlineCgKey;
  mockStack = [];
  ck(`C2 inlineCgKey gid=${{gid}} lifecycle (open show, menu hide, close clear, reopen no stale resurrection)`,
     sOpen === (GRAPH_EVENT_CG_KEYS as any)[gid] && sCovered && sMenuHidden === null && sOpenAgain === sOpen
       && sClosed === null && sReopenStale === null,
     `open=${{sOpen}} cov=${{sCovered}} menu=${{sMenuHidden}} again=${{sOpenAgain}} closed=${{sClosed}} reopen=${{sReopenStale}}`);
}}

const m60: any = new GameModel();
m60.attach(mockObs);
m60.scene = 'game_over';
mockStack = [[0x0fea, 0x49bf]];
m60.handleEvent({{ kind: 'hook', hook: 'draw_graphic', seq: 1, ticks: 0, caller: '0FEA:776F', graphicId: 60 }});
ck('C2 block 60 KOEI logo draw_graphic never sets inlineCgKey', m60.snapshot().inlineCgKey === null);

const ok = checks.every(c => c.ok);
fs.writeFileSync(process.argv[2], JSON.stringify({{ ok, checks }}, null, 2));
process.exit(ok ? 0 : 1);
"""
    open(unit_ts, "w", encoding="utf-8").write(ts_src)
    esbuild = os.path.join(GAME, "node_modules", ".bin", "esbuild")
    subprocess.run(
        [esbuild, unit_ts, "--bundle", "--platform=node", "--format=cjs", f"--outfile={unit_out_js}"],
        cwd=GAME, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    proc = subprocess.run(["node", unit_out_js, unit_res_json], cwd=GAME, capture_output=True, text=True)
    data = json.load(open(unit_res_json, encoding="utf-8")) if os.path.exists(unit_res_json) else {"ok": False, "checks": [{"name": "unit ran", "ok": False, "detail": proc.stderr[:900]}]}
    report["modelUnit"] = data
    for c in data.get("checks", []):
        report["checks"].append({"group": "model_unit", "name": c["name"], "ok": bool(c["ok"]), "detail": str(c.get("detail", ""))[:300]})
        print(f"[{'PASS' if c['ok'] else 'FAIL'}] (model_unit) {c['name']} {('— ' + str(c.get('detail',''))[:160]) if not c['ok'] else ''}", flush=True)
    return bool(data.get("ok")) and proc.returncode == 0


def build_webgl_harness(tmpdir) -> str:
    entry_ts = os.path.join(tmpdir, "webgl_entry.ts")
    bundle_js = os.path.join(tmpdir, "webgl_bundle.js")
    scene_path = os.path.join(ROOT, "game/remaster/sceneRenderer.ts")
    ts_src = f"""
import {{ SceneRenderer }} from {json.dumps(scene_path)};
(window as any).runCgWebGl = async (keys: string[]) => {{
  const out: Record<string, string> = {{}};
  const gl = document.createElement('canvas');
  const fx = document.createElement('canvas');
  gl.style.width = '1280px'; gl.style.height = '720px';
  document.body.appendChild(gl);
  const r: any = new SceneRenderer(gl, fx);
  await r.preload();
  for (const k of keys) {{
    r.render(k, 1.0, 40, 0, false, false);
    const t0 = performance.now();
    while (!r.oilBundles[k] && performance.now() - t0 < 20000) {{
      await new Promise(res => setTimeout(res, 80));
      r.render(k, 1.1, 40, 0, false, false);
    }}
    if (!r.oilBundles[k]) throw new Error('bundle failed to load: ' + k);
    r.render(k, 2.5, 40, 0, false, false);
    const c2 = document.createElement('canvas'); c2.width = 1280; c2.height = 720;
    const ctx = c2.getContext('2d')!;
    ctx.drawImage(gl, 0, 0);
    out[k] = c2.toDataURL('image/png');
  }}
  return out;
}};
"""
    open(entry_ts, "w", encoding="utf-8").write(ts_src)
    esbuild = os.path.join(GAME, "node_modules", ".bin", "esbuild")
    subprocess.run(
        [esbuild, entry_ts, "--bundle", "--format=iife", "--platform=browser", f"--outfile={bundle_js}"],
        cwd=GAME, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    return open(bundle_js, encoding="utf-8").read()


def advance_story_human_once(pd: PD):
    """Safely advance ONE story/dialogue step via UI or confirmed key (never ESC on story menus)."""
    s = pd.snap()
    if s["menu"]["open"] and s["menu"]["verified"]:
        pd.eval("""() => {
            const b = document.querySelector('#facility-menu .menu-item:not(:disabled)');
            if (b) b.click();
        }""")
        time.sleep(1.2)
        return
    if pd.page.query_selector("#dialogue-box"):
        try:
            pd.page.click("#dialogue-box", timeout=1200)
            time.sleep(1.0)
            return
        except Exception:
            pass
    if s["waitState"]["boxWaiting"]:
        pd.press_confirmed(257, 0.7)
        return
    time.sleep(0.4)


def main() -> int:
    from PIL import Image
    import numpy as np

    os.makedirs(REPORT_DIR, exist_ok=True)
    os.makedirs(RENDER_DIR, exist_ok=True)
    report: dict = {
        "date": time.strftime("%Y-%m-%d %H:%M:%S"),
        "injectionsNote": "Layers A/B/passive/door-story use zero guest memory writes. Layer C2a uses temporary reversible 15-byte 8050 code stubs and DGROUP[0xA89] byte writes (restored and verified in report.injected). Layer C2b uses pure JS model.ingest test events (zero guest RAM/DOS key side effects, listed in testEventBusInjections). All contexts use nosave=1.",
        
        "injected": [],
        "testEventBusInjections": [],
        "checks": [],
        "allPass": False,
    }

    def check(group: str, name: str, ok: bool, detail: str = ""):
        report["checks"].append({"group": group, "name": name, "ok": bool(ok), "detail": detail})
        print(f"[{'PASS' if ok else 'FAIL'}] ({group}) {name} {('— ' + detail[:220]) if detail else ''}", flush=True)

    emap, gmap, oil_keys = parse_ts_maps()
    cat = json.load(open(os.path.join(ROOT, "tools/pixel_prep/nb3_refs/catalog.json"), encoding="utf-8"))
    cat_keys = [it["key"] for it in cat["items"]]

    st_ok = True
    st_msg = []
    for it in cat["items"]:
        if it["group"] == "C1":
            for al in it["aliases"]:
                fn = int(al["eventFile"][5])
                if emap.get(f"{fn}:{al['block']}") != it["key"]:
                    st_ok = False
                    st_msg.append(f"mismatch {it['key']} {al}")
    st_ok = (st_ok and len(emap) == 32 and 60 not in gmap and all(k in oil_keys for k in cat_keys)
             and len(gmap) == 10 and all(gmap.get(g) == f"story_g_{g}" for g in (53,54,55,56,57,58,59,61,63,64))
             and len(oil_keys) == 199 and len(set(oil_keys)) == 199)
    check("static", "assets.ts OIL_CATALOG=199, GRAPH 10 keys (no 60), all 32 aliases map 1:1 to catalog keys", st_ok, "; ".join(st_msg[:4]))

    tmpdir = tempfile.mkdtemp(prefix="cg_test_")
    proc = None
    try:
        run_node_model_unit_checks(report, tmpdir)
        webgl_js = build_webgl_harness(tmpdir)

        proc = start_preview()
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            # Layer B: assets + WebGL render
            t_b = time.time()
            pd = PD(env, query="nosave=1")
            try:
                okb = pd.boot_title(90)
                boot_s = round(time.time() - t_b, 2)
                s = pd.snap()
                check("browser_assets", "boot verified 4-item title <20s", okb and boot_s < 20 and s["scene"] == "title", f"{boot_s}s")

                fetch_res = pd.page.evaluate("""async (keys) => {
                    const bad = [];
                    for (const k of keys) {
                        for (const suf of ['_color.webp', '_depth.webp', '_normal.webp']) {
                            const r = await fetch(`../assets/renaissance/scenes/${k}${suf}`);
                            const b = await r.blob();
                            if (!r.ok || b.size < 200) bad.push(`${k}${suf}:${r.status}:${b.size}`);
                        }
                    }
                    return { total: keys.length * 3, bad };
                }""", cat_keys)
                check("browser_assets", "all 33x3=99 new WebP channels HTTP 200 and non-trivial size", fetch_res["bad"] == [], f"{fetch_res}")

                decode_res = pd.page.evaluate("""async (keys) => {
                    const bad = [];
                    for (const k of keys) {
                        try {
                            const img = new Image();
                            img.src = `../assets/renaissance/scenes/${k}_color.webp`;
                            await img.decode();
                            if (img.naturalWidth !== 1280 || img.naturalHeight !== 720) bad.push(`${k}:${img.naturalWidth}x${img.naturalHeight}`);
                        } catch (e) { bad.push(`${k}:${e}`); }
                    }
                    return { decoded: keys.length - bad.length, bad };
                }""", cat_keys)
                check("browser_assets", "Chromium Image.decode all 33 _color.webp at 1280x720", decode_res["decoded"] == 33, f"{decode_res}")

                pd.page.add_script_tag(content=webgl_js)
                sample_keys = ["story_ev_01", "story_ev_02", "story_ev_06", "story_ev_14", "story_ev_23", "story_ev_27", "story_g_58", "story_g_64"]
                renders = pd.page.evaluate("(keys) => window.runCgWebGl(keys)", sample_keys)
                webgl_ok = True
                saved_renders = []
                for k in sample_keys:
                    b64 = renders.get(k, "")
                    p = os.path.join(RENDER_DIR, f"{k}.png")
                    if b64.startswith("data:image/png;base64,"):
                        with open(p, "wb") as f:
                            f.write(base64.b64decode(b64.split(",", 1)[1]))
                        im = Image.open(p).convert("RGB")
                        std = float(np.array(im, dtype=np.float32).std())
                        saved_renders.append({"key": k, "path": p, "std": round(std, 2), "size": im.size})
                        if im.size != (1280, 720) or std < 15:
                            webgl_ok = False
                    else:
                        webgl_ok = False
                report["webglRenders"] = saved_renders
                check("browser_webgl", "SceneRenderer real WebGL POM renders 8 new bundles at 1280x720 non-blank", webgl_ok, f"count={len(saved_renders)}")
                check("browser_assets", "zero console/page errors during asset & WebGL checks", len(pd.errors) == 0, str(pd.errors[:3]))
            finally:
                pd.close()

            # Layer C1: passive draw_graphic check during normal startNewGameDirect (zero injection)
            pd_pass = PD(env, query="nosave=1")
            try:
                assert pd_pass.boot_title(90)
                pd_pass.page.evaluate("""() => {
                    window.__dgLog = [];
                    window.__DOS__.observer.on((e) => {
                        if (e.kind === 'hook' && e.hook === 'draw_graphic') {
                            window.__dgLog.push({ id: e.graphicId, x: e.x, y: e.y, caller: e.caller });
                        }
                    });
                }""")
                ng_ok = pd_pass.do_new_game(0)
                check("live_passive", "normal startNewGameDirect reaches home town townFree", ng_ok, str(getattr(pd_pass, "last_fail", "")))
                dg_log = pd_pass.page.evaluate("() => window.__dgLog")
                xy_bad = [e for e in dg_log if not (0 <= e["x"] <= 640 and 0 <= e["y"] <= 400)]
                check("live_passive", "live draw_graphic pixel coords within 0..640 / 0..400 (r.ax fix verified)",
                      len(xy_bad) == 0, f"draws={len(dg_log)} bad={xy_bad[:3]}")
                check("live_passive", "zero console/page errors in passive flow", len(pd_pass.errors) == 0, str(pd_pass.errors[:3]))
            finally:
                pd_pass.close()

            # Layer C2a: real TSR int D1 capture of story_read_graphic via proven 15-byte 8050 stub
            tsr_samples = []
            pd_tsr = PD(env, query="nosave=1")
            try:
                assert pd_tsr.boot_title(90)
                # Load factory slot #7 (Kochi, John with 2 ships): info_own_fleet D248 calls 8050 per ship
                pd_tsr.click_menu_label("繼續", "#title-menu-box")
                assert pd_tsr.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd_tsr.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
                pd_tsr.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd_tsr.page.click("#saveload-confirm-yes", timeout=8000)
                ng_ok_t = pd_tsr.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                assert ng_ok_t, "TSR context Kochi slot #7 load failed"
                pd_tsr.page.evaluate("""() => {
                    window.__tsrAll = [];
                    window.__DOS__.observer.on((e) => {
                        if (e.kind === 'hook' && e.hook === 'draw_graphic') {
                            window.__tsrAll.push({ id: e.graphicId, x: e.x, y: e.y, caller: e.caller, ef: (e.eventFile === undefined ? null : e.eventFile) });
                        }
                    });
                }""")

                def leave_to_town_simple():
                    t_end = time.time() + 30
                    lk = 0.0
                    while time.time() < t_end:
                        st = pd_tsr.snap()
                        if st["scene"] == "port" and st["waitState"]["townFree"] and not st["menu"]["open"] and not st["waitState"]["boxWaiting"]:
                            pd_tsr.eval("() => window.__REMASTER__.cancelAutoWalk()")
                            time.sleep(0.25)
                            return True
                        if time.time() - lk > 0.95:
                            lk = time.time()
                            if st["waitState"]["boxWaiting"] and not st["menu"]["open"]:
                                pd_tsr.press_confirmed(257, 0.45)
                            else:
                                pd_tsr.tap(256, 80)
                                time.sleep(0.5)
                        else:
                            time.sleep(0.15)
                    return False

                targets = [(1, 0), (2, 1), (5, 3), (6, 2)]
                for ef_num, blk in targets:
                    leave_to_town_simple()
                    info = pd_tsr.page.evaluate("""([evNum, block]) => {
                        const o = window.__DOS__.observer;
                        const dsBase = (o.exeBase + 0x3815) << 4;
                        const codePhys = (o.exeBase << 4) + 0x8050;
                        const origCode = Array.from(o.mem.read(codePhys, 15));
                        const origA89 = o.readDgroup(0xa89, 1)[0];
                        const seg = (o.exeBase + 0x2E09) & 0xffff, off = 0x3DF1;
                        o.mem.write(dsBase + 0xa89, [0x30 + evNum]);
                        const x = 333, y = 44;
                        const stub = [0xB8, x & 255, (x >> 8) & 255, 0xBA, y & 255, (y >> 8) & 255,
                                      0xBB, block & 255, (block >> 8) & 255, 0x9A, off & 255, (off >> 8) & 255,
                                      seg & 255, (seg >> 8) & 255, 0xCB];
                        o.mem.write(codePhys, stub);
                        window.__tsrBaseline = window.__tsrAll.length;
                        const rb = Array.from(o.mem.read(codePhys, 15));
                        return { codePhys, origCode, origA89, stubOk: rb.every((v, i) => v === stub[i]) };
                    }""", [ef_num, blk])
                    report["injected"].append({"op": "patch_8050_call_story_read_graphic", "ef": ef_num, "block": blk, **info})

                    found_ev = None
                    try:
                        pd_tsr.tap(290, 85)
                        pd_tsr.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 10; }", 10)
                        time.sleep(0.3)
                        pd_tsr.page.evaluate("""() => {
                            const b = document.querySelector('#facility-menu .menu-item');
                            if (b && !b.disabled) b.click();
                        }""")
                        t_end = time.time() + 18
                        while time.time() < t_end:
                            hits = pd_tsr.page.evaluate("""(arg) => window.__tsrAll.slice(window.__tsrBaseline || 0).filter(e => e.x === 333 && e.y === 44 && e.id === arg.blk)""", {"blk": blk})
                            if hits:
                                found_ev = hits[-1]
                                break
                            time.sleep(0.08)
                    finally:
                        # Always restore original code bytes and DGROUP[0xA89] immediately
                        rr = pd_tsr.page.evaluate("""([codePhys, origCode, origA89]) => {
                            const o = window.__DOS__.observer;
                            o.mem.write(codePhys, origCode);
                            const dsBase = (o.exeBase + 0x3815) << 4;
                            o.mem.write(dsBase + 0xa89, [origA89]);
                            const rb = Array.from(o.mem.read(codePhys, 15));
                            const ra = o.readDgroup(0xa89, 1)[0];
                            return { codeRestored: rb.every((v, i) => v === origCode[i]), a89Restored: ra === origA89 };
                        }""", [info["codePhys"], info["origCode"], info["origA89"]])
                        report["injected"].append({"op": "restore_8050_and_a89", **rr})
                    tsr_samples.append({"targetEf": ef_num, "targetBlock": blk, "found": bool(found_ev), "event": found_ev})

                tsr_ok = len(tsr_samples) == 4 and all(
                    s["found"] and s["event"] and s["event"]["caller"] == "2E09:3E22"
                    and s["event"]["ef"] == s["targetEf"] and s["event"]["id"] == s["targetBlock"]
                    and s["event"]["x"] == 333 and s["event"]["y"] == 44 for s in tsr_samples
                )
                check("live_tsr_observe", "real TSR draw_graphic breakpoint from story_read_graphic yields caller=2E09:3E22, valid eventFile and pixel x=333 (not x*8)",
                      tsr_ok, json.dumps(tsr_samples, ensure_ascii=False)[:260])
                check("live_tsr_observe", "all 15-byte test code stubs and 0xA89 bytes restored to original values",
                      all(i.get("codeRestored", True) and i.get("a89Restored", True) for i in report["injected"] if i["op"] == "restore_8050_and_a89"))
                check("live_tsr_observe", "zero console/page errors during TSR stub capture", len(pd_tsr.errors) == 0, str(pd_tsr.errors[:3]))
            finally:
                pd_tsr.close()

            # Layer C2b: clean real story scene -> feed real-TSR-derived events into app model.ingest -> WebGL oil render
            pd_app = PD(env, query="nosave=1")
            try:
                assert pd_app.boot_title(90)
                ng_ok_a = pd_app.do_new_game(0)
                assert ng_ok_a
                sc_a = pd_app.walk_to_door_via_ui(0, ("story",), timeout=75)
                check("live_app_cg", "clean story context entered real door-0 story scene for model/WebGL check", sc_a == "story", f"scene={sc_a}")

                rendered_c1 = []
                for smp in tsr_samples:
                    if not smp["found"]:
                        continue
                    ef_num = smp["event"]["ef"]
                    blk = smp["event"]["id"]
                    expected_key = emap.get(f"{ef_num}:{blk}")
                    payload = {
                        "kind": "hook", "hook": "draw_graphic", "seq": 1, "ticks": 0,
                        "caller": "2E09:3E22", "graphicId": blk, "eventFile": ef_num, "x": 112, "y": 24,
                    }
                    report.setdefault("testEventBusInjections", []).append({"op": "model_ingest_via_ingestTestEvents", "payload": payload, "expectedKey": expected_key})
                    pd_app.page.evaluate("""(ev) => window.__REMASTER__.ingestTestEvents([ev])""", payload)

                    t_end = time.time() + 10
                    loaded_ok = False
                    stable_n = 0
                    while time.time() < t_end:
                        st = pd_app.page.evaluate("""(expKey) => {
                            const s = window.__REMASTER__.getSnapshot();
                            return { bg: s.backdropKey, cov: s.covered, fb: window.__REMASTER__.isFallbackVisible(),
                                     loaded: window.__REMASTER__.getAssetStats().loadedBundles, sc: s.scene };
                        }""", expected_key)
                        if st["bg"] == expected_key and st["cov"] and not st["fb"]:
                            stable_n += 1
                            if expected_key in st["loaded"]:
                                loaded_ok = True
                                if stable_n >= 2:
                                    break
                        time.sleep(0.25)
                    shot_p = os.path.join(RENDER_DIR, f"live_app_{expected_key}.png")
                    pd_app.page.screenshot(path=shot_p)
                    if loaded_ok and stable_n >= 2:
                        rendered_c1.append({"key": expected_key, "screenshot": shot_p, "loadedWebGL": loaded_ok, "stableSamples": stable_n})

                report["liveRenderedStoryCgs"] = rendered_c1
                distinct_rendered = sorted({r["key"] for r in rendered_c1})
                check("live_app_cg", "app model.ingest + sceneRenderer renders >=3 distinct story_ev_* oil backgrounds (covered, stable, WebGL loaded)",
                      len(distinct_rendered) >= 3, f"rendered={distinct_rendered}")

                # Non-CG draw_graphic must clear active C1 story backdrop (no sticky residue on subsequent non-CG story pages)
                last_bg = pd_app.snap()["backdropKey"]
                non_cg_ev = {"kind": "hook", "hook": "draw_graphic", "seq": 2, "ticks": 0, "caller": "1FD9:1234", "graphicId": 22, "x": 104, "y": 136}
                report["testEventBusInjections"].append({"op": "non_cg_draw_graphic_clear_test", "payload": non_cg_ev})
                pd_app.page.evaluate("""(ev) => window.__REMASTER__.ingestTestEvents([ev])""", non_cg_ev)
                time.sleep(0.6)
                after_clear = pd_app.snap()
                check("live_app_cg", "non-CG draw_graphic clears story_ev_* backdrop (no sticky residue on later text pages)",
                      not after_clear["backdropKey"].startswith("story_ev_"), f"last={last_bg} -> after={after_clear['backdropKey']}")

                # Layer C2c: non-vacuous real DOM mount + layout checks for #inline-cg-card (C2 story_g_58)
                bw_deadline = time.time() + 12
                bw_ready = False
                while time.time() < bw_deadline:
                    s_bw = pd_app.snap()
                    if s_bw["scene"] == "story" and s_bw["waitState"]["boxWaiting"] and not s_bw["menu"]["open"]:
                        bw_ready = True
                        break
                    time.sleep(0.2)
                check("live_inline_cg_dom", "real story text box reached boxWaiting without sending keys", bw_ready)
                if bw_ready:
                    c2_ev = {"kind": "hook", "hook": "draw_graphic", "seq": 3, "ticks": 0,
                             "caller": "1FD9:5678", "graphicId": 58, "x": 32, "y": 32}
                    report["testEventBusInjections"].append({"op": "c2_inline_cg_card_mount_test", "payload": c2_ev, "expectedInlineCgKey": "story_g_58"})
                    pd_app.page.evaluate("""(ev) => window.__REMASTER__.ingestTestEvents([ev])""", c2_ev)
                    card_ok = False
                    c_deadline = time.time() + 6
                    while time.time() < c_deadline:
                        st_c = pd_app.page.evaluate("""() => {
                            const s = window.__REMASTER__.getSnapshot();
                            const cc = document.getElementById('inline-cg-card');
                            const img = cc ? cc.querySelector('img') : null;
                            return { il: s.inlineCgKey, card: !!cc, imgOk: !!(img && img.complete && img.naturalWidth > 0),
                                     w: cc ? cc.getBoundingClientRect().width : 0 };
                        }""")
                        if st_c["il"] == "story_g_58" and st_c["card"] and st_c["imgOk"] and st_c["w"] >= 150:
                            card_ok = True
                            break
                        time.sleep(0.15)
                    check("live_inline_cg_dom", "#inline-cg-card actually mounts in DOM with decoded story_g_58 image (non-vacuous)",
                          card_ok, json.dumps(st_c))

                    if card_ok:
                        pd_app.page.evaluate("() => { window.__cgCardRef = document.getElementById('inline-cg-card'); }")
                        time.sleep(0.8)
                        same_node = pd_app.page.evaluate("() => document.getElementById('inline-cg-card') === window.__cgCardRef")
                        check("live_inline_cg_dom", "#inline-cg-card DOM node identity is stable across overlay re-renders (section key = cgKey only)",
                              bool(same_node))

                        for label, vw, vh in (("desktop", 1280, 720), ("mobile_landscape", 844, 390), ("mobile_portrait", 390, 844)):
                            pd_app.page.set_viewport_size({"width": vw, "height": vh})
                            time.sleep(0.6)
                            lay = pd_app.page.evaluate("""() => {
                                const cc = document.getElementById('inline-cg-card');
                                const cw = document.getElementById('dialogue-wrap');
                                let overlap = -1, wr = 0, cr = null;
                                if (cc && cw) {
                                    const a = cw.getBoundingClientRect(), b = cc.getBoundingClientRect();
                                    cr = { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
                                    overlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
                                            * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
                                }
                                return { layout: document.documentElement.dataset.layout, cardPresent: !!cc, overlap, cr, stageH: window.innerHeight };
                            }""")
                            shot_cg = os.path.join(RENDER_DIR, f"live_inline_cg_{label}.png")
                            pd_app.page.screenshot(path=shot_cg)
                            check("live_inline_cg_dom",
                                  f"#inline-cg-card present, non-zero size and zero overlap with #dialogue-wrap on {label} ({vw}x{vh})",
                                  bool(lay["cardPresent"] and lay["cr"] and lay["cr"]["w"] >= 100 and lay["cr"]["h"] >= 50
                                       and lay["overlap"] == 0 and lay["cr"]["bottom"] <= vh + 2 and lay["cr"]["top"] >= -2),
                                  f"layout={lay['layout']} overlap={lay['overlap']} rect={lay['cr']} shot={shot_cg}")

                        pd_app.page.set_viewport_size({"width": 1280, "height": 720})
                        time.sleep(0.4)
                        clear_c2_ev = {"kind": "hook", "hook": "draw_graphic", "seq": 4, "ticks": 0,
                                       "caller": "1FD9:5678", "graphicId": 22, "x": 32, "y": 32}
                        report["testEventBusInjections"].append({"op": "c2_inline_cg_card_unmount_test", "payload": clear_c2_ev})
                        pd_app.page.evaluate("""(ev) => window.__REMASTER__.ingestTestEvents([ev])""", clear_c2_ev)
                        unmount_ok = False
                        u_deadline = time.time() + 5
                        while time.time() < u_deadline:
                            u_st = pd_app.page.evaluate("() => ({ il: window.__REMASTER__.getSnapshot().inlineCgKey, card: !!document.getElementById('inline-cg-card') })")
                            if u_st["il"] is None and not u_st["card"]:
                                unmount_ok = True
                                break
                            time.sleep(0.15)
                        check("live_inline_cg_dom", "non-C2 draw_graphic sets inlineCgKey=null and unmounts #inline-cg-card from DOM",
                              unmount_ok, json.dumps(u_st))
                check("live_app_cg", "zero console/page errors during app model.ingest CG renders", len(pd_app.errors) == 0, str(pd_app.errors[:3]))
            finally:
                pd_app.close()

            # Layer C3: independent clean door-0 story read-through via UI (zero injection) -> no backdrop residue
            pd2 = PD(env, query="nosave=1")
            try:
                assert pd2.boot_title(90)
                ng_ok2 = pd2.do_new_game(0)
                check("live_clean_story", "clean story context starts fresh hero-0 game into Lisbon townFree",
                      ng_ok2 and pd2.snap()["hud"]["portIndex"] == 0, f"ngOk={ng_ok2} port={pd2.snap()['hud']['portIndex']}")
                pd2.page.evaluate("""() => {
                    window.__storyBgLog = [];
                    window.__bgTimer = setInterval(() => {
                        const s = window.__REMASTER__.getSnapshot();
                        const cw = document.getElementById('dialogue-wrap');
                        const cc = document.getElementById('inline-cg-card');
                        let overlap = 0;
                        if (cw && cc) {
                            const a = cw.getBoundingClientRect(), b = cc.getBoundingClientRect();
                            overlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
                        }
                        window.__storyBgLog.push({ sc: s.scene, bg: s.backdropKey, cov: s.covered, il: s.inlineCgKey, overlap });
                    }, 150);
                }""")
                entered, story_seen, lines = pd2.follow_door_episode(0, None, timeout=110)
                bg_log = pd2.page.evaluate("""() => { clearInterval(window.__bgTimer); return window.__storyBgLog; }""")
                story_rows = [r for r in bg_log if r["sc"] == "story"]
                max_overlap = max((r["overlap"] for r in bg_log), default=0)
                check("live_clean_story", "door-0 story episode triggered & read through cleanly via UI",
                      bool(story_seen), f"storySeen={story_seen} entered={entered} storySamples={len(story_rows)} lines={len(lines)}")
                check("live_clean_story", "clean door-0 episode (no C2 graphic) never mounts a stray #inline-cg-card and has zero overlap",
                      max_overlap == 0 and not any(r["il"] for r in bg_log), f"maxOverlap={max_overlap} inlineSeen={sum(1 for r in bg_log if r['il'])}")
                end_s = pd2.snap()
                if not (end_s["scene"] == "port" and end_s["waitState"]["townFree"]):
                    pd2.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.waitState.townFree; }", timeout=30)
                    end_s = pd2.snap()
                s1_bg = end_s["backdropKey"]
                time.sleep(2.0)
                end_s2 = pd2.snap()
                check("live_clean_story", "after story returns to townFree, backdrop restores to townBackdropKey and stays stable 2s",
                      end_s["scene"] == "port" and end_s["waitState"]["townFree"] and end_s2["backdropKey"] == end_s2["townBackdropKey"] == s1_bg
                      and end_s2["inlineCgKey"] is None and end_s2["covered"],
                      f"bg={end_s2['backdropKey']} town={end_s2['townBackdropKey']} inline={end_s2['inlineCgKey']}")
                check("live_clean_story", "zero console/page errors in clean story flow", len(pd2.errors) == 0, str(pd2.errors[:3]))
            finally:
                pd2.close()
                env.close()

        report["allPass"] = all(c["ok"] for c in report["checks"])
    except Exception as e:
        import traceback
        report["fatal"] = traceback.format_exc()[-1500:]
        print("[FATAL]", report["fatal"], flush=True)
    finally:
        if proc is not None:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
            except Exception:
                pass
            time.sleep(1)
        shutil.rmtree(tmpdir, ignore_errors=True)
        with open(REPORT_P, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=1)
    total = len(report["checks"])
    passed = sum(1 for c in report["checks"] if c["ok"])
    print(f"SUMMARY: {passed}/{total} passed, allPass={report['allPass']}, report={REPORT_P}", flush=True)
    return 0 if report["allPass"] and passed == total and total > 0 else 1


if __name__ == "__main__":
    sys.exit(main())
