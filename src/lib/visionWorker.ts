// Main-thread client for the vision Web Worker. All heavy ONNX inference
// (OWL-ViT, Florence-2) happens off-thread; this module only moves pixels.

export interface VisionProgressEvent {
  engine: string;
  data: { file: string; status: string; loaded: number; total: number; progress?: number };
}

export type YoloInitOptions = {
  device?: "webgpu" | "wasm";
};

export type YoloDetectOptions = {
  threshold?: number;
  minScore?: number;
};

type ProgressListener = (event: VisionProgressEvent) => void;

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const listeners = new Set<ProgressListener>();

export function onVisionProgress(fn: ProgressListener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function getVisionWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("../workers/vision.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent) => {
    const m: any = e.data;
    if (m?.type === "progress") {
      for (const fn of listeners) fn(m);
      return;
    }
    const entry = pending.get(m?.id);
    if (!entry) return;
    pending.delete(m.id);
    if (m.type === "error") entry.reject(new Error(m.error ?? "vision worker error"));
    else entry.resolve(m);
  };
  worker.onerror = (e: any) => {
    const err = new Error(e?.message ?? "vision worker crashed");
    for (const [, entry] of pending) entry.reject(err);
    pending.clear();
    worker = null;
  };
  return worker;
}

export function callVision<T = any>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
  const w = getVisionWorker();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...msg, id }, transfer);
  });
}

/** Copy a canvas's pixels into a transferable ArrayBuffer. */
export function canvasToTransferablePixels(canvas: HTMLCanvasElement): { pixels: ArrayBuffer; width: number; height: number } {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas context unavailable");
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const copy = new Uint8ClampedArray(img.data);
  return { pixels: copy.buffer as ArrayBuffer, width: canvas.width, height: canvas.height };
}
