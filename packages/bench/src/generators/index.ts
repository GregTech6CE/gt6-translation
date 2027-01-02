import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  buildHostedOreNameExpr,
  buildMaterialNameExpr,
  descriptorFromMaterialRecord,
  parseKnowledgeBase,
  parseLegacyLang,
  parseProjectJsonc,
  type Gt6AddonLayer,
  type Gt6ceMaterialDescriptor,
  type KnowledgeBase,
  type LangDocument,
  type LangEntry,
  type NameExpr,
  type ProjectConfigV2,
} from '../../../core/src/index.ts';
import { mulberry32, sha256Text } from '../stats.ts';
import type { ScenarioDescriptor } from '../types.ts';

export const SCALE4_SEED = 0x53434134;
export const EXPLODE_SEED = 0x4558504c;
export const GT6CE_TEMPLATE_SEED = 0x47543643;

export function findRepoRoot(startDir = import.meta.dirname): string {
  let current = resolve(startDir);
  while (true) {
    if (existsSync(join(current, 'rush.json'))) return current;
    const parent = dirname(current);
    if (parent === current) {
      throw new Error('找不到仓库根目录（缺少 rush.json）');
    }
    current = parent;
  }
}

export interface LegacyScenarioDataset {
  descriptor: ScenarioDescriptor;
  configText: string;
  config: ProjectConfigV2;
  sourceText: string;
  source: LangDocument;
  fallbackText: string;
  fallback: LangDocument;
  golden?: LangDocument;
  goldenUnknown?: LangDocument;
  expectedHash?: string;
}

export interface Gt6KbScenarioDataset {
  descriptor: ScenarioDescriptor;
  kb: KnowledgeBase;
  source: LangDocument;
  overlayMap: Map<string, string>;
  addons: Gt6AddonLayer[];
}

export interface Gt6ceTemplateScenarioDataset {
  descriptor: ScenarioDescriptor;
  kb: KnowledgeBase;
  locales: Record<'en_us' | 'zh_cn' | 'ja_jp', Record<string, string>>;
  expressions: Array<{ key: string; expr: NameExpr }>;
  usedSiblingGt6ceLangs: boolean;
}

/** 加载仓库固化的真实 legacy golden 语料（125,676 键）。 */
export function loadRealLegacyScenario(repoRoot = findRepoRoot()): LegacyScenarioDataset {
  const configText = readFileSync(join(repoRoot, 'packages/node/project.jsonc'), 'utf8');
  const parsedConfig = parseProjectJsonc(configText);
  if (!parsedConfig.config) throw new Error('无法解析 packages/node/project.jsonc');

  const sourceText = readFileSync(join(repoRoot, 'fixtures/legacy-golden/en/GregTech.lang'), 'utf8');
  const fallbackText = readFileSync(join(repoRoot, 'packages/legacy/workplace/zh/GregTech.fallback.lang'), 'utf8');
  const goldenText = readFileSync(join(repoRoot, 'fixtures/legacy-golden/zh/GregTech.lang'), 'utf8');
  const goldenUnknownText = readFileSync(join(repoRoot, 'fixtures/legacy-golden/zh/GregTech.unknown.lang'), 'utf8');

  const source = parseLegacyLang(sourceText);
  const fallback = parseLegacyLang(fallbackText);
  const golden = parseLegacyLang(goldenText);
  const goldenUnknown = parseLegacyLang(goldenUnknownText);

  const inputSha256 = sha256Text([configText, '\u0000', sourceText, '\u0000', fallbackText]);
  return {
    descriptor: {
      id: 'real',
      description: '真实 GT6 1.7.10 固化基线语料（fixtures/legacy-golden）',
      inputSha256,
      sourceKeys: source.entries.length,
      extraMeta: {
        fallbackKeys: fallback.map.size,
        goldenKeys: golden.map.size,
        expectedUnknown: goldenUnknown.map.size,
      },
    },
    configText,
    config: parsedConfig.config,
    sourceText,
    source,
    fallbackText,
    fallback,
    golden,
    goldenUnknown,
    expectedHash: 'db41064a4b4c34dd',
  };
}

