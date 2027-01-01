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
import type { CompiledProject } from '../engine/compile.ts';
import { testEntry } from '../engine/entryTest.ts';
import { createTimer } from '../engine/timing.ts';
import type { EntryTestResult } from '../types/api.ts';
import type { ProjectConfigV2 } from '../types/config.ts';
import type { LangEntry } from '../types/lang.ts';
import type { TimingReport } from '../types/timing.ts';
import {
  applyEraProfile,
  applyEraProfileWithTrace,
  auditEraConsistency,
  normalizeToEraProfile,
  normalizeToEraProfileWithTrace,
  type EraAuditHit,
  type EraTransformTrace,
} from './era.ts';
import {
  isChineseLocale,
  normalizeLocaleCode,
  resolveLocalizedDedupSuffix,
  resolveLocalizedPattern,
  resolveLocalizedTerm,
} from './locale.ts';
import type {
  EntityRecord,
  EntryOriginKind,
  EraProfileId,
  GlossaryRecord,
  KnowledgeBase,
  LocaleCode,
  MaterialRecord,
  MojangErasConfig,
} from './types.ts';

/** 1.7.10 宿岩矿石前缀兜底表（仅保留未收录于 `glossary.jsonl` 的 4 个遗留别称；其余全部直接读取 `glossary.jsonl`）。 */
const FALLBACK_HOSTED_ORE_PATTERNS: Readonly<Record<string, string>> = {
  oreGranite: '花岗岩{mat}矿石',
  orePrismarine: '海晶石{mat}矿石',
  oreRedsand: '{mat}矿石红矿沙',
  oreSoulsand: '灵魂沙{mat}矿石',
};

/** 历史 IUPAC 系统临时名 → 已正式命名元素内部名（用于 112–118 号元素及其 `Anti*` 派生）。 */
const IUPAC_NAMED_ELEMENT_ALIASES: Readonly<Record<string, string>> = {
  Ununbium: 'Copernicium',
  Ununtrium: 'Nihonium',
  Ununquadium: 'Flerovium',
  Ununpentium: 'Moscovium',
  Ununhexium: 'Livermorium',
  Ununseptium: 'Tennessine',
  Ununoctium: 'Oganesson',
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
  'oredict.rockGtAncientDebris': '远古残骸',
  'oredict.platePaper': '纸板',
  'oredict.plateDoublePaper': '两重纸板',
  'oredict.plateTriplePaper': '三重纸板',
  'oredict.plateQuadruplePaper': '四重纸板',
  'oredict.plateQuintuplePaper': '五重纸板',
  'oredict.plateDensePaper': '致密纸板',
  'oredict.plateTinyPaper': '纸屑',
  'oredict.foilPlastic': '薄塑料板',
  'oredict.foilRubber': '薄橡胶片',
  'oredict.gemChippedIce': '碎冰块',
  'oredict.gemFlawedIce': '中型冰块',
  'oredict.gemChippedSugar': '方糖',
  'oredict.ingotSteeleaf': '钢叶',
  'oredict.ingotAncientDebris': '远古残骸废料',
  'oredict.ingotHotAncientDebris': '热远古残骸',
  'oredict.ingotDoubleAncientDebris': '双重远古残骸',
  'oredict.ingotTripleAncientDebris': '三重远古残骸',
  'oredict.ingotQuadrupleAncientDebris': '四重远古残骸',
  'oredict.ingotQuintupleAncientDebris': '五重远古残骸',
  'oredict.blockIngotAncientDebris': '远古残骸块',
  'oredict.crateGtIngotAncientDebris': '远古残骸小板条箱',
  'oredict.crateGt64IngotAncientDebris': '远古残骸板条箱',
  'oredict.ingotPeatBituminous': '沥青泥炭砖',
  'oredict.ingotDoublePeatBituminous': '双重沥青泥炭砖',
  'oredict.ingotTriplePeatBituminous': '三重沥青泥炭砖',
  'oredict.ingotQuadruplePeatBituminous': '四重沥青泥炭砖',
  'oredict.ingotQuintuplePeatBituminous': '五重沥青泥炭砖',
  'oredict.blockIngotPeatBituminous': '沥青泥炭砖块',
  'oredict.crateGtIngotPeatBituminous': '沥青泥炭砖小板条箱',
  'oredict.crateGt64IngotPeatBituminous': '沥青泥炭砖板条箱',
  'oredict.blockGemFluix': '福鲁伊克斯水晶块',
  'oredict.crateGtGemFluix': '福鲁伊克斯水晶小板条箱',
  'oredict.crateGt64GemFluix': '福鲁伊克斯水晶板条箱',
  'oredict.plantGtBerryEmerald': 'Bobs-Yer-Uncle-莓',
  'oredict.plantGtBlossomGold': '金光花',
  'oredict.plantGtBlossomIron': '铁叶草',
  'oredict.plantGtBlossomLead': '铅叶子',
  'oredict.plantGtBlossomMint': '薄荷叶',
  'oredict.plantGtBlossomSilver': '银叶子',
  'oredict.plantGtBlossomSteeleaf': '钢叶',
  'oredict.crateGtRawEmpty': '未知矿石小板条箱',
  'oredict.crateGt64RawEmpty': '未知矿石板条箱',
  'oredict.blockRawEmpty': '未知矿石块',
};

/** 粉系专用基底名（覆盖 7 联形态：`dust` / `dustSmall` / `dustTiny` / `dustDiv72` / `blockDust` / `crateGt*Dust`）。 */
const DUST_SPECIAL_STEMS: Readonly<Record<string, string>> = {
  Wheat: '面粉',
  Almond: '碎杏仁',
  Hazelnut: '碎榛子',
  Peanut: '碎花生',
  Pistachio: '碎开心果',
  AncientDebris: '远古残骸废料粉',
  Barley: '大麦面粉',
  Corn: '玉米面粉',
  Ceramic: '干黏土粉',
  Ice: '碎冰',
  Paper: '纸屑',
  PepperBlack: '黑胡椒末',
  Potato: '土豆泥',
  Rice: '米粒',
  Tofu: '豆腐末',
  MeatRaw: '肉末',
  MeatCooked: '熟肉末',
  MeatRotten: '烂肉末',
  FishRaw: '鱼肉',
  FishCooked: '熟鱼肉',
  FishRotten: '烂鱼肉',
  MarsSand: '火星草皮',
  Sylvite: '岩盐',
  Peridot: '橄榄石粉末',
  Bakelite: '电木粉末',
  Fireleaf: '炙热钢叶粉末',
  HardPlastic: '硬塑料粉末',
  PVC: '聚氯乙烯粉末',
  Teflon: '聚四氟乙烯粉末',
  InfusedAir: '风之粉末',
  InfusedBalance: '平衡粉末',
  InfusedDull: '枯竭粉末',
  InfusedEarth: '地之粉末',
  InfusedEntropy: '混沌粉末',
  InfusedFire: '火之粉末',
  InfusedOrder: '秩序粉末',
  InfusedVis: '魔力粉末',
  InfusedWater: '水之粉末',
};

