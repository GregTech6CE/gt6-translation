/**
 * `kb` 命令组：材料与规则术语知识库门禁、双端对账、检索与按需导出。
 *
 * 数据源是仓库内的 `knowledge/materials.jsonl`、`knowledge/material-derivations.json`、
 * `knowledge/glossary.jsonl` 与 `knowledge/glossary-derivations.json`（后两者不存在时按可选空表处理）。
 * 语料键集合从 legacy `GregTech.lang` 与（可选的）GT6CE `en_us.json` 现读，因此对账结果反映当前检出。
 * 导出的 Markdown 只写到 `packages/node/dist/materials/`，不入库。
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  extractGt6GlossaryTargetKeys,
  extractGt6ceGlossaryTargetKeys,
  formatComposition,
  formatSymbol,
  isExactGt6ceSyncMatch,
  parseKnowledgeBase,
  parseLegacyLang,
  queryKnowledgeBase,
  reconcileGlossaryKeys,
  reconcileMaterialKeys,
  renderMaterialsMarkdown,
  renderSyncGt6ceReport,
  syncGt6ceLang,
  validateKnowledgeBase,
  type GlossaryDerivationsConfig,
  type GlossaryReconcileReport,
  type KnowledgeBase,
  type QueryHit,
  type ReconcileReport,
  type ValidationReport,
} from '@gt6tg/core';
import { assertArtifactWritable, artifactRoot, pathExists, repoRelative, repoRoot, resolveInsideRepo } from '../paths';

const KNOWLEDGE_DIR = 'knowledge';
const DEFAULT_EXPORT_DIR = 'materials';
const LEGACY_LANG = 'packages/legacy/workplace/en/GregTech.lang';
const DEFAULT_GT6CE_LANG = '../GregTech6CE/core/src/main/resources/assets/gt6ce/lang/en_us.json';

const EMPTY_GLOSSARY_DERIVATIONS: GlossaryDerivationsConfig = {
  version: 1,
  excludedPrefixes: [],
  multiArgTemplates: [],
  excludedTemplates: [],
  excludedTagParts: [],
};

interface LoadedKnowledgeBase {
  knowledgeBase: KnowledgeBase;
  materialsPath: string;
  glossaryPath: string;
  derivationsPath: string;
  glossaryDerivationsPath: string;
}

async function loadKnowledgeBase(): Promise<LoadedKnowledgeBase> {
  const materialsPath = resolveInsideRepo(join(KNOWLEDGE_DIR, 'materials.jsonl'));
  const glossaryPath = resolveInsideRepo(join(KNOWLEDGE_DIR, 'glossary.jsonl'));
  const entitiesPath = resolveInsideRepo(join(KNOWLEDGE_DIR, 'entities.jsonl'));
  const derivationsPath = resolveInsideRepo(join(KNOWLEDGE_DIR, 'material-derivations.json'));
  const glossaryDerivationsPath = resolveInsideRepo(join(KNOWLEDGE_DIR, 'glossary-derivations.json'));
  const mojangErasPath = resolveInsideRepo(join(KNOWLEDGE_DIR, 'mojang-eras.json'));
  const [hasGlossary, hasEntities, hasGlossaryDerivations, hasMojangEras] = await Promise.all([
    pathExists(glossaryPath),
    pathExists(entitiesPath),
    pathExists(glossaryDerivationsPath),
    pathExists(mojangErasPath),
  ]);
  const [materials, glossary, entities, derivations, glossaryDerivations, mojangEras] = await Promise.all([
    readFile(materialsPath, 'utf8'),
    hasGlossary ? readFile(glossaryPath, 'utf8') : Promise.resolve(undefined),
    hasEntities ? readFile(entitiesPath, 'utf8') : Promise.resolve(undefined),
    readFile(derivationsPath, 'utf8'),
    hasGlossaryDerivations ? readFile(glossaryDerivationsPath, 'utf8') : Promise.resolve(undefined),
    hasMojangEras ? readFile(mojangErasPath, 'utf8') : Promise.resolve(undefined),
  ]);
  const parsed = parseKnowledgeBase({ materials, glossary, entities, derivations, glossaryDerivations, mojangEras });
  if (parsed.knowledgeBase === undefined) {
    for (const issue of parsed.issues) {
      console.error(`[kb] ${issue.source}:${issue.line} ${issue.message}`);
    }
    throw new Error('知识库文件无法解析，先修 JSON/JSONL');
  }
  for (const issue of parsed.issues) {
    console.error(`[kb] ${issue.source}:${issue.line} ${issue.message}`);
  }
  return {
    knowledgeBase: parsed.knowledgeBase,
    materialsPath,
    glossaryPath,
    derivationsPath,
    glossaryDerivationsPath,
  };
}

/** 计算 `kb validate` 退出码：`--strict` 下任意 warning 同样阻断。 */
export function resolveValidateExitCode(
  report: Pick<ValidationReport, 'ok' | 'warnings'>,
  args: readonly string[] = [],
): number {
  if (!report.ok) return 1;
  if (args.includes('--strict') && report.warnings.length > 0) return 1;
  return 0;
}

