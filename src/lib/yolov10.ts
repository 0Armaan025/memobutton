// YOLOv10-nano via ONNX Runtime Web (direct). Free, no keys, no middleware.
//
// Why this: transformers.js 4.3.2 doesn't support the yolov10 model_type, so
// we drive ONNX Runtime Web directly. This also avoids the pipeline overhead.
//
// Performance: ~5-15ms inference on mobile WASM, ~2-5ms with WebGPU.
// Model: ~5MB int8, cached after first load, runs entirely on-device.

import * as ort from "onnxruntime-web";

export type YoloStatus = "idle" | "loading" | "ready" | "error";

let status: YoloStatus = "idle";
let error: string | null = null;
let session: any = null;

// Deep tier: YOLOv10-small, loaded lazily. Same architecture family, ~3x the
// parameters — measurably stronger on small/ambiguous objects (benchmarked:
// a "sports ball" went 0.30 -> 0.90 confidence vs nano at the same frame).
// It is slower, so it only runs once on a settled (static) frame, never in
// the live loop. The result is what gets stored as a memory.
let deepStatus: YoloStatus = "idle";
let deepError: string | null = null;
let deepSession: any = null;

export function getYoloStatus(): YoloStatus { return status; }
export function getYoloError(): string | null { return error; }
export function getYoloDeepStatus(): YoloStatus { return deepStatus; }
export function getYoloDeepError(): string | null { return deepError; }

/**
 * A hung model load must never leave the feed at "Loading…" forever.
 * Reject after 20s so the caller can try the other backend / report honestly.
 */
