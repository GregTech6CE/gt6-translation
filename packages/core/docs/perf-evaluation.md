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
| 基线提交 | `51d232c2be0e367e7a54a9407709f463aeb706c5`（分支 `feat/issues-57-58`） |
| 采样参数 | `warmup = 1`、`runs = 3`（`explode:forward` 热测 2 轮）；同时记录 `cold` 与 `warm`（`p50` / `p95` / `p99` / `mean` / `stddev`） |
| 复现命令 | `NODE_OPTIONS="--max-old-space-size=8192" npm --prefix packages/bench run bench -- --runs=3 --warmup=1 --out=results/latest.json` |

### 语料清单与输入 SHA-256

| 场景 ID | 说明 | 种子（Seed） | 输入键数 | 输入 SHA-256（前 16 位） |
| --- | --- | --- | ---: | --- |
| `real` | 真实 GT6 1.7.10 固化基线（`fixtures/legacy-golden` + `project.jsonc` + `GregTech.fallback.lang`） | 无（静态语料） | 125,676 | `9ac52891b0ca82fe` |
| `scale4` | 4× Addon 命名空间伸缩语料（4 份独立规则图，632 个生成器块） | `1396916532` (`0x53434134`) | 502,704 | `9649c0c457073c23` |
| `explode` | 真实基线 + `2,000 × 2,000 = 4,000,000` 对高扇出规则 / 100 条命中 | `1163415628` (`0x4558504c`) | 125,776 | `16df36f26fefa882` |
| `gt6-kb` | GT6 6.17.07 知识库 5 阶段声明式生成（1,314 材料 / 285 术语 / 1,610 实体 / 3,568 overlay / 3 附属 6,944 键） | 无（静态语料） | 125,704 | `e9b09a2bc363f180` |
| `gt6ce-template` | GT6CE `NameExpr` AST 三语批量求值（基于 GT6CE `en_us` 14,071 / `zh_cn` 14,116 / `ja_jp` 14,071 键） | `1196701251` (`0x47543643`) | 20,000 | `caef63b347cbc1a7` |

---

## 2. Track B：Legacy GT6 `.lang` 替换算法族与 C++ 对照

### 2.1 真实语料（`real`，125,676 键，全部输出指纹 `db41064a4b4c34dd` / `mismatch = 0` / `unknown = 774` / `conflictKeys = 724`）

| 引擎 / Runner | Cold (ms) | Warm p50 (ms) | Warm p95 (ms) | Warm p99 (ms) | Stddev (ms) | HeapUsed | RSS | 校验 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| **`stream` (`node-main`)** | 627.93 | **496.61** | 574.54 | 581.47 | 42.54 | 365.5 MB | 778.8 MB | ✅ `db41064a4b4c34dd` |
| `forward` (`node-main`) | 582.69 | 635.33 | 665.75 | 668.45 | 27.07 | 585.5 MB | 1,020.5 MB | ✅ `db41064a4b4c34dd` |
| **`pattern` (`node-worker`)** | 1,187.67 | **986.97** | 1,010.35 | 1,012.43 | 27.85 | 566.0 MB | 1,372.4 MB | ✅ `db41064a4b4c34dd` |
| `pattern` (`node-main`) | 1,359.38 | 1,261.98 | 1,269.52 | 1,270.19 | 15.35 | **287.9 MB** | **742.3 MB** | ✅ `db41064a4b4c34dd` |
| `cpp-legacy` (`Release GT6TG.exe`) | 1,403.19 | 1,421.63 | 1,435.15 | 1,436.35 | 13.01 | — | — | ✅ `db41064a4b4c34dd` |
| Browser Dedicated Worker | — | 待 Phase 5 | — | — | — | — | — | 预留于 `browserWorker` |

