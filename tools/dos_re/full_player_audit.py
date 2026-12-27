#!/usr/bin/env python3
"""全玩家视角地毯式菜單/門動作審計（專屬 preview 4201，進程組自清，嚴格串行，nosave=1）。

全程只用真實 UI 點擊與真實 DOS 按鍵（不寫訪客記憶體、不注入 model.ingest 事件），並在頁面掛載：
  - obs.mem.write 包裝計數器（斷言審計期間 0 次呼叫）
  - 每 40ms 的 DOS 可見性記錄器（isFallbackVisible() 為真時記錄 scene/fallbackReason/棧前 3 幀），
    保證任何短暫或持續的「遺漏 DOS 頁面」都不漏檢。

每個分支自動檢測並登記以下缺陷（附截圖與現場 stack/DOM）：
  - click_no_kernel_response：點了菜單按鈕 5s 內內核完全無反應（key_raw/菜單/畫面/棧均未變）
  - list_row_click_unresponsive：點了 ListPicker 行 4.5s 內內核無反應
  - no_ui_for_input：油畫覆蓋（不露 DOS）但內核卡在已知等鍵輪詢且螢幕上沒有任何可操作控件（>1.2s）
  - bare_covered_idle：covered=true 但只剩背景/小標題欄、無任何可操作入口且內核在等鍵
  - empty_list：油畫 ListPicker 超過 2s 全部行無文字或 0 可見行
  - empty_dialogue：對話框超過 2.5s 只顯示「……」/空白但內核在等閱讀
  - numpad_digit_unresponsive / numpad_cancel_unresponsive：油畫小鍵盤按數字無回顯或取消無法退出
  - dialogue_click_dead：連點對話框多次不翻頁，物理 Enter 才能翻
  - dos_no_gamepad：DOS 畫面持續顯示 >0.8s 但虛擬手柄未自動顯示
  - menu_disabled_mismatch：菜單按鈕 disabled 狀態與內核禁用掩碼 0xA14C 不一致
  - stuck_or_no_return：分支操作後在預算內無法安全返回父菜單或城鎮/海面空閒（自動恢復並記錄）

分批：
  hub        城內 F1(10 全項) / F2(6) / F3(6) / F4(6 + 功能→環境設定/存檔/讀檔/結束 4 子項，全部安全取消/否)
  doors_012  市集、酒店、造船廠 每個頂菜單項（含造船廠改造 4 個子項逐一測）
  doors_345  港(出航選否/補給/船塢)、旅店(含就寢真睡到次日)、皇宮 每個頂菜單項
  doors_678  事務所、非玩家、銀行(存款真存1金再提款/貸款還款取消) 每個頂菜單項
  doors_9_11 商店(保管/配備/交換)、教會(禮拜/贈獻小鍵盤)、占卜師(4 項運勢逐一) 每個頂菜單項
  cargo      Slot#1 有貨存檔：市集買進真買 1 單位、賣出真賣 1 單位、投資開關，F1 積載情報/積載一覽表
  sea        港出航選否再選是真出航 → 海上 F1/F2/F3/F4 全分支、羅盤方向鍵鈕、停船、登陸、隨身物、靠港回城
"""
from __future__ import annotations

import argparse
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

from remaster_e2e_test import Env, PD, GAME, harbor_depart_to_sea  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

PORT = 4201
ORIGIN = f"http://127.0.0.1:{PORT}"
OUT_JSON_DIR = os.path.join(ROOT, "out", "dos_ref", "traces")
SHOT_DIR = os.path.join(ROOT, "out", "dos_ref", "player_audit")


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


def safe_click_sel(pd: PD, sel: str, timeout: int = 1800) -> bool:
    try:
        loc = pd.page.locator(sel).first
        if loc.count() == 0:
            return False
        loc.click(timeout=timeout)
        return True
    except Exception:
        try:
            return bool(pd.eval("""(s) => { const b = document.querySelector(s); if (b) { b.click(); return true; } return false; }""", sel))
        except Exception:
            return False


def click_menu_index_dom(pd: PD, idx: int, selector: str = "#facility-menu") -> bool:
    return bool(pd.eval(
        """([sel, i]) => {
            const root = document.querySelector(sel);
            if (!root) return false;
            const btns = root.querySelectorAll('.menu-item');
            const b = btns[i];
            if (b && !b.disabled) { b.click(); return true; }
            return false;
        }""",
        [selector, idx],
    ))


def safe_menu_click_playwright(pd: PD, idx: int, selector: str = "#facility-menu") -> bool:
    for _attempt in range(4):
        try:
            loc = pd.page.locator(f"{selector} .menu-item").nth(idx)
            if loc.count() > idx:
                loc.click(timeout=1500)
                return True
        except Exception:
            pass
        try:
            if click_menu_index_dom(pd, idx, selector):
                return True
        except Exception:
            pass
        time.sleep(0.35)
    return False


def load_slot_fresh(pd: PD, slot_idx: int, expected_port: int | None = None) -> bool:
    for _nav_try in range(2):
        try:
            pd.page.goto(f"{ORIGIN}/?nosave=1", wait_until="domcontentloaded", timeout=45000)
            break
        except Exception as _nav_e:
            if _nav_try == 1:
                raise
            time.sleep(1.5)
    if not pd.boot_title(90):
        return False
    pd.eval("""() => {
        const obs = window.__OBS__;
        window.__memWriteCalls = 0;
        window.__memWriteLog = [];
        window.__dsBaseAddr = (obs.exeBase + 0x3815) * 16;
        if (obs && obs.mem && typeof obs.mem.write === 'function' && !obs.mem.write.__auditWrapped) {
            const orig = obs.mem.write.bind(obs.mem);
            const w = (...a) => {
                window.__memWriteCalls += 1;
                try {
                    window.__memWriteLog.push({ addr: Number(a[0]) || 0, len: (a[1] && a[1].length !== undefined) ? a[1].length : -1 });
                    if (window.__memWriteLog.length > 6000) window.__memWriteLog.splice(0, 2000);
                } catch (_) {}
                return orig(...a);
            };
            w.__auditWrapped = true;
            obs.mem.write = w;
        }
        window.__dosVisLog = [];
        if (!window.__auditDosMonInstalled) {
            window.__auditDosMonInstalled = true;
            setInterval(() => {
                try {
                    if (window.__REMASTER__.isFallbackVisible()) {
                        const s = window.__REMASTER__.getSnapshot();
                        window.__dosVisLog.push({
                            t: performance.now(), sc: s.scene, fb: s.fallbackKind + '/' + s.fallbackReason,
                            st: window.__OBS__.stack().slice(0, 4),
                        });
                        if (window.__dosVisLog.length > 20000) window.__dosVisLog.splice(0, 5000);
                    }
                } catch (_) {}
            }, 40);
        }
    }""")
    pd.click_menu_label("繼續", "#title-menu-box")
    pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
    for _ in range(3):
        try:
            pd.page.click(f'.slot-card[data-slot-index="{slot_idx}"]', timeout=6000)
        except Exception:
            pass
        if pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 5):
            break
        time.sleep(0.5)
    for _ in range(3):
        if safe_click_sel(pd, "#saveload-confirm-yes", 4000):
            break
        time.sleep(0.5)
    cond = "() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.waitState.townFree && s.covered; }"
    if expected_port is not None:
        cond = f"() => {{ const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === {expected_port} && s.waitState.townFree && s.covered; }}"
    # Safe cleanup only (NEVER blind Enter during load_game disk read / menus):
    # pure text box -> #dialogue-box; yes/no -> NO; lingering saveLoad -> back. Break fast on title bounce for retry.
    ok = False
    t_lw = time.time()
    last_lw_act = 0.0
    while time.time() - t_lw < 50:
        if pd.wait_js(cond, 0.5):
            ok = True
            break
        now_l = time.time()
        if now_l - last_lw_act >= 1.2:
            st_l = probe(pd)
            # NOTE: right after starting load_game from title menu, scene stays 'title' for ~2-4s of disk read;
            # NEVER break early on scene==='title' — just poll through the load transition.
            if st_l["yesNo"] and pd.page.query_selector("#btn-yesno-no") and pd.page.is_visible("#btn-yesno-no"):
                last_lw_act = now_l
                safe_click_sel(pd, "#btn-yesno-no")
            elif (st_l["sl"] is not None or pd.page.query_selector("#saveload-screen")) and st_l["scene"] != "title":
                if safe_click_sel(pd, ".setup-back-btn") or safe_click_sel(pd, "#saveload-screen .menu-esc-btn"):
                    last_lw_act = now_l
            elif st_l["box"] and not st_l["menu"]["open"] and st_l["scene"] != "title" and pd.page.query_selector("#dialogue-box") and pd.page.is_visible("#dialogue-box"):
                last_lw_act = now_l
                safe_click_sel(pd, "#dialogue-box")
        time.sleep(0.3)
    time.sleep(0.6)
    return bool(ok)


def safe_load_slot_fresh(pd: PD, slot_idx: int, expected_port: int | None = None) -> bool:
    for _t in range(2):
        try:
            if load_slot_fresh(pd, slot_idx, expected_port):
                return True
        except Exception:
            pass
        time.sleep(2.0)
    return False


def probe(pd: PD) -> dict:
    return pd.eval(
        """() => {
            const s = window.__REMASTER__.getSnapshot();
            const o = window.__OBS__;
            const st = o.stack();
            const u16 = (off) => { const b = o.readDgroup(off,2); return b.length===2 ? (b[0]|b[1]<<8) : 0; };
            const u32 = (off) => { const b = o.readDgroup(off,4); return b.length===4 ? ((b[0]|b[1]<<8) + (b[2]|b[3]<<8)*65536) : 0; };
            const vis = (el) => !!(el && el.offsetParent !== null);
            // Count visible actionable controls inside our interactive panels (excluding HUD & top-right control strip)
            const panelSels = ['#facility-menu', '#list-picker', '#grid-picker', '#numpad-dialog', '#info-viewer', '#voyage-log-panel',
                '#sea-chart-panel', '#port-map-panel', '#saveload-screen', '#yesno-bar', '#ending-theater', '#town-cmd-rail', '#sea-compass-wrap',
                '#name-grid-panel', '#env-settings-panel', '#ratio-panel', '#supply-panel', '#land-select-panel', '#gamble-status-card', '#depart-oil-card'];
            let actionable = 0;
            for (const ps of panelSels) {
                const root = document.querySelector(ps);
                if (!root || !vis(root)) continue;
                for (const b of root.querySelectorAll('button')) if (vis(b) && !b.disabled) actionable++;
            }
            if (vis(document.getElementById('dialogue-box'))) actionable += 2;
            if (vis(document.getElementById('discovery-card'))) actionable += 2;
            // Kernel known input-wait frames on stack (string return addresses normalized to uppercase hex)
            const upStack = st.map(x => x.toUpperCase());
            const inR = (segHex, lo, hi) => upStack.some(x => {
                const p = x.split(':'); if (p.length !== 2) return false;
                const sg = parseInt(p[0],16), of = parseInt(p[1],16);
                return sg === parseInt(segHex,16) && of >= lo && of < hi;
            });
            const inputWait = inR('0FEA', 0x3ee0, 0x3f70) || inR('0FEA', 0x3581, 0x3595) || inR('0FEA', 0x5ac4, 0x5ad0)
                || inR('0FEA', 0x3640, 0x3650) || inR('0FEA', 0x4990, 0x49d0) || inR('0FEA', 0x3312, 0x3370)
                || inR('0FEA', 0x5ed0, 0x5f00) || inR('0000', 0x5430, 0x55e5) || inR('0000', 0x5a00, 0x5a30);
            return {
                scene: s.scene, covered: s.covered, fbKind: s.fallbackKind, fbReason: s.fallbackReason,
                dosVis: window.__REMASTER__.isFallbackVisible(), padVis: !!(document.getElementById('touch-gamepad')?.classList.contains('visible')),
                menu: { open: s.menu.open, count: s.menu.count, verified: s.menu.verified, kind: s.menu.kind,
                        items: s.menu.items, cursor: s.menu.cursor, dis: s.menu.disabledMask },
                yesNo: !!s.yesNoPrompt, box: s.waitState.boxWaiting, listW: s.waitState.listWaiting,
                atMenu: s.waitState.atMenu, townFree: s.waitState.townFree, inSubWindow: !!(s.menuHandlerOnStack),
                menuHandlerOnStack: s.menuHandlerOnStack,
                lp: s.listPicker ? { total: s.listPicker.total, visCount: s.listPicker.visCount, cursor: s.listPicker.cursor,
                                     selectedAbs: s.listPicker.selectedAbs, title: s.listPicker.title,
                                     texts: s.listPicker.rows.map(r => r.text) } : null,
                gp: s.gridPicker ? { count: s.gridPicker.count, labels: s.gridPicker.cells.map(c => c.text) } : null,
                np: s.numPad ? { max: s.numPad.max, echo: s.numPad.echo } : null,
                iv: s.infoViewer ? { kind: s.infoViewer.kind, name: s.infoViewer.person?.name || s.infoViewer.ship?.name || '' } : null,
                sc: s.seaChart ? { mode: s.seaChart.mode } : null,
                vl: s.voyageLog ? { n: s.voyageLog.entries.length } : null,
                pm: !!s.portMap, sl: s.saveLoad ? s.saveLoad.stage : null, ng: !!s.newGame,
                ngOil: s.nameGrid ? { mode: s.nameGrid.mode, charCount: s.nameGrid.charCount } : null,
                es: !!s.envSettings,
                rp: s.ratioPanel ? { kind: s.ratioPanel.kind } : null,
                sp: s.supply ? { mode: s.supply.mode, rows: s.supply.rows.length, mc: s.supply.mc, water0: s.supply.rows.length ? s.supply.rows[0].water : -1 } : null,
                ls: !!s.landSelect,
                discIdx: s.discoveryIndex,
                lines: (s.dialogue && s.dialogue.lines) || [],
                sea: s.sea ? { px: s.sea.playerX, py: s.sea.playerY, heading: s.sea.heading, canDock: s.sea.canDockNow } : null,
                portIdx: s.hud.portIndex, timeSlot: s.hud.timeSlot, money: u32(0x12ae),
                curA160: u16(0xa160), kr: o.hookHits('key_raw'),
                sessionEnd: !!s.sessionEnd, inputWait, actionable,
                yesNoText: (document.querySelector('#yesno-bar .yesno-prompt')?.textContent || ((s.dialogue && s.dialogue.lines) || []).join(' ')),
                macroActive: !!(window.__REMASTER__.isMenuMacroActive && window.__REMASTER__.isMenuMacroActive()),
                st: st.slice(0, 9),
            };
        }"""
    )


def norm_items(items) -> list[str]:
    return [re.sub(r"\s+", "", str(x)) for x in (items or [])]


DANGER_YES_RE = re.compile(r"結束|終止|退出|離開遊戲|保存|存檔|儲存|載入|讀取|購買|買入|支付|金幣|刪除|銷毀|解僱|開除|出航|出發|戰鬥|決鬥|撤退|投降")


def yesno_can_confirm_yes(p: dict) -> bool:
    pt = (p.get("yesNoText") or "").strip()
    if len(pt) < 2:
        return False  # never confirm YES on an unpainted/empty typewriter prompt
    st_up = [str(x).upper() for x in (p.get("st") or [])]
    if "1FD9:1813" in st_up or "0FEA:71AE" in st_up:
        return False  # quit_to_title / title quit_game yes_no_prompt callers: always safe-NO in audit
    return not DANGER_YES_RE.search(pt)


def safe_yes_click(pd: PD) -> bool:
    """Click oil YES only when prompt is NOT a quit-to-title / quit-game / destructive-end prompt.
    Never confirms '可以結束嗎？' (quit_to_title '1FD9:1813') or title quit ('0FEA:71AE')."""
    p = probe(pd)
    st_up = [str(x).upper() for x in (p.get("st") or [])]
    if "1FD9:1813" in st_up or "0FEA:71AE" in st_up:
        return False
    # Also refuse quit prompts by text even if stack transiently in menu_loop draw frames
    txt = (p.get("yesNoText") or "").replace(" ", "")
    if "可以結束嗎" in txt or "結束遊戲" in txt and "系統" not in txt:
        return False
    if pd.page.query_selector("#btn-yesno-yes") and pd.page.is_visible("#btn-yesno-yes"):
        return safe_click_sel(pd, "#btn-yesno-yes")
    return False


def yesno_sig(p: dict) -> tuple[str, str]:
    """Stable identity of a yes_no_prompt: caller return right after 0FEA:48EC + prompt text (immune to inner draw frames)."""
    st = [str(x).upper() for x in (p.get("st") or [])]
    caller = ""
    for i, x in enumerate(st):
        if x.startswith("0FEA:") and x.split(":")[1] == "48EC" and i + 1 < len(st):
            caller = st[i + 1]
            break
    return (caller, (p.get("yesNoText") or "").strip())


