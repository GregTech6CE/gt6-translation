/**
 * 把材料知识库渲染成可选的 Markdown 阅读视图。
 *
 * 视图是只读产物：单一事实源是 `knowledge/materials.jsonl` 与
 * `knowledge/material-derivations.json`，目录内不再入库任何派生大表，
 * `kb render-md` 按需导出到 `packages/node/dist/materials/`。
 * 渲染必须确定性：同样的输入永远得到同样的字节。
 */
import {
  formatComposition,
  formatSymbol,
  type ExcludedPrefixCategory,
  type GlossaryDomain,
  type GlossaryRecord,
  type KnowledgeBase,
  type MaterialCategory,
  type MaterialRecord,
  type MaterialState,
  type RenderedDocs,
} from './types.ts';

const CATEGORY_TITLES: Record<MaterialCategory, string> = {
  element: '元素',
  compound: '化合物',
  alloy: '合金',
  mineral: '矿物',
  gem: '宝石',
  rock: '岩层',
  wood: '木头',
  fluid: '流体',
  food: '食物',
  dye: '染料',
  isotope: '同位素',
  particle: '粒子',
  other: '其他',
};

const CATEGORY_ORDER: MaterialCategory[] = [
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
];

const GLOSSARY_DOMAIN_TITLES: Record<GlossaryDomain, string> = {
  prefix: '形态前缀',
  affix: '词缀',
  tier: '等级',
  mechanic: '机制',
  ui: '界面',
  unit: '单位',
};

const GLOSSARY_DOMAIN_ORDER: GlossaryDomain[] = ['prefix', 'affix', 'tier', 'mechanic', 'ui', 'unit'];

const STATE_TITLES: Record<MaterialState, string> = {
  solid: '固态',
  liquid: '液态',
  gas: '气态',
  plasma: '等离子体',
  unknown: '未知',
};

const EVIDENCE_TITLES = {
  verified: '信源',
  inferred: '推断',
  unknown: '未知',
} as const;

const PARITY_TITLES = {
  active: 'GT6CE 在用',
  removed: 'GT6CE 停注',
  renamed: 'GT6CE 改名保留',
  'legacy-only': '仅 GT6 语料',
} as const;

const LEGACY_STATUS_TITLES = {
  legacy: '旧译',
  rejected: '不采用',
  proposed: '建议',
} as const;

const EXCLUDED_PREFIX_CATEGORY_TITLES: Record<ExcludedPrefixCategory, string> = {
  'op-unused': 'OP.java PREFIX_UNUSED 未启用',
  'orphan-legacy': '历史残留孤儿/别名死键',
  'external-compat': '零实例外部兼容监听前缀',
};

const EXCLUDED_PREFIX_CATEGORY_ORDER: ExcludedPrefixCategory[] = ['op-unused', 'orphan-legacy', 'external-compat'];

const MATERIAL_TABLE_HEADER =
  '| 英文名 | 中文名 | 符号 | 类别 | 形态 | 组成 | 出处 | 证据 | 语言键 | 备注 |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |';

const TERM_TABLE_HEADER =
  '| 英文名 | 中文名 | 域 | 构词模板 | 尾字消重 | 语言键 | 关联 | 备注 |\n| --- | --- | --- | --- | --- | --- | --- | --- |';

const GENERATED_NOTE = [
  '> 本文件由 `kb render-md` 从 `knowledge/materials.jsonl`、`knowledge/glossary.jsonl` 与',
  '> `knowledge/*-derivations.json` 自动生成，请勿手改；需要修改请改源文件后重新导出。',
];

/** Markdown 表格单元格转义：竖线与换行会破坏表格。 */
function cell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

function joinCell(parts: readonly string[]): string {
  return cell(parts.filter((part) => part !== '').join('；'));
}

function englishCell(record: MaterialRecord): string {
  const aliases = record.en.aliases ?? [];
  return aliases.length === 0
    ? cell(record.en.canonical)
    : cell(`${record.en.canonical}（别名：${aliases.join(', ')}）`);
}

