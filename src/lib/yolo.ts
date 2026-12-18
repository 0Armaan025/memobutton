// YOLOv10-nano wrapper — delegates to yolov10.ts (direct ONNX Runtime Web).
// Keeps a stable interface for the analysis pipeline.

import type { DetectedObject } from "./scene";
import { callVision, canvasToTransferablePixels } from "./visionWorker";
import {
  loadYolo as loadYoloDirect,
  getYoloStatus as getYoloStatusDirect,
  getYoloError as getYoloErrorDirect,
  preloadYolo as preloadYoloDirect,
  YOLO_INPUT_SIZE,
} from "./yolov10";

export type YoloStatus = "idle" | "loading" | "ready" | "error";
export type YoloDetectResult = { objects: DetectedObject[]; status: YoloStatus; error?: string };

export { YOLO_INPUT_SIZE, getYoloStatusDirect as getYoloStatus, getYoloErrorDirect as getYoloError, preloadYoloDirect as preloadYolo };

/** Explicitly load the model now (called on app open + Settings → Apply). */
export function loadYolo(device: "webgpu" | "wasm" = "webgpu"): Promise<boolean> {
  return loadYoloDirect(device);
}

/**
 * Detect objects with YOLOv10n in the vision worker.
 * Runs entirely off the UI thread; pixels are transferred, not copied.
 */
export async function detectWithYolo(
  canvas: HTMLCanvasElement,
  opts: { threshold?: number; minScore?: number } = {}
): Promise<YoloDetectResult> {
  const st = getYoloStatusDirect();
  if (st !== "ready") {
    return { objects: [], status: st === "idle" ? "loading" : st, error: getYoloErrorDirect() ?? "model not loaded" };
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
