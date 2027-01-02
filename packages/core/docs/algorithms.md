# 双轨翻译算法形式化规范

> 状态：现行规范（与 `@gt6tg/core` 代码实现 100% 对齐，所有源码均无 `node:*` 依赖）。
>
> 可复现性能基准与实测数据见 [perf-evaluation.md](perf-evaluation.md) 与仓库内套件 `packages/bench/`。

`@gt6tg/core` 面向 GregTech 6 生态的两代本地化机制实现**双轨算法架构**：

- **Track A（现代声明式主轨）**：
  1. **GT6CE `NameExpr` 运行期 AST 求值器**（`packages/core/src/gt6ce/nameExpr.ts`）——严格复刻 GT6CE 1.20.1/1.21.1 原生多语言名称表达式树与标签组合器；
  2. **GT6 1.7.10 知识库 5 阶段声明式合成器**（`packages/core/src/kb/generateGt6.ts`、`era.ts`、`locale.ts`、`syncGt6ce.ts`）——基于 `knowledge/*.jsonl`、前缀 Trie、多语种/地区变体、Mojang 时期档位与附属层治理。
- **Track B（Legacy GT6 `.lang` 替换算法族）**：
  - **`pattern`**（默认，`compile.ts` + `matcher.ts` + `lexicon.ts`）：编译期展开模板自动机（`LIT`/`LEX`/`REDUCE`），具备 `maxSearchSteps` 硬预算；
  - **`stream`**（速度与安全回退，`stream.ts`）：正向流式枚举 + 原文优先立即过滤；
  - **`forward`**（基线对照，`forward.ts`）：忠实复刻原始 C++ `Replacer::generate_map` 的全量笛卡尔积物化；
  - **`auto`**（统一调度，`legacyEngine.ts`）：优先 `pattern`，在触发 `PatternLimitExceededError` 或 `maxSearchSteps` 耗尽时自动降级 `stream`。

---

## 1. Track A：声明式现代管线

### 1.1 GT6CE `NameExpr` AST 文法与 `O(1)` 复杂度证明

对照 GT6CE `gregtech.engine.material.{NameExpr,NameExprEvaluator,MaterialNameResolver,TagNameTranslations}`，`NameExpr` 定义为 4 变体不可变有限语法树：

$$
\begin{aligned}
\text{Expr} &::= \text{Key}(k,\, f^{?}) \\
&\mid \text{Material}(m,\, s^{?},\, f^{?}) \qquad s \in \{\text{ore},\, \text{dust},\, \text{rock}\} \\
&\mid \text{Format}(b,\, q^{?},\, [e_1,\dots,e_r]) \qquad q \in \{\text{wood},\text{stone},\text{native},\text{polymer},\text{fuel}\} \cup \text{HostIds} \\
&\mid \text{Override}(k,\, e_{\text{fallback}})
\end{aligned}
$$

**求值语义**（在任意目标语言映射 $S : \text{Key} \rightharpoonup \text{String}$ 上，如 `en_us` / `zh_cn` / `ja_jp`）：

1. $\llbracket \text{Key}(k, f) \rrbracket_S = S[k]$（若存在），否则 $f$（若缺省返回 `null`）。
2. $\llbracket \text{Material}(m, s, f) \rrbracket_S$ 依次尝试 $S[\text{material.gt6ce.}m\text{.}s]$（当 $s$ 非空）、$S[\text{material.gt6ce.}m]$、$f$。
3. $\llbracket \text{Format}(b, q, [e_1,\dots,e_r]) \rrbracket_S$ 依次尝试模板键 $S[b\text{.}q]$（当 $q$ 非空）、$S[b]$；若任一子表达式求值为 `null` 则返回 `null`；否则对模板执行**单遍** `substituteJavaFormat`（处理 `%%`、`%s`、`%1$s`/`%2$s`，绝不重扫已替换参数值）。
4. $\llbracket \text{Override}(k, e) \rrbracket_S = S[k]$（若存在，代表静态整名覆写，如 `oredict.platePaper`），否则 $\llbracket e \rrbracket_S$。

**终止性与时空复杂度证明**：