function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms}ms`)), ms);
    p.then((v) => { clearTimeout(timer); resolve(v); },
           (e) => { clearTimeout(timer); reject(e); });
  });
}

/** Probe for a *usable* WebGPU adapter, not just the API object. */
async function gpuUsable(): Promise<boolean> {
  const gpu = (self as any).navigator?.gpu;
  if (!gpu) return false;
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return false;
    // Software rasterisers (SwiftShader, llvmpipe) expose an adapter but ORT's
    // WebGPU backend fails on them, wasting a 20s timeout before WASM is tried.
    // Modern Chrome puts the adapter description on .info.
    const info: any = (adapter as any).info
      ?? (typeof (adapter as any).requestAdapterInfo === "function" ? await (adapter as any).requestAdapterInfo() : null);
    const text = [info?.vendor, info?.architecture, info?.device, info?.description].filter(Boolean).join(" ").toLowerCase();
    if (/swiftshader|llvmpipe|software/i.test(text)) return false;
    return true;
  } catch {
    return false;
  }
}


export const YOLO_INPUT_SIZE = 640;
const CONF_THRESHOLD = 0.2;
const IOU_THRESHOLD = 0.5;
// Shipped with the app and served from our own CDN. Fetching 2.6 MB from
// huggingface.co on first open took ~30s on a cold browser — long enough that
// users saw "no detection at all" and assumed it was broken. Local: <1s.
const MODEL_URL = "/models/yolov10n_int8.onnx";
const DEEP_MODEL_URL = "/models/yolov10s_int8.onnx"; // shipped locally like the live model

export const COCO_CLASSES = [
  "person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat",
  "traffic light", "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat",
  "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe", "backpack",
  "umbrella", "handbag", "tie", "suitcase", "frisbee", "skis", "snowboard", "sports ball",
  "kite", "baseball bat", "baseball glove", "skateboard", "surfboard", "tennis racket",
  "bottle", "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple",
  "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza", "donut", "cake",
  "chair", "couch", "potted plant", "bed", "dining table", "toilet", "tv", "laptop",
  "mouse", "remote", "keyboard", "cell phone", "microwave", "oven", "toaster", "sink",
  "refrigerator", "book", "clock", "vase", "scissors", "teddy bear", "hair drier",
  "toothbrush",
];

export interface YoloBox {
  label: string;
  confidence: number;
  box: [number, number, number, number]; // x, y, w, h normalized to input frame
  area: number;
}

interface TensorLike {
  data: Float32Array;
  dims: number[];
  type?: string;
}

export async function loadYolo(device: "webgpu" | "wasm" = "webgpu"): Promise<boolean> {
  if (status === "ready") return true;
  status = "loading";
  error = null;
  try {
    const executionProviders = device === "webgpu" && await gpuUsable() ? ["webgpu"] : ["wasm"];
    session = await withTimeout(ort.InferenceSession.create(MODEL_URL, { executionProviders }), 20_000, "YOLO load");
    status = "ready";
    return true;
  } catch (err: any) {
    // WebGPU may be unavailable — retry with WASM
    try {
      session = await withTimeout(ort.InferenceSession.create(MODEL_URL, { executionProviders: ["wasm"] }), 20_000, "YOLO WASM load");
      status = "ready";
      return true;
    } catch (err2: any) {
      status = "error";
      error = err2?.message ?? String(err2);
      return false;
    }
  }
}

export function preloadYolo(): void {
  if (status === "ready" || status === "loading") return;
  void loadYolo().catch(() => {});
}

/**
 * Load the deep tier (YOLOv10-small). Only worth it on a device that can spare
 * the extra download; the live loop never waits on it.
 */
export async function loadYoloDeep(device: "webgpu" | "wasm" = "webgpu"): Promise<boolean> {
  if (deepStatus === "ready") return true;
  deepStatus = "loading";
  deepError = null;
  try {
    const executionProviders = device === "webgpu" && await gpuUsable() ? ["webgpu"] : ["wasm"];
    deepSession = await withTimeout(ort.InferenceSession.create(DEEP_MODEL_URL, { executionProviders }), 20_000, "deep YOLO load");
    deepStatus = "ready";
    return true;
  } catch (err: any) {
    try {
      deepSession = await withTimeout(ort.InferenceSession.create(DEEP_MODEL_URL, { executionProviders: ["wasm"] }), 20_000, "deep YOLO WASM load");
      deepStatus = "ready";
      return true;
    } catch (err2: any) {
      deepStatus = "error";
      deepError = err2?.message ?? String(err2);
      return false;
    }
  }
}

export function preloadYoloDeep(): void {
  if (deepStatus === "ready" || deepStatus === "loading") return;
  void loadYoloDeep().catch(() => {});
}

/** Letterbox metadata: how the source maps into the 640x640 model input. */
export interface LetterboxParams {
  scale: number;      // source px -> model px factor
  padX: number;       // gray padding on the left
  padY: number;       // gray padding on the top
  srcW: number;
  srcH: number;
  dstW: number;
  dstH: number;
}

/**
 * Letterbox parameters: preserve aspect ratio, center the image, pad with 114-gray
 * (the YOLO convention). Stretching the image to a square distorts object shapes
 * and measurably hurts accuracy.
 */
export function computeLetterbox(srcW: number, srcH: number, dstW: number = YOLO_INPUT_SIZE, dstH: number = YOLO_INPUT_SIZE): LetterboxParams {
  const scale = Math.min(dstW / srcW, dstH / srcH);
  return {
    scale,
    padX: Math.round((dstW - srcW * scale) / 2),
    padY: Math.round((dstH - srcH * scale) / 2),
    srcW, srcH, dstW, dstH,
  };
}

/** Bilinear sample of the source image at device coordinates. */
function sampleBilinear(
  data: Uint8ClampedArray | number[],
  srcW: number,
  srcH: number,
  x: number,
  y: number,
  c: number
): number {
  const fx = Math.min(srcW - 1, Math.max(0, x));
  const fy = Math.min(srcH - 1, Math.max(0, y));
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(srcW - 1, x0 + 1), y1 = Math.min(srcH - 1, y0 + 1);
  const dx = fx - x0, dy = fy - y0;
  const i00 = (y0 * srcW + x0) * 4, i01 = (y0 * srcW + x1) * 4;
  const i10 = (y1 * srcW + x0) * 4, i11 = (y1 * srcW + x1) * 4;
  const v00 = data[i00 + c] ?? 0, v01 = data[i01 + c] ?? 0, v10 = data[i10 + c] ?? 0, v11 = data[i11 + c] ?? 0;
  const a = v00 * (1 - dx) + v01 * dx;
  const b = v10 * (1 - dx) + v11 * dx;
  return a * (1 - dy) + b * dy;
}

/**
 * Letterboxed model input tensor (RGB, NCHW, normalized 0-1).
 * Aspect ratio is preserved; the empty margin is filled with 114/255.
 */
export function preprocess(
  imageData: { data: Uint8ClampedArray | number[]; width: number; height: number },
  lb?: LetterboxParams
): { tensor: Float32Array; letterbox: LetterboxParams } {
  const { data, width: srcW, height: srcH } = imageData;
  const dstW = YOLO_INPUT_SIZE, dstH = YOLO_INPUT_SIZE;
  const letterbox = lb ?? computeLetterbox(srcW, srcH, dstW, dstH);
  const out = new Float32Array(3 * dstW * dstH);
  // Fill with the YOLO gray-pad value (114).
  out.fill(114 / 255);

  const { scale, padX, padY } = letterbox;

  for (let dy = 0; dy < dstH; dy++) {
    const sy = (dy - padY) / scale;
    if (sy < 0 || sy >= srcH) continue;
    const yClamped = Math.min(srcH - 1, Math.max(0, sy));
    for (let dx = 0; dx < dstW; dx++) {
      const sx = (dx - padX) / scale;
      if (sx < 0 || sx >= srcW) continue;
      const xClamped = Math.min(srcW - 1, Math.max(0, sx));
      out[dy * dstW + dx] = sampleBilinear(data, srcW, srcH, xClamped, yClamped, 0) / 255;
      out[dstW * dstH + dy * dstW + dx] = sampleBilinear(data, srcW, srcH, xClamped, yClamped, 1) / 255;
      out[dstW * dstH * 2 + dy * dstW + dx] = sampleBilinear(data, srcW, srcH, xClamped, yClamped, 2) / 255;
    }
  }
  return { tensor: out, letterbox };
}

/** Convert a model-space box [x1,y1,x2,y2] back to source-frame pixel coords. */
export function unletterboxBox(
  box: [number, number, number, number],
  lb: LetterboxParams
): [number, number, number, number] {
  const x = (box[0] - lb.padX) / lb.scale;
  const y = (box[1] - lb.padY) / lb.scale;
  const x2 = (box[2] - lb.padX) / lb.scale;
  const y2 = (box[3] - lb.padY) / lb.scale;
  return [x, y, Math.max(0, x2 - x), Math.max(0, y2 - y)];
}

/** Run inference and decode the YOLOv10 output tensor into boxes. */
/** Shared inference core for any loaded YOLO session. */
async function runInference(
  sess: any,
  frameData: { data: Uint8ClampedArray | number[]; width: number; height: number },
  originalW: number,
  originalH: number,
  conf: number,
  iouT: number
): Promise<YoloBox[]> {
  const { tensor: input, letterbox } = preprocess(frameData);
  const tensor = new ort.Tensor("float32", input, [1, 3, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE]);
  const feeds: Record<string, any> = {};
  feeds[sess.inputNames[0]] = tensor;

  const results = await sess.run(feeds);
  const outputName = sess.outputNames[0];
  const output = results[outputName] as TensorLike;

  // Decode: YOLOv10 output shape is [1, 300, 6] (x1,y1,x2,y2,conf,class) in most ONNX exports,
  // or [1, numClasses+4, 8400] for YOLOv8-style. Try the [1,300,6] v10 layout first.
  const boxes = decodeV10(output, conf, iouT);
  return boxes.map((b) => {
    const srcBox = unletterboxBox([b[0], b[1], b[2], b[3]], letterbox);
    return {
      label: COCO_CLASSES[b[5]] ?? "unknown",
      confidence: b[4],
      box: srcBox,
      area: srcBox[2] * srcBox[3],
    };
  });
}

export async function detectYolo(
  frameData: { data: Uint8ClampedArray | number[]; width: number; height: number },
  originalW: number,
  originalH: number,
  opts: { confThreshold?: number; iouThreshold?: number } = {}
): Promise<YoloBox[]> {
  if (!session || status !== "ready") throw new Error("YOLO model not loaded");
  return runInference(session, frameData, originalW, originalH,
    opts.confThreshold ?? CONF_THRESHOLD, opts.iouThreshold ?? IOU_THRESHOLD);
}

/** Deep pass: YOLOv10-small on a settled frame. Throws if not loaded. */
export async function detectYoloDeep(
  frameData: { data: Uint8ClampedArray | number[]; width: number; height: number },
  originalW: number,
  originalH: number,
  opts: { confThreshold?: number; iouThreshold?: number } = {}
): Promise<YoloBox[]> {
  if (!deepSession || deepStatus !== "ready") throw new Error("YOLO deep model not loaded");
  return runInference(deepSession, frameData, originalW, originalH,
    opts.confThreshold ?? CONF_THRESHOLD, opts.iouThreshold ?? IOU_THRESHOLD);
}

function decodeV10(output: TensorLike, conf: number, iouT: number): Array<[number, number, number, number, number, number]> {
  const data = output.data;
  const dims = output.dims;
  const numDet = dims[1] ?? 300;
  const raw: Array<[number, number, number, number, number, number]> = [];
  for (let i = 0; i < numDet; i++) {
    const c = data[i * 6 + 4] ?? 0;
    const cls = data[i * 6 + 5] ?? 0;
    if (c >= conf) {
      raw.push([data[i * 6], data[i * 6 + 1], data[i * 6 + 2], data[i * 6 + 3], c, cls]);
    }
  }
  return nms(raw, iouT);
}

function nms(boxes: Array<[number, number, number, number, number, number]>, iouT: number): Array<[number, number, number, number, number, number]> {
  boxes.sort((a, b) => b[4] - a[4]);
  const kept: typeof boxes = [];
  for (const box of boxes) {
    let keep = true;
    for (const k of kept) {
      const iou = computeIoU(box, k);
      if (iou > iouT) { keep = false; break; }
    }
    if (keep) kept.push(box);
  }
  return kept;
}

function computeIoU(a: [number, number, number, number, number, number], b: [number, number, number, number, number, number]): number {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[2], b[2]), y2 = Math.min(a[3], b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const aA = (a[2] - a[0]) * (a[3] - a[1]);
  const bA = (b[2] - b[0]) * (b[3] - b[1]);
  const union = aA + bA - inter;
  return union > 0 ? inter / union : 0;
}

/** Helper to convert a canvas into the frameData shape detectYolo expects. */
export function canvasToFrameData(canvas: HTMLCanvasElement): { data: Uint8ClampedArray; width: number; height: number } {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { data: img.data, width: canvas.width, height: canvas.height };
}
