# 材料知识库（人工入口）

本目录只保留这一份人工说明。阶段一材料词条与派生配置的**单一事实源**在 `knowledge/`，不再入库任何手工维护或派生的 Markdown 大表；需要表格阅读视图时，可用 `kb render-md` 按需导出至 `packages/node/dist/materials/`（不纳入 Git 跟踪）。

## 数据文件

| 文件 | 内容 |
| --- | --- |
| `knowledge/materials.jsonl` | 材料记录，每行一条按 `id` 字典序稳定排列；记录准入锁、语言键、完整英中规范名、化学符号、类别、形态、组成、出处、形态变体与 GT6/GT6CE 落点 |
| `knowledge/material-derivations.json` | 规则派生材料族（反物质镜像、系统命名元素、任意占位、试剂 Y 系列、带质量数的同位素）、内部占位与彩蛋键，以及阶段一冻结的修饰词/等级词清单（`deferredModifiers`） |

对应的机器可读契约在 `knowledge/schemas/`：

- `material.schema.json`：`MaterialRecord`
- `material-derivations.schema.json`：`MaterialDerivationsConfig`

## 字段要点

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

## 操作闭环

```bash
# 门禁：schema、键冲突、反循环出处、残缺链接、未还原转义、中文撞车、悬空引用与派生正则
(cd packages/node && npm run kb:validate)

# 双端对账：materials.jsonl + material-derivations.json 100% 覆盖 GT6（gt.material.*）与当前检出的 GT6CE（material.gt6ce.*）
# 不传 --gt6ce 时自动查找兄弟目录 ../GregTech6CE；显式传 --gt6ce 时按当前工作目录解析相对路径
(cd packages/node && npm run kb:reconcile)
(cd packages/node && npm run kb:reconcile -- --gt6ce ../../../GregTech6CE/core/src/main/resources/assets/gt6ce/lang/en_us.json)

# 检索：按 id / 英文 / 中文 / 化学符号 / 语言键查材料全貌
(cd packages/node && npm run kb:query -- 三元金属)

# 按需导出阅读视图（仅写入 packages/node/dist/materials/，总览为 index.md，不入库）
(cd packages/node && npm run kb:render-md)
```

`kb reconcile` 在 `unaccounted > 0` 或 `duplicatedKeys > 0` 时返回退出码 `1`。

## 数据来源

- `packages/legacy/workplace/en/GregTech.lang`、`fixtures/legacy-golden/zh/GregTech.lang`：GT6 材料键与英中语料。
- `GregTech6CE/core/src/main/resources/assets/gt6ce/lang/en_us.json`、`zh_cn.json` 及材料目录源码：GT6CE 材料键、短符号键与组成。
- `GregTech6CE/docs/decisions/parity/material-removal.md`：GT6CE 停注材料与数值 ID。
- `_reference/GregTech6-Original/src/main/java/gregapi/data/MT.java`：原版 GT6 材料定义、化学配比、别名与精确行号。
- 外部信源：Wikipedia、GTNH 百科与汉化仓、MC百科、FTB Wiki、Fandom、huijiwiki、术语在线及各源模组仓库；详见 `.agents/skills/wtf-material/sources/`。
