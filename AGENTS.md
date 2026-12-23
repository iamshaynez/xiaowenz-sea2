# 《大航海時代 II》文藝復興油畫重製版（路線 B：原版机器码内核 + 观测层 + NB3 表现层）

> 本文件是当前工程的**唯一现行说明**。仓库历史上曾有一条 TypeScript 自写规则的重写路线（Pixel Barista / `game/src/` / `verify_game.py` / `SNDT` 自研解释器 / `demos/` / `showcase/`），**已全部删除并废弃**。下文所有结论均以当前代码和真机运行为准。

---

## 1. 核心目标与不可违背的铁律

**产品形态**：用 js-dos（`dosboxDirect` 主线程 wdosbox WASM）**原样运行 1994 DOS 原版机器码（`MAIN.EXE`）**，由观测层（TSR `UW2TRACE.COM` + `game/kernel/observe.ts`）提取状态与事件（重制层默认只读，唯一例外是铁律 2 授权的 8 字节坐标块瞬移），再用 **Google Nano Banana 3 重绘的「文藝復興油畫 + Depth-2.5D」素材与全新 UI/UX**（`game/remaster/`）作为玩家看到的游戏界面。

1. **内核零改动**：游戏规则、经济、物价、船只数值、门与碰撞、营业时间、六主角剧本触发与分支、随机数、海战与单挑判定**全部在 `MAIN.EXE` 里执行**。重制层只做「显示真实状态 + 把玩家点击转成真实按键发给 DOS（唯一例外见第 2 条的坐标瞬移）」。**禁止在 TS 里自写/近似任何游戏规则。**
2. **内存写入严格收窄（仅用户授权的 8 字节位置块瞬移）**：重制层**绝不写金钱、物品、船队、日期/时间、剧情标志等任何游戏数据内存**。唯一被允许的重制层内存写入（用户 2026-12-23 明确拍板）是城镇点击地点的**「瞬移进门」**：只能通过 `Observer.writeTownPositionBlock` 写 **`DG[0xCB4..0xCBC)` 共 8 字节卷轴与主角屏幕坐标**（`observe.ts` 内硬编码 `0xcb4` 且 `data.length !== 8` 拒绝任何其他长度，`autoWalk.ts` 不得直接调用 `mem.write`；`selftest.py` 有专门静态护栏锁定此边界）。瞬移只是跳过走路过程——落点必须选目标门旁**可行走、非其他门、无 NPC** 的相邻格，然后**发 1 次真实方向键踩进门格**，让原版 `town_after_step` 自己执行打烊拒绝、`story_lookup` 剧情、信誉分支和设施调用。测试脚本中显式声明的测试注入仍照旧允许且必须在报告中登记。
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

- autoexec 分两个入口（`boot.ts` 支持 `BootOptions.autoexec` 覆盖，`opts.conf` 仍优先）：
  - `/kernel/` 与默认内核参考驱动：`DEFAULT_AUTOEXEC='KOUKAI2.COM'`、`OBSERVER_AUTOEXEC='UW2TRACE.COM\nKOUKAI2.COM'`；776B 的 `KOUKAI2.COM` 只是依次拉起 `FMDRV.COM`、`OPEN.EXE`（45KB 片头船动画）、`MAIN.EXE` 的启动器。
  - **重制版入口（`/` 与 `/remaster/`）**：传 `autoexec: 'UW2TRACE.COM\nFMDRV.COM\nMAIN.EXE'`（与内核参考 `trace_run.build_conf(True)` 完全同源）——在 DOS 启动层**直接跳过 `KOUKAI2.COM` 和 `OPEN.EXE` 片头动画**，仍加载 FM 音乐驱动和观测 TSR，`MAIN.EXE` 字节零改动；重制入口 `bootKernel` 还传 `cycles: 'fixed 12000'`（`defaultConf` 中 URL `?cycles=` 优先覆盖；`/kernel/` 默认页与 `trace_run` 保持 `auto` 不变）。叠加幕布不空画与 `sync_sleep` 定时补丁后，实测从页面导航到 verified 油画标题约 **2.75s**（未优化版约 6.3~6.4s）。
- `MAIN.EXE` 启动密码框在 `2E09:7CEC`，由 `main` 通过 `lcall` 调用，**栈上唯一返回地址为 `'0FEA:635D'`**。它直接读 BIOS 键盘环形缓冲（`0x40:0x1A/0x1C`），不走 `wait_input`、不发 `key_raw`，**按 Enter（257）或 ESC 即退出**；版本补丁 `0x7D3F: jmp 0x7d47` 使结果恒通过。
  - **`wait_input`（`0FEA:3EE0`）每次菜单处理按键都会触发，与密码框无关**——不要拿 `wiHits` 当密码框信号，**更不要向游戏打字 `12345`**（旧代码因此误把数字打进主菜单触发新游戏）。
- `game/kernel/boot.ts`：
  - `bootKernel` 启动 js-dos、渲染 canvas、同步存档；`Observer.create` 放到**后台异步循环**（每次 30s 超时、失败 5s 重试，不阻塞启动返回）。
  - 观测泵 `pump()` 用 `setTimeout(16)`（重制页传 `useRaf: false`，避免后台标签页 `requestAnimationFrame` 冻结导致观测停摆），泵内所有步骤包 `try/catch` 不让单次异常杀死循环。
- `game/remaster/main.ts` `runAutoBootToTitle()`（配合直启 `MAIN.EXE`）：
  - 总预算 **90s** 墙钟兜底。**绝不发送 ESC**（直启模式下 ESC 会直接把密码框关掉退出），只在 `obs.armed` 后检查 `obs.stack().includes('0FEA:635D')`，命中才每 ~650ms 发一次 `Key.ENTER`。密码框一直停到 Enter 才退出，因此保证了观测桥在标题画出 `0x3A6E` 菜单项之前早已武装完毕，`menu.verified` 首次必中（实测 1.5s armed、~6.4s title verified + covered + `bootCompleted`）。
  - 满足揭开幕布条件（`isBootRevealReady`）：已 covered，且为「`title` 且 4 项 verified 主菜单」或「`port`/`sea` 且 HUD 已初始化」。
  - **零死屏保险**：`renderLoop` 监控未覆盖连续时间——`interactive_dos` 且未覆盖 ≥160ms 立即展示 DOS 原版画面（先预热几帧避免黑闪）；`transition` 持续 >2s 或 `bootTimedOut` 也自动露原版画面。任何未知状态最坏 2 秒内显示原版 DOS，绝不卡在一张没按钮的画上。
  - 幕布期间 `InputGate` 拦截所有物理按键（`setBootingProbe`），防玩家乱按进入异常菜单；Tab 信息抽屉只在 `bootCompleted` 且正常城镇/海上游玩场景允许打开，离开即自动关闭。

### 2.15 发热与 CPU 优化架构（两批优化已落地，与第 5 节第 8 条配套）

