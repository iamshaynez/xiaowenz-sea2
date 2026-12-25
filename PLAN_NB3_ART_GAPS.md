# 《大航海時代 II》油画重製版 — Nano Banana 3 缺口美术生成与接线执行 Plan

> **后续新任务请读新总 Plan**：本文件的必选 C1/C2 已全部完成并接线（M2 已验收）；旧 **§5.2 可选 O1（16 船壳参考）已被新总 Plan 的 S1 批次取代**（新发现原版 `GRAPH.DAT` 块 `28+shipType` 有 25 张各船型专属原图，用它们作参考更准确）。后续所有还需要 NB3 的素材（C2 漏掉的 4 张灾害/事件 CG、结局插画、25 船型独立大图、76 港专属全景、85 发现物图、43 道具图标等）一律以根目录 **`PLAN_NB3_ALL_REMAINING.md`** 为唯一现行清单。

> **文件用途**：本文件是交给**拥有 Nano Banana 3（Gemini 图像生成）能力的外部执行 Agent** 的完整、自包含作业手册。目标是补齐重制版「剧情事件插画 / 海上危机与探索插画」在油画化时被丢弃、只能用文字正则套 6 张通用背景的问题，并给出可选的船型独立船卡大图批次、后处理、WebP 入库、代码接线和真机验收步骤。
>
> **编写日期**：2026-12-23（基于当日真机审计、反汇编与原版图像渲染取证）。
>
> **当前执行状态（2026-12-24 更新）**：**必选 C1（27/27）+ C2（6/6）已完成 NB3 生图、人工看图验收、M1 三通道后处理入库（33 键 × 3 = 99 个新 WebP，`public` 共 504 WebP / 0 PNG），并已完成 M2 代码接线与真机回归验收。** 可选 **O1（25 张独立船卡）未执行**（用户默认 0 配额方案，代码已接好 `shipCardImageUrl` 默认复用现有船壳并支持未来 O1 自动切换）。第 9 节两个 0-NB3 纯代码/量图附记项**尚未执行**，已如实写入 `AGENTS.md` 第 7 节已知边界。详见第 8.5 节执行回执。
>
> **本 Plan 已提前替你完成的前期工作（执行前请先用 `ls` 核实仍在）**：
> 1. **33 张正式目标 + 1 张黑名单的原版 DOS 原图参考 PNG 已全部抓取并逐张人眼核实**。它们是未修改的 `MAIN.EXE` 在浏览器 DOSBox 里亲自渲染出来的原图像素（用一次临时 15 字节测试桩调用原版函数后截图，已 34/34 恢复原字节，0 console error，报告在 `out/nb3_raw/refs/art_gaps/reference_capture_report.json`）。
> 2. 参考图与 `catalog.json` 已放在**非 `.gitignore` 目录** `tools/pixel_prep/nb3_refs/`，不依赖 gitignore 的 `out/`。`catalog.json` 内含每项的精确源文件块号/去重别名、亲眼核对的中文画面描述、现成的完整英文提示词 `prompt`、目标 `mode` 等。
> 3. **两个可直接运行的配套 Python 脚本已写入仓库**（本 Plan 附录 A/B 内嵌的源码与它们**完全一致**）：
>    - `tools/dos_re/capture_cg_refs.py`（万一参考 PNG 丢失时重抓；已经过离线规划/字节/恢复逻辑校验，其核心 15 字节桩方法已真机跑通 34/34）
>    - `tools/pixel_prep/process_nb3_art_gaps.py`（后处理：三通道 Depth-Anything-V2 + WebP 入库 + 安全清理；已通过 `py_compile` 与 `--dry-run` 验证）
> 4. 现有仓库基线未改：写本文件前 `selftest.py` **82/82 通过**、`game/public/assets/renaissance/` 现有 **405 个 WebP、0 个 PNG**、`OIL_CATALOG` **67 键**。本 Plan 阶段 0 只新增了参考图目录和上述两个脚本文件，**尚未消耗任何 NB3 配额、未改任何游戏源码**。

---

## 0. 一页摘要（执行顺序速览）

| 阶段 | 内容 | NB3 调用数（上限） | 是否默认必做 | 产物 |
|---|---|---:|---|---|
| **C1** | 27 张独立剧情事件 CG（由 `EVENT0..6.DAT` 共 32 个源块按 MD5 去重而来） | **27 次**（不含单张不合格重画） | **必做** | `scenes/story_ev_01..27_{color,depth,normal}.webp` |
| **C2** | 6 张功能/危机/探索/海难事件 CG（`GRAPH.DAT` 块 `57, 58, 59, 61, 63, 64`） | **6 次**（不含单张重画） | **必做** | `scenes/story_g_*_{color,depth,normal}.webp` |
| **代码接线** | `assets.ts` 注册 33 个 POM 键 + 映射表；`observe.ts` / `model.ts` / `uiOverlay.ts` / `main.ts` 接线 | **0** | **必做（M1 可只入库先验，M2 接线）** | `OIL_CATALOG` **67 → 100 键**；WebP **405 → 504** |
| **O1（可选）** | 25 种 `shipType` 各自独立的船卡大图（不用 2×2 拼图，逐张透明抠图） | **25 次** | **默认不做**（默认 0 NB3 复用现有 `ship_*.webp` 船壳） | `portraits/shipcard_00..24.webp`（可选，+25 WebP → 总 529） |
| **0 NB3 项** | 补给村 3 张已有画的分流、12 张已有背景的热点表（24 港图钉错位）等 | **0** | 代码/量图任务（见第 9 节） | 不生成任何新图 |

**最小安全执行路线建议**：先跑 **C1 + C2 共 33 张** NB3 生图 → 跑 `process_nb3_art_gaps.py` 入库三通道 → 做**纯资产验收（M1，此时不改游戏源码也能验收）** → 再做 **代码接线（M2）** 与真机测试。O1 只有用户明确回复「要画 25 张独立船卡大图」时才执行。

---

## 1. 项目铁律与 NB3 配额纪律（违反即返工）

### 1.1 项目铁律（摘自根目录 `AGENTS.md`，必须原样遵守）

1. **内核与规则零改动**：游戏规则、经济、物价、船数值、剧情判定全在原版 `MAIN.EXE`。重制层代码只做「显示真实状态 + 把玩家操作转成真实 DOS 按键」。**禁止在 TS 里自写/近似游戏规则，禁止改 `MAIN.EXE` 字节。**
2. **原版目录只读**：`dos_game/` **严禁修改**。重制层运行代码**严禁新增任何游戏数据内存写入**（本美术任务完全不需要任何新的重制层内存写入；若跑测试脚本做测试注入，只能写在 Python 测试脚本里，并且逐条登记到该测试报告 JSON 的 `injected` 字段）。
3. **常规内存直接读写规范**：浏览器里操作 guest RAM 一律用 `obs.readDgroup` / `obs.mem.read(physAddr, n)` / `obs.mem.write(physAddr, bytes)`（`physAddr` 是含运行时段基址的物理地址，例如 `((obs.exeBase + seg) << 4) + off`）。**严禁裸写 `HEAPU8[phys]`（漏加 `MemBase` 会破坏宿主 WASM 堆）。**
4. **模拟器会话严格串行**：
   - 同一时间只跑一个模拟器测试脚本，不并行开多个 DOSBox 实例。
   - 模拟器会话运行期间**不要改 `game/kernel/*` 或 `game/public/*`**（Vite HMR 会杀掉会话）。后处理脚本要往 `game/public/assets/` 写 WebP 时，必须先确认没有任何模拟器测试或 preview 正在运行；代码改完先停测试、重新 `npm run build` 再测。
   - 长时间测试输出重定向到日志文件再 `tail`/`cat`，**不要管道给 `head`**（BrokenPipeError 会杀 Python 并留下孤儿 Chromium）。
   - 端口约定：dev `5277`、preview `4173`、e2e `4175`；**`5199` 和 `5173` 属于别的项目，绝不使用、绝不动 5173 上的进程**。参考图重抓脚本自带独占 preview 端口 **`4189`**，跑完自动杀进程组。
5. **除非用户明确要求，绝不执行 `git commit` 或 `git push`。**
6. 不修改 `game/public/emulators/` 与 `game/public/dos-tools/UW2TRACE.COM`（本 Plan 的代码接线**不改 `hooks.json`、不重编 TSR**，只改 TS）。

### 1.2 Nano Banana 3 调用纪律（沿用仓库既有批次规矩）

- **使用方式**：用你所在环境里的 Nano Banana 3 图像生成工具/接口（Gemini 图像生成模型，具体模型 ID 与鉴权按用户环境配置；**不要把任何 API key 硬编码或写进仓库文件**）。图生图参考请传该条目的 `refPng` 本地图片文件。
- **严格 1 并发串行**：一次只发 1 张图的生成请求，等返回、落盘、检查完再发下一张。**绝不并行请求。**
- **HTTP 429（配额/限流）**：**0 重试，立即停止后续所有 NB3 调用**。立刻把断点 manifest 写盘（见第 6 节格式），向用户如实报告已完成哪几张、停在哪个 key、错误原文，等用户处理配额后再从断点继续。
- **HTTP 503（服务暂不可用）**：最多等待 **15 秒**后重试 **1 次**；若仍 503，按断点落盘并停止，不要死循环重试。
- **原图母版只存不毁**：原始 PNG 原样写到新目录 `out/nb3_raw/c1_event_cg/<key>.png` 与 `out/nb3_raw/c2_incident_cg/<key>.png`（O1 写 `out/nb3_raw/o1_ship_cards/<key>.png`）。**严禁覆盖 `out/nb3_raw/b0`、`b1`、`b2`** 里已有的历史母图，也不要覆盖已有成品 `city_*` / `region_*` / `supply_*` 的 PNG。
- **断点落盘**：每成功生成并人工看图验收通过 1 张，就立即更新该批次 `manifest.json`（把该 key → 原始 PNG 绝对路径写入 `items`），这样哪怕中途 429 停机，后处理脚本随时能处理已完成子集。

---

## 2. 先读防误烧清单：这些东西**绝对不要用 NB3 重画**

以下对象要么已经画好躺在仓库里，要么属于纯代码 bug 或 UI 组件工作，用 NB3 画只会浪费配额、甚至画错内容。**执行 Agent 请把本表当成硬约束。**

| 对象 | 现状（已核实） | 正确处理方式 | 严禁做什么 |
|---|---|---|---|
| **`GRAPH.DAT` 块 `60`** | **黑底橙字的「KOEI」公司社标 LOGO**（`208×112`）。静态调用 `0FEA:776A`（`mov bx,0x3C`）属于退出/结束到 KOEI 标识路径，根本不是游戏剧情结局画。证据参考图：`tools/pixel_prep/nb3_refs/BLACKLIST_graph_block60_koei_logo.png` | **直接排除在 C2 外**；`GRAPH_EVENT_CG_KEYS` 里**绝不能出现 `60`**，运行时也不把它映射成任何油画背景 | 严禁把 KOEI LOGO 画成油画、严禁加进 `OIL_CATALOG` |
| 12 类设施室内油画（`harbor/market/tavern/shipyard/...`） | 12 张 POM 三通道已全在 `scenes/`，`OIL_CATALOG` 已注册 | 造船厂/市场/银行等顶菜单及子菜单背景继续复用对应设施键 | 不要重画室内背景，更不要在背景里画「假船价/假商品文字/假按钮」 |
| 46 张城镇全景（`towns/`，24 张专属城市 + 18 张区域变体 + 4 张补给村） | 138 个 WebP 已全部入库 | 继续按现有 `resolveTownBackdropKey` 使用 | 不要为「24 港图钉错位」或「补给村分流」去重画全景——它们是**纯代码/坐标表问题**（见第 9 节） |
| 4 张补给村画中的 `supply_village_arid / east / newworld` | 文件已存在且图钉表也量好了，但因 `model.readHud` 不给补给村赋 `cultureRegion` 导致永远选不到 | 改代码用 `pn[0x15] & 7` 给补给村赋文化区（第 9 节） | 不要重新画 4 张补给村画 |
| 人物立绘 `kao_*.webp`（128 张）与 `expr_*`（24 张） | `portraits/` 152 个 WebP 全部在位；`char_record` 共 120 槽，0～127 全覆盖 | 继续使用 `resolvePortraitAsset` | 本任务不重画立绘（旧 Plan 第 3.2 节的可选 `expr` 扩展不属于本任务，未经用户点头不要做） |
| 单挑 16 姿势、海战/港口/特效 36 张 `sea/` 精灵 | `duel/` 16 + `sea/` 36 全部在位 | 继续使用；单挑姿势按所选招式映射属于纯代码扩展 | 不要重画单挑或海精灵 |
| **16 张现成 3/4 侧视油画船壳**（`ship_sloop / frigate / galleon / carrack ...`） | 已核实是**高质量、透明底、3/4 侧视文艺复兴油画船**（最大边 256px） | **默认直接复用**做造船/舰船卡配图（用现成 `SHIP_TYPE_SPRITE[shipType]` 映射，0 NB3） | 默认不要为重画船壳花 25 次配额（除非用户点名要 O1） |
| `GRAPH.DAT` 块 `22`（`368×152`） | 由公共开窗函数 `0FEA:B6BC` 画出的**通用表格窗口底框**（被 `B1A0` 船卡、`4AEA` 买商品、商店、支持度等十余个表格共用） | 新 UI 用 DOM/CSS `.brass-panel` 面板替代 | 不要用 NB3 画静态窗口框去套不同表格 |
| `GRAPH.DAT` 块 `6..21`（16 块 `136×112`） | `8EBC` 在各设施/菜单退出时按 `6+si` 画的**场景底图还原块** | 重制层已用实时 WebGL 油画海图/油画全景替代 | 不要重画背景还原块 |
| `GRAPH.DAT` 块 `1`（`136×152`）与块 `25`（`640×400`）等 UI 框/海图框 | `1` 是数字键盘底框（`51A9` 调用），`25` 是海图底框（`DB1E` 调用） | 数字键盘用自绘 DOM `NumberPadDialog`；航海图用 `seaRenaissanceRenderer` 或专用油画海图查看器 | 不要用静态 NB3 画替代需要实时数据的键盘/海图 |
| `GRAPH.DAT` 块 `28..52`（25 块 `128×96`） | 原版船型插图（`8050` 以 `BX = shipType + 28` 画出） | 卡片上直接显示映射的油画船壳（第 5 节） | 不要为小尺寸原图块再花配额重画（默认方案） |
| 列表选择器 `list_menu`、数字键盘 `592A`、网格 `character_select`、人员属性清单 UI | 这些是**实时数据 + 交互控件界面**，不是一幅背景画 | 属于代码层 UI 组件任务（`ListPicker` / `NumberPadDialog` / `GridPicker` / 人物卡 DOM） | **严禁**把写着固定商品名/固定价格/固定菜单项的图片当交互界面生成 |

---

## 3. 已备好的输入参考资产（直接可用，无需碰反汇编）

### 3.1 目录与文件清单（非 gitignore，跨会话可读）

路径：**`tools/pixel_prep/nb3_refs/`**

| 文件/子目录 | 内容 | 用途 |
|---|---|---|
| `catalog.json` | **主清单**：含 `items`（33 项，每项含 `key`、`batch`、`group`、`origW/origH`、`mode`、`refPng`、`rawOutPng`、`subjectZh`、`prompt`、C1 的 `aliases/primarySource/md5Prefix` 或 C2 的 `graphBlock`）与 `blacklist`（块 60 KOEI LOGO） | 执行时优先直接读取 `catalog.json` 的 `item.prompt` 和 `item.refPng` 调 NB3 |
| `story_ev_01.png` … `story_ev_27.png` | 27 张去重剧情 CG 的**干净原版像素参考图**（每张 `192×144`，精确裁自原版图块左上角，无蓝边、无文字框、无字符） | NB3 图生图参考图 |
| `story_g_57.png`, `58`, `59`, `61`, `63`, `64`（共 6 个文件） | 6 张功能 CG 的干净原版参考图（`57` `240×160`、`58` `240×160`、`59` `240×160`、`61` `272×176`、`63` `240×160`、`64` `240×160`） | NB3 图生图参考图 |
| `BLACKLIST_graph_block60_koei_logo.png` | 黑名单物证图（KOEI 橙字社标） | 仅供你核对「为什么块 60 被排除」，**绝不传给 NB3 重画** |
| `ship_hulls/`（16 张 PNG） | 现有 16 张油画船壳 `ship_*.webp` 转出的无损 RGBA PNG 参考图 | **仅当用户批准跑可选 O1 时**作为船型图生图参考 |