function legacyParts(entries: readonly { text: string; status: keyof typeof LEGACY_STATUS_TITLES }[]): string[] {
  return entries.map((entry) => `${LEGACY_STATUS_TITLES[entry.status]}：${entry.text}`);
}

function chineseCell(record: MaterialRecord): string {
  const parts = legacyParts(record.zh.legacy ?? []);
  return parts.length === 0 ? cell(record.zh.canonical) : cell(`${record.zh.canonical}（${parts.join('；')}）`);
}

function statesCell(record: MaterialRecord): string {
  return record.states.map((state) => STATE_TITLES[state] ?? state).join('/');
}

function originCell(record: MaterialRecord): string {
  const also = record.origin.alsoIn ?? [];
  const suffix = also.length > 0 ? `（也见于：${also.join(', ')}）` : '';
  return cell(`${record.origin.kind} / ${record.origin.source}${suffix}`);
}

function evidenceCell(record: MaterialRecord): string {
  const label = EVIDENCE_TITLES[record.origin.evidence];
  const url = (record.origin.urls ?? [])[0];
  return url === undefined ? label : `[${label}](${url})`;
}

function keysCell(keys: { gt6?: string[]; gt6ce?: string[]; gt6w?: string[] } | undefined): string {
  const all = [...(keys?.gt6 ?? []), ...(keys?.gt6ce ?? []), ...(keys?.gt6w ?? [])];
  return all.length === 0 ? '—' : all.map((key) => `\`${key}\``).join(' ');
}

