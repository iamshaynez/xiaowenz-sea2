# 防误烧清单：以下素材绝对不要用 Nano Banana 3 重画（NO NB3 quota）

以下素材要么已经有成品 NB3 资产且已接线，要么是纯文字/LOGO/字库/UI 底框/动画贴片，要么已被启动链跳过或由代码组件解决。外部生图 Agent 在跑任何批次前先核对本文件。

## 1. 已经有 NB3 成品，严禁重画
- **C1 剧情 CG 27 张**：`story_ev_01` ～ `story_ev_27`（对应 `EVENT0..6.DAT` 全部 32 个源块 MD5 去重）——已全部入库 `scenes/` 并完成 M2 接线。
- **C2 公共叙事 CG 6 张**：`story_g_57`, `story_g_58`, `story_g_59`, `story_g_61`, `story_g_63`, `story_g_64`（`GRAPH.DAT` 块 57,58,59,61,63,64）——已全部入库 `scenes/` 并完成 M2 接线。
- **角色立绘 128 张**：`kao_00` ～ `kao_127`（`KAO.LZW` 前 128 个 64×80 块）——已全部入库 `portraits/`，128/128 零缺失。
- **主角表情差分 24 张**：`expr_00..05` × `{angry,determined,happy,shocked}`（6 主角已有）。
- **城镇油画全景 46 幅**（共 138 个 POM WebP）：`lisbon` + 24 座 override 专属城市画 + 18 张区域变体 + 4 张补给村画（`supply_village_west/arid/east/newworld`）——全部已在 `TOWN_CITY_OVERRIDES` / 区域池生效。
- **室内与场景油画 21 张**：`title`、`duel_deck`、`event_ocean`、12 类设施室内、7 张旧 `story_*` 关键词正则背景（仍在非 C1 回退分支使用）。
- **单挑姿势精灵 16 张**：`duel/` 下玩家 8 姿势 + 敌方 8 姿势（双方 idle/slash/thrust/heavy/parry/dodge/hit/down 已齐）。
- **海上精灵 36 个**：7 文化区港口精灵、5 方向船精灵、16 种通用船壳 hull、3 种炮战特效。

## 2. 原版文件里绝不能当画重画的块
- **KOEI LOGO**：`GRAPH.DAT` 块 **60**（key `story_g_60` 严禁出现）与 `ENDGRP.DAT` 块 **57**（key `end_cg_57` 严禁出现）——商业 LOGO 像素标志，用 NB3 画既侵权又毁原品牌。
- **版权文字块**：`ENDGRP.DAT` 块 **58**（`©1993 KOEI CO.,LTD. / MADE IN JAPAN` 像素字）——结局页版权行应改用 HTML 排版文字呈现。
- **Staff Roll 像素日文人名表**：`ENDGRP.DAT` 块 **54, 55**（竖排/横排日文制作人员名单像素字）——结局演职员表用 HTML 字幕 + 背景音乐呈现，不要用 NB3 仿画日文像素字（必糊且不可读）。
- **结束字样**：`ENDGRP.DAT` 块 **53**（`Fin` 花体字）——用字体排版即可，无需花配额。
- **结局微动画局部贴片（约 37 块）**：`ENDGRP.DAT` 的 `8, 9`（灯火辉光局部）、`12,13,14,17..22,24..29,31..36,39..44,47..52`（角色眼睛眨动三帧、烛火火苗跳动三帧等）——这些是叠在大插画上的像素级局部动画补丁，单画它们没有独立画面意义；NB3 油画结局画完整静态大场景即可，若要微动画属于纯代码特效。
- **UI 底框与羊皮框**：`GRAPH.DAT` 块 `0, 1, 4, 5, 22, 23, 24, 26, 62`（窗框、4×4 空图标框、黑内框背景、羊皮卷轴框、深色顶饰、窄信息栏、字条位图）——重制面板用黄铜 CSS 组件绘制，不需要 NB3。
- **装饰地图外框 / 世界地图框**：`GRAPH.DAT` 块 `25`（木框世界地图底图）与 `GRAPH2.DAT` 块 `1`（彩绘花纹地图外框）——重制海上主画面由 `seaRenaissanceRenderer.ts` 实时油画海图渲染；`GRAPH2` 块 `0` 与 `GRAPH` 块 `0,62` 为图案/位图条数据。
- **`GRAPH.DAT` 块 `2, 3`**：由特殊加载器 `sub_0000_5A91` 装入 EMS 的全屏海图/底图（不是 `5B5D` 常规插画）——重制海图已油画实时渲染，无需重画。
- **`GRAPH.DAT` 块 `6..21`（16 张设施 NPC 小插画）**：反汇编 `0000:8EE9 lea bx,[si+6]` 证实为按设施槽位画的 136×112 设施 NPC 小插画——重制设施顶菜单已用全屏 NB3 设施室内油画覆盖，不缺失；若未来做设施 NPC 侧栏头像装饰，可直接复用现有 `kao_*.webp` 立绘（0 NB3）。

