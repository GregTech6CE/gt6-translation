<script setup lang="ts">
  import type { EraProfileId } from '@gt6tg/core';
  import type { ReplEraDiffResult, ReplQueryEntriesResult } from '@gt6tg/runtime';
  import { computed, ref, watch } from 'vue';
  import { resolveLocaleParams, useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';

  const { state, eraDiff, queryEntries } = useRepl();
  const { messages, uiLocale } = useI18n();

  const fromEra = ref<EraProfileId>('mc-1.20.1+');
  const toEra = ref<EraProfileId>('mc-1.7.10');
  const compareRegion = ref('');
  const diffPage = ref(1);
  const diffPageSize = 15;
  const diffResult = ref<ReplEraDiffResult | null>(null);
  const loadingDiff = ref(false);

  const aliasPage = ref(1);
  const aliasPageSize = 15;
  const aliasResult = ref<ReplQueryEntriesResult | null>(null);
  const loadingAlias = ref(false);

  const eraOptions: EraProfileId[] = ['mc-1.7.10', 'mc-1.12.2', 'mc-1.20.1+'];

  const diffTotalPages = computed(() => Math.max(1, Math.ceil((diffResult.value?.total ?? 0) / diffPageSize)));
  const aliasTotalPages = computed(() => Math.max(1, Math.ceil((aliasResult.value?.total ?? 0) / aliasPageSize)));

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
        enabledAddons: [...state.enabledAddons],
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
        enabledAddons: [...state.enabledAddons],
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
      void refreshDiff().catch(() => undefined);
      void refreshAliases().catch(() => undefined);
    },
    { immediate: true },
  );

  watch(diffPage, () => {
    void refreshDiff().catch(() => undefined);
  });
  watch(aliasPage, () => {
    void refreshAliases().catch(() => undefined);
  });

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
            <option value="">zh_cn (Era Compare)</option>
            <option value="zh_tw">zh_tw (regionVariants)</option>
          </select>
        </div>
        <button type="button" class="btn btn-primary" :disabled="loadingDiff" @click="refreshDiff">
          {{ messages.eraAliases.runDiffBtn }}
        </button>
        <span v-if="diffResult" class="muted">
          {{ diffResult.total }} diff · {{ diffResult.protectedCount }} protected ({{ diffResult.elapsedMs.toFixed(1) }}
          ms)
        </span>
      </div>

      <div v-if="diffResult && diffResult.items.length > 0" class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>{{ messages.eraAliases.colKey }}</th>
              <th>{{ messages.eraAliases.colBefore }}</th>
              <th>{{ messages.eraAliases.colAfter }}</th>
              <th>{{ messages.eraAliases.colRules }}</th>
              <th>{{ messages.eraAliases.colProtected }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in diffResult.items" :key="row.key">
              <td class="mono">{{ row.key }}</td>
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
      <div v-else class="empty-box">{{ messages.eraAliases.emptyDiff }}</div>

      <div v-if="diffResult && diffResult.total > diffPageSize" class="pager">
        <button type="button" class="btn" :disabled="diffPage <= 1" @click="diffPage--">Prev</button>
        <span class="muted">{{ diffPage }} / {{ diffTotalPages }}</span>
        <button type="button" class="btn" :disabled="diffPage >= diffTotalPages" @click="diffPage++">Next</button>
      </div>
    </section>

    <!-- Special Form Aliases -->
    <section class="card">
      <div class="card-header">
        <span class="card-title">{{ messages.eraAliases.aliasSectionTitle }}</span>
      </div>
      <p class="muted card-desc">{{ messages.eraAliases.aliasSectionDesc }}</p>

      <div v-if="aliasResult && aliasResult.items.length > 0" class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>{{ messages.explorer.colKey }}</th>
              <th>{{ messages.explorer.colEn }}</th>
              <th>{{ messages.explorer.colOutput }}</th>
              <th>{{ messages.explorer.colRule }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in aliasResult.items" :key="row.key">
              <td class="mono">{{ row.key }}</td>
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

      <div v-if="aliasResult && aliasResult.total > aliasPageSize" class="pager">
        <button type="button" class="btn" :disabled="aliasPage <= 1" @click="aliasPage--">Prev</button>
        <span class="muted">{{ aliasPage }} / {{ aliasTotalPages }}</span>
        <button type="button" class="btn" :disabled="aliasPage >= aliasTotalPages" @click="aliasPage++">Next</button>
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
