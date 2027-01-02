/**
 * 多时期 Mojang 官方简体中文译名档位引擎（#52）。
 *
 * 知识库正文以 `canonicalEra`（默认 `mc-1.20.1+`）为唯一规范基准；
 * 面向旧版本目标导出时，按 `knowledge/mojang-eras.json` 中的有序规则执行确定性映射，
 * 并通过占位保护排除不应改写的专有词（如「下界合金」「下界之星」「下界石英」）。
 */
import { normalizeLocaleCode } from './locale.ts';
import type { EraProfileId, LocaleCode, MojangEraRule, MojangErasConfig } from './types.ts';

export interface EraAuditHit {
  key: string;
  ruleId: string;
  found: string;
  expected: string;
  value: string;
}

export interface EraAppliedRuleTrace {
  ruleId: string;
  from: string;
  to: string;
  protectedExcludes: string[];
}

export interface EraTransformTrace {
  before: string;
  after: string;
  era: EraProfileId;
  skippedForLocale: boolean;
  appliedRules: EraAppliedRuleTrace[];
}

/** 判断时期配置是否适用于指定目标语言（默认配置归属 `zh_cn`，避免误改 `ja_jp` 等语种）。 */
export function isEraApplicableToLocale(locale: LocaleCode | undefined, config: MojangErasConfig): boolean {
  if (locale === undefined) return true;
  const targetLocale = normalizeLocaleCode(locale);
  const configLocale = normalizeLocaleCode(config.locale ?? 'zh_cn');
  return targetLocale === configLocale;
}

interface CompiledApplyRule {
  from: string;
  to: string;
  sortedExcludes: readonly string[];
}

interface CompiledNormalizeRule {
  target: string;
  sortedSources: readonly string[];
  sortedExcludes: readonly string[];
}

interface CompiledAuditRule {
  ruleId: string;
  expected: string;
  disallowed: readonly string[];
  excludes: readonly string[];
  longerOtherTargets: readonly string[];
}

interface CompiledEraPlan {
  anyApplyRe: RegExp | null;
  applyRules: readonly CompiledApplyRule[];
  anyNormalizeRe: RegExp | null;
  normalizeRules: readonly CompiledNormalizeRule[];
  anyAuditDisallowedRe: RegExp | null;
  auditRules: readonly CompiledAuditRule[];
}

const compiledPlanCache = new WeakMap<MojangErasConfig, Map<EraProfileId, CompiledEraPlan>>();

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildAnyMatchRegex(literals: Iterable<string>): RegExp | null {
  const unique = [...new Set(literals)].filter((s) => s.length > 0);
  if (unique.length === 0) return null;
  unique.sort((a, b) => b.length - a.length);
  return new RegExp(unique.map(escapeRegExp).join('|'));
}

function sortDescUnique(items: Iterable<string>): string[] {
  return [...new Set(items)].filter((s) => s.length > 0).sort((a, b) => b.length - a.length);
}

function getCompiledEraPlan(config: MojangErasConfig, era: EraProfileId): CompiledEraPlan {
  let byEra = compiledPlanCache.get(config);
  if (!byEra) {
    byEra = new Map();
    compiledPlanCache.set(config, byEra);
  }
  const cached = byEra.get(era);
  if (cached) return cached;

  const applyRules: CompiledApplyRule[] = [];
  const applyLiterals: string[] = [];
  const normalizeRules: CompiledNormalizeRule[] = [];
  const normalizeLiterals: string[] = [];
  const protectedTargets: string[] = [];

  for (const rule of config.rules) {
    const target = rule.variants[era];
    const sortedExcludes = sortDescUnique([...(rule.excludeSubstrings ?? []), ...protectedTargets]);

    if (rule.canonical !== target && rule.canonical.length > 0) {
      applyRules.push({ from: rule.canonical, to: target, sortedExcludes });
      applyLiterals.push(rule.canonical);
    }

    const sources = new Set<string>();
    if (rule.canonical !== target && rule.canonical.length > 0) sources.add(rule.canonical);
    for (const variant of Object.values(rule.variants)) {
      if (variant !== target && variant.length > 0) sources.add(variant);
    }
    if (sources.size > 0) {
      const sortedSources = [...sources].sort((a, b) => b.length - a.length);
      normalizeRules.push({ target, sortedSources, sortedExcludes });
      for (const s of sortedSources) normalizeLiterals.push(s);
    }

    if (target.length > 0) protectedTargets.push(target);
  }

  const ruleTargets = config.rules.map((r) => r.variants[era]);
  const auditRules: CompiledAuditRule[] = [];
  const auditDisallowedLiterals: string[] = [];

  for (let index = 0; index < config.rules.length; index++) {
    const rule = config.rules[index]!;
    const expected = rule.variants[era];
    const disallowed = collectDisallowedForms(rule, era);
    if (disallowed.length === 0) continue;
    for (const bad of disallowed) auditDisallowedLiterals.push(bad);

    const longerOtherTargets: string[] = [];
    for (let otherIndex = 0; otherIndex < ruleTargets.length; otherIndex++) {
      if (otherIndex === index) continue;
      const otherTarget = ruleTargets[otherIndex]!;
      if (
        otherTarget.length > 0 &&
        disallowed.some((bad) => otherTarget.length > bad.length && otherTarget.includes(bad))
      ) {
        longerOtherTargets.push(otherTarget);
      }
    }

    auditRules.push({
      ruleId: rule.id,
      expected,
      disallowed,
      excludes: rule.excludeSubstrings ?? [],
      longerOtherTargets,
    });
  }

  const plan: CompiledEraPlan = {
    anyApplyRe: buildAnyMatchRegex(applyLiterals),
    applyRules,
    anyNormalizeRe: buildAnyMatchRegex(normalizeLiterals),
    normalizeRules,
    anyAuditDisallowedRe: buildAnyMatchRegex(auditDisallowedLiterals),
    auditRules,
  };
  byEra.set(era, plan);
  return plan;
}

