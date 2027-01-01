<script setup lang="ts">
  import type { TraceStage } from '@gt6tg/core';
  import type { ReplEntryRow, ReplExplainEntryResult, ReplQueryEntriesResult } from '@gt6tg/runtime';
  import {
    NAlert,
    NCard,
    NCheckbox,
    NCollapse,
    NCollapseItem,
    NDataTable,
    NDescriptions,
    NDescriptionsItem,
    NEmpty,
    NInput,
    NPagination,
    NRadioButton,
    NRadioGroup,
    NSpace,
    NStatistic,
    NTag,
    type DataTableColumns,
  } from 'naive-ui';
  import { computed, h, ref, watch } from 'vue';
  import { resolveLocaleParams, useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';
  import NameExprTree from './NameExprTree.vue';

  const { state, queryEntries, explainEntry } = useRepl();
  const { messages } = useI18n();

  const search = ref('');
  const entryKind = ref<'all' | 'batch' | 'misc'>('all');
  const onlyEraChanged = ref(false);
  const page = ref(1);
  const pageSize = 25;

  const queryResult = ref<ReplQueryEntriesResult | null>(null);
  const selectedKey = ref<string | null>(null);
  const explanation = ref<ReplExplainEntryResult | null>(null);
  const loadingList = ref(false);
  const loadingExplain = ref(false);

  let searchTimer: number | undefined;

  async function refreshList(): Promise<void> {
    if (state.status !== 'ready') return;
    loadingList.value = true;
    try {
      const loc = resolveLocaleParams(state.locale);
      const res = await queryEntries({
        target: state.target,
        locale: loc.locale,
        region: loc.region,
        era: state.era,
        enabledAddons: state.enabledAddons,
        entryKind: entryKind.value,
        onlyEraChanged: onlyEraChanged.value,
        search: search.value.trim() || undefined,
        page: page.value,
        pageSize,
      });
      queryResult.value = res;
      if (res.items.length > 0) {
        const keep = res.items.find((item) => item.key === selectedKey.value);
        const nextRow = keep ?? res.items[0]!;
        await inspectRow(nextRow);
      } else {
        selectedKey.value = null;
        explanation.value = null;
      }
    } finally {
      loadingList.value = false;
    }
  }

  async function inspectRow(row: ReplEntryRow): Promise<void> {
    selectedKey.value = row.key;
    loadingExplain.value = true;
    try {
      const loc = resolveLocaleParams(state.locale);
      explanation.value = await explainEntry({
        target: state.target,
        key: row.key,
        value: row.en || undefined,
        locale: loc.locale,
        region: loc.region,
        era: state.era,
        enabledAddons: state.enabledAddons,
        compareLocales: ['en_us', 'zh_cn', 'ja_jp', 'zh_tw'],
        includeLegacyPatternTrace: state.target === 'gt6-legacy',
      });
    } finally {
      loadingExplain.value = false;
    }
  }

  watch(
    () => [
      state.status,
      state.datasetVersion,
      state.target,
      state.locale,
      state.era,
      state.enabledAddons.join(','),
      entryKind.value,
      onlyEraChanged.value,
    ],
    () => {
      page.value = 1;
      void refreshList();
    },
    { immediate: true },
  );

  watch(page, () => {
    void refreshList();
  });

  watch(search, () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      page.value = 1;
      void refreshList();
    }, 180);
  });

  const columns = computed<DataTableColumns<ReplEntryRow>>(() => [
    {
      title: messages.value.explorer.colKey,
      key: 'key',
      width: 240,
      ellipsis: { tooltip: true },
      render: (row) => h('span', { class: 'mono' }, row.key),
    },
    {
      title: messages.value.explorer.colEn,
      key: 'en',
      width: 170,
      ellipsis: { tooltip: true },
    },
    {
      title: messages.value.explorer.colOutput,
      key: 'value',
      width: 170,
      ellipsis: { tooltip: true },
      render: (row) => h('strong', row.value),
    },
    {
      title: messages.value.explorer.colKind,
      key: 'entryKind',
      width: 90,
      render: (row) =>
        h(
          NTag,
          { size: 'tiny', type: row.entryKind === 'batch' ? 'info' : 'default' },
          {
            default: () =>
              row.entryKind === 'batch' ? messages.value.explorer.badgeBatch : messages.value.explorer.badgeMisc,
          },
        ),
    },
    {
      title: messages.value.explorer.colLayer,
      key: 'layer',
      width: 145,
      render: (row) => {
        const tags = [h(NTag, { size: 'tiny', bordered: false }, { default: () => row.layer })];
        if (row.eraChanged) {
          tags.push(
            h(
              NTag,
              { size: 'tiny', type: 'warning', style: 'margin-left: 4px' },
              { default: () => messages.value.explorer.badgeEraChanged },
            ),
          );
        }
        if (row.hasAlias) {
          tags.push(
            h(
              NTag,
              { size: 'tiny', type: 'success', style: 'margin-left: 4px' },
              { default: () => messages.value.explorer.badgeAlias },
            ),
          );
        }
        if (row.addonId) {
          tags.push(h(NTag, { size: 'tiny', type: 'info', style: 'margin-left: 4px' }, { default: () => row.addonId }));
        }
        return h('div', tags);
      },
    },
  ]);

  const gt6PassSteps = [
    { id: 'direct-kb', label: 'Pass 1 · Direct KB / Entities' },
    { id: 'derived-kb', label: 'Pass 1b · Derived Material Family (Anti*/Isotope/IUPAC)' },
    { id: 'oredict-synthesis', label: 'Pass 2 · Oredict Prefix Trie + Special Aliases' },
    { id: 'legacy-pattern', label: 'Pass 3 · KB-Injected Legacy Pattern Templates' },
    { id: 'overlay', label: 'Pass 4 · Static Overlay (overlay.lang)' },
    { id: 'addon', label: 'Pass 5 · Third-Party Addon Layer' },
  ] as const;

  function stageType(stage: TraceStage): 'default' | 'success' | 'warning' | 'error' | 'info' {
    if (stage === 'reject') return 'error';
    if (stage === 'lex' || stage === 'reduce' || stage === 'emit') return 'success';
    if (stage === 'select' || stage === 'fallback') return 'warning';
    return 'info';
  }

  function rowProps(row: ReplEntryRow) {
    return {
      class: 'clickable-row',
      style: row.key === selectedKey.value ? 'background: #eff6ff;' : undefined,
      onClick: () => {
        void inspectRow(row);
      },
    };
  }
