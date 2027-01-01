import {
  compareToGolden,
  compileConfig,
  evaluateNameExpr,
  generateFromEntries,
  generateGt6Lang,
  generateWithForward,
  generateWithStream,
  parseLegacyLang,
  writeLegacyLang,
  type LangEntry,
} from '../../../core/src/index.ts';
import type { Gt6ceTemplateScenarioDataset, Gt6KbScenarioDataset, LegacyScenarioDataset } from '../generators/index.ts';
import {
  hashOutputMap,
  medianStages,
  roundMs,
  sha256Text,
  snapshotMemory,
  startGcTracker,
  summarizeDistribution,
} from '../stats.ts';
import type { BenchmarkEntry, StageBreakdownMs } from '../types.ts';

export interface BenchRunConfig {
  warmup: number;
  runs: number;
  includeWriteStage?: boolean;
}

function phaseMs(phases: ReadonlyArray<{ name: string; ms: number }>, name: string): number | undefined {
  const hit = phases.find((p) => p.name === name);
  return hit ? roundMs(hit.ms) : undefined;
}

/** Node 主线程测算 Track B Legacy 引擎（pattern / stream / forward）。 */
export function runLegacyNodeMainBench(
  dataset: LegacyScenarioDataset,
  engine: 'pattern' | 'stream' | 'forward',
  cfg: BenchRunConfig,
): BenchmarkEntry {
  const runOnce = (): {
    stages: StageBreakdownMs;
    output: Map<string, string>;
    unknown: Set<string>;
    conflictKeys: number;
  } => {
    const totalStart = performance.now();
    let parseMs: number | undefined;
    let compileMs: number | undefined;
    let matchMs: number | undefined;
    let dedupeMs: number | undefined;
    let applyMs: number | undefined;
    let writeMs: number | undefined;

    if (dataset.sourceText) {
      const t0 = performance.now();
      parseLegacyLang(dataset.sourceText);
      parseMs = roundMs(performance.now() - t0);
    }

    let output: Map<string, string>;
    let unknown: Set<string>;
    let conflictKeys: number;

    if (engine === 'pattern') {
      const compiled = compileConfig(dataset.config);
      compileMs = roundMs(compiled.timings?.totalMs ?? 0);
      const res = generateFromEntries(compiled, dataset.source.entries, dataset.fallback.entries);
      matchMs = phaseMs(res.timings.phases, 'match');
      dedupeMs = phaseMs(res.timings.phases, 'dedupe');
      applyMs = phaseMs(res.timings.phases, 'apply');
      output = res.output;
      unknown = res.unknown;
      conflictKeys = res.stats.conflictKeys;
    } else if (engine === 'stream') {
      const res = generateWithStream(dataset.config, dataset.source.entries, dataset.fallback.entries);
      compileMs = phaseMs(res.timings.phases, 'model');
      const refMs = phaseMs(res.timings.phases, 'referenced') ?? 0;
      const streamMs = phaseMs(res.timings.phases, 'stream') ?? 0;
      matchMs = roundMs(refMs + streamMs);
      applyMs = phaseMs(res.timings.phases, 'apply');
      output = res.output;
      unknown = res.unknown;
      conflictKeys = res.stats.conflictKeys;
    } else {
      const res = generateWithForward(dataset.config, dataset.source.entries, dataset.fallback.entries);
      compileMs = phaseMs(res.timings.phases, 'model');
      matchMs = phaseMs(res.timings.phases, 'materialize');
      applyMs = phaseMs(res.timings.phases, 'apply');
      output = res.output;
      unknown = res.unknown;
      conflictKeys = res.stats.conflictKeys;
    }

    if (cfg.includeWriteStage && dataset.descriptor.id === 'real') {
      const tWrite = performance.now();
      const entries: LangEntry[] = [];
      let line = 1;
      for (const [key, value] of output) entries.push({ key, value, line: line++ });
      writeLegacyLang(entries, 'lf');
      writeMs = roundMs(performance.now() - tWrite);
    }

    const total = roundMs(performance.now() - totalStart);
    return {
      stages: {
        ...(parseMs !== undefined ? { parse: parseMs } : {}),
        ...(compileMs !== undefined ? { compile: compileMs } : {}),
        ...(matchMs !== undefined ? { match: matchMs } : {}),
        ...(dedupeMs !== undefined ? { dedupe: dedupeMs } : {}),
        ...(applyMs !== undefined ? { apply: applyMs } : {}),
        ...(writeMs !== undefined ? { write: writeMs } : {}),
        total,
      },
      output,
      unknown,
      conflictKeys,
    };
  };

  const gc = startGcTracker();
  const coldRun = runOnce();
  for (let w = 0; w < cfg.warmup; w++) runOnce();

  const warmStageSamples: StageBreakdownMs[] = [];
  let last = coldRun;
  for (let i = 0; i < cfg.runs; i++) {
    last = runOnce();
    warmStageSamples.push(last.stages);
  }
  const gcStats = gc.stop();
  const mem = snapshotMemory();

  const outputHash = hashOutputMap(last.output);
  let parityOk = true;
  let mismatch: number | undefined;
  let unknownMismatch: number | undefined;
  if (dataset.golden && dataset.goldenUnknown) {
    const p = compareToGolden(dataset.golden, { output: last.output, unknown: last.unknown }, dataset.goldenUnknown);
    parityOk = p.ok && (dataset.expectedHash === undefined || outputHash === dataset.expectedHash);
    mismatch = p.mismatch;
    unknownMismatch = p.unknownMismatch;
  }

  return {
    id: `${dataset.descriptor.id}:${engine}:node-main`,
    scenario: dataset.descriptor.id,
    track: 'track-b',
    engine,
    runner: 'node-main',
    status: 'ok',
    cold: coldRun.stages,
    warm: {
      warmupRuns: cfg.warmup,
      measuredRuns: cfg.runs,
      totalMs: summarizeDistribution(warmStageSamples.map((s) => s.total)),
      stagesMedianMs: medianStages(warmStageSamples),
    },
    memory: mem,
    gc: gcStats,
    parity: {
      checked: Boolean(dataset.golden && dataset.goldenUnknown),
      ok: parityOk,
      outputHash,
      ...(dataset.expectedHash ? { expectedHash: dataset.expectedHash } : {}),
      ...(mismatch !== undefined ? { mismatch } : {}),
      ...(unknownMismatch !== undefined ? { unknownMismatch } : {}),
      sourceKeys: dataset.source.entries.length,
      outputKeys: last.output.size,
      unknownKeys: last.unknown.size,
      conflictKeys: last.conflictKeys,
    },
  };
}