/** 粉系天然不加「粉」尾字的散粒/灰/蜡/砂类材料（与 6.17.06 一致）。 */
const DUST_BARE_MATERIALS: ReadonlySet<string> = new Set([
  'ArcaneAshes',
  'ArcaneCompound',
  'Ashes',
  'Asphalt',
  'Bark',
  'BasalticMineralSand',
  'BlackEndSand',
  'DarkAshes',
  'GarnetSand',
  'GraniticMineralSand',
  'IodineSalt',
  'MoonTurf',
  'OilSand',
  'QuartzSand',
  'RareEarth',
  'RedSand',
  'Salt',
  'Sand',
  'SluiceSand',
  'Soulsand',
  'Tallow',
  'Vermiculite',
  'VolcanicAshes',
  'Wax',
  'WaxAmnesic',
  'WaxBee',
  'WaxMagic',
  'WaxParaffin',
  'WaxPlant',
  'WaxSoulful',
  'WhiteEndSand',
]);

/** 宿岩矿石英文不含 `Ore`、直接以砂/土/蛭石本身命名的材料。 */
const BARE_HOSTED_ORE_MATERIALS: ReadonlySet<string> = new Set([
  'BasalticMineralSand',
  'GarnetSand',
  'GraniticMineralSand',
  'OilSand',
  'QuartzSand',
  'RareEarth',
  'Vermiculite',
]);

/** `ingot` 槽位以「条（Bar）」呈现的食品材料（块/板条箱延续 `条`）。 */
const BAR_INGOT_MATERIALS: ReadonlySet<string> = new Set(['Cheese', 'Chocolate', 'Tofu']);

/** 系统命名元素字母 → 数字表（对齐 IUPAC / 6.17.06 `119号元素(Uue)` 风格）。 */
const SYSTEMATIC_DIGIT_NUM: Readonly<Record<string, string>> = {
  n: '0',
  u: '1',
  b: '2',
  t: '3',
  q: '4',
  p: '5',
  h: '6',
  s: '7',
  o: '8',
  e: '9',
};

export interface Gt6AddonLayer {
  name: string;
  entries: ReadonlyMap<string, string>;
  /** 是否对附属冻结层执行时期归一化（默认 `true`，`written.book.*` 始终跳过）。 */
  eraNormalize?: boolean;
}

export interface GenerateGt6Options {
  era?: EraProfileId;
  /** 目标语种（默认 `zh_cn`；支持 `zh_tw`、`ja_jp`、`en_us` 等）。 */
  locale?: LocaleCode;
  /** 可选地区变体（如 `zh_tw` / `zh_hk`），优先消费 `locales[region]` 与 `zh.regionVariants[region]`。 */
  region?: string;
  overlayMap?: ReadonlyMap<string, string>;
  addonMaps?: ReadonlyArray<Gt6AddonLayer>;
  templateConfig?: ProjectConfigV2;
  /** 可选已预编译的 Pass 3 模板自动机（供批量/重复调用 `explainGt6Key` 复用，避免每次重编译）。 */
  compiledTemplate?: CompiledProject;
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
  timings?: TimingReport;
}

export type Gt6ResolutionLayer =
  | 'direct-kb'
  | 'derived-kb'
  | 'oredict-synthesis'
  | 'legacy-pattern'
  | 'overlay'
  | 'addon'
  | 'fallback'
  | 'unknown';

