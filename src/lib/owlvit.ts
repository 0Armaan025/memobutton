// Open-vocabulary local object detection with OWL-ViT (Transformers.js / ONNX).
// Unlike COCO-SSD (~80 fixed classes), this can look for ANY described object —
// wallets, keys, headphones, books, bookshelves, flowers — with no API key.
// Model: Xenova/owlvit-base-patch32, 4-bit quantized (~184MB, cached after first load).

import type { DetectedObject } from "./scene";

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

let pipelinePromise: Promise<any> | null = null;
let lastLoadAttempt = 0;
export let owlStatus: OwlStatus = "idle";
export let owlError: string | null = null;

export function getOwlStatus(): OwlStatus { return owlStatus; }
export function getOwlError(): string | null { return owlError; }

async function getPipeline() {
  if (pipelinePromise) return pipelinePromise;
  if (owlStatus === "error" && Date.now() - lastLoadAttempt < 30_000) {
    throw new Error(owlError ?? "OWL-ViT load recently failed; cooling down before retry.");
  }
  lastLoadAttempt = Date.now();
  owlStatus = "loading";
  owlError = null;
  pipelinePromise = (async () => {
    const { pipeline } = await import("@huggingface/transformers");
    const detector = await pipeline(
      "zero-shot-object-detection",
      "Xenova/owlvit-base-patch32",
      { dtype: "bnb4", device: "wasm" }
    );
    owlStatus = "ready";
    return detector;
  })().catch((err: any) => {
    owlStatus = "error";
    owlError = err?.message ?? String(err);
    pipelinePromise = null; // allow retry
    throw err;
  });
  return pipelinePromise;
}

/** Explicitly load the model now (used by Settings → Apply). Resolves when ready. */
export async function loadOwlVit(): Promise<boolean> {
  try { await getPipeline(); return owlStatus === "ready"; } catch { return false; }
}

/** Start downloading/loading the model in the background. Safe to call repeatedly. */
export function preloadOwlVit(): void {
  if (owlStatus === "ready" || owlStatus === "loading") return;
  void getPipeline().catch(() => {});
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

/** Detect any described object locally. No key, no network after first model download. */
export async function detectOpenVocabulary(
  canvas: HTMLCanvasElement,
  labels: string[] = OPEN_VOCAB_LABELS,
  minScore = 0.08
): Promise<OwlDetectResult> {
  try {
    const detector = await getPipeline();
    const raw = await detector(canvas, labels);
    const objects = normalizeOwlResults(raw ?? [], minScore);
    return { objects, status: "ready" };
  } catch (err: any) {
    return { objects: [], status: owlStatus === "error" ? "error" : "loading", error: err?.message ?? String(err) };
  }
}
