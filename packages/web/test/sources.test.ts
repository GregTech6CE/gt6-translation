import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseKnowledgeBase, parseProjectJsonc, validateKnowledgeBase } from '@gt6tg/core';
import {
  buildBundledSamplePayload,
  buildLocalFilesPayload,
  buildRawUrl,
  collectTransferables,
  detectLocalAssetRole,
  fetchCustomRawAsset,
  fetchGithubRawDataset,
} from '../src/data/sources';

function makeMockResponse(body: string, status = 200): Response {
  return new Response(body, { status, statusText: status === 200 ? 'OK' : 'Not Found' });
}

describe('3-Tier Decoupled DataSourceManager', () => {
  it('bundled sample payload is lightweight (< 30 KB) and validates cleanly against @gt6tg/core schemas', () => {
    const payload = buildBundledSamplePayload();
    const totalBytes = new TextEncoder().encode(JSON.stringify(payload)).length;
    assert.ok(totalBytes < 30 * 1024, `bundled sample must stay < 30 KB, got ${totalBytes} B`);

    assert.ok(payload.kb);
    const parsedKb = parseKnowledgeBase({
      materials: payload.kb.materialsJsonl as string,
      glossary: payload.kb.glossaryJsonl as string,
      entities: payload.kb.entitiesJsonl as string,
      derivations: payload.kb.materialDerivationsJson as string,
      glossaryDerivations: payload.kb.glossaryDerivationsJson as string,
      mojangEras: payload.kb.mojangErasJson as string,
    });
    assert.deepEqual(parsedKb.issues, [], 'bundled sample KB must parse cleanly');
    assert.ok(parsedKb.knowledgeBase);

    const report = validateKnowledgeBase(
      parsedKb.knowledgeBase.materials,
      parsedKb.knowledgeBase.derivations,
      parsedKb.knowledgeBase.glossary,
      parsedKb.knowledgeBase.glossaryDerivations,
      parsedKb.knowledgeBase.entities ?? [],
    );
    assert.equal(report.ok, true, `bundled sample KB validation errors: ${JSON.stringify(report.errors)}`);

    assert.ok(payload.gt6Corpus?.legacyConfigJsonc);
    const parsedConfig = parseProjectJsonc(payload.gt6Corpus.legacyConfigJsonc as string);
    assert.ok(parsedConfig.config, `bundled sample legacy config must parse: ${JSON.stringify(parsedConfig.issues)}`);
  });

  it('builds official raw.githubusercontent.com and jsDelivr mirror URLs', () => {
    assert.equal(
      buildRawUrl(
        'GregTech6CE/GregTech6',
        'master',
        'core/src/main/resources/assets/gt6ce/lang/en_us.json',
        'github-raw',
      ),
      'https://raw.githubusercontent.com/GregTech6CE/GregTech6/master/core/src/main/resources/assets/gt6ce/lang/en_us.json',
    );
    assert.equal(
      buildRawUrl('GregTech6CE/gt6-translation', 'v1.0', 'knowledge/materials.jsonl', 'jsdelivr'),
      'https://cdn.jsdelivr.net/gh/GregTech6CE/gt6-translation@v1.0/knowledge/materials.jsonl',
    );
  });

  it('supports standalone GT6CE-only GitHub Raw fetch without binding KB and caches responses', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url.endsWith('en_us.json')) return makeMockResponse(JSON.stringify({ 'material.gt6ce.iron': 'Iron' }));
      if (url.endsWith('zh_cn.json')) return makeMockResponse(JSON.stringify({ 'material.gt6ce.iron': '铁' }));
      if (url.endsWith('ja_jp.json')) return makeMockResponse(JSON.stringify({ 'material.gt6ce.iron': '鉄' }));
      return makeMockResponse('not found', 404);
    };

    const cache = new Map<string, ArrayBuffer>();
    const payload = await fetchGithubRawDataset({
      mirror: 'github-raw',
      includeGt6ce: true,
      includeKb: false,
      fetchImpl: mockFetch,
      cache,
    });

    assert.equal(requestedUrls.length, 3);
    assert.equal(payload.kb, undefined, 'KB should remain unbound in standalone GT6CE mode');
    assert.equal(payload.sourceMeta.kind, 'github-raw');
    assert.equal(collectTransferables(payload).length, 3, 'all 3 fetched buffers must be Transferable ArrayBuffers');

    // Second call hits cache with zero extra network calls
    await fetchGithubRawDataset({
      mirror: 'github-raw',
      includeGt6ce: true,
      includeKb: false,
      fetchImpl: mockFetch,
      cache,
    });
    assert.equal(requestedUrls.length, 3, 'cached buffers should avoid duplicate fetches');
  });

  it('fetches custom raw URL and detects local dropped file roles with Transferable buffers', async () => {
    const mockFetch: typeof fetch = async () => makeMockResponse('{"material.gt6ce.copper":"銅"}');
    const custom = await fetchCustomRawAsset('https://example.test/ja_jp.json', 'gt6ce.ja_jp', {
      fetchImpl: mockFetch,
    });
    assert.equal(custom.sourceMeta.kind, 'custom-url');
    assert.ok(custom.gt6ceLangs?.ja_jp instanceof ArrayBuffer);

    assert.deepEqual(detectLocalAssetRole('en_us.json'), { role: 'gt6ce.en_us' });
    assert.deepEqual(detectLocalAssetRole('materials.jsonl'), { role: 'kb.materials' });
    assert.deepEqual(detectLocalAssetRole('qwertech.lang'), { role: 'gt6.addon', addonName: 'qwertech' });
    assert.equal(detectLocalAssetRole('notes.pdf'), null);

    const enc = new TextEncoder();
    const { payload, ignored } = await buildLocalFilesPayload([
      { name: 'zh_cn.json', arrayBuffer: async () => enc.encode('{"material.gt6ce.iron":"铁"}').buffer },
      { name: 'void-dweller.lang', arrayBuffer: async () => enc.encode('languagefile {\n}\n').buffer },
      { name: 'readme.md', arrayBuffer: async () => enc.encode('# hi').buffer },
    ]);
    assert.deepEqual(ignored, ['readme.md']);
    assert.equal(collectTransferables(payload).length, 2);
  });
});
