# 大航海時代 II 重制版 — 子界面 / 设施 UI 补充 NB3 素材生成 Plan（110 张）

> **✅ 状态回执（2026-12-25）：110/110 张素材已全部由外部 NB3 生成并填好 manifest；经 `process_nb3_all_remaining.py --catalog tools/pixel_prep/nb3_subui_refs/catalog.json` 处理与严格 `--verify` 一次全部通过（110/110 `checkedOk`，`missing=0, bad=0, strayPng=0`），112 个新 WebP 已入库，目录 WebP 总数达 1063（0 PNG）。M2 代码接线（`ListPicker` / `NumberPadDialog` / `GridPicker`、verified 非顶子菜单与港内 `yes_no_prompt` / 报表框油画化、`gamble_hall` POM 背景、keeper 徽章、46 商品/17 船首像/12 技能/12 门图标 URL 映射与列表自动配图）已落地。** 下文保留原始生成规格作为契约与溯源参考（个别早期估算文字以本横幅和 §8 实测回执为准）。

> 制定日期：2026-12-25  
> 适用分支：路线 B（原版机器码内核零改动 + 观测层 + NB3 表现层）  
> 前置结论来源：本次对 `MAIN.EXE` 机器码、DGROUP 指针表、`GRAPH.DAT` 全部 65 块纯离线像素解码（零模拟器）以及 `out/ui_gap_audit/` 现有真机截图的交叉盘点。  
> **本 Plan 只负责「还需要单独用 Nano Banana 3（NB3）生成的素材」**。已经生成入库的素材绝不重画；能用纯 DOM/CSS/Canvas 精确绘制的界面元素绝不浪费生图配额。

---

## 0. 一页速览：总数统计与怎么选

### 0.1 总数结论

- **全量合计：110 张 NB3 原始输入图**（生成 110 张 PNG，入库后产生 **112 个 WebP** 文件：POM 1 张会展开成 `_color/_depth/_normal` 3 个 WebP）。
- **核心推荐组合（P0 + P1）：86 张**（只做这批就能覆盖商品图标、补给/金币图标、船首像、16 位设施掌柜接待卡、赌馆全屏油画背景）。
- **最小必做组合（仅 P0）：46 张**（46 个市集贸易商品图标，是唯一完全没有现成替代素材、且最高频出现在买卖/货舱界面的大缺口）。

| 优先级 | 含义 | 批次数 | 张数 | 累计说明 |
| :-- | :-- | :-- | :-- | :-- |
| **P0** | 核心必做，唯一大批量完全空白素材 | `n1_goods46` | **46** | 最小组合 = **46** |
| **P1** | 强烈推荐，设施子界面人物与高频补给/船首像/赌馆背景 | `n2_supply6`(6) + `n3_figurehead17`(17) + `n5_keeper_cards`(16) + `n6_gamble_bg`(1) | **40** | P0+P1 核心推荐 = **86** |
| **P2** | 锦上添花增强图标（徽章与门小图标） | `n4_skill_attr12`(12) + `n7_door_icons12`(12) | **24** | 全量 = **110** |
| **合计** | | **7 个批次** | **110** | 入库后 WebP 净增 **112** 个 |

按产物类型拆分（与后处理管线 `kind` 一一对应）：

| 后处理 `kind` | 数量（输入 PNG 张数） | 原始要求 | 入库 WebP 产物 |
| :-- | :-- | :-- | :-- |
| `alpha`（透明抠图图标） | **93**（= 46+6+17+12+12） | **纯 `#FF00FF` 品红背景**、主体不带粉/品红色、无边框无阴影 | `icons/<key>.webp`（RGBA，≤256px） |
| `paint_card`（方形油画卡） | **16**（`n5_keeper_cards`） | **1:1 正方形构图**、主体居中无裁切 | `keepers/keeper_XX.webp`（640×640 RGB） |
| `pom`（三通道全屏背景） | **1**（`gamble_hall`） | **16:9 横向全幅油画**（宽/高 ≥1.5），无文字无 UI 框 | `scenes/gamble_hall_{color,depth,normal}.webp`（3 张） |
| **合计** | **110** | | **112 个 WebP**（仓库美术 WebP 若全量入库将从 951 变为 1063） |

### 0.2 已经为你准备好的文件（无需自己从零整理）

- **完整机器可读目录（含全部 110 条已拼好的最终 Prompt）**：`tools/pixel_prep/nb3_subui_refs/catalog.json`
  - 每个 item 的 `prompt` 字段就是**可直接发送给 NB3 的完整 Prompt**（无需自己拼接任何前后缀）。
  - **17 个 item 带有 `refPng`**（16 张设施掌柜参考图 + 1 张赌馆背景参考图，全部已从 `GRAPH.DAT` **纯本地离线解码生成**，无文字/无菜单遮挡，文件就在仓库里）。
  - **其余 93 个 item 没有 `refPng`**（它们是有具体主体描述的纯文生图图标）：**请只用文字 `prompt` 做文生图，不要额外附其他物体的参考图**（以免 NB3 把参考图里的物体画进商品图标里）。
- **参考图生成脚本（纯离线、零模拟器，可重复运行）**：`python3 tools/pixel_prep/build_nb3_subui_refs.py`
- **7 个批次的空 `manifest.json` 模板**：已通过 `--init-manifests` 初始化在 `out/nb3_raw/<batch>/manifest.json`，不会覆盖任何已有非空内容。

---

## 1. 给外部生图 Agent 的直接执行指令（可整段复制给它）

```text
请按以下规则批量生成 110 张文艺复兴油画风素材（可分批按优先级执行，P0 优先）：
1. 读取目录文件 /Volumes/XW2TB/Development/xiaowenz-sea2/tools/pixel_prep/nb3_subui_refs/catalog.json。
2. 遍历 catalog.items（共 110 项；也可按 priority 筛选：P0=46 张，P1=40 张，P2=24 张）：
   - 每条 item 的 prompt 字段已是完整可直接发送的最终 Prompt，原样发送给 Nano Banana 3，不要改写、不要翻译、不要自行添加风格后缀。
   - 若 item 存在 refPng 字段（共 17 项：16 张 keeper_XX + gamble_hall）：将 refPng 指向的本地 PNG 图片作为参考图与 prompt 一起发送（图生图）。
   - 若 item 不存在 refPng（93 张图标）：只发送 prompt 文字做纯文生图，不要附任何其他参考图。
3. 比例与背景硬要求（生成后自检，不合格立即重生成）：
   - kind='alpha'（93 项）：背景必须是纯正均匀的 #FF00FF 品红（RGB 255,0,255）铺满四角；主体自身严禁含品红/粉红/玫红色块，不要地面阴影或外发光；主体完整居中。这类图输出正方形或近正方形皆可（后处理会抠图缩到 maxSide=256px）。
   - kind='paint_card'（16 项）：输出 1:1 正方形构图大图（建议 1024x1024 或更高），人物头顶与手部道具不被裁掉。
   - kind='pom'（1 项 gamble_hall）：输出 16:9 横向全幅场景大图（宽/高 ≥1.5），满幅无黑边、无任何 UI 窗口或文字。
4. 保存与清单登记：
   - 每张合格图片保存为 PNG，路径建议直接用 item.rawOutPng（如 out/nb3_raw/n1_goods46/goods_icon_00.png）。
   - 把生成好的图片绝对路径写入该 item 所属 manifest 文件（out/nb3_raw/<batch>/manifest.json），格式：
     {"batch": "<batch_id>", "items": {"<item.key>": "<PNG绝对路径>", ...}}
     注意 manifest.json 只允许写 items[key] = 绝对路径字符串，不要往 key 里写非目录内自定义名称。
5. 严禁事项：
   - 绝不重画 catalog.blacklistNote 里列出的任何原版图形块（尤其是 GRAPH.DAT 28..52 这 25 张侧面船像素画——已有 S1 船卡覆盖！）。
   - 绝不画 KOEI LOGO、绝不画带文字的菜单/牌匾/旗帜字、绝不让 AI 画扑克牌点数花色或骰子点数。
   - 全程不要修改 dos_game/ 目录、不要运行任何 DOS 模拟器。
6. 全部生成完后报告：每批已生成张数 / 目标张数，以及哪些 key 因审核或风格问题尚未生成。
```

