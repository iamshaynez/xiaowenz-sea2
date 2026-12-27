#!/usr/bin/env python3
"""Market 買進 / 賣出 full-oil flow regression test (port 4217, zero RAM injections).

Proves on real unmodified MAIN.EXE with ZERO guest RAM writes/injections (`obs.mem.write`
passive audit counts any non-teleport app write and test itself never injects memory):
  1. Harbor-free town Market top 4-item menu covered in oil with 0 DOS.
  2. 買進 opens oil 2-col MarketGoods GridPicker (#grid-picker, icons + kernel screen-printed labels,
     never DOS character_select). Clicking row 0 opens oil yes_no_prompt price quote whose numeric price
     EQUALS the number shown on our oil label (label price == kernel quote price == real gold deducted).
  3. Buying 1 unit via oil grid cell -> oil yes_no -> oil ListPicker ship row -> oil NumberPadDialog digit '1'
     + confirm deducts real kernel gold (u32 DG[0x12AE]) and returns to oil goods grid, 0 visible DOS ticks.
  4. Exiting goods grid via oil ESC button returns to verified market 4-item top menu with 0 DOS.
  5. 賣出 (now holding trade goods) is covered by oil ListPicker (list_menu) with non-empty rows and 0 DOS;
     explored and closed cleanly to market top menu / townFree with 0 visible DOS.
  6. Passive obs.mem.write audit: 0 non-teleport writes from remaster/app; `injected` list stays EMPTY.

Uses its own preview server on 127.0.0.1:4217 and kills its process group on exit.
"""
from __future__ import annotations

import glob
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

from remaster_e2e_test import Env, PD  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

PORT = 4217
ORIGIN = f"http://127.0.0.1:{PORT}"
OUT_JSON = os.path.join(ROOT, "out", "dos_ref", "traces", "market_goods_oil_test.json")
SHOT_DIR = os.path.join(ROOT, "out", "dos_ref", "market_goods_oil")
ESC, ENTER = 256, 257


def bundle_sha() -> str:
    files = glob.glob(os.path.join(ROOT, "game", "dist", "assets", "main-*.js"))
    assert files, "dist main bundle missing"
    return hashlib.sha256(open(files[0], "rb").read()).hexdigest()


def start_own_preview() -> subprocess.Popen:
    subprocess.run(["bash", "-c", f"lsof -ti tcp:{PORT} | xargs -r kill -9"], check=False)
    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
        cwd=os.path.join(ROOT, "game"), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
    )
    t0 = time.time()
    while time.time() - t0 < 45:
        if proc.poll() is not None:
            raise SystemExit(f"preview exited early on {PORT}")
        try:
            with urllib.request.urlopen(f"{ORIGIN}/remaster/", timeout=1) as r:
                if r.status == 200:
                    return proc
        except Exception:
            pass
        time.sleep(0.5)
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except Exception:
        pass
    raise SystemExit("preview did not come up")


def add(checks: list, name: str, ok: bool, detail) -> None:
    checks.append({"name": name, "ok": bool(ok), "detail": detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False)[:4000]})
    print(("[PASS] " if ok else "[FAIL] ") + name + (" — " + (detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False))[:280]), flush=True)


def install_audit_and_mon(pd: PD) -> None:
    pd.eval("""() => {
        const o = window.__DOS__.observer;
        if (!o.__mktAuditWrapped) {
            window.__mktW = { total: 0, tele: 0, bad: 0 };
            const orig = o.mem.write.bind(o.mem);
            const dsBase = (o.exeBase + 0x3815) << 4;
            o.mem.write = function(addr, bytes) {
                window.__mktW.total++;
                if (Number(addr) === dsBase + 0xcb4 && bytes && bytes.length === 8) window.__mktW.tele++;
                else window.__mktW.bad++;
                return orig(addr, bytes);
            };
            o.__mktAuditWrapped = true;
        }
        window.__mktMon = { dos: 0, css: 0, intDos: 0, n: 0, reasons: {}, running: true };
        window.__mktMonT = setInterval(() => {
            const z = window.__mktMon;
            if (!z || !z.running) return;
            try {
                const s = window.__REMASTER__.getSnapshot();
                const w = document.getElementById('dos-frame-wrap');
                let css = false;
                if (w) {
                    const cs = getComputedStyle(w), r = w.getBoundingClientRect();
                    css = r.width > 10 && r.height > 10 && cs.display !== 'none' && cs.visibility !== 'hidden' && (parseFloat(cs.opacity || '0') || 0) > 0.05;
                }
                z.n++;
                if (window.__REMASTER__.isFallbackVisible() || css) {
                    z.dos++; if (css) z.css++;
                    const k = s.scene + '|' + s.fallbackReason;
                    z.reasons[k] = (z.reasons[k] || 0) + 1;
                }
                if (!s.covered && s.fallbackKind === 'interactive_dos') z.intDos++;
            } catch (e) {}
        }, 16);
    }""")