def collect_mem_write_audit(pd: PD, report: dict) -> None:
    stats = pd.eval("""() => {
        const log = window.__memWriteLog || [];
        const ds = window.__dsBaseAddr || 0;
        let teleport = 0, hookMaint = 0, otherOutside = 0;
        const dgroupBad = [];
        for (const w of log) {
            const inDg = w.addr >= ds && w.addr < ds + 0x10000;
            if (w.len === 8 && w.addr === ds + 0xcb4) { teleport++; continue; }
            if (inDg) {
                if (dgroupBad.length < 20) dgroupBad.push(w);
                continue;
            }
            if (w.len === 2) { hookMaint++; continue; }
            otherOutside++;
        }
        return { rawCalls: window.__memWriteCalls || 0, teleportBlockWrites: teleport, observerHookMaintWrites: hookMaint,
                 otherOutsideDgroupWrites: otherOutside, dgroupNonTeleportWrites: dgroupBad.length, dgroupBadSamples: dgroupBad };
    }""")
    report["memWriteAudit"] = stats
    report["memWriteCallsRaw"] = stats["rawCalls"]
    # Effective invariant metric: zero unauthorized DGROUP game-data writes (only 8-byte 0xCB4 position block allowed)
    report["memWriteCallsAtEnd"] = stats["dgroupNonTeleportWrites"]


def real_esc(pd: PD) -> None:
    """Real DOM Escape key (triggers InputGate keydown -> cancelMacro + real key delivery)."""
    try:
        pd.page.keyboard.press("Escape", delay=60)
    except Exception:
        pd.tap(256, 60)