- **`sync_sleep` 运行时定时补丁（`boot.ts` `installTimerSyncSleep(ci)`，`bootKernel` 创建 `ci` 后立即挂载）**：js-dos `dosboxDirect` 默认 `initMessageSyncSleep` 在 `Date.now() < wakeUpAt` 时通过 `postMessage('ws-sync-sleep')` → transport `'wc-sync-sleep'` 自旋空转（标题静止实测每秒 ~8,352 条消息）。补丁**不修改 `game/public/emulators/` 任何文件**，只在运行时替换 `ci.transport.module.sync_sleep`：保留 `mod.sync_wakeUp` 与 `Module.receive` 不动，改为一次 `setTimeout(max(0, wakeUpAt - Date.now()))` 到点后发同样协议的一条 `ws-sync-sleep`（若定时器早到 1ms，`Module.receive` 原生会自己重发直到到点；`paused` 时用 32ms `setInterval` 等待；若已存在未唤醒的 `sync_wakeUp` 则回退原 `sync_sleep`）。实测自旋消息降到 ~90 条/秒（-99%）。
- **重制入口 `cycles: 'fixed 12000'` + 观测泵 8ms 排空**：重制页 `bootKernel` 传 `cycles: 'fixed 12000'`，`useRaf:false` 时观测泵间隔由 16ms 缩为 **8ms**（`opts.useRaf !== false` 的 `/kernel/` 等路径保持 16ms 不变），保证 546 条容量的 TSR ring 在更快机器码执行速度下仍不溢出（实测标题、默认名开局进塞维利亚、F4 菜单移动全程 `obs.lost === 0`）。一键默认名新游戏到塞维利亚 `townFree` 实测由 ~29.3s 降到 **~12.1s**。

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
- **栈扫描窗口与防 `'?'` 抖动（`observe.ts` `stackFrames`）**：扫描窗口为 **24 KiB（`STACK_WORDS = 12288`）且禁止 64KiB 栈段内 16 位回绕**（`sp + 2*i <= 0xfffe` 即停），并用 4 个代码段运行时**高字节预筛**（每次先读 1 个字节筛掉 >99% 非代码段词对，再做原有 `E8`/`9A`/`FF /2,/3` 调用指令字节精确确认）。**为什么必须扫深 24KB**：原版海图局部重绘函数 `1FD9:3516` 开头是 `sub sp, 0x1B36`（**6,966 字节约 7KB 局部缓冲**，调用链 `1FD9:44xx → 1FD9:4317 → 1FD9:3516`），会把 `SP` 从约 `0xFA00` 压到 `0xDF2A`，旧 4KB 窗口（2048 字）上沿够不到 `0xFA00` 处的外层 `town_scene`（`0FEA:B332..B4FA`）根帧——实测旧版在海上自由航行 100 秒内因此误报 **63~64 次 `scene='?'`**（每 ~1.5s 一次），而 16 位回绕还会把段底旧数据扫成假返回地址。修复后 30s 连续 1,282 次扫描丢失海场景根次数由 **43 次降为 0 次**；由于高字节预筛，加深后的单次扫描实际比原 4KB 全字扫更快。`stack()` 公开签名、由内向外顺序与直接读常规 RAM（不 `_dumpMemory`）完全不变。

### 3.2 键码（js-dos `Key` 来自 `game/kernel/boot.ts`）

