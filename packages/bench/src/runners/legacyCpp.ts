import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareToGolden, parseLegacyLang } from '../../../core/src/index.ts';
import type { LegacyScenarioDataset } from '../generators/index.ts';
import { findRepoRoot } from '../generators/index.ts';
import { hashOutputMap, medianStages, roundMs, summarizeDistribution } from '../stats.ts';
import type { BenchmarkEntry, StageBreakdownMs } from '../types.ts';

/** 探测本地已构建的 C++ Legacy Release 二进制（不触发构建、不依赖编译器工具链）。 */
export function resolveLegacyCppBinary(repoRoot = findRepoRoot()): string | null {
  const fromEnv = process.env.GT6TG_LEGACY_BIN;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const candidates = [
    join(repoRoot, 'packages/legacy/build-rush/Release/GT6TG.exe'),
    join(repoRoot, 'packages/legacy/build/Release/GT6TG.exe'),
    join(repoRoot, 'packages/legacy/build-rush/GT6TG'),
    join(repoRoot, 'packages/legacy/build/GT6TG'),
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

/**
 * 可选 C++ Legacy 对照 Runner：
 * - 二进制存在时，通过 `-c / -s / -t` 写入操作系统临时目录运行，绝不修改 `packages/legacy/workplace/`；
 * - 二进制缺失时显式返回 `status: 'skipped', reason: 'no-native-binary'`。
 */
export function runLegacyCppBench(
  dataset: LegacyScenarioDataset,
  options: { warmup: number; runs: number; repoRoot?: string },
): BenchmarkEntry {
  const repoRoot = options.repoRoot ?? findRepoRoot();
  const binary = resolveLegacyCppBinary(repoRoot);
  if (!binary) {
    return {
      id: `${dataset.descriptor.id}:cpp-legacy:legacy-cpp`,
      scenario: dataset.descriptor.id,
      track: 'legacy-oracle',
      engine: 'cpp-legacy (Release)',
      runner: 'legacy-cpp',
      status: 'skipped',
      reason: 'no-native-binary',
    };
  }

  const configPath = join(repoRoot, 'packages/legacy/workplace/config.yml');
  const enPath = join(repoRoot, 'fixtures/legacy-golden/en/GregTech.lang');
  const fallbackPath = join(repoRoot, 'packages/legacy/workplace/zh/GregTech.fallback.lang');
  const tempDir = mkdtempSync(join(tmpdir(), 'gt6tg-cpp-bench-'));

  try {
    const outPath = join(tempDir, 'GregTech.lang');
    const unknownPath = join(tempDir, 'GregTech.unknown.lang');

    const runOnce = (): StageBreakdownMs => {
      const t0 = performance.now();
      const res = spawnSync(
        binary,
        ['-c', configPath, '-s', enPath, '-s', fallbackPath, '-t', outPath, '-t', unknownPath, '-e', 'qt'],
        { encoding: 'utf8', windowsHide: true },
      );
      const total = roundMs(performance.now() - t0);
      if (res.status !== 0) {
        throw new Error(`GT6TG.exe 退出码 ${res.status}: ${res.stderr || res.stdout}`);
      }
      return { total };
    };

    const cold = runOnce();
    for (let w = 0; w < options.warmup; w++) runOnce();

    const warmStages: StageBreakdownMs[] = [];
    for (let i = 0; i < options.runs; i++) {
      warmStages.push(runOnce());
    }

    const outDoc = parseLegacyLang(readFileSync(outPath, 'utf8'));
    const unkDoc = parseLegacyLang(readFileSync(unknownPath, 'utf8'));
    const outputHash = hashOutputMap(outDoc.map);
    const parity =
      dataset.golden && dataset.goldenUnknown
        ? compareToGolden(
            dataset.golden,
            { output: outDoc.map, unknown: new Set(unkDoc.map.keys()) },
            dataset.goldenUnknown,
          )
        : undefined;

    return {
      id: `${dataset.descriptor.id}:cpp-legacy:legacy-cpp`,
      scenario: dataset.descriptor.id,
      track: 'legacy-oracle',
      engine: 'cpp-legacy (Release)',
      runner: 'legacy-cpp',
      status: 'ok',
      cold,
      warm: {
        warmupRuns: options.warmup,
        measuredRuns: options.runs,
        totalMs: summarizeDistribution(warmStages.map((s) => s.total)),
        stagesMedianMs: medianStages(warmStages),
      },
      parity: {
        checked: Boolean(parity),
        ok: (parity?.ok ?? true) && (dataset.expectedHash === undefined || outputHash === dataset.expectedHash),
        outputHash,
        ...(dataset.expectedHash ? { expectedHash: dataset.expectedHash } : {}),
        ...(parity ? { mismatch: parity.mismatch, unknownMismatch: parity.unknownMismatch } : {}),
        sourceKeys: dataset.source.entries.length,
        outputKeys: outDoc.map.size,
        unknownKeys: unkDoc.map.size,
      },
      details: {
        binaryRelative: binary.replaceAll('\\', '/').split('/').slice(-4).join('/'),
        note: '端到端进程墙钟耗时（含进程启动、YAML 解析、全量笛卡尔积生成与写盘）',
      },
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
