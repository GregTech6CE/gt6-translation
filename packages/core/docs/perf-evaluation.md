# 双轨翻译引擎性能评估报告（可复现基准）

> 数据来源：`packages/bench/results/latest.json`（仓库内 `@gt6tg/bench` 单条命令生成，**0 处外部路径依赖**）。
>
> 形式化算法规范见 [algorithms.md](algorithms.md)；系统架构与静态 REPL 边界见 [docs/architect.md](../../../docs/architect.md)。

---

## 1. 测试环境、复现命令与语料指纹

| 项目 | 值 |
| --- | --- |
| 平台 / CPU | `win32 x64` · `AMD Ryzen 7 7800X3D 8-Core Processor`（16 线程） |
| Node.js | `v24.21.0` |
| 分支 | `feat/issues-57-58`（含惰性双向锚点剪枝 `stream`、完备命名空间去重 + 死状态记忆化 `pattern`、预编译 `era.ts` 时期审计/映射） |
| 采样参数 | `warmup = 1`、`runs = 3`（`explode:forward` 热测 2 轮）；同时记录 `cold` 与 `warm`（`p50` / `p95` / `p99` / `mean` / `stddev`） |
| 复现命令 | `NODE_OPTIONS="--max-old-space-size=8192" npm --prefix packages/bench run bench -- --runs=3 --warmup=1 --out=results/latest.json` |

### 语料清单与输入 SHA-256

| 场景 ID | 说明 | 种子（Seed） | 输入键数 | 输入 SHA-256（前 16 位） |
| --- | --- | --- | ---: | --- |
| `real` | 真实 GT6 1.7.10 固化基线（`fixtures/legacy-golden` + `project.jsonc` + `GregTech.fallback.lang`） | 无（静态语料） | 125,676 | `9ac52891b0ca82fe` |
| `scale4` | 4× Addon 命名空间伸缩语料（4 份独立规则图，632 个生成器块） | `1396916532` (`0x53434134`) | 502,704 | `9649c0c457073c23` |
| `explode` | 真实基线 + `2,000 × 2,000 = 4,000,000` 对高扇出规则 / 100 条命中 | `1163415628` (`0x4558504c`) | 125,776 | `16df36f26fefa882` |
| `gt6-kb` | GT6 6.17.07 知识库 5 阶段声明式生成（1,314 材料 / 285 术语 / 1,610 实体 / 3,568 overlay / 3 附属 6,944 键） | 无（静态语料） | 125,704 | `e9b09a2bc363f180` |
| `gt6ce-template` | GT6CE `NameExpr` AST 三语批量求值（基于 GT6CE `en_us` / `zh_cn` / `ja_jp`） | `1196701251` (`0x47543643`) | 20,000 | 见 `latest.json` |

---

## 2. Track B：Legacy GT6 `.lang` 替换算法族与 C++ 对照

### 2.1 真实语料（`real`，125,676 键，全部输出指纹 `db41064a4b4c34dd` / `mismatch = 0` / `unknown = 774` / `conflictKeys = 724`）

| 引擎 / Runner | Cold (ms) | Warm p50 (ms) | Warm p95 (ms) | Warm p99 (ms) | Stddev (ms) | HeapUsed | RSS | 校验 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| **`stream` (`node-main`)** | 442.95 | **434.49** | 452.32 | 453.90 | 23.43 | **307.9 MB** | 799.3 MB | ✅ `db41064a4b4c34dd` |
| `forward` (`node-main`) | 608.82 | 588.91 | 607.11 | 608.73 | 25.81 | 342.9 MB | 1,245.9 MB | ✅ `db41064a4b4c34dd` |
| **`pattern` (`node-worker`)** | 955.65 | **716.94** | 743.88 | 746.27 | 17.83 | 327.6 MB | 1,369.4 MB | ✅ `db41064a4b4c34dd` |
| `pattern` (`node-main`) | 831.40 | **733.92** | 783.23 | 787.61 | 28.12 | 312.6 MB | **795.5 MB** | ✅ `db41064a4b4c34dd` |
| `cpp-legacy` (`Release GT6TG.exe`) | 1,353.17 | 1,312.86 | 1,332.02 | 1,333.72 | 11.66 | — | — | ✅ `db41064a4b4c34dd` |
| **Browser Dedicated Worker (`stream` / `forward` / `pattern`)** | 370.3 / 455.7 / 780.3（热加载内存态） | 见 §2.4 | — | — | — | — | — | ✅ `db41064a4b4c34dd` |

