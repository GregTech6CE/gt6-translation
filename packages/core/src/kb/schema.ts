/**
 * 知识库的唯一运行时 schema 契约（zod）。
 *
 * 与 `./types.ts` 共同构成知识库结构的单一定义源；文件末尾的编译期断言会在
 * zod 推断类型与手写类型发生漂移时让 `tsc --noEmit` 直接失败。
 */
import { z } from 'zod';
import type {
  CeParityStatus,
  DeferredModifier,
  DerivationFamily,
  EntityDomain,
  EntityRecord,
  EraProfileId,
  EvidenceLevel,
  ExcludedPrefixCategory,
  ExcludedPrefixEntry,
  GlossaryAdmission,
  GlossaryDerivationsConfig,
  GlossaryDomain,
  GlossaryDomainTemplate,
  GlossaryKeyExclusionGroup,
  GlossaryMultiArgTemplate,
  GlossaryPattern,
  GlossaryRecord,
  LegacyTermStatus,
  MaterialAdmission,
  MaterialCategory,
  MaterialDerivationsConfig,
  MaterialRecord,
  MaterialState,
  MaterialSymbol,
  MaterialTrait,
  MojangEraProfileMeta,
  MojangEraRule,
  MojangErasConfig,
  OriginKind,
  TemplateMaterialDomain,
} from './types.ts';

/** 语言键：完整键名，不含 `<br>`、空白或其他分隔符。 */
const keySchema = z
  .string()
  .min(1)
  .regex(/^[A-Za-z0-9_.-]+$/, '语言键只能包含字母、数字、下划线、点和连字符，不得含 <br> 或空白');

function uniqueArray<T extends z.ZodTypeAny>(item: T, message = '数组元素不能重复') {
  return z.array(item).refine((items) => new Set(items).size === items.length, { message });
}

const keyListSchema = uniqueArray(keySchema, '语言键重复');

const stringListSchema = uniqueArray(z.string().min(1), '列表元素重复');

const httpUrlSchema = z
  .string()
  .min(1)
  .regex(/^https?:\/\//, '链接必须以 http(s):// 开头');

const kebabSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'id 必须是 kebab-case');

export const materialAdmissionSchema = z.enum([
  'rule:consensus',
  'rule:consensus-alias',
  'rule:wood-trim',
  'rule:dye-mojang',
  'rule:orthographic-merge',
  'manual:#61',
  'manual:#62',
  'manual:#63',
  'manual:#64',
]);

export const materialStateSchema = z.enum(['solid', 'liquid', 'gas', 'plasma', 'unknown']);

export const materialCategorySchema = z.enum([
  'element',
  'compound',
  'alloy',
  'mineral',
  'gem',
  'rock',
  'wood',
  'fluid',
  'food',
  'dye',
  'isotope',
  'particle',
  'other',
]);

export const materialTraitSchema = z.enum([
  'metal',
  'ore',
  'dust-based',
  'chemical-acid',
  'magical',
  'radioactive',
  'celestial',
  'vanilla-derived',
  'biome-wood',
]);

export const originKindSchema = z.enum(['real-world', 'minecraft', 'mod', 'fiction', 'gt6', 'unknown']);

export const evidenceLevelSchema = z.enum(['verified', 'inferred', 'unknown']);

export const ceParityStatusSchema = z.enum(['active', 'removed', 'renamed', 'legacy-only']);

export const glossaryAdmissionSchema = z.enum([
  'rule:consensus',
  'rule:modifier-consensus',
  'rule:prefix-consensus',
  'manual:#63',
  'manual:#66',
  'manual:#67',
  'manual:#68',
]);

export const glossaryDomainSchema = z.enum(['prefix', 'affix', 'tier', 'mechanic', 'ui', 'unit']);

export const excludedPrefixCategorySchema = z.enum(['op-unused', 'orphan-legacy', 'external-compat']);

export const templateMaterialDomainSchema = z.enum(['wood', 'stone', 'native', 'polymer', 'fuel']);

export const legacyTermStatusSchema = z.enum(['legacy', 'rejected', 'proposed']);

