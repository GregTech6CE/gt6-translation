/**
 * Worker 侧同构数据集存储与可解释查询服务（无 `node:*` / DOM 依赖）。
 *
 * 将大文件解码、JSON/`.lang`/JSONL 解析、批量生成、分页检索、双轨溯源解释、
 * 时期差分与多引擎对比全部下沉到 Worker 线程内执行；主线程只接收轻量摘要与分页结果。
 */
import {
  applyEraProfileWithTrace,
  buildFallbackMap,
  classifyGt6ceKey,
  compileConfig,
  defaultAutoDedupPolicy,
  explainGt6ceKey,
  explainGt6Key,
  generateGt6Lang,
  isChineseLocale,
  normalizeLocaleCode,
  normalizeToEraProfileWithTrace,
  parseKnowledgeBase,
  parseLegacyLang,
  parseProjectJsonc,
  runLegacyEngine,
  testEntry,
  type CompiledProject,
  type EntryOriginKind,
  type EntryTestResult,
  type EraProfileId,
  type Gt6AddonLayer,
  type Gt6ceKeyExplanation,
  type Gt6ceMaterialDescriptor,
  type Gt6KeyExplanation,
  type KnowledgeBase,
  type LangDocument,
  type LegacyEngineKind,
  type LocaleCode,
  type ProjectConfigV2,
} from '@gt6tg/core';
import type { Clock } from './clock';
import { roundMs } from './clock';
import type { HashProvider } from './hash';
import { hashOutput } from './hash';

export type TextPayload = string | ArrayBuffer | Uint8Array;

export type ReplTargetId = 'gt6ce' | 'gt6-legacy';

export interface ReplSourceMeta {
  label: string;
  kind: 'sample' | 'github-raw' | 'custom-url' | 'local-file';
  ref?: string;
  loadedAt: string;
}

export interface ReplAddonInfo {
  id: string;
  displayName: {
    zh_cn: string;
    en_us: string;
    ja_jp: string;
  };
  file: string;
  status: string;
  locale: string;
  eraNormalize: boolean;
  defaultEnabled: boolean;
  entryCount: number;
  notes?: string;
}

export interface ReplLoadDatasetParams {
  /** 是否清空既有数据集后全量替换（默认 `true`）；设为 `false` 时按块增量合并。 */
  replace?: boolean;
  gt6ceLangs?: Record<string, TextPayload>;
  kb?: {
    materialsJsonl?: TextPayload;
    glossaryJsonl?: TextPayload;
    entitiesJsonl?: TextPayload;
    materialDerivationsJson?: TextPayload;
    glossaryDerivationsJson?: TextPayload;
    mojangErasJson?: TextPayload;
  };
  gt6Corpus?: {
    enLang?: TextPayload;
    overlayLang?: TextPayload;
    addons?: Record<string, TextPayload>;
    addonManifestJson?: TextPayload;
    legacyConfigJsonc?: TextPayload;
    fallbackLang?: TextPayload;
  };
  sourceMeta?: ReplSourceMeta;
}

export interface ReplDatasetSummary {
  sourceMeta: ReplSourceMeta;
  availableTargets: ReplTargetId[];
  gt6ce: {
    loaded: boolean;
    locales: string[];
    keyCounts: Record<string, number>;
    batchCount: number;
    miscCount: number;
  };
  kb: {
    loaded: boolean;
    materials: number;
    glossary: number;
    entities: number;
    hasEras: boolean;
    issues: string[];
  };
  gt6Legacy: {
    loaded: boolean;
    sourceKeys: number;
    overlayKeys: number;
    fallbackKeys: number;
    hasLegacyConfig: boolean;
    addons: ReplAddonInfo[];
  };
  timings: {
    decodeMs: number;
    parseMs: number;
    indexMs: number;
    totalMs: number;
  };
}