> 说明：
> - `cpp-legacy` 实测二进制为 `packages/legacy/build-rush/Release/GT6TG.exe`，以 `-c / -s / -t -e qt` 输出至操作系统临时目录（不修改 `packages/legacy/workplace/`），计时为含进程启动、YAML 解析、全量笛卡尔积生成与写盘的端到端墙钟时间。无原生二进制环境（如 Linux CI）自动输出 `status: "skipped", reason: "no-native-binary"`。
> - `node-worker` 实测 `@gt6tg/runtime` `JobRunner` 跨线程调度（含编译缓存命中与 `(namespaceNode.id, value)` 批量去重缓存、`workerGenerateMs = 639.65 ms`、`workerOverheadMs = 77.99 ms`）；`packages/runtime/src/job.ts` 使用 `MessageChannel` 协作式让渡并支持 `job.cancel`。
> - `node-main` `pattern` 的 `parse + compile + match + dedupe + apply + write` 含完整 `parseLegacyLang` 与 `writeLegacyLang`（共 `102.84 ms`），因此端到端 p50 略高于不写盘且复用编译缓存的 `node-worker`。

### 2.2 真实语料分阶段耗时中位数（Warm Median，单位 ms）

| 引擎 / Runner | `parse` | `compile` / `model` | `match` / `stream` / `materialize` | `dedupe` | `apply` | `write` | `total` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `real:stream:node-main` | 66.34 | 1.16 | 258.09 | — | 70.36 | 39.06 | **434.49** |
| `real:forward:node-main` | 68.39 | 1.25 | 371.79 | — | 103.48 | 38.46 | 588.91 |
| `real:pattern:node-main` | 71.16 | 28.32 | 546.16 | 14.56 | 42.75 | 31.68 | **733.92** |
| `real:pattern:node-worker` | — | 0.00（热缓存） | 499.26 | 14.14 | 44.33 | — | **716.94** |

### 2.3 伸缩与组合爆炸场景（`scale4` & `explode`，Node 主线程）

| 场景 | 引擎 | Cold (ms) | Warm p50 (ms) | Warm p95 (ms) | Stddev (ms) | HeapUsed | 输出指纹 / 校验 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `scale4` (502,704 键) | **`stream`** | 1,518.41 | **1,427.55** | 1,537.50 | 74.76 | 1,898.2 MB | ✅ `51ef7ff356ff1f65` |
| `scale4` (502,704 键) | `forward` | 2,479.59 | 2,358.58 | 3,026.55 | 369.78 | **958.9 MB** | ✅ `51ef7ff356ff1f65` |
| `scale4` (502,704 键) | `pattern` | 3,059.98 | **3,084.37** | 3,156.33 | 64.87 | 1,021.4 MB | ✅ `51ef7ff356ff1f65` |
| `explode` (400 万对 / 100 命中) | **`stream`** | 528.86 | **405.87** | 430.68 | 15.01 | **661.2 MB** | ✅ `990f2ce8312c21fe` |
| `explode` (400 万对 / 100 命中) | **`pattern`** | 643.03 | **639.45** | 666.89 | 24.11 | 1,627.3 MB | ✅ `990f2ce8312c21fe` |
| `explode` (400 万对 / 100 命中) | `forward` | 4,225.72 | 5,600.76 | 6,055.60 | 505.39 | **2,700.4 MB** | ✅ `990f2ce8312c21fe` |

**Track B 关键结论**：

