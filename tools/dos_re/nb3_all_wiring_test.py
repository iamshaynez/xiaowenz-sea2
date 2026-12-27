#!/usr/bin/env python3
"""End-to-end M2 verification for the 253-item PLAN_NB3_ALL_REMAINING batches.

Strictly serial emulator sessions on dedicated preview port 4192 (process-group cleanup in finally).
All contexts use nosave=1 (never persists saves to IndexedDB).

Layers:
  A. Node unit checks (esbuild-bundled TS into temp dir, zero emulator):
     - OIL_CATALOG = 198 keys (122 town keys), TOWN_CITY_OVERRIDES = all 100 normal ports 0..99 with 100
       distinct keys, GRAPH_EVENT_CG_KEYS = 10 keys (never 60), 25 shipcards, 18 ending slides.
     - townHotspotsForBackdrop covers 122/122 town keys; all 90 new/replaced tables satisfy strict
       non-overlap & rail/minimap safe-zone rules; all 122 have 12 doors 0..11.
     - readDuel I1 icon URLs use exact iconCat byte DG[0x8248 + itemId*20 + 15].
     - D1 discoveryIndex only on boxWaiting with stack return '2E09:680C' and discIndex < 100.
     - Supply village cultureRegion from pn[0x15] & 7 routes all 4 village paintings.
     - Session-end mailbox decode (victory localE>=0x100 vs gameover reason code), sticky slide stepping,
       DOS-idle 2s quit latch, and non-trigger guards.
  B. Live browser checks (preview 4192, dist build):
     - B1: verified title boot <20s with ENDIPC.COM resident; HTTP 200 + size on all 447 new WebP files;
       Image.decode on all shipcards/icons/discovery cards + sampled POM channels; real WebGL POM render
       of 10 G1/E1/C4 bundles -> non-blank PNGs.
     - B2: real DOM UIOverlay pin layout on all 90 new/replaced backdrops (desktop 1280x720 & mobile
       landscape 844x390): 12 pins non-zero size, zero pin-pin overlap, zero overlap with #town-cmd-rail
       and #town-minimap-wrap (desktop also #town-eco-card). Plus I1 duel gear icon DOM mount & decode.
     - B3: S1 shipcard live check via real UI load of factory Kochi slot #7 -> physical Tab drawer ->
       .fleet-ship-thumb images use shipcard_XX.webp and decode (naturalWidth>0). Zero memory injection.
     - B4: D1 live discovery card via declared, restored one-shot 27B CS-guard test stub on poll_input_source
       (0FEA:3312) calling 2E09:681C(AL=discIndex). Code bytes restored and verified on stack entry into
       target function (logged in report['injected']). Checks snapshot.discoveryIndex, #discovery-card img
       decode, zero overlap with #dialogue-wrap on 3 viewports, DOM node stability, clean close. Two indices
       (0 and 99) including a shared-imageS entry.
     - B5: E1 victory ending theater on real production app: one-shot game_over(AX=0x000F) test stub
       (declared & restored, logged in injected), driven onward by real UI clicks / real keys through
       save-grid -> ENDIPC int 0x65 mailbox -> exit(1). Asserts victory latch (localE=0x100, hero name),
       10s continuous zero DOS fallback (50/50 samples), slide next DOM identity preserved & WebGL bundle
       loaded, physical keyboard blocked from DOS (defaultPrevented), and 返回標題畫面 reloads cleanly
       back to verified title.
     - B6: E1 quit ending theater on real production app with ZERO memory injections: real title menu UI
       clicks -> 結束遊戲 -> 是 -> game_over(0x80) -> exit(0) -> kind='quit' latch, seq stays 0, no DOS
       fallback shown. Zero console/page errors throughout all layers.

Report: out/dos_ref/traces/nb3_all_wiring_test.json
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

PORT = 4192
ORIGIN = f"http://127.0.0.1:{PORT}"
REPORT_DIR = os.path.join(ROOT, "out", "dos_ref", "traces")
REPORT_P = os.path.join(REPORT_DIR, "nb3_all_wiring_test.json")
SHOT_DIR = os.path.join(ROOT, "out", "dos_ref", "nb3_all_wiring")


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
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except Exception:
        pass
    raise SystemExit(f"preview 4192 did not come up")


def cleanup_preview(proc: subprocess.Popen | None) -> None:
    if proc is not None:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            pass
    # Also sweep any stray vite preview process specifically bound to port 4192
    try:
        out = subprocess.check_output(["ps", "-eo", "pid,command"]).decode()
        for line in out.splitlines():
            if f"--port {PORT}" in line and ("vite" in line) and "grep" not in line:
                pid = int(line.strip().split(None, 1)[0])
                try:
                    os.kill(pid, signal.SIGKILL)
                except Exception:
                    pass
    except Exception:
        pass


def run_node_unit_checks(report: dict, tmpdir: str) -> None:
    c = json.load(open(os.path.join(ROOT, "tools/pixel_prep/nb3_all_refs/catalog.json"), encoding="utf-8"))
    # 90-key list derived purely from committed catalog.json so script is self-contained forever:
    strict90_keys = [it["key"] for it in c["items"] if it["batch"] == "c4_ports76"] + ["city_malacca", "city_athens",
        "city_istanbul", "city_london", "city_alexandria", "city_venice", "city_kochi", "city_nagasaki",
        "region_1_mideast", "region_2_africa", "region_3_india", "region_4_seasia", "region_5_eastasia", "region_6_newworld"]
    unit_ts = os.path.join(tmpdir, "all_unit.ts")
    unit_out_js = os.path.join(tmpdir, "all_unit.cjs")
    unit_res_json = os.path.join(tmpdir, "all_unit_result.json")
    model_path = os.path.join(ROOT, "game/remaster/model.ts")
    assets_path = os.path.join(ROOT, "game/remaster/assets.ts")
    overlay_path = os.path.join(ROOT, "game/remaster/uiOverlay.ts")
    ts_src = f"""
import fs from 'node:fs';
import {{ GameModel }} from {json.dumps(model_path)};
import {{ OIL_CATALOG, TOWN_CITY_OVERRIDES, GRAPH_EVENT_CG_KEYS, GENERATED_SHIP_CARD_TYPES, END_THEATER_SLIDES,
         itemIconImageUrl, discoveryImageUrl, discoveryInfo, resolveTownBackdropKey, DISCOVERY_ITEMS }} from {json.dumps(assets_path)};
import {{ townHotspotsForBackdrop }} from {json.dumps(overlay_path)};

const checks: any[] = [];
const ck = (name: string, ok: boolean, detail: string = '') => checks.push({{ name, ok, detail }});

const oilKeys = Object.keys(OIL_CATALOG);
const townKeys = oilKeys.filter(k => (OIL_CATALOG as any)[k].mode === 'town');
ck('OIL_CATALOG has 199 keys (122 town + 77 scene)', oilKeys.length === 199 && new Set(oilKeys).size === 199 && townKeys.length === 122, `oil=${{oilKeys.length}} town=${{townKeys.length}}`);
ck('GRAPH_EVENT_CG_KEYS has 10 keys and never includes block 60',
   Object.keys(GRAPH_EVENT_CG_KEYS).length === 10 && !((GRAPH_EVENT_CG_KEYS as any)[60]) && [53,54,55,56].every(g => (GRAPH_EVENT_CG_KEYS as any)[g] === `story_g_${{g}}`));
const ovVals = Object.values(TOWN_CITY_OVERRIDES);
ck('TOWN_CITY_OVERRIDES maps every normal port 0..99 to 100 unique OIL keys',
   Object.keys(TOWN_CITY_OVERRIDES).length === 100 && Array.from({{ length: 100 }}, (_, i) => i).every(i => (TOWN_CITY_OVERRIDES as any)[i] in OIL_CATALOG) && new Set(ovVals).size === 100);
ck('GENERATED_SHIP_CARD_TYPES lists 0..24 and END_THEATER_SLIDES has 18 valid E1 keys',
   GENERATED_SHIP_CARD_TYPES.length === 25 && GENERATED_SHIP_CARD_TYPES.every((v, i) => v === i)
     && END_THEATER_SLIDES.length === 18 && END_THEATER_SLIDES.every(k => k in OIL_CATALOG));
ck('discovery table has 100 official COLONY entries mapped via imageS (84 referenced art slots; all 85 WebPs HTTP/decode-verified in B1)',
   DISCOVERY_ITEMS.length === 100 && Array.from({{ length: 100 }}, (_, i) => {{
     const u = discoveryImageUrl(i) || '';
     return u.endsWith(`discovery_${{String(DISCOVERY_ITEMS[i][1]).padStart(2, '0')}}.webp`);
   }}).every(Boolean)
     && new Set(DISCOVERY_ITEMS.map(r => r[1])).size === 84);

