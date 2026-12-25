import { describe, expect, it } from 'vitest';
import {
  collectKeyOwners,
  detectUnicodeRisks,
  extractGt6GlossaryTargetKeys,
  extractGt6ceGlossaryTargetKeys,
  extractJavaPlaceholders,
  formatComposition,
  formatSymbol,
  glossaryDerivationsSchema,
  glossaryRecordSchema,
  isExactGt6ceSyncMatch,
  materialDerivationsSchema,
  materialRecordSchema,
  parseJsonl,
  parseKnowledgeBase,
  queryKnowledgeBase,
  reconcileGlossaryKeys,
  reconcileMaterialKeys,
  renderMaterialsMarkdown,
  renderSyncGt6ceReport,
  syncGt6ceLang,
  validateJavaPlaceholderParity,
  validateKnowledgeBase,
  type GlossaryDerivationsConfig,
  type GlossaryRecord,
  type KnowledgeBase,
  type MaterialDerivationsConfig,
  type MaterialRecord,
} from '../src/kb/index.ts';

function material(overrides: Partial<MaterialRecord> & Pick<MaterialRecord, 'id'>): MaterialRecord {
  const base: MaterialRecord = {
    id: overrides.id,
    admission: 'rule:consensus',
    keys: {},
    en: { canonical: overrides.id },
    zh: { canonical: '测试' },
    category: 'other',
    states: ['solid'],
    origin: { kind: 'real-world', source: '现实', evidence: 'inferred' },
    targets: { gt6ce: 'legacy-only' },
  };
  return { ...base, ...overrides };
}

function glossary(overrides: Partial<GlossaryRecord> & Pick<GlossaryRecord, 'id'>): GlossaryRecord {
  const base: GlossaryRecord = {
    id: overrides.id,
    admission: 'rule:prefix-consensus',
    domain: 'prefix',
    en: { canonical: overrides.id },
    zh: { canonical: '术语' },
  };
  return { ...base, ...overrides };
}

const emptyDerivations: MaterialDerivationsConfig = { version: 1, families: [], internalPlaceholders: [] };
const emptyGlossaryDerivations: GlossaryDerivationsConfig = {
  version: 1,
  excludedPrefixes: [],
  multiArgTemplates: [],
  excludedTemplates: [],
  excludedTagParts: [],
};

function knowledgeBase(
  materials: MaterialRecord[],
  glossaryRecords: GlossaryRecord[] = [],
  derivations: MaterialDerivationsConfig = emptyDerivations,
  glossaryDerivations?: GlossaryDerivationsConfig,
): KnowledgeBase {
  return glossaryDerivations === undefined
    ? { materials, glossary: glossaryRecords, derivations }
    : { materials, glossary: glossaryRecords, derivations, glossaryDerivations };
}