- 构造器 `buildMaterialNameExpr` / `buildHostedOreNameExpr` 仅生成静态无环有限树，最大深度 $d \le 3$（最深路径为 `Override -> Format(ore_hosted) -> [Key(host), Override -> Format(ore) -> Material]`），节点总数 $|T| \le 6$，参数数 $r \le 2$。
- 求值器只读语言映射 $S$，从不把查表得到的译文值重新解释为键，因此**不存在环路与非终止风险**。
- 每次哈希查表为 $O(1)$，模板单遍扫描为 $O(|\text{tpl}| + \sum |\text{arg}_i|)$。对有界显示名长度，单键求值时间与额外空间均为严格 **$O(1)$**，批量求值 $K$ 个表达式为 **$O(K)$**。

**词槽与语义域白名单**：

- **5 个客观语义域**（`GT6CE_ALLOWED_DOMAINS`）：`wood`、`stone`、`native`、`polymer`、`fuel`（例如 `item.gt6ce.dust.wood`、`item.gt6ce.plate.polymer`、`block.gt6ce.ore.native`）。
- **3 个材料词槽**（`GT6CE_ALLOWED_SLOTS`）：`ore`、`dust`、`rock`。
  - 愚人金特例：`resolveGt6ceSlot` 对 `pyrite` 的 `crushed*` 前缀显式返回 `undefined`，使黄铁矿仅在原矿/矿块形态伪装为金矿石，而在粉碎矿形态还原为“粉碎黄铁矿矿石”。
- **标签组合器**（`resolveGt6ceTagName`）：覆盖 `tag.{item,block,fluid}.{gt6ce,forge,c}.*`，按精确匹配 → 两段 `form + material(slot)` → 多段 ` · ` 拼接三层求值，完整输出 `Gt6ceTagTrace`。

### 1.2 GT6 1.7.10 知识库 5 阶段声明式合成器

`generateGt6Lang` 与单条解释入口 `explainGt6Key`（`packages/core/src/kb/generateGt6.ts`）以严格 5 层确定性优先级求值每个输入键：

| 层级 | 来源 | 词条分类 | 复杂度 | 规则标识示例 |
| --- | --- | --- | --- | --- |
| Pass 1 | 知识库直连键（`materials.jsonl` / `glossary.jsonl` / `entities.jsonl`）、`itemGroup.<prefix>` 与材料派生族（`Anti*`、`Any*`、同位素、IUPAC 系统命名元素） | 材料/术语为 `batch`；实体专名为 `misc` | $O(1)$ 哈希查找 | `gt6:direct-kb-material`、`gt6:direct-kb-entity`、`gt6:derived-anti`、`gt6:derived-isotope` |
| Pass 2 | 声明式 `oredict.<Prefix><Material>` 合成：ASCII **前缀 Trie**（`matchOredictPrefix`）切分最长合法前缀（后接 `[A-Z0-9]` 边界），结合 53 条 `OREDICT_EXACT_OVERRIDES`、宿岩矿石、粉系 7 联、木材/橡胶/食品条/岩石/6.17.07 矿名别名与 `dedupSuffix` 去重 | 53 条精确覆写为 `misc`；其余构词合成均为 `batch` | $O(\text{len}(\text{prefix}))$（与前缀总数无关） | `gt6:exact-override`、`gt6:hosted-ore`、`gt6:dust-special-stem`、`gt6:ore-alias-pyrite-gold`、`gt6:glossary-pattern` |
| Pass 3 | 可选：将知识库最新材料规范名注入 `project.jsonc` 词典组后，用 `pattern` 自动机处理剩余非矿辞结构化模板（支持传入预编译 `compiledTemplate` 复用） | `batch` | 见 §2.1 | `gt6:legacy-pattern:<group>` |
| Pass 4 / 4b | 1.7.10 专属静态覆盖层（`corpus/gt6-1.7.10/overlay.lang`：提示/饮品/书页/条件兼容键）与可选 `fallbackLegacyMap` | `misc` | $O(1)$ 哈希查找 | `gt6:overlay-static`、`gt6:overlay-book`、`gt6:fallback-legacy` |
| Pass 5 | 可选第三方附属冻结层（由 `corpus/gt6-1.7.10/addons/manifest.json` 声明，支持逐附属独立开关；核心键始终优先；默认启用 `normalizeEra` 并纳入 `auditEraConsistency`） | `misc` | $O(|A|)$ 线性追加 | `gt6:addon:<id>` |

