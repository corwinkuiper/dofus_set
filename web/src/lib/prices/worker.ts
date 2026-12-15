// Reads frames of the shared screen off the main thread: finds the list, cuts
// out each row and collects the distinct ones (rows.ts), and reports to the page.
//
// Frames arrive either as a stream of VideoFrames straight from the capture
// (MediaStreamTrackProcessor, where the browser has it), which keeps going
// while the page is hidden behind the game, or as ImageBitmaps the page sends
// one at a time.

import { locateList } from "./locate.ts";
import {
  Collector,
  DEFAULT_COLUMNS,
  processRegion,
  toGray,
  type Band,
  type Columns,
  type Rect,
  type RowCells,
} from "./rows.ts";

export type FrameSource = VideoFrame | ImageBitmap;

export type ToWorker =
  /** Frames to read, as they come; the stream's VideoFrames are closed once read. */
  | { type: "stream"; readable: ReadableStream<VideoFrame> }
  /** One frame from the page; the worker answers with "ready" when it can take another. */
  | { type: "frame"; bitmap: ImageBitmap; presented: number }
  /** Screenshots to read as consecutive frames: the list is looked for in all of them first. */
  | { type: "images"; bitmaps: ImageBitmap[] }
  | { type: "settings"; columns: Columns; auto: boolean; saved?: { frameSize: [number, number]; region: Rect } }
  /** A region dragged by hand (turns finding the list automatically off). */
  | { type: "region"; region: Rect }
  | { type: "locate-again" }
  | { type: "clear" }
  | { type: "record"; frames: number }
  | { type: "cancel-record" }
  | { type: "stop" };

export type NewRow = { index: number; key: string; cells: RowCells };

export type Status = {
  /** Goes up each time the collected rows are cleared. */
  generation: number;
  frameSize: [number, number] | null;
  region: Rect | null;
  locateStatus: string;
  bands: Band[];
  lastRows: number;
  lastOverlap: number;
  lastGap: boolean;
  msPerFrame: number;
  processedFps: number;
  /** Frames the page sent that the worker didn't get to (only when frames come through the page). */
  missed: number;
  /** Share of the last second spent processing: near 1, frames are being dropped. */
  busy: number;
  lastShift: number | null;
  maxShift: number;
  rowPitch: number;
  frames: number;
  gaps: number;
  /** Per row, by index: frames seen in, and distinct prices and levels. */
  seen: number[];
  prices: number[];
  levels: number[];
  armed: boolean;
  recording: number;
};

export type BurstFrame = { data: Uint8ClampedArray<ArrayBuffer>; presented: number; ms: number; shift: number | null; gap: boolean };

export type FromWorker =
  | { type: "status"; status: Status; rows: NewRow[] }
  | { type: "ready" }
  | { type: "burst"; width: number; height: number; region: Rect; frames: BurstFrame[] }
  | { type: "images-done" };

const post = (message: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer);

let columns: Columns = DEFAULT_COLUMNS;
let auto = true;
let saved: { frameSize: [number, number]; region: Rect } | undefined;
let frameSize: [number, number] | null = null;
let region: Rect | null = null;
let locateStatus = "";
let reader: ReadableStreamDefaultReader<VideoFrame> | null = null;

const collector = new Collector();
let pendingRows: NewRow[] = [];

// Statistics, as on the page.
let bands: Band[] = [];
let lastRows = 0;
let lastOverlap = 0;
let lastGap = false;
let msAverage = 0;
let processedTimes: number[] = [];
/** Processing time of each frame in the last second, with when it ended. */
let busyTimes: [number, number][] = [];
let missed = 0;
let lastShift: number | null = null;
let maxShift = 0;
let rowPitch = 0;
let lastPresented = -1;

// Recording a burst of consecutive frames, starting when the list moves (see the page).
const PREROLL = 3;
let armed = false;
let recording = 0;
let burstSize = 0;
let burst: BurstFrame[] = [];
let preroll: BurstFrame[] = [];
let burstStart = 0;

const regionCanvas = new OffscreenCanvas(1, 1);
const regionContext = regionCanvas.getContext("2d", { willReadFrequently: true })!;
const locateCanvas = new OffscreenCanvas(1, 1);
const locateContext = locateCanvas.getContext("2d", { willReadFrequently: true })!;

function setFrameSize(w: number, h: number) {
  if (frameSize?.[0] === w && frameSize?.[1] === h) return;
  frameSize = [w, h];
  const sameAsSaved = saved && saved.frameSize[0] === w && saved.frameSize[1] === h;
  region = sameAsSaved ? saved!.region : null;
  looks = 0;
}

/** Draw part of a frame, scaled to width × height, and read its pixels back. */
function read(source: FrameSource, area: Rect, width: number, height: number, onto: "region" | "locate"): ImageData {
  const [canvas, context] = onto === "region" ? [regionCanvas, regionContext] : [locateCanvas, locateContext];
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}