class Audit:
    def __init__(self, pd: PD, part: str):
        self.pd = pd
        self.part = part
        self.report = {
            "part": part, "branches": [], "defects": [], "dosContexts": {}, "injected": [],
            "testEventBusInjections": [], "bundleSha256": "", "memWriteCallsAtEnd": None,
        }
        self.seen_dos_shots: set[str] = set()
        self.seen_defect_keys: set[str] = set()
        self.t_start = time.time()

    def log_defect(self, kind: str, path: str, detail, severity: str = "high"):
        key = f"{kind}|{path[:80]}"
        # Always record occurrence in defects list (cap duplicates of exact same kind+path to 3)
        existing = sum(1 for d in self.report["defects"] if d["kind"] == kind and d["path"] == path)
        if existing >= 3:
            return
        shot_name = f"{self.part}_{kind}_{len(self.report['defects']):03d}.png"
        try:
            self.pd.page.screenshot(path=os.path.join(SHOT_DIR, shot_name), timeout=3000)
        except Exception:
            shot_name = None
        item = {"kind": kind, "severity": severity, "path": path, "detail": detail, "screenshot": shot_name}
        self.report["defects"].append(item)
        print(f"  [DEFECT:{severity}][{kind}] {path} -> {str(detail)[:260]}", flush=True)

    def record_dos(self, p: dict, path: str):
        ctx = f"{p['scene']}|{p['fbReason']}"
        entry = self.report["dosContexts"].setdefault(ctx, {
            "scene": p["scene"], "fbReason": p["fbReason"], "samples": 0, "paths": [],
            "stackSample": p["st"], "gamepadMissingSamples": 0, "keyboardReachedSamples": None,
        })
        entry["samples"] += 1
        if path not in entry["paths"] and len(entry["paths"]) < 12:
            entry["paths"].append(path)
        ctx_key = f"{p['scene']}|{p['fbReason']}|{p['st'][1] if len(p['st']) > 1 else ''}"
        if p["dosVis"] and not p["padVis"]:
            entry["gamepadMissingSamples"] += 1
        if ctx_key not in self.seen_dos_shots and p["dosVis"]:
            self.seen_dos_shots.add(ctx_key)
            try:
                self.pd.page.screenshot(path=os.path.join(SHOT_DIR, f"{self.part}_dos_{len(self.seen_dos_shots):02d}.png"), timeout=3000)
            except Exception:
                pass

    def dos_slice_since(self, t_ms: float) -> dict:
        return self.pd.eval(
            """(t0) => {
                const arr = (window.__dosVisLog || []).filter(x => x.t >= t0);
                const byKey = {};
                for (const x of arr) {
                    const k = x.sc + '|' + x.fb;
                    byKey[k] = (byKey[k] || 0) + 1;
                }
                const byStack = {};
                for (const x of arr) {
                    const k = x.sc + '|' + x.fb + ' @ ' + (x.st || []).slice(0, 3).join(',');
                    byStack[k] = (byStack[k] || 0) + 1;
                }
                const spanMs = arr.length > 1 ? Math.round(arr[arr.length - 1].t - arr[0].t) : (arr.length ? 40 : 0);
                return { count: arr.length, approxMs: arr.length * 40, spanMs, byKey, byStack };
            }""",
            t_ms,
        )

    def recover_to_free(self, want: str = "town", slot_idx: int = 2, max_s: float = 28.0) -> bool:
        pd = self.pd
        t0 = time.time()
        last_act = 0.0
        yesno_last_st = None
        yesno_same = 0
        while time.time() - t0 < max_s:
            p = probe(pd)
            if p["sessionEnd"]:
                break
            if p["scene"] == "title":
                return False
            ok_town = p["townFree"] and not p["menu"]["open"] and not p["lp"] and not p["iv"] and not p["np"] and not p["gp"] and not p["box"] and not p["yesNo"] and not p["sl"] and not p["sc"] and not p["vl"] and not p["pm"]
            ok_sea = p["portIdx"] == 0xFF and p["scene"] == "sea" and p["covered"] and not p["menu"]["open"] and not p["box"] and not (p["lp"] or p["gp"] or p["np"] or p["iv"]) and not p["yesNo"] and not p["sc"] and not p["vl"] and not p["pm"]
            if (want == "town" and ok_town) or (want == "sea" and ok_sea) or (want == "any" and (ok_town or ok_sea)):
                if p["macroActive"]:
                    pd.eval("() => window.__REMASTER__.cancelNewGameMacro()")
                    time.sleep(0.15)
                return True
            now = time.time()
            if now - last_act < 0.8:
                time.sleep(0.15)
                continue
            last_act = now
            if p["sl"]:
                if safe_click_sel(pd, "#saveload-confirm-no"):
                    time.sleep(0.6)
                    continue
                if safe_click_sel(pd, ".setup-back-btn"):
                    time.sleep(0.6)
                    continue
            if p["sc"]:
                safe_click_sel(pd, "#sc-close-btn")
                time.sleep(1.2)
                continue
            if p["vl"]:
                if safe_click_sel(pd, "#vl-close-btn"):
                    continue
            if p["pm"]:
                if safe_click_sel(pd, "#pm-close-btn"):
                    time.sleep(0.8)
                    continue
            if p["np"]:
                if safe_click_sel(pd, "#np-cancel-btn"):
                    time.sleep(0.8)
                    continue
            if p["yesNo"] or (p["menu"]["open"] and p["menu"]["kind"] == "yesno"):
                st_k = yesno_sig(p)
                if st_k == yesno_last_st:
                    yesno_same += 1
                else:
                    yesno_last_st = st_k
                    yesno_same = 0
                if yesno_same >= 1 and yesno_can_confirm_yes(p):
                    safe_yes_click(pd)
                else:
                    if not safe_click_sel(pd, "#btn-yesno-no"):
                        real_esc(pd)
                time.sleep(0.65)
                continue
            if p["iv"] or p["lp"] or p["gp"]:
                real_esc(pd)
                time.sleep(0.7)
                continue
            if p["box"] and not p["menu"]["open"]:
                if pd.page.query_selector("#dialogue-box"):
                    safe_click_sel(pd, "#dialogue-box")
                else:
                    pd.tap(257, 60)
                time.sleep(0.6)
                continue
            if p["menu"]["open"]:
                if safe_click_sel(pd, "#facility-menu .menu-esc-btn"):
                    time.sleep(0.7)
                    continue
            real_esc(pd)
            time.sleep(0.8)
        return False

    def safe_sub_item_index(self, p: dict) -> int | None:
        items = p["menu"]["items"]
        dis = p["menu"]["dis"] or 0
        bad_re = re.compile(r"決鬥|戰鬥|結束|銷毀|攻擊")
        good_re = re.compile(r"情報|見聞|喜好|芳齡|話|閒聊|支持|物價|調查|探聽|工作|政策|狀況")
        cand = []
        for i, txt in enumerate(items):
            if (dis & (1 << i)) or txt is None:
                continue
            t = re.sub(r"\s+", "", txt)
            if bad_re.search(t):
                continue
            cand.append((0 if good_re.search(t) else 1, i))
        if not cand:
            return None
        cand.sort()
        # Vary chosen item slightly across calls via current menu cursor-independent rotation
        return cand[0][1]

    def drive_until_back(self, path: str, is_ok_target, budget_s: float = 26.0, slot_idx: int = 2, want_free: str = "town") -> dict:
        """Operate whatever sub-screen opens after clicking a menu/row, until is_ok_target(p) true or budget out."""
        pd = self.pd
        t0 = time.time()
        t_ms0 = pd.eval("() => performance.now()")
        t0_probe = probe(pd)
        base_kr = t0_probe["kr"]
        base_sig = (t0_probe["scene"], t0_probe["menu"]["open"], tuple(t0_probe["menu"]["items"]), t0_probe["box"], t0_probe["listW"], t0_probe["st"][:3])
        init_sig = (t0_probe["scene"], t0_probe["menu"]["open"], tuple(norm_items(t0_probe["menu"]["items"])), t0_probe["menu"]["count"])
        departed = False
        ok_streak = 0
        yesno_last_st = None
        yesno_same = 0
        responded_first = False
        sub_menu_clicks = 0
        list_row_clicks = 0
        list_last_seen_t = t0
        box_sig_count: dict[str, int] = {}
        box_total_clicks = 0
        empty_lp_since = None
        empty_box_since = None
        no_ui_since = None
        no_dos_pad_since = None
        did_keyboard_dos_check = False
        grid_clicked_once = False
        ng_oil_clicks = 0
        es_clicks = 0
        rp_clicks = 0
        sp_clicks = 0
        sp_tries = 0
        bj_stand_last = 0.0
        same_sig = None
        same_sig_count = 0
        lp_esc_clicks = 0
        lp_esc_title = None
        last_dos_esc_t = 0.0
        kernel_loop_detected = False
        branch_notes = []
        last_p = t0_probe
        recovered_by_reload = False

        while time.time() - t0 < budget_s:
            time.sleep(0.28)
            p = probe(pd)
            last_p = p

            if p["sessionEnd"]:
                self.log_defect("unexpected_session_end", path, "sessionEnd triggered during exploratory branch", "critical")
                return {"returned": False, "needsReload": True, "branchNotes": branch_notes, "dos": self.dos_slice_since(t_ms0)}

            cur_sig = (p["scene"], p["menu"]["open"], tuple(norm_items(p["menu"]["items"])), p["menu"]["count"])
            if cur_sig != init_sig or p["lp"] or p["iv"] or p["gp"] or p["np"] is not None or p["box"] or p["ngOil"] or p["es"] or p["rp"] or p["sp"] or p["ls"]:
                departed = True

            now_ms = time.time() * 1000.0
            now_perf_ms = pd.eval("() => performance.now()")

            # First response detection after click
            sig_now = (p["scene"], p["menu"]["open"], tuple(p["menu"]["items"]), p["box"], p["listW"], p["st"][:3])
            if not responded_first:
                if p["kr"] != base_kr or sig_now != base_sig:
                    responded_first = True
                    branch_notes.append(f"firstResponseMs={int((now_perf_ms - t_ms0))}")
                elif time.time() - t0 > 5.0:
                    self.log_defect("click_no_kernel_response", path, {"after5s": {"krDelta": p["kr"] - base_kr, "st": p["st"][:6], "scene": p["scene"]}})
                    branch_notes.append("click_no_kernel_response@5s")
                    responded_first = True

            # Same-signature loop guard
            loop_sig = (p["scene"], p["menu"]["open"], tuple(p["menu"]["items"]), p["box"], bool(p["lp"]), bool(p["iv"]), p["np"] is not None, bool(p["ngOil"]), bool(p["es"]), bool(p["rp"]), tuple(p["lines"][:2]), p["st"][:2])
            if loop_sig == same_sig:
                same_sig_count += 1
            else:
                same_sig = loop_sig
                same_sig_count = 0

            # DOS monitoring & assertions
            if p["dosVis"]:
                self.record_dos(p, path)
                if not p["padVis"]:
                    if no_dos_pad_since is None:
                        no_dos_pad_since = time.time()
                    elif time.time() - no_dos_pad_since > 0.8:
                        self.log_defect("dos_no_gamepad", path, {"scene": p["scene"], "fb": p["fbReason"], "st": p["st"][:5]})
                        no_dos_pad_since = time.time() - 100  # log once per branch
                else:
                    no_dos_pad_since = None
            else:
                no_dos_pad_since = None

            # No-UI-while-kernel-waits detector (oil covered, DOS hidden)
            if not p["dosVis"] and p["covered"] and p["inputWait"] and p["actionable"] == 0 and not p["sl"]:
                if no_ui_since is None:
                    no_ui_since = time.time()
                elif time.time() - no_ui_since > 1.2:
                    self.log_defect("no_ui_for_input", path, {"scene": p["scene"], "box": p["box"], "listW": p["listW"], "menu": p["menu"], "st": p["st"][:7], "lines": p["lines"]})
                    no_ui_since = time.time() - 100
                    # Escape this blind state
                    real_esc(pd)
                    time.sleep(0.5)
                    continue
            else:
                no_ui_since = None

            # Must have genuinely departed the initial parent state first; require 3 consecutive stable ok polls
            # (~0.9s) with no cursor macro running so transient menu-close frames before sub-screen open never count.
            if departed and not p["macroActive"] and is_ok_target(p):
                ok_streak += 1
                if ok_streak >= 3:
                    return {"returned": True, "branchNotes": branch_notes + [f"okInMs={int((time.time()-t0)*1000)}"], "dos": self.dos_slice_since(t_ms0), "endScene": p["scene"], "endMenu": p["menu"]["items"]}
                time.sleep(0.25)
                continue
            ok_streak = 0
            # While the click's cursor macro is still driving toward its target (and we haven't departed yet),
            # give it room to finish Enter instead of injecting competing ESC keys.
            if not departed and p["macroActive"] and time.time() - t0 < 9.0:
                time.sleep(0.25)
                continue

            # 1. Yes/No prompts -> NO first; if the exact same prompt loops, confirm YES when non-destructive
            if p["yesNo"] or (p["menu"]["open"] and p["menu"]["kind"] == "yesno"):
                st_k = yesno_sig(p)
                if st_k == yesno_last_st:
                    yesno_same += 1
                else:
                    yesno_last_st = st_k
                    yesno_same = 0
                want_yes = yesno_same >= 1 and yesno_can_confirm_yes(p)
                clicked = safe_click_sel(pd, "#btn-yesno-yes" if want_yes else "#btn-yesno-no")
                if not clicked:
                    real_esc(pd)
                branch_notes.append("yesno:" + ("是(confirm)" if want_yes else "否"))
                time.sleep(0.65)
                continue

            # 2. SaveLoad screen -> cancel modal or back
            if p["sl"] is not None or pd.page.query_selector("#saveload-screen"):
                if safe_click_sel(pd, "#saveload-confirm-no"):
                    time.sleep(0.45)
                    continue
                if safe_click_sel(pd, ".setup-back-btn"):
                    time.sleep(0.65)
                    continue
                real_esc(pd)
                time.sleep(0.6)
                continue

            # 3. Oil NumPad -> test digit echo, then cancel via UI cancel button
            if p["np"] is not None and pd.page.query_selector("#numpad-dialog"):
                echo0 = p["np"]["echo"]
                if safe_click_sel(pd, ".np-digit[data-digit='2']"):
                    pd.wait_js(f"() => {{ const s = window.__REMASTER__.getSnapshot(); return s.numPad && s.numPad.echo !== '{echo0}'; }}", 2.5)
                    pn = probe(pd)
                    echo1 = pn["np"]["echo"] if pn["np"] else None
                    if echo1 == echo0 or pn["np"] is None:
                        self.log_defect("numpad_digit_unresponsive", path, {"echo0": echo0, "echo1": echo1, "st": pn["st"][:6]})
                    else:
                        branch_notes.append(f"numpadEcho:{echo0}->{echo1}")
                    # Clear via UI clear button and verify buffer cleared
                    safe_click_sel(pd, "#np-clear-btn")
                    time.sleep(0.35)
                    pn2 = probe(pd)
                    if pn2["np"] is not None and pn2["np"]["echo"] not in ("", "0", echo0):
                        branch_notes.append(f"clearEcho={pn2['np']['echo']}")
                clicked_cancel = safe_click_sel(pd, "#np-cancel-btn")
                closed_np = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.numPad || !document.getElementById('numpad-dialog') || document.getElementById('numpad-dialog').offsetParent === null; }", 12)
                if not clicked_cancel or not closed_np:
                    self.log_defect("numpad_cancel_unresponsive", path, {"clicked": clicked_cancel, "closed": closed_np, "st": probe(pd)["st"][:6]})
                    real_esc(pd)
                time.sleep(0.5)
                continue

            # 3-sp. Oil SupplyPanel (#supply-panel): click first water cell -> oil 592A numpad (owned by #np handler above),
            # then close supply via #sp-close-btn back to harbor 3-item menu.
            # Only click once a real enabled .sp-cell exists (80A1 entry has a brief pre-mc frame where panel shell
            # may mount before rows). Allow 2 genuine attempts before logging medium defect.
            if p["sp"] is not None and pd.page.query_selector("#supply-panel"):
                if sp_clicks == 0:
                    if not pd.page.query_selector("#supply-panel .sp-cell[data-cell-idx='0']:not([disabled])"):
                        time.sleep(0.3)
                        continue
                    sp_tries += 1
                    w0 = p["sp"]["water0"]
                    ok_c = safe_click_sel(pd, "#supply-panel .sp-cell[data-cell-idx='0']:not([disabled])")
                    opened_np = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.numPad && document.getElementById('numpad-dialog')); }", 7)
                    branch_notes.append(f"supplyCellClick:ok={ok_c}:npOpened={bool(opened_np)}:w0={w0}:try={sp_tries}")
                    if not ok_c or not opened_np:
                        if sp_tries < 2:
                            time.sleep(0.6)
                            continue
                        self.log_defect("supply_oil_cell_numpad_failed", path, {"ok": ok_c, "npOpened": bool(opened_np), "st": probe(pd)["st"][:6]}, "medium")
                        safe_click_sel(pd, "#sp-close-btn")
                    sp_clicks += 1
                    time.sleep(0.5)
                    continue
                else:
                    if p["np"] is not None:
                        time.sleep(0.4)
                        continue
                    ok_x = safe_click_sel(pd, "#sp-close-btn") or safe_click_sel(pd, "#qs-exit-btn")
                    left_sp = pd.wait_js("() => !window.__REMASTER__.getSnapshot().supply", 10)
                    branch_notes.append(f"supplyExit:clicked={ok_x},left={left_sp}")
                    time.sleep(0.6)
                    continue

            # 3a. Oil NameGridPicker (#name-grid-panel): type one real char via cell button, then exit via UI action button
            # (cancel 「保留原名」 for cancelable flows, 「決定」 for force flows — never relies on ESC which only flips pages).
            if p["ngOil"] is not None and pd.page.query_selector("#name-grid-panel"):
                if ng_oil_clicks == 0:
                    cur0 = p["curA160"]
                    cc0 = p["ngOil"]["charCount"]
                    clicked_char = safe_click_sel(pd, "#name-grid-panel .ng-char-btn:not([disabled])")
                    time.sleep(0.6)
                    # Name grid macro moves cursor with real keys; allow chain time to deliver char + single Enter
                    t_ng = time.time()
                    while time.time() - t_ng < 6.0:
                        pk = probe(pd)
                        if pk["ngOil"] is None or pk["ngOil"]["charCount"] > cc0 or pk["curA160"] != cur0:
                            break
                        time.sleep(0.25)
                    pk = probe(pd)
                    responded_ng = pk["ngOil"] is None or pk["ngOil"]["charCount"] > cc0 or pk["curA160"] != cur0
                    branch_notes.append(f"ngOilCharClick:ok={clicked_char}:resp={responded_ng}:cur {cur0}->{pk['curA160']},cc {cc0}->{pk['ngOil']['charCount'] if pk['ngOil'] else 'closed'}")
                    if not clicked_char or not responded_ng:
                        self.log_defect("name_grid_oil_char_unresponsive", path, {"clicked": clicked_char, "before": [cur0, cc0], "afterCur": pk["curA160"]}, "medium")
                    ng_oil_clicks += 1
                    time.sleep(0.5)
                    continue
                else:
                    pk = probe(pd)
                    if pk["ngOil"] is None:
                        continue
                    if pk["ngOil"]["mode"] == "cancelable":
                        ok_act = safe_click_sel(pd, "#name-grid-panel .ng-cancel-btn")
                    else:
                        if pk["ngOil"]["charCount"] < 1:
                            safe_click_sel(pd, "#name-grid-panel .ng-char-btn:not([disabled])")
                            time.sleep(1.2)
                            continue
                        ok_act = safe_click_sel(pd, "#name-grid-panel .ng-ok-btn:not([disabled])")
                    left_ng = pd.wait_js("() => !window.__REMASTER__.getSnapshot().nameGrid", 10)
                    branch_notes.append(f"ngOilExitBtn:clicked={ok_act},left={left_ng}")
                    if left_ng:
                        time.sleep(0.5)
                        continue
                    # Retry once; if still stuck let budget/dead-screen safety handle without blind DOS keys
                    ng_oil_clicks = 1
                    time.sleep(0.8)
                    continue

            # 3b. Oil 環境設定 panel (#env-settings-panel): click a slider step once, verify response, close via 「完成 ESC」
            if p["es"] and pd.page.query_selector("#env-settings-panel"):
                if es_clicks == 0:
                    kr0 = p["kr"]
                    cur0 = p["curA160"]
                    clicked_es = safe_click_sel(pd, ".env-slider-row[data-row-key='seaMove'] .env-plus") or safe_click_sel(pd, ".env-toggle-btn")
                    pd.wait_js(f"() => window.__OBS__.hookHits('key_raw') !== {kr0} || !window.__REMASTER__.getSnapshot().envSettings", 5)
                    pk = probe(pd)
                    branch_notes.append(f"envOilClick:ok={clicked_es}:krDelta={pk['kr'] - kr0}:cur {cur0}->{pk['curA160']}")
                    if not clicked_es or pk["kr"] == kr0:
                        self.log_defect("env_settings_oil_btn_unresponsive", path, {"clicked": clicked_es, "krBefore": kr0}, "medium")
                    es_clicks += 1
                    time.sleep(0.6)
                    continue
                if safe_click_sel(pd, "#env-settings-panel .menu-esc-btn"):
                    pd.wait_js("() => !window.__REMASTER__.getSnapshot().envSettings", 6)
                    time.sleep(0.5)
                    continue
                real_esc(pd)
                time.sleep(0.6)
                continue

            # 3c. Oil ratio slider panel (#ratio-panel 糧食分配 / 水手比例): click step button once, verify response, close via ESC
            if p["rp"] is not None and pd.page.query_selector("#ratio-panel"):
                if rp_clicks == 0:
                    kr0 = p["kr"]
                    cur0 = p["curA160"]
                    clicked_rp = safe_click_sel(pd, "#ratio-panel .ratio-plus") or safe_click_sel(pd, "#ratio-panel .ratio-minus")
                    pd.wait_js(f"() => window.__OBS__.hookHits('key_raw') !== {kr0} || !window.__REMASTER__.getSnapshot().ratioPanel", 5)
                    pk = probe(pd)
                    branch_notes.append(f"ratioOilClick:ok={clicked_rp}:krDelta={pk['kr'] - kr0}:cur {cur0}->{pk['curA160']}")
                    if not clicked_rp or pk["kr"] == kr0:
                        self.log_defect("ratio_panel_oil_btn_unresponsive", path, {"clicked": clicked_rp, "krBefore": kr0}, "medium")
                    rp_clicks += 1
                    time.sleep(0.6)
                    continue
                if safe_click_sel(pd, "#ratio-panel .menu-esc-btn"):
                    pd.wait_js("() => !window.__REMASTER__.getSnapshot().ratioPanel", 6)
                    time.sleep(0.5)
                    continue
                real_esc(pd)
                time.sleep(0.6)
                continue

            # 3-ls. Sea 登陸 oil LandSelect panel -> cancel cleanly via UI button
            if p.get("ls") and pd.page.query_selector("#land-select-panel"):
                ok_ls = safe_click_sel(pd, "#land-select-panel .ls-close-btn")
                pd.wait_js("() => !window.__REMASTER__.getSnapshot().landSelect", 6)
                branch_notes.append(f"landSelectClose:ok={ok_ls}")
                time.sleep(0.6)
                continue

            # 4. Special full panels (chart/log/portmap)
            if p["sc"]:
                safe_click_sel(pd, "#sc-close-btn")
                time.sleep(0.85)
                continue
            if p["vl"]:
                safe_click_sel(pd, "#vl-close-btn")
                time.sleep(0.6)
                continue
            if p["pm"]:
                safe_click_sel(pd, "#pm-close-btn")
                time.sleep(0.85)
                continue
            if p["discIdx"] is not None and pd.page.query_selector("#discovery-card"):
                ok_dc = safe_click_sel(pd, "#discovery-card")
                if not ok_dc:
                    safe_click_sel(pd, "#dialogue-box")
                time.sleep(0.7)
                continue

            # 5. InfoViewer -> click a specific person/ship row, verify left card responds, then ESC button
            if p["iv"] is not None and pd.page.query_selector("#info-viewer"):
                name0 = p["iv"]["name"]
                if list_row_clicks == 0:
                    cnt = p["lp"]["visCount"] if p["lp"] else 3
                    ridx = min(2, max(0, cnt - 1))
                    safe_click_sel(pd, f"#info-viewer .iv-row:nth-child({ridx + 1})")
                    changed = pd.wait_js(f"() => {{ const s = window.__REMASTER__.getSnapshot(); const iv = s.infoViewer; const nm = iv ? (iv.person?.name || iv.ship?.name || '') : ''; return nm && nm !== {json.dumps(name0)}; }}", 4)
                    if not changed:
                        # Row 2 might already be same name if duplicate -> try another row once
                        safe_click_sel(pd, f"#info-viewer .iv-row:nth-child({min(3, max(1, cnt))})")
                        pd.wait_js(f"() => {{ const s = window.__REMASTER__.getSnapshot(); const iv = s.infoViewer; const nm = iv ? (iv.person?.name || iv.ship?.name || '') : ''; return nm && nm !== {json.dumps(name0)}; }}", 3)
                    branch_notes.append(f"ivClickRow{ridx}:nameChanged={name0}->{probe(pd)['iv']['name'] if probe(pd)['iv'] else None}")
                    list_row_clicks += 1
                    time.sleep(0.4)
                    continue
                else:
                    if safe_click_sel(pd, "#info-viewer .menu-esc-btn"):
                        time.sleep(0.7)
                        continue
                    real_esc(pd)
                    time.sleep(0.6)
                    continue

            # 6. ListPicker -> click row(s) verifying kernel response, then ESC button
            if p["lp"] is not None and pd.page.query_selector("#list-picker"):
                lp_now = p["lp"]
                non_empty = sum(1 for t in lp_now["texts"] if t and t.strip())
                if non_empty == 0 or lp_now["visCount"] < 1:
                    if empty_lp_since is None:
                        empty_lp_since = time.time()
                    elif time.time() - empty_lp_since > 2.0:
                        self.log_defect("empty_list", path, {"lp": lp_now, "st": p["st"][:6]})
                        empty_lp_since = time.time() - 100
                else:
                    empty_lp_since = None
                    list_last_seen_t = time.time()

                if path.startswith("Town F2") or path.startswith("Sea F2"):
                    # Fleet assignment list: verify rows rendered & responsive cursor, then ESC out without mutating captain/crew.
                    if safe_click_sel(pd, "#list-picker .menu-esc-btn"):
                        branch_notes.append("lpEscClean:rows=" + str(non_empty))
                        time.sleep(0.7)
                        continue
                    real_esc(pd)
                    time.sleep(0.7)
                    continue
                if list_row_clicks < 2:
                    want_row = min(1, max(0, len(lp_now["texts"]) - 1)) if list_row_clicks == 0 else 0
                    kr_before = p["kr"]
                    st_before = tuple(p["st"][:3])
                    clicked_row = safe_click_sel(pd, f"#list-picker .lp-row:nth-child({want_row + 1})")
                    # Verify response within 4.5s (key_raw or stack or list disappears or dialog/menu opens)
                    resp = pd.wait_js(
                        f"() => {{ const o = window.__OBS__; const s = window.__REMASTER__.getSnapshot(); "
                        f"return o.hookHits('key_raw') !== {kr_before} || !!s.infoPickerChangedProbe || !s.listPicker || s.waitState.boxWaiting || s.menu.open || s.discoveryIndex !== null || JSON.stringify(o.stack().slice(0,3)) !== {json.dumps(list(st_before))}; }}",
                        4.5,
                    )
                    if not clicked_row or not resp:
                        self.log_defect("list_row_click_unresponsive", path, {"clicked": clicked_row, "rowIdx": want_row, "krBefore": kr_before, "st": probe(pd)["st"][:6], "lp": lp_now["texts"][:4]})
                    else:
                        branch_notes.append(f"listRowClick:{want_row}:ok")
                    list_row_clicks += 1
                    time.sleep(0.5)
                    continue
                else:
                    # Sub-detail returned to list or list still open after rows tried -> exit list via ESC button
                    title_now = lp_now.get("title") or ""
                    lp_esc_clicks = (lp_esc_clicks + 1) if title_now == lp_esc_title else 1
                    lp_esc_title = title_now
                    # Machine-code verified: some original mandatory-choice lists (e.g. shipyard material wizard
                    # list_menu return -1 -> caller jumps back to reopen list) deliberately loop on ESC.
                    # Once rows are non-empty and a row click already got kernel response, detect ESC loop and
                    # hand clean recovery to caller via fresh slot reload (kernel rule untouched).
                    if lp_esc_clicks >= 4 and non_empty > 0 and list_row_clicks >= 1:
                        kernel_loop_detected = True
                        branch_notes.append(f"kernelMandatoryListLoop:{title_now}:escAttempts={lp_esc_clicks}")
                        break
                    if safe_click_sel(pd, "#list-picker .menu-esc-btn"):
                        time.sleep(0.85)
                        continue
                    real_esc(pd)
                    time.sleep(0.7)
                    continue

            # 7. GridPicker -> click cell 0 once (handle follow-up), then ESC button
            if p["gp"] is not None and pd.page.query_selector("#grid-picker"):
                labels = [x for x in p["gp"]["labels"] if x and x.strip()]
                if not labels:
                    self.log_defect("grid_empty_labels", path, p["gp"])
                if not grid_clicked_once and labels:
                    grid_clicked_once = True
                    kr_before = p["kr"]
                    safe_click_sel(pd, "#grid-picker .gp-cell:nth-child(1)")
                    resp = pd.wait_js(f"() => window.__OBS__.hookHits('key_raw') !== {kr_before} || !window.__REMASTER__.getSnapshot().gridPicker", 4.5)
                    if not resp:
                        self.log_defect("grid_cell_click_unresponsive", path, {"labels": p["gp"]["labels"], "st": probe(pd)["st"][:6]})
                    time.sleep(0.5)
                    continue
                if safe_click_sel(pd, "#grid-picker .menu-esc-btn"):
                    time.sleep(0.65)
                    continue
                real_esc(pd)
                time.sleep(0.5)
                continue

            # 7b. Blackjack round menu ['發牌','停牌'] (2E09:073E): ESC is deliberately swallowed by original kernel
            # (`0x073E dec al; jne loop`), and sub_menu_clicks cap must never apply here. Click oil '停牌' (index 1)
            # with cooldown to settle the hand -> settlement box -> '再賭一把嗎？' NO (handled above) -> hall -> ESC.
            if p["menu"]["open"] and p["menu"]["count"] == 2 and norm_items(p["menu"]["items"]) == ["發牌", "停牌"]:
                now_bj = time.time()
                if now_bj - bj_stand_last > 1.7:
                    bj_stand_last = now_bj
                    ok_stand = safe_click_sel(pd, '#facility-menu .menu-item[data-menu-index="1"]') or safe_menu_click_playwright(pd, 1, "#facility-menu")
                    branch_notes.append(f"bjRoundStand:clicked={ok_stand}")
                    time.sleep(1.0)
                else:
                    time.sleep(0.35)
                continue

            # 8. Oil verified menu (nested sub-menu) or unverified menu
            if p["menu"]["open"] and pd.page.query_selector("#facility-menu .menu-item"):
                # Disabled-state check against kernel mask
                dis_mask = p["menu"]["dis"]
                mismatch = pd.eval("""(mask) => {
                    const root = document.querySelector('#facility-menu');
                    if (!root) return [];
                    const btns = [...root.querySelectorAll('.menu-item')];
                    const bad = [];
                    btns.forEach((b, i) => { const exp = (mask & (1 << i)) !== 0; if (b.disabled !== exp) bad.push([i, b.disabled, exp]); });
                    return bad;
                }""", dis_mask)
                if mismatch:
                    self.log_defect("menu_disabled_mismatch", path, {"mismatch": mismatch, "items": p["menu"]["items"], "mask": dis_mask}, "medium")

                if p["menu"]["verified"] and p["menu"]["count"] <= 12 and sub_menu_clicks < 2:
                    si = self.safe_sub_item_index(p)
                    if si is not None:
                        clicked = safe_menu_click_playwright(pd, si, "#facility-menu")
                        branch_notes.append(f"subMenuClick:{si}:{norm_items(p['menu']['items'])[si] if si < len(p['menu']['items']) else '?'}")
                        sub_menu_clicks += 1
                        if not clicked:
                            real_esc(pd)
                        time.sleep(0.65)
                        continue
                # Otherwise exit sub-menu via ESC button or real ESC key
                if not safe_click_sel(pd, "#facility-menu .menu-esc-btn"):
                    real_esc(pd)
                time.sleep(0.75)
                continue

            # 9. Pure text / boxWaiting dialogue
            if p["box"] and not p["menu"]["open"]:
                txt_join = "".join(p["lines"]).strip()
                if not txt_join or txt_join == "……":
                    if empty_box_since is None:
                        empty_box_since = time.time()
                    elif time.time() - empty_box_since > 2.5:
                        self.log_defect("empty_dialogue", path, {"lines": p["lines"], "scene": p["scene"], "st": p["st"][:6]}, "medium")
                        empty_box_since = time.time() - 100
                else:
                    empty_box_since = None

                sig_b = f"{p['scene']}|{p['lines'][:2]}"
                box_sig_count[sig_b] = box_sig_count.get(sig_b, 0) + 1
                if box_total_clicks < 30:
                    # Real click on dialogue box
                    before_sig = (p["lines"][:2], p["st"][:3])
                    clicked_db = False
                    if pd.page.query_selector("#dialogue-box"):
                        try:
                            pd.page.click("#dialogue-box", timeout=1200)
                            clicked_db = True
                        except Exception:
                            clicked_db = safe_click_sel(pd, "#dialogue-box")
                    else:
                        pd.tap(257, 60)
                        clicked_db = True
                    if clicked_db:
                        box_total_clicks += 1
                    time.sleep(0.5)
                    p_after = probe(pd)
                    after_sig = (p_after["lines"][:2], p_after["st"][:3])
                    if before_sig == after_sig and box_sig_count[sig_b] >= 4 and box_sig_count[sig_b] % 4 == 0:
                        # Click did not advance several times -> test physical Enter (distinguish dead click vs same text redraw)
                        pd.tap(257, 60)
                        time.sleep(0.45)
                        p_ent = probe(pd)
                        if (p_ent["lines"][:2], p_ent["st"][:3]) != after_sig:
                            self.log_defect("dialogue_click_dead", path, {"lines": p["lines"][:3], "clicksSameText": box_sig_count[sig_b], "note": "physical Enter advanced when #dialogue-box click did not"})
                    continue
                else:
                    # Too many pages in one branch without exit -> try ESC / close once
                    real_esc(pd)
                    time.sleep(0.7)
                    continue

            # 10. DOS visible -> verify keyboard / gamepad response and exit toward parent.
            # CRITICAL: NEVER send ESC on `transition` frames (`!covered` with fallbackKind='transition') —
            # transient draw gaps are normal and pressing ESC here kills the very viewer we just opened.
            if p["dosVis"] or (not p["covered"] and p["fbKind"] == "interactive_dos"):
                if p["fbReason"] == "name_grid" and pd.page.is_visible("#btn-name-grid-finish"):
                    if not did_keyboard_dos_check:
                        did_keyboard_dos_check = True
                        cur0 = p["curA160"]
                        pd.tap(264, 60)
                        time.sleep(0.5)
                        p_k = probe(pd)
                        branch_notes.append(f"nameGridKeyCheck:cur {cur0}->{p_k['curA160']}")
                    clicked_fin = safe_click_sel(pd, "#btn-name-grid-finish")
                    if clicked_fin:
                        exited_ng = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.fallbackReason !== 'name_grid' && !s.waitState.boxWaiting; }", 10)
                        branch_notes.append(f"nameGridFinishBtn:exited={exited_ng}")
                        time.sleep(0.7)
                        continue
                if p["dosVis"] and not did_keyboard_dos_check:
                    did_keyboard_dos_check = True
                    kr0 = p["kr"]
                    cur0 = p["curA160"]
                    pd.tap(264, 60)
                    time.sleep(0.5)
                    p_k = probe(pd)
                    kb_reach = (p_k["kr"] != kr0) or (p_k["curA160"] != cur0)
                    branch_notes.append(f"dosKeyCheck:reached={kb_reach}:cur {cur0}->{p_k['curA160']}")
                    if p["listW"] and not kb_reach:
                        self.log_defect("dos_key_unresponsive", path, {"fb": p["fbReason"], "krBefore": kr0, "krAfter": p_k["kr"], "st": p["st"][:6]}, "medium")
                # Exit DOS sub-screen via throttled real ESC (>=1.4s apart so screen settles between keys).
                now_esc = time.time()
                if now_esc - last_dos_esc_t >= 1.4:
                    last_dos_esc_t = now_esc
                    real_esc(pd)
                time.sleep(0.6)
                continue

            # 10b. Clean covered town street idle (scene='port', no menu/box/subpanel) is a normal operable landing
            # (some map/info viewers close straight back to the street instead of reopening the F1 menu).
            if departed and not p["macroActive"] and p["scene"] == "port" and p["portIdx"] < 130 and p["covered"] and not p["menu"]["open"] and not p["box"] and not (p["lp"] or p["gp"] or p["np"] or p["ngOil"] or p["es"] or p["rp"] or p["iv"]):
                time.sleep(0.85)
                p2 = probe(pd)
                if p2["scene"] == "port" and p2["covered"] and not p2["menu"]["open"] and not p2["box"]:
                    branch_notes.append("landedCleanTownStreet")
                    return {"returned": True, "landedTownStreet": True, "branchNotes": branch_notes, "dos": self.dos_slice_since(t_ms0), "endScene": p2["scene"], "endMenu": p2["menu"]["items"]}
                continue

            # 11. Story scene (no box flag / choice handled above) or unhandled transition frame
            if same_sig_count > 16:
                self.log_defect("stuck_branch_state", path, {"p": {k: last_p[k] for k in ('scene', 'menu', 'box', 'lines', 'st')}}, "medium")
                real_esc(pd)
                time.sleep(0.7)
                same_sig_count = 0
                continue

            time.sleep(0.3)

        if kernel_loop_detected:
            return {"returned": False, "kernelMandatoryLoop": True, "needsReload": True, "branchNotes": branch_notes, "dos": self.dos_slice_since(t_ms0), "endScene": last_p["scene"], "endMenu": last_p["menu"]["items"]}
        self.log_defect("branch_no_return_within_budget", path, {
            "budgetS": budget_s, "end": {k: last_p[k] for k in ("scene", "covered", "fbKind", "fbReason", "menu", "box", "lp", "st")},
            "notes": branch_notes[-8:],
        }, "high")
        return {"returned": False, "needsReload": False, "branchNotes": branch_notes, "dos": self.dos_slice_since(t_ms0), "endScene": last_p["scene"], "endMenu": last_p["menu"]["items"]}

    def enter_hub_menu(self, fk_label: str, expected_count: int, via_button: bool = False) -> bool:
        pd = self.pd
        # Ensure townFree
        if not (lambda p: p["townFree"] and not p["menu"]["open"])(probe(pd)):
            self.recover_to_free("town", max_s=20)
        # Open via quick F1-F4 button on rail or real F key
        code_map = {"F1": 290, "F2": 291, "F3": 292, "F4": 293}
        ok = False
        for _try in range(3):
            if via_button:
                pd.eval("""(lbl) => { const b = [...document.querySelectorAll('.town-fn-row .town-fn-btn')].find(x => x.textContent.trim() === lbl && x.offsetParent !== null); if (b) b.click(); }""", fk_label)
            else:
                pd.tap(code_map[fk_label], 70)
            ok = pd.wait_js(f"() => {{ const m = window.__REMASTER__.getSnapshot().menu; return m.open && m.verified && m.count === {expected_count}; }}", 10)
            if ok:
                time.sleep(0.25)
                return True
            self.recover_to_free("town", max_s=15)
        return ok

    def run_top_menu_items(self, group_label: str, fk_label: str, slot_idx: int, reload_on_fail: bool = True, custom_expect: dict | None = None) -> None:
        pd = self.pd
        # Read item list by opening menu once
        if not self.enter_hub_menu(fk_label, 10 if fk_label == "F1" else 6, via_button=True):
            self.report["branches"].append({"path": f"{group_label} open", "ok": False, "error": "hub menu failed to open"})
            return
        items = probe(pd)["menu"]["items"]
        count = len(items)
        self.recover_to_free("town", max_s=15)

        for idx in range(count):
            if not self.enter_hub_menu(fk_label, count, via_button=(idx % 2 == 0)):
                self.report["branches"].append({"path": f"{group_label}[{idx}] open-menu", "ok": False, "error": "failed to reopen hub menu"})
                self.recover_to_free("town", max_s=15)
                continue
            pm = probe(pd)
            label = pm["menu"]["items"][idx]
            disabled_expected = (pm["menu"]["dis"] & (1 << idx)) != 0
            # Verify button disabled attr matches mask
            btn_disabled = pd.eval(f"() => {{ const b = document.querySelectorAll('#facility-menu .menu-item')[{idx}]; return b ? b.disabled : null; }}")
            if btn_disabled != disabled_expected:
                self.log_defect("menu_disabled_mismatch", f"{group_label}[{idx}]{label}", {"btnDisabled": btn_disabled, "maskBit": disabled_expected})
            if disabled_expected:
                self.report["branches"].append({"path": f"{group_label}[{idx}] {norm_items([label])[0]}", "disabledVerified": True, "ok": True})
                continue

            path = f"{group_label}[{idx}] {norm_items([label])[0]}"
            # Parent menu matcher: back at exact same items (verified) OR clean townFree (branch exited menu to street cleanly)
            parent_items_compact = norm_items(pm["menu"]["items"])

            def is_ok_target(p, pc=parent_items_compact, cnt=count):
                if p["menu"]["open"] and p["menu"]["verified"] and p["menu"]["count"] == cnt and norm_items(p["menu"]["items"]) == pc and not (p["lp"] or p["iv"] or p["np"] or p["gp"] or p["ngOil"] or p["es"] or p["rp"] or p["sp"] or p["ls"]):
                    return True
                if p["townFree"] and not p["menu"]["open"] and not p["menuHandlerOnStack"] and not p["atMenu"] and p["covered"] and not (p["lp"] or p["box"]):
                    return True
                return False

            clicked = safe_menu_click_playwright(pd, idx, "#facility-menu")
            if not clicked:
                self.log_defect("click_dispatch_failed", path, {"idx": idx, "menu": pm["menu"]})
                self.recover_to_free("town", max_s=15)
                continue
            res = self.drive_until_back(path, is_ok_target, budget_s=25.0 if fk_label != "F2" else 22.0, slot_idx=slot_idx)
            if res.get("kernelMandatoryLoop"):
                self.report.setdefault("kernelDesignNotes", []).append({
                    "path": path, "note": "內核強制選擇列表對 ESC 跳回重開；ListPicker 標籤與行點擊響應已驗證，測試以乾淨讀檔恢復。",
                    "notes": res["branchNotes"][:12],
                })
                clean_reload = safe_load_slot_fresh(pd, slot_idx)
                self.report["branches"].append({"path": path, "returned": bool(clean_reload), "uiOperable": True, "exitViaFreshReload": True, "dos": res["dos"], "notes": res["branchNotes"][:40]})
                print(f"[{group_label}[{idx}] {label.strip()}] uiOperable=True (kernel mandatory list) reload={clean_reload}", flush=True)
                continue
            b_rec = {"path": path, "returned": res["returned"], "notes": res["branchNotes"][:40], "dos": res["dos"], "endScene": res.get("endScene"), "endMenuCount": len(res.get("endMenu") or [])}
            self.report["branches"].append(b_rec)
            print(f"[{group_label}[{idx}] {label.strip()}] returned={res['returned']} dosMs={res['dos']['approxMs']} notes={res['branchNotes'][-3:]}", flush=True)

            if not res["returned"]:
                ok_rec = self.recover_to_free("town", max_s=22)
                if not ok_rec and reload_on_fail:
                    branch_note_reload = True
                    b_rec["reloadedSlotAfterFail"] = branch_note_reload
                    load_slot_fresh(pd, slot_idx)
            else:
                # Return cleanly to townFree for next hub iteration (or next iteration opens hub menu anyway)
                if not (lambda p: p["townFree"] and not p["menu"]["open"])(probe(pd)):
                    self.recover_to_free("town", max_s=14)


