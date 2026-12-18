// Open-vocabulary local object detection with OWL-ViT (Transformers.js / ONNX).
// Unlike COCO-SSD (~80 fixed classes), this can look for ANY described object —
// wallets, keys, headphones, books, bookshelves, flowers — with no API key.
// Model: Xenova/owlvit-base-patch32, 4-bit quantized (~184MB, cached after first load).

import type { DetectedObject } from "./scene";
import { callVision, canvasToTransferablePixels, onVisionProgress } from "./visionWorker";

export type OwlStatus = "idle" | "loading" | "ready" | "error";

// Rich query set covering the PRD's personal belongings, furniture,
// decorations and small accessories. Phrases work better than bare nouns.
export const OPEN_VOCAB_LABELS: string[] = [
  "a wallet", "a leather purse", "a set of keys", "a key ring", "a mobile phone", "a smartphone",
  "a laptop", "a tablet", "a charger", "a charging cable", "earbuds", "headphones", "a watch",
  "a water bottle", "a cup", "a mug", "a glass", "a book", "a stack of books", "a notebook",
  "a pen", "a pencil", "a pair of shoes", "socks", "a shirt", "a jacket", "a pair of trousers",
  "a handbag", "a backpack", "a suitcase", "a pillow", "a blanket", "a bed", "a sofa",
  "a dining table", "a study desk", "a chair", "a stool", "a bookshelf with books", "a bookcase",
  "a cupboard", "a cabinet", "a wardrobe", "a drawer", "a side table", "a shelf",
  "flowers", "a flower arrangement", "a vase", "a door with flowers attached", "a mirror",
  "decorative lights", "a photo frame", "wall photo frames", "a bowl of fruit", "an apple",
  "a plate", "a remote control", "a pair of glasses", "a umbrella", "a toy", "a tool",
];

let loadPromise: Promise<boolean> | null = null;
let lastLoadAttempt = 0;
export let owlStatus: OwlStatus = "idle";
export let owlError: string | null = null;
export let owlProgress: { file: string; loaded: number; total: number; progress?: number } | null = null;

export function getOwlStatus(): OwlStatus { return owlStatus; }
export function getOwlError(): string | null { return owlError; }
export function getOwlProgress() { return owlProgress; }

/** Load OWL-ViT inside the vision worker (never blocks the UI thread). */
export function loadOwlVit(onProgress?: (p: any) => void): Promise<boolean> {
  if (owlStatus === "ready") return Promise.resolve(true);
  if (loadPromise) return loadPromise;
  if (owlStatus === "error" && Date.now() - lastLoadAttempt < 30_000) return Promise.resolve(false);
  lastLoadAttempt = Date.now();
  owlStatus = "loading";
  owlError = null;
  const off = onVisionProgress((ev) => {
    if (ev.engine !== "owl") return;
    owlProgress = ev.data;
    onProgress?.(ev.data);
  });
  loadPromise = callVision({ type: "init-owl" })
    .then(() => { owlStatus = "ready"; return true; })
    .catch((err: any) => { owlStatus = "error"; owlError = err?.message ?? String(err); return false; })
    .finally(() => { off(); loadPromise = null; });
  return loadPromise;
}

/** Start loading in the background. Safe to call repeatedly. */
export function preloadOwlVit(): void {
  if (owlStatus === "ready" || owlStatus === "loading") return;
  void loadOwlVit().catch(() => {});
}

export interface OwlRawResult { score: number; label: string; box: { xmin: number; ymin: number; xmax: number; ymax: number } }

/** Pure mapping from Transformers.js output to DetectedObject — testable. */
export function normalizeOwlResults(raw: OwlRawResult[] | null | undefined, minScore = 0.08): DetectedObject[] {
  return (raw ?? [])
    .filter((r) => r && typeof r.score === "number" && r.score >= minScore && r.box)
    .map((r) => {
      const x = Math.max(0, r.box.xmin);
      const y = Math.max(0, r.box.ymin);
      const w = Math.max(1, r.box.xmax - x);
      const h = Math.max(1, r.box.ymax - y);
      const label = String(r.label ?? "unidentified object").replace(/^(a|an|the)\s+/i, "").toLowerCase();
      return { label, confidence: r.score, box: [x, y, w, h] as [number, number, number, number], area: w * h };
    })
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 30);
}

export interface OwlDetectResult {
  objects: DetectedObject[];
  status: OwlStatus;
  error?: string;
}

/** Detect any described object locally (in the vision worker). No key needed. */
export async function detectOpenVocabulary(
  canvas: HTMLCanvasElement,
  labels: string[] = OPEN_VOCAB_LABELS,
  minScore = 0.08
): Promise<OwlDetectResult> {
  if (owlStatus !== "ready") {
    return { objects: [], status: owlStatus === "loading" ? "loading" : "error", error: owlError ?? "OWL-ViT not loaded — press Apply in Settings" };
  }
  try {
    const { pixels, width, height } = canvasToTransferablePixels(canvas);
    const res: any = await callVision({ type: "detect-owl", pixels, width, height, labels, minScore }, [pixels]);
    return { objects: (res?.objects ?? []) as DetectedObject[], status: "ready" };
  } catch (err: any) {
    owlStatus = "error";
    owlError = err?.message ?? String(err);
    return { objects: [], status: "error", error: owlError ?? undefined };
  }
}

// Debug hook: load/inspect/run the open-vocabulary tier from a console or test.
if (typeof window !== "undefined") {
  (window as any).__MEMO_OWL = {
    load: (onProgress?: any) => loadOwlVit(onProgress),
    detect: (canvas: HTMLCanvasElement, labels?: string[], minScore?: number) =>
      detectOpenVocabulary(canvas, labels, minScore),
    status: () => owlStatus,
    error: () => owlError,
    progress: () => owlProgress,
  };
}
