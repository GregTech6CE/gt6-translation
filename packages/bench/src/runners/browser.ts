import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { findRepoRoot } from '../generators/index.ts';
import { roundMs } from '../stats.ts';
import type { BrowserWorkerBenchRecord, BrowserWorkerEngineRun } from '../types.ts';

/** 探测本地可用的 Chrome / Chromium / Edge 浏览器可执行文件。 */
export function resolveBrowserBinary(): string | null {
  const fromEnv = process.env.GT6TG_BROWSER_BIN;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const candidates =
    process.platform === 'win32'
      ? [
          'C:/Program Files/Google/Chrome/Application/chrome.exe',
          'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
          'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
          'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
          ]
        : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];

  return candidates.find((p) => existsSync(p)) ?? null;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.lang': 'text/plain; charset=utf-8',
};

class MinimalCdpClient {
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (val: unknown) => void; reject: (err: Error) => void }>();
  private readonly eventListeners = new Set<(method: string, params: unknown) => void>();

  constructor(private readonly ws: WebSocket) {
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as {
        id?: number;
        result?: unknown;
        error?: { message?: string };
        method?: string;
        params?: unknown;
      };
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message ?? 'CDP error'));
        else entry.resolve(msg.result);
      } else if (msg.method) {
        for (const listener of this.eventListeners) listener(msg.method, msg.params);
      }
    });
  }

  static async connect(wsUrl: string): Promise<MinimalCdpClient> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((res, rej) => {
      ws.addEventListener('open', () => res(), { once: true });
      ws.addEventListener('error', () => rej(new Error(`CDP WebSocket 连接失败：${wsUrl}`)), { once: true });
    });
    return new MinimalCdpClient(ws);
  }

  onEvent(listener: (method: string, params: unknown) => void): void {
    this.eventListeners.add(listener);
  }

  send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((res, rej) => {
      this.pending.set(id, { resolve: res as (v: unknown) => void, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close(): void {
    this.ws.close();
    for (const p of this.pending.values()) p.reject(new Error('CDP closed'));
    this.pending.clear();
  }
}

async function startStaticBenchServer(repoRoot: string): Promise<{
  url: string;
  workerAssetPath: string;
  close: () => Promise<void>;
}> {
  const distDir = join(repoRoot, 'packages/web/dist');
  const assetsDir = join(distDir, 'assets');
  const workerFile = readdirSync(assetsDir).find((name) => /^main-.*\.js$/.test(name));
  if (!workerFile) {
    throw new Error('找不到 packages/web/dist/assets/main-*.js Worker 产物');
  }

  const benchFiles: Record<string, string> = {
    '/__bench/en.lang': join(repoRoot, 'fixtures/legacy-golden/en/GregTech.lang'),
    '/__bench/fallback.lang': join(repoRoot, 'packages/legacy/workplace/zh/GregTech.fallback.lang'),
    '/__bench/project.jsonc': join(repoRoot, 'packages/node/project.jsonc'),
  };

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    if (pathname in benchFiles) {
      const filePath = benchFiles[pathname]!;
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(readFileSync(filePath));
      return;
    }

    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const full = resolve(distDir, rel);
    if (!full.startsWith(resolve(distDir)) || !existsSync(full)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const mime = MIME_TYPES[extname(full)] ?? 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(readFileSync(full));
  });

  await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('无法监听临时静态服务端口');
  return {
    url: `http://127.0.0.1:${addr.port}`,
    workerAssetPath: `./assets/${workerFile}`,
    close: () => new Promise<void>((res) => server.close(() => res())),
  };
}

/**
 * 真实 Browser Dedicated Worker 性能基准：
 * - 自动探测本地 Chrome/Chromium/Edge，未安装时显式返回 `{ status: 'skipped', reason: 'no-browser-binary' }`；
 * - 针对 `packages/web/dist/` 生产构建运行无头 CDP：
 *   1. 测量纯静态包首屏加载 + Worker 就绪 + 内置样本渲染耗时与控制台错误数；
 *   2. 将真实 7.53 MB / 125,676 键语料经 `ArrayBuffer` + `Transferable` 零拷贝送入生产 Worker，
 *      验证 `byteLength === 0`（零拷贝转移生效）并在 Worker 内运行 `pattern`/`stream`/`forward` 校验 `db41064a4b4c34dd` parity，
 *      同时采集主线程 `longtask` 阻塞统计。
 */
export async function runBrowserWorkerBench(repoRoot = findRepoRoot()): Promise<BrowserWorkerBenchRecord> {
  const browserBin = resolveBrowserBinary();
  if (!browserBin) {
    return { status: 'skipped', reason: 'no-browser-binary' };
  }
  const distIndex = join(repoRoot, 'packages/web/dist/index.html');
  if (!existsSync(distIndex)) {
    return { status: 'skipped', reason: 'web-dist-missing (run npm --prefix packages/web run build)' };
  }

  const server = await startStaticBenchServer(repoRoot);
  const userDataDir = mkdtempSync(join(tmpdir(), 'gt6tg-chrome-bench-'));
  const chrome = spawn(
    browserBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-extensions',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
  );

  let cdp: MinimalCdpClient | null = null;
  try {
    const browserWsUrl = await new Promise<string>((res, rej) => {
      let stderr = '';
      const timer = setTimeout(() => rej(new Error(`等待 Chrome DevTools 端口超时: ${stderr}`)), 15_000);
      chrome.stderr.on('data', (chunk) => {
        stderr += String(chunk);
        const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (match) {
          clearTimeout(timer);
          res(match[1]!);
        }
      });
      chrome.once('exit', (code) => {
        clearTimeout(timer);
        rej(new Error(`Chrome 异常退出 (${code}): ${stderr}`));
      });
    });

    const debugOrigin = browserWsUrl.replace(/^ws:\/\//, 'http://').replace(/\/devtools\/.*$/, '');
    const versionInfo = (await (await fetch(`${debugOrigin}/json/version`)).json()) as { Browser?: string };
    const targets = (await (await fetch(`${debugOrigin}/json/list`)).json()) as Array<{
      type: string;
      webSocketDebuggerUrl?: string;
    }>;
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error('找不到 Chrome page target');

    cdp = await MinimalCdpClient.connect(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    let consoleErrors = 0;
    cdp.onEvent((method, params) => {
      if (method === 'Runtime.exceptionThrown') consoleErrors++;
      if (method === 'Runtime.consoleAPICalled') {
        const type = (params as { type?: string }).type;
        if (type === 'error') consoleErrors++;
      }
    });

    const bootStart = performance.now();
    await cdp.send('Page.navigate', { url: `${server.url}/` });

    // 等待静态首屏 Worker 初始化完成并渲染出数据行
    const bootEval = await cdp.send<{ result?: { value?: number } }>('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `new Promise((resolve, reject) => {
        const deadline = Date.now() + 15000;
        const tick = () => {
          const rows = document.querySelectorAll('.data-table tbody tr').length;
          if (rows > 0) return resolve(rows);
          if (Date.now() > deadline) return reject(new Error('timeout waiting for sample rows'));
          setTimeout(tick, 20);
        };
        tick();
      })`,
    });
    const staticBootAndSampleMs = roundMs(performance.now() - bootStart);
    if (!bootEval.result?.value) {
      throw new Error('静态首屏样本未渲染数据行');
    }

    // 在浏览器内将真实 7.53 MB 语料经 Transferable ArrayBuffer 送入生产 Dedicated Worker 并运行 3 引擎对比
    const workerEval = await cdp.send<{
      result?: {
        value?: {
          transferableVerified: boolean;
          transferableUploadAndLoadMs: number;
          sourceKeys: number;
          runs: Array<{
            engine: string;
            resolvedEngine: string;
            compileMs: number;
            generateMs: number;
            totalMs: number;
            outputKeys: number;
            unknownKeys: number;
            conflictKeys: number;
            outputHash: string;
            parityWithFirst: boolean;
          }>;
          allOutputsIdentical: boolean;
          longTasks: { count: number; maxDurationMs: number; totalBlockingMs: number };
        };
      };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    }>('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const longTasks = [];
        let observer = null;
        try {
          observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) longTasks.push(entry.duration);
          });
          observer.observe({ entryTypes: ['longtask'] });
        } catch {}

        const [enBuf, fbBuf, cfgBuf] = await Promise.all([
          fetch('/__bench/en.lang').then((r) => r.arrayBuffer()),
          fetch('/__bench/fallback.lang').then((r) => r.arrayBuffer()),
          fetch('/__bench/project.jsonc').then((r) => r.arrayBuffer()),
        ]);

        const worker = new Worker(${JSON.stringify(server.workerAssetPath)}, { type: 'module' });
        const callWorker = (id, method, params, transfer = []) => new Promise((resolve, reject) => {
          const onMsg = (ev) => {
            const msg = ev.data;
            if (!msg || msg.id !== id) return;
            worker.removeEventListener('message', onMsg);
            if (msg.error) reject(new Error(msg.error.message));
            else resolve(msg.result);
          };
          worker.addEventListener('message', onMsg);
          worker.postMessage({ id, method, params }, transfer);
        });

        const tLoad = performance.now();
        const summary = await callWorker(
          1,
          'repl.loadDataset',
          {
            replace: true,
            gt6Corpus: {
              enLang: enBuf,
              fallbackLang: fbBuf,
              legacyConfigJsonc: cfgBuf,
            },
            sourceMeta: {
              label: 'browser-bench-real',
              kind: 'local-file',
              loadedAt: new Date().toISOString(),
            },
          },
          [enBuf, fbBuf, cfgBuf],
        );
        const transferableUploadAndLoadMs = performance.now() - tLoad;
        const transferableVerified = enBuf.byteLength === 0 && fbBuf.byteLength === 0 && cfgBuf.byteLength === 0;

        const cmp = await callWorker(2, 'repl.legacyCompare', {
          engines: ['pattern', 'stream', 'forward'],
        });

        worker.terminate();
        await new Promise((r) => setTimeout(r, 50));
        observer?.disconnect();

        const maxDurationMs = longTasks.length ? Math.max(...longTasks) : 0;
        const totalBlockingMs = longTasks.reduce((sum, d) => sum + Math.max(0, d - 50), 0);

        return {
          transferableVerified,
          transferableUploadAndLoadMs,
          sourceKeys: summary.gt6Legacy.sourceKeys,
          runs: cmp.runs,
          allOutputsIdentical: cmp.allOutputsIdentical,
          longTasks: {
            count: longTasks.length,
            maxDurationMs,
            totalBlockingMs,
          },
        };
      })()`,
    });

    if (workerEval.exceptionDetails) {
      throw new Error(
        workerEval.exceptionDetails.exception?.description ??
          workerEval.exceptionDetails.text ??
          'Browser Worker 基准执行异常',
      );
    }

    const data = workerEval.result?.value;
    if (!data) throw new Error('Browser Worker 基准未返回有效结果');

    const expectedHash = 'db41064a4b4c34dd';
    const engines: BrowserWorkerEngineRun[] = data.runs.map((run) => ({
      engine: run.engine,
      resolvedEngine: run.resolvedEngine,
      compileMs: roundMs(run.compileMs),
      generateMs: roundMs(run.generateMs),
      totalMs: roundMs(run.totalMs),
      outputKeys: run.outputKeys,
      unknownKeys: run.unknownKeys,
      conflictKeys: run.conflictKeys,
      outputHash: run.outputHash,
      parityOk: run.outputHash === expectedHash,
    }));

    return {
      status: 'ok',
      browser: versionInfo.Browser ?? 'Chromium (Headless)',
      staticBootAndSampleMs,
      consoleErrors,
      transferableVerified: data.transferableVerified,
      transferableUploadAndLoadMs: roundMs(data.transferableUploadAndLoadMs),
      sourceKeys: data.sourceKeys,
      engines,
      allOutputsIdentical: data.allOutputsIdentical && engines.every((e) => e.parityOk),
      mainThreadLongTasks: {
        count: data.longTasks.count,
        maxDurationMs: roundMs(data.longTasks.maxDurationMs),
        totalBlockingMs: roundMs(data.longTasks.totalBlockingMs),
      },
    };
  } finally {
    cdp?.close();
    if (chrome.exitCode === null) {
      chrome.kill();
      await new Promise<void>((res) => {
        const timer = setTimeout(() => res(), 1500);
        chrome.once('exit', () => {
          clearTimeout(timer);
          res();
        });
      });
    }
    await server.close();
    try {
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {
      // Windows 下 Chrome 退出后偶发临时目录句柄延迟释放，不覆盖基准结果
    }
  }
}

export function pendingBrowserWorkerRecord(): BrowserWorkerBenchRecord {
  return {
    status: 'pending',
    reason: 'skipped-via-cli-flag',
  };
}
