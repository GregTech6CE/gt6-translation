# GregTech6 翻译工具链架构设计

> 状态：已确认，作为 `core` / `runtime` / `node` / `web` 重构与后续实现的依据。
>
> 范围：Node 开发环境、浏览器生产环境、CLI 门禁、算法运行时、控制协议、配置与文件边界、对比与性能指标。
>
> 不在范围：C++ legacy 实现替换、发布/打包到公共 registry、多用户/远程部署。

---

## 1. 产品形态

### 1.1 Node 开发环境

Node 用来做两件事：

1. **CLI 门禁**：在仓库里读取配置、语料和 golden，运行算法与检查，输出结果与退出码。CLI 不写配置，只写可重建的 dist 与 perf 记录。
2. **本地 web 开发控制台**：`packages/node` 的 dev 任务先构建 `packages/web/dist`（node 模式），再由 Node dev server 同源托管页面、WebSocket 控制通道和 HTTP 文件通道。算法运行在 Node `worker_threads` 中，HTTP/WS 主线程不被 1.9 s 的生成阻塞。

Node server 只在开发环境存在。**不提供生产版 Node web 服务**；静态生产形态仍是不依赖 Node 的浏览器 REPL。

### 1.2 浏览器生产环境

浏览器生产形态是一个**零外部运行依赖、纯静态多语言只读可解释 web REPL**（Vue 3 语义化原生组件 + 自定义 CSS，无 `naive-ui` / `node:*` 运行时依赖）：

- 没有 Node 后端，静态文件可直接托管于 GitHub Pages（`.github/workflows/pages.yml`）或任意静态文件服务器。
- 算法、语料解析与检索全部运行在 Dedicated Web Worker（`ReplDatasetStore` + `EngineHost`）中，主线程仅负责交互渲染与轻量分页视图。
- 支持 **3 层解耦数据源**：内置轻量样本（`< 30 KB`，秒级首屏就绪）、GitHub Raw / jsDelivr 实时拉取（支持 GT6CE 独立只读模式，无需绑定本仓 KB）与本地文件拖放/选择（`ArrayBuffer` + `Transferable` 零拷贝送入 Worker）。
- 支持完整 125,676 键（7.53 MB）真实 GT6 语料、GT6 知识库与 GT6CE `NameExpr` 三语（`zh_cn` / `en_us` / `ja_jp`）交互解释、Track B 三引擎（`pattern` / `stream` / `forward`）实测对比与双向时期转换差异（`mc-1.7.10` ↔ `mc-1.20.1+`）。
- 状态仅存在内存：刷新即重置，不做 IndexedDB/OPFS 持久化，也不向仓库写回配置文件。

### 1.3 能力矩阵（与当前实现对齐）

> 状态说明：全表均为当前仓库已落地并通过验证的能力边界；浏览器静态生产端明确定位为只读可解释 REPL，不提供向仓库写回配置的能力。

| 能力 | Node CLI | Node dev server | 浏览器静态生产 REPL |
| --- | --- | --- | --- |
| 运行全部条目 | 已实现 | 已实现 | 已实现（Dedicated Worker） |
| 运行任意 key 列表（`keys[]`） | 已实现（runtime 支持） | 已实现（runtime 支持） | 已实现（`repl.queryEntries` / `job.start`） |
| 运行单 key / 双轨可解释 trace | 已实现（`testEntry` / `explainGt6Key` / `explainGt6ceKey`） | 已实现（Legacy trace） | 已实现（GT6CE `NameExpr` AST + GT6 KB 5 阶段 + Legacy `LIT/LEX/REDUCE/EMIT`） |
| 任意开始/停止 | 已实现（终止 worker + `job.cancel`） | 已实现（终止 worker + `job.cancel`） | 已实现（`job.cancel` 协作式取消 + Worker 重建） |
| 时间指标 | 已实现（含 `@gt6tg/bench` 分阶段与 p50/p95/p99） | 已实现 | 已实现（含 Chrome Headless CDP 基准与 0 `longtask` 验证） |
| 空间指标 | Node 进程内存 + GC 暂停（`bench`） | worker/进程内存 | 对象计数 + `performance.memory`（尽力而为） |
| 上传/加载源语言文件 | 读取仓库/参数路径 | 读取仓库文件 / HTTP 通道 | 已实现（`ArrayBuffer` + `Transferable` 零拷贝，已验证 `byteLength === 0`） |
| 下载目标语言文件 | 写 dist | 写 dist（HTTP 下载通道） | 只读 REPL（无需写盘；支持配置/结果查看） |
| 查看/修改配置 | 只读 | 读写仓库配置（原子写 + 备份） | 只读（内置默认规则 / 本地上传配置） |
| 对比 golden / 多引擎对比 | 已实现 | 已实现 | 已实现（Worker 内 `repl.legacyCompare` 对比 `pattern`/`stream`/`forward`） |
| GT6CE `NameExpr` 与多语种/时期/附属解释 | 已实现（`@gt6tg/core`） | —（CLI 与浏览器 REPL 负责） | 已实现（含 `zh-CN` / `en-US` / `ja-JP` UI 与数据语种切换、双向 `eraDiff`） |
| GitHub Raw 动态拉取与解耦内置样本 | — | — | 已实现（官方 Raw + jsDelivr 镜像 + 自定义 URL + 轻量内置样本） |
| legacy `config.yml` 导入 | 否（CLI 读 JSONC） | 已实现 | 否（静态 REPL 仅处理 JSONC / JSON / `.lang`） |

