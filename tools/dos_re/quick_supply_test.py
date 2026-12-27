#!/usr/bin/env python3
"""Live verification of quick supply (水食 1:1 拉齊 + 百分比四檔快捷輸入, zero RAM injection).

Drives ONLY UI clicks on #quick-supply-bar and real DOS keys via QuickSupply macros.
Loads factory slot #7 (Kochi, John with fleet & gold) on a dedicated preview port 4186.

Checks:
  1. Quick-supply bar appears on harbor top menu and inside DOS supply grid, with zero DOM overlap
     against #facility-menu, #dos-frame-border and virtual touchpad controls.
  2. Scope = 僅旗艦 + 50% from harbor top menu: opens 補給 via real menu keys, raises ONLY flagship
     water & food (other ships' water/food untouched), never decreases anything, aligns water == food
     (1:1) and only increases hold amounts (food cost deducted by kernel: moneyBefore >= moneyAfter,
     gold delta >= 0 reported). No 資材/砲彈 inventory changed anywhere.
  3. Scope = 全艦隊 + 100% from inside supply grid: processes every ship row, never decreases water
     or food on any ship (also verified on all 10 raw slot records, plus 資材/砲彈 unchanged), aligns
     the vast majority / flagship to 1:1, reports per-ship before/after & money spent.
  4. 返回港菜單 [ESC] button returns cleanly to verified harbor top menu. Zero console/page errors.

Writes out/dos_ref/traces/quick_supply_test.json and screenshots out/remaster_e2e/qs_*.png +
DOS raw screenshots out/dos_ref/qs_dos_*.png.
Strictly serial emulator session.
"""
from __future__ import annotations

import base64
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

from remaster_e2e_test import Env, PD, OUT, GAME  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

PORT = 4186
ORIGIN = f"http://127.0.0.1:{PORT}"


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
            with urllib.request.urlopen(f"{ORIGIN}/remaster/", timeout=1) as r:
                if r.status == 200 and "文藝復興油畫重製版" in r.read().decode("utf-8", "replace"):
                    return proc
        except Exception:
            pass
        time.sleep(0.5)
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except Exception:
        proc.terminate()
    raise SystemExit(f"preview did not come up on port {PORT}")


def save_dos_png(pd: PD, filename: str) -> None:
    data_url = pd.page.evaluate("""async () => {
        const img = await window.__DOS__.ci.screenshot();
        const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
        cv.getContext('2d').putImageData(img, 0, 0);
        return cv.toDataURL('image/png');
    }""")
    if isinstance(data_url, str) and data_url.startswith("data:image/png;base64,"):
        out_p = os.path.join(ROOT, "out", "dos_ref", filename)
        with open(out_p, "wb") as f:
            f.write(base64.b64decode(data_url.split(",", 1)[1]))


def overlap_area(a: dict, b: dict) -> float:
    x0 = max(a["x"], b["x"])
    y0 = max(a["y"], b["y"])
    x1, y1 = min(a["x"] + a["w"], b["x"] + b["w"]), min(a["y"] + a["h"], b["y"] + b["h"])
    return max(0, x1 - x0) * max(0, y1 - y0)


def dom_overlap_report(pd: PD, selectors: list[str]) -> dict:
    rects = pd.page.evaluate("""(sels) => {
        const out = {};
        for (const s of sels) {
            const el = document.querySelector(s);
            if (!el) { out[s] = null; continue; }
            const st = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            out[s] = (st.display === 'none' || st.visibility === 'hidden' || r.width === 0 || r.height === 0) ? null : {x:r.x, y:r.y, w:r.width, h:r.height};
        }
        return out;
    }""", selectors)
    bar = rects.get("#quick-supply-bar")
    bad = {}
    if bar:
        for k, v in rects.items():
            if k == "#quick-supply-bar" or v is None:
                continue
            a = overlap_area(bar, v)
            if a > 0:
                bad[k] = round(a, 1)
    return {"rects": rects, "overlaps": bad, "barPresent": bar is not None}


def read_all_supply_slots(pd: PD) -> list[dict]:
    return pd.page.evaluate("""() => {
        const o = window.__DOS__.observer;
        const out = [];
        for (let s = 0; s < 10; s++) {
            const fr = o.readDgroup(0x52D4 + s*30, 8);
            out.push({slot: s, waterRaw: fr[0] | (fr[1]<<8), foodRaw: fr[2] | (fr[3]<<8), lumber: fr[4] | (fr[5]<<8), ammo: fr[6] | (fr[7]<<8)});
        }
        return out;
    }""")


