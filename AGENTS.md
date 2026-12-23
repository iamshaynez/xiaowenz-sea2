# 《大航海時代 II》文藝復興油畫重製版（路線 B：原版机器码内核 + 观测层 + NB3 表现层）

> 本文件是当前工程的**唯一现行说明**。仓库历史上曾有一条 TypeScript 自写规则的重写路线（Pixel Barista / `game/src/` / `verify_game.py` / `SNDT` 自研解释器 / `demos/` / `showcase/`），**已全部删除并废弃**。下文所有结论均以当前代码和真机运行为准。

---

## 1. 核心目标与不可违背的铁律

**产品形态**：用 js-dos（`dosboxDirect` 主线程 wdosbox WASM）**原样运行 1994 DOS 原版机器码（`MAIN.EXE`）**，由观测层（TSR `UW2TRACE.COM` + `game/kernel/observe.ts`）只读提取状态与事件，再用 **Google Nano Banana 3 重绘的「文藝復興油畫 + Depth-2.5D」素材与全新 UI/UX**（`game/remaster/`）作为玩家看到的游戏界面。

1. **内核零改动**：游戏规则、经济、物价、船只数值、门与碰撞、营业时间、六主角剧本触发与分支、随机数、海战与单挑判定**全部在 `MAIN.EXE` 里执行**。重制层只做「显示真实状态 + 把玩家点击转成真实按键发给 DOS」。**禁止在 TS 里自写/近似任何游戏规则。**
2. **游玩过程零内存写入**：重制层代码（`game/remaster/`）**绝不写客户机内存**——不瞬移、不改位置/金钱/时间（`autoWalk.ts` 全部是真实方向键点按，`selftest.py` 有静态护栏）。**唯一例外是测试脚本中显式声明的测试注入**（例如海战测试把敌舰队/敌旗舰挪到相邻格、改测试水手数），注入必须走正确地址并在测试报告里登记。
3. **原版目录只读**：`dos_game/` 严禁修改。构建/舞台镜像由 `tools/dos_re/stage_game.py` 复制到 `game/public/dos-game/`。
4. **常规内存直接读写，严禁每帧 `_dumpMemory(1)`**：物理地址 `< 0xA0000` 的字节就在宿主 `u8[MemBase + 物理地址]`（`MemBase = HEAPU32[25676080 >> 2]`）。统一用 `obs.readDgroup(off, len)` / `obs.mem.read` / `obs.mem.write(physAddr, bytes)`。**绝不要把物理地址直接当 `HEAPU8` 下标**（漏加 `MemBase` 会写进无关 WASM 堆内存，测试注入静默失效还破坏宿主堆）。跨 `0xA0000` 以上才走页处理器。
5. **模拟器会话串行**：同一时间只跑一个模拟器测试脚本，不要并行跑多个浏览器 DOSBox 实例（CPU 争抢会让动画和按键时序 flaky）。dev 模式下模拟器会话运行期间**不要改 `game/kernel/*` 或 `game/public/*`**（Vite HMR 会杀掉会话）；改完代码先停测试、重新 `npm run build` 再测。
6. **端口约定**：dev 服务器固定 **`127.0.0.1:5277`**（`strictPort`）；preview 默认 `4173`（`build_test.py` 用 4173，`remaster_e2e_test.py` 自用 4175）。**5199 和 5173 属于别的项目，绝不要用，也不要动 5173 上的其他 dev server。**
7. 除非用户明确要求，**不要执行 `git commit` / `git push`**。

---

## 2. 入口、启动链与存档

| URL / 产物 | 内容 |
| :-- | :-- |
| `/`（`game/index.html` → `dist/index.html`） | **就是重制版游戏本体**（直接引用 `./remaster/main.ts` 与 `./remaster/remaster.css`） |
| `/remaster/`（`game/remaster/index.html` → `dist/remaster/index.html`） | 同一个重制版游戏本体（两个入口等价） |
| `/kernel/`（`game/kernel/index.html` → `dist/kernel/index.html`） | 纯净诊断内核页：直接看原版 DOS 画面；无参数时无 observer，`?observe=1` 开观测桥，`?nosave=1` 关浏览器存档 |
| Cloudflare Pages（`npm run build:pages`） | `game/scripts/build_pages.mjs` 先跑 `npm run build`，再把 `dist/index.html` 写成自动跳 `./remaster/` 的引导页并写 `_headers`（注意这与裸 `npm run build` 的 `dist/index.html` 不同，`build_test.py` 测的是裸构建） |

### 2.1 启动链与自动进入（已修好“准备港口素材卡死”）

- 原版 autoexec：`UW2TRACE.COM`（观测 TSR 先驻留）→ `KOUKAI2.COM` → `FMDRV.COM` → `OPEN.EXE`（片头船动画，ESC 跳过）→ `MAIN.EXE`。
- `MAIN.EXE` 启动密码框在 `2E09:7CEC`，由 `main` 通过 `lcall` 调用，**栈上唯一返回地址为 `'0FEA:635D'`**。它直接读 BIOS 键盘环形缓冲（`0x40:0x1A/0x1C`），不走 `wait_input`、不发 `key_raw`，**按 Enter（257）或 ESC 即退出**；版本补丁 `0x7D3F: jmp 0x7d47` 使结果恒通过。
  - **`wait_input`（`0FEA:3EE0`）每次菜单处理按键都会触发，与密码框无关**——不要拿 `wiHits` 当密码框信号，**更不要向游戏打字 `12345`**（旧代码因此误把数字打进主菜单触发新游戏）。
- `game/kernel/boot.ts`：
  - `bootKernel` 启动 js-dos、渲染 canvas、同步存档；`Observer.create` 放到**后台异步循环**（每次 30s 超时、失败 5s 重试，不阻塞启动返回）。
  - 观测泵 `pump()` 用 `setTimeout(16)`（重制页传 `useRaf: false`，避免后台标签页 `requestAnimationFrame` 冻结导致观测停摆），泵内所有步骤包 `try/catch` 不让单次异常杀死循环。
- `game/remaster/main.ts` `runAutoBootToTitle()`：
  - 总预算 **120s** 墙钟。仅当 `!obs.armed && obs.locateMain() < 0` 时按间隔发 ESC 跳过片头；`obs.armed` 后检查 `obs.stack().includes('0FEA:635D')`，命中才按间隔发 `Key.ENTER`。
  - 满足揭开幕布条件（`isBootRevealReady`）：已 covered，且为「`title` 且 4 项 verified 主菜单」或「`port`/`sea` 且 HUD 已初始化」。
  - **零死屏保险**：`renderLoop` 监控未覆盖连续时间——`interactive_dos` 且未覆盖 ≥160ms 立即展示 DOS 原版画面（先预热几帧避免黑闪）；`transition` 持续 >2s 或 `bootTimedOut` 也自动露原版画面。任何未知状态最坏 2 秒内显示原版 DOS，绝不卡在一张没按钮的画上。
  - 幕布期间 `InputGate` 拦截所有物理按键（`setBootingProbe`），防玩家乱按进入异常菜单；Tab 信息抽屉只在 `bootCompleted` 且正常城镇/海上游玩场景允许打开，离开即自动关闭。

### 2.2 浏览器存档

- `game/kernel/saves.ts`：把模拟器 C 盘里的 `KOUKAI2.DAT`、`USERNAME.DAT` 原样镜像到 IndexedDB（库 `xiaowenz-sea2-kernel`），下次启动由 `loadSavedFiles` 在原始文件之后挂载（覆盖出厂文件）。
- 存档文件分几步写入模拟器（DOSBox 主机缓冲），所以观测模式下 `save_game` 钩子后每 0.5s 比较一次直到稳定 6s，同时**每 20s 有一次全局兜底清扫**，页面隐藏/关闭/退出时再同步；启动时 `rememberFiles` 记录出厂签名，没写过的文件不存。
- `?nosave=1` 完全关闭持久化（所有 Python 测试驱动默认带它；`newgame` e2e 专门测带存档持久化）。

---

## 3. 观测契约与已机器码核实的结构（精简版）

