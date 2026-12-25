# 《大航海時代 II》重製版 — NB3 补充素材与改造执行状态（已落地盘点）

> **当前状态（2026-12-23 更新）**：原计划的 **B0、B1、B2 三批共 34 个原文件（33 张城镇全景 + 1 张敌方 2×2 姿势图集）已全部完成本地后处理、WebP 转换与代码接线，并已在真机上验证，过程中 0 次新 NB3 调用**。
>
> 本文件不再是“待执行清单”，而是**当前已完成事实的存档 + 真正还没做的可选扩展清单**。原始 NB3 母图完整保留在 `out/nb3_raw/`（含三批 manifest），处理后母版/PNG 备份与机器接线表在 `out/nb3_masters/`。

---

## 1. 已完成的改造（全部落地，无需重做）

### 1.1 美术资产后处理与入库（本地 Depth-Anything-V2 + 抠图 + WebP，0 次 NB3）

- **33 张城镇全景**（B0 3 张 + B1 14 张 + B2 16 张）：
  - 从 `1376×768` 中心裁切为 `1365×768`（精确 16:9 下取整，零拉伸）后生成 `_color`（1280×720）、`_depth`（640×360）、`_normal`（640×360）三通道并转 WebP。
  - 入库位置 `game/public/assets/renaissance/towns/`：`towns/` 现共 **138 个 WebP = 46 个背景键 × 3 通道**。
- **敌方单挑 4 个新姿势**（`out/nb3_raw/b0/duel_e_poses_2x2.png` → `duel_e_thrust / duel_e_heavy / duel_e_dodge / duel_e_down`）：
  - **逐象限原位水平镜像**（不交换 TL/TR/BL/BR 位置，修正原图剑朝右的问题，使 4 个新姿势都面朝左对准左侧玩家）。
  - 抠图后做了**最大连通分量清理**（清除了 `duel_e_heavy` 里粘连的 1,342px 断剑尖残片，其余 3 张各只有 1 个连通域、0 残片）与轻微外套暖色调色（贴近 `duel_e_idle`）。
  - `duel/` 现共 **16 个透明姿势 WebP**：玩家 8 + 敌方 8（双方均为 `idle/slash/thrust/heavy/parry/dodge/hit/down`）。
- **全目录精确对账（已核验）**：
  - `game/public/assets/renaissance/` 下共 **405 个 `.webp`、0 个 `.png`**。
  - 子目录：`towns` 138、`scenes` 63、`portraits` 152、`sea` 36、`duel` 16。
  - 原始母图未动：`out/nb3_raw/`；处理后 PNG 备份：`out/nb3_masters/processed_png_backup/`。

### 1.2 可复跑的一键后处理脚本（幂等，已在仓库内）

- **`tools/pixel_prep/process_nb3_batches.py`**：
  - `--dry-run`：只做 manifest 与 17 个新增 `city_*` key、24 项 `TOWN_CITY_OVERRIDES` 映射一致性断言，并刷新 `out/nb3_masters/wiring_tables.json`。
  - `--convert-webp`：完整重跑裁切、镜像、深度/法线、抠图清理、PNG 备份、WebP 转换与源 PNG 清理（先验证备份非空才删源 PNG）。
- `tools/pixel_prep/prepare_renaissance_assets.py`：`ROOT` 支持环境变量 `UW2_ROOT` 或按脚本位置自动推导；`build_contact_sheets()` 同时兼容 `.png` 与 `.webp` 生成联络表。

### 1.3 代码接线（`game/remaster/`，零游戏规则改动、零客户机内存写入）