- `Key.ESC=256, ENTER=257, TAB=258, RIGHT=262, LEFT=263, DOWN=264, UP=265, F1=290, F2=291, F3=292, F4=293, KP0..KP9=320..329`。数字键 `'0'..'9'` 即 ASCII 48–57。
- 给 `ci.sendKeyEvent` 必须发上述 js-dos 键码（例如 Enter 是 **257**，不是 13；`13` 发给模拟器不会被当成回车！）。`InputGate.tapKey(code, holdMs=80)` 发真实按下/抬起。
- 游戏内部 `translate_key`（`0000:3FC5`）再折算成游戏键码，随后 `port_read_key`（`1FD9:1361`）二次折算右侧四按钮键：**F1 → `0x2F`、F2 → `0x2A`、F3 → `0x2B`、F4 → `0x3D`**（方向键 1D–1F 等、ESC `0x1B` 原样）。
- **用宏按键要防 `flush_keys` 与绘制期假 `key_raw`**：原版光标/窗口动画会清键缓冲。`InputGate` 菜单宏用公开方法 `tapConfirmed(code, token?, settleMs = 420)`（轮询 `key_raw` 计数 + 动画落定等待），而 `selectMenuItem(targetIdx, expectedCount, preferKey?)` 进一步做三层硬保证（已反汇编 `menu_handler` `0x4464 call 0x3F50 menu_loop` 核实）：① **开始与每次发键前必须确认交互循环 `menu_loop` 在栈**（`menuLoopActive()` = 栈上有 `0FEA:4467`〔`menu_handler` 调 `menu_loop` 的返回地址，整个 `menu_loop` 生命周期都在栈〕或 `0FEA:[0x3F50,0x442D)` 内帧；区别于 `menuOnStack()` 在画框阶段就为真）；② **光标未精确等于 `targetIdx` 绝不按 Enter，首轮没移动不再直接放弃**（总预算 15s，未移动时重试候选方向并等 200ms）；③ **Enter 后核对内核菜单真的响应了**（TSR 硬件计数 `menu_result` 或 `menu_open` 增长，或 `menu_loop` 离场/`menu_count` 变化），若 ~800–900ms 仍停在原菜单循环说明 Enter 被吞，自动重发最多 4 次。支持 `preferKey` 首选方向键（主角选择 `Key.RIGHT`）。对话点击 `advanceDialogue` 有 260ms 节流防双击连跳两页。点击 UI 菜单按钮时 `uiOverlay` `btn.onclick` 直接把点击交给 `selectMenuItem` 实时校验，不用节流缓存的 `lastSnap` 预检丢弃点击。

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
- **新游戏选将的内核真实流程（`profile_card` `0FEA:66C4` 反汇编核实，用户已拍板简化为原版默认名一键开局）**：
  - 内核顺序：6 项选角（`0FEA:4684` `character_select`）→ `0FEA:646F(0)` 打 `MESSAGE` `0x3b3` **`「可以了嗎？」`** + `yes_no_prompt`（`0FEA:47FC`）→ **选「是」（返回非零）内核必定进 `0FEA:6617` 姓名网格**（`0x3ac` 原文 `'請重新取名。 如果不更換新名，請選擇 C2結束 C0。'`，`mc === 0x75`）→ 再调 `0x646F(1)` 问 `「可以了嗎？」` → 选「是」才真正进入非交互序章。**原版没有“确认角色后跳过姓名页”的菜单分支**；`646F(0)/(1)` 选「否」或 ESC 返回 0 都会跳回 `0x6705` 重选主角（所以 ESC 永远能安全退回选将页）。
  - 因此重制版 UI（`uiOverlay.ts` `buildNewGameScreen`）**只渲染 6 张提督卡片 + 底部属性条，不渲染任何居中确认悬浮框（`hero-confirm-panel`）或改名按钮**（用户反馈手机上居中弹窗挡卡片且不要改名功能）；`section` key 恒定不随内部 stage 重建 DOM，自动阶段只把卡片置灰并在顶部标题原位显示进度。**移动端选将排版已专门做过防重叠处理**（`remaster.css` 末尾 `Mobile pick-hero one-screen compact grid` 块）：手机竖屏 `2列×3行` 紧凑卡（隐藏简介只留头像/名字/国籍年龄）、手机横屏 `3列×2行` 紧凑卡，`.hero-grid` 必须 `flex: 0 0 auto`（不可回到 `flex:1; min-height:0` 让网格被压扁后卡片溢出叠到 `hero-detail-bar` 上，也不要在竖屏退回单列长列表——实测旧单列会盖第 5 张卡并让第 6 张卡掉到屏外）；三种视口 0 重叠已用 DOM 包围盒与手机真触屏点第 6 张卡验证。
  - 点任意卡片（或「以原名立即出航」按钮）调 `InputGate.startNewGameDirect(heroIndex)`：全程真实 `key_raw` 确认按键自动执行「选该将 → 第一次 `可以了嗎？` 是 → 姓名网格自动驱动 `finishNameGridWithDefault()` 选 `結束` 保留原名 → 第二次 `可以了嗎？` 是 → `tapConfirmed(ENTER)` 翻完非交互序章动画/文本」；**一检测到 `0xCAE != 0xFF` 且栈上有城镇空闲帧 `0FEA:[0xBA28,0xBCAB)` 立即停手返回**（绝不按城内或门剧情的 Enter）。名字网格期间 `model` 的 `newGame` 分支保持 `covered = true`（`allowDosNameGrid=false`）不露出 DOS 姓名网格；`ngRunToken` 物理键取消宏。
  - 实测单击卡特琳娜卡后 **~29.4s** 直达塞维利亚 `townFree`、名字为原版默认 `卡特琳娜・艾蘭茨`，全程 MutationObserver 监测 0 个改名/确认弹窗。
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
- **港口「補給」机制（`1FD9:80A1` / `1FD9:7CF3` / 数字键盘 `0000:5597` `0x592A` 反汇编核实，支持重制「快速補給」宏）**：
  - 港顶菜单 3 项 `出航(0)/補給(1)/船塢(2)`（跳转远指针表 `DG+0xB096`），`補給` 函数 `1FD9:80A1` 画 **4 列网格**：列固定 `0=水, 1=食物, 2=資材, 3=砲彈`（表头 `DG+0xB036`），行是舰队每艘船（`list_fleet_ships` 结果在 `DG+0x538` u16 数组，行 `r` 的船槽 `slot = u8(0x538 + 2*r)`，格下标 **`cell = r*4 + col`**）。底部 4 格（下标 `>= mc-4`）是 **`裝上`(模式0，默认) / `卸下`(模式1)** 切换行。网格底层是 `0FEA:4684` `character_select` → `menu_handler`（方向键光标在 `DG[0xA160]` 实时可读，支持 `key_raw` 确认的 `tapConfirmed`）。
  - 单船补给库存记录在 `fleet_record`（`DG + 0x52D4 + slot*30`）：**`u16(+0)` 水、`u16(+2)` 食物（原始值 = 桶数×10，显示桶数 `raw/10`）**，`u16(+4)` 資材、`u16(+6)` 砲彈（不 ×10）；`+0xC..+0x16` 5 个 u16 商品件数，对应商品 ID 在 `+0x16+b`（`0xFF` 空槽）。`0000:5D36` 计算舱位占用 = `水桶数 + 食桶数 + 資材 + 砲彈 + 商品件数`（1 桶水食占 1 舱位，与贸易商品抢同一舱位），船舱上限 `cap` 在 `record_5892(船型号)` `u16(+0x14)`。
  - **`7CF3` 裝上（买/装船）是「追加量」不是设定值**：`add word [si], qty*10`（水）/`add word [si+2], qty*10`（食）。**水免费**（提示 `0x3e` `'水是免費的， 取多少（0-%ld）？'`，单价 0），**食物按桶收金幣**（提示 `0x3f` `'糧食每桶%ld枚金幣。 要裝多少桶（0-%ld）？'`，价格基数 20 按港系数缩放，扣款由内核执行），食物的 `max` 取 `剩余舱位` 与 `金钱/单价` 最小值。`卸下` `7E86` 用 `printf_at` 打印不同格式串（DGROUP `0xAFF6`）。
  - 数字键盘 `592A` 外层循环强制 **`0 <= 输入值 <= max`**（超界自动重输，下限 0 允许敲 `0`+Enter 无变化安全退出）；内层 `5597` 缓冲从 0 累加 `'0'..'9'`，确认内部键码 `0x0D`（js-dos `Key.ENTER=257`）。`5597` 开头把 `max` 写到 **`DGROUP u32 0xBAF2`**（`55C5/55C8`）。**区分購買与卸載小键盘的硬依据是栈上调用返回地址**（`lcall` 压栈的是调用方 CS `1FD9` + 返回 IP）：`1FD9:7CF3` 内 `7E20 lcall 0,592A` 的返回地址是 **`'1FD9:7E25'`**（購買），`1FD9:7E86` 内 `7F26 lcall` 返回 **`'1FD9:7F2B'`**（卸下）——快速補給宏只在见到 `'0000:7E25'` 时敲数量，见到非购买小键盘敲 `0`+Enter 安全退出并立即中止整个宏，绝不误卸货。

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
  - 设定航向用数字键（**小键盘罗盘布局**，已核实 `sea_turn` 表 `DG+0xA9D8` 键字节与 `DG+0x718/0x720` 方向向量表）：**`N(航向0)='8'`、`NE(1)='9'`、`E(2)='6'`、`SE(3)='3'`、`S(4)='2'`、`SW(5)='1'`、`W(6)='4'`、`NW(7)='7'`**（对应 js-dos `Key['8']=56` 等 ASCII 数字键码，不是 `'1'..'8'` 顺序！），中央 `'5'` 是点选目的地 `2E09:310B`（写舰队 `+4/+6` 目标点并置 `DG[0x1005] |= 0x80`）。`1FD9:125C` 设置航向时写 `byte [fleet+0x1A]` 并执行 `and byte [0x1005], 0x5f`（**自动清掉原版委任/定点自动航行标志**，所以手动航向键绝不会与内核自动航行打架）。**航向字节 `fleet+0x1A == 8` 是停船**（`2E09:3904` 跳过移动）。
  - **真实航海速度公式（已反汇编核实）**：真正参与位移积分的是 **`u8(DG[0xBDAC])`**（由 `2E09:345B` 算出，`2E09:38EC` 在 `0x3946` 写入），不是状态栏显示用的 `DG[0xBDCA]`（`0000:8067` 另算打印值）。`2E09:345B` 遍历 10 个船位中所有在队船（`(sr[8]&0x30)===0x10`）分别算速度并**取最小值（最慢船拖慢全队），下限保底 2**；单船速度受：① 实时风（**风向 `windDir = (u8(0xCB1)&0x38)>>3`、风力 `windStrength = u8(0xCB2)&7`**）与船型帆装风角效率表 `DG+0x6D8`（`shiptype+9` 行偏移，`0..10` 系数，逆风口降到 4~6）乘推进 `ship+5`；② 水手配备率（上限约 100%）；③ 船长能力（`char_record` `+0x24` 与 `+0x1D` 字节）；④ 船况系数（`fleet_record+0xA`）共同影响。位移积分在 `2E09:3698`：每轮加 `speed * 方向单位向量(DG+0x718/0x720) + 风力 * 风向向量`，累加器满 **60** 走 1 单位世界像素（世界坐标 **`X ∈ [0,2160)` 环绕、`Y ∈ [0,1080)`**，与 `fleet+0/+2`、`port_name_record+0/+2` 和 `public/data/worldmap_2160x1080.bin` 全部 1:1 同尺度，`0/1` 为水、`2/3/4` 为陆）；海上主循环 `0FEA:B3E4..B40C` 每转一圈跑一次移动后 `inc byte [0x535]`（20 分钟时间槽 +1）。
  - **已发现港与原版「委任」**：`port_name_record[i]`（`DG+0x5F54 + 22*i`，`i=0..129`）的 **`+0x15` 字节 bit `0x10` 是原版已发现港标记**（置位在 `2E09:30A1`），原版「委任」港口列表构造函数 `0FEA:321A` 就是按 `+0x15 & 0x10` 过滤的。海上 F4 `sea_menu` 第 0 项「委任」调 `2E09:3223`，要求有**会「測量」的助手**（否则提示 `0x357` `要委任的話，必須要有會測量的助手。`），通过后写舰队目标 `+4/+6` 并置 `DG[0x1005]` 位 `0x80` 自动驶向目标港，在 `2E09:3321` 按八向直线航向加局部偏转，到点自动调 `arrive_port_check`。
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
│   │   ├── observe.ts                   # 观测桥：TSR int D1 断点、常规内存直接读写、40 字栈扫描、海陆场景修正、窄白名单 writeTownPositionBlock
│   │   └── saves.ts                     # KOUKAI2.DAT / USERNAME.DAT ↔ IndexedDB 原样镜像
│   ├── remaster/                        # ★ 重制表现层（只做显示和发真实按键，零规则、零 RAM 写入）
│   │   ├── main.ts                      # 入口编排：自动过片头/密码、预热资产、主循环、2s 零死屏保险阀、__REMASTER__ 调试接口
│   │   ├── model.ts                     # GameModel 快照：菜单捕获与 verified、覆盖/回退决策、海/城/战/单挑数据（全读 DGROUP）
│   │   ├── uiOverlay.ts                 # DOM 覆盖 UI：标题/新游戏选将/存读档账本/城镇/海/菜单/剧情对话与选择/海战/单挑/是与否（section 缓存 + 原地更新状态防点击丢失）
│   │   ├── inputGate.ts                 # 物理键闸门、Tab 抽屉守卫、tapKey、key_raw 确认宏 selectMenuItem / dockAtPort(F4) / finishNameGridWithDefault / startNewGameDirect 一键默认名开局
│   │   ├── seaPilot.ts                  # 海路直航（路线 A）：仅已发现港（+0x15&0x10）、主海洋连通域 A* 航点（worldmap 1:1 数据）、真实罗盘航向键巡航、F4靠港自动靠岸、战斗/剧情自动暂停
│   │   ├── autoWalk.ts                  # 城镇点选目的地控制器：默认 instantTo（只写 8 字节坐标块到门旁可行走非门格 + 1 次真实方向键踩门，剧情/打烊/菜单即停交玩家）；观测未就绪回退 walkToClassic 真实键 BFS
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
2. **城镇点选地点 = 瞬移进门（`autoWalk.ts` `instantTo`，用户指定行为）**：
   - 点建筑图钉、右侧导览栏门按钮（`.town-nav-btn`）或抽屉「前往」都走 `instantTo`：只经 `obs.writeTownPositionBlock` 写 8 字节坐标块（`DG+0xCB4` sx、`+0xCB6` sy、`+0xCB8` px、`+0xCBA` py 四个 u16，`scroll + player_screen = 绝对格坐标`，卷轴 `sx=clamp(x-12,0,0x48)`）落到门旁相邻格，再 `input.tapKey(方向键, 80)` 踩进门格。
   - **踩门后绝不发任何按键**：一旦出现 `scene !== 'port'`（设施或 `story`）、`menu.open` / `atMenu` / `listWaiting` / `boxWaiting`（剧情对白框、打烊提示框、设施菜单），立即清空 `activeRoute` 返回交玩家处理；若 `town_after_step` 触发后回到无框无菜单的 `townFree`（打烊无框拒入），1.1s 宽限后同样停手返回，**绝不反复瞬移撞同一扇关着的门、绝不代翻剧情、绝不代答选项**。
   - 落点由 `0x6076` 精确碰撞规则筛为可行走格，排除所有非目标门格与当前 NPC 所在格；最多尝试 4 个相邻侧 × 3 轮旋转顺序（总预算 25s）：单方向发出后若 **0.9s 内未触发 `town_after_step` 且主角没踩到目标门格**立即放弃该侧换下侧（绝不每侧干等 4.8s）；每轮合并实时读取的 `0xCBC` 24 字节 NPC 表筛落点并暂避站在门格上的 NPC；只有原版门逻辑**确实运行过**（如打烊拒入回到空闲）才停止重试，否则跑满旋转轮次防止首轮 4 侧都没踩上时过早放弃。
   - 观测桥未 armed 时回退经典真实方向键 BFS `walkToClassic`（保留原 `resumeAfterBoxes` 只翻街头非剧情闲聊框、`walkThresholds` 与净推进看门狗）。真人按物理键或虚拟手柄方向仍会立即 `cancel()`（`runToken` 递增，瞬移中途也会即刻放弃）。
