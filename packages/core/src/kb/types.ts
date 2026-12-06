/**
 * 材料知识库的类型定义。
 *
 * 知识库是纯数据：`knowledge/materials.jsonl` 与 `knowledge/material-derivations.json` 是阶段一单一事实源；
 * `kb render-md` 只是按需导出。本模块不依赖 `node:*`，可在浏览器与 worker 中直接使用。
 */

/** 材料在 GT6/GT6CE 中注册的形态。 */
export type MaterialState = 'solid' | 'liquid' | 'gas' | 'plasma' | 'unknown';

/** 静态准入溯源锁。 */
export type MaterialAdmission =
  | 'rule:consensus'
  | 'rule:consensus-alias'
  | 'rule:wood-trim'
  | 'rule:dye-mojang'
  | 'rule:orthographic-merge'
  | 'manual:#61'
  | 'manual:#62'
  | 'manual:#63'
  | 'manual:#64';

/** 材料类别，同时决定文档分组；与 traits 正交。 */
export type MaterialCategory =
  | 'element'
  | 'compound'
  | 'alloy'
  | 'mineral'
  | 'gem'
  | 'rock'
  | 'wood'
  | 'fluid'
  | 'food'
  | 'dye'
  | 'isotope'
  | 'particle'
  | 'other';

/**
 * 受控特征词表，见 material.schema.json 的 `$defs.trait`。
 *
 * 只保留与 `category`/状态正交、且由规则驱动的特征。
 */
export type MaterialTrait =
  | 'metal'
  | 'ore'
  | 'dust-based'
  | 'chemical-acid'
  | 'magical'
  | 'radioactive'
  | 'celestial'
  | 'vanilla-derived'
  | 'biome-wood';

/** 名称首创出处大类。 */
export type OriginKind = 'real-world' | 'minecraft' | 'mod' | 'fiction' | 'gt6' | 'unknown';

/** 证据等级：外部信源明确写出、由证据推出、无证据。 */
export type EvidenceLevel = 'verified' | 'inferred' | 'unknown';

/** 材料在 GT6CE 中的收录状态。 */
export type CeParityStatus = 'active' | 'removed' | 'renamed' | 'legacy-only';

/** 规则术语所属域（阶段二启用，阶段一按可选空表处理）。 */
export type GlossaryDomain = 'prefix' | 'affix' | 'tier' | 'mechanic' | 'ui' | 'unit';

/** 历史/候选译名的状态。 */
export type LegacyTermStatus = 'legacy' | 'rejected' | 'proposed';

/** 一条历史或候选译名；`source` 说明它出现在哪份语料或文档里。 */
export interface LegacyTermEntry {
  text: string;
  source: string;
  status: LegacyTermStatus;
  note?: string;
}

/** 记录在各语料中的语言键；键是完整键名。 */
export interface MaterialKeys {
  gt6?: string[];
  gt6ce?: string[];
  gt6w?: string[];
}

export interface LocalizedEn {
  canonical: string;
  aliases?: string[];
}

export interface MaterialEn extends LocalizedEn {
  latin?: string;
  common?: string;
}

/** 材料与术语共用的中文模型。 */
export interface LocalizedZh {
  canonical: string;
  aliases?: string[];
  legacy?: LegacyTermEntry[];
  regionVariants?: Record<string, string>;
}

/** 源码提取的化学符号或短式记号。 */
export interface MaterialSymbol {
  gt6?: string;
  gt6ce?: string;
}

export interface MaterialOrigin {
  kind: OriginKind;
  source: string;
  alsoIn?: string[];
  evidence: EvidenceLevel;
  /** 只放外部首创信源；MT.java 等反循环出处放在 `targets.mtRef`。 */
  urls?: string[];
}

/** 材料在 GT6/GT6CE 中的落点。 */
export interface MaterialTargets {
  numericId?: number;
  modTag?: string;
  mtRef?: string;
  gt6ce: CeParityStatus;
}

/** 材料的组成信息：同时记录主分子式、来源、可选 GT6 记法与补充说明。 */
export interface MaterialComposition {
  /** 主化学式或组分式（无固定组成、占位式或未知时省略 composition 整体，不写 未知/unknown）。 */
  formula: string;
  /** 主化学式来源，如 现实、GT6、GT6CE、维基百科、Metallurgy 等。 */
  source: string;
  /** 若 GT6 内部简化/配平记法与主式不同，单独记录于此。 */
  gt6?: string;
  /** 补充说明（如近似式、水合物、混合物或配比说明）。 */
  note?: string;
}