export interface Gt6KeyExplanation {
  key: string;
  rawKey: string;
  value: string;
  finalValue: string;
  locale: string;
  era: EraProfileId;
  entryKind: EntryOriginKind;
  layer: Gt6ResolutionLayer;
  ruleId: string;
  kbRecord?: {
    kind: 'material' | 'glossary' | 'entity';
    id: string;
    en: string;
    zh: string;
    admission?: string;
  };
  prefixRecord?: {
    id: string;
    prefixName: string;
    pattern?: string;
    dedupSuffix?: readonly string[];
  };
  materialInternal?: string;
  oreAliasRule?: string;
  dedupApplied?: string;
  eraDiff?: EraTransformTrace & { bypassedBook?: boolean };
  patternTrace?: EntryTestResult;
  addonName?: string;
  notes: string[];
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

function applyEra(text: string, era: EraProfileId, eras: MojangErasConfig | undefined, locale: string): string {
  return eras === undefined ? text : applyEraProfile(text, era, eras, locale);
}

function normalizeEra(text: string, era: EraProfileId, eras: MojangErasConfig | undefined, locale: string): string {
  return eras === undefined ? text : normalizeToEraProfile(text, era, eras, locale);
}

function applyDedupWithInfo(
  materialText: string,
  dedupSuffix?: readonly string[],
): { stem: string; stripped?: string } {
  if (!dedupSuffix || dedupSuffix.length === 0) return { stem: materialText };
  for (const suffix of dedupSuffix) {
    if (materialText.endsWith(suffix) && materialText.length > suffix.length) {
      return { stem: materialText.slice(0, -suffix.length), stripped: suffix };
    }
  }
  return { stem: materialText };
}

function renderPatternWithInfo(
  patternText: string,
  materialText: string,
  dedupSuffix?: readonly string[],
): { text: string; dedupApplied?: string } {
  const { stem, stripped } = applyDedupWithInfo(materialText, dedupSuffix);
  return {
    text: patternText.replaceAll('{mat}', stem),
    ...(stripped !== undefined ? { dedupApplied: stripped } : {}),
  };
}

const SYSTEMATIC_ROOT_INFO: Readonly<Record<string, { digit: string; letter: string }>> = {
  nil: { digit: '0', letter: 'n' },
  un: { digit: '1', letter: 'u' },
  bi: { digit: '2', letter: 'b' },
  tri: { digit: '3', letter: 't' },
  quad: { digit: '4', letter: 'q' },
  pent: { digit: '5', letter: 'p' },
  hex: { digit: '6', letter: 'h' },
  sept: { digit: '7', letter: 's' },
  oct: { digit: '8', letter: 'o' },
  enn: { digit: '9', letter: 'e' },
};

function resolveSystematicElementZh(matInternal: string): string | undefined {
  // 1. 3 字母 IUPAC 符号缩写（如 Uue / Ubn -> 119号元素(Uue)）
  const abbr = matInternal.match(/^([Uubtqphsoe])([nubtqphsoe])([nubtqphsoe])$/i);
  if (abbr) {
    const l1 = abbr[1]!.toLowerCase();
    const l2 = abbr[2]!.toLowerCase();
    const l3 = abbr[3]!.toLowerCase();
    const d1 = SYSTEMATIC_DIGIT_NUM[l1];
    const d2 = SYSTEMATIC_DIGIT_NUM[l2];
    const d3 = SYSTEMATIC_DIGIT_NUM[l3];
    if (d1 && d2 && d3) {
      const sym = `${l1.toUpperCase()}${l2}${l3}`;
      return `${d1}${d2}${d3}号元素(${sym})`;
    }
  }
  // 2. 完整 IUPAC 拉丁系统名（如 Unbinilium / Ununennium / Bibibium -> 120号元素(Ubn)）
  const lower = matInternal.toLowerCase();
  if (lower.endsWith('ium') && lower.length >= 6) {
    const stem = lower.slice(0, -3);
    const roots = ['quad', 'pent', 'sept', 'nil', 'tri', 'hex', 'oct', 'enn', 'un', 'bi'];
    let pos = 0;
    const digits: string[] = [];
    const letters: string[] = [];
    while (pos < stem.length && digits.length < 3) {
      let matched = false;
      for (const root of roots) {
        if (stem.startsWith(root, pos)) {
          const info = SYSTEMATIC_ROOT_INFO[root]!;
          digits.push(info.digit);
          letters.push(info.letter);
          pos += root.length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        // 兼容 bi+ium 截去末尾 i（如 Unbi+ium -> unbium）与 tri+ium 截去末尾 i（untr+ium -> untrium）
        if (digits.length === 2 && stem.slice(pos) === 'b') {
          digits.push('2');
          letters.push('b');
          pos = stem.length;
          matched = true;
        } else if (digits.length === 2 && stem.slice(pos) === 'tr') {
          digits.push('3');
          letters.push('t');
          pos = stem.length;
          matched = true;
        } else if (stem.startsWith('en', pos) && stem.startsWith('nil', pos + 2)) {
          digits.push('9');
          letters.push('e');
          pos += 2;
          matched = true;
        }
      }
      if (!matched) break;
    }
    if (digits.length === 3 && pos === stem.length) {
      const sym = `${letters[0]!.toUpperCase()}${letters[1]!}${letters[2]!}`;
      return `${digits.join('')}号元素(${sym})`;
    }
  }
  return undefined;
}

interface PrefixTrieNode {
  children: Map<string, PrefixTrieNode>;
  prefixName?: string;
}

function buildPrefixTrie(prefixNames: Iterable<string>): PrefixTrieNode {
  const root: PrefixTrieNode = { children: new Map() };
  for (const name of prefixNames) {
    let node = root;
    for (let i = 0; i < name.length; i++) {
      const ch = name[i]!;
      let next = node.children.get(ch);
      if (!next) node.children.set(ch, (next = { children: new Map() }));
      node = next;
    }
    node.prefixName = name;
  }
  return root;
}

/** O(len(prefix)) 在前缀 Trie 上查找最长且后接大写字母/数字边界的矿辞前缀。 */
function matchOredictPrefix(rest: string, root: PrefixTrieNode): string | undefined {
  let node: PrefixTrieNode | undefined = root;
  let best: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    node = node.children.get(rest[i]!);
    if (!node) break;
    if (node.prefixName !== undefined) {
      const nextChar = rest.charAt(i + 1);
      if (nextChar === '' || (nextChar >= 'A' && nextChar <= 'Z') || (nextChar >= '0' && nextChar <= '9')) {
        best = node.prefixName;
      }
    }
  }
  return best;
}

interface DirectKbEntry {
  text: string;
  kind: 'material' | 'glossary' | 'entity';
  record: MaterialRecord | GlossaryRecord | EntityRecord;
}

interface KbIndexes {
  locale: string;
  region?: string;
  zhDomain: boolean;
  directGt6: Map<string, DirectKbEntry>;
  materialByInternal: Map<string, MaterialRecord>;
  materialTextByInternal: Map<string, string>;
  materialTextBySymbol: Map<string, string>;
  materialOreAliasByInternal: Map<string, string>;
  prefixByInternal: Map<string, GlossaryRecord>;
  prefixTrie: PrefixTrieNode;
  materialTextByEnLower: Map<string, string>;
}

function buildKbIndexes(kb: KnowledgeBase, localeRaw?: LocaleCode, region?: string): KbIndexes {
  const locale = normalizeLocaleCode(region ?? localeRaw);
  const zhDomain = isChineseLocale(locale);
  const termOptions = { locale: localeRaw ?? 'zh_cn', ...(region ? { region } : {}) };

  const directGt6 = new Map<string, DirectKbEntry>();
  const materialByInternal = new Map<string, MaterialRecord>();
  const materialTextByInternal = new Map<string, string>();
  const materialTextBySymbol = new Map<string, string>();
  const materialOreAliasByInternal = new Map<string, string>();
  const materialTextByEnLower = new Map<string, string>();

  const fallbackElementBySymbol = new Map<string, string>();
  for (const mat of kb.materials) {
    const resolvedText = resolveLocalizedTerm(mat, termOptions).text;
    materialTextByEnLower.set(mat.en.canonical.toLowerCase(), resolvedText);
    for (const alias of mat.en.aliases ?? []) {
      const lower = alias.toLowerCase();
      if (!materialTextByEnLower.has(lower)) materialTextByEnLower.set(lower, resolvedText);
    }
    if (mat.category === 'element') {
      const sym = mat.symbol?.gt6 ?? mat.symbol?.gt6ce;
      if (sym && /^[A-Z][a-z]?$/.test(sym)) {
        // 优先正式活跃单质（避免 legacy-only 别称如 uran/columbium/gregorium 抢占 U/Nb/Tc 符号）
        const isLegacyOnly = mat.targets?.gt6ce === 'legacy-only';
        if (!isLegacyOnly && !materialTextBySymbol.has(sym)) {
          materialTextBySymbol.set(sym, resolvedText);
        } else if (!fallbackElementBySymbol.has(sym)) {
          fallbackElementBySymbol.set(sym, resolvedText);
        }
      }
    }
    for (const key of mat.keys.gt6 ?? []) {
      directGt6.set(key, { text: resolvedText, kind: 'material', record: mat });
      if (key.startsWith('gt.material.')) {
        const internal = key.slice('gt.material.'.length);
        materialByInternal.set(internal, mat);
        materialTextByInternal.set(internal, resolvedText);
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
              materialOreAliasByInternal.set(internal, resolvedText);
            }
          }
        }
      }
    }
  }

  const prefixByInternal = new Map<string, GlossaryRecord>();
  for (const term of kb.glossary) {
    const resolvedText = resolveLocalizedTerm(term, termOptions).text;
    for (const key of term.keys?.gt6 ?? []) {
      directGt6.set(key, { text: resolvedText, kind: 'glossary', record: term });
      if (key.startsWith('oredict.prefix.')) {
        prefixByInternal.set(key.slice('oredict.prefix.'.length), term);
      }
    }
  }

  for (const entity of kb.entities ?? []) {
    const resolvedText = resolveLocalizedTerm(entity, termOptions).text;
    for (const key of entity.keys.gt6 ?? []) {
      if (!directGt6.has(key)) {
        directGt6.set(key, { text: resolvedText, kind: 'entity', record: entity });
      }
    }
  }

  for (const [sym, text] of fallbackElementBySymbol) {
    if (!materialTextBySymbol.has(sym)) {
      materialTextBySymbol.set(sym, text);
    }
  }

  const allPrefixNames = new Set<string>([...prefixByInternal.keys(), ...Object.keys(FALLBACK_HOSTED_ORE_PATTERNS)]);
  const prefixTrie = buildPrefixTrie(allPrefixNames);

  return {
    locale,
    ...(region ? { region } : {}),
    zhDomain,
    directGt6,
    materialByInternal,
    materialTextByInternal,
    materialTextBySymbol,
    materialOreAliasByInternal,
    prefixByInternal,
    prefixTrie,
    materialTextByEnLower,
  };
}

interface ResolvedMaterialResult {
  text: string;
  ruleId: string;
  record?: MaterialRecord;
}