---

## 2. 为什么只需要这 110 张：先排除「已覆盖」和「0 NB3 就能做好」的素材

### 2.1 已入库、直接复用的素材（0 NB3 配额，严禁重画）

| 原版像素来源 / 界面元素 | 仓库现有成品 | 本次核实结论 |
| :-- | :-- | :-- |
| **`GRAPH.DAT` 块 `28..52`（25 张 `128×96` 侧面船像素画）** | **S1 25 张透明船卡** `portraits/shipcard_00..24.webp` | 本次把 `GRAPH.DAT` 全部 65 块离线解出后才看清：`28..52` 根本不是事件插图，而是 **`28 + shipType` 的船型侧视图**（`draw_ship 0000:8058 lea bx,[bx+0x1c]` 铁证，`BX = shipType + 28`）。而上一批 S1 的 `meta.graphBlock` **恰好就是 `28,29,…,52` 与 `shipType 0..24` 一一对应**！所以这 25 张侧面船图**早已画好油画版**，玩家看到像素船纯粹是因为代码还没把 S1 接进船厂/舰船情报面板（详见 §5 M2 接线）。 |
| `KAO.LZW` 全部 256 个块 | 128 立绘 + 85 发现物图 + 43 道具图标 | `KAO.LZW` 一共 **256** 块：`0..127` 是立绘（`kao_00..127`）、`128..212` 是 85 张发现物图（`discovery_00..84`）、`213..255` 是 43 类道具图标（`item_icon_00..42`）。**256/256 块 100% 已用 NB3 画完并入库，一块不漏、无需重画**。 |
| 100 件武器/防具/随身装备道具 | I1 43 个图标 `item_icon_00..42.webp` | 每件道具的 `iconCat = DG[0x8248 + itemId*20 + 15]` 落在 `0..42`，43 个图标与全部 100 件道具已核对 **0 误差**。商店买卖装备、隨身物佩戴列表、人物装备栏直接用它们。**注意：它们不是市集贸易商品图标**（见 §3 N1）。 |
| 100 种发现物（图鉴/报告列表） | D1 85 张方图 `discovery_00..84.webp` + `DISCOVERY_ITEMS` 100 条官方名/描述 | 已可做 F1「發現物情報」与公会「發現物報告」的油画图鉴网格（图号 12 是备用图，85 张文件全在）。 |
| 人物头像 / 立绘 | 128 张 `kao` 立绘 + 24 张主角表情 | 人物列表、选人、船员卡直接可用。注意：它们**不能替代设施专属掌柜**（比如原版占卜师是块 17 的水晶球头巾女子、神父是块 16 的黑袍神父，泛用 `kao` 对不上本店人物身份——见 N5 说明）。 |
| 设施室内 / 场景全屏底图 | 198 组 POM 背景（含 12 设施室内、122 城镇油画） | 所有设施子面板直接半透明叠在对应设施的 POM 油画背景上，进子菜单/子列表不再切回 DOS 灰蓝底。 |

### 2.2 纯代码（DOM / CSS / Canvas / 实时海图）就能完美画好，不需要 NB3 的东西（0 配额）

| 界面 / 元素 | 为什么 0 NB3 最合适 |
| :-- | :-- |
| 数字小键盘（`592A`/`5597`） | 真机截图显示就是右下角一个数字按钮格盘。用 CSS 画黄铜按键 + 羊皮纸框既清晰又和点击区域 100% 对齐；上限读内核 `DG[0xBAF2]`，按键发真实 ASCII 数字键 + `Key.ENTER(257)`，内核自己判上限。 |
| 通用列表选择器（`list_menu`） / 网格选择（`character_select`） | 机器码核实 `list_menu` 内循环同样用 `DG[0xA160]` 存光标、`DG[0xA158]` 存项数。行文字已由 `glyph` 钩子拿到像素坐标；配图标槽放上面的商品/装备/船卡/人物图标即可，**不需要给列表框本身画背景图**（CSS 羊皮纸框 + 设施 POM 底图更贴合）。 |
| 多栏情报报表（主公情報、自艦隊情報、積載一覽表等） | 原版 `printf_at`/`print_message` 的字全部经回调 `0000:49BD` 进 `draw_glyph`（已挂钩），按 `(x,y)` 重建多栏文本 + CSS 账房表格即可，不需要画死板的报表底图。 |
| 21 点扑克牌面、花色、点数、骰子点数 | **AI 画扑克牌面点数与花色几乎必错**，绝不能用 NB3 生成带数字/花色的牌面。用 SVG/CSS 绘制矢量牌面与骰子点阵，精确且任意分辨率清晰。赌馆只需要 **1 张背景油画（N6 的 `gamble_hall`）**。 |
| F1 航海圖（世界海图） | 地理海岸线必须真实准确，**绝不能用 NB3 画一张虚构大陆轮廓的世界地图**。用现有 `worldmap_2160x1080.bin` + `seaRenaissanceRenderer` 实时油画海岸线 + 已发现港标记（`+0x15 & 0x10`）+ 舰队坐标即可。 |
| F1 海港地圖（城镇平面图） | 用 `portmaps.bin`（96×96 城镇真实布局）+ 门名标签 + **N7 的 12 个设施小图标**绘制，就是精美的油画风城镇导览图，不用画死底图。 |
| F1 航海日誌、隨身物名列表、各國情報文字栏、账本 | 羊皮纸纹理用 CSS 渐变/噪点即可，文字全部来自内核 `glyph`/`print_str` 观测，清晰可交互。 |
| `TRANSIT.DAT` 48×48 小旗/色标 | 原版像素小旗本身只有 48×48 像素，重制层用 CSS/SVG 画对应国旗纹章色块或文字国籍标签即可，花 NB3 抠小旗子得不偿失。 |

---

## 3. 七批新增素材详细说明与全量 110 项清单

### N1 `n1_goods46` — 市集贸易商品油画图标（P0，46 张，`alpha`）

- **为什么缺它**：原版市集「買進 / 賣出」是纯文字商品列表，所以从未生成过商品图标；I1 的 43 图标是手持武器/防具/仪器/珠宝道具，与贸易货箱商品不同类。
- **数量铁证（机器码）**：商品名称指针表位于 `DGROUP 0x728`（`u16` 指针指向 `0x42` 起的变长 KOEI-TW 字符串池）；`0FEA:67DA` 内复制循环 `0FEA:6912 cmp si, 0x2e` / `jb` 证实商品循环上限为 `0x2E = 46`（`goodsId 0..45`）。第 46 个之后的 `'香料' / '煙酒' / '食品' / '纖維'` 是分类筛选名，不是商品，因此不画。
- **汉字说明**：`goodsId 3` 原文字码经 Big5 L2 交叉核对确认为「**肉豆蔻**」（`肉豆` 后的字码落在标准 Big5 L2 `蔻` 的位置，香料五杰：丁香/桂皮/胡椒/肉豆蔻/甘椒完全吻合）。
- **用途**：市集買進/賣出列表行图标、F1 積載情報 / 積載一覽表、F2 積載分配、战后缴获货舱分配、货舱格图标。
- **运行期映射（写进了每个 item 的 `meta`）**：`goodsId`（`0..45`，内核货舱商品 ID 表 `fleet_record +0x16+b` 等字段原值）→ `icons/goods_icon_{goodsId:02d}.webp`。
- **特殊项区分提示**：`goodsId 44「武器」` 画的是**成箱成捆打包出售的军火货箱**（`weapon cargo crate`），刻意与 I1 的手持单把剑区分开，Prompt 已写明。

