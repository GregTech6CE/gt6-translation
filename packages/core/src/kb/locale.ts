/**
 * 多语言与地区变体确定性解析（向后兼容 `en`/`zh` 与可选 `locales`）。
 *
 * 回退顺序：
 * - `en_us`：`locales.en_us.canonical` -> `en.canonical`
 * - `zh_cn`（及指定 `region` 如 `zh_tw`/`zh_hk`）：`locales[effective]` -> `zh.regionVariants[effective]` -> `zh.canonical`
 * - 其他语种（如 `ja_jp`）：`locales[locale].canonical` -> 外部目标语料回退（若提供）-> `en.canonical`
 */
import type { GlossaryRecord, LocaleCode, LocalizedEn, LocalizedLocaleTerm, LocalizedZh } from './types';

export type AutoDedupPolicy = 'zh-suffix' | 'none';

export type LocalizedResolutionSource = 'locales' | 'regionVariants' | 'zh.canonical' | 'external' | 'en.canonical';

export interface LocalizedResolution {
  text: string;
  source: LocalizedResolutionSource;
  fallbackToEn: boolean;
}

export function normalizeLocaleCode(locale: string | undefined): string {
  return (locale ?? 'zh_cn').trim().toLowerCase().replaceAll('-', '_');
}

/** 是否属于中文语言域（简体/繁體地区变体）。 */
export function isChineseLocale(locale: string | undefined): boolean {
  const norm = normalizeLocaleCode(locale);
  return norm === 'zh' || norm.startsWith('zh_');
}

/** 默认词槽尾字自动去重策略：中文启用 `zh-suffix`，日语/英语等助词或空格语种关闭 `none`。 */
export function defaultAutoDedupPolicy(locale: LocaleCode | undefined): AutoDedupPolicy {
  return isChineseLocale(locale) ? 'zh-suffix' : 'none';
}

export interface ResolveTermOptions {
  locale?: LocaleCode;
  region?: string;
  externalFallback?: string;
}

/** 按确定性优先级解析单条知识库记录在指定语言/地区下的主译名。 */
export function resolveLocalizedTerm(
  record: { en: LocalizedEn; zh: LocalizedZh; locales?: Record<string, LocalizedLocaleTerm> },
  options: ResolveTermOptions = {},
): LocalizedResolution {
  const locale = normalizeLocaleCode(options.locale);
  const region = options.region ? normalizeLocaleCode(options.region) : undefined;
  const effective = region ?? locale;

  if (effective === 'en' || effective === 'en_us') {
    const explicitEn = record.locales?.[effective]?.canonical;
    if (explicitEn !== undefined) {
      return { text: explicitEn, source: 'locales', fallbackToEn: false };
    }
    return { text: record.en.canonical, source: 'en.canonical', fallbackToEn: false };
  }

  // 1. 优先命中显式 locales[effective]
  const fromLocales = record.locales?.[effective]?.canonical;
  if (fromLocales !== undefined) {
    return { text: fromLocales, source: 'locales', fallbackToEn: false };
  }

  // 2. 中文地区变体（zh_tw / zh_hk 等）：检查 zh.regionVariants
  if (isChineseLocale(effective)) {
    if (effective !== 'zh_cn') {
      const variant =
        record.zh.regionVariants?.[effective] ??
        record.zh.regionVariants?.[options.region ?? ''] ??
        record.zh.regionVariants?.[options.locale ?? ''];
      if (variant !== undefined) {
        return { text: variant, source: 'regionVariants', fallbackToEn: false };
      }
    }
    const fromZhCn = record.locales?.zh_cn?.canonical;
    if (fromZhCn !== undefined && effective === 'zh_cn') {
      return { text: fromZhCn, source: 'locales', fallbackToEn: false };
    }
    return { text: record.zh.canonical, source: 'zh.canonical', fallbackToEn: false };
  }

  // 3. 非中文扩展语种（如 ja_jp）：先看外部目标语言包，再回退 en.canonical
  if (options.externalFallback !== undefined) {
    return { text: options.externalFallback, source: 'external', fallbackToEn: false };
  }
  return { text: record.en.canonical, source: 'en.canonical', fallbackToEn: true };
}

/** 解析术语构词模板（如 `{mat}粉` / `{mat}の粉`）。 */
export function resolveLocalizedPattern(
  record: GlossaryRecord,
  options: { locale?: LocaleCode; region?: string } = {},
): string | undefined {
  const effective = normalizeLocaleCode(options.region ?? options.locale);
  const fromLocale = record.locales?.[effective]?.pattern;
  if (fromLocale !== undefined) return fromLocale;
  if (effective === 'en' || effective === 'en_us') return record.pattern?.en;
  if (isChineseLocale(effective)) return record.pattern?.zh;
  return undefined;
}

/** 解析术语拼接去重尾字列表（仅当语言自身需要去重时返回）。 */
export function resolveLocalizedDedupSuffix(
  record: GlossaryRecord,
  options: { locale?: LocaleCode; region?: string } = {},
): readonly string[] | undefined {
  const effective = normalizeLocaleCode(options.region ?? options.locale);
  const fromLocale = record.locales?.[effective]?.dedupSuffix;
  if (fromLocale !== undefined) return fromLocale;
  if (isChineseLocale(effective)) return record.dedupSuffix;
  return undefined;
}
