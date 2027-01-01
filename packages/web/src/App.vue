<script setup lang="ts">
  import type { EraProfileId } from '@gt6tg/core';
  import type { ReplTargetId } from '@gt6tg/runtime';
  import { computed, ref } from 'vue';
  import DualTrackLabView from './components/DualTrackLabView.vue';
  import EntryExplorerView from './components/EntryExplorerView.vue';
  import EraAliasesView from './components/EraAliasesView.vue';
  import KbBrowserView from './components/KbBrowserView.vue';
  import SourceDrawer, { type SourceDrawerSummary } from './components/SourceDrawer.vue';
  import { useRepl } from './composables/useRepl';
  import type { DataSourcePayload } from './data/sources';
  import { useI18n, type TargetLocale, type UiLocale } from './i18n';

  const { state, loadPayload, reloadSample, cancel } = useRepl();
  const { uiLocale, messages, setUiLocale } = useI18n();

  type TabId = 'explorer' | 'lab' | 'era-aliases' | 'kb';
  const activeTab = ref<TabId>('explorer');
  const showSourceDrawer = ref(false);

  const uiLocaleOptions: Array<{ label: string; value: UiLocale }> = [
    { label: '简体中文', value: 'zh-CN' },
    { label: 'English', value: 'en-US' },
    { label: '日本語', value: 'ja-JP' },
  ];

  const targetLocaleOptions: Array<{ label: string; value: TargetLocale }> = [
    { label: 'zh_cn (简体中文)', value: 'zh_cn' },
    { label: 'ja_jp (日本語)', value: 'ja_jp' },
    { label: 'zh_tw (繁體中文)', value: 'zh_tw' },
    { label: 'en_us (English)', value: 'en_us' },
  ];

  const eraOptions: Array<{ label: string; value: EraProfileId }> = [
    { label: 'mc-1.7.10', value: 'mc-1.7.10' },
    { label: 'mc-1.12.2', value: 'mc-1.12.2' },
    { label: 'mc-1.20.1+', value: 'mc-1.20.1+' },
  ];

  const tabs = computed<Array<{ id: TabId; label: string }>>(() => [
    { id: 'explorer', label: messages.value.tabs.explorer },
    { id: 'lab', label: messages.value.tabs.lab },
    { id: 'era-aliases', label: messages.value.tabs.eraAliases },
    { id: 'kb', label: messages.value.tabs.kb },
  ]);

  const statusLabel = computed(() => {
    if (state.status === 'ready') return messages.value.app.workerReady;
    if (state.status === 'connecting') return messages.value.app.workerConnecting;
    return messages.value.app.workerError;
  });

  const statusBadgeClass = computed(() => {
    if (state.status === 'ready') return 'badge badge-success';
    if (state.status === 'connecting') return 'badge badge-warning';
    return 'badge badge-error';
  });

  const drawerSummary = computed<SourceDrawerSummary | null>(() => {
    const s = state.summary;
    if (!s) return null;
    const gt6ceKeyCount = Object.values(s.gt6ce.keyCounts)[0] ?? 0;
    return {
      sourceLabel: s.sourceMeta.label,
      sourceKind: s.sourceMeta.kind,
      hasKb: s.kb.loaded,
      parseMs: s.timings.totalMs,
      gt6ceLocales: s.gt6ce.locales,
      gt6ceKeyCount,
      gt6KeyCount: s.gt6Legacy.sourceKeys,
      kbCounts: {
        materials: s.kb.materials,
        glossary: s.kb.glossary,
        entities: s.kb.entities,
      },
      hasLegacyConfig: s.gt6Legacy.hasLegacyConfig,
    };
  });

  function onTargetChange(next: ReplTargetId): void {
    state.target = next;
  }

  function onUiLocaleChange(event: Event): void {
    setUiLocale((event.target as HTMLSelectElement).value as UiLocale);
  }

  function toggleAddon(addonId: string, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const next = new Set(state.enabledAddons);
    if (checked) next.add(addonId);
    else next.delete(addonId);
    state.enabledAddons = [...next];
  }

  function onLoadPayload(payload: DataSourcePayload, merge: boolean): void {
    void loadPayload(payload, merge).catch(() => undefined);
  }
</script>