---

## 2. 包布局与依赖

```
packages/
  legacy/   原始 C++ 替换器与 workplace 语料（只读基线与可选原生对照）
  core/     双轨纯 TS 算法（Track A: GT6CE NameExpr / GT6 KB 合成；Track B: pattern/stream/forward/auto）+ 配置 + Hook + 领域类型
  runtime/  EngineHost、JobRunner（MessageChannel 让渡 + job.cancel + 有界保留）、ReplDatasetStore（6 项 repl.* RPC）、编译缓存、传输无关协议
  node/     Node 适配：CLI、dev server、worker_threads、文件系统、配置/产物/perf
  web/      纯静态多语言只读可解释 REPL（Vue 3 语义化原生组件 + 自定义 CSS + Dedicated Worker，零 naive-ui 运行时依赖）
  bench/    仓库内可复现基准套件（确定性生成器、Node/Worker/可选 C++ Runner、零依赖 Chrome Headless CDP Browser Worker 基准）
```

### 2.1 职责

| 包 | 职责 | 运行环境 |
| --- | --- | --- |
| `core` | Track A（GT6CE `NameExpr` AST / `TagNameTranslations`、GT6 KB 5 阶段合成、多语种与 Mojang 时期档位）、Track B（`pattern`/`stream`/`forward`/`auto`、单条 trace、parity 原语）、配置 schema/lint、Hook、领域类型 | Node / 浏览器 Worker（同构，无 `node:*`） |
| `runtime` | EngineHost、JobRunner（`MessageChannel` 协作式分块、`job.cancel`、`MAX_RETAINED_JOBS = 3`）、`ReplDatasetStore`（`Transferable` 零拷贝解码与 6 项 `repl.*` RPC）、编译缓存、协议端点、客户端/传输接口、hash/clock 注入点 | Node / 浏览器 Worker（同构） |
| `node` | CLI 门禁、dev server（web 静态托管 + WS/HTTP）、worker_threads 宿主、fs、配置写、dist/perf | 仅 Node |
| `web` | 纯静态多语言只读可解释 REPL（`EntryExplorerView` / `DualTrackLabView` / `KbBrowserView` / `EraAliasesView` / `SourceDrawer`）、浏览器 Worker 入口、3 层数据源管理器、Transferable 客户端 | 仅浏览器 |
| `bench` | 确定性合成语料（`real`/`scale4`/`explode`/`gt6-kb`/`gt6ce-template`）、Node/Worker/可选 C++ Runner 与零依赖 Chrome Headless CDP Browser Worker 基准 | 仅 Node + 本地可选 Chrome/C++ |
| `legacy` | C++ oracle 与 workplace 语料（golden 已固化至 `fixtures/legacy-golden`） | 不参与 TS 依赖 |

### 2.2 依赖方向

```
runtime → core
node    → core, runtime
web     → core (types + worker), runtime (worker)
legacy  → 无 TS 依赖
```

禁止：

- `core` / `runtime` import `node:*`、`fs`、`path`、`process`、`Buffer`、`yaml`、DOM API。
- `core` 依赖 `runtime` / `node` / `web`。
- `web` 依赖 `node` 的运行时代码；仅允许构建期读取 `packages/node/project.jsonc` 作为数据。
- `node` 依赖 `web` 的运行时代码；dev 任务只在脚本层调用 `web` 的 node 模式构建，并作为静态文件托管 `packages/web/dist`。

### 2.3 包迁移

- `packages/server` 重命名为 `packages/node`，包名 `@gt6tg/node`。
- CLI 并入 `packages/node`，不新增 `packages/cli`。
- 删除 `packages/core/scripts`；删除 core 的 `generate/parity/perf/perf:compare` npm scripts。
- 新增 `packages/runtime`，加入 `rush.json`。
- `package.json` 仍采用 source-only（`main`/`types` 指向 `src/index.ts`）；只有 `node` 的 CLI/worker 有额外的 JS 分发构建。

---

## 3. 双端运行模型

### 3.1 Node 开发

```
web（`vite build --mode node` → packages/web/dist）
  ├── GET /                   → node dev server → 静态文件
  ├── WebSocket /__gt6tg_rpc  → node dev server → worker_threads → runtime → core
  └── HTTP /api/files/*       → node dev server → fs / 上传缓冲
node dev server（页面、WS、文件通道同端口）
  ├── 读 packages/node/project.jsonc
  ├── 写 packages/node/project.jsonc（唯一写入者）
  └── 桥接 WS 与 worker 协议

CLI
  └── worker_threads → runtime → core → 读 packages/node 配置与 packages/legacy 语料，写 dist/.perf
```

关键点：

- `npm run dev`（node 包）先构建 web 的 node 模式产物，再启动 server；页面通过同源地址连接 WS。
- Node dev server 的主线程只做静态文件/HTTP/WS/文件与生命周期，不跑算法。
- Node CLI 也通过 `worker_threads` 跑算法，保持与 dev server 相同的 runtime 路径。
- 停止任务 = `worker.terminate()`；下一次任务重新创建 worker 并重新编译（约 16–35 ms）。

