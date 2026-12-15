// Per-frame processing for the resource price capture: find the rows of the
// Encyclopaedia's resource list in a captured frame, cut out the name, level
// and price of each, and collect every distinct row once.
//
// Everything here works on plain pixel arrays so it can run in a worker or in
// Node (for tests against saved frames), not just on a canvas.

export type Rect = { x: number; y: number; w: number; h: number };

/** A horizontal span as fractions of the list's width. */
export type Span = [number, number];

export const COLUMN_NAMES = ["name", "level", "price"] as const;
export type ColumnName = (typeof COLUMN_NAMES)[number];
export type Columns = Record<ColumnName, Span>;

/**
 * Where the columns sit when the region spans the rows' full width, measured
 * on the Resources and Equipment tabs of the English client. Icons inside a
 * span are dropped when the cell is cut (see readRow), so spans can be loose.
 */
export const DEFAULT_COLUMNS: Columns = {
  name: [0.033, 0.58],
  level: [0.78, 0.855],
  price: [0.86, 0.99],
};

/** RGBA pixels, as in ImageData. */
export type Rgba = { data: Uint8ClampedArray; width: number; height: number };

/** One byte of brightness per pixel. */
export type Gray = { data: Uint8Array; width: number; height: number };

export const EMPTY: Gray = { data: new Uint8Array(0), width: 0, height: 0 };

/** How much brighter than the row's background a pixel must be to count as text. */
export const INK_CONTRAST = 60;

/** Text is white or grey: pixels whose channels differ by more than this are icons (the kama coin, item icons). */
export const MAX_TEXT_SATURATION = 48;

/** Pixels this close to a coloured one are taken as part of an icon too. */
const ICON_MARGIN = 2;

/** Rows are a little lighter than the gaps between them; below this difference there are no rows to find. */
const MIN_ROW_CONTRAST = 4;

export function toGray(image: Rgba): Gray {
  const n = image.width * image.height;
  const out = new Uint8Array(n);
  const d = image.data;
  for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  return { data: out, width: image.width, height: image.height };
}