export interface ReplQueryEntriesParams {
  target: ReplTargetId;
  locale?: LocaleCode;
  region?: string;
  era?: EraProfileId;
  enabledAddons?: string[];
  entryKind?: 'all' | 'batch' | 'misc';
  onlyEraChanged?: boolean;
  onlySpecialAlias?: boolean;
  addonFilter?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface ReplEntryRow {
  key: string;
  en: string;
  value: string;
  entryKind: EntryOriginKind;
  layer: string;
  ruleId: string;
  addonId?: string;
  eraChanged: boolean;
  hasAlias: boolean;
  canonicalValue?: string;
}

export interface ReplQueryEntriesResult {
  total: number;
  totalUnfiltered: number;
  batchCount: number;
  miscCount: number;
  eraChangedCount: number;
  aliasCount: number;
  page: number;
  pageSize: number;
  items: ReplEntryRow[];
  elapsedMs: number;
}

export interface ReplExplainEntryParams {
  target: ReplTargetId;
  key: string;
  value?: string;
  locale?: LocaleCode;
  region?: string;
  era?: EraProfileId;
  enabledAddons?: string[];
  gt6cePrefix?: string;
  gt6ceMaterialId?: string;
  gt6ceHostId?: string;
  gt6ceSmallOre?: boolean;
  compareLocales?: string[];
  includeLegacyPatternTrace?: boolean;
}

export interface ReplLocaleComparison {
  locale: string;
  value: string | null;
  autoDedupEnabled: boolean;
  note?: string;
}

export interface ReplExplainEntryResult {
  target: ReplTargetId;
  key: string;
  locale: string;
  era: EraProfileId;
  entryKind: EntryOriginKind;
  resolvedValue: string | null;
  enValue?: string;
  gt6ce?: Gt6ceKeyExplanation & {
    localeComparisons: ReplLocaleComparison[];
  };
  gt6Legacy?: Gt6KeyExplanation & {
    legacyPatternTrace?: EntryTestResult;
  };
}

export interface ReplEraDiffParams {
  target?: ReplTargetId;
  fromEra: EraProfileId;
  toEra: EraProfileId;
  locale?: LocaleCode;
  compareRegion?: string;
  enabledAddons?: string[];
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface ReplEraDiffRow {
  key: string;
  en: string;
  fromValue: string;
  toValue: string;
  appliedRuleIds: string[];
  protectedExcludes: string[];
  bypassedBook: boolean;
  sourceLayer: string;
}

export interface ReplEraDiffResult {
  total: number;
  protectedCount: number;
  page: number;
  pageSize: number;
  items: ReplEraDiffRow[];
  elapsedMs: number;
}

export interface ReplKbSearchParams {
  query?: string;
  kind?: 'all' | 'material' | 'glossary' | 'entity';
  parityStatus?: string;
  onlyAliasOrSpecial?: boolean;
  page?: number;
  pageSize?: number;
}

export interface ReplKbItem {
  kind: 'material' | 'glossary' | 'entity';
  id: string;
  en: string;
  zh: string;
  ja?: string;
  regionVariants?: Record<string, string>;
  domainOrCategory: string;
  parityStatus?: string;
  admission?: string;
  pattern?: string;
  dedupSuffix?: string[];
  keysGt6: string[];
  keysGt6ce: string[];
  hasSpecialAlias: boolean;
}

export interface ReplKbSearchResult {
  loaded: boolean;
  total: number;
  page: number;
  pageSize: number;
  counts: {
    materials: number;
    glossary: number;
    entities: number;
  };
  items: ReplKbItem[];
  elapsedMs: number;
}

export interface ReplLegacyCompareParams {
  engines?: LegacyEngineKind[];
  maxKeys?: number;
  maxSearchSteps?: number;
}

export interface ReplLegacyCompareItem {
  engine: LegacyEngineKind;
  resolvedEngine: 'pattern' | 'stream' | 'forward';
  fallbackReason?: string;
  compileMs: number;
  generateMs: number;
  totalMs: number;
  outputKeys: number;
  unknownKeys: number;
  conflictKeys: number;
  matchedKeys: number;
  outputHash: string;
  parityWithFirst: boolean;
}

export interface ReplLegacyCompareResult {
  sourceKeys: number;
  runs: ReplLegacyCompareItem[];
  allOutputsIdentical: boolean;
  elapsedMs: number;
}

const utf8Decoder = new TextDecoder('utf-8');

function decodeText(payload: TextPayload): string {
  if (typeof payload === 'string') return payload;
  if (payload instanceof Uint8Array) return utf8Decoder.decode(payload);
  return utf8Decoder.decode(new Uint8Array(payload));
}

function defaultAddonInfo(id: string, entryCount: number): ReplAddonInfo {
  return {
    id,
    displayName: { zh_cn: id, en_us: id, ja_jp: id },
    file: `${id}.lang`,
    status: 'frozen-overlay',
    locale: 'zh_cn',
    eraNormalize: true,
    defaultEnabled: false,
    entryCount,
  };
}

const SPECIAL_RULE_PREFIXES = [
  'gt6:exact-override',
  'gt6:dust-special-stem',
  'gt6:dust-wood-pulp',
  'gt6:dust-bare',
  'gt6:wood-form',
  'gt6:rubber-sheet',
  'gt6:food-bar',
  'gt6:rock-stone-bare',
  'gt6:ore-alias-',
];

function isSpecialAliasRule(ruleId: string, oreAliasRule?: string, dedupApplied?: string): boolean {
  if (oreAliasRule || dedupApplied) return true;
  return SPECIAL_RULE_PREFIXES.some((prefix) => ruleId.startsWith(prefix));
}

interface CachedGt6View {
  cacheKey: string;
  rows: ReplEntryRow[];
  batchCount: number;
  miscCount: number;
  eraChangedCount: number;
  aliasCount: number;
}

interface CachedGt6ceView {
  cacheKey: string;
  rows: ReplEntryRow[];
  batchCount: number;
  miscCount: number;
  aliasCount: number;
}

/**
 * Worker 侧常驻数据仓库与双轨解释引擎。
 * 所有 7 MB 级语料解析、缓存与分页检索均封装在此对象内部，不跨越线程边界回传巨型数组。
 */
export class ReplDatasetStore {
  private sourceMeta: ReplSourceMeta = {
    label: 'empty',
    kind: 'sample',
    loadedAt: new Date(0).toISOString(),
  };

  private gt6ceLangs = new Map<string, Record<string, string>>();
  private kb: KnowledgeBase | undefined;
  private kbIssues: string[] = [];

  private gt6EnDoc: LangDocument | undefined;
  private gt6OverlayDoc: LangDocument | undefined;
  private gt6FallbackDoc: LangDocument | undefined;
  private gt6Addons = new Map<string, { info: ReplAddonInfo; doc: LangDocument }>();
  private gt6LegacyConfig: ProjectConfigV2 | undefined;
  private gt6CompiledTemplate: CompiledProject | undefined;

  private gt6ViewCache: CachedGt6View | undefined;
  private gt6ceViewCache: CachedGt6ceView | undefined;

  constructor(
    private readonly clock: Clock,
    private readonly hash: HashProvider,
  ) {}