### 3.2 浏览器生产

```
Vue 3 语义化 UI（主线程，zh-CN / en-US / ja-JP）
  ↕ BrowserWorkerTransport / ReplWorkerClient（postMessage + Transferable ArrayBuffer）
Dedicated Web Worker（dist/assets/main-*.js）
  ├── runtime EngineHost（编译缓存、MessageChannel JobRunner、job.cancel）
  ├── runtime ReplDatasetStore（6 项 repl.* RPC、Transferable UTF-8 解码、分页检索、双轨解释）
  └── core（Track A: GT6CE NameExpr / GT6 KB 合成 / 双向时期映射；Track B: pattern/stream/forward/auto）
```

关键点：

- 主线程不加载算法、不解析 7.53 MB 语料；通过 `ArrayBuffer` + `Transferable` 零拷贝送入 Worker（主线程 `byteLength` 转移后清零，实测全链路 0 `longtask`）。
- Worker 内保存编译结果、语料索引与最近 `MAX_RETAINED_JOBS = 3` 个有界任务状态；主线程仅接收当前页条目、单条 trace 树与对比摘要。
- 支持 `job.cancel` 协作式取消（分块 `MessageChannel` 让渡期间检查取消标志）；亦可通过 `worker.terminate()` 强制立即终止并重建 Worker。
- 生产构建支持 3 层数据源：内置轻量样本（`< 30 KB`）、GitHub Raw / jsDelivr 镜像动态拉取（含 GT6CE 独立只读模式，无需绑定本仓 KB）与本地文件拖放。

### 3.3 构建与静态部署

- **纯静态生产**：`npm --prefix packages/web run build`（`vite build`）输出纯静态多语言 REPL 至 `packages/web/dist/`（`base: './'`），经 `.github/workflows/pages.yml` 自动部署到 GitHub Pages，零 Node 运行时依赖。
- **Node 托管构建**：`npm --prefix packages/web run build:node`（`vite build --mode node`）由 `packages/node` dev server 同源静态托管；配置文件读写与本地仓库校验由 `packages/node` 的 HTTP/WS 与 CLI 负责。

---

## 4. 控制协议

### 4.1 设计原则

- 传输无关：协议不依赖 HTTP/WS/Worker 任一实现。
- 请求/响应 + 通知：请求有 `id`，通知无 `id`。
- 编译结果不跨边界；只传 `compileId`、摘要、分页结果与单条解释 trace。`job.start` 在 `includeArtifacts !== false` 时返回 output/unknown 文本供 CLI 落盘，`job.export` 支持按需读取。
- 取消同时支持**协作式取消**（`job.cancel` 经 `MessageChannel` 分块让渡点检查中断）与**宿主强制终止**（`worker.terminate()`）。

### 4.2 消息形态

```ts
type CoreRequest =
  | { id: number; method: 'config.parse'; params: { text: string } }
  | { id: number; method: 'config.lint'; params: { text: string } }
  | { id: number; method: 'engine.compile'; params: { text: string } }
  | { id: number; method: 'job.start'; params: { compileId: string; scope: 'all' | 'keys'; keys?: string[] } }
  | { id: number; method: 'job.cancel'; params: { jobId?: string } }
  | { id: number; method: 'job.status'; params: { jobId: string } }
  | { id: number; method: 'job.export'; params: { jobId: string; kind: 'output' | 'unknown' } }
  | { id: number; method: 'entry.test'; params: { compileId: string; key: string; value?: string } }
  | { id: number; method: 'result.compare'; params: { left: string; right: string; mode: 'golden' | 'run' } }
  | { id: number; method: 'metrics.snapshot'; params: {} }
  // 静态只读可解释 REPL 扩展（全部在 Worker 内 ReplDatasetStore 执行，支持 Transferable ArrayBuffer）
  | { id: number; method: 'repl.loadDataset'; params: ReplLoadDatasetParams }
  | { id: number; method: 'repl.queryEntries'; params: ReplQueryEntriesParams }
  | { id: number; method: 'repl.explainEntry'; params: ReplExplainEntryParams }
  | { id: number; method: 'repl.legacyCompare'; params: ReplLegacyCompareParams }
  | { id: number; method: 'repl.eraDiff'; params: ReplEraDiffParams }
  | { id: number; method: 'repl.getStats'; params: Record<string, never> };

type CoreResponse =
  | { id: number; result: unknown }
  | { id: number; error: { code: string; message: string; details?: unknown } };

type CoreEvent =
  | { type: 'event'; event: 'job.progress'; payload: { jobId: string; processed: number; total: number; phase: string } }
  | { type: 'event'; event: 'job.done'; payload: { jobId: string; summary: RunSummary } }
  | { type: 'event'; event: 'job.cancelled'; payload: { jobId: string; processed: number; total: number } }
  | { type: 'event'; event: 'job.error'; payload: { jobId: string; message: string } }
  | { type: 'event'; event: 'engine.compiled'; payload: { compileId: string; stats: CompileStats } };
```

### 4.3 传输实现

