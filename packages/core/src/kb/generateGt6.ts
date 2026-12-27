/**
 * 知识库驱动的多目标 GT6（1.7.10）汉化生成器（#53）。
 *
 * 四层确定性优先级：
 * 1. 知识库直连键（`materials.jsonl` / `glossary.jsonl` / `entities.jsonl` 的 `keys.gt6`）；
 * 2. 声明式矿辞键合成（解析 `oredict.<Prefix><Material>`，覆盖全部母岩矿石含 36 个外模组门控前缀与 6.17.07 矿名特例）；
 * 3. 知识库注词的结构化模板（复用 `project.jsonc` 机器/石头/方块/流体模板，槽位词表以知识库材料规范名为准）；
 * 4. 1.7.10 专属静态覆盖层（`corpus/gt6-1.7.10/overlay.lang`），并可按需附加冻结第三方附属叠加层（`addons/*.lang`）。
 *
 * 全程受 `#52` Mojang 时期档位（`mc-1.7.10` / `mc-1.12.2` / `mc-1.20.1+`）统一约束，无 `node:*` 依赖。
 */
import { compileConfig } from '../compile-config.ts';
import { generateFromEntries } from '../engine/apply.ts';
import type { ProjectConfigV2 } from '../types/config.ts';
import type { LangEntry } from '../types/lang.ts';
import { applyEraProfile, auditEraConsistency, normalizeToEraProfile, type EraAuditHit } from './era.ts';
import type { EraProfileId, GlossaryRecord, KnowledgeBase, MaterialRecord, MojangErasConfig } from './types.ts';

/** 1.7.10 GT6 全部原生宿岩矿石前缀 → 规范中文（mc-1.20.1+ 基准，由 #52 档位自动转 1.7.10）。 */
const HOSTED_ORE_LABELS: Readonly<Record<string, { host: string; template?: string }>> = {
  oreVanillastone: { host: '' },
  oreAndesite: { host: '安山岩' },
  oreBasalt: { host: '玄武岩' },
  oreBedrock: { host: '基岩' },
  oreBetweenstone: { host: '交错石' },
  oreBlackgranite: { host: '黑花岗岩' },
  oreBlackstone: { host: '黑石' },
  oreBlueschist: { host: '蓝片岩' },
  oreCallisto: { host: '木卫四' },
  oreCeres: { host: '谷神星' },
  oreDarkprismarine: { host: '暗海晶石' },
  oreDeadrock: { host: '死岩' },
  oreDeepslate: { host: '深板岩' },
  oreDeimos: { host: '火卫二' },
  oreDiorite: { host: '闪长岩' },
  oreEndstone: { host: '末地' },
  oreEris: { host: '阋神星' },
  oreEuropa: { host: '木卫二' },
  oreGanymede: { host: '木卫三' },
  oreGneiss: { host: '片麻岩' },
  oreGranite: { host: '花岗岩' },
  oreGravel: { host: '沙砾' },
  oreGrayschist: { host: '灰片岩' },
  oreGreenschist: { host: '绿片岩' },
  oreHolystone: { host: '圣石' },
  oreIapetus: { host: '土卫八' },
  oreIo: { host: '木卫一' },
  oreJupiter: { host: '木星' },
  oreKepler22b: { host: '开普勒-22b' },
  oreKimberlite: { host: '金伯利岩' },
  oreKomatiite: { host: '科马提岩' },
  oreLimestone: { host: '石灰岩' },
  oreLivingrock: { host: '活石' },
  oreMarble: { host: '大理岩' },
  oreMars: { host: '火星' },
  oreMercury: { host: '水星' },
  oreMoon: { host: '月球' },
  oreNeptune: { host: '海王星' },
  oreNetherrack: { host: '下界' },
  oreOberon: { host: '天卫四' },
  orePhobos: { host: '火卫一' },
  orePinkschist: { host: '粉片岩' },
  orePitstone: { host: '渊岩' },
  orePluto: { host: '冥王星' },
  orePrismarine: { host: '海晶石' },
  oreQuartzite: { host: '石英岩' },
  oreRedgranite: { host: '红花岗岩' },
  oreRedsand: { host: '红沙', template: '红沙{ore}' },
  oreRhea: { host: '土卫五' },
  oreSand: { host: '沙', template: '{ore}矿沙' },
  oreSandstone: { host: '砂岩' },
  oreSaturn: { host: '土星' },
  oreSiltstone: { host: '粉砂岩' },
  oreSoulsand: { host: '灵魂沙' },
  oreSpace: { host: '太空' },
  oreTitan: { host: '土卫六' },
  oreTitania: { host: '天卫三' },
  oreTriton: { host: '海卫一' },
  oreUmberstone: { host: '暗棕岩' },
  oreUranus: { host: '天王星' },
  oreVenus: { host: '金星' },
};

