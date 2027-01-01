import type {
  CoreClient,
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
} from '@gt6tg/runtime';
import { collectTransferables, type DataSourcePayload } from '../data/sources';
import { createBrowserEngine, type BrowserEngine } from './browser-client';

export interface ReplClientFactory {
  create(onWorkerError?: (message: string) => void): { client: CoreClient; terminate(): void };
}

const defaultFactory: ReplClientFactory = {
  create(onWorkerError?: (message: string) => void): BrowserEngine {
    return createBrowserEngine(onWorkerError);
  },
};

/**
 * Pure-static read-only REPL client communicating exclusively with the Dedicated Web Worker.
 * Zero full-corpus parsing or diffing happens on the UI main thread.
 */
export class ReplWorkerClient {
  private engine: { client: CoreClient; terminate(): void } | null = null;
  private errorHandler: ((message: string) => void) | undefined;

  constructor(private readonly factory: ReplClientFactory = defaultFactory) {}

  onWorkerError(handler: (message: string) => void): void {
    this.errorHandler = handler;
  }

  private ensureClient(): CoreClient {
    if (!this.engine) {
      this.engine = this.factory.create((message) => {
        this.engine = null;
        this.errorHandler?.(message);
      });
    }
    return this.engine.client;
  }

  async loadDataset(payload: DataSourcePayload, replace = true): Promise<ReplDatasetSummary> {
    const transfer = collectTransferables(payload);
    return this.ensureClient().request(
      'repl.loadDataset',
      {
        replace,
        ...(payload.gt6ceLangs ? { gt6ceLangs: payload.gt6ceLangs } : {}),
        ...(payload.kb ? { kb: payload.kb } : {}),
        ...(payload.gt6Corpus ? { gt6Corpus: payload.gt6Corpus } : {}),
        sourceMeta: payload.sourceMeta,
      },
      transfer.length > 0 ? transfer : undefined,
    );
  }

  async queryEntries(params: ReplQueryEntriesParams): Promise<ReplQueryEntriesResult> {
    return this.ensureClient().request('repl.queryEntries', params);
  }

  async explainEntry(params: ReplExplainEntryParams): Promise<ReplExplainEntryResult> {
    return this.ensureClient().request('repl.explainEntry', params);
  }

  async eraDiff(params: ReplEraDiffParams): Promise<ReplEraDiffResult> {
    return this.ensureClient().request('repl.eraDiff', params);
  }

  async kbSearch(params: ReplKbSearchParams): Promise<ReplKbSearchResult> {
    return this.ensureClient().request('repl.kbSearch', params);
  }

  async legacyCompare(params: ReplLegacyCompareParams = {}): Promise<ReplLegacyCompareResult> {
    return this.ensureClient().request('repl.legacyCompare', params);
  }

  async cancelJob(): Promise<void> {
    if (!this.engine) return;
    await this.engine.client.request('job.cancel', {});
  }

  terminate(): void {
    this.engine?.terminate();
    this.engine = null;
  }
}
