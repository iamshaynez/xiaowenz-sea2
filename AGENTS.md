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
  - **重制版入口（`/` 与 `/remaster/`）**：传 `autoexec: 'UW2TRACE.COM\nENDIPC.COM\nFMDRV.COM\nMAIN.EXE'` 且显式传 `tools: ['uw2trace.com', 'endipc.com']`（注意 `bootKernel` 的 `opts.tools` 一旦传入会**整体替换**默认 `['uw2trace.com']`，所以两个都必须列出！）——在 DOS 启动层**直接跳过 `KOUKAI2.COM` 和 `OPEN.EXE` 片头动画**，仍加载 FM 音乐驱动、观测 TSR，并额外常驻一个 274 字节的小邮箱 TSR **`ENDIPC.COM`** 补齐原版启动器 `KOUKAI2.COM` 的 `int 0x65` IPC 邮箱（原因见 §2.16；没有它 `game_over` 执行 `int 0x65` 会跳到 `0000:0000` 冲毁栈），`MAIN.EXE` 字节零改动；重制入口 `bootKernel` 还传 `cycles: 'fixed 12000'`（`defaultConf` 中 URL `?cycles=` 优先覆盖；`/kernel/` 默认页与 `trace_run` 保持 `auto` 不变）。叠加幕布不空画与 `sync_sleep` 定时补丁后，实测从页面导航到 verified 油画标题约 **2.75s**（未优化版约 6.3~6.4s）。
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

### 2.16 原版结局与退出机制、ENDIPC.COM 邮箱与 `sessionEnd` 观测（2026-12-25 反汇编 + 实机全链路核实）

- **Borland `exit(status)`**：`0000:3531` 是多入口 far `exit`（一直延伸到 `0x35AC mov ah, 0x4c` / `0x35AE int 0x21`），**不返回**；`0x35A1` 只是内部标号而非独立无调用函数。
- **`game_over`（`0FEA:77AF`，far `retf`，输入码在 `AX`）的四条真实分支（`out/ghidra/decomp.c` + `exe_map` 核实）**：
  1. **`AX = 0x00..0x0F`（剧本结局原因码 `0..0xE`、皇宫真结局 `0x0F`，`in_AX & 0xF0 == 0`）**：
     开场文本框 `sub_0FEA_490B`（返回地址 `0FEA:7838`）→ `title_flow(AL = 2 或 3)` 调 `save_game()`（`0FEA:6E50`，**10 格通关存档窗**）→ `sub_0FEA_772A` 清理 → 在 `DG[0xBB14]` 拼好英雄名+称号串 → **连续写 4 次 `int 0x65` 邮箱** → **`exit(1)`（`0FEA:7909`）**。原版 `KOUKAI2` 读到退出码 `AL==1` 才拉起片尾 `END.EXE`（读 `A:ENDGRP.DAT` 和 `A:END_PUT.DAT`）。
     - 注意 `save_game` 内 `character_select` 的 `flags & 1 == 0` → `DG[0xA152] == 0` 时 **`0x46CA` 会把 ESC 吃掉并重开菜单**——玩家**必须选一个存档位**（按 Enter 后还有「要保存吗？」`yes_no_prompt` 确认是/否），**不能靠 ESC 跳过通关存档页**（脚本与 e2e 测试选最后槽 #10 或临时槽写入，`nosave=1` 不持久化）。
  2. **标题主菜单第 3 项「結束遊戲」（`0FEA:7164`）**：`yes_no_prompt`（消息 `0x3BE`，栈返回 `0FEA:71AE`/`0FEA:48EC`）→ 选「是」调 `game_over(AX=0x80)` → `sub_0FEA_772A(0x80)`（画 KOEI 图形块 60/62；若 `DG[0x3D5] == 0` 跳 `0x779A` 自旋（原版 attract 模式）；`DG[0x3D5] != 0`（本环境实测恒为 1）走 `sub_0FEA_3359`）→ **`exit(0)`（`0x798C sub ax,ax; jmp 0x7908`），不写 `int 0x65` 邮箱**（邮箱 `seq` 保持 0）。原版 `KOUKAI2` 见 `AL==0` 直接退回 DOS 不播 `END.EXE`。
     - **`sub_0FEA_3359` 是「先等松开、再等按下」防抖两段键等待**：先 `0x3343` 循环等 `poll_input_source == 0`（每次循环都调 `flush_keys`），再 `0x332D` 循环等 `poll_input_source != 0`（未按到键时也会调 `flush_keys`）。**用一次 1s 长按横跨两阶段会被第一段 flush 吃掉、松开后第二段永远等不到**；自动化测试必须发 **`hold=60ms` 的短促点按、每 1.5~1.8s 一次**。
  3. **城内 F4 → 功能 → `system_menu` 第 3 项「結束遊戲」（`quit_to_title` `1FD9:17EF`）根本不是退出 DOS**！它弹确认框后选「是」只写 `DG[0x3EA] = 0x88` 并返回，回到 `main` 主循环后调 `game_over(0x88)` 走 `0x7991` 分支再 `retf` 回 `main`，经 `sub_0FEA_76DD` 重新 `game_run` **回到游戏内标题画面**（`quit_to_title` 字面意思）。此过程 `SS` 始终在游戏栈段、`int 0x65` 不写，重制 `sessionEnd` 刻意**不**对它触发。补充：城镇 F4 的 6 项菜单在 `scenes.json` 里报 `scene='command_menu'`（项为 `委任/停船(出航)/靠港/登陸/隨身物/功能`，`功能` 下标 5，`system_menu` 4 项 `環境設定/儲存檔案/取出存檔/結束遊戲`）。
- **为什么必须有 `ENDIPC.COM`（`tools/dos_re/tsr/endipc.asm`）**：直启 `MAIN.EXE` 跳过 `KOUKAI2.COM` 后，`IVT[0x65]` 为 `0000:0000`（实测），原版 `game_over` 写 `int 0x65` 会跳进物理地址 `0x0` 导致栈冲毁（45+ 重复 `'0FEA:333B'` 帧卡死）。`ENDIPC.COM` 用 `int 0x27` 常驻（无需改栈、不动 `AH=4A`），在 `cs:` 段前缀下精确复刻 `KOUKAI2` 邮箱语义：
  - `AH=0` 返回 `AX=status`；`AH=1` 从 `CX:BX`（段在 `CX`、偏移在 `BX`）复制 21 字节到字符串缓冲；`AH=2` 返回 `CX:BX` 指向该缓冲；`AH=3..8` 槽 `AH-3`：`AL==0` 写 `BX` 入槽、`AL!=0` 读 `AX=槽值`；`AH>=9` 空操作 `iret`。
  - **TS 侧固定只读偏移（相对 TSR 运行时基址 `seg*16`，`seg` 由 `IVT[0x65]` 读取，`ENDIPC` 常驻地址固定）**：`0x104` ASCII `'ENDP'`（magic 校验）、`0x108` 版本 `1`、`0x10A` `flags`（`1`=armed，`3`=收到过写）、`0x10C` `seq`（每次写入自增的 u16）、`0x10E` `status`、`0x110/0x112/0x114` 为 slot0/slot1/slot2（`AH=3/4/5`）、`0x122` 起 21 字节邮箱字符串（`obs.decodeKoeiTw` 遇 `0` 自动截断）。
  - `game_over(0x00..0x0F)` 写入解码：`encoded = slot2 ^ 0x1565` → **`local_e = encoded >> 7`（u16 右移）**、低 nibble `rank = encoded & 0xF`（`DG[char+0x31] & 0xF` 原字节）。**`local_e >= 0x100` 即胜利结局，且 `local_e & 0xFF` 精确等于主角索引 `DG[0x12B5]`**（因为 `local_e = CONCAT11(1, heroIndex)`）；`local_e` 在 `0..14` 为失败原因码。实测 `game_over(0x0F)` 通关链路（含 10 格存档页选 #10 确认）产出 `seq=4`、字符串 `'約翰 法雷爾'`、`local_e = 0x100`。
- **不要把 DOSBox autoexec 后续行当成退出信号**：实测在 `[autoexec]` 的 `MAIN.EXE` 后面写 `IF ERRORLEVEL 1 SET ...` / `SET UW2DONE=yes` **在 `MAIN.EXE` 退出后都不会执行**——DOSBox 壳直接落进交互式 `C:\>`（BIOS `int 16h` 键盘等待 `CS=0xF000, SS=DS=COMMAND.COM 段`）。且游戏全程为 VGA 模式 `0x12`（`BDA[0x449]=18`），退回 DOS 提示符也不切回文本模式 3，读 `0xB8000` 文本页为空。**瞬时单点 `CS` 也不可靠**（正常游戏执行 `int 16h/21h` 时采样会瞬时落在 `0xF000` BIOS、`0xC80F` DOS 内核或 `0xE000` EMS 段）。
  - 可靠的退出判定（已在 TS `readSessionEnd` 落地）：结局/通关直接看**邮箱 `seq` 比启动基线增长 ≥4 且 `flags==3`**（`exit(1)` 之前就写好，最早最干净）；纯退出 `exit(0)` 看 **`CS === 0xF000 && SS !== gameSs`（`gameSs = (exeBase + 0x3815) & 0xFFFF`）连续保持 ≥2000ms 不中断**，且要求 `reachedTitleOnce === true`（已进入过正常标题菜单，防启动期误判；**注意 `reachedTitleOnce` 必须在 `else if (inMainMenuHandler)` 分支内一并置位**——主菜单在 `else if (this.scene === 'title')` 之前就被 `inMainMenuHandler` 截胡，旧版只在后者里置位导致干净启动直接停主菜单时恒 false，进而让 `game_over` 结局/退出剧场永不锁存、玩家直视黑屏 DOS！已于 2026-12-27 根治并用 `nb3` B5/B6 56/56 实证）。两者一旦锁存 `sessionEnd` 便**永久保持到页面刷新**（因为原版进程已退出 DOS，不可能回到游戏），避免任何 DOS 像素或 `C:\>` 露出。

### 2.2 浏览器存档

- `game/kernel/saves.ts`：把模拟器 C 盘里的 `KOUKAI2.DAT`、`USERNAME.DAT` 原样镜像到 IndexedDB（库 `xiaowenz-sea2-kernel`），下次启动由 `loadSavedFiles` 在原始文件之后挂载（覆盖出厂文件）。
- 存档文件分几步写入模拟器（DOSBox 主机缓冲），所以观测模式下 `save_game` 钩子后每 0.5s 比较一次直到稳定 6s，同时**每 20s 有一次全局兜底清扫**，页面隐藏/关闭/退出时再同步；启动时 `rememberFiles` 记录出厂签名，没写过的文件不存。
- `?nosave=1` 完全关闭持久化（所有 Python 测试驱动默认带它；`newgame` e2e 专门测带存档持久化）。

---

## 3. 观测契约与已机器码核实的结构（精简版）

地址写法：`文件段:偏移`；`DS = exe_base + 0x3815`（DGROUP），`DG[x]` 指 DGROUP 偏移 `x`；`obs.exeBase` 是文件段 `0000` 的运行时基段。`obs.readDgroup(off, n)` 直接读常规内存。`obs.stack()` 返回由内向外扫描到的活返回地址（`'seg:off'`，扫描 4KiB、认 `E8/9A/FF /2,/3` 调用点）；`obs.hookHits(name)` 读 TSR 内钩子命中计数（`u16`）。

### 3.1 断点与事件（`game/public/kernel-assets/`，由 `tools/dos_re/gen_hooks.py` 生成）

- `hooks.json`：24 个 `int D1` 断点（含文件原字节与预算好的转移桩序言）；`koei_tw.json`：KOEI-TW → Unicode；`state_fields.json`：35 个轮询 DGROUP 变量；`scenes.json`：场景根代码范围（同段互不重叠）；`menus.json`：`MENU.DAT` 全部 61 条记录的完整菜单项（不是只取第一项）。
- 主要事件：`text`（`print_str` `0000:4B9C`：原文字节、Unicode、x/y 像素、颜色、`caller`）、`glyph`（`draw_glyph` `0000:46E0`：`x = AX*8` 像素宽 8，汉字占 16px 宽两列）、`draw_graphic`（`0000:5B5D`：**`graphicId = BX` 图形块号、`x = AX` 像素横坐标（注意不是 `AX*8`！边界检查在 `0000:0BCC`，范围 `0..640`）、`y = DX` 像素纵坐标**；当 `caller === '2E09:3E22'` 即来自 `story_read_graphic` 时附 `eventFile`（读 `DGROUP[0xA89]` ASCII `'1'..'6'` 减 `0x30` 得 `1..6`，非 `'1'..'6'` 为 `0`））、`key_raw`（`0000:3FCB`）、`key_code`（`0000:405E`）、`menu_load`、`menu_open`（`0FEA:442D`）、`menu_result`（`0FEA:449D`）、`state`、`scene`，以及设施/海战/剧情流程钩子。
- **场景判定中的海陆共用修正（重要）**：
  - `port_read_key`（`1FD9:1361–13C1`）在 `scenes.json` 里属于 `port` 根，但**海上 `sea_step` 也调它读键**（栈上会出现 `1FD9:136C`）；`slot` 根（`town_scene`/`slot_loop` `0FEA:B332–B4FA`）同样陆海共用。
  - 因此 `observe.ts` `pollScene` 每次**直接读实时 `DG[0xCAE]`**（`0xFF` = 海上，读 DGROUP 字节无轮询延迟）：`name === 'slot'` 按 `0xCAE` 归为 `sea` 或 `port`；**`name === 'port'` 且 `0xCAE === 0xFF` 时也归为 `sea`**。不加这条，海上每次读键都会被误判为 `port`，重制层随即掉进 `scene_transition` 死循环回退。
  - `fleet_command_menu`（`1FD9:10A8`）落在 `fleet_menu` 范围（`1FD9:0FDC–119E`）内，所以海上按 F3 弹出的 6 项战斗指令菜单在事件里 `scene` 报为 `fleet_menu`（菜单内容与行为完全正常）。
- **栈扫描窗口与防 `'?'` 抖动（`observe.ts` `stackFrames`）**：扫描窗口为 **24 KiB（`STACK_WORDS = 12288`）且禁止 64KiB 栈段内 16 位回绕**（`sp + 2*i <= 0xfffe` 即停），并用 4 个代码段运行时**高字节预筛**（每次先读 1 个字节筛掉 >99% 非代码段词对，再做原有 `E8`/`9A`/`FF /2,/3` 调用指令字节精确确认）。**为什么必须扫深 24KB**：原版海图局部重绘函数 `1FD9:3516` 开头是 `sub sp, 0x1B36`（**6,966 字节约 7KB 局部缓冲**，调用链 `1FD9:44xx → 1FD9:4317 → 1FD9:3516`），会把 `SP` 从约 `0xFA00` 压到 `0xDF2A`，旧 4KB 窗口（2048 字）上沿够不到 `0xFA00` 处的外层 `town_scene`（`0FEA:B332..B4FA`）根帧——实测旧版在海上自由航行 100 秒内因此误报 **63~64 次 `scene='?'`**（每 ~1.5s 一次），而 16 位回绕还会把段底旧数据扫成假返回地址。修复后 30s 连续 1,282 次扫描丢失海场景根次数由 **43 次降为 0 次**；由于高字节预筛，加深后的单次扫描实际比原 4KB 全字扫更快。`stack()` 公开签名、由内向外顺序与直接读常规 RAM（不 `_dumpMemory`）完全不变。

### 3.2 键码（js-dos `Key` 来自 `game/kernel/boot.ts`）

- `Key.ESC=256, ENTER=257, TAB=258, RIGHT=262, LEFT=263, DOWN=264, UP=265, F1=290, F2=291, F3=292, F4=293, KP0..KP9=320..329`。数字键 `'0'..'9'` 即 ASCII 48–57。
- 给 `ci.sendKeyEvent` 必须发上述 js-dos 键码（例如 Enter 是 **257**，不是 13；`13` 发给模拟器不会被当成回车！）。`InputGate.tapKey(code, holdMs=80)` 发真实按下/抬起。
- 游戏内部 `translate_key`（`0000:3FC5`）再折算成游戏键码，随后 `port_read_key`（`1FD9:1361`）二次折算右侧四按钮键：**F1 → `0x2F`、F2 → `0x2A`、F3 → `0x2B`、F4 → `0x3D`**（方向键 1D–1F 等、ESC `0x1B` 原样）。
- **`592A/5597` 数字小键盘严禁 `tapConfirmed`（2026-12-27 机器码 + 真机血泪核实）**：`592A` 读键器 `0000:542E` 在 `0x5450 call 0x4054` 走 `read_key`（触发 **`key_code` `0x405E`**），**不走 `translate_key`、`key_raw` 不增长**！旧 `tapConfirmed` 只盯 `key_raw` 会判未送达、每键重发至多 3 次，导致敲 `'1'` 变 `'111'` 超上限被拒重输、排队 `ENTER` 又把空缓冲当合法 `0` 提交（买 1 件变扣 0 金或连续超时）。`592A` 投递一律走 `tapNumpadKey`（50ms 脉冲，轮询 `key_raw + key_code` **两者之和**，任一增长立即停发）与 `numpadFillAndConfirm/numpadZeroExit`。
- **用宏按键要防 `flush_keys` 与绘制期假 `key_raw`**（仅限 `menu_loop`/`list_menu`/`490B` 等走 `translate_key` 的界面，**不含 `592A`**）：原版光标/窗口动画会清键缓冲。`InputGate` 菜单宏用公开方法 `tapConfirmed(code, token?, settleMs = 420)`（轮询 `key_raw` 计数 + 动画落定等待；`key_raw` 在 `0000:3FCB` `translate_key` 内，计数增长代表 BIOS 键已被游戏读取）。**严禁在 `name_grid_init` 字表网格里用 `tapConfirmed`**：字表轮询 `0FEA:3572` 走 `poll_input`（`0x336C`）→ `read_key`（`0000:4054`，只触发 `key_code` `0x405E`），**不走 `translate_key`、不计 `key_raw`**，`tapConfirmed` 会误判未送达而重发至多 3 次 Enter 冲进后续画面！字表一律用单次 `tapKey` + 轮询 `DG[0xA160]`。
- **`menu_loop` 精确列步长 `P` 与 `DL`（`readMenuLoopParams` 只走 EBP 链，2026-12-26 机器码核实）**：
  - `menu_handler`（`0FEA:442D`）接收 `AL = P`（列步长），在 `0x4448..0x4454` 算 `DL = (P==1 ? 0 : 1)`（水平步进），于 `0x4464` `call near menu_loop`（`0x4463 push cs`），返回 IP **`0x4467`**。`menu_loop`（`0FEA:3F50`）序言 `push bp; mov bp,sp; sub sp,2; push dx; push ax` 后，相对当前 `bp_ml`：**`[bp_ml+2]=0x4467`、`[bp_ml+4]=rtSeg`、`[bp_ml-6]` 低字节 = `P`、`[bp_ml-4]` 低字节 = `DL`**。
  - **`Observer.readMenuLoopParams()`（只读，零缓存零分配 TypedArray）必须走 CPU `EBP` 链**：`MEMBASE_IDX`/`REGS_G`/`SEGS_G` 读 `ss`（必须 `=== gameSs = (exeBase+0x3815)&0xffff`，落在 DOS/BIOS ISR 栈上时返回 `null` 让调用方下轮重试）、`bp` 与 `cs`，先核对代码现场 `rtSeg*16+0x4467-3` 为 `E8 0E`（`push cs; call` 字节特征），再沿 `[bp]` 链表（≤40 层、`nextBp > curBp`、`16 <= curBp <= 0xff00`）找 `word(top+bp+2)==0x4467 && word(top+bp+4)==rtSeg` 的活动帧，读 `P=byte(bp-6)`、`DL=byte(bp-4)`（`1<=P<=64`）。**禁止线性扫 `SP` 上方栈或缓存帧偏移**：弹栈后的旧 `menu_loop` 帧（`0x4467` 残影）会读到上一个菜单的 `P=2`，BFS 据此规划不可达路径导致光标死卡 0（本轮曾因此引发 e2e `newgame` 存档宏 20s 超时连锁失败）。
  - **菜单方向键真公式（`0x3F65`：`P==13` 跳特殊表 `cs:[0x3F86]`，否则 `0x431F` 通用分支；末端 `0x43D7` 越界归 0）**，`menuCursorAfter(cur,key,P,h,n)` 与 BFS `planMenuKeyPath(cur,target,P,DL,n,preferKey?)`（`h = DL===0 ? 0 : 1`）严格按它建模：
    - `RIGHT`（`0x1C`）：`(c+1)%P !== 0 && c+1 < n` 时 `c += h`，否则 `c -= (P - 1)`；
    - `LEFT`（`0x1D`）：`c%P !== 0` 时 `c -= h`，否则 `c - n + 1 !== 0` 时 `c += (P - 1)`，否则 `c -= h`；
    - `UP`（`0x1E`）：`P <= c` 时 `c -= P`，否则 `c += (n - P)`；
    - `DOWN`（`0x1F`）：`P + c < n` 时 `c += P`，否则 `c += (P - n)`；越界 `<0 || >=n` 归 `0`。
  - **`yes_no_prompt`（`0FEA:47FC`）「否」曾全局失效的根因与根治**：`yes_no_prompt` 固定 `n=2, P=2, DL=1` 调 `menu_handler(AL=2)`（返址 `'0FEA:48EC'`）——对 `P=2,n=2`，`UP` 与 `DOWN` 净位移**恒为 0**（`c += P-n = c`）！只有 **`LEFT`/`RIGHT`** 能在 0（是）与 1（否）间切换。旧 `selectMenuItem` 的 `unitDownDir===null` 分支在 `after===cur` 时无限 `continue`，永远轮不到 `orderedPool` 的左右键，`#btn-yesno-no` / `#saveload-confirm-no` 与所有多列菜单点第 2 项空转 20s 不按 Enter。`P=2` 下 `menuCursorAfter` 已如实返回 0 位移而 BFS 直接给出 1 步 `RIGHT`/`LEFT` 解（若算得 `path.length===0` 且 `cur!==target` 会立即落入方向键候选池，绝不空转）。
  - **线性 `stack()` 扫描含弹栈残影，判「当前在哪个函数内」必须走活 `EBP` 链**：`Observer.stack()`/`inStack` 扫 24KB 栈字（认 `E8/9A/FF` 调用点），已弹栈的返回地址字节（如 `'0FEA:48EC'`）在未被覆盖前会被扫到数十秒——曾因此让 `inYesNoPromptFn` 在提示框早已退出后恒 true，抢走 C2 插图对话卡与 `save_game` 流程。`Observer.isInYesNoPromptLive()`（只读）沿 CPU `[bp]` 活动帧链（`ss === gameSs`、`word(a+4)===rtSeg`、`word(a+2)∈[0x47FC,0x490B)`）只匹配活帧：在 `yes_no_prompt` 打字/绘制/等键全程为 true、函数返回瞬间立即变 false，绝不粘页。同理 `readMenuLoopParams()` 与 `readNumberPadRange()` 都只走活 `EBP` 链。
  - **`Observer.readNumberPadRange()` 与数字小键盘安全退出（`0000:592A` / `0000:5597` 反汇编核实）**：`592A` 是 far `592A(long max)`——栈参数 `u32(bp_592A+6)` 为 32 位 `max`（内层 `5597` 镜像到 `u32(DG[0xBAF2])`，`592A` 以 `retf 4` 返回），寄存器 `DX:AX` 传入的 32 位 **`min`** 保存于 `bp_592A - 8`（`AX` 低字在 `bp-8`、`DX` 高字在 `bp-6`）。外层循环对返回值严格判 `min <= v <= max`（`<min` 或 `>max` 直接跳回 `0x5946` 重输）；内层 `5597` **没有 `0x1B`（ESC）分支**（认 `0x0D` Enter 返回、`0x3E` 清零、`0x3F` 记忆取回、`0x2C` 正负号、`0x30..0x39` 数字等）——**按 ESC 永远退不出小键盘**。`readNumberPadRange()` 先核对代码 `0x5950` 处 `push cs; call` 字节特征，再沿 EBP 链找 `word(a+2)==0x5950 && word(a+4)==rtSeg0` 的 `5597` 帧并由 `bp_592A = [bp_5597]` 读 `min/max` 交叉核对。`inputGate.numpadZeroExit()`（油画取消钮 `#np-cancel-btn` 调用）据此输入 **`min`** 值退出（`min===0` 时与旧行为一致、`min>0` 时输最小允许值必被内核接受；上限 2 次尝试绝不无限循环），UI 在 `min>0` 时原地显示 `範圍 min~max` 角标与「輸入最小允許值關閉（原版鍵盤無 ESC 取消）」提示，不再谎称「輸 0 不改變數值」。
- **`selectMenuItem(targetIdx, expectedCount?, preferKey?)` 现行硬保证（2026-12-26 全玩家审计加固版）**：
  - **预检与禁用掩码二次确认**：预检等 `menu.count === expectedCount`、`menuOnStack()` 与 `menuLoopActive()`，光标与 Enter 的 20s 预算在预检和 220ms 落定后才开始。目标项命中 `DG[0xA14C]` 禁用位时**隔 150ms 复验一次**（避开 `menu_open` 前旧禁用掩码尚未重算的瞬间）仍置位才放弃返回。
  - **软活性确认（`menuLoopActiveSoft`）**：`Observer.stack()` 在采样瞬间若 `CS` 落在 BIOS/DOS ISR 或 TSR 段会返回上一帧 `lastFrames`（可能无 `0x4467`/`0x3F5C`），且 `menu_handler` 循环调用 `menu_loop`。因此步骤中每次遇到 `!menuLoopActive()` 都先用 `menuLoopActiveSoft(3,45)` 连续确认，确认为真离场才 `sleep(60); continue` 等下一圈，**绝不因一次假阴性放弃宏**。
  - **光标移动**：优先读实时 `mlp = obs.readMenuLoopParams()`（`P !== 13`）用 `planMenuKeyPath` 算精确方向序列，发 `path[0]` 用 `tapKeyUntil`（键被读且 `DG[0xA160] === expected` 且 `menuLoopActive()`，260ms 上限），未动时再做一次有界直接键重试（`tapKeyUntil` ≤280ms，**不用单次最坏 3.3s 的 `tapConfirmed` 内层 3×800ms 重试**）后计入 `bfsMisses` 回落候选池（候选池同样用有界 `tapKeyUntil`）；`P === 13` 或 `mlp === null` 走方向键候选池（**光标未精确等于 `DG[0xA160] === targetIdx` 绝不按 Enter**）。
  - **Enter 安全铁律与有界持续重试**：**`macroToken` 用户物理键取消优先级最高**（发键前后都查）；每次 Enter 只用**单次 `tapKeyUntil(ENTER, ≤380ms)`** 投递（既不单次耗 3.3s，也不只试 4 次就在入场 `flush_keys` 吞键期放弃），在 20s 预算内最多 **40 次**持续重试；**一旦菜单响应（`menu_result`/`menu_open` 计数变化、`DG[0xA158]` `count` 变化）或 `menuLoopActive()` 连续 false 确认离场，立刻 `return`**——绝不往刚打开的新子画面多补一次 Enter；只有确认仍停留在同一未变菜单循环才重试。
  - 支持 `preferKey` 首选方向键（主角选择 `Key.RIGHT`）。对话点击 `advanceDialogue` 有 260ms 节流。点击 UI 菜单按钮 `onclick` 实时读 `dataset.menuIndex` 交给 `selectMenuItem(liveIdx)`（内部自查实时项数），不用节流缓存的 `lastSnap` 预检丢弃点击；`.slot-card` 同样直接 `selectMenuItem(s.index, 10)`。`dockAtPort()` 的 F4 菜单循环要求 `menuLoopActive()`（不再用含 `wait_input` 的宽 `menuOnStack`）+ `mc===6` + 靠港未禁用才调 `selectMenuItem(2, 6)`。

### 3.3 菜单与覆盖/回退策略（`model.ts`）

- 菜单变量（快照时**直接读实时 DGROUP**，不等 `state` 事件）：`DG[0xA158]` 项数、`0xA160` 光标、`0xA14C` 禁用位、`0xA156` 列数。
- `menuHandlerOnStack`（`snapshot()` 局部布尔，与 `menuOnStack()` 区分）：40 层栈内存在 **`0x0FEA:[0x3F50, 0x44C4)`**（只含 `menu_loop`/`menu_handler`，**不含 `0x3EE0` `wait_input`**——`490B` 文字框也调 `wait_input` 产生 `'0FEA:3EFC'` 栈帧，旧版把 `0x3EE0` 算进去会让文本框期间 `menuHandlerOnStack` 恒 true、阻塞 `menu.open` 栈活性自愈，并使 `landReportCovered`（要求 `!menuHandlerOnStack`）失效把设施菜单叠在 `#dialogue-box` 上）。`menu.open` 以 `menu_open`/`menu_result` 为准并带栈活性自愈。`uiOverlay` 城镇与海分支在 `snap.waitState.boxWaiting` 时一律不挂载 `buildFacilityMenu`。
- **`yes_no_prompt` 全程油画与对话面板互斥挂载（2026-12-26 加固）**：`yesNoPrompt` 在活 `EBP` 链 `isInYesNoPromptLive()` 为真且非 `duel`/`encounter`/`game_over`/`story` 时**从打字机阶段起即为 true**（不再等 `menu_loop` 起来），避免海上 `isSeaBoxPage` 在打字期把是/否框画成「點擊/Enter 繼續」对话泡诱导玩家误点默认「是」（曾因此在 `可以結束嗎？` 上误退出到标题）。`landReportCovered` 强制要求 `!inYesNoPromptFn`；`yesNoPrompt` 题干用 `notStatRow` 过滤 `'N名…%'` 舰队统计表残字。`uiOverlay` 在城鎮/海/设施兜底分支统一用**互斥 `if / else if`** 挂载：`yesNoPrompt` → `#yesno-bar`；否则 verified 菜单（且无 `boxWaiting`）→ `#facility-menu`；否则 **`boxWaiting === true` 才挂 `#dialogue-box`**——绝不因 `dialogue.lines` 有旧缓存就挂出 `boxWaiting=false` 点不动的假「Enter 推進」对话泡。
- **菜单项真源与 `verified` 标志**：
  - `menu_draw_items`（`0FEA:39DA`）在 `menu_open` 前用 `caller === '0FEA:3A6E'` 的 `print_str` 逐项打印。`model.ts` `captureDrawnMenuBatchGap(refNow, maxAllowedAt, maxGapMs, maxAgeMs)` 抓邻 `menu_open` 的 `0x3A6E` 批次：普通窗口（`maxGapMs=220, maxAgeMs=3500, maxAllowedAt=now+5`）与宽松迟验证窗口（`maxGapMs=360, maxAgeMs=4500, maxAllowedAt = lastMenuOpenAt + 80`）共用下界 **`minAt = max(refNow - maxAgeMs, lastMenuResultAt - 20)`**。下界很关键：父菜单标签在父 `menu_result` 前打印、子菜单标签在其后打印，不加 `lastMenuResultAt-20` 会把父菜单的 4 项子集（如 `委任/出航/靠港/登陸`）错配给同为 `count=4` 的子 `system_menu` 并打上 `verified`！匹配上 `count` 则 `verified = true`；连续 4 次快照项数不符才撤 verified。`snapshot()` 尾部另有 `batchNow` 迟验证兜底（仅当 `menuView.kind==='standard' && menuHandlerOnStack && count===liveMenuCount` 且批次长度相等才采纳）。
  - **每次 `menu_open`（非 yesno）和 `menu_result` 都先清空 `menu.items`**——绝不让上一个菜单的残留项（如 `['是','否']`）显示在新菜单上。
  - `menu_open` 栈上第一个返回地址 `stack[0]`（`off & 0xFFFF`）的特判：
    - `0x48EC`：`yes_no_prompt`（`0FEA:47FC`），固定 `items = ['是','否']`、`kind = 'yesno'`、`count = 2`、verified（下标 0 = 是，返回 1）。
    - `0x46C7`：`character_select`（`0FEA:4684` 包装），`kind` 为 `'charselect'`（>20 项为 `'grid'`），不 verified → 回退 DOS。海战 13×12 选格窗也是它（`mc = 156`）。
    - `0x453F`：`facility_menu_handler`（`0FEA:44C4`）内调 `menu_handler` 处——设施顶菜单、`sub_menu_run`、`story_ask` 剧情选择都走这里（普通 `0x3A6E` 批次捕获，可 verified）。注意：`story_ask` 传入 `0xA152 == 0` 时，按 ESC 会在 `0FEA:454B` 被吃掉并**重开菜单**，所以剧情选择菜单不能靠 ESC 退出。
