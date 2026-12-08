import init, { setup, items_in_slot, get_all_items, Optimisation } from "$lib/pkg/wasm";

export type WorkerRequest =
  | { kind: "optimise"; request: unknown }
  | { kind: "items" }
  | { kind: "slot"; slot: number };

export type WorkerMessage = { id: number } & WorkerRequest;

export type WorkerResponse =
  | { id: number; type: "done"; value: unknown }
  | { id: number; type: "error"; error: string }
  | { id: number; type: "progress"; progress: number; best?: unknown };

const ready = init().then(() => setup());

/** How long to run between progress reports. */
const SLICE_MS = 100;
/** Don't send the best set more often than this; it's the heavy part of a message. */
const RESULT_EVERY_MS = 250;

function optimise(id: number, request: unknown) {
  const run = new Optimisation(request);
  let chunk = 20_000;
  let bestSent = -Infinity;
  let lastResultAt = 0;

  try {
    for (;;) {
      const start = performance.now();
      const finished = run.step(chunk);
      const elapsed = performance.now() - start;
      if (finished) break;

      // Aim for one slice per message regardless of how fast this machine is.
      chunk = Math.max(1_000, Math.round(chunk * Math.min(4, SLICE_MS / Math.max(elapsed, 1))));

      const now = performance.now();
      const score = run.bestScore();
      let best: unknown;
      if (score > bestSent && now - lastResultAt > RESULT_EVERY_MS) {
        best = run.result();
        bestSent = score;
        lastResultAt = now;
      }
      postMessage({ id, type: "progress", progress: run.progress(), best } satisfies WorkerResponse);
    }
    return run.result();
  } finally {
    run.free();
  }
}

onmessage = async ({ data }: MessageEvent<WorkerMessage>) => {
  await ready;
  let response: WorkerResponse;
  try {
    let value: unknown;
    if (data.kind === "optimise") value = optimise(data.id, data.request);
    else if (data.kind === "items") value = get_all_items();
    else value = items_in_slot(data.slot);
    response = { id: data.id, type: "done", value };
  } catch (e) {
    response = { id: data.id, type: "error", error: String(e) };
  }
  postMessage(response);
};
