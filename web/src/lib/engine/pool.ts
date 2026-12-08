import type { Item, OptimiseRequest, OptimiseResult } from "$lib/data/types";
import type { WorkerMessage, WorkerRequest, WorkerResponse } from "./worker";

type ProgressHandler = (progress: number, best?: unknown) => void;

interface Job {
  message: WorkerMessage;
  signal?: AbortSignal;
  onProgress?: ProgressHandler;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

export class AbortedError extends Error {
  constructor() {
    super("Stopped");
    this.name = "AbortError";
  }
}

export function isAbort(e: unknown) {
  return e instanceof Error && e.name === "AbortError";
}

/**
 * One wasm worker per core. Stopping a job terminates its worker (the engine
 * runs synchronously inside it) and starts a fresh one in its place.
 */
class WorkerPool {
  readonly size: number;
  private idle: Worker[] = [];
  private queue: Job[] = [];
  private running = new Map<Worker, Job>();
  private nextId = 0;
  private started = false;

  constructor() {
    this.size = Math.max(1, navigator.hardwareConcurrency || 1);
  }

  private spawn(): Worker {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      const job = this.running.get(worker);
      if (!job || job.message.id !== data.id) return;
      if (data.type === "progress") {
        job.onProgress?.(data.progress, data.best);
        return;
      }
      this.running.delete(worker);
      if (data.type === "done") job.resolve(data.value);
      else job.reject(new Error(data.error));
      this.idle.push(worker);
      this.pump();
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this.replace(worker, new Error(event.message || "Optimiser crashed"));
    };
    return worker;
  }

  private replace(worker: Worker, error: unknown) {
    worker.terminate();
    const job = this.running.get(worker);
    this.running.delete(worker);
    this.idle = this.idle.filter((w) => w !== worker);
    this.idle.push(this.spawn());
    job?.reject(error);
    this.pump();
  }

  /** One listener for every job: it works out which jobs were stopped. */
  private onAbort = () => {
    this.queue = this.queue.filter((job) => {
      if (!job.signal?.aborted) return true;
      job.reject(new AbortedError());
      return false;
    });
    for (const [worker, job] of [...this.running]) {
      if (job.signal?.aborted) this.replace(worker, new AbortedError());
    }
  };

  private pump() {
    while (this.idle.length > 0 && this.queue.length > 0) {
      const job = this.queue.shift()!;
      const worker = this.idle.pop()!;
      this.running.set(worker, job);
      worker.postMessage(job.message);
    }
  }

  call(request: WorkerRequest, options: { signal?: AbortSignal; onProgress?: ProgressHandler } = {}) {
    if (!this.started) {
      this.started = true;
      for (let i = 0; i < this.size; i++) this.idle.push(this.spawn());
    }
    return new Promise<unknown>((resolve, reject) => {
      const { signal, onProgress } = options;
      if (signal?.aborted) return reject(new AbortedError());
      signal?.addEventListener("abort", this.onAbort, { once: true });
      this.queue.push({ message: { id: this.nextId++, ...request }, signal, onProgress, resolve, reject });
      this.pump();
    });
  }
}

let pool: WorkerPool | undefined;
const getPool = () => (pool ??= new WorkerPool());

export const engine = {
  get parallelism() {
    return getPool().size;
  },
  optimise(
    request: OptimiseRequest,
    options: { signal?: AbortSignal; onProgress?: (progress: number, best?: OptimiseResult) => void }
  ) {
    return getPool().call(
      { kind: "optimise", request },
      options as { signal?: AbortSignal; onProgress?: ProgressHandler }
    ) as Promise<OptimiseResult>;
  },
  allItems() {
    return getPool().call({ kind: "items" }) as Promise<Item[]>;
  },
  itemsInSlot(slot: number) {
    return getPool().call({ kind: "slot", slot }) as Promise<Item[]>;
  },
};