- **`name_grid_init`（`2E09:26A5`）字表网格机器码契约（造船「船名變更」与英雄开局命名共用内部帧，必须区分外层调用者）**：
  - **英雄开局命名**：外层 `lcall` 在 `0FEA:6635`（返址 **`'0FEA:663A'`**，`model.inNewGame` 认 `0x0FEA:[0x663A,0x697A)` 或 `scene==='new_game'`）；`finishNameGridWithDefault()` 供 `startNewGameDirect` 专用。
  - **造船廠 `船名變更`**：外层 `1FD9:C88F lcall 2E09:26A5`，外层返回 **`'1FD9:C894'`**，内部轮询帧为 `'0FEA:3589'`/`'0FEA:358D'`、`'2E09:2753'`，`DG[0xA158]=0x75`（117）。它只设 `model.inNameGrid`（`0x2E09:[0x26A5,0x2AA0)`，非 `captureNaming` `0x0FEA:[0x0121,0x0298)` 时），**绝不能设 `inNewGame=true`**（旧版共用范围误标 `inNewGame` 导致 `covered=true` 把 DOS 船名网格盖成空屏）→ 正确落入 `interactive_dos` `fallbackReason='name_grid'`，露原版字表 + 黄铜手柄 + `#btn-name-grid-finish`。
  - **ESC 在字表网格不退出**：`2E09:27DC` 只把光标设为 `c<30 ? 30 : 10`（在字表/候选字页间翻页）。底部控制项下标：`cur=0`（`0x25A9` 返回 `AL=2` → `結束` 保留已输入名退出）、`cur=2`（`0x25C6` 返回 `AL=1` → `決定` 确认路径）。退出字表后 `船名變更` 若名字未变更会回到上层船只 `list_menu`（`C894..C8CE`），上层再 ESC 一次才退出功能——所以完成按钮判据只看「离开 `name_grid`」，不要求立刻 `townFree`。
  - **精确光标公式（`c = DG[0xA160] ∈ 0..91`）**：`ESC: c<30?30:10`；`RIGHT: 89→91, 90→30, 91→90; c<30 → (c<=24 ? c+5 : c-25); else ((c-30)%12===11 ? c-11 : c+1)`；`LEFT: 30→90, 90→91, 91→89; c>=30 → ((c-30)%12===0 ? c+11 : c-1); else (c>=5 ? c-5 : c+25)`；`UP: c>89 不变; c>=30 → (c<42 ? c+48 : c-12); else (c%5===0 ? c+4 : c-1)`；`DOWN: c>89 不变; c>=30 → (c<=77 ? c+12 : c-48); else (c%5===4 ? c-4 : c+1)`。`planNameGridPath` 在 `0..91` 做 BFS 必在 ≤4 键内到 0（例如 `c>=30`：`ESC`→10、`LEFT`→5、`LEFT`→0）；`completeNameGridKeepOriginal` 用**单次 `tapKey`（40ms）+ 轮询 `cur` 匹配**移动，到 `cur===0` 只发**一次** `tapKey(ENTER,45)`，等 `!inGrid()`（≤1.8s）立即返回，**不用 `tapConfirmed`**。
  - **DOM 陷阱**：`main.ts` 每 UI tick 用 `dosTagEl.textContent = describeFallback(...)` 重写 `#dos-frame-tag` 全部子节点——任何放进 `dosTagEl` 内部的按钮都会被立即摘掉！`#btn-name-grid-finish` 必须以 **`dosTagEl.parentElement.insertBefore(btn, dosTagEl.nextSibling)` 作为兄弟节点**插入，并在 `dosOverlayVisible && snap.fallbackReason==='name_grid' && !snap.newGame` 时显示。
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

- **其他城镇/菜单内核动作与强制选择边界（2026-12-26 反汇编 + 真机核实，均属原版规则，重制层不得绕过）**：
  - **`list_menu` 强制选择循环**：总项数 `DG[0xBCD2]`、页可见数 `DG[0xA158]`、页内光标 `DG[0xA160]`、槽号 `u16(DG[0xBD94])`、页首绝对下标 `u16(DG[0x10B0+10*slot])`；ESC 返回 `-1`。部分调用方把 `-1` 跳回本函数开头**强制重开列表**（例如船厂材料/船首像列表 `0xBDAF` 返址后 `je 0xBDA9`、海上 F3 `隊形變更` 的 `艦 船 名` 列表）——这类界面按 ESC 永远回到列表，**原版设计如此**，油画 `ListPicker` 提示「部分強制步驟需選一項繼續」，绝不伪造退出，测试遇此用重载读档干净脱离。
  - **`船長變更`（`0FEA:EB99`）**：ESC 离开船只选择器前查 `EB36`（须至少一艘在队船 `fleet_record+0x1B === u8(0x12B5)` 即主角亲自当船长）；没有则弹 `MESSAGE 0xE2 '船長親自指揮的船還沒有決定。'`（`490B` 返址 `'0FEA:EB8C'`）并留在选择器。主角原本就是船长时不改船直接 ESC 立即可退。F1 城镇 `船長變更`/`水手比例`/`積載分配` 等若弹多列数值 `character_select` 网格，仍保留 DOS + 黄铜手柄（标签无法唯一 `caller` 单列核实，不冒险自绘错标签）。
  - **分配确认循环**：`積載分配`（`0FEA:FDA3`）确认 `yes_no_prompt` 返址 `'0FEA:FE04'`（`0xDB '可以嗎？'` 或 `0xD3 '還剩留積載。\n可以嗎？'`）：**是退出，否继续分配**。`水手編組`（`0xF076` 提示 `0xE7 '還剩下些水手。\n就這樣嗎？'` 返址 `'0FEA:F090'`）：**是退出，否继续**。UI 的 `GridPicker` 排除旧 `0xFE00..0xFE40` 限制已移除并改用 `mlp.P` 列步长，但这两个确认框「否」分支语义由内核执行。
  - **人事變更（F3 或对应功能，`0xEEDC` 处 `character_select`）**：固定 3 项职务（助手/會計/水手長），`model.ts` 用精确栈帧 `inStack(0x0FEA, 0xEEDC, 0xEEDD, 24) && count===3` 输出 `GridPicker`，行文本「職務：當前人名（或空缺）」直接读 `u8(DG[0xA87E+i])` → `char_record`（`cid<120` 时 `DG[0x12B6+50*cid]`），`cols=1`，真机验证 0 DOS。
  - **市集 `買進`（`1FD9:4E49` → `4AEA`）/ `賣出` 内核链**：`4609` 先查舱位，满仓打印 `'船長，貨倉已經滿了。'`（`1FD9:466C` `490B` 文字框）后直接回市集顶菜单（ Slot 1 开局货舱即满，故测试先 `賣出` 再 `買進`）。税则提示后进入商品 2 列选择器 `character_select`（`0x4D2F lcall` → 返址 `1FD9:4D34`，现已由全油画商品 `GridPicker` 覆盖：标签价格只读内核屏显文字、图标按商品类型配、零 TS 物价公式，见 §3.6），选商品后弹报价框 `0x96 '%s的價錢是%d枚金幣。\n怎麼樣？'`（`0x4E13`）：**选「是」走 `0x4E28` `476D` 直接成交**（进选船 `list_menu` + 数量小键盘 `592A` 返址 `'1FD9:4814'`，扣/加钱由内核执行）；**选「否」走 `0x4E1C` `4932` 议价循环**（低价还价被拒后弹提示框再重开报价小键盘 `0x49BF`）。重制层 `NumberPadDialog` 覆盖 `4814` 数量键盘，`ListPicker` 覆盖选船列表。`投資` 确认「否」退出金钱分文不变。
  - **银行存取款（`1FD9:9511`）**：进 `存款`/`提款` 先弹若干 `490B` 说明文字框（**不是小键盘未打开的失败**），关掉后开 `592A`（油画 `NumberPadDialog`）。存款/提款确认框由内核扣/加 `u32(DG[0x12AE])` 现金，并写银行余额——审计实测存 `1` 金币现金 `-1`、取 `1` 金币现金 `+1`，回到银行 4 项菜单。
  - **存读档确认文案**：`save_game` 确认 `0x3BA '現在保存可以嗎？'`，`load_game` 确认 `0x3B8 '開始載入，可以嗎？'`；`load_game` 槽列表 `character_select`（`0x6CD9`，`mc=10`，`BL=1` 使 `DG[0xA152]=1`，故 ESC 可退出槽列表）。
  - **退出分两种（切勿混淆）**：① 标题主菜单第 3 项「結束遊戲」（`0FEA:7164`，确认框返址 `'0FEA:71AE'`）→ `game_over(0x80)` → `exit(0)` 退回 DOS；② 城内 F4→功能→系統功能→`結束遊戲`（`quit_to_title` `1FD9:17EF`）确认文案在 `DGROUP 0xAA9F` `'可以結束嗎？'`，`lcall yes_no_prompt` 在 `0x180E`（返址 **`'1FD9:1813'`**）→ 选「是」只写 `DG[0x3EA]=0x88` 并回**游戏内标题画面**，此时 **`DG[0xCAE]` 原样不变**（海上打开它回到标题时 `portIdx` 仍读 `0xFF`，而 `scene==='title'`！所以绝不能只凭 `portIndex===0xFF` 当作自由海面）。审计与恢复逻辑对 `scene==='title'` 立即判失败并重载存档。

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
  - 设定航向用数字键（**小键盘罗盘布局**，已核实 `sea_turn` 表 `DG+0xA9D8` 键字节与 `DG+0x718/0x720` 方向向量表）：**`N(航向0)='8'`、`NE(1)='9'`、`E(2)='6'`、`SE(3)='3'`、`S(4)='2'`、`SW(5)='1'`、`W(6)='4'`、`NW(7)='7'`**（对应 js-dos `Key['8']=56` 等 ASCII 数字键码，不是 `'1'..'8'` 顺序！），中央 `'5'` 是点选目的地 `2E09:310B`（写舰队 `+4/+6` 目标点并置 `DG[0x1005] |= 0x80`）。`1FD9:125C` 设置航向时写 `byte [fleet+0x1A]` 并执行 `and byte [0x1005], 0x5f`（`0x5F = ~0x80 & ~0x20`：**同时清掉自动航行 `0x80` 与停船标志 `0x20`**，所以手动航向键立即解除停船/委任）。海上 `fleet+0x1A` 航向字节另有 `== 8` 特判（`2E09:3904`），但 `sea_menu` 第 1 项「停船」走的并不是写 `+0x1A`，见下条。
  - **真实航海速度公式（已反汇编核实）**：真正参与位移积分的是 **`u8(DG[0xBDAC])`**（由 `2E09:345B` 算出，`2E09:38EC` 在 `0x3946` 写入），不是状态栏显示用的 `DG[0xBDCA]`（`0000:8067` 另算打印值）。`2E09:345B` 遍历 10 个船位中所有在队船（`(sr[8]&0x30)===0x10`）分别算速度并**取最小值（最慢船拖慢全队），下限保底 2**；单船速度受：① 实时风（**风向 `windDir = (u8(0xCB1)&0x38)>>3`、风力 `windSpd = u8(0xCB1)&7`**；旧文误写 `CB2&7` 已更正，`0xCB2` 是洋流）与船型帆装风角效率表 `DG+0x6D8`（行偏移 `abs(windDir-heading)*8` 即 `shiptype` 对应行，`0..10` 系数；`windDir` 是**风吹向的航向索引**，`diff=0`（吹向与船艏同向）横帆船系数 10 最高、`diff=4`（正对风向反向/逆风）降到 4~6）乘推进 `ship+5`；另**位移积分 `2E09:3698` 累加的是洋流向量**（实时洋流在 `DG[0xCB2]`：`curDir = (CB2&0x38)>>3`、`curSpd = CB2&7`），观测字段 `model.readLiveWind()` 一次返回 `{windDir, windSpd, curDir, curSpd}`；② 水手配备率（上限约 100%）；③ 船长能力（`char_record` `+0x24` 与 `+0x1D` 字节）；④ 船况系数（`fleet_record+0xA`）共同影响。位移积分在 `2E09:3698`：每轮加 `speed * 方向单位向量(DG+0x718/0x720) + 风力 * 风向向量`，累加器满 **60** 走 1 单位世界像素（世界坐标 **`X ∈ [0,2160)` 环绕、`Y ∈ [0,1080)`**，与 `fleet+0/+2`、`port_name_record+0/+2` 和 `public/data/worldmap_2160x1080.bin` 全部 1:1 同尺度，`0/1` 为水、`2/3/4` 为陆）；海上主循环 `0FEA:B3E4..B40C` 每转一圈跑一次移动后 `inc byte [0x535]`（20 分钟时间槽 +1）。
  - **已发现港与原版「委任」**：`port_name_record[i]`（`DG+0x5F54 + 22*i`，`i=0..129`）的 **`+0x15` 字节 bit `0x10` 是原版已发现港标记**（置位在 `2E09:30A1`），原版「委任」港口列表构造函数 `0FEA:321A` 就是按 `+0x15 & 0x10` 过滤的。海上 F4 `sea_menu` 第 0 项「委任」调 `2E09:3223`，要求有**会「測量」的助手**（否则提示 `0x357` `要委任的話，必須要有會測量的助手。`），通过后写舰队目标 `+4/+6` 并置 `DG[0x1005]` 位 `0x80` 自动驶向目标港，在 `2E09:3321` 按八向直线航向加局部偏转，到点自动调 `arrive_port_check`。
  - **ESC 和 `'0'` 在海上不打开指令菜单**：`sea_step`（`1FD9:13C1` 起）里它们只置 `DG[0xA9C8]` 位 0 清底部消息区，随后在 `0x147C` **再读一次键**交给 `sea_turn`。
  - **海上指令菜单 `sea_menu`（`1FD9:119E`，6 项）由 F4 打开**：`Key.F4 (293)` → `translate_key` 得 `0x19` → `port_read_key` 折成 `0x3D` → `sea_turn`（`1FD9:1278`）查 13 项表 `DG+0xA9D8`（9B/项：x,y,w,h u16 + 键字节）：0–7 是罗盘航向，8 是 `'5'`（`0x35` 点选目的地 `2E09:310B`），9–12 是键 `0x2F / 0x2A / 0x2B / 0x3D`（F1/F2/F3/F4）经远指针表 `DG+0xAA4E` 调 `info_menu (1FD9:0E33)` / `fleet_menu (0FDC)` / `fleet_command_menu (10A8)` / `sea_menu (119E)`。
  - `sea_menu` 项固定 6 项（MENU.DAT 记录 46 或 29，由 `DG[0x1005] & 0x2000` 在 `0x11A6..0x11B4` 选记录）：`委任(0) / 停船·出航(1) / 靠港(2) / 登陸(3) / 隨身物(4) / 功能(5)`——**`靠港` 恒为下标 2，`功能` 恒为下标 5**，跳表 `cs:[0x120F]` 依次 `0x1220/0x1227/0x122D/0x1234/0x123B/0x1242`。UI `#sea-cmd-btn` 发 F4；`#btn-dock-port` 调 `inputGate.dockAtPort()` = 发 F4 → `selectMenuItem(2, 6)`（测试驱动它时必须给宏独占菜单时间，不能同时盲按 Enter 抢走「停船」！）；`#btn-dock-port` 在菜单打开或 `boxWaiting`（`menuBusy`）期间置 `disabled`，防叠按。
  - **「停船」项真正内核机制（`1FD9:1153`，纠正只看 `+0x1A` 的误判）**：项 1 `0x1227` `call 0x1153` 翻转 **`DG[0x1005]` 位 `0x20`**——原 `0x20` 为 0 时打印 `'停船。'`（DGROUP `0xA9D0`）、置 `0x20`、清 `0x80`（`0x1189/0x118E`）；原 `0x20` 为 1 时打印 `'移動。'`（`0xA9C9`）、清 `0x20`（`0x1179`）；随后都开一个 `490B` 信息框（返址 `'1FD9:1198'`）**等玩家点击关闭**。位移积分器 `2E09:362B` `test byte [0x1005],0x20; je 0x3683`（移动）/ `jmp 0x3693`（跳过本帧位移）——它不写 `fleet+0x1A`，验证停船应读 `DG[0x1005]` 位 `0x20` 翻转与信息框，点击 `#dialogue-box` 关掉即恢复。
  - **共享地图网格游标查看器 `0FEA:5F74` / `5ED6`（三个入口同一内核）**：循环栈标记为 `'0FEA:5EF1'`（`5ED6` 内 `poll_input` 返址）与 `'0FEA:60D6'`（`0x60D3 call 0x5ED6` 返址），活动范围统一判 `0x0FEA:[0x5ed0, 0x6111)`（`inputGate.seaChartActiveNow` 与 `model.seaChartIn` 均包含它）。三个入口：① F1 航海圖（caller `'1FD9:0FBB'`）；② 海上 `'5'` 定點 `2E09:310B`（`2E09:3192 lcall`）；③ 海上 F3 `偵察` 的海图查看（`sea` 主循环 `1FD9:0384` 调 `1FD9:000C`，在 `0x0045 lcall 0FEA:5F74` → 返址 **`'1FD9:004A'`**，并打印 `0x2FE` 舰队身份提示如 `'船長，那支艦隊裝扮成%s%s，看來像是海盜。'`）。`ESC`（`0x1B` 在 `0x60DA`）或 `'0'` 退出并返回 `AX=0xFFFF`（`0x6109`）。旧版因为 `pollScene` 报外层 `scene='sea'`，`model` 裸 `scene==='sea'` 分支 `covered=true` 把查看器藏在油画海图下却没挂可操作 UI（死屏观感）；现已纳入 `seaChartIn`/`seaChartActiveNow()` 由羊皮纸 `#sea-chart-panel` 覆盖并用 `#sc-close-btn`（`closeSeaChart`）真 ESC 关闭。
  - **靠港的真正内核判定（`arrive_port_check` `0FEA:C0D9`，实测核实）**：不是「离港图标距离 ≤5」。它把船坐标 `shipX, shipY` 换算到**当前 96×96 海块瓦片地图**（`DG[0x3F4]` off / `DG[0x3F6]` seg 远指针，常规内存段 `mSeg` 上限是 `0xA000` 不是 `0x9BF`）局部格 `cCol = (shipX % 720) - 24*di`、`cRow = shipY - 24*bx`（其中 `di = clamp((shipX/24)%30 - 1, 0, 27)`、`bx = clamp((shipY/24)%45 - 1, 0, 42)`），再遍历**固定表头 `DG+0xA6E8` 的 12 对带符号字节偏移**（船周围 5×5 外圈 12 格，`DG[0xBB2E]` 只是循环里的自增工作指针，跑完停在表中间，不要拿它当表头！）查找值为 **`0x74` 或 `0x78`** 的港口栈桥瓦片。找不到就**静默返回、不弹提示、船继续按原航向巡航**。找到后经 `0xBCAA` 查港号写 `DG[0xCAE]`，检查 `0xC0AC` 准入后弹 **`在柯欽靠港…可以嗎？` 二项菜单（普通 `menu_handler` 2 项，项为 `['是','否']`）** → 选是后经 ~8s 入港绘制与窗口过渡（期间 `scene` 短暂为 `command_menu`/`?` 且 `atMenu=False`）最终落到 `scene='port'`、`townFree=True`。
  - `model.readSea` 按上述原式计算 `sea.canDockNow`，UI 只在 `canDockNow` 为真时显示绿色 `#btn-dock-port`（「可靠港 · 立即靠岸」）；`model.yesNoPrompt` 同时识别 `yes_no_prompt` 与 verified 的 `['是','否']` 二项菜单并统一走带题干的 `buildYesNoBar`（题干取字形重建 `boxLines` 并过滤状态栏固定词，`buildFacilityMenu` 内部也兜底把 yesno 转给 `buildYesNoBar`）。
  - 海上 `command_menu` / `system_menu`（F4→功能）/ `info_menu` / `fleet_menu` 在 `portIndex === 0xFF` 下都归属海场景（`model.isSeaScene` 与 `uiOverlay.isSea` 均包含），顶菜单 verified 时用油画覆盖；子画面未 verified 自动回 DOS。海上右侧菜单打开时左下罗盘面版按钮自动禁用防误触菜单键。
  - 海上的随机遭遇实质是 NPC 舰队坐标碰撞（`sea_after_step` `0FEA:B148` 扫舰队记录，进入 0x48 像素或同格且类型匹配触发 `0FEA:A2CD` `encounter`）。
- **海战与单挑要点**（整场链路真机验证脚本：`tools/dos_re/battle_test.py` 与 `remaster_e2e_test.py` 的 `sea_battle` 组；本轮 QoL 新增键盘/点格契约见 §3.8）：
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
  - **剧情事件 CG 与插图卡（C1/C2，NB3 文艺复兴油画版，2026-12-24 接线）**：
    - 原版图形格式：`GRAPH.DAT` 是 65 块大端 u32 偏移表（块头 `LE u16 width,height`）；`EVENT0..6.DAT` 是纯图形块档案（块数 = 首大端 u32 偏移 / 4，分别 `1/5/6/5/5/6/4` 共 **32 块**，全部 `192×144`，MD5 去重后 **27 张独立 CG**）。**`GRAPH.DAT` 块 `60` 是 KOEI LOGO，严禁当剧情插图映射或展示！**
    - `story_read_graphic`（`2E09:3DF1`，脚本动作 `0xCB`）临时把 `DG[0x3D8]` 切到 `C:EVENT<n>.DAT`（文件名 ASCII 数字写在 `DGROUP[0xA89]`），在 `2E09:3E1D` `lcall 0,5B5D` 调 `draw_graphic`，断点现场 `e.caller` 恒为 **`'2E09:3E22'`**（TSR 断点瞬间记录返回地址，无轮询延迟）。其余 `caller` 的 `draw_graphic` 来自 `GRAPH.DAT`。
    - **C1 全屏剧情油画**：`assets.ts` `EVENT_CG_MAP`（32 个键 `'<eventFile>:<block>'`，其中 `'0:0'` 对应 `EVENT0.DAT` 块 0）映射到 27 张 `story_ev_01..27`。`model.ts` 在 `caller === '2E09:3E22'` 时设 `storyCgKey = EVENT_CG_MAP[...] ?? null`（非 C1 块立即清空），`scene` 离开 `'story'` 与 `'?'` 时清空（`'?'` 瞬态消抖保留，避免绘图帧闪回）；`resolveBackdropKey` 在 `scene === 'story' || (scene === '?' && storyCgKey)` 且 120s TTL 内且 `backdropProbe` 通过时优先返回 `storyCgKey` 走 WebGL POM 全屏油画，否则回退原 `resolveStoryBackdrop` 关键词正则的 7 张旧 `story_*` 背景。后续遇到非 C1 的 `draw_graphic` 会当页清掉 `storyCgKey`（不粘页）。
    - **C2 对话插图卡**：`GRAPH_EVENT_CG_KEYS` 只含 `{57:'story_g_57', 58:'story_g_58', 59:'story_g_59', 61:'story_g_61', 63:'story_g_63', 64:'story_g_64'}`（无 60）。非 `'2E09:3E22'` 的 `draw_graphic` 命中这 6 块时记 `inlineCgKey`；`snapshot()` 仅在 **`boxWaiting && !menu.open` 且 60s TTL 内** 输出 `snap.inlineCgKey`，文字框一关即清空（重开其它文本框绝不复活旧卡）。`uiOverlay` 4 处对话挂载统一走 `pushDialogueWithCg`：用独立缓存 `section('inlineCgCard', cgKey, ...)`（**key 只放 `cgKey`，绝不含台词**，打字不重建 `<img>`）渲染 `#inline-cg-card`（`<img src=sceneColorUrl(cgKey)>` 即 16:9 `_color.webp`，点击调 `advanceDialogue`），只在油画覆盖且非 DOS 回退时挂载。

---

### 3.6 全场景油画覆盖、数字小键盘与菜单宏稳定性契约（2026-12-26 用户拍板「所有 DOS 页面都应该被隐藏掉」）

> 用户要求：新游戏第一次进城不得闪 DOS，港口補給本体也必须是新油画菜单而不是 DOS 表套横条，并继续扫掉其余 DOS 页。本节机制均已按反汇编与真机核实；仍以 2000ms `transition` 永不死屏安全阀兜底未知状态（任何未核实状态最多 2s 必须露原版可玩画面，绝不软锁）。

- **新游戏首次进城 `sessionSceneEnterIn` 覆盖**：一键默认名开局在标题会话后由 `main` 初次调 `scene_dispatch` 走 `game_start`（调用返址 `0FEA:76C4`）或 `quit_to_title` 回城（`0FEA:7713`）执行纯绘景 `port_scene_enter`/`sea_scene_enter`——这段无菜单无对话框的非交互绘景持续数秒且 `scene` 已报 `port` 导致 `newGame` 标志提前结束，旧版因此跌出 `newGame` 覆盖而触发 2s 阀露 DOS。`model.ts` `sessionSceneEnterIn = !saveLoad && !newGame && !listMenuActive && !numericPad && (inStack(0x0FEA,0x76C4..,40) || inStack(0x0FEA,0x7713..,40))` 且无菜单/文字框/`yesNo` 时强制 `covered=true`；叠加 `main.ts` `interactive_dos` 同原因连续 ≥200ms 才露屏、`covered` 连续 ≥500ms 才撤 DOS 的双向迟滞，实测卡特琳娜/奥托点卡到城内 `townFree`+5s 全程 `dosTicks/cssTicks/intDosTicks` 均为 0。**战后/遭遇返回海面非交互绘景 `postBattleSeaEnterIn`**（`0FEA:1181` 包装调 `encounter` 于 `0x1206` 的返址 `'0FEA:1209'` 在栈，且 `portIndex===0xFF`、无菜单/`menu_loop`/文字框/`yesNo`/列表/小键盘）同样强制 `covered=true`——`encounter` 在 `0x1175` 调 `sea_scene_enter` 绘景并 `play_music` 纯绘景约 2.9s，旧版跌进 `encounter_transition` 超 2s 触发 2000ms 阀露 DOS；并入后实测战利品整段 `dosTicks=0, maxDosRunMs=0`（其余未知 `transition` 的 2s 永不死屏阀原样保留）。
- **港 `補給` 全油画 `SupplyPanel`（取代旧「保留 DOS 补给格窗」）**：`inSupplyFnFull = inStack(0x1FD9, 0x80A1, 0x81A4, 32)` 全程 `covered=true` 输出 `snap.supply`（`SupplyPanelSnapshot`，列来自 `list_fleet_ships` `DG[0x538]` 槽号映射 `fleet_record` `0x52D4+30*slot` 与 `0x5892` 船名型录，上限/当前量原样显示内核 `record_5892+0x14` 与占用计算）。UI `buildSupplyPanel`（`#supply-panel.sp-panel`）：4 列数量格 `.sp-cell[data-cell-idx]`（列 0 水、1 食、2 資材、3 砲彈）点击调 `input.selectSupplyCell(idx)`（按活 `readMenuLoopParams()` 列步长 `P=4` 移光标到 `0xA160` 精确等于目标格再发**一次** Enter）；顶部「裝上/卸下」按钮 `#sp-mode-load`/`#sp-mode-unload` 在目标模式不同且 `mc>=8` 时调 `selectSupplyCell(mc-4)` 选中底部模式行由内核翻转 `[bp_80A1-1]` 模式字节；`supply.mode` 由 `model` 读取内核模式串绘制带（`y=40..70, x=118..198`）判断 `'卸'`/`'裝'`，不靠 TS 猜测。关闭按钮 `#sp-close-btn`（以及快速補給条上的 `#qs-exit-btn`）发真实 ESC 回港 3 项顶菜单。
  - **`SupplyPanel` 布局三视口零重叠**：`uiOverlay` 在 `snap.supply` 分支**不挂载 `#top-hud`**（面板头部自带「持有金幣」），`#quick-supply-bar.in-supply-oil` 与 `#supply-panel.sp-panel` 均用 `position: fixed` 固定上下槽位（桌面 `top:8 / top:74`；横屏 `top:4 / top:46`；竖屏 `top:4 / top:48`，补给条 `nowrap` 单行且隐藏 `.qs-label/.qs-note/.qs-sum` 避免换行变高，面板 `max-height: calc(100dvh - 余量)` 且 `.sp-body` 内部滚动），保证三视口 0 几何重叠、全在屏内。
  - 点数量格弹出的内核 `592A` 数量键盘由油画 `NumberPadDialog` 挂载在 `SupplyPanel` 之上；购买小键盘返址为 `'1FD9:7E25'`（裝上），卸下为 `'1FD9:7F2B'`（水列上限 `max` 在内核 `7EED` 取原始桶×10 值而购买为追加量，逻辑全由内核执行）。
- **数字小键盘 `592A/5597` 活帧判据与投递（三处根因已根治）**：
  - `0000:542E` 小键盘读键器开头调 `0FEA:3343`（循环 `flush_keys()` 清 BIOS 键缓冲直到无键），才进入 `poll_input_source` 等键循环——普通 85ms 点按常被第一段 flush 吞掉，旧 `tapConfirmed` 每次白等 800ms 重试导致数字与 Enter 竞态（空缓冲 Enter 返回 0）。
  - `inputGate.tapNumpadKey`（私有）：60ms 短按脉冲、间隔约 90ms 轮询 `hookHits('key_raw')`、每轮 ~150ms，一旦 `key_raw` 增长立即停发新脉冲（脉冲间 BIOS 缓冲为空使 `3343` 退出进入非清缓冲的第二段，首个脉冲内被读即成功、绝不双打字）。`numpadDigit/numpadConfirm/numpadClear/numpadZeroExit` 全部走 `tapNumpadKey` 并经 `enqueueNumpad` 串行队列。UI `NumberPadDialog` 按钮在 Promise 期间 `disabled` 防连点排队串键。
  - `Observer.readNumberPadRange()` 代码签名字节修正为 **`0x594C === 0x0E`（`push cs`）且 `0x594D === 0xE8`（`call near 5597`）**（返址 `0x5950` 前 4/前 3 字节，旧代码错查前 3/前 2 字节导致恒返回 `null`！），并允许合法的 `max === 0`（去掉 `dgMax < 1` 拒绝）。`[bp_5597]` = `bp_592A`（`> curBp`），`min` dword 在 `bp_592A-8`、`max` dword 在 `bp_592A+6` 且等于 `u32(DG[0xBAF2])`。
  - **赌场下注小键盘 `min > 0`**：下注函数 `2E09:17E3`（`0x1892 lcall 592A`）与 `2E09:01E8`（`0x02A9 lcall`）传 `AX=0xA, cdq` 即 **`min=10` 金幣最低注额**，`max` 取持币/筹码上限；`0` 会被 `592A` 拒绝循环重输。修好 `readNumberPadRange()` 后 `#np-cancel-btn`（`numpadZeroExit`）输的是真实 `min=10` 合法下注（UI 文案如实显示「輸入最小允許值 N 關閉」），不再是卡死循环。
  - `Observer.isInNumberPadLive()`（只读、零分配、走活 CPU `EBP` 链）：匹配任意 `word(a+4) === rtSeg0 && word(a+2) ∈ [0x592A, 0x5995)` 的活子帧（覆盖 `592A` 内部 `push cs; call near` 各子调用帧与 `5597` 自身帧 `[bp_5597+2]=0x5950, [bp_5597+4]=rtSeg0`，`5597` 调 `read_key/542E` 子函数时 `bp_5597` 仍在链上恒真）。`inputGate.numpadActiveNow()` 用它加 120ms 关边沿保持；`model.ts` `numericPad` 用它加 120ms 保持（替换旧线性栈扫描 `0x5597` 弹栈残影假阳性），单测 mock 无此方法时有 `typeof` 防御回退。
  - 非菜单任意键/文字推进 `advanceDialogue()`：若 `menuLoopActive()` 为真走 `tapKey(ENTER, 85)`；否则（`0FEA:3359`/`0x332D` `poll_input` 清缓冲循环、`490B` 框）发一次 150ms 干净鼠标左键 `ci.sendMouseButton(0, true)`→`sleep(150)`→`sendMouseButton(0, false)`（`flush_keys` 只清 BIOS 键盘缓冲**绝不清 `int 33h` 鼠标键状态**，而 `poll_input_source` 第一优先级就是 `mouse_input` 且 `poll_input` 把左键 `0x81` 映射为 `0x0D` Enter），节流 480ms。
