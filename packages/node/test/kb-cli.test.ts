import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { validateKnowledgeBase, type MaterialDerivationsConfig, type MaterialRecord } from '@gt6tg/core';
import {
  formatCompactHit,
  resolveGt6ceLangPath,
  resolveSyncGt6cePaths,
  resolveValidateExitCode,
  runKb,
} from '../src/cli/kb';
import { artifactRoot, repoRoot } from '../src/paths';

const EMPTY_DERIVATIONS: MaterialDerivationsConfig = {
  version: 1,
  families: [],
  internalPlaceholders: [],
};

function sampleMaterial(overrides: Partial<MaterialRecord>): MaterialRecord {
  return {
    id: 'sample',
    admission: 'rule:consensus',
    keys: { gt6: ['gt.material.Sample'] },
    en: { canonical: 'Sample' },
    zh: { canonical: '样本' },
    category: 'other',
    states: ['solid'],
    origin: { kind: 'gt6', source: 'GT6 原创', evidence: 'inferred' },
    targets: { gt6ce: 'legacy-only' },
    ...overrides,
  };
}

describe('kb cli validate --strict', () => {
  it('存在 warning 时默认退出码为 0，启用 --strict 时返回退出码 1', () => {
    const warningReport = validateKnowledgeBase(
      [
        sampleMaterial({
          id: 'untranslated-sample',
          keys: { gt6: ['gt.material.UntranslatedSample'] },
          en: { canonical: 'Untranslated' },
          zh: { canonical: 'Untranslated' },
        }),
      ],
      EMPTY_DERIVATIONS,
    );

    assert.equal(warningReport.ok, true);
    assert.ok(warningReport.warnings.length > 0, '应产生至少一条 warning');
    assert.equal(resolveValidateExitCode(warningReport, []), 0);
    assert.equal(resolveValidateExitCode(warningReport, ['--strict']), 1);
  });

  it('零 error 零 warning 时 --strict 返回 0，有 error 时始终返回 1', () => {
    const cleanReport = validateKnowledgeBase([sampleMaterial({})], EMPTY_DERIVATIONS);
    assert.equal(cleanReport.ok, true);
    assert.equal(cleanReport.warnings.length, 0);
    assert.equal(resolveValidateExitCode(cleanReport, ['--strict']), 0);

    const errorReport = { ok: false, warnings: [] };
    assert.equal(resolveValidateExitCode(errorReport, []), 1);
    assert.equal(resolveValidateExitCode(errorReport, ['--strict']), 1);
  });

  it('仓库当前知识库通过 kb validate --strict', async () => {
    const code = await runKb(['validate', '--strict']);
    assert.equal(code, 0);
  });
});