export const legacyTermSchema = z
  .object({
    text: z.string().min(1),
    source: z.string().min(1),
    status: legacyTermStatusSchema,
    note: z.string().min(1).optional(),
  })
  .strict();

const localizedEnShape = {
  canonical: z.string().min(1),
  aliases: stringListSchema.optional(),
};

const localizedZhShape = {
  canonical: z.string().min(1),
  aliases: stringListSchema.optional(),
  legacy: z.array(legacyTermSchema).optional(),
  regionVariants: z.record(z.string(), z.string().min(1)).optional(),
};

export const localizedLocaleTermSchema = z
  .object({
    canonical: z.string().min(1),
    aliases: stringListSchema.optional(),
    legacy: z.array(legacyTermSchema).optional(),
    pattern: z.string().min(1).optional(),
    dedupSuffix: stringListSchema.min(1).optional(),
  })
  .strict();

const localeTermsMapSchema = z.record(z.string().min(1), localizedLocaleTermSchema);
const localeStringMapSchema = z.record(z.string().min(1), z.string().min(1));

export const materialSymbolSchema = z
  .object({
    gt6: z.string().min(1).optional(),
    gt6ce: z.string().min(1).optional(),
  })
  .strict()
  .refine((value) => value.gt6 !== undefined || value.gt6ce !== undefined, {
    message: 'symbol 至少需要包含 gt6 或 gt6ce 之一',
  });

const materialCompositionSchema = z
  .object({
    formula: z.string().min(1),
    source: z.string().min(1),
    gt6: z.string().min(1).optional(),
    note: z.string().min(1).optional(),
  })
  .strict();

const materialKeysSchema = z
  .object({
    gt6: keyListSchema.optional(),
    gt6ce: keyListSchema.optional(),
    gt6w: keyListSchema.optional(),
  })
  .strict();

export const materialRecordSchema = z
  .object({
    id: kebabSchema,
    admission: materialAdmissionSchema,
    keys: materialKeysSchema,
    en: z
      .object({
        ...localizedEnShape,
        latin: z.string().min(1).optional(),
        common: z.string().min(1).optional(),
      })
      .strict(),
    zh: z.object(localizedZhShape).strict(),
    locales: localeTermsMapSchema.optional(),
    symbol: materialSymbolSchema.optional(),
    category: materialCategorySchema,
    states: uniqueArray(materialStateSchema, 'states 不能重复').min(1),
    composition: materialCompositionSchema.optional(),
    traits: uniqueArray(materialTraitSchema, 'traits 不能重复').optional(),
    origin: z
      .object({
        kind: originKindSchema,
        source: z.string().min(1),
        alsoIn: stringListSchema.optional(),
        evidence: evidenceLevelSchema,
        urls: uniqueArray(httpUrlSchema, 'urls 不能重复').optional(),
      })
      .strict(),
    targets: z
      .object({
        numericId: z.number().int().min(0).optional(),
        modTag: z.string().min(1).optional(),
        mtRef: httpUrlSchema.optional(),
        gt6ce: ceParityStatusSchema,
      })
      .strict(),
    variantOf: kebabSchema.optional(),
    seeAlso: stringListSchema.optional(),
    allowSameZhReason: z.string().min(1).optional(),
    notes: z.string().min(1).optional(),
  })
  .strict();

export const glossaryPatternSchema = z
  .object({
    en: z.string().min(1).optional(),
    zh: z.string().min(1),
  })
  .strict();

export const glossaryRecordSchema = z
  .object({
    id: kebabSchema,
    admission: glossaryAdmissionSchema,
    domain: glossaryDomainSchema,
    keys: materialKeysSchema.optional(),
    en: z.object(localizedEnShape).strict(),
    zh: z.object(localizedZhShape).strict(),
    locales: localeTermsMapSchema.optional(),
    pattern: glossaryPatternSchema.optional(),
    dedupSuffix: stringListSchema.min(1).optional(),
    opRef: httpUrlSchema.optional(),
    seeAlso: stringListSchema.optional(),
    allowSameZhReason: z.string().min(1).optional(),
    notes: z.string().min(1).optional(),
  })
  .strict();

