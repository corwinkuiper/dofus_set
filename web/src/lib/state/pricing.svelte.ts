// Item costs for the optimiser, from the prices saved on the prices page and the
// game's recipes: each item at the cheaper of buying it and crafting it.

import { cheapestCosts, type ItemCost, type Recipe } from "#lib/prices/costs.ts";
import { loadResources } from "#lib/prices/resources.ts";
import { loadPrices, type SavedPrices } from "#lib/prices/saved.ts";
import { catalogue } from "./catalogue.svelte.ts";

class Pricing {
  status = $state<"idle" | "loading" | "ready" | "error">("idle");
  error = $state<string>();
  /** Cheapest cost of every item that can be had. Replaced whole, never mutated. */
  costs = $state.raw(new Map<number, ItemCost>());
  /** Number of saved prices. */
  saved = $state(0);
  /** Changes whenever the saved prices do: part of a result's key, so results go stale. */
  stamp = $state("");
  /** Of every item the optimiser knows, how many can be had. */
  equipmentPriced = $state(0);

  private recipes?: Promise<Map<number, Recipe>>;

  /** Load recipes once, then work costs out from the prices saved now. */
  async load(): Promise<void> {
    if (this.status === "idle" || this.status === "error") this.status = "loading";
    try {
      await catalogue.load();
      this.recipes ??= (async () => {
        const recipes = new Map<number, Recipe>();
        for (const r of await loadResources()) if (r.recipe) recipes.set(r.id, r.recipe);
        for (const item of catalogue.all()) if (item.recipe.length > 0) recipes.set(item.id, item.recipe);
        return recipes;
      })();
      const recipes = await this.recipes;
      this.update(loadPrices(), recipes);
      this.status = "ready";
    } catch (e) {
      this.recipes = undefined;
      this.error = e instanceof Error ? e.message : String(e);
      this.status = "error";
    }
  }

  private update(saved: SavedPrices, recipes: Map<number, Recipe>) {
    const prices = new Map<number, number | null>();
    let latest = "";
    for (const [id, p] of Object.entries(saved)) {
      prices.set(Number(id), p.price);
      if (p.at > latest) latest = p.at;
    }
    this.costs = cheapestCosts(prices, recipes);
    this.saved = prices.size;
    this.stamp = `${prices.size}@${latest}`;
    this.equipmentPriced = catalogue.all().filter((i) => this.costs.has(i.id)).length;
  }

  /** `[item id, kamas]` for every piece of equipment that can be had. */
  equipmentCosts(): [number, number][] {
    return catalogue.all().flatMap((i): [number, number][] => {
      const c = this.costs.get(i.id);
      return c ? [[i.id, Math.round(c.kamas)]] : [];
    });
  }
}

export const pricing = new Pricing();

// Prices saved in another tab (the prices page) apply here without a reload.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key?.startsWith("dofus-set:item-prices") && pricing.status === "ready") void pricing.load();
  });
}
