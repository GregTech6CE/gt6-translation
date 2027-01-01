import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  compareToGolden,
  generateGt6Lang,
  lintProject,
  parseKnowledgeBase,
  parseLegacyLang,
  parseProjectJsonc,
  writeLegacyLang,
  type EraProfileId,
  type LangEntry,
} from '@gt6tg/core';
import { NodeEngineClient } from '../engine-client';
import { hashOutput } from '../hash';
import { assertArtifactWritable, artifactRoot, pathExists, projectFilePath, resolveInsideRepo } from '../paths';
import { runKb } from './kb';
import { loadCorpus, loadProjectConfig, loadProjectData, repoRelative, writeArtifactTexts } from './lib';

function readCliOption(args: readonly string[], name: string): string | undefined {
  const prefix = `${name}=`;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === name) return args[index + 1];
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
  }
  return undefined;
}

/** 知识库驱动生成 GT6（1.7.10）中文语言文件（#53 + #52 + #54 附属冻结层）。 */
export async function runGenerateGt6(args: string[]): Promise<number> {
  const eraRaw = readCliOption(args, '--era') ?? 'mc-1.7.10';
  if (eraRaw !== 'mc-1.7.10' && eraRaw !== 'mc-1.12.2' && eraRaw !== 'mc-1.20.1+') {
    console.error(`[generate:gt6] 非法 --era：${eraRaw}（可选：mc-1.7.10 | mc-1.12.2 | mc-1.20.1+）`);
    return 2;
  }
  const era: EraProfileId = eraRaw;

  const sourceOpt = readCliOption(args, '--source');
  const overlayOpt = readCliOption(args, '--overlay');
  const outOpt = readCliOption(args, '--out');
  const addonsOpt = readCliOption(args, '--addons') ?? 'none';

  const sourcePath = sourceOpt
    ? resolve(process.cwd(), sourceOpt)
    : resolveInsideRepo('corpus/gt6-1.7.10/en/GregTech.lang');
  const overlayPath = overlayOpt
    ? resolve(process.cwd(), overlayOpt)
    : resolveInsideRepo('corpus/gt6-1.7.10/overlay.lang');
  const outDir = outOpt ? resolve(process.cwd(), outOpt) : join(artifactRoot, 'gt6-1.7.10', 'zh');
  assertArtifactWritable(outDir);

  if (!(await pathExists(sourcePath))) {
    console.error(`[generate:gt6] 找不到英文源语料：${sourcePath}`);
    return 1;
  }

  const kbDir = resolveInsideRepo('knowledge');
  const [materials, glossary, entities, derivations, glossaryDerivations, mojangEras] = await Promise.all([
    readFile(join(kbDir, 'materials.jsonl'), 'utf8'),
    readFile(join(kbDir, 'glossary.jsonl'), 'utf8'),
    pathExists(join(kbDir, 'entities.jsonl')).then((ok) =>
      ok ? readFile(join(kbDir, 'entities.jsonl'), 'utf8') : undefined,
    ),
    readFile(join(kbDir, 'material-derivations.json'), 'utf8'),
    readFile(join(kbDir, 'glossary-derivations.json'), 'utf8'),
    pathExists(join(kbDir, 'mojang-eras.json')).then((ok) =>
      ok ? readFile(join(kbDir, 'mojang-eras.json'), 'utf8') : undefined,
    ),
  ]);
  const parsedKb = parseKnowledgeBase({ materials, glossary, entities, derivations, glossaryDerivations, mojangEras });
  if (!parsedKb.knowledgeBase) {
    console.error('[generate:gt6] 知识库加载失败：', parsedKb.issues);
    return 1;
  }

  const sourceParsed = parseLegacyLang(await readFile(sourcePath, 'utf8'));
  const overlayMap = (await pathExists(overlayPath))
    ? parseLegacyLang(await readFile(overlayPath, 'utf8')).map
    : new Map<string, string>();

  interface AddonManifestEntry {
    id: string;
    file: string;
    eraNormalize?: boolean;
  }
  const addonsDir = resolveInsideRepo('corpus/gt6-1.7.10/addons');
  const addonManifestPath = join(addonsDir, 'manifest.json');
  let manifestAddons: AddonManifestEntry[] = [
    { id: 'qwertech', file: 'qwertech.lang', eraNormalize: true },
    { id: 'gtweapons', file: 'gtweapons.lang', eraNormalize: true },
    { id: 'void-dweller', file: 'void-dweller.lang', eraNormalize: true },
  ];
  if (await pathExists(addonManifestPath)) {
    const parsedManifest = JSON.parse(await readFile(addonManifestPath, 'utf8')) as {
      addons?: AddonManifestEntry[];
    };
    if (Array.isArray(parsedManifest.addons) && parsedManifest.addons.length > 0) {
      manifestAddons = parsedManifest.addons;
    }
  }
  const manifestById = new Map(manifestAddons.map((entry) => [entry.id, entry]));

  const addonNames =
    addonsOpt === 'none'
      ? []
      : addonsOpt === 'all'
        ? manifestAddons.map((entry) => entry.id)
        : addonsOpt
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
  const addonMaps: Array<{ name: string; entries: Map<string, string>; eraNormalize?: boolean }> = [];
  for (const name of addonNames) {
    const meta = manifestById.get(name);
    const addonPath = resolveInsideRepo(join('corpus/gt6-1.7.10/addons', meta?.file ?? `${name}.lang`));
    if (!(await pathExists(addonPath))) {
      console.error(`[generate:gt6] 找不到附属冻结层：${addonPath}`);
      return 1;
    }
    addonMaps.push({
      name,
      entries: parseLegacyLang(await readFile(addonPath, 'utf8')).map,
      eraNormalize: meta?.eraNormalize ?? true,
    });
  }

  const { configText } = loadProjectConfig();
  const parsedConfig = parseProjectJsonc(configText);
  if (!parsedConfig.config) {
    console.error('[generate:gt6] 无法解析 project.jsonc');
    return 1;
  }

  const started = performance.now();
  const result = generateGt6Lang(parsedKb.knowledgeBase, sourceParsed.entries, {
    era,
    overlayMap,
    addonMaps,
    templateConfig: parsedConfig.config,
  });
  const elapsedMs = Math.round(performance.now() - started);

  const outLangPath = join(outDir, 'GregTech.lang');
  const outUnknownPath = join(outDir, 'GregTech.unknown.lang');
  const outputEntries: LangEntry[] = [...result.output.entries()].map(([key, value], index) => ({
    key,
    value,
    line: index + 1,
  }));
  const unknownEntries: LangEntry[] = [...result.unknown].map((key, index) => ({
    key,
    value: sourceParsed.map.get(key) ?? '',
    line: index + 1,
  }));

  await mkdir(dirname(outLangPath), { recursive: true });
  await writeFile(outLangPath, writeLegacyLang(outputEntries, 'lf'), 'utf8');
  await writeFile(outUnknownPath, writeLegacyLang(unknownEntries, 'lf'), 'utf8');

  console.log(
    JSON.stringify(
      {
        target: 'gt6-1.7.10',
        era,
        addons: addonNames,
        source: repoRelative(sourcePath),
        elapsedMs,
        stats: result.stats,
        eraAuditSample: result.eraAuditHits.slice(0, 10),
        unknownSample: unknownEntries.slice(0, 15).map((e) => `${e.key}=${e.value}`),
        dist: {
          output: repoRelative(outLangPath),
          unknown: repoRelative(outUnknownPath),
        },
      },
      null,
      2,
    ),
  );
  return 0;
}

