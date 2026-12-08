/** Shapes exchanged with the wasm optimiser (see wasm/src/query.rs). */

export interface LocalisedString {
  en: string;
  fr: string;
}

export type Language = keyof LocalisedString;

export interface Item {
  dofusId: number;
  name: LocalisedString;
  itemType: string;
  level: number;
  imageUrl: string;
  characteristics: number[];
  setName: LocalisedString | null;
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
  initialItems: (number | null)[];
  fixedItems: number[];
  bannedItems: number[];
  apExo: boolean;
  mpExo: boolean;
  rangeExo: boolean;
  multiElement: boolean;
  changedItemWeight: number;
  damagingMovesWeights: EngineSpell[];
  considerCharacteristics: boolean;
  iterations: number;
  initialTemperature: number;
}

export interface SetBonus {
  name: LocalisedString;
  numberOfItems: number;
  characteristics: number[];
}

export interface OptimiseResult {
  /** Higher is better. */
  score: number;
  overallCharacteristics: number[];
  items: (Item | undefined | null)[];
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
}
