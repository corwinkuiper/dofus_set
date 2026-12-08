import { assetUrl } from "./stats";
import type { ItemKind } from "./types";

export interface SlotDef {
  index: number;
  label: string;
  /** Which items fit. */
  kind: ItemKind;
  icon: string;
}

const def = (index: number, label: string, kind: ItemKind, icon: string): SlotDef => ({
  index,
  label,
  kind,
  icon: assetUrl(`icon/${icon}.svg`),
});

// Order and kinds must match `slot_index_to_item_type` in dofus_set/src/dofus_set.rs.
export const SLOTS: SlotDef[] = [
  def(0, "Hat", "Hat", "Hat"),
  def(1, "Cloak", "Cloak", "Cloak"),
  def(2, "Amulet", "Amulet", "Amulet"),
  def(3, "Ring", "Ring", "Ring"),
  def(4, "Ring", "Ring", "Ring"),
  def(5, "Belt", "Belt", "Belt"),
  def(6, "Boots", "Boot", "Boots"),
  def(7, "Weapon", "Weapon", "Weapon"),
  def(8, "Shield", "Shield", "Shield"),
  def(9, "Dofus / Trophy", "Dofus", "Dofus"),
  def(10, "Dofus / Trophy", "Dofus", "Dofus"),
  def(11, "Dofus / Trophy", "Dofus", "Dofus"),
  def(12, "Dofus / Trophy", "Dofus", "Dofus"),
  def(13, "Dofus / Trophy", "Dofus", "Dofus"),
  def(14, "Dofus / Trophy", "Dofus", "Dofus"),
  def(15, "Pet / Mount", "Mount", "Pet"),
];

export const SLOT_COUNT = SLOTS.length;

/** Visual grouping for the equipment grid. */
export const SLOT_ROWS: { name: string; slots: number[] }[] = [
  { name: "Gear", slots: [0, 1, 2, 3, 4, 5, 6, 7, 8, 15] },
  { name: "Dofus & trophies", slots: [9, 10, 11, 12, 13, 14] },
];
