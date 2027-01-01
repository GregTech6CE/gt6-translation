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

function replaceRespectingExcludes(
  text: string,
  from: string,
  to: string,
  excludeSubstrings: readonly string[] | undefined,
): string {
  return replaceRespectingExcludesWithTrace(text, from, to, excludeSubstrings).text;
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
  let result = text;
  const protectedTargets: string[] = [];
  for (const rule of config.rules) {
    const target = rule.variants[era];
    const excludes =
      protectedTargets.length > 0 ? [...(rule.excludeSubstrings ?? []), ...protectedTargets] : rule.excludeSubstrings;
    result = replaceRespectingExcludes(result, rule.canonical, target, excludes);
    if (target.length > 0) protectedTargets.push(target);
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
  let result = text;
  const protectedTargets: string[] = [];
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
      result = replaceRespectingExcludes(result, from, target, excludes);
    }
    if (target.length > 0) protectedTargets.push(target);
  }
  return result;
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
 * 自动跳过 `excludeSubstrings` 中的合法例外词。
 */
export function auditEraConsistency(
  entries: Readonly<Record<string, string>>,
  era: EraProfileId,
  config: MojangErasConfig,
  locale?: LocaleCode,
): EraAuditHit[] {
  if (!isEraApplicableToLocale(locale, config)) return [];
  const hits: EraAuditHit[] = [];
  const ruleTargets = config.rules.map((r) => r.variants[era]);
  for (const [key, value] of Object.entries(entries)) {
    for (let index = 0; index < config.rules.length; index++) {
      const rule = config.rules[index]!;
      const expected = rule.variants[era];
      const disallowed = collectDisallowedForms(rule, era);
      if (disallowed.length === 0) continue;

      let masked = value;
      for (const exclude of rule.excludeSubstrings ?? []) {
        if (masked.includes(exclude)) masked = masked.replaceAll(exclude, '');
      }
      // 跳过其他更具体规则在本时期合法的目标词（如 mc-1.12.2 下「地狱岩/地狱砖/地狱疣」合法而泛指「地狱」不合法）
      for (let otherIndex = 0; otherIndex < ruleTargets.length; otherIndex++) {
        if (otherIndex === index) continue;
        const otherTarget = ruleTargets[otherIndex]!;
        if (
          otherTarget.length > 0 &&
          disallowed.some((bad) => otherTarget.length > bad.length && otherTarget.includes(bad))
        ) {
          masked = masked.replaceAll(otherTarget, '');
        }
      }
      // 若包含当前规则自身的合法词，先遮蔽再检测残留
      if (masked.includes(expected)) {
        masked = masked.replaceAll(expected, '');
      }
      for (const bad of disallowed) {
        if (masked.includes(bad)) {
          hits.push({ key, ruleId: rule.id, found: bad, expected, value });
        }
      }
    }
  }
  return hits;
}