| key（=图标文件名） | goodsId | 官方中文名 | 绘制主体摘要（Prompt 已细化） | 入库 WebP |
| :-- | --: | :-- | :-- | :-- |
| `goods_icon_00` | 0 | 丁香 | A small burlap pouch of dried brown clove buds spilling onto a tiny heap, with two green clove twigs and buds on top (cloves, spice Syzygium aromaticum) | `icons/goods_icon_00.webp` |
| `goods_icon_01` | 1 | 桂皮 | A neat bundle of rolled cinnamon bark quills tied with twine, with one unrolled strip of cinnamon bark beside it (cinnamon sticks) | `icons/goods_icon_01.webp` |
| `goods_icon_02` | 2 | 胡椒 | A wooden scoop overflowing with wrinkled black peppercorns on a small mound of peppercorns, with a green pepper vine sprig | `icons/goods_icon_02.webp` |
| `goods_icon_03` | 3 | 肉豆蔻 | Two nutmeg seeds (one whole dark brown seed in a cracked shell, one halved showing marbled interior) wrapped in a bright lacy red mace aril (nutmeg and mace spice) | `icons/goods_icon_03.webp` |
| `goods_icon_04` | 4 | 甘椒 | A small carved wooden bowl full of brown dried allspice berries (pimento berries) with a sprig of glossy green allspice leaves | `icons/goods_icon_04.webp` |
| `goods_icon_05` | 5 | 生薑 | A cluster of knobbly fresh golden-brown ginger rhizome roots with one cut slice showing pale yellow flesh | `icons/goods_icon_05.webp` |
| `goods_icon_06` | 6 | 煙草 | A bundle of cured golden-brown tobacco leaves tied with twine and a rolled tobacco leaf cigar-shaped plug, colonial trade bale feel | `icons/goods_icon_06.webp` |
| `goods_icon_07` | 7 | 茶葉 | A small glazed dark porcelain tea caddy jar with lid removed revealing dried dark green tea leaves, a few loose leaves on a tiny wooden tea scoop | `icons/goods_icon_07.webp` |
| `goods_icon_08` | 8 | 咖啡 | A small burlap sack of roasted coffee beans with roasted beans spilling out and a pair of bright red coffee cherries with green leaves | `icons/goods_icon_08.webp` |
| `goods_icon_09` | 9 | 可可子 | Several ribbed oval cacao pods (one cut open showing white pulp and brown cacao beans) with loose fermented cocoa beans beside them | `icons/goods_icon_09.webp` |
| `goods_icon_10` | 10 | 砂糖 | A conical brown sugar loaf wrapped partly in paper with jagged crystalline white-brown sugar crystals spilling from a small wooden cone | `icons/goods_icon_10.webp` |
| `goods_icon_11` | 11 | 乳製品 | A round wax-rinded cheese wheel (one wedge cut showing pale creamy interior) and a small wooden butter churn tub with a pat of butter | `icons/goods_icon_11.webp` |
| `goods_icon_12` | 12 | 魚肉 | Two plump silvery-blue salted/preserved fish (mackerel or herring) laid on a bed of coarse sea salt and bay leaves on a small wooden fish crate | `icons/goods_icon_12.webp` |
| `goods_icon_13` | 13 | 穀類 | A bulging woven burlap grain sack tied at the neck with golden wheat stalks and spilled barley/wheat grains spilling from its mouth | `icons/goods_icon_13.webp` |
| `goods_icon_14` | 14 | 橄欖油 | A classic Mediterranean terracotta amphora oil jar with two curved handles and a green olive branch with dark olives leaning against its base | `icons/goods_icon_14.webp` |
| `goods_icon_15` | 15 | 葡萄酒 | A small oak wine barrel cask lying on its side with dark iron hoops and a glass goblet of deep red wine with a bunch of purple grapes | `icons/goods_icon_15.webp` |
| `goods_icon_16` | 16 | 岩鹽 | Coarse translucent white rock-salt crystals heaped in a small wooden salt measure with a chunk of natural pinkish-white rock salt | `icons/goods_icon_16.webp` |
| `goods_icon_17` | 17 | 絲綢 | A folded bolt of lustrous raw Chinese silk fabric in rich ivory-gold and crimson sheen with soft heavy drapery folds, no pattern text | `icons/goods_icon_17.webp` |
| `goods_icon_18` | 18 | 木棉 | A fluffy pile of white kapok / raw cotton fiber bolls bursting open from brown seed pods spilling out of a small woven basket | `icons/goods_icon_18.webp` |
| `goods_icon_19` | 19 | 羊毛 | A plump freshly shorn fleece of creamy raw sheep's wool bound with twine beside a drop spindle with spun yarn | `icons/goods_icon_19.webp` |
| `goods_icon_20` | 20 | 黃麻 | A coarse coil of raw golden jute fiber strands and a small bale of rough woven burlap sacking cloth bound with cord | `icons/goods_icon_20.webp` |
| `goods_icon_21` | 21 | 棉織品 | A folded stack of plain woven cotton calico cloth bolts in off-white and soft natural cream shades with crisp folded edges | `icons/goods_icon_21.webp` |
| `goods_icon_22` | 22 | 絲織品 | A rolled bolt of luxurious woven damask silk brocade fabric with intricate subtle floral woven sheen (pure floral pattern only, no letters) | `icons/goods_icon_22.webp` |
| `goods_icon_23` | 23 | 毛織品 | A folded heavy woolen cloth bolt in deep crimson red and warm russet tones with thick soft wool texture and fringed woven edge | `icons/goods_icon_23.webp` |
| `goods_icon_24` | 24 | 天鵝絨 | A draped roll of deep royal purple and crimson plush silk velvet fabric showing rich soft pile and dramatic folds with sheen | `icons/goods_icon_24.webp` |
| `goods_icon_25` | 25 | 麻布 | A folded bolt of coarse natural beige linen flax fabric with visible woven flax texture and loose frayed threads | `icons/goods_icon_25.webp` |
| `goods_icon_26` | 26 | 珊瑚 | A branching specimen of precious Mediterranean red coral with natural tree-like branches mounted on a small polished wooden base | `icons/goods_icon_26.webp` |
| `goods_icon_27` | 27 | 琥珀 | Several glowing honey-golden translucent amber nuggets, one large polished cabochon with a tiny ancient leaf inclusion inside | `icons/goods_icon_27.webp` |
| `goods_icon_28` | 28 | 象牙 | Two curved creamy-white carved ivory tusks with visible grain bound with a thin brass band, one short carved ivory figurine blank beside them | `icons/goods_icon_28.webp` |
| `goods_icon_29` | 29 | 珍珠 | A string of lustrous white and cream natural Oriental pearls looped loosely out of an open mother-of-pearl oyster shell | `icons/goods_icon_29.webp` |
| `goods_icon_30` | 30 | 玳瑁甲 | Overlapping polished tortoiseshell plates (carapace scutes) with rich mottled amber-brown and golden tortoiseshell pattern, glossy surface | `icons/goods_icon_30.webp` |
| `goods_icon_31` | 31 | 黃金 | Several heavy cast gold bullion ingots stacked in a small pyramid with a few stamped unmarked plain gold bars and raw gold nuggets | `icons/goods_icon_31.webp` |
| `goods_icon_32` | 32 | 白銀 | Several heavy cast silver bullion ingots stacked neatly with natural tarnish sheen and a few raw silver ore nuggets | `icons/goods_icon_32.webp` |
| `goods_icon_33` | 33 | 銅礦石 | A cluster of rough green-malachite and metallic copper ore rocks with gleaming native copper veins in a small ore chunk pile | `icons/goods_icon_33.webp` |
| `goods_icon_34` | 34 | 錫礦石 | Rough dark grey tin ore chunks and several small dull-silver cast tin ingots stacked together | `icons/goods_icon_34.webp` |
| `goods_icon_35` | 35 | 鐵礦石 | Dark reddish-brown hematite iron ore rocks mixed with rough forged grey pig-iron bars in a small pile | `icons/goods_icon_35.webp` |
| `goods_icon_36` | 36 | 美術品 | A small classical painted miniature Renaissance canvas propped on a tiny wooden easel beside a marble bust statuette and gilded frame corner | `icons/goods_icon_36.webp` |
| `goods_icon_37` | 37 | 絨毯 | A rolled oriental Persian knotted wool carpet with rich crimson, indigo and gold geometric medallion carpet weave, tied with cord | `icons/goods_icon_37.webp` |
| `goods_icon_38` | 38 | 麝香 | A small carved dark-wood musk pod and an ornate little porcelain musk jar with amber aromatic musk resin cakes on a tiny dish | `icons/goods_icon_38.webp` |
| `goods_icon_39` | 39 | 香水 | A cut-crystal glass perfume flacon with a gilded stopper beside a small flower blossom essence bowl and a stoppered amber glass scent bottle | `icons/goods_icon_39.webp` |
| `goods_icon_40` | 40 | 玻璃球 | A small wooden bowl overflowing with lustrous Venetian Murano glass trade beads in cobalt blue, emerald, amber and milky white colors | `icons/goods_icon_40.webp` |
| `goods_icon_41` | 41 | 染料 | Stacked dry indigo blue dye cakes beside a small ceramic pot of vivid crimson madder dye paste and a folded strip of freshly dyed blue cloth | `icons/goods_icon_41.webp` |
| `goods_icon_42` | 42 | 陶瓷器 | A blue-and-white glazed porcelain vase with floral glaze motif (no letters) beside a cream glazed stoneware plate | `icons/goods_icon_42.webp` |
| `goods_icon_43` | 43 | 玻璃器皿 | An elegant delicate Venetian blown glass goblet with a gilt rim beside a clear glass carafe decanter with graceful curved stem | `icons/goods_icon_43.webp` |
| `goods_icon_44` | 44 | 武器 | An open wooden munitions trade crate packed with bundled steel sword blades, musket barrels and pike heads bound with straw (bulk arms cargo crate, NOT a single handheld sword) | `icons/goods_icon_44.webp` |
| `goods_icon_45` | 45 | 木材 | A tight stack of rough-cut squared pine and oak timber logs lashed with heavy hemp rope showing pale cut tree-ring end grain (raw timber logs) | `icons/goods_icon_45.webp` |