  loadDataset(params: ReplLoadDatasetParams): ReplDatasetSummary {
    const t0 = this.clock.now();
    const replace = params.replace !== false;
    if (replace) {
      this.gt6ceLangs.clear();
      this.kb = undefined;
      this.kbIssues = [];
      this.gt6EnDoc = undefined;
      this.gt6OverlayDoc = undefined;
      this.gt6FallbackDoc = undefined;
      this.gt6Addons.clear();
      this.gt6LegacyConfig = undefined;
      this.gt6CompiledTemplate = undefined;
    }

    // 1. Decode UTF-8 (handles Transferable ArrayBuffer / Uint8Array / string)
    const decodedGt6ce: Array<[string, string]> = [];
    for (const [locale, payload] of Object.entries(params.gt6ceLangs ?? {})) {
      decodedGt6ce.push([normalizeLocaleCode(locale), decodeText(payload)]);
    }
    const decodedKb = params.kb
      ? {
          materials: params.kb.materialsJsonl !== undefined ? decodeText(params.kb.materialsJsonl) : undefined,
          glossary: params.kb.glossaryJsonl !== undefined ? decodeText(params.kb.glossaryJsonl) : undefined,
          entities: params.kb.entitiesJsonl !== undefined ? decodeText(params.kb.entitiesJsonl) : undefined,
          derivations:
            params.kb.materialDerivationsJson !== undefined ? decodeText(params.kb.materialDerivationsJson) : undefined,
          glossaryDerivations:
            params.kb.glossaryDerivationsJson !== undefined ? decodeText(params.kb.glossaryDerivationsJson) : undefined,
          mojangEras: params.kb.mojangErasJson !== undefined ? decodeText(params.kb.mojangErasJson) : undefined,
        }
      : undefined;
    const decodedCorpus = params.gt6Corpus
      ? {
          enLang: params.gt6Corpus.enLang !== undefined ? decodeText(params.gt6Corpus.enLang) : undefined,
          overlayLang:
            params.gt6Corpus.overlayLang !== undefined ? decodeText(params.gt6Corpus.overlayLang) : undefined,
          fallbackLang:
            params.gt6Corpus.fallbackLang !== undefined ? decodeText(params.gt6Corpus.fallbackLang) : undefined,
          addonManifestJson:
            params.gt6Corpus.addonManifestJson !== undefined
              ? decodeText(params.gt6Corpus.addonManifestJson)
              : undefined,
          legacyConfigJsonc:
            params.gt6Corpus.legacyConfigJsonc !== undefined
              ? decodeText(params.gt6Corpus.legacyConfigJsonc)
              : undefined,
          addons: Object.entries(params.gt6Corpus.addons ?? {}).map(
            ([id, payload]) => [id, decodeText(payload)] as const,
          ),
        }
      : undefined;
    const tDecode = this.clock.now();

    // 2. Parse
    for (const [locale, text] of decodedGt6ce) {
      const parsed = JSON.parse(text) as Record<string, string>;
      this.gt6ceLangs.set(locale, parsed);
    }

    if (decodedKb && decodedKb.materials !== undefined && decodedKb.glossary !== undefined) {
      const parsedKb = parseKnowledgeBase({
        materials: decodedKb.materials,
        glossary: decodedKb.glossary,
        entities: decodedKb.entities,
        derivations: decodedKb.derivations ?? JSON.stringify({ version: 1, families: [], internalPlaceholders: [] }),
        glossaryDerivations: decodedKb.glossaryDerivations,
        mojangEras: decodedKb.mojangEras,
      });
      this.kb = parsedKb.knowledgeBase ?? undefined;
      this.kbIssues = parsedKb.issues.map((i) => `${i.source}:${i.line ?? 0} ${i.message}`);
    }

    if (decodedCorpus) {
      if (decodedCorpus.enLang !== undefined) this.gt6EnDoc = parseLegacyLang(decodedCorpus.enLang);
      if (decodedCorpus.overlayLang !== undefined) this.gt6OverlayDoc = parseLegacyLang(decodedCorpus.overlayLang);
      if (decodedCorpus.fallbackLang !== undefined) this.gt6FallbackDoc = parseLegacyLang(decodedCorpus.fallbackLang);

      const manifestById = new Map<string, ReplAddonInfo>();
      if (decodedCorpus.addonManifestJson !== undefined) {
        const parsed = JSON.parse(decodedCorpus.addonManifestJson) as { addons?: ReplAddonInfo[] };
        for (const info of parsed.addons ?? []) {
          manifestById.set(info.id, info);
        }
      }
      for (const [id, text] of decodedCorpus.addons) {
        const doc = parseLegacyLang(text);
        const meta = manifestById.get(id) ?? defaultAddonInfo(id, doc.entries.length);
        this.gt6Addons.set(id, { info: { ...meta, entryCount: doc.entries.length }, doc });
      }
      if (decodedCorpus.legacyConfigJsonc !== undefined) {
        const parsedCfg = parseProjectJsonc(decodedCorpus.legacyConfigJsonc);
        this.gt6LegacyConfig = parsedCfg.config ?? undefined;
        this.gt6CompiledTemplate = undefined;
      }
    }

    if (params.sourceMeta) {
      this.sourceMeta = params.sourceMeta;
    }
    const tParse = this.clock.now();

    // 3. Invalidate view caches & compute lightweight summary
    this.gt6ViewCache = undefined;
    this.gt6ceViewCache = undefined;

    const gt6ceStats = this.computeGt6ceCounts();
    const tEnd = this.clock.now();

    const availableTargets: ReplTargetId[] = [];
    if (this.gt6ceLangs.size > 0) availableTargets.push('gt6ce');
    if (this.gt6EnDoc !== undefined || this.kb !== undefined) availableTargets.push('gt6-legacy');

    const keyCounts: Record<string, number> = {};
    for (const [locale, map] of this.gt6ceLangs) {
      keyCounts[locale] = Object.keys(map).length;
    }

    return {
      sourceMeta: this.sourceMeta,
      availableTargets,
      gt6ce: {
        loaded: this.gt6ceLangs.size > 0,
        locales: [...this.gt6ceLangs.keys()],
        keyCounts,
        batchCount: gt6ceStats.batchCount,
        miscCount: gt6ceStats.miscCount,
      },
      kb: {
        loaded: this.kb !== undefined,
        materials: this.kb?.materials.length ?? 0,
        glossary: this.kb?.glossary.length ?? 0,
        entities: this.kb?.entities?.length ?? 0,
        hasEras: this.kb?.mojangEras !== undefined,
        issues: this.kbIssues,
      },
      gt6Legacy: {
        loaded: this.gt6EnDoc !== undefined,
        sourceKeys: this.gt6EnDoc?.entries.length ?? 0,
        overlayKeys: this.gt6OverlayDoc?.entries.length ?? 0,
        fallbackKeys: this.gt6FallbackDoc?.entries.length ?? 0,
        hasLegacyConfig: this.gt6LegacyConfig !== undefined,
        addons: [...this.gt6Addons.values()].map((a) => a.info),
      },
      timings: {
        decodeMs: roundMs(tDecode - t0),
        parseMs: roundMs(tParse - tDecode),
        indexMs: roundMs(tEnd - tParse),
        totalMs: roundMs(tEnd - t0),
      },
    };
  }

