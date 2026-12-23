#!/usr/bin/env python3
"""Live verification of Route-A sea auto-cruise (discovered-only city-to-city sailing).

Zero test RAM injections: drives only UI clicks and real DOS keys via remaster UI / __REMASTER__.
Verifies:
  1. #sea-route-btn opens the oil route panel; listed rows equal EXACTLY the live discovered ports
     (port_name_record[i*22+0x15] & 0x10, same rule as original 0FEA:321A 委任 list).
  2. Calling startSeaCruiseToPort(undiscoveredId) is rejected (returns False, active stays False).
  3. Clicking a discovered port row in the UI starts real sailing toward it (real heading digit keys),
     pausing automatically on any story/encounter without touching dialogue on its own.
  4. Full end-to-end arrival & auto-docking (F4 -> 靠港 -> 是) at the chosen nearby discovered port
     within the time budget (default 540s); records measured ship speed and status.

Usage:
    python3 tools/dos_re/sea_cruise_test.py [--max-seconds 540]

Runs its own vite preview on 127.0.0.1:4182 (strictPort, process-group cleaned on exit).
Writes out/dos_ref/traces/sea_cruise_test.json and screenshots out/remaster_e2e/sc_*.png.
Strictly serial: run only when no other emulator session is running.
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

from remaster_e2e_test import Env, PD, OUT, GAME, ESC, ENTER, harbor_depart_to_sea  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

PORT = 4182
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


def depart_harbor_to_sea(pd: PD, timeout: float = 60.0) -> bool:
    return harbor_depart_to_sea(pd, timeout, "sea_cruise")


def main() -> int:
    max_secs = 540.0
    args = sys.argv[1:]
    if "--max-seconds" in args:
        max_secs = float(args[args.index("--max-seconds") + 1])

    os.makedirs(OUT, exist_ok=True)
    os.makedirs(os.path.join(ROOT, "out", "dos_ref", "traces"), exist_ok=True)
    report: dict = {"checks": [], "log": [], "all_pass": False, "max_seconds": max_secs}
    proc = start_own_preview()
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            pd.group = "sea_cruise"
            try:
                ok_boot = pd.boot_title(95)
                report["checks"].append({"name": "boot title", "ok": bool(ok_boot)})
                if not ok_boot:
                    raise RuntimeError("boot title failed")

                pd.click_menu_label("繼續", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes", timeout=8000)
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
                in_kochi = pd.snap()["hud"]["portIndex"] == 82 and pd.snap()["waitState"]["townFree"]
                report["checks"].append({"name": "loaded Kochi slot #07 free in port", "ok": bool(in_kochi)})
                assert in_kochi, "Kochi load failed"

                h_scene = pd.walk_to_door_via_ui(3, ("harbor",), timeout=60)
                h_menu = pd.wait_facility_menu("harbor", 3, timeout=40)
                report["checks"].append({"name": "entered harbor verified menu", "ok": h_scene == "harbor" and h_menu})
                assert h_scene == "harbor" and h_menu, f"harbor menu missing: {h_scene}"

                departed = depart_harbor_to_sea(pd)
                report["checks"].append({"name": "departed to sea covered", "ok": bool(departed)})
                assert departed, "failed to depart to sea"
                pd.shot("sc_00_at_sea")

                # 1. Discovered-only panel exact parity with live kernel flags
                pd.page.click("#sea-route-btn", timeout=8000)
                pd.wait_js("() => !!document.getElementById('sea-route-panel')", 10)
                pd.wait_js("() => document.querySelectorAll('#sea-route-list .sea-route-port-row').length > 0", 10)
                parity = pd.eval("""() => {
                    const pn = window.__DOS__.observer.readDgroup(0x5F54, 130*22);
                    const disc = new Set();
                    for (let i = 0; i < 130; i++) if (pn[i*22 + 0x15] & 0x10) disc.add(i);
                    const rows = [...document.querySelectorAll('#sea-route-list .sea-route-port-row')].map(b => Number(b.dataset.portId));
                    return {
                        rows,
                        allDiscovered: rows.every(id => disc.has(id)),
                        missing: [...disc].filter(id => !rows.includes(id)),
                        discCount: disc.size,
                        undiscSample: [...Array(100).keys()].filter(i => !disc.has(i)),
                    };
                }""")
                report["panel_parity"] = parity
                ok_parity = bool(parity["allDiscovered"] and len(parity["missing"]) == 0 and len(parity["rows"]) == parity["discCount"] and parity["discCount"] >= 1)
                report["checks"].append({"name": "UI route list shows exactly all & only discovered ports (0FEA:321A rule)", "ok": ok_parity, "detail": f"count={parity['discCount']} rows={len(parity['rows'])}"})
                print("Discovered ports count:", parity["discCount"], flush=True)
                pd.shot("sc_01_route_panel")

                disc_ports = pd.eval("() => window.__REMASTER__.getDiscoveredSeaPorts()")
                report["discovered_ports"] = disc_ports
                for p in disc_ports[:12]:
                    print(f"  disc port {p['id']:3d} {p['name']} pos=({p['x']},{p['y']}) dist={p['distance']:.0f} culture={p['cultureRegion']}", flush=True)

                # 2. Undiscovered hard gate at controller level
                undisc_id = parity["undiscSample"][0] if parity["undiscSample"] else -1
                rejected = True
                if undisc_id >= 0:
                    r = pd.eval("(id) => window.__REMASTER__.startSeaCruiseToPort(id)", undisc_id)
                    st = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
                    rejected = (r is False) and (not st["active"]) and (st["targetPortId"] != undisc_id)
                report["checks"].append({"name": "undiscovered port rejected by startCruiseToPort gate", "ok": rejected, "detail": f"undiscId={undisc_id}"})

                # Ensure panel reopened after API test then choose real UI row click to start cruise
                if not pd.eval("() => !!document.getElementById('sea-route-panel')"):
                    pd.page.click("#sea-route-btn", timeout=5000)
                    pd.wait_js("() => !!document.getElementById('sea-route-panel')", 5)
                disc_ports = pd.eval("() => window.__REMASTER__.getDiscoveredSeaPorts()")
                candidates = [p for p in disc_ports if p["distance"] >= 20] or disc_ports
                target = candidates[0]
                target_id, target_name = target["id"], target["name"]
                print(f"Chosen cruise target via UI: id={target_id} {target_name} straightDist={target['distance']:.0f}", flush=True)
                report["target"] = target

                clicked = False
                try:
                    pd.page.click(f'.sea-route-port-row[data-port-id="{target_id}"]', timeout=6000)
                    clicked = True
                except Exception as ex:
                    print("row click fallback:", ex, flush=True)
                    pd.eval("(id) => window.__REMASTER__.startSeaCruiseToPort(id)", target_id)
                time.sleep(2.5)
                cs0 = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
                started_ok = cs0["active"] and cs0["targetPortId"] == target_id
                report["checks"].append({"name": "UI click on discovered port row starts real cruise session", "ok": started_ok and clicked, "detail": f"clicked={clicked} state={cs0}"})
                if not started_ok:
                    raise RuntimeError("cruise session did not start")

                t0 = time.time()
                last_log = 0.0
                last_story_adv = 0.0
                min_dist = cs0["distanceToTarget"]
                d0 = min_dist
                saw_story_pause = False
                story_handled_untouched = True
                saw_battle_pause = False
                speed_samples = []
                raw_speed_vals = []
                arrived_ok = False
                arrived_port = None
                prev_pos = None

                while time.time() - t0 < max_secs:
                    st_atomic = pd.page.evaluate("() => ({s: window.__REMASTER__.getSnapshot(), cs: window.__REMASTER__.getSeaCruiseState()})")
                    s = st_atomic["s"]
                    cs = st_atomic["cs"]
                    el = time.time() - t0
                    sc = s["scene"]
                    pidx = s["hud"]["portIndex"]

                    if cs["distanceToTarget"] < min_dist:
                        min_dist = cs["distanceToTarget"]
                    if s.get("sea"):
                        sx, sy = s["sea"]["playerX"], s["sea"]["playerY"]
                        if prev_pos is not None:
                            step_d = abs(sx - prev_pos[0]) + abs(sy - prev_pos[1])
                            if step_d < 200:
                                speed_samples.append(step_d)
                        prev_pos = (sx, sy)

                    if sc in ("battle", "duel", "encounter"):
                        saw_battle_pause = True

                    # Player clicks visible oil dialogue box on pure paused sea text boxes (e.g. 發現新港口).
                    # Never touch choice menus or facility menus; never touch arrival story after cruise ended.
                    if cs["active"] and cs["phase"] == "paused" and s["waitState"]["boxWaiting"] and not s["menu"]["open"] and not s["waitState"]["atMenu"]:
                        if sc == "story":
                            saw_story_pause = True
                            if time.time() - last_story_adv > 2.0:
                                last_story_adv = time.time()
                                pd.advance_once()
                                time.sleep(1.2)
                                continue
                        else:
                            if time.time() - last_story_adv > 1.5:
                                last_story_adv = time.time()
                                clicked_box = False
                                try:
                                    pd.page.click("#dialogue-box", timeout=1500)
                                    clicked_box = True
                                except Exception:
                                    pd.press_confirmed(ENTER, 0.6)
                                time.sleep(1.0)
                                # record that pilot left box to player (we only click after observing pause)
                                report.setdefault("player_box_clicks", []).append({"t": round(el, 1), "scene": sc, "lines": s["dialogue"]["lines"][:3], "clickedBox": clicked_box})
                                continue

                    if cs["phase"] == "arrived" or (sc == "port" and pidx == target_id):
                        arrived_ok = True
                        arrived_port = pidx if pidx != 0xFF else target_id
                        time.sleep(3.0)
                        cs_after = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
                        if cs_after["active"]:
                            story_handled_untouched = False
                        break

                    if pidx != 0xFF and pidx != target_id:
                        arrived_port = pidx
                        report["unexpected_port_entry"] = {"portIndex": pidx, "portName": s["hud"]["portName"], "elapsed": round(el, 1)}
                        break

                    if not cs["active"] and cs["phase"] != "arrived":
                        report["cruise_stopped_early"] = cs
                        break

                    if el - last_log >= 5.0:
                        last_log = el
                        if s.get("sea"):
                            pos_t = (s["sea"]["playerX"], s["sea"]["playerY"])
                        else:
                            pos_t = prev_pos
                        raw_sp = pd.eval("() => window.__DOS__.observer.readDgroup(0xBDAC, 1)[0]")
                        raw_speed_vals.append(raw_sp)
                        can_dock = s.get("sea", {}).get("canDockNow") if s.get("sea") else None
                        row = {"t": round(el, 1), "pos": pos_t, "dist": cs["distanceToTarget"], "phase": cs["phase"], "rawSpeedBDAC": raw_sp, "canDock": can_dock, "scene": sc, "reason": cs["pausedReason"][:40], "note": cs["note"][:50], "wp": cs.get("currentWaypoint"), "heading": (s.get("sea") or {}).get("heading")}
                        report["log"].append(row)
                        print(f"[{row['t']:5.1f}s] phase={row['phase']} pos={pos_t} dist={row['dist']} wp={row['wp']} h={row['heading']} spd={raw_sp} dock={can_dock} sc={sc} {(row['reason'] or row['note'])[:24]}", flush=True)
                    time.sleep(1.0)

                report["cruise_result"] = {
                    "arrived_ok": arrived_ok,
                    "arrived_port": arrived_port,
                    "target_port": target_id,
                    "elapsed_s": round(time.time() - t0, 1),
                    "initial_dist": d0,
                    "min_dist_reached": min_dist,
                    "saw_story_pause": saw_story_pause,
                    "saw_battle_pause": saw_battle_pause,
                    "raw_speed_min": min(raw_speed_vals) if raw_speed_vals else None,
                    "raw_speed_max": max(raw_speed_vals) if raw_speed_vals else None,
                    "final_state": pd.eval("() => window.__REMASTER__.getSeaCruiseState()"),
                    "final_snapshot_scene": pd.snap()["scene"],
                    "final_port_index": pd.snap()["hud"]["portIndex"],
                }
                report["checks"].append({
                    "name": "full port-to-port cruise reached target port via auto-docking within budget",
                    "ok": arrived_ok and arrived_port == target_id and story_handled_untouched,
                    "detail": json.dumps(report["cruise_result"], ensure_ascii=False)[:400],
                })
                pd.shot(f"sc_03_end_port_{arrived_port if arrived_port is not None else 'sea'}")

                errs = [e for e in pd.errors if e]
                report["console_errors"] = errs
                report["checks"].append({"name": "zero console/page errors", "ok": len(errs) == 0, "detail": str(errs[:3])})
            except Exception as ex:
                import traceback
                report["exception"] = repr(ex)
                report["traceback"] = traceback.format_exc()
                print("EXCEPTION:", repr(ex), flush=True)
            finally:
                report["all_pass"] = bool(report["checks"]) and all(c["ok"] for c in report["checks"])
                out_json = os.path.join(ROOT, "out", "dos_ref", "traces", "sea_cruise_test.json")
                json.dump(report, open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
                print("SAVED", out_json, "all_pass =", report["all_pass"], flush=True)
                env.close()
    finally:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except Exception:
            proc.terminate()
    return 0 if report.get("all_pass") else 1


if __name__ == "__main__":
    sys.exit(main())
