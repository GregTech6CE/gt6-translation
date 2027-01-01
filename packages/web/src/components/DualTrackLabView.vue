<script setup lang="ts">
  import type { TraceStage } from '@gt6tg/core';
  import type { ReplExplainEntryResult, ReplLegacyCompareResult } from '@gt6tg/runtime';
  import { ref } from 'vue';
  import { resolveLocaleParams, useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';
  import NameExprTree from './NameExprTree.vue';

  const { state, explainEntry, legacyCompare } = useRepl();
  const { messages } = useI18n();

  // Track A: GT6CE NameExpr live evaluator
  const cePrefix = ref('dust');
  const ceMaterial = ref('oak');
  const ceHost = ref('');
  const ceResult = ref<ReplExplainEntryResult | null>(null);
  const ceLoading = ref(false);

  const cePrefixOptions = ['dust', 'ingot', 'plate', 'stick', 'wireFine', 'ore', 'oreSmall', 'rockGt', 'blockDust'];

  const ceHostOptions = [
    { label: 'netherrack (下界岩)', value: 'netherrack' },
    { label: 'end_stone (末地石)', value: 'end_stone' },
    { label: 'gravel (沙砾)', value: 'gravel' },
    { label: 'stone_granite_black (黑花岗岩)', value: 'stone_granite_black' },
    { label: 'andesite (安山岩)', value: 'andesite' },
  ];

  const cePresets = [
    { label: 'dust + oak (wood domain)', prefix: 'dust', material: 'oak', host: '' },
    { label: 'plate + rubber (polymer)', prefix: 'plate', material: 'rubber', host: '' },
    { label: 'ore + pyrite (.ore alias → Gold)', prefix: 'ore', material: 'pyrite', host: '' },
    { label: 'ore + hematite (zh dedup vs ja 0-dedup)', prefix: 'ore', material: 'hematite', host: 'netherrack' },
    { label: 'rockGt + talc (.rock alias → Soapstone)', prefix: 'rockGt', material: 'talc', host: '' },
  ];

  // Track B vs Track A: GT6 1.7.10 single-entry sandbox
  const gt6Key = ref('S:gt.multitileentity.10001');
  const gt6Value = ref('Iron Crucible');
  const gt6Result = ref<ReplExplainEntryResult | null>(null);
  const gt6Loading = ref(false);

  const gt6Presets = [
    { label: 'Iron Crucible (Pass 3 Pattern)', key: 'S:gt.multitileentity.10001', value: 'Iron Crucible' },
    { label: 'Netherite Ingot (Era Protected)', key: 'S:oredict.ingotNetherite', value: 'Netherite Ingot' },
    {
      label: 'Nether Hematite Ore (Dedup + Era)',
      key: 'S:oredict.oreNetherrackHematite',
      value: 'Nether Hematite Ore',
    },
    { label: 'Wheat Flour (Dust Special Stem)', key: 'S:oredict.dustWheat', value: 'Wheat Flour' },
    { label: 'Cardboard (Exact Override)', key: 'S:oredict.platePaper', value: 'Cardboard' },
    { label: 'Fine Copper Wire (KB vs Pattern)', key: 'S:oredict.wireFineCopper', value: 'Fine Copper Wire' },
  ];

  const compareResult = ref<ReplLegacyCompareResult | null>(null);
  const comparing = ref(false);

  async function runGt6ce(): Promise<void> {
    if (!ceMaterial.value.trim()) return;
    ceLoading.value = true;
    try {
      const loc = resolveLocaleParams(state.locale);
      const matPascal = ceMaterial.value.trim().replace(/^./, (c) => c.toUpperCase());
      const syntheticKey = ceHost.value
        ? `oredict.ore${ceHost.value.replace(/^./, (c) => c.toUpperCase())}${matPascal}`
        : `oredict.${cePrefix.value}${matPascal}`;
      ceResult.value = await explainEntry({
        target: 'gt6ce',
        key: syntheticKey,
        locale: loc.locale,
        region: loc.region,
        era: state.era,
        gt6cePrefix: cePrefix.value,
        gt6ceMaterialId: ceMaterial.value.trim().toLowerCase(),
        gt6ceHostId: ceHost.value || undefined,
        compareLocales: ['en_us', 'zh_cn', 'ja_jp'],
      });
    } finally {
      ceLoading.value = false;
    }
  }

  async function runGt6(): Promise<void> {
    if (!gt6Key.value.trim()) return;
    gt6Loading.value = true;
    try {
      const loc = resolveLocaleParams(state.locale);
      gt6Result.value = await explainEntry({
        target: 'gt6-legacy',
        key: gt6Key.value.trim(),
        value: gt6Value.value.trim() || undefined,
        locale: loc.locale,
        region: loc.region,
        era: state.era,
        enabledAddons: [...state.enabledAddons],
        includeLegacyPatternTrace: true,
      });
    } finally {
      gt6Loading.value = false;
    }
  }

  async function runEngineCompare(): Promise<void> {
    comparing.value = true;
    try {
      compareResult.value = await legacyCompare({
        engines: ['pattern', 'stream', 'forward', 'auto'],
        maxKeys: 1000,
      });
    } finally {
      comparing.value = false;
    }
  }

  function applyCePreset(preset: (typeof cePresets)[number]): void {
    cePrefix.value = preset.prefix;
    ceMaterial.value = preset.material;
    ceHost.value = preset.host;
    void runGt6ce().catch(() => undefined);
  }

  function applyGt6Preset(preset: (typeof gt6Presets)[number]): void {
    gt6Key.value = preset.key;
    gt6Value.value = preset.value;
    void runGt6().catch(() => undefined);
  }

  function stageBadgeClass(stage: TraceStage): string {
    if (stage === 'reject') return 'badge badge-error';
    if (stage === 'lex' || stage === 'reduce' || stage === 'emit') return 'badge badge-success';
    if (stage === 'select' || stage === 'fallback') return 'badge badge-warning';
    return 'badge badge-info';
  }
</script>

<template>
  <div class="page stack">
    <!-- Track A: GT6CE NameExpr Live Evaluator -->
    <section class="card">
      <div class="card-header">
        <span class="card-title">{{ messages.lab.gt6ceCardTitle }}</span>
      </div>
      <p class="muted card-desc">{{ messages.lab.gt6ceCardDesc }}</p>

      <div class="toolbar">
        <span class="muted">{{ messages.lab.presetsLabel }}:</span>
        <button
          v-for="preset in cePresets"
          :key="preset.label"
          type="button"
          class="badge badge-btn"
          @click="applyCePreset(preset)"
        >
          {{ preset.label }}
        </button>
      </div>

      <div class="form-grid-3 section">
        <div>
          <label class="field-label" for="lab-ce-prefix">{{ messages.lab.prefixLabel }}</label>
          <select id="lab-ce-prefix" v-model="cePrefix" class="select-input" style="width: 100%">
            <option v-for="p in cePrefixOptions" :key="p" :value="p">{{ p }}</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="lab-ce-mat">{{ messages.lab.materialLabel }}</label>
          <input
            id="lab-ce-mat"
            v-model="ceMaterial"
            type="text"
            class="text-input"
            style="width: 100%"
            placeholder="iron / oak / pyrite / hematite"
          />
        </div>
        <div>
          <label class="field-label" for="lab-ce-host">{{ messages.lab.hostLabel }}</label>
          <select id="lab-ce-host" v-model="ceHost" class="select-input" style="width: 100%">
            <option value="">{{ messages.lab.hostNone }}</option>
            <option v-for="h in ceHostOptions" :key="h.value" :value="h.value">{{ h.label }}</option>
          </select>
        </div>
        <div>
          <button type="button" class="btn btn-primary" :disabled="ceLoading" @click="runGt6ce">
            {{ messages.lab.runGt6ceBtn }}
          </button>
        </div>
      </div>

      <template v-if="ceResult?.gt6ce">
        <table class="kv-table section">
          <tbody>
            <tr v-for="cmp in ceResult.gt6ce.localeComparisons" :key="cmp.locale">
              <th class="mono">{{ cmp.locale }}</th>
              <td>
                <strong>{{ cmp.value ?? '—' }}</strong>
                <span class="badge" :class="cmp.autoDedupEnabled ? 'badge-info' : ''" style="margin-left: 6px">
                  dedup={{ cmp.autoDedupEnabled ? 'on' : 'off' }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <NameExprTree v-if="ceResult.gt6ce.nameExprTrace" :node="ceResult.gt6ce.nameExprTrace" />
      </template>
    </section>

    <!-- Track B vs Track A: GT6 1.7.10 Single Entry Sandbox -->
    <section class="card">
      <div class="card-header">
        <span class="card-title">{{ messages.lab.gt6CardTitle }}</span>
      </div>
      <p class="muted card-desc">{{ messages.lab.gt6CardDesc }}</p>

      <div class="toolbar">
        <span class="muted">{{ messages.lab.presetsLabel }}:</span>
        <button
          v-for="preset in gt6Presets"
          :key="preset.label"
          type="button"
          class="badge badge-btn"
          @click="applyGt6Preset(preset)"
        >
          {{ preset.label }}
        </button>
      </div>

      <div class="form-grid-3 section">
        <div>
          <label class="field-label" for="lab-gt6-key">{{ messages.lab.keyLabel }}</label>
          <input
            id="lab-gt6-key"
            v-model="gt6Key"
            type="text"
            class="text-input"
            style="width: 100%"
            placeholder="S:oredict.ingotIron"
          />
        </div>
        <div>
          <label class="field-label" for="lab-gt6-val">{{ messages.lab.enValueLabel }}</label>
          <input
            id="lab-gt6-val"
            v-model="gt6Value"
            type="text"
            class="text-input"
            style="width: 100%"
            placeholder="Iron Ingot"
          />
        </div>
        <div>
          <button type="button" class="btn btn-primary" :disabled="gt6Loading" @click="runGt6">
            {{ messages.lab.runGt6Btn }}
          </button>
        </div>
      </div>

      <div v-if="gt6Result?.gt6Legacy" class="split-workbench section">
        <div class="card">
          <div class="card-header">
            <span class="card-title">{{ messages.lab.kbPipelineResult }}</span>
          </div>
          <table class="kv-table">
            <tbody>
              <tr>
                <th>{{ messages.explorer.finalOutput }}</th>
                <td>
                  <strong>{{ gt6Result.gt6Legacy.finalValue }}</strong>
                </td>
              </tr>
              <tr>
                <th>Layer</th>
                <td>
                  <span class="badge badge-success">{{ gt6Result.gt6Legacy.layer }}</span>
                </td>
              </tr>
              <tr>
                <th>{{ messages.explorer.ruleIdLabel }}</th>
                <td class="mono">{{ gt6Result.gt6Legacy.ruleId }}</td>
              </tr>
              <tr>
                <th>{{ messages.explorer.entryKindLabel }}</th>
                <td>
                  <span class="badge" :class="gt6Result.gt6Legacy.entryKind === 'batch' ? 'badge-info' : ''">
                    {{ gt6Result.gt6Legacy.entryKind }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="gt6Result.gt6Legacy.eraDiff" class="section muted">
            Era ({{ gt6Result.gt6Legacy.era }}): {{ gt6Result.gt6Legacy.eraDiff.before }} →
            <strong>{{ gt6Result.gt6Legacy.eraDiff.after }}</strong>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <span class="card-title">{{ messages.lab.legacyPatternResult }}</span>
          </div>
          <template v-if="gt6Result.gt6Legacy.legacyPatternTrace">
            <div class="toolbar">
              <span class="muted">{{ messages.lab.tokensLabel }}:</span>
              <span
                v-for="(tok, idx) in gt6Result.gt6Legacy.legacyPatternTrace.tokens"
                :key="`${tok}-${idx}`"
                class="badge mono"
              >
                {{ tok }}
              </span>
            </div>
            <table v-if="gt6Result.gt6Legacy.legacyPatternTrace.selected" class="kv-table section">
              <tbody>
                <tr>
                  <th>{{ messages.lab.selectedLabel }}</th>
                  <td>
                    <strong>{{ gt6Result.gt6Legacy.legacyPatternTrace.selected.target }}</strong>
                  </td>
                </tr>
                <tr>
                  <th>namespace</th>
                  <td class="mono">{{ gt6Result.gt6Legacy.legacyPatternTrace.selected.namespace }}</td>
                </tr>
                <tr>
                  <th>generator</th>
                  <td>{{ gt6Result.gt6Legacy.legacyPatternTrace.selected.generator }}</td>
                </tr>
                <tr>
                  <th>candidates</th>
                  <td>{{ gt6Result.gt6Legacy.legacyPatternTrace.candidates.length }}</td>
                </tr>
              </tbody>
            </table>
            <details class="details-box" open>
              <summary>
                {{ messages.lab.stepsLabel }} ({{ gt6Result.gt6Legacy.legacyPatternTrace.steps.length }})
              </summary>
              <div class="trace-list">
                <div v-for="(step, idx) in gt6Result.gt6Legacy.legacyPatternTrace.steps" :key="idx" class="trace-step">
                  <div class="trace-head">
                    <span :class="stageBadgeClass(step.stage)">{{ step.stage }}</span>
                    <span class="trace-message">{{ step.message }}</span>
                  </div>
                  <pre v-if="step.data" class="trace-data">{{ JSON.stringify(step.data, null, 2) }}</pre>
                </div>
              </div>
            </details>
          </template>
          <div v-else class="alert alert-warning">{{ messages.lab.legacyConfigMissing }}</div>
        </div>
      </div>
    </section>

    <!-- In-Worker Legacy Engine Micro-Comparison -->
    <section class="card">
      <div class="card-header">
        <span class="card-title">{{ messages.lab.engineCompareTitle }}</span>
      </div>
      <p class="muted card-desc">{{ messages.lab.engineCompareDesc }}</p>
      <div class="toolbar">
        <button
          type="button"
          class="btn btn-primary"
          :disabled="!state.summary?.gt6Legacy.hasLegacyConfig || comparing"
          @click="runEngineCompare"
        >
          {{ messages.lab.runCompareBtn }}
        </button>
        <span v-if="compareResult" class="muted">
          {{ compareResult.sourceKeys }} keys · {{ compareResult.elapsedMs.toFixed(1) }} ms ·
          <span class="badge" :class="compareResult.allOutputsIdentical ? 'badge-success' : 'badge-error'">
            {{ compareResult.allOutputsIdentical ? 'ALL IDENTICAL' : 'MISMATCH' }}
          </span>
        </span>
      </div>

      <div v-if="!state.summary?.gt6Legacy.hasLegacyConfig" class="alert alert-info">
        {{ messages.lab.legacyConfigMissing }}
      </div>

      <div v-if="compareResult" class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>{{ messages.lab.colEngine }}</th>
              <th>{{ messages.lab.colCompileMs }}</th>
              <th>{{ messages.lab.colMatchMs }}</th>
              <th>{{ messages.lab.colTotalMs }}</th>
              <th>{{ messages.lab.colMatched }}</th>
              <th>{{ messages.lab.colUnknown }}</th>
              <th>{{ messages.lab.colHash }}</th>
              <th>{{ messages.lab.colParity }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in compareResult.runs" :key="row.engine">
              <td>{{ row.resolvedEngine !== row.engine ? `${row.engine} → ${row.resolvedEngine}` : row.engine }}</td>
              <td>{{ row.compileMs.toFixed(2) }}</td>
              <td>{{ row.generateMs.toFixed(2) }}</td>
              <td>{{ row.totalMs.toFixed(2) }}</td>
              <td>{{ row.matchedKeys }}</td>
              <td>{{ row.unknownKeys }}</td>
              <td class="mono">{{ row.outputHash }}</td>
              <td>
                <span class="badge" :class="row.parityWithFirst ? 'badge-success' : 'badge-error'">
                  {{ row.parityWithFirst ? 'MATCH' : 'DIFF' }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