export async function runGenerate(_args: string[]): Promise<number> {
  const data = loadProjectData();
  const client = new NodeEngineClient();
  try {
    const compiled = await client.compile(data.configText);
    const started = performance.now();
    const run = await client.run({
      compileId: compiled.compileId,
      sourceText: data.sourceText,
      fallbackText: data.fallbackText,
      lineEnding: data.target.lineEnding,
      scope: 'all',
    });
    const dist = writeArtifactTexts(data, {
      output: run.outputText,
      unknown: run.unknownText,
    });

    console.log(
      JSON.stringify(
        {
          target: data.target.id,
          compileMs: Math.round(compiled.timings.totalMs),
          generateMs: Math.round(run.summary.timings.totalMs),
          totalMs: Math.round(performance.now() - started),
          patterns: compiled.stats,
          sourceKeys: run.summary.stats.sourceKeys,
          outputKeys: run.summary.stats.outputKeys,
          unknown: run.summary.stats.unknownKeys,
          stats: run.summary.stats,
          hash: run.summary.hash,
          dist: {
            root: repoRelative(dist.root),
            output: repoRelative(dist.output),
            unknown: repoRelative(dist.unknown),
          },
          note: '只写入 packages/node/dist，不修改 legacy，也不生成 .bak。',
        },
        null,
        2,
      ),
    );
    return 0;
  } finally {
    client.close();
  }
}