function resolveMaterialName(matInternal: string, idx: KbIndexes): ResolvedMaterialResult | undefined {
  const direct = idx.materialTextByInternal.get(matInternal);
  if (direct !== undefined) {
    return { text: direct, ruleId: 'gt6:material-direct', record: idx.materialByInternal.get(matInternal) };
  }
  const namedIupacAlias = IUPAC_NAMED_ELEMENT_ALIASES[matInternal];
  if (namedIupacAlias !== undefined) {
    const mapped = idx.materialTextByInternal.get(namedIupacAlias);
    if (mapped !== undefined) {
      return {
        text: mapped,
        ruleId: 'gt6:iupac-named-alias',
        record: idx.materialByInternal.get(namedIupacAlias),
      };
    }
  }
  if (matInternal === 'AntiElectron') {
    const positron = idx.materialTextByInternal.get('Positron');
    return {
      text: positron ?? (idx.zhDomain ? '正电子' : 'Positron'),
      ruleId: 'gt6:derived-anti-electron',
      record: idx.materialByInternal.get('Positron'),
    };
  }
  if (matInternal === 'Empty') {
    return { text: idx.zhDomain ? '空' : 'Empty', ruleId: 'gt6:sentinel-empty' };
  }
  if (matInternal === 'NULL') {
    return { text: idx.zhDomain ? '无' : 'NULL', ruleId: 'gt6:sentinel-null' };
  }
  // 派生族：Anti<Mat> -> 反<Mat>
  if (matInternal.startsWith('Anti') && matInternal.length > 4) {
    const base = resolveMaterialName(matInternal.slice(4), idx);
    if (base !== undefined) {
      return {
        text: idx.zhDomain ? `反${base.text}` : `Anti-${base.text}`,
        ruleId: 'gt6:derived-anti',
        record: base.record,
      };
    }
  }
  // 派生族：Any<Mat> -> 任意<Mat>
  if (matInternal.startsWith('Any') && matInternal.length > 3) {
    const rest = matInternal.slice(3);
    if (idx.zhDomain) {
      if (rest === 'Phosphorus') return { text: '任意磷', ruleId: 'gt6:derived-any' };
      if (rest === 'CoalCarbon') return { text: '任意碳', ruleId: 'gt6:derived-any' };
      if (rest === 'IronSteel') return { text: '任意钢', ruleId: 'gt6:derived-any' };
      if (rest === 'IronOrSteel') return { text: '任意铁', ruleId: 'gt6:derived-any' };
      if (rest === 'TreatedWood') return { text: '任意防腐木', ruleId: 'gt6:derived-any' };
    }
    const base = resolveMaterialName(rest, idx);
    if (base !== undefined) {
      return {
        text: idx.zhDomain ? `任意${base.text}` : `Any ${base.text}`,
        ruleId: 'gt6:derived-any',
        record: base.record,
      };
    }
  }
  // 派生族：带质量数同位素（如 Uranium235 / Am241 -> 铀-235 / 镅-241）
  const iso = matInternal.match(/^([A-Za-z]+?)(\d{1,3})$/);
  if (iso) {
    const base = idx.materialTextByInternal.get(iso[1]!) ?? idx.materialTextBySymbol.get(iso[1]!);
    if (base !== undefined) {
      return {
        text: `${base}-${iso[2]!}`,
        ruleId: 'gt6:derived-isotope',
        record: idx.materialByInternal.get(iso[1]!),
      };
    }
  }
  // 派生族：系统命名元素
  if (idx.zhDomain) {
    const sys = resolveSystematicElementZh(matInternal);
    if (sys !== undefined) return { text: sys, ruleId: 'gt6:derived-systematic' };
  }

  return undefined;
}

interface OredictSynthesisDetail {
  text: string;
  ruleId: string;
  entryKind: EntryOriginKind;
  prefixName?: string;
  prefixRecord?: GlossaryRecord;
  matInternal?: string;
  matRecord?: MaterialRecord;
  oreAliasRule?: string;
  dedupApplied?: string;
}