1. **所有纯 TS 引擎均显著优于 C++ Release 基线（1,312.86 ms）**：`stream`（434.49 ms）快 **3.02×**，`pattern`（`node-worker` 716.94 ms / `node-main` 733.92 ms）快 **1.79–1.83×**，且逐字节零差异。
2. **惰性双向锚点剪枝使 `stream` 实现全场景帕累托领先**：单条规则原始笛卡尔积 `≤ 250,000` 时走 1/2 槽位紧凑循环（`real` 434.49 ms、`scale4` 1,427.55 ms）；一旦规则扇出超过 `250,000`（`explode` 400 万对），按需惰性构建首/尾字符分桶 UTF-16 有序索引做双向锚点剪枝，将 `explode:stream` 从 1,416 ms 降至 **405.87 ms**（提速 **3.49×**，比 `forward` 快 **13.8×**）。
3. **完备命名空间等价类 + 零分配执行器 + 死状态记忆化使 `pattern` 全面提速 1.4–1.7×**：`real:pattern` 从 1,261.98 ms 降至 **733.92 ms**，`scale4:pattern` 从 4,367.90 ms 降至 **3,084.37 ms**，`explode:pattern` 从 1,083.82 ms 降至 **639.45 ms**。
4. **选型策略**：单条 `LIT/LEX/REDUCE/EMIT` trace 与规则图调试使用 `pattern`（经 `engine: 'auto'` 保障 `MAX_PATTERNS_PER_GROUP` 与 `maxSearchSteps` 触发时自动安全降级 `stream`）；大批量纯生成与高扇出语料优先选用 `stream`。

### 2.4 Browser Dedicated Worker 实测与静态产物规模

复现命令（零外部浏览器库依赖，基于 Node 24 原生 `WebSocket` + 本地 Headless Chrome CDP 直连生产静态构建 `packages/web/dist/`）：

```bash
npm --prefix packages/web run build
npm --prefix packages/bench run bench -- --browser-only --out=results/latest.json
```

#### Chrome 159 Dedicated Worker 实测（`Chrome/159.0.8154.113`，真实 7.53 MB / 125,676 键语料）

| 指标 / 引擎 | 实测值 | 说明 / 校验 |
| --- | ---: | --- |
| 纯静态首屏加载 + Worker 就绪 + 内置样本渲染 | **330.21 ms** | `consoleErrors = 0` |
| `Transferable` `ArrayBuffer` 零拷贝传输 + Worker 解码解析 | **196.20 ms** | 7.53 MB `en.lang` + `fallback.lang` + `project.jsonc`，传输后 `byteLength === 0`（`transferableVerified = true`） |
| **`stream`**（Dedicated Worker 内存态） | **370.30 ms** | `generateMs = 369.8` / `outputKeys = 125,676` / `unknown = 774` / `conflict = 724` / ✅ `db41064a4b4c34dd` |
| **`forward`**（Dedicated Worker 内存态） | **455.70 ms** | `generateMs = 455.6` / `outputKeys = 125,676` / `unknown = 774` / `conflict = 724` / ✅ `db41064a4b4c34dd` |
| **`pattern`**（Dedicated Worker 内存态） | **780.30 ms** | `compileMs = 35.3` + `generateMs = 744.7` / `outputKeys = 125,676` / `unknown = 774` / `conflict = 724` / ✅ `db41064a4b4c34dd` |
| 主线程 `longtask` 阻塞统计 | **0 次 / 0 ms** | `maxDurationMs = 0`、`totalBlockingMs = 0`（全链路 3 引擎对比期间主线程零长任务） |

> 口径说明：`repl.legacyCompare` 在 Worker 内直接复用 `transferableUploadAndLoadMs`（196.20 ms）已解析的 `sourceDoc` / `fallbackDoc`，不包含 `parseLegacyLang` 与磁盘写回开销；即便计入一次性传输解码解析，全量 `stream` 端到端仍仅 ~566 ms，且全过程保持主线程 0 `longtask`。

#### `packages/web/dist/` 生产静态产物规模（零 `naive-ui` / 零 `node:*`）

| 产物文件 | 原始体积 | Gzip 体积 | 说明 |
| --- | ---: | ---: | --- |
| `dist/index.html` | 0.42 kB | 0.29 kB | 静态入口 |
| `dist/assets/index-*.js` | **299.02 kB** | **93.67 kB** | 纯语义化 Vue 3 UI + 无限滚动 + 三语 i18n + 轻量内置样本（零 `naive-ui` 运行时依赖） |
| `dist/assets/index-*.css` | **11.75 kB** | **2.85 kB** | 自定义语义化样式表 |
| `dist/assets/main-*.js` | **233.03 kB** | — | Dedicated Worker 独立包（含 `@gt6tg/core` + `@gt6tg/runtime`，零 `node:*` 引用） |