- **`selectMenuItem` 在飞去重（治双击/重发宏风暴）**：`InputGate` 公有 `selectMenuItem(targetIdx, expectedCount?, preferKey?)` 包装内部 `runSelectMenuItem`，在 `inflightMenuSelect` 中按 key **`${targetIdx}|${expectedCount??''}|${preferKey??''}|${macroCancelSeq}|${hookHits('menu_open')}|${hookHits('menu_result')}`** 去重：同一仍未应答菜单（`menu_open/menu_result` TSR 计数未变、`cancelMacro()` 未发生）上的同项重复点击直接返回在跑 Promise，**绝不 `++macroToken` 取消重来**；点不同目标项或外部 `cancelMacro()`（会递增 `macroCancelSeq`）则立即正常切换新宏。这同时保护真实玩家双击与 `harbor_depart_to_sea` 等测试助手的重试点击。`harbor_depart_to_sea`（`remaster_e2e_test.py` 共享）也已去竞争：港菜单点击与 `#btn-yesno-yes` 各有独立冷却，绝不在未出按钮的打字期混发裸 Enter 与按钮宏互相抢光标；另设 8s 无 `menu_result` 且港菜单光标 0 无宏时才补一次真 Enter 的兜底。
- **酒馆「賭博」全油画（`gambleOilIn` 覆盖栈范围：大厅 `1FD9:7701..0x7802`、21 点 `2E09:085D..0x09C7`、骰子 `2E09:1BD0..0x1D2C`；背景 `gamble_hall`）**：
  - 大厅菜单 2 项 verified `['二十一點', '骰子']`；大厅 ESC（`AL=0xFF`）由内核 `1FD9:77AD` 正常退回酒馆 6 项顶菜单（`facilitySubscreen` 外的 `gambleOil` UI 分支互斥挂载 `#yesno-bar`/`#numpad-dialog`/verified `#facility-menu`/`#dialogue-box`/`#gamble-status-card`）。
  - **21 点回合菜单固定 `['發牌', '停牌']`**：机器码核实 `2E09:0695` 在 `0x0739` `lcall 0FEA:44C4`（`facility_menu_handler`）返址 **`'2E09:073E'`**，标签在 `DGROUP 0xB534='發牌'`（`AL=0` 要牌循环）、`0xB539='停牌'`（`AL=1` 结算退出）。**ESC（`0xFF`）被 `0x073E dec al; jne` 故意忽略原地重开**且重开不再走 `0x3A6E print_str` 标签批次——`model` 按精确栈返址 `'2E09:073E'`+`count===2`+`menuHandlerOnStack` 固定 pin `verified ['發牌','停牌']`；`uiOverlay` 对该菜单隐藏 `.menu-esc-btn`（不误导玩家按死 ESC），标题显示「二十一點 · 發牌 / 停牌（請選項結算）」。
  - **5 骰「不換／重擲」保留选择网格 `GridPicker`**：骰子玩法 `1BD0` → 下注函数 `17E3`（内含 3 个掷骰阶段 `0x1991/0x19D4/0x1A14` 调 `2E09:13E1` 五骰滚动函数，`0x15F8` 内还有对手议注报价 `yes_no_prompt` 消息 `0x3D9 '我覺得%d枚金幣就行。'`，其后的结果提示走 `0x179D lcall 0FEA:3359` 任意键等待由鼠标点击推进；中段约十秒骰子动画是内核计时循环自动播放，`#gamble-status-card` 如实显示「動畫與結算中」）。
    - `13E1` 先弹消息 `0x3D8 '這回定勝負嗎？'`（`0x1528 lcall yes_no_prompt` 栈返址 `'2E09:152D'`）：选**「是」**直接定胜负结算；选**「否」**进入 5 骰保留选择器 `lcall character_select`（`0x1589` → 栈返址 **`'2E09:158E'`**，或翻转调用 `0x1598 call 0x0C18` 返址 `'2E09:159B'`）。每颗骰标志为 `bp_13E1 - 0x10 + 2*i` 处 `u16`（`1` = 打印 `'不換'` 保留，`0` = 空白重擲）；Enter 翻转单颗并由 `0x159B cmp si, 0xff; jne 0x1580` 重开选择器，**ESC 才退出本轮保留选择并由内核重摇未保留骰子**（最多 3 轮）。
    - `Observer.readDiceKeepFlagsLive()` 只读活 EBP 链（找 `word(a+4)===rtSeg2E09 && word(a+2)∈{0x158E,0x159B}` 子帧，`bp_13E1 = word(a)`，校验 5 个 `u16` 值 ∈ 0..2）输出 5 个布尔保留位。`model` 在 `buildGridPickerSnapshot` 与 `diceKeepLoopIn` 下输出「第 N 顆骰 · 不換（保留）／重擲」真实标签、粘性挂载 `GridPicker` 不随重开闪卸载，`escLabel='完成選擇並重擲 [ESC]'`（`closeCharacterSelectOnce` 最多等 1.4s 活菜单循环后投递一次 `tapConfirmed(ESC)`）；`GridPicker` 新增 `escLabel`/`subtitle` 原地更新字段（DOM 节点不重建）。
  - 骰子/21 点后续结算 `yes_no_prompt` 栈返址精确值（自动化测试用栈判别，勿用有滞后的 `dialogue.lines` 文本）：21 点入场 `'2E09:0908'`（`0x3D3`）、再赌 `'2E09:0945'`（`0x3D5 '再賭一把嗎？'`）；骰子入场 `'2E09:1C12'`（`0x3E9 '你想和我玩骰子嗎？'`）、议注报价 `'2E09:1689'`（`0x3D9`）、定胜负 `'2E09:152D'`（`0x3D8`）、再赌 `'2E09:1C67'`（`0x3ED '再賭一把怎麼樣？'`）。`yes_no_prompt` 返回 `AX != 0` 是「是」（下标 0），`AX == 0` 是「否」（下标 1）；骰子 `'再賭'` 选「否」（`0x1C69 je 0x1CA2`）直达清理返回大厅。
- **海战 156 格选格与 `信 號` 旗号全油画**：
  - 海战指令 `移動(0)/攻擊(1)/作戰(4)` 等 `mc > 20` 的六边形选格（`character_select` 13×12，`mc=156`）此前被排在海战分支前面的 `complexBlocker`（含 `charSelectActive`）截胡成 `interactive_dos`（`fallbackReason='character_select'`）。现 `model.ts` `battleHexSelectIn` 豁免 `complexBlocker` 并在海战分支保持 `covered=true`，由 Three.js `battleIso` 沙盘高亮渲染 + 画布点格（`main.ts` `glCanvas` `pointerdown` → `input.stepBattleCursorTo`）+ `#battle-prompt` 内 `.btl-dir-btn` 四方向钮（`btl-dir-left/up/down/right` 发真实方向键）与 `#battle-confirm-enter`/`#battle-cancel-esc` 接管；`selectingGrid` 在进入 `mc > 20` 首帧即稳定为真，回小项菜单才清除。
  - **海战 `信 號` 3 路旗号切换油画 `GridPicker`**：内核 `信號` 处理器 `0000:B30F` 在 `0xB400 lcall character_select`（返址 **`'0000:B405'`**），固定 `AL=3, DL=3`（`P=3` 单行三列）、`BL=1`（ESC 允许）。它直接翻转当前旗舰结构 `+0xC` 标志字节（近指针偏移读自 `u16(DG[0x9BC2])`）三个位：`bit 0x08`（`'撤離'` / `'----'`）、`bit 0x04`（`'集結'` / `'分散'`）、`bit 0x01`（`'攻勢'` / `'守勢'`），每次 Enter 切换并原地重开；**ESC 由内核 `0xB40F..0xB43B` 把旗舰旗號传播给全隊僚舰并退回 8 项战斗菜单**。`model` 在 `signalToggleLoopIn` 下输出「撤退旗號／隊形旗號／戰法旗號」三行 `GridPicker`（`escLabel='完成信號設定 [ESC]'`），点格用 `selectGridCell` 真键切换、关闭走 `closeCharacterSelectOnce`。
- **海战战果 `encounter` 与市集全油画**：
  - `encounter` 的战利品/货物分配 `list_menu` 由油画 `ListPicker` 覆盖（不再刻意回 DOS）；外层货物/补给行选择器 `0xFD61`（栈返址 `'0FEA:FD64'`）为 `GridPicker`；点选后进入的 `0FEA:FA9D` 列选择器（`0xFB8C push cs; call near 4684` → 栈返址 **`'0FEA:FB8F'`**，`count` 1..9、矩形 `0xBDCC+8i` `x0=480, x1=608, y0=112+16i`）也有专用 `GridPicker` 分支（按矩形行最近聚类读 `screenGrid` 标签），选行后内核弹 `592A` 数量键盘由油画 `NumberPadDialog` 覆盖，ESC 由内核退回外层。
  - **市集 `買進` 商品 2 列网格全油画 `GridPicker`**（`1FD9:4AEA` → `0x4D2F lcall character_select` → 栈返址 **`'1FD9:4D34'`**，`P=DL=2` 两列、`BL=1` ESC 允许，标签价格严格禁止 TS 自算）：每格文字直接由 `screenGrid` 内核真实打印串（格式 `'%10s %5d'` 画出的 `'胡椒 18'` 等）按 `0xBDCC` 各格矩形中心最近行聚类（`x` 限本格不跨右邻格，2.5~4s 粘性防重绘空窗）取得，附 4s 缓存 Map `marketBuyTextCache`；`goodsType` 仅用于匹配商品图标（`Observer.readMarketBuyGoodsLive()` 只读活 EBP 找 `word(a+2)===0x4D34 && word(a+4)===rtSeg1FD9` 子帧，`bp_4AEA=word(a)`，行 `i` 槽下标 `byte(bp_4AEA-0x12+i)`，商品种类 `byte(u16(DG[0xC2CC]) + slotIdx + 0x6E)`，`0x80..0x83` 为水/糧食/資材/彈藥补给码，`<46` 映射 `GOODS_ICON_NAMES`/`goodsIconImageUrl`）。实测标签 `'胡椒 18'` 与报价 `'胡椒的價錢是18枚金幣'` 和扣金 `-18` 完全一致（**更正：`DG[0x728]` 是 46 个商品名的近指针表，指向 KOEI-TW 名称字符串，根本不是价格表**；`Observer.readMarketBuyGoodsLive()` 已删除旧伪 `price` 字段只返回 `{slotIdx, goodsType}`，单价一律读内核屏显/报价原值）。
  - `買進` 点商品后内核走 `yes_no_prompt`（`0x96` 报价框，油画 `#yesno-bar`）→ 选「是」`0x4E28 476D` 成交（选船 `list_menu` 油画 `ListPicker` + 数量键盘 `592A` 油画 `NumberPadDialog`），全程 `0` DOS。`賣出` 普通入口走 `list_menu`（栈 `0x5AC4/0x5C95`，`1FD9:5050` 调用），已由油画 `ListPicker` 覆盖；`1FD9:4F5A` 的 `character_select`（返址 `'1FD9:5029'`）另有备用 `GridPicker` 分支。空贸易舱时 `賣出` 只弹内核提示 `490B` 框（油画 `#dialogue-box` 覆盖），测试若要验证真实商品 `賣出` 需先通过油画买进一件商品（见 `market_goods_oil_test.py`）。

---

### 3.7 贸易经济机码契约、行情同步与买卖宏（2026-12-27 反汇编 + 真机核实）

> 用户拍板「全部改，全部做」。本节所有契约均经 capstone 反汇编与真机栈 dump/屏显核对。**铁律**：重制层绝不在 TS 复刻 `1FD9:46DD`（买价）或 `4EF8`（卖价）公式；价格只取内核屏显、报价字符串或 DGROUP 原值字段；账本只对玩家亲历数字做加减/均值，绝不预测未探索港或未访港物价。

- **核心 DGROUP 表（只读）**：
  - 46 商品名指针表 `DG[0x728]`（46 个近指针指 KOEI-TW 名称串，**不是价格表**）；10 类名指针表 `DG[0x78E]`（`香料/煙酒/食品/纖維/紡織品/寶石/貴金屬/礦石/奢侈品/其他`），类阈值字节表 `DG[0x784]` = `[6,10,17,21,26,31,33,36,40,46]`；`1FD9:468E` 映射 `cat` = 首个 `thr[i] > goodsId` 下标（`marketIntel.categoryOfGoodsId(g, thr)` 只做这张表查找）。官方 46 商品名即 `assets.ts` `GOODS_ICON_NAMES`，名字本身不含阿拉伯数字，可安全从屏显行尾部提数字。
  - `port_record` `DG[0x6A80 + 37*port]`（37B×100）：`+0x0E..0x17` 10 类行情字节（内核 `5412` 打印的类整数价 = `pr[cat]+50`），`+0x18` u16 名产参数，**`+0x1A` 名产商品 ID（`0xFF` 无）**，`+0x21` areaId；`areaRecord = 0x78F4 + 128*areaId`（`+0..+0x5B` 46 个 u16 区域基准价、`+0x5C` 槽价、`+0x6E` 在售槽→商品 ID 映射）。
  - **名产经济铁律（反汇编实证）**：本港卖出 `4EF8` 普通货分母 `/100`（`0x64`），若卖的是**本港名产**分母 `/200`（`0xC8` 折价一半）；产地买名产 `46DD` 分母 `/100`。即「产地贱买名产、运去非名产港卖才赚；在本港直接卖本港名产被对折」。UI「行情罗盘/行情模态 tips 页」据只读字段解释规则并展示玩家账本均价，不替内核定价。
  - 市集顶菜单远跳表 `DG[0xAED8]`：`0` 買進 `1FD9:4E49`、`1` 賣出 `1FD9:502F`、`2` 投資 `1FD9:5326`、`3` 物價 `1FD9:553F`。

- **EBP 活链段铁律与 `490B` 特殊锚定（`Observer.readMarketLive()`，只读零写入）**：
  - **远 `lcall` 压栈的返回 CS 是调用方段，不是被调函数段**：`592A`（在 `0000` 段）被 `1FD9` 的 `lcall 0,592a` 调用时，`592A` 帧的返回段是 **`rtSeg1f`**（`word(a+4)===rtSeg1f`）；`5A1B`（`0000` 段）被 `0FEA:490B` 调用的子帧返回段是 **`rtSeg0fea`**。任何读栈宏判断段时写错段都会恒 false。
  - **`490B`（`0FEA:490B..0x49F0`）没有 `push bp`**（序言 `push di; push si`），EBP 链上**没有 `490B` 自身帧**。锚定方法：沿 CPU `EBP` 链找 `5A1B` 标准 EBP 子帧（`ss===gameSs`、`word(a+4)===rtSeg0fea` 且 `word(a+2)∈{0x4994,0x49BF}`），在栈地址 `a = ss*16 + curBp` 处固定 `[a+6]` saved si、`[a+8]` saved di、**`[a+10]` = `490B` 的 caller 返回 IP、`[a+12]` = caller CS**。贸易 3 框：税则框 caller IP **`0x4E6C`**（`4E67 lcall 490B`）、贵贱客套框 caller IP **`0x4DEF`**（`4DEA lcall`，消息 `0x17/0x18/0x19`）、议价还价提示框 caller IP **`0x4A16`**（消息 `0xc`）。CPU 瞬间在 DOS/BIOS ISR 栈（`ss!==gameSs`）会返回空，故 `readMarketLive` 对这三项布尔加 **120ms `Date.now()` 掉沿保持**；自动折叠与提示文案提取另有**关键词硬门**防串框。
  - **`4AEA` 買進现场（EBP 活链）**：
    - 商品选择子帧 `word(a+4)===rtSeg1f && word(a+2)===0x4D34`（`0x4D2F lcall character_select` 返回 IP），其 `callerBp`（`word(a)`）即 **`bp4a`**；或栈上直接有 `word(a+2)===0x4E70`（`bp4a = curBp`）。局部变量：`slotIdx[i] = byte(bp4a - 0x12 + i)`（`i < count`），`goodsType = byte(u16(0xC2CC) + slotIdx + 0x6E)`（`areaRecord+0x6E` 在售商品映射）。 `readMarketBuyGoodsLive()` 在微秒级 `ss!==gameSs` 采样点会返回 `null`——`model` 对**同港（`0xCAE`）同 `count`** 的最后有效 `{slotIdx, goodsType}` 做 **3 秒墙钟（`Date.now()`）真值缓存**防 `goodsId` 闪成 `undefined`（只缓存商品 ID/槽位映射，**绝不缓存或推导价格**）；`price` 只从真实屏显 `txt` 尾部数字提取，标签未打印出来时宁可 `undefined` 也**不拿占位文案 `'商品 N'` 的序号 N 冒充价格**。
    - 报价框：`0x4E13 lcall yes_no_prompt`（内层返址 `'0FEA:48EC'`，`yes_no_prompt` 子帧 `retSeg===rtSeg1f && retOff===0x4E18` 对应 `bp4a` 活动），`quoteGoodsId = byte(bp4a - 3)`、`quoteSlotIdx = byte(bp4a - 2)`。报价消息 `0x96 '%s的價錢是%d枚金幣。\n怎麼樣？'`。**报价框 `0xA152=0` 禁用 ESC**（按 ESC 被吞原地重开菜单！）。
    - **报价三键语义（极其重要）**：报价框「是」（下标 0，`AX!=0`）→ `0x4E28` 按原价买入；**「否」（下标 1，`AX==0`）→ `0x4E23 call 4932` 进入议价砍價（不是取消！）**。重制 UI 保留原 DOM 契约：`#btn-yesno-yes` 报价时文本 `'按價買入（是）'`、`#btn-yesno-no` 文本 `'議價砍價（否）'`（仍走 `selectMenuItem(0/1, 2)`，非报价 `yes_no_prompt` 严格还原 `'是'/'否'`），另加独立 **`#btn-quote-cancel`（放棄报价）** 调 `tradeRunner.declineQuoteSafely()`。
    - **安全放棄报价（零扣款、不回标题）**：`declineQuoteSafely` = `selectMenuItem(1,2)` 进议价（等 `haggleNumpadLive`）→ `input.numpadZeroExit()` 在议价小键盘输 `0`+Enter（议价小键盘 `0x49BF lcall 592A` 返回 IP `0x49C4`，`min=0`，**`offer==0` 内核直接放弃议价退回商品网格**，金钱分文不变）→ 等 `buyGridLive` 恢复。真机实测 0.65s 完成。
  - **议价 `4932` 与还价助手**：`bp_4932` 帧 `retSeg===rtSeg1f && retOff===0x4E26`。还价提示框（`haggleCounterBoxLive`）存活期从文字提取 `/(\d+)\s*枚金幣/` 记为 `model.haggleCounterOffer`（UI 显示 `#np-hg-counter` 与 `#np-hg-95`/`#np-hg-90`/`#np-hg-ask` 快捷填入按钮，填数走 `numpadSetValue`/`numpadFillAndConfirm`，按内核 `max` 钳制）。隐藏心理底线 `DI/SI` 在 `bp_4932` 局部——**刻意不读给 UI、不挂**，还价由玩家决定或安全放弃。
  - **成交 `476D` 与 `592A` 键盤上下文**：`bp_476D` 帧 `retSeg===rtSeg1f && (retOff===0x4E38 || retOff===0x4AE4)`（`4E38` 原价买路径、`4AE4` 议价成交 `0x4AE1` call 路径）；局部 `unitPrice = u16(bp_476D - 0x10)`（实际成交单价含议价新价）、`goodsId = byte(bp_476D - 0x12)`、`shipSlot = byte(bp_476D - 0xd)`。选船 `list_menu` 返址 `'1FD9:478B'`（slot 4，`0x538` 存船槽，`%15s %5d` 型号名+剩余舱位；`45B0!=3` 时内核**静默重开列表**——`buyCart` 宏检测未开键盘自动把该船记入 `triedShipAbs` 跳过换下一艘，绝不死磕）。成交数量小键盘 `0x480F lcall 592A` 返回 IP **`0x4814`**（`min=0, max` 为当前船剩余舱位与可买量），购买成交不弹砍价。
  - **賣出 `502F` 现场**：选船 `list_menu` 返址 `'1FD9:5050'`（slot 2，`0x538` 存船槽）；选船后商品网格 `4F5A` 的 `character_select` 返址 **`'1FD9:5029'`**（`P=1, DL=1, BL=1` ESC 允许，标签 `'%10s   %5d %5d'` 画在 `x0=184, y=160+24*i`，行 `i` 对应紧凑船舱槽 `cargoSlot = u16(0x538 + 2*i)`，`bp_502F` 由子帧 `callerBp` 得并校验段回指，小键盘开着时 `cargoSlotIdx = byte(bp_502F - 3)`）；数量小键盘返回 IP **`'1FD9:50A2'`**（`max = heldQty`）。`502F` 内 ESC 层级：商品网格 ESC → 选船列表；选船列表 ESC → 市集 4 项顶菜单（宏每次只发**一次** ESC 并等它真关掉，绝不连发 ESC 跳过顶菜单）。

- **`592A` 外层范围铁律与原生 MAX / 清零键**：
  - `592A` 外层循环**严格拒绝 `[min, max]` 之外的输入并重开输入（不截断）**，`ESC` 在内层 `5597` 无分支永远退不出。因此**所有宏敲数量前必须先读 `obs.readNumberPadRange().max` 做钳制**；安全退出统一走 `input.numpadZeroExit()`（输真实 `min`，贸易键盘 `min=0` 即输 0 不改动，赌场键盘 `min=10` 输 10 合法下注——调用方必须明白 `min>0` 时不是无成本退出）。`numpadZeroExit` 与 `numpadFillAndConfirm` 进循环前先 `waitNumpadReady(2500)`（轮询，绝不用微秒级瞬时假阴性退出——曾因此 0 发键卡 9s）；`numpadDigit`/`numpadClear`/`numpadConfirm`/`numpadMaxFill`/`numpadSetValue` 等 UI 按钮方法进队后同样先 `waitNumpadReady(1500)` 再发键（防微秒 ISR/BIOS 栈切换假阴性静默丢键）。
  - **原生 MAX 与清零（无需逐位敲数字）**：BIOS `PageUp`（js-dos `Key.PAGEUP=266`）在 `translate_key` 映射为内部 **`0x3F`**，`5597` 在 `0x5686` 直接把 `max` 填入回显缓冲（**不按 Enter**，留给玩家确认）；`PageDown`（`Key.PAGEDOWN=267`）→ `0x3E` 清零缓冲。`input.numpadMaxFill()` / `numpadMaxConfirm()`（串行 `PAGEUP`+`ENTER`）供 `NumberPadDialog` 的 `#np-max-btn`、`#np-max-confirm-btn` 使用；另有 `.np-step-btn` ±1/±10 步进（`numpadAdjust`）与 `.np-context-bar`（`買進裝船 · 商品名` 或 `議價出價` / 实际成交单价 `unitPrice`）。UI Promise 期间按钮 `disabled` 防连点串键（`enqueueNumpad` 串行队列）。
  - **`NumberPadDialog` 覆盖域排除**：`numpadOverlayProbe` 在贸易宏自动处理小键盘时排除自绘键盘以免互相抢按键；手动玩时 `592A` 始终由油画 `NumberPadDialog` 覆盖。

- **物價 `553F` 与 `5412` 屏显抄表（零定价公式，全港 10 类同步）**：
  - `553F` 先把 `0..9` 写入 `u16(0x538 + 2*si)` 再调 `list_menu`（返回 IP **`'1FD9:555F'`**，slot **`DG[0xBD94]===8`**，`total = u16(0xBCD2) === 10`）。slot 8 列表画在屏幕**右侧** `x∈[520,616], y∈[240,352]`，每页 7 行共 2 页（`selectListItem(cat)` 支持自动翻页与真实方向键确认）。
  - **`5412` 画完价格表后不等按键直接返回**，`553F` 立即重开 `list_menu` 列表——**价格表与列表同时在屏上**！旧版全屏 `#list-picker` 会盖住左侧价格表导致点分类看不见价。现油画 UI 改为：**左侧 `#market-price-board` 行情板 + 右侧窄栏 `#list-picker.lp-price-mode`**（保留全部 `.lp-row`、`.sub-esc-btn` 与 `s.listPicker` 非空契约，三视口 0 重叠、0 DOS）。
  - `5412` 坐标（`set_cursor` 的 `x` 为 8px 字符列 `0..79`、`y` 为像素；`screenGrid` 项坐标 `e.x=cx*8, e.y=cy*8` 均为 8 的倍数精确对齐）：每格 `si`（类内序号 `0..countInCat-1`）`sy = 168 + 24*floor(si/2)`，`xBase = si%2===0 ? 112 : 296`；品名 `%-10s` 占 `[xBase, xBase+80)`，**店铺「賣價」= 玩家买入价**（缺货画 `'----'`）占 `[xBase+80, xBase+120)`，**店铺「買價」= 玩家賣出价**（`4EF8` 对全部 46 种恒为数字）占 `[xBase+120, xBase+176)`。`goodsId = catStart + si`（`catStart = cat===0?0:thr[cat-1]`）。
  - `model.scrapeMarketCategoryPrices(cat, minAt)` 按上述精确坐标从 `screenGrid` 重建行，返回 `{goodsId, name, buyPrice, sellPrice}`（`buyPrice` 为玩家买入价，`'----'` 或空为 `null`；`sellPrice` 为玩家卖出价）；`model.isPlausibleCategoryScrape` 要求所有行 `sellPrice` 非空且 ≥70% 品名与官方 46 名匹配（容忍 KOEI-TW 字库映射的 `蔻/踧` 同形别名）才采纳，防翻页/重绘串行脏读。
  - **`tradeRunner.syncMarketPrices()`**：从市集顶菜单进 `物價(3)`（断言进入 `list_menu` `slot===8, count===10` 且 `0x538` 映射 `0..9`），逐类 `selectListItem(cat)`，以点击前时间为 `minAt` 下界抄 `scrapeMarketCategoryPrices` 并过 `isPlausibleCategoryScrape`，显式调 `model.ingestSyncedMarketPrices` 写账本（含时间戳），最后**只发一次 ESC 退出物價列表**回市集 4 项顶菜单（绝不连发 ESC 退出市集）。真机实测全 10 类约 **52 秒**、全程 **0 DOS**、卖出参考价 46/46 全采到、本港 8 槽买入价与随后 `買進` 网格标签价 **0 偏差**（`[[2,18,18],[7,24,24],[13,14,14],[18,28,28],[20,8,8]]` 等）。
  - **一键买卖与行情账**：`tradeRunner.buyCart(items)` 在 `買進` 商品网格按 `goodsType` 找格 → `selectGridCell` → 自动关 tax/flavor 框（开启自动折叠时后台 150ms 也跑）→ 报价核 `quoteGoodsId` 选「是」→ 选船候选按 `freeCap` 排序跳过 `triedShipAbs` → 读 `max` 钳制后 `numpadFillAndConfirm(want)`，按实测金钱与持货前后差写 `results`；`sellGoodsPlan(plan)` 按 `wantByGoods.has(cid)` 区分「计划内不限量」与「不在计划内」防误卖计划外商品，外层船数直读实时 `u16(0xBCD2)`，每船等 `gridPicker.cells.length>0` 后按 `readHeldGoodsTotals` 实测减少量记成交，最后单次 ESC 退出。`TradeRunner` 自有 `runToken`（不占用 `InputGate.macroToken`，嵌套调 `selectMenuItem` 不自杀），`cancel()` 递增 `runToken`，**仅当自身 `phase==='running'` 时才调 `input.cancelMacro()`**（`SaveRunner.cancel()` 同规则）。**回调取消共享宏的铁律（2026-12-27 审计靠港失败根因）**：`input.setUserKeyCallback` 挂的回调（`autoWalk/seaPilot/quickSupply/tradeRunner/saveRunner.cancel`）会在每次物理键与 `dockAtPort` 内被触发——若空闲的 `tradeRunner.cancel()`/`saveRunner.cancel()` 也无条件调 `input.cancelMacro()`，就会把 `dockAtPort` 自己在 `++macroToken` 后发出的 F4 宏立即作废（留下 6 项 `sea_menu` 悬着、后续 3 次靠港全失败）。因此：① 任何 sibling runner 的 `cancel()` 空闲时绝不碰 `input.macroToken`；② `dockAtPort` 等宏一律**先 `this.onUserKeyFn?.()`、再 `const token = ++this.macroToken`**（先通知取消回调、后取自己代际 token）。
  - **`activeMacroTarget` pin 清理铁律（`isMenuMacroActive()` 不得粘死）**：各宏 `finally` 清理光标高亮 pin 时**只能按对象引用判 `if (this.activeMacroTarget === pin) this.activeMacroTarget = null;`**（引用相等已天然防止误清新宏的 pin），**绝不能附加 `&& this.macroToken === token`**——外部代码直接 `++macroToken`（如 `dockAtPort`）中断旧宏时旧 `finally` 会因此拒绝清理而留下孤儿 pin，使 `isMenuMacroActive()` 永久为 true、外部驱动端（审计/e2e）误以为宏仍在跑而一直空等（已于 2026-12-27 根治 4 处 `menu/list/grid` 宏 `finally`）。
  - **行情自动收割与账本**：`model.buildTradeIntelSnapshot` 在 `priceListLive`（物價表）、買進格、賣出格在场时自动收割真实屏显价格进 `TradeLedger`（`marketIntel.ts`，存 `qolStore` `kv` 键 `tradeLedgerV1:${heroIndex}:${heroName}`，2.5s 防抖）；`sampleTradeTransactionWatch` 在单商品数量变动窗口内用金钱反向变化实测真实成交单价（多商品同帧变动不归因，`投資` 不误记）。跨港对比 `readDiscoveredCrossCategory(cat)` 只比较**已发现港且账本/同步已记录过的价格**并标观测时间，缺记录如实提示先同步或到访。

### 3.8 批次 QoL 契约（风场、宏计时、存读档/备份、Backlog、海图直航、补给扩展、海战与单挑交互）

- **js-dos 虚拟时钟陷阱（铁律）**：js-dos 把浏览器 `performance.now()` 挂钩到模拟器虚拟时钟——实测一次 50ms tick 会从 206ms 瞬跳到 8097ms！因此**所有新写的计时、节流、预算、armed 确认、掉沿保持一律用 `Date.now()`**（`tradeRunner`、`saveRunner`、`dismissBoxMouseOnly`、`tapNumpadKey`、`advanceDialogue`、`model.mlBoxHold`、两步确认 armed 按钮均已用 `Date.now()`）。存量 `InputGate` 老函数未强改以免扰动已验证行为。
- **主线程 `dosboxDirect` 同步执行模型**：两段无 `await` 的连续同步 JS 之间 guest CPU **不会执行任何指令**。`input.dismissBoxMouseOnly(isStillBox, throttleMs=550)` 利用这一点，在 `ci.sendMouseButton(0,true)` 之前的**同一同步任务内**复核 `isStillBox() && !menuLoopActive()`，从而 100% 防止「检查完框还在、发鼠标前菜单刚好弹出」的异步竞态误点。它走独立 `boxMouseChain` 串行链、`Date.now()` 节流、30ms 鼠标按下松开（`flush_keys` 只清 BIOS 键盘缓冲、**绝不清 `int 33h` 鼠标键状态**）。
- **打字机 `490B` 真相与 Backlog 兜底**：`0FEA:4994` 与 `0FEA:49BF` 是**同一个打字循环里的两个轮询点**——打字中途按有效键会直接补全文字并**立刻结束本页翻走**（没有「补全后停下再按一次」阶段）。因此对话面板提示文案如实写「點擊翻頁（記錄可查）」，`advanceDialogue(fromClick=true)` 对鼠标连击最小间隔 **560ms**（脚本调用 480ms）；`DialogueHistory` 每 500ms 由 `main.ts` 喂快照，对稳定 ≥240ms 的非 yesno 文本框/`story` 原文去重记入内存 `backlog`（300 条上限），`story` 页同时自动归档进按主角持久化的**见闻录**（`journalV1:${heroIndex}`，`qolStore/kv`，3s 防抖）。UI `#backlog-modal` 支持 Backlog/见闻录双页签、全文搜索框、只看星标 checkbox、`[data-star-bl]` 星标入见闻录、`[data-star-j]` 星标切换与港名 `<mark>` 高亮（`formatJournalTextHtml` 先 HTML 转义再按最长优先港名高亮）。`#ctrl-backlog-btn` 与对话面板 `.dlg-backlog-btn`（`stopPropagation` 不翻页）打开。
- **存储架构与独立库（版本号隔离）**：`qolStore.ts` 使用独立 IndexedDB **`xiaowenz-sea2-qol`（version 1，objectStore `kv` keyPath `'key'` 与 `backups` keyPath `'id'`）**；`kernel/saves.ts` 的 `xiaowenz-sea2-kernel`（version 1）**一字不改、绝不升版本号**，杜绝版本升级竞态或误伤内核存档镜像。Node 侧静态导入 `marketIntel/dialogueHistory` 不会碰顶层 `indexedDB`。
- **快速存/读档宏（`SaveRunner`，全真实键零 RAM 写）**：默认槽 **#10**（index 9，`localStorage remaster_quick_save_slot` 记忆，`setQuickSlot` 改）。流程：先 `ensureTownStreet`（不在干净 `townFree` 时只在无对话框/yesno/list/saveLoad 情况下发 ESC 退菜单；遇框拒绝强按并明确提示玩家先处理）→ 发 `F4` 等 `menuLoopActive && count===6` → `selectMenuItem(5,6)`（`功能`）→ 等 4 项 `system_menu` 且项文本含「環境/儲存」或「環境/取出」→ `selectMenuItem(1,4)` 存档或 `(2,4)` 读档 → 等 `saveLoad.stage==='list' && ready` → `selectMenuItem(slot,10)` → 等 `stage==='confirm'` → `selectMenuItem(0,2)`。存档后等回 4 项菜单或 `townFree`、小睡 700ms、非 `nosave` 时 `syncSaves` 同步浏览器镜像，再有限 ESC（最多 4 次、只针对干净菜单）退回 `townFree`；读档若 `empty_notice` 发一次 Enter 安全退出并报「空存檔槽」失败，正常读档等 `!saveLoad && (port||sea) && hud.initialized && !sessionEnd` 后**不补 ESC**。UI 位于城镇左上 `#quick-save-bar`（`#quick-slot-select`/`#btn-quick-save`/`#btn-quick-load`/`#btn-open-save-backups`，不在打开菜单/子画面时挂载以免遮挡）。
- **文件层时光保险箱（`SaveBackups`）**：
  - **只碰文件，绝不碰 RAM**：从 `ci.fsReadFile('GAME/KOUKAI2.DAT')` 原样读取（严格校验 `328991` 字节）存 `qolStore/backups`；恢复 `restoreFileToEmulator(id)` 用 `ci.fsWriteFile('GAME/KOUKAI2.DAT', bytes)` 写回并 `fsReadFile` **逐字节相等校验**（不等则中止绝不读档），非 `nosave=1` 时顺带 `storeFile` 更新内核 `saves.ts` 镜像，随后由玩家或 `SaveRunner.quickLoadFromSlot` 通过**原版 `load_game`** 载入槽位。
  - **覆盖前自动备份**：`save_game` 钩子触发在函数**入口**（内核写盘之前，槽位选择和确认框都还没发生）——`tick()` 每 500ms 轮询 `hookHits('save_game')` 增长立即抓旧文件（12s 节流，`backupPrune(25)` 保留最新 25 份）。`?nosave=1` 默认**抑制自动持久化**（防测试写坏真实用户配置），测试专用 `?backuptest=1` 在隔离浏览器上下文显式开启；手动「立即備份」随时可抓。`parseSaveFileSlotPreviews` 离线解析 10 槽头与块内日期/金钱/港/主角预览（`+12` 港号、`0x12b5-0xca4` 主角、`0x12ae-0xca4` 金钱、`0xcaa-0xca4` 年−1501、`0xcab` 月−1、`0xcac` 日−1）。