describe('kb schema', () => {
  it('接受最小合法记录与合法 admission / symbol', () => {
    expect(materialRecordSchema.safeParse(material({ id: 'iron', symbol: { gt6: 'Fe', gt6ce: 'Fe' } })).success).toBe(
      true,
    );
    expect(materialRecordSchema.safeParse(material({ id: 'iron', admission: 'manual:#61' })).success).toBe(true);
    expect(glossaryRecordSchema.safeParse(glossary({ id: 'prefix-ingot' })).success).toBe(true);
  });

  it('拒绝非法 admission、空的 symbol、suffix 与工作流状态字段', () => {
    expect(materialRecordSchema.safeParse({ ...material({ id: 'iron' }), admission: 'manual' }).success).toBe(false);
    expect(materialRecordSchema.safeParse({ ...material({ id: 'iron' }), status: 'provisional' }).success).toBe(false);
    expect(materialRecordSchema.safeParse({ ...material({ id: 'iron' }), symbol: {} }).success).toBe(false);
    expect(
      materialRecordSchema.safeParse({ ...material({ id: 'black' }), en: { canonical: 'Black', suffix: 'Dye' } })
        .success,
    ).toBe(false);
    expect(
      materialRecordSchema.safeParse({ ...material({ id: 'black' }), zh: { canonical: '黑色', suffix: '染料' } })
        .success,
    ).toBe(false);
  });

  it('拒绝含 <br> 或空白的语言键', () => {
    const withBr = material({ id: 'iron', keys: { gt6: ['gt.material.Iron<br>gt.material.Fe'] } });
    expect(materialRecordSchema.safeParse(withBr).success).toBe(false);
    const withSpace = material({ id: 'iron', keys: { gt6: ['gt.material. Iron'] } });
    expect(materialRecordSchema.safeParse(withSpace).success).toBe(false);
  });

  it('拒绝未知字段与非 kebab-case 的 id', () => {
    expect(materialRecordSchema.safeParse({ ...material({ id: 'iron' }), extra: 1 }).success).toBe(false);
    expect(materialRecordSchema.safeParse(material({ id: 'Iron' })).success).toBe(false);
  });

  it('composition 可省略，但写了就必须含非空 formula 与 source', () => {
    const withComp = material({ id: 'iron', composition: { formula: 'Fe', source: '现实' } });
    expect(materialRecordSchema.safeParse(withComp).success).toBe(true);
    expect(formatComposition(withComp.composition)).toBe('Fe（来源：现实）');
    expect(formatSymbol({ gt6: 'Fe', gt6ce: 'Fe' })).toBe('Fe');
    expect(formatSymbol({ gt6: 'P', gt6ce: 'Ca₃(PO₄)₂' })).toBe('P / CE:Ca₃(PO₄)₂');
    expect(
      materialRecordSchema.safeParse({ ...material({ id: 'iron' }), composition: { formula: '', source: '现实' } })
        .success,
    ).toBe(false);
    expect(materialRecordSchema.safeParse({ ...material({ id: 'iron' }), composition: 'Fe' }).success).toBe(false);
  });

  it('traits 只接受与类别正交的受控词', () => {
    expect(materialRecordSchema.safeParse(material({ id: 'iron', traits: ['metal', 'ore'] })).success).toBe(true);
    expect(materialRecordSchema.safeParse({ ...material({ id: 'iron' }), traits: ['wood'] }).success).toBe(false);
    expect(materialRecordSchema.safeParse({ ...material({ id: 'iron' }), traits: ['removed-in-ce'] }).success).toBe(
      false,
    );
  });

  it('zh.legacy 是带 source 与 status 的条目数组', () => {
    const record = material({
      id: 'trinium',
      zh: { canonical: '三元金属', legacy: [{ text: '特林金属', source: 'gt6-lang', status: 'legacy' }] },
    });
    expect(materialRecordSchema.safeParse(record).success).toBe(true);
    expect(
      materialRecordSchema.safeParse({ ...record, zh: { canonical: '三元金属', legacy: '特林金属' } }).success,
    ).toBe(false);
    expect(
      materialRecordSchema.safeParse({
        ...record,
        zh: { canonical: '三元金属', legacy: [{ text: '特林金属', source: 'gt6-lang', status: 'obsolete' }] },
      }).success,
    ).toBe(false);
  });

  it('派生配置 schema 支持 deferredModifiers 并拒绝非法族类型与重复元素', () => {
    const config: MaterialDerivationsConfig = {
      version: 1,
      families: [
        {
          id: 'antimatter',
          kind: 'derived',
          description: '反物质镜像',
          template: { en: 'Anti{base}', zh: '反{base}' },
          keyPatterns: ['^gt\\.material\\.Anti[A-Z]'],
        },
      ],
      internalPlaceholders: [{ keys: ['gt.material.NULL'], reason: '占位' }],
      deferredModifiers: [
        { id: 'dark', keys: ['gt.material.Dark', 'material.gt6ce.dark'], reason: '阶段二迁入术语表' },
      ],
    };
    expect(materialDerivationsSchema.safeParse(config).success).toBe(true);
    expect(materialDerivationsSchema.safeParse({ ...config, version: 2 }).success).toBe(false);
    expect(
      materialDerivationsSchema.safeParse({ ...config, families: [{ ...config.families[0], kind: 'exact' }] }).success,
    ).toBe(false);
    expect(materialRecordSchema.safeParse({ ...material({ id: 'iron' }), states: ['solid', 'solid'] }).success).toBe(
      false,
    );
    expect(materialRecordSchema.safeParse({ ...material({ id: 'iron' }), traits: ['metal', 'metal'] }).success).toBe(
      false,
    );
    expect(
      materialRecordSchema.safeParse({ ...material({ id: 'iron' }), en: { canonical: 'Iron', aliases: ['Fe', 'Fe'] } })
        .success,
    ).toBe(false);
  });

  it('阶段二术语与术语派生配置 schema 校验 pattern / dedupSuffix / opRef 与四类排除桶', () => {
    const richTerm = glossary({
      id: 'prefix-ore-small',
      admission: 'manual:#66',
      domain: 'prefix',
      keys: { gt6: ['oredict.prefix.oreSmall'], gt6ce: ['block.gt6ce.ore_small'] },
      en: { canonical: 'Small Ore' },
      zh: { canonical: '贫瘠矿石' },
      pattern: { en: 'Small {mat} Ore', zh: '贫瘠{mat}矿石' },
      dedupSuffix: ['矿'],
      opRef:
        'https://github.com/GregTech6/gregtech6/blob/3703e40308c8c030763fd6297dea8b210d2a77b1/src/main/java/gregapi/data/OP.java#L100',
    });
    expect(glossaryRecordSchema.safeParse(richTerm).success).toBe(true);
    expect(glossaryRecordSchema.safeParse({ ...richTerm, pattern: { zh: '贫瘠{mat}矿石' } }).success).toBe(true);
    expect(glossaryRecordSchema.safeParse({ ...richTerm, admission: 'manual:#99' }).success).toBe(false);
    expect(glossaryRecordSchema.safeParse({ ...richTerm, dedupSuffix: [] }).success).toBe(false);
    expect(glossaryRecordSchema.safeParse({ ...richTerm, dedupSuffix: ['矿', '矿'] }).success).toBe(false);
    expect(glossaryRecordSchema.safeParse({ ...richTerm, opRef: 'OP.java#L100' }).success).toBe(false);

    const glossaryDerivations: GlossaryDerivationsConfig = {
      version: 1,
      excludedPrefixes: [
        {
          key: 'oredict.prefix.oreDense',
          category: 'external-compat',
          reason: '零实例外部兼容前缀',
          opRef: 'https://example.org/OP.java#L200',
        },
      ],
      multiArgTemplates: [
        { key: 'block.gt6ce.ore_hosted', en: '%1$s %2$s', zh: '%1$s%2$s', reason: '双参数宿主矿石模板' },
      ],
      domainTemplates: [
        { key: 'item.gt6ce.dust.wood', baseId: 'prefix-dust', domain: 'wood', en: '%s Pulp', zh: '%s锯末' },
      ],
      excludedTemplates: [{ keys: ['item.gt6ce.electric_tool.empty'], reason: '电动工具包装模板' }],
      excludedTagParts: [{ keys: ['gt6ce.tag.part.aggregate'], reason: '非线缆/管道部件标签' }],
    };
    expect(glossaryDerivationsSchema.safeParse(glossaryDerivations).success).toBe(true);
    expect(glossaryDerivationsSchema.safeParse({ ...glossaryDerivations, version: 2 }).success).toBe(false);
    expect(
      glossaryDerivationsSchema.safeParse({
        ...glossaryDerivations,
        domainTemplates: [
          { key: 'item.gt6ce.dust.invalid', baseId: 'prefix-dust', domain: 'unknown', en: '%s', zh: '%s' },
        ],
      }).success,
    ).toBe(false);
    expect(
      glossaryDerivationsSchema.safeParse({
        ...glossaryDerivations,
        excludedPrefixes: [{ key: 'oredict.prefix.foo', category: 'unknown', reason: '非法分类' }],
      }).success,
    ).toBe(false);
    expect(
      glossaryDerivationsSchema.safeParse({
        ...glossaryDerivations,
        excludedTemplates: [{ keys: [], reason: '空列表' }],
      }).success,
    ).toBe(false);
  });
});

describe('kb loader', () => {
  it('逐行解析并报告坏行行号', () => {
    const text = `${JSON.stringify(material({ id: 'a' }))}\n\nnot-json\n${JSON.stringify(material({ id: 'b' }))}\n`;
    const parsed = parseJsonl(text, materialRecordSchema, 'materials.jsonl');
    expect(parsed.records.map((record) => record.id)).toEqual(['a', 'b']);
    expect(parsed.issues).toHaveLength(1);
    expect(parsed.issues[0]?.line).toBe(3);
  });

  it('阶段一省略 glossary 时默认按空表解析', () => {
    const parsed = parseKnowledgeBase({
      materials: `${JSON.stringify(material({ id: 'iron' }))}\n`,
      derivations: JSON.stringify(emptyDerivations),
    });
    expect(parsed.issues).toHaveLength(0);
    expect(parsed.knowledgeBase?.materials).toHaveLength(1);
    expect(parsed.knowledgeBase?.glossary).toEqual([]);
    expect(parsed.knowledgeBase?.derivations.families).toHaveLength(0);
  });

  it('任一文件结构错误时不返回半成品', () => {
    const parsed = parseKnowledgeBase({
      materials: `${JSON.stringify(material({ id: 'iron' }))}\n`,
      derivations: '{}',
    });
    expect(parsed.knowledgeBase).toBeUndefined();
    expect(parsed.issues.length).toBeGreaterThan(0);

    const badGlossaryDeriv = parseKnowledgeBase({
      materials: `${JSON.stringify(material({ id: 'iron' }))}\n`,
      derivations: JSON.stringify(emptyDerivations),
      glossary: `${JSON.stringify(glossary({ id: 'prefix-ingot' }))}\n`,
      glossaryDerivations: '{"version": 2}',
    });
    expect(badGlossaryDeriv.knowledgeBase).toBeUndefined();
    expect(badGlossaryDeriv.issues.some((issue) => issue.source === 'glossary-derivations.json')).toBe(true);
  });

  it('阶段二同时解析 glossary 与 glossaryDerivations', () => {
    const parsed = parseKnowledgeBase({
      materials: `${JSON.stringify(material({ id: 'iron' }))}\n`,
      derivations: JSON.stringify(emptyDerivations),
      glossary: `${JSON.stringify(glossary({ id: 'prefix-ingot' }))}\n`,
      glossaryDerivations: JSON.stringify(emptyGlossaryDerivations),
    });
    expect(parsed.issues).toHaveLength(0);
    expect(parsed.knowledgeBase?.glossary).toHaveLength(1);
    expect(parsed.knowledgeBase?.glossaryDerivations).toEqual(emptyGlossaryDerivations);
  });
});

