<script lang="ts">
  import { onDestroy } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import {
    COLUMN_NAMES,
    DEFAULT_COLUMNS,
    grayToRgba,
    rowLine,
    stack,
    type Columns,
    type Gray,
    type Rect,
    type RowCells,
  } from "#lib/prices/rows.ts";
  import type { FromWorker, Status, ToWorker } from "#lib/prices/worker.ts";
  import { NameIndex } from "#lib/prices/names.ts";
  import { PriceReader, type RowResult } from "#lib/prices/reader.ts";
  import { recognise, stopOcr } from "#lib/prices/ocr.ts";
  import { equipmentCandidates, loadResources } from "#lib/prices/resources.ts";
  import { clearPrices, importPrices, loadPrices, savePrices, type SavedPrices } from "#lib/prices/saved.ts";
  import { pricing } from "#lib/state/pricing.svelte.ts";
  import { store } from "#lib/state/store.svelte.ts";

  // Reads item prices from a screen capture of the game's Encyclopaedia lists. Frames are
  // read in a worker (worker.ts); the troubleshooting section saves frames and rows for testing.

  const SETTINGS_KEY = "dofus-set:prices:v1";

  type Saved = { frameSize?: [number, number]; region?: Rect; columns?: Columns; auto?: boolean };

  function load(): Saved {
    try {
      return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Saved;
    } catch {
      return {};
    }
  }

  const saved = load();

  let columns = $state<Columns>(saved.columns ?? structuredClone(DEFAULT_COLUMNS));
  /** Find the list in each frame rather than use a box dragged by hand. */
  let auto = $state(saved.auto ?? true);

  // What the worker last reported.
  let status = $state<Status | null>(null);
  let region = $derived(status?.region ?? null);
  let frameSize = $derived(status?.frameSize ?? null);
  let bands = $derived(status?.bands ?? []);
  let lastRows = $derived(status?.lastRows ?? 0);
  let lastOverlap = $derived(status?.lastOverlap ?? 0);
  let lastGap = $derived(status?.lastGap ?? false);
  let lastShift = $derived(status?.lastShift ?? null);
  let maxShift = $derived(status?.maxShift ?? 0);
  let rowPitch = $derived(status?.rowPitch ?? 0);
  let armed = $derived(status?.armed ?? false);
  let recording = $derived(status?.recording ?? 0);

  $effect(() => {
    const keep: Saved = { columns: $state.snapshot(columns), auto };
    if (frameSize && region) Object.assign(keep, { frameSize: $state.snapshot(frameSize), region: $state.snapshot(region) });
    else if (saved.frameSize && saved.region) Object.assign(keep, { frameSize: saved.frameSize, region: saved.region });
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(keep));
  });

  // The worker, and the rows it has collected (kept here to show and save them).
  type Row = { index: number; key: string; cells: RowCells };
  const worker = new Worker(new URL("../../lib/prices/worker.ts", import.meta.url), { type: "module" });
  const send = (message: ToWorker, transfer: Transferable[] = []) => worker.postMessage(message, transfer);
  let rows: Row[] = [];
  let generation = 0;
  let version = $state(0);
  /** Whether the worker can take another frame from the page (when it isn't reading the stream itself). */
  let workerReady = true;

  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const message = event.data;
    switch (message.type) {
      case "status":
        if (message.status.generation !== generation) {
          generation = message.status.generation;
          rows = [];
          reader?.clear();
          accepted.clear();
        }
        if (message.rows.length > 0) {
          // Other versions of rows already seen come with an empty key: they're for the reader only.
          rows.push(...message.rows.filter((r) => r.key !== ""));
          for (const r of message.rows) reader?.add(r.index, r.cells);
        }
        status = message.status;
        version++;
        break;
      case "ready":
        workerReady = true;
        break;
      case "burst":
        saveBurst(message);
        break;
      case "images-done":
        break;
    }
  };

  const sendSettings = () =>
    send({
      type: "settings",
      columns: $state.snapshot(columns),
      auto,
      saved: saved.frameSize && saved.region ? { frameSize: saved.frameSize, region: saved.region } : undefined,
    });
  sendSettings();

  // Sources: a shared screen, or screenshots opened from disk.
  let stream = $state<MediaStream | null>(null);
  let trackInfo = $state("");
  /** How frames reach the worker: straight from the capture, or through the page. */
  let route = $state("");
  let video = $state<HTMLVideoElement>();
  /** The copy of the capture track that feeds the worker directly. */
  let workerTrack: MediaStreamTrack | null = null;
  let images = $state<{ name: string; url: string; bitmap: ImageBitmap }[]>([]);
  let shown = $state(0);
  let error = $state("");

  type TrackProcessor = { readable: ReadableStream<VideoFrame> };
  type TrackProcessorConstructor = new (init: { track: MediaStreamTrack; maxBufferSize?: number }) => TrackProcessor;

  async function share() {
    error = "";
    try {
      // Ask for as many frames as the screen shows; the browser may give fewer (see the frame stats).
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 144 } }, audio: false });
      stopImages();
      stream = s;
      const track = s.getVideoTracks()[0];
      track.addEventListener("ended", stop);
      const st = track.getSettings();
      trackInfo = `${st.width}×${st.height} at up to ${st.frameRate ?? "?"} fps`;
      // Where the browser can hand the capture's frames straight to the worker, do: the worker
      // then keeps reading while this page is hidden behind the game. A copy of the track feeds
      // the preview, so the two don't compete for frames.
      const Processor = (globalThis as { MediaStreamTrackProcessor?: TrackProcessorConstructor }).MediaStreamTrackProcessor;
      if (Processor) {
        workerTrack = track.clone();
        const processor = new Processor({ track: workerTrack, maxBufferSize: 1 });
        send({ type: "stream", readable: processor.readable }, [processor.readable as unknown as Transferable]);
        route = "Straight to the worker";
      } else {
        route = "Through the page (stops while the page is hidden)";
      }
    } catch (e) {
      if ((e as DOMException).name !== "NotAllowedError") error = `Couldn't share the screen: ${(e as Error).message}`;
    }
  }

  function stop() {
    stream?.getTracks().forEach((t) => t.stop());
    workerTrack?.stop();
    workerTrack = null;
    stream = null;
    trackInfo = "";
    route = "";
    send({ type: "stop" });
  }

  // The preview, and (without a track processor) frames for the worker, come from the video element.
  $effect(() => {
    if (!video || !stream) return;
    video.srcObject = stream;
    void video.play();
    let live = true;
    const viaPage = route.startsWith("Through");
    const tick = (_now: number, meta?: VideoFrameCallbackMetadata) => {
      if (!live || !video) return;
      if (video.videoWidth > 0) {
        drawZoom(video);
        if (viaPage && workerReady) {
          workerReady = false;
          const presented = meta?.presentedFrames ?? 0;
          createImageBitmap(video).then(
            (bitmap) => send({ type: "frame", bitmap, presented }, [bitmap]),
            () => (workerReady = true)
          );
        }
      }
      if ("requestVideoFrameCallback" in video) video.requestVideoFrameCallback(tick);
      else requestAnimationFrame((now) => tick(now));
    };
    tick(performance.now());
    return () => {
      live = false;
    };
  });

  async function openImages(event: Event) {
    const files = [...((event.currentTarget as HTMLInputElement).files ?? [])];
    if (files.length === 0) return;
    stop();
    stopImages();
    images = await Promise.all(
      files.map(async (f) => ({ name: f.name, url: URL.createObjectURL(f), bitmap: await createImageBitmap(f) }))
    );
    shown = images.length - 1;
    runImages();
  }

  function stopImages() {
    for (const i of images) {
      URL.revokeObjectURL(i.url);
      i.bitmap.close();
    }
    images = [];
  }

  /** Send every opened screenshot to the worker, to read in order as if they were frames. */
  async function runImages() {
    if (images.length === 0) return;
    const first = images[0].bitmap;
    const odd = images.filter((i) => i.bitmap.width !== first.width || i.bitmap.height !== first.height);
    error = odd.length > 0 ? `${odd.map((i) => i.name).join(", ")}: a different size from the first screenshot, so skipped.` : "";
    const copies = await Promise.all(images.map((i) => createImageBitmap(i.bitmap)));
    send({ type: "clear" });
    send({ type: "images", bitmaps: copies }, copies);
  }

  // The zoomed view of the list, drawn here from the preview (cheap: no pixels are read back).
  let zoom = $state<HTMLCanvasElement>();

  function drawZoom(source: CanvasImageSource) {
    if (!zoom || !region) return;
    if (zoom.width !== region.w || zoom.height !== region.h) {
      zoom.width = region.w;
      zoom.height = region.h;
    }
    zoom.getContext("2d")!.drawImage(source, region.x, region.y, region.w, region.h, 0, 0, region.w, region.h);
  }

  $effect(() => {
    // Screenshots: redraw when the region or the shown screenshot changes.
    if (!stream && images[shown] && region && zoom) drawZoom(images[shown].bitmap);
  });

  function clearRows() {
    send({ type: "clear" });
  }

  function locateAgain() {
    auto = true;
    sendSettings();
    send({ type: "locate-again" });
    send({ type: "clear" });
    if (images.length > 0) runImages();
  }

  function setColumns(next: Columns) {
    columns = next;
    sendSettings();
    if (images.length > 0) runImages();
  }

  // Selecting the list's region by dragging over the preview.
  let svg = $state<SVGSVGElement>();
  let drag: { x: number; y: number } | null = null;
  let dragged = $state<Rect | null>(null);

  function framePoint(event: PointerEvent) {
    const box = svg!.getBoundingClientRect();
    const [w, h] = frameSize!;
    return {
      x: Math.round(Math.max(0, Math.min(w, ((event.clientX - box.left) / box.width) * w))),
      y: Math.round(Math.max(0, Math.min(h, ((event.clientY - box.top) / box.height) * h))),
    };
  }

  function dragStart(event: PointerEvent) {
    if (!frameSize) return;
    svg!.setPointerCapture(event.pointerId);
    drag = framePoint(event);
    dragged = { ...drag, w: 0, h: 0 };
  }

  function dragMove(event: PointerEvent) {
    if (!drag) return;
    const p = framePoint(event);
    dragged = { x: Math.min(p.x, drag.x), y: Math.min(p.y, drag.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) };
  }

  function dragEnd() {
    if (!drag) return;
    drag = null;
    if (dragged && dragged.w >= 20 && dragged.h >= 20) {
      auto = false;
      sendSettings();
      send({ type: "region", region: $state.snapshot(dragged) });
      if (images.length > 0) runImages();
    }
    dragged = null;
  }

  // Saving things to look at elsewhere.
  function download(blob: Blob, name: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }

  function canvasOf(g: Gray) {
    const c = document.createElement("canvas");
    c.width = g.width;
    c.height = g.height;
    c.getContext("2d")!.putImageData(new ImageData(grayToRgba(g), g.width, g.height), 0, 0);
    return c;
  }

  const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

  // Recording a burst of consecutive frames: armed here, recorded by the worker once the list moves.
  const BURST = 30;

  function record() {
    if (status?.armed || (status?.recording ?? 0) > 0) send({ type: "cancel-record" });
    else send({ type: "record", frames: BURST });
  }

  /** Save a recorded burst as one tall PNG of consecutive region frames, with their timing as JSON. */
  function saveBurst(burst: Extract<FromWorker, { type: "burst" }>) {
    const { width, height, frames } = burst;
    if (frames.length === 0) return;
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height * frames.length;
    const ctx = c.getContext("2d")!;
    frames.forEach((f, i) => ctx.putImageData(new ImageData(f.data, width, height), 0, i * height));
    const name = `dofus-burst-${stamp()}`;
    c.toBlob((b) => b && download(b, `${name}.png`), "image/png");
    const timing = {
      region: burst.region,
      columns: $state.snapshot(columns),
      frameHeight: height,
      frames: frames.map((f) => ({ presented: f.presented, ms: f.ms, shift: f.shift, gap: f.gap })),
    };
    download(new Blob([JSON.stringify(timing, null, 2)], { type: "application/json" }), `${name}.json`);
  }

  function saveFrame() {
    const source: CanvasImageSource | undefined = stream ? video : images[shown]?.bitmap;
    if (!source || !frameSize) return;
    const c = document.createElement("canvas");
    [c.width, c.height] = frameSize;
    c.getContext("2d")!.drawImage(source, 0, 0);
    c.toBlob((b) => b && download(b, `dofus-frame-${stamp()}.png`), "image/png");
  }

  /** Rows per image: browsers refuse canvases much taller than about 32,000 pixels. */
  const SHEET_ROWS = 400;

  /**
   * Save the rows shown by the current filter as images (every row when it's "All"), in
   * order seen. Each version of a held row is included, one after another.
   */
  function saveSheet() {
    const chosen = filtered();
    const lines = chosen.flatMap((r) => {
      const versions = reader?.versionsOf(r.index) ?? [r.cells];
      return versions.map(rowLine);
    });
    if (lines.length === 0) return;
    const time = stamp();
    for (let start = 0, part = 1; start < lines.length; start += SHEET_ROWS, part++) {
      const name = lines.length > SHEET_ROWS ? `dofus-rows-${time}-${part}.png` : `dofus-rows-${time}.png`;
      canvasOf(stack(lines.slice(start, start + SHEET_ROWS), 4, 0)).toBlob((b) => b && download(b, name), "image/png");
    }
  }

  function saveInfo() {
    const s = status;
    const info = {
      frameSize,
      region,
      columns: $state.snapshot(columns),
      capture: trackInfo || null,
      route: route || null,
      ...(s && {
        frames: s.frames,
        gaps: s.gaps,
        msPerFrame: s.msPerFrame,
        processedFps: s.processedFps,
        busy: s.busy,
        missedFrames: s.missed,
        maxShift: s.maxShift,
        rowPitch: s.rowPitch,
      }),
      rows: rows.map((r) => ({
        index: r.index,
        key: r.key,
        seen: s?.seen[r.index] ?? 0,
        prices: s?.prices[r.index] ?? 0,
        levels: s?.levels[r.index] ?? 0,
        sizes: {
          name: [r.cells.name.image.width, r.cells.name.image.height],
          level: [r.cells.level.image.width, r.cells.level.image.height],
          price: [r.cells.price.image.width, r.cells.price.image.height],
        },
      })),
    };
    download(new Blob([JSON.stringify(info, null, 2)], { type: "application/json" }), `dofus-rows-${stamp()}.json`);
  }

  /** Rows in the gallery: newest first, capped so the page stays quick. */
  const GALLERY = 150;
  let gallery = $derived.by(() => {
    void version;
    return rows.slice(-GALLERY).reverse();
  });
  let rowCount = $derived.by(() => {
    void version;
    return rows.length;
  });
  let noisy = $derived(status ? status.prices.filter((p, i) => p > 1 || status!.levels[i] > 1).length : 0);

  function drawRow(g: Gray) {
    return (canvas: HTMLCanvasElement) => {
      canvas.width = g.width;
      canvas.height = g.height;
      canvas.getContext("2d")!.putImageData(new ImageData(grayToRgba(g), g.width, g.height), 0, 0);
    };
  }

  const pct = (v: number) => Math.round(v * 1000) / 10;

  // Reading prices: each collected row is read (reader.ts) and confirmed prices are saved.
  let reader: PriceReader | null = null;
  let readerState = $state<"loading" | "ready" | "error">("loading");
  let readerError = $state("");
  let readVersion = $state(0);
  let savedPrices = $state<SavedPrices>(loadPrices());
  /** Rows whose price has been saved, so each is saved once. */
  const accepted = new Set<number>();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let filter = $state<"all" | "check" | "unknown">("all");

  /** A short reason a row needs checking; the full one is in its tooltip. */
  function reason(r: RowResult) {
    if (!r.priceSure) return "Price unclear";
    if (!r.levelSure) return "Level unclear";
    return "Level doesn't match";
  }

  void (async () => {
    try {
      const resources = await loadResources();
      const index = new NameIndex([...equipmentCandidates(), ...resources]);
      reader = new PriceReader(recognise, index, onRead, 2);
      for (const r of rows) reader.add(r.index, r.cells);
      // (Other versions that arrived before the names loaded are lost; the first is enough to start.)
      readerState = "ready";
    } catch (e) {
      readerError = e instanceof Error ? e.message : String(e);
      readerState = "error";
    }
  })();

  function onRead() {
    readVersion++;
    // Saving rewrites every saved price, so gather new ones for a moment first.
    saveTimer ??= setTimeout(() => {
      saveTimer = undefined;
      saveConfirmed();
    }, 1000);
  }

  function saveConfirmed() {
    if (!reader) return;
    const update: SavedPrices = {};
    const at = new Date().toISOString();
    for (const r of reader.results.values()) {
      if (r.status !== "ok" || accepted.has(r.index) || !r.match || r.price === undefined) continue;
      accepted.add(r.index);
      update[r.match.candidate.id] = { price: r.price, at, kind: r.match.candidate.kind };
    }
    if (Object.keys(update).length > 0) {
      savedPrices = savePrices(update);
      refreshCosts();
    }
  }

  /** Save a price typed in (or confirmed) for a row that wasn't read for sure. */
  function enterPrice(result: RowResult, text: string) {
    if (!result.match) return;
    const t = text.trim();
    const price = t === "" || /^-+$/.test(t) ? null : Number(t.replace(/[\s,.]/g, ""));
    if (price !== null && !Number.isFinite(price)) return;
    accepted.add(result.index);
    reader?.confirm(result.index, price);
    savedPrices = savePrices({
      [result.match.candidate.id]: { price, at: new Date().toISOString(), kind: result.match.candidate.kind, entered: true },
    });
    readVersion++;
  }

  function exportPrices() {
    download(new Blob([JSON.stringify(savedPrices, null, 2)], { type: "application/json" }), `dofus-prices-${stamp()}.json`);
  }

  function forgetPrices() {
    if (!confirm("Delete every saved price?")) return;
    clearPrices();
    savedPrices = {};
    accepted.clear();
    readVersion++;
    notice = "";
    refreshCosts();
  }

  let notice = $state("");

  async function openPriceFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const { prices, added, updated } = importPrices(await file.text());
      savedPrices = prices;
      notice =
        added + updated === 0
          ? "Nothing new in that file."
          : `Imported ${added} new ${added === 1 ? "price" : "prices"}${updated > 0 ? ` and updated ${updated}` : ""}.`;
      refreshCosts();
    } catch (e) {
      notice = `Couldn't import ${file.name}: ${(e as Error).message}.`;
    }
  }

  /** The optimiser keeps costs worked out; redo them when prices change here. */
  function refreshCosts() {
    if (pricing.status === "ready") void pricing.load();
  }

  const kamas = (n: number) => n.toLocaleString("en").replace(/,/g, " ");
  const itemName = (r: RowResult) => r.match?.candidate.names[store.settings.language === "fr" ? 1 : 0] ?? "";

  let readStats = $derived.by(() => {
    void readVersion;
    void version;
    const results = reader ? [...reader.results.values()] : [];
    return {
      ok: results.filter((r) => r.status === "ok").length,
      check: results.filter((r) => r.status === "check" && r.match && !accepted.has(r.index)).length,
      unknown: results.filter((r) => r.status === "check" && !r.match).length,
      waiting: reader?.waiting ?? 0,
      levels: reader?.levels.characters ?? "",
      prices: reader?.prices.characters ?? "",
    };
  });
  let savedCount = $derived(Object.keys(savedPrices).length);

  /** A copy of a row's result: the reader updates results in place, which wouldn't redraw. */
  function resultOf(index: number): RowResult | undefined {
    void readVersion;
    const result = reader?.results.get(index);
    return result && { ...result };
  }

  /** Rows the filter keeps, in the order seen. */
  function filtered(): typeof rows {
    if (filter === "all") return rows;
    return rows.filter((r) => {
      const res = reader?.results.get(r.index);
      if (!res || res.status !== "check") return false;
      return filter === "unknown" ? !res.match : !!res.match && !accepted.has(r.index);
    });
  }

  let shownRows = $derived.by(() => {
    void readVersion;
    void version;
    if (filter === "all") return gallery;
    return filtered().slice(-GALLERY).reverse();
  });

  onDestroy(() => {
    clearTimeout(saveTimer);
    saveConfirmed();
    stop();
    stopImages();
    worker.terminate();
    void stopOcr();
  });
