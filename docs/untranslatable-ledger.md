# GT6 不可译文本分层台账（1.7.10 原版限制 & GT6CE 治理状态）

> 关联议题：[#55](https://github.com/GregTech6CE/gt6-translation/issues/55)（总纲 [#49](https://github.com/GregTech6CE/gt6-translation/issues/49)）｜GT6CE 联动排期：[GregTech6CE/GregTech6#678](https://github.com/GregTech6CE/GregTech6/issues/678)（硬编码清零与手册）、[GregTech6CE/GregTech6#680](https://github.com/GregTech6CE/GregTech6/issues/680)（材料图鉴附魔与弹药伤害补齐）
>
> **核对基线**
> - **GT6 1.7.10 上游**：`6.17.07`（commit `7ecc3e396`）
> - **GT6CE**：`GregTech6CE/GregTech6` `master` @ `78026806d`（含 `caf413d5f` 审计基线；语言文件 `en_us.json` 14,094 键 / `zh_cn.json` 14,139 键）

## 维护与防漂移约定

1. **三套编号互不冲突**：
   - 不可译根因码：`R1`–`R5`；
   - 既有 GitHub Issue：`#20`–`#43`；
   - 非 Issue 的 1.7.10 原版不可译项：`U-01`–`U-17`（两位递增数字，按需向 `U-18`… 扩展；编号旁轻注 `#55` 原字母便于溯源）；
   - GT6CE 改造分组：`B1-1`–`B1-5`（Batch 1 Java 源码改造）、`B2-1`（Batch 2 GuideME 手册）、`P3`（边缘项）。
2. **GT6 1.7.10 上游（慢变）**：采用「**类路径 + 方法/字段 + 代表英文锚点**」定位，不记录易漂移的裸行号；未来上游版本更新时按基线 diff 核查受影响类即可。
3. **GT6CE（高频重构）**：
   - 已闭环条目仅锚定**稳定的翻译键前缀**（受 `kb:sync-gt6ce` 与 `gt6ce-drift-check` 保护）或**功能移除 commit**；
   - 仍在排期改造的源码路径与行号统一在代码仓 [GregTech6CE/GregTech6#678](https://github.com/GregTech6CE/GregTech6/issues/678) 中维护，本台账只记录模块级状态；修复合入后即替换为稳定翻译键。
   - **模板化红线**：即便是通用符号、缩写或坐标格式（如 `M:/B:/W:`、`X/Y/Z`、`/t` / `/s` / `EU/m` / `K`），源码侧也应保留显式翻译键模板（语言文件中默认可保持原符号不译），避免 `Component.literal` 硬编码拼接。

---

## 一、不可译根因分类（Taxonomy）

| 根因码 | 类型 | 机制说明 | 仅靠 `.lang` / `.json` 能否解决 |
|---|---|---|---|
| **R1** | 客户端源码硬编码英文 | 客户端 tooltip、GUI 标签或信息面板直接拼接英文字符串字面量，未接入 `LH.add` / `Component.translatable` | 否（需改模组源码） |
| **R2** | 服务端直接下发英文文本 | 服务端在方块/物品交互（放大镜、扳手、探矿锤、扫描仪等）时直接拼好英文字符串并发往聊天栏/操作栏，不传递本地化组件 | 否（需改模组源码为 `Component.translatable`） |
| **R3** | 英文文本烘焙写入 NBT / `CustomName` | 书本正文/作者、词典书、地牢钥匙或展示配方在生成/加载期直接写入英文字符串到物品 NBT，切换客户端语言不会刷新已存在物品 | 否（需改为键引用、模板或客户端渲染） |
| **R4** | 静态本地化文档缺失 | 源码已支持按语言加载静态文档（如 GuideME `_zh_cn/` Markdown），但对应中文正文尚未翻译或补齐 | 是（补齐对应语言文档资源即可） |
| **R5** | 外部元数据 / 加载器边界 | 内置资源包/数据包 `pack.mcmeta` 描述、开发调试文本或仅加载期读取且不随语言刷新的外部字符串 | 视加载器机制而定（低优先级） |

---

## 二、全量分层对照总表（既有 22 条 Issue + 1.7.10 新盘点 `U-01`–`U-17`）

> 说明：以下全部 **39 项**（既有 22 条 `untranslatable` Issue + 1.7.10 新盘点 `U-01`–`U-17`）在 **GT6 1.7.10 原版中均属上游源码/NBT 限制**，无法仅靠 `GregTech.lang` 翻译；本仓库不对 1.7.10 原版做字节码补丁。下文按 **GT6CE 当前实测状态** 统一归入四张表。

### 2.1 GT6CE 已完全本地化闭环（12 条 Issue + `U-04 / U-05 / U-12`）

| 编号 | 涉及文本 | 1.7.10 根因 | 1.7.10 上游语义锚点 | GT6CE 当前现状与稳定翻译键 |
|---|---|---|---|---|
| [#20](https://github.com/GregTech6CE/gt6-translation/issues/20) | 核反应棒 tooltip（Emission / Self / Max / Factor / Remaining 等） | `R1` | `gregtech/tileentity/energy/reactors/MultiTileEntityReactorRod{Nuclear,Breeder,Moderator,Depleted,Absorber,Product,Base}` | **已本地化（已关闭）**：`tooltip.gt6ce.ui.rod.*`（`kind.*`、`neutrons`、`remaining`、`durability`、`fuel`、`fuel_type.*`、`tier`、`depleted`）与 `gt.tooltip.reactor.legacy_rod` |
| [#21](https://github.com/GregTech6CE/gt6-translation/issues/21) | 催化剂 `Does not get consumed` / `Chance:` | `R1` | `gregapi/NEI_RecipeMap`（`"Does not get consumed in the process"` / `"Chance:"`） | **已本地化（已关闭）**：`gt6ce.jei.catalyst`（`不消耗`）、`gt6ce.jei.fluid_presence`、`gt6ce.jei.chance`（`概率：%s%%`）；EMI 全量生效，JEI 流体催化剂与概率生效（物品催化剂以 `CATALYST` 角色标注，无硬编码英文） |
| [#24](https://github.com/GregTech6CE/gt6-translation/issues/24) | 模具 / 模具盆产物 tooltip | `R1` | `gregtech/tileentity/tools/MultiTileEntity{Basin,Mold}`（直接拼接 `mLocalName` / 形态英文） | **已本地化（已关闭）**：`gt.lang.recipes.mold` + `itemGroup.gt6ce.*`（方坯走 `jade.gt6ce.mold.shape.billet`）+ `tooltip.gt6ce.ui.units` |
| [#25](https://github.com/GregTech6CE/gt6-translation/issues/25) | 坩埚 `(at least N Units per Tick required!)` | `R1` | `gregtech/tileentity/multiblocks/MultiTileEntityCrucible` / `MultiTileEntitySmeltery` | **已本地化（已关闭）**：`tooltip.gt6ce.ui.crucible_minimum`（`（每刻至少需要 %s 单位！）`）与 `tooltip.gt6ce.crucible.energy_convert` |
| [#27](https://github.com/GregTech6CE/gt6-translation/issues/27) | ZPM `An Ancient Artifact...` / `Capacity:` | `R1` | `gregtech/tileentity/batteries/qu/MultiTileEntityZPM` | **已本地化（已关闭）**：`gt6ce.zpm.{charge,non_rechargeable,status,on,off,output,controls}` 共 7 键 |
| [#28](https://github.com/GregTech6CE/gt6-translation/issues/28) | 机器 `up to #x processed per run` / `(auto)` | `R1` | `gregapi/tileentity/machines/MultiTileEntityBasicMachine` | **已本地化（已关闭）**：`tooltip.gt6ce.ui.parallel`、`tooltip.gt6ce.ui.auto`、`tooltip.gt6ce.ui.auto_any` |
| [#30](https://github.com/GregTech6CE/gt6-translation/issues/30) | 机器 GUI 进度箭头 `Recipes` 悬停提示 | `R1` | `gregapi/NEI_RecipeMap`（NEI 进度区域 `"Recipes"`） | **已本地化（已关闭）**：`gt.lang.recipes`（`配方`）已接入 `BasicMachineScreen`（注：机器物品 tooltip 若干 `.append(": ")` 半角冒号样式归入 `#678` `P3`） |
| [#34](https://github.com/GregTech6CE/gt6-translation/issues/34) | 覆盖板 `Not NBT sensitive!` | `R1` | `gregapi/cover/covers/Cover{FilterFluid,FilterItem,RetrieverItem,Logistics*}`（9 处重复字面量） | **已本地化（已关闭）**：`tooltip.gt6ce.cover.filter_nbt`（`不匹配 NBT 数据`）与 `tooltip.gt6ce.cover.filter_item_type` |
| [#35](https://github.com/GregTech6CE/gt6-translation/issues/35) | 泵 / 传送带 / 机械臂覆盖板 tooltip | `R1` | `gregapi/cover/covers/Cover{Pump,Conveyor,RobotArm}` | **已本地化（已关闭）**：`tooltip.gt6ce.cover.{pump_rate,item_rate,arm_rate,mode,source_slot,target_slot,pump_blocks,sneak_place}`（含 `.mb` 变体） |
| [#38](https://github.com/GregTech6CE/gt6-translation/issues/38) | 世界生成调试器 `Currently deletes a single Chunk, except for bottom most Bedrock and GT6 Ores` | `R1` | `gregtech/items/behaviors/Behavior_Worldgen_Debugger` | **主行已本地化（已关闭）**：`gt.behaviour.worldgendebug.note` 与 `item.gt6ce.worldgen_debug_wand.tooltip`（注：上一行 `gt.behaviour.worldgendebug` 旧译文偏差记入 `#678` `P3`） |
| [#39](https://github.com/GregTech6CE/gt6-translation/issues/39) | 食物 `Food:` / `Saturation:` 与气味/宠物粮提示 | `R1` | `gregapi/item/multiitem/food/FoodStat` | **已本地化（已关闭）**：201 条 `item.gt6ce.*.food` + `tooltip.gt6ce.sandwich.food` + `tooltip.gt6ce.food.{rotten,cat,dog}` |
| [#43](https://github.com/GregTech6CE/gt6-translation/issues/43) | 流体显示物品整块 tooltip（状态/温度/密度/黏度/警示等 20+ 行） | `R1` | `gregapi/item/ItemFluidDisplay` | **已本地化（已关闭）**：`gt6ce.fluid_display.*`（29 键，含 `.mb` 变体）与 `gui.gt6ce.fluid.amount_capacity` |
| **U-04** *(原 D)* | F3+H 提示与 `Material from <mod>` 来源行 | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`"Enable F3+H Mode..."` / `"Material from "` / `"Vanilla Material"`） | **已本地化**：`tooltip.gt6ce.f3h_hint`、`vanilla_material`、`material_from_{periodic_table,gt,mod,addon,addons}`、`foreign_material`、`wire.material_from` |
| **U-05** *(原 E)* | 材料工具简写属性 `Q: - S: - D:` | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`"Q: ... - S: ... - D: ..."`） | **已本地化**：`tooltip.gt6ce.tool_stats`（`等级%1$s - 速度%2$s - 耐久%3$s`；注：元工具详情页近战心数另见 `#33`） |
| **U-12** *(原 L)* | 32 种矿脉指示花提示（`Indicates presence of...` / `* exists in Real Life`） | `R1` | `gregtech/blocks/plants/BlockFlowers{A,B}#addInformation` | **已本地化**：`tooltip.gt6ce.bedrock_flower.{indicates,real_life,deposit.*}`（17 键全已译） |

---

### 2.2 对应玩法 / 体系已在 GT6CE 移除（3 条 Issue + `U-01 / U-02`）

| 编号 | 涉及文本 | 1.7.10 根因 | 1.7.10 上游语义锚点 | GT6CE 当前现状 |
|---|---|---|---|---|
| [#31](https://github.com/GregTech6CE/gt6-translation/issues/31) | 硬币模具 `(Doesn't work right now)` | `R1` | `gregtech/tileentity/tools/MultiTileEntityMoldCoinage` | **已移除（已关闭）**：硬币与硬币模具体系已整体移除（commit `76bf33196`） |
| [#32](https://github.com/GregTech6CE/gt6-translation/issues/32) | 硬币 `(Unique)` | `R1` | `gregtech/tileentity/placeables/MultiTileEntityCoin` | **已移除（已关闭）**：同上（commit `76bf33196`） |
| [#37](https://github.com/GregTech6CE/gt6-translation/issues/37) | 印刷页 `These Pages are Empty` | `R1` / `R3` | `gregapi/item/multiitem/behaviors/Behavior_PrintedPages` | **已移除（已关闭）**：旧印刷页与成书链在迁移至 GuideME 时整体移除（commit `cb1259fae`） |
| **U-01** *(原 A)* | 材料词典书生成器（每本 50+ 页，约 400 行硬编码标签） | `R3` | `gregapi/util/UT.Books#{addMaterialDictionary,createMaterialDictionary}`（作者 `"Material Dictionary Foundation"`） | **已移除**：`dusty_material_dictionary`、`loot_chest_matdicts` 及旧版成书体系已在 `cb1259fae` 整体移除，手册与合金信息迁入 GuideME |
| **U-02** *(原 B)* | 22 个材料散文描述 `mDescription` | `R1` / `R3` | `gregapi/data/MT`（`Redstone`、`Ag`、`Cu` 等 22 处 `mDescription` 赋值，仅由词典书消费） | **已移除**：`GTMaterial` 从未引入 `mDescription` 字段，其唯一载体材料词典书亦已于 `cb1259fae` 移除 |

---

### 2.3 GT6CE 当前未实现对应功能或提示行（1 条已确认不补回 + 2 条挂靠 `#680` + `U-11 / U-15 / U-16`）

> 说明：以下条目在 GT6CE 中**不会泄露英文硬编码**，原因是 GT6CE 当前未移植对应功能，或明确不再于物品 tooltip 渲染对应提示行。其中 `#23` 已确认不补回并按 `not planned` 关闭；`#41` 与 `#42` 已确认统一迁入材料图鉴（`AtlasPanel`）并挂靠 [GregTech6CE/GregTech6#680](https://github.com/GregTech6CE/GregTech6/issues/680)。

| 编号 | 涉及文本 | 1.7.10 根因 | 1.7.10 上游语义锚点 | GT6CE 当前现状 |
|---|---|---|---|---|
| [#23](https://github.com/GregTech6CE/gt6-translation/issues/23) | 矿物 `Source of: ` | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`mSourceOf` 列表 `"Source of: "`） | **已确认不补回（已关闭 `not planned`）**：矿石 tooltip 已显示化学式、F3+H 成分与粉碎/磨粉目标（`crushing_result` / `pulver_result`），并在材料图鉴展示副产物与产线，不补回 `Source of:` 行 |
| [#41](https://github.com/GregTech6CE/gt6-translation/issues/41) | 火焰附加 ≥3 `(Autosmelt)`（及材料附魔提示） | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`TOOLTIP_ENCHANTS` 6 类附魔行及 `fireAspect >= 3` 追加 `"(Autosmelt)"`） | **迁入材料图鉴（开启，挂靠 `#680`）**：底层 `GTEnchantmentTable` 保留全部 6 类数据且 Fire Aspect III 自动烧炼已实现；`AtlasPanel` 目前仅展示工具/武器 2 类且无自动烧炼标注，待 `#680` 在图鉴补齐剩余生效附魔类别与自动烧炼说明（全走翻译键） |
| [#42](https://github.com/GregTech6CE/gt6-translation/issues/42) | 子弹 `Bullet Damage: ... Hearts` | `R1` | `gregapi/item/prefixitem/PrefixItemProjectile#addInformation`（`"Bullet Damage: "`） | **取消物品 tooltip，迁入材料图鉴（开启，挂靠 `#680`）**：枪械本体已本地化（`tooltip.gt6ce.gun.*`），确认**不在子弹物品 tooltip 显示伤害**，统一声明迁入材料图鉴并走翻译键（依赖 GT6CE [#580](https://github.com/GregTech6CE/GregTech6/issues/580) 枪械/弹药去留结论） |
| **U-11** *(原 K)* | 蜜蜂遗传学属性提示（基因/温湿度/寿命/效率/作息/天气等） | `R1` | `gregtech/items/MultiItemBumbles#{addAdditionalToolTips,getFlowerTooltip}` | **未实现该提示行**：物种名、风味描述与蜂箱气候读数（`message.gt6ce.bumbliary.climate`）已本地化，但大黄蜂物品未渲染遗传学属性 tooltip（另见 GT6CE [#581](https://github.com/GregTech6CE/GregTech6/issues/581)） |
| **U-15** *(原 O)* | 旧版能量装甲模块提示（`Tier:` / `Rebreather` / `Solarpanel` 等） | `R1` | `gregapi/old/GT_EnergyArmor_Item#addInformation` | **未实现**：GT6CE 从未移植该 GT4/GT5 遗留旧类（现有防辐射服已本地化为 `gt.tooltip.radiation_suit`） |
| **U-16** *(原 P)* | 尖刺方块功能与伤害说明提示 | `R1` | `gregtech/blocks/tool/BlockSpike{Fancy,Metal,Sharp,Steel,Super}#addInformation` | **未实现该提示行**：方块名与死亡消息（`death.attack.gt6ce.spike*`）已本地化，但尖刺方块物品未渲染功能说明 tooltip |

---

### 2.4 GT6CE 仍有缺口或混合状态（4 条未关闭 Issue + 9 项 `U`，挂靠 `#678`）

> 说明：以下条目在 GT6CE 中仍残留部分硬编码英文、未模板化的符号/坐标拼接或中文文档缺口（复合项已逐一拆清子状态）。剩余改造项统一追踪于 [GregTech6CE/GregTech6#678](https://github.com/GregTech6CE/GregTech6/issues/678)。

| 编号 | 涉及文本 | 1.7.10 根因 | 1.7.10 上游语义锚点 | GT6CE 当前现状与拆分结论 |
|---|---|---|---|---|
| [#26](https://github.com/GregTech6CE/gt6-translation/issues/26) | `Hand-Harvestable, but <tool> is faster` | `R1` / `R2` | `gregapi/data/LH#addBlockToolTips` | • **已本地化**：方块 tooltip（`tooltip.gt6ce.ore.hand_harvest_preferred`）<br>• **仍有缺口**（`R2`）：便携扫描仪聊天输出仍硬编码（含本句及 ~18 行诊断文本） → `#678` `B1-3` |
| [#29](https://github.com/GregTech6CE/gt6-translation/issues/29) | 储罐 `Capacity:` 与盛液状态行 | `R1` | `gregapi/fluid/FluidTankGT` / `gregtech/tileentity/multiblocks/MultiTileEntityTank` | • **已本地化**：空储罐与放大镜检视（`gt.lang.pipe.stats.capacity`、`tooltip.gt6ce.tank.info.*`）<br>• **仍有缺口**（`R1`）：单/多方块非空储罐物品 tooltip 仍硬编码 `" of "` / `"(Gaseous)"` / `"(Liquid)"` / `"); Max: "` → `#678` `B1-1` |
| [#33](https://github.com/GregTech6CE/gt6-translation/issues/33) | 工具 `Durability:` / `Level:` / `Melee Damage:` / `Mining Speed:` | `R1` | `gregapi/item/multiitem/MultiItemTool` | • **已本地化**：耐久、等级、挖掘速度、攻击速度等主体键（`tooltip.gt6ce.tool_*`）<br>• **仍有缺口**（`R1`）：近战伤害后半段 `"(= %.1f Hearts)"` 仍硬编码 → `#678` `B1-1` |
| [#40](https://github.com/GregTech6CE/gt6-translation/issues/40) | 书本内容与作者（原 18 本手册） | `R3` | `gregtech/loaders/b/Loader_Books` / `gregapi/util/UT`（写入原版成书 NBT） | • **已本地化 / 已移除**：旧成书与作者体系已移除，16 本 GuideME 手册标题已译（`book.gt6ce.*.title`）<br>• **仍有缺口**（`R4`）：`_zh_cn/manuals/` 仍缺 15 本静态手册中文 Markdown → `#678` `B2-1` |
| **U-03** *(原 C)* | 材料物理属性明细行（`M: <K>  B: <K>  W: <kg>`）与热值括号 | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`contained` 明细行） | • **已本地化**：标题行 `tooltip.gt6ce.contained_materials` / `wire.contained_materials` / `fuel_value.label`<br>• **仍有缺口**（`R1`）：`MaterialTooltips` 成分明细行 `"M: "` / `" B: "` / `" W: "` / `"kg"` 与热值 `" (... HU)"` 仍硬编码，需保留显式翻译键模板（默认符号可不译） → `#678` `B1-1` |
| **U-06** *(原 F)* | 多方块结构形成状态提示 | `R2` | `gregapi/tileentity/multiblocks/TileEntityBase10MultiBlockBase#onToolClick` | • **仍有缺口**（`R2`）：多方块 5 处公用 4 条成型状态（`MultiblockToolRules`）与物流核心 `"Structure Incomplete!"` / 算力行均仍硬编码 → `#678` `B1-2` |
| **U-07** *(原 G)* | 锅炉钙化 / 热值 / 引擎状态 / 流体管提示（含 `"/t"` 速率后缀） | `R1` / `R2` | `gregapi/data/LH#addEnergyToolTips`、`MultiTileEntityLargeBoiler`、`MultiTileEntityBoilerTank`、`MultiTileEntityEngineSteam`、`MultiTileEntityPipeFluid` | • **已本地化**：流体管放大镜读数（`tooltip.gt6ce.pipe.*`）、活塞引擎（`message.gt6ce.engine.piston.*`）、能量区间词（`tooltip.gt6ce.ui.{up_to,range}`）<br>• **仍有缺口**（`R1`/`R2`）：大小锅炉钙化/水量/缺水警告/排空、热交换器、柴油与动能蒸汽引擎、避雷针/范德格拉夫 → `#678` `B1-1` & `B1-2`<br>• **模板化缺口**（`R1`）：11 个文件中 `"/t"` / `"/s"` / `" EU/m"` / `" (... K)"` 后缀仍硬编码，需保留显式翻译键模板 → `#678` `B1-5` |
| **U-08** *(原 H)* | 按钮 / 料斗 / 抽屉 / 过滤 / 覆盖板物流交互提示 | `R2` | `MultiTileEntity{ButtonAdvanced,Hopper,QueueHopper,DrawerQuad,Filter*}`、`Cover{ControllerRedstone,RobotArm,Logistics*}` | • **已本地化**：高级按钮（`message.gt6ce.advanced_button.*`）、抽屉（`message.gt6ce.drawer.*`）、过滤器（`gt6ce.filter.*`）、红石面板覆盖板（`message.gt6ce.{cover,panel}.*`）<br>• **仍有缺口**（`R2`）：漏斗 4 模式、队列漏斗 `Slot Size`、组件覆盖板槽位、物流覆盖板 `Priority` / `Target Stacksize` → `#678` `B1-2` |
| **U-09** *(原 I)* | `CHAT_GREG` 聊天、客户端更新警告、死亡消息 | `R2` | `gregapi/data/CS`（`CHAT_GREG`）、`gregtech/GT_Client`、`gregapi/damage/DamageSource*` | • **已本地化**：死亡消息全部走 `death.attack.gt6ce.*`（22 键全已译）<br>• **未实现**：`CHAT_GREG` 彩蛋聊天、1.7.10 模组更新/冲突警告及部分饮食过量死亡类型（无硬编码泄露） |
| **U-10** *(原 J)* | 石头 / 探矿锤 / 齿轮箱 / 批量存储调试与玩笑提示 | `R2` | `MultiTileEntity{Rock,GearBox,MassStorage}` 与探矿锤交互 | • **已本地化**：批量存储（`message.gt6ce.{mass_storage,storage}.*`）、转速表（`message.gt6ce.meter.*`）<br>• **未实现**：地表小石头玩笑聊天<br>• **仍有缺口**（`R2`）：探矿锤 6 条探测提示、齿轮箱缺少大齿轮与 3 条啮合状态 → `#678` `B1-2` |
| **U-13** *(原 M)* | 传感器 / 长距离管道 / 地牢传送门读数 | `R2` | `MultiTileEntitySensorTE`、`MultiTileEntityLongDistancePipelineFluid`、`MultiTileEntityMiniPortal*` | • **已本地化**：长距离管道/变压器（`message.gt6ce.long_distance.*`）、传送门放大镜与 tooltip（`message/tooltip/jade.gt6ce.portal.*`）<br>• **未实现**：传感器平均采样聊天消息<br>• **模板化缺口**（`R2`）：传送门激活坐标串 `"X: ... Y: ... Z: ..."`（`DungeonPortalBlock` 与 `DungeonPortalBlockEntity` 两处）需保留显式翻译键 → `#678` `B1-5` |
| **U-14** *(原 N)* | 数据棒 / 钥匙 / 模式切换提示 | `R1` / `R2` / `R3` | `UT.NBT#getDataToolTip`、`Behavior_{DataStorage*,Key,Spray_Foam,Remote}` | • **已本地化**：USB 棒/硬盘与画布提示（`gt.tooltip.{usb,canvas}.*`）、钥匙 tooltip（`tooltip.gt6ce.key.*`）、电动工具模式切换<br>• **已移除/未实现**：建筑泡沫喷枪模式（喷漆体系已于 `5f9320322` 移除）<br>• **仍有缺口**：USB `Map ID`（`R1`）、远程激活器 4 条提示（`R2`）、电机转向（`R2`）、地牢钥匙 `Key #N` 写入 NBT（`R3`） → `#678` `B1-1`–`B1-4` |
| **U-17** *(原 Q)* | 反应堆配置 / 画布 / 复制机数据 / 跨模组图纸 / 书籍地图 / 打孔卡 / 合成蓝图描述 | `R1` / `R3` | `gregapi/util/UT.NBT#getDataToolTip`（实测 1.7.10 仅含上述 7 类，不含铁砧/坩埚配方卡） | • **已本地化**：复制机数据（`gt.tooltip.usb.*`）、画布图像（`gt.tooltip.canvas.image`）、蓝图静态说明与产物命名<br>• **已移除/未实现**：书籍 USB 描述与打孔卡（`cb1259fae` 移除/未移植）、反应堆配置、GC/IE 图纸、USB 蓝图动态 tooltip 行<br>• **仍有缺口**：`Map ID`（`R1`）、JEI/EMI 展示配方中 `"Containing scanned Blueprint / Block"`（`R3`） → `#678` `B1-1` & `B1-4` |

---

## 三、GT6CE 全仓审计汇总（现状与排期）

截至基线 `78026806d` 全仓扫描：

1. **语言文件与主流界面**：`en_us.json` 与 `zh_cn.json` **零缺失键、零未译英文句子**；`compat/{emi,jei,jade,guideme}` 与 `client/gui/` 均已完整本地化。
2. **早期 `#55` 快照中已消化/移除项**：`GTMaterialDictionaryPages`、`GTColoredBooks`、`FunctionalPartRuntime` 已随架构收敛删除；`ChemRecipeResolver` 经核实仅输出内部日志，不向玩家展示。
3. **剩余待清零项（统一追踪于 [GregTech6CE/GregTech6#678](https://github.com/GregTech6CE/GregTech6/issues/678)）**：
   - **Batch 1（Java 硬编码清零与模板化，根因 `R1` / `R2` / `R3`）**：
     - **`B1-1`（Tooltip 混拼，`R1`）**：工具近战心数（`#33`）、单/多方块非空储罐状态行（`#29`）、避雷针/范德格拉夫、附属大型配方机器 fallback、USB 地图棒 `Map ID`、材料成分物理明细行 `M:/B:/W:` 与热值括号（`U-03`）。
     - **`B1-2`（交互聊天提示，`R2`）**：多方块成型状态、多方块储液/热交换器/柴油引擎/大锅炉检视、小锅炉检视与排空、探矿锤 6 条提示、物流核心、齿轮箱、漏斗/队列漏斗、动能蒸汽引擎、电机转向、组件与物流覆盖板交互。
     - **`B1-3`（便携诊断工具与管道检视，`R2`）**：便携扫描仪（含 `#26`）、作物分析仪、远程激活器、物品管道摘要。
     - **`B1-4`（配方展示与 NBT 物品名，`R3`）**：JEI/EMI 教学与展示配方自定义名（14 处）、画布扫描 USB 棒、地牢钥匙 `Key #N`、洞穴蜘蛛彩蛋 `Spider Cookie`。
     - **`B1-5`（通用符号、单位后缀与坐标模板化，`R1` / `R2`）**：传送门激活坐标 `X/Y/Z`（`U-13`，2 处）、能量/流体速率与温度上限后缀 `"/t"` / `"/s"` / `" EU/m"` / `" (... K)"`（`U-07`，11 个文件）——统一保留显式翻译键模板（默认符号可不译）。
   - **Batch 2（静态手册正文补齐，根因 `R4`）**：
     - **`B2-1`**：补齐 GuideME `_zh_cn/manuals/` 缺失的 15 本静态手册中文 Markdown（完成后可收口 `#40`）。
   - **`P3`（边缘项，`R5` / 样式，不阻塞主线）**：内置资源包/数据包名、物品 tooltip 7 处半角 `": "` 拼接、不可达 `"Unknown"` 兜底、`gt.behaviour.worldgendebug` 旧译文偏差。
4. **材料图鉴 parity 补齐（统一追踪于 [GregTech6CE/GregTech6#680](https://github.com/GregTech6CE/GregTech6/issues/680)）**：
   - 在 `AtlasPanel` 补齐剩余生效附魔类别（`Ranged`、`Ammo`）与工具附魔 `fire_aspect >= 3` 自动烧炼标注（`#41`）；
   - 明确不在子弹物品 tooltip 上显示伤害，若 `#580` 最终保留枪械弹药体系则统一在材料图鉴展示子弹伤害（`#42`）；全部新增文案均走显式翻译键。