1. **`assets.ts`**：
   - `OIL_CATALOG` 扩充为 **67 个键**（原 34 + 新 33 个 `mode: 'town'` 背景键，全部指向真实存在的 WebP 三件套）。
   - `TOWN_CITY_OVERRIDES` 扩充为 **24 座专属港**：`0 lisbon, 1 city_seville, 2 city_istanbul, 3 city_barcelona, 7 city_marseille, 8 city_genoa, 10 city_naples, 13 city_venice, 16 city_athens, 18 city_alexandria, 29 city_london, 32 city_antwerp, 33 city_amsterdam, 35 city_hamburg, 44 city_havana, 48 city_santodomingo, 72 city_aden, 76 city_basra, 82 city_kochi, 85 city_goa, 86 city_malacca, 94 city_quanzhou, 95 city_macau, 99 city_nagasaki`。
     - **六位主角母港全部有专属全景**：里斯本 `0`、塞維爾 `1`、伊斯坦堡 `2`、倫敦 `29`、阿母斯特丹 `33`、熱那亞 `8`（塞维利亚/阿姆斯特丹/热那亚不再错显里斯本）。
   - `resolveTownBackdropKey(portIndex, cultureRegion, areaId?)`：
     - 补给村 `100..129` 按 `cultureRegion` 走 4 张专属小聚落画（`west / arid / east / newworld`）。
     - 北欧 `cultureRegion === 0 && areaId === 1` 走 `region_0_north`（不再显示里斯本）；地中海 `cultureRegion === 0` 在 `['region_0_med_a', 'lisbon']` 间确定性分配。
     - 其余非 override 港按 `cultureRegion`（1..6）的 `REGION_VARIANT_POOLS` 用 `Math.abs(portIndex * 7) % pool.length` **确定性散列**选取，同一座港每次帧渲染、刷新都恒定不变。
   - `model.ts` 两处调用（`resolveBackdropKey` 与 `snapshot()` 的 `townBackdropKey`）均传 `(hud.portIndex, hud.cultureRegion, hud.areaId)`，保证 `backdropKey === townBackdropKey`。
2. **`duelRenderer.ts`**：
   - `ENEMY_KEYS` 扩充为敌方 8 姿势；`resolveEnemyPose` 按交锋状态与 `duel.enemyMove`（内核交锋历史低 2 位 `0/1/2`）在 `slash / thrust / heavy` 间轮换攻击姿势、按 `playerMove === 2` 用 `dodge` 否则 `parry` 防御、命中用 `hit`、败北用专门 `down` 倒地精灵（双方倒地均用专门 `down`）。
3. **`uiOverlay.ts`**：
   - 新增 `TOWN_HOTSPOTS_BY_BACKDROP`：为 **33 张新背景逐张量图填写 12 门热点坐标**（`hotspotsForBackdrop(key)` 无表时回退原 `DEFAULT_TOWN_HOTSPOTS`）。
   - 热点满足两两间距 ≥6%，并做 UI 面板安全区约束（`topPct < 63 → leftPct ≤ 80`，`topPct > 56 → leftPct ≥ 23`），塞维利亚实测 DOM 包围盒与右侧导览栏/左下小地图 **0 重叠**。
   - `fitTownProjection(doors, spots)` 与图钉 `section` key 均按当前 `townBackdropKey` 取对应背景热点表，切港换背景时图钉 DOM 随之更新。
   - 设施菜单标题 `FACILITY_TITLES` 补全（`command_menu / fleet_menu / info_menu / system_menu / info / battle / duel / encounter / sea / title` 等中文标题）。
4. **`main.ts` / `index.html` / `remaster/index.html` / `remaster.css`（DOS 回退视觉软化，不改 canvas 宽高与坐标）**：
   - `#dos-frame-wrap` 内新增 `#dos-backdrop-blur`：在 `dosOverlayVisible` 时用当前城镇油画 `_color.webp` 做 `blur(26px) brightness(0.42)` 模糊压暗铺底，替代原来突兀的纯色底框。
   - `#dos-frame-tag` 通过 `describeFallback` 显示中文标题（如 `市集交易所 · 原版列表畫面（Enter 選擇 / ESC 返回）`），英文场景码不再直接裸露给玩家。
   - **保持 `#dos-fallback` canvas 尺寸与 transform 完全不变**，原版鼠标/键盘坐标零错位。

