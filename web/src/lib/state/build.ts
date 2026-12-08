import { SLOT_COUNT } from "$lib/data/slots";
import { STAT_COUNT, statIndex } from "$lib/data/stats";
import type { Item } from "$lib/data/types";
import type { ItemRef } from "./catalogue.svelte";

export interface StatRow {
  stat: number;
  /** Score for each point of the stat. */
  weight: number;
  /** The optimiser must reach at least this much. */
  min: number | null;
  /** Points above the cap add nothing to the score. */
  cap: number | null;
}

export interface Spell {
  id: string;
  name: string;
  weight: number;
  /** Per element, in `ELEMENTS` order. */
  normal: number[];
  crit: number[];
  critChance: number;
  critModifiable: boolean;
}

export interface SlotEntry {
  item: ItemRef;
  /** Locked items are never swapped out by the optimiser. */
  locked: boolean;
}

export const EXCLUDE_GROUPS = [
  { key: "khardboard", label: "Khardboard items", test: (i: Item) => i.name.en.startsWith("Khardboard") },
  { key: "pet", label: "Pets", test: (i: Item) => i.itemType === "Pet" },
  { key: "petsmount", label: "Petsmounts", test: (i: Item) => i.itemType === "Petsmount" },
  { key: "dragoturkey", label: "Dragoturkeys", test: (i: Item) => i.name.en.endsWith("Dragoturkey") },
  { key: "rhineetle", label: "Rhineetles", test: (i: Item) => i.name.en.endsWith("Rhineetle") },
  { key: "seemyool", label: "Seemyools", test: (i: Item) => i.name.en.endsWith("Seemyool") },
] as const;

export type ExcludeGroup = (typeof EXCLUDE_GROUPS)[number]["key"];

export interface Build {
  id: string;
  name: string;
  level: number;
  considerCharacteristics: boolean;
  exos: { ap: boolean; mp: boolean; range: boolean };
  multiElement: boolean;
  stats: StatRow[];
  spells: Spell[];
  slots: (SlotEntry | null)[];
  excluded: ItemRef[];
  excludeGroups: Record<ExcludeGroup, boolean>;
}

export function newId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

export function defaultStats(): StatRow[] {
  return [
    { stat: statIndex("AP"), weight: 100, min: null, cap: null },
    { stat: statIndex("MP"), weight: 100, min: null, cap: null },
    { stat: statIndex("Range"), weight: 50, min: null, cap: null },
    { stat: statIndex("Vitality"), weight: 0.01, min: null, cap: null },
  ];
}

export function newSpell(name: string): Spell {
  return {
    id: newId(),
    name,
    weight: 1,
    normal: [0, 0, 0, 0, 0],
    crit: [0, 0, 0, 0, 0],
    critChance: 0,
    critModifiable: true,
  };
}

export function newBuild(name = "New build"): Build {
  return {
    id: newId(),
    name,
    level: 200,
    considerCharacteristics: true,
    exos: { ap: false, mp: false, range: false },
    multiElement: false,
    stats: defaultStats(),
    spells: [],
    slots: new Array(SLOT_COUNT).fill(null),
    excluded: [],
    excludeGroups: {
      khardboard: true,
      pet: false,
      petsmount: false,
      dragoturkey: false,
      rhineetle: false,
      seemyool: false,
    },
  };
}

// ---------------------------------------------------------------------------
// Validation: everything that comes from storage, a file or a link goes
// through here so a bad value can't break the page.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const str = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback);

function itemRef(v: unknown): ItemRef | null {
  if (!isObj(v) || typeof v.name !== "string") return null;
  return { id: num(v.id, -1), name: v.name };
}

function damageRow(v: unknown): number[] {
  const arr = Array.isArray(v) ? v : [];
  return Array.from({ length: 5 }, (_, i) => num(arr[i], 0));
}

