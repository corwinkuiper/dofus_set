import { SLOT_COUNT } from "#lib/data/slots.ts";
import { STAT_COUNT } from "#lib/data/stats.ts";
import type { OptimiseRequest, OptimiseResult } from "#lib/data/types.ts";
import { engine, isAbort } from "#lib/engine/pool.ts";
import { EXCLUDE_GROUPS, type Build } from "./build";
import { catalogue } from "./catalogue.svelte";
import { pricing } from "./pricing.svelte";
import { store, type Settings } from "./store.svelte";

/** Score per million kamas spent, at least: small enough never to cost a stat point. */
const MIN_WEIGHT = 0.01;

/** The parts of a request that change what the best set is (not how hard we look). */
function buildRequest(build: Build): Omit<OptimiseRequest, "iterations" | "initialTemperature" | "itemCosts"> {
  const weights = new Array(STAT_COUNT).fill(0);
  const targets: (number | null)[] = new Array(STAT_COUNT).fill(null);
  const minimums: (number | null)[] = new Array(STAT_COUNT).fill(null);
  for (const row of build.stats) {
    weights[row.stat] = row.weight || 0;
    targets[row.stat] = row.cap;
    minimums[row.stat] = row.min;
  }

  const slotItems = build.slots.map((s) => catalogue.get(s?.item));
  const groups = EXCLUDE_GROUPS.filter((g) => build.excludeGroups[g.key]);
  const banned = new Set<number>();
  for (const id of build.excluded) banned.add(id);
  if (groups.length > 0) {
    for (const item of catalogue.all()) if (groups.some((g) => g.test(item))) banned.add(item.id);
  }

  return {
    weights,
    targets,
    minimums,
    maxLevel: build.level,
    initialItems: slotItems.map((x) => x?.id ?? null),
    fixedItems: build.slots.flatMap((s, i) => (s?.locked && slotItems[i] ? [i] : [])),
    bannedItems: [...banned].sort((a, b) => a - b),
    apExo: build.exos.ap,
    mpExo: build.exos.mp,
    rangeExo: build.exos.range,
    multiElement: build.multiElement,
    changedItemWeight: 0,
    damagingMovesWeights: build.spells.map((s) => ({
      weight: s.weight || 0,
      baseDamage: s.normal.map((x) => x || 0),
      baseCritDamage: s.crit.map((x) => x || 0),
      baseCritPercent: Math.round(s.critChance || 0),
      critModifyable: s.critModifiable,
    })),
    considerCharacteristics: build.considerCharacteristics,
    averageStats: build.averageStats,
    budget: build.cost.enabled ? build.cost.budget : null,
    // Even at a weight of 0, spending should break ties: otherwise any spare budget goes on
    // items that add nothing, and owned items are swapped for bought ones just as good.
    costWeight: build.cost.enabled ? Math.max(build.cost.weight, MIN_WEIGHT) / 1_000_000 : 0,
  };
}

/** Identifies what a result was made from: the build, and the prices when it uses them. */
export function requestKey(build: Build) {
  const base = buildRequest(build);
  return JSON.stringify(build.cost.enabled ? { ...base, prices: pricing.stamp } : base);
}

export interface BuildResult {
  result: OptimiseResult;
  /** The result this one replaced, for showing what changed. */
  previous?: OptimiseResult;
  /** `requestKey` of the build it was made for. */
  key: string;
  /** Spell names at the time, so damage figures stay labelled. */
  spellNames: string[];
  finishedAt: number;
  stoppedEarly: boolean;
  runs: number;
}

const RESULTS_KEY = "dofus-set:results:v1";

class Runner {
  running = $state(false);
  /** 0–1 across all parallel runs; in keep-searching mode, of the current round. */
  progress = $state(0);
  runsDone = $state(0);
  /** Which round of parallel runs is going, counting from 1. */
  round = $state(0);
  startedAt = $state(0);
  now = $state(0);
  error = $state<string>();
  /** The build being optimised, which may not be the one on screen. */
  buildId = $state<string>();
  /** Best set found so far in the current run. */
  live = $state<OptimiseResult>();
  /** Last result per build id. */
  results = $state<Record<string, BuildResult>>({});