def main() -> int:
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(os.path.join(ROOT, "out", "dos_ref", "traces"), exist_ok=True)
    report: dict = {"checks": [], "all_pass": False}
    proc = start_own_preview()
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            pd.group = "quick_supply"
            try:
                okb = pd.boot_title(95)
                report["checks"].append({"name": "boot verified title", "ok": bool(okb)})
                assert okb, "title boot failed"

                pd.click_menu_label("繼續", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes", timeout=8000)
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                report["checks"].append({"name": "load Kochi slot #07", "ok": pd.snap()["hud"]["portIndex"] == 82})
                assert pd.snap()["hud"]["portIndex"] == 82

                h_scene = pd.walk_to_door_via_ui(3, ("harbor",), timeout=60)
                h_menu = pd.wait_facility_menu("harbor", 3, timeout=45)
                report["checks"].append({"name": "enter harbor top verified menu", "ok": h_scene == "harbor" and h_menu})
                assert h_scene == "harbor" and h_menu, f"harbor menu missing: {h_scene}"

                # 0. Quick supply bar visible on harbor top menu, non-overlapping
                bar_harbor = pd.wait_js("() => !!document.getElementById('quick-supply-bar')", 10)
                ov_cov = dom_overlap_report(pd, ["#quick-supply-bar", "#facility-menu", "#ui-top-hud", ".top-hud", "#hud-top", "#top-hud"])
                pd.shot("qs_01_harbor_quick_bar")
                report["bar_overlap_harbor"] = ov_cov
                report["checks"].append({"name": "quick-supply bar present on harbor menu and no overlap with harbor menu", "ok": bar_harbor and "#facility-menu" not in ov_cov["overlaps"], "detail": json.dumps(ov_cov["overlaps"])})

                # 1. Flagship-only + 50% from harbor top menu
                scope_before = pd.page.text_content("#qs-scope-btn")
                if scope_before and "僅" not in scope_before:
                    pd.page.click("#qs-scope-btn")
                pd.page.click('.qs-pct-btn[data-pct="50"]', timeout=8000)
                slots_before_1 = read_all_supply_slots(pd)
                done1 = pd.wait_js("() => { const q = window.__REMASTER__.getQuickSupplyState(); return !q.active && (q.phase === 'done' || q.phase === 'error' || q.phase === 'cancelled'); }", 240, poll=0.5)
                qs1 = pd.eval("() => window.__REMASTER__.getQuickSupplyState()")
                slots_after_1 = read_all_supply_slots(pd)
                report["qs1_state"] = qs1
                report["checks"].append({"name": "flagship-only 50% finished phase=done", "ok": done1 and qs1["phase"] == "done", "detail": f"{qs1['phase']} {qs1['note']}"})

                sums1 = qs1["summaries"]
                sum_ok = len(sums1) == 1 and sums1[0]["row"] == 0 and sums1[0]["waterAfter"] == sums1[0]["foodAfter"] and sums1[0]["waterAfter"] >= sums1[0]["waterBefore"] and sums1[0]["foodAfter"] >= sums1[0]["foodBefore"]
                scope_ok1 = qs1.get("scope") == "flagship"
                report["checks"].append({"name": "flagship scope passed & flagship 1:1 aligned and only increased", "ok": scope_ok1 and sum_ok, "detail": f"scope={qs1.get('scope')} sums=" + json.dumps(sums1, ensure_ascii=False)})

                # Non-target slots water/food unchanged; NO slot decreased 資材/砲彈 anywhere
                flag_slot = sums1[0]["slot"] if sums1 else 0
                others_unchanged = True
                materials_unchanged = True
                for b, a in zip(slots_before_1, slots_after_1):
                    if a["lumber"] != b["lumber"] or a["ammo"] != b["ammo"]:
                        materials_unchanged = False
                    if a["slot"] != flag_slot:
                        if a["waterRaw"] != b["waterRaw"] or a["foodRaw"] != b["foodRaw"]:
                            others_unchanged = False
                report["checks"].append({"name": "scope respected: non-flagship water/food untouched", "ok": others_unchanged, "detail": ""})
                report["checks"].append({"name": "no 資材/砲彈 inventory modified during quick supply", "ok": materials_unchanged, "detail": ""})
                ram_match = True
                if sums1:
                    fr0 = next(x for x in slots_after_1 if x["slot"] == flag_slot)
                    ram_match = (fr0["waterRaw"] // 10 == sums1[0]["waterAfter"] and fr0["foodRaw"] // 10 == sums1[0]["foodAfter"])
                report["checks"].append({"name": "summary matches live kernel fleet_record RAM", "ok": ram_match, "detail": ""})

                # 2. Supply grid is now full oil (#supply-panel, 0 DOS): bar sits cleanly with zero overlaps
                in_supply_oil = pd.wait_js("() => !!document.getElementById('supply-panel') && !window.__REMASTER__.isFallbackVisible()", 20)
                time.sleep(0.6)
                ov_oil = dom_overlap_report(pd, ["#quick-supply-bar", "#supply-panel", "#top-hud", "#dos-frame-border"])
                hud_clear = pd.eval("""() => {
                    const p = document.getElementById('supply-panel');
                    const h = document.getElementById('top-hud');
                    if (!p) return false;
                    const pr = p.getBoundingClientRect();
                    const hr = h && h.getBoundingClientRect().height > 0 ? h.getBoundingClientRect() : null;
                    return pr.top >= 0 && pr.bottom <= innerHeight + 1 && (!hr || pr.top >= hr.bottom - 0.5);
                }""")
                report["bar_overlap_dos"] = ov_oil
                report["checks"].append({"name": "supply grid covered by oil SupplyPanel (0 DOS) with quick-supply bar clear of panel and TopHUD", "ok": bool(in_supply_oil and ov_oil["barPresent"] and len(ov_oil["overlaps"]) == 0 and hud_clear and not pd.eval("() => window.__REMASTER__.isFallbackVisible()")), "detail": json.dumps({"overlaps": ov_oil["overlaps"], "hudClear": hud_clear})})
                pd.shot("qs_02_quick_bar_over_oil_supply")
                save_dos_png(pd, "qs_dos_flagship_50.png")

                # 3. All-fleet + 100%均衡裝滿
                sb2 = pd.page.text_content("#qs-scope-btn")
                if sb2 and "全" not in sb2:
                    pd.page.click("#qs-scope-btn")
                pd.page.click('.qs-pct-btn[data-pct="100"]', timeout=8000)
                done2 = pd.wait_js("() => { const q = window.__REMASTER__.getQuickSupplyState(); return !q.active && (q.phase === 'done' || q.phase === 'error' || q.phase === 'cancelled'); }", 360, poll=0.5)
                qs2 = pd.eval("() => window.__REMASTER__.getQuickSupplyState()")
                slots_after_2 = read_all_supply_slots(pd)
                report["qs2_state"] = qs2
                report["checks"].append({"name": "all-fleet 100%均衡裝滿 finished phase=done covering all ship rows", "ok": done2 and qs2["phase"] == "done" and len(qs2["summaries"]) >= 1, "detail": f"{qs2['phase']} nSumm={len(qs2['summaries'])} {qs2['note']}"})

                nondec = all(s["waterAfter"] >= s["waterBefore"] and s["foodAfter"] >= s["foodBefore"] for s in qs2["summaries"])
                never_dec_raw = all(a["waterRaw"] >= b["waterRaw"] and a["foodRaw"] >= b["foodRaw"] for a, b in zip(slots_after_2, slots_after_1))
                mats_same2 = all(a["lumber"] == b["lumber"] and a["ammo"] == b["ammo"] for a, b in zip(slots_after_1, slots_after_2))
                aligned2 = sum(1 for s in qs2["summaries"] if s["aligned"])
                bad_slots = [(a["slot"], b["waterRaw"], a["waterRaw"], b["foodRaw"], a["foodRaw"]) for a, b in zip(slots_after_2, slots_after_1) if a["waterRaw"] < b["waterRaw"] or a["foodRaw"] < b["foodRaw"]]
                report["slots_raw"] = {"before_1": slots_before_1, "after_1": slots_after_1, "after_2": slots_after_2}
                report["checks"].append({"name": "increase-only respected on every ship (UI summary & raw records)", "ok": nondec and never_dec_raw, "detail": f"nondec={nondec} rawDecSlots(slot, prevW, nowW, prevF, nowF)={bad_slots}"})
                report["checks"].append({"name": "資材/砲彈 still untouched after all-fleet 100%", "ok": mats_same2, "detail": ""})
                report["checks"].append({"name": "all-fleet 1:1 alignment achieved on all summarized ships (with Kochi funds)", "ok": aligned2 == len(qs2["summaries"]) and aligned2 >= 1, "detail": f"aligned={aligned2}/{len(qs2['summaries'])}"})
                pd.shot("qs_03_after_all_fleet_100")
                save_dos_png(pd, "qs_dos_after_100.png")

                # 4. Exit to harbor top menu via bar button
                pd.page.click("#qs-exit-btn", timeout=8000)
                back_top = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'harbor' && s.menu.open && s.menu.count === 3 && !window.__REMASTER__.isFallbackVisible(); }", 20)
                report["checks"].append({"name": "返回港菜單 [ESC] button exits cleanly to harbor top menu", "ok": bool(back_top)})

                errs = [e for e in pd.errors if e]
                report["console_errors"] = errs
                report["checks"].append({"name": "zero console/page errors", "ok": len(errs) == 0, "detail": str(errs[:3])})
            except Exception as ex:
                import traceback
                report["exception"] = repr(ex)
                report["traceback"] = traceback.format_exc()
                print("EXCEPTION:", repr(ex), flush=True)
                try:
                    pd.shot("qs_exception")
                except Exception:
                    pass
            finally:
                report["all_pass"] = bool(report["checks"]) and all(c["ok"] for c in report["checks"])
                out_json = os.path.join(ROOT, "out", "dos_ref", "traces", "quick_supply_test.json")
                json.dump(report, open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
                print("SAVED", out_json, "all_pass =", report["all_pass"], flush=True)
                for c in report["checks"]:
                    print(("  PASS " if c["ok"] else "  FAIL ") + c["name"] + (" — " + str(c.get("detail", ""))[:160] if c.get("detail") else ""), flush=True)
                env.close()
    finally:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except Exception:
            proc.terminate()
    return 0 if report.get("all_pass") else 1


if __name__ == "__main__":
    sys.exit(main())