function printReport(report: ValidationReport, strict: boolean): void {
  const { stats } = report;
  const glossarySegment = stats.glossary > 0 ? `、术语 ${stats.glossary} 条` : '';
  const entitiesSegment = stats.entities && stats.entities > 0 ? `、实体 ${stats.entities} 条` : '';
  const glossaryExcludedSegment =
    stats.glossaryExcludedKeys > 0 ? `、术语排除/多参键 ${stats.glossaryExcludedKeys} 个` : '';
  console.log(
    `[kb] 材料 ${stats.materials} 条${glossarySegment}${entitiesSegment}、派生族 ${stats.families} 个、` +
      `冻结修饰词键 ${stats.deferredModifiers} 个、内部占位键 ${stats.internalPlaceholders} 个${glossaryExcludedSegment}；` +
      `登记语言键 ${stats.materialKeys + stats.glossaryKeys + (stats.entityKeys ?? 0)} 个`,
  );
  console.log(
    `[kb] 证据：verified ${stats.evidence.verified}、inferred ${stats.evidence.inferred}、unknown ${stats.evidence.unknown}`,
  );
  for (const warning of report.warnings) {
    console.warn(`[kb] warn ${warning.code}${warning.subject ? ` (${warning.subject})` : ''}: ${warning.message}`);
  }
  for (const error of report.errors) {
    console.error(`[kb] error ${error.code}${error.subject ? ` (${error.subject})` : ''}: ${error.message}`);
  }
  const passed = resolveValidateExitCode(report, strict ? ['--strict'] : []) === 0;
  const modeNote = strict ? '（严格零 warning）' : '';
  console.log(
    `[kb] validate${modeNote} ${passed ? '通过' : '失败'}：error ${report.errors.length}、warning ${report.warnings.length}`,
  );
}

async function runValidate(args: readonly string[]): Promise<number> {
  const strict = args.includes('--strict');
  const { knowledgeBase } = await loadKnowledgeBase();
  const report = validateKnowledgeBase(
    knowledgeBase.materials,
    knowledgeBase.derivations,
    knowledgeBase.glossary,
    knowledgeBase.glossaryDerivations,
    knowledgeBase.entities ?? [],
  );
  printReport(report, strict);
  return resolveValidateExitCode(report, args);
}

function readOption(args: readonly string[], name: string): string | undefined {
  const prefix = `${name}=`;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === name) return args[index + 1];
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
  }
  return undefined;
}

/**
 * 解析 `kb reconcile --gt6ce` 路径：
 * - 未显式指定时，按仓库根目录解析默认兄弟仓 `../GregTech6CE/...`；
 * - 显式传入 `--gt6ce` 时，按调用方当前工作目录（`cwd`）解析相对路径。
 */
export function resolveGt6ceLangPath(option: string | undefined, cwd: string = process.cwd()): string {
  return option === undefined ? resolve(repoRoot, DEFAULT_GT6CE_LANG) : resolve(cwd, option);
}

