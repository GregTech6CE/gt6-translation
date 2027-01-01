<script setup lang="ts">
  import type { EraProfileId } from '@gt6tg/core';
  import type { ReplEntryRow, ReplEraDiffResult, ReplEraDiffRow, ReplQueryEntriesResult } from '@gt6tg/runtime';
  import {
    NButton,
    NCard,
    NDataTable,
    NEmpty,
    NPagination,
    NSelect,
    NSpace,
    NSwitch,
    NTag,
    type DataTableColumns,
  } from 'naive-ui';
  import { computed, h, ref, watch } from 'vue';
  import { resolveLocaleParams, useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';

  const { state, eraDiff, queryEntries } = useRepl();
  const { messages, uiLocale } = useI18n();

  const fromEra = ref<EraProfileId>('mc-1.20.1+');
  const toEra = ref<EraProfileId>('mc-1.7.10');
  const compareRegion = ref<string>('');
  const diffPage = ref(1);
  const diffPageSize = 15;
  const diffResult = ref<ReplEraDiffResult | null>(null);
  const loadingDiff = ref(false);

  const aliasPage = ref(1);
  const aliasPageSize = 15;
  const aliasResult = ref<ReplQueryEntriesResult | null>(null);
  const loadingAlias = ref(false);

  const eraOptions: Array<{ label: string; value: EraProfileId }> = [
    { label: 'mc-1.7.10', value: 'mc-1.7.10' },
    { label: 'mc-1.12.2', value: 'mc-1.12.2' },
    { label: 'mc-1.20.1+', value: 'mc-1.20.1+' },
  ];

  const regionOptions = [
    { label: 'zh_cn (Era Compare)', value: '' },
    { label: 'zh_tw (regionVariants)', value: 'zh_tw' },
  ];

  async function refreshDiff(): Promise<void> {
    if (state.status !== 'ready') return;
    loadingDiff.value = true;
    try {
      diffResult.value = await eraDiff({
        target: state.target,
        fromEra: fromEra.value,
        toEra: toEra.value,
        locale: 'zh_cn',
        compareRegion: compareRegion.value || undefined,
        enabledAddons: state.enabledAddons,
        page: diffPage.value,
        pageSize: diffPageSize,
      });
    } finally {
      loadingDiff.value = false;
    }
  }

  async function refreshAliases(): Promise<void> {
    if (state.status !== 'ready') return;
    loadingAlias.value = true;
    try {
      const loc = resolveLocaleParams(state.locale);
      aliasResult.value = await queryEntries({
        target: state.target,
        locale: loc.locale,
        region: loc.region,
        era: state.era,
        enabledAddons: state.enabledAddons,
        onlySpecialAlias: true,
        page: aliasPage.value,
        pageSize: aliasPageSize,
      });
    } finally {
      loadingAlias.value = false;
    }
  }

  watch(
    () => [state.status, state.datasetVersion, state.target, state.locale, state.era, state.enabledAddons.join(',')],
    () => {
      diffPage.value = 1;
      aliasPage.value = 1;
      void refreshDiff();
      void refreshAliases();
    },
    { immediate: true },
  );

  watch(diffPage, () => void refreshDiff());
  watch(aliasPage, () => void refreshAliases());

  function toggleAddon(addonId: string, enabled: boolean): void {
    const next = new Set(state.enabledAddons);
    if (enabled) next.add(addonId);
    else next.delete(addonId);
    state.enabledAddons = [...next];
  }

  function addonTitle(addon: { displayName: { zh_cn: string; en_us: string; ja_jp: string } }): string {
    if (uiLocale.value === 'en-US') return addon.displayName.en_us;
    if (uiLocale.value === 'ja-JP') return addon.displayName.ja_jp;
    return addon.displayName.zh_cn;
  }

  const diffColumns = computed<DataTableColumns<ReplEraDiffRow>>(() => [
    {
      title: messages.value.eraAliases.colKey,
      key: 'key',
      width: 260,
      render: (row) => h('span', { class: 'mono' }, row.key),
    },
    { title: messages.value.eraAliases.colBefore, key: 'fromValue' },
    {
      title: messages.value.eraAliases.colAfter,
      key: 'toValue',
      render: (row) => h('strong', row.toValue),
    },
    {
      title: messages.value.eraAliases.colRules,
      key: 'appliedRuleIds',
      render: (row) =>
        h(
          'div',
          row.appliedRuleIds.map((rule) =>
            h(NTag, { size: 'tiny', type: 'warning', style: 'margin-right: 4px' }, { default: () => rule }),
          ),
        ),
    },
    {
      title: messages.value.eraAliases.colProtected,
      key: 'protectedExcludes',
      render: (row) =>
        row.protectedExcludes.length > 0
          ? h(
              'div',
              row.protectedExcludes.map((term) =>
                h(NTag, { size: 'tiny', type: 'success', style: 'margin-right: 4px' }, { default: () => term }),
              ),
            )
          : h('span', { class: 'muted' }, '—'),
    },
  ]);

  const aliasColumns = computed<DataTableColumns<ReplEntryRow>>(() => [
    {
      title: messages.value.explorer.colKey,
      key: 'key',
      width: 260,
      render: (row) => h('span', { class: 'mono' }, row.key),
    },
    { title: messages.value.explorer.colEn, key: 'en' },
    {
      title: messages.value.explorer.colOutput,
      key: 'value',
      render: (row) => h('strong', row.value),
    },
    {
      title: messages.value.explorer.colRule,
      key: 'ruleId',
      render: (row) => h(NTag, { size: 'tiny', type: 'success' }, { default: () => row.ruleId }),
    },
  ]);
</script>

<template>
  <div class="page">
    <n-space vertical :size="16">
      <!-- Era & Region Diff -->
      <n-card size="small" :title="messages.eraAliases.eraSectionTitle">
        <p class="muted card-desc">{{ messages.eraAliases.eraSectionDesc }}</p>
        <div class="toolbar">
          <div class="control-group">
            <span class="control-label">{{ messages.eraAliases.fromEraLabel }}</span>
            <n-select v-model:value="fromEra" :options="eraOptions" size="small" style="width: 130px" />
          </div>
          <div class="control-group">
            <span class="control-label">{{ messages.eraAliases.toEraLabel }}</span>
            <n-select v-model:value="toEra" :options="eraOptions" size="small" style="width: 130px" />
          </div>
          <div class="control-group">
            <span class="control-label">{{ messages.eraAliases.compareLocaleLabel }}</span>
            <n-select v-model:value="compareRegion" :options="regionOptions" size="small" style="width: 200px" />
          </div>
          <n-button size="small" type="primary" :loading="loadingDiff" @click="refreshDiff">
            {{ messages.eraAliases.runDiffBtn }}
          </n-button>
          <span v-if="diffResult" class="muted">
            {{ diffResult.total }} diff · {{ diffResult.protectedCount }} protected ({{
              diffResult.elapsedMs.toFixed(1)
            }}
            ms)
          </span>
        </div>

        <n-data-table
          v-if="diffResult && diffResult.items.length > 0"
          :columns="diffColumns"
          :data="diffResult.items"
          :loading="loadingDiff"
          :pagination="false"
          size="small"
        />
        <n-empty v-else :description="messages.eraAliases.emptyDiff" />
        <div v-if="diffResult && diffResult.total > diffPageSize" class="toolbar" style="margin-top: 10px">
          <n-pagination v-model:page="diffPage" :page-size="diffPageSize" :item-count="diffResult.total" size="small" />
        </div>
      </n-card>

      <!-- Special Form Aliases -->
      <n-card size="small" :title="messages.eraAliases.aliasSectionTitle">
        <p class="muted card-desc">{{ messages.eraAliases.aliasSectionDesc }}</p>
        <n-data-table
          v-if="aliasResult && aliasResult.items.length > 0"
          :columns="aliasColumns"
          :data="aliasResult.items"
          :loading="loadingAlias"
          :pagination="false"
          size="small"
        />
        <n-empty v-else :description="messages.explorer.emptyTable" />
        <div v-if="aliasResult && aliasResult.total > aliasPageSize" class="toolbar" style="margin-top: 10px">
          <n-pagination
            v-model:page="aliasPage"
            :page-size="aliasPageSize"
            :item-count="aliasResult.total"
            size="small"
          />
        </div>
      </n-card>

      <!-- Third-Party Addons -->
      <n-card
        v-if="state.summary && state.summary.gt6Legacy.addons.length > 0"
        size="small"
        :title="messages.eraAliases.addonImpactTitle"
      >
        <p class="muted card-desc">{{ messages.eraAliases.addonImpactDesc }}</p>
        <div class="stat-grid">
          <n-card v-for="addon in state.summary.gt6Legacy.addons" :key="addon.id" size="small">
            <template #header>{{ addonTitle(addon) }}</template>
            <template #header-extra>
              <n-switch
                :value="state.enabledAddons.includes(addon.id)"
                size="small"
                @update:value="(v) => toggleAddon(addon.id, v)"
              />
            </template>
            <n-space :size="6" wrap>
              <n-tag size="tiny" :type="state.enabledAddons.includes(addon.id) ? 'success' : 'default'">
                {{
                  state.enabledAddons.includes(addon.id)
                    ? messages.eraAliases.addonEnabled
                    : messages.eraAliases.addonDisabled
                }}
              </n-tag>
              <n-tag size="tiny">{{ addon.entryCount }} {{ messages.eraAliases.addonEntries }}</n-tag>
              <n-tag size="tiny" type="info">eraNormalize={{ addon.eraNormalize ? 'on' : 'off' }}</n-tag>
            </n-space>
            <div v-if="addon.notes" class="muted" style="margin-top: 6px">{{ addon.notes }}</div>
          </n-card>
        </div>
      </n-card>
    </n-space>
  </div>
</template>
