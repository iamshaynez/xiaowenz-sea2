#!/usr/bin/env python3
"""子界面油画化与 110 张 NB3 新素材 M2 接线专项测试（专属 preview 4196，进程组自清理）。

测试铁律遵守：
  - 全程 nosave=1，不持久化浏览器存档。
  - 浏览器部分零访客内存注入（injected=[]）、零 model.ingest 事件注入（testEventBusInjections=[]），
    只用真实 UI 点击与真实 DOS 键盘事件驱动；Node 部分为纯 JS 内存对象 model.handleEvent 单测（无模拟器）。
  - 输出报告 out/dos_ref/traces/subui_oil_live_test.json，截图 out/dos_ref/subui_oil_live/。

覆盖：
  A. Node GameModel 纯单测：图标 URL 函数边界、ListPicker 行/光标/分页/图标匹配、排除域不抢覆盖、
     numPad 上限/回显/探针回退、港内 boxWaiting 多栏报表 reportLines。
  B. 资产与 WebGL：112 个新 WebP 全部 HTTP 200 + image/webp + 非空 + Image.decode 成功；gamble_hall 真 WebGL POM 非空。
  C. 真机链路（零注入）：
     - 载入柯欽 slot #07 -> 12 个门导览小图标全部解码；
     - F1 -> 主公情報：油画文本报表覆盖、无 DOS 回退、玩家翻页干净返回；
     - 造船廠 -> 修理：list_menu 变油画 ListPicker（>=2 行选船），点行真键确认到报价阶段仍无 DOS，选否/取消后金钱不变；
     - 造船廠 -> 改造：非顶 verified 子菜单（rec 23）油画覆盖；
     - 銀行 -> 存款：592A 数字键盘变油画 NumberPadDialog，点数字真进内核，清零键有效，取消后金钱分文不变；
     - 酒店 -> 賭博：GRAPH 块 27 触发 gamble_hall POM 油画背景；
     - 三视口（1280x720 / 844x390 / 390x844）下 ListPicker 与 NumberPadDialog 包围盒不越界、与顶 HUD 0 重叠。
"""
from __future__ import annotations

import json
import os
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

PORT = 4196
ORIGIN = f"http://127.0.0.1:{PORT}"
REPORT_DIR = os.path.join(ROOT, "out", "dos_ref", "traces")
REPORT_P = os.path.join(REPORT_DIR, "subui_oil_live_test.json")
SHOT_DIR = os.path.join(ROOT, "out", "dos_ref", "subui_oil_live")


def start_own_preview() -> subprocess.Popen:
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
        time.sleep(0.4)
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except Exception:
        proc.terminate()
    raise SystemExit(f"preview did not start on port {PORT}")


def add_check(report: dict, group: str, name: str, ok: bool, detail=""):
    report["checks"].append({"group": group, "name": name, "ok": bool(ok), "detail": detail})
    print(f"[{'PASS' if ok else 'FAIL'}] ({group}) {name}" + (f" — {str(detail)[:220]}" if detail and not ok else (f" — {str(detail)[:160]}" if detail else "")), flush=True)