describe('kb cli reconcile --gt6ce 路径解析', () => {
  it('未传 --gt6ce 时按仓库根目录解析默认兄弟仓路径', () => {
    const expected = resolve(repoRoot, '../GregTech6CE/core/src/main/resources/assets/gt6ce/lang/en_us.json');
    assert.equal(resolveGt6ceLangPath(undefined, join(repoRoot, 'packages/node')), expected);
  });

  it('显式传入相对路径时按当前工作目录而非仓库根解析', () => {
    const nodeDir = join(repoRoot, 'packages/node');
    const rel = '../../../GregTech6CE/core/src/main/resources/assets/gt6ce/lang/en_us.json';
    assert.equal(resolveGt6ceLangPath(rel, nodeDir), resolve(nodeDir, rel));
    assert.notEqual(resolveGt6ceLangPath(rel, nodeDir), resolve(repoRoot, rel));
  });

  it('显式传入绝对路径时直接保留', () => {
    const absolute = resolve(repoRoot, 'fixtures/gt6ce/en_us.json');
    assert.equal(resolveGt6ceLangPath(absolute, join(repoRoot, 'packages/node')), absolute);
  });

  it('runKb reconcile 使用相对当前工作目录的 --gt6ce 路径校验 GT6CE 键', async () => {
    mkdirSync(artifactRoot, { recursive: true });
    const tempDir = mkdtempSync(join(artifactRoot, 'kb-reconcile-test-'));
    try {
      const langFile = join(tempDir, 'en_us.json');
      writeFileSync(
        langFile,
        JSON.stringify({
          'material.gt6ce.proustite': 'Proustite',
          'material.gt6ce.pyrargyrite': 'Pyrargyrite',
        }),
        'utf8',
      );
      const relFromCwd = relative(process.cwd(), langFile);
      assert.equal(await runKb(['reconcile', '--gt6ce', relFromCwd]), 0);
      assert.equal(await runKb(['reconcile', `--gt6ce=${relFromCwd}`]), 0);

      writeFileSync(langFile, JSON.stringify({ 'material.gt6ce.nonexistent_test_ore': 'Nonexistent' }), 'utf8');
      assert.equal(await runKb(['reconcile', '--gt6ce', relFromCwd]), 1);

      if (existsSync(join(repoRoot, 'knowledge/glossary.jsonl'))) {
        writeFileSync(
          langFile,
          JSON.stringify({
            'material.gt6ce.proustite': 'Proustite',
            'material.gt6ce.pyrite.ore': 'Gold',
            'material.gt6ce.talc.ore': 'Soapstone',
            'oredict.prefix.ingot': 'Ingot',
            'block.gt6ce.ore_hosted': '%1$s %2$s',
            'block.gt6ce.ore_hosted.netherrack': 'Nether %2$s',
            'item.gt6ce.dust.wood': '%s Pulp',
            'tooltip.gt6ce.pipe.stepsize': 'Routing Step Size: %s',
          }),
          'utf8',
        );
        assert.equal(await runKb(['reconcile', '--gt6ce', relFromCwd]), 0);

        writeFileSync(
          langFile,
          JSON.stringify({
            'material.gt6ce.proustite': 'Proustite',
            'item.gt6ce.nonexistent_glossary_template': '%s Nonexistent Template',
          }),
          'utf8',
        );
        assert.equal(await runKb(['reconcile', '--gt6ce', relFromCwd]), 1);
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('kb cli sync-gt6ce', () => {
  it('默认从 --en 同目录解析 --zh，显式传入按 cwd 解析', () => {
    const nodeDir = join(repoRoot, 'packages/node');
    const resolved = resolveSyncGt6cePaths(['--en', 'fixtures/en_us.json'], nodeDir);
    assert.equal(resolved.enPath, resolve(nodeDir, 'fixtures/en_us.json'));
    assert.equal(resolved.zhPath, resolve(nodeDir, 'fixtures/zh_cn.json'));
  });

  it('--write 生成确定性产物并写报告，--check 在同步后返回 0、漂移时返回 1', async () => {
    mkdirSync(artifactRoot, { recursive: true });
    const tempDir = mkdtempSync(join(artifactRoot, 'kb-sync-gt6ce-test-'));
    try {
      const enFile = join(tempDir, 'en_us.json');
      const zhFile = join(tempDir, 'zh_cn.json');
      const reportFile = join(tempDir, 'report.md');

      writeFileSync(
        enFile,
        JSON.stringify(
          {
            'static.hello': 'Hello',
            'material.gt6ce.hematite': 'Hematite',
            'material.gt6ce.fe2o3': 'Hematite',
            'material.gt6ce.pyrite': 'Pyrite',
            'material.gt6ce.pyrite.ore': 'Gold',
            'item.gt6ce.cable': '%s %sx Cable',
            'block.gt6ce.ore_hosted': '%1$s %2$s',
            'tooltip.gt6ce.pipe.stepsize': 'Stepsize:',
            'oredict.dustWheat': 'Flour',
          },
          null,
          2,
        ),
        'utf8',
      );
      writeFileSync(
        zhFile,
        JSON.stringify(
          {
            'gt.multiitem.01.name': '死键',
            'static.hello': '你好',
            'material.gt6ce.hematite': '赤铁',
            'material.gt6ce.fe2o3': '赤铁',
            'material.gt6ce.pyrite': '黄铁',
            'material.gt6ce.pyrite.ore': '金',
            'item.gt6ce.cable': '%s %s倍电缆',
            'tooltip.gt6ce.pipe.stepsize': 'Stepsize:',
            'oredict.dustWheat': '面粉',
          },
          null,
          2,
        ),
        'utf8',
      );

      // 同步前 --check 应失败（存在死键与漂移）
      assert.equal(await runKb(['sync-gt6ce', '--check', '--en', enFile, '--zh', zhFile]), 1);
      // --write 与 --check 互斥
      assert.equal(await runKb(['sync-gt6ce', '--write', '--check', '--en', enFile]), 2);

      // 执行 --write + --report
      assert.equal(await runKb(['sync-gt6ce', '--write', '--en', enFile, '--zh', zhFile, '--report', reportFile]), 0);
      const synced = JSON.parse(readFileSync(zhFile, 'utf8')) as Record<string, string>;
      assert.equal(synced['gt.multiitem.01.name'], undefined);
      assert.equal(synced['static.hello'], '你好');
      assert.equal(synced['material.gt6ce.hematite'], '赤铁矿');
      assert.equal(synced['material.gt6ce.hematite.ore'], '赤铁');
      assert.equal(synced['material.gt6ce.fe2o3.ore'], undefined);
      assert.equal(synced['material.gt6ce.pyrite.ore'], '金');
      assert.equal(synced['item.gt6ce.cable'], '%2$sx%1$s线缆');
      assert.equal(synced['tooltip.gt6ce.pipe.stepsize'], '阻力值：');
      assert.equal(synced['oredict.dustWheat'], '面粉');
      assert.equal(synced['block.gt6ce.ore_hosted.sand'], '%2$s矿沙');
      assert.ok(readFileSync(reportFile, 'utf8').includes('item.gt6ce.cable'));

      // 同步后 --check 应通过
      assert.equal(await runKb(['sync-gt6ce', '--check', '--en', enFile, '--zh', zhFile]), 0);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('kb cli query --compact', () => {
  it('将材料与术语命中格式化为单行紧凑输出并标记 rejected 旧译', () => {
    const materialLine = formatCompactHit({
      kind: 'material',
      id: 'clay',
      en: 'Clay',
      zh: '黏土',
      matchedOn: 'id',
      material: sampleMaterial({
        id: 'clay',
        keys: { gt6: ['gt.material.Clay'], gt6ce: ['material.gt6ce.clay'] },
        en: { canonical: 'Clay' },
        zh: {
          canonical: '黏土',
          aliases: ['陶土'],
          legacy: [{ text: '粘土', source: 'gt6-lang', status: 'legacy' }],
        },
      }),
    });
    assert.equal(
      materialLine,
      '[material] clay | Clay => 黏土 | keys: gt.material.Clay, material.gt6ce.clay | legacy: 粘土 | aliases: 陶土',
    );
    assert.equal(materialLine.includes('\n'), false);

    const glossaryLine = formatCompactHit({
      kind: 'glossary',
      id: 'prefix-wire-fine',
      en: 'Fine Wires',
      zh: '细导线',
      matchedOn: 'id',
      glossary: {
        id: 'prefix-wire-fine',
        admission: 'manual:#66',
        domain: 'prefix',
        keys: { gt6: ['oredict.prefix.wireFine'], gt6ce: ['item.gt6ce.wire_fine'] },
        en: { canonical: 'Fine Wires' },
        zh: {
          canonical: '细导线',
          legacy: [{ text: '精细线缆', source: 'gt6-lang', status: 'rejected' }],
        },
        pattern: { en: 'Fine {mat} Wire', zh: '细{mat}导线' },
      },
    });
    assert.equal(
      glossaryLine,
      '[glossary:prefix] prefix-wire-fine | Fine Wires => 细导线 (细{mat}导线) | keys: oredict.prefix.wireFine, item.gt6ce.wire_fine | legacy: 精细线缆[rejected]',
    );
  });

  it('runKb query --compact 可正常命中材料与前缀术语', async () => {
    assert.equal(await runKb(['query', '--compact', '--limit', '2', 'Clay']), 0);
    assert.equal(await runKb(['query', '--compact', 'oredict.prefix.unit']), 0);
    assert.equal(await runKb(['query', '--compact', 'oredict.prefix.itemCasing']), 0);
  });
});