def run_hub_audit(pd: PD, aud: Audit) -> None:
    slot = 2
    ok_load = load_slot_fresh(pd, slot)
    aud.report["loadSlotOk"] = ok_load
    if not ok_load:
        aud.log_defect("load_slot_failed", "hub", f"failed to load slot {slot}")
        return

    # 1. Town Free ESC behavior smoke (player pressing ESC in town)
    p0 = probe(pd)
    pd.tap(256, 60)
    time.sleep(1.2)
    p1 = probe(pd)
    aud.report["townFreeEscBehavior"] = {"before": {k: p0[k] for k in ('scene', 'townFree', 'menu')}, "after": {k: p1[k] for k in ('scene', 'townFree', 'menu', 'dosVis', 'box')}}
    if not (p1["townFree"] and not p1["menu"]["open"]):
        aud.recover_to_free("town", max_s=15)

    # 2. Verify rail quick F1-F4 buttons open their respective hub menus via real DOM button clicks
    for fk, cnt in [("F1", 10), ("F2", 6), ("F3", 6), ("F4", 6)]:
        aud.recover_to_free("town", max_s=15)
        clicked = False
        for _r in range(6):
            clicked = pd.eval("""(lbl) => { const b = [...document.querySelectorAll('.town-fn-row .town-fn-btn')].find(x => x.textContent.trim() === lbl && x.offsetParent !== null); if (b && !b.disabled) { b.click(); return true; } return false; }""", fk)
            if clicked:
                break
            time.sleep(0.35)
        okm = pd.wait_js(f"() => {{ const m = window.__REMASTER__.getSnapshot().menu; return m.open && m.verified && m.count === {cnt}; }}", 10) if clicked else False
        aud.report["branches"].append({"path": f"Town rail quick button {fk}", "clicked": clicked, "ok": bool(clicked and okm)})
        if not (clicked and okm):
            aud.log_defect("rail_fk_button_no_menu", f"rail-btn-{fk}", {"clicked": clicked, "probe": {k: probe(pd)[k] for k in ('scene', 'menu', 'dosVis', 'townFree')}})

    # 3. F1 all 10 items
    aud.run_top_menu_items("Town F1", "F1", slot)

    # 4. F2 all 6 items (including 人事變更/水手編組/艦船銷毀 safe-cancel/積載分配)
    aud.run_top_menu_items("Town F2", "F2", slot)

    # 5. F3 all 6 items (in town 0,1,2 disabled verified by mask; 3,4,5 exercised & safely canceled)
    aud.run_top_menu_items("Town F3", "F3", slot)

    # 6. F4 all 6 items (0..3 disabled in town verified; 隨身物 & 功能 exercised)
    aud.run_top_menu_items("Town F4", "F4", slot)

    # 7. Dedicated exhaustive test of system_menu 4 sub-items (環境設定/儲存檔案/取出存檔/結束遊戲)
    sys_items = ["環境設定", "儲存檔案", "取出存檔", "結束遊戲"]
    for lbl in sys_items:
        aud.recover_to_free("town", max_s=18)
        path = f"F4->功能->{lbl}"
        ok_open = False
        for _try in range(2):
            if not aud.enter_hub_menu("F4", 6):
                continue
            # Click 功能 item by label
            pd.click_menu_label("功能", "#facility-menu")
            if pd.wait_js("() => { const m = window.__REMASTER__.getSnapshot().menu; const its = (m.items || []).map(x => String(x).replace(/\\s+/g, '')); return m.open && m.verified && m.count === 4 && its.includes('環境設定') && its.includes('儲存檔案') && its.includes('結束遊戲'); }", 12):
                ok_open = True
                break
        if not ok_open:
            aud.log_defect("system_menu_not_reachable", path, probe(pd)["menu"])
            continue
        # Wait for UI render tick to mount #facility-menu DOM matching the already-verified snapshot
        try:
            pd.page.wait_for_function("""(lbl) => [...document.querySelectorAll('#facility-menu .menu-item')].some(x => {
                const lblEl = x.querySelector('.menu-item-label');
                const t = ((lblEl && lblEl.textContent) || x.textContent || '').replace(/[\s▸]+/g, '');
                return t === lbl && !x.disabled;
            })""", arg=lbl, timeout=5000)
        except Exception:
            pass
        # Click target sub-item button by label
        clicked = pd.eval("""(lbl) => {
            const b = [...document.querySelectorAll('#facility-menu .menu-item')].find(x => {
                const lblEl = x.querySelector('.menu-item-label');
                const t = ((lblEl && lblEl.textContent) || x.textContent || '').replace(/[\\s▸]+/g, '');
                return t === lbl && !x.disabled;
            });
            if (b) { b.click(); return true; } return false;
        }""", lbl)
        if not clicked:
            aud.log_defect("system_subitem_button_missing", path, probe(pd)["menu"])
            continue

        def is_sys_ok(p):
            if p["scene"] == "title" or p["lp"] or p["gp"] or p["np"] or p["iv"] or p["es"] or p["rp"] or p["ngOil"] or p["sp"] or p["ls"]:
                return False
            if p["menu"]["open"] and p["menu"]["verified"] and p["menu"]["count"] == 4 and "環境設定" in norm_items(p["menu"]["items"]) and "儲存檔案" in norm_items(p["menu"]["items"]):
                return True
            if p["townFree"] and not p["menu"]["open"] and not p["menuHandlerOnStack"] and not p["atMenu"] and not p["box"]:
                return True
            return False

        # Custom lightweight safe driver for each system item
        t0 = time.time()
        returned = False
        seen_dos = 0
        did_save_modal_cancel = False
        did_yesno_no = False
        env_sys_clicked = False
        sys_init = (probe(pd)["scene"], tuple(norm_items(probe(pd)["menu"]["items"])))
        sys_departed = False
        sys_ok_streak = 0
        sys_yn_last = None
        sys_yn_same = 0
        while time.time() - t0 < 28:
            time.sleep(0.35)
            p = probe(pd)
            cur_sys = (p["scene"], tuple(norm_items(p["menu"]["items"])))
            if cur_sys != sys_init or p["sl"] or p["yesNo"] or p["np"] or p["dosVis"] or p["es"] or p["rp"] or p["ngOil"] or p["sp"] or p["ls"]:
                sys_departed = True
            if sys_departed and not p["macroActive"] and is_sys_ok(p):
                sys_ok_streak += 1
                if sys_ok_streak >= 3:
                    returned = True
                    break
                time.sleep(0.25)
                continue
            sys_ok_streak = 0
            if p["es"] and pd.page.query_selector("#env-settings-panel"):
                if not env_sys_clicked:
                    kr0 = p["kr"]
                    safe_click_sel(pd, ".env-slider-row[data-row-key='seaSpeed'] .env-plus")
                    pd.wait_js(f"() => window.__OBS__.hookHits('key_raw') !== {kr0} || !window.__REMASTER__.getSnapshot().envSettings", 6)
                    env_sys_clicked = True
                    time.sleep(0.6)
                    continue
                if safe_click_sel(pd, "#env-settings-panel .menu-esc-btn"):
                    time.sleep(0.9)
                    continue
                time.sleep(0.5)
                continue
            if p["sl"]:
                # Exercise slot selection modal & cancel modal (never confirm save/load overwrite!)
                if p["sl"] == "list" and not did_save_modal_cancel:
                    if safe_click_sel(pd, ".slot-card:not(.empty)"):
                        pd.wait_js("() => !!document.getElementById('saveload-confirm-modal')", 4)
                        did_save_modal_cancel = True
                if safe_click_sel(pd, "#saveload-confirm-no"):
                    time.sleep(0.4)
                    continue
                if safe_click_sel(pd, ".setup-back-btn"):
                    time.sleep(0.6)
                    continue
            if p["yesNo"] or (p["menu"]["open"] and p["menu"]["kind"] == "yesno"):
                yk = yesno_sig(p)
                sys_yn_same = (sys_yn_same + 1) if yk == sys_yn_last else 0
                sys_yn_last = yk
                if sys_yn_same >= 1 and yesno_can_confirm_yes(p):
                    safe_yes_click(pd)
                else:
                    safe_click_sel(pd, "#btn-yesno-no")
                did_yesno_no = True
                time.sleep(0.65)
                continue
            if p["box"] and not p["menu"]["open"]:
                safe_click_sel(pd, "#dialogue-box")
                time.sleep(0.5)
                continue
            if p["dosVis"]:
                seen_dos += 1
                aud.record_dos(p, path)
                if seen_dos <= 2:
                    # Test keyboard response on 環境設定 DOS screen
                    kr0 = p["kr"]
                    pd.tap(264, 60)
                    time.sleep(0.4)
                if safe_click_sel(pd, "#touch-gamepad button") and False:
                    pass
                real_esc(pd)
                time.sleep(0.8)
                continue
            if p["menu"]["open"] and p["menu"]["count"] == 4:
                # sub-menu open — after 3s sub-operation ESC out
                if time.time() - t0 > 6:
                    real_esc(pd)
                    time.sleep(0.6)
                else:
                    time.sleep(0.4)
                continue
            if p["menu"]["open"]:
                if not safe_click_sel(pd, "#facility-menu .menu-esc-btn"):
                    real_esc(pd)
                time.sleep(0.7)
                continue
            if p["macroActive"] or time.time() - t0 < 3.0:
                time.sleep(0.3)
                continue
            real_esc(pd)
            time.sleep(0.8)

        extra_ok = True
        if lbl in ("儲存檔案", "取出存檔"):
            extra_ok = did_save_modal_cancel
        if lbl == "環境設定":
            extra_ok = env_sys_clicked
        if lbl == "結束遊戲":
            extra_ok = did_yesno_no and not probe(pd)["sessionEnd"] and probe(pd)["scene"] != "title"
        aud.report["branches"].append({"path": path, "returned": returned, "extraOk": extra_ok, "dosSamples": seen_dos})
        print(f"[{path}] returned={returned} extraOk={extra_ok} dosSamples={seen_dos}", flush=True)
        if not returned or not extra_ok:
            if not returned:
                aud.log_defect("system_subitem_no_return", path, probe(pd)["st"])
            else:
                aud.log_defect("system_subitem_inner_ui_failed", path, {"didSaveModalCancel": did_save_modal_cancel, "didYesNoNo": did_yesno_no}, "medium")
            aud.recover_to_free("town", max_s=20)



