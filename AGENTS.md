## 0. 现行路线 B：原版机器码作内核 + 观测层（2026-12-20 起，优先级高于第 1 节所述的实现方式）

> **结论**：忠实度的唯一可靠保证是**直接运行 1994 原版机器码**，而不是重写。用户已明确要求"用最稳的方案把原版逆向出来，不要自创和自己研发"。

- **更正说明**：`game/src/` 下的 TypeScript 重写版（港口/航海/海战/单挑各系统、`orthodoxData.ts`、`stories.ts`、所谓 `sndtVm.ts` "SNDT 剧本虚拟机"等）是早期**自行实现的近似物**，其规则、数值与剧情触发逻辑并未与原版逐项对照，下文进度日志里"原教旨""0 error""真机触发校验"等措辞只说明该重写版自身能运行，**不构成与原版一致的证据**。该目录不再是游戏本体，仅作新表现层的 UI 实验与历史参考保留；第 6 节的 NB3 美术资产仍可用于新表现层。`tools/qa/verify_game.py` 校验对象也只是旧重写版。本节记录的是对**原版程序本身**（`MAIN.EXE`）的逆向与观测，所有地址都已按"文件段:偏移"核对（运行时段 = `exe_base + 文件段`）。
- **内核**：`game/kernel/`（开发服务器 `http://127.0.0.1:5277/kernel/`，**5199 端口属于别的项目，勿用**；生产构建后是 `dist/kernel/index.html`）。js-dos v8.5.4（wdosbox → wasm）原样运行 `dos_game/…/sea2/` 的文件（`tools/dos_re/stage_game.py` 把只读原目录镜像到 `game/public/dos-game/`）。`kernel.ts` 只做三件事：启动模拟器、把帧缓冲画到 canvas、暴露 `window.__DOS__`。存档持久化见下文"浏览器端存档"。
- **观测层 = `UW2TRACE.COM`**（源码 `tools/dos_re/tsr/uw2trace.asm`，`nasm -f bin` 构建，产物在 `game/public/dos-tools/`，v5）。它在游戏之前驻留；宿主把目标函数的头 2 字节换成 `int D1`，TSR 命中时把寄存器、调用者栈、最多 4 个 DS 相对字段（**命中瞬间**取值）以及 `DS:BX` 处的字符串原文（复制进 TSR 内的 16 KiB 字符串竞技场）写入环形缓冲，然后经"转移桩"原样执行被覆盖的指令并 `iret`。不改变游戏的控制流与数据。
- **宿主读写客户机内存：常规内存（< `0xA0000`）直接读写**。wdosbox 把常规内存放在一整块宿主内存里，物理地址 `a` 的字节就在 `MemBase + a`（`MemBase = HEAPU32[25676080>>2]`），与惰性 TLB 是否链接无关；观测层需要的东西（中断向量表、tracer、游戏代码与数据）全在这一段。`observe.ts` 的 `GuestMemory` 与 `dosbox_session.py` 的 `JS_MEM` 都走这条路（`bridge_test.py` 结尾有一次 640 KiB 逐字节对账：直接读写 == 模拟器页处理器视图）。**不要**把 `Module._dumpMemory(1)`（前 1 MiB 经页处理器走一遍）当作"刷新"每帧调用：它会趁游戏正在使用显存 / EMS 页框时穿过这些页处理器，**实测改变游戏画面**（见下方校验状态）；它只留给 `0xA0000` 以上（显存、ROM）的访问，而观测层自己从不碰那里。

### 0.1 事件桥（`game/kernel/observe.ts`，URL 加 `?observe=1`）

自动在 TSR 驻留且 `MAIN.EXE` 载入后布好断点，每帧排空环形缓冲并发出事件（`window.__DOS__.observer.events` / `.on(fn)`）。静态数据由 `tools/dos_re/gen_hooks.py` 生成到 `game/public/kernel-assets/`，该脚本是断点、状态字段、场景根、函数名的**唯一来源**：

| 文件 | 内容 |
| :-- | :-- |
| `hooks.json` | 断点位置 + 文件原字节 + 转移后的序言（capstone 预算好，浏览器不需要反汇编器）；24 个断点 |
| `koei_tw.json` | KOEI-TW 码位→Unicode（由已验证的 `koei_tw_codec.py` 生成） |
| `state_fields.json` | 每帧轮询的 35 个 DGROUP 变量（纯读内存，不经断点） |
| `scenes.json` | 场景根：28 个场景各自的代码范围（文件段、起、止），同段互不重叠 |
| `menus.json` | `MENU.DAT` 解码：61 条记录的全部菜单项 |

事件种类：

- `text`（`print_str` 0000:4B9C：原文字节、Unicode、控制码、x/y/颜色）、`glyph`（`draw_glyph` 0000:46E0：码位、x、y、颜色、属性）、`key_raw`（0000:3FCB：AX = 扫描码<<8\|ASCII）、`key_code`（0000:405E：AL = 游戏键码）。
- **游戏键码**（`translate_key` 0000:3FC5）：↑1E ←1D →1C ↓1F（小键盘 8/4/6/2 与方向键同码）、PgUp 3F、PgDn 3E、Del 7F、F1→16、F2→14、F3→02、F4→19、空格→Enter 0D、ESC 1B、其余 ASCII 原样（'0' 30，数字 31–39）；F5–F10、Home、Ins → FF（忽略）。`port_read_key` 1FD9:1361 在城镇里再折算：F3 或 '-' → 2B，F2 → 2A，F1 → 2F，F4 或 '+' → 3D（屏幕右侧四个按钮的键）。
- `menu_load`（2E09:57AA：AX = MENU.DAT 记录号，事件带 `menu` 与该记录的全部菜单项 `items`）、`menu_open`（0FEA:442D）、`menu_result`（0FEA:449D：菜单取到按键，栈上第 1 字低字节 = 键码）。
- `state`：轮询变量变化（菜单光标 `DG[0xA160]`、项数 `DG[0xA158]`、禁用位 `DG[0xA14C]`、城镇卷动/主角位置 `DG[0xCB4..0xCBA]`、日期时间 `DG[0x532..0x535]`、金钱、主角、声望、所在港 `DG[0xCAE]`、剧本位置、海上位置等）。
- `scene`：程序此刻在哪个场景（见 0.3），字段 `scene`（最内层）、`scope`（最外层）、`frames`（栈上命中的场景函数，由内向外）；新场景要连续 3 帧稳定才报。
- 设施/流程钩子：`facility_enter`（0FEA:B9F3：即将调用门的设施函数，DI = 门号×4）、`town_after_step`、`save_game`（0FEA:6E50）、`load_game`（0FEA:6C9F）、`sea_scene`（0000:851F）、`port_scene_enter`（0000:8C53）、`story_lookup`（2E09:5481）、`story_eval`（2E09:534B）、`sea_menu`（1FD9:119E）、`sea_turn`（1FD9:1278）、`arrive_port`（0FEA:C0D9）、`naval_battle`（0000:FCF9）、`battle_round`（0000:FE38）、`duel`（0FEA:2D1A）、`wait_input`、`port_read_input`、`message_wait`。

### 0.2 已核实的程序结构（`MAIN.EXE`）

写法为"文件段:偏移"。`DGROUP` = 文件段 `0x3815`（运行时 `DS = exe_base + 0x3815`，下文 `DG[x]` 即 DGROUP 偏移 x）；代码段 `0000/0FEA/1FD9/2E09`。反编译（Ghidra）在 `out/ghidra/decomp.c`（1365 个函数），查询用 `tools/dos_re/ghidra/decomp.py fn|grep|xref|callers|list`。**Ghidra 不认识经指针表调用的命令处理函数，也看不到寄存器传参**（`menu_load_256` 的 AX、`sub_menu_run` 的 DX/BX），这些要以 `exe_map.py dis` 的反汇编为准；函数的真实终点用 `gen_hooks.next_start`（已知函数起点、重定位表里跟在 `retf` 之后的指针目标、`retf` + 序言）。

**顶层流程**：`crt_main` 0000:3308 → `main` 0FEA:6304（打开 `DG+0xA25C/0xA269` 两个文件 → `game_start` 0FEA:76A6 → 月份循环 → 日期循环 → **每个 20 分钟时段调用一次 `slot_loop` 0FEA:B41A**，直到 `DG[0x3EA]≠0`（游戏结束）→ `game_over` 0FEA:77AF → 0FEA:76DD 回到标题，再循环）。`slot_loop` 反复调用 `town_scene` 0FEA:B332 直到时钟前进或场景结束；`town_scene` 在陆上走 `port_wait_frame` 0FEA:BC67（时钟 `DG[0x535] += al`），在海上走 `sea_step` 1FD9:13C1 → `sea_after_step` 0FEA:B148 → 2E09:38EC → `DG[0x535]++`。
`game_start` → `game_run` 0FEA:7302（打开 `C:DATA1.LZW`（句柄 `DG[0x3D8]`）、装入初始状态 2E09:7399）→ `save_file_init` 0FEA:723C（缺 `C:KOUKAI2.DAT` 则新建）→ `main_menu_loop` 0FEA:71CA（图像 0x90，4 项：繼續航海進度 / 開始新航海 / 環境設定 / 結束遊戲，处理函数表 `DG+0xA3A2`：[0] `menu_continue` 0FEA:70C8 = 打开存档文件 → `load_game` → 关闭；[1] 0FEA:70F6 新游戏 → `profile_card` 0FEA:66C4 → `name_entry` 0FEA:663A → 初始化；[2] 0FEA:7152 → 1FD9:173F 環境设定；[3] 0FEA:7164）→ `scene_dispatch` 0FEA:737F：`DG[0xCAE]==0xFF` → `sea_scene_enter` 0000:851F，否则 `port_scene_enter` 0000:8C53（`DG[0xCAF]` 是**场景进入标记**：0xFF = 从海上来（`depart_confirm` 1FD9:7A72 置），主角被放在港口门 `DG[0x90A/0x90B]` 下方一格；0x82 = 存档菜单与 `game_over` 置，保持原位置；进入后它被改成当前港号 `DG[0xCAE]`）。

**港口城镇**：`port_wait_frame` → `port_read_input` 0FEA:BAC6（鼠标方向 + `port_read_key` 1FD9:1361：源 2=键盘 → `read_key` 0000:4054 = `translate_key` 0000:3FC5 + `flush_keys` 0000:3FAE；`town_key` 0FEA:BA28 把键翻译成方向/指令）→ `town_move` 0000:66BE（方向 0 上 1 右 2 下 3 左；**被挡住的一步会朝较近的开阔侧横移一格**，每侧最多找 19 格，这是原版行为）→ `town_after_step` 0FEA:B81A：
1. `town_door_under_player` 0000:6031：门表 `DG+0x904`（每港 12 对 (x,y)，`ZA_DAT.DAT` 每港 24 字节，255 = 无此门）里查主角所在格，得门号 0..11 或 −1；
2. 按门号查营业时间（跳转表 0FEA:B85C）：市集/造船廠/旅店/事務所/教會 04:00–19:59，酒店 08:00–23:59，港與皇宮全天，非玩家 06:00–19:59，銀行與商店 04:00 起，占卜師 00:00–15:59；打烊时走 0FEA:B6ED 打印提示，不进设施；
3. `story_lookup(port, 门号)` → `story_event_due`、`story_lookup_b` → `story_event_due_b`：有剧本事件则运行；除门 4（旅店）外，事件接管后**不再**调设施函数；
4. 信誉/欢迎语分支（`hero_record[文化区] ≥ 0x50` 等），最后经**远指针表 `DG+0xA612`**（16 项，下标 = 门号）调用设施函数（0FEA:BA01 `lcall [bp-0xa]`）。

**城镇右侧的四个按钮**（`town_key` 的表 `DG+0xA59E`，12 项 × 9 字节 `[x1,y1,x2,y2,键]`）：0–3 = 鼠标点方向盘（键 '8' '6' '2' '4'），4–7 = 方向键，8–11 = 右缘 x 618–639 的四个长条（y 72–152 / 152–232 / 232–312 / 312–392），键 2F / 2A / 2B / 3D（即 F1 / F2 / F3 / F4），处理函数就是设施表的**第 12–15 项**：

