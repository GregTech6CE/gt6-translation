import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyEraProfile,
  applyEraProfileToEntries,
  auditEraConsistency,
  createEraApplier,
  createEraNormalizer,
  mojangErasSchema,
  normalizeToEraProfile,
  parseJson,
  type MojangErasConfig,
} from '../src/kb/index.ts';

const ERAS_PATH = resolve(import.meta.dirname, '../../../knowledge/mojang-eras.json');

function loadRepoEras(): MojangErasConfig {
  const raw = readFileSync(ERAS_PATH, 'utf8');
  const parsed = parseJson(raw, mojangErasSchema, 'mojang-eras.json');
  expect(parsed.issues).toEqual([]);
  expect(parsed.value).toBeDefined();
  return parsed.value!;
}

describe('Mojang 多时期译名档位 (#52)', () => {
  const eras = loadRepoEras();

  it('knowledge/mojang-eras.json 通过 schema 校验且以 mc-1.20.1+ 为基准', () => {
    expect(eras.canonicalEra).toBe('mc-1.20.1+');
    expect(eras.rules.length).toBeGreaterThanOrEqual(10);
  });

  it('mc-1.7.10 档位完整转换粘土/萤石/半砖/地狱/史莱姆球/粘液/粘性/硬化粘土', () => {
    expect(applyEraProfile('褐色黏土', 'mc-1.7.10', eras)).toBe('褐色粘土');
    expect(applyEraProfile('阴郁荧石粉', 'mc-1.7.10', eras)).toBe('阴郁萤石粉');
    expect(applyEraProfile('玄武岩台阶', 'mc-1.7.10', eras)).toBe('玄武岩半砖');
    expect(applyEraProfile('下界岩粉', 'mc-1.7.10', eras)).toBe('地狱岩粉');
    expect(applyEraProfile('下界砖块', 'mc-1.7.10', eras)).toBe('地狱砖块');
    expect(applyEraProfile('下界疣', 'mc-1.7.10', eras)).toBe('地狱疣');
    expect(applyEraProfile('下界赤铁矿石', 'mc-1.7.10', eras)).toBe('地狱赤铁矿石');
    expect(applyEraProfile('黏液球', 'mc-1.7.10', eras)).toBe('史莱姆球');
    expect(applyEraProfile('绿色黏液瓶', 'mc-1.7.10', eras)).toBe('绿色粘液瓶');
    expect(applyEraProfile('黏性树脂', 'mc-1.7.10', eras)).toBe('粘性树脂');
    expect(applyEraProfile('红色陶瓦', 'mc-1.7.10', eras)).toBe('红色硬化粘土');
    expect(applyEraProfile('土径', 'mc-1.7.10', eras)).toBe('草径');
    expect(applyEraProfile('土径', 'mc-1.12.2', eras)).toBe('草径');
    expect(applyEraProfile('土径', 'mc-1.20.1+', eras)).toBe('土径');
  });

  it('mc-1.7.10 保护下界合金/下界之星/下界石英不被误改', () => {
    expect(applyEraProfile('下界合金锭', 'mc-1.7.10', eras)).toBe('下界合金锭');
    expect(applyEraProfile('下界之星板', 'mc-1.7.10', eras)).toBe('下界之星板');
    expect(applyEraProfile('下界石英粉', 'mc-1.7.10', eras)).toBe('下界石英粉');
    expect(applyEraProfile('雄性下界大黄蜂', 'mc-1.7.10', eras)).toBe('雄性下界大黄蜂');
    expect(applyEraProfile('下界下界石英矿石', 'mc-1.7.10', eras)).toBe('地狱下界石英矿石');
  });

  it('mc-1.12.2 与 mc-1.20.1+ 档位区分台阶/陶瓦/粘液球与黏土/荧石/下界', () => {
    expect(applyEraProfile('玄武岩台阶', 'mc-1.12.2', eras)).toBe('玄武岩台阶');
    expect(applyEraProfile('红色陶瓦', 'mc-1.12.2', eras)).toBe('红色陶瓦');
    expect(applyEraProfile('黏液球', 'mc-1.12.2', eras)).toBe('粘液球');
    expect(applyEraProfile('褐色黏土', 'mc-1.12.2', eras)).toBe('褐色粘土');
    expect(applyEraProfile('阴郁荧石', 'mc-1.12.2', eras)).toBe('阴郁萤石');
    expect(applyEraProfile('下界岩', 'mc-1.12.2', eras)).toBe('地狱岩');
    expect(applyEraProfile('下界赤铁矿石', 'mc-1.12.2', eras)).toBe('下界赤铁矿石');

    expect(applyEraProfile('褐色黏土', 'mc-1.20.1+', eras)).toBe('褐色黏土');
    expect(applyEraProfile('下界岩', 'mc-1.20.1+', eras)).toBe('下界岩');
  });

  it('auditEraConsistency 检出跨时期混用并放行合法保护词', () => {
    const converted = applyEraProfileToEntries(
      {
        a: '褐色黏土',
        b: '阴郁荧石',
        c: '玄武岩台阶',
        d: '下界合金锭',
        e: '黏液球',
      },
      'mc-1.7.10',
      eras,
    );
    expect(auditEraConsistency(converted, 'mc-1.7.10', eras)).toEqual([]);

    const mixed = {
      ok: '下界之星',
      badClay: '褐色黏土',
      badGlow: '阴郁荧石',
    };
    const hits = auditEraConsistency(mixed, 'mc-1.7.10', eras);
    expect(hits.map((h) => h.key)).toEqual(['badClay', 'badGlow']);
  });

  it('normalizeToEraProfile 与 auditEraConsistency 正确处理 mc-1.12.2 具体词优先与跨词边界例外', () => {
    expect(normalizeToEraProfile('熔炼坩埚 (地狱砖)', 'mc-1.12.2', eras)).toBe('熔炼坩埚 (地狱砖)');
    expect(normalizeToEraProfile('熔炼坩埚 (下界砖)', 'mc-1.12.2', eras)).toBe('熔炼坩埚 (地狱砖)');
    expect(normalizeToEraProfile('地狱赤铁矿石', 'mc-1.12.2', eras)).toBe('下界赤铁矿石');
    expect(normalizeToEraProfile('末地狱炎石矿石', 'mc-1.20.1+', eras)).toBe('末地狱炎石矿石');
    expect(normalizeToEraProfile('地狱皮木板', 'mc-1.20.1+', eras)).toBe('地狱皮木板');

    expect(
      auditEraConsistency(
        {
          netherBrick: '熔炼坩埚 (地狱砖)',
          netherrack: '地狱岩粉',
          netherWart: '地狱疣',
          netherOre: '下界赤铁矿石',
        },
        'mc-1.12.2',
        eras,
      ),
    ).toEqual([]);

    expect(
      auditEraConsistency(
        {
          hellbark: '地狱皮木板',
          endSanguinite: '末地狱炎石矿石',
        },
        'mc-1.20.1+',
        eras,
      ),
    ).toEqual([]);
  });

  it('createEraApplier / createEraNormalizer 与 Map 审计快路径和标准接口完全一致', () => {
    const apply1710 = createEraApplier('mc-1.7.10', eras, 'zh_cn');
    const normalize120 = createEraNormalizer('mc-1.20.1+', eras, 'zh_cn');
    const applyJa = createEraApplier('mc-1.7.10', eras, 'ja_jp');

    for (const sample of ['褐色黏土', '下界合金锭', '下界下界石英矿石', '铁锭', '史莱姆球', '']) {
      expect(apply1710(sample)).toBe(applyEraProfile(sample, 'mc-1.7.10', eras, 'zh_cn'));
      expect(normalize120(sample)).toBe(normalizeToEraProfile(sample, 'mc-1.20.1+', eras, 'zh_cn'));
      expect(applyJa(sample)).toBe(sample);
    }

    const mapAudit = auditEraConsistency(
      new Map([
        ['ok', '下界之星'],
        ['badClay', '褐色黏土'],
        ['clean', '精炼铁锭'],
      ]),
      'mc-1.7.10',
      eras,
      'zh_cn',
    );
    expect(mapAudit.map((h) => h.key)).toEqual(['badClay']);
  });
});
