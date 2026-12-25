# 《大航海時代 II》油画重製版 — 全部剩余 Nano Banana 3 素材总 Plan（唯一现行清单）

> ## ✅ 当前状态：已全部生成、入库并完成 M2 代码接线（2026-12-25，切勿再按本手册烧 NB3 配额！）
>
> - **G1(4) / E1(18) / S1(25) / C4(76) / D1(85) / I1(43) 共 251 项非覆盖项 + R1(2) 同名微调项 = 253 项固定素材全部生成并由 `process_nb3_all_remaining.py` 入库后处理**；离线严格验收 `--verify --batch all --require-all` **251/251 通过**、`--verify --batch r1_touchup --require-all` **2/2 通过**（报告 `out/dos_ref/traces/nb3_all_verify.json`、`out/dos_ref/traces/nb3_r1_verify.json`）。可选 **N1（NPC 表情）未生成**（默认可选扩展，不影响完整性）。
> - 目录现状：`game/public/assets/renaissance/` 共 **951 个 WebP、0 个 PNG**（`scenes` 228、`towns` 366、`portraits` 177、`discovery` 85、`icons` 43、`sea` 36、`duel` 16）。
> - **M2 代码接线已完成**：`OIL_CATALOG` **198** 键（122 城镇 + 76 场景）；`TOWN_CITY_OVERRIDES` **100 港全专属**（`0..99` 100 个不同油画键）；12 门热点表 **122/122 全覆盖**（90 张新量/重画/补旧表经严格间距与安全区约束及桌面/手机横屏 DOM 0 重叠验证）；补给村 `cultureRegion` 分流已接通（4 张补给村画全活跃）；`GRAPH_EVENT_CG_KEYS` **10 键**（新增 `story_g_53..56` 作 C2 插图卡，无 60）；S1 25 张 `shipcard_XX` 接入 Tab 舰队抽屉；I1 43 类道具图标接入单挑 HUD 装备行；D1 发现物官方图鉴方形油画卡（`#discovery-card`）接入真内核发现物说明文本框；E1 18 张结局尾声油画接入全屏 WebGL POM「終章油畫劇場」；并新增独立常驻 `ENDIPC.COM`（`tools/dos_re/tsr/endipc.asm` → `game/public/dos-tools/endipc.com`）补齐原版 `int 0x65` 邮箱，根治直启 `MAIN.EXE` 结局崩溃/卡死。
> - 下文保留作**原始作业手册与配方存档**（含全部提示词、参考图路径、后处理说明），供以后若要重画个别 key 或执行可选 N1 时参考；日常开发与验收请以本文件本节和根目录 **`AGENTS.md`** 的现行事实为准。

> **文件用途**：本文件是交给**拥有 Nano Banana 3（Gemini 图像生成）能力的外部执行 Agent** 的完整、自包含作业手册，也是给用户本人的「剩余还需要哪些 NB3 素材」总账本。所有需要花 NB3 配额的剩余素材、参考图、完整提示词、manifest 模板、后处理脚本与 M1 资产验收命令都已在本文件和配套目录内备齐。
>
> **编写/更新日期**：2026-12-24（基于对原版全部图形档案的离线反汇编交叉引用 + 实机逐块干净截图 + LS11 无损解码核实）。
>
> **前置完成事实（绝不要重做）**：上一批 **`C1`（27 张剧情 CG `story_ev_01..27`）与 `C2`（6 张公共事件 CG `story_g_57/58/59/61/63/64`）已全部完成 NB3 生图、后处理入库、M2 代码接线与真机回归**（`OIL_CATALOG` 已达 **100 键**，`public` 现有 **504 个 WebP、0 个 PNG**，全量 e2e **93/93** 与专项 `event_cg_live_test.py` **38/38** 已通过）。旧的 `PLAN_NB3_ART_GAPS.md` 和 `PLAN_NB3_REMAINING.md` 里提到的可选生图项**已全部汇总并升级收编到本 Plan**，不要再单独按旧文件里的 O1 16 船壳参考去画（见下文 S1 说明）。

---

## 0. 外部执行 Agent 一页速查（先看这里再动手）

1. **只需读/用这 4 个路径**（全部在 git 跟踪目录、非 `.gitignore`，不依赖 `out/` 临时文件）：
   - **本 Plan**：`PLAN_NB3_ALL_REMAINING.md`
   - **机器可读总目录（含每条完整 `prompt`）**：`tools/pixel_prep/nb3_all_refs/catalog.json`
   - **防误烧黑名单/不用 NB3 清单**：`tools/pixel_prep/nb3_all_refs/DO_NOT_GENERATE.md`
   - **配套后处理与验收脚本**：`tools/pixel_prep/process_nb3_all_remaining.py`（已通过 11+2 组离线沙箱自测：真实 Depth-Anything-V2 三通道、品红抠图四角与占比、方图拒裁护栏、覆盖保护、R1 自动备份、原子替换、public 零 PNG）
2. **manifest 模板已初始化好**（7 个批次各一个，初始 `items` 为 `{}`，位置与 `catalog.json` 每项 `manifest` 字段一致）：
   - `out/nb3_raw/g1_cg_gap/manifest.json`
   - `out/nb3_raw/e1_endings/manifest.json`
   - `out/nb3_raw/s1_ship_types/manifest.json`
   - `out/nb3_raw/c4_ports76/manifest.json`
   - `out/nb3_raw/d1_discoveries/manifest.json`
   - `out/nb3_raw/i1_item_icons/manifest.json`
   - `out/nb3_raw/r1_touchup/manifest.json`
   （若文件被清理，运行 `python3 tools/pixel_prep/process_nb3_all_remaining.py --init-manifests` 会补建空模板且**绝不覆盖非空 manifest**。）
3. **每条素材的工作循环**（按用户在回复里指定的批次范围执行；用户没指定批次时先向用户确认跑哪个档位，不要默认把 251 次全烧完）：
   - 从 `catalog.json` 的 `items` 里筛当前批次 `batch` 的条目；按 `prompt` 与参考图逐张**串行**调用 NB3：
     - **只有 1 张参考图 `refPng` 的批次**：G1、E1、S1、D1、I1、R1（N1 参考图用 `portraits/kao_<pid>.webp`）——传 `refPng` 一张图。
     - **有 2 张参考图的批次（仅 C4 城镇全景）**：**必须同时传 2 张图，且顺序固定为 IMAGE 1 = `refPng`（该港原版瓦片布局俯视图）、IMAGE 2 = `styleRefPng`（现有油画风格参考）**。`prompt` 正文里的 `IMAGE 1` / `IMAGE 2` 严格对应这个传图顺序，传反了会把油画风格画成俯视像素地图。
   - 原始 PNG 存到 `item.rawOutPng`（新目录 `out/nb3_raw/<batch>/...`，**不要覆盖** `out/nb3_raw/b0/b1/b2` 等历史母图，也不要覆盖 `tools/pixel_prep/nb3_all_refs/` 里的参考图）。**母版 PNG 只存不删、永不放进 `game/public/`**。
   - **每张出图后立即人工 `Read` 看图验收**（验收标准见第 2.2 节）；不合格当场重画该 key 并覆盖其 `rawOutPng`，合格后**立刻写入对应 `manifest.json` 的 `items["<key>"] = "<rawOutPng 绝对路径>"`**（断点保护，重跑不丢）。
   - **跑后处理与验收**（只允许跑这些脚本和离线检查，**外部生图 Agent 严禁修改 `game/` 任何 TS/JS/CSS/HTML 源码**）：
     ```bash
     cd /Volumes/XW2TB/Development/xiaowenz-sea2
     python3 tools/pixel_prep/process_nb3_all_remaining.py --batch <批次id> --dry-run
     python3 tools/pixel_prep/process_nb3_all_remaining.py --batch <批次id>            # 或加 --skip-existing 只补未入库项
     python3 tools/pixel_prep/process_nb3_all_remaining.py --verify --batch <批次id>  # 严格验收该批全部 key
     ```
   - 批次全部入库并 `--verify` 通过后，填写文末**第 9 节执行回执表**，并把结果如实汇报给用户（由后续代码 Agent 做代码接线与模拟器真机测试）。

---

## 1. 配额速算与推荐执行档位（给用户选）

| 档位 / 批次 | 批次 ID | 内容 | NB3 次数（成功出图口径，不含重画） | 产物类型与目录 | 代码接线成本与就绪度 |
|---|---|---|---:|---|---|
| **P0 最小补漏（强烈推荐先做）** | `g1_cg_gap` | `GRAPH.DAT` 中 **C2 漏掉的 4 张叙事/灾害 CG**（块 `53,54,55,56`） | **4** | POM 三件套 → `scenes/story_g_53..56_*.webp`（+12 WebP） | **极低**：`OIL_CATALOG` 加 4 项 + `GRAPH_EVENT_CG_KEYS` 加 4 行即可用现有插图卡显示 |
| **P1 结局插画** | `e1_endings` | `ENDGRP.DAT` 中 **18 个独立剧情结局主图块**的油画版 | **18** | POM 三件套 → `scenes/end_cg_*_*.webp`（+54 WebP） | 中：需先做**结局链路纯代码修复**（第 5.2 节给出完整方案）+ 结局画廊页 |
| **P1 25 船型独立大图**（升级取代旧 O1） | `s1_ship_types` | 25 种 `shipType`（`0..24`）各自独立的透明底油画船卡（**用 25 张原版专属船图作参考**，不再用 16 通用船壳凑合） | **25** | 品红抠图 RGBA → `portraits/shipcard_00..24.webp`（+25 WebP） | **极低**：`shipCardImageUrl` 已接好，填 `GENERATED_SHIP_CARD_TYPES` 即自动切换 |
| **P2 76 港专属全景** | `c4_ports76` | 其余 **76 座非 override 普通港**（含全部中文名核对、内陆港地貌校正）各画 1 张专属城市全景 | **76** | POM 三件套 → `towns/city_<slug>_*.webp`（+228 WebP） | 中：每港需量 12 门热点表填 `TOWN_HOTSPOTS_BY_BACKDROP` 后再开 override（硬护栏，见第 5.4 节） |
| **P2 发现物图鉴池** | `d1_discoveries` | KAO 小图池里的 **85 张发现物插画**（`s0..s84`，一张不少；100 个官方发现物共享这 85 张图） | **85** | 方形油画图鉴卡 → `discovery/discovery_00..84.webp`（640×640 RGB，+85 WebP） | 中低：按已给 `discoveryMapping` 100→85 映射表，在发现物报告/图鉴卡展示 |
| **P2 道具图标池** | `i1_item_icons` | KAO 小图池里的 **43 类道具图标**（`iconCat 0..42` → `s85..s127`，覆盖全部 93 个有效道具 ID） | **43** | 品红抠图 RGBA → `icons/item_icon_00..42.webp`（≤256px RGBA，+43 WebP） | 中低：道具记录字节 15 即 `iconCat`（纯读 DGROUP），配未来 `ListPicker` 列表直接显示 |
| **P3 可选微调重画** | `r1_touchup` | 现有 2 张城市油画的地域风格微调重画（`city_malacca` 减欧式红顶、`city_athens` 去现代条纹遮阳棚），**同名覆盖并备份旧文件** | **2（可选）** | 覆盖 `towns/city_malacca_*`、`city_athens_*`（WebP 数不变） | **0 代码改动**（同名 key 不变） |
| **P3 可选 NPC 表情差分** | `n1_npc_expr`（模板） | 指定 KAO 立绘 `portraitId` 的 4 情绪胸像差分（angry/determined/happy/shocked），**推荐每情绪 1 张品红底单图** | **每个选定 NPC 4 次**（默认不跑） | RGBA → `portraits/expr_<pid>_<emotion>.webp`（每个 NPC +4 WebP） | 低：用 `--n1-manifest` 后处理入库，接线把 `pid` 加入 `EXPR_PORTRAIT_IDS` |

**三档合计速查**（用户直接回复选哪档即可）：

- **只补最小缺口（G1）**：**4 次 NB3**。跑完后 `public` WebP 数 = `504 + 12` = **516**。
- **核心推荐档（P0 + P1 = G1 + E1 + S1）**：`4 + 18 + 25` = **47 次 NB3**。跑完后 `public` WebP 数 = `504 + 12 + 54 + 25` = **595**。
- **全量补齐档（P0 + P1 + P2 = G1 + E1 + S1 + C4 + D1 + I1）**：`47 + 76 + 85 + 43` = **251 次 NB3**。跑完后 `public` WebP 数 = `504 + 447` = **951**（此时若再跑 R1 两幅微调则仍是 **951**；每多做一个 NPC 的 N1 表情加 **+4** → **955、959…**）。
- 所有档位跑完入库后，**`game/public/` 下 PNG 数量必须仍然为 `0`**。

---

## 2. 铁律、生图纪律与看图验收标准