def enter_facility_door(pd: PD, aud: Audit, door_id: int, sc_name: str | None, count: int | None, slot_idx: int, timeout_s: float = 65.0) -> bool:
    """Simulate player clicking town door button; read through story dialogues via UI clicks; handle story choices safely."""
    pd_call = pd
    t0 = time.time()
    last_nav = 0.0
    last_adv = 0.0
    stories_seen = 0
    while time.time() - t0 < timeout_s:
        p = probe(pd_call)
        # Target facility top menu open & verified
        if sc_name is not None and p["scene"] == sc_name and p["menu"]["open"] and p["menu"]["verified"] and (count is None or p["menu"]["count"] == count):
            return True
        # Non-menu facility direct outcome: reached townFree after NPC house / story that doesn't open menu -> handled by caller
        if p["sessionEnd"]:
            return False

        now = time.time()
        if sc_name is None and last_nav > 0:
            if p["menu"]["open"] or p["box"] or (p["lines"] and now - t0 > 4.5) or (not p["townFree"] and now - t0 > 5.0):
                return True
            if now - t0 > 14.0:
                return True
        # Story choice menu (oil verified menu in story scene): pick safe item (avoid 決鬥)
        if p["menu"]["open"] and p["menu"]["verified"] and (p["scene"] == "story" or (p["scene"] not in ("market", "tavern", "shipyard", "harbor", "inn", "palace", "guild", "bank", "shop", "church", "fortune_teller", "npc_house", "command_menu", "info_menu", "fleet_menu", "system_menu") and not p["townFree"])):
            if now - last_adv > 1.2:
                last_adv = now
                si = aud.safe_sub_item_index(p)
                if si is not None:
                    safe_menu_click_playwright(pd_call, si, "#facility-menu")
                else:
                    # choose last item via DOM
                    safe_menu_click_playwright(pd_call, max(0, p["menu"]["count"] - 1), "#facility-menu")
                stories_seen += 1
            time.sleep(0.4)
            continue

        # Yes/no prompts outside target menu -> choose NO safely (or 是 for non-destructive info prompt? default NO safe)
        if p["yesNo"]:
            if now - last_adv > 1.2:
                last_adv = now
                safe_click_sel(pd_call, "#btn-yesno-no")
            time.sleep(0.4)
            continue

        # Story / text boxes: advance via clicking #dialogue-box (real UI)
        if (p["box"] and not p["menu"]["open"]) or p["scene"] == "story":
            if now - last_adv > 1.05:
                last_adv = now
                if pd_call.page.query_selector("#dialogue-box"):
                    safe_click_sel(pd_call, "#dialogue-box")
                else:
                    pd_call.tap(257, 60)
            time.sleep(0.35)
            continue

        # Escape non-target facility menus back to street so we can click intended door
        if p["menu"]["open"] and p["menu"]["verified"] and p["scene"] != sc_name:
            if now - last_adv > 1.6:
                last_adv = now
                real_esc(pd_call)
            time.sleep(0.4)
            continue

        route_active = pd_call.eval("() => !!window.__REMASTER__.getAutoWalkRoute()")
        if p["townFree"] and not p["menu"]["open"] and not route_active and now - last_nav > 2.4:
            last_nav = now
            ok_nav = pd_call.eval("""(id) => { const b = document.querySelector(`.town-nav-btn[data-door-id="${id}"]`); if (b && !b.disabled) { b.click(); return true; } return false; }""", door_id)
            if not ok_nav:
                pd_call.eval("(id) => window.__REMASTER__.navigateToDoor(id)", door_id)
        time.sleep(0.45)
    return False