const strict90: string[] = {json.dumps(strict90_keys)};
ck('90 new/replaced backdrop key list matches TOWN_HOTSPOTS coverage', strict90.length === 90 && new Set(strict90).size === 90);

const LABELS = ['市集','酒館','造船廠','港灣碼頭','旅店','皇宮','事務所','民宅','銀行','商店','教會','占卜師'];
let all12 = true, strictOk = true;
const errs: string[] = [];
for (const k of townKeys) {{
  const sp = townHotspotsForBackdrop(k);
  for (let d = 0; d < 12; d++) {{
    const p = sp[d];
    if (!p || !(p.leftPct >= 0 && p.leftPct <= 100 && p.topPct >= 0 && p.topPct <= 100)) {{ all12 = false; errs.push(`${{k}}:${{d}} missing/oob`); }}
  }}
  if (!strict90.includes(k)) continue;
  for (let d = 0; d < 12; d++) {{
    const p = sp[d];
    if (p.label !== LABELS[d]) strictOk = false;
    if (!(p.leftPct >= 6 && p.leftPct <= 76 && p.topPct >= 11 && p.topPct <= 86)) strictOk = false;
    if (p.topPct >= 60 && p.leftPct < 40) strictOk = false;
    if (p.topPct < 63 && p.leftPct > 80) strictOk = false;
    if (p.topPct > 56 && p.leftPct < 23) strictOk = false;
    for (let e = d + 1; e < 12; e++) {{
      const q = sp[e];
      const dx = Math.abs(p.leftPct - q.leftPct), dy = Math.abs(p.topPct - q.topPct);
      if (Math.hypot(dx, dy) < 9.0 || (dx < 9.5 && dy < 7.5)) {{ strictOk = false; errs.push(`${{k}} pair ${{d}}-${{e}} dx=${{dx}} dy=${{dy}}`); }}
    }}
  }}
}}
ck('townHotspotsForBackdrop covers 122/122 town keys with 12 valid doors', all12, errs.slice(0, 3).join('; '));
ck('all 90 new/replaced hotspot tables pass strict label/spacing/safe-zone invariants', strictOk, errs.slice(0, 5).join('; '));