| 按钮 | 函数 | 菜单（MENU.DAT 记录） | 说明 |
| :-- | :-- | :-- | :-- |
| 8（F1） | `info_menu` 1FD9:0E33 | 26：自艦隊情報 / 艦船情報 / 人物情報 / 主公情報 / 積載情報 / 積載一覽表 / 發現物情報 / 航海圖 / 航海日誌 / 海港地圖 | 跳转表 1FD9:0F08 → 0FEA:D7BE 自艦隊情報、D7E8 艦船情報、D81F 人物情報、D843 主公情報、D848 積載情報、D866 積載一覽表、D86B 發現物情報、DC2E 航海圖、E47E 航海日誌、E10F 海港地圖；无船时禁用 0/1/4/5，港口不发現物时禁用 6 |
| 9（F2） | `fleet_menu` 1FD9:0FDC | 27：船長變更 / 人事變更 / 水手編組 / 水手比例 / 艦船銷毀 / 積載分配 | 跳转表 1FD9:103A → 0FEA:EB99、EE8D、F0A5、F49D、F60E…（0FEA:E788–FA9D 是这些人事/舰队画面）；无船禁用 0/2/3/4/5，无航海士禁用 1 |
| 10（F3） | `fleet_command_menu` 1FD9:10A8 | 28：偵察 / 交涉 / 戰鬥 / 隊形變更 / 糧食分配 / 酬金設定 | 在港口时 0–2 禁用，无船 3/4、无航海士 5 禁用 |
| 11（F4、'+'） | `sea_menu` 1FD9:119E | 46：委任 / 出航 / 靠港 / 登陸 / 隨身物 / 功能（已点选目的地时）或 29：委任 / 停船 / 靠港 / 登陸 / 隨身物 / 功能 | 指令菜单，海上与港口共用；跳转表 1FD9:120F：0 → 2E09:3223 委任，1 → 1FD9:1153 停船/出航，2 → `arrive_port_check` 0FEA:C0D9 靠港，3 → 2E09:6E37 登陸，4 → 1FD9:9CBC 隨身物（情報画面，1FD9:9707–9D6B），5 → **`system_menu` 1FD9:182D 功能**；在港口时 0–4 禁用（实测禁用位 0x1F） |

**功能子菜单 = 玩家存档/读档的唯一入口**（`system_menu` 1FD9:182D，记录 20：環境設定 / 儲存檔案 / 取出存檔 / 結束遊戲）：環境設定 → `demo_or_option` 1FD9:173F（与标题菜单同一画面，返回后若 `DG[0xCA4]` 位 0x80 变了就重绘场景）；儲存檔案 → 在港口时先置 `DG[0xCAF]:=0x82`，再 `title_flow(0)`；取出存檔 → `title_flow(1)`，成功后把 `DG[0x533..535]` 置 0xF0（强制刷新显示）并返回 1 让调用方重进场景；結束遊戲 → 1FD9:17EF 回标题。**`title_flow(AL)` 0FEA:7042**：以读写方式打开 `C:KOUKAI2.DAT`（名在 `DG+0xA9C`），AL=0 存、AL=1 读（读成功再 `scene_dispatch`），其他只开关文件；它只被 `game_over`（0FEA:7867）和这个子菜单调用。**城镇里没有任何一扇门会存档，旅店的"就寢"也不存档。**
- `save_game` 0FEA:6E50：`slot_list` 0FEA:6B63 读十个头 → 循环 `draw_slot_list` 0FEA:6B18 + 选槽（通用菜单，10 项；ESC 返回 0）→ 图像 0x30、讯息 0x3BA「現在保存可以嗎？」、`yes_no_prompt` 0FEA:48EC → 写 10 个头（0x96 字节）→ `0x97 + 槽×0x8074` 处写 `DGROUP[0xCA4..]` 0x7D74 字节 + 0x300 字节缓冲；`DG[0xCAA..0xCAD] := DG[0x532..0x535]`。
- `load_game` 0FEA:6C9F：同一张槽列表；空槽打印 0x3B9，有档打印 0x3B8「開始載入，可以嗎？」→ 是 → 读入 → `post_load_init` 0FEA:697A。
- 两条钩子都在**函数入口**触发，早于槽列表出现：`save_game` 栈 `0FEA:3EF8 0FEA:3F5C 0FEA:4467 0FEA:46C7 0FEA:6EA7 0FEA:7092 1FD9:18AB 1FD9:1247 0FEA:BAB2 0FEA:BB76 0FEA:BC91 …`，确认框 `0FEA:48EC 0FEA:6EE0 0FEA:7092 1FD9:18AB …`；标题菜单读档的槽列表 `0FEA:46C7 0FEA:6CDC 0FEA:70E8 0FEA:7234 0FEA:72D2 0FEA:6122 0FEA:7370 …`。

**门与设施**（MENU.DAT 记录 58 就是这 12 类门的顺序：市集 酒店 造船廠 港 旅店 皇宮 事務所 非玩家 銀行 商店 教會 占卜師）：

| 门 | 设施函数 | 命令菜单（MENU.DAT 记录） | 命令处理函数（DGROUP 远指针表，按表序列出；表项与菜单项的对应未逐项核实，柯钦实测出航 = 港口的表项 0） |
| :--: | :-- | :-- | :-- |
| 0 市集 | 1FD9:5569 | 6：買進/賣出/投資/物價 | 1FD9:4E49, 502F, 5326, 553F |
| 1 酒店 | 1FD9:78F5 | 15：水手僱用/水手解僱/飲酒敘話/與航海者閒聊/酒吧女郎/賭博 | 1FD9:5B8F, 5C3E, 6186, 6B6F, 75A7, 7701 |
| 2 造船廠 | 1FD9:CC01（图像 0x4D） | 22：造新船/買舊船/修理/賣船/改造/工業投資 | 1FD9:BFE7, C0B9, C1B0, C2B3, C8D4, CB40 |
| 3 港 | 1FD9:8993（"現在船塢都空著" 0x115） | 9：出航/補給/船塢 | 1FD9:7CD3（出航 → `depart_confirm` 1FD9:7A72"能航行%d天，出發嗎？"）, 80A1, 871B |
| 4 旅店 | 1FD9:8F84（图像 0x42） | 4：與航海者閒聊/海港支持度/就寢 | 1FD9:8E73（閒聊）, 8EC3（支持度：打印六个地区的支持度）, 8EB8（就寢） |
| 5 皇宮 | 1FD9:ACDA | 16：晉見國王/申請國籍/資金援助/船舶援助/密會 | 1FD9:A793, A866, A983, AA0B |
| 6 事務所 | 1FD9:D40F（图像 0x55） | 1：工作介紹/各國情報 | 1FD9:D071, D321 |
| 7 非玩家 | 1FD9:E2A4 | 无菜单，只打印讯息 0x3A5 | — |
| 8 銀行 | 1FD9:9511 | 0：存款/提款/貸款/還款 | 1FD9:9032, 9193, 92AD, 9407 |
| 9 商店 | 1FD9:A06E（图像 0xEB） | 8：保管/配備/交換 | 1FD9:9D6B, 9EBA |
| 10 教會 | 1FD9:CEDE（图像 0x5A，讯息 0x322） | 7：禮拜/贈獻 | — |
| 11 占卜師 | 1FD9:D647 | 17：人生運/事業運/愛情運/朋友運 | 1FD9:D480, D49F, D559, D5D4 |

设施函数的骨架都一样：`text_window_init`（0000:8F03，图像号）→ `menu_load_256`（2E09:57AA，AX = MENU.DAT 记录号）→ `list_fleet_ships` 0FEA:2DEA（无船则禁用项 0/1）→ 循环 `facility_menu` 0FEA:B5CE（每帧：`redraw_status_panel` + `facility_menu_handler` 0FEA:44C4(ax=x, dx=y, bl=项数)）→ 按 `menu_handler` 的返回值经 DGROUP 远指针表 `lcall` 命令处理函数 → `facility_menu_redraw` 0FEA:B6E0，ESC/'0'（返回 0xFF）退出。海模块里的菜单（指令菜单、四个按钮的菜单、情報画面）则经公共助手 `sub_menu_run` 1FD9:0D7C（`DG[0xA158]`:=DX 项数、画菜单、`facility_menu_handler(1, BX)`）与 `scene_redraw` 1FD9:0DB0。**柯钦（港 82）出厂存档 slot 6 动态核实**：门 0/1/2/3/4/6/8/10/11 的 `facility_enter` 钩子、栈上设施函数帧、菜单项数与上表逐一相符（柯钦没有门 5/7/9）；里斯本新游戏走遍 11 扇门（`scene_test.py`）：进门时每一扇都被开场剧本事件接管（`story_lookup`/`story_eval` 命中，场景 = `story`），只有旅店等少数门随后仍进入设施函数。
**旅店**（1FD9:8F84，里斯本新游戏实测）：`DG[0xDE6]==0 && DG[0xD5C]==0` 时开图像 0x42 的窗口，`DG[0xBDC6]`:=随机数|0xC000（待者的脸）；`goods_record()` 0000:5BDE 起六个 32 字节记录里某一个的 +10 字节等于当前港时禁用第 1 项「海港支持度」（里斯本实测禁用位 0x2；这些记录的含义未查）。光标可以停在禁用项上，按 Enter 无效。**就寢** = 第 2 项：处理函数 1FD9:8EB8 只做 `DG[0xCB0] |= 0x80` 并淡出，旅店循环随即结束；回到 `town_scene`，见该位就把 `DG[0x535]` 置 0x48（一天结束），日切换 0FEA:9877 把 `DG[0xCAD]` 置 0x18（8:00 醒来）并清 `DG[0xCB0]`。`DG[0xCB0]` 其他位：位 0 由酒店 1FD9:5B8F 置、位 1 由 1FD9:BAFD 置（造船廠 1FD9:CC01 测）、位 0x40 由 1FD9:6BB1 / 719F 置。

**通用菜单**：`menu_handler` 0FEA:442D：`DG[0xA158]` 项数，`DG[0xA14C]` 禁用位，`DG[0xA160]` 光标，`DG[0xA162]` 保存的光标；循环调 `menu_loop` 0FEA:3F50，决策点 0FEA:449D（键在 `[bp−2]` = tracer 栈第 1 字低字节）；返回选中项号，ESC 或 '0' 返回 0xFF。`menu_draw_items` 0FEA:39DA 对一条以 `\0` 分隔的项串逐项 `strlen`。**MENU.DAT 格式**（2522 字节，61 条记录）：大端 u16 索引（记录 n 的块地址在 `2n`），块 = `[x][项数][各项以 NUL 分隔…]`；程序读取函数 2E09:5700（→ `DG[0xBCD4]`、`DG[0xC2D0]`、正文），2E09:57AA 是长度 0x100 的包装；句柄 `DG[0x3DE]`。旧导出 `game/public/data/dos/messages.json` 的 `menus`（61 串）只取了每条的**第一项**，是残缺的；完整解码在 `game/public/kernel-assets/menus.json`。其余数据文件句柄：`DG[0x3D8]` = `C:GRAPH2.DAT`（`DG+0xA90`），`DG[0x3DA]` = `C:KAO.LZW`，`DG[0x3DC]` = `C:MESSAGE.DAT`（`print_message` 2E09:56EE 的编号 = 旧 `messages.json` 的 1022 条，已用区域名 0x181、存读档提示 0x3B8–0x3BA 核对），`DG+0x9E4` = `C:DATA1.LZW`。