**换工作区/跨机器提示**：`out/` 目录在 `.gitignore` 里（若另一 Agent 在新 clone 里跑，`out/` 可能没有）；而 `tools/pixel_prep/nb3_refs/` **不在 `.gitignore` 中**（目前是工作区里未被提交的文件，用户可自行决定是否提交，但同工作区下别的 Agent 一定能直接读到）。若参考图意外缺失，仓库里已提供一键重抓脚本（附录 A）：`python3 tools/dos_re/capture_cg_refs.py`，它会重新在独占端口 4189 串行渲染并验证与 `catalog.json` 的 27 个键别名完全一致。

### 3.2 原始图形块参数（已机器核实，供你理解比例与来源）

- **`GRAPH.DAT`**：文件头是大端 u32 偏移表，共 **65 个块（索引 0～64）**。每块开头 4 字节是 `LE u16 width, height`（65/65 全部通过 `1..640, 1..400` 合法性验证）。
- **`EVENT0..6.DAT`**：纯图形块档案，首大端 u32 是块 0 的字节偏移（因此块数 = `首偏移 / 4`）。`EVENT0` 1 块，`EVENT1/3/4` 各 5 块，`EVENT2/5` 各 6 块，`EVENT6` 4 块，共 **32 块，MD5 去重后正好 27 张**。32 块尺寸全部是 **`192×144`（4:3）**。
- **运行期归属映射（直接反汇编 `MAIN.EXE` 得出）**：
  - 主角 `heroIndex`：`0 約翰, 1 卡特琳娜, 2 奧托, 3 恩斯特, 4 皮耶德, 5 阿蘭`。
  - `story_read_graphic`（`2E09:3DF1`）在画图前把 `DGROUP[0xA89]` 写成 `heroIndex + 0x31`（ASCII `'1'..'6'`），临时把 `DG[0x3D8]` 文件句柄切到 `C:EVENT*.DAT`，以 `AX = 像素 x`、`DX = 像素 y`、`BX/BL = 块号` 调 `draw_graphic`（`0000:5B5D`），画完立刻关回并重开 `C:GRAPH.DAT`。
  - 剧本字节码里画该图的指令码是 `0xCB`（6 字节：`CB <x BE u16> <y BE u16> <blockId u8>`），真机抽到的实际坐标恒为 `x=112px, y=24px`（192×144 图块占据屏幕左上方/中部插图框）。
  - **`draw_graphic` 的栈顶调用返回地址**：`story_read_graphic` 内 `lcall 0, 0x5B5D` 在 `2E09:3E1D`，所以**断点现场的内层返回地址（即 `observe.ts` 已计算好的 `e.caller`）恒等于 `'2E09:3E22'`**。这就是接线时 100% 区分「剧情 `EVENT` 插图」与「公共 `GRAPH.DAT` 图块」的零成本判据——TSR 断点瞬间就记录了这个返回地址，不依赖轮询时的栈扫描。
  - 附带核实修正：`draw_graphic` 的寄存器 `AX` **本身就是像素 x（0..640）**（函数 `0000:0BCC` 检查 `x + width <= 640`、`y + height <= 400`），而现有 `game/kernel/observe.ts` 写成 `extra.x = r.ax * 8` 是错的（会放大 8 倍）。本 Plan 的接线步骤包含顺手修正这一行。

---

## 4. 必做批次：C1（27 张剧情 CG）+ C2（6 张功能事件 CG）

### 4.1 目标产物与比例转换规则

- **原图是 4:3（`192×144`）的内嵌插图框，不是全屏背景**；C2 原图多为 `240×160`（3:2）。但重制版剧情页使用 `sceneRenderer` 全屏 `1280×720` POM 渲染，因此目标统一做成 **16:9 宽幅油画 POM 三通道**。
- **不是拉伸原图**：用图生图让 NB3 **保持参考图的人物数量、面孔朝向、动作关系、道具、时代与故事氛围，把周围环境自然扩画成 16:9 宽银幕构图**（`crop_exact_16x9` 后处理还会兜底做零拉伸精确裁切）。
- **人物脸部位置约束（提示词里已写入）**：所有人物面部与核心叙事焦点放在画面**上部 72%** 内，底部 **28%** 留给地板/桌面/衣摆/海面等安静背景——因为 `uiOverlay` 底部会叠 `#dialogue-box` 与左右立绘槽，防止底部栏挡住主角脸。
- **严禁画面内出现**：文字、字母、数字、招牌字、旗帜上的字母、水印、签名、对话框、UI 窗口边框、装饰相框、黑边 letterbox。原因：静态假文字会被当真的显示，且 POM 法线贴图会把假边框/假字当浮雕产生奇怪光照。
- **建议工具参数**：若你的 NB3 工具支持比例参数（如 `aspect_ratio: "16:9"`），设为 `16:9`；若只支持固定尺寸，选 `1376×768` / `1344×768` 这类接近 16:9 的横图即可（附录 B 后处理会自动精确裁成整数比例 16:9 母版，再出 1280×720 / 640×360 三通道）。

### 4.2 C1 清单（27 张，`batch: "c1_event_cg"`）

下表的中文画面描述**已由本 Plan 编写者逐张看原版实渲染图核实**（不是根据块号猜的）。完整英文提示词见 `catalog.json` 各项 `prompt`，或直接从下方第 4.4 节复制。

| Key | 源档案块别名（同一 MD5 去重图） | 原尺寸 | `mode` | 参考图路径 | 亲眼核实的画面内容（中文） |
|---|---|---|---|---|---|
| `story_ev_01` | `EVENT0[0]`、`EVENT3[4]`、`EVENT5[5]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_01.png` | 一艘挂深色帆（带十字纹章）的大型欧式盖伦帆船在蔚蓝海面破浪前行，多层尾楼与白色船帆细节清晰，蓝天白云 |
| `story_ev_02` | `EVENT1[0]`、`EVENT2[0]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_02.png` | 三名年轻人剑拔弩张的对峙近景：左侧红卷发女子愤怒斜举利剑，中间金发蓝衣年轻贵族侧脸冷峻，右后一名金发少年/少女惊愕注视，放射状深色张力背景 |
| `story_ev_03` | `EVENT1[1]`、`EVENT2[1]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_03.png` | 海港帆船前的四人伙伴群像：左深发黑衣男子开怀笑谈，右上金发蓝衣少年握拳微笑，右下红棕发女子神情惊讶，背景蓝天碧海与木帆船桅帆 |
| `story_ev_04` | `EVENT1[2]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_04.png` | 海港阅兵/军职授任场面：金发蓝甲青年军官与披深蓝披风的棕发指挥官在军旗与持长矛士兵队列前郑重握手，红旗与蓝天辉映 |
| `story_ev_05` | `EVENT1[3]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_05.png` | 古典宅邸书房门口的白发白须老贵族与年轻随从：紫袍金边马甲的年长绅士正抬手嘱咐，身后铁艺雕花门框内一名棕发年轻人低头聆听，庭院绿意隐约可见 |
| `story_ev_06` | `EVENT1[4]`、`EVENT2[2]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_06.png` | 冲天火海中的海战/纵火激战：前景怒目圆睁的黑发男子拔剑嘶喊，身后燃烧的木帆船、翻滚浓烟与金橙色烈火吞噬画面 |
| `story_ev_07` | `EVENT2[3]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_07.png` | 古典拱廊室内的沉思密谈：右侧红棕发女子披橙红斗篷手托下颌沉思，左侧拱门阴影下金发少年与棕发少年在倾听 |
| `story_ev_08` | `EVENT2[4]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_08.png` | 船上水手眺望远处海面相撞/燃烧的帆船：前景栏杆旁白衣水手与橙衣男子回望，后方绿衣少年，远处海面上有一艘帆船正燃起熊熊烈焰与浓烟 |
| `story_ev_09` | `EVENT2[5]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_09.png` | 海战胜利欢呼群像与远方海战：前景粉衣红发女子、蓝衣少年与绿衣头巾水手们举手欢呼，远景蔚蓝海面上多艘战舰交火、炮火硝烟升腾 |
| `story_ev_10` | `EVENT3[0]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_10.png` | 酒馆长桌上堆满大块金块与欢笑人群：满桌金条金砖闪闪发光，周围白衣商人、红头巾男子与戴帽老者开怀大笑 |
| `story_ev_11` | `EVENT3[1]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_11.png` | 书房密室内三人对坐密谈：白发蓝袍年长绅士侧脸陈词，红卷发粉衣人托腮沉思，后方黑发随从侍立，深色木书架与一杯红酒 |
| `story_ev_12` | `EVENT3[2]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_12.png` | 港口码头上的两位绅士与白色帆船：白发蓝披风年长绅士微笑叉腰，黑发绿衣青年相伴，背景停泊的白色风帆帆船与碧海蓝天 |
| `story_ev_13` | `EVENT3[3]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_13.png` | 酒馆烛光下痛饮密谈的两位男子：黑发男子仰头举杯大口喝酒，白发年长男子双手捧银杯，桌上烛台火光摇曳 |
| `story_ev_14` | `EVENT4[0]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_14.png` | 东亚庭院回廊前的黑发齐刘海少女正面半身像：穿棕色传统对襟衣裳，背景是东方格栅门窗与绿意庭院日光 |
| `story_ev_15` | `EVENT4[1]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_15.png` | 船舱航海桌旁的议事：右侧金发白衣男子伸臂指点航线，左绿衣黑发男子托腮倾听，中间黑发少年惊讶睁大眼，桌上铺海图与红色小圆杯 |
| `story_ev_16` | `EVENT4[2]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_16.png` | 蓝色柔光背景中的男女双人温柔特写：黑发齐刘海女子与金发男子并肩靠近低头凝视，神情羞涩温柔 |
| `story_ev_17` | `EVENT4[3]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_17.png` | 绿树庭院人群前的结交握手：左绿袍黑发男子与右金发青年双手紧握，中间黑发少年/少女低头，周围各色长袍市民微笑围观 |
| `story_ev_18` | `EVENT4[4]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_18.png` | 帆船甲板上的兴奋指点与欢呼：金发白衣少年侧脸微笑，绿衣棕发男子张嘴大笑伸臂向左前方指去，下方黑发少年仰望，背景满帆与蓝天 |
| `story_ev_19` | `EVENT5[0]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_19.png` | 海边帆船旁装载行李的两人：左橙衣红棕发男子肩扛大麻袋微笑，右绿衣黑发男子弯腰搬起棕色货箱，背景是停靠的木帆船与碧海 |
| `story_ev_20` | `EVENT5[1]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_20.png` | 室内年轻人展示一件带链金器/提灯圣物：橙棕外套青年微笑讲解并举着金色链饰器物，右侧深发男子凝神细看，背景货架与三名围观者 |
| `story_ev_21` | `EVENT5[2]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_21.png` | 室内金发卷发优雅女子与两名看呆的男子：金发女子披蓝紫衣粉巾从容微笑轻抚披肩，后方橙衣红发男子惊讶张嘴，最右少年双手托腮 |
| `story_ev_22` | `EVENT5[3]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_22.png` | 阳光海岸沙滩上的野外救助：红发橙衣男子蹲在沙滩上扶查看一位倒地灰紫衣人，后方背包裹绿衣同伴跑赶来，背景海湾与青山 |
| `story_ev_23` | `EVENT5[4]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_23.png` | 红棕短发青年高举顶端带金色太阳放射纹圆盘的权杖/圣杖，身穿蓝绿翻领军服与橙红肩饰，深蓝放射线背景，神情坚毅 |
| `story_ev_24` | `EVENT6[0]` | `192×144` | `title` | `tools/pixel_prep/nb3_refs/story_ev_24.png` | 中东/奥斯曼风格石砌圆拱门建筑前的人群：穿绿袍白腰带的男子与怀抱账簿/书本的男女及众多市民在拱门下交谈 |
| `story_ev_25` | `EVENT6[1]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_25.png` | 三位头巾男子手提鼓鼓钱袋/金袋开怀大笑：中间年轻男子双手各提一只沉甸甸的钱袋，两侧同伴提袋微笑，橄榄金暖色背景 |
| `story_ev_26` | `EVENT6[2]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_26.png` | 波斯/阿拉伯风室内窗边男女：左戴头巾面纱女子在桌边低头（桌上深色长颈油灯瓶），右深色卷发男子抱臂站立，暖色窗光 |
| `story_ev_27` | `EVENT6[3]` | `192×144` | `interior` | `tools/pixel_prep/nb3_refs/story_ev_27.png` | 深夜密谈近景：左侧戴大红头巾蓄黑胡子的男子手托腮神情凝重沉思，右侧前景一位包浅色头巾人物的侧背影，深蓝暗色背景 |

### 4.3 C2 清单（6 张，`batch: "c2_incident_cg"`，**已排除 KOEI LOGO 块 60**）

| Key | 源图位置 | 原尺寸 | `mode` | 参考图路径 | 典型出现场景与画面内容（中文） |
|---|---|---|---|---|---|
| `story_g_57` | `GRAPH.DAT` 块 `57` | `240×160` | `interior` | `tools/pixel_prep/nb3_refs/story_g_57.png` | **船上货舱闹鼠患：木船货舱/甲板下层里，两名水手拿着灯笼惊慌查看，数只大老鼠在木箱与缆绳间乱窜（前景老鼠清晰）**。场景：海上航行随机危机：鼠患（调用函数 `0FEA:94B8`，后接消息号 `0x1D9`=473「船長，好像鬧老鼠了。」） |
| `story_g_58` | `GRAPH.DAT` 块 `58` | `240×160` | `title` | `tools/pixel_prep/nb3_refs/story_g_58.png` | **海上狂风暴雨巨浪拍船：深蓝雨夜海面上巨浪翻腾，几名水手在倾斜甲板与桅杆间苦苦支撑、紧握绳索，电光雨幕与飞溅浪花**。场景：海上天气/风浪突变提示（调用函数 `0FEA:A0A8`，绘制在气象变化路径） |
| `story_g_59` | `GRAPH.DAT` 块 `59` | `240×160` | `title` | `tools/pixel_prep/nb3_refs/story_g_59.png` | **水手在甲板上染病（坏血病/重病）痛苦挣扎：前景一名灰发水手表情痛苦扭曲，旁边同伴俯身照料，背景风帆与桅杆**。场景：海上航行随机危机：水手病倒/壞血病（调用函数 `0FEA:959E`，后接消息号 `0x1DA`=474「壟血病」） |
| `story_g_61` | `GRAPH.DAT` 块 `61` | `272×176` | `title` | `tools/pixel_prep/nb3_refs/story_g_61.png` | **漆黑夜晚舰队/帆船在青灰色冰山林立的危险海域触礁倾覆：多艘帆船船身倾斜、船帆破裂、在深蓝浪涛中沉没**。场景：海难/失败结局段沉船画（`0FEA:79A2` 调用，`draw_graphic` 块 `61`） |
| `story_g_63` | `GRAPH.DAT` 块 `63` | `240×160` | `interior` | `tools/pixel_prep/nb3_refs/story_g_63.png` | **绘图纸上的古老世界海图与制图圆规：泛黄羊皮卷轴地图、经纬网格、大圆规斜压在地图上，一只手执笔/指点，旁有墨水瓶**。场景：事務所 →「地理報告」（`1FD9:DC9A` 调用，画完进说明文字页） |
| `story_g_64` | `GRAPH.DAT` 块 `64` | `240×160` | `interior` | `tools/pixel_prep/nb3_refs/story_g_64.png` | **幽暗洞穴/藏宝地中发现打开的宝箱，箱内满溢金光闪闪的金币珠宝放射光芒，两名持弯刀/工具的探险者惊喜俯身查看**。场景：陆地探索事件发现分支（`2E09:68D6` 调用，邻近分支消息为「發現%s。」/「遭到%s襲擊。」） |