</script>

<template>
  <div class="page">
    <!-- Worker-computed summary cards -->
    <div v-if="queryResult" class="stat-grid section">
      <div class="stat-card">
        <n-statistic :label="messages.explorer.statTotal" :value="queryResult.totalUnfiltered" />
      </div>
      <div class="stat-card">
        <n-statistic :label="messages.explorer.statBatch" :value="queryResult.batchCount" />
      </div>
      <div class="stat-card">
        <n-statistic :label="messages.explorer.statMisc" :value="queryResult.miscCount" />
      </div>
      <div class="stat-card">
        <n-statistic :label="messages.explorer.statEraChanged" :value="queryResult.eraChangedCount" />
      </div>
    </div>

    <!-- Filter toolbar -->
    <div class="toolbar">
      <n-input
        v-model:value="search"
        size="small"
        clearable
        style="width: 300px"
        :placeholder="messages.explorer.searchPlaceholder"
      />
      <n-radio-group v-model:value="entryKind" size="small">
        <n-radio-button value="all">{{ messages.explorer.kindAll }}</n-radio-button>
        <n-radio-button value="batch">{{ messages.explorer.kindBatch }}</n-radio-button>
        <n-radio-button value="misc">{{ messages.explorer.kindMisc }}</n-radio-button>
      </n-radio-group>
      <n-checkbox v-model:checked="onlyEraChanged">{{ messages.explorer.eraChangedOnly }}</n-checkbox>
      <span v-if="queryResult" class="muted">
        {{ queryResult.total }} / {{ queryResult.totalUnfiltered }} ({{ queryResult.elapsedMs.toFixed(1) }} ms)
      </span>
    </div>

    <!-- Split workbench: paginated table + sticky provenance inspector -->
    <div class="split-workbench">
      <div>
        <n-data-table
          :columns="columns"
          :data="queryResult?.items ?? []"
          :loading="loadingList"
          :row-props="rowProps"
          :pagination="false"
          size="small"
        />
        <div v-if="queryResult && queryResult.total > pageSize" class="toolbar" style="margin-top: 10px">
          <n-pagination v-model:page="page" :page-size="pageSize" :item-count="queryResult.total" size="small" />
        </div>
        <n-empty
          v-if="!loadingList && queryResult && queryResult.items.length === 0"
          :description="messages.explorer.emptyTable"
          class="section"
        />
      </div>

      <!-- Provenance Inspector -->
      <n-card size="small" :title="messages.explorer.inspectorTitle" class="inspector-pane" :loading="loadingExplain">
        <n-empty v-if="!explanation" :description="messages.explorer.inspectorEmpty" />

        <template v-else>
          <div class="final-value-banner">
            <div class="muted">
              {{ messages.explorer.finalOutput }} ·
              <span class="mono">{{ explanation.key }}</span>
            </div>
            <div class="final-value-text">{{ explanation.resolvedValue ?? '—' }}</div>
            <div v-if="explanation.enValue" class="muted" style="margin-top: 4px">
              {{ messages.explorer.englishSource }}: {{ explanation.enValue }}
            </div>
            <n-space :size="6" style="margin-top: 8px" wrap>
              <n-tag size="small" :type="explanation.entryKind === 'batch' ? 'info' : 'default'">
                {{ explanation.entryKind === 'batch' ? messages.explorer.badgeBatch : messages.explorer.badgeMisc }}
              </n-tag>
              <n-tag size="small">{{ explanation.locale }}</n-tag>
              <n-tag v-if="explanation.target === 'gt6-legacy'" size="small" type="warning">
                {{ explanation.era }}
              </n-tag>
              <n-tag v-if="explanation.gt6ce" size="small" type="success">{{ explanation.gt6ce.mechanism }}</n-tag>
              <n-tag v-if="explanation.gt6Legacy" size="small" type="success">{{ explanation.gt6Legacy.layer }}</n-tag>
              <n-tag size="small" :bordered="false" class="mono">
                {{ explanation.gt6ce?.ruleId ?? explanation.gt6Legacy?.ruleId }}
              </n-tag>
            </n-space>
          </div>

          <!-- GT6CE Explanation Details -->
          <template v-if="explanation.gt6ce">
            <div v-if="explanation.gt6ce.nameExprTrace" class="section">
              <div class="section-title">{{ messages.explorer.astHeading }}</div>
              <NameExprTree :node="explanation.gt6ce.nameExprTrace" />
            </div>

            <div v-if="explanation.gt6ce.tagTrace" class="section">
              <div class="section-title">{{ messages.explorer.tagTraceHeading }}</div>
              <n-descriptions bordered :column="2" size="small">
                <n-descriptions-item label="mode">{{ explanation.gt6ce.tagTrace.mode }}</n-descriptions-item>
                <n-descriptions-item label="slot">{{ explanation.gt6ce.tagTrace.slot ?? '—' }}</n-descriptions-item>
                <n-descriptions-item label="template">
                  {{ explanation.gt6ce.tagTrace.template ?? '—' }}
                </n-descriptions-item>
                <n-descriptions-item label="usedKeys">
                  <span class="mono">{{ explanation.gt6ce.tagTrace.usedKeys.join(', ') || '—' }}</span>
                </n-descriptions-item>
              </n-descriptions>
            </div>

            <div v-if="explanation.gt6ce.localeComparisons.length > 0" class="section">
              <div class="section-title">{{ messages.explorer.localeCompareHeading }}</div>
              <n-descriptions bordered :column="1" size="small">
                <n-descriptions-item
                  v-for="cmp in explanation.gt6ce.localeComparisons"
                  :key="cmp.locale"
                  :label="cmp.locale"
                >
                  <strong>{{ cmp.value ?? '—' }}</strong>
                  <n-tag size="tiny" style="margin-left: 6px" :type="cmp.autoDedupEnabled ? 'info' : 'default'">
                    dedup={{ cmp.autoDedupEnabled ? 'on' : 'off' }}
                  </n-tag>
                  <span v-if="cmp.note" class="muted" style="margin-left: 6px">{{ cmp.note }}</span>
                </n-descriptions-item>
              </n-descriptions>
              <n-alert v-if="state.locale === 'ja_jp'" type="info" :show-icon="false" style="margin-top: 8px">
                {{ messages.explorer.jaNoAutoDedupNote }}
              </n-alert>
            </div>

            <div v-if="explanation.gt6ce.kbRecord" class="section">
              <div class="section-title">{{ messages.explorer.kbRecordHeading }}</div>
              <n-descriptions bordered :column="2" size="small">
                <n-descriptions-item label="kind">{{ explanation.gt6ce.kbRecord.kind }}</n-descriptions-item>
                <n-descriptions-item label="id">{{ explanation.gt6ce.kbRecord.id }}</n-descriptions-item>
                <n-descriptions-item label="en">{{ explanation.gt6ce.kbRecord.en }}</n-descriptions-item>
                <n-descriptions-item label="zh">{{ explanation.gt6ce.kbRecord.zh }}</n-descriptions-item>
                <n-descriptions-item v-if="explanation.gt6ce.kbRecord.admission" label="admission">
                  <n-tag
                    size="tiny"
                    :type="explanation.gt6ce.kbRecord.admission.startsWith('manual:') ? 'warning' : 'success'"
                  >
                    {{ explanation.gt6ce.kbRecord.admission }}
                  </n-tag>
                </n-descriptions-item>
              </n-descriptions>
            </div>

            <div v-if="explanation.gt6ce.notes.length > 0" class="section">
              <div class="section-title">{{ messages.explorer.notesHeading }}</div>
              <ul class="muted" style="margin: 0; padding-left: 18px">
                <li v-for="(note, idx) in explanation.gt6ce.notes" :key="idx">{{ note }}</li>
              </ul>
            </div>
          </template>

          <!-- GT6 1.7.10 Explanation Details -->
          <template v-if="explanation.gt6Legacy">
            <div class="section">
              <div class="section-title">{{ messages.explorer.passTimelineHeading }}</div>
              <div class="pipeline-steps">
                <div
                  v-for="step in gt6PassSteps"
                  :key="step.id"
                  class="pipeline-step"
                  :class="{ active: explanation.gt6Legacy.layer === step.id }"
                >
                  <n-tag size="tiny" :type="explanation.gt6Legacy.layer === step.id ? 'success' : 'default'">
                    {{ explanation.gt6Legacy.layer === step.id ? 'HIT' : '—' }}
                  </n-tag>
                  <span>{{ step.label }}</span>
                </div>
              </div>
            </div>

            <n-space
              v-if="
                explanation.gt6Legacy.dedupApplied ||
                explanation.gt6Legacy.oreAliasRule ||
                explanation.gt6Legacy.addonName
              "
              :size="6"
              wrap
              class="section"
            >
              <n-tag v-if="explanation.gt6Legacy.dedupApplied" size="small" type="success">
                {{ messages.explorer.dedupApplied }}: {{ explanation.gt6Legacy.dedupApplied }}
              </n-tag>
              <n-tag v-if="explanation.gt6Legacy.oreAliasRule" size="small" type="warning">
                {{ messages.explorer.oreAliasRule }}: {{ explanation.gt6Legacy.oreAliasRule }}
              </n-tag>
              <n-tag v-if="explanation.gt6Legacy.addonName" size="small" type="info">
                {{ messages.explorer.badgeAddon }}: {{ explanation.gt6Legacy.addonName }}
              </n-tag>
            </n-space>

            <div v-if="explanation.gt6Legacy.kbRecord" class="section">
              <div class="section-title">{{ messages.explorer.kbRecordHeading }}</div>
              <n-descriptions bordered :column="2" size="small">
                <n-descriptions-item label="kind">{{ explanation.gt6Legacy.kbRecord.kind }}</n-descriptions-item>
                <n-descriptions-item label="id">{{ explanation.gt6Legacy.kbRecord.id }}</n-descriptions-item>
                <n-descriptions-item label="en">{{ explanation.gt6Legacy.kbRecord.en }}</n-descriptions-item>
                <n-descriptions-item label="zh">{{ explanation.gt6Legacy.kbRecord.zh }}</n-descriptions-item>
                <n-descriptions-item v-if="explanation.gt6Legacy.kbRecord.admission" label="admission">
                  <n-tag
                    size="tiny"
                    :type="explanation.gt6Legacy.kbRecord.admission.startsWith('manual:') ? 'warning' : 'success'"
                  >
                    {{ explanation.gt6Legacy.kbRecord.admission }}
                  </n-tag>
                </n-descriptions-item>
              </n-descriptions>
            </div>

            <div v-if="explanation.gt6Legacy.eraDiff" class="section">
              <div class="section-title">{{ messages.explorer.eraDiffHeading }}</div>
              <n-alert v-if="explanation.gt6Legacy.eraDiff.bypassedBook" type="info" :show-icon="false">
                {{ messages.explorer.eraBypassedBookBadge }}
              </n-alert>
              <n-descriptions v-else bordered :column="2" size="small">
                <n-descriptions-item label="Before">{{ explanation.gt6Legacy.eraDiff.before }}</n-descriptions-item>
                <n-descriptions-item label="After">{{ explanation.gt6Legacy.eraDiff.after }}</n-descriptions-item>
                <n-descriptions-item label="Rules">
                  {{
                    explanation.gt6Legacy.eraDiff.appliedRules
                      .map((r) => `${r.ruleId}(${r.from}→${r.to})`)
                      .join(', ') || '—'
                  }}
                </n-descriptions-item>
                <n-descriptions-item label="Protected">
                  <n-tag
                    v-for="term in explanation.gt6Legacy.eraDiff.appliedRules.flatMap((r) => r.protectedExcludes)"
                    :key="term"
                    size="tiny"
                    type="warning"
                    style="margin-right: 4px"
                  >
                    {{ term }}
                  </n-tag>
                  <span
                    v-if="explanation.gt6Legacy.eraDiff.appliedRules.every((r) => r.protectedExcludes.length === 0)"
                  >
                    —
                  </span>
                </n-descriptions-item>
              </n-descriptions>
            </div>

            <div v-if="explanation.gt6Legacy.legacyPatternTrace" class="section">
              <div class="section-title">{{ messages.explorer.patternTraceHeading }}</div>
              <div class="token-row" style="margin-bottom: 8px">
                <n-tag
                  v-for="(token, idx) in explanation.gt6Legacy.legacyPatternTrace.tokens"
                  :key="`${token}-${idx}`"
                  size="tiny"
                >
                  {{ token }}
                </n-tag>
              </div>
              <n-collapse>
                <n-collapse-item
                  :title="`Steps (${explanation.gt6Legacy.legacyPatternTrace.steps.length})`"
                  name="trace"
                >
                  <div class="trace-list">
                    <div
                      v-for="(step, idx) in explanation.gt6Legacy.legacyPatternTrace.steps"
                      :key="idx"
                      class="trace-step"
                    >
                      <div class="trace-head">
                        <n-tag size="tiny" :type="stageType(step.stage)">{{ step.stage }}</n-tag>
                        <span class="trace-message">{{ step.message }}</span>
                      </div>
                      <pre v-if="step.data" class="trace-data">{{ JSON.stringify(step.data, null, 2) }}</pre>
                    </div>
                  </div>
                </n-collapse-item>
              </n-collapse>
            </div>

            <div v-if="explanation.gt6Legacy.notes.length > 0" class="section">
              <div class="section-title">{{ messages.explorer.notesHeading }}</div>
              <ul class="muted" style="margin: 0; padding-left: 18px">
                <li v-for="(note, idx) in explanation.gt6Legacy.notes" :key="idx">{{ note }}</li>
              </ul>
            </div>
          </template>
        </template>
      </n-card>
    </div>
  </div>
</template>