3. **视觉层级**：`#ui-layer`（z=10，容器 `pointer-events:none`，交互面板自身 `pointer-events:auto`）在 DOS 回退框 `#dos-frame-wrap`（z=5）之上；当 DOS 回退可见时重制菜单不覆盖它（除虚拟手柄与少量控制按钮）。桌面海上罗盘固定在**左下角**（`html[data-layout='desktop']` 覆盖），避免和右侧 `#facility-menu` 重叠。
   - **城镇上弹出指令/系统/设施菜单时不叠放右侧导览栏**：`uiOverlay.render` 的 `isTown` 分支在 `menuOverlayActive`（`isTownMenu(snap)` 或 `menu.open` 或 `yesNoPrompt`）时只挂载菜单与对话面板，不再把 `buildTownRail`（城內導覽门栏）/ `buildTownHint` / 图钉 / 小地图挂在菜单后面挡住菜单文字；回到城镇空闲自动恢复全部导览组件。
4. **测试注入只走 `obs.mem.write`**：在浏览器端做测试内存注入时用 `const dsBase = ((obs.exeBase + 0x3815) << 4); obs.mem.write(dsBase + off, bytes)`，并读回校验；**禁止**写 `HEAPU8[dsBase + off]`（漏 `MemBase`）。
5. **海上城市间直航（`seaPilot.ts`，路线 A，用户选定）**：
   - **只允许已发现城市**：列表与 `startCruiseToPort` 双层硬检查 `port_name_record[i].b[0x15] & 0x10`（与原版 `0FEA:321A`「委任」已发现港列表同源），未探索港口永不显示、API 调用也直接拒绝；`0..129` 含补给村。
   - **纯真实按键、零内存写入**：用 `worldmap_2160x1080.bin` 建 `4` 单位格网（中心是水且 `4×4` 至少 `11/16` 水），只走**主海洋连通域**（BFS 最大连通域，避免港口旁小水洼困死起终点），8 向 A* 禁斜切陆地角点，航点做共线合并。**到达跳过必须过视线检查**（`advanceWaypointIfReached`）：只有离航点 ≤3 单位（真踩到），或距其 ≤16 单位且**从当前船位直线到下一航点在 `worldmap` 上逐像素验证 0 陆地像素**时才允许跳过——否则必须先去当前航点把弯走完（旧版按下一航段长度给 14 单位半径，会把“先往南 8 单位绕沙嘴再向东”的短航点跳过而直冲撞岸卡死，已用此规则根治）。只在需要转向且距上次发键 ≥950ms 时才发一次罗盘数字键（保护风帆加速，且自动清掉原版自动航行标志）。完整全链路独立验证脚本：`tools/dos_re/sea_cruise_test.py`（专属 preview 端口 **4182**、进程组自清理、零测试内存注入；实测柯钦→麻六甲航程在 `fixed 12000` + 省电模式下 ~54s 自动靠港入麻六甲（`portIndex=86`）并留到达选择给玩家）。
   - **八向罗盘离散角射线验水转向（解决 A* 中心线不撞陆但 45° 量化后顶死沙嘴）**：原版 `sea_turn` 只接受 8 个离散航向，若下一航点方位角为 76° 会被量化成正东 90° 并撞上 2 像素外的沙嘴。`seaPilot` 在发罗盘键前用 `chooseWaterClearHeading` + `rayClearWorld` 沿各候选八向单位向量在 `worldmap` 逐像素检查前方射线（近看 8~18 单位，无则退半长/4 单位），按与目标航向角差最小顺序挑第一个全水的航向发送（沙嘴旁会自动选东北绕行而非硬顶正东；统一用 `lookahead = min(8, max(4, wpDist))` 的近程船艏视距，既绕开 2~5 单位内的沙嘴又绝不误拒栈桥进港航道）；**统一使用近程 ≤8 单位船艏视距**（`lookahead = min(8, max(4, wpDist))`，近港段同样适用，避免长射线把还有 8 单位清水余地的栈桥进港航道误拒），卡死看门狗用 10 单位短视距做逃生转舵并标记 `replanNeeded`（距目标港 ≤120 且连续卡死时才轮换港锚点候选）。
   - **纯无名帧 `scene='?'` 消抖 0.9s**：船刮擦海岸等约 0.2s 的未命名代码帧（`scene='?'` 且栈上无菜单/无 `atMenu`/无 `boxWaiting`/无 `listWaiting`）不再立刻翻 `paused` 并重跑 A* 造成暂停/续驶振荡；超过 0.9s 才按场景暂停。**战斗、遭遇、剧情、对话/提示框、任何菜单仍然当帧立即暂停**。
   - **靠港前状态与出航助手**：`seaPilot` 的 `doDockSequence` 与 `remaster_e2e_test.py` 模块级共享助手 `harbor_depart_to_sea`（`sea_cruise_test.py` 也复用同一实现）负责稳健进出港——点「出航」后港菜单 1 项「補給」不走本助手；港「出航」在 `1FD9:7A72` 画舰队水食表并在 `1FD9:7C6E` 弹 `yes_no_prompt`（`能航行N天，出發嗎？`；若 `days==0` 走 `0x7C18` 只弹提示框拒出），此时 `model` 按设施子画面策略保留 DOS 上下文（`yesNoPrompt` 为 true 但 `covered=false`）。助手在 `menu_loop`（`0FEA:3F50..0x3F6F`）就绪且提示落定后再发经 `key_raw` 确认的 Enter，退回港顶 3 项菜单会自动重点「出航」。另有 `seaPilot` 补注：`quickSupply` 的 `run` 完成（`phase='done'`）后按「返回港菜單 [ESC]」一键回港 3 项顶菜单。
   - **靠港确认框核对目标港名（防误靠邻港）**：本地海块里相邻港可能共享外圈栈桥瓦片，`doDockSequence` 在弹出 2 项「在XX靠港…可以嗎？」后先读提示文字（最多等 600ms），仅当文字包含目标港 `targetName`（或不含「靠港」字样/为空时按原流程）才点「是」；若明确写着别的港名则选「否」（下标 1）放弃这次靠港，`declinedWrongPort` 清零 `dockAttempts` 并立即按当前位置重规划继续开向目标港，绝不把玩家送到隔壁港。
   - **暂停/交还玩家**：一旦非自由海面（`battle`/`encounter`/`story`/菜单打开/`boxWaiting`/子画面）立即停发一切按键，胶囊显示暂停原因；战斗或剧情由玩家完成后回到自由海面自动重新规划续驶（若玩家手动点「暫停巡航」或手动按物理键/罗盘按钮，则不自动恢复或取消）。
   - **自动靠港**：实时 `canDock`（`0x74/0x78` 栈桥精确判定）为真且距目标港锚点 ≤115 单位时，独占执行 F4 → `selectMenuItem(2, 6)`（靠港被禁用则 ESC 换靠近候选点）→ 2 项「在XX靠港…可以嗎？」确认 `selectMenuItem(0, 2)`（是）→ 等 `0xCAE != 0xFF` 入港即完成并停止（入港剧情绝不代按）。多次失败自动 `userPaused` 交还玩家手动靠岸。
