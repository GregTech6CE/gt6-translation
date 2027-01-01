/**
 * GT6CE `zh_cn.json` 增量同步与漂移校验核心逻辑（纯 TypeScript，无 `node:*` 依赖）。
 *
 * 职责：
 * 1. 以 GT6CE `en_us.json` 为基线键宇宙，按 `en_us.json` 原顺序输出所有共享键，再按 ASCII 字典序追加合法 locale-only 键；
 * 2. 裁剪所有不在 `en_us.json` 且非合法 locale-only 的历史死键（如 `gt.*`、`qwertech.*`、非遮罩 `oredict.*`）；
 * 3. 从知识库叠加材料名（`materials.jsonl`）、显式/自动去重词槽（`.ore`/`.dust`/`.rock`）、
 *    规则术语与模板（`glossary.jsonl`）、域特化与多参数模板（`glossary-derivations.json`）；
 * 4. 保留 `en_us.json` 中的非知识库静态键与 `oredict.*` 遮罩键，并对全部含占位符键校验 Java 格式化占位符一致性。
 */
import { applyEraProfile } from './era.ts';
import {
  defaultAutoDedupPolicy,
  isChineseLocale,
  normalizeLocaleCode,
  resolveLocalizedPattern,
  resolveLocalizedTerm,
  type AutoDedupPolicy,
} from './locale.ts';
import type { EraProfileId, GlossaryRecord, KnowledgeBase, LocaleCode, MaterialRecord } from './types.ts';

/** 匹配 Java `String.format` 占位符（与 GT6CE `LanguageFilesTest.FORMAT_PLACEHOLDER` 对齐）。 */
const FORMAT_PLACEHOLDER = /%(?:%|(?:(\d+)\$)?(?:[0-9.]*[sdifxX]))/g;

/** 匹配单个不含 `%%` 的 Java 占位符，用于将 `{mat}` / `{tier}` / `{n}` 映射为精确格式说明符。 */
const ACTIVE_PLACEHOLDER = /%(?:(\d+)\$)?([0-9.]*[sdifxX])/g;

/** 知识库允许的 3 个材料词槽后缀（与 GT6CE `MaterialNameResolver.ALLOWED_SLOTS` 对齐）。 */
const ALLOWED_MATERIAL_SLOTS = new Set(['ore', 'dust', 'rock']);

/** 词槽类型。 */
export type MaterialSlotName = 'ore' | 'dust' | 'rock';

/** 变更来源分类。 */
export type SyncChangeSource =
  | 'material'
  | 'material-slot-explicit'
  | 'material-slot-dedup'
  | 'glossary'
  | 'glossary-domain-template'
  | 'glossary-multi-arg-template'
  | 'entity';

/** 单条变更记录。 */
export interface SyncGt6ceChange {
  key: string;
  source: SyncChangeSource;
  recordId?: string;
  en?: string;
  oldZh?: string;
  newZh: string;
}

/** 占位符校验错误。 */
export interface SyncPlaceholderError {
  key: string;
  en: string;
  zh: string;
  message: string;
}

/** 同步统计摘要。 */
export interface SyncGt6ceStats {
  enCount: number;
  existingZhCount: number;
  syncedZhCount: number;
  prunedCount: number;
  addedCount: number;
  changedCount: number;
  missingEnCount: number;
  localeOnlyHostedCount: number;
  localeOnlySlotCount: number;
  placeholderErrorCount: number;
}

/** 同步选项。 */
export interface SyncGt6ceOptions {
  /**
   * GT6CE 注册材料主 ID 白名单（全小写，如 `GTMaterialRegistry.allMaterials()`）。
   * 传入时严格按该集合过滤自动生成的 `.ore`/`.dust`/`.rock` 词槽；
   * 省略时回退为「`targets.numericId !== undefined` 且为记录主 GT6CE 键」，确保与完整注册表完全一致。
   */
  registeredMaterialIds?: ReadonlySet<string>;
  /** 目标语种（默认 `zh_cn`；支持 `zh_tw`、`ja_jp`、`en_us` 等）。 */
  locale?: LocaleCode;
  /** 可选地区变体（如 `zh_tw`、`zh_hk`，优先读取 `locales[region]` 与 `zh.regionVariants[region]`）。 */
  region?: string;
  /** 自动尾字去重词槽策略；默认中文启用 `zh-suffix`，日语/英语等助词或空格语种关闭 `none`。 */
  autoDedupPolicy?: AutoDedupPolicy;
  /** 可选 Mojang 时期档位（仅在 `locale` 匹配时期配置语言域时生效）。 */
  era?: EraProfileId;
}

