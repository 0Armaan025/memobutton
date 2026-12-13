// Florence-2 (Microsoft) — local vision-language model, the strongest free
// on-device engine available here. Dense object detection WITH boxes,
// detailed captions, phrase grounding, OCR. Quantized ~103MB, cached.
// Loading is explicit: the user gives it time, then analysis starts.

import type { DetectedObject } from "./scene";

export type FlorenceStatus = "idle" | "loading" | "ready" | "error";
export type FlorenceProgress = { file: string; loaded: number; total: number; status: string; progress?: number };

let status: FlorenceStatus = "idle";
let error: string | null = null;
let progress: FlorenceProgress | null = null;
let modulesPromise: Promise<{ AutoProcessor: any; Florence2ForConditionalGeneration: any; RawImage: any }> | null = null;
let loadPromise: Promise<boolean> | null = null;
let lastLoadAttempt = 0;
let processor: any = null;
let model: any = null;

export function getFlorenceStatus(): FlorenceStatus { return status; }
export function getFlorenceError(): string | null { return error; }
export function getFlorenceProgress(): FlorenceProgress | null { return progress; }

type ProgressFn = (p: FlorenceProgress) => void;

async function getModules() {
  if (!modulesPromise) {
    modulesPromise = import("@huggingface/transformers").then((m) => ({
      AutoProcessor: m.AutoProcessor,
      Florence2ForConditionalGeneration: m.Florence2ForConditionalGeneration,
      RawImage: m.RawImage,
    }));
  }
  return modulesPromise;
}

/** Explicit model load with progress. Concurrent callers share one load. */
export function loadFlorence(onProgress?: ProgressFn): Promise<boolean> {
  if (status === "ready") return Promise.resolve(true);
  if (loadPromise) return loadPromise;
  lastLoadAttempt = Date.now();
  status = "loading";
  error = null;
  progress = null;
  loadPromise = (async () => {
    try {
      const MODEL = "onnx-community/Florence-2-base-ft";
      const cb = (p: any) => {
        if (p?.status === "progress" && p.file) {
          progress = { file: p.file, loaded: p.loaded ?? 0, total: p.total ?? 0, status: p.status, progress: p.progress };
          onProgress?.(progress);
        } else {
          progress = { file: p?.file ?? "", loaded: p?.loaded ?? 0, total: p?.total ?? 0, status: p?.status ?? "init" };
          onProgress?.(progress);
        }
      };
      const { AutoProcessor, Florence2ForConditionalGeneration } = await getModules();
      processor = await AutoProcessor.from_pretrained(MODEL, { progress_callback: cb });
      model = await Florence2ForConditionalGeneration.from_pretrained(MODEL, { dtype: "q4", progress_callback: cb });
      status = "ready";
      return true;
    } catch (err: any) {
      status = "error";
      error = err?.message ?? String(err);
      return false;
    } finally {
      loadPromise = null;
    }
  })();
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

async function runTask(task: string, canvas: HTMLCanvasElement, maxTokens = 160) {
  if (!processor || !model) throw new Error("Florence model not loaded");
  const { RawImage } = await getModules();
  const image = RawImage.fromCanvas(canvas);
  const inputs = await processor(image, task);
  const output = await model.generate({
    ...inputs,
    max_new_tokens: maxTokens,
    do_sample: false,
    num_beams: 1,
  });
  const text = processor.batch_decode(output, { skip_special_tokens: true })[0] ?? "";
  return { text, parsed: processor.post_process_generation(text, task, [image.height, image.width]) };
}

/** Full local analysis: dense detection + minute-detail caption. */
export async function analyzeWithFlorence(canvas: HTMLCanvasElement, opts: { caption?: boolean } = {}): Promise<FlorenceAnalysis> {
  if (status !== "ready" || !processor || !model) {
    return { objects: [], description: "", status: status === "loading" ? "loading" : "error", error: "Model not loaded yet" };
  }
  try {
    // sequential: WASM generation is not safe to interleave on one model
    const od = await runTask("<OD>", canvas);
    const detected = mapFlorenceObjects(od.parsed?.["<OD>"], canvas.width, canvas.height);
    let description = "";
    if (opts.caption !== false) {
      const cap = await runTask("<MORE_DETAILED_CAPTION>", canvas, 192);
      description = String(cap.parsed?.["<MORE_DETAILED_CAPTION>"] ?? cap.text ?? "").trim();
    }
    return { objects: detected, description, status: "ready" };
  } catch (err: any) {
    return { objects: [], description: "", status: "error", error: err?.message ?? String(err) };
  }
}
