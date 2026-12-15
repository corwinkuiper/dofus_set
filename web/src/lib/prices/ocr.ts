// OCR in the browser, with Tesseract (its engine and English data come from a CDN on first use).

import { createScheduler, createWorker, PSM, type Scheduler } from "tesseract.js";
import type { Recognise } from "./reader.ts";
import type { Gray } from "./rows.ts";

let scheduler: Promise<Scheduler> | undefined;

/** Two OCR workers: enough to keep up with scrolling without crowding out the capture. */
const WORKERS = 2;

function start(): Promise<Scheduler> {
  scheduler ??= (async () => {
    const s = createScheduler();
    const workers = await Promise.all(
      Array.from({ length: WORKERS }, async () => {
        const w = await createWorker("eng");
        await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
        return w;
      })
    );
    for (const w of workers) s.addWorker(w);
    return s;
  })();
  return scheduler;
}

function canvasOf(g: Gray): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = g.width;
  c.height = g.height;
  const rgba = new Uint8ClampedArray(g.width * g.height * 4);
  for (let i = 0, j = 0; i < g.data.length; i++, j += 4) {
    rgba[j] = rgba[j + 1] = rgba[j + 2] = g.data[i];
    rgba[j + 3] = 255;
  }
  c.getContext("2d")!.putImageData(new ImageData(rgba, g.width, g.height), 0, 0);
  return c;
}

export const recognise: Recognise = async (image) => {
  const s = await start();
  const result = await s.addJob("recognize", canvasOf(image));
  return result.data.text.trim();
};

export async function stopOcr() {
  const s = scheduler;
  scheduler = undefined;
  await (await s)?.terminate();
}