/** `syncGt6ceLang` 的结构化结果。 */
export interface SyncGt6ceResult {
  entries: Record<string, string>;
  json: string;
  stats: SyncGt6ceStats;
  changes: SyncGt6ceChange[];
  addedKeys: string[];
  prunedKeys: string[];
  missingEnKeys: string[];
  missingOverlayMasks: string[];
  placeholderErrors: SyncPlaceholderError[];
  autoDedupSlots: Array<{ key: string; materialId: string; slot: MaterialSlotName; baseZh: string; slotZh: string }>;
  localeOnlyHostedKeys: string[];
}

function asciiCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** 提取字符串中的 Java 格式化占位符槽位表（序号 → 转换符）。 */
export function extractJavaPlaceholders(text: string): Map<number, string> {
  const slots = new Map<number, string>();
  let sequential = 0;
  for (const match of text.matchAll(FORMAT_PLACEHOLDER)) {
    const token = match[0];
    if (token === '%%') continue;
    const explicit = match[1];
    const index = explicit !== undefined ? Number.parseInt(explicit, 10) : ++sequential;
    const conversion = token.charAt(token.length - 1);
    slots.set(index, conversion);
  }
  return slots;
}

function placeholderMapsEqual(left: ReadonlyMap<number, string>, right: ReadonlyMap<number, string>): boolean {
  if (left.size !== right.size) return false;
  for (const [index, conv] of left) {
    if (right.get(index) !== conv) return false;
  }
  return true;
}

function formatPlaceholderMap(slots: ReadonlyMap<number, string>): string {
  const entries = [...slots.entries()].sort(([a], [b]) => a - b).map(([idx, conv]) => `${idx}=%${conv}`);
  return `{${entries.join(', ')}}`;
}

/** 校验 `zhVal` 与 `enVal` 的 Java 格式化占位符一致性（与 `LanguageFilesTest.validatePlaceholders` 等价）。 */
export function validateJavaPlaceholderParity(key: string, enVal: string, zhVal: string): string | undefined {
  const actual = extractJavaPlaceholders(zhVal);
  if (key.startsWith('block.gt6ce.ore_hosted.')) {
    for (const [index, conv] of actual) {
      if ((index !== 1 && index !== 2) || conv !== 's') {
        return `hosted-ore 占位符非法：期望 {1, 2} 的 %s 子集，实际 ${formatPlaceholderMap(actual)}（${zhVal}）`;
      }
    }
    return undefined;
  }
  const expected = extractJavaPlaceholders(enVal);
  if (!placeholderMapsEqual(expected, actual)) {
    return `占位符不匹配：期望 ${formatPlaceholderMap(expected)}（${enVal}），实际 ${formatPlaceholderMap(actual)}（${zhVal}）`;
  }
  return undefined;
}

function stripSlotSuffix(zh: string, slot: MaterialSlotName): string {
  if (slot === 'ore' && zh.endsWith('矿') && zh.length > 1) return zh.slice(0, -1);
  if (slot === 'dust' && zh.endsWith('粉') && zh.length > 1) return zh.slice(0, -1);
  if (slot === 'rock' && zh.endsWith('岩石') && zh.length > 2) return zh.slice(0, -2);
  return zh;
}

function parseMaterialKey(key: string): { matId: string; slot?: MaterialSlotName } | undefined {
  if (!key.startsWith('material.gt6ce.')) return undefined;
  const suffix = key.slice('material.gt6ce.'.length);
  if (suffix.length === 0) return undefined;
  const dot = suffix.indexOf('.');
  if (dot < 0) return { matId: suffix };
  const matId = suffix.slice(0, dot);
  const slot = suffix.slice(dot + 1);
  if (matId.length === 0 || !ALLOWED_MATERIAL_SLOTS.has(slot)) return undefined;
  return { matId, slot: slot as MaterialSlotName };
}

