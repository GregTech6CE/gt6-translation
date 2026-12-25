/**
 * 材料域与规则术语域联合对账：
 * - 材料域把目标键集合 100% 分类为 coveredByMaterials / coveredByGlossary /
 *   coveredByDeferredModifiers / internalPlaceholders / derivedByFamily；
 * - 规则术语域把目标键集合 100% 分类为 coveredByGlossary / excludedPrefixes /
 *   multiArgTemplates / excludedTemplates / excludedTagParts。
 *
 * `kb reconcile` 用它们证明单一事实源 == 语料全集，并且没有键被重复登记。
 */
import type {
  ExcludedPrefixCategory,
  GlossaryDerivationsConfig,
  GlossaryReconcileReport,
  GlossaryRecord,
  MaterialDerivationsConfig,
  MaterialRecord,
  ReconcileReport,
} from './types.ts';

const KEY_NAMESPACES = ['gt6', 'gt6ce', 'gt6w'] as const;

/** 匹配 Java `String.format` 字符串占位符（含 `%s` 与 `%1$s` / `%2$s`）。 */
const PARAMETERIZED_STRING_PLACEHOLDER = /%(?:\d+\$)?s/;

/** GT6 原版术语域精确纳管 UI 键（#11 物品管道阻力值）。 */
export const GT6_GLOSSARY_EXACT_KEYS: readonly string[] = ['gt.lang.pipe.stats.stepsize'];

/** GT6CE 术语域精确纳管 UI 键（#11 物品管道阻力值）。 */
export const GT6CE_GLOSSARY_EXACT_KEYS: readonly string[] = ['tooltip.gt6ce.pipe.stepsize'];

/** 从 GT6 legacy 语言键集合中抽取术语域对账目标键（`oredict.prefix.*` + `#11` 精确键）。 */
export function extractGt6GlossaryTargetKeys(rawKeys: Iterable<string>): string[] {
  const exact = new Set(GT6_GLOSSARY_EXACT_KEYS);
  const result: string[] = [];
  for (const rawKey of rawKeys) {
    const key = rawKey.replace(/^S:/, '');
    if (key.startsWith('oredict.prefix.') || exact.has(key)) {
      result.push(key);
    }
  }
  return result;
}

/**
 * 从 GT6CE `en_us.json` 键值映射中抽取术语域对账目标键：
 * `oredict.prefix.*`、含 `%s`/`%N$s` 的 `item.gt6ce.*`/`block.gt6ce.*` 模板、
 * `gt6ce.tag.part.*`、`gt6ce.tag.form.*` 与 `#11` 精确键。
 */
export function extractGt6ceGlossaryTargetKeys(entries: Readonly<Record<string, string>>): string[] {
  const exact = new Set(GT6CE_GLOSSARY_EXACT_KEYS);
  const result: string[] = [];
  for (const [key, value] of Object.entries(entries)) {
    if (
      key.startsWith('oredict.prefix.') ||
      key.startsWith('gt6ce.tag.part.') ||
      key.startsWith('gt6ce.tag.form.') ||
      exact.has(key) ||
      ((key.startsWith('item.gt6ce.') || key.startsWith('block.gt6ce.')) &&
        PARAMETERIZED_STRING_PLACEHOLDER.test(value))
    ) {
      result.push(key);
    }
  }
  return result;
}

interface CompiledFamily {
  id: string;
  regexes: RegExp[];
}

function compileFamilies(derivations: MaterialDerivationsConfig): CompiledFamily[] {
  return derivations.families.map((family) => ({
    id: family.id,
    regexes: family.keyPatterns.map((pattern) => new RegExp(pattern, family.flags ?? '')),
  }));
}

function placeholderOwners(derivations: MaterialDerivationsConfig): Map<string, string[]> {
  const index = new Map<string, string[]>();
  derivations.internalPlaceholders.forEach((entry, idx) => {
    const owner = `placeholder:${idx}`;
    for (const key of entry.keys) {
      const owners = index.get(key) ?? [];
      if (!owners.includes(owner)) owners.push(owner);
      index.set(key, owners);
    }
  });
  return index;
}

function deferredModifierOwners(derivations: MaterialDerivationsConfig): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const entry of derivations.deferredModifiers ?? []) {
    const owner = `deferred-modifier:${entry.id}`;
    for (const key of entry.keys) {
      const owners = index.get(key) ?? [];
      if (!owners.includes(owner)) owners.push(owner);
      index.set(key, owners);
    }
  }
  return index;
}