### 1.4 在真机测试中暴露并顺手修好的重制层健壮性问题

1. **`inputGate.ts` 默认姓名网格宏 `finishNameGridWithDefault()`**：
   - 原来盲按 `LEFT/UP` 可能冲过头进入候选字列表（ESC 是“候选列表 ↔ 主字表”切换而非退出命名框），导致卡死在名字网格。
   - 改为 **`tapConfirmed`（`key_raw` 命中确认）+ 单调向 0 收敛**：每步在 `LEFT/UP/DOWN/RIGHT` 中选使光标线性下标严格减小的键确认按键，方向无效再 ESC 切换字表重试，游标到 0 后按 Enter 完成。
2. **`autoWalk.ts` 净推进看门狗**：
   - 原版碰撞会向开阔侧横滑一格，单格 `stallCount` 被横滑不断清零曾导致约翰在测试里原地打转超过 95s。
   - 现维护到目标曼哈顿距离的 `bestDist` 与 `sinceImprove`：连续 22 次循环没有刷新更近记录立即终止 `activeRoute`（交还玩家控制权），绝不无限打转。
3. **`model.ts` 设施中文名映射补全**：配合 DOS 回退中文标签与菜单标题，不再出现未映射的英文键名。

---

## 2. 验收结果与可复跑测试脚本

### 2.1 已在真机上通过的回归与新增断言

- `remaster_e2e_test.py` 新增的永久断言（已写入仓库测试脚本）：
  - `heroes` 组：每位主角落地母港后断言 `backdropKey == townBackdropKey == expected_bg`（6 母港精确对照），隔 1.6s 再查一次确认背景不抖动，并 `fetch` 对应 `_color.webp` 断言 HTTP 200；六主角首剧情门完整剧情台词断言。
  - `newgame` 组：DOS 回退时断言标题标签含中文 `市集` 且不含英文 `market`、`#dos-backdrop-blur` 背景 URL 指向城镇 `_color.webp`；失败分支干净退出不再连带抛异常。
  - `sea_battle` 组：16 张单挑精灵 `new Image()` 全量加载断言、单挑 `enemyMove` 分布记录与敌方动作截图（`sb_09b_duel_action_*`）。
  - 测试驱动健壮性：设施菜单改被动等待 `wait_facility_menu`（绝不往刚打开的设施顶菜单盲发 Enter 误触第 0 项），`advance_until` 对设施顶菜单不抢按 Enter，`press_confirmed` 确认 `key_raw` 消费。