describe('kb validate', () => {
  it('干净知识库通过且对 TNT 全大写缩写免报未翻译 warning', () => {
    const report = validateKnowledgeBase(
      [
        material({
          id: 'iron',
          en: { canonical: 'Iron' },
          zh: { canonical: '铁' },
          keys: { gt6: ['gt.material.Iron'] },
        }),
        material({ id: 'tnt', en: { canonical: 'TNT' }, zh: { canonical: 'TNT' }, keys: { gt6: ['gt.material.TNT'] } }),
      ],
      emptyDerivations,
    );
    expect(report.ok).toBe(true);
    expect(report.errors).toHaveLength(0);
    expect(report.warnings).toHaveLength(0);
    expect(report.stats.materials).toBe(2);
    expect(report.stats.materialKeys).toBe(2);
  });

  it('id 重复与键重复（含与 deferredModifiers 跨表重复）报错', () => {
    const report = validateKnowledgeBase(
      [
        material({ id: 'iron', keys: { gt6: ['gt.material.Iron'] } }),
        material({ id: 'iron', keys: { gt6: ['gt.material.Iron'] } }),
      ],
      {
        version: 1,
        families: [],
        internalPlaceholders: [],
        deferredModifiers: [{ id: 'iron-mod', keys: ['gt.material.Iron'], reason: '冲突测试' }],
      },
    );
    expect(report.ok).toBe(false);
    expect(report.errors.map((error) => error.code)).toContain('id.duplicate');
    expect(report.errors.map((error) => error.code)).toContain('key.duplicate');
  });

  it('反循环出处门禁：origin.urls 拦截 MT.java、主仓根地址与残缺括号链接', () => {
    const report = validateKnowledgeBase(
      [
        material({
          id: 'iron',
          zh: { canonical: '铁' },
          origin: {
            kind: 'real-world',
            source: '现实',
            evidence: 'verified',
            urls: ['https://github.com/GregTech6/gregtech6/blob/master/src/main/java/gregapi/data/MT.java'],
          },
        }),
        material({
          id: 'granite',
          zh: { canonical: '花岗岩' },
          origin: {
            kind: 'real-world',
            source: '现实',
            evidence: 'verified',
            urls: ['https://github.com/GregTech6CE/GregTech6'],
          },
        }),
        material({
          id: 'bark',
          zh: { canonical: '树皮' },
          origin: {
            kind: 'real-world',
            source: '现实',
            evidence: 'verified',
            urls: ['https://en.wikipedia.org/wiki/Bark_(botany'],
          },
        }),
      ],
      emptyDerivations,
    );
    expect(report.ok).toBe(false);
    expect(report.errors.filter((error) => error.code === 'origin.mt-ref')).toHaveLength(2);
    expect(report.errors.filter((error) => error.code === 'url.unbalanced-parens')).toHaveLength(1);
  });

  it('拦截未还原的 Unicode 转义字面量', () => {
    const report = validateKnowledgeBase(
      [
        material({
          id: 'uf6',
          zh: { canonical: '六氟化铀' },
          symbol: { gt6: 'UF\\u2086' },
        }),
      ],
      emptyDerivations,
    );
    expect(report.ok).toBe(false);
    expect(report.errors.map((error) => error.code)).toContain('unicode.literal-escape');
  });

  it('中文撞车未登记时报错，登记 allowSameZhReason 后通过', () => {
    const first = material({
      id: 'nikoline-alloy',
      en: { canonical: 'Nikoline Alloy' },
      zh: { canonical: '蓝石合金' },
    });
    const second = material({
      id: 'electrotine-alloy',
      en: { canonical: 'Electrotine Alloy' },
      zh: { canonical: '蓝石合金' },
    });
    const failing = validateKnowledgeBase([first, second], emptyDerivations);
    expect(failing.ok).toBe(false);
    expect(failing.errors.map((error) => error.code)).toEqual(['zh.collision', 'zh.collision']);

    const allowed = validateKnowledgeBase(
      [
        { ...first, allowSameZhReason: '同一 Nikolite 系合金，历史合用' },
        { ...second, allowSameZhReason: '同一 Nikolite 系合金，历史合用' },
      ],
      emptyDerivations,
    );
    expect(allowed.ok).toBe(true);
    expect(allowed.warnings).toHaveLength(0);
  });

  it('规范译名含顿号或占位元信息报错', () => {
    const report = validateKnowledgeBase([material({ id: 'foo', zh: { canonical: '甲、乙' } })], emptyDerivations);
    expect(report.ok).toBe(false);
    expect(report.errors[0]?.code).toBe('zh.forbidden-separator');

    const placeholderReport = validateKnowledgeBase(
      [material({ id: 'hsla', zh: { canonical: '未译（建议：HSLA钢）' } })],
      emptyDerivations,
    );
    expect(placeholderReport.ok).toBe(false);
    expect(placeholderReport.errors[0]?.code).toBe('zh.placeholder-meta');
  });

  it('variantOf 与 seeAlso 校验自引用、悬空引用，且有效变体可跳过 parity.missing-ce-key', () => {
    const base = material({
      id: 'oxygen',
      keys: { gt6: ['gt.material.Oxygen'], gt6ce: ['material.gt6ce.oxygen'] },
      en: { canonical: 'Oxygen' },
      zh: { canonical: '氧气' },
      states: ['gas'],
      targets: { gt6ce: 'active' },
      seeAlso: ['oxygen-liquid'],
    });
    const liquid = material({
      id: 'oxygen-liquid',
      variantOf: 'oxygen',
      en: { canonical: 'Liquid Oxygen' },
      zh: { canonical: '液氧' },
      states: ['liquid'],
      targets: { gt6ce: 'active' },
      seeAlso: ['oxygen'],
    });
    const okReport = validateKnowledgeBase([base, liquid], emptyDerivations);
    expect(okReport.ok).toBe(true);
    expect(okReport.warnings).toHaveLength(0);

    const selfReport = validateKnowledgeBase([material({ id: 'loop', variantOf: 'loop' })], emptyDerivations);
    expect(selfReport.ok).toBe(false);
    expect(selfReport.errors.map((error) => error.code)).toContain('material.self-variant');

    const danglingReport = validateKnowledgeBase(
      [material({ id: 'orphan', variantOf: 'missing-id', seeAlso: ['missing-see-also'] })],
      emptyDerivations,
    );
    expect(danglingReport.ok).toBe(false);
    expect(danglingReport.errors.map((error) => error.code)).toContain('material.dangling-variant');
    expect(danglingReport.errors.map((error) => error.code)).toContain('kb.dangling-see-also');
  });

  it('targets.gt6ce 与 gt6ce 键必须自洽', () => {
    const report = validateKnowledgeBase(
      [material({ id: 'iron', targets: { gt6ce: 'removed' }, keys: { gt6ce: ['material.gt6ce.iron'] } })],
      emptyDerivations,
    );
    expect(report.ok).toBe(false);
    expect(report.errors.map((error) => error.code)).toContain('parity.removed-with-key');
  });

  it('无法编译的派生族正则报错', () => {
    const report = validateKnowledgeBase([], {
      version: 1,
      families: [{ id: 'bad', kind: 'derived', description: '坏正则', keyPatterns: ['('] }],
      internalPlaceholders: [],
    });
    expect(report.ok).toBe(false);
    expect(report.errors[0]?.code).toBe('derivation.bad-regex');
  });

  it('composition 含未知占位或 notes 含也见于时报告对应问题', () => {
    const report = validateKnowledgeBase(
      [
        material({
          id: 'ardite',
          composition: { formula: '未知（GT6 元素符号 Ar）', source: 'GT6' },
          notes: '也见于：GT6',
        }),
      ],
      emptyDerivations,
    );
    expect(report.ok).toBe(false);
    expect(report.errors.map((entry) => entry.code)).toContain('composition.unknown');
    expect(report.warnings.map((entry) => entry.code)).toContain('notes.also-in');
  });

  it('阶段二术语校验：干净配置零 warning；拦截乱序 id、非法 dedupSuffix、非法 pattern 与跨表键冲突', () => {
    const cleanGlossary = [
      glossary({
        id: 'modifier-dark',
        admission: 'rule:modifier-consensus',
        domain: 'affix',
        keys: { gt6: ['gt.material.Dark'], gt6ce: ['material.gt6ce.dark'] },
        en: { canonical: 'Dark' },
        zh: { canonical: '暗色' },
        pattern: { zh: '暗色{mat}' },
      }),
      glossary({
        id: 'prefix-ore-small',
        admission: 'manual:#66',
        domain: 'prefix',
        keys: { gt6: ['oredict.prefix.oreSmall'], gt6ce: ['block.gt6ce.ore_small'] },
        en: { canonical: 'Small Ore' },
        zh: { canonical: '贫瘠矿石' },
        pattern: { en: 'Small {mat} Ore', zh: '贫瘠{mat}矿石' },
        dedupSuffix: ['矿'],
      }),
    ];
    const cleanGlossaryDeriv: GlossaryDerivationsConfig = {
      version: 1,
      excludedPrefixes: [{ key: 'oredict.prefix.oreDense', category: 'external-compat', reason: '外部兼容' }],
      multiArgTemplates: [{ key: 'block.gt6ce.ore_hosted', en: '%1$s %2$s', zh: '%1$s%2$s', reason: '宿主矿石' }],
      excludedTemplates: [{ keys: ['item.gt6ce.electric_tool.empty'], reason: '电动工具' }],
      excludedTagParts: [{ keys: ['gt6ce.tag.part.aggregate'], reason: '非线缆/管道标签' }],
    };

    const okReport = validateKnowledgeBase([], emptyDerivations, cleanGlossary, cleanGlossaryDeriv);
    expect(okReport.ok).toBe(true);
    expect(okReport.errors).toHaveLength(0);
    expect(okReport.warnings).toHaveLength(0);
    expect(okReport.stats.glossary).toBe(2);
    expect(okReport.stats.glossaryKeys).toBe(4);
    expect(okReport.stats.glossaryExcludedKeys).toBe(4);

    const badReport = validateKnowledgeBase(
      [material({ id: 'iron', zh: { canonical: '铁' }, keys: { gt6: ['gt.material.Iron'] } })],
      emptyDerivations,
      [
        glossary({
          id: 'prefix-z',
          zh: { canonical: '后排' },
          pattern: { zh: '甲、乙{mat}' },
          dedupSuffix: ['{mat}'],
          opRef: 'https://example.org/OP.java_(broken#L1',
        }),
        glossary({
          id: 'prefix-a',
          zh: { canonical: '前排' },
          keys: { gt6: ['oredict.prefix.oreDense'] },
        }),
      ],
      {
        version: 1,
        excludedPrefixes: [{ key: 'oredict.prefix.oreDense', category: 'external-compat', reason: '冲突' }],
        multiArgTemplates: [{ key: 'block.gt6ce.stone', en: '%s %s', zh: '石、块', reason: '非法顿号' }],
        excludedTemplates: [{ keys: ['oredict.prefix.oreDense'], reason: '内部重复' }],
        excludedTagParts: [],
      },
    );
    expect(badReport.ok).toBe(false);
    const codes = badReport.errors.map((entry) => entry.code);
    expect(codes).toContain('id.unsorted');
    expect(codes).toContain('glossary.invalid-dedup-suffix');
    expect(codes).toContain('zh.forbidden-separator');
    expect(codes).toContain('url.unbalanced-parens');
    expect(codes).toContain('glossary-derivation.duplicate-key');
    expect(codes).toContain('key.duplicate');
  });
});

