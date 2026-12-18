// Florence-2 (Microsoft) — local vision-language model, the strongest free
// on-device engine available here. Dense object detection WITH boxes,
// detailed captions, phrase grounding, OCR. Quantized ~103MB, cached.
// Loading is explicit: the user gives it time, then analysis starts.

import type { DetectedObject } from "./scene";
import { callVision, canvasToTransferablePixels, onVisionProgress } from "./visionWorker";

export type FlorenceStatus = "idle" | "loading" | "ready" | "error";
export type FlorenceProgress = { file: string; loaded: number; total: number; status: string; progress?: number };

let status: FlorenceStatus = "idle";
let error: string | null = null;
let progress: FlorenceProgress | null = null;
let loadPromise: Promise<boolean> | null = null;
let lastLoadAttempt = 0;

export function getFlorenceStatus(): FlorenceStatus { return status; }
export function getFlorenceError(): string | null { return error; }
export function getFlorenceProgress(): FlorenceProgress | null { return progress; }

type ProgressFn = (p: FlorenceProgress) => void;

/** Load Florence-2 inside the vision worker (never blocks the UI thread). */
export function loadFlorence(onProgress?: ProgressFn): Promise<boolean> {
  if (status === "ready") return Promise.resolve(true);
  if (loadPromise) return loadPromise;
  lastLoadAttempt = Date.now();
  status = "loading";
  error = null;
  progress = null;
  const off = onVisionProgress((ev) => {
    if (ev.engine !== "florence") return;
    progress = { file: ev.data.file, loaded: ev.data.loaded, total: ev.data.total, status: ev.data.status, progress: ev.data.progress };
    onProgress?.(progress);
  });
  loadPromise = callVision({ type: "init-florence" })
    .then(() => { status = "ready"; return true; })
    .catch((err: any) => { status = "error"; error = err?.message ?? String(err); return false; })
    .finally(() => { off(); loadPromise = null; });
  return loadPromise;
}

/** Start loading in the background without awaiting. Safe to call repeatedly. */
export function preloadFlorence(): void {
  if (status === "ready" || status === "loading") return;
  if (status === "error" && Date.now() - lastLoadAttempt < 60_000) return;
  void loadFlorence().catch(() => {});
}

// ---- pure result mapping (testable) ----
export interface FlorenceOdResult { labels: string[]; bboxes: Array<[number, number, number, number]> }

export function mapFlorenceObjects(od: FlorenceOdResult | null | undefined, frameW: number, frameH: number): DetectedObject[] {
  if (!od || !Array.isArray(od.labels) || !Array.isArray(od.bboxes)) return [];
  return od.labels
    .map((label, i) => {
      const b = od.bboxes[i];
      if (!b || b.length < 4) return null;
      // Florence outputs absolute pixel coordinates [xmin, ymin, xmax, ymax]
      const x = Math.max(0, Math.min(frameW, b[0]));
      const y = Math.max(0, Math.min(frameH, b[1]));
      const w = Math.max(1, Math.min(frameW - x, b[2] - x));
      const h = Math.max(1, Math.min(frameH - y, b[3] - y));
      return {
        label: String(label).trim().toLowerCase().replace(/^(a|an|the)\s+/i, ""),
        confidence: 0.78, // Florence does not emit calibrated scores — honest fixed value
        box: [x, y, w, h] as [number, number, number, number],
        area: w * h,
      };
    })
    .filter((o): o is DetectedObject => !!o)
    .slice(0, 40);
}

export interface FlorenceAnalysis {
  objects: DetectedObject[];
  description: string;
  status: "ready" | "error" | "loading";
  error?: string;
}

/** Full local analysis in the vision worker: dense detection (+ optional caption). */
export async function analyzeWithFlorence(canvas: HTMLCanvasElement, opts: { caption?: boolean; od?: boolean } = {}): Promise<FlorenceAnalysis> {
  if (status !== "ready") {
    return { objects: [], description: "", status: status === "loading" ? "loading" : "error", error: "Model not loaded yet — press Apply in Settings" };
  }
  try {
    const { pixels, width, height } = canvasToTransferablePixels(canvas);
    const res: any = await callVision(
      { type: "analyze-florence", pixels, width, height, caption: opts.caption !== false, od: opts.od !== false },
      [pixels]
    );
    return {
      objects: (res?.objects ?? []) as DetectedObject[],
      description: String(res?.description ?? ""),
      status: "ready",
    };
  } catch (err: any) {
    status = "error";
    error = err?.message ?? String(err);
    return { objects: [], description: "", status: "error", error: error ?? undefined };
  }
}

// Debug hook: load/run the Florence-2 tier from a console or test.
if (typeof window !== "undefined") {
  (window as any).__MEMO_FLORENCE = {
    load: () => loadFlorence(),
    analyze: (canvas: HTMLCanvasElement, opts?: { caption?: boolean }) => analyzeWithFlorence(canvas, opts),
    status: () => status,
    error: () => error,
  };
}