/**
 * 生成 -> 回读 -> 与 legacy golden 对比。
 *
 * 默认只读：输出只在内存里生成，再用 legacy 格式写一遍并回读，确认格式无损；
 * 只有显式传 `--write` 才把产物写进 `packages/node/dist`。
 */
export async function runParity(args: string[]): Promise<number> {
  const write = args.includes('--write');
  const data = loadProjectData();
  const client = new NodeEngineClient();
  try {
    const compiled = await client.compile(data.configText);
    const run = await client.run({
      compileId: compiled.compileId,
      sourceText: data.sourceText,
      fallbackText: data.fallbackText,
      lineEnding: data.target.lineEnding,
      scope: 'all',
    });

    const output = parseLegacyLang(run.outputText).map;
    const unknownMap = parseLegacyLang(run.unknownText).map;
    const artifact = { output, unknown: new Set(unknownMap.keys()) };

    const parity = compareToGolden(data.golden, artifact, data.goldenUnknown);
    const outputRoundTrip = roundTrip(output, data.target.lineEnding);
    const unknownRoundTrip = roundTrip(unknownMap, data.target.lineEnding);
    const roundTripOk = outputRoundTrip.hash === run.summary.hash && outputRoundTrip.lossless;
    const unknownRoundTripOk =
      unknownRoundTrip.lossless && sameSet(new Set(unknownMap.keys()), new Set(run.unknownKeys));
    const ok = parity.ok && roundTripOk && unknownRoundTripOk;

    const deadFallbackKeys = data.fallback.entries.filter((entry) => !data.source.map.has(entry.key)).length;
    const fallbackDiagnostics = {
      path: repoRelative(data.fallbackPath),
      totalEntries: data.fallback.entries.length,
      uniqueKeys: data.fallback.map.size,
      duplicateKeys: data.fallback.duplicates.length,
      deadKeys: deadFallbackKeys,
    };

    const dist = write ? writeArtifactTexts(data, { output: run.outputText, unknown: run.unknownText }) : undefined;

    console.log(
      JSON.stringify(
        {
          target: data.target.id,
          write,
          compileMs: Math.round(compiled.timings.totalMs),
          generateMs: Math.round(run.summary.timings.totalMs),
          totalMs: Math.round(run.summary.durationMs),
          patterns: compiled.stats,
          sourceKeys: run.summary.stats.sourceKeys,
          outputKeys: output.size,
          unknown: artifact.unknown.size,
          stats: run.summary.stats,
          fallbackDiagnostics,
          golden: repoRelative(data.goldenPath),
          goldenUnknown: repoRelative(data.goldenUnknownPath),
          dist: dist
            ? {
                root: repoRelative(dist.root),
                output: repoRelative(dist.output),
                unknown: repoRelative(dist.unknown),
              }
            : null,
          mismatch: parity.mismatch,
          extraKeys: parity.extraKeys,
          unknownMismatch: parity.unknownMismatch,
          samples: parity.samples,
          extraSamples: parity.extraSamples,
          unknownSamples: parity.unknownSamples,
          hash: outputRoundTrip.hash,
          roundTrip: {
            hash: outputRoundTrip.hash,
            expected: run.summary.hash,
            ok: roundTripOk,
            unknownHash: unknownRoundTrip.hash,
            unknownOk: unknownRoundTripOk,
          },
          ok,
        },
        null,
        2,
      ),
    );

    if (!ok) {
      console.error('[parity] 失败：内存产物与 legacy golden 不一致，或回读结果与生成结果不同');
      return 1;
    }
    return 0;
  } finally {
    client.close();
  }
}