function resolveAutoDedupMaterialIds(
  record: MaterialRecord,
  enUs: Readonly<Record<string, string>>,
  registeredMaterialIds?: ReadonlySet<string>,
): string[] {
  const baseMatIds: string[] = [];
  for (const key of record.keys.gt6ce ?? []) {
    if (!Object.hasOwn(enUs, key)) continue;
    const parsed = parseMaterialKey(key);
    if (parsed !== undefined && parsed.slot === undefined) {
      baseMatIds.push(parsed.matId);
    }
  }
  if (baseMatIds.length === 0) return [];
  if (registeredMaterialIds !== undefined) {
    return baseMatIds.filter((matId) => registeredMaterialIds.has(matId));
  }
  if (record.targets.numericId === undefined) return [];
  if (baseMatIds.length === 1) return baseMatIds;
  return baseMatIds.includes(record.id) ? [record.id] : [baseMatIds[0]!];
}

function renderGlossaryPattern(enVal: string, patternEn: string | undefined, patternZh: string): string | undefined {
  const enPhs = [...enVal.matchAll(ACTIVE_PLACEHOLDER)];
  if (enPhs.length === 0) return undefined;
  if (enPhs.length === 1) {
    const token = enPhs[0]![0];
    return patternZh.replace(/\{(?:mat|tier|n)\}/g, token);
  }
  if (patternEn === undefined) return undefined;
  const enTokens = [...patternEn.matchAll(/\{(mat|tier|n)\}/g)].map((match) => match[1]!);
  if (enTokens.length !== enPhs.length) return undefined;

  const posMap = new Map<string, { argIndex: number; spec: string }>();
  enTokens.forEach((name, idx) => {
    const ph = enPhs[idx]!;
    const argIndex = ph[1] !== undefined ? Number.parseInt(ph[1], 10) : idx + 1;
    posMap.set(name, { argIndex, spec: ph[2]! });
  });

  const zhTokens = [...patternZh.matchAll(/\{(mat|tier|n)\}/g)].map((match) => match[1]!);
  if (zhTokens.length !== enPhs.length) return undefined;
  const hasExplicitEnIndex = enPhs.some((ph) => ph[1] !== undefined);
  const sameOrder = !hasExplicitEnIndex && zhTokens.every((name, idx) => posMap.get(name)?.argIndex === idx + 1);

  return patternZh.replace(/\{(mat|tier|n)\}/g, (raw, name: string) => {
    const info = posMap.get(name);
    if (info === undefined) return raw;
    return sameOrder ? `%${info.spec}` : `%${info.argIndex}$${info.spec}`;
  });
}

function renderGlossaryValue(
  record: GlossaryRecord,
  key: string,
  enVal: string,
  locale: LocaleCode,
  region?: string,
): string | undefined {
  const effectiveLocale = normalizeLocaleCode(region ?? locale);
  const zhDomain = isChineseLocale(effectiveLocale);
  const pattern = resolveLocalizedPattern(record, { locale, region });
  const enPlaceholders = extractJavaPlaceholders(enVal);
  if (enPlaceholders.size > 0 && pattern !== undefined) {
    const rendered = renderGlossaryPattern(enVal, record.pattern?.en, pattern);
    if (rendered !== undefined) return rendered;
  }

  const resolved = resolveLocalizedTerm(record, { locale, region });
  if (!zhDomain && resolved.source === 'en.canonical' && effectiveLocale !== 'en_us' && effectiveLocale !== 'en') {
    return undefined;
  }
  let value = resolved.text;
  // `gt6ce.tag.part.pipe_*` 在 GT6CE 中按流体管/限制物品管细分（en_us 明确含 Fluid Pipe / Restrictive Item Pipe）。
  if (zhDomain && key.startsWith('gt6ce.tag.part.pipe_')) {
    if (enVal.includes('Fluid Pipe')) {
      const normalized = !enVal.includes('Medium') && value.startsWith('中型') ? value.slice(2) : value;
      value = normalized.replace(/管道$/, '流体管道');
    } else if (enVal.includes('Restrictive Item Pipe')) {
      const normalized = !enVal.includes('Medium') && value.startsWith('中型') ? value.slice(2) : value;
      value = normalized.replace(/限制管道$/, '限制物品管道');
    }
  }

  if (enVal.endsWith(':') && !value.endsWith(':') && !value.endsWith('：')) {
    value += zhDomain ? '：' : ':';
  }
  return value;
}

