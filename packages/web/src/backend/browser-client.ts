import { DirectClient, type CoreMessage, type CoreRequest, type CoreTransport } from '@gt6tg/runtime';

/**
 * Recursively unwraps reactive Proxy objects/arrays into plain structured-cloneable values
 * while preserving ArrayBuffer and TypedArray/DataView references intact for Transferable zero-copy.
 */
export function toCloneable<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return value;
  }
  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toCloneable(item)) as unknown as T;
  }
  const plain: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry !== undefined) {
      plain[key] = toCloneable(entry);
    }
  }
  return plain as T;
}

/** Main-thread side: adapts Dedicated Web Worker postMessage (with Transferables) to CoreTransport. */
export class BrowserWorkerTransport implements CoreTransport {
  private readonly listeners = new Set<(message: CoreMessage) => void>();
  private closed = false;

  constructor(private readonly worker: Worker) {
    this.worker.addEventListener('message', (event: MessageEvent<CoreMessage>) => {
      for (const listener of this.listeners) listener(event.data);
    });
  }

  send(request: CoreRequest, transfer?: Transferable[]): void {
    if (this.closed) return;
    const payload = toCloneable(request);
    if (transfer && transfer.length > 0) {
      this.worker.postMessage(payload, transfer);
    } else {
      this.worker.postMessage(payload);
    }
  }

  onMessage(listener: (message: CoreMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.listeners.clear();
    this.worker.terminate();
  }
}

export interface BrowserEngine {
  client: DirectClient;
  terminate(): void;
}

export function createBrowserEngine(onWorkerError?: (message: string) => void): BrowserEngine {
  const worker = new Worker(new URL('../worker/main.ts', import.meta.url), { type: 'module' });
  const client = new DirectClient(new BrowserWorkerTransport(worker));
  worker.addEventListener('error', (event) => {
    const detail = event.message || 'Dedicated Worker runtime error';
    onWorkerError?.(detail);
    client.close();
  });
  worker.addEventListener('messageerror', () => {
    onWorkerError?.('Dedicated Worker message deserialization failed');
    client.close();
  });
  return {
    client,
    terminate: () => client.close(),
  };
}