> **C2 运行时展示方式说明（与第 7 节代码一致）**：
> - `story_g_57`（货舱鼠患）、`story_g_58`（甲板暴风雨）、`story_g_59`（水手病倒）这三张主要出现在海上航行随机事件里。为了不破坏海上已验证的「`sea-active` 活海图 + 零闪屏契约」，接线时**不**把它们替换成全屏 WebGL 海图背景，而是把它们的 `_color.webp` 作为**对话框旁的油画插图卡（`<img>`，`#inline-cg-card`）**显示在油画对话界面旁边（仅当 `covered=true` 且 `boxWaiting` 时显示，不进 DOS 回退层）。
> - `story_g_61`（夜间冰礁海难）、`story_g_63`（海图与圆规）、`story_g_64`（宝箱财宝发现）同理先通过 `#inline-cg-card` 在对应油画覆盖的对话页展示；它们若出现在原本保留 DOS 的表格/探索界面里，遵循现有保真策略保持 DOS，本美术任务**不强行为了展示图片去改回退判定**。等后续代码层把对应 UI 油画化时，这三张素材已经在库里直接可用。
> - `story_g_58`（甲板暴风雨）如果想省 1 次配额，其实也可以**不做 NB3**、直接把 `GRAPH_EVENT_CG_KEYS[58]` 映射到现有油画背景 `story_storm_sea`；但既然本 Plan 要求 C2 全画，默认给独立原图重绘一张更有临场感的甲板风暴油画。若决定省这一次，就从 C2 manifest 删掉 `story_g_58`，把映射表里 `58` 删掉并手动映射特殊键（简单起见推荐直接画，6 张配额很小）。

### 4.4 可直接复制/解析的完整提示词块

> 也可以完全跳过本节文本，直接用 Python/JS 读 `tools/pixel_prep/nb3_refs/catalog.json` 遍历 `items`（每个元素含 `key`、`refPng`、`prompt`），这是**推荐且最不易出错**的方式。下面把同样内容原样列出，方便人工审阅。

**C1 提示词（27 项）：**

```text
[story_ev_01]
REF: tools/pixel_prep/nb3_refs/story_ev_01.png
PROMPT: Redraw the scene shown in the reference image: A grand multi-masted European galleon with dark sails bearing cross insignias, multiple tiered sterncastle decks and billowing square sails, sailing strongly through deep blue ocean waves under a bright sky with soft white clouds, three-quarter side view. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_02]
REF: tools/pixel_prep/nb3_refs/story_ev_02.png
PROMPT: Redraw the scene shown in the reference image: Dramatic close-up confrontation of three young nobles: on the left a fierce red-curly-haired young woman raising a gleaming steel sword diagonally with an angry expression, beside her a blonde young nobleman in teal-blue doublet looking tense in profile, and behind them a wide-eyed younger blonde youth watching in shock, dramatic chiaroscuro with diagonal rays of light. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_03]
REF: tools/pixel_prep/nb3_refs/story_ev_03.png
PROMPT: Redraw the scene shown in the reference image: Group portrait of four companions on a sunlit harbor dock before moored wooden sailing ships and masts: a dark-haired man in dark navy doublet smiling broadly on the left, a cheerful blonde youth in blue raising a fist at upper right, a surprised auburn-haired young woman at lower right, bright sea and blue sky behind them. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_04]
REF: tools/pixel_prep/nb3_refs/story_ev_04.png
PROMPT: Redraw the scene shown in the reference image: A formal military commissioning or diplomatic handshake on a sunny harbor parade ground: a young blond officer in polished blue-and-steel armor shaking hands firmly with an older brown-haired commander in a dark blue cloak, red banners and halberd-bearing soldiers lined up behind them against a bright sky. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_05]
REF: tools/pixel_prep/nb3_refs/story_ev_05.png
PROMPT: Redraw the scene shown in the reference image: An elderly silver-haired, white-bearded nobleman in a violet brocade robe and gold-trimmed waistcoat gesturing as he gives instructions in a doorway of a Renaissance townhouse, an iron-grille carved wooden portal framing a younger brown-haired attendant standing behind him with head bowed, a glimpse of sunlit courtyard greenery beyond. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_06]
REF: tools/pixel_prep/nb3_refs/story_ev_06.png
PROMPT: Redraw the scene shown in the reference image: Intense naval fire battle: a fierce dark-haired swordsman shouting with sword raised amid an inferno, behind him a wooden galleon engulfed in towering orange and crimson flames, billowing black smoke and flying sparks, a bandana-wearing figure at lower left, dramatic fiery chiaroscuro. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_07]
REF: tools/pixel_prep/nb3_refs/story_ev_07.png
PROMPT: Redraw the scene shown in the reference image: An intimate indoor conversation in a shadowed Renaissance loggia: at right a thoughtful auburn-haired woman in a rust-orange cloak resting her chin on her hand, through a stone archway on the left two young listeners (a blond youth and a brown-haired youth) watching her attentively, warm candlelight and deep emerald shadows. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_08]
REF: tools/pixel_prep/nb3_refs/story_ev_08.png
PROMPT: Redraw the scene shown in the reference image: Sailors on a wooden ship deck witnessing distant trouble at sea: a white-shirted seaman at the rail and an auburn-haired man turning back, a green-clad youth behind them, while far on the horizon across blue ocean waves another sailing ship is ablaze with flames and rising dark smoke. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_09]
REF: tools/pixel_prep/nb3_refs/story_ev_09.png
PROMPT: Redraw the scene shown in the reference image: Triumphant sailors and young companions celebrating on deck in the foreground (a cheerful red-auburn haired young woman in pink, a smiling youth in blue, turbaned sailors raising their arms) while in the background several warships exchange cannon fire on the blue sea with smoke and flashes of battle. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_10]
REF: tools/pixel_prep/nb3_refs/story_ev_10.png
PROMPT: Redraw the scene shown in the reference image: A jubilant tavern banquet scene with a long wooden table heaped with gleaming gold ingots and bullion bars, surrounded by cheering merchants in period doublets, a man in a red headscarf and a grinning older man in a white cap, warm tavern interior lighting. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_11]
REF: tools/pixel_prep/nb3_refs/story_ev_11.png
PROMPT: Redraw the scene shown in the reference image: A secretive study meeting between three figures: an older silver-haired nobleman in blue speaking in profile, beside him a curly red-haired figure in rose-pink resting chin on hand in thought, a dark-haired attendant standing behind them, dark carved wooden bookshelves and a goblet of red wine on the table. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_12]
REF: tools/pixel_prep/nb3_refs/story_ev_12.png
PROMPT: Redraw the scene shown in the reference image: Two gentlemen conversing at a Mediterranean harbor quay: a white-haired elder in a blue cape and white breeches smiling with hand on hip, accompanied by a dark-haired young man in green, white-sailed merchant ships moored behind them under a bright blue sky. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_13]
REF: tools/pixel_prep/nb3_refs/story_ev_13.png
PROMPT: Redraw the scene shown in the reference image: Two men drinking and talking quietly in a dim Renaissance tavern: a dark-haired man tilting his head back to drink deeply from a mug, across from him an older grey-haired bearded man holding a pewter goblet with both hands, a lit candle on the wooden table casting warm amber light. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_14]
REF: tools/pixel_prep/nb3_refs/story_ev_14.png
PROMPT: Redraw the scene shown in the reference image: A serene East Asian young woman with straight black hair and bangs wearing a simple brown traditional collarless tunic, facing the viewer in upper body portrait, standing before a traditional East Asian wooden courtyard veranda with lattice doors and sunlit green foliage. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_15]
REF: tools/pixel_prep/nb3_refs/story_ev_15.png
PROMPT: Redraw the scene shown in the reference image: Inside a ship cabin at a chart table: a blond navigator in white pointing ahead to explain the course, a dark-haired man in green listening with chin in hand, a wide-eyed dark-haired youth looking surprised between them, nautical charts and a small red cup spread on the table. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_16]
REF: tools/pixel_prep/nb3_refs/story_ev_16.png
PROMPT: Redraw the scene shown in the reference image: An intimate, tender double portrait of a young couple against a deep cobalt-blue softly lit background: a dark-haired young woman with bangs and a long-haired blond young man leaning close together with downcast affectionate gazes, Renaissance romantic mood. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_17]
REF: tools/pixel_prep/nb3_refs/story_ev_17.png
PROMPT: Redraw the scene shown in the reference image: A warm outdoor meeting and handshake in a leafy courtyard: a dark-haired man in a sage-green robe clasping hands firmly with a blond young man, a shy dark-haired youngster bowing between them, several townsfolk in colorful Renaissance robes smiling around them. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_18]
REF: tools/pixel_prep/nb3_refs/story_ev_18.png
PROMPT: Redraw the scene shown in the reference image: Excited sailors on a wooden sailing ship deck spotting something ahead: a laughing brown-haired man in green pointing eagerly into the distance, a blond youth in white smiling beside him, a young dark-haired boy looking up in awe below, billowing white sails and blue sky filling the background. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_19]
REF: tools/pixel_prep/nb3_refs/story_ev_19.png
PROMPT: Redraw the scene shown in the reference image: Loading supplies beside a moored wooden sailing ship at a sunny shore: an auburn-haired young man in an orange tunic carrying a heavy canvas sack over his shoulder and smiling, a dark-haired young man in green lifting a brown wooden crate, turquoise sea and bright clouds behind. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_20]
REF: tools/pixel_prep/nb3_refs/story_ev_20.png
PROMPT: Redraw the scene shown in the reference image: An antique or treasure appraisal scene indoors: a young man in a rust-brown doublet smiling as he holds up an ornate golden chain-like lantern or reliquary artifact, a dark-haired man beside him examining it intently, wooden shelves and three onlookers in the background. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_21]
REF: tools/pixel_prep/nb3_refs/story_ev_21.png
PROMPT: Redraw the scene shown in the reference image: A lighthearted aristocratic salon scene: an elegant curly blonde woman in blue-violet dress and pink shawl smiling gracefully with her hand on her shawl, behind her a red-haired young man in orange gaping in surprise and another youth cupping his cheeks in wide-eyed admiration. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_22]
REF: tools/pixel_prep/nb3_refs/story_ev_22.png
PROMPT: Redraw the scene shown in the reference image: A rescue on a sunlit sandy beach beside a blue bay with green hills in the distance: a red-haired man in an orange vest kneeling to tend to a fallen traveler in grey-violet clothes lying on the sand, a companion with a backpack running up from the shore. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_23]
REF: tools/pixel_prep/nb3_refs/story_ev_23.png
PROMPT: Redraw the scene shown in the reference image: A resolute reddish-brown-haired young commander in a teal-blue doublet with orange-red shoulder trim raising high a ceremonial staff topped with a golden sunburst medallion, dramatic deep-blue radiating background, heroic chiaroscuro lighting (keep both his face and the sunburst staff head clearly in the upper-middle frame). Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_24]
REF: tools/pixel_prep/nb3_refs/story_ev_24.png
PROMPT: Redraw the scene shown in the reference image: Before an Ottoman / Middle Eastern stone building with a grand rounded archway and domed windows: a group of townspeople including a tall man in green robes with a sash, men and women holding ledgers or books, and other citizens in turbans and robes conversing in warm sunlight. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_25]
REF: tools/pixel_prep/nb3_refs/story_ev_25.png
PROMPT: Redraw the scene shown in the reference image: Three merry merchants in turbans and Middle Eastern robes celebrating profit: a smiling young merchant in the center holding up a bulging money pouch in each hand, flanked by two companions also holding coin bags with big grins, warm golden-olive glow. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_26]
REF: tools/pixel_prep/nb3_refs/story_ev_26.png
PROMPT: Redraw the scene shown in the reference image: An intimate Middle Eastern / Persian interior by a warm sunlit lattice window: a dark-haired woman in a headscarf and veil leaning over a small table with a dark glass ewer and oil lamp on the left, a dark-haired curly young man in a dark waistcoat standing with arms crossed on the right. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_ev_27]
REF: tools/pixel_prep/nb3_refs/story_ev_27.png
PROMPT: Redraw the scene shown in the reference image: A tense late-night council in close-up: on the left a bearded man in a crimson turban resting his chin on his hand with a worried, brooding expression, in the right foreground the shoulder and back-of-head profile of a companion wrapped in a pale turban, deep midnight-blue shadowy background (faces kept in upper half of frame). Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep all human faces and the main narrative focus within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.
```

**C2 提示词（6 项）：**

```text
[story_g_57]
REF: tools/pixel_prep/nb3_refs/story_g_57.png
PROMPT: Redraw the scene shown in the reference image: Inside the cramped wooden cargo hold of a tall ship overrun by rats: two sailors holding a flickering lantern look alarmed among wooden barrels, crates and coiled ropes while several large brown rats scurry prominently in the foreground, moody lantern-lit oil painting. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep the main narrative focus and any human faces within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_g_58]
REF: tools/pixel_prep/nb3_refs/story_g_58.png
PROMPT: Redraw the scene shown in the reference image: A fierce ocean tempest battering a tall sailing ship at night: torrential rain, towering deep-blue and white-capped waves crashing over a heeling deck, several sailors in drenched clothes desperately clinging to ropes and rigging for dear life, dramatic storm chiaroscuro. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep the main narrative focus and any human faces within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_g_59]
REF: tools/pixel_prep/nb3_refs/story_g_59.png
PROMPT: Redraw the scene shown in the reference image: Sailors stricken by severe illness (scurvy/fever) on a ship deck: in the foreground a grey-haired sailor grimacing in agony and clutching himself while a crewmate leans over to help him, pale sails and wooden mast rigging behind, harsh sea daylight and somber mood. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep the main narrative focus and any human faces within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_g_61]
REF: tools/pixel_prep/nb3_refs/story_g_61.png
PROMPT: Redraw the scene shown in the reference image: A catastrophic night shipwreck among towering jagged pale-blue icebergs or sharp sea stacks: tall sailing ships tilting heavily with torn rigging and broken masts sinking into dark churning midnight-blue waves, ghostly moonlight on spray, dramatic tragic atmosphere. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep the main narrative focus and any human faces within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_g_63]
REF: tools/pixel_prep/nb3_refs/story_g_63.png
PROMPT: Redraw the scene shown in the reference image: A still-life of Renaissance cartography on a wooden desk: an aged yellowed parchment world chart with latitude and longitude lines and coastlines, a large brass drafting divider compass lying diagonally across the map, a hand holding a quill pointing at a sea route, an inkwell nearby, warm candlelit study lighting, no readable letters or labels on map. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep the main narrative focus and any human faces within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.

[story_g_64]
REF: tools/pixel_prep/nb3_refs/story_g_64.png
PROMPT: Redraw the scene shown in the reference image: Treasure discovery in a dark rocky cavern: two explorers leaning over an open wooden chest overflowing with glittering gold coins, jewels and goblets that radiate warm golden light beams, one holding a curved blade and the other a tool or lantern, rich chiaroscuro against deep cavern shadows. Painted as an authentic 16th-century Renaissance oil painting in the tradition of Venetian and Flemish masters (rich oil glazes, subtle canvas weave texture, warm amber and deep umber palette, dramatic chiaroscuro, realistic anatomy and period detail, early Age of Sail circa 1520-1580). Reimagine and faithfully preserve the subject matter, characters, poses, relationships and historical setting of the provided reference illustration, extending the environment naturally into a full-bleed cinematic 16:9 widescreen composition (never stretch, squash or crop off faces). Keep the main narrative focus and any human faces within the upper 72 percent of the frame; keep the bottom 28 percent visually calm and uncluttered (floor, tabletop, sea or clothing) so a game dialogue box can overlay it without hiding faces. Strictly NO text, NO letters, NO numbers, NO calligraphy, NO logos, NO watermarks, NO artist signatures, NO speech bubbles, NO user interface windows, NO decorative frames, NO borders, NO black letterbox bars. Avoid pixel art, dithering, comic/anime line-art, cel-shading and modern objects.
```

### 4.5 每张 NB3 出图后的人工看图验收（必须逐张做）

在把某张 PNG 写进批次 `manifest.json` 之前，执行 Agent 必须用你自己的图像查看能力（如 `Read` 工具读 PNG）亲眼看这张 `out/nb3_raw/<batch>/<key>.png`，逐条核对：

1. **主体忠实**：与 `refPng` 对比，人物数量、动作、相互位置关系、关键道具（剑/火/老鼠/宝箱/圆规海图/风帆形制等）是对的，没有把群像画丢人或把海上风暴画成室内。`subjectZh` 字段给了核对要点。
2. **时代与画风**：16 世纪欧洲大航海时代服装与建筑，油画笔触与明暗，不是日系动漫、赛璐璐线稿、像素风、现代舰船（铁甲舰除外于 O1 的 `22`）。
3. **零文字/零框**：图里没有字母、数字、招牌字、水印、签名、对话框、画框、UI 框、黑色电影黑边。`story_g_63` 的地图里也不能出现可读的字母文字标注（提示词已写 `no readable letters or labels`）。
4. **比例与脸部安全区**：是宽幅横构图（非竖图），人物没有被横向拉扁拉长；人物脸部都在上部 72% 内，没有被放到最底部。
5. **不合格处理**：任何一条不达标，**只重画这一张**（可微调 prompt 强调问题，例如加上 `remove all text and letters, keep the woman's face in the upper half`），直到合格后再覆盖该 key 的 `out/nb3_raw/.../<key>.png` 并更新 manifest。不要整批重画。

