<script setup lang="ts">
  import type { ReplKbSearchResult } from '@gt6tg/runtime';
  import { computed, ref, watch } from 'vue';
  import { useInfiniteSentinel } from '../composables/useInfiniteSentinel';
  import { useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';

  type KbSearchItem = ReplKbSearchResult['items'][number];

  const { state, kbSearch, attachKbFromGithub } = useRepl();
  const { messages, formatTemplate } = useI18n();
  const attachError = ref('');

  const query = ref('');
  const kind = ref<'all' | 'material' | 'glossary' | 'entity'>('all');
  const onlyAliasOrSpecial = ref(false);
  const onlyManual = ref(false);
  const page = ref(1);
  const pageSize = 40;

  const result = ref<ReplKbSearchResult | null>(null);
  const loadedItems = ref<KbSearchItem[]>([]);
  const loading = ref(false);
  const loadingMore = ref(false);
  const attaching = ref(false);
  const sentinelRef = ref<HTMLElement | null>(null);

  let queryTimer: number | undefined;
  let requestSeq = 0;

  const hasMore = computed(() => loadedItems.value.length < (result.value?.total ?? 0));

  async function fetchChunk(targetPage: number, append: boolean): Promise<void> {
    if (state.status !== 'ready') return;
    if (append && (loading.value || loadingMore.value || !hasMore.value)) return;
    const seq = ++requestSeq;
    if (append) loadingMore.value = true;
    else loading.value = true;
    try {
      const res = await kbSearch({
        query: query.value.trim() || undefined,
        kind: kind.value,
        onlyAliasOrSpecial: onlyAliasOrSpecial.value,
        page: targetPage,
        pageSize,
      });
      if (seq !== requestSeq) return;
      result.value = res;
      page.value = targetPage;
      if (append) {
        const existing = new Set(loadedItems.value.map((item) => `${item.kind}:${item.id}`));
        const nextItems = res.items.filter((item) => !existing.has(`${item.kind}:${item.id}`));
        loadedItems.value = [...loadedItems.value, ...nextItems];
      } else {
        loadedItems.value = res.items;
      }
    } finally {
      if (seq === requestSeq) {
        loading.value = false;
        loadingMore.value = false;
      }
    }
  }

  function resetAndLoad(): void {
    void fetchChunk(1, false).catch(() => undefined);
  }

  function loadMore(): void {
    if (!hasMore.value || loading.value || loadingMore.value) return;
    void fetchChunk(page.value + 1, true).catch(() => undefined);
  }

  function scrollToTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  useInfiniteSentinel(
    sentinelRef,
    () => state.status === 'ready' && hasMore.value && !loading.value && !loadingMore.value,
    loadMore,
  );

  const displayedItems = computed(() => {
    if (!onlyManual.value) return loadedItems.value;
    return loadedItems.value.filter((item) => item.admission?.startsWith('manual:'));
  });

  watch(
    () => [state.status, state.datasetVersion, kind.value, onlyAliasOrSpecial.value],
    () => {
      resetAndLoad();
    },
    { immediate: true },
  );

  watch(query, () => {
    window.clearTimeout(queryTimer);
    queryTimer = window.setTimeout(() => {
      resetAndLoad();
    }, 180);
  });

  async function fetchKbNow(): Promise<void> {
    attaching.value = true;
    attachError.value = '';
    try {
      await attachKbFromGithub();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      attachError.value = formatTemplate(messages.value.sources.fetchFailed, { error: detail });
    } finally {
      attaching.value = false;
    }
  }
</script>

<template>
  <div class="page">
    <div v-if="state.summary && !state.summary.kb.loaded" class="alert alert-info section">
      <div>
        <div class="alert-title">{{ messages.kb.unboundTitle }}</div>
        <div>{{ messages.kb.unboundDesc }}</div>
        <div v-if="attachError" style="margin-top: 6px; color: #b91c1c">{{ attachError }}</div>
        <button
          type="button"
          class="btn btn-primary"
          style="margin-top: 10px"
          :disabled="attaching"
          @click="fetchKbNow"
        >
          {{ messages.kb.fetchKbNowBtn }}
        </button>
      </div>
    </div>

    <template v-else>
      <div class="toolbar">
        <input
          v-model="query"
          type="search"
          class="text-input"
          style="width: 300px"
          :placeholder="messages.kb.searchPlaceholder"
        />
        <div class="seg-group" role="group" :aria-label="messages.kb.colKind">
          <button type="button" class="seg-btn" :aria-pressed="kind === 'all'" @click="kind = 'all'">
            {{ messages.kb.domainAll }}
          </button>
          <button type="button" class="seg-btn" :aria-pressed="kind === 'material'" @click="kind = 'material'">
            {{ messages.kb.domainMaterial }}
          </button>
          <button type="button" class="seg-btn" :aria-pressed="kind === 'glossary'" @click="kind = 'glossary'">
            {{ messages.kb.domainGlossary }}
          </button>
          <button type="button" class="seg-btn" :aria-pressed="kind === 'entity'" @click="kind = 'entity'">
            {{ messages.kb.domainEntity }}
          </button>
        </div>
        <label class="check-pill">
          <input v-model="onlyAliasOrSpecial" type="checkbox" />
          <span>{{ messages.kb.onlyAliasesToggle }}</span>
        </label>
        <label class="check-pill">
          <input v-model="onlyManual" type="checkbox" />
          <span>{{ messages.kb.onlyManualToggle }}</span>
        </label>
        <span v-if="result" class="muted">
          {{
            formatTemplate(messages.kb.recordSummary, {
              total: result.total,
              m: result.counts.materials,
              g: result.counts.glossary,
              e: result.counts.entities,
              ms: result.elapsedMs.toFixed(1),
            })
          }}
        </span>
      </div>

      <div v-if="displayedItems.length > 0" class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>{{ messages.kb.colKind }}</th>
              <th>{{ messages.kb.colId }}</th>
              <th>{{ messages.kb.colEn }}</th>
              <th>{{ messages.kb.colZh }}</th>
              <th>{{ messages.kb.colMeta }}</th>
              <th>{{ messages.kb.colKeys }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in displayedItems" :key="`${row.kind}:${row.id}`">
              <td>
                <span
                  class="badge"
                  :class="row.kind === 'material' ? 'badge-info' : row.kind === 'glossary' ? 'badge-success' : ''"
                >
                  {{ row.kind }}
                </span>
              </td>
              <td class="mono key-cell">{{ row.id }}</td>
              <td>{{ row.en }}</td>
              <td>
                <strong>{{ row.zh }}</strong>
              </td>
              <td>
                <div class="row-wrap">
                  <span
                    v-if="row.admission"
                    class="badge"
                    :class="row.admission.startsWith('manual:') ? 'badge-warning' : ''"
                  >
                    {{ row.admission }}
                  </span>
                  <span v-if="row.ja" class="badge badge-info">ja: {{ row.ja }}</span>
                  <template v-if="row.regionVariants">
                    <span v-for="(val, reg) in row.regionVariants" :key="reg" class="badge badge-success">
                      {{ reg }}: {{ val }}
                    </span>
                  </template>
                  <span v-if="row.pattern" class="mono">{{ row.pattern }}</span>
                  <span v-if="row.dedupSuffix && row.dedupSuffix.length > 0" class="badge badge-warning">
                    dedup:{{ row.dedupSuffix.join('/') }}
                  </span>
                </div>
              </td>
              <td class="mono key-cell">{{ [...row.keysGt6ce, ...row.keysGt6].join(', ') || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else-if="!loading" class="empty-box">{{ messages.kb.emptyKb }}</div>

      <div v-if="result && result.total > 0" ref="sentinelRef" class="infinite-footer">
        <span class="muted">
          {{
            hasMore
              ? formatTemplate(messages.list.loadedSummary, {
                  loaded: loadedItems.length,
                  total: result.total,
                })
              : formatTemplate(messages.list.allLoaded, { total: result.total })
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
    </template>
  </div>
</template>
