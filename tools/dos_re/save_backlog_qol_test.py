#!/usr/bin/env python3
"""Batch 2 save/load, file-layer backups & dialogue backlog live test on port 4226.

Isolated fresh Playwright context, URL ?nosave=1&backuptest=1:
  - nosave=1 keeps kernel save mirror (saves.ts) untouched so zero pollution of any real profile;
  - backuptest=1 enables SaveBackups auto overwrite-before persistence into our separate qol DB.
ZERO guest RAM injections; passive obs.mem.write audit asserts 0 non-teleport writes.
"""
from __future__ import annotations

import json
import os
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
from market_goods_oil_test import install_audit_and_mon  # noqa: E402

PORT = 4226
ORIGIN = f"http://127.0.0.1:{PORT}"
OUT_JSON = os.path.join(ROOT, "out/dos_ref/traces/save_backlog_qol_test.json")
SHOT_DIR = os.path.join(ROOT, "out/dos_ref/save_backlog_qol")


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
    raise SystemExit("preview failed")


def add(checks: list, name: str, ok: bool, detail) -> bool:
    checks.append({"name": name, "ok": bool(ok), "detail": detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False)[:5000]})
    print(("[PASS] " if ok else "[FAIL] ") + name + (" — " + (detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False))[:360]), flush=True)
    return bool(ok)


def overlap(a: dict, b: dict) -> float:
    return max(0.0, min(a["right"], b["right"]) - max(a["left"], b["left"])) * max(0.0, min(a["bottom"], b["bottom"]) - max(a["top"], b["top"]))


def money_of(pd: PD) -> int:
    return int(pd.eval("() => { const b = window.__DOS__.observer.readDgroup(0x12ae, 4); return (b[0] | b[1]<<8 | b[2]<<16 | b[3]<<24) >>> 0; }"))


def ensure_town_street(pd: PD, timeout: float = 45) -> bool:
    t0 = time.time()
    last_esc = 0.0
    while time.time() - t0 < timeout:
        s = pd.snap()
        if s["scene"] == "port" and s["waitState"]["townFree"] and not s["menu"]["open"] and not s["waitState"]["boxWaiting"] and not s["yesNoPrompt"]:
            return True
        tr = pd.eval("() => window.__REMASTER__.getTradeRunnerState()")
        if tr.get("phase") == "running":
            time.sleep(0.5)
            continue
        now = time.time()
        if now - last_esc > 1.2:
            if s["numPad"]:
                # market keypads min=0 -> type 0 then Enter
                pd.eval("() => { const ci = window.__DOS__.ci; ci.sendKeyEvent(48, true); setTimeout(() => ci.sendKeyEvent(48, false), 50); }")
                time.sleep(0.3)
                pd.eval("() => { const ci = window.__DOS__.ci; ci.sendKeyEvent(257, true); setTimeout(() => ci.sendKeyEvent(257, false), 50); }")
            elif s["yesNoPrompt"] and pd.page.query_selector("#btn-yesno-no") and pd.page.is_visible("#btn-yesno-no"):
                try:
                    pd.page.locator("#btn-yesno-no").first.click(timeout=1500)
                except Exception:
                    pd.tap(256, 60)
            else:
                pd.tap(256, 60)
            last_esc = now
        time.sleep(0.35)
    return False