| 传输 | 场景 | 机制 |
| --- | --- | --- |
| `DirectTransport` | runtime 单测、纯函数调用 | 直接调用 handler |
| `WorkerTransport`（`BrowserWorkerTransport` / `WorkerThreadTransport`） | 浏览器生产 / Node worker_threads | `postMessage` / `MessagePort` |
| `RpcClient`（历史 WebSocket 客户端） | Node dev web | WS 请求/响应 + progress 通知（已接入） |
| HTTP | Node dev web 大文件 | multipart 上传、流式下载 |

### 4.4 大文件

- 浏览器 Worker：`File` → `ArrayBuffer`，通过 transferable 传给 Worker；导出由 Worker 生成 `Blob`/`ArrayBuffer`，主线程下载。
- Node dev web：HTTP multipart 上传、HTTP 流式下载；WS 只做控制/进度。
- 不使用 JSON/base64 传 7 MB 语料。

### 4.5 单活动任务

- 每个 runtime 同时只允许一个活动 job。
- 已有任务时再次 start：UI 确认后自动终止旧 Worker，再启动新任务。
- 旧任务的部分结果不保留。
- 任务范围：`all`、`keys[]`、单 key（`keys.length === 1` 或走 `entry.test`）。
- 单条测试走 `entry.test` 以获取完整 trace；批量/单 key 运行走 `job.start`。

---

## 5. Runtime / EngineHost

### 5.1 EngineHost

`runtime` 的核心对象，职责：

- `compile(configText)`：调用 `core.compileConfig`，缓存 `CompiledProject`。
- `startJob({ compileId, scope, keys? })`：创建 JobRunner，按 scope 运行。
- `testEntry({ compileId, key, value? })`：调用 `core.testEntry`。
- `compare({ left, right, mode })`：解析文本并做 key 级 diff。
- `metrics()`：返回当前 job/编译/内存快照。
- 不包含 fs/DOM/Node API；输入输出通过注入的 provider/transport。

### 5.2 编译缓存

```
compileId = fastHash(configText + schemaVersion)
cache: Map<compileId, { compiled, stats, lastUsed }>
容量：默认 2 个版本（当前 + 上一个），LRU 淘汰
```

- `compileId` 使用快速非加密 hash（如 FNV-1a），只用于缓存键；输出 hash 仍用 sha256 前 16 位。
- 编译结果含 Map/Set/闭包/大数组，**不序列化、不跨线程**。
- 配置不变 → 重复 start 直接复用 `compileId`，不重编译。
- 配置改变 → 新 `compileId`；旧 job 若已结束则淘汰，若仍在运行则保留到结束（单活动任务下通常不需要）。
- Worker 终止/刷新 → 缓存丢失；下次 compile 约 16–35 ms，可接受。
- 本轮浏览器不把任何状态持久化到 IndexedDB/OPFS；如果未来需要持久化，应保存配置文本和源文件，而不是编译结果。

### 5.3 JobRunner

- 输入：`CompiledProject` + 源文档 + fallback + scope。
- 按 2k–5k 条分块处理，每块通过 `MessageChannel` 零延迟让渡事件循环（避免 `setTimeout(0)` 的 4 ms 嵌套钳制），检查协作式取消信号（`job.cancel`）并发送进度事件。
- 有界任务保留：`EngineHost` 仅保留最近 **`MAX_RETAINED_JOBS = 3`** 条已完成任务记录，防止长期驻留 Worker 时内存无限增长。
- 输出：
  - `RunSummary`：source/output/unknown 数、sameAsEnglish、conflictKeys、matchedKeys、候选桶/条目数、timings、hash。
  - 完整 output/unknown 文本按 `MAX_RETAINED_JOBS = 3` 暂存在 runtime；`job.start` 支持 `includeArtifacts` 开关，`job.export` 支持按需读取。
- 默认不保留 `candidatesByValue`；仅在调试 `includeCandidates` 时保留。当前真实语料候选桶 109,271、条目 114,270，保留会显著增加浏览器内存。
- `ReplDatasetStore`（`packages/runtime/src/repl-store.ts`）：驻留 Worker 内管理静态 REPL 的多数据源（GT6CE 三语 JSON、GT6 1.7.10 知识库/语料、附属包与 Legacy 规则配置），支持 `Transferable` `ArrayBuffer` 零拷贝解码、自动区分 GT6CE `batch` 合成模板 vs `misc` 静态键、双轨可解释 trace、Track B 三引擎对比与双向 `eraDiff`（`mc-1.7.10` ↔ `mc-1.20.1+`）。

### 5.4 单 key / trace

- `entry.test` 直接调用 `core.testEntry`，返回 tokens、候选、最终选择、fallback、unknown、LIT/LEX/REDUCE/EMIT 的 trace。
- `job.start` 的 `keys` 模式用于批量只跑一部分 key；结果结构与全量一致，但 total/processed 按子集计算。

---

## 6. Worker 与 Node 宿主

### 6.1 浏览器 Worker

- Vite 构建 `new Worker(new URL('../worker/main.ts', import.meta.url), { type: 'module' })`。
- Worker 入口创建 `BrowserWorkerTransport`，调用 `createRuntimeDispatcher(host, emit)`。
- 主线程 `BrowserWorkerTransport` + `DirectClient` 与 UI 对接。
- Worker 生命周期跨多次运行；停止/重跑才 terminate。

### 6.2 Node worker_threads