describe('kb reconcile', () => {
  const derivations: MaterialDerivationsConfig = {
    version: 1,
    families: [
      { id: 'antimatter', kind: 'derived', description: '反物质镜像', keyPatterns: ['^gt\\.material\\.Anti[A-Z]'] },
    ],
    internalPlaceholders: [{ keys: ['gt.material.NULL'], reason: '占位' }],
    deferredModifiers: [{ id: 'dark', keys: ['gt.material.Dark'], reason: '阶段二迁入术语表' }],
  };

  it('把目标键 100% 分类为材料/术语/冻结修饰词/派生/占位/未解释', () => {
    const materials = [material({ id: 'iron', keys: { gt6: ['gt.material.Iron'] } })];
    const terms = [glossary({ id: 'prefix-ingot', keys: { gt6: ['gt.material.IngotTerm'] } })];
    const report = reconcileMaterialKeys(
      materials,
      derivations,
      [
        'gt.material.Iron',
        'gt.material.IngotTerm',
        'gt.material.Dark',
        'gt.material.AntiIron',
        'gt.material.NULL',
        'gt.material.Mystery',
      ],
      'gt6',
      terms,
    );
    expect(report.counts).toEqual({
      total: 6,
      coveredByMaterials: 1,
      coveredByGlossary: 1,
      coveredByDeferredModifiers: 1,
      derived: 1,
      internalPlaceholders: 1,
      unaccounted: 1,
      duplicatedKeys: 0,
    });
    expect(report.derivedByFamily).toEqual({ antimatter: 1 });
    expect(report.unaccounted).toEqual(['gt.material.Mystery']);
  });

  it('重复键只统计一次并报告归属冲突', () => {
    const materials = [
      material({ id: 'iron', keys: { gt6: ['gt.material.Iron'] } }),
      material({ id: 'iron-dupe', keys: { gt6: ['gt.material.Iron'] } }),
    ];
    const report = reconcileMaterialKeys(materials, emptyDerivations, ['gt.material.Iron', 'gt.material.Iron'], 'gt6');
    expect(report.counts.total).toBe(1);
    expect(report.duplicatedKeys).toEqual(['gt.material.Iron']);
  });

  it('材料与冻结修饰词跨表重复键也报告 duplicatedKeys', () => {
    const materials = [material({ id: 'dark-mat', keys: { gt6: ['gt.material.Dark'] } })];
    const report = reconcileMaterialKeys(materials, derivations, ['gt.material.Dark'], 'gt6');
    expect(report.duplicatedKeys).toEqual(['gt.material.Dark']);
    expect(report.counts.duplicatedKeys).toBe(1);
  });

  it('同一条记录在两个命名空间写同一个键不算重复归属', () => {
    const terms = [
      glossary({ id: 'prefix-billet', keys: { gt6: ['oredict.prefix.billet'], gt6ce: ['oredict.prefix.billet'] } }),
    ];
    const report = reconcileMaterialKeys([], emptyDerivations, ['oredict.prefix.billet'], 'prefix', terms);
    expect(report.counts.coveredByGlossary).toBe(1);
    expect(report.duplicatedKeys).toEqual([]);
    expect(collectKeyOwners(terms, 'glossary').get('oredict.prefix.billet')).toEqual(['glossary:prefix-billet']);
  });

  it('术语域目标键抽取正确区分 GT6/GT6CE 范围并覆盖 %1$s / tag.form / #11', () => {
    expect(
      extractGt6GlossaryTargetKeys([
        'S:oredict.prefix.ingot',
        'S:gt.lang.pipe.stats.stepsize',
        'S:gt.material.Iron',
        'S:gt.lang.other',
      ]),
    ).toEqual(['oredict.prefix.ingot', 'gt.lang.pipe.stats.stepsize']);

    expect(
      extractGt6ceGlossaryTargetKeys({
        'oredict.prefix.ingot': 'Ingot',
        'item.gt6ce.ingot': '%s Ingot',
        'item.gt6ce.colored_panel': '%1$s %2$s',
        'item.gt6ce.static_item': 'Static Item',
        'block.gt6ce.ore_hosted': '%1$s %2$s',
        'block.gt6ce.static_block': 'Static Block',
        'gt6ce.tag.part.wire_01': '1x Wire',
        'gt6ce.tag.form.storage_blocks': 'Storage Block of %s',
        'tooltip.gt6ce.pipe.stepsize': 'Routing Step Size: %s',
        'material.gt6ce.iron': 'Iron',
      }),
    ).toEqual([
      'oredict.prefix.ingot',
      'item.gt6ce.ingot',
      'item.gt6ce.colored_panel',
      'block.gt6ce.ore_hosted',
      'gt6ce.tag.part.wire_01',
      'gt6ce.tag.form.storage_blocks',
      'tooltip.gt6ce.pipe.stepsize',
    ]);
  });

  it('reconcileGlossaryKeys 100% 分类六类桶并检出未解释与跨桶重复键', () => {
    const terms = [
      glossary({
        id: 'prefix-ingot',
        keys: { gt6: ['oredict.prefix.ingot'], gt6ce: ['oredict.prefix.ingot', 'item.gt6ce.ingot'] },
      }),
    ];
    const glossaryDeriv: GlossaryDerivationsConfig = {
      version: 1,
      excludedPrefixes: [
        { key: 'oredict.prefix.alloy', category: 'op-unused', reason: 'unused' },
        { key: 'oredict.prefix.blockOre', category: 'orphan-legacy', reason: 'orphan', aliasOf: 'blockRaw' },
        { key: 'oredict.prefix.oreDense', category: 'external-compat', reason: 'compat' },
      ],
      multiArgTemplates: [{ key: 'block.gt6ce.ore_hosted', en: '%1$s %2$s', zh: '%1$s%2$s', reason: '宿主矿石' }],
      domainTemplates: [
        { key: 'item.gt6ce.ingot.fuel', baseId: 'prefix-ingot', domain: 'fuel', en: '%s Brick', zh: '%s锭' },
      ],
      excludedTemplates: [{ keys: ['item.gt6ce.electric_tool.empty'], reason: '电动工具' }],
      excludedTagParts: [{ keys: ['gt6ce.tag.part.aggregate'], reason: '非线缆/管道标签' }],
    };

    const report = reconcileGlossaryKeys(
      terms,
      glossaryDeriv,
      [
        'oredict.prefix.ingot',
        'oredict.prefix.alloy',
        'oredict.prefix.blockOre',
        'oredict.prefix.oreDense',
        'block.gt6ce.ore_hosted',
        'item.gt6ce.ingot.fuel',
        'item.gt6ce.electric_tool.empty',
        'gt6ce.tag.part.aggregate',
        'oredict.prefix.unaccountedKey',
      ],
      'glossary-test',
    );
    expect(report.counts).toEqual({
      total: 9,
      coveredByGlossary: 1,
      excludedPrefixes: 3,
      multiArgTemplates: 1,
      domainTemplates: 1,
      excludedTemplates: 1,
      excludedTagParts: 1,
      unaccounted: 1,
      duplicatedKeys: 0,
    });
    expect(report.excludedPrefixesByCategory).toEqual({
      'op-unused': 1,
      'orphan-legacy': 1,
      'external-compat': 1,
    });
    expect(report.unaccounted).toEqual(['oredict.prefix.unaccountedKey']);

    const dupReport = reconcileGlossaryKeys(
      [glossary({ id: 'dup', keys: { gt6: ['oredict.prefix.alloy'] } })],
      glossaryDeriv,
      ['oredict.prefix.alloy'],
      'dup-test',
    );
    expect(dupReport.duplicatedKeys).toEqual(['oredict.prefix.alloy']);
    expect(dupReport.counts.duplicatedKeys).toBe(1);

    const badDomainReport = validateKnowledgeBase([], emptyDerivations, terms, {
      ...glossaryDeriv,
      domainTemplates: [
        { key: 'item.gt6ce.dust.wood', baseId: 'prefix-missing', domain: 'wood', en: '%s Pulp', zh: '%s锯末、粉' },
      ],
    });
    expect(badDomainReport.errors.some((issue) => issue.code === 'glossary-derivation.dangling-base-id')).toBe(true);
    expect(badDomainReport.errors.some((issue) => issue.code === 'zh.forbidden-separator')).toBe(true);
  });
});