const lum = (d: Uint8ClampedArray, j: number) => (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;

/** Whether the pixel at byte offset j is coloured (an icon), not white or grey (text). */
const colouredAt = (d: Uint8ClampedArray, j: number) =>
  Math.max(d[j], d[j + 1], d[j + 2]) - Math.min(d[j], d[j + 1], d[j + 2]) > MAX_TEXT_SATURATION;

/**
 * Brightness of an area, with pixels that would count as ink blacked out when they are within
 * ICON_MARGIN of a coloured pixel: an icon's edge blends its colour with the blue background,
 * which can come out grey. Only bright pixels are checked, since only they can be ink, which
 * keeps this cheap.
 */
export function textArea(image: Rgba, x0: number, y0: number, x1: number, y1: number, ink: number): Gray & { inked: Uint8Array } {
  x0 = Math.max(0, Math.min(image.width, x0));
  x1 = Math.max(x0, Math.min(image.width, x1));
  y0 = Math.max(0, Math.min(image.height, y0));
  y1 = Math.max(y0, Math.min(image.height, y1));
  const width = x1 - x0;
  const height = y1 - y0;
  const d = image.data;
  const W = image.width;
  const out = new Uint8Array(width * height);
  /** Which columns hold ink, noted on the way to save a second pass. */
  const inked = new Uint8Array(width);
  for (let y = 0; y < height; y++) {
    const fy = y0 + y;
    for (let x = 0; x < width; x++) {
      const fx = x0 + x;
      const v = lum(d, (fy * W + fx) * 4);
      out[y * width + x] = v;
      if (v <= ink) continue;
      // Near a coloured pixel (looking past the area's edges too)?
      let icon = false;
      near: for (let ny = Math.max(0, fy - ICON_MARGIN); ny <= Math.min(image.height - 1, fy + ICON_MARGIN); ny++) {
        for (let nx = Math.max(0, fx - ICON_MARGIN); nx <= Math.min(W - 1, fx + ICON_MARGIN); nx++) {
          if (colouredAt(d, (ny * W + nx) * 4)) {
            icon = true;
            break near;
          }
        }
      }
      if (icon) out[y * width + x] = 0;
      else inked[x] = 1;
    }
  }
  return { data: out, width, height, inked };
}

/**
 * The background brightness of each line: its 25th percentile, which skips
 * the text and icons since they cover little of a line. Only about 256 pixels
 * of each line are looked at.
 */
export function backgroundProfile(image: Rgba): Uint8Array {
  const step = Math.max(1, Math.floor(image.width / 256));
  const out = new Uint8Array(image.height);
  const hist = new Uint32Array(256);
  const samples = Math.ceil(image.width / step);
  const rank = Math.floor(samples / 4);
  const d = image.data;
  for (let y = 0; y < image.height; y++) {
    hist.fill(0);
    const row = y * image.width;
    for (let x = 0; x < image.width; x += step) hist[lum(d, (row + x) * 4)]++;
    let seen = 0;
    let v = 0;
    while (v < 255 && seen + hist[v] <= rank) seen += hist[v++];
    out[y] = v;
  }
  return out;
}

/** A row of the list, in region coordinates; y1 is exclusive. */
export type Band = { y0: number; y1: number; clipped: boolean };

export type RowScan = { bands: Band[]; profile: Uint8Array; threshold: number };

/** Find the rows: runs of lines whose background is lighter than the gaps between rows. */
export function findRows(image: Rgba): RowScan {
  const g = image;
  const profile = backgroundProfile(image);
  // Most lines are row background and the darkest few are gaps between rows. Taking those
  // levels, rather than the extremes, keeps something brighter at the region's edge (the
  // list's footer, say) from moving the threshold.
  const sorted = [...profile].sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.05)];
  const hi = sorted[sorted.length >> 1];
  const threshold = (lo + hi) / 2;
  if (hi - lo < MIN_ROW_CONTRAST) return { bands: [], profile, threshold };

  const runs: Band[] = [];
  let start = -1;
  for (let y = 0; y <= g.height; y++) {
    const inRow = y < g.height && profile[y] > threshold;
    if (inRow && start < 0) start = y;
    if (!inRow && start >= 0) {
      runs.push({ y0: start, y1: y, clipped: start === 0 || y === g.height });
      start = -1;
    }
  }
  // Drop slivers: a whole row is at least 60% as tall as a typical one.
  const whole = runs.filter((r) => !r.clipped).map((r) => r.y1 - r.y0).sort((a, b) => a - b);
  const typical = whole.length > 0 ? whole[whole.length >> 1] : 0;
  const bands = runs.filter((r) => r.clipped || r.y1 - r.y0 >= typical * 0.6);
  // Whole rows are all the same height (give or take a pixel in scaled screenshots): a shorter one is cut off.
  for (const b of bands) if (typical > 0 && b.y1 - b.y0 < typical * 0.95) b.clipped = true;
  return { bands, profile, threshold };
}

export function crop(g: Gray, x0: number, y0: number, x1: number, y1: number): Gray {
  x0 = Math.max(0, Math.min(g.width, x0));
  x1 = Math.max(x0, Math.min(g.width, x1));
  y0 = Math.max(0, Math.min(g.height, y0));
  y1 = Math.max(y0, Math.min(g.height, y1));
  const width = x1 - x0;
  const height = y1 - y0;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) data.set(g.data.subarray((y0 + y) * g.width + x0, (y0 + y) * g.width + x1), y * width);
  return { data, width, height };
}