  queryEntries(params: ReplQueryEntriesParams): ReplQueryEntriesResult {
    const started = this.clock.now();
    const page = Math.max(1, Math.trunc(params.page ?? 1));
    const pageSize = Math.max(1, Math.min(200, Math.trunc(params.pageSize ?? 50)));
    const searchLower = params.search?.trim().toLowerCase() ?? '';
    const entryKindFilter = params.entryKind ?? 'all';

    let rows: ReplEntryRow[];
    let batchCount: number;
    let miscCount: number;
    let eraChangedCount: number;
    let aliasCount: number;

    if (params.target === 'gt6ce') {
      const view = this.ensureGt6ceView(params.locale ?? 'zh_cn');
      rows = view.rows;
      batchCount = view.batchCount;
      miscCount = view.miscCount;
      eraChangedCount = 0;
      aliasCount = view.aliasCount;
    } else {
      const view = this.ensureGt6View(
        params.locale ?? 'zh_cn',
        params.region,
        params.era ?? 'mc-1.7.10',
        params.enabledAddons ?? [],
      );
      rows = view.rows;
      batchCount = view.batchCount;
      miscCount = view.miscCount;
      eraChangedCount = view.eraChangedCount;
      aliasCount = view.aliasCount;
    }

    const filtered: ReplEntryRow[] = [];
    for (const row of rows) {
      if (entryKindFilter !== 'all' && row.entryKind !== entryKindFilter) continue;
      if (params.onlyEraChanged && !row.eraChanged) continue;
      if (params.onlySpecialAlias && !row.hasAlias) continue;
      if (params.addonFilter && row.addonId !== params.addonFilter) continue;
      if (
        searchLower &&
        !row.key.toLowerCase().includes(searchLower) &&
        !row.en.toLowerCase().includes(searchLower) &&
        !row.value.toLowerCase().includes(searchLower) &&
        !row.ruleId.toLowerCase().includes(searchLower)
      ) {
        continue;
      }
      filtered.push(row);
    }

    const start = (page - 1) * pageSize;
    return {
      total: filtered.length,
      totalUnfiltered: rows.length,
      batchCount,
      miscCount,
      eraChangedCount,
      aliasCount,
      page,
      pageSize,
      items: filtered.slice(start, start + pageSize),
      elapsedMs: roundMs(this.clock.now() - started),
    };
  }

  explainEntry(params: ReplExplainEntryParams): ReplExplainEntryResult {
    const locale = normalizeLocaleCode(params.region ?? params.locale ?? 'zh_cn');
    const era: EraProfileId = params.era ?? 'mc-1.7.10';

    if (params.target === 'gt6ce') {
      const enStorage = this.gt6ceLangs.get('en_us') ?? {};
      const activeStorage = this.gt6ceLangs.get(locale) ?? this.gt6ceLangs.get('zh_cn') ?? enStorage;
      const descriptor: Gt6ceMaterialDescriptor | undefined = params.gt6ceMaterialId
        ? this.resolveMaterialDescriptor(params.gt6ceMaterialId)
        : undefined;

      const explanation = explainGt6ceKey(params.key, activeStorage, {
        locale,
        enStorage,
        kb: this.kb,
        ...(descriptor ? { materialDescriptor: descriptor } : {}),
        ...(params.gt6cePrefix ? { prefixName: params.gt6cePrefix } : {}),
        ...(params.gt6ceHostId ? { hostId: params.gt6ceHostId } : {}),
        ...(params.gt6ceSmallOre !== undefined ? { smallOre: params.gt6ceSmallOre } : {}),
      });

      const compareList = params.compareLocales ?? [...this.gt6ceLangs.keys()];
      const localeComparisons: ReplLocaleComparison[] = compareList
        .map((loc) => normalizeLocaleCode(loc))
        .filter((loc, idx, arr) => arr.indexOf(loc) === idx && this.gt6ceLangs.has(loc))
        .map((loc) => {
          const storage = this.gt6ceLangs.get(loc)!;
          const res = explainGt6ceKey(params.key, storage, {
            locale: loc,
            enStorage,
            kb: this.kb,
            ...(descriptor ? { materialDescriptor: descriptor } : {}),
            ...(params.gt6cePrefix ? { prefixName: params.gt6cePrefix } : {}),
            ...(params.gt6ceHostId ? { hostId: params.gt6ceHostId } : {}),
            ...(params.gt6ceSmallOre !== undefined ? { smallOre: params.gt6ceSmallOre } : {}),
          });
          const autoDedupEnabled = defaultAutoDedupPolicy(loc) === 'zh-suffix';
          return {
            locale: loc,
            value: res.resolvedValue,
            autoDedupEnabled,
            ...(loc === 'ja_jp' ? { note: '日语使用助词连接模板（如 %sの粉），关闭中文尾字自动去重词槽。' } : {}),
          };
        });

      return {
        target: 'gt6ce',
        key: params.key,
        locale,
        era,
        entryKind: explanation.entryKind,
        resolvedValue: explanation.resolvedValue,
        enValue: explanation.enValue,
        gt6ce: {
          ...explanation,
          localeComparisons,
        },
      };
    }

    // GT6 1.7.10
    const normalizedKey = params.key.startsWith('S:') ? params.key : `S:${params.key}`;
    const enValue = params.value ?? this.gt6EnDoc?.map.get(normalizedKey) ?? this.gt6EnDoc?.map.get(params.key) ?? '';
    const compiledTemplate = this.ensureCompiledTemplate();
    const addonMaps = this.selectedAddons(params.enabledAddons ?? []);

    const kbExplanation: Gt6KeyExplanation = this.kb
      ? explainGt6Key(this.kb, normalizedKey, enValue, {
          era,
          locale: params.locale ?? 'zh_cn',
          ...(params.region ? { region: params.region } : {}),
          overlayMap: this.gt6OverlayDoc?.map,
          addonMaps,
          compiledTemplate,
          fallbackLegacyMap: this.gt6FallbackDoc?.map,
        })
      : {
          key: normalizedKey,
          rawKey: normalizedKey.startsWith('S:') ? normalizedKey.slice(2) : normalizedKey,
          value: enValue,
          finalValue: enValue,
          locale,
          era,
          entryKind: 'misc',
          layer: 'unknown',
          ruleId: 'gt6:kb-not-loaded',
          notes: ['知识库尚未加载；请切换至样本或从 GitHub Raw 拉取知识库。'],
        };

    let legacyPatternTrace: EntryTestResult | undefined;
    if (params.includeLegacyPatternTrace !== false && compiledTemplate) {
      const fallbackMap = buildFallbackMap(this.gt6FallbackDoc?.entries ?? []);
      legacyPatternTrace = testEntry(compiledTemplate, normalizedKey, enValue, fallbackMap);
    }

    return {
      target: 'gt6-legacy',
      key: normalizedKey,
      locale,
      era,
      entryKind: kbExplanation.entryKind,
      resolvedValue: kbExplanation.finalValue,
      enValue,
      gt6Legacy: {
        ...kbExplanation,
        ...(legacyPatternTrace ? { legacyPatternTrace } : {}),
      },
    };
  }

