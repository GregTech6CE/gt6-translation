import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compileConfig,
  compareToGolden,
  generateFromEntries,
  generateWithForward,
  generateWithStream,
  lintProject,
  Matcher,
  parseLegacyLang,
  parseProjectJsonc,
  runLegacyEngine,
  type LangEntry,
  type ProjectConfigV2,
} from '../src/index.ts';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');

function hashMap(map: ReadonlyMap<string, string>): string {
  const hash = createHash('sha256');
  for (const [key, value] of map) {
    hash.update(key);
    hash.update('\u0000');
    hash.update(value);
    hash.update('\n');
  }
  return hash.digest('hex').slice(0, 16);
}

describe('Track B legacy replacement engines (pattern / stream / forward / auto)', () => {
  const sampleConfig: ProjectConfigV2 = {
    schemaVersion: 2,
    defaultTarget: 'legacy',
    targets: [],
    generators: [
      {
        group: 'mat',
        completed: false,
        dict: {
          Iron: '铁',
          Mercury: {
            'S:oredict.dust': '汞',
            'S:oredict.ore': '水星',
          },
        },
      },
      {
        group: 'dust',
        namespace: 'S:oredict.dust',
        completed: true,
        rules: [{ s: '{0} Dust', t: '{0}粉', subs: ['mat'] }],
      },
      {
        group: 'ore',
        namespace: 'S:oredict.ore',
        completed: true,
        rules: [{ s: '{0} Ore', t: '{0}矿石', subs: ['mat'] }],
      },
      {
        group: 'affixPlural',
        namespace: 'S:oredict.mold',
        completed: true,
        rules: [{ s: 'Shape for {0}s', t: '{0}模具', subs: ['mat'] }],
      },
      {
        group: 'conflictOverride',
        namespace: 'S:oredict.dust',
        completed: true,
        dict: { 'Iron Dust': '铁粉末' },
      },
    ],
  };

  const sampleEntries: LangEntry[] = [
    { key: 'S:oredict.dustIron', value: 'Iron Dust', line: 1 },
    { key: 'S:oredict.dustMercury', value: 'Mercury Dust', line: 2 },
    { key: 'S:oredict.oreMercury', value: 'Mercury Ore', line: 3 },
    { key: 'S:oredict.moldIron', value: 'Shape for Irons', line: 4 },
    { key: 'S:gt.fallback.key', value: 'Fallback En', line: 5 },
    { key: 'S:gt.unknown.key', value: 'Unmatched En', line: 6 },
  ];

  const sampleFallback: LangEntry[] = [
    { key: 'S:gt.fallback.key', value: '首次兜底', line: 1 },
    { key: 'S:gt.fallback.key', value: '二次覆写应忽略', line: 2 },
  ];

  it('forward / stream / pattern / auto 在多命名空间、词内拼接、冲突与重复 fallback 上输出完全一致', () => {
    const compiled = compileConfig(sampleConfig);
    const patternRes = generateFromEntries(compiled, sampleEntries, sampleFallback);
    const streamRes = generateWithStream(sampleConfig, sampleEntries, sampleFallback);
    const forwardRes = generateWithForward(sampleConfig, sampleEntries, sampleFallback);
    const autoRes = runLegacyEngine(sampleConfig, sampleEntries, sampleFallback, { engine: 'auto' });

    expect(autoRes.resolvedEngine).toBe('pattern');
    expect(patternRes.output).toEqual(streamRes.output);
    expect(patternRes.output).toEqual(forwardRes.output);
    expect(patternRes.output).toEqual(autoRes.output);

    expect(patternRes.unknown).toEqual(streamRes.unknown);
    expect(patternRes.unknown).toEqual(forwardRes.unknown);

    expect(patternRes.stats).toEqual(streamRes.stats);
    expect(patternRes.stats).toEqual(forwardRes.stats);

    expect(patternRes.output.get('S:oredict.dustIron')).toBe('铁粉末');
    expect(patternRes.output.get('S:oredict.dustMercury')).toBe('汞粉');
    expect(patternRes.output.get('S:oredict.oreMercury')).toBe('水星矿石');
    expect(patternRes.output.get('S:oredict.moldIron')).toBe('铁模具');
    expect(patternRes.output.get('S:gt.fallback.key')).toBe('首次兜底');
    expect(patternRes.unknown.has('S:gt.unknown.key')).toBe(true);
    expect(patternRes.stats.conflictKeys).toBe(1);
  });

  it('真实全量语料：forward === stream === pattern === golden (hash=db41064a4b4c34dd, mismatch=0)', () => {
    const configText = readFileSync(resolve(REPO_ROOT, 'packages/node/project.jsonc'), 'utf8');
    const parsed = parseProjectJsonc(configText);
    expect(parsed.config).not.toBeNull();
    const config = parsed.config!;

    const en = parseLegacyLang(readFileSync(resolve(REPO_ROOT, 'fixtures/legacy-golden/en/GregTech.lang'), 'utf8'));
    const fallback = parseLegacyLang(
      readFileSync(resolve(REPO_ROOT, 'packages/legacy/workplace/zh/GregTech.fallback.lang'), 'utf8'),
    );
    const golden = parseLegacyLang(readFileSync(resolve(REPO_ROOT, 'fixtures/legacy-golden/zh/GregTech.lang'), 'utf8'));
    const goldenUnknown = parseLegacyLang(
      readFileSync(resolve(REPO_ROOT, 'fixtures/legacy-golden/zh/GregTech.unknown.lang'), 'utf8'),
    );

    const patternRes = runLegacyEngine(config, en.entries, fallback.entries, { engine: 'pattern' });
    const streamRes = runLegacyEngine(config, en.entries, fallback.entries, { engine: 'stream' });
    const forwardRes = runLegacyEngine(config, en.entries, fallback.entries, { engine: 'forward' });

    for (const [label, res] of [
      ['pattern', patternRes],
      ['stream', streamRes],
      ['forward', forwardRes],
    ] as const) {
      const parity = compareToGolden(golden, res, goldenUnknown);
      expect(parity.ok, `${label} parity`).toBe(true);
      expect(parity.mismatch, `${label} mismatch`).toBe(0);
      expect(parity.unknownMismatch, `${label} unknownMismatch`).toBe(0);
      expect(res.stats.unknownKeys, `${label} unknownKeys`).toBe(774);
      expect(res.stats.conflictKeys, `${label} conflictKeys`).toBe(724);
      expect(hashMap(res.output), `${label} hash`).toBe('db41064a4b4c34dd');
    }
  });

  it('maxSearchSteps 硬预算中止指数回溯且 engine=auto 自动安全回退 stream', () => {
    const ambiguousConfig: ProjectConfigV2 = {
      schemaVersion: 2,
      defaultTarget: 'legacy',
      targets: [],
      generators: [
        {
          group: 'tok',
          completed: false,
          dict: {
            a: '甲',
            'a a': '甲甲',
            'a a a': '甲甲甲',
          },
        },
        {
          group: 'seq',
          completed: true,
          rules: [{ s: '{0} {1} {2} {3}', t: '{0}-{1}-{2}-{3}', subs: ['tok', 'tok', 'tok', 'tok'] }],
        },
      ],
    };

    const compiled = compileConfig(ambiguousConfig);
    const matcher = new Matcher(compiled);
    const trace: NonNullable<Parameters<Matcher['match']>[2]>['trace'] = [];
    const matched = matcher.match('S:test.seq', 'a a a a a a a a', {
      trace,
      maxSearchSteps: 5,
    });
    expect(matched.budgetExceeded).toBe(true);
    expect(matched.searchSteps).toBeGreaterThan(5);
    expect(trace.some((step) => step.stage === 'reject' && step.data?.reason === 'search-budget-exceeded')).toBe(true);

    const autoRes = runLegacyEngine(ambiguousConfig, [{ key: 'S:test.seq', value: 'a a a a a a a a', line: 1 }], [], {
      engine: 'auto',
      maxSearchSteps: 5,
    });
    expect(autoRes.resolvedEngine).toBe('stream');
    expect(autoRes.fallbackReason).toBe('search-budget-exceeded');
    // 按 (gen, ri, combo) 后写胜出：a a a (2) + a a a (2) + a (0) + a (0) 字典序最高
    expect(autoRes.output.get('S:test.seq')).toBe('甲甲甲-甲甲甲-甲-甲');
  });

  it('pattern 展开超过 MAX_PATTERNS_PER_GROUP 时 engine=auto 自动回退 stream', () => {
    // 构造 16 层各 2 分支的规则图：2^16 = 65,536 > 50,000（MAX_PATTERNS_PER_GROUP）
    const generators: ProjectConfigV2['generators'] = [
      { group: 'l0', completed: false, dict: { A: '甲' } },
      { group: 'b0', completed: false, dict: { B: '乙' } },
    ];
    for (let i = 1; i <= 16; i++) {
      generators.push({
        group: `l${i}`,
        completed: i === 16,
        rules: [
          { s: `{0} x${i}`, t: `{0}X${i}`, subs: [`l${i - 1}`] },
          { s: `{0} y${i}`, t: `{0}Y${i}`, subs: [`l${i - 1}`] },
        ],
      });
    }
    const explodingConfig: ProjectConfigV2 = { schemaVersion: 2, defaultTarget: 'legacy', targets: [], generators };
    const entries: LangEntry[] = [
      {
        key: 'S:test.deep',
        value: 'A x1 x2 x3 x4 x5 x6 x7 x8 x9 x10 x11 x12 x13 x14 x15 x16',
        line: 1,
      },
    ];

    expect(() => compileConfig(explodingConfig)).toThrow(/超过上限/);

    const autoRes = runLegacyEngine(explodingConfig, entries, [], { engine: 'auto' });
    expect(autoRes.resolvedEngine).toBe('stream');
    expect(autoRes.fallbackReason).toBe('pattern-limit-exceeded');
    expect(autoRes.output.get('S:test.deep')).toBe('甲X1X2X3X4X5X6X7X8X9X10X11X12X13X14X15X16');
  });

  it('lintProject 对多槽词内拼接（multi-sub affix）给出 warning 诊断', () => {
    const cfg: ProjectConfigV2 = {
      schemaVersion: 2,
      defaultTarget: 'legacy',
      targets: [],
      generators: [
        { group: 'a', completed: false, dict: { Iron: '铁' } },
        { group: 'b', completed: false, dict: { Plate: '板' } },
        { group: 'c', completed: true, rules: [{ s: '{0}x{1}', t: '{0}{1}', subs: ['a', 'b'] }] },
      ],
    };
    const report = lintProject(cfg);
    expect(report.issues.some((issue) => issue.code === 'rule.affix-multi-sub' && issue.severity === 'warning')).toBe(
      true,
    );
  });
});