**剧本（事件）**：`story_lookup` 2E09:5481(AL=港, DL=设施) 在 `EVENT<n>.DAT`（n = 主角+1）的索引里找 (港, 设施) 条目（港 0xA3 = 补给村通配，设施 0xFF 通配，港 0xFF 结束），定位后 `story_event_due` 2E09:53F0 → `story_eval` 2E09:534B 逐条取字节：`opcode>>6` 选 4 个处理器之一 —— 0x00–0x3F `story_cond_a` 2E09:4BA9、0x40–0x7F `story_cond_b` 2E09:4D93、0x80–0xBF `story_cond_c` 2E09:4ECD（比较类，操作数种类编码在 opcode 的位里）、0xC0–0xFF `story_action` 2E09:5031（动作类，64 项跳转表在 2E09:5055，0x50D5 = 继续），直到某处理器返回 0；随后 2E09:3D2B 收起立绘、按标志推进 `DG[0x40C/0x40D]`（块/记录）。剧本文本由 `story_print_text` 2E09:3D9E 打印（缓冲 `DG+0x41E`），剧本内选择 `story_ask` 2E09:3DA8（项在 `DG[0xB87C]`，答案写入 `DG[0x410][2n]`），音乐 2E09:3DD7，图形切换 2E09:3DF1。**动作码 64 项的逐条语义未解码**——内核自己执行它们，观测层记录的是效果（文本、立绘、菜单、状态），不需要重写解释器。

**航海**：港口菜单"出航" → `depart_confirm` 1FD9:7A72 → 是 → `sea_scene_enter`（`DG[0xCAE]:=0xFF`）。海上每 20 分钟一个 `sea_step` 1FD9:13C1：读键/罗盘点击（罗盘区域点击被折算成键码 0x31–0x39，即数字键 1–9 = 8 个航向 + 中央），'0'/ESC 置 `DG[0xA9C8]` 位 0 打开指令菜单 `sea_menu` 1FD9:119E（靠港检查 → `arrive_port_check` 0FEA:C0D9），其余键进 `sea_turn` 1FD9:1278：查 13 项表 `DG+0xA9D8`（每项 9 字节：矩形 x,y,w,h + 键码；0–7 航向 → 1FD9:125C 写 `fleet[0x1A]` 并画航向精灵；8 → 2E09:310B"請指定目的地"点选航行（`DG[0x1005]` 位 0x20/0x80）；9–12 → 右侧四个按钮，函数表 `DG+0xAA2A`）。**实测**：出发后直接按方向键不移动（速度 0 節），按数字键设定航向后船才按航向连续航行（风影响速度）；Enter = "請指定目的地"。海上栈：`… 1FD9:147F(读键) 0FEA:B3E9(town_scene 海上分支) 0FEA:B475(slot_loop) 0FEA:63DF(main) 0000:3431`；空闲等待时栈上只剩 `town_scene/slot_loop`（见 0.3 的 `slot` 根）。海上每步之后 `sea_after_step` 0FEA:B148 对区域内的 NPC 舰队逐个处理：舰队进入玩家 0x48 像素内（1FD9:33EC）、与玩家同格（1FD9:33D4）且类型 `rec[0x1B]` 为 4 或 5–8 或 10 时触发遭遇（0FEA:A2CD）；舰队由时段 tick 生成/移动（0000:6CFC、2E09:2F3D 是每时段的发现/生成检查）。**遭遇不是随机数判定，而是海上 NPC 舰队的位置**。

**海战与单挑（`tools/dos_re/battle_test.py` 经浏览器桥运行时核实：柯钦出厂存档出航 → F3 → 戰鬥 → 移動 → 攻擊 → 單挑 → 俘虏的命名与积载 → 回到海上，22 项检查；敌舰队的相邻位置与水手数是测试注入，其余全是程序自己的流程）**

- **艦隊表**：`port_ships_record` 0000:5C28 = `DG+0x2E76`，70 条 × 133 字节——它既是"每港的船坞记录"，也是**海上的舰队记录**；`DG[0xC2D4]` 指向玩家自己的那条。+0/+2 x,y；+4..+7 目的地；+8..+0xB 目标；+0xC/+0xD 计时 / 标志（+0xD 位 0x80 = 玩家进入其 0x48 像素内）；+0xE 种类；+0x1A 航向；+0x1B 类型（0/1 商船，4 追击者，5–7 敌国舰队，8 海盗，9 驻港海军，10 私掠船）；+0x1C 船长；+0x27 停留计时；+0x28 实力；+0x29 标志（0x01 活动，0x10 在港内，0x20 抛锚）；+0x2A 编号（六位主角自己的记录 0/10/20/30/40/50 ↔ 主角 0/1/5/2/4/3）；+0x2B 船 10 × 9 字节。`slot_loop` 每个时段处理一条记录（下标 = 时段计数，70 条轮转）——**NPC 舰队随时间移动**，测试注入要等菜单把时钟停住再做。
- **開戰入口**：海上按 F3（`port_read_key` 把 F3 折算成 2B，表 `DG+0xA9D8` 的第 11 项）→ `fleet_command_menu` 1FD9:10A8（记录 28：偵察/交涉/戰鬥/隊形變更/糧食分配/酬金設定）→ 戰鬥 → 1FD9:0D3E → 0FEA:1181：夜间拒绝（`DG[0x535] < 0x0F || > 0x3B` → 0x30D 夜間無法開戰）→ 0FEA:0F50：`0FEA:314A(AX=2)` 把 70 条记录里 活动、不在港内、编号 ≠ 主角、与玩家记录切比雪夫距离 ≤ 2（0FEA:30FC）的舰队编号列进 `DG+0x538`（不看类型）→ 空 → 0x30A 周圍沒有艦隊可開戰 → 列表 `list_menu` 0FEA:5BD0（敵艦隊）→ 0FEA:C999 舰队名 + 是/否 → 0x30E 同胞也攻擊嗎？ → `encounter(0xFF)` 0FEA:10DE → `encounter_setup` 0FEA:0FC8 → `naval_battle` 0000:FCF9（音乐 0x10；序曲 `battle_prelude` 0000:FCDB → 0000:F972：0x32C 喂！那支艦隊再不停船就開火了！/ 0x32E 你不是我們的對手。但勇氣可嘉。每行等一次按键）→ `battle_round` 0000:FE38。实测栈 `0FEA:49BF 0FEA:0FB5 0FEA:119A 1FD9:0D43 1FD9:112E 1FD9:1320 1FD9:1496 0FEA:B3E9 …` → `battle > encounter > sea > fleet_menu > slot`。`encounter` 的其他调用点：0FEA:A9A8（A908 里，敌国舰队类型 4–7 的遭遇）、1FD9:0502（航行中）。2E09:2F3D 是每时段的发现物检查，不是舰队生成。
- **回合結構**：`battle_round` 是**一次调用、内部循环**（最多 10 轮 × 舰表 4 条，`DG[0x9BFB]≠0` 即结束；`DG[0x535] > 0x3E` 时以 1 收场）——它的钩子每场战斗只触发一次。舰表 `DG+0x97E0`（4 条 × 8 字节 {首舰指针, next, 舰队记录指针, —}；[0] = 玩家，[1] = 敌方）；舰记录（DGROUP 近指针）：+2 → 数据指针（其 +0 = 水手数）、+4 位置（列 + 行 × 52）、+8 下一舰、+0xA 朝向（0..5）、+0xC 标志（0x40 沉没 / 退出）；`DG[0x9BC0]` = 当前一方，`DG[0x9BC2]` = 当前舰；每舰 `ship_turn` 0000:FDB8。玩家的旗舰 → `battle_adjacent_action` 0000:B8B1：指令菜单（记录 50：移動/攻擊/情報/信號/作戰/停船/隨身物/撤離；禁用位 0000:B751 在菜单画出时算一次；处理函数远指针表 `DG+0x8DF4`：移動 0000:AD20、攻擊 0000:AD38 → 0000:AC7D、情報 0000:B258（记录 51）、信號 0000:B30F、作戰 0000:B6DB、停船 0000:B6F2（0x307）、隨身物 0000:B71B → 1FD9:9CBC、撤離 0000:B723（0x308）），其余舰 → `ship_action` 0000:A3CE（程序自己指挥）。**一回合的第一张菜单里 攻擊 与 撤離 是禁用的（实测禁用位 0x82）；移動 之后回到的第二张菜单 攻擊 才可用（0x80）——先移动、后攻击。**
- **移动**（`battle_select_move` 0000:A899）：0x2FF 請選擇移動。→ 逐步选格（路径格 `DG[0x9BD0+2i]`、方向 `DG[0x9BE5+i]`、步数 `DG[0x9BEE]`、朝向 `DG[0x9BE4]`；最多 9 步，还受本回合移动力限制——柯钦旗舰每回合只接受 3–5 步）→ 每一步经 0000:BA28：在 13×12 的选格窗（`character_select` 0FEA:4684，`DG[0xA160]` 光标；窗原点 = `DG[0x9BEF]`（列，字节）/ `DG[0x9BF0]`（行））里选一格，**只接受当前朝向 ±1 的三个方向**，且该格在可达图（`DG[0x97D4]`）里带 0x80 标志；选自己所在的格 = 撤销一步；ESC = 结束选择 → 有步数时 0x300 如此移動可以嗎？ → 是 → 舰船逐格移动 → `battle_after_move` 0000:AAAC：0x301 請選擇移動方向？（同样只接受三个方向；选自己的格 = 不改朝向）。选格窗按键：← / 4 = −1，→ / 6 = +1，↑ / 8 = −13，↓ / 2 = +13，7 / 9 / 1 / 3 = 六边形的斜向（随列的奇偶变），Enter 选格，ESC 返回 0xFF。六方向表 `DG+0x9C06`（6 × [列偏移][偶数列的行偏移][奇数列的行偏移]，u16，−1 = 65535）：0 上 (0,−1,−1)、1 右上 (+1,−1,0)、2 右下 (+1,0,+1)、3 下 (0,+1,+1)、4 左下 (−1,0,+1)、5 左上 (−1,−1,0)。
- **攻击阶段**（0000:AC7D，攻擊 = 只做这一段）：0000:A40A 给炮线内（0000:D931(行, 列, 朝向)）的敌舰格标 0x42、相邻（0000:D54A）的标 0x41 → 有目标 → 0x304 進攻哪裡的敵人？ → 选目标 0000:BB0B（格标志 & 0x43）→ 目标格带 0x02（在炮线上）→ 0000:E8CC 炮击；否则 `battle_melee` 0000:ABEF：目标必须是敌方舰表条目的**首舰**（旗舰）→ 0x302 與敵船長決鬥嗎？ → 是 → `random_below(1)`（= 0）+ 对方水手数 ≤ 随机数 + 我方水手数 → **`duel` 0FEA:2D1A**，否则 0x303 與敵兵對攻。；之后 0000:E95E（水手互减 0000:E91F；玩家的旗舰从侧邻格攻击敌方旗舰时另有一次随机判定，通过也进 `duel`，`DG[0x9C2A]` 翻转 = 对方先手）。接舷要求相邻而**不在炮线上**。
- **單挑（运行时）**：注入"敌旗舰在我旗舰正下方一格、我朝向 3、我方水手 50 / 对方 10"后，攻擊 → 進攻哪裡 → 选该格 → 與敵船長決鬥嗎？→ 是 → `duel` 钩子，栈 `0000:0DFE 0000:5BDA 0FEA:27AD 2E09:56EA 0000:3F94 0000:3641 0000:59A7 2E09:7B23 2E09:7CA4 0000:5062 0FEA:2B3C 0FEA:2D81 0000:AC58 0000:AD0F …`（`duel > battle > encounter`）；画面即 `C:IKKI.LZW` 的原版：双方姓名"卡洛西亞・阿爾瓦雷斯 / 約翰・法雷爾"（分隔符 **0x8147**，已补进码表）、装备"長柄劍/短甲"对"青龍偃月刀/艾羅爾寶甲"、"回合 N：攻擊"（劈刺/橫斬/力劈）与"回合 N：防禦"（化解/力敵/閃躲）交替、HP 100/100、伤害数字，以"擊敗對手。"结束；回到战斗时 `DG[0x9BFB]=6`，`battle_round` 随即结束。原版随附的《如果遇到单挑记忆体不足问题》说明在这里没有出现（DOSBox + TSR 下无 記憶體不足）。
- **战果（运行时）**：`encounter` 0FEA:0D3F → 0FEA:07D9：文字框 0x341 敵旗艦降下旗幟，表示投降。%s・%s殲滅了%s艦隊。\n在航海日誌上記下了%d年%d月%d日這天發生的事情。→ 战利品（实测"金幣…枚和銀燭臺作為戰利品已到手。"）→ 0FEA:0673 → 0FEA:0298：列出可編入艦隊的敵船 → "繳獲敵船1只。可以把1只船編入艦隊。選哪隻船？"（`list_menu`：艦船類型 西班牙大帆船）→ 该船的数据卡（轉向力/推進力/耐久度/總載重量/最大載貨/最多人員/水手數/必要水手/武器數/最大武器）+ 是/否 → 0FEA:0121：0x22D 請給船起個名字吧。 + **名字网格**（MENU.DAT 31：結束/英數/決定/左移/右移/空格，32：1畫…19畫/其他；`name_grid` 2E09:26A5，`DG[0xA158]` 置 0x75，光标 `DG[0xA160]` = 栏 × 5 + 行：栏 0 = 結束(0) 英數(1) 決定(2)，栏 1 = 左移(5) 右移(6) 空格(7)，1畫(10) … 其他(29)；Enter 在畫数上装入候选字表，ESC / '0' 在表（0xA）与候选表（0x1E 起）之间切换光标；結束 返回 2，決定 对非空名字返回 1、空名字返回 3；名字在 `DG+0xBB44`，长度 `DG[0xBB40]`；**0FEA:0121 只在返回 1 时继续**）→ 回到 0FEA:0298：艦隊表（三艘船：駕駛/瞭望/甲板 的水手数与百分比；船列表 `character_select` 由 0FEA:FEC7 调用，每艘船的货舱列表 0FEA:FCCE → 0FEA:FD64（水/糧食/資材/彈藥），数量用**数字键盘 0000:5597**（0000:592A 调用；0–9、×、÷、F1–F4 对应的按钮、Enter = 決定；实测直接 Enter（0）即被接受）→ 各列表以 ESC 退出 → 還剩留積載。可以嗎？ → 是 → 0x33F 這次你贏了。但總有一天我國艦隊會打敗你的！總有一天——一定會的—— → `encounter` 返回 → 重绘海图（0000:85xx）→ 回到海上。战斗消息 0x2FE–0x345（0x309 ------沒有------、0x30B / 0x30C 援军加入、0x313–0x317 水手喊话、0x329–0x344 战果与投降）。
- **这段流程里的四种"等键"都不经 `wait_input`，钩子也看不见，键在那里被直接吞掉（没有 `key_raw`）**——驱动按栈上的调用点识别：文字框 `sub_0FEA_490B`（323 处调用）经 0000:5A1B 轮询（0FEA:4994 正在打字、0FEA:49BF 等按键）；`list_menu` 0FEA:5BD0 → 0FEA:5AA6 → 0FEA:5A24 轮询 `poll_input`（0FEA:5AC4）；名字网格经 `poll_key` 0FEA:3572（0FEA:358D）；数字键盘经 0000:542E（0x55DA）。`message_wait` 钩子（0000:59C1）在这四种等待里都不触发（实测整段战果流程里它的命中数一直是 0）。

