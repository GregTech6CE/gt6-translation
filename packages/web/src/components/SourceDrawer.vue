<script setup lang="ts">
  import { NAlert, NButton, NCard, NCheckbox, NDrawer, NDrawerContent, NInput, NSelect, NSpace, NTag } from 'naive-ui';
  import { useMessage } from 'naive-ui';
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
  const message = useMessage();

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

  const mirrorOptions = computed(() => [
    { label: messages.value.sources.mirrorGithubRaw, value: 'github-raw' },
    { label: messages.value.sources.mirrorJsdelivr, value: 'jsdelivr' },
  ]);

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

  function loadSample(): void {
    emit('load-payload', buildBundledSamplePayload(), false);
    message.success(formatTemplate(messages.value.sources.fetchSuccess, { label: messages.value.sources.kindSample }));
  }

  async function runGithubFetch(mode: 'gt6ce-only' | 'selected' | 'kb-only'): Promise<void> {
    fetching.value = true;
    fetchStatus.value = '';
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
      message.success(formatTemplate(messages.value.sources.fetchSuccess, { label: payload.sourceMeta.label }));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      message.error(formatTemplate(messages.value.sources.fetchFailed, { error: detail }));
    } finally {
      fetching.value = false;
      fetchStatus.value = '';
    }
  }

  async function runCustomFetch(): Promise<void> {
    if (!customUrl.value.trim()) return;
    fetching.value = true;
    try {
      const payload = await fetchCustomRawAsset(customUrl.value, customRole.value, {
        addonName: customAddonName.value || undefined,
        cache: fetchCache,
      });
      emit('load-payload', payload, true);
      message.success(formatTemplate(messages.value.sources.fetchSuccess, { label: payload.sourceMeta.label }));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      message.error(formatTemplate(messages.value.sources.fetchFailed, { error: detail }));
    } finally {
      fetching.value = false;
    }
  }

  async function handleFiles(fileList: FileList | null): Promise<void> {
    if (!fileList || fileList.length === 0) return;
    fetching.value = true;
    try {
      const files = [...fileList];
      const { payload, ignored } = await buildLocalFilesPayload(files);
      emit('load-payload', payload, true);
      if (ignored.length > 0) {
        message.warning(`Ignored unrecognized files: ${ignored.join(', ')}`);
      }
      message.success(formatTemplate(messages.value.sources.fetchSuccess, { label: payload.sourceMeta.label }));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      message.error(formatTemplate(messages.value.sources.fetchFailed, { error: detail }));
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
  <n-drawer :show="show" :width="560" placement="right" @update:show="(v) => emit('update:show', v)">
    <n-drawer-content :title="messages.sources.title" closable>
      <n-space vertical :size="14">
        <n-alert type="info" :show-icon="false">
          {{ messages.sources.description }}
        </n-alert>

        <n-card v-if="summary" size="small" :title="messages.sources.loadedAssetsTitle">
          <n-space align="center" :size="8" wrap>
            <n-tag size="small" type="info">{{ kindLabel }}</n-tag>
            <n-tag size="small" :type="summary.hasKb ? 'success' : 'warning'">
              {{ summary.hasKb ? messages.sources.kbBoundBadge : messages.sources.kbUnboundBadge }}
            </n-tag>
            <n-tag size="small">GT6CE: {{ summary.gt6ceKeyCount }} ({{ summary.gt6ceLocales.join('/') || '—' }})</n-tag>
            <n-tag size="small">GT6 1.7.10: {{ summary.gt6KeyCount }}</n-tag>
            <n-tag v-if="summary.hasKb" size="small">
              KB: {{ summary.kbCounts.materials }}M / {{ summary.kbCounts.glossary }}G /
              {{ summary.kbCounts.entities }}E
            </n-tag>
            <n-tag size="small">{{ messages.sources.parseTimeLabel }}: {{ summary.parseMs.toFixed(1) }} ms</n-tag>
          </n-space>
          <div class="muted" style="margin-top: 8px">{{ summary.sourceLabel }}</div>
        </n-card>

        <n-alert v-if="fetchStatus" type="warning" :show-icon="false">{{ fetchStatus }}</n-alert>

        <!-- Tier 1: GitHub Raw -->
        <n-card size="small" :title="messages.sources.tierGithubTitle">
          <p class="muted card-desc">{{ messages.sources.tierGithubDesc }}</p>
          <n-space vertical :size="10">
            <div class="form-grid-2">
              <div>
                <div class="field-label">{{ messages.sources.mirrorLabel }}</div>
                <n-select v-model:value="mirror" :options="mirrorOptions" size="small" />
              </div>
              <div>
                <div class="field-label">{{ messages.sources.gt6ceRefLabel }}</div>
                <n-input v-model:value="gt6ceRef" size="small" placeholder="master" />
              </div>
            </div>
            <div>
              <div class="field-label">{{ messages.sources.kbRefLabel }}</div>
              <n-input v-model:value="kbRef" size="small" placeholder="master" />
            </div>
            <n-space vertical :size="4">
              <n-checkbox v-model:checked="includeKb">{{ messages.sources.includeKbToggle }}</n-checkbox>
              <n-checkbox v-model:checked="includeGt6Corpus">{{ messages.sources.includeGt6CorpusToggle }}</n-checkbox>
              <n-checkbox v-model:checked="includeLegacyConfig">
                {{ messages.sources.includeLegacyConfigToggle }}
              </n-checkbox>
            </n-space>
            <n-space wrap :size="8">
              <n-button size="small" type="primary" :loading="fetching || busy" @click="runGithubFetch('selected')">
                {{ messages.sources.fetchFullBtn }}
              </n-button>
              <n-button size="small" :loading="fetching || busy" @click="runGithubFetch('gt6ce-only')">
                {{ messages.sources.fetchGt6ceOnlyBtn }}
              </n-button>
              <n-button
                v-if="summary && !summary.hasKb"
                size="small"
                type="info"
                :loading="fetching || busy"
                @click="runGithubFetch('kb-only')"
              >
                {{ messages.sources.fetchKbOnlyBtn }}
              </n-button>
            </n-space>
          </n-space>
        </n-card>

        <!-- Tier 2: Custom Raw URL -->
        <n-card size="small" :title="messages.sources.tierCustomTitle">
          <p class="muted card-desc">{{ messages.sources.tierCustomDesc }}</p>
          <n-space vertical :size="8">
            <n-input v-model:value="customUrl" size="small" :placeholder="messages.sources.customUrlPlaceholder" />
            <div class="form-grid-2">
              <n-select v-model:value="customRole" :options="roleOptions" size="small" />
              <n-input
                v-if="customRole === 'gt6.addon'"
                v-model:value="customAddonName"
                size="small"
                placeholder="addon id (e.g. qwertech)"
              />
              <n-button
                v-else
                size="small"
                type="primary"
                :disabled="!customUrl.trim()"
                :loading="fetching || busy"
                @click="runCustomFetch"
              >
                {{ messages.sources.fetchCustomBtn }}
              </n-button>
            </div>
            <n-button
              v-if="customRole === 'gt6.addon'"
              size="small"
              type="primary"
              :disabled="!customUrl.trim()"
              :loading="fetching || busy"
              @click="runCustomFetch"
            >
              {{ messages.sources.fetchCustomBtn }}
            </n-button>
          </n-space>
        </n-card>

        <!-- Tier 2: Local File Drop -->
        <n-card size="small" :title="messages.sources.tierLocalTitle">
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
        </n-card>

        <!-- Tier 3: Bundled Sample -->
        <n-card size="small" :title="messages.sources.tierSampleTitle">
          <p class="muted card-desc">{{ messages.sources.tierSampleDesc }}</p>
          <n-button size="small" :disabled="fetching || busy" @click="loadSample">
            {{ messages.sources.loadSampleBtn }}
          </n-button>
        </n-card>
      </n-space>
    </n-drawer-content>
  </n-drawer>
</template>