---

## 5. 船型船卡配图：默认 0 NB3 复用（附 25 船完整数据表）与可选 O1

### 5.1 默认方案（强烈推荐，0 次 NB3 配额）

仓库现有 `sea/ship_*.webp` 的 16 张船壳是**已经画好的 3/4 侧视透明底文艺复兴油画船**（本 Plan 编写者已看联络表逐张确认质量）。重制层 `assets.ts` 已经有现成的 **`SHIP_TYPE_SPRITE: Record<number, string>`** 把 **25 种 `shipType`（0～24）** 映射到这 16 张船壳。

- 数据事实（均已离线核实）：
  - 船类型字节在自定义船名记录 `record_5892`（`DG+0x5892 + nameIdx*22`）的 **`+0x0F`**（`model.readShipType` 与 `model.readFleet` 已经在读它，输出 `s.shipType` 就是 `0..24`）。
  - `G[28..52]`（原版 `8050` 画的 `28 + shipType`）也按同一个 `shipType` 索引。
  - 25 个船名的官方来源是 `DATA1.LZW` 解包块 15 偏移 `0x4f5e`（22B 步长，已用 `koei_tw_codec.decode_koei_tw` 解码核对，与 `SHIP_TYPE_SPRITE` 注释完全一致）。
  - 船厂官方介绍文案消息号表在 `DGROUP 0xB2C0`（25 个 u16），**第 `shipType` 项 = `168 + shipType`**，对应消息正文已解出填在下表 `官方介绍文案` 列（可直接给油画船卡做说明文本，不用截图 OCR）。

**25 船型 → 船名 / 官方介绍 / 默认复用船壳映射表：**

| `shipType` | 中文船名（官方解码） | 介绍消息号 | 官方介绍文案（已解出） | 默认复用船壳 `spriteKey`（文件 `sea/<key>.webp`） | 可选 O1 键 |
|---:|---|---:|---|---|---|
| 0 | 輕木帆船 | 168 | 大約100年前在里斯本極為流行。 特點是容易操縱。 | `ship_sloop` | `shipcard_00` |
| 1 | 單桅帆船 | 169 | 從200年前這一帶流傳下來的船種。 現在好像不流行了。 | `ship_sloop` | `shipcard_01` |
| 2 | 單桅三角帆船 | 170 | 吃水量小，軀向力好，耐波浪，但載重量小。 | `ship_lateen` | `shipcard_02` |
| 3 | 多桅帆船 | 171 | 特點是又大又結實。 但別讓它去外洋。 | `ship_brigantine` | `shipcard_03` |
| 4 | 三角帆船 | 172 | 以前威尼斯流行的船種。 駕駛它，不需太多人手。 | `ship_lateen` | `shipcard_04` |
| 5 | 多桅三角帆船 | 173 | 有三角帆，平衡性好。 受到初學航海者的喜愛。 | `ship_lateen` | `shipcard_05` |
| 6 | 多桅橫帆船 | 174 | 遠洋航行沒問題。 很好操縱呀！ | `ship_carrack` | `shipcard_06` |
| 7 | 多桅小型帆船 | 175 | 如果是近海貿易，我推虧這種船。 當然，價錢可能貴了點。 | `ship_brigantine` | `shipcard_07` |
| 8 | 中型帆船 | 176 | 中型帆船。 載重多，容易操縱。 適用於遠洋探險。 | `ship_carrack` | `shipcard_08` |
| 9 | 武裝帆船 | 177 | 交易用大型帆船。 如果能熟練操縱，那可真不簡單。 | `ship_frigate` | `shipcard_09` |
| 10 | 西班牙大帆船 | 178 | 雖是戰艦，但改造一下也商用。 如果經驗不足，則無法操縱。 | `ship_galleon` | `shipcard_10` |
| 11 | 三桅帆船 | 179 | 雖然很大，卻易於操縱。 向您隆重推虧。 | `ship_fullrig` | `shipcard_11` |
| 12 | 輕型帆船 | 180 | 這種船雖然船體較小，但堅固耐用。 如能熟練操縱，連海盜也不怕。 | `ship_sloop` | `shipcard_12` |
| 13 | 單桅快船 | 181 | 高性能的小型帆船。 也可以配置大砲，用於戰鬥。 | `ship_sloop` | `shipcard_13` |
| 14 | 武裝快船 | 182 | 這是我們這值得稱道的船種。 具有格萊昂型的載重量和卡拉貝爾型的機動力，性能優越。 | `ship_frigate` | `shipcard_14` |
| 15 | 三桅大型帆船 | 183 | 能造這種船的地方並不多。 買一艘試試吧，絕不會吃蟀的。 | `ship_fullrig` | `shipcard_15` |
| 16 | 大型輪船 | 184 | 這是最強的帆船。 有信心駕駛，不妨一試。 | `ship_fullrig` | `shipcard_16` |
| 17 | 中國式帆船 | 185 | 哎呀，這是在中國能製造的唯一船種。 | `ship_junk` | `shipcard_17` |
| 18 | 輕型三角帆船 | 186 | 這是小型帆船。 不耐大海浪，無法去外洋。 | `ship_lateen` | `shipcard_18` |
| 19 | 佛蘭德帆船 | 187 | 這船不錯，負載大。 | `ship_hansa` | `shipcard_19` |
| 20 | 威尼斯炮艦 | 188 | 近距離作戰所向無敵。 可以說是無敵的海上要塞。 | `ship_galley` | `shipcard_20` |
| 21 | 混合式快船 | 189 | 此船一般被當作戰船，但船速和載重量均佳，也可商用。 | `ship_xebec` | `shipcard_21` |
| 22 | 鐵甲船 | 190 | 外蟠鐵皮的超大型船。 雖然是划槳前進，但可多裝大砲。 | `ship_ironclad` | `shipcard_22` |
| 23 | 安宅船 | 191 | 戰國時諸侯的專用船。 買一艘吧。 | `ship_atakebune` | `shipcard_23` |
| 24 | 關船 | 192 | 中型船。 乘這種船回不了家，路途太遠了。 | `ship_atakebune` | `shipcard_24` |

**给代码层的默认用法**：直接用 `../assets/renaissance/sea/${SHIP_TYPE_SPRITE[shipType]}.webp` 作为船卡 `<img src>`（建议显示宽度 `180～220px`，因为原 WebP 最大边 256px，放太大上采样会糊），或者直接用第 7.6 节给的 `shipCardImageUrl(shipType)` helper——它默认就走这条 0 配额路径，若以后真跑了 O1 会自动切到新大图。

### 5.2 可选批次 O1（默认不执行；只有用户明确要 25 张独立船卡大图时才跑）

- **为什么单张生成、严禁 2×2 拼图**：船的桅杆、横桁、支索、缆绳非常细碎，2×2 拼成一张让 NB3 画极易互相粘连、跨格串色；仓库上一批敌方单挑 2×2 就出现过断剑尖粘连残片，需要额外最大连通域和镜像修图。船**必须一次只画一艘、纯品红 `#FF00FF` 背景、单独文件**。
- **风格与方向约束**：
  - 以 `catalog` 同级文件 **`tools/pixel_prep/nb3_refs/shipcards_optional_catalog.json`** 里的 `prompt` 为准，参考图用该项 `refPng`（对应现有 `ship_hulls/<spriteKey>.png`）保持船体、帆装、船色与索具布局一致，重绘为**更高细节、最高边约 1024px** 的油画精灵。
  - 纯均匀 `#FF00FF` 背景（RGB `255,0,255`，无渐变、无阴影落在背景上、无海面底座——**船身周围和船底水线都不要画水面/浪花/阴影块**，否则抠图会留下一圈色块）；船头统一朝右（若参考图已朝右就保持，与现有 16 张一致）。
  - 整艘船完整不裁切，四周留 ≥6% 纯色边距；船帆、旗帜、船身徽章上**严禁字母/数字/文字**（可保留简单十字纹章图形或纯色帆）。
  - 特别说明 `shipType=16`（台译「大型輪船」）：原版精灵 `ship_fullrig` 是**大型三桅风帆盖伦/战舰**，**不要画成带蒸汽轮/烟囱的工业革命蒸汽船**。
- **后处理与输出**：跑 `process_nb3_art_gaps.py --manifest out/nb3_raw/o1_ship_cards/manifest.json --batch o1`。它用 `chroma_key_smooth` 抠图去品红溢色、清除极微小孤立碎点（< 主体面积 0.15%）、验证四角 alpha ≤ 16，输出 **RGBA WebP 最大边 512px、`quality=88, alpha_quality=95`** 到 `game/public/assets/renaissance/portraits/shipcard_XX.webp`（母版 PNG 备份到 `out/nb3_masters/art_gaps/`）。若某张四角 alpha 校验报错，说明品红底没抠净，重画该张，不要把品红像素硬糊上去。
- O1 产物是**透明 RGBA 精灵**，**绝不放进 `OIL_CATALOG`**（POM 目录需要 `_depth`/`_normal` 三件套），而是放进第 7.6 节的 `GENERATED_SHIP_CARD_TYPES` 列表。

---

## 6. 后处理流水线与 WebP 入库（M1：纯素材入库阶段，0 代码逻辑改动）

### 6.1 运行前检查

- **先确认没有任何模拟器/DOSBox/preview 进程正在运行**（后处理要写 `game/public/assets/renaissance/scenes/`；运行中的 Vite dev 若开了 HMR 会触发重载）。可用 `ps -axo pid,command | grep -E "vite preview|playwright|chromium" | grep -v grep` 检查。
- 工作目录在项目根：`cd /Volumes/XW2TB/Development/xiaowenz-sea2`（若在新机器，用对应仓库绝对根目录）。
- 本机 Python 已具备 `Pillow`（含 WebP 支持）、`numpy`、`cv2`、`scipy`、`torch`、`transformers`（已实测同一环境跑通），Depth-Anything-V2-Small 权重**已在本地 HuggingFace 缓存里**。建议运行时加环境变量 `HF_HUB_OFFLINE=1` 避免联网检查告警（若在全新无缓存机器上首次运行，则先去掉 `HF_HUB_OFFLINE=1` 让它自动下载一次 `depth-anything/Depth-Anything-V2-Small-hf`，模型权重不要换其他版本——法线贴图参数是按它的深度输出调的）。

### 6.2 批次 manifest 断点格式（每成功画好 1 张就更新一次）

分别维护两个 JSON：

- `out/nb3_raw/c1_event_cg/manifest.json`
- `out/nb3_raw/c2_incident_cg/manifest.json`

格式（`items` 的 value 必须是原始 PNG 的**绝对路径**）：

```json
{
  "batch": "c1_event_cg",
  "items": {
    "story_ev_01": "/Volumes/XW2TB/Development/xiaowenz-sea2/out/nb3_raw/c1_event_cg/story_ev_01.png"
  }
}
```

**遇到 429 停机时**：`items` 里保留所有已经生成并通过看图验收的 key（没画完的不要写进去，或把它的 `null` 条目删掉——脚本只遍历 `items` 字典）。恢复配额后接着把剩余 key 补齐。

### 6.3 执行命令与耗时

脚本已在仓库 `tools/pixel_prep/process_nb3_art_gaps.py`（与附录 B 完全一致），直接运行：

```bash
cd /Volumes/XW2TB/Development/xiaowenz-sea2

# 1. 先 dry-run：只校验所有原始 PNG 存在并打印裁切后的精确 16:9 尺寸，不写 public、不加载深度模型
python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/c1_event_cg/manifest.json --dry-run
python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/c2_incident_cg/manifest.json --dry-run

# 2. 正式后处理（重定向到日志文件，不要用管道接 head；CPU 深度推理约 2~5 秒/张，共 33 张预计 2~5 分钟）
HF_HUB_OFFLINE=1 python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/c1_event_cg/manifest.json > /tmp/nb3_proc_c1.log 2>&1
tail -20 /tmp/nb3_proc_c1.log
HF_HUB_OFFLINE=1 python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/c2_incident_cg/manifest.json > /tmp/nb3_proc_c2.log 2>&1
tail -20 /tmp/nb3_proc_c2.log
```

> **关于部分批次（例如 429 中断只画完 18 张 C1）**：脚本只处理 manifest 里列出的 key，可以安全分多次运行补齐。代码接线时 `OIL_CATALOG` 只登记**三个 WebP 都已实际存在的 key**；`model.ts` 里的 `backdropProbe`（`renderer.hasScene(key)` 检查 `key in OIL_CATALOG`）会自动把尚未入库的 key 回退到原有正则背景，绝不请求不存在的 WebP。

### 6.4 后处理产物规格（脚本已封装，此处供验收核对）

| 文件（在 `game/public/assets/renaissance/scenes/`） | 来源 | 尺寸 | 模式 | WebP 参数 |
|---|---|---|---|---|
| `<key>_color.webp` | 精确整数比例 16:9 中心裁切后的母版 PNG 直接 LANCZOS 缩放 | `1280×720` | RGB | `quality=84, method=6` |
| `<key>_depth.webp` | `prepare_renaissance_assets.process_color_depth_normal` 用本地 Depth-Anything-V2-Small-hf + 归一化 + 高斯平滑 | `640×360` | 保存 `L`，Pillow 有损 WebP 读回为 `'RGB'`（与现有 `title_depth.webp` 完全一致，属正常） | `quality=90, method=6` |
| `<key>_normal.webp` | 同一函数算 Sobel 深度+灰度法线并归一化 | `640×360` | RGB | `quality=85, method=6` |

- **16:9 精确裁切算法**：`k = min(w//16, h//9)`，裁成 `16k × 9k`（例如 NB3 出 `1376×768` → `k=85` → 中心裁成 `1360×765` 整数精确 16:9），保证后续 resize 到 `1280×720` 零拉伸。
- **安全备份与清理**：每个 key 的 3 个 PNG 先复制到 `out/nb3_masters/art_gaps/png_backup/` 并确认文件 >100 字节，才删除 `public/scenes/` 下**这一个 key 自己的 3 个源 PNG**。脚本不会调用全目录扫描删 PNG 的 `optimize_renaissance_webp.py`，结束时还会主动断言 5 个资产目录下 **0 个 `.png`**。
- **脚本质量护栏**（已在真值图上实测通过）：任何 WebP 生成后立刻重新打开 `.load()` 校验格式、尺寸和模式；`_color` 像素标准差 `< 8.0` 视为全黑/空白废片报错；key 名为 `story_g_60` 或含 `koei` 直接抛错拒绝处理（双保险防 KOEI LOGO 混入）。

### 6.5 M1 纯资产验收（接线代码之前先做这一步，通过后再进第 7 节）

```bash
cd /Volumes/XW2TB/Development/xiaowenz-sea2
python3 - <<'PY'
import json, os
from PIL import Image

root = "game/public/assets/renaissance"
cat = json.load(open("tools/pixel_prep/nb3_refs/catalog.json", encoding="utf-8"))
missing = []
for it in cat["items"]:
    k = it["key"]
    c = os.path.join(root, "scenes", f"{k}_color.webp")
    d = os.path.join(root, "scenes", f"{k}_depth.webp")
    n = os.path.join(root, "scenes", f"{k}_normal.webp")
    if not (os.path.isfile(c) and os.path.isfile(d) and os.path.isfile(n)):
        missing.append(k); continue
    for p, sz in ((c, (1280, 720)), (d, (640, 360)), (n, (640, 360))):
        im = Image.open(p); im.load()
        assert im.format == "WEBP" and im.size == sz, f"bad size/format {p}: {im.format} {im.size}"
print("fully processed keys:", len(cat["items"]) - len(missing), "missing:", missing)
pngs = [f for s in ("scenes", "towns", "portraits", "sea", "duel")
        for f in os.listdir(os.path.join(root, s)) if f.endswith(".png")]
wps = [f for s in ("scenes", "towns", "portraits", "sea", "duel")
       for f in os.listdir(os.path.join(root, s)) if f.endswith(".webp")]
assert len(pngs) == 0, f"unexpected public PNGs: {pngs}"
assert not any(k in w for k in ("story_g_60", "koei") for w in wps), "blacklisted KOEI key leaked!"
print("public PNG count =", len(pngs), ", total public WebP count =", len(wps))
assert len(wps) == 405 + 3 * (len(cat["items"]) - len(missing))
PY
```

**M1 通过标准**：全部 33 个 key 三件套齐全、`missing == []`、`public PNG count = 0`、`total public WebP count = 504`。若有缺项，只补跑缺项对应批次的后处理（manifest 里只保留未入库 key 即可）。

