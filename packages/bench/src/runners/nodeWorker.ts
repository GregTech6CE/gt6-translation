import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NodeEngineClient } from '../../../node/src/engine-client.ts';
import type { LegacyScenarioDataset } from '../generators/index.ts';
import { findRepoRoot } from '../generators/index.ts';
import { medianStages, roundMs, snapshotMemory, startGcTracker, summarizeDistribution } from '../stats.ts';
import type { BenchmarkEntry, StageBreakdownMs } from '../types.ts';

/**
 * Node `worker_threads` 基准：通过 `@gt6tg/node` 的 `NodeEngineClient`（`@gt6tg/runtime` `JobRunner`）
 * 测算跨线程通信、分块让渡与编译缓存的真实端到端耗时。
 */
export async function runNodeWorkerBench(
  dataset: LegacyScenarioDataset,
  options: { warmup: number; runs: number; repoRoot?: string },
): Promise<BenchmarkEntry> {
  const repoRoot = options.repoRoot ?? findRepoRoot();
  const workerBundle = join(repoRoot, 'packages/node/.build/worker.cjs');
  if (!existsSync(workerBundle)) {
    return {
      id: `${dataset.descriptor.id}:pattern:node-worker`,
      scenario: dataset.descriptor.id,
      track: 'track-b',
      engine: 'pattern (worker_threads)',
      runner: 'node-worker',
      status: 'skipped',
      reason: 'worker-bundle-missing (run npm --prefix packages/node run build:worker)',
    };
  }

  const client = new NodeEngineClient({ workerUrl: pathToFileURL(workerBundle) });
  const gc = startGcTracker();

  try {
    const runOnce = async (coldCompile: boolean) => {
      const t0 = performance.now();
      const compiled = await client.compile(dataset.configText);
      const compileWall = coldCompile ? roundMs(compiled.timings.totalMs) : 0;

      const run = await client.run({
        compileId: compiled.compileId,
        sourceText: dataset.sourceText,
        fallbackText: dataset.fallbackText,
        lineEnding: 'lf',
        scope: 'all',
        includeArtifacts: false,
      });
      const total = roundMs(performance.now() - t0);
      const phases = run.summary.timings.phases;
      const findPhase = (name: string) => {
        const hit = phases.find((p) => p.name === name);
        return hit ? roundMs(hit.ms) : undefined;
      };
      const stages: StageBreakdownMs = {
        compile: compileWall,
        match: findPhase('match'),
        dedupe: findPhase('dedupe'),
        apply: findPhase('apply'),
        total,
        extra: {
          workerGenerateMs: roundMs(run.summary.timings.totalMs),
          workerOverheadMs: roundMs(Math.max(0, total - compileWall - run.summary.timings.totalMs)),
        },
      };
      return { stages, run };
    };

    const cold = await runOnce(true);
    for (let w = 0; w < options.warmup; w++) await runOnce(false);

    const warmStages: StageBreakdownMs[] = [];
    let last = cold;
    for (let i = 0; i < options.runs; i++) {
      last = await runOnce(false);
      warmStages.push(last.stages);
    }

    const gcStats = gc.stop();
    const mem = snapshotMemory();
    const outputHash = last.run.summary.hash;
    const expectedHash = dataset.expectedHash;

    return {
      id: `${dataset.descriptor.id}:pattern:node-worker`,
      scenario: dataset.descriptor.id,
      track: 'track-b',
      engine: 'pattern (worker_threads)',
      runner: 'node-worker',
      status: 'ok',
      cold: cold.stages,
      warm: {
        warmupRuns: options.warmup,
        measuredRuns: options.runs,
        totalMs: summarizeDistribution(warmStages.map((s) => s.total)),
        stagesMedianMs: medianStages(warmStages),
      },
      memory: mem,
      gc: gcStats,
      parity: {
        checked: expectedHash !== undefined,
        ok: expectedHash === undefined || outputHash === expectedHash,
        outputHash,
        ...(expectedHash ? { expectedHash } : {}),
        sourceKeys: last.run.summary.stats.sourceKeys,
        outputKeys: last.run.summary.stats.outputKeys,
        unknownKeys: last.run.summary.stats.unknownKeys,
        conflictKeys: last.run.summary.stats.conflictKeys,
      },
    };
  } finally {
    client.close();
  }
}