/** The smallest box holding every pixel brighter than `ink`, or null if there are none. */
export function inkBox(g: Gray, ink: number): Rect | null {
  let x0 = g.width;
  let y0 = g.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      if (g.data[y * g.width + x] > ink) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** A hash of the text's shape, the same wherever in the frame the text sits. */
export function inkKey(g: Gray, ink: number): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h ^= v & 0xff;
    h = Math.imul(h, 0x01000193);
  };
  mix(g.width);
  mix(g.width >> 8);
  mix(g.height);
  let bits = 0;
  let n = 0;
  for (let i = 0; i < g.data.length; i++) {
    bits = (bits << 1) | (g.data[i] > ink ? 1 : 0);
    if (++n === 8) {
      mix(bits);
      bits = 0;
      n = 0;
    }
  }
  mix(bits);
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** A cell's text, cut tight with a little padding, and a hash of its shape (a label for debugging, not an identity). */
export type Cell = { image: Gray; key: string };

export type RowCells = Record<ColumnName, Cell> & {
  /** The row's background brightness; pixels brighter than background + INK_CONTRAST are text. */
  background: number;
};

const PAD = 2;

/** The part of a row's height, at the top and at the bottom, that never holds text. */
const ROW_INSET = 0.15;

/** How close to a span's left edge ink must start to be taken for a cut-off icon. */
const EDGE = 3;

/**
 * Horizontal runs of columns holding ink, merged where the gap between them is
 * narrower than `gap` (the spaces between words and between digits).
 */
function inkRuns(g: Gray & { inked: Uint8Array }, gap: number): [number, number][] {
  const { inked } = g;
  // Ink within a few pixels of the left edge is an icon cut by the span: text starts further in.
  // Drop it with every column joined to it, however faint, since a faint pixel of it can
  // reach the ink threshold in one frame and not the next.
  let from = 0;
  const first = inked.indexOf(1);
  if (first >= 0 && first <= EDGE) {
    from = first;
    while (from < g.width && inked[from]) from++;
  }
  const runs: [number, number][] = [];
  let start = -1;
  let last = -1;
  for (let x = from; x < g.width; x++) {
    if (!inked[x]) continue;
    if (start < 0) start = x;
    else if (x - last > gap) {
      runs.push([start, last + 1]);
      start = x;
    }
    last = x;
  }
  if (start >= 0) runs.push([start, last + 1]);
  return runs;
}

/** Cut one row's name, level and price out of the region. Null when the row has no name. */
export function readRow(image: Rgba, band: Band, profile: Uint8Array, columns: Columns): RowCells | null {
  const background = profile[(band.y0 + band.y1) >> 1];
  const ink = background + INK_CONTRAST;
  const height = band.y1 - band.y0;
  // Text sits in the middle of a row (measured: 27% to 73% of its height), so the top and
  // bottom of the row needn't be looked at.
  const inset = Math.floor(height * ROW_INSET);
  // Names are cut tight around their ink. Levels and prices keep the whole text band of the
  // row, so every digit sits at the same height in its cell: the digit templates (glyphs.ts)
  // compare glyphs pixel for pixel.
  const cell = (span: Span, firstOnly: boolean): Cell => {
    const x0 = Math.round(span[0] * image.width);
    const x1 = Math.round(span[1] * image.width);
    const area = textArea(image, x0, band.y0 + inset, x1, band.y1 - inset, ink);
    // Gaps wider than about half a row's height separate the text from icons.
    const runs = inkRuns(area, Math.max(6, height >> 1));
    if (runs.length === 0) return { image: EMPTY, key: "" };
    const [left, right] = firstOnly ? runs[0] : [runs[0][0], runs[runs.length - 1][1]];
    const strip = crop(area, left, 0, right, area.height);
    const box = inkBox(strip, ink);
    if (!box) return { image: EMPTY, key: "" };
    const tight = crop(strip, box.x, box.y, box.x + box.w, box.y + box.h);
    const [top, bottom] = firstOnly ? [box.y - PAD, box.y + box.h + PAD] : [0, area.height];
    const cut = crop(area, left + box.x - PAD, top, left + box.x + box.w + PAD, bottom);
    return { image: cut, key: inkKey(tight, ink) };
  };
  const name = cell(columns.name, true);
  if (!name.key) return null;
  return { name, level: cell(columns.level, false), price: cell(columns.price, false), background };
}