/**
 * 收集记录声明的全部键，并记录每个键被哪些记录声明。
 *
 * 同一条记录把同一个键写进多个命名空间只算一次归属，不算重复。
 */
export function collectKeyOwners(
  records: readonly (MaterialRecord | GlossaryRecord)[],
  prefix: 'material' | 'glossary',
): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const record of records) {
    const owner = `${prefix}:${record.id}`;
    for (const namespace of KEY_NAMESPACES) {
      for (const key of record.keys?.[namespace] ?? []) {
        const owners = index.get(key) ?? [];
        if (!owners.includes(owner)) owners.push(owner);
        index.set(key, owners);
      }
    }
  }
  return index;
}

/**
 * 材料域对账。
 *
 * 分类顺序：materials → glossary → deferredModifiers → internalPlaceholders → families；
 * 五者都不命中即 unaccounted。
 */
export function reconcileMaterialKeys(
  materials: readonly MaterialRecord[],
  derivations: MaterialDerivationsConfig,
  targetKeys: readonly string[],
  targetName: string,
  glossary: readonly GlossaryRecord[] = [],
): ReconcileReport {
  const materialOwners = collectKeyOwners(materials, 'material');
  const glossaryOwners = collectKeyOwners(glossary, 'glossary');
  const modifierOwners = deferredModifierOwners(derivations);
  const placeholders = placeholderOwners(derivations);
  const families = compileFamilies(derivations);

  const unaccounted: string[] = [];
  const derivedByFamily: Record<string, number> = {};
  const seen = new Set<string>();
  let coveredByMaterials = 0;
  let coveredByGlossary = 0;
  let coveredByDeferredModifiers = 0;
  let internalPlaceholders = 0;

  for (const key of targetKeys) {
    if (seen.has(key)) continue;
    seen.add(key);
    if (materialOwners.has(key)) {
      coveredByMaterials += 1;
      continue;
    }
    if (glossaryOwners.has(key)) {
      coveredByGlossary += 1;
      continue;
    }
    if (modifierOwners.has(key)) {
      coveredByDeferredModifiers += 1;
      continue;
    }
    if (placeholders.has(key)) {
      internalPlaceholders += 1;
      continue;
    }
    const family = families.find((entry) => entry.regexes.some((regex) => regex.test(key)));
    if (family !== undefined) {
      derivedByFamily[family.id] = (derivedByFamily[family.id] ?? 0) + 1;
      continue;
    }
    unaccounted.push(key);
  }

  const combinedOwners = new Map<string, string[]>();
  for (const [key, owners] of [...materialOwners, ...glossaryOwners, ...modifierOwners, ...placeholders]) {
    const merged = combinedOwners.get(key) ?? [];
    for (const owner of owners) {
      if (!merged.includes(owner)) merged.push(owner);
    }
    combinedOwners.set(key, merged);
  }
  const duplicatedKeys = [...combinedOwners.entries()]
    .filter(([key, owners]) => owners.length > 1 && seen.has(key))
    .map(([key]) => key)
    .sort();
  const derived = Object.values(derivedByFamily).reduce((total, count) => total + count, 0);

  return {
    targetName,
    total: seen.size,
    coveredByMaterials,
    coveredByGlossary,
    coveredByDeferredModifiers,
    derivedByFamily,
    internalPlaceholders,
    unaccounted,
    duplicatedKeys,
    counts: {
      total: seen.size,
      coveredByMaterials,
      coveredByGlossary,
      coveredByDeferredModifiers,
      derived,
      internalPlaceholders,
      unaccounted: unaccounted.length,
      duplicatedKeys: duplicatedKeys.length,
    },
  };
}

function addOwner(index: Map<string, string[]>, key: string, owner: string): void {
  const owners = index.get(key) ?? [];
  if (!owners.includes(owner)) owners.push(owner);
  index.set(key, owners);
}

/**
 * 规则术语域对账。
 *
 * 分类顺序：glossary → excludedPrefixes → multiArgTemplates → domainTemplates → excludedTemplates → excludedTagParts；
 * 六者都不命中即 unaccounted；同一目标键落入多个归属即 duplicatedKeys。
 */
