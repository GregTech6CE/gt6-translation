import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { validateKnowledgeBase, type MaterialDerivationsConfig, type MaterialRecord } from '@gt6tg/core';
import { resolveGt6ceLangPath, resolveValidateExitCode, runKb } from '../src/cli/kb';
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