function synthesizeOredictDetailed(rawKey: string, enVal: string, idx: KbIndexes): OredictSynthesisDetail | undefined {
  if (idx.zhDomain) {
    const exactOverride = OREDICT_EXACT_OVERRIDES[rawKey];
    if (exactOverride !== undefined) {
      return {
        text: exactOverride,
        ruleId: 'gt6:exact-override',
        entryKind: 'misc',
      };
    }
  }

  if (!rawKey.startsWith('oredict.') || rawKey.startsWith('oredict.prefix.')) return undefined;
  const rest = rawKey.slice('oredict.'.length);

  const prefixName = matchOredictPrefix(rest, idx.prefixTrie);
  if (prefixName === undefined) return undefined;
  const matInternal = rest.slice(prefixName.length);
  if (matInternal.length === 0) return undefined;

  const term = idx.prefixByInternal.get(prefixName);
  const makeDetail = (
    text: string,
    ruleId: string,
    extra: Partial<Pick<OredictSynthesisDetail, 'matRecord' | 'oreAliasRule' | 'dedupApplied' | 'entryKind'>> = {},
  ): OredictSynthesisDetail => ({
    text,
    ruleId,
    entryKind: extra.entryKind ?? 'batch',
    prefixName,
    ...(term ? { prefixRecord: term } : {}),
    matInternal,
    ...(extra.matRecord ? { matRecord: extra.matRecord } : {}),
    ...(extra.oreAliasRule ? { oreAliasRule: extra.oreAliasRule } : {}),
    ...(extra.dedupApplied ? { dedupApplied: extra.dedupApplied } : {}),
  });

  // 1. MT.Empty 矿石系特殊兜底（仅 Unidentified Ore 译为「未知矿石」，其余保留基底「空」）
  const isHostedOrePrefix =
    (prefixName.startsWith('ore') && prefixName !== 'oreRaw' && prefixName !== 'oreSmall') ||
    prefixName in FALLBACK_HOSTED_ORE_PATTERNS;

  if (idx.zhDomain && matInternal === 'Empty') {
    if (enVal === 'Unidentified Ore' || isHostedOrePrefix || prefixName.startsWith('ore')) {
      return makeDetail('未知矿石', 'gt6:empty-ore-unidentified');
    }
    if (enVal === 'Processed Unidentified Ore') {
      return makeDetail('处理过的未知矿石', 'gt6:empty-ore-processed');
    }
  }

  // 2. 6.17.07 等上游矿石别名特例：若英文明确写为不同基底矿名（覆盖矿石系与含矿岩石）
  const isOreFamily =
    isHostedOrePrefix ||
    prefixName === 'oreRaw' ||
    prefixName === 'oreSmall' ||
    prefixName === 'blockRaw' ||
    prefixName === 'crateGtRaw' ||
    prefixName === 'crateGt64Raw' ||
    prefixName === 'rockGt' ||
    prefixName.startsWith('crushed');

  let effectiveMatText: string | undefined;
  let oreAliasRule: string | undefined;
  if (idx.zhDomain && isOreFamily) {
    if (enVal.includes('Corrundum Ore')) {
      effectiveMatText = '刚玉';
      oreAliasRule = 'gt6:ore-alias-corrundum';
    } else if (enVal.includes('Diamond Ore') && matInternal === 'Zirconium') {
      effectiveMatText = '钻石';
      oreAliasRule = 'gt6:ore-alias-zirconium-diamond';
    } else if (enVal.includes('Fossil') && matInternal === 'Bone') {
      effectiveMatText = '化石';
      oreAliasRule = 'gt6:ore-alias-bone-fossil';
    } else if (enVal.includes('Soapstone') && matInternal === 'Talc') {
      effectiveMatText = '皂石';
      oreAliasRule = 'gt6:ore-alias-talc-soapstone';
    } else if (enVal.includes('Gold Ore') && matInternal === 'Pyrite') {
      effectiveMatText = '金';
      oreAliasRule = 'gt6:ore-alias-pyrite-gold';
    } else if (enVal.includes('Gibbsite') && matInternal === 'AluminiumHydroxide') {
      effectiveMatText = '水铝矿';
      oreAliasRule = 'gt6:ore-alias-gibbsite';
    } else if (enVal.includes('Chrysotile') && matInternal === 'Asbestos') {
      effectiveMatText = '温石棉';
      oreAliasRule = 'gt6:ore-alias-chrysotile';
    } else if (enVal.includes('Magnesite') && matInternal === 'MagnesiumCarbonate') {
      effectiveMatText = '菱镁矿';
      oreAliasRule = 'gt6:ore-alias-magnesite';
    }
  }

  const resolvedMat = resolveMaterialName(matInternal, idx);
  if (effectiveMatText === undefined) {
    if (resolvedMat === undefined) return undefined;
    effectiveMatText = resolvedMat.text;
  }
  const matRecord = resolvedMat?.record;
  const isWood = matRecord?.category === 'wood';

  // 非中文目标语种：优先用该语言在 glossary.jsonl 中声明的 pattern / canonical
  if (!idx.zhDomain) {
    if (!term) return undefined;
    const locPattern = resolveLocalizedPattern(term, { locale: idx.locale, region: idx.region });
    const locDedup = resolveLocalizedDedupSuffix(term, { locale: idx.locale, region: idx.region });
    if (locPattern !== undefined) {
      const rendered = renderPatternWithInfo(locPattern, effectiveMatText, locDedup);
      return makeDetail(rendered.text, 'gt6:glossary-locale-pattern', {
        matRecord,
        dedupApplied: rendered.dedupApplied,
      });
    }
    const locTerm = resolveLocalizedTerm(term, { locale: idx.locale, region: idx.region }).text;
    return makeDetail(`${effectiveMatText} ${locTerm}`, 'gt6:glossary-locale-concat', { matRecord });
  }

  // 3. 宿岩矿石前缀（优先读取 glossary.jsonl 裁决模板，仅对未收录遗留别称回退兜底表）
  if (isHostedOrePrefix) {
    if (enVal === 'Unidentified Ore' || enVal === 'Schrödingers Ore') {
      return makeDetail(
        enVal === 'Schrödingers Ore' ? '薛定谔的矿石' : '未知矿石',
        enVal === 'Schrödingers Ore' ? 'gt6:hosted-ore-schrodinger' : 'gt6:hosted-ore-unidentified',
        { matRecord },
      );
    }
    if (enVal === 'Ancient Debris') return makeDetail('远古残骸', 'gt6:hosted-ore-ancient-debris', { matRecord });
    if (matInternal === 'Soulsand' && enVal === 'Soulsand') {
      return makeDetail('灵魂沙', 'gt6:hosted-ore-soulsand', { matRecord });
    }
    const hostedPattern =
      (term ? resolveLocalizedPattern(term, { locale: idx.locale, region: idx.region }) : undefined) ??
      FALLBACK_HOSTED_ORE_PATTERNS[prefixName];
    if (hostedPattern !== undefined) {
      if (effectiveMatText === '化石') {
        return makeDetail(hostedPattern.replace('{mat}矿石', '化石'), 'gt6:hosted-ore-fossil', {
          matRecord,
          oreAliasRule,
        });
      }
      if (BARE_HOSTED_ORE_MATERIALS.has(matInternal) && !enVal.includes('Ore')) {
        return makeDetail(hostedPattern.replace('{mat}矿石', effectiveMatText), 'gt6:hosted-ore-bare', {
          matRecord,
          oreAliasRule,
        });
      }
      const oreMatZh = enVal.includes('Native ') ? `原生${effectiveMatText}` : effectiveMatText;
      const dedup = term ? resolveLocalizedDedupSuffix(term, { locale: idx.locale, region: idx.region }) : ['矿'];
      const rendered = renderPatternWithInfo(hostedPattern, oreMatZh, dedup ?? ['矿']);
      return makeDetail(rendered.text, 'gt6:hosted-ore', {
        matRecord,
        oreAliasRule,
        dedupApplied: rendered.dedupApplied,
      });
    }
  }

  // 4. 常规 glossary.jsonl 构词前缀模板
  if (term === undefined) return undefined;

  // 4a. 粉系 7 联形态统一基底（木材锯末 / 染料粉 / 食品 / 散粒 / 神秘时代粉末）
  const isDustFamily =
    prefixName === 'dust' ||
    prefixName === 'dustSmall' ||
    prefixName === 'dustTiny' ||
    prefixName === 'dustDiv72' ||
    prefixName === 'blockDust' ||
    prefixName === 'crateGtDust' ||
    prefixName === 'crateGt64Dust';
  if (isDustFamily || (prefixName === 'chemtube' && matInternal.startsWith('Infused'))) {
    let dustStem = DUST_SPECIAL_STEMS[matInternal];
    let dustRuleId = 'gt6:dust-special-stem';
    if (dustStem === undefined && (isWood || enVal.endsWith(' Pulp'))) {
      dustStem = `${effectiveMatText}锯末`;
      dustRuleId = 'gt6:dust-wood-pulp';
    } else if (dustStem === undefined && enVal.endsWith(' Dye')) {
      dustStem = `${effectiveMatText}染料粉`;
      dustRuleId = 'gt6:dust-dye';
    } else if (dustStem === undefined && DUST_BARE_MATERIALS.has(matInternal)) {
      dustStem = effectiveMatText;
      dustRuleId = 'gt6:dust-bare';
    }
    if (dustStem !== undefined) {
      if (prefixName === 'chemtube') return makeDetail(`${dustStem}试管`, dustRuleId, { matRecord });
      if (prefixName === 'dust') return makeDetail(dustStem, dustRuleId, { matRecord });
      if (prefixName === 'dustSmall') return makeDetail(`小堆${dustStem}`, dustRuleId, { matRecord });
      if (prefixName === 'dustTiny') return makeDetail(`小撮${dustStem}`, dustRuleId, { matRecord });
      if (prefixName === 'dustDiv72') return makeDetail(`1/72份${dustStem}`, dustRuleId, { matRecord });
      if (prefixName === 'blockDust') return makeDetail(`${dustStem}块`, dustRuleId, { matRecord });
      if (prefixName === 'crateGtDust') return makeDetail(`${dustStem}小板条箱`, dustRuleId, { matRecord });
      if (prefixName === 'crateGt64Dust') return makeDetail(`${dustStem}板条箱`, dustRuleId, { matRecord });
    }
  }

  // 4b. 木材木棍/板特化（对齐 GT6CE）
  if (isWood) {
    if (prefixName === 'plate') return makeDetail(`${effectiveMatText}板`, 'gt6:wood-form', { matRecord });
    if (prefixName === 'stick') return makeDetail(`${effectiveMatText}棍`, 'gt6:wood-form', { matRecord });
    if (prefixName === 'stickLong') return makeDetail(`长${effectiveMatText}棍`, 'gt6:wood-form', { matRecord });
  }

  // 4c. 橡胶片全族（Rubber Sheet）
  if (matInternal === 'Rubber' && enVal.includes('Rubber Sheet')) {
    if (prefixName === 'plate') return makeDetail('橡胶片', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'plateDouble') return makeDetail('双重橡胶片', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'plateTriple') return makeDetail('三重橡胶片', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'plateQuadruple') return makeDetail('四重橡胶片', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'plateQuintuple') return makeDetail('五重橡胶片', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'plateDense') return makeDetail('致密橡胶片', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'plateCurved') return makeDetail('弯曲橡胶片', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'plateTiny') return makeDetail('小块橡胶片', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'blockPlate') return makeDetail('橡胶片块', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'crateGtPlate') return makeDetail('橡胶片小板条箱', 'gt6:rubber-sheet', { matRecord });
    if (prefixName === 'crateGt64Plate') return makeDetail('橡胶片板条箱', 'gt6:rubber-sheet', { matRecord });
  }

  // 4d. 食品条块/板条箱（Cheese / Chocolate / Tofu Bar）
  if (BAR_INGOT_MATERIALS.has(matInternal)) {
    if (prefixName === 'blockIngot') return makeDetail(`${effectiveMatText}条块`, 'gt6:food-bar', { matRecord });
    if (prefixName === 'crateGtIngot') {
      return makeDetail(`${effectiveMatText}条小板条箱`, 'gt6:food-bar', { matRecord });
    }
    if (prefixName === 'crateGt64Ingot')
      return makeDetail(`${effectiveMatText}条板条箱`, 'gt6:food-bar', { matRecord });
  }

  // 4e. 石料碎石（Pebbles）/ 玻璃渣（Glass Shards）与染色纤维（String）
  if (prefixName === 'scrapGt') {
    if (enVal === 'Glass Shards') return makeDetail('玻璃渣', 'gt6:scrap-glass-shards', { matRecord });
    if (enVal.endsWith('Pebbles')) return makeDetail(`${effectiveMatText}碎石`, 'gt6:scrap-pebbles', { matRecord });
  }
  if (prefixName === 'plantGtFiber' && enVal.endsWith('String')) {
    return makeDetail(`${effectiveMatText}纤维`, 'gt6:plant-fiber-string', { matRecord });
  }

  // 4f. 地表岩石：STONE 岩石不含「含」字（#66 #P1-26），bearing Rock 保留「含」及「原生」
  if (prefixName === 'rockGt') {
    if (!enVal.includes('bearing Rock') && enVal.endsWith(' Rock')) {
      const { stem, stripped } = applyDedupWithInfo(effectiveMatText, ['岩石']);
      return makeDetail(`${stem}岩石`, 'gt6:rock-stone-bare', {
        matRecord,
        oreAliasRule,
        dedupApplied: stripped,
      });
    }
    const rockMatZh = enVal.includes('Native ') ? `原生${effectiveMatText}` : effectiveMatText;
    const rockPattern = resolveLocalizedPattern(term, { locale: idx.locale, region: idx.region }) ?? '含{mat}岩石';
    const rockDedup = resolveLocalizedDedupSuffix(term, { locale: idx.locale, region: idx.region });
    const rendered = renderPatternWithInfo(rockPattern, rockMatZh, rockDedup);
    return makeDetail(rendered.text, 'gt6:rock-bearing', {
      matRecord,
      oreAliasRule,
      dedupApplied: rendered.dedupApplied,
    });
  }

  // 4g. 贫瘠化石 / 粗矿原矿特例
  if (prefixName === 'oreSmall' && effectiveMatText === '化石') {
    return makeDetail('贫瘠化石', 'gt6:ore-small-fossil', { matRecord, oreAliasRule });
  }
  if (prefixName === 'oreRaw') {
    if (enVal.startsWith('Big Chunks of Ancient Debris')) {
      return makeDetail('大块远古残骸', 'gt6:ore-raw-ancient-debris', { matRecord });
    }
    if (enVal.includes('Native ')) {
      const { stem, stripped } = applyDedupWithInfo(effectiveMatText, ['矿']);
      return makeDetail(`粗原生${stem}`, 'gt6:ore-raw-native', {
        matRecord,
        oreAliasRule,
        dedupApplied: stripped,
      });
    }
    return makeDetail(`粗${effectiveMatText}`, 'gt6:ore-raw', { matRecord, oreAliasRule });
  }
  if (effectiveMatText === '化石') {
    if (prefixName === 'blockRaw') return makeDetail('化石块', 'gt6:fossil-raw-block', { matRecord, oreAliasRule });
    if (prefixName === 'crateGtRaw') {
      return makeDetail('化石小板条箱', 'gt6:fossil-raw-block', { matRecord, oreAliasRule });
    }
    if (prefixName === 'crateGt64Raw') {
      return makeDetail('化石板条箱', 'gt6:fossil-raw-block', { matRecord, oreAliasRule });
    }
  }

  const pattern = resolveLocalizedPattern(term, { locale: idx.locale, region: idx.region });
  const dedup = resolveLocalizedDedupSuffix(term, { locale: idx.locale, region: idx.region });
  if (pattern !== undefined) {
    const rendered = renderPatternWithInfo(pattern, effectiveMatText, dedup);
    return makeDetail(rendered.text, 'gt6:glossary-pattern', {
      matRecord,
      oreAliasRule,
      dedupApplied: rendered.dedupApplied,
    });
  }
  const termText = resolveLocalizedTerm(term, { locale: idx.locale, region: idx.region }).text;
  return makeDetail(`${effectiveMatText}${termText}`, 'gt6:glossary-concat', { matRecord, oreAliasRule });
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
      const kbText = idx.materialTextByEnLower.get(enKey.toLowerCase());
      if (kbText !== undefined && kbText !== oldVal) {
        generator.dict[enKey] = kbText;
      }
    }
  }
  return cloned;
}

