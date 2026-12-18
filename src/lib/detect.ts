// On-device object detection via TensorFlow.js COCO-SSD. Free, no keys.
// Model is lazily loaded and cached; the detector is injectable for tests.

import type { DetectedObject } from "./scene";

export interface DetectOptions {
  minConfidence?: number;
}

export interface DetectedObjectRaw {
  label: string;
  confidence: number;
  bbox: [number, number, number, number]; // x,y,w,h
}

// Minimal interface so tests can inject a fake detector.
export interface ObjectDetector {
  detect(canvas: HTMLCanvasElement | ImageDataLike): Promise<DetectedObjectRaw[]>;
}

export interface ImageDataLike {
  // A canvas-like object with the methods the detector needs.
  getContext?(...args: any[]): any;
  width?: number;
  height?: number;
}

let modelPromise: Promise<any> | null = null;
let modelName = "lite_mobilenet_v2";

// A model fetch that never settles (blocked CDN, stalled connection) would
// otherwise wedge the whole observation loop on a shared cached promise.
const MODEL_LOAD_TIMEOUT_MS = 25_000;

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export function getModelName(): string {
  return modelName;
}

async function getModel() {
  if (modelPromise) return modelPromise;
  modelPromise = withTimeout((async () => {
    const tf = await import("@tensorflow/tfjs-core");
    await import("@tensorflow/tfjs-backend-webgl"); // registers the webgl backend
    await tf.ready();
    const cocoSsd = await import("@tensorflow-models/coco-ssd");
    // Low-power phones get the lite model so inference never starves the UI.
    // Phones/tablets (touch) take the fast lite model; the extra accuracy of
    // mobilenet_v2 costs roughly 2-3x the inference time on a mid-range phone.
    const isMobile = (navigator as any).maxTouchPoints > 1 || /Mobi|Android|iPhone/i.test(navigator.userAgent);
    const cores = (navigator as any).hardwareConcurrency ?? 8;
    const preferred = isMobile || cores <= 4 ? "lite_mobilenet_v2" : "mobilenet_v2";
    try {
      const model = await cocoSsd.load({ base: preferred as any });
      modelName = preferred;
      return model;
    } catch {
      const model = await cocoSsd.load({ base: "lite_mobilenet_v2" });
      modelName = "lite_mobilenet_v2";
      return model;
    }
  })(), MODEL_LOAD_TIMEOUT_MS, "COCO-SSD model load").catch((err) => {
    // Drop the failed promise so a later call can retry instead of hanging
    // on a cached rejection.
    modelPromise = null;
    throw err;
  });
  return modelPromise;
}

const DEFAULT_MIN = 0.18;

export async function detectObjects(
  canvas: HTMLCanvasElement,
  opts: DetectOptions = {},
  detector?: ObjectDetector
): Promise<{ objects: DetectedObject[]; status: "ready" | "loading" | "error"; error?: string }> {
  const min = opts.minConfidence ?? DEFAULT_MIN;
  try {
    let raw: DetectedObjectRaw[];
    if (detector) {
      raw = await detector.detect(canvas);
    } else {
      const model = await getModel();
      // COCO-SSD defaults to just 20 boxes above 0.5 — ask for low-score,
      // high-count candidates and filter afterwards instead.
      const results = await model.detect(canvas, 40, 0.1);
      raw = results.map((r: any) => ({
        label: r.class,
        confidence: r.score,
        bbox: [r.bbox[0], r.bbox[1], r.bbox[2], r.bbox[3]],
      }));
    }
    const objects = raw
      .filter((r) => Number.isFinite(r.confidence) && r.confidence >= min)
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 40)
      .map((r) => ({
        label: r.label.toLowerCase(),
        confidence: r.confidence,
        box: [r.bbox[0], r.bbox[1], r.bbox[2], r.bbox[3]] as [number, number, number, number],
        area: r.bbox[2] * r.bbox[3],
      }));
    return { objects, status: "ready" };
  } catch (err: any) {
    return { objects: [], status: "error", error: err?.message ?? String(err) };
  }
}