/** Node 主线程测算 Track A GT6 1.7.10 知识库 5 阶段声明式合成器。 */
export function runGt6KbNodeMainBench(
  dataset: Gt6KbScenarioDataset,
  mode: 'core-only' | 'with-addons',
  cfg: BenchRunConfig,
): BenchmarkEntry {
  const addons = mode === 'with-addons' ? dataset.addons : [];
  const runOnce = () => {
    const t0 = performance.now();
    const res = generateGt6Lang(dataset.kb, dataset.source.entries, {
      era: 'mc-1.7.10',
      overlayMap: dataset.overlayMap,
      addonMaps: addons,
    });
    const total = roundMs(performance.now() - t0);
    const phases = res.timings?.phases ?? [];
    const stages: StageBreakdownMs = {
      compile: phaseMs(phases, 'index'),
      match: phaseMs(phases, 'pass12'),
      apply: roundMs((phaseMs(phases, 'pass45') ?? 0) + (phaseMs(phases, 'eraAudit') ?? 0)),
      write: phaseMs(phases, 'sort'),
      total,
      extra: {
        index: phaseMs(phases, 'index') ?? 0,
        pass12: phaseMs(phases, 'pass12') ?? 0,
        pass3: phaseMs(phases, 'pass3') ?? 0,
        pass45: phaseMs(phases, 'pass45') ?? 0,
        eraAudit: phaseMs(phases, 'eraAudit') ?? 0,
        sort: phaseMs(phases, 'sort') ?? 0,
      },
    };
    return { stages, res };
  };

  const gc = startGcTracker();
  const cold = runOnce();
  for (let w = 0; w < cfg.warmup; w++) runOnce();

  const warmStages: StageBreakdownMs[] = [];
  let last = cold;
  for (let i = 0; i < cfg.runs; i++) {
    last = runOnce();
    warmStages.push(last.stages);
  }
  const gcStats = gc.stop();
  const mem = snapshotMemory();

  return {
    id: `gt6-kb:generateGt6-${mode}:node-main`,
    scenario: 'gt6-kb',
    track: 'track-a',
    engine: `generateGt6(${mode})`,
    runner: 'node-main',
    status: 'ok',
    cold: cold.stages,
    warm: {
      warmupRuns: cfg.warmup,
      measuredRuns: cfg.runs,
      totalMs: summarizeDistribution(warmStages.map((s) => s.total)),
      stagesMedianMs: medianStages(warmStages),
    },
    memory: mem,
    gc: gcStats,
    parity: {
      checked: true,
      ok: last.res.stats.eraAuditViolations === 0,
      outputHash: hashOutputMap(last.res.output),
      sourceKeys: last.res.stats.sourceKeys,
      outputKeys: last.res.stats.outputKeys,
      unknownKeys: last.res.stats.unknownKeys,
    },
    details: {
      directKb: last.res.stats.directKb,
      oredictSynthesized: last.res.stats.oredictSynthesized,
      overlayMatched: last.res.stats.overlayMatched,
      addonAppended: last.res.stats.addonAppended,
      eraAuditViolations: last.res.stats.eraAuditViolations,
    },
  };
}