地址写法：`文件段:偏移`；`DS = exe_base + 0x3815`（DGROUP），`DG[x]` 指 DGROUP 偏移 `x`；`obs.exeBase` 是文件段 `0000` 的运行时基段。`obs.readDgroup(off, n)` 直接读常规内存。`obs.stack()` 返回由内向外扫描到的活返回地址（`'seg:off'`，扫描 4KiB、认 `E8/9A/FF /2,/3` 调用点）；`obs.hookHits(name)` 读 TSR 内钩子命中计数（`u16`）。

### 3.1 断点与事件（`game/public/kernel-assets/`，由 `tools/dos_re/gen_hooks.py` 生成）

- `hooks.json`：24 个 `int D1` 断点（含文件原字节与预算好的转移桩序言）；`koei_tw.json`：KOEI-TW → Unicode；`state_fields.json`：35 个轮询 DGROUP 变量；`scenes.json`：场景根代码范围（同段互不重叠）；`menus.json`：`MENU.DAT` 全部 61 条记录的完整菜单项（不是只取第一项）。
- 主要事件：`text`（`print_str` `0000:4B9C`：原文字节、Unicode、x/y 像素、颜色、`caller`）、`glyph`（`draw_glyph` `0000:46E0`：`x = AX*8` 像素宽 8，汉字占 16px 宽两列）、`key_raw`（`0000:3FCB`）、`key_code`（`0000:405E`）、`menu_load`、`menu_open`（`0FEA:442D`）、`menu_result`（`0FEA:449D`）、`state`、`scene`，以及设施/海战/剧情流程钩子。
- **场景判定中的海陆共用修正（重要）**：
  - `port_read_key`（`1FD9:1361–13C1`）在 `scenes.json` 里属于 `port` 根，但**海上 `sea_step` 也调它读键**（栈上会出现 `1FD9:136C`）；`slot` 根（`town_scene`/`slot_loop` `0FEA:B332–B4FA`）同样陆海共用。
  - 因此 `observe.ts` `pollScene` 每次**直接读实时 `DG[0xCAE]`**（`0xFF` = 海上，读 DGROUP 字节无轮询延迟）：`name === 'slot'` 按 `0xCAE` 归为 `sea` 或 `port`；**`name === 'port'` 且 `0xCAE === 0xFF` 时也归为 `sea`**。不加这条，海上每次读键都会被误判为 `port`，重制层随即掉进 `scene_transition` 死循环回退。
  - `fleet_command_menu`（`1FD9:10A8`）落在 `fleet_menu` 范围（`1FD9:0FDC–119E`）内，所以海上按 F3 弹出的 6 项战斗指令菜单在事件里 `scene` 报为 `fleet_menu`（菜单内容与行为完全正常）。

### 3.2 键码（js-dos `Key` 来自 `game/kernel/boot.ts`）

- `Key.ESC=256, ENTER=257, TAB=258, RIGHT=262, LEFT=263, DOWN=264, UP=265, F1=290, F2=291, F3=292, F4=293, KP0..KP9=320..329`。数字键 `'0'..'9'` 即 ASCII 48–57。
- 给 `ci.sendKeyEvent` 必须发上述 js-dos 键码（例如 Enter 是 **257**，不是 13；`13` 发给模拟器不会被当成回车！）。`InputGate.tapKey(code, holdMs=80)` 发真实按下/抬起。
- 游戏内部 `translate_key`（`0000:3FC5`）再折算成游戏键码，随后 `port_read_key`（`1FD9:1361`）二次折算右侧四按钮键：**F1 → `0x2F`、F2 → `0x2A`、F3 → `0x2B`、F4 → `0x3D`**（方向键 1D–1F 等、ESC `0x1B` 原样）。
- **用宏按键要防 `flush_keys`**：原版光标动画期间会清键缓冲，被吞的键**不会触发 `key_raw` 钩子**。因此 `InputGate` 的菜单宏用 `tapConfirmed()`：每发一键后轮询 `key_raw` 命中计数变化确认 DOS 真读到了，再等 ~420ms 光标动画落定，绝不把“被吞的键”误判成“方向无效”。`selectMenuItem(targetIdx, expectedCount, preferKey?)` 还支持指定首选方向键（如主角选择页 `profile_card` 用 `preferKey = Key.RIGHT` 直达）。对话点击 `advanceDialogue` 有 260ms 节流防双击连跳两页。

### 3.3 菜单与覆盖/回退策略（`model.ts`）

- 菜单变量（快照时**直接读实时 DGROUP**，不等 `state` 事件）：`DG[0xA158]` 项数、`0xA160` 光标、`0xA14C` 禁用位、`0xA156` 列数。
- `menuHandlerOnStack`：40 层栈内存在 `0x0FEA:[0x3EE0, 0x44C4)`（覆盖 `wait_input`/`menu_loop`/`menu_handler`，兼容光标动画压在上面的绘制帧）。`menu.open` 以 `menu_open`/`menu_result` 为准并带栈活性自愈，不受 `scene`/`window_pop` 事件干扰。
- **菜单项真源与 `verified` 标志**：
  - `menu_draw_items`（`0FEA:39DA`）在 `menu_open` 前用 `caller === '0FEA:3A6E'` 的 `print_str` 逐项打印。`model.ts` 抓紧邻 `menu_open` 前的 `0x3A6E` 批次（按间隔 ≤220ms、回溯 ≤3.5s）匹配 `count`，匹配上则 `menu.verified = true`；否则 `verified = false`。
  - **每次 `menu_open`（非 yesno）和 `menu_result` 都先清空 `menu.items`**——绝不让上一个菜单的残留项（如 `['是','否']`）显示在新菜单上。
  - `menu_open` 栈上第一个返回地址 `stack[0]`（`off & 0xFFFF`）的特判：
    - `0x48EC`：`yes_no_prompt`（`0FEA:47FC`），固定 `items = ['是','否']`、`kind = 'yesno'`、`count = 2`、verified（下标 0 = 是，返回 1）。
    - `0x46C7`：`character_select`（`0FEA:4684` 包装），`kind` 为 `'charselect'`（>20 项为 `'grid'`），不 verified → 回退 DOS。海战 13×12 选格窗也是它（`mc = 156`）。
    - `0x453F`：`facility_menu_handler`（`0FEA:44C4`）内调 `menu_handler` 处——设施顶菜单、`sub_menu_run`、`story_ask` 剧情选择都走这里（普通 `0x3A6E` 批次捕获，可 verified）。注意：`story_ask` 传入 `0xA152 == 0` 时，按 ESC 会在 `0FEA:454B` 被吃掉并**重开菜单**，所以剧情选择菜单不能靠 ESC 退出。
- **`interactive_dos`（露出原版 DOS 画面 + 黄铜虚拟手柄）触发条件**（刻意保真设计）：
  - 复杂无钩子等键界面：`list_menu`（`listWaiting`）、名字网格（`mc === 0x75` 或 `0xFEA` 名字网格栈）、数字键盘（`0000:5597` 栈）、`character_select`（`0x46C7` 非海战格窗）。
  - 设施子画面（非顶菜单 `topMenuStack` 且进入子菜单/子窗，如买卖表格、价格表等）：`facilitySubscreen` 粘性保持 DOS，直到回到设施顶菜单（`0x0FEA:0xB5CE..B5F4` 或 `0x1FD9:0xD7C..DDA`）或离开设施。
  - 战果（`encounter`）进入交互性战利品流程后 `encounterDosFlow` 粘性保持 DOS，直到回海上。纯文本 `boxWaiting` 页仍可油画对话框覆盖。
  - 未 verified 的菜单不渲染自绘按钮，交还原版画面（防“画错菜单项”），`transition` 有 2s 保险阀绝不死屏。
  - 四种不经 `wait_input` 的等键位置（写驱动/宏时用栈帧认它们）：文字框 `sub_0FEA_490B`（`0FEA:4994` 打字中 / `0FEA:49BF` 等键）、`list_menu`（`0FEA:5AC4`）、名字网格 `poll_key`（`0FEA:358D` 附近）、数字键盘（`0000:5597–0x592A`，轮询点 `0x5443`/`0x55DA`）。

