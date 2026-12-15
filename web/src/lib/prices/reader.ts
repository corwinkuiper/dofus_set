// Turning collected rows into item prices.
//
// Each row goes through OCR once, as one line: name, level, price. The name is
// matched to an item (names.ts), using the level to narrow it down. Levels and
// prices are then read from digit templates (glyphs.ts), learned from OCR reads
// that check out: a level only teaches when it equals the matched item's level.
// A row counts as read only when its name matched, its level and price came
// from trusted templates, and the level agrees with the item.

import { GlyphSet, glyphRuns, parseLevel, parsePrice } from "./glyphs.ts";
import { NameIndex, type NameMatch } from "./names.ts";
import { INK_CONTRAST, rowLine, type Gray, type RowCells } from "./rows.ts";

/** Reads one line of text from a prepared (dark on light) image. */
export type Recognise = (image: Gray) => Promise<string>;

export type RowResult = {
  index: number;
  /** What OCR read, whole. */
  ocr?: string;
  name?: string;
  match?: NameMatch | null;
  level?: number;
  levelSure: boolean;
  /** Null when the row shows no price ("---"): the item can't be bought. */
  price?: number | null;
  priceSure: boolean;
  status: "waiting" | "ok" | "check";
  /** Why a row needs checking. */
  problem?: string;
};

/** Text this many pixels tall reads best. */
const OCR_TEXT_HEIGHT = 36;
const OCR_PADDING = 12;

/**
 * A row's line made ready for OCR: dark text on white, scaled up so the text is about
 * OCR_TEXT_HEIGHT pixels tall.
 */
