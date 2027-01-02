<script setup lang="ts">
  import type { TraceStage } from '@gt6tg/core';
  import type { ReplEntryRow, ReplExplainEntryResult, ReplQueryEntriesResult } from '@gt6tg/runtime';
  import { computed, ref, watch } from 'vue';
  import { useInfiniteSentinel } from '../composables/useInfiniteSentinel';
  import { resolveLocaleParams, useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';
  import NameExprTree from './NameExprTree.vue';

  const { state, queryEntries, explainEntry } = useRepl();
  const { messages, formatTemplate } = useI18n();

  const search = ref('');
  const entryKind = ref<'all' | 'batch' | 'misc'>('all');
  const onlyEraChanged = ref(false);
  const page = ref(1);
  const pageSize = 50;

  const queryResult = ref<ReplQueryEntriesResult | null>(null);
  const loadedItems = ref<ReplEntryRow[]>([]);
  const selectedKey = ref<string | null>(null);
  const explanation = ref<ReplExplainEntryResult | null>(null);
  const loadingList = ref(false);
  const loadingMore = ref(false);
  const loadingExplain = ref(false);
  const sentinelRef = ref<HTMLElement | null>(null);

  let searchTimer: number | undefined;
  let requestSeq = 0;

  const hasMore = computed(() => loadedItems.value.length < (queryResult.value?.total ?? 0));

  async function fetchChunk(targetPage: number, append: boolean): Promise<void> {
    if (state.status !== 'ready') return;
    if (append && (loadingList.value || loadingMore.value || !hasMore.value)) return;

    const seq = ++requestSeq;
    if (append) loadingMore.value = true;
    else loadingList.value = true;

    try {
      const loc = resolveLocaleParams(state.locale);
      const res = await queryEntries({
        target: state.target,
        locale: loc.locale,
        region: loc.region,
        era: state.era,
        enabledAddons: [...state.enabledAddons],
        entryKind: entryKind.value,
        onlyEraChanged: onlyEraChanged.value,
        search: search.value.trim() || undefined,
        page: targetPage,
        pageSize,
      });
      if (seq !== requestSeq) return;
      queryResult.value = res;
      page.value = targetPage;

      if (append) {
        const existing = new Set(loadedItems.value.map((item) => item.key));
        const nextItems = res.items.filter((item) => !existing.has(item.key));
        loadedItems.value = [...loadedItems.value, ...nextItems];
      } else {
        loadedItems.value = res.items;
        if (res.items.length > 0) {
          const keep = res.items.find((item) => item.key === selectedKey.value);
          const nextRow = keep ?? res.items[0]!;
          await inspectRow(nextRow);
        } else {
          selectedKey.value = null;
          explanation.value = null;
        }
      }
    } finally {
      if (seq === requestSeq) {
        loadingList.value = false;
        loadingMore.value = false;
      }
    }
  }

  function resetAndLoad(): void {
    void fetchChunk(1, false).catch(() => undefined);
  }

  function loadMore(): void {
    if (!hasMore.value || loadingList.value || loadingMore.value) return;
    void fetchChunk(page.value + 1, true).catch(() => undefined);
  }

  function scrollToTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  useInfiniteSentinel(
    sentinelRef,
    () => state.status === 'ready' && hasMore.value && !loadingList.value && !loadingMore.value,
    loadMore,
  );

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
        enabledAddons: [...state.enabledAddons],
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
      resetAndLoad();
    },
    { immediate: true },
  );

  watch(search, () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      resetAndLoad();
    }, 180);
  });

  const gt6PassSteps = [
    { id: 'direct-kb', label: 'Pass 1 · Direct KB / Entities' },
    { id: 'derived-kb', label: 'Pass 1b · Derived Material Family (Anti*/Isotope/IUPAC)' },
    { id: 'oredict-synthesis', label: 'Pass 2 · Oredict Prefix Trie + Special Aliases' },
    { id: 'legacy-pattern', label: 'Pass 3 · KB-Injected Legacy Pattern Templates' },
    { id: 'overlay', label: 'Pass 4 · Static Overlay (overlay.lang)' },
    { id: 'addon', label: 'Pass 5 · Third-Party Addon Layer' },
  ] as const;

  function stageBadgeClass(stage: TraceStage): string {
    if (stage === 'reject') return 'badge badge-error';
    if (stage === 'lex' || stage === 'reduce' || stage === 'emit') return 'badge badge-success';
    if (stage === 'select' || stage === 'fallback') return 'badge badge-warning';
    return 'badge badge-info';
  }
</script>

