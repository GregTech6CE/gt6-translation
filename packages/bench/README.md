# `@gt6tg/bench`

仓库内可复现性能基准套件（#57），用于在同一语料与统一统计口径下对比：

- **Track A（现代声明式引擎）**：`generateGt6Lang`（GT6 1.7.10 知识库 5 阶段合成，含/不含附属）与 GT6CE `NameExpr` AST 批量求值（`en_us` / `zh_cn` / `ja_jp`）。
- **Track B（Legacy `.lang` 替换引擎族）**：`pattern`、`stream`、`forward`、`auto`（Node 主线程 + Node `worker_threads`）。
- **C++ Legacy 可选对照**：存在本地 `packages/legacy/build-rush/Release/GT6TG.exe` 时自动在临时输出目录运行并校验 parity；无原生二进制时显式记为 `skipped: no-native-binary`。
- **Browser Dedicated Worker**：统一 JSON schema 预留并在 Playwright 浏览器验收阶段填充实测数据。

## 命令

```bash
npm --prefix packages/bench run typecheck
npm --prefix packages/bench run lint
npm --prefix packages/bench run format:check
npm --prefix packages/bench test
npm --prefix packages/bench run bench -- --runs=3 --warmup=1 --out=results/latest.json
npm --prefix packages/bench run bench -- --compare results/before.json results/after.json
```