- Node dev server 和 CLI 都通过 `worker_threads` 运行算法。
- worker 入口用 esbuild 打包成 `.build/worker.cjs`，避免 Node 直接加载 TS worker。
- 主线程通过 `WorkerThreadTransport`（基于 `parentPort`/`MessagePort`）发送请求、接收事件。
- dev server 的 HTTP/WS 主线程只做桥接和文件处理。
- CLI 主线程负责 argv、文件读写、门禁判定；算法在 worker 中执行。

### 6.3 取消与终止语义

- **协作式取消（`job.cancel`）**：`JobRunner` 在每个 `MessageChannel` 分块让渡点检查取消标记，及时退出并派发 `job.cancelled` 事件，保留当前 Worker 与编译缓存。
- **强制终止（`worker.terminate()`）**：立即停止 CPU 工作、丢弃部分结果与编译缓存，下一次运行重新创建 Worker 并重新编译（~22 ms）。
- 不实现 pause/resume；不依赖 SharedArrayBuffer/COOP/COEP，兼容纯静态 GitHub Pages 托管。

### 6.4 Node CLI 分发

- `packages/node` 用 esbuild 打包 worker：
  - `.build/worker.cjs`：worker_threads 入口。
- 当前 CLI 通过 `tsx src/cli/main.ts` 运行，worker 始终使用打包产物，避免 TS loader 不确定性。
- `rush build` 包含类型检查与 worker bundle；`.build` / `.perf` / `dist` 均加入 `.gitignore`。独立 CLI JS 分发为后续增强。

---

## 7. 文件与配置

### 7.1 Node 侧路径

全部归 `packages/node`：

```
packages/node/
  project.jsonc                 # 默认配置（唯一事实来源）
  dist/<targetId>/              # 生成物（可重建，不生成 .bak）
  .perf/                        # 性能记录（不入库）
```

- legacy 语料仍读 `packages/legacy/workplace`，只读。
- `dist` 路径由 runtime 的 `distPathsForTarget(target, root)` 推导，`root` 由 node 传入。
- CLI 只读配置/source/golden/legacy；允许写 `packages/node/dist` 和 `packages/node/.perf`。
- Node dev server 是 `project.jsonc` 唯一写入者；CLI 不写配置。

### 7.2 配置写入

- Node dev server 保存配置：
  - 校验 JSONC/schema/lint；有 error 不写。
  - 临时文件 + `rename` 原子替换。
  - 写前保留 `${path}.bak-<timestamp>` 备份（毫秒级，避免同秒覆盖）。
  - 写成功后通知 runtime 使用新配置；旧 job 若在运行则先终止（单活动任务）。
- 浏览器只导出 JSONC，不写仓库。

### 7.3 浏览器数据源与零拷贝载荷（`DataSourceManager` + `ReplDatasetStore`）

浏览器没有真实磁盘路径，由 `packages/web/src/data/sources.ts` 管理 3 层数据源并经 `Transferable` `ArrayBuffer` 送入 Worker 内的 `ReplDatasetStore`：

```
ReplLoadDatasetParams {
  replace?: boolean
  gt6ce?: { enUs?: ArrayBuffer | string; zhCn?: ArrayBuffer | string; jaJp?: ArrayBuffer | string }
  gt6Kb?: { materials?: ArrayBuffer | string; glossary?: ArrayBuffer | string; entities?: ArrayBuffer | string; ... }
  gt6Corpus?: { enLang?: ArrayBuffer | string; fallbackLang?: ArrayBuffer | string; legacyConfigJsonc?: ArrayBuffer | string }
  sourceMeta?: { label: string; kind: 'bundled' | 'github-raw' | 'local-file'; loadedAt: string }
}
```

- 默认加载轻量内置样本（`packages/web/src/samples/bundledSample.ts`，`< 30 KB`），首屏秒级就绪。
- 支持一键拉取 GitHub Raw / jsDelivr 实时语料（含 GT6CE 独立只读模式，无需绑定本仓 KB）或本地拖放 `.lang` / `.json` / `.jsonc`。
- 二进制缓冲区通过 `Transferable` 转移所有权（发送后主线程 `byteLength === 0`），解码、解析与检索全部在 Dedicated Worker 中完成。

### 7.4 YAML / JSONC

- core：JSONC 解析、schema、lint；不包含 `yaml`。
- node：legacy `config.yml` 导入；使用 `yaml` 依赖。
- 浏览器：只支持 JSONC 导入/导出，不打包 `yaml`。

---

## 8. 对比与历史

### 8.1 对比类型

- **golden 对比**：当前生成结果 vs 上传/仓库中的 legacy golden + unknown。
  - 主输出逐 key：缺 key 或值不同 = mismatch。
  - unknown 双向集合比较。
  - writer roundtrip：内存结果 vs 回读产物。
- **run-to-run 对比**：本次运行 vs 历史运行。
  - key 级 diff：same/changed/added/removed + 样本。
  - 可选导出 diff 文件。

### 8.2 历史结果

- 浏览器主线程保留最近 **3** 次成功运行（可配置，上限 10）。
- 每条历史只存：
  - 序列化 output/unknown 文本
  - `RunSummary`（计数、hash、timings）
  - 时间戳 / 配置 compileId
