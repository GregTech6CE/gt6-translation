import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, isAbsolute, resolve } from 'node:path';
import {
  buildExplodeScenario,
  buildGt6ceTemplateScenario,
  buildScale4Scenario,
  findRepoRoot,
  loadGt6KbScenario,
  loadRealLegacyScenario,
} from './generators/index.ts';
import { pendingBrowserWorkerRecord, runBrowserWorkerBench } from './runners/browser.ts';
import { runLegacyCppBench } from './runners/legacyCpp.ts';
import { runGt6ceNameExprNodeMainBench, runGt6KbNodeMainBench, runLegacyNodeMainBench } from './runners/nodeMain.ts';
import { runNodeWorkerBench } from './runners/nodeWorker.ts';
import type { BenchmarkEntry, BenchmarkReport, BenchmarkScenarioId, ScenarioDescriptor } from './types.ts';

const ALL_SCENARIOS: readonly BenchmarkScenarioId[] = ['real', 'scale4', 'explode', 'gt6-kb', 'gt6ce-template'];

function readFlag(args: readonly string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
    if (arg === `--${name}` && args[i + 1] && !args[i + 1]!.startsWith('--')) return args[i + 1];
  }
  return undefined;
}

function readNumberFlag(args: readonly string[], name: string, fallback: number): number {
  const raw = readFlag(args, name);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`无效数字参数 --${name}=${raw}`);
  return Math.trunc(parsed);
}

