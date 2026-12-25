# 知识库（人工入口）

本目录只保留这一份人工说明。阶段一材料词条与阶段二规则术语的**单一事实源**都在 `knowledge/`，不再入库任何手工维护或派生的 Markdown 大表；需要表格阅读视图时，可用 `kb render-md` 按需导出至 `packages/node/dist/materials/`（包含 `index.md`、各分类材料表与 `glossary.md`，不纳入 Git 跟踪）。

## 数据文件

| 文件 | 内容 |
| --- | --- |
| `knowledge/materials.jsonl` | 阶段一材料记录，每行一条按 `id` ASCII 字典序稳定排列；记录准入锁、语言键、完整英中规范名、化学符号、类别、形态、组成、出处、形态变体与 GT6/GT6CE 落点 |
| `knowledge/material-derivations.json` | 规则派生材料族（反物质镜像、系统命名元素、任意占位、试剂 Y 系列、带质量数的同位素）与内部占位/彩蛋键；阶段一原冻结的 19 组修饰词/等级词已全量迁入 `glossary.jsonl` |
| `knowledge/glossary.jsonl` | 阶段二规则术语记录，每行一条按 `id` ASCII 字典序稳定排列；覆盖矿辞形态前缀（`prefix`）、修饰词（`affix`）、等级词（`tier`）与关联 UI 术语（`ui`），记录准入锁、构词模板 `pattern`、尾字消重契约 `dedupSuffix` 与源码行链接 `opRef` |
| `knowledge/glossary-derivations.json` | 规则术语排除表、多参数模板与域特化模板配置：逐键列出未启用/历史残留/外模组兼容前缀（`excludedPrefixes`），登记 GT6CE 多参数拼接模板（`multiArgTemplates`，如 `block.gt6ce.stone`、`block.gt6ce.ore_hosted` 及其宿岩特化键）与 5 域特化模板（`domainTemplates`，`<baseKey>.<domain>`），并分组登记非前缀包装模板（`excludedTemplates`）与非线缆/管道部件标签（`excludedTagParts`） |

结构契约的单一定义源在 `@gt6tg/core`（不再维护手写 JSON Schema 副本）：

- `packages/core/src/kb/types.ts`：TypeScript 类型定义（`MaterialRecord`、`MaterialDerivationsConfig`、`GlossaryRecord`、`GlossaryDerivationsConfig`）
- `packages/core/src/kb/schema.ts`：Zod 运行时校验 schema 与编译期类型一致性断言

## 字段要点

### 材料记录（`materials.jsonl`）

- `id`：由 GT6 权威语言键（`gt.material.*` 优先，无则取 GT6CE 键）小写派生；同键分拆或异态变体附限定后缀（如 `moon-rock`、`hydrochloricacid-gas`、`oxygen-liquid`、`helium-plasma`、`nitrogen-plasma`）。
- `admission`：必填静态准入溯源锁，取值为 `rule:consensus`、`rule:consensus-alias`、`rule:wood-trim`、`rule:dye-mojang`、`rule:orthographic-merge`、`manual:#61`、`manual:#62`、`manual:#63`、`manual:#64`；标为 `manual:*` 的词条禁止被后续批量脚本静默覆写。
- `keys.{gt6,gt6ce,gt6w}`：逐条列出完整语言键，不得使用 `<br>` 或空白拼接。
- `en.canonical` / `zh.canonical`：直接存储完整规范名，不拆分后缀字段；`zh.canonical` 不得含顿号 `、` 或占位元信息，全大写专有缩写（如 `TNT`）允许与英文一致。
- `symbol`：可选结构化源码化学符号 `{ gt6?, gt6ce? }`，下标均使用真实 Unicode 下标字符（如 `UF₆`）。
- `composition`：可选结构化非占位组成 `{ formula, source, gt6?, note? }`；木材统一近似式、砖类陶瓷占位与未知空值省略整体字段。
- `zh.legacy[]`：带单值 `source` 与 `status`（`legacy` / `rejected` / `proposed`）的历史或候选译名数组。
- `variantOf` / `seeAlso` / `allowSameZhReason`：同一物质的不同物理形态（如液态盐酸与气态氯化氢、氧气与液氧、氦气与氦等离子体）拆为独立记录并通过 `variantOf` 指向主材料；多义词消歧与同族关联用 `seeAlso` 互指；允许共用同一中文规范名时必须在各方填写 `allowSameZhReason`。
- `origin`：`kind` 取 `real-world`/`minecraft`/`mod`/`fiction`/`gt6`/`unknown`，`evidence` 取 `verified`/`inferred`/`unknown`，`urls` 仅放外部首创信源，禁止引用 `MT.java` 或主仓根地址。
- `targets`：`numericId`（多词条分拆或 `variantOf` 派生时仅主 `OreDictMaterial` 填写；粒子表 `AM.java` 注册项如 `positron` 亦可填写其权威数值 ID）、`modTag`、`mtRef`（指向原版 `MT.java` 或反物质/粒子表 `AM.java` 的精确行号链接；`variantOf` 异态变体与 `dye-*` 染料词条指向对应母材料/基色定义行）与 `gt6ce` 收录状态（`active`/`removed`/`renamed`/`legacy-only`）。