### 2.1 项目铁律（摘自 `AGENTS.md`，外部 Agent 必须原样遵守）

- `dos_game/` **只读**；严禁修改 `MAIN.EXE`、`game/public/dos-game/`、`game/public/emulators/`、`UW2TRACE.COM`、`hooks.json`。
- 生图阶段**严禁修改任何 `game/kernel/*` 或 `game/remaster/*` 源码**（接线属于后续代码 Agent 的任务，见第 5 节）。
- **绝不修改 `game/public/` 下的任何现有 WebP**（唯一例外：用户明确要求跑 `r1_touchup` 且脚本显式传了 `--allow-overwrite`，由脚本自动备份后原子覆盖同名文件）。
- 若要运行任何含模拟器的校验脚本，必须**严格串行**（同一时间只跑一个 DOSBox 实例），端口只用 **4188/4189/4190** 等空闲端口，**绝不用 5173 或 5199**，也不要碰 4173/4175 上正在跑的 preview。实际上外部生图 Agent **完全不需要启动模拟器**（参考图已全部提前备好）。
- 除非用户明确要求，**绝不执行 `git commit` / `git push`**。

### 2.2 NB3 调用纪律与看图验收标准

- **严格 1 并发串行**：一次只调一张 NB3，等出图、落盘、更新 manifest 后再调下一张。
- **限流/错误处理**：遇 HTTP **429 立即 0 重试停机**，保住已落盘的 `manifest.json` 与 `out/nb3_raw/<batch>/` PNG，汇报给用户或等稍后从未完成 key 继续；遇 HTTP **503 最多等 15 秒重试 1 次**，仍失败则记入断点并暂停该批次。
- **提示词与参考图**：直接使用 `catalog.json` 每项现成的 `prompt`（不要自行删改里面的安全区、比例、禁文字与品红底规则）。C4 一定按 `IMAGE 1 = refPng`、`IMAGE 2 = styleRefPng` 顺序传双图。
- **每张人工看图验收（不合格不写入 manifest）**：
  1. **题材保真**：船型看桅杆数/帆形/船体轮廓与参考图一致（不要把关船/铁甲船全画成同一种西班牙大帆船）；发现物看物种/地貌/建筑与参考图及官方中文名一致；道具看器物种类一致；人物插画看构图、人数与服装年代感。
  2. **画风与年代**：16 世纪文艺复兴油画笔触与明暗（POM 三件套图尤其要求油画质感），不是日系动漫、赛璐璐线稿、3D 渲染塑料感或像素画；无现代建筑/霓虹/眼镜/现代舰船（`铁甲船`/`大型輪船` 的历史蒸汽/铁甲形态除外）。
  3. **干净度**：**无任何文字/字母/汉字/数字/签名/水印/LOGO/画框黑边**。POM 图检查人物脸部与主体在上下居中安全区（未来 `_color.webp` 会按 16:9 居中裁切，边缘 8% 内容会被裁掉）；脚本对 `w/h < 1.5` 的过方图会拒绝处理，出图时就要横版 16:9。
  4. **品红底 alpha 批次（S1/I1/N1）**：背景必须是均匀纯 `#FF00FF`，四角纯净无杂物；物体四边留 ≥6%（船卡）/ ≥8%（道具）空白不贴画布边；道具本身避免亮粉色/纯品红（脚本会检查四角透明度与主体占比在 3%～92% 之间，背景不对或物体裁边都会拒收）。

---

## 3. 原版全部图形档案盘点结论（为什么只剩这些，逐一有据）

下表是本次对 `dos_game/Uncharted.Waters.2/sea2/` **全部文件**逐一排查的结果。结论：原版叙事 CG 只漏了 `GRAPH.DAT` 的 **4 块（`53..56`）**；结局插画在独立的 `ENDGRP.DAT` 里（18 个主图块）；此外新挖出两个此前从未列过、但原版确实在用的美术池——**KAO 小图里的 85 张发现物插画与 43 类道具图标**，以及 **25 张船型各自的专属原图（可给 S1 船卡当准确参考）**。

| 原版档案 | 格式与真实结构（已核实） | 反汇编 / 像素证据 | 当前状态 | 还需 NB3 吗 |
|---|---|---|---|---|
| `EVENT0..6.DAT` | 7 个纯图形块档案，共 **32 块** `192×144`（MD5 去重 **27 张**） | 大端 u32 偏移表；`story_read_graphic`（`2E09:3DF1`）读取 | **C1 27/27 已完成**并接线 | **不用** |
| `GRAPH.DAT` 块 `57,58,59,61,63,64` | 6 张公共事件/危机 CG（`240×160` / `272×176`） | 上一批 C2 捕获与看图确认 | **C2 6/6 已完成**并接线 | **不用** |
| **`GRAPH.DAT` 块 `53,54,55,56`** | **4 块 `192×128` 叙事 CG**（水手举拳欢呼、落日海船水手、怒涛海难落水、火灾烈焰） | 本次实机干净双帧稳定截图核实（`/tmp` 原图已归档进 `_raw_captures`） | **完全漏掉**（C2 只选了 240×160/272×176 尺寸组，漏了这组 192×128） | **要：G1（4 张）** |
| `GRAPH.DAT` 块 `28..52`（25 块） | **25 种船型各自的 `128×96` 船图** | `8050` 函数反汇编 `shl ax,3; lea bx,[bx+0x1c]; ... call draw_graphic` → 块号 = **`28 + shipType`** | 原版船图本身已核全；重制船卡目前只有 16 种通用船壳 | **作 S1 参考（25 张船卡）** |
| `GRAPH.DAT` 块 `6..21`（16 块） | 16 张 `136×112` 设施 NPC 职业人物小插画 | `0000:8EE9 lea bx,[si+6]` 按设施槽画 | 重制设施顶菜单已用 **12 张全屏 NB3 室内油画**覆盖 | **不用**（不缺失；如做侧栏头像可复用 `kao_*`） |
| `GRAPH.DAT` 块 `0,1,4,5,22,23,24,26,62` 与 `GRAPH2` 块 `0` | 羊皮卷框、4×4 空图标框、窗口黑/蓝底框、窄栏框、字条位图 | 干净截图核实为 UI 框/位图条 | 重制由黄铜 CSS 面板绘制 | **不用** |
| `GRAPH.DAT` 块 `2,3,25` 与 `GRAPH2` 块 `1` | 海图/世界地图底图与花纹外框（`2,3` 走 `5A91` 特殊 EMS 加载器） | `0x5A91` 硬编码块偏移 `0x1A67`(块2)/`0x68B3`(块3) | 海上主画面由 `seaRenaissanceRenderer` 实时油画海图渲染 | **不用** |
| `GRAPH.DAT` 块 `60` | `208×112` **KOEI LOGO** | 干净截图核实红橙 KOEI 标 | 黑名单已拦 | **绝不（黑名单）** |
| **`ENDGRP.DAT` 18 个主图块**（`0..7,10,11,15,16,23,30,37,38,45,46`） | 结局剧情主插画（`224×160`～`640×300`，港湾、酒馆、红发女、海难、六人群像、书桌古书、床上休憩、红发女写信、富翁、伏案、两女子、异域夫妇） | `ENDGRP` 59 块全部实机稳定截图 + 块间相关性分析（剔除差分重复与局部小贴片） | **重制完全没有结局油画** | **要：E1（18 张）** |
| `ENDGRP.DAT` 其余 41 块 | 眼睛眨动/烛火小贴片（37 块含灯火辉光 `8,9`）、`Fin`（`53`）、日文人名表（`54,55`）、花纹框（`56`）、KOEI LOGO（`57`）、版权字（`58`） | 原图逐块目视确认 | 文字/LOGO/局部补丁，不适合也不宜用 NB3 仿画 | **不用**（LOGO 块 57 拉黑） |
| **`KAO.LZW` 前 128 块（1920B）** | 128 张 `64×80` 角色立绘 | `extract_preview.py` LS11 解码核实 | **128 张 `kao_*.webp` 已完成** | **不用** |
| **`KAO.LZW` 中 128 块之 `s0..s84`（85 张 `48×48`）** | **发现物图鉴插画池**（动物/植物/民族/奇观遗迹，如熊猫、渡渡鸟、企鹅、金字塔、吴哥窟、水晶骷髅、太阳石等） | `0x7D4C` 内 `in_BX + 0x80` 后调 `752B` 读 KAO 块；发现物报告 `2E09:6710` 传 `COLONY` 记录图号字节 | 100 个官方发现物（`COLONY.DAT` 100×177B）共用这 85 张图；**重制无油画版图鉴卡** | **要：D1（85 张）** |
| **`KAO.LZW` 中 128 块之 `s85..s127`（43 张 `48×48`）** | **道具图标池（43 类）**（11 类刀剑、4 类甲、4 类航海仪、怀表、望远镜、猫、药瓶、许可证书、地图、斗篷、首饰、皇冠、宝箱等） | 道具绘制调用点反汇编（`body 0x293B9`）原文：`mov bl,[si+0xf]; sub bh,bh; add bx,0x55; lcall 0x7d4c` → **`KAO` 块 `128 + 85 + iconCat`**；实测 93 个有效道具 `iconCat` 恰好覆盖 `0..42` 全集 | 原版有图标；重制 DOS 文字列表/未来道具 UI 未用油画图标 | **要：I1（43 张）** |
| `KAO.LZW` 尾部 173,376B（`292514` 起） | **7 页 × 24,768B（`0x60C0`）角色五官表情部件叠加层**（嘴/眼等像素部件） | `0x7C95` 偏移计算 `0x476A2 + 页号*0x60C0`（`0x476A2 = 292514` 精确衔接前段末尾），`7BB5` 分块读入并 `OR` 合成到立绘上 | 属立绘内部像素部件碎片；整脸表情扩展走 N1 | **不用**（碎片不单独画） |
| `IAP1..6.LZW`（各 35 块）与 `IAE1.LZW`（35 块） | 单挑人物逐帧像素动作精灵（`IAP<heroIndex+1>`、`IAE1`） | 单挑初始化 `0FEA:2772` 加载（拼接 `C:IAP*.LZW` 文件名、存句柄到 `DG[0x9D5A/0x9D5C]`） | 重制已由 **16 张 NB3 单挑油画精灵 + `duel_deck` 背景**替代 | **不用** |
| `OPGRAPH.LZW`（14 块，属 `OPEN.EXE`） | 片头船动画图形（LS10 流） | `OPEN.EXE` 引用 `C:OPGRAPH.LZW`；`KOUKAI2.COM` 链先跑 `OPEN.EXE` | 重制 autoexec **刻意跳过 `OPEN.EXE`**，玩家路径不出现片头 | **不用** |
| `TRANSIT.DAT`（22,080B） | 48×48（`0x480`B）纹章/旗类图标与小标签图标（`type*0x480+0x1980`、`AX*0x2D0+0x4B00`） | `0FEA:C303`、`1FD9:B389`、`0000:9396` 读取与 `0x03D2` 小块绘制 | 纯 UI 小纹章，不是叙事插画 | **不用**（CSS/SVG 画即可） |
| `CHAR.LZW` / `PORTCHIP.LZW` / `MONSTER.DAT` / `SNR*.DAT` | 点阵字库 / 瓦片芯片 / 40 条 5B 海上事件坐标数据 / 剧本字节码 | 文件头与读取偏移反汇编核实 | 非插画资源 | **不用** |
| 其余 76 座普通港全景 | 原版瓦片城镇（`portmaps.bin` 96×96） | `TOWN_CITY_OVERRIDES` 仅 24 港有专属全景，剩 **76 港**共享区域变体池 | 想做到 100 座普通港 100% 专属油画需逐港画全景 | **要（全量加料）：C4（76 张）** |
| 现有城市画 `city_malacca`、`city_athens` | 已完成全景里的两处小风格瑕疵 | 目视复核（马来港略偏欧式红顶、雅典右下有现代蓝白条纹遮阳棚） | 可选微调重画 | **可选：R1（2 张同名替换）** |

---

## 4. 各批次完整素材清单（与 `catalog.json` 100% 一致）

> 下面所有表格由构建脚本从 `tools/pixel_prep/nb3_all_refs/catalog.json` 直接生成核对。每条的**完整英文 `prompt` 都在 `catalog.json` 里，直接取用即可**。`rawOutPng` 命名规则统一为 `out/nb3_raw/<批次id>/<key>.png`（`catalog.json` 已写明精确绝对/相对路径）。

### 4.1 批次 G1（`g1_cg_gap`，P0 必修补漏，4 张）—— C2 漏掉的叙事 CG

- 参考图：`GRAPH.DAT` 块原图干净实机截图（192×128），存于 `tools/pixel_prep/nb3_all_refs/g1_cg_gap/`。
- 后处理产物：`game/public/assets/renaissance/scenes/<key>_{color,depth,normal}.webp`（POM 三件套：1280×720 q84 彩色 + 640×360 q90 深度 + 640×360 q85 法线）。
- manifest：`out/nb3_raw/g1_cg_gap/manifest.json`。