export function reconcileGlossaryKeys(
  glossary: readonly GlossaryRecord[],
  glossaryDerivations: GlossaryDerivationsConfig,
  targetKeys: readonly string[],
  targetName: string,
): GlossaryReconcileReport {
  const glossaryOwners = collectKeyOwners(glossary, 'glossary');

  const excludedPrefixCategories = new Map<string, ExcludedPrefixCategory>();
  const excludedPrefixOwners = new Map<string, string[]>();
  glossaryDerivations.excludedPrefixes.forEach((entry, idx) => {
    if (!excludedPrefixCategories.has(entry.key)) {
      excludedPrefixCategories.set(entry.key, entry.category);
    }
    addOwner(excludedPrefixOwners, entry.key, `excluded-prefix:${entry.category}:${idx}`);
  });

  const multiArgOwners = new Map<string, string[]>();
  glossaryDerivations.multiArgTemplates.forEach((entry, idx) => {
    addOwner(multiArgOwners, entry.key, `multi-arg-template:${idx}`);
  });

  const domainTemplateOwners = new Map<string, string[]>();
  (glossaryDerivations.domainTemplates ?? []).forEach((entry, idx) => {
    addOwner(domainTemplateOwners, entry.key, `domain-template:${entry.domain}:${idx}`);
  });

  const excludedTemplateOwners = new Map<string, string[]>();
  glossaryDerivations.excludedTemplates.forEach((group, idx) => {
    for (const key of group.keys) {
      addOwner(excludedTemplateOwners, key, `excluded-template:${idx}`);
    }
  });

  const excludedTagPartOwners = new Map<string, string[]>();
  glossaryDerivations.excludedTagParts.forEach((group, idx) => {
    for (const key of group.keys) {
      addOwner(excludedTagPartOwners, key, `excluded-tag-part:${idx}`);
    }
  });

  const unaccounted: string[] = [];
  const excludedPrefixesByCategory: Record<ExcludedPrefixCategory, number> = {
    'op-unused': 0,
    'orphan-legacy': 0,
    'external-compat': 0,
  };
  const seen = new Set<string>();
  let coveredByGlossary = 0;
  let multiArgTemplates = 0;
  let domainTemplates = 0;
  let excludedTemplates = 0;
  let excludedTagParts = 0;

  for (const key of targetKeys) {
    if (seen.has(key)) continue;
    seen.add(key);
    if (glossaryOwners.has(key)) {
      coveredByGlossary += 1;
      continue;
    }
    const prefixCategory = excludedPrefixCategories.get(key);
    if (prefixCategory !== undefined) {
      excludedPrefixesByCategory[prefixCategory] += 1;
      continue;
    }
    if (multiArgOwners.has(key)) {
      multiArgTemplates += 1;
      continue;
    }
    if (domainTemplateOwners.has(key)) {
      domainTemplates += 1;
      continue;
    }
    if (excludedTemplateOwners.has(key)) {
      excludedTemplates += 1;
      continue;
    }
    if (excludedTagPartOwners.has(key)) {
      excludedTagParts += 1;
      continue;
    }
    unaccounted.push(key);
  }

  const combinedOwners = new Map<string, string[]>();
  for (const [key, owners] of [
    ...glossaryOwners,
    ...excludedPrefixOwners,
    ...multiArgOwners,
    ...domainTemplateOwners,
    ...excludedTemplateOwners,
    ...excludedTagPartOwners,
  ]) {
    for (const owner of owners) {
      addOwner(combinedOwners, key, owner);
    }
  }
  const duplicatedKeys = [...combinedOwners.entries()]
    .filter(([key, owners]) => owners.length > 1 && seen.has(key))
    .map(([key]) => key)
    .sort();
  const excludedPrefixes =
    excludedPrefixesByCategory['op-unused'] +
    excludedPrefixesByCategory['orphan-legacy'] +
    excludedPrefixesByCategory['external-compat'];

  return {
    targetName,
    total: seen.size,
    coveredByGlossary,
    excludedPrefixesByCategory,
    multiArgTemplates,
    domainTemplates,
    excludedTemplates,
    excludedTagParts,
    unaccounted,
    duplicatedKeys,
    counts: {
      total: seen.size,
      coveredByGlossary,
      excludedPrefixes,
      multiArgTemplates,
      domainTemplates,
      excludedTemplates,
      excludedTagParts,
      unaccounted: unaccounted.length,
      duplicatedKeys: duplicatedKeys.length,
    },
  };
}
