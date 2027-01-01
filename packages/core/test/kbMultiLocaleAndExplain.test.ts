import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  explainGt6Key,
  generateGt6Lang,
  materialRecordSchema,
  parseKnowledgeBase,
  parseLegacyLang,
  resolveLocalizedTerm,
  syncGt6ceLang,
  type KnowledgeBase,
  type LangEntry,
} from '../src/index.ts';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
const KB_DIR = resolve(REPO_ROOT, 'knowledge');

function loadRepoKb(): KnowledgeBase {
  const parsed = parseKnowledgeBase({
    materials: readFileSync(resolve(KB_DIR, 'materials.jsonl'), 'utf8'),
    glossary: readFileSync(resolve(KB_DIR, 'glossary.jsonl'), 'utf8'),
    entities: readFileSync(resolve(KB_DIR, 'entities.jsonl'), 'utf8'),
    derivations: readFileSync(resolve(KB_DIR, 'material-derivations.json'), 'utf8'),
    glossaryDerivations: readFileSync(resolve(KB_DIR, 'glossary-derivations.json'), 'utf8'),
    mojangEras: readFileSync(resolve(KB_DIR, 'mojang-eras.json'), 'utf8'),
  });
  expect(parsed.issues).toEqual([]);
  return parsed.knowledgeBase!;
}