describe('kb query', () => {
  const kb = knowledgeBase(
    [
      material({
        id: 'trinium',
        keys: { gt6: ['gt.material.Trinium'], gt6ce: ['material.gt6ce.trinium'] },
        en: { canonical: 'Trinium', aliases: ['Ke'] },
        zh: { canonical: '三元金属', legacy: [{ text: '特林金属', source: 'gt6-lang', status: 'legacy' }] },
        symbol: { gt6: 'Ke', gt6ce: 'Ke' },
      }),
      material({
        id: 'black',
        en: { canonical: 'Black' },
        zh: { canonical: '黑色' },
      }),
    ],
    [
      glossary({
        id: 'prefix-ingot',
        admission: 'manual:#66',
        en: { canonical: 'Ingot' },
        zh: { canonical: '锭' },
        pattern: { en: '{mat} Ingot', zh: '{mat}锭' },
        dedupSuffix: ['矿'],
      }),
    ],
  );

  it('按 id、中文、英文别名、符号、模板与语言键命中', () => {
    expect(queryKnowledgeBase(kb, 'trinium')[0]?.id).toBe('trinium');
    expect(queryKnowledgeBase(kb, '三元金属')[0]?.matchedOn).toBe('zh.canonical');
    expect(queryKnowledgeBase(kb, 'Ke')[0]?.id).toBe('trinium');
    expect(queryKnowledgeBase(kb, 'gt.material.Trinium')[0]?.matchedOn).toBe('keys.gt6');
    expect(queryKnowledgeBase(kb, '特林金属')[0]?.matchedOn).toBe('zh.legacy');
    expect(queryKnowledgeBase(kb, '{mat}锭')[0]?.matchedOn).toBe('pattern.zh');
    expect(queryKnowledgeBase(kb, 'manual:#66')[0]?.id).toBe('prefix-ingot');
  });

  it('可限定域与条数', () => {
    expect(queryKnowledgeBase(kb, 'ingot', { domain: 'material' })).toHaveLength(0);
    expect(queryKnowledgeBase(kb, 'ingot', { domain: 'glossary' })[0]?.kind).toBe('glossary');
    expect(queryKnowledgeBase(kb, 'i', { limit: 1 })).toHaveLength(1);
  });

  it('空查询不返回结果', () => {
    expect(queryKnowledgeBase(kb, '   ')).toEqual([]);
  });
});