  eraDiff(params: ReplEraDiffParams): ReplEraDiffResult {
    const started = this.clock.now();
    const page = Math.max(1, Math.trunc(params.page ?? 1));
    const pageSize = Math.max(1, Math.min(200, Math.trunc(params.pageSize ?? 50)));
    const searchLower = params.search?.trim().toLowerCase() ?? '';
    const locale = params.locale ?? 'zh_cn';
    const target = params.target ?? 'gt6-legacy';

    const items: ReplEraDiffRow[] = [];
    let protectedCount = 0;

    if (target === 'gt6-legacy' && this.kb && this.gt6EnDoc) {
      const addons = this.selectedAddons(params.enabledAddons ?? []);
      const fromRes = generateGt6Lang(this.kb, this.gt6EnDoc.entries, {
        era: params.fromEra,
        locale,
        overlayMap: this.gt6OverlayDoc?.map,
        addonMaps: addons,
      });
      const toRes = generateGt6Lang(this.kb, this.gt6EnDoc.entries, {
        era: params.toEra,
        locale,
        ...(params.compareRegion ? { region: params.compareRegion } : {}),
        overlayMap: this.gt6OverlayDoc?.map,
        addonMaps: addons,
      });
      const eras = this.kb.mojangEras;

      for (const [key, fromValue] of fromRes.output) {
        const toValue = toRes.output.get(key) ?? fromValue;
        const rawKey = key.startsWith('S:') ? key.slice(2) : key;
        const bypassedBook = rawKey.startsWith('written.book.');
        const fromTrace =
          eras && !bypassedBook ? normalizeToEraProfileWithTrace(toValue, params.fromEra, eras, locale) : undefined;
        const toTrace =
          eras && !bypassedBook ? normalizeToEraProfileWithTrace(fromValue, params.toEra, eras, locale) : undefined;
        const combinedRules = [...(fromTrace?.appliedRules ?? []), ...(toTrace?.appliedRules ?? [])];
        const protectedExcludes = [...new Set(combinedRules.flatMap((r) => r.protectedExcludes))];
        if (protectedExcludes.length > 0) protectedCount++;

        if (fromValue === toValue && protectedExcludes.length === 0) continue;
        const en = this.gt6EnDoc.map.get(key) ?? '';
        if (
          searchLower &&
          !key.toLowerCase().includes(searchLower) &&
          !en.toLowerCase().includes(searchLower) &&
          !fromValue.toLowerCase().includes(searchLower) &&
          !toValue.toLowerCase().includes(searchLower)
        ) {
          continue;
        }
        items.push({
          key,
          en,
          fromValue,
          toValue,
          appliedRuleIds: [...new Set(combinedRules.map((r) => r.ruleId))],
          protectedExcludes,
          bypassedBook,
          sourceLayer: this.gt6EnDoc.map.has(key) ? 'core' : 'addon-or-overlay',
        });
      }
    } else if (this.kb?.mojangEras) {
      // GT6CE 语料或纯 KB 模式：直接对 zh_cn 键值表做时期对比
      const storage = this.gt6ceLangs.get('zh_cn') ?? {};
      const enStorage = this.gt6ceLangs.get('en_us') ?? {};
      const eras = this.kb.mojangEras;
      for (const [key, canonical] of Object.entries(storage)) {
        const fromTrace = applyEraProfileWithTrace(canonical, params.fromEra, eras, locale);
        const toTrace = applyEraProfileWithTrace(canonical, params.toEra, eras, locale);
        const protectedExcludes = [
          ...new Set([
            ...fromTrace.appliedRules.flatMap((r) => r.protectedExcludes),
            ...toTrace.appliedRules.flatMap((r) => r.protectedExcludes),
          ]),
        ];
        if (protectedExcludes.length > 0) protectedCount++;
        if (fromTrace.after === toTrace.after && protectedExcludes.length === 0) continue;
        const en = enStorage[key] ?? '';
        if (
          searchLower &&
          !key.toLowerCase().includes(searchLower) &&
          !en.toLowerCase().includes(searchLower) &&
          !fromTrace.after.toLowerCase().includes(searchLower) &&
          !toTrace.after.toLowerCase().includes(searchLower)
        ) {
          continue;
        }
        items.push({
          key,
          en,
          fromValue: fromTrace.after,
          toValue: toTrace.after,
          appliedRuleIds: [
            ...new Set([...fromTrace.appliedRules.map((r) => r.ruleId), ...toTrace.appliedRules.map((r) => r.ruleId)]),
          ],
          protectedExcludes,
          bypassedBook: false,
          sourceLayer: 'gt6ce',
        });
      }
    }

    const start = (page - 1) * pageSize;
    return {
      total: items.length,
      protectedCount,
      page,
      pageSize,
      items: items.slice(start, start + pageSize),
      elapsedMs: roundMs(this.clock.now() - started),
    };
  }