6. **海上纯文本提示框油画覆盖（`model.ts` / `uiOverlay.ts`，修「发现新港口死屏」）**：
   - 海上经过新港外海会触发 `sub_0FEA_490B`（`0FEA:490B`，打字 `0x4994` / 等键 `0x49BF`，不在 `scenes.json` 命名根内）打印 `'船長！發現錫蘭港！冒險家名聲提高125。'` 等提示——`pollScene` 此时常报 `scene='?'` 且栈上有时匹配到 `slot` 又跳回 `'sea'`，造成 `covered` 在 true/false 间抖动、2s 保险计时反复清零、既不画对话框也不露 DOS 的死屏。
   - 现在 `model.ts` 把 **`portIndex === 0xFF` 且 `boxWaiting` 且无菜单在栈** 视为海上纯文本场景（`isSeaBoxPage`）纳入 `isSeaScene` 并强制 `covered=true`，`uiOverlay` 同步把它归入 `isSea` 分支并渲染 `buildDialoguePanel`（可见 `#dialogue-box`，玩家点击即关闭），同时暂时禁用罗盘按钮防误点；玩家关闭提示后自动巡航自动续驶。印度洋 **8 月季风暴雨**（`'船長，暴風雨來了。舵已經不管用了。'` 持续约 60~70s）是原版天气机制，期间提示框同样交玩家点掉，舵失控属正常现象。
   - 字形重建 `buildBoxLinesFromGlyphs` 横坐标过滤已放宽到 **`g.x >= 128 && g.x < 500`**（旧 `>=152` 会把框内每行行首第一字如「船」「冒」滤掉）。
   - **开船零闪屏契约（海场景覆盖稳定性与 DOS 进出双向迟滞，已根治实测，见下述子条）**：
   - **背景**：只修 4KB 栈扫描后，海场景覆盖与表现层原有的两处无迟滞设计在其它瞬态（菜单开闭绘制帧、未验证瞬态、`listMenuActive` 宽范围误命中）下仍会抖——`main.ts` 把 `isSea` / `sea-active` 直接绑在瞬时 `snap.covered` 上，`covered` 一掉（哪怕 24ms）就把 WebGL 从海油画 `seaRen` 切回静态油画 `sceneRenderer` 画一两帧并亮 `transition-dim` 暗角、UI 卸载罗盘，同时 `uncovSince` 不按原因区分导致跨 `transition`/`interactive_dos` 累计满 160ms 露出 DOS，而退出 DOS 零迟滞（一帧恢复就撤），叠加 CSS `opacity 0.18s` 形成「原版 DOS 界面半透明闪出来又淡回去」的循环。
   - **现行机制（`model.ts` / `main.ts` / `uiOverlay.ts`）**：
     - `model.ts` `isSeaScene` 在权威 `DG[0xCAE] === 0xFF` 下包含无菜单/无 `atMenu`/无 `listWaiting` 的 `'?'` 瞬态（保证 `snap.sea` 非空）；`listMenuActive` 只用精确 `listWaiting`（`0x5AC4..0x5AD0` 轮询点，真 `list_menu` 如海战选敌船、市集列表仍正常回退 DOS）；`menu.verified` 在连续 4 次快照项数不符后才撤销。海上 `!menu.open` 的非海根瞬态仍保留 `fallbackKind = 'transition'`（`sea_transition`/`sea_unknown_frame`），保住 **2000ms 永不死屏安全阀**（未知状态真卡死 >2s 照样露 DOS，绝不软锁）。
     - `main.ts` 表现层粘滞与迟滞：`seaSceneOpen`（`portIndex===0xFF`、非 `battle`/`duel`/`saveLoad`/`newGame` 且 `!!snap.sea`）为真时，**WebGL 永远画 `seaRen` 活海图**（绝不跳静态油画）、`sea-active` 保持、**`transition-dim` 不亮**。DOS 露出进出双向迟滞：进入要求**同一原因签名**（`${fallbackKind}|${fallbackReason}`）连续为 `interactive_dos` **≥200ms**（原因变化立即重置 `uncovSince`，杜绝跨原因累计；`transition` 仍为 2000ms）；退出要求 `covered && !dosWanted` **连续保持 ≥500ms** 才清 `dosOverlayVisible`（真 DOS 界面开启期间稳定不掉出、关闭后干净淡出不回弹）。
     - `uiOverlay.ts` 海分支条件与 `!!snap.sea && portIndex===0xFF` 绑定（排除 `battle`/`duel`），瞬态 `scene` 名变化不再卸载/重挂罗盘与海 HUD。
   - **实测 A/B（同口径现场取证）**：75s 60Hz 逐帧记录中，`sea-active` 缺失帧 **925 → 0**、`transition-dim` 帧 **922 → 0**、DOS 框 opacity>0 时段 **0 次**；100s 自由航行 `show-fallback` **0 次**、`scene='?'` 引起的 uncovered **0 次**。反向验证：市集「物價」真 DOS 表格 4~5s 内 `isFallbackVisible()` 保持率 **100%**（0 掉落、按键正常移光标），ESC 后干净收起且 3s **0 回闪**；海上 F4 菜单连续 3 次开关 0 次闪 DOS。
   - **常驻回归脚本**：`python3 tools/dos_re/sea_flash_regression_test.py`（专属 preview **4187**、进程组自清理、**零测试内存注入**），同时断言海面 35s 零闪与真 DOS 子画面稳露/干净恢复，报告 `out/dos_ref/traces/sea_flash_regression.json`。

