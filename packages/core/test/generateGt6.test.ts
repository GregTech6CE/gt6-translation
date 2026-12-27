import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateGt6Lang, parseKnowledgeBase } from '../src/kb/index.ts';
import type { LangEntry } from '../src/types/lang.ts';

const KB_DIR = resolve(import.meta.dirname, '../../../knowledge');

function loadRepoKb() {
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

describe('知识库驱动 GT6 1.7.10 生成器 (#53)', () => {
  const kb = loadRepoKb();

  it('按时代档位合成材料、矿辞、36 种宿岩矿石与 6.17.07 实体/矿名特例', () => {
    const entries: LangEntry[] = [
      { key: 'S:gt.material.Clay', value: 'Clay', line: 1 },
      { key: 'S:gt.material.Glowstone', value: 'Glowstone', line: 2 },
      { key: 'S:gt.multitileentity.17110', value: 'Implosion Compressor', line: 3 },
      { key: 'S:gt.multiitem.randomtools.5011', value: 'Plastic Lighter', line: 4 },
      { key: 'S:gt.block.flower.a.9', value: 'Vindicator Flower', line: 5 },
      { key: 'S:gt.multitileentity.31023', value: 'Kilo-Gibbl-O-Meter Sensor', line: 6 },
      { key: 'S:gt.multitileentity.32113', value: 'Tungsten Thermos Can', line: 7 },
      { key: 'S:oredict.oreMercuryHematite', value: 'Mercury Hematite Ore', line: 8 },
      { key: 'S:oredict.oreDeepslateHematite', value: 'Deepslate Hematite Ore', line: 9 },
      { key: 'S:oredict.oreNetherrackHematite', value: 'Nether Hematite Ore', line: 10 },
      { key: 'S:oredict.oreAndesiteAlumina', value: 'Andesite Corrundum Ore', line: 11 },
      { key: 'S:oredict.oreAndesiteZirconium', value: 'Andesite Diamond Ore', line: 12 },
      { key: 'S:oredict.ingotNetherite', value: 'Netherite Ingot', line: 13 },
      { key: 'S:oredict.wireFineCopper', value: 'Fine Copper Wire', line: 14 },
    ];

    const res17 = generateGt6Lang(kb, entries, { era: 'mc-1.7.10' });
    expect(res17.stats.unknownKeys).toBe(0);
    expect(res17.stats.eraAuditViolations).toBe(0);
    expect(res17.output.get('S:gt.material.Clay')).toBe('粘土');
    expect(res17.output.get('S:gt.material.Glowstone')).toBe('萤石');
    expect(res17.output.get('S:gt.multitileentity.17110')).toBe('聚爆压缩机');
    expect(res17.output.get('S:gt.multiitem.randomtools.5011')).toBe('塑料打火机');
    expect(res17.output.get('S:gt.block.flower.a.9')).toBe('卫道士花');
    expect(res17.output.get('S:gt.multitileentity.31023')).toBe('千吉伯计传感器');
    expect(res17.output.get('S:gt.multitileentity.32113')).toBe('钨保温杯');
    expect(res17.output.get('S:oredict.oreMercuryHematite')).toBe('水星赤铁矿石');
    expect(res17.output.get('S:oredict.oreDeepslateHematite')).toBe('深板岩赤铁矿石');
    expect(res17.output.get('S:oredict.oreNetherrackHematite')).toBe('地狱赤铁矿石');
    expect(res17.output.get('S:oredict.oreAndesiteAlumina')).toBe('安山岩刚玉矿石');
    expect(res17.output.get('S:oredict.oreAndesiteZirconium')).toBe('安山岩钻石矿石');
    expect(res17.output.get('S:oredict.ingotNetherite')).toBe('下界合金锭');
    expect(res17.output.get('S:oredict.wireFineCopper')).toBe('细铜导线');

    const res20 = generateGt6Lang(kb, entries, { era: 'mc-1.20.1+' });
    expect(res20.output.get('S:gt.material.Clay')).toBe('黏土');
    expect(res20.output.get('S:gt.material.Glowstone')).toBe('荧石');
    expect(res20.output.get('S:oredict.oreNetherrackHematite')).toBe('下界赤铁矿石');
  });

  it('overlay 补充 GT6 本体条件兼容键且附属叠加层绝不覆盖本体键', () => {
    const entries: LangEntry[] = [
      { key: 'S:gt.material.Clay', value: 'Clay', line: 1 },
      { key: 'S:oredict.oreMoonHematite', value: 'Moon Hematite Ore', line: 2 },
    ];
    const overlay = new Map<string, string>([
      ['S:gt.material.Clay', '错误覆盖'],
      ['S:bc.trigger.gregapi.energy.air.capacity.empty', '空的 (ENERGY.AIR)'],
    ]);
    const addon = new Map<string, string>([
      ['S:gt.material.Clay', '错误覆盖'],
      ['S:qwertech.test', 'QwerTech 测试'],
    ]);
    const res = generateGt6Lang(kb, entries, {
      era: 'mc-1.7.10',
      overlayMap: overlay,
      addonMaps: [{ name: 'qwertech', entries: addon }],
    });
    expect(res.output.get('S:gt.material.Clay')).toBe('粘土');
    expect(res.output.get('S:oredict.oreMoonHematite')).toBe('月球赤铁矿石');
    expect(res.output.get('S:bc.trigger.gregapi.energy.air.capacity.empty')).toBe('空的 (ENERGY.AIR)');
    expect(res.output.get('S:qwertech.test')).toBe('QwerTech 测试');
    expect(res.stats.overlayMatched).toBe(1);
    expect(res.stats.addonAppended).toBe(1);
  });

  it('输出与 unknown 均严格按 Forge 属性名 ASCII 字典序排列（含带引号键与跨层合并）', () => {
    const entries: LangEntry[] = [
      { key: 'S:oredict.ingotIron', value: 'Iron Ingot', line: 1 },
      { key: 'S:enchantment.damage.endermen', value: 'Disjunction', line: 2 },
      { key: 'S:"fluid.molten hsla"', value: 'Molten HSLA', line: 3 },
      { key: 'S:fluid.mineralsoda', value: 'Mineral Soda', line: 4 },
      { key: 'S:gt.material.Clay', value: 'Clay', line: 5 },
      { key: 'S:zzz.unknown.key', value: 'Unknown Z', line: 6 },
      { key: 'S:aaa.unknown.key', value: 'Unknown A', line: 7 },
    ];
    const overlay = new Map<string, string>([
      ['S:enchantment.damage.endermen', '末影克星'],
      ['S:"fluid.molten hsla"', '熔融HSLA钢'],
      ['S:fluid.mineralsoda', '苏打水'],
      ['S:bc.trigger.gregapi.energy.air.capacity.empty', '空的 (ENERGY.AIR)'],
    ]);
    const addon = new Map<string, string>([
      ['S:fluid.apple', '苹果汁'],
      ['S:qwertech.test', 'QwerTech 测试'],
    ]);

    const res = generateGt6Lang(kb, entries, {
      era: 'mc-1.7.10',
      overlayMap: overlay,
      addonMaps: [{ name: 'qwertech', entries: addon }],
    });

    expect([...res.output.keys()]).toEqual([
      'S:aaa.unknown.key',
      'S:bc.trigger.gregapi.energy.air.capacity.empty',
      'S:enchantment.damage.endermen',
      'S:fluid.apple',
      'S:fluid.mineralsoda',
      'S:"fluid.molten hsla"',
      'S:gt.material.Clay',
      'S:oredict.ingotIron',
      'S:qwertech.test',
      'S:zzz.unknown.key',
    ]);
    expect([...res.unknown]).toEqual(['S:aaa.unknown.key', 'S:zzz.unknown.key']);
  });
});