function prefixNamespace(ns: string | undefined, tag: string): string {
  if (!ns) return `S:${tag}.`;
  if (ns.startsWith('S:')) return `S:${tag}.${ns.slice(2)}`;
  return `${tag}.${ns}`;
}

function prefixKey(key: string, tag: string): string {
  if (key.startsWith('S:"')) return `S:"${tag}.${key.slice(3)}`;
  if (key.startsWith('S:')) return `S:${tag}.${key.slice(2)}`;
  return `${tag}.${key}`;
}

/** 确定性 4× Addon 命名空间复制语料（502,704 键，约 184 万生成对）。 */
export function buildScale4Scenario(real: LegacyScenarioDataset): LegacyScenarioDataset {
  const generators: ProjectConfigV2['generators'] = [];
  const sourceEntries: LangEntry[] = [];
  const fallbackEntries: LangEntry[] = [];
  const goldenEntries: LangEntry[] = [];
  const goldenUnknownEntries: LangEntry[] = [];

  for (let replica = 0; replica < 4; replica++) {
    const tag = `a${replica}`;
    for (const block of real.config.generators) {
      const cloned: ProjectConfigV2['generators'][number] = {
        ...block,
        group: `${tag}_${block.group ?? ''}`,
        namespace: prefixNamespace(block.namespace, tag),
      };
      if (block.dict) {
        const nextDict: Record<string, string | Record<string, string>> = {};
        for (const [k, v] of Object.entries(block.dict)) {
          if (typeof v === 'string') {
            nextDict[k] = v;
          } else {
            const inner: Record<string, string> = {};
            for (const [innerNs, target] of Object.entries(v)) {
              inner[prefixNamespace(innerNs, tag)] = target;
            }
            nextDict[k] = inner;
          }
        }
        cloned.dict = nextDict;
      }
      if (block.rules) {
        cloned.rules = block.rules.map((rule) => ({
          ...rule,
          subs: rule.subs.map((sub) => `${tag}_${sub}`),
        }));
      }
      generators.push(cloned);
    }

    for (const entry of real.source.entries) {
      sourceEntries.push({ key: prefixKey(entry.key, tag), value: entry.value, line: sourceEntries.length + 1 });
    }
    for (const entry of real.fallback.entries) {
      fallbackEntries.push({ key: prefixKey(entry.key, tag), value: entry.value, line: fallbackEntries.length + 1 });
    }
    for (const entry of real.golden?.entries ?? []) {
      goldenEntries.push({ key: prefixKey(entry.key, tag), value: entry.value, line: goldenEntries.length + 1 });
    }
    for (const entry of real.goldenUnknown?.entries ?? []) {
      goldenUnknownEntries.push({
        key: prefixKey(entry.key, tag),
        value: entry.value,
        line: goldenUnknownEntries.length + 1,
      });
    }
  }

  const config: ProjectConfigV2 = {
    schemaVersion: 2,
    defaultTarget: real.config.defaultTarget,
    targets: real.config.targets,
    generators,
  };
  const configText = JSON.stringify(config);
  const toDoc = (entries: LangEntry[]): LangDocument => ({
    entries,
    map: new Map(entries.map((e) => [e.key, e.value])),
    duplicates: [],
    lineEnding: 'lf',
    issues: [],
  });
  const source = toDoc(sourceEntries);
  const fallback = toDoc(fallbackEntries);
  const golden = toDoc(goldenEntries);
  const goldenUnknown = toDoc(goldenUnknownEntries);

  const inputSha256 = sha256Text([
    String(SCALE4_SEED),
    real.descriptor.inputSha256,
    String(sourceEntries.length),
    String(generators.length),
  ]);

  return {
    descriptor: {
      id: 'scale4',
      description: '4× Addon 命名空间伸缩合成语料（502,704 键 / 4 份独立规则图）',
      seed: SCALE4_SEED,
      inputSha256,
      sourceKeys: sourceEntries.length,
      extraMeta: {
        replicas: 4,
        generatorBlocks: generators.length,
      },
    },
    configText,
    config,
    sourceText: '',
    source,
    fallbackText: '',
    fallback,
    golden,
    goldenUnknown,
  };
}