Prompt 公共头尾（已自动合入每项 `prompt`）：`ICON_STYLE` + 各商品英文主体描述 + `MAGENTA_RULE`（严格纯 `#FF00FF` 底、无字无边框无品红主体）。完整单条 Prompt 示例见 `catalog.json` 中 `goods_icon_00`。

### N2 `n2_supply6` — 补给四要素 + 金币 + 通用货箱图标（P1，6 张，`alpha`）

- **依据**：港「補給」格窗固定 4 列（`0=水, 1=食物, 2=資材, 3=砲彈`，表头 `DG+0xB036`；MENU.DAT 记录 21 亦列补给 4 项 `水/糧食/物資/砲彈`），外加全游戏价格/金额/投资/银行/酬金通用的**金幣**与货舱列表通用**海运货箱**。
- **区分度设计**：`supply_material`（修船板材+麻绳+铁钉包）与商品 `木材`（原木捆）造型不同；`supply_food`（水手口粮饼干+咸肉桶+奶酪）与商品 `穀類`（谷物麻袋）造型不同；`cargo_crate`（铁箍海运木箱）与 I1 的珠宝盒 `item_icon_31` 造型不同。
- **用途**：`quickSupply` 快速补给条、補給油画格窗、船厂/港口水食天數提示、積載情报页脚、所有价格标签金币图标。

| key | 中文用途 | 绘制主体摘要 | 入库 WebP |
| :-- | :-- | :-- | :-- |
| `supply_water` | 水（船用淡水补给） | A stout coopered oak water barrel with iron hoops and a wooden spigot bung, a folded dark blue cloth cover tied over its top lid (drinking water cask) | `icons/supply_water.webp` |
| `supply_food` | 糧食（船用口粮补给） | A ship's food ration set: a burlap sack of hardtack biscuits with round crackers stacked on top, a small wooden salted-pork keg and a wheel of ship's cheese | `icons/supply_food.webp` |
| `supply_material` | 資材（修船器材补给） | A shipwright's repair material bundle: neatly stacked planed oak ship planks bound with cord, a coiled ball of oakum hemp caulking rope and a small pile of forged iron ship nails on top | `icons/supply_material.webp` |
| `supply_ammo` | 砲彈（火炮弹药补给） | A neat pyramid of dark cast-iron round cannonballs beside a small wooden gunpowder barrel with a brass-banded lid | `icons/supply_ammo.webp` |
| `gold_coin` | 金幣（金幣货币） | A small stack of gleaming 16th-century Spanish escudo / Venetian ducat gold coins with plain embossed profile relief (no readable letters) and a tied small leather coin purse spilling a few gold coins | `icons/gold_coin.webp` |
| `cargo_crate` | 貨箱（海运通用货箱） | A sturdy closed wooden maritime shipping crate with diagonal iron corner braces and coarse hemp rope sling handles (plain generic cargo box, NOT a jewelry box) | `icons/cargo_crate.webp` |

### N3 `n3_figurehead17` — 船首像木雕雕塑图标（P1，17 张，`alpha`）

- **依据**：船厂「改造 → 船首像」（`改造` 子菜单 rec 23 第 0 项 handler `1FD9:C5E1` → 选船后 `C38D` 弹船首像列表，选中项费用 `n²×500` 金幣并写入 `fleet_record + 0x1D` 字节）。船首像名称指针表在 `DGROUP 0x93C`，由专用打印函数 `0FEA:4E13` 读取（`shl bx,1` 索引 `0x93C`），共 **18 项（`0..17`）**：`[0]` 为空字符串 `''`（无船首像），`[1..17]` 为 17 种船首像，紧跟的 `0x960` 起已是道具类别指针表（`土人/劍/佩劍…`）不是船首像。
- **不画第 0 张**：`figureheadId = 0` 是空位（无船首像），UI 里用文字「無船首像」占位即可，**因此是 17 张而非 18 张**。
- **汉字核实说明**：第 1/3/13 项的原始双字节码 `ac ca` 曾被 `koei_tw_codec.py` 机械解码成「獺」（海獺/獨角獺/珍獺），经三重证据交叉确认真实原字是「**獸**」：① 「海獸 / 獨角獸 / 珍獸」才是神话船首像语义（不存在「独角獭」船首像）；② 码 `ac c9`（kc 表里的「獸」）在全游戏文本中出现 **0 次**，而 `ac ca` 恰好出现在「海X / 獨角X / 珍X / X油處理過的革（兽油鞣革）」4 处天经地义用「獸」的位置；③ 属于 `L1_SHIFTS` 在 `4858..4948` 区间漏记一段 `-1` 偏移所致。**Prompt 已按正确的「海獸 / 獨角獸 / 珍獸」描绘（英文 sea monster / unicorn / mythical precious griffin beast），不会画成水獭**。（本 Plan 不改动 `koei_tw_codec.py`，以免影响其它已验证字符串。）
- **造型统一性**：所有 17 项 Prompt 都强制要求「安装在一小段深橡木船艏斜桅木座上的鎏金彩绘木雕船首像雕塑」，保证成套看起来像船首像而不是动物贴纸。