/**
 * 判断现有 `zh_cn.json` 与同步产物是否完全一致（键顺序与键值完全相等，忽略换行符差异）。
 */
export function isExactGt6ceSyncMatch(
  existingZh: Readonly<Record<string, string>>,
  syncedEntries: Readonly<Record<string, string>>,
): boolean {
  const existingKeys = Object.keys(existingZh);
  const syncedKeys = Object.keys(syncedEntries);
  if (existingKeys.length !== syncedKeys.length) return false;
  for (let index = 0; index < syncedKeys.length; index++) {
    const key = syncedKeys[index]!;
    if (existingKeys[index] !== key) return false;
    if (existingZh[key] !== syncedEntries[key]) return false;
  }
  return true;
}

/**
 * 以 `en_us.json` 为基线，将知识库（材料表、术语表、域特化与多参模板、自动去重词槽）增量同步到 `zh_cn.json`。
 */
export function syncGt6ceLang(
  knowledgeBase: KnowledgeBase,
  enUs: Readonly<Record<string, string>>,
  existingZh: Readonly<Record<string, string>>,
  options: SyncGt6ceOptions = {},
): SyncGt6ceResult {
  const locale: LocaleCode = options.locale ?? 'zh_cn';
  const region = options.region;
  const effectiveLocale = normalizeLocaleCode(region ?? locale);
  const zhDomain = isChineseLocale(effectiveLocale);
  const autoDedupPolicy = options.autoDedupPolicy ?? defaultAutoDedupPolicy(effectiveLocale);
  const eras = knowledgeBase.mojangEras;
  const maybeApplyEra = (text: string): string =>
    options.era !== undefined && eras !== undefined ? applyEraProfile(text, options.era, eras, effectiveLocale) : text;

  const enOverlay = new Map<string, { value: string; source: SyncChangeSource; recordId?: string }>();
  const localeOnlyHosted = new Map<string, { value: string; source: SyncChangeSource }>();
  const localeOnlySlots = new Map<
    string,
    {
      value: string;
      source: SyncChangeSource;
      recordId: string;
      materialId?: string;
      slot?: MaterialSlotName;
      baseZh?: string;
    }
  >();
  const explicitSlots = new Set<string>();
  const placeholderErrors: SyncPlaceholderError[] = [];

  // 1. 材料表显式键（主材料键 + 9 个显式矿物别名词槽）
  for (const record of knowledgeBase.materials) {
    const resolved = resolveLocalizedTerm(record, { locale, region });
    if (!zhDomain && resolved.source === 'en.canonical' && effectiveLocale !== 'en_us' && effectiveLocale !== 'en') {
      continue;
    }
    const baseText = maybeApplyEra(resolved.text);
    for (const key of record.keys.gt6ce ?? []) {
      const parsed = parseMaterialKey(key);
      if (parsed !== undefined && parsed.slot !== undefined) {
        const value = autoDedupPolicy === 'zh-suffix' ? stripSlotSuffix(baseText, parsed.slot) : baseText;
        explicitSlots.add(key);
        if (Object.hasOwn(enUs, key)) {
          enOverlay.set(key, { value, source: 'material-slot-explicit', recordId: record.id });
        } else if (
          Object.hasOwn(enUs, `material.gt6ce.${parsed.matId}`) &&
          (options.registeredMaterialIds === undefined || options.registeredMaterialIds.has(parsed.matId))
        ) {
          localeOnlySlots.set(key, {
            value,
            source: 'material-slot-explicit',
            recordId: record.id,
          });
        }
        continue;
      }
      if (Object.hasOwn(enUs, key)) {
        enOverlay.set(key, { value: baseText, source: 'material', recordId: record.id });
      }
    }
  }

  // 2. 自动去重词槽（仅在 `autoDedupPolicy === 'zh-suffix'` 时生成：尾字「矿」-> .ore、「粉」-> .dust、「岩石」-> .rock）
  const autoDedupSlots: SyncGt6ceResult['autoDedupSlots'] = [];
  if (autoDedupPolicy === 'zh-suffix') {
    for (const record of knowledgeBase.materials) {
      const baseZh = maybeApplyEra(resolveLocalizedTerm(record, { locale, region }).text);
      const matIds = resolveAutoDedupMaterialIds(record, enUs, options.registeredMaterialIds);
      for (const matId of matIds) {
        const candidates: Array<{ slot: MaterialSlotName; stripped: string }> = [];
        if (baseZh.endsWith('矿') && baseZh.length > 1) {
          candidates.push({ slot: 'ore', stripped: baseZh.slice(0, -1) });
        }
        if (baseZh.endsWith('粉') && baseZh.length > 1) {
          candidates.push({ slot: 'dust', stripped: baseZh.slice(0, -1) });
        }
        if (baseZh.endsWith('岩石') && baseZh.length > 2) {
          candidates.push({ slot: 'rock', stripped: baseZh.slice(0, -2) });
        }
        for (const { slot, stripped } of candidates) {
          const slotKey = `material.gt6ce.${matId}.${slot}`;
          if (explicitSlots.has(slotKey) || Object.hasOwn(enUs, slotKey)) continue;
          localeOnlySlots.set(slotKey, {
            value: stripped,
            source: 'material-slot-dedup',
            recordId: record.id,
            materialId: matId,
            slot,
            baseZh,
          });
          autoDedupSlots.push({ key: slotKey, materialId: matId, slot, baseZh, slotZh: stripped });
        }
      }
    }
  }
  autoDedupSlots.sort((left, right) => asciiCompare(left.key, right.key));

  // 3. 规则术语表（glossary.jsonl）
  for (const record of knowledgeBase.glossary) {
    for (const key of record.keys?.gt6ce ?? []) {
      if (!Object.hasOwn(enUs, key)) continue;
      const enVal = enUs[key]!;
      const rawValue = renderGlossaryValue(record, key, enVal, locale, region);
      if (rawValue === undefined) continue;
      const value = maybeApplyEra(rawValue);
      const parityError = validateJavaPlaceholderParity(key, enVal, value);
      if (parityError !== undefined) {
        placeholderErrors.push({ key, en: enVal, zh: value, message: parityError });
      }
      enOverlay.set(key, { value, source: 'glossary', recordId: record.id });
    }
  }

  // 4. 域特化与多参数模板（glossary-derivations.json）
  const derivations = knowledgeBase.glossaryDerivations;
  if (derivations !== undefined) {
    for (const entry of derivations.domainTemplates ?? []) {
      if (!Object.hasOwn(enUs, entry.key)) continue;
      const rawVal = entry.locales?.[effectiveLocale] ?? (zhDomain ? entry.zh : undefined);
      if (rawVal === undefined) continue;
      const val = maybeApplyEra(rawVal);
      const enVal = enUs[entry.key]!;
      const parityError = validateJavaPlaceholderParity(entry.key, enVal, val);
      if (parityError !== undefined) {
        placeholderErrors.push({ key: entry.key, en: enVal, zh: val, message: parityError });
      }
      enOverlay.set(entry.key, {
        value: val,
        source: 'glossary-domain-template',
        recordId: entry.baseId,
      });
    }
    const hasHostedOreSupport =
      Object.hasOwn(enUs, 'block.gt6ce.ore_hosted') ||
      Object.keys(enUs).some((key) => key.startsWith('block.gt6ce.ore_hosted.'));
    for (const entry of derivations.multiArgTemplates) {
      const rawVal = entry.locales?.[effectiveLocale] ?? (zhDomain ? entry.zh : undefined);
      if (rawVal === undefined) continue;
      const val = maybeApplyEra(rawVal);
      if (Object.hasOwn(enUs, entry.key)) {
        const enVal = enUs[entry.key]!;
        const parityError = validateJavaPlaceholderParity(entry.key, enVal, val);
        if (parityError !== undefined) {
          placeholderErrors.push({ key: entry.key, en: enVal, zh: val, message: parityError });
        }
        enOverlay.set(entry.key, {
          value: val,
          source: 'glossary-multi-arg-template',
        });
      } else if (hasHostedOreSupport && entry.key.startsWith('block.gt6ce.ore_hosted.')) {
        const parityError = validateJavaPlaceholderParity(entry.key, entry.en, val);
        if (parityError !== undefined) {
          placeholderErrors.push({ key: entry.key, en: entry.en, zh: val, message: parityError });
        }
        localeOnlyHosted.set(entry.key, {
          value: val,
          source: 'glossary-multi-arg-template',
        });
      }
    }
  }

  // 4.5 轻量跨端实体表（entities.jsonl）
  for (const record of knowledgeBase.entities ?? []) {
    const resolved = resolveLocalizedTerm(record, { locale, region });
    if (!zhDomain && resolved.source === 'en.canonical' && effectiveLocale !== 'en_us' && effectiveLocale !== 'en') {
      continue;
    }
    const value = maybeApplyEra(resolved.text);
    for (const key of record.keys.gt6ce ?? []) {
      if (!Object.hasOwn(enUs, key) || enOverlay.has(key)) continue;
      const enVal = enUs[key]!;
      const parityError = validateJavaPlaceholderParity(key, enVal, value);
      if (parityError !== undefined) {
        placeholderErrors.push({ key, en: enVal, zh: value, message: parityError });
      }
      enOverlay.set(key, { value, source: 'entity', recordId: record.id });
    }
  }

  // 5. 按 en_us.json 顺序组装共享键，随后按 ASCII 字典序追加 locale-only 键
  const entries: Record<string, string> = {};
  const changes: SyncGt6ceChange[] = [];
  const addedKeys: string[] = [];
  const missingEnKeys: string[] = [];
  const missingOverlayMasks: string[] = [];

  for (const key of Object.keys(enUs)) {
    const enVal = enUs[key]!;
    const hadOld = Object.hasOwn(existingZh, key);
    const oldZh = hadOld ? existingZh[key] : undefined;
    const overlay = enOverlay.get(key);
    if (overlay !== undefined) {
      entries[key] = overlay.value;
      if (!hadOld) {
        addedKeys.push(key);
      }
      if (oldZh !== overlay.value) {
        changes.push({
          key,
          source: overlay.source,
          ...(overlay.recordId !== undefined ? { recordId: overlay.recordId } : {}),
          en: enVal,
          ...(oldZh !== undefined ? { oldZh } : {}),
          newZh: overlay.value,
        });
      }
      continue;
    }

    if (hadOld && oldZh !== undefined) {
      const parityError = validateJavaPlaceholderParity(key, enVal, oldZh);
      if (parityError !== undefined) {
        placeholderErrors.push({ key, en: enVal, zh: oldZh, message: parityError });
      }
      entries[key] = oldZh;
    } else {
      missingEnKeys.push(key);
      if (
        (key.startsWith('oredict.') && !key.startsWith('oredict.prefix.')) ||
        key.startsWith('block.gt6ce.ore_hosted.')
      ) {
        missingOverlayMasks.push(key);
      }
    }
  }

  const localeOnlyKeys = [...new Set([...localeOnlyHosted.keys(), ...localeOnlySlots.keys()])].sort(asciiCompare);
  const localeOnlyHostedKeys = [...localeOnlyHosted.keys()].sort(asciiCompare);
  for (const key of localeOnlyKeys) {
    const hosted = localeOnlyHosted.get(key);
    const slot = localeOnlySlots.get(key);
    const target = hosted ?? slot!;
    const hadOld = Object.hasOwn(existingZh, key);
    const oldZh = hadOld ? existingZh[key] : undefined;
    entries[key] = target.value;
    if (!hadOld) {
      addedKeys.push(key);
    }
    if (oldZh !== target.value) {
      changes.push({
        key,
        source: target.source,
        ...(slot !== undefined ? { recordId: slot.recordId } : {}),
        ...(oldZh !== undefined ? { oldZh } : {}),
        newZh: target.value,
      });
    }
  }

  const prunedKeys = Object.keys(existingZh)
    .filter((key) => !Object.hasOwn(entries, key))
    .sort(asciiCompare);

  const json = `${JSON.stringify(entries, null, 2)}\n`;
  const stats: SyncGt6ceStats = {
    enCount: Object.keys(enUs).length,
    existingZhCount: Object.keys(existingZh).length,
    syncedZhCount: Object.keys(entries).length,
    prunedCount: prunedKeys.length,
    addedCount: addedKeys.length,
    changedCount: changes.length,
    missingEnCount: missingEnKeys.length,
    localeOnlyHostedCount: localeOnlyHosted.size,
    localeOnlySlotCount: localeOnlySlots.size,
    placeholderErrorCount: placeholderErrors.length,
  };

  return {
    entries,
    json,
    stats,
    changes,
    addedKeys,
    prunedKeys,
    missingEnKeys,
    missingOverlayMasks,
    placeholderErrors,
    autoDedupSlots,
    localeOnlyHostedKeys,
  };
}