- **模态键盘守卫唯一原则（血泪教训）**：`input.setModalKeyGuard(isOpen, onClose)` **全应用只能调用一次**！曾在 `main.ts` 被调用两次、后注册的守卫只认 `marketIntelOpen` 覆盖前者，导致 Backlog/时光备份模态开着时 ESC 直接透传进 DOS 菜单。现统一为 `main.ts` 单次调用 `isOpen = overlay.isAnyQoLModalOpen() || seaMapView.isOpen()`，关闭回调先 `seaMapView.close()` 再 `overlay.closeAnyQoLModal()`。守卫拦截物理键：在 `INPUT/TEXTAREA/SELECT` 内正常打字（ESC blur 并关闭模态），其他元素全部 `preventDefault` 不进 DOS，ESC 关闭模态；海图模态 `#sea-map-modal` 也是纯 DOM 按钮（按钮 `onclick` 正常点击）。
- **风场/风玫瑰与 `WINDCUR.DAT` 正确格式**：
  - `WINDCUR.DAT`（1350 字节）实际是 **3 块 `30×15`（各 450B）网格**：`0..449` 冬季风、`450..899` 夏季风（`3 <= u8(DG[0x533]) <= 8` 即月−1 ∈ 3..8 的 4–9 月，`0x533` 是月−1）、`900..1349` 全年洋流；每格 1 字节 `(dir<<3)|spd`。旧 `export_web_data.py` 错 reshape 成 30×45 且位段解错——现已导出 `layout:'windcur-3x30x15'`、`winterWind / summerWind / current` 各 15 行×30 列的 `[dir, spd]`，`seaRenaissanceRenderer` `sampleWind` 优先画实时 `CB1` 风（`setLiveWindSampler` + `setMonthMinus1Provider`），保留旧 `grid` 字段兜底兼容。
  - `port_name_record[i]+0x15` 位 `0x10` 是已发现港标记：海上油画渲染 `seaRenaissanceRenderer` 的 `visiblePorts` 只显示 `isDiscovered !== false` 的港（不再剧透未探索港），`model.readSea.nearbyPorts` 也只收已发现港并附 `isDiscovered: true`；`.sea-port-banner`（`#sea-port-labels` 内，`pointer-events:auto`）带 `dataset.pid`，点击调 `seaMapView.open(pid)` 查看并直航该港。
- **海图点港即航（`SeaMapView`，零 RAM 写入）**：`#sea-map-cruise-btn`（罗盘面板内）或点海面港横幅打开；`#sea-map-canvas` 离屏预绘 `worldmap_2160x1080.bin`（`2` 像素陆地色，水色底），只画 `seaPilot.getDiscoveredPorts()`（内部与 `startCruiseToPort` 双重检查 `+0x15&0x10`），画敌我 NPC 舰队点、本舰金菱与船艏箭头、当前巡航剩余航点金色虚线（`seaPilot.getRemainingWaypoints()`）与选中港预览虚线、左上实时风玫瑰（吹向 `windDir/windSpd` 与流向 `curDir/curSpd`）；右侧 `.sm-port-row[data-smpid]` 按距离排序，点击画布 42 世界单位内最近港也可选中。`#sm-sail-btn` 关闭模态并调 `seaPilot.startCruiseToPort(portId)` 真实开船；`#sm-cancel-cruise-btn` 取消当前巡航。`refresh()` 每 220ms 由 `main.ts` 调，只在签名变化时重建列表 DOM。
- **巡航天气免打扰（默认关，极窄白名单）**：`seaPilot.cruiseAutoSkipWeather` 默认 `false`（localStorage `remaster_cruise_auto_skip === '1'` 才恢复为开；UI `#sea-cruise-weather-btn` 文案 `'略過天氣框：開/關'`）。仅当巡航 `active && !userPaused && (phase==='cruising'||phase==='paused')` 且当前 `boxWaiting && !menu.open && !yesNoPrompt && scene!=='story'`、文本同时含 **`'暴風雨'` 与 `'不管用'`**（内核 `'船長，暴風雨來了。舵已經不管用了。'`）时才触发，节流 ≥1.8s 走 `dismissBoxMouseOnly` 安全关闭并记入 `skippedWeatherNotes` 显示在 `.sea-cruise-skip-note`；剧情、发现港、海战、外交报价、菜单**绝不**自动略过。巡航胶囊 `#sea-cruise-pill` 桌面固定 `top:126px; left:16px`（避开左上 `#sea-wind-chip` 与左下罗盘，实测与两者 0 几何重叠），三按钮 `white-space:nowrap` 不折行。
- **补给面板扩展（`SupplyPanel` 节点身份不变）**：外层 `section` key 恒为 `'supplyPanelFixedOuterV1'`（`all_oil`/`quick_supply` 节点身份测试要求）。`.sp-foot` 内新增 `#sp-fill-ammo`（砲彈列 3）与 `#sp-fill-lumber`（資材列 2）按钮（`裝上` 模式且非快速补给运行时可用；跟随 `#quick-supply-bar` 的 `全艦隊/僅旗艦` 范围 `qsScopeFromOverlay()`）与 `.sp-balance-line`（`dataset.spBalance` → DOM 属性是 `data-sp-balance`，查询必须用 **`[data-sp-balance]` 或 `.sp-balance-line`**，用 `[data-spBalance]` 会永远查不到导致空白！）显示資材/砲彈合计、最低耐久与 `<5` 桶缺水/缺糧警報（低水粮格加 `.sp-low-supply` 琥珀高亮）。
  - `quickSupply.runSupplyColumn(kind, scope='all', pct=100)`：只走「裝上」页，列 `colIdx = ammo?3:2`，每格调 `moveGridCursor` 精确移光标并复核 `cursorLive()===cell` 才发 Enter；**安全硬护栏**：机器码核实 `1FD9:7CF3` 内 **4 列购买共用唯一 `7E20 lcall 0,592A`**（返回 IP `0x7E25`、返回段 `1FD9`；`col` 局部 `[bp-0x16]` 分支 `0`→水 `7E3F` 免費、`1`→食 `7E49`、`2`→資材 `7E54 add [si+4]`、`3`→砲彈 `7E5C add [si+6]`，食/資/彈都走 `7E62` 扣金；`1`/`2`/`3` 共享 `7DD0` 舱位与金钱上限钳制），卸下 `7E86` 在 `7F26 lcall` 返址 `'1FD9:7F2B'`。若栈上不是 `0x1FD9:0x7E25` 购买小键盘，**立即 `numpadZeroExit()` 输最小值安全退出并 `safety_abort`**，绝不输数量。购买输入用 `numpadFillAndConfirm(finalQty)`（`finalQty` 按 `readNumberPadRange().max` 钳制）；水食主路径 `execCellInput` 与安全退出 `typeZeroAndExitNumpad` 本轮也已从旧 `tapConfirmed` 全部改为 `numpadFillAndConfirm` / `numpadZeroExit`（根治数字重发三连与空缓冲误交 0）。

- **海战交互契约（全部只读状态 + 真实键）**：
  - **`menu_loop` 的 `P=13` 六边形方向跳表（机器码核实，`0x3F69 je` 跳 `cs:[0x3F86]` 30 项表，覆盖内部键 `0x1C..0x39`）**：`menu_loop` 入口把上次键存 `[bp-1]`，初始 `0xA15A = 0xA160`。对 `mc=156, P=13, h=DL=1`（海战 13×12 选格窗）：
    - `RIGHT`（内部 `0x1C` → `0x3FC2`）：若 `(c+1)%13===0` 或 `c+1 >= mc` 则 **`c -= 12`（同行回绕到最左列）**，否则 `c += 1`。
    - `LEFT`（内部 `0x1D` → `0x3FF2`）：若 `c%13===0` 则 **`c += 12`（同行回绕到最右列）**，否则 `c -= 1`（`c-n+1==0` 特判在 `mc=156` 永不触发）。
    - `UP`（内部 `0x1E` → `0x401E`）：若 `c < 13`（窗顶行）则 **`c += (mc-13)`（绕到窗底行）**，否则 `c -= 13`。
    - `DOWN`（内部 `0x1F` → `0x402F`）：若 `c + 13 >= mc`（窗底行）则 **`c -= (mc-13)`（绕到窗顶行）**，否则 `c += 13`。
    - 数字键内部码 `0x34/0x38`（`'4'/'8'`）等同 `LEFT/UP`，`0x36/0x32`（`'6'/'2'`）等同 `RIGHT/DOWN`；六向斜向键 `0x31('1')→0x404E`、`0x37('7')→0x41A0`、`0x33('3')→0x40EE`、`0x39('9')→0x4230` **读取 `u8(0x9BEF)`（窗左列 `windowCol`）的奇偶**算六边形偏移。因为方向键在边界会回绕，`stepBattleCursorTo` **绝不在未对齐时用回绕方向硬冲边界**。
  - **`input.stepBattleCursorTo(targetCol, targetRow, getBattle, pressEnter=false)`**：最多 64 步，每步实时读 `u8(0x9BEF)/u8(0x9BF0)` 窗口原点与 `u16(0xA160)` 窗内线性游标，算 `wantIdx`（目标在窗内为精确线性下标，窗外钳到窗边缘 `0..12 / 0..11`），只用**非回绕**方向（`ccx<tcx` RIGHT、`ccx>tcx` LEFT、`ccy<tcy` DOWN、`ccy>tcy` UP，保证绝不触发上述边界回绕！）向 `wantIdx` 靠；发键用 `tapKeyUntil` 轮询 `0xA160` 或窗口原点真实变化（200ms 上限）+ 32ms 间隔，卡步有界重试（≥8 次卡死返回 `false` 放弃，绝不乱走）。**到位硬条件：`curIdx===wantIdx && (windowCol + curIdx%13)===targetCol && (windowRow + floor(curIdx/13))===targetRow`**（直接由实时 RAM 算绝对棋盘格，不依赖快照延迟；窗外目标未滚进窗前绝不假报到位）。`pressEnter=false` 时到位即返回 `true` **绝不按 Enter**，且仅在 `menuLoopActive` 时按一次 Enter。真机实测 `(26,8)→(29,9)` 精确到位且 `menu_result` 增量 0。
  - **两段确认与真实画布点格**：`overlay.battlePendingHex` 驱动 `#battle-target-preview`（`.btp-text` 显示 `(col,row)` + 格类型「砲擊格（耗1發砲彈）/接舷格（挑戰決鬥）/移動路徑格」 + 若有舰显示敌我/旗舰与耐久/弹数），内嵌 `#battle-confirm-target`（清 pending 并 `tapKey(ENTER,80)` 单次）与 `#battle-preview-clear`（「換格」，只清 pending **绝不按 Enter**）。画布 `#scene-gl` `pointerdown`（1280×720 逻辑坐标换算）调 `battleIso.pickHexAt(cx,cy)`：第一下点新格 → 置 `battlePendingHex` 并 `stepBattleCursorTo(..., false)` 只移动高亮不发 Enter；**第二下点同一个已 pending 的格** → 清 pending 并发一次 `tapKey(ENTER,80)` 确认。`battleIso.screenPosOfHex(col,row)` 为 `pickHexAt` 中心投影的只读反算（测试用 `__REMASTER__.projectBattleHex` 算真实屏幕点做鼠标点击验证）。原 `.btl-dir-btn` 四方向钮与 `#battle-cancel-esc` 保留可用。
  - **海战 HUD / Tab 守卫 / `攻擊` 空靶提示**：`isDrawerAllowed` 排除 `battle`（海战按 Tab 不开抽屉也不吞键到死）；`buildBattleHud` 固定 key 用 `updateBattleHudLive` 原地更新 `#battle-turn-chip`（如 `'我方指令'`）与 `#battle-active-ship-stats`（`'當前艦 耐久96% · 砲彈30 · 水手50'`——舰结构读 `0x16` 字节：`dataPtr=u16(+2)` 处 `u16(+0)` 水手、`srBuf[2]` 当前耐久百分比、`u16(r,0x0E)` 炮弹、`r[0x15]` 射程；`BattleShip` 新增 `durability/ammo/range` 字段），保留原 `'我方艦隊 X 艦 · 水手 Y'` 文案。点击菜单项文本含 `'攻擊'` 时记 `lastBattleAttackAt`；`updateBattlePromptLive` 在 `!selectingGrid && menu.open && !yesNoPrompt && !boxWaiting` 且 `dtAtk ∈ (1100,8000)ms` 时在 `#btl-attack-hint` 显示射程/朝向/相邻接舷/砲彈提示（解释 `AC7D` 找不到 `0x41/0x42` 格静默弹回菜单）；选格期间恒为空（无误报）。
- **单挑交互契约**：
  - 量规本质：`DG[0x9C2A]` 是 `0..200` 初值 100 的**单一共用拉锯量规**（`playerHp + enemyHp === 200`），不是两条独立血条——因此绝不做「克制倍率」假推算，UI 加 `.duel-tug-bar` 与 `.duel-tug-marker`（位置 `left: calc(playerHp/200*100% - 4px)`）与玩家向文案「決鬥優勢拉鋸 · 刻度越靠右代表我方越佔上風」。武器/护甲图标与 `.duel-hp-num`、立绘类名全部保留。
  - 敌方防守姿势映射修正：`duel.enemyMove === 2` → `'duel_e_dodge'`（闪躲），否则 → `'duel_e_parry'`（化解）。
  - **真实 `1/2/3` 物理快捷键**：`main.ts` 调 `input.setDuelMoveProbe` 仅在 `scene==='duel' && menu.open && menu.verified && menu.count===3 && menu.kind!=='yesno'` 时为真；`inputGate` 键盘 `handle` 中（位于模态守卫之后、普通键码映射之前）若 `duelMoveProbeFn()` 为真且 `e.key ∈ {'1','2','3'}`：**`preventDefault()` 并对 keydown/keyup 都不调 `sendKeyEvent`**（绝不漏进 DOS），keydown 时调 `selectMenuItem(Number(e.key)-1, 3)`。`.duel-move-card` `title` 明示「點擊卡片或按鍵盤數字 N 出招」，`#duel-log .duel-log-hint` 显示「點擊推進 · 鍵盤 1/2/3 直接選招」。真机实测物理按 `'1'/'2'/'3'` 三键各精确推进一次 `menu_result`。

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
│   │   ├── observe.ts                   # 观测桥：TSR int D1 断点、常规内存直接读写、24KiB 栈扫描、海陆场景修正、draw_graphic 像素坐标/eventFile、窄白名单 writeTownPositionBlock
│   │   └── saves.ts                     # KOUKAI2.DAT / USERNAME.DAT ↔ IndexedDB 原样镜像
│   ├── remaster/                        # ★ 重制表现层（只做显示和发真实按键，零规则、零 RAM 写入）
│   │   ├── main.ts                      # 入口编排：自动过片头/密码、预热资产、主循环、2s 零死屏保险阀、__REMASTER__ 调试接口
│   │   ├── model.ts                     # GameModel 快照：菜单捕获与 verified、覆盖/回退决策、海/城/战/单挑/单挑道具图标 URL/D1 发现物索引/E1 sessionEnd 结局锁存（全读 DGROUP/邮箱/CPU 段，零写入）
│   │   ├── uiOverlay.ts                 # DOM 覆盖 UI：标题/新游戏选将/存读档账本/城镇(122 热点表)/海/菜单/剧情对话与 C2/D1 插图卡/E1 结局油画剧场/海战/单挑/是与否（section 缓存 + 原地更新状态防点击丢失）
│   │   ├── inputGate.ts                 # 物理键闸门、Tab 抽屉守卫、tapKey、key_raw 确认宏 selectMenuItem / dockAtPort(F4) / finishNameGridWithDefault / startNewGameDirect 一键默认名开局
│   │   ├── tradeRunner.ts               # 贸易宏：10类物價同步、一键购物车批量买、跨船按商品计划卖、买/卖切换、安全放棄报价、议价助手与税则客套自动折叠（全真实键）
│   │   ├── marketIntel.ts               # 10类阈值表、官方商品名/图标映射、TradeLedger 航贸账本（仅玩家亲历成交价/均价加减，2.5s防抖入 qolStore，绝不写 46DD/4EF8 公式）
│   │   ├── saveRunner.ts                # 一键快速存/读档宏（F4→功能→系統→儲存/取出→选槽→是，全真实键；默认槽 #10 记忆）
│   │   ├── saveBackups.ts               # 文件层时光保险箱：KOUKAI2.DAT 原字节 IndexedDB 快照、save_game 入口覆盖前自动备份、fsWriteFile 写回+逐字节校验
│   │   ├── qolStore.ts                  # 独立 IndexedDB 'xiaowenz-sea2-qol'(v1, stores kv/backups)，与内核 'xiaowenz-sea2-kernel'(v1) 完全隔离
│   │   ├── dialogueHistory.ts           # 会话 Backlog（300条去重）与按主角持久化见闻录（IndexedDB，自动归档剧情原话+星标+港名高亮纯函数）
│   │   ├── seaMapView.ts                # 羊皮纸海图点港即航模态（仅已发现港，路线预览/敌我舰队点/风玫瑰，点 #sm-sail-btn 走真实 seaPilot）
│   │   ├── seaPilot.ts                  # 海路直航（路线 A）：仅已发现港（+0x15&0x10）、主海洋连通域 A* 航点（worldmap 1:1 数据）、真实罗盘航向键巡航、F4靠港自动靠岸、战斗/剧情自动暂停
│   │   ├── autoWalk.ts                  # 城镇点选目的地控制器：默认 instantTo（只写 8 字节坐标块到门旁可行走非门格 + 1 次真实方向键踩门，剧情/打烊/菜单即停交玩家）；观测未就绪回退 walkToClassic 真实键 BFS
│   │   ├── sceneRenderer.ts             # Three.js 198 组油画 POM（按需懒加载 + LRU 缓存，启动只预载 3 组） Depth-2.5D 场景（12 步视差遮蔽 + 法线光照 + 粒子，LRU 缓存 ≤14）
│   │   ├── seaRenaissanceRenderer.ts    # 全球 SDF 平滑海岸线油画海洋（worldmap_2160x1080.bin + windcur.json + 实时舰队/港口精灵）
│   │   ├── battleIsoRenderer.ts         # 六边形海战沙盘（严格用 DG+0x9C06 奇偶列六方向拓扑 + BFS 高亮格/路径）
│   │   ├── duelRenderer.ts              # 甲板单挑精灵渲染（叠加在 duel_deck 2.5D 背景上）
│   │   ├── touchPad.ts                  # 黄铜虚拟手柄（DOS 回退画面自动弹出，点按等价真实键）
│   │   ├── assets.ts                    # 所有美术资产路径、198 个 OIL_CATALOG（122 town + 76 scene）、EVENT_CG_MAP(32)、GRAPH_EVENT_CG_KEYS(10 键无 60)、100 港全专属 TOWN_CITY_OVERRIDES、GENERATED_SHIP_CARD_TYPES(0..24)、itemIconImageUrl(0..42)、DISCOVERY_ITEMS(100 条 COLONY 官方名/图号/描述)+discoveryImageUrl、END_THEATER_SLIDES(18)
│   │   ├── remaster.css                 # 1280×720 缩放舞台与移动端布局、面板防重叠覆盖样式
│   │   └── index.html                   # /remaster/ 入口页
│   ├── scripts/build_pages.mjs          # Cloudflare Pages 构建脚本（生成跳 ./remaster/ 的 dist/index.html 与 _headers）
│   └── public/
│       ├── dos-game/                    # 原版 DOS 文件只读镜像（stage_game.py 生成，含 KOUKAI2.COM / MAIN.EXE / EVENT*.DAT 等）
│       ├── dos-tools/UW2TRACE.COM       # 观测 TSR（源码 tools/dos_re/tsr/uw2trace.asm）
│       ├── dos-tools/endipc.com         # int 0x65 邮箱兼容 TSR（274B，源码 tools/dos_re/tsr/endipc.asm，tsr/build.sh 一并构建）
│       ├── emulators/                   # js-dos wdosbox WASM 包
│       ├── kernel-assets/               # gen_hooks.py 生成的 hooks.json / koei_tw.json / state_fields.json / scenes.json / menus.json
│       ├── fonts/                       # 界面字体
│       ├── data/                        # portmaps.bin(101×96×96) / windcur.json(windcur-3x30x15：冬风/夏风4–9月/洋流三块15×30) / worldmap_2160x1080.bin
│       └── assets/renaissance/          # 共 1063 个 WebP（0 个 PNG；含 S1 25 船卡、136 图标、16 张 keeper 卡与 199 组 POM）
│           ├── scenes/                  # 77 幅 × {_color, _depth, _normal} = 231：原 76 幅 + gamble_hall 酒馆赌局全屏油画背景（OIL_CATALOG 199 键）
│           ├── towns/                   # 122 幅 × 3 通道 = 366：原 46 幅 + C4 76 座普通港专属全景（R1 已同名替换 city_malacca / city_athens）
│           ├── portraits/               # 177 张：128 张 kao 立绘 + 24 张主角表情 + 25 张 S1 透明油画船卡（shipcard_00..24.webp）
│           ├── sea/                     # 36 个透明精灵：7 文化区小港、玩家/敌舰 5 方向精灵、16 船级 hull、3 个炮战特效
│           ├── duel/                    # 16 个透明姿势：玩家 8 + 敌方 8（idle/slash/thrust/heavy/parry/dodge/hit/down 双方各一套）
│           ├── discovery/               # 85 张 640×640 发现物方形油画卡（discovery_00..84.webp；COLONY 100 项引用其中 84 个图号）
│           ├── icons/                   # 136 张透明图标：I1 道具 43（item_icon_00..42）+ 商品 46（goods_icon_00..45）+ 补给/金币/货箱 6 + 船首像 17（figurehead_01..17）+ 技能能力 12（skill_icon_00..11）+ 门小图标 12（door_icon_00..11）
│           └── keepers/                 # 16 张 640×640 设施掌柜/接待人物方形油画卡（keeper_00..15.webp，对应 GRAPH 块 6..21 槽位）
├── tools/
│   ├── dos_re/                          # 逆向、观测与真机测试（详见第 5 节）
│   ├── dos_extract/                     # DOS 资产解码：extract_preview.py、koei_tw_codec.py、export_web_data.py、export_exact_worldmap.py、export_dos_full.py
│   ├── pixel_prep/                      # prepare_renaissance_assets.py（基础后处理）、process_nb3_batches.py（批处理后处理驱动）、optimize_renaissance_webp.py（PNG→WebP）、process_nb3_art_gaps.py（C1/C2 剧情 CG 与可选 O1 后处理）与 nb3_refs/（catalog.json、参考 PNG、shipcards_optional_catalog.json）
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
   - **八向罗盘离散角射线验水转向（解决 A* 中心线不撞陆但 45° 量化后顶死沙嘴）**：原版 `sea_turn` 只接受 8 个离散航向，若下一航点方位角为 76° 会被量化成正东 90° 并撞上 2 像素外的沙嘴。`seaPilot` 在发罗盘键前用 `chooseWaterClearHeading` + `rayClearWorld` 沿各候选八向单位向量在 `worldmap` 逐像素检查前方射线（近看 8~18 单位，无则退半长/4 单位），按与目标航向角差最小顺序挑第一个全水的航向发送（沙嘴旁会自动选东北绕行而非硬顶正东；统一用 `lookahead = min(8, max(4, wpDist))` 的近程船艏视距，既绕开 2~5 单位内的沙嘴又绝不误拒栈桥进港航道）；**统一使用近程 ≤8 单位船艏视距**（`lookahead = min(8, max(4, wpDist))`，近港段同样适用，避免长射线把还有 8 单位清水余地的栈桥进港航道误拒），卡死看门狗用 10 单位短视距做逃生转舵并标记 `replanNeeded`（距目标港 ≤120 且连续卡死时才轮换港锚点候选）。**无位移防呆与「转离当前船艏」原则（`pickTurnAwayHeading`）**：发转向键前用「实际世界坐标位移」追踪进展（移动 ≥1.5 单位刷新 `lastMoveAt`）；巡航中若超过 **1.6s 完全无位移**，即使算出的 `steerHeading` 恰好等于当前船艏 `rawHeading`（`steerHeading !== currentHeading` 判据会因此沉默）也强制通过 `pickTurnAwayHeading` 选一个 `!== currentHeading` 的清水航向发键（发送间隔仍受 `>=950ms` 保护；正常有位移时完全不干预现有转向逻辑，保风帆加速）。
   - **转向射线必须同时过「内核实时本地 96×96 图 `<0x34` 真判定」与 `worldmap`（2026-12-26 根治栈桥落点死锁）**：`worldmap_2160x1080.bin` 对 `<0x10` 角掩码与 `0x10/0x12` 港块做近似展开，会把栈桥边沿对角线标成浅滩水 `1`，而内核 `2E09:32CC` 实际判的是实时本地图 `map[row*96+col]` 的 **`2×2` 四格全部 `< 0x34`**（`col = ((floor(x)%720)+720)%720 - bda6`、`row = floor(y) - bdaa`，`bda6=u16(0xBDA6)`、`bdaa=u16(0xBDAA)`；栈桥木板 `0x74/0x75`=116/117、海岸 `0x41`=65 均 `≥0x34` 阻挡）。旧 `seaPilot` 只看 `worldmap` 导致柯欽出航落点 **`(630,562)`**（栈桥正旁：内核真判 `N/NE/E/SE` 四个方向连 4 单位都不过、只有 `S/SW/W/NW` 通水）误判 `SE(h=3)` 通水——`steerHeading=3` 恰等于 `rawH=3` 使主循环 `steerHeading !== currentHeading` 永不发键、卡死看门狗也重复返回 `3`，船在 `phase=cruising`、`f1005=0`、`bdac=2` 下 `moved=0` 死锁 18s+。现 `seaPilot.headingRayClear` 要求 `rayClearWorld && kernelRayClear` 双过（`getKernelLocalMap()` 180ms 只读缓存 `obs.readPhys` 读 `DG[0x3F4]` 96×96 图与 `0xBDA6` 偏移，零写入；超出本地窗口采样点回退 `worldmap` 点判），`chooseWaterClearHeading` 与卡死看门狗 `escH` 统一走它：在 `(630,562)` 会立即选出 `h=4 (S)` 向南驶出栈桥湾再折向东，实测 `sea_cruise_test` 5.2s 已驶出至 `(677,591)`、`49.7s` 自动抵港麻六甲（`arrived_port=86`、`all_pass=True`）。
   - **纯无名帧 `scene='?'` 消抖 0.9s**：船刮擦海岸等约 0.2s 的未命名代码帧（`scene='?'` 且栈上无菜单/无 `atMenu`/无 `boxWaiting`/无 `listWaiting`）不再立刻翻 `paused` 并重跑 A* 造成暂停/续驶振荡；超过 0.9s 才按场景暂停。**战斗、遭遇、剧情、对话/提示框、任何菜单仍然当帧立即暂停**。
   - **靠港前状态与出航助手**：`seaPilot` 的 `doDockSequence` 与 `remaster_e2e_test.py` 模块级共享助手 `harbor_depart_to_sea`（`sea_cruise_test.py` 也复用同一实现）负责稳健进出港——点「出航」后港菜单 1 项「補給」不走本助手；港「出航」在 `1FD9:7A72` 画舰队水食表并在 `1FD9:7C6E` 弹 `yes_no_prompt`（`能航行N天，出發嗎？`；若 `days==0` 走 `0x7C18` 只弹提示框拒出），此时 `model` `departOilIn`（`1FD9:[0x7A72,0x7CF3)` 整个 `depart_confirm` 范围，覆盖到 `sea_scene_enter` 期间）使其保持油画覆盖（`yes_no_prompt` 挂油画 `#yesno-bar`，文字框挂 `#dialogue-box`，过渡挂 `#depart-oil-card`）。共享助手 `harbor_depart_to_sea`（`remaster_e2e_test.py`）已去竞争：港菜单点「出航」与 `#btn-yesno-yes` 各自独立冷却、绝不混发裸 Enter 与按钮宏互抢，并设 8s 无 `menu_result` 且光标 0 无宏时补一次真 Enter 的兜底。注意出航助手前若前序测试把船水手调成 0 人，内核 `depart_confirm` 会正确弹 `0x39 '這樣可走不了。'` 拒出，测试需先用真实读档恢复干净舰队。另有 `seaPilot` 补注：`quickSupply` 的 `run` 完成（`phase='done'`）后按「返回港菜單 [ESC]」一键回港 3 项顶菜单。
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
   - **懒预载**：启动只并行 `renderer.preload()`（title/lisbon/harbor 3 组首屏必需）；`seaRen/autoWalk/battleIso/duelRen` 在揭幕后再延迟 2s 起每 350ms 逐个后台预载，`seaPilot.preload` 仍在进海时懒触发；非海/非战的油画场景切换新 `backdropKey` 时 `main.ts` 调 `renderer.prefetch([key])` 提前拉取目标 bundle（`sceneRenderer` 未加载完前仍先画 `lastReadyKey`，不黑屏）。

9. **事件 CG 背景、插图卡与船卡配图（2026-12-25 S1 入库后现行事实）**：
   - **C1 覆盖范围**：只覆盖 `EVENT_CG_MAP` 命中的 32 个 `EVENT0..6.DAT` 源块（→ 27 张 `story_ev_*`）。原版 `GRAPH.DAT` 其余未被映射的图块或非 `story`/`'?'` 场景下的 `draw_graphic` 不会得到专属新油画：非 C1 块会清空 `storyCgKey` 并回退原 7 张关键词正则 `story_*` 背景或原回退策略。六位主角中后期所有含 `0xCB` 的分支未逐条人工打通（内核照常执行，画面保底不露死屏）。
   - **C2 覆盖范围**：映射 `GRAPH.DAT` **10 块** `53/54/55/56`（G1 补漏 4 张灾害/事件 CG，`story_g_53..56`）+ `57/58/59/61/63/64`（共 10 键，**排除 `60` KOEI LOGO**），只在**文字框 `boxWaiting` 且无菜单**时作为右侧插图卡 `#inline-cg-card` 显示（16:9 `_color.webp`，独立 `section('inlineCgCard', cgKey)` key 不含台词）。`event_cg_live_test.py` 单测已同步为 10 键生命周期断言（共 42 项通过）。
   - **Tab 抽屉船卡（S1 25 张已生成并接线）**：Tab 信息抽屉「艦隊」卡 `<img class="fleet-ship-thumb" src="${shipCardImageUrl(s.shipType)}">` 默认使用 **`GENERATED_SHIP_CARD_TYPES = [0..24]`** 对应的 `portraits/shipcard_XX.webp`（透明 RGBA 油画船卡，`object-fit: contain` + 柔和暗绒底衬）；`s.shipType` 来自 `readShipType` 读船名型录记录 `+0x0F` 的真实船型 `0..24`（同船型的两艘船显示同一船卡属正常）。旧 16 种海精灵仅作兜底分支。
   - **调试/测试专用接口（生产逻辑不主动调用）**：`__REMASTER__.cancelNewGameMacro()`（调 `input.cancelMacro()` 停一键开局宏，不发 DOS 键、不写内存）与 `__REMASTER__.ingestTestEvents(events)`（直接把测试事件数组交给 `model.ingest`，**纯 JS 事件注入，零 guest RAM 写入、零 DOS 按键**；测试脚本用它时必须登记在报告 `testEventBusInjections` 或 `injected` 中）。