  kbSearch(params: ReplKbSearchParams): ReplKbSearchResult {
    const started = this.clock.now();
    const page = Math.max(1, Math.trunc(params.page ?? 1));
    const pageSize = Math.max(1, Math.min(200, Math.trunc(params.pageSize ?? 50)));
    if (!this.kb) {
      return {
        loaded: false,
        total: 0,
        page,
        pageSize,
        counts: { materials: 0, glossary: 0, entities: 0 },
        items: [],
        elapsedMs: roundMs(this.clock.now() - started),
      };
    }

    const kind = params.kind ?? 'all';
    const q = params.query?.trim().toLowerCase() ?? '';
    const hits: ReplKbItem[] = [];

    if (kind === 'all' || kind === 'material') {
      for (const m of this.kb.materials) {
        if (params.parityStatus && m.targets.gt6ce !== params.parityStatus) continue;
        const hasSpecialAlias = Boolean(
          m.keys.gt6ce?.some((k) => k.endsWith('.ore') || k.endsWith('.dust') || k.endsWith('.rock')) ||
          m.zh.regionVariants ||
          (m.zh.aliases && m.zh.aliases.length > 0),
        );
        if (params.onlyAliasOrSpecial && !hasSpecialAlias) continue;
        if (
          q &&
          !m.id.toLowerCase().includes(q) &&
          !m.en.canonical.toLowerCase().includes(q) &&
          !m.zh.canonical.toLowerCase().includes(q) &&
          !(m.locales?.ja_jp?.canonical.toLowerCase().includes(q) ?? false) &&
          !(m.keys.gt6?.some((k) => k.toLowerCase().includes(q)) ?? false) &&
          !(m.keys.gt6ce?.some((k) => k.toLowerCase().includes(q)) ?? false)
        ) {
          continue;
        }
        hits.push({
          kind: 'material',
          id: m.id,
          en: m.en.canonical,
          zh: m.zh.canonical,
          ...(m.locales?.ja_jp?.canonical ? { ja: m.locales.ja_jp.canonical } : {}),
          ...(m.zh.regionVariants ? { regionVariants: m.zh.regionVariants } : {}),
          domainOrCategory: m.category,
          parityStatus: m.targets.gt6ce,
          admission: m.admission,
          keysGt6: m.keys.gt6 ?? [],
          keysGt6ce: m.keys.gt6ce ?? [],
          hasSpecialAlias,
        });
      }
    }

    if (kind === 'all' || kind === 'glossary') {
      for (const g of this.kb.glossary) {
        const hasSpecialAlias = Boolean(g.dedupSuffix && g.dedupSuffix.length > 0);
        if (params.onlyAliasOrSpecial && !hasSpecialAlias) continue;
        if (
          q &&
          !g.id.toLowerCase().includes(q) &&
          !g.en.canonical.toLowerCase().includes(q) &&
          !g.zh.canonical.toLowerCase().includes(q) &&
          !(g.pattern?.zh.toLowerCase().includes(q) ?? false)
        ) {
          continue;
        }
        hits.push({
          kind: 'glossary',
          id: g.id,
          en: g.en.canonical,
          zh: g.zh.canonical,
          ...(g.locales?.ja_jp?.canonical ? { ja: g.locales.ja_jp.canonical } : {}),
          ...(g.zh.regionVariants ? { regionVariants: g.zh.regionVariants } : {}),
          domainOrCategory: g.domain,
          admission: g.admission,
          ...(g.pattern?.zh ? { pattern: g.pattern.zh } : {}),
          ...(g.dedupSuffix ? { dedupSuffix: g.dedupSuffix } : {}),
          keysGt6: g.keys?.gt6 ?? [],
          keysGt6ce: g.keys?.gt6ce ?? [],
          hasSpecialAlias,
        });
      }
    }

    if (kind === 'all' || kind === 'entity') {
      for (const e of this.kb.entities ?? []) {
        const hasSpecialAlias = Boolean(e.zh.regionVariants || (e.zh.aliases && e.zh.aliases.length > 0));
        if (params.onlyAliasOrSpecial && !hasSpecialAlias) continue;
        if (
          q &&
          !e.id.toLowerCase().includes(q) &&
          !e.en.canonical.toLowerCase().includes(q) &&
          !e.zh.canonical.toLowerCase().includes(q)
        ) {
          continue;
        }
        hits.push({
          kind: 'entity',
          id: e.id,
          en: e.en.canonical,
          zh: e.zh.canonical,
          ...(e.locales?.ja_jp?.canonical ? { ja: e.locales.ja_jp.canonical } : {}),
          ...(e.zh.regionVariants ? { regionVariants: e.zh.regionVariants } : {}),
          domainOrCategory: e.domain,
          keysGt6: e.keys.gt6 ?? [],
          keysGt6ce: e.keys.gt6ce ?? [],
          hasSpecialAlias,
        });
      }
    }

    const start = (page - 1) * pageSize;
    return {
      loaded: true,
      total: hits.length,
      page,
      pageSize,
      counts: {
        materials: this.kb.materials.length,
        glossary: this.kb.glossary.length,
        entities: this.kb.entities?.length ?? 0,
      },
      items: hits.slice(start, start + pageSize),
      elapsedMs: roundMs(this.clock.now() - started),
    };
  }

  async legacyCompare(params: ReplLegacyCompareParams): Promise<ReplLegacyCompareResult> {
    const started = this.clock.now();
    if (!this.gt6LegacyConfig || !this.gt6EnDoc) {
      return {
        sourceKeys: 0,
        runs: [],
        allOutputsIdentical: true,
        elapsedMs: roundMs(this.clock.now() - started),
      };
    }

    const engines: LegacyEngineKind[] = params.engines?.length ? params.engines : ['pattern', 'stream', 'forward'];
    const entries =
      params.maxKeys !== undefined && params.maxKeys > 0
        ? this.gt6EnDoc.entries.slice(0, params.maxKeys)
        : this.gt6EnDoc.entries;
    const fallbackEntries = this.gt6FallbackDoc?.entries ?? [];

    const runs: ReplLegacyCompareItem[] = [];
    let firstHash: string | undefined;

    for (const engine of engines) {
      const t0 = this.clock.now();
      const res = runLegacyEngine(this.gt6LegacyConfig, entries, fallbackEntries, {
        engine,
        ...(params.maxSearchSteps !== undefined ? { maxSearchSteps: params.maxSearchSteps } : {}),
      });
      const totalMs = roundMs(this.clock.now() - t0);
      const outputHash = await hashOutput(this.hash, res.output);
      if (firstHash === undefined) firstHash = outputHash;

      runs.push({
        engine,
        resolvedEngine: res.resolvedEngine,
        ...(res.fallbackReason ? { fallbackReason: res.fallbackReason } : {}),
        compileMs: roundMs(res.compileTimings?.totalMs ?? 0),
        generateMs: roundMs(res.timings.totalMs),
        totalMs,
        outputKeys: res.stats.outputKeys,
        unknownKeys: res.stats.unknownKeys,
        conflictKeys: res.stats.conflictKeys,
        matchedKeys: res.stats.matchedKeys,
        outputHash,
        parityWithFirst: outputHash === firstHash,
      });
    }

    return {
      sourceKeys: entries.length,
      runs,
      allOutputsIdentical: runs.every((r) => r.parityWithFirst),
      elapsedMs: roundMs(this.clock.now() - started),
    };
  }