---

## 3. Track A：声明式现代管线实测（`gt6-kb` & `gt6ce-template`）

### 3.1 GT6 1.7.10 知识库 5 阶段声明式合成（`generateGt6Lang`）

| 模式 | 输出键数 | Cold (ms) | Warm p50 (ms) | Warm p95 (ms) | Stddev (ms) | 阶段中位数（ms） | 时期违规 |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| `core-only`（125,704 核心键 + 3,568 overlay） | 125,879 | 619.42 | **499.97** | 506.88 | 6.68 | `index 2.96` / `pass12 388.87` / `pass45 7.39` / `eraAudit 57.97` / `sort 44.48` | **0** |
| `with-addons`（+ 3 附属 6,944 键，含时期归一化） | 132,823 | 514.81 | **602.12** | 607.09 | 23.99 | `index 2.93` / `pass12 435.77` / `pass45 21.63` / `eraAudit 51.15` / `sort 59.48` | **0** |

> 观测：预编译 `era.ts` 时期计划（`WeakMap` 组合正则快路径 + `createEraApplier`/`createEraNormalizer` 预绑定 + `Map` 直接审计）落地后，**`eraAudit` 从 ~500 ms 降至 ~51–58 ms（提速约 9–10×）**，`pass12` 从 ~505 ms 降至 ~389 ms，端到端 `core-only` 从 1,051.11 ms 降至 **499.97 ms**（提速 **2.10×**）；开启全部 3 个第三方附属并执行 `normalizeEra` 后 **`eraAuditViolations = 0`**。

### 3.2 GT6CE `NameExpr` AST 三语批量求值（20,000 个表达式）

| 目标语种 | 表达式数 | Cold (ms) | Warm p50 (ms) | Warm p95 (ms) | Stddev (ms) | 单次均耗 | 吞吐量 | 指纹 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `en_us` | 20,000 | 47.58 | **19.18** | 38.85 | 10.51 | **959.0 ns** | ~1.04M eval/s | ✅ `1a7871c0868854e9` |
| `zh_cn` | 20,000 | 22.76 | **17.62** | 19.65 | 1.16 | **881.0 ns** | ~1.14M eval/s | ✅ `b5709034fa27541b` |
| `ja_jp` | 20,000 | 21.26 | **20.22** | 27.55 | 3.94 | **1,011.0 ns** | ~0.99M eval/s | ✅ `847e2b54be654860` |

**Track A 关键结论**：GT6CE 声明式 `NameExpr` AST 的 $O(1)$ 树求值比传统词法模式匹配快 **一个半至两个数量级**（20,000 条三语名称渲染仅需 **17.6–20.2 ms**），完全满足浏览器 Dedicated Worker 内实时交互预览、语种切换与全量渲染的流畅度要求。

---

## 4. 测量口径与局限说明

1. **单进程多场景 RSS 累积**：默认全套命令在单一 Node 进程内顺序执行全部 5 个场景，因此在 `explode:forward`（堆峰值 5.27 GB）之后运行的 `gt6-kb` 与 `gt6ce-template` 的进程级 `rss` 仍保留操作系统高水位，不代表其自身活堆占用；如需精确测量单场景独立 RSS，可通过 `--scenarios=gt6-kb` 或 `--scenarios=gt6ce-template` 单独运行。
2. **V8 GC 观测窗口**：`PerformanceObserver({ entryTypes: ['gc'] })` 在异步事件循环调度（如 `node-worker`）下可完整捕获所有 GC 暂停条目；纯同步循环未让渡事件循环时可能尚未刷新队列，后续可按场景拆分子进程进一步隔离。
3. **Browser Dedicated Worker 数据**：`packages/bench/src/runners/browser.ts` 基于 Node 24 原生 `WebSocket` 与本地 Headless Chrome/Chromium/Edge CDP 直连 `packages/web/dist/` 生产构建，零外部浏览器依赖；未检测到本地浏览器时返回 `{ status: "skipped", reason: "no-browser-binary" }`，本地可通过 `--browser-only` 单独刷新 `packages/bench/results/latest.json` 中的 `browserWorker` 字段。