- 内核分支补充测试（脚本已固化在 `tools/dos_re/`，全部测试注入写入各自 JSON 的 `injected`）：
  - **商店门 9 营业时间边界（含凌晨 02:00 密商）**：`python3 tools/dos_re/shop_hours_test.py` **已实测 8/8 全部 PASS**（exit 0、0 console error）：槽 0 塞维利亚门 9（实时 `DG+0x904` 门坐标 `(12,43)`），`slot = 5 关 / 6 开 / 8 开 / 9 关 / 11 关 / 24 开 / 59 开 / 60 关` 全部与内核公式 `slot ∈ [24,60) ∪ [6,9)` 一致，每次 `town_after_step` 钩子命中恰好 1 次（证明真的踩上门格）、`facility_enter` 开关精确吻合，测试后均干净回到 `town_free`。时间槽 `DG[0x535]` 注入与相邻格 `teleport` 均已写入报告 `injected`。报告：`out/dos_ref/traces/shop_hours_branch_test.json`。
  - **海战炮击分支 `0000:E8CC`**：`python3 tools/dos_re/cannon_branch_test.py` **两次独立运行均 PASS**（含固化到仓库路径后完整重跑，exit 0、0 console error）：`cmd1` 首回合禁用掩码 `0x82` → 0 步 `移動`+朝向确认后 `cmd2` 变为 `0x80`（`攻擊` 启用）→ 非相邻 `(dx=2, dy=0, face=0)` 配位第 1 次尝试即进入 `進攻哪裡的敵人？` 选择器且内存 `[0x97D4]` 缓冲出现 `0x42` 格 → 选中后 **`0000:E917 dec word [ship+0xE]` 使弹药 `30 → 29`（UI 同步显示 `砲彈： 29`）、敌方耐久由 `100` 降至 `56～57`（伤害随机浮动）、`duel` 钩子计数保持 `0`（未触发单挑）**。报告：`out/dos_ref/traces/cannon_branch_test.json`，截图 `out/dos_ref/cannon_before_pick.png` / `cannon_after_shot.png`。
  - **重制版全量 e2e（最终生产构建 `dist/`）**：`python3 tools/dos_re/remaster_e2e_test.py --skip-build` **83/83 通过**（`newgame` 22 + `heroes` 30 + `sea_battle` 22 + `mobile` 9，1198.1s，0 console/page error），报告 `out/remaster_e2e/report.json`；离线 `selftest.py` **82/82 通过**。
    - 关键机制记录：炮线标志缓冲 `es:[pos]` 里 `0x42`（bit 1 = 2）走 `call 0000:E8CC` 炮击、`0x41` 走近战接舷；`D808` 拒绝距离 `<= range` 之外或距离 `== 1` 的相邻目标（相邻只能接舷），扇区按 `facing % 3` 三分（`0`: `|dy2|<=|dx|`；`1`: `c1<=c0` 时 `Y2_t<=Y2_o`、`c1>c0` 时 `Y2_t>=Y2_o` 且 `|dy2|>=|dx|`；`2`: 与 `1` 的上下号相反，其中 `Y2 = 2*row + (col&1)`）。炮击前必须先完成一次 `移動` 使菜单禁用掩码从 `0x82` 变 `0x80`，且弹药写在当前行动舰 `[0x9BC2]`（即 `+0xE`），朝向写在舰结构 `+0xA`（`AC7D` 从 `[ship+0xA]` 拷入 `0x9BE4`，直接写 `0x9BE4` 会被覆盖）。
- 其他内核/构建/静态回归：`selftest.py`（全部通过）、`npm run build`（`tsc --noEmit` strict 0 error）、`build_test.py`、`heroes_test.py`、`scene_test.py --tag scene_lisbon`（隔离单独运行时 20 步与 50 钩子与 Python tracer 完全一致；注意在重负载链式连跑末尾机器繁忙时偶发 NPC 横滑差一格导致坐标比对差异，重跑隔离即过）。

### 2.2 复跑注意事项

- **所有含模拟器的脚本严格串行**（一个跑完再跑下一个），输出重定向到日志文件再 `tail`，不要用管道接 `head`。
- 若 `BridgeDriver` 自动起了 `127.0.0.1:5277` dev server，测试结束后如需释放可自行关闭该本项目进程（**绝不要动 `5173`（其他项目）和 `5199`**）。
- `cannon_branch_test.py` 与 `shop_hours_test.py` 中的测试注入（挪敌舰队/敌舰位置、改水手/耐久/弹药/射程字节、改时间槽 `DG[0x535]`、相邻格 `teleport`）只存在于 Python 测试脚本里，并已逐条写入报告 `injected` 字段；游戏重制层本身保持零内存写入。

---

## 3. 真正还需要花 NB3 配额的可选扩展（目前库里没有、本次未生成）

> **本节已并入新总 Plan（2026-12-24）**：下面 3.1（其余普通港专属全景）与 3.2（NPC 表情差分）连同新发现的更多 NB3 缺口（C2 漏掉的 4 张灾害/事件 CG、结局 `ENDGRP` 18 张插画、用 25 张真实船型原图作参考的船卡、85 张发现物图、43 类道具图标等）**已全部汇总进根目录 `PLAN_NB3_ALL_REMAINING.md`（唯一现行清单，附全部参考图与提示词）**。后续若要生成新美术请直接用新 Plan，不要按本节旧候选港名表手抄（新 Plan 已用运行时 `port_name_record` 核对全部 76 个港号与官方中文名）。本节文字保留作历史记录。

