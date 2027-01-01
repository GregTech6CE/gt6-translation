/**
 * GT6CE 运行期多语言材料与形态名称 AST 求值器与解释器（纯 TypeScript，无 `node:*` 依赖）。
 *
 * 严格对齐 GT6CE `gregtech.engine.material.{NameExpr,NameExprEvaluator,MaterialNameResolver,TagNameTranslations}`：
 * - 4 变体不可变有限语法树：`Key` / `Material` / `Format` / `Override`；
 * - 5 个客观语义域白名单：`wood` / `stone` / `native` / `polymer` / `fuel`；
 * - 3 个材料词槽白名单：`ore` / `dust` / `rock`；
 * - 97 物品前缀 + 13 方块前缀 + 27 宿岩矿石前缀 + 标签组合器 `TagNameTranslations`；
 * - 适用于任意目标语言表 `Record<string, string>`（`en_us` / `zh_cn` / `ja_jp` 等），单键求值时间/空间均为严格 O(1)。
 */
import type { EntryOriginKind, KnowledgeBase, MaterialRecord } from '../kb/types';

export type Gt6ceSemanticDomain = 'wood' | 'stone' | 'native' | 'polymer' | 'fuel';
export type Gt6ceMaterialSlot = 'ore' | 'dust' | 'rock';

export const GT6CE_ALLOWED_DOMAINS: ReadonlySet<Gt6ceSemanticDomain> = new Set([
  'wood',
  'stone',
  'native',
  'polymer',
  'fuel',
]);

export const GT6CE_ALLOWED_SLOTS: ReadonlySet<Gt6ceMaterialSlot> = new Set(['ore', 'dust', 'rock']);

export interface Gt6ceHostSpec {
  orePrefix: string;
  hostId: string;
  hostTranslationKey: string;
  fallbackName: string;
}

export const GT6CE_ITEM_PREFIXES: ReadonlySet<string> = new Set([
  'dust',
  'dustSmall',
  'dustTiny',
  'dustDiv72',
  'crushed',
  'crushedTiny',
  'crushedPurified',
  'crushedPurifiedTiny',
  'crushedCentrifuged',
  'crushedCentrifugedTiny',
  'rockGt',
  'gemChipped',
  'gemFlawed',
  'gem',
  'gemFlawless',
  'gemExquisite',
  'gemLegendary',
  'bouleGt',
  'nugget',
  'chunkGt',
  'billet',
  'ingot',
  'ingotDouble',
  'ingotTriple',
  'ingotQuadruple',
  'ingotQuintuple',
  'plateGemTiny',
  'plateGem',
  'plateTiny',
  'plate',
  'plateDouble',
  'plateTriple',
  'plateQuadruple',
  'plateQuintuple',
  'plateDense',
  'plateCurved',
  'foil',
  'scrapGt',
  'oreRaw',
  'stick',
  'stickLong',
  'bolt',
  'screw',
  'gearGt',
  'gearGtSmall',
  'ring',
  'chain',
  'spring',
  'springSmall',
  'rotor',
  'lens',
  'round',
  'casingSmall',
  'wireFine',
  'minecartWheels',
  'railGt',
  'toolHeadSword',
  'toolHeadRawSword',
  'toolHeadPickaxe',
  'toolHeadRawPickaxe',
  'toolHeadPickaxeGem',
  'toolHeadConstructionPickaxe',
  'toolHeadBuilderwand',
  'toolHeadShovel',
  'toolHeadRawShovel',
  'toolHeadSpade',
  'toolHeadRawSpade',
  'toolHeadAxe',
  'toolHeadRawAxe',
  'toolHeadAxeDouble',
  'toolHeadRawAxeDouble',
  'toolHeadHoe',
  'toolHeadRawHoe',
  'toolHeadHammer',
  'toolHeadFile',
  'toolHeadChisel',
  'toolHeadRawChisel',
  'toolHeadSaw',
  'toolHeadRawSaw',
  'toolHeadDrill',
  'toolHeadChainsaw',
  'toolHeadWrench',
  'toolHeadScrewdriver',
  'toolHeadUniversalSpade',
  'toolHeadRawUniversalSpade',
  'toolHeadSense',
  'toolHeadRawSense',
  'toolHeadPlow',
  'toolHeadRawPlow',
  'toolHeadBuzzSaw',
  'toolHeadArrow',
  'toolHeadRawArrow',
  'arrowGtWood',
  'arrowGtPlastic',
  'bulletGtSmall',
  'bulletGtMedium',
  'bulletGtLarge',
]);

export const GT6CE_BLOCK_PREFIXES: ReadonlySet<string> = new Set([
  'casingMachine',
  'casingMachineDouble',
  'casingMachineQuadruple',
  'casingMachineDense',
  'blockRaw',
  'blockGem',
  'blockDust',
  'blockIngot',
  'blockPlate',
  'blockPlateGem',
  'blockSolid',
  'ore',
  'oreSmall',
]);

const EMPTY_AMMO_PREFIXES = new Set([
  'arrowGtWood',
  'arrowGtPlastic',
  'bulletGtSmall',
  'bulletGtMedium',
  'bulletGtLarge',
]);
const UNIDENTIFIED_ORE_PREFIXES = new Set(['ore', 'oreSmall', 'oreRaw']);
const ORE_SLOT_PREFIXES = new Set(['ore', 'oreSmall', 'oreRaw', 'blockRaw']);
const CRUSHED_PREFIXES = new Set([
  'crushed',
  'crushedTiny',
  'crushedPurified',
  'crushedPurifiedTiny',
  'crushedCentrifuged',
  'crushedCentrifugedTiny',
]);
const DUST_SLOT_PREFIXES = new Set(['dust', 'dustSmall', 'dustTiny', 'dustDiv72', 'blockDust']);