10. **全量 253 项 NB3 素材 M2 接线契约（2026-12-25 已落地，覆盖 S1/C4/D1/I1/E1/G1/R1 与全部量图待办）**：
    - **美术目录与 I1 道具图标**：当前 `OIL_CATALOG` **199** 个 POM 三通道键（122 城镇 + 77 场景，含新增 `gamble_hall`），当前目录共 **1063 个 WebP、0 个 PNG**（其中首批 253 项接线时为 198 键 / 951 WebP，453 个目录内文件曾被 `nb3_all_wiring_test.py` 验证通过；本轮新增 112 个 WebP 已由 `subui_oil_live_test.py` 全量 HTTP 200 `image/webp` + `Image.decode` 验证通过）（比接线前净增 447 个新文件 + 6 个 R1 同名覆盖文件 = 453 个目录内文件被 `nb3_all_wiring_test.py` 全量 HTTP 200 + `image/webp` + 非空验证通过）。`itemIconImageUrl(iconCat)` 映射 `icons/item_icon_XX.webp`（`iconCat` 读 `DG[0x8248 + itemId*20 + 15]`，**已与 `MAIN.EXE` 内嵌 20B 步长道具表全部 100 件道具核对 0 误差**）。`readDuel` 从装备槽 `DG[0xA01E + slot*7]`（`[0]` 武器、`[1]` 防具，有效道具 `0..99`）另输出 `DuelSnapshot.playerWeaponIcon / playerArmorIcon / enemyWeaponIcon / enemyArmorIcon` 4 个 URL，UI `buildDuelHud` 用 `.duel-gear-item` 渲染 `<img class="duel-gear-icon">`（24px 图标+名称并排，icon 为 null 时优雅退化为纯文字），4 个 URL 计入 `duelHud` section key。
    - **D1 发现物油画卡（`#discovery-card`）**：
      - 触发条件（机器码核实）：`waitState.boxWaiting && !menu.open` 且栈中存在返回地址 **`'2E09:680C'`**（`2E09:6710` 内 `0x6807 lcall sub_0FEA_490B` 的唯一一处文本框返回点）且 `discIndex = DG[0x8246]`（字节，`0..99` 有效，`0xFF` 无效不显示）——`snapshot().discoveryIndex` 非空并**强制 `covered=true, fallbackKind='none', fallbackReason=''`**。原版 `2E09:6710` 同时负责画像素发现物图（`0x7D4C`）和打印说明，卡片覆盖时只显示我们的油画卡。
      - 文案与配图来自 `assets.ts` **`DISCOVERY_ITEMS`**（100 条元组 `[官方中文名, imageS图号, 官方中文描述]`，直接从 `COLONY.DAT`（100 条 × 177B，名在 `0..13` NUL 结尾、描述 `16..176`、图号 `+15`）离线解码预置成常量，**运行时零 fetch 零延迟**；`discoveryImageUrl` 按 `imageS` 两位补零拼 `discovery/discovery_XX.webp`）。100 个发现物引用其中 **84 个**不同图号（`0..84` 中图号 `12` 不被任何 `COLONY` 行引用，`discovery_12.webp` 为预生成备用图；85 个文件本身全部 HTTP+decode 验证通过）。
      - DOM：`pushDialogueWithCg` 优先渲染 `#discovery-card`（有 D1 卡时不重复挂 C2 卡），独立缓存 `section('discoveryCard', 'disc|'+idx)`（**key 只放 discIndex**），方形油画 `<img class="discovery-card-img">` + 官方名 caption（完整描述放 `title` 悬浮提示），点击调 `advanceDialogue`。
      - **文本框阅读态面板隔离（修截图叠字）**：`uiOverlay` 城镇分支的侧栏/图钉/生态卡/小地图挂载条件从 `!menuOverlayActive` 收紧为 `sidePanelsActive = !menuOverlayActive && !snap.waitState.boxWaiting`——**城镇 `boxWaiting` 纯文本对话框期间不挂载 `#town-cmd-rail`、`#town-eco-card` 和图钉**（其中 `#town-minimap-wrap` 左下模拟小地图自 2026-12-26 起按用户拍板**常驻隐藏不再挂载**，见 §5 第 14 条），玩家关掉文本框回 `townFree` 后由缓存 section 干净恢复。海上分支在 `boxWaiting` 时也暂缓挂载罗盘按钮（`updateSeaCompassLive` 对无节点有空值保护）。关闭框后模型端 `!boxWaiting` 当帧即清 `inlineCgKey`。
    - **E1 结局/退出全屏油画剧场（`sessionEnd` + `#ending-theater`）**：
      - `ModelSnapshot.sessionEnd: SessionEndSnapshot | null`（字段 `kind: 'victory'|'gameover'|'quit'`、`heroIndex`、`heroName`、`localE`、`rank`、`seq`、`slideIndex`、`backdropKey`）。非空时 `snapshot()` **在顶部提前返回精简快照**：`scene: 'session_end'`、`covered: true`、`fallbackKind: 'none'`、`sea/town/battle/duel/saveLoad/newGame/menu/open/dialogue` 全部置空（彻底屏蔽 `complexBlocker`/`menu` 覆盖分支把结局页拉回 DOS）。
      - `main.ts` 行为：`snap.sessionEnd` 出现时立即一次性取消 `autoWalk`/`seaPilot`/`quickSupply`/`input.cancelMacro` 并 `renderer.prefetch(全部 18 幅 E1)`；强制 `dosOverlayVisible = false`（跳过 DOS 进出迟滞与 2s 保险阀，永不露 DOS）；WebGL 直接用 `sceneRenderer` POM 画 `sessionEnd.backdropKey`（`end_cg_*`，切新图未加载完时按 `sceneRenderer` 契约画 `lastReadyKey` 不黑屏）。`input.setBootingProbe` 扩展为 `() => !bootCompleted || model.isSessionEndActive()`，**结局剧场期间所有物理键盘按键被 `preventDefault` 拦截、不会漏进 DOS `C:\>` 提示符**；`isDrawerAllowed` 对 `sessionEnd` 返回 false（Tab 抽屉自动关闭）。
      - UI `#ending-theater`：`section('endingTheater', 'ending|' + kind)`（**key 只放 `kind`**，切幻灯片/自动播放开关绝不重建按钮 DOM，已实测节点引用不变），`uiOverlay.render` 先 `mountChildren` 再 `renderEndingLive`（首帧即填文案不空标题），提供「上一幅 / 下一幅 / 自動播放：開關（7s 间隔）/ 返回標題畫面（`cb.onReturnToTitle` → `location.reload()` 干净重载整个内核与 `ENDIPC`）」。18 幅展示顺序在 `END_THEATER_SLIDES`（展示编排不是游戏规则；胜负 `kind`、英雄名、`heroIndex` 全来自原版内核的 `int 0x65` 邮箱）。顶部右上角保留 `©1993 KOEI CO.,LTD.` 说明与省電/手柄控制条。
    - **S1/I1/D1 在新子界面中的复用**：S1 25 张船卡 `shipCardImageUrl(shipType)` 直接映射 `GRAPH.DAT` 块 `28..52`（`graphBlock = 28 + shipType`，已核实 `draw_ship 0000:8058 lea bx,[bx+0x1c]` 与 S1 `meta.graphBlock` 1:1 对应），无需重画船侧面像；I1 `itemIconImageUrl(iconCat)` 覆盖全部 100 件武器装备道具（用于商店/隨身物列表行图标），D1 `DISCOVERY_ITEMS` / `discoveryInfo` 覆盖发现物行图标。
11. **子界面油画化与 110 张补充 NB3 素材 M2 接线契约（2026-12-25 落地，`PLAN_NB3_UI_SUBSCREENS.md`）**：
    - **110 张新增素材与目录索引**：
      - 来源与后处理：`tools/pixel_prep/build_nb3_subui_refs.py`（纯离线 `GRAPH.DAT` 字节码解码器导出 16 张 keeper 原像素参考图与无 UI 污染的块 27 赌馆参考图）+ `tools/pixel_prep/nb3_subui_refs/catalog.json`（7 批次 110 项完整 Prompt）。后处理用 `tools/pixel_prep/process_nb3_all_remaining.py --catalog tools/pixel_prep/nb3_subui_refs/catalog.json`（该脚本新增可选 `--catalog` 参数，`PUBLIC_SUBDIRS` 加入 `"keepers"`；默认行为不变）。
      - 入库分布：93 个 `alpha` 透明图标进 `icons/`、16 个 `paint_card` 640×640 方卡进 `keepers/`、1 个 `pom` 三通道 `gamble_hall` 进 `scenes/`（`OIL_CATALOG['gamble_hall'] = { mode: 'interior' }`）。
      - `assets.ts` 常量与 URL 函数（纯映射，无规则）：`GOODS_ICON_NAMES`（46 项，`goodsId 0..45`，`goodsIconImageUrl(goodsId)` → `icons/goods_icon_XX.webp`）、`FIGUREHEAD_NAMES`（`0` 空、`1..17` 船首像，`figureheadImageUrl(figId)` 仅 `1..17` 非空）、`SKILL_ATTR_NAMES`（12 项，`0..4` 为 5 技能「測量/地圖製作/砲術/會計/交涉」、`5..11` 为 7 能力「統禦力/航海術/知識/直覺/勇氣/劍術/魅力」，`skillIconImageUrl(0..11)`）、`supplyIconImageUrl(kind)`（`water/food/material/ammo/gold/crate`）、`doorIconImageUrl(doorIndex 0..11)`、`keeperImageUrlForBlock(6..21)`（映射 `keepers/keeper_{g-6:02d}.webp`）。
      - **字码核实说明**：商品 #3 为「肉豆蔻」（`DGROUP 0x728` 指针表 + 循环上限 `0FEA:6912 cmp si,0x2E` 证实 46 项）；船首像 #1/#3/#13 真字为「**海獸 / 獨角獸 / 珍獸**」（原字码 `ac ca` 在 `koei_tw_codec` 因 `L1_SHIFTS` 在 4930 处未补偿而显示为「獺」，已按神话语义 + `ac c9` 全库零出现 + 兽油鞣革上下文交叉核实；为不影响其它已验证字符串**未改动 `koei_tw_codec.py`**）。船首像指针表在 `DGROUP 0x93C` 共 18 项（`0` 空字符串 + 17 种，下一表 `0x960` 起是道具类别），存于 `fleet_record+0x1D`。
    - **三个通用自绘子面板（`uiOverlay.ts` 直接调 `this.input` 方法；section 缓存 key 只放结构量，文本/图标/`.selected`/`disabled` 全部原地更新）**：
      - **`ListPicker`（`#list-picker`）**：驱动原版 `list_menu`（`0FEA:5BD0`）。机器码精确契约（反汇编 `0FEA:5BD0` / `0x5AA6` / `0x4F47` 核实）：
        - 总项数 **`DG[0xBCD2]`**（不是 `0xA158`！）；当前页可见行数 **`DG[0xA158]`**；当前页内光标行号 **`DG[0xA160]`**（范围 `0 .. visCount-1`）；列表窗口槽号 `slot = u16(DG[0xBD94])`（槽参数步长 **10 字节**）；当前页起始绝对下标 **`u16(DG[0x10B0 + 10*slot])`**。选中绝对下标 = `pageStart + cur`，返回值为 `pageStart + cur`（ESC 返回 `0xFFFF`）。**严禁把 `selectMenuItem` 的全局光标假设直接套在 `list_menu` 上**。
        - 行屏幕像素 y = `u16(DG[0x10AA + 10*slot]) + 0x20 + 16*r`；x 字符列起点 `u16(DG[0x10A8 + 10*slot])`、列宽参考 `u16(DG[0x10AC + 10*slot])`；行尾由 `0x4FCB` `put_char(' ')` 补齐到固定列宽。
        - 翻页与移动键（`translate_key` 跳表 `0000:3FE5` 核实）：`Key.UP(265)`→游戏内 `0x1E` 上移、`Key.DOWN(264)`→`0x1F` 下移（页末自动翻页）、`Key.RIGHT(262)`→`0x1C` **下一页**、`Key.LEFT(263)`→`0x1D` **上一页**、`Key.ENTER(257)`/空格→`0x0D` 确认、`Key.ESC(256)`→`0x1B` 取消返回 `-1`。
        - 行文本来自 `model.ts` 屏幕字符缓存 `screenGrid`（`glyph` 与 `text` 事件都按 8px 列 / 16px 行记录，后画覆盖先画；读取只取 `at >= listEnteredAt - 900ms` 且限定在列表框 `[xMin,xMax)` 横向范围的字），行左自动配图 `matchIconUrlForText`（依次按商品 46 名→短名精确船首像→技能能力→发现物→100 道具名（DGROUP `0x8248`）→船名型录（`0x5892`）匹配图标，只决定显示图标，不影响可选逻辑）。面板标题栏右侧内嵌 keeper 油画徽章（`keeperBlock` 来自近期 `graphicId 6..21` 的 `draw_graphic` 事件，60s TTL 且仅子面板/菜单/对话框覆盖期间显示，回城空闲自动消失）。
      - **`NumberPadDialog`（`#numpad-dialog`）**：驱动原版数字键盘 `0000:592A`/`0000:5597`。上限读 `u32(DG[0xBAF2])` 展示（仍由内核 `592A` 自行判 `0<=x<=max` 范围，越界内核自动重输），回显取 `screenGrid` 中最近重画（3.5s 内）且横向跨度 ≤96px 的紧凑纯数字行（避开小键盘 `1 2 3` 稀疏按钮行），提示行排除菜单项同名行。
        - 键码核实：`Key.PAGEDOWN(267)`（扫描 `0x51`→`translate_key` `0x3E`）在 `5597` 内触发**清零缓冲**（已真机验证输入 `12` 后清零再敲 `7` 回显精确为 `'7'`）。**取消不能只在已输数字后敲 `0`**（会变成 `X0`），统一用 `numpadZeroExit()` = 先清零（PAGEDOWN）→ 敲 `'0'` → 敲 `Key.ENTER`（已验证存款取消后现金分文不变）。
        - **快速补给保护**：`main.ts` 注入 `model.setNumpadOverlayProbe(() => !quickSupply.isRunningNow())` —— `quickSupply` 宏运行期间不弹油画键盘，继续走原 DOS 补给画面 + 顶栏快速补给条。**`QuickSupply.isRunningNow()` 只读 `active/phase` 字段，绝不调用 `getSnapshot()`**（`getSnapshot` 回调 `model.snapshot` 会无限递归栈溢出，已踩坑修复）。
      - **`GridPicker`（`#grid-picker`）**：非补给、非战斗、非名字网格的 `character_select` 小网格（`1..20` 项、`cols 1..8`），方向键按 `cols` 曼哈顿收敛 `DG[0xA160]` 到目标线性下标后发一次 Enter 即交还。港「補給」由专属全油画 `SupplyPanel`（`snap.supply`）接管而非本通用面板；海战 `battle` 的 156 格选格走 `battleIso` 六边形沙盘，但海战 **`信 號` 3 路舰队旗号多选切换器**（栈返址 `'0000:B405'`，`0xB30F`）由本 `GridPicker` 的专用分支接管（见 §3.6 海战选格与信號条）。
    - **`InputGate` 新宏安全铁律**：`selectListItem` / `listPageStep` / `selectGridCell` 均使用 `const token = ++this.macroToken`（与旧宏互斥，玩家物理键/取消立即作废旧宏），方向键走 `tapConfirmed`（`key_raw` 计数确认送达）；**发 Enter 前必须实时确认 `listPollingNow()`（栈前 10 层有 `0FEA:[0x5AC4,0x5AD0)`）或 `menuLoopActive()` 且光标精确等于目标下标，Enter 确认送达后立即 `return`，绝不补按第二次 Enter、绝不代答后续报价/确认框**。小键盘数字/确认/清零/取消全部走 `numpadChain` Promise 链串行执行，防快速连点交错丢键。`input.setSubscreenCacheClearer(() => model.clearSubscreenTextCache())` 在翻页与清零前清空旧缓存，翻页后由内核重画行字填入。
    - **`model.ts` 覆盖策略新增项与刻意保留的排除边界**（`complexBlocker` 原表达式未删，新分支仅在满足条件时提前覆盖，未覆盖时自然落入原 `complexBlocker` 回退）：
      - `saveLoad`/`newGame` 仍最先分支；其后依次 `numPadSnap` → `nameGridSnap` / `envSettingsSnap` / `ratioPanelSnap`（第 1+2 阶段专用子面板）→ `listSnap` / `infoViewerSnap` / `seaChartSnap` 等 → `gridSnap` → 原 `complexBlocker` → `yesNoPrompt`（`subOverlayScopeOk`）→ `menuVerifiedOk` 非顶 standard 子菜单（verified 文字捕获 + count 匹配）→ 港内纯文本 `boxWaiting`（`!menu.open && !menuHandlerOnStack && portIndex < 130`）。
      - **港内多栏报表文本框**（如 F1 `主公情報`，`scene='info_menu'` 下普通 `boxWaiting`）：用 `reportLines`（`readGridRowsInBand` 按 y 差 ≤10px 聚类合并左右两栏、横向空格对齐并剔除时钟碎片）覆盖 `dialogueCopy.lines`，玩家点击 `#dialogue-box` 走原 `advanceDialogue`（260ms 节流发真实 Enter）翻页/关闭，**绝不自动代翻**。
      - **港内 `yesNoPrompt`** 现在油画覆盖（`#yesno-bar`；`uiOverlay` 对 `yesNoPrompt` 直接渲染 `buildYesNoBar`，点击经 `selectMenuItem` 内部菜单预检保护，不再因 `!isRenderableMenu` 而没按钮）。`harbor_depart_to_sea` 已优先点 `#btn-yesno-yes`，港出航适配不受影响。
      - **排除域（`subOverlayScopeOk` 与专项排除）保持原已验证流程不动**：`saveLoad`、`newGame`、`captureNaming`（抓船命名）、`nameGridOnStack`（汉字笔画命名网格 `0x75`）、`scene ∈ {duel, encounter, game_over, title, story}`；补给函数栈上的 `character_select` 与补给运行中的数字键盘。这些仍走 DOS + 黄铜手柄（或存档/新游戏专用 UI）。
      - **`gamble_hall` 背景**：近期 `draw_graphic` 非剧情块 `graphicId === 27`（酒店「賭博」`1FD9:778B` 绘制）且当前 `scene` 为 `'tavern'`/`'?'`、不在酒店顶菜单 `facility_menu` 栈帧内时，`resolveBackdropKey` 返回 `'gamble_hall'` POM 全屏背景；退回酒店顶菜单自动恢复 `tavern` 室内背景。
      - **UI 挂载优先级**：`uiOverlay.render` 在 `TopHud` 之后若检测到 `snap.listPicker || snap.numPad || snap.gridPicker` 非空，只挂载该子面板并提前返回（不挂右侧菜单、图钉、小地图、城镇导览栏、罗盘或对话泡，杜绝重叠与双重点击）。三个面板在桌面 1280×720、手机横屏 844×390、手机竖屏 390×844 均有独立 CSS 约束（内部滚动区 `max-height + overflow-y:auto`），真机验证包围盒不越界且与 HUD 0 重叠。
      - **门导览小图标**：`buildTownRail` 的 `.town-nav-btn` 内嵌 `doorIconImageUrl(d.doorId)` 小图标（inline `vertical-align: middle`，不改按钮 display/宽度；港口实际有多少个门就有多少个图标，如柯钦 9 门即 9 个图标）。
      - **全局 DOM 点击稳定性加固（本轮顺带根治的旧隐患，改 UI 前必读）**：之前 `uiOverlay` 有三处违反「按钮面板 section key 只放结构」铁律，导致按钮在点击瞬间被销毁重建而丢点击：
        - `buildFacilityMenu` 的 key 曾含 `snap.scene`（菜单绘制/栈帧瞬变时 `'harbor'`↔`'command_menu'` 抖动重建菜单）→ 现 key 只放 `recordId/items/count`，标题文字 `.menu-title-label` 原地更新；
        - `buildBattlePrompt` 的 key 曾含 `b.selectingGrid`，而 `selectingGrid` 旧定义依赖 `cellFlags.length > 0` 缓冲高亮（重画间隙可瞬时为空）→ 现 `model.ts` `selectingGrid` 进入立即生效、**退出仅在战斗小菜单重新打开（`menu.open && count <= 20`）或离开海战场景时**，同时 `buildBattlePrompt` 固定 key `'battlePromptFixedStable'`、预建两组按钮 `.btl-grid-actions` / `.btl-wait-actions` 用 `style.display` 原地切换显隐，按钮 DOM 永不销毁；
        - `buildYesNoBar` 的 key 曾含打字题干 `text`（打字机逐字打印每帧重建是/否按钮）→ 现固定 key `'yesNoBarFixed'`，`.yesno-prompt` 文字原地更新。
        - `mountChildren` 由「有差异就整树 `replaceChildren`」升级为**最小 diff 原位调和**：只 `removeChild` 不在新列表中的节点，再用 `insertBefore` 把位置不对的节点插入正确位置；已在正确位置的节点零 DOM 调用、不 detach、不 blur。测试端对按钮显隐判据统一用 `page.is_visible`（非选格隐藏时正确走键盘分支），不用单纯 `query_selector` 存在性判断隐藏节点。
        - `main.ts` 海面活画布瞬态保持 `seaCanvasHold`：`portIndex === 0xFF` 且非海战/单挑/剧情/存读档/新游戏、未露 DOS 时，对不超过 600ms 的海面扫描/遭遇瞬态继续保持 `seaRen` 活海图与 `sea-active` class（用最近非空 `lastSeaSnapForHold` 继续渲染），真进战斗/剧情/DOS 立即切换不延迟。
      - **已知文字边界（诚实记录）**：`screenGrid` 与列表行文字来自观测层 `glyph`/`text` 事件，部分存档自带船名含旧片假名/特殊码字符，经现有 `tw` 表解码后显示为形近汉字（如「力力…號」——与 `readFleet` 船名旧解码同源，见 §7 第 3 条）；位置、字数、列结构真实对应屏幕内容。F1 `航海圖/航海日誌/海港地圖` 自 2026-12-25 起已由專屬油畫面板覆蓋（見 §5 第 12 條）；仍保留 DOS 的自繪頁為系統 `環境設定` 調色條頁等無法安全重建標籤的裸輪詢界面。

12. **F1 情報十項與子選擇器補完、ListPicker/GridPicker 宏可靠性契約（2026-12-25 落地，反匯編 + 真機逐項核實）**：
    - **F1 `info_menu`（`1FD9:0E33`，菜單記錄 26 共 10 項）分派跳表 `cs:[1FD9:0x0F08]`**（Ghidra 對該函數 switch 反編譯錯位，不可信，以線性 capstone 反匯編為準）：
      - 0 自艦隊情報 `0FEA:D7BE`（內體 `0FEA:D248`：先簡報 `boxWaiting`（返 `0FEA:D36B`）再畫艦隊統計卡 + 結尾 `boxWaiting`（返 `0FEA:D761`）→ 走原 `landReportCovered` 油畫對話框，點擊翻關；`landReportCovered` 橫帶 `xMin=112` 排除左側 HUD，cutoff `boxEnteredAt - 1200` 納入卡片正文）。
      - 1 艦船情報 `0FEA:D7E8`（循環選船 `D767` → 船詳情卡 `C303`）；2 人物情報 `0FEA:D81F`（循環選人 `D79B` → 人物詳情卡 `C999`）；3 主公情報 `0FEA:D843`（報表 `boxWaiting`）；4 積載情報 `0FEA:D848`（`list_menu` 選船 → `CECC` 貨物 `boxWaiting`（返 `0FEA:CF9A`）→ 關框回選船列表）；5 積載一覽表 `0FEA:D866`（`D062` 選商品 → 會計/行情建議 `boxWaiting`（返 `0FEA:D164`/`D1D6`））；6 發現物情報 `0FEA:D86B`（`D1E4` 循環 `list_menu` **slot = `0x92 & 0x3F` = 18 (`0x12`)** → `2E09:681C` 顯示 D1 發現物卡 `boxWaiting`（`2E09:680C`）→ 點關後回發現物列表）；7 航海圖 `0FEA:DC2E`（caller 返 `1FD9:0FBB`）；8 航海日誌 `0FEA:E47E`（caller 返 `1FD9:0FC2`）；9 海港地圖 `0FEA:E10F`（caller 返 `1FD9:0FC9`）。
    - **人物/艦船詳情卡是「選擇器列表 + 詳情卡同屏並存」循環，不是一次選完就退出的彈窗**：`C999`/`C303` 畫完左側詳情卡後**立即 `retf` 不等鍵**，外層 `D81F`/`D7E8` 馬上重開 `list_menu`（`5BDD` 重置頁內游標 `0xA160=0`），重開列表只覆蓋右上小窗（VGA 實測人物列表在 `x≈408..608`、人物詳情卡在 `x≈128..400`；船詳情卡在 `x≈136..384`）。舊版單獨掛居中 `#list-picker` 把左側剛畫好的詳情卡完全蓋住，造成「點具體人物沒有任何展示界面、像沒反應」。現用 **`#info-viewer`（`InfoViewerSnapshot`）**：
      - 作用域純按外層循環返回地址判定（與 `scene`/`portIndex` 無關，城內與海上 F1 通用）：人物循環 `inStack(0x0FEA, 0xD827, 0xD840, 40)`（`D834` 在 `C999` 內、`D838` 在選人 `list_menu` 內）；艦船循環 `inStack(0x0FEA, 0xD806, 0xD81B, 40)`（`D810` 在 `C303` 內、`D814` 在 `list_menu` 內）；須滿足 `subOverlayScopeOk` 且 `listMenuActive`。兩次 `list_menu` 之間約 60ms 的畫卡間隙用最近快取列表保持 `covered=true` 零閃爍，不落入 `port_menu_transition`。
      - 左卡詳情區純展示無按鈕（只在自己的數據簽名變化時更新 `innerHTML`）；右側 `.iv-row` 按鈕在 `visCount` 不變時**原地更新文字/圖標/`.selected`**，面板/行按鈕/ESC 鈕 DOM 引用跨多次切換 0 重建；點行先經 `cb.onInfoViewerRowSelect` 調 `model.noteInfoViewerRowSelected(absIdx)` 做樂觀回饋，再走 `input.selectListItem`。
      - **顯示哪個人的判定（`buildInfoViewerSnapshot`）**：① 優先用 `draw_portrait` 事件（`0000:7CDD` 已掛鈎，`pid` = KAO 立繪號 = **`u16(char_record+0x1A)`**，不是 `charId`！如恩里克 `charId=70` 但 KAO 塊 `32` → `kao_32.webp`）在 `0x538` u16 候選人物表中匹配 `u16(+0x1A)`；多個人共用立繪時用左卡姓名行 `screenGrid` 消歧；② 2.5s 內 UI 點擊樂觀行；③ `viewerConfirmedCharId`（**只在立繪事件匹配確認時更新**，不拿游標預覽污染已確認值）；④ 初次未選時預覽當前游標行（永不留白）。
      - **人物卡數值全部直讀 `char_record`（`DG+0x12B6+50*charId`，50B）與 DGROUP 指針表（零公式近似）**：名字 `+0..12` + `'・'` + `+0x0D..25`；立繪塊 `u16(+0x1A)`（`b[+0x1B]&0xC0==0`）；年齡 `+0x2A`；國籍表 `0x8DE` 只有 **7 項**（`0x8EC` 緊接其後，不可讀第 7 項越界到技能表）對應 `cr[0x31]&0xF`、職業 `0x81C` 表 `cr[0x2E]`（有效 1..6：`船長/船長/助手/會計/水手長/水手`）；7 能力 `cr[+0x1C..+0x22]`（圖標 `skillIconImageUrl(5+i)`）；5 技能位掩碼 `cr[+0x30]` 位 `0x10>>i`（`i=0..4` 對應測量/地圖製作/砲術/會計/交涉，`skillIconImageUrl(i)`）；航海/戰鬥水平 `cr[+0x24]/+0x25`、經驗 `u16(+0x26)/+0x28`；工資 = 船長座位表 `DG[0x2E1B+i]===charId` 處 `10*DG[0x2E39+i]`（`C999` `CD44` 原式）；爵位僅主角 `0x125A+14*heroIdx` 的 `+0xD` 索引爵位池 `0x82A`（西洋）/`0x884`（阿蘭奧斯曼），步長 **9**、0 顯示「沒有」；船長座船掃 10 船位在隊且 `fleet_record(+0x52D4+30*i)[0x1B]===charId`。
      - **艦船卡數值直讀機器碼原式**：`ship_record(slot)`（`0000:5C58`：`<10` 為 `DG[u16(0xC2D4)]+0x2B+9*slot`，否則 `0x572A+9*slot`）、`fleet_record` `0x52D4+30*slot`、`ship_name_record` `0x5892+22*sr[7]`、`shiptype_record` `0x5E28+12*shipType`（`shipType=sn[0x0F]`，S1 船卡 `shipCardImageUrl(shipType)`）；7 行對照 `MENU.DAT` 記錄 41 標籤與 `C303` 棧局部變數：`[sr[2]/sr[3]]`、`[sr[4]/st[2]]`、`[sr[5]/st[3]]`、`[u16(sr)/u16(sn+0x12)]`、`[fl[0x1C]/100]`、`[usedCargo/u16(sn+0x14)]`、`[5D8B 值/u16(st+6)]`，其中 `usedCargo = floor(水raw/10)+floor(食raw/10)+資材+砲彈+Σ商品件數`（`5D36` 原式），`5D8B = usedCargo + u16(sr,0) + sr[6]`。
    - **`list_menu` 槽位與 `selectListItem` 硬契約（本輪根治的兩處真 bug）**：
      - **槽參數表在 `DGROUP 0x10A8`，10B 一項，靜態有效槽為 `0..20`（`0x00..0x14`）共 21 個**（槽 21 起是字串資料垃圾）。`model.ts` 的 `listGeom` 與 **`inputGate.ts` 的 `readListLive()` 都必須用同一上限 `listSlot <= 20`**（舊版兩處都寫 `<=16` 把槽 18 發現物列表擋住；只改 model 不改 inputGate 會出現「列表畫出來但宏讀 `null` 空轉不發鍵」——本輪實踩並根治）。行像素 x 起點 = **`(u16(0x10A8+10*slot)+1)*8`**（`5C09`），列步寬 = **`colWidth*8`**（`colWidth=u16(0x10AC+10*slot)`，真機 6..29；僅 `<3` 異常/單測 mock 未設時回退寬 260），第 0 行 y = `u16(0x10AA)+0x20`（行距 16px）。`titleLines` 只在列表自身 `[xMin,xMax)` 內讀並濾掉連續 4+ 同字亂碼。
      - **列表覆蓋活性必須用壽命期穩定的 `listLoopStable = inStack(stack, 0x0FEA, 0x5AA6, 0x5CD1, 44)`（`model.ts` 驅動 `listEnteredAt`/邊沿檢測與 `listSnap`），不能用只看棧前 10 層 `0x5AC4` 的 `waitState.listWaiting`**：`list_menu` 在 `4F47` 深調用回調指針表 `DG[0xA1D8 + 4*slot]` 格式化商品/價格時，`0x5AC4` 會被深嵌套壓出前 10 層，窄 `listWaiting` 瞬態 false→true 會誤觸發 `listEntryEdge` 把 `listPageCutoffAt` 刷到剛重繪完之後、濾掉剛畫的全部行字（實測物價列表按下 DOWN 後行字全空 700ms，觸發零空屏護欄掉出 ListPicker 露 43 幀 DOS）。現用 `listLoopStable` 做邊沿（整個重繪過程保持 true，不重置 cutoff）；並用 `lastGoodListSnap` 粘性快取本次會話最後一次非空行（游標實時讀 `0xA160`），重繪文字空窗期保持上次行不閃 DOS；只有從頭 **>2s** 完全沒有任何文字行且無快取時才落入 `complexBlocker` 的 `interactive_dos` 保底（`waitState.listWaiting` 原字段不變以兼容既有測試）。
      - **`selectListItem` 硬保證**：發 Enter 前 `listLoopActive()`（`0x5AA6..0x5BD0`）軟確認 + `pageStart+cur===target` 精確復核，**一次 `tapConfirmed(ENTER)` 後立即 `return`**（絕不補第二次 Enter）；翻頁/游標步在 12s 預算內重試。游標步改用 **`tapKeyUntil`**（30ms 短按 + `key_raw` 鉤子計數確認本次鍵已被內核讀取 + 每 8ms 輪詢 `listPollingNow() && cur===nextLocal`——`listPollingNow()` 在 `list_menu` 做完 `flush_keys` 回到輪詢點才為真，既不會被清鍵吞掉又省去固定 sleep）。**UI 高亮固定（`input.activeMacroTarget`）**：`selectMenuItem`/`selectListItem`/`selectGridCell` 宏開始即設 `{ kind, index, at }` 並在 `try/finally` 結束且 token 未變時清除（`cancelMacro()` 立即清除）；`uiOverlay` 的 `updateMenuButtonStates`（含 ▸ 箭頭）、InfoViewer `.iv-row`、`updateListPickerLive`、`updateGridPickerLive`、單挑卡 `.duel-move-card` 在宏期間**只高亮玩家點的目標項**，不渲染內核游標路過的中間項；模型/`getSnapshot()` 輸出的 `menu.cursor` 等仍是 100% 內核真值。實測 F1 10 項點第 7 項高亮序列只有 `[0,7]`、菜單 0.42s 關閉執行、0.55s 開出目標頁；人物第 5 行高亮只有 `[0,5]`。
      - **零空屏護欄**：非 InfoViewer 的 `listSnap` 若所有行文字全空且已超過進入後 700ms 繪製寬限，必須回退 `complexBlocker` 顯示 DOS（`interactive_dos`），絕不用空油畫面板蓋住 DOS；`gridSnap` 同樣要求每個 cell 有非空標籤。
    - **其餘三個 F1 自繪大屏的油畫面板（`uiOverlay` 在 `TopHud` 後獨立早分支掛載，不掛側欄/羅盤/對話泡）**：
      - **航海圖與共享地圖游標查看器 `#sea-chart-panel`（`SeaChartSnapshot`）**：`seaChartIn` 判 `stack` 含 caller 返 `1FD9:0FBB`（前 44 層）或內部 `0FEA:[0xDC2E,0xDE70)`，**或通用 `5F74`/`5ED6` 查看器範圍 `0x0FEA:[0x5ed0,0x6111)`**（覆盖 F1 航海圖、海上 `'5'` 定點、海上 F3 `偵察` 海图三入口，需 `!boxWaiting && !listWaiting && !numericPad && subOverlayScopeOk`；`inputGate.seaChartActiveNow()` 同步认这三个范围）。內核是 90 列 × 45 行網格（`cols=u16(0xBAFE)=90`、`rows=u16(0xBB00)=45`，每格 24×24 世界像素與 `worldmap_2160x1080.bin` 及艦隊 `+0/+2` 1:1 同尺度）。`5F74`/`5ED6` 游標循環在棧（`inStack(0x0FEA,0x5ED0,0x6111,36)`）時 `mode='cursor'`：方向鍵移線性游標 `DG[0xA160]`（實測 RIGHT ±1、DOWN/UP ±90），Enter 放大視口進入局部重繪後的 **`3359` 任意鍵兩段等待**（`mode='view'`）；在 `3359` 階段 `ESC` 或 `'0'` 在 `5F74` 才退出海圖，`ESC` 在 `5F74` 一次即退。宏 `seaChartMoveToCell`（真方向鍵驅動 `0xA160`）、`seaChartZoomCursor`（一次真 Enter）、`seaChartBackToCursor` 與 `closeSeaChart`（60ms 短促 ESC 每 ~440ms 一次、**每次發鍵前重查 `seaChartActiveNow()`，離開棧立即停止**）全程真鍵驅動、零 DOS 露出。**內核海圖放大規則（已反匯編 `DC97–DD14` 核實）**：在 `5F74` 按 Enter 後會檢查目標格周圍 3×3 的探索位圖 `DG[0xDE8]`（每行 12B），**若全為 0（未探索海域）`DD11` 直接跳回游標循環、拒絕放大**——這是原版規則，UI 保持覆蓋不收起；玩家從已探索海域/本艦位置即可正常放大。UI 畫布預繪羊皮紙海岸線（`worldmap` 位元組 `<2` 為水），只標**已發現港**（`port_name_record` `+0x15 & 0x10`，與原版「委任」過濾同源）+ 本艦隊金菱 + 內核游標金框；側欄點港移游標到該港格、放大/返回全圖/關閉三鈕 `section` 固定 key。
      - **航海日誌 `#voyage-log-panel`（`VoyageLogSnapshot`）**：`inVoyageLog` 判 `1FD9:0FC2` 或 `0FEA:[0xE47E,0xE788)` 在棧且 `!menu.open && !boxWaiting`。底部按鈕選擇器是 `E730 call 38C2 → 382B`（裸 `poll_key`，輪詢返址 `0FEA:3647`），`DG[0xA158]` 為按鈕數 1..2、`0xA160` 為按鈕游標；標籤字串在 `DGROUP 0xA803`（前頁）與 `0xA808`（後頁），畫在 `y≈328`；選下標 0 回按鈕值 0 → 前頁（`dec page`）、下標 1 → 後頁（`inc page`）；`ESC`/`'0'` 返回 `0xFF` 直接關日誌回 F1 10 項菜單。條目 6 條/頁，首行 y = `40+48*i`、折行續行在 `y+16` 且縮進 `x>=208`，重建時無空格拼接回原句。`voyageLogSelectIndex` 收斂游標後一次 Enter 並先調 `noteVoyageLogRedraw()` 清舊頁字；前頁/後頁 `disabled` 依實時按鈕數與頁腳文字更新。
      - **海港地圖 `#port-map-panel`（`PortMapSnapshot`）**：`inPortMap` 判 `1FD9:0FC9` 或 `0FEA:[0xE10F,0xE35F)` 在棧（排除 `menu.open`/`boxWaiting`）。原版畫完城區圖後在 `E319` 進 `3359` 任意鍵兩段等待——單次長按或普通一次點按常被 `flush_keys` 吃掉，舊版還會 12s 卡在 `port_menu_transition` 不露圖。現用 `portmaps.bin` + 實時 `town.doors` + 玩家格坐標秒開羊皮紙城區地圖，「返回城鎮」`closePortMap` 發短促 Enter（60ms、間隔 450ms、每次查 `portMapActiveNow()` 在棧才發）穩定穿過 `3359` 且零殘留鍵進 F1 菜單。
    - **`GridPicker`（F2 單列 `character_select` 小選單）與 `character_select` 標籤時序**：
      - `character_select`（`0FEA:4684`）把 `DG[0xA156]` **恒寫 0**（不是列數！`menu_loop` 真正列步長在傳給 `menu_handler` 的 `AL` 參數），所以 `buildGridPickerSnapshot` 不再讀 `0xA156` 當列數；標籤也**不在 `menu_open` 時由 `0x3A6E` 批次產生**，而是多在 `menu_result` 之後、`menu_open` 之前由呼叫方 `print_str` 印出（如 F2 船名標籤 `caller='0FEA:E839'`，然後 `menu_open` 返址 `0x46C7` 才觸發）。
      - 因此 `charSelectTexts` 記錄所有非 `3A6E` 非空 `text` 事件（**不在 `menu_open` 清空，只在 `menu_result` 清空**）。**自第 1+2 阶段起，`buildGridPickerSnapshot` 优先用原版逐项矩形表 `DG[0xBDCC + 8*i]`（`x0,x1,y0,y1`）直接框定第 `i` 项屏幕文字（见 §5 第 14 条，支持多列与价格表），矩形重叠/空文本超阈值等校验失败时才回退旧 `caller` 分组法**：按时间窗 `max(lastMenuResultAt-30, lastMenuOpenAt-1800)` 过滤 `charSelectTexts` 并按 `caller` 分组，只接受**唯一一个**去重格子数精确等于 `0xA158`、同 x 列、y 严格递增且不含 `'：'` 的组作为标签（无法唯一核实时直接 `null` 保持原 DOS+手柄，绝不画错标签）。排除域维持 `saveLoad/newGame/duel/encounter/story/battle/system_menu/supply/captureNaming` 等（`nameGrid` 现走专属 `NameGridPicker`，`積載分配` 二层货品表改由 `0xBDCC` 矩形 `GridPicker` 覆盖）；**`人事變更` 3 项与专用面板（`nameGridSnap`/`envSettingsSnap`/`ratioPanelSnap`）在 `gridSnap` 之前特判且不进入 `gridPicker`**（见 §3.4 与 §5 第 14 条）。`selectGridCell` 不再读恒 0 的 `0xA156`，改用 `obs.readMenuLoopParams()` 的实时列步长 `P`（`mlp` 为 null 时回退 `cols`）配 `menuCursorAfter`/`planMenuKeyPath` 收敛 `0xA160` 后只发一次 `tapConfirmed(ENTER)` 即 `return`。
      - **`selectMenuItem` 已废弃旧「单位步长自校准 + 最短绕圈」启发式**，统一改用 §3.2 基于 `readMenuLoopParams()`（EBP 链）实时 `P`/`DL` 的 `planMenuKeyPath` BFS（含 `yes_no_prompt` `P=2` 水平键解与 `menuLoopActiveSoft` 软活性确认、禁用掩码 150ms 复验）。
    - **`screenGrid` 鬼影治理**：`window_pop` 還原像素時**不發 `glyph`/`text` 事件**，已關閉視窗的字會永久留在 `screenGrid`（舊版導致標題混入 `'汆…號水手'`、積載報告混入行殘字）。現 `case 'window_pop'` 清空 `screenGrid`（關窗發生在重畫詳情卡與重開列表之前，其後進入的都是當屏新字），並在 `list_menu` 進入沿或 `pageStart` 翻頁變化沿只刪除列表矩形內 `at < listPageCutoffAt`（`now - 260ms`）的舊格子（**絕不清剛畫的新行**）。
    - 專項回歸腳本 `tools/dos_re/f1_info_oil_live_test.py`（專屬 preview **4197**、進程組自清理、`nosave=1`、零記憶體注入且頁面包裝 `obs.mem.write` 核實 0 調用、零 `model.ingest` 注入）35 項覆蓋上述全部鏈路、三視口 0 越界 0 HUD 重疊與金錢零變化。