function sourceRefLabel(ref: string, fallback: string): string {
  const matched = /([^/#]+)#L\d+$/.exec(ref);
  return matched?.[1] ?? fallback;
}

function materialNotesCell(record: MaterialRecord): string {
  const parts: string[] = [];
  parts.push(`准入：${record.admission}`);
  if (record.notes) parts.push(record.notes);
  if (record.variantOf) parts.push(`形态变体：${record.variantOf}`);
  if (record.seeAlso && record.seeAlso.length > 0) parts.push(`关联：${record.seeAlso.join(', ')}`);
  if (record.allowSameZhReason) parts.push(`同中文名登记：${record.allowSameZhReason}`);
  if (record.targets.numericId !== undefined) parts.push(`数值 ID：${record.targets.numericId}`);
  parts.push(PARITY_TITLES[record.targets.gt6ce]);
  if (record.targets.mtRef) {
    parts.push(`GT6 收录：[${sourceRefLabel(record.targets.mtRef, 'MT.java')}](${record.targets.mtRef})`);
  }
  if (record.targets.modTag) parts.push(`mod 标签：${record.targets.modTag}`);
  return joinCell(parts);
}

function materialRow(record: MaterialRecord): string {
  const columns = [
    englishCell(record),
    chineseCell(record),
    cell(formatSymbol(record.symbol)),
    CATEGORY_TITLES[record.category],
    statesCell(record),
    record.composition === undefined ? '—' : cell(formatComposition(record.composition)),
    originCell(record),
    evidenceCell(record),
    keysCell(record.keys),
    materialNotesCell(record),
  ];
  return `| ${columns.join(' | ')} |`;
}

function patternCell(record: GlossaryRecord): string {
  if (!record.pattern) return '—';
  if (record.pattern.en) return cell(`\`${record.pattern.en}\` → \`${record.pattern.zh}\``);
  return cell(`\`${record.pattern.zh}\``);
}

function dedupSuffixCell(record: GlossaryRecord): string {
  const suffixes = record.dedupSuffix ?? [];
  return suffixes.length === 0 ? '—' : suffixes.map((suffix) => `\`${cell(suffix)}\``).join(' ');
}

function termNotesCell(record: GlossaryRecord): string {
  const parts: string[] = [`准入：${record.admission}`];
  if (record.notes) parts.push(record.notes);
  if (record.allowSameZhReason) parts.push(`同中文名登记：${record.allowSameZhReason}`);
  if (record.opRef) {
    parts.push(`源码：[${sourceRefLabel(record.opRef, 'OP.java')}](${record.opRef})`);
  }
  return joinCell(parts);
}

function termRow(record: GlossaryRecord, domainTitle: string): string {
  const aliases = record.en.aliases ?? [];
  const english = aliases.length === 0 ? record.en.canonical : `${record.en.canonical}（别名：${aliases.join(', ')}）`;
  const zhAliases = record.zh.aliases ?? [];
  const legacy = legacyParts(record.zh.legacy ?? []);
  const zhExtras: string[] = [];
  if (zhAliases.length > 0) zhExtras.push(`别名：${zhAliases.join(', ')}`);
  zhExtras.push(...legacy);
  const chinese = zhExtras.length === 0 ? record.zh.canonical : `${record.zh.canonical}（${zhExtras.join('；')}）`;
  const columns = [
    cell(english),
    cell(chinese),
    domainTitle,
    patternCell(record),
    dedupSuffixCell(record),
    keysCell(record.keys),
    cell((record.seeAlso ?? []).join(', ') || '—'),
    termNotesCell(record),
  ];
  return `| ${columns.join(' | ')} |`;
}

function compareByEnglish<T extends { id: string; en: { canonical: string } }>(left: T, right: T): number {
  const byEnglish = left.en.canonical.localeCompare(right.en.canonical, 'en');
  if (byEnglish !== 0) return byEnglish;
  return left.id.localeCompare(right.id, 'en');
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return groups;
}

function renderMaterials(materials: readonly MaterialRecord[]): string {
  const groups = groupBy(materials, (record) => record.category);
  const blocks: string[] = [];
  for (const category of CATEGORY_ORDER) {
    const group = groups.get(category);
    if (group === undefined || group.length === 0) continue;
    const rows = [...group].sort(compareByEnglish).map(materialRow);
    blocks.push(`## ${CATEGORY_TITLES[category]}（${group.length}）\n\n${MATERIAL_TABLE_HEADER}\n${rows.join('\n')}`);
  }
  return [
    '# 材料总表',
    '',
    ...GENERATED_NOTE,
    `> 条目数：${materials.length}。`,
    '',
    ...blocks.flatMap((block) => [block, '']),
  ].join('\n');
}

function renderGlossary(glossary: readonly GlossaryRecord[]): string {
  const groups = groupBy(glossary, (record) => record.domain);
  const blocks: string[] = [];
  for (const domain of GLOSSARY_DOMAIN_ORDER) {
    const group = groups.get(domain);
    if (group === undefined || group.length === 0) continue;
    const rows = [...group].sort(compareByEnglish).map((record) => termRow(record, GLOSSARY_DOMAIN_TITLES[domain]));
    blocks.push(`## ${GLOSSARY_DOMAIN_TITLES[domain]}（${group.length}）\n\n${TERM_TABLE_HEADER}\n${rows.join('\n')}`);
  }
  return [
    '# 规则术语总表',
    '',
    ...GENERATED_NOTE,
    `> 条目数：${glossary.length}。`,
    '',
    ...blocks.flatMap((block) => [block, '']),
  ].join('\n');
}

function renderDerivations(knowledgeBase: KnowledgeBase): string {
  const { derivations } = knowledgeBase;
  const familyBlocks = derivations.families.map((family) => {
    const template = family.template === undefined ? '—' : `\`${family.template.en}\` → \`${family.template.zh}\``;
    const patterns = family.keyPatterns.map((pattern) => `\`${pattern}\``).join(' ');
    return [`### ${family.id}`, '', family.description, '', `- 模板：${template}`, `- 键模式：${patterns}`].join('\n');
  });
  const placeholderRows = derivations.internalPlaceholders.map(
    (entry) => `| ${entry.keys.map((key) => `\`${key}\``).join(' ')} | ${cell(entry.reason)} |`,
  );
  const modifierRows = (derivations.deferredModifiers ?? []).map(
    (entry) => `| \`${entry.id}\` | ${entry.keys.map((key) => `\`${key}\``).join(' ')} | ${cell(entry.reason)} |`,
  );

  const lines = [
    '# 规则派生材料与占位配置',
    '',
    ...GENERATED_NOTE,
    '',
    '## 规则派生材料（material-derivations）',
    '',
    ...familyBlocks.flatMap((block) => [block, '']),
    '## 内部占位与彩蛋键',
    '',
    '| 语言键 | 说明 |',
    '| --- | --- |',
    ...placeholderRows,
    '',
  ];
  if (modifierRows.length > 0) {
    lines.push(
      '## 阶段一冻结修饰词与等级词（deferredModifiers）',
      '',
      '| 标识 | 语言键 | 说明 |',
      '| --- | --- | --- |',
      ...modifierRows,
      '',
    );
  }
  const { glossaryDerivations } = knowledgeBase;
  if (glossaryDerivations !== undefined) {
    const prefixGroups = groupBy(glossaryDerivations.excludedPrefixes, (entry) => entry.category);
    const prefixSummaryRows = EXCLUDED_PREFIX_CATEGORY_ORDER.filter((category) => prefixGroups.has(category)).map(
      (category) =>
        `| \`${category}\` | ${EXCLUDED_PREFIX_CATEGORY_TITLES[category]} | ${prefixGroups.get(category)!.length} |`,
    );
    lines.push('## 规则术语排除与多参数模板（glossary-derivations）', '');
    if (prefixSummaryRows.length > 0) {
      lines.push(
        '### 排除矿辞前缀分类统计（excludedPrefixes）',
        '',
        '| 分类 | 说明 | 键数 |',
        '| --- | --- | ---: |',
        ...prefixSummaryRows,
        '',
      );
    }
    if (glossaryDerivations.multiArgTemplates.length > 0) {
      lines.push(
        '### GT6CE 多参数复合模板（multiArgTemplates）',
        '',
        '| 语言键 | 英文模板 | 中文模板 | 说明 |',
        '| --- | --- | --- | --- |',
        ...glossaryDerivations.multiArgTemplates.map(
          (entry) => `| \`${entry.key}\` | \`${cell(entry.en)}\` | \`${cell(entry.zh)}\` | ${cell(entry.reason)} |`,
        ),
        '',
      );
    }
    if ((glossaryDerivations.domainTemplates ?? []).length > 0) {
      lines.push(
        '### GT6CE 域特化模板（domainTemplates）',
        '',
        '| 语言键 | 基础术语 | 语义域 | 英文模板 | 中文模板 | 说明 |',
        '| --- | --- | --- | --- | --- | --- |',
        ...(glossaryDerivations.domainTemplates ?? []).map(
          (entry) =>
            `| \`${entry.key}\` | \`${entry.baseId}\` | \`${entry.domain}\` | \`${cell(entry.en)}\` | \`${cell(entry.zh)}\` | ${cell(entry.reason ?? '—')} |`,
        ),
        '',
      );
    }
    if (glossaryDerivations.excludedTemplates.length > 0) {
      lines.push(
        '### 排除参数化模板组（excludedTemplates）',
        '',
        '| 键数 | 说明 |',
        '| ---: | --- |',
        ...glossaryDerivations.excludedTemplates.map((group) => `| ${group.keys.length} | ${cell(group.reason)} |`),
        '',
      );
    }
    if (glossaryDerivations.excludedTagParts.length > 0) {
      lines.push(
        '### 排除部件标签组（excludedTagParts）',
        '',
        '| 键数 | 说明 |',
        '| ---: | --- |',
        ...glossaryDerivations.excludedTagParts.map((group) => `| ${group.keys.length} | ${cell(group.reason)} |`),
        '',
      );
    }
  }
  return lines.join('\n');
}