function printReconcile(report: ReconcileReport): void {
  const { counts } = report;
  console.log(
    `[kb] ${report.targetName}：总 ${counts.total}、材料 ${counts.coveredByMaterials}、术语 ${counts.coveredByGlossary}、` +
      `冻结修饰词 ${counts.coveredByDeferredModifiers}、派生 ${counts.derived}、内部占位 ${counts.internalPlaceholders}、` +
      `未解释 ${counts.unaccounted}、重复 ${counts.duplicatedKeys}`,
  );
  const families = Object.entries(report.derivedByFamily).sort(([left], [right]) => left.localeCompare(right));
  for (const [family, count] of families) {
    console.log(`[kb]   派生 ${family}: ${count}`);
  }
  for (const key of report.unaccounted.slice(0, 20)) {
    console.error(`[kb]   未解释 ${key}`);
  }
  for (const key of report.duplicatedKeys.slice(0, 20)) {
    console.error(`[kb]   重复登记 ${key}`);
  }
}

function printGlossaryReconcile(report: GlossaryReconcileReport): void {
  const { counts, excludedPrefixesByCategory } = report;
  console.log(
    `[kb] ${report.targetName}：总 ${counts.total}、术语 ${counts.coveredByGlossary}、` +
      `排除前缀 ${counts.excludedPrefixes}（op-unused ${excludedPrefixesByCategory['op-unused']} / ` +
      `orphan-legacy ${excludedPrefixesByCategory['orphan-legacy']} / ` +
      `external-compat ${excludedPrefixesByCategory['external-compat']}）、` +
      `多参模板 ${counts.multiArgTemplates}、域特化模板 ${counts.domainTemplates}、排除模板 ${counts.excludedTemplates}、` +
      `排除标签 ${counts.excludedTagParts}、未解释 ${counts.unaccounted}、重复 ${counts.duplicatedKeys}`,
  );
  for (const key of report.unaccounted.slice(0, 20)) {
    console.error(`[kb]   未解释 ${key}`);
  }
  for (const key of report.duplicatedKeys.slice(0, 20)) {
    console.error(`[kb]   重复登记 ${key}`);
  }
}

async function runReconcile(args: readonly string[]): Promise<number> {
  const { knowledgeBase } = await loadKnowledgeBase();
  const legacyPath = resolveInsideRepo(LEGACY_LANG);
  const legacy = parseLegacyLang(await readFile(legacyPath, 'utf8'));
  // parseLegacyLang 保留 `S:` 前缀，对账前剥掉。
  const legacyKeys = [...legacy.map.keys()]
    .map((key) => key.replace(/^S:/, ''))
    .filter((key) => key.startsWith('gt.material.'));

  let failed = false;
  const legacyReport = reconcileMaterialKeys(
    knowledgeBase.materials,
    knowledgeBase.derivations,
    legacyKeys,
    `gt6-legacy (${repoRelative(legacyPath)})`,
    knowledgeBase.glossary,
  );
  printReconcile(legacyReport);
  if (legacyReport.counts.unaccounted > 0 || legacyReport.duplicatedKeys.length > 0) failed = true;

  const hasGlossaryScope = knowledgeBase.glossary.length > 0 || knowledgeBase.glossaryDerivations !== undefined;
  const glossaryDerivations = knowledgeBase.glossaryDerivations ?? EMPTY_GLOSSARY_DERIVATIONS;
  if (hasGlossaryScope) {
    const legacyGlossaryKeys = extractGt6GlossaryTargetKeys(legacy.map.keys());
    const legacyGlossaryReport = reconcileGlossaryKeys(
      knowledgeBase.glossary,
      glossaryDerivations,
      legacyGlossaryKeys,
      `gt6-legacy glossary (${repoRelative(legacyPath)})`,
    );
    printGlossaryReconcile(legacyGlossaryReport);
    if (legacyGlossaryReport.counts.unaccounted > 0 || legacyGlossaryReport.duplicatedKeys.length > 0) failed = true;
  }

  const option = readOption(args, '--gt6ce');
  const gt6cePath = resolveGt6ceLangPath(option);
  if (!(await pathExists(gt6cePath))) {
    if (option !== undefined) {
      console.error(`[kb] 找不到 GT6CE 语料：${gt6cePath}`);
      return 1;
    }
    console.log(`[kb] 跳过 GT6CE 对账（未找到 ${gt6cePath}；用 --gt6ce <path> 指定）`);
    return failed ? 1 : 0;
  }
  const raw = JSON.parse(await readFile(gt6cePath, 'utf8')) as Record<string, string>;
  const gt6ceKeys = Object.keys(raw).filter((key) => key.startsWith('material.gt6ce.'));
  const gt6ceReport = reconcileMaterialKeys(
    knowledgeBase.materials,
    knowledgeBase.derivations,
    gt6ceKeys,
    `gt6ce (${gt6cePath})`,
    knowledgeBase.glossary,
  );
  printReconcile(gt6ceReport);
  if (gt6ceReport.counts.unaccounted > 0 || gt6ceReport.duplicatedKeys.length > 0) failed = true;

  if (hasGlossaryScope) {
    const gt6ceGlossaryKeys = extractGt6ceGlossaryTargetKeys(raw);
    const gt6ceGlossaryReport = reconcileGlossaryKeys(
      knowledgeBase.glossary,
      glossaryDerivations,
      gt6ceGlossaryKeys,
      `gt6ce glossary (${gt6cePath})`,
    );
    printGlossaryReconcile(gt6ceGlossaryReport);
    if (gt6ceGlossaryReport.counts.unaccounted > 0 || gt6ceGlossaryReport.duplicatedKeys.length > 0) failed = true;
  }

  return failed ? 1 : 0;
}