---

## 7. 代码接线（M2：把入库的油画接进运行时）

> 前置条件：M1 资产验收已通过。模拟器当前**未在运行**。所有改动只涉及重制层与观测层的**读取与显示**，不触碰任何游戏数据内存写入（连已有的 8 字节瞬移白名单都不动）。

### 7.1 Step 1：`game/remaster/assets.ts` 注册 33 个背景键与映射表

1. 把下面 33 行加进 `OIL_CATALOG` 对象末尾（紧跟在最后一个 `supply_village_west` 条目之后、闭合 `};` 之前）：

```ts
  story_ev_01: { basePath: '../assets/renaissance/scenes/story_ev_01', mode: 'title' },
  story_ev_02: { basePath: '../assets/renaissance/scenes/story_ev_02', mode: 'interior' },
  story_ev_03: { basePath: '../assets/renaissance/scenes/story_ev_03', mode: 'title' },
  story_ev_04: { basePath: '../assets/renaissance/scenes/story_ev_04', mode: 'title' },
  story_ev_05: { basePath: '../assets/renaissance/scenes/story_ev_05', mode: 'interior' },
  story_ev_06: { basePath: '../assets/renaissance/scenes/story_ev_06', mode: 'title' },
  story_ev_07: { basePath: '../assets/renaissance/scenes/story_ev_07', mode: 'interior' },
  story_ev_08: { basePath: '../assets/renaissance/scenes/story_ev_08', mode: 'title' },
  story_ev_09: { basePath: '../assets/renaissance/scenes/story_ev_09', mode: 'title' },
  story_ev_10: { basePath: '../assets/renaissance/scenes/story_ev_10', mode: 'interior' },
  story_ev_11: { basePath: '../assets/renaissance/scenes/story_ev_11', mode: 'interior' },
  story_ev_12: { basePath: '../assets/renaissance/scenes/story_ev_12', mode: 'title' },
  story_ev_13: { basePath: '../assets/renaissance/scenes/story_ev_13', mode: 'interior' },
  story_ev_14: { basePath: '../assets/renaissance/scenes/story_ev_14', mode: 'interior' },
  story_ev_15: { basePath: '../assets/renaissance/scenes/story_ev_15', mode: 'interior' },
  story_ev_16: { basePath: '../assets/renaissance/scenes/story_ev_16', mode: 'interior' },
  story_ev_17: { basePath: '../assets/renaissance/scenes/story_ev_17', mode: 'interior' },
  story_ev_18: { basePath: '../assets/renaissance/scenes/story_ev_18', mode: 'title' },
  story_ev_19: { basePath: '../assets/renaissance/scenes/story_ev_19', mode: 'title' },
  story_ev_20: { basePath: '../assets/renaissance/scenes/story_ev_20', mode: 'interior' },
  story_ev_21: { basePath: '../assets/renaissance/scenes/story_ev_21', mode: 'interior' },
  story_ev_22: { basePath: '../assets/renaissance/scenes/story_ev_22', mode: 'title' },
  story_ev_23: { basePath: '../assets/renaissance/scenes/story_ev_23', mode: 'interior' },
  story_ev_24: { basePath: '../assets/renaissance/scenes/story_ev_24', mode: 'title' },
  story_ev_25: { basePath: '../assets/renaissance/scenes/story_ev_25', mode: 'interior' },
  story_ev_26: { basePath: '../assets/renaissance/scenes/story_ev_26', mode: 'interior' },
  story_ev_27: { basePath: '../assets/renaissance/scenes/story_ev_27', mode: 'interior' },
  story_g_57: { basePath: '../assets/renaissance/scenes/story_g_57', mode: 'interior' },
  story_g_58: { basePath: '../assets/renaissance/scenes/story_g_58', mode: 'title' },
  story_g_59: { basePath: '../assets/renaissance/scenes/story_g_59', mode: 'title' },
  story_g_61: { basePath: '../assets/renaissance/scenes/story_g_61', mode: 'title' },
  story_g_63: { basePath: '../assets/renaissance/scenes/story_g_63', mode: 'interior' },
  story_g_64: { basePath: '../assets/renaissance/scenes/story_g_64', mode: 'interior' },
```

> 若遇到 429 只入库了部分 key：只粘贴那些 `_color/_depth/_normal.webp` 三个文件都已存在的 key 对应行（可用下方脚本自动筛选生成，避免把缺文件的 key 写进 `OIL_CATALOG` 导致 404）。

2. 在 `assets.ts` 末尾追加 `EVENT_CG_MAP`、`GRAPH_EVENT_CG_KEYS` 和默认/可选船卡 helper：

```ts
export const EVENT_CG_MAP: Record<string, string> = {
  '0:0': 'story_ev_01',
  '1:0': 'story_ev_02',
  '1:1': 'story_ev_03',
  '1:2': 'story_ev_04',
  '1:3': 'story_ev_05',
  '1:4': 'story_ev_06',
  '2:0': 'story_ev_02',
  '2:1': 'story_ev_03',
  '2:2': 'story_ev_06',
  '2:3': 'story_ev_07',
  '2:4': 'story_ev_08',
  '2:5': 'story_ev_09',
  '3:0': 'story_ev_10',
  '3:1': 'story_ev_11',
  '3:2': 'story_ev_12',
  '3:3': 'story_ev_13',
  '3:4': 'story_ev_01',
  '4:0': 'story_ev_14',
  '4:1': 'story_ev_15',
  '4:2': 'story_ev_16',
  '4:3': 'story_ev_17',
  '4:4': 'story_ev_18',
  '5:0': 'story_ev_19',
  '5:1': 'story_ev_20',
  '5:2': 'story_ev_21',
  '5:3': 'story_ev_22',
  '5:4': 'story_ev_23',
  '5:5': 'story_ev_01',
  '6:0': 'story_ev_24',
  '6:1': 'story_ev_25',
  '6:2': 'story_ev_26',
  '6:3': 'story_ev_27',
};

export const GRAPH_EVENT_CG_KEYS: Record<number, string> = {
  57: 'story_g_57',
  58: 'story_g_58',
  59: 'story_g_59',
  61: 'story_g_61',
  63: 'story_g_63',
  64: 'story_g_64',
};

/** Minimal helper for inline <img> illustrations from a POM scene bundle's color channel. */
export function sceneColorUrl(key: string): string | null {
  const spec = OIL_CATALOG[key];
  return spec ? `${spec.basePath}_color.webp` : null;
}
```

### 7.2 Step 2：`game/kernel/observe.ts` 修正 `draw_graphic` 像素坐标并标注剧情事件来源

1. 在 `KernelEvent` 接口中找到第 126 行附近的 `graphicId?: number;`，在它下面加一行字段：

```ts
  eventFile?: number;        // draw_graphic from story_read_graphic: EVENT file number 0..6 (1..6 for heroes 0..5)
```

2. 在 `private decode(...)` 方法里找到 `draw_graphic` 分支（原文件约 843～846 行）。注意本方法开头已有 `const site = key(r.stack[1] - this.exeBase, r.stack[0]);`，它就是断点现场的调用方返回地址：

**把原代码：**
```ts
    } else if (hook.name === 'draw_graphic') {
      extra.graphicId = r.bx;
      extra.x = r.ax * 8;
      extra.y = r.dx;
    }
```
**完整替换为：**
```ts
    } else if (hook.name === 'draw_graphic') {
      extra.graphicId = r.bx;
      // draw_graphic takes AX = pixel x (0..640), DX = pixel y (0..400) (bounds-checked in 0000:0BCC).
      extra.x = r.ax;
      extra.y = r.dx;
      // story_read_graphic (2E09:3DF1..3E41) lcalls draw_graphic at 2E09:3E1D -> return site 2E09:3E22.
      // During story_read_graphic, DGROUP[0xA89] is ASCII '1'..'6' for C:EVENT<n>.DAT.
      if (site === '2E09:3E22') {
        const b = this.readDgroup(0xa89, 1)[0] ?? 0;
        extra.eventFile = b >= 0x31 && b <= 0x36 ? b - 0x30 : 0;
      }
    }
```

> 这段只用 `this.readDgroup`（常规内存直读），**不改 `hooks.json`、不改 TSR、不重编 `UW2TRACE.COM`**。

### 7.3 Step 3：`game/remaster/model.ts` 记录当前插图并驱动背景/插图卡

1. 第 17 行 import 替换（合并为一行，不要写成两条同名 import）：
```ts
import { resolveTownBackdropKey, EVENT_CG_MAP, GRAPH_EVENT_CG_KEYS } from './assets';
```

2. `ModelSnapshot` 接口里 `graphicId: number | null;`（约第 311 行）下面加一行：
```ts
  inlineCgKey: string | null;   // C2 illustration key (use sceneColorUrl(key) for <img>), only while boxWaiting covered
```

3. 私有字段：在 `private graphicId: number | null = null;`（约第 519 行）下面加：
```ts
  private storyCgKey: string | null = null;   // C1 story backdrop key active only inside scene === 'story'
  private storyCgAt = 0;
  private inlineCgKey: string | null = null;  // C2 dialogue illustration card key
  private inlineCgAt = 0;
```

4. `handleEvent` 的 `case 'draw_graphic'`（约 957 行）整段替换为：
```ts
        case 'draw_graphic': {
          this.graphicId = e.graphicId ?? null;
          const gid = this.graphicId ?? -1;
          if (e.caller === '2E09:3E22') {
            // Story illustration drawn by story_read_graphic from EVENT<eventFile>.DAT block gid.
            // Non-matching graphic on a later page replaces/clears any prior illustration (never sticky forever).
            const ef = e.eventFile ?? 0;
            this.storyCgKey = EVENT_CG_MAP[`${ef}:${gid}`] ?? null;
            this.storyCgAt = now;
            this.inlineCgKey = null;
          } else {
            this.storyCgKey = null;
            this.inlineCgKey = GRAPH_EVENT_CG_KEYS[gid] ?? null;
            this.inlineCgAt = now;
          }
          break;
        }
```

5. `handleEvent` 的 `e.kind === 'scene'` 分支（约 674～684 行）：
   - 在 `if (prev === 'story' && this.scene !== 'story') { this.storyLines = []; this.pendingStoryReplace = false; }` 的花括号里追加一行 `this.storyCgKey = null;`（即离开 `story` 场景立刻恢复普通城镇/海上背景，绝不让剧情 CG 残留到城镇）。
   - 在 `if (this.scene === 'title') { ... }` 块里加一行 `this.inlineCgKey = null;`。

6. `resolveBackdropKey` 中第 1749 行：
```ts
    if (this.scene === 'story') return this.resolveStoryBackdrop(hud, lines);
```
替换为：
```ts
    if (this.scene === 'story') {
      if (this.storyCgKey && performance.now() - this.storyCgAt < 120000
          && (!this.backdropProbe || this.backdropProbe(this.storyCgKey))) {
        return this.storyCgKey;
      }
      return this.resolveStoryBackdrop(hud, lines);
    }
```
> 说明：`renderer.hasScene(key)`（`main.ts:82` 注入给 `backdropProbe`）检查 `key in OIL_CATALOG`，因此若某 key 因 429 未入库而没加进 `OIL_CATALOG`，这里自动走原有正则兜底背景，绝不请求不存在的文件。

7. 在 `snapshot()` 方法里 `const result: ModelSnapshot = {`（约第 2276 行）之前插入有效插图卡判定（使用 `snapshot` 内已有的 `now` 局部变量）：
```ts
    const activeInlineCg = this.inlineCgKey
      && (now - this.inlineCgAt < 60000)
      && waitState.boxWaiting
      && !this.menu.open
      ? this.inlineCgKey
      : null;
```
并在 `result` 对象里 `graphicId: this.graphicId,` 下面加一行：
```ts
      inlineCgKey: activeInlineCg,
```

### 7.4 Step 4：`game/remaster/uiOverlay.ts` 与 `remaster.css` 展示 C2 插图卡（不动 DOM 缓存铁律）

> **为什么单独做一个缓存组件**：`buildDialoguePanel` 的 `section` key 里含 `dialogue.lines`（打字时会重建节点）。如果直接把 `<img>` 塞进去，打字过程中会反复重挂图片。下面用独立的 `section('inlineCgCard', cgKey, ...)`（key **只放 CG 资源键本身**，绝不含台词/光标/坐标），台词变化不会重挂 `<img>`。遵守 AGENTS §5.1 DOM 稳定性铁律。

1. 第 10 行 import 替换为：
```ts
import { resolvePortraitAsset, OIL_CATALOG, sceneColorUrl } from './assets';
```

2. 在 `uiOverlay.ts` 类中紧挨 `buildDialoguePanel` 方法之后新增两个方法：

```ts
  private buildInlineCgCard(cgKey: string): HTMLElement | null {
    const url = sceneColorUrl(cgKey);
    if (!url || !(cgKey in OIL_CATALOG)) return null;
    return this.section('inlineCgCard', cgKey, () => {
      const el = document.createElement('div');
      el.id = 'inline-cg-card';
      el.dataset.secId = 'inlineCgCard';
      el.className = 'brass-panel';
      el.style.pointerEvents = 'auto';
      el.title = '點擊繼續（Enter）';
      el.onclick = (e) => { e.stopPropagation(); void this.input.advanceDialogue(); };
      const img = document.createElement('img');
      img.className = 'inline-cg-img';
      img.alt = '';
      img.src = url;
      el.appendChild(img);
      return el;
    });
  }

  private pushDialogueWithCg(nodes: HTMLElement[], snap: ModelSnapshot): void {
    if (snap.inlineCgKey) {
      const card = this.buildInlineCgCard(snap.inlineCgKey);
      if (card) nodes.push(card);
    }
    nodes.push(this.buildDialoguePanel(snap));
  }
```

3. 在 `uiOverlay.ts` 里搜索精确字符串 `nodes.push(this.buildDialoguePanel(snap));`（当前共 **4 处**：约第 625、635、693、704 行），**全部替换**为：
```ts
this.pushDialogueWithCg(nodes, snap);
```
> 保留原有行首缩进；由于 `uiOverlay.render` 一开头就有 `if (dosVisible || !snap.covered) { ... return; }` 早退，这个卡片只会在油画覆盖且非 DOS 回退时挂载，**绝不会叠在 DOS 像素界面上**。

4. 在 `game/remaster/remaster.css` 末尾追加样式（位置放在右上方空白区、避开左下罗盘与底部对话框；移动端缩小尺寸）：

```css
/* Inline event CG illustration card (C2) beside dialogue; key only changes with asset key. */
#inline-cg-card {
  position: absolute;
  right: 26px;
  top: 136px;
  width: 296px;
  padding: 6px;
  z-index: 12;
  cursor: pointer;
}
#inline-cg-card .inline-cg-img {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: 3px;
}
html[data-layout='mobile-landscape'] #inline-cg-card {
  width: 176px;
  right: 8px;
  top: 58px;
  padding: 4px;
}
html[data-layout='mobile-portrait'] #inline-cg-card {
  width: 164px;
  right: 8px;
  top: auto;
  bottom: 196px;
  padding: 4px;
}
```

### 7.5 Step 5：`game/remaster/main.ts` 预取新剧情背景 + 测试专用无按键停宏接口

1. **预取新背景避免首帧延迟**：`sceneRenderer.render` 在目标 bundle 尚未异步加载完时会先画 `lastReadyKey`（不会黑屏），调 `prefetch` 能让切换更快。文件顶部模块变量区（`let lastBackdropKey = ...` 附近）加：
```ts
let lastPrefetchedBackdropKey = '';
```
在 `renderLoop` 第 431～434 行的 `else` 分支：
```ts
    } else {
      const key = snap.covered ? snap.backdropKey : lastBackdropKey;
      if (snap.covered) lastBackdropKey = key;
      renderer.render(key, timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    }
```
改为：
```ts
    } else {
      const key = snap.covered ? snap.backdropKey : lastBackdropKey;
      if (snap.covered) lastBackdropKey = key;
      if (snap.covered && key !== lastPrefetchedBackdropKey) {
        lastPrefetchedBackdropKey = key;
        renderer.prefetch([key]);
      }
      renderer.render(key, timeSec, snap.hud.mood, snap.hud.cultureRegion, false);
    }
```
> **不要改启动 `preload()`**（`sceneRenderer.preload()` 仍只预载 `title, lisbon, harbor` 3 组），33 张新图保持按需懒加载 + LRU（≤14），保护首屏 ~2.8s 基线。`sceneRenderer.ts` **无需改动**。

