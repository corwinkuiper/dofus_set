// Finding the resource list in a whole frame, so nobody has to drag a box over it.
//
// The list's rows are wide bands a little lighter than the gaps between them, so
// every row edge is a long horizontal line where brightness steps up or down, and
// all those lines start and end at the same x. Other things on screen have long
// edges too, but not a stack of many with the same extent.

import type { Gray, Rect } from "./rows.ts";

/** Brightness step across a row edge, at least (rows are only a little lighter than the gaps). */
const EDGE_STEP = 3;
/** Where the step fails for this many pixels (an icon, text, noise), the line still continues. */
const MAX_BREAK = 4;
/** Lines shorter than this many pixels aren't row edges. */
const MIN_LINE = 200;
/** Lines belong to one stack when their ends are this close. */
const END_TOLERANCE = 6;
/** A stack needs this many edges (two per row) to be the list. */
const MIN_EDGES = 10;

/** Pixels added above and below the rows found. */
const MARGIN = 3;

type Line = { y: number; x0: number; x1: number };

/** Long horizontal lines where brightness steps between y-1 and y+1, by at least EDGE_STEP in the same direction. */
function edgeLines(g: Gray): Line[] {
  const lines: Line[] = [];
  const { width, height, data } = g;
  for (let y = 1; y < height - 1; y++) {
    const above = (y - 1) * width;
    const below = (y + 1) * width;
    for (const sign of [1, -1]) {
      let start = -1;
      let last = -1;
      const close = () => {
        if (start >= 0 && last - start + 1 >= MIN_LINE) lines.push({ y, x0: start, x1: last + 1 });
        start = -1;
      };
      for (let x = 0; x < width; x++) {
        const step = (data[below + x] - data[above + x]) * sign;
        if (step >= EDGE_STEP) {
          if (start >= 0 && x - last > MAX_BREAK + 1) close();
          if (start < 0) start = x;
          last = x;
        }
      }
      close();
    }
  }
  return lines;
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1];
};

/**
 * The rectangle covering the list's rows, from the left end to the right end of the rows and
 * from the first row edge to the last, or null if no list is found. A step can show up on two
 * neighbouring lines of pixels; that doesn't matter, as only the stack's ends and extent are used.
 */
export function locateList(g: Gray): Rect | null {
  const lines = edgeLines(g);
  // Group lines by where they start and end.
  const stacks: Line[][] = [];
  for (const line of lines) {
    const stack = stacks.find(
      (s) => Math.abs(s[0].x0 - line.x0) <= END_TOLERANCE && Math.abs(s[0].x1 - line.x1) <= END_TOLERANCE
    );
    if (stack) stack.push(line);
    else stacks.push([line]);
  }
  // Count edges, not pixel lines: neighbouring lines of one edge count once.
  const edges = (s: Line[]) => {
    let n = 0;
    let lastY = -10;
    for (const l of s) {
      if (l.y > lastY + 2) n++;
      lastY = l.y;
    }
    return n;
  };
  let best: Line[] | null = null;
  for (const s of stacks) if (edges(s) >= MIN_EDGES && (!best || edges(s) > edges(best))) best = s;
  if (!best) return null;
  const x0 = median(best.map((l) => l.x0));
  const x1 = median(best.map((l) => l.x1));
  // A few pixels of margin above and below, so a whole row at the top or bottom doesn't touch the
  // region's edge (which would mark it as cut off); a row hidden under the header is caught by
  // being shorter than the rest.
  const y0 = Math.max(0, best[0].y - MARGIN);
  const y1 = Math.min(g.height, best[best.length - 1].y + 1 + MARGIN);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