- 不存 125k 对象图；7.4 MB 文本 × 3 约 22 MB，可接受。
- 对比时把两段文本送进 Worker 解析比较，避免主线程阻塞。
- 停止/终止 Worker 不影响主线程历史；重新运行可继续对比。

---

## 9. 时间与空间指标

### 9.1 基线（统一以 `@gt6tg/bench` 实测为准）

- 真实语料与合成语料（`real` / `scale4` / `explode` / `gt6-kb` / `gt6ce-template`）的冷/热分阶段耗时、`p50`/`p95`/`p99`、堆/RSS/GC 暂停及 C++ Release 对照，统一由 `packages/bench/results/latest.json` 记录并汇总于 [packages/core/docs/perf-evaluation.md](../packages/core/docs/perf-evaluation.md)。
- 真实固化基线关键不变量（`fixtures/legacy-golden`）：`sourceKeys = 125,676`、`outputKeys = 125,676`、`unknownKeys = 774`、`conflictKeys = 724`（按 key 命名空间过滤后不同有效译文数 $> 1$）、`matchedKeys = 118,457`、输出指纹 `hash = db41064a4b4c34dd`、`roundTrip.ok = true`。

### 9.2 上报策略

- 时间：始终上报。runtime 用注入的 `Clock`（Node/浏览器都是 `performance.now`）。
- 空间：
  - Node：`process.memoryUsage()`（进程级；worker_threads 内也标为进程级）。
  - 浏览器：`performance.memory` 或 `measureUserAgentSpecificMemory()`（支持时）；否则显示“不可用”。
  - 始终上报对象计数（pattern、lexEntries、keys、候选桶/条目），作为跨平台可比的近似空间指标。
- 浏览器只保证单 GT6 语料；4× addon / 400 万对语料只在 Node 端跑。

---

## 10. CLI 门禁

### 10.1 命令

```
gt6tg lint
gt6tg parity
gt6tg hash
gt6tg perf
gt6tg gate        # lint + parity + hash + perf
```

### 10.2 检查项

- `lint`：配置 JSONC/schema/lint；有 error 退出码 1。
- `parity`：读取配置/source/fallback/golden/unknown；编译、生成、写 dist、回读、逐 key 对比、unknown 双向、roundtrip；失败退出码 1。
- `hash`：输出 sha256 前 16 位；确定性/期望值比较由 gate 或 CI 额外执行（当前未内置 `--expect-hash`）。
- `perf`：测量 compile/generate/total、阶段、计数、内存；写 `packages/node/.perf/*.json`；默认报告，`--strict` 超阈值失败（默认 warn 15% / fail 30%）。
- `gate`：按顺序跑全部检查；任一失败即失败。

### 10.3 输出与写盘

- stdout：JSON（`--json`）或人类可读摘要。
- stderr：进度/诊断。
- 退出码：0 成功，1 检查失败，2 参数/内部错误。
- 只读输入：`project.jsonc`、source、golden、legacy。
- 可写：`packages/node/dist`、`packages/node/.perf`。
- CLI 不写配置；配置修改只能通过 Node dev server。

### 10.4 分发

- 当前 CLI 通过 `tsx` 运行；如需独立分发，可用 esbuild 打包 CLI + worker（后续增强）。
- 若启用独立分发，再添加 `bin.gt6tg`（当前未启用）。
- 当前 CLI 通过 `tsx src/cli/main.ts` 运行；worker 从 `.build/worker.cjs` 加载。
- 不发布到 npm；仅本地/CI 使用。

---

## 11. Web 前端（静态多语言只读可解释 REPL）

### 11.1 视图与交互布局

`packages/web` 采用**零 `naive-ui` 运行时依赖的语义化 Vue 3 + 自定义 CSS（`src/styles.css`）**实现纯静态只读可解释 REPL，内置 `zh-CN` / `en-US` / `ja-JP` 完整 UI 字典与数据语种切换：

- **条目探索器（`EntryExplorerView.vue`）**：分页浏览/检索 GT6CE（区分 `batch` 合成模板与 `misc` 静态键）与 GT6 1.7.10 条目，右侧直接展开 `NameExprTree.vue` AST 求值树、GT6 KB 5 阶段合成归因或 Legacy `LIT/LEX/REDUCE/EMIT` trace。
- **双轨实验室（`DualTrackLabView.vue`）**：输入任意 GT6 1.7.10 或 GT6CE key 进行交互解释，并一键在 Worker 内运行 Track B 三引擎（`pattern` / `stream` / `forward`）全量耗时与 `db41064a4b4c34dd` parity 对照。
- **知识库浏览器（`KbBrowserView.vue`）**：按分类浏览材料（1,314）、术语（285）、实体（1,610）与附属映射。
- **时期术语差异（`EraAliasesView.vue`）**：实时演示 `mc-1.7.10` ↔ `mc-1.20.1+` 双向时期术语归一化（输出命中 `appliedRuleIds` 与 `protectedExcludes` 防误伤清单）。
- **数据源抽屉（`SourceDrawer.vue`）**：支持 3 层数据源切换——轻量内置样本（`< 30 KB`）、GitHub Raw / jsDelivr 实时拉取（支持仅拉取 GT6CE 独立只读模式，不强制绑定本仓 KB）与本地文件拖放（`ArrayBuffer` + `Transferable` 零拷贝送入 Worker）。