7. **港内快速补给（`quickSupply.ts`，水食 1:1 拉齊 + 百分比快捷输入，用户拍板规格）**：
   - **规格**：四档按钮 `25% / 50% / 75% / 100%裝滿`，范围默认全舰队（`all`）可切僅旗艦（`flagship`）；**只增不減（绝不调用「卸下」）且必须一起往更高共同桶数拉齐**。每船先算均衡上限 `T_max = max(0, floor((cap - baseUsed)/2))`（`baseUsed` = 该船資材+砲彈+商品件数，不含水食），目标 `T_target = min(T_max, max(floor(T_max*p%/100), 当前水, 当前食))`——保证目标不低于现有水粮，两项一起向上补。
   - **先食后水对齐**：先买食物（`col=1`），买完读 `fleet_record` 实际食物桶数 `foodAfter`；若水未高于它（`foodAfter >= curW`）则把免费的水补到 `foodAfter` → 严格 `水==食`（1:1）。若原水已高于能买到的食则只增不减保留原水并在摘要标 `未完全拉平`。
   - **输入执行与硬护栏（全走真实按键，零内存写入）**：`ensureSupplyGrid` 可在港 3 项顶菜单用 `selectMenuItem(1, 3)` 自动进「補給」，或复用已在栈上的補給格窗；格窗光标用 `input.tapConfirmed(key, undefined, 210)` 发方向键并读 `DG[0xA160]` 实时下标按 4 列曼哈顿距离收敛，**光标未精确等于 `row*4+col` 绝不按 Enter**；打开小键盘后**必须确认栈上有購買调用返回地址 `'1FD9:7E25'`** 才敲数量（若是卸下返回 `'1FD9:7F2B'` 或其它非购买小键盘，敲 `0`+Enter 无变化退出并**立即中止整个宏**）；上限读内核小键盘上限变量 `u32(DG[0xBAF2])` 并与提示 `(0-max)` 取小，输入被拒绝重开时敲 `0`+Enter 安全退出。物理键触发 `input.setUserKeyCallback` 调用 `quickSupply.cancel()` 立即停发后续键。
   - **柯欽出厂 slot #07 的真实库存构成（已读运行时 RAM 与反汇编 `fleet_record` `0000:5C38` 核实）**：舰队两艘船——slot 0（45 人）`水raw=0 / 食raw=4267`（0 桶水 / 426 桶食），slot 1（50 人）`水raw=4216 / 食raw=0`（421 桶水 / 0 桶食）。出航提示 `能航行44天` 来自舰队**汇总** `min(Σ水raw, Σ食raw)/Σ船员 = min(4216,4267)/95 = 44`（`1FD9:7B15` 求和、`7BF9` 处相除），但海上**每艘船各自**消耗自己的水与食，不平衡的舰队远航会逐船渴死/饿死水手。所以远航前先用快速补给「100%裝滿」或手动补给把两船水食拉齐。
   - **UI 状态与位置注意**：快速补给横条 `#quick-supply-bar` 由 `uiOverlay.setQuickSupply(...)` 传入快照，挂在 `mountChildren(nodes)` 中（DOS 回退早退分支也会挂载），`.in-dos` 钉在顶部 `top:4px`（紧凑两行约 48px 高，低于 DOS `#dos-frame-border` 顶 `y=67`），`.in-covered` 在港菜单时 `top:60px`。**`qsScopeAll` 只能由用户点击按钮切换，不可每帧从控制器 `qs.scope` 回写覆盖**（否则点击后立即被旧 `scope='all'` 刷回，出现范围竞态——已修）。验证脚本 `tools/dos_re/quick_supply_test.py`（专属 preview **4186**，零测试内存注入）。

---

