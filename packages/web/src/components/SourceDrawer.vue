<script setup lang="ts">
  import { computed, ref } from 'vue';
  import {
    buildBundledSamplePayload,
    buildLocalFilesPayload,
    fetchCustomRawAsset,
    fetchGithubRawDataset,
    type CustomAssetRole,
    type DataSourcePayload,
    type MirrorPreset,
  } from '../data/sources';
  import { useI18n } from '../i18n';

  export interface SourceDrawerSummary {
    sourceLabel: string;
    sourceKind: 'sample' | 'github-raw' | 'custom-url' | 'local-file';
    hasKb: boolean;
    parseMs: number;
    gt6ceLocales: string[];
    gt6ceKeyCount: number;
    gt6KeyCount: number;
    kbCounts: { materials: number; glossary: number; entities: number };
    hasLegacyConfig: boolean;
  }

  const props = defineProps<{
    show: boolean;
    summary: SourceDrawerSummary | null;
    busy: boolean;
  }>();

  const emit = defineEmits<{
    (e: 'update:show', value: boolean): void;
    (e: 'load-payload', payload: DataSourcePayload, merge: boolean): void;
  }>();

  const { messages, formatTemplate } = useI18n();
  const notice = ref<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  const mirror = ref<MirrorPreset>('github-raw');
  const gt6ceRef = ref('master');
  const kbRef = ref('master');
  const includeKb = ref(true);
  const includeGt6Corpus = ref(false);
  const includeLegacyConfig = ref(false);

  const customUrl = ref('');
  const customRole = ref<CustomAssetRole>('gt6ce.en_us');
  const customAddonName = ref('');
  const fetching = ref(false);
  const fetchStatus = ref('');
  const dragActive = ref(false);
  const fetchCache = new Map<string, ArrayBuffer>();

  const roleOptions: Array<{ label: string; value: CustomAssetRole }> = [
    { label: 'GT6CE en_us.json', value: 'gt6ce.en_us' },
    { label: 'GT6CE zh_cn.json', value: 'gt6ce.zh_cn' },
    { label: 'GT6CE ja_jp.json', value: 'gt6ce.ja_jp' },
    { label: 'KB materials.jsonl', value: 'kb.materials' },
    { label: 'KB glossary.jsonl', value: 'kb.glossary' },
    { label: 'KB entities.jsonl', value: 'kb.entities' },
    { label: 'KB material-derivations.json', value: 'kb.materialDerivations' },
    { label: 'KB glossary-derivations.json', value: 'kb.glossaryDerivations' },
    { label: 'KB mojang-eras.json', value: 'kb.mojangEras' },
    { label: 'GT6 1.7.10 en GregTech.lang', value: 'gt6.enLang' },
    { label: 'GT6 1.7.10 overlay.lang', value: 'gt6.overlayLang' },
    { label: 'Legacy project.jsonc', value: 'gt6.legacyConfig' },
    { label: 'Legacy fallback.lang', value: 'gt6.fallbackLang' },
    { label: 'GT6 Addon .lang', value: 'gt6.addon' },
  ];

  const kindLabel = computed(() => {
    const kind = props.summary?.sourceKind;
    if (kind === 'github-raw') return messages.value.sources.kindGithubRaw;
    if (kind === 'custom-url') return messages.value.sources.kindCustomUrl;
    if (kind === 'local-file') return messages.value.sources.kindLocalFile;
    return messages.value.sources.kindSample;
  });

  function close(): void {
    emit('update:show', false);
  }

  function loadSample(): void {
    emit('load-payload', buildBundledSamplePayload(), false);
    notice.value = {
      type: 'success',
      text: formatTemplate(messages.value.sources.fetchSuccess, { label: messages.value.sources.kindSample }),
    };
  }

  async function runGithubFetch(mode: 'gt6ce-only' | 'selected' | 'kb-only'): Promise<void> {
    fetching.value = true;
    fetchStatus.value = '';
    notice.value = null;
    try {
      const payload = await fetchGithubRawDataset({
        mirror: mirror.value,
        gt6ceRef: gt6ceRef.value,
        kbRef: kbRef.value,
        includeGt6ce: mode !== 'kb-only',
        includeKb: mode === 'kb-only' ? true : mode === 'selected' ? includeKb.value : false,
        includeGt6Corpus: mode === 'selected' ? includeGt6Corpus.value : false,
        includeLegacyConfig: mode === 'selected' ? includeLegacyConfig.value : false,
        cache: fetchCache,
        onProgress: (item) => {
          fetchStatus.value = formatTemplate(messages.value.sources.fetchProgress, { item });
        },
      });
      emit('load-payload', payload, mode === 'kb-only');
      notice.value = {
        type: 'success',
        text: formatTemplate(messages.value.sources.fetchSuccess, { label: payload.sourceMeta.label }),
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      notice.value = {
        type: 'error',
        text: formatTemplate(messages.value.sources.fetchFailed, { error: detail }),
      };
    } finally {
      fetching.value = false;
      fetchStatus.value = '';
    }
  }

  async function runCustomFetch(): Promise<void> {
    if (!customUrl.value.trim()) return;
    fetching.value = true;
    notice.value = null;
    try {
      const payload = await fetchCustomRawAsset(customUrl.value, customRole.value, {
        addonName: customAddonName.value || undefined,
        cache: fetchCache,
      });
      emit('load-payload', payload, true);
      notice.value = {
        type: 'success',
        text: formatTemplate(messages.value.sources.fetchSuccess, { label: payload.sourceMeta.label }),
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      notice.value = {
        type: 'error',
        text: formatTemplate(messages.value.sources.fetchFailed, { error: detail }),
      };
    } finally {
      fetching.value = false;
    }
  }

  async function handleFiles(fileList: FileList | null): Promise<void> {
    if (!fileList || fileList.length === 0) return;
    fetching.value = true;
    notice.value = null;
    try {
      const files = [...fileList];
      const { payload, ignored } = await buildLocalFilesPayload(files);
      emit('load-payload', payload, true);
      notice.value =
        ignored.length > 0
          ? {
              type: 'warning',
              text: `${formatTemplate(messages.value.sources.fetchSuccess, { label: payload.sourceMeta.label })} (ignored: ${ignored.join(', ')})`,
            }
          : {
              type: 'success',
              text: formatTemplate(messages.value.sources.fetchSuccess, { label: payload.sourceMeta.label }),
            };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      notice.value = {
        type: 'error',
        text: formatTemplate(messages.value.sources.fetchFailed, { error: detail }),
      };
    } finally {
      fetching.value = false;
      dragActive.value = false;
    }
  }

  function onFileInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    void handleFiles(input.files);
    input.value = '';
  }

  function onDrop(event: DragEvent): void {
    event.preventDefault();
    dragActive.value = false;
    void handleFiles(event.dataTransfer?.files ?? null);
  }
</script>

<template>
  <div v-if="show" class="drawer-backdrop" @click.self="close">
    <aside role="dialog" aria-modal="true" :aria-label="messages.sources.title" class="drawer-panel">
      <div class="drawer-header">
        <strong>{{ messages.sources.title }}</strong>
        <button type="button" class="btn" aria-label="Close" @click="close">×</button>
      </div>

      <div class="drawer-body">
        <div class="stack">
          <div class="alert alert-info">{{ messages.sources.description }}</div>

          <section v-if="summary" class="card">
            <div class="card-header">
              <span class="card-title">{{ messages.sources.loadedAssetsTitle }}</span>
            </div>
            <div class="row-wrap">
              <span class="badge badge-info">{{ kindLabel }}</span>
              <span class="badge" :class="summary.hasKb ? 'badge-success' : 'badge-warning'">
                {{ summary.hasKb ? messages.sources.kbBoundBadge : messages.sources.kbUnboundBadge }}
              </span>
              <span class="badge">
                GT6CE: {{ summary.gt6ceKeyCount }} ({{ summary.gt6ceLocales.join('/') || '—' }})
              </span>
              <span class="badge">GT6 1.7.10: {{ summary.gt6KeyCount }}</span>
              <span v-if="summary.hasKb" class="badge">
                KB: {{ summary.kbCounts.materials }}M / {{ summary.kbCounts.glossary }}G /
                {{ summary.kbCounts.entities }}E
              </span>
              <span class="badge">{{ messages.sources.parseTimeLabel }}: {{ summary.parseMs.toFixed(1) }} ms</span>
            </div>
            <div class="muted" style="margin-top: 8px">{{ summary.sourceLabel }}</div>
          </section>

          <div v-if="fetchStatus" class="alert alert-warning">{{ fetchStatus }}</div>
          <div v-if="notice" class="alert" :class="`alert-${notice.type}`">
            <span>{{ notice.text }}</span>
            <button type="button" class="btn" @click="notice = null">×</button>
          </div>

          <!-- Tier 1: GitHub Raw -->
          <section class="card">
            <div class="card-header">
              <span class="card-title">{{ messages.sources.tierGithubTitle }}</span>
            </div>
            <p class="muted card-desc">{{ messages.sources.tierGithubDesc }}</p>
            <div class="stack" style="gap: 10px">
              <div class="form-grid-2">
                <div>
                  <div class="field-label">{{ messages.sources.mirrorLabel }}</div>
                  <select v-model="mirror" class="select-input" style="width: 100%">
                    <option value="github-raw">{{ messages.sources.mirrorGithubRaw }}</option>
                    <option value="jsdelivr">{{ messages.sources.mirrorJsdelivr }}</option>
                  </select>
                </div>
                <div>
                  <div class="field-label">{{ messages.sources.gt6ceRefLabel }}</div>
                  <input v-model="gt6ceRef" type="text" class="text-input" style="width: 100%" placeholder="master" />
                </div>
              </div>

              <div>
                <div class="field-label">{{ messages.sources.kbRefLabel }}</div>
                <input v-model="kbRef" type="text" class="text-input" style="width: 100%" placeholder="master" />
              </div>

              <div class="stack" style="gap: 6px">
                <label class="check-pill">
                  <input v-model="includeKb" type="checkbox" />
                  <span>{{ messages.sources.includeKbToggle }}</span>
                </label>
                <label class="check-pill">
                  <input v-model="includeGt6Corpus" type="checkbox" />
                  <span>{{ messages.sources.includeGt6CorpusToggle }}</span>
                </label>
                <label class="check-pill">
                  <input v-model="includeLegacyConfig" type="checkbox" />
                  <span>{{ messages.sources.includeLegacyConfigToggle }}</span>
                </label>
              </div>

              <div class="row-wrap">
                <button
                  type="button"
                  class="btn btn-primary"
                  :disabled="fetching || busy"
                  @click="runGithubFetch('selected')"
                >
                  {{ messages.sources.fetchFullBtn }}
                </button>
                <button type="button" class="btn" :disabled="fetching || busy" @click="runGithubFetch('gt6ce-only')">
                  {{ messages.sources.fetchGt6ceOnlyBtn }}
                </button>
                <button
                  v-if="summary && !summary.hasKb"
                  type="button"
                  class="btn"
                  :disabled="fetching || busy"
                  @click="runGithubFetch('kb-only')"
                >
                  {{ messages.sources.fetchKbOnlyBtn }}
                </button>
              </div>
            </div>
          </section>

          <!-- Tier 2: Custom Raw URL -->
          <section class="card">
            <div class="card-header">
              <span class="card-title">{{ messages.sources.tierCustomTitle }}</span>
            </div>
            <p class="muted card-desc">{{ messages.sources.tierCustomDesc }}</p>
            <div class="stack" style="gap: 8px">
              <input
                v-model="customUrl"
                type="url"
                class="text-input"
                style="width: 100%"
                :placeholder="messages.sources.customUrlPlaceholder"
              />
              <div class="form-grid-2">
                <select v-model="customRole" class="select-input" style="width: 100%">
                  <option v-for="opt in roleOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
                <input
                  v-if="customRole === 'gt6.addon'"
                  v-model="customAddonName"
                  type="text"
                  class="text-input"
                  style="width: 100%"
                  placeholder="addon id (e.g. qwertech)"
                />
                <button
                  v-else
                  type="button"
                  class="btn btn-primary"
                  :disabled="!customUrl.trim() || fetching || busy"
                  @click="runCustomFetch"
                >
                  {{ messages.sources.fetchCustomBtn }}
                </button>
              </div>
              <button
                v-if="customRole === 'gt6.addon'"
                type="button"
                class="btn btn-primary"
                :disabled="!customUrl.trim() || fetching || busy"
                @click="runCustomFetch"
              >
                {{ messages.sources.fetchCustomBtn }}
              </button>
            </div>
          </section>

          <!-- Tier 2: Local File Drop -->
          <section class="card">
            <div class="card-header">
              <span class="card-title">{{ messages.sources.tierLocalTitle }}</span>
            </div>
            <p class="muted card-desc">{{ messages.sources.tierLocalDesc }}</p>
            <div
              class="drop-zone"
              :class="{ active: dragActive }"
              @dragover.prevent="dragActive = true"
              @dragleave.prevent="dragActive = false"
              @drop="onDrop"
            >
              <div class="muted">{{ messages.sources.dropHint }}</div>
              <label class="file-pick-btn">
                <input
                  type="file"
                  multiple
                  accept=".json,.jsonl,.jsonc,.lang,.txt"
                  style="display: none"
                  @change="onFileInput"
                />
                <span>{{ messages.sources.selectFilesBtn }}</span>
              </label>
            </div>
          </section>

          <!-- Tier 3: Bundled Sample -->
          <section class="card">
            <div class="card-header">
              <span class="card-title">{{ messages.sources.tierSampleTitle }}</span>
            </div>
            <p class="muted card-desc">{{ messages.sources.tierSampleDesc }}</p>
            <button type="button" class="btn" :disabled="fetching || busy" @click="loadSample">
              {{ messages.sources.loadSampleBtn }}
            </button>
          </section>
        </div>
      </div>
    </aside>
  </div>
</template>
