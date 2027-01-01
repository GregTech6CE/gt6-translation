import { createBundledSampleDataset } from '../samples/bundledSample';

export type MirrorPreset = 'github-raw' | 'jsdelivr';

export type CustomAssetRole =
  | 'gt6ce.en_us'
  | 'gt6ce.zh_cn'
  | 'gt6ce.ja_jp'
  | 'kb.materials'
  | 'kb.glossary'
  | 'kb.entities'
  | 'kb.materialDerivations'
  | 'kb.glossaryDerivations'
  | 'kb.mojangEras'
  | 'gt6.enLang'
  | 'gt6.overlayLang'
  | 'gt6.legacyConfig'
  | 'gt6.fallbackLang'
  | 'gt6.addon';

export interface DataSourcePayload {
  gt6ceLangs?: Record<string, string | ArrayBuffer>;
  kb?: {
    materialsJsonl?: string | ArrayBuffer;
    glossaryJsonl?: string | ArrayBuffer;
    entitiesJsonl?: string | ArrayBuffer;
    materialDerivationsJson?: string | ArrayBuffer;
    glossaryDerivationsJson?: string | ArrayBuffer;
    mojangErasJson?: string | ArrayBuffer;
  };
  gt6Corpus?: {
    enLang?: string | ArrayBuffer;
    overlayLang?: string | ArrayBuffer;
    addons?: Record<string, string | ArrayBuffer>;
    addonManifestJson?: string | ArrayBuffer;
    legacyConfigJsonc?: string | ArrayBuffer;
    fallbackLang?: string | ArrayBuffer;
  };
  sourceMeta: {
    label: string;
    kind: 'sample' | 'github-raw' | 'custom-url' | 'local-file';
    ref?: string;
    loadedAt: string;
  };
}

export interface GithubFetchOptions {
  mirror?: MirrorPreset;
  gt6ceRepo?: string;
  gt6ceRef?: string;
  kbRepo?: string;
  kbRef?: string;
  includeGt6ce?: boolean;
  gt6ceLocales?: readonly string[];
  includeKb?: boolean;
  includeGt6Corpus?: boolean;
  includeLegacyConfig?: boolean;
  includeAddons?: boolean;
  onProgress?: (item: string) => void;
  fetchImpl?: typeof fetch;
  cache?: Map<string, ArrayBuffer>;
}

const DEFAULT_GT6CE_REPO = 'GregTech6CE/GregTech6';
const DEFAULT_KB_REPO = 'GregTech6CE/gt6-translation';
const DEFAULT_GT6CE_LOCALES = ['en_us', 'zh_cn', 'ja_jp'] as const;

export function buildRawUrl(repo: string, ref: string, filePath: string, mirror: MirrorPreset = 'github-raw'): string {
  const cleanRepo = repo.replace(/^\/+|\/+$/g, '');
  const cleanRef = ref.trim() || 'master';
  const cleanPath = filePath.replace(/^\/+/, '');
  if (mirror === 'jsdelivr') {
    return `https://cdn.jsdelivr.net/gh/${cleanRepo}@${encodeURIComponent(cleanRef)}/${cleanPath}`;
  }
  return `https://raw.githubusercontent.com/${cleanRepo}/${encodeURIComponent(cleanRef)}/${cleanPath}`;
}

