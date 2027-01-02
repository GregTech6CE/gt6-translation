import type { LangEntry } from '../types/lang';
import type { TimingReport } from '../types/timing';
import type { CompiledProject } from './compile';
import type { Candidate } from './matcher';
import { Matcher, dedupeCandidates, selectCandidateByModel } from './matcher';
import type { GeneratorModel } from './model';
import { createTimer } from './timing';

export interface GenerationStats {
  sourceKeys: number;
  outputKeys: number;
  unknownKeys: number;
  /** 命中规则/词典或 fallback 且译文与英文原文相同的条目数；unknown 条目不计入。 */
  sameAsEnglish: number;
  conflictKeys: number;
  matchedKeys: number;
}

export interface ApplyResult {
  output: Map<string, string>;
  unknown: Set<string>;
  stats: GenerationStats;
}

export interface GenerationResult extends ApplyResult {
  /** 按原文值聚合的候选；调用方可在测试/调试时查看。 */
  candidatesByValue: Map<string, Candidate[]>;
  /** 匹配、去重、apply 的分阶段耗时。 */
  timings: TimingReport;
  /** pattern 引擎触发 maxSearchSteps 预算中止的条目数（forward/stream 恒为 0）。 */
  budgetExceededKeys?: number;
}

export interface GenerateOptions {
  /** pattern 匹配器单条目搜索步数上限；省略时使用 `DEFAULT_MAX_SEARCH_STEPS`。 */
  maxSearchSteps?: number;
}

/** fallback 必须首次获胜，对齐 C++ 的 std::map::insert。 */
export function buildFallbackMap(entries: readonly LangEntry[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const entry of entries) {
    if (!map.has(entry.key)) map.set(entry.key, entry.value);
  }
  return map;
}

/**
 * 仅依赖 `GeneratorModel` 的公共 apply 管线，供 `pattern` / `stream` / `forward` 三引擎共享同一冲突与回退口径。
 */
export function applyCandidatesWithModel(
  model: GeneratorModel,
  entries: readonly LangEntry[],
  candidatesByValue: Map<string, Candidate[]>,
  fallbackMap: Map<string, string>,
): ApplyResult {
  const output = new Map<string, string>();
  const unknown = new Set<string>();
  let sameAsEnglish = 0;
  let conflictKeys = 0;
  let matchedKeys = 0;

  for (const entry of entries) {
    const list = candidatesByValue.get(entry.value) ?? [];
    if (list.length > 1) {
      // 只统计对当前 key 真正可用的候选（namespace 前缀过滤之后），
      // 否则同一原文在不同 namespace 下的正常多译文会被误算成冲突。
      let firstTarget: string | undefined;
      let hasConflict = false;
      for (const candidate of list) {
        if (candidate.namespace && !entry.key.startsWith(candidate.namespace)) continue;
        if (firstTarget === undefined) {
          firstTarget = candidate.target;
        } else if (candidate.target !== firstTarget) {
          hasConflict = true;
          break;
        }
      }
      if (hasConflict) conflictKeys++;
    }

    const selected = list.length > 0 ? selectCandidateByModel(model, entry.key, list) : undefined;
    if (selected) {
      output.set(entry.key, selected.target);
      matchedKeys++;
      if (selected.target === entry.value) sameAsEnglish++;
      continue;
    }

    const fallback = fallbackMap.get(entry.key);
    if (fallback !== undefined) {
      output.set(entry.key, fallback);
      if (fallback === entry.value) sameAsEnglish++;
      continue;
    }

    // unknown 条目沿用英文原文，但不算“译文与英文相同”：它没有命中任何译文。
    output.set(entry.key, entry.value);
    unknown.add(entry.key);
  }

  return {
    output,
    unknown,
    stats: {
      sourceKeys: entries.length,
      outputKeys: output.size,
      unknownKeys: unknown.size,
      sameAsEnglish,
      conflictKeys,
      matchedKeys,
    },
  };
}

/**
 * 把候选与 fallback 应用到词条，产出输出表、unknown 集合与统计。
 *
 * 与 C++ 原型一致：候选先按 namespace 前缀过滤，再由 (gen,ri,combo) 取最后；
 * 未命中候选时用 fallback（首次获胜），仍未命中则原样输出并记入 unknown。
 *
 * `core.generateFromEntries` 与 runtime 的 JobRunner 共用这一段，避免两份实现漂移。
 */
export function applyCandidatesToEntries(
  compiled: CompiledProject,
  entries: readonly LangEntry[],
  candidatesByValue: Map<string, Candidate[]>,
  fallbackMap: Map<string, string>,
): ApplyResult {
  return applyCandidatesWithModel(compiled.model, entries, candidatesByValue, fallbackMap);
}

/**
 * 对完整输入执行 pattern 匹配并生成输出。
 *
 * 与原型一致：候选按“原文值”聚合；同一个值可能被不同 key/namespace 匹配到多条候选，
 * 最终由 key 前缀过滤 + (gen,ri,combo) 取最后。
 */
export function generateFromEntries(
  compiled: CompiledProject,
  sourceEntries: readonly LangEntry[],
  fallbackEntries: readonly LangEntry[],
  options: GenerateOptions = {},
): GenerationResult {
  const timer = createTimer('generate');
  const matcher = new Matcher(compiled);
  const candidatesByValue = new Map<string, Candidate[]>();
  const matchOptions = options.maxSearchSteps !== undefined ? { maxSearchSteps: options.maxSearchSteps } : undefined;
  let budgetExceededKeys = 0;
  // compileProject 已将所有模型与词法命名空间注册为 NamespaceNode 终结节点，
  // 同一 (namespaceNode.id, value) 具有完全等价的匹配候选，命中缓存即可跳过重复回溯。
  const seenByNs = new Map<number, Map<string, boolean>>();

  for (const entry of sourceEntries) {
    const nsId = matcher.namespaceNode(entry.key).id;
    let nsSeen = seenByNs.get(nsId);
    if (!nsSeen) seenByNs.set(nsId, (nsSeen = new Map()));
    const prevExceeded = nsSeen.get(entry.value);
    if (prevExceeded !== undefined) {
      if (prevExceeded) budgetExceededKeys++;
      continue;
    }

    const matched = matcher.match(entry.key, entry.value, matchOptions);
    nsSeen.set(entry.value, matched.budgetExceeded);
    if (matched.budgetExceeded) budgetExceededKeys++;
    if (matched.candidates.length === 0) continue;
    let list = candidatesByValue.get(entry.value);
    if (!list) candidatesByValue.set(entry.value, (list = []));
    for (const candidate of matched.candidates) list.push(candidate);
  }
  timer.mark('match');

  for (const [value, list] of candidatesByValue) {
    if (list.length > 1) candidatesByValue.set(value, dedupeCandidates(compiled, list));
  }
  timer.mark('dedupe');

  const applied = applyCandidatesWithModel(
    compiled.model,
    sourceEntries,
    candidatesByValue,
    buildFallbackMap(fallbackEntries),
  );
  timer.mark('apply');

  return { ...applied, candidatesByValue, timings: timer.finish(), budgetExceededKeys };
}