describe('kb render-md', () => {
  const derivations: MaterialDerivationsConfig = {
    version: 1,
    families: [
      {
        id: 'antimatter',
        kind: 'derived',
        description: '反物质镜像',
        template: { en: 'Anti{base}', zh: '反{base}' },
        keyPatterns: ['^gt\\.material\\.Anti[A-Z]'],
      },
    ],
    internalPlaceholders: [{ keys: ['gt.material.NULL'], reason: '内部占位' }],
    deferredModifiers: [{ id: 'dark', keys: ['gt.material.Dark'], reason: '阶段二迁入术语表' }],
  };

  const kb: KnowledgeBase = {
    materials: [
      material({
        id: 'iron',
        keys: { gt6: ['gt.material.Iron', 'gt.material.Fe'] },
        en: { canonical: 'Iron' },
        zh: { canonical: '铁' },
        symbol: { gt6: 'Fe', gt6ce: 'Fe' },
        category: 'element',
        origin: {
          kind: 'real-world',
          source: '现实',
          evidence: 'verified',
          urls: ['https://example.org/iron'],
        },
        targets: { gt6ce: 'active', mtRef: 'https://example.org/MT.java#L1' },
        notes: '现实元素；含 | 竖线',
      }),
      material({
        id: 'teslatite',
        admission: 'manual:#62',
        en: { canonical: 'Teslatite' },
        zh: { canonical: '特斯拉石' },
        category: 'gem',
        origin: { kind: 'mod', source: 'BluePower', evidence: 'inferred' },
      }),
    ],
    glossary: [],
    derivations,
  };

  it('渲染确定性：两次结果字节级完全一致', () => {
    expect(renderMaterialsMarkdown(kb)).toEqual(renderMaterialsMarkdown(kb));
  });

  it('阶段一无 glossary 时生成三个视图且不使用 <br> 合并多键', () => {
    const docs = renderMaterialsMarkdown(kb);
    expect(Object.keys(docs).sort()).toEqual(['derivations.md', 'index.md', 'materials.md']);
    for (const content of Object.values(docs)) {
      expect(content).not.toContain('<br>');
    }
    expect(docs['materials.md']).toContain('`gt.material.Iron` `gt.material.Fe`');
    expect(docs['materials.md']).toContain('\\|');
    expect(docs['derivations.md']).toContain('`gt.material.Dark`');
  });

  it('头部标明自动生成与阶段一单一事实源', () => {
    const docs = renderMaterialsMarkdown(kb);
    expect(docs['index.md']).toContain('knowledge/materials.jsonl');
    expect(docs['index.md']).toContain('kb render-md');
    expect(docs['materials.md']).toContain('自动生成');
  });

  it('按类别分节并统计条目数', () => {
    const docs = renderMaterialsMarkdown(kb);
    expect(docs['materials.md']).toContain('## 元素（1）');
    expect(docs['materials.md']).toContain('## 宝石（1）');
    expect(docs['index.md']).toContain('| 元素 | 1 |');
  });

  it('从 targets.mtRef 动态提取源码文件名锚点，无法匹配时回退 MT.java', () => {
    const amKb = knowledgeBase([
      material({
        id: 'positron',
        en: { canonical: 'Positron' },
        zh: { canonical: '正电子' },
        category: 'particle',
        targets: {
          gt6ce: 'active',
          mtRef:
            'https://github.com/GregTech6/gregtech6/blob/3703e40308c8c030763fd6297dea8b210d2a77b1/src/main/java/gregapi/data/AM.java#L61',
        },
      }),
      material({
        id: 'fallback-ref',
        en: { canonical: 'Fallback Ref' },
        zh: { canonical: '回退引用' },
        targets: {
          gt6ce: 'legacy-only',
          mtRef: 'https://example.org/no-line-anchor',
        },
      }),
    ]);
    const docs = renderMaterialsMarkdown(amKb);
    expect(docs['materials.md']).toContain(
      '[AM.java](https://github.com/GregTech6/gregtech6/blob/3703e40308c8c030763fd6297dea8b210d2a77b1/src/main/java/gregapi/data/AM.java#L61)',
    );
    expect(docs['materials.md']).not.toContain(
      '[MT.java](https://github.com/GregTech6/gregtech6/blob/3703e40308c8c030763fd6297dea8b210d2a77b1/src/main/java/gregapi/data/AM.java#L61)',
    );
    expect(docs['materials.md']).toContain('[MT.java](https://example.org/no-line-anchor)');
  });

  it('阶段二存在 glossary 与 glossaryDerivations 时生成 glossary.md 并链接至 index.md', () => {
    const phase2Kb = knowledgeBase(
      [material({ id: 'iron', en: { canonical: 'Iron' }, zh: { canonical: '铁' }, category: 'element' })],
      [
        glossary({
          id: 'prefix-ore-small',
          admission: 'manual:#66',
          domain: 'prefix',
          keys: { gt6: ['oredict.prefix.oreSmall'], gt6ce: ['block.gt6ce.ore_small'] },
          en: { canonical: 'Small Ore' },
          zh: { canonical: '贫瘠矿石' },
          pattern: { en: 'Small {mat} Ore', zh: '贫瘠{mat}矿石' },
          dedupSuffix: ['矿'],
          opRef:
            'https://github.com/GregTech6/gregtech6/blob/3703e40308c8c030763fd6297dea8b210d2a77b1/src/main/java/gregapi/data/OP.java#L100',
        }),
      ],
      emptyDerivations,
      {
        version: 1,
        excludedPrefixes: [{ key: 'oredict.prefix.oreDense', category: 'external-compat', reason: '外部兼容' }],
        multiArgTemplates: [{ key: 'block.gt6ce.ore_hosted', en: '%1$s %2$s', zh: '%1$s%2$s', reason: '宿主矿石' }],
        domainTemplates: [
          {
            key: 'block.gt6ce.ore_small.native',
            baseId: 'prefix-ore-small',
            domain: 'native',
            en: 'Small Native %s Ore',
            zh: '贫瘠原生%s矿石',
          },
        ],
        excludedTemplates: [{ keys: ['item.gt6ce.electric_tool.empty'], reason: '电动工具' }],
        excludedTagParts: [{ keys: ['gt6ce.tag.part.aggregate'], reason: '非线缆/管道标签' }],
      },
    );
    const docs = renderMaterialsMarkdown(phase2Kb);
    expect(Object.keys(docs).sort()).toEqual(['derivations.md', 'glossary.md', 'index.md', 'materials.md']);
    expect(docs['index.md']).toContain('[glossary.md](glossary.md)');
    expect(docs['index.md']).toContain('## 规则术语域分布');
    expect(docs['glossary.md']).toContain('贫瘠{mat}矿石');
    expect(docs['glossary.md']).toContain('`矿`');
    expect(docs['glossary.md']).toContain('[OP.java]');
    expect(docs['derivations.md']).toContain('glossary-derivations');
    expect(docs['derivations.md']).toContain('`block.gt6ce.ore_hosted`');
    expect(docs['derivations.md']).toContain('`block.gt6ce.ore_small.native`');
  });

  it('Unicode 风险检测可识别非 BMP、BMP 新增汉字区与扩展 A', () => {
    expect(detectUnicodeRisks('铁').length).toBe(0);
    expect(detectUnicodeRisks('鿬')[0]?.level).toBe('high');
    expect(detectUnicodeRisks('䥑')[0]?.level).toBe('medium');
  });
});