### 0.3 场景识别（栈扫描）

不依赖 BP 链（并非每个函数都建 BP 帧）：从 `SS:SP` 向上读 4 KiB（2048 字；函数局部变量最多 270 字节，256 字不够），凡"段字是 MAIN.EXE 代码段、且其偏移前一条指令是调用（E8 近调用、9A 远调用、或 FF /2 /3 间接调用——港口调用设施用的就是 `lcall [bp-0xa]`）"的字对都算活的返回地址，由内向外。CPU 当前的 `cs:ip` 也算最内层的一帧。第一个落在某个场景根范围内的返回地址命名 `scene`，最外层的命名 `scope`。`gen_hooks.SCENES` + 设施函数与其命令处理函数的范围 = `scenes.json`（同一段内互不重叠；1FD9:0D7C–0DDA 的公共子菜单助手与重绘助手不属于任何场景）。DOS 执行文件请求时 CPU 在 DOS 内核自己的栈上，这时读不到任何帧：桥保留上一次的读数，Python 驱动则等到程序自己重新拿到 CPU（`cs` 回到代码段）。场景根（文件段:起–止）：

- `duel` 0FEA:2AF8–2DEA；`battle` 0000:A2A7–BCA4 ∪ 0000:BCFA–C608 ∪ 0000:F84D–FE9F；`encounter` 0FEA:0D3F–1240；`sea` 1FD9:011E–0D7C ∪ 1FD9:125C–1361 ∪ 1FD9:13C1–173F ∪ 2E09:2F3D–3D2B；`command_menu` 1FD9:119E–125C（海上与港口的指令菜单）；`system_menu` 1FD9:173F–18DE；`info_menu` 1FD9:0DDA–0FDC ∪ 0FEA:D7BE–E788；`fleet_menu` 1FD9:0FDC–119E ∪ 0FEA:E788–FA9D；`info` 1FD9:9707–9D6B（隨身物/情報画面）；`story` 2E09:4A00–5481；12 个设施（上表，含其命令处理函数）；`port` 0FEA:B81A–BE76 ∪ 1FD9:1361–13C1（`port_read_key` 虽在海模块里，城镇读键也经过它）；`slot` 0FEA:B332–B4FA（town_scene + slot_loop，陆海共用：栈上只剩它时按程序自己的 `DG[0xCAE]` 判成 `sea`/`port`，与 `scene_dispatch` 同一变量）；`slot_select` 0FEA:6B18–6C9F；`new_game` 0FEA:663A–697A；`title` 0FEA:7042–723C（主菜单，以及存档/读档的槽列表——那时栈读作 `title > system_menu > command_menu > port/sea > slot`）；`game_over` 0FEA:772A–7B00。
- **已动态核实**（柯钦 slot 6、里斯本新游戏；括号内是由内向外的栈）：`port`（空闲 `0FEA:BC91 0FEA:B390 0FEA:B475 0FEA:63DF 0000:3431`）、`market/tavern/shipyard/harbor/inn/guild/bank/church/fortune_teller`（如旅店 `0FEA:3323 0FEA:3376 0FEA:3EFC 0FEA:3F5C 0FEA:4467 0FEA:453F 0FEA:B5EE 1FD9:8FF9 0FEA:BA04 0FEA:BBE6 0FEA:BC91 …`），设施的子画面（旅店的航海者列表 0FEA:5A3F…、酒店的航海者对话 1FD9:62BD…）仍判为所属设施；`story`（里斯本新游戏每一扇门的开场事件，`0FEA:4994 2E09:5113 2E09:539B 2E09:55A2 0FEA:B936 0FEA:BBE6 …`）；`harbor` 贯穿出航确认（`0FEA:48EC 1FD9:7C73 1FD9:7CE1 1FD9:8C73 0FEA:BA04`）；`sea`（读键时 `1FD9:136C 1FD9:147F 0FEA:B3E9`，空闲时 `slot` + `DG[0xCAE]=0xFF`）；`command_menu`（港口里按 F4：`1FD9:0DAB 1FD9:1202 0FEA:BAB2 0FEA:BB76 0FEA:BC91 …` → `command_menu > port > slot`）；`system_menu`（`1FD9:0DAB 1FD9:185E 1FD9:1247 0FEA:BAB2 …`）；`title`（主菜单 `0FEA:3376 0FEA:3EFC 0FEA:3F5C 0FEA:4467 0FEA:465E 0FEA:720C 0FEA:72D2 0FEA:6122 0FEA:7370 …`，存档/读档槽列表见 0.2）。
- 海战链（`battle_test.py`，柯钦 slot 6）：`fleet_menu`（海上 F3：`1FD9:112E 1FD9:1320 1FD9:1496 0FEA:B3E9 …`）→ `encounter`（`0FEA:0FB5 0FEA:119A 1FD9:0D43 …`）→ `battle`（`naval_battle`、`battle_round` 期间；序曲与指令菜单都在其内）→ `duel`（`0FEA:2B3C 0FEA:2D81 0000:AC58 0000:AD0F …`，最内层 `duel > battle > encounter`）→ 回到 `encounter`（战果：文字框、艦船類型列表、名字网格、艦隊表与数字键盘期间栈读作 `encounter > sea > fleet_menu > slot`）→ `sea`。
- 六主角开局（`heroes_test.py`，经浏览器桥）：`title` → `new_game`（档案卡、名字网格）→ 序章（不在任何场景根内，事件里记作 `?`）→ `port`；每位主角在母港第一扇门（市集）触发开场剧本（`story`，`story_lookup`/`story_eval` 各命中）。
- **未动态核实**：`info_menu`/`info` 的各画面、`fleet_menu` 的人事子画面（0FEA:E788–FA9D）、`game_over`、`slot_select` 的边界；海战里炮击、其他指令与结局（见 0.7）。

### 0.4 游戏状态与存档（DGROUP，已用出厂存档与画面逐项核对）

- 日期时间 `DG[0x532..0x535]` = 年−1501、月−1、日−1、**20 分钟槽**（0 = 00:00；面板小时 = (槽/3+11)%12+1，分钟 = (槽%3)×20，槽 < 0x24 为 A.M.）；`DG[0xCAA..0xCAD]` 是存档时写下的副本（就寢时 `DG[0xCAD]` 被置 0x18 = 醒来的时刻）。金钱 u32 `DG[0x12AE]`（面板打印 /10000 与 %10000）。主角 `DG[0x12B5]`（0 約翰 … 5）。声望 = `hero_record`（0000:5BE8，`DG+0x125A`，14 B×6）三项取最大。所在港 `DG[0xCAE]`（0xFF = 海上，100..129 = 补给村），`DG[0xCAF]` 场景进入标记（见 0.2）。城镇卷动 `DG[0xCB4/0xCB6]`、主角相对格 `DG[0xCB8/0xCBA]`（绝对格 = 卷动 + 相对）。海上：卷动像素 `DG[0x1006/0x1008]`、区块内舰位 `DG[0xBDA6/0xBDAA]`、块 `DG[0x6C8]`、状态位 `DG[0x1005]`（0x80 自动航行，0x20 点选目的地）。战果 `DG[0x9BFB]`（單挑胜 = 6）。海战：舰表 `DG+0x97E0`、当前一方/舰 `DG[0x9BC0/0x9BC2]`、路径 `DG[0x9BD0..0x9BF0]`、六方向表 `DG+0x9C06`（见 0.2 海战）。名字网格：`DG[0xA158]` = 0x75、光标 `DG[0xA160]` = 栏 × 5 + 行、名字 `DG+0xBB44`、长度 `DG[0xBB40]`。
- 记录访问器：`port_name_record` 0000:5C9A = `DG+0x5F54`，22 B×130（u16 x, u16 y, 15 字节名，+0x15 标志：低 3 位文化区）；`port_record` 0000:5CAA = `DG+0x6A80`，37 B×100（[0] 商業價值 [2] 投資 [4] 工業價值 [6] 投資 [0x1C..] 物價 [0x21] 文化区）；`char_record` 0000:5BF8 = `DG+0x12B6`，50 B×120（+0x2A 年龄，+0x2C 港，+0x31 国籍…）；`mate_record` 0000:5C18 = `DG+0x2BDE`，19 B×30；`goods_record` 0000:5BDE = `DG+0x117A`，32 B；`shipclass_record` 0000:5C08 = `DG+0x2A26`，22 B×20；`port_ships_record` 0000:5C28 = `DG+0x2E76`，133 B×70（每港：港坐标、21 B、10 艘船×9 B；`DG[0xC2D4]` 指向当前港的这条记录，海上也用它）；`fleet_record` 0000:5C38 = `DG+0x52D4`，30 B；`ship_record` 0000:5C58 = `DG[0xC2D4]+0x2B+9×i`；`shiptype_record` 0000:5C8A = `DG+0x5E28`，12 B×25；`record_78F4` 0000:5CBA = `DG+0x78F4`，128 B（按文化区）。
- **存档 `C:KOUKAI2.DAT`**（328,991 字节）：第 0 字节 + 10 个 15 字节头在 0x001 + 10 个槽块 × 0x8074 从 0x97（最后一块后无多余字节）。头 = `[11 字符 日/月/年，如 "17/  5/1522"（%2d/%3d/%4d）][0][u8 港号][u8 标志][0]`；标志出厂档为 2 或 3（`DG[0xCA4]` 位 0x40 / 位 1 为 0 时），里斯本新存档为 0。槽块 = `DGROUP[0xCA4..0x8778)`（0x7D74 字节；装载时逐字节核对 32105/32116 相同）+ 0x300 字节缓冲（`buf_ptr` 2E09:7CB4 的 `DG[0xC8E]`）。出厂存档：slot 0/1/5 主角 5（阿蘭），2–4 主角 1（卡特琳娜，塞維爾 1523），6–9 主角 0（約翰，柯欽 1525-8-10，金钱 4,096,275）；槽列表按"日/月/年 港名"显示，有 `*` 的是别的主角。文件函数 0000:001C open、0030 close、0077 write、0044 read、00AA seek、008E write_far、005B read_far。
- **浏览器端存档**（`game/kernel/saves.ts`，`tools/dos_re/save_test.py` 实测通过）：模拟器的 C: 盘在 worker 内存里，关页即失。`KOUKAI2.DAT`、`USERNAME.DAT` 被原样复制进 IndexedDB（`xiaowenz-sea2-kernel`，全文 FNV-1a 比较只在变化时存），下次启动由 `loadSavedFiles` 放到原始文件之后（后者覆盖前者）。**存档文件是分几步到达模拟器文件的**（头、槽块、缓冲；DOSBox 的主机文件写人有缓冲），所以不能在钩子后只同步一次——`save_test.py` 抓到过"浏览器里的副本停在中间状态"：观测模式下 `save_game` 钩子启动一个监视，每 0.5 s 比较一次，每次变化都复制，直到文件稳定 6 s（10 分钟后放弃：玩家取消的存档什么都不写）；启动时 `rememberFiles` 记下原始文件的签名，程序没写过的文件不会被存；非观测模式每 20 s 比较一次；`onExit`、`pagehide`、页面转为隐藏时再同步。`?nosave=1` 关闭（所有 Python 工具会话默认带它，工具不留存档）。原样搬运字节，不解释。

