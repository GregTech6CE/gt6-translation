# GT6 不可译文本分层台账（1.7.10 原版限制 & GT6CE 治理状态）

> 关联议题：[#55](https://github.com/GregTech6CE/gt6-translation/issues/55)（总纲 [#49](https://github.com/GregTech6CE/gt6-translation/issues/49)）｜GT6CE 联动排期与闭环：[GregTech6CE/GregTech6#678](https://github.com/GregTech6CE/GregTech6/issues/678)（硬编码清零与手册，已关闭）、[GregTech6CE/GregTech6#680](https://github.com/GregTech6CE/GregTech6/issues/680)（材料图鉴附魔与弹药伤害补齐，已关闭）→ 已通过 [GregTech6CE/GregTech6#681](https://github.com/GregTech6CE/GregTech6/pull/681)（`79d8b54ee`）合入 `master`
>
> **核对基线**
> - **GT6 1.7.10 上游**：`6.17.07`（commit `7ecc3e396`）
> - **GT6CE**：`GregTech6CE/GregTech6` `master` @ `79d8b54ee`（PR `#681` 合入后；语言文件 `en_us.json` 14,257 键 / `zh_cn.json` 14,302 键 / `ja_jp.json` 14,257 键）

## 维护与防漂移约定

1. **三套编号互不冲突**：
   - 不可译根因码：`R1`–`R5`；
   - 既有 GitHub Issue：`#20`–`#43`；
   - 非 Issue 的 1.7.10 原版不可译项：`U-01`–`U-17`（两位递增数字，按需向 `U-18`… 扩展；编号旁轻注 `#55` 原字母便于溯源）；
   - GT6CE 改造分组：`B1-1`–`B1-5`（Batch 1 Java 源码改造）、`B2-1`（Batch 2 GuideME 手册）、`P3`（边缘项）。
2. **GT6 1.7.10 上游（慢变）**：采用「**类路径 + 方法/字段 + 代表英文锚点**」定位，不记录易漂移的裸行号；未来上游版本更新时按基线 diff 核查受影响类即可。
3. **GT6CE（高频重构）**：
   - 已闭环条目仅锚定**稳定的翻译键前缀**（受 `kb:sync-gt6ce` 与 `gt6ce-drift-check` 保护）或**功能移除/合入 commit**；
   - **模板化红线**：即便是通用符号、缩写或坐标格式（如 `M:/B:/W:`、`X/Y/Z`、`/t` / `/s` / `EU/m` / `K`、多等级分隔符 `/`、组成数量 `×`），源码侧也保留显式翻译键模板（语言文件中默认可保持原符号不译），避免 `Component.literal` 硬编码拼接。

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

> 说明：以下全部 **39 项**（既有 22 条 `untranslatable` Issue + 1.7.10 新盘点 `U-01`–`U-17`）在 **GT6 1.7.10 原版中均属上游源码/NBT 限制**，无法仅靠 `GregTech.lang` 翻译；本仓库不对 1.7.10 原版做字节码补丁。截至 GT6CE `79d8b54ee`（PR `#681` 合入），**GT6CE 侧全部待清零项与材料图鉴缺口已全部闭环（剩余缺口 0 项）**。

### 2.1 GT6CE 已完全本地化闭环（18 条 Issue + 12 项 `U`）

| 编号 | 涉及文本 | 1.7.10 根因 | 1.7.10 上游语义锚点 | GT6CE 当前现状与稳定翻译键 |
|---|---|---|---|---|
| [#20](https://github.com/GregTech6CE/gt6-translation/issues/20) | 核反应棒 tooltip（Emission / Self / Max / Factor / Remaining 等） | `R1` | `gregtech/tileentity/energy/reactors/MultiTileEntityReactorRod{Nuclear,Breeder,Moderator,Depleted,Absorber,Product,Base}` | **已本地化（已关闭）**：`tooltip.gt6ce.ui.rod.*`（`kind.*`、`neutrons`、`remaining`、`durability`、`fuel`、`fuel_type.*`、`tier`、`depleted`）与 `gt.tooltip.reactor.legacy_rod` |
| [#21](https://github.com/GregTech6CE/gt6-translation/issues/21) | 催化剂 `Does not get consumed` / `Chance:` | `R1` | `gregapi/NEI_RecipeMap`（`"Does not get consumed in the process"` / `"Chance:"`） | **已本地化（已关闭）**：`gt6ce.jei.catalyst`（`不消耗`）、`gt6ce.jei.fluid_presence`、`gt6ce.jei.chance`（`概率：%s%%`）；EMI 全量生效，JEI 流体催化剂与概率生效（物品催化剂以 `CATALYST` 角色标注，无硬编码英文） |
| [#24](https://github.com/GregTech6CE/gt6-translation/issues/24) | 模具 / 模具盆产物 tooltip | `R1` | `gregtech/tileentity/tools/MultiTileEntity{Basin,Mold}`（直接拼接 `mLocalName` / 形态英文） | **已本地化（已关闭）**：`gt.lang.recipes.mold` + `itemGroup.gt6ce.*`（方坯走 `jade.gt6ce.mold.shape.billet`）+ `tooltip.gt6ce.ui.units` |
| [#25](https://github.com/GregTech6CE/gt6-translation/issues/25) | 坩埚 `(at least N Units per Tick required!)` | `R1` | `gregtech/tileentity/multiblocks/MultiTileEntityCrucible` / `MultiTileEntitySmeltery` | **已本地化（已关闭）**：`tooltip.gt6ce.ui.crucible_minimum`（`（每刻至少需要 %s 单位！）`）与 `tooltip.gt6ce.crucible.energy_convert` |
| [#26](https://github.com/GregTech6CE/gt6-translation/issues/26) | `Hand-Harvestable, but <tool> is faster` | `R1` / `R2` | `gregapi/data/LH#addBlockToolTips` | **已本地化（已关闭，PR `#681`）**：方块 tooltip 走 `tooltip.gt6ce.ore.hand_harvest_preferred` / `tooltip.gt6ce.ui.hand_harvest`；便携扫描仪全部诊断输出已迁移至 `message.gt6ce.scanner.*`（含 `harvest_hand`、防爆分级与作物扫描 `message.gt6ce.crop_scan.*`） |
| [#27](https://github.com/GregTech6CE/gt6-translation/issues/27) | ZPM `An Ancient Artifact...` / `Capacity:` | `R1` | `gregtech/tileentity/batteries/qu/MultiTileEntityZPM` | **已本地化（已关闭）**：`gt6ce.zpm.{charge,non_rechargeable,status,on,off,output,controls}` 共 7 键 |
| [#28](https://github.com/GregTech6CE/gt6-translation/issues/28) | 机器 `up to #x processed per run` / `(auto)` | `R1` | `gregapi/tileentity/machines/MultiTileEntityBasicMachine` | **已本地化（已关闭）**：`tooltip.gt6ce.ui.parallel`、`tooltip.gt6ce.ui.auto`、`tooltip.gt6ce.ui.auto_any` |
| [#29](https://github.com/GregTech6CE/gt6-translation/issues/29) | 储罐 `Capacity:` 与盛液状态行 | `R1` | `gregapi/fluid/FluidTankGT` / `gregtech/tileentity/multiblocks/MultiTileEntityTank` | **已本地化（已关闭，PR `#681`）**：空储罐与放大镜检视走 `gt.lang.pipe.stats.capacity`、`tooltip.gt6ce.tank.info.*`、`message.gt6ce.tank_inspection.*`；单/多方块非空储罐物品 tooltip 盛液状态行已迁移至 `tooltip.gt6ce.tank.*` |
| [#30](https://github.com/GregTech6CE/gt6-translation/issues/30) | 机器 GUI 进度箭头 `Recipes` 悬停提示 | `R1` | `gregapi/NEI_RecipeMap`（NEI 进度区域 `"Recipes"`） | **已本地化（已关闭，PR `#681`）**：`gt.lang.recipes` 已接入 `BasicMachineScreen`，机器 tooltip 冒号样式统一收口至 `tooltip.gt6ce.ui.label_colon` / `section_header` |
| [#33](https://github.com/GregTech6CE/gt6-translation/issues/33) | 工具 `Durability:` / `Level:` / `Melee Damage:` / `Mining Speed:` | `R1` | `gregapi/item/multiitem/MultiItemTool` | **已本地化（已关闭，PR `#681`）**：耐久、等级、挖掘速度、攻击速度走 `tooltip.gt6ce.tool_*`；近战伤害心数后缀已迁移至 `tooltip.gt6ce.tool_melee_damage.*` |
| [#34](https://github.com/GregTech6CE/gt6-translation/issues/34) | 覆盖板 `Not NBT sensitive!` | `R1` | `gregapi/cover/covers/Cover{FilterFluid,FilterItem,RetrieverItem,Logistics*}`（9 处重复字面量） | **已本地化（已关闭）**：`tooltip.gt6ce.cover.filter_nbt`（`不匹配 NBT 数据`）与 `tooltip.gt6ce.cover.filter_item_type` |
| [#35](https://github.com/GregTech6CE/gt6-translation/issues/35) | 泵 / 传送带 / 机械臂覆盖板 tooltip | `R1` | `gregapi/cover/covers/Cover{Pump,Conveyor,RobotArm}` | **已本地化（已关闭）**：`tooltip.gt6ce.cover.{pump_rate,item_rate,arm_rate,mode,source_slot,target_slot,pump_blocks,sneak_place}`（含 `.mb` 变体） |
| [#38](https://github.com/GregTech6CE/gt6-translation/issues/38) | 世界生成调试器 `Currently deletes a single Chunk, except for bottom most Bedrock and GT6 Ores` | `R1` | `gregtech/items/behaviors/Behavior_Worldgen_Debugger` | **已本地化（已关闭，PR `#681`）**：`gt.behaviour.worldgendebug.note` 与 `item.gt6ce.worldgen_debug_wand.tooltip` 已译，且 `gt.behaviour.worldgendebug` 旧译文偏差已同步修正 |
| [#39](https://github.com/GregTech6CE/gt6-translation/issues/39) | 食物 `Food:` / `Saturation:` 与气味/宠物粮提示 | `R1` | `gregapi/item/multiitem/food/FoodStat` | **已本地化（已关闭）**：201 条 `item.gt6ce.*.food` + `tooltip.gt6ce.sandwich.food` + `tooltip.gt6ce.food.{rotten,cat,dog}` |
| [#40](https://github.com/GregTech6CE/gt6-translation/issues/40) | 书本内容与作者（原 18 本手册） | `R3` / `R4` | `gregtech/loaders/b/Loader_Books` / `gregapi/util/UT`（写入原版成书 NBT） | **已本地化（已关闭，PR `#681`）**：旧成书与作者体系已移除，16 本 GuideME 手册标题走 `book.gt6ce.*.title`，`_zh_cn/manuals/` 剩余 15 本静态中文 Markdown 手册与索引已全部补齐 |
| [#41](https://github.com/GregTech6CE/gt6-translation/issues/41) | 火焰附加 ≥3 `(Autosmelt)`（及材料附魔提示） | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`TOOLTIP_ENCHANTS` 6 类附魔行及 `fireAspect >= 3` 追加 `"(Autosmelt)"`） | **已本地化（已关闭，PR `#681` / `#680`）**：材料图鉴（`AtlasPanel` 材料数据页）已补齐远程/弹药附魔（含多口径等级倍率对齐）与工具附魔 `fire_aspect >= 3` 自动烧炼标注，全走 `gt6ce.atlas.{enchantments,enchant_cat.*,enchant_level,enchant_level_sep,enchant_sep,enchant_autosmelt,ranged_enchantments,ammo_enchantments}` |
| [#42](https://github.com/GregTech6CE/gt6-translation/issues/42) | 子弹 `Bullet Damage: ... Hearts` | `R1` | `gregapi/item/prefixitem/PrefixItemProjectile#addInformation`（`"Bullet Damage: "`） | **已本地化（已关闭，PR `#681` / `#680`）**：确认不在子弹物品 tooltip 展示伤害，已统一迁入材料图鉴材料数据页并复用 `GunRules.bulletBaseDamage`，全走 `gt6ce.atlas.bullet_damage*`（后续若 `#580` 迁出枪械体系则一并迁出） |
| [#43](https://github.com/GregTech6CE/gt6-translation/issues/43) | 流体显示物品整块 tooltip（状态/温度/密度/黏度/警示等 20+ 行） | `R1` | `gregapi/item/ItemFluidDisplay` | **已本地化（已关闭）**：`gt6ce.fluid_display.*`（29 键，含 `.mb` 变体）与 `gui.gt6ce.fluid.amount_capacity` |
| **U-03** *(原 C)* | 材料物理属性明细行（`M: <K>  B: <K>  W: <kg>`）与热值括号 | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`contained` 明细行） | **已本地化（PR `#681`）**：标题行 `tooltip.gt6ce.{contained_materials,wire.contained_materials,fuel_value.label}`，物理明细行与热值括号已模板化至 `tooltip.gt6ce.material.*`、`tooltip.gt6ce.wire.*`、`tooltip.gt6ce.fuel_value.*` |
| **U-04** *(原 D)* | F3+H 提示与 `Material from <mod>` 来源行 | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`"Enable F3+H Mode..."` / `"Material from "` / `"Vanilla Material"`） | **已本地化**：`tooltip.gt6ce.f3h_hint`、`vanilla_material`、`material_from_{periodic_table,gt,mod,addon,addons}`、`foreign_material`、`wire.material_from` |
| **U-05** *(原 E)* | 材料工具简写属性 `Q: - S: - D:` | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`"Q: ... - S: ... - D: ..."`） | **已本地化**：`tooltip.gt6ce.tool_stats`、`gt6ce.atlas.tool_stats_compact`、`gt6ce.atlas.composition_entry` |
| **U-06** *(原 F)* | 多方块结构形成状态提示 | `R2` | `gregapi/tileentity/multiblocks/TileEntityBase10MultiBlockBase#onToolClick` | **已本地化（PR `#681`）**：多方块成型与放大镜结构诊断走 `message.gt6ce.multiblock.*` 与 `gt6ce.structure.diagnostic.*`，物流核心状态走 `message.gt6ce.logistics_core.*` |
| **U-07** *(原 G)* | 锅炉钙化 / 热值 / 引擎状态 / 流体管提示（含 `"/t"` 速率后缀） | `R1` / `R2` | `gregapi/data/LH#addEnergyToolTips`、`MultiTileEntityLargeBoiler`、`MultiTileEntityBoilerTank`、`MultiTileEntityEngineSteam`、`MultiTileEntityPipeFluid` | **已本地化（PR `#681`）**：锅炉/大锅炉/热交换器/引擎/避雷针检视走 `message.gt6ce.{boiler,large_boiler,engine}.*` 与 `tooltip.gt6ce.lightning_rod.*`；速率与温度上限后缀已模板化至 `tooltip.gt6ce.ui.*` |
| **U-08** *(原 H)* | 按钮 / 料斗 / 抽屉 / 过滤 / 覆盖板物流交互提示 | `R2` | `MultiTileEntity{ButtonAdvanced,Hopper,QueueHopper,DrawerQuad,Filter*}`、`Cover{ControllerRedstone,RobotArm,Logistics*}` | **已本地化（PR `#681`）**：既有 `message.gt6ce.{advanced_button,drawer,cover,panel}.*`、`gt6ce.filter.*`，漏斗/队列漏斗/组件与物流覆盖板已补齐 `message.gt6ce.{hopper,queue_hopper,cover,logistics_cover}.*` |
| **U-09** *(原 I)* | `CHAT_GREG` 聊天、客户端更新警告、死亡消息 | `R2` | `gregapi/data/CS`（`CHAT_GREG`）、`gregtech/GT_Client`、`gregapi/damage/DamageSource*` | **已本地化 / 未实现（无硬编码泄露）**：死亡消息全走 `death.attack.gt6ce.*`（22 键）；`CHAT_GREG` 彩蛋聊天与 1.7.10 更新警告未在 GT6CE 移植 |
| **U-10** *(原 J)* | 石头 / 探矿锤 / 齿轮箱 / 批量存储调试与玩笑提示 | `R2` | `MultiTileEntity{Rock,GearBox,MassStorage}` 与探矿锤交互 | **已本地化（PR `#681`）**：批量存储与转速表走 `message.gt6ce.{mass_storage,storage,meter}.*`；探矿锤与齿轮箱提示已迁至 `message.gt6ce.{prospect,gearbox}.*`（地表石头玩笑聊天未移植） |
| **U-12** *(原 L)* | 32 种矿脉指示花提示（`Indicates presence of...` / `* exists in Real Life`） | `R1` | `gregtech/blocks/plants/BlockFlowers{A,B}#addInformation` | **已本地化**：`tooltip.gt6ce.bedrock_flower.{indicates,real_life,deposit.*}`（17 键全已译） |
| **U-13** *(原 M)* | 传感器 / 长距离管道 / 地牢传送门读数 | `R2` | `MultiTileEntitySensorTE`、`MultiTileEntityLongDistancePipelineFluid`、`MultiTileEntityMiniPortal*` | **已本地化（PR `#681`）**：长距离管道与传送门主体走 `message/tooltip/jade.gt6ce.{long_distance,portal}.*`；传送门激活坐标已模板化至 `message.gt6ce.portal.*`（传感器平均采样聊天未移植） |
| **U-14** *(原 N)* | 数据棒 / 钥匙 / 模式切换提示 | `R1` / `R2` / `R3` | `UT.NBT#getDataToolTip`、`Behavior_{DataStorage*,Key,Spray_Foam,Remote}` | **已本地化（PR `#681`）**：USB/画布/钥匙主体走 `gt.tooltip.{usb,canvas}.*`、`tooltip.gt6ce.key.*`；远程激活器、电机转向、物品管道摘要、地图棒 `Map ID` 与地牢钥匙名已迁至 `message.gt6ce.{remote,motor,item_pipe}.*`、`tooltip.gt6ce.visual_document.*`、`item.gt6ce.dungeon_key.*`（喷漆泡沫体系已于 `5f9320322` 移除） |
| **U-17** *(原 Q)* | 反应堆配置 / 画布 / 复制机数据 / 跨模组图纸 / 书籍地图 / 打孔卡 / 合成蓝图描述 | `R1` / `R3` | `gregapi/util/UT.NBT#getDataToolTip`（实测 1.7.10 仅含上述 7 类，不含铁砧/坩埚配方卡） | **已本地化（PR `#681`）**：复制机数据与画布走 `gt.tooltip.{usb,canvas}.*`；JEI/EMI 教学与展示配方自定义名、地图 `Map ID` 与彩蛋掉落已迁至 `gt6ce.recipe.{hint,label}.*`、`tooltip.gt6ce.visual_document.*`、`item.gt6ce.spider_cookie`（书籍 USB 与打孔卡已于 `cb1259fae` 移除/未移植） |

---

### 2.2 对应玩法 / 体系已在 GT6CE 移除（3 条 Issue + 2 项 `U`）

| 编号 | 涉及文本 | 1.7.10 根因 | 1.7.10 上游语义锚点 | GT6CE 当前现状 |
|---|---|---|---|---|
| [#31](https://github.com/GregTech6CE/gt6-translation/issues/31) | 硬币模具 `(Doesn't work right now)` | `R1` | `gregtech/tileentity/tools/MultiTileEntityMoldCoinage` | **已移除（已关闭）**：硬币与硬币模具体系已整体移除（commit `76bf33196`） |
| [#32](https://github.com/GregTech6CE/gt6-translation/issues/32) | 硬币 `(Unique)` | `R1` | `gregtech/tileentity/placeables/MultiTileEntityCoin` | **已移除（已关闭）**：同上（commit `76bf33196`） |
| [#37](https://github.com/GregTech6CE/gt6-translation/issues/37) | 印刷页 `These Pages are Empty` | `R1` / `R3` | `gregapi/item/multiitem/behaviors/Behavior_PrintedPages` | **已移除（已关闭）**：旧印刷页与成书链在迁移至 GuideME 时整体移除（commit `cb1259fae`） |
| **U-01** *(原 A)* | 材料词典书生成器（每本 50+ 页，约 400 行硬编码标签） | `R3` | `gregapi/util/UT.Books#{addMaterialDictionary,createMaterialDictionary}`（作者 `"Material Dictionary Foundation"`） | **已移除**：`dusty_material_dictionary`、`loot_chest_matdicts` 及旧版成书体系已在 `cb1259fae` 整体移除，手册与合金信息迁入 GuideME |
| **U-02** *(原 B)* | 22 个材料散文描述 `mDescription` | `R1` / `R3` | `gregapi/data/MT`（`Redstone`、`Ag`、`Cu` 等 22 处 `mDescription` 赋值，仅由词典书消费） | **已移除**：`GTMaterial` 从未引入 `mDescription` 字段，其唯一载体材料词典书亦已于 `cb1259fae` 移除 |

---

### 2.3 GT6CE 当前未实现对应功能或提示行（1 条已确认不补回 + 3 项 `U`）

> 说明：以下条目在 GT6CE 中**不会泄露英文硬编码**，原因是 GT6CE 当前未移植对应功能，或已确认不再渲染对应提示行。

| 编号 | 涉及文本 | 1.7.10 根因 | 1.7.10 上游语义锚点 | GT6CE 当前现状 |
|---|---|---|---|---|
| [#23](https://github.com/GregTech6CE/gt6-translation/issues/23) | 矿物 `Source of: ` | `R1` | `gregapi/GT_API_Proxy_Client#onItemToolTip`（`mSourceOf` 列表 `"Source of: "`） | **已确认不补回（已关闭 `not planned`）**：矿石 tooltip 已显示化学式、F3+H 成分与粉碎/磨粉目标（`crushing_result` / `pulver_result`），并在材料图鉴展示副产物与产线，不补回 `Source of:` 行 |
| **U-11** *(原 K)* | 蜜蜂遗传学属性提示（基因/温湿度/寿命/效率/作息/天气等） | `R1` | `gregtech/items/MultiItemBumbles#{addAdditionalToolTips,getFlowerTooltip}` | **未实现该提示行**：物种名、风味描述与蜂箱气候读数（`message.gt6ce.bumbliary.climate`）已本地化，但大黄蜂物品未渲染遗传学属性 tooltip（另见 GT6CE [#581](https://github.com/GregTech6CE/GregTech6/issues/581)） |
| **U-15** *(原 O)* | 旧版能量装甲模块提示（`Tier:` / `Rebreather` / `Solarpanel` 等） | `R1` | `gregapi/old/GT_EnergyArmor_Item#addInformation` | **未实现**：GT6CE 从未移植该 GT4/GT5 遗留旧类（现有防辐射服已本地化为 `gt.tooltip.radiation_suit`） |
| **U-16** *(原 P)* | 尖刺方块功能与伤害说明提示 | `R1` | `gregtech/blocks/tool/BlockSpike{Fancy,Metal,Sharp,Steel,Super}#addInformation` | **未实现该提示行**：方块名与死亡消息（`death.attack.gt6ce.spike*`）已本地化，但尖刺方块物品未渲染功能说明 tooltip |

---

## 三、GT6CE 全仓审计与闭环汇总

截至基线 `79d8b54ee`（[GregTech6CE/GregTech6#681](https://github.com/GregTech6CE/GregTech6/pull/681) 合入）：

1. **语言文件与主流界面**：`en_us.json`（14,257 键）、`zh_cn.json`（14,302 键）与 `ja_jp.json`（14,257 键）均已同步补齐新增 180 键；`compat/{emi,jei,jade,guideme}` 与 `client/gui/` 均已完整本地化。
2. **GT6CE `#678` 全部批次已闭环（已关闭）**：
   - **Batch 1（`B1-1`–`B1-5`）**：客户端 tooltip 混拼、服务端交互聊天、便携扫描仪/作物分析仪/远程激活器/物品管道诊断、JEI/EMI 展示配方与 NBT 物品名，以及物理明细/速率/温度/坐标模板化全部清零并补齐三语与回归单测。
   - **Batch 2（`B2-1`）**：GuideME `_zh_cn/manuals/` 剩余 15 本静态手册中文 Markdown 全部补齐。
   - **`P3` 边缘项**：内置资源包/数据包元数据（`pack.gt6ce.*`）、tooltip 冒号标签模板（`tooltip.gt6ce.ui.label_colon` / `section_header`）与 `gt.behaviour.worldgendebug` 旧译文偏差已同步收口。
3. **GT6CE `#680` 材料图鉴补齐已闭环（已关闭）**：
   - `AtlasPanel` 拆分为「图鉴 / 材料数据」双页签，补齐远程与弹药附魔（口径倍率与 `MaterialToolEnchantments` 共享）、工具 `fire_aspect >= 3` 自动烧炼标注、基于 `GunRules.bulletBaseDamage` 的子弹基础伤害，以及组成行与多等级分隔符翻译模板（`gt6ce.atlas.composition_entry` / `gt6ce.atlas.enchant_level_sep`）。
4. **遗留边界**：GT6 1.7.10 原版中的上述 39 项属于上游源码/NBT 限制，保持按文档归档，不对 1.7.10 原版做字节码补丁；GT6CE 侧既有台账项已全部闭环。
