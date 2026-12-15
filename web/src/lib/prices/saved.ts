// Prices read from the game, kept in the browser between visits.

const KEY = "dofus-set:item-prices:v1";

export type SavedPrice = {
  /** Average price in kamas; null when the game shows none ("---"): the item can't be bought. */
  price: number | null;
  /** When it was read (ISO date and time). */
  at: string;
  kind: "equipment" | "resource" | "consumable";
  /** Set when someone typed it in rather than it being read for sure. */
  entered?: boolean;
};

export type SavedPrices = Record<number, SavedPrice>;

export function loadPrices(): SavedPrices {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as SavedPrices) : {};
  } catch {
    return {};
  }
}

/** Add or replace prices (the newest reading of an item wins). */
export function savePrices(update: SavedPrices): SavedPrices {
  const all = { ...loadPrices(), ...update };
  localStorage.setItem(KEY, JSON.stringify(all));
  return all;
}

export function clearPrices() {
  localStorage.removeItem(KEY);
}

const KINDS = new Set(["equipment", "resource", "consumable"]);

function isSavedPrice(p: unknown): p is SavedPrice {
  if (!p || typeof p !== "object") return false;
  const { price, at, kind } = p as Record<string, unknown>;
  return (
    (price === null || (typeof price === "number" && Number.isFinite(price) && price >= 0)) &&
    typeof at === "string" &&
    !Number.isNaN(Date.parse(at)) &&
    typeof kind === "string" &&
    KINDS.has(kind)
  );
}

/**
 * Merge prices from an exported file into the saved ones. Where both have an item, the
 * newer price is kept. Throws if the file isn't a price export.
 */
export function importPrices(text: string): { prices: SavedPrices; added: number; updated: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("not a price file");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a price file");
  const current = loadPrices();
  const update: SavedPrices = {};
  let added = 0;
  let updated = 0;
  let valid = 0;
  for (const [key, p] of Object.entries(parsed)) {
    const id = Number(key);
    if (!Number.isInteger(id) || !isSavedPrice(p)) continue;
    valid++;
    const old = current[id];
    if (!old) added++;
    else if (Date.parse(p.at) > Date.parse(old.at)) updated++;
    else continue;
    update[id] = { price: p.price, at: p.at, kind: p.kind, ...(p.entered && { entered: true }) };
  }
  if (valid === 0) throw new Error("no prices in this file");
  return { prices: savePrices(update), added, updated };
}