| key | figureheadId | 官方名（核实后） | 雕塑视觉设计摘要 | 入库 WebP |
| :-- | --: | :-- | :-- | :-- |
| `figurehead_01` | 1 | 海獸 | a fierce sea monster figurehead carved as a snarling scaled sea-serpent head with curling fish body fins, open jaws and gilded eyes | `icons/figurehead_01.webp` |
| `figurehead_02` | 2 | 船長 | a proud Renaissance sea captain figurehead bust wearing a plumed hat and braided coat collar, stern bearded face, painted and gilded | `icons/figurehead_02.webp` |
| `figurehead_03` | 3 | 獨角獸 | a classical rearing unicorn figurehead (white horse-like head and arched neck with flowing mane and one long spiraled ivory horn on its forehead), white paint and gold leaf | `icons/figurehead_03.webp` |
| `figurehead_04` | 4 | 獅子 | a rampant heraldic lion head and forepaw figurehead with carved flowing mane, open roaring jaws, gold leaf and warm ochre paint | `icons/figurehead_04.webp` |
| `figurehead_05` | 5 | 鷹 | a soaring imperial eagle figurehead with spread carved feathered wings swept backward, hooked beak and sharp carved eyes, painted brown and gilded | `icons/figurehead_05.webp` |
| `figurehead_06` | 6 | 偉人 | a classical bearded philosopher or great conqueror figurehead bust with laurel wreath crown on his head and draped Roman-style toga folds | `icons/figurehead_06.webp` |
| `figurehead_07` | 7 | 海神 | the sea god Neptune (Poseidon) figurehead bust with long flowing seaweed-like beard, wavy hair and a small trident scepter held beside his shoulder, teal and gold polychrome | `icons/figurehead_07.webp` |
| `figurehead_08` | 8 | 海龍 | an East-meets-West heraldic sea dragon figurehead with long sinuous neck, horned dragon head, whiskers and crested scaled spine, emerald green and gold paint | `icons/figurehead_08.webp` |
| `figurehead_09` | 9 | 天使 | a serene guardian angel figurehead with youthful face, curled hair and two large swept-back feathered angel wings, soft ivory paint and gold leaf | `icons/figurehead_09.webp` |
| `figurehead_10` | 10 | 女神 | a classical Greco-Roman goddess figurehead bust (Venus/Juno style) with graceful veiled hair in chignon, serene face and flowing draped gown folds, ivory and rose-gold polychrome | `icons/figurehead_10.webp` |
| `figurehead_11` | 11 | 財寶 | a treasure chest figurehead carving overflowing with sculpted gold coins, goblets, gemstones and a small carved crown spilling over the lid, heavy gold leaf accents | `icons/figurehead_11.webp` |
| `figurehead_12` | 12 | 土人 | a stylized carved indigenous tribal ancestor figurehead in 16th-century European carving style with geometric carved headdress feathers and carved tribal tattoo-like geometric lines (wooden sculpture only, respectful museum artifact style, ochre and black pigment) | `icons/figurehead_12.webp` |
| `figurehead_13` | 13 | 珍獸 | an exotic mythical precious beast figurehead (a winged griffin-like creature with eagle beak, feathered ears and lion mane), royal blue and gilded polychrome wood | `icons/figurehead_13.webp` |
| `figurehead_14` | 14 | 植物 | an ornate baroque acanthus leaf, olive branch and grapevine scrollwork figurehead carving with curling leaves and grape clusters, lush green and gilded accents | `icons/figurehead_14.webp` |
| `figurehead_15` | 15 | 遺跡 | an ancient classical ruin figurehead carving featuring a fluted broken Corinthian column capital, a small temple pediment fragment and an engraved blank stone tablet (no letters), weathered marble-ivory and gold paint | `icons/figurehead_15.webp` |
| `figurehead_16` | 16 | 怪物 | a grotesque fantasy monster / gargoyle demon figurehead with curved horns, bat-like wing ears, bared sharp fangs and fierce scowling brow, dark crimson and black paint with gilded fangs | `icons/figurehead_16.webp` |
| `figurehead_17` | 17 | 自然 | a flowing allegorical 'Nature' figurehead carving combining swirling ocean waves, sea shells, a starfish and intertwined leaves and blossoms in harmony, sea-green, pearl-white and soft gold polychrome | `icons/figurehead_17.webp` |

### N4 `n4_skill_attr12` — 5 技能 + 7 能力黄铜徽章图标（P2，12 张，`alpha`）

- **依据（机器码 + 真机截图双重核实）**：DGROUP 指针表 `0x8EC` 共 12 个名称指针（`0x8EC..0x903`，紧接 `0x91C` 的 10 舰位指针表）。真机截图 `out/ui_gap_audit/13_town_F1_person_detail_after_enter_40_dos.png` 明确显示人物详情页左侧 7 条能力条为「**統禦力、航海術、知識、直覺、勇氣、劍術、魅力**」，底部「技能」栏恰好列 5 个技能「**測量、地圖製作、砲術、會計、交涉**」。
- **顺序约定**：`skill_icon_00..04` 为 **5 个技能**（与 `0x8EC` 索引 `0..4` 一一对应）；`skill_icon_05..11` 为 **7 个能力属性**（对应 `0x8EC` 索引 `5..11`：統禦力 5、航海術 6、知識 7、直覺 8、勇氣 9、劍術 10、魅力 11）。公会「技能學習」（`1FD9:DBAA` 加载 rec 43 教 `航海術/知識/直覺` 或 5 特技对应变体）与人物情报都能用这 12 枚按名称精确命中。
- **统一形制**：圆形锤纹古铜徽章内嵌油画场景纹章，**严禁任何字母数字**。

| key | `0x8EC` 索引 | 类别 | 官方中文名 | 徽章主题 |
| :-- | --: | :-- | :-- | :-- |
| `skill_icon_00` | 0 | 技能 | 測量 | a brass theodolite / surveyor's quadrant instrument and a brass astrolabe resting over a rolled parchment survey map (no lines of text) |
| `skill_icon_01` | 1 | 技能 | 地圖製作 | a brass drafting compass/divider, a feather quill and an ink pot beside a rolled blank parchment coastal chart |
| `skill_icon_02` | 2 | 技能 | 砲術 | a small bronze muzzle-loading cannon barrel with two iron cannonballs and a brass gunner's quadrant ranging instrument |
| `skill_icon_03` | 3 | 技能 | 會計 | a leather-bound open merchant ledger book with blank pages (no letters), a brass balance scale and a small stack of gold coins with a quill pen |
| `skill_icon_04` | 4 | 技能 | 交涉 | two clasped hands in a firm handshake emerging from velvet and brocade sleeves above a sealed parchment scroll with a red wax seal and an olive branch |
| `skill_icon_05` | 5 | 能力 | 統禦力 | a commander's baton (marshal's baton) crossed with a ceremonial officer's sabre in front of a red command pennant and a gilded lion helm |
| `skill_icon_06` | 6 | 能力 | 航海術 | an eight-spoke wooden ship's helm wheel with brass hub beside a brass pocket compass and a coiled mooring rope |
| `skill_icon_07` | 7 | 能力 | 知識 | a stack of three leather-bound scholarly books with brass clasps topped by an open blank book and a burning candle in a brass holder |
| `skill_icon_08` | 8 | 能力 | 直覺 | a brass spyglass telescope pointing upward toward a bright eight-pointed golden star and crescent moon on a deep night-blue enamel ground |
| `skill_icon_09` | 9 | 能力 | 勇氣 | a golden lion rampant shield crest flanked by two upright crossed swords over a small flame of courage |
| `skill_icon_10` | 10 | 能力 | 劍術 | two crossed Renaissance rapier swords with swept brass hilts over a steel fencing buckler shield |
| `skill_icon_11` | 11 | 能力 | 魅力 | a golden laurel wreath encircling a single red rose blossom and a lustrous pearl drop jewel |

### N5 `n5_keeper_cards` — 设施掌柜/接待人物油画方卡（P1，16 张，`paint_card`）

- **来源与机器码依据**：`0000:8EBC` 设施人物绘制器（入参 `AX` 为人物槽 `slot`）在 `0x8EE9 lea bx,[si+6]` 调用 `draw_graphic` 画 `GRAPH.DAT` 块 `slot + 6`（屏幕坐标 `x=0x68=104`, `y=0x10=16` 游戏内像素，即 640×480 截图里的 `(104, 56)`）。`slot = 0..15` 对应 **`GRAPH.DAT` 块 `6..21` 共 16 张 `136×112` 人物画**。
- **与真机截图的交叉实证**（FFT 模板匹配，全部相关系数 >0.72 且命中坐标 `(104,56)`）：
  - 市集買進（`06_market_buy`）左上画 **块 6**；酒店水手雇用/菜单（`07_tavern_hire`）画 **块 7**；造船厂全部子画面（`01_shipyard`~`05_shipyard`）画 **块 8**；公会工作介紹（`21_guild_work_intro`）画 **块 12**；银行存款数字键盘（`09_bank_deposit`）画 **块 14**。
  - 同时 `0000:8EBC` 有一段**教会特判**：`8ED0 lcall 1FD9:CE07` 返回非零且 `slot==10`（教会）时改画 `bx = 0x14 = 20`（**块 20 拱廊老者**）——这就是为什么 12 扇门只用 `6..17` 外加特判 `20` 之外，还有 `18/19/21` 三个额外人物槽卡（`slot=12` 华服酒吧女郎、`slot=13` 柜台女掌柜、`slot=15` 国王）。