8. **省电 / 流畅渲染与观测缓存契约（`powerMode`，用户拍板默认省电）**：
   - 默认 `powerMode = 'saver'`（URL `?power=smooth` 可初始流畅）；右上角控制条 `#btn-power-mode` 显示当前模式（「省電」金色高亮 / 「流暢」），点击切换，回调 `applyPowerMode()` 同步 `renderer.setPowerSaver`、`overlay.setPowerModeLabel` 与 `document.documentElement.dataset.powerMode`；调试接口 `__REMASTER__.setPowerMode/getPowerMode/getPomSteps`。
   - **帧预算**（`main.ts` `renderLoop`）：幕布期间（`!bootCompleted`）**不调用 WebGL `render`、不 `overlay.render`**，仅每 ~80ms 查一次 `model.snapshot(60)` 是否可揭幕；进游玩后 WebGL 静态城镇/标题限 **20fps（50ms）**（流畅 40fps）、海/海战/单挑动态限 **~24fps（42ms）**（流畅 ~45fps），DOM `overlay.render` / 虚拟手柄显隐 / 海标签更新 ~20Hz（DOS 回退切换的当帧立即刷新不等节流），`stageEl` class 只在状态翻转时写 DOM，`document.hidden` 时整帧跳过，`ci.screenshot()` DOS 截图用 `shouldCaptureFrame` 限到 20Hz（50ms）。任何情况下 2s 无覆盖安全阀（`now - uncovSince >= 2000`）与 160ms `interactive_dos` 立即露屏逻辑原样保留。
   - **WebGL 与合成层**：`sceneRenderer` 构造 `antialias: false, preserveDrawingBuffer: false`（全项目无 `toDataURL`/`readPixels` 依赖）；POM `uPomSteps` uniform 省电 **4** 步 / 流畅 **10** 步（循环仍保留深度早退）；`fxCanvas`（`scene-fx` 全屏 2D 层）只在单挑（`duelRen` 在其上画精灵）或流畅模式可见，其余情况 `style.display='none'` 彻底移出合成树。
   - **观测读取零分配与缓存边界**：`model.snapshot(maxAgeMs = 0)` **默认参数 0 永远实时计算**（所有 Python 测试 `__REMASTER__.getSnapshot()`、宏、探针拿到的都是当刻真值）；只有 `main.ts` 渲染环传 `45/60` 才启用快照缓存与 `economy/fleet/party` 300ms 慢缓存，菜单三个标量改用 `obs.readDgroupU16` 直读不分配 TypedArray。`Observer`：`views()` 缓存视图包装对象（检测 wasm buffer detach 自动重建）、`stack()` 公开方法永远实时扫描、内部 UI 用 `stackPairs`/`stackFramesCached`（≤20ms/8ms TTL），`pollState` 用预分配缓冲 `readInto` 复用。`quickSupply.getSnapshot` 非激活时栈检查 120ms 节流（执行宏内部安全检查仍实时 `obs.stack()`），`seaPilot.getState` 120ms 缓存（`cancel()` 立即失效）。
   - **懒预载**：启动只并行 `renderer.preload()`（title/lisbon/harbor 3 组首屏必需）；`seaRen/autoWalk/battleIso/duelRen` 在揭幕后再延迟 2s 起每 350ms 逐个后台预载，`seaPilot.preload` 仍在进海时懒触发。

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
| `newgame`（开启浏览器存档） | `/` 自动直启 `MAIN.EXE`（跳过 `KOUKAI2`/`OPEN.EXE` 片头）进 verified 4 项标题（断言 `<20s`）→ UI 单击卡特琳娜卡一键默认名直达塞维利亚（断言 `<60s`、默认全名、全程零改名/确认弹窗）→ 瞬移点选进旅店（24h 营业，`<8s` 断言）→ 就寢到次日 08:00 → 瞬移点选打烊的占卜師门 11（落点距门 ≤4 格且原版拒入）→ 瞬移点选市集门 0 触发「桑多中尉」传闻（断言剧情停手不代翻）→ 玩家读完去门 7 司令部读完米邾羅主线 → 回市集进 4 项菜单 → 无船时買進/賣出禁用一致 → 物價切 DOS 回退（中文标签 + 油画模糊底）+ 物理 ESC 回 → 物理 Tab 抽屉 → UI 存档 #10 并核对 IndexedDB → 刷新再启动读档恢复 → 0 error |
| `heroes` | 六主角各在独立上下文 `nosave=1` 经 UI 新游戏：单击角色卡直接以原版默认名开局（断言零改名/确认悬浮窗）→ 核对主角编号、母港编号与名称（里斯本/塞维利亚/伊斯坦堡/伦敦/阿母斯特丹/热那亚）→ 核对母港专属 `townBackdropKey` 与 `backdropKey` 一致、隔 1.6s 稳定、HTTP 200 → 点右侧导览栏（瞬移进门）进市集门触发开场剧情 → 收集剧情行并回到可玩状态 → 0 error |
| `sea_battle` | 载出厂 slot #7（柯钦）→ 瞬移进港 → 快速補給 100% 全艦隊水食拉齊回港顶菜单（27 项检查之一）→ 出航油画海图 → 罗盘西航 → F4 6 项菜单 → `#btn-dock-port` 靠港回港 → 再进港出航到白天 → F3 + 测试相邻舰队注入 → UI 戰鬥 → 序曲到 `battle_round` 注入邻格与水手 → 8 项菜单（首禁 `0x82`）→ UI 移動 + 朝向 → 攻擊 → 单挑（16 张精灵加载、默认名数据、招式卡打完）→ 战果在可见 DOS 走通命名/货舱/数字键盘回海面 → **航路直航专项：目的地面板与实时已发现标记（`+0x15&0x10`）完全一致、未發現港 API 拒绝、UI 点行真实航向巡航位移推进、物理航向键立即接管取消**；全程 0 error；注入写入报告 |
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
python3 tools/dos_re/sea_cruise_test.py          # 海路直航全链路（专属 4182 preview，零测试内存注入）：仅已发现港门禁、柯钦→麻六甲真实航向自动靠港
python3 tools/dos_re/quick_supply_test.py        # 快速补给真机验证（专属 4186 preview，零测试内存注入）：僅旗艦 50% 与全艦隊 100% 只增不减/1:1/范围/不碰資材砲彈/零重叠
python3 tools/dos_re/sea_flash_regression_test.py  # 开船防闪屏与双向 DOS 稳定性回归（专属 4187 preview，零测试内存注入）
python3 tools/dos_re/bridge_test.py              # 浏览器桥 vs Python tracer 差分 + 640KiB 直接内存逐字节对账
python3 tools/dos_re/hookdiff.py --keep --modes walk,bridge,hooked,tsr,hook:print_str,hooked@again   # 透明性差分（walk 必须被检出）
```

静态逆向工具（不启模拟器）：`exe_map.py`（`fn/callers/callees/dis/range`）、`fptr.py`（DGROUP 远指针表）、`ghidra/decomp.py`（`fn|grep|xref|callers|list`，数据在 `out/ghidra/`）、`xref.py`、`cgraph.py`、`ancestors.py`、`gen_hooks.py`。

---

### 最近一次全套实测基线（2026-12-23，发布前同一份生产构建 `dist/`，严格串行实测）

| 校验 | 结果 |
| :-- | :-- |
| `selftest.py`（离线静态护栏，含「仅允许 8 字节位置块经 `writeTownPositionBlock` 写入」窄白名单护栏与启动密码/禁词护栏） | **82/82 通过**（exit 0） |
| `npm run build` 与 `npm run build:pages`（含 `tsc --noEmit` strict 检查 `kernel/` + `remaster/`） | 均 **0 error / exit 0**；`build:pages` 实测生成跳 `./remaster/` 的 `dist/index.html` 与 `dist/_headers` |
| `remaster_e2e_test.py --skip-build`（全量四组一次串行跑完，真实游玩 **550.5s ≈ 9.2 分钟**，0 失败 0 console/page error） | **93/93 通过**（`newgame` 27 + `heroes` 30 + `sea_battle` 27 + `mobile` 9），报告 `out/remaster_e2e/report.json`（汇总 `out/dos_ref/traces/release_regression_summary.json`，`all_rc_zero: true`）。实测首屏直启 **~2.8s** 进 verified 4 项标题、单击主角卡默认名零改名/确认弹窗 **~12s** 到塞维利亚、瞬移进旅店 `<8s`（0.9s 未踩门格即换侧 + 旋转轮次）、打烊门拒入、踩门剧情停手不代翻、`F4→功能→儲存檔案` 开账本、存档 #10 字节与 IndexedDB 一致、刷新读档恢复、海战单挑战果全流程；海战相邻舰队/水手注入照旧登记报告 `sea_battle_injections` |
| `quick_supply_test.py`（专属 preview 4186，快速補給全链路，**零测试内存注入**） | **16/16 全部通过**（报告 `checks` 数组 16 项全 `ok=true`，`all_pass=true`，exit 0；修正旧文 `18/18` 笔误），报告 `out/dos_ref/traces/quick_supply_test.json`：`僅旗艦` 50% 只补旗舰不碰其它船水粮，全艦隊 100% 逐船只增不减且水食 1:1 拉齊，資材/砲彈全程不变，摘要与内核 `fleet_record` RAM 一致，港菜单与 DOS 横条/手柄零重叠，`返回港菜單 [ESC]` 干净回港 3 项菜单 |
| `sea_cruise_test.py`（专属 preview 4182，海路直航路线 A，**零测试内存注入**） | **9/9 全部通过**（`all_pass=true`，exit 0），报告 `out/dos_ref/traces/sea_cruise_test.json`：UI 已发现港列表与 `+0x15&0x10` 精确一致（46 座）、未發現港拒绝、UI 点麻六甲行出发、统一 ≤8 单位近程船艏视距避障绕过沙嘴、靠港前核对目标港名（非目标港选「否」继续开），~**54.2s** 自动靠港进入目标麻六甲（`portIndex=86`）并停手把到达选择留给玩家 |
| `sea_flash_regression_test.py`（专属 preview 4187，开船防闪屏双向回归，**零测试内存注入**） | **7/7 全部通过**（`all_pass=true`，exit 0），报告 `out/dos_ref/traces/sea_flash_regression.json`：海上 35s 共 1,375 个 rAF 帧 `noSeaActive=0`、`transition-dim=0`、`show-fallback=0`、`maxDosOpacity=0`；市集「物價」真 DOS 表格 4s 内 0 掉落（帧保持率 1.0），ESC 返回后 3s 0 回闪；0 console/page error |
| 开船防闪同口径现场 A/B 取证（非 e2e 项，报告在 `out/dos_ref/traces/`） | 30s `stackFrames` 丢失海场景根次数 **43/1325 → 0/1282**；100s 自由航行 `scene='?'` 引起 uncovered **63 次 → 0 次**；60Hz 逐帧记录中无 `sea-active` 帧 **925 → 0**、`transition-dim` 帧 **922 → 0**、DOS 框透明度 >0 时段 **0 次**（详见第 3.1 与第 5 节第 6 条开船零闪屏契约） |
| 发热物理 CPU 与提速实测（最终 `dist/` 实测；以 OS `ps` 各进程 CPU 时间增量计，不用 CDP `TaskDuration`） | 标题静止默认「省電」总物理占用 **2.47 核**（gpu 2.24、renderer 0.22；优化前基线 **8.32～8.48 核**，降幅 **~71%**），「流暢」模式约 **4.90 核**；首屏进 verified 标题 **2.78s**（优化前 ~6.4s）；一键默认名开局到塞维利亚 **~12s**（优化前 ~29s） |
| `build_test.py --skip-build` | **PASS**（exit 0，3 个构建入口相对路径，`/` 与 `/remaster/` 直启进 verified 4 项标题、裸 `/kernel/` 无 observer 正常跑原版链、BridgeDriver 驱动内核页进里斯本与 F4 6 项菜单） |
| `scene_test.py --tag scene_lisbon`（24KB 栈扫描改动后纯内核观测层回归） | **PASS**（20 步与 50 钩子事件 Python tracer 与浏览器桥完全一致，0 error，`scene_lisbon.scene_test.json`；`/kernel/` 默认 `autoexec` 与 `cycles=auto` 均未改）；六主角开局与母港油画由本轮全量 e2e `heroes` **30/30** 覆盖 |
| `shop_hours_test.py` / `cannon_branch_test.py`（内核边界分支，`c38769d` 基线验证，本轮未改规则与相关地址） | 商店 **8/8** 边界槽全过（含 02:00 密商，`shop_hours_branch_test.json`）；炮击 `0000:E8CC` 通过（炮弹 `30→29`、敌耐久下降、`duel` 0 增长，`cannon_branch_test.json`） |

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
2. **大量设施子画面保留原版 DOS 像素界面**（市集買進/賣出/投資表格、物價表、造船廠改装、船長/人事子画面、`隨身物`、海战战果配舱与命名网格、数字键盘等；港的補給子画面也在 DOS 上跑，但顶部叠加了「快速補給（水食1:1）」百分比横条）：
   - 这是**有意为之的保真边界**，不是 bug：这些子画面控件极多且与原版内存布局强耦合，直接让原版画既 100% 保规则又不会画错菜单项；重制层负责在进出时无缝切换，并自动弹出黄铜虚拟手柄与 ESC/确认键供触屏操作。DOS 窗口本身保持原版像素不变，但外框已做软化包装：`#dos-backdrop-blur` 用当前城镇油画 `_color.webp` 模糊压暗铺底，`#dos-frame-tag` 显示中文场景标题（如 `市集交易所 · 原版列表畫面（Enter 選擇 / ESC 返回）`），不再露出突兀的深色底框与英文内部码。