> 不做以下任何一项，当前游戏也已完整可玩且 67 个油画背景、24 座专属港、16 张单挑精灵全部到位。只有当你想继续堆美术细节并给有 NB3 权限的会话派活时，才按本节执行。
> 若继续生图，继续遵守：严格 1 并发串行、遇 HTTP 429 立即 0 重试停机并落盘断点 manifest、遇 HTTP 503 最多等 15s 重试 1 次；原始 PNG 存到新的 `out/nb3_raw/...` 目录，不要覆盖已有批次。

### 3.1 其余 76 座普通港的 100% 专属全景（可选，纯美术加料）

- 现状：`0..99` 共 100 座普通港中 **24 座**有专属全景，其余 **76 座**已由确定性区域变体池 + `region_0_north` 分流覆盖（同一区域 2～3 座港共享一幅画，同港永不跳变）。补给村 `100..129` 已全部走 4 张小聚落画。
- 如想给高频港补专属图，建议优先级候选（**下面这些确认尚未在 `TOWN_CITY_OVERRIDES` 里，不要重画已在表里的 24 座**）：
  - 欧洲：`波爾多 (27)`、`瓦倫西亞 (6)`、`南特 (28)`、`哥本哈根 (34)`、`羅馬 (11)`、`比薩 (12)`（先按 `port_name_record` `DG+0x5F54` 或 `portmaps` 核对港号与中文名）。
  - 中东/非洲/印度：`的黎波里 (22)`、`雅法 (19)`、`貝魯特 (20)`、`開羅 (75)`、`馬斯開特 (80)`、`錫蘭 (83)`、`科澤科德 (92)`。
  - 东亚/新大陆：`河內 (96)`、`界 (98)`、`委拉克路斯 (49)`。
- 流程：NB3 按现有 `city_*` 油画风格（无文字、无水印、16:9 或 1376×768、下方与左下水面码头、街道留白供热点落位）生成单张 PNG → 放入新批次目录并写 manifest → 参照 `process_nb3_batches.py` 的方式裁成 `1365×768` 跑 `prepare_renaissance_assets.py` 三通道 → `optimize_renaissance_webp.py` 转 WebP（删 `public` 源 PNG、先备份母版）→ 在 `assets.ts` 的 `OIL_CATALOG` 与 `TOWN_CITY_OVERRIDES` 各加 1 项 → 在 `uiOverlay.ts` 的 `TOWN_HOTSPOTS_BY_BACKDROP` 用 10% 网格图量出该图 12 门 `(leftPct, topPct)`（保持间距 ≥6% 与面板安全区）→ 真机核对图钉与小人光环。

### 3.2 剧情 NPC 表情差分立绘 `expr_*`（完全未生成，本次新增数为 0）

- 现状：只有 6 位主角有 24 张表情差分（`expr_00..05` × `{angry, determined, happy, shocked}`），其余 122 个 KAO 头像槽位（`kao_06..kao_127`）都只有固定立绘。对话情绪识别本身也只是台词关键词正则粗判（`detectEmotion`）。
- 若要做（对指定重要 NPC，例如各主角宿敌/国王/关键配角）：
  1. 真机用 `draw_portrait` 钩子确认目标 NPC 说话时的 **`portraitId`（KAO 头像槽位号 0..127）**——注意它是 KAO 头像编号，**不要未经核实当成 `char_record` 角色编号**。
  2. 拼参考图：`python3 tools/pixel_prep/prepare_renaissance_assets.py --make-kao-ref out/nb3_raw/ref_<pid>.png <pid>`（具体参数以脚本 `--help` 为准）。
  3. 让 NB3 以纯 `#FF00FF` 品红底画该角色 2×2 四情绪胸像（TL angry / TR determined / BL happy / BR shocked，与 `expr_` 现有 4 情绪的槽位顺序核对一致后切片）。
  4. 切片到 `portraits/`（键名 `expr_<pid>_angry` 等，最大边 320），用 `optimize_renaissance_webp.py` 转 WebP（母版先备份到 `out/nb3_masters/`）。
  5. 在 `assets.ts` 的 `resolvePortraitAsset` 中把硬编码的 `0..5` 判断改为 `safeId` 属于 `EXPR_PORTRAIT_IDS` 集合（`0..5` + 所有已生成 `expr_` 的槽位号），`uiOverlay.ts` 立绘渲染按 `(pid, emotion)` 拼接键名。