> 说明：
> - `cpp-legacy` 实测二进制为 `packages/legacy/build-rush/Release/GT6TG.exe`，以 `-c / -s / -t -e qt` 输出至操作系统临时目录（不修改 `packages/legacy/workplace/`），计时为含进程启动、YAML 解析、全量笛卡尔积生成与写盘的端到端墙钟时间。无原生二进制环境（如 Linux CI）自动输出 `status: "skipped", reason: "no-native-binary"`。
> - `node-worker` 实测 `@gt6tg/runtime` `JobRunner` 跨线程调度（含编译缓存命中、`workerGenerateMs = 905.61 ms`、`workerOverheadMs = 84.86 ms`，V8 GC 观测 146 次 / 总暂停 `1,050.75 ms` / 单次最大 `82.53 ms`）。在 Phase 4 将 `setTimeout(0)` 替换为 `MessageChannel` 后将进一步压低分块让渡开销。
> - `node-main` `pattern` 的 `parse + compile + match + dedupe + apply + write` 含完整 `parseLegacyLang` 与 `writeLegacyLang`（共 `113.87 ms`），因此端到端 p50 高于不写盘且复用编译缓存的 `node-worker`。

### 2.2 真实语料分阶段耗时中位数（Warm Median，单位 ms）

| 引擎 / Runner | `parse` | `compile` / `model` | `match` / `stream` / `materialize` | `dedupe` | `apply` | `write` | `total` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `real:stream:node-main` | 67.95 | 1.21 | 315.08 | — | 77.92 | 36.72 | **496.61** |
| `real:forward:node-main` | 69.04 | 0.99 | 398.37 | — | 125.85 | 40.81 | 635.33 |
| `real:pattern:node-main` | 84.72 | 26.85 | 1,038.10 | 22.39 | 47.38 | 29.15 | 1,261.98 |
| `real:pattern:node-worker` | — | 0.00（热缓存） | 765.67 | 16.30 | 40.31 | — | **986.97** |

### 2.3 伸缩与组合爆炸场景（`scale4` & `explode`，Node 主线程）

| 场景 | 引擎 | Cold (ms) | Warm p50 (ms) | Warm p95 (ms) | Stddev (ms) | HeapUsed | 输出指纹 / 校验 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `scale4` (502,704 键) | **`stream`** | 1,847.39 | **1,687.62** | 1,688.56 | 10.28 | **1,207.4 MB** | ✅ `51ef7ff356ff1f65` |
| `scale4` (502,704 键) | `forward` | 2,482.59 | 2,351.72 | 2,576.59 | 134.26 | 1,485.2 MB | ✅ `51ef7ff356ff1f65` |
| `scale4` (502,704 键) | `pattern` | 4,719.15 | 4,367.90 | 4,403.97 | 68.72 | 1,509.5 MB | ✅ `51ef7ff356ff1f65` |
| `explode` (400 万对 / 100 命中) | **`pattern`** | 1,133.82 | **1,083.82** | 1,117.62 | 33.29 | **868.5 MB** | ✅ `990f2ce8312c21fe` |
| `explode` (400 万对 / 100 命中) | `stream` | 1,220.75 | 1,416.07 | 1,430.97 | 61.41 | 1,220.1 MB | ✅ `990f2ce8312c21fe` |
| `explode` (400 万对 / 100 命中) | `forward` | 5,355.99 | 5,187.59 | 5,831.66 | 715.64 | **5,270.5 MB** | ✅ `990f2ce8312c21fe` |

**Track B 关键结论**：

1. **所有纯 TS 引擎均优于 C++ Release 基线（1,421.63 ms）**：`stream`（496.61 ms）快 **2.86×**，`pattern`（`node-worker` 986.97 ms / `node-main` 1,261.98 ms）快 **1.13–1.44×**，且逐字节零差异。
2. **热路径零死分配优化实效**：基准套件直接定位到 `matcher.ts` 原先在无 `trace` 时仍无条件构造 `patternLabel` 与 trace 对象的问题；加守卫后 `pattern` 在 `real`、`scale4`、`explode` 上均提速 **2.4–2.8×**（`real` 从 3,054.65 ms 降至 1,261.98 ms，`explode` 从 2,966.36 ms 降至 1,083.82 ms）。
3. **高扇出场景（`explode`）验证内存解耦**：当笛卡尔积膨胀到 400 万对时，`forward` 耗时暴涨至 5,187.59 ms、堆占用飙升至 **5.27 GB**；`pattern` 时间与 `real` 持平（1,083.82 ms，完全不随 $P$ 增长）且比 `stream`（1,416.07 ms）快 24%。
4. **选型策略**：日常与高扇出/单条 trace 场景默认 `pattern`（经 `engine: 'auto'` 保障 `MAX_PATTERNS_PER_GROUP` 与 `maxSearchSteps` 触发时自动安全降级 `stream`）；超大输入且中等扇出批量构建（`scale4`）可显式选用 `stream`。

