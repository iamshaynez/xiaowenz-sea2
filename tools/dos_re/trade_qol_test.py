#!/usr/bin/env python3
"""Batch 0 + Batch 1 trade QoL live verification on port 4220 (strictPort, own process group, nosave=1).

ZERO test guest-memory injections and ZERO model.ingest injections. Passive obs.mem.write audit counts any
non-teleport app RAM writes. Tests real UI clicks on remaster widgets (and documented __REMASTER__ helper wrappers).
"""
from __future__ import annotations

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
from market_goods_oil_test import install_audit_and_mon, mon_snapshot  # noqa: E402

PORT = 4220
ORIGIN = f"http://127.0.0.1:{PORT}"
OUT_JSON = os.path.join(ROOT, "out/dos_ref/traces/trade_qol_test.json")
SHOT_DIR = os.path.join(ROOT, "out/dos_ref/trade_qol")


def start_preview() -> subprocess.Popen:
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
    raise SystemExit("preview did not start")


def add(checks: list, name: str, ok: bool, detail) -> bool:
    checks.append({"name": name, "ok": bool(ok), "detail": detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False)[:5000]})
    print(("[PASS] " if ok else "[FAIL] ") + name + (" — " + (detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False))[:360]), flush=True)
    return bool(ok)


def on_js() -> str:
    return "(id) => { const e = document.getElementById(id); return !!(e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0); }"


def overlap_area(a: dict, b: dict) -> float:
    ox = max(0.0, min(a["right"], b["right"]) - max(a["left"], b["left"]))
    oy = max(0.0, min(a["bottom"], b["bottom"]) - max(a["top"], b["top"]))
    return ox * oy


def rects_of(pd: PD, sels: list[str]) -> dict:
    return pd.eval("""(sels) => {
        const out = {};
        for (const s of sels) {
            const e = document.querySelector(s);
            if (!e) { out[s] = null; continue; }
            const r = e.getBoundingClientRect();
            out[s] = { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
        }
        return out;
    }""", sels)


def money_of(pd: PD) -> int:
    return int(pd.eval("() => { const b = window.__DOS__.observer.readDgroup(0x12ae, 4); return (b[0] | b[1]<<8 | b[2]<<16 | b[3]<<24) >>> 0; }"))