function replaceRespectingPreSortedExcludes(
  text: string,
  from: string,
  to: string,
  sortedExcludes: readonly string[],
): string {
  if (!text.includes(from)) return text;
  if (sortedExcludes.length === 0) return text.replaceAll(from, to);

  let working = text;
  let protectedSlots: Array<{ token: string; literal: string }> | undefined;
  for (let index = 0; index < sortedExcludes.length; index++) {
    const literal = sortedExcludes[index]!;
    if (!working.includes(literal)) continue;
    const token = `\uE000ERA_${index}\uE001`;
    if (!protectedSlots) protectedSlots = [];
    protectedSlots.push({ token, literal });
    working = working.replaceAll(literal, token);
  }
  if (!protectedSlots) return working.replaceAll(from, to);

  working = working.replaceAll(from, to);
  for (const { token, literal } of protectedSlots) {
    working = working.replaceAll(token, literal);
  }
  return working;
}

function replaceRespectingExcludesWithTrace(
  text: string,
  from: string,
  to: string,
  excludeSubstrings: readonly string[] | undefined,
): { text: string; changed: boolean; protectedExcludes: string[] } {
  if (from === to || !text.includes(from)) {
    return { text, changed: false, protectedExcludes: [] };
  }
  if (excludeSubstrings === undefined || excludeSubstrings.length === 0) {
    return { text: text.replaceAll(from, to), changed: true, protectedExcludes: [] };
  }

  const protectedSlots: Array<{ token: string; literal: string }> = [];
  const protectedExcludes: string[] = [];
  let working = text;
  // 按长度降序保护，避免短排除词截断长排除词
  const sortedExcludes = [...excludeSubstrings].sort((left, right) => right.length - left.length);
  for (let index = 0; index < sortedExcludes.length; index++) {
    const literal = sortedExcludes[index]!;
    if (!working.includes(literal)) continue;
    const token = `\uE000ERA_${index}\uE001`;
    protectedSlots.push({ token, literal });
    protectedExcludes.push(literal);
    working = working.replaceAll(literal, token);
  }

  const replaced = working.replaceAll(from, to);
  const changed = replaced !== working;
  working = replaced;

  for (const { token, literal } of protectedSlots) {
    working = working.replaceAll(token, literal);
  }
  return { text: working, changed, protectedExcludes };
}