3. **角色立绘为静态预绘 + 关键词表情**：
   - 128 张 `kao_*.webp` 是预生成固定立绘（`resolvePortraitAsset` 按 `charId` 直接映射，文件 0..127 已核实 0 缺失，不会裂图）。新游戏当前只提供原版默认姓名（重制层不再提供改名 UI），立绘固定不变。6 主角虽有 4 张表情差分（`expr_`），但 `detectEmotion` 只是按台词里「！」「！」类关键词正则粗判情绪（纯显示效果，不参与游戏）。海战 `battleIsoRenderer` 用舰船精灵而非人物立绘。
4. **单挑招式精灵由“交锋结果码”驱动而非严格绑定所选招式（双方 8 姿势已补齐）**：双方精灵现已各有全部 8 个姿势（`idle/slash/thrust/heavy/parry/dodge/hit/down`，败北会用专门 `down` 倒地精灵）。但要注意：渲染器读取的 `DuelSnapshot.playerMove / enemyMove` 实际取自内核交锋历史字节 `0x9D4A/0x9D4B` 的最低 2 位（`hist & 3` 是 `shl 2; or` 移位寄存器里的最近交锋结算码 `0/1/2`），因此招式精灵是在三个攻击/防御姿势间按交锋结果轮换呈现，不是严格“选了哪招就画哪招”（若要严格按选招映射姿势，需在内核 `duel` 状态块里另定位当前选招变量并扩展 `DuelSnapshot`——纯代码扩展，不需要新美术）。
5. **音乐音效完全使用原版 FM**：`FMDRV.COM` 在模拟器里直接播放 `D2.MML`，还原度最高；重制层没有另做 Web Audio 配乐混音，也不会接管原版 BGM。
6. **剧本覆盖广度未穷尽**：剧本虚拟机完全由原版 `MAIN.EXE` 执行，不会因重制层改变分支；但我们真机逐句验证过的剧情是「六主角开局（新游戏→序章→母港→第一扇剧情门）」以及「卡特琳娜第一章市集传闻 → 司令部主线 → 回市集贸易」这条链。**六位主角中后期全部主线分支、所有 `EVENT*.DAT` 条目未逐条跑过**（内核自己跑是原版逻辑，风险在于重制 UI 未覆盖的罕见菜单已统一回退 DOS 保底，不会死锁）。
7. **原版自身的已知小毛病原样保留**：少数 `yes_no_prompt` 是/否框在个别路径会 0.3–0.6s 自闭（原版机器码行为，原因未明，脚本与 UI 以「等菜单弹出再确认、失败重试」规避）；原版行走碰撞横滑、NPC 白天阻挡、街头随机闲聊框都是原版设计。另因 DOSBox 跑在未锁帧的主线程模拟器里，**后台标签页或非聚焦窗口可能节流**，测试请保持页面在前台/无遮挡 headless 页面运行（重制泵已用 `setTimeout` 防 `requestAnimationFrame` 完全停摆）。
9. **近几轮新增的快捷交互边界（用户主动选择的取舍，均非规则 bug）**：
   - **城镇瞬移进门**：只写 8 字节位置块到门旁可行走格再发 1 次真实方向键踩门——**跳过中间步行消耗的游戏内时间**与路上随机街头闲聊；门剧情/打烊拒入仍由原版执行并在触发后停手交玩家。
   - **一键默认名开局**：自动按原版原生「選擇『結束』保留原名」路径跳过姓名编辑 UI 与**非交互序章动画**（直达母港 `townFree`）；进城后第一扇门剧情仍由玩家正常触发和阅读。
   - **海路城市间直航（路线 A）是真实开船不是瞬移**：风、补给消耗、天数流逝与敌舰遭遇照常；近港（如柯钦→麻六甲）在 `fixed 12000` + 省电模式下实测约 54 秒（旧 `auto` cycles 下约 1.5 分钟），跨大洋长途仍需数十分钟（若想秒到需另做海图瞬移）；季风暴雨季（如 8 月印度洋）会频繁出现 `暴風雨來了，舵已經不管用了` 原版天气（每场约 60~70s，舵失控），提示框油画化显示交玩家点掉后自动续驶。
   - **快速补给只走「裝上」买入页**：只增不減不卸载；若水原本已高于能买得起的食，则不卸载水并在摘要如实标未拉平；金币不足时食物被原版小键盘上限截断后，水尽量补到食物实际达成桶数。
   - **发热与 CPU 占用已落地优化（物理 CPU 以 OS `ps` 各进程 CPU 时间增量测量，不用 CDP `TaskDuration`——后者在无头环境暂停模拟器后仍误报 ~96%）**：默认「省電」模式下标题静止物理占用由优化前的 **~8.32–8.48 核** 降到 **~2.55 核（约 -70%）**（其中 gpu 进程 ~2.34 核、renderer 主线程 ~0.20 核），切到「流暢」模式约 **~4.90 核**。主要来源已消除：① WebGL 每帧 12 步 POM + MSAA + `preserveDrawingBuffer`（改 `antialias:false, preserveDrawingBuffer:false`，省电 POM 4 步，限帧 20/24fps）；② 非单挑时全屏 2D 粒子画布仍参与合成；③ 幕布后隐藏空画 WebGL/DOM；④ `sync_sleep` postMessage 自旋（改定时唤醒，消息 -99%）；⑤ 每帧数十次重复全量 `snapshot()` 与栈字符串拆分（改 45ms 共享快照 + 300ms 慢变量缓存 + 零分配标量读，显式 `snapshot()` 默认 0ms 纯实时不变）。
8. **`tools/vendor/` 体积大（~1.8GB）但已 gitignore**：只是离线 Ghidra 反编译用的第三方工具链，不进 `dist/` 也不影响游戏加载与部署体积。生产构建 `dist/` 主要体积来自 `game/public/` 的 WASM（~10MB）与 WebP 美术（~25MB）与字体。