  private ensureCompiledTemplate(): CompiledProject | undefined {
    if (!this.gt6LegacyConfig) return undefined;
    if (!this.gt6CompiledTemplate) {
      this.gt6CompiledTemplate = compileConfig(this.gt6LegacyConfig);
    }
    return this.gt6CompiledTemplate;
  }

  private selectedAddons(enabledIds: readonly string[]): Gt6AddonLayer[] {
    const out: Gt6AddonLayer[] = [];
    for (const id of enabledIds) {
      const entry = this.gt6Addons.get(id);
      if (entry) {
        out.push({
          name: id,
          entries: entry.doc.map,
          eraNormalize: entry.info.eraNormalize,
        });
      }
    }
    return out;
  }

  private resolveMaterialDescriptor(matId: string): Gt6ceMaterialDescriptor {
    const lower = matId.toLowerCase();
    if (this.kb) {
      for (const m of this.kb.materials) {
        const hitCe = m.keys.gt6ce?.some((k) => k === `material.gt6ce.${lower}`);
        const hitGt6 = m.keys.gt6?.some((k) => k.slice('gt.material.'.length).toLowerCase() === lower);
        if (hitCe || hitGt6 || m.id.replaceAll('-', '') === lower) {
          const sourceName =
            m.keys.gt6?.find((k) => k.startsWith('gt.material.'))?.slice('gt.material.'.length) ??
            m.en.canonical.replace(/\s+/g, '');
          return {
            id: lower,
            sourceName,
            displayNameFallback: m.en.canonical,
            isWood: m.category === 'wood',
            isStone: m.category === 'rock',
            isPolymer: m.id === 'rubber' || m.id === 'plastic' || m.id === 'silicone',
            isNativeMetal:
              m.category === 'element' &&
              Boolean(m.traits?.includes('metal')) &&
              !m.traits?.includes('radioactive') &&
              m.states.includes('solid'),
            isParticle: m.category === 'particle',
          };
        }
      }
    }
    return {
      id: lower,
      sourceName: matId.charAt(0).toUpperCase() + matId.slice(1),
      displayNameFallback: matId,
    };
  }

  private computeGt6ceCounts(): { batchCount: number; miscCount: number } {
    const base = this.gt6ceLangs.get('zh_cn') ?? this.gt6ceLangs.get('en_us');
    if (!base) return { batchCount: 0, miscCount: 0 };
    let batchCount = 0;
    let miscCount = 0;
    for (const [key, val] of Object.entries(base)) {
      if (classifyGt6ceKey(key, val, { storage: base, kb: this.kb }) === 'batch') batchCount++;
      else miscCount++;
    }
    return { batchCount, miscCount };
  }

  private ensureGt6ceView(localeRaw: LocaleCode): CachedGt6ceView {
    const locale = normalizeLocaleCode(localeRaw);
    if (this.gt6ceViewCache?.cacheKey === locale) return this.gt6ceViewCache;

    const enStorage = this.gt6ceLangs.get('en_us') ?? {};
    const targetStorage = this.gt6ceLangs.get(locale) ?? this.gt6ceLangs.get('zh_cn') ?? enStorage;
    const allKeys = new Set<string>([...Object.keys(enStorage), ...Object.keys(targetStorage)]);

    const rows: ReplEntryRow[] = [];
    let batchCount = 0;
    let miscCount = 0;
    let aliasCount = 0;

    for (const key of allKeys) {
      const value = Object.hasOwn(targetStorage, key) ? targetStorage[key]! : (enStorage[key] ?? '');
      const en = Object.hasOwn(enStorage, key) ? enStorage[key]! : '';
      const entryKind = classifyGt6ceKey(key, value || en, { storage: targetStorage, kb: this.kb });
      if (entryKind === 'batch') batchCount++;
      else miscCount++;

      const isSlot =
        key.startsWith('material.gt6ce.') && (key.endsWith('.ore') || key.endsWith('.dust') || key.endsWith('.rock'));
      const isDomainTpl =
        key.endsWith('.wood') ||
        key.endsWith('.stone') ||
        key.endsWith('.native') ||
        key.endsWith('.polymer') ||
        key.endsWith('.fuel');
      const hasAlias = isSlot || isDomainTpl || (key.startsWith('oredict.') && !key.startsWith('oredict.prefix.'));
      if (hasAlias) aliasCount++;

      const layer = key.startsWith('material.gt6ce.')
        ? isSlot
          ? 'material-slot'
          : 'material'
        : key.startsWith('oredict.') && !key.startsWith('oredict.prefix.')
          ? 'static-override'
          : entryKind === 'batch'
            ? 'template'
            : 'static';
      const ruleId = isSlot
        ? 'gt6ce:material-slot'
        : isDomainTpl
          ? 'gt6ce:domain-template'
          : layer === 'static-override'
            ? 'gt6ce:static-oredict-override'
            : entryKind === 'batch'
              ? 'gt6ce:template'
              : 'gt6ce:static-direct';

      rows.push({
        key,
        en,
        value,
        entryKind,
        layer,
        ruleId,
        eraChanged: false,
        hasAlias,
      });
    }

    this.gt6ceViewCache = { cacheKey: locale, rows, batchCount, miscCount, aliasCount };
    return this.gt6ceViewCache;
  }