**多语种、地区变体与 Mojang 时期档位确定性约束**：

1. **语种与地区解析链**（`packages/core/src/kb/locale.ts` `resolveLocalizedTerm`）：
   - `en_us`：`locales.en_us.canonical` → `en.canonical`；
   - `zh_cn` / `zh_tw` / `zh_hk`：`locales[effective].canonical` → `zh.regionVariants[effective]` → `zh.canonical`；
   - `ja_jp` 及其他扩展语种：`locales[locale].canonical` → 外部目标语言包回退 → `en.canonical`。
2. **词槽自动去重策略**（`defaultAutoDedupPolicy`）：`zh_*` 启用 `zh-suffix`（自动为尾字“矿/粉/岩石”的材料合成 `.ore`/`.dust`/`.rock` 词槽）；`ja_jp`（使用助词模板 `%sの粉`、`%1$sの%2$s`）与 `en_us` 自动关闭（`none`），零多余去重词槽。
3. **Mojang 时期档位与排除保护**（`packages/core/src/kb/era.ts`）：
   - 通过 `isEraApplicableToLocale` 限制仅对 `mojang-eras.json` 声明的适用语言（默认 `zh_cn`）执行改写；
   - 规则按声明顺序应用，占位符保护 `excludeSubstrings`（如“下界合金/下界之星/下界石英”在 `mc-1.7.10` 下不被改写为“地狱*”）；
   - `written.book.*` 书页显式跳过时期改写，且在 `explainGt6Key` 中标注 `bypassedBook: true`。

**确定性证明与时期管线编译**：Pass 1–5 均无随机性、无迭代顺序敏感竞争（Pass 1–2 按输入键独立求值，Pass 4b/5 仅填补 `!output.has(k)`），最终输出与 `unknown` 集合按 Forge `Configuration` 属性名（剥离 `S:` 与外层引号）UTF-16 码点序稳定排序（`compareGt6LangKeys`），因此在任意平台与运行时下输出逐字节确定。`packages/core/src/kb/era.ts` 对每对 `(config, era)` 在 `WeakMap` 中预编译组合正则快路径与有序规则计划（并提供 `createEraApplier` / `createEraNormalizer` 批量预绑定闭包），使 98%+ 不含时期敏感词的词条在单次原生正则测试后零分配跳过，同时将 `auditEraConsistency` 的嵌套规则重算压为单遍快路径审计。

---

## 2. Track B：Legacy GT6 `.lang` 替换算法族

Track B 用于完整复刻并解释原始 GT6 1.7.10 `.lang` 的声明式生成器语义（`packages/node/project.jsonc` / `packages/legacy/workplace/config.yml`）。

### 2.1 共同语义模型（`model.ts` & `apply.ts`）

- **生成器粒度**：每个 dict 词条（含嵌套 dict 的每个内部 namespace）拆分为独立 `DictGenerator`；每个 `rules` 块为一个 `RuleGenerator`，全局赋予单调递增 `generatorId`。
- **命名空间合并**（`combineNamespaces(a, b)`）：空串为通配；若一方是另一方前缀则取较长者，否则返回 `null`（整条组合作废）。
- **严格三元组全序**（`isBetterOrder`）：按 `(gen, ri, combo)` 字典序**最后写入获胜**；禁止编码为单个 IEEE-754 浮点数（4× addon 下会超出 `Number.MAX_SAFE_INTEGER`）。
- **Fallback 语义**（`buildFallbackMap`）：对齐 C++ `std::map::insert`，**重复 key 首次写入获胜**（真实语料 `GregTech.fallback.lang` 含 6,705 行 / 6,673 唯一键 / 32 重复键）。
- **统一冲突口径（`conflictKeys`）**（`apply.ts:56-68`）：对每个输入 key，先过滤所有满足 `!c.namespace || key.startsWith(c.namespace)` 的有效候选；若有效候选中不同 `target` 值数量 $> 1$，则该 key 计为 1 个冲突键。真实语料上为 **`conflictKeys = 724`**（历史文档 `migration-plan.md` 中的 `122` 为早期不同统计口径，已废弃）。