describe('kb sync-gt6ce', () => {
  it('按 en_us.json 排序裁剪死键，叠加材料/显式词槽/自动去重词槽/术语/域与多参模板，并保留 oredict 遮罩', () => {
    const kb = knowledgeBase(
      [
        material({
          id: 'hematite',
          keys: { gt6ce: ['material.gt6ce.fe2o3', 'material.gt6ce.hematite'] },
          en: { canonical: 'Hematite' },
          zh: { canonical: '赤铁矿' },
          category: 'mineral',
          targets: { numericId: 9104, gt6ce: 'active' },
        }),
        material({
          id: 'pyrite',
          keys: { gt6ce: ['material.gt6ce.pyrite'] },
          en: { canonical: 'Pyrite' },
          zh: { canonical: '黄铁矿' },
          category: 'mineral',
          targets: { numericId: 9125, gt6ce: 'active' },
        }),
        material({
          id: 'gold',
          keys: { gt6ce: ['material.gt6ce.gold', 'material.gt6ce.pyrite.ore'] },
          en: { canonical: 'Gold' },
          zh: { canonical: '金' },
          category: 'element',
          targets: { numericId: 79, gt6ce: 'active' },
        }),
        material({
          id: 'magnesite',
          keys: {
            gt6ce: ['material.gt6ce.magnesiumcarbonate.ore', 'material.gt6ce.magnesiumcarbonate.rock'],
          },
          en: { canonical: 'Magnesite' },
          zh: { canonical: '菱镁矿' },
          category: 'mineral',
          targets: { numericId: 9119, gt6ce: 'active' },
        }),
        material({
          id: 'titanrock',
          keys: { gt6ce: ['material.gt6ce.titanrock'] },
          en: { canonical: 'Titan' },
          zh: { canonical: '土卫六岩石' },
          category: 'rock',
          targets: { numericId: 9261, gt6ce: 'active' },
        }),
        material({
          id: 'adamite',
          keys: { gt6ce: ['material.gt6ce.adamite'] },
          en: { canonical: 'Adamite' },
          zh: { canonical: '水砷锌矿' },
          category: 'mineral',
          targets: { gt6ce: 'active' },
        }),
      ],
      [
        glossary({
          id: 'prefix-cable-generic',
          admission: 'manual:#66',
          domain: 'prefix',
          keys: { gt6ce: ['item.gt6ce.cable'] },
          en: { canonical: 'Generic Cables' },
          zh: { canonical: '线缆' },
          pattern: { en: '{mat} {n}x Cable', zh: '{n}x{mat}线缆' },
        }),
        glossary({
          id: 'prefix-pipe-medium',
          admission: 'manual:#66',
          domain: 'prefix',
          keys: { gt6ce: ['gt6ce.tag.part.pipe_medium'] },
          en: { canonical: 'Medium Pipes' },
          zh: { canonical: '中型管道' },
          pattern: { en: 'Medium {mat} Pipe', zh: '{mat}管道' },
        }),
        glossary({
          id: 'ui-pipe-stepsize',
          admission: 'manual:#68',
          domain: 'ui',
          keys: { gt6ce: ['tooltip.gt6ce.pipe.stepsize'] },
          en: { canonical: 'Stepsize' },
          zh: { canonical: '阻力值' },
        }),
      ],
      emptyDerivations,
      {
        version: 1,
        excludedPrefixes: [],
        multiArgTemplates: [
          { key: 'block.gt6ce.ore_hosted.netherrack', en: 'Nether %2$s', zh: '%1$s%2$s', reason: '下界遮罩' },
          { key: 'block.gt6ce.ore_hosted.sand', en: '%1$s %2$s', zh: '%2$s矿沙', reason: '沙宿岩' },
        ],
        domainTemplates: [
          { key: 'item.gt6ce.dust.wood', baseId: 'prefix-dust', domain: 'wood', en: '%s Pulp', zh: '%s锯末' },
        ],
        excludedTemplates: [],
        excludedTagParts: [],
      },
    );

    const enUs = {
      'static.keep': 'Keep Me',
      'material.gt6ce.fe2o3': 'Hematite',
      'material.gt6ce.hematite': 'Hematite',
      'material.gt6ce.pyrite': 'Pyrite',
      'material.gt6ce.pyrite.ore': 'Gold',
      'material.gt6ce.magnesiumcarbonate.ore': 'Magnesite',
      'material.gt6ce.magnesiumcarbonate.rock': 'Magnesite',
      'material.gt6ce.titanrock': 'Titan',
      'material.gt6ce.adamite': 'Adamite',
      'item.gt6ce.cable': '%s %sx Cable',
      'item.gt6ce.dust.wood': '%s Pulp',
      'block.gt6ce.ore_hosted.netherrack': 'Nether %2$s',
      'gt6ce.tag.part.pipe_medium': 'Fluid Pipe',
      'tooltip.gt6ce.pipe.stepsize': 'Stepsize:',
      'oredict.dustWheat': 'Flour',
    };

    const existingZh = {
      'gt.multiitem.01.name': '历史死键',
      'oredict.ingotIron': '历史冗余矿辞',
      'static.keep': '保留我',
      'material.gt6ce.hematite': '赤铁',
      'material.gt6ce.fe2o3': '赤铁',
      'material.gt6ce.pyrite': '黄铁',
      'material.gt6ce.pyrite.ore': '金',
      'material.gt6ce.magnesiumcarbonate.ore': '菱镁',
      'material.gt6ce.magnesiumcarbonate.rock': '菱镁',
      'material.gt6ce.titanrock': '土卫六',
      'material.gt6ce.adamite': '水砷锌矿',
      'item.gt6ce.cable': '%s %s倍电缆',
      'item.gt6ce.dust.wood': '%s木屑',
      'block.gt6ce.ore_hosted.netherrack': '%1$s%2$s',
      'gt6ce.tag.part.pipe_medium': '流体管道',
      'tooltip.gt6ce.pipe.stepsize': 'Stepsize:',
      'oredict.dustWheat': '面粉',
    };

    const result = syncGt6ceLang(kb, enUs, existingZh);
    expect(result.placeholderErrors).toEqual([]);
    expect(result.missingOverlayMasks).toEqual([]);
    expect(result.prunedKeys).toEqual(['gt.multiitem.01.name', 'oredict.ingotIron']);

    expect(result.entries['static.keep']).toBe('保留我');
    expect(result.entries['oredict.dustWheat']).toBe('面粉');
    expect(result.entries['material.gt6ce.hematite']).toBe('赤铁矿');
    expect(result.entries['material.gt6ce.fe2o3']).toBe('赤铁矿');
    expect(result.entries['material.gt6ce.hematite.ore']).toBe('赤铁');
    expect(result.entries['material.gt6ce.fe2o3.ore']).toBeUndefined();
    expect(result.entries['material.gt6ce.adamite.ore']).toBeUndefined();
    expect(result.entries['material.gt6ce.pyrite.ore']).toBe('金');
    expect(result.entries['material.gt6ce.magnesiumcarbonate.ore']).toBe('菱镁');
    expect(result.entries['material.gt6ce.magnesiumcarbonate.rock']).toBe('菱镁矿');
    expect(result.entries['material.gt6ce.titanrock.rock']).toBe('土卫六');
    expect(result.entries['item.gt6ce.cable']).toBe('%2$sx%1$s线缆');
    expect(result.entries['item.gt6ce.dust.wood']).toBe('%s锯末');
    expect(result.entries['gt6ce.tag.part.pipe_medium']).toBe('流体管道');
    expect(result.entries['tooltip.gt6ce.pipe.stepsize']).toBe('阻力值：');
    expect(result.entries['block.gt6ce.ore_hosted.sand']).toBe('%2$s矿沙');

    expect(Object.keys(result.entries)).toEqual([
      ...Object.keys(enUs),
      'block.gt6ce.ore_hosted.sand',
      'material.gt6ce.hematite.ore',
      'material.gt6ce.titanrock.rock',
    ]);

    expect(isExactGt6ceSyncMatch(existingZh, result.entries)).toBe(false);
    expect(isExactGt6ceSyncMatch(result.entries, result.entries)).toBe(true);
    const secondPass = syncGt6ceLang(kb, enUs, result.entries);
    expect(secondPass.prunedKeys).toEqual([]);
    expect(secondPass.addedKeys).toEqual([]);
    expect(secondPass.changes).toEqual([]);
    expect(isExactGt6ceSyncMatch(result.entries, secondPass.entries)).toBe(true);

    const report = renderSyncGt6ceReport(result, { enPath: 'en_us.json', zhPath: 'zh_cn.json' });
    expect(report).toContain('裁剪死键分布');
    expect(report).toContain('item.gt6ce.cable');
  });

  it('校验 Java 格式化占位符一致性（含 hosted-ore 子集规则与不匹配检出）', () => {
    expect(extractJavaPlaceholders('%s %sx Cable')).toEqual(
      new Map([
        [1, 's'],
        [2, 's'],
      ]),
    );
    expect(validateJavaPlaceholderParity('item.gt6ce.cable', '%s %sx Cable', '%2$sx%1$s线缆')).toBeUndefined();
    expect(validateJavaPlaceholderParity('item.gt6ce.cable', '%s %sx Cable', '%s线缆')).toBeDefined();
    expect(validateJavaPlaceholderParity('block.gt6ce.ore_hosted.sand', 'Sand %2$s', '%2$s矿沙')).toBeUndefined();
    expect(validateJavaPlaceholderParity('block.gt6ce.ore_hosted.sand', 'Sand %2$s', '%3$s矿沙')).toBeDefined();
  });
});