async function fetchBufferWithCache(
  url: string,
  fetchImpl: typeof fetch,
  cache?: Map<string, ArrayBuffer>,
): Promise<ArrayBuffer> {
  const hit = cache?.get(url);
  if (hit) {
    return hit.slice(0);
  }
  const response = await fetchImpl(url, { mode: 'cors' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} (${response.statusText || 'Fetch error'}): ${url}`);
  }
  const buffer = await response.arrayBuffer();
  cache?.set(url, buffer.slice(0));
  return buffer;
}

/** Collect all ArrayBuffer leaves in a payload so postMessage can transfer them zero-copy. */
export function collectTransferables(payload: DataSourcePayload): Transferable[] {
  const list: Transferable[] = [];
  const push = (value: string | ArrayBuffer | undefined) => {
    if (value instanceof ArrayBuffer) list.push(value);
  };
  if (payload.gt6ceLangs) {
    for (const value of Object.values(payload.gt6ceLangs)) push(value);
  }
  if (payload.kb) {
    push(payload.kb.materialsJsonl);
    push(payload.kb.glossaryJsonl);
    push(payload.kb.entitiesJsonl);
    push(payload.kb.materialDerivationsJson);
    push(payload.kb.glossaryDerivationsJson);
    push(payload.kb.mojangErasJson);
  }
  if (payload.gt6Corpus) {
    push(payload.gt6Corpus.enLang);
    push(payload.gt6Corpus.overlayLang);
    push(payload.gt6Corpus.addonManifestJson);
    push(payload.gt6Corpus.legacyConfigJsonc);
    push(payload.gt6Corpus.fallbackLang);
    if (payload.gt6Corpus.addons) {
      for (const value of Object.values(payload.gt6Corpus.addons)) push(value);
    }
  }
  return list;
}

/** Tier 3: Instant offline bundled showcase payload (< 30 KB). */
export function buildBundledSamplePayload(): DataSourcePayload {
  const sample = createBundledSampleDataset();
  return {
    gt6ceLangs: { ...sample.gt6ceLangs },
    kb: { ...sample.kb },
    gt6Corpus: {
      enLang: sample.gt6Corpus.enLang,
      overlayLang: sample.gt6Corpus.overlayLang,
      addons: { ...sample.gt6Corpus.addons },
      addonManifestJson: sample.gt6Corpus.addonManifestJson,
      legacyConfigJsonc: sample.gt6Corpus.legacyConfigJsonc,
      fallbackLang: sample.gt6Corpus.fallbackLang,
    },
    sourceMeta: {
      label: 'Bundled Sample (< 30 KB)',
      kind: 'sample',
      loadedAt: new Date().toISOString(),
    },
  };
}

/**
 * Tier 1: Fetch live GT6CE lang files and/or KB & GT6 1.7.10 corpus from GitHub Raw or jsDelivr.
 * Supports GT6CE-only standalone mode (includeKb: false) as well as full KB + corpus binding.
 */
export async function fetchGithubRawDataset(options: GithubFetchOptions = {}): Promise<DataSourcePayload> {
  const mirror = options.mirror ?? 'github-raw';
  const gt6ceRepo = options.gt6ceRepo ?? DEFAULT_GT6CE_REPO;
  const gt6ceRef = options.gt6ceRef?.trim() || 'master';
  const kbRepo = options.kbRepo ?? DEFAULT_KB_REPO;
  const kbRef = options.kbRef?.trim() || 'master';
  const includeGt6ce = options.includeGt6ce ?? true;
  const includeKb = options.includeKb ?? false;
  const includeGt6Corpus = options.includeGt6Corpus ?? false;
  const includeLegacyConfig = options.includeLegacyConfig ?? false;
  const includeAddons = options.includeAddons ?? includeGt6Corpus;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const locales = options.gt6ceLocales ?? DEFAULT_GT6CE_LOCALES;

  const payload: DataSourcePayload = {
    sourceMeta: {
      label: '',
      kind: 'github-raw',
      ref: includeGt6ce && includeKb ? `${gt6ceRef} / ${kbRef}` : includeGt6ce ? gt6ceRef : kbRef,
      loadedAt: new Date().toISOString(),
    },
  };

  const parts: string[] = [];

  if (includeGt6ce) {
    const gt6ceLangs: Record<string, ArrayBuffer> = {};
    for (const locale of locales) {
      const rel = `core/src/main/resources/assets/gt6ce/lang/${locale}.json`;
      options.onProgress?.(`GT6CE ${locale}.json`);
      const url = buildRawUrl(gt6ceRepo, gt6ceRef, rel, mirror);
      gt6ceLangs[locale] = await fetchBufferWithCache(url, fetchImpl, options.cache);
    }
    payload.gt6ceLangs = gt6ceLangs;
    parts.push(`GT6CE@${gt6ceRef}`);
  }

  if (includeKb) {
    const kbFiles = [
      ['materialsJsonl', 'knowledge/materials.jsonl'],
      ['glossaryJsonl', 'knowledge/glossary.jsonl'],
      ['entitiesJsonl', 'knowledge/entities.jsonl'],
      ['materialDerivationsJson', 'knowledge/material-derivations.json'],
      ['glossaryDerivationsJson', 'knowledge/glossary-derivations.json'],
      ['mojangErasJson', 'knowledge/mojang-eras.json'],
    ] as const;

    const kb: NonNullable<DataSourcePayload['kb']> = {};
    await Promise.all(
      kbFiles.map(async ([field, rel]) => {
        options.onProgress?.(rel);
        const url = buildRawUrl(kbRepo, kbRef, rel, mirror);
        kb[field] = await fetchBufferWithCache(url, fetchImpl, options.cache);
      }),
    );
    payload.kb = kb;
    parts.push(`KB@${kbRef}`);
  }

  if (includeGt6Corpus || includeLegacyConfig) {
    const gt6Corpus: NonNullable<DataSourcePayload['gt6Corpus']> = {};
    if (includeGt6Corpus) {
      options.onProgress?.('corpus/gt6-1.7.10/en/GregTech.lang');
      gt6Corpus.enLang = await fetchBufferWithCache(
        buildRawUrl(kbRepo, kbRef, 'corpus/gt6-1.7.10/en/GregTech.lang', mirror),
        fetchImpl,
        options.cache,
      );
      options.onProgress?.('corpus/gt6-1.7.10/overlay.lang');
      gt6Corpus.overlayLang = await fetchBufferWithCache(
        buildRawUrl(kbRepo, kbRef, 'corpus/gt6-1.7.10/overlay.lang', mirror),
        fetchImpl,
        options.cache,
      );
      if (includeAddons) {
        options.onProgress?.('corpus/gt6-1.7.10/addons/manifest.json');
        const manifestBuf = await fetchBufferWithCache(
          buildRawUrl(kbRepo, kbRef, 'corpus/gt6-1.7.10/addons/manifest.json', mirror),
          fetchImpl,
          options.cache,
        );
        gt6Corpus.addonManifestJson = manifestBuf;
        const manifestText = new TextDecoder().decode(manifestBuf);
        const manifest = JSON.parse(manifestText) as { addons?: Array<{ id: string; file: string }> };
        const addons: Record<string, ArrayBuffer> = {};
        for (const addon of manifest.addons ?? []) {
          const rel = `corpus/gt6-1.7.10/addons/${addon.file}`;
          options.onProgress?.(rel);
          addons[addon.id] = await fetchBufferWithCache(
            buildRawUrl(kbRepo, kbRef, rel, mirror),
            fetchImpl,
            options.cache,
          );
        }
        gt6Corpus.addons = addons;
      }
      parts.push('GT6-1.7.10');
    }
    if (includeLegacyConfig) {
      options.onProgress?.('packages/node/project.jsonc');
      gt6Corpus.legacyConfigJsonc = await fetchBufferWithCache(
        buildRawUrl(kbRepo, kbRef, 'packages/node/project.jsonc', mirror),
        fetchImpl,
        options.cache,
      );
      parts.push('project.jsonc');
    }
    payload.gt6Corpus = gt6Corpus;
  }

  payload.sourceMeta.label = `${mirror === 'jsdelivr' ? 'jsDelivr' : 'GitHub Raw'} (${parts.join(' + ')})`;
  return payload;
}

/** Tier 2a: Fetch a single custom raw URL and assign it to a dataset slot. */
export async function fetchCustomRawAsset(
  url: string,
  role: CustomAssetRole,
  options: { addonName?: string; fetchImpl?: typeof fetch; cache?: Map<string, ArrayBuffer> } = {},
): Promise<DataSourcePayload> {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('Custom URL must start with http:// or https://');
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const buffer = await fetchBufferWithCache(trimmed, fetchImpl, options.cache);
  return assignBufferToPayload(buffer, role, {
    label: `Custom URL (${role})`,
    kind: 'custom-url',
    ref: trimmed,
    addonName: options.addonName,
  });
}

/** Detect dataset asset role from a dropped local filename. */
export function detectLocalAssetRole(fileName: string): { role: CustomAssetRole; addonName?: string } | null {
  const lower = fileName.trim().toLowerCase();
  if (lower === 'en_us.json') return { role: 'gt6ce.en_us' };
  if (lower === 'zh_cn.json') return { role: 'gt6ce.zh_cn' };
  if (lower === 'ja_jp.json') return { role: 'gt6ce.ja_jp' };
  if (lower === 'materials.jsonl') return { role: 'kb.materials' };
  if (lower === 'glossary.jsonl') return { role: 'kb.glossary' };
  if (lower === 'entities.jsonl') return { role: 'kb.entities' };
  if (lower === 'material-derivations.json') return { role: 'kb.materialDerivations' };
  if (lower === 'glossary-derivations.json') return { role: 'kb.glossaryDerivations' };
  if (lower === 'mojang-eras.json') return { role: 'kb.mojangEras' };
  if (lower === 'overlay.lang') return { role: 'gt6.overlayLang' };
  if (lower.includes('fallback') && lower.endsWith('.lang')) return { role: 'gt6.fallbackLang' };
  if (lower === 'gregtech.lang') return { role: 'gt6.enLang' };
  if (lower.endsWith('.jsonc')) return { role: 'gt6.legacyConfig' };
  if (lower.endsWith('.lang')) {
    const stem = lower.replace(/\.lang$/, '');
    return { role: 'gt6.addon', addonName: stem };
  }
  return null;
}

/** Tier 2b: Convert local File objects into a zero-copy Transferable payload (no main-thread parsing). */
export async function buildLocalFilesPayload(
  files: ReadonlyArray<{ name: string; arrayBuffer(): Promise<ArrayBuffer> }>,
): Promise<{ payload: DataSourcePayload; ignored: string[] }> {
  const merged: DataSourcePayload = {
    sourceMeta: {
      label: `Local Files (${files.map((file) => file.name).join(', ')})`,
      kind: 'local-file',
      loadedAt: new Date().toISOString(),
    },
  };
  const ignored: string[] = [];

  for (const file of files) {
    const detected = detectLocalAssetRole(file.name);
    if (!detected) {
      ignored.push(file.name);
      continue;
    }
    const buffer = await file.arrayBuffer();
    mergeRoleBuffer(merged, detected.role, buffer, detected.addonName);
  }

  return { payload: merged, ignored };
}

function assignBufferToPayload(
  buffer: ArrayBuffer,
  role: CustomAssetRole,
  meta: { label: string; kind: 'custom-url' | 'local-file'; ref?: string; addonName?: string },
): DataSourcePayload {
  const payload: DataSourcePayload = {
    sourceMeta: {
      label: meta.label,
      kind: meta.kind,
      ...(meta.ref ? { ref: meta.ref } : {}),
      loadedAt: new Date().toISOString(),
    },
  };
  mergeRoleBuffer(payload, role, buffer, meta.addonName);
  return payload;
}

function mergeRoleBuffer(
  target: DataSourcePayload,
  role: CustomAssetRole,
  buffer: ArrayBuffer,
  addonName?: string,
): void {
  switch (role) {
    case 'gt6ce.en_us':
      target.gt6ceLangs = { ...target.gt6ceLangs, en_us: buffer };
      break;
    case 'gt6ce.zh_cn':
      target.gt6ceLangs = { ...target.gt6ceLangs, zh_cn: buffer };
      break;
    case 'gt6ce.ja_jp':
      target.gt6ceLangs = { ...target.gt6ceLangs, ja_jp: buffer };
      break;
    case 'kb.materials':
      target.kb = { ...target.kb, materialsJsonl: buffer };
      break;
    case 'kb.glossary':
      target.kb = { ...target.kb, glossaryJsonl: buffer };
      break;
    case 'kb.entities':
      target.kb = { ...target.kb, entitiesJsonl: buffer };
      break;
    case 'kb.materialDerivations':
      target.kb = { ...target.kb, materialDerivationsJson: buffer };
      break;
    case 'kb.glossaryDerivations':
      target.kb = { ...target.kb, glossaryDerivationsJson: buffer };
      break;
    case 'kb.mojangEras':
      target.kb = { ...target.kb, mojangErasJson: buffer };
      break;
    case 'gt6.enLang':
      target.gt6Corpus = { ...target.gt6Corpus, enLang: buffer };
      break;
    case 'gt6.overlayLang':
      target.gt6Corpus = { ...target.gt6Corpus, overlayLang: buffer };
      break;
    case 'gt6.legacyConfig':
      target.gt6Corpus = { ...target.gt6Corpus, legacyConfigJsonc: buffer };
      break;
    case 'gt6.fallbackLang':
      target.gt6Corpus = { ...target.gt6Corpus, fallbackLang: buffer };
      break;
    case 'gt6.addon':
      target.gt6Corpus = {
        ...target.gt6Corpus,
        addons: {
          ...target.gt6Corpus?.addons,
          [addonName?.trim() || 'custom-addon']: buffer,
        },
      };
      break;
  }
}