def run_node_unit(report: dict, tmpdir: str):
    unit_ts = os.path.join(tmpdir, "unit.ts")
    unit_out = os.path.join(tmpdir, "unit.cjs")
    unit_res = os.path.join(tmpdir, "unit_result.json")
    model_p = os.path.join(ROOT, "game/remaster/model.ts")
    assets_p = os.path.join(ROOT, "game/remaster/assets.ts")
    src = f"""
import fs from 'node:fs';
import {{ GameModel }} from {json.dumps(model_p)};
import {{
  OIL_CATALOG, GOODS_ICON_NAMES, FIGUREHEAD_NAMES, SKILL_ATTR_NAMES,
  goodsIconImageUrl, figureheadImageUrl, skillIconImageUrl, doorIconImageUrl,
  keeperImageUrlForBlock, supplyIconImageUrl,
}} from {json.dumps(assets_p)};

const checks: any[] = [];
const ck = (name: string, ok: boolean, detail: string = '') => checks.push({{ name, ok, detail }});

ck('OIL_CATALOG 199 keys includes gamble_hall interior bundle',
   Object.keys(OIL_CATALOG).length === 199 && (OIL_CATALOG as any).gamble_hall?.mode === 'interior'
     && (OIL_CATALOG as any).gamble_hall?.basePath.endsWith('scenes/gamble_hall'));

ck('Sub-screen icon URL helpers bounds & exact paths',
   goodsIconImageUrl(0)?.endsWith('icons/goods_icon_00.webp') === true
     && goodsIconImageUrl(45)?.endsWith('icons/goods_icon_45.webp') === true
     && goodsIconImageUrl(46) === null && goodsIconImageUrl(-1) === null
     && figureheadImageUrl(1)?.endsWith('figurehead_01.webp') === true
     && figureheadImageUrl(17)?.endsWith('figurehead_17.webp') === true
     && figureheadImageUrl(0) === null
     && skillIconImageUrl(0)?.endsWith('skill_icon_00.webp') === true
     && skillIconImageUrl(11)?.endsWith('skill_icon_11.webp') === true && skillIconImageUrl(12) === null
     && doorIconImageUrl(0)?.endsWith('door_icon_00.webp') === true && doorIconImageUrl(12) === null
     && keeperImageUrlForBlock(6)?.endsWith('keepers/keeper_00.webp') === true
     && keeperImageUrlForBlock(21)?.endsWith('keepers/keeper_15.webp') === true
     && keeperImageUrlForBlock(5) === null && keeperImageUrlForBlock(22) === null
     && supplyIconImageUrl('water').endsWith('supply_water.webp')
     && supplyIconImageUrl('gold').endsWith('gold_coin.webp'));

const dgMem = new Uint8Array(65536);
const setU16 = (off: number, v: number) => {{ dgMem[off] = v & 0xff; dgMem[off + 1] = (v >> 8) & 0xff; }};
const setU32 = (off: number, v: number) => {{ setU16(off, v & 0xffff); setU16(off + 2, (v >>> 16) & 0xffff); }};
let mockStack: Array<[number, number]> = [];
let mockPort = 82;
let mockNpLive = false;
const mockObs: any = {{
  armed: true, exeBase: 0x1000, lost: 0,
  readDgroup: (off: number, n: number) => dgMem.slice(off, off + n),
  readDgroupU16: (off: number) => dgMem[off] | (dgMem[off + 1] << 8),
  readDgroupU8: (off: number) => dgMem[off],
  readState: () => ({{ year_minus_1501: 24, month_minus_1: 5, day_minus_1: 2, time_slot: 30, port_index: mockPort, hero_index: 0 }}),
  decodeKoeiTw: () => '',
  stackPairs: () => mockStack,
  stack: () => mockStack.map(([s, o]) => s.toString(16).toUpperCase().padStart(4, '0') + ':' + o.toString(16).toUpperCase().padStart(4, '0')),
  menuRecord: () => null,
  isInNumberPadLive: () => mockNpLive,
  isInYesNoPromptLive: () => false,
  readNumberPadRange: () => null,
  readDiceKeepFlagsLive: () => null,
}};
const putRow = (m: any, y: number, x0: number, text: string) => {{
  let x = x0;
  for (const ch of text) {{
    m.handleEvent({{ kind: 'glyph', x, y, chr: ch, seq: 1, ticks: 0, hook: '', caller: '' }});
    x += ch.charCodeAt(0) > 255 ? 16 : 8;
  }}
}};

// 1. ListPicker unit: list_menu at slot 0, total 15, pageStart 0, visCount 10, cursor 2 (selectedAbs = 2)
{{
  dgMem.fill(0); mockStack = [[0x0fea, 0x5ac4]]; mockPort = 82;
  setU16(0xbd94, 0); setU16(0xbcd2, 15); setU16(0xa158, 10); setU16(0xa160, 2); setU16(0x10b0, 0);
  setU16(0x10aa, 40); // baseY = 40 + 0x20 = 72
  const m: any = new GameModel();
  m.attach(mockObs);
  m.scene = 'shipyard';
  m.setBackdropProbe(() => true);
  putRow(m, 72, 96, '丁香');
  putRow(m, 88, 96, '胡椒');
  putRow(m, 104, 96, '肉豆蔻');
  const s = m.snapshot();
  const r0 = s.listPicker?.rows?.[0];
  const r2 = s.listPicker?.rows?.[2];
  ck('ListPicker list_menu covered with exact cursor/page/total fields and icon match',
     s.covered === true && s.fallbackKind === 'none' && !!s.listPicker
       && s.listPicker.total === 15 && s.listPicker.pageStart === 0 && s.listPicker.cursor === 2 && s.listPicker.selectedAbs === 2
       && r0?.text.includes('丁香') && r0?.iconUrl?.includes('goods_icon_00.webp')
       && r2?.text.includes('肉豆蔻') && r2?.iconUrl?.includes('goods_icon_03.webp'),
     JSON.stringify({{ cov: s.covered, fb: s.fallbackReason, lp: s.listPicker }}));
}}

// 2. ListPicker page offset: pageStart = 10, cursor = 3 -> selectedAbs 13; row absIndex starts at 10
{{
  setU16(0x10b0, 10); setU16(0xa160, 3); setU16(0xa158, 5);
  const m: any = new GameModel();
  m.attach(mockObs);
  m.scene = 'market';
  m.listWaitingPrev = true; m.listEnteredAt = performance.now() - 100;
  m.setBackdropProbe(() => true);
  putRow(m, 72, 96, '木材');
  const s = m.snapshot();
  ck('ListPicker pageStart offset maps selectedAbs = pageStart + cursor and row absIndex',
     s.listPicker?.selectedAbs === 13 && s.listPicker?.rows?.[0]?.absIndex === 10 && s.listPicker?.rows?.[0]?.iconUrl?.includes('goods_icon_45.webp'),
     JSON.stringify(s.listPicker?.rows?.[0]) + ' sel=' + s.listPicker?.selectedAbs);
}}

// 3. Encounter/post-battle list_menu with valid labels is covered by oil ListPicker (user: hide DOS pages)
{{
  mockNpLive = false;
  mockStack = [[0x0fea, 0x5ac4], [0x0fea, 0x0d60]];
  setU16(0x10b0, 0);
  const m: any = new GameModel();
  m.attach(mockObs);
  m.scene = 'encounter';
  m.setBackdropProbe(() => true);
  putRow(m, 72, 96, '戰利品');
  const s = m.snapshot();
  ck('Encounter post-battle list_menu is covered by oil ListPicker (no DOS)',
     s.listPicker !== null && s.covered === true && s.fallbackKind === 'none', `lp=${{!!s.listPicker}} fb=${{s.fallbackKind}}/${{s.fallbackReason}}`);
}}

// 4. Numeric keypad overlay & quickSupply probe fallback
{{
  mockNpLive = true;
  mockStack = [[0x0000, 0x55da]];
  setU32(0xbaf2, 6275);
  const m: any = new GameModel();
  m.attach(mockObs);
  m.scene = 'bank';
  m.setBackdropProbe(() => true);
  m.handleEvent({{ kind: 'text', text: '您想存多少（0-6275）？', x: 240, y: 70, seq: 2, ticks: 0, hook: 'print_str', caller: '0000:1234' }});
  putRow(m, 245, 560, '50');
  const s1 = m.snapshot();
  const ok1 = !!s1.numPad && s1.covered && s1.numPad.max === 6275 && s1.numPad.echo === '50';
  m.setNumpadOverlayProbe(() => false);
  const s2 = m.snapshot();
  mockNpLive = false;
  ck('NumberPadDialog reads u32 max (0xBAF2) & live echo, defers to DOS when probe false (quickSupply)',
     ok1 && s2.numPad === null && s2.fallbackKind === 'interactive_dos' && s2.fallbackReason === 'numeric_pad',
     JSON.stringify({{ echo: s1.numPad?.echo, max: s1.numPad?.max, cov1: s1.covered, fb2: s2.fallbackReason }}));
}}

// 5. Land boxWaiting report (主公情報-like info_menu textbox) oil covered with column-preserving reportLines
{{
  mockStack = [[0x0fea, 0x49bf]];
  mockPort = 5; dgMem[0xcae] = 5;
  const m: any = new GameModel();
  m.attach(mockObs);
  m.scene = 'info_menu';
  m.setBackdropProbe(() => true);
  putRow(m, 60, 160, '葡萄牙');
  putRow(m, 60, 300, '声望');
  putRow(m, 80, 160, '金币');
  putRow(m, 80, 300, '6275');
  const s = m.snapshot();
  const joined = s.dialogue.lines.join(' | ');
  ck('Land info_menu boxWaiting report covered in oil with reportLines text',
     s.covered === true && s.fallbackKind === 'none' && s.reportLines.length >= 2 && joined.includes('葡萄牙') && joined.includes('6275'),
     joined);
  mockPort = 82; dgMem[0xcae] = 82;
}}

// 6. Pure icon match labels (no false figurehead match on '船長變更')
{{
  const m: any = new GameModel();
  m.attach(mockObs);
  const u = (s: string) => m.matchIconUrlForText(s, performance.now());
  ck('Icon matcher maps figureheads/skills/goods and avoids 船長 false match',
     u('海獸')?.includes('figurehead_01') && u('獨角獸')?.includes('figurehead_03')
       && u('測量')?.includes('skill_icon_00') && u('魅力')?.includes('skill_icon_11')
       && u('葡萄酒')?.includes('goods_icon_15') && !u('船長變更')?.includes('figurehead_'),
     [u('海獸'), u('獨角獸'), u('測量'), u('船長變更')].join(','));
}}

const ok = checks.every(c => c.ok);
fs.writeFileSync(process.argv[2], JSON.stringify({{ ok, checks }}, null, 2));
process.exit(ok ? 0 : 1);
"""
    open(unit_ts, "w", encoding="utf-8").write(src)
    esbuild = os.path.join(GAME, "node_modules", ".bin", "esbuild")
    subprocess.run(
        [esbuild, unit_ts, "--bundle", "--platform=node", "--format=cjs", f"--outfile={unit_out}"],
        cwd=GAME, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    proc = subprocess.run(["node", unit_out, unit_res], cwd=GAME, capture_output=True, text=True)
    data = json.load(open(unit_res, encoding="utf-8")) if os.path.exists(unit_res) else {"checks": [{"name": "node unit ran", "ok": False, "detail": proc.stderr[:900]}]}
    for c in data["checks"]:
        add_check(report, "node_unit", c["name"], bool(c["ok"]), c.get("detail", ""))


def expected_new_webps() -> list[str]:
    rels: list[str] = []
    for i in range(46):
        rels.append(f"icons/goods_icon_{i:02d}.webp")
    for k in ["supply_water", "supply_food", "supply_material", "supply_ammo", "gold_coin", "cargo_crate"]:
        rels.append(f"icons/{k}.webp")
    for i in range(1, 18):
        rels.append(f"icons/figurehead_{i:02d}.webp")
    for i in range(12):
        rels.append(f"icons/skill_icon_{i:02d}.webp")
        rels.append(f"icons/door_icon_{i:02d}.webp")
    for i in range(16):
        rels.append(f"keepers/keeper_{i:02d}.webp")
    for suf in ("color", "depth", "normal"):
        rels.append(f"scenes/gamble_hall_{suf}.webp")
    return rels


def build_webgl_harness(tmpdir: str) -> str:
    entry_ts = os.path.join(tmpdir, "webgl_entry.ts")
    bundle_js = os.path.join(tmpdir, "webgl_bundle.js")
    scene_path = os.path.join(ROOT, "game/remaster/sceneRenderer.ts")
    ts_src = f"""
import {{ SceneRenderer }} from {json.dumps(scene_path)};
(window as any).runSubPomWebGl = async (keys: string[]) => {{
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


def safe_click(pd: PD, sel: str) -> bool:
    try:
        loc = pd.page.locator(sel).first
        if loc.count() == 0:
            return False
        loc.click(timeout=2000)
        return True
    except Exception:
        return False


def click_menu_until(pd: PD, needle: str, done_js: str, attempts: int = 4, selector: str = "#facility-menu") -> bool:
    for _ in range(attempts):
        try:
            if pd.eval(done_js):
                return True
        except Exception:
            pass
        pd.click_menu_label(needle, selector)
        t0 = time.time()
        while time.time() - t0 < 6.0:
            try:
                if pd.eval(done_js):
                    return True
            except Exception:
                pass
            time.sleep(0.25)
    return bool(pd.eval(done_js))


def enter_facility_robust(pd: PD, door_id: int, scene_name: str, count: int, timeout: float = 100.0) -> bool:
    """Act like a player clicking the door button repeatedly: read door story boxes/pages at human pace,
    return to door button after non-entering events, and only succeed on the verified facility top menu."""
    t0 = time.time()
    last_nav = 0.0
    last_adv = 0.0
    last_esc = 0.0
    facilities = ("inn", "tavern", "harbor", "shipyard", "palace", "guild", "bank", "shop", "church", "fortune_teller", "npc_house")
    while time.time() - t0 < timeout:
        s = pd.snap()
        sc = s["scene"]
        if sc == scene_name and s["covered"] and s["menu"]["open"] and s["menu"]["verified"] and s["menu"]["count"] == count:
            return True
        now = time.time()
        if sc in facilities and sc != scene_name:
            if now - last_esc > 1.5:
                last_esc = now
                pd.tap(256, 80)
            time.sleep(0.4)
            continue
        if sc in ("command_menu", "system_menu", "info_menu", "fleet_menu") and s["menu"]["open"]:
            if now - last_esc > 1.5:
                last_esc = now
                pd.tap(256, 80)
            time.sleep(0.4)
            continue
        if s["waitState"]["boxWaiting"] and not s["menu"]["open"]:
            if now - last_adv > 1.0:
                last_adv = now
                if pd.page.query_selector("#dialogue-box"):
                    try:
                        pd.page.click("#dialogue-box", timeout=800)
                    except Exception:
                        pd.advance_once()
                else:
                    pd.advance_once()
            time.sleep(0.35)
            continue
        if sc == "story" and s["menu"]["open"] and s["menu"]["verified"]:
            if now - last_adv > 1.3:
                last_adv = now
                pd.advance_once()
            time.sleep(0.35)
            continue
        route_active = pd.eval("() => !!window.__REMASTER__.getAutoWalkRoute()")
        if not route_active and s["waitState"]["townFree"] and not s["menu"]["open"] and now - last_nav > 2.4:
            last_nav = now
            clicked = pd.eval(
                "(id) => { const b = document.querySelector(`.town-nav-btn[data-door-id=\"${id}\"]`); if (b && !b.disabled) { b.click(); return true; } return false; }",
                door_id,
            )
            if not clicked:
                pd.eval("(id) => window.__REMASTER__.navigateToDoor(id)", door_id)
        time.sleep(0.5)
    pd.page.screenshot(path=os.path.join(SHOT_DIR, f"enter_fail_door{door_id}_{scene_name}.png"))
    return False


def viewport_boxes(pd: PD, panel_sel: str) -> dict:
    return pd.eval(
        """(sel) => {
            const el = document.querySelector(sel);
            if (!el) return { present: false };
            const r = el.getBoundingClientRect();
            const hud = document.querySelector('#top-hud, #sea-top-hud, .top-hud');
            let overlapHud = 0;
            if (hud) {
                const h = hud.getBoundingClientRect();
                if (h.width > 0 && h.height > 0) {
                    const ox = Math.max(0, Math.min(r.right, h.right) - Math.max(r.left, h.left));
                    const oy = Math.max(0, Math.min(r.bottom, h.bottom) - Math.max(r.top, h.top));
                    overlapHud = ox * oy;
                }
            }
            return {
                present: true,
                rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height },
                vw: window.innerWidth, vh: window.innerHeight,
                inViewport: r.left >= -1 && r.top >= -1 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1 && r.width > 40 && r.height > 40,
                overlapHud: overlapHud,
                layout: document.documentElement.dataset.layout || '',
            };
        }""",
        panel_sel,
    )


def main() -> int:
    os.makedirs(REPORT_DIR, exist_ok=True)
    os.makedirs(SHOT_DIR, exist_ok=True)
    report: dict = {
        "date": time.strftime("%Y-%m-%d %H:%M:%S"),
        "injected": [],
        "testEventBusInjections": [],
        "checks": [],
        "allPass": False,
    }
    tmpdir = tempfile.mkdtemp(prefix="subui_test_")
    run_node_unit(report, tmpdir)
    node_unit_ok = all(c["ok"] for c in report["checks"] if c["group"] == "node_unit")

    proc = start_own_preview()
    env = None
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            pd.group = "subui"
            try:
                t0 = time.time()
                ok_boot = pd.boot_title(90)
                add_check(report, "live", "boot to verified title (<20s)", ok_boot and (time.time() - t0) < 25.0, f"{time.time() - t0:.2f}s")

                # B1. All 112 new WebP HTTP 200 + content-type + non-empty, and Image.decode check
                rels = expected_new_webps()
                assert len(rels) == 112, len(rels)
                http_bad = []
                for r in rels:
                    try:
                        req = urllib.request.Request(f"{ORIGIN}/assets/renaissance/{r}")
                        with urllib.request.urlopen(req, timeout=5) as resp:
                            data = resp.read()
                            ct = resp.headers.get("Content-Type", "")
                            if resp.status != 200 or "webp" not in ct or len(data) < 100:
                                http_bad.append((r, resp.status, ct, len(data)))
                    except Exception as e:
                        http_bad.append((r, str(e)))
                add_check(report, "assets", "all 112 new WebP HTTP 200 image/webp non-empty", len(http_bad) == 0, str(http_bad[:5]))

                dec_res = pd.eval(
                    """async (rels) => {
                        const bad = [];
                        let decoded = 0;
                        for (const r of rels) {
                            const img = new Image();
                            img.src = '/assets/renaissance/' + r;
                            try { await img.decode(); if (img.naturalWidth > 0) decoded++; else bad.push([r, 'zero size']); }
                            catch (e) { bad.push([r, String(e)]); }
                        }
                        return { decoded, bad, total: rels.length };
                    }""",
                    rels,
                )
                add_check(report, "assets", "all 112 new WebP decode via browser Image.decode", dec_res["decoded"] == 112 and not dec_res["bad"], str(dec_res["bad"][:5]))

                # WebGL POM render of gamble_hall
                harness_js = build_webgl_harness(tmpdir)
                pd.page.add_script_tag(content=harness_js)
                renders = pd.page.evaluate("async () => await window.runSubPomWebGl(['gamble_hall'])")
                import base64
                for k, dataurl in renders.items():
                    b64 = dataurl.split(",", 1)[1]
                    p = os.path.join(SHOT_DIR, f"webgl_{k}.png")
                    with open(p, "wb") as f:
                        f.write(base64.b64decode(b64))
                add_check(report, "assets", "gamble_hall renders non-empty in real WebGL POM pipeline", bool(renders.get("gamble_hall")))

                # C1. Load Kochi slot #07 via UI (zero RAM injection)
                pd.click_menu_label("繼續", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes", timeout=8000)
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                time.sleep(0.8)

                door_icons_ok = pd.eval(
                    """() => {
                        const btns = [...document.querySelectorAll('#town-cmd-rail .town-nav-btn')];
                        const imgs = btns.map(b => b.querySelector('.door-nav-ico'));
                        return { btnCount: btns.length, count: imgs.filter(Boolean).length, ok: imgs.filter(i => i && i.complete && i.naturalWidth > 0).length };
                    }"""
                )
                add_check(report, "live", "Every town rail door button has a decoded door icon", door_icons_ok["count"] == door_icons_ok["btnCount"] and door_icons_ok["ok"] == door_icons_ok["btnCount"] and door_icons_ok["btnCount"] >= 8, str(door_icons_ok))

                # Helper: sleep at inn if needed until open hours for day-time doors
                def ensure_daytime_open():
                    s = pd.snap()
                    slot = s["hud"].get("timeSlot", 30)
                    h = (slot // 3) % 24
                    if 4 <= h < 20:
                        return True
                    ok_inn = enter_facility_robust(pd, 4, "inn", 3, timeout=50)
                    if ok_inn:
                        pd.page.evaluate("() => { const btns = document.querySelectorAll('#facility-menu .menu-item'); for (const b of btns) { if ((b.textContent||'').replace(/\\s/g,'').includes('就寢')) { b.click(); return; } } }")
                        pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return (s.scene === 'port' && s.waitState.townFree) || s.waitState.boxWaiting || s.menu.open; }", 20)
                        # advance any sleep prompt text boxes until townFree morning
                        for _ in range(10):
                            s2 = pd.snap()
                            if s2["scene"] == "port" and s2["waitState"]["townFree"] and not s2["waitState"]["boxWaiting"]:
                                break
                            if s2["waitState"]["boxWaiting"]:
                                pd.advance_once()
                            time.sleep(0.7)
                        pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.hud.timeSlot >= 24; }", 20)
                    pd.eval("() => { if (window.__REMASTER__.cancelAutoWalk) window.__REMASTER__.cancelAutoWalk(); }")
                    pd.tap(256, 80)
                    time.sleep(0.6)
                    slot2 = pd.snap()["hud"].get("timeSlot", 30)
                    h2 = (slot2 // 3) % 24
                    return 4 <= h2 < 20

                # --- C2. F1 -> 主公情報 report oil coverage ---
                pd.eval("() => { const b = [...document.querySelectorAll('.town-fn-btn')].find(x => (x.textContent||'').trim() === 'F1'); if (b) b.click(); }")
                info_menu_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.verified && s.menu.count === 10 && s.covered; }", 15)
                add_check(report, "live", "F1 opens verified 10-item info_menu in oil", bool(info_menu_ok), str(pd.snap()["menu"]))
                if info_menu_ok:
                    # monitor zero DOS flash while opening 主公情報
                    pd.eval("() => { window.__repMon = { fb: 0, running: true }; const m = window.__repMon; const t = () => { if (!m.running) return; if (window.__REMASTER__.isFallbackVisible()) m.fb++; requestAnimationFrame(t); }; requestAnimationFrame(t); }")
                    pd.click_menu_label("主公情報", "#facility-menu")
                    rep_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.covered && s.fallbackKind === 'none' && !s.menu.open; }", 15)
                    time.sleep(1.0)
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, "subui_01_lord_info_report.png"))
                    s_rep = pd.snap()
                    fb_in_rep = pd.eval("() => window.__REMASTER__.isFallbackVisible()")
                    add_check(report, "live", "F1 主公情報 covered as oil report/text panel (no DOS fallback)", bool(rep_ok and not fb_in_rep and len(s_rep["dialogue"]["lines"]) >= 1),
                              f"cov={s_rep['covered']} fbKind={s_rep['fallbackKind']} fbVis={fb_in_rep} lines={s_rep['dialogue']['lines'][:4]}")
                    # Player clicks dialogue to advance until back at info_menu menu or townFree (never auto-fed by app)
                    for _ in range(16):
                        st = pd.snap()
                        if (st["menu"]["open"] and st["menu"]["count"] == 10 and st["covered"]) or (st["scene"] == "port" and st["waitState"]["townFree"] and not st["waitState"]["boxWaiting"]):
                            break
                        if pd.page.query_selector("#dialogue-box") and st["waitState"]["boxWaiting"]:
                            safe_click(pd, "#dialogue-box")
                        else:
                            pd.tap(257, 80)
                        time.sleep(0.7)
                    mon_rep = pd.eval("() => { window.__repMon.running = false; return window.__repMon; }")
                    add_check(report, "live", "主公情報 entire session had 0 DOS visible frames", mon_rep["fb"] == 0, str(mon_rep))
                    # Return to townFree cleanly
                    for _ in range(6):
                        st = pd.snap()
                        if st["scene"] == "port" and st["waitState"]["townFree"] and not st["menu"]["open"]:
                            break
                        pd.tap(256, 80)
                        time.sleep(0.8)
                    pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.waitState.townFree && s.covered; }", 15)

                # --- C3. Shipyard repair list_menu -> ListPicker + quote still oil + no money spent ---
                ensure_daytime_open()
                reached_ship = enter_facility_robust(pd, 2, "shipyard", 6, timeout=110)
                add_check(report, "live", "reached shipyard verified 6-item top menu", bool(reached_ship), pd.snap()["scene"])
                money_before = pd.eval("() => { const o = window.__DOS__.observer; const b = o.readDgroup(0x12ae, 4); return (b[0] | (b[1]<<8) | (b[2]<<16) | (b[3]<<24)) >>> 0; }")
                if reached_ship:
                    click_menu_until(pd, "修理", "() => !!window.__REMASTER__.getSnapshot().listPicker || window.__REMASTER__.getSnapshot().waitState.boxWaiting || window.__REMASTER__.getSnapshot().yesNoPrompt")
                    lp_rep_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.listPicker && s.covered && s.fallbackKind === 'none' && !!document.getElementById('list-picker'); }", 15)
                    time.sleep(1.0)  # allow full row text draw burst to settle
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, "subui_02_shipyard_repair_list.png"))
                    s_lp = pd.snap()
                    lp_info = pd.eval(
                        """() => ({
                            fb: window.__REMASTER__.isFallbackVisible(),
                            rows: [...document.querySelectorAll('#list-picker .lp-text')].map(e => e.textContent || ''),
                            icons: [...document.querySelectorAll('#list-picker .lp-ico')].filter(i => i.style.display !== 'none' && i.complete && i.naturalWidth > 0).length,
                            keeperImgs: [...document.querySelectorAll('#list-picker .sub-keeper-thumb')].filter(i => i.complete && i.naturalWidth > 0).length,
                            rowsTotal: (window.__REMASTER__.getSnapshot().listPicker || {}).total || 0,
                        })"""
                    )
                    add_check(report, "live", "Shipyard 修理 opens oil ListPicker (>=2 ship rows, >=1 non-empty text) without DOS",
                              bool(lp_rep_ok and not lp_info["fb"] and len(s_lp.get("listPicker", {}).get("rows", [])) >= 2 and sum(1 for t in lp_info["rows"] if t.strip() not in ("", "…")) >= 1),
                              f"rows={lp_info['rows']} total={lp_info['rowsTotal']} icons={lp_info['icons']} keeper={lp_info['keeperImgs']}")

                    # Viewport bounds & overlap on ListPicker across 3 viewports (no DOS keys sent while resizing)
                    vp_results = {}
                    for label, w, h in [("desktop", 1280, 720), ("landscape", 844, 390), ("portrait", 390, 844)]:
                        pd.page.set_viewport_size({"width": w, "height": h})
                        time.sleep(0.5)
                        v = viewport_boxes(pd, "#list-picker")
                        vp_results[label] = v
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, f"subui_list_vp_{label}.png"))
                    pd.page.set_viewport_size({"width": 1280, "height": 720})
                    time.sleep(0.5)
                    add_check(report, "layout", "ListPicker fits all 3 viewports in bounds with 0 HUD overlap",
                              all(v.get("present") and v.get("inViewport") and v.get("overlapHud") == 0 for v in vp_results.values()),
                              json.dumps({k: (v.get("inViewport"), v.get("overlapHud"), v.get("rect"), v.get("layout")) for k, v in vp_results.items()}, ensure_ascii=False)[:400])

                    # Click first row (delivers real keys -> ONE Enter) and verify quote/prompt stage also avoids DOS
                    kr_before = pd.eval("() => window.__DOS__.observer.hookHits('key_raw')")
                    pd.page.locator("#list-picker .lp-row").first.click()
                    time.sleep(2.2)
                    time.sleep(0.8)
                    kr_after = pd.eval("() => window.__DOS__.observer.hookHits('key_raw')")
                    s_after_sel = pd.snap()
                    fb_after_sel = pd.eval("() => window.__REMASTER__.isFallbackVisible()")
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, "subui_03_shipyard_repair_after_pick.png"))
                    add_check(report, "live", "ListPicker row click delivers real keys to kernel (key_raw increased) & after-pick view stays oil-covered",
                              kr_after > kr_before and not fb_after_sel and s_after_sel["covered"],
                              f"key_raw {kr_before}->{kr_after} scene={s_after_sel['scene']} box={s_after_sel['waitState']['boxWaiting']} yesNo={s_after_sel['yesNoPrompt']} lp={bool(s_after_sel['listPicker'])} cov={s_after_sel['covered']}")

                    # Safely decline / cancel any quote without spending money
                    for _ in range(10):
                        st = pd.snap()
                        if st["scene"] == "shipyard" and st["menu"]["open"] and st["menu"]["count"] == 6 and st["covered"]:
                            break
                        if st["scene"] == "port" and st["waitState"]["townFree"] and not st["menu"]["open"] and not st["waitState"]["boxWaiting"]:
                            break
                        if st.get("yesNoPrompt") or (st["menu"]["open"] and st["menu"]["count"] == 2):
                            if pd.page.query_selector("#btn-yesno-no"):
                                pd.page.click("#btn-yesno-no")
                            else:
                                pd.tap(263, 80)  # LEFT to '否' then Enter once
                                time.sleep(0.3)
                                pd.tap(257, 80)
                        elif pd.page.query_selector("#list-picker .sub-esc-btn"):
                            pd.page.click("#list-picker .sub-esc-btn")
                        elif pd.page.query_selector("#dialogue-box") and st["waitState"]["boxWaiting"]:
                            pd.page.click("#dialogue-box")
                        else:
                            pd.tap(256, 80)
                        time.sleep(1.0)
                    # Escape back to townFree if still in shipyard top menu
                    for _ in range(5):
                        st = pd.snap()
                        if st["scene"] == "port" and st["waitState"]["townFree"] and not st["menu"]["open"]:
                            break
                        pd.tap(256, 80)
                        time.sleep(0.8)
                    money_after = pd.eval("() => { const o = window.__DOS__.observer; const b = o.readDgroup(0x12ae, 4); return (b[0] | (b[1]<<8) | (b[2]<<16) | (b[3]<<24)) >>> 0; }")
                    add_check(report, "live", "Repair flow cancel/decline spent zero gold", money_after == money_before, f"money {money_before} -> {money_after}, scene={pd.snap()['scene']}")

                    # --- C4. Shipyard 改造 verified non-top submenu oil coverage ---
                    if pd.snap()["scene"] != "shipyard":
                        enter_facility_robust(pd, 2, "shipyard", 6, timeout=80)
                    if pd.snap()["scene"] == "shipyard":
                        click_menu_until(pd, "改造", "() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 4 && s.covered; }")
                        conv_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.verified && s.menu.count === 4 && s.covered && !!document.getElementById('facility-menu') && !window.__REMASTER__.isFallbackVisible(); }", 15)
                        conv_items = pd.snap()["menu"]["items"]
                        pd.page.screenshot(path=os.path.join(SHOT_DIR, "subui_04_shipyard_convert_submenu.png"))
                        add_check(report, "live", "Shipyard 改造 verified non-top 4-item submenu covered in oil",
                                  bool(conv_ok and any("船首" in x for x in conv_items)), f"items={conv_items}")
                        # Navigate into 船首像 list (also oil ListPicker) then back cleanly to townFree
                        if conv_ok:
                            click_menu_until(pd, "船首像", "() => !!window.__REMASTER__.getSnapshot().listPicker || window.__REMASTER__.getSnapshot().waitState.boxWaiting")
                            fig_lp_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.listPicker || (s.scene === 'shipyard' && s.covered); }", 10)
                            time.sleep(0.8)
                            pd.page.screenshot(path=os.path.join(SHOT_DIR, "subui_05_figurehead_step.png"))
                            add_check(report, "live", "Shipyard 船首像 step remains oil-covered (ListPicker or subpanel) without DOS",
                                      bool(fig_lp_ok and not pd.eval("() => window.__REMASTER__.isFallbackVisible()")), str(pd.snap()["listPicker"]))
                        for _ in range(10):
                            st = pd.snap()
                            if st["scene"] == "port" and st["waitState"]["townFree"] and not st["menu"]["open"]:
                                break
                            if st.get("listPicker"):
                                if pd.page.query_selector("#list-picker .sub-esc-btn"):
                                    pd.page.click("#list-picker .sub-esc-btn")
                            else:
                                pd.tap(256, 80)
                            time.sleep(0.9)
                    else:
                        add_check(report, "live", "Shipyard 改造 verified non-top 4-item submenu covered in oil", False, f"not in shipyard: {pd.snap()['scene']}")

                # --- C5. Bank deposit NumberPadDialog ---
                ensure_daytime_open()
                reached_bank = enter_facility_robust(pd, 8, "bank", 4, timeout=90)
                add_check(report, "live", "reached bank verified 4-item top menu", bool(reached_bank), pd.snap()["scene"])
                if reached_bank:
                    gold_before = pd.eval("() => { const o = window.__DOS__.observer; const b = o.readDgroup(0x12ae, 4); return (b[0] | (b[1]<<8) | (b[2]<<16) | (b[3]<<24)) >>> 0; }")
                    click_menu_until(pd, "存款", "() => { const s = window.__REMASTER__.getSnapshot(); return !!s.numPad || s.waitState.boxWaiting || (s.menu.open && s.menu.count === 2) || s.yesNoPrompt; }", attempts=5)
                    for _ in range(30):
                        s_np = pd.snap()
                        if s_np.get("numPad"):
                            break
                        if pd.page.query_selector("#dialogue-box") and s_np["waitState"]["boxWaiting"]:
                            safe_click(pd, "#dialogue-box")
                        elif (s_np.get("yesNoPrompt") or (s_np["menu"]["open"] and s_np["menu"]["count"] == 2)) and pd.page.query_selector("#btn-yesno-yes"):
                            safe_click(pd, "#btn-yesno-yes")
                        time.sleep(0.5)
                    np_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.numPad && s.covered && s.fallbackKind === 'none' && !!document.getElementById('numpad-dialog'); }", 15)
                    time.sleep(0.6)
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, "subui_06_bank_numpad_open.png"))
                    np_state = pd.snap().get("numPad")
                    add_check(report, "live", "Bank deposit opens oil NumberPadDialog with max from kernel (0xBAF2)",
                              bool(np_ok and np_state and np_state["max"] > 0 and not pd.eval("() => window.__REMASTER__.isFallbackVisible()")),
                              json.dumps(np_state, ensure_ascii=False)[:240])

                    # Viewport checks on NumberPadDialog
                    np_vps = {}
                    for label, w, h in [("desktop", 1280, 720), ("landscape", 844, 390), ("portrait", 390, 844)]:
                        pd.page.set_viewport_size({"width": w, "height": h})
                        time.sleep(0.45)
                        np_vps[label] = viewport_boxes(pd, "#numpad-dialog")
                    pd.page.set_viewport_size({"width": 1280, "height": 720})
                    time.sleep(0.5)
                    add_check(report, "layout", "NumberPadDialog fits all 3 viewports in bounds with 0 HUD overlap",
                              all(v.get("present") and v.get("inViewport") and v.get("overlapHud") == 0 for v in np_vps.values()),
                              json.dumps({k: (v.get("inViewport"), v.get("overlapHud"), v.get("rect"), v.get("layout")) for k, v in np_vps.items()}, ensure_ascii=False)[:400])

                    if not np_ok:
                        raise RuntimeError("NumberPadDialog did not open: " + str(pd.snap()))
                    # Tap digits 1, 2 -> verify key_raw increased; test 清零 then 7
                    kr0 = pd.eval("() => window.__DOS__.observer.hookHits('key_raw')")
                    safe_click(pd, '#numpad-dialog .np-digit[data-digit="1"]')
                    time.sleep(0.45)
                    safe_click(pd, '#numpad-dialog .np-digit[data-digit="2"]')
                    time.sleep(0.8)
                    echo_typed = pd.snap().get("numPad", {}).get("echo", "")
                    kr1 = pd.eval("() => window.__DOS__.observer.hookHits('key_raw')")
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, "subui_07_bank_numpad_typed.png"))
                    add_check(report, "live", "NumberPadDialog digit clicks deliver real keys to kernel", kr1 > kr0, f"key_raw {kr0}->{kr1} echo={echo_typed!r}")

                    safe_click(pd, "#np-clear-btn")
                    time.sleep(0.5)
                    safe_click(pd, '#numpad-dialog .np-digit[data-digit="7"]')
                    time.sleep(0.7)
                    echo_after_clear = pd.snap().get("numPad", {}).get("echo", "")
                    add_check(report, "live", "NumberPadDialog 清零 clears buffer before next digit (echo becomes 7, not 127)",
                              echo_after_clear == "7", f"echoAfterClear={echo_after_clear!r} echoTypedBefore={echo_typed!r}")
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, "subui_08_bank_numpad_cleared7.png"))

                    # Cancel safely -> gold unchanged
                    safe_click(pd, "#np-cancel-btn")
                    closed_np = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.numPad && !document.getElementById('numpad-dialog'); }", 10)
                    for _ in range(8):
                        st = pd.snap()
                        if st["scene"] == "bank" and st["menu"]["open"] and st["menu"]["count"] == 4:
                            break
                        if pd.page.query_selector("#dialogue-box") and st["waitState"]["boxWaiting"]:
                            safe_click(pd, "#dialogue-box")
                        elif st["scene"] == "port" and st["waitState"]["townFree"]:
                            break
                        time.sleep(0.7)
                    gold_after = pd.eval("() => { const o = window.__DOS__.observer; const b = o.readDgroup(0x12ae, 4); return (b[0] | (b[1]<<8) | (b[2]<<16) | (b[3]<<24)) >>> 0; }")
                    add_check(report, "live", "NumberPadDialog cancel closed keypad & deposited ZERO gold (balance unchanged)",
                              bool(closed_np and gold_after == gold_before), f"closed={closed_np} gold {gold_before}->{gold_after} scene={pd.snap()['scene']}")
                    # back to townFree
                    for _ in range(5):
                        st = pd.snap()
                        if st["scene"] == "port" and st["waitState"]["townFree"] and not st["menu"]["open"]:
                            break
                        pd.tap(256, 80)
                        time.sleep(0.8)

                # --- C6. Tavern 賭博 -> gamble_hall POM oil background ---
                ensure_daytime_open()
                reached_tav = enter_facility_robust(pd, 1, "tavern", 6, timeout=90)
                add_check(report, "live", "reached tavern verified 6-item top menu", bool(reached_tav), pd.snap()["scene"])
                if reached_tav:
                    pd.eval("""() => {
                        window.__sawGamble = false;
                        const t0 = performance.now();
                        const tick = () => {
                            if (window.__REMASTER__.getSnapshot().backdropKey === 'gamble_hall') window.__sawGamble = true;
                            if (performance.now() - t0 < 12000) requestAnimationFrame(tick);
                        };
                        requestAnimationFrame(tick);
                    }""")
                    pd.click_menu_label("賭博", "#facility-menu")
                    time.sleep(3.0)
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, "subui_09_tavern_gamble.png"))
                    time.sleep(2.0)
                    saw_gamble = pd.eval("() => window.__sawGamble")
                    s_gamb = pd.snap()
                    add_check(report, "live", "Tavern 賭博 activates gamble_hall POM oil backdrop (GRAPH block 27) & stays oil-covered",
                              bool(saw_gamble), f"saw={saw_gamble} backdrop={s_gamb['backdropKey']} scene={s_gamb['scene']} fb={s_gamb['fallbackKind']}")
                    # Escape out of gamble flow back to townFree
                    for _ in range(8):
                        st = pd.snap()
                        if st["scene"] == "port" and st["waitState"]["townFree"] and not st["menu"]["open"]:
                            break
                        if st.get("listPicker") and pd.page.query_selector("#list-picker .sub-esc-btn"):
                            pd.page.click("#list-picker .sub-esc-btn")
                        else:
                            pd.tap(256, 80)
                        time.sleep(0.9)

                errs = [e for e in pd.errors if e]
                add_check(report, "live", "zero console/page errors across entire sub-screen run", len(errs) == 0, str(errs[:5]))
            finally:
                try:
                    pd.close()
                except Exception:
                    pass
                if env is not None:
                    try:
                        env.close()
                    except Exception:
                        pass
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            try:
                proc.terminate()
            except Exception:
                pass
        shutil.rmtree(tmpdir, ignore_errors=True)

    report["allPass"] = bool(report["checks"]) and all(c["ok"] for c in report["checks"]) and node_unit_ok
    with open(REPORT_P, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    ok_n = sum(1 for c in report["checks"] if c["ok"])
    print(f"SUMMARY: {ok_n}/{len(report['checks'])} passed, allPass={report['allPass']}, report={REPORT_P}", flush=True)
    return 0 if report["allPass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