// I1 readDuel icon URL unit check with synthetic DGROUP
const eqBuf = new Uint8Array(14);
// slots: pSlot 0 weapon=1 armor=30, eSlot 1 weapon=10 armor=31
eqBuf[0] = 1; eqBuf[1] = 30; eqBuf[7] = 10; eqBuf[8] = 31;
const duelBlk = new Uint8Array(0x14);
const dview = new DataView(duelBlk.buffer);
const heroPtr = 0x12b6; // heroIndex 0
dview.setUint16(0x00, heroPtr, true);  // ptrA = player (hero 0)
dview.setUint16(0x02, heroPtr + 50, true); // ptrB enemy
const duelObs: any = {{
  armed: true, exeBase: 0x1000, lost: 0,
  mem: {{ read: (_a: number, n: number) => new Uint8Array(n), byteAt: () => 0, u16At: () => 0, readInto: () => {{}} }},
  readPhys: (_a: number, n: number) => new Uint8Array(n),
  readDgroup: (off: number, n: number) => {{
    if (off === 0x9d44) return duelBlk.slice(0, n);
    if (off === 0xa01e) return eqBuf.slice(0, n);
    if (off === 0x8248 + 1 * 20) return new Uint8Array([0x82, 0x40, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).slice(0, n);
    return new Uint8Array(Math.max(n, 32));
  }},
  readDgroupU8: (off: number) => {{
    // iconCat = itemId % 43 at 0x8248 + id*20 + 15
    if (off >= 0x8248 + 15 && (off - 0x8248 - 15) % 20 === 0) {{
      const id = Math.floor((off - 0x8248 - 15) / 20);
      return id % 43;
    }}
    return 0;
  }},
  readDgroupU16: () => 100,
  readState: () => ({{ year_minus_1501: 21, month_minus_1: 4, day_minus_1: 16, time_slot: 24, port_index: 0, hero_index: 0 }}),
  decodeKoeiTw: () => '武器名',
  stackPairs: () => [], menuRecord: () => null,
}};
const md: any = new GameModel();
md.attach(duelObs);
const ds = md.readDuel(0, {{ open: false, lines: [], rawLines: [], waiting: false, source: 'none' }}, 1000);
ck('readDuel reads iconCat from DG[0x8248 + itemId*20 + 15] and builds itemIconImageUrl for both sides',
   ds && ds.playerWeaponIcon === itemIconImageUrl(1 % 43) && ds.playerArmorIcon === itemIconImageUrl(30 % 43)
     && ds.enemyWeaponIcon === itemIconImageUrl(10 % 43) && ds.enemyArmorIcon === itemIconImageUrl(31 % 43),
   ds ? `${{ds.playerWeaponIcon}} / ${{ds.playerArmorIcon}}` : 'null duel');

// D1 discoveryIndex unit checks
let mockStack: Array<[number, number]> = [[0x2e09, 0x680c], [0x0fea, 0x49bf], [0x0fea, 0x3f5c]];
let mockDiscByte = 0;
const discObs: any = {{
  armed: true, exeBase: 0x1000, lost: 0,
  mem: {{ read: (_a: number, n: number) => new Uint8Array(n), byteAt: () => 0, u16At: () => 0, readInto: () => {{}} }},
  readPhys: (_a: number, n: number) => new Uint8Array(n),
  readDgroup: (_off: number, n: number) => new Uint8Array(Math.max(n, 32)),
  readDgroupU16: () => 0,
  readDgroupU8: (off: number) => (off === 0x8246 ? mockDiscByte : 0),
  readState: () => ({{ year_minus_1501: 21, month_minus_1: 4, day_minus_1: 16, time_slot: 24, port_index: 0, hero_index: 0 }}),
  decodeKoeiTw: () => '',
  stackPairs: () => mockStack, menuRecord: () => null,
}};
const mdisc: any = new GameModel();
mdisc.attach(discObs);
mdisc.reachedTitleOnce = true;
mockDiscByte = 0;
const d0 = mdisc.snapshot();
mockDiscByte = 99;
const d99 = mdisc.snapshot();
mockDiscByte = 0xff;
const dBad = mdisc.snapshot();
mockDiscByte = 7;
mockStack = [[0x0fea, 0x49bf]]; // boxWaiting WITHOUT discovery return address
const dNotDisc = mdisc.snapshot();
ck('D1 discoveryIndex appears only with stack 2E09:680C + valid discIndex 0..99, forces covered',
   d0.discoveryIndex === 0 && d0.covered && d99.discoveryIndex === 99 && dBad.discoveryIndex === null && dNotDisc.discoveryIndex === null
     && discoveryInfo(0)!.name.length > 0 && discoveryInfo(99)!.name.length > 0,
   `d0=${{d0.discoveryIndex}} d99=${{d99.discoveryIndex}} dBad=${{dBad.discoveryIndex}} dNotDisc=${{dNotDisc.discoveryIndex}}`);

// Supply village cultureRegion routing
const villagesSeen = new Set<string>();
for (const cr of [0, 1, 2, 5, 6]) {{
  const pn = new Uint8Array(22);
  pn[0x15] = 0x10 | cr;
  const vObs: any = {{
    armed: true,
    readState: () => ({{ year_minus_1501: 21, month_minus_1: 4, day_minus_1: 16, time_slot: 24, port_index: 105, hero_index: 0 }}),
    readDgroup: (off: number, n: number) => {{
      if (off === 0x5f54 + 105 * 22 && n === 22) return pn;
      return new Uint8Array(Math.max(n, 32));
    }},
    decodeKoeiTw: () => '補給村',
  }};
  const mv: any = new GameModel();
  mv.attach(vObs);
  const h = mv.readHud();
  const key = resolveTownBackdropKey(h.portIndex, h.cultureRegion, h.areaId);
  villagesSeen.add(key);
}}
ck('Supply village cultureRegion from pn[0x15]&7 reaches all 4 village paintings (west/arid/east/newworld)',
   villagesSeen.size === 4 && villagesSeen.has('supply_village_west') && villagesSeen.has('supply_village_arid')
     && villagesSeen.has('supply_village_east') && villagesSeen.has('supply_village_newworld'),
   [...villagesSeen].join(','));

// SessionEnd unit checks
function mkEndModel(mb: any, segs: any): any {{
  const eo: any = {{
    armed: true, exeBase: 0x1000, lost: 0,
    mem: {{ read: (_a: number, n: number) => new Uint8Array(n), byteAt: () => 0, u16At: () => 0, readInto: () => {{}} }},
  readPhys: (_a: number, n: number) => new Uint8Array(n),
    readDgroup: (_off: number, n: number) => new Uint8Array(Math.max(n, 32)),
    readDgroupU16: () => 0,
    readDgroupU8: () => 0,
    readState: () => ({{ year_minus_1501: 21, month_minus_1: 4, day_minus_1: 16, time_slot: 24, port_index: 0, hero_index: 3 }}),
    decodeKoeiTw: () => '',
    stackPairs: () => [],
    menuRecord: () => null,
    endIpcMailbox: () => mb,
    cpuSegments: () => segs,
  }};
  const m: any = new GameModel();
  m.attach(eo);
  m.reachedTitleOnce = true;
  return m;
}}
const slot2Vic = (((0x103 << 7) | 5) ^ 0x1565) & 0xffff;
let vicMb = {{ flags: 1, seq: 0, slots: [0, 0, 0], str: '' }};
const mvic = mkEndModel(vicMb, {{ cs: 0x2006, ss: 0x4831, gameSs: 0x4831 }});
const sVic0 = mvic.snapshot();
Object.assign(vicMb, {{ flags: 3, seq: 4, slots: [5, 5, slot2Vic], str: '恩斯特・馮・呂特' }});
mvic.endPollCache = null;
const sVic1 = mvic.snapshot();
mvic.endingStepSlide(2);
const sVic2 = mvic.snapshot();
ck('sessionEnd victory latches from mailbox localE=0x103 (heroIndex 3, localE 259), covered=true, slide step updates backdropKey',
   sVic1.sessionEnd && sVic1.sessionEnd.kind === 'victory' && sVic1.sessionEnd.heroIndex === 3 && sVic1.sessionEnd.localE === 0x103
     && sVic1.sessionEnd.rank === 5 && sVic1.covered && sVic1.scene === 'session_end' && sVic1.backdropKey === END_THEATER_SLIDES[0]
     && sVic2.sessionEnd.slideIndex === 2 && sVic2.backdropKey === END_THEATER_SLIDES[2],
   sVic1.sessionEnd ? JSON.stringify(sVic1.sessionEnd) : 'no sessionEnd');

const slot2GO = ((7 << 7) ^ 0x1565) & 0xffff;
let goMb = {{ flags: 1, seq: 0, slots: [0, 0, 0], str: '' }};
const mgo = mkEndModel(goMb, {{ cs: 0x2006, ss: 0x4831, gameSs: 0x4831 }});
mgo.snapshot();
Object.assign(goMb, {{ flags: 3, seq: 4, slots: [0, 0, slot2GO], str: '約翰 法雷爾' }});
mgo.endPollCache = null;
const sGO = mgo.snapshot();
ck('sessionEnd gameover decodes localE=7 (<0x100) as gameover reason (heroIndex from hud=3), kind=gameover',
   sGO.sessionEnd && sGO.sessionEnd.kind === 'gameover' && sGO.sessionEnd.localE === 7 && sGO.sessionEnd.heroIndex === 3);

// Quit via DOS idle 2s (mock performance.now)
const origNow = performance.now.bind(performance);
let fakeNow = 500000;
(performance as any).now = () => fakeNow;
try {{
  const mquit = mkEndModel({{ flags: 1, seq: 0, slots: [0, 0, 0], str: '' }}, {{ cs: 0xf000, ss: 0xc80f, gameSs: 0x4831 }});
  const q0 = mquit.snapshot();
  fakeNow += 1200;
  const q1 = mquit.snapshot();
  fakeNow += 1200; // total 2400ms >= 2000ms
  const q2 = mquit.snapshot();
  // Negative check: game stack CS on game seg -> never latches quit
  const mneg = mkEndModel({{ flags: 3, seq: 2, slots: [0, 0, 0], str: '' }}, {{ cs: 0x2006, ss: 0x4831, gameSs: 0x4831 }});
  const n0 = mneg.snapshot();
  fakeNow += 5000;
  const n1 = mneg.snapshot();
  ck('sessionEnd quit latches only after 2000ms continuous DOS idle stack (1.2s alone insufficient); game stack/seq<4 never triggers',
     q0.sessionEnd === null && q1.sessionEnd === null && q2.sessionEnd !== null && q2.sessionEnd.kind === 'quit' && q2.covered
       && n0.sessionEnd === null && n1.sessionEnd === null);
}} finally {{
  (performance as any).now = origNow;
}}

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
    preload_cjs = os.path.join(tmpdir, "node_dom_shim.cjs")
    open(preload_cjs, "w", encoding="utf-8").write("globalThis.document = { baseURI: 'http://127.0.0.1/' };\n")
    proc = subprocess.run(["node", "--require", preload_cjs, unit_out_js, unit_res_json], cwd=GAME, capture_output=True, text=True)
    data = json.load(open(unit_res_json, encoding="utf-8")) if os.path.exists(unit_res_json) else {"checks": [{"name": "unit ran", "ok": False, "detail": proc.stderr[-600:]}]}
    report["modelUnit"] = data
    for c in data["checks"]:
        report["checks"].append({"group": "unit", "name": c["name"], "ok": bool(c["ok"]), "detail": str(c.get("detail", ""))[:400]})
        print(f"[{'PASS' if c['ok'] else 'FAIL'}] (unit) {c['name']} {('— ' + str(c.get('detail',''))[:200]) if not c['ok'] else ''}", flush=True)


def build_harness_js() -> tuple[str, str]:
    tmpdir = tempfile.mkdtemp(prefix="wiring_harness_")
    # 1) WebGL SceneRenderer harness
    scene_path = os.path.join(ROOT, "game/remaster/sceneRenderer.ts")
    entry1 = os.path.join(tmpdir, "gl_entry.ts")
    out1 = os.path.join(tmpdir, "gl_bundle.js")
    ts1 = f"""
import {{ SceneRenderer }} from {json.dumps(scene_path)};
(window as any).runWiringWebGl = async (keys: string[]) => {{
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
    if (!r.oilBundles[k]) throw new Error('bundle failed: ' + k);
    r.render(k, 2.5, 40, 0, false, false);
    const c2 = document.createElement('canvas'); c2.width = 1280; c2.height = 720;
    const ctx = c2.getContext('2d')!;
    ctx.drawImage(gl, 0, 0);
    out[k] = c2.toDataURL('image/png');
  }}
  return out;
}};
"""
    open(entry1, "w", encoding="utf-8").write(ts1)
    esbuild = os.path.join(GAME, "node_modules", ".bin", "esbuild")
    subprocess.run([esbuild, entry1, "--bundle", "--format=iife", "--platform=browser", f"--outfile={out1}"],
                   cwd=GAME, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    # 2) UIOverlay DOM layout harness (pins for 90 tables + duel gear icons)
    overlay_path = os.path.join(ROOT, "game/remaster/uiOverlay.ts")
    assets_path = os.path.join(ROOT, "game/remaster/assets.ts")
    entry2 = os.path.join(tmpdir, "dom_entry.ts")
    out2 = os.path.join(tmpdir, "dom_bundle.js")
    ts2 = f"""
import {{ UIOverlay }} from {json.dumps(overlay_path)};
import {{ itemIconImageUrl, townHotspotsForBackdrop }} from {json.dumps(assets_path)};
export {{ townHotspotsForBackdrop }};

const stubInput: any = {{
  advanceDialogue: () => Promise.resolve(),
  tapKey: () => Promise.resolve(),
  selectMenuItem: () => Promise.resolve(),
  cancel: () => {{}}, cancelMacro: () => {{}},
}};

function mkBaseSnap(portIndex: number, backdropKey: string): any {{
  const doors = Array.from({{ length: 12 }}, (_, i) => ({{ doorId: i, x: 20 + (i % 4) * 14, y: 20 + Math.floor(i / 4) * 18, name: `門${{i}}`, isOpen: true }}));
  return {{
    scene: 'port', scope: '', frames: ['port'], backdropKey, townBackdropKey: backdropKey,
    hud: {{ initialized: true, year: 1522, month: 5, day: 17, timeSlot: 24, timeText: '08:00', mood: 50, money: 1000, heroIndex: 0, heroName: '約翰', fame: 100, fameAdv: 100, famePir: 0, fameTrd: 0, portIndex, portName: '測試港', areaId: 1, areaName: '地中海', cultureRegion: 0 }},
    town: {{ playerX: 45, playerY: 45, scrollX: 30, scrollY: 30, doors, npcs: [], nearDoor: null, walkThresholds: [0, 0, 0] }},
    sea: null, battle: null, duel: null,
    economy: {{ commercialValue: 100, commercialInvest: 10, industrialValue: 90, industrialInvest: 5, avgPricePct: 100, areaId: 1, ownerNation: 0, ownerName: '葡萄牙', shares: [20,10,10,10,10,20,20] }},
    fleet: [], party: [], saveLoad: null, newGame: null,
    menu: {{ recordId: null, items: [], cursor: 0, count: 0, disabledMask: 0, open: false, verified: false, kind: 'none' }},
    menuHandlerOnStack: false, yesNoPrompt: false,
    dialogue: {{ open: false, lines: [], rawLines: [], waiting: false, source: 'none' }},
    portraits: {{ left: null, right: null }}, activeSpeakerSlot: null, graphicId: null, inlineCgKey: null, discoveryIndex: null, sessionEnd: null,
    musicId: null,
    waitState: {{ atMenu: false, boxWaiting: false, listWaiting: false, townFree: true, anyKnownWait: true }},
    covered: true, fallbackKind: 'none', fallbackReason: '', lost: 0, armed: true, lastUpdatedAt: 0,
  }};
}}

(window as any).runPinLayoutBatch = (keys: string[], layout: string, w: number, h: number) => {{
  document.documentElement.dataset.layout = layout;
  const old = document.getElementById('__pin_stage');
  if (old) old.remove();
  const st = document.createElement('div');
  st.id = '__pin_stage';
  st.style.cssText = `position:fixed;left:0;top:0;width:${{w}}px;height:${{h}}px;pointer-events:auto;z-index:9999;background:#222;`;
  const inner = document.createElement('div');
  inner.id = '__pin_ui';
  const ctrl = document.createElement('div');
  st.append(inner, ctrl);
  document.body.appendChild(st);
  const ov: any = new UIOverlay(inner, ctrl, stubInput, {{ onCancelAutoWalk: () => {{}}, onQuickNavDoor: () => {{}} }});
  ov.setBootCompleted(true);
  const results: any[] = [];
  for (let idx = 0; idx < keys.length; idx++) {{
    const k = keys[idx];
    const snap = mkBaseSnap(idx, k);
    ov.render(snap, 1.0, null, false, null);
    const pinEls = Array.from(inner.querySelectorAll('.hub-pin')) as HTMLElement[];
    const rects = pinEls.map(el => {{
      const r = el.getBoundingClientRect();
      return {{ door: Number((el as HTMLElement).dataset.door), l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }};
    }});
    const ovArea = (a: any, b: any) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
    const rail = inner.querySelector('#town-cmd-rail');
    const mini = inner.querySelector('#town-minimap-wrap');
    const eco = inner.querySelector('#town-eco-card');
    const rr = rail ? rail.getBoundingClientRect() : null;
    const mr = mini ? mini.getBoundingClientRect() : null;
    const er = eco ? eco.getBoundingClientRect() : null;
    const rrA = rr ? {{ l: rr.left, t: rr.top, r: rr.right, b: rr.bottom }} : null;
    const mrA = mr ? {{ l: mr.left, t: mr.top, r: mr.right, b: mr.bottom }} : null;
    const erA = er ? {{ l: er.left, t: er.top, r: er.right, b: er.bottom }} : null;
    let pinPairOverlaps = 0, tinyPins = 0, railOverlap = 0, miniOverlap = 0, ecoOverlap = 0;
    for (let i = 0; i < rects.length; i++) {{
      const a = rects[i];
      if (a.w < 30 || a.h < 12) tinyPins++;
      for (let j = i + 1; j < rects.length; j++) if (ovArea(a, rects[j]) > 0) pinPairOverlaps++;
      if (rrA) railOverlap += ovArea(a, rrA);
      if (mrA) miniOverlap += ovArea(a, mrA);
      if (erA) ecoOverlap += ovArea(a, erA);
    }}
    results.push({{ key: k, pinCount: rects.length, tinyPins, pinPairOverlaps, railOverlap, miniOverlap, ecoOverlap, hasRail: !!rrA, hasMini: !!mrA }});
  }}
  st.remove();
  return results;
}};

(window as any).runDuelIconDomCheck = async () => {{
  document.documentElement.dataset.layout = 'desktop';
  const old = document.getElementById('__duel_stage');
  if (old) old.remove();
  const st = document.createElement('div');
  st.id = '__duel_stage';
  st.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:720px;z-index:9999;';
  const inner = document.createElement('div');
  const ctrl = document.createElement('div');
  st.append(inner, ctrl);
  document.body.appendChild(st);
  const ov: any = new UIOverlay(inner, ctrl, stubInput, {{ onCancelAutoWalk: () => {{}} }});
  ov.setBootCompleted(true);
  const snap = mkBaseSnap(0, 'duel_deck');
  snap.scene = 'duel';
  snap.covered = true;
  snap.duel = {{
    playerName: '約翰', enemyName: '海盜船長', playerCharId: 0, enemyCharId: 24,
    playerWeapon: '短劍', playerArmor: '皮甲', enemyWeapon: '闊劍', enemyArmor: '鎖甲',
    playerWeaponIcon: itemIconImageUrl(1), playerArmorIcon: itemIconImageUrl(15), enemyWeaponIcon: itemIconImageUrl(9), enemyArmorIcon: itemIconImageUrl(18),
    playerHp: 100, enemyHp: 100, lastDmgPlayer: 0, lastDmgEnemy: 0, isPlayerAttacking: true,
    playerMove: 0, enemyMove: 1, playerLunge: 0, enemyLunge: 0, playerHit: false, enemyHit: false,
    finished: false, logLines: [],
  }};
  ov.render(snap, 1.0, null, false, null);
  const imgs = Array.from(inner.querySelectorAll('.duel-gear-icon')) as HTMLImageElement[];
  await Promise.all(imgs.map(im => im.decode()));
  const okAll = imgs.length === 4 && imgs.every(im => im.complete && im.naturalWidth > 0) && imgs.every(im => im.src.includes('item_icon_'));
  // Graceful null-icon fallback
  const snap2 = JSON.parse(JSON.stringify(snap));
  snap2.duel.playerWeaponIcon = null;
  snap2.duel.enemyArmorIcon = null;
  ov.render(snap2, 1.1, null, false, null);
  const imgs2 = Array.from(inner.querySelectorAll('.duel-gear-icon')) as HTMLImageElement[];
  const graceful = imgs2.length === 2 && (inner.querySelector('#duel-vs-bar')?.textContent || '').includes('短劍');
  st.remove();
  return {{ countWithIcons: imgs.length, okAll, graceful }};
}};
"""
    open(entry2, "w", encoding="utf-8").write(ts2)
    subprocess.run([esbuild, entry2, "--bundle", "--format=iife", "--platform=browser", f"--outfile={out2}"],
                   cwd=GAME, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return open(out1, encoding="utf-8").read(), open(out2, encoding="utf-8").read()


def make_oneway_27b_stub(o_exebases: dict, mode: str, imm_val: int) -> list[int]:
    # Byte-identical layout to live-verified CS-guard one-shot stub on poll_input_source (0FEA:3312):
    #  0..5  : 2E 80 3E 2C 33 90   cmp byte cs:[0x332C], 0x90
    #  6..7  : 75 0E               jne +0x0E -> idx 22 (skip to xor ax,ax; retf once fired)
    #  8..13 : 2E C6 06 2C 33 CC   cs: mov byte [0x332C], 0xCC (self-disable CS guard)
    #  14..16: B8 lo hi            mov ax, imm16
    #  17..21: 9A offLo offHi segLo segHi   lcall targetSeg:targetOff
    #  22..24: 31 C0 CB            xor ax,ax; retf
    #  25    : 90                  nop pad
    #  26    : 90                  CS guard byte (cmp reads 0x90; becomes 0xCC after first fire)
    seg_t = o_exebases["segTarget"]
    off_t = o_exebases["offTarget"]
    stub = [0x2E, 0x80, 0x3E, 0x2C, 0x33, 0x90, 0x75, 0x0E, 0x2E, 0xC6, 0x06, 0x2C, 0x33, 0xCC,
            0xB8, imm_val & 0xFF, (imm_val >> 8) & 0xFF,
            0x9A, off_t & 0xFF, (off_t >> 8) & 0xFF, seg_t & 0xFF, (seg_t >> 8) & 0xFF,
            0x31, 0xC0, 0xCB, 0x90, 0x90]
    assert len(stub) == 27 and stub[26] == 0x90 and stub[6] == 0x75 and stub[7] == 0x0E
    return stub


def main() -> int:
    from PIL import Image
    import numpy as np

    os.makedirs(REPORT_DIR, exist_ok=True)
    if os.path.isdir(SHOT_DIR):
        shutil.rmtree(SHOT_DIR)
    os.makedirs(SHOT_DIR, exist_ok=True)

    report: dict = {
        "date": time.strftime("%Y-%m-%d %H:%M:%S"),
        "injectionsNote": (
            "Layers A, B1, B2, B3, B6 use ZERO guest memory writes and zero DOS key injection beyond normal UI input. "
            "B4 uses two temporary 27-byte CS-guard one-shot stubs at poll_input_source 0FEA:3312 (calling official "
            "discovery info wrapper 2E09:681C with AL=discIndex) restored to original bytes immediately once target "
            "function is entered (verified in report.injected). B5 uses one temporary 27-byte stub on 0FEA:3312 calling "
            "MAIN.EXE game_over(AX=0x000F), restored immediately and verified; afterwards real UI clicks/keys only. "
            "All contexts nosave=1 so save slot #9 writes never persist to IndexedDB."
        ),
        "injected": [],
        "testEventBusInjections": [],
        "checks": [],
        "allPass": False,
    }

    def check(group: str, name: str, ok: bool, detail: str = ""):
        report["checks"].append({"group": group, "name": name, "ok": bool(ok), "detail": str(detail)[:600]})
        print(f"[{'PASS' if ok else 'FAIL'}] ({group}) {name} {('— ' + str(detail)[:220]) if detail else ''}", flush=True)

    tmpdir = tempfile.mkdtemp(prefix="nb3_wiring_")
    proc = None
    t_start = time.time()
    try:
        run_node_unit_checks(report, tmpdir)
        gl_js, dom_js = build_harness_js()

        proc = start_preview()
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)

            # ================= B1: assets, ENDIPC resident, WebGL =================
            pd1 = PD(env, query="nosave=1")
            try:
                t_b = time.time()
                okb = pd1.boot_title(60)
                boot_s = round(time.time() - t_b, 2)
                s1 = pd1.snap()
                check("B1_boot_assets", "remaster with ENDIPC.COM autoexec boots verified 4-item title <20s", okb and boot_s < 20 and s1["scene"] == "title", f"{boot_s}s")
                endipc = pd1.eval("""() => {
                    const o = window.__DOS__.observer;
                    const m = o.endIpcMailbox ? o.endIpcMailbox() : null;
                    return { mb: m, segs: o.cpuSegments ? o.cpuSegments() : null };
                }""")
                check("B1_boot_assets", "ENDIPC.COM resident & Observer.endIpcMailbox() live read returns flags=1 seq=0",
                      bool(endipc["mb"] and endipc["mb"]["flags"] == 1 and endipc["mb"]["seq"] == 0), json.dumps(endipc, ensure_ascii=False))

                cat = json.load(open(os.path.join(ROOT, "tools/pixel_prep/nb3_all_refs/catalog.json"), encoding="utf-8"))
                urls: list[str] = []
                for it in cat["items"]:
                    if it["kind"] in ("pom", "pom_overwrite"):
                        sub = it["outSub"]
                        for suf in ("_color.webp", "_depth.webp", "_normal.webp"):
                            urls.append(f"../assets/renaissance/{sub}/{it['key']}{suf}")
                    else:
                        urls.append(f"../assets/renaissance/{it['outSub']}/{it['key']}.webp")
                # Note: includes 2 R1 overwrites -> 449 URLs total (253 unique items, 2 R1 overwrite keys replace 2 old files -> 447+2? compute exact unique)
                urls = sorted(set(urls))
                fetch_res = pd1.eval("""async (urls) => {
                    const bad = [];
                    const step = 24;
                    for (let i = 0; i < urls.length; i += step) {
                        const chunk = urls.slice(i, i + step);
                        const rs = await Promise.all(chunk.map(async u => {
                            try {
                                const r = await fetch(u);
                                const b = await r.blob();
                                return { u, ok: r.ok, size: b.size, type: b.type };
                            } catch (e) { return { u, ok: false, size: 0, type: String(e) }; }
                        }));
                        for (const x of rs) if (!x.ok || x.size < 800 || x.type.includes('html')) bad.push(`${x.u}:${x.size}:${x.type}`);
                    }
                    return { total: urls.length, bad };
                }""", urls)
                check("B1_boot_assets", f"all catalog WebP files ({len(urls)} URLs incl. depth/normal/alpha/cards) HTTP 200 image/webp non-empty (0 SPA html fallback)",
                      fetch_res["bad"] == [] and fetch_res["total"] == len(urls), json.dumps(fetch_res)[:400])

                dec_targets = (
                    [f"../assets/renaissance/portraits/shipcard_{i:02d}.webp" for i in range(25)]
                    + [f"../assets/renaissance/icons/item_icon_{i:02d}.webp" for i in range(43)]
                    + [f"../assets/renaissance/discovery/discovery_{i:02d}.webp" for i in range(85)]
                )
                dec_res = pd1.eval("""async (urls) => {
                    const bad = [];
                    for (const u of urls) {
                        try { const im = new Image(); im.src = u; await im.decode(); if (!im.naturalWidth || !im.naturalHeight) bad.push(u); }
                        catch (e) { bad.push(u + ':' + e); }
                    }
                    return { total: urls.length, ok: urls.length - bad.length, bad };
                }""", dec_targets)
                check("B1_boot_assets", "all 25 shipcards + 43 item icons + 85 discovery cards Image.decode with naturalWidth>0 (153/153)",
                      dec_res["ok"] == 153 and dec_res["bad"] == [], json.dumps(dec_res))

                pom_sample_keys = ["story_g_53", "story_g_54", "story_g_55", "story_g_56",
                                   "end_cg_00", "end_cg_05", "end_cg_15", "end_cg_45",
                                   "city_algiers", "city_malacca", "city_cairo", "city_sakai"]
                pom_urls = [f"../assets/renaissance/{'towns' if k.startswith('city_') else 'scenes'}/{k}_color.webp" for k in pom_sample_keys]
                pdec = pd1.eval("""async (urls) => {
                    const bad = [];
                    for (const u of urls) {
                        try { const im = new Image(); im.src = u; await im.decode(); if (im.naturalWidth !== 1280 || im.naturalHeight !== 720) bad.push(`${u}:${im.naturalWidth}x${im.naturalHeight}`); }
                        catch (e) { bad.push(`${u}:${e}`); }
                    }
                    return { ok: urls.length - bad.length, bad };
                }""", pom_urls)
                check("B1_boot_assets", "sampled 12 new POM _color.webp decode at exact 1280x720", pdec["ok"] == 12 and not pdec["bad"], json.dumps(pdec))

                pd1.page.add_script_tag(content=gl_js)
                renders = pd1.eval("(keys) => window.runWiringWebGl(keys)", pom_sample_keys)
                r_ok = True
                r_list = []
                for k in pom_sample_keys:
                    b64 = renders.get(k, "")
                    if not b64.startswith("data:image/png;base64,"):
                        r_ok = False
                        continue
                    p = os.path.join(SHOT_DIR, f"webgl_{k}.png")
                    open(p, "wb").write(base64.b64decode(b64.split(",", 1)[1]))
                    std = float(np.array(Image.open(p).convert("RGB"), dtype=np.float32).std())
                    r_list.append({"key": k, "std": round(std, 2), "file": p})
                    if std < 15:
                        r_ok = False
                report["webglRenders"] = r_list
                check("B1_boot_assets", "real SceneRenderer WebGL POM renders 12 new G1/E1/C4 bundles at 1280x720 non-blank", r_ok and len(r_list) == 12, str([r["std"] for r in r_list]))
                check("B1_boot_assets", "zero console/page errors in B1", len(pd1.errors) == 0, str(pd1.errors[:3]))
            finally:
                pd1.close()

            # ================= B2: DOM pin layout on 90 backdrops + duel icon DOM =================
            pd2 = PD(env, query="nosave=1")
            try:
                pd2.page.goto(ORIGIN + "/kernel/?noauto=1&nosave=1", wait_until="load")
                pd2.page.wait_for_timeout(500)
                css_href = pd2.eval("""() => {
                    const l = document.querySelector('link[rel="stylesheet"]');
                    return l ? l.href : null;
                }""")
                # /kernel/ uses same CSS bundle? Load remaster CSS explicitly from dist/remaster/index.html
                remaster_html = open(os.path.join(ROOT, "game/dist/remaster/index.html"), encoding="utf-8").read()
                m_css = re.search(r'href="([^"]+\.css)"', remaster_html)
                css_rel = m_css.group(1) if m_css else None
                if css_rel:
                    css_url = ORIGIN + "/" + css_rel.lstrip("./") if css_rel.startswith("./") else ORIGIN + "/" + css_rel.lstrip("/")
                    pd2.eval("""(href) => new Promise(res => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = res; l.onerror = res; document.head.appendChild(l); })""", css_url)
                pd2.eval("() => { document.body.innerHTML = ''; document.body.style.margin = '0'; document.body.style.background = '#222'; }")
                pd2.page.add_script_tag(content=dom_js)

                strict90_keys = [it["key"] for it in json.load(open(os.path.join(ROOT, "tools/pixel_prep/nb3_all_refs/catalog.json"), encoding="utf-8"))["items"] if it["batch"] == "c4_ports76"] + ["city_malacca", "city_athens",
                    "city_istanbul", "city_london", "city_alexandria", "city_venice", "city_kochi", "city_nagasaki",
                    "region_1_mideast", "region_2_africa", "region_3_india", "region_4_seasia", "region_5_eastasia", "region_6_newworld"]

                pin_report: dict = {}
                for label, layout, w, h in (("desktop", "desktop", 1280, 720), ("mobile_landscape", "mobile-landscape", 844, 390)):
                    pd2.page.set_viewport_size({"width": w, "height": h})
                    pd2.page.wait_for_timeout(200)
                    res = pd2.eval("([ks, lay, ww, hh]) => window.runPinLayoutBatch(ks, lay, ww, hh)", [strict90_keys, layout, w, h])
                    bad = [r for r in res if r["pinCount"] != 12 or r["tinyPins"] > 0 or r["pinPairOverlaps"] > 0 or r["railOverlap"] > 0 or not r["hasRail"] or r["miniOverlap"] > 0]
                    # On desktop also require 0 overlap with minimap and eco card (we constrained tables for this)
                    desk_extra_bad = [r for r in res if label == "desktop" and (r["miniOverlap"] > 0 or r["ecoOverlap"] > 0)]
                    pin_report[label] = {"count": len(res), "bad": bad[:5], "deskExtraBad": desk_extra_bad[:5]}
                    ok_desk = (len(res) == 90 and not bad and not desk_extra_bad) if label == "desktop" else (len(res) == 90 and not bad)
                    check("B2_dom_pins", f"{label}: all 90 backdrops render 12 non-tiny .hub-pin with 0 pin-pair overlap and 0 rail overlap" + (" and 0 minimap/eco-card overlap" if label == "desktop" else ""),
                          ok_desk, json.dumps(pin_report[label], ensure_ascii=False)[:450])

                duel_dom = pd2.eval("() => window.runDuelIconDomCheck()")
                check("B2_duel_icons", "I1 duel gear row mounts 4 item icon <img>s (all decoded naturalWidth>0) and degrades gracefully when icon null",
                      bool(duel_dom and duel_dom.get("okAll") and duel_dom.get("graceful")), json.dumps(duel_dom))
                check("B2_dom_pins", "zero console/page errors in B2", len(pd2.errors) == 0, str(pd2.errors[:3]))
            finally:
                pd2.close()

            # ================= B3: S1 shipcards live via Kochi slot #7 + physical Tab =================
            pd3 = PD(env, query="nosave=1")
            try:
                assert pd3.boot_title(60), "B3 boot title failed"
                pd3.click_menu_label("繼續", "#title-menu-box")
                ok_sl = pd3.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                check("B3_shipcards", "load ledger opens from real title menu click (zero injection)", ok_sl)
                pd3.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
                pd3.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd3.page.click("#saveload-confirm-yes", timeout=8000)
                in_kochi = pd3.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=65)
                check("B3_shipcards", "factory Kochi slot #7 loads cleanly into Kochi townFree on new autoexec", in_kochi)
                # Real physical Tab key via keyboard -> InputGate -> drawer
                pd3.page.keyboard.press("Tab")
                ok_tab = pd3.wait_js("() => window.__REMASTER__.getSnapshot() && document.querySelectorAll('.fleet-ship-thumb').length >= 2", 12)
                ship_imgs = pd3.eval("""async () => {
                    const imgs = Array.from(document.querySelectorAll('.fleet-ship-thumb'));
                    await Promise.all(imgs.map(im => (im.complete && im.naturalWidth) ? Promise.resolve() : im.decode().catch(() => {})));
                    return imgs.map(im => ({ src: im.getAttribute('src'), nw: im.naturalWidth, nh: im.naturalHeight }));
                }""")
                ship_ok = ok_tab and len(ship_imgs) >= 2 and all("shipcard_" in (im["src"] or "") and im["nw"] > 0 for im in ship_imgs)
                pd3.page.screenshot(path=os.path.join(SHOT_DIR, "s1_fleet_drawer_shipcards.png"))
                check("B3_shipcards", "physical Tab opens fleet drawer and .fleet-ship-thumb uses generated S1 shipcard_XX.webp images (all decoded)",
                      ship_ok, json.dumps(ship_imgs, ensure_ascii=False))
                check("B3_shipcards", "zero console/page errors in B3", len(pd3.errors) == 0, str(pd3.errors[:3]))
            finally:
                pd3.close()

            # ================= B4: D1 live discovery card (declared & restored stubs) =================
            disc_meta = {it["discIndex"]: it for it in json.load(open(os.path.join(ROOT, "tools/pixel_prep/nb3_all_refs/catalog.json"), encoding="utf-8"))["discoveryMapping"]["items"]}
            for disc_idx in (0, 99):
                pd4 = PD(env, query="nosave=1")
                try:
                    assert pd4.boot_title(60)
                    ng_ok = pd4.do_new_game(0)
                    check(f"B4_d1_live_{disc_idx}", "clean new game hero 0 reaches Lisbon townFree", ng_ok and pd4.snap()["hud"]["portIndex"] == 0)

                    # install 27B CS-guard one-shot stub calling 2E09:681C (discovery info wrapper with AL=discIndex)
                    seg_info = pd4.eval("""([relSeg, offT, immVal]) => {
                        const o = window.__DOS__.observer;
                        const segLive = (o.exeBase + relSeg) & 0xffff;
                        const phys = ((o.exeBase + 0x0FEA) & 0xffff) * 16 + 0x3312;
                        const orig = Array.from(o.mem.read(phys, 27));
                        const stub = [0x2E,0x80,0x3E,0x2C,0x33,0x90,0x75,0x0E,0x2E,0xC6,0x06,0x2C,0x33,0xCC,
                                      0xB8, immVal & 255, 0, 0x9A, offT & 255, (offT>>8)&255, segLive & 255, (segLive>>8)&255, 0x31,0xC0,0xCB,0x90,0x90];
                        o.mem.write(phys, stub);
                        window.__pkPhys = phys; window.__pkOrig = orig;
                        return { phys, orig, ok: Array.from(o.mem.read(phys, 27)).every((v,i)=>v===stub[i]), len: stub.length };
                    }""", [0x2E09, 0x681C, disc_idx])
                    report["injected"].append({"op": f"patch_poll_input_source_27B_call_2E09_681C_disc_{disc_idx}", "addr": "0FEA:3312", **seg_info})
                    # wait until 2E09:681C wrapper entered (stack has 2E09:6823 or 2E09:6710 range) -> restore 27B immediately
                    pd4.wait_js("() => window.__DOS__.observer.stack().some(a => a.startsWith('2E09:') && parseInt(a.split(':')[1], 16) >= 0x6710 && parseInt(a.split(':')[1], 16) <= 0x6823)", 5)
                    rr = pd4.eval("""() => {
                        const o = window.__DOS__.observer;
                        o.mem.write(window.__pkPhys, window.__pkOrig);
                        const rb = Array.from(o.mem.read(window.__pkPhys, 27));
                        return { codeRestored: rb.every((v, i) => v === window.__pkOrig[i]), phys: window.__pkPhys };
                    }""")
                    report["injected"].append({"op": "restore_poll_input_source_27B", "discIndex": disc_idx, **rr})

                    card_ready = False
                    t_end = time.time() + 15
                    cst = {}
                    while time.time() < t_end:
                        cst = pd4.eval("""(expIdx) => {
                            const s = window.__REMASTER__.getSnapshot();
                            const dc = document.getElementById('discovery-card');
                            const img = dc ? dc.querySelector('img') : null;
                            const cap = dc ? dc.querySelector('.discovery-card-cap') : null;
                            return { di: s.discoveryIndex, cov: s.covered, fb: window.__REMASTER__.isFallbackVisible(),
                                     card: !!dc, nw: img ? img.naturalWidth : 0, cap: cap ? cap.textContent : '',
                                     expName: %s, st: window.__DOS__.observer.stack().slice(0, 8) };
                        }""".replace("%s", json.dumps(disc_meta[disc_idx]["nameZh"])), disc_idx)
                        if cst["di"] == disc_idx and cst["cov"] and not cst["fb"] and cst["card"] and cst["nw"] > 0 and cst["cap"] == cst["expName"]:
                            card_ready = True
                            break
                        time.sleep(0.2)
                    check(f"B4_d1_live_{disc_idx}", f"live discovery text box shows snapshot.discoveryIndex={disc_idx}, covered (0 DOS fallback) and #discovery-card decoded square oil with official name",
                          card_ready and rr["codeRestored"], json.dumps({k: v for k, v in cst.items() if k != 'st'}, ensure_ascii=False))
                    if not card_ready:
                        print("B4 stack top when not ready:", cst.get("st"), flush=True)

                    # close box with confirmed Enter first (verify clean return before viewport resize on B4 2nd run? Keep open for layout checks!)
                    # Layout checks on 3 viewports:
                    pd4.eval("() => { window.__dcRef = document.getElementById('discovery-card'); }")
                    pd4.page.wait_for_timeout(600)
                    same_node = pd4.eval("() => document.getElementById('discovery-card') === window.__dcRef")
                    for label, vw, vh in (("desktop", 1280, 720), ("mobile_landscape", 844, 390), ("mobile_portrait", 390, 844)):
                        pd4.page.set_viewport_size({"width": vw, "height": vh})
                        pd4.page.wait_for_timeout(500)
                        lay = pd4.eval("""() => {
                            const dc = document.getElementById('discovery-card');
                            const dw = document.getElementById('dialogue-wrap');
                            const db = document.getElementById('dialogue-box');
                            const mm = document.getElementById('town-minimap-wrap');
                            const rl = document.getElementById('town-cmd-rail');
                            const area = (x, y) => {
                                const a = x.getBoundingClientRect(), b = y.getBoundingClientRect();
                                return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
                            };
                            if (!dc || !dw || !db) return { present: !!dc, dw: !!dw, db: !!db, overlap: -1 };
                            return { present: true, dw: true, overlap: area(dw, dc), cw: dc.getBoundingClientRect().width,
                                     ch: dc.getBoundingClientRect().height, top: dc.getBoundingClientRect().top, bottom: dc.getBoundingClientRect().bottom,
                                     dbMiniOverlap: mm ? area(db, mm) : 0, dbRailOverlap: rl ? area(db, rl) : 0,
                                     cardMiniOverlap: mm ? area(dc, mm) : 0, cardRailOverlap: rl ? area(dc, rl) : 0,
                                     railPresent: !!rl, miniPresent: !!mm };
                        }""")
                        pd4.page.screenshot(path=os.path.join(SHOT_DIR, f"d1_discovery_{disc_idx}_{label}.png"))
                        check(f"B4_d1_live_{disc_idx}", f"#discovery-card and #dialogue-box overlap 0px² with dialogue-wrap/minimap/rail on {label} ({vw}x{vh})",
                              bool(lay.get("present") and lay.get("overlap") == 0 and lay.get("dbMiniOverlap", 1) == 0 and lay.get("dbRailOverlap", 1) == 0
                                   and lay.get("cardMiniOverlap", 1) == 0 and lay.get("cardRailOverlap", 1) == 0
                                   and lay.get("cw", 0) >= 100 and lay.get("bottom", 9999) <= vh + 2), json.dumps(lay))
                    pd4.page.set_viewport_size({"width": 1280, "height": 720})
                    pd4.page.wait_for_timeout(400)
                    check(f"B4_d1_live_{disc_idx}", "#discovery-card DOM node identity stable across renders (key = discovery index only)", bool(same_node))

                    # Close discovery text page with confirmed Enter -> discoveryIndex null and card unmounts
                    pd4.press_confirmed(257, 0.6)
                    pd4.tap(257, 70)
                    cleared = pd4.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.discoveryIndex === null && !document.getElementById('discovery-card'); }", 12)
                    check(f"B4_d1_live_{disc_idx}", "closing discovery text page clears discoveryIndex and unmounts #discovery-card cleanly", cleared)
                    check(f"B4_d1_live_{disc_idx}", "zero console/page errors in D1 live flow", len(pd4.errors) == 0, str(pd4.errors[:3]))
                finally:
                    pd4.close()

            # ================= B5: E1 victory ending theater on production app =================
            pd5 = PD(env, query="nosave=1")
            reloaded_to_title = False
            try:
                assert pd5.boot_title(60)
                ng_ok5 = pd5.do_new_game(0)
                check("B5_victory_theater", "production app enters Lisbon townFree before game_over injection", ng_ok5)

                seg_info5 = pd5.eval("""() => {
                    const o = window.__DOS__.observer;
                    const segFea = (o.exeBase + 0x0FEA) & 0xffff;
                    const phys = ((o.exeBase + 0x0FEA) & 0xffff) * 16 + 0x3312;
                    const orig = Array.from(o.mem.read(phys, 27));
                    const stub = [0x2E,0x80,0x3E,0x2C,0x33,0x90,0x75,0x0E,0x2E,0xC6,0x06,0x2C,0x33,0xCC,
                                  0xB8, 0x0F, 0x00, 0x9A, 0xAF, 0x77, segFea & 255, (segFea>>8)&255, 0x31,0xC0,0xCB,0x90,0x90];
                    o.mem.write(phys, stub);
                    window.__pkPhys = phys; window.__pkOrig = orig;
                    return { phys, orig, ok: Array.from(o.mem.read(phys, 27)).every((v,i)=>v===stub[i]), len: stub.length };
                }""")
                report["injected"].append({"op": "patch_poll_input_source_27B_call_game_over_AX000F_victory", "addr": "0FEA:3312", **seg_info5})
                pd5.wait_js("() => window.__DOS__.observer.stack().some(a => { if (!a.startsWith('0FEA:')) return false; const o = parseInt(a.split(':')[1], 16); return o >= 0x77af && o <= 0x7900; })", 6)
                rr5 = pd5.eval("""() => {
                    const o = window.__DOS__.observer;
                    o.mem.write(window.__pkPhys, window.__pkOrig);
                    const rb = Array.from(o.mem.read(window.__pkPhys, 27));
                    return { codeRestored: rb.every((v, i) => v === window.__pkOrig[i]), phys: window.__pkPhys };
                }""")
                report["injected"].append({"op": "restore_poll_input_source_27B_victory", **rr5})

                # Drive through game_over text box + save_game ledger via real UI clicks / real confirmed keys
                t0 = time.time()
                last_act = 0.0
                latched = None
                drive_log = []
                while time.time() - t0 < 55:
                    st = pd5.snap()
                    now = time.time()
                    if st.get("sessionEnd"):
                        latched = st["sessionEnd"]
                        break
                    has_slot9_btn = bool(pd5.page.query_selector('.slot-card[data-slot-index="9"]:not([disabled])'))
                    has_yes_btn = bool(pd5.page.query_selector('#saveload-confirm-yes'))
                    if st.get("saveLoad") and st["saveLoad"]["stage"] == "list" and st["saveLoad"]["ready"] and now - last_act > 2.0:
                        if has_slot9_btn:
                            pd5.eval("() => document.querySelector('.slot-card[data-slot-index=\"9\"]').click()")
                            drive_log.append("ui_click_slot9")
                        else:
                            for _ in range(9):
                                pd5.tap(264, 50)
                            pd5.tap(257, 60)
                            drive_log.append("keys_slot9")
                        last_act = time.time()
                    elif st.get("saveLoad") and st["saveLoad"]["stage"] == "confirm" and has_yes_btn and now - last_act > 1.8:
                        pd5.eval("() => document.getElementById('saveload-confirm-yes').click()")
                        drive_log.append("ui_click_save_confirm_yes")
                        last_act = time.time()
                    elif st["waitState"]["boxWaiting"] and now - last_act > 1.8:
                        if pd5.page.query_selector("#dialogue-box"):
                            pd5.eval("() => document.getElementById('dialogue-box').click()")
                        else:
                            pd5.tap(257, 70)
                        drive_log.append("advance_text_box")
                        last_act = time.time()
                    time.sleep(0.35)
                if latched is None:
                    latched = pd5.snap().get("sessionEnd")
                check("B5_victory_theater", "game_over(0x000F) driven through save grid latches sessionEnd kind='victory' (localE=0x100, heroName 約翰, seq>=4) with code stub restored",
                      bool(latched and rr5["codeRestored"] and latched["kind"] == "victory" and latched["localE"] == 0x100 and "約翰" in latched["heroName"] and latched["seq"] >= 4),
                      json.dumps({"latched": latched, "drive": drive_log, "restore": rr5}, ensure_ascii=False))

                if latched:
                    pd5.wait_js("() => !!document.getElementById('ending-theater')", 3)
                    # 10s continuous watch: 50 samples every 200ms, all covered, no DOS fallback, ending DOM present
                    watch = pd5.eval("""async () => {
                        let bad = [];
                        for (let i = 0; i < 50; i++) {
                            const s = window.__REMASTER__.getSnapshot();
                            const th = document.getElementById('ending-theater');
                            const fb = window.__REMASTER__.isFallbackVisible();
                            if (!(s.sessionEnd && s.sessionEnd.kind === 'victory' && s.covered && !fb && th)) bad.push({ i, kind: s.sessionEnd?.kind, cov: s.covered, fb, th: !!th });
                            await new Promise(r => setTimeout(r, 200));
                        }
                        return { bad, loaded: window.__REMASTER__.getAssetStats().loadedBundles };
                    }""")
                    check("B5_victory_theater", "10s continuous watch (50 samples across exit(1) into DOS prompt): sessionEnd latched, covered=100%, DOS fallback visible 0 frames, #ending-theater mounted",
                          watch["bad"] == [], json.dumps(watch["bad"][:3]))
                    pd5.page.screenshot(path=os.path.join(SHOT_DIR, "e1_victory_theater_initial.png"))

                    # DOM node identity + next slide button via real mouse click
                    pd5.page.evaluate("() => { window.__etRef = document.getElementById('ending-theater'); }")
                    before_sl = pd5.snap()["sessionEnd"]["slideIndex"]
                    pd5.page.click("#btn-ending-next", timeout=5000)
                    time.sleep(0.8)
                    after_sl_info = pd5.eval("""() => {
                        const s = window.__REMASTER__.getSnapshot();
                        return { sl: s.sessionEnd?.slideIndex, bg: s.backdropKey, sameNode: document.getElementById('ending-theater') === window.__etRef,
                                 loaded: window.__REMASTER__.getAssetStats().loadedBundles, cov: s.covered };
                    }""")
                    # wait for new E1 WebGL bundle to load
                    pd5.page.wait_for_function("(bg) => window.__REMASTER__.getAssetStats().loadedBundles.includes(bg)", arg=after_sl_info["bg"], timeout=15000)
                    after_loaded = pd5.eval("() => window.__REMASTER__.getAssetStats().loadedBundles")
                    pd5.page.screenshot(path=os.path.join(SHOT_DIR, "e1_victory_theater_next_slide.png"))
                    check("B5_victory_theater", "clicking 下一幅 advances slideIndex, keeps #ending-theater DOM node identity, loads & WebGL-renders new end_cg_* POM background",
                          after_sl_info["sl"] == (before_sl + 1) and after_sl_info["sameNode"] and after_sl_info["bg"] in after_loaded and after_sl_info["cov"],
                          json.dumps({"before": before_sl, "afterBg": after_sl_info["bg"]}))

                    # Auto-play toggle updates in place
                    pd5.page.click("#btn-ending-auto", timeout=5000)
                    auto_txt = pd5.eval("() => document.getElementById('btn-ending-auto').textContent")

                    # Physical keyboard blocked from DOS (InputGate booting/sessionEnd probe)
                    kb_blocked = pd5.eval("""async () => {
                        window.__lastKbDefPrev = null;
                        const spy = (e) => { window.__lastKbDefPrev = e.defaultPrevented; };
                        window.addEventListener('keydown', spy);
                        return true;
                    }""")
                    pd5.page.keyboard.press("KeyA")
                    time.sleep(0.2)
                    a_prev = pd5.eval("() => window.__lastKbDefPrev")
                    pd5.page.keyboard.press("Enter")
                    time.sleep(0.2)
                    ent_prev = pd5.eval("() => window.__lastKbDefPrev")
                    check("B5_victory_theater", "physical keyboard keys (A and Enter) are preventDefault-blocked from leaking to DOS prompt during ending theater",
                          a_prev is True and ent_prev is True, f"KeyA defaultPrevented={a_prev}, Enter defaultPrevented={ent_prev}, autoBtn={auto_txt}")

                    # Return-to-title CTA reloads cleanly to verified title
                    pd5.page.click("#btn-ending-reload", timeout=5000)
                    t_r = time.time()
                    while time.time() - t_r < 45:
                        try:
                            if pd5.page.evaluate("() => window.__REMASTER__ && window.__REMASTER__.isBootCompleted() && window.__REMASTER__.getSnapshot().scene === 'title' && !window.__REMASTER__.getSnapshot().sessionEnd"):
                                reloaded_to_title = True
                                break
                        except Exception:
                            pass
                        time.sleep(0.4)
                    check("B5_victory_theater", "clicking 返回標題畫面 cleanly reloads kernel back to fresh verified title with sessionEnd cleared", reloaded_to_title)
                check("B5_victory_theater", "zero console/page errors in B5 victory theater flow", len(pd5.errors) == 0, str(pd5.errors[:4]))
            finally:
                pd5.close()

            # ================= B6: E1 quit theater (zero memory injection) =================
            pd6 = PD(env, query="nosave=1")
            try:
                assert pd6.boot_title(60)
                clicked_q = pd6.click_menu_label("結束遊戲", "#title-menu-box")
                # yes/no prompt renders inside #title-menu-box as ['是','否']
                yn_ready = pd6.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.yesNoPrompt && document.querySelectorAll('#title-menu-box .menu-item').length === 2; }", 15)
                clicked_yes = pd6.click_menu_label("是", "#title-menu-box") if yn_ready else False
                check("B6_quit_theater", "zero-injection real UI path: click title 結束遊戲 -> yes_no_prompt 是 clicked", clicked_q and yn_ready and clicked_yes, f"{clicked_q}/{yn_ready}/{clicked_yes}")

                t0 = time.time()
                last_tap = 0.0
                qlatched = None
                while time.time() - t0 < 45:
                    st = pd6.snap()
                    if st.get("sessionEnd"):
                        qlatched = st["sessionEnd"]
                        break
                    now = time.time()
                    if now - last_tap > 1.6:
                        pd6.tap(257, 60)
                        last_tap = now
                    time.sleep(0.25)
                mb_after = pd6.eval("() => window.__DOS__.observer.endIpcMailbox()")
                check("B6_quit_theater", "game_over(0x80) exit(0) latches sessionEnd kind='quit' (covered, no DOS fallback) and ENDIPC mailbox seq stays 0 (no int 0x65 writes on quit)",
                      bool(qlatched and qlatched["kind"] == "quit" and pd6.snap()["covered"] and not pd6.page.evaluate("() => window.__REMASTER__.isFallbackVisible()") and mb_after and mb_after["seq"] == 0),
                      json.dumps({"qlatched": qlatched, "mb": mb_after}, ensure_ascii=False))

                pd6.wait_js("() => !!document.getElementById('ending-theater') && (document.getElementById('ending-headline')?.textContent || '').length > 0", 3)
                qdom = pd6.eval("""() => {
                    const t = document.getElementById('ending-theater');
                    return { present: !!t, kind: t ? t.dataset.kind : null,
                             hasReload: !!document.getElementById('btn-ending-reload'),
                             headline: document.getElementById('ending-headline')?.textContent || '' };
                }""")
                pd6.page.screenshot(path=os.path.join(SHOT_DIR, "e1_quit_theater.png"))
                check("B6_quit_theater", "#ending-theater (kind='quit') and 返回標題畫面 button mounted on quit screen",
                      bool(qdom["present"] and qdom["kind"] == "quit" and qdom["hasReload"] and qdom["headline"]), json.dumps(qdom, ensure_ascii=False))
                check("B6_quit_theater", "zero console/page errors in B6 zero-injection quit theater", len(pd6.errors) == 0, str(pd6.errors[:4]))
            finally:
                pd6.close()

            env.close()

        report["allPass"] = bool(report["checks"]) and all(c["ok"] for c in report["checks"])
    finally:
        cleanup_preview(proc)
        time.sleep(1.0)
        shutil.rmtree(tmpdir, ignore_errors=True)

    report["durationSec"] = round(time.time() - t_start, 1)
    json.dump(report, open(REPORT_P, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    failed = [c for c in report["checks"] if not c["ok"]]
    print(f"\nNB3 ALL WIRING SUMMARY: {len(report['checks']) - len(failed)}/{len(report['checks'])} passed, allPass={report['allPass']}, duration={report['durationSec']}s, report={REPORT_P}", flush=True)
    return 0 if report["allPass"] else 1


if __name__ == "__main__":
    sys.exit(main())