/** 确定性 400 万对组合爆炸合成语料（2,000 × 2,000 词表 / 100 命中），验证内存与生成量 P 解耦。 */
export function buildExplodeScenario(
  real: LegacyScenarioDataset,
  options: { leftSize?: number; rightSize?: number; hits?: number } = {},
): LegacyScenarioDataset {
  const leftSize = options.leftSize ?? 2000;
  const rightSize = options.rightSize ?? 2000;
  const hits = options.hits ?? 100;
  const rng = mulberry32(EXPLODE_SEED);

  const dictA: Record<string, string> = {};
  const dictB: Record<string, string> = {};
  const wordsA: string[] = [];
  const wordsB: string[] = [];
  for (let i = 0; i < leftSize; i++) {
    const word = `ExpAlpha${i}`;
    wordsA.push(word);
    dictA[word] = `甲${i}`;
  }
  for (let i = 0; i < rightSize; i++) {
    const word = `ExpBeta${i}`;
    wordsB.push(word);
    dictB[word] = `乙${i}`;
  }

  const config: ProjectConfigV2 = {
    schemaVersion: 2,
    defaultTarget: real.config.defaultTarget,
    targets: real.config.targets,
    generators: [
      ...real.config.generators,
      { group: 'bench_exp_a', completed: false, dict: dictA },
      { group: 'bench_exp_b', completed: false, dict: dictB },
      {
        group: 'bench_exp_rule',
        namespace: 'S:oredict.benchExp',
        completed: true,
        rules: [{ s: '{0} {1} ExplodeItem', t: '{0}{1}爆炸件', subs: ['bench_exp_a', 'bench_exp_b'] }],
      },
    ],
  };

  const extraSource: LangEntry[] = [];
  const extraGolden: LangEntry[] = [];
  const picked = new Set<string>();
  let index = 0;
  while (extraSource.length < hits) {
    const a = Math.floor(rng() * leftSize);
    const b = Math.floor(rng() * rightSize);
    const pairKey = `${a}:${b}`;
    if (picked.has(pairKey)) continue;
    picked.add(pairKey);
    const key = `S:oredict.benchExpItem${index}`;
    extraSource.push({
      key,
      value: `${wordsA[a]!} ${wordsB[b]!} ExplodeItem`,
      line: real.source.entries.length + index + 1,
    });
    extraGolden.push({
      key,
      value: `甲${a}乙${b}爆炸件`,
      line: (real.golden?.entries.length ?? 0) + index + 1,
    });
    index++;
  }

  const sourceEntries = [...real.source.entries, ...extraSource];
  const goldenEntries = [...(real.golden?.entries ?? []), ...extraGolden];
  const toDoc = (entries: LangEntry[]): LangDocument => ({
    entries,
    map: new Map(entries.map((e) => [e.key, e.value])),
    duplicates: [],
    lineEnding: 'lf',
    issues: [],
  });

  const inputSha256 = sha256Text([
    String(EXPLODE_SEED),
    real.descriptor.inputSha256,
    `${leftSize}x${rightSize}:${hits}`,
    ...extraSource.map((e) => `${e.key}=${e.value}`),
  ]);

  return {
    descriptor: {
      id: 'explode',
      description: `高扇出组合爆炸语料（真实基线 + ${leftSize}×${rightSize}=${(leftSize * rightSize).toLocaleString()} 对 / ${hits} 命中）`,
      seed: EXPLODE_SEED,
      inputSha256,
      sourceKeys: sourceEntries.length,
      extraMeta: {
        syntheticPairs: leftSize * rightSize,
        syntheticHits: hits,
      },
    },
    configText: JSON.stringify(config),
    config,
    sourceText: '',
    source: toDoc(sourceEntries),
    fallbackText: real.fallbackText,
    fallback: real.fallback,
    golden: toDoc(goldenEntries),
    goldenUnknown: real.goldenUnknown,
  };
}

