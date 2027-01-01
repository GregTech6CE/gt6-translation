import { describe, expect, it } from 'vitest';
import {
  createRuntimeDispatcher,
  DirectClient,
  DirectTransport,
  EngineHost,
  MAX_RETAINED_JOBS,
  yieldToEventLoop,
  type CoreEvent,
  type HashProvider,
} from '../src/index';

const deterministicHash: HashProvider = {
  async sha256Hex(parts) {
    let acc = 0x811c9dc5;
    for (const part of parts) {
      for (let i = 0; i < part.length; i++) {
        acc ^= part.charCodeAt(i);
        acc = Math.imul(acc, 0x01000193) >>> 0;
      }
    }
    return acc.toString(16).padStart(64, '0');
  },
};

function toArrayBuffer(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const sampleLegacyConfig = JSON.stringify({
  schemaVersion: 2,
  defaultTarget: 'legacy',
  targets: [
    {
      id: 'legacy',
      label: 'Legacy',
      format: 'legacy-lang',
      workplace: 'packages/legacy/workplace',
      source: 'en/GregTech.lang',
      fallback: 'zh/GregTech.fallback.lang',
      output: 'zh/GregTech.lang',
      unknown: 'zh/GregTech.unknown.lang',
      encoding: 'utf-8',
      lineEnding: 'lf',
    },
  ],
  generators: [
    { group: 'mat', completed: false, dict: { Iron: '铁', Clay: '黏土' } },
    {
      group: 'dust',
      namespace: 'S:oredict.dust',
      completed: true,
      rules: [{ s: '{0} Dust', t: '{0}粉', subs: ['mat'] }],
    },
  ],
});

const sampleMaterialsJsonl = [
  JSON.stringify({
    id: 'clay',
    admission: 'rule:consensus',
    keys: { gt6: ['gt.material.Clay'], gt6ce: ['material.gt6ce.clay'] },
    en: { canonical: 'Clay' },
    zh: { canonical: '黏土', regionVariants: { zh_tw: '黏土(TW)' } },
    locales: { ja_jp: { canonical: '粘土' } },
    category: 'mineral',
    states: ['solid'],
    origin: { kind: 'minecraft', source: 'Minecraft', evidence: 'verified' },
    targets: { numericId: 1, gt6ce: 'active' },
  }),
  JSON.stringify({
    id: 'netherite',
    admission: 'rule:consensus',
    keys: { gt6: ['gt.material.Netherite'], gt6ce: ['material.gt6ce.netherite'] },
    en: { canonical: 'Netherite' },
    zh: { canonical: '下界合金' },
    locales: { ja_jp: { canonical: 'ネザライト' } },
    category: 'alloy',
    states: ['solid'],
    origin: { kind: 'minecraft', source: 'Minecraft', evidence: 'verified' },
    targets: { numericId: 2, gt6ce: 'active' },
  }),
  JSON.stringify({
    id: 'iron',
    admission: 'rule:consensus',
    keys: { gt6: ['gt.material.Iron'], gt6ce: ['material.gt6ce.iron'] },
    en: { canonical: 'Iron' },
    zh: { canonical: '铁', regionVariants: { zh_tw: '鐵' } },
    locales: { ja_jp: { canonical: '鉄' } },
    category: 'element',
    states: ['solid'],
    origin: { kind: 'real-world', source: 'IUPAC', evidence: 'verified' },
    targets: { numericId: 3, gt6ce: 'active' },
  }),
].join('\n');

const sampleGlossaryJsonl = [
  JSON.stringify({
    id: 'prefix-dust',
    admission: 'rule:consensus',
    domain: 'prefix',
    keys: { gt6: ['oredict.prefix.dust'], gt6ce: ['item.gt6ce.dust'] },
    en: { canonical: 'Dusts' },
    zh: { canonical: '粉' },
    locales: { ja_jp: { canonical: '粉', pattern: '{mat}の粉' } },
    pattern: { en: '{mat} Dust', zh: '{mat}粉' },
    dedupSuffix: ['粉'],
  }),
  JSON.stringify({
    id: 'prefix-ingot',
    admission: 'rule:consensus',
    domain: 'prefix',
    keys: { gt6: ['oredict.prefix.ingot'], gt6ce: ['item.gt6ce.ingot'] },
    en: { canonical: 'Ingots' },
    zh: { canonical: '锭' },
    pattern: { en: '{mat} Ingot', zh: '{mat}锭' },
  }),
].join('\n');

const sampleEntitiesJsonl = JSON.stringify({
  id: 'machine-compressor',
  domain: 'machine',
  keys: { gt6: ['gt.multitileentity.17110'], gt6ce: ['block.gt6ce.compressor'] },
  en: { canonical: 'Implosion Compressor' },
  zh: { canonical: '聚爆压缩机' },
});

const sampleMojangErasJson = JSON.stringify({
  version: 1,
  canonicalEra: 'mc-1.20.1+',
  profiles: {
    'mc-1.7.10': { label: '1.7.10', description: '1.7.10' },
    'mc-1.12.2': { label: '1.12.2', description: '1.12.2' },
    'mc-1.20.1+': { label: '1.20.1+', description: '1.20.1+' },
  },
  rules: [
    {
      id: 'clay',
      en: 'Clay',
      canonical: '黏土',
      variants: { 'mc-1.7.10': '粘土', 'mc-1.12.2': '粘土', 'mc-1.20.1+': '黏土' },
    },
    {
      id: 'nether',
      en: 'Nether',
      canonical: '下界',
      variants: { 'mc-1.7.10': '地狱', 'mc-1.12.2': '地狱', 'mc-1.20.1+': '下界' },
      excludeSubstrings: ['下界合金'],
    },
  ],
});

describe('Phase 4a runtime: MessageChannel yield, cooperative cancel, MAX_RETAINED_JOBS & REPL RPCs', () => {
  it('yieldToEventLoop 通过 MessageChannel 让渡宏任务且不泄漏句柄', async () => {
    const start = performance.now();
    for (let i = 0; i < 5; i++) await yieldToEventLoop();
    expect(performance.now() - start).toBeLessThan(200);
  });

  it('MAX_RETAINED_JOBS 提升为 3，保留最近 3 次任务供对比', async () => {
    expect(MAX_RETAINED_JOBS).toBe(3);
    const host = new EngineHost({ hash: deterministicHash });
    const dispatcher = createRuntimeDispatcher(host, () => undefined);
    const compiled = host.compile(sampleLegacyConfig);

    const jobIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const res = (await dispatcher.handle('job.start', {
        compileId: compiled.compileId,
        sourceText: 'languagefile {\n    S:oredict.dustIron=Iron Dust\n}\n',
        lineEnding: 'lf',
        scope: 'all',
        includeArtifacts: true,
      })) as { jobId: string };
      jobIds.push(res.jobId);
    }

    await expect(dispatcher.handle('job.status', { jobId: jobIds[0]! })).rejects.toMatchObject({
      code: 'unknown-job',
    });
    for (const id of jobIds.slice(1)) {
      const status = (await dispatcher.handle('job.status', { jobId: id })) as { state: string };
      expect(status.state).toBe('done');
    }
  });

  it('job.cancel 协作式中止正在运行的任务并保留编译缓存', async () => {
    const events: CoreEvent[] = [];
    const host = new EngineHost({ hash: deterministicHash });
    const dispatcher = createRuntimeDispatcher(host, (e) => events.push(e));
    const compiled = host.compile(sampleLegacyConfig);

    // 构造超过 1 个 chunk（>4096）的语料，确保在第一个分块让渡时触发 job.cancel
    const lines = ['languagefile {'];
    for (let i = 0; i < 9000; i++) lines.push(`    S:oredict.dustIron${i}=Iron Dust`);
    lines.push('}');
    const bigSource = lines.join('\n');

    const runPromise = dispatcher.handle('job.start', {
      compileId: compiled.compileId,
      sourceText: bigSource,
      lineEnding: 'lf',
      scope: 'all',
      includeArtifacts: false,
    });

    const cancelRes = (await dispatcher.handle('job.cancel', {})) as { cancelled: boolean; jobId: string | null };
    expect(cancelRes.cancelled).toBe(true);
    expect(cancelRes.jobId).toMatch(/^job-/);

    await expect(runPromise).rejects.toMatchObject({ code: 'job-cancelled' });
    expect(events.some((e) => e.event === 'job.cancelled')).toBe(true);
    expect(host.hasCompiled(compiled.compileId)).toBe(true);
  });

  it('repl.* 完整链路：ArrayBuffer 加载、分页检索、双轨解释、时期差分、KB 检索与 Legacy 引擎对比', async () => {
    const host = new EngineHost({ hash: deterministicHash });
    const dispatcher = createRuntimeDispatcher(host, () => undefined);
    const transport = new DirectTransport((method, params) => dispatcher.handle(method, params));
    const client = new DirectClient(transport);

    const enGt6ce = JSON.stringify({
      'material.gt6ce.iron': 'Iron',
      'item.gt6ce.dust': '%s Dust',
      'oredict.platePaper': 'Cardboard',
      'tooltip.gt6ce.info': 'Requires EU',
    });
    const zhGt6ce = JSON.stringify({
      'material.gt6ce.iron': '铁',
      'item.gt6ce.dust': '%s粉',
      'oredict.platePaper': '纸板',
      'tooltip.gt6ce.info': '需要 EU',
    });
    const jaGt6ce = JSON.stringify({
      'material.gt6ce.iron': '鉄',
      'item.gt6ce.dust': '%sの粉',
      'oredict.platePaper': '厚紙',
      'tooltip.gt6ce.info': 'EUが必要',
    });

    const gt6En = [
      'languagefile {',
      '    S:gt.material.Clay=Clay',
      '    S:oredict.dustIron=Iron Dust',
      '    S:oredict.ingotNetherite=Netherite Ingot',
      '    S:gt.multitileentity.17110=Implosion Compressor',
      '    S:written.book.test.page.0=Book',
      '}',
    ].join('\n');
    const gt6Overlay = 'languagefile {\n    S:written.book.test.page.0=黏土书页原样保留\n}\n';
    const addonLang = 'languagefile {\n    S:qwertech.clay=黏土锤\n}\n';

    const summary = await client.request('repl.loadDataset', {
      gt6ceLangs: {
        en_us: toArrayBuffer(enGt6ce),
        zh_cn: toArrayBuffer(zhGt6ce),
        ja_jp: toArrayBuffer(jaGt6ce),
      },
      kb: {
        materialsJsonl: toArrayBuffer(sampleMaterialsJsonl),
        glossaryJsonl: toArrayBuffer(sampleGlossaryJsonl),
        entitiesJsonl: toArrayBuffer(sampleEntitiesJsonl),
        mojangErasJson: toArrayBuffer(sampleMojangErasJson),
      },
      gt6Corpus: {
        enLang: toArrayBuffer(gt6En),
        overlayLang: toArrayBuffer(gt6Overlay),
        addons: { qwertech: toArrayBuffer(addonLang) },
        legacyConfigJsonc: toArrayBuffer(sampleLegacyConfig),
      },
      sourceMeta: {
        label: 'unit-test-bundle',
        kind: 'sample',
        loadedAt: new Date().toISOString(),
      },
    });

    expect(summary.availableTargets).toEqual(['gt6ce', 'gt6-legacy']);
    expect(summary.gt6ce.locales).toEqual(['en_us', 'zh_cn', 'ja_jp']);
    expect(summary.kb.materials).toBe(3);
    expect(summary.gt6Legacy.addons.map((a) => a.id)).toEqual(['qwertech']);

    // 1. GT6CE 分页查询与 batch/misc 过滤
    const ceQuery = await client.request('repl.queryEntries', {
      target: 'gt6ce',
      locale: 'ja_jp',
      entryKind: 'misc',
    });
    expect(ceQuery.items.map((i) => i.key).sort()).toEqual(['oredict.platePaper', 'tooltip.gt6ce.info']);

    // 2. GT6CE explainEntry（动态 NameExpr + 三语对照，日语 autoDedupEnabled === false）
    const ceExplain = await client.request('repl.explainEntry', {
      target: 'gt6ce',
      key: 'oredict.dustIron',
      locale: 'ja_jp',
    });
    expect(ceExplain.entryKind).toBe('batch');
    expect(ceExplain.resolvedValue).toBe('鉄の粉');
    const jaCmp = ceExplain.gt6ce?.localeComparisons.find((c) => c.locale === 'ja_jp');
    const zhCmp = ceExplain.gt6ce?.localeComparisons.find((c) => c.locale === 'zh_cn');
    expect(jaCmp?.autoDedupEnabled).toBe(false);
    expect(zhCmp?.autoDedupEnabled).toBe(true);
    expect(zhCmp?.value).toBe('铁粉');

    // 3. GT6 1.7.10 查询（含附属开启 + 时期归一化 + onlyEraChanged）
    const gt6QueryWithAddon = await client.request('repl.queryEntries', {
      target: 'gt6-legacy',
      era: 'mc-1.7.10',
      enabledAddons: ['qwertech'],
      onlyEraChanged: true,
    });
    expect(gt6QueryWithAddon.items.map((i) => i.key).sort()).toEqual(['S:gt.material.Clay', 'S:qwertech.clay']);
    expect(gt6QueryWithAddon.items.find((i) => i.key === 'S:qwertech.clay')?.value).toBe('粘土锤');

    // 4. GT6 1.7.10 explainEntry（含 Legacy Pattern trace 与 excludeSubstrings 保护）
    const gt6ExplainDust = await client.request('repl.explainEntry', {
      target: 'gt6-legacy',
      key: 'S:oredict.dustIron',
      era: 'mc-1.7.10',
      includeLegacyPatternTrace: true,
    });
    expect(gt6ExplainDust.resolvedValue).toBe('铁粉');
    expect(gt6ExplainDust.gt6Legacy?.legacyPatternTrace?.selected?.target).toBe('铁粉');

    const gt6ExplainNetherite = await client.request('repl.explainEntry', {
      target: 'gt6-legacy',
      key: 'S:oredict.ingotNetherite',
      era: 'mc-1.7.10',
    });
    expect(gt6ExplainNetherite.resolvedValue).toBe('下界合金锭');
    expect(
      gt6ExplainNetherite.gt6Legacy?.eraDiff?.appliedRules.some((r) => r.protectedExcludes.includes('下界合金')),
    ).toBe(true);

    // 5. repl.eraDiff（1.7.10 <-> 1.20.1+ 双向均包含命中规则与排除保护统计）
    const eraDiff = await client.request('repl.eraDiff', {
      target: 'gt6-legacy',
      fromEra: 'mc-1.7.10',
      toEra: 'mc-1.20.1+',
      enabledAddons: ['qwertech'],
    });
    expect(eraDiff.total).toBeGreaterThanOrEqual(2);
    expect(eraDiff.protectedCount).toBeGreaterThanOrEqual(1);
    expect(eraDiff.items.find((i) => i.key === 'S:gt.material.Clay')?.appliedRuleIds).toContain('clay');

    const reverseEraDiff = await client.request('repl.eraDiff', {
      target: 'gt6-legacy',
      fromEra: 'mc-1.20.1+',
      toEra: 'mc-1.7.10',
      enabledAddons: ['qwertech'],
    });
    expect(reverseEraDiff.total).toBeGreaterThanOrEqual(2);
    expect(reverseEraDiff.protectedCount).toBeGreaterThanOrEqual(1);
    expect(reverseEraDiff.items.find((i) => i.key === 'S:gt.material.Clay')?.appliedRuleIds).toContain('clay');
    expect(reverseEraDiff.items.find((i) => i.key === 'S:oredict.ingotNetherite')?.protectedExcludes).toContain(
      '下界合金',
    );

    // 6. repl.kbSearch
    const kbHits = await client.request('repl.kbSearch', { query: '铁', kind: 'material' });
    expect(kbHits.loaded).toBe(true);
    expect(kbHits.items.some((i) => i.id === 'iron' && i.ja === '鉄')).toBe(true);

    // 7. repl.legacyCompare（pattern / stream / forward 输出指纹全一致）
    const cmp = await client.request('repl.legacyCompare', { engines: ['pattern', 'stream', 'forward'] });
    expect(cmp.runs.length).toBe(3);
    expect(cmp.allOutputsIdentical).toBe(true);

    client.close();
  });
});