### 3.4 城镇、门、营业时间与存档（按反汇编核实，**旧版 AGENTS 表格是错的，以此为准**）

- 门序（`MENU.DAT` 记录 58）：`0 市集 · 1 酒店 · 2 造船廠 · 3 港 · 4 旅店 · 5 皇宮 · 6 事務所 · 7 非玩家 · 8 銀行 · 9 商店 · 10 教會 · 11 占卜師`。
  - 设施函数：市集 `1FD9:5569`、酒店 `78F5`、造船 `CC01`、港 `8993`、旅店 `8F84`、皇宫 `ACDA`、事务所 `D40F`、非玩家 `E2A4`、银行 `9511`、商店 `A06E`、教会 `CEDE`、占卜 `D647`（均在 `1FD9`）。设施经 DGROUP 远指针表 `DG+0xA612`（16 项：0–11 门，12–15 = 右侧四个按钮 F1–F4）`lcall` 调用。
  - 顶菜单项数：市集 4（買進/賣出/投資/物價）、酒店 6、造船 6、港 3（出航/補給/船塢）、旅店 3（閒聊/海港支持度/就寢）、皇宫 5、事务所 2、银行 4、商店 3、教会 2（部分有菜单项禁用或无菜单项门如非玩家只打印讯息）。**无船时 `list_fleet_ships` 禁用买/卖相关项**：例如卡特琳娜开局无船、金钱为 0（`DG[0x12AE] = 0`），市集 `買進/賣出` 禁用掩码含 `0x03`（UI 按钮正确置灰！）。
- **营业时间**（`town_after_step` 跳转表 `0FEA:B85C`；小时 `h = floor(timeSlot / 3)`，`timeSlot = DG[0x535]` 20 分钟一格 0..71）：

  | 门 | 营业时间（小时 `h`） |
  | :-- | :-- |
  | 3 港 / 4 旅店 / 7 非玩家 | 全天 24h |
  | 1 酒店 | `h < 4 || h >= 8`（08:00–次日 03:59） |
  | 9 商店 | `8 <= h < 20` 之外加**凌晨密商 `h === 2`（02:00–02:59）**，精确槽区间 **`slot ∈ [24,60) ∪ [6,9)`**（注意 04:00–07:59 槽 `[12,24)` 是关门的！） |
  | 10 教會 | `h >= 4`（`slot >= 12`） |
  | 11 占卜師 | `h >= 16`（16:00–23:59，`slot >= 48`） |
  | 0 市集 / 2 造船廠 / 5 皇宮 / 6 事務所 / 8 銀行 | `4 <= h < 20`（04:00–19:59，`slot ∈ [12,60)`） |

  （酒店 1 精确槽区间为 `slot < 12 || slot >= 24`；港/旅店/非玩家 3/4/7 全时段走 `0xB8C0` 开门分支。门 9 的 8 个边界槽 `5/6/8/9/11/24/59/60` 已用 `tools/dos_re/shop_hours_test.py` 在塞维利亚真机踩门验证，报告 `out/dos_ref/traces/shop_hours_branch_test.json`。）

- 时钟日期：`DG[0x532..0x535]` = 年−1501、月−1、日−1、20 分钟槽；就寢（旅店第 2 项）只设 `DG[0xCB0] |= 0x80`，回城镇后日切换推到次日 08:00（槽 `0x18`），**不存档**。
- **门口事件顺序与“退一格”**（`0FEA:B8FD` 起，`town_after_step`）：
  1. 查门号与营业时间后，**游戏自己执行 `inc word ptr [0xCBA]`（把主角往南退一格到门外，例如踩上门 `(65,56)` 后主角变为 `(65,57)`）**。
  2. 依次跑 `story_lookup` → `story_event_due` 与 `story_lookup_b` → `story_event_due_b`。若事件接管（`[bp-4]`/`[bp-2]` 为 0，非门 4），**直接返回城镇空闲、不调用设施函数**。
  3. 否则才做信誉/欢迎分支并经 `DG+0xA612` 调设施函数。
  - 实例（真机核实）：卡特琳娜塞维利亚第一章，去市集门 0 触发「桑多中尉刚来找你，很可能去城堡右側的司令部了」事件（不进店，退回 `(65,57)`）→ 去**门 7 `(83,8)`（司令部）**触发 17 句艾澤格司令告知米邾羅准將舰队遇难主线 → 再回市集门 0 播一小段安慰剧情后**正常进入市集 4 项菜单**。
  - 因此：**门剧情属于玩家，自动寻路绝不代答剧情、绝不回城后再踩门重播**。
- **城镇碰撞与 NPC**：
  - 实时 96×96 地图远指针在 `DG[0x3F4]`（off）/`DG[0x3F6]`（seg）（与 `portmaps.bin` 切片一致，回退用后者）。
  - `MAIN.EXE 0000:6076` 精确地形判定：站在 `(tx, ty)` 时检查**下一行** `rowBelow = (ty + 1) * 96` 的 `map[rowBelow+tx]` 与 `map[rowBelow+tx+1]`，令三阈值为 `t79, t7A, t7B = DG[0xBD79..0xBD7B]`，可走当且仅当 `a < t7A && (b < t79 || b >= t7A) && b < t7B`。用 `ty` 而非 `ty+1` 会导致大量门算出来不可达。
  - `town_move` 被挡时会朝较近开阔侧横移一格（BFS 寻路必须把横移当“非预期落点”重新规划，别写瞬移）。NPC 在 `DG[0xCBC]`，**8 个 × 3 字节 `(x,y,dir)` 共 24 字节**（`cmp bx, 8`），白天 `0x0C <= slot < 0x3C` 阻挡周围格。
- **存档唯一入口**：指令菜单（城镇 F4 / `0x3D`）→ `功能` → `系統功能`（记录 20：環境設定/儲存檔案/取出存檔/結束遊戲）。存档/读档函数 `save_game`（`0FEA:6E50`）/ `load_game`（`0FEA:6C9F`）在入口触发钩子（早于槽列表）。
  - 文件 `C:KOUKAI2.DAT` 328,991 B：第 0 字节 + 10 个 15B 头（`0x001` 起，格式 `"17/  5/1522"` 即 `%2d/%3d/%4d` + `[0]` + 港号 + 标志 + `[0]`）+ 10 个 `0x8074` 槽块（从 `0x97` 起：每块 = `DGROUP[0xCA4..0x8778)` `0x7D74` 字节 + `0x300` 字节缓冲）。
- 常用 DGROUP 表速查：
  - 金钱 `u32(0x12AE)`；主角 `u8(0x12B5)`（0 約翰 1 卡特琳娜 2 奧托 3 恩斯特 4 皮耶德 5 阿蘭）；所在港 `u8(0xCAE)`（`0xFF` 海上）；场景进入标记 `0xCAF`（`0xFF` 从海上来 / `0x82` 存档读档保持原位）。
  - `port_name_record` `DG+0x5F54`（22B×130：+0/+2 u16 世界坐标 x/y，+4 起 15B 名，+0x15 低 3 位文化区）；`port_record` `DG+0x6A80`（37B×100：均价指数 = `floor(avg(pr[0x0E..0x17])) + 50`，文化区在 `+0x21`）；`char_record` `DG+0x12B6`（50B×120）；`shipclass_record` `DG+0x2A26`（22B×20）。
  - 舰队表 `port_ships_record` `DG+0x2E76`（133B×70：海上同时作为海上舰队记录：+0/+2 u16 x/y，+0x1A 航向，+0x1B 类型〔1 商 4 追击 5–7 敌国 8 海盗 9 驻港海军 10 私掠〕，+0x29 标志〔0x01 活动 0x10 在港 0x20 抛锚〕，+0x2A 编号，+0x2B 船 10×9B；玩家舰队指针 `DG[0xC2D4]`）。
  - 单船记录（`fleetPtr + 0x2B + 9*i`，在队 `(sr[8]&0x30)===0x10`）：u16 水手 `+0`、当前/最大耐久百分比 `+2/+3`、转向 `+4`、推进 `+5`、船名型录索引 `sr[7]` → 船名记录 `DG+0x5892 + idx*22`（+0 名无「號」后缀，+0x0F 船型 0..24，+0x11 武器数）。
  - 补给 `fleet_record` `DG+0x52D4 + 30*i`：水 `u16(+0)`、粮 `u16(+2)`（原始值 ÷10 得单位数）、資材 `u16(+4)`、彈藥 `u16(+6)`、船长 `+0x1B`；可航行天数 = `floor(min(Σ水raw, Σ粮raw) / max(1, Σ船员))`（`1FD9:7BF9`）。航速 `u16(DG[0xBDCA])`（由状态面板函数 `0000:8067` 在 `0x8322` 写入，起步时低，风帆顺起来后升高；船在 `DG[0xBDA8]` 位 `0x80` 表示航行态）。