- **为什么推翻旧 `DO_NOT_GENERATE.md` 里「6..21 不用画」的结论？** 旧清单写那话时的前提是「只覆盖设施顶菜单（顶菜单已有 12 张室内全屏油画）」。现在我们要做的是**设施子画面油画化**——原版点进修理/存提款/买卖/工作介绍时左上角专门画的就是这 16 张里的小像（银行账房、船厂匠师、占卜水晶球少女、神父、国王等）。如果拿泛用 `kao` 立绘顶替，占卜师会变成不相干的陌生人，违和感很强。**这 16 张是「原位原角色」的正确油画素材**。
- **参考图（已离线生成好）**：`tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_00.png` ～ `keeper_15.png`（`408×336`，由 `GRAPH.DAT` 纯离线字节码解码器解出的**无文本框遮挡完整原图**，再 3 倍最近邻放大；喂给 NB3 时注明忽略 16 色像素色彩与抖动，Prompt 已写明）。
- **最优雅的 M2 接线方式（零规则、零内存写）**：原版画这些人物小像时都会调 `draw_graphic`，**现有 `draw_graphic` 钩子已经捕获 `graphicId`（= `BX` 图形块号）**。未来代码侧只需观测到近期 `draw_graphic` 事件的 `graphicId` 落在 `6..21`，就把对应的 `keepers/keeper_{graphicId - 6:02d}.webp` 油画卡嵌进自绘子面板左上角即可——**内核选谁、我们画谁的油画**，完全不用在 TS 里重写场景人物判断规则！

| key | keeperSlot | GRAPH 块号 | 角色身份 | 入库 WebP（`paint_card` 640²） | 参考图 `refPng` |
| :-- | --: | --: | :-- | :-- | :-- |
| `keeper_00` | 0 | 6 | 市集掌柜（胖商人） | `keepers/keeper_00.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_00.png` |
| `keeper_01` | 1 | 7 | 酒店侍者 / 酒保 | `keepers/keeper_01.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_01.png` |
| `keeper_02` | 2 | 8 | 造船廠匠师（监造工头） | `keepers/keeper_02.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_02.png` |
| `keeper_03` | 3 | 9 | 港务职员 / 港口接待人 | `keepers/keeper_03.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_03.png` |
| `keeper_04` | 4 | 10 | 旅店老板娘 | `keepers/keeper_04.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_04.png` |
| `keeper_05` | 5 | 11 | 皇宮接待武官 | `keepers/keeper_05.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_05.png` |
| `keeper_06` | 6 | 12 | 事務所 / 公会职员 | `keepers/keeper_06.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_06.png` |
| `keeper_07` | 7 | 13 | 非玩家住宅主人 | `keepers/keeper_07.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_07.png` |
| `keeper_08` | 8 | 14 | 銀行账房先生 | `keepers/keeper_08.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_08.png` |
| `keeper_09` | 9 | 15 | 商店装备掌柜 | `keepers/keeper_09.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_09.png` |
| `keeper_10` | 10 | 16 | 教會神父 | `keepers/keeper_10.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_10.png` |
| `keeper_11` | 11 | 17 | 占卜師少女（水晶球） | `keepers/keeper_11.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_11.png` |
| `keeper_12` | 12 | 18 | 酒吧女郎 / 貴婦人 | `keepers/keeper_12.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_12.png` |
| `keeper_13` | 13 | 19 | 服飾 / 雜貨女掌柜 | `keepers/keeper_13.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_13.png` |
| `keeper_14` | 14 | 20 | 教會特殊來客（拱廊老者） | `keepers/keeper_14.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_14.png` |
| `keeper_15` | 15 | 21 | 國王 / 君主 | `keepers/keeper_15.webp` | `tools/pixel_prep/nb3_subui_refs/n5_keeper_cards/keeper_15.png` |

### N6 `n6_gamble_bg` — 酒馆赌博全屏油画背景（P1，1 张，`pom`）

- **为什么之前漏掉它**：`GRAPH.DAT` 块 `27`（`640×400`）不在 `EVENT*.DAT`（C1 27 张）里，也不在此前的 C2 列表 `53..59/61/63/64` 里，更不在旧 `DO_NOT_GENERATE.md` 列出的框条/LOGO 清单里——是一块**完全没被任何批次认领的 `640×400` 全屏插画块**。
- **真机实证它是什么**：酒店（door 1，rec 15）第 5 项「**賭  博**」（handler `1FD9:7701`）在 `1FD9:7788 mov bx, 0x1b`（27）、`AX=0, DX=0` 调 `draw_graphic` 画满屏底图。真机截图 `out/ui_gap_audit/08_tavern_gamble_menu_36_dos.png` 清楚显示它就是**酒馆赌徒围圆桌喝酒打牌的满屏群像背景**，上面再弹「二十一點 / 骰子」选择框。DGROUP 字符串也证实赌局是 21 点/换牌扑克（`'發牌' '停牌' '不換' '一對' '兩對'`）与骰子。
- **参考图（离线干净无 UI 版）**：`tools/pixel_prep/nb3_subui_refs/n6_gamble_bg/gamble_hall.png`（`1280×800`，由块 27 离线像素解码生成——**右上角没有那张「二十一點/骰子」白色菜单框**，因为菜单框是内核后续叠画的 UI，不在块 27 像素数据里，做参考图比真机截图裁剪干净得多）。
- **Prompt 与后处理**：要求 Caravaggio / Rembrandt 式暖琥珀灯光酒馆群像油画，16:9 全幅，桌面中央留相对干净的区域方便以后叠 CSS 扑克牌/骰子 UI；严禁文字与菜单框。入库 `scenes/gamble_hall_{color,depth,normal}.webp` 三张 WebP，M2 接线时把 `gamble_hall` 加进 `OIL_CATALOG`（`mode: 'interior'`，`OIL_CATALOG` 由 198 → 199 组）并在观测到 `graphicId == 27`（栈/场景在赌博上下文）时作为背景键。

### N7 `n7_door_icons12` — 12 扇门/设施地图与图钉小图标（P2，12 张，`alpha`）

- **依据**：`MENU.DAT` 记录 58 前 12 项为 12 扇门的官方名称（`doorIndex 0..11`）。
- **用途**：① F1「海港地圖」自绘城镇导览图上的 12 类设施位置标记（替代原版灰底上的小像素房子贴图）；② 城镇右侧导览门栏按钮 `.town-nav-btn` 图标；③ 城镇油画全景上的建筑热点图钉（图标 + 门名）。