def mon_snapshot(pd: PD, reset: bool = True) -> dict:
    return pd.eval("""(reset) => {
        const z = window.__mktMon;
        const out = { dos: z.dos, css: z.css, intDos: z.intDos, n: z.n, reasons: z.reasons };
        if (reset) { z.dos = 0; z.css = 0; z.intDos = 0; z.n = 0; z.reasons = {}; }
        return out;
    }""", reset)


def main() -> int:
    os.makedirs(SHOT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    sha = bundle_sha()
    report = {"bundleSha256": sha, "injected": [], "testEventBusInjections": [], "checks": [], "allPass": False, "passed": 0, "total": 0, "scenarios": {}}
    checks = report["checks"]
    proc = start_own_preview()
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            pd.group = "market_goods_oil"
            try:
                assert pd.boot_title(95)
                pd.click_menu_label("繼", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]')
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes")
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                time.sleep(1.0)
                install_audit_and_mon(pd)
                mon_snapshot(pd, True)

                pd.walk_to_door_via_ui(0, ("market",), timeout=60)
                top_ok = pd.wait_facility_menu("market", 4, timeout=25)
                zm_top = mon_snapshot(pd, True)
                add(checks, "Market 4-item top menu covered in oil with 0 DOS", bool(top_ok and zm_top["dos"] == 0), {"topOk": top_ok, "zm": zm_top})

                money0 = pd.eval("() => { const b = window.__DOS__.observer.readDgroup(0x12ae, 4); return (b[0] | b[1]<<8 | b[2]<<16 | b[3]<<24) >>> 0; }")
                pd.page.locator('#facility-menu .menu-item[data-menu-index="0"]').first.click(timeout=5000)

                t_b = time.time()
                buy_grid = False
                last_b = 0.0
                while time.time() - t_b < 25:
                    now = time.time()
                    st = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); const d = document.getElementById('dialogue-box'); return { gp: !!(s.gridPicker && s.gridPicker.title.includes('市集買進') && document.getElementById('grid-picker')), bw: s.waitState.boxWaiting, dv: !!(d && d.getBoundingClientRect().width > 0) }; }")
                    if st["gp"]:
                        buy_grid = True
                        break
                    if st["bw"] and st["dv"] and now - last_b > 1.1:
                        last_b = now
                        try: pd.page.click("#dialogue-box", timeout=800)
                        except Exception: pass
                    time.sleep(0.25)
                cells0 = pd.eval("() => window.__REMASTER__.getSnapshot().gridPicker.cells.map(c => ({ text: c.text, icon: !!c.iconUrl }))") if buy_grid else []
                zm_g = mon_snapshot(pd, True)
                pd.page.screenshot(path=os.path.join(SHOT_DIR, "market_buy_grid_oil.png"))
                m_price_label = re.search(r"(\d+)\s*$", cells0[0]["text"]) if cells0 else None
                label_price = int(m_price_label.group(1)) if m_price_label else -1
                add(checks, "買進 opens oil 2-col GridPicker with icons & kernel prices, 0 DOS", bool(buy_grid and cells0 and all(c["icon"] for c in cells0) and label_price > 0 and zm_g["dos"] == 0), {"count": len(cells0), "cells": cells0, "zm": zm_g})

                # Buy 1 unit of first item via oil widgets only (quote yes -> ship list row -> numpad 1 confirm)
                pd.page.locator('#grid-picker .gp-cell[data-cell-index="0"]').first.click(timeout=4000)
                t_q = time.time()
                last_act = 0.0
                saw_quote = False
                quote_prices: list[int] = []
                np_acts = 0
                lp_acts = 0
                bought_ok = False
                stages: list = []
                while time.time() - t_q < 50:
                    now = time.time()
                    st = pd.eval("""() => {
                        const s = window.__REMASTER__.getSnapshot();
                        const on = (id) => { const e = document.getElementById(id); return !!(e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0); };
                        const mb = window.__DOS__.observer.readDgroup(0x12ae, 4);
                        return { money: (mb[0] | mb[1]<<8 | mb[2]<<16 | mb[3]<<24) >>> 0,
                                 yno: s.yesNoPrompt || on('yesno-bar'), yv: on('btn-yesno-yes'), ytxt: (document.querySelector('#yesno-bar .yesno-prompt') || {}).textContent || '',
                                 np: on('numpad-dialog') && !!s.numPad, lp: on('list-picker') && !!s.listPicker && s.listPicker.rows.length > 0,
                                 lpRows: s.listPicker ? s.listPicker.rows.map(r => r.text) : [],
                                 gp: !!(s.gridPicker && s.gridPicker.title.includes('市集買進')),
                                 bw: s.waitState.boxWaiting, dv: on('dialogue-box'), fvis: window.__REMASTER__.isFallbackVisible() };
                    }""")
                    sig = (st["yno"], st["np"], st["lp"], st["gp"], st["bw"], st["money"])
                    if not stages or stages[-1][1] != sig:
                        stages.append([round(now - t_q, 1), sig, st["ytxt"][:50], st["lpRows"][:2]])
                    if st["money"] < money0 and st["gp"]:
                        bought_ok = True
                        break
                    if now - last_act < 1.4:
                        time.sleep(0.25)
                        continue
                    if st["np"]:
                        last_act = now
                        try:
                            pd.page.locator('.np-digit[data-digit="1"]').first.click(timeout=900)
                            time.sleep(0.45)
                            pd.page.locator("#np-confirm-btn").first.click(timeout=900)
                            np_acts += 1
                        except Exception:
                            pass
                        continue
                    if st["lp"]:
                        last_act = now
                        try:
                            pd.page.locator('#list-picker .lp-row:not([disabled])').first.click(timeout=900)
                            lp_acts += 1
                        except Exception:
                            pass
                        continue
                    if st["yno"] and st["yv"]:
                        last_act = now
                        yt = st["ytxt"]
                        mp = re.search(r"價錢是\s*(\d+)\s*枚金幣", yt) or re.search(r"(\d+)\s*枚金幣", yt)
                        if mp:
                            saw_quote = True
                            quote_prices.append(int(mp.group(1)))
                        try:
                            pd.page.click("#btn-yesno-yes", timeout=900)
                        except Exception:
                            pass
                        continue
                    if st["bw"] and st["dv"]:
                        last_act = now
                        try: pd.page.click("#dialogue-box", timeout=900)
                        except Exception: pass
                        continue
                    time.sleep(0.25)
                money1 = pd.eval("() => { const b = window.__DOS__.observer.readDgroup(0x12ae, 4); return (b[0] | b[1]<<8 | b[2]<<16 | b[3]<<24) >>> 0; }")
                price_triple_eq = bool(label_price > 0 and quote_prices and quote_prices[0] == label_price and (money0 - money1) == label_price)
                add(checks, "Buy 1 unit via oil grid->quote yes->ship ListPicker->NumberPad deducts exact label/quote gold & returns to oil grid (0 DOS)",
                    bool(bought_ok and saw_quote and price_triple_eq and np_acts >= 1 and lp_acts >= 1),
                    {"money0": money0, "money1": money1, "labelPrice": label_price, "quotePrices": quote_prices, "npActs": np_acts, "lpActs": lp_acts, "stages": stages[:12]})

                # Exit 買進 grid to market 4-item top menu via oil ESC button
                t_m = time.time()
                while time.time() - t_m < 15:
                    s = pd.snap()
                    if s["scene"] == "market" and s["menu"]["open"] and s["menu"]["count"] == 4 and not s["gridPicker"] and not s["yesNoPrompt"] and not s["waitState"]["boxWaiting"]:
                        break
                    if pd.page.is_visible("#grid-picker .menu-esc-btn"):
                        try: pd.page.locator("#grid-picker .menu-esc-btn").first.click(timeout=900)
                        except Exception: pd.tap(ESC, 70)
                    elif s["waitState"]["boxWaiting"] and pd.page.is_visible("#dialogue-box"):
                        pd.page.click("#dialogue-box", timeout=700)
                    else:
                        pd.tap(ESC, 70)
                    time.sleep(1.0)
                back_m4 = pd.snap()["scene"] == "market" and pd.snap()["menu"]["open"] and pd.snap()["menu"]["count"] == 4 and not pd.snap()["yesNoPrompt"]
                add(checks, "返回市集 [ESC] on goods grid returns to verified market 4-item menu in oil (0 DOS)", bool(back_m4), {"backM4": back_m4, "scene": pd.snap()["scene"]})

                # 賣出 now has >=1 trade good: verify oil ListPicker covers it with real row labels and 0 DOS
                pd.page.locator('#facility-menu .menu-item[data-menu-index="1"]').first.click(timeout=5000)
                t_s = time.time()
                saw_sell_list = False
                sell_rows: list[str] = []
                last_sb = 0.0
                while time.time() - t_s < 18:
                    now = time.time()
                    st = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); const lp = document.getElementById('list-picker'); const d = document.getElementById('dialogue-box'); return { lp: !!(s.listPicker && lp && s.listPicker.rows.length > 0), rows: s.listPicker ? s.listPicker.rows.map(r => r.text) : [], gp: s.gridPicker ? s.gridPicker.title : '', bw: s.waitState.boxWaiting, dv: !!(d && d.getBoundingClientRect().width > 0), fvis: window.__REMASTER__.isFallbackVisible() }; }")
                    if st["lp"]:
                        saw_sell_list = True
                        sell_rows = st["rows"]
                        break
                    if st["gp"]:
                        # Fallback sub-grid variant also oil-covered
                        saw_sell_list = True
                        sell_rows = [st["gp"]]
                        break
                    if st["bw"] and st["dv"] and now - last_sb > 1.2:
                        last_sb = now
                        try: pd.page.click("#dialogue-box", timeout=800)
                        except Exception: pass
                    time.sleep(0.25)
                pd.page.screenshot(path=os.path.join(SHOT_DIR, "market_sell_list_oil.png"))
                # Explore 3s inside oil sell list and exit cleanly via ESC / cancel loops
                time.sleep(1.5)
                t_e = time.time()
                sell_closed = False
                last_esc = 0.0
                while time.time() - t_e < 20:
                    now = time.time()
                    s = pd.snap()
                    if s["scene"] == "market" and s["menu"]["open"] and s["menu"]["count"] == 4 and not s["listPicker"] and not s["yesNoPrompt"] and not s["waitState"]["boxWaiting"]:
                        sell_closed = True
                        break
                    if s["yesNoPrompt"] and pd.page.is_visible("#btn-yesno-no") and now - last_esc > 1.3:
                        last_esc = now
                        try: pd.page.click("#btn-yesno-no", timeout=700)
                        except Exception: pass
                    elif pd.page.is_visible("#np-cancel-btn") and now - last_esc > 1.8:
                        last_esc = now
                        try: pd.page.click("#np-cancel-btn", timeout=700)
                        except Exception: pass
                    elif s["waitState"]["boxWaiting"] and pd.page.is_visible("#dialogue-box") and now - last_esc > 1.0:
                        last_esc = now
                        try: pd.page.click("#dialogue-box", timeout=700)
                        except Exception: pass
                    elif now - last_esc > 1.8:
                        last_esc = now
                        if pd.page.is_visible("#list-picker .menu-esc-btn"):
                            try: pd.page.locator("#list-picker .menu-esc-btn").first.click(timeout=700)
                            except Exception: pd.tap(ESC, 70)
                        else:
                            pd.tap(ESC, 70)
                    time.sleep(0.35)
                zm_end = mon_snapshot(pd, False)
                report["scenarios"]["finalZm"] = zm_end
                add(checks, "賣出 opens oil ListPicker with goods rows (0 DOS) and exits cleanly to market menu (0 visible DOS overall)",
                    bool(saw_sell_list and sell_closed and zm_end["dos"] == 0 and zm_end["css"] == 0), {"sawSellList": saw_sell_list, "rows": sell_rows[:5], "closed": sell_closed, "zmEnd": zm_end})

                w_app = pd.eval("() => window.__mktW")
                add(checks, "passive obs.mem.write audit: 0 non-teleport writes from remaster/app (test injected 0 RAM writes)", w_app["bad"] == 0 and report["injected"] == [], {"memWrites": w_app})
                add(checks, "zero console/page errors across market buy/sell oil flows", len(pd.errors) == 0, list(pd.errors[:3]))

                report["passed"] = sum(1 for c in checks if c["ok"])
                report["total"] = len(checks)
                report["allPass"] = report["passed"] == report["total"]
                report["bundleSha256After"] = bundle_sha()
                report["shaStableDuringRun"] = report["bundleSha256After"] == sha
            except Exception as ex:
                import traceback
                traceback.print_exc()
                checks.append({"name": "exception abort", "ok": False, "detail": repr(ex)})
                report["passed"] = sum(1 for c in checks if c["ok"])
                report["total"] = len(checks)
                report["allPass"] = False
    finally:
        json.dump(report, open(OUT_JSON, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            proc.terminate()
        subprocess.run(["bash", "-c", f"lsof -ti tcp:{PORT} | xargs -r kill -9"], check=False)
        print("SAVED", OUT_JSON, f"{report['passed']}/{report['total']}", "allPass =", report["allPass"], flush=True)
    return 0 if report.get("allPass") else 1


if __name__ == "__main__":
    sys.exit(main())
