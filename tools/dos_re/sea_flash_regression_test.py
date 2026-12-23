#!/usr/bin/env python3
"""开船闪 DOS 界面根治回归（专属 preview 端口 4187，进程组自清理，零测试内存注入）。

背景根因（2026-12-23 审计实测）：
  MAIN.EXE 海图重绘函数 1FD9:3516 分配 `sub sp, 0x1B36`（约 6.97KB）局部缓冲，深调用把 SP 从约
  0xFA00 压低到 0xDF2A。旧栈扫描只扫 4KB，窗口上沿够不到外层 town_scene（slot/sea 主循环）返回
  地址，导致 scene 每 ~1.5s 误报 '?'（实测 100s 63~64 次），叠加表现层随 covered 瞬时切渲染器与
  DOS 淡入淡出无迟滞，造成开船时 DOS 原版画面反复闪出又恢复。

本测试只观察 DOM 与栈、用真实 UI / 真实按键驱动，绝不写任何访客游戏内存：
  A. 载入柯欽出厂 slot #07 -> UI 快速补给 100%（只走真实按键） -> 出海；
  B. 海面自由航行 35s（60Hz rAF 逐帧监测 sea-active / transition-dim / show-fallback / #dos-frame-wrap opacity）；
  C. 市集「物價」真 DOS 表格：确认正常露出 DOS 且 4s 内零掉落，ESC 回油画后 3s 零回闪。
报告输出：out/dos_ref/traces/sea_flash_regression.json
"""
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

from remaster_e2e_test import Env, PD, GAME, harbor_depart_to_sea  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

PORT = 4187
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
                if r.status == 200:
                    return proc
        except Exception:
            pass
        time.sleep(0.4)
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except Exception:
        proc.terminate()
    raise SystemExit(f"preview did not start on port {PORT}")


