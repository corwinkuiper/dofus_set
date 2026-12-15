// What items cost: the cheaper of buying one (at its average price) and crafting it
// from ingredients, each of which is in turn bought or crafted, whichever is cheaper.

/** `[ingredient id, quantity]` pairs. */
export type Recipe = [number, number][];

export type ItemCost = {
  kamas: number;
  how: "buy" | "craft";
};

/**
 * Cheapest way to get each item that can be had at all. Items with no price (or a price
 * of null: none for sale) and no recipe whose ingredients can all be had are left out:
 * they can't be had.
 */
export function cheapestCosts(prices: Map<number, number | null>, recipes: Map<number, Recipe>): Map<number, ItemCost> {
  const done = new Map<number, ItemCost | null>();
  const inProgress = new Set<number>();

  const cost = (id: number): ItemCost | null => {
    const known = done.get(id);
    if (known !== undefined) return known;
    // A recipe that needs itself, however indirectly, can't be the way to get it.
    if (inProgress.has(id)) return null;
    inProgress.add(id);

    const price = prices.get(id);
    let best: ItemCost | null = price != null && Number.isFinite(price) && price >= 0 ? { kamas: price, how: "buy" } : null;
    const recipe = recipes.get(id);
    if (recipe && recipe.length > 0) {
      let total = 0;
      for (const [ingredient, quantity] of recipe) {
        const c = cost(ingredient);
        if (!c) {
          total = Infinity;
          break;
        }
        total += c.kamas * quantity;
      }
      if (Number.isFinite(total) && (!best || total < best.kamas)) best = { kamas: total, how: "craft" };
    }

    inProgress.delete(id);
    // Only settle answers reached without running into a loop: one found mid-loop may
    // have missed the way round it.
    if (inProgress.size === 0 || best) done.set(id, best);
    return best;
  };

  const all = new Set([...prices.keys(), ...recipes.keys()]);
  const result = new Map<number, ItemCost>();
  for (const id of all) {
    const c = cost(id);
    if (c) result.set(id, c);
  }
  return result;
}