/**
 * Whether two cut-out cells show the same text. The panel is slightly see-through, so the
 * same text differs by a level or two of brightness between frames, and its cut can gain or
 * lose a pixel column where a faint edge crosses the ink threshold.
 */
export function sameText(a: Gray, b: Gray): boolean {
  if (Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1) return false;
  const w = Math.min(a.width, b.width);
  const h = Math.min(a.height, b.height);
  if (w === 0 || h === 0) return a.width === b.width;
  let best = Infinity;
  // Try each alignment of the smaller image in the larger one (at most 2×2).
  for (let dy = 0; dy <= Math.abs(a.height - b.height); dy++) {
    for (let dx = 0; dx <= Math.abs(a.width - b.width); dx++) {
      const [ax, bx] = a.width >= b.width ? [dx, 0] : [0, dx];
      const [ay, by] = a.height >= b.height ? [dy, 0] : [0, dy];
      let differing = 0;
      for (let y = 0; y < h && differing < best; y++) {
        const ra = (y + ay) * a.width + ax;
        const rb = (y + by) * b.width + bx;
        for (let x = 0; x < w; x++) if (Math.abs(a.data[ra + x] - b.data[rb + x]) > STRONG_DIFFERENCE) differing++;
      }
      best = Math.min(best, differing);
    }
  }
  return best <= MAX_DIFFERING_PIXELS;
}

/**
 * Noise between frames changes pixels by a few levels; a different glyph changes some by far
 * more. Counting the strongly changed pixels, rather than averaging, keeps one changed digit
 * in a long name ("Map 1/8" and "Map 2/8") from being lost in the average.
 */
const STRONG_DIFFERENCE = 40;
const MAX_DIFFERING_PIXELS = 3;

export type FrameResult = {
  scan: RowScan;
  /** The cells of each whole row, in the order of `scan.bands` (null for cut-off or empty rows). */
  rows: (RowCells | null)[];
};

export function processRegion(image: Rgba, columns: Columns): FrameResult {
  const scan = findRows(image);
  const rows = scan.bands.map((b) => (b.clipped ? null : readRow(image, b, scan.profile, columns)));
  return { scan, rows };
}

/** A distinct row: rows whose names look the same (sameText) are one row. */
export type SeenRow = {
  /** The hash of the name's shape when first seen. */
  key: string;
  /** Order in which rows were first seen. */
  index: number;
  cells: RowCells;
  /** Frames the row was seen in. */
  seen: number;
  /**
   * Distinct-looking prices and levels seen for this name. More than one means
   * two different rows were taken for one, or the capture is noisier than expected.
   */
  prices: Gray[];
  levels: Gray[];
  /** Where the row's top was in the last frame it was seen in, in region pixels. */
  y: number;
};

export type AddResult = {
  added: number;
  /** Rows also in the frame before. */
  overlap: number;
  /** No rows in common with the frame before, though both had rows. */
  gap: boolean;
  /** How far the list moved since the frame before, in pixels (median over shared rows); null without shared rows. */
  shift: number | null;
};

export class Collector {
  rows: SeenRow[] = [];
  frames = 0;
  /** Frames sharing no row with the frame before, though both had rows: rows may have been skipped. */
  gaps = 0;
  private previous = new Set<SeenRow>();
  /** Rows by the width of their name image, to find candidates quickly. */
  private byWidth = new Map<number, SeenRow[]>();

  /**
   * The row already seen with this name, and this level when given: a few items share a
   * name (Nomoon at levels 20 and 28, Crocobelt at 42 and 200), so the name alone isn't enough.
   */
  find(name: Gray, level?: Gray): SeenRow | undefined {
    for (const w of [name.width, name.width - 1, name.width + 1]) {
      for (const row of this.byWidth.get(w) ?? []) {
        if (!sameText(row.cells.name.image, name)) continue;
        if (!level || row.levels.some((l) => sameText(l, level))) return row;
      }
    }
    return undefined;
  }

