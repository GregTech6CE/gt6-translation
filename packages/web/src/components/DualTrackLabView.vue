<script setup lang="ts">
  import type { TraceStage } from '@gt6tg/core';
  import type { ReplExplainEntryResult, ReplLegacyCompareItem, ReplLegacyCompareResult } from '@gt6tg/runtime';
  import {
    NAlert,
    NButton,
    NCard,
    NCollapse,
    NCollapseItem,
    NDataTable,
    NDescriptions,
    NDescriptionsItem,
    NInput,
    NSelect,
    NSpace,
    NTag,
    type DataTableColumns,
  } from 'naive-ui';
  import { computed, h, ref } from 'vue';
  import { resolveLocaleParams, useRepl } from '../composables/useRepl';
  import { useI18n } from '../i18n';
  import NameExprTree from './NameExprTree.vue';

  const { state, explainEntry, legacyCompare } = useRepl();
  const { messages } = useI18n();

  // Track A: GT6CE NameExpr live evaluator
  const cePrefix = ref('dust');
  const ceMaterial = ref('oak');
  const ceHost = ref<string | null>(null);
  const ceResult = ref<ReplExplainEntryResult | null>(null);
  const ceLoading = ref(false);

  const cePrefixOptions = ['dust', 'ingot', 'plate', 'stick', 'wireFine', 'ore', 'oreSmall', 'rockGt', 'blockDust'].map(
    (p) => ({ label: p, value: p }),
  );

  const ceHostOptions = computed(() => [
    { label: messages.value.lab.hostNone, value: '' },
    { label: 'netherrack (下界岩)', value: 'netherrack' },
    { label: 'end_stone (末地石)', value: 'end_stone' },
    { label: 'gravel (沙砾)', value: 'gravel' },
    { label: 'stone_granite_black (黑花岗岩)', value: 'stone_granite_black' },
    { label: 'andesite (安山岩)', value: 'andesite' },
  ]);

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

  // Legacy engine micro-compare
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
        enabledAddons: state.enabledAddons,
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
    ceHost.value = preset.host || null;
    void runGt6ce();
  }

  function applyGt6Preset(preset: (typeof gt6Presets)[number]): void {
    gt6Key.value = preset.key;
    gt6Value.value = preset.value;
    void runGt6();
  }

  function stageType(stage: TraceStage): 'default' | 'success' | 'warning' | 'error' | 'info' {
    if (stage === 'reject') return 'error';
    if (stage === 'lex' || stage === 'reduce' || stage === 'emit') return 'success';
    if (stage === 'select' || stage === 'fallback') return 'warning';
    return 'info';
  }

  const compareColumns = computed<DataTableColumns<ReplLegacyCompareItem>>(() => [
    {
      title: messages.value.lab.colEngine,
      key: 'engine',
      render: (row) =>
        h('span', row.resolvedEngine !== row.engine ? `${row.engine} → ${row.resolvedEngine}` : row.engine),
    },
    { title: messages.value.lab.colCompileMs, key: 'compileMs', render: (row) => row.compileMs.toFixed(2) },
    { title: messages.value.lab.colMatchMs, key: 'generateMs', render: (row) => row.generateMs.toFixed(2) },
    { title: messages.value.lab.colTotalMs, key: 'totalMs', render: (row) => row.totalMs.toFixed(2) },
    { title: messages.value.lab.colMatched, key: 'matchedKeys' },
    { title: messages.value.lab.colUnknown, key: 'unknownKeys' },
    {
      title: messages.value.lab.colHash,
      key: 'outputHash',
      render: (row) => h('span', { class: 'mono' }, row.outputHash),
    },
    {
      title: messages.value.lab.colParity,
      key: 'parityWithFirst',
      render: (row) =>
        h(
          NTag,
          { size: 'tiny', type: row.parityWithFirst ? 'success' : 'error' },
          { default: () => (row.parityWithFirst ? 'MATCH' : 'DIFF') },
        ),
    },
  ]);
</script>

