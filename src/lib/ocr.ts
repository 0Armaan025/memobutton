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
  const scale = Math.min(1, 1024 / Math.max(canvas.width, canvas.height));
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

export async function recognizeText(canvas: HTMLCanvasElement): Promise<OcrResult> {
  try {
    const worker = await getWorker();
    const input = preprocessForOcr(canvas);
    const result: any = await Promise.race([
      worker.recognize(input),
      new Promise((_resolve, reject) => setTimeout(() => reject(new Error("OCR timed out")), OCR_TIMEOUT_MS)),
    ]);
    const data = result?.data ?? result ?? {};
    const words: OcrWord[] = (Array.isArray(data.words) ? data.words : [])
      .map((w: any) => ({ text: String(w.text ?? "").trim(), confidence: Math.max(0, Math.min(1, (Number(w.confidence) || 0) / 100)) }))
      .filter((w: OcrWord) => w.text && w.confidence >= 0.25)
      .slice(0, 200);
    return {
      text: cleanOcrText(String(data.text ?? "")),
      confidence: Math.max(0, Math.min(1, (Number(data.confidence) || 0) / 100)),
      words,
      status: "ready",
    };
  } catch (err: any) {
    status = "error";
    return { text: "", confidence: 0, words: [], status: "error", error: err?.message ?? String(err) };
  }
}