13. **全玩家逐项审计与菜单/子界面/回退可靠性契约（2026-12-26 落地，133 审计分支 + 229 回归项同 sha 全绿）**：
    - **本轮审计范围（`tools/dos_re/full_player_audit.py`，零测试内存注入、零 `model.ingest` 事件注入，`nosave=1`）**：真实模拟玩家点 UI 跑完：① 城镇右侧 F1（10 项）/F2（6 项）/F3（6 项）/F4（6 项）全启用/禁用掩码分支 + F4→功能→系統功能 4 项（`環境設定`/`儲存檔案`/`取出存檔`/`結束遊戲` 的安全否/ESC 路径）+ 右侧导览快捷 F1–F4 按钮 + Tab 信息抽屉；② 全部 **12 扇门**（0–11，含民宅 7 无菜单结果、商店 9 与占卜師 11 的真实营业时段——靠海上真实航行推进 `DG[0x535]` 到 `slot∈[48,60]`（16:00–20:00）再靠港，不写时钟内存）内所有顶菜单动作与子分支；③ 銀行真实存款 `1` / 提款 `1` 现金差值核验、市集 `賣出` 真实成交加钱、`買進` 报价是→选船 ListPicker→数量键盘 `1` 真实成交扣钱、`投資` 否退出钱不变；④ 港 3 顶项（出航否/是、補給、船塢）、旅店就寢、酒店賭博、船厂改造子项与 `船名變更` 完成按钮；⑤ 海上罗盘 `北/東北/東` 真实航向字节核对、海上 F1/F2/F3/F4 与 `sea_menu` 6 项（含 `停船` `0x1005` 位 `0x20` 翻转、`靠港` 回到港 `townFree`）。
    - **本轮修复的产品级缺陷（全部经反汇编 + 真机复测，内核零改动）**：
      1. **全局「否」与多列菜单第二项点不动**：`yes_no_prompt` 是 `P=2`（UP/DOWN 净位移 0），旧宏在 `unitDownDir===null` 死循环从不按右键 → 改 `readMenuLoopParams`（EBP 链）+ `menuCursorAfter`/`planMenuKeyPath` 精确 BFS（§3.2）。
      2. **间歇菜单卡死与 e2e `newgame` 存档宏 3 次重试连锁失败**：`readMenuLoopParams` 早期版本线性扫栈/缓存偏移读到弹栈旧帧的 `P=2` → 改为严格 `ss===gameSs` EBP 链匹配 `[bp+2]==0x4467`。
      3. **「是/否」与存读档确认光标高亮缺失**：`buildYesNoBar` 与 `#saveload-confirm-yes/no` 现按 `pinnedMenuCursor(snap)` 原地切 `.selected`（固定 section key 不变，金色描边 CSS）。
      4. **菜单按钮叠在文字框上 / `menu.open` 假活**：`menuHandlerOnStack` 缩至 `0x0FEA:[0x3F50,0x44C4)`（排除 `wait_input` `0x3EE0`），UI 在 `boxWaiting` 时不挂 `buildFacilityMenu`。
      5. **子菜单标签张冠李戴（如 `system_menu` 显示父菜单 4 项）**：`0x3A6E` 批次抓取加 `minAt >= lastMenuResultAt - 20` 与宽松窗 `maxAllowedAt = lastMenuOpenAt + 80`（§3.3）。
      6. **`人事變更` 掉 DOS**：精确 `'0FEA:EEDC'` 3 项职务 GridPicker（§3.4）。
      7. **F1 `自艦隊情報` 进出 DOS 闪屏**：`model.ts` 新增覆盖窗口——① `D7BE`/`D248` 报表画卡前间隙（`inStack(0x0fea,0xd248,0xd36c)` 或 `[0xd7be,0xd7e8)`，陆地或海上非战斗、无菜单/无框/`subOverlayScopeOk`）；② `port_scene_enter` 退出重画回城窗口（`inStack(0x1fd9,0x0f28,0x0f37,44)` 且 `hud.portIndex<130` 且无菜单无框）均 `covered=true, fbKind='none'`。`main.ts` DOS 进入改为 **`dosIntSince` Schmitt 迟滞**：`interactive_dos` 连续保持 **≥200ms** 即 `dosWanted=true`（即使此前因别的分支已露 DOS 也不漏判；非 `interactive_dos` 立即清零 `dosIntSince`），`transition` 仍走 2000ms 安全阀，退出仍要求连续 `covered && !dosWanted` ≥500ms。
      8. **共享 `5F74` 地图查看器藏在 `scene==='sea'` 油画下无 UI**：纳入 `seaChartIn`/`seaChartActiveNow` 用 `#sea-chart-panel` 覆盖并真键关闭（顺带使海上 `偵察` 海图与 `'5'` 定點 0 DOS，靠港链路不再被卡住）。
      9. **船厂 `船名變更` 字表被误判新游戏遮死**：`inNewGame` 只认 `'0FEA:663A'`/`scene==='new_game'`，字表 `name_grid` 正常露 DOS 并提供兄弟节点 `#btn-name-grid-finish`（`completeNameGridKeepOriginal` 精确 BFS + 单次 `tapKey`，不用 `tapConfirmed`；`describeFallback('name_grid')` 文案同步说明；`character_select` 回退文案改为不承诺所有网格都能 ESC 返回）。
      10. **靠港按钮抢菜单**：`#btn-dock-port` 在 `menuBusy`（菜单打开或 `boxWaiting`）时 `disabled`；`dockAtPort()` 用 `menuLoopActive()`。
      11. **菜单 DOM 点击丢失与 `sea_flash` 曾现 `click_menu_label('補給') -> False`（本轮最重要的 UI 稳定性教训）**：旧 `buildFacilityMenu` section key 含 `items`/`recordId`，标签批次更新会在两次点击之间或 `mousedown`/`mouseup` 之间整棵替换 `#facility-menu`（浏览器直接丢 `click`），且 `model.menu.verified` 已为 true 到 DOM 挂载之间有 0–50ms 空窗。现行硬契约：
          - `buildFacilityMenu` section key 恒为 **`'facMenuStableOuterFixedKey'`**（只要打开，`#facility-menu` 外层节点永不销毁）；`buildTitleScreen` `itemKey` 恒为 **`'titleUiStableFixedSectionKey'`**。
          - `updateMenuButtonStates(box, snap)`：仅当目标项数 `wantCount` 与直接子 `.menu-item` 数不等时才替换 `.menu-list`（调 `buildMenuListElement(snap)`）；数量不变时**全部原地更新** `dataset.menuIndex`、`.selected`、`disabled`、`.cursor-arrow`（`'▸'`）与 `.menu-item-label` 文本（`compactMenuLabel(snap.menu.items[idx])`）。
          - `btn.onclick` 不写死闭包旧 `idx`，而是读 `const liveIdx = Number(btn.dataset.menuIndex ?? String(idx))` 调 `selectMenuItem(liveIdx)`；关闭钮 `buildSubHeader` 同时带 `.menu-esc-btn sub-esc-btn`，设施菜单 ESC 带 `.menu-esc-btn`。
          - `main.ts` 保留稳态 ~20Hz `uiDue`（`>=50ms`），但在结构签名 `uiMenuSig`（`${snap.menu.open}|${snap.menu.count}|${snap.covered}|${!!snap.saveLoad}|${!!snap.listPicker}|${!!snap.gridPicker}|${!!snap.numPad}`）翻转的**当帧立即 `overlay.render`**，消除「模型已 verified 而 DOM 尚未挂载」空窗。标题菜单、设施菜单、是/否、存读档、海战提示 section key 均不含逐帧打字文字或光标坐标。
    - **测试脚本侧根因（防止未来回归脚本重犯）**：
      - `ci.sendKeyEvent`（如测试驱动 `pd.tap`）**不触发 DOM `keydown`**，`InputGate` 收不到物理键回调就不会 `cancelMacro()`——测试脚本盲发 ESC/Enter 时旧 20s 宏仍在跑，互相抢键造成「概率性卡死」假象。测试脚本取消宏必须用 `page.keyboard.press('Escape', delay=60)`（`real_esc`），并轮询 `__REMASTER__.isMenuMacroActive()`（`input.activeMacroTarget !== null`）等宏彻底交还（`drive_until_back` 要求先 `departed` 离开初始状态、再连续 3 次稳定落在 `is_ok_target` 且 `!macroActive` 才算返回）。
      - **绝不盲发 Enter 兜底**：点击菜单失败若退而 `tap(ENTER)` 会命中默认光标 0（如 `quit_to_title` → `'可以結束嗎？'` 默认在「是」，曾让审计脚本误回标题而 `portIdx` 仍为 `0xFF` 空转数百秒）——点不到菜单应 `real_esc`；`yesno` 确认「是」必须题干非空且不命中 `'1FD9:1813'`/`'0FEA:71AE'` 栈返址。
      - 跟踪 `yes_no_prompt` 循环是否变化**不能用栈顶 `st[:8]`**（打字/绘制内层帧一直在变，`yesno_same` 永不递增会连点 8 次「否」），要用 `'0FEA:48EC'` 之后的调用方帧 + `yesNoText` 签名；`DANGER_YES_RE` 在市集报价测试单独允许「金幣」一次（报价框 `'%s的價錢是%d枚金幣。怎麼樣？'` 含「金幣」，否会掉进 `4932` 议价死循环），成交一次后停止再交易。ListPicker/Grid/信息面板的 ESC 按钮统一用 `.menu-esc-btn` 选择器。
      - `remaster_e2e_test.py` `PD.follow_door_episode` 补了 `sc=='port' and not in_story and not menu.open and boxWaiting and not r_active` 分支（每 ≥1.15s `advance_once()`）：此前门触发文本框在 `scene` 切到 `'story'` 前卡在 `port` 且 `townFree=false`，所有分支都不匹配空转 110s，造成 `event_cg` `live_clean_story` 偶发 41/42。修后 `event_cg` **42/42**、全量 e2e **93/93**。

14. **第 1+2 阶段命名与网格/滑条油画面板、隐藏港口模拟小地图契约（2026-12-26 落地）**：
    - **字表命名 `NameGridPicker`（`model.nameGrid` / `#name-grid-panel` / `inputGate.nameGridActivate`）**：
      - **激活范围**（在 `complexBlocker` 之前命中 `covered=true`）：栈含 `0x2E09:[0x26A5,0x2AA0)` 且 `u16(0xA158)===0x75`、`!boxWaiting`、`!newGame`、`!captureNaming`（英雄默认名开局照旧由 `startNewGameDirect` 隐藏跳过；`captureNaming` 俘获船命名仍留原版 DOS `encounter` 流程）。按精确外层 `lcall` 返回地址分场景：船厂 `船名變更` `'1FD9:C894'`（`mode='cancelable'`）、港 `命名`（`MENU R57` 第 2 项）`'1FD9:8889'`（`cancelable`，重名由内核弹 `0x39F` 拒）、造船提新船 `'1FD9:B11C'`（`mode='force'` 强制命名，`0xB11E jne` 循环）与皇宮船舶援助 `'1FD9:AB26'`（`force`）。强制场景**不挂「結束」按钮**（`AL=2`/`3` 会被外层重开字表），`charCount===0` 时「決定」置灰提示先选字；DOS 兜底 `#btn-name-grid-finish` 在强制场景同样不在空草稿按 Enter（移至字格或 `決定`，`inputGate` 按 `B11C/AB26/0FEA:0289` 栈范围识别 force）。
      - **同步 DGROUP 字格真源（零 DOM 延迟零残留字）**：草稿串在 **`DG+0xBB44`**（`u16(0xBB40)` 字数、`u16(0xBB54)` 插入光标 `caretPos`、`u16(0xBB42)=2*maxChars+1`，船名 `maxChars=7`、港名 8、人物名/姓各 6）。60 字格不用 `screenGrid`（切分类跳页内核跳过空槽重画会留旧字），而直接读内核 `name_grid_draw` 写好的 **`u16(DG[0xB5DA + 2*i])`**（字符串字节序为 `[hi, lo]`，用缓存 `decodeKoikU16` 调 `obs.decodeKoeiTw([hi,lo])`）且**只取 `i <= min(59, u16(0xBB56))`**（`0xBB56` 是最后有效下标，`+1` 即当前有效格数，实测 `1畫` 为 1 → 2 字 `一乙`、`2畫` 为 22 → 23 字、满页 `0x3B=59` → 60 字；超出的槽位一律显示 `''` 并 `disabled`）。
      - **键盘光标 `c = DG[0xA160]` 精确含义**（`nameGridStep`/`planNameGridPath` BFS 已真机核对）：`c=0` 結束、`c=1` 英數（切英数字元页）、`c=2` 決定、`c=5` 左移、`c=6` 右移、`c=7` 空格（`c=3,4,8,9` 占位无操作 UI 不画）；`c=10..29` 笔画分类 `['1畫'..'19畫','其他'][c-10]`（`MENU.DAT` R32，4 列×5 行竖排：实测 `c=10` 首字「一」、`c=11` 首字「丁」、`c=15` 首字「丞」）；`c=30..89` 5×12 字格（屏幕 `rect[c]` 为 `[32+col*16, …, 144+row*16, …]` 16px 格，`col=(c-30)%12`）；**`c=90` = `<<` 上一頁、`c=91` = `>>` 下一頁**（`rect[90]` 在左 `x=16`、`rect[91]` 在右下 `x=224`，代码 `0x266A jne` 已核实）。
      - **输入宏铁律**：字表用 `read_key`（`0FEA:3572` → `0x336C` → `0000:4054`）**不走 `key_raw`**，一律**严禁 `tapConfirmed` / `selectMenuItem`**；用串行 Promise 链 `nameGridActivate(targetC)`（`enqueueEpoch` 防排队取消互杀），单次 `tapKey(k,40)` 轮询 `0xA160` 到精确下标后**只发一次 `tapKey(ENTER,50)`**。`input.nameGridHighlightC` 固定目标高亮，`cancelMacro()` 递增 `nameGridQueueEpoch` 立即取消在跑与排队项。
    - **通用矩形标签版 `GridPicker`（`#grid-picker`，`model.gridPicker`）**：
      - **原版逐项高亮/鼠标命中矩形真源 `DG[0xBDCC + 8*i]`**（4 个 u16 `x0, x1, y0, y1`）：`menu_draw_items`（`0x39DA`）与各自定义 `character_select` 绘制函数都会写入；原版光标高亮函数 `0FEA:33D8`（`[0xA160]*8 + 0xBDCC`）与鼠标命中 `0x3513` 直接读它——所以 `rect[i]` 与线性下标 `i` 严格 1:1 对应，比 `charSelectTexts` 按 `caller` 分组猜标签可靠得多。
      - `buildGridPickerSnapshot`：`count` 支持 `1..64`、`cursor` 瞬态超界钳显示；矩形合法性（在 640×480 内非退化）与**两两重叠过半拒绝**（重合矩形对如开关行 0/1 走专用面板不走通用网格）校验；每格从去重后的 `this.screenGrid` 用 `formatEntriesOnRow` 读严格位于 `x∈[x0-2, xRight)`、`y∈[y0-3, y1)`（`xRight` 截断到同行下一格 `x0-1`，不串列、不吞上方表头）的非空文本，`disabled` 按 `0xA14C` 位；有效格数须满足阈值（`count<=6` 至少 `count-1` 且 ≥1，大网格 ≥60%）才采用，并用 `lastRectGridCells` **同 `mc` 粘性合并**保证 `cells` 下标集合与长度稳定。`cols` 取 `mlp.p` 支持多列、`escAllowed` 读 `0xA152 !== 0`；UI `#grid-picker` 外层 `section` key 固定 `'gridPickerPanelFixedOuterV2'`，按钮只在数量变化时调和，其余原地更新。排除域不变：港「補給」格窗 `inSupplyGridStack`、战斗格窗、`system_menu`（`環境設定` 走专用面板）、`saveLoad/newGame` 等仍保留原流程。
      - **覆盖成果与顺带修复**：市集 **`買進` 2 列商品价格表**（栈 `'1FD9:4D34'`，`P=2`、本港实测 9 件商品）油画网格 0 DOS，报价 `#yesno-bar` → 选船 `ListPicker` → 数量 `NumberPadDialog` → 真实买 1 件扣钱实测通过；`積載分配` 二层货品行（栈 `'0FEA:FE1D'`，前 5 行商品+数量）油画网格 → 油画数量键盘 → ESC 汇总 `yes_no_prompt` 全程 0 DOS；船塢配備船等单列网格亦走矩形标签。**同时根治了 `賣出` 在某船仅 1 种商品时 `GridPicker` 把表头「商品名 積載量 價格」错当第 0 项标签的 bug**（现在正确显示如 `'美術品 754 168'`）。
    - **三个专用面板（图形箭头/开关无文字或字模解码偏差，用精确栈帧特判，全在覆盖链 `numPadSnap` 后、`complexBlocker` 前，`uiOverlay` 子面板早分支单独挂载不叠侧栏/罗盘/对话泡）**：
      - **糧食分配滑条 `RatioPanel kind='food'`（`#ratio-panel`）**：栈精确返回 `'1FD9:0B93'` 且 `mc===4`（`1FD9:0B1F` 水/糧配額滑条，4 格是 16×16 左右三角无文字）。`水` 值读 `u8(DG[0x2E19])`、`糧食` 值读 `u8(DG[0x2E1A])`（0..100），`−/＋` 按钮 `dataset.c` 分别为 `0/1`（水减/加）与 `2/3`（粮减/加），点击调 `input.selectGridCell(c)`（内部 `mlp.P` 真实 `P=2` BFS + 单次 `tapConfirmed(ENTER)` 即交还；注意 `selectGridCell` 每次进入自增 `macroToken` 互斥，**快速无间隔连点只会完成最后一次**，逐项测试与正常使用按「点一下→等数值刷新→再点」节奏，面板本身保持开启不关闭），「完成 ESC」调 `input.closeCharacterSelectOnce()`（≥320ms 节流、确认 `character_select` 在栈才发一次真 ESC）。
      - **水手比例二层滑条 `RatioPanel kind='sailor'`（`#ratio-panel`）**：栈 `'0FEA:F3EB'` 且 `mc===6`（`0FEA:F3BA` 3 岗位滑条）。下标方向由 `0xF387` 核实：**偶数下标 `0/2/4` 是 `−1`、奇数下标 `1/3/5` 是 `＋1`**（比例此消彼长由内核维持），行 `r` 的 `minusC=2r, plusC=2r+1`；行标签固定 `['駕駛','瞭望','甲板']`，详情文本（如 `'23人: 50%'`）从 `rect[0].y0`（读 `0xBDCC` 首个矩形，勿误读成 `rect[2]`）按 `y∈[y0+7, y0+28)` 窄行带读 `screenGrid` 隔离本行详情，带 1.5s 粘性防重绘闪烁。
      - **`環境設定` 面板 `EnvSettings`（`#env-settings-panel`）**：栈精确返回 `'1FD9:17B3'` 且 `mc===10`（`1FD9:173F`，`P=2`）。`1FD9:1635` 核实：**`表示效果`** 下标 0/1 同效（`shr al,1`）翻转 **`DG[0xCA4]` 位 `0x01`**；**`BGM`** 下标 2/3 同效翻转 **`DG[0xCA4]` 位 `0x04`**（位为 1 = 开音乐）。`1FD9:16A2` 核实滑条（奇数下标加、偶数下标减）：**`滑鼠靈敏度`** `u8(DG[0xCA8])`（下标 4 `−`、5 `＋`，视觉范围 `0..4`）、**`海上移動值`** `u8(DG[0xCA9])`（6 `−`、7 `＋`，`0..10`）、**`海上速度`** `u8(DG[0xCA6])`（8 `−`、9 `＋`，`0..10`）。**屏幕 `OFF` 半角字模经 `koei_tw` 解码会出现 `'NEE E'` 偏差字，UI 绝不读屏字判状态**，只读上述 `DG` 位/字节，数值标签由内核改后实时更新。退出 `closeCharacterSelectOnce()` 回 4 项 `system_menu` 油画菜单。标题画面菜单的 `環境設定` 不走 `1FD9:173F`（`callers 1FD9:173F` 仅 `system_menu` 一处），不在本面板覆盖范围，仍按原回退显示。
    - **港口模拟小地图按用户拍板隐藏（2026-12-26）**：用户明确反馈「港口内的模拟小地图挡住太多内容，没有必要」——`uiOverlay` 城鎮 `isTown` 分支**不再挂载 `#town-minimap-wrap`**，`this.minimapCanvas` 与 `this.minimapCtx` 恒置 `null`（原有 `updateTownLiveElements` 判空自动跳过，80ms 小地图 2D 重绘一并停止）。保留建筑门图钉 `.hub-pin`、右侧 `#town-cmd-rail` 城內導覽门栏、主图主角光环与 `#town-eco-card` 生态卡。`buildTownMinimapWrap` 方法与 CSS 保留未挂载（便于日后需要时恢复），`nb3_all_wiring_test.py` 等旧脚本对小地图重叠判断均做了空值兼容。
    - **新面板与测试驱动工程教训（防未来踩坑）**：
      - **mock `obs` 兼容**：`model.ts` / `inputGate.ts` 调用 `Observer` 新增方法时必须写成**方法可选调用** `this.obs?.foo?.()`——`event_cg_live_test.py` 的 Node `model_unit` 单测给 `model` 传只实现部分方法的 mock `obs`，写成 `this.obs.foo()` 会在 0.5s 内抛 `TypeError` 使整个单测 FATAL。
      - **DOM 选择器细节**：`position: fixed` 元素的 `offsetParent` 按规范为 `null`，判可见要用 `getBoundingClientRect()` 宽高 > 0 且 `getComputedStyle` 非 `display:none`；`#facility-menu .menu-item` 在选中项内有 `▸` 箭头（`textContent` 变成 `'▸環境設定'`），脚本精确匹配标签须读 `.menu-item-label` 或剔除 `▸`/空白；`ESC` 关闭用 `closeCharacterSelectOnce()` 防双击连退两层。
      - **测试脚本严禁盲 Enter 与盲 ESC**：`PD.advance_until` 现跳过 `menu.open`/`yesNoPrompt`/`title`/`command_menu`/`system_menu` 与设施待画菜单（它只翻纯文本框，全部调用方目标都是 `townFree`）；`load_slot_fresh` 用安全「否/返回/纯文本框点击」轮询最多 50s，绝不调盲 Enter（曾因读档磁盘加载期盲 Enter 误点 `結束遊戲` 连环进标题）；审计 `safe_yes_click` 统一拒绝点击 `quit_to_title`（栈 `'1FD9:1813'`）或标题退出（`'0FEA:71AE'`）及「可以結束嗎？」的「是」；审计 `drive_until_back` 只在真 DOS 可见/持续 `interactive_dos` 时发 ≥1.4s 节流 `real_esc`（`transition` 帧绝不 ESC 打断刚打开的界面）；靠港分支从「已验证自由海面（`portIdx===0xFF && scene==='sea'`）→ 发起靠港 → `portIdx<0xFF`」判成功，绝不把重载后已在港内存档当靠港成功。
    - **F1 `航海圖` 即时高亮说明**：`activeMacroTarget` 高亮固定机制保持不变（F1 点第 7 项高亮序列 `[0,7]`、点即高亮不逐项爬）；菜单项多列/长距离移动在底层按 `P`/`DL` 真方向键快速走完，玩家看到的是目标项直接亮起。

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

# 3. 离线一致性自检（纯静态检查，不开模拟器；当前 90 项，含 QoL 零 RAM 写入/独立 qol DB/0x728 非价格表护栏；改内核/寻路/护栏前先跑）
python3 tools/dos_re/selftest.py

# 4. 生产构建冒烟（自动起 4173 vite preview；校验 /、/remaster/ 自动进 verified 标题、裸 /kernel/ 原版页、BridgeDriver 驱动内核页进里斯本与 F4 菜单）
python3 tools/dos_re/build_test.py              # 加 --skip-build 跳过重复构建

# 5. 重制版真机全流程 e2e（自动起 4175 vite preview，报告 out/remaster_e2e/report.json 与截图；串行依次跑）
python3 tools/dos_re/remaster_e2e_test.py                          # 全部四组：newgame, heroes, sea_battle, mobile
python3 tools/dos_re/remaster_e2e_test.py --skip-build --only newgame    # 可只跑某组排障：newgame / heroes / sea_battle / mobile

# 6. 全玩家菜单/港口全动作审计（专属 preview 4201 strictPort、进程组自清理、?nosave=1，零内存/零事件注入）
# 必须严格串行逐 part 跑（每次只跑一个 part）；输出 out/dos_ref/traces/player_audit_<part>.json 与 out/dos_ref/player_audit/ 截图
for part in hub doors_012 doors_345 doors_678 doors_9_11 cargo sea; do
  python3 tools/dos_re/full_player_audit.py --part "$part"