export function prepareForOcr(cells: RowCells): Gray {
  const line = rowLine(cells);
  const background = cells.background;
  let peak = background + INK_CONTRAST;
  for (const v of line.data) if (v > peak) peak = v;
  const textHeight = Math.max(1, cells.name.image.height - 4);
  const scale = Math.max(1, Math.min(4, Math.round(OCR_TEXT_HEIGHT / textHeight)));
  const width = line.width * scale + 2 * OCR_PADDING;
  const height = line.height * scale + 2 * OCR_PADDING;
  const data = new Uint8Array(width * height).fill(255);
  for (let y = 0; y < line.height * scale; y++) {
    for (let x = 0; x < line.width * scale; x++) {
      // Bilinear sample of the line.
      const sx = Math.min(line.width - 1, Math.max(0, (x + 0.5) / scale - 0.5));
      const sy = Math.min(line.height - 1, Math.max(0, (y + 0.5) / scale - 0.5));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(line.width - 1, x0 + 1);
      const y1 = Math.min(line.height - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const at = (xx: number, yy: number) => line.data[yy * line.width + xx];
      const v =
        at(x0, y0) * (1 - fx) * (1 - fy) + at(x1, y0) * fx * (1 - fy) + at(x0, y1) * (1 - fx) * fy + at(x1, y1) * fx * fy;
      const ink = Math.max(0, Math.min(1, (v - background) / Math.max(1, peak - background)));
      data[(y + OCR_PADDING) * width + x + OCR_PADDING] = Math.round(255 * (1 - ink));
    }
  }
  return { data, width, height };
}

/** Split an OCR line into name, level and price: the price is the last word, the level the one before. */
export function splitLine(text: string): { name: string; level: string; price: string } {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const price = words.pop() ?? "";
  const level = words.pop() ?? "";
  return { name: words.join(" "), level, price };
}

type Pending = { index: number; cells: RowCells };

export class PriceReader {
  readonly levels = new GlyphSet();
  readonly prices = new GlyphSet();
  readonly results = new Map<number, RowResult>();
  /** Every version of each row seen; the first is the one OCR reads. */
  private cells = new Map<number, RowCells[]>();
  private queue: Pending[] = [];
  private running = 0;
  private trustedBefore = 0;

  private recognise: Recognise;
  private names: NameIndex;
  private onChange: () => void;
  private concurrency: number;

  constructor(recognise: Recognise, names: NameIndex, onChange: () => void = () => {}, concurrency = 2) {
    this.recognise = recognise;
    this.names = names;
    this.onChange = onChange;
    this.concurrency = concurrency;
  }

  /** Rows still waiting for OCR. */
  get waiting() {
    return this.queue.length + this.running;
  }

  /** Every version of a row added so far. */
  versionsOf(index: number): RowCells[] | undefined {
    return this.cells.get(index);
  }

  /** Add a row, or another version of one already added (read again from the templates). */
  add(index: number, cells: RowCells) {
    const versions = this.cells.get(index);
    if (versions) {
      versions.push(cells);
      const result = this.results.get(index)!;
      if (result.ocr !== undefined && result.status !== "ok") {
        this.settle(result);
        this.onChange();
      }
      return;
    }
    this.cells.set(index, [cells]);
    this.results.set(index, { index, levelSure: false, priceSure: false, status: "waiting" });
    this.queue.push({ index, cells });
    this.pump();
  }

  clear() {
    this.queue = [];
    this.results.clear();
    this.cells.clear();
  }

  /** Resolves once every row added so far has been read. */
  async idle(): Promise<void> {
    while (this.waiting > 0) await new Promise((r) => setTimeout(r, 20));
  }

  private pump() {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const next = this.queue.shift()!;
      this.running++;
      void this.read(next).finally(() => {
        this.running--;
        this.pump();
        this.onChange();
      });
    }
  }

  private async read({ index, cells }: Pending) {
    let text = "";
    try {
      text = await this.recognise(prepareForOcr(cells));
    } catch (e) {
      console.warn("OCR failed for row", index, e);
    }
    const result = this.results.get(index);
    if (!result) return; // Cleared meanwhile.
    result.ocr = text;
    const parts = splitLine(text);
    result.name = parts.name;

    // Teach the templates from what checks out.
    const ocrLevel = parseLevel(parts.level);
    const match = this.names.match(parts.name, ocrLevel) ?? this.names.match(parts.name);
    if (ocrLevel !== undefined && match && match.candidate.level === ocrLevel) {
      this.levels.learn(cells.level.image, cells.background, parts.level);
    }
    const ocrPrice = parsePrice(parts.price);
    if (ocrPrice !== undefined) {
      // "---" may come out of OCR as fewer or more dashes: label each glyph as a dash.
      const label =
        ocrPrice === null
          ? "-".repeat(glyphRuns(cells.price.image, cells.background + INK_CONTRAST).length)
          : parts.price.trim();
      this.prices.learn(cells.price.image, cells.background, label);
    }

    // New trusted templates can settle earlier rows too.
    const trusted = this.levels.size.trusted + this.prices.size.trusted;
    if (trusted !== this.trustedBefore) {
      this.trustedBefore = trusted;
      for (const r of this.results.values()) if (r.status !== "ok" && r.ocr !== undefined) this.settle(r);
    } else {
      this.settle(result);
    }
  }

  /**
   * A price someone checked and typed in for a row: teach the price templates from it (its
   * level too, when the row's item is known) and settle rows waiting on those glyphs.
   */
  confirm(index: number, price: number | null) {
    const cells = this.cells.get(index)?.[0];
    const result = this.results.get(index);
    if (!cells || !result) return;
    const runs = glyphRuns(cells.price.image, cells.background + INK_CONTRAST).length;
    const label = price === null ? "-".repeat(runs) : price.toLocaleString("en-US");
    // Teach twice: a person's reading counts for as much as two OCR reads.
    for (let k = 0; k < 2; k++) this.prices.learn(cells.price.image, cells.background, label);
    if (result.match) for (let k = 0; k < 2; k++) this.levels.learn(cells.level.image, cells.background, String(result.match.candidate.level));
    this.trustedBefore = -1;
    for (const r of this.results.values()) if (r.status !== "ok" && r.ocr !== undefined) this.settle(r);
    this.trustedBefore = this.levels.size.trusted + this.prices.size.trusted;
    this.onChange();
  }

  /** Work out a row's level, price and item from the templates and its OCR reading. */
  private settle(result: RowResult) {
    const versions = this.cells.get(result.index)!;
    const parts = splitLine(result.ocr ?? "");

    // Read every version from the templates; any version read for sure will do, as long
    // as no two sure readings disagree.
    const levels = versions.map((c) => this.levels.read(c.level.image, c.background));
    const prices = versions.map((c) => this.prices.read(c.price.image, c.background));
    const sure = <T,>(reads: { text: string; sure: boolean }[], parse: (t: string) => T | undefined) => {
      const values = reads.filter((r) => r.sure).map((r) => parse(r.text)).filter((v) => v !== undefined);
      return { value: values[0], conflict: new Set(values).size > 1 };
    };
    const levelRead = sure(levels, parseLevel);
    const priceRead = sure(prices, parsePrice);
    const level = levels.find((r) => r.sure) ?? levels[0];
    const price = prices.find((r) => r.sure) ?? prices[0];
    if (levelRead.conflict) level.doubts = ["versions of this row read differently"];
    if (priceRead.conflict) price.doubts = ["versions of this row read differently"];

    const levelValue = levelRead.conflict ? undefined : levelRead.value;
    result.levelSure = levelValue !== undefined;
    result.level = levelValue ?? parseLevel(parts.level);

    const priceValue = priceRead.conflict ? undefined : priceRead.value;
    result.priceSure = priceValue !== undefined;
    result.price = priceValue !== undefined ? priceValue : parsePrice(parts.price);

    // With the level certain, only items of that level can be this row: a close name at
    // another level is a different thing (the Equipment tab lists things the optimiser
    // doesn't have, such as level 1 Capture or Sing beside the item Sting).
    result.match = result.levelSure
      ? this.names.match(parts.name, result.level)
      : (this.names.match(parts.name, result.level) ?? this.names.match(parts.name));
    const problems: string[] = [];
    if (!result.match) problems.push("name not recognised");
    else if (result.level !== undefined && result.match.candidate.level !== result.level) problems.push("level doesn't match the item");
    if (!result.levelSure) problems.push(`level: ${level.doubts.join(", ") || "not a level"}`);
    if (!result.priceSure) problems.push(`price: ${price.doubts.join(", ") || "not a price"}`);
    result.problem = problems.join(", ") || undefined;
    result.status = problems.length === 0 ? "ok" : "check";
  }
}