| key | 源块 | 中文主题 | mode | 参考图 `refPng` | 后处理产物 |
|---|---|---|---|---|---|
| `story_g_53` | `GRAPH.DAT` 块 `53` | 水手举拳欢呼庆功 | `interior` | `tools/pixel_prep/nb3_all_refs/g1_cg_gap/story_g_53.png` | `scenes/story_g_53_{color,depth,normal}.webp` |
| `story_g_54` | `GRAPH.DAT` 块 `54` | 金色落日海面上的帆船与水手 | `title` | `tools/pixel_prep/nb3_all_refs/g1_cg_gap/story_g_54.png` | `scenes/story_g_54_{color,depth,normal}.webp` |
| `story_g_55` | `GRAPH.DAT` 块 `55` | 怒涛冰山海难落水水手 | `title` | `tools/pixel_prep/nb3_all_refs/g1_cg_gap/story_g_55.png` | `scenes/story_g_55_{color,depth,normal}.webp` |
| `story_g_56` | `GRAPH.DAT` 块 `56` | 熊熊大火中的船员 | `interior` | `tools/pixel_prep/nb3_all_refs/g1_cg_gap/story_g_56.png` | `scenes/story_g_56_{color,depth,normal}.webp` |

### 4.2 批次 E1（`e1_endings`，P1 推荐，18 张）—— 结局剧情油画 CG

- 参考图：`ENDGRP.DAT` 18 个独立主图块的实机双帧稳定干净截图（全部通过双帧像素一致性门禁），存于 `tools/pixel_prep/nb3_all_refs/e1_endings/`。
- **已刻意剔除**：灯火辉光局部贴片（`ENDGRP` `8,9`）、眼睛眨动/烛火帧、像素 `Fin`、日文 Staff Roll 像素字、装饰边框、KOEI LOGO 与版权像素字。重制结局页里 Staff Roll / 版权行 / `Fin` 全部用 HTML 排版文字与字体实现（见第 5.2 节）。
- 后处理产物：`game/public/assets/renaissance/scenes/<key>_{color,depth,normal}.webp`。注意部分结局参考图原始背景为聚光黑底，这是原版舞台式构图特色——油画里保留柔和暗色室内背景即可，但要填成连续自然的油画暗背景（prompt 已写明去掉参考图黑孔杂点）。
- manifest：`out/nb3_raw/e1_endings/manifest.json`。

| key | 源块 | 中文主题 | mode | 参考图 `refPng` | 后处理产物 |
|---|---|---|---|---|---|
| `end_cg_00` | `ENDGRP.DAT` 块 `0` | 海港启航与归航 | `title` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_00.png` | `scenes/end_cg_00_{color,depth,normal}.webp` |
| `end_cg_01` | `ENDGRP.DAT` 块 `1` | 酒馆庆功碰杯 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_01.png` | `scenes/end_cg_01_{color,depth,normal}.webp` |
| `end_cg_02` | `ENDGRP.DAT` 块 `2` | 吧台后的红发女店主与侍者 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_02.png` | `scenes/end_cg_02_{color,depth,normal}.webp` |
| `end_cg_03` | `ENDGRP.DAT` 块 `3` | 狂风巨浪中的双帆船 | `title` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_03.png` | `scenes/end_cg_03_{color,depth,normal}.webp` |
| `end_cg_04` | `ENDGRP.DAT` 块 `4` | 雷电夜海风暴孤舟 | `title` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_04.png` | `scenes/end_cg_04_{color,depth,normal}.webp` |
| `end_cg_05` | `ENDGRP.DAT` 块 `5` | 六人航海伙伴群像 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_05.png` | `scenes/end_cg_05_{color,depth,normal}.webp` |
| `end_cg_06` | `ENDGRP.DAT` 块 `6` | 航海日志书桌与地球仪文具 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_06.png` | `scenes/end_cg_06_{color,depth,normal}.webp` |
| `end_cg_07` | `ENDGRP.DAT` 块 `7` | 摊开的航海古书特写 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_07.png` | `scenes/end_cg_07_{color,depth,normal}.webp` |
| `end_cg_10` | `ENDGRP.DAT` 块 `10` | 床上静卧沉思的男子 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_10.png` | `scenes/end_cg_10_{color,depth,normal}.webp` |
| `end_cg_11` | `ENDGRP.DAT` 块 `11` | 床榻休憩的男子（近景姿态变体） | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_11.png` | `scenes/end_cg_11_{color,depth,normal}.webp` |
| `end_cg_15` | `ENDGRP.DAT` 块 `15` | 烛光下执笔沉思的红发女子 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_15.png` | `scenes/end_cg_15_{color,depth,normal}.webp` |
| `end_cg_16` | `ENDGRP.DAT` 块 `16` | 烛光下书写信件的侧影 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_16.png` | `scenes/end_cg_16_{color,depth,normal}.webp` |
| `end_cg_23` | `ENDGRP.DAT` 块 `23` | 枕手开怀大笑的船长 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_23.png` | `scenes/end_cg_23_{color,depth,normal}.webp` |
| `end_cg_30` | `ENDGRP.DAT` 块 `30` | 伏案熟睡的男子与油灯 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_30.png` | `scenes/end_cg_30_{color,depth,normal}.webp` |
| `end_cg_37` | `ENDGRP.DAT` 块 `37` | 绿头巾女子与黑发同伴 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_37.png` | `scenes/end_cg_37_{color,depth,normal}.webp` |
| `end_cg_38` | `ENDGRP.DAT` 块 `38` | 两女子室内相伴（交谈变体） | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_38.png` | `scenes/end_cg_38_{color,depth,normal}.webp` |
| `end_cg_45` | `ENDGRP.DAT` 块 `45` | 异域贵族夫妇举杯 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_45.png` | `scenes/end_cg_45_{color,depth,normal}.webp` |
| `end_cg_46` | `ENDGRP.DAT` 块 `46` | 异域贵族夫妇相依 | `interior` | `tools/pixel_prep/nb3_all_refs/e1_endings/end_cg_46.png` | `scenes/end_cg_46_{color,depth,normal}.webp` |

### 4.3 批次 S1（`s1_ship_types`，P1 推荐，25 张）—— 25 种船型独立透明油画船卡（升级取代旧 O1）

- **为什么升级替代旧 O1**：旧 `shipcards_optional_catalog.json` 用现有 16 张通用船壳 `ship_*.webp` 当参考，多个不同 `shipType` 共用同一张参考图（例如铁甲船、中式帆船等会失真成普通西式帆船）。本次反汇编 `8050`（`lea bx,[bx+0x1c]`）证实原版在 `GRAPH.DAT` 块 `28+shipType` 存有 **25 张各不相同的真实船图**，已逐张导出（3× 最近邻放大到 `384×288` 保证 NB3 视觉编码器看清像素帆装）作为本批参考图。
- 每条 prompt 已写明：**严格保留参考船图的船体轮廓、桅杆数/间距、帆装排布、船色与船头朝向（不镜像），忽略原参考图的水波背景，只画船本身并放纯 `#FF00FF` 品红底**。
- 后处理产物：`game/public/assets/renaissance/portraits/<key>.webp`（RGBA 透明 WebP，最大边 512px，`quality=88, alpha_quality=95`）。key 命名与现有 `shipCardImageUrl` **完全一致**，代码已预埋支持。
- manifest：`out/nb3_raw/s1_ship_types/manifest.json`。