### 3.5 海、海战、单挑与剧本引擎

- **海上键与指令菜单（已反汇编核实，纠正旧认知）**：
  - 设定航向用数字键 `'1'..'9'`（对应八航向 + 中央点选目的地），写入玩家舰队 `+0x1A` 后**船按航向连续巡航**（风影响速度，频繁重设航向会打断加速，驾驶时设一次就让它开）。
  - **ESC 和 `'0'` 在海上不打开指令菜单**：`sea_step`（`1FD9:13C1` 起）里它们只置 `DG[0xA9C8]` 位 0 清底部消息区，随后在 `0x147C` **再读一次键**交给 `sea_turn`。
  - **海上指令菜单 `sea_menu`（`1FD9:119E`，6 项）由 F4 打开**：`Key.F4 (293)` → `translate_key` 得 `0x19` → `port_read_key` 折成 `0x3D` → `sea_turn`（`1FD9:1278`）查 13 项表 `DG+0xA9D8`（9B/项：x,y,w,h u16 + 键字节）：0–7 是罗盘航向，8 是 `'5'`（`0x35` 点选目的地 `2E09:310B`），9–12 是键 `0x2F / 0x2A / 0x2B / 0x3D`（F1/F2/F3/F4）经远指针表 `DG+0xAA4E` 调 `info_menu (1FD9:0E33)` / `fleet_menu (0FDC)` / `fleet_command_menu (10A8)` / `sea_menu (119E)`。
  - `sea_menu` 项固定 6 项（MENU.DAT 记录 46 或 29）：`委任(0) / 停船·出航(1) / 靠港(2) / 登陸(3) / 隨身物(4) / 功能(5)`——**`靠港` 恒为下标 2，`功能` 恒为下标 5**。UI `#sea-cmd-btn` 发 F4；`#btn-dock-port` 调 `inputGate.dockAtPort()` = 发 F4 → `selectMenuItem(2, 6)`（测试驱动它时必须给宏独占菜单时间，不能同时盲按 Enter 抢走「停船」！）。
  - **靠港的真正内核判定（`arrive_port_check` `0FEA:C0D9`，实测核实）**：不是「离港图标距离 ≤5」。它把船坐标 `shipX, shipY` 换算到**当前 96×96 海块瓦片地图**（`DG[0x3F4]` off / `DG[0x3F6]` seg 远指针，常规内存段 `mSeg` 上限是 `0xA000` 不是 `0x9BF`）局部格 `cCol = (shipX % 720) - 24*di`、`cRow = shipY - 24*bx`（其中 `di = clamp((shipX/24)%30 - 1, 0, 27)`、`bx = clamp((shipY/24)%45 - 1, 0, 42)`），再遍历**固定表头 `DG+0xA6E8` 的 12 对带符号字节偏移**（船周围 5×5 外圈 12 格，`DG[0xBB2E]` 只是循环里的自增工作指针，跑完停在表中间，不要拿它当表头！）查找值为 **`0x74` 或 `0x78`** 的港口栈桥瓦片。找不到就**静默返回、不弹提示、船继续按原航向巡航**。找到后经 `0xBCAA` 查港号写 `DG[0xCAE]`，检查 `0xC0AC` 准入后弹 **`在柯欽靠港…可以嗎？` 二项菜单（普通 `menu_handler` 2 项，项为 `['是','否']`）** → 选是后经 ~8s 入港绘制与窗口过渡（期间 `scene` 短暂为 `command_menu`/`?` 且 `atMenu=False`）最终落到 `scene='port'`、`townFree=True`。
  - `model.readSea` 按上述原式计算 `sea.canDockNow`，UI 只在 `canDockNow` 为真时显示绿色 `#btn-dock-port`（「可靠港 · 立即靠岸」）；`model.yesNoPrompt` 同时识别 `yes_no_prompt` 与 verified 的 `['是','否']` 二项菜单并统一走带题干的 `buildYesNoBar`（题干取字形重建 `boxLines` 并过滤状态栏固定词，`buildFacilityMenu` 内部也兜底把 yesno 转给 `buildYesNoBar`）。
  - 海上 `command_menu` / `system_menu`（F4→功能）/ `info_menu` / `fleet_menu` 在 `portIndex === 0xFF` 下都归属海场景（`model.isSeaScene` 与 `uiOverlay.isSea` 均包含），顶菜单 verified 时用油画覆盖；子画面未 verified 自动回 DOS。海上右侧菜单打开时左下罗盘面版按钮自动禁用防误触菜单键。
  - 海上的随机遭遇实质是 NPC 舰队坐标碰撞（`sea_after_step` `0FEA:B148` 扫舰队记录，进入 0x48 像素或同格且类型匹配触发 `0FEA:A2CD` `encounter`）。