### 0.5 工具（`tools/dos_re/`，Python 3 + Playwright，**不要用 `python3 -I`**）

- `dosbox_session.py`（会话、内存访问、`Tracer`、序言转移、`check_direct_ram` 对账）、`driver.py`（**按内核自己的行为驱动的脚本化游玩**：`to_lisbon()`、`enter_door(x,y,side)`、`teleport`（仅测试：写 `DG+0xCB4..0xCBA`）、`walk_to`、`step`、`leave_scene`、`scene()`/`scenes()`/`where()`、`state()`、`text()`（80×50 字符格重建）、`menu_select`、`shot`）、`bridge_driver.py`（同一套驱动，事件改读浏览器桥 `window.__DOS__.observer`；`reload()` 在同一浏览器上下文里重开内核页）、`scene_test.py`（里斯本新游戏走遍 11 扇门，Python tracer 与浏览器桥各跑一遍，逐步比较场景/菜单变量/位置/结构性钩子事件）、`save_test.py`（城镇里经程序自己的菜单存档 → 浏览器副本与模拟器文件逐字节相同、与出厂文件只差一个槽块和一个头 → 重开页面 → 繼續航海進度 → 读档 → 状态复原）、`battle_test.py`（柯钦出厂存档出航 → F3 戰鬥 → 海战：把一条敌舰队记录挪到玩家记录旁边、开战后把敌旗舰挪到我旗舰下方并改水手数（仅测试注入）→ 戰鬥 → 舰队列表 → 同胞也攻擊嗎？ → 序曲 → 指令菜单 → 移動（ESC、不改朝向）→ 第二张菜单 攻擊 → 進攻哪裡 → 與敵船長決鬥嗎？ → 單挑（Enter 打到底）→ 战果：文字框、艦船類型列表、名字网格（选一个字 + 決定）、艦隊表 / 货舱列表 / 数字键盘、還剩留積載 → 0x33F → 回到海上；22 项检查，产物 `out/dos_ref/traces/battle_test.json`、截图 `out/dos_ref/battle/`）、`heroes_test.py`（六主角各开一局新游戏：主角、母港与港名、场景序列、进第一扇门触发开场剧本并读出其文本，产物 `out/dos_ref/traces/heroes_test.json`）、`trace_run.py`、`textcap.py`（Python 参照采集，产物 `out/dos_ref/traces/<tag>.text.jsonl`）、`text_events.py`、`glyph_cells.py`、`bridge_test.py`（浏览器桥 vs Python 参照差分 + 直接内存对账）、`hookdiff.py`（透明性差分：固定时序按键脚本，多个对照运行 vs 观测运行，每步抓两帧，差异按连通成分分成闪烁/内容；`walk` 模式由测试注入旧的每帧内存遍历，是必须被检出的阴性对照；`--keep` 复用对照帧，`--compare-only` 只重判已存帧）、`selftest.py`（离线一致性自检，先跑）、`exe_map.py`（静态函数图 `fn/callers/callees/hot/dis/range`，名字在 `exe_names.json`）、`fptr.py`（DGROUP 远指针表：重定位项按线性地址匹配）、`cgraph.py`、`ancestors.py`（祖先链）、`xref.py`（`str/dw/imm/dptr` DGROUP 字符串、字、立即数、指针）、`facility_ids.py`、`gen_hooks.py`、`ghidra/`（`run_decomp.sh`：Ghidra 12.2 + JDK 25 在 `tools/vendor/`，从 `out/ghidra/MAIN.EXE` 的副本导入，批处理建函数 + 反编译全部；`decomp.py` 把 Ghidra 的段 +0x1000 换回文件段、`DAT_4815_xxxx` 印成 `DG[0xxxx]`）。tracer 用 `tools/dos_re/tsr/build.sh` 构建。
- 驱动脚本的几条经验（都是原版行为造成的）：程序在动画期间会 `flush_keys`，**只有城镇循环在等键时才发键**（`town_free`），问句框弹出后要等它开完（~0.5 s）再回答；模拟器对按住 ~0.4 s 的键自动重复，要发 0.08 s 的点按；被挡住的一步会横移，走格子时要把它算作"无进展"并重新寻路；门的进出要等 2 s 稳定；剧本事件会在门处接管；ESC 在城镇里**不**打开任何菜单（指令菜单是 F4 / '+'）；**城镇空闲时栈并不是稳定的**——`port_read_input` 自己每帧重画 NPC 与时钟（0000:BC22/BC31/BC3E → 0000:60E0 … 0000:17C5，最多嵌套六层），所以 `town_free` 要越过这些 0000/2E09 段的帧去找输入循环（旧的"前两帧"规则会与重画周期混叠而间歇性失败）；**程序里有四种等键不经 `wait_input`、键在那里被吞掉（无 `key_raw`）**：文字框 `sub_0FEA_490B`（`box_waiting`：0FEA:4994 / 0FEA:49BF）、`list_menu` 0FEA:5BD0（`list_waiting`：0FEA:5AC4）、名字网格（`poll_key` 0FEA:3572，`at_menu` 已含 0FEA:358D）、数字键盘 0000:5597（0x55DA）——驱动按栈上的调用点识别；`save_game`/`load_game` 钩子进入即触发，早于槽列表；**不要在模拟器会话运行时改 `game/kernel/*` 或 `game/public/*`**（Vite 热重载会杀掉会话）。

### 0.6 校验状态

以最后一轮为准（2026-12-21，11 点前后的这一轮；每个脚本独占一个模拟器会话，依次运行）：

| 校验 | 结果 |
| :-- | :-- |
| `selftest.py`（离线一致性） | 67 项全部通过（场景根同段不重叠、断点原字节与转移序言、内核页与 `gen_hooks` 的约定、存档同步代码在位、工具会话默认不带存档等） |
| `textcap.py joao_start`（Python tracer 参照采集，新游戏全流程） | 命中数 = 事件数（`wait_input` 5/5、`print_str` 64/64、`draw_glyph` 717/717），产物 `out/dos_ref/traces/txt_joao.text.jsonl` |
| `bridge_test.py`（浏览器桥 vs 参照 + 直接内存对账） | PASS：桥 881 个事件（text 64、glyph 717、hook 80），各断点"命中数 = 事件数"；玩家操作段 220 个事件逐一相同，过场与港口界面段参照 565 / 桥 565、差异 0；直接内存 == 模拟器页处理器视图（655,360 字节，0 处不同，其中 141 页当时未链接进惰性 TLB） |
| `glyph_cells.py`（字形坐标 vs 截图） | 5 步（主菜单、档案卡、改名、档案卡确认、序章日期面板）的字形格叠在原分辨率帧上，产物 `out/dos_ref/glyph_cells_*.png`，退出码 0 |
| `scene_test.py --tag scene_lisbon`（里斯本新游戏走遍 11 扇门，tracer 与桥各跑一遍） | PASS：20 步的场景、场景链、菜单变量、位置逐步相同；50 个结构性钩子事件顺序相同；0 console error |
| `save_test.py`（城镇里经程序自己的菜单存档 → 刷新 → 读档） | PASS：9 项检查（浏览器副本与模拟器文件逐字节相同、与出厂文件只差一个槽块和一个头、重开后由副本启动、读档后状态复原……），158 s |
| `hookdiff.py --keep --modes walk,bridge,hooked,tsr,hook:print_str,hooked@again`（透明性差分） | PASS：观测模式 bridge / hooked / hooked@again / tsr / hook:print_str 各 11–14 步画面与对照运行一致、0 步出现与所有对照运行不同的内容（其余步未判：对照运行之间本身不一致）；阴性对照 `walk`（测试注入的旧每帧内存遍历）被检出 4 处 |
| `heroes_test.py`（六主角各开一局新游戏，经浏览器桥） | PASS：6 × 9 项——主角、母港与港名（里斯本/塞維爾/倫敦/阿姆斯特丹/熱那亞/伊斯坦堡）、场景序列 `title > new_game > (序章) > port`、进第一扇门触发开场剧本并读出台词、回到城镇、0 console error |
| `battle_test.py`（柯钦出厂存档出航 → F3 戰鬥 → 海战 → 單挑 → 战果 → 回到海上，经浏览器桥） | PASS：22 项，262 s（戰鬥列出了舰队、`battle > encounter` 在栈上、两张指令菜单与禁用位、選擇移動/移動方向/進攻哪裡/決鬥嗎 四句提示、`duel` 钩子与 `duel > battle > encounter`、單挑画面文本与三招菜单、码表 0x8147、战果 0x341 与 0x33F、名字网格 31/32 命名、数字键盘與還剩留積載、回到海上、0 console error） |
| `build_test.py`（生产构建） | PASS：`npm run build` 产出 `dist/index.html` 与 `dist/kernel/index.html`（内核页的脚本按相对路径引用）；`vite preview` 上的内核页无参数打开可启动、画面非空、无 observer；带观测参数可由驱动走通 密码 → 主菜单 → 新游戏 → 里斯本 → F4 指令菜单 |
| 类型检查 | 内核页（第 7 节最后一条命令）与旧重写版 `npx tsc --noEmit` 各 0 error |
| 旧重写版 `verify_game.py` | 通过（对象只是 `game/src/`，不构成与原版一致的证据） |

### 0.7 尚未完成 / 未验证

