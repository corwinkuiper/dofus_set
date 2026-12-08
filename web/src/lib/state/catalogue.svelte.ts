import { SLOT_KINDS, SLOTS } from "$lib/data/slots";
import type { Item, Language } from "$lib/data/types";
import { engine } from "$lib/engine/pool";

/**
 * Items are stored in builds as `{ id, name }`. Engine ids are indexes into the
 * compiled item list, so they shift whenever the item data is updated; the
 * English name lets us find the item again when that happens.
 */
export interface ItemRef {
  id: number;
  name: string;
}

export function toRef(item: Item): ItemRef {
  return { id: item.dofusId, name: item.name.en };
}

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

class Catalogue {
  status = $state<"idle" | "loading" | "ready" | "error">("idle");
  error = $state<string>();

  private items: Indexed[] = [];
  private byId = new Map<number, Item>();
  private byName = new Map<string, Item>();
  private kindOf = new Map<number, Set<number>>();
  private loading?: Promise<void>;

  load(): Promise<void> {
    this.loading ??= this.doLoad();
    return this.loading;
  }

  private async doLoad() {
    this.status = "loading";
    try {
      const [all, ...perKind] = await Promise.all([
        engine.allItems(),
        ...SLOT_KINDS.map((kind) => engine.itemsInSlot(kind)),
      ]);
      this.items = all.map((item) => ({
        item,
        en: normalise(item.name.en),
        fr: normalise(item.name.fr),
      }));
      for (const item of all) {
        this.byId.set(item.dofusId, item);
        this.byName.set(item.name.en, item);
      }
      SLOT_KINDS.forEach((kind, i) => {
        this.kindOf.set(kind, new Set(perKind[i].map((x) => x.dofusId)));
      });
      this.status = "ready";
    } catch (e) {
      this.error = String(e);
      this.status = "error";
      this.loading = undefined;
    }
  }

  get ready() {
    return this.status === "ready";
  }

  resolve(ref: ItemRef | null | undefined): Item | undefined {
    if (!ref) return undefined;
    const byId = this.byId.get(ref.id);
    if (byId && byId.name.en === ref.name) return byId;
    return this.byName.get(ref.name);
  }

  /** Re-point a stored reference at the current item data. */
  refresh(ref: ItemRef): ItemRef {
    const item = this.resolve(ref);
    return item ? toRef(item) : ref;
  }

  fitsSlot(item: Item, slot: number) {
    return this.kindOf.get(SLOTS[slot].kind)?.has(item.dofusId) ?? false;
  }

  all(): Item[] {
    return this.items.map((x) => x.item);
  }

  search(
    query: string,
    options: { slot?: number; maxLevel?: number; language: Language; limit?: number }
  ): Item[] {
    const allowed = options.slot === undefined ? undefined : this.kindOf.get(SLOTS[options.slot].kind);
    const terms = normalise(query).split(/\s+/).filter(Boolean);
    const scored: { item: Item; score: number }[] = [];

    for (const entry of this.items) {
      const { item } = entry;
      if (allowed && !allowed.has(item.dofusId)) continue;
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