const HOST_SPEC_LIST: readonly Gt6ceHostSpec[] = [
  {
    orePrefix: 'oreAndesite',
    hostId: 'andesite',
    hostTranslationKey: 'material.gt6ce.andesite',
    fallbackName: 'Andesite',
  },
  { orePrefix: 'oreBasalt', hostId: 'basalt', hostTranslationKey: 'material.gt6ce.basalt', fallbackName: 'Basalt' },
  { orePrefix: 'oreBedrock', hostId: 'bedrock', hostTranslationKey: 'material.gt6ce.bedrock', fallbackName: 'Bedrock' },
  {
    orePrefix: 'oreBlackgranite',
    hostId: 'stone_granite_black',
    hostTranslationKey: 'material.gt6ce.graniteblack',
    fallbackName: 'Black Granite',
  },
  {
    orePrefix: 'oreBlueschist',
    hostId: 'stone_blueschist',
    hostTranslationKey: 'material.gt6ce.blueschist',
    fallbackName: 'Blue Schist',
  },
  {
    orePrefix: 'oreDeepslate',
    hostId: 'deepslate',
    hostTranslationKey: 'material.gt6ce.deepslate',
    fallbackName: 'Deepslate',
  },
  { orePrefix: 'oreDiorite', hostId: 'diorite', hostTranslationKey: 'material.gt6ce.diorite', fallbackName: 'Diorite' },
  {
    orePrefix: 'oreEndstone',
    hostId: 'end_stone',
    hostTranslationKey: 'material.gt6ce.endstone',
    fallbackName: 'Endstone',
  },
  { orePrefix: 'oreGravel', hostId: 'gravel', hostTranslationKey: 'block.minecraft.gravel', fallbackName: 'Gravel' },
  {
    orePrefix: 'oreGreenschist',
    hostId: 'stone_greenschist',
    hostTranslationKey: 'material.gt6ce.greenschist',
    fallbackName: 'Green Schist',
  },
  { orePrefix: 'oreGypsum', hostId: 'gypsum', hostTranslationKey: 'material.gt6ce.gypsum', fallbackName: 'Gypsum' },
  {
    orePrefix: 'oreKimberlite',
    hostId: 'stone_kimberlite',
    hostTranslationKey: 'material.gt6ce.kimberlite',
    fallbackName: 'Kimberlite',
  },
  {
    orePrefix: 'oreKomatiite',
    hostId: 'stone_komatiite',
    hostTranslationKey: 'material.gt6ce.komatiite',
    fallbackName: 'Komatiite',
  },
  {
    orePrefix: 'oreLimestone',
    hostId: 'stone_limestone',
    hostTranslationKey: 'material.gt6ce.limestone',
    fallbackName: 'Limestone',
  },
  {
    orePrefix: 'oreMarble',
    hostId: 'stone_marble',
    hostTranslationKey: 'material.gt6ce.marble',
    fallbackName: 'Marble',
  },
  { orePrefix: 'oreMud', hostId: 'mud', hostTranslationKey: 'material.gt6ce.mud', fallbackName: 'Mud' },
  {
    orePrefix: 'oreNetherrack',
    hostId: 'netherrack',
    hostTranslationKey: 'material.gt6ce.netherrack',
    fallbackName: 'Netherrack',
  },
  {
    orePrefix: 'oreQuartzite',
    hostId: 'stone_quartzite',
    hostTranslationKey: 'material.gt6ce.quartzite',
    fallbackName: 'Quartzite',
  },
  {
    orePrefix: 'oreRedSand',
    hostId: 'red_sand',
    hostTranslationKey: 'material.gt6ce.redsand',
    fallbackName: 'Red Sand',
  },
  {
    orePrefix: 'oreRedgranite',
    hostId: 'stone_granite_red',
    hostTranslationKey: 'material.gt6ce.granitered',
    fallbackName: 'Red Granite',
  },
  { orePrefix: 'oreSalt', hostId: 'salt', hostTranslationKey: 'material.gt6ce.salt', fallbackName: 'Salt' },
  { orePrefix: 'oreSand', hostId: 'sand', hostTranslationKey: 'material.gt6ce.sand', fallbackName: 'Sand' },
  {
    orePrefix: 'oreSandstone',
    hostId: 'sandstone',
    hostTranslationKey: 'block.minecraft.sandstone',
    fallbackName: 'Sandstone',
  },
  { orePrefix: 'oreShale', hostId: 'stone_shale', hostTranslationKey: 'material.gt6ce.shale', fallbackName: 'Shale' },
  { orePrefix: 'oreSlate', hostId: 'stone_slate', hostTranslationKey: 'material.gt6ce.slate', fallbackName: 'Slate' },
  { orePrefix: 'oreTuff', hostId: 'tuff', hostTranslationKey: 'material.gt6ce.tuff', fallbackName: 'Tuff' },
  {
    orePrefix: 'oreVanillagranite',
    hostId: 'granite',
    hostTranslationKey: 'material.gt6ce.granite',
    fallbackName: 'Granite',
  },
];

export const GT6CE_HOSTS_BY_PREFIX: ReadonlyMap<string, Gt6ceHostSpec> = new Map(
  HOST_SPEC_LIST.map((spec) => [spec.orePrefix, spec]),
);

export const GT6CE_HOSTS_BY_ID: ReadonlyMap<string, Gt6ceHostSpec> = new Map(
  HOST_SPEC_LIST.map((spec) => [spec.hostId, spec]),
);

export const GT6CE_REGISTERED_PREFIXES: ReadonlySet<string> = new Set([
  ...GT6CE_ITEM_PREFIXES,
  ...GT6CE_BLOCK_PREFIXES,
  ...GT6CE_HOSTS_BY_PREFIX.keys(),
]);

const BUILTIN_PREFIXES_DESC: readonly string[] = [...GT6CE_REGISTERED_PREFIXES, 'itemCasing'].sort(
  (a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0),
);

export type NameExpr =
  | { readonly kind: 'key'; readonly key: string; readonly fallback?: string }
  | { readonly kind: 'material'; readonly matId: string; readonly slot?: Gt6ceMaterialSlot; readonly fallback?: string }
  | {
      readonly kind: 'format';
      readonly baseKey: string;
      readonly qualifier?: string;
      readonly args: readonly NameExpr[];
    }
  | { readonly kind: 'override'; readonly key: string; readonly fallback: NameExpr };

export interface NameExprLookupAttempt {
  key: string;
  hit: boolean;
  value?: string;
}

export interface NameExprTraceNode {
  kind: NameExpr['kind'];
  resolvedValue: string | null;
  triedKeys: NameExprLookupAttempt[];
  usedKey?: string;
  usedFallback?: boolean;
  template?: string;
  qualifier?: string;
  slot?: Gt6ceMaterialSlot;
  children?: NameExprTraceNode[];
}

export interface NameExprEvalResult {
  value: string | null;
  trace: NameExprTraceNode;
}

