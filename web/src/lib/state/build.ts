import { SLOT_COUNT } from "#lib/data/slots.ts";
import { STAT_COUNT, statIndex } from "#lib/data/stats.ts";
import type { Item } from "#lib/data/types.ts";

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
  /** Ankama item id. */
  item: number;
  /** Locked items are never swapped out by the optimiser. */
  locked: boolean;
}

export const EXCLUDE_GROUPS = [
  { key: "khardboard", label: "Khardboard items", test: (i: Item) => i.name.en.startsWith("Khardboard") },
  { key: "pet", label: "Pets", test: (i: Item) => i.typeName.en === "Pet" },
  { key: "petsmount", label: "Petsmounts", test: (i: Item) => i.typeName.en === "Petsmount" },
  { key: "dragoturkey", label: "Dragoturkeys", test: (i: Item) => i.typeName.en === "Dragoturkey" },
  { key: "rhineetle", label: "Rhineetles", test: (i: Item) => i.typeName.en === "Rhineetle" },
  { key: "seemyool", label: "Seemyools", test: (i: Item) => i.typeName.en === "Seemyool" },
] as const;

export type ExcludeGroup = (typeof EXCLUDE_GROUPS)[number]["key"];

export interface CostSettings {
  /** Use saved prices: items that can't be bought or crafted are left out. */
  enabled: boolean;
  /** Most kamas to spend on items not already in the equipment, or null for no limit. */
  budget: number | null;
  /** Score lost per million kamas spent. */
  weight: number;
}

export interface Build {
  id: string;
  name: string;
  level: number;
  considerCharacteristics: boolean;
  /** Score items at their average roll (as crafted or bought) rather than their best. */
  averageStats: boolean;
  cost: CostSettings;
  exos: { ap: boolean; mp: boolean; range: boolean };
  multiElement: boolean;
  stats: StatRow[];
  spells: Spell[];
  slots: (SlotEntry | null)[];
  /** Ankama item ids. */
  excluded: number[];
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
    averageStats: false,
    cost: { enabled: false, budget: null, weight: 0 },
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

function itemId(v: unknown): number | null {
  return Number.isInteger(v) && (v as number) >= 0 ? (v as number) : null;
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
    const item = itemId(s.item);
    return item !== null ? { item, locked: bool(s.locked, false) } : null;
  });

  const exos = isObj(raw.exos) ? raw.exos : {};
  const cost = isObj(raw.cost) ? raw.cost : {};
  const budget = num(cost.budget, -1);
  const groups = isObj(raw.excludeGroups) ? raw.excludeGroups : {};

  return {
    id: keepId ? str(raw.id, base.id) : base.id,
    name: str(raw.name, base.name).slice(0, 80) || base.name,
    level: Math.round(Math.min(200, Math.max(1, num(raw.level, base.level)))),
    considerCharacteristics: bool(raw.considerCharacteristics, true),
    averageStats: bool(raw.averageStats, false),
    cost: {
      enabled: bool(cost.enabled, false),
      budget: budget >= 0 ? Math.round(budget) : null,
      weight: Math.max(0, num(cost.weight, 0)),
    },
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
    excluded: Array.isArray(raw.excluded) ? [...new Set(raw.excluded.map(itemId).filter((x) => x !== null))] : [],
    excludeGroups: Object.fromEntries(
      Object.entries(base.excludeGroups).map(([k, v]) => [k, bool(groups[k], v)])
    ) as Build["excludeGroups"],
  };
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
