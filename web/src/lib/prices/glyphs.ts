// Reading prices and levels by matching each character against templates.
//
// The game draws text at whole-pixel positions (the list scrolls in whole-pixel
// steps), so a digit looks the same wherever it appears in a column, give or
// take the panel's slight see-through noise. Templates are learned from OCR as
// rows come in: a glyph image is trusted as a character once OCR has read it as
// that character at least twice and as nothing else (mostly). After that, rows
// whose glyphs are all trusted are read from the templates alone, which can't
// misread the way OCR can: a glyph either matches a trusted template or the row
// is flagged.

import { INK_CONTRAST, crop, type Gray } from "./rows.ts";

/** A difference of more than this much brightness at a pixel counts. */
const STRONG_DIFFERENCE = 40;
/**
 * Glyphs differing in at most this share of their pixels can be the same character. Measured
 * at 4K: versions of one digit (drawn at different fractions of a pixel) differ in 3 to 44
 * pixels of about 340, different digits in at least 28.
 */
const SAME_SHARE = 0.02;
/** Columns two touching characters can share. */
const MAX_OVERLAP = 3;
/** The best character must beat every other character's best by this factor. */
const CLEAR_MARGIN = 2;
/** OCR reads needed before a template is trusted. */
const VOTES_TO_TRUST = 2;
/** Share of a template's votes its character needs to be trusted. */
const AGREEMENT_TO_TRUST = 0.8;

/** Columns of a cell holding text, as [start, end) runs separated by at least one empty column. */
export function glyphRuns(cell: Gray, ink: number): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  for (let x = 0; x <= cell.width; x++) {
    let any = false;
    if (x < cell.width) for (let y = 0; y < cell.height && !any; y++) any = cell.data[y * cell.width + x] > ink;
    if (any && start < 0) start = x;
    if (!any && start >= 0) {
      runs.push([start, x]);
      start = -1;
    }
  }
  return runs;
}

/**
 * Rows can be cut a pixel or two higher or lower than usual (the row's edge is found to the
 * pixel, the text isn't), so glyphs are compared at these vertical shifts too.
 */
const SHIFTS = [0, -1, 1, -2, 2];

/**
 * Strongly different pixels between two images of the same size, with `b` moved down by the
 * best of SHIFTS (rows moved past the edge aren't compared: cells have blank space above and
 * below the text). Infinity when the sizes differ.
 */
function difference(a: Gray, b: Gray, limit = Infinity): number {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  let best = Infinity;
  for (const dy of SHIFTS) {
    let n = 0;
    const cap = Math.min(limit, best - 1);
    for (let y = Math.max(0, -dy); y < Math.min(a.height, a.height - dy) && n <= cap; y++) {
      const ra = y * a.width;
      const rb = (y + dy) * a.width;
      for (let x = 0; x < a.width; x++) if (Math.abs(a.data[ra + x] - b.data[rb + x]) > STRONG_DIFFERENCE) n++;
    }
    if (n < best) best = n;
    if (best === 0) break;
  }
  return best;
}

const tolerance = (g: Gray) => Math.max(1, Math.round(g.width * g.height * SAME_SHARE));

type Template = { image: Gray; votes: Map<string, number> };

function label(t: Template): { char: string; trusted: boolean; votes: number; agreement: number } {
  let char = "";
  let best = 0;
  let total = 0;
  for (const [c, n] of t.votes) {
    total += n;
    if (n > best) [char, best] = [c, n];
  }
  const agreement = total > 0 ? best / total : 0;
  return { char, trusted: best >= VOTES_TO_TRUST && agreement >= AGREEMENT_TO_TRUST, votes: best, agreement };
}

export type GlyphRead = {
  text: string;
  /** Every glyph matched a trusted template, clearly. */
  sure: boolean;
  /** Why not sure, glyph by glyph. */
  doubts: string[];
};

type Match = { template: Template; difference: number; clear: boolean };

/** Templates for one column's characters (levels and prices are drawn differently, so each has its own). */
export class GlyphSet {
  private templates: Template[] = [];