export const excludedPrefixEntrySchema = z
  .object({
    key: keySchema,
    category: excludedPrefixCategorySchema,
    reason: z.string().min(1),
    aliasOf: z.string().min(1).optional(),
    opRef: httpUrlSchema.optional(),
  })
  .strict();

export const glossaryMultiArgTemplateSchema = z
  .object({
    key: keySchema,
    en: z.string().min(1),
    zh: z.string().min(1),
    locales: localeStringMapSchema.optional(),
    reason: z.string().min(1),
  })
  .strict();

export const glossaryDomainTemplateSchema = z
  .object({
    key: keySchema,
    baseId: kebabSchema,
    domain: templateMaterialDomainSchema,
    en: z.string().min(1),
    zh: z.string().min(1),
    locales: localeStringMapSchema.optional(),
    reason: z.string().min(1).optional(),
  })
  .strict();

export const glossaryKeyExclusionGroupSchema = z
  .object({
    keys: uniqueArray(keySchema, '排除键重复').min(1),
    reason: z.string().min(1),
  })
  .strict();

export const glossaryDerivationsSchema = z
  .object({
    version: z.literal(1),
    description: z.string().min(1).optional(),
    excludedPrefixes: z.array(excludedPrefixEntrySchema),
    multiArgTemplates: z.array(glossaryMultiArgTemplateSchema),
    domainTemplates: z.array(glossaryDomainTemplateSchema).optional(),
    excludedTemplates: z.array(glossaryKeyExclusionGroupSchema),
    excludedTagParts: z.array(glossaryKeyExclusionGroupSchema),
  })
  .strict();

export const derivationFamilySchema = z
  .object({
    id: kebabSchema,
    kind: z.literal('derived'),
    description: z.string().min(1),
    template: z
      .object({
        en: z.string().min(1),
        zh: z.string().min(1),
        locales: localeStringMapSchema.optional(),
      })
      .strict()
      .optional(),
    keyPatterns: uniqueArray(z.string().min(1), 'keyPatterns 不能重复').min(1),
    flags: z
      .string()
      .regex(/^[imsu]*$/)
      .optional(),
  })
  .strict();

export const deferredModifierSchema = z
  .object({
    id: kebabSchema,
    keys: uniqueArray(keySchema, '冻结修饰词键重复').min(1),
    reason: z.string().min(1),
  })
  .strict();

export const materialDerivationsSchema = z
  .object({
    version: z.literal(1),
    description: z.string().min(1).optional(),
    families: z.array(derivationFamilySchema),
    internalPlaceholders: z.array(
      z
        .object({
          keys: uniqueArray(keySchema, '占位键重复').min(1),
          reason: z.string().min(1),
        })
        .strict(),
    ),
    deferredModifiers: z.array(deferredModifierSchema).optional(),
  })
  .strict();

export const entityDomainSchema = z.enum(['machine', 'cover', 'tool', 'item', 'block', 'recipe', 'tab', 'fluid']);

export const entityRecordSchema = z
  .object({
    id: kebabSchema,
    domain: entityDomainSchema,
    keys: materialKeysSchema,
    en: z.object(localizedEnShape).strict(),
    zh: z.object(localizedZhShape).strict(),
    locales: localeTermsMapSchema.optional(),
    notes: z.string().min(1).optional(),
  })
  .strict();

export const eraProfileIdSchema = z.enum(['mc-1.7.10', 'mc-1.12.2', 'mc-1.20.1+']);

export const mojangEraProfileMetaSchema = z
  .object({
    label: z.string().min(1),
    description: z.string().min(1),
  })
  .strict();

export const mojangEraRuleSchema = z
  .object({
    id: kebabSchema,
    en: z.string().min(1),
    canonical: z.string().min(1),
    variants: z
      .object({
        'mc-1.7.10': z.string().min(1),
        'mc-1.12.2': z.string().min(1),
        'mc-1.20.1+': z.string().min(1),
      })
      .strict(),
    excludeSubstrings: stringListSchema.optional(),
    note: z.string().min(1).optional(),
  })
  .strict();