<template>
  <div class="page">
    <n-space vertical :size="16">
      <!-- Track A: GT6CE NameExpr Live Evaluator -->
      <n-card size="small" :title="messages.lab.gt6ceCardTitle">
        <p class="muted card-desc">{{ messages.lab.gt6ceCardDesc }}</p>
        <div class="toolbar">
          <span class="muted">{{ messages.lab.presetsLabel }}:</span>
          <n-tag
            v-for="preset in cePresets"
            :key="preset.label"
            size="small"
            class="preset"
            @click="applyCePreset(preset)"
          >
            {{ preset.label }}
          </n-tag>
        </div>

        <div class="form-grid-3 section">
          <div>
            <div class="field-label">{{ messages.lab.prefixLabel }}</div>
            <n-select v-model:value="cePrefix" :options="cePrefixOptions" size="small" filterable tag />
          </div>
          <div>
            <div class="field-label">{{ messages.lab.materialLabel }}</div>
            <n-input v-model:value="ceMaterial" size="small" placeholder="iron / oak / pyrite / hematite" />
          </div>
          <div>
            <div class="field-label">{{ messages.lab.hostLabel }}</div>
            <n-select
              :value="ceHost ?? ''"
              :options="ceHostOptions"
              size="small"
              @update:value="(v) => (ceHost = v || null)"
            />
          </div>
          <div>
            <n-button type="primary" size="small" :loading="ceLoading" @click="runGt6ce">
              {{ messages.lab.runGt6ceBtn }}
            </n-button>
          </div>
        </div>

        <template v-if="ceResult?.gt6ce">
          <n-descriptions bordered :column="3" size="small" class="section">
            <n-descriptions-item v-for="cmp in ceResult.gt6ce.localeComparisons" :key="cmp.locale" :label="cmp.locale">
              <strong>{{ cmp.value ?? '—' }}</strong>
              <n-tag size="tiny" style="margin-left: 6px" :type="cmp.autoDedupEnabled ? 'info' : 'default'">
                dedup={{ cmp.autoDedupEnabled ? 'on' : 'off' }}
              </n-tag>
            </n-descriptions-item>
          </n-descriptions>
          <NameExprTree v-if="ceResult.gt6ce.nameExprTrace" :node="ceResult.gt6ce.nameExprTrace" />
        </template>
      </n-card>

      <!-- Track B vs Track A: GT6 1.7.10 Single Entry Sandbox -->
      <n-card size="small" :title="messages.lab.gt6CardTitle">
        <p class="muted card-desc">{{ messages.lab.gt6CardDesc }}</p>
        <div class="toolbar">
          <span class="muted">{{ messages.lab.presetsLabel }}:</span>
          <n-tag
            v-for="preset in gt6Presets"
            :key="preset.label"
            size="small"
            class="preset"
            @click="applyGt6Preset(preset)"
          >
            {{ preset.label }}
          </n-tag>
        </div>

        <div class="form-grid-3 section">
          <div>
            <div class="field-label">{{ messages.lab.keyLabel }}</div>
            <n-input v-model:value="gt6Key" size="small" placeholder="S:oredict.ingotIron" />
          </div>
          <div>
            <div class="field-label">{{ messages.lab.enValueLabel }}</div>
            <n-input v-model:value="gt6Value" size="small" placeholder="Iron Ingot" />
          </div>
          <div>
            <n-button type="primary" size="small" :loading="gt6Loading" @click="runGt6">
              {{ messages.lab.runGt6Btn }}
            </n-button>
          </div>
        </div>

        <div v-if="gt6Result?.gt6Legacy" class="split-workbench section">
          <n-card size="small" :title="messages.lab.kbPipelineResult">
            <n-descriptions bordered :column="2" size="small">
              <n-descriptions-item :label="messages.explorer.finalOutput">
                <strong>{{ gt6Result.gt6Legacy.finalValue }}</strong>
              </n-descriptions-item>
              <n-descriptions-item label="Layer">
                <n-tag size="small" type="success">{{ gt6Result.gt6Legacy.layer }}</n-tag>
              </n-descriptions-item>
              <n-descriptions-item :label="messages.explorer.ruleIdLabel">
                <span class="mono">{{ gt6Result.gt6Legacy.ruleId }}</span>
              </n-descriptions-item>
              <n-descriptions-item :label="messages.explorer.entryKindLabel">
                <n-tag size="small" :type="gt6Result.gt6Legacy.entryKind === 'batch' ? 'info' : 'default'">
                  {{ gt6Result.gt6Legacy.entryKind }}
                </n-tag>
              </n-descriptions-item>
            </n-descriptions>
            <div v-if="gt6Result.gt6Legacy.eraDiff" class="section">
              <span class="muted">
                Era ({{ gt6Result.gt6Legacy.era }}): {{ gt6Result.gt6Legacy.eraDiff.before }} →
                <strong>{{ gt6Result.gt6Legacy.eraDiff.after }}</strong>
              </span>
            </div>
          </n-card>

          <n-card size="small" :title="messages.lab.legacyPatternResult">
            <template v-if="gt6Result.gt6Legacy.legacyPatternTrace">
              <div class="toolbar">
                <span class="muted">{{ messages.lab.tokensLabel }}:</span>
                <n-tag
                  v-for="(tok, idx) in gt6Result.gt6Legacy.legacyPatternTrace.tokens"
                  :key="`${tok}-${idx}`"
                  size="tiny"
                >
                  {{ tok }}
                </n-tag>
              </div>
              <n-descriptions
                v-if="gt6Result.gt6Legacy.legacyPatternTrace.selected"
                bordered
                :column="2"
                size="small"
                class="section"
              >
                <n-descriptions-item :label="messages.lab.selectedLabel">
                  <strong>{{ gt6Result.gt6Legacy.legacyPatternTrace.selected.target }}</strong>
                </n-descriptions-item>
                <n-descriptions-item label="namespace">
                  <span class="mono">{{ gt6Result.gt6Legacy.legacyPatternTrace.selected.namespace }}</span>
                </n-descriptions-item>
                <n-descriptions-item label="generator">
                  {{ gt6Result.gt6Legacy.legacyPatternTrace.selected.generator }}
                </n-descriptions-item>
                <n-descriptions-item label="candidates">
                  {{ gt6Result.gt6Legacy.legacyPatternTrace.candidates.length }}
                </n-descriptions-item>
              </n-descriptions>
              <n-collapse>
                <n-collapse-item
                  :title="`${messages.lab.stepsLabel} (${gt6Result.gt6Legacy.legacyPatternTrace.steps.length})`"
                  name="steps"
                >
                  <div class="trace-list">
                    <div
                      v-for="(step, idx) in gt6Result.gt6Legacy.legacyPatternTrace.steps"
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
            </template>
            <n-alert v-else type="warning" :show-icon="false">
              {{ messages.lab.legacyConfigMissing }}
            </n-alert>
          </n-card>
        </div>
      </n-card>

      <!-- In-Worker Legacy Engine Micro-Comparison -->
      <n-card size="small" :title="messages.lab.engineCompareTitle">
        <p class="muted card-desc">{{ messages.lab.engineCompareDesc }}</p>
        <div class="toolbar">
          <n-button
            size="small"
            type="primary"
            :disabled="!state.summary?.gt6Legacy.hasLegacyConfig"
            :loading="comparing"
            @click="runEngineCompare"
          >
            {{ messages.lab.runCompareBtn }}
          </n-button>
          <span v-if="compareResult" class="muted">
            {{ compareResult.sourceKeys }} keys · {{ compareResult.elapsedMs.toFixed(1) }} ms ·
            <n-tag size="tiny" :type="compareResult.allOutputsIdentical ? 'success' : 'error'">
              {{ compareResult.allOutputsIdentical ? 'ALL IDENTICAL' : 'MISMATCH' }}
            </n-tag>
          </span>
        </div>
        <n-alert v-if="!state.summary?.gt6Legacy.hasLegacyConfig" type="info" :show-icon="false">
          {{ messages.lab.legacyConfigMissing }}
        </n-alert>
        <n-data-table
          v-if="compareResult"
          :columns="compareColumns"
          :data="compareResult.runs"
          :pagination="false"
          size="small"
        />
      </n-card>
    </n-space>
  </div>
</template>
