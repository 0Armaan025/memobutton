/// <reference lib="webworker" />
// Vision worker: ALL heavy ONNX inference (YOLOv10 nano/small, OWL-ViT,
// Florence-2) runs here, never on the UI thread. The main thread only
// transfers pixels in/out.
//
// transformers.js is loaded LAZILY (dynamic import) so this worker boots
// instantly for the YOLO tiers — the VLM path only pays for that ~1MB bundle
// when the user actually selects Florence/OWL.
import { loadYolo, getYoloStatus, getYoloError, detectYolo, loadYoloDeep, getYoloDeepStatus, getYoloDeepError, detectYoloDeep } from "../lib/yolov10";

type Detected = { label: string; confidence: number; box: [number, number, number, number]; area: number };

let owlDetector: any = null;
let florenceProcessor: any = null;
let florenceModel: any = null;

/** Lazy loader for the transformers.js bundle (VLM engines only). */
async function loadTransformers(): Promise<any> {
  return import("@huggingface/transformers");
}

/**
 * `navigator.gpu` can exist while `requestAdapter()` still fails (headless,
 * blocklisted drivers, software rendering). ORT/transformers.js then pick the
 * webgpu backend and die. Probe it once and hide the API when unusable so the
 * WASM path is chosen deterministically.
 */
async function ensureUsableGpu(): Promise<boolean> {
  const gpu = (self as any).navigator?.gpu;
  if (!gpu) return false;
  try {
    const adapter = await gpu.requestAdapter();
    if (adapter) return true;
  } catch { /* fall through */ }
  try {
    Object.defineProperty((self as any).navigator, "gpu", { value: undefined, configurable: true });
  } catch { /* best effort */ }
  return false;
}

function post(msg: any) { (self as any).postMessage(msg); }
function progress(engine: string, p: any) {
  post({ type: "progress", engine, data: { file: p?.file ?? "", status: p?.status ?? "init", loaded: p?.loaded ?? 0, total: p?.total ?? 0, progress: p?.progress } });
}

function normalizeOwl(raw: any[], minScore: number): Detected[] {
  return (raw ?? [])
    .filter((r) => r && typeof r.score === "number" && r.score >= minScore && r.box)
    .map((r) => {
      const x = Math.max(0, r.box.xmin), y = Math.max(0, r.box.ymin);
      const w = Math.max(1, r.box.xmax - x), h = Math.max(1, r.box.ymax - y);
      return {
        label: String(r.label ?? "unidentified object").replace(/^(a|an|the)\s+/i, "").toLowerCase(),
        confidence: Number(r.score) || 0,
        box: [x, y, w, h] as [number, number, number, number],
        area: w * h,
      };
    })
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 30);
}

async function runFlorenceTaskText(task: string, image: any, maxTokens: number, numBeams = 1): Promise<string> {
  const inputs = await florenceProcessor(image, task);
  const output = await florenceModel.generate({ ...inputs, max_new_tokens: maxTokens, do_sample: false, num_beams: numBeams });
  return florenceProcessor.batch_decode(output, { skip_special_tokens: true })[0] ?? "";
}

async function runFlorenceTask(task: string, image: any, maxTokens: number) {
  const text = await runFlorenceTaskText(task, image, maxTokens);
  return florenceProcessor.post_process_generation(text, task, [image.height, image.width]);
}

function mapFlorence(od: any, frameW: number, frameH: number): Detected[] {
  const labels = od?.labels ?? [], boxes = od?.bboxes ?? [];
  const out: Detected[] = [];
  labels.forEach((label: string, i: number) => {
    const b = boxes[i];
    if (!b || b.length < 4) return;
    const x = Math.max(0, Math.min(frameW, b[0])), y = Math.max(0, Math.min(frameH, b[1]));
    const w = Math.max(1, Math.min(frameW - x, b[2] - x)), h = Math.max(1, Math.min(frameH - y, b[3] - y));
    out.push({ label: String(label).trim().toLowerCase().replace(/^(a|an|the)\s+/i, ""), confidence: 0.78, box: [x, y, w, h], area: w * h });
  });
  return out.slice(0, 40);
}