export const mojangErasSchema = z
  .object({
    version: z.literal(1),
    description: z.string().min(1).optional(),
    locale: z.string().min(1).optional(),
    canonicalEra: eraProfileIdSchema,
    profiles: z
      .object({
        'mc-1.7.10': mojangEraProfileMetaSchema,
        'mc-1.12.2': mojangEraProfileMetaSchema,
        'mc-1.20.1+': mojangEraProfileMetaSchema,
      })
      .strict(),
    rules: z.array(mojangEraRuleSchema).min(1),
  })
  .strict();

/** 供调用方复用的枚举清单。 */
export const ERA_PROFILE_IDS: readonly EraProfileId[] = eraProfileIdSchema.options;
export const ENTITY_DOMAINS: readonly EntityDomain[] = entityDomainSchema.options;
export const MATERIAL_ADMISSIONS: readonly MaterialAdmission[] = materialAdmissionSchema.options;
export const MATERIAL_STATES: readonly MaterialState[] = materialStateSchema.options;
export const MATERIAL_CATEGORIES: readonly MaterialCategory[] = materialCategorySchema.options;
export const MATERIAL_TRAITS: readonly MaterialTrait[] = materialTraitSchema.options;
export const ORIGIN_KINDS: readonly OriginKind[] = originKindSchema.options;
export const EVIDENCE_LEVELS: readonly EvidenceLevel[] = evidenceLevelSchema.options;
export const CE_PARITY_STATUSES: readonly CeParityStatus[] = ceParityStatusSchema.options;
export const GLOSSARY_ADMISSIONS: readonly GlossaryAdmission[] = glossaryAdmissionSchema.options;
export const GLOSSARY_DOMAINS: readonly GlossaryDomain[] = glossaryDomainSchema.options;
export const EXCLUDED_PREFIX_CATEGORIES: readonly ExcludedPrefixCategory[] = excludedPrefixCategorySchema.options;
export const TEMPLATE_MATERIAL_DOMAINS: readonly TemplateMaterialDomain[] = templateMaterialDomainSchema.options;
export const LEGACY_TERM_STATUSES: readonly LegacyTermStatus[] = legacyTermStatusSchema.options;

type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** 编译期断言：zod 推断类型必须与手写类型完全一致。 */
function assertSchemaMatchesType<A, B>(_matched: Exact<A, B> extends true ? true : never): void {
  // 只用于类型检查，运行时不做任何事。
}

assertSchemaMatchesType<z.infer<typeof materialSymbolSchema>, MaterialSymbol>(true);
assertSchemaMatchesType<z.infer<typeof materialRecordSchema>, MaterialRecord>(true);
assertSchemaMatchesType<z.infer<typeof glossaryPatternSchema>, GlossaryPattern>(true);
assertSchemaMatchesType<z.infer<typeof glossaryRecordSchema>, GlossaryRecord>(true);
assertSchemaMatchesType<z.infer<typeof excludedPrefixEntrySchema>, ExcludedPrefixEntry>(true);
assertSchemaMatchesType<z.infer<typeof glossaryMultiArgTemplateSchema>, GlossaryMultiArgTemplate>(true);
assertSchemaMatchesType<z.infer<typeof glossaryDomainTemplateSchema>, GlossaryDomainTemplate>(true);
assertSchemaMatchesType<z.infer<typeof glossaryKeyExclusionGroupSchema>, GlossaryKeyExclusionGroup>(true);
assertSchemaMatchesType<z.infer<typeof glossaryDerivationsSchema>, GlossaryDerivationsConfig>(true);
assertSchemaMatchesType<z.infer<typeof derivationFamilySchema>, DerivationFamily>(true);
assertSchemaMatchesType<z.infer<typeof deferredModifierSchema>, DeferredModifier>(true);
assertSchemaMatchesType<z.infer<typeof materialDerivationsSchema>, MaterialDerivationsConfig>(true);
assertSchemaMatchesType<z.infer<typeof mojangEraProfileMetaSchema>, MojangEraProfileMeta>(true);
assertSchemaMatchesType<z.infer<typeof mojangEraRuleSchema>, MojangEraRule>(true);
assertSchemaMatchesType<z.infer<typeof mojangErasSchema>, MojangErasConfig>(true);
assertSchemaMatchesType<z.infer<typeof entityRecordSchema>, EntityRecord>(true);
