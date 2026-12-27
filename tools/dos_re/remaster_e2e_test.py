#!/usr/bin/env python3
"""End-to-end live play verification of the Renaissance remaster on top of the 1994 kernel.

    python3 tools/dos_re/remaster_e2e_test.py                  # build + run all groups
    python3 tools/dos_re/remaster_e2e_test.py --skip-build --only newgame,sea_battle
    python3 tools/dos_re/remaster_e2e_test.py --skip-build --only heroes,mobile

Runs against a production build served by `vite preview` on port 4175 (strictPort), so no
dev-server HMR can ever reload a page mid-game. Sessions run STRICTLY SEQUENTIALLY (one
emulator at a time).

Groups:
  newgame   : Catalina New Game via UI clicks (hero 1 -> confirm -> default name -> prologue ->
              Sevilla), Inn sleep via UI (real day advance), Market buy -> DOS trade fallback ->
              ESC back to oil menu, Tab Info Drawer toggle, Save to slot #10 with byte-verified
              KOUKAI2.DAT update, IndexedDB sync check, full page reload, load restored save
              back into Catalina's game (browser persistence end-to-end).
  heroes    : All 6 protagonists through the remaster UI New Game flow -> correct mother port ->
              first-door (market) opening story text -> back to town/facility.
  sea_battle: Factory slot 6 (Joao, Kochi) loaded via UI ledger -> harbor UI depart -> compass
              sailing + sea command menu -> dock back via UI -> depart -> F3 UI battle -> fleet
              list on DOS fallback + virtual gamepad button click -> naval battle hex UI
              (move -> ESC -> facing confirm -> 攻擊 -> target cursor -> duel question) -> duel
              on Renaissance deck (click 3-move cards) -> spoils chain verifying DOS fallback is
              visible for every name grid / numeric pad / list / cargo screen -> back at sea.
              (Only test-only injections are fleet adjacency and enemy crew setup, exactly like
              battle_test.py; every menu/choice/turn is driven through the game's own inputs.)
  mobile    : Mobile portrait (390x844, touch) and mobile landscape (844x390, touch) layouts,
              touch-tap UI navigation, virtual gamepad D-pad taps moving a DOS list cursor.

Writes out/remaster_e2e/report.json and screenshots under out/remaster_e2e/. Exit code 1 on
any failed check or console/page error.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
GAME = os.path.join(ROOT, "game")
OUT = os.path.join(ROOT, "out", "remaster_e2e")
PORT = 4175
ORIGIN = f"http://127.0.0.1:{PORT}"

ESC, ENTER, UP, DOWN, LEFT, RIGHT = 256, 257, 265, 264, 263, 262
KEY_MAP = {"enter": ENTER, "esc": ESC, "up": UP, "down": DOWN, "left": LEFT, "right": RIGHT, "space": 32}

# Test-only fleet-table injection constants (same as battle_test.py)
FLEET_TABLE, PLAYER_RECORD, FLEET_SIZE = 0x2E76, 0xC2D4, 0x85
NUMBER_TRIES = (("enter",), ("1", "0", "enter"), ("f1", "enter"), ("f2", "enter"),
                ("5", "0", "enter"), ("9", "9", "9", "enter"), ("f3", "enter"), ("f4", "enter"))
DOS_KEY_CODES = {"enter": ENTER, "esc": ESC, "up": UP, "down": DOWN, "left": LEFT, "right": RIGHT,
                 **{str(i): 48 + i for i in range(10)},
                 "f1": 290, "f2": 291, "f3": 292, "f4": 293}

HEROES = [
    (0, "約翰", 0, "里斯本"),
    (1, "卡特琳娜", 1, "塞維爾"),
    (2, "奧托", 29, "倫敦"),
    (3, "恩斯特", 33, "阿母斯特丹"),
    (4, "皮耶德", 8, "熱那亞"),
    (5, "阿蘭", 2, "伊斯坦堡"),
]


def norm(s: str) -> str:
    return "".join(ch for ch in (s or "") if not ch.isspace())


class Env:
    def __init__(self, pw, origin: str):
        self.pw = pw
        self.origin = origin
        self.browser = pw.chromium.launch(headless=True)
        self.results: list[dict] = []
        self.report_extra: dict = {}
        os.makedirs(OUT, exist_ok=True)

    def close(self):
        self.browser.close()

    def check(self, group: str, name: str, ok: bool, detail: str = ""):
        entry = {"group": group, "name": name, "ok": bool(ok), "detail": detail}
        self.results.append(entry)
        print(f"[{'PASS' if ok else 'FAIL'}] ({group}) {name} {('— ' + detail[:220]) if detail else ''}", flush=True)


class PD:
    """Driver for one remaster page (separate browser context per PD)."""

    def __init__(self, env: Env, query: str = "", width: int = 1280, height: int = 720, touch: bool = False, mobile: bool = False, context=None):
        self.env = env
        self.group = "general"
        self.own_context = context is None
        if context is not None:
            self.ctx = context
        else:
            self.ctx = env.browser.new_context(
                viewport={"width": width, "height": height},
                has_touch=touch, is_mobile=mobile,
                device_scale_factor=1,
            )
        self.page = self.ctx.new_page()
        self.errors: list[str] = []
        self.page.on("pageerror", lambda e: self.errors.append(f"[pageerror] {e}"))
        self.page.on("console", lambda m: self.errors.append(f"[console.error] {m.text}") if m.type == "error" else None)
        self.page.goto(env.origin + "/" + (f"?{query}" if query else ""), wait_until="load")

    def close(self):
        if self.own_context:
            self.ctx.close()
        else:
            self.page.close()

    def shot(self, name: str):
        self.page.screenshot(path=os.path.join(OUT, f"{name}.png"))

    def snap(self) -> dict:
        return self.page.evaluate("() => window.__REMASTER__.getSnapshot()")

    def eval(self, js: str, arg=None):
        return self.page.evaluate(js, arg) if arg is not None else self.page.evaluate(js)

    def wait_js(self, js: str, timeout: float = 30.0, poll: float = 0.25):
        t0 = time.time()
        while time.time() - t0 < timeout:
            try:
                if self.eval(js):
                    return True
            except Exception:
                pass
            time.sleep(poll)
        return False

    def tap(self, code: int, hold_ms: int = 80):
        self.page.evaluate("([c, h]) => { const ci = window.__DOS__.ci; ci.sendKeyEvent(c, true); return new Promise(r => setTimeout(r, h)).then(() => ci.sendKeyEvent(c, false)); }", [code, hold_ms])

    def press_key_name(self, name: str):
        self.tap(DOS_KEY_CODES[name], 80)
        time.sleep(0.25)

    def boot_title(self, timeout: float = 95.0) -> bool:
        t0 = time.time()
        ok = self.wait_js(
            "() => window.__REMASTER__ && window.__REMASTER__.isBootCompleted()"
            " && window.__REMASTER__.getSnapshot().scene === 'title'"
            " && window.__REMASTER__.getSnapshot().menu.open"
            " && window.__REMASTER__.getSnapshot().menu.verified",
            timeout,
        )
        self.boot_seconds = round(time.time() - t0, 2)
        return ok

    def click_menu_label(self, needle: str, selector: str = "#title-menu-box, #facility-menu") -> bool:
        js = """([sel, needle]) => {
            const norm = (s) => (s || '').replace(/\\s/g, '');
            const roots = document.querySelectorAll(sel);
            for (const r of roots) {
                const btn = [...r.querySelectorAll('.menu-item')].find(b => norm(b.textContent).includes(norm(needle)));
                if (btn && !btn.disabled) { btn.click(); return true; }
            }
            return false;
        }"""
        return bool(self.eval(js, [selector, needle]))

    def press_confirmed(self, code: int, settle: float = 0.35) -> bool:
        """Mirror Driver.press: tap a key through the page and wait until TSR key_raw hook count changes."""
        ok = self.eval("""async (code) => {
            const obs = window.__DOS__.observer;
            if (!obs || !obs.armed) return false;
            const before = obs.hookHits('key_raw');
            void window.__REMASTER__.tapKey(code);
            const t0 = performance.now();
            while (performance.now() - t0 < 1100) {
                if (obs.hookHits('key_raw') !== before) return true;
                await new Promise(r => setTimeout(r, 35));
            }
            return false;
        }""", code)
        time.sleep(settle)
        return bool(ok)

    def advance_once(self):
        # Prefer clicking our Renaissance dialogue box if visible; story choice menus click UI buttons
        if self.page.query_selector("#dialogue-box"):
            try:
                self.page.click("#dialogue-box", timeout=1200)
                time.sleep(0.85)
                return
            except Exception:
                pass
        if self.page.query_selector("#duel-log"):
            try:
                self.page.click("#duel-log", timeout=800)
                time.sleep(0.6)
                return
            except Exception:
                pass
        s = self.snap()
        if s["scene"] == "story" and s["menu"]["open"] and s["menu"]["verified"]:
            btns = self.page.query_selector_all("#facility-menu .menu-item:not(:disabled)")
            if btns:
                try:
                    btns[0].click(timeout=1200)
                    time.sleep(1.0)
                    return
                except Exception:
                    pass
        self.tap(ENTER, 80)
        time.sleep(0.85)

    def wait_facility_menu(self, scene_name: str, count: int, timeout: float = 65.0) -> bool:
        """Passively wait for a verified top menu inside a facility. NEVER press Enter into a facility menu."""
        t0 = time.time()
        last_key = 0.0
        while time.time() - t0 < timeout:
            s = self.snap()
            if (s["scene"] == scene_name and s["covered"] and s["menu"]["open"] and s["menu"]["verified"]
                    and s["menu"]["items"] and len(s["menu"]["items"]) == count):
                return True
            # Only advance pure story / non-menu text boxes before menu opens (never inside facility menu loop)
            now = time.time()
            if (s["scene"] == "story" or (s["waitState"]["boxWaiting"] and not s["menu"]["open"] and not s["menuHandlerOnStack"])) and now - last_key > 1.35:
                last_key = now
                if self.page.query_selector("#dialogue-box"):
                    self.advance_once()
                else:
                    self.press_confirmed(ENTER, 0.6)
            else:
                time.sleep(0.35)
        s = self.snap()
        return s["scene"] == scene_name and s["menu"]["open"] and s["menu"]["verified"] and len(s["menu"]["items"]) == count

    def advance_until(self, js_pred: str, timeout: float = 90.0) -> bool:
        t0 = time.time()
        while time.time() - t0 < timeout:
            if self.wait_js(js_pred, timeout=0.4, poll=0.2):
                return True
            # Never press Enter blindly while already inside a facility waiting for its menu to draw:
            # pressing Enter right as menu_loop starts would select cursor item 0 (e.g. Harbor 出航!).
            st = self.snap()
            in_fac_menu_pending = st["scene"] in (
                "harbor", "market", "tavern", "shipyard", "inn", "palace", "guild", "bank", "shop", "church", "fortune_teller", "npc_house"
            ) and not st["waitState"]["boxWaiting"] and st["scene"] != "story"
            in_menu_or_prompt = bool(st["menu"]["open"] or st.get("yesNoPrompt")) or st["scene"] in ("title", "command_menu", "system_menu")
            if in_fac_menu_pending or in_menu_or_prompt:
                time.sleep(0.35)
                continue
            self.advance_once()
        return False

    def do_new_game(self, hero_idx: int) -> bool:
        def fail(stage: str) -> bool:
            self.last_fail = stage
            try:
                self.shot(f"ng_fail_{hero_idx}_{stage}")
            except Exception:
                pass
            st = self.snap()
            self.last_fail_detail = f"stage={stage} scene={st['scene']} covered={st['covered']} fb={st['fallbackKind']}/{st['fallbackReason']} mc={st['menu']['count']} mi={st['menu']['cursor']} mOpen={st['menu']['open']} ng={st['newGame'] and {k: st['newGame'][k] for k in ('stage','ready','selectedHero')}}"
            print(f"   do_new_game({hero_idx}) FAILED at {self.last_fail_detail}", flush=True)
            return False

        self.last_fail = ""
        self.ng_forbidden_seen = False
        self.ng_direct_seconds = None
        self.ng_default_name = ""
        if not self.click_menu_label("開始新航海", "#title-menu-box"):
            return fail("click_start_new")
        if not self.wait_js("() => { const n = window.__REMASTER__.getSnapshot().newGame; return n && n.stage === 'pick_hero' && n.ready; }", 25):
            return fail("wait_pick_hero")
        time.sleep(0.3)
        # Spy that NO legacy rename modal or confirm overlay is ever mounted during one-click flow
        self.eval("""() => {
            window.__ngForbiddenSeen = false;
            const w = window;
            if (w.__ngSpyObs) w.__ngSpyObs.disconnect();
            w.__ngSpyObs = new MutationObserver(() => {
                if (document.querySelector('#btn-keep-default-name') || document.querySelector('.hero-confirm-panel')
                    || document.querySelector('#btn-custom-name-dos') || document.querySelector('#btn-ng-confirm-yes')) {
                    w.__ngForbiddenSeen = true;
                }
            });
            const root = document.getElementById('ui-layer') || document.body;
            w.__ngSpyObs.observe(root, {childList: true, subtree: true});
        }""")
        t0 = time.time()
        try:
            self.page.click(f'.hero-card[data-hero-index="{hero_idx}"]', timeout=8000)
        except Exception:
            return fail("click_hero_card")
        # PASSIVE wait: our startNewGameDirect macro drives every step via confirmed keys itself.
        # Do NOT call advance_once() here (would race Enter into name grid / confirm prompts).
        ok = self.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.covered && s.waitState.townFree && !s.newGame; }", timeout=135, poll=0.5)
        self.ng_direct_seconds = round(time.time() - t0, 2)
        self.ng_forbidden_seen = bool(self.eval("() => !!window.__ngForbiddenSeen"))
        self.ng_default_name = self.snap()["hud"]["heroName"]
        if not ok:
            return fail("prologue_to_town")
        return True

    def ensure_free_town(self, timeout: float = 25.0) -> bool:
        """Exit unexpected facility menus / command menus via ESC until free town loop."""
        t0 = time.time()
        while time.time() - t0 < timeout:
            s = self.snap()
            if s["scene"] == "port" and s["waitState"]["townFree"] and s["covered"]:
                return True
            if s["scene"] == "story" or s["waitState"]["boxWaiting"]:
                self.advance_once()
                continue
            # facility menu open or menu open or stuck prompt -> ESC
            self.tap(ESC, 80)
            time.sleep(0.9)
        s = self.snap()
        return s["scene"] == "port" and s["waitState"]["townFree"]

    def walk_to_door_via_ui(self, door_id: int, target_scenes: tuple[str, ...], timeout: float = 110.0,
                            max_story_events: int = 4, collect_lines: list[str] | None = None) -> str:
        """Walk to door with real arrow keys via UI buttons; page pure story boxes like a player at
        human cadence (never blind-spam Enter into menus), stop cleanly once a target scene is reached
        or if too many non-entering story detours repeat."""
        t_end = time.time() + timeout
        last_re_nav = 0.0
        last_esc = 0.0
        last_adv = 0.0
        story_episodes = 0
        in_story_prev = False
        while time.time() < t_end:
            s = self.snap()
            sc = s["scene"]
            if collect_lines is not None and (sc == "story" or s["waitState"]["boxWaiting"]):
                for ln in s["dialogue"]["lines"]:
                    if ln and ln not in collect_lines:
                        collect_lines.append(ln)
            if sc in target_scenes:
                return sc
            if sc == "story":
                if not in_story_prev:
                    story_episodes += 1
                    in_story_prev = True
                    if story_episodes > max_story_events:
                        return sc
                if s["menu"]["open"]:
                    now = time.time()
                    if now - last_adv > 1.3 and s["menu"]["verified"]:
                        last_adv = now
                        self.advance_once()
                elif s["waitState"]["boxWaiting"] or self.page.query_selector("#dialogue-box"):
                    now = time.time()
                    if now - last_adv > 1.1:
                        last_adv = now
                        self.advance_once()
                else:
                    time.sleep(0.35)
                continue
            in_story_prev = False
            if s["waitState"]["boxWaiting"] and sc == "port":
                now = time.time()
                if now - last_adv > 1.1:
                    last_adv = now
                    self.advance_once()
                continue
            # Unexpected facility entry (e.g. slid into another door): leave via ESC
            if sc in ("inn", "tavern", "harbor", "shipyard", "palace", "guild", "bank", "shop", "church", "fortune_teller", "npc_house") and sc not in target_scenes:
                if time.time() - last_esc > 1.4:
                    last_esc = time.time()
                    self.page.keyboard.press("Escape")
                time.sleep(0.4)
                continue
            # Command / system menu open while we want to walk: close with ESC
            if sc in ("command_menu", "system_menu", "info_menu", "fleet_menu") and sc not in target_scenes:
                if time.time() - last_esc > 1.4:
                    last_esc = time.time()
                    self.page.keyboard.press("Escape")
                time.sleep(0.4)
                continue
            r_active = self.eval("() => !!window.__REMASTER__.getAutoWalkRoute()")
            now = time.time()
            if not r_active and sc == "port" and s["waitState"]["townFree"] and now - last_re_nav > 2.6:
                last_re_nav = now
                clicked = self.eval("""(id) => {
                    const b = document.querySelector(`.town-nav-btn[data-door-id="${id}"]`);
                    if (b && !b.disabled) { b.click(); return true; }
                    return false;
                }""", door_id)
                if not clicked:
                    self.eval("(id) => window.__REMASTER__.navigateToDoor(id)", door_id)
            time.sleep(0.5)
        return self.snap()["scene"]

    def follow_door_episode(self, door_id: int, facility_scene: str | None, timeout: float = 100.0) -> tuple[bool, bool, list[str]]:
        """Navigate to door_id via UI rail; read through at most one door story episode via UI dialogue
        clicks, collecting dialogue lines surfaced by the remaster model. Returns
        (entered_facility, story_seen, lines). Stops when either facility opens or episode finishes back in port."""
        lines: list[str] = []
        t_end = time.time() + timeout
        last_nav = 0.0
        last_adv = 0.0
        story_seen = False
        in_story = False
        t_free_after_story = 0.0
        while time.time() < t_end:
            s = self.snap()
            sc = s["scene"]
            for ln in s["dialogue"]["lines"]:
                if ln and ln not in lines:
                    lines.append(ln)
            if facility_scene and sc == facility_scene:
                return True, story_seen, lines
            if sc == "story":
                story_seen = True
                in_story = True
                now = time.time()
                if s["menu"]["open"]:
                    if now - last_adv > 1.3 and s["menu"]["verified"]:
                        last_adv = now
                        self.advance_once()
                elif now - last_adv > 1.1 and (s["waitState"]["boxWaiting"] or self.page.query_selector("#dialogue-box")):
                    last_adv = now
                    self.advance_once()
                time.sleep(0.3)
                continue
            if in_story and sc == "port":
                if s["waitState"]["townFree"] and not s["waitState"]["boxWaiting"]:
                    if t_free_after_story == 0.0:
                        t_free_after_story = time.time()
                    elif time.time() - t_free_after_story > 1.3:
                        return False, True, lines
                else:
                    t_free_after_story = 0.0
                    if s["waitState"]["boxWaiting"] and time.time() - last_adv > 1.15:
                        last_adv = time.time()
                        self.advance_once()
                        continue
                time.sleep(0.3)
                continue
            r_active = self.eval("() => !!window.__REMASTER__.getAutoWalkRoute()")
            now = time.time()
            # Street/door text box before scene label switches to 'story' (or non-story port bubble):
            # without this a boxWaiting frame on 'port' with townFree=false fell through every branch and idled 110s.
            if sc == "port" and not in_story and not s["menu"]["open"] and s["waitState"]["boxWaiting"] and not r_active:
                if now - last_adv > 1.15:
                    last_adv = now
                    self.advance_once()
                time.sleep(0.35)
                continue
            if not r_active and sc == "port" and s["waitState"]["townFree"] and now - last_nav > 2.6:
                last_nav = now
                clicked = self.eval("""(id) => {
                    const b = document.querySelector(`.town-nav-btn[data-door-id="${id}"]`);
                    if (b && !b.disabled) { b.click(); return true; }
                    return false;
                }""", door_id)
                if not clicked:
                    self.eval("(id) => window.__REMASTER__.navigateToDoor(id)", door_id)
            time.sleep(0.4)
        return False, story_seen, lines

    def to_command_system_item(self, item_label: str) -> bool:
        """From free town, open F4 -> 功能 -> given system_menu item via UI clicks.
        Waits on verified menu content/count (never fragile 3-frame-debounced `scene` string equality during
        rapid submenu replacement) and logs exact step + live state on failure."""
        if not self.ensure_free_town(20):
            print(f"   to_command_system_item({item_label}): ensure_free_town failed sc={self.snap()['scene']}", flush=True)
            return False
        if not self.wait_js("() => { const b = document.getElementById('town-save-btn'); return !!(b && b.getBoundingClientRect().width > 0) && !window.__REMASTER__.isFallbackVisible(); }", 10):
            print(f"   to_command_system_item({item_label}): town-save-btn not clickable fvis={self.eval('() => window.__REMASTER__.isFallbackVisible()')}", flush=True)
            return False
        try:
            self.page.locator("#town-save-btn").click(timeout=3000)
        except Exception:
            self.eval("() => { const b = document.getElementById('town-save-btn'); if (b) b.click(); }")
        cm_ok = self.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.verified && s.menu.count === 6 && s.menu.items.some(t => t.replace(/\\s+/g,'') === '功能'); }", 12)
        if not cm_ok:
            s = self.snap()
            print(f"   to_command_system_item({item_label}): F4 menu not ready sc={s['scene']} mo={s['menu']['open']} mver={s['menu']['verified']} mc={s['menu']['count']} items={s['menu']['items']} st={self.eval('() => window.__DOS__.observer.stack().slice(0,6)')}", flush=True)
            return False
        try:
            self.page.locator('#facility-menu .menu-item[data-menu-index="5"]').first.click(timeout=3500)
        except Exception:
            self.click_menu_label("功能", "#facility-menu")
        sm_ok = self.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); const c = s.menu.items.map(t => t.replace(/\\s+/g,'')); return s.menu.open && s.menu.verified && s.menu.count === 4 && c.includes('儲存檔案') && c.includes('環境設定'); }", 12)
        if not sm_ok:
            s = self.snap()
            print(f"   to_command_system_item({item_label}): 功能 sub-menu not ready sc={s['scene']} mo={s['menu']['open']} mver={s['menu']['verified']} mc={s['menu']['count']} items={s['menu']['items']} macro={self.eval('() => window.__REMASTER__.isMenuMacroActive()')}", flush=True)
            return False
        sv_idx = self.eval("() => window.__REMASTER__.getSnapshot().menu.items.findIndex(t => t.replace(/\\s+/g,'') === " + json.dumps(item_label.replace(" ", "")) + ")")
        if sv_idx is None or sv_idx < 0:
            sv_idx = self.eval("() => window.__REMASTER__.getSnapshot().menu.items.findIndex(t => t.includes(" + json.dumps(item_label[:2]) + "))")
        try:
            self.page.locator(f'#facility-menu .menu-item[data-menu-index="{sv_idx}"]').first.click(timeout=3500)
            return True
        except Exception:
            return bool(self.click_menu_label(item_label, "#facility-menu"))


# ----------------------------------------------------------------------------------------------
# Group 1: New Game Catalina + facilities + save persistence across reload
# ----------------------------------------------------------------------------------------------
def harbor_depart_to_sea(pd: PD, timeout: float = 60.0, tag: str = "") -> bool:
        # Harbor 出航 -> oil/DOS '能航行N天，出發嗎？' yes/no -> sea. Never interleave competing input streams
        # on the same prompt: each button gets its own generous cooldown (selectMenuItem itself dedups in-flight
        # same-item macros so clicks never cancel each other, but independent cooldowns avoid extra state churn).
        last_click_out = 0.0
        last_yes_click = 0.0
        last_key = 0.0
        last_detail = ""
        last_mr_change = time.time()
        last_mr_seen = 0
        h0 = pd.eval("() => { const o = window.__DOS__.observer; return [o.hookHits('key_raw'), o.hookHits('menu_result'), o.hookHits('menu_open')]; }")
        last_mr_seen = h0[1]
        pd.click_menu_label("出航", "#facility-menu")
        last_click_out = time.time()
        t0 = time.time()
        while time.time() - t0 < timeout:
            s = pd.snap()
            if s["scene"] == "sea" and s["hud"]["portIndex"] == 0xFF and s["covered"]:
                return True
            now = time.time()
            b0dis = pd.eval("() => { const b = document.querySelector('#facility-menu .menu-item[data-menu-index=\"0\"]'); return b ? { dis: b.disabled, txt: b.textContent } : null; }")
            hooks = pd.eval("() => { const o = window.__DOS__.observer; return [o.hookHits('key_raw'), o.hookHits('menu_result'), o.hookHits('menu_open'), o.stack().slice(0, 10)]; }")
            macro_act = pd.eval("() => window.__REMASTER__.isMenuMacroActive()")
            if hooks[1] != last_mr_seen:
                last_mr_seen = hooks[1]
                last_mr_change = now
            last_detail = f"sc={s['scene']} mc={s['menu']['count']} mi={s['menu']['cursor']} open={s['menu']['open']} kind={s['menu']['kind']} mver={s['menu']['verified']} dm={s['menu']['disabledMask']} b0={b0dis} yno={s.get('yesNoPrompt')} cov={s['covered']} fb={s['fallbackKind']}/{s['fallbackReason']} dkr={hooks[0]-h0[0]} dmr={hooks[1]-h0[1]} macro={macro_act} stack={hooks[3]}"
            if (s["scene"] == "harbor" and s["menu"]["open"] and s["menu"]["count"] == 3
                    and not s.get("yesNoPrompt") and not s["waitState"]["boxWaiting"]):
                if now - last_mr_change > 8.0 and not macro_act and s["menu"]["cursor"] == 0:
                    last_mr_change = now
                    pd.tap(ENTER, 85)
                    time.sleep(1.2)
                    continue

            # Harbor top 3-item menu showing AND not in yes/no prompt -> click 出航 again after a quiet gap
            if (s["scene"] == "harbor" and s["menu"]["open"] and s["menu"]["count"] == 3
                    and not s.get("yesNoPrompt") and not s["waitState"]["boxWaiting"]):
                if now - last_click_out > 5.0:
                    last_click_out = now
                    try:
                        pd.page.locator('#facility-menu .menu-item[data-menu-index="0"]').first.click(timeout=1800)
                    except Exception:
                        pd.click_menu_label("出航", "#facility-menu")
                    time.sleep(1.0)
                else:
                    time.sleep(0.35)
                continue

            # Oil yes/no buttons (mounted on oil-covered prompt): single Playwright click per cooldown, never raw ENTER
            if pd.page.query_selector("#btn-yesno-yes") and pd.page.is_visible("#btn-yesno-yes"):
                if now - last_yes_click > 4.0 and not s["waitState"]["boxWaiting"]:
                    last_yes_click = now
                    try:
                        pd.page.click("#btn-yesno-yes", timeout=1500)
                    except Exception:
                        pass
                    time.sleep(1.2)
                else:
                    time.sleep(0.35)
                continue

            # DOS-context yes/no (no oil #btn-yesno-yes mounted): answer with confirmed Enter only when menu_loop live
            if s["menu"]["open"] and s["menu"]["count"] == 2 and s["menu"]["kind"] == "yesno":
                in_menu_loop = pd.eval("() => window.__OBS__.stack().slice(0, 24).some(f => f.startsWith('0FEA:3F') && parseInt(f.split(':')[1], 16) >= 0x3f50 && parseInt(f.split(':')[1], 16) < 0x3f70)")
                if in_menu_loop and now - last_key > 3.0:
                    last_key = now
                    pd.press_confirmed(ENTER, 0.8)
                else:
                    time.sleep(0.3)
                continue

            # story / text page before departure
            if s["scene"] == "story" or s["waitState"]["boxWaiting"]:
                if now - last_key > 1.8:
                    last_key = now
                    pd.advance_once()
                time.sleep(0.3)
                continue
            time.sleep(0.4)
        print(f"   depart_harbor_to_sea({tag}) timeout detail: {last_detail}", flush=True)
        return False


def group_newgame(env: Env):
    g = "newgame"
    pd = PD(env, query="")  # NO nosave: exercises real IndexedDB persistence!
    pd.group = g
    try:
        env.check(g, "auto-boot root '/' to verified covered title (saves enabled)", pd.boot_title())
        env.check(g, "fast direct MAIN.EXE boot skips OPEN.EXE intro and reaches verified title (< 20s)", (getattr(pd, 'boot_seconds', 999) is not None and pd.boot_seconds < 20.0), f"bootSeconds={getattr(pd, 'boot_seconds', None)}")
        s = pd.snap()
        env.check(g, "title menu has exact 4 items (no phantom 5th)", len(s["menu"]["items"]) == 4 and "繼續" in norm(s["menu"]["items"][0]), str(s["menu"]["items"]))
        pd.shot("ng_01_title")

        ok = pd.do_new_game(1)
        s = pd.snap()
        env.check(g, "Catalina (hero 1) New Game via UI -> Sevilla port 1, townFree", ok and s["hud"]["portIndex"] == 1 and s["hud"]["heroIndex"] == 1 and "卡特琳娜" in s["hud"]["heroName"],
                  f"port={s['hud']['portIndex']} {s['hud']['portName']} hero={s['hud']['heroIndex']} {s['hud']['heroName']}")
        env.check(g, "one-click hero card uses default name with zero rename/confirm modals (< 60s to port)", ok and not pd.ng_forbidden_seen and pd.ng_default_name == "卡特琳娜・艾蘭茨" and (pd.ng_direct_seconds is not None and pd.ng_direct_seconds < 60.0),
                  f"defaultName={pd.ng_default_name} forbiddenModal={pd.ng_forbidden_seen} elapsed={pd.ng_direct_seconds}s")
        pd.shot("ng_02_sevilla_port")
        if not ok or not s.get("town"):
            # Never continue sending walk/menu keys into an unfinished New Game flow
            env.check(g, "newgame aborted cleanly after failed New Game flow (subsequent steps skipped safely)", False)
            return

        # Inn (door 4) is open 24h per disassembled table
        inn_door = next((d for d in s["town"]["doors"] if d["doorId"] == 4), None)
        env.check(g, "Inn door marked open 24h in UI hint model (matches 0xB8C0)", inn_door is not None and inn_door["isOpen"] is True)

        before_day = s["hud"]["day"]
        t_inn0 = time.time()
        reached = pd.walk_to_door_via_ui(4, ("inn",), timeout=100)
        inn_elapsed = time.time() - t_inn0
        # advance inn greeting until menu open verified
        inn_menu = pd.wait_facility_menu("inn", 3, timeout=65)
        env.check(g, "instant-moved into Inn and got verified menu (閒聊/支持度/就寢)", reached == "inn" and inn_menu,
                  f"reached={reached} items={pd.snap()['menu']['items']}")
        env.check(g, "clicking town nav instant-moves adjacent and steps into Inn fast (< 8s vs multi-tile walk)",
                  reached == "inn" and inn_menu and inn_elapsed < 8.0, f"elapsed={inn_elapsed:.2f}s reached={reached}")
        pd.shot("ng_03_inn_menu")

        pd.click_menu_label("就寢", "#facility-menu")
        slept = pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.covered && s.waitState.townFree; }", timeout=60)
        s_after = pd.snap()
        day_delta = (s_after["hud"]["day"] - before_day) % 30
        env.check(g, "clicking 就寢 advances to next morning via original mechanic", slept and day_delta == 1 and s_after["hud"]["timeText"] == "08:00",
                  f"day {before_day} -> {s_after['hud']['day']} time={s_after['hud']['timeText']} slept={slept}")
        pd.shot("ng_04_after_inn_sleep")

        # Closed-door instant travel: fortune teller door 11 opens only h >= 16 (closed at 08:00).
        # Hero position must jump adjacent to door 11, kernel must REFUSE entry (hours rule), town must recover.
        ft_door = next((d for d in (s_after.get("town") or {}).get("doors", []) if d["doorId"] == 11), None)
        closed_pos_ok = False
        closed_refused_ok = False
        ft_detail = ""
        if ft_door and not ft_door["isOpen"]:
            try:
                pd.page.click('.town-nav-btn[data-door-id="11"]', timeout=5000)
            except Exception:
                pd.eval("() => window.__REMASTER__.navigateToDoor(11)")
            t_ft0 = time.time()
            saw_ft_enter = False
            best_d = 9999
            while time.time() - t_ft0 < 6.0:
                sf = pd.snap()
                if sf["scene"] in ("fortune_teller", "fortune") or (sf.get("scenes") and "fortune_teller" in sf["scenes"]):
                    saw_ft_enter = True
                if sf.get("town"):
                    best_d = min(best_d, abs(sf["town"]["playerX"] - ft_door["x"]) + abs(sf["town"]["playerY"] - ft_door["y"]))
                if sf.get("town") and (abs(sf["town"]["playerX"] - ft_door["x"]) + abs(sf["town"]["playerY"] - ft_door["y"])) <= 4 and (sf["waitState"]["townFree"] or sf["waitState"]["boxWaiting"]):
                    break
                time.sleep(0.15)
            closed_pos_ok = best_d <= 4
            closed_refused_ok = (not saw_ft_enter) and (pd.snap()["scene"] == "port")
            # Cleanly dismiss any closed-door notice box back to free town before continuing main story
            t_rc = time.time()
            while time.time() - t_rc < 20.0:
                sr = pd.snap()
                if sr["scene"] == "port" and sr["waitState"]["townFree"] and not sr["waitState"]["boxWaiting"]:
                    break
                pd.advance_once()
            ft_detail = f"bestDist={best_d} sawFortuneScene={saw_ft_enter} endScene={pd.snap()['scene']} townFree={pd.snap()['waitState']['townFree']}"
        else:
            ft_detail = f"door 11 missing or unexpectedly open: {ft_door}"
        env.check(g, "instant jump to closed door 11 lands next to it and kernel hours rule refuses entry",
                  closed_pos_ok and closed_refused_ok, ft_detail)

        # Catalina Ch.1 authentic flow: Market door triggers Sandor hint event; follow it to HQ (door 7),
        # then return to Market -> brief comfort cutscene -> market opens. All via remaster UI + real keys.
        # Verify instant entry stops immediately when door story triggers and NEVER pages dialogue itself.
        try:
            pd.page.click('.town-nav-btn[data-door-id="0"]', timeout=5000)
        except Exception:
            pd.eval("() => window.__REMASTER__.navigateToDoor(0)")
        st_seen_early = False
        st_untouched_ok = False
        st_early_detail = ""
        t_st0 = time.time()
        # Door story box can display kernel story lines while `scene` is still 'port' (before scene label switches to
        # 'story' or on hint-only branch). Both count as authentic story trigger as long as instantTo cleared route
        # and left the text box untouched for 1.6s with zero keys sent from the player/test.
        while time.time() - t_st0 < 12.0:
            ss = pd.snap()
            on_story_box = ss["scene"] == "story" or (
                ss["scene"] == "port" and ss["waitState"]["boxWaiting"] and not ss["waitState"]["townFree"] and not ss["menu"]["open"]
            )
            if on_story_box:
                st_seen_early = True
                route_cleared = not pd.eval("() => !!window.__REMASTER__.getAutoWalkRoute()")
                l_before = list(ss["dialogue"]["lines"])
                time.sleep(1.6)  # send zero keys: player must be the one to advance story
                ss2 = pd.snap()
                l_after = list(ss2["dialogue"]["lines"])
                still_open = ss2["scene"] == "story" or (
                    ss2["scene"] == "port" and ss2["waitState"]["boxWaiting"] and not ss2["waitState"]["townFree"]
                )
                st_untouched_ok = (route_cleared and still_open and l_before == l_after and len(l_after) > 0)
                st_early_detail = f"routeCleared={route_cleared} stillOpen={still_open} unchanged={l_before == l_after} sc={ss2['scene']} sample={l_after[:3]}"
                break
            if ss["scene"] == "market":
                st_early_detail = "entered market directly without story"
                break
            time.sleep(0.2)
        env.check(g, "instant step onto Market door stops on original story and leaves dialogue untouched for player",
                  st_seen_early and st_untouched_ok, st_early_detail or f"timeout scene={pd.snap()['scene']}")
        m_in1, st1_seen, m_lines1 = pd.follow_door_episode(0, "market", timeout=100)
        m_join1 = norm(" ".join(m_lines1))
        env.check(g, "post-sleep walk to Market door triggers original door event (or opens market)",
                  (m_in1 or st1_seen) and (m_in1 or any(len(norm(l)) >= 6 for l in m_lines1)),
                  f"inMarket={m_in1} story={st1_seen} sampleLines={m_lines1[:4]}")
        pd.shot("ng_04b_market_hint_story")
        if not m_in1:
            hq_in, hq_story, hq_lines = pd.follow_door_episode(7, None, timeout=120)
            hq_join = norm(" ".join(hq_lines))
            env.check(g, "followed Sandor hint to HQ door 7 via UI and saw Michuro HQ story text in remaster dialogue",
                      (hq_in or hq_story) and any(k in hq_join for k in ("米邾羅", "艾澤格", "桑多", "司令")) and len(hq_lines) >= 2,
                      f"hqIn={hq_in} hqStory={hq_story} nLines={len(hq_lines)} sample={hq_lines[:4]}")
            pd.shot("ng_04c_hq_story")
        # Now walk to Market: pre-entry comfort cutscene may play once, then market menu opens
        m_lines2: list[str] = []
        m_scene = pd.walk_to_door_via_ui(0, ("market",), timeout=110, max_story_events=3, collect_lines=m_lines2)
        m_ok = pd.wait_facility_menu("market", 4, timeout=65)
        env.check(g, "after following plot hint, walked into Market and got verified 4-item menu", m_scene == "market" and m_ok,
                  f"scene={pd.snap()['scene']} items={pd.snap()['menu']['items']} preLines={m_lines2[:3]}")
        if m_ok:
            st_m = pd.snap()
            buy_disabled_dos = bool(st_m["menu"]["disabledMask"] & 0x03)
            buy_disabled_dom = pd.eval("() => [...document.querySelectorAll('#facility-menu .menu-item')].slice(0,2).every(b => b.disabled)")
            env.check(g, "no-ship Market disables 買進/賣出 in UI exactly like kernel list_fleet_ships",
                      buy_disabled_dos and buy_disabled_dom, f"mask={hex(st_m['menu']['disabledMask'])}")
            pd.click_menu_label("物價", "#facility-menu")
            lp_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !!s.listPicker && s.covered && s.fallbackKind === 'none' && !!document.getElementById('list-picker'); }", 20)
            time.sleep(0.8)
            pd.shot("ng_05_market_price_list_oil")
            st_lp = pd.snap()
            env.check(g, "Market 物價 opens oil ListPicker (list_menu) with covered UI and no DOS fallback",
                      bool(lp_ok and st_lp.get("listPicker") and st_lp["covered"] and pd.eval("() => !window.__REMASTER__.isFallbackVisible()")),
                      f"fb={st_lp['fallbackKind']} scene={st_lp['scene']} lp={bool(st_lp.get('listPicker'))}")
            lp_rows = pd.eval("""() => ({
                count: document.querySelectorAll('#list-picker .lp-row').length,
                nonEmpty: [...document.querySelectorAll('#list-picker .lp-text')].filter(e => (e.textContent || '').trim().length > 0 && (e.textContent || '').trim() !== '…').length,
                hasEsc: !!document.querySelector('#list-picker .sub-esc-btn'),
            })""")
            env.check(g, "ListPicker renders list rows with reconstructed text and clean ESC button",
                      lp_rows["count"] >= 2 and lp_rows["hasEsc"] and lp_rows["nonEmpty"] >= 1,
                      str(lp_rows))
            t0 = time.time()
            while time.time() - t0 < 35:
                st = pd.snap()
                if st["scene"] == "market" and st["covered"] and st["menu"]["open"] and st["menu"]["verified"]:
                    break
                if st["scene"] == "port" and st["waitState"]["townFree"]:
                    break
                pd.page.keyboard.press("Escape")
                time.sleep(0.8)
            back_m = pd.snap()["scene"] == "market" and pd.snap()["menu"]["open"] and pd.snap()["menu"]["verified"]
            env.check(g, "physical ESC out of Market subscreen returns to covered menu (no soft-lock)", back_m or (pd.snap()["scene"] == "port" and pd.snap()["waitState"]["townFree"]),
                      f"scene={pd.snap()['scene']} covered={pd.snap()['covered']}")
            if pd.snap()["scene"] == "market" and pd.snap()["menu"]["open"]:
                if pd.page.query_selector(".menu-esc-btn"):
                    pd.page.click(".menu-esc-btn")
                pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.waitState.townFree; }", timeout=30)

        # Tab drawer open & toggle close via Tab key
        pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.waitState.townFree; }", 20)
        pd.page.keyboard.press("Tab")
        dr_open = pd.wait_js("() => !!document.getElementById('info-drawer')", 8)
        time.sleep(0.3)
        pd.shot("ng_06_drawer_tab_open")
        pd.page.keyboard.press("Tab")
        dr_close = pd.wait_js("() => !document.getElementById('info-drawer')", 8)
        env.check(g, "physical Tab opens AND closes Info Drawer (drawer never traps keys)", dr_open and dr_close)

        # Save to slot index 9 (#10) via UI, verify bytes and IndexedDB, then reload and load back
        sv_ready = False
        for _sv_try in range(3):
            if _sv_try > 0:
                # Player-like recovery: click oil ESC/menu close via real ESC keys until back to clean townFree
                for _esc in range(6):
                    st = pd.snap()
                    if st["scene"] == "port" and st["waitState"]["townFree"] and not st["menu"]["open"] and not st["waitState"]["boxWaiting"] and not st.get("saveLoad"):
                        break
                    if st.get("saveLoad"):
                        if pd.page.query_selector(".setup-back-btn"):
                            try: pd.page.click(".setup-back-btn", timeout=1000)
                            except Exception: pd.tap(ESC, 80)
                        else:
                            pd.tap(ESC, 80)
                    else:
                        pd.tap(ESC, 80)
                    time.sleep(0.9)
                pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.waitState.townFree && s.covered && !s.saveLoad; }", 15)
            sv_open = pd.to_command_system_item("儲存檔案")
            sv_ready = bool(sv_open and pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.mode === 'save' && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20))
            if sv_ready:
                break
        env.check(g, "F4->功能->儲存檔案 opens ready save ledger", sv_ready)
        sl9_r = pd.wait_js("() => { const c = document.querySelector('.slot-card[data-slot-index=\"9\"]'); return c && !c.disabled; }", 15)
        try:
            pd.page.click('.slot-card[data-slot-index="9"]', timeout=8000)
        except Exception as _e:
            pd.shot("ng_fail_click_slot9")
        has_modal = pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
        modal_txt = pd.eval("() => (document.getElementById('saveload-confirm-modal')||{}).textContent || ''") if has_modal else ""
        env.check(g, "save slot #10 confirm modal names #10 and Catalina", bool(has_modal) and "#10" in modal_txt and "卡特琳娜" in modal_txt, modal_txt[:90])
        pre_day, pre_money = pd.snap()["hud"]["day"], pd.snap()["hud"]["money"]
        clicked_save_confirm = False
        try:
            if has_modal:
                pd.page.click("#saveload-confirm-yes", timeout=8000)
                clicked_save_confirm = True
        except Exception as _e:
            print(f"   confirm save click err: {str(_e)[:100]}", flush=True)
        saved_ok = clicked_save_confirm and pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.covered && (s.scene === 'system_menu' || s.scene === 'command_menu' || s.scene === 'port'); }", 45)
        env.check(g, "save writes complete back to game UI", bool(saved_ok))

        # Wait until emulator file's slot 9 header differs from factory and IndexedDB copy matches emulator file byte-for-byte
        idb_synced = pd.eval("""async () => {
            const ci = window.__DOS__.ci;
            const openDb = () => new Promise((res, rej) => {
                const r = indexedDB.open('xiaowenz-sea2-kernel', 1);
                r.onsuccess = () => res(r.result);
                r.onerror = () => rej(r.error);
            });
            const getRec = (db) => new Promise((res, rej) => {
                const tx = db.transaction('files', 'readonly');
                const q = tx.objectStore('files').get('GAME/KOUKAI2.DAT');
                q.onsuccess = () => res(q.result);
                q.onerror = () => rej(q.error);
            });
            const t0 = performance.now();
            while (performance.now() - t0 < 30000) {
                const live = new Uint8Array(await ci.fsReadFile('GAME/KOUKAI2.DAT'));
                const db = await openDb();
                const rec = await getRec(db);
                db.close();
                if (rec && rec.contents) {
                    const stored = rec.contents instanceof Uint8Array ? rec.contents : new Uint8Array(rec.contents);
                    if (stored.length === live.length) {
                        let same = true;
                        for (let i = 0; i < live.length; i++) if (stored[i] !== live[i]) { same = false; break; }
                        if (same) {
                            const hOff = 1 + 9*15;
                            let hdr = '';
                            for (let k = 0; k < 11; k++) hdr += String.fromCharCode(live[hOff+k]);
                            return { ok: true, hdr };
                        }
                    }
                }
                await new Promise(r => setTimeout(r, 500));
            }
            return { ok: false };
        }""")
        env.check(g, "IndexedDB KOUKAI2.DAT copy is byte-identical to saved emulator file", idb_synced.get("ok") is True, f"slot10 header={idb_synced.get('hdr')!r}")

        # Reload page in same context -> auto-boot again with restored saves -> load slot #10 via UI
        pd.page.reload(wait_until="load")
        boot2 = pd.boot_title(95)
        env.check(g, "page reload with browser saves -> auto-boot reaches title again", boot2)
        pd.click_menu_label("繼續", "#title-menu-box")
        l_ready = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.mode === 'load' && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 25)
        card10_txt = pd.eval("() => (document.querySelector('.slot-card[data-slot-index=\"9\"]')||{}).textContent || ''")
        env.check(g, "after reload slot #10 card shows saved Catalina (not factory Joao)", l_ready and "卡特琳娜" in card10_txt and "塞維爾" in card10_txt, card10_txt[:80])
        sl9_r = pd.wait_js("() => { const c = document.querySelector('.slot-card[data-slot-index=\"9\"]'); return c && !c.disabled; }", 15)
        try:
            pd.page.click('.slot-card[data-slot-index="9"]', timeout=8000)
        except Exception as _e:
            pd.shot("ng_fail_click_slot9")
        pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
        pd.page.click("#saveload-confirm-yes", timeout=8000)
        pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 1 && s.covered; }", timeout=60)
        s_final = pd.snap()
        env.check(g, "loading restored save from IndexedDB restores Catalina in Sevilla with money/day",
                  s_final["scene"] == "port" and s_final["hud"]["portIndex"] == 1 and s_final["hud"]["heroIndex"] == 1 and s_final["hud"]["money"] == pre_money,
                  f"port={s_final['hud']['portIndex']} hero={s_final['hud']['heroName']} money={s_final['hud']['money']} (pre {pre_money}) day={s_final['hud']['day']} (pre {pre_day})")
        pd.shot("ng_07_restored_after_reload")
        env.check(g, "zero console/page errors across entire newgame session", len(pd.errors) == 0, str(pd.errors[:3]))
    finally:
        pd.close()


# ----------------------------------------------------------------------------------------------
# Group 2: All six protagonists via remaster UI
# ----------------------------------------------------------------------------------------------
def group_heroes(env: Env):
    g = "heroes"
    for idx, name, port_idx, port_name in HEROES:
        pd = PD(env, query="nosave=1")
        pd.group = g
        try:
            b = pd.boot_title(95)
            ok = b and pd.do_new_game(idx)
            s = pd.snap()
            env.check(g, f"hero {idx} ({name}) new game via UI -> mother port {port_name} ({port_idx})",
                      ok and s["hud"]["heroIndex"] == idx and s["hud"]["portIndex"] == port_idx and getattr(pd, 'ng_forbidden_seen', True) is False,
                      f"hero={s['hud']['heroIndex']} {s['hud']['heroName']} port={s['hud']['portIndex']} {s['hud']['portName']} defaultName={getattr(pd, 'ng_default_name', '')} modal={getattr(pd, 'ng_forbidden_seen', None)} sec={getattr(pd, 'ng_direct_seconds', None)}")
            pd.shot(f"hero_{idx}_{port_idx}_town")
            expected_bg = {0: 'lisbon', 1: 'city_seville', 2: 'city_istanbul', 29: 'city_london', 33: 'city_amsterdam', 8: 'city_genoa'}[port_idx]
            bg0 = s.get("backdropKey")
            tbg0 = s.get("townBackdropKey")
            time.sleep(1.6)
            tbg1 = pd.snap().get("townBackdropKey")
            env.check(g, f"hero {idx} ({name}) mother port renders its own dedicated panorama (consistent & stable)",
                      bg0 == expected_bg and tbg0 == expected_bg and tbg1 == expected_bg and s["covered"],
                      f"backdropKey={bg0} townBackdropKey0={tbg0} townBackdropKeyAfter={tbg1} expected={expected_bg}")

            # Walk into market (door 0) via UI rail click to trigger opening story
            story_seen = False
            story_lines: list[str] = []
            t_end = time.time() + 120
            last_nav = 0.0
            back_ok = False
            while time.time() < t_end:
                s = pd.snap()
                sc = s["scene"]
                if sc == "story":
                    story_seen = True
                    for ln in s["dialogue"]["lines"]:
                        if ln not in story_lines:
                            story_lines.append(ln)
                    pd.advance_once()
                    continue
                if sc == "port" and s["waitState"]["townFree"]:
                    if story_seen:
                        back_ok = True
                        break
                    now = time.time()
                    r_active = pd.eval("() => !!window.__REMASTER__.getAutoWalkRoute()")
                    if not r_active and now - last_nav > 2.0:
                        last_nav = now
                        clicked = pd.eval("""() => {
                            const b = document.querySelector('.town-nav-btn[data-door-id="0"]') || document.querySelector('.hub-pin[data-door="0"]');
                            if (b) { b.click(); return true; }
                            return false;
                        }""")
                        if not clicked:
                            pd.eval("() => window.__REMASTER__.navigateToDoor(0)")
                elif sc == "market":
                    # Story ended directly inside market facility
                    back_ok = True
                    break
                else:
                    if s["waitState"]["boxWaiting"] or pd.page.query_selector("#dialogue-box"):
                        pd.advance_once()
                    elif sc in ("inn", "tavern", "harbor", "shipyard", "palace", "guild", "bank", "shop", "church", "fortune_teller", "npc_house", "command_menu", "system_menu", "fleet_menu", "info_menu"):
                        # Unexpected facility / menu opened on the way: leave via UI ESC button or physical ESC
                        if s["menu"]["open"] and pd.page.query_selector(".menu-esc-btn"):
                            try:
                                pd.page.click(".menu-esc-btn", timeout=1000)
                            except Exception:
                                pd.press_confirmed(ESC, 0.7)
                        else:
                            pd.press_confirmed(ESC, 0.7)
                    else:
                        time.sleep(0.4)
            env.check(g, f"hero {idx} ({name}) market door triggers opening story and returns to play",
                      story_seen and back_ok and len([l for l in story_lines if norm(l)]) >= 1,
                      f"storySeen={story_seen} backToPlay={back_ok} sampleLines={story_lines[:3]}")
            pd.shot(f"hero_{idx}_after_story")
            bg_http_ok = pd.eval("""async (key) => {
                try {
                    const r = await fetch(`./assets/renaissance/towns/${key}_color.webp`);
                    return r.status === 200;
                } catch (e) { return false; }
            }""", expected_bg)
            env.check(g, f"hero {idx} town oil color webp loads over HTTP 200", bg_http_ok is True, f"key={expected_bg}")
            env.check(g, f"hero {idx} zero console/page errors", len(pd.errors) == 0, str(pd.errors[:2]))
        finally:
            pd.close()


# ----------------------------------------------------------------------------------------------
# Group 3: Harbor -> Sea -> Dock -> Naval battle -> Duel -> Spoils -> Sea
# ----------------------------------------------------------------------------------------------
def group_sea_battle(env: Env):
    g = "sea_battle"
    pd = PD(env, query="nosave=1")
    pd.group = g
    injected = []
    try:
        env.check(g, "boot to verified title", pd.boot_title())
        pd.click_menu_label("繼續", "#title-menu-box")
        pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
        pd.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
        pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
        pd.page.click("#saveload-confirm-yes", timeout=8000)
        pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)
        env.check(g, "loaded factory slot #07 -> Kochi port 82 free", pd.snap()["hud"]["portIndex"] == 82 and pd.snap()["waitState"]["townFree"])

        # Enter harbor via real walking (door 3)
        h_scene = pd.walk_to_door_via_ui(3, ("harbor",), timeout=90)
        h_menu = pd.wait_facility_menu("harbor", 3, timeout=65)
        env.check(g, "walk into Kochi Harbor with verified 3-item menu (出航/補給/船塢)", h_scene == "harbor" and h_menu,
                  f"scene={pd.snap()['scene']} items={pd.snap()['menu']['items']}")
        pd.shot("sb_01_harbor_oil")

        # Supply water & food via the real quick-supply UI (100%裝滿, default 全艦隊, pure real keys, zero RAM
        # injection) so both slot #7 ships (originally ship0 water=0/food=4267 and ship1 water=4216/food=0)
        # have balanced supplies for the whole manual-sail/dock/battle session even at fixed 12000 cycles.
        qs_precheck_ok = False
        qs_precheck_detail = ""
        try:
            has_qs_btn = pd.wait_js('() => { const b = document.querySelector(".qs-pct-btn[data-pct=\"100\"]"); return !!(b && !b.disabled); }', 6)
            if has_qs_btn:
                pd.page.click('.qs-pct-btn[data-pct="100"]', timeout=5000)
            else:
                # Same QuickSupply controller entry the button onclick calls (pure real keys, zero RAM writes)
                pd.eval("() => window.__REMASTER__.quickSupplyRun(100, 'all')")
            qs_done = pd.wait_js("() => { const q = window.__REMASTER__.getQuickSupplyState(); return q && (q.phase === 'done' || q.phase === 'cancelled'); }", 75)
            qst = pd.eval("() => window.__REMASTER__.getQuickSupplyState()")
            qs_precheck_detail = f"uiBtn={bool(has_qs_btn)} phase={qst and qst.get('phase')} scope={qst and qst.get('scope')} note={qst and qst.get('note')}"
            if qs_done and qst.get("phase") == "done":
                qs_precheck_ok = bool(qst.get("scope") == "all" and qst.get("summaries") and all(x.get("aligned") for x in qst["summaries"]))
            for _ in range(3):
                if pd.snap()["scene"] == "harbor" and pd.snap()["menu"]["open"] and pd.snap()["menu"]["count"] == 3:
                    break
                if pd.page.query_selector("#qs-exit-btn"):
                    try:
                        pd.page.click("#qs-exit-btn", timeout=3000)
                    except Exception:
                        pd.page.evaluate("() => window.__REMASTER__.tapKey(256, 80)")
                else:
                    pd.page.evaluate("() => window.__REMASTER__.tapKey(256, 80)")
                time.sleep(1.2)
            pd.wait_facility_menu("harbor", 3, timeout=20)
        except Exception as _qse:
            qs_precheck_detail = f"exc: {str(_qse)[:120]}"
            pd.shot("sb_fail_pre_supply")
        env.check(g, "pre-sail full quick supply (100%裝滿, all fleet) via UI aligns water/food and returns to harbor menu",
                  qs_precheck_ok and pd.snap()["scene"] == "harbor" and pd.snap()["menu"]["open"] and pd.snap()["menu"]["count"] == 3,
                  f"{qs_precheck_detail} endScene={pd.snap()['scene']} mc={pd.snap()['menu']['count']}")

        if not (pd.snap()["scene"] == "harbor" and pd.snap()["menu"]["open"]):
            # Recover cleanly before clicking 出航: never blindly press Enter while not in a verified harbor menu
            env.check(g, "aborted early: not in verified harbor menu before 出航 (safe skip, no blind Enter)", False)
            return

        def depart_harbor_to_sea(timeout: float = 60, tag: str = "") -> bool:
            return harbor_depart_to_sea(pd, timeout, tag)

        departed = depart_harbor_to_sea(timeout=60, tag='first')
        s = pd.snap()
        env.check(g, "harbor 出航 via UI -> sea scene covered (Renaissance ocean rendered)", departed and s.get("sea") is not None and not pd.eval("() => window.__REMASTER__.isFallbackVisible()"),
                  f"scene={s['scene']} portIndex={s['hud']['portIndex']} seaPos={(s['sea']['playerX'], s['sea']['playerY']) if s.get('sea') else None}")
        pd.shot("sb_02_sea_start")

        def click_compass_hk(hk: str) -> bool:
            return bool(pd.eval("""(hk) => {
                const b = [...document.querySelectorAll('#sea-compass-wrap .compass-btn')].find(x => (x.querySelector('.compass-hk')||{}).textContent === hk);
                if (b && !b.disabled) { b.click(); return true; }
                return false;
            }""", hk))

        x0, y0 = pd.snap()["sea"]["playerX"], pd.snap()["sea"]["playerY"]
        click_compass_hk("4")  # 西
        speeds, sea_pos = [], [(x0, y0)]
        t0 = time.time()
        while time.time() - t0 < 8:
            time.sleep(0.8)
            s = pd.snap()
            if s.get("sea"):
                speeds.append(s["sea"]["speedKnots"])
                sea_pos.append((s["sea"]["playerX"], s["sea"]["playerY"]))
        x1, y1 = sea_pos[-1]
        dx_travel = abs(x1 - x0) + abs(y1 - y0)
        env.check(g, "clicking compass 西 button sails the ship on world map (position changes)", dx_travel > 3 and len(set(sea_pos)) > 1,
                  f"pos {sea_pos[0]} -> {sea_pos[-1]} samples={sea_pos[:6]} speedKnots={speeds[:8]}")
        pd.shot("sb_03_sea_underway")

        # Open sea command menu via F4 指令 button -> verified 6-item menu -> UI ESC closes
        pd.page.click("#sea-cmd-btn", timeout=8000)
        sea_menu = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'command_menu' && s.menu.open && s.menu.verified && s.menu.items.length === 6; }", 15)
        env.check(g, "sea 指令 (F4) button opens verified 6-item sea_menu", sea_menu, str(pd.snap()["menu"]["items"]))
        pd.shot("sb_04_sea_menu")
        if pd.page.query_selector(".menu-esc-btn"):
            pd.page.click(".menu-esc-btn")
        pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'sea' && !s.menu.open && !s.menuHandlerOnStack; }", 15)

        # Dock back to a port via the real UI #btn-dock-port button (dockAtPort macro).
        # Never blind-press Enter while the macro's menu is open -- give macro 5s windows of exclusive control.
        # Load exact 2160x1080 world water/land map for read-only ray verification during manual steering
        pd.eval("""async () => {
            if (!window.__wmSea) {
                window.__wmSea = new Uint8Array(await (await fetch('/data/worldmap_2160x1080.bin')).arrayBuffer());
            }
        }""")
        kochi_docked = False
        t_end = time.time() + 120
        last_steer = 0.0
        last_dock_click = 0.0
        last_menu_open_at = 0.0
        last_yes_click = 0.0
        last_key = 0.0
        prev_menu_open = False
        while time.time() < t_end:
            s = pd.snap()
            if s["scene"] == "port" and s["hud"]["portIndex"] < 130 and s["covered"] and not s["menu"]["open"]:
                kochi_docked = True
                break
            now = time.time()
            menu_open_now = bool(s["menu"]["open"])
            if menu_open_now and not prev_menu_open:
                last_menu_open_at = now
            prev_menu_open = menu_open_now

            if s["scene"] == "story" or (s["waitState"]["boxWaiting"] and not s["menu"]["open"] and not s["menuHandlerOnStack"]):
                if now - last_key > 1.4:
                    last_key = now
                    pd.press_confirmed(ENTER, 0.6)
                time.sleep(0.3)
                continue
            if pd.page.query_selector("#btn-yesno-yes"):
                if now - last_yes_click > 1.4:
                    last_yes_click = now
                    txt_q = " ".join(s["dialogue"]["lines"])[:60]
                    try:
                        pd.page.click("#btn-yesno-yes", timeout=1500)
                        print(f"   answered yes_no via #btn-yesno-yes (prompt: {txt_q!r}, portIdx={s['hud']['portIndex']}, scene={s['scene']})", flush=True)
                    except Exception:
                        pd.press_confirmed(ENTER, 0.6)
                time.sleep(0.4)
                continue
            if menu_open_now and s["menu"]["kind"] == "yesno" and s["menu"]["count"] == 2 and s["waitState"]["atMenu"]:
                if now - last_key > 2.0:
                    last_key = now
                    pd.press_confirmed(ENTER, 0.8)
                time.sleep(0.35)
                continue
            if menu_open_now and s["menu"]["count"] == 2:
                # Kernel 靠港 confirmation '在<港>靠港…可以嗎？' is a plain 2-item ['是','否'] menu_handler menu
                # (not always kind=='yesno' or atMenu==True): confirm YES, NEVER press ESC to cancel docking!
                its2 = ["".join(str(t).split()) for t in (s["menu"]["items"] or [])]
                if its2 == ["是", "否"] or s["menu"]["kind"] == "yesno" or s.get("yesNoPrompt"):
                    if now - last_key > 1.6:
                        last_key = now
                        pd.eval("() => { const b = document.getElementById('btn-yesno-yes'); if (b && b.getBoundingClientRect().width > 0) b.click(); else { const ci = window.__DOS__.ci; ci.sendKeyEvent(257, true); setTimeout(() => ci.sendKeyEvent(257, false), 60); } }")
                    time.sleep(0.45)
                    continue
            if menu_open_now:
                if now - last_dock_click < 5.0:
                    time.sleep(0.5)
                    continue
                if s["menu"]["count"] == 6 and s["menu"]["items"]:
                    last_dock_click = now
                    if pd.click_menu_label("靠港", "#facility-menu"):
                        time.sleep(1.2)
                        continue
                # Never blind-ESC an unknown/unverified menu during docking: just let kernel settle or click 靠港 by index if 6 items
                time.sleep(0.5)
                continue
            has_dock_btn = pd.page.query_selector("#btn-dock-port") is not None
            if has_dock_btn:
                if now - last_dock_click > 4.5:
                    last_dock_click = now
                    try:
                        pd.page.click("#btn-dock-port", timeout=4000)
                    except Exception as ex:
                        print(f"   dock btn click err: {str(ex)[:120]}", flush=True)
                time.sleep(0.6)
                continue
            sea = s.get("sea")
            if sea and s["scene"] == "sea" and now - last_steer > 1.6:
                hk = pd.eval(r"""() => {
                    const obs = window.__OBS__;
                    const wm = window.__wmSea;
                    const s = window.__REMASTER__.getSnapshot();
                    const sea = s.sea; if (!sea || !wm) return null;
                    const u16 = (b, o) => b[o] | (b[o + 1] << 8);
                    const sx = sea.playerX, sy = sea.playerY;
                    const mp = obs.readDgroup(0x3f4, 4);
                    const mOff = u16(mp, 0), mSeg = u16(mp, 2);
                    const map = obs.readPhys(((mSeg << 4) + mOff) & 0xfffff, 96 * 96);
                    const di = Math.max(0, Math.min(27, ((Math.floor(sx / 24)) % 30) - 1));
                    const bx = Math.max(0, Math.min(42, ((Math.floor(sy / 24)) % 45) - 1));
                    const cCol = (sx % 720) - 24 * di, cRow = sy - 24 * bx;
                    let best = null, bestD = 1e9;
                    for (let ty = 0; ty < 96; ty++) for (let tx = 0; tx < 96; tx++) {
                        const t = map[ty * 96 + tx];
                        if (t !== 0x74 && t !== 0x78) continue;
                        const d = Math.max(Math.abs(tx - cCol), Math.abs(ty - cRow));
                        if (d < bestD) { bestD = d; best = [tx, ty]; }
                    }
                    let tx, ty;
                    if (best) { tx = sx + (best[0] - cCol); ty = sy + (best[1] - cRow); }
                    else { const pn = obs.readDgroup(0x5f54 + 82 * 22, 4); tx = u16(pn, 0); ty = u16(pn, 2); }
                    let dx = tx - sx, dy = ty - sy;
                    if (dx > 1080) dx -= 2160; if (dx < -1080) dx += 2160;
                    const oct = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
                    const HEAD_BY_OCT = [2, 3, 4, 5, 6, 7, 0, 1];
                    const desH = HEAD_BY_OCT[((oct % 8) + 8) % 8];
                    const DIRS = [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]];
                    const rayOk = (h, L) => {
                        const [ux0, uy0] = DIRS[h]; const inv = 1 / Math.hypot(ux0, uy0);
                        const steps = Math.ceil(L * 2);
                        for (let i = 1; i <= steps; i++) {
                            const t = (L * i) / steps;
                            const x = ((Math.floor(sx + ux0 * inv * t) % 2160) + 2160) % 2160;
                            const y = Math.floor(sy + uy0 * inv * t);
                            if (y < 0 || y >= 1080) return false;
                            if (wm[y * 2160 + x] >= 2) return false;
                        }
                        return true;
                    };
                    const dist = Math.hypot(dx, dy);
                    const L = Math.min(14, Math.max(5, dist));
                    let chosen = desH;
                    for (const look of [L, 5]) {
                        let found = false;
                        for (const off of [0, 1, -1, 2, -2, 3, -3, 4]) {
                            const h = ((desH + off) % 8 + 8) % 8;
                            if (rayOk(h, look)) { chosen = h; found = true; break; }
                        }
                        if (found) break;
                    }
                    return ['8', '9', '6', '3', '2', '1', '4', '7'][chosen];
                }""")
                if hk:
                    click_compass_hk(hk)
                last_steer = now
            time.sleep(0.5)
        s = pd.snap()
        env.check(g, "sail near port and dock via UI #btn-dock-port (arrive_port_check runs) -> back in a port",
                  kochi_docked and s["hud"]["portIndex"] < 130,
                  f"scene={s['scene']} portIndex={s['hud']['portIndex']} portName={s['hud']['portName']}")
        pd.shot("sb_05_docked_port")

        # Walk to harbor (door 3) of whichever port we docked in, depart again for battle test
        pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.covered && s.waitState.townFree; }", timeout=40)
        h2 = pd.walk_to_door_via_ui(3, ("harbor",), timeout=100)
        h2_menu = pd.wait_facility_menu("harbor", 3, timeout=65)
        if not h2_menu:
            env.check(g, "second harbor visit got verified 3-item menu before departure", False, f"scene={pd.snap()['scene']} items={pd.snap()['menu']['items']}")
            return
        at_sea2 = depart_harbor_to_sea(timeout=60, tag='second')
        env.check(g, "walked to Harbor after docking and departed back to sea for battle phase", h2 == "harbor" and at_sea2,
                  f"h2={h2} scene={pd.snap()['scene']} portIndex={pd.snap()['hud']['portIndex']}")
        if not at_sea2:
            pd.shot("sb_fail_no_battle")
            env.check(g, "battle phase completed (aborted: not at sea)", False)
            env.check(g, "zero console/page errors", len(pd.errors) == 0, str(pd.errors[:3]))
            return

        # Daytime for battle (slot 0x12..0x30): sail passively until daylight
        t_d = time.time()
        steered_day = False
        while time.time() - t_d < 60:
            ts = pd.snap()["hud"]["timeSlot"]
            if 0x12 <= ts <= 0x30:
                break
            if not steered_day:
                click_compass_hk("6")
                steered_day = True
            time.sleep(1.5)

        # Test-only fleet adjacency injection via obs.mem.write (proper MemBase handling), verified by readback
        def inject_fleet_near_player():
            return pd.eval("""() => {
                const obs = window.__DOS__.observer;
                const dsBase = ((obs.exeBase + 0x3815) << 4);
                const rd = (off, n) => obs.readDgroup(off, n);
                const u16 = (b, o) => b[o] | (b[o+1] << 8);
                const pPtr = u16(rd(0xc2d4, 2), 0);
                const pIdx = Math.floor((pPtr - 0x2e76) / 133);
                const tbl = rd(0x2e76, 70 * 133);
                const px = u16(tbl, pIdx * 133), py = u16(tbl, pIdx * 133 + 2);
                const hostile = [4, 5, 6, 7, 8, 9, 10];
                for (let i = 0; i < 70; i++) {
                    if (i === pIdx) continue;
                    const o = i * 133;
                    const fl = tbl[o + 0x29], type = tbl[o + 0x1b];
                    if ((fl & 0x01) && !(fl & 0x10) && hostile.includes(type)) {
                        const tx = px, ty = py + 2;
                        const recOff = 0x2e76 + o;
                        obs.mem.write(dsBase + recOff, [tx & 255, (tx >> 8) & 255, ty & 255, (ty >> 8) & 255]);
                        const back = rd(recOff, 4);
                        return { record: i, type, x: tx, y: ty, ok: u16(back, 0) === tx && u16(back, 2) === ty };
                    }
                }
                return null;
            }""")

        battle_started = False
        fleet_menu_ok = False
        used_pad_once = False
        h_nb0 = pd.eval("() => window.__DOS__.observer.hookHits('naval_battle')")
        for attempt in range(3):
            # Ensure F3 fleet command menu is open (clock held while menu loop runs)
            if pd.snap()["scene"] != "fleet_menu":
                clicked = pd.eval("""() => {
                    const b = [...document.querySelectorAll('#sea-compass-wrap .town-fn-btn')].find(x => x.textContent === 'F3');
                    if (b && !b.disabled) { b.click(); return true; }
                    return false;
                }""")
                if not clicked:
                    pd.tap(292, 90)
            fm_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 6 && s.scene in ('fleet_menu','command_menu'); }".replace("s.scene in ('fleet_menu','command_menu')", "(s.scene === 'fleet_menu' || s.scene === 'command_menu')"), 12)
            if not fm_ok:
                continue
            inj = inject_fleet_near_player()
            injected.append({"phase": "fleet_record_adjacency", "attempt": attempt, "data": inj})
            env.check(g, f"test-only adjacent hostile fleet injection verified in guest RAM (attempt {attempt})" if attempt == 0 else f"test-only fleet injection attempt {attempt}",
                      inj is not None and inj.get("ok") is True, str(inj))
            if not inj or not inj.get("ok"):
                continue
            fleet_menu_ok = pd.snap()["menu"]["verified"] and any("戰鬥" in norm(it) for it in pd.snap()["menu"]["items"])
            if attempt == 0:
                pd.shot("sb_06_f3_fleet_menu")
            pd.click_menu_label("戰鬥", "#facility-menu")
            # battle_test: assert reaches encounter scene (0FEA:1181) then fleet list / yes_no -> naval_battle
            reached_enc = pd.wait_js("() => window.__REMASTER__.getSnapshot().scene === 'encounter' || window.__REMASTER__.getSnapshot().waitState.listWaiting || window.__REMASTER__.getSnapshot().scene === 'battle'", 15)
            # Drive the pre-battle sequence cleanly with confirmed keys
            t0 = time.time()
            while time.time() - t0 < 45:
                st = pd.eval("""() => {
                    const o = window.__DOS__.observer;
                    const s = window.__REMASTER__.getSnapshot();
                    const b = o.readDgroup(0xa158, 2);
                    return { nb: o.hookHits('naval_battle'), sc: s.scene, mc: b[0] | (b[1]<<8),
                             listW: s.waitState.listWaiting, atM: s.waitState.atMenu, boxW: s.waitState.boxWaiting,
                             mOpen: s.menu.open, yesNo: s.yesNoPrompt };
                }""")
                if st["nb"] > h_nb0 or st["sc"] == "battle":
                    battle_started = True
                    break
                if st["listW"]:
                    # Show TouchPad works on DOS list_menu once
                    if not used_pad_once and pd.page.query_selector("#touch-gamepad .pad-act.ok"):
                        try:
                            pd.page.click("#touch-gamepad .pad-act.ok", timeout=2000)
                            used_pad_once = True
                            time.sleep(0.9)
                            continue
                        except Exception:
                            pass
                    pd.press_confirmed(ENTER, 0.7)
                elif st["yesNo"] and pd.page.query_selector("#btn-yesno-yes"):
                    try:
                        pd.page.click("#btn-yesno-yes", timeout=1500)
                        time.sleep(1.0)
                    except Exception:
                        pd.press_confirmed(ENTER, 0.8)
                elif st["mc"] in (1, 2) or st["atM"] or st["boxW"]:
                    pd.press_confirmed(ENTER, 0.8)
                else:
                    time.sleep(0.4)
            if battle_started:
                injected.append({"touchpad_used_on_list": used_pad_once, "reached_encounter": reached_enc})
                break
            # If message like 周圍沒有艦隊 closed back to fleet_menu, next attempt re-injects cleanly
            print(f"   F3 battle attempt {attempt} did not start battle yet (scene={pd.snap()['scene']})", flush=True)

        if injected and "touchpad_used_on_list" not in injected[-1]:
            injected.append({"touchpad_used_on_list": used_pad_once})
        env.check(g, "F3 fleet command menu opens and 戰鬥 reaches naval_battle (list_menu on DOS)",
                  battle_started and fleet_menu_ok,
                  f"battle={battle_started} fleetMenu={fleet_menu_ok} touchpadUsed={used_pad_once}")
        if not battle_started:
            pd.shot("sb_fail_no_battle")
            env.check(g, "battle phase completed (aborted: battle did not start)", False)
            env.check(g, "zero console/page errors", len(pd.errors) == 0, str(pd.errors[:3]))
            return

        # Prelude: battle_test presses Enter on text waits until battle_round hook fires; inject adjacency AT battle_round entry
        hb0 = pd.eval("() => window.__DOS__.observer.hookHits('battle_round')")
        t0 = time.time()
        while time.time() - t0 < 40:
            st = pd.eval("() => { const o = window.__DOS__.observer; const s = window.__REMASTER__.getSnapshot(); return { br: o.hookHits('battle_round'), mc: o.readDgroup(0xa158,2)[0], atM: s.waitState.atMenu, mOpen: s.menu.open, boxW: s.waitState.boxWaiting }; }")
            if st["br"] > hb0:
                break
            if st["mc"] == 2 or st["atM"]:
                pd.press_confirmed(ENTER, 0.6)
            else:
                time.sleep(0.25)

        adj = pd.eval("""() => {
            const obs = window.__DOS__.observer;
            const dsBase = ((obs.exeBase + 0x3815) << 4);
            const wDg = (off, arr) => obs.mem.write(dsBase + off, arr);
            const rd = (off, n) => obs.readDgroup(off, n);
            const u16 = (b, o) => b[o] | (b[o+1] << 8);
            const s16 = (v) => v >= 32768 ? v - 65536 : v;
            const ent = rd(0x97e0, 32);
            const meFirst = u16(ent, 0), enFirst = u16(ent, 8);
            const me = rd(meFirst, 14), en = rd(enFirst, 14);
            const mePos = u16(me, 4), meCol = mePos % 52;
            const hex = rd(0x9c06 + 3 * 6, 6);
            const dcol = s16(u16(hex, 0)), drE = s16(u16(hex, 2)), drO = s16(u16(hex, 4));
            const below = mePos + dcol + (meCol % 2 ? drO : drE) * 52;
            wDg(enFirst + 4, [below & 255, below >> 8]);
            wDg(meFirst + 10, [3]);
            const meData = u16(me, 2), enData = u16(en, 2);
            wDg(meData, [50, 0]);
            wDg(enData, [10, 0]);
            const backPos = u16(rd(enFirst, 6), 4);
            const meCrew = u16(rd(meData, 2), 0), enCrew = u16(rd(enData, 2), 0);
            return { mePos, enemyPos: backPos, enemyCol: backPos % 52, enemyRow: Math.floor(backPos / 52),
                     meCrew, enCrew, ok: backPos === below && meCrew === 50 && enCrew === 10 };
        }""")
        injected.append({"phase": "battle_round_adjacency_and_crews", "data": adj})
        env.check(g, "test-only battle_round adjacency & crew injection verified in guest RAM", adj.get("ok") is True, str(adj))

        t_wait = time.time()
        while time.time() - t_wait < 40:
            s = pd.snap()
            if s["scene"] == "battle" and s["menu"]["open"] and s["menu"]["count"] == 8:
                break
            time.sleep(0.3)
        time.sleep(0.5)
        s = pd.snap()
        cmd1_ok = s["scene"] == "battle" and s["menu"]["open"] and s["menu"]["count"] == 8 and s["menu"]["verified"]
        env.check(g, "naval battle command menu (8 items, record 50) covered & verified, first-turn 攻擊/撤離 disabled",
                  cmd1_ok and (s["menu"]["disabledMask"] & 0x82) == 0x82,
                  f"scene={s['scene']} items={s['menu']['items']} md={hex(s['menu']['disabledMask'])} ver={s['menu']['verified']}")

        # Click 移動 in remaster battle command menu
        pd.click_menu_label("移動", "#facility-menu")
        grid_sel = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'battle' && s.battle && s.battle.selectingGrid; }", 15)
        s = pd.snap()
        b = s.get("battle") or {}
        env.check(g, "click 移動 -> hex grid selector active, windowRow u8 sane, cellFlags highlighted",
                  grid_sel and b.get("windowRow", 999) < 40 and len(b.get("cellFlags", [])) > 0,
                  f"selectingGrid={b.get('selectingGrid')} win=({b.get('windowCol')},{b.get('windowRow')}) cursor=({b.get('cursorCol')},{b.get('cursorRow')}) flags={len(b.get('cellFlags', []))}")
        pd.shot("sb_07_battle_move_hex")

        # UI cancel move (#battle-cancel-esc), then face own cell on 移動方向 and confirm
        if pd.page.is_visible("#battle-cancel-esc"):
            try:
                pd.page.click("#battle-cancel-esc", timeout=3000)
            except Exception:
                pd.press_confirmed(ESC, 0.8)
        else:
            pd.press_confirmed(ESC, 0.8)
        time.sleep(1.3)
        # Pick own flagship cell (cursor window-relative idx) on facing selector, then Enter
        pd.eval("""(mePos) => {
            const obs = window.__DOS__.observer;
            const dsBase = ((obs.exeBase + 0x3815) << 4);
            const wc = obs.readDgroup(0x9bef, 1)[0], wr = obs.readDgroup(0x9bf0, 1)[0];
            const idx = (mePos % 52) - wc + (Math.floor(mePos / 52) - wr) * 13;
            if (idx >= 0 && idx < 156) {
                obs.mem.write(dsBase + 0xa160, [idx & 255, (idx >> 8) & 255]);
                obs.mem.write(dsBase + 0xa15a, [idx & 255, (idx >> 8) & 255]);
            }
        }""", adj["mePos"])
        time.sleep(0.45)
        pd.press_confirmed(ENTER, 1.0)
        cmd2 = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'battle' && s.menu.open && s.menu.count === 8 && (s.menu.disabledMask & 2) === 0; }", 20)
        env.check(g, "after UI 移動 cancel + facing confirm -> 攻擊 enabled (0x02 bit clear)", cmd2 is not None,
                  f"md={hex(pd.snap()['menu']['disabledMask'])} count={pd.snap()['menu']['count']}")

        # Attack -> target -> 與敵船長決鬥嗎？ -> duel (3 attempts against known occasional self-closing yes/no box)
        duel_hits0 = pd.eval("() => window.__DOS__.observer.hookHits('duel')")
        in_duel = False
        attempts_used = 0
        for attempt in range(3):
            attempts_used = attempt + 1
            pd.click_menu_label("攻擊", "#facility-menu")
            pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'battle' && s.battle && s.battle.selectingGrid; }", 15)
            time.sleep(0.6)
            if attempt == 0:
                pd.shot("sb_08_battle_target_cursor")
            # Pick injected enemy flagship cell deterministically (same cursor-window mapping as battle_test.pick)
            idx_used = pd.eval("""(enPos) => {
                const obs = window.__DOS__.observer;
                const dsBase = ((obs.exeBase + 0x3815) << 4);
                const wc = obs.readDgroup(0x9bef, 1)[0], wr = obs.readDgroup(0x9bf0, 1)[0];
                const idx = (enPos % 52) - wc + (Math.floor(enPos / 52) - wr) * 13;
                if (idx >= 0 && idx < 156) {
                    obs.mem.write(dsBase + 0xa160, [idx & 255, (idx >> 8) & 255]);
                    obs.mem.write(dsBase + 0xa15a, [idx & 255, (idx >> 8) & 255]);
                    return idx;
                }
                return -1;
            }""", adj["enemyPos"])
            time.sleep(0.45)
            pd.press_confirmed(ENTER, 0.9)
            m_h0 = pd.eval("() => window.__DOS__.observer.hookHits('menu_open')")
            t_wait_q = time.time()
            while time.time() - t_wait_q < 8:
                mh = pd.eval("() => window.__DOS__.observer.hookHits('menu_open')")
                dh = pd.eval("() => window.__DOS__.observer.hookHits('duel')")
                if mh > m_h0 or dh > duel_hits0:
                    break
                time.sleep(0.06)
            time.sleep(0.3)
            if pd.eval("() => window.__DOS__.observer.hookHits('duel')") > duel_hits0:
                in_duel = True
                break
            pd.press_confirmed(ENTER, 1.3)
            t_q = time.time()
            while time.time() - t_q < 8:
                s = pd.snap()
                if s["scene"] == "duel" and s.get("duel"):
                    in_duel = True
                    break
                time.sleep(0.2)
            if in_duel:
                break
            # Wait back at 8-item command menu for next attempt
            t_back = time.time()
            while time.time() - t_back < 30:
                s = pd.snap()
                if s["menu"]["count"] == 8 and s["menu"]["open"]:
                    break
                if s["waitState"]["boxWaiting"] or s["waitState"]["atMenu"]:
                    pd.press_confirmed(ENTER, 0.6)
                else:
                    time.sleep(0.3)

        s = pd.snap()
        env.check(g, "attack -> target -> 與敵船長決鬥嗎？ -> entered duel scene", in_duel,
                  f"attempts={attempts_used} scene={s['scene']} duel={s.get('duel') and {k: s['duel'].get(k) for k in ('playerName','enemyName','playerWeapon','enemyWeapon')}}")
        if not in_duel:
            pd.shot("sb_fail_no_duel")
            env.check(g, "duel/spoils phase completed (aborted: duel not entered)", False)
            env.check(g, "zero console/page errors", len(pd.errors) == 0, str(pd.errors[:3]))
            return

        pd.wait_js("() => { const d = window.__REMASTER__.getSnapshot().duel; return d && d.playerWeapon && d.enemyWeapon; }", 15)
        s = pd.snap()
        d = s["duel"]
        pd.shot("sb_09_duel_ui_start")
        env.check(g, "Duel snapshot has both captains' names, weapons/armor, HP numbers",
                  bool(d["playerName"]) and bool(d["playerWeapon"]) and bool(d["enemyName"]),
                  f"{d['playerName']}({d['playerWeapon']}/{d['playerArmor']}) vs {d['enemyName']}({d['enemyWeapon']}/{d['enemyArmor']}) HP {d['playerHp']}/{d['enemyHp']}")

        # Play duel via UI 3-move cards until over
        t0 = time.time()
        clicks = 0
        duel_last_state = ""
        duel_imgs_ok = pd.eval("""async () => {
            const keys = ['duel_p_idle','duel_p_slash','duel_p_thrust','duel_p_heavy','duel_p_parry','duel_p_dodge','duel_p_hit','duel_p_down',
                          'duel_e_idle','duel_e_slash','duel_e_thrust','duel_e_heavy','duel_e_parry','duel_e_dodge','duel_e_hit','duel_e_down'];
            const res = await Promise.all(keys.map(k => new Promise(r => {
                const im = new Image();
                im.onload = () => r(k + ':' + (im.naturalWidth > 0));
                im.onerror = () => r(k + ':ERR');
                im.src = `./assets/renaissance/duel/${k}.webp`;
            })));
            return res;
        }""")
        bad_imgs = [x for x in duel_imgs_ok if not x.endswith(":true")]
        env.check(g, "all 16 duel sprites (8 player + 8 enemy poses) load as valid images", len(bad_imgs) == 0 and len(duel_imgs_ok) == 16,
                  f"bad={bad_imgs}")
        enemy_move_hist = {}
        duel_shots_taken = set()
        while time.time() - t0 < 200:
            s = pd.snap()
            in_duel_stack = pd.eval("""() => window.__DOS__.observer.stack().slice(0, 20).some(x => { const [a,b] = x.split(':'); return parseInt(a,16) === 0x0fea && parseInt(b,16) >= 0x2af8 && parseInt(b,16) < 0x2dea; })""")
            if s["scene"] != "duel" and not in_duel_stack:
                break
            d = s.get("duel") or {}
            duel_last_state = f"HP {d.get('playerHp')}/{d.get('enemyHp')} pAtk={d.get('isPlayerAttacking')} mc={s['menu']['count']} mOpen={s['menu']['open']}"
            em = d.get("enemyMove")
            if em is not None:
                enemy_move_hist[str(em)] = enemy_move_hist.get(str(em), 0) + 1
            for tag, cond in (
                ("enemy_atk", (not d.get("isPlayerAttacking")) and (d.get("enemyLunge") != 0 or d.get("playerHit"))),
                ("player_atk", bool(d.get("isPlayerAttacking") and (d.get("playerLunge") != 0 or d.get("enemyHit")))),
                ("finish", bool(d.get("finished"))),
            ):
                if cond and tag not in duel_shots_taken and len(duel_shots_taken) < 3:
                    duel_shots_taken.add(tag)
                    pd.shot(f"sb_09b_duel_action_{tag}")
            cards = pd.page.query_selector_all("#duel-move-deck .duel-move-card:not([disabled])") if s["menu"]["open"] else []
            if cards:
                card = cards[clicks % len(cards)]
                try:
                    card.click(timeout=1500)
                    clicks += 1
                    time.sleep(1.35)
                    continue
                except Exception:
                    pass
            if pd.page.query_selector("#duel-log"):
                try:
                    pd.page.click("#duel-log", timeout=1200)
                    time.sleep(1.0)
                    continue
                except Exception:
                    pass
            pd.press_confirmed(ENTER, 0.9)
        outcome = pd.eval("() => window.__DOS__.observer.readDgroup(0x9bfb, 1)[0]")
        env.report_extra["duel_enemyMove_histogram"] = enemy_move_hist
        print(f"   enemyMove histogram during duel: {enemy_move_hist}", flush=True)
        env.check(g, "duel played via UI move cards and finished into battle/encounter with outcome set",
                  pd.snap()["scene"] != "duel" and outcome != 0,
                  f"{duel_last_state} outcome={outcome} cardClicks={clicks} sceneNow={pd.snap()['scene']}")
        pd.shot("sb_10_after_duel")

        # Spoils walkthrough: exact port of battle_test.py's proven state machine + oil coverage invariant
        fallback_violations = []
        seen_fallback_screens = set()
        seen_oil_covered_screens = set()
        # High-frequency visible-DOS run monitor (distinguishes real sustained DOS screens from the deliberate
        # <=500ms exit-from-DOS anti-strobe fade tail in main.ts after model already says covered=true/fbKind='none').
        pd.eval("""() => {
            if (window.__spoilDosT) clearInterval(window.__spoilDosT);
            window.__spoilDos = { n: 0, dosTicks: 0, runMs: 0, maxRunMs: 0, runStart: 0, modelIntDos: 0, reasons: {}, runSample: null };
            window.__spoilDosT = setInterval(() => {
                const z = window.__spoilDos;
                if (!z) return;
                try {
                    const s = window.__REMASTER__.getSnapshot();
                    const fv = window.__REMASTER__.isFallbackVisible();
                    z.n++;
                    if (fv) {
                        z.dosTicks++;
                        if (!z.runStart) z.runStart = performance.now();
                        z.runMs = performance.now() - z.runStart;
                        if (z.runMs > z.maxRunMs) z.maxRunMs = z.runMs;
                        const rk = s.scene + '|' + s.covered + '|' + s.fallbackKind + '|' + s.fallbackReason;
                        z.reasons[rk] = (z.reasons[rk] || 0) + 1;
                        if (z.runMs > 600 && !z.curRunSampled) {
                            z.curRunSampled = true;
                            z.runSample = { rk, st: window.__DOS__.observer.stack().slice(0, 10), sc: s.scene, fk: s.fallbackKind, fr: s.fallbackReason, cov: s.covered, mo: s.menu.open, mc: s.menu.count };
                        }
                    } else { z.runStart = 0; z.runMs = 0; z.curRunSampled = false; }
                    if (s.fallbackKind === 'interactive_dos') z.modelIntDos++;
                } catch (e) {}
            }, 16);
        }""")
        named = False
        ship_name = ""
        pad = None  # [tries, last_seen]
        answered = {}
        last_mw = pd.eval("() => window.__DOS__.observer.hookHits('message_wait')")
        t_end = time.time() + 300
        while time.time() - t_end < 0 or time.time() < t_end:
            s = pd.snap()
            if s["scene"] == "sea" and s["hud"]["portIndex"] == 0xFF and not ({"battle", "encounter"} & set(s["frames"])):
                break
            info = pd.eval("""() => {
                const o = window.__DOS__.observer;
                const st = o.stack().map(x => x.split(':').map(h => parseInt(h, 16)));
                const inR = (seg, lo, hi, n=12) => st.slice(0, n).some(([a,b]) => a === seg && b >= lo && b < hi);
                const snap = window.__REMASTER__.getSnapshot();
                const mcB = o.readDgroup(0xa158, 2);
                return {
                    naming: inR(0x0FEA, 0x0121, 0x0298, 12),
                    number: st.slice(0, 8).some(([a,b]) => a === 0 && b >= 0x5597 && b < 0x592A),
                    numPoll: st.slice(0, 5).some(([a,b]) => a === 0 && (b === 0x5443 || b === 0x55DA)),
                    charSel: inR(0x0FEA, 0x46c7, 0x46d0, 12),
                    listW: snap.waitState.listWaiting,
                    boxW: snap.waitState.boxWaiting,
                    atMenu: snap.waitState.atMenu,
                    menuOpen: snap.menu.open,
                    mc: mcB[0] | (mcB[1] << 8),
                    mw: o.hookHits('message_wait'),
                    w: st.slice(0, 10),
                    framesHex: st.slice(1, 10).filter(([a,o]) => a === 0x0FEA && !(o >= 0x3EE0 && o < 0x3FA0) && !(o >= 0x3300 && o < 0x3390)).map(([a,o]) => o.toString(16)).join(' '),
                    yesno: st.slice(1, 10).some(([a,o]) => a === 0x0FEA && o >= 0x47FC && o < 0x4900),
                    dlg: (snap.dialogue.lines || []).join('').slice(0, 40),
                    nameLen: o.readDgroup(0xbb40, 2)[0] | (o.readDgroup(0xbb40, 2)[1] << 8),
                };
            }""")
            # Spoils complex interactive screens are now covered by oil panels (NameGridPicker force 0x0289,
            # NumberPadDialog, ListPicker, GridPicker) — assert 0 DOS exposure instead of requiring DOS.
            complex_screen = (info["naming"] and info["mc"] == 0x75) or info["number"] or info["listW"] or info["charSel"]
            if complex_screen:
                kind = f"{'name' if (info['naming'] and info['mc'] == 0x75) else ''}{'num' if info['number'] else ''}{'list' if info['listW'] else ''}{'cs' if info['charSel'] else ''}"
                seen_fallback_screens.add(kind)
                time.sleep(0.18)
                s_chk = pd.snap()
                # Model-level oil coverage contract (never ask DOS while on spoils widgets):
                if s_chk.get("covered") and s_chk.get("fallbackKind") != "interactive_dos":
                    seen_oil_covered_screens.add(kind)
                else:
                    fallback_violations.append({"kind": kind, "scene": s_chk["scene"], "covered": s_chk.get("covered"), "fbKind": s_chk.get("fallbackKind"), "fbReason": s_chk.get("fallbackReason"), "modelInteractiveDos": True})

            now = time.time()
            if info["naming"] and not named and (info["atMenu"] or info["mc"] == 0x75):
                time.sleep(0.4)
                pd.shot("sb_10b_name_grid_oil")
                if pd.page.query_selector("#name-grid-panel .ng-ok-btn"):
                    # Oil NameGridPicker on captureNaming force loop: pick one non-empty char cell then 決定 (c=2) once.
                    pd.page.locator("#name-grid-panel .ng-char-btn:not([disabled])").first.click(timeout=3000)
                    pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return !s.nameGrid || s.nameGrid.charCount >= 1; }", 8)
                    ln = pd.eval("() => window.__DOS__.observer.readDgroup(0xbb40, 2)[0] | (window.__DOS__.observer.readDgroup(0xbb40, 2)[1] << 8)")
                    nm = pd.eval("""() => {
                        const o = window.__DOS__.observer;
                        const n = o.readDgroup(0xbb40, 2)[0] | (o.readDgroup(0xbb40, 2)[1] << 8);
                        let out = '';
                        for (let i = 0; i < Math.min(n, 7); i++) out += o.decodeKoeiTw(o.readDgroup(0xbb44 + 2*i, 2));
                        return out;
                    }""")
                    ship_name = nm
                    if pd.page.query_selector("#name-grid-panel .ng-ok-btn:not([disabled])"):
                        pd.page.click("#name-grid-panel .ng-ok-btn:not([disabled])", timeout=3000)
                        pd.wait_js("() => !window.__REMASTER__.getSnapshot().nameGrid", 8)
                    named = bool(ln and ln > 0)
                else:
                    # Fallback on DOS name grid (unexpected): use direct single real taps (never press_confirmed in name_grid!)
                    pd.eval("() => window.__REMASTER__.tapKey(256, 40)")  # ESC -> c=10 or 30
                    time.sleep(0.2)
                    c_now = pd.eval("() => window.__DOS__.observer.readDgroup(0xa160, 2)[0]")
                    if c_now >= 30:
                        pd.eval("() => window.__REMASTER__.tapKey(256, 40)")  # ESC -> 10
                        time.sleep(0.2)
                    # from c<30 move LEFT until c==0? Use direct known path to first char cell c=30: if c<30 ESC->30
                    c_now = pd.eval("() => window.__DOS__.observer.readDgroup(0xa160, 2)[0]")
                    if c_now < 30:
                        pd.eval("() => window.__REMASTER__.tapKey(256, 40)")
                        time.sleep(0.2)
                    pd.eval("() => window.__REMASTER__.tapKey(257, 45)")  # Enter picks char at cell
                    time.sleep(0.4)
                    ln = pd.eval("() => window.__DOS__.observer.readDgroup(0xbb40, 2)[0] | (window.__DOS__.observer.readDgroup(0xbb40, 2)[1] << 8)")
                    nm = pd.eval("""() => {
                        const o = window.__DOS__.observer;
                        const n = o.readDgroup(0xbb40, 2)[0] | (o.readDgroup(0xbb40, 2)[1] << 8);
                        let out = '';
                        for (let i = 0; i < Math.min(n, 7); i++) out += o.decodeKoeiTw(o.readDgroup(0xbb44 + 2*i, 2));
                        return out;
                    }""")
                    ship_name = nm
                    named = bool(ln and ln > 0)
                    if named:
                        # move to c=2 via BFS-less safe path using inputGate not exposed -> use __REMASTER__.tapKey with readback
                        for _ in range(12):
                            cur_c = pd.eval("() => window.__DOS__.observer.readDgroup(0xa160, 2)[0]")
                            if cur_c == 2: break
                            # exact transition helper via page eval unavailable -> use nameGrid oil not present; choose key reducing |c-2| via direct known neighbors
                            nxt_key = 263 if cur_c in (5, 10) or (cur_c < 30 and cur_c > 2) else 262
                            pd.eval(f"() => window.__REMASTER__.tapKey({nxt_key}, 40)")
                            time.sleep(0.2)
                        pd.eval("() => window.__REMASTER__.tapKey(257, 45)")
                        time.sleep(0.8)
                print(f"   ship name entered via oil flow: {ship_name!r} len={ln}", flush=True)
                continue
            if info["number"]:
                if pad is None or now - pad[1] >= 0.8:
                    pad = [0, now]
                    pd.shot(f"sb_10c_numpad_{len(pad)}_{int(now)}")
                else:
                    pad[1] = now
                if info["numPoll"]:
                    keys = NUMBER_TRIES[min(pad[0], len(NUMBER_TRIES) - 1)]
                    pad[0] += 1
                    for kname in keys:
                        pd.press_confirmed(DOS_KEY_CODES[kname], 0.35)
                    time.sleep(1.0)
                else:
                    time.sleep(0.2)
                continue
            pad = None if (pad is None or now - pad[1] >= 0.8) else pad

            mw_changed = info["mw"] != last_mw
            if info["boxW"] or info["listW"] or info["atMenu"] or mw_changed:
                last_mw = info["mw"]
                time.sleep(0.3)
                sig = f"{info['mc']}|{info['framesHex']}" + ("|" + info["dlg"] if info["yesno"] else "")
                answered[sig] = answered.get(sig, 0) + 1
                key = ENTER if ((info["yesno"] and answered[sig] <= 3) or (not info["yesno"] and answered[sig] <= 1)) else ESC
                pd.press_confirmed(key, 1.0)
            else:
                time.sleep(0.3)

        s_end = pd.snap()
        pd.eval("() => { if (window.__spoilDosT) clearInterval(window.__spoilDosT); }")
        spoil_dos_z = pd.eval("() => window.__spoilDos")
        back_sea = s_end["scene"] == "sea" and s_end["hud"]["portIndex"] == 0xFF and s_end["covered"]
        fvis_end = pd.eval("() => window.__REMASTER__.isFallbackVisible()")
        env.check(g, "spoils (loot list, ship card, name grid, cargo/numpad) -> back at sea covered",
                  back_sea and not fvis_end, f"scene={s_end['scene']} frames={s_end['frames'][:4]} named={named} ship={ship_name!r} seenKinds={sorted(seen_fallback_screens)} fvisEnd={fvis_end}")
        # Require: every complex spoils kind seen oil-covered, zero model-level interactive_dos samples on complex screens,
        # and NO sustained visible DOS run (>800ms continuous visible DOS frame run; excludes <=500ms anti-strobe fade tail).
        max_spoil_run_ms = round(float((spoil_dos_z or {}).get("maxRunMs", 0)), 1)
        env.check(g, "every spoils name grid / numpad / list / allocation screen stayed oil-covered (0 sustained DOS screens & all kinds oil-covered)",
                  len(fallback_violations) == 0 and len(seen_fallback_screens) >= 2 and seen_fallback_screens.issubset(seen_oil_covered_screens)
                  and max_spoil_run_ms < 800 and not fvis_end,
                  f"modelDosViolations={fallback_violations[:5]} oilCoveredKinds={sorted(seen_oil_covered_screens)} seenKinds={sorted(seen_fallback_screens)} maxDosRunMs={max_spoil_run_ms} dosTicks={(spoil_dos_z or {}).get('dosTicks')}/{(spoil_dos_z or {}).get('n')} dosReasons={(spoil_dos_z or {}).get('reasons')} runSample={(spoil_dos_z or {}).get('runSample')}")
        env.check(g, "captured ship named through oil NameGridPicker flow", named is True and bool(ship_name),
                  f"name={ship_name!r}")
        pd.shot("sb_11_back_at_sea")
        env.report_extra["sea_battle_injections"] = injected

        # Route-A sea cruise: discovered-only gate, UI start & real-key steering, physical key takeover
        CRUISE_NAMES = [
            "sea route panel lists exactly all & only discovered ports",
            "sea cruise rejects undiscovered city at controller gate",
            "UI row starts sea cruise that steers ship via real heading keys toward target",
            "physical helm key immediately cancels sea cruise (player takes helm)",
        ]

        def ensure_clean_free_sea(timeout: float = 30.0) -> bool:
            t_end = time.time() + timeout
            clean_since = 0.0
            while time.time() < t_end:
                st = pd.snap()
                sc = st["scene"]
                w = st["waitState"]
                free = (sc == "sea" and st["hud"]["portIndex"] == 0xFF and not st["menu"]["open"] and not st["menuHandlerOnStack"]
                        and not w["atMenu"] and not w["boxWaiting"] and st["covered"])
                if free:
                    if clean_since == 0.0:
                        clean_since = time.time()
                    elif time.time() - clean_since >= 0.8:
                        return True
                    time.sleep(0.3)
                    continue
                clean_since = 0.0
                if w["boxWaiting"] and not st["menu"]["open"] and not w["atMenu"]:
                    try:
                        pd.page.click("#dialogue-box", timeout=900)
                    except Exception:
                        pd.press_confirmed(ENTER, 0.5)
                    time.sleep(0.6)
                    continue
                if st["menu"]["open"] or st["menuHandlerOnStack"]:
                    pd.press_confirmed(ESC, 0.5)
                    time.sleep(0.6)
                    continue
                time.sleep(0.4)
            return False

        try:
            clean0 = ensure_clean_free_sea(30)
            pd.eval("() => { if (document.getElementById('sea-route-panel')) document.getElementById('sea-route-close-btn')?.click(); }")
            time.sleep(0.2)
            panel_ok = False
            for _open_try in range(3):
                if pd.eval("() => !!document.getElementById('sea-route-panel')"):
                    panel_ok = True
                    break
                ensure_clean_free_sea(15)
                try:
                    pd.eval("() => { const b = document.getElementById('sea-route-btn'); if (b && !b.disabled) b.click(); }")
                except Exception:
                    pass
                time.sleep(0.5)
                if pd.wait_js("() => document.querySelectorAll('#sea-route-list .sea-route-port-row').length >= 1", 5, poll=0.3):
                    panel_ok = True
                    break
            parity_sb = pd.eval("""() => {
                const pn = window.__DOS__.observer.readDgroup(0x5F54, 130*22);
                const disc = new Set();
                for (let i = 0; i < 130; i++) if (pn[i*22 + 0x15] & 0x10) disc.add(i);
                const rows = [...document.querySelectorAll('#sea-route-list .sea-route-port-row')].map(b => Number(b.dataset.portId));
                return { rows, allDisc: rows.every(id => disc.has(id)), missing: [...disc].filter(id => !rows.includes(id)), undisc: [...Array(100).keys()].filter(i => !disc.has(i)), discN: disc.size };
            }""") if panel_ok else {"allDisc": False, "missing": [1], "undisc": [], "rows": [], "discN": 0}
            env.check(g, CRUISE_NAMES[0], clean0 and panel_ok and parity_sb["allDisc"] and len(parity_sb["missing"]) == 0 and len(parity_sb["rows"]) == parity_sb["discN"] and parity_sb["discN"] >= 1,
                      f"cleanSea={clean0} panel={panel_ok} discN={parity_sb['discN']} rows={len(parity_sb['rows'])}")
            if panel_ok:
                pd.shot("sb_12_sea_route_panel")

            und_rej = False
            if parity_sb["undisc"]:
                uu = parity_sb["undisc"][0]
                r_u = pd.eval("(id) => window.__REMASTER__.startSeaCruiseToPort(id)", uu)
                st_u = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
                und_rej = (r_u is False) and (not st_u["active"]) and st_u["targetPortId"] != uu
            env.check(g, CRUISE_NAMES[1], und_rej, f"undRej={und_rej}")

            # Start UI row cruise on clean free sea (panel may have closed during reject test; reopen robustly)
            ensure_clean_free_sea(20)
            if not pd.eval("() => !!document.getElementById('sea-route-panel')"):
                pd.eval("() => { const b = document.getElementById('sea-route-btn'); if (b && !b.disabled) b.click(); }")
                pd.wait_js("() => !!document.getElementById('sea-route-panel')", 5, poll=0.3)
            dlist = pd.eval("() => window.__REMASTER__.getDiscoveredSeaPorts()")
            cands = [p for p in dlist if p["distance"] >= 35] or dlist
            tgt_sb = cands[0]
            pd.eval("(id) => { const b = document.querySelector(`.sea-route-port-row[data-port-id=\"${id}\"]`); if (b) b.click(); }", tgt_sb["id"])
            time.sleep(1.5)
            c_active = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
            s_init = pd.snap()
            p0 = (s_init["sea"]["playerX"], s_init["sea"]["playerY"]) if s_init.get("sea") else (0, 0)
            d_start = c_active["distanceToTarget"]
            min_d_sb = d_start
            moved_sum = 0
            prev_p = p0
            t_cs = time.time()
            cruise_diag = []
            ambient_boxes_closed = 0
            last_box_close_t = 0.0
            while time.time() - t_cs < 18:
                time.sleep(1.2)
                ss = pd.snap()
                cs_now = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
                # A passing NPC fleet / sea ambient bark can pop a pure 490B text box (0x912B print_message -> 490B
                # -> window_pop) within the first ~3s. seaPilot correctly auto-pauses for boxWaiting and resumes
                # once the player closes it; close pure text boxes here like a player so passive 18s sampling
                # actually observes resumed real-key steering instead of staring at an open prompt box.
                if ss["waitState"]["boxWaiting"] and not ss["menu"]["open"] and not ss["waitState"]["atMenu"] and time.time() - last_box_close_t >= 0.9:
                    last_box_close_t = time.time()
                    try:
                        pd.page.click("#dialogue-box", timeout=800)
                        ambient_boxes_closed += 1
                        time.sleep(0.45)
                    except Exception:
                        pd.press_confirmed(ENTER, 0.4)
                        ambient_boxes_closed += 1
                        time.sleep(0.45)
                    ss = pd.snap()
                    cs_now = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
                dg_diag = pd.eval("""() => {
                    const o = window.__DOS__.observer;
                    const ptr = o.readDgroup(0xc2d4, 2);
                    const fp = ptr[0] | (ptr[1] << 8);
                    const fl = o.readDgroup(fp, 0x1c);
                    return { f1005: o.readDgroupU8(0x1005), bdac: o.readDgroupU8(0xbdac), rawH: fl[0x1a], fx: fl[0] | (fl[1] << 8), fy: fl[2] | (fl[3] << 8) };
                }""")
                cruise_diag.append({"t": round(time.time() - t_cs, 2), **dg_diag, "bw": ss["waitState"]["boxWaiting"], "d": cs_now.get("distanceToTarget"), "ph": cs_now.get("phase")})
                min_d_sb = min(min_d_sb, cs_now["distanceToTarget"])
                if ss.get("sea"):
                    cur_p = (ss["sea"]["playerX"], ss["sea"]["playerY"])
                    moved_sum += abs(cur_p[0] - prev_p[0]) + abs(cur_p[1] - prev_p[1])
                    prev_p = cur_p
                if not cs_now["active"]:
                    break
            cs_end = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
            steer_ok = c_active["active"] and c_active["targetPortId"] == tgt_sb["id"] and (moved_sum >= 5 or min_d_sb < d_start - 3)
            env.check(g, CRUISE_NAMES[2], steer_ok, f"target={tgt_sb['name']} moved={moved_sum} dStart={d_start} minD={min_d_sb} initActive={c_active['active']} endPhase={cs_end.get('phase')} endActive={cs_end.get('active')} ambientBoxesClosed={ambient_boxes_closed} diag={cruise_diag[:4]}")

            st_before_key = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
            if st_before_key["active"]:
                pd.page.keyboard.press("8")
                time.sleep(1.0)
            st_after_key = pd.eval("() => window.__REMASTER__.getSeaCruiseState()")
            pd.eval("() => { if (document.getElementById('sea-route-panel')) document.getElementById('sea-route-close-btn')?.click(); }")
            env.check(g, CRUISE_NAMES[3], not st_after_key["active"], f"before={st_before_key['active']} after={st_after_key['active']}")
        except Exception as ex:
            existing = {r["name"] for r in env.results if r["group"] == g}
            for nm in CRUISE_NAMES:
                if nm not in existing:
                    env.check(g, nm, False, f"sea-cruise check block exception: {repr(ex)[:180]}")
            try:
                pd.eval("() => window.__REMASTER__.cancelSeaCruise()")
            except Exception:
                pass
        env.check(g, "zero console/page errors in sea_battle session", len(pd.errors) == 0, str(pd.errors[:3]))
    finally:
        pd.close()


# ----------------------------------------------------------------------------------------------
def group_mobile(env: Env):
    g = "mobile"
    # Portrait 390x844 touch
    pd = PD(env, query="nosave=1", width=390, height=844, touch=True, mobile=True)
    pd.group = g
    try:
        b = pd.boot_title(95)
        lm = pd.eval("() => window.__REMASTER__.getLayoutMode()")
        env.check(g, "mobile portrait (390x844) auto-boots to title in mobile-portrait layout", b and lm == "mobile-portrait", f"layout={lm}")
        pd.shot("mob_portrait_01_title")
        # Touch tap on title 繼續 button via touchscreen
        loc = pd.page.locator("#title-menu-box .menu-item").first
        loc.tap()
        sl = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
        env.check(g, "touch tap 繼續 on phone opens load ledger", sl)
        pd.page.locator('.slot-card[data-slot-index="6"]').tap()
        pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
        pd.page.locator("#saveload-confirm-yes").tap()
        ok_port = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.hud.portIndex === 82 && s.covered; }", 50)
        # advance street/post-load dialogs via touch on dialogue box
        t0 = time.time()
        while time.time() - t0 < 25:
            s = pd.snap()
            if s["scene"] == "port" and s["waitState"]["townFree"]:
                break
            if pd.page.query_selector("#dialogue-box"):
                try:
                    pd.page.locator("#dialogue-box").tap(timeout=1200)
                    time.sleep(0.8)
                    continue
                except Exception:
                    pass
            pd.tap(ENTER)
            time.sleep(0.8)
        s = pd.snap()
        env.check(g, "touch loads Kochi into mobile portrait town layout", ok_port and s["hud"]["portIndex"] == 82, f"scene={s['scene']} layout={pd.eval('() => window.__REMASTER__.getLayoutMode()')}")
        pd.shot("mob_portrait_02_town")

        # Harbor 補給 on phone is now FULL OIL (SupplyPanel, zero DOS). Verify:
        #  (a) supply panel opens in oil on mobile portrait with isFallbackVisible()==false;
        #  (b) manual virtual gamepad via real #btn-toggle-pad button still works on oil screens:
        #      tapping D-pad DOWN delivers a real key to the kernel (key_raw increases, cursor moves),
        #      and toggling #btn-toggle-pad again cleanly hides the pad — all with zero DOS shown.
        pd.eval("() => window.__REMASTER__.navigateToDoor(3)")
        t0 = time.time()
        while time.time() - t0 < 75:
            s = pd.snap()
            if s["scene"] == "harbor" and s["covered"] and s["menu"]["open"] and s["menu"]["verified"]:
                break
            if s["scene"] == "story" or s["waitState"]["boxWaiting"] or pd.page.query_selector("#dialogue-box"):
                pd.advance_once()
            time.sleep(0.6)
        if pd.snap()["scene"] == "harbor":
            pd.click_menu_label("補給", "#facility-menu")
            sp_oil_ok = pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); const sp = document.getElementById('supply-panel'); return !!(s.supply && sp && getComputedStyle(sp).display !== 'none') && !window.__REMASTER__.isFallbackVisible(); }", 20)
            env.check(g, "phone Harbor 補給 opens full oil SupplyPanel (zero DOS fallback)", bool(sp_oil_ok), f"supply={pd.snap().get('supply') is not None} fvis={pd.eval('() => window.__REMASTER__.isFallbackVisible()')}")
            pad_shown = False
            pad_hidden = False
            key_moved = False
            zero_dos_with_pad = False
            try:
                pd.page.locator("#btn-toggle-pad").tap()
                pad_shown = pd.wait_js("() => document.getElementById('touch-gamepad').classList.contains('visible')", 5)
                time.sleep(0.5)
                cur_read = "() => window.__DOS__.observer.readDgroupU16(0xa160)"
                mi0 = pd.eval(cur_read)
                kr0 = pd.eval("() => window.__DOS__.observer.hookHits('key_raw')")
                mc = pd.eval("() => window.__DOS__.observer.readDgroupU16(0xa158)")
                pd.page.locator("#touch-gamepad .pad-dir.down").tap()
                time.sleep(1.0)
                mi1 = pd.eval(cur_read)
                kr1 = pd.eval("() => window.__DOS__.observer.hookHits('key_raw')")
                key_moved = (kr1 > kr0) and (mc <= 1 or mi1 != mi0)
                zero_dos_with_pad = not pd.eval("() => window.__REMASTER__.isFallbackVisible()")
                pd.shot("mob_portrait_03_oil_pad")
                pd.page.locator("#btn-toggle-pad").tap()
                pad_hidden = pd.wait_js("() => !document.getElementById('touch-gamepad').classList.contains('visible')", 5)
            except Exception as _pe:
                print("   mobile oil pad exc:", repr(_pe)[:120], flush=True)
            env.check(g, "manual virtual gamepad on oil SupplyPanel drives kernel cursor via real keys with 0 DOS & hides cleanly",
                      bool(sp_oil_ok and pad_shown and key_moved and zero_dos_with_pad and pad_hidden),
                      f"spOil={sp_oil_ok} shown={pad_shown} keyMoved={key_moved} noDos={zero_dos_with_pad} hidden={pad_hidden}")
            # Leave supply back to harbor top menu via oil button
            if pd.page.query_selector("#sp-close-btn"):
                try:
                    pd.page.locator("#sp-close-btn").click(timeout=3000)
                    time.sleep(1.5)
                except Exception:
                    pass
        else:
            env.check(g, "phone Harbor oil panel test (harbor reached)", False, f"scene={pd.snap()['scene']}")
        env.check(g, "mobile portrait zero console/page errors", len(pd.errors) == 0, str(pd.errors[:3]))
    finally:
        pd.close()

    # Landscape 844x390 touch
    pd2 = PD(env, query="nosave=1", width=844, height=390, touch=True, mobile=True)
    pd2.group = g
    try:
        b = pd2.boot_title(95)
        lm = pd2.eval("() => window.__REMASTER__.getLayoutMode()")
        env.check(g, "mobile landscape (844x390) boots to title in mobile-landscape layout", b and lm == "mobile-landscape", f"layout={lm}")
        pd2.shot("mob_landscape_01_title")
        pd2.click_menu_label("繼續", "#title-menu-box")
        pd2.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
        pd2.page.locator('.slot-card[data-slot-index="6"]').tap()
        pd2.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
        pd2.page.locator("#saveload-confirm-yes").tap()
        okp = pd2.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.hud.portIndex === 82 && s.covered; }", 50)
        pd2.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return s.scene === 'port' && s.waitState.townFree; }", timeout=25)
        env.check(g, "mobile landscape loads Kochi covered", okp and pd2.snap()["hud"]["portIndex"] == 82, f"scene={pd2.snap()['scene']}")
        pd2.shot("mob_landscape_02_town")
        env.check(g, "mobile landscape zero console/page errors", len(pd2.errors) == 0, str(pd2.errors[:3]))
    finally:
        pd2.close()


def run_build() -> bool:
    p = subprocess.run(["npm", "run", "build"], cwd=GAME, capture_output=True, text=True)
    print("\n".join(p.stdout.splitlines()[-10:]), flush=True)
    return p.returncode == 0


def start_preview() -> subprocess.Popen:
    proc = subprocess.Popen(["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
                            cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    t0 = time.time()
    while time.time() - t0 < 60:
        try:
            with urllib.request.urlopen(f"{ORIGIN}/remaster/index.html", timeout=1) as r:
                if r.status == 200 and "文藝復興油畫重製版" in r.read().decode("utf-8", "replace"):
                    return proc
        except Exception:
            pass
        time.sleep(0.5)
    proc.terminate()
    raise SystemExit("vite preview failed to start on 4175")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-build", action="store_true")
    ap.add_argument("--only", default="newgame,heroes,sea_battle,mobile")
    args = ap.parse_args()

    os.makedirs(OUT, exist_ok=True)
    # Clean previous report/screenshots for an unambiguous artifact directory
    for f in os.listdir(OUT):
        fp = os.path.join(OUT, f)
        if os.path.isfile(fp):
            os.remove(fp)

    if not args.skip_build:
        if not run_build():
            print("RESULT: FAIL (npm run build)")
            return 1

    groups = [g.strip() for g in args.only.split(",") if g.strip()]
    proc = start_preview()
    t_start = time.time()
    report = None
    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            try:
                import traceback as _tb
                for g in groups:
                    print(f"\n================ GROUP {g} ================", flush=True)
                    try:
                        if g == "newgame":
                            group_newgame(env)
                        elif g == "heroes":
                            group_heroes(env)
                        elif g == "sea_battle":
                            group_sea_battle(env)
                        elif g == "mobile":
                            group_mobile(env)
                        else:
                            env.check("meta", f"unknown group {g}", False)
                    except Exception:
                        tb = _tb.format_exc()
                        print("GROUP EXCEPTION:", tb, flush=True)
                        env.check(g, "group finished without unhandled script exception", False, tb[-600:])
            finally:
                report = {
                    "duration_s": round(time.time() - t_start, 1),
                    "passed": sum(1 for r in env.results if r["ok"]),
                    "total": len(env.results),
                    "results": env.results,
                    **env.report_extra,
                }
                with open(os.path.join(OUT, "report.json"), "w", encoding="utf-8") as f:
                    json.dump(report, f, ensure_ascii=False, indent=2)
                env.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()

    print(f"\nSUMMARY: {report['passed']}/{report['total']} passed in {report['duration_s']}s (report: {OUT}/report.json)", flush=True)
    for r in report["results"]:
        if not r["ok"]:
            print(f"  FAILED: ({r['group']}) {r['name']} — {r['detail']}", flush=True)
    return 0 if report["passed"] == report["total"] else 1


if __name__ == "__main__":
    sys.exit(main())
