# GregTech6 汉化工程速查指南

本仓库是 GregTech 6 多目标汉化（1.7.10 原版 GT6、GT6CE 等）的术语知识库与生成工具链。

## 知识库覆盖边界（先看这里）

- **`knowledge/` 当前已纳管**：
  - `knowledge/materials.jsonl`：全部材料规范名、化学符号、组成、出处与语言键映射；
  - `knowledge/glossary.jsonl` & `knowledge/glossary-derivations.json`：矿辞形态前缀（`prefix`）、等级词（`tier`）、修饰词（`affix`）、多参数/域特化模板与部分 UI 词；
  - `knowledge/entities.jsonl`：跨端共享的非模板实体名词（机器/多方块、覆盖板、工具、独立物品、方块、配方类别、页签、流体）；
  - `knowledge/mojang-eras.json`：多时期 Mojang 官方简体中文译名档位（`mc-1.7.10` / `mc-1.12.2` / `mc-1.20.1+`）。
- **`corpus/gt6-1.7.10/`**：1.7.10 纯净英文源（由 `extract:gt6` 无头提取）、1.7.10 专属静态覆盖层（`overlay.lang`）及冻结第三方附属叠加层（`addons/*.lang`）。

## 常用命令（一律走 CLI，无需裸读大 JSONL）

在仓库根或 `packages/node` 下执行：

```bash
# 紧凑单行查词（优先使用，避免直接读取整个 materials.jsonl）
npm --prefix packages/node run kb:query -- --compact <关键词>

# 知识库严格门禁（schema、撞车、排序、引用）
npm --prefix packages/node run kb:validate -- --strict

# 键守恒对账（本地自动探测兄弟目录 ../GregTech6CE）
npm --prefix packages/node run kb:reconcile

# GT6CE zh_cn.json 漂移校验与增量同步
npm --prefix packages/node run kb:sync-gt6ce -- --check
npm --prefix packages/node run kb:sync-gt6ce -- --write

# 无头提取 GT6（1.7.10）纯净英文 GregTech.lang（需本机 Java 8 + javac）
npm --prefix packages/node run extract:gt6 -- --jar <path/to/gregtech.jar>

# 知识库驱动生成 GT6（1.7.10）多时期汉化（可选 --addons all 叠加冻结第三方附属）
npm --prefix packages/node run generate:gt6 -- --era mc-1.7.10
npm --prefix packages/node run generate:gt6 -- --era mc-1.7.10 --addons all
```

## 写入与校验守则

- `packages/legacy/` 保持只读，不通过 Node CLI 或脚本直接改写；生成产物统一落盘在 `packages/node/dist/`。
- `materials.jsonl` 与 `glossary.jsonl` 严格按 `id` ASCII 字典序排列；标记 `manual:*` 的记录禁止批量脚本静默覆写。
- 更多字段规范与架构细节见 [`docs/materials/README.md`](docs/materials/README.md) 与 [`README.md`](README.md)。