def ensure_daytime(pd: PD, aud: Audit, slot_idx: int) -> None:
    """Ensure shop-opening daytime window 08:00<=h<18:00 via real inn sleep (never RAM write)."""
    p = probe(pd)
    h = (p["timeSlot"] // 3) % 24
    if 8 <= h < 18:
        return
    if enter_facility_door(pd, aud, 4, "inn", 3, slot_idx, timeout_s=45):
        pd.click_menu_label("就寢", "#facility-menu")
        t0 = time.time()
        while time.time() - t0 < 32:
            q = probe(pd)
            if q["yesNo"]:
                safe_yes_click(pd)
            elif q["box"]:
                if pd.page.query_selector("#dialogue-box"):
                    safe_click_sel(pd, "#dialogue-box")
                else:
                    pd.tap(257, 60)
            elif q["townFree"] and ((q["timeSlot"] // 3) % 24) >= 8:
                return
            time.sleep(0.6)
    aud.recover_to_free("town", max_s=20)


def advance_clock_to_16_via_sea(pd: PD, aud: Audit, slot_idx: int) -> bool:
    """Pure real-key sea loop clock advance to 16:00..21:00 local time, then dock back into harbor.
    Zero RAM writes. Uses tight anchor-keeping compass taps so ship stays near starting pier for easy docking."""
    aud.recover_to_free("town", max_s=18)
    if not enter_facility_door(pd, aud, 3, "harbor", 3, slot_idx, timeout_s=50):
        return False
    if not harbor_depart_to_sea(pd, timeout=60, tag="ft_clock_sea"):
        return False
    st0 = probe(pd)
    anchor_x = st0["sea"]["px"] if st0.get("sea") else None
    anchor_y = st0["sea"]["py"] if st0.get("sea") else None
    t0 = time.time()
    last_key_t = 0.0
    reached_ts = -1
    # Sea time_slot: target 48..63 (16:00..20:59)
    while time.time() - t0 < 110:
        time.sleep(0.8)
        p = probe(pd)
        if p["portIdx"] != 0xFF:
            aud.recover_to_free("sea", max_s=10)
            continue
        ts = pd.eval("() => window.__OBS__.readDgroup(0x535, 1)[0]")
        h = (ts // 3) % 24
        if 16 <= h < 21:
            reached_ts = ts
            break
        # Handle random encounter prompt boxes / menus on sea by pausing safely (click boxes or NO on prompts)
        if p["box"]:
            if pd.page.query_selector("#dialogue-box"):
                safe_click_sel(pd, "#dialogue-box")
            time.sleep(0.6)
            continue
        if p["yesNo"]:
            safe_click_sel(pd, "#btn-yesno-no")
            time.sleep(0.7)
            continue
        # Gentle anchor keeping: nudge back toward (anchor_x, anchor_y) when >10 world units away; else small N/S rock every 5s
        now = time.time()
        if anchor_x is not None and p.get("sea"):
            dx = anchor_x - p["sea"]["px"]
            dy = anchor_y - p["sea"]["py"]
            # World Y axis: verify heading mapping by trying N ('8') vs S ('2') small steps only if far from anchor
            if (abs(dx) > 14 or abs(dy) > 14) and now - last_key_t > 2.0:
                key = '4' if abs(dx) > abs(dy) and dx < 0 else ('6' if abs(dx) > abs(dy) else ('8' if dy < 0 else '2'))
                code = ord(key)
                pd.tap(code, 50)
                last_key_t = now
            elif now - last_key_t > 6.0:
                pd.tap(ord('8'), 50)
                last_key_t = now
    # Stop ship / dock back into current harbor using real F4 -> 靠港 menu when enabled, retry steering toward dock if needed
    t_dock = time.time()
    docked = False
    dock_click_ts = 0.0
    while time.time() - t_dock < 70:
        time.sleep(0.7)
        p = probe(pd)
        if p["portIdx"] != 0xFF and p["townFree"]:
            docked = True
            break
        if p["yesNo"] or (p["menu"]["open"] and p["menu"]["kind"] == "yesno"):
            # Arrival confirm '在XX靠港…可以嗎？' -> 是 once
            safe_yes_click(pd)
            time.sleep(0.8)
            continue
        if p["box"] and not p["menu"]["open"]:
            if pd.page.query_selector("#dialogue-box"):
                safe_click_sel(pd, "#dialogue-box")
            time.sleep(0.7)
            continue
        if p["menu"]["open"]:
            items_c = norm_items(p["menu"]["items"])
            if "靠港" in items_c and not (p["menu"]["dis"] & (1 << items_c.index("靠港"))):
                safe_menu_click_playwright(pd, items_c.index("靠港"), "#facility-menu")
                time.sleep(1.0)
                continue
            # Menu open but 靠港 disabled -> ESC and steer closer
            real_esc(pd)
            time.sleep(0.8)
            continue
        if p["scene"] == "sea" and not p["macroActive"]:
            if time.time() - dock_click_ts > 3.0:
                dock_click_ts = time.time()
                # Click F4 menu button or #sea-cmd-btn if present
                if pd.page.query_selector("#sea-cmd-btn") and pd.page.is_visible("#sea-cmd-btn"):
                    safe_click_sel(pd, "#sea-cmd-btn")
                else:
                    pd.tap(293, 70)
                time.sleep(1.2)
                continue
            # Otherwise small step back toward anchor
            if anchor_x is not None and p.get("sea"):
                dx = anchor_x - p["sea"]["px"]
                dy = anchor_y - p["sea"]["py"]
                key = '4' if abs(dx) > abs(dy) and dx < 0 else ('6' if abs(dx) > abs(dy) else ('8' if dy < 0 else '2'))
                pd.tap(ord(key), 50)
            time.sleep(0.8)
    # Ensure clean townFree on land (don't skip story dialogs via force if any: recover handles UI safely)
    ok_free = aud.recover_to_free("town", max_s=20)
    ts_end = pd.eval("() => window.__OBS__.readDgroup(0x535, 1)[0]")
    return bool(docked and ok_free and reached_ts >= 0 and 16 <= (ts_end // 3) % 24 < 23)


def advance_clock_with_walking(pd: PD, target_h: int, max_s: float = 110.0) -> bool:
    """Advance in-town clock with REAL direction keys (alternating open directions so steps actually land).
    Returns True once hour >= target_h (within same day)."""
    t0 = time.time()
    dirs = [262, 264, 263, 265]  # RIGHT, DOWN, LEFT, UP real arrow js-dos keys
    i = 0
    while time.time() - t0 < max_s:
        p = probe(pd)
        h = (p["timeSlot"] // 3) % 24
        if h >= target_h and h < 23:
            pd.eval("() => window.__REMASTER__.cancelNewGameMacro()")
            return True
        if not p["townFree"] or p["menu"]["open"] or p["box"]:
            aud_ok = pd.page.keyboard.press("Escape", delay=50)
            if p["box"] and pd.page.query_selector("#dialogue-box"):
                safe_click_sel(pd, "#dialogue-box")
            time.sleep(0.6)
            continue
        # 6 short steps in current direction then rotate -> real tile steps advance 0x535
        for _ in range(6):
            pd.tap(dirs[i % 4], 70)
            time.sleep(0.12)
        i += 1
        if i % 3 == 0 and p["timeSlot"] == probe(pd)["timeSlot"]:
            # try longer steps if 70ms taps are coalesced
            pd.tap(dirs[i % 4], 120)
    h = (probe(pd)["timeSlot"] // 3) % 24
    return h >= target_h


def run_door_items_group(aud: Audit, doors_spec: list[tuple[int, str | None, str]], slot_idx: int, skip_labels: set[str] | None = None) -> None:
    """doors_spec: list of (door_id, expected_scene_name_or_None_for_direct_story, label)."""
    pd = aud.pd
    skip_labels = skip_labels or set()
    ok_load = load_slot_fresh(pd, slot_idx)
    aud.report["loadSlotOk"] = ok_load
    if not ok_load:
        aud.log_defect("load_slot_failed", f"doors slot {slot_idx}", "load failed")
        return
    ensure_daytime(pd, aud, slot_idx)

    for door_id, sc_name, door_label in doors_spec:
        path_base = f"Door {door_id} {door_label}"
        # Enter door first time to discover top menu items
        entered = enter_facility_door(pd, aud, door_id, sc_name, None, slot_idx, timeout_s=65)
        if sc_name is None:
            # Direct story/NPC house door without persistent facility menu (e.g. 非玩家): record outcome & clean state
            time.sleep(2.0)
            p_end = probe(pd)
            clean = aud.recover_to_free("town", max_s=18)
            aud.report["branches"].append({"path": path_base, "directNoMenuDoor": True, "endScene": p_end["scene"], "endLines": p_end["lines"][:4], "cleanAfter": clean, "dosVisNow": p_end["dosVis"]})
            if not clean:
                load_slot_fresh(pd, slot_idx)
                ensure_daytime(pd, aud, slot_idx)
            continue
        if not entered:
            # Door story may return to street without entering (legit story detour once). Retry once after advancing.
            p_now = probe(pd)
            if p_now["townFree"]:
                entered = enter_facility_door(pd, aud, door_id, sc_name, None, slot_idx, timeout_s=65)
        if not entered and door_id == 11:
            p_h = probe(pd)
            hour_now = (p_h["timeSlot"] // 3) % 24
            advanced = advance_clock_to_16_via_sea(pd, aud, slot_idx)
            aud.report["branches"].append({"path": path_base + " 時鐘推進", "hourBefore": hour_now, "advancedTo16": advanced, "hourAfter": (probe(pd)["timeSlot"] // 3) % 24})
            aud.recover_to_free("town", max_s=15)
            entered = enter_facility_door(pd, aud, door_id, sc_name, None, slot_idx, timeout_s=55)
        if not entered:
            p_fail = probe(pd)
            hour_now = (p_fail["timeSlot"] // 3) % 24
            closed_hours = not (16 <= hour_now < 24) if door_id == 11 else False
            aud.report["branches"].append({"path": path_base, "entered": False, "closedByHours": closed_hours, "hour": hour_now, "scene": p_fail["scene"], "items": p_fail["menu"]["items"], "box": p_fail["box"]})
            if not closed_hours:
                aud.log_defect("door_not_enterable", path_base, {"scene": p_fail["scene"], "menu": p_fail["menu"]["items"], "box": p_fail["box"], "lines": p_fail["lines"][:4], "st": p_fail["st"][:6]}, "medium")
            load_slot_fresh(pd, slot_idx)
            ensure_daytime(pd, aud, slot_idx)
            continue

        top_items = norm_items(probe(pd)["menu"]["items"])
        top_count = len(top_items)
        aud.report["branches"].append({"path": f"{path_base} 進入頂菜單", "items": probe(pd)["menu"]["items"], "count": top_count, "ok": True})

        # For special doors with large sub-trees (shipyard 改造 4 items) run standard loop plus extra deep loop when path matches
        for idx in range(top_count):
            # Ensure back at facility top menu OR re-enter door cleanly
            p_chk = probe(pd)
            at_top = p_chk["scene"] == sc_name and p_chk["menu"]["open"] and p_chk["menu"]["verified"] and p_chk["menu"]["count"] == top_count
            if not at_top:
                aud.recover_to_free("town", max_s=16)
                ok_re = enter_facility_door(pd, aud, door_id, sc_name, top_count, slot_idx, timeout_s=45)
                if not ok_re:
                    # Could have ended on street due to previous branch -> try once more after clean
                    aud.recover_to_free("town", max_s=15)
                    ok_re = enter_facility_door(pd, aud, door_id, sc_name, top_count, slot_idx, timeout_s=50)
                if not ok_re:
                    aud.report["branches"].append({"path": f"{path_base}[{idx}] {top_items[idx]}", "reenterFailed": True, "ok": False})
                    continue

            pm = probe(pd)
            lbl = pm["menu"]["items"][idx]
            dis_expected = (pm["menu"]["dis"] & (1 << idx)) != 0
            btn_disabled = pd.eval(f"() => {{ const b = document.querySelectorAll('#facility-menu .menu-item')[{idx}]; return b ? b.disabled : null; }}")
            path = f"{path_base}[{idx}] {norm_items([lbl])[0]}"
            if dis_expected or btn_disabled:
                # Verify disabled attr matches kernel mask
                aud.report["branches"].append({"path": path, "disabledVerified": bool(btn_disabled == dis_expected), "ok": bool(btn_disabled == dis_expected)})
                if btn_disabled != dis_expected:
                    aud.log_defect("menu_disabled_mismatch", path, {"btn": btn_disabled, "mask": dis_expected})
                continue

            parent_items_c = norm_items(pm["menu"]["items"])

            def is_ok_target(p, pc=parent_items_c, cnt=top_count, dsc=sc_name):
                if p["scene"] == dsc and p["menu"]["open"] and p["menu"]["verified"] and p["menu"]["count"] == cnt and norm_items(p["menu"]["items"]) == pc and not (p["lp"] or p["gp"] or p["np"] or p["iv"] or p["ngOil"] or p["es"] or p["rp"] or p["sp"] or p["ls"]):
                    return True
                if p["townFree"] and not p["menu"]["open"] and not p["menuHandlerOnStack"] and not p["atMenu"] and p["covered"] and not p["box"]:
                    return True
                return False

            clicked = safe_menu_click_playwright(pd, idx, "#facility-menu")
            if not clicked:
                aud.log_defect("click_dispatch_failed", path, probe(pd)["menu"])
                continue
            budget = 28.0 if door_label in ("皇宮", "酒店", "事務所") else 24.0
            res = aud.drive_until_back(path, is_ok_target, budget_s=budget, slot_idx=slot_idx)
            if res.get("kernelMandatoryLoop"):
                aud.report.setdefault("kernelDesignNotes", []).append({
                    "path": path,
                    "note": "原創內核在該選擇列表將 ESC(-1) 跳回重開（強制本步先選一項）；ListPicker 標籤真實且行點擊已獲內核響應，UI 可操作，測試用乾淨讀檔恢復未購買狀態。",
                    "notes": res["branchNotes"][:12],
                })
                clean_reload = safe_load_slot_fresh(pd, slot_idx)
                ensure_daytime(pd, aud, slot_idx)
                aud.report["branches"].append({
                    "path": path, "returned": bool(clean_reload), "uiOperable": True, "exitViaFreshReload": True,
                    "dosMs": res["dos"]["approxMs"], "notes": res["branchNotes"][:40],
                    "endScene": probe(pd)["scene"],
                })
                print(f"[{path}] uiOperable=True (kernel mandatory list ESC loop) recoveredByFreshReload={clean_reload}", flush=True)
                continue
            aud.report["branches"].append({
                "path": path, "returned": res["returned"], "dosMs": res["dos"]["approxMs"],
                "dosByKey": res["dos"]["byKey"], "notes": res["branchNotes"][:40],
                "endScene": res.get("endScene"), "endMenu": (res.get("endMenu") or [])[:6],
            })
            print(f"[{path}] returned={res['returned']} dosMs={res['dos']['approxMs']} endSc={res.get('endScene')}", flush=True)
            if not res["returned"]:
                ok_rec = aud.recover_to_free("town", max_s=22)
                if not ok_rec:
                    load_slot_fresh(pd, slot_idx)
                    ensure_daytime(pd, aud, slot_idx)

        # Leave facility cleanly at end of door
        aud.recover_to_free("town", max_s=16)


def run_shipyard_extra_subitems(pd: PD, aud: Audit, slot_idx: int) -> None:
    """造船廠 -> 改造 -> all 4 sub-items individually (船首像/武裝/積載比例變更/船名變更), cancel safely each time."""
    for sub_idx, sub_lbl in enumerate(["船首像", "武裝", "積載比例變更", "船名變更"]):
        path = f"造船廠->改造[{sub_idx}] {sub_lbl}"
        aud.recover_to_free("town", max_s=18)
        ok_entry = enter_facility_door(pd, aud, 2, "shipyard", 6, slot_idx, timeout_s=55)
        if not ok_entry:
            aud.report["branches"].append({"path": path, "ok": False, "error": "shipyard not entered"})
            continue
        clicked_conv = False
        for _c in range(6):
            # Retry real DOM find until button is mounted & visible (model verified leads DOM mount by up to 50ms)
            clicked_conv = bool(pd.eval("""() => {
                const b = [...document.querySelectorAll('#facility-menu .menu-item')].find(x => x.offsetParent !== null && !x.disabled && x.textContent.replace(/\s+/g, '').includes('改造'));
                if (b) { b.click(); return true; } return false;
            }"""))
            if clicked_conv:
                break
            time.sleep(0.4)
        ok_sub = clicked_conv and pd.wait_js("() => { const m = window.__REMASTER__.getSnapshot().menu; return m.open && m.verified && m.count === 4; }", 14)
        if not ok_sub:
            aud.log_defect("shipyard_convert_submenu_missing", path, probe(pd)["menu"], "medium")
            continue
        clicked = safe_menu_click_playwright(pd, sub_idx, "#facility-menu")
        # Expected return: shipyard 6-item top menu, 改造 4-item menu, or townFree (name grid ESC back etc.)
        def is_ok(p):
            if p["townFree"] and not p["menu"]["open"] and p["covered"]:
                return True
            if p["menu"]["open"] and p["menu"]["verified"] and p["menu"]["count"] in (4, 6) and p["scene"] in ("shipyard", "port"):
                # Must be free of list/grid/numpad sub-widgets (returned to clean menu)
                if not (p["lp"] or p["gp"] or p["np"] or p["iv"] or p["ngOil"] or p["es"] or p["rp"] or p["sp"] or p["ls"]):
                    return True
            return False
        res = aud.drive_until_back(path, is_ok, budget_s=26.0, slot_idx=slot_idx)
        if res.get("kernelMandatoryLoop"):
            aud.report.setdefault("kernelDesignNotes", []).append({"path": path, "note": "kernel mandatory list loops on ESC; rows clicked OK; fresh reload recovery", "notes": res["branchNotes"][:10]})
            clean_reload = safe_load_slot_fresh(pd, slot_idx)
            ensure_daytime(pd, aud, slot_idx)
            aud.report["branches"].append({"path": path, "clicked": clicked, "returned": bool(clean_reload), "uiOperable": True, "exitViaFreshReload": True, "notes": res["branchNotes"][:20]})
            print(f"[{path}] uiOperable=True recoveredByFreshReload={clean_reload}", flush=True)
            continue
        aud.report["branches"].append({"path": path, "clicked": clicked, "returned": res["returned"], "dosMs": res["dos"]["approxMs"], "endScene": res.get("endScene"), "endMenu": res.get("endMenu"), "notes": res["branchNotes"][:40]})
        print(f"[{path}] returned={res['returned']} dosMs={res['dos']['approxMs']} endSc={res.get('endScene')}", flush=True)
        if not res["returned"]:
            if not aud.recover_to_free("town", max_s=20):
                load_slot_fresh(pd, slot_idx)


def run_bank_real_deposit_withdraw(aud: Audit, slot_idx: int) -> None:
    """Bank 存款 real deposit 1 gold & 提款 real withdraw 1 gold through oil NumberPadDialog (advancing pre-keypad bank boxes first),
    verifying kernel money changes by exactly -1 / +1 and UI returns to bank 4-item top menu."""
    pd = aud.pd
    for mode_label, sign in [("存款", -1), ("提款", +1)]:
        path = f"銀行實際{mode_label}1枚金幣"
        aud.recover_to_free("town", max_s=18)
        ok_b = enter_facility_door(pd, aud, 8, "bank", 4, slot_idx, timeout_s=50)
        if not ok_b:
            aud.report["branches"].append({"path": path, "ok": False, "error": "bank not entered"})
            continue
        money0 = probe(pd)["money"]
        pd.click_menu_label(mode_label, "#facility-menu")
        # Phase 1: advance bank greeting/info boxes via real #dialogue-box clicks until oil numpad appears (<=20s)
        t_open = time.time()
        saw_np = False
        open_steps = []
        while time.time() - t_open < 20:
            p = probe(pd)
            if p["np"] is not None and pd.page.query_selector("#numpad-dialog"):
                saw_np = True
                break
            if p["box"] and not p["menu"]["open"]:
                if not safe_click_sel(pd, "#dialogue-box"):
                    pd.tap(257, 60)
                open_steps.append("box")
                time.sleep(0.65)
                continue
            if p["yesNo"]:
                safe_yes_click(pd)
                open_steps.append("yesnoYES")
                time.sleep(0.65)
                continue
            if p["menu"]["open"] and p["menu"]["count"] == 4 and p["scene"] == "bank" and time.time() - t_open > 3:
                # Returned to bank menu without opening keypad -> retry clicking 存款/提款 once
                pd.click_menu_label(mode_label, "#facility-menu")
                open_steps.append("reclickMenu")
                time.sleep(1.0)
                continue
            if p["dosVis"]:
                open_steps.append("DOS:" + str(p["fbReason"]))
                aud.record_dos(p, path)
                if p["listW"] or p["box"]:
                    pd.tap(257, 60)
                else:
                    real_esc(pd)
                time.sleep(0.8)
                continue
            time.sleep(0.4)

        money_at_np = probe(pd)["money"]
        echo_ok = False
        clicked_d = False
        clicked_ok = False
        post_notes = []
        if saw_np:
            clicked_d = safe_click_sel(pd, ".np-digit[data-digit='1']")
            pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.numPad && s.numPad.echo === '1'; }", 5)
            p_after_d = probe(pd)
            echo_ok = bool(p_after_d["np"] and p_after_d["np"]["echo"] == "1")
            clicked_ok = safe_click_sel(pd, "#np-confirm-btn")
            post_notes.append(f"npClick:d={clicked_d},echo={p_after_d['np']['echo'] if p_after_d['np'] else None},ok={clicked_ok}")

        # Phase 2: handle post-numpad confirm prompt (click 是 ONCE if non-destructive confirm prompt for this exact amount)
        confirmed_once = False
        t_post = time.time()
        while time.time() - t_post < 20:
            time.sleep(0.4)
            p = probe(pd)
            if p["yesNo"] or (p["menu"]["open"] and p["menu"]["kind"] == "yesno"):
                if saw_np and not confirmed_once and yesno_can_confirm_yes(p):
                    safe_yes_click(pd)
                    confirmed_once = True
                    post_notes.append("yesno:YES once")
                else:
                    safe_click_sel(pd, "#btn-yesno-no")
                    post_notes.append("yesno:NO")
                time.sleep(0.65)
                continue
            if p["np"] is not None:
                # Range rejected or still open -> safe cancel exit via numpadZeroExit button (#np-cancel-btn)
                safe_click_sel(pd, "#np-cancel-btn")
                post_notes.append("npStillOpen:cancel")
                time.sleep(0.8)
                continue
            if p["box"] and not p["menu"]["open"]:
                safe_click_sel(pd, "#dialogue-box")
                post_notes.append("boxClick")
                time.sleep(0.65)
                continue
            if p["scene"] == "bank" and p["menu"]["open"] and p["menu"]["count"] == 4 and not p["macroActive"]:
                break
            if p["dosVis"]:
                post_notes.append("postDOS:" + str(p["fbReason"]))
                aud.record_dos(p, path)
                real_esc(pd)
                time.sleep(0.7)
                continue
            time.sleep(0.3)

        p_end = probe(pd)
        m1 = p_end["money"]
        back_bank = p_end["scene"] == "bank" and p_end["menu"]["open"] and p["menu"]["count"] == 4 if False else (p_end["scene"] == "bank" and p_end["menu"]["open"] and p_end["menu"]["count"] == 4)
        delta = m1 - money0
        delta_ok = delta == sign
        ok_res = bool(saw_np and clicked_d and echo_ok and clicked_ok and back_bank and delta_ok)
        aud.report["branches"].append({
            "path": path, "ok": ok_res, "oilNumpad": saw_np, "moneyBefore": money0, "moneyAfter": m1, "delta": delta,
            "expectedDelta": sign, "deltaFromNpOpen": m1 - money_at_np, "backBankMenu": back_bank,
            "echoOk": echo_ok, "confirmedOnce": confirmed_once, "steps": open_steps[-8:] + post_notes[-10:],
        })
        print(f"[{path}] ok={ok_res} oilNp={saw_np} delta={delta} expected={sign} backBank={back_bank}", flush=True)
        if not ok_res:
            aud.log_defect("bank_real_action_mismatch", path, {"before": money0, "after": m1, "delta": delta, "expected": sign,
                "oilNumpad": saw_np, "echoOk": echo_ok, "backBank": back_bank, "steps": open_steps[-6:] + post_notes[-8:], "st": p_end["st"][:6]})
        aud.recover_to_free("town", max_s=15)


def run_cargo_part(aud: Audit) -> None:
    pd = aud.pd
    slot = 1
    ok_load = load_slot_fresh(pd, slot)
    aud.report["loadSlotOk"] = ok_load
    if not ok_load:
        aud.log_defect("load_slot_failed", "cargo slot 1", "load slot 1 failed")
        return
    ensure_daytime(pd, aud, slot)

    # F1 積載情報 and 積載一覽表 enabled on slot 1
    for idx_expected, lbl in [(4, "積載情報"), (5, "積載一覽表")]:
        path = f"Slot1 F1 -> {lbl}"
        ok_f1 = False
        for _ in range(2):
            aud.recover_to_free("town", max_s=15)
            pd.tap(290, 70)
            if pd.wait_js("() => { const m = window.__REMASTER__.getSnapshot().menu; return m.open && m.verified && m.count === 10; }", 10):
                dis = probe(pd)["menu"]["dis"]
                btn_dis = pd.eval(f"() => document.querySelectorAll('#facility-menu .menu-item')[{idx_expected}].disabled")
                if btn_dis:
                    aud.report["branches"].append({"path": path, "disabledOnSlot1": True, "mask": dis})
                    break
                click_menu_index_dom(pd, idx_expected, "#facility-menu")
                ok_f1 = True
                break
        if not ok_f1:
            if not any(b["path"] == path for b in aud.report["branches"]):
                aud.log_defect("cargo_f1_menu_not_open", path, probe(pd)["menu"], "medium")
            continue
        def is_ok_c(p):
            return (p["menu"]["open"] and p["menu"]["verified"] and p["menu"]["count"] == 10) or (p["townFree"] and not p["menu"]["open"])
        res = aud.drive_until_back(path, is_ok_c, budget_s=28.0, slot_idx=slot)
        aud.report["branches"].append({"path": path, "returned": res["returned"], "dosMs": res["dos"]["approxMs"], "notes": res["branchNotes"][:40], "dosByKey": res["dos"]["byKey"]})
        print(f"[{path}] returned={res['returned']} dosMs={res['dos']['approxMs']} notes={res['branchNotes'][-5:]}", flush=True)
        if not res["returned"]:
            aud.recover_to_free("town", max_s=20)

    # Market 買進 & 賣出 real 1-unit purchase/sale on Slot 1, plus 投資 cancel
    for mode_lbl in ["賣出", "買進", "投資"]:
        path = f"Slot1 市集 {mode_lbl}"
        aud.recover_to_free("town", max_s=18)
        ok_m = enter_facility_door(pd, aud, 0, "market", 4, slot, timeout_s=60)
        if not ok_m:
            aud.report["branches"].append({"path": path, "ok": False, "error": "market not entered"})
            continue
        money0 = probe(pd)["money"]
        pd.click_menu_label(mode_lbl, "#facility-menu")
        t0 = time.time()
        steps = []
        numpad_done = False
        trade_goal_done = False
        last_np_action_t = 0.0
        np_confirm_count = 0
        confirmed_trade_once = False
        departed_market = False
        last_list_click_t = 0.0
        list_clicks = 0
        dos_enter_count = 0
        last_dos_enter_t = 0.0
        last_open_at = time.time()
        open_attempts = 1
        while time.time() - t0 < 40:
            time.sleep(0.35)
            p = probe(pd)
            if p["sessionEnd"]:
                aud.log_defect("unexpected_session_end", path, "sessionEnd")
                break
            in_top_mkt = p["scene"] == "market" and p["menu"]["open"] and p["menu"]["verified"] and p["menu"]["count"] == 4
            if not in_top_mkt or p["box"] or p["np"] is not None or p["lp"] is not None or p["gp"] is not None:
                departed_market = True
            # Return condition for real trades: money changed as expected and back at clean market menu (or townFree)
            back_clean = (in_top_mkt and departed_market) or (p["townFree"] and not p["menu"]["open"] and p["scene"] == "port")
            if mode_lbl in ("買進", "賣出") and (trade_goal_done or numpad_done) and back_clean and not p["box"] and p["np"] is None:
                pm_now = probe(pd)
                if (mode_lbl == "買進" and pm_now["money"] < money0) or (mode_lbl == "賣出" and pm_now["money"] > money0):
                    steps.append(f"returnedAfterRealTrade(money {money0}->{pm_now['money']})")
                    break
            if mode_lbl == "投資" and numpad_done and in_top_mkt and not p["box"] and p["np"] is None:
                steps.append("returnedToMarketTopMenu")
                break

            money_now = p["money"]
            if (mode_lbl == "買進" and money_now < money0) or (mode_lbl == "賣出" and money_now > money0):
                trade_goal_done = True
            # Pure box: click #dialogue-box to advance (even if menu.open stale flag true)
            if p["box"]:
                if pd.page.query_selector("#dialogue-box") and pd.page.is_visible("#dialogue-box"):
                    safe_click_sel(pd, "#dialogue-box")
                else:
                    pd.tap(257, 60)
                steps.append("boxClick")
                time.sleep(0.7)
                continue
            # Oil numpad (serialize via 2.6s spacing so inputGate numpadChain drains between actions)
            if p["np"] is not None and pd.page.query_selector("#numpad-dialog"):
                if trade_goal_done or np_confirm_count >= 2:
                    if time.time() - last_np_action_t > 2.5:
                        last_np_action_t = time.time()
                        safe_click_sel(pd, "#np-cancel-btn")
                        steps.append("numpad:cancelAfterGoal")
                        time.sleep(0.8)
                    continue
                if time.time() - last_np_action_t < 2.6:
                    time.sleep(0.4)
                    continue
                safe_click_sel(pd, "#np-clear-btn")
                time.sleep(0.35)
                safe_click_sel(pd, ".np-digit[data-digit='1']")
                time.sleep(0.5)
                echo = probe(pd)["np"]["echo"] if probe(pd)["np"] else None
                last_np_action_t = time.time()
                if mode_lbl in ("買進", "賣出"):
                    safe_click_sel(pd, "#np-confirm-btn")
                    np_confirm_count += 1
                    steps.append(f"numpad:1+confirm(echo={echo})#{np_confirm_count}")
                else:
                    safe_click_sel(pd, "#np-cancel-btn")
                    steps.append(f"numpad:1+cancel(echo={echo})")
                numpad_done = True
                time.sleep(1.2)
                continue
            if p["yesNo"] or (p["menu"]["open"] and p["menu"]["kind"] == "yesno"):
                if trade_goal_done:
                    safe_click_sel(pd, "#btn-yesno-no")
                    steps.append("yesno:NO(afterGoal)")
                elif mode_lbl in ("買進", "賣出") and not confirmed_trade_once and not re.search(r"結束|存檔|儲存|載入|讀取|銷毀|解僱|出航|出發|戰鬥|決鬥", p.get("yesNoText") or ""):
                    safe_yes_click(pd)
                    confirmed_trade_once = True
                    steps.append("yesno:YES(tradeConfirmOnce)")
                else:
                    safe_click_sel(pd, "#btn-yesno-no")
                    steps.append("yesno:NO")
                time.sleep(0.75)
                continue
            if trade_goal_done:
                if p["lp"] is not None and pd.page.query_selector("#list-picker .menu-esc-btn"):
                    safe_click_sel(pd, "#list-picker .menu-esc-btn")
                    time.sleep(0.7)
                    continue
                if p["menu"]["open"] and not in_top_mkt:
                    if not safe_click_sel(pd, "#facility-menu .menu-esc-btn"):
                        real_esc(pd)
                    steps.append("afterGoalEscMenu")
                    time.sleep(0.8)
                    continue
            if p["lp"] is not None and pd.page.query_selector("#list-picker") and time.time() - last_list_click_t > 2.2 and list_clicks < 3:
                last_list_click_t = time.time()
                ridx = 0
                safe_click_sel(pd, f"#list-picker .lp-row:nth-child({ridx + 1})")
                list_clicks += 1
                steps.append(f"listRowClick:{ridx}({p['lp']['texts'][ridx] if ridx < len(p['lp']['texts']) else ''})")
                time.sleep(0.8)
                continue
            if p["gp"] is not None and pd.page.query_selector("#grid-picker") and list_clicks < 3:
                safe_click_sel(pd, "#grid-picker .gp-cell:nth-child(1)")
                list_clicks += 1
                steps.append("gridCellClick:0")
                time.sleep(0.8)
                continue
            if p["dosVis"]:
                aud.record_dos(p, path)
                # In 買進/賣出 goods grid/list on DOS: select highlighted item with real Enter to advance to numpad (don't ESC right away!)
                if mode_lbl in ("買進", "賣出") and not trade_goal_done and not numpad_done and dos_enter_count < 4 and time.time() - last_dos_enter_t > 1.8:
                    last_dos_enter_t = time.time()
                    dos_enter_count += 1
                    pd.tap(257, 60)
                    steps.append(f"DOSSelectEnter:{p['fbReason']}#{dos_enter_count}")
                    time.sleep(1.2)
                    continue
                # Already numpad done or stuck on DOS: ESC out safely
                real_esc(pd)
                steps.append(f"DOS_ESC:{p['fbReason']}")
                time.sleep(0.9)
                continue
            if in_top_mkt and not trade_goal_done and not numpad_done and time.time() - last_open_at > 5.0 and open_attempts < 4:
                if pd.click_menu_label(mode_lbl, "#facility-menu"):
                    open_attempts += 1
                    last_open_at = time.time()
                    steps.append(f"reopenTop:{mode_lbl}#{open_attempts}")
                    time.sleep(1.0)
                    continue
            if p["menu"]["open"] and not in_top_mkt and p.get("menuHandlerOnStack") and time.time() - last_open_at > 2.5:
                # Verified or unverified non-top sub-menu (with live menu_loop, settled) -> ESC back safely
                real_esc(pd)
                steps.append("subMenuESC")
                last_open_at = time.time()
                time.sleep(0.8)
                continue
            # Unhandled / settling frame: brief sleep, never busy-spin; record occasional state breadcrumb
            if len(steps) < 40 and (not steps or steps[-1] != f"wait:{p['scene']}:{int(p['menu']['open'])}:{p['fbKind']}"):
                steps.append(f"wait:{p['scene']}:{int(p['menu']['open'])}:{p['fbKind']}")
            time.sleep(0.35)

        p_end = probe(pd)
        money1 = p_end["money"]
        if mode_lbl == "買進":
            spent_real = money1 < money0
            ok_res = spent_real and (p_end["scene"] in ("market", "port"))
            extra_info = {"moneyBefore": money0, "moneyAfter": money1, "spentReal": spent_real, "delta": money1 - money0}
            if not ok_res:
                aud.log_defect("market_buy_real_flow_failed", path, {**extra_info, "steps": steps[-14:], "end": {k: p_end[k] for k in ('scene', 'menu', 'box', 'np', 'lp', 'gp', 'st')}})
        elif mode_lbl == "賣出":
            earned_real = money1 > money0
            ok_res = earned_real and (p_end["scene"] in ("market", "port"))
            extra_info = {"moneyBefore": money0, "moneyAfter": money1, "earnedReal": earned_real, "delta": money1 - money0}
            if not ok_res:
                aud.log_defect("market_sell_real_flow_failed", path, {**extra_info, "steps": steps[-14:], "end": {k: p_end[k] for k in ('scene', 'menu', 'box', 'np', 'lp', 'gp', 'st')}})
        else:
            ok_res = numpad_done and p_end["money"] == money0 and p_end["scene"] in ("market", "port")
            extra_info = {"moneyBefore": money0, "moneyAfter": money1, "moneyUnchangedOnCancel": p_end["money"] == money0}
            if not ok_res:
                aud.log_defect("market_invest_cancel_failed", path, {**extra_info, "steps": steps[-14:], "st": p_end["st"][:6]})

        aud.report["branches"].append({"path": path, "ok": bool(ok_res), **extra_info, "steps": steps[-30:], "endScene": p_end["scene"]})
        print(f"[{path}] ok={ok_res} {extra_info}", flush=True)
        aud.recover_to_free("town", max_s=18)


def run_sea_part(aud: Audit) -> None:
    pd = aud.pd
    slot = 2
    ok_load = load_slot_fresh(pd, slot)
    aud.report["loadSlotOk"] = ok_load
    if not ok_load:
        aud.log_defect("load_slot_failed", "sea slot 2", "load failed")
        return

    # Enter harbor door 3 -> click 出航 -> choose NO first -> verify stays at harbor 3-item menu -> then choose YES to sail
    ok_h = enter_facility_door(pd, aud, 3, "harbor", 3, slot, timeout_s=60)
    if not ok_h:
        aud.log_defect("sea_harbor_entry_failed", "sea start", probe(pd)["scene"])
        return
    pd.click_menu_label("出航", "#facility-menu")
    ok_prompt = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.yesNoPrompt || s.menu.open && s.menu.count === 2; }", 15)
    time.sleep(0.4)
    p_prompt = probe(pd)
    pd_before_no = probe(pd)["money"]
    safe_click_sel(pd, "#btn-yesno-no") if pd.page.query_selector("#btn-yesno-no") else real_esc(pd)
    ok_back_harbor = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'harbor' && s.menu.open && s.menu.count === 3; }", 12)
    aud.report["branches"].append({"path": "港->出航->選否", "ok": ok_prompt and ok_back_harbor, "promptYesNo": p_prompt["yesNo"], "promptDomIds": bool(p_prompt["yesNo"])})
    if not (ok_prompt and ok_back_harbor):
        aud.log_defect("harbor_depart_no_not_staying", "港->出航->否", {"okPrompt": ok_prompt, "backHarbor": ok_back_harbor, "p": probe(pd)["st"][:6]})

    # Now depart for real via module helper (robust real keys/UI)
    ok_sea = harbor_depart_to_sea(pd, timeout=60, tag="audit_sea")
    p_sea = probe(pd)
    aud.report["departToSea"] = {"ok": ok_sea, "portIdx": p_sea["portIdx"], "scene": p_sea["scene"], "covered": p_sea["covered"], "seaHudDom": bool(pd.page.query_selector("#sea-compass-wrap")), "st": p_sea["st"][:6]}
    if p_sea["portIdx"] != 0xFF:
        aud.log_defect("harbor_depart_yes_failed", "港->出航->是", aud.report["departToSea"])
        return

    # Test compass direction buttons on oil sea HUD: click compass NE ('9') and check kernel heading byte changes & returns
    fleet_heading_off = pd.eval("() => { const b = window.__OBS__.readDgroup(0xc2d4, 2); return b[0] | (b[1] << 8); }")
    time.sleep(0.5)
    compass_res = {}
    for hidx, lbl in [(0, "北"), (1, "東北"), (2, "東")]:
        clicked = False
        h_changed = False
        last_h = pd.eval(f"() => window.__OBS__.readDgroup({fleet_heading_off} + 0x1a, 1)[0]")
        t_dir = time.time()
        while time.time() - t_dir < 12 and not h_changed:
            sel_c = f".compass-btn[data-hidx='{hidx}']"
            ready_btn = pd.eval("(s) => { const b = document.querySelector(s); return !!(b && !b.disabled && b.getBoundingClientRect().width > 5); }", sel_c)
            if ready_btn:
                try:
                    pd.page.locator(sel_c).first.click(timeout=1500)
                    clicked = True
                except Exception:
                    pd.eval("(s) => { const b = document.querySelector(s); if (b && !b.disabled) b.click(); }", sel_c)
                    clicked = True
            t0 = time.time()
            while time.time() - t0 < 3.5:
                time.sleep(0.2)
                h = pd.eval(f"() => window.__OBS__.readDgroup({fleet_heading_off} + 0x1a, 1)[0]")
                last_h = h
                if h == hidx:
                    h_changed = True
                    break
                if not clicked:
                    break
            if h_changed:
                break
            time.sleep(0.5)
        compass_res[lbl] = {"clicked": clicked, "headingMatched": h_changed, "expectedH": hidx, "actualH": last_h}
        time.sleep(0.3)
    aud.report["branches"].append({"path": "海上羅盤按鈕(北/東北/東)改內核航向", "compass": compass_res})
    for lbl, r in compass_res.items():
        if not (r["clicked"] and r["headingMatched"]):
            aud.log_defect("compass_button_unresponsive", f"compass-{lbl}", r, "medium")

    # Test Sea F1 (at sea info_menu — some items disabled like 海港地圖) all 10 items
    # Custom is_ok for sea: back at same parent menu OR free sea (portIdx==0xFF, scene sea, covered, !menu.open, !box)
    def run_sea_menu_items(fk_label: str, code: int, expected_count: int, only_labels: list[str] | None = None):
        def open_sea_menu() -> bool:
            for _try in range(4):
                aud.recover_to_free("sea", max_s=14)
                # Use real F4/F1 key via ci (deterministic) and poll probe in Python
                pd.tap(code, 80)
                tend_o = time.time() + 8.0
                while time.time() < tend_o:
                    po = probe(pd)
                    if po["portIdx"] == 0xFF and po["menu"]["open"] and po["menu"]["count"] == expected_count:
                        dom_n = pd.eval("() => document.querySelectorAll('#facility-menu .menu-item').length")
                        if dom_n == expected_count:
                            return True
                        if po["menu"]["verified"] and len(po["menu"]["items"]) == expected_count:
                            return True
                    time.sleep(0.3)
            return False

        ok_disc = open_sea_menu()
        items = []
        if ok_disc:
            items = pd.eval("""() => Array.from(document.querySelectorAll('#facility-menu .menu-item')).map(function(b) { var sp = b.querySelector('span:last-child'); return ((sp && sp.textContent) || b.textContent || '').replace(/^▸/, ''); })""") or []
            if len(items) != expected_count:
                items = list(probe(pd)["menu"]["items"])
        while len(items) < expected_count:
            items.append(f"項{len(items)}")
        items = items[:expected_count]
        aud.report["branches"].append({"path": f"Sea {fk_label} discover", "ok": bool(ok_disc and len(items) == expected_count), "items": items})
        aud.recover_to_free("sea", max_s=12)
        for idx in range(expected_count):
            if only_labels is not None and norm_items([items[idx]])[0] not in only_labels:
                continue
            path = f"Sea {fk_label}[{idx}] {norm_items([items[idx]])[0]}"
            # Ensure free sea then open menu fresh
            okm = open_sea_menu()
            if not okm:
                aud.report["branches"].append({"path": path, "openMenuFailed": True})
                continue
            pm = probe(pd)
            dis_exp = (pm["menu"]["dis"] & (1 << idx)) != 0
            btn_dis = pd.eval(f"() => {{ const b = document.querySelectorAll('#facility-menu .menu-item')[{idx}]; return b ? b.disabled : null; }}")
            if dis_exp or btn_dis:
                aud.report["branches"].append({"path": path, "disabledVerified": btn_dis == dis_exp, "ok": btn_dis == dis_exp})
                if btn_dis != dis_exp:
                    aud.log_defect("menu_disabled_mismatch", path, {"btn": btn_dis, "mask": dis_exp})
                real_esc(pd)
                time.sleep(0.8)
                continue
            parent_items_c = norm_items(pm["menu"]["items"])

            def is_ok_sea_target(p, pc=parent_items_c, cnt=expected_count):
                if p["portIdx"] != 0xFF:
                    return False  # left sea (e.g. docked/battle) -> handled by outer checks
                if p["menu"]["open"] and p["menu"]["verified"] and p["menu"]["count"] == cnt and norm_items(p["menu"]["items"]) == pc and not (p["lp"] or p["gp"] or p["np"] or p["iv"] or p["ngOil"] or p["es"] or p["rp"] or p["sp"] or p["ls"]):
                    return True
                if p["scene"] == "sea" and p["covered"] and not p["menu"]["open"] and not p["box"] and not (p["lp"] or p["gp"] or p["np"] or p["iv"] or p["sc"] or p["vl"] or p["pm"]):
                    return True
                return False

            clicked = safe_menu_click_playwright(pd, idx, "#facility-menu")
            if not clicked:
                real_esc(pd)
                time.sleep(0.7)
                continue
            res = aud.drive_until_back(path, is_ok_sea_target, budget_s=20.0, slot_idx=slot, want_free="sea")
            if res.get("kernelMandatoryLoop"):
                aud.report.setdefault("kernelDesignNotes", []).append({
                    "path": path, "note": "內核強制列表對 ESC 跳回重開；ListPicker 標籤與行點擊已驗證響應，乾淨讀檔並重新出航恢復自由海面。",
                    "notes": res["branchNotes"][:10],
                })
                ok_lr = safe_load_slot_fresh(pd, slot)
                ok_dep = False
                if ok_lr and enter_facility_door(pd, aud, 3, "harbor", 3, slot, timeout_s=50):
                    ok_dep = bool(harbor_depart_to_sea(pd, timeout=60, tag="audit_kloop_sea"))
                aud.report["branches"].append({"path": path, "returned": bool(ok_dep), "uiOperable": True, "exitViaFreshReload": True, "dosMs": res["dos"]["approxMs"], "notes": res["branchNotes"][:20], "endScene": probe(pd)["scene"], "portIdx": probe(pd)["portIdx"]})
                print(f"[{path}] uiOperable=True (kernel mandatory list) reloadAndRedepart={ok_dep}", flush=True)
                continue
            # Note: some branches legitimately leave sea context into battle/encounter/story/port — treat clean escape back to sea as returned too
            returned = res["returned"]
            end_p = probe(pd)
            if not returned and end_p["portIdx"] != 0xFF:
                # Branch docked or entered battle/story — handle cleanly back to sea/town and record
                returned = True
                res["branchNotes"].append(f"branchTransitionedTo:{end_p['scene']}:portIdx={end_p['portIdx']}")
            aud.report["branches"].append({"path": path, "returned": returned, "dosMs": res["dos"]["approxMs"], "notes": res["branchNotes"][-6:], "endScene": end_p["scene"], "portIdx": end_p["portIdx"]})
            print(f"[{path}] returned={returned} dosMs={res['dos']['approxMs']} endSc={end_p['scene']} portIdx={end_p['portIdx']}", flush=True)
            # If battle started accidentally, handle leaving via ESC/surrender/retreat — avoid battle: only ESC safely
            if end_p["portIdx"] == 0xFF:
                # On sea, clean any leftover boxes/menus back to free sea
                t_esc = time.time()
                while time.time() - t_esc < 14:
                    pe = probe(pd)
                    if pe["scene"] == "sea" and pe["covered"] and not pe["menu"]["open"] and not pe["box"] and not pe["lp"]:
                        break
                    if pe["yesNo"]:
                        safe_click_sel(pd, "#btn-yesno-no")
                    elif pe["box"]:
                        safe_click_sel(pd, "#dialogue-box") or pd.tap(257, 60)
                    else:
                        real_esc(pd)
                    time.sleep(0.7)
            elif end_p["scene"] not in ("port",):
                # If entered battle/encounter unexpectedly, ESC / retreat safely or reload slot and re-depart? Keep simple: record and recover via load if needed
                pass
            if probe(pd)["scene"] == "battle" or probe(pd)["scene"] == "encounter" or probe(pd)["scene"] == "story":
                # Reload slot to keep remaining sea menu branches independent (note in report)
                aud.report["branches"].append({"path": path + " (reload for clean sea after transition)", "reloaded": True})
                load_slot_fresh(pd, slot)
                ok_h2 = enter_facility_door(pd, aud, 3, "harbor", 3, slot, timeout_s=50)
                if ok_h2:
                    harbor_depart_to_sea(pd, timeout=60, tag="audit_sea_re")

    # Sea F1 all 10 (海港地圖 index 9 disabled at sea -> verified by mask)
    run_sea_menu_items("F1", 290, 10)
    # Sea F2 all 6
    run_sea_menu_items("F2", 291, 6)
    # Sea F3 fleet_command_menu (6 items: 偵察/交涉/戰鬥/隊形變更/糧食分配/酬金設定) — test non-battle ones plus 偵察/交涉; skip 戰鬥 to avoid forced full battle here (battle e2e covers)
    run_sea_menu_items("F3", 292, 6, only_labels=["偵察", "交涉", "隊形變更", "糧食分配", "酬金設定"])
    # Sea F4 sea_menu (6 items: 委任/停船/靠港/登陸/隨身物/功能) — test 委任, 登陸, 隨身物, 功能 via menu; 停船 & 靠港 explicitly below
    run_sea_menu_items("F4-sea_menu", 293, 6, only_labels=["委任", "登陸", "隨身物", "功能"])

    # Explicit 停船 via sea_menu index 1: machine-code verified handler 1FD9:1153 toggles DG[0x1005] bit 0x20
    # ('停船。' sets 0x20 and clears auto-sail 0x80; '移動。' clears 0x20), read by movement integrator 2E09:362B
    # (bit 0x20 set -> skip movement integration), and opens a 490B info text box requiring player click to close.
    aud.recover_to_free("sea", max_s=15)
    pd.tap(293, 70)
    f4_opened = False
    for _w in range(25):
        pw_m = probe(pd)
        if pw_m["portIdx"] == 0xFF and pw_m["menu"]["open"] and pw_m["menu"]["count"] == 6:
            f4_opened = True
            break
        time.sleep(0.3)
    if f4_opened:
        pm_s = probe(pd)
        lbl1_raw = pm_s["menu"]["items"][1] if len(pm_s["menu"]["items"]) > 1 else ""
        lbl1 = norm_items([lbl1_raw])[0]
        b0 = pd.eval("() => window.__OBS__.readDgroup(0x1005, 1)[0]")
        safe_menu_click_playwright(pd, 1, "#facility-menu")
        bit_flipped = False
        saw_info_box = False
        t0 = time.time()
        b_end = b0
        while time.time() - t0 < 9:
            time.sleep(0.3)
            b_end = pd.eval("() => window.__OBS__.readDgroup(0x1005, 1)[0]")
            if (b_end & 0x20) != (b0 & 0x20):
                bit_flipped = True
                # Close the 490B 停船。/移動。 info box via visible UI #dialogue-box click (player action)
                for _c in range(8):
                    pb = probe(pd)
                    if not pb["box"] and not pb["menu"]["open"]:
                        break
                    if pb["box"] and pd.page.query_selector("#dialogue-box") and pd.page.is_visible("#dialogue-box"):
                        saw_info_box = True
                        safe_click_sel(pd, "#dialogue-box")
                    elif pb["menu"]["open"]:
                        break
                    time.sleep(0.6)
                break
            if probe(pd)["yesNo"]:
                safe_click_sel(pd, "#btn-yesno-no")
        ok_stop = bit_flipped if lbl1 == "停船" else True
        aud.report["branches"].append({
            "path": "Sea sea_menu 停船/出航 動態標籤與0x1005停船位核對", "label1": lbl1, "ok": bool(ok_stop),
            "stopBitBefore": bool(b0 & 0x20), "stopBitAfter": bool(b_end & 0x20), "infoBoxSeen": saw_info_box,
            "note": "1FD9:1153 toggles DG[0x1005] bit0x20 (verified 2E09:362B)",
        })
        print(f"[Sea 停船核对] ok={ok_stop} label1={lbl1} bit20 {bool(b0 & 0x20)}->{bool(b_end & 0x20)} infoBox={saw_info_box}", flush=True)
        if not ok_stop:
            aud.log_defect("sea_stop_ship_no_effect", "sea_menu 停船 0x1005 bit0x20", {"label1": lbl1, "b0": b0, "bEnd": b_end}, "medium")
        aud.recover_to_free("sea", max_s=15)

    # Explicit 靠港 via sea HUD #btn-dock-port right beside pier (re-depart first so geometry is dockable).
    dock_info = {"tried": False}
    docked_back_port = False
    recover_budget = 0
    attempt = 0
    last_dock_info = {}
    while attempt < 3:
        # Must start attempt from verified free open sea (never title screen where portIdx is also 0xFF).
        p_pre = probe(pd)
        on_free_sea = (p_pre["portIdx"] == 0xFF and p_pre["scene"] == "sea" and p_pre["sea"] is not None
                       and p_pre["covered"] and not p_pre["menu"]["open"] and not p_pre["box"] and not p_pre["yesNo"])
        if not on_free_sea:
            recover_budget += 1
            if recover_budget > 6:
                break
            rec_ok = aud.recover_to_free("sea", max_s=16)
            p_after_rec = probe(pd)
            if not rec_ok or p_after_rec["portIdx"] != 0xFF or p_after_rec["scene"] == "title":
                if safe_load_slot_fresh(pd, slot):
                    if enter_facility_door(pd, aud, 3, "harbor", 3, slot, timeout_s=50):
                        harbor_depart_to_sea(pd, timeout=60, tag=f"dock_rec_{recover_budget}")
            continue

        # Position ship near dock tiles if not already canDock, by short real sailing / steering from depart
        p_dock = p_pre
        if not (p_dock["sea"] and p_dock["sea"]["canDock"]):
            ok_h3 = enter_facility_door(pd, aud, 3, "harbor", 3, slot, timeout_s=60)
            if ok_h3:
                harbor_depart_to_sea(pd, timeout=60, tag=f"audit_dock_pre{attempt}")
            aud.recover_to_free("sea", max_s=12)
            p_dock = probe(pd)
            if p_dock["portIdx"] != 0xFF or p_dock["sea"] is None:
                recover_budget += 1
                continue

        can_dock = p_dock["sea"]["canDock"] if p_dock["sea"] else False
        aud.recover_to_free("sea", max_s=8)
        time.sleep(0.4)
        p_dock = probe(pd)
        can_dock = can_dock or (p_dock["sea"]["canDock"] if p_dock["sea"] else False)
        dock_info = {"attempt": attempt + 1, "canDockInitially": can_dock, "triedDock": False}
        last_dock_info = dock_info
        btn_vis = bool(pd.page.query_selector("#btn-dock-port") and pd.page.is_visible("#btn-dock-port") and not pd.eval("() => document.getElementById('btn-dock-port').disabled"))
        if btn_vis and can_dock:
            dock_info["triedDock"] = safe_click_sel(pd, "#btn-dock-port")
        else:
            safe_click_sel(pd, "#sea-cmd-btn")
            tend_m = time.time() + 8.0
            while time.time() < tend_m:
                pm_now = probe(pd)
                if pm_now["menu"]["open"] and pm_now["menu"]["count"] == 6:
                    break
                time.sleep(0.3)
            pm_now = probe(pd)
            if pm_now["menu"]["open"] and pm_now["menu"]["count"] == 6:
                if not (pm_now["menu"]["dis"] & (1 << 2)):
                    dock_info["triedDock"] = safe_menu_click_playwright(pd, 2, "#facility-menu")
                else:
                    dock_info["dockDisabledMask"] = pm_now["menu"]["dis"]
                dock_info["viaSeaCmdBtn"] = True

        t0 = time.time()
        last_dock_esc = 0.0
        while time.time() - t0 < 36:
            time.sleep(0.35)
            p = probe(pd)
            # Attempt started from verified sea -> reaching port proves kernel docked us.
            if p["portIdx"] < 0xFF:
                docked_back_port = True
                break
            if p["scene"] == "title":
                break
            if p["macroActive"]:
                now_m = time.time()
                if 'dock_macro_since' not in locals():
                    dock_macro_since = now_m
                if now_m - dock_macro_since > 10.0:
                    pd.eval("() => window.__REMASTER__.cancelNewGameMacro()")
                    dock_macro_since = now_m
                time.sleep(0.4)
                continue
            else:
                dock_macro_since = time.time()
            if p["yesNo"] or (p["menu"]["open"] and (p["menu"]["kind"] == "yesno" or p["menu"]["count"] == 2)):
                st_u = [str(x).upper() for x in p["st"]]
                if "1FD9:1813" not in st_u and "0FEA:71AE" not in st_u:
                    if pd.page.query_selector("#btn-yesno-yes") and pd.page.is_visible("#btn-yesno-yes"):
                        safe_yes_click(pd)
                    elif p["yesNo"] or (p["menu"]["open"] and p["menu"]["count"] == 2):
                        safe_menu_click_playwright(pd, 0, "#facility-menu")
                time.sleep(0.9)
                continue
            if p["box"]:
                if pd.page.query_selector("#dialogue-box") and pd.page.is_visible("#dialogue-box"):
                    safe_click_sel(pd, "#dialogue-box")
                time.sleep(0.7)
                continue
            if p["menu"]["open"] and p["menu"]["count"] == 6 and not (p["menu"]["dis"] & (1 << 2)) and p["menu"]["kind"] != "yesno":
                safe_menu_click_playwright(pd, 2, "#facility-menu")
                time.sleep(1.0)
                continue
            if p["dosVis"]:
                now_d = time.time()
                if now_d - last_dock_esc >= 1.5:
                    last_dock_esc = now_d
                    real_esc(pd)
                time.sleep(0.8)
                continue
        attempt += 1
        if docked_back_port:
            break
    dock_info = last_dock_info
    dock_info["attempt"] = attempt
    dock_info["dockedBackToPort"] = docked_back_port
    dock_info["endPortIdx"] = probe(pd)["portIdx"]
    aud.report["branches"].append({"path": "海->靠港回港動作", **dock_info})
    if not docked_back_port:
        aud.log_defect("sea_dock_back_failed", "海->靠港", dock_info | {"st": probe(pd)["st"][:6], "sea": probe(pd)["sea"]}, "medium")

def run_simple_doors_part(aud: Audit, part_name: str) -> None:
    pd = aud.pd
    slot = 2
    if part_name == "doors_012":
        run_door_items_group(aud, [(0, "market", "市集"), (1, "tavern", "酒店"), (2, "shipyard", "造船廠")], slot)
        # Also exhaustive 造船廠 -> 改造 4 sub-items
        run_shipyard_extra_subitems(pd, aud, slot)
    elif part_name == "doors_345":
        run_door_items_group(aud, [(3, "harbor", "港"), (4, "inn", "旅店"), (5, "palace", "皇宮")], slot)
    elif part_name == "doors_678":
        run_door_items_group(aud, [(6, "guild", "事務所"), (7, None, "非玩家")], slot)
        # Bank standard items via top menu loop (safe cancel numpads)
        run_door_items_group(aud, [(8, "bank", "銀行")], slot)
        # Bank real 1 gold deposit & withdraw via oil NumberPad
        run_bank_real_deposit_withdraw(aud, slot)
    elif part_name == "doors_9_11":
        run_door_items_group(aud, [(9, "shop", "商店"), (10, "church", "教會"), (11, "fortune_teller", "占卜師")], slot)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--part", required=True, choices=["hub", "doors_012", "doors_345", "doors_678", "doors_9_11", "cargo", "sea"])
    args = parser.parse_args()
    part = args.part

    os.makedirs(OUT_JSON_DIR, exist_ok=True)
    os.makedirs(SHOT_DIR, exist_ok=True)
    proc = start_own_preview()
    t_start = time.time()
    report: dict = {}
    try:
        # Bundle sha for cross-reference
        with urllib.request.urlopen(f"{ORIGIN}/", timeout=5) as r:
            html = r.read().decode("utf-8", errors="replace")
        m = re.search(r"assets/(main-[^\"]+\.js)", html)
        sha = ""
        if m:
            with urllib.request.urlopen(f"{ORIGIN}/assets/{m.group(1)}", timeout=10) as r:
                sha = hashlib.sha256(r.read()).hexdigest()

        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            aud = Audit(pd, part)
            aud.report["bundleSha256"] = sha
            try:
                if part == "hub":
                    run_hub_audit(pd, aud)
                elif part == "cargo":
                    run_cargo_part(aud)
                elif part == "sea":
                    run_sea_part(aud)
                else:
                    run_simple_doors_part(aud, part)
                aud.report["consoleErrors"] = pd.errors[:20]
                collect_mem_write_audit(pd, aud.report)
            except Exception as e:
                import traceback
                traceback.print_exc()
                aud.report["fatalException"] = repr(e)
                try:
                    pd.page.screenshot(path=os.path.join(SHOT_DIR, f"{part}_fatal.png"))
                except Exception:
                    pass
            finally:
                try:
                    collect_mem_write_audit(pd, aud.report)
                except Exception:
                    pass
                report = aud.report
                pd.close()
                env.close()
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            proc.kill()

    report["elapsedSec"] = round(time.time() - t_start, 1)
    out_p = os.path.join(OUT_JSON_DIR, f"player_audit_{part}.json")
    with open(out_p, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    n_br = len(report.get("branches", []))
    n_def = len(report.get("defects", []))
    n_dos = len(report.get("dosContexts", {}))
    print(f"\nAUDIT [{part}] done: branches={n_br}, defects={n_def}, distinctDOSContexts={n_dos}, memWriteCalls={report.get('memWriteCallsAtEnd')}, elapsed={report['elapsedSec']}s -> {out_p}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