function gitText(repoRoot: string, gitArgs: string[]): string {
  try {
    return execFileSync('git', gitArgs, {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'unknown';
  }
}

function formatMb(bytes: number | undefined): string {
  if (bytes === undefined) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function runCompare(args: readonly string[]): number {
  const idx = args.indexOf('--compare');
  const paths = args.slice(idx + 1).filter((a) => !a.startsWith('-'));
  if (paths.length < 2) {
    console.error('[bench] 用法：--compare <before.json> <after.json>');
    return 2;
  }
  const before = JSON.parse(readFileSync(resolve(process.cwd(), paths[0]!), 'utf8')) as BenchmarkReport;
  const after = JSON.parse(readFileSync(resolve(process.cwd(), paths[1]!), 'utf8')) as BenchmarkReport;

  const afterById = new Map(after.entries.map((e) => [e.id, e]));
  console.log(`[bench] 对比：${paths[0]} -> ${paths[1]}`);
  console.log('| entry | before p50 (ms) | after p50 (ms) | delta |');
  console.log('| --- | ---: | ---: | ---: |');
  for (const prev of before.entries) {
    const next = afterById.get(prev.id);
    if (!next || prev.status !== 'ok' || next.status !== 'ok' || !prev.warm || !next.warm) continue;
    const b = prev.warm.totalMs.p50;
    const a = next.warm.totalMs.p50;
    const pct = b > 0 ? `${(((a - b) / b) * 100).toFixed(1)}%` : 'n/a';
    console.log(`| ${prev.id} | ${b} | ${a} | ${pct} |`);
  }
  return 0;
}

export async function runBenchCli(args: readonly string[]): Promise<number> {
  if (args.includes('--compare')) {
    return runCompare(args);
  }

  const repoRoot = findRepoRoot();
  const runs = Math.max(1, readNumberFlag(args, 'runs', 3));
  const warmup = Math.max(0, readNumberFlag(args, 'warmup', 1));
  const outFlag = readFlag(args, 'out') ?? 'results/latest.json';
  const benchRoot = resolve(import.meta.dirname, '..');
  const outPath = isAbsolute(outFlag) ? outFlag : resolve(benchRoot, outFlag);

  if (args.includes('--browser-only')) {
    const existing = JSON.parse(readFileSync(outPath, 'utf8')) as BenchmarkReport;
    console.error('[bench] running Browser Dedicated Worker benchmark (headless Chrome CDP)');
    const browserWorker = await runBrowserWorkerBench(repoRoot);
    existing.browserWorker = browserWorker;
    writeFileSync(outPath, `${JSON.stringify(existing, null, 2)}\n`, 'utf8');
    console.log(`[bench] 已更新 browserWorker -> ${outPath}`);
    console.log(JSON.stringify(browserWorker, null, 2));
    if (browserWorker.status === 'ok' && !browserWorker.allOutputsIdentical) {
      console.error('[bench] Browser Worker parity 校验失败');
      return 1;
    }
    return 0;
  }

  const scenariosFlag = readFlag(args, 'scenarios');
  const scenarios: BenchmarkScenarioId[] = scenariosFlag
    ? (scenariosFlag.split(',').map((s) => s.trim()) as BenchmarkScenarioId[])
    : [...ALL_SCENARIOS];

  const scenarioDescriptors: ScenarioDescriptor[] = [];
  const entries: BenchmarkEntry[] = [];

  const needLegacyReal = scenarios.includes('real') || scenarios.includes('scale4') || scenarios.includes('explode');
  const realDataset = needLegacyReal ? loadRealLegacyScenario(repoRoot) : undefined;

  if (scenarios.includes('real') && realDataset) {
    scenarioDescriptors.push(realDataset.descriptor);
    console.error('[bench] running scenario: real (Track B node-main: pattern / stream / forward)');
    entries.push(runLegacyNodeMainBench(realDataset, 'pattern', { warmup, runs, includeWriteStage: true }));
    entries.push(runLegacyNodeMainBench(realDataset, 'stream', { warmup, runs, includeWriteStage: true }));
    entries.push(runLegacyNodeMainBench(realDataset, 'forward', { warmup, runs, includeWriteStage: true }));

    console.error('[bench] running scenario: real (node-worker: @gt6tg/runtime JobRunner)');
    entries.push(await runNodeWorkerBench(realDataset, { warmup, runs, repoRoot }));

    console.error('[bench] running scenario: real (legacy-cpp: optional GT6TG.exe)');
    entries.push(runLegacyCppBench(realDataset, { warmup, runs, repoRoot }));
  }

  if (scenarios.includes('scale4') && realDataset) {
    console.error('[bench] building & running scenario: scale4 (502,704 keys)');
    const scale4 = buildScale4Scenario(realDataset);
    scenarioDescriptors.push(scale4.descriptor);
    entries.push(runLegacyNodeMainBench(scale4, 'pattern', { warmup, runs }));
    entries.push(runLegacyNodeMainBench(scale4, 'stream', { warmup, runs }));
    entries.push(runLegacyNodeMainBench(scale4, 'forward', { warmup, runs }));
  }

  if (scenarios.includes('explode') && realDataset) {
    console.error('[bench] building & running scenario: explode (4,000,000 pairs / 100 hits)');
    const explode = buildExplodeScenario(realDataset);
    scenarioDescriptors.push(explode.descriptor);
    entries.push(runLegacyNodeMainBench(explode, 'pattern', { warmup, runs }));
    entries.push(runLegacyNodeMainBench(explode, 'stream', { warmup, runs }));
    // forward 在 400 万对下仅跑较少轮次（至少 1 轮热测）避免单机 OOM，同时完整记录冷/热时间与堆占用
    entries.push(runLegacyNodeMainBench(explode, 'forward', { warmup: 0, runs: Math.min(runs, 2) }));
  }

  if (scenarios.includes('gt6-kb')) {
    console.error('[bench] loading & running scenario: gt6-kb (Track A generateGt6Lang)');
    const gt6Kb = loadGt6KbScenario(repoRoot);
    scenarioDescriptors.push(gt6Kb.descriptor);
    entries.push(runGt6KbNodeMainBench(gt6Kb, 'core-only', { warmup, runs }));
    entries.push(runGt6KbNodeMainBench(gt6Kb, 'with-addons', { warmup, runs }));
  }

  if (scenarios.includes('gt6ce-template')) {
    console.error('[bench] building & running scenario: gt6ce-template (Track A NameExpr AST)');
    const gt6ce = buildGt6ceTemplateScenario(repoRoot, 20_000);
    scenarioDescriptors.push(gt6ce.descriptor);
    entries.push(runGt6ceNameExprNodeMainBench(gt6ce, 'en_us', { warmup, runs }));
    entries.push(runGt6ceNameExprNodeMainBench(gt6ce, 'zh_cn', { warmup, runs }));
    entries.push(runGt6ceNameExprNodeMainBench(gt6ce, 'ja_jp', { warmup, runs }));
  }

  const skipBrowser = args.includes('--skip-browser');
  const browserWorker = skipBrowser ? pendingBrowserWorkerRecord() : await runBrowserWorkerBench(repoRoot);

  const cpuModel = cpus()[0]?.model.replace(/\s+/g, ' ').trim() ?? 'unknown';
  const report: BenchmarkReport = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    environment: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      cores: cpus().length,
      cpu: cpuModel,
      gitHead: gitText(repoRoot, ['rev-parse', 'HEAD']),
      gitBranch: gitText(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']),
    },
    options: {
      warmup,
      runs,
      scenarios,
    },
    scenarios: scenarioDescriptors,
    entries,
    browserWorker,
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  console.log(`[bench] 已写入 ${outPath}`);
  console.log('| id | status | cold (ms) | p50 (ms) | p95 (ms) | heapUsed | rss | parity |');
  console.log('| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const entry of entries) {
    const coldMs = entry.cold ? `${entry.cold.total}` : '—';
    const p50 = entry.warm ? `${entry.warm.totalMs.p50}` : '—';
    const p95 = entry.warm ? `${entry.warm.totalMs.p95}` : '—';
    const parity = entry.parity
      ? entry.parity.ok
        ? `OK (${entry.parity.outputHash})`
        : 'FAIL'
      : (entry.reason ?? '—');
    console.log(
      `| ${entry.id} | ${entry.status} | ${coldMs} | ${p50} | ${p95} | ${formatMb(entry.memory?.heapUsedBytes)} | ${formatMb(entry.memory?.rssBytes)} | ${parity} |`,
    );
  }

  const failedParity = entries.filter((e) => e.status === 'ok' && e.parity?.checked && !e.parity.ok);
  if (failedParity.length > 0) {
    console.error(`[bench] parity 校验失败：${failedParity.map((e) => e.id).join(', ')}`);
    return 1;
  }
  return 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isMain) {
  const code = await runBenchCli(process.argv.slice(2));
  process.exitCode = code;
}
