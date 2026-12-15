import { SLOTS } from "#lib/data/slots.ts";
import { STAT_COUNT } from "#lib/data/stats.ts";
import type { Item, ItemData, ItemSet, Language } from "#lib/data/types.ts";
import { engine } from "#lib/engine/pool.ts";

/** Item data comes from dofusdu.de at runtime, so game updates show up without a new release. */
export const API = "https://api.dofusdu.de/dofus3/v1";
const CACHE = "dofus-set:item-data";
// Changes whenever the engine's data format does, so older saved data isn't used.
const CACHE_KEY = "/item-data-v2.json";
const VERSION_HEADER = "x-game-version";
/** Past this, use the saved data rather than wait on dofusdu.de. */
const VERSION_TIMEOUT_MS = 5000;

function normalise(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

interface Indexed {
  item: Item;
  en: string;
  fr: string;
}

async function latestVersion(): Promise<string | undefined> {
  try {
    const response = await fetch(`${API}/meta/version`, { signal: AbortSignal.timeout(VERSION_TIMEOUT_MS) });
    if (!response.ok) return undefined;
    const body = await response.json();
    return typeof body?.version === "string" ? body.version : undefined;
  } catch {
    return undefined;
  }
}

async function openCache(): Promise<Cache | undefined> {
  try {
    return await caches.open(CACHE);
  } catch {
    // No Cache API (e.g. not a secure context): download every time.
    return undefined;
  }
}

async function readSaved(cache: Cache | undefined) {
  const response = await cache?.match(CACHE_KEY);
  if (!response) return undefined;
  return { version: response.headers.get(VERSION_HEADER) ?? "", text: await response.text() };
}

class Catalogue {
  status = $state<"idle" | "loading" | "ready" | "error">("idle");
  /** What loading is doing, for the loading message. */
  step = $state<"checking" | "downloading">("checking");
  error = $state<string>();
  /** Game version of the loaded data. */
  version = $state<string>();
  /** True when dofusdu.de couldn't be reached and saved data is in use. */
  offline = $state(false);

  // Reactive, so anything drawn before the data arrives updates once it does.
  // Always replaced whole, never mutated.
  private items = $state.raw<Indexed[]>([]);
  private byId = $state.raw(new Map<number, Item>());
  private sets = $state.raw(new Map<number, ItemSet>());
  private loading?: Promise<void>;

  load(): Promise<void> {
    this.loading ??= this.doLoad();
    return this.loading;
  }

  private async doLoad() {
    this.status = "loading";
    this.step = "checking";
    try {
      const cache = await openCache();
      const [saved, latest] = await Promise.all([readSaved(cache).catch(() => undefined), latestVersion()]);

      let text: string;
      if (saved && (!latest || saved.version === latest)) {
        text = saved.text;
        this.offline = !latest;
      } else if (latest) {
        this.step = "downloading";
        try {
          text = await engine.download(API, latest);
          await cache?.put(
            CACHE_KEY,
            new Response(text, { headers: { "content-type": "application/json", [VERSION_HEADER]: latest } })
          );
        } catch (e) {
          // A newer version exists but didn't download: older data beats none.
          if (!saved) throw e;
          console.warn("Item data update failed, using saved data:", e);
          text = saved.text;
          this.offline = true;
        }
      } else {
        throw new Error("Couldn't reach dofusdu.de, and no item data is saved from an earlier visit.");
      }

      engine.setData(text);
      this.index(JSON.parse(text) as ItemData);
      this.status = "ready";
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.status = "error";
      this.loading = undefined;
    }
  }

  private index(data: ItemData) {
    this.version = data.version;
    const sets = new Map(data.sets.map((s) => [s.id, { id: s.id, name: s.name }]));
    const byId = new Map<number, Item>();
    const items = data.items.map((record) => {
      const characteristics = new Array(STAT_COUNT).fill(0);
      for (const [stat, value] of record.stats) characteristics[stat] += value;
      const item: Item = {
        id: record.id,
        name: record.name,
        typeName: record.typeName,
        kind: record.kind,
        level: record.level,
        image: record.image,
        characteristics,
        set: (record.set !== undefined && sets.get(record.set)) || null,
        recipe: record.recipe ?? [],
      };
      byId.set(item.id, item);
      return { item, en: normalise(item.name.en), fr: normalise(item.name.fr) };
    });
    this.sets = sets;
    this.byId = byId;
    this.items = items;
  }

  get ready() {
    return this.status === "ready";
  }

  get(id: number | null | undefined): Item | undefined {
    return id == null ? undefined : this.byId.get(id);
  }

  set(id: number): ItemSet | undefined {
    return this.sets.get(id);
  }

  fitsSlot(item: Item, slot: number) {
    return item.kind === SLOTS[slot].kind;
  }

  all(): Item[] {
    return this.items.map((x) => x.item);
  }

  search(
    query: string,
    options: { slot?: number; maxLevel?: number; language: Language; limit?: number }
  ): Item[] {
    const kind = options.slot === undefined ? undefined : SLOTS[options.slot].kind;
    const terms = normalise(query).split(/\s+/).filter(Boolean);
    const scored: { item: Item; score: number }[] = [];

    for (const entry of this.items) {
      const { item } = entry;
      if (kind && item.kind !== kind) continue;
      if (options.maxLevel !== undefined && item.level > options.maxLevel) continue;

      let score = 0;
      if (terms.length > 0) {
        // Match either language so people can type the name they remember.
        const primary = options.language === "fr" ? entry.fr : entry.en;
        const secondary = options.language === "fr" ? entry.en : entry.fr;
        const s1 = scoreName(primary, terms);
        const s2 = scoreName(secondary, terms);
        score = Math.max(s1, s2 - 1);
        if (score <= 0) continue;
      }
      scored.push({ item, score });
    }

    scored.sort((a, b) => b.score - a.score || b.item.level - a.item.level);
    return scored.slice(0, options.limit ?? 60).map((x) => x.item);
  }
}

function scoreName(name: string, terms: string[]): number {
  let score = 0;
  for (const term of terms) {
    const idx = name.indexOf(term);
    if (idx < 0) return 0;
    if (idx === 0) score += 4;
    else if (name[idx - 1] === " " || name[idx - 1] === "'" || name[idx - 1] === "-") score += 3;
    else score += 1;
  }
  if (name === terms.join(" ")) score += 10;
  return score;
}

export const catalogue = new Catalogue();
