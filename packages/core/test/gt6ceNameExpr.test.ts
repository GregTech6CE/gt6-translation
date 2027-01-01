import { describe, expect, it } from 'vitest';
import {
  buildHostedOreNameExpr,
  buildMaterialNameExpr,
  classifyGt6ceKey,
  evaluateNameExpr,
  evaluateNameExprWithTrace,
  explainGt6ceKey,
  resolveGt6ceTagName,
  substituteJavaFormat,
} from '../src/index.ts';

describe('Track A GT6CE NameExpr AST 求值与多语种解释', () => {
  const enStorage: Record<string, string> = {
    'material.gt6ce.iron': 'Iron',
    'material.gt6ce.pyrite': 'Pyrite',
    'material.gt6ce.pyrite.ore': 'Gold',
    'material.gt6ce.oak': 'Oak',
    'material.gt6ce.rubber': 'Rubber',
    'material.gt6ce.copper': 'Copper',
    'material.gt6ce.deepslate': 'Deepslate',
    'material.gt6ce.granite': 'Granite',
    'item.gt6ce.dust': '%s Dust',
    'item.gt6ce.dust.wood': '%s Pulp',
    'item.gt6ce.plate': '%s Plate',
    'item.gt6ce.plate.polymer': '%s Sheet',
    'item.gt6ce.crushed': 'Crushed %s Ore',
    'item.gt6ce.rock_gt': '%s bearing Rock',
    'item.gt6ce.rock_gt.stone': '%s Rock',
    'block.gt6ce.ore': '%s Ore',
    'block.gt6ce.ore.native': 'Native %s Ore',
    'block.gt6ce.block_raw': 'Block of Raw %s',
    'block.gt6ce.ore_hosted': '%1$s %2$s',
    'oredict.platePaper': 'Cardboard',
    'gt6ce.tag.part.circuits': 'Circuits',
    'gt6ce.tag.part.lv': 'LV',
    'tooltip.gt6ce.machine.info': 'Requires EU energy',
  };

  const zhStorage: Record<string, string> = {
    'material.gt6ce.iron': '铁',
    'material.gt6ce.pyrite': '黄铁矿',
    'material.gt6ce.pyrite.ore': '金',
    'material.gt6ce.hematite': '赤铁矿',
    'material.gt6ce.hematite.ore': '赤铁',
    'material.gt6ce.oak': '橡木',
    'material.gt6ce.rubber': '橡胶',
    'material.gt6ce.copper': '铜',
    'material.gt6ce.deepslate': '深板岩',
    'material.gt6ce.granite': '花岗岩',
    'item.gt6ce.dust': '%s粉',
    'item.gt6ce.dust.wood': '%s锯末',
    'item.gt6ce.plate': '%s板',
    'item.gt6ce.plate.polymer': '%s片',
    'item.gt6ce.crushed': '粉碎%s矿石',
    'item.gt6ce.rock_gt': '含%s岩石',
    'item.gt6ce.rock_gt.stone': '%s岩石',
    'block.gt6ce.ore': '%s矿石',
    'block.gt6ce.ore.native': '原生%s矿石',
    'block.gt6ce.block_raw': '粗%s块',
    'block.gt6ce.ore_hosted': '%1$s%2$s',
    'oredict.platePaper': '纸板',
    'gt6ce.tag.part.circuits': '电路板',
    'gt6ce.tag.part.lv': 'LV',
    'tooltip.gt6ce.machine.info': '需要 EU 能源',
  };

  const jaStorage: Record<string, string> = {
    'material.gt6ce.iron': '鉄',
    'material.gt6ce.pyrite': '黄鉄鉱',
    'material.gt6ce.pyrite.ore': '金',
    'material.gt6ce.oak': 'オーク',
    'material.gt6ce.rubber': 'ゴム',
    'material.gt6ce.copper': '銅',
    'material.gt6ce.deepslate': '深層岩',
    'item.gt6ce.dust': '%sの粉',
    'item.gt6ce.dust.wood': '%sのパルプ',
    'item.gt6ce.plate': '%s板',
    'item.gt6ce.plate.polymer': '%sシート',
    'item.gt6ce.crushed': '粉砕された%s鉱石',
    'block.gt6ce.ore': '%s鉱石',
    'block.gt6ce.ore.native': '自然%s鉱石',
    'block.gt6ce.ore_hosted': '%1$sの%2$s',
    'oredict.platePaper': '厚紙',
    'tooltip.gt6ce.machine.info': 'EUエネルギーが必要',
  };

  it('substituteJavaFormat 忠实处理 %s、%1$s/%2$s、%% 且不重扫已替换值', () => {
    expect(substituteJavaFormat('%1$s %2$s', ['Deepslate', 'Iron Ore'])).toBe('Deepslate Iron Ore');
    expect(substituteJavaFormat('%2$s (%1$s) 100%%', ['A', 'B'])).toBe('B (A) 100%');
    // 已替换值中含 %s 时绝不二次展开
    expect(substituteJavaFormat('%s + %s', ['%s', 'X'])).toBe('%s + X');
  });

  it('跨 en_us / zh_cn / ja_jp 求值域特化模板（wood/polymer/native）、词槽与宿岩矿石', () => {
    const oakDust = buildMaterialNameExpr('dust', { id: 'oak', sourceName: 'Oak', isWood: true })!;
    expect(evaluateNameExpr(oakDust, enStorage)).toBe('Oak Pulp');
    expect(evaluateNameExpr(oakDust, zhStorage)).toBe('橡木锯末');
    expect(evaluateNameExpr(oakDust, jaStorage)).toBe('オークのパルプ');

    const rubberPlate = buildMaterialNameExpr('plate', { id: 'rubber', sourceName: 'Rubber', isPolymer: true })!;
    expect(evaluateNameExpr(rubberPlate, enStorage)).toBe('Rubber Sheet');
    expect(evaluateNameExpr(rubberPlate, zhStorage)).toBe('橡胶片');
    expect(evaluateNameExpr(rubberPlate, jaStorage)).toBe('ゴムシート');

    const nativeCopperHosted = buildHostedOreNameExpr(
      { id: 'copper', sourceName: 'Copper', isNativeMetal: true },
      false,
      'deepslate',
    )!;
    expect(evaluateNameExpr(nativeCopperHosted, enStorage)).toBe('Deepslate Native Copper Ore');
    expect(evaluateNameExpr(nativeCopperHosted, zhStorage)).toBe('深板岩原生铜矿石');
    expect(evaluateNameExpr(nativeCopperHosted, jaStorage)).toBe('深層岩の自然銅鉱石');
  });

  it('黄铁矿愚人金伪装：ore 命中 .ore 词槽，crushed 显式跳过 .ore 词槽', () => {
    const pyriteOre = buildMaterialNameExpr('ore', { id: 'pyrite', sourceName: 'Pyrite' })!;
    const pyriteCrushed = buildMaterialNameExpr('crushed', { id: 'pyrite', sourceName: 'Pyrite' })!;

    const oreRes = evaluateNameExprWithTrace(pyriteOre, zhStorage);
    expect(oreRes.value).toBe('金矿石');
    expect(evaluateNameExpr(pyriteOre, jaStorage)).toBe('金鉱石');

    expect(evaluateNameExpr(pyriteCrushed, zhStorage)).toBe('粉碎黄铁矿矿石');
    expect(evaluateNameExpr(pyriteCrushed, jaStorage)).toBe('粉砕された黄鉄鉱鉱石');
  });

  it('静态 oredict 覆写归类 misc，动态 NameExpr 与 TagNameTranslations 归类 batch', () => {
    const overrideExplain = explainGt6ceKey('oredict.platePaper', zhStorage, { locale: 'zh_cn', enStorage });
    expect(overrideExplain.entryKind).toBe('misc');
    expect(overrideExplain.mechanism).toBe('static-override');
    expect(overrideExplain.resolvedValue).toBe('纸板');

    const dynamicExplain = explainGt6ceKey('oredict.dustIron', jaStorage, { locale: 'ja_jp', enStorage });
    expect(dynamicExplain.entryKind).toBe('batch');
    expect(dynamicExplain.mechanism).toBe('name-expr');
    expect(dynamicExplain.resolvedValue).toBe('鉄の粉');
    expect(dynamicExplain.nameExprTrace?.usedFallback).toBe(true);

    const tagForm = resolveGt6ceTagName('tag.item.c.dusts.iron', zhStorage);
    expect(tagForm.value).toBe('铁粉');
    expect(tagForm.trace.mode).toBe('form-material');

    const tagRawBlock = resolveGt6ceTagName('tag.block.c.storage_blocks.raw_pyrite', zhStorage);
    expect(tagRawBlock.value).toBe('粗金块');

    const tagParts = resolveGt6ceTagName('tag.item.gt6ce.circuits.lv', zhStorage);
    expect(tagParts.value).toBe('电路板 · LV');
    expect(tagParts.trace.mode).toBe('parts-concat');

    expect(classifyGt6ceKey('tooltip.gt6ce.machine.info', undefined, { storage: zhStorage })).toBe('misc');
    expect(classifyGt6ceKey('item.gt6ce.dust', undefined, { storage: zhStorage })).toBe('batch');
    expect(classifyGt6ceKey('oredict.platePaper', undefined, { storage: zhStorage })).toBe('misc');
    expect(classifyGt6ceKey('oredict.dustIron', undefined, { storage: zhStorage })).toBe('batch');
  });
});