| key | doorIndex | 官方门名 | 建筑造型摘要 | 入库 WebP |
| :-- | --: | :-- | :-- | :-- |
| `door_icon_00` | 0 | 市集 | an open-air covered market exchange hall with a grand arched stone loggia and small colorful cloth merchant stalls in front (marketplace building) | `icons/door_icon_00.webp` |
| `door_icon_01` | 1 | 酒店 | a lively half-timbered tavern house with a hanging wrought-iron signboard displaying ONLY a carved wooden beer tankard symbol (no letters), warm glowing windows | `icons/door_icon_01.webp` |
| `door_icon_02` | 2 | 造船廠 | a waterfront shipwright shipyard shed with a half-built wooden ship hull skeleton on wooden slipway stocks and timber logs beside a wooden crane | `icons/door_icon_02.webp` |
| `door_icon_03` | 3 | 港 | a stone harbor pier and quay with a small square stone harbor watchtower/lighthouse, wooden bollards and a moored merchant carrack ship beside the pier | `icons/door_icon_03.webp` |
| `door_icon_04` | 4 | 旅店 | a cozy multi-story Renaissance coaching inn with an arched courtyard gateway, timber balconies and a hanging inn sign bearing only a simple key and bed carving (no letters) | `icons/door_icon_04.webp` |
| `door_icon_05` | 5 | 皇宮 | a grand Renaissance royal palace with symmetrical white stone facade, arched colonnade, central pediment and small golden cupola dome | `icons/door_icon_05.webp` |
| `door_icon_06` | 6 | 事務所 | a formal Renaissance merchant guildhall / office building with stone pilasters, tall arched windows, a small bell gable and ledger scroll crest (no letters) | `icons/door_icon_06.webp` |
| `door_icon_07` | 7 | 非玩家 | an ordinary private 16th-century townhouse residence with a modest wooden front door, small shuttered windows and a low courtyard wall gate (humble private house, not a shop or castle) | `icons/door_icon_07.webp` |
| `door_icon_08` | 8 | 銀行 | a solid imposing stone Renaissance bank building with heavy fortified iron-barred arched door and a small carved balance-scale relief emblem above the entrance (no letters) | `icons/door_icon_08.webp` |
| `door_icon_09` | 9 | 商店 | a charming Renaissance general goods and equipment shop front with a wooden display counter outside showing a small barrel, a chest and folded cloth (shop front, no letters) | `icons/door_icon_09.webp` |
| `door_icon_10` | 10 | 教會 | a Renaissance church chapel with a bell tower campanile, a Christian cross on top of the pediment and arched stained-glass style window | `icons/door_icon_10.webp` |
| `door_icon_11` | 11 | 占卜師 | a small mysterious domed fortune-teller pavilion with deep purple velvet drapery curtains, a crescent moon and star finial on the dome, and a glowing crystal ball on a small tripod table outside | `icons/door_icon_11.webp` |

---

## 4. 防误烧黑名单（这些绝对不要花 NB3 配额去画）

| 对象 | 严禁原因 |
| :-- | :-- |
| **`GRAPH.DAT` 块 `28..52`**（25 张 `128×96` 船画） | **S1 的 25 张 `shipcard_00..24.webp` 就是按这 25 块 1:1 生成的**（`meta.graphBlock = 28 + shipType`），重画 100% 重复浪费配额！玩家看到它们是因为 M2 代码还没接到船厂/情报面板，纯代码接线问题。 |
| `GRAPH.DAT` 块 `60` | KOEI 公司 LOGO 像素字标（已有专门黑名单常量 `BLACKLIST_graph_block60_koei_logo.png`），侵权且严禁进 `OIL_CATALOG`。 |
| `GRAPH.DAT` 块 `0, 1, 4, 5, 22, 23, 24, 26, 62` | 窗口边框、数字小键盘底框（本次离线解码块 1 已确认是数字键位框）、羊皮卷轴底框、信息栏、字条位图——重制面板全用 CSS 黄铜/羊皮纸绘制。 |
| `GRAPH.DAT` 块 `2, 3` 与 `25` | 特殊加载器 `0x5A91` 装入 EMS 的海图/底图数据与木框世界地图底图——重制海图用 `seaRenaissanceRenderer` 实时油画海图渲染。 |
| `GRAPH.DAT` 块 `53, 54, 55, 56, 57, 58, 59, 61, 63, 64` | **已有 NB3 油画成品**（C2 6 张 `story_g_57..64` + G1 补漏 4 张 `story_g_53..56`），共 10 张已入库并接线（其中块 63 已在公会「地理報告」`1FD9:DC9A` 里使用，直接用现成的 `story_g_63` 油画即可）。 |
| `GRAPH2.DAT` 块 `0, 1` | 窗框条 / 彩绘花纹地图外框（UI 外框）。 |
| `KAO.LZW` 全部 256 块 | 立绘 128（`0..127`）+ 发现物 85（`128..212`）+ 道具图标 43（`213..255`）= **256 块已全部有 NB3 成品**。 |
| `ENDGRP.DAT` / `END.EXE` 其余块 | E1 18 张主结局大画（源块 `0..7,10,11,15,16,23,30,37,38,45,46`）已全部重绘；其余为局部眨眼/火苗动画贴片、Staff Roll 日文像素字（用 HTML 字幕）、`Fin` 字样（用字体）、`ENDGRP` 块 57 LOGO 与块 58 版权像素字（已禁用）。 |
| `IAP1..6.LZW` / `IAE1.LZW`（单挑逐帧精灵） | 已由 16 张 NB3 单挑姿势精灵 `duel/` 与 `duelRenderer` 替代。 |
| `OPGRAPH.LZW`（片头 14 块） | 重制 autoexec 直接 `MAIN.EXE` 跳过 `OPEN.EXE` 片头，玩家永不经过。 |
| `TRANSIT.DAT` 48×48 小旗 / 色标 | 用 CSS/SVG 旗帜色块或文字标签即可，不必烧 NB3 抠 48 像素小旗。 |
| 扑克牌面、花色数字、骰子点数 | AI 画牌面点数极易出错；用矢量 SVG/CSS 绘制，清晰且 100% 对应内核数值。 |
| 世界地图海岸线 | 绝不用 NB3 凭文字想象世界海陆轮廓（会画错地理），用 `worldmap_2160x1080.bin` 精确数据实时渲染。 |

---

## 5. 后处理与验收（脚本已实测沙盒跑通，向后兼容旧 253 批次）

本次只对 `tools/pixel_prep/process_nb3_all_remaining.py` 做了两处向后兼容的小扩展（**默认行为不变，已实测旧 catalog `--verify --batch all --require-all` 251/251 通过**）：
1. 新增可选参数 `--catalog <path>`（默认值仍是原来的 `nb3_all_refs/catalog.json`）。
2. `PUBLIC_SUBDIRS` 增加 `"keepers"`（把 `keepers/` 纳入 stray PNG 检查目录；`atomic_save_webp` 会自动创建目录）。

### 5.1 常用命令（在本仓库根目录执行）

```bash
# 0. （已完成）离线生成参考图、catalog.json 与空 manifest 模板（纯离线，零模拟器）
python3 tools/pixel_prep/build_nb3_subui_refs.py
python3 tools/pixel_prep/process_nb3_all_remaining.py \
  --catalog tools/pixel_prep/nb3_subui_refs/catalog.json --init-manifests

# 1. 外部生图 Agent 生成并填写 manifest.json 后，先做 dry-run 检查（不写 public，秒级）
python3 tools/pixel_prep/process_nb3_all_remaining.py \
  --catalog tools/pixel_prep/nb3_subui_refs/catalog.json \
  --batch n1_goods46 --require-all --dry-run

# 2. 按批次正式处理入库（alpha / paint_card 很快；gamble_hall 本地跑 Depth-Anything-V2-Small 深度+法线）
python3 tools/pixel_prep/process_nb3_all_remaining.py \
  --catalog tools/pixel_prep/nb3_subui_refs/catalog.json \
  --batch n1_goods46 --require-all --report out/nb3_raw/process_subui_n1.json
# 其余批次把 --batch 换成 n2_supply6 / n3_figurehead17 / n4_skill_attr12 / n5_keeper_cards / n6_gamble_bg / n7_door_icons12
# 若增量补图，可加 --skip-existing 跳过已生成且验收合格的项

# 3. 严格 M1 资产验收（检查所有产物存在、尺寸/模式/透明角与不透明占比合规、public 无残留 PNG）
python3 tools/pixel_prep/process_nb3_all_remaining.py \
  --catalog tools/pixel_prep/nb3_subui_refs/catalog.json \
  --verify --batch all --require-all \
  --report out/nb3_raw/process_subui_verify_report.json
```

> 提示：`alpha` 抠图对「主体自身含品红色」零容忍，如果 NB3 把图标的某个局部画成了粉红色导致抠穿，用对应 `manifest` 指向新图重新生成该单张即可（或用 `--keys goods_icon_05,...` 只处理指定 key）。

---

## 6. M2 接线契约预告（素材入库后由代码侧实施，0 规则、守铁律）

以下属于代码工作（**不是 NB3 生图工作**），素材生成回来后按此接线即可，所有规则仍由 `MAIN.EXE` 内核执行：

### 6.1 `graphicId` 直驱替换（无需 TS 判断规则，复用现有 `draw_graphic` 钩子）

