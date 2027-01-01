<script setup lang="ts">
  import type { EraProfileId } from '@gt6tg/core';
  import type { ReplTargetId } from '@gt6tg/runtime';
  import {
    NAlert,
    NButton,
    NCheckbox,
    NCheckboxGroup,
    NConfigProvider,
    NGlobalStyle,
    NLayout,
    NLayoutContent,
    NLayoutHeader,
    NMessageProvider,
    NRadioButton,
    NRadioGroup,
    NSelect,
    NSpace,
    NTabPane,
    NTabs,
    NTag,
  } from 'naive-ui';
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
  const { uiLocale, messages, naiveLocale, naiveDateLocale, setUiLocale } = useI18n();

  const activeTab = ref('explorer');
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

  const statusLabel = computed(() => {
    if (state.status === 'ready') return messages.value.app.workerReady;
    if (state.status === 'connecting') return messages.value.app.workerConnecting;
    return messages.value.app.workerError;
  });

  const statusType = computed<'success' | 'warning' | 'error'>(() => {
    if (state.status === 'ready') return 'success';
    if (state.status === 'connecting') return 'warning';
    return 'error';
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

  function onLoadPayload(payload: DataSourcePayload, merge: boolean): void {
    void loadPayload(payload, merge);
  }
</script>

<template>
  <n-config-provider :locale="naiveLocale" :date-locale="naiveDateLocale">
    <n-global-style />
    <n-message-provider>
      <n-layout class="app-shell">
        <n-layout-header bordered class="app-header">
          <div>
            <div class="brand-row">
              <span class="app-title">{{ messages.app.title }}</span>
              <n-tag size="small" type="info">{{ messages.app.readOnlyBadge }}</n-tag>
            </div>
            <div class="app-subtitle">{{ messages.app.subtitle }}</div>
          </div>

          <div class="header-actions">
            <n-tag :type="statusType" size="small">{{ statusLabel }}</n-tag>
            <n-tag v-if="state.summary" size="small" :type="state.summary.kb.loaded ? 'success' : 'warning'">
              {{ state.summary.kb.loaded ? messages.sources.kbBoundBadge : messages.sources.kbUnboundBadge }}
            </n-tag>
            <n-select
              :value="uiLocale"
              :options="uiLocaleOptions"
              size="small"
              style="width: 112px"
              @update:value="(v) => setUiLocale(v as UiLocale)"
            />
            <n-button size="small" type="primary" @click="showSourceDrawer = true">
              {{ messages.controls.openSourceDrawer }}
            </n-button>
            <n-button size="small" :disabled="state.busy > 0" @click="reloadSample">
              {{ messages.app.reload }}
            </n-button>
            <n-button v-if="state.busy > 0" size="small" type="error" @click="cancel">
              {{ messages.app.cancel }}
            </n-button>
          </div>
        </n-layout-header>

        <!-- Global Read-Only Control Bar -->
        <div class="control-bar">
          <div class="control-group">
            <span class="control-label">{{ messages.controls.targetLabel }}</span>
            <n-radio-group :value="state.target" size="small" @update:value="onTargetChange">
              <n-radio-button value="gt6ce" :disabled="!state.summary?.gt6ce.loaded">
                {{ messages.controls.targetGt6ce }}
              </n-radio-button>
              <n-radio-button value="gt6-legacy" :disabled="!state.summary?.gt6Legacy.loaded">
                {{ messages.controls.targetGt6Legacy }}
              </n-radio-button>
            </n-radio-group>
          </div>

          <div class="control-group">
            <span class="control-label">{{ messages.controls.localeLabel }}</span>
            <n-select v-model:value="state.locale" :options="targetLocaleOptions" size="small" style="width: 155px" />
          </div>

          <div class="control-group">
            <span class="control-label">{{ messages.controls.eraLabel }}</span>
            <n-select v-model:value="state.era" :options="eraOptions" size="small" style="width: 128px" />
          </div>

          <div
            v-if="state.target === 'gt6-legacy' && state.summary && state.summary.gt6Legacy.addons.length > 0"
            class="control-group"
          >
            <span class="control-label">{{ messages.controls.addonsLabel }}</span>
            <n-checkbox-group v-model:value="state.enabledAddons">
              <n-space :size="8">
                <n-checkbox v-for="addon in state.summary.gt6Legacy.addons" :key="addon.id" :value="addon.id">
                  {{ addon.id }}
                </n-checkbox>
              </n-space>
            </n-checkbox-group>
          </div>

          <span v-if="state.summary" class="muted" style="margin-left: auto">
            {{ messages.controls.dataSourceLabel }}: {{ state.summary.sourceMeta.label }}
          </span>
        </div>

        <n-layout-content class="app-content">
          <n-alert v-if="state.error" type="error" closable class="global-error">
            {{ state.error }}
          </n-alert>

          <n-tabs v-model:value="activeTab" type="line" animated>
            <n-tab-pane name="explorer" :tab="messages.tabs.explorer">
              <EntryExplorerView />
            </n-tab-pane>
            <n-tab-pane name="lab" :tab="messages.tabs.lab">
              <DualTrackLabView />
            </n-tab-pane>
            <n-tab-pane name="era-aliases" :tab="messages.tabs.eraAliases">
              <EraAliasesView />
            </n-tab-pane>
            <n-tab-pane name="kb" :tab="messages.tabs.kb">
              <KbBrowserView />
            </n-tab-pane>
          </n-tabs>
        </n-layout-content>
      </n-layout>

      <SourceDrawer
        v-model:show="showSourceDrawer"
        :summary="drawerSummary"
        :busy="state.busy > 0"
        @load-payload="onLoadPayload"
      />
    </n-message-provider>
  </n-config-provider>
</template>