/** 将单条查询命中格式化为紧凑单行，便于快速核对规范译名、语言键与弃用旧译。 */
export function formatCompactHit(hit: QueryHit): string {
  const tag =
    hit.glossary !== undefined
      ? `glossary:${hit.glossary.domain}`
      : hit.entity !== undefined
        ? `entity:${hit.entity.domain}`
        : 'material';
  const patternSuffix = hit.glossary?.pattern?.zh ? ` (${hit.glossary.pattern.zh})` : '';
  const parts = [`[${tag}] ${hit.id} | ${hit.en} => ${hit.zh}${patternSuffix}`];

  const keySource = hit.material?.keys ?? hit.glossary?.keys ?? hit.entity?.keys;
  const keys = [...new Set([...(keySource?.gt6 ?? []), ...(keySource?.gt6ce ?? []), ...(keySource?.gt6w ?? [])])];
  if (keys.length > 0) {
    parts.push(`keys: ${keys.join(', ')}`);
  }

  const legacyEntries = hit.material?.zh.legacy ?? hit.glossary?.zh.legacy ?? hit.entity?.zh.legacy ?? [];
  if (legacyEntries.length > 0) {
    const labels = legacyEntries.map((entry) => (entry.status === 'rejected' ? `${entry.text}[rejected]` : entry.text));
    parts.push(`legacy: ${[...new Set(labels)].join(', ')}`);
  }

  const aliases = hit.material?.zh.aliases ?? hit.glossary?.zh.aliases ?? hit.entity?.zh.aliases ?? [];
  if (aliases.length > 0) {
    parts.push(`aliases: ${aliases.join(', ')}`);
  }

  return parts.join(' | ');
}