// Finding the list. Looking at a whole frame at half size finds it; looking again at full size
// around what was found gives exact edges. Once found, checks only need the second step.
let lastLocate = 0;
let looks = 0;
let lastRowsAt = 0;
/** Margin around a found region to look in when checking it. */
const CHECK_MARGIN = 24;

function locateIn(source: FrameSource, near: Rect | null): Rect | null {
  const [W, H] = frameSize!;
  let rough = near;
  if (!rough) {
    const w = W >> 1;
    const h = H >> 1;
    const found = locateList(toGray(read(source, { x: 0, y: 0, w: W, h: H }, w, h, "locate")));
    if (!found) return null;
    rough = { x: found.x * 2, y: found.y * 2, w: found.w * 2, h: found.h * 2 };
  }
  const x = Math.max(0, rough.x - CHECK_MARGIN);
  const y = Math.max(0, rough.y - CHECK_MARGIN);
  const area = { x, y, w: Math.min(W - x, rough.w + 2 * CHECK_MARGIN), h: Math.min(H - y, rough.h + 2 * CHECK_MARGIN) };
  const exact = locateList(toGray(read(source, area, area.w, area.h, "locate")));
  return exact ? { x: exact.x + area.x, y: exact.y + area.y, w: exact.w, h: exact.h } : null;
}

/**
 * Take a found region: the same list (same left and right ends) grows to cover every row
 * edge seen so far, since where the last row visibly ends depends on the scroll position.
 */
function takeRegion(found: Rect) {
  if (region && Math.abs(found.x - region.x) <= 6 && Math.abs(found.w - region.w) <= 6) {
    const y0 = Math.min(region.y, found.y);
    const y1 = Math.max(region.y + region.h, found.y + found.h);
    region = { ...region, y: y0, h: y1 - y0 };
  } else {
    region = found;
    looks = 0;
  }
  looks++;
}

function maybeLocate(source: FrameSource, force = false) {
  if (!auto || !frameSize) return;
  const now = performance.now();
  const searching = !region || looks < 8 || now - lastRowsAt > 1000;
  if (!force && now - lastLocate < (searching ? 250 : 3000)) return;
  lastLocate = now;
  // While rows are being found, only check around the region; otherwise look everywhere.
  const found = locateIn(source, region && now - lastRowsAt < 1000 ? region : null) ?? (region ? locateIn(source, null) : null);
  if (found) {
    takeRegion(found);
    locateStatus = "Found automatically";
  } else {
    locateStatus = region ? "Lost it: still looking" : "Looking for the list…";
  }
}

/**
 * Frames through the page carry the video's count of frames shown, so frames skipped while
 * the worker was busy can be counted. A stream from the capture has no such count (timestamps
 * don't help: a screen capture only sends frames when something changes), so there `busy`
 * is the measure of keeping up.
 */
function countPresented(presented: number | null) {
  if (presented === null) return;
  if (lastPresented >= 0 && presented - lastPresented > 1) missed += presented - lastPresented - 1;
  lastPresented = presented;
}

/** Read the list in a frame; returns how long that took. */
function processFrame(source: FrameSource): number {
  if (!region || region.w < 20 || region.h < 20) return 0;
  const start = performance.now();
  const image = read(source, region, region.w, region.h, "region");
  const result = processRegion(image, columns);
  const before = collector.rows.length;
  const { overlap, gap, shift } = collector.add(result);
  for (const row of collector.rows.slice(before)) pendingRows.push({ index: row.index, key: row.key, cells: row.cells });
  for (const v of collector.versions) pendingRows.push({ index: v.index, key: "", cells: v.cells });
  collector.versions = [];
  const end = performance.now();

  record(image, shift, gap, start);
  const tops = result.scan.bands.filter((b) => !b.clipped).map((b) => b.y0);
  if (tops.length > 1) rowPitch = (tops[tops.length - 1] - tops[0]) / (tops.length - 1);
  lastShift = shift;
  if (shift !== null) maxShift = Math.max(maxShift, Math.abs(shift));
  bands = result.scan.bands;
  lastRows = result.rows.filter(Boolean).length;
  if (lastRows > 0) lastRowsAt = end;
  lastOverlap = overlap;
  lastGap = gap;
  msAverage = msAverage === 0 ? end - start : msAverage * 0.9 + (end - start) * 0.1;
  processedTimes.push(end);
  while (processedTimes[0] < end - 1000) processedTimes.shift();
  busyTimes.push([end, end - start]);
  while (busyTimes[0][0] < end - 1000) busyTimes.shift();
  return end - start;
}

