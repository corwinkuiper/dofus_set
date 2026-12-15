/** Shapes exchanged with the wasm optimiser (see wasm/src/query.rs and dofus_items/src/lib.rs). */

export interface LocalisedString {
  en: string;
  fr: string;
}

export type Language = keyof LocalisedString;

/** Which slots an item fits in. Matches `ItemType` in dofus_items. */
export type ItemKind = "Mount" | "Weapon" | "Hat" | "Cloak" | "Amulet" | "Ring" | "Belt" | "Boot" | "Shield" | "Dofus";

/** Item data as the engine loads it (`ItemData` in dofus_items). */
export interface ItemData {
  version: string;
  items: {
    id: number;
    name: LocalisedString;
    typeName: LocalisedString;
    kind: ItemKind;
    level: number;
    image: string;
    set?: number;
    /** `[stat index, value]` pairs, at the best roll. */
    stats: [number, number][];
    /** The same at the average roll, when that differs. */
    averageStats?: [number, number][];
    /** `[ingredient id, quantity]` pairs, when it can be crafted. */
    recipe?: [number, number][];
  }[];
  sets: { id: number; name: LocalisedString }[];
}

export interface ItemSet {
  id: number;
  name: LocalisedString;
}

export interface Item {
  /** Ankama's id: stays the same across game updates. */
  id: number;
  name: LocalisedString;
  /** The game's item type, e.g. "Sword" or "Trophy". */
  typeName: LocalisedString;
  kind: ItemKind;
  level: number;
  image: string;
  characteristics: number[];
  set: ItemSet | null;
  /** `[ingredient id, quantity]` pairs; empty when it can't be crafted. */
  recipe: [number, number][];
}

export interface EngineSpell {
  weight: number;
  baseDamage: number[];
  baseCritDamage: number[];
  baseCritPercent: number;
  critModifyable: boolean;
}

export interface OptimiseRequest {
  weights: number[];
  /** Points above a target add nothing. */
  targets: (number | null)[];
  /** Sets below a minimum are penalised and reported as invalid. */
  minimums: (number | null)[];
  maxLevel: number;
  /** Item ids per slot. */
  initialItems: (number | null)[];
  /** Slot indexes. */
  fixedItems: number[];
  /** Item ids. */
  bannedItems: number[];
  apExo: boolean;
  mpExo: boolean;
  rangeExo: boolean;
  multiElement: boolean;
  changedItemWeight: number;
  damagingMovesWeights: EngineSpell[];
  considerCharacteristics: boolean;
  /** Score items at their average roll rather than their best. */
  averageStats: boolean;
  /** `[item id, kamas]` for items that can be had; null leaves cost out. */
  itemCosts: [number, number][] | null;
  /** Most kamas to spend, or null for no limit. */
  budget: number | null;
  /** Score lost per kama spent. */
  costWeight: number;
  iterations: number;
  initialTemperature: number;
}

export interface SetBonus {
  /** Set id. */
  id: number;
  numberOfItems: number;
  characteristics: number[];
}

export interface OptimiseResult {
  /** Higher is better. */
  score: number;
  overallCharacteristics: number[];
  /** Item id per slot. */
  items: (number | null)[];
  setBonuses: SetBonus[];
  /** Characteristic points spent: Vitality, Wisdom, Agility, Chance, Strength, Intelligence. */
  characteristics: number[];
  /** False when an item condition, level limit or minimum is not met. */
  valid: boolean;
  /** Per slot: the item there has a condition the set does not meet. */
  unmetConditions: boolean[];
  /** Stat indexes below their minimum. */
  unmetMinimums: number[];
  damagingMoveAverageBaseDamage: number[];
  /** Kamas for the items not in the starting set (0 without prices; missing in older results). */
  cost?: number;
  overBudget?: boolean;
}
