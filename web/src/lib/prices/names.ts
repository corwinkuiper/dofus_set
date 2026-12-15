// Matching names read by OCR to the items they name.

export type Candidate = {
  id: number;
  /** The item's names, in English and French: the game may be in either language. */
  names: string[];
  level: number;
  kind: "equipment" | "resource" | "consumable";
  /** `[ingredient id, quantity]` pairs, when it can be crafted. */
  recipe?: [number, number][];
};

export type NameMatch = {
  candidate: Candidate;
  /** Edits between what was read and the name (after normalising). */
  distance: number;
  /** The next best candidate's distance, for judging how clear the match is. */
  runnerUp: number;
};

/** Lower case, no accents, one kind of apostrophe and dash, single spaces. */
export function normaliseName(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** Edit distance, giving up (returning limit + 1) once it must exceed `limit`. */
export function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowBest = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      current.push(v);
      if (v < rowBest) rowBest = v;
    }
    if (rowBest > limit) return limit + 1;
    previous = current;
  }
  return previous[b.length];
}

/** Edits allowed for a match, by the length of the name read. */
export const allowedEdits = (length: number) => Math.max(1, Math.round(length * 0.12));

export class NameIndex {
  private byLevel = new Map<number, { candidate: Candidate; names: string[] }[]>();
  private all: { candidate: Candidate; names: string[] }[] = [];

  constructor(candidates: Candidate[]) {
    for (const candidate of candidates) {
      const entry = { candidate, names: [...new Set(candidate.names.map(normaliseName))] };
      this.all.push(entry);
      const list = this.byLevel.get(candidate.level) ?? [];
      list.push(entry);
      this.byLevel.set(candidate.level, list);
    }
  }

  get size() {
    return this.all.length;
  }

  /**
   * The closest name, among items of `level` when it's known (which is both faster and
   * safer). Null when nothing is within the allowed edits, or when two different items are
   * equally close (an ambiguous read).
   */
  match(read: string, level?: number): NameMatch | null {
    const text = normaliseName(read);
    if (text.length === 0) return null;
    const limit = allowedEdits(text.length);
    const pool = level !== undefined ? (this.byLevel.get(level) ?? []) : this.all;
    let best: NameMatch | null = null;
    let runnerUp = limit + 1;
    for (const { candidate, names } of pool) {
      let d = limit + 1;
      for (const name of names) d = Math.min(d, editDistance(text, name, Math.min(limit, best?.distance ?? limit)));
      if (d > limit) continue;
      if (!best || d < best.distance) {
        if (best && best.candidate.id !== candidate.id) runnerUp = Math.min(runnerUp, best.distance);
        best = { candidate, distance: d, runnerUp: limit + 1 };
      } else if (candidate.id !== best.candidate.id) {
        runnerUp = Math.min(runnerUp, d);
      }
    }
    if (!best) return null;
    best.runnerUp = runnerUp;
    // Two items as close as each other: can't tell which this is.
    if (runnerUp <= best.distance) return null;
    return best;
  }
}