- **海战与单挑要点**（整场链路真机验证脚本：`tools/dos_re/battle_test.py` 与 `remaster_e2e_test.py` 的 `sea_battle` 组）：
  - 開戰：海上 F3 → `戰鬥`（`1FD9:10A8` 菜单 6 项：偵察/交涉/戰鬥/隊形變更/糧食分配/酬金設定）→ `0FEA:1181`：夜间拒绝（`slot < 0x0F || > 0x3B`）→ `0FEA:314A` 列出切比雪夫距离 ≤2、活动、不在港、非玩家的舰队（先看 `encounter` 场景）→ 敌舰队 `list_menu` → 是/否 → `naval_battle`（`0000:FCF9`）→ 序曲 `battle_prelude`（文本页 `atMenu` 时按 Enter）→ `battle_round`（`0000:FE38`）。
  - `battle_round` **每场只进一次钩子、内部循环整场回合**；指令菜单禁用掩码在**菜单画出那一刻**由 `0000:B751` 算一次——若做测试相邻注入，必须在 `battle_round` 钩子刚触发、`menu_count == 8` 出现前注入（与 `battle_test.py` 一致）。
  - 舰表 `DG+0x97E0`（4 条 × 8B 近指针结构：`[首舰近指针, next, 舰队记录指针, -]`，`[0]` 我 `[1]` 敌，近指针均为 DGROUP 偏移）；舰记录 `+2` → 数据指针（其 u16 = 水手数，`+2` = 当前耐久百分比）、`+4` 位置 `col + row*52`（u16 线性位置）、`+8` 下一舰、`+0xA` 朝向 0..5、`+0xC` 标志（0x40 退出）、`+0xD` 阵营标志（`>>4 & 1`）、`+0xE` u16 炮弹数、`+0x15` 炮击射程字节。
  - 六方向表 `DG+0x9C06`（6 × 3 个 u16：dcol、drow_even、drow_odd；`0xFFFF` = −1）：0 上、1 右上、2 右下、3 下、4 左下、5 左上。当前一方/当前舰 `DG[0x9BC0/0x9BC2]`；结束标志 `DG[0x9BFB]`（單挑胜 = 6）。
  - 指令菜单 8 项（MENU.DAT 50）：移動(0)/攻擊(1)/情報(2)/信號(3)/作戰(4)/停船(5)/隨身物(6)/撤離(7)。**首回合第一张菜单禁用位 `0x82`**（攻擊与撤離禁用）；**移動之后第二张菜单变为 `0x80`**（攻擊可用）——先移動后攻擊。
  - 选格窗：`u8(DG[0x9BEF])` 窗口左列、`u8(DG[0x9BF0])` 窗口顶行（**都是 1 字节，旧代码把行读成 u16 是错的**），13 列 × 12 行；窗内线性光标 `DG[0xA160]` 与副本 `DG[0xA15A]`，`idx = (col - wc) + (row - wr) * 13`。按键：←/4 = −1，→/6 = +1，↑/8 = −13，↓/2 = +13，7/9/1/3 = 六边形斜向，Enter 选格、ESC 结束路径选择（0 步 ESC 直接到「請選擇移動方向？」朝向提示，选自己格 = 保持原朝向）。`model.readBattle` 输出的 `cursorCol/cursorRow` 是**棋盘绝对坐标**（`windowCol + cursorIdx%13`、`windowRow + floor(cursorIdx/13)`）。
  - 攻击阶段（`0000:AC7D` → `0000:A40A`）：炮线可达敌舰格标 **`0x42`**、相邻格标 **`0x41`**（写在远指针 **`DG[0x97D4]` off / `DG[0x97D6]` seg** 指向的缓冲里，**缓冲下标就是 `[ship+4]` 线性位置 `col + row*52`**，`ACFA` 用 `test byte es:[bx], 2` 分流）。炮线判定 `D931` 要求 `word [cur_ship+0xE] != 0`（当前舰弹药非零）且经 `D808` 检查 `dist <= byte[cur_ship+0x15]`（射程）且 **`dist != 1`**（相邻不能直接炮击，只能接舷），扇区按 `facing % 3` 三分（`0`: `|dy2|<=|dx|`；`1`: `c1<=c0` 取 `Y2_t<=Y2_o`、`c1>c0` 取 `Y2_t>=Y2_o` 且 `|dy2|>=|dx|`；`2`: 与 `1` 上下号相反；`Y2 = 2*row + (col&1)`）。`AC7D` 会从 `[cur_ship+0xA]` 重新拷朝向进 `0x9BE4`，所以测试注入朝向必须写舰结构 `+0xA`（直接写 `0x9BE4` 会被覆盖）。
    - 选目标格在炮线上（`0x42`）→ **炮击 `0000:E8CC`**（结尾 `0000:E917 dec word ptr [bx+0xE]` 扣当前舰 1 发炮弹，不进入单挑）。真机验证脚本 `tools/dos_re/cannon_branch_test.py` 已两次独立实测复现：炮弹 `30 → 29`、敌旗舰耐久由 `100` 降至 `56～57`（伤害含随机浮动）、`duel` 钩子 0 增长、0 console error（报告 `out/dos_ref/traces/cannon_branch_test.json`）。若 `A40A` 找不到任何 `0x41/0x42` 目标则 `AC7D` 静默 `retf` 直接回 8 项菜单，测试脚本此时**不要补按 ESC/Enter**。
    - 相邻不在炮线（`0x41`）→ 接舷对**敌方旗舰首舰** → `與敵船長決鬥嗎？`（注意原版是/否框偶发自闭，`battle_test.py` 用「等到 `menu_open` 或 `duel` 命中再按 Enter + 最多 3 次重试」规避，重制 e2e 同样采用）→ `duel`（`0FEA:2D1A`）。
  - 单挑状态（`model.readDuel`）：对手结构块在 `DG[0x9D44]`（`ptrA = u16(+0)`、`ptrB = u16(+2)`，指针指向 `char_record` `0x12B6 + charId*50`，据此判定 `ptrA/ptrB` 哪边是玩家；`d48 = u16(DG[0x9D48])` 朝向标志）；量规 `u8(DG[0x9C2A])` 范围 0..200 初值 100，左值/右值由 `d48` 与当前方换算；装备由 `ptrA/ptrB` 对应槽位指针取武器/护甲道具 ID，道具名在 `DG[0x8248 + itemId*20]`；回合三招菜单 `menu_open` 栈 `stack[0]` 低字 `0x45EC`（劈刺/橫斬/力劈 与 化解/力敵/閃躲）。
- **剧本（`EVENT<n>.DAT`，n = 主角+1）与对话捕获**：
  - `story_lookup`（`2E09:5481`）按 `(港, 设施)` 查索引（`0xA3` 补给村通配、`0xFF` 通配或结束），`story_event_due`（`2E09:53F0`）→ `story_eval`（`2E09:534B`）执行字节码：`opcode>>6` 四类处理器（`0x00` 条件 A `4BA9` / `0x40` 条件 B `4D93` / `0x80` 条件 C `4ECD` / `0xC0` 动作 `story_action` `5031`），动作 64 项跳转表在 `2E09:5055`（`0xC7` = 调文字框 `sub_0FEA_490B` `0x510E`；`0xC9` = `story_ask` 选择 `0x512A`）。**动作码的精确语义不需要在 TS 里重写**，由内核执行、观测层读效果。
  - 事件游标：进度块/子记录存 `DG[0xD5E]/[0xD5F]`，脚本正常推进分支设置内部 `0xB88E/0xB88C` 标志才在 `story_eval` 结尾 `inc` `0x40D/0x40C`；只走文本提示的分支不推进游标（如门事件引导你去别处），这是原版正常逻辑。
  - **剧情文本唯一干净全句来源：`print_str` 且 `caller === '2E09:3DA7'`（`story_print_text`）**——`text` 直接就是整句（如 `'〔桑多中尉〕\n卡特琳娜，我可找到你了，艾澤格司令在叫你呀。'`），常见坐标 `(x=192,y=32)` 或 `(x=248,y=192)`。`model.ts` 将它写入独立的 `storyLines`（不等 `scene` 三帧防抖，绝不被 `draw_glyph` 碎片覆盖）；`story_text_clear` 只标记下次替换不清空当前行防闪空。离开 `story` 场景时清空 `storyLines`。非剧情的街头 NPC 小框只有 `draw_glyph` 没有 `print_str`，用修正过「汉字占 2 个 8px 列」空格规则的 `buildBoxLinesFromGlyphs` 重建（y 聚类 ±4px）。

---

## 4. 当前代码与资产布局（已清理后的真实结构）

