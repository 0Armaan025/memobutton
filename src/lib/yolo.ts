// YOLOv10 client. Both tiers live in the VISION WORKER — the main thread only
// moves pixels and tracks load status. Nothing heavy ever runs here.

import type { DetectedObject } from "./scene";
import { callVision, canvasToTransferablePixels } from "./visionWorker";

export type YoloStatus = "idle" | "loading" | "ready" | "error";
export type YoloDetectResult = { objects: DetectedObject[]; status: YoloStatus; error?: string };

let status: YoloStatus = "idle";
let error: string | null = null;
let deepStatus: YoloStatus = "idle";
let deepError: string | null = null;

export function getYoloStatus(): YoloStatus { return status; }
export function getYoloError(): string | null { return error; }
export function getYoloDeepStatus(): YoloStatus { return deepStatus; }
export function getYoloDeepError(): string | null { return deepError; }

if (typeof window !== "undefined") {
  (window as any).__YOLO_ERROR = () => error;
}

/** Explicitly load the live model now (called on app open + Settings → Apply). */
export function loadYolo(device: "webgpu" | "wasm" = "webgpu"): Promise<boolean> {
  if (status === "ready") return Promise.resolve(true);
  status = "loading";
  error = null;
  return callVision({ type: "init-yolo", device })
    .then(() => { status = "ready"; return true; })
    .catch((err: any) => { status = "error"; error = err?.message ?? String(err); return false; });
}

/** Explicitly load the deep (small) model. Only call when the user opts in. */
export function loadYoloDeep(device: "webgpu" | "wasm" = "webgpu"): Promise<boolean> {
  if (deepStatus === "ready") return Promise.resolve(true);
  deepStatus = "loading";
  deepError = null;
  return callDeep({ type: "init-yolo-deep", device })
    .then(() => { deepStatus = "ready"; return true; })
    .catch((err: any) => { deepStatus = "error"; deepError = err?.message ?? String(err); return false; });
}

/** Start loading in the background. Safe to call repeatedly. */
export function preloadYolo(): void {
  if (status === "ready" || status === "loading") return;
  void loadYolo().catch(() => {});
}

/** Start loading the deep tier in the background. Safe to call repeatedly. */
export function preloadYoloDeep(): void {
  if (deepStatus === "ready" || deepStatus === "loading") return;
  void loadYoloDeep().catch(() => {});
}

// Everything below targets the DEDICATED deep worker, so a slow YOLOv10-small
// pass can never stall live inference.
function callDeep(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<any> {
  return callVision(msg, transfer, true);
}

/**
 * Detect objects with YOLOv10-nano in the vision worker.
 * Runs entirely off the UI thread; pixels are transferred, not copied.
 */
export async function detectWithYolo(
  canvas: HTMLCanvasElement,
  opts: { threshold?: number; minScore?: number } = {}
): Promise<YoloDetectResult> {
  if (status !== "ready") {
    return { objects: [], status: status === "idle" ? "loading" : status, error: error ?? "model not loaded" };
  }
  try {
    const { pixels, width, height } = canvasToTransferablePixels(canvas);
    const res: any = await callVision(
      { type: "detect-yolo", pixels, width, height, threshold: opts.threshold ?? 0.2, minScore: opts.minScore ?? 0.15 },
      [pixels]
    );
    return { objects: (res?.objects ?? []) as DetectedObject[], status: "ready" };
  } catch (err: any) {
    return { objects: [], status: "error", error: err?.message ?? String(err) };
  }
}

/**
 * Deep pass with YOLOv10-small. Runs on a settled frame only — it is ~2x the
 * cost of the live pass and buys measurably better small-object recall.
 */
export async function detectWithYoloDeep(
  canvas: HTMLCanvasElement,
  opts: { threshold?: number; minScore?: number } = {}
): Promise<YoloDetectResult> {
  if (deepStatus !== "ready") {
    return { objects: [], status: deepStatus === "idle" ? "loading" : deepStatus, error: deepError ?? "deep model not loaded" };
  }
  try {
    const { pixels, width, height } = canvasToTransferablePixels(canvas);
    const res: any = await callDeep(
      { type: "detect-yolo-deep", pixels, width, height, threshold: opts.threshold ?? 0.2, minScore: opts.minScore ?? 0.15 },
      [pixels]
    );
    return { objects: (res?.objects ?? []) as DetectedObject[], status: "ready" };
  } catch (err: any) {
    return { objects: [], status: "error", error: err?.message ?? String(err) };
  }
}

// Debug hook: lets a browser console (or an automated test) run either tier on
// an arbitrary canvas and inspect the raw worker result. No UI, no state change.
if (typeof window !== "undefined") {
  (window as any).__MEMO_YOLO_TEST = {
    detectWithYolo,
    detectWithYoloDeep,
    status: () => ({ nano: status, deep: deepStatus }),
    ping: () => callVision({ type: "ping" }).then((r: any) => r?.type ?? "no-reply").catch((e: any) => "error: " + (e?.message ?? e)),
  };
}