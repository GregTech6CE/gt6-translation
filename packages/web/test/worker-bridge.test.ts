import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRuntimeDispatcher, DirectClient, DirectTransport, EngineHost, type HashProvider } from '@gt6tg/runtime';
import { ReplWorkerClient } from '../src/backend/repl-client';
import { buildBundledSamplePayload } from '../src/data/sources';

const testHash: HashProvider = {
  async sha256Hex(parts: Iterable<string>): Promise<string> {
    const text = [...parts].join('');
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(16, '0');
  },
};

function createTestReplClient(): ReplWorkerClient {
  const host = new EngineHost({ hash: testHash });
  return new ReplWorkerClient({
    create() {
      let transport: DirectTransport | null = null;
      const dispatcher = createRuntimeDispatcher(host, (event) => transport?.emit(event));
      transport = new DirectTransport((method, params) => dispatcher.handle(method, params));
      const client = new DirectClient(transport);
      return { client, terminate: () => client.close() };
    },
  });
}

describe('ReplWorkerClient end-to-end over DirectTransport', () => {
  it('loads bundled sample, distinguishes batch vs misc, explains GT6CE AST across zh_cn/ja_jp, and traces GT6 1.7.10', async () => {
    const client = createTestReplClient();
    const summary = await client.loadDataset(buildBundledSamplePayload(), true);

    assert.equal(summary.gt6ce.loaded, true);
    assert.equal(summary.kb.loaded, true);
    assert.equal(summary.gt6Legacy.loaded, true);
    assert.equal(summary.gt6Legacy.addons.length, 3);
    assert.ok(summary.gt6ce.batchCount > 0);
    assert.ok(summary.gt6ce.miscCount > 0);

    // 1. GT6CE batch vs misc filtering
    const batchOnly = await client.queryEntries({ target: 'gt6ce', locale: 'zh_cn', entryKind: 'batch' });
    const miscOnly = await client.queryEntries({ target: 'gt6ce', locale: 'zh_cn', entryKind: 'misc' });
    assert.ok(batchOnly.items.length > 0 && batchOnly.items.every((item) => item.entryKind === 'batch'));
    assert.ok(miscOnly.items.length > 0 && miscOnly.items.every((item) => item.entryKind === 'misc'));

    // 2. GT6CE NameExpr AST explanation across en_us / zh_cn / ja_jp
    const ceExplain = await client.explainEntry({
      target: 'gt6ce',
      key: 'oredict.dustOak',
      locale: 'ja_jp',
      gt6cePrefix: 'dust',
      gt6ceMaterialId: 'oak',
      compareLocales: ['en_us', 'zh_cn', 'ja_jp'],
    });
    assert.equal(ceExplain.resolvedValue, 'オークのパルプ');
    assert.ok(ceExplain.gt6ce?.nameExprTrace);
    const jaCmp = ceExplain.gt6ce.localeComparisons.find((c) => c.locale === 'ja_jp');
    const zhCmp = ceExplain.gt6ce.localeComparisons.find((c) => c.locale === 'zh_cn');
    assert.equal(jaCmp?.autoDedupEnabled, false);
    assert.equal(zhCmp?.autoDedupEnabled, true);

    // 3. GT6 1.7.10 5-pass provenance + era excludeSubstrings + legacy pattern trace
    const netheriteExplain = await client.explainEntry({
      target: 'gt6-legacy',
      key: 'S:oredict.ingotNetherite',
      locale: 'zh_cn',
      era: 'mc-1.7.10',
      includeLegacyPatternTrace: true,
    });
    assert.equal(netheriteExplain.resolvedValue, '下界合金锭');
    assert.ok(
      netheriteExplain.gt6Legacy?.eraDiff?.appliedRules.some((r) => r.protectedExcludes.includes('下界合金')),
      'Netherite must record excludeSubstrings protection in mc-1.7.10',
    );

    const crucibleExplain = await client.explainEntry({
      target: 'gt6-legacy',
      key: 'S:gt.multitileentity.10001',
      value: 'Iron Crucible',
      locale: 'zh_cn',
      era: 'mc-1.20.1+',
      includeLegacyPatternTrace: true,
    });
    assert.equal(crucibleExplain.resolvedValue, '铁坩埚');
    assert.ok(crucibleExplain.gt6Legacy?.legacyPatternTrace?.steps.length);

    // 4. Era diff + addon toggle + KB search + legacy engine compare
    const diff = await client.eraDiff({
      target: 'gt6-legacy',
      fromEra: 'mc-1.20.1+',
      toEra: 'mc-1.7.10',
      enabledAddons: ['void-dweller'],
    });
    assert.ok(diff.total > 0, 'mc-1.20.1+ -> mc-1.7.10 should report era differences');

    const kb = await client.kbSearch({ query: 'hematite' });
    assert.equal(kb.loaded, true);
    assert.ok(kb.items.some((item) => item.id === 'hematite'));

    const cmp = await client.legacyCompare({ engines: ['pattern', 'stream', 'forward', 'auto'] });
    assert.equal(cmp.runs.length, 4);
    assert.equal(cmp.allOutputsIdentical, true);

    client.terminate();
  });

  it('supports standalone GT6CE-only mode when KB is unbound', async () => {
    const client = createTestReplClient();
    const enc = new TextEncoder();
    const summary = await client.loadDataset(
      {
        gt6ceLangs: {
          en_us: enc.encode(JSON.stringify({ 'material.gt6ce.iron': 'Iron', 'item.gt6ce.dust': '%s Dust' })).buffer,
          ja_jp: enc.encode(JSON.stringify({ 'material.gt6ce.iron': '鉄', 'item.gt6ce.dust': '%sの粉' })).buffer,
        },
        sourceMeta: {
          label: 'Standalone GT6CE',
          kind: 'github-raw',
          loadedAt: new Date().toISOString(),
        },
      },
      true,
    );

    assert.equal(summary.gt6ce.loaded, true);
    assert.equal(summary.kb.loaded, false);
    const kbRes = await client.kbSearch({});
    assert.equal(kbRes.loaded, false);
    const exp = await client.explainEntry({
      target: 'gt6ce',
      key: 'oredict.dustIron',
      locale: 'ja_jp',
      gt6cePrefix: 'dust',
      gt6ceMaterialId: 'iron',
    });
    assert.equal(exp.resolvedValue, '鉄の粉');
    client.terminate();
  });
});