2. **给测试加一个不发任何 DOS 按键的停宏接口**（用于在一键默认名宏自动翻序章时，停在当前剧情 CG 页做截图验证而不多发 Enter 把图翻走）：
在 `main.ts` 第 507 行 `(window as any).__REMASTER__ = {` 的对象字面量里（比如 `tapKey:` 那一行下面）加：
```ts
  cancelNewGameMacro: () => { input.cancelMacro(); },
```
`input` 已在模块顶部实例化，`input.cancelMacro()` 是 `InputGate` 上的公开方法（`inputGate.ts:113`），只做 `macroToken += 1; ngRunToken += 1;`，**不向 DOS 发送任何按键、不写内存**。`window` 已 `as any` 断言，`tsc --noEmit` 不会报类型错。

### 7.6 Step 6（推荐顺带做，0 配额也生效）：舰队卡显示船壳图 + O1 自动适配

现有 Tab 信息抽屉「艦隊・補給」页的船卡只有文字和数值条、没有船图。下面 4 行 helper 让它默认直接显示现成的油画船壳，并在 O1 入库后自动切换为独立船卡大图：

1. 在 `assets.ts` 末尾加：
```ts
/**
 * shipTypes that actually have a generated O1 shipcard_XX.webp in portraits/.
 * Default empty -> always reuse the existing 256px oil hull sprites from SHIP_TYPE_SPRITE (0 NB3).
 * If O1 was run, list ONLY shipType indices whose shipcard_XX.webp was verified to exist on disk.
 */
export const GENERATED_SHIP_CARD_TYPES: readonly number[] = [
  // e.g. 0, 1, 2, ... only when corresponding portraits/shipcard_XX.webp exists
];

export function shipCardImageUrl(shipType: number): string {
  const t = Math.max(0, Math.min(24, Math.floor(shipType)));
  if (GENERATED_SHIP_CARD_TYPES.includes(t)) {
    return `../assets/renaissance/portraits/shipcard_${String(t).padStart(2, '0')}.webp`;
  }
  const sk = SHIP_TYPE_SPRITE[t] ?? 'ship_carrack';
  return `../assets/renaissance/sea/${sk}.webp`;
}
```
> 若执行了 O1：只把磁盘上**确实存在**的 `portraits/shipcard_XX.webp` 对应的 `shipType`（`XX` 即十进制序号，补零两位）填进 `GENERATED_SHIP_CARD_TYPES`，没生成/没过的项保持不填，helper 自动回退到现有船壳，绝不裂图。

2. 在 `uiOverlay.ts` 的 import 里并入 `shipCardImageUrl`（第 10 行改为）：
```ts
import { resolvePortraitAsset, OIL_CATALOG, sceneColorUrl, shipCardImageUrl } from './assets';
```
在 Tab 抽屉 `fleet` 分支（约第 904～923 行 `card.innerHTML = ...` 模板字符串里）`</div>` 结束 `info-card-head` 之后、`<div class="stat-row">` 之前插入一行：
```html
            <img class="fleet-ship-thumb" src="${shipCardImageUrl(s.shipType)}" alt="" />
```
并在 `remaster.css` 末尾加：
```css
.fleet-ship-thumb { display: block; width: 196px; max-height: 148px; object-fit: contain; margin: 2px auto 8px; }
```
（`drawer` 的 section key 已包含 `fleet: snap.fleet`，`s.shipType` 是其中字段，切船时 key 自然更新。）

---

## 8. 测试与验收（严格串行，命令可直接执行）

> 以下所有含模拟器的脚本必须**一个一个跑完再跑下一个**。模拟器运行期间绝不改 `game/kernel/*` 或 `game/public/*`。测试日志重定向到文件再 `tail`。

### 8.1 离线静态护栏与资产/映射一致性

```bash
cd /Volumes/XW2TB/Development/xiaowenz-sea2

# 1. 离线护栏（原基线 82/82；本任务未改内存白名单/禁词，应该照常通过）
python3 tools/dos_re/selftest.py

# 2. 严格 TypeScript 类型检查与生产构建
cd game && npm run build && cd ..

# 3. 映射表与资产对账（检查 OIL_CATALOG 里的新键全部有三件套、映射目标都在 OIL_CATALOG 里、块 60 不在映射里）
python3 - <<'PY'
import re, os, json
a = open("game/remaster/assets.ts", encoding="utf-8").read()
m = re.search(r"export const OIL_CATALOG[^=]*=\s*(\{.*?\n\});", a, re.S)
keys = re.findall(r"^\s*([A-Za-z0-9_]+)\s*:", m.group(1), re.M)
cat = json.load(open("tools/pixel_prep/nb3_refs/catalog.json", encoding="utf-8"))
in_cat = [k for k in keys if k.startswith("story_ev_") or k.startswith("story_g_")]
print("OIL_CATALOG total keys:", len(keys), "; new C1/C2 keys registered:", len(in_cat))
assert len(keys) == len(set(keys)), "duplicate OIL_CATALOG keys"
assert "story_g_60" not in keys and "koei_logo" not in keys
for k in in_cat:
    for suf in ("_color.webp", "_depth.webp", "_normal.webp"):
        p = f"game/public/assets/renaissance/scenes/{k}{suf}"
        assert os.path.isfile(p), f"missing {p}"
# Check GRAPH map does not contain 60
gblk = a[a.index("export const GRAPH_EVENT_CG_KEYS"):]
gblk = gblk[:gblk.index("};")]
assert not re.search(r"\b60\s*:", gblk), "block 60 (KOEI logo) must never be mapped!"
print("asset/catalog mapping audit OK")
PY
```

### 8.2 构建冒烟与观测层回归（纯内核与桥接未被改坏）

```bash
# 串行依次运行，输出重定向日志
python3 tools/dos_re/build_test.py --skip-build > /tmp/artgap_build_test.log 2>&1; echo "build_test rc=$?"; tail -20 /tmp/artgap_build_test.log
python3 tools/dos_re/scene_test.py --tag artgap_scene > /tmp/artgap_scene_test.log 2>&1; echo "scene_test rc=$?"; tail -20 /tmp/artgap_scene_test.log
```

### 8.3 真机专项测试：剧情 CG 真实触发覆盖验收（零内存注入）

> **2026-12-24 实际执行方式附注（重要，诚实披露与下文原设计的差异）**：
> 实际落盘的 `tools/dos_re/event_cg_live_test.py`（专属 preview **4190**）采用分层验证，**没有采用原设计的“仅靠 `startNewGameDirect` 自然停在序章 `0xCB` 页且 `injected == []`”单一路径**，原因与替代证据如下：
> 1. 约翰一键默认名宏 `startNewGameDirect` 会自动连发 Enter 翻完非交互序章，实测被动期 `draw_graphic` 总共只出现 1 次，无法稳定捕捉并停住 ≥3 个不同 C1 插图页；而跳剧本 EMS 游标方案经实测不可靠（`seg=0xE000` 是动态映射的 EMS 页帧窗口，`story_seek` 又会从主游标 `[0x412]` 重写 `[0x418]`），已放弃。
> 2. 替代方案分四层互相印证：
>    - **Node 纯单测（0 模拟器）**：C1 全部 32 键映射、`'?'` 瞬态保留、离开 `story` 清理、非 C1 绘制清理；C2 六块 `inlineCgKey` 完整生命周期（开窗显示→菜单隐藏→关框清空→重开不复活）与块 60 黑名单。
>    - **零注入浏览器资产与 WebGL 检查**：99 个新 WebP HTTP 200、33 张 `_color.webp` 全部 `Image.decode` 为 1280×720、真实 `SceneRenderer` WebGL POM 渲染 8 张新 bundle 输出非空 PNG。
>    - **C2a 真 TSR 断点取证（含已声明、临时可逆、当场复原并读回验证的测试注入）**：载出厂柯钦 `#07` 档（有 2 艘船，`8050` 会被调用），临时把 `8050` 的 15 字节函数体改成 `lcall story_read_graphic` 测试桩并写 `DGROUP[0xA89]`，让**未改动的原版 `story_read_graphic`** 自己打开 `EVENT<ef>.DAT` 调 `draw_graphic`，TSR 真实 `int D1` 捕获 `caller='2E09:3E22'`、`eventFile`、`graphicId` 与 `x=333`（证明 `r.ax` 像素修复而非 `×8`）；每项 `finally` 立即恢复 15 字节原机器码与 `0xA89` 原值并断言 100% 复原。所有写入全部登记在报告 **`injected`**（8 条 = 4 次 patch + 4 次 restore）。
>    - **C2b/C2c 应用 `model` 与 WebGL/DOM 真实渲染（纯 JS 事件总线注入，0 guest RAM 写入、0 DOS 按键）**：把上述真实 TSR 捕获的事件结构通过 `__REMASTER__.ingestTestEvents` 送进真实应用的 `model.ingest`，在真实门 0 `story` 上下文验证 ≥3 张不同 `story_ev_*` 油画全屏加载并稳定渲染、非 C1 块清除；并验证 C2 `#inline-cg-card` 真挂载（非空断言）、DOM 节点复用、桌面与手机横竖屏三视口与 `#dialogue-wrap` 零重叠、关图卸载。此类纯 JS 测试事件全部登记在报告 **`testEventBusInjections`**。
> 3. 另跑独立干净上下文（`nosave=1`、零注入）完整 UI 读完里斯本门 0 剧情，断言回 `townFree` 后 `backdropKey === townBackdropKey` 稳定 2s、`inlineCgKey === null`、全程 0 console/page error。

（以下为原零注入单路径设计稿，保留供日后自然剧情慢速手动游玩复测参考；正式回归以仓库内 `tools/dos_re/event_cg_live_test.py` 现行实现为准，它**非** `injected == []` 而是要求 `injected` 中全部 restore 校验为 true 且 `allPass == true`。）

新建测试脚本 `tools/dos_re/event_cg_live_test.py`（本任务唯一需要新写的测试脚本），要求与断言规格如下。写法直接复用 `tools/dos_re/quick_supply_test.py` 的 `start_own_preview()`（把端口改为 **`4189`** 或 `4190` 未占用端口，`ORIGIN` 同步改）与 `remaster_e2e_test.py` 的 `Env` / `PD`（`PD(env, query="nosave=1")`），`try/finally` 里杀 preview 进程组并关闭 browser。

**必跑断言清单（建议 10～12 项，全部写入 JSON 报告 `out/dos_ref/traces/event_cg_live_test.json`，`injected` 字段必须为 `[]`）：**

1. `/` 入口自动启动进 verified 4 项主菜单标题（`< 20s`），0 console/page error。
2. 从 `tools/pixel_prep/nb3_refs/catalog.json` 读 33 个正式 key，逐个用页面内 `fetch` 检查 `_color.webp`（以及所有 33 个的 `_depth.webp`、`_normal.webp`）全部 **HTTP 200**（若因 429 只接线了部分 key 到 `OIL_CATALOG`，则对已接线 key 断言 200，且每个已接线 key 的三件套必须 200）。
3. **静态断言 `EVENT_CG_MAP` 别名覆盖**：在页面内或通过静态解析确认 `catalog.json` 里 32 个 C1 源别名（含 `0:0` 显式项，共 32 键）在 `assets.ts` 的 `EVENT_CG_MAP` 中指向的 key 与 `catalog.json` 的 `key` **完全一致**（把 `EVENT_CG_MAP` 的正则提取块在 Python 里解析成 dict 后逐项比对 `aliases`）。
4. **真实剧情触发 + 无按键停宏**（至少跑主角 `heroIndex=0` 約翰；若时间允许再各跑一次 `heroIndex=1` 卡特琳娜、`heroIndex=4` 皮耶德，共 3 个不同上下文 `nosave=1`）：
   - 在标题页单击对应主角卡片（或调用卡片点击）触发 `InputGate.startNewGameDirect` 一键默认名宏——这个宏会自动翻序章直到 `townFree`。
   - Python 侧每 **40ms** 轮询一次：
     - 读 `window.__DOS__.observer.events` 尾部最新的 `hook === 'draw_graphic'` 事件，取它的 `caller`、`graphicId`、`eventFile`（`observe.ts` 已写入）和 `observer.hookHits('draw_graphic')` 计数；
     - 一旦检测到 `caller === '2E09:3E22'`、出现新的 `graphicId`（且映射在 `EVENT_CG_MAP` 内），**立即**在页面执行 `window.__REMASTER__.cancelNewGameMacro()`（**不发任何 DOS 按键**，宏立刻停手），再读取 `window.__REMASTER__.getSnapshot()`。
   - 等 0.8s 让 `scene` 防抖稳定（若 `scene` 尚在切入 `story` 防抖期，等 `scene === 'story'`，但**绝不按 Enter 翻页**；若停在了文本等待页非菜单，最多等 2s 观察 `snapshot().backdropKey`）。
   - 断言：
     - `snap.covered === true` 且 `window.__REMASTER__.isFallbackVisible() === false`；
     - `snap.backdropKey` 等于 `EVENT_CG_MAP['<eventFile>:<graphicId>']` 对应的那个 `story_ev_XX` 键（若该次触发的是非 CG 后相邻页导致 `storyCgKey` 已被下一块清掉，允许重试下一轮，但至少要有 **1 次采样命中 `snap.backdropKey` 以 `story_ev_` 开头且与最后一次未消费的 C1 `draw_graphic` 映射一致**——更稳的做法：停宏后**不再发任何键**连拍 3 次相隔 0.5s 的快照，只要停下来的页面仍是该插图页，`backdropKey` 必须稳定等于预期 key，且连续 3 次不变）；
     - 再等 1.5s 后检查 `window.__REMASTER__.getAssetStats().loadedBundles` 包含该 `backdropKey`（证明 `sceneRenderer` 真的加载了 `_color/_depth/_normal.webp` 并进入 WebGL 渲染，而不是只改了字符串），截图存 `out/dos_ref/art_cg_<hero>_<key>.png`（执行 Agent 要用 `Read` 看这张截图，确认画面真的画出了油画 CG、底部对话框正常可读、无黑屏）。
5. **不残留检查**：把上述停在的剧情页正常点掉或推进到离开 `story`（剧情文字页点 `#dialogue-box`；`story_ask` 菜单出现时**只点击 verified 的选项按钮，绝不发 ESC、绝不狂按 Enter**，遵守 `story_ask` 吞 ESC 规则）。等到达 `scene === 'port' && waitState.townFree`（最长 90s）后，断言：
   - `snap.backdropKey === snap.townBackdropKey`（回到城镇油画全景，绝不是 `story_ev_*`）；
   - `snap.inlineCgKey` 为 `null`；
   - 继续 3 秒无回跳（遵守退出 500ms 迟滞）。
6. 全程 `observer.lost` 增量合理（建议断言最终 `lost === 0`；若标题/菜单期本就有非 0 值，记录起始 `lost0` 并断言 `lost - lost0 === 0`），最终 `0 console/page error`。
7. 报告 JSON 里登记：`mappedCatalogKeysChecked`、`liveCgSamples`（每次的 `eventFile`、`graphicId`、`expectedKey`、`backdropKey`、`loadedBundlesHasKey`、截图路径）、`injected: []`、`allPass: true`。

运行命令（串行）：

```bash
cd /Volumes/XW2TB/Development/xiaowenz-sea2
python3 tools/dos_re/event_cg_live_test.py > /tmp/event_cg_live_test.log 2>&1
echo "event_cg_live rc=$?"
tail -30 /tmp/event_cg_live_test.log
```

### 8.4 现有全流程回归（强烈建议跑）

因为动了 `model.ts` 的背景/对话挂载与 `uiOverlay` 的对话挂载公共路径，必须确认原有 `newgame` 流程（含剧情传闻、司令部主线、回市集、物價 DOS、存档读档）未被破坏：

```bash
cd /Volumes/XW2TB/Development/xiaowenz-sea2
python3 tools/dos_re/remaster_e2e_test.py --skip-build --only newgame > /tmp/artgap_e2e_ng.log 2>&1
echo "e2e newgame rc=$?"; tail -25 /tmp/artgap_e2e_ng.log
```

若 O1 跑了并改了 Tab 抽屉船卡，也跑 `--only mobile` 或全量确认 0 回归；若 `selftest.py` 因资产数量/键数护栏报错，**只更新预期的资产计数常量，严禁删除或放宽内存写入白名单/禁词护栏**。

### 8.5 文档同步与执行回执