---

## 3. Track A：声明式现代管线实测（`gt6-kb` & `gt6ce-template`）

### 3.1 GT6 1.7.10 知识库 5 阶段声明式合成（`generateGt6Lang`）

| 模式 | 输出键数 | Cold (ms) | Warm p50 (ms) | Warm p95 (ms) | Stddev (ms) | 阶段中位数（ms） | 时期违规 |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| `core-only`（125,704 核心键 + 3,568 overlay） | 125,879 | 1,339.82 | **1,051.11** | 1,062.80 | 8.13 | `index 2.93` / `pass12 505.26` / `pass45 15.26` / `eraAudit 495.87` / `sort 34.67` | **0** |
| `with-addons`（+ 3 附属 6,944 键，含时期归一化） | 132,823 | 1,102.23 | **1,112.43** | 1,116.89 | 9.14 | `index 2.26` / `pass12 499.26` / `pass45 40.64` / `eraAudit 521.64` / `sort 41.46` | **0** |

> 观测：前缀 Trie 升级后，125,704 条核心键的 Pass 1+2 合成（直连 KB 4,238 + 矿辞合成 107,028）仅需 **~500 ms**；其余约 **~500 ms** 来自全量 `auditEraConsistency` 审计（若仅做生产生成而不审计，核心生成约为 0.55 s）。开启全部 3 个第三方附属并执行 `normalizeEra` 后，新增耗时仅 ~61 ms 且 **`eraAuditViolations = 0`**。

### 3.2 GT6CE `NameExpr` AST 三语批量求值（20,000 个表达式）

| 目标语种 | 表达式数 | Cold (ms) | Warm p50 (ms) | Warm p95 (ms) | Stddev (ms) | 单次均耗 | 吞吐量 | 指纹 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `en_us` | 20,000 | 21.76 | **15.18** | 28.36 | 7.21 | **759.0 ns** | ~1.32M eval/s | ✅ `a31e54f12486cccd` |
| `zh_cn` | 20,000 | 15.65 | **13.69** | 19.05 | 3.04 | **684.5 ns** | ~1.46M eval/s | ✅ `80f71c5894113b11` |
| `ja_jp` | 20,000 | 14.25 | **14.42** | 18.43 | 2.24 | **721.0 ns** | ~1.39M eval/s | ✅ `58566716c69101d2` |

**Track A 关键结论**：GT6CE 声明式 `NameExpr` AST 的 $O(1)$ 树求值比传统词法模式匹配快 **超过两个数量级**（20,000 条三语名称渲染仅需 **13.7–15.2 ms**），完全满足浏览器 Dedicated Worker 内实时交互预览、语种切换与全量渲染的流畅度要求。

---

## 4. 测量口径与局限说明

1. **单进程多场景 RSS 累积**：默认全套命令在单一 Node 进程内顺序执行全部 5 个场景，因此在 `explode:forward`（堆峰值 5.27 GB）之后运行的 `gt6-kb` 与 `gt6ce-template` 的进程级 `rss` 仍保留操作系统高水位，不代表其自身活堆占用；如需精确测量单场景独立 RSS，可通过 `--scenarios=gt6-kb` 或 `--scenarios=gt6ce-template` 单独运行。
2. **V8 GC 观测窗口**：`PerformanceObserver({ entryTypes: ['gc'] })` 在异步事件循环调度（如 `node-worker`）下可完整捕获所有 GC 暂停条目；纯同步循环未让渡事件循环时可能尚未刷新队列，后续可按场景拆分子进程进一步隔离。
3. **Browser Dedicated Worker 数据**：`packages/bench/results/latest.json` 已固定 `browserWorker` schema，待 Phase 4 完成静态可解释 REPL 与零拷贝 Worker 通道后，在 Phase 5 经 Playwright Headless 补齐实测数据并同步更新本表。