def main() -> int:
    report: dict = {"checks": [], "all_pass": False}
    proc = start_own_preview()
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            pd.group = "sea_flash"
            try:
                ok_boot = pd.boot_title(95)
                report["checks"].append({"name": "boot verified title", "ok": bool(ok_boot)})
                if not ok_boot:
                    raise RuntimeError("boot failed")

                # Load Kochi slot #07
                pd.click_menu_label("繼續", "#title-menu-box")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes", timeout=8000)
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)

                # Part C first (town market price DOS table stability + clean return)
                pd.page.evaluate("() => window.__REMASTER__.navigateToDoor(0)")
                t0 = time.time()
                while time.time() - t0 < 75:
                    s = pd.snap()
                    if s["scene"] == "market" and s["covered"] and s["menu"]["open"] and s["menu"]["verified"]:
                        break
                    if s["scene"] == "story" or s["waitState"]["boxWaiting"] or pd.page.query_selector("#dialogue-box"):
                        pd.advance_once()
                    time.sleep(0.5)
                in_market = pd.snap()["scene"] == "market"
                report["checks"].append({"name": "reached Sevilla/Kochi market via UI instant door", "ok": in_market, "detail": pd.snap()["scene"]})
                if not in_market:
                    raise RuntimeError("market not reached")
                pd.click_menu_label("物價", "#facility-menu")
                fb_ok = pd.wait_js("() => window.__REMASTER__.isFallbackVisible()", 20)
                pd.eval("""() => {
                    window.__dosMon = { drops: 0, trueFrames: 0, total: 0, running: true };
                    const m = window.__dosMon;
                    let prev = window.__REMASTER__.isFallbackVisible();
                    const tick = () => {
                        if (!m.running) return;
                        m.total++;
                        const v = window.__REMASTER__.isFallbackVisible();
                        if (v) m.trueFrames++;
                        if (prev && !v) m.drops++;
                        prev = v;
                        requestAnimationFrame(tick);
                    };
                    requestAnimationFrame(tick);
                }""")
                time.sleep(1.5)
                pd.page.evaluate("() => window.__REMASTER__.tapKey(264, 85)")
                time.sleep(2.5)
                dos_mon = pd.eval("() => { window.__dosMon.running = false; return window.__dosMon; }")
                report["checks"].append({
                    "name": "market price DOS table shown & stays solid (0 dropouts in 4s)",
                    "ok": bool(fb_ok and dos_mon["drops"] == 0 and dos_mon["trueFrames"] == dos_mon["total"]),
                    "detail": json.dumps(dos_mon),
                })
                pd.page.evaluate("() => window.__REMASTER__.tapKey(256, 85)")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.covered && (s.scene === 'market' || s.scene === 'port'); }", 15)
                pd.page.evaluate("() => window.__REMASTER__.tapKey(256, 85)")
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.waitState.townFree && s.covered; }", 15)
                pd.wait_js("() => !window.__REMASTER__.isFallbackVisible()", 10)
                pd.eval("""() => {
                    window.__reDone = false; window.__reFlashes = 0;
                    let prev = window.__REMASTER__.isFallbackVisible();
                    const t0 = performance.now();
                    const tick = () => {
                        const v = window.__REMASTER__.isFallbackVisible();
                        if (!prev && v) window.__reFlashes++;
                        prev = v;
                        if (performance.now() - t0 < 3000) requestAnimationFrame(tick);
                        else window.__reDone = true;
                    };
                    requestAnimationFrame(tick);
                }""")
                pd.wait_js("() => window.__reDone === true", 10)
                re_flashes = pd.eval("() => window.__reFlashes")
                report["checks"].append({"name": "ESC from DOS returns to covered oil UI with 0 re-flashes in 3s", "ok": re_flashes == 0})

                # Now go to Harbor (door 3), quick-supply 100% via real UI, depart to sea
                pd.page.evaluate("() => window.__REMASTER__.navigateToDoor(3)")
                pd.wait_facility_menu("harbor", 3, timeout=40)
                pd.page.evaluate('() => { const b = document.querySelector(\'.qs-pct-btn[data-pct="100"]\'); if (b) b.click(); }')
                pd.wait_js("() => { const q = window.__REMASTER__.getQuickSupplyState(); return q && q.phase === 'done'; }", 75)
                pd.page.click("#qs-exit-btn")
                pd.wait_facility_menu("harbor", 3, timeout=30)
                departed = harbor_depart_to_sea(pd, 60, "flash_regression")
                report["checks"].append({"name": "departed Kochi to sea", "ok": bool(departed)})
                if not departed:
                    raise RuntimeError("failed to depart")

                # Sea 35s at rAF rate with occasional compass turns: zero show-fallback, zero transition-dim, zero loss of sea-active
                pd.eval("""() => {
                    window.__seaRaf = { n: 0, noSeaActive: 0, dimFrames: 0, fbOn: 0, maxDosOpacity: 0, running: true };
                    const m = window.__seaRaf;
                    const wrap = document.getElementById('dos-frame-wrap');
                    const tick = () => {
                        if (!m.running) return;
                        m.n++;
                        const cls = document.getElementById('stage').className;
                        if (!cls.includes('sea-active')) m.noSeaActive++;
                        if (cls.includes('transition-dim')) m.dimFrames++;
                        if (cls.includes('show-fallback')) m.fbOn++;
                        const op = parseFloat(getComputedStyle(wrap).opacity);
                        if (op > m.maxDosOpacity) m.maxDosOpacity = op;
                        requestAnimationFrame(tick);
                    };
                    requestAnimationFrame(tick);
                }""")
                t_s = time.time()
                hks = ["6", "3", "2", "4", "1"]
                i = 0
                while time.time() - t_s < 35:
                    pd.page.evaluate("""(hk) => {
                        const b = [...document.querySelectorAll('#sea-compass-wrap .compass-btn')].find(x => (x.querySelector('.compass-hk')||{}).textContent === hk);
                        if (b && !b.disabled) b.click();
                    }""", hks[i % len(hks)])
                    i += 1
                    time.sleep(4.0)
                sea_raf = pd.eval("() => { window.__seaRaf.running = false; return window.__seaRaf; }")
                report["sea_raf"] = sea_raf
                report["checks"].append({
                    "name": "35s sailing: zero show-fallback / transition-dim / sea-active loss (zero DOS & canvas flashes)",
                    "ok": bool(sea_raf["n"] > 200 and sea_raf["fbOn"] == 0 and sea_raf["dimFrames"] == 0 and sea_raf["noSeaActive"] == 0 and sea_raf["maxDosOpacity"] < 0.01),
                    "detail": json.dumps(sea_raf),
                })
                report["checks"].append({"name": "zero console/page errors", "ok": len(pd.errors) == 0, "detail": str(pd.errors[:3])})
            finally:
                pd.close()
    finally:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except Exception:
            proc.terminate()

    report["all_pass"] = bool(report["checks"]) and all(c["ok"] for c in report["checks"])
    out_path = os.path.join(ROOT, "out", "dos_ref", "traces", "sea_flash_regression.json")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    json.dump(report, open(out_path, "w"), ensure_ascii=False, indent=1)
    for c in report["checks"]:
        print(f"[{'PASS' if c['ok'] else 'FAIL'}] {c['name']} {c.get('detail', '')}", flush=True)
    print(f"SAVED {out_path} all_pass = {report['all_pass']}", flush=True)
    return 0 if report["all_pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
