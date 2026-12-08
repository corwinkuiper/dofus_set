import init, { setup, load_items, parse_dofusdude, Optimisation } from "../pkg/wasm.js";

export type WorkerRequest =
  | { kind: "optimise"; request: unknown }
  /** Download item data from dofusdu.de and convert it to the compact format. */
  | { kind: "download"; api: string; version: string };

/** Sent to every worker, outside the job queue: there is no reply. */
export type LoadMessage = { kind: "load"; data: string };

export type WorkerMessage = ({ id: number } & WorkerRequest) | LoadMessage;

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

async function download(api: string, version: string): Promise<string> {
  const get = async (path: string) => {
    const response = await fetch(`${api}/${path}`);
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.text();
  };
  // French names are a nice-to-have: carry on without them if they fail.
  const optional = (path: string) => get(path).catch(() => undefined);
  const [equipmentEn, setsEn, equipmentFr, setsFr] = await Promise.all([
    get("en/items/equipment/all"),
    get("en/sets/all"),
    optional("fr/items/equipment/all"),
    optional("fr/sets/all"),
  ]);
  await ready;
  return parse_dofusdude(version, equipmentEn, setsEn, equipmentFr, setsFr);
}

onmessage = async ({ data }: MessageEvent<WorkerMessage>) => {
  await ready;
  if (data.kind === "load") {
    try {
      load_items(data.data);
    } catch (e) {
      // The next optimise reports "Item data not loaded".
      console.error("Loading item data failed:", e);
    }
    return;
  }

  let response: WorkerResponse;
  try {
    const value = data.kind === "optimise" ? optimise(data.id, data.request) : await download(data.api, data.version);
    response = { id: data.id, type: "done", value };
  } catch (e) {
    response = { id: data.id, type: "error", error: e instanceof Error ? e.message : String(e) };
  }
  postMessage(response);
};