- **海战只走通了一条路**（`battle_test.py`，且敌舰队的相邻位置与水手数是测试注入）：開戰入口 → 序曲 → 指令菜单 → 移動（0 步，ESC 直接到朝向）→ 攻擊 → 接舷敵旗舰 → 單挑（我方胜）→ 俘虏船命名、积载 → 回到海上。**未观测**：炮击（炮线内的 0x42 目标、0000:E8CC）、`與敵兵對攻`（0x303）分支、对方先手的單挑（0000:E95E）与另两个單挑调用点（0000:AC53、0000:E9E8）、情報/信號/作戰/停船/隨身物/撤離 五个指令、僚舰与敌方 AI 的回合（多回合的移动与交战）、`如此移動可以嗎？` 之后的舰船逐格移动、战果的其它分支 0x329–0x344（败北、入夜收场、援军 0x30B/0x30C、不同国籍的舰队）、海上的随机遭遇（0FEA:A2CD / 1FD9:0502）。是/否框偶发自闭（0.8）的原因未查明。
- 單挑只看过"Enter 打到底"的一种打法：攻擊/防禦 各三种招式的相克与伤害公式、装备的影响、單挑失败与平局的结局都未观测。
- 六位主角只核实到开局：新游戏 → 序章 → 母港 → 第一扇门（市集）的开场剧本台词。各主角中后期剧情（`EVENT<n>.DAT` 的其余条目）、剧本动作码 64 项的语义都未解码/未观测——内核自己执行它们，观测层只记效果。
- 设施内各子画面（市集买卖、造船、银行存贷、王宫、教会、酒店各支、旅店列表、F1/F2 的情報与人事画面）只在"进入 / 离开 + 菜单记录号"层面核实；艦隊表 / 货舱列表 / 数字键盘只在战果流程里见过一次。
- `game_over`、`slot_select` 的边界未动态核实；`info`（隨身物）画面未进入过。
- 新 UI / UX 尚未开始（按用户要求本轮不做）；`game/src/` 旧重写版与 `tools/qa/verify_game.py` 保持原样。

### 0.8 已知陷阱

- TSR 内的中断处理程序在把 DS 切到游戏数据段之后，访问自身变量必须加 `cs:` 前缀；`int 27h` 驻留上限必须覆盖环形缓冲和字符串竞技场；`int 01`/陷阱标志方案在 wdosbox 普通 CPU 核心上不可用（永不派发，且会卡死单一 JS 线程）；`WebAssembly.Module.exports` 不暴露函数序号，符号表映射无效；**宿主不得每帧遍历客户机内存**（`Module._dumpMemory(1)` 会改变画面）；固定时序抓帧会落在动画中途，比对画面前必须先看对照运行之间是否一致。
- 栈扫描：256 字不够（函数局部变量大）；只认 E8/9A 会漏掉间接调用（设施调用）；DOS 文件请求期间栈在 DOS 内核里。
- 场景根若整段划给"海上"，港口里的指令菜单、`port_read_key` 都会被判成 `sea`；海模块里经指针表调用的处理函数 Ghidra 不建函数，函数终点要用 `gen_hooks.next_start`，且重定位项的偏移**没有规范化**（字的位置 = 段×16 + 偏移），指针目标只有跟在 `retf` 之后的才算函数起点。
- 存档同步：`save_game` 钩子时文件还没写；文件分几步到达；只在钩子后同步一次会存下中间状态（已修，见 0.4）。
- 原版程序**运行间不确定**：密码提示随机、档案卡光标滑动、序章精灵动画、消息框开合、港口 NPC 走动、水面与金色闪烁；任何"画面一致"的结论都必须基于多个对照运行（`hookdiff.py` 的对照帧在 `out/dos_ref/diff/`）。
- 海战脚本：`battle_round` 每场只触发一次；夜间不能开战（时段 < 0x0F 或 > 0x3B，先把船开到 0x12–0x30 再下令）；NPC 舰队随时间移动，注入要在菜单开着（时钟停住）时做；一回合的第一张菜单里 攻擊 禁用，移動（哪怕 0 步）之后才有；六方向表是 u16，−1 = 65535；选格窗 13×12 只能选到卷动原点附近的格——把**敌舰**挪进我旗舰的窗里，而不是反过来；路径选择里 Enter 选自己的格 = 撤销一步（朝向提示里 = 不改朝向）；在 `battle_round` 入口注入相邻，并在第一回合内解决（否则敌方 AI 的回合可能先把旗舰开走或先动手）；鼠标轮询一类的热断点会把 546 条的环形缓冲冲掉。
- 是/否框（0000:BCA4 / `yes_no_prompt` 0FEA:47FC）：`如此移動可以嗎？` 在约半数脚本运行里于 0.3–0.6 s 内**自行关闭**（既无 `key_raw` 也无鼠标分支记录），原因未查明；规避 = 重试，或不走出步数（ESC 直接到朝向提示）。單挑问句在 `menu_open` 之后才按 Enter 的做法在最终各轮里都成功。
- `list_menu`、名字网格、数字键盘的等待都没有钩子（见 0.5），只认 `at_menu`/`message_wait` 的脚本会在这些画面上无限等待；文字框 `sub_0FEA_490B` 的话只有字形事件、没有 `print_str` 文本事件，要按 `draw_glyph` 事件重建。
- 單挑画面的姓名分隔符是 0x8147（不是 0x8135）；名字网格的 結束 = 取消（返回 2），给俘虏船命名必须 決定（返回 1）且名字非空。

## 1. 原教旨零简化宪章（最高优先级铁律）

> **核心原则：仅美术生图（NB3）受额度限制按批次推进；游戏本体、UX 链路、操作逻辑与系统复杂度 100% 忠实于 1994 DOS 原版《大航海时代 2》（KOEI），禁止任何形式的简化。**

1. **禁止简化主循环与设施入口**：
   - 港口场景必须渲染真实 `PORTMAP.LZW`（`96×96`）+ `PORTCHIP.LZW`（7 大文化区）可滚动城镇地图。
   - **禁止**在底部放「酒馆/交易所/造船厂/出海」快捷传送按钮；玩家必须操纵主角步行至各建筑门前触发交互，或在城镇中使用原版经典指令菜单。
2. **完整 10 大港口设施与 24 小时营业制度**：
   - **港口栈桥（Harbor）**：补给（水/粮/木/炮弹）、配舱滑块（水手/火炮/货舱占总仓位）、水手分工（航行/瞭望/炮手）、任命各船船长与副官（大副/会计/领航员）、出港。
   - **交易所（Market）**：物价行情指数、特产买卖（占用剩余货舱）、免税证、商业投资与同盟国友好度。
   - **酒馆（Tavern）**：女招待送礼打听情报、请水手喝酒、流言、招募水手、招募/解雇航海士。
   - **造船厂（Shipyard）**：新建舰船（材质选择 + 舱位改装 + 选配火炮/船首像）、现有船只改造、修理、买卖二手船。
   - **旅馆（Inn）**：住宿休息至**黎明（06:00）/ 夜晚（20:00）/ 凌晨（02:00）**、存档 / 读档。
   - **银行（Bank）**：存款（计息）、贷款（含到期日与催收）。
   - **道具店（Item Shop）**：剑/甲/航海仪器/礼物/消耗品，**严格保留凌晨 `02:00–02:59` 秘密营业稀有装备机制**。
   - **航海公会（Guild）**：委托任务、交纳/出售新发现海域海图（`exploredSectors`）。
   - **王宫（Palace）**：晋见总督/国王、爵位提升、外交关系与任务报告。
   - **教会（Church）**：祈祷（运气/士气）、捐款。
3. **真实全球大地图与航海系统**：
   - 使用真实逆向 `WORLDMAP.LZW`（`1080×540` 全球网格，东西环绕）+ `WINDCUR.DAT`（`45×30` 全球风流表）。
   - **战争迷雾（Fog of War）**：按 `90×45`（`4,050` 扇区）记录探索状态，视野受瞭望手占比与望远镜加成。
   - **禁止**在海面上预标隐藏发现物；玩家必须通过航海指令 **`测量` / `瞭望` / `靠岸登陆探索` / `收帆·扬帆`** 发现补给村落与全球发现物。
   - 严格计算淡水/粮食消耗、坏血病（需青柠/港口治疗）、暴风雨、迷雾海图出售。
4. **多舰回合制战术海战（`16×10` 网格）**：
   - 真实多舰队敌我单位、风向修正行动力（MP）、BFS 可达格高亮、炮击射程与真实弹药消耗。
   - 僚舰 AI 指令（突击/掩护/撤退/全军）、接舷白刃与触发船长单挑、战后**俘虏敌船（占船位）vs 掠夺财物**。
5. **双阶段装备制甲板单挑**：
   - 严格区分**进攻回合（轻击/重击/突刺）**与**防守回合（闪避/格挡/招架）**，结算真实装备武器攻击力与护甲防御力。
6. **6 主角完整原版剧本**：
   - 约翰→里斯本、卡特琳娜→塞维利亚、奥托→伦敦、恩斯特→阿姆斯特丹、皮耶德→热那亚、阿兰→伊斯坦布尔，各自含序章与 4 章主线。

---

## 2. NB3 额度熔断纪律

- 当前阶段：**v4.5 里斯本实景港重铸完成（累计 15/15 项有效调用）** — 第 1 批里斯本地表/城墙/屋顶/海堤/橘实柏树 `4×2` 图集已完成；第 2 批建筑立面遭遇 HTTP 429（预计 4.5h 后重置，0 次重试已停机），改用已生成的 NB3 材质图集 + 高精度建筑合成引擎完成里斯本 `96×96` 全面重铸，并预留 `bldg_*.png` 无缝热替换槽位。
- 熔断铁律：严格 1 并发串行；遇 HTTP 429 **0 次重试立即停止**；遇 HTTP 503 最多等待 15 秒重试 1 次。

---

## 3. 项目工程目录规范

```text
/Volumes/XW2TB/Development/xiaowenz-sea2/
├── AGENTS.md                        # 本文件：原教旨宪章、逆向协议、预算与接力状态
├── dos_game/Uncharted.Waters.2/sea2/# [只读] 原版 DOS 游戏文件（严禁修改！）
├── tools/
│   ├── dos_extract/
│   │   ├── extract_preview.py       # KOEI LS11 解压器 + 头像/港口/风流逆向验证
│   │   ├── export_portrait_refs.py  # 导出单张 DOS 头像与 2x2 重绘参考板
│   │   ├── export_game_data.py      # 导出 windcur.json 与全量 128 张 dos_kao_*.png
│   │   └── export_orthodox_data.py  # 导出 worldmap_1080x540.bin、portmaps.bin 与 7 大文化区图集
│   ├── greybox_forge/
│   │   └── mvp_greyboxes.html       # Three.js 2:1 正交灰盒生成器（shipyard/guild/duel）
│   ├── pixel_prep/
│   │   ├── prepare_plan_a_assets.py # 核心中值 640x360 提取 + 水体 SDF 掩码生成
│   │   └── prepare_mvp_assets.py    # 一期新增 4 项资产提取与 2x2 立绘切片
│   ├── dos_re/                      # 路线 B：原版机器码内核的观测层工具与校验（见第 0 节）
│   │   ├── tsr/uw2trace.asm         # int D1 观测 TSR（v5）
│   │   ├── gen_hooks.py             # 断点/状态字段/场景根/函数名的唯一来源 → game/public/kernel-assets/
│   │   ├── dosbox_session.py        # 模拟器会话、直接内存访问、Tracer
│   │   ├── driver.py                # 按内核自身行为驱动的脚本化游玩（Python tracer）
│   │   ├── bridge_driver.py         # 同一套驱动，事件改读浏览器桥 observe.ts
│   │   ├── selftest.py / textcap.py / bridge_test.py / glyph_cells.py / hookdiff.py / scene_test.py / save_test.py / battle_test.py / heroes_test.py / build_test.py
│   │   ├── exe_map.py / fptr.py / cgraph.py / ancestors.py / xref.py / ghidra/   # 静态分析
│   │   └── stage_game.py            # 把只读原目录镜像到 game/public/dos-game/
│   └── qa/
│       └── verify_game.py           # Playwright 原教旨端到端校验脚本（旧重写版）
├── game/                            # ★ 正式可玩 Web 游戏工程 (Vite + TS + Three.js)
│   ├── kernel/                      # 路线 B 内核页（构建产物 dist/kernel/）：kernel.ts（js-dos 启动/画帧/存档同步）、observe.ts（事件桥）、saves.ts（IndexedDB）
│   ├── public/
│   │   ├── dos-game/                # 原版游戏文件的只读镜像 + manifest.json
│   │   ├── emulators/               # js-dos 的 wdosbox wasm 包
│   │   ├── dos-tools/               # UW2TRACE.COM（观测 TSR）
│   │   ├── kernel-assets/           # gen_hooks.py 生成的 hooks / koei_tw / state_fields / scenes / menus
│   │   ├── data/
│   │   │   ├── windcur.json             # WINDCUR.DAT 45x30 全球风流表
│   │   │   ├── worldmap_1080x540.bin    # WORLDMAP.LZW 解码地形图 (583,200 B)
│   │   │   └── portmaps.bin             # PORTMAP.LZW 101港x96x96 瓦片索引 (930,816 B)
│   │   └── assets/
│   │       ├── portchips/region_0..6.png # PORTCHIP.LZW 7 大文化区 256x240 图集
│   │       ├── scenes/                  # 640x360 Pixel Barista 精绘背景 + 水体掩码
│   │       └── portraits/               # hd_kao_*.png (HD重制) + dos_kao_*.png (128张原版)
│   └── src/
│       ├── main.ts                  # 启动入口与主循环编排
│       ├── data/                    # orthodoxData.ts (24港/24+商品/10船/5材质/5炮/装备/发现物) + stories.ts
│       ├── state/gameState.ts       # 完整原教旨状态与 localStorage 存档/读档
│       ├── audio/seaAudio.ts        # 纯 Web Audio API 程序化音效
│       ├── engine/pixelRenderer.ts  # 96x96城镇 + 1080x540迷雾世界 + 16x10海战 + 双阶段单挑渲染
│       ├── systems/                 # portTownSystem / sailingSystem / battleSystem / duelSystem
│       ├── ui/                      # KOEI 经典指令菜单 + 10大设施窗口 + 海战/单挑 UI
│       └── styles/main.css          # 复古黄铜羊皮纸像素风 UI 样式
├── demos/                           # 历史方案对比原型（保留供参考）
└── out/                             # 临时灰盒、逆向验证图、QA 截图输出
```