### 2.2 三种纯 TS 引擎实现与复杂度

| 引擎 | 核心机制 | 时间复杂度 | 空间复杂度 | 定位 |
| --- | --- | --- | --- | --- |
| **`pattern`**（默认） | `compileProject` 将全工程命名空间（含子规则与 `LEX` 内部命名空间）注册为完备 `NamespaceNode` 终结节点并展开 `LIT`/`LEX`/`REDUCE` 指令；执行器复用栈与 `(namespaceNode.id, value)` 批量去重缓存，非 trace 模式下对多操作模式启用 `(opIndex, position)` 死状态记忆化 | 编译 $O(C_{\text{pat}} + R_{\text{lex}})$；失败路径记忆化为 $O(n \cdot |\text{ops}|)$，匹配单条硬上限 $B_{\text{search}}$ | $O(C_{\text{pat}} + R_{\text{lex}} + M)$（与总生成对数 $P$ 解耦） | 默认引擎；低活堆、400 万对爆炸不退化、支持单条 `LIT/LEX/REDUCE/EMIT` trace |
| **`stream`** | 仅物化被其他规则 `subs` 引用的组 `referenced`；中小规则走 1/2 槽位紧凑循环先拼原文查 `inputValues.has(src)`；单条规则原始笛卡尔积超过阈值（`250,000`）时按需惰性构建按首/尾字符分桶的 UTF-16 有序前缀/后缀索引做双向锚点剪枝，并按原始 `origIdx * stride` 精确还原 `combo` | 中小规则 $O(P + K + M)$；高扇出规则按输入首/尾匹配度剪枝至 $O(U \log U + |A| + |B| + k_A \cdot k_B)$ | $O(R + U + M)$ | 全场景绝对速度优（兼顾 `real`/`scale4` 与 `explode`）；`pattern` 超限/超预算的安全回退 |
| **`forward`** | 复用 `model.resolveGroup` 全量物化所有 `completed` 组笛卡尔积到 `Map<src, Candidate[]>`，再逐 key 查找 | $O(P + K)$ | $O(P + U)$ | 忠实复刻原始 C++ `Replacer.cpp` 全量物化基线，供基准对照与原理解析 |

### 2.3 最坏回溯上界与 `maxSearchSteps` 预算机制

对含 $m$ 个 `LEX` 槽位的单个 `CompiledPattern`，若输入 token 长度为 $n$，第 $j$ 个 `LEX` 槽位在词法 Trie 上可匹配的平均/最坏词条分支数为 $b_j$（受剩余最小/最大长度 `rem.min` / `rem.max` 约束），则无预算保护时单条匹配的最坏 DFS 步数上界为：

$$
T_{\text{worst}}(\text{pattern}) = O\!\left(\prod_{j=1}^{m} b_j\right)
$$

当规则图包含多个宽词典连续槽位且输入由高频重复短词组成时，该乘积可能呈指数增长。为此 `Matcher.match`（`packages/core/src/engine/matcher.ts:135-370`）强制将两个计数器分离：

- **`traceMaxSteps`**（默认 `400`，兼容别名 `maxSteps`）：仅限制诊断日志数组长度，不影响搜索正确性；
- **`maxSearchSteps`**（默认 `DEFAULT_MAX_SEARCH_STEPS = 100_000`）：硬限制单条目 DFS 访问步数。一旦 `++budget.steps > budget.max`，立即中止回溯、标记 `budgetExceeded: true` 并写入 `{ stage: 'reject', data: { reason: 'search-budget-exceeded' } }`。

统一调度入口 `runLegacyEngine(..., { engine: 'auto' })`（`packages/core/src/engine/legacyEngine.ts`）据此给出**最坏多项式时间保证**：

1. 若 `compileConfig` 抛出类型化 `PatternLimitExceededError`（超过 `MAX_PATTERNS_PER_GROUP = 50_000`），自动降级至 `stream`（`fallbackReason: 'pattern-limit-exceeded'`）；
2. 若 `pattern` 匹配阶段任一条目触发 `budgetExceededKeys > 0`，自动降级至 `stream` 重新生成（`fallbackReason: 'search-budget-exceeded'`），保证输出 100% 确定且与 C++ / `forward` 零差异。

