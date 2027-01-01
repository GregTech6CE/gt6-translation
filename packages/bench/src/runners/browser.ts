import type { BrowserWorkerBenchRecord } from '../types.ts';

/**
 * Browser Dedicated Worker 基准占位记录。
 *
 * 在 Phase 4 完成纯静态前端 REPL 与零拷贝 Worker 通道升级后，
 * 由 Phase 5 Playwright Headless 实测填充真实 Transferable 上传、编译、运行与 Long Task 数据。
 */
export function pendingBrowserWorkerRecord(): BrowserWorkerBenchRecord {
  return {
    status: 'pending',
    reason: 'awaiting-phase4-static-repl-and-phase5-playwright-runner',
  };
}