### 3.3 个别构图/地域风格微调重画（可选，非必须）

- 33 张新全景整体无文字、无水印、无黑框、画风统一。已知美术小瑕疵（不影响代码与游玩）：
  - `city_malacca` 中央楼群略偏欧式红顶；`city_athens` 右下角有细蓝白条纹遮阳棚；部分 `region_*` 变体主要靠局部尖顶/屋顶元素体现地域特征。
- 如某一张看着特别别扭，只针对那一两张用原 manifest 提示词微调重画同名 key 并替换 `TOWN_CITY_OVERRIDES`/热点表，**不要整批重画**。

---

## 4. 不需要 NB3 也能做的纯代码/纯测试可选项（均未做，按价值排序）

1. **单挑姿势严格按“所选招式”映射（纯代码，素材已齐）**：
   - 素材侧双方 8 个姿势已全部入库；当前 `DuelSnapshot.playerMove / enemyMove` 读的是内核交锋历史字节 `0x9D4A / 0x9D4B` 移位后的最低 2 位（交锋结算码 `0/1/2`），所以招式动画是交锋结果轮换而非严格“点劈刺画劈刺”。
   - 若要严格对应，需在内核 `duel`（`0FEA:2D1A`）回合三招菜单选择返回处用 Ghidra/`exe_map.py` 定位“本回合玩家所选招式编号”与“本回合敌方所选招式编号”的存储变量/栈帧，在 `model.ts` `readDuel` 里读出两个新字段并在 `duelRenderer.ts` 映射到对应 8 姿势（`slash/thrust/heavy` 三攻对 `parry/dodge` 等防，败北 `down`）。
2. **其余海战/单挑分支的运行时观测（纯测试脚本）**：
   - 已额外验证：炮击 `0000:E8CC`、商店凌晨 2 点密商与相邻打烊时段边界。
   - 仍可补测的分支：`與敵兵對攻`（`0x303`）、敌方先手单挑（`0000:E95E`）与海战另两个单挑调用点、海战其余指令（`情報/信號/作戰/停船/隨身物/撤離`）、多舰僚舰 AI、败北/入夜收场/援军与 `game_over` 边界、海上自然遭遇（`0FEA:A2CD`）。
   - 注意写测试时务必逐字沿用 `battle_test.py` 的按键 settle 与 `menu_select` 流程（缩短超时容易让 `ESC` 在动画期被 `flush_keys` 吞掉导致后续菜单索引错乱）；炮击判定时优先读内核自己算好的 `[0x97D4]` 标志缓冲里的 `0x42`，不要自写几何近似。
3. **六主角中后期剧情广度抽样与 `story_ask` 覆盖（纯测试）**：
   - 剧本虚拟机完全由原版 `MAIN.EXE` 执行，规则风险极低；目前真机逐句验过的是六主角开局链 + 卡特琳娜第一章（市集传闻 → 司令部主线 → 回市集贸易）。
   - 可用纯内核 `BridgeDriver` 遍历各主角不同港/门的 `EVENT<n>.DAT` 触发与翻页，统计独立事件覆盖；在重制页专项抽查带 `story_ask`（`menu_open` 栈 `stack[0]` 低字 `0x453F` 且 `scene === 'story'`）的剧情选择菜单按钮文本与点击分支（注意 `story_ask` 且 `0xA152==0` 时 ESC 会被内核重开菜单，UI 不应给这种菜单放“ESC 关闭”误导提示）。