---

## 4. DOS 资产逆向协议（已完整验证）

全部解码源码见 [extract_preview.py](file:///Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_extract/extract_preview.py) 与 [export_orthodox_data.py](file:///Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_extract/export_orthodox_data.py)：

- **`LS11` 压缩格式**：`4B magic 'LS11'` + `12B flags` + `256B dict` + `12B` 大端索引表 `(comp_size, uncomp_size, file_offset)`，MSB-first 变长码解码。
- **`WORLDMAP.LZW`（已视觉验证，Layout B）**：
  - 3 块竖向拼接（每块 `45 行 × 30 列` 扇区 = `1,350` 扇区）→ 合并为 **`90 列 × 45 行`** 扇区（`4,050` 扇区）。
  - 每块头部 `1,350 × uint16 LE` 偏移表（`b[:2700]`），数据流位于 `b[2700:]`。
  - 每个扇区 = `12×12` 瓦片（`144` 字节）：若 `len == 1` 全填 `chunk[0]`；否则 `fill = chunk[0]`，`mask = chunk[1:19]`（144-bit MSB-first 掩码），`vals = chunk[19:]` 依次覆写置位格。
  - 总分辨率 **`1080×540`** 瓦片（`583,200 B`）：`0xfd` 深海、`0xfc` 内陆/高原陆地（**非冰川**）、`0x78..0x7d` 荒漠/山地/平原、`0x00..0x0f` 海岸线/河流。
- **`KAO.LZW`**：256 块，含 **128 张完整 `64×80` 3-bit 平面头像**（`row_b3_grp`，1,920 B/张）。
- **`PORTMAP.LZW`**：**101 个港口 × `96×96`** 瓦片索引（9,216 B/港，总 `930,816 B`）。
- **`PORTCHIP.LZW`**：**7 大文化区 × 240 张 `16×16` 4-bit 平面瓦片**（`plane_seq`，30,720 B/区，间隔 4 B 元数据）。
- **`WINDCUR.DAT`**：1,350 B = **`45×30` 全球风向/洋流网格**。
- **`DATA1.LZW`**：19 个核心数值表。
- **待后续扩展**：`CHAR.LZW`/`OPGRAPH.LZW`（`LS10`）、`SNR0~6.DAT/MES`（6 主角原版剧本对话）、`D2.MML`（菅野洋子 FM BGM）。

---

## 5. Plan A（`pixel-barista` V6.2）美术与渲染硬性规范

1. 标准 `2:1` 正交相机（`Azimuth=45°`, `Elevation=30.0°`）。
2. 逻辑分辨率固定 **`640×360`**（全屏 `image-rendering: pixelated` 缩放）；纹理 `NearestFilter` / `generateMipmaps = false`。
3. 统一 `1px` 深炭紫描边 `#241d22`（禁用纯黑 `#000000`）；室外石板中性冷灰 `R - B ≤ 18`。
4. `7 FPS` 步进水体（严格 `*_water_mask.png` 隔离干湿像素）与 `4×4` Bayer 昼夜光照（白天纯净直通 `1.0`）。
5. 角色立绘支持 **HD 重制 ↔ 1994 DOS 原版** 一键切换。

---

## 6. NB3 资产清单与实时状态

> **累计完成：15 项有效调用（一期 10 + v4.0 4 + v4.5 里斯本地表图集 1；v4.5 建筑批遇 429 已熔断）**

| # | 资产标识 | 输出文件 | 状态 | 备注 |
| :---: | :--- | :--- | :---: | :--- |
| 1 | `harbor` (里斯本码头) | `game/public/assets/scenes/harbor_640x360.png` + `*_water_mask.png` | `[x]` | 已完成 |
| 2 | `tavern` (海员酒馆) | `game/public/assets/scenes/tavern_640x360.png` | `[x]` | 已完成 |
| 3 | `market` (里斯本交易所) | `game/public/assets/scenes/market_640x360.png` | `[x]` | 已完成 |
| 4 | `ocean` (伊比利亚海湾底图) | `game/public/assets/scenes/ocean_640x360.png` + `*_water_mask.png` | `[x]` | 已完成 |
| 5 | `battle` (舷侧海战) | `game/public/assets/scenes/battle_640x360.png` + `*_water_mask.png` | `[x]` | 已完成 |
| 6 | `portraits_2x2` (00/01/02/04) | `game/public/assets/portraits/hd_kao_{00,01,02,04}.png` | `[x]` | 约翰/卡特琳娜/奥托/皮耶德 |
| 7 | `shipyard` (里斯本造船厂) | `game/public/assets/scenes/shipyard_640x360.png` + `*_water_mask.png` | `[x]` | 已完成 |
| 8 | `guild` (航海公会/总督府) | `game/public/assets/scenes/guild_640x360.png` | `[x]` | 已完成 |
| 9 | `duel` (甲板单挑空场地) | `game/public/assets/scenes/duel_640x360.png` + `*_water_mask.png` | `[x]` | 已完成 |
| 10 | `portraits_extra_2x2` (05/06/07/10) | `game/public/assets/portraits/hd_kao_{05,06,07,10}.png` | `[x]` | 阿里/管家麦克/公会会长/卡洛斯（v4.0 完成） |
| 11 | `world_terrain_sheet` (`4×2`) | `game/public/assets/world/tile_{ocean,shallows,temperate,arid,highland,coast,fog}.png` + `icon_port.png` | `[x]` | 64×64 无缝世界地图材质 + 描边港口灯塔图标 |
| 12 | `ships_sprites_sheet` (`2×2`) | `game/public/assets/sprites/ship_player_{e,ne,se}.png` + `ship_enemy.png` | `[x]` | 72×64 透明抠图（零品红残边） |
| 13 | `duelists_sprites_sheet` (`2×1`) | `game/public/assets/sprites/duelist_{player,enemy}.png` | `[x]` | 128×128 透明抠图双人船长 |
| 14 | `title_hero_640x360` | `game/public/assets/scenes/title_640x360.png` + `*_water_mask.png` | `[x]` | 金色黄昏贝伦塔与卡拉维尔舰队标题主视觉 |
| 15 | `lisbon_surfaces_4x2` | `game/public/assets/lisbon/tile_{cobble,grass,quay,water,wall,roof,seawall}.png` + `prop_tree.png` | `[x]` | 葡式扇形石砖/花草/冷灰码头/泰加斯水/蓝白瓷砖墙/红瓦/海堤/橘实柏树（v4.5 完成） |
| 16 | `lisbon_buildings_2x2` (待重置) | `game/public/assets/lisbon/bldg_*.png` | `[ ]` | **HTTP 429 等待约 4.5h 重置**（当前已用 #15 NB3 材质图集合成全量 10 栋建筑） |

---

## 7. 构建与校验命令

```bash
# 1. 导出原教旨 DOS 资产（WORLDMAP/PORTMAP/PORTCHIP）
python3 /Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_extract/export_orthodox_data.py

# 2. 类型检查与生产构建（两个入口：dist/index.html 旧重写版、dist/kernel/index.html 原版内核）
cd /Volumes/XW2TB/Development/xiaowenz-sea2/game
npx tsc --noEmit && npm run build

# 3. Playwright 原教旨端到端校验（0 console error，旧重写版）
python3 /Volumes/XW2TB/Development/xiaowenz-sea2/tools/qa/verify_game.py

# 4. 预览构建产物
cd /Volumes/XW2TB/Development/xiaowenz-sea2/game && npx vite preview --host 127.0.0.1 --port 4173 --strictPort

# 5. 路线 B（原版内核 + 观测层）的校验，依次（每个脚本独占一个模拟器会话，不要并行；端口 5277 的开发服务器由脚本自行启动）
cd /Volumes/XW2TB/Development/xiaowenz-sea2
python3 tools/dos_re/gen_hooks.py                                   # 断点/状态字段/场景根/函数名 → game/public/kernel-assets/
python3 tools/dos_re/selftest.py                                    # 离线一致性自检（先跑）
python3 tools/dos_re/textcap.py joao_start --tag txt_joao           # Python tracer 参照采集
python3 tools/dos_re/bridge_test.py                                 # 浏览器桥 vs 参照 + 直接内存对账
python3 tools/dos_re/glyph_cells.py                                 # 字形坐标 vs 截图
python3 tools/dos_re/scene_test.py --tag scene_lisbon               # 走遍里斯本 11 扇门：tracer 与桥逐步比较
python3 tools/dos_re/save_test.py                                   # 城镇内存档 → 刷新 → 读档
python3 tools/dos_re/battle_test.py                                  # 柯钦出航 → F3 戰鬥 → 海战 → 單挑 → 战果 → 回到海上（22 项）
python3 tools/dos_re/heroes_test.py                                  # 六主角开局各经浏览器桥走一遍（新游戏 → 序章 → 母港 → 第一扇门的开场剧本）
python3 tools/dos_re/hookdiff.py --keep --modes walk,bridge,hooked,tsr,hook:print_str,hooked@again  # 透明性差分（walk 必须被检出；模式名见脚本开头）
python3 tools/dos_re/build_test.py                                  # 生产构建的内核页（vite preview 4173）能玩
cd game && npx tsc --noEmit --target ES2022 --module ESNext --moduleResolution bundler --lib ES2022,DOM --strict --skipLibCheck kernel/observe.ts kernel/kernel.ts kernel/saves.ts
```

---

### 进度日志
- `2026-12-19`: 创建 `AGENTS.md` v1.0；完成 LS11 逆向、9/10 NB3 资产、6 主角剧本与简化版 12 港 MVP（`verify_game.py` 0 error）。
- `2026-12-19`: **升级 `AGENTS.md` v2.0（原教旨零简化宪章）**：用户明确要求零简化忠实 1994 DOS 设计、交互、流程与复杂度；已视觉验证 `WORLDMAP.LZW` 真实 `1080×540` 地球地形（Layout B），启动原教旨 v2.0 全面重构。
- `2026-12-19`: **完成原教旨 v2.0 全面重构并验证通过**：
  - 导出 `worldmap_1080x540.bin`（**24/24 全球港口 BFS 连通验证通过**）、`portmaps.bin`（101港×96×96）及 `region_0..6.png`（7 大文化区图集）；
  - 重构 `orthodoxData.ts` 与 `stories.ts`（6 主角真实 1994 母港）；完成 `portTownSystem.ts` / `sailingSystem.ts` / `battleSystem.ts` / `duelSystem.ts` 与 10 大设施窗口；`verify_game.py` 0 error。
- `2026-12-19`: **升级至 v3.0 全量原版 DOS 二进制保真版并验证通过**：
  - 破解 **KOEI-TW 繁体中文编码**（[koei_tw_codec.py](file:///Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_extract/koei_tw_codec.py)，基于 `MAIN.EXE 0x489c0` 笔划表与语料校验，全量 4,303 句 `SNR0..6.MES` + 100 条 `ITEM.MES` **0 未解字符**）；
  - 新增 [export_dos_full.py](file:///Volumes/XW2TB/Development/xiaowenz-sea2/tools/dos_extract/export_dos_full.py)，导出全部 8 份原版数据至 `game/public/data/dos/`：`ports_130.json`（**100 港 + 30 补给村**，`DATA1[15] @0x52b0` 精确世界坐标 + `CHIP_NO.DAT` 7 大文化区 + `ZA_DAT.DAT` 12 建筑门位）、`items_100.json`（**100 道具 + `ITEM.MES` 全文说明**）、`discoveries_100.json`（**100 发现物 `COLONY.DAT`**）、`ships_25.json`（**25 舰船**）、`characters.json`（**122 原版角色**）、`messages.json`（61 菜单 + 1,022 系统讯息）、`scenarios/snr0..6.json`（**4,303 句原版台词 + `SNDT` 多阶段触发器与字节码**）、`d2_bgm.json`（67 首 `D2.MML` 音轨提取 6 大主题）；
  - 新增 **KOEI `SNDT` 剧本虚拟机**（[sndtVm.ts](file:///Volumes/XW2TB/Development/xiaowenz-sea2/game/src/systems/sndtVm.ts)）：破解 `offset + ch.inits[0]` 跳转基址与 `(portIndex << 8) | facilityCode` 触发映射，实时驱动双立绘对话、进门事件与出港剧情（约翰公爵府管家麦克/酒馆/多明戈偷渡、卡特琳娜塞维尔等 6 主角全线接入）；
  - 新增 [dosLoader.ts](file:///Volumes/XW2TB/Development/xiaowenz-sea2/game/src/data/dosLoader.ts) 启动水合全部 130 港村/100 道具/100 发现物/25 船型/122 角色；`portTownSystem.ts` 接入 `ZA_DAT.DAT` 精确门位；`seaAudio.ts` 接入 `D2.MML` Web Audio 2-op FM 合成器；
  - `npx tsc --noEmit && npm run build` 绿灯（0 error），`verify_game.py` v3.0 全部 7 张截图 + `SNR1`/`SNR2` 真机触发校验通过（`console_errors=0`, `page_errors=0`）。零新增 NB3 调用（维持 9/10）。
- `2026-12-20`: **升级至 v4.0 NB3 美术全面重铸与世界地图驾驶体验重构**：
  - 严格串行完成 5 次 NB3 调用（0 次 429，累计 14/14）：补齐 `#05/#06/#07/#10` 高清立绘（约翰开场管家麦克正式升级 HD）、`4×2` 无缝世界地形图集 + `icon_port.png`、`2×2` 舰船精灵表、`2×1` 甲板单挑双人船长精灵表与金色黄昏贝伦塔标题主视觉；新增 [prepare_v4_assets.py](file:///Volumes/XW2TB/Development/xiaowenz-sea2/tools/pixel_prep/prepare_v4_assets.py) 完成泛洪抠图、品红去溢色与 `#241d22` 1px 描边；
  - 全面重构世界地图驾驶手感（[sailingSystem.ts](file:///Volumes/XW2TB/Development/xiaowenz-sea2/game/src/systems/sailingSystem.ts)、[main.ts](file:///Volumes/XW2TB/Development/xiaowenz-sea2/game/src/main.ts)）：还原 1994 原版**扬帆持续巡航**（不再松键急停）、连续角速度转向与风向加减速、左键点海/拖拽设置航线自动领航（带前方避障与黄金虚线航道）、滚轮/`[近景][巡航][远景]` 三档缩放、抵近港口浮窗提示与 `[空格]` 一键停泊/入港；
  - 全面升级世界地图渲染（[pixelRenderer.ts](file:///Volumes/XW2TB/Development/xiaowenz-sea2/game/src/engine/pixelRenderer.ts)）：`2160×1080`（2×）NB3 纹理地球 + `#241d22` 海岸线与浅海白浪、羊皮纸云雾迷雾（带羽化边界）、船尾浪花尾迹、8 向卡拉维尔玩家舰船、海战 `16×10` NB3 战舰精灵与甲板单挑 NB3 双人剑士精灵；新增右上角实时罗盘/风向/航速浮窗；
  - `npx tsc --noEmit && npm run build` 绿灯（0 error），`verify_game.py` 全量断言（含 HD 管家麦克、自动领航西航、空格回港、海战/单挑精灵、`SNR1`/`SNR2`）通过（`console_errors=0`, `page_errors=0`）。
- `2026-12-20` (v4.5): **里斯本 `96×96` 实景港全面重铸**：
  - 严格串行完成第 1 批 NB3 `lisbon_texture_atlas_4x2`（葡式扇形石砖、地中海花草、冷灰花岗岩码头石板、泰加斯河波涛、蓝白 *azulejo* 瓷砖墙、红陶筒瓦、青苔海堤石壁与纯品红抠图橘实柏树）；第 2 批建筑批遇 HTTP 429 按熔断规则 0 重试立即停止；
  - 新增 [prepare_lisbon_assets.py](file:///Volumes/XW2TB/Development/xiaowenz-sea2/tools/pixel_prep/prepare_lisbon_assets.py) 导出 8 项无接缝材质与柏树精灵至 `game/public/assets/lisbon/`；
  - 在 [pixelRenderer.ts](file:///Volumes/XW2TB/Development/xiaowenz-sea2/game/src/engine/pixelRenderer.ts) 中新增里斯本专属 `1920×1920`（`20px/tile`）预烘焙地表画布与 Y 排序渲染器：彻底消除原版 8 色抖动瓦片，使用 NB3 材质合成 10 栋标志建筑（港务海关、交易所与法雷尔宅邸双门厅、造船厂木吊机、双塔玫瑰窗大教堂、酒馆、旅馆、银行、道具店 02:00 密商紫灯、航海公会、王宫城门）、泰加斯河停泊 3 艘 NB3 卡拉维尔缆绳系泊舰船、街头铸铁灯柱（21:00 夜间暖黄光晕）、货运木箱酒桶、3 名巡逻 NPC 与升级版船长约翰步行精灵；
  - `verify_game.py` 新增 `02b_lisbon_plaza_walk.png` 与 `02c_lisbon_night_lanterns.png` 校验通过（`console_errors=0`, `page_errors=0`）。
- `2026-12-20` (路线 B): **改以原版机器码为内核 + 观测层**（见第 0 节）：
  - `game/kernel/`：js-dos 原样运行 1994 原版（`kernel.ts`），新增 `observe.ts` 事件桥（`?observe=1`），静态数据由 `tools/dos_re/gen_hooks.py` 生成；
  - `tools/dos_re/tsr/uw2trace.asm` 迭代到 v5（命中时取 DS 字段 + 字符串竞技场；修复了 DS 切换后未加 `cs:` 前缀、表项序号仍按 16 字节计算、驻留上限未覆盖竞技场三处会导致内存污染/丢记录的缺陷）；`tools/dos_re/` 新增 `exe_map.py`、`exe_names.json`、`text_events.py`、`textcap.py`、`glyph_cells.py`、`bridge_test.py`、`gen_hooks.py`、`bridge`/`textcap` 校验；
  - 定位并逐字节核实了原版文本管线与字符串控制码格式，字形坐标对截图逐格核对；浏览器桥与 Python 参照采集在新游戏全流程上事件一致（`out/dos_ref/traces/`）；
  - 未动：`game/src/`（旧重写版）、NB3 资产、原版游戏目录。
- `2026-12-20` (路线 B 验证轮): **整套校验重跑，查出并修复一个真实缺陷**：
  - 缺陷：观测桥每帧调用 `Module._dumpMemory(1)` 把客户机前 1 MiB 经页处理器走一遍，实测会改变游戏画面。归因实验（`hookdiff.py`，9 个对照运行）把它定位到这一步；修复为常规内存直接读写（`observe.ts`、`dosbox_session.py`），`?observe=refresh` 模式随之删除；
  - `hookdiff.py` 重写判据：对照运行之间内容一致（≥80%，忽略闪烁）即判定，动画不再成为免判理由；`walk`（测试注入的旧内存遍历）作为必须被检出的阴性对照；`selftest.py` 新增两处宿主直接内存路径的护栏；
  - 本轮顺带修复的工具缺陷：`Tracer.add_hook` 被误删、分词器在 ESC 码前不落盘（Python 与 TypeScript）、函数图不认命名地址、参照采集二次排空丢记录、采集器丢 `found/waited` 字段导致序章多按 24 次回车；
  - 结果见第 0 节"校验状态"：自检 40 项通过；参照采集与桥的命中数 = 事件数；桥 vs 参照 220 + 565 个事件一致；直接内存 == 页处理器视图（640 KiB 逐字节）；修复后观测运行 0 处 FAIL、`walk` 被检出 4 处；项目构建、内核页类型检查、旧重写版 `verify_game.py` 通过；
  - 未动：`game/src/`、NB3 资产、原版游戏目录。
- `2026-12-21` (路线 B：海战、單挑、六主角): **运行时观测扩到整场海战、單挑与六主角开局；整套校验以最后一轮为准（数字见 0.6）**：
  - `tools/dos_re/battle_test.py` 重写为经浏览器桥走完一场海战（22 项检查）：柯钦出厂存档出航 → F3 戰鬥 → 舰队列表 → 序曲 → 指令菜单 → 移動 → 攻擊 → 與敵船長決鬥嗎？ → **單挑**（原版 `IKKI` 画面：双方姓名与装备、回合攻擊/防禦三招、HP、擊敗對手。）→ 战果（0x341、戰利品、選哪隻船、0x22D 名字网格命名、艦隊表 / 货舱列表 / 数字键盘、還剩留積載、0x33F）→ 回到海上。敌舰队的相邻位置与水手数是测试注入，其余全是程序自己的流程；过程中读出的原版结构都写进了第 0 节（舰队表、開戰入口、`battle_round`、先移動后攻擊、接舷判定、名字网格、四种不经 `wait_input` 的等键）；码表补了單挑画面的姓名分隔符 0x8147（`koei_tw.json` 13146 码）；
  - 驱动修了两处真实缺陷：`town_free`——城镇空闲时 `port_read_input` 自己每帧重画 NPC 与时钟，栈在"输入循环"与"重画"之间来回，旧的"前两帧"规则与重画周期混叠而间歇性失败；`at_menu`——名字网格经 `poll_key` 0FEA:3572 等键，不在 `wait_input` 里，`to_lisbon` 过去每个键都要空等 20 s。另新增 `box_waiting`（文字框 `sub_0FEA_490B`）与 `list_waiting`（`list_menu` 0FEA:5BD0）；
  - 新增 `tools/dos_re/heroes_test.py`：六位主角各自 新游戏 → 序章 → 母港（里斯本/塞維爾/倫敦/阿姆斯特丹/熱那亞/伊斯坦堡，与原版一致）→ 第一扇门（市集）的开场剧本（各自的台词由内核打印、经桥读出）→ 回到城镇；
  - 清理了 `out/dos_ref/` 里约 470 张探索性截图，只留各校验脚本自己的产物（海战截图在 `out/dos_ref/battle/`）；
  - 链里 `hookdiff.py` 第一次因模式名写错（`hook_print_str`，脚本认的是 `hook:print_str`）退出 1，改正后重跑通过——是我调用上的错，不是观测层的缺陷；
  - 未动：`game/src/`、NB3 资产、原版游戏目录；新 UI/UX 未开始；未观测到的部分见 0.7。
