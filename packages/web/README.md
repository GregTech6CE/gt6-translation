# `@gt6tg/web`

只读多语言可解释翻译 REPL（纯 Vue 3 + 原生语义化控件 + 浏览器 Dedicated Worker），面向静态托管（如 GitHub Pages）与本地零写入溯源分析。

## 核心特性

- **完全静态、零跨包源码耦合、零重型 UI 框架运行时依赖**：所有解析、索引、生成、溯源与对比均在 Dedicated Web Worker 中运行，主线程零大语料解析；不再内置 `packages/node/project.jsonc`。
- **3 级解耦数据源（`src/data/sources.ts`）**：
  - **Tier 1 · GitHub Raw 实时拉取**：支持 `raw.githubusercontent.com` 与 `cdn.jsdelivr.net` 镜像，支持仅拉取 GT6CE 实时 `en_us`/`zh_cn`/`ja_jp`（无 KB 独立模式），也可按需绑定 `knowledge/*` 与 `corpus/gt6-1.7.10/*`。
  - **Tier 2 · 自定义 Raw URL 与本地文件拖放**：经 `ArrayBuffer` `Transferable` 零拷贝传入 Worker 内存。
  - **Tier 3 · 轻量内置示例（`< 30 KB`）**：离线与首屏开箱即用，覆盖 GT6CE `NameExpr` AST、特殊形态别称、中文消重 vs 日文零消重、Mojang 时期词与 `excludeSubstrings` 保护、`zh_tw` 地区变体、GT6 1.7.10 五层流水线、遗留 Pattern `LIT/LEX/REDUCE/EMIT` trace 与第三方附属开关。
- **双维度多语言**：界面语言（`zh-CN` / `en-US` / `ja-JP`）与目标翻译语种（`zh_cn` / `ja_jp` / `zh_tw` / `en_us`）独立切换。

## 常用脚本

```bash
cd packages/web
npm run dev           # Vite 本地开发服务器
npm run preview       # 本地静态预览 dist/
npm run typecheck     # vue-tsc 类型检查
npm test              # 单元测试（i18n / 3-tier data sources / structuredClone Worker 桥接）
npm run build         # 生产静态构建 dist/（供 GitHub Pages 部署）
npm run build:node    # Node 同源托管构建 dist/
npm run lint          # oxlint
npm run format:check  # oxfmt --check
```