describe('多语种、地区变体、explainGt6Key 与第三方附属时期治理', () => {
  const kb = loadRepoKb();

  it('严格 schema 向后兼容可选 locales 字段，并按 zh_tw regionVariants / ja_jp 确定性解析', () => {
    const sampleMat = materialRecordSchema.parse({
      id: 'iron',
      admission: 'rule:consensus',
      keys: { gt6: ['gt.material.Iron'], gt6ce: ['material.gt6ce.iron'] },
      en: { canonical: 'Iron' },
      zh: { canonical: '铁', regionVariants: { zh_tw: '鐵' } },
      locales: { ja_jp: { canonical: '鉄' } },
      category: 'element',
      states: ['solid'],
      origin: { kind: 'real-world', source: 'IUPAC', evidence: 'verified' },
      targets: { gt6ce: 'active' },
    });

    expect(resolveLocalizedTerm(sampleMat, { locale: 'zh_cn' })).toMatchObject({
      text: '铁',
      source: 'zh.canonical',
    });
    expect(resolveLocalizedTerm(sampleMat, { locale: 'zh_cn', region: 'zh_tw' })).toMatchObject({
      text: '鐵',
      source: 'regionVariants',
    });
    expect(resolveLocalizedTerm(sampleMat, { locale: 'ja_jp' })).toMatchObject({
      text: '鉄',
      source: 'locales',
      fallbackToEn: false,
    });
    expect(resolveLocalizedTerm(sampleMat, { locale: 'fr_fr' })).toMatchObject({
      text: 'Iron',
      source: 'en.canonical',
      fallbackToEn: true,
    });
  });

  it('syncGt6ceLang：ja_jp 自动关闭中文尾字去重词槽，zh_tw 消费 regionVariants', () => {
    const miniKb: KnowledgeBase = {
      materials: [
        {
          id: 'hematite',
          admission: 'rule:consensus',
          keys: { gt6: ['gt.material.Hematite'], gt6ce: ['material.gt6ce.hematite'] },
          en: { canonical: 'Hematite' },
          zh: { canonical: '赤铁矿', regionVariants: { zh_tw: '赤鐵礦' } },
          locales: { ja_jp: { canonical: '赤鉄鉱' } },
          category: 'mineral',
          states: ['solid'],
          origin: { kind: 'real-world', source: 'IMA', evidence: 'verified' },
          targets: { numericId: 1, gt6ce: 'active' },
        },
      ],
      glossary: [
        {
          id: 'prefix-dust',
          admission: 'rule:consensus',
          domain: 'prefix',
          keys: { gt6ce: ['item.gt6ce.dust'] },
          en: { canonical: 'Dusts' },
          zh: { canonical: '粉' },
          locales: { ja_jp: { canonical: '粉', pattern: '{mat}の粉' } },
          pattern: { en: '{mat} Dust', zh: '{mat}粉' },
          dedupSuffix: ['粉'],
        },
      ],
      derivations: { version: 1, families: [], internalPlaceholders: [] },
    };

    const enUs = {
      'material.gt6ce.hematite': 'Hematite',
      'item.gt6ce.dust': '%s Dust',
      'tooltip.gt6ce.keep': 'Keep Me',
    };

    const zhRes = syncGt6ceLang(miniKb, enUs, { 'tooltip.gt6ce.keep': '保留' }, { locale: 'zh_cn' });
    expect(zhRes.entries['material.gt6ce.hematite']).toBe('赤铁矿');
    expect(zhRes.entries['material.gt6ce.hematite.ore']).toBe('赤铁');
    expect(zhRes.autoDedupSlots.length).toBe(1);

    const twRes = syncGt6ceLang(miniKb, enUs, { 'tooltip.gt6ce.keep': '保留' }, { locale: 'zh_cn', region: 'zh_tw' });
    expect(twRes.entries['material.gt6ce.hematite']).toBe('赤鐵礦');

    const jaRes = syncGt6ceLang(miniKb, enUs, { 'tooltip.gt6ce.keep': '保持' }, { locale: 'ja_jp' });
    expect(jaRes.entries['material.gt6ce.hematite']).toBe('赤鉄鉱');
    expect(jaRes.entries['item.gt6ce.dust']).toBe('%sの粉');
    expect(jaRes.entries['material.gt6ce.hematite.ore']).toBeUndefined();
    expect(jaRes.autoDedupSlots.length).toBe(0);
  });

  it('explainGt6Key 返回稳定 ruleId、batch/misc 分类、时期保护与书本跳过信息', () => {
    const exactOverride = explainGt6Key(kb, 'S:oredict.platePaper', 'Cardboard', { era: 'mc-1.7.10' });
    expect(exactOverride.ruleId).toBe('gt6:exact-override');
    expect(exactOverride.entryKind).toBe('misc');
    expect(exactOverride.finalValue).toBe('纸板');

    const pyriteHosted = explainGt6Key(kb, 'S:oredict.oreNetherrackPyrite', 'Nether Gold Ore', { era: 'mc-1.7.10' });
    expect(pyriteHosted.layer).toBe('oredict-synthesis');
    expect(pyriteHosted.entryKind).toBe('batch');
    expect(pyriteHosted.oreAliasRule).toBe('gt6:ore-alias-pyrite-gold');
    expect(pyriteHosted.finalValue).toBe('地狱金矿石');
    expect(pyriteHosted.eraDiff?.appliedRules.some((r) => r.ruleId === 'nether')).toBe(true);

    // 下界合金受 excludeSubstrings 保护，mc-1.7.10 下不改为地狱合金
    const netheriteIngot = explainGt6Key(kb, 'S:oredict.ingotNetherite', 'Netherite Ingot', { era: 'mc-1.7.10' });
    expect(netheriteIngot.finalValue).toBe('下界合金锭');
    expect(netheriteIngot.eraDiff?.appliedRules.some((r) => r.protectedExcludes.includes('下界合金'))).toBe(true);

    // 实体专名归为 misc
    const entity = explainGt6Key(kb, 'S:gt.multitileentity.17110', 'Implosion Compressor', { era: 'mc-1.7.10' });
    expect(entity.entryKind).toBe('misc');
    expect(entity.ruleId).toBe('gt6:direct-kb-entity');
    expect(entity.kbRecord?.kind).toBe('entity');

    // written.book.* 跳过时期改写
    const bookOverlay = new Map([['S:written.book.test.page.0', '萤石与黏土保留原文']]);
    const bookExplain = explainGt6Key(kb, 'S:written.book.test.page.0', 'Book text', {
      era: 'mc-1.7.10',
      overlayMap: bookOverlay,
    });
    expect(bookExplain.entryKind).toBe('misc');
    expect(bookExplain.ruleId).toBe('gt6:overlay-book');
    expect(bookExplain.finalValue).toBe('萤石与黏土保留原文');
    expect(bookExplain.eraDiff?.bypassedBook).toBe(true);
  });

  it('第三方附属（qwertech / gtweapons / void-dweller）在 mc-1.7.10 与 mc-1.20.1+ 下均实现零时期混用并可独立开关', () => {
    const addonsDir = resolve(REPO_ROOT, 'corpus/gt6-1.7.10/addons');
    const manifest = JSON.parse(readFileSync(resolve(addonsDir, 'manifest.json'), 'utf8')) as {
      addons: Array<{ id: string; file: string; eraNormalize: boolean; entryCount: number }>;
    };
    expect(manifest.addons.map((a) => a.id)).toEqual(['qwertech', 'gtweapons', 'void-dweller']);

    const addonMaps = manifest.addons.map((meta) => {
      const parsed = parseLegacyLang(readFileSync(resolve(addonsDir, meta.file), 'utf8'));
      expect(parsed.entries.length).toBe(meta.entryCount);
      return { name: meta.id, entries: parsed.map, eraNormalize: meta.eraNormalize };
    });

    const coreSample: LangEntry[] = [{ key: 'S:gt.material.Clay', value: 'Clay', line: 1 }];

    for (const era of ['mc-1.7.10', 'mc-1.20.1+'] as const) {
      const withAll = generateGt6Lang(kb, coreSample, { era, addonMaps });
      expect(withAll.stats.eraAuditViolations, `${era} era violations`).toBe(0);
      expect(withAll.stats.addonAppended).toBe(5637 + 681 + 626);

      const withNone = generateGt6Lang(kb, coreSample, { era, addonMaps: [] });
      expect(withNone.stats.addonAppended).toBe(0);
    }
  });
});
