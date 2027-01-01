import { compileConfig } from '../compile-config';
import type { ProjectConfigV2 } from '../types/config';
import type { LangEntry } from '../types/lang';
import type { TimingReport } from '../types/timing';
import type { GenerationResult } from './apply';
import { generateFromEntries } from './apply';
import { generateWithForward } from './forward';
import { generateWithStream } from './stream';

export type LegacyEngineKind = 'pattern' | 'stream' | 'forward' | 'auto';
export type ResolvedLegacyEngine = 'pattern' | 'stream' | 'forward';

export interface LegacyEngineOptions {
  /** 选择执行引擎；默认 `'auto'`（优先 `pattern`，编译超限或回溯超预算时安全回退 `stream`）。 */
  engine?: LegacyEngineKind;
  /** `pattern` 单条目 DFS 搜索步数预算；省略时使用 `DEFAULT_MAX_SEARCH_STEPS`。 */
  maxSearchSteps?: number;
}

export interface LegacyEngineRunResult extends GenerationResult {
  requestedEngine: LegacyEngineKind;
  resolvedEngine: ResolvedLegacyEngine;
  fallbackReason?: 'pattern-limit-exceeded' | 'search-budget-exceeded';
  compileTimings?: TimingReport;
  budgetExceededKeys: number;
}

/**
 * Legacy GT6 `.lang` 替换算法统一调度入口。
 *
 * - `'pattern'`：编译期展开模板自动机（低活堆、与生成对数 $P$ 解耦）；
 * - `'stream'`：正向流式枚举 + 原文优先过滤（语义最简、安全回退）；
 * - `'forward'`：忠实复刻原始 C++ 的全量笛卡尔积物化基线；
 * - `'auto'`：先走 `pattern`，触发 `MAX_PATTERNS_PER_GROUP` 溢出或 `maxSearchSteps` 预算耗尽时自动回退 `stream`。
 */
export function runLegacyEngine(
  config: ProjectConfigV2,
  sourceEntries: readonly LangEntry[],
  fallbackEntries: readonly LangEntry[],
  options: LegacyEngineOptions = {},
): LegacyEngineRunResult {
  const requested = options.engine ?? 'auto';

  if (requested === 'forward') {
    const result = generateWithForward(config, sourceEntries, fallbackEntries);
    return {
      ...result,
      requestedEngine: requested,
      resolvedEngine: 'forward',
      budgetExceededKeys: 0,
    };
  }

  if (requested === 'stream') {
    const result = generateWithStream(config, sourceEntries, fallbackEntries);
    return {
      ...result,
      requestedEngine: requested,
      resolvedEngine: 'stream',
      budgetExceededKeys: 0,
    };
  }

  if (requested === 'pattern') {
    const compiled = compileConfig(config);
    const result = generateFromEntries(compiled, sourceEntries, fallbackEntries, {
      maxSearchSteps: options.maxSearchSteps,
    });
    return {
      ...result,
      requestedEngine: requested,
      resolvedEngine: 'pattern',
      compileTimings: compiled.timings,
      budgetExceededKeys: result.budgetExceededKeys ?? 0,
    };
  }

  // 'auto': 尝试 pattern，遇到模式数超限或搜索预算耗尽自动降级 stream，保证 100% 确定性与有界耗时。
  let compiled: ReturnType<typeof compileConfig>;
  try {
    compiled = compileConfig(config);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('超过上限')) {
      const fallbackResult = generateWithStream(config, sourceEntries, fallbackEntries);
      return {
        ...fallbackResult,
        requestedEngine: requested,
        resolvedEngine: 'stream',
        fallbackReason: 'pattern-limit-exceeded',
        budgetExceededKeys: 0,
      };
    }
    throw error;
  }

  const patternResult = generateFromEntries(compiled, sourceEntries, fallbackEntries, {
    maxSearchSteps: options.maxSearchSteps,
  });
  const exceeded = patternResult.budgetExceededKeys ?? 0;
  if (exceeded > 0) {
    const fallbackResult = generateWithStream(config, sourceEntries, fallbackEntries);
    return {
      ...fallbackResult,
      requestedEngine: requested,
      resolvedEngine: 'stream',
      fallbackReason: 'search-budget-exceeded',
      compileTimings: compiled.timings,
      budgetExceededKeys: exceeded,
    };
  }

  return {
    ...patternResult,
    requestedEngine: requested,
    resolvedEngine: 'pattern',
    compileTimings: compiled.timings,
    budgetExceededKeys: 0,
  };
}