  add(result: FrameResult): AddResult {
    this.frames++;
    let added = 0;
    let overlap = 0;
    const shifts: number[] = [];
    const current = new Set<SeenRow>();
    for (const [i, cells] of result.rows.entries()) {
      if (!cells) continue;
      const y = result.scan.bands[i].y0;
      let row = this.find(cells.name.image, cells.level.image);
      if (!row) {
        row = { key: cells.name.key, index: this.rows.length, cells, seen: 0, prices: [], levels: [], y };
        this.rows.push(row);
        const w = cells.name.image.width;
        this.byWidth.set(w, [...(this.byWidth.get(w) ?? []), row]);
        added++;
      }
      if (this.previous.has(row)) {
        overlap++;
        shifts.push(y - row.y);
      }
      row.y = y;
      current.add(row);
      row.seen++;
      const newPrice = !row.prices.some((p) => sameText(p, cells.price.image));
      const newLevel = !row.levels.some((l) => sameText(l, cells.level.image));
      if (newPrice) row.prices.push(cells.price.image);
      if (newLevel) row.levels.push(cells.level.image);
      // A row drawn another way (caught mid-scroll, say) is worth reading too.
      if ((newPrice || newLevel) && row.seen > 1) this.versions.push({ index: row.index, cells });
    }
    const gap = this.previous.size > 0 && current.size > 0 && overlap === 0;
    if (gap) this.gaps++;
    if (current.size > 0) this.previous = current;
    shifts.sort((a, b) => a - b);
    return { added, overlap, gap, shift: shifts.length > 0 ? shifts[shifts.length >> 1] : null };
  }

  /** Other versions of rows seen since this was last emptied: for whoever reads them. */
  versions: { index: number; cells: RowCells }[] = [];

  clear() {
    this.versions = [];
    this.rows = [];
    this.frames = 0;
    this.gaps = 0;
    this.previous = new Set();
    this.byWidth.clear();
  }
}

/** Put images side by side, centred vertically, `gap` pixels apart. */
export function composeLine(parts: Gray[], gap: number, fill: number): Gray {
  const shown = parts.filter((p) => p.width > 0);
  const height = Math.max(1, ...shown.map((p) => p.height));
  const width = Math.max(1, shown.reduce((w, p) => w + p.width, 0) + gap * Math.max(0, shown.length - 1));
  const data = new Uint8Array(width * height).fill(fill);
  let x = 0;
  for (const p of shown) {
    const top = (height - p.height) >> 1;
    for (let y = 0; y < p.height; y++) data.set(p.data.subarray(y * p.width, (y + 1) * p.width), (top + y) * width + x);
    x += p.width + gap;
  }
  return { data, width, height };
}

/** Stack images, left-aligned, `gap` pixels apart. */
export function stack(lines: Gray[], gap: number, fill: number): Gray {
  const width = Math.max(1, ...lines.map((l) => l.width));
  const height = Math.max(1, lines.reduce((h, l) => h + l.height, 0) + gap * Math.max(0, lines.length - 1));
  const data = new Uint8Array(width * height).fill(fill);
  let y = 0;
  for (const l of lines) {
    for (let r = 0; r < l.height; r++) data.set(l.data.subarray(r * l.width, (r + 1) * l.width), (y + r) * width);
    y += l.height + gap;
  }
  return { data, width, height };
}

/** A row as one line: name, level, price. */
export function rowLine(cells: RowCells): Gray {
  return composeLine([cells.name.image, cells.level.image, cells.price.image], 24, cells.background);
}

export function grayToRgba(g: Gray): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(g.width * g.height * 4);
  for (let i = 0, j = 0; i < g.data.length; i++, j += 4) {
    out[j] = out[j + 1] = out[j + 2] = g.data[i];
    out[j + 3] = 255;
  }
  return out;
}
