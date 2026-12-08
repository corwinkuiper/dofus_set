// Stat order must match `dofus_characteristics::Stat` in the Rust crate.
const STAT_NAMES = [
  "AP",
  "MP",
  "Range",
  "Vitality",
  "Agility",
  "Chance",
  "Strength",
  "Intelligence",
  "Power",
  "Critical",
  "Wisdom",
  "AP Reduction",
  "AP Parry",
  "MP Reduction",
  "MP Parry",
  "Heals",
  "Lock",
  "Dodge",
  "Initiative",
  "Summons",
  "Prospecting",
  "Pods",
  "Damage",
  "Critical Damage",
  "Neutral Damage",
  "Earth Damage",
  "Fire Damage",
  "Water Damage",
  "Air Damage",
  "Reflect",
  "Trap Damage",
  "Power (traps)",
  "Pushback Damage",
  "% Spell Damage",
  "% Weapon Damage",
  "% Ranged Damage",
  "% Melee Damage",
  "Neutral Resistance",
  "% Neutral Resistance",
  "Earth Resistance",
  "% Earth Resistance",
  "Fire Resistance",
  "% Fire Resistance",
  "Water Resistance",
  "% Water Resistance",
  "Air Resistance",
  "% Air Resistance",
  "Critical Resistance",
  "Pushback Resistance",
  "% Ranged Resistance",
  "% Melee Resistance",
] as const;

export type StatName = (typeof STAT_NAMES)[number];
export const STAT_COUNT = STAT_NAMES.length;
export const statNames: readonly StatName[] = STAT_NAMES;

// https://github.com/dofuslab/dofuslab/blob/c511a527c5bc4a256dc9fad6009e7b7a750035c3/client/common/constants.ts#L9
const STAT_ICONS = [
  "Action_Point",
  "Movement_Point",
  "Range",
  "Vitality",
  "Agility",
  "Chance",
  "Strength",
  "Intelligence",
  "Power",
  "Critical_Hit",
  "Wisdom",
  "AP_Reduction",
  "AP_Parry",
  "MP_Reduction",
  "MP_Parry",
  "Heals",
  "Lock",
  "Dodge",
  "Initiative",
  "Summon",
  "Prospecting",
  "Pods",
  "Damage",
  "Critical_Damage",
  "Neutral",
  "Strength",
  "Intelligence",
  "Chance",
  "Agility",
  "Reflect",
  "Trap_Damage",
  "Trap_Power",
  "Pushback_Damage",
  "Spell_Damage",
  "Weapon_Damage",
  "Ranged_Damage",
  "Melee_Damage",
  "Neutral_square",
  "Neutral_square",
  "Earth_square",
  "Earth_square",
  "Fire_square",
  "Fire_square",
  "Water_square",
  "Water_square",
  "Air_square",
  "Air_square",
  "Critical_Resistance",
  "Pushback_Resistance",
  "Ranged_Resistance",
  "Melee_Resistance",
];

const indexByName = new Map<string, number>(
  STAT_NAMES.map((name, idx) => [name, idx])
);

export function statIndex(name: StatName): number {
  return indexByName.get(name)!;
}

export function assetUrl(path: string): string {
  return `https://d2iuiayak06k8j.cloudfront.net/${path}`;
}

export function statIcon(index: number): string {
  return assetUrl(`icon/${STAT_ICONS[index]}.svg`);
}

/** "12 % Spell Damage" reads badly; render percent stats as "12% Spell Damage". */
export function formatStat(index: number, value: number): string {
  const name = STAT_NAMES[index];
  if (name.startsWith("% ")) return `${value}% ${name.slice(2)}`;
  return `${value} ${name}`;
}

export function statLabel(index: number): string {
  const name = STAT_NAMES[index];
  return name.startsWith("% ") ? `${name.slice(2)} %` : name;
}

export interface StatGroup {
  name: string;
  stats: number[];
}

const group = (name: string, stats: StatName[]): StatGroup => ({
  name,
  stats: stats.map(statIndex),
});

export const STAT_GROUPS: StatGroup[] = [
  group("Core", ["AP", "MP", "Range", "Vitality", "Wisdom", "Summons"]),
  group("Elements", ["Strength", "Intelligence", "Chance", "Agility", "Power", "Critical", "Heals"]),
  group("Damage", [
    "Damage",
    "Critical Damage",
    "Neutral Damage",
    "Earth Damage",
    "Fire Damage",
    "Water Damage",
    "Air Damage",
    "% Spell Damage",
    "% Weapon Damage",
    "% Ranged Damage",
    "% Melee Damage",
    "Pushback Damage",
    "Trap Damage",
    "Power (traps)",
    "Reflect",
  ]),
  group("Resistances", [
    "% Neutral Resistance",
    "% Earth Resistance",
    "% Fire Resistance",
    "% Water Resistance",
    "% Air Resistance",
    "Neutral Resistance",
    "Earth Resistance",
    "Fire Resistance",
    "Water Resistance",
    "Air Resistance",
    "Critical Resistance",
    "Pushback Resistance",
    "% Ranged Resistance",
    "% Melee Resistance",
  ]),
  group("Utility", [
    "Initiative",
    "Lock",
    "Dodge",
    "AP Reduction",
    "AP Parry",
    "MP Reduction",
    "MP Parry",
    "Prospecting",
    "Pods",
  ]),
];

/** Elements in the order the engine expects spell damage. */
export const ELEMENTS = [
  { name: "Neutral", icon: statIcon(statIndex("Neutral Damage")) },
  { name: "Air", icon: statIcon(statIndex("Air Damage")) },
  { name: "Water", icon: statIcon(statIndex("Water Damage")) },
  { name: "Earth", icon: statIcon(statIndex("Earth Damage")) },
  { name: "Fire", icon: statIcon(statIndex("Fire Damage")) },
] as const;

/** Order of `characteristics` in an optimiser result. */
export const CHARACTERISTIC_POINTS: { stat: StatName; gained: (points: number) => number }[] = [
  { stat: "Vitality", gained: (x) => x },
  { stat: "Wisdom", gained: (x) => Math.floor(x / 3) },
  { stat: "Agility", gained: elementPoints },
  { stat: "Chance", gained: elementPoints },
  { stat: "Strength", gained: elementPoints },
  { stat: "Intelligence", gained: elementPoints },
];

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function elementPoints(points: number): number {
  return (
    Math.min(points, 100) +
    Math.floor(clamp(points - 100, 0, 200) / 2) +
    Math.floor(clamp(points - 300, 0, 300) / 3) +
    Math.floor(Math.max(points - 600, 0) / 4)
  );
}