function describeHit(hit: QueryHit): string {
  const kindLabel = hit.kind === 'material' ? '材料' : hit.kind === 'glossary' ? '术语' : '实体';
  const lines = [`${kindLabel} ${hit.id}：${hit.en} / ${hit.zh}（命中 ${hit.matchedOn}）`];
  if (hit.material) {
    const record = hit.material;
    lines.push(
      `  准入 ${record.admission}；类别 ${record.category}；形态 ${record.states.join('/')}；符号 ${formatSymbol(record.symbol)}；组成 ${formatComposition(record.composition)}`,
    );
    lines.push(
      `  出处 ${record.origin.kind} / ${record.origin.source}（${record.origin.evidence}）` +
        (record.origin.alsoIn ? `；也见于 ${record.origin.alsoIn.join(', ')}` : ''),
    );
    const urls = (record.origin.urls ?? []).join(' ');
    if (urls) lines.push(`  信源 ${urls}`);
    for (const entry of record.zh.legacy ?? []) lines.push(`  ${entry.status} ${entry.text}（${entry.source}）`);
    if (record.variantOf) lines.push(`  变体来源 ${record.variantOf}`);
    if (record.seeAlso) lines.push(`  关联 ${record.seeAlso.join(', ')}`);
    const keys = [...(record.keys.gt6 ?? []), ...(record.keys.gt6ce ?? []), ...(record.keys.gt6w ?? [])];
    if (keys.length > 0) lines.push(`  键 ${keys.join(' ')}`);
    lines.push(`  GT6CE ${record.targets.gt6ce}；traits ${(record.traits ?? []).join(',') || '—'}`);
    if (record.notes) lines.push(`  备注 ${record.notes}`);
  }
  if (hit.glossary) {
    const term = hit.glossary;
    lines.push(`  准入 ${term.admission}；域 ${term.domain}`);
    if (term.pattern) {
      lines.push(`  模板 ${term.pattern.en ? `${term.pattern.en} -> ` : ''}${term.pattern.zh}`);
    }
    if (term.dedupSuffix && term.dedupSuffix.length > 0) {
      lines.push(`  尾字消重 ${term.dedupSuffix.join(', ')}`);
    }
    for (const entry of term.zh.legacy ?? []) lines.push(`  ${entry.status} ${entry.text}（${entry.source}）`);
    if (term.seeAlso) lines.push(`  关联 ${term.seeAlso.join(', ')}`);
    const keys = [...(term.keys?.gt6 ?? []), ...(term.keys?.gt6ce ?? []), ...(term.keys?.gt6w ?? [])];
    if (keys.length > 0) lines.push(`  键 ${keys.join(' ')}`);
    if (term.opRef) lines.push(`  源码 ${term.opRef}`);
    if (term.notes) lines.push(`  备注 ${term.notes}`);
  }
  if (hit.entity) {
    const entity = hit.entity;
    lines.push(`  域 ${entity.domain}`);
    for (const entry of entity.zh.legacy ?? []) lines.push(`  ${entry.status} ${entry.text}（${entry.source}）`);
    const keys = [...(entity.keys.gt6 ?? []), ...(entity.keys.gt6ce ?? []), ...(entity.keys.gt6w ?? [])];
    if (keys.length > 0) lines.push(`  键 ${keys.join(' ')}`);
    if (entity.notes) lines.push(`  备注 ${entity.notes}`);
  }
  return lines.join('\n');
}

function extractQueryTerm(args: readonly string[]): string | undefined {
  let stopFlags = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (!stopFlags) {
      if (arg === '--') {
        stopFlags = true;
        continue;
      }
      if (arg === '--limit' || arg === '--out') {
        index++;
        continue;
      }
      if (arg.startsWith('--')) continue;
    }
    return arg;
  }
  return undefined;
}

async function runQuery(args: readonly string[]): Promise<number> {
  const term = extractQueryTerm(args);
  if (term === undefined) {
    console.error('[kb] 用法：kb query <term> [--compact] [--json] [--limit <n>]');
    return 2;
  }
  const { knowledgeBase } = await loadKnowledgeBase();
  const limitOption = readOption(args, '--limit');
  const limit = limitOption === undefined ? undefined : Number.parseInt(limitOption, 10);
  const hits = queryKnowledgeBase(knowledgeBase, term, limit === undefined ? {} : { limit });
  if (args.includes('--json')) {
    console.log(JSON.stringify(hits, null, 2));
    return hits.length === 0 ? 1 : 0;
  }
  if (hits.length === 0) {
    console.log(`[kb] 没有命中「${term}」`);
    return 1;
  }
  const compact = args.includes('--compact');
  for (const hit of hits) console.log(compact ? formatCompactHit(hit) : describeHit(hit));
  return 0;
}

