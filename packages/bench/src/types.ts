/**
 * `@gt6tg/bench` 统一基准报告结构定义。
 *
 * 所有端（Node 主线程、Node worker_threads、可选 C++ Legacy、Browser Dedicated Worker）
 * 均写入同一份机器可读 schema，供回归对比与文档生成复用。
 */

export type BenchmarkScenarioId = 'real' | 'scale4' | 'explode' | 'gt6-kb' | 'gt6ce-template';

export type BenchmarkRunnerKind = 'node-main' | 'node-worker' | 'legacy-cpp' | 'browser-worker';

export type BenchmarkTrack = 'track-a' | 'track-b' | 'legacy-oracle';

export interface DistributionStats {
  count: number;
  min: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  mean: number;
  stddev: number;
  samples: number[];
}

export interface StageBreakdownMs {
  io?: number;
  parse?: number;
  compile?: number;
  match?: number;
  dedupe?: number;
  apply?: number;
  write?: number;
  total: number;
  extra?: Record<string, number>;
}

export interface MemoryMetrics {
  heapUsedBytes: number;
  rssBytes: number;
  maxRssKb: number;
}

export interface GcPauseMetrics {
  count: number;
  totalPauseMs: number;
  maxPauseMs: number;
}

export interface ParityCheckSummary {
  checked: boolean;
  ok: boolean;
  outputHash: string;
  expectedHash?: string;
  mismatch?: number;
  unknownMismatch?: number;
  sourceKeys: number;
  outputKeys: number;
  unknownKeys?: number;
  conflictKeys?: number;
}

export interface ScenarioDescriptor {
  id: BenchmarkScenarioId;
  description: string;
  seed?: number;
  inputSha256: string;
  sourceKeys: number;
  extraMeta?: Record<string, string | number | boolean>;
}

export interface BenchmarkEntry {
  id: string;
  scenario: BenchmarkScenarioId;
  track: BenchmarkTrack;
  engine: string;
  runner: BenchmarkRunnerKind;
  status: 'ok' | 'skipped' | 'error';
  reason?: string;
  cold?: StageBreakdownMs;
  warm?: {
    warmupRuns: number;
    measuredRuns: number;
    totalMs: DistributionStats;
    stagesMedianMs: StageBreakdownMs;
  };
  memory?: MemoryMetrics;
  gc?: GcPauseMetrics;
  parity?: ParityCheckSummary;
  details?: Record<string, string | number | boolean>;
}

export interface BrowserWorkerEngineRun {
  engine: string;
  resolvedEngine: string;
  compileMs: number;
  generateMs: number;
  totalMs: number;
  outputKeys: number;
  unknownKeys: number;
  conflictKeys: number;
  outputHash: string;
  parityOk: boolean;
}

export interface BrowserWorkerBenchRecord {
  status: 'ok' | 'pending' | 'skipped';
  reason?: string;
  browser?: string;
  staticBootAndSampleMs?: number;
  consoleErrors?: number;
  transferableVerified?: boolean;
  transferableUploadAndLoadMs?: number;
  sourceKeys?: number;
  engines?: BrowserWorkerEngineRun[];
  allOutputsIdentical?: boolean;
  mainThreadLongTasks?: {
    count: number;
    maxDurationMs: number;
    totalBlockingMs: number;
  };
}

export interface BenchmarkReport {
  schemaVersion: 1;
  createdAt: string;
  environment: {
    platform: string;
    arch: string;
    node: string;
    cores: number;
    cpu: string;
    gitHead: string;
    gitBranch: string;
  };
  options: {
    warmup: number;
    runs: number;
    scenarios: BenchmarkScenarioId[];
  };
  scenarios: ScenarioDescriptor[];
  entries: BenchmarkEntry[];
  browserWorker: BrowserWorkerBenchRecord;
}
