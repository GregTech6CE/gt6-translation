/**
 * 知识库门禁：schema、键、出处、形态变体、未还原转义与中文撞车检查。
 *
 * `kb validate` 与单测都走这里。error 表示知识库不可用，warning 表示需要人工复核。
 * 证据不足不再逐条警告，只在 `stats.evidence` 里统计分布。
 */
import type { ZodType } from 'zod';
import {
  entityRecordSchema,
  glossaryDerivationsSchema,
  glossaryRecordSchema,
  materialDerivationsSchema,
  materialRecordSchema,
} from './schema.ts';
import type {
  EntityRecord,
  GlossaryDerivationsConfig,
  GlossaryRecord,
  LocalizedZh,
  MaterialDerivationsConfig,
  MaterialRecord,
  ValidationIssue,
  ValidationReport,
  ValidationStats,
} from './types.ts';

/** 语言键里不允许出现的分隔符：`<br>` 会把多键挤进一格，空白会让键无法回查。 */
const ILLEGAL_KEY_PATTERN = /<br\s*\/?>|\s/;

/** 物品/材料/方块规范译名禁止用顿号并列（#18）。 */
const FORBIDDEN_ZH_PATTERN = /、/;

/** 禁止把待译占位文本写进 zh.canonical。 */
const PLACEHOLDER_ZH_PATTERN = /未译|建议[:：]|Unicode/i;

/** 全大写专有缩写（如 TNT）允许 `zh.canonical === en.canonical`。 */
const ALLOWED_UPPERCASE_ACRONYM = /^[A-Z0-9][A-Z0-9-]*$/;

/** 未还原的 `\uXXXX` Unicode 转义字面量。 */
const LITERAL_UNICODE_ESCAPE = /\\u[0-9a-fA-F]{4}/;

/** 尾字消重后缀不得含空白、模板花括号或顿号。 */
const ILLEGAL_DEDUP_SUFFIX_PATTERN = /[\s{}、]/;

/** 禁止作为外部首创信源的 GT6 / GT6CE 主仓根地址。 */
const REPO_ROOT_URL_PATTERN = /^https?:\/\/github\.com\/(?:GregTech6\/gregtech6|GregTech6CE\/GregTech6)\/?$/i;

const KEY_NAMESPACES = ['gt6', 'gt6ce', 'gt6w'] as const;

function issue(
  code: string,
  severity: ValidationIssue['severity'],
  message: string,
  subject?: string,
): ValidationIssue {
  return subject === undefined ? { code, severity, message } : { code, severity, message, subject };
}

function hasUnbalancedParens(url: string): boolean {
  let depth = 0;
  for (const ch of url) {
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return true;
    }
  }
  return depth !== 0;
}

