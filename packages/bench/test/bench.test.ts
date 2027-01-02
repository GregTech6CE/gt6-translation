import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildExplodeScenario,
  buildGt6ceTemplateScenario,
  findRepoRoot,
  loadRealLegacyScenario,
} from '../src/generators/index.ts';
import { pendingBrowserWorkerRecord, resolveBrowserBinary } from '../src/runners/browser.ts';
import { runGt6ceNameExprNodeMainBench, runLegacyNodeMainBench } from '../src/runners/nodeMain.ts';
import { mulberry32, percentile, summarizeDistribution } from '../src/stats.ts';
import type { BenchmarkReport } from '../src/types.ts';

describe('@gt6tg/bench 确定性生成器、统计工具与冒烟校验', () => {
  it('mulberry32 与 percentile / summarizeDistribution 确定性精确', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);

    expect(percentile([10, 20, 30, 40, 50], 50)).toBe(30);
    expect(percentile([10, 20, 30, 40, 50], 95)).toBe(48);

    const dist = summarizeDistribution([10, 20, 30]);
    expect(dist.count).toBe(3);
    expect(dist.mean).toBe(20);
    expect(dist.p50).toBe(20);
    expect(dist.min).toBe(10);
    expect(dist.max).toBe(30);
  });

  it('合成生成器（explode / gt6ce-template）输入 SHA-256 两次生成完全一致', () => {
    const repoRoot = findRepoRoot();
    const real = loadRealLegacyScenario(repoRoot);
    const exp1 = buildExplodeScenario(real, { leftSize: 50, rightSize: 50, hits: 10 });
    const exp2 = buildExplodeScenario(real, { leftSize: 50, rightSize: 50, hits: 10 });
    expect(exp1.descriptor.inputSha256).toBe(exp2.descriptor.inputSha256);
    expect(exp1.descriptor.sourceKeys).toBe(real.descriptor.sourceKeys + 10);

    const ce1 = buildGt6ceTemplateScenario(repoRoot, 500);
    const ce2 = buildGt6ceTemplateScenario(repoRoot, 500);
    expect(ce1.descriptor.inputSha256).toBe(ce2.descriptor.inputSha256);
    expect(ce1.expressions.length).toBe(500);
  });

  it('node-main runner 产出完整 cold/warm/stages/memory/gc/parity 且输出与 golden 一致', () => {
    const repoRoot = findRepoRoot();
    const real = loadRealLegacyScenario(repoRoot);
    const patternEntry = runLegacyNodeMainBench(real, 'pattern', { warmup: 0, runs: 1 });
    expect(patternEntry.status).toBe('ok');
    expect(patternEntry.cold?.total).toBeGreaterThan(0);
    expect(patternEntry.warm?.totalMs.count).toBe(1);
    expect(patternEntry.memory?.heapUsedBytes).toBeGreaterThan(0);
    expect(patternEntry.parity?.ok).toBe(true);
    expect(patternEntry.parity?.outputHash).toBe('db41064a4b4c34dd');
    expect(patternEntry.parity?.mismatch).toBe(0);
    expect(patternEntry.parity?.conflictKeys).toBe(724);

    const ce = buildGt6ceTemplateScenario(repoRoot, 1000);
    const ceEntry = runGt6ceNameExprNodeMainBench(ce, 'ja_jp', { warmup: 0, runs: 1 });
    expect(ceEntry.status).toBe('ok');
    expect(ceEntry.parity?.ok).toBe(true);
    expect(ceEntry.parity?.outputKeys).toBe(1000);

    // 显式校验无兄弟仓离线回退路径（CI 环境）下三语 100% 求值成功
    const ceOffline = buildGt6ceTemplateScenario(repoRoot, 500, { forceOffline: true });
    for (const loc of ['en_us', 'zh_cn', 'ja_jp'] as const) {
      const offlineEntry = runGt6ceNameExprNodeMainBench(ceOffline, loc, { warmup: 0, runs: 1 });
      expect(offlineEntry.parity?.ok, `offline ${loc}`).toBe(true);
      expect(offlineEntry.parity?.outputKeys, `offline ${loc}`).toBe(500);
    }
  }, 30_000);

  it('Browser Worker runner 辅助函数与 results/latest.json schema 一致', () => {
    const bin = resolveBrowserBinary();
    expect(bin === null || typeof bin === 'string').toBe(true);

    const pending = pendingBrowserWorkerRecord();
    expect(pending.status).toBe('pending');
    expect(pending.reason).toBe('skipped-via-cli-flag');

    const latestPath = join(findRepoRoot(), 'packages/bench/results/latest.json');
    const report = JSON.parse(readFileSync(latestPath, 'utf8')) as BenchmarkReport;
    expect(report.entries.length).toBeGreaterThanOrEqual(16);
    expect(report.browserWorker.status).toBe('ok');
    expect(report.browserWorker.transferableVerified).toBe(true);
    expect(report.browserWorker.consoleErrors).toBe(0);
    expect(report.browserWorker.allOutputsIdentical).toBe(true);
    expect(report.browserWorker.engines?.map((e) => e.engine)).toEqual(['pattern', 'stream', 'forward']);
    expect(report.browserWorker.engines?.every((e) => e.outputHash === 'db41064a4b4c34dd' && e.parityOk)).toBe(true);
  });
});