/** 将一条规范中文字符串（`canonicalEra`）映射到指定 Mojang 时期档位，并记录命中的规则与排除保护。 */
export function applyEraProfileWithTrace(
  text: string,
  era: EraProfileId,
  config: MojangErasConfig,
  locale?: LocaleCode,
): EraTransformTrace {
  if (!isEraApplicableToLocale(locale, config)) {
    return { before: text, after: text, era, skippedForLocale: true, appliedRules: [] };
  }
  if (era === config.canonicalEra || text.length === 0) {
    return { before: text, after: text, era, skippedForLocale: false, appliedRules: [] };
  }
  let result = text;
  const protectedTargets: string[] = [];
  const appliedRules: EraAppliedRuleTrace[] = [];
  for (const rule of config.rules) {
    const target = rule.variants[era];
    const excludes =
      protectedTargets.length > 0 ? [...(rule.excludeSubstrings ?? []), ...protectedTargets] : rule.excludeSubstrings;
    const step = replaceRespectingExcludesWithTrace(result, rule.canonical, target, excludes);
    if (step.changed || step.protectedExcludes.length > 0) {
      appliedRules.push({
        ruleId: rule.id,
        from: rule.canonical,
        to: target,
        protectedExcludes: step.protectedExcludes,
      });
    }
    result = step.text;
    if (target.length > 0) protectedTargets.push(target);
  }
  return { before: text, after: result, era, skippedForLocale: false, appliedRules };
}

/** 将一条规范中文字符串（`canonicalEra`）映射到指定 Mojang 时期档位。 */
export function applyEraProfile(
  text: string,
  era: EraProfileId,
  config: MojangErasConfig,
  locale?: LocaleCode,
): string {
  if (!isEraApplicableToLocale(locale, config)) return text;
  if (era === config.canonicalEra || text.length === 0) return text;
  const plan = getCompiledEraPlan(config, era);
  if (!plan.anyApplyRe || !plan.anyApplyRe.test(text)) return text;
  let result = text;
  for (const rule of plan.applyRules) {
    result = replaceRespectingPreSortedExcludes(result, rule.from, rule.to, rule.sortedExcludes);
  }
  return result;
}

/**
 * 将任意时期来源的字符串归一化到目标 Mojang 时期档位，并记录命中的规则与排除保护。
 */
export function normalizeToEraProfileWithTrace(
  text: string,
  era: EraProfileId,
  config: MojangErasConfig,
  locale?: LocaleCode,
): EraTransformTrace {
  if (!isEraApplicableToLocale(locale, config)) {
    return { before: text, after: text, era, skippedForLocale: true, appliedRules: [] };
  }
  if (text.length === 0) {
    return { before: text, after: text, era, skippedForLocale: false, appliedRules: [] };
  }
  let result = text;
  const protectedTargets: string[] = [];
  const appliedRules: EraAppliedRuleTrace[] = [];
  for (const rule of config.rules) {
    const target = rule.variants[era];
    const excludes =
      protectedTargets.length > 0 ? [...(rule.excludeSubstrings ?? []), ...protectedTargets] : rule.excludeSubstrings;
    const sources = new Set<string>();
    if (rule.canonical !== target) sources.add(rule.canonical);
    for (const variant of Object.values(rule.variants)) {
      if (variant !== target) sources.add(variant);
    }
    const sortedSources = [...sources].sort((a, b) => b.length - a.length);
    for (const from of sortedSources) {
      const step = replaceRespectingExcludesWithTrace(result, from, target, excludes);
      if (step.changed || step.protectedExcludes.length > 0) {
        appliedRules.push({
          ruleId: rule.id,
          from,
          to: target,
          protectedExcludes: step.protectedExcludes,
        });
      }
      result = step.text;
    }
    if (target.length > 0) protectedTargets.push(target);
  }
  return { before: text, after: result, era, skippedForLocale: false, appliedRules };
}

/**
 * 将任意时期来源（如旧模板或 1.7.10 overlay）的中文字符串归一化到目标 Mojang 时期档位。
 * 既支持 `mc-1.20.1+ -> mc-1.7.10`，也支持将 1.7.10 旧模板输出统一升级至 `mc-1.20.1+` / `mc-1.12.2`。
 */
export function normalizeToEraProfile(
  text: string,
  era: EraProfileId,
  config: MojangErasConfig,
  locale?: LocaleCode,
): string {
  if (!isEraApplicableToLocale(locale, config)) return text;
  if (text.length === 0) return text;
  const plan = getCompiledEraPlan(config, era);
  if (!plan.anyNormalizeRe || !plan.anyNormalizeRe.test(text)) return text;
  let result = text;
  for (const rule of plan.normalizeRules) {
    for (const from of rule.sortedSources) {
      result = replaceRespectingPreSortedExcludes(result, from, rule.target, rule.sortedExcludes);
    }
  }
  return result;
}