/** Node 主线程测算 Track A GT6CE `NameExpr` AST 三语批量求值性能。 */
export function runGt6ceNameExprNodeMainBench(
  dataset: Gt6ceTemplateScenarioDataset,
  locale: 'en_us' | 'zh_cn' | 'ja_jp',
  cfg: BenchRunConfig,
): BenchmarkEntry {
  const storage = dataset.locales[locale];
  const runOnce = () => {
    const t0 = performance.now();
    const values: string[] = [];
    let resolvedCount = 0;
    for (const item of dataset.expressions) {
      const value = evaluateNameExpr(item.expr, storage);
      if (value !== null) {
        resolvedCount++;
        values.push(value);
      } else {
        values.push('');
      }
    }
    const total = roundMs(performance.now() - t0);
    return { stages: { apply: total, total }, values, resolvedCount };
  };

  const gc = startGcTracker();
  const cold = runOnce();
  for (let w = 0; w < cfg.warmup; w++) runOnce();

  const warmStages: StageBreakdownMs[] = [];
  let last = cold;
  for (let i = 0; i < cfg.runs; i++) {
    last = runOnce();
    warmStages.push(last.stages);
  }
  const gcStats = gc.stop();
  const mem = snapshotMemory();

  return {
    id: `gt6ce-template:nameExpr-${locale}:node-main`,
    scenario: 'gt6ce-template',
    track: 'track-a',
    engine: `gt6ce-nameExpr(${locale})`,
    runner: 'node-main',
    status: 'ok',
    cold: cold.stages,
    warm: {
      warmupRuns: cfg.warmup,
      measuredRuns: cfg.runs,
      totalMs: summarizeDistribution(warmStages.map((s) => s.total)),
      stagesMedianMs: medianStages(warmStages),
    },
    memory: mem,
    gc: gcStats,
    parity: {
      checked: true,
      ok: last.resolvedCount === dataset.expressions.length,
      outputHash: sha256Text(last.values).slice(0, 16),
      sourceKeys: dataset.expressions.length,
      outputKeys: last.resolvedCount,
    },
    details: {
      locale,
      usedSiblingGt6ceLangs: dataset.usedSiblingGt6ceLangs,
      nsPerEval: Math.round(((medianStages(warmStages).total * 1_000_000) / dataset.expressions.length) * 10) / 10,
    },
  };
}
