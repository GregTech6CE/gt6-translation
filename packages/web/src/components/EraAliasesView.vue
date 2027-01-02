<script setup lang="ts">
  import type { EraProfileId } from '@gt6tg/core';
  import type { ReplEntryRow, ReplEraDiffResult, ReplQueryEntriesResult } from '@gt6tg/runtime';
  import { computed, ref, watch } from 'vue';
  import { useInfiniteSentinel } from '../composables/useInfiniteSentinel';
  import { resolveLocaleParams, useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';

  type EraDiffItem = ReplEraDiffResult['items'][number];

  const { state, eraDiff, queryEntries } = useRepl();
  const { messages, uiLocale, formatTemplate } = useI18n();

  const fromEra = ref<EraProfileId>('mc-1.20.1+');
  const toEra = ref<EraProfileId>('mc-1.7.10');
  const compareRegion = ref('');
  const diffPage = ref(1);
  const diffPageSize = 30;
  const diffResult = ref<ReplEraDiffResult | null>(null);
  const diffItems = ref<EraDiffItem[]>([]);
  const loadingDiff = ref(false);
  const loadingMoreDiff = ref(false);
  const diffSentinelRef = ref<HTMLElement | null>(null);

  const aliasPage = ref(1);
  const aliasPageSize = 30;
  const aliasResult = ref<ReplQueryEntriesResult | null>(null);
  const aliasItems = ref<ReplEntryRow[]>([]);
  const loadingAlias = ref(false);
  const loadingMoreAlias = ref(false);
  const aliasSentinelRef = ref<HTMLElement | null>(null);

  let diffSeq = 0;
  let aliasSeq = 0;

  const eraOptions: EraProfileId[] = ['mc-1.7.10', 'mc-1.12.2', 'mc-1.20.1+'];

  const hasMoreDiff = computed(() => diffItems.value.length < (diffResult.value?.total ?? 0));
  const hasMoreAlias = computed(() => aliasItems.value.length < (aliasResult.value?.total ?? 0));

  async function fetchDiffChunk(targetPage: number, append: boolean): Promise<void> {
    if (state.status !== 'ready') return;
    if (append && (loadingDiff.value || loadingMoreDiff.value || !hasMoreDiff.value)) return;
    const seq = ++diffSeq;
    if (append) loadingMoreDiff.value = true;
    else loadingDiff.value = true;
    try {
      const res = await eraDiff({
        target: state.target,
        fromEra: fromEra.value,
        toEra: toEra.value,
        locale: 'zh_cn',
        compareRegion: compareRegion.value || undefined,
        enabledAddons: [...state.enabledAddons],
        page: targetPage,
        pageSize: diffPageSize,
      });
      if (seq !== diffSeq) return;
      diffResult.value = res;
      diffPage.value = targetPage;
      if (append) {
        const existing = new Set(diffItems.value.map((item) => item.key));
        diffItems.value = [...diffItems.value, ...res.items.filter((item) => !existing.has(item.key))];
      } else {
        diffItems.value = res.items;
      }
    } finally {
      if (seq === diffSeq) {
        loadingDiff.value = false;
        loadingMoreDiff.value = false;
      }
    }
  }

  async function fetchAliasChunk(targetPage: number, append: boolean): Promise<void> {
    if (state.status !== 'ready') return;
    if (append && (loadingAlias.value || loadingMoreAlias.value || !hasMoreAlias.value)) return;
    const seq = ++aliasSeq;
    if (append) loadingMoreAlias.value = true;
    else loadingAlias.value = true;
    try {
      const loc = resolveLocaleParams(state.locale);
      const res = await queryEntries({
        target: state.target,
        locale: loc.locale,
        region: loc.region,
        era: state.era,
        enabledAddons: [...state.enabledAddons],
        onlySpecialAlias: true,
        page: targetPage,
        pageSize: aliasPageSize,
      });
      if (seq !== aliasSeq) return;
      aliasResult.value = res;
      aliasPage.value = targetPage;
      if (append) {
        const existing = new Set(aliasItems.value.map((item) => item.key));
        aliasItems.value = [...aliasItems.value, ...res.items.filter((item) => !existing.has(item.key))];
      } else {
        aliasItems.value = res.items;
      }
    } finally {
      if (seq === aliasSeq) {
        loadingAlias.value = false;
        loadingMoreAlias.value = false;
      }
    }
  }

  function refreshDiff(): void {
    void fetchDiffChunk(1, false).catch(() => undefined);
  }

  function loadMoreDiff(): void {
    if (!hasMoreDiff.value || loadingDiff.value || loadingMoreDiff.value) return;
    void fetchDiffChunk(diffPage.value + 1, true).catch(() => undefined);
  }

  function loadMoreAlias(): void {
    if (!hasMoreAlias.value || loadingAlias.value || loadingMoreAlias.value) return;
    void fetchAliasChunk(aliasPage.value + 1, true).catch(() => undefined);
  }

  useInfiniteSentinel(
    diffSentinelRef,
    () => state.status === 'ready' && hasMoreDiff.value && !loadingDiff.value && !loadingMoreDiff.value,
    loadMoreDiff,
  );
  useInfiniteSentinel(
    aliasSentinelRef,
    () => state.status === 'ready' && hasMoreAlias.value && !loadingAlias.value && !loadingMoreAlias.value,
    loadMoreAlias,
  );

  watch(
    () => [state.status, state.datasetVersion, state.target, state.locale, state.era, state.enabledAddons.join(',')],
    () => {
      void fetchDiffChunk(1, false).catch(() => undefined);
      void fetchAliasChunk(1, false).catch(() => undefined);
    },
    { immediate: true },
  );

  function toggleAddon(addonId: string, event: Event): void {
    const enabled = (event.target as HTMLInputElement).checked;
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
</script>

<template>
  <div class="page stack">
    <!-- Era & Region Diff -->
    <section class="card">
      <div class="card-header">
        <span class="card-title">{{ messages.eraAliases.eraSectionTitle }}</span>
      </div>
      <p class="muted card-desc">{{ messages.eraAliases.eraSectionDesc }}</p>

      <div class="toolbar">
        <div class="control-group">
          <label class="control-label" for="era-from">{{ messages.eraAliases.fromEraLabel }}</label>
          <select id="era-from" v-model="fromEra" class="select-input">
            <option v-for="e in eraOptions" :key="e" :value="e">{{ e }}</option>
          </select>
        </div>
        <div class="control-group">
          <label class="control-label" for="era-to">{{ messages.eraAliases.toEraLabel }}</label>
          <select id="era-to" v-model="toEra" class="select-input">
            <option v-for="e in eraOptions" :key="e" :value="e">{{ e }}</option>
          </select>
        </div>
        <div class="control-group">
          <label class="control-label" for="era-region">{{ messages.eraAliases.compareLocaleLabel }}</label>
          <select id="era-region" v-model="compareRegion" class="select-input">
            <option value="">{{ messages.eraAliases.compareOptionEra }}</option>
            <option value="zh_tw">{{ messages.eraAliases.compareOptionTw }}</option>
          </select>
        </div>
        <button type="button" class="btn btn-primary" :disabled="loadingDiff" @click="refreshDiff">
          {{ messages.eraAliases.runDiffBtn }}
        </button>
        <span v-if="diffResult" class="muted">
          {{
            formatTemplate(messages.eraAliases.diffSummary, {
              total: diffResult.total,
              protected: diffResult.protectedCount,
              ms: diffResult.elapsedMs.toFixed(1),
            })
          }}
        </span>
      </div>

      <div v-if="diffItems.length > 0" class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th class="col-key">{{ messages.eraAliases.colKey }}</th>
              <th>{{ messages.eraAliases.colBefore }}</th>
              <th>{{ messages.eraAliases.colAfter }}</th>
              <th>{{ messages.eraAliases.colRules }}</th>
              <th>{{ messages.eraAliases.colProtected }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in diffItems" :key="row.key">
              <td class="mono key-cell">{{ row.key }}</td>
              <td>{{ row.fromValue }}</td>
              <td>
                <strong>{{ row.toValue }}</strong>
              </td>
              <td>
                <div class="row-wrap">
                  <span v-for="rule in row.appliedRuleIds" :key="rule" class="badge badge-warning">{{ rule }}</span>
                </div>
              </td>
              <td>
                <div v-if="row.protectedExcludes.length > 0" class="row-wrap">
                  <span v-for="term in row.protectedExcludes" :key="term" class="badge badge-success">{{ term }}</span>
                </div>
                <span v-else class="muted">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else-if="!loadingDiff" class="empty-box">{{ messages.eraAliases.emptyDiff }}</div>

      <div v-if="diffResult && diffResult.total > 0" ref="diffSentinelRef" class="infinite-footer">
        <span class="muted">
          {{
            hasMoreDiff
              ? formatTemplate(messages.list.loadedSummary, {
                  loaded: diffItems.length,
                  total: diffResult.total,
                })
              : formatTemplate(messages.list.allLoaded, { total: diffResult.total })
          }}
        </span>
        <span v-if="loadingMoreDiff" class="muted">{{ messages.list.loadingMore }}</span>
        <span v-else-if="hasMoreDiff" class="muted">{{ messages.list.scrollHint }}</span>
        <button v-if="hasMoreDiff" type="button" class="btn" :disabled="loadingMoreDiff" @click="loadMoreDiff">
          {{ messages.list.loadMoreBtn }}
        </button>
      </div>
    </section>

    <!-- Special Form Aliases -->
    <section class="card">
      <div class="card-header">
        <span class="card-title">{{ messages.eraAliases.aliasSectionTitle }}</span>
      </div>
      <p class="muted card-desc">{{ messages.eraAliases.aliasSectionDesc }}</p>

      <div v-if="aliasItems.length > 0" class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th class="col-key">{{ messages.explorer.colKey }}</th>
              <th>{{ messages.explorer.colEn }}</th>
              <th>{{ messages.explorer.colOutput }}</th>
              <th>{{ messages.explorer.colRule }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in aliasItems" :key="row.key">
              <td class="mono key-cell">{{ row.key }}</td>
              <td>{{ row.en }}</td>
              <td>
                <strong>{{ row.value }}</strong>
              </td>
              <td>
                <span class="badge badge-success">{{ row.ruleId }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else-if="!loadingAlias" class="empty-box">{{ messages.explorer.emptyTable }}</div>

      <div v-if="aliasResult && aliasResult.total > 0" ref="aliasSentinelRef" class="infinite-footer">
        <span class="muted">
          {{
            hasMoreAlias
              ? formatTemplate(messages.list.loadedSummary, {
                  loaded: aliasItems.length,
                  total: aliasResult.total,
                })
              : formatTemplate(messages.list.allLoaded, { total: aliasResult.total })
          }}
        </span>
        <span v-if="loadingMoreAlias" class="muted">{{ messages.list.loadingMore }}</span>
        <span v-else-if="hasMoreAlias" class="muted">{{ messages.list.scrollHint }}</span>
        <button v-if="hasMoreAlias" type="button" class="btn" :disabled="loadingMoreAlias" @click="loadMoreAlias">
          {{ messages.list.loadMoreBtn }}
        </button>
      </div>
    </section>

    <!-- Third-Party Addons -->
    <section v-if="state.summary && state.summary.gt6Legacy.addons.length > 0" class="card">
      <div class="card-header">
        <span class="card-title">{{ messages.eraAliases.addonImpactTitle }}</span>
      </div>
      <p class="muted card-desc">{{ messages.eraAliases.addonImpactDesc }}</p>
      <div class="stat-grid">
        <div v-for="addon in state.summary.gt6Legacy.addons" :key="addon.id" class="card">
          <div class="card-header">
            <span class="card-title">{{ addonTitle(addon) }}</span>
            <label class="check-pill">
              <input
                type="checkbox"
                :checked="state.enabledAddons.includes(addon.id)"
                @change="toggleAddon(addon.id, $event)"
              />
              <span>
                {{
                  state.enabledAddons.includes(addon.id)
                    ? messages.eraAliases.addonEnabled
                    : messages.eraAliases.addonDisabled
                }}
              </span>
            </label>
          </div>
          <div class="row-wrap">
            <span class="badge">{{ addon.entryCount }} {{ messages.eraAliases.addonEntries }}</span>
            <span class="badge badge-info">eraNormalize={{ addon.eraNormalize ? 'on' : 'off' }}</span>
          </div>
          <div v-if="addon.notes" class="muted" style="margin-top: 6px">{{ addon.notes }}</div>
        </div>
      </div>
    </section>
  </div>
</template>