/**
 * 知识库驱动生成 GT6（1.7.10）多时期/多语种语言表。
 */
export function generateGt6Lang(
  knowledgeBase: KnowledgeBase,
  sourceEntries: readonly LangEntry[],
  options: GenerateGt6Options = {},
): GenerateGt6Result {
  const timer = createTimer('generateGt6');
  const era: EraProfileId = options.era ?? 'mc-1.7.10';
  const locale = normalizeLocaleCode(options.region ?? options.locale);
  const eras = knowledgeBase.mojangEras;
  const idx = buildKbIndexes(knowledgeBase, options.locale, options.region);
  timer.mark('index');

  const output = new Map<string, string>();
  const unresolved: LangEntry[] = [];
  const auditAddonKeys: string[] = [];

  let directKb = 0;
  let oredictSynthesized = 0;
  let templateMatched = 0;
  let overlayMatched = 0;

  // Pass 1 & 2: Direct KB keys + itemGroup.<prefix> + derived gt.material.* + Declarative Oredict synthesis
  for (const entry of sourceEntries) {
    const rawKey = stripS(entry.key);
    if (entry.value === '') {
      const fromOverlay = options.overlayMap?.get(entry.key) ?? options.overlayMap?.get(rawKey);
      if (fromOverlay !== undefined && fromOverlay !== '') {
        output.set(entry.key, normalizeEra(fromOverlay, era, eras, locale));
      } else {
        output.set(entry.key, '');
      }
      overlayMatched++;
      continue;
    }
    const direct = idx.directGt6.get(rawKey);
    if (direct !== undefined) {
      let resolvedDirect = applyEra(direct.text, era, eras, locale);
      if (entry.value.endsWith(': ') && !resolvedDirect.endsWith(': ') && !resolvedDirect.endsWith(':')) {
        resolvedDirect = `${resolvedDirect}: `;
      }
      output.set(entry.key, resolvedDirect);
      directKb++;
      continue;
    }

    if (rawKey.startsWith('itemGroup.')) {
      const prefixTerm = idx.prefixByInternal.get(rawKey.slice('itemGroup.'.length));
      if (prefixTerm !== undefined) {
        const prefixText = resolveLocalizedTerm(prefixTerm, {
          locale: options.locale ?? 'zh_cn',
          region: options.region,
        }).text;
        output.set(entry.key, applyEra(prefixText, era, eras, locale));
        directKb++;
        continue;
      }
    }

    if (rawKey.startsWith('gt.material.')) {
      const derivedMat = resolveMaterialName(rawKey.slice('gt.material.'.length), idx);
      if (derivedMat !== undefined) {
        output.set(entry.key, applyEra(derivedMat.text, era, eras, locale));
        directKb++;
        continue;
      }
    }

    if (rawKey.startsWith('oredict.')) {
      const synth = synthesizeOredictDetailed(rawKey, entry.value, idx);
      if (synth !== undefined) {
        output.set(entry.key, applyEra(synth.text, era, eras, locale));
        oredictSynthesized++;
        continue;
      }
    }

    unresolved.push(entry);
  }
  timer.mark('pass12');

  // Pass 3: KB-augmented structural templates for remaining non-oredict templated keys
  const stillUnresolved: LangEntry[] = [];
  if (unresolved.length > 0 && options.templateConfig !== undefined && idx.zhDomain) {
    const augmented = injectKbMaterialsIntoTemplateConfig(options.templateConfig, idx);
    const compiled = compileConfig(augmented);
    const templateRes = generateFromEntries(compiled, unresolved, []);
    for (const entry of unresolved) {
      if (!templateRes.unknown.has(entry.key)) {
        const val = templateRes.output.get(entry.key);
        if (val !== undefined) {
          output.set(entry.key, normalizeEra(val, era, eras, locale));
          templateMatched++;
          continue;
        }
      }
      stillUnresolved.push(entry);
    }
  } else {
    stillUnresolved.push(...unresolved);
  }
  timer.mark('pass3');

  // Pass 4: 1.7.10 overlay (tooltips, drinks, lang, books) + optional fallback
  const unknown = new Set<string>();
  const overlayMap = options.overlayMap;
  for (const entry of stillUnresolved) {
    const rawKey = stripS(entry.key);
    const fromOverlay = overlayMap?.get(entry.key) ?? overlayMap?.get(rawKey);
    if (fromOverlay !== undefined) {
      // written.book.* 书页按原文保留，其余走双向时期档位归一化
      const finalVal = rawKey.startsWith('written.book.') ? fromOverlay : normalizeEra(fromOverlay, era, eras, locale);
      output.set(entry.key, finalVal);
      overlayMatched++;
      continue;
    }

    const fromLegacy = options.fallbackLegacyMap?.get(entry.key) ?? options.fallbackLegacyMap?.get(rawKey);
    if (fromLegacy !== undefined) {
      output.set(entry.key, normalizeEra(fromLegacy, era, eras, locale));
      overlayMatched++;
      continue;
    }

    output.set(entry.key, entry.value);
    unknown.add(entry.key);
  }

  // Pass 4b: 附加 overlay 中仅在安装特定第三方 mod 时由 GT6 本体注册的条件兼容键
  if (overlayMap !== undefined) {
    for (const [overlayKey, overlayVal] of overlayMap) {
      const normalizedKey = overlayKey.startsWith('S:') ? overlayKey : `S:${overlayKey}`;
      if (!output.has(normalizedKey)) {
        const rawKey = stripS(normalizedKey);
        const finalVal = rawKey.startsWith('written.book.') ? overlayVal : normalizeEra(overlayVal, era, eras, locale);
        output.set(normalizedKey, finalVal);
        overlayMatched++;
      }
    }
  }

  // Pass 5: Optional frozen third-party addon overlays (GT6 core keys always win; era-normalized by default)
  let addonAppended = 0;
  for (const addon of options.addonMaps ?? []) {
    const shouldNormalize = addon.eraNormalize !== false;
    for (const [addonKey, addonVal] of addon.entries) {
      const normalizedKey = addonKey.startsWith('S:') ? addonKey : `S:${addonKey}`;
      if (!output.has(normalizedKey)) {
        const rawKey = stripS(normalizedKey);
        const finalVal =
          shouldNormalize && !rawKey.startsWith('written.book.') ? normalizeEra(addonVal, era, eras, locale) : addonVal;
        output.set(normalizedKey, finalVal);
        if (shouldNormalize && !rawKey.startsWith('written.book.')) {
          auditAddonKeys.push(normalizedKey);
        }
        addonAppended++;
      }
    }
  }
  timer.mark('pass45');

  // Audit era consistency on non-book, non-unknown core + era-normalized addon entries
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
    for (const addonKey of auditAddonKeys) {
      const val = output.get(addonKey);
      if (val !== undefined) auditTarget[stripS(addonKey)] = val;
    }
    eraAuditHits = auditEraConsistency(auditTarget, era, eras, locale);
  }
  timer.mark('eraAudit');

  const sortedOutput = new Map<string, string>(
    [...output.entries()].sort(([keyA], [keyB]) => compareGt6LangKeys(keyA, keyB)),
  );
  const sortedUnknown = new Set<string>([...unknown].sort(compareGt6LangKeys));
  timer.mark('sort');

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
    timings: timer.finish(),
  };
}