done
```

> **`full_player_audit.py` 报告结构补充**：`report["branches"]` 中大多数分支条目**没有 `ok` 字段**（只记 `returned: true` 与 `notes: [...okInMs=...]`，部分有 `ok`）；判全过应严格按上文的 `fatalException` 不存在、`len(defects)==0`、`memWriteCallsAtEnd==0`、`len(consoleErrors)==0`、`len(dosContexts)==0`（及分支总数 `36+23+13+11+12+5+33 = 133`、每分支 `returned is not False`）判断，**不要写 `all(b['ok'] for b in branches)` 把没 `ok` 键的成功分支误判成失败**。
>
> **`full_player_audit.py` 使用注意**：① 脚本自己起一个 **4201** `vite preview`（`--strictPort`）并在 `finally` 杀自己的进程组；跑之前确认 4201 无残留（`lsof -ti tcp:4201` 只清理本测试端口，绝不动 4173/5173/5199），用户已在跑的 4173 preview 不受影响。② **`main()` 会捕获未预期异常写进 `report["fatalException"]` 并返回退出码 0**——判通过不能只看 exit code，必须读 JSON 断言：`fatalException is None`（成功时该键不存在）、`len(defects)==0`、`memWriteCallsAtEnd==0`、`len(consoleErrors)==0` 与 `bundleSha256` 等于目标 sha。③ `memWriteCallsAtEnd` 是 `memWriteAudit.dgroupNonTeleportWrites`：脚本在 `load_slot_fresh` 时包装 `obs.mem.write` 记录全部调用，只把「地址精确为 `DGROUP+0xCB4` 且长度 8 字节」归为 `teleportBlockWrites`（城镇 `autoWalk` 瞬移授权写），其余任何落在 DGROUP 的写入计入 `dgroupNonTeleportWrites` 必须为 **0**；TS 重制层代码本身除 `writeTownPositionBlock` 外从不调用 `obs.mem.write`（观测 TSR 钩子安装发生在包装之前且自维护计数为 0）。④ 对 `kernelDesignNotes` 记录的原版强制选择循环（如 `F3`→`隊形變更` 的船只 `list_menu` ESC 恒重开），审计记 `exitViaFreshReload: true` 重载存档干净恢复，**不报产品 defect**；`dosContexts` 中每个上下文记 `gamepadMissingSamples`，凡持续露 DOS 的界面虚拟手柄必须可见。

### `remaster_e2e_test.py` 四组覆盖内容

| 组 | 覆盖内容 |
| :-- | :-- |
| `newgame`（开启浏览器存档） | `/` 自动直启 `MAIN.EXE`（跳过 `KOUKAI2`/`OPEN.EXE` 片头）进 verified 4 项标题（断言 `<20s`）→ UI 单击卡特琳娜卡一键默认名直达塞维利亚（断言 `<60s`、默认全名、全程零改名/确认弹窗）→ 瞬移点选进旅店（24h 营业，`<8s` 断言）→ 就寢到次日 08:00 → 瞬移点选打烊的占卜師门 11（落点距门 ≤4 格且原版拒入）→ 瞬移点选市集门 0 触发「桑多中尉」传闻（断言剧情停手不代翻）→ 玩家读完去门 7 司令部读完米邾羅主线 → 回市集进 4 项菜单 → 无船时買進/賣出禁用一致 → **物價打开油画 ListPicker 覆盖且无 DOS 回退** + 物理 ESC 回 → 物理 Tab 抽屉 → F4→功能→系統功能→儲存檔案 UI 存档 #10 并核对 IndexedDB → 刷新再启动读档恢复 → 0 error |
| `heroes` | 六主角各在独立上下文 `nosave=1` 经 UI 新游戏：单击角色卡直接以原版默认名开局（断言零改名/确认悬浮窗）→ 核对主角编号、母港编号与名称（里斯本/塞维利亚/伊斯坦堡/伦敦/阿母斯特丹/热那亚）→ 核对母港专属 `townBackdropKey` 与 `backdropKey` 一致、隔 1.6s 稳定、HTTP 200 → 点右侧导览栏（瞬移进门）进市集门触发开场剧情 → 收集剧情行并回到可玩状态 → 0 error |
| `sea_battle` | 载出厂 slot #7（柯钦）→ 瞬移进港 → 快速補給 100% 全艦隊水食拉齊回港顶菜单（27 项检查之一）→ 出航油画海图 → 罗盘西航 → F4 6 项菜单 → `#btn-dock-port` 靠港回港 → 再进港出航到白天 → F3 + 测试相邻舰队注入 → UI 戰鬥 → 序曲到 `battle_round` 注入邻格与水手 → 8 项菜单（首禁 `0x82`）→ UI 移動 + 朝向 → 攻擊 → 单挑（16 张精灵加载、默认名数据、招式卡打完）→ 战果命名/货舱分配/列表/数字键盘全部在油画控件走通回海面（0 DOS） → **航路直航专项：目的地面板与实时已发现标记（`+0x15&0x10`）完全一致、未發現港 API 拒绝、UI 点行真实航向巡航位移推进（18s 采样循环内像真人一样点掉 `#dialogue-box` 纯文本框——战后近海启航常在 3 秒内触发 `0FEA:912B` `print_message`→`490B`→`window_pop` 环境提示框，`seaPilot` 按规则 `boxWaiting` 自动暂停等玩家关框，测试若只被动 `snap` 会 16s 卡在暂停而误报 `moved=0/2`）、物理航向键立即接管取消**；全程 0 error；注入写入报告 |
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
python3 tools/dos_re/trade_qol_test.py            # 第0+1批贸易闭环专项（专属 4220 preview，?nosave=1，零内存/事件注入，20 项）：10类物价同步与買進标签价0偏差、报价三键含安全放棄、一键批量买/跨船按计划卖、食水税则框自动折叠、MAX/议价键盘助手
python3 tools/dos_re/save_backlog_qol_test.py     # 第2批快速存读档/时光备份/Backlog专项（专属 4226 preview，?nosave=1&backuptest=1 隔离上下文，8 项）：快速存槽/时光文件级恢复逐字节一致/金钱精确还原、Backlog 捕获搜索星标持久化、ESC 模态守卫
python3 tools/dos_re/sea_supply_qol_test.py       # 第3批海面与备航专项（专属 4228 preview，零测试内存注入，29 项）：SupplyPanel 資材/砲彈补满节点不变0重叠只增不减、CB1/CB2 风/洋流 HUD 一致、罗盘'5'海图、海图点港直航仅已发现港、巡航天气默认关开关与胶囊0重叠
python3 tools/dos_re/battle_duel_qol_test.py      # 第3批海战与单挑专项（专属 4229 preview，测试摆位注入全登记 report['injected']、应用内存写 total=0，13 项）：stepBattleCursorTo 到位不发 Enter、两段预览与真实画布两次点击确认、攻擊进真决斗、拉锯条与物理键 1/2/3 三键真出招
python3 tools/dos_re/quick_supply_test.py        # 快速补给真机验证（专属 4186 preview，零测试内存注入）：僅旗艦 50% 与全艦隊 100% 只增不减/1:1/范围/不碰資材砲彈/零重叠
python3 tools/dos_re/sea_flash_regression_test.py  # 开船防闪屏与双向 DOS 稳定性回归（专属 4187 preview，零测试内存注入）：物價改测油画 ListPicker 零 DOS，反向验证改为油画 `SupplyPanel` 4s 稳覆 0 DOS 掉落与 3s 零回闪、快速補給 100% 0 DOS 完成
python3 tools/dos_re/event_cg_live_test.py       # 剧情/事件 CG 油画接线专项（专属 4190 preview，42 项 Node 单测/资产/WebGL/真 TSR 断点/桌面与手机插图卡 DOM；含已登记并复原的临时 15B 8050 测试桩注入）
python3 tools/dos_re/nb3_all_wiring_test.py       # 全量 253 项 NB3 素材 M2 接线专项（专属 4192 preview，进程组自清理，56 项：14 单测 + 42 真机/DOM/WebGL；OIL 断言已同步 199）
python3 tools/dos_re/subui_oil_live_test.py        # 子界面油画化与 110 张新素材 M2 接线专项（专属 4196 preview，进程组自清理，32 项：8 Node 单测 + 24 真机/资产/WebGL/三视口 DOM；浏览器部分零内存注入、零事件注入）
python3 tools/dos_re/f1_info_oil_live_test.py       # F1 情報補完與列表宏可靠性專項（专属 4197 preview，进程组自清理，35 项）：人物/艦船雙欄 InfoViewer、油畫航海圖/日誌/海港地圖、槽 18 發現物 ListPicker→D1 卡→回列表、F2 GridPicker、四面板三視口；零内存/零事件注入
python3 tools/dos_re/naming_grid_oil_test.py      # 第 1+2 阶段命名与网格/滑条油画面板 + 隐藏小地图专项（专属 4206 preview，47 项，零内存/零事件注入，含被动 obs.mem.write 审计）：小地图三视口隐藏、船名改/取消与三视口、糧食/水手比例、環境設定全开关滑条、積載分配与 min>0 小键盘退出、賣出/買進真实买卖
python3 tools/dos_re/bridge_test.py              # 浏览器桥 vs Python tracer 差分 + 640KiB 直接内存逐字节对账
python3 tools/dos_re/hookdiff.py --keep --modes walk,bridge,hooked,tsr,hook:print_str,hooked@again   # 透明性差分（walk 必须被检出）
```

静态逆向工具（不启模拟器）：`exe_map.py`（`fn/callers/callees/dis/range`）、`fptr.py`（DGROUP 远指针表）、`ghidra/decomp.py`（`fn|grep|xref|callers|list`，数据在 `out/ghidra/`）、`xref.py`、`cgraph.py`、`ancestors.py`、`gen_hooks.py`。

---

### 2026-12-27 玩家体验优化全四批落地最终实测基线（当前生效基线：同一字节 `dist` sha，严格单模拟器串行）

> 当前生效 `dist/`（`npm run build` 含 `tsc --noEmit` 通过；全部真机测试结束后复跑 `selftest.py` **90 项全过** `all checks passed`）：入口 bundle `game/dist/assets/main-CU-5PffA.js`，**`sha256 = 642233c21e54824eecc28ec55791c89114912b9b62a323266794f153576b5d3e`**，整棵 `dist/` 文件树哈希（逐文件 sha256 排序汇总）`575cfd3be5e87147e59dcbb1cb4e159848359d9e045f7387aed3cf48cda917b1`。
> **同一字节 `dist` 验证方式**：先跑一条 23 步不中断严格串行流水线（每步前后硬断言 bundle 与 `dist` 树 sha 等于上述目标值，实测 23 步 `shaStable` 全为 true，其中 **21/23 步首轮一次通过**，耗时约 85 分钟）；其余两步 `audit_cargo` 与 `e2e` 仅因**纯测试驱动脚本时序缺陷**（`audit_cargo` 在菜单切换过渡帧盲 ESC 退掉買進后不重开；`e2e` 靠港循环把普通 2 项 `['是','否']` 靠港确认菜单当未知菜单发 ESC）修正测试脚本（**零 `game/` 代码改动**）后，在同一 `dist` 上各自独立串行重跑通过，两次重跑前后均硬断言 `bundleSha256` 与 `dist` 树 sha 逐字等于目标值。机器可读对账清单见 `out/dos_ref/traces/qol_same_sha_verification_manifest.json`（内嵌 `bundleSha256` 的报告全部断言与目标 sha 相等，其余报告由步骤前后 sha 硬断言保证）。
> 安全与原版边界：`MAIN.EXE` 在 `dos_game/`、`game/public/dos-game/`、`game/dist/dos-game/` 三处 sha256 仍逐字相等（`16392e537eff22374047f4a6b59917741faaef411cb4a658f065a38e1e9b4806`），`dos_game/` 零改动；7 个审计分部内嵌 `bundleSha256` 全等于目标 sha、`defects` 全 0、`dosContexts` 全 0、`memWriteCallsAtEnd` 全 0、`consoleErrors` 全 0、无 `fatalException`；`selftest.py` 新增「全部 `game/remaster` 模块零 RAM 写（瞬移只经 `autoWalk` 8 字节块）、`fsWriteFile` 只写 `GAME/KOUKAI2.DAT` 并逐字节校验、QoL 独立 IndexedDB `xiaowenz-sea2-qol` 与内核库 v1 隔离、`0x728` 非价格表、`tapNumpadKey` 用 `key_raw+key_code` 与 `Date.now()`、罗盘中心 `Key['5']`」等护栏全过。

| 校验项（全部针对 sha `642233c2…`） | 实测结果 |
| :-- | :-- |
| `selftest.py` | **90/90 全过**（exit 0，`all checks passed`；所有真机套件结束后复跑） |
| `remaster_e2e_test.py`（4175，`--skip-build`，原设计各组开关存档） | **93/93 通过**（`newgame` **27/27**、`heroes` **30/30**、`sea_battle` **27/27**、`mobile` **9/9**） |
| 其余 10 个基线回归套件（同 sha 串行，均首轮通过） | **245/245 通过**：`naming_grid_oil` **47/47**、`event_cg_live` **42/42**、`sea_flash_regression` **11/11**、`subui_oil_live` **32/32**、`f1_info_oil_live` **35/35**、`quick_supply` **16/16**、`battle_oil_zero_dos` **13/13**、`all_oil_zero_dos` **33/33**、`market_goods_oil` **7/7**、`sea_cruise` **9/9**；**11 个基线套件合计 338/338 全过** |
| `nb3_all_wiring_test.py`（4192，含 B5/B6 结局与退出剧场全链路） | **56/56 通过**（首轮一次通过：`game_over(0x0F)` 通关 `localE=0x100`/`seq=4` 锁存与 10s 50 帧采样 0 DOS 露出、`game_over(0x80)` `exit(0)` 退出剧场 `seq` 不变、B2 90 背景三视口 12 图钉 0 重叠且小地图按现行规范隐藏） |
| 新增 4 个 QoL 专项（`trade_qol` 4220、`save_backlog_qol` 4226、`sea_supply_qol` 4228、`battle_duel_qol` 4229） | **70/70 全过**（全部在流水线首轮一次通过）：`trade_qol` **20/20**（10 类物價同步与買進标签价 0 偏差、报价三键与「否→議價輸 0」安全放棄 0 扣款、原生 `PageUp` MAX 回显精确、買 1 标签/实扣分毫不差、`buyCart` 与跨船计划卖、税则客套自动折叠）；`save_backlog` **8/8**（快速存读档宏、文件层时光恢复逐字节校验后金钱精确还原、Backlog 搜索/星标/持久化与 ESC 模态守卫）；`sea_supply` **29/29**（SupplyPanel 資材/砲彈只增不减補滿、节点身份不变与三面板 0 重叠、CB1/CB2 风/洋流 HUD 位段一致、罗盘 `'5'` 海图、海图模态仅 46 已发现港与点港起巡航、天气略过默认关开关）；`battle_duel` **13/13**（`stepBattleCursorTo` 精确到位不发 Enter、两段预览与真实画布两次点击确认、`攻擊` 进真决斗、拉锯条与物理键 `1/2/3` 三键真出招、应用非测试 RAM 写 `total=0`） |
| `full_player_audit.py` 7 分部（4201，严格串行） | **133/133 分支全达成**：`hub` **36**、`doors_012` **23**、`doors_345` **13**、`doors_678` **11**、`doors_9_11` **12**、`cargo` **5**、`sea` **33**；7 分部 `defects=0`、`dosContexts=0`（合计 0 DOS 上下文）、`memWriteCallsAtEnd=0`、`consoleErrors=0`、`fatalException` 全空、`bundleSha256` 全匹配 |

### 2026-12-26 全场景隐藏 DOS 页与首城零闪屏实测基线（历史基线 `92bbda7b…`，当前生效基线见本节最新上方表格）

> 当前生效 `dist/`（`npm run build` 含 `tsc --noEmit` 通过；最终测试结束后 `selftest.py` 复跑 `all checks passed`）：bundle `game/dist/assets/main-D8LXBVye.js`，**`sha256 = 92bbda7bf1711f5b55caca0c3d4483e5c9ba4715cb2e2e5a59d3661d692f3fdb`**。
> 全部 19 项校验在**这一份字节不变的 `dist`** 上完成并全过：其中 18 项在一次严格串行编排（编排脚本每步前后硬断言 sha256 相等且等于目标 sha）中一次通过；`sea_flash_regression_test.py` 在该串行批次中因「物價 DOM 未挂载即 JS click 点空（`fbFrames=0` 零 DOS，纯点击时序）」失败后，修正测试为「等 4 个 `.menu-item` DOM 就位后 Playwright 真实点击、顶菜单下最多重试一次」并**在不重建 `dist` 的前提下单独重跑**，实测运行前后 `sha256` 逐字相等（`SHA_BEFORE = SHA_AFTER = 92bbda7b…`）且 **11/11 通过**。`remaster_e2e_test.py` 在该固定 sha 上 **93/93 一次通过**（子组精确 `27+30+27+9`）。机器可读汇总清单见 `out/dos_ref/traces/final_same_sha_verification_manifest.json`。
> 安全与原版边界：`MAIN.EXE` 在 `dos_game/`、`game/public/dos-game/`、`game/dist/dos-game/` 三处逐字节一致（`sha256 = 16392e537eff22374047f4a6b59917741faaef411cb4a658f065a38e1e9b4806`），`dos_game/` 零改动；7 个审计分部 `memWriteCallsAtEnd` 全部 **0**、`dgroupNonTeleportWrites` / `otherOutsideDgroupWrites` 全部 **0**、`consoleErrors` 全 0、无 `fatalException`；`selftest.py` 的「8 字节瞬移块写入护栏」与内核零改动检查全过。

| 校验项（全部针对 sha `92bbda7b…`） | 实测结果 |
| :-- | :-- |
| `selftest.py` | **全部通过**（exit 0，`all checks passed`；串行批次首步与全部套件结束后各复跑一次均过） |
| `remaster_e2e_test.py`（4175，按原设计各组开关存档） | **93/93 一次通过**（`newgame` **27/27**、`heroes` **30/30**、`sea_battle` **27/27**、`mobile` **9/9**；存档槽 #10 写入+IndexedDB 字节一致+重载读回通过；首城市集门剧情瞬移不代翻验证通过；战利品全段 0 持续 DOS；UI 航路行直航与物理键接管通过；手机油補給 SupplyPanel 手动虚拟手柄驱动内核光标且 0 DOS） |
| `all_oil_zero_dos_test.py`（**4212**，33 项检查，**零测试内存/事件注入**） | **33/33 通过**（卡特琳娜与奥托点卡到首城 `townFree`+5s `dosTicks/cssTicks/intDosTicks` 全 0；補給 `SupplyPanel` RAM 行一致、三视口 0 重叠全在屏内、手动裝/卸/取消/模式切换/快速補給整段 `0` DOS 且 `0` `interactive_dos`；出航真 `yes_no_prompt`→否、F2 水手/積載 GridPicker、隨身物、賭博大廳+21点+骰子含 5 骰保留油画 GridPicker 均回城 0 DOS；海上 F1/登陸/隨身物、`quit_to_title` 与标题環境設定 0 DOS；被动内存审计非瞬移写 0、0 console error） |
| `battle_oil_zero_dos_test.py`（**4216**，13 项检查） | **13/13 通过**（海战 8 项指令菜单与移動六边形选格 `battleIso` 油画方向钮移动光标并 ESC 返回全程 0 DOS/CSS 透明度帧；`信 號` 3 路旗号油画 GridPicker 点选由内核翻转 `+0xC` 的 `0x04` 位（RAM `34→38`）并实时更新标签、ESC 返回 8 项菜单 0 DOS；其余情报/作戰/停船/隨身物/攻擊均 0 DOS；`appWrites.total=0`，仅 5 次已登记测试注入；sha 前后稳定、0 error） |
| `market_goods_oil_test.py`（**4217**，7 项检查，**零 RAM 注入**） | **7/7 通过**（市集買進油画 2 列 GridPicker 带图标与内核屏显价格，点第 1 项报价数字与标签一致，买进 1 单位「标签价 == 报价 == 实扣金」（实测三者均 `18`，`4096275→4096257`）后回油画网格；返回市集 [ESC] 回 4 项顶菜单；賣出 `ListPicker` 油画覆盖并回市集；整段 `dos=0, css=0`；0 非瞬移内存写） |
| 既有 7 个回归套件合计（同 sha） | **276/276 通过**：`naming_grid_oil` **47/47**、`remaster_e2e` **93/93**（见上行）、`event_cg_live` **42/42**、`sea_flash_regression` **11/11**、`subui_oil_live` **32/32**、`f1_info_oil_live` **35/35**、`quick_supply` **16/16**；加本轮新增 `battle_oil` 13/13、`all_oil` 33/33、`market_goods` 7/7 与 `sea_cruise` **9/9**，12 套件合计 **338/338 全过** |
| `quick_supply_test.py`（4186） | **16/16 通过**（油画 `SupplyPanel` 上快速補給 100% 全艦隊水食拉齊、面板与补给条零重叠、`返回港菜單 [ESC]` 干净回港 3 项菜单） |
| `sea_flash_regression_test.py`（4187，同一 sha 重跑确认） | **11/11 通过**（物價油画 ListPicker 与 `fbFrames=0`、ESC 回城 3s 零回闪、油画 `SupplyPanel` 4s 稳覆 0 掉落、`SupplyPanel` ESC 回港菜单 3s 零回闪、快速補給 100% `done` 零 DOS、出航、海面 35s rAF 采样 `show-fallback/transition-dim` 全 0；0 console error） |
| `sea_cruise_test.py`（4182，零测试内存注入） | **9/9 通过**（全程真实航向键直航与自动靠港） |
| `full_player_audit.py` 7 分部（4201，严格串行） | **133/133 分支全达成、0 defect、0 `notOkBranches`**：`hub` 36、`doors_012` 23、`doors_345` 13、`doors_678` 11、`doors_9_11` 12、`cargo` 5、`sea` 33；**`dosContexts` 7 个分部全部 `0`（合计 0，旧基线尚有 12 个 DOS 上下文）**；每份报告内嵌 `bundleSha256` 逐字等于 `92bbda7b…`，`memWriteCallsAtEnd` 全 0、`consoleErrors` 全 0、`fatalException` 全空 |

### 2026-12-26 第 1+2 阶段命名/网格/滑条油画面板、隐藏港口模拟小地图与栈桥脱困修复实测基线（历史基线 `0c665c8f…`，已被上方 `92bbda7b…` 取代）

> 历史构建（当时生效，现已被上方 `92bbda7b…` 取代）`dist/`（当时 `selftest.py` 与 `npm run build` 通过）：入口 bundle `game/dist/assets/main-yZ-65vtQ.js`，**`sha256 = 0c665c8f4ce3a29808135891c0b46608507d1e451fdc18b027d4425ce2042a36`**。下列 14 个串行执行步骤（7 个回归套件共 276 项检查 + 7 个审计 part 共 133 分支）全部在**同一个字节 sha256** 上**首轮一次通过、零重跑**（每步前后硬断言 bundle sha 不变，测后复验 `dist` sha 仍未变；`naming_grid_oil` 与 `f1_info` 报告内嵌 `bundleSha256` 精确匹配，其余未内嵌 sha 字段的报告由每步前后 sha 硬断言与 preview 直读磁盘 `dist` 确认），另有 `sea_cruise_test.py` 也在同一 sha 上独立验证 9/9 全过。`MAIN.EXE` 在 `dos_game/`、`game/public/dos-game/`、`game/dist/dos-game/` 三处逐字节一致（sha `16392e53…`），`git status --short dos_game` 为空，`dos_game/`、TSR、`hooks.json` 均未改动；用户 `4173` preview 与 `5173`/`5199` 未触碰，测试端口无残留进程。`e2e` 测试驱动仅改 Python 巡航采样循环（18s 内像真人一样关闭 `#dialogue-box` 环境纯文本框），不改任何游戏代码与 `dist`。

| 校验 | 结果（全部同一 sha `0c665c8f…`） |
| :-- | :-- |
| `selftest.py` | **82/82 通过**（exit 0，`all checks passed`；全部模拟器套件结束后复跑仍 82/82） |
| `npm run build`（`tsc --noEmit` strict + `vite build`） | **0 error / exit 0**（产物 `main-yZ-65vtQ.js`） |
| `naming_grid_oil_test.py`（专属 **4206**） | **47/47 通过**（141.3s，`allPass=true`，报告内嵌 `bundleSha256` 匹配；`injected=[]`、`testEventBusInjections=[]`、被动 `mem.write` 记录总调用仅 2 次且均为授权 8 字节瞬移块、`nonTeleportDgroupWrites=0`、`consoleErrors=0`。覆盖小地图三视口隐藏、船名 `夢號→一乙號` 改名/取消保留原名/左右移光标与固定外层 DOM 复用、糧食比例 ±1 精确复原、水手比例 L2 滑条、`環境設定` 2 开关 3 滑条全改回、積載分配货品网格与 `min>0` 小键盘输 `min` 安全退出、市集 `賣出` 表头标签 bug 修复与 `買進` 2 列网格真实成交） |
| `remaster_e2e_test.py --skip-build`（独立串行四组，4175） | **93/93 首轮通过**（460.9s，`report.json` `passed=93,total=93`：`newgame` 27、`heroes` 30、`sea_battle` 27、`mobile` 9；战后海路直航专项 `target=麻六甲 moved=30 dStart=158 minD=146 ambientBoxesClosed=1`；`sea_battle_injections` 3 项照常登记，0 console/page error） |
| `full_player_audit.py --part hub`（专属 **4201**） | **36 分支、0 defect、0 console error**（204.3s；`teleportBlockWrites=0`、`dgroupNonTeleportWrites=0`、`injected=0`；2 个 DOS 上下文 5 采样全部手柄在屏 `gamepadMissingSamples=0`：`F2 水手編組/F2 積載分配` 部分分配帧与 `F4 隨身物`；`kernelDesignNotes=1`） |
| `full_player_audit.py --part doors_012` | **23 分支、0 defect、0 console error**（175.6s；`teleportBlockWrites=6`、非瞬移写 0；**`船名變更` `dosMs=0` 全油画字表选字（`cur 10->30, cc 0->1`）并退出回改造/顶菜单**；仅剩 `酒店[5] 賭博` 子画面 2 上下文 3 采样 DOS 且手柄 0 缺失；`kernelDesignNotes=1`：`造新船` 材質列表 ESC 强制重开属原版规则，走干净重载） |
| `full_player_audit.py --part doors_345` | **13 分支、0 defect、0 console error**（58.5s；`teleportBlockWrites=4`、非瞬移写 0；DOS 3 上下文 3 采样全部手柄在屏，为港出航水食表子画面与港 `補給` 格窗本体（后者为用户拍板保留规格）） |
| `full_player_audit.py --part doors_678` | **11 分支、0 defect、0 console error**（79.8s；`teleportBlockWrites=4`、非瞬移写 0；**0 DOS 上下文**；银行存/提真钱差值与皇宫等全油画路径通过） |
| `full_player_audit.py --part doors_9_11` | **12 分支、0 defect、0 console error**（197.7s；`teleportBlockWrites=55`、非瞬移写 0；**0 DOS 上下文**；靠真实航海推钟到 18 时测占卜師 11，零时钟注入） |
| `full_player_audit.py --part cargo` | **5 分支、0 defect、0 console error**（53.6s；`teleportBlockWrites=4`、非瞬移写 0；**0 DOS 上下文**；市集 `賣出` 油画网格成交 `677121→677289`（`+168`）、`買進` 2 列油画价格网格→报价是→选船列表→数量键盘 `1` 真实扣款 `677289→677259`（`-30`）、`投資` 取消钱不变 `677259→677259`） |
| `full_player_audit.py --part sea` | **33 分支、0 defect、0 console error**（414.9s；`teleportBlockWrites=1`、非瞬移写 0；罗盘北/東北/東航向全中、`停船` 翻转、**`海->靠港` 第 3 次尝试真实 `dockedBackToPort=true` 回港 `endPortIdx=1`**；5 个 DOS 上下文 8 采样全部手柄在屏；`kernelDesignNotes=1` 为 `隊形變更` 船只列表 ESC 重开） |
| **全玩家审计合计** | **7 部分 133 分支全部达成、0 defect、0 fatalException，`memWriteCallsAtEnd` 合计 0（74 次内存写全部是 8 字节授权瞬移块，`dgroupNonTeleportWrites` 全 0），`injected`/`testEventBusInjections` 全 0，`gamepadMissingSamples` 合计 0（12 个 DOS 上下文、19 次 DOS 采样全部有黄铜手柄），3 处 `kernelDesignNotes` 均有机器码依据** |
| `f1_info_oil_live_test.py`（专属 **4197**） | **35/35 通过**（106.5s，`allPass=true`，报告内嵌 `bundleSha256` 匹配，零内存/零事件注入） |
| `sea_flash_regression_test.py`（专属 **4187**） | **11/11 通过**（88.0s，`all_pass=true`） |
| `quick_supply_test.py`（专属 **4186**） | **16/16 通过**（26.0s，`all_pass=true`） |
| `subui_oil_live_test.py`（专属 **4196**） | **32/32 通过**（57.9s，`allPass=true`，`injected=0`、`testEventBusInjections=0`） |
| `event_cg_live_test.py`（专属 **4190**） | **42/42 通过**（101.1s，`allPass=true`；含套件自身约定并已复原的 8 个内存测试桩注入与已登记 `testEventBusInjections`） |
| **7 个回归套件合计（14 个串行步骤之一部分）** | **47 + 93 + 42 + 11 + 32 + 35 + 16 = 276 / 276 首轮全过**（另加 7 个审计 part 共 133 分支 0 defect） |
| `sea_cruise_test.py`（专属 **4182**，同 sha 独立实测） | **9/9 通过**（`all_pass=true`，全程真实按键零测试内存注入；从柯欽出航落点 `(630,562)` **5.2s 已驶出栈桥湾到 `(677,591)`**，**49.7s 自动靠港入麻六甲** `arrived_port=86`、`phase='arrived'`，全程真实航速 37 节） |

---

### 2026-12-26 全玩家菜单/港口全动作逐项审计修复与 EBP 链菜单宏基线（历史基线 `fda4f53d…`，现仅作历史参考）

> 历史构建 `dist/`（`selftest.py && npm run build` 通过）：入口 bundle `game/dist/assets/main-BuC9yA6O.js`，**`sha256 = fda4f53d53b9183f1214a80eb46d73574d282bbde6536739295c962e11c860f7`**。下列所有套件均在**同一个字节 sha256** 上串行实测通过（7 份审计 JSON 各自记录 `bundleSha256 == fda4f53d…`，回归日志/报告同步核对，测后 `dist` sha 未变）。`MAIN.EXE` 在 `dos_game/`、`game/public/dos-game/`、`game/dist/dos-game/` 三处逐字节一致，`git status --short dos_game` 为空；TSR、`hooks.json`、`dos_game/` 均未改动。用户 4173 上的 preview 未触碰。未在本 sha 重跑的旧套件（`build_test.py`、`nb3_all_wiring_test.py`、`scene_test.py`、`heroes_test.py`、`battle_test.py` 等）**不**计入本基线。

| 校验 | 结果（全部同一 sha `fda4f53d…`） |
| :-- | :-- |
| `selftest.py` | **82/82 通过**（exit 0，`all checks passed`；代码测试全部结束后复跑仍 82/82） |
| `npm run build`（`tsc --noEmit` strict + `vite build`） | **0 error / exit 0** |
| `full_player_audit.py --part hub`（专属 **4201**） | **36 分支、0 defect、0 console error**（194.7s；`injected=0`、`testEventBusInjections=0`、`memWriteCallsAtEnd=0`、`teleportBlockWrites=0`；DOS 上下文 4 种 8 采样、`gamepadMissingSamples=0`；`kernelDesignNotes=1`：`Town F3[3] 隊形變更` 强制选船列表 ESC 重开属原版规则，走干净重载） |
| `full_player_audit.py --part doors_012` | **23 分支、0 defect、0 console error**（161.6s；`teleportBlockWrites=8`、`memWriteCallsAtEnd=0`；DOS 上下文 2 种 4 采样、手柄 0 缺失，为酒店/船厂设施子画面与船名 `name_grid` 完成按钮路径） |
| `full_player_audit.py --part doors_345` | **13 分支、0 defect、0 console error**（61.4s；`teleportBlockWrites=4`、`memWriteCallsAtEnd=0`；DOS 上下文 3 种 3 采样、手柄 0 缺失） |
| `full_player_audit.py --part doors_678` | **11 分支、0 defect、0 console error**（80.1s；`teleportBlockWrites=4`、`memWriteCallsAtEnd=0`；**0 DOS 上下文**；银行真实存 `1` 金现金 `-1`、提 `1` 金现金 `+1` 通过） |
| `full_player_audit.py --part doors_9_11` | **12 分支、0 defect、0 console error**（135.9s；`teleportBlockWrites=30`、`memWriteCallsAtEnd=0`；**0 DOS 上下文**；靠真实航海把时钟推到 ≥16 时后测占卜師 11，零时钟注入） |
| `full_player_audit.py --part cargo` | **5 分支、0 defect、0 console error**（54.5s；`teleportBlockWrites=4`、`memWriteCallsAtEnd=0`；市集 `賣出` 加钱与 `買進` 报价「是」→ 选船 → 数量 `1` 扣钱真实成交，`投資` 否退出钱不变；仅 `market\|character_select` 商品价格网格 1 个 DOS 采样且手柄在屏） |
| `full_player_audit.py --part sea` | **33 分支、0 defect、0 console error**（199.9s；`teleportBlockWrites=1`、`memWriteCallsAtEnd=0`；罗盘 `北/東北/東` 航向字节全中，`停船` `0x1005` 位 `0x20` 翻转 + 信息框关闭验证，`靠港` 成功入港；DOS 上下文 7 种 11 采样、手柄 0 缺失；`kernelDesignNotes=1` 同为 F3 `隊形變更`） |
| **全玩家审计合计** | **7 部分 133 分支，0 defect，`memWriteCallsAtEnd` 合计 0（51 次内存写全部是 8 字节授权瞬移块），`injected`/`testEventBusInjections` 全 0，`gamepadMissingSamples` 合计 0（27 个 DOS 采样全部有黄铜手柄），2 处 `kernelDesignNotes` 均有机器码依据** |
| `remaster_e2e_test.py --skip-build`（独立串行全量四组） | **93/93 通过**（`out/remaster_e2e/report.json` `passed=93,total=93`，汇总耗时约 `483.0s`，exit 0；`sea_battle_injections` 照常登记；含修好的 `follow_door_episode` 街道 `boxWaiting` 翻页） |
| `f1_info_oil_live_test.py`（专属 **4197**） | **35/35 通过**（`allPass=true`，`passed=35,total=35`，零内存/零事件注入，报告 sha 前缀 `fda4f53d53b9183f`） |
| `sea_flash_regression_test.py`（专属 **4187**） | **11/11 通过，连续两次独立运行全过**（两次 `rc=0`，`all_pass=true`，各约 86s；物價油画 ListPicker 物理键 0 DOS、港補給真 DOS 稳露不掉、海面 35s 零闪） |
| `quick_supply_test.py`（专属 **4186**） | **16/16 通过**（`checks` 长度 16，`all_pass=true`，exit 0） |
| `subui_oil_live_test.py`（专属 **4196**） | **32/32 通过**（`checks` 长度 32，`allPass=true`，`injected=0`、`testEventBusInjections=0`） |
| `event_cg_live_test.py`（专属 **4190**） | **42/42 通过**（`checks` 长度 42，`allPass=true`；按套件自身约定含 8 个已复原内存测试桩注入与 7 条纯 JS 事件注入，`testEventBusInjections` 已登记） |
| **本轮回归合计（不含审计分支）** | **93 + 35 + 11 + 16 + 32 + 42 = 229 / 229 通过**（`sea_flash` 11 项额外再独立复跑一次也 11/11） |

---

### 2026-12-25 菜單/列表選擇即時高亮與列表深重繪穩定覆蓋最終基線（字节级同一份 `dist/`，独立严格串行）