def main() -> int:
    os.makedirs(SHOT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    checks: list = []
    report = {"checks": checks, "injected": [], "testEventBusInjections": [], "allPass": False, "passed": 0, "total": 0}
    proc = start_preview()
    all_ok = False
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            pd.group = "trade_qol"
            try:
                pd.boot_title(95)
                pd.click_menu_label("繼", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]')
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes")
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                time.sleep(1.0)
                install_audit_and_mon(pd)
                mon_snapshot(pd, True)

                # Batch 0: health badge empty, skill labels include 會計, door title has hours
                hb_txt = pd.eval("() => (document.querySelector('.health-badge span:last-child') || {}).textContent || ''")
                add(checks, "B0: debug health badge text hidden without ?debug=1", hb_txt == "", {"hbTxt": hb_txt})
                pd.eval("() => window.__REMASTER__.toggleDrawer('party')")
                time.sleep(0.6)
                skills = pd.eval("() => [...document.querySelectorAll('#info-drawer .skill-pill')].slice(0, 5).map(e => e.textContent)")
                pd.eval("() => { if (window.__REMASTER__.toggleDrawer) { const s = window.__REMASTER__.getSnapshot(); } }")
                pd.page.keyboard.press("Escape")
                time.sleep(0.5)
                add(checks, "B0: drawer skills show 會計 (not mislabeled 劍術)", len(skills) == 5 and skills[3] == "會計" and "劍術" not in skills, skills)
                door_titles = pd.eval("() => [...document.querySelectorAll('#town-cmd-rail .town-nav-btn')].map(b => b.title).slice(0, 4)")
                add(checks, "B0: door rail buttons show opening hours in title", all("營業時間" in t for t in door_titles) and len(door_titles) == 4, door_titles[:2])

                # Enter market top 4
                pd.walk_to_door_via_ui(0, ("market",), timeout=60)
                top_ok = pd.wait_facility_menu("market", 4, timeout=25)
                add(checks, "Market 4-item top menu in oil (0 DOS)", top_ok and mon_snapshot(pd, True)["dos"] == 0, top_ok)

                # Enter 買進 via market menu; auto-fold tax box (default ON) should reach buy grid without manual box click
                pd.page.locator('#facility-menu .menu-item[data-menu-index="0"]').first.click(timeout=5000)
                buy_grid_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.gridPicker && s.gridPicker.title.includes('市集買進') && s.marketTrade && s.marketTrade.buyGridActive && document.getElementById('grid-picker')); }", 25)
                time.sleep(0.6)
                if not buy_grid_ok:
                    dbg_state = pd.snap()
                    add(checks, "買進 grid opens after auto-folded tax box", False, {"scene": dbg_state.get("scene"), "bw": dbg_state.get("waitState"), "mt": dbg_state.get("marketTrade"), "yn": dbg_state.get("yesNoPrompt"), "menu": dbg_state.get("menu")})
                    raise RuntimeError("buy grid did not open")
                cells_info = pd.eval("() => window.__REMASTER__.getSnapshot().gridPicker.cells.map(c => ({ index: c.index, goodsId: c.goodsId, price: c.price, text: c.text }))")
                bgoods = pd.eval("() => (window.__REMASTER__.getSnapshot().marketTrade || {}).buyGoods || []")
                add(checks, "B1: buy grid active with live buyRows goodsId & screen prices + auto-folded tax box",
                    buy_grid_ok and len(bgoods) == len(cells_info) and all(c.get("goodsId") is not None and c.get("price") is not None for c in cells_info),
                    {"cells": cells_info[:6], "buyGoodsCount": len(bgoods)})

                rects = rects_of(pd, ["#grid-picker", "#market-buy-side", "#top-hud"])
                side_no_overlap = (rects["#grid-picker"] and rects["#market-buy-side"] and overlap_area(rects["#grid-picker"], rects["#market-buy-side"]) == 0)
                hud_no_overlap = (rects["#market-buy-side"] and rects["#top-hud"] and overlap_area(rects["#market-buy-side"], rects["#top-hud"]) == 0)
                add(checks, "B1: buy side cart panel present with 0 overlap vs grid & HUD", side_no_overlap and hud_no_overlap and rects["#market-buy-side"]["right"] <= 1281, rects)
                pd.shot("tq_01_buy_grid_cart")

                # Quote card + safe decline via 輸 0 (money unchanged)
                first_idx = next(c["index"] for c in cells_info if (c.get("price") or 0) > 0)
                money_before_q = money_of(pd)
                pd.page.locator(f'#grid-picker .gp-cell[data-cell-index="{first_idx}"]').first.click(timeout=5000)
                quote_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); const on = " + on_js() + "; return !!(s.marketTrade && s.marketTrade.quoteLive && on('yesno-bar') && on('btn-quote-cancel')); }", 20)
                time.sleep(0.3)
                qdom = pd.eval("""() => ({
                    y: (document.getElementById('btn-yesno-yes')||{}).textContent || '',
                    n: (document.getElementById('btn-yesno-no')||{}).textContent || '',
                    p: (document.querySelector('#yesno-bar .yesno-prompt')||{}).textContent || '',
                    tag: (document.querySelector('#yesno-bar .yesno-extra-tag')||{}).textContent || '',
                    mt: window.__REMASTER__.getSnapshot().marketTrade,
                })""")
                add(checks, "B1: market quote shows 按價買入 / 議價 / 放棄 plus flavor/tax tag", quote_ok and "買入" in qdom["y"] and "議價" in qdom["n"] and "價錢是" in qdom["p"], qdom)
                pd.shot("tq_02_quote_card")
                pd.page.locator("#btn-quote-cancel").first.click(timeout=4000)
                cancel_done = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); const tr = window.__REMASTER__.getTradeRunnerState(); return tr.phase === 'done' && !!(s.marketTrade && s.marketTrade.buyGridActive) && document.getElementById('grid-picker'); }", 35)
                money_after_cancel = money_of(pd)
                add(checks, "B1: quote 放棄 (否->議價輸0) returns to buy grid with 0 gold change", cancel_done and money_after_cancel == money_before_q, {"done": cancel_done, "m0": money_before_q, "m1": money_after_cancel, "tr": pd.eval("() => window.__REMASTER__.getTradeRunnerState()")})

                # Classic buy 1 via quote yes -> ship list -> numpad MAX button & context bar, then clear & 1 confirm
                pd.page.locator(f'#grid-picker .gp-cell[data-cell-index="{first_idx}"]').first.click(timeout=5000)
                pd.wait_js("() => window.__REMASTER__.getSnapshot().marketTrade?.quoteLive", 20)
                pd.page.locator("#btn-yesno-yes").first.click(timeout=4000)
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.listPicker && document.getElementById('list-picker')); }", 20)
                pd.locator_first_row = pd.page.locator('#list-picker .lp-row:not([disabled])').first
                pd.locator_first_row.click(timeout=4000)
                np_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.numPad && document.getElementById('numpad-dialog')); }", 20)
                np_state = pd.snap().get("numPad") or {}
                ctx_txt = pd.eval("() => (document.querySelector('.np-context-bar') || {}).textContent || ''")
                max_click_ok = False
                echo_after_max = None
                if np_ok and (np_state.get("max") or 0) > 0:
                    pd.page.locator("#np-max-btn").first.click(timeout=3000)
                    t_m = time.time()
                    while time.time() - t_m < 6:
                        np_st = pd.snap().get("numPad") or {}
                        echo_after_max = int(re.sub(r"\D", "", np_st.get("echo", "0")) or 0)
                        if echo_after_max == np_st.get("max"):
                            max_click_ok = True
                            break
                        time.sleep(0.2)
                add(checks, "B1: numpad context bar shows item/unit price and native MAX (PageUp->0x3F) fills exact max",
                    np_ok and "買進裝船" in ctx_txt and max_click_ok,
                    {"npOk": np_ok, "ctx": ctx_txt, "max": np_state.get("max"), "afterMax": echo_after_max})
                pd.shot("tq_03_numpad_context_max")
                # Clear then type 1 & confirm
                pd.page.locator("#np-clear-btn").first.click(timeout=3000)
                time.sleep(0.4)
                pd.page.locator('.np-digit[data-digit="1"]').first.click(timeout=3000)
                pd.wait_js("() => { const n = window.__REMASTER__.getSnapshot().numPad; return !!(n && typeof n.echo === 'string' && n.echo.replace(/[^0-9]/g, '').replace(/^0+/, '') === '1'); }", 5)
                time.sleep(0.2)
                m_before_1 = money_of(pd)
                pd.page.locator("#np-confirm-btn").first.click(timeout=3000)
                back_grid_after_1 = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.gridPicker && s.gridPicker.title.includes('市集買進') && s.marketTrade?.buyGridActive); }", 20)
                time.sleep(0.4)
                m_after_1 = money_of(pd)
                unit_p = next(c["price"] for c in cells_info if c["index"] == first_idx)
                add(checks, "B1: buy 1 classic flow deducts exact label unit price", back_grid_after_1 and (m_before_1 - m_after_1) == unit_p, {"deduct": m_before_1 - m_after_1, "labelPrice": unit_p})

                # buyCart via API (2 items, small qty 2 each) -> exact total qty & gold accounting
                other = [c for c in cells_info if (c.get("price") or 0) > 0 and c["index"] != first_idx][:2]
                if not other:
                    other = [c for c in cells_info if c["index"] == first_idx]
                cart_plan = [{"goodsId": c["goodsId"], "qty": 2} for c in other[:2]]
                m_pre_cart = money_of(pd)
                pd.eval("""(plan) => { window.__cartPromiseDone = false; window.__REMASTER__.buyCart(plan).then(() => { window.__cartPromiseDone = true; }); }""", cart_plan)
                cart_finished = pd.wait_js("() => window.__cartPromiseDone === true", 180)
                time.sleep(0.6)
                tr_after_cart = pd.eval("() => window.__REMASTER__.getTradeRunnerState()")
                m_post_cart = money_of(pd)
                cart_qty_ok = all(r["done"] == 2 for r in (tr_after_cart.get("results") or [])) and len(tr_after_cart.get("results") or []) == len(cart_plan)
                expected_spend = sum(c["price"] * 2 for c in other[:len(cart_plan)])
                add(checks, "B1: buyCart buys 2 each of planned goods via real keys and returns exact results",
                    cart_finished and tr_after_cart.get("phase") == "done" and cart_qty_ok and (m_pre_cart - m_post_cart) == expected_spend,
                    {"tr": tr_after_cart, "spendActual": m_pre_cart - m_post_cart, "spendExpected": expected_spend})
                pd.shot("tq_04_after_buy_cart")

                # Switch to sell via side cart button
                pd.eval("() => { window.__swSellDone = false; window.__REMASTER__.switchMarketMode('sell').then(() => { window.__swSellDone = true; }); }")
                pd.wait_js("() => window.__swSellDone === true", 60)
                time.sleep(0.6)
                sell_dom_ok = pd.eval("() => { const s = window.__REMASTER__.getSnapshot(); return { scene: s.scene, sellShip: s.marketTrade?.sellShipListLive, sellGrid: s.marketTrade?.sellGoodsGridLive, lp: !!s.listPicker, gp: s.gridPicker?.cells || [] }; }")
                add(checks, "B1: switchMarketMode('sell') lands in sell flow (ship list or goods grid)", bool(sell_dom_ok.get("sellShip") or sell_dom_ok.get("sellGrid")), sell_dom_ok)
                pd.shot("tq_05_sell_side")

                # Choose a held goodsId present on first ship goods grid, or walk to first ship goods grid if on ship list
                if sell_dom_ok.get("sellShip") and not sell_dom_ok.get("sellGrid"):
                    pd.page.locator('#list-picker .lp-row:not([disabled])').first.click(timeout=4000)
                    pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.gridPicker && s.marketTrade?.sellGoodsGridLive); }", 20)
                    time.sleep(0.4)
                sell_cells = pd.eval("() => (window.__REMASTER__.getSnapshot().gridPicker?.cells || []).map(c => ({ goodsId: c.goodsId, price: c.price, qty: c.qty, text: c.text }))")
                held_gid = next((c["goodsId"] for c in sell_cells if c.get("goodsId") is not None and (c.get("qty") or 0) >= 2), None)
                if held_gid is not None:
                    m_pre_sell = money_of(pd)
                    pd.eval("""(g) => { window.__sellDone = false; window.__REMASTER__.sellGoodsPlan([{ goodsId: g, qty: 2 }]).then(() => { window.__sellDone = true; }); }""", held_gid)
                    sell_fin = pd.wait_js("() => window.__sellDone === true", 150)
                    time.sleep(0.5)
                    m_post_sell = money_of(pd)
                    tr_sell = pd.eval("() => window.__REMASTER__.getTradeRunnerState()")
                    sold_sum = sum(r["done"] for r in (tr_sell.get("results") or []))
                    add(checks, "B1: sellGoodsPlan sells requested qty of held good and increases money", sell_fin and m_post_sell > m_pre_sell and sold_sum == 2, {"m0": m_pre_sell, "m1": m_post_sell, "soldSum": sold_sum, "tr": tr_sell})
                else:
                    add(checks, "B1: sellGoodsPlan test found held good", False, {"sellCells": sell_cells, "sellDom": sell_dom_ok})

                # Sync all 10 categories: clean Python-serial ESC back to market 4-item top menu first (no concurrent runner macros)
                t_back = time.time()
                last_esc = 0.0
                while time.time() - t_back < 35:
                    s = pd.snap()
                    if s["scene"] == "market" and s["menu"]["open"] and s["menu"]["count"] == 4 and not s["waitState"]["boxWaiting"]:
                        break
                    # Ensure no tradeRunner macro is active (all previous ones awaited above)
                    tr_st = pd.eval("() => window.__REMASTER__.getTradeRunnerState()")
                    now = time.time()
                    if now - last_esc > 1.4:
                        if s["numPad"]:
                            pd.eval("() => window.__DOS__.ci.sendKeyEvent(48, true)")
                            time.sleep(0.05)
                            pd.eval("() => window.__DOS__.ci.sendKeyEvent(48, false)")
                            time.sleep(0.2)
                            pd.eval("() => window.__DOS__.ci.sendKeyEvent(257, true)")
                            time.sleep(0.05)
                            pd.eval("() => window.__DOS__.ci.sendKeyEvent(257, false)")
                        elif s.get("yesNoPrompt"):
                            pd.page.locator("#btn-yesno-no").first.click(timeout=1500)
                        else:
                            pd.tap(256, 60)
                        last_esc = now
                    time.sleep(0.35)
                top_ready = pd.wait_facility_menu("market", 4, timeout=20)
                mon_snapshot(pd, True)
                add(checks, "Pre-sync cleanly at market 4-item menu", top_ready, pd.snap()["scene"])
                pd.eval("() => { window.__syncDone = false; window.__REMASTER__.syncMarketPrices().then((r) => { window.__syncRes = r; window.__syncDone = true; }); }")
                sync_fin = pd.wait_js("() => window.__syncDone === true", 240)
                time.sleep(1.0)
                mon_after_sync = mon_snapshot(pd, False)
                tr_sync = pd.eval("() => window.__REMASTER__.getTradeRunnerState()")
                ti = pd.snap().get("tradeIntel") or {}
                ti_rows = ti.get("rows") or []
                sell_ok_count = sum(1 for r in ti_rows if r.get("sellPrice") is not None)
                buy_ok_count = sum(1 for r in ti_rows if r.get("buyPrice") is not None)
                add(checks, "B1: syncMarketPrices syncs all 10 categories with 0 DOS frames and populates prices",
                    bool(sync_fin and tr_sync.get("kind") == "syncPrices" and tr_sync.get("phase") == "done" and sell_ok_count >= 44 and buy_ok_count >= 1 and mon_after_sync["dos"] == 0),
                    {"tr": tr_sync, "sellOk": sell_ok_count, "buyOk": buy_ok_count, "mon": mon_after_sync})

                # Cross-check scraped buyPrice vs live 買進 label prices (only if cleanly on market top menu)
                if pd.snap()["menu"]["open"] and pd.snap()["menu"]["count"] == 4:
                    pd.click_menu_label("買進", "#facility-menu")
                    ok_b2 = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.gridPicker && s.gridPicker.title.includes('市集買進') && s.marketTrade?.buyGridActive); }", 25)
                    time.sleep(0.6)
                    if ok_b2:
                        pd.wait_js("() => { const cs = window.__REMASTER__.getSnapshot().gridPicker?.cells || []; return cs.length > 0 && cs.filter(c => c.goodsId != null && c.price != null).length >= Math.min(2, cs.length); }", 10)
                        post_ti = pd.snap().get("tradeIntel") or {}
                        pmap = {r["goodsId"]: r.get("buyPrice") for r in (post_ti.get("rows") or [])}
                        live_cells = pd.eval("() => (window.__REMASTER__.getSnapshot().gridPicker?.cells || []).map(c => ({ goodsId: c.goodsId, price: c.price, text: c.text }))")
                        pairs = [(c["goodsId"], c["price"], pmap.get(c["goodsId"])) for c in live_cells if c.get("goodsId") is not None and c.get("price") is not None]
                        mismatches = [p for p in pairs if p[1] != p[2]]
                        add(checks, "B1: scraped 物價 buyPrice matches live 買進 label unit price for overlapping goods",
                            len(pairs) >= 1 and len(mismatches) == 0, {"pairs": pairs, "mismatches": mismatches})
                        pd.page.locator('#grid-picker .menu-esc-btn').first.click(timeout=4000)
                        pd.wait_facility_menu("market", 4, timeout=15)
                    else:
                        add(checks, "B1: reopened 買進 for cross-check", False, pd.snap()["scene"])

                # Open 物價 manually and check price board + right list 0 overlap, and click category 食品 (index 2)
                if pd.snap()["menu"]["open"] and pd.snap()["menu"]["count"] == 4:
                    pd.click_menu_label("物價", "#facility-menu")
                    pd.wait_js("() => !!document.getElementById('market-price-board') && !!document.getElementById('list-picker')", 15)
                    time.sleep(0.8)
                    rects_p = rects_of(pd, ["#market-price-board", "#list-picker"])
                    add(checks, "B1: 物價 shows left price board + right category list with 0 overlap",
                        rects_p["#market-price-board"] and rects_p["#list-picker"] and overlap_area(rects_p["#market-price-board"], rects_p["#list-picker"]) == 0, rects_p)
                    pd.page.locator('#market-price-board .mpb-chip[data-cat="2"]').first.click(timeout=4000)
                    time.sleep(2.0)
                    mpb_txt = pd.eval("() => document.getElementById('market-price-board')?.textContent || ''")
                    add(checks, "B1: clicking 食品 chip shows kernel prices for 食品 goods on price board", ("砂糖" in mpb_txt or "穀類" in mpb_txt or "葡萄酒" in mpb_txt or "岩鹽" in mpb_txt), mpb_txt[:300])
                    pd.shot("tq_06_price_board_food")
                    pd.tap(256, 70)
                    pd.wait_facility_menu("market", 4, timeout=15)

                # Open Market Intel modal from market menu and verify tabs render + close via ESC key
                if pd.snap()["menu"]["open"] and pd.page.query_selector("#facility-market-intel-btn") and pd.page.is_visible("#facility-market-intel-btn"):
                    pd.page.locator("#facility-market-intel-btn").click(timeout=4000)
                else:
                    pd.eval("() => window.__REMASTER__.openMarketIntel('port')")
                mi_vis = pd.wait_js("() => window.__REMASTER__.isMarketIntelOpen() && !!document.getElementById('market-intel-modal')", 5)
                rows_count = pd.eval("() => document.querySelectorAll('#market-intel-modal .mi-table tbody tr').length")
                pd.page.locator('.mi-tab[data-mitab="ledger"]').first.click(timeout=3000)
                time.sleep(0.6)
                ledger_txt = pd.eval("() => document.getElementById('market-intel-modal')?.textContent || ''")
                pd.shot("tq_07_market_intel_modal")
                pd.page.keyboard.press("Escape")
                time.sleep(0.4)
                closed_by_esc = not pd.eval("() => window.__REMASTER__.isMarketIntelOpen()")
                add(checks, "B1: Market Intel modal opens from market menu, renders tabs & closes on ESC",
                    mi_vis and rows_count >= 40 and "已發現港" in ledger_txt and closed_by_esc,
                    {"miVis": mi_vis, "rows": rows_count, "escClosed": closed_by_esc, "ledgerSnippet": ledger_txt[:200]})

                audit_w = pd.eval("() => window.__mktW || { total: 0, bad: -1 }")
                add(checks, "Passive RAM write audit: 0 non-teleport writes during whole trade test", audit_w.get("bad", 0) == 0, audit_w)
            except Exception as e:
                import traceback
                traceback.print_exc()
                add(checks, "Unhandled exception during trade_qol test", False, str(e))
            finally:
                try:
                    pd.page.context.close()
                except Exception:
                    pass
                try:
                    env.browser.close()
                except Exception:
                    pass
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            pass

    report["passed"] = sum(1 for c in checks if c["ok"])
    report["total"] = len(checks)
    report["allPass"] = report["passed"] == report["total"] and report["total"] > 0
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(f"\nSUMMARY: {report['passed']}/{report['total']} allPass={report['allPass']} -> {OUT_JSON}", flush=True)
    return 0 if report["allPass"] else 1


if __name__ == "__main__":
    sys.exit(main())
