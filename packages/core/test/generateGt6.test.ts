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
    expect(res17.output.get('S:gt.multitileentity.31023')).toBe('锅炉压力传感器 (kGibbl)');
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

  it('修复元素符号碰撞、宿岩/粗矿对齐 glossary、IUPAC 派生名、尾随空格与空英文 tooltip 恢复', () => {
    const entries: LangEntry[] = [
      { key: 'S:gt.material.U235', value: 'U235', line: 1 },
      { key: 'S:gt.material.AntiElectron', value: 'AntiElectron', line: 2 },
      { key: 'S:gt.material.AntiUnuntrium', value: 'Anti-Ununtrium', line: 3 },
      { key: 'S:gt.material.AntiUnunpentium', value: 'Anti-Ununpentium', line: 4 },
      { key: 'S:gt.material.AntiUnunseptium', value: 'AntiUnunseptium', line: 5 },
      { key: 'S:gt.material.AntiUnunoctium', value: 'Anti-Ununoctium', line: 6 },
      { key: 'S:gt.material.Ununennium', value: 'Ununennium', line: 7 },
      { key: 'S:gt.material.AntiUnunennium', value: 'Anti-Ununennium', line: 8 },
      { key: 'S:gt.material.AnyAmber', value: 'Amber', line: 9 },
      { key: 'S:oredict.oreBlackgraniteIron', value: 'Granite Iron Ore', line: 10 },
      { key: 'S:oredict.oreRedgraniteIron', value: 'Granite Iron Ore', line: 11 },
      { key: 'S:oredict.oreMarbleIron', value: 'Marble Iron Ore', line: 12 },
      { key: 'S:oredict.oreSandstoneIron', value: 'Sandstone Iron Ore', line: 13 },
      { key: 'S:oredict.oreGravelIron', value: 'Gravel Iron Ore', line: 14 },
      { key: 'S:oredict.oreSandIron', value: 'Sand Iron Ore', line: 15 },
      { key: 'S:oredict.oreVanillastoneIron', value: 'Stone Iron Ore', line: 16 },
      { key: 'S:oredict.blockRawIron', value: 'Block of Iron Ore', line: 17 },
      { key: 'S:oredict.crateGtRawIron', value: 'Partial Crate of Iron Ore', line: 18 },
      { key: 'S:oredict.crateGt64RawIron', value: 'Crate of Iron Ore', line: 19 },
      { key: 'S:gt.lang.pipe.stats.stepsize', value: 'Stepsize: ', line: 20 },
      { key: 'S:gt.lang.use.x.to.toggle.facing2.pre', value: 'Use ', line: 21 },
      { key: 'S:gt.lang.tool.tooltip.pickaxe', value: '', line: 22 },
    ];
    const overlay = new Map<string, string>([
      ['S:gt.lang.use.x.to.toggle.facing2.pre', '使用 '],
      ['S:gt.lang.tool.tooltip.pickaxe', '碎矿请找锤子'],
    ]);

    const res = generateGt6Lang(kb, entries, { era: 'mc-1.7.10', overlayMap: overlay });
    expect(res.output.get('S:gt.material.U235')).toBe('铀-235');
    expect(res.output.get('S:gt.material.AntiElectron')).toBe('正电子');
    expect(res.output.get('S:gt.material.AntiUnuntrium')).toBe('反鉨');
    expect(res.output.get('S:gt.material.AntiUnunpentium')).toBe('反镆');
    expect(res.output.get('S:gt.material.AntiUnunseptium')).toBe('反鿬');
    expect(res.output.get('S:gt.material.AntiUnunoctium')).toBe('反鿫');
    expect(res.output.get('S:gt.material.Ununennium')).toBe('119号元素(Uue)');
    expect(res.output.get('S:gt.material.AntiUnunennium')).toBe('反119号元素(Uue)');
    expect(res.output.get('S:gt.material.AnyAmber')).toBe('任意琥珀');
    expect(res.output.get('S:oredict.oreBlackgraniteIron')).toBe('黑色花岗岩铁矿石');
    expect(res.output.get('S:oredict.oreRedgraniteIron')).toBe('红色花岗岩铁矿石');
    expect(res.output.get('S:oredict.oreMarbleIron')).toBe('大理石铁矿石');
    expect(res.output.get('S:oredict.oreSandstoneIron')).toBe('沙石铁矿石');
    expect(res.output.get('S:oredict.oreGravelIron')).toBe('铁矿石沙砾');
    expect(res.output.get('S:oredict.oreSandIron')).toBe('铁矿石矿沙');
    expect(res.output.get('S:oredict.oreVanillastoneIron')).toBe('石头铁矿石');
    expect(res.output.get('S:oredict.blockRawIron')).toBe('粗铁块');
    expect(res.output.get('S:oredict.crateGtRawIron')).toBe('粗铁小板条箱');
    expect(res.output.get('S:oredict.crateGt64RawIron')).toBe('粗铁板条箱');
    expect(res.output.get('S:gt.lang.pipe.stats.stepsize')).toBe('阻力值: ');
    expect(res.output.get('S:gt.lang.use.x.to.toggle.facing2.pre')).toBe('使用 ');
    expect(res.output.get('S:gt.lang.tool.tooltip.pickaxe')).toBe('碎矿请找锤子');
  });

  it('恢复木材锯末全族、Empty/NULL 基底与 1.7.10 oredict 单点/别名特例', () => {
    const entries: LangEntry[] = [
      { key: 'S:oredict.dustAcacia', value: 'Acacia Pulp', line: 1 },
      { key: 'S:oredict.dustTinyAcacia', value: 'Tiny Pile of Acacia Pulp', line: 2 },
      { key: 'S:oredict.dustDiv72Acacia', value: '1/72nd of a Pile of Acacia Pulp', line: 3 },
      { key: 'S:oredict.blockDustAcacia', value: 'Block of Acacia Pulp', line: 4 },
      { key: 'S:oredict.crateGt64DustAcacia', value: 'Crate of Acacia Pulp', line: 5 },
      { key: 'S:oredict.stickAcacia', value: 'Acacia Stick', line: 6 },
      { key: 'S:gt.material.Empty', value: 'Empty', line: 7 },
      { key: 'S:gt.material.NULL', value: 'NULL', line: 8 },
      { key: 'S:oredict.dustEmpty', value: 'Empty Dust', line: 9 },
      { key: 'S:oredict.oreAndesiteEmpty', value: 'Unidentified Ore', line: 10 },
      { key: 'S:oredict.crushedEmpty', value: 'Processed Unidentified Ore', line: 11 },
      { key: 'S:oredict.oreAndesiteBlueDiamond', value: 'Andesite Blue Diamond Ore', line: 12 },
      { key: 'S:oredict.oreAndesiteCopper', value: 'Andesite Native Copper Ore', line: 13 },
      { key: 'S:oredict.oreAndesiteAluminiumHydroxide', value: 'Andesite Gibbsite Ore', line: 14 },
      { key: 'S:oredict.oreAndesiteAsbestos', value: 'Andesite Chrysotile Ore', line: 15 },
      { key: 'S:oredict.rockGtGrayschist', value: 'Gray Schist Rock', line: 16 },
      { key: 'S:oredict.rockGtAntimony', value: 'Native Antimony bearing Rock', line: 17 },
      { key: 'S:oredict.scrapGtAndesite', value: 'Andesite Pebbles', line: 18 },
      { key: 'S:oredict.scrapGtGlass', value: 'Glass Shards', line: 19 },
      { key: 'S:oredict.plantGtFiberBlack', value: 'Black String', line: 20 },
      { key: 'S:oredict.plateRubber', value: 'Rubber Sheet', line: 21 },
      { key: 'S:oredict.gemChippedSugar', value: 'Sugar Cubes', line: 22 },
      { key: 'S:oredict.ingotAncientDebris', value: 'Netherite Scrap', line: 23 },
      { key: 'S:oredict.ingotPeatBituminous', value: 'Bituminous Peat Brick', line: 24 },
      { key: 'S:oredict.chemtubeInfusedAir', value: 'Glass Tube containing Air infused Powder', line: 25 },
    ];

    const res = generateGt6Lang(kb, entries, { era: 'mc-1.7.10' });
    expect(res.output.get('S:oredict.dustAcacia')).toBe('金合欢木锯末');
    expect(res.output.get('S:oredict.dustTinyAcacia')).toBe('小撮金合欢木锯末');
    expect(res.output.get('S:oredict.dustDiv72Acacia')).toBe('1/72份金合欢木锯末');
    expect(res.output.get('S:oredict.blockDustAcacia')).toBe('金合欢木锯末块');
    expect(res.output.get('S:oredict.crateGt64DustAcacia')).toBe('金合欢木锯末板条箱');
    expect(res.output.get('S:oredict.stickAcacia')).toBe('金合欢木棍');
    expect(res.output.get('S:gt.material.Empty')).toBe('空');
    expect(res.output.get('S:gt.material.NULL')).toBe('无');
    expect(res.output.get('S:oredict.dustEmpty')).toBe('空粉');
    expect(res.output.get('S:oredict.oreAndesiteEmpty')).toBe('未知矿石');
    expect(res.output.get('S:oredict.crushedEmpty')).toBe('处理过的未知矿石');
    expect(res.output.get('S:oredict.oreAndesiteBlueDiamond')).toBe('安山岩蓝色钻石矿石');
    expect(res.output.get('S:oredict.oreAndesiteCopper')).toBe('安山岩原生铜矿石');
    expect(res.output.get('S:oredict.oreAndesiteAluminiumHydroxide')).toBe('安山岩水铝矿石');
    expect(res.output.get('S:oredict.oreAndesiteAsbestos')).toBe('安山岩温石棉矿石');
    expect(res.output.get('S:oredict.rockGtGrayschist')).toBe('灰色片岩岩石');
    expect(res.output.get('S:oredict.rockGtAntimony')).toBe('含原生锑岩石');
    expect(res.output.get('S:oredict.scrapGtAndesite')).toBe('安山岩碎石');
    expect(res.output.get('S:oredict.scrapGtGlass')).toBe('玻璃渣');
    expect(res.output.get('S:oredict.plantGtFiberBlack')).toBe('黑色纤维');
    expect(res.output.get('S:oredict.plateRubber')).toBe('橡胶片');
    expect(res.output.get('S:oredict.gemChippedSugar')).toBe('方糖');
    expect(res.output.get('S:oredict.ingotAncientDebris')).toBe('远古残骸废料');
    expect(res.output.get('S:oredict.ingotPeatBituminous')).toBe('沥青泥炭砖');
    expect(res.output.get('S:oredict.chemtubeInfusedAir')).toBe('风之粉末试管');
  });
});