function record(image: ImageData, shift: number | null, gap: boolean, time: number) {
  if (recording === 0 && !armed) return;
  const frame: BurstFrame = { data: image.data, presented: lastPresented, ms: time, shift, gap };
  if (recording > 0) {
    burst.push(frame);
    if (--recording === 0) sendBurst(image.width, image.height);
  } else if (gap || (shift !== null && shift !== 0)) {
    armed = false;
    burst = [...preroll, frame];
    preroll = [];
    burstStart = burst[0].ms;
    recording = burstSize - burst.length;
    if (recording <= 0) sendBurst(image.width, image.height);
  } else {
    preroll.push(frame);
    if (preroll.length > PREROLL) preroll.shift();
  }
}

function sendBurst(width: number, height: number) {
  const frames = burst
    .filter((f) => f.data.length === width * height * 4)
    .map((f) => ({ ...f, ms: Math.round((f.ms - burstStart) * 10) / 10 }));
  burst = [];
  recording = 0;
  post({ type: "burst", width, height, region: region!, frames }, frames.map((f) => f.data.buffer));
}

/** Process one frame: find the list if needed, then read it. */
function handle(source: FrameSource, presented: number | null) {
  const started = performance.now();
  countPresented(presented);
  const w = "displayWidth" in source ? source.displayWidth : source.width;
  const h = "displayHeight" in source ? source.displayHeight : source.height;
  setFrameSize(w, h);
  maybeLocate(source);
  const processing = processFrame(source);
  // Finding the list counts as busy too.
  const located = performance.now() - started - processing;
  if (located > 1) busyTimes.push([performance.now(), located]);
}

// Reports go to the page a few times a second, not per frame.
let lastReport = 0;
function report(force = false) {
  const now = performance.now();
  if (!force && now - lastReport < 100) return;
  lastReport = now;
  const status: Status = {
    generation,
    frameSize,
    region,
    locateStatus,
    bands,
    lastRows,
    lastOverlap,
    lastGap,
    msPerFrame: Math.round(msAverage * 10) / 10,
    processedFps: processedTimes.length,
    missed,
    busy: Math.min(1, busyTimes.reduce((sum, [end, ms]) => (end > now - 1000 ? sum + ms : sum), 0) / 1000),
    lastShift,
    maxShift,
    rowPitch,
    frames: collector.frames,
    gaps: collector.gaps,
    seen: collector.rows.map((r) => r.seen),
    prices: collector.rows.map((r) => r.prices.length),
    levels: collector.rows.map((r) => r.levels.length),
    armed,
    recording,
  };
  const rows = pendingRows;
  pendingRows = [];
  post({ type: "status", status, rows });
}

/**
 * Read a stream of VideoFrames as fast as they can be processed. Frames that arrive while one
 * is being processed are dropped by the stream; their timestamps show how many were missed.
 */
async function readStream(readable: ReadableStream<VideoFrame>) {
  reader = readable.getReader();
  for (;;) {
    const { value: frame, done } = await reader.read();
    if (done || !frame) break;
    try {
      handle(frame, null);
    } finally {
      frame.close();
    }
    report();
  }
  reader = null;
  report(true);
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  switch (message.type) {
    case "stream":
      void readStream(message.readable);
      break;
    case "frame":
      handle(message.bitmap, message.presented);
      message.bitmap.close();
      report();
      post({ type: "ready" });
      break;
    case "images": {
      const usable = message.bitmaps.filter((b) => b.width === message.bitmaps[0].width && b.height === message.bitmaps[0].height);
      if (usable.length > 0) setFrameSize(usable[0].width, usable[0].height);
      for (const b of usable) maybeLocate(b, true);
      for (const b of usable) processFrame(b);
      for (const b of message.bitmaps) b.close();
      report(true);
      post({ type: "images-done" });
      break;
    }
    case "settings": {
      const changed = JSON.stringify(columns) !== JSON.stringify(message.columns);
      columns = message.columns;
      saved = message.saved;
      if (message.auto && !auto) {
        region = null;
        looks = 0;
        lastLocate = 0;
      }
      auto = message.auto;
      if (changed) clear();
      report(true);
      break;
    }
    case "region":
      auto = false;
      locateStatus = "";
      region = message.region;
      clear();
      report(true);
      break;
    case "locate-again":
      auto = true;
      region = null;
      looks = 0;
      lastLocate = 0;
      report(true);
      break;
    case "clear":
      clear();
      report(true);
      break;
    case "record":
      burstSize = message.frames;
      burst = [];
      preroll = [];
      recording = 0;
      armed = true;
      report(true);
      break;
    case "cancel-record":
      armed = false;
      recording = 0;
      burst = [];
      preroll = [];
      report(true);
      break;
    case "stop":
      void reader?.cancel();
      reader = null;
      lastPresented = -1;
      processedTimes = [];
      busyTimes = [];
      report(true);
      break;
  }
};

let generation = 0;

function clear() {
  generation++;
  collector.clear();
  pendingRows = [];
  maxShift = 0;
  missed = 0;
}