完成后更新 `AGENTS.md` 中下列事实数字（保持文档与代码一致，别改铁律章节）：
- `OIL_CATALOG` 键数 `67` → **`100`**（完整入库时；部分批次写实际数）与 `game/remaster/assets.ts` 顶部注释里「21 scene paintings + ... = 67」同步更新为「`21 + 33` 场景/事件背景 + 46 城镇 = **100**」。
- `scenes/` WebP 数 `63` → **`162`**；资产根 WebP 总数 `405` → **`504`**（若跑了 O1，`portraits/` 加实际生成数、总数变为 **`504 + n_o1`**，未跑 O1 时写明 O1 未跑）。
- `remaster/model.ts` 的剧情背景选择顺序新增：`story` 场景优先使用命中 `EVENT_CG_MAP` 的 `story_ev_*` 全屏油画，未命中才退回原关键词正则；C2 插图用 `#inline-cg-card` 展示。

最后在下方填写执行回执（留给执行 Agent 填）：

| 项目 | 填写 |
|---|---|
| 实际执行者 / 会话日期 | M1（生图与后处理入库）：外部 NB3 Agent（2026-12-23～24，用户转达验收结果）；M2（代码接线、测试与文档）：ZCode 本会话（2026-12-24） |
| C1 已生成并入 key 数 / 27 | **27 / 27**（`story_ev_01..27` 全部三通道入库并注册进 `OIL_CATALOG`） |
| C2 已生成并入 key 数 / 6 | **6 / 6**（`story_g_57, 58, 59, 61, 63, 64`；KOEI LOGO 块 60 全程排除） |
| 总 NB3 调用次数（含不合格重画次数） | **34 次**（按外部 Agent 汇报口径：C1 27 张成功 + `story_ev_14` 因底部暗带人工看图不合格重画 1 次 + C2 6 张成功；O1 = 0 次） |
| 是否遇到 429 / 503（时间、断点 key、恢复方式） | 外部 Agent 汇报未提及 429 / 503 阻塞或缺项；唯一一次重画是 `story_ev_14` 画面底部暗带的质量重画（重画后通过看图验收） |
| 是否执行了可选 O1（生成几个 `shipcard`） | **未执行（0 个 `shipcard_XX.webp`）**。代码已接 `GENERATED_SHIP_CARD_TYPES = []` 与 `shipCardImageUrl()`，Tab 抽屉船卡默认复用 16 种现有 `sea/ship_*.webp` 船壳 |
| `selftest.py` / `npm run build` / `build_test.py` / `scene_test.py` 结果 | 全部通过（exit 0）：`selftest.py` **82/82**；`npm run build`（`tsc --noEmit` strict）**0 error**；`build_test.py --skip-build` **PASS**（`/`、`/remaster/` 进 verified 标题，裸 `/kernel/` 无 observer，BridgeDriver 进里斯本与 F4）；`scene_test.py --tag artgap_scene` **PASS**（20 步与 50 个结构钩子事件 Python tracer 与浏览器桥完全一致，`draw_graphic` 命中 `11/11`，0 error，报告 `out/dos_ref/traces/artgap_scene.scene_test.json`） |
| `event_cg_live_test.py` 结果与报告路径 | **38/38 全部通过**（`allPass=true`，exit 0），报告 `out/dos_ref/traces/event_cg_live_test.json`，截图在 `out/dos_ref/art_cg_renders/`（含 8 张 WebGL 单图渲染、4 张实机 C1 全屏剧情油画截图、3 张桌面/手机横竖屏 `#inline-cg-card` 截图） |
| `remaster_e2e_test.py --only newgame` 结果 | 已超额跑完**全量四组** `python3 tools/dos_re/remaster_e2e_test.py --skip-build`：**93/93 全部通过**（`newgame` **27/27** + `heroes` 30/30 + `sea_battle` 27/27 + `mobile` 9/9），耗时 **490.3s**，exit 0，0 console/page error，报告 `out/remaster_e2e/report.json` |
| 测试注入清单（美术接线代码本身应为 0；测试脚本如有注入在此列明） | **生产接线代码 0 新增内存写入**（`selftest.py` 8 字节白名单护栏通过；未改 `MAIN.EXE`、`dos_game/`、`hooks.json`、`UW2TRACE.COM`）。仅 `event_cg_live_test.py` 测试脚本含两类已声明测试注入：① **guest 写入（报告 `injected`，8 条）**：C2a 层在柯钦 `#07` 档上下文临时写入 `8050` 处 15 字节 `lcall story_read_graphic` 测试桩与 `DGROUP[0xA89]` 文件号字节，共 4 组目标；每组 `finally` 立即恢复原 15 字节机器码与原 `0xA89` 字节并读回断言 `codeRestored && a89Restored`（全部 true），上下文全程 `nosave=1` 不写浏览器存档。② **纯 JS 事件总线注入（报告 `testEventBusInjections`，7 条，0 guest RAM 写入、0 DOS 键）**：通过 `__REMASTER__.ingestTestEvents` 调 `model.ingest` 送入 `draw_graphic` 事件（C1 用 C2a 真 TSR 捕获的事件参数；C2c 用 `graphicId=58` 与非 C2 的 `graphicId=22` 测插图卡挂载/卸载）。其余测试层（Node 单测、资产/WebGL 检查、被动开局、干净门 0 剧情通读）均零内存写入 |

---

## 9. 零 NB3 的纯代码/量图美术修复附记（不属于本美术生成任务，供全栈 Agent 选用）

以下问题**不要用 NB3 画新图**，它们是已有素材的接线/坐标问题。如果你的派活范围**只是美术生成**，请把本节原样报告给用户或代码 Agent 处理即可；如果你被授权一并做代码收尾，可按下面做（同样遵守模拟器串行与先构建后测规矩）：

1. ~~**30 个补给村永远只显示 `supply_village_west`**~~ **【已完成（2026-12-25 M2）：`readHud` 已按 `pn[0x15]&7` 赋值，4 张补给村画全分流，单测全过】**
   - 根因：`game/remaster/model.ts` `readHud()` 中 `cultureRegion` 只在 `if (portIndex < 100)` 分支里通过 `cultureFromArea(areaId)` 赋值；补给村 `portIndex` 为 `100..129`，`cultureRegion` 恒为初始值 `0`，导致 `resolveTownBackdropKey` 永远返回 `supply_village_west`。
   - 修法（0 NB3）：`port_name_record`（`DG+0x5F54 + portIndex*22`）的 **`+0x15` 字节低 3 位就是文化区编号**（高位的 `0x10` 是已发现标记位）。在 `readHud()` 里 `pn` 已经读了 22 字节，在 `if (portIndex < 100)` 的 `else if (portIndex < 130)` 分支里加：
     ```ts
     cultureRegion = pn.length > 0x15 ? (pn[0x15] & 7) : 0;
     ```
   - 真机核对：抽 2～3 个不同文化区的补给村（或临时在测试脚本里改内存变量验证纯显示映射——若改内存必须在报告 `injected` 登记），确认 `townBackdropKey` 分别为 `supply_village_arid / east / newworld / west`，且已有对应热点表生效、图钉间距与重叠检查通过。
2. ~~**24 座港的油画图钉与主角光环套用了里斯本坐标**~~ **【已完成（2026-12-25 M2）：不只补齐这 12 张，`TOWN_HOTSPOTS_BY_BACKDROP` 已达 122/122 全油画专属热点表（含全部 76 张 C4 新图），且桌面/手机横屏 DOM 0 重叠实测通过】**
   - 根因：`uiOverlay.ts` `hotspotsForBackdrop(backdropKey)` 查不到表就回退 `DEFAULT_TOWN_HOTSPOTS`（里斯本布局）。未在 `TOWN_HOTSPOTS_BY_BACKDROP` 里的 **12 张非里斯本背景**影响 **24 座港**：
     - 6 张专属城市画：`city_istanbul`（伊斯坦堡，主角母港）、`city_london`（伦敦，主角母港）、`city_alexandria`（亚力山卓）、`city_venice`（威尼斯）、`city_kochi`（柯欽）、`city_nagasaki`（长崎）；
     - 6 张基础区域画：`region_1_mideast`、`region_2_africa`、`region_3_india`、`region_4_seasia`、`region_5_eastasia`、`region_6_newworld`（各自池哈希命中基础版的 18 座普通港）。
   - 修法（0 NB3）：对这 12 张现有的 `_color.webp`（在本地用 PIL 叠 10% 网格线生成参考图到 `/tmp` 后自己 `Read` 看网格）逐张量出 12 个门建筑中心点的 `(leftPct, topPct)`，写进 `uiOverlay.ts` 的 `TOWN_HOTSPOTS_BY_BACKDROP`（格式照抄相邻条目）。要求：任意两门坐标两两间距 ≥6%（欧氏距离，百分制坐标）；尽量满足 UI 面板安全区（`topPct < 63 → leftPct ≤ 80`，`topPct > 56 → leftPct ≥ 23`），避免图钉被右侧导览栏或左下小地图挡住。补完后跑一次城镇 DOM 图钉与导览栏包围盒零重叠检查。

> **UI 列表/小键盘/网格等大面积 DOS 界面的油画化**属于通用交互组件（`ListPicker` / `NumberPadDialog` / `GridPicker` / 人物详情卡 DOM）代码工程，**不在本 NB3 美术生成 Plan 的配额消耗范围**；上面的 `shipCardImageUrl` 与船壳配图可直接被那些组件复用。

---

## 10. 附录 A / B（与仓库内脚本完全一致的完整源码）

> 以下两段源码直接取自仓库现存的 `tools/dos_re/capture_cg_refs.py` 与 `tools/pixel_prep/process_nb3_art_gaps.py`，已做过 `py_compile` 与离线/真实后处理校验（后处理的场景三通道与船卡抠图两个函数都已在真实输入上跑通并恢复原资产目录）。若在另一环境丢失了这两个 `.py` 文件，把对应代码块原样保存到指定路径即可（注意附录 A 运行前先用 `--limit 2` 试跑确认，不要并行其他模拟器脚本）。

### 附录 A：`tools/dos_re/capture_cg_refs.py`（参考图一键重抓，仅当 `tools/pixel_prep/nb3_refs/` 里的 PNG 缺失时使用）