### 11.2 传输与部署

- 纯静态生产：`BrowserWorkerTransport` + `ReplWorkerClient`（`toCloneable()` 自动解包 Vue Proxy 并保留 `Transferable` `ArrayBuffer`）直连 Dedicated Worker。
- GitHub Pages 自动发布：`.github/workflows/pages.yml` 在 `master` 推送与手动触发时构建 `packages/web/dist/` 并部署。

### 11.3 构建与门禁

- `vite build` 输出纯静态 REPL（`index-*.js` 294.25 kB / 92.28 kB gzip、`index-*.css` 11.45 kB / 2.78 kB gzip、Worker `main-*.js` 224.86 kB）；`vite build --mode node` 输出由 `packages/node` 托管的构建。
- `base: './'` 以支持任意子路径静态托管。
- Worker 作为独立 chunk 打包，零 `node:*` / `fs` 引用，且通过 `.github/workflows/ci.yml` 的双平台门禁（`typecheck`、`lint`、`format:check`、`test`、`build`、`build:node`）。

---

## 12. 仓库目录结构

```
packages/core/src/
  index.ts
  compile-config.ts
  types/{index,api,config,issues,lang,parity,timing}.ts
  config/{index,jsonc,lint,schema}.ts
  hooks/{index,types,emitter}.ts
  engine/{index,tokenizer,model,lexicon,compile,matcher,forward,stream,legacyEngine,apply,entryTest,legacyLang,stats,parity,timing}.ts
  gt6ce/{index,nameExpr}.ts
  kb/{index,types,schema,locale,era,load,validate,syncGt6ce,generateGt6,reconcile,renderMd,extractGt6}.ts

packages/runtime/src/
  index.ts
  host.ts                 # EngineHost（编译缓存 + MAX_RETAINED_JOBS = 3 有界保留）
  job.ts                  # MessageChannel 分块 JobRunner + job.cancel 协作式取消
  repl-store.ts           # ReplDatasetStore（Transferable 解码 + 6 项 repl.* RPC）
  compile-cache.ts
  protocol.ts             # 请求/响应/事件/CoreClient/CoreTransport
  transport.ts            # DirectTransport/DirectClient
  dispatcher.ts           # createRuntimeDispatcher
  artifacts.ts            # buildArtifactTexts
  hash.ts                 # HashProvider 接口
  hooks.ts                # runtime 事件
  clock.ts                # Clock 接口
  run-summary.ts
  paths.ts                # distPathsForTarget 等纯路径推导

packages/node/src/
  index.ts                # dev server / 组合根
  rpc.ts                  # WS framing/队列
  handlers.ts             # RPC 方法表
  http.ts                 # web dist 静态托管 + HTTP 文件通道
  engine-client.ts        # worker_threads 客户端
  projectStore.ts         # 配置状态/保存/备份
  io.ts                   # checkIo/generate/testEntry
  paths.ts                # 路径守卫/原子写
  hash.ts / memory.ts
  cli/{main,commands,perf,lib}.ts
  worker/{main,transport}.ts
  config/legacyYaml.ts

packages/bench/src/
  cli.ts                  # --runs / --warmup / --scenarios / --browser-only / --skip-browser / --compare
  types.ts / stats.ts
  generators/index.ts     # real / scale4 / explode / gt6-kb / gt6ce-template 确定性生成器
  runners/{nodeMain,nodeWorker,legacyCpp,browser}.ts

packages/web/src/
  main.ts
  App.vue
  styles.css
  env.d.ts
  backend/{browser-client,hash,memory,repl-client}.ts
  worker/main.ts
  composables/useRepl.ts
  data/sources.ts
  samples/bundledSample.ts
  i18n/{index,types,zh-CN,en-US,ja-JP}.ts
  components/{EntryExplorerView,DualTrackLabView,KbBrowserView,EraAliasesView,NameExprTree,SourceDrawer}.vue
```

导出规范：

- 每个目录 `index.ts` 使用 `export * from './xxx.ts'`。
- 根 `index.ts` 全量导出该包 public 模块。
- 每个模块自己决定 public export；内部辅助不导出。
- 一个符号只在一个模块定义/导出，避免星号导出冲突。
- `core`/`runtime` 的 index 不得导出 Node-only 模块；`node` 的 index 可以导出 Node-only API。

---

## 13. 迁移阶段

严格按以下顺序执行；每阶段结束后由独立子代理验收，通过后才提交。

### 阶段 1：基线

- 记录 core 测试、`tsc`、parity、perf 的基线结果。
- 基线口径：`mismatch=0`、`unknownMismatch=0`、`unknown=774`、`hash=db41064a4b4c34dd`、`roundTrip.ok=true`。

### 阶段 2：抽 runtime

- 新增 `packages/runtime`：EngineHost、JobRunner、编译缓存、协议、传输接口。
- core 去掉 `node:crypto`：引入 `HashProvider`；Node 实现用 `node:crypto`，浏览器实现用 Web Crypto；输出仍为 sha256 前 16 位。
- runtime 只用 core，不碰 fs/DOM/process；加入 Rush、package.json、tsconfig、单测。

### 阶段 3：纯化 core