  /**
   * The template closest to a glyph image, within tolerance; `clear` when no template of
   * another character comes close.
   */
  private find(image: Gray): Match | undefined {
    const limit = tolerance(image);
    let best: Template | undefined;
    let bestDifference = Infinity;
    const byChar = new Map<string, number>();
    for (const t of this.templates) {
      const d = difference(t.image, image, limit * CLEAR_MARGIN * 4);
      if (d === Infinity) continue;
      // Rivals are trusted templates only: over a long scroll a few OCR misreads leave
      // stray templates with a wrong label, which shouldn't cast doubt on good matches.
      const l = label(t);
      if (l.trusted) byChar.set(l.char, Math.min(byChar.get(l.char) ?? Infinity, d));
      if (d < bestDifference) [best, bestDifference] = [t, d];
    }
    if (!best || bestDifference > limit) return undefined;
    const char = label(best).char;
    let other = Infinity;
    for (const [c, d] of byChar) if (c !== char) other = Math.min(other, d);
    return { template: best, difference: bestDifference, clear: other > Math.max(limit, bestDifference * CLEAR_MARGIN) };
  }

  /**
   * Learn from an OCR reading of a cell. Only cells that split into exactly one glyph per
   * character teach anything, since otherwise which glyph is which character isn't known.
   */
  learn(cell: Gray, background: number, text: string): boolean {
    const runs = glyphRuns(cell, background + INK_CONTRAST);
    const labels = this.align(cell, runs, text);
    if (!labels) return false;
    runs.forEach(([x0, x1], i) => {
      // Joined characters aren't kept as templates (there are too many pairs): reading
      // explains them from single characters instead.
      if (labels[i].length !== 1) return;
      const image = crop(cell, x0, 0, x1, cell.height);
      let t = this.find(image)?.template;
      if (!t) {
        t = { image, votes: new Map() };
        this.templates.push(t);
      }
      t.votes.set(labels[i], (t.votes.get(labels[i]) ?? 0) + 1);
    });
    return true;
  }

  /**
   * Which characters of `text` each glyph is. One each when the counts agree. With fewer
   * glyphs than characters, some characters touch (a 7 over the comma after it, say): that's
   * worked out only when every other glyph already matches a template of its own character,
   * leaving exactly one glyph to be the joined characters.
   */
  private align(cell: Gray, runs: [number, number][], text: string): string[] | undefined {
    if (text.length === 0 || runs.length === 0 || runs.length > text.length) return undefined;
    if (runs.length === text.length) return [...text];
    const extra = text.length - runs.length;
    const known = runs.map(([x0, x1]) => {
      const m = this.find(crop(cell, x0, 0, x1, cell.height));
      return m ? label(m.template).char : undefined;
    });
    const fits: string[][] = [];
    for (let joined = 0; joined < runs.length; joined++) {
      const labels: string[] = [];
      let at = 0;
      let ok = true;
      for (let i = 0; i < runs.length && ok; i++) {
        const take = i === joined ? extra + 1 : 1;
        const chars = text.slice(at, at + take);
        at += take;
        if (i !== joined) ok = known[i] === chars;
        labels.push(chars);
      }
      if (ok) fits.push(labels);
    }
    return fits.length === 1 ? fits[0] : undefined;
  }


  /** Read a cell from the templates. Not sure when any glyph has no clear, trusted template. */
  read(cell: Gray, background: number): GlyphRead {
    const runs = glyphRuns(cell, background + INK_CONTRAST);
    let text = "";
    const doubts: string[] = [];
    if (runs.length === 0) doubts.push("nothing written");
    for (const [x0, x1] of runs) {
      const image = crop(cell, x0, 0, x1, cell.height);
      const match = this.find(image);
      const trustedMatch = match && label(match.template).trusted ? match : undefined;
      const parts = trustedMatch ? [trustedMatch] : (this.split(image) ?? (match ? [match] : undefined));
      if (!parts) {
        doubts.push(`character ${text.length + 1} unlike any learned`);
        text += "?";
        continue;
      }
      for (const m of parts) {
        const { char, trusted, votes, agreement } = label(m.template);
        const at = `“${char}” (character ${text.length + 1})`;
        text += char;
        if (!trusted)
          doubts.push(votes < VOTES_TO_TRUST ? `${at} seen only ${votes}×` : `${at} read differently ${Math.round((1 - agreement) * 100)}% of the time`);
        else if (!m.clear) doubts.push(`${at} looks like another character too`);
      }
    }
    return { text, sure: doubts.length === 0, doubts };
  }