### 2.4 环检测与真实 Trace 走查实例

- **环检测**：静态检查阶段 `lintProject`（`packages/core/src/config/lint.ts:55-86`）对组依赖图执行三色 DFS（`visiting` / `visited` + 调用栈），将每个环按字典序最小节点规范旋转去重并报告 `group.cycle` warning；编译阶段 `compileGroup` / `boundsFor`（`compile.ts:91,232`）与 `resolveGroup`（`model.ts:154`）使用访问集合在回边处安全截断，杜绝栈溢出。
- **真实 Trace 走查实例**（以多命名空间歧义词 `S:oredict.oreMercury` = `"Mercury Ore"` 为例）：
  1. `tokenize`: `"Mercury Ore"` → `["Mercury", "Ore"]`（ASCII 快路径，跳过空白）；
  2. `namespace`: 沿 `namespaceRoot` 走到最深节点 `S:oredict.ore`，收集有效候选 pattern；
  3. `pattern`: 命中 `LEX(material) | LIT(Ore) | REDUCE(ore:0)`（通过 `min/max`、`last={"Ore"}`、`required=["Ore"]`）；
  4. `lex`: 在 `material` 词法 Trie 上命中 `"Mercury"`，按 `entry.namespace` 过滤保留 `S:oredict.ore -> "水星"`（过滤掉 `S:oredict.dust -> "汞"`）；
  5. `lit`: 匹配 `"Ore"`；
  6. `reduce`: 合并命名空间 `combineNs("S:oredict.ore", "S:oredict.ore") = "S:oredict.ore"`，套用模板 `"{0}矿石"` 得 `"水星矿石"`；
  7. `emit` / `select`: 按 `(gen, ri, combo)` 选定最终译文 `"水星矿石"`。

---

## 3. 设计边界与失效模式表

| 边界 / 机制 | 精确阈值与位置 | 触发行为与兜底路径 |
| --- | --- | --- |
| 最大 Token 长度 | `MAX_TOKENS = 128`（`compile.ts:7`） | 超长条目（如 200+ 字符长散文/书页）直接被 `Matcher` 拒绝进入 `fallback` / `unknown`，不参与模板回溯 |
| 单组最大展开模式数 | `MAX_PATTERNS_PER_GROUP = 50_000`（`compile.ts:8`） | `compileProject` 抛出 `PatternLimitExceededError`；`engine: 'auto'` 捕获后无缝回退 `stream` |
| 单条目 DFS 搜索预算 | `DEFAULT_MAX_SEARCH_STEPS = 100_000`（`matcher.ts:21`） | 触顶中止回溯并置 `budgetExceeded = true`；`engine: 'auto'` 自动回退 `stream` 保障结果完整 |
| 多槽词内拼接（Multi-sub Affix） | `lexicon.ts:141-142` 仅在编译期特化 `rule.subs.length === 1` 的词内拼接 | `lintProject` 报告 `rule.affix-multi-sub` warning（`lint.ts:217-227`）；需要多槽词内拼接时改走 `stream` 或拆分规则 |
| 空白不作为 Token | `tokenizer.ts:1-65` 跳过所有空白字符 | 英文原文中若仅凭空格数区分词条则会产生同 token 序列碰撞；由模板字面量 + 命名空间前缀隔离，必要时走静态覆写/overlay |
| 组依赖环 | `lint.ts:55-86` / `compile.ts:91,232` | `lint` 报告 `group.cycle` warning；编译与正向求值在回边安全返回空集，不死循环 |
| 缺失组引用 | `lint.ts:238-243` | `lint` 报告 `group.missing` error，CLI `lint` / `gate` 返回非零退出码 |
| 书页与散文长文本 | `written.book.*`（GT6 729 页）、提示/指南长文本 | 不适合词法模板替换；Track A 显式归类为 `misc` 走 `overlay.lang` 且跳过时期改写 |
| 跨语种时期误改 | `era.ts` `isEraApplicableToLocale` | 中文 `mojang-eras.json` 默认仅作用于 `zh_cn`，传入 `ja_jp` / `en_us` 时自动跳过并记录 `skippedForLocale: true` |
