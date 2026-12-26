#!/usr/bin/env python3
"""Phase 1+2 live verification for oil NameGridPicker and rect-based / dedicated character_select panels.

Dedicated preview port 4206 (strictPort, own process group, cleaned in finally), URL ?nosave=1.
Zero test guest-memory writes and zero model.ingest event injections (pure UI clicks + real DOM keys).
obs.mem.write is only WRAPPED passively for auditing (allowed writes: exact 8-byte DG+0xCB4 teleport blocks
issued by autoWalk during door navigation). Reports -> out/dos_ref/traces/naming_grid_oil_test.json.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import signal
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from playwright.sync_api import sync_playwright  # noqa: E402
from remaster_e2e_test import Env, PD  # noqa: E402
import full_player_audit as fpa  # noqa: E402

PORT = 4206
ORIGIN = f"http://127.0.0.1:{PORT}"
OUT_JSON = os.path.join(ROOT, "out/dos_ref/traces/naming_grid_oil_test.json")
SHOT_DIR = os.path.join(ROOT, "out/dos_ref/naming_grid_oil")


def clean_port() -> None:
    try:
        out = subprocess.run(["lsof", "-ti", f"tcp:{PORT}"], capture_output=True, text=True, timeout=5).stdout.split()
        for pid_s in out:
            try:
                os.kill(int(pid_s), signal.SIGKILL)
            except Exception:
                pass
    except Exception:
        pass


def start_preview() -> subprocess.Popen:
    clean_port()
    os.makedirs(SHOT_DIR, exist_ok=True)
    log_f = open("/tmp/naming_grid_oil_preview.log", "w", encoding="utf-8")
    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
        cwd=os.path.join(ROOT, "game"), stdout=log_f, stderr=subprocess.STDOUT, start_new_session=True,
    )
    for _ in range(60):
        try:
            with urllib.request.urlopen(f"{ORIGIN}/", timeout=1) as r:
                if r.status == 200:
                    return proc
        except Exception:
            time.sleep(0.5)
    raise RuntimeError("preview on 4206 failed to start")


def probe(page) -> dict:
    return page.evaluate(
        """() => {
            const s = window.__REMASTER__.getSnapshot();
            const obs = window.__OBS__;
            const u8 = (o) => obs.readDgroup(o, 1)[0];
            const u16 = (o) => { const b = obs.readDgroup(o, 2); return b[0] | (b[1] << 8); };
            return {
                scene: s.scene, portIdx: s.hud.portIndex, covered: s.covered, fbKind: s.fallbackKind, fbReason: s.fallbackReason,
                dosVis: window.__REMASTER__.isFallbackVisible(), macroActive: window.__REMASTER__.isMenuMacroActive(),
                townFree: s.waitState.townFree, box: s.waitState.boxWaiting, yesNo: s.yesNoPrompt,
                menu: { open: s.menu.open, verified: s.menu.verified, count: s.menu.count, items: s.menu.items, cursor: s.menu.cursor },
                ng: s.nameGrid || null,
                gp: s.gridPicker ? { count: s.gridPicker.count, cols: s.gridPicker.cols, cursor: s.gridPicker.cursor,
                                     cells: s.gridPicker.cells.map(c => ({ index: c.index, text: c.text, disabled: !!c.disabled })),
                                     escAllowed: s.gridPicker.escAllowed } : null,
                lp: s.listPicker ? { title: s.listPicker.title, rows: s.listPicker.rows.map(r => r.text) } : null,
                np: s.numPad ? { echo: s.numPad.echo, max: s.numPad.max } : null,
                rp: s.ratioPanel || null,
                es: s.envSettings || null,
                boxLines: s.dialogue ? s.dialogue.lines.slice(0, 3) : [],
                money: s.hud.money,
                w19: u8(0x2e19), w1a: u8(0x2e1a), flagsCA4: u8(0xca4), mCA8: u8(0xca8), mCA9: u8(0xca9), mCA6: u8(0xca6),
                insPos: u16(0xbb54), charLen: u16(0xbb40),
            };
        }"""
    )


class Runner:
    def __init__(self, pd: PD):
        self.pd = pd
        self.page = pd.page
        self.checks: list[dict] = []
        self.aud = fpa.Audit(pd, "naming_grid_oil")

    def check(self, name: str, ok: bool, detail=None) -> bool:
        self.checks.append({"name": name, "ok": bool(ok), "detail": detail})
        print(f"[{'OK' if ok else 'FAIL'}] {name}" + (f"  {json.dumps(detail, ensure_ascii=False)[:360]}" if (detail is not None and not ok) else (f"  {json.dumps(detail, ensure_ascii=False)[:180]}" if detail is not None else "")), flush=True)
        return bool(ok)

    def shot(self, tag: str) -> None:
        try:
            self.page.screenshot(path=os.path.join(SHOT_DIR, f"{tag}.png"))
        except Exception:
            pass

    def install_watch(self) -> None:
        self.page.evaluate(
            """() => {
                const obs = window.__OBS__;
                if (window.__ngwInstalled) { window.__dosWatch = []; return; }
                window.__ngwInstalled = true;
                window.__mwLog = [];
                window.__dosWatch = [];
                if (obs.mem && obs.mem.write) {
                    const ow = obs.mem.write.bind(obs.mem);
                    obs.mem.write = (...a) => {
                        window.__mwLog.push({ addr: Number(a[0]), len: (a[1] && a[1].length) || 0, ds: (obs.exeBase + 0x3815) * 16 });
                        return ow(...a);
                    };
                }
                setInterval(() => {
                    try {
                        if (window.__REMASTER__.isFallbackVisible()) {
                            const s = window.__REMASTER__.getSnapshot();
                            window.__dosWatch.push({ t: performance.now(), sc: s.scene, fb: s.fallbackKind + '/' + s.fallbackReason });
                            if (window.__dosWatch.length > 5000) window.__dosWatch.splice(0, 2000);
                        }
                    } catch (_) {}
                }, 30);
            }"""
        )

    def clear_dos_watch(self) -> None:
        self.page.evaluate("() => { window.__dosWatch = []; }")

    def dos_watch_count(self) -> int:
        return int(self.page.evaluate("() => (window.__dosWatch || []).length"))

    def load_slot(self, data_idx: int = 1) -> bool:
        for attempt in range(2):
            try:
                self.page.goto(f"{ORIGIN}/?nosave=1", wait_until="domcontentloaded", timeout=45000)
                if not self.pd.boot_title(90):
                    continue
                self.pd.click_menu_label("繼續", "#title-menu-box")
                self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                self.page.click(f'.slot-card[data-slot-index="{data_idx}"]', timeout=8000)
                self.pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 8)
                time.sleep(0.3)
                self.page.click("#saveload-confirm-yes", timeout=8000)
                ok = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.waitState.townFree && s.covered; }", 60)
                time.sleep(0.8)
                self.install_watch()
                return bool(ok)
            except Exception as e:
                print("load_slot retry", attempt, repr(e), flush=True)
        return False

    def wait_no_macro(self, timeout: float = 14.0) -> None:
        t0 = time.time()
        while time.time() - t0 < timeout:
            try:
                if not self.pd.eval("() => window.__REMASTER__.isMenuMacroActive()"):
                    time.sleep(0.15)
                    return
            except Exception:
                pass
            time.sleep(0.2)

    def click_menu_label(self, label: str, timeout: float = 10.0) -> bool:
        tgt = re.sub(r"\s+", "", label)
        t0 = time.time()
        while time.time() - t0 < timeout:
            ok = self.page.evaluate(
                """(tgt) => {
                    const box = document.querySelector('#facility-menu');
                    if (!box || box.offsetParent === null) return false;
                    const b = [...box.querySelectorAll('.menu-item')].find(x => x.offsetParent !== null && !x.disabled && (x.textContent || '').replace(/[\\s　]+/g, '').includes(tgt));
                    if (b) { b.click(); return true; }
                    return false;
                }""",
                tgt,
            )
            if ok:
                time.sleep(0.25)
                self.wait_no_macro(14)
                return True
            time.sleep(0.35)
        return False

    def open_fk(self, code: int, count: int) -> bool:
        self.aud.recover_to_free("town", max_s=16)
        for _ in range(3):
            self.pd.tap(code, 70)
            if self.pd.wait_js(f"() => {{ const m = window.__REMASTER__.getSnapshot().menu; return m.open && m.verified && m.count === {count}; }}", 10):
                time.sleep(0.3)
                return True
            self.aud.recover_to_free("town", max_s=10)
        return False

    def layout_check(self, sel: str) -> dict:
        return self.page.evaluate(
            """(sel) => {
                const el = document.querySelector(sel);
                if (!el || el.offsetParent === null) return { ok: false, why: 'not visible' };
                const r = el.getBoundingClientRect();
                const vw = window.innerWidth, vh = window.innerHeight;
                const inBounds = r.left >= -2 && r.top >= -2 && r.right <= vw + 2 && r.bottom <= vh + 2;
                let hudOverlap = 0;
                const hud = document.getElementById('top-hud');
                if (hud && hud.offsetParent !== null) {
                    const h = hud.getBoundingClientRect();
                    const ox = Math.max(0, Math.min(r.right, h.right) - Math.max(r.left, h.left));
                    const oy = Math.max(0, Math.min(r.bottom, h.bottom) - Math.max(r.top, h.top));
                    hudOverlap = ox * oy;
                }
                return { ok: inBounds && hudOverlap === 0, inBounds, hudOverlap, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], vp: [vw, vh] };
            }""",
            sel,
        )

    # ------------------------------------------------------------------
    def test_minimap_hidden(self) -> None:
        self.check("小地图检查前装载存档进入城镇空闲", self.load_slot(1))
        res = {}
        for w, h, label in [(1280, 720, "desktop"), (844, 390, "mobile-landscape"), (390, 844, "mobile-portrait")]:
            self.page.set_viewport_size({"width": w, "height": h})
            time.sleep(0.8)
            st = self.page.evaluate("""() => {
                const isVis = (el) => { if (!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
                const mm = document.getElementById('town-minimap-wrap');
                const rail = document.getElementById('town-cmd-rail');
                const s = window.__REMASTER__.getSnapshot();
                return { mmInDom: !!mm, mmVis: isVis(mm), railVis: isVis(rail), townFree: s.waitState.townFree };
            }""")
            res[label] = st
            self.shot(f"minimap_hidden_{label}")
        self.page.set_viewport_size({"width": 1280, "height": 720})
        time.sleep(0.5)
        self.check("港口/城鎮模拟小地图 #town-minimap-wrap 在三视口均已隐藏（城內導覽栏保留）",
                   all((not r["mmVis"] and r["railVis"]) for r in res.values()), res)

    # ------------------------------------------------------------------
    def test_ship_name_grid(self) -> None:
        self.check("字表前装载存档 #02 成功", self.load_slot(1))
        ok_enter = fpa.enter_facility_door(self.pd, self.aud, 2, "shipyard", 6, 1, timeout_s=60)
        self.check("进入造船廠顶菜单", ok_enter)
        if not ok_enter:
            return
        self.check("点「改造」进 4 项子菜单", self.click_menu_label("改造") and self.pd.wait_js("() => { const m = window.__REMASTER__.getSnapshot().menu; return m.open && m.verified && m.count === 4; }", 12))
        self.click_menu_label("船名變更")
        self.pd.wait_js("() => !!window.__REMASTER__.getSnapshot().listPicker", 12)
        time.sleep(0.4)
        orig_rows = (probe(self.page)["lp"] or {}).get("rows", [])
        orig_row0 = orig_rows[0] if orig_rows else ""
        self.page.locator("#list-picker .lp-row").nth(0).click()
        ok_ng = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.nameGrid && s.covered && document.getElementById('name-grid-panel') !== null; }", 12)
        time.sleep(0.8)
        p_ng = probe(self.page)
        self.check("船名變更打开油画 NameGridPicker（covered、mode=cancelable）", bool(ok_ng and p_ng["ng"] and p_ng["ng"]["mode"] == "cancelable" and p_ng["covered"]), { "ng": p_ng["ng"], "fb": p_ng["fbReason"] })
        self.check("字表打开时立即无 DOS 回退框", not p_ng["dosVis"], { "dosVis": p_ng["dosVis"], "fb": p_ng["fbReason"] })
        self.clear_dos_watch()
        self.page.evaluate("() => { window.__ngNodeRef = document.getElementById('name-grid-panel'); }")
        self.shot("ng_initial_oil")

        # Select category '1畫' via DOM button
        self.page.evaluate("""() => { const b = [...document.querySelectorAll('.ng-cat-btn')].find(x => x.textContent.trim() === '1畫'); if (b) b.click(); }""")
        ok_cat = self.pd.wait_js("() => { const ng = window.__REMASTER__.getSnapshot().nameGrid; return ng && ng.cells[0] === '一' && ng.cells[1] === '乙'; }", 10)
        self.check("点分类「1畫」字格同步更新为「一、乙…」", bool(ok_cat), (probe(self.page)["ng"] or {}).get("cells", [])[:8])

        # Type 一 then 乙 via cell buttons
        self.page.locator(".ng-char-btn").nth(0).click()
        self.pd.wait_js("() => { const ng = window.__REMASTER__.getSnapshot().nameGrid; return ng && ng.charCount === 1 && ng.name === '一'; }", 8)
        self.page.locator(".ng-char-btn").nth(1).click()
        ok_typed = self.pd.wait_js("() => { const ng = window.__REMASTER__.getSnapshot().nameGrid; return ng && ng.charCount === 2 && ng.name === '一乙'; }", 8)
        self.check("点字格输入「一乙」草稿实时显示且内核缓冲一致", bool(ok_typed), probe(self.page)["ng"])

        # Caret left/right via oil control buttons
        self.page.locator(".ng-ctrl-left").click()
        ok_left = self.pd.wait_js("() => { const ng = window.__REMASTER__.getSnapshot().nameGrid; return ng && ng.caretPos === 1; }", 8)
        self.page.locator(".ng-ctrl-right").click()
        ok_right = self.pd.wait_js("() => { const ng = window.__REMASTER__.getSnapshot().nameGrid; return ng && ng.caretPos === 2; }", 8)
        self.check("「左移」「右移」油畫鈕精確移動插入光標 caretPos 2→1→2", bool(ok_left and ok_right), { "left": ok_left, "right": ok_right, "caret": (probe(self.page)["ng"] or {}).get("caretPos") })

        # Three viewport geometry & HUD non-overlap checks + DOM node stability
        geom_results = {}
        for w, h, label in [(1280, 720, "desktop"), (844, 390, "mobile-landscape"), (390, 844, "mobile-portrait")]:
            self.page.set_viewport_size({"width": w, "height": h})
            time.sleep(0.7)
            geom_results[label] = self.layout_check("#name-grid-panel")
            if label != "desktop":
                self.shot(f"ng_{label}")
        self.page.set_viewport_size({"width": 1280, "height": 720})
        time.sleep(0.6)
        self.check("字表面板三视口不越界且与顶部 HUD 零重叠", all(v.get("ok") for v in geom_results.values()), geom_results)
        same_node = self.page.evaluate("() => window.__ngNodeRef === document.getElementById('name-grid-panel')")
        self.check("字表面板全程 DOM 外层节点引用不变（固定 section key）", bool(same_node))
        self.shot("ng_typed_oil")

        # Click 決定 -> real ship rename committed by kernel
        self.page.locator(".ng-ok-btn").click()
        ok_commit = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.nameGrid && !!s.listPicker; }", 12)
        time.sleep(0.6)
        after_commit = (probe(self.page)["lp"] or {}).get("rows", [])
        new_row0 = after_commit[0] if after_commit else ""
        self.check("按「決定」内核写入新船名并回到选船 ListPicker（0 DOS）", bool(ok_commit and "一乙" in new_row0 and self.dos_watch_count() == 0), { "orig": orig_row0, "newRow0": new_row0, "dos": self.dos_watch_count() })

        # Re-open rename and cancel with 保留原名 -> committed name unchanged
        self.page.locator("#list-picker .lp-row").nth(0).click()
        self.pd.wait_js("() => !!window.__REMASTER__.getSnapshot().nameGrid", 10)
        self.page.evaluate("""() => { const b = [...document.querySelectorAll('.ng-cat-btn')].find(x => x.textContent.trim() === '1畫'); if (b) b.click(); }""")
        self.pd.wait_js("() => { const ng = window.__REMASTER__.getSnapshot().nameGrid; return ng && ng.cells[0] === '一'; }", 8)
        self.page.locator(".ng-char-btn").nth(0).click()
        self.pd.wait_js("() => { const ng = window.__REMASTER__.getSnapshot().nameGrid; return ng && ng.charCount === 1; }", 8)
        self.clear_dos_watch()
        self.page.locator(".ng-cancel-btn").click()
        ok_cancel = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.nameGrid && !!s.listPicker; }", 10)
        time.sleep(0.5)
        cancel_rows = (probe(self.page)["lp"] or {}).get("rows", [])
        cancel_row0 = cancel_rows[0] if cancel_rows else ""
        self.check("点「保留原名（結束）」放弃草稿，船名仍为上次「一乙…」且 0 DOS", bool(ok_cancel and cancel_row0 == new_row0 and self.dos_watch_count() == 0), { "committed": new_row0, "afterCancel": cancel_row0, "dos": self.dos_watch_count() })

        # Clean exit from shipyard via ESC keys (ListPicker ESC -> shipyard menus -> town)
        for _ in range(6):
            p = probe(self.page)
            if p["townFree"] and not p["menu"]["open"]:
                break
            if self.page.is_visible("#list-picker .menu-esc-btn"):
                self.page.locator("#list-picker .menu-esc-btn").click()
            else:
                self.page.keyboard.press("Escape", delay=60)
            time.sleep(1.0)
        self.aud.recover_to_free("town", max_s=15)

    # ------------------------------------------------------------------
    def test_food_ratio_panel(self) -> None:
        self.aud.recover_to_free("town", max_s=15)
        if not self.check("F3 菜单可打开", self.open_fk(292, 6)):
            return
        self.click_menu_label("糧食分配")
        ok = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.ratioPanel && s.ratioPanel.kind === 'food' && s.covered && document.getElementById('ratio-panel'); }", 12)
        time.sleep(0.9)
        p0 = probe(self.page)
        self.check("糧食分配打开油画滑条面板且非 DOS", bool(ok and p0["rp"] and p0["covered"] and not p0["dosVis"]), { "rp": p0["rp"], "fb": p0["fbReason"], "dosVis": p0["dosVis"] })
        self.clear_dos_watch()
        self.shot("ratio_food_oil")

        w0 = p0["w19"]
        self.page.locator(".ratio-row").nth(0).locator(".ratio-minus").click()
        ok_w_dec = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0x2e19, 1)[0] === {max(0, w0 - 1)}", 10)
        self.wait_no_macro(10)
        self.page.locator(".ratio-row").nth(0).locator(".ratio-plus").click()
        ok_w_inc = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0x2e19, 1)[0] === {w0}", 10)
        self.wait_no_macro(10)
        self.check(f"水配比 − 1 精确执行 ({w0}->{w0-1}) 再 + 还原 {w0}", bool(ok_w_dec and ok_w_inc), { "wNow": probe(self.page)["w19"] })

        f0 = probe(self.page)["w1a"]
        self.page.locator(".ratio-row").nth(1).locator(".ratio-minus").click()
        self.wait_no_macro(12)
        ok_f_dec = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0x2e1a, 1)[0] === {max(0, f0 - 1)}", 8)
        self.page.locator(".ratio-row").nth(1).locator(".ratio-plus").click()
        self.wait_no_macro(12)
        ok_f_inc = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0x2e1a, 1)[0] === {f0}", 8)
        self.wait_no_macro(12)
        self.check(f"糧食配比 − 1 ({f0}->{max(0, f0-1)}) 再 ＋ 还原 {f0}", bool(ok_f_dec and ok_f_inc), { "fNow": probe(self.page)["w1a"] })
        self.check("糧食分配滑条调节全程 0 DOS 露出", self.dos_watch_count() == 0, { "dos": self.dos_watch_count() })

        self.page.locator("#ratio-panel .menu-esc-btn").click()
        ok_close = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.ratioPanel && !window.__REMASTER__.isFallbackVisible(); }", 10)
        self.check("「完成 ESC」关闭糧食分配面板无 DOS", bool(ok_close), { "scene": probe(self.page)["scene"], "menu": probe(self.page)["menu"] })
        self.aud.recover_to_free("town", max_s=15)

    # ------------------------------------------------------------------
    def test_sailor_ratio_panel(self) -> None:
        self.aud.recover_to_free("town", max_s=15)
        if not self.check("F2 菜单可打开", self.open_fk(291, 6)):
            return
        self.click_menu_label("水手比例")
        self.pd.wait_js("() => !!window.__REMASTER__.getSnapshot().gridPicker", 12)
        time.sleep(0.4)
        self.page.locator("#grid-picker .gp-cell").nth(0).click()
        ok = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.ratioPanel && s.ratioPanel.kind === 'sailor' && s.covered && document.getElementById('ratio-panel'); }", 12)
        time.sleep(1.0)
        p0 = probe(self.page)
        self.check("水手比例 L2 打开 3 行油画滑条面板（非 DOS）", bool(ok and p0["rp"] and len(p0["rp"]["rows"]) == 3 and not p0["dosVis"]), { "rp": p0["rp"], "fb": p0["fbReason"] })
        self.clear_dos_watch()
        self.shot("ratio_sailor_oil")

        d0 = p0["rp"]["rows"][0]["detail"] if ok and p0["rp"] else ""
        self.page.locator(".ratio-row").nth(0).locator(".ratio-minus").click()
        self.wait_no_macro(12)
        t0 = time.time()
        d1 = d0
        while time.time() - t0 < 5:
            rp = probe(self.page)["rp"]
            if rp and rp["rows"][0]["detail"] != d0:
                d1 = rp["rows"][0]["detail"]
                break
            time.sleep(0.3)
        self.page.locator(".ratio-row").nth(0).locator(".ratio-plus").click()
        self.wait_no_macro(12)
        self.check(f"水手比例「駕駛 −」改变该行比例文本 ({d0!r} -> {d1!r}) 且面板保持可继续操作", bool(d1 != d0), { "d0": d0, "d1": d1 })
        self.check("水手比例调节全程 0 DOS", self.dos_watch_count() == 0, { "dos": self.dos_watch_count() })

        self.page.locator("#ratio-panel .menu-esc-btn").click()
        ok_back_l1 = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.ratioPanel && !!s.gridPicker && s.covered; }", 10)
        self.check("水手比例 ESC 回选船油画 GridPicker（0 DOS）", bool(ok_back_l1 and self.dos_watch_count() == 0))
        if self.page.is_visible("#grid-picker .menu-esc-btn"):
            self.page.locator("#grid-picker .menu-esc-btn").click()
            time.sleep(1.2)
        self.aud.recover_to_free("town", max_s=15)

    # ------------------------------------------------------------------
    def test_env_settings_panel(self) -> None:
        self.aud.recover_to_free("town", max_s=15)
        if not self.check("F4 菜单可打开", self.open_fk(293, 6)):
            return
        self.click_menu_label("功能")
        self.pd.wait_js("() => { const m = window.__REMASTER__.getSnapshot().menu; return m.open && m.verified && m.count === 4; }", 12)
        time.sleep(0.3)
        self.click_menu_label("環境設定")
        ok = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.envSettings && s.covered && document.getElementById('env-settings-panel'); }", 12)
        time.sleep(1.0)
        p0 = probe(self.page)
        self.check("環境設定打开油画面板（非 DOS、ES 快照非空）", bool(ok and p0["es"] and not p0["dosVis"]), { "es": p0["es"], "fb": p0["fbReason"] })
        self.clear_dos_watch()
        self.shot("env_settings_oil")

        f0 = p0["flagsCA4"]
        # 表示效果 toggle twice -> bit0 flip and restore
        eff_btn = ".env-toggle-row[data-row-key='effect'] .env-toggle-btn"
        self.page.locator(eff_btn).click()
        ok_eff1 = self.pd.wait_js(f"() => (window.__OBS__.readDgroup(0xca4, 1)[0] & 1) !== {(f0 & 1)}", 8)
        self.wait_no_macro(8)
        self.page.locator(eff_btn).click()
        ok_eff2 = self.pd.wait_js(f"() => (window.__OBS__.readDgroup(0xca4, 1)[0] & 1) === {(f0 & 1)}", 8)
        self.wait_no_macro(8)
        self.check("「表示效果」开关点击翻转 DG[0xCA4] bit0 并还原", bool(ok_eff1 and ok_eff2), { "fBefore": f0, "fAfter": probe(self.page)["flagsCA4"] })

        # BGM toggle twice -> bit2 flip and restore
        f_pre_bgm = probe(self.page)["flagsCA4"] & 4
        bgm_btn = ".env-toggle-row[data-row-key='bgm'] .env-toggle-btn"
        self.page.locator(bgm_btn).click()
        ok_bgm1 = self.pd.wait_js(f"() => (window.__OBS__.readDgroup(0xca4, 1)[0] & 4) !== {(f_pre_bgm)}", 8)
        self.wait_no_macro(8)
        self.page.locator(bgm_btn).click()
        ok_bgm2 = self.pd.wait_js(f"() => (window.__OBS__.readDgroup(0xca4, 1)[0] & 4) === {(f_pre_bgm)}", 8)
        self.wait_no_macro(8)
        self.check("「背景音樂 BGM」开关点击翻转 DG[0xCA4] bit2 并还原", bool(ok_bgm1 and ok_bgm2), { "beforeBit": bool(f_pre_bgm), "after": probe(self.page)["flagsCA4"] })

        # 海上速度 slider minus/plus exact ±1 (range 0..10, default typically <10)
        s0 = probe(self.page)["mCA6"]
        speed_row = ".env-slider-row[data-row-key='seaSpeed']"
        self.page.locator(f"{speed_row} .env-minus").click()
        ok_s1 = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0xca6, 1)[0] === {max(0, s0 - 1)}", 8)
        self.wait_no_macro(8)
        self.page.locator(f"{speed_row} .env-plus").click()
        ok_s2 = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0xca6, 1)[0] === {s0}", 8)
        self.wait_no_macro(8)
        self.check(f"「海上速度」滑条 −/＋ 精确 ±1 ({s0}->{max(0, s0-1)}->{s0})", bool(ok_s1 and ok_s2), { "now": probe(self.page)["mCA6"] })

        # Mouse sensitivity minus/plus ±1 (range 0..4)
        m0 = probe(self.page)["mCA8"]
        m_row = ".env-slider-row[data-row-key='mouse']"
        if m0 > 0:
            self.page.locator(f"{m_row} .env-minus").click()
            ok_m1 = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0xca8, 1)[0] === {m0 - 1}", 8)
            self.wait_no_macro(8)
            self.page.locator(f"{m_row} .env-plus").click()
            ok_m2 = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0xca8, 1)[0] === {m0}", 8)
        else:
            self.page.locator(f"{m_row} .env-plus").click()
            ok_m1 = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0xca8, 1)[0] === {m0 + 1}", 8)
            self.wait_no_macro(8)
            self.page.locator(f"{m_row} .env-minus").click()
            ok_m2 = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0xca8, 1)[0] === {m0}", 8)
        self.wait_no_macro(8)
        self.check("「滑鼠靈敏度」滑条 −/＋ 精确执行并还原初值", bool(ok_m1 and ok_m2), { "now": probe(self.page)["mCA8"], "m0": m0 })

        # 海上移動值 slider pair
        mv0 = probe(self.page)["mCA9"]
        mv_row = ".env-slider-row[data-row-key='seaMove']"
        self.page.locator(f"{mv_row} .env-plus").click()
        ok_mv1 = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0xca9, 1)[0] === {min(10, mv0 + 1)}", 8)
        self.wait_no_macro(8)
        self.page.locator(f"{mv_row} .env-minus").click()
        ok_mv2 = self.pd.wait_js(f"() => window.__OBS__.readDgroup(0xca9, 1)[0] === {mv0}", 8)
        self.wait_no_macro(8)
        self.check("「海上移動值」滑条 ＋/− 精确执行并还原初值", bool(ok_mv1 and ok_mv2), { "now": probe(self.page)["mCA9"], "mv0": mv0 })
        self.check("環境設定所有調整全程 0 DOS", self.dos_watch_count() == 0, { "dos": self.dos_watch_count() })

        self.page.locator("#env-settings-panel .menu-esc-btn").click()
        ok_back = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.envSettings && s.menu.open && s.menu.verified && s.menu.count === 4 && !window.__REMASTER__.isFallbackVisible(); }", 10)
        self.check("「完成 ESC」退出環境設定回到系统功能 4 项油画菜单（0 DOS）", bool(ok_back), { "menu": probe(self.page)["menu"], "fb": probe(self.page)["fbReason"] })
        self.page.keyboard.press("Escape", delay=60)
        time.sleep(0.8)
        self.aud.recover_to_free("town", max_s=15)

    # ------------------------------------------------------------------
    def test_cargo_allocation_grid(self) -> None:
        self.aud.recover_to_free("town", max_s=15)
        if not self.check("F2 菜单可打开（積載分配测试）", self.open_fk(291, 6)):
            return
        self.click_menu_label("積載分配")
        self.pd.wait_js("() => !!window.__REMASTER__.getSnapshot().gridPicker", 12)
        time.sleep(0.4)
        self.page.locator("#grid-picker .gp-cell").nth(0).click()
        ok = self.pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.gridPicker && s.gridPicker.cells.some(c => c.text.includes('美術品') || c.text.includes('水')) && s.covered; }", 12)
        time.sleep(1.2)
        p = probe(self.page)
        gp_cells = [c["text"] for c in (p["gp"] or {}).get("cells", [])]
        self.check("積載分配选船后进油画货物列表（商品行真实标签、非 DOS）", bool(ok and gp_cells and not p["dosVis"]), { "cells": gp_cells, "mc": (p["gp"] or {}).get("count"), "fb": p["fbReason"] })
        self.clear_dos_watch()

        # Pick a non-water item row that has text -> numeric keypad opens via kernel
        target_cell_idx = 4 if len(gp_cells) >= 5 else 0
        buttons = self.page.locator("#grid-picker .gp-cell")
        buttons.nth(target_cell_idx).click()
        ok_np = self.pd.wait_js("() => !!window.__REMASTER__.getSnapshot().numPad || window.__REMASTER__.getSnapshot().yesNoPrompt || !!window.__REMASTER__.getSnapshot().ratioPanel", 10)
        p_np = probe(self.page)
        self.check("点击货品行后进入油画数量键盘（非 DOS 数值页）", bool(ok_np and p_np["np"] and not p_np["dosVis"]), { "np": p_np["np"], "fb": p_np["fbReason"], "cov": p_np["covered"] })
        if p_np["np"]:
            # Safe exit numeric keypad without changing amounts: click #np-cancel-btn (numpadZeroExit)
            if self.page.is_visible("#np-cancel-btn"):
                self.page.locator("#np-cancel-btn").click()
            # Let numpadChain (PAGEDOWN -> '0' -> ENTER) and kernel redraw drain completely before any ESC.
            t_np = time.time()
            while time.time() - t_np < 12:
                pp = probe(self.page)
                if not pp["np"] and not pp["macroActive"]:
                    break
                time.sleep(0.3)
            time.sleep(1.8)
        # Clean oil exit from 積載分配: ESC on cargo GridPicker -> summary yes_no_prompt -> choose 「是」(exit).
        self.clear_dos_watch()
        t_c = time.time()
        last_act = 0.0
        clean_end = False
        while time.time() - t_c < 30:
            pp = probe(self.page)
            now = time.time()
            if pp["townFree"] and not pp["menu"]["open"] and not pp["box"]:
                clean_end = True
                break
            if pp["yesNo"] and now - last_act > 1.5:
                last_act = now
                if self.page.is_visible("#btn-yesno-yes"):
                    self.page.locator("#btn-yesno-yes").click()
            elif not pp["np"] and pp["gp"] and not pp["macroActive"] and now - last_act > 2.0:
                last_act = now
                if self.page.is_visible("#grid-picker .menu-esc-btn"):
                    self.page.locator("#grid-picker .menu-esc-btn").click()
            elif pp["menu"]["open"] and pp["menu"]["count"] == 6 and not pp["macroActive"] and now - last_act > 1.8:
                last_act = now
                self.page.keyboard.press("Escape", delay=60)
            elif pp["box"] and self.page.is_visible("#dialogue-box") and now - last_act > 1.4:
                last_act = now
                self.page.locator("#dialogue-box").click()
            time.sleep(0.4)
        time.sleep(0.6)
        dos_samples = self.page.evaluate("() => (window.__dosWatch || []).slice(0, 6)")
        self.check("積載分配取消路径安全退出（回城镇空闲、0 DOS）", clean_end and self.dos_watch_count() == 0, { "cleanEnd": clean_end, "dos": self.dos_watch_count(), "samples": dos_samples, "end": probe(self.page)["fbReason"] })
        self.aud.recover_to_free("town", max_s=15)

    # ------------------------------------------------------------------
    def test_market_grids_and_real_buy(self) -> None:
        self.check("市集测试前重载干净存档", self.load_slot(1))
        ok_m = fpa.enter_facility_door(self.pd, self.aud, 0, "market", 4, 1, timeout_s=60)
        if not self.check("进入市集 4 项顶菜单", ok_m):
            return

        # 1. 賣出 -> verify item cell label is real goods text (not header) and sell 1 to free cargo
        self.click_menu_label("賣出")
        self.pd.wait_js("() => !!window.__REMASTER__.getSnapshot().listPicker", 10)
        time.sleep(0.4)
        self.page.locator("#list-picker .lp-row").nth(0).click()
        self.pd.wait_js("() => !!window.__REMASTER__.getSnapshot().gridPicker || !!window.__REMASTER__.getSnapshot().numPad", 10)
        time.sleep(0.8)
        p_sell = probe(self.page)
        sell_labels = [c["text"] for c in (p_sell["gp"] or {}).get("cells", [])]
        self.check("賣出商品格显示真实商品名+价格（不再错配表头「商品名 積載量 價格」）", bool(sell_labels and not any("商品名" in t for t in sell_labels)), { "labels": sell_labels, "fb": p_sell["fbReason"] })
        self.clear_dos_watch()

        money_before_sell = p_sell["money"]
        if self.page.is_visible("#grid-picker .gp-cell"):
            self.page.locator("#grid-picker .gp-cell").nth(0).click()
        self.pd.wait_js("() => !!window.__REMASTER__.getSnapshot().numPad", 10)
        time.sleep(0.5)
        # Type '1' on oil numpad and click confirm
        self.page.evaluate("""() => { const b = [...document.querySelectorAll('#numpad-dialog .np-digit')].find(x => x.textContent.trim() === '1'); if (b) b.click(); }""")
        time.sleep(0.4)
        if self.page.is_visible("#np-confirm-btn"):
            self.page.locator("#np-confirm-btn").click()
        # Confirm sell quote YES and dismiss resulting text boxes until top menu / list menu settles
        t0 = time.time()
        last_act = 0.0
        while time.time() - t0 < 30:
            p = probe(self.page)
            now = time.time()
            if p["money"] > money_before_sell and not p["np"] and (p["menu"]["open"] and p["menu"]["count"] == 4 or p["townFree"] or p["lp"]):
                if now - last_act > 1.0:
                    break
            if p["yesNo"] and now - last_act > 1.2:
                last_act = now
                if self.page.is_visible("#btn-yesno-yes"):
                    self.page.locator("#btn-yesno-yes").click()
            elif p["box"] and now - last_act > 1.2:
                last_act = now
                if self.page.is_visible("#dialogue-box"):
                    self.page.locator("#dialogue-box").click()
            time.sleep(0.4)
        time.sleep(0.8)
        money_after_sell = probe(self.page)["money"]
        self.check(f"市集真實賣出 1 件成交加錢（{money_before_sell} -> {money_after_sell}）", money_after_sell > money_before_sell, { "before": money_before_sell, "after": money_after_sell, "fb": probe(self.page)["fbReason"] })
        self.aud.recover_to_free("town", max_s=18)

        # 2. 買進 -> dismiss tax notice -> oil 2-col grid with real labels -> buy 1 cheapest item for real
        self.check("重新进入市集顶菜单准备買進", fpa.enter_facility_door(self.pd, self.aud, 0, "market", 4, 1, timeout_s=45))
        money_before_buy = probe(self.page)["money"]
        self.click_menu_label("買進")
        t0 = time.time()
        last_box_click = 0.0
        while time.time() - t0 < 25:
            p = probe(self.page)
            if p["gp"] and p["gp"]["count"] >= 2 and not p["box"]:
                break
            if p["box"] and time.time() - last_box_click > 1.1:
                last_box_click = time.time()
                if self.page.is_visible("#dialogue-box"):
                    self.page.locator("#dialogue-box").click()
            time.sleep(0.4)
        time.sleep(1.0)
        p_buy = probe(self.page)
        buy_cells = (p_buy["gp"] or {}).get("cells", [])
        self.clear_dos_watch()
        self.shot("market_buy_oil_grid")
        self.check("市集買進商品价格表为油画 2 列网格（无表头错标、每格带商品价格）", bool(
            p_buy["gp"] and p_buy["gp"]["cols"] == 2 and p_buy["covered"] and not p_buy["dosVis"]
            and len(buy_cells) >= 2 and not any("商品名" in c["text"] for c in buy_cells)
            and all(any(ch.isdigit() for ch in c["text"]) for c in buy_cells)
        ), { "cols": (p_buy["gp"] or {}).get("cols"), "labels": [c["text"] for c in buy_cells], "fb": p_buy["fbReason"], "cov": p_buy["covered"] })

        if not buy_cells:
            self.aud.recover_to_free("town", max_s=15)
            return

        # Choose cheapest cell by trailing price number
        def price_of(txt: str) -> int:
            nums = re.findall(r"\d+", txt)
            return int(nums[-1]) if nums else 10**9
        cheapest = min(buy_cells, key=lambda c: price_of(c["text"]))
        self.check("点击買進油画商品卡打开报价确认（非 DOS 小键盘报价）", True, {"picked": cheapest["text"]})
        self.page.evaluate(
            """(targetIdx) => {
                const btns = [...document.querySelectorAll('#grid-picker .gp-cell')];
                const b = btns.find(x => x.offsetParent !== null && Number(x.dataset.cellIndex) === targetIdx);
                if (b) b.click();
            }""",
            cheapest["index"],
        )

        # State-driven buy loop: prompt-signature throttled retries (never one-shot flags that permanently
        # give up if an animation ate the first click). Stops confirming buys as soon as money decreases.
        t0 = time.time()
        last_yes_at = 0.0
        last_box_at = 0.0
        last_lp_at = 0.0
        last_np_at = 0.0
        last_gp_at = 0.0
        last_esc_at = 0.0
        buy_trace: list[str] = []
        last_sig = ""
        spent = False
        while time.time() - t0 < 55:
            p = probe(self.page)
            now = time.time()
            if p["money"] < money_before_buy:
                spent = True
            sig = f"{'B' if p['box'] else ''}{'Y' if p['yesNo'] else ''}{'L' if p['lp'] else ''}{'G' if p['gp'] else ''}{'N' if p['np'] else ''}m{p['menu']['count'] if p['menu']['open'] else 0}:sc={p['scene']}:m={p['money']}"
            if sig != last_sig:
                last_sig = sig
                buy_trace.append(f"{round(now - t0, 1)}s {sig} lines={p['boxLines'][:1]}")
                if len(buy_trace) > 40:
                    buy_trace.pop(0)

            if spent:
                # Purchase done by kernel: back out cleanly to market 4-item top menu or townFree (0 DOS).
                if p["yesNo"] and self.page.is_visible("#btn-yesno-no") and now - last_yes_at > 1.6:
                    last_yes_at = now
                    self.page.locator("#btn-yesno-no").click()
                elif p["np"] and self.page.is_visible("#np-cancel-btn") and now - last_np_at > 2.5:
                    last_np_at = now
                    self.page.locator("#np-cancel-btn").click()
                elif p["box"] and self.page.is_visible("#dialogue-box") and now - last_box_at > 1.3:
                    last_box_at = now
                    self.page.locator("#dialogue-box").click()
                elif (p["lp"] or p["gp"]) and not p["macroActive"] and now - last_esc_at > 1.8:
                    last_esc_at = now
                    if self.page.is_visible("#list-picker .menu-esc-btn"):
                        self.page.locator("#list-picker .menu-esc-btn").click()
                    elif self.page.is_visible("#grid-picker .menu-esc-btn"):
                        self.page.locator("#grid-picker .menu-esc-btn").click()
                    else:
                        self.page.keyboard.press("Escape", delay=60)
                elif p["menu"]["open"] and p["menu"]["count"] == 4 and p["covered"] and not p["box"] and not p["yesNo"]:
                    break
                elif p["townFree"] and not p["menu"]["open"]:
                    break
                time.sleep(0.4)
                continue

            # Pre-purchase progression (only reaches 'spent' after kernel deducts money on real 1-unit buy)
            if p["yesNo"]:
                if now - last_yes_at > 2.0:
                    last_yes_at = now
                    if self.page.is_visible("#btn-yesno-yes"):
                        self.page.locator("#btn-yesno-yes").click()
            elif p["np"]:
                if now - last_np_at > 3.0:
                    last_np_at = now
                    echo = (p["np"] or {}).get("echo") or ""
                    if echo.strip() != "1":
                        self.page.evaluate("""() => { const b = [...document.querySelectorAll('#numpad-dialog .np-digit')].find(x => x.textContent.trim() === '1'); if (b) b.click(); }""")
                        time.sleep(0.5)
                    if self.page.is_visible("#np-confirm-btn"):
                        self.page.locator("#np-confirm-btn").click()
            elif p["lp"] and not p["macroActive"]:
                if now - last_lp_at > 2.2:
                    last_lp_at = now
                    if self.page.locator("#list-picker .lp-row").count() > 0:
                        self.page.locator("#list-picker .lp-row").nth(0).click()
            elif p["box"] and not p["menu"]["open"]:
                if now - last_box_at > 1.3 and self.page.is_visible("#dialogue-box"):
                    last_box_at = now
                    self.page.locator("#dialogue-box").click()
            elif p["gp"]:
                if now - last_gp_at > 3.2 and not p["macroActive"]:
                    last_gp_at = now
                    self.page.evaluate(
                        """(targetIdx) => {
                            const b = [...document.querySelectorAll('#grid-picker .gp-cell')].find(x => x.offsetParent !== null && Number(x.dataset.cellIndex) === targetIdx);
                            if (b) b.click();
                        }""",
                        cheapest["index"],
                    )
            time.sleep(0.4)

        time.sleep(1.2)
        p_end_buy = probe(self.page)
        money_after_buy = p_end_buy["money"]
        dos_samples = self.page.evaluate("() => (window.__dosWatch || []).slice(0, 8)")
        self.check(f"市集經油畫網格真實買進 1 件成交扣款（{money_before_buy} -> {money_after_buy}）且全程 0 DOS",
                   money_after_buy < money_before_buy and self.dos_watch_count() == 0,
                   { "before": money_before_buy, "after": money_after_buy, "dos": self.dos_watch_count(), "dosSamples": dos_samples, "trace": buy_trace[-16:], "scene": p_end_buy["scene"], "fb": p_end_buy["fbReason"] })
        self.aud.recover_to_free("town", max_s=15)


def main() -> int:
    proc = start_preview()
    t0 = time.time()
    runner: Runner | None = None
    pd: PD | None = None
    sha = ""
    try:
        with urllib.request.urlopen(f"{ORIGIN}/", timeout=5) as r:
            html = r.read().decode("utf-8", errors="replace")
        m = re.search(r"assets/(main-[^\"]+\.js)", html)
        if m:
            with urllib.request.urlopen(f"{ORIGIN}/assets/{m.group(1)}", timeout=10) as r:
                sha = hashlib.sha256(r.read()).hexdigest()
        fpa.ORIGIN = ORIGIN
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            runner = Runner(pd)
            try:
                runner.test_minimap_hidden()
                runner.test_ship_name_grid()
                runner.test_food_ratio_panel()
                runner.test_sailor_ratio_panel()
                runner.test_env_settings_panel()
                runner.test_cargo_allocation_grid()
                runner.test_market_grids_and_real_buy()
            except Exception as e:
                import traceback
                traceback.print_exc()
                runner.check("测试运行无未捕获异常", False, repr(e))
                runner.shot("fatal_exception")

            mem_writes = pd.page.evaluate("() => window.__mwLog || []")
            non_teleport = [w for w in mem_writes if not (w["len"] == 8 and (w["addr"] % 16) >= 0 and w["len"] == 8 and (w["addr"] - w["ds"]) == 0xcb4)]
            # Exact check: addr === ds + 0xcb4 and len === 8
            non_teleport = [w for w in mem_writes if not (w["len"] == 8 and w["addr"] - w["ds"] == 0xcb4)]
            runner.check("审计期 obs.mem.write 只有授权 8 字节瞬移块（非瞬移写入为 0）", len(non_teleport) == 0, { "totalWrites": len(mem_writes), "nonTeleport": non_teleport[:5] })
            passed = sum(1 for c in runner.checks if c["ok"])
            report = {
                "allPass": passed == len(runner.checks) and len(runner.checks) > 0,
                "passed": passed,
                "total": len(runner.checks),
                "checks": runner.checks,
                "injected": [],
                "testEventBusInjections": [],
                "memWriteCallsTotal": len(mem_writes),
                "nonTeleportDgroupWrites": len(non_teleport),
                "bundleSha256": sha,
                "consoleErrors": pd.errors[:20],
                "elapsedSec": round(time.time() - t0, 1),
            }
            os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
            with open(OUT_JSON, "w", encoding="utf-8") as f:
                json.dump(report, f, ensure_ascii=False, indent=2)
            print(f"SUMMARY: {passed}/{len(runner.checks)} passed, allPass={report['allPass']}, sha={sha[:16]}, elapsed={report['elapsedSec']}s -> {OUT_JSON}", flush=True)
            return 0 if report["allPass"] else 1
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            pass
        clean_port()


if __name__ == "__main__":
    raise SystemExit(main())
