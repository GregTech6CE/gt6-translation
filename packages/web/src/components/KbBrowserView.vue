<script setup lang="ts">
  import type { ReplKbItem, ReplKbSearchResult } from '@gt6tg/runtime';
  import {
    NAlert,
    NButton,
    NCheckbox,
    NDataTable,
    NEmpty,
    NInput,
    NPagination,
    NRadioButton,
    NRadioGroup,
    NTag,
    type DataTableColumns,
  } from 'naive-ui';
  import { useMessage } from 'naive-ui';
  import { computed, h, ref, watch } from 'vue';
  import { useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';

  const { state, kbSearch, attachKbFromGithub } = useRepl();
  const { messages, formatTemplate } = useI18n();
  const message = useMessage();

  const query = ref('');
  const kind = ref<'all' | 'material' | 'glossary' | 'entity'>('all');
  const onlyAliasOrSpecial = ref(false);
  const onlyManual = ref(false);
  const page = ref(1);
  const pageSize = 20;

  const result = ref<ReplKbSearchResult | null>(null);
  const loading = ref(false);
  const attaching = ref(false);

  let queryTimer: number | undefined;

  async function refresh(): Promise<void> {
    if (state.status !== 'ready') return;
    loading.value = true;
    try {
      result.value = await kbSearch({
        query: query.value.trim() || undefined,
        kind: kind.value,
        onlyAliasOrSpecial: onlyAliasOrSpecial.value,
        page: page.value,
        pageSize,
      });
    } finally {
      loading.value = false;
    }
  }

  const displayedItems = computed(() => {
    const items = result.value?.items ?? [];
    if (!onlyManual.value) return items;
    return items.filter((item) => item.admission?.startsWith('manual:'));
  });

  watch(
    () => [state.status, state.datasetVersion, kind.value, onlyAliasOrSpecial.value],
    () => {
      page.value = 1;
      void refresh();
    },
    { immediate: true },
  );

  watch(page, () => void refresh());

  watch(query, () => {
    window.clearTimeout(queryTimer);
    queryTimer = window.setTimeout(() => {
      page.value = 1;
      void refresh();
    }, 180);
  });

  async function fetchKbNow(): Promise<void> {
    attaching.value = true;
    try {
      await attachKbFromGithub();
      message.success(formatTemplate(messages.value.sources.fetchSuccess, { label: 'GitHub Raw KB' }));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      message.error(formatTemplate(messages.value.sources.fetchFailed, { error: detail }));
    } finally {
      attaching.value = false;
    }
  }

  const columns = computed<DataTableColumns<ReplKbItem>>(() => [
    {
      title: messages.value.kb.colKind,
      key: 'kind',
      width: 90,
      render: (row) =>
        h(
          NTag,
          { size: 'tiny', type: row.kind === 'material' ? 'info' : row.kind === 'glossary' ? 'success' : 'default' },
          { default: () => row.kind },
        ),
    },
    {
      title: messages.value.kb.colId,
      key: 'id',
      width: 170,
      render: (row) => h('span', { class: 'mono' }, row.id),
    },
    { title: messages.value.kb.colEn, key: 'en', width: 150 },
    {
      title: messages.value.kb.colZh,
      key: 'zh',
      width: 140,
      render: (row) => h('strong', row.zh),
    },
    {
      title: messages.value.kb.colMeta,
      key: 'meta',
      render: (row) => {
        const nodes = [];
        if (row.admission) {
          nodes.push(
            h(
              NTag,
              {
                size: 'tiny',
                type: row.admission.startsWith('manual:') ? 'warning' : 'default',
                style: 'margin-right: 4px',
              },
              { default: () => row.admission },
            ),
          );
        }
        if (row.ja) {
          nodes.push(
            h(NTag, { size: 'tiny', type: 'info', style: 'margin-right: 4px' }, { default: () => `ja: ${row.ja}` }),
          );
        }
        if (row.regionVariants) {
          for (const [reg, val] of Object.entries(row.regionVariants)) {
            nodes.push(
              h(
                NTag,
                { size: 'tiny', type: 'success', style: 'margin-right: 4px' },
                { default: () => `${reg}: ${val}` },
              ),
            );
          }
        }
        if (row.pattern) {
          nodes.push(h('span', { class: 'mono', style: 'margin-right: 6px' }, row.pattern));
        }
        if (row.dedupSuffix && row.dedupSuffix.length > 0) {
          nodes.push(
            h(
              NTag,
              { size: 'tiny', type: 'warning', style: 'margin-right: 4px' },
              { default: () => `dedup:${row.dedupSuffix!.join('/')}` },
            ),
          );
        }
        return h('div', nodes);
      },
    },
    {
      title: messages.value.kb.colKeys,
      key: 'keys',
      width: 240,
      ellipsis: { tooltip: true },
      render: (row) => h('span', { class: 'mono' }, [...row.keysGt6ce, ...row.keysGt6].join(', ') || '—'),
    },
  ]);
</script>

<template>
  <div class="page">
    <n-alert
      v-if="state.summary && !state.summary.kb.loaded"
      type="info"
      :title="messages.kb.unboundTitle"
      class="section"
    >
      <div>{{ messages.kb.unboundDesc }}</div>
      <n-button size="small" type="primary" style="margin-top: 10px" :loading="attaching" @click="fetchKbNow">
        {{ messages.kb.fetchKbNowBtn }}
      </n-button>
    </n-alert>

    <template v-else>
      <div class="toolbar">
        <n-input
          v-model:value="query"
          size="small"
          clearable
          style="width: 300px"
          :placeholder="messages.kb.searchPlaceholder"
        />
        <n-radio-group v-model:value="kind" size="small">
          <n-radio-button value="all">{{ messages.kb.domainAll }}</n-radio-button>
          <n-radio-button value="material">{{ messages.kb.domainMaterial }}</n-radio-button>
          <n-radio-button value="glossary">{{ messages.kb.domainGlossary }}</n-radio-button>
          <n-radio-button value="entity">{{ messages.kb.domainEntity }}</n-radio-button>
        </n-radio-group>
        <n-checkbox v-model:checked="onlyAliasOrSpecial">{{ messages.kb.onlyAliasesToggle }}</n-checkbox>
        <n-checkbox v-model:checked="onlyManual">{{ messages.kb.onlyManualToggle }}</n-checkbox>
        <span v-if="result" class="muted">
          {{ result.total }} records · {{ result.counts.materials }}M / {{ result.counts.glossary }}G /
          {{ result.counts.entities }}E ({{ result.elapsedMs.toFixed(1) }} ms)
        </span>
      </div>

      <n-data-table
        v-if="displayedItems.length > 0"
        :columns="columns"
        :data="displayedItems"
        :loading="loading"
        :pagination="false"
        size="small"
      />
      <n-empty v-else :description="messages.kb.emptyKb" class="section" />

      <div v-if="result && result.total > pageSize" class="toolbar" style="margin-top: 10px">
        <n-pagination v-model:page="page" :page-size="pageSize" :item-count="result.total" size="small" />
      </div>
    </template>
  </div>
</template>