/** `MT.Empty` 与固定例外 `oredict.*` 译文（mc-1.20.1+ 基准）。 */
const OREDICT_EXACT_OVERRIDES: Readonly<Record<string, string>> = {
  'oredict.chemtubeEmpty': '空玻璃管',
  'oredict.arrowGtWoodEmpty': '无头木箭',
  'oredict.arrowGtPlasticEmpty': '无头塑料箭',
  'oredict.bulletGtSmallEmpty': '小型弹壳',
  'oredict.bulletGtMediumEmpty': '中型弹壳',
  'oredict.bulletGtLargeEmpty': '大型弹壳',
  'oredict.rockGtStone': '石块',
  'oredict.rockGtNetherrack': '下界岩块',
  'oredict.rockGtEndstone': '末地石块',
  'oredict.dustWheat': '面粉',
  'oredict.dustSmallWheat': '小堆面粉',
  'oredict.dustTinyWheat': '一小撮面粉',
  'oredict.dustDiv72Wheat': '1/72堆面粉',
  'oredict.platePaper': '纸板',
  'oredict.plateDoublePaper': '双层纸板',
  'oredict.plateTriplePaper': '三层纸板',
  'oredict.plateQuadruplePaper': '四层纸板',
  'oredict.plateQuintuplePaper': '五层纸板',
  'oredict.plateDensePaper': '致密纸板',
  'oredict.plateTinyPaper': '小纸板',
  'oredict.crateGtRawEmpty': '未知矿石小板条箱',
  'oredict.crateGt64RawEmpty': '未知矿石板条箱',
  'oredict.blockRawEmpty': '未知矿石块',
};

/** 系统命名元素三字母词根表（与 IUPAC / GT6 `MT` 保持一致）。 */
const SYSTEMATIC_DIGIT_ZH: Readonly<Record<string, string>> = {
  n: '零',
  u: '一',
  b: '二',
  t: '三',
  q: '四',
  p: '五',
  h: '六',
  s: '七',
  o: '八',
  e: '九',
};

export interface GenerateGt6Options {
  era?: EraProfileId;
  overlayMap?: ReadonlyMap<string, string>;
  addonMaps?: ReadonlyArray<{ name: string; entries: ReadonlyMap<string, string> }>;
  templateConfig?: ProjectConfigV2;
  /** 可选参考词典（如既有译文），仅在显式提供时作为未命中兜底，默认关闭。 */
  fallbackLegacyMap?: ReadonlyMap<string, string>;
}

export interface GenerateGt6Stats {
  sourceKeys: number;
  outputKeys: number;
  directKb: number;
  oredictSynthesized: number;
  templateMatched: number;
  overlayMatched: number;
  addonAppended: number;
  unknownKeys: number;
  eraAuditViolations: number;
}

export interface GenerateGt6Result {
  output: Map<string, string>;
  unknown: Set<string>;
  stats: GenerateGt6Stats;
  eraAuditHits: EraAuditHit[];
}