- 移出 YAML 导入、fs 相关逻辑、默认配置/产物路径。
- `legacyYaml` 迁至 node（阶段 4 前暂放 server）。
- `distPathsForTarget` 迁至 runtime。
- core 只保留算法、config schema/解析/lint、Hook、共用领域类型。
- 加 Hook 模块并接入 runtime。
- 导出改为 `export *` barrel；清理重复再导出与死导出。

### 阶段 4：server → node

- `packages/server` 重命名为 `packages/node`，包名 `@gt6tg/node`。
- CLI 并入 node；删除 `packages/core/scripts`。
- 迁移 `project.jsonc`、`dist`、`.perf` 到 `packages/node`。
- CLI 改为只读门禁；dev server 提供 WS/HTTP API，并托管 web 的 node 模式构建产物。
- 更新 `rush.json`、`.gitignore`、README；删除根目录 `scripts/dev.mjs`，dev 由 `packages/node` 的 dev 任务统一编排。

### 阶段 5：worker_threads + esbuild

- Node CLI / dev server 共用 runtime。
- 删除 server 内重复的 `io.ts`/`projectStore.ts`/`paths.ts`。
- worker_threads 入口用 esbuild 打包；CLI 与 server 都通过 worker 运行算法。
- 实现配置保存（server 独占、原子写+备份）、语料/产物读写、job 生命周期、门禁、HTTP 文件、WS 控制。
- 验证 TS worker 加载与终止/重编译。

### 阶段 6：浏览器化

- web Worker 入口、BrowserWorkerTransport、VirtualWorkspace、内置默认配置、File API。
- 统一面板控制台：生产 Worker；开发 WS + Node dev server。
- 实现历史（默认 3、上限 10）、golden 对比、run-to-run 对比、时间/空间指标、单活动任务、终止即丢弃。
- `vite build` 必须通过，且 Worker bundle 无 Node 依赖。

### 阶段 7：清理

- 删除 `core/scripts`、旧 server 路径、旧文档命令。
- 更新 `rush.json`、lockfile、README、docs、`.gitignore`。
- 清理无用依赖、导出、临时兼容层；确认包边界。

### 阶段 8：验收

- `rush build`、core/runtime tests、CLI `gate`、parity 基线、web 的静态/node 模式构建、dev 控制台冒烟。
- 独立子代理逐项对照本文档验收；失败修复后重新验收。

---

## 14. 风险与取舍

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| Node worker_threads 直接加载 TS | worker 无法启动 | esbuild 打包 worker；开发时先构建 |
| 浏览器内存约 268 MB heap | 移动端/低内存标签页可能崩溃 | 只保证单 GT6；默认释放候选；历史只存文本；单活动任务 |
| Web Crypto 异步 | hash 接口全链路 async | runtime 注入 `HashProvider`，Node/浏览器同一签名 |
| 终止即取消 | 部分结果/编译缓存丢失 | 下次重新编译 16–35 ms；历史由主线程保留 |
| dev 与生产能力不同 | 用户误以为生产能写仓库 | UI 显式显示模式与能力 |
| 配置/产物从 core 迁到 node | 文档/脚本路径大量更新 | 阶段 4 集中迁移并 grep 校验 |
| web 构建期读取 node 配置 | 构建路径耦合 | 作为数据依赖处理；Vite alias/`?raw`；不引入 node 运行时 |
| 跨平台回归与部署 | 门禁依赖人工易漂移 | 已接入 `.github/workflows/ci.yml`（双系统 5 包全门禁）与 `.github/workflows/pages.yml`（静态 REPL 自动发布） |
| 浏览器空间指标不精确 | 无法跨平台比较内存 | 时间必报；内存尽力；始终报对象计数；由 `@gt6tg/bench` Headless Chrome CDP 校验 0 `longtask` |

---

## 15. 验收标准

1. 5 包全绿：`core` / `runtime` / `node` / `bench` / `web` 的 `typecheck`、`oxlint`、`oxfmt --check` 与单测全部通过。
2. CLI 门禁（`lint` / `parity` / `kb:validate --strict`）通过：
   - `mismatch=0`
   - `unknownMismatch=0`
   - `unknown=774`
   - `hash=db41064a4b4c34dd`
   - `roundTrip.ok=true`
3. CLI `lint/parity/hash/perf` 均可独立运行，退出码语义正确。
4. Node dev server：托管 `packages/web/dist`、配置读写、IO 检查、生成、单条测试、停止任务均可用；配置保存为原子写 + 备份。
5. 浏览器静态 REPL 生产构建：
   - `vite build` 与 `vite build --mode node` 均成功，零 `naive-ui` 运行时依赖、零 `node:*` 引用；
   - Dedicated Worker 模式支持 3 层解耦数据源（内置轻量样本 / GitHub Raw / 本地拖放 `Transferable` 零拷贝）、GT6CE `NameExpr` 三语解释、GT6 KB / Legacy 双轨 trace、Track B 三引擎对比与双向时期差异。
6. 包边界：
   - `core`/`runtime` 无 `node:*`/fs/DOM；
   - `node` 仅 Node；
   - `web` 仅浏览器；
   - 无 `core → runtime/node/web`、`runtime → node/web`、`web → node` 的运行时依赖。
7. 文档中的路径、命令、包名与实际仓库一致；`packages/legacy/workplace/` 保持只读不被基准或构建改动。