/** 将 `syncGt6ceLang` 的同步结果渲染为分组 Markdown 差异报告。 */
export function renderSyncGt6ceReport(
  result: SyncGt6ceResult,
  meta: { enPath?: string; zhPath?: string } = {},
): string {
  const { stats } = result;
  const lines: string[] = [
    '# GT6CE `zh_cn.json` 同步差异报告',
    '',
    ...(meta.enPath ? [`- 基线 \`en_us.json\`：\`${meta.enPath}\``] : []),
    ...(meta.zhPath ? [`- 目标 \`zh_cn.json\`：\`${meta.zhPath}\``] : []),
    '',
    '## 汇总统计',
    '',
    '| 指标 | 数量 |',
    '| --- | ---: |',
    `| \`en_us.json\` 键数 | ${stats.enCount} |`,
    `| 同步前 \`zh_cn.json\` 键数 | ${stats.existingZhCount} |`,
    `| 同步后 \`zh_cn.json\` 键数 | ${stats.syncedZhCount} |`,
    `| 裁剪死键数 | ${stats.prunedCount} |`,
    `| 新增键数 | ${stats.addedCount} |`,
    `| 变更键值数 | ${stats.changedCount} |`,
    `| locale-only 宿主模板键 | ${stats.localeOnlyHostedCount} |`,
    `| locale-only 材料词槽键 | ${stats.localeOnlySlotCount} |`,
    `| 缺失 \`en_us.json\` 键 | ${stats.missingEnCount} |`,
    `| 占位符校验错误 | ${stats.placeholderErrorCount} |`,
    '',
  ];

  // Dead keys grouped by prefix
  const prunedByPrefix = new Map<string, number>();
  for (const key of result.prunedKeys) {
    const prefix = key.split('.').slice(0, 2).join('.');
    prunedByPrefix.set(prefix, (prunedByPrefix.get(prefix) ?? 0) + 1);
  }
  const topPruned = [...prunedByPrefix.entries()].sort((a, b) => b[1] - a[1] || asciiCompare(a[0], b[0]));
  lines.push('## 裁剪死键分布', '');
  if (topPruned.length === 0) {
    lines.push('无裁剪死键。', '');
  } else {
    lines.push('| 前缀 | 数量 |', '| --- | ---: |');
    for (const [prefix, count] of topPruned.slice(0, 30)) {
      lines.push(`| \`${prefix}\` | ${count} |`);
    }
    if (topPruned.length > 30) {
      const rest = topPruned.slice(30).reduce((sum, [, count]) => sum + count, 0);
      lines.push(`| 其他（${topPruned.length - 30} 组前缀） | ${rest} |`);
    }
    lines.push('');
  }

  // Group changes by source
  const sections: Array<{ title: string; sources: SyncChangeSource[] }> = [
    { title: '材料键变更', sources: ['material', 'material-slot-explicit'] },
    { title: '自动去重词槽变更', sources: ['material-slot-dedup'] },
    {
      title: '规则术语与模板变更',
      sources: ['glossary', 'glossary-domain-template', 'glossary-multi-arg-template'],
    },
    { title: '跨端实体名变更', sources: ['entity'] },
  ];
  for (const section of sections) {
    const items = result.changes.filter((item) => section.sources.includes(item.source));
    lines.push(`## ${section.title}（${items.length}）`, '');
    if (items.length === 0) {
      lines.push('无变更。', '');
      continue;
    }
    lines.push('| 键 | 英文 | 旧中文 | 新中文 |', '| --- | --- | --- | --- |');
    for (const item of items) {
      const esc = (s?: string) => (s ?? '—').replace(/\|/g, '\\|');
      lines.push(`| \`${item.key}\` | ${esc(item.en)} | ${esc(item.oldZh)} | ${esc(item.newZh)} |`);
    }
    lines.push('');
  }

  if (result.placeholderErrors.length > 0) {
    lines.push(`## 占位符校验错误（${result.placeholderErrors.length}）`, '');
    for (const err of result.placeholderErrors) {
      lines.push(`- \`${err.key}\`: ${err.message}`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}`;
}