```text
├── AGENTS.md
├── dos_game/Uncharted.Waters.2/sea2/     # [只读] 原版 DOS 游戏文件，绝不修改
├── game/                                # 唯一 Web 工程（Vite + TS + Three.js + js-dos 8.5.4）
│   ├── package.json                     # scripts: dev(5277 strictPort) / build(tsc --noEmit && vite build) / build:pages / preview(4173)
│   ├── tsconfig.json                    # strict；include 只有 ["kernel", "remaster"]
│   ├── vite.config.ts                   # base './'，dev 5277 strictPort；rollup 三入口 index.html / remaster/index.html / kernel/index.html
│   ├── index.html                       # 根入口 = 重制版游戏
│   ├── kernel/                          # 原版内核与观测层（不实现任何游戏规则）
│   │   ├── boot.ts                      # js-dos 启动、画帧、键码 Key、Observer 后台创建、存档同步（含 20s 兜底）
│   │   ├── kernel.ts / index.html       # 纯净 /kernel/ 诊断页入口
│   │   ├── observe.ts                   # 观测桥：TSR int D1 断点、常规内存直接读写、40 字栈扫描、海陆场景修正
│   │   └── saves.ts                     # KOUKAI2.DAT / USERNAME.DAT ↔ IndexedDB 原样镜像
│   ├── remaster/                        # ★ 重制表现层（只做显示和发真实按键，零规则、零 RAM 写入）
│   │   ├── main.ts                      # 入口编排：自动过片头/密码、预热资产、主循环、2s 零死屏保险阀、__REMASTER__ 调试接口
│   │   ├── model.ts                     # GameModel 快照：菜单捕获与 verified、覆盖/回退决策、海/城/战/单挑数据（全读 DGROUP）
│   │   ├── uiOverlay.ts                 # DOM 覆盖 UI：标题/新游戏选将/存读档账本/城镇/海/菜单/剧情对话与选择/海战/单挑/是与否（section 缓存 + 原地更新状态防点击丢失）
│   │   ├── inputGate.ts                 # 物理键闸门、Tab 抽屉守卫、tapKey、key_raw 确认宏 selectMenuItem / dockAtPort(F4) / 名字网格默认名
│   │   ├── autoWalk.ts                  # 真实方向键 BFS 自动寻路（实时 96×96 图 + 0x6076 y+1；避开非目标门；只翻街头闲聊框；剧情即停；净推进看门狗防横滑死打转）
│   │   ├── sceneRenderer.ts             # Three.js 67 组油画 POM（按需懒加载 + LRU 缓存，启动只预载 3 组） Depth-2.5D 场景（12 步视差遮蔽 + 法线光照 + 粒子，LRU 缓存 ≤14）
│   │   ├── seaRenaissanceRenderer.ts    # 全球 SDF 平滑海岸线油画海洋（worldmap_2160x1080.bin + windcur.json + 实时舰队/港口精灵）
│   │   ├── battleIsoRenderer.ts         # 六边形海战沙盘（严格用 DG+0x9C06 奇偶列六方向拓扑 + BFS 高亮格/路径）
│   │   ├── duelRenderer.ts              # 甲板单挑精灵渲染（叠加在 duel_deck 2.5D 背景上）
│   │   ├── touchPad.ts                  # 黄铜虚拟手柄（DOS 回退画面自动弹出，点按等价真实键）
│   │   ├── assets.ts                    # 所有美术资产路径、67 个 OIL_CATALOG、24 项 TOWN_CITY_OVERRIDES、区域变体池与补给村路由、立绘解析
│   │   ├── remaster.css                 # 1280×720 缩放舞台与移动端布局、面板防重叠覆盖样式
│   │   └── index.html                   # /remaster/ 入口页
│   ├── scripts/build_pages.mjs          # Cloudflare Pages 构建脚本（生成跳 ./remaster/ 的 dist/index.html 与 _headers）
│   └── public/
│       ├── dos-game/                    # 原版 DOS 文件只读镜像（stage_game.py 生成，含 KOUKAI2.COM / MAIN.EXE / EVENT*.DAT 等）
│       ├── dos-tools/UW2TRACE.COM       # 观测 TSR（源码 tools/dos_re/tsr/uw2trace.asm）
│       ├── emulators/                   # js-dos wdosbox WASM 包
│       ├── kernel-assets/               # gen_hooks.py 生成的 hooks.json / koei_tw.json / state_fields.json / scenes.json / menus.json
│       ├── fonts/                       # 界面字体
│       ├── data/                        # portmaps.bin(101×96×96) / windcur.json(45×30) / worldmap_2160x1080.bin
│       └── assets/renaissance/          # 共 405 个 WebP（总计约 25MB）
│           ├── scenes/                  # 21 幅 × {_color, _depth, _normal} = 63：title、12 类设施室内、duel_deck、event_ocean、7 张 story_* 事件画
│           ├── towns/                   # 46 幅 × 3 通道 = 138：24 张专属城市 override 图 + 18 张区域通用/变体分流图（6 旧区域基础 + 12 新变体与北欧分流）+ 4 张补给村专属图
│           ├── portraits/               # 152 张：128 张角色立绘（kao_00_joao.webp + kao_01..kao_127.webp，0..127 全覆盖）+ 24 张表情（expr_00..05 × {angry,determined,happy,shocked}）
│           ├── sea/                     # 36 个透明精灵：7 文化区小港、玩家/敌舰 5 方向精灵、16 船级 hull、3 个炮战特效
│           └── duel/                    # 16 个透明姿势：玩家 8 + 敌方 8（idle/slash/thrust/heavy/parry/dodge/hit/down 双方各一套）
├── tools/
│   ├── dos_re/                          # 逆向、观测与真机测试（详见第 5 节）
│   ├── dos_extract/                     # DOS 资产解码：extract_preview.py、koei_tw_codec.py、export_web_data.py、export_exact_worldmap.py、export_dos_full.py
│   ├── pixel_prep/                      # prepare_renaissance_assets.py（基础后处理）、process_nb3_batches.py（批处理后处理驱动）、optimize_renaissance_webp.py（PNG→WebP）
│   └── vendor/                          # [gitignore] Ghidra + JDK25 离线反汇编工具链（~1.8GB，不参与 Web 构建；tools/dos_re/ghidra/run_decomp.sh 用）
└── out/                                 # [gitignore] 测试报告、截图、trace（out/remaster_e2e/ 由 e2e 每次清空重生成）
```

**已删除，不要恢复**：`game/src/`（自写规则重写版）、`game/showcase/`、`demos/`、`tools/qa/verify_game.py`、`game/remaster/lisbonTownRenderer.ts`、`seaIsoRenderer.ts`、`tools/greybox_forge/`、`game/public/data/dos/`（残缺旧导出）、旧的 Pixel Barista/HD2D/showcase 预览脚本与 `--showcase` 构建配置。`export_dos_full.py` 现在输出到 `out/dos_data/`（不进 `public`），重制版运行只依赖 `public/data/` 那 3 个文件。

---

## 5. 重制层的核心行为约定（改代码前必读）

1. **DOM 稳定性 = 点击不丢的命根子**（`uiOverlay.ts`）：`section(name, key, build)` 在 `key` 变化时会**返回全新 DOM 节点**，`mountChildren` 发现节点引用变化就 `replaceChildren`。因此：
   - 可点击按钮面板的 `key` 里**只能放结构/阶段/条目本身**（如菜单项数组、存读档 `stage`、`newGame` 阶段），**绝不能放光标坐标、HP、闪烁帧**等每帧变化的值。
   - 光标高亮 `.selected`、`.disabled`、坐标文本、倒计时文本全部**在原地 `classList.toggle` / `disabled` / `textContent` 更新**（见 `updateMenuButtonStates`、`updateBattlePromptLive`、`updateSeaCompassLive`）。
   - 外层包装容器也必须是缓存节点（`buildDuelFooter` 曾因每次新建未缓存 `wrap` 导致单挑按钮每 100ms 被重挂、点击丢失，已修）。
2. **自动寻路（`autoWalk.ts`）边界**：
   - 只发真实 `80ms` 方向键；BFS 排除所有非目标门格（防止误闯邻门触发别的设施），临时阻挡边 TTL 避让游走 NPC 与横滑。
   - **只自动翻 `scene === 'port'` 且无菜单在栈上的街头闲聊文字框**（`resumeAfterBoxes`）；**一旦进入 `scene === 'story'` 或任何菜单/设施场景，立即结束路线（`activeRoute = null`），绝不按剧情里的 Enter、绝不回城后再自动踩门**。这样门剧情由玩家在油画对话框里读和选。
   - 真人按物理键或虚拟手柄方向会自动 `cancel()` 当前自动寻路（符合玩家预期：一上手就立刻接管）。
3. **视觉层级**：`#ui-layer`（z=10，容器 `pointer-events:none`，交互面板自身 `pointer-events:auto`）在 DOS 回退框 `#dos-frame-wrap`（z=5）之上；当 DOS 回退可见时重制菜单不覆盖它（除虚拟手柄与少量控制按钮）。桌面海上罗盘固定在**左下角**（`html[data-layout='desktop']` 覆盖），避免和右侧 `#facility-menu` 重叠。
4. **测试注入只走 `obs.mem.write`**：在浏览器端做测试内存注入时用 `const dsBase = ((obs.exeBase + 0x3815) << 4); obs.mem.write(dsBase + off, bytes)`，并读回校验；**禁止**写 `HEAPU8[dsBase + off]`（漏 `MemBase`）。

---

## 6. 构建与真机校验命令

> 所有含模拟器的脚本**严格依次串行运行**，不要并行。长时间测试输出**重定向到日志文件再 `tail`/`cat`**，不要管道给 `head`（BrokenPipeError 会把 Python 测试提前杀掉并留下孤儿 Chromium）。