export interface MaterialRecord {
  id: string;
  admission: MaterialAdmission;
  keys: MaterialKeys;
  en: MaterialEn;
  zh: LocalizedZh;
  symbol?: MaterialSymbol;
  category: MaterialCategory;
  states: MaterialState[];
  /** 无固定组成、占位式或未知时省略该字段，不写 `unknown` / `未知`。 */
  composition?: MaterialComposition;
  traits?: MaterialTrait[];
  origin: MaterialOrigin;
  targets: MaterialTargets;
  /** 同物质按物理形态拆为多条记录时，变体指向主材料 id（此时变体 keys 可为空）。 */
  variantOf?: string;
  /** 关联材料的 id，用于多义词消歧与同族形态互指。 */
  seeAlso?: string[];
  /** 允许与其他记录共用中文规范名的理由；未填写时撞车报错。 */
  allowSameZhReason?: string;
  notes?: string;
}

export type GlossaryKeys = MaterialKeys;

export interface GlossaryRecord {
  id: string;
  domain: GlossaryDomain;
  keys?: GlossaryKeys;
  en: LocalizedEn;
  zh: LocalizedZh;
  seeAlso?: string[];
  allowSameZhReason?: string;
  notes?: string;
}

/** 规则派生族：由基材按模板批量派生的键族。 */
export interface DerivationFamily {
  id: string;
  kind: 'derived';
  description: string;
  template?: { en: string; zh: string };
  keyPatterns: string[];
  flags?: string;
}

/** GT6 内部占位/彩蛋键。 */
export interface InternalPlaceholder {
  keys: string[];
  reason: string;
}

/** 阶段一冻结修饰词/等级词条目（阶段二迁入术语表）。 */
export interface DeferredModifier {
  id: string;
  keys: string[];
  reason: string;
}

export interface MaterialDerivationsConfig {
  version: 1;
  description?: string;
  families: DerivationFamily[];
  internalPlaceholders: InternalPlaceholder[];
  deferredModifiers?: DeferredModifier[];
}

/** 材料知识库（阶段一以 materials + derivations 为单一事实源，glossary 按可选空表处理）。 */
export interface KnowledgeBase {
  materials: MaterialRecord[];
  glossary: GlossaryRecord[];
  derivations: MaterialDerivationsConfig;
}

/** 将结构化组成格式化为单行文本（供 CLI 与 Markdown 导出使用）。 */
export function formatComposition(composition?: MaterialComposition): string {
  if (!composition) return '—';
  const extras: string[] = [`来源：${composition.source}`];
  if (composition.gt6) extras.push(`GT6：${composition.gt6}`);
  if (composition.note) extras.push(composition.note);
  return `${composition.formula}（${extras.join('；')}）`;
}

/** 将符号对象格式化为紧凑单行文本。 */
export function formatSymbol(symbol?: MaterialSymbol): string {
  if (!symbol) return '—';
  if (symbol.gt6 && symbol.gt6ce && symbol.gt6 !== symbol.gt6ce) {
    return `${symbol.gt6} / CE:${symbol.gt6ce}`;
  }
  return symbol.gt6 ?? symbol.gt6ce ?? '—';
}

/** 校验问题；`severity` 为 error 时知识库不可用。 */
export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  /** 出问题的记录 id 或语言键。 */
  subject?: string;
}

export interface ValidationStats {
  materials: number;
  glossary: number;
  families: number;
  internalPlaceholders: number;
  deferredModifiers: number;
  materialKeys: number;
  glossaryKeys: number;
  /** 证据等级分布，取代逐条 `origin.no-url` 警告。 */
  evidence: Record<EvidenceLevel, number>;
}

export interface ValidationReport {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  stats: ValidationStats;
}

/**
 * 联合对账结果。
 *
 * 每个目标键必须落在 coveredByMaterials / coveredByGlossary / coveredByDeferredModifiers /
 * internalPlaceholders / derivedByFamily 之一；`unaccounted` 必须为空。
 */
export interface ReconcileReport {
  targetName: string;
  total: number;
  coveredByMaterials: number;
  coveredByGlossary: number;
  coveredByDeferredModifiers: number;
  /** 每个派生族命中的键数。 */
  derivedByFamily: Record<string, number>;
  internalPlaceholders: number;
  unaccounted: string[];
  /** 同一目标键被多条记录声明（跨表或同表）。 */
  duplicatedKeys: string[];
  counts: {
    total: number;
    coveredByMaterials: number;
    coveredByGlossary: number;
    coveredByDeferredModifiers: number;
    derived: number;
    internalPlaceholders: number;
    unaccounted: number;
    duplicatedKeys: number;
  };
}

/** 查询命中的条目。 */
export interface QueryHit {
  kind: 'material' | 'glossary';
  id: string;
  en: string;
  zh: string;
  /** 命中字段，例如 `zh.canonical`、`keys.gt6`。 */
  matchedOn: string;
  material?: MaterialRecord;
  glossary?: GlossaryRecord;
}

export interface QueryOptions {
  /** 限定查询范围，默认同时查材料与可选术语。 */
  domain?: 'material' | 'glossary' | 'all';
  /** 返回条数上限，默认 20。 */
  limit?: number;
}

/** 渲染结果：文件名为导出目录下的相对路径。 */
export type RenderedDocs = Record<string, string>;