/** 加载仓库知识库（纯数据）。 */
export function loadRepoKnowledgeBase(repoRoot = findRepoRoot()): { kb: KnowledgeBase; sha256: string } {
  const kbDir = join(repoRoot, 'knowledge');
  const materials = readFileSync(join(kbDir, 'materials.jsonl'), 'utf8');
  const glossary = readFileSync(join(kbDir, 'glossary.jsonl'), 'utf8');
  const entities = readFileSync(join(kbDir, 'entities.jsonl'), 'utf8');
  const derivations = readFileSync(join(kbDir, 'material-derivations.json'), 'utf8');
  const glossaryDerivations = readFileSync(join(kbDir, 'glossary-derivations.json'), 'utf8');
  const mojangEras = readFileSync(join(kbDir, 'mojang-eras.json'), 'utf8');

  const parsed = parseKnowledgeBase({ materials, glossary, entities, derivations, glossaryDerivations, mojangEras });
  if (!parsed.knowledgeBase) {
    throw new Error(`知识库解析失败：${JSON.stringify(parsed.issues)}`);
  }
  const sha256 = sha256Text([materials, glossary, entities, derivations, glossaryDerivations, mojangEras]);
  return { kb: parsed.knowledgeBase, sha256 };
}

/** 加载 Track A GT6 1.7.10 知识库生成语料（GT6 6.17.07 125,704 键 + overlay + 3 附属层）。 */
export function loadGt6KbScenario(repoRoot = findRepoRoot()): Gt6KbScenarioDataset {
  const { kb, sha256: kbHash } = loadRepoKnowledgeBase(repoRoot);
  const sourceText = readFileSync(join(repoRoot, 'corpus/gt6-1.7.10/en/GregTech.lang'), 'utf8');
  const overlayText = readFileSync(join(repoRoot, 'corpus/gt6-1.7.10/overlay.lang'), 'utf8');
  const source = parseLegacyLang(sourceText);
  const overlayMap = parseLegacyLang(overlayText).map;

  const addonsDir = join(repoRoot, 'corpus/gt6-1.7.10/addons');
  const manifest = JSON.parse(readFileSync(join(addonsDir, 'manifest.json'), 'utf8')) as {
    addons: Array<{ id: string; file: string; eraNormalize?: boolean }>;
  };
  const addonHashes: string[] = [];
  const addons: Gt6AddonLayer[] = manifest.addons.map((meta) => {
    const text = readFileSync(join(addonsDir, meta.file), 'utf8');
    addonHashes.push(text);
    return {
      name: meta.id,
      entries: parseLegacyLang(text).map,
      eraNormalize: meta.eraNormalize ?? true,
    };
  });

  const inputSha256 = sha256Text([kbHash, sourceText, overlayText, ...addonHashes]);
  return {
    descriptor: {
      id: 'gt6-kb',
      description: 'GT6 6.17.07 知识库 5 阶段声明式生成语料（125,704 核心键 + 3,568 overlay + 6,944 附属键）',
      inputSha256,
      sourceKeys: source.entries.length,
      extraMeta: {
        materials: kb.materials.length,
        glossary: kb.glossary.length,
        entities: kb.entities?.length ?? 0,
        overlayKeys: overlayMap.size,
        addonCount: addons.length,
      },
    },
    kb,
    source,
    overlayMap,
    addons,
  };
}

/**
 * 构建确定性 GT6CE `NameExpr` AST 批量求值基准（20,000 个跨前缀/语义域/词槽/宿岩/覆写表达式）。
 * 优先加载兄弟仓 `GregTech6CE` 的真实 `{en_us,zh_cn,ja_jp}.json`；若缺失则自包含构建确定性三语字典，确保 CI 离线可复现。
 */