/** 预绑定 `(era, config, locale)` 的批量时期映射函数，省去热循环内重复的 locale 归一化与计划查表。 */
export function createEraApplier(
  era: EraProfileId,
  config: MojangErasConfig | undefined,
  locale?: LocaleCode,
): (text: string) => string {
  if (!config || !isEraApplicableToLocale(locale, config) || era === config.canonicalEra) {
    return (text) => text;
  }
  const plan = getCompiledEraPlan(config, era);
  const anyRe = plan.anyApplyRe;
  if (!anyRe) return (text) => text;
  const rules = plan.applyRules;
  return (text: string): string => {
    if (text.length === 0 || !anyRe.test(text)) return text;
    let result = text;
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i]!;
      result = replaceRespectingPreSortedExcludes(result, rule.from, rule.to, rule.sortedExcludes);
    }
    return result;
  };
}

/** 预绑定 `(era, config, locale)` 的批量时期归一化函数，省去热循环内重复的 locale 归一化与计划查表。 */
export function createEraNormalizer(
  era: EraProfileId,
  config: MojangErasConfig | undefined,
  locale?: LocaleCode,
): (text: string) => string {
  if (!config || !isEraApplicableToLocale(locale, config)) {
    return (text) => text;
  }
  const plan = getCompiledEraPlan(config, era);
  const anyRe = plan.anyNormalizeRe;
  if (!anyRe) return (text) => text;
  const rules = plan.normalizeRules;
  return (text: string): string => {
    if (text.length === 0 || !anyRe.test(text)) return text;
    let result = text;
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i]!;
      for (let s = 0; s < rule.sortedSources.length; s++) {
        result = replaceRespectingPreSortedExcludes(result, rule.sortedSources[s]!, rule.target, rule.sortedExcludes);
      }
    }
    return result;
  };
}

/** 批量对键值表应用 Mojang 时期档位，返回新对象（不修改原对象）。 */
export function applyEraProfileToEntries(
  entries: Readonly<Record<string, string>>,
  era: EraProfileId,
  config: MojangErasConfig,
  locale?: LocaleCode,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(entries)) {
    out[key] = applyEraProfile(value, era, config, locale);
  }
  return out;
}

function collectDisallowedForms(rule: MojangEraRule, targetEra: EraProfileId): string[] {
  const expected = rule.variants[targetEra];
  const disallowed = new Set<string>();
  for (const value of Object.values(rule.variants)) {
    if (value !== expected) disallowed.add(value);
  }
  return [...disallowed];
}

/**
 * 审计目标语料是否存在跨时期混用（例如 `mc-1.7.10` 中残留「黏土」「荧石」「台阶」）。
 * 自动跳过 `excludeSubstrings` 中的合法例外词；预编译正则快路径跳过无敏感词的绝大多数条目。
 */
export function auditEraConsistency(
  entries: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
  era: EraProfileId,
  config: MojangErasConfig,
  locale?: LocaleCode,
): EraAuditHit[] {
  if (!isEraApplicableToLocale(locale, config)) return [];
  const plan = getCompiledEraPlan(config, era);
  if (!plan.anyAuditDisallowedRe) return [];

  const hits: EraAuditHit[] = [];
  const anyRe = plan.anyAuditDisallowedRe;
  const auditRules = plan.auditRules;
  const pairs: Iterable<[string, string]> = entries instanceof Map ? entries.entries() : Object.entries(entries);

  for (const [key, value] of pairs) {
    if (!anyRe.test(value)) continue;
    for (let index = 0; index < auditRules.length; index++) {
      const rule = auditRules[index]!;
      let hasCandidateBad = false;
      for (let b = 0; b < rule.disallowed.length; b++) {
        if (value.includes(rule.disallowed[b]!)) {
          hasCandidateBad = true;
          break;
        }
      }
      if (!hasCandidateBad) continue;

      let masked = value;
      for (const exclude of rule.excludes) {
        if (masked.includes(exclude)) masked = masked.replaceAll(exclude, '');
      }
      // 跳过其他更具体规则在本时期合法的目标词（如 mc-1.12.2 下「地狱岩/地狱砖/地狱疣」合法而泛指「地狱」不合法）
      for (const otherTarget of rule.longerOtherTargets) {
        if (masked.includes(otherTarget)) masked = masked.replaceAll(otherTarget, '');
      }
      // 若包含当前规则自身的合法词，先遮蔽再检测残留
      if (rule.expected.length > 0 && masked.includes(rule.expected)) {
        masked = masked.replaceAll(rule.expected, '');
      }
      for (const bad of rule.disallowed) {
        if (masked.includes(bad)) {
          hits.push({ key, ruleId: rule.ruleId, found: bad, expected: rule.expected, value });
        }
      }
    }
  }
  return hits;
}