| 观测到的 `draw_graphic` 事件 `graphicId`（=`BX`） | 直接替换成的油画资源 | 场景约束 |
| :-- | :-- | :-- |
| `6..21`（16 个槽位人物画） | `keepers/keeper_{graphicId - 6:02d}.webp`（N5） | 设施/相关子面板中最近绘制的人物小像，作为掌柜接待卡展示。 |
| `28..52`（25 种船侧视像素画） | 现有 S1 船卡 `portraits/shipcard_{graphicId - 28:02d}.webp`（**0 新增素材**） | 自艦隊情報、F1 艦船情報、船厂买卖/造新船/改造选船预览，直接显示对应船卡。 |
| `27`（赌馆群像背景） | `gamble_hall` POM 背景（N6，加入 `OIL_CATALOG`） | 酒店「賭博」进入时铺设背景（配栈/设施上下文确认），牌局/骰子交互面板用 CSS 绘制。 |
| `63` 等 C2 已映射块（`53..59,61,63,64`） | 现有 `GRAPH_EVENT_CG_KEYS` 10 张油画（**0 新增素材**） | 例如公会「地理報告」`1FD9:DCE1` 画 `bx=0x3F`（63），已有油画 `story_g_63` 可直接做插图。 |

### 6.2 通用组件与图标挂载（配合 ListPicker / NumberPadDialog / GridPicker / InfoReportPanel）

- **市集买卖/積載货舱列表**：按货舱商品 ID `goodsId`（`fleet_record` 等内核货舱记录中的商品 ID 字节）映射 `goods_icon_{goodsId:02d}.webp`（`0..45`）；`goodsId == 45` 为木材、超界则不显示图标。
- **补给与价格**：`quickSupply` 条、補給格窗、报价面板配 `supply_water / supply_food / supply_material / supply_ammo / gold_coin` 图标。
- **船首像列表**：`fleet_record + 0x1D` 存船首像 ID（`0` 显示「無船首像」文字，`1..17` 对应 `figurehead_{id:02d}.webp`；`C38D` 列表项从 `1` 编号递增对应数组 `0x538`，接线前在真机验证一次列表项序号与 `fleet_record+0x1D` 值的差值关系即可）。
- **人物详情技能/能力**：按 5 技能名（測量/地圖製作/砲術/會計/交涉）与 7 能力名（統禦力/航海術/知識/直覺/勇氣/劍術/魅力）或索引映射 `skill_icon_00..11.webp`。
- **海港地圖与城镇图钉**：门号 `doorIndex 0..11` 映射 `door_icon_{doorIndex:02d}.webp`。
- **装备/隨身物**：继续用现有 I1 `itemIconImageUrl(iconCat)`（43 图标已覆盖全部 100 件装备道具），不要混用商品图标。
- **严格遵守铁律**：上述全部映射仅用于「选哪张展示图」，不改任何内核数据内存（TS 内存写入仍只有 `writeTownPositionBlock` 那 8 字节位置块），所有价格/修理费/数量上限/可选项全由内核算，点击全部走 `inputGate` 真实按键宏。

---

## 7. 本次交付核对回执（纯离线完成，未启动模拟器）

- `dos_game/` 只读未动，`MAIN.EXE` 未改，`hooks.json` / `UW2TRACE.COM` 未改，无 git commit/push。
- 未启动任何 DOSBox / 浏览器模拟器会话（你正在使用的 `http://127.0.0.1:4173/` 预览不受影响）。
- `tools/pixel_prep/build_nb3_subui_refs.py` 重跑可完整复现 17 张参考 PNG + `catalog.json`（110 items）。
- `process_nb3_all_remaining.py` 的 `--catalog` 补丁：
  - 旧 catalog 离线 `--verify --batch all --require-all`：**251/251 通过，missing=0，bad=0，strayPng=0**。
  - 新 catalog 在 `/tmp` 沙盒（`--public-dir` 指向临时目录）实测 `alpha` / `paint_card` / `pom` 三种 `kind` 从原图处理、深度法线生成到 `--verify` **全部 exit 0 通过**，真 `game/public/assets/renaissance/` 未写入任何新文件。

---

## §8 最终回执（2026-12-25 实测完成：生成、入库、M2 接线与全量回归全绿）

1. **生成与 M1 入库验收**：
   - 7 个批次 110/110 张原始 PNG 全部按 `manifest.json` 就位并处理后入库：
     - `n1_goods46`（P0，46 张）→ `icons/goods_icon_00..45.webp`
     - `n2_supply6`（P1，6 张）→ `supply_water / supply_food / supply_material / supply_ammo / gold_coin / cargo_crate.webp`
     - `n3_figurehead17`（P1，17 张）→ `icons/figurehead_01..17.webp`
     - `n4_skill_attr12`（P2，12 张）→ `icons/skill_icon_00..11.webp`
     - `n5_keeper_cards`（P1，16 张）→ `keepers/keeper_00..15.webp`（640×640 方卡）
     - `n6_gamble_bg`（P1，1 张）→ `scenes/gamble_hall_{color,depth,normal}.webp`（POM 三通道，`OIL_CATALOG` 199 键）
     - `n7_door_icons12`（P2，12 张）→ `icons/door_icon_00..11.webp`
   - 严格 `--verify` 110/110 通过（0 缺失 / 0 不合格 / 0 残留 PNG），112 个新 WebP 浏览器 `Image.decode` 全过；`public` 目录现共 **1063 个 WebP / 0 个 PNG**，人工逐张拼图质检全部切题、抠图干净。
2. **M2 代码接线（已落地）**：
   - 新自绘通用组件：`ListPicker`（`#list-picker` 驱动 `list_menu` 48 个调用点中非排除域场景，自动配商品/船卡/船首像/技能/发现物/装备行图标 + keeper 掌柜徽章）、`NumberPadDialog`（`#numpad-dialog` 驱动 `592A/5597` 数字键盘，带清零与安全的先清零再输 0 退出；快速补给宏运行时自动让位 DOS）、`GridPicker`（`#grid-picker` 非补给非战斗小网格）。
   - 覆盖放开：verified 非顶 `menu_handler` 子菜单（船厂改造 rec 23 等）、港内 `yes_no_prompt`（船厂修理报价「是/否」等）、港内纯文本/多栏报表框（F1 `主公情報` 等）全部油画化；酒店「賭博」自动铺 `gamble_hall` POM 全屏背景（退出顶菜单恢复室内背景）；城镇导览栏加 12 门小图标。
   - 稳定边界：存读档、新游戏、单挑、战果命名/配舱交互流（`encounter`）、汉字笔画命名网格（`0x75`）、港补给格窗（`quickSupply` 与手动补给用）、海战选格窗、纯像素裸键大屏（F1 航海圖/航海日誌/海港地圖）刻意保持原行为与 DOS 保护。
   - 顺带根治了菜单/是与否/海战提示面板 `section` key 混入易变字段与 `mountChildren` 整树 `replaceChildren` 导致的按钮点击途中 detach 丢点击问题。
3. **同一字节构建实测总表**（`main-D3r5eWUr.js`，`sha256 = 618142f526141b467924988ef6df8e29bba870a37caebe4a1b466907d8252434`，独立严格串行）：

| 测试 | 结果 |
| :-- | :-- |
| `selftest.py` 离线静态护栏 | **82/82**（exit 0） |
| `npm run build`（strict tsc + vite） | **0 error / exit 0** |
| 离线 `--verify`（新 110 / 旧 251 / R1 2） | **110/110 + 251/251 + 2/2 全过** |
| `subui_oil_live_test.py`（新专项，零注入） | **32/32**（`injected=0`，`testEventBusInjections=0`） |
| `sea_flash_regression_test.py` | **11/11**（海面 35s `noSeaActive=0 / dim=0 / fb=0`） |
| `build_test.py --skip-build` | **PASS** |
| `quick_supply_test.py` | **16/16** |
| `event_cg_live_test.py`（OIL 199 断言） | **42/42**（8 注入已复原 + 7 纯 JS 注入） |
| `nb3_all_wiring_test.py`（OIL 199 断言） | **56/56**（6 注入已复原） |
| 全量 `remaster_e2e_test.py --skip-build` | **93/93**（27+30+27+9，447.0s，0 error） |