```bash
cd /Volumes/XW2TB/Development/xiaowenz-sea2

# 0. 如改动了观测 TSR 或钩子配置（一般不需要）
# bash tools/dos_re/tsr/build.sh
python3 tools/dos_re/stage_game.py
python3 tools/dos_re/gen_hooks.py

# 1. 如需从原版 DOS 重新导出 Web 数据（portmaps.bin / windcur.json / worldmap_2160x1080.bin）
python3 tools/dos_extract/export_web_data.py
python3 tools/dos_extract/export_exact_worldmap.py

# 2. 严格类型检查与生产构建（输出 game/dist/{index.html, remaster/index.html, kernel/index.html}）
cd game && npm run build && cd ..
# 单独严格检查内核三件套也可跑：
# cd game && npx tsc --noEmit --target ES2022 --module ESNext --moduleResolution bundler --lib ES2022,DOM --strict --skipLibCheck kernel/observe.ts kernel/boot.ts kernel/saves.ts

# 3. 离线一致性自检（纯静态检查，不开模拟器；当前 82 项，改内核/寻路/护栏前先跑）
python3 tools/dos_re/selftest.py

# 4. 生产构建冒烟（自动起 4173 vite preview；校验 /、/remaster/ 自动进 verified 标题、裸 /kernel/ 原版页、BridgeDriver 驱动内核页进里斯本与 F4 菜单）
python3 tools/dos_re/build_test.py              # 加 --skip-build 跳过重复构建

# 5. 重制版真机全流程 e2e（自动起 4175 vite preview，报告 out/remaster_e2e/report.json 与截图；串行依次跑）
python3 tools/dos_re/remaster_e2e_test.py                          # 全部四组：newgame, heroes, sea_battle, mobile
python3 tools/dos_re/remaster_e2e_test.py --skip-build --only newgame    # 可只跑某组排障：newgame / heroes / sea_battle / mobile
```

### `remaster_e2e_test.py` 四组覆盖内容

| 组 | 覆盖内容 |
| :-- | :-- |
| `newgame`（开启浏览器存档） | `/` 自动进 verified 4 项标题 → UI 选卡特琳娜新游戏到塞维利亚 → 真实按键步行进旅店（24h 营业核对）→ 就寢到次日 08:00 → 踩市集听「桑多中尉」传闻 → 跟随去门 7 司令部读完米邾羅主线（断言 UI `dialogue.lines` 有完整剧情句）→ 回市集播安慰剧情后进 4 项市集菜单（被动 `wait_facility_menu` 等待，绝不盲按 Enter 误触）→ 无船时買進/賣出禁用与内核一致 → 物價切 DOS 回退（断言中文标签含 `市集` 无英文 `market`、`#dos-backdrop-blur` 油画模糊底加载）+ 物理 ESC 回油画菜单 → 物理 Tab 开/关抽屉 → UI 存档到 #10（核对弹窗提督名与槽号、IndexedDB 字节级一致）→ 刷新页面再自动启动 → UI 读 #10 恢复卡特琳娜与金钱 → 0 console/page error |
| `heroes` | 六主角各在独立上下文 `nosave=1` 经 UI 新游戏：核对主角编号、母港编号与名称（里斯本/塞维利亚/伊斯坦堡/伦敦/阿母斯特丹/热那亚）→ **核对母港专属 `townBackdropKey` 与 `backdropKey` 一致（`0:lisbon, 1:city_seville, 2:city_istanbul, 29:city_london, 33:city_amsterdam, 8:city_genoa`）、隔 1.6s 不抖动、对应 `_color.webp` HTTP 200** → 点右侧导览栏真实步行进市集门触发开场剧情（带 `autoWalk` 净推进看门狗防横滑打转）→ 收集剧情行并回到可玩状态 → 0 error |
| `sea_battle` | 载出厂 slot #7（柯钦）→ 步行进港 → 出航油画海图 → 罗盘西航 → F4 开 6 项指令菜单 → `#btn-dock-port` 靠港回港 → 再步行进港出航到白天海面 → F3 菜单 + 测试相邻舰队注入（`obs.mem.write` 并读回校验）→ UI 戰鬥（DOS `list_menu` 上测一次虚拟手柄确认键）→ 序曲到 `battle_round` 注入邻格与水手 → 8 项菜单（首张 0x82 禁用）→ UI 移動 + ESC + 朝向确认 → 攻擊可用 → UI 攻擊与选格进入单挑 → **16 张单挑精灵全量加载断言**、校验双方姓名/武器/护甲并点 UI 招式卡打完（记录 `enemyMove` 分布与敌方动作截图）→ 战果在可见 DOS 上走通命名（`決定`，`tapConfirmed` 默认名宏）、货舱/数字键盘、舰船列表 → 回到油画海面；全程断言复杂界面零隐藏软锁、0 error；测试注入清单写入报告 |
| `mobile` | 390×844 竖屏触摸与 844×390 横屏触摸：布局与触摸点击开档/移动、DOS 子画面回退时虚拟手柄可见、虚拟十字键方向点击真能移动 DOS 菜单光标 → 0 error |

### 原版内核层回归（验证内核与观测层本身没被重制改动碰坏）

```bash
python3 tools/dos_re/heroes_test.py              # 六主角纯内核开局 -> 母港 -> 首个触发剧情的门 -> 读完回城
python3 tools/dos_re/build_test.py --skip-build  # 见上（含 /kernel/ 驱动测试）
python3 tools/dos_re/scene_test.py --tag scene_lisbon   # 里斯本 11 扇门 tracer 与浏览器桥逐步比对
python3 tools/dos_re/save_test.py                # 城镇内存档 -> 刷新 -> 读档（158s 左右）
python3 tools/dos_re/battle_test.py              # 纯内核海战 -> 单挑 -> 战果 22 项校验（含测试注入，产物 out/dos_ref/battle/）
python3 tools/dos_re/cannon_branch_test.py       # 炮击 0000:E8CC 分支验证（0x42 炮线格、炮弹扣 1、敌耐久下降、不进单挑；含登记注入）
python3 tools/dos_re/shop_hours_test.py          # 商店门 9 凌晨 02:00 密商与相邻打烊等 8 个时间槽边界踩门验证（注入 DG[0x535]）
python3 tools/dos_re/bridge_test.py              # 浏览器桥 vs Python tracer 差分 + 640KiB 直接内存逐字节对账
python3 tools/dos_re/hookdiff.py --keep --modes walk,bridge,hooked,tsr,hook:print_str,hooked@again   # 透明性差分（walk 必须被检出）
```

静态逆向工具（不启模拟器）：`exe_map.py`（`fn/callers/callees/dis/range`）、`fptr.py`（DGROUP 远指针表）、`ghidra/decomp.py`（`fn|grep|xref|callers|list`，数据在 `out/ghidra/`）、`xref.py`、`cgraph.py`、`ancestors.py`、`gen_hooks.py`。

---

### 最近一次全套实测基线（2026-12-23，生产构建 `dist/`）

| 校验 | 结果 |
| :-- | :-- |
| `selftest.py`（离线静态护栏） | **82/82 通过** |
| `npm run build`（含 `tsc --noEmit` strict 检查 `kernel/` + `remaster/`） | **0 error**，产出三入口 `dist/{index.html, remaster/index.html, kernel/index.html}` |
| `remaster_e2e_test.py --skip-build`（生产构建全量四组，真实游玩 **19.97 分钟 = 1198.1s**） | **83/83 通过**（`newgame` 22 + `heroes` 30 + `sea_battle` 22 + `mobile` 9），全程 **0 console / page error**，报告 `out/remaster_e2e/report.json`。包含新加断言：六主角母港专属全景键 `backdropKey == townBackdropKey` 且 1.6s 稳定、HTTP 200；DOS 回退中文标签与油画模糊底 `#dos-backdrop-blur`；16 张单挑精灵加载。海战中的敌舰队/敌旗舰相邻位置与 50/10 水手数为显式登记的测试注入（与 `battle_test.py` 相同），其余寻路、菜单、出航、靠港确认、剧情阅读、存读档、单挑招式、命名配舱全部是真实 UI 点击与真实 DOS 按键 |
| `build_test.py`（含 4173 preview 三入口、裸 `/kernel/` 与驱动测试） | **PASS** |
| `heroes_test.py`（纯内核六主角） | **PASS**（6 × 9 项） |
| `scene_test.py --tag scene_lisbon` | **PASS**（隔离单独运行时 20 步记录与 50 个结构性钩子事件 Python tracer 与浏览器桥完全一致；注意若接在长时间重负载模拟器后面立刻连跑，机器繁忙时 NPC 碰撞横滑偶发差一格导致坐标差分不一致，单独重跑即一致） |
| `shop_hours_test.py`（门 9 营业时间边界，含登记的时间槽注入） | **8/8 通过**（塞维利亚门 9 实时坐标：槽 `5 关 / 6 开 / 8 开 / 9 关 / 11 关 / 24 开 / 59 开 / 60 关` 全部符合 `slot ∈ [24,60) ∪ [6,9)`，每次 `town_after_step` 命中 1 次且开关状态与 `facility_enter` 精确一致，离开设施后均回到 `town_free`，0 error），报告 `out/dos_ref/traces/shop_hours_branch_test.json` |
| `cannon_branch_test.py`（炮击 `0000:E8CC` 分支，含登记的相邻舰队/位置/水手/弹药/射程注入） | **PASS**（两次独立运行均复现：`cmd1 0x82` → 0 步移动后 `cmd2 0x80` → `(dx=2, dy=0, face=0)` 出现 `0x42` 格 → 选格开炮后炮弹 `30 → 29`、敌旗舰耐久由 `100` 降至 `56～57`、`duel` 钩子 0 增长、0 error），报告 `out/dos_ref/traces/cannon_branch_test.json` |