export function buildGt6ceTemplateScenario(
  repoRoot = findRepoRoot(),
  expressionCount = 20_000,
  options: { forceOffline?: boolean } = {},
): Gt6ceTemplateScenarioDataset {
  const { kb, sha256: kbHash } = loadRepoKnowledgeBase(repoRoot);
  const siblingLangDir = resolve(repoRoot, '../GregTech6CE/core/src/main/resources/assets/gt6ce/lang');
  const hasSibling =
    !options.forceOffline &&
    existsSync(join(siblingLangDir, 'en_us.json')) &&
    existsSync(join(siblingLangDir, 'zh_cn.json')) &&
    existsSync(join(siblingLangDir, 'ja_jp.json'));

  let locales: Record<'en_us' | 'zh_cn' | 'ja_jp', Record<string, string>>;
  if (hasSibling) {
    locales = {
      en_us: JSON.parse(readFileSync(join(siblingLangDir, 'en_us.json'), 'utf8')) as Record<string, string>,
      zh_cn: JSON.parse(readFileSync(join(siblingLangDir, 'zh_cn.json'), 'utf8')) as Record<string, string>,
      ja_jp: JSON.parse(readFileSync(join(siblingLangDir, 'ja_jp.json'), 'utf8')) as Record<string, string>,
    };
  } else {
    const enUs: Record<string, string> = {
      'item.gt6ce.dust': '%s Dust',
      'item.gt6ce.dust.wood': '%s Pulp',
      'item.gt6ce.ingot': '%s Ingot',
      'item.gt6ce.plate': '%s Plate',
      'item.gt6ce.plate.polymer': '%s Sheet',
      'item.gt6ce.stick': '%s Rod',
      'item.gt6ce.stick.wood': '%s Stick',
      'item.gt6ce.crushed': 'Crushed %s Ore',
      'item.gt6ce.rock_gt': '%s bearing Rock',
      'item.gt6ce.rock_gt.stone': '%s Rock',
      'item.gt6ce.ore_raw': 'Raw %s Ore',
      'item.gt6ce.gear_gt': '%s Gear',
      'item.gt6ce.wire_fine': 'Fine %s Wire',
      'block.gt6ce.ore': '%s Ore',
      'block.gt6ce.ore.native': 'Native %s Ore',
      'block.gt6ce.ore_small': 'Small %s Ore',
      'block.gt6ce.ore_small.native': 'Small Native %s Ore',
      'block.gt6ce.ore_hosted': '%1$s %2$s',
      'block.gt6ce.ore_unidentified': 'Unidentified Ore',
      'block.minecraft.gravel': 'Gravel',
      'oredict.platePaper': 'Cardboard',
    };
    const zhCn: Record<string, string> = {
      'item.gt6ce.dust': '%s粉',
      'item.gt6ce.dust.wood': '%s锯末',
      'item.gt6ce.ingot': '%s锭',
      'item.gt6ce.plate': '%s板',
      'item.gt6ce.plate.polymer': '%s片',
      'item.gt6ce.stick': '%s杆',
      'item.gt6ce.stick.wood': '%s棍',
      'item.gt6ce.crushed': '粉碎%s矿石',
      'item.gt6ce.rock_gt': '含%s岩石',
      'item.gt6ce.rock_gt.stone': '%s岩石',
      'item.gt6ce.ore_raw': '粗%s矿',
      'item.gt6ce.gear_gt': '%s齿轮',
      'item.gt6ce.wire_fine': '细%s导线',
      'block.gt6ce.ore': '%s矿石',
      'block.gt6ce.ore.native': '原生%s矿石',
      'block.gt6ce.ore_small': '小型%s矿石',
      'block.gt6ce.ore_small.native': '小型原生%s矿石',
      'block.gt6ce.ore_hosted': '%1$s%2$s',
      'block.gt6ce.ore_unidentified': '未知矿石',
      'block.minecraft.gravel': '沙砾',
      'oredict.platePaper': '纸板',
    };
    const jaJp: Record<string, string> = {
      'item.gt6ce.dust': '%sの粉',
      'item.gt6ce.dust.wood': '%sのパルプ',
      'item.gt6ce.ingot': '%sインゴット',
      'item.gt6ce.plate': '%s板',
      'item.gt6ce.plate.polymer': '%sシート',
      'item.gt6ce.stick': '%s棒',
      'item.gt6ce.stick.wood': '%s棒',
      'item.gt6ce.crushed': '粉砕された%s鉱石',
      'item.gt6ce.rock_gt': '%sを含む岩',
      'item.gt6ce.rock_gt.stone': '%sの岩',
      'item.gt6ce.ore_raw': '%sの原石',
      'item.gt6ce.gear_gt': '%sの歯車',
      'item.gt6ce.wire_fine': '細い%sワイヤー',
      'block.gt6ce.ore': '%s鉱石',
      'block.gt6ce.ore.native': '自然%s鉱石',
      'block.gt6ce.ore_small': '小型%s鉱石',
      'block.gt6ce.ore_small.native': '小型自然%s鉱石',
      'block.gt6ce.ore_hosted': '%1$sの%2$s',
      'block.gt6ce.ore_unidentified': '未確認鉱石',
      'block.minecraft.gravel': '砂利',
      'oredict.platePaper': '厚紙',
    };
    for (const mat of kb.materials) {
      const desc = descriptorFromMaterialRecord(mat);
      enUs[`material.gt6ce.${desc.id}`] = mat.en.canonical;
      zhCn[`material.gt6ce.${desc.id}`] = mat.zh.canonical;
      jaJp[`material.gt6ce.${desc.id}`] = mat.locales?.ja_jp?.canonical ?? mat.en.canonical;
    }
    locales = { en_us: enUs, zh_cn: zhCn, ja_jp: jaJp };
  }

  const descriptors: Gt6ceMaterialDescriptor[] = kb.materials.map((mat) => descriptorFromMaterialRecord(mat));
  const prefixes = ['dust', 'ingot', 'plate', 'stick', 'crushed', 'rockGt', 'ore', 'oreRaw', 'gearGt', 'wireFine'];
  const hosts = ['deepslate', 'netherrack', 'andesite', 'granite', 'gravel', 'sand'];
  const rng = mulberry32(GT6CE_TEMPLATE_SEED);
  const expressions: Array<{ key: string; expr: NameExpr }> = [];

  for (let i = 0; i < expressionCount; i++) {
    const desc = descriptors[Math.floor(rng() * descriptors.length)]!;
    if (i % 5 === 0) {
      const host = hosts[Math.floor(rng() * hosts.length)]!;
      const expr = buildHostedOreNameExpr(desc, i % 10 === 0, host);
      if (expr) {
        expressions.push({ key: `hosted.${host}.${desc.id}.${i}`, expr });
        continue;
      }
    }
    const prefix = prefixes[Math.floor(rng() * prefixes.length)]!;
    const expr = buildMaterialNameExpr(prefix, desc);
    if (expr) {
      expressions.push({ key: `oredict.${prefix}${desc.sourceName ?? desc.id}`, expr });
    }
  }

  const inputSha256 = sha256Text([
    String(GT6CE_TEMPLATE_SEED),
    kbHash,
    String(expressions.length),
    String(Object.keys(locales.en_us).length),
    String(hasSibling),
  ]);

  return {
    descriptor: {
      id: 'gt6ce-template',
      description: `GT6CE NameExpr AST 批量求值基准（${expressions.length.toLocaleString()} 个三语表达式，覆盖域特化/词槽/宿岩/覆写）`,
      seed: GT6CE_TEMPLATE_SEED,
      inputSha256,
      sourceKeys: expressions.length,
      extraMeta: {
        usedSiblingGt6ceLangs: hasSibling,
        enKeys: Object.keys(locales.en_us).length,
        zhKeys: Object.keys(locales.zh_cn).length,
        jaKeys: Object.keys(locales.ja_jp).length,
      },
    },
    kb,
    locales,
    expressions,
    usedSiblingGt6ceLangs: hasSibling,
  };
}
