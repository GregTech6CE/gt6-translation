import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateKnowledgeBase, type MaterialDerivationsConfig, type MaterialRecord } from '@gt6tg/core';
import { resolveValidateExitCode, runKb } from '../src/cli/kb';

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