/** 导出目录：默认 `packages/node/dist/materials`，`--out` 必须落在 `packages/node/dist` 内。 */
function resolveExportDir(args: readonly string[]): string {
  const option = readOption(args, '--out');
  const target = option === undefined ? join(artifactRoot, DEFAULT_EXPORT_DIR) : resolveInsideRepo(option);
  assertArtifactWritable(target);
  return target;
}

async function runRenderMd(args: readonly string[]): Promise<number> {
  const { knowledgeBase } = await loadKnowledgeBase();
  const rendered = renderMaterialsMarkdown(knowledgeBase);
  const outDir = resolveExportDir(args);
  await mkdir(outDir, { recursive: true });
  for (const [file, content] of Object.entries(rendered)) {
    const path = join(outDir, file);
    await writeFile(path, content, 'utf8');
    console.log(`[kb] 写入 ${repoRelative(path)}`);
  }
  return 0;
}

async function collectRegisteredMaterialIds(materialsDir: string): Promise<Set<string> | undefined> {
  if (!(await pathExists(materialsDir))) return undefined;
  const ids = new Set<string>();
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (!entry.name.endsWith('.json') || entry.name === 'groups.json' || entry.name === 'index.json') {
        continue;
      }
      const raw = JSON.parse(await readFile(fullPath, 'utf8')) as unknown;
      const items = Array.isArray(raw)
        ? raw
        : raw !== null && typeof raw === 'object' && Array.isArray((raw as { materials?: unknown }).materials)
          ? (raw as { materials: unknown[] }).materials
          : [raw];
      for (const item of items) {
        if (item !== null && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
          ids.add((item as { name: string }).name.toLowerCase());
        }
      }
    }
  };
  await walk(materialsDir);
  return ids.size > 0 ? ids : undefined;
}

/**
 * 解析 `kb sync-gt6ce` 的 `--en` / `--zh` 路径：
 * - `--en` 未指定时按仓库根解析默认兄弟仓 `en_us.json`，显式传入时按 `cwd` 解析；
 * - `--zh` 未指定时取 `--en` 同目录下的 `zh_cn.json`，显式传入时按 `cwd` 解析。
 */
export function resolveSyncGt6cePaths(
  args: readonly string[],
  cwd: string = process.cwd(),
): {
  enPath: string;
  zhPath: string;
  outPath?: string;
  reportPath?: string;
} {
  const enOption = readOption(args, '--en');
  const zhOption = readOption(args, '--zh');
  const outOption = readOption(args, '--out');
  const reportOption = readOption(args, '--report');
  const enPath = resolveGt6ceLangPath(enOption, cwd);
  const zhPath = zhOption === undefined ? join(dirname(enPath), 'zh_cn.json') : resolve(cwd, zhOption);
  const outPath = outOption === undefined ? undefined : resolve(cwd, outOption);
  const reportPath = reportOption === undefined ? undefined : resolve(cwd, reportOption);
  return {
    enPath,
    zhPath,
    ...(outPath !== undefined ? { outPath } : {}),
    ...(reportPath !== undefined ? { reportPath } : {}),
  };
}