export interface Gt6ceMaterialDescriptor {
  /** GT6CE 小写材料 ID（如 `iron`、`pyrite`、`oak`、`rubber`）。 */
  id: string;
  /** 源 PascalCase 名称（用于生成 `oredict.<prefix><Name>` 覆写键，如 `Iron`、`Pyrite`）。 */
  sourceName?: string;
  /** 缺失语言键时的兜底英文显示名。 */
  displayNameFallback?: string;
  /** 显式语义域覆盖；缺省时由下方布尔属性自动推导。 */
  domain?: Gt6ceSemanticDomain;
  isWood?: boolean;
  isStone?: boolean;
  isNativeMetal?: boolean;
  isPolymer?: boolean;
  isFuel?: boolean;
  isEmpty?: boolean;
  isParticle?: boolean;
}

export interface Gt6ceTagTrace {
  key: string;
  mode: 'exact' | 'form-material' | 'parts-concat' | 'unmatched';
  resolvedValue: string | null;
  usedKeys: string[];
  formKey?: string;
  template?: string;
  materialId?: string;
  slot?: Gt6ceMaterialSlot;
  parts?: Array<{ segment: string; resolved: string | null }>;
}

export interface Gt6ceKeyExplanation {
  key: string;
  locale: string;
  entryKind: EntryOriginKind;
  mechanism:
    | 'name-expr'
    | 'static-override'
    | 'tag-composer'
    | 'material-entry'
    | 'template-definition'
    | 'static-direct'
    | 'missing';
  resolvedValue: string | null;
  enValue?: string;
  ruleId: string;
  nameExpr?: NameExpr;
  nameExprTrace?: NameExprTraceNode;
  tagTrace?: Gt6ceTagTrace;
  kbRecord?: {
    kind: 'material' | 'glossary' | 'entity';
    id: string;
    en: string;
    zh: string;
    admission?: string;
  };
  notes: string[];
}

export interface ExplainGt6ceOptions {
  locale?: string;
  enStorage?: Readonly<Record<string, string>>;
  kb?: KnowledgeBase;
  materialDescriptor?: Gt6ceMaterialDescriptor;
  prefixName?: string;
  hostId?: string;
  smallOre?: boolean;
}