function stripS(key: string): string {
  return key.startsWith('S:') ? key.slice(2) : key;
}

function unwrapForgePropertyName(key: string): string {
  const raw = stripS(key);
  return raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
}

/**
 * 对齐 Forge `Configuration`（Java `TreeMap<String, Property>` / `String.compareTo`）的字典序：
 * 按剥离 `S:` 与外层引号 `"` 后的属性名 UTF-16 码点顺序排序。
 */
export function compareGt6LangKeys(a: string, b: string): number {
  const propA = unwrapForgePropertyName(a);
  const propB = unwrapForgePropertyName(b);
  if (propA < propB) return -1;
  if (propA > propB) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function applyEra(text: string, era: EraProfileId, eras?: MojangErasConfig): string {
  return eras === undefined ? text : applyEraProfile(text, era, eras);
}

function normalizeEra(text: string, era: EraProfileId, eras?: MojangErasConfig): string {
  return eras === undefined ? text : normalizeToEraProfile(text, era, eras);
}

function applyDedup(materialZh: string, dedupSuffix?: readonly string[]): string {
  if (!dedupSuffix || dedupSuffix.length === 0) return materialZh;
  for (const suffix of dedupSuffix) {
    if (materialZh.endsWith(suffix) && materialZh.length > suffix.length) {
      return materialZh.slice(0, -suffix.length);
    }
  }
  return materialZh;
}

function renderPattern(patternZh: string, materialZh: string, dedupSuffix?: readonly string[]): string {
  const stem = applyDedup(materialZh, dedupSuffix);
  return patternZh.replaceAll('{mat}', stem);
}

const SYSTEMATIC_ROOT_DIGIT: Readonly<Record<string, string>> = {
  nil: '零',
  un: '一',
  bi: '二',
  tri: '三',
  quad: '四',
  pent: '五',
  hex: '六',
  sept: '七',
  oct: '八',
  enn: '九',
};

function resolveSystematicElementZh(matInternal: string): string | undefined {
  // 1. 3 字母 IUPAC 符号缩写（如 Uue / Ubn）
  const abbr = matInternal.match(/^([Uubtqphsoe])([nubtqphsoe])([nubtqphsoe])$/i);
  if (abbr) {
    const a = SYSTEMATIC_DIGIT_ZH[abbr[1]!.toLowerCase()];
    const b = SYSTEMATIC_DIGIT_ZH[abbr[2]!.toLowerCase()];
    const c = SYSTEMATIC_DIGIT_ZH[abbr[3]!.toLowerCase()];
    if (a && b && c) return `${a}${b}${c}号元素`;
  }
  // 2. 完整 IUPAC 拉丁系统名（如 Unbinilium / Ununennium / Bibibium）
  const lower = matInternal.toLowerCase();
  if (lower.endsWith('ium') && lower.length >= 6) {
    const stem = lower.slice(0, -3);
    const roots = ['quad', 'pent', 'sept', 'nil', 'tri', 'hex', 'oct', 'enn', 'un', 'bi'];
    let pos = 0;
    const digits: string[] = [];
    while (pos < stem.length && digits.length < 3) {
      let matched = false;
      for (const root of roots) {
        if (stem.startsWith(root, pos)) {
          digits.push(SYSTEMATIC_ROOT_DIGIT[root]!);
          pos += root.length;
          matched = true;
          break;
        }
        // 处理 bi+ium -> bium / tri+ium -> trium / enn+nil -> ennil 的省略尾字母
        if (
          pos + root.length - 1 === stem.length &&
          (root === 'bi' || root === 'tri') &&
          stem.startsWith(root[0]!, pos)
        ) {
          // 仅匹配完整词根，忽略此分支
        }
      }
      if (!matched) {
        // 兼容 bi+ium 截去末尾 i（如 Unbi+ium -> unbium）与 tri+ium 截去末尾 i（untr+ium -> untrium）
        if (digits.length === 2 && stem.slice(pos) === 'b') {
          digits.push('二');
          pos = stem.length;
          matched = true;
        } else if (digits.length === 2 && stem.slice(pos) === 'tr') {
          digits.push('三');
          pos = stem.length;
          matched = true;
        } else if (stem.startsWith('en', pos) && stem.startsWith('nil', pos + 2)) {
          digits.push('九');
          pos += 2;
          matched = true;
        }
      }
      if (!matched) break;
    }
    if (digits.length === 3 && pos === stem.length) {
      return `${digits.join('')}号元素`;
    }
  }
  return undefined;
}

interface KbIndexes {
  directGt6: Map<string, string>;
  materialByInternal: Map<string, MaterialRecord>;
  materialZhByInternal: Map<string, string>;
  materialZhBySymbol: Map<string, string>;
  materialOreAliasByInternal: Map<string, string>;
  prefixByInternal: Map<string, GlossaryRecord>;
  sortedPrefixNames: string[];
  materialZhByEnLower: Map<string, string>;
}

function buildKbIndexes(kb: KnowledgeBase): KbIndexes {
  const directGt6 = new Map<string, string>();
  const materialByInternal = new Map<string, MaterialRecord>();
  const materialZhByInternal = new Map<string, string>();
  const materialZhBySymbol = new Map<string, string>();
  const materialOreAliasByInternal = new Map<string, string>();
  const materialZhByEnLower = new Map<string, string>();

  for (const mat of kb.materials) {
    materialZhByEnLower.set(mat.en.canonical.toLowerCase(), mat.zh.canonical);
    for (const alias of mat.en.aliases ?? []) {
      const lower = alias.toLowerCase();
      if (!materialZhByEnLower.has(lower)) materialZhByEnLower.set(lower, mat.zh.canonical);
    }
    if (mat.category === 'element') {
      const sym = mat.symbol?.gt6 ?? mat.symbol?.gt6ce;
      if (sym && /^[A-Z][a-z]?$/.test(sym) && !materialZhBySymbol.has(sym)) {
        materialZhBySymbol.set(sym, mat.zh.canonical);
      }
    }
    for (const key of mat.keys.gt6 ?? []) {
      directGt6.set(key, mat.zh.canonical);
      if (key.startsWith('gt.material.')) {
        const internal = key.slice('gt.material.'.length);
        materialByInternal.set(internal, mat);
        materialZhByInternal.set(internal, mat.zh.canonical);
      }
    }
    // 记录 9 个显式矿物别名词槽（如 pyrite.ore -> 金、talc.ore -> 皂石）
    for (const key of mat.keys.gt6ce ?? []) {
      if (key.startsWith('material.gt6ce.') && key.endsWith('.ore')) {
        const baseId = key.slice('material.gt6ce.'.length, -'.ore'.length);
        for (const gt6Key of mat.keys.gt6 ?? []) {
          if (gt6Key.startsWith('gt.material.')) {
            const internal = gt6Key.slice('gt.material.'.length);
            if (internal.toLowerCase() === baseId) {
              materialOreAliasByInternal.set(internal, mat.zh.canonical);
            }
          }
        }
      }
    }
  }

  const prefixByInternal = new Map<string, GlossaryRecord>();
  for (const term of kb.glossary) {
    for (const key of term.keys?.gt6 ?? []) {
      directGt6.set(key, term.zh.canonical);
      if (key.startsWith('oredict.prefix.')) {
        prefixByInternal.set(key.slice('oredict.prefix.'.length), term);
      }
    }
  }

  for (const entity of kb.entities ?? []) {
    for (const key of entity.keys.gt6 ?? []) {
      if (!directGt6.has(key)) {
        directGt6.set(key, entity.zh.canonical);
      }
    }
  }

  const allPrefixNames = new Set<string>([...prefixByInternal.keys(), ...Object.keys(HOSTED_ORE_LABELS)]);
  const sortedPrefixNames = [...allPrefixNames].sort((a, b) => b.length - a.length || a.localeCompare(b));

  return {
    directGt6,
    materialByInternal,
    materialZhByInternal,
    materialZhBySymbol,
    materialOreAliasByInternal,
    prefixByInternal,
    sortedPrefixNames,
    materialZhByEnLower,
  };
}

function resolveMaterialNameZh(
  matInternal: string,
  idx: KbIndexes,
): { zh: string; record?: MaterialRecord } | undefined {
  const direct = idx.materialZhByInternal.get(matInternal);
  if (direct !== undefined) {
    return { zh: direct, record: idx.materialByInternal.get(matInternal) };
  }
  if (matInternal === 'Empty') {
    return { zh: '未知' };
  }
  // 派生族：Anti<Mat> -> 反<Mat>
  if (matInternal.startsWith('Anti') && matInternal.length > 4) {
    const base = resolveMaterialNameZh(matInternal.slice(4), idx);
    if (base !== undefined) return { zh: `反${base.zh}`, record: base.record };
  }
  // 派生族：Any<Mat> -> 任意<Mat>
  if (matInternal.startsWith('Any') && matInternal.length > 3) {
    const rest = matInternal.slice(3);
    if (rest === 'Phosphorus') return { zh: '任意磷' };
    const base = resolveMaterialNameZh(rest, idx);
    if (base !== undefined) return { zh: `任意${base.zh}`, record: base.record };
  }
  // 派生族：带质量数同位素（如 Uranium235 / Am241 -> 铀-235 / 镅-241）
  const iso = matInternal.match(/^([A-Za-z]+?)(\d{1,3})$/);
  if (iso) {
    const base = idx.materialZhByInternal.get(iso[1]!) ?? idx.materialZhBySymbol.get(iso[1]!);
    if (base !== undefined) return { zh: `${base}-${iso[2]!}`, record: idx.materialByInternal.get(iso[1]!) };
  }
  // 派生族：系统命名元素
  const sys = resolveSystematicElementZh(matInternal);
  if (sys !== undefined) return { zh: sys };

  return undefined;
}

function synthesizeOredictZh(rawKey: string, enVal: string, idx: KbIndexes): string | undefined {
  const exactOverride = OREDICT_EXACT_OVERRIDES[rawKey];
  if (exactOverride !== undefined) return exactOverride;

  if (!rawKey.startsWith('oredict.') || rawKey.startsWith('oredict.prefix.')) return undefined;
  const rest = rawKey.slice('oredict.'.length);

  let prefixName: string | undefined;
  for (const candidate of idx.sortedPrefixNames) {
    if (!rest.startsWith(candidate)) continue;
    const nextChar = rest.charAt(candidate.length);
    if (nextChar === '' || (nextChar >= 'A' && nextChar <= 'Z') || (nextChar >= '0' && nextChar <= '9')) {
      prefixName = candidate;
      break;
    }
  }
  if (prefixName === undefined) return undefined;
  const matInternal = rest.slice(prefixName.length);
  if (matInternal.length === 0) return undefined;

  // 1. MT.Empty 矿石系特殊兜底
  if (matInternal === 'Empty') {
    if (prefixName in HOSTED_ORE_LABELS || prefixName.startsWith('ore')) {
      return '未知矿石';
    }
    if (prefixName.startsWith('crushed') || prefixName.startsWith('dustImpure') || prefixName.startsWith('dustPure')) {
      const term = idx.prefixByInternal.get(prefixName);
      if (term?.pattern?.zh) return renderPattern(term.pattern.zh, '未知', term.dedupSuffix);
    }
  }

  // 2. 6.17.07 等上游矿石别名特例：若英文明确写为 Corrundum Ore / Diamond Ore / Fossil 等不同基底矿名
  const isOreFamily =
    prefixName in HOSTED_ORE_LABELS ||
    prefixName === 'oreRaw' ||
    prefixName === 'oreSmall' ||
    prefixName === 'blockRaw' ||
    prefixName === 'crateGtRaw' ||
    prefixName === 'crateGt64Raw' ||
    prefixName.startsWith('crushed');

  let effectiveMatZh: string | undefined;
  if (isOreFamily) {
    if (enVal.includes('Corrundum Ore')) effectiveMatZh = '刚玉';
    else if (enVal.includes('Diamond Ore') && matInternal !== 'Diamond') effectiveMatZh = '钻石';
    else if (enVal.includes('Fossil') && matInternal === 'Bone') effectiveMatZh = '化石';
    else if (enVal.includes('Soapstone') && matInternal === 'Talc') effectiveMatZh = '皂石';
    else if (enVal.includes('Gold Ore') && matInternal === 'Pyrite') effectiveMatZh = '金';
  }

  const resolvedMat = resolveMaterialNameZh(matInternal, idx);
  if (effectiveMatZh === undefined) {
    if (resolvedMat === undefined) return undefined;
    effectiveMatZh = resolvedMat.zh;
  }

  // 3. 宿岩矿石前缀（含 36 个外模组门控前缀）
  const hosted = HOSTED_ORE_LABELS[prefixName];
  if (hosted !== undefined) {
    if (enVal === 'Unidentified Ore' || enVal === 'Schrödingers Ore') {
      return enVal === 'Schrödingers Ore' ? '薛定谔的矿石' : '未知矿石';
    }
    if (enVal === 'Ancient Debris') return '远古残骸';
    if (effectiveMatZh === '化石') {
      return hosted.host ? `${hosted.host}化石` : '化石';
    }
    const baseOre = effectiveMatZh.endsWith('矿') ? `${effectiveMatZh}石` : `${effectiveMatZh}矿石`;
    if (hosted.template !== undefined) {
      return hosted.template.replaceAll(
        '{ore}',
        effectiveMatZh.endsWith('矿') ? effectiveMatZh.slice(0, -1) : effectiveMatZh,
      );
    }
    return hosted.host ? `${hosted.host}${baseOre}` : baseOre;
  }

  // 4. 常规 glossary.jsonl 构词前缀模板
  const term = idx.prefixByInternal.get(prefixName);
  if (term === undefined) return undefined;

  // 处理木材域特化（与 GT6CE MaterialNameResolver 保持一致）
  const isWood = resolvedMat?.record?.category === 'wood';
  if (isWood) {
    if (prefixName === 'dust') return `${effectiveMatZh}浆`;
    if (prefixName === 'dustSmall') return `小堆${effectiveMatZh}浆`;
    if (prefixName === 'dustTiny') return `一小撮${effectiveMatZh}浆`;
    if (prefixName === 'dustDiv72') return `1/72堆${effectiveMatZh}浆`;
    if (prefixName === 'plate') return `${effectiveMatZh}板`;
    if (prefixName === 'stick') return `${effectiveMatZh}棍`;
    if (prefixName === 'stickLong') return `长${effectiveMatZh}棍`;
  }

  // 粗矿原矿特例：Native <Mat> Ore -> 粗原生<Mat>
  if (prefixName === 'oreRaw') {
    if (enVal.startsWith('Big Chunks of Ancient Debris')) return '大块远古残骸';
    if (enVal.includes('Native ')) return `粗原生${applyDedup(effectiveMatZh, ['矿'])}`;
    return `粗${effectiveMatZh}`;
  }
  if (prefixName === 'crateGtRaw') return `${effectiveMatZh}矿小板条箱`;
  if (prefixName === 'crateGt64Raw') return `${effectiveMatZh}矿板条箱`;
  if (prefixName === 'blockRaw') return `${applyDedup(effectiveMatZh, ['矿'])}原矿块`;

  if (term.pattern?.zh) {
    return renderPattern(term.pattern.zh, effectiveMatZh, term.dedupSuffix);
  }
  return `${effectiveMatZh}${term.zh.canonical}`;
}

/** 将知识库最新材料规范名注入 `project.jsonc` 副本的词典组，消除 1.7.10 模板里的历史旧材料名漂移。 */
function injectKbMaterialsIntoTemplateConfig(baseConfig: ProjectConfigV2, idx: KbIndexes): ProjectConfigV2 {
  const cloned = structuredClone(baseConfig);
  const materialGroupNames = new Set([
    'material',
    'materialPositive',
    'materialPowder',
    'entityMaterial',
    'gem',
    'metal',
    'wood',
    'stone',
    'rock',
    'fluid',
    'materialProductWoodType',
  ]);
  for (const generator of cloned.generators) {
    if (!generator.group || !materialGroupNames.has(generator.group) || !generator.dict) continue;
    for (const [enKey, oldVal] of Object.entries(generator.dict)) {
      if (typeof oldVal !== 'string') continue;
      const kbZh = idx.materialZhByEnLower.get(enKey.toLowerCase());
      if (kbZh !== undefined && kbZh !== oldVal) {
        generator.dict[enKey] = kbZh;
      }
    }
  }
  return cloned;
}

/**
 * 知识库驱动生成 GT6（1.7.10）中文语言表。
 */
export function generateGt6Lang(
  knowledgeBase: KnowledgeBase,
  sourceEntries: readonly LangEntry[],
  options: GenerateGt6Options = {},
): GenerateGt6Result {
  const era: EraProfileId = options.era ?? 'mc-1.7.10';
  const eras = knowledgeBase.mojangEras;
  const idx = buildKbIndexes(knowledgeBase);

  const output = new Map<string, string>();
  const unresolved: LangEntry[] = [];

  let directKb = 0;
  let oredictSynthesized = 0;
  let templateMatched = 0;
  let overlayMatched = 0;

  // Pass 1 & 2: Direct KB keys + itemGroup.<prefix> + derived gt.material.* + Declarative Oredict synthesis
  for (const entry of sourceEntries) {
    if (entry.value === '') {
      output.set(entry.key, '');
      overlayMatched++;
      continue;
    }
    const rawKey = stripS(entry.key);
    const direct = idx.directGt6.get(rawKey);
    if (direct !== undefined) {
      output.set(entry.key, applyEra(direct, era, eras));
      directKb++;
      continue;
    }

    if (rawKey.startsWith('itemGroup.')) {
      const prefixTerm = idx.prefixByInternal.get(rawKey.slice('itemGroup.'.length));
      if (prefixTerm !== undefined) {
        output.set(entry.key, applyEra(prefixTerm.zh.canonical, era, eras));
        directKb++;
        continue;
      }
    }

    if (rawKey.startsWith('gt.material.')) {
      const derivedMat = resolveMaterialNameZh(rawKey.slice('gt.material.'.length), idx);
      if (derivedMat !== undefined) {
        output.set(entry.key, applyEra(derivedMat.zh, era, eras));
        directKb++;
        continue;
      }
    }

    if (rawKey.startsWith('oredict.')) {
      const synth = synthesizeOredictZh(rawKey, entry.value, idx);
      if (synth !== undefined) {
        output.set(entry.key, applyEra(synth, era, eras));
        oredictSynthesized++;
        continue;
      }
    }

    unresolved.push(entry);
  }

  // Pass 3: KB-augmented structural templates for remaining non-oredict templated keys
  const stillUnresolved: LangEntry[] = [];
  if (unresolved.length > 0 && options.templateConfig !== undefined) {
    const augmented = injectKbMaterialsIntoTemplateConfig(options.templateConfig, idx);
    const compiled = compileConfig(augmented);
    const templateRes = generateFromEntries(compiled, unresolved, []);
    for (const entry of unresolved) {
      if (!templateRes.unknown.has(entry.key)) {
        const val = templateRes.output.get(entry.key);
        if (val !== undefined) {
          output.set(entry.key, normalizeEra(val, era, eras));
          templateMatched++;
          continue;
        }
      }
      stillUnresolved.push(entry);
    }
  } else {
    stillUnresolved.push(...unresolved);
  }

  // Pass 4: 1.7.10 overlay (tooltips, drinks, lang, books) + optional fallback
  const unknown = new Set<string>();
  const overlayMap = options.overlayMap;
  for (const entry of stillUnresolved) {
    const rawKey = stripS(entry.key);
    const fromOverlay = overlayMap?.get(entry.key) ?? overlayMap?.get(rawKey);
    if (fromOverlay !== undefined) {
      // written.book.* 书页按原文保留，其余走双向时期档位归一化
      const finalVal = rawKey.startsWith('written.book.') ? fromOverlay : normalizeEra(fromOverlay, era, eras);
      output.set(entry.key, finalVal);
      overlayMatched++;
      continue;
    }

    const fromLegacy = options.fallbackLegacyMap?.get(entry.key) ?? options.fallbackLegacyMap?.get(rawKey);
    if (fromLegacy !== undefined) {
      output.set(entry.key, normalizeEra(fromLegacy, era, eras));
      overlayMatched++;
      continue;
    }

    output.set(entry.key, entry.value);
    unknown.add(entry.key);
  }

  // Pass 4b: 附加 overlay 中仅在安装特定第三方 mod 时由 GT6 本体注册的条件兼容键（如 BC 触发器、GC/EP 矿石元块、暮色战利品表）
  if (overlayMap !== undefined) {
    for (const [overlayKey, overlayVal] of overlayMap) {
      const normalizedKey = overlayKey.startsWith('S:') ? overlayKey : `S:${overlayKey}`;
      if (!output.has(normalizedKey)) {
        const rawKey = stripS(normalizedKey);
        const finalVal = rawKey.startsWith('written.book.') ? overlayVal : normalizeEra(overlayVal, era, eras);
        output.set(normalizedKey, finalVal);
        overlayMatched++;
      }
    }
  }

  // Pass 5: Optional frozen third-party addon overlays (GT6 core keys always win)
  let addonAppended = 0;
  for (const addon of options.addonMaps ?? []) {
    for (const [addonKey, addonVal] of addon.entries) {
      const normalizedKey = addonKey.startsWith('S:') ? addonKey : `S:${addonKey}`;
      if (!output.has(normalizedKey)) {
        output.set(normalizedKey, addonVal);
        addonAppended++;
      }
    }
  }

  // Audit era consistency on non-book, non-unknown core entries
  let eraAuditHits: EraAuditHit[] = [];
  if (eras !== undefined) {
    const auditTarget: Record<string, string> = {};
    for (const entry of sourceEntries) {
      if (unknown.has(entry.key)) continue;
      const rawKey = stripS(entry.key);
      if (rawKey.startsWith('written.book.')) continue;
      const val = output.get(entry.key);
      if (val !== undefined) auditTarget[rawKey] = val;
    }
    eraAuditHits = auditEraConsistency(auditTarget, era, eras);
  }

  const sortedOutput = new Map<string, string>(
    [...output.entries()].sort(([keyA], [keyB]) => compareGt6LangKeys(keyA, keyB)),
  );
  const sortedUnknown = new Set<string>([...unknown].sort(compareGt6LangKeys));

  return {
    output: sortedOutput,
    unknown: sortedUnknown,
    stats: {
      sourceKeys: sourceEntries.length,
      outputKeys: sortedOutput.size,
      directKb,
      oredictSynthesized,
      templateMatched,
      overlayMatched,
      addonAppended,
      unknownKeys: sortedUnknown.size,
      eraAuditViolations: eraAuditHits.length,
    },
    eraAuditHits,
  };
}