  private ensureGt6View(
    localeRaw: LocaleCode,
    region: string | undefined,
    era: EraProfileId,
    enabledAddons: readonly string[],
  ): CachedGt6View {
    const sortedAddons = [...enabledAddons].sort();
    const cacheKey = `${normalizeLocaleCode(localeRaw)}|${region ?? ''}|${era}|${sortedAddons.join(',')}`;
    if (this.gt6ViewCache?.cacheKey === cacheKey) return this.gt6ViewCache;

    if (!this.gt6EnDoc) {
      return { cacheKey, rows: [], batchCount: 0, miscCount: 0, eraChangedCount: 0, aliasCount: 0 };
    }

    const addons = this.selectedAddons(sortedAddons);
    const addonKeyOwner = new Map<string, string>();
    for (const addon of addons) {
      for (const k of addon.entries.keys()) {
        const nk = k.startsWith('S:') ? k : `S:${k}`;
        if (!addonKeyOwner.has(nk)) addonKeyOwner.set(nk, addon.name);
      }
    }

    const rows: ReplEntryRow[] = [];
    let batchCount = 0;
    let miscCount = 0;
    let eraChangedCount = 0;
    let aliasCount = 0;

    if (this.kb) {
      const activeRes = generateGt6Lang(this.kb, this.gt6EnDoc.entries, {
        era,
        locale: localeRaw,
        ...(region ? { region } : {}),
        overlayMap: this.gt6OverlayDoc?.map,
        addonMaps: addons,
        templateConfig: this.gt6LegacyConfig,
        fallbackLegacyMap: this.gt6FallbackDoc?.map,
      });
      const canonicalEra: EraProfileId = this.kb.mojangEras?.canonicalEra ?? 'mc-1.20.1+';
      const canonicalRes =
        era === canonicalEra && !region
          ? activeRes
          : generateGt6Lang(this.kb, this.gt6EnDoc.entries, {
              era: canonicalEra,
              locale: localeRaw,
              overlayMap: this.gt6OverlayDoc?.map,
              addonMaps: addons,
              templateConfig: this.gt6LegacyConfig,
              fallbackLegacyMap: this.gt6FallbackDoc?.map,
            });

      const directKbKeys = new Set<string>();
      const entityKeys = new Set<string>();
      for (const m of this.kb.materials) for (const k of m.keys.gt6 ?? []) directKbKeys.add(k);
      for (const g of this.kb.glossary) for (const k of g.keys?.gt6 ?? []) directKbKeys.add(k);
      for (const e of this.kb.entities ?? []) for (const k of e.keys.gt6 ?? []) entityKeys.add(k);

      const zhDomain = isChineseLocale(region ?? localeRaw);
      const regionVariantMaterials = new Set<string>();
      if (region) {
        for (const m of this.kb.materials) {
          if (m.zh.regionVariants?.[region] || m.locales?.[normalizeLocaleCode(region)]) {
            for (const k of m.keys.gt6 ?? []) regionVariantMaterials.add(k);
          }
        }
      }

      for (const [key, value] of activeRes.output) {
        const rawKey = key.startsWith('S:') ? key.slice(2) : key;
        const en = this.gt6EnDoc.map.get(key) ?? '';
        const canonicalValue = canonicalRes.output.get(key);
        const eraChanged = canonicalValue !== undefined && canonicalValue !== value;
        if (eraChanged) eraChangedCount++;

        const addonId =
          !this.gt6EnDoc.map.has(key) && !this.gt6OverlayDoc?.map.has(key) ? addonKeyOwner.get(key) : undefined;
        let entryKind: EntryOriginKind;
        let layer: string;
        let ruleId: string;

        if (addonId) {
          entryKind = 'misc';
          layer = 'addon';
          ruleId = `gt6:addon:${addonId}`;
        } else if (activeRes.unknown.has(key)) {
          entryKind = 'misc';
          layer = 'unknown';
          ruleId = 'gt6:unknown';
        } else if (entityKeys.has(rawKey)) {
          entryKind = 'misc';
          layer = 'direct-kb';
          ruleId = 'gt6:direct-kb-entity';
        } else if (directKbKeys.has(rawKey) || rawKey.startsWith('gt.material.') || rawKey.startsWith('itemGroup.')) {
          entryKind = 'batch';
          layer = directKbKeys.has(rawKey) ? 'direct-kb' : 'derived-kb';
          ruleId = directKbKeys.has(rawKey) ? 'gt6:direct-kb' : 'gt6:derived';
        } else if (rawKey.startsWith('oredict.') && !rawKey.startsWith('oredict.prefix.')) {
          entryKind = 'batch';
          layer = 'oredict-synthesis';
          ruleId = 'gt6:oredict';
        } else if (this.gt6OverlayDoc?.map.has(key) || this.gt6OverlayDoc?.map.has(rawKey)) {
          entryKind = 'misc';
          layer = 'overlay';
          ruleId = rawKey.startsWith('written.book.') ? 'gt6:overlay-book' : 'gt6:overlay-static';
        } else {
          entryKind = 'batch';
          layer = 'legacy-pattern';
          ruleId = 'gt6:legacy-pattern';
        }

        const hasAlias =
          regionVariantMaterials.has(rawKey) ||
          isSpecialAliasRule(ruleId) ||
          (zhDomain &&
            rawKey.startsWith('oredict.') &&
            (rawKey.includes('Pyrite') ||
              rawKey.includes('Talc') ||
              rawKey.includes('Paper') ||
              rawKey.includes('Rubber') ||
              rawKey.includes('Acacia') ||
              rawKey.includes('Oak') ||
              rawKey.includes('AncientDebris') ||
              rawKey.includes('Sugar')));
        if (hasAlias) aliasCount++;

        if (entryKind === 'batch') batchCount++;
        else miscCount++;

        rows.push({
          key,
          en,
          value,
          entryKind,
          layer,
          ruleId,
          ...(addonId ? { addonId } : {}),
          eraChanged,
          hasAlias,
          ...(canonicalValue !== undefined ? { canonicalValue } : {}),
        });
      }
    } else {
      // 无 KB 时直接呈现原始英文条目
      for (const entry of this.gt6EnDoc.entries) {
        miscCount++;
        rows.push({
          key: entry.key,
          en: entry.value,
          value: entry.value,
          entryKind: 'misc',
          layer: 'raw',
          ruleId: 'gt6:raw',
          eraChanged: false,
          hasAlias: false,
        });
      }
    }

    this.gt6ViewCache = { cacheKey, rows, batchCount, miscCount, eraChangedCount, aliasCount };
    return this.gt6ViewCache;
  }
}
