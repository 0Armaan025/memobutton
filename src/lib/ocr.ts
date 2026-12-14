// On-device OCR via Tesseract.js. The worker runs locally in the browser;
// no images leave the device. First use downloads the English model (cached).

export type OcrStatus = "idle" | "loading" | "ready" | "error";

export interface OcrWord {
  text: string;
  confidence: number; // 0..1
}

export interface OcrResult {
  text: string;
  confidence: number; // 0..1
  words: OcrWord[];
  status: OcrStatus;
  error?: string;
}

let status: OcrStatus = "idle";
let workerPromise: Promise<any> | null = null;

export function getOcrStatus(): OcrStatus { return status; }

export interface RawOcrWord { text: string; confidence: number; block_num?: number; par_num?: number; line_num?: number }

export interface OcrBlockLike {
  paragraphs?: Array<{ lines?: Array<{ words?: Array<{ text: string; confidence: number }> }> }>;
}

/** Tesseract confidences arrive as 0..100 (older builds) or 0..1 — normalize to 0..100. */
export function normalizeOcrConfidence(c: number): number {
  if (!Number.isFinite(c)) return 0;
  const v = c <= 1 ? c * 100 : c;
  return Math.max(0, Math.min(100, v));
}

/** Pure: flatten Tesseract v6/v7 blocks -> paragraphs -> lines -> words. */
export function flattenOcrBlocks(blocks: OcrBlockLike[] | null | undefined): RawOcrWord[] {
  const out: RawOcrWord[] = [];
  (blocks ?? []).forEach((block, bi) => {
    (block.paragraphs ?? []).forEach((para, pi) => {
      (para.lines ?? []).forEach((line, li) => {
        for (const w of line.words ?? []) {
          out.push({ text: String(w.text ?? ""), confidence: normalizeOcrConfidence(Number(w.confidence) || 0), block_num: bi, par_num: pi, line_num: li });
        }
      });
    });
  });
  return out;
}

/** Pure: rebuild lines from confident words only (drops OCR garbage). */
export function reconstructOcrText(words: RawOcrWord[]): string {
  const lines: string[] = [];
  let currentKey = "";
  let current: string[] = [];
  const flush = () => { if (current.length) lines.push(current.join(" ")); current = []; };
  for (const w of words) {
    const t = String(w.text ?? "").trim();
    if (!t) continue;
    const key = `${w.block_num ?? 0}:${w.par_num ?? 0}:${w.line_num ?? 0}`;
    if (key !== currentKey) { flush(); currentKey = key; }
    current.push(t);
  }
  flush();
  return cleanOcrText(lines.join("\n"));
}

/** Pure: trim lines, drop empties/duplicates, cap length. */
export function cleanOcrText(raw: string): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const line of String(raw ?? "").split(/\r?\n/)) {
    const t = line.replace(/\s+/g, " ").trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(t);
  }
  return lines.join("\n").slice(0, 2000);
}

export interface RgbaFrame {
  data: Uint8ClampedArray | number[];
  width: number;
  height: number;
}

/** Pure: grayscale + mean-threshold binarization for OCR input. */
export function binarizeFrame(frame: RgbaFrame): Uint8ClampedArray {
  const { data, width, height } = frame;
  const n = width * height;
  const gray = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4] ?? 0, g = data[i * 4 + 1] ?? 0, b = data[i * 4 + 2] ?? 0;
    const v = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    gray[i] = v;
    sum += v;
  }
  const mean = n ? sum / n : 128;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < n; i++) {
    const v = gray[i] >= mean ? 255 : 0;
    out[i * 4] = v; out[i * 4 + 1] = v; out[i * 4 + 2] = v; out[i * 4 + 3] = 255;
  }
  return out;
}

function preprocessForOcr(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const tmp = document.createElement("canvas");
  const scale = Math.min(1, 800 / Math.max(canvas.width, canvas.height));
  tmp.width = Math.max(1, Math.round(canvas.width * scale));
  tmp.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = tmp.getContext("2d");
  if (!ctx) return canvas;
  ctx.drawImage(canvas, 0, 0, tmp.width, tmp.height);
  try {
    const img = ctx.getImageData(0, 0, tmp.width, tmp.height);
    img.data.set(binarizeFrame({ data: img.data, width: tmp.width, height: tmp.height }));
    ctx.putImageData(img, 0, 0);
  } catch { /* fall back to the raw copy */ }
  return tmp;
}

async function getWorker() {
  if (workerPromise) return workerPromise;
  status = "loading";
  workerPromise = (async () => {
    const mod: any = await import("tesseract.js");
    const worker = await mod.createWorker("eng");
    status = "ready";
    return worker;
  })().catch((err) => {
    status = "error";
    workerPromise = null;
    throw err;
  });
  return workerPromise;
}

const OCR_TIMEOUT_MS = 25_000;

/** Explicitly load the OCR engine (Settings button) so Live stays instant later. */
export async function preloadOcr(): Promise<boolean> {
  try { await getWorker(); return status === "ready"; } catch { return false; }
}

export async function recognizeText(canvas: HTMLCanvasElement): Promise<OcrResult> {
  try {
    const worker = await getWorker();
    const input = preprocessForOcr(canvas);
    const result: any = await Promise.race([
      // Tesseract v6/v7 returns only raw text by default — ask for blocks too.
      worker.recognize(input, {}, { text: true, blocks: true }),
      new Promise((_resolve, reject) => setTimeout(() => reject(new Error("OCR timed out")), OCR_TIMEOUT_MS)),
    ]);
    const data = result?.data ?? result ?? {};
    const flattened = flattenOcrBlocks(data.blocks);
    const legacy: RawOcrWord[] = (Array.isArray(data.words) ? data.words : []).map((w: any) => ({
      text: String(w.text ?? "").trim(),
      confidence: normalizeOcrConfidence(Number(w.confidence) || 0),
      block_num: w.block_num, par_num: w.par_num, line_num: w.line_num,
    }));
    const allWords = flattened.length ? flattened : legacy;
    const confident = allWords.filter((w) => w.text && w.confidence >= 45).slice(0, 200);
    const words: OcrWord[] = confident.map((w) => ({ text: w.text, confidence: w.confidence / 100 }));
    // Prefer confident-word reconstruction; fall back to cleaned raw text.
    const text = words.length ? reconstructOcrText(confident) : cleanOcrText(String(data.text ?? ""));
    const avg = words.length ? words.reduce((a, w) => a + w.confidence, 0) / words.length : normalizeOcrConfidence(Number(data.confidence) || 0) / 100;
    return {
      text,
      confidence: Math.max(0, Math.min(1, avg || 0)),
      words,
      status: "ready",
    };
  } catch (err: any) {
    status = "error";
    return { text: "", confidence: 0, words: [], status: "error", error: err?.message ?? String(err) };
  }
}