async function runSyncGt6ce(args: readonly string[]): Promise<number> {
  const writeMode = args.includes('--write');
  const checkMode = args.includes('--check');
  if (writeMode && checkMode) {
    console.error('[kb] --write 与 --check 不能同时使用');
    return 2;
  }

  const { enPath, zhPath, outPath, reportPath } = resolveSyncGt6cePaths(args);
  if (!(await pathExists(enPath))) {
    console.error(`[kb] 找不到 GT6CE 基线 en_us.json：${enPath}`);
    return 1;
  }
  if (!(await pathExists(zhPath))) {
    console.error(`[kb] 找不到 GT6CE 目标 zh_cn.json：${zhPath}`);
    return 1;
  }

  const [{ knowledgeBase }, enRaw, zhRaw] = await Promise.all([
    loadKnowledgeBase(),
    readFile(enPath, 'utf8'),
    readFile(zhPath, 'utf8'),
  ]);
  const enUs = JSON.parse(enRaw) as Record<string, string>;
  const existingZh = JSON.parse(zhRaw) as Record<string, string>;
  const materialsDir = resolve(dirname(enPath), '../../../gt6ce/materials');
  const registeredMaterialIds = await collectRegisteredMaterialIds(materialsDir);

  const result = syncGt6ceLang(
    knowledgeBase,
    enUs,
    existingZh,
    registeredMaterialIds === undefined ? {} : { registeredMaterialIds },
  );
  const { stats } = result;
  console.log(
    `[kb] sync-gt6ce：en ${stats.enCount}、旧 zh ${stats.existingZhCount} → 新 zh ${stats.syncedZhCount}、` +
      `裁剪 ${stats.prunedCount}、新增 ${stats.addedCount}、变更 ${stats.changedCount}、` +
      `locale-only（宿主 ${stats.localeOnlyHostedCount} / 词槽 ${stats.localeOnlySlotCount}）、` +
      `占位符错误 ${stats.placeholderErrorCount}`,
  );
  for (const err of result.placeholderErrors.slice(0, 20)) {
    console.error(`[kb]   占位符错误 ${err.key}: ${err.message}`);
  }
  for (const missingMask of result.missingOverlayMasks.slice(0, 20)) {
    console.error(`[kb]   缺失 en_us 遮罩键 ${missingMask}`);
  }

  if (reportPath !== undefined) {
    await mkdir(dirname(reportPath), { recursive: true });
    await writeFile(reportPath, renderSyncGt6ceReport(result, { enPath, zhPath }), 'utf8');
    console.log(`[kb] 写入报告 ${reportPath}`);
  }

  if (result.placeholderErrors.length > 0 || result.missingOverlayMasks.length > 0) {
    return 1;
  }

  if (checkMode) {
    const matched = isExactGt6ceSyncMatch(existingZh, result.entries);
    if (!matched) {
      console.error(
        `[kb] sync-gt6ce --check 失败：zh_cn.json 与同步产物不一致（裁剪 ${stats.prunedCount}、新增 ${stats.addedCount}、变更 ${stats.changedCount}）`,
      );
      return 1;
    }
    console.log('[kb] sync-gt6ce --check 通过：零死键、零知识库漂移');
    return 0;
  }

  if (writeMode || outPath !== undefined) {
    const targetPath = outPath ?? zhPath;
    const useCrlf = zhRaw.includes('\r\n');
    const serialized = useCrlf ? result.json.replace(/\n/g, '\r\n') : result.json;
    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, serialized, 'utf8');
    console.log(`[kb] 写入 ${targetPath}`);
  }

  return 0;
}

function printUsage(): void {
  console.log(`用法：gt6tg kb <command> [options]

命令：
  validate [--strict]      schema、键、出处、排序与中文撞车门禁（--strict 零 warning）
  reconcile [--gt6ce <p>]  双端对账材料域与规则术语域（--gt6ce 按当前工作目录解析）
  query <term> [options]   按 id/英文/中文/符号/模板/语言键检索材料与术语（--compact 单行输出 / --json / --limit <n>）
  render-md [--out <path>] 按需导出阅读视图（默认 packages/node/dist/materials/）
  sync-gt6ce [options]     按知识库增量同步或校验 GT6CE zh_cn.json
                           选项：--en <p> --zh <p> --out <p> --report <p> --write --check`);
}

/** CLI 入口：返回退出码，由 `main.ts` 统一接线。 */
export async function runKb(args: string[]): Promise<number> {
  const command = args[0] ?? 'help';
  const rest = args.slice(1);
  switch (command) {
    case 'validate':
      return runValidate(rest);
    case 'reconcile':
      return runReconcile(rest);
    case 'query':
      return runQuery(rest);
    case 'render-md':
      return runRenderMd(rest);
    case 'sync-gt6ce':
      return runSyncGt6ce(rest);
    case 'help':
    case '--help':
    case '-h':
      printUsage();
      return 0;
    default:
      console.error(`[kb] 未知命令：${command}`);
      printUsage();
      return 2;
  }
}