export function sanitiseBuild(raw: unknown, keepId = true): Build {
  const base = newBuild();
  if (!isObj(raw)) return base;

  const seen = new Set<number>();
  const stats = Array.isArray(raw.stats)
    ? raw.stats.flatMap((r): StatRow[] => {
        if (!isObj(r)) return [];
        const stat = num(r.stat, -1);
        if (stat < 0 || stat >= STAT_COUNT || seen.has(stat)) return [];
        seen.add(stat);
        const optional = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
        return [{ stat, weight: num(r.weight, 0), min: optional(r.min), cap: optional(r.cap) }];
      })
    : base.stats;

  const rawSlots = Array.isArray(raw.slots) ? raw.slots : [];
  const slots = Array.from({ length: SLOT_COUNT }, (_, i): SlotEntry | null => {
    const s = rawSlots[i];
    if (!isObj(s)) return null;
    const item = itemRef(s.item);
    return item ? { item, locked: bool(s.locked, false) } : null;
  });

  const exos = isObj(raw.exos) ? raw.exos : {};
  const groups = isObj(raw.excludeGroups) ? raw.excludeGroups : {};

  return {
    id: keepId ? str(raw.id, base.id) : base.id,
    name: str(raw.name, base.name).slice(0, 80) || base.name,
    level: Math.round(Math.min(200, Math.max(1, num(raw.level, base.level)))),
    considerCharacteristics: bool(raw.considerCharacteristics, true),
    exos: { ap: bool(exos.ap, false), mp: bool(exos.mp, false), range: bool(exos.range, false) },
    multiElement: bool(raw.multiElement, false),
    stats,
    spells: Array.isArray(raw.spells)
      ? raw.spells.filter(isObj).map((s, i) => ({
          id: newId(),
          name: str(s.name, `Spell ${i + 1}`),
          weight: num(s.weight, 1),
          normal: damageRow(s.normal),
          crit: damageRow(s.crit),
          critChance: num(s.critChance, 0),
          critModifiable: bool(s.critModifiable, true),
        }))
      : [],
    slots,
    excluded: Array.isArray(raw.excluded) ? raw.excluded.map(itemRef).filter((x) => x !== null) : [],
    excludeGroups: Object.fromEntries(
      Object.entries(base.excludeGroups).map(([k, v]) => [k, bool(groups[k], v)])
    ) as Build["excludeGroups"],
  };
}

/**
 * Converts the state saved by the previous version of the site, so nobody
 * loses their setup when the new one ships.
 */
export function migrateLegacy(raw: unknown): Build | null {
  if (!isObj(raw)) return null;
  const build = newBuild("My build");
  build.level = Math.round(Math.min(200, Math.max(1, num(raw.level, 200))));

  const weights = Array.isArray(raw.basicStat) ? raw.basicStat : [];
  const targets = Array.isArray(raw.targetStat) ? raw.targetStat : [];
  build.stats = [];
  for (let i = 0; i < STAT_COUNT; i++) {
    const weight = num(weights[i], 0);
    const cap = typeof targets[i] === "number" ? (targets[i] as number) : null;
    if (weight !== 0 || cap !== null) build.stats.push({ stat: i, weight, min: null, cap });
  }

  const legacyRef = (v: unknown): ItemRef | null =>
    isObj(v) && isObj(v.name) && typeof v.name.en === "string" ? { id: num(v.dofusId, -1), name: v.name.en } : null;

  const fixed = Array.isArray(raw.fixedItems) ? raw.fixedItems : [];
  const initial = Array.isArray(raw.initialItems) ? raw.initialItems : [];
  build.slots = build.slots.map((_, i) => {
    const item = legacyRef(initial[i]);
    return item ? { item, locked: fixed.includes(i) } : null;
  });
  build.excluded = (Array.isArray(raw.bannedItems) ? raw.bannedItems : []).map(legacyRef).filter((x) => x !== null);

  build.spells = (Array.isArray(raw.rawSpells) ? raw.rawSpells : []).filter(isObj).map((s, i) => ({
    ...newSpell(`Spell ${i + 1}`),
    weight: num(s.weight, 1),
    normal: damageRow(s.baseDamage),
    crit: damageRow(s.baseCritDamage),
    critChance: num(s.baseCritPercent, 0),
    critModifiable: bool(s.critModifyable, true),
  }));

  build.exos = { ap: bool(raw.apExo, false), mp: bool(raw.mpExo, false), range: bool(raw.rangeExo, false) };
  build.multiElement = bool(raw.multiElement, false);
  build.considerCharacteristics = bool(raw.considerCharacteristicPoints, true);
  build.excludeGroups = {
    khardboard: bool(raw.banKhardboard, true),
    pet: bool(raw.banPet, false),
    petsmount: bool(raw.banPetsmount, false),
    dragoturkey: bool(raw.banDragoturkey, false),
    rhineetle: bool(raw.banRhineetle, false),
    seemyool: bool(raw.banSeemyool, false),
  };
  return build;
}

// ---------------------------------------------------------------------------
// Sharing: a build is gzip-compressed JSON in the URL fragment.

function toBase64Url(bytes: Uint8Array) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string) {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export function exportable(build: Build) {
  // Spell ids are only used for list keys.
  const { id: _id, ...rest } = build;
  return { ...rest, spells: build.spells.map(({ id: _sid, ...s }) => s) };
}

export async function encodeBuild(build: Build): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(exportable(build)));
  return toBase64Url(await pipe(json, new CompressionStream("gzip")));
}

export async function decodeBuild(text: string): Promise<Build> {
  const bytes = await pipe(fromBase64Url(text), new DecompressionStream("gzip"));
  return sanitiseBuild(JSON.parse(new TextDecoder().decode(bytes)), false);
}