### 规则术语（`glossary.jsonl`）

- `id`：稳定 kebab-case 标识（如 `prefix-ore-small`、`prefix-wire-gt01`、`modifier-reinforced`、`ui-pipe-stepsize`），在 `glossary.jsonl` 中唯一并按严格 ASCII 字典序排列。
- `admission`：必填静态准入溯源锁，取值为 `rule:consensus`、`rule:modifier-consensus`、`rule:prefix-consensus`、`manual:#63`、`manual:#66`、`manual:#67`、`manual:#68`。
- `domain`：`prefix`（形态前缀）、`affix`（修饰词缀）、`tier`（等级词）、`mechanic`、`ui`、`unit`。
- `pattern`：可选构词模板 `{ en?, zh }`（如 `{mat}晶棒`、`贫瘠{mat}矿石`、`1x{mat}导线`、`粗{mat}`），供下游语料生成与审计消费。
- `dedupSuffix`：可选尾字消重数组（如矿石系 `["矿"]`、粉末系 `["粉"]`、岩石碎块系 `["岩石"]`），防止拼接 `{mat}` 时出现叠字；前缀构式（如 `粗{mat}`）不挂尾字消重。
- `opRef`：可选原版 GT6 源码定义行链接（指向 `OP.java#L...` 或 `MT.java#L...`）。

## 操作闭环

```bash
# 门禁：schema、键冲突（含跨表）、ASCII 排序、反循环出处、残缺链接、未还原转义、中文撞车、悬空引用与派生正则
(cd packages/node && npm run kb:validate -- --strict)

# 双端对账：材料域（gt.material.* / material.gt6ce.*）与术语域（oredict.prefix.*、GT6CE 参数化模板与部件/形态标签、#11 stepsize）双 100% 键守恒
# 不传 --gt6ce 时自动查找兄弟目录 ../GregTech6CE；显式传 --gt6ce 时按当前工作目录解析相对路径
(cd packages/node && npm run kb:reconcile)
(cd packages/node && npm run kb:reconcile -- --gt6ce ../../../GregTech6CE/core/src/main/resources/assets/gt6ce/lang/en_us.json)

# 检索：按 id / 英文 / 中文 / 化学符号 / 语言键查材料与术语全貌
(cd packages/node && npm run kb:query -- 三元金属)
(cd packages/node && npm run kb:query -- 贫瘠矿石)

# 按需导出阅读视图（仅写入 packages/node/dist/materials/，含 index.md 与 glossary.md，不入库）
(cd packages/node && npm run kb:render-md)
```

`kb reconcile` 在任一目标集出现 `unaccounted > 0` 或 `duplicatedKeys > 0` 时返回退出码 `1`。

## 数据来源

- `packages/legacy/workplace/en/GregTech.lang`、`fixtures/legacy-golden/zh/GregTech.lang`：GT6 材料/前缀/UI 键与英中语料。
- `GregTech6CE/core/src/main/resources/assets/gt6ce/lang/en_us.json`、`zh_cn.json` 及材料目录源码：GT6CE 材料、形态模板与部件/形态标签键。
- `GregTech6CE/docs/decisions/parity/material-removal.md`：GT6CE 停注材料与数值 ID。
- `_reference/GregTech6-Original/src/main/java/gregapi/data/MT.java` 与 `OP.java`：原版 GT6 材料与矿辞前缀定义、倍率、化学配比与精确行号。
- 外部信源：Wikipedia、GTNH 百科与汉化仓、MC百科、FTB Wiki、Fandom、huijiwiki、术语在线及各源模组仓库；详见 `.agents/skills/wtf-material/sources/`。