export async function runHash(_args: string[]): Promise<number> {
  const corpus = loadCorpus();
  const client = new NodeEngineClient();
  try {
    const compiled = await client.compile(corpus.configText);
    const run = await client.run({
      compileId: compiled.compileId,
      sourceText: corpus.sourceText,
      fallbackText: corpus.fallbackText,
      lineEnding: corpus.target.lineEnding,
      scope: 'all',
    });

    console.log(
      JSON.stringify(
        {
          target: corpus.target.id,
          sourceKeys: run.summary.stats.sourceKeys,
          outputKeys: run.summary.stats.outputKeys,
          unknown: run.summary.stats.unknownKeys,
          stats: run.summary.stats,
          patterns: compiled.stats,
          hash: run.summary.hash,
        },
        null,
        2,
      ),
    );
    return 0;
  } finally {
    client.close();
  }
}

/** 严格 lint：任何 error 都算失败，不再对历史缺失组做豁免。 */
export async function runLint(_args: string[]): Promise<number> {
  const { configText } = loadProjectConfig();
  const parsed = parseProjectJsonc(configText);
  const lint = parsed.config ? lintProject(parsed.config) : undefined;
  const issues = [...parsed.issues, ...(lint?.issues ?? [])];
  const errors = issues.filter((issue) => issue.severity === 'error');

  console.log(
    JSON.stringify(
      {
        path: projectFilePath,
        parsed: parsed.config !== null,
        stats: lint?.stats,
        issues,
        errors: errors.length,
        ok: errors.length === 0,
      },
      null,
      2,
    ),
  );

  return errors.length ? 1 : 0;
}

/** gate 的顺序检查：lint 严格零 error，然后 parity、hash、kb（validate --strict / reconcile）、perf。 */
export async function runGate(args: string[]): Promise<number> {
  const lintCode = await runLint(args);
  if (lintCode !== 0) return lintCode;

  const parityCode = await runParity(args);
  if (parityCode !== 0) return parityCode;

  const hashCode = await runHash(args);
  if (hashCode !== 0) return hashCode;

  const kbValidateCode = await runKb(['validate', '--strict']);
  if (kbValidateCode !== 0) return kbValidateCode;

  const kbReconcileCode = await runKb(['reconcile']);
  if (kbReconcileCode !== 0) return kbReconcileCode;

  const { runPerf } = await import('./perf');
  return runPerf(args);
}

/**
 * 把输出表按 legacy 格式写一遍再解析回来，验证写盘格式无损。
 * `lossless` 同时要求 key 数与内容指纹都不变。
 */
function roundTrip(map: Map<string, string>, lineEnding: 'crlf' | 'lf'): { hash: string; lossless: boolean } {
  const entries: LangEntry[] = [...map].map(([key, value], index) => ({ key, value, line: index + 1 }));
  const reparsed = parseLegacyLang(writeLegacyLang(entries, lineEnding)).map;
  const hash = hashOutput(reparsed);
  return { hash, lossless: reparsed.size === map.size && hash === hashOutput(map) };
}

function sameSet(left: Set<string>, right: Set<string>): boolean {
  if (left.size !== right.size) return false;
  for (const value of left) if (!right.has(value)) return false;
  return true;
}