| key | shipType | 官方中文船名 | 原版参考块 | 参考图 `refPng` | 后处理产物 |
|---|---|---|---|---|---|
| `shipcard_00` | `0` | 輕木帆船 | `GRAPH.DAT` `28` (`28+0`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_00.png` | `portraits/shipcard_00.webp`（≤512px RGBA） |
| `shipcard_01` | `1` | 單桅帆船 | `GRAPH.DAT` `29` (`28+1`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_01.png` | `portraits/shipcard_01.webp`（≤512px RGBA） |
| `shipcard_02` | `2` | 單桅三角帆船 | `GRAPH.DAT` `30` (`28+2`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_02.png` | `portraits/shipcard_02.webp`（≤512px RGBA） |
| `shipcard_03` | `3` | 多桅帆船 | `GRAPH.DAT` `31` (`28+3`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_03.png` | `portraits/shipcard_03.webp`（≤512px RGBA） |
| `shipcard_04` | `4` | 三角帆船 | `GRAPH.DAT` `32` (`28+4`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_04.png` | `portraits/shipcard_04.webp`（≤512px RGBA） |
| `shipcard_05` | `5` | 多桅三角帆船 | `GRAPH.DAT` `33` (`28+5`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_05.png` | `portraits/shipcard_05.webp`（≤512px RGBA） |
| `shipcard_06` | `6` | 多桅橫帆船 | `GRAPH.DAT` `34` (`28+6`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_06.png` | `portraits/shipcard_06.webp`（≤512px RGBA） |
| `shipcard_07` | `7` | 多桅小型帆船 | `GRAPH.DAT` `35` (`28+7`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_07.png` | `portraits/shipcard_07.webp`（≤512px RGBA） |
| `shipcard_08` | `8` | 中型帆船 | `GRAPH.DAT` `36` (`28+8`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_08.png` | `portraits/shipcard_08.webp`（≤512px RGBA） |
| `shipcard_09` | `9` | 武裝帆船 | `GRAPH.DAT` `37` (`28+9`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_09.png` | `portraits/shipcard_09.webp`（≤512px RGBA） |
| `shipcard_10` | `10` | 西班牙大帆船 | `GRAPH.DAT` `38` (`28+10`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_10.png` | `portraits/shipcard_10.webp`（≤512px RGBA） |
| `shipcard_11` | `11` | 三桅帆船 | `GRAPH.DAT` `39` (`28+11`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_11.png` | `portraits/shipcard_11.webp`（≤512px RGBA） |
| `shipcard_12` | `12` | 輕型帆船 | `GRAPH.DAT` `40` (`28+12`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_12.png` | `portraits/shipcard_12.webp`（≤512px RGBA） |
| `shipcard_13` | `13` | 單桅快船 | `GRAPH.DAT` `41` (`28+13`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_13.png` | `portraits/shipcard_13.webp`（≤512px RGBA） |
| `shipcard_14` | `14` | 武裝快船 | `GRAPH.DAT` `42` (`28+14`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_14.png` | `portraits/shipcard_14.webp`（≤512px RGBA） |
| `shipcard_15` | `15` | 三桅大型帆船 | `GRAPH.DAT` `43` (`28+15`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_15.png` | `portraits/shipcard_15.webp`（≤512px RGBA） |
| `shipcard_16` | `16` | 大型輪船 | `GRAPH.DAT` `44` (`28+16`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_16.png` | `portraits/shipcard_16.webp`（≤512px RGBA） |
| `shipcard_17` | `17` | 中國式帆船 | `GRAPH.DAT` `45` (`28+17`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_17.png` | `portraits/shipcard_17.webp`（≤512px RGBA） |
| `shipcard_18` | `18` | 輕型三角帆船 | `GRAPH.DAT` `46` (`28+18`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_18.png` | `portraits/shipcard_18.webp`（≤512px RGBA） |
| `shipcard_19` | `19` | 佛蘭德帆船 | `GRAPH.DAT` `47` (`28+19`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_19.png` | `portraits/shipcard_19.webp`（≤512px RGBA） |
| `shipcard_20` | `20` | 威尼斯炮艦 | `GRAPH.DAT` `48` (`28+20`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_20.png` | `portraits/shipcard_20.webp`（≤512px RGBA） |
| `shipcard_21` | `21` | 混合式快船 | `GRAPH.DAT` `49` (`28+21`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_21.png` | `portraits/shipcard_21.webp`（≤512px RGBA） |
| `shipcard_22` | `22` | 鐵甲船 | `GRAPH.DAT` `50` (`28+22`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_22.png` | `portraits/shipcard_22.webp`（≤512px RGBA） |
| `shipcard_23` | `23` | 安宅船 | `GRAPH.DAT` `51` (`28+23`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_23.png` | `portraits/shipcard_23.webp`（≤512px RGBA） |
| `shipcard_24` | `24` | 關船 | `GRAPH.DAT` `52` (`28+24`) | `tools/pixel_prep/nb3_all_refs/s1_ship_types/shipcard_24.png` | `portraits/shipcard_24.webp`（≤512px RGBA） |

### 4.4 批次 C4（`c4_ports76`，P2 全量可选，76 张）—— 其余 76 座普通港专属全景油画

- 已用**运行时 DGROUP `port_name_record`（`DG+0x5F54`，22B 步长）**逐一核对官方中文港名，并从 `TOWN_CITY_OVERRIDES`（24 港）取差集得到精确 **76 个港号**。旧文档里个别猜测港名（如把 11 当罗马）已纠正（11 实为 `錫拉庫扎`、12 实为 `帕爾巴` 等，以本表与 `catalog.json` 为准）。
- **每港双参考图**（调用 NB3 时务必按此顺序传图）：
  - **IMAGE 1 = `refPng`**：`tools/pixel_prep/nb3_all_refs/c4_ports76/layout_pXX.png` —— 用原版 `PORTMAP.LZW` + `PORTCHIP.LZW` + `CHIP_NO.DAT` 离线渲染的**该港真实 96×96 瓦片地图俯视图**（海岸/河道/栈桥/主要建筑位置一目了然）。
  - **IMAGE 2 = `styleRefPng`**：同文化区一张现有油画城市画（960×540 PNG），锁定统一的 **35° 斜鸟瞰视角与暖金油画风格**。
- **内陆港特别处理**：`帕爾巴` 等海港画海港，而表中标「**内陆河/谷港**」的 `尼古西亞(21)`、`廷巴克圖(64)`、`開羅(75)`、`麥加(77)`、`長安(97)` 的 prompt 已明确禁止画成海洋大海湾（画尼罗河帆船/沙漠绿洲河道/山谷商队等对应景观，与原版布局图河道一致）。`廷巴克圖` 原版布局图下方确有一条河与栈桥，因此写为沙漠河谷港而非海岸港。
- 下表「参考布局图」与「风格图」列文件名均位于 `tools/pixel_prep/nb3_all_refs/c4_ports76/`（`catalog.json` 内为完整相对路径）。完整 prompt 已在 `catalog.json` 每项 `prompt` 字段内。
- 后处理产物：`game/public/assets/renaissance/towns/<key>_{color,depth,normal}.webp`（`mode='town'`）。
- manifest：`out/nb3_raw/c4_ports76/manifest.json`。

| key | portIndex | 官方中文港名 | areaByte | 类型 | IMAGE 1 布局图（在 `c4_ports76/` 下） | IMAGE 2 风格图（在 `c4_ports76/` 下） |
|---|---:|---|---:|---|---|---|
| `city_algiers` | `4` | 阿爾及耳 | `3` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p04.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_tunis` | `5` | 突尼斯 | `3` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p05.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_valencia` | `6` | 瓦倫西亞 | `0` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p06.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_lisbon.png` |
| `city_pisa` | `9` | 比薩 | `2` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p09.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_venice.png` |
| `city_syracuse` | `11` | 錫拉庫扎 | `2` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p11.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_venice.png` |
| `city_palma` | `12` | 帕爾巴 | `2` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p12.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_venice.png` |
| `city_ragusa` | `14` | 拉古扎 | `2` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p14.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_venice.png` |
| `city_candia` | `15` | 干地亞 | `2` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p15.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_venice.png` |
| `city_salonica` | `17` | 薩羅尼加 | `4` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p17.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_jaffa` | `19` | 雅法 | `4` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p19.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_beirut` | `20` | 貝魯特 | `4` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p20.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_nicosia` | `21` | 尼古西亞 | `2` | 内陆河/谷港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p21.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_venice.png` |
| `city_tripoli` | `22` | 的黎波里 | `3` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p22.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_kaffa` | `23` | 卡法 | `4` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p23.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_tana` | `24` | 特納 | `4` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p24.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_trebizond` | `25` | 特拉比松 | `4` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p25.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_ceuta` | `26` | 休達 | `3` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p26.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_istanbul.png` |
| `city_bordeaux` | `27` | 波爾多 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p27.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_nantes` | `28` | 南特 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p28.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_bristol` | `30` | 布里斯托爾 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p30.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_dublin` | `31` | 都柏林 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p31.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_copenhagen` | `34` | 哥本哈根 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p34.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_oslo` | `36` | 奧斯陸 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p36.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_stockholm` | `37` | 斯德哥爾摩 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p37.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_lubeck` | `38` | 盧卑克 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p38.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_gdansk` | `39` | 格但斯克 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p39.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_riga` | `40` | 里加 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p40.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_bergen` | `41` | 卑爾根 | `1` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p41.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_london.png` |
| `city_caracas` | `42` | 加拉卡斯 | `7` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p42.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_cartagena` | `43` | 喀他基那 | `7` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p43.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_margarita` | `45` | 馬加里塔 | `7` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p45.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_panama` | `46` | 巴拿馬城 | `6` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p46.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_portobelo` | `47` | 波魯特內羅 | `6` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p47.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_veracruz` | `49` | 委拉克路斯 | `6` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p49.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_jamaica` | `50` | 牙買加 | `6` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p50.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_guatemala` | `51` | 瓜地馬拉 | `6` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p51.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_pernambuco` | `52` | 伯南布哥 | `7` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p52.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_rio` | `53` | 里約熱內盧 | `7` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p53.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_maracaibo` | `54` | 馬拉開波 | `7` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p54.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_santiago` | `55` | 聖地亞哥 | `6` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p55.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_cayenne` | `56` | 開雲 | `7` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p56.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_havana.png` |
| `city_madera` | `57` | 馬德拉韋 | `5` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p57.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_2_africa.png` |
| `city_santacruz` | `58` | 聖克魯斯 | `5` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p58.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_2_africa.png` |
| `city_sanjorge` | `59` | 聖約魯吉 | `5` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p59.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_2_africa.png` |
| `city_bissau` | `60` | 畢紹 | `5` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p60.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_2_africa.png` |
| `city_luanda` | `61` | 羅安達 | `5` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p61.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_2_africa.png` |
| `city_arguim` | `62` | 阿爾金島 | `5` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p62.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_2_africa.png` |
| `city_bathurst` | `63` | 巴得斯特 | `5` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p63.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_2_africa.png` |
| `city_timbuktu` | `64` | 廷巴克圖 | `5` | 内陆河/谷港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p64.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_2_africa.png` |
| `city_abidjan` | `65` | 阿必尚 | `5` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p65.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_2_africa.png` |
| `city_sofala` | `66` | 索法拉 | `8` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p66.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_malindi` | `67` | 馬林迪 | `8` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p67.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_mogadishu` | `68` | 摩加迪休 | `8` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p68.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_mombasa` | `69` | 蒙巴薩 | `8` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p69.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_mozambique` | `70` | 莫三比克 | `8` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p70.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_quelimane` | `71` | 刻里馬納 | `8` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p71.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_bandar_abbas` | `73` | 根布龍 | `9` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p73.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_massawa` | `74` | 馬沙華 | `9` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p74.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_cairo` | `75` | 開羅 | `9` | 内陆河/谷港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p75.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_mecca` | `77` | 麥加 | `9` | 内陆河/谷港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p77.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_qatar` | `78` | 卡塔爾 | `9` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p78.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_siraf` | `79` | 設拉福 | `9` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p79.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_muscat` | `80` | 馬斯開特 | `9` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p80.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_aden.png` |
| `city_diu` | `81` | 迪普 | `10` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p81.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_kochi.png` |
| `city_ceylon` | `83` | 錫蘭 | `10` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p83.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_kochi.png` |
| `city_ambon` | `84` | 安波那 | `11` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p84.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_4_seasia.png` |
| `city_ternate` | `87` | 德那第 | `11` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p87.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_4_seasia.png` |
| `city_banda` | `88` | 班達 | `11` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p88.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_4_seasia.png` |
| `city_deli` | `89` | 德利 | `11` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p89.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_4_seasia.png` |
| `city_pasai` | `90` | 帕塞 | `11` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p90.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_4_seasia.png` |
| `city_sunda` | `91` | 巽他 | `11` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p91.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_4_seasia.png` |
| `city_calicut` | `92` | 科澤科德 | `10` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p92.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_kochi.png` |
| `city_bangka` | `93` | 邦加 | `11` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p93.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_region_4_seasia.png` |
| `city_hanoi` | `96` | 河內 | `12` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p96.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_quanzhou.png` |
| `city_changan` | `97` | 長安 | `12` | 内陆河/谷港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p97.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_quanzhou.png` |
| `city_sakai` | `98` | 界 | `12` | 海港 | `tools/pixel_prep/nb3_all_refs/c4_ports76/layout_p98.png` | `tools/pixel_prep/nb3_all_refs/c4_ports76/style_city_quanzhou.png` |

### 4.5 批次 D1（`d1_discoveries`，P2 全量可选，85 张）—— 发现物图鉴方形油画卡

- **只需画 85 张、不用画 100 张**：原版 `COLONY.DAT` 有 100 条发现物，但共享同一组 **85 张 KAO 小图（编号 `s = 0..84`）**（如多个石碑共享图、多种土著人物共享图、湖泊共享图）。本批按唯一图号 `s` 各画 1 张，`discoveryMapping.items`（在 `catalog.json`）已给出 **100 个发现物 `discIndex` → `discovery_XX` 资源 key** 的完整映射，接线时 100 个发现物全部直接命中。
- 参考图：从 `KAO.LZW` LS11 块 `128+s` 离线无损解码 48×48 像素后，用**最近邻 4× 放大成 192×192 PNG**（无插值糊化，像素边缘分明，方便 NB3 识别物种/器物结构），存于 `tools/pixel_prep/nb3_all_refs/d1_discoveries/`。
- 后处理产物：`game/public/assets/renaissance/discovery/<key>.webp`（**1:1 方形 640×640 RGB WebP q85**，不抠图，油画场景铺满方画幅）。`s12` 未被静态表直接引用，作为图鉴池备用插画一并补齐使 85 图池完整。
- manifest：`out/nb3_raw/d1_discoveries/manifest.json`。

| key | 小图号 `s` | KAO LS11 块号（`128+s`） | 对应官方发现物（中文名与 discIndex） | 参考图 `refPng` |
|---|---:|---:|---|---|
| `discovery_00` | `0` | `128` | 恐鳥（discIndex 86） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s00.png` |
| `discovery_01` | `1` | `129` | 渡渡鳥（discIndex 19） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s01.png` |
| `discovery_02` | `2` | `130` | 候鴿（discIndex 37） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s02.png` |
| `discovery_03` | `3` | `131` | 北美野牛（discIndex 70） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s03.png` |
| `discovery_04` | `4` | `132` | 熊貓（discIndex 36） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s04.png` |
| `discovery_05` | `5` | `133` | 科摩多島巨蜥（discIndex 74） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s05.png` |
| `discovery_06` | `6` | `134` | 吪荖（discIndex 12） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s06.png` |
| `discovery_07` | `7` | `135` | 考拉（discIndex 79） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s07.png` |
| `discovery_08` | `8` | `136` | 海牛（discIndex 89） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s08.png` |
| `discovery_09` | `9` | `137` | 萊昂企鵝、格陵蘭海鳥（discIndex 58, 87） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s09.png` |
| `discovery_10` | `10` | `138` | 無翼鳥（discIndex 80） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s10.png` |
| `discovery_11` | `11` | `139` | 鼻行獺（discIndex 95） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s11.png` |
| `discovery_12` | `12` | `140` | （`COLONY` 100 条静态表未直接引用，作为图鉴池备用插画一并画出） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s12.png` |
| `discovery_13` | `13` | `141` | 霍屯督人（discIndex 17） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s13.png` |
| `discovery_14` | `14` | `142` | 印第安人（discIndex 38） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s14.png` |
| `discovery_15` | `15` | `143` | 努瓦人、都根人、馬察意人、矮黑人、矮人、阿波吉尼人、拉德羅納人（discIndex 6, 10, 11, 14, 25, 75, 93） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s15.png` |
| `discovery_16` | `16` | `144` | 亞馬遜女族人（discIndex 52） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s16.png` |
| `discovery_17` | `17` | `145` | 劍齒虎（discIndex 92） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s17.png` |
| `discovery_18` | `18` | `146` | 剝鬼（discIndex 32） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s18.png` |
| `discovery_19` | `19` | `147` | 大樹懵（discIndex 56） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s19.png` |
| `discovery_20` | `20` | `148` | 蛇頸龍（discIndex 13） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s20.png` |
| `discovery_21` | `21` | `149` | 王蓮（discIndex 45） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s21.png` |
| `discovery_22` | `22` | `150` | 豬籠草（discIndex 83） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s22.png` |
| `discovery_23` | `23` | `151` | 紙莎草紙（discIndex 21） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s23.png` |
| `discovery_24` | `24` | `152` | 冬蟬夏草（discIndex 30） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s24.png` |
| `discovery_25` | `25` | `153` | 巨石雕（discIndex 97） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s25.png` |
| `discovery_26` | `26` | `154` | 金字塔（discIndex 2） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s26.png` |
| `discovery_27` | `27` | `155` | 瓦田索神壇遺跡（discIndex 61） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s27.png` |
| `discovery_28` | `28` | `156` | 吳哥窟（discIndex 28） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s28.png` |
| `discovery_29` | `29` | `157` | 釋加牟尼佛像、石頭像（discIndex 26, 67） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s29.png` |
| `discovery_30` | `30` | `158` | 梯拉可拓神像、火山岩大佛（discIndex 62, 82） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s30.png` |
| `discovery_31` | `31` | `159` | 羅塞塔石（discIndex 1） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s31.png` |
| `discovery_32` | `32` | `160` | 迪歐哥石碑、迪亞士石碑（discIndex 9, 16） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s32.png` |
| `discovery_33` | `33` | `161` | 努比亞金字塔（discIndex 4） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s33.png` |
| `discovery_34` | `34` | `162` | 翡翠面具（discIndex 39） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s34.png` |
| `discovery_35` | `35` | `163` | 水晶人頭（discIndex 66） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s35.png` |
| `discovery_36` | `36` | `164` | 太陽石（discIndex 68） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s36.png` |
| `discovery_37` | `37` | `165` | 葦草筏（discIndex 49） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s37.png` |
| `discovery_38` | `38` | `166` | 怪獺泥像（discIndex 55） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s38.png` |
| `discovery_39` | `39` | `167` | 馬爾尼克壁畫（discIndex 64） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s39.png` |
| `discovery_40` | `40` | `168` | 維多利亞湖（discIndex 8） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s40.png` |
| `discovery_41` | `41` | `169` | 瓜達維達湖、的的喀喀湖（discIndex 40, 60） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s41.png` |
| `discovery_42` | `42` | `170` | 德西塞大瀑布、尼亞加拉大瀑布（discIndex 5, 44） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s42.png` |
| `discovery_43` | `43` | `171` | 變色岩（discIndex 77） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s43.png` |
| `discovery_44` | `44` | `172` | 猛瑪象（discIndex 91） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s44.png` |
| `discovery_45` | `45` | `173` | 禽龍（discIndex 7） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s45.png` |
| `discovery_46` | `46` | `174` | 眼鏡王蛇（discIndex 24） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s46.png` |
| `discovery_47` | `47` | `175` | 森喤、網紋蟆蛇（discIndex 46, 73） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s47.png` |
| `discovery_48` | `48` | `176` | 樹蛇（discIndex 84） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s48.png` |
| `discovery_49` | `49` | `177` | 變色龍（discIndex 20） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s49.png` |
| `discovery_50` | `50` | `178` | 毒蜥（discIndex 69） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s50.png` |
| `discovery_51` | `51` | `179` | 髭龜（discIndex 48） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s51.png` |
| `discovery_52` | `52` | `180` | 吸血蝙蝠（discIndex 59） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s52.png` |
| `discovery_53` | `53` | `181` | 狼蛛（discIndex 51） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s53.png` |
| `discovery_54` | `54` | `182` | 塔斯馬尼魔鬼（discIndex 78） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s54.png` |
| `discovery_55` | `55` | `183` | 萬里長城（discIndex 34） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s55.png` |
| `discovery_56` | `56` | `184` | 乾陵（discIndex 33） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s56.png` |
| `discovery_57` | `57` | `185` | 斯通亨奇列石（discIndex 0） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s57.png` |
| `discovery_58` | `58` | `186` | 伊洛哥特人（discIndex 85） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s58.png` |
| `discovery_59` | `59` | `187` | 虎斑寶貝（discIndex 94） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s59.png` |
| `discovery_60` | `60` | `188` | 亞馬遜河大潮（discIndex 47） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s60.png` |
| `discovery_61` | `61` | `189` | 燃水（discIndex 22） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s61.png` |
| `discovery_62` | `62` | `190` | 波波儒手抄本、大航海時代、大航海時代Ⅱ（discIndex 65, 98, 99） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s62.png` |
| `discovery_63` | `63` | `191` | 巨型石球（discIndex 63） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s63.png` |
| `discovery_64` | `64` | `192` | 捕蠅草（discIndex 43） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s64.png` |
| `discovery_65` | `65` | `193` | 加拉帕戈斯象龜（discIndex 96） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s65.png` |
| `discovery_66` | `66` | `194` | 土撥鼠（discIndex 71） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s66.png` |
| `discovery_67` | `67` | `195` | 刺镼（discIndex 35） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s67.png` |
| `discovery_68` | `68` | `196` | 金蛙（discIndex 53） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s68.png` |
| `discovery_69` | `69` | `197` | 摺鰓蜥（discIndex 76） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s69.png` |
| `discovery_70` | `70` | `198` | 食蟻獺（discIndex 57） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s70.png` |
| `discovery_71` | `71` | `199` | 人面獺（discIndex 18） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s71.png` |
| `discovery_72` | `72` | `200` | 大鱷魚（discIndex 3） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s72.png` |
| `discovery_73` | `73` | `201` | 極光（discIndex 88） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s73.png` |
| `discovery_74` | `74` | `202` | 摩亨約達羅、登呂遺跡（discIndex 23, 31） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s74.png` |
| `discovery_75` | `75` | `203` | 波拉布德佛殿（discIndex 72） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s75.png` |
| `discovery_76` | `76` | `204` | 愛斯基摩人（discIndex 90） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s76.png` |
| `discovery_77` | `77` | `205` | 叢林人（discIndex 15） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s77.png` |
| `discovery_78` | `78` | `206` | 仙人掌（discIndex 41） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s78.png` |
| `discovery_79` | `79` | `207` | 顛茄（discIndex 50） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s79.png` |
| `discovery_80` | `80` | `208` | 極樂鳥（discIndex 81） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s80.png` |
| `discovery_81` | `81` | `209` | 巨嘴鳥（discIndex 54） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s81.png` |
| `discovery_82` | `82` | `210` | 犀鳥（discIndex 27） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s82.png` |
| `discovery_83` | `83` | `211` | 迦陵頻伽（discIndex 29） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s83.png` |
| `discovery_84` | `84` | `212` | 鬣蜥（discIndex 42） | `tools/pixel_prep/nb3_all_refs/d1_discoveries/kao_s84.png` |

### 4.6 批次 I1（`i1_item_icons`，P2 全量可选，43 张）—— 43 类道具油画图标

- **43 张覆盖全部道具的原理**：道具记录（运行时 `DGROUP[0x8248 + itemId*20]`，20B 步长）的**第 15 字节就是图标类别号 `iconCat`**；反汇编 `body@0x293B9` 铁证 `mov bl,[si+0xf]; add bx,0x55; lcall 7D4C` 把它映射到 `KAO` 小图 `s = 85 + iconCat`。实测全部 100 个槽位的 `iconCat` 集合恰好是 **`0..42` 连续 43 个整数**，对应 `s85..s127` 共 43 张原版图（刀剑、盔甲、仪器、猫、药瓶、证书、地图、斗篷、首饰、皇冠、宝箱等）。因此画 **43 张**即可让所有道具都有对应图标，无需画 93 张重复图。
- 参考图：`KAO.LZW` 对应块无损解码后 4× 最近邻放大至 192×192 PNG，存于 `tools/pixel_prep/nb3_all_refs/i1_item_icons/`。
- 后处理产物：`game/public/assets/renaissance/icons/<key>.webp`（**RGBA 透明 WebP，最大边 256px**）。下表文件名均位于 `tools/pixel_prep/nb3_all_refs/i1_item_icons/`。
- manifest：`out/nb3_raw/i1_item_icons/manifest.json`。

| key | iconCat | KAO 小图号 `s` | 图标内容（代表道具与 itemIds） | 参考图 `refPng`（在 `i1_item_icons/` 下） |
|---|---:|---:|---|---|
| `item_icon_00` | `0` | `85` | 匕首、空白、贖罪狀、免罪符、（itemIds: `0, 28, 46, 47, 48, 49, 79, 99`，共 8 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_00.png` |
| `item_icon_01` | `1` | `86` | 短劍（itemIds: `1`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_01.png` |
| `item_icon_02` | `2` | `87` | 長劍、長柄劍、神劍（itemIds: `2, 13, 74`，共 3 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_02.png` |
| `item_icon_03` | `3` | `88` | 刺劍、重劍、長刺劍（itemIds: `3, 4, 5`，共 3 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_03.png` |
| `item_icon_04` | `4` | `89` | 蛇形劍、聖騎士劍、破壟神寶劍（itemIds: `12, 76, 96`，共 3 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_04.png` |
| `item_icon_05` | `5` | `90` | 短佩劍、佩劍（itemIds: `6, 15`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_05.png` |
| `item_icon_06` | `6` | `91` | 土耳其彎刀、魔刀（itemIds: `7, 77`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_06.png` |
| `item_icon_07` | `7` | `92` | 日本刀、村正妖刀（itemIds: `8, 73`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_07.png` |
| `item_icon_08` | `8` | `93` | 短彎刀（itemIds: `9`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_08.png` |
| `item_icon_09` | `9` | `94` | 闊劍、雙刃寬刀（itemIds: `10, 14`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_09.png` |
| `item_icon_10` | `10` | `95` | 青龍偃月刀、白虎半月刀（itemIds: `11, 26`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_10.png` |
| `item_icon_11` | `11` | `96` | 硬盔（itemIds: `16`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_11.png` |
| `item_icon_12` | `12` | `97` | 鎊子甲（itemIds: `17`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_12.png` |
| `item_icon_13` | `13` | `98` | 短甲、艾羅爾寶甲（itemIds: `18, 78`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_13.png` |
| `item_icon_14` | `14` | `99` | 連環甲、聖騎士甲（itemIds: `19, 75`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_14.png` |
| `item_icon_15` | `15` | `100` | 四分儀（itemIds: `20`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_15.png` |
| `item_icon_16` | `16` | `101` | 六分儀（itemIds: `21`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_16.png` |
| `item_icon_17` | `17` | `102` | 經緯儀（itemIds: `22`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_17.png` |
| `item_icon_18` | `18` | `103` | 懶錶（itemIds: `23`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_18.png` |
| `item_icon_19` | `19` | `104` | 望遠鏡（itemIds: `24, 27`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_19.png` |
| `item_icon_20` | `20` | `105` | 貓（itemIds: `25`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_20.png` |
| `item_icon_21` | `21` | `106` | 老鼠藥（itemIds: `41`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_21.png` |
| `item_icon_22` | `22` | `107` | 聖香油、106、班達第、查克（itemIds: `42, 45, 70, 71, 72`，共 5 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_22.png` |
| `item_icon_23` | `23` | `108` | 強血蕖（itemIds: `43`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_23.png` |
| `item_icon_24` | `24` | `109` | 私掠許可書(P)、私掠許可書（itemIds: `29, 30, 31, 32, 33, 34`，共 6 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_24.png` |
| `item_icon_25` | `25` | `110` | 免稅証(P)、免稅証(S)、（itemIds: `35, 36, 37, 38, 39, 40`，共 6 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_25.png` |
| `item_icon_26` | `26` | `111` | 假面地圖、祭壇地圖、雕像地圖（itemIds: `80, 81, 82, 83, 84, 85, 86, 87, 88, 89`，共 10 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_26.png` |
| `item_icon_27` | `27` | `112` | 貂皮大氅、天鵝絨大氅（itemIds: `54, 58`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_27.png` |
| `item_icon_28` | `28` | `113` | 珍珠手鐲、金手鐲（itemIds: `60, 65`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_28.png` |
| `item_icon_29` | `29` | `114` | 藍寶石戒指、紅寶石戒指（itemIds: `66, 69`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_29.png` |
| `item_icon_30` | `30` | `115` | 王冠、鑽石王冠、寶冠（itemIds: `44, 59, 64`，共 3 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_30.png` |
| `item_icon_31` | `31` | `116` | 翡翠百寶箱、孔雀石小箱、翡翠（itemIds: `63, 67, 91`，共 3 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_31.png` |
| `item_icon_32` | `32` | `117` | 真絲披肩（itemIds: `50`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_32.png` |
| `item_icon_33` | `33` | `118` | 華服（itemIds: `51`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_33.png` |
| `item_icon_34` | `34` | `119` | 銀梳（itemIds: `53`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_34.png` |
| `item_icon_35` | `35` | `120` | 珠冠（itemIds: `55`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_35.png` |
| `item_icon_36` | `36` | `121` | 鳳羽團扇（itemIds: `56`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_36.png` |
| `item_icon_37` | `37` | `122` | 絲帶（itemIds: `57`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_37.png` |
| `item_icon_38` | `38` | `123` | 純銀頭飾（itemIds: `52`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_38.png` |
| `item_icon_39` | `39` | `124` | 紅寶石髮簪、聖人寶杖（itemIds: `61, 98`，共 2 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_39.png` |
| `item_icon_40` | `40` | `125` | 銀燭臺（itemIds: `62`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_40.png` |
| `item_icon_41` | `41` | `126` | 白銀胸花（itemIds: `68`，共 1 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_41.png` |
| `item_icon_42` | `42` | `127` | 純金假面、古神雕像、黑曜石石（itemIds: `90, 92, 93, 94, 95, 97`，共 6 项） | `tools/pixel_prep/nb3_all_refs/i1_item_icons/item_icon_42.png` |

### 4.7 批次 R1（`r1_touchup`，P3 可选微调，2 张）—— 同名替换现有小瑕疵全景

- 默认**不跑**；用户点名要修 `city_malacca` / `city_athens` 时才跑。
- **同名覆盖**现有 `towns/` POM 三件套（`OIL_CATALOG` key 不变 → **0 代码改动**；若该图在 `TOWN_HOTSPOTS_BY_BACKDROP` 有专属热点表，重画后构图可能略变，后续代码 Agent 宜顺手复核热点是否仍落在建筑上）。
- 后处理命令**必须显式加 `--allow-overwrite`**；脚本在覆盖前会自动把旧的 3 个 WebP 备份到 `out/nb3_masters/r1_backup/<key>_<时间戳>/` 再原子替换。
- manifest：`out/nb3_raw/r1_touchup/manifest.json`。

| key | 覆盖产物 | 参考图 `refPng` | 修正方向 |
|---|---|---|---|
| `city_malacca` | `towns/city_malacca_{...}.webp`（覆盖现有） | `tools/pixel_prep/nb3_all_refs/r1_touchup/city_malacca_ref.png` | 修正提示：见 `catalog.json` 该项 `prompt` |
| `city_athens` | `towns/city_athens_{...}.webp`（覆盖现有） | `tools/pixel_prep/nb3_all_refs/r1_touchup/city_athens_ref.png` | 修正提示：见 `catalog.json` 该项 `prompt` |

### 4.8 可选批次 N1（`n1_npc_expr`，P3 可选 NPC 表情差分，默认不执行）

- **现状**：只有 6 位主角（`portraitId` 0..5）有 24 张表情差分 `expr_00..05_{angry,determined,happy,shocked}.webp`；其余 `kao_06..kao_127` 只有固定立绘。原版 `KAO.LZW` 尾部是用像素五官部件叠加做表情，重制不拼像素部件。
- **什么时候才跑**：用户明确说「给某几个重要 NPC 加表情差分」时，先由用户或代码 Agent 确定目标 **`portraitId`（KAO 立绘块号 `0..127`，对应文件 `portraits/kao_<pid>.webp`，注意不是 `char_record` 的 `charId`！务必用 `draw_portrait` 事件里的 `portraitId` 或对照 `kao` 立绘图核对）**。
- **推荐单图模式（每 NPC 4 次 NB3，直接复用已测管线，不冒 2×2 切图串格风险）**：
  - 对每个目标 `pid` 生成 4 张独立胸像：`angry`（愤怒皱眉）、`determined`（坚毅果决）、`happy`（温暖微笑）、`shocked`（惊讶睁大眼张嘴）。
  - 每张参考图用 `game/public/assets/renaissance/portraits/kao_<pid>.webp`（已存在立绘）；提示词模板（把 `{EMOTION_DESC}` 替换为对应情绪英文描述）：
    > Redraw the character in the reference portrait as a single chest-up bust illustration in classical 16th-century Renaissance oil painting style, preserving exact face identity, hairstyle, facial hair, skin tone, hat and clothing. Facial expression: **{EMOTION_DESC}**. Head and shoulders centered and fully inside frame with at least 8 percent plain margin on all four sides. Background: flat uniform pure #FF00FF magenta only, no scenery, no shadow on background, no gradient. NO text, NO watermark, NO border, NO frame.
  - 文件名存为 `out/nb3_raw/n1_npc_expr/expr_<pid>_<emotion>.png`，并写入一个 `n1_manifest.json`（格式 `{"items": {"expr_12_angry": "<绝对路径>", ...}}`）。
  - **后处理命令已内置**（复用已验证的品红抠图，最大边 320px，输出 `portraits/expr_<pid>_<emotion>.webp`，键名/文件名与现有 24 张 `expr` 完全一致）：
    ```bash
    python3 tools/pixel_prep/process_nb3_all_remaining.py --n1-manifest out/nb3_raw/n1_npc_expr/manifest.json
    ```
    （若 `--n1-manifest` 指向的 JSON 就是 `{"items": {...}}` 即可；`process_nb3_all_remaining.py` 也支持 `--dry-run` 联用——例如先加 `--dry-run` 检查再正式跑。）

---

## 5. 后处理、M1 资产验收与后续代码接线规格

### 5.1 后处理与 M1 验收命令（外部生图 Agent 必跑）

后处理脚本 `tools/pixel_prep/process_nb3_all_remaining.py` 已经离线沙箱自测通过（包含真实 Depth-Anything-V2 本地模型离线跑通）。它的关键保护：
- **中间 PNG 只写到 `out/nb3_masters/all_remaining/work_png/`**，绝不写进 `game/public/`（连暂存都没有）；产物 WebP 在目标目录内先写隐藏临时 `.webp` 验证通过后再 `os.replace` 原子替换，失败不留半成品。
- **POM 方图拒裁护栏**：输入图宽高比 `w/h < 1.5` 会直接报错拒收（防止把方图上下砍掉 43% 导致切头）；正常横版按整数比 16:9 居中裁切生成 `_color` 1280×720、`_depth` 640×360、`_normal` 640×360。
- **默认不覆盖已存在成品**：普通批次如果目标 WebP 已存在会报错拒绝（防误覆盖上一批成果）；只需补未入库项时加 `--skip-existing`。唯一允许覆盖的是 R1 `pom_overwrite` 且必须显式传 `--allow-overwrite`（自动备份旧 3 个 WebP）。
- 默认行为：只处理所选批次 manifest `items` 里**已填写**的 key（增量友好）；如果要求该批一个不能少地全部处理，加 `--require-all`。

逐批执行模板（把 `<B>` 换成批次 ID，如 `g1_cg_gap`）：

```bash
cd /Volumes/XW2TB/Development/xiaowenz-sea2

# 1) 若 manifest 被删过可补空模板（已有非空 manifest 绝不覆盖）
python3 tools/pixel_prep/process_nb3_all_remaining.py --init-manifests

# 2) 先 dry-run 检查该批已写入 manifest 的 PNG 是否存在、尺寸比例是否合规（不碰 public）
python3 tools/pixel_prep/process_nb3_all_remaining.py --batch <B> --dry-run

# 3) 正式后处理入库（只处理 manifest 里已有的项；要强制整批齐全加 --require-all）
python3 tools/pixel_prep/process_nb3_all_remaining.py --batch <B>
# 增量补跑建议加 --skip-existing，只处理还没入库或损坏的项：
python3 tools/pixel_prep/process_nb3_all_remaining.py --batch <B> --skip-existing

# 4) M1 严格资产验收：要求该批 catalog 全部条目三件套/精灵/卡全部存在且规格合规，public 下 0 个 PNG
python3 tools/pixel_prep/process_nb3_all_remaining.py --verify --batch <B>

# 若只生成了该批一部分，先用 --verify-existing 检查已入库文件无坏档（允许缺未生成项）：
python3 tools/pixel_prep/process_nb3_all_remaining.py --verify-existing --batch <B>
```

**全量一次验收（P0+P1+P2 全画完后的总对账）**：

```bash
python3 tools/pixel_prep/process_nb3_all_remaining.py --verify --batch g1_cg_gap,e1_endings,s1_ship_types,c4_ports76,d1_discoveries,i1_item_icons
python3 tools/dos_re/selftest.py   # 离线静态护栏，确认外部 Agent 没有误改代码/白名单
```

WebP 数量对账（`--verify` 报告与 `find game/public/assets/renaissance -name "*.webp" | wc -l` 核对）：
- 只跑 G1：总数 **516**（新增目录/文件：4×3 = 12 个新 WebP）。
- 跑 P0+P1：总数 **595**（新增 91 个 WebP）。
- 跑 P0+P1+P2：总数 **951**（新增 447 个 WebP：12 + 54 + 25 + 228 + 85 + 43）。R1 覆盖不增减；N1 每 1 个 NPC 加 4。
- 所有情况下 `find game/public/assets/renaissance -name "*.png" | wc -l` 必须输出 **0**。

### 5.2 后续代码接线说明（给代码 Agent 做；外部生图 Agent 严禁改代码）

> 铁律不变：所有接线只读状态/发真实按键；新增内存写入仍为 0（除既有 `writeTownPositionBlock` 8 字节白名单）。接线前先 `selftest.py`，再 `cd game && npm run build`（含 `tsc --noEmit`），模拟器回归一律严格串行。

#### A. G1 接线（最省事，10 行内生效）

1. `game/remaster/assets.ts` 在 `OIL_CATALOG` 加 4 项（`basePath: '../assets/renaissance/scenes/story_g_53'` 等，`mode` 取 `catalog.json` 对应 `mode`：53 `interior`、54 `title`、55 `title`、56 `interior`）。
2. 在 `GRAPH_EVENT_CG_KEYS` 里增加 `53: 'story_g_53', 54: 'story_g_54', 55: 'story_g_55', 56: 'story_g_56'`（保留原有 `57,58,59,61,63,64`，**永不加 60**）。
3. `model.ts` 现有逻辑对 `GRAPH_EVENT_CG_KEYS` 查表自动生效，`#inline-cg-card` 自动在文字框 `boxWaiting` 时显示这 4 张新油画插图卡，无需改 `model`/`uiOverlay`。
4. **测试同步提醒**：`tools/dos_re/event_cg_live_test.py` 的 Node 单测里有一条断言写死了 `GRAPH map has exact 6 blocks`（当前 6 块）——接线后把该断言的预期键数更新为 `6 + 4 = 10`（并补测新 4 键映射正确、块 60 仍排除），**严禁删除或放宽其它护栏**。跑 `event_cg_live_test.py`（专属 4190）与 `remaster_e2e_test.py --skip-build` 确认 0 回归。

#### B. S1 接线（已预埋 helper，填数组即自动生效）

1. 确认 `portraits/shipcard_00..24.webp` 全部通过 `--verify` 存在；`assets.ts` 中 `GENERATED_SHIP_CARD_TYPES` 填实际存在的船型序号（全部入库则填 `Array.from({length: 25}, (_, i) => i)` 或显式 `[0,1,...,24]`）。`shipCardImageUrl` 已经优先返回 `portraits/shipcard_XX.webp`。
2. 若还想在造船厂舰船卡、港口舰队列表卡显示这些大图，在那些 UI 组件里复用 `shipCardImageUrl(s.shipType)` 即可（注意先完成第 5.2.G 条的纯代码列表组件，不用 `iconCat` 的船壳）。

#### C. E1 接线与「结局链路断裂」纯代码前置修复（重要发现，0 NB3）

本次反汇编顺带查明：**当前重制版在正常通关或特定 `game_over` 分支下根本走不到原版 `END.EXE` 结局画面**（不是缺图问题，是启动链问题）：

- **原版真实启动器链（776B `KOUKAI2.COM` 反汇编核实）**：常驻壳依次 `EXEC` 运行 `FMDRV.COM` → `OPEN.EXE` → `MAIN.EXE`，并用 DOS `int 21h AH=4Dh` 取 `MAIN.EXE` 的**退出码 `AL`**：若 DOS 执行出错 `AH != 0`、或 `AL == 0`、或 `AL == 2` → 直接退出回 DOS；**否则（如 `AL == 1`）拉起 `END.EXE`**。同时 `KOUKAI2.COM` 挂钩了 **`int 0x65` 作为 9 个 16-bit 字槽位的 IPC 邮箱**（通过 `int 21h AH=25h AL=65h` 安装）。
- **`MAIN.EXE` 退出行为（`game_over` `0FEA:77AF` 反汇编核实）**：在 `in_AX & 0xF0 == 0` 分支执行 **4 次 `swi(0x65)`**（把缓冲指针与加密值 `((CONCAT11(1, heroIndex) << 7 | rankLow4) ^ 0x1565)` 等传给 `int 0x65` 邮箱；其中 `in_AX == 0xF` 为通关类结局），随后调用 `sub_0000_3531(1)` 以**退出码 1** 经 `int 21h AH=4Ch` 退出。普通「結束遊戲」走 `in_AX = 0x80` 分支以退出码 **0** 退出。
- **当前重制版的断链后果**：重制 autoexec 为 `UW2TRACE.COM / FMDRV.COM / MAIN.EXE`，**跳过了 `KOUKAI2.COM`**：
  1. **`int 0x65` 向量未安装 `KOUKAI2.COM` 的邮箱处理程序**，`game_over` 执行 `swi(0x65)` 会跳入未初始化/错误的向量地址（存在死机/异常风险）；
  2. `MAIN.EXE` 退出到 DOS 后没有任何程序拉起 `END.EXE`，autoexec 结束，玩家只能看到 DOS 提示符/黑屏回退；
  3. 即便手动跑 `END.EXE`，它是**独立 EXE**，不会命中只打进 `MAIN.EXE` 运行代码里的 `int D1` 钩子（且 `END.EXE` 字符串里引用的是 `A:ENDGRP.DAT`、`A:END_PUT.DAT` 软驱 A: 路径）。
- **推荐纯代码修复路线（不改 `MAIN.EXE` 一个字节、不改规则、不依赖 `END.EXE` 像素画面）**：
  1. **写一个极小的常驻 TSR `ENDIPC.COM`**（或扩展自有 TSR 构建目录，编译放 `game/public/dos-tools/`，由重制 autoexec 在 `MAIN.EXE` 之前加载：`UW2TRACE.COM` → `ENDIPC.COM` → `FMDRV.COM` → `MAIN.EXE`）：
     - 挂钩 **`int 0x65`**，按 `KOUKAI2.COM` 的 9 字邮箱语义提供读写存储（精确对照 `KOUKAI2.COM` 中 `int 0x65` handler 的 AH 分支实现兼容读写，保证 `MAIN.EXE` 的 4 次 `swi(0x65)` 安全落地不崩溃，并把收到的参数保存在 TSR 数据段固定位置）。
     - 在 TSR 数据段暴露一个约定结构（魔数 + `MAIN.EXE` 是否已退出标志 + 退出码 + 邮箱参数副本），重制端启动时通过已知的 TSR PSP/常驻段地址一次定位后纯只读轮询（`<0xA0000` 常规内存直读，不 `_dumpMemory`）。
  2. **结局触发**：优先用 TSR 挂 `int 21h` 仅记录 `AH=4Ch` 退出事件与 `AL` 到邮箱扩展槽（若不想钩 `int 21h`，也可让 `ENDIPC.COM` 驻留并在重制端检测 `MAIN.EXE` 栈/场景异常终止结合退出码记录——推荐 TSR 安全链式钩 `int 21h` 在 `AH=4Ch` 进入原 DOS 前记录参数到 TSR 内部缓冲，重制端直接读 TSR 缓冲即可，**不需要任何 `.COM` 死循环哨兵程序**）。
  3. **重制结局油画剧场页（全屏油画覆盖，替代 `END.EXE` 像素画面）**：
     - 当检测到 `MAIN.EXE` 退出码 `AL == 1`（或非 0/2 结局退出码）且捕获到邮箱参数后，重制层进入 `ending_show` 状态：**WebGL 全屏 POM 油画页播放 E1 的 18 张油画**（按主题分组/脚本解析结局序号选片），底部黄铜对话栏显示结局文本、配乐沿用 FM（或 Web Audio 简单音量调节）。
     - **Staff Roll 与版权与结尾**用 HTML 字体排版：白字衬线花体 `Fin`、HTML 字幕滚动演职员表、底部 `©1993 KOEI CO.,LTD. / MADE IN JAPAN` HTML 小字——**完全不用像素块 53/54/55/58，也不用 KOEI LOGO 块 57**。
     - 结尾给玩家明确按钮（如「返回标题畫面（重新載入遊戲）」「讀取存檔」），通过真实页面重载/读档账本恢复可玩状态，绝不把玩家留在 DOS `C:\>` 提示符。
     - 同时建议把普通退出（退出码 0 到 DOS）也纳入防呆：若 `MAIN.EXE` 退出且未进入 `ending_show`，自动重启模拟器回标题或弹出「已結束遊戲，點此返回標題」油画按钮（避免玩家面对 DOS 黑底白字提示符）。
  4. **接线前的结局类型精确映射**：E1 的 18 个块对应的具体结局分支码需要代码 Agent 通过静态分析 `END.EXE`（对 `int 0x65` 的读取处与 `ENDGRP` 块号装载表）或 `END_PUT.DAT` 的排布记录确认；`catalog.json` 与上表已给出每块的精确主题描述供归组（航海归港/庆功：`0,1,5`；风暴海难：`3,4`；爱情/家书/陪伴：`2,15,16,37,38,45,46`；安逸/退休：`23`；著述/工作：`6,7,10,11,30`）。即使某一冷门结局码暂未细分映射，也应默认兜底播「六人群像 `end_cg_05` / 海港 `end_cg_00` + 结局字幕」保证优雅落地，绝不死屏。

#### D. C4 接线（每港四步，量热点是硬前置）

对 `catalog.json` 中已通过 `--verify` 的某个 C4 `key`（对应 `meta.portIndex`）：
1. `assets.ts` `OIL_CATALOG` 注册：`<key>: { basePath: '../assets/renaissance/towns/<key>', mode: 'town' }`。
2. **先量热点**：用本地 PIL 在该图 `_color.webp` 叠 10% 网格线存 `/tmp` 后 `Read` 人工读坐标，在 `uiOverlay.ts` `TOWN_HOTSPOTS_BY_BACKDROP` 为该 `key` 新增 **0..11 共 12 个门**（市集/酒館/造船廠/港灣碼頭/旅店/皇宮/事務所/民宅/銀行/商店/教會/占卜師）的 `(leftPct, topPct)`：
   - 任意两门欧氏距离 **≥6%**（百分制坐标）；
   - 面板安全区：`topPct < 63 → leftPct ≤ 80`（避开右侧导览栏），`topPct > 56 → leftPct ≥ 23`（避开左下小地图）；
   - 每个点尽量落在画中对应建筑屋顶中心附近。
3. **未填好热点表前，严禁把该 `portIndex` 加进 `TOWN_CITY_OVERRIDES`**（因为查不到表会回退 `DEFAULT_TOWN_HOTSPOTS` 里斯本热点，图钉错位！）；填好热点表后再在 `TOWN_CITY_OVERRIDES` 加 `<portIndex>: '<key>'`。
4. 真机验证图钉 DOM 与右侧导览栏/小地图包围盒 0 重叠、门功能点选瞬移仍按真实门格走（小地图与瞬移逻辑本来就独立于背景坐标，不受影响）。

#### E. I1 道具图标与 D1 发现物图卡接线（纯读取 DGROUP + 显示）

- **道具图标（I1）**：在 `model` 读取道具列表或装备槽位时，按 `itemId` 直读 **`DGROUP[0x8248 + itemId*20 + 15]`** 得到 `iconCat`（0..42，与内核自己使用的字节完全一致），映射资源路径 `../assets/renaissance/icons/item_icon_${String(iconCat).padStart(2, '0')}.webp`。该地址与类别号已由 `body@0x293B9` 内核绘制代码反汇编确认，100% 不猜。适用于未来的 `ListPicker` 道具列表（商店購買/賣出、`隨身物`）、决斗装备栏卡。
- **发现物图卡（D1）**：`catalog.json` 的 `discoveryMapping.items` 已给出全部 **100 条 `discIndex`（0..99）→ `assetKey`（`discovery_XX`）→ `../assets/renaissance/discovery/<assetKey>.webp`** 的精确对照表。原版 `2E09:6710` 显示第 `DGROUP[0x8246]` 号发现物（`mov al, [0x8246]` 已反汇编核实）。后续代码 Agent 可在「發現物報告/圖鑑」场景（目前走 `info_menu` DOS 回退或特定文字框）把当前发现物 `discIndex` 对应油画方卡作为插图卡挂在对话框旁（复用 `#inline-cg-card` 布局思路，但 `<img>` 指向 `discovery/<key>.webp`），或做成完整油画图鉴弹窗；文字标题与描述继续使用原版 `COLONY.DAT` 解码出的官方中文文案（`discoveryMapping.items` 里也已附带 `nameZh` 与 `descZh` 原文，可直接作为排版兜底参考）。

### 5.3 接线完成后的测试要求（代码 Agent 串行执行，全部含模拟器脚本一次只跑一个）

```bash
cd /Volumes/XW2TB/Development/xiaowenz-sea2
python3 tools/dos_re/selftest.py
cd game && npm run build && cd ..
python3 tools/dos_re/build_test.py --skip-build > /tmp/m_all_build.log 2>&1
python3 tools/dos_re/event_cg_live_test.py > /tmp/m_all_cg.log 2>&1
python3 tools/dos_re/remaster_e2e_test.py --skip-build > /tmp/m_all_e2e.log 2>&1
```

所有测试日志重定向到文件再 `tail`（禁止管道 `head`）；每次启动模拟器前确认上一只已退出且端口已释放。涉及测试内存写入/临时桩必须登记在报告 `injected` 字段并在 `finally` 恢复原字节校验。

---

## 6. 给外部生图 Agent 的推荐派活提示（用户直接复制给外部 Agent 即可）

> 用户想省事的话，可直接复制下面这段派给有 NB3 的 Agent（括号里换成你想跑的档位）：

```text
请按项目根目录 PLAN_NB3_ALL_REMAINING.md 执行 Nano Banana 3 素材生成。
本次执行范围：<例如：只跑 G1（g1_cg_gap） / 跑核心档 G1+E1+S1 / 跑全量档 G1+E1+S1+C4+D1+I1 / 跑指定批次 ...>。
严格遵守：
1) 逐张串行调 NB3，禁止并发；遇 429 立即 0 重试停机保 manifest，遇 503 最多等 15s 重试 1 次。
2) 从 tools/pixel_prep/nb3_all_refs/catalog.json 读取每条的 prompt、refPng（C4 还要按顺序传 styleRefPng 作 IMAGE 2）、rawOutPng 和 manifest。
3) 每张出图后必须人工 Read 看图验收（题材保真、油画风、无文字/水印/黑边、alpha 批纯 #FF00FF 底且不贴边），不合格当场只重画该 key；合格才写入对应 manifest 的 items[key]=绝对路径。
4) 原始 PNG 只写进 out/nb3_raw/<batch>/，绝不覆盖 tools/pixel_prep/nb3_all_refs/ 里的参考图，绝不往 game/public 写 PNG。
5) 每完成一批（或整批累计到一定量），按 Plan §5.1 跑 process_nb3_all_remaining.py 后处理入库，并用 --verify 严格验收（未画齐的批次用 --verify-existing）。
6) 严禁修改 game/ 下任何 TS/JS/CSS/HTML 代码，严禁 git commit/push，不需要启动模拟器。
完成后填写 Plan §9 执行回执表并把各批通过数和 public WebP/PNG 计数如实汇报给我。
```

---

## 7. 防误烧清单（速览；完整版见 `tools/pixel_prep/nb3_all_refs/DO_NOT_GENERATE.md`）

- **绝不重画已有成品**：C1 27 张 `story_ev_*`、C2 6 张 `story_g_57/58/59/61/63/64`、128 张 `kao_*.webp`、6 主角 24 张 `expr_*`、46 张已有城镇全景（除非用户点名跑 R1 指定的 2 张同名替换）、21 张现有室内/场景 POM、16 张单挑姿势精灵、36 个海精灵。
- **绝不画像素字/LOGO/局部碎片**：KOEI LOGO（`GRAPH` 60 / `ENDGRP` 57）、`©1993` 版权像素字（`ENDGRP` 58）、日文 Staff Roll 像素人名（`ENDGRP` 54,55）、`Fin` 字（`ENDGRP` 53）、`ENDGRP` 眼睛/烛火/灯火小动画贴片（37 块）、`GRAPH` 羊皮框/空图标框/窗框/字条位图（`0,1,4,5,22,23,24,26,62`）、世界地图框（`25` 等）。
- **绝不重画已替代或已跳过的内容**：`IAP/IAE` 单挑像素精灵（已被 16 张 NB3 姿势精灵替代）、`OPGRAPH.LZW` 片头（启动链已跳过 `OPEN.EXE`）、`GRAPH` 块 `6..21` 设施 NPC 小插画（已被 12 张全屏设施室内油画覆盖）、`TRANSIT.DAT` 纹章小图标、字库与瓦片芯片。

---

## 8. 与 NB3 无关的纯代码 / 量图待办（不要派给生图 Agent，0 NB3）

这些用户可能会感觉「画面还没改好」，但根因是代码或坐标表，**花 NB3 画新图解决不了**：

1. ~~**12 张已有背景缺专属图钉热点表**~~ **【已完成（2026-12-25），且超额完成 90 张全量补表】**：`TOWN_HOTSPOTS_BY_BACKDROP` 已覆盖全部 **122/122** 张 `towns/` 油画背景（12 张原缺旧背景 + 76 张 C4 新背景 + R1 重画 2 张全部量图填表，没有任何普通城镇再回退套用里斯本热点），0 NB3 纯本地量图完成。
2. ~~**30 个补给村都显示 `supply_village_west`**~~ **【已完成（2026-12-25）】**：`model.ts` `readHud()` 在 `portIndex < 130` 分支对 `100..129` 补给村读取 `cultureRegion = pn[0x15] & 7`（纯显示读取），4 张 `supply_village_west / arid / east / newworld` 画全部正确分流（单测验证 4 类全部可达）。
3. **造船厂改造船、船坞、人员信息清单、市集買進/賣出表格、数字键盘等仍是 DOS 像素界面**：这些原版用的就是 `list_menu`（47 个调用点）/`character_select`（25 个）/`592A` 数字键盘（25 个）文字列表与小键盘，原版本身没有背景 CG 画——油画化需要写通用 **`ListPicker` / `NumberPadDialog` / 人员详情卡** DOM 组件（道具图标批次 I1 入库后正好给道具列表配图），0 NB3 即可开工。
4. **P0/P1 交互 bug**（来自此前 UI 缺口审计）：战后命名网格误触发新游戏选将卡导致软锁、海战六边形选格窗缺 `charSelectActive` 豁免被误回退 DOS、单挑姿势绑定交锋结算码而非所选招式、F1 菜单溢出/罗盘遮挡等小项——全部是纯代码修复，0 NB3。

---

## 9. 外部执行回执与本地 M2 接线验收记录（2026-12-25 汇总填写）

> 生图由用户派出的外部 NB3 会话分批完成；下表区分「本地可精确核验的事实」与「外部会话未落盘的计数」（不编造重试次数与 429 记录）。

| 项目 | 填写（已核验） |
|---|---|
| 实际执行者 / 会话日期 | 外部 NB3 生成会话（分批于 2026-12-24 ~ 2026-12-25 写入 `out/nb3_raw/` 与 manifests），本地入库后处理于 2026-12-25 10:28 完成最后一批（见 `out/nb3_raw/process_all_remaining_report.json`），M2 代码接线与回归于 2026-12-25 由代码 Agent 完成 |
| 本次用户指定执行的批次与范围 | 全部 7 个固定批次：`g1_cg_gap` / `e1_endings` / `s1_ship_types` / `c4_ports76` / `d1_discoveries` / `i1_item_icons`（共 251 项非覆盖）+ 可选 `r1_touchup`（2 项同名微调）；N1 未执行（默认可选） |
| G1（`g1_cg_gap`）已生成、验收并入库数 / 4 | **4 / 4**（`out/nb3_raw/g1_cg_gap/manifest.json` items=4，`story_g_53..56` 三通道全部在库） |
| E1（`e1_endings`）已生成、验收并入库数 / 18 | **18 / 18**（manifest items=18，`end_cg_*` 18 组三通道全部在库） |
| S1（`s1_ship_types`）已生成、验收并入库数 / 25 | **25 / 25**（manifest items=25，`shipcard_00..24.webp` 全部透明 RGBA 在库） |
| C4（`c4_ports76`）已生成、验收并入库数 / 76 | **76 / 76**（manifest items=76，76 组新城市三通道全部在库且与旧 24 个 override 键零冲突） |
| D1（`d1_discoveries`）已生成、验收并入库数 / 85 | **85 / 85**（manifest items=85，`discovery_00..84.webp` 85 张 640×640 方图全部在库） |
| I1（`i1_item_icons`）已生成、验收并入库数 / 43 | **43 / 43**（manifest items=43，`item_icon_00..42.webp` 全部透明 RGBA 在库） |
| R1 可选微调重画执行情况（`city_malacca` / `city_athens`） | **已同名替换 2/2**（manifest items=2，三通道 WebP 均已更新；旧版自动备份由后处理脚本保留在 `out/nb3_masters/`） |
| N1 可选 NPC 表情执行情况 | **未执行（0 张，符合 Plan 默认不执行约定）**；现有 6 主角 24 张 `expr_` 保持不变 |
| 总 NB3 调用次数（含不合格重画次数）与成功入库张数 | 外部会话未落盘总调用/重试计数（诚实留空不编造）；**本地成功入库且 `--verify` 全过的固定成品 key = 253 / 253**（对应不同 WebP 文件净增 251 项 + R1 覆盖 2 个已有 key 的 6 个文件） |
| 是否遇到 429 / 503 | 外部会话未在 manifest 中记录 429/503；本地可见全部 7 个 manifest 均已完整写满，无断点缺口 |
| 各批次 `process_nb3_all_remaining.py --verify` 结果与报告路径 | `--verify --batch all --require-all` → `selected=251, checkedOk=251, missing=0, bad=0, strayPng=0`（`out/dos_ref/traces/nb3_all_verify.json`）；`--verify --batch r1_touchup --allow-overwrite --require-all` → `checkedOk=2/2`（`out/dos_ref/traces/nb3_r1_verify.json`） |
| 最终 `public` WebP 总数 / PNG 数量 | **`game/public/assets/renaissance/` = 951 个 `.webp`、0 个 `.png`**（`scenes` 228、`towns` 366、`portraits` 177、`discovery` 85、`icons` 43、`duel` 16、`sea` 36） |
| 是否有任何已有 key 被覆盖 | **只有获批的 R1 两项**（`city_malacca`、`city_athens` 同名覆盖），其余已有 100 个 OIL key、128 立绘、24 表情、16 单挑姿势、36 海精灵均未覆盖 |
| `selftest.py` 离线护栏结果 | **82/82 通过（exit 0）**（在 M2 代码改动后实测通过） |

### 9.1 M2 代码接线与自动化验证清单（代码 Agent 实测）

- **新增/更新代码**：
  - `tools/dos_re/tsr/endipc.asm` + `tsr/build.sh`（新增 nasm 构建目标）→ `game/public/dos-tools/endipc.com`（274B）与 `dist/dos-tools/endipc.com`。
  - `game/kernel/observe.ts`：仅**新增两个纯只读方法** `cpuSegments()` 与 `endIpcMailbox()`（位于 `decodeKoeiTw` 之后，避开 `writeTownPositionBlock` 护栏区间；`scene_test.py` 实测 20 步与 50 结构钩子事件与 Python tracer 完全一致，证明观测层零扰动）。未改任何既有内存写入逻辑（TS 写入仍严格只有 `writeTownPositionBlock` 8 字节位置块）。
  - `game/remaster/assets.ts`：`OIL_CATALOG` **198** 键（全部三通道文件存在性 Node 脚本核对 0 缺失）、`TOWN_CITY_OVERRIDES` **100** 港、`GRAPH_EVENT_CG_KEYS` **10** 键（无 60）、`GENERATED_SHIP_CARD_TYPES` `0..24`、`itemIconImageUrl`、`DISCOVERY_ITEMS` / `discoveryImageUrl` / `discoveryInfo`、`END_THEATER_SLIDES`。
  - `game/remaster/model.ts`：D1 `discoveryIndex` 检测与覆盖；`DuelSnapshot` 4 个道具图标 URL；补给村 `cultureRegion`；`SessionEndSnapshot` 锁存状态机（ENDIPC 邮箱 + CS/SS 2s DOS 空闲双判据）与 `endingStepSlide` / `isSessionEndActive`。
  - `game/remaster/uiOverlay.ts`：122/122 热点表（含 `townHotspotsForBackdrop` 只读导出）、`#discovery-card`、全屏 `#ending-theater`（section key 仅 `kind`、先挂载后填文案原地更新）、单挑装备 4 图标；城镇 `boxWaiting` 阅读态不挂载门栏/小地图/生态卡/图钉、海上 `boxWaiting` 暂缓挂载罗盘，保证文本与插图卡零遮挡。
  - `game/remaster/main.ts`：重制 autoexec 改为 `UW2TRACE.COM\nENDIPC.COM\nFMDRV.COM\nMAIN.EXE` 并传 `tools: ['uw2trace.com', 'endipc.com']`；`sessionEnd` WebGL POM 油画剧场渲染、`dosOverlayVisible` 强制 false、物理键闸门与自动巡航/宏停手、换片回调与返回标题 `location.reload()`。`boot.ts` 默认与 `/kernel/` 完全未改。
  - `game/remaster/remaster.css`：`#discovery-card` 三视口安全锚点、`.duel-gear-icon` 尺寸、`.fleet-ship-thumb` 暗绒底衬、`#ending-theater` 与移动端紧凑布局。
- **测试脚本**：新增 `tools/dos_re/nb3_all_wiring_test.py`（专属 preview **4192**，进程组自清理，报告 `out/dos_ref/traces/nb3_all_wiring_test.json`，截图与 WebGL 渲染存 `out/dos_ref/nb3_all_wiring/`），并更新 `tools/dos_re/event_cg_live_test.py` 的 198 键 OIL 与 10 键 C2 断言。
- **各套件实测结果（串行执行）**：全部在**字节级同一份最终生产构建 `dist/`**（`main-CByo6Rga.js`，`sha256 ff98c1328af29d28f321057e1dc8ec35be107f44dede2fe4e6923b2e1e3eb322`）上通过，汇总见下方 **§9.2 回归汇总**（`scene_test.py` 在 `observe.ts` 定稿后实测 PASS，其后仅改过 `/kernel/` 不加载的 `inputGate.ts`）。

### 9.2 回归汇总（2026-12-25 同一份最终 `dist/`，严格串行，全部 exit 0）

| 套件 | 实测结果 |
|---|---|
| `selftest.py` | **82/82**（离线静态护栏全过） |
| `npm run build` | **`tsc --noEmit` strict 0 error / exit 0** |
| 离线资产 `--verify` | `--batch all --require-all` **251/251** + `--batch r1_touchup` **2/2**，目录 **951 WebP / 0 PNG** |
| `tools/dos_re/nb3_all_wiring_test.py`（新增，专属 4192） | **56/56 通过**（14 Node 单测 + 42 真机/DOM/WebGL，`allPass=true`，~117.7s；3 组 27B 测试桩全部复原且 `codeRestored=true` 登记于报告） |
| `tools/dos_re/event_cg_live_test.py`（4190，断言更新为 198 OIL / 10 C2） | **42/42 通过**（`allPass=true`） |
| `tools/dos_re/build_test.py --skip-build` | **PASS**（3 入口正常、新 autoexec 自动进 verified 标题、BridgeDriver 正常） |
| `tools/dos_re/remaster_e2e_test.py --skip-build`（全量四组） | **93/93 通过**（`newgame` 27 + `heroes` 30 + `sea_battle` 27 + `mobile` 9，**517.3s**，0 error） |
| `tools/dos_re/scene_test.py --tag nb3all_scene` | **PASS**（20 步与 50 结构钩子事件与 Python tracer 完全一致，证明 `observe.ts` 增量透明） |

**接线中顺手修好的既有竞态（超出纯美术、但为存档回归稳定所必需）**：
- **F4→功能→儲存檔案 概率性打不开账本**：根因不是 `ENDIPC` 或新素材，而是既有 `selectMenuItem` 宏在光标到达目标项后 `if (!menuLoopActive()) return` 一次采样假阴性就放弃（`Observer.stack()` 在 CPU 处于 BIOS/DOS 中断时返回旧 `lastFrames`）。现加固为软确认 + 前后分段 Enter 纪律（详见 `AGENTS.md` §3.2）。修复前在同一构建上曾两次复现失败，修复后在最终构建全量四组 e2e 一次通过 **93/93**。
- **发现物/城镇文本框被小地图压字、图钉卡片后露门栏按钮**：目视截图发现 `#town-minimap-wrap`（`z-index:12`）盖住 `#dialogue-box` 左缘文字、`#town-cmd-rail` 从发现物卡后露出，已在 `uiOverlay.ts` 以「`boxWaiting` 阅读态不挂侧栏/小地图/生态卡/图钉」修复，并加入 `nb3_all_wiring_test.py` 自动化 0 重叠断言。

### 附：本 Plan 已完成的离线自检事实（编写者留档，供核查）

- 构建器 `tools/pixel_prep/build_nb3_all_remaining_refs.py` 纯离线生成全部参考图与 `catalog.json`，内置断言通过：76 个 C4 港号互不相同且均不在 24 个 override 内、中文名与运行时 `port_name_record` 解码逐一相等；全部固定 key 互不重复且除 R1 两个同名微调项外不与现有 100 个 `OIL_CATALOG` key 冲突；所有参考图路径在磁盘真实存在。
- `catalog.json` 固定条目数 **253** = G1(4) + E1(18) + S1(25) + C4(76) + D1(85) + I1(43) + R1(2)。核心 P0+P1 = **47** 次；全量 P0+P1+P2 = **251** 次。
- `process_nb3_all_remaining.py` 在 `/tmp` 独立沙箱目录完成自测（`HF_HUB_OFFLINE=1` 真实本地 Depth-Anything-V2 模型）：横版 POM 三件套成功且规格精确、第二次不授权覆盖被拒、`--skip-existing` 幂等跳过、方形 1:1 输入被比例护栏拒绝且不写半成品、品红船卡/图标抠图成功（RGBA 尺寸与四角透明达标）、蓝底假抠图被拦截且不写坏文件且不影响其它正常项、D1 方卡 640×640、R1 无授权拒绝/有授权自动备份旧 3 文件后替换、严格 `--verify` 缺项返回非零、`--n1-manifest` 合法键成功且非法键名直接拒绝、沙箱 public 零 PNG 残留。自测备份目录已清理，真实 `game/public/assets/renaissance` 保持 **504 WebP / 0 PNG** 未被改动。
