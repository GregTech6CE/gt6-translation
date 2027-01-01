<script setup lang="ts">
  import type { ReplKbSearchResult } from '@gt6tg/runtime';
  import { computed, ref, watch } from 'vue';
  import { useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';

  const { state, kbSearch, attachKbFromGithub } = useRepl();
  const { messages, formatTemplate } = useI18n();
  const attachError = ref('');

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

  const totalPages = computed(() => Math.max(1, Math.ceil((result.value?.total ?? 0) / pageSize)));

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
      void refresh().catch(() => undefined);
    },
    { immediate: true },
  );

  watch(page, () => {
    void refresh().catch(() => undefined);
  });

  watch(query, () => {
    window.clearTimeout(queryTimer);
    queryTimer = window.setTimeout(() => {
      page.value = 1;
      void refresh().catch(() => undefined);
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
          {{ result.total }} records · {{ result.counts.materials }}M / {{ result.counts.glossary }}G /
          {{ result.counts.entities }}E ({{ result.elapsedMs.toFixed(1) }} ms)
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
              <td class="mono">{{ row.id }}</td>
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
              <td class="mono">{{ [...row.keysGt6ce, ...row.keysGt6].join(', ') || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else-if="!loading" class="empty-box">{{ messages.kb.emptyKb }}</div>

      <div v-if="result && result.total > pageSize" class="pager">
        <button type="button" class="btn" :disabled="page <= 1" @click="page--">Prev</button>
        <span class="muted">{{ page }} / {{ totalPages }}</span>
        <button type="button" class="btn" :disabled="page >= totalPages" @click="page++">Next</button>
      </div>
    </template>
  </div>
</template>