  /**
   * Characters can touch, leaving no empty column between them (at 4K, often). Explain such
   * a glyph as trusted single characters side by side, each overlapping the one before by up
   * to MAX_OVERLAP columns; where two overlap, the image should be the brighter of the two.
   * Undefined unless exactly one sequence of characters fits.
   */
  private split(image: Gray): Match[] | undefined {
    const singles = this.templates.filter((t) => {
      const l = label(t);
      return l.trusted && l.char.length === 1 && t.image.height === image.height && t.image.width < image.width;
    });
    if (singles.length === 0) return undefined;
    const found = new Map<string, Match[]>();
    const step = (end: number, previous: { t: Template; at: number } | undefined, parts: Match[], chars: string) => {
      if (found.size > 1) return;
      if (end === image.width) {
        if (parts.length > 1 && !found.has(chars)) found.set(chars, parts);
        return;
      }
      for (const t of singles) {
        const w = t.image.width;
        for (let overlap = 0; overlap <= (previous ? MAX_OVERLAP : 0); overlap++) {
          const at = end - overlap;
          if (at + w > image.width || (previous && at <= previous.at)) continue;
          const d = this.placed(image, t, at, previous);
          if (d > tolerance(t.image)) continue;
          step(at + w, { t, at }, [...parts, { template: t, difference: d, clear: true }], chars + label(t).char);
          if (found.size > 1) return;
        }
      }
    };
    step(0, undefined, [], "");
    return found.size === 1 ? [...found.values()][0] : undefined;
  }

  /** Strongly different pixels where template `t` is placed at column `at`, drawn over the one before. */
  private placed(image: Gray, t: Template, at: number, previous: { t: Template; at: number } | undefined): number {
    let best = Infinity;
    for (const dy of SHIFTS) best = Math.min(best, this.placedAt(image, t, at, previous, dy));
    return best;
  }

  private placedAt(image: Gray, t: Template, at: number, previous: { t: Template; at: number } | undefined, dy: number): number {
    const w = t.image.width;
    const limit = tolerance(t.image);
    let n = 0;
    for (let y = Math.max(0, -dy); y < Math.min(image.height, image.height - dy); y++) {
      const iy = y + dy;
      for (let x = 0; x < w; x++) {
        const ix = at + x;
        let expected = t.image.data[y * w + x];
        if (previous) {
          const px = ix - previous.at;
          // The glyph before was placed at its own best shift; near enough for the shared columns.
          if (px < previous.t.image.width) expected = Math.max(expected, previous.t.image.data[y * previous.t.image.width + px]);
        }
        if (Math.abs(image.data[iy * image.width + ix] - expected) > STRONG_DIFFERENCE && ++n > limit) return n;
      }
    }
    return n;
  }


  /** How many templates there are, and how many are trusted. */
  get size() {
    return { templates: this.templates.length, trusted: this.templates.filter((t) => label(t).trusted).length };
  }

  /** The trusted characters known, sorted (for showing progress). */
  get characters(): string {
    const chars = new Set(this.templates.map(label).filter((l) => l.trusted).flatMap((l) => [...l.char]));
    return [...chars].sort().join("");
  }
}

/** A price as the list shows it: digits in groups of three, or dashes for no price. */
export function parsePrice(text: string): number | null | undefined {
  const t = text.trim();
  if (/^[-–—_.]{1,4}$/.test(t)) return null;
  if (!/^\d{1,3}(,\d{3})*$/.test(t)) return undefined;
  return Number(t.replace(/,/g, ""));
}

export function parseLevel(text: string): number | undefined {
  const t = text.trim();
  if (!/^\d{1,3}$/.test(t)) return undefined;
  const n = Number(t);
  return n >= 1 && n <= 200 ? n : undefined;
}
