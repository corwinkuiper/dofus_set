import { assetUrl } from "./stats";

export interface SlotDef {
  index: number;
  label: string;
  /** Slots that draw from the same pool of items share a kind. */
  kind: number;
  icon: string;
}

const def = (index: number, label: string, kind: number, icon: string): SlotDef => ({
  index,
  label,
  kind,
  icon: assetUrl(`icon/${icon}.svg`),
});

// Order must match `slot_index_to_item_type` in dofus_set/src/dofus_set.rs.
export const SLOTS: SlotDef[] = [
  def(0, "Hat", 0, "Hat"),
  def(1, "Cloak", 1, "Cloak"),
  def(2, "Amulet", 2, "Amulet"),
  def(3, "Ring", 3, "Ring"),
  def(4, "Ring", 3, "Ring"),
  def(5, "Belt", 5, "Belt"),
  def(6, "Boots", 6, "Boots"),
  def(7, "Weapon", 7, "Weapon"),
  def(8, "Shield", 8, "Shield"),
  def(9, "Dofus / Trophy", 9, "Dofus"),
  def(10, "Dofus / Trophy", 9, "Dofus"),
  def(11, "Dofus / Trophy", 9, "Dofus"),
  def(12, "Dofus / Trophy", 9, "Dofus"),
  def(13, "Dofus / Trophy", 9, "Dofus"),
  def(14, "Dofus / Trophy", 9, "Dofus"),
  def(15, "Pet / Mount", 15, "Pet"),
];

export const SLOT_COUNT = SLOTS.length;

/** One representative slot per kind, used to ask the engine which items fit. */
export const SLOT_KINDS = [...new Set(SLOTS.map((s) => s.kind))];

/** Visual grouping for the equipment grid. */
export const SLOT_ROWS: { name: string; slots: number[] }[] = [
  { name: "Gear", slots: [0, 1, 2, 3, 4, 5, 6, 7, 8, 15] },
  { name: "Dofus & trophies", slots: [9, 10, 11, 12, 13, 14] },
];
