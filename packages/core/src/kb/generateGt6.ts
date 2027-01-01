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

  const fallbackElementBySymbol = new Map<string, string>();
  for (const mat of kb.materials) {
    materialZhByEnLower.set(mat.en.canonical.toLowerCase(), mat.zh.canonical);
    for (const alias of mat.en.aliases ?? []) {
      const lower = alias.toLowerCase();
      if (!materialZhByEnLower.has(lower)) materialZhByEnLower.set(lower, mat.zh.canonical);
    }
    if (mat.category === 'element') {
      const sym = mat.symbol?.gt6 ?? mat.symbol?.gt6ce;
      if (sym && /^[A-Z][a-z]?$/.test(sym)) {
        // 优先正式活跃单质（避免 legacy-only 别称如 uran/columbium/gregorium 抢占 U/Nb/Tc 符号）
        const isLegacyOnly = mat.targets?.gt6ce === 'legacy-only';
        if (!isLegacyOnly && !materialZhBySymbol.has(sym)) {
          materialZhBySymbol.set(sym, mat.zh.canonical);
        } else if (!fallbackElementBySymbol.has(sym)) {
          fallbackElementBySymbol.set(sym, mat.zh.canonical);
        }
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

  for (const [sym, zh] of fallbackElementBySymbol) {
    if (!materialZhBySymbol.has(sym)) {
      materialZhBySymbol.set(sym, zh);
    }
  }

  const allPrefixNames = new Set<string>([...prefixByInternal.keys(), ...Object.keys(FALLBACK_HOSTED_ORE_PATTERNS)]);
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
  const namedIupacAlias = IUPAC_NAMED_ELEMENT_ALIASES[matInternal];
  if (namedIupacAlias !== undefined) {
    const mapped = idx.materialZhByInternal.get(namedIupacAlias);
    if (mapped !== undefined) {
      return { zh: mapped, record: idx.materialByInternal.get(namedIupacAlias) };
    }
  }
  if (matInternal === 'AntiElectron') {
    return { zh: '正电子', record: idx.materialByInternal.get('Positron') };
  }
  if (matInternal === 'Empty') {
    return { zh: '空' };
  }
  if (matInternal === 'NULL') {
    return { zh: '无' };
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
    if (rest === 'CoalCarbon') return { zh: '任意碳' };
    if (rest === 'IronSteel') return { zh: '任意钢' };
    if (rest === 'IronOrSteel') return { zh: '任意铁' };
    if (rest === 'TreatedWood') return { zh: '任意防腐木' };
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

  // 1. MT.Empty 矿石系特殊兜底（仅 Unidentified Ore 译为「未知矿石」，其余保留基底「空」）
  const isHostedOrePrefix =
    (prefixName.startsWith('ore') && prefixName !== 'oreRaw' && prefixName !== 'oreSmall') ||
    prefixName in FALLBACK_HOSTED_ORE_PATTERNS;

  if (matInternal === 'Empty') {
    if (enVal === 'Unidentified Ore' || isHostedOrePrefix || prefixName.startsWith('ore')) {
      return '未知矿石';
    }
    if (enVal === 'Processed Unidentified Ore') {
      return '处理过的未知矿石';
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

  let effectiveMatZh: string | undefined;
  if (isOreFamily) {
    if (enVal.includes('Corrundum Ore')) effectiveMatZh = '刚玉';
    else if (enVal.includes('Diamond Ore') && matInternal === 'Zirconium') effectiveMatZh = '钻石';
    else if (enVal.includes('Fossil') && matInternal === 'Bone') effectiveMatZh = '化石';
    else if (enVal.includes('Soapstone') && matInternal === 'Talc') effectiveMatZh = '皂石';
    else if (enVal.includes('Gold Ore') && matInternal === 'Pyrite') effectiveMatZh = '金';
    else if (enVal.includes('Gibbsite') && matInternal === 'AluminiumHydroxide') effectiveMatZh = '水铝矿';
    else if (enVal.includes('Chrysotile') && matInternal === 'Asbestos') effectiveMatZh = '温石棉';
    else if (enVal.includes('Magnesite') && matInternal === 'MagnesiumCarbonate') effectiveMatZh = '菱镁矿';
  }

  const resolvedMat = resolveMaterialNameZh(matInternal, idx);
  if (effectiveMatZh === undefined) {
    if (resolvedMat === undefined) return undefined;
    effectiveMatZh = resolvedMat.zh;
  }

  const term = idx.prefixByInternal.get(prefixName);
  const isWood = resolvedMat?.record?.category === 'wood';

  // 3. 宿岩矿石前缀（优先读取 glossary.jsonl 裁决模板，仅对未收录遗留别称回退兜底表）
  if (isHostedOrePrefix) {
    if (enVal === 'Unidentified Ore' || enVal === 'Schrödingers Ore') {
      return enVal === 'Schrödingers Ore' ? '薛定谔的矿石' : '未知矿石';
    }
    if (enVal === 'Ancient Debris') return '远古残骸';
    if (matInternal === 'Soulsand' && enVal === 'Soulsand') return '灵魂沙';
    const hostedPattern = term?.pattern?.zh ?? FALLBACK_HOSTED_ORE_PATTERNS[prefixName];
    if (hostedPattern !== undefined) {
      if (effectiveMatZh === '化石') {
        return hostedPattern.replace('{mat}矿石', '化石');
      }
      if (BARE_HOSTED_ORE_MATERIALS.has(matInternal) && !enVal.includes('Ore')) {
        return hostedPattern.replace('{mat}矿石', effectiveMatZh);
      }
      const oreMatZh = enVal.includes('Native ') ? `原生${effectiveMatZh}` : effectiveMatZh;
      return renderPattern(hostedPattern, oreMatZh, term?.dedupSuffix ?? ['矿']);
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
    if (dustStem === undefined && (isWood || enVal.endsWith(' Pulp'))) {
      dustStem = `${effectiveMatZh}锯末`;
    } else if (dustStem === undefined && enVal.endsWith(' Dye')) {
      dustStem = `${effectiveMatZh}染料粉`;
    } else if (dustStem === undefined && DUST_BARE_MATERIALS.has(matInternal)) {
      dustStem = effectiveMatZh;
    }
    if (dustStem !== undefined) {
      if (prefixName === 'chemtube') return `${dustStem}试管`;
      if (prefixName === 'dust') return dustStem;
      if (prefixName === 'dustSmall') return `小堆${dustStem}`;
      if (prefixName === 'dustTiny') return `小撮${dustStem}`;
      if (prefixName === 'dustDiv72') return `1/72份${dustStem}`;
      if (prefixName === 'blockDust') return `${dustStem}块`;
      if (prefixName === 'crateGtDust') return `${dustStem}小板条箱`;
      if (prefixName === 'crateGt64Dust') return `${dustStem}板条箱`;
    }
  }

  // 4b. 木材木棍/板特化（对齐 GT6CE）
  if (isWood) {
    if (prefixName === 'plate') return `${effectiveMatZh}板`;
    if (prefixName === 'stick') return `${effectiveMatZh}棍`;
    if (prefixName === 'stickLong') return `长${effectiveMatZh}棍`;
  }

  // 4c. 橡胶片全族（Rubber Sheet）
  if (matInternal === 'Rubber' && enVal.includes('Rubber Sheet')) {
    if (prefixName === 'plate') return '橡胶片';
    if (prefixName === 'plateDouble') return '双重橡胶片';
    if (prefixName === 'plateTriple') return '三重橡胶片';
    if (prefixName === 'plateQuadruple') return '四重橡胶片';
    if (prefixName === 'plateQuintuple') return '五重橡胶片';
    if (prefixName === 'plateDense') return '致密橡胶片';
    if (prefixName === 'plateCurved') return '弯曲橡胶片';
    if (prefixName === 'plateTiny') return '小块橡胶片';
    if (prefixName === 'blockPlate') return '橡胶片块';
    if (prefixName === 'crateGtPlate') return '橡胶片小板条箱';
    if (prefixName === 'crateGt64Plate') return '橡胶片板条箱';
  }

  // 4d. 食品条块/板条箱（Cheese / Chocolate / Tofu Bar）
  if (BAR_INGOT_MATERIALS.has(matInternal)) {
    if (prefixName === 'blockIngot') return `${effectiveMatZh}条块`;
    if (prefixName === 'crateGtIngot') return `${effectiveMatZh}条小板条箱`;
    if (prefixName === 'crateGt64Ingot') return `${effectiveMatZh}条板条箱`;
  }

  // 4e. 石料碎石（Pebbles）/ 玻璃渣（Glass Shards）与染色纤维（String）
  if (prefixName === 'scrapGt') {
    if (enVal === 'Glass Shards') return '玻璃渣';
    if (enVal.endsWith('Pebbles')) return `${effectiveMatZh}碎石`;
  }
  if (prefixName === 'plantGtFiber' && enVal.endsWith('String')) {
    return `${effectiveMatZh}纤维`;
  }

  // 4f. 地表岩石：STONE 岩石不含「含」字（#66 #P1-26），bearing Rock 保留「含」及「原生」
  if (prefixName === 'rockGt') {
    if (!enVal.includes('bearing Rock') && enVal.endsWith(' Rock')) {
      return `${applyDedup(effectiveMatZh, ['岩石'])}岩石`;
    }
    const rockMatZh = enVal.includes('Native ') ? `原生${effectiveMatZh}` : effectiveMatZh;
    return renderPattern(term.pattern?.zh ?? '含{mat}岩石', rockMatZh, term.dedupSuffix);
  }

  // 4g. 贫瘠化石 / 粗矿原矿特例
  if (prefixName === 'oreSmall' && effectiveMatZh === '化石') {
    return '贫瘠化石';
  }
  if (prefixName === 'oreRaw') {
    if (enVal.startsWith('Big Chunks of Ancient Debris')) return '大块远古残骸';
    if (enVal.includes('Native ')) return `粗原生${applyDedup(effectiveMatZh, ['矿'])}`;
    return `粗${effectiveMatZh}`;
  }
  if (effectiveMatZh === '化石') {
    if (prefixName === 'blockRaw') return '化石块';
    if (prefixName === 'crateGtRaw') return '化石小板条箱';
    if (prefixName === 'crateGt64Raw') return '化石板条箱';
  }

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
    const rawKey = stripS(entry.key);
    if (entry.value === '') {
      const fromOverlay = options.overlayMap?.get(entry.key) ?? options.overlayMap?.get(rawKey);
      if (fromOverlay !== undefined && fromOverlay !== '') {
        output.set(entry.key, normalizeEra(fromOverlay, era, eras));
      } else {
        output.set(entry.key, '');
      }
      overlayMatched++;
      continue;
    }
    const direct = idx.directGt6.get(rawKey);
    if (direct !== undefined) {
      let resolvedDirect = applyEra(direct, era, eras);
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
