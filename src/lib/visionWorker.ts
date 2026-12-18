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
// The deep (YOLOv10-small) tier gets its OWN worker instance: two ONNX
// sessions in one worker deadlock in the WASM runtime, and a slow deep pass
// must never be able to stall the live inference queue.
let deepWorker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const listeners = new Set<ProgressListener>();

export function onVisionProgress(fn: ProgressListener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function attachHandlers(w: Worker): void {
  w.onmessage = (e: MessageEvent) => {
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
  w.onerror = (e: any) => {
    const err = new Error(e?.message ?? "vision worker crashed");
    for (const [, entry] of pending) entry.reject(err);
    pending.clear();
  };
}

function createWorker(): Worker {
  // Classic (non-module) worker on purpose: the webpack 5 runtime this bundle
  // uses loads its split chunks with importScripts(), which only exists in
  // classic workers. A module worker throws "importScripts is not defined"
  // during evaluation and the worker never answers a single message.
  const w = new Worker(new URL("../workers/vision.worker.ts", import.meta.url));
  attachHandlers(w);
  return w;
}

export function getVisionWorker(): Worker {
  if (worker) return worker;
  worker = createWorker();
  return worker;
}

/** Separate worker for the deep tier. Never used by the live loop. */
export function getDeepVisionWorker(): Worker {
  if (deepWorker) return deepWorker;
  deepWorker = createWorker();
  return deepWorker;
}

export function callVision<T = any>(
  msg: Record<string, unknown>,
  transfer: Transferable[] = [],
  deep = false
): Promise<T> {
  const w = deep ? getDeepVisionWorker() : getVisionWorker();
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