</script>

<svelte:head>
  <title>Prices · Dofus Set Optimiser</title>
</svelte:head>

<div class="page">
  <header class="intro">
    <h1>Prices</h1>
    <p class="muted">
      In Dofus, open the Encyclopaedia on <strong>Resources</strong>, <strong>Consumables</strong> or
      <strong>Equipment</strong>. Share the game window, then scroll through the list. Prices are saved as they're read.
      Items with no price (<code>---</code>) are saved as not for sale.
    </p>
  </header>

  <div class="controls">
    {#if stream}
      <button type="button" onclick={stop}><Icon name="stop" /> Stop sharing</button>
    {:else}
      <button type="button" class="primary" onclick={share}><Icon name="play" /> Share screen</button>
    {/if}
    <span class="spacer"></span>
    <span class="muted small">{savedCount} {savedCount === 1 ? "price" : "prices"} saved</span>
    <label class="button">
      <Icon name="upload" /> Import
      <input type="file" accept=".json,application/json" onchange={openPriceFile} class="visually-hidden" />
    </label>
    <button type="button" onclick={exportPrices} disabled={savedCount === 0}><Icon name="download" /> Export</button>
    <button type="button" onclick={forgetPrices} disabled={savedCount === 0}><Icon name="trash" /> Delete all</button>
  </div>

  {#if notice}<p class="small" role="status">{notice}</p>{/if}
  {#if error}<p class="warn" role="alert">{error}</p>{/if}
  {#if stream && lastGap}
    <p class="warn" role="alert">Some rows may have been skipped. Scroll back up a little.</p>
  {/if}

  {#if stream || images.length > 0}
  <div class="stage" style:aspect-ratio={frameSize ? `${frameSize[0]} / ${frameSize[1]}` : "16 / 9"}>
    {#if stream}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video bind:this={video} muted playsinline></video>
    {:else}
      <img src={images[shown].url} alt={images[shown].name} />
    {/if}

    {#if frameSize}
      <svg
        bind:this={svg}
        viewBox="0 0 {frameSize[0]} {frameSize[1]}"
        role="presentation"
        onpointerdown={dragStart}
        onpointermove={dragMove}
        onpointerup={dragEnd}
        onpointercancel={dragEnd}
      >
        {#if dragged ?? region}
          {@const r = (dragged ?? region)!}
          <rect class="region" x={r.x} y={r.y} width={r.w} height={r.h} />
        {/if}
      </svg>
    {/if}
  </div>
  {/if}
  {#if frameSize && (stream || images.length > 0)}
    <p class="muted small">
      {#if !region}Looking for the list…{:else}The list is outlined.{/if}
      If it's in the wrong place, drag a box over the list's rows.
    </p>
  {/if}

  {#if stream || images.length > 0 || rowCount > 0}
  <section class="rows">
    <div class="rows-head">
      <h2>Read this session</h2>
      {#if readerState === "loading"}
        <span class="muted small">Loading item names…</span>
      {:else if readerState === "error"}
        <span class="warn small">Couldn't load item names: {readerError}</span>
      {:else if readStats.waiting > 0}
        <span class="muted small">Reading {readStats.waiting}…</span>
      {/if}
    </div>
    <div class="filters" role="group" aria-label="Show">
      {#each [["all", "All", rowCount], ["check", "To check", readStats.check], ["unknown", "Unrecognised", readStats.unknown]] as const as [value, text, count] (value)}
        <button type="button" class:active={filter === value} onclick={() => (filter = value)}>
          {text} <span class="count">{count}</span>
        </button>
      {/each}
    </div>
    {#if shownRows.length === 0}
      <p class="muted">{filter === "check" ? "Nothing to check." : "None yet."}</p>
    {:else}
      {#if filter === "check"}
        <p class="muted small">Type the price shown in the game, or <code>---</code> if there's none.</p>
      {/if}
      <ol>
        {#each shownRows as r (r.index)}
          {@const prices = status?.prices[r.index] ?? 1}
          {@const levels = status?.levels[r.index] ?? 1}
          {@const res = resultOf(r.index)}
          <li class:check={res?.status === "check" && res.match && !accepted.has(r.index)}>
            <span
              class="idx num"
              title="Seen {status?.seen[r.index] ?? 1}×{prices > 1 ? `, ${prices} prices` : ''}{levels > 1 ? `, ${levels} levels` : ''}"
            >{r.index + 1}</span>
            <canvas {@attach drawRow(rowLine(r.cells))}></canvas>
            <span class="read">
              {#if !res || res.status === "waiting"}
                <span class="muted">Reading…</span>
              {:else if !res.match}
                <span class="muted" title={res.ocr}>Unrecognised{res.name ? `: “${res.name}”` : ""}</span>
              {:else}
                <span class="item">{itemName(res)}</span>
                <span class="muted num">lvl {res.match.candidate.level}</span>
                {#if res.status === "ok" || accepted.has(r.index)}
                  <span class="num kamas">{res.price === null ? "not for sale" : `${kamas(res.price ?? 0)} k`}</span>
                {:else}
                  <form
                    class="enter"
                    onsubmit={(e) => {
                      e.preventDefault();
                      enterPrice(res, new FormData(e.currentTarget).get("price") as string);
                    }}
                  >
                    <input
                      name="price"
                      aria-label="Price of {itemName(res)}"
                      value={res.price === null ? "---" : (res.price ?? "")}
                    />
                    <button type="submit">Save</button>
                    <span class="warn small" title={res.problem}>{reason(res)}</span>
                  </form>
                {/if}
              {/if}
            </span>
          </li>
        {/each}
      </ol>
    {/if}
  </section>
  {/if}

  <details class="tools">
    <summary>Troubleshooting</summary>
    <div class="tools-body">
      <div class="controls">
        <label class="button">
          <Icon name="upload" /> Open screenshots
          <input type="file" accept="image/*" multiple onchange={openImages} class="visually-hidden" />
        </label>
        <label class="check">
          <input type="checkbox" bind:checked={auto} onchange={() => (auto ? locateAgain() : sendSettings())} />
          Find the list automatically
        </label>
        {#if auto && frameSize}
          <button type="button" onclick={locateAgain}><Icon name="search" /> Find again</button>
        {/if}
      </div>
      <div class="controls">
        <button type="button" onclick={saveFrame} disabled={!stream && images.length === 0}><Icon name="download" /> Save frame</button>
        <button
          type="button"
          class:active={armed || recording > 0}
          onclick={record}
          disabled={!stream || !region}
          title="Saves the next {BURST} frames once the list starts moving."
        >
          <Icon name="download" />
          {recording > 0 ? `Recording ${BURST - recording}/${BURST}` : armed ? "Scroll to record (cancel)" : `Record ${BURST} frames`}
        </button>
        <button type="button" onclick={saveSheet} disabled={rowCount === 0} title="Saves the rows the current filter shows.">
          <Icon name="download" /> Save rows image
        </button>
        <button type="button" onclick={saveInfo} disabled={rowCount === 0}><Icon name="download" /> Save rows info</button>
        <button type="button" onclick={clearRows} disabled={rowCount === 0}><Icon name="trash" /> Clear rows</button>
      </div>

      {#if region && frameSize}
        <figure class="zoom">
          <figcaption class="muted small">
            Columns: <span class="key name">name</span> <span class="key level">level</span> <span class="key price">price</span>.
            Dashed rows are cut off.
          </figcaption>
          <div class="zoom-box" style:aspect-ratio="{region.w} / {region.h}">
            <canvas bind:this={zoom}></canvas>
            <svg viewBox="0 0 {region.w} {region.h}" aria-hidden="true">
              {#each COLUMN_NAMES as col (col)}
                <rect class="col {col}" x={columns[col][0] * region.w} y="0" width={(columns[col][1] - columns[col][0]) * region.w} height={region.h} />
              {/each}
              {#each bands as b, i (i)}
                <rect class="band" class:clipped={b.clipped} x="0" y={b.y0} width={region.w} height={b.y1 - b.y0} />
              {/each}
            </svg>
          </div>
        </figure>
      {/if}

      <div class="stats">
        <dl>
          <dt>Source</dt>
          <dd>{trackInfo || (images.length > 0 ? `${images.length} screenshots` : "None")}</dd>
          <dt>Region</dt>
          <dd class="num">{region ? `${region.w}×${region.h} at ${region.x},${region.y}` : "–"}</dd>
          <dt>Found by</dt>
          <dd>{auto ? status?.locateStatus || "–" : "Hand"}</dd>
          {#if route}
            <dt>Frames go</dt>
            <dd>{route}</dd>
          {/if}
          <dt>Per frame</dt>
          <dd class="num">{(status?.msPerFrame ?? 0).toFixed(1)} ms</dd>
          {#if stream}
            <dt>Processed</dt>
            <dd class="num">{status?.processedFps ?? 0} fps</dd>
            <dt>Worker busy</dt>
            <dd class="num" class:warn={(status?.busy ?? 0) > 0.8}>{Math.round((status?.busy ?? 0) * 100)}%</dd>
            {#if route.startsWith("Through")}
              <dt>Dropped</dt>
              <dd class="num">{status?.missed ?? 0} frames</dd>
            {/if}
          {/if}
          <dt>Frames read</dt>
          <dd class="num">{status?.frames ?? 0}</dd>
        </dl>
        <dl>
          <dt>Last move</dt>
          <dd class="num">{lastShift === null ? "–" : `${lastShift} px`}</dd>
          <dt>Fastest</dt>
          <dd class="num">{maxShift} px{rowPitch > 0 ? ` (${(maxShift / rowPitch).toFixed(1)} rows)` : ""}</dd>
          <dt>Row height</dt>
          <dd class="num">{rowPitch > 0 ? `${rowPitch.toFixed(1)} px` : "–"}</dd>
          <dt>Rows in frame</dt>
          <dd class="num">{bands.length} ({lastRows} whole, {lastOverlap} in last frame)</dd>
          <dt>Possible skips</dt>
          <dd class="num" class:warn={(status?.gaps ?? 0) > 0}>{status?.gaps ?? 0}</dd>
          <dt>Unstable rows</dt>
          <dd class="num" class:warn={noisy > 0}>{noisy}</dd>
          <dt>Level digits</dt>
          <dd class="num">{readStats.levels || "–"}</dd>
          <dt>Price digits</dt>
          <dd class="num">{readStats.prices || "–"}</dd>
        </dl>
        <div>
          <p class="muted small">Columns, as % of the region's width</p>
          {#each COLUMN_NAMES as col (col)}
            <div class="colrow">
              <span class="swatch {col}"></span>
              <span class="colname">{col}</span>
              {#each [0, 1] as end (end)}
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  aria-label="{col} {end === 0 ? 'start' : 'end'}"
                  value={pct(columns[col][end])}
                  onchange={(e) => {
                    const next = $state.snapshot(columns);
                    next[col][end] = Number(e.currentTarget.value) / 100;
                    setColumns(next);
                  }}
                />
              {/each}
            </div>
          {/each}
          <button type="button" class="link" onclick={() => setColumns(structuredClone(DEFAULT_COLUMNS))}>
            <Icon name="reset" size={14} /> Reset columns
          </button>
        </div>
      </div>
    </div>
  </details>
</div>

<style>
  .page {
    display: grid;
    gap: 16px;
  }

  h1 {
    font-size: 1.5rem;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  h2 {
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--faint);
    margin-bottom: 6px;
  }


  .intro p {
    max-width: 75ch;
    margin-top: 6px;
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  .spacer {
    flex: 1;
  }

  button,
  .button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    font-weight: 500;
    cursor: pointer;
  }

  button:hover:not(:disabled),
  .button:hover {
    background: var(--surface-3);
  }

  button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  button.active {
    border-color: var(--accent);
    color: var(--accent);
  }

  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }

  button.primary:hover {
    background: var(--accent-strong);
  }

  .button:focus-within {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }

  button.link {
    border: none;
    background: none;
    padding: 4px 0;
    color: var(--muted);
    font-size: 0.85rem;
  }

  button.link:hover {
    color: var(--text);
    background: none;
  }

  .warn {
    color: var(--warn);
  }




  .zoom {
    max-width: 900px;
    margin: 0;
    display: grid;
    gap: 6px;
  }

  .zoom-box {
    position: relative;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    background: var(--surface);
  }

  .zoom-box canvas,
  .zoom-box svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .key {
    padding: 0 4px;
    border-radius: 3px;
    color: var(--accent-ink);
  }

  .check {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }

  .stage {
    position: relative;
    max-width: 900px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }

  .stage video,
  .stage img,
  .stage svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .stage svg {
    cursor: crosshair;
    touch-action: none;
  }


  .region {
    fill: none;
    stroke: var(--focus);
    stroke-width: 3;
    vector-effect: non-scaling-stroke;
  }

  .band {
    fill: none;
    stroke: var(--good);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }

  .band.clipped {
    stroke: var(--faint);
    stroke-dasharray: 4 3;
  }

  .col {
    opacity: 0.16;
  }

  .name {
    fill: #79b4ff;
    background: #79b4ff;
  }

  .level {
    fill: #63c48f;
    background: #63c48f;
  }

  .price {
    fill: #e9b65c;
    background: #e9b65c;
  }


  .tools summary {
    cursor: pointer;
    color: var(--muted);
  }

  .tools-body {
    display: grid;
    gap: 12px;
    margin-top: 10px;
  }

  .stats {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 300px));
    gap: 16px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 14px;
    font-size: 0.9rem;
  }

  .count {
    color: var(--faint);
    font-variant-numeric: tabular-nums;
  }

  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 10px;
    margin: 0;
  }

  dt {
    color: var(--muted);
  }

  dd {
    margin: 0;
    text-align: right;
  }

  .small {
    font-size: 0.8rem;
    margin-bottom: 6px;
  }

  .colrow {
    display: grid;
    grid-template-columns: 12px 1fr 64px 64px;
    gap: 6px;
    align-items: center;
    margin-bottom: 4px;
  }

  .swatch {
    width: 12px;
    height: 12px;
    border-radius: 3px;
  }

  .colname {
    text-transform: capitalize;
  }

  .colrow input {
    width: 100%;
    padding: 3px 6px;
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    color: var(--text);
    font: inherit;
  }

  .rows-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 6px;
  }

  .rows-head h2 {
    margin: 0;
  }

  .good {
    color: var(--good);
  }

  .filters {
    display: flex;
    gap: 4px;
    margin: 8px 0;
  }

  .filters button {
    padding: 4px 10px;
    font-size: 0.85rem;
  }

  .filters button.active {
    border-color: var(--accent);
    color: var(--accent);
  }

  .read {
    display: grid;
    grid-template-columns: minmax(12em, 20em) 4.5em auto;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .item {
    font-weight: 550;
  }

  .kamas {
    color: var(--accent);
  }

  .enter {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .enter input {
    width: 9em;
    padding: 3px 6px;
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    color: var(--text);
    font: inherit;
  }

  .enter button {
    padding: 3px 10px;
  }

  .rows li.check {
    border-color: var(--warn);
  }

  .rows ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 4px;
  }

  .rows li {
    display: grid;
    grid-template-columns: 3.5em 320px minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    padding: 4px 8px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }

  .idx {
    color: var(--faint);
    width: 3.5em;
    text-align: right;
    font-size: 0.8rem;
  }

  .rows canvas {
    image-rendering: pixelated;
    max-width: 100%;
  }

</style>