## 3. 已被重制替代或跳过的原版图形档案
- **单挑像素精灵档案 `IAP1..6.LZW`（每个主角 35 块）与 `IAE1.LZW`（敌方 35 块）**：由 `duel_setup` 调用函数 `0FEA:2772` 加载（`DGROUP[0xAFA]` 文件名模板 `C:IAP*.LZW`），是 DOS 单挑人物逐帧像素动作——重制 `duelRenderer` 已用 NB3 单挑油画精灵替代，不用重画。
- **开场片头档案 `OPGRAPH.LZW`（14 块，属 `OPEN.EXE`）**：重制 autoexec 刻意跳过 `KOUKAI2.COM` 与 `OPEN.EXE`（`UW2TRACE.COM → FMDRV.COM → MAIN.EXE` 直启 2.8s 进标题），玩家路径根本不经过片头动画，不需要 NB3。
- **`TRANSIT.DAT`**：读作 48×48 纹章/旗帜小图标（偏移 `type*0x480+0x1980`）与 3 色小标签图标，属于 UI 小图标，不需要 NB3（纯 CSS/SVG 绘制或复用现有素材）。
- **`CHAR.LZW`（字库）、`PORTCHIP.LZW`（瓦片地图芯片）、`1.PAT/2.PAT`**：点阵字与地形瓦片芯片，不是独立插画；城镇已由油画全景覆盖，不用 NB3。
- **`MONSTER.DAT`**：40 条 5 字节的海上特殊舰队/怪物事件坐标数据（`x,y,type`），非图像文件。
- **`SNR0..6.DAT` / `SNR0..6.MES`**：剧本字节码（SNDT）与对话文本，非图像文件。

## 4. 绝对不要用 NB3 解决的纯代码 / 纯量图问题（0 NB3）
以下问题即使画了图也不会自动好，必须由代码 Agent 处理（不要派给生图 Agent）：
1. **12 张已有背景热点表缺失**：`TOWN_HOTSPOTS_BY_BACKDROP` 只有 33 条 + `lisbon` 默认表，剩 12 张背景（`city_istanbul, city_london, city_alexandria, city_venice, city_kochi, city_nagasaki` 与 `region_1_mideast, region_2_africa, region_3_india, region_4_seasia, region_5_eastasia, region_6_newworld`）仍套用里斯本热点——纯量图填 `(leftPct, topPct)` 坐标即可，0 NB3。
2. **补给村文化区恒为 0**：`model.ts` `readHud()` 的 `cultureRegion` 只在 `portIndex < 100` 赋值，导致 30 个补给村都显示 `supply_village_west`——补读 `pn[0x15] & 7` 即可让现有 4 张画正确分流，0 NB3。
3. **造船厂改造、人员清单、船坞、买卖表格等 DOS 像素子画面**：属于 `list_menu` / `character_select` / `592A` 数字键盘通用组件（需写 `ListPicker` / `NumberPadDialog` 等 DOM 组件），不是缺背景画。
4. **P0 战后命名网格误跳新游戏选将软锁、海战选格窗 `charSelectActive` 回退、单挑招式严格绑定、道具/船员数值显示**：全部是代码逻辑/状态观测修复，0 NB3。
5. **结局链路断裂（`END.EXE` 不被拉起）**：纯代码/TSR 与 autoexec 问题（见 `PLAN_NB3_ALL_REMAINING.md` 第 5 节 E1 接线前置说明），画好 E1 素材后由代码侧完成结局画廊接线。