  private controller?: AbortController;

  constructor() {
    if (typeof localStorage === "undefined") return;
    try {
      const saved = JSON.parse(localStorage.getItem(RESULTS_KEY) ?? "{}");
      if (saved && typeof saved === "object") this.results = saved;
    } catch {
      // Ignore: results are a convenience.
    }
    $effect.root(() => {
      $effect(() => {
        const ids = new Set(store.builds.map((b) => b.id));
        const kept = Object.fromEntries(
          Object.entries(this.results).filter(([id]) => ids.has(id)).map(([id, r]) => [id, { ...r, previous: undefined }])
        );
        try {
          localStorage.setItem(RESULTS_KEY, JSON.stringify(kept));
        } catch {
          // Storage full: not worth bothering anyone about.
        }
      });
    });
  }

  get elapsed() {
    return this.running ? this.now - this.startedAt : 0;
  }

  async start(build: Build, settings: Settings) {
    if (this.running) return;
    this.error = undefined;
    try {
      await catalogue.load();
      if (!catalogue.ready) throw new Error(catalogue.error ?? "Item data failed to load");
    } catch (e) {
      this.error = String(e);
      return;
    }

    const snapshot = $state.snapshot(build) as Build;
    if (snapshot.cost.enabled) {
      await pricing.load();
      if (pricing.status !== "ready") {
        this.error = `Prices couldn't be worked out: ${pricing.error}`;
        return;
      }
    }
    const base = buildRequest(snapshot);
    const request: OptimiseRequest = {
      ...base,
      itemCosts: snapshot.cost.enabled ? pricing.equipmentCosts() : null,
      iterations: Math.max(1000, Math.round(settings.iterations)),
      initialTemperature: Math.max(1, settings.temperature),
    };
    const key = requestKey(snapshot);
    const spellNames = snapshot.spells.map((s) => s.name);

    const controller = new AbortController();
    this.controller = controller;
    this.running = true;
    this.buildId = snapshot.id;
    this.live = undefined;
    this.progress = 0;
    this.runsDone = 0;
    this.round = 0;
    this.startedAt = this.now = performance.now();
    const ticker = setInterval(() => (this.now = performance.now()), 250);

    let best: OptimiseResult | undefined;
    const consider = (r: OptimiseResult | undefined) => {
      if (r && (!best || r.score > best.score)) {
        best = r;
        this.live = r;
      }
    };

    let failure: unknown;
    try {
      do {
        this.round++;
        const parallel = engine.parallelism;
        const progress = new Array(parallel).fill(0);
        const runs = Array.from({ length: parallel }, (_, i) =>
          engine
            .optimise(request, {
              signal: controller.signal,
              onProgress: (p, r) => {
                progress[i] = p;
                this.progress = progress.reduce((a, b) => a + b, 0) / parallel;
                consider(r);
              },
            })
            .then((r) => {
              progress[i] = 1;
              this.runsDone++;
              consider(r);
            })
        );
        const settled = await Promise.allSettled(runs);
        const errors = settled.flatMap((s) => (s.status === "rejected" && !isAbort(s.reason) ? [s.reason] : []));
        if (errors.length === settled.length) throw errors[0];
      } while (store.settings.keepSearching && !controller.signal.aborted);
    } catch (e) {
      failure = e;
    } finally {
      clearInterval(ticker);
      this.running = false;
      this.controller = undefined;
    }

    if (failure) this.error = failure instanceof Error ? failure.message : String(failure);

    if (best) {
      const previous = this.results[snapshot.id]?.result;
      this.results[snapshot.id] = {
        result: best,
        previous,
        key,
        spellNames,
        finishedAt: Date.now(),
        stoppedEarly: controller.signal.aborted && this.runsDone === 0,
        runs: this.runsDone,
      };
    }
    this.live = undefined;
  }

  stop() {
    this.controller?.abort();
  }
}

export const runner = new Runner();
export { SLOT_COUNT };