function renderIndex(knowledgeBase: KnowledgeBase): string {
  const { materials, glossary, derivations } = knowledgeBase;
  const categoryCounts = groupBy(materials, (record) => record.category);
  const kindCounts = groupBy(materials, (record) => record.origin.kind);
  const evidenceCounts = groupBy(materials, (record) => record.origin.evidence);
  const admissionCounts = groupBy(materials, (record) => record.admission);

  const categoryTable = [
    '| 类别 | 条目数 |',
    '| --- | ---: |',
    ...CATEGORY_ORDER.filter((category) => categoryCounts.has(category)).map(
      (category) => `| ${CATEGORY_TITLES[category]} | ${categoryCounts.get(category)!.length} |`,
    ),
  ].join('\n');

  const kindTable = [
    '| 出处大类 | 条目数 |',
    '| --- | ---: |',
    ...[...kindCounts.keys()]
      .sort((left, right) => left.localeCompare(right, 'en'))
      .map((kind) => `| ${kind} | ${kindCounts.get(kind)!.length} |`),
  ].join('\n');

  const evidenceTable = [
    '| 证据等级 | 条目数 |',
    '| --- | ---: |',
    ...(['verified', 'inferred', 'unknown'] as const).map(
      (level) => `| ${EVIDENCE_TITLES[level]} | ${evidenceCounts.get(level)?.length ?? 0} |`,
    ),
  ].join('\n');

  const admissionTable = [
    '| 准入来源 | 条目数 |',
    '| --- | ---: |',
    ...[...admissionCounts.keys()]
      .sort((left, right) => left.localeCompare(right, 'en'))
      .map((admission) => `| \`${admission}\` | ${admissionCounts.get(admission)!.length} |`),
  ].join('\n');

  const fileRows = [`| [materials.md](materials.md) | 材料总表，${materials.length} 条，按类别分节 |`];
  if (glossary.length > 0) {
    fileRows.push(`| [glossary.md](glossary.md) | 规则术语总表，${glossary.length} 条，按域分节 |`);
  }
  fileRows.push(
    `| [derivations.md](derivations.md) | 规则派生族（${derivations.families.length}）、内部占位键与术语排除/多参配置 |`,
  );

  const glossaryDomainSection: string[] = [];
  if (glossary.length > 0) {
    const domainCounts = groupBy(glossary, (record) => record.domain);
    const domainTable = [
      '| 域 | 条目数 |',
      '| --- | ---: |',
      ...GLOSSARY_DOMAIN_ORDER.filter((domain) => domainCounts.has(domain)).map(
        (domain) => `| ${GLOSSARY_DOMAIN_TITLES[domain]} | ${domainCounts.get(domain)!.length} |`,
      ),
    ].join('\n');
    glossaryDomainSection.push('## 规则术语域分布', '', domainTable, '');
  }

  return [
    '# 材料与规则术语知识库导出',
    '',
    ...GENERATED_NOTE,
    '',
    '## 文件',
    '',
    '| 文件 | 内容 |',
    '| --- | --- |',
    ...fileRows,
    '',
    '## 材料类别分布',
    '',
    categoryTable,
    '',
    ...glossaryDomainSection,
    '## 准入来源分布',
    '',
    admissionTable,
    '',
    '## 出处大类分布',
    '',
    kindTable,
    '',
    '## 证据等级分布',
    '',
    evidenceTable,
    '',
  ].join('\n');
}

/** 渲染全部阅读视图；键是导出目录下的文件名（总览用 index.md，避免与仓库 docs/materials/README.md 混淆）。 */
export function renderMaterialsMarkdown(knowledgeBase: KnowledgeBase): RenderedDocs {
  const docs: RenderedDocs = {
    'index.md': renderIndex(knowledgeBase),
    'materials.md': renderMaterials(knowledgeBase.materials),
    'derivations.md': renderDerivations(knowledgeBase),
  };
  if (knowledgeBase.glossary.length > 0) {
    docs['glossary.md'] = renderGlossary(knowledgeBase.glossary);
  }
  return docs;
}