/** 对齐 GT6CE `MaterialPrefix.camelToSnake`。 */
export function camelToSnake(id: string): string {
  let out = '';
  for (let i = 0; i < id.length; i++) {
    const ch = id[i]!;
    if (ch >= 'A' && ch <= 'Z') {
      if (i > 0) out += '_';
      out += ch.toLowerCase();
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * 单遍格式化替换，忠实复刻 `NameExprEvaluator.substitute`：
 * 支持 `%%`、顺序 `%s` 与 1-based 位置 `%1$s`/`%2$s`，绝不重扫已替换参数。
 */
export function substituteJavaFormat(template: string, args: readonly string[]): string {
  const firstPercent = template.indexOf('%');
  if (firstPercent < 0) return template;

  const len = template.length;
  let out = '';
  let nextSequential = 0;
  let i = 0;
  while (i < len) {
    const ch = template[i]!;
    if (ch !== '%' || i + 1 >= len) {
      out += ch;
      i++;
      continue;
    }
    const next = template[i + 1]!;
    if (next === '%') {
      out += '%';
      i += 2;
    } else if (next === 's') {
      out += nextSequential < args.length ? args[nextSequential++]! : '%s';
      i += 2;
    } else if (next >= '1' && next <= '9') {
      let j = i + 1;
      let index = 0;
      while (j < len && template[j]! >= '0' && template[j]! <= '9') {
        index = index * 10 + (template.charCodeAt(j) - 48);
        j++;
        if (index > 1000) break;
      }
      if (j + 1 < len && template[j] === '$' && template[j + 1] === 's') {
        out += index >= 1 && index <= args.length ? args[index - 1]! : template.slice(i, j + 2);
        i = j + 2;
      } else {
        out += ch;
        i++;
      }
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

function lookupKey(storage: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.hasOwn(storage, key) ? storage[key] : undefined;
}

/** 纯结构递归求值 `NameExpr`（不带 trace 分配，用于高性能基准）。 */
export function evaluateNameExpr(expr: NameExpr, storage: Readonly<Record<string, string>>): string | null {
  switch (expr.kind) {
    case 'key': {
      const value = lookupKey(storage, expr.key);
      return value !== undefined ? value : (expr.fallback ?? null);
    }
    case 'material': {
      const baseKey = `material.gt6ce.${expr.matId}`;
      if (expr.slot) {
        const slotted = lookupKey(storage, `${baseKey}.${expr.slot}`);
        if (slotted !== undefined) return slotted;
      }
      const base = lookupKey(storage, baseKey);
      return base !== undefined ? base : (expr.fallback ?? null);
    }
    case 'format': {
      let template: string | undefined;
      if (expr.qualifier) {
        template = lookupKey(storage, `${expr.baseKey}.${expr.qualifier}`);
      }
      if (template === undefined) {
        template = lookupKey(storage, expr.baseKey);
      }
      if (template === undefined) return null;
      const evaluated: string[] = [];
      for (const arg of expr.args) {
        const value = evaluateNameExpr(arg, storage);
        if (value === null) return null;
        evaluated.push(value);
      }
      return substituteJavaFormat(template, evaluated);
    }
    case 'override': {
      const direct = lookupKey(storage, expr.key);
      return direct !== undefined ? direct : evaluateNameExpr(expr.fallback, storage);
    }
  }
}

/** 求值 `NameExpr` 并输出完整结构化解释树，逐层展示尝试的键、命中键、词槽/域回退与插值结果。 */
export function evaluateNameExprWithTrace(
  expr: NameExpr,
  storage: Readonly<Record<string, string>>,
): NameExprEvalResult {
  switch (expr.kind) {
    case 'key': {
      const value = lookupKey(storage, expr.key);
      const hit = value !== undefined;
      const resolvedValue = hit ? value : (expr.fallback ?? null);
      return {
        value: resolvedValue,
        trace: {
          kind: 'key',
          resolvedValue,
          triedKeys: [{ key: expr.key, hit, ...(hit ? { value } : {}) }],
          ...(hit ? { usedKey: expr.key } : {}),
          ...(!hit && expr.fallback !== undefined ? { usedFallback: true } : {}),
        },
      };
    }
    case 'material': {
      const baseKey = `material.gt6ce.${expr.matId}`;
      const triedKeys: NameExprLookupAttempt[] = [];
      if (expr.slot) {
        const slotKey = `${baseKey}.${expr.slot}`;
        const slotted = lookupKey(storage, slotKey);
        const hit = slotted !== undefined;
        triedKeys.push({ key: slotKey, hit, ...(hit ? { value: slotted } : {}) });
        if (hit) {
          return {
            value: slotted,
            trace: {
              kind: 'material',
              resolvedValue: slotted,
              triedKeys,
              usedKey: slotKey,
              slot: expr.slot,
            },
          };
        }
      }
      const base = lookupKey(storage, baseKey);
      const baseHit = base !== undefined;
      triedKeys.push({ key: baseKey, hit: baseHit, ...(baseHit ? { value: base } : {}) });
      const resolvedValue = baseHit ? base : (expr.fallback ?? null);
      return {
        value: resolvedValue,
        trace: {
          kind: 'material',
          resolvedValue,
          triedKeys,
          ...(baseHit ? { usedKey: baseKey } : {}),
          ...(!baseHit && expr.fallback !== undefined ? { usedFallback: true } : {}),
          ...(expr.slot ? { slot: expr.slot } : {}),
        },
      };
    }
    case 'format': {
      const triedKeys: NameExprLookupAttempt[] = [];
      let template: string | undefined;
      let usedKey: string | undefined;
      if (expr.qualifier) {
        const qualifiedKey = `${expr.baseKey}.${expr.qualifier}`;
        const qualified = lookupKey(storage, qualifiedKey);
        const hit = qualified !== undefined;
        triedKeys.push({ key: qualifiedKey, hit, ...(hit ? { value: qualified } : {}) });
        if (hit) {
          template = qualified;
          usedKey = qualifiedKey;
        }
      }
      if (template === undefined) {
        const base = lookupKey(storage, expr.baseKey);
        const hit = base !== undefined;
        triedKeys.push({ key: expr.baseKey, hit, ...(hit ? { value: base } : {}) });
        if (hit) {
          template = base;
          usedKey = expr.baseKey;
        }
      }
      if (template === undefined) {
        return {
          value: null,
          trace: {
            kind: 'format',
            resolvedValue: null,
            triedKeys,
            ...(expr.qualifier ? { qualifier: expr.qualifier } : {}),
            children: [],
          },
        };
      }
      const childValues: string[] = [];
      const children: NameExprTraceNode[] = [];
      let failed = false;
      for (const arg of expr.args) {
        const res = evaluateNameExprWithTrace(arg, storage);
        children.push(res.trace);
        if (res.value === null) {
          failed = true;
        } else {
          childValues.push(res.value);
        }
      }
      const resolvedValue = failed ? null : substituteJavaFormat(template, childValues);
      return {
        value: resolvedValue,
        trace: {
          kind: 'format',
          resolvedValue,
          triedKeys,
          ...(usedKey ? { usedKey } : {}),
          template,
          ...(expr.qualifier ? { qualifier: expr.qualifier } : {}),
          children,
        },
      };
    }
    case 'override': {
      const direct = lookupKey(storage, expr.key);
      const hit = direct !== undefined;
      const triedKeys: NameExprLookupAttempt[] = [{ key: expr.key, hit, ...(hit ? { value: direct } : {}) }];
      if (hit) {
        return {
          value: direct,
          trace: {
            kind: 'override',
            resolvedValue: direct,
            triedKeys,
            usedKey: expr.key,
          },
        };
      }
      const fallbackRes = evaluateNameExprWithTrace(expr.fallback, storage);
      return {
        value: fallbackRes.value,
        trace: {
          kind: 'override',
          resolvedValue: fallbackRes.value,
          triedKeys,
          usedFallback: true,
          children: [fallbackRes.trace],
        },
      };
    }
  }
}

export function normalizeGt6cePrefix(prefixName: string): string {
  return prefixName === 'itemCasing' ? 'casingSmall' : prefixName;
}

function isOreOrOreProcessing(sourcePrefix: string): boolean {
  return (
    ORE_SLOT_PREFIXES.has(sourcePrefix) ||
    CRUSHED_PREFIXES.has(sourcePrefix) ||
    GT6CE_HOSTS_BY_PREFIX.has(sourcePrefix) ||
    sourcePrefix === 'rockGt'
  );
}

/** 对齐 `MaterialNameResolver.domainFor`。 */
export function resolveGt6ceDomain(
  material: Gt6ceMaterialDescriptor,
  prefixName: string,
): Gt6ceSemanticDomain | undefined {
  if (material.domain !== undefined) return material.domain;
  const sourcePrefix = normalizeGt6cePrefix(prefixName);
  if (material.isWood) return 'wood';
  if (material.isStone) return 'stone';
  if (isOreOrOreProcessing(sourcePrefix) && material.isNativeMetal) return 'native';
  if (material.isPolymer) return 'polymer';
  if (material.isFuel) return 'fuel';
  return undefined;
}

/** 对齐 `MaterialNameResolver.slotFor`。 */
export function resolveGt6ceSlot(prefixName: string, materialId?: string): Gt6ceMaterialSlot | undefined {
  const sourcePrefix = normalizeGt6cePrefix(prefixName);
  if (ORE_SLOT_PREFIXES.has(sourcePrefix) || GT6CE_HOSTS_BY_PREFIX.has(sourcePrefix)) {
    return 'ore';
  }
  if (CRUSHED_PREFIXES.has(sourcePrefix)) {
    if (materialId?.toLowerCase() === 'pyrite') return undefined;
    return 'ore';
  }
  if (DUST_SLOT_PREFIXES.has(sourcePrefix) || (sourcePrefix.startsWith('crateGt') && sourcePrefix.endsWith('Dust'))) {
    return 'dust';
  }
  if (sourcePrefix === 'rockGt') {
    return 'rock';
  }
  return undefined;
}

function baseTemplateKey(sourcePrefix: string): string | null {
  if (GT6CE_BLOCK_PREFIXES.has(sourcePrefix)) {
    return `block.gt6ce.${camelToSnake(sourcePrefix)}`;
  }
  if (sourcePrefix === 'casingSmall') {
    return 'item.gt6ce.item_casing';
  }
  if (GT6CE_ITEM_PREFIXES.has(sourcePrefix)) {
    return `item.gt6ce.${camelToSnake(sourcePrefix)}`;
  }
  return null;
}

/** 从知识库 `MaterialRecord` 推导 `Gt6ceMaterialDescriptor`。 */
export function descriptorFromMaterialRecord(record: MaterialRecord, sourceName?: string): Gt6ceMaterialDescriptor {
  const matId =
    record.keys.gt6ce
      ?.find((key) => key.startsWith('material.gt6ce.') && !key.slice('material.gt6ce.'.length).includes('.'))
      ?.slice('material.gt6ce.'.length) ?? record.id.replaceAll('-', '');
  const isWood = record.category === 'wood';
  const isStone = record.category === 'rock';
  const isPolymer = record.id === 'rubber' || record.id === 'plastic' || record.id === 'silicone';
  const isNativeMetal =
    record.category === 'element' &&
    Boolean(record.traits?.includes('metal')) &&
    !record.traits?.includes('radioactive') &&
    record.states.includes('solid');
  return {
    id: matId,
    sourceName:
      sourceName ??
      record.keys.gt6?.find((key) => key.startsWith('gt.material.'))?.slice('gt.material.'.length) ??
      record.en.canonical.replace(/\s+/g, ''),
    displayNameFallback: record.en.canonical,
    isWood,
    isStone,
    isNativeMetal,
    isPolymer,
    isParticle: record.category === 'particle',
  };
}

/** 构造 GT6CE 内置 `(prefixName, material)` 的 `NameExpr` AST（对齐 `MaterialNameResolver.expressionFor`）。 */
export function buildMaterialNameExpr(prefixName: string, material: Gt6ceMaterialDescriptor): NameExpr | null {
  const sourcePrefix = normalizeGt6cePrefix(prefixName);
  const matId = material.id.toLowerCase();
  const sourceName = material.sourceName ?? material.id;
  const oredictKey = `oredict.${sourcePrefix}${sourceName}`;

  const isEmpty = material.isEmpty || matId === 'empty';
  if (isEmpty) {
    if (EMPTY_AMMO_PREFIXES.has(sourcePrefix)) {
      return {
        kind: 'override',
        key: oredictKey,
        fallback: { kind: 'key', key: `item.gt6ce.${camelToSnake(sourcePrefix)}_empty` },
      };
    }
    if (UNIDENTIFIED_ORE_PREFIXES.has(sourcePrefix)) {
      return {
        kind: 'override',
        key: oredictKey,
        fallback: { kind: 'key', key: 'block.gt6ce.ore_unidentified', fallback: 'Unidentified Ore' },
      };
    }
    if (CRUSHED_PREFIXES.has(sourcePrefix) || sourcePrefix === 'rockGt') {
      return {
        kind: 'override',
        key: oredictKey,
        fallback: { kind: 'key', key: 'item.gt6ce.ore_processed_unidentified', fallback: 'Processed Unidentified Ore' },
      };
    }
  } else if (material.isParticle && UNIDENTIFIED_ORE_PREFIXES.has(sourcePrefix)) {
    return {
      kind: 'override',
      key: oredictKey,
      fallback: { kind: 'key', key: 'block.gt6ce.ore_unidentified', fallback: 'Unidentified Ore' },
    };
  }

  const host = GT6CE_HOSTS_BY_PREFIX.get(sourcePrefix);
  if (host) {
    return buildHostedOreNameExpr(material, false, host.hostId, host.hostTranslationKey, host.fallbackName);
  }

  if (sourcePrefix === 'rockGt' && material.isStone && !material.isWood) {
    if (matId === 'stone') {
      return {
        kind: 'override',
        key: oredictKey,
        fallback: { kind: 'key', key: 'item.gt6ce.pebble_stone', fallback: 'Stone Rock' },
      };
    }
    return {
      kind: 'override',
      key: oredictKey,
      fallback: {
        kind: 'format',
        baseKey: 'item.gt6ce.rock_gt',
        qualifier: 'stone',
        args: [{ kind: 'material', matId, slot: 'rock', fallback: material.displayNameFallback }],
      },
    };
  }

  const baseKey = baseTemplateKey(sourcePrefix);
  if (!baseKey) return null;
  const domain = resolveGt6ceDomain(material, sourcePrefix);
  const slot = resolveGt6ceSlot(sourcePrefix, matId);
  return {
    kind: 'override',
    key: oredictKey,
    fallback: {
      kind: 'format',
      baseKey,
      ...(domain ? { qualifier: domain } : {}),
      args: [{ kind: 'material', matId, ...(slot ? { slot } : {}), fallback: material.displayNameFallback }],
    },
  };
}

/** 构造 GT6CE 宿岩矿石 AST（对齐 `MaterialNameResolver.hostedOreExpression`）。 */
export function buildHostedOreNameExpr(
  material: Gt6ceMaterialDescriptor,
  small: boolean,
  hostId: string,
  hostTranslationKey?: string,
  hostFallbackName?: string,
): NameExpr | null {
  const basePrefix = small ? 'oreSmall' : 'ore';
  const baseExpr = buildMaterialNameExpr(basePrefix, material);
  if (!baseExpr) return null;
  if (!hostId || hostId === 'stone') return baseExpr;

  const known = GT6CE_HOSTS_BY_ID.get(hostId);
  const effectiveHostKey = hostTranslationKey ?? known?.hostTranslationKey;
  if (!effectiveHostKey) return null;
  const effectiveFallback = hostFallbackName ?? known?.fallbackName;

  const hostExpr: NameExpr = { kind: 'key', key: effectiveHostKey, fallback: effectiveFallback };
  const hosted: NameExpr = {
    kind: 'format',
    baseKey: 'block.gt6ce.ore_hosted',
    qualifier: hostId,
    args: [hostExpr, baseExpr],
  };
  if (!small && known) {
    const sourceName = material.sourceName ?? material.id;
    return {
      kind: 'override',
      key: `oredict.${known.orePrefix}${sourceName}`,
      fallback: hosted,
    };
  }
  return hosted;
}

/** 解析 `oredict.<prefix><Material>` 键，返回 `(sourcePrefix, materialName)`。 */
export function parseGt6ceOredictKey(key: string): { sourcePrefix: string; materialName: string } | null {
  if (!key.startsWith('oredict.') || key.startsWith('oredict.prefix.')) return null;
  const remainder = key.slice('oredict.'.length);
  if (remainder.length === 0) return null;
  for (const prefix of BUILTIN_PREFIXES_DESC) {
    if (remainder.length > prefix.length && remainder.startsWith(prefix)) {
      const next = remainder[prefix.length]!;
      if ((next >= 'A' && next <= 'Z') || (next >= '0' && next <= '9')) {
        return {
          sourcePrefix: normalizeGt6cePrefix(prefix),
          materialName: remainder.slice(prefix.length),
        };
      }
    }
  }
  return null;
}

function normalizeTagToken(text: string): string {
  return text.toLowerCase().replaceAll('_', '');
}

const TAG_ALIAS_MAP: Readonly<Record<string, string>> = {
  aluminum: 'aluminium',
  sulphur: 'sulfur',
  osmium: 'osmium_elemental',
  bolts: 'bolt',
  dusts: 'dust',
  small_dusts: 'dust_small',
  tiny_dusts: 'dust_tiny',
  foils: 'foil',
  gears: 'gear_gt',
  small_gears: 'gear_gt_small',
  gems: 'gem',
  ingots: 'ingot',
  nuggets: 'nugget',
  plates: 'plate',
  raw_materials: 'ore_raw',
  rings: 'ring',
  rods: 'stick',
  long_rods: 'stick_long',
  screws: 'screw',
  ores: 'ore',
  casingSmall: 'item_casing',
  casingsmall: 'item_casing',
};

function aliasTagPart(part: string): string {
  return TAG_ALIAS_MAP[part] ?? part;
}

function tagSlotForForm(formKey: string, matPart: string): Gt6ceMaterialSlot | undefined {
  switch (normalizeTagToken(formKey)) {
    case 'ore':
    case 'oresmall':
    case 'oreraw':
    case 'blockraw':
      return 'ore';
    case 'crushed':
    case 'crushedtiny':
    case 'crushedpurified':
    case 'crushedpurifiedtiny':
    case 'crushedcentrifuged':
    case 'crushedcentrifugedtiny':
      return normalizeTagToken(aliasTagPart(matPart)) === 'pyrite' ? undefined : 'ore';
    case 'dust':
    case 'dustsmall':
    case 'dusttiny':
    case 'dustdiv72':
    case 'blockdust':
      return 'dust';
    case 'rockgt':
      return 'rock';
    default:
      return undefined;
  }
}

/** 忠实复刻 GT6CE `TagNameTranslations.java`，支持全链路 trace。 */
export function resolveGt6ceTagName(
  key: string,
  storage: Readonly<Record<string, string>>,
): { value: string | null; trace: Gt6ceTagTrace } {
  if (!key.startsWith('tag.')) {
    return { value: null, trace: { key, mode: 'unmatched', resolvedValue: null, usedKeys: [] } };
  }
  let path = key.slice(4);
  if (path.startsWith('item.')) path = path.slice(5);
  else if (path.startsWith('block.')) path = path.slice(6);
  else if (path.startsWith('fluid.')) path = path.slice(6);

  const dot = path.indexOf('.');
  if (dot < 0) {
    return { value: null, trace: { key, mode: 'unmatched', resolvedValue: null, usedKeys: [] } };
  }
  const namespace = path.slice(0, dot);
  if (namespace !== 'gt6ce' && namespace !== 'forge' && namespace !== 'c') {
    return { value: null, trace: { key, mode: 'unmatched', resolvedValue: null, usedKeys: [] } };
  }

  const exactKey = `tag.${path}`;
  const exact = lookupKey(storage, exactKey);
  if (exact !== undefined) {
    return {
      value: exact,
      trace: { key, mode: 'exact', resolvedValue: exact, usedKeys: [exactKey] },
    };
  }

  const materials = new Map<string, { key: string; value: string }>();
  const materialSlots = new Map<string, { key: string; value: string }>();
  const forms = new Map<string, { key: string; value: string }>();
  const terms = new Map<string, { key: string; value: string }>();

  for (const [k, value] of Object.entries(storage)) {
    if (k.startsWith('material.gt6ce.')) {
      const suffix = k.slice(15);
      const slotDot = suffix.indexOf('.');
      if (slotDot < 0) {
        materials.set(normalizeTagToken(suffix), { key: k, value });
      } else {
        const slot = suffix.slice(slotDot + 1) as Gt6ceMaterialSlot;
        if (GT6CE_ALLOWED_SLOTS.has(slot)) {
          materialSlots.set(`${normalizeTagToken(suffix.slice(0, slotDot))}.${slot}`, { key: k, value });
        }
      }
    }
    if (k.startsWith('item.gt6ce.') || k.startsWith('block.gt6ce.')) {
      const start = k.startsWith('item.') ? 11 : 12;
      const suffix = k.slice(start);
      if (!suffix.includes('.') && value.includes('%s') && value.indexOf('%') === value.lastIndexOf('%')) {
        forms.set(normalizeTagToken(suffix), { key: k, value });
      }
    }
    for (const prefix of ['itemGroup.gt6ce.', 'emi.group.gt6ce.', 'tool.gt6ce.', 'gt6ce.tag.part.']) {
      if (k.startsWith(prefix)) terms.set(normalizeTagToken(k.slice(prefix.length)), { key: k, value });
    }
  }
  for (const [k, value] of Object.entries(storage)) {
    if (k.startsWith('gt6ce.tag.part.')) terms.set(normalizeTagToken(k.slice(15)), { key: k, value });
    if (k.startsWith('gt6ce.tag.form.')) forms.set(normalizeTagToken(k.slice(15)), { key: k, value });
  }

  const lookupMaterial = (part: string, slot?: Gt6ceMaterialSlot) => {
    const normalized = normalizeTagToken(aliasTagPart(part));
    if (slot) {
      const slotted = materialSlots.get(`${normalized}.${slot}`);
      if (slotted) return slotted;
    }
    return materials.get(normalized);
  };

  const segments = path.slice(dot + 1).split('.');
  if (segments.length === 2) {
    const rawBlock = segments[0] === 'storage_blocks' && segments[1]!.startsWith('raw_');
    const formKey = rawBlock ? 'block_raw' : aliasTagPart(segments[0]!);
    const matPart = rawBlock ? segments[1]!.slice(4) : segments[1]!;
    const form = forms.get(normalizeTagToken(formKey));
    const slot = tagSlotForForm(formKey, matPart);
    const mat = lookupMaterial(matPart, slot);
    if (form && mat) {
      const resolvedValue = form.value.replace('%s', mat.value);
      return {
        value: resolvedValue,
        trace: {
          key,
          mode: 'form-material',
          resolvedValue,
          usedKeys: [form.key, mat.key],
          formKey,
          template: form.value,
          materialId: matPart,
          ...(slot ? { slot } : {}),
        },
      };
    }
  }

  const usedKeys: string[] = [];
  const partResults: Array<{ segment: string; resolved: string | null }> = [];
  const pieces: string[] = [];
  for (const segment of segments) {
    const normalized = normalizeTagToken(segment);
    let hit = terms.get(normalized);
    if (hit) {
      usedKeys.push(hit.key);
      partResults.push({ segment, resolved: hit.value });
      pieces.push(hit.value);
      continue;
    }
    hit = lookupMaterial(segment);
    if (hit) {
      usedKeys.push(hit.key);
      partResults.push({ segment, resolved: hit.value });
      pieces.push(hit.value);
      continue;
    }
    const aliased = aliasTagPart(segment);
    const form = forms.get(normalizeTagToken(aliased));
    if (form) {
      const cleaned = form.value.replace('%s', '').trim().replaceAll(/ +/g, ' ');
      usedKeys.push(form.key);
      partResults.push({ segment, resolved: cleaned });
      pieces.push(cleaned);
      continue;
    }
    let foundDirect = false;
    for (const prefix of ['item.gt6ce.', 'block.gt6ce.', 'fluid_type.gt6ce.']) {
      const directKey = `${prefix}${aliased}`;
      const val = lookupKey(storage, directKey);
      if (val !== undefined && !val.includes('%')) {
        usedKeys.push(directKey);
        partResults.push({ segment, resolved: val });
        pieces.push(val);
        foundDirect = true;
        break;
      }
    }
    if (foundDirect) continue;
    if (segment.startsWith('raw_')) {
      const mat = lookupMaterial(segment.slice(4), 'ore');
      const rawTpl = lookupKey(storage, 'block.gt6ce.block_raw');
      if (mat && rawTpl !== undefined) {
        const rendered = rawTpl.replace('%s', mat.value);
        usedKeys.push('block.gt6ce.block_raw', mat.key);
        partResults.push({ segment, resolved: rendered });
        pieces.push(rendered);
        continue;
      }
    }
    if (/^\d+$/.test(segment)) {
      partResults.push({ segment, resolved: segment });
      pieces.push(segment);
      continue;
    }
    partResults.push({ segment, resolved: null });
    return {
      value: null,
      trace: { key, mode: 'unmatched', resolvedValue: null, usedKeys, parts: partResults },
    };
  }

  const resolvedValue = pieces.join(' · ');
  return {
    value: resolvedValue,
    trace: { key, mode: 'parts-concat', resolvedValue, usedKeys, parts: partResults },
  };
}

/**
 * 区分 GT6CE 词条归属：
 * - `'batch'`：材料主词/词槽、规则模板键（含 `%s`/`%1$s`）、标签合成键、动态 `oredict.<prefix><Mat>` 与知识库材料/术语驱动键；
 * - `'misc'`：静态 `oredict.*` 覆写、实体专名（`kb:entity`）、静态 UI/提示/书本/非模板方块与物品键。
 */
export function classifyGt6ceKey(
  key: string,
  value?: string,
  options: { storage?: Readonly<Record<string, string>>; kb?: KnowledgeBase } = {},
): EntryOriginKind {
  if (key.startsWith('material.gt6ce.')) return 'batch';
  if (key.startsWith('tag.') || key.startsWith('gt6ce.tag.form.') || key.startsWith('gt6ce.tag.part.')) return 'batch';
  if (key.startsWith('block.gt6ce.ore_hosted')) return 'batch';
  if (key.startsWith('oredict.prefix.')) return 'batch';

  if (key.startsWith('oredict.')) {
    // 静态整名覆写存在于语言文件中，归为 misc；否则由 NameExpr 动态合成，归为 batch。
    if (options.storage && Object.hasOwn(options.storage, key)) return 'misc';
    return 'batch';
  }

  const sample = value ?? options.storage?.[key];
  if (sample !== undefined && /%(?:\d+\$)?s/.test(sample)) {
    return 'batch';
  }

  if (options.kb) {
    for (const mat of options.kb.materials) {
      if (mat.keys.gt6ce?.includes(key)) return 'batch';
    }
    for (const term of options.kb.glossary) {
      if (term.keys?.gt6ce?.includes(key)) return 'batch';
    }
    if (
      options.kb.glossaryDerivations?.domainTemplates?.some((entry) => entry.key === key) ||
      options.kb.glossaryDerivations?.multiArgTemplates.some((entry) => entry.key === key)
    ) {
      return 'batch';
    }
  }

  return 'misc';
}

function findKbRecordForGt6ceKey(
  kb: KnowledgeBase | undefined,
  key: string,
): Gt6ceKeyExplanation['kbRecord'] | undefined {
  if (!kb) return undefined;
  for (const mat of kb.materials) {
    if (mat.keys.gt6ce?.includes(key)) {
      return { kind: 'material', id: mat.id, en: mat.en.canonical, zh: mat.zh.canonical, admission: mat.admission };
    }
  }
  for (const term of kb.glossary) {
    if (term.keys?.gt6ce?.includes(key)) {
      return { kind: 'glossary', id: term.id, en: term.en.canonical, zh: term.zh.canonical, admission: term.admission };
    }
  }
  for (const entity of kb.entities ?? []) {
    if (entity.keys.gt6ce?.includes(key)) {
      return { kind: 'entity', id: entity.id, en: entity.en.canonical, zh: entity.zh.canonical };
    }
  }
  return undefined;
}

function findMaterialDescriptorFromKb(kb: KnowledgeBase | undefined, materialName: string): Gt6ceMaterialDescriptor {
  const lower = materialName.toLowerCase();
  if (kb) {
    for (const mat of kb.materials) {
      const matchesGt6 = mat.keys.gt6?.some((k) => k === `gt.material.${materialName}`);
      const matchesCe = mat.keys.gt6ce?.some((k) => k === `material.gt6ce.${lower}`);
      if (matchesGt6 || matchesCe || mat.id.replaceAll('-', '') === lower) {
        return descriptorFromMaterialRecord(mat, materialName);
      }
    }
  }
  return {
    id: lower,
    sourceName: materialName,
    displayNameFallback: materialName,
  };
}

/**
 * 统一解释任意 GT6CE 语言键（或运行期合成 `oredict.*` / `tag.*` 键）在指定语言表上的最终译文来源。
 */
export function explainGt6ceKey(
  key: string,
  storage: Readonly<Record<string, string>>,
  options: ExplainGt6ceOptions = {},
): Gt6ceKeyExplanation {
  const locale = options.locale ?? 'zh_cn';
  const enValue = options.enStorage ? lookupKey(options.enStorage, key) : undefined;
  const kbRecord = findKbRecordForGt6ceKey(options.kb, key);
  const notes: string[] = [];

  // 1. 显式传入 hosted ore 或 prefix + descriptor
  if (options.materialDescriptor && (options.hostId !== undefined || options.prefixName !== undefined)) {
    const expr =
      options.hostId !== undefined
        ? buildHostedOreNameExpr(options.materialDescriptor, Boolean(options.smallOre), options.hostId)
        : buildMaterialNameExpr(options.prefixName!, options.materialDescriptor);
    if (expr) {
      const evalRes = evaluateNameExprWithTrace(expr, storage);
      const hitStaticOverride =
        expr.kind === 'override' && evalRes.trace.kind === 'override' && evalRes.trace.usedKey === expr.key;
      return {
        key,
        locale,
        entryKind: hitStaticOverride ? 'misc' : 'batch',
        mechanism: hitStaticOverride ? 'static-override' : 'name-expr',
        resolvedValue: evalRes.value,
        ...(enValue !== undefined ? { enValue } : {}),
        ruleId: hitStaticOverride ? 'gt6ce:static-oredict-override' : 'gt6ce:name-expr',
        nameExpr: expr,
        nameExprTrace: evalRes.trace,
        ...(kbRecord ? { kbRecord } : {}),
        notes,
      };
    }
  }

  // 2. oredict.<prefix><Material> 动态合成或静态覆写
  const parsedOredict = parseGt6ceOredictKey(key);
  if (parsedOredict) {
    const descriptor =
      options.materialDescriptor ?? findMaterialDescriptorFromKb(options.kb, parsedOredict.materialName);
    const expr = buildMaterialNameExpr(parsedOredict.sourcePrefix, descriptor);
    if (expr) {
      const evalRes = evaluateNameExprWithTrace(expr, storage);
      const hitStaticOverride = evalRes.trace.kind === 'override' && evalRes.trace.usedKey === key;
      if (hitStaticOverride) {
        notes.push('语言包中存在静态 oredict 整名覆写键，跳过模板求值。');
      } else {
        notes.push(`由前缀 ${parsedOredict.sourcePrefix} 与材料 ${descriptor.id} 通过 NameExpr 运行期合成。`);
      }
      return {
        key,
        locale,
        entryKind: hitStaticOverride ? 'misc' : 'batch',
        mechanism: hitStaticOverride ? 'static-override' : 'name-expr',
        resolvedValue: evalRes.value,
        ...(enValue !== undefined ? { enValue } : {}),
        ruleId: hitStaticOverride ? 'gt6ce:static-oredict-override' : 'gt6ce:name-expr',
        nameExpr: expr,
        nameExprTrace: evalRes.trace,
        ...(kbRecord ? { kbRecord } : {}),
        notes,
      };
    }
  }

  // 3. tag.* 标签合成
  if (key.startsWith('tag.')) {
    const tagRes = resolveGt6ceTagName(key, storage);
    return {
      key,
      locale,
      entryKind: 'batch',
      mechanism: tagRes.value !== null ? 'tag-composer' : 'missing',
      resolvedValue: tagRes.value,
      ...(enValue !== undefined ? { enValue } : {}),
      ruleId: `gt6ce:tag-${tagRes.trace.mode}`,
      tagTrace: tagRes.trace,
      notes,
    };
  }

  // 4. material.gt6ce.<matId>[.<slot>]
  const direct = lookupKey(storage, key);
  if (key.startsWith('material.gt6ce.')) {
    const suffix = key.slice('material.gt6ce.'.length);
    const dot = suffix.indexOf('.');
    const slot = dot >= 0 ? (suffix.slice(dot + 1) as Gt6ceMaterialSlot) : undefined;
    if (slot && GT6CE_ALLOWED_SLOTS.has(slot)) {
      notes.push(`材料词槽 .${slot}（用于特定形态去重或矿物别名，如铁矿/黄铁矿）。`);
    }
    return {
      key,
      locale,
      entryKind: 'batch',
      mechanism: direct !== undefined ? 'material-entry' : 'missing',
      resolvedValue: direct ?? null,
      ...(enValue !== undefined ? { enValue } : {}),
      ruleId: slot ? `gt6ce:material-slot-${slot}` : 'gt6ce:material-base',
      ...(kbRecord ? { kbRecord } : {}),
      notes,
    };
  }

  // 5. 模板定义键或静态杂项键
  const entryKind = classifyGt6ceKey(key, direct ?? enValue, { storage, kb: options.kb });
  if (entryKind === 'batch' && direct !== undefined) {
    notes.push('运行期格式化模板定义键，被 NameExpr.Format / TagNameTranslations 引用。');
    return {
      key,
      locale,
      entryKind: 'batch',
      mechanism: 'template-definition',
      resolvedValue: direct,
      ...(enValue !== undefined ? { enValue } : {}),
      ruleId: key.startsWith('block.gt6ce.ore_hosted') ? 'gt6ce:hosted-ore-template' : 'gt6ce:format-template',
      ...(kbRecord ? { kbRecord } : {}),
      notes,
    };
  }

  return {
    key,
    locale,
    entryKind,
    mechanism: direct !== undefined ? 'static-direct' : 'missing',
    resolvedValue: direct ?? null,
    ...(enValue !== undefined ? { enValue } : {}),
    ruleId: kbRecord?.kind === 'entity' ? 'gt6ce:kb-entity' : 'gt6ce:static-direct',
    ...(kbRecord ? { kbRecord } : {}),
    notes,
  };
}