function collectLiteralEscapes(value: unknown, path: string, hits: string[]): void {
  if (typeof value === 'string') {
    if (LITERAL_UNICODE_ESCAPE.test(value)) {
      hits.push(`${path}=${value}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectLiteralEscapes(item, `${path}[${index}]`, hits));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      collectLiteralEscapes(entry, path ? `${path}.${key}` : key, hits);
    }
  }
}

function checkSchema<T>(
  records: readonly T[],
  schema: ZodType<unknown>,
  label: string,
  issues: ValidationIssue[],
): void {
  records.forEach((record, index) => {
    const result = schema.safeParse(record);
    if (result.success) return;
    const detail = result.error.issues
      .map((entry) => {
        const path = entry.path.map((segment) => String(segment)).join('.');
        return path ? `${path}: ${entry.message}` : entry.message;
      })
      .join('; ');
    issues.push(issue('schema.invalid', 'error', `${label} 第 ${index + 1} 条不符合 schema：${detail}`));
  });
}

function checkIds(records: readonly { id: string }[], label: string, issues: ValidationIssue[]): void {
  const seen = new Map<string, number>();
  for (const record of records) {
    seen.set(record.id, (seen.get(record.id) ?? 0) + 1);
  }
  for (const [id, count] of seen) {
    if (count > 1) {
      issues.push(issue('id.duplicate', 'error', `${label} 的 id 重复 ${count} 次`, id));
    }
  }
}

interface KeyedRecord {
  id: string;
  keys?: { gt6?: string[]; gt6ce?: string[]; gt6w?: string[] };
}

function checkKeys(
  records: readonly KeyedRecord[],
  label: string,
  issues: ValidationIssue[],
): { total: number; owner: Map<string, string> } {
  const owner = new Map<string, string>();
  let total = 0;
  for (const record of records) {
    for (const namespace of KEY_NAMESPACES) {
      for (const key of record.keys?.[namespace] ?? []) {
        total++;
        if (ILLEGAL_KEY_PATTERN.test(key)) {
          issues.push(
            issue(
              'key.illegal',
              'error',
              `${label} 的 ${namespace} 键含 <br> 或空白：${JSON.stringify(key)}`,
              record.id,
            ),
          );
        }
        const previous = owner.get(key);
        if (previous !== undefined && previous !== record.id) {
          issues.push(
            issue('key.duplicate', 'error', `${label} 的键 ${key} 同时属于 ${previous} 与 ${record.id}`, key),
          );
        } else {
          owner.set(key, record.id);
        }
      }
    }
  }
  return { total, owner };
}

/** 跨表共用键：同一语言键不能同时登记在材料、规则术语、冻结修饰词或占位键中。 */
function checkCrossTableKeys(
  tables: ReadonlyArray<{ label: string; owner: Map<string, string> }>,
  issues: ValidationIssue[],
): void {
  const globalOwner = new Map<string, { label: string; id: string }>();
  for (const table of tables) {
    for (const [key, id] of table.owner) {
      const previous = globalOwner.get(key);
      if (previous !== undefined) {
        issues.push(
          issue(
            'key.duplicate',
            'error',
            `键 ${key} 同时登记为${previous.label} ${previous.id} 与${table.label} ${id}`,
            key,
          ),
        );
      } else {
        globalOwner.set(key, { label: table.label, id });
      }
    }
  }
}

interface CollisionCandidate {
  qualifiedId: string;
  id: string;
  canonicalZh: string;
  allowSameZhReason?: string;
}

function checkAllZhCollisions(
  materials: readonly MaterialRecord[],
  glossary: readonly GlossaryRecord[],
  issues: ValidationIssue[],
): void {
  const all: CollisionCandidate[] = [
    ...materials.map((record) => ({
      qualifiedId: `material:${record.id}`,
      id: record.id,
      canonicalZh: record.zh.canonical,
      allowSameZhReason: record.allowSameZhReason,
    })),
    ...glossary.map((record) => ({
      qualifiedId: `glossary:${record.id}`,
      id: record.id,
      canonicalZh: record.zh.canonical,
      allowSameZhReason: record.allowSameZhReason,
    })),
  ];

  const groups = new Map<string, CollisionCandidate[]>();
  for (const record of all) {
    const list = groups.get(record.canonicalZh) ?? [];
    list.push(record);
    groups.set(record.canonicalZh, list);
  }
  for (const [name, members] of groups) {
    if (members.length < 2) continue;
    for (const record of members) {
      if (record.allowSameZhReason) continue;
      const others = members
        .filter((other) => other.qualifiedId !== record.qualifiedId)
        .map((other) => other.qualifiedId)
        .join('、');
      issues.push(
        issue(
          'zh.collision',
          'error',
          `${record.qualifiedId} 的中文名「${name}」与 ${others} 撞车，且未声明 allowSameZhReason`,
          record.id,
        ),
      );
    }
  }
}

function checkForbiddenZh(
  records: readonly { id: string; zh: LocalizedZh }[],
  label: string,
  issues: ValidationIssue[],
): void {
  for (const record of records) {
    if (FORBIDDEN_ZH_PATTERN.test(record.zh.canonical)) {
      issues.push(
        issue('zh.forbidden-separator', 'error', `${label} 的规范译名含顿号：${record.zh.canonical}`, record.id),
      );
    }
    if (PLACEHOLDER_ZH_PATTERN.test(record.zh.canonical)) {
      issues.push(
        issue(
          'zh.placeholder-meta',
          'error',
          `${label} 的规范译名含占位/元信息文本：${record.zh.canonical}`,
          record.id,
        ),
      );
    }
    for (const [region, name] of Object.entries(record.zh.regionVariants ?? {})) {
      if (FORBIDDEN_ZH_PATTERN.test(name)) {
        issues.push(
          issue('zh.forbidden-separator', 'error', `${label} 的 regionVariants.${region} 含顿号：${name}`, record.id),
        );
      }
    }
    for (const alias of record.zh.aliases ?? []) {
      if (FORBIDDEN_ZH_PATTERN.test(alias)) {
        issues.push(issue('zh.forbidden-separator', 'warning', `${label} 的别名含顿号：${alias}`, record.id));
      }
    }
  }
}

/** `zh.legacy` 里不该再出现与现行规范名相同的文本。 */
function checkLegacyTerms(
  records: readonly { id: string; zh: LocalizedZh }[],
  label: string,
  issues: ValidationIssue[],
): void {
  for (const record of records) {
    for (const entry of record.zh.legacy ?? []) {
      if (entry.text !== record.zh.canonical) continue;
      issues.push(
        issue(
          'zh.legacy-matches-canonical',
          'warning',
          `${label} 的 zh.legacy 仍保留与规范译名相同的「${entry.text}」`,
          record.id,
        ),
      );
    }
  }
}

function checkMaterials(materials: readonly MaterialRecord[], issues: ValidationIssue[]): void {
  const numericIds = new Map<number, string>();
  const englishNames = new Map<string, string[]>();
  const materialIds = new Set(materials.map((record) => record.id));

  for (const record of materials) {
    const escapeHits: string[] = [];
    collectLiteralEscapes(record, '', escapeHits);
    for (const hit of escapeHits) {
      issues.push(issue('unicode.literal-escape', 'error', `记录含未还原 Unicode 转义字面量：${hit}`, record.id));
    }

    for (const url of record.origin.urls ?? []) {
      if (/MT\.java/i.test(url) || REPO_ROOT_URL_PATTERN.test(url)) {
        issues.push(
          issue(
            'origin.mt-ref',
            'error',
            `origin.urls 不得引用 MT.java 或主仓根地址（反循环出处），请移到 targets.mtRef：${url}`,
            record.id,
          ),
        );
      }
      if (hasUnbalancedParens(url)) {
        issues.push(issue('url.unbalanced-parens', 'error', `origin.urls 存在残缺括号链接：${url}`, record.id));
      }
    }
    if (record.targets.mtRef && hasUnbalancedParens(record.targets.mtRef)) {
      issues.push(
        issue('url.unbalanced-parens', 'error', `targets.mtRef 存在残缺括号链接：${record.targets.mtRef}`, record.id),
      );
    }

    if (
      record.origin.evidence === 'verified' &&
      (record.origin.urls ?? []).length === 0 &&
      record.origin.kind !== 'gt6'
    ) {
      issues.push(
        issue(
          'origin.verified-no-url',
          'warning',
          `${record.origin.kind} 条目标为 verified 但没有外部信源链接`,
          record.id,
        ),
      );
    }
    if (record.zh.canonical === record.en.canonical && !ALLOWED_UPPERCASE_ACRONYM.test(record.zh.canonical)) {
      issues.push(issue('zh.untranslated', 'warning', `中文名仍是英文：${record.zh.canonical}`, record.id));
    }
    if (record.composition && /^(?:未知|unknown)(?:$|[\s（(])/i.test(record.composition.formula.trim())) {
      issues.push(
        issue(
          'composition.unknown',
          'error',
          `composition.formula 不得写未知/unknown，请省略 composition 字段：${record.composition.formula}`,
          record.id,
        ),
      );
    }
    if (record.notes && /(?:also_in|也见于)\s*[:：]/i.test(record.notes)) {
      issues.push(
        issue('notes.also-in', 'warning', 'notes 中仍含「也见于/also_in」，请归入 origin.alsoIn 字段', record.id),
      );
    }
    if (record.targets.numericId !== undefined) {
      const previous = numericIds.get(record.targets.numericId);
      if (previous !== undefined) {
        issues.push(
          issue(
            'numeric-id.duplicate',
            'error',
            `数值 ID ${record.targets.numericId} 同时属于 ${previous} 与 ${record.id}`,
            record.id,
          ),
        );
      } else {
        numericIds.set(record.targets.numericId, record.id);
      }
    }

    if (record.variantOf !== undefined) {
      if (record.variantOf === record.id) {
        issues.push(issue('material.self-variant', 'error', `variantOf 不能指向自身：${record.id}`, record.id));
      } else if (!materialIds.has(record.variantOf)) {
        issues.push(
          issue('material.dangling-variant', 'error', `variantOf 指向不存在的材料 id：${record.variantOf}`, record.id),
        );
      }
    }

    const english = englishNames.get(record.en.canonical) ?? [];
    english.push(record.id);
    englishNames.set(record.en.canonical, english);

    const ceKeys = (record.keys.gt6ce ?? []).length;
    if (record.targets.gt6ce === 'active' && ceKeys === 0 && !record.variantOf) {
      issues.push(issue('parity.missing-ce-key', 'warning', 'targets.gt6ce 为 active 但没有 gt6ce 键', record.id));
    }
    if (record.targets.gt6ce === 'removed' && ceKeys > 0) {
      issues.push(issue('parity.removed-with-key', 'error', 'targets.gt6ce 为 removed 但仍登记 gt6ce 键', record.id));
    }
    if (record.targets.gt6ce === 'legacy-only' && ceKeys > 0) {
      issues.push(
        issue('parity.legacy-with-key', 'error', 'targets.gt6ce 为 legacy-only 但仍登记 gt6ce 键', record.id),
      );
    }
  }
  for (const [name, ids] of englishNames) {
    if (ids.length > 1) {
      issues.push(issue('en.duplicate', 'warning', `英文名 ${name} 出现在多条记录：${ids.join('、')}`));
    }
  }
}

function checkGlossary(glossary: readonly GlossaryRecord[], issues: ValidationIssue[]): void {
  for (let index = 0; index < glossary.length; index++) {
    const record = glossary[index]!;
    if (index > 0) {
      const previous = glossary[index - 1]!;
      if (previous.id > record.id) {
        issues.push(
          issue(
            'id.unsorted',
            'error',
            `glossary.jsonl 未按 ASCII 字典序排列：${record.id} 位于 ${previous.id} 之后`,
            record.id,
          ),
        );
      }
    }

    const escapeHits: string[] = [];
    collectLiteralEscapes(record, '', escapeHits);
    for (const hit of escapeHits) {
      issues.push(issue('unicode.literal-escape', 'error', `术语记录含未还原 Unicode 转义字面量：${hit}`, record.id));
    }

    if (record.opRef && hasUnbalancedParens(record.opRef)) {
      issues.push(issue('url.unbalanced-parens', 'error', `opRef 存在残缺括号链接：${record.opRef}`, record.id));
    }

    if (record.zh.canonical === record.en.canonical && !ALLOWED_UPPERCASE_ACRONYM.test(record.zh.canonical)) {
      issues.push(issue('zh.untranslated', 'warning', `术语中文名仍是英文：${record.zh.canonical}`, record.id));
    }

    if (record.pattern) {
      if (FORBIDDEN_ZH_PATTERN.test(record.pattern.zh)) {
        issues.push(
          issue('zh.forbidden-separator', 'error', `术语模板 pattern.zh 含顿号：${record.pattern.zh}`, record.id),
        );
      }
      if (PLACEHOLDER_ZH_PATTERN.test(record.pattern.zh)) {
        issues.push(
          issue(
            'zh.placeholder-meta',
            'error',
            `术语模板 pattern.zh 含占位/元信息文本：${record.pattern.zh}`,
            record.id,
          ),
        );
      }
    }

    for (const suffix of record.dedupSuffix ?? []) {
      if (suffix.trim() === '' || ILLEGAL_DEDUP_SUFFIX_PATTERN.test(suffix)) {
        issues.push(
          issue(
            'glossary.invalid-dedup-suffix',
            'error',
            `dedupSuffix 含空白、花括号或顿号：${JSON.stringify(suffix)}`,
            record.id,
          ),
        );
      }
    }
  }
}

function checkGlossaryDerivations(
  config: GlossaryDerivationsConfig | undefined,
  glossaryIds: ReadonlySet<string>,
  issues: ValidationIssue[],
): Map<string, string> {
  const owner = new Map<string, string>();
  if (config === undefined) return owner;

  const escapeHits: string[] = [];
  collectLiteralEscapes(config, '', escapeHits);
  for (const hit of escapeHits) {
    issues.push(
      issue('unicode.literal-escape', 'error', `glossary-derivations.json 含未还原 Unicode 转义字面量：${hit}`),
    );
  }

  const registerKey = (key: string, label: string): void => {
    if (ILLEGAL_KEY_PATTERN.test(key)) {
      issues.push(issue('key.illegal', 'error', `glossary-derivations 键含 <br> 或空白：${JSON.stringify(key)}`, key));
    }
    const previous = owner.get(key);
    if (previous !== undefined) {
      issues.push(
        issue(
          'glossary-derivation.duplicate-key',
          'error',
          `glossary-derivations 键 ${key} 同时登记在 ${previous} 与 ${label}`,
          key,
        ),
      );
    } else {
      owner.set(key, label);
    }
  };

  for (const entry of config.excludedPrefixes) {
    registerKey(entry.key, `excludedPrefixes:${entry.category}`);
    if (entry.opRef && hasUnbalancedParens(entry.opRef)) {
      issues.push(
        issue('url.unbalanced-parens', 'error', `excludedPrefixes opRef 存在残缺括号链接：${entry.opRef}`, entry.key),
      );
    }
  }

  for (const entry of config.multiArgTemplates) {
    registerKey(entry.key, 'multiArgTemplates');
    if (FORBIDDEN_ZH_PATTERN.test(entry.zh)) {
      issues.push(issue('zh.forbidden-separator', 'error', `multiArgTemplates 中文模板含顿号：${entry.zh}`, entry.key));
    }
    if (PLACEHOLDER_ZH_PATTERN.test(entry.zh)) {
      issues.push(
        issue('zh.placeholder-meta', 'error', `multiArgTemplates 中文模板含占位/元信息文本：${entry.zh}`, entry.key),
      );
    }
  }

  for (const entry of config.domainTemplates ?? []) {
    registerKey(entry.key, `domainTemplates:${entry.domain}`);
    if (!glossaryIds.has(entry.baseId)) {
      issues.push(
        issue(
          'glossary-derivation.dangling-base-id',
          'error',
          `domainTemplates 的 baseId 引用了不存在的术语 id：${entry.baseId}`,
          entry.key,
        ),
      );
    }
    if (FORBIDDEN_ZH_PATTERN.test(entry.zh)) {
      issues.push(issue('zh.forbidden-separator', 'error', `domainTemplates 中文模板含顿号：${entry.zh}`, entry.key));
    }
    if (PLACEHOLDER_ZH_PATTERN.test(entry.zh)) {
      issues.push(
        issue('zh.placeholder-meta', 'error', `domainTemplates 中文模板含占位/元信息文本：${entry.zh}`, entry.key),
      );
    }
  }

  config.excludedTemplates.forEach((group, idx) => {
    for (const key of group.keys) {
      registerKey(key, `excludedTemplates[${idx}]`);
    }
  });

  config.excludedTagParts.forEach((group, idx) => {
    for (const key of group.keys) {
      registerKey(key, `excludedTagParts[${idx}]`);
    }
  });

  return owner;
}

function checkSeeAlsoReferences(
  materials: readonly MaterialRecord[],
  glossary: readonly GlossaryRecord[],
  issues: ValidationIssue[],
): void {
  const allIds = new Set<string>([...materials.map((record) => record.id), ...glossary.map((record) => record.id)]);
  for (const [label, list] of [
    ['materials', materials],
    ['glossary', glossary],
  ] as const) {
    for (const record of list) {
      for (const target of record.seeAlso ?? []) {
        if (allIds.has(target)) continue;
        issues.push(
          issue('kb.dangling-see-also', 'error', `${label} 的 seeAlso 引用了不存在的 id：${target}`, record.id),
        );
      }
    }
  }
}

function checkDerivations(
  derivations: MaterialDerivationsConfig,
  issues: ValidationIssue[],
): { placeholderOwner: Map<string, string>; deferredModifierOwner: Map<string, string> } {
  const familyIds = new Set<string>();
  for (const family of derivations.families) {
    if (familyIds.has(family.id)) {
      issues.push(issue('derivation.duplicate-family', 'error', `派生族 id 重复：${family.id}`, family.id));
    }
    familyIds.add(family.id);
    for (const pattern of family.keyPatterns) {
      try {
        new RegExp(pattern, family.flags ?? '');
      } catch (error) {
        issues.push(
          issue(
            'derivation.bad-regex',
            'error',
            `派生族正则无法编译（${family.id}）：${(error as Error).message}`,
            family.id,
          ),
        );
      }
    }
  }
  const placeholderOwner = new Map<string, string>();
  for (const placeholder of derivations.internalPlaceholders) {
    for (const key of placeholder.keys) {
      if (placeholderOwner.has(key)) {
        issues.push(issue('derivation.duplicate-placeholder', 'error', `内部占位键重复：${key}`, key));
      }
      placeholderOwner.set(key, 'internalPlaceholder');
    }
  }

  const deferredModifierIds = new Set<string>();
  const deferredModifierOwner = new Map<string, string>();
  for (const modifier of derivations.deferredModifiers ?? []) {
    if (deferredModifierIds.has(modifier.id)) {
      issues.push(issue('derivation.duplicate-modifier', 'error', `冻结修饰词 id 重复：${modifier.id}`, modifier.id));
    }
    deferredModifierIds.add(modifier.id);
    for (const key of modifier.keys) {
      if (deferredModifierOwner.has(key)) {
        issues.push(issue('derivation.duplicate-modifier-key', 'error', `冻结修饰词键重复：${key}`, key));
      }
      deferredModifierOwner.set(key, modifier.id);
    }
  }
  return { placeholderOwner, deferredModifierOwner };
}

function sortIssues(issues: ValidationIssue[]): ValidationIssue[] {
  const order = { error: 0, warning: 1 } as const;
  return [...issues].sort((left, right) => {
    if (order[left.severity] !== order[right.severity]) return order[left.severity] - order[right.severity];
    if (left.code !== right.code) return left.code.localeCompare(right.code);
    return (left.subject ?? '').localeCompare(right.subject ?? '');
  });
}

/**
 * 校验材料与规则术语知识库。
 *
 * 强制拦截：schema 非法、id/键重复（含跨材料/术语/派生/排除四表冲突）、glossary.jsonl 非 ASCII 序、
 * 键含 `<br>` 或空白、`origin.urls` 引用 MT.java 或主仓根地址、残缺括号链接、未还原 Unicode 转义字面量、
 * 未登记的中文撞车、规范译名或模板含顿号/占位元信息、非法 `dedupSuffix`、悬空 `variantOf` / `seeAlso`、派生族正则不可编译。
 */
export function validateKnowledgeBase(
  materials: readonly MaterialRecord[],
  derivations: MaterialDerivationsConfig,
  glossary: readonly GlossaryRecord[] = [],
  glossaryDerivations?: GlossaryDerivationsConfig,
  entities: readonly EntityRecord[] = [],
): ValidationReport {
  const issues: ValidationIssue[] = [];
  checkSchema(materials, materialRecordSchema, 'materials', issues);
  checkSchema(glossary, glossaryRecordSchema, 'glossary', issues);
  checkSchema(entities, entityRecordSchema, 'entities', issues);
  checkSchema([derivations], materialDerivationsSchema, 'derivations', issues);
  if (glossaryDerivations !== undefined) {
    checkSchema([glossaryDerivations], glossaryDerivationsSchema, 'glossary-derivations', issues);
  }
  checkIds(materials, 'materials', issues);
  checkIds(glossary, 'glossary', issues);
  checkIds(entities, 'entities', issues);
  const materialKeys = checkKeys(materials, 'materials', issues);
  const glossaryKeys = checkKeys(glossary, 'glossary', issues);
  const entityKeys = checkKeys(entities, 'entities', issues);
  const { placeholderOwner, deferredModifierOwner } = checkDerivations(derivations, issues);
  const glossaryIds = new Set(glossary.map((record) => record.id));
  const glossaryDerivationOwner = checkGlossaryDerivations(glossaryDerivations, glossaryIds, issues);
  checkCrossTableKeys(
    [
      { label: '材料', owner: materialKeys.owner },
      { label: '术语', owner: glossaryKeys.owner },
      { label: '实体', owner: entityKeys.owner },
      { label: '冻结修饰词', owner: deferredModifierOwner },
      { label: '内部占位键', owner: placeholderOwner },
      { label: '术语排除/多参配置', owner: glossaryDerivationOwner },
    ],
    issues,
  );
  checkAllZhCollisions(materials, glossary, issues);
  checkForbiddenZh(materials, 'materials', issues);
  checkForbiddenZh(glossary, 'glossary', issues);
  checkLegacyTerms(materials, 'materials', issues);
  checkLegacyTerms(glossary, 'glossary', issues);
  checkLegacyTerms(entities, 'entities', issues);
  checkMaterials(materials, issues);
  checkGlossary(glossary, issues);
  checkSeeAlsoReferences(materials, glossary, issues);

  // entities.jsonl 同样要求严格 ASCII id 序
  for (let index = 1; index < entities.length; index++) {
    const prev = entities[index - 1]!.id;
    const curr = entities[index]!.id;
    if (prev > curr) {
      issues.push(
        issue('entities.unsorted', 'error', `entities.jsonl 未按 id 严格 ASCII 序排列：${prev} > ${curr}`, curr),
      );
    }
  }

  const evidence = { verified: 0, inferred: 0, unknown: 0 };
  for (const record of materials) evidence[record.origin.evidence] += 1;

  const stats: ValidationStats = {
    materials: materials.length,
    glossary: glossary.length,
    ...(entities.length > 0 ? { entities: entities.length } : {}),
    families: derivations.families.length,
    internalPlaceholders: derivations.internalPlaceholders.reduce((total, entry) => total + entry.keys.length, 0),
    deferredModifiers: (derivations.deferredModifiers ?? []).reduce((total, entry) => total + entry.keys.length, 0),
    materialKeys: materialKeys.total,
    glossaryKeys: glossaryKeys.total,
    ...(entityKeys.total > 0 ? { entityKeys: entityKeys.total } : {}),
    glossaryExcludedKeys: glossaryDerivationOwner.size,
    evidence,
  };
  const sorted = sortIssues(issues);
  const errors = sorted.filter((entry) => entry.severity === 'error');
  const warnings = sorted.filter((entry) => entry.severity === 'warning');
  return { ok: errors.length === 0, errors, warnings, stats };
}