(self as any).onmessage = async (e: MessageEvent) => {
  const m: any = e.data;
  const id = m?.id;
  try {
    if (m.type === "ping") {
      post({ id, type: "pong" });
    } else if (m.type === "init-owl") {
      if (!owlDetector) {
        const { pipeline } = await loadTransformers();
        const gpuOk = await ensureUsableGpu();
        // WebGPU can take bnb4. On WASM, bnb4/q4 both need Cast nodes for
        // dequantization which the WASM backend does not implement — uint8 is
        // the quantized variant that actually exists AND runs there.
        let lastErr: any = null;
        const attempts: Array<{ dtype: string; device: string }> = [];
        if (gpuOk) attempts.push({ dtype: "bnb4", device: "webgpu" });
        attempts.push({ dtype: "uint8", device: "wasm" });
        attempts.push({ dtype: "fp16", device: "wasm" });
        for (const attempt of attempts) {
          try {
            owlDetector = await pipeline("zero-shot-object-detection", m.model ?? "Xenova/owlvit-base-patch32", {
              dtype: attempt.dtype as any, device: attempt.device as any,
              progress_callback: (p: any) => progress("owl", p),
            });
            lastErr = null;
            break;
          } catch (err: any) { lastErr = err; }
        }
        if (!owlDetector) throw lastErr ?? new Error("OWL-ViT failed to load");
      }
      post({ id, type: "owl-ready" });
    } else if (m.type === "detect-owl") {
      if (!owlDetector) throw new Error("OWL-ViT not loaded in worker");
      const { RawImage } = await loadTransformers();
      const image = new RawImage(new Uint8ClampedArray(m.pixels), m.width, m.height, 4);
      const raw = await owlDetector(image, m.labels);
      post({ id, type: "owl-result", objects: normalizeOwl(raw ?? [], m.minScore ?? 0.08) });
    } else if (m.type === "init-yolo") {
      await loadYolo(m.device ?? "webgpu");
      if (getYoloStatus() !== "ready") throw new Error(getYoloError() ?? "YOLO failed to load");
      post({ id, type: "yolo-ready" });
    } else if (m.type === "init-yolo-deep") {
      await loadYoloDeep(m.device ?? "webgpu");
      if (getYoloDeepStatus() !== "ready") throw new Error(getYoloDeepError() ?? "YOLO deep failed to load");
      post({ id, type: "yolo-deep-ready" });
    } else if (m.type === "detect-yolo") {
      if (getYoloStatus() !== "ready") throw new Error("YOLOv10n not loaded in worker");
      const frame = { data: new Uint8ClampedArray(m.pixels), width: m.width, height: m.height };
      const boxes = await detectYolo(frame, m.width, m.height, { confThreshold: m.threshold ?? 0.2 });
      post({ id, type: "yolo-result", objects: boxes.map((b) => ({
        label: b.label,
        confidence: b.confidence,
        box: [b.box[0], b.box[1], b.box[2], b.box[3]] as [number, number, number, number],
        area: b.area,
      })) });
    } else if (m.type === "detect-yolo-deep") {
      if (getYoloDeepStatus() !== "ready") throw new Error("YOLOv10s not loaded in worker");
      const frame = { data: new Uint8ClampedArray(m.pixels), width: m.width, height: m.height };
      const boxes = await detectYoloDeep(frame, m.width, m.height, { confThreshold: m.threshold ?? 0.15 });
      post({ id, type: "yolo-deep-result", objects: boxes.map((b) => ({
        label: b.label,
        confidence: b.confidence,
        box: [b.box[0], b.box[1], b.box[2], b.box[3]] as [number, number, number, number],
        area: b.area,
      })) });
    } else if (m.type === "init-florence") {
      if (!florenceModel) {
        const { AutoProcessor, Florence2ForConditionalGeneration } = await loadTransformers();
        const MODEL = "onnx-community/Florence-2-base-ft";
        florenceProcessor = await AutoProcessor.from_pretrained(MODEL, { progress_callback: (p: any) => progress("florence", p) });
        florenceModel = await Florence2ForConditionalGeneration.from_pretrained(MODEL, {
          dtype: "q4", progress_callback: (p: any) => progress("florence", p),
        });
      }
      post({ id, type: "florence-ready" });
    } else if (m.type === "analyze-florence") {
      if (!florenceModel || !florenceProcessor) throw new Error("Florence-2 not loaded in worker");
      const { RawImage } = await loadTransformers();
      const image = new RawImage(new Uint8ClampedArray(m.pixels), m.width, m.height, 4);
      // <OD> emits one "<loc_x><loc_y><loc_w><loc_h><label>" quadruple per
      // object, so it needs far more tokens than a caption: 160 truncates the
      // list and post-processing then yields nothing.
      const wantOd = m.od !== false;
      let objects: Detected[] = [];
      let rawOd = "";
      if (wantOd) {
        const odTask = m.task ?? "<OD>";
        // Florence-2's official recipe uses beam search for the region tasks;
        // greedy decoding collapses and yields no boxes.
        const rawText = await runFlorenceTaskText(odTask, image, 1024, 3);
        const parsed = florenceProcessor.post_process_generation(
          rawText, odTask, [image.height, image.width]
        );
        objects = mapFlorence(parsed?.[odTask], m.width, m.height);
        rawOd = String(rawText ?? "").slice(0, 300);
      }
      let description = "";
      if (m.caption) {
        const cap = await runFlorenceTaskText("<MORE_DETAILED_CAPTION>", image, 256);
        description = String(cap ?? "").trim();
      }
      post({ id, type: "florence-result", objects, description, rawOd });
    }
  } catch (err: any) {
    post({ id, type: "error", error: err?.message ?? String(err) });
  }
};
