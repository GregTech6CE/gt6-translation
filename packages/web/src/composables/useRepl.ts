import type { EraProfileId } from '@gt6tg/core';
import type {
  ReplDatasetSummary,
  ReplEraDiffParams,
  ReplEraDiffResult,
  ReplExplainEntryParams,
  ReplExplainEntryResult,
  ReplKbSearchParams,
  ReplKbSearchResult,
  ReplLegacyCompareParams,
  ReplLegacyCompareResult,
  ReplQueryEntriesParams,
  ReplQueryEntriesResult,
  ReplTargetId,
} from '@gt6tg/runtime';
import { reactive } from 'vue';
import { ReplWorkerClient } from '../backend/repl-client';
import { buildBundledSamplePayload, fetchGithubRawDataset, type DataSourcePayload } from '../data/sources';
import type { TargetLocale } from '../i18n';

export type WorkerStatus = 'connecting' | 'ready' | 'error';

interface ReplState {
  status: WorkerStatus;
  busy: number;
  error: string;
  summary: ReplDatasetSummary | null;
  target: ReplTargetId;
  locale: TargetLocale;
  era: EraProfileId;
  enabledAddons: string[];
  datasetVersion: number;
}

const workerClient = new ReplWorkerClient();

const state = reactive<ReplState>({
  status: 'connecting',
  busy: 0,
  error: '',
  summary: null,
  target: 'gt6ce',
  locale: 'zh_cn',
  era: 'mc-1.20.1+',
  enabledAddons: [],
  datasetVersion: 0,
});

workerClient.onWorkerError((detail) => {
  state.status = 'error';
  state.error = detail;
});

let initialized = false;

async function withBusy<T>(fn: () => Promise<T>): Promise<T> {
  state.busy++;
  state.error = '';
  try {
    return await fn();
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    state.busy--;
  }
}

async function loadPayload(payload: DataSourcePayload, merge = false): Promise<ReplDatasetSummary> {
  return withBusy(async () => {
    const summary = await workerClient.loadDataset(payload, !merge);
    state.summary = summary;
    state.status = 'ready';
    if (!summary.availableTargets.includes(state.target) && summary.availableTargets.length > 0) {
      state.target = summary.availableTargets[0]!;
    }
    const validAddons = new Set(summary.gt6Legacy.addons.map((a) => a.id));
    state.enabledAddons = state.enabledAddons.filter((id) => validAddons.has(id));
    state.datasetVersion++;
    return summary;
  });
}

async function initialize(): Promise<void> {
  if (initialized) return;
  initialized = true;
  state.status = 'connecting';
  try {
    await loadPayload(buildBundledSamplePayload(), false);
  } catch (error) {
    state.status = 'error';
    state.error = error instanceof Error ? error.message : String(error);
  }
}

async function attachKbFromGithub(): Promise<ReplDatasetSummary> {
  return withBusy(async () => {
    const payload = await fetchGithubRawDataset({
      mirror: 'github-raw',
      includeGt6ce: false,
      includeKb: true,
    });
    const summary = await workerClient.loadDataset(payload, false);
    state.summary = summary;
    state.datasetVersion++;
    return summary;
  });
}

export function resolveLocaleParams(locale: TargetLocale): { locale: string; region?: string } {
  if (locale === 'zh_tw') {
    return { locale: 'zh_cn', region: 'zh_tw' };
  }
  return { locale };
}

export function useRepl() {
  void initialize();

  return {
    state,
    loadPayload,
    reloadSample: () => loadPayload(buildBundledSamplePayload(), false),
    attachKbFromGithub,
    queryEntries: (params: ReplQueryEntriesParams): Promise<ReplQueryEntriesResult> =>
      withBusy(() => workerClient.queryEntries(params)),
    explainEntry: (params: ReplExplainEntryParams): Promise<ReplExplainEntryResult> =>
      withBusy(() => workerClient.explainEntry(params)),
    eraDiff: (params: ReplEraDiffParams): Promise<ReplEraDiffResult> => withBusy(() => workerClient.eraDiff(params)),
    kbSearch: (params: ReplKbSearchParams): Promise<ReplKbSearchResult> =>
      withBusy(() => workerClient.kbSearch(params)),
    legacyCompare: (params?: ReplLegacyCompareParams): Promise<ReplLegacyCompareResult> =>
      withBusy(() => workerClient.legacyCompare(params)),
    cancel: () => {
      void workerClient.cancelJob();
    },
  };
}