def main() -> int:
    os.makedirs(SHOT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    checks: list = []
    report = {"checks": checks, "injected": [], "testEventBusInjections": [], "allPass": False, "passed": 0, "total": 0}
    proc = start_preview()
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1&backuptest=1")
            pd.group = "save_backlog_qol"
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

                # 1. Quick-save bar presence & 0 overlap on desktop
                qsb_vis = pd.wait_js("() => { const e = document.getElementById('quick-save-bar'); return !!(e && e.getBoundingClientRect().width > 0); }", 10)
                rects = pd.eval("""() => {
                    const out = {};
                    for (const s of ['#quick-save-bar', '#top-hud', '#town-cmd-rail', '#town-eco-card']) {
                        const e = document.querySelector(s);
                        if (!e) { out[s] = null; continue; }
                        const r = e.getBoundingClientRect();
                        out[s] = { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
                    }
                    return out;
                }""")
                ov_ok = rects["#quick-save-bar"] is not None and all(overlap(rects["#quick-save-bar"], rects[k]) == 0 for k in ("#top-hud", "#town-cmd-rail", "#town-eco-card") if rects[k])
                add(checks, "B2: town quick-save bar visible with 0 overlap vs HUD/rail/eco card", qsb_vis and ov_ok, rects)

                # 2. Backlog records real box text & search/star/ESC modal works
                pd.eval("() => window.__REMASTER__.setAutoFoldMarketBoxes(false)")
                pd.walk_to_door_via_ui(0, ("market",), timeout=60)
                pd.wait_facility_menu("market", 4, timeout=20)
                pd.page.locator('#facility-menu .menu-item[data-menu-index="0"]').first.click(timeout=5000)
                pd.wait_js("() => window.__REMASTER__.getSnapshot().waitState.boxWaiting", 10)
                # Leave tax box open ~1.6s so stability feed commits it into Backlog
                time.sleep(1.8)
                pd.tap(257, 60)  # close tax box to grid
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.gridPicker; }", 15)
                time.sleep(0.5)
                bl_entries = pd.eval("() => window.__REMASTER__.getDialogueBacklog()")
                bl_has_tax = any("購買稅" in (e.get("text") or "") or "免稅證" in (e.get("text") or "") for e in bl_entries)
                add(checks, "B2: Backlog records real kernel box text automatically", len(bl_entries) >= 1 and bl_has_tax, {"count": len(bl_entries), "sample": [e["text"][:40] for e in bl_entries[:4]]})
                # Return to town street via ESC on grid (kernel ESC -> market 4 menu -> ESC -> street)
                pd.tap(256, 70)
                time.sleep(1.0)
                ensure_town_street(pd, 25)

                # Open backlog modal via #ctrl-backlog-btn
                pd.page.locator("#ctrl-backlog-btn").first.click(timeout=5000)
                bl_modal = pd.wait_js("() => window.__REMASTER__.isBacklogOpen() && !!document.getElementById('backlog-modal')", 5)
                if not bl_modal:
                    add(checks, "Backlog modal opens from #ctrl-backlog-btn", False, pd.eval("() => ({ open: window.__REMASTER__.isBacklogOpen(), el: !!document.getElementById('backlog-modal') })"))
                    raise RuntimeError("backlog modal did not open")
                time.sleep(0.4)
                dom_has_tax = "購買稅" in (pd.eval("() => document.getElementById('backlog-list')?.textContent || ''") or "")
                # Search filter works and input typing works (not swallowed by modal guard)
                pd.page.locator("#backlog-search").fill("購買稅")
                time.sleep(0.4)
                search_match = pd.eval("() => { const t = document.getElementById('backlog-list')?.textContent || ''; return t.includes('購買稅') && !t.includes('沒有符合'); }")
                pd.page.locator("#backlog-search").fill("絕不存在的關鍵字zzz")
                time.sleep(0.3)
                search_empty = pd.eval("() => (document.getElementById('backlog-list')?.textContent || '').includes('沒有符合')")
                pd.page.locator("#backlog-search").fill("")
                time.sleep(0.4)
                # Star first matching entry to persistent journal
                time.sleep(0.6)
                pd.page.locator("#backlog-list [data-star-bl]").first.click(timeout=5000)
                time.sleep(0.6)
                pd.page.locator('.bl-tab[data-bltab="journal"]').first.click(timeout=3000)
                time.sleep(0.5)
                j_entries = pd.eval("() => window.__REMASTER__.getJournalEntries()")
                j_dom = pd.eval("() => document.getElementById('backlog-list')?.textContent || ''")
                pd.shot("bq_01_backlog_modal")
                # Persistence check in IndexedDB after debounce (~3.5s)
                time.sleep(3.5)
                kv_persisted = pd.eval("""() => new Promise((resolve) => {
                    const req = indexedDB.open('xiaowenz-sea2-qol', 1);
                    req.onsuccess = () => {
                        try {
                            const db = req.result;
                            const tx = db.transaction('kv', 'readonly');
                            const r2 = tx.objectStore('kv').getAll();
                            r2.onsuccess = () => resolve((r2.result || []).some(r => String(r.key || '').startsWith('journalV1:') && r.value && Array.isArray(r.value.items) && r.value.items.length > 0));
                            r2.onerror = () => resolve(false);
                        } catch (e) { resolve(false); }
                    };
                    req.onerror = () => resolve(false);
                })""")
                pd.page.keyboard.press("Escape")
                time.sleep(0.4)
                bl_closed = not pd.eval("() => window.__REMASTER__.isBacklogOpen()")
                add(checks, "B2: Backlog modal search, star-to-journal, IndexedDB persistence and ESC close",
                    bl_modal and dom_has_tax and search_match and search_empty and len(j_entries) >= 1 and len(j_dom) > 10 and kv_persisted and bl_closed,
                    {"blModal": bl_modal, "domHasTax": dom_has_tax, "searchMatch": search_match, "searchEmpty": search_empty, "jCount": len(j_entries), "kvPersisted": kv_persisted, "escClosed": bl_closed})

                # 3. Backups & file-layer time rewind:
                # Ensure clean town street & clean money M0; restore autoFold for smooth subsequent buys
                pd.eval("() => window.__REMASTER__.setAutoFoldMarketBoxes(true)")
                ensure_town_street(pd, 25)
                m0 = money_of(pd)
                backup_b1 = pd.eval("() => window.__REMASTER__.captureSaveBackupNow().then(r => r ? r.id : null)")
                bl_list0 = pd.eval("() => window.__REMASTER__.getSaveBackupsList()")
                add(checks, "B2: manual file backup captured verbatim KOUKAI2.DAT (328991 bytes)",
                    bool(backup_b1 and len(bl_list0) >= 1 and bl_list0[0]["byteLength"] == 328991), {"b1": backup_b1, "n": len(bl_list0)})

                # Change money by buying 1 good via buyCart in market, then return to town
                pd.walk_to_door_via_ui(0, ("market",), timeout=60)
                pd.wait_facility_menu("market", 4, timeout=20)
                pd.page.locator('#facility-menu .menu-item[data-menu-index="0"]').first.click(timeout=5000)
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!(s.gridPicker && s.marketTrade?.buyGridActive); }", 25)
                time.sleep(0.4)
                c0 = pd.eval("() => { const cs = window.__REMASTER__.getSnapshot().gridPicker?.cells || []; const f = cs.find(c => (c.price || 0) > 0); return f ? f.goodsId : null; }")
                if c0 is not None:
                    pd.eval("""(g) => { window.__b1p = window.__REMASTER__.buyCart([{ goodsId: g, qty: 1 }]); }""", c0)
                    pd.wait_js("() => window.__REMASTER__.getTradeRunnerState().phase !== 'running'", 60)
                time.sleep(0.6)
                ensure_town_street(pd, 35)
                m1 = money_of(pd)
                buy_changed_money = (m1 != m0)
                add(checks, "B2: real purchase changed player money before overwriting save", buy_changed_money and m1 < m0, {"m0": m0, "m1": m1})

                # Quick-save slot #9 (index 8) via UI select + button -> overwrites file with M1
                pd.page.locator("#quick-slot-select").select_option("8")
                pd.page.locator("#btn-quick-save").click(timeout=5000)
                qs_done = pd.wait_js("() => { const s = window.__REMASTER__.getSaveRunnerState(); return s.phase === 'done' || s.phase === 'error'; }", 120)
                qs_st = pd.eval("() => window.__REMASTER__.getSaveRunnerState()")
                time.sleep(1.0)
                # Check slot 9 in emulator KOUKAI2.DAT has money == m1
                slot9_money_after = pd.eval("""() => (async () => {
                    const raw = await window.__DOS__.ci.fsReadFile('GAME/KOUKAI2.DAT');
                    const base = 0x97 + 8 * 0x8074;
                    const o = base + (0x12ae - 0xca4);
                    return (raw[o] | (raw[o+1]<<8) | (raw[o+2]<<16) | (raw[o+3]<<24)) >>> 0;
                })()""")
                # Check overwrite-before auto backup also ran
                bl_list1 = pd.eval("() => window.__REMASTER__.getSaveBackupsList()")
                auto_bk_present = any(x.get("reason") == "overwrite-before" for x in bl_list1)
                add(checks, "B2: quickSaveToSlot writes to selected slot #9 via real keys, returns to town, and auto overwrite-backup fired",
                    qs_done and qs_st.get("phase") == "done" and slot9_money_after == m1 and auto_bk_present and ensure_town_street(pd, 15),
                    {"qsSt": qs_st, "slot9Money": slot9_money_after, "expectedM1": m1, "autoBkPresent": auto_bk_present, "reasons": [x.get("reason") for x in bl_list1]})

                # Restore backup B1 via SaveBackups API -> file in emulator becomes S0 bytes again
                restored_ok = pd.eval("""(id) => window.__REMASTER__.restoreSaveBackupFile(id)""", backup_b1)
                slot9_money_restored_file = pd.eval("""() => (async () => {
                    const raw = await window.__DOS__.ci.fsReadFile('GAME/KOUKAI2.DAT');
                    const base = 0x97 + 8 * 0x8074;
                    const o = base + (0x12ae - 0xca4);
                    return (raw[o] | (raw[o+1]<<8) | (raw[o+2]<<16) | (raw[o+3]<<24)) >>> 0;
                })()""")
                # Now load via kernel through quickLoadFromSlot(8) UI button -> kernel reads restored KOUKAI2.DAT
                ensure_town_street(pd, 15)
                pd.page.locator("#quick-slot-select").select_option("8")
                pd.page.locator("#btn-quick-load").click(timeout=5000)
                ql_done = pd.wait_js("() => { const s = window.__REMASTER__.getSaveRunnerState(); return (s.phase === 'done' || s.phase === 'error') && !window.__REMASTER__.getSnapshot().saveLoad; }", 120)
                time.sleep(1.5)
                ql_st = pd.eval("() => window.__REMASTER__.getSaveRunnerState()")
                m_after_load = money_of(pd)
                add(checks, "B2: FILE-LAYER TIME REWIND: restore backup file + kernel load_game restores money to M0",
                    restored_ok and slot9_money_restored_file == m0 and ql_done and ql_st.get("phase") == "done" and m_after_load == m0,
                    {"restoredFileOk": restored_ok, "fileSlot9Money": slot9_money_restored_file, "expectedM0": m0, "mAfterLoad": m_after_load, "qlSt": ql_st})
                pd.shot("bq_02_after_time_rewind")

                audit_w = pd.eval("() => window.__mktW || { total: 0, bad: -1 }")
                add(checks, "Passive RAM write audit: 0 non-teleport writes during entire Batch 2 test", audit_w.get("bad", 0) == 0, audit_w)
            except Exception as e:
                import traceback
                traceback.print_exc()
                add(checks, "Unhandled exception in save_backlog test", False, str(e))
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