---

## 7. 已知限制与无法在本环境自行补齐的边界（诚实清单）

> 补充素材状态见根目录 **`PLAN_NB3_REMAINING.md`**：B0/B1/B2 共 **34 个原文件（33 张城镇全景 + 1 张敌方 4 姿势 2×2 图集）已完成本地后处理、WebP 转换与代码接线（0 次新 NB3 调用）**。该文件现在记录已完成事实，并在第 3 节列出真正还需要 NB3 配额的可选美术扩展、第 4 节列出纯代码/纯测试可选扩展。


以下都是当前版本真实存在、用户可能注意到的边界，写清原因与现状，**不要谎称为已完美**：

1. **城镇背景是静态油画全景，不是 `PORTMAP` 逐格瓦片地图（覆盖已大幅扩充，但仍有边界）**：
   - 现共 **46 幅**城镇油画（67 个 `OIL_CATALOG` 键里的 46 个 `towns/` 背景）：`TOWN_CITY_OVERRIDES` 为 **24 座**港口指定专属全景（含全部 6 位主角母港：里斯本 `0`、塞維爾 `1`、伊斯坦堡 `2`、倫敦 `29`、阿母斯特丹 `33`、熱那亞 `8`，以及威尼斯 `13`、亞力山卓 `18`、柯欽 `82`、長崎 `99` 与 14 座新增大港）。六位主角母港都有与地理位置匹配的专属油画（塞维利亚、阿姆斯特丹、热那亚不再显示里斯本）。
   - 其余 **76 座非 override 普通港（`0..99` 中）** 使用按文化区/地区分流的**确定性区域变体池**（只按 `portIndex` 散列选池内一幅，同港永不随帧或刷新切换）：北欧 `areaId=1` 走 `region_0_north`，地中海非专属在 `region_0_med_a`/`lisbon` 间分配，中东/非洲/印度/东南亚/东亚/新大陆各在 2～3 幅区域画中分配。补给村（`portIndex 100..129`）走 4 张专属小聚落全景（按区域分 `west/arid/east/newworld`）。
   - 新 33 幅背景在 `uiOverlay.ts` 的 `TOWN_HOTSPOTS_BY_BACKDROP` 中已逐张量图填了独立热点坐标（396 点过 ≥6% 间距检查），图钉和主角光环最小二乘仿射都按各自背景表计算。部分变体画主体房屋仍略偏欧式红顶（如 `city_malacca`），属美术风格微小瑕疵，非代码问题。
   - 投影折中仍存：因为背景是静态油画而非实时瓦片地图，主角光环是格坐标投影到油画上的近似位置（有时落在油画路缘/建筑边），左下小地图始终显示真实 96×96 地形与门格。
   - 若还要为其余 76 座普通港各画 100% 专属全景，需要额外 NB3 调用（纯美术扩展，候选港与执行步骤见 `PLAN_NB3_REMAINING.md` 第 3.1 节）。
2. **大量设施子画面保留原版 DOS 像素界面**（市集買進/賣出/投資表格、物價表、造船廠改装、船長/人事子画面、`隨身物`、海战战果配舱与命名网格、数字键盘等）：
   - 这是**有意为之的保真边界**，不是 bug：这些子画面控件极多且与原版内存布局强耦合，直接让原版画既 100% 保规则又不会画错菜单项；重制层负责在进出时无缝切换，并自动弹出黄铜虚拟手柄与 ESC/确认键供触屏操作。DOS 窗口本身保持原版像素不变，但外框已做软化包装：`#dos-backdrop-blur` 用当前城镇油画 `_color.webp` 模糊压暗铺底，`#dos-frame-tag` 显示中文场景标题（如 `市集交易所 · 原版列表畫面（Enter 選擇 / ESC 返回）`），不再露出突兀的深色底框与英文内部码。
3. **角色立绘为静态预绘 + 关键词表情**：
   - 128 张 `kao_*.webp` 是预生成固定立绘（`resolvePortraitAsset` 按 `charId` 直接映射，文件 0..127 已核实 0 缺失，不会裂图）。改名只改游戏内文本，立绘脸不变。6 主角虽有 4 张表情差分（`expr_`），但 `detectEmotion` 只是按台词里「！」「！」类关键词正则粗判情绪（纯显示效果，不参与游戏）。海战 `battleIsoRenderer` 用舰船精灵而非人物立绘。
4. **单挑招式精灵由“交锋结果码”驱动而非严格绑定所选招式（双方 8 姿势已补齐）**：双方精灵现已各有全部 8 个姿势（`idle/slash/thrust/heavy/parry/dodge/hit/down`，败北会用专门 `down` 倒地精灵）。但要注意：渲染器读取的 `DuelSnapshot.playerMove / enemyMove` 实际取自内核交锋历史字节 `0x9D4A/0x9D4B` 的最低 2 位（`hist & 3` 是 `shl 2; or` 移位寄存器里的最近交锋结算码 `0/1/2`），因此招式精灵是在三个攻击/防御姿势间按交锋结果轮换呈现，不是严格“选了哪招就画哪招”（若要严格按选招映射姿势，需在内核 `duel` 状态块里另定位当前选招变量并扩展 `DuelSnapshot`——纯代码扩展，不需要新美术）。
5. **音乐音效完全使用原版 FM**：`FMDRV.COM` 在模拟器里直接播放 `D2.MML`，还原度最高；重制层没有另做 Web Audio 配乐混音，也不会接管原版 BGM。
6. **剧本覆盖广度未穷尽**：剧本虚拟机完全由原版 `MAIN.EXE` 执行，不会因重制层改变分支；但我们真机逐句验证过的剧情是「六主角开局（新游戏→序章→母港→第一扇剧情门）」以及「卡特琳娜第一章市集传闻 → 司令部主线 → 回市集贸易」这条链。**六位主角中后期全部主线分支、所有 `EVENT*.DAT` 条目未逐条跑过**（内核自己跑是原版逻辑，风险在于重制 UI 未覆盖的罕见菜单已统一回退 DOS 保底，不会死锁）。
7. **原版自身的已知小毛病原样保留**：少数 `yes_no_prompt` 是/否框在个别路径会 0.3–0.6s 自闭（原版机器码行为，原因未明，脚本与 UI 以「等菜单弹出再确认、失败重试」规避）；原版行走碰撞横滑、NPC 白天阻挡、街头随机闲聊框都是原版设计。另因 DOSBox 跑在未锁帧的主线程模拟器里，**后台标签页或非聚焦窗口可能节流**，测试请保持页面在前台/无遮挡 headless 页面运行（重制泵已用 `setTimeout` 防 `requestAnimationFrame` 完全停摆）。
8. **`tools/vendor/` 体积大（~1.8GB）但已 gitignore**：只是离线 Ghidra 反编译用的第三方工具链，不进 `dist/` 也不影响游戏加载与部署体积。生产构建 `dist/` 主要体积来自 `game/public/` 的 WASM（~10MB）与 WebP 美术（~25MB）与字体。