```python
#!/usr/bin/env python3
"""Re-capture the original 1994 DOS CG reference PNGs (27 unique EVENT blocks + 6 GRAPH blocks)
directly from unmodified MAIN.EXE running in js-dos.

Already produced once on 2026-12-23 (34/34 triggerOk=True, restoreOk=True, 0 console error);
references are already saved in tools/pixel_prep/nb3_refs/. Run this ONLY if those PNGs are missing.

How it works (test-script-only injection, all logged in report["injected"], nosave=1):
- Overwrites 15 bytes at runtime 0000:8050..805E (function body entry of draw_ship, a far `lcall` leaf)
  with a stack-neutral 15-byte stub:
    mov ax, xPx (3B) ; mov dx, yPx (3B) ; mov bx, block (3B) ; lcall target (5B) ; retf CB (1B)
  retf returns directly to 8050's caller without touching 805F+ epilogue or 8067 next function.
  Original 15 bytes are restored and verified right after each capture, plus again in finally.
- Trigger: real UI keys enter F1 -> 自艦隊情報 (info_own_fleet 0FEA:D7BE -> D248 calls 8050 per ship).
  draw_graphic is an armed TSR breakpoint; once hookHits('draw_graphic') increments and the call has
  returned out of 5B5D, the block is on VGA. Screen top-left (16,16) region stays clear of bottom text.
- crop: ci.screenshot() is 640x480 with the 640x400 active VGA viewport at yOffset=40.
  Crop box = (xPx, 40+yPx, xPx+w, 40+yPx+h), where w/h are LE u16 at each block header (verified 97/97).

Usage:
  python3 tools/dos_re/capture_cg_refs.py            # all 33 (27 story_ev_* + 6 story_g_*)
  python3 tools/dos_re/capture_cg_refs.py --limit 2  # smoke test first 2 only
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import signal
import struct
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
from remaster_e2e_test import Env, PD, GAME  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402
from PIL import Image  # noqa: E402

G_DIR = os.path.join(ROOT, "dos_game", "Uncharted.Waters.2", "sea2")
REF_DIR = os.path.join(ROOT, "tools", "pixel_prep", "nb3_refs")
OUT_DIR = os.path.join(ROOT, "out", "nb3_raw", "refs", "art_gaps")
PORT = 4189
ORIGIN = f"http://127.0.0.1:{PORT}"
ESC, ENTER, F1 = 256, 257, 290
ORIG_8050_15B = [0x55, 0x8B, 0xEC, 0x52, 0xB1, 0x03, 0xD3, 0xE0, 0x8D, 0x5F, 0x1C, 0x8B, 0x56, 0xFE, 0x90]
GRAPH_BLOCKS_C2 = [57, 58, 59, 61, 63, 64]  # NEVER include block 60: it is the KOEI logo!


def event_blocks():
    out = {}
    for n in range(7):
        b = open(os.path.join(G_DIR, f"EVENT{n}.DAT"), "rb").read()
        nb = struct.unpack_from(">I", b, 0)[0] // 4
        offs = [struct.unpack_from(">I", b, 4 * i)[0] for i in range(nb)]
        for i in range(nb):
            s = offs[i]
            e = offs[i + 1] if i + 1 < nb else len(b)
            w, h = struct.unpack_from("<HH", b, s)
            assert 1 <= w <= 640 and 1 <= h <= 400
            out[(n, i)] = {"w": w, "h": h, "md5": hashlib.md5(b[s:e]).hexdigest()}
    return out


def graph_blocks():
    b = open(os.path.join(G_DIR, "GRAPH.DAT"), "rb").read()
    nb = struct.unpack_from(">I", b, 0)[0] // 4
    offs = [struct.unpack_from(">I", b, 4 * i)[0] for i in range(nb)]
    out = {}
    for i in range(nb):
        s = offs[i]
        e = offs[i + 1] if i + 1 < nb else len(b)
        w, h = struct.unpack_from("<HH", b, s)
        assert 1 <= w <= 640 and 1 <= h <= 400
        out[i] = {"w": w, "h": h}
    return out


def build_capture_plan():
    ev = event_blocks()
    groups: dict[str, list[tuple[int, int]]] = {}
    order: list[str] = []
    for n in range(7):
        nb = max(i for (fn, i) in ev if fn == n) + 1
        for i in range(nb):
            h = ev[(n, i)]["md5"]
            if h not in groups:
                groups[h] = []
                order.append(h)
            groups[h].append((n, i))
    assert len(order) == 27, f"expected 27 unique EVENT CGs, got {len(order)}"
    items = []
    for idx, h in enumerate(order, 1):
        aliases = groups[h]
        non_zero = next((a for a in aliases if a[0] >= 1), None)
        ev_num, blk = non_zero if non_zero else (0, aliases[0][1])
        items.append({
            "name": f"story_ev_{idx:02d}", "kind": "event", "block": blk, "eventNum": ev_num,
            "w": ev[(ev_num, blk)]["w"], "h": ev[(ev_num, blk)]["h"],
            "aliases": [{"eventFile": f"EVENT{n}.DAT", "block": b} for n, b in aliases],
        })
    # Cross-check canonical keys & alias mapping against existing catalog.json if present
    cat_p = os.path.join(REF_DIR, "catalog.json")
    if os.path.exists(cat_p):
        cat = json.load(open(cat_p, encoding="utf-8"))
        ev_cat = {it["key"]: it for it in cat["items"] if it["group"] == "C1"}
        for it in items:
            ref = ev_cat[it["name"]]
            want = sorted((a["eventFile"], a["block"]) for a in it["aliases"])
            got = sorted((a["eventFile"], a["block"]) for a in ref["aliases"])
            assert want == got, f"alias mismatch for {it['name']}: {want} != {got}"
    gr = graph_blocks()
    for g in GRAPH_BLOCKS_C2:
        items.append({"name": f"story_g_{g}", "kind": "graph", "block": g, "eventNum": 1,
                      "w": gr[g]["w"], "h": gr[g]["h"], "aliases": [{"file": "GRAPH.DAT", "block": g}]})
    return items


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(REF_DIR, exist_ok=True)
    plan = build_capture_plan()
    if args.limit:
        plan = plan[: args.limit]
    report = {"date": time.strftime("%Y-%m-%d %H:%M:%S"), "injectionsNote": "Test-only code/RAM patches, all restored; nosave=1, dos_game untouched.", "injected": [], "captures": []}
    report_p = os.path.join(OUT_DIR, "reference_capture_report.json")

    def save_rep():
        with open(report_p, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=1)

    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"],
        cwd=GAME, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
    )
    t0 = time.time()
    up = False
    while time.time() - t0 < 40:
        try:
            with urllib.request.urlopen(f"{ORIGIN}/", timeout=1) as r:
                if r.status == 200:
                    up = True
                    break
        except Exception:
            pass
        time.sleep(0.5)
    if not up:
        os.killpg(proc.pid, signal.SIGTERM)
        raise SystemExit("preview 4189 failed to start")

    try:
        with sync_playwright() as pw:
            env = Env(pw, ORIGIN)
            pd = PD(env, query="nosave=1")
            code_phys_box = []

            def restore_now():
                if not code_phys_box:
                    return
                pd.page.evaluate("""(phys) => {
                    const o = window.__DOS__.observer;
                    o.mem.write(phys, [0x55, 0x8B, 0xEC, 0x52, 0xB1, 0x03, 0xD3, 0xE0, 0x8D, 0x5F, 0x1C, 0x8B, 0x56, 0xFE, 0x90]);
                    if (window.__savedA89 !== undefined) {
                        const dsBase = (o.exeBase + 0x3815) << 4;
                        o.mem.write(dsBase + 0xa89, [window.__savedA89]);
                        window.__savedA89 = undefined;
                    }
                }""", code_phys_box[0])
                if code_phys_box:
                    rb = pd.page.evaluate("(p) => Array.from(window.__DOS__.observer.mem.read(p, 15))", code_phys_box[0])
                    report["injected"].append({"op": "restore_8050", "ok": rb == ORIG_8050_15B})

            try:
                assert pd.boot_title(90), "title boot failed"
                pd.click_menu_label("繼續", "#title-menu-box")
                assert pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.saveLoad && s.saveLoad.stage === 'list' && s.saveLoad.ready; }", 20)
                pd.page.click('.slot-card[data-slot-index="6"]', timeout=8000)
                pd.wait_js("() => !!document.getElementById('saveload-confirm-yes')", 15)
                pd.page.click("#saveload-confirm-yes", timeout=8000)
                assert pd.advance_until("() => { const s = window.__REMASTER__.getSnapshot(); return !s.saveLoad && s.scene === 'port' && s.hud.portIndex === 82 && s.waitState.townFree && s.covered; }", timeout=60)

                def leave_to_town():
                    end = time.time() + 30
                    lk = 0.0
                    while time.time() < end:
                        s = pd.snap()
                        if s["scene"] == "port" and s["waitState"]["townFree"] and not s["menu"]["open"] and not s["waitState"]["boxWaiting"]:
                            pd.eval("() => window.__REMASTER__.cancelAutoWalk()")
                            time.sleep(0.25)
                            return True
                        if time.time() - lk > 0.95:
                            lk = time.time()
                            if s["waitState"]["boxWaiting"] and not s["menu"]["open"]:
                                pd.press_confirmed(ENTER, 0.5)
                            else:
                                pd.tap(ESC, 80)
                        else:
                            time.sleep(0.15)
                    return False

                def trigger_draw():
                    leave_to_town()
                    pd.tap(F1, 85)
                    if not pd.wait_js("() => { const s = window.__REMASTER__.getSnapshot(); return s.menu.open && s.menu.count === 10; }", 10):
                        return False
                    time.sleep(0.3)
                    if not pd.eval("() => { const b = document.querySelector('#facility-menu .menu-item'); if (b && !b.disabled) { b.click(); return true; } return false; }"):
                        return False
                    t_end = time.time() + 25
                    h0 = pd.eval("() => window.__dgHits0")
                    while time.time() < t_end:
                        done = pd.page.evaluate("""(h0) => {
                            const o = window.__DOS__.observer;
                            if (o.hookHits('draw_graphic') === h0) return false;
                            for (const s of o.stack().slice(0, 4)) {
                                if (s.startsWith('0000:')) {
                                    const ip = parseInt(s.slice(5), 16);
                                    if (ip >= 0x5b5d && ip < 0x5bde) return false;
                                }
                            }
                            return true;
                        }""", h0)
                        if done:
                            time.sleep(0.5)
                            return True
                        time.sleep(0.05)
                    return False

                for it in plan:
                    x_px, y_px = (16, 16) if it["kind"] == "event" else (8, 16)
                    info = pd.page.evaluate("""([kind, blk, x, y, evNum]) => {
                        const o = window.__DOS__.observer;
                        const dsBase = (o.exeBase + 0x3815) << 4;
                        const phys = (o.exeBase << 4) + 0x8050;
                        const orig = Array.from(o.mem.read(phys, 15));
                        let seg, off;
                        if (kind === 'graph') { seg = o.exeBase; off = 0x5B5D; }
                        else {
                            seg = (o.exeBase + 0x2E09) & 0xffff; off = 0x3DF1;
                            window.__savedA89 = o.readDgroup(0xa89, 1)[0];
                            o.mem.write(dsBase + 0xa89, [0x30 + evNum]);
                        }
                        const stub = [0xB8, x & 255, (x >> 8) & 255, 0xBA, y & 255, (y >> 8) & 255,
                                      0xBB, blk & 255, (blk >> 8) & 255, 0x9A, off & 255, (off >> 8) & 255,
                                      seg & 255, (seg >> 8) & 255, 0xCB];
                        o.mem.write(phys, stub);
                        const rb = Array.from(o.mem.read(phys, 15));
                        window.__dgHits0 = o.hookHits('draw_graphic');
                        return { phys, stubOk: rb.every((v, i) => v === stub[i]) };
                    }""", [it["kind"], it["block"], x_px, y_px, it["eventNum"]])
                    code_phys_box.append(info["phys"])
                    report["injected"].append({"op": "patch_8050_stub", "name": it["name"], "phys": info["phys"], "kind": it["kind"], "block": it["block"], "eventNum": it["eventNum"], "stubOk": info["stubOk"]})
                    assert info["stubOk"]
                    ok_trig = trigger_draw()
                    b64 = pd.page.evaluate("""async () => {
                        const img = await window.__DOS__.ci.screenshot();
                        const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
                        cv.getContext('2d').putImageData(img, 0, 0);
                        return cv.toDataURL('image/png').split(',')[1];
                    }""")
                    restore_now()
                    full_p = os.path.join(OUT_DIR, it["name"] + "_full.png")
                    with open(full_p, "wb") as f:
                        f.write(base64.b64decode(b64))
                    ref_p = os.path.join(OUT_DIR, it["name"] + "_ref.png")
                    Image.open(full_p).crop((x_px, 40 + y_px, x_px + it["w"], 40 + y_px + it["h"])).save(ref_p)
                    report["captures"].append({"name": it["name"], "triggerOk": ok_trig, "refPng": ref_p, "fullPng": full_p, "w": it["w"], "h": it["h"]})
                    save_rep()
                    print(f"[CAP] {it['name']} trig={ok_trig}", flush=True)
                    code_phys_box.clear()
                report["consoleErrors"] = pd.errors[:20]
                save_rep()
            finally:
                try:
                    restore_now()
                except Exception:
                    pass
                save_rep()
                pd.close()
                env.close()
    finally:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except Exception:
            pass
        time.sleep(1)


if __name__ == "__main__":
    main()
```

### 附录 B：`tools/pixel_prep/process_nb3_art_gaps.py`（三通道 + 船卡后处理与 WebP 安全入库）

```python
#!/usr/bin/env python3
"""Post-process Nano Banana 3 art-gap batches into game/public/assets/renaissance/ WITHOUT touching
existing WebPs, without deleting unrelated PNGs, and without overwriting out/nb3_raw masters.

Supports:
  - C1 / C2 scene POM bundles (33 keys: story_ev_01..27, story_g_57/58/59/61/63/64):
      exact integer-ratio 16:9 center crop -> local Depth-Anything-V2-Small depth & normal maps ->
      _color.webp 1280x720 RGB q84, _depth.webp 640x360 L q90, _normal.webp 640x360 RGB q85 (method=6).
  - O1 optional ship card transparent sprites (shipcard_00..24):
      single-image #FF00FF chroma-key cutout + tiny-island despeckle -> corner-alpha verified ->
      RGBA WebP max 512px q88 alpha_quality=95 into portraits/shipcard_XX.webp.

Usage:
  python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/c1_event_cg/manifest.json --dry-run
  python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/c1_event_cg/manifest.json
  python3 tools/pixel_prep/process_nb3_art_gaps.py --manifest out/nb3_raw/o1_ship_cards/manifest.json --batch o1

Manifest format (write/append after each successful NB3 call so 429/503 resumes are lossless):
  {
    "batch": "c1_event_cg",
    "items": {
      "story_ev_01": "/absolute/path/to/out/nb3_raw/c1_event_cg/story_ev_01.png",
      ...
    }
  }
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from collections import Counter

import numpy as np
from PIL import Image, features
from scipy import ndimage

ROOT = os.environ.get("UW2_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "tools", "pixel_prep"))
import prepare_renaissance_assets as pra  # noqa: E402

MASTER_BASE = os.path.join(ROOT, "out", "nb3_masters", "art_gaps")
SCENES_DIR = os.path.join(ROOT, "game", "public", "assets", "renaissance", "scenes")
PORTRAITS_DIR = os.path.join(ROOT, "game", "public", "assets", "renaissance", "portraits")


def crop_exact_16x9(im: Image.Image) -> Image.Image:
    w, h = im.size
    k = min(w // 16, h // 9)
    if k < 16:
        raise ValueError(f"image too small for 16:9 crop: {w}x{h}")
    tw, th = 16 * k, 9 * k
    x0, y0 = (w - tw) // 2, (h - th) // 2
    return im.crop((x0, y0, x0 + tw, y0 + th))


def verify_webp(path: str, expect_size: tuple[int, int], expect_mode: str | None = None) -> None:
    with Image.open(path) as im:
        im.load()
        if im.format != "WEBP" or im.size != expect_size:
            raise RuntimeError(f"WebP verify failed {path}: format={im.format} size={im.size} expected={expect_size}")
        if expect_mode and im.mode != expect_mode:
            raise RuntimeError(f"WebP mode mismatch {path}: {im.mode} != {expect_mode}")


def process_scene_item(key: str, raw_png: str) -> list[str]:
    if not os.path.isfile(raw_png):
        raise FileNotFoundError(f"missing raw NB3 PNG for {key}: {raw_png}")
    if key == "story_g_60" or "koei" in key.lower():
        raise ValueError(f"forbidden key (KOEI logo or invalid): {key}")
    os.makedirs(MASTER_BASE, exist_ok=True)
    os.makedirs(os.path.join(MASTER_BASE, "png_backup"), exist_ok=True)
    master_16x9 = os.path.join(MASTER_BASE, f"{key}_src_16x9.png")
    im = Image.open(raw_png).convert("RGB")
    cropped = crop_exact_16x9(im)
    cropped.save(master_16x9)

    # Reuse repo's Depth-Anything-V2 + Sobel/bilateral normal generator; it writes 3 PNGs into SCENES_DIR.
    pra.process_color_depth_normal(SCENES_DIR, key, master_16x9, label="scene")

    color_png = os.path.join(SCENES_DIR, f"{key}_color.png")
    depth_png = os.path.join(SCENES_DIR, f"{key}_depth.png")
    normal_png = os.path.join(SCENES_DIR, f"{key}_normal.png")
    backup_dir = os.path.join(MASTER_BASE, "png_backup")
    os.makedirs(backup_dir, exist_ok=True)

    color_webp = os.path.join(SCENES_DIR, f"{key}_color.webp")
    depth_webp = os.path.join(SCENES_DIR, f"{key}_depth.webp")
    normal_webp = os.path.join(SCENES_DIR, f"{key}_normal.webp")

    # _color.webp resized directly from the exact 16:9 master PNG for maximum sharpness
    cropped.resize((1280, 720), Image.Resampling.LANCZOS).save(color_webp, "WEBP", quality=84, method=6)
    Image.open(depth_png).convert("L").resize((640, 360), Image.Resampling.LANCZOS).save(depth_webp, "WEBP", quality=90, method=6)
    Image.open(normal_png).convert("RGB").resize((640, 360), Image.Resampling.LANCZOS).save(normal_webp, "WEBP", quality=85, method=6)

    verify_webp(color_webp, (1280, 720), "RGB")
    # Lossy WebP grayscale decodes back as RGB in Pillow (same as existing title_depth.webp)
    verify_webp(depth_webp, (640, 360), None)
    verify_webp(normal_webp, (640, 360), "RGB")
    # Guard against black/blank color texture
    arr = np.array(Image.open(color_webp).convert("RGB"), dtype=np.float32)
    if float(arr.std()) < 8.0:
        raise RuntimeError(f"suspiciously flat/blank color image for {key} (std={arr.std():.2f})")

    # Back up all 3 PNG masters and verify before deleting ONLY this item's PNGs from public
    for p in (color_png, depth_png, normal_png):
        bp = os.path.join(backup_dir, os.path.basename(p))
        shutil.copy2(p, bp)
        if not (os.path.isfile(bp) and os.path.getsize(bp) > 100):
            raise RuntimeError(f"backup failed for {p}")
    for p in (color_png, depth_png, normal_png):
        os.remove(p)
    return [color_webp, depth_webp, normal_webp]


def process_ship_item(key: str, raw_png: str) -> str:
    if not os.path.isfile(raw_png):
        raise FileNotFoundError(f"missing raw ship PNG: {raw_png}")
    os.makedirs(MASTER_BASE, exist_ok=True)
    png_master = os.path.join(MASTER_BASE, f"{key}_cutout.png")
    pra.chroma_key_smooth(np.array(Image.open(raw_png).convert("RGB")), png_master, 512)

    im = Image.open(png_master).convert("RGBA")
    arr = np.array(im)
    alpha = arr[:, :, 3]
    # Remove tiny isolated specks (< 0.15% of main ship pixels) without touching rigging near ship body
    lbl, n = ndimage.label(alpha > 32)
    if n > 1:
        sizes = Counter(lbl.ravel())
        main_label, main_area = max(((k, v) for k, v in sizes.items() if k != 0), key=lambda kv: kv[1])
        for k, cnt in sizes.items():
            if k != 0 and k != main_label and cnt < max(24, main_area * 0.0015):
                arr[lbl == k, 3] = 0

    # Four corners must be (nearly) transparent -> proves #FF00FF background was truly removed
    corners = [int(arr[0, 0, 3]), int(arr[0, -1, 3]), int(arr[-1, 0, 3]), int(arr[-1, -1, 3])]
    if max(corners) > 16:
        raise RuntimeError(f"{key} corners not transparent {corners}; redraw on pure #FF00FF background")

    out = Image.fromarray(arr, mode="RGBA")
    out.save(png_master)
    webp = os.path.join(PORTRAITS_DIR, f"{key}.webp")
    out.save(webp, "WEBP", quality=88, alpha_quality=95, method=6)
    with Image.open(webp) as chk:
        chk.load()
        if chk.format != "WEBP" or chk.mode != "RGBA" or max(chk.size) > 512:
            raise RuntimeError(f"ship WebP verify failed: {webp} {chk.format} {chk.mode} {chk.size}")
    return webp


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True, help="JSON manifest with items {key: abs_raw_png_path}")
    ap.add_argument("--batch", choices=["scenes", "o1"], default="scenes")
    ap.add_argument("--dry-run", action="store_true", help="validate inputs & crop sizes only, touch nothing in public/")
    args = ap.parse_args()

    data = json.load(open(args.manifest, encoding="utf-8"))
    items = data["items"]
    if not items:
        raise SystemExit("manifest items is empty")
    if not args.dry_run and not features.check("webp"):
        raise SystemExit("Pillow lacks WebP support")

    ok, outputs = 0, []
    for key, path in items.items():
        if args.dry_run:
            im = Image.open(path).convert("RGB")
            c = crop_exact_16x9(im)
            print(f"[DRY OK] {key}: raw={im.size} -> 16:9 master={c.size} ({path})")
            ok += 1
            continue
        try:
            outs = process_scene_item(key, path) if args.batch == "scenes" else [process_ship_item(key, path)]
            outputs.extend(outs)
            ok += 1
            print(f"[OK] {key} -> {len(outs)} WebP file(s)", flush=True)
        except Exception as e:
            print(f"[FAIL] {key}: {e}", flush=True)
            raise

    # Verify zero stray PNG files in public asset root subdirectories
    stray = []
    for sub in ("scenes", "towns", "portraits", "sea", "duel"):
        d = os.path.join(ROOT, "game", "public", "assets", "renaissance", sub)
        stray.extend(os.path.join(d, f) for f in os.listdir(d) if f.endswith(".png"))
    if stray:
        raise RuntimeError(f"unexpected PNG files left in public assets: {stray}")

    print(f"Done: {ok}/{len(items)} items processed. public WebP files written/updated: {len(outputs)}")


if __name__ == "__main__":
    main()
```