<template>
  <div class="page">
    <!-- Worker-computed summary cards -->
    <div v-if="queryResult" class="stat-grid section">
      <div class="stat-card">
        <div class="stat-label">{{ messages.explorer.statTotal }}</div>
        <div class="stat-value">{{ queryResult.totalUnfiltered }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">{{ messages.explorer.statBatch }}</div>
        <div class="stat-value">{{ queryResult.batchCount }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">{{ messages.explorer.statMisc }}</div>
        <div class="stat-value">{{ queryResult.miscCount }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">{{ messages.explorer.statEraChanged }}</div>
        <div class="stat-value">{{ queryResult.eraChangedCount }}</div>
      </div>
    </div>

    <!-- Filter toolbar -->
    <div class="toolbar">
      <input
        v-model="search"
        type="search"
        class="text-input"
        style="width: 300px"
        :placeholder="messages.explorer.searchPlaceholder"
      />
      <div class="seg-group" role="group" :aria-label="messages.explorer.entryKindLabel">
        <button type="button" class="seg-btn" :aria-pressed="entryKind === 'all'" @click="entryKind = 'all'">
          {{ messages.explorer.kindAll }}
        </button>
        <button type="button" class="seg-btn" :aria-pressed="entryKind === 'batch'" @click="entryKind = 'batch'">
          {{ messages.explorer.kindBatch }}
        </button>
        <button type="button" class="seg-btn" :aria-pressed="entryKind === 'misc'" @click="entryKind = 'misc'">
          {{ messages.explorer.kindMisc }}
        </button>
      </div>
      <label class="check-pill">
        <input v-model="onlyEraChanged" type="checkbox" />
        <span>{{ messages.explorer.eraChangedOnly }}</span>
      </label>
      <span v-if="queryResult" class="muted">
        {{ queryResult.total }} / {{ queryResult.totalUnfiltered }} ({{ queryResult.elapsedMs.toFixed(1) }} ms)
      </span>
    </div>

    <!-- Split workbench: infinite-scroll table + sticky provenance inspector -->
    <div class="split-workbench">
      <div>
        <div v-if="loadedItems.length > 0" class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="col-key">{{ messages.explorer.colKey }}</th>
                <th>{{ messages.explorer.colEn }}</th>
                <th>{{ messages.explorer.colOutput }}</th>
                <th>{{ messages.explorer.colKind }}</th>
                <th>{{ messages.explorer.colLayer }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in loadedItems"
                :key="row.key"
                class="clickable-row"
                :class="{ 'selected-row': row.key === selectedKey }"
                @click="inspectRow(row)"
              >
                <td class="mono key-cell">{{ row.key }}</td>
                <td>{{ row.en }}</td>
                <td>
                  <strong>{{ row.value }}</strong>
                </td>
                <td>
                  <span class="badge" :class="row.entryKind === 'batch' ? 'badge-info' : ''">
                    {{ row.entryKind === 'batch' ? messages.explorer.badgeBatch : messages.explorer.badgeMisc }}
                  </span>
                </td>
                <td>
                  <div class="row-wrap">
                    <span class="badge">{{ row.layer }}</span>
                    <span v-if="row.eraChanged" class="badge badge-warning">
                      {{ messages.explorer.badgeEraChanged }}
                    </span>
                    <span v-if="row.hasAlias" class="badge badge-success">{{ messages.explorer.badgeAlias }}</span>
                    <span v-if="row.addonId" class="badge badge-info">{{ row.addonId }}</span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else-if="!loadingList" class="empty-box">{{ messages.explorer.emptyTable }}</div>

        <div v-if="queryResult && queryResult.total > 0" ref="sentinelRef" class="infinite-footer">
          <span class="muted">
            {{
              hasMore
                ? formatTemplate(messages.list.loadedSummary, {
                    loaded: loadedItems.length,
                    total: queryResult.total,
                  })
                : formatTemplate(messages.list.allLoaded, { total: queryResult.total })
            }}
          </span>
          <span v-if="loadingMore" class="muted">{{ messages.list.loadingMore }}</span>
          <span v-else-if="hasMore" class="muted">{{ messages.list.scrollHint }}</span>
          <button v-if="hasMore" type="button" class="btn" :disabled="loadingMore" @click="loadMore">
            {{ messages.list.loadMoreBtn }}
          </button>
          <button v-if="loadedItems.length > pageSize" type="button" class="btn" @click="scrollToTop">
            {{ messages.list.backToTop }}
          </button>
        </div>
      </div>

      <!-- Provenance Inspector -->
      <section class="card inspector-pane">
        <div class="card-header">
          <span class="card-title">{{ messages.explorer.inspectorTitle }}</span>
          <span v-if="loadingExplain" class="muted">…</span>
        </div>

        <div v-if="!explanation" class="empty-box">{{ messages.explorer.inspectorEmpty }}</div>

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
            <div class="row-wrap" style="margin-top: 8px">
              <span class="badge" :class="explanation.entryKind === 'batch' ? 'badge-info' : ''">
                {{ explanation.entryKind === 'batch' ? messages.explorer.badgeBatch : messages.explorer.badgeMisc }}
              </span>
              <span class="badge">{{ explanation.locale }}</span>
              <span v-if="explanation.target === 'gt6-legacy'" class="badge badge-warning">{{ explanation.era }}</span>
              <span v-if="explanation.gt6ce" class="badge badge-success">{{ explanation.gt6ce.mechanism }}</span>
              <span v-if="explanation.gt6Legacy" class="badge badge-success">{{ explanation.gt6Legacy.layer }}</span>
              <span class="badge mono">{{ explanation.gt6ce?.ruleId ?? explanation.gt6Legacy?.ruleId }}</span>
            </div>
          </div>

          <!-- GT6CE Explanation Details -->
          <template v-if="explanation.gt6ce">
            <div v-if="explanation.gt6ce.nameExprTrace" class="section">
              <div class="section-title">{{ messages.explorer.astHeading }}</div>
              <NameExprTree :node="explanation.gt6ce.nameExprTrace" />
            </div>

            <div v-if="explanation.gt6ce.tagTrace" class="section">
              <div class="section-title">{{ messages.explorer.tagTraceHeading }}</div>
              <table class="kv-table">
                <tbody>
                  <tr>
                    <th>mode</th>
                    <td>{{ explanation.gt6ce.tagTrace.mode }}</td>
                  </tr>
                  <tr>
                    <th>slot</th>
                    <td>{{ explanation.gt6ce.tagTrace.slot ?? '—' }}</td>
                  </tr>
                  <tr>
                    <th>template</th>
                    <td class="mono">{{ explanation.gt6ce.tagTrace.template ?? '—' }}</td>
                  </tr>
                  <tr>
                    <th>usedKeys</th>
                    <td class="mono">{{ explanation.gt6ce.tagTrace.usedKeys.join(', ') || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div v-if="explanation.gt6ce.localeComparisons.length > 0" class="section">
              <div class="section-title">{{ messages.explorer.localeCompareHeading }}</div>
              <table class="kv-table">
                <tbody>
                  <tr v-for="cmp in explanation.gt6ce.localeComparisons" :key="cmp.locale">
                    <th class="mono">{{ cmp.locale }}</th>
                    <td>
                      <strong>{{ cmp.value ?? '—' }}</strong>
                      <span class="badge" :class="cmp.autoDedupEnabled ? 'badge-info' : ''" style="margin-left: 6px">
                        dedup={{ cmp.autoDedupEnabled ? 'on' : 'off' }}
                      </span>
                      <span v-if="cmp.note" class="muted" style="margin-left: 6px">{{ cmp.note }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-if="state.locale === 'ja_jp'" class="alert alert-info" style="margin-top: 8px">
                {{ messages.explorer.jaNoAutoDedupNote }}
              </div>
            </div>

            <div v-if="explanation.gt6ce.kbRecord" class="section">
              <div class="section-title">{{ messages.explorer.kbRecordHeading }}</div>
              <table class="kv-table">
                <tbody>
                  <tr>
                    <th>kind / id</th>
                    <td class="mono">{{ explanation.gt6ce.kbRecord.kind }} : {{ explanation.gt6ce.kbRecord.id }}</td>
                  </tr>
                  <tr>
                    <th>en / zh</th>
                    <td>
                      {{ explanation.gt6ce.kbRecord.en }} →
                      <strong>{{ explanation.gt6ce.kbRecord.zh }}</strong>
                    </td>
                  </tr>
                  <tr v-if="explanation.gt6ce.kbRecord.admission">
                    <th>admission</th>
                    <td>
                      <span
                        class="badge"
                        :class="
                          explanation.gt6ce.kbRecord.admission.startsWith('manual:') ? 'badge-warning' : 'badge-success'
                        "
                      >
                        {{ explanation.gt6ce.kbRecord.admission }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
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
                  <span class="badge" :class="explanation.gt6Legacy.layer === step.id ? 'badge-success' : ''">
                    {{ explanation.gt6Legacy.layer === step.id ? 'HIT' : '—' }}
                  </span>
                  <span>{{ step.label }}</span>
                </div>
              </div>
            </div>

            <div
              v-if="
                explanation.gt6Legacy.dedupApplied ||
                explanation.gt6Legacy.oreAliasRule ||
                explanation.gt6Legacy.addonName
              "
              class="row-wrap section"
            >
              <span v-if="explanation.gt6Legacy.dedupApplied" class="badge badge-success">
                {{ messages.explorer.dedupApplied }}: {{ explanation.gt6Legacy.dedupApplied }}
              </span>
              <span v-if="explanation.gt6Legacy.oreAliasRule" class="badge badge-warning">
                {{ messages.explorer.oreAliasRule }}: {{ explanation.gt6Legacy.oreAliasRule }}
              </span>
              <span v-if="explanation.gt6Legacy.addonName" class="badge badge-info">
                {{ messages.explorer.badgeAddon }}: {{ explanation.gt6Legacy.addonName }}
              </span>
            </div>

            <div v-if="explanation.gt6Legacy.kbRecord" class="section">
              <div class="section-title">{{ messages.explorer.kbRecordHeading }}</div>
              <table class="kv-table">
                <tbody>
                  <tr>
                    <th>kind / id</th>
                    <td class="mono">
                      {{ explanation.gt6Legacy.kbRecord.kind }} : {{ explanation.gt6Legacy.kbRecord.id }}
                    </td>
                  </tr>
                  <tr>
                    <th>en / zh</th>
                    <td>
                      {{ explanation.gt6Legacy.kbRecord.en }} →
                      <strong>{{ explanation.gt6Legacy.kbRecord.zh }}</strong>
                    </td>
                  </tr>
                  <tr v-if="explanation.gt6Legacy.kbRecord.admission">
                    <th>admission</th>
                    <td>
                      <span
                        class="badge"
                        :class="
                          explanation.gt6Legacy.kbRecord.admission.startsWith('manual:')
                            ? 'badge-warning'
                            : 'badge-success'
                        "
                      >
                        {{ explanation.gt6Legacy.kbRecord.admission }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div v-if="explanation.gt6Legacy.eraDiff" class="section">
              <div class="section-title">{{ messages.explorer.eraDiffHeading }}</div>
              <div v-if="explanation.gt6Legacy.eraDiff.bypassedBook" class="alert alert-info">
                {{ messages.explorer.eraBypassedBookBadge }}
              </div>
              <table v-else class="kv-table">
                <tbody>
                  <tr>
                    <th>Before → After</th>
                    <td>
                      {{ explanation.gt6Legacy.eraDiff.before }} →
                      <strong>{{ explanation.gt6Legacy.eraDiff.after }}</strong>
                    </td>
                  </tr>
                  <tr>
                    <th>Rules</th>
                    <td>
                      {{
                        explanation.gt6Legacy.eraDiff.appliedRules
                          .map((r) => `${r.ruleId}(${r.from}→${r.to})`)
                          .join(', ') || '—'
                      }}
                    </td>
                  </tr>
                  <tr>
                    <th>Protected</th>
                    <td>
                      <span
                        v-for="term in explanation.gt6Legacy.eraDiff.appliedRules.flatMap((r) => r.protectedExcludes)"
                        :key="term"
                        class="badge badge-warning"
                        style="margin-right: 4px"
                      >
                        {{ term }}
                      </span>
                      <span
                        v-if="explanation.gt6Legacy.eraDiff.appliedRules.every((r) => r.protectedExcludes.length === 0)"
                      >
                        —
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div v-if="explanation.gt6Legacy.legacyPatternTrace" class="section">
              <div class="section-title">{{ messages.explorer.patternTraceHeading }}</div>
              <div class="row-wrap" style="margin-bottom: 8px">
                <span
                  v-for="(token, idx) in explanation.gt6Legacy.legacyPatternTrace.tokens"
                  :key="`${token}-${idx}`"
                  class="badge mono"
                >
                  {{ token }}
                </span>
              </div>
              <details class="details-box">
                <summary>
                  {{
                    formatTemplate(messages.explorer.stepsSummary, {
                      count: explanation.gt6Legacy.legacyPatternTrace.steps.length,
                    })
                  }}
                </summary>
                <div class="trace-list">
                  <div
                    v-for="(step, idx) in explanation.gt6Legacy.legacyPatternTrace.steps"
                    :key="idx"
                    class="trace-step"
                  >
                    <div class="trace-head">
                      <span :class="stageBadgeClass(step.stage)">{{ step.stage }}</span>
                      <span class="trace-message">{{ step.message }}</span>
                    </div>
                    <pre v-if="step.data" class="trace-data">{{ JSON.stringify(step.data, null, 2) }}</pre>
                  </div>
                </div>
              </details>
            </div>

            <div v-if="explanation.gt6Legacy.notes.length > 0" class="section">
              <div class="section-title">{{ messages.explorer.notesHeading }}</div>
              <ul class="muted" style="margin: 0; padding-left: 18px">
                <li v-for="(note, idx) in explanation.gt6Legacy.notes" :key="idx">{{ note }}</li>
              </ul>
            </div>
          </template>
        </template>
      </section>
    </div>
  </div>
</template>