function toKbRecordSummary(
  kind: 'material' | 'glossary' | 'entity',
  record: MaterialRecord | GlossaryRecord | EntityRecord,
): Gt6KeyExplanation['kbRecord'] {
  return {
    kind,
    id: record.id,
    en: record.en.canonical,
    zh: record.zh.canonical,
    ...('admission' in record ? { admission: record.admission } : {}),
  };
}

/**
 * 解释单条 GT6 1.7.10 语言键在知识库 4 层优先级 + 时期档位 + 附属层下的完整译文来源。
 */
export function explainGt6Key(
  knowledgeBase: KnowledgeBase,
  key: string,
  value: string,
  options: GenerateGt6Options = {},
): Gt6KeyExplanation {
  const era: EraProfileId = options.era ?? 'mc-1.7.10';
  const locale = normalizeLocaleCode(options.region ?? options.locale);
  const eras = knowledgeBase.mojangEras;
  const idx = buildKbIndexes(knowledgeBase, options.locale, options.region);
  const rawKey = stripS(key);
  const notes: string[] = [];

  const traceApplyEra = (text: string): { finalValue: string; eraDiff?: Gt6KeyExplanation['eraDiff'] } => {
    if (!eras) return { finalValue: text };
    const diff = applyEraProfileWithTrace(text, era, eras, locale);
    return { finalValue: diff.after, eraDiff: diff };
  };
  const traceNormalizeEra = (
    text: string,
    bypassBook: boolean,
  ): { finalValue: string; eraDiff?: Gt6KeyExplanation['eraDiff'] } => {
    if (!eras) return { finalValue: text };
    if (bypassBook) {
      return {
        finalValue: text,
        eraDiff: { before: text, after: text, era, skippedForLocale: false, appliedRules: [], bypassedBook: true },
      };
    }
    const diff = normalizeToEraProfileWithTrace(text, era, eras, locale);
    return { finalValue: diff.after, eraDiff: diff };
  };

  // 空英文值特殊路径
  if (value === '') {
    const fromOverlay = options.overlayMap?.get(key) ?? options.overlayMap?.get(rawKey);
    if (fromOverlay !== undefined && fromOverlay !== '') {
      const { finalValue, eraDiff } = traceNormalizeEra(fromOverlay, rawKey.startsWith('written.book.'));
      notes.push('英文源值为空，从 overlay.lang 恢复中文提示。');
      return {
        key,
        rawKey,
        value,
        finalValue,
        locale,
        era,
        entryKind: 'misc',
        layer: 'overlay',
        ruleId: 'gt6:overlay-empty-source-restore',
        ...(eraDiff ? { eraDiff } : {}),
        notes,
      };
    }
    return {
      key,
      rawKey,
      value,
      finalValue: '',
      locale,
      era,
      entryKind: 'misc',
      layer: 'overlay',
      ruleId: 'gt6:empty-value',
      notes: ['英文源值为空，保持空字符串输出。'],
    };
  }

  // Pass 1: Direct KB
  const direct = idx.directGt6.get(rawKey);
  if (direct !== undefined) {
    const { finalValue: eraVal, eraDiff } = traceApplyEra(direct.text);
    let finalValue = eraVal;
    if (value.endsWith(': ') && !finalValue.endsWith(': ') && !finalValue.endsWith(':')) {
      finalValue = `${finalValue}: `;
      notes.push('保留英文原值尾随冒号空格 ": "。');
    }
    const entryKind: EntryOriginKind = direct.kind === 'entity' ? 'misc' : 'batch';
    return {
      key,
      rawKey,
      value,
      finalValue,
      locale,
      era,
      entryKind,
      layer: 'direct-kb',
      ruleId: `gt6:direct-kb-${direct.kind}`,
      kbRecord: toKbRecordSummary(direct.kind, direct.record),
      ...(eraDiff ? { eraDiff } : {}),
      notes,
    };
  }

  if (rawKey.startsWith('itemGroup.')) {
    const prefixName = rawKey.slice('itemGroup.'.length);
    const prefixTerm = idx.prefixByInternal.get(prefixName);
    if (prefixTerm !== undefined) {
      const prefixText = resolveLocalizedTerm(prefixTerm, {
        locale: options.locale ?? 'zh_cn',
        region: options.region,
      }).text;
      const { finalValue, eraDiff } = traceApplyEra(prefixText);
      return {
        key,
        rawKey,
        value,
        finalValue,
        locale,
        era,
        entryKind: 'batch',
        layer: 'direct-kb',
        ruleId: 'gt6:item-group-prefix',
        kbRecord: toKbRecordSummary('glossary', prefixTerm),
        prefixRecord: {
          id: prefixTerm.id,
          prefixName,
          pattern: resolveLocalizedPattern(prefixTerm, { locale, region: options.region }),
          dedupSuffix: resolveLocalizedDedupSuffix(prefixTerm, { locale, region: options.region }),
        },
        ...(eraDiff ? { eraDiff } : {}),
        notes,
      };
    }
  }

  if (rawKey.startsWith('gt.material.')) {
    const matInternal = rawKey.slice('gt.material.'.length);
    const derivedMat = resolveMaterialName(matInternal, idx);
    if (derivedMat !== undefined) {
      const { finalValue, eraDiff } = traceApplyEra(derivedMat.text);
      return {
        key,
        rawKey,
        value,
        finalValue,
        locale,
        era,
        entryKind: 'batch',
        layer: 'derived-kb',
        ruleId: derivedMat.ruleId,
        materialInternal: matInternal,
        ...(derivedMat.record ? { kbRecord: toKbRecordSummary('material', derivedMat.record) } : {}),
        ...(eraDiff ? { eraDiff } : {}),
        notes,
      };
    }
  }

  // Pass 2: Declarative Oredict synthesis
  if (rawKey.startsWith('oredict.')) {
    const synth = synthesizeOredictDetailed(rawKey, value, idx);
    if (synth !== undefined) {
      const { finalValue, eraDiff } = traceApplyEra(synth.text);
      return {
        key,
        rawKey,
        value,
        finalValue,
        locale,
        era,
        entryKind: synth.entryKind,
        layer: 'oredict-synthesis',
        ruleId: synth.ruleId,
        ...(synth.matRecord ? { kbRecord: toKbRecordSummary('material', synth.matRecord) } : {}),
        ...(synth.prefixRecord && synth.prefixName
          ? {
              prefixRecord: {
                id: synth.prefixRecord.id,
                prefixName: synth.prefixName,
                pattern: resolveLocalizedPattern(synth.prefixRecord, { locale, region: options.region }),
                dedupSuffix: resolveLocalizedDedupSuffix(synth.prefixRecord, { locale, region: options.region }),
              },
            }
          : {}),
        ...(synth.matInternal ? { materialInternal: synth.matInternal } : {}),
        ...(synth.oreAliasRule ? { oreAliasRule: synth.oreAliasRule } : {}),
        ...(synth.dedupApplied ? { dedupApplied: synth.dedupApplied } : {}),
        ...(eraDiff ? { eraDiff } : {}),
        notes,
      };
    }
  }

  // Pass 3: Legacy Pattern template match (KB-injected or precompiled)
  if ((options.compiledTemplate !== undefined || options.templateConfig !== undefined) && idx.zhDomain) {
    const compiled =
      options.compiledTemplate ?? compileConfig(injectKbMaterialsIntoTemplateConfig(options.templateConfig!, idx));
    const traceRes = testEntry(compiled, key, value, new Map());
    if (traceRes.selected !== undefined) {
      const { finalValue, eraDiff } = traceNormalizeEra(traceRes.selected.target, false);
      notes.push('通过 Pass 3 知识库注词的结构化模板（pattern 自动机）命中。');
      return {
        key,
        rawKey,
        value,
        finalValue,
        locale,
        era,
        entryKind: 'batch',
        layer: 'legacy-pattern',
        ruleId: `gt6:legacy-pattern:${traceRes.selected.generator}`,
        patternTrace: traceRes,
        ...(eraDiff ? { eraDiff } : {}),
        notes,
      };
    }
  }

  // Pass 4: Overlay
  const fromOverlay = options.overlayMap?.get(key) ?? options.overlayMap?.get(rawKey);
  if (fromOverlay !== undefined) {
    const isBook = rawKey.startsWith('written.book.');
    const { finalValue, eraDiff } = traceNormalizeEra(fromOverlay, isBook);
    if (isBook) notes.push('书本页（written.book.*）按原文保留，跳过 Mojang 时期改写。');
    return {
      key,
      rawKey,
      value,
      finalValue,
      locale,
      era,
      entryKind: 'misc',
      layer: 'overlay',
      ruleId: isBook ? 'gt6:overlay-book' : 'gt6:overlay-static',
      ...(eraDiff ? { eraDiff } : {}),
      notes,
    };
  }

  // Pass 4b: Fallback legacy map
  const fromLegacy = options.fallbackLegacyMap?.get(key) ?? options.fallbackLegacyMap?.get(rawKey);
  if (fromLegacy !== undefined) {
    const { finalValue, eraDiff } = traceNormalizeEra(fromLegacy, false);
    return {
      key,
      rawKey,
      value,
      finalValue,
      locale,
      era,
      entryKind: 'misc',
      layer: 'fallback',
      ruleId: 'gt6:fallback-legacy',
      ...(eraDiff ? { eraDiff } : {}),
      notes,
    };
  }

  // Pass 5: Addons
  for (const addon of options.addonMaps ?? []) {
    const fromAddon = addon.entries.get(key) ?? addon.entries.get(rawKey);
    if (fromAddon !== undefined) {
      const shouldNormalize = addon.eraNormalize !== false;
      const isBook = rawKey.startsWith('written.book.');
      const { finalValue, eraDiff } =
        shouldNormalize && !isBook ? traceNormalizeEra(fromAddon, false) : { finalValue: fromAddon };
      notes.push(`由第三方附属冻结层 ${addon.name} 提供（核心键始终优先）。`);
      return {
        key,
        rawKey,
        value,
        finalValue,
        locale,
        era,
        entryKind: 'misc',
        layer: 'addon',
        ruleId: `gt6:addon:${addon.name}`,
        addonName: addon.name,
        ...(eraDiff ? { eraDiff } : {}),
        notes,
      };
    }
  }

  return {
    key,
    rawKey,
    value,
    finalValue: value,
    locale,
    era,
    entryKind: 'misc',
    layer: 'unknown',
    ruleId: 'gt6:unknown',
    notes: ['未命中知识库、矿辞合成、模板、覆盖层与附属层，原样保留英文并计入 unknown。'],
  };
}
