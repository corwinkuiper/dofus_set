// Resource and consumable names and levels from dofusdu.de, for recognising rows of
// the Encyclopaedia's Resources and Consumables tabs (recipes can need either). Saved per game version, like the item data.

import { API, catalogue } from "#lib/state/catalogue.svelte.ts";
import type { Candidate } from "./names.ts";

const CACHE = "dofus-set:resources";
// Named for what it holds, so a change of contents is downloaded afresh.
const SAVED = "/resources-and-consumables-with-recipes.json";
const VERSION_HEADER = "x-game-version";

type Raw = {
  items: {
    ankama_id: number;
    name: string;
    level: number;
    recipe?: { item_ankama_id: number; quantity: number }[] | null;
  }[];
};

async function download(kind: "resource" | "consumable"): Promise<Candidate[]> {
  const path = kind === "resource" ? "resources" : "consumables";
  const get = async (language: "en" | "fr") => {
    const response = await fetch(`${API}/${language}/items/${path}/all`);
    if (!response.ok) throw new Error(`dofusdu.de answered ${response.status} for ${path}`);
    return ((await response.json()) as Raw).items;
  };
  const [en, fr] = await Promise.all([get("en"), get("fr")]);
  const french = new Map(fr.map((r) => [r.ankama_id, r.name]));
  return en.map((r) => ({
    id: r.ankama_id,
    names: [r.name, french.get(r.ankama_id) ?? r.name],
    level: r.level,
    kind,
    ...(r.recipe?.length ? { recipe: r.recipe.map((i): [number, number] => [i.item_ankama_id, i.quantity]) } : {}),
  }));
}

/** Every resource and consumable, from the saved copy when it's for the current game version. */
export async function loadResources(): Promise<Candidate[]> {
  await catalogue.load();
  const version = catalogue.version ?? "";
  let cache: Cache | undefined;
  try {
    cache = await caches.open(CACHE);
  } catch {
    cache = undefined;
  }
  const saved = await cache?.match(SAVED);
  if (saved && saved.headers.get(VERSION_HEADER) === version) return (await saved.json()) as Candidate[];
  try {
    const resources = (await Promise.all([download("resource"), download("consumable")])).flat();
    await cache?.put(
      SAVED,
      new Response(JSON.stringify(resources), { headers: { "content-type": "application/json", [VERSION_HEADER]: version } })
    );
    return resources;
  } catch (e) {
    // dofusdu.de unreachable: an older list beats none.
    if (saved) return (await saved.json()) as Candidate[];
    throw e;
  }
}

/** Equipment from the item data the optimiser uses. */
export function equipmentCandidates(): Candidate[] {
  return catalogue.all().map((item) => ({ id: item.id, names: [item.name.en, item.name.fr], level: item.level, kind: "equipment" as const }));
}
