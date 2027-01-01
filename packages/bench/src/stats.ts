import { createHash } from 'node:crypto';
import { PerformanceObserver } from 'node:perf_hooks';
import type { DistributionStats, GcPauseMetrics, MemoryMetrics, StageBreakdownMs } from './types.ts';

/** 确定性 32 位伪随机数生成器（mulberry32），用于合成语料可复现生成。 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sha256Text(parts: Iterable<string>): string {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest('hex');
}

/** 与 `@gt6tg/runtime` `hashOutput` 完全对齐的输出 Map 指纹（sha256 前 16 位）。 */
export function hashOutputMap(output: ReadonlyMap<string, string>): string {
  const hash = createHash('sha256');
  for (const [key, value] of output) {
    hash.update(key);
    hash.update('\u0000');
    hash.update(value);
    hash.update('\n');
  }
  return hash.digest('hex').slice(0, 16);
}

export function roundMs(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 线性插值百分位数（p 范围 0..100）。 */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (rank - lo);
}

export function summarizeDistribution(rawSamples: readonly number[]): DistributionStats {
  const samples = rawSamples.map(roundMs);
  const sorted = [...samples].sort((a, b) => a - b);
  const count = sorted.length;
  const mean = count === 0 ? 0 : samples.reduce((sum, v) => sum + v, 0) / count;
  const variance = count === 0 ? 0 : samples.reduce((sum, v) => sum + (v - mean) ** 2, 0) / count;
  return {
    count,
    min: roundMs(sorted[0] ?? 0),
    p50: roundMs(percentile(sorted, 50)),
    p95: roundMs(percentile(sorted, 95)),
    p99: roundMs(percentile(sorted, 99)),
    max: roundMs(sorted[count - 1] ?? 0),
    mean: roundMs(mean),
    stddev: roundMs(Math.sqrt(variance)),
    samples,
  };
}

export function medianStages(samples: readonly StageBreakdownMs[]): StageBreakdownMs {
  const keys = ['io', 'parse', 'compile', 'match', 'dedupe', 'apply', 'write', 'total'] as const;
  const out: StageBreakdownMs = { total: 0 };
  for (const key of keys) {
    const vals = samples.map((s) => s[key]).filter((v): v is number => typeof v === 'number');
    if (vals.length === 0) continue;
    const sorted = vals.sort((a, b) => a - b);
    out[key] = roundMs(percentile(sorted, 50));
  }
  const extraKeys = new Set<string>();
  for (const sample of samples) {
    for (const k of Object.keys(sample.extra ?? {})) extraKeys.add(k);
  }
  if (extraKeys.size > 0) {
    const extra: Record<string, number> = {};
    for (const k of extraKeys) {
      const vals = samples.map((s) => s.extra?.[k]).filter((v): v is number => typeof v === 'number');
      if (vals.length > 0) {
        const sorted = vals.sort((a, b) => a - b);
        extra[k] = roundMs(percentile(sorted, 50));
      }
    }
    out.extra = extra;
  }
  return out;
}

export function snapshotMemory(): MemoryMetrics {
  const usage = process.memoryUsage();
  return {
    heapUsedBytes: usage.heapUsed,
    rssBytes: usage.rss,
    maxRssKb: process.resourceUsage().maxRSS,
  };
}

export interface GcTracker {
  stop(): GcPauseMetrics;
}

/** 观测执行窗口内的 V8 GC 暂停次数与时长。 */
export function startGcTracker(): GcTracker {
  let count = 0;
  let totalPauseMs = 0;
  let maxPauseMs = 0;
  let observer: PerformanceObserver | null = null;
  try {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        count++;
        totalPauseMs += entry.duration;
        if (entry.duration > maxPauseMs) maxPauseMs = entry.duration;
      }
    });
    observer.observe({ entryTypes: ['gc'] });
  } catch {
    observer = null;
  }

  return {
    stop(): GcPauseMetrics {
      if (observer) {
        for (const entry of observer.takeRecords()) {
          count++;
          totalPauseMs += entry.duration;
          if (entry.duration > maxPauseMs) maxPauseMs = entry.duration;
        }
        observer.disconnect();
      }
      return {
        count,
        totalPauseMs: roundMs(totalPauseMs),
        maxPauseMs: roundMs(maxPauseMs),
      };
    },
  };
}
