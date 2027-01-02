import {
  applyCandidatesToEntries,
  buildFallbackMap,
  createTimer,
  dedupeCandidates,
  Matcher,
  type Candidate,
  type CompiledProject,
  type LangEntry,
} from '@gt6tg/core';
import type { Clock } from './clock';
import { roundMs } from './clock';
import type { HashProvider } from './hash';
import { hashOutput } from './hash';
import type { RunResult, RunSummary } from './run-summary';

export type JobScope = { kind: 'all' } | { kind: 'keys'; keys: readonly string[] };
export type JobProgressPhase = 'prepare' | 'run' | 'done';

export interface JobProgress {
  jobId: string;
  phase: JobProgressPhase;
  processed: number;
  total: number;
}

export interface JobCancelSignal {
  readonly cancelled: boolean;
}

/** 协作式取消触发时抛出的类型化错误（不强杀 Worker，可保留编译缓存）。 */
export class JobCancelledError extends Error {
  readonly code = 'job-cancelled';

  constructor(readonly jobId: string) {
    super(`任务已取消：${jobId}`);
    this.name = 'JobCancelledError';
  }
}

export interface JobRunInput {
  jobId: string;
  compileId: string;
  compiled: CompiledProject;
  sourceEntries: readonly LangEntry[];
  fallbackEntries?: readonly LangEntry[];
  scope?: JobScope;
  includeCandidates?: boolean;
  /** 每处理多少条让出一次事件循环；默认 4096。 */
  chunkSize?: number;
  /** 协作式取消信号；在每个分块边界检查。 */
  signal?: JobCancelSignal;
  hash: HashProvider;
  clock: Clock;
  onProgress?: (progress: JobProgress) => void;
}

const DEFAULT_CHUNK_SIZE = 4096;

/**
 * 分块执行完整的 match/dedupe/apply 流程。
 *
 * 每块结束通过 `MessageChannel` 让出一次事件循环（规避浏览器嵌套 `setTimeout(0)` 的 4 ms 钳制），
 * 使 Worker 能即时响应 `job.cancel` / `metrics.snapshot` 与进度推送；
 * 去重与 apply 直接复用 core 的 `dedupeCandidates` / `applyCandidatesToEntries`，
 * 输出与统计口径和 `core.generateFromEntries` 完全一致。
 */
export class JobRunner {
  async run(input: JobRunInput): Promise<RunResult> {
    const startedAt = input.clock.now();
    const scope = input.scope ?? { kind: 'all' };
    const entries = selectEntries(input.sourceEntries, scope);
    const total = entries.length;
    const requestedKeys = scope.kind === 'keys' ? scope.keys.length : input.sourceEntries.length;
    const chunkSize = Math.max(1, Math.trunc(input.chunkSize ?? DEFAULT_CHUNK_SIZE));

    const checkCancelled = () => {
      if (input.signal?.cancelled) {
        throw new JobCancelledError(input.jobId);
      }
    };

    checkCancelled();
    emit(input, 'prepare', 0, total);

    const timer = createTimer('generate');
    const matcher = new Matcher(input.compiled);
    const candidatesByValue = new Map<string, Candidate[]>();
    const seenByNs = new Map<number, Set<string>>();

    for (let start = 0; start < total; start += chunkSize) {
      checkCancelled();
      const end = Math.min(start + chunkSize, total);
      for (let index = start; index < end; index++) {
        const entry = entries[index]!;
        const nsId = matcher.namespaceNode(entry.key).id;
        let nsSeen = seenByNs.get(nsId);
        if (!nsSeen) seenByNs.set(nsId, (nsSeen = new Set()));
        if (nsSeen.has(entry.value)) continue;
        nsSeen.add(entry.value);
        const matched = matcher.match(entry.key, entry.value);
        if (matched.candidates.length === 0) continue;
        let list = candidatesByValue.get(entry.value);
        if (!list) candidatesByValue.set(entry.value, (list = []));
        for (const candidate of matched.candidates) list.push(candidate);
      }
      emit(input, 'run', end, total);
      if (end < total) {
        await yieldToEventLoop();
        checkCancelled();
      }
    }
    timer.mark('match');
    checkCancelled();

    for (const [value, list] of candidatesByValue) {
      if (list.length > 1) candidatesByValue.set(value, dedupeCandidates(input.compiled, list));
    }
    timer.mark('dedupe');
    checkCancelled();

    const fallbackMap = buildFallbackMap(input.fallbackEntries ?? []);
    const applied = applyCandidatesToEntries(input.compiled, entries, candidatesByValue, fallbackMap);
    timer.mark('apply');

    let candidateBuckets = 0;
    let candidateItems = 0;
    for (const candidates of candidatesByValue.values()) {
      candidateBuckets++;
      candidateItems += candidates.length;
    }

    const hash = await hashOutput(input.hash, applied.output);
    checkCancelled();

    const stats = applied.stats;
    const summary: RunSummary = {
      jobId: input.jobId,
      compileId: input.compileId,
      scope: scope.kind,
      requestedKeys,
      sourceKeys: stats.sourceKeys,
      processed: total,
      stats,
      timings: timer.finish(),
      hash,
      candidateBuckets,
      candidateItems,
      durationMs: roundMs(input.clock.now() - startedAt),
    };

    emit(input, 'done', total, total);

    return {
      summary,
      output: applied.output,
      unknown: applied.unknown,
      candidatesByValue: input.includeCandidates ? candidatesByValue : new Map(),
    };
  }
}

function selectEntries(sourceEntries: readonly LangEntry[], scope: JobScope): LangEntry[] {
  if (scope.kind === 'all') return [...sourceEntries];
  const keys = new Set(scope.keys);
  return sourceEntries.filter((entry) => keys.has(entry.key));
}

function emit(input: JobRunInput, phase: JobProgressPhase, processed: number, total: number): void {
  if (!input.onProgress) return;
  try {
    input.onProgress({ jobId: input.jobId, phase, processed, total });
  } catch {
    // 进度回调只做观测，不能影响生成结果。
  }
}

/**
 * 零钳制让渡宏任务队列：
 * - 优先使用 `MessageChannel`（浏览器与 Node 均支持，不受嵌套 `setTimeout(0)` 4 ms 下限影响，用完即关闭双端端口不留句柄）；
 * - 缺失 `MessageChannel` 时回退 `setImmediate`（Node）或 `setTimeout(0)`。
 */
export function yieldToEventLoop(): Promise<void> {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.onmessage = null;
        channel.port1.close();
        channel.port2.close();
        resolve();
      };
      channel.port2.postMessage(undefined);
    });
  }
  const maybeSetImmediate = (globalThis as { setImmediate?: (cb: () => void) => unknown }).setImmediate;
  if (typeof maybeSetImmediate === 'function') {
    return new Promise((resolve) => {
      maybeSetImmediate(resolve);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}