<template>
  <div class="app-shell">
    <header class="app-header">
      <div>
        <div class="brand-row">
          <span class="app-title">{{ messages.app.title }}</span>
          <span class="badge badge-info">{{ messages.app.readOnlyBadge }}</span>
        </div>
        <div class="app-subtitle">{{ messages.app.subtitle }}</div>
      </div>

      <div class="header-actions">
        <span :class="statusBadgeClass">{{ statusLabel }}</span>
        <span v-if="state.summary" class="badge" :class="state.summary.kb.loaded ? 'badge-success' : 'badge-warning'">
          {{ state.summary.kb.loaded ? messages.sources.kbBoundBadge : messages.sources.kbUnboundBadge }}
        </span>
        <select
          class="select-input"
          :aria-label="messages.app.uiLangLabel"
          :value="uiLocale"
          @change="onUiLocaleChange"
        >
          <option v-for="opt in uiLocaleOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
        <button type="button" class="btn btn-primary" @click="showSourceDrawer = true">
          {{ messages.controls.openSourceDrawer }}
        </button>
        <button type="button" class="btn" :disabled="state.busy > 0" @click="reloadSample">
          {{ messages.app.reload }}
        </button>
        <button v-if="state.busy > 0" type="button" class="btn btn-danger" @click="cancel">
          {{ messages.app.cancel }}
        </button>
      </div>
    </header>

    <!-- Global Read-Only Control Bar -->
    <div class="control-bar">
      <div class="control-group">
        <span class="control-label">{{ messages.controls.targetLabel }}</span>
        <div class="seg-group" role="group" :aria-label="messages.controls.targetLabel">
          <button
            type="button"
            class="seg-btn"
            :aria-pressed="state.target === 'gt6ce'"
            :disabled="!state.summary?.gt6ce.loaded"
            @click="onTargetChange('gt6ce')"
          >
            {{ messages.controls.targetGt6ce }}
          </button>
          <button
            type="button"
            class="seg-btn"
            :aria-pressed="state.target === 'gt6-legacy'"
            :disabled="!state.summary?.gt6Legacy.loaded"
            @click="onTargetChange('gt6-legacy')"
          >
            {{ messages.controls.targetGt6Legacy }}
          </button>
        </div>
      </div>

      <div class="control-group">
        <label class="control-label" for="ctrl-locale">{{ messages.controls.localeLabel }}</label>
        <select id="ctrl-locale" v-model="state.locale" class="select-input">
          <option v-for="opt in targetLocaleOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </div>

      <div class="control-group">
        <label class="control-label" for="ctrl-era">{{ messages.controls.eraLabel }}</label>
        <select id="ctrl-era" v-model="state.era" class="select-input">
          <option v-for="opt in eraOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </div>

      <div
        v-if="state.target === 'gt6-legacy' && state.summary && state.summary.gt6Legacy.addons.length > 0"
        class="control-group"
      >
        <span class="control-label">{{ messages.controls.addonsLabel }}</span>
        <div class="row-wrap">
          <label v-for="addon in state.summary.gt6Legacy.addons" :key="addon.id" class="check-pill">
            <input
              type="checkbox"
              :checked="state.enabledAddons.includes(addon.id)"
              @change="toggleAddon(addon.id, $event)"
            />
            <span>{{ addon.id }}</span>
          </label>
        </div>
      </div>

      <span v-if="state.summary" class="muted" style="margin-left: auto">
        {{ messages.controls.dataSourceLabel }}: {{ state.summary.sourceMeta.label }}
      </span>
    </div>

    <main class="app-content">
      <div v-if="state.error" class="alert alert-error global-error">
        <span>{{ state.error }}</span>
        <button type="button" class="btn" @click="state.error = ''">×</button>
      </div>

      <div class="tab-bar" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          role="tab"
          class="tab-btn"
          :aria-selected="activeTab === tab.id"
          @click="activeTab = tab.id"
        >
          {{ tab.label }}
        </button>
      </div>

      <EntryExplorerView v-if="activeTab === 'explorer'" />
      <DualTrackLabView v-else-if="activeTab === 'lab'" />
      <EraAliasesView v-else-if="activeTab === 'era-aliases'" />
      <KbBrowserView v-else />
    </main>

    <SourceDrawer
      v-model:show="showSourceDrawer"
      :summary="drawerSummary"
      :busy="state.busy > 0"
      @load-payload="onLoadPayload"
    />
  </div>
</template>