> 該輪（2026-12-25）基線構建 `dist/`（`selftest.py && npm run build` 通过）：入口 bundle `dist/assets/main-PmT2biKi.js`，**`sha256 = 9c951986a8e3fe6ec3dc050b6a3efc533c6f1507785b7c61529750a91ab815d2`**。下表全部套件均在**同一个字节 sha256** 上串行实测通过（测前测后及全量 e2e 前后 sha256 完全一致）。`MAIN.EXE`、`dos_game/`、`hooks.json`、TSR 均未改动。注：本轮曾有一轮 e2e 在战后续跑的海路直航位移子项出现 `moved=0`（战后近海起锚环境相关，与海战逻辑及菜單宏無關，直航由 `seaPilot` 直接發羅盤鍵），同一 sha 不改任何代碼独立复跑全量 e2e **93/93 全过**。

| 校验 | 结果 |
| :-- | :-- |
| `selftest.py` | **82/82 通过**（exit 0，测后复跑仍 82/82） |
| `npm run build`（`tsc --noEmit` strict + `vite build`） | **0 error / exit 0** |
| `remaster_e2e_test.py --skip-build`（独立串行全量四组） | **93/93 通过**（`newgame` **27/27** + `heroes` **30/30** + `sea_battle` **27/27** + `mobile` **9/9**，444.0s，exit 0；`sea_battle_injections` 3 条登记于 `out/remaster_e2e/report.json`） |
| `f1_info_oil_live_test.py`（专属 **4197**，零内存/零事件注入） | **35/35 通过**（`allPass=true`，exit 0，108.2s；`injected=0`、`testEventBusInjections=0`、`obs.mem.write` 0 调用、金钱零变化、四面板三视口 0 越界 0 HUD 重叠；报告内 sha256 前缀 `9c951986…`） |
| `subui_oil_live_test.py`（专属 **4196**） | **32/32 通过**（`allPass=true`，exit 0，`injected=0`，`testEventBusInjections=0`） |
| `sea_flash_regression_test.py`（专属 **4187**） | **11/11 通过**（`all_pass=true`，exit 0，`injected=0`；物價 ListPicker 物理 DOWN 後仍 0 DOS 幀、港補給 DOS 格窗穩露 0 掉落、海面 35s 零閃） |
| `quick_supply_test.py`（专属 **4186**） | **16/16 通过**（exit 0，`allPass=true`，`injected=0`） |
| `build_test.py --skip-build` | **PASS**（exit 0） |
| `event_cg_live_test.py`（专属 **4190**） | **42/42 通过**（`allPass=true`，exit 0；8 注入已复原，7 条纯 JS 注入） |
| `nb3_all_wiring_test.py`（专属 **4192**） | **56/56 通过**（`allPass=true`，exit 0；6 注入已复原） |

**即時高亮與速度專項實測（同代码链）**：F1 點第 7 項「航海圖」的 `.menu-item.selected` 15ms 高頻採樣序列為 **`[0, 7]`**（無任何 1..6 中間高亮），菜單從點擊到關閉執行 **421ms**、航海圖油畫面板 **551ms** 出現；人物情報點第 5 行的 `.iv-row.selected` 序列為 **`[0, 5]`**。

### 2026-12-25 子界面油画化与 110 张补充 NB3 素材 M2 接线回归实测（字节级同一份 `dist/`，独立严格串行）

> 本轮实测共用的生产构建 `dist/`（标准 `npm run build`，`tsc --noEmit` strict + `vite build` exit 0）：入口 bundle `dist/assets/main-D3r5eWUr.js`，**`sha256 = 618142f526141b467924988ef6df8e29bba870a37caebe4a1b466907d8252434`**（已用 sha256 对账确认下列全部测试跑的是同一字节文件；测前测后 `selftest` 均 exit 0，末尾补跑的 R1 为纯离线资产核验）。未改任何游戏规则、`MAIN.EXE`、`hooks.json`、`UW2TRACE.COM`、`dos_game/`（`MAIN.EXE` 在 `dos_game`/`public`/`dist` 三处 sha256 完全一致）。全程未跑 `build:pages`，用户的 4173 preview 保持运行并直接 serve 该 `dist/`（HTTP 200）。

| 校验 | 结果 |
| :-- | :-- |
| `selftest.py`（离线静态护栏） | **82/82 通过**（exit 0；8 字节位置块白名单、禁词护栏、密码框与 2s 保险阀全过） |
| `npm run build`（`tsc --noEmit` strict + `vite build`） | **0 error / exit 0**；`dist` mtime 晚于全部 `kernel/`、`remaster/` 源文件，1063 个 WebP 与 `gamble_hall` POM 均已拷贝进 `dist/` |
| 离线资产 `--verify`（`process_nb3_all_remaining.py`） | 新 110 项 `--catalog tools/pixel_prep/nb3_subui_refs/catalog.json --verify --batch all --require-all` **110/110**（`missing=0, bad=0, strayPng=0`）；旧默认 catalog **251/251** 与 `r1_touchup` **2/2** 同轮全过；`public` 共 **1063 WebP / 0 PNG** |
| `subui_oil_live_test.py`（新专项，专属 preview **4196**，进程组自清理） | **32/32 通过**（`allPass=true`，exit 0；8 项 Node 单测 + 24 项浏览器/真机/WebGL/三视口检查）。含 112 个新 WebP HTTP 200 `image/webp` + 全量 `Image.decode`、gamble_hall 真 WebGL POM 渲染；门导览图标全部解码；F1 主公情報油画多栏报表全程 0 DOS 帧；船厂修理 ListPicker 选船→报价（「修理這條船需要220枚金幣，怎麼樣？」）油画是/否框、取消后**金钱分文不变**；船厂改造非顶 4 项子菜单油画；银行数字键盘（`12`→清零→`7` 回显精确、取消后存款 0 变动）；赌馆 `gamble_hall` POM 背景；ListPicker/NumberPadDialog 三视口 0 越界 0 HUD 重叠。**`injected` 0 条、`testEventBusInjections` 0 条，`nosave=1` 全程**。报告 `out/dos_ref/traces/subui_oil_live_test.json` |
| `sea_flash_regression_test.py`（专属 4187，已同步新覆盖预期） | **11/11 通过**（exit 0，**零测试内存注入**）：市集物價油画 ListPicker 3s 0 DOS 帧、ESC 回城 3s 0 回闪；保留 DOS 的港补给格窗 4s 稳露 276/276 帧 0 掉落、ESC 回港 3s 0 回闪；快速补给 100% `done` 与出航；海面 35s 1403 帧 `noSeaActive=0 / dimFrames=0 / fbOn=0 / maxDosOpacity=0`；0 error。报告 `out/dos_ref/traces/sea_flash_regression.json` |
| `build_test.py --skip-build` | **PASS**（exit 0；复用 4173 现有 preview 测试，三入口相对路径，`/` 与 `/remaster/` 进 verified 标题，裸 `/kernel/` 无 observer，BridgeDriver 进里斯本与 F4） |
| `quick_supply_test.py`（专属 4186） | **16/16 通过**（exit 0，`all_pass=true`，零测试内存注入；证明油画小键盘探针未干扰 `quickSupply` 格窗/购买键盘宏） |
| `event_cg_live_test.py`（专属 4190，断言同步 OIL 199） | **42/42 通过**（exit 0，`allPass=true`）。测试桩注入 8 条登记 `codeRestored` 全 true，`testEventBusInjections` 7 条纯 JS，0 error。报告 `out/dos_ref/traces/event_cg_live_test.json` |
| `nb3_all_wiring_test.py`（专属 4192，断言同步 OIL 199） | **56/56 通过**（exit 0，`allPass=true`；D1 发现物卡三视口与对话框/小地图/导览栏恢复全 0 重叠；注入 6 条登记并 `codeRestored` 全 true，0 `testEventBusInjections`）。报告 `out/dos_ref/traces/nb3_all_wiring_test.json` |
| `remaster_e2e_test.py --skip-build`（独立全量四组一次串行） | **93/93 通过**（`newgame` **27/27** + `heroes` **30/30** + `sea_battle` **27/27** + `mobile` **9/9**，耗时 **447.0s**，exit 0，0 console/page error）。`newgame` 物價改测油画 ListPicker（7 行全有重建文字与图标、ESC 干净返回），`mobile` DOS 虚拟手柄测试改用保留 DOS 的港补给格窗（光标 0→4）；`sea_battle` 战后命名/货舱分配/列表/数量键盘现已全部在油画面板走通（`FA9D` 分配列与战利品 `list_menu` 均油画化），0 DOS。`sea_battle_injections` 3 条照旧登记于 `out/remaster_e2e/report.json` |

### 2026-12-25 全量 NB3 素材 M2 接线 + ENDIPC 结局/退出剧场 + 菜单宏加固回归实测（字节级同一份 `dist/`，严格串行）

> 本轮实测共用的生产构建 `dist/`（标准 `npm run build`，未跑 `build:pages`）：入口 bundle `dist/assets/main-CByo6Rga.js`，**`sha256 = ff98c1328af29d28f321057e1dc8ec35be107f44dede2fe4e6923b2e1e3eb322`**（已用 sha256 对账确认 `nb3_all_wiring_test`、`build_test`、全量 `remaster_e2e` 与 `event_cg_live_test` 跑的是同一字节文件；`selftest` 在测前测后均 exit 0）。`scene_test.py` 是在 `observe.ts` 定稿后、仅后续改过 `remaster/inputGate.ts` 的中间构建上跑的，`observe.ts` 与 `/kernel/` 加载内容此后零变化。

| 校验 | 结果 |
| :-- | :-- |
| `selftest.py`（离线静态护栏） | **82/82 通过**（exit 0；8 字节位置块白名单、`main.ts` 密码/2000ms 保险阀、禁词导入护栏全过） |
| `npm run build`（`tsc --noEmit` strict + `vite build`） | **0 error / exit 0**；`dist` mtime 晚于全部 `kernel/`、`remaster/` TS 源文件，`dist/dos-tools/endipc.com` 274B 与全部新 WebP 均已拷贝进 `dist/` |
| `process_nb3_all_remaining.py --verify` | `--verify --batch all --require-all` **251/251 通过**（`selected=251, checkedOk=251, missing/bad/strayPng=0`）；`--batch r1_touchup --allow-overwrite` **2/2 通过**；目录共 **951 WebP / 0 PNG** |
| `nb3_all_wiring_test.py`（新专项，专属 preview **4192**，进程组自清理） | **56/56 通过**（14 Node 单测 + 42 浏览器/真机检查，`allPass=true`，exit 0，耗时 ~118s；0 console/page error）。含：453 个目录内 WebP 全量 HTTP 200 `image/webp`、153 张船卡/图标/发现物全 `Image.decode` 成功、12 组新 POM WebGL 实渲非空；90 张热点表桌面与手机横屏真实 DOM 0 重叠；S1 物理 Tab 抽屉真船卡解码；D1 两组真内核栈发现物卡三视口与对话框/小地图/门栏全 0 重叠并干净关闭；E1 胜利剧场 50/50 样本零 DOS 露出、换片节点引用不变、物理键拦截、重载回标题，以及零注入正常退出剧场。**测试注入全部登记于报告 `injected`（6 条 = 3 组 27B 一次性测试桩 + 3 次复原，`codeRestored` 全为 `true`），`testEventBusInjections` 0 条，`nosave=1` 全程不持久化**。报告 `out/dos_ref/traces/nb3_all_wiring_test.json` |
| `event_cg_live_test.py`（专属 preview **4190**，断言已更新为 OIL 198 / C2 10 键） | **42/42 通过**（`allPass=true`，exit 0，0 error）。C1 32 映射、C2 10 键（含 G1 `53..56`）完整生命周期单测、真 TSR `story_read_graphic` 断点、门 0 剧情通读无残留均通过；测试桩 15B 注入照旧登记并 100% 复原。报告 `out/dos_ref/traces/event_cg_live_test.json` |
| `build_test.py --skip-build` | **PASS**（exit 0；`/` 与 `/remaster/` 带 `ENDIPC.COM` 新 autoexec 自动进 verified 4 项标题（本轮首屏实测 ~2.85s）、裸 `/kernel/` 无 observer、BridgeDriver 进里斯本与 F4） |
| `remaster_e2e_test.py --skip-build`（全量四组一次串行） | **93/93 通过**（`newgame` **27/27** + `heroes` **30/30** + `sea_battle` **27/27** + `mobile` **9/9**，耗时 **517.3s ≈ 8.6 分钟**，`e2e_rc=0`，0 console/page error）。报告 `out/remaster_e2e/report.json`（海战相邻舰队/水手等测试注入照旧登记在 `sea_battle_injections`；本轮含带 `ENDIPC` 存档 #10 与 IndexedDB 逐字节一致、刷新读档恢复，以及海战移動/取消/朝向/单挑全流程） |
| `scene_test.py --tag nb3all_scene`（验证 `observe.ts` 改动透明性） | **PASS**（20 步与 50 个结构钩子事件 Python tracer 与浏览器桥 **完全一致**，`draw_graphic` 11/11，0 error，报告 `out/dos_ref/traces/nb3all_scene.scene_test.json`；注：之后仅修改了 `/kernel/` 不加载的 `inputGate.ts`） |

---

### 2026-12-24 事件 CG 油画（C1/C2）M2 接线后增量回归实测（历史基线，非本轮构建）

> 本轮只改了 `observe.ts`（`draw_graphic` 像素坐标/`eventFile` 解码）、重制层显示与测试脚本，**未改任何游戏规则、`hooks.json`、`UW2TRACE.COM`、`dos_game/`**。下表全部为本轮实测重跑项；`quick_supply_test` / `sea_cruise_test` / `sea_flash_regression_test` / `build:pages` / 发热物理 CPU 未在本轮重跑，沿用下方 2026-12-23 基线。

| 校验 | 结果 |
| :-- | :-- |
| `selftest.py`（离线静态护栏） | **82/82 通过**（exit 0；8 字节位置块白名单与禁词护栏未动） |
| `npm run build`（`tsc --noEmit` strict） | **0 error / exit 0**；已核对 `dist/` 晚于全部 TS 源码与 `public/` 文件 |
| `event_cg_live_test.py`（专属 preview **4190**，`out/dos_ref/traces/event_cg_live_test.json`） | **38/38 通过**（`allPass=true`，exit 0）：Node `GameModel` 单测覆盖 C1 32 键映射与 `'?'` 保留/离开清理、C2 6 键 `inlineCgKey` 全生命周期与块 60 黑名单；33×3=99 新 WebP HTTP 200、33 张 `_color.webp` 全部 `Image.decode` 1280×720、真实 WebGL POM 渲染 8 组新图非空（PNG 在 `out/dos_ref/art_cg_renders/`）；被动 `startNewGameDirect` 证实 `draw_graphic` 像素坐标在 `0..640/0..400`；真 TSR `int D1` 捕获 `story_read_graphic` 断点验证 `caller='2E09:3E22'`、`eventFile` 与 `x=333`（非 ×8）；应用 `model.ingest` 渲染 ≥3 张不同 `story_ev_*` 全屏油画且非 C1 绘制即清除；`#inline-cg-card` 非空挂载（`img.naturalWidth>0`）、节点引用跨渲染复用、1280×720 / 844×390 / 390×844 三视口与 `#dialogue-wrap` 重叠面积全为 `0`、非 C2 图卸载干净；独立零注入门 0 剧情 UI 通读回 `townFree` 后背景恢复 `lisbon` 稳定 2s。全程 0 console/page error。**测试注入全部登记并复原**：`injected` 8 条（4 组临时 15 字节 `8050` 测试桩 + `0xA89` 字节写入及 `finally` 复原，`codeRestored && a89Restored` 全 true），`testEventBusInjections` 7 条（纯 JS `model.ingest` 事件，0 guest 内存写入/0 DOS 键），全程 `nosave=1` |
| `remaster_e2e_test.py --skip-build`（全量四组一次串行） | **93/93 通过**（`newgame` 27 + `heroes` 30 + `sea_battle` 27 + `mobile` 9），耗时 **490.3s**，exit 0，0 console/page error，报告 `out/remaster_e2e/report.json`（本轮首屏进 verified 标题 **2.84s**，默认名开局到塞维利亚 **12.26s**，瞬移进旅店 **4.15s**） |
| `build_test.py --skip-build` | **PASS**（exit 0，3 入口相对路径，`/` 与 `/remaster/` 进 verified 标题，裸 `/kernel/` 无 observer，BridgeDriver 进里斯本与 F4） |
| `scene_test.py --tag artgap_scene` | **PASS**（exit 0，20 步与 50 个结构钩子事件 Python tracer 与浏览器桥完全一致，`draw_graphic` 命中 `11/11`，0 error，报告 `out/dos_ref/traces/artgap_scene.scene_test.json`） |

---

### 2026-12-23 发布前全套实测基线（当时同一份生产构建 `dist/`，严格串行实测；上轮记录保留供未重跑项参照）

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

> 补充素材状态见根目录 **`PLAN_NB3_REMAINING.md`**（B0/B1/B2 城镇与单挑姿势补充，已完成）与 **`PLAN_NB3_ART_GAPS.md`**（C1 27 张剧情 CG + C2 6 张事件插图，**已全部完成 NB3 生成与 M1 入库及 M2 代码接线**；其旧 O1 方案已被新总 Plan 的 S1 升级取代）。**`PLAN_NB3_ALL_REMAINING.md` 所列的 253 项固定素材（G1 4 + E1 18 + S1 25 + C4 76 + D1 85 + I1 43 + R1 同名微调 2）已由外部 NB3 会话全部生成，经 `process_nb3_all_remaining.py` 入库后处理与严格验收（251/251 + R1 2/2 全过），并完成全部 M2 代码接线与真机回归（2026-12-25）**。可选 N1（NPC 表情差分，默认不跑）未生成，非必需。旧的 `O1` 方案已被 S1 25 张独立船卡替代并落地。

以下都是当前版本真实存在、用户可能注意到的边界，写清原因与现状，**不要谎称为已完美**：

1. **城镇背景是静态油画全景，不是 `PORTMAP` 逐格瓦片地图（100 普通港已 100% 专属全景 + 122/122 专属热点，保留投影近似边界）**：
   - `OIL_CATALOG` 共 **199** 个 POM 键（`towns/` **122** 个 + `scenes/` **77** 个，含 `gamble_hall`），`TOWN_CITY_OVERRIDES` 已扩展为 **`0..99` 全部 100 座普通港专属全景**（24 座原专属 + 76 座 C4 新专属，**100 个互不相同的油画键**，100 个键全部存在于磁盘并 HTTP/WebGL 验证过；六位主角母港键 `lisbon/city_seville/city_istanbul/city_london/city_amsterdam/city_genoa` 保持不变）。`resolveTownBackdropKey` 对 `0..99` 恒命中 `TOWN_CITY_OVERRIDES`（旧 `REGION_VARIANT_POOLS` 区域画键仍保留在目录里作备用但普通港不再使用）。
   - **图钉热点表已 122/122 全覆盖**（`TOWN_HOTSPOTS_BY_BACKDROP` 含 `lisbon: DEFAULT_TOWN_HOTSPOTS` 共 122 个键，公开只读访问器 `townHotspotsForBackdrop(key)` 供测试使用）：原 33 条专属表中 `city_malacca / city_athens` 按 R1 新画重新量图，其余 **76 张 C4 新图 + 12 张原缺表旧背景**全部逐张叠加 10% 网格目视量图填写。**所有非里斯本城镇不再回退套用里斯本热点**。
   - 新量 90 张表的严格坐标约束：12 门标签统一（`市集/酒館/造船廠/港灣碼頭/旅店/皇宮/事務所/民宅/銀行/商店/教會/占卜師`）；`x ∈ [6,76]`、`y ∈ [11,86]`；`y >= 60 → x >= 40`（原避开左下小地图与生态卡的几何约束保留，小地图虽已隐藏、生态卡仍在）；两两欧氏距离 `>= 9.0%` 且 `|dx|>=9.5%` 或 `|dy|>=7.5%`（保证桌面与手机横屏 844×390 标签胶囊两两 0 重叠）。DOM 实测全部 90 张：桌面与 `#town-cmd-rail`、`#town-eco-card`（以及小地图隐藏前 `#town-minimap-wrap`）**全部 0 重叠**，手机横屏与 `#town-cmd-rail` **0 重叠**（手机竖屏图钉容器为紧凑 56.25vw 横幅，触摸门操作同时由右侧 12 门导览栏承担）。
   - **补给村文化区分流已接通**：`model.ts` `readHud()` 在 `portIndex < 130` 分支里对 `100..129` 补给村直接赋 `cultureRegion = pn[0x15] & 7`（`port_name_record +0x15` 低 3 位文化区，纯显示读取），`resolveTownBackdropKey` 据此把 30 个补给村分流到 `supply_village_west / arid / east / newworld` **4 张画全部活跃**（单测验证 4 类全部可达）。
   - **投影折中仍是真实边界**：背景仍是静态全景油画而非逐格瓦片地图，主角光环与 `fitTownProjection` 是用 12 门真实格坐标对热点做的最小二乘投影近似（小人光环有时落在油画路缘/建筑边），**左下模拟小地图自 2026-12-26 起按用户拍板不再显示**（建筑门图钉与右侧城內導覽门栏保留），瞬移进门落点判定仍始终用真实 96×96 瓦片碰撞与门坐标（不受油画视觉或是否显示小地图影响）。
2. **部分未核实/复杂子画面在保守兜底策略下仍可能露出原版 DOS 像素界面（当前覆盖现状，2026-12-26 最新）**：
   - **已油画化（最新）**：`list_menu` 列表选择界面（含槽 `0..20` 全部有效槽、F1 發現物情報 50 项列表、船厂修理/卖船/船首像选船、F1 艦船/積載/隨身物选择、市集「物價」（左侧 `#market-price-board` 价格板 + 右侧窄栏 `#list-picker.lp-price-mode`，保留全部 `.lp-row`/`.sub-esc-btn`）、市集成交选船列表等）由油画 `ListPicker`（或人物/艦船情報双栏 `InfoViewer`）覆盖；F1 `人物情報`、`艦船情報` 为双栏 InfoViewer，F1 `航海圖`、**海上 `'5'` 定點与 F3 `偵察` 共用的 `5F74` 地图查看器**（`#sea-chart-panel`）、`航海日誌`、`海港地圖` 均有专属油画面板且全程不露 DOS；通用数字键盘 `592A/5597` 由油画 `NumberPadDialog` 覆盖（快速补给宏运行时与存读档/新游戏等排除域除外，取消按钮按 `readNumberPadRange()` 输 `min` 安全退出）；**字表命名 `name_grid_init`** 在造船 `船名變更`（`1FD9:C894`）、港 `命名`（`1FD9:8889`）、造船提新船（`1FD9:B11C`）、皇宮船舶援助（`1FD9:AB26`）四处由 `NameGridPicker` 全油画面板覆盖（0 DOS）；**`0xBDCC` 矩形标签通用 `GridPicker`** 覆盖单列与多列可核实网格（含 `人事變更`、**市集 `買進` 2 列商品价格表**、**`積載分配` 二层货品表**、**市集 `賣出`** 等）；**`糧食分配` 水粮滑条、`水手比例` 二层三岗位滑条、`system_menu` 的 `環境設定`** 分别由 `RatioPanel`（`food`/`sailor`）与 `EnvSettings` 专用面板覆盖（0 DOS）；verified 非顶子菜单、城镇与海上港内 `yes_no_prompt`（活 EBP 链 `isInYesNoPromptLive` 从打字机起识别 + 与菜单/对话泡互斥挂载，含 `#btn-dock-port` 靠港确认）、港内纯文本/报表框（`主公情報`/`自艦隊情報`/`積載情報` 等，含画卡前 `D7BE`/`D248` 窗口与回城重画窗口）均已油画化；酒店「賭博」铺 `gamble_hall` 油画背景。
   - **本轮新增已全油画化（同一 sha 实测验证 0 DOS）**：首城 `game_start`/`scene_dispatch` 初次绘景（`sessionSceneEnterIn`）与战后/遭遇返航 `sea_scene_enter`（`postBattleSeaEnterIn`）；港「補給」本体全油画 `SupplyPanel`（手动裝/卸、模式切换、三视口 0 重叠与 `quickSupply` 集成，不再保留 DOS 格窗）；`title` 與城內 `環境設定`（`EnvSettingsPanel`）；酒店「賭博」大厅、21 点（含固定 pin `發牌/停牌`）与骰子（含议注、5 骰保留选择油画 GridPicker、结算与注额小键盘，`gamble_hall` 油画背景）；海战 8 项指令菜单、156 格六边形选格（`battleIso` 沙盘 + 画布点格 + 油画方向钮）与 `信 號` 3 路旗号选择器（油画 GridPicker，实测驱动内核翻转 `+0xC` 位）；海战战果与货物分配（`list_menu` 油画 `ListPicker`、`FA9D` 分配列 `'0FEA:FB8F'` GridPicker、外部行选择 `'0FEA:FD64'` GridPicker、俘获船抓船命名 `captureNaming` 走 `NameGridPicker` 油画字表、数量键盘油画 `NumberPadDialog`）；单挑 `duel` 本就为 `duel_deck` 油画甲板 + 精灵渲染（非 DOS）；市集 `買進` 2 列商品网格（图标 + 内核屏显价格 `GridPicker`）与 `賣出` `ListPicker`。`full_player_audit` 7 分部 133 分支实测 `dosContexts` 合计为 **0**。
   - **保守回退仍可能露原版 DOS 的边界（刻意防画错标签/防软锁，非硬编码保留特定常用页）**：`船長變更` 多列船员能力网格等**标签无法唯一核实或矩形重叠/空文本超阈值的 `character_select`**、无标准菜单项标签的设施子画面（`facility_subscreen` 分支中未被前列 `listSnap`/`gridSnap`/`numPadSnap` 捕获者）、皇宫密会等裸轮询页、未 verified 的非标准菜单（`menu_subscreen`/`sea_menu_unverified`/`duel_menu_unverified`/`story_menu_unverified`），以及其它未命名瞬态触发 **200ms `interactive_dos` 或 2000ms `transition` 永不死屏安全阀**（防任何未知状态软锁，绝不拿「永不出 DOS」交换卡死）。真露出 DOS 时窗口外框有油画模糊铺底与中文场景标题，虚拟手柄在 DOS 露出时自动弹出、也可经右上角「手柄」按钮手动开关；DOS 字表兜底路径仍提供 `#btn-name-grid-finish` 辅助按钮。
   - **原版强制选择循环（按 ESC 也回同一界面，重制层绝不代选绕过）**：船厂部分材料/船首像列表、海上 F3 `隊形變更` 船只列表、`船長變更` 未让主角担任船长时的 `0xE2` 循环、`積載分配`/`水手編組` 选「否」继续分配、`name_grid_init` 按 ESC 只翻页。油画 `ListPicker` 提示文字如实告知「部分強制步驟需選一項繼續」。
3. **角色立绘为静态预绘 + 关键词表情**：
   - 128 张 `kao_*.webp` 是预生成固定立绘（`resolvePortraitAsset` 按 `charId` 直接映射，文件 0..127 已核实 0 缺失，不会裂图）。新游戏当前只提供原版默认姓名（重制层不再提供改名 UI），立绘固定不变。6 主角虽有 4 张表情差分（`expr_`），但 `detectEmotion` 只是按台词里「！」「！」类关键词正则粗判情绪（纯显示效果，不参与游戏）。海战 `battleIsoRenderer` 用舰船精灵而非人物立绘。另：Tab 舰队抽屉的船名文本沿用既有 `readFleet` 旧解码路径（部分船名在截图里显示为重复字如「力力…號」），属本轮美术接线之前已有的显示小瑕疵；本轮未改 `readFleet` 寻址以免触碰已验证的舰队数值路径，留作后续纯代码修正项。
4. **单挑招式精灵由“交锋结果码”驱动而非严格绑定所选招式（双方 8 姿势已补齐）**：双方精灵现已各有全部 8 个姿势（`idle/slash/thrust/heavy/parry/dodge/hit/down`，败北会用专门 `down` 倒地精灵）。但要注意：渲染器读取的 `DuelSnapshot.playerMove / enemyMove` 实际取自内核交锋历史字节 `0x9D4A/0x9D4B` 的最低 2 位（`hist & 3` 是 `shl 2; or` 移位寄存器里的最近交锋结算码 `0/1/2`），因此招式精灵是在三个攻击/防御姿势间按交锋结果轮换呈现，不是严格“选了哪招就画哪招”（若要严格按选招映射姿势，需在内核 `duel` 状态块里另定位当前选招变量并扩展 `DuelSnapshot`——纯代码扩展，不需要新美术）。
5. **音乐音效完全使用原版 FM**：`FMDRV.COM` 在模拟器里直接播放 `D2.MML`，还原度最高；重制层没有另做 Web Audio 配乐混音，也不会接管原版 BGM。
6. **剧本覆盖广度未穷尽**：剧本虚拟机完全由原版 `MAIN.EXE` 执行，不会因重制层改变分支；但我们真机逐句验证过的剧情是「六主角开局（新游戏→序章→母港→第一扇剧情门）」以及「卡特琳娜第一章市集传闻 → 司令部主线 → 回市集贸易」这条链。**六位主角中后期全部主线分支、所有 `EVENT*.DAT` 条目未逐条跑过**（内核自己跑是原版逻辑，风险在于重制 UI 未覆盖的罕见菜单已统一回退 DOS 保底，不会死锁）。
7. **原版自身的已知小毛病原样保留**：少数 `yes_no_prompt` 是/否框在个别路径会 0.3–0.6s 自闭（原版机器码行为，原因未明，脚本与 UI 以「等菜单弹出再确认、失败重试」规避）；原版行走碰撞横滑、NPC 白天阻挡、街头随机闲聊框都是原版设计。另因 DOSBox 跑在未锁帧的主线程模拟器里，**后台标签页或非聚焦窗口可能节流**，测试请保持页面在前台/无遮挡 headless 页面运行（重制泵已用 `setTimeout` 防 `requestAnimationFrame` 完全停摆）。
9. **近几轮新增的快捷交互边界（用户主动选择的取舍，均非规则 bug）**：
   - **城镇瞬移进门**：只写 8 字节位置块到门旁可行走格再发 1 次真实方向键踩门——**跳过中间步行消耗的游戏内时间**与路上随机街头闲聊；门剧情/打烊拒入仍由原版执行并在触发后停手交玩家。
   - **一键默认名开局**：自动按原版原生「選擇『結束』保留原名」路径跳过姓名编辑 UI 与**非交互序章动画**（直达母港 `townFree`）；进城后第一扇门剧情仍由玩家正常触发和阅读。
   - **海路城市间直航（路线 A）是真实开船不是瞬移**：风、补给消耗、天数流逝与敌舰遭遇照常；近港（如柯钦→麻六甲）在 `fixed 12000` + 省电模式下实测约 54 秒（旧 `auto` cycles 下约 1.5 分钟），跨大洋长途仍需数十分钟（若想秒到需另做海图瞬移）；季风暴雨季（如 8 月印度洋）会频繁出现 `暴風雨來了，舵已經不管用了` 原版天气（每场约 60~70s，舵失控），提示框油画化显示交玩家点掉后自动续驶。
   - **快速补给只走「裝上」买入页**：只增不減不卸载；若水原本已高于能买得起的食，则不卸载水并在摘要如实标未拉平；金币不足或舱位满时被原版小键盘 `max` 上限截断（满仓 `max=0` 时输 0 安全退出、不扣款，仍计该格已处理）。`runSupplyColumn('ammo'|'lumber')` 同理只增不減，`max` 取内核 `readNumberPadRange().max`（内核同时钳制剩余舱位与金钱上限）。
   - **季风风场 / 行情同步 / 一键买卖 / 时光备份 / 海图直航取舍**：实时风画的是内核 `0xCB1` 真实风吹向与风力；行情同步宏把本港 10 类物價逐类真实点开抄屏（约 50 秒，期间锁在油画物價页），跨港行情只来自玩家亲历同步或实际买卖账本，不预知未访港价格、不读挂隐藏议价底线；一键买卖/快速存读档全部走真实按键宏（物理键可立即取消）；时光备份是文件层 `KOUKAI2.DAT` 原字节快照，恢复后仍须由内核 `load_game` 读档生效。
   - **发热与 CPU 占用已落地优化（物理 CPU 以 OS `ps` 各进程 CPU 时间增量测量，不用 CDP `TaskDuration`——后者在无头环境暂停模拟器后仍误报 ~96%）**：默认「省電」模式下标题静止物理占用由优化前的 **~8.32–8.48 核** 降到 **~2.55 核（约 -70%）**（其中 gpu 进程 ~2.34 核、renderer 主线程 ~0.20 核），切到「流暢」模式约 **~4.90 核**。主要来源已消除：① WebGL 每帧 12 步 POM + MSAA + `preserveDrawingBuffer`（改 `antialias:false, preserveDrawingBuffer:false`，省电 POM 4 步，限帧 20/24fps）；② 非单挑时全屏 2D 粒子画布仍参与合成；③ 幕布后隐藏空画 WebGL/DOM；④ `sync_sleep` postMessage 自旋（改定时唤醒，消息 -99%）；⑤ 每帧数十次重复全量 `snapshot()` 与栈字符串拆分（改 45ms 共享快照 + 300ms 慢变量缓存 + 零分配标量读，显式 `snapshot()` 默认 0ms 纯实时不变）。
8. **`tools/vendor/` 体积大（~1.8GB）但已 gitignore**：只是离线 Ghidra 反编译用的第三方工具链，不进 `dist/` 也不影响游戏加载与部署体积。生产构建 `dist/` 主要体积来自 `game/public/` 的 WASM（~10MB）与 WebP 美术（~25MB）与字体。
