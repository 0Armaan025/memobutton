// Observation loop — frames -> quality gate -> AI analysis -> memory.
// Frames are never persisted; only extracted memories and short evidence blobs are stored.

import { getCameraState, captureFrame } from "./camera";
import { assessFrame, type FrameQuality } from "./frames";
import { detectObjects } from "./detect";
import { classifyScene, type DetectedObject, type SceneAnalysis } from "./scene";
import { deriveRelationships, type Relationship } from "./relationships";
import { processSighting } from "./sightings";
import { processCloudSighting } from "./cloudSightings";
import { isNemotronEnabled, getNemotronKey, analyzeWithNemotron, canvasToJpegDataUri, type NemotronObject } from "./nemotron";
import { stabilizeDetections, smoothDetections } from "./stabilize";
import { createMotionTracker, type MotionReading } from "./motion";
import { getLocalEngine, getSuppressedLabels, getMinConfidence, getOcrEnabled } from "./settings";
import { detectOpenVocabulary, getOwlStatus, getOwlError } from "./owlvit";
import { combineDetections, scaleDetections, type ModelDetections } from "./ensemble";
import { recognizeText } from "./ocr";
import { enhanceCanvas } from "./enhance";
import { releaseCanvas } from "./frameLifecycle";
import { analyzeWithFlorence, getFlorenceStatus } from "./florence";
import { deriveComposites, type CompositeEntity } from "./reasoning";
import type { Sighting } from "./memory";

export interface AnalysisResult {
  timestamp: number;
  sharp: boolean;
  objects: DetectedObject[];
  scene: SceneAnalysis;
  relationships: Relationship[];
  quality: FrameQuality | null;
  status: "ok" | "blurry" | "error";
  ai: "nemotron" | "local" | "owlvit" | "florence" | "ensemble";
  engineLabel: string;
  frameW: number;
  frameH: number;
  description?: string;
  composites: CompositeEntity[];
  error?: string;
  busy: boolean;
  ocrText?: string;
  ocrWords: number;
  ocrBusy: boolean;
  enhanced: boolean;
  motion: MotionReading | null;
}

let latest: AnalysisResult | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let onResult: ((r: AnalysisResult) => void) | null = null;
let lastAnalyze = 0;
let previousObjects: DetectedObject[] = [];
let analyzing = false;
const ensembleCache = new Map<string, { objects: DetectedObject[]; at: number; description?: string }>();
let ensembleTurn = 0;
const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));
let ocrRunning = false;
let lastOcrRun = 0;
let lastOcrText: string | undefined;
let lastOcrWords = 0;
const motionTracker = createMotionTracker();

const ANALYZE_INTERVAL = 900; // ms between detections
const TICK_INTERVAL = 120;
const CLOUD_INTERVAL = 4000; // ms between Nemotron calls (free tier is rate-limited)

export function getLatestAnalysis(): AnalysisResult | null {
  return latest;
}

export function startObservation(cb: (r: AnalysisResult) => void): void {
  onResult = cb; // always point the singleton loop at the newest mounted page
  // NOTE: heavy models are NEVER auto-loaded here — WASM model loads block
  // the UI thread. Load them explicitly in Settings → Apply models.
  if (running) return;
  running = true;
  scheduleNext();
}

export function stopObservation(): void {
  running = false;
  onResult = null;
  if (timer) clearTimeout(timer);
  timer = null;
}

function scheduleNext(delay = TICK_INTERVAL) {
  if (!running) return;
  timer = setTimeout(tick, delay);
}

async function tick() {
  if (!running) return;

  const cam = getCameraState();
  if (cam.status === "active" && !cam.error) {
    const canvas = captureFrame(320, 180);
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const quality = assessFrame({ data: imageData.data, width: canvas.width, height: canvas.height });
        const motion = motionTracker.update({ data: imageData.data, width: canvas.width, height: canvas.height });
        const engine = getLocalEngine();

        latest = {
          timestamp: Date.now(),
          sharp: quality.sharp,
          objects: latest?.objects ?? [],
          scene: latest?.scene ?? { label: "…", confidence: 0, heuristic: true, details: [] },
          relationships: latest?.relationships ?? [],
          quality,
          status: quality.sharp ? "ok" : "blurry",
          ai: latest?.ai ?? (engine === "coco" ? "local" : engine),
          engineLabel: latest?.engineLabel ?? "Loading…",
          busy: analyzing,
          frameW: latest?.frameW ?? canvas.width,
          frameH: latest?.frameH ?? canvas.height,
          ocrText: latest?.ocrText ?? lastOcrText,
          ocrWords: latest?.ocrWords ?? lastOcrWords,
          ocrBusy: ocrRunning,
          enhanced: latest?.enhanced ?? false,
          motion,
          composites: latest?.composites ?? [],
        };
        onResult?.(latest);

        const now = Date.now();
        // Never stack model calls: heavy WASM inference blocks the UI thread.
        // Blur still gates detection, but ordinary handheld movement no longer
        // starves it — only violent motion pauses analysis.
        const interval = getLocalEngine() === "ensemble" ? 6000 : ANALYZE_INTERVAL;
        const usableMotion = motion.motion < 0.85;
        // Mildly blurry frames are enhanced (unsharp mask) and analysed;
        // only severe blur is skipped.
        const usableFrame = quality.sharp || quality.laplacianVariance >= 12;
        if (quality.sharp && getOcrEnabled() && !ocrRunning && now - lastOcrRun >= 7000) {
          lastOcrRun = now;
          ocrRunning = true;
          const ocrCanvas = captureFrame(1024, 576) ?? canvas;
          void recognizeText(ocrCanvas)
            .then((res) => {
              lastOcrText = res.text || undefined;
              lastOcrWords = res.words.length;
              if (latest) {
                latest = { ...latest, ocrText: lastOcrText, ocrWords: lastOcrWords, ocrBusy: false };
                onResult?.(latest);
              }
            })
            .catch(() => {})
            .finally(() => {
              ocrRunning = false;
              releaseCanvas(ocrCanvas); // temporary frame deleted after use
            });
        }
        if (usableFrame && usableMotion && !analyzing && now - lastAnalyze >= interval) {
          lastAnalyze = now;
          analyzing = true;
          try {
            const result = await runAnalysis(canvas, quality, latest);
            if (result) {
              latest = result;
              latest.motion = motion;
              latest.busy = false;
              onResult?.(result);
            }
            lastAnalyze = Date.now(); // cooldown starts when inference finishes
          } finally {
            analyzing = false;
          }
        }
        releaseCanvas(canvas); // quality thumbnail lived only in RAM
      }
    }
  }

  scheduleNext();
}

function cleanObjects(objects: DetectedObject[]): DetectedObject[] {
  const suppressed = new Set(getSuppressedLabels());
  const min = getMinConfidence();
  return objects.filter((o) => !suppressed.has(o.label.toLowerCase().trim()) && o.confidence >= min);
}

async function runAnalysis(canvas: HTMLCanvasElement, quality: FrameQuality, previous: AnalysisResult): Promise<AnalysisResult | null> {
  const enhanced = !quality.sharp && quality.laplacianVariance >= 12;
  // ENSEMBLE — every LOADED model, one heavy engine per cycle on rotation.
  // COCO-SSD runs fresh every cycle; OWL-ViT / Florence-2 / Nemotron rotate,
  // each reusing its previous detections for one cycle. Yields between models
  // so the UI stays responsive.
  if (getLocalEngine() === "ensemble") {
    const target = captureFrame(768, 432) ?? canvas;
    if (enhanced) enhanceCanvas(target);
    const byEngine = new Map<string, DetectedObject[]>();
    let description: string | undefined;

    const coco = await detectObjects(target);
    if (coco.objects.length) byEngine.set("COCO-SSD", coco.objects);
    await yieldToUi();

    const heavy: Array<{ name: string; ready: boolean; run: () => Promise<{ objects: DetectedObject[]; description?: string }> }> = [];
    if (getOwlStatus() === "ready") heavy.push({
      name: "OWL-ViT", ready: true,
      run: async () => ({ objects: (await detectOpenVocabulary(target, undefined, 0.05)).objects }),
    });
    if (getFlorenceStatus() === "ready") heavy.push({
      name: "Florence-2", ready: true,
      run: async () => { const f = await analyzeWithFlorence(target, { caption: false }); return { objects: f.objects, description: f.description || undefined }; },
    });
    if (isNemotronEnabled()) heavy.push({
      name: "Nemotron", ready: true,
      run: async () => {
        const uri = canvasToJpegDataUri(target, 768, 576);
        const key = getNemotronKey();
        if (!uri || !key) return { objects: [] };
        const res = await analyzeWithNemotron(uri, key);
        if (res.status !== "ready" || !res.data) return { objects: [] };
        return {
          objects: res.data.objects.map((o) => ({ label: o.label, confidence: o.confidence, box: [0, 0, 0, 0] as [number, number, number, number], area: 0 })),
          description: res.data.description || undefined,
        };
      },
    });

    if (heavy.length) {
      const pick = heavy[ensembleTurn % heavy.length];
      ensembleTurn += 1;
      try {
        const out = await pick.run();
        ensembleCache.set(pick.name, { objects: out.objects, at: Date.now(), description: out.description });
        if (out.description) description = out.description;
      } catch { /* keep previous cached detections for this engine */ }
      await yieldToUi();
    }
    for (const h of heavy) {
      const cached = ensembleCache.get(h.name);
      if (cached && Date.now() - cached.at < 90_000 && cached.objects.length && !byEngine.has(h.name)) {
        byEngine.set(h.name, cached.objects);
        if (!description && cached.description) description = cached.description;
      }
    }

    const sources: ModelDetections[] = [...byEngine.entries()].map(([engine, objects]) => ({ engine, objects }));
    const merged = combineDetections(sources.map((src) => ({ engine: src.engine, objects: cleanObjects(src.objects) })));
    const stable = stabilizeDetections(merged);
    previousObjects = stable;
    const scene = classifyScene(stable);
    const relationships = deriveRelationships(stable);
    const timestamp = Date.now();
    const result: AnalysisResult = {
      timestamp, sharp: quality.sharp, objects: stable, scene, relationships, quality,
      status: "ok", ai: "ensemble", busy: false,
      engineLabel: sources.length
        ? `Ensemble · ${sources.length} model${sources.length === 1 ? "" : "s"} (${sources.map((src) => src.engine).join(" + ")})`
        : "Ensemble · load models in Settings",
      description,
      frameW: target.width, frameH: target.height,
      ocrText: lastOcrText, ocrWords: lastOcrWords, ocrBusy: ocrRunning, enhanced,
      motion: null,
      composites: deriveComposites(stable, relationships),
    };
    await processSighting({ canvas: target, objects: stable, scene, timestamp, frameSharp: quality.sharp, ocrText: lastOcrText, relationships: relationships.map((r) => ({ subject: r.subject, predicate: r.predicate, object: r.object, confidence: r.confidence })) }).catch(() => {});
    releaseCanvas(target); // temporary frame deleted after use; record kept
    return result;
  }

  // cloud path (opt-in, explicit consent)
  if (isNemotronEnabled()) {
    try {
      const key = getNemotronKey();
      const dataUri = canvasToJpegDataUri(canvas, 768, 576);
      if (dataUri && key) {
        const res = await analyzeWithNemotron(dataUri, key);
        if (res.status === "ready" && res.data) {
          const analysis = res.data;
          const objects = cleanObjects(analysis.objects.map((o) => ({
            label: o.label,
            confidence: o.confidence,
            box: [0, 0, 0, 0] as [number, number, number, number], // boxes unknown; shown as scene context
            area: 0,
          })));
          const relationships = analysis.relationships.map((r) => ({
            subject: r.subject,
            predicate: r.predicate as Relationship["predicate"],
            object: r.object,
            confidence: r.confidence,
          }));
          const scene: SceneAnalysis = {
            label: analysis.scene.label,
            confidence: analysis.scene.confidence,
            heuristic: false,
            details: analysis.scene.details,
          };
          const timestamp = Date.now();
          const result: AnalysisResult = {
            timestamp,
            sharp: quality.sharp,
            objects,
            scene,
            relationships,
            quality,
            status: "ok",
            ai: "nemotron", busy: false,
            frameW: canvas.width, frameH: canvas.height,
            ocrText: lastOcrText, ocrWords: lastOcrWords, ocrBusy: ocrRunning, enhanced,
            engineLabel: "Nemotron VL 120B · NVIDIA free",
            description: analysis.description,
            motion: null,
            composites: [
              ...analysis.composites.map((c) => ({ label: c.label, evidence: c.evidence, confidence: c.confidence })),
              ...deriveComposites(objects as DetectedObject[], relationships).map((c) => ({ label: c.label, evidence: c.evidence, confidence: c.confidence })),
            ].filter((c, i, arr) => arr.findIndex((x) => x.label === c.label) === i),
          };
          // feed memory pipeline — cloud path
          await processCloudSighting(canvas, analysis, timestamp, lastOcrText).catch(() => {});
          return result;
        }
        // fall through to local on failure (rate limit, error, timeout)
      }
    } catch {
      // fall through to local
    }
  }

  // local fallback (COCO-SSD — free, on-device)
  try {
    const big = captureFrame(1280, 720);
    const target = big ?? canvas;
    if (enhanced) enhanceCanvas(target);
    let objects: DetectedObject[] = [];
    let status: "ready" | "loading" | "error" = "ready";
    let error: string | undefined;
    let engineLabel = "TensorFlow COCO-SSD · mobilenet v2";
    let florenceDescription: string | undefined;

    if (getLocalEngine() === "florence") {
      const fl = await analyzeWithFlorence(target);
      objects = fl.objects;
      florenceDescription = fl.description || undefined;
      status = fl.status === "error" ? "error" : "ready";
      error = fl.error;
      engineLabel = fl.status === "ready" ? "Florence-2 · local VLM (dense detection)"
        : fl.status === "loading" ? "Florence-2 · still loading…"
        : "Florence-2 not loaded — load in Settings";
      if (fl.status !== "ready" || !objects.length) {
        const fallback = await detectObjects(target);
        objects = fallback.objects;
        engineLabel = "TensorFlow COCO-SSD · fallback";
      }
    } else if (getLocalEngine() === "owlvit") {
      const owl = await detectOpenVocabulary(target);
      objects = owl.objects;
      status = owl.status === "error" ? "error" : "ready";
      error = owl.error;
      engineLabel = owl.status === "loading"
        ? "OWL-ViT · downloading model (~184MB, first time)"
        : owl.status === "error" ? `OWL-ViT failed — ${getOwlError() ?? "unknown"}` : "OWL-ViT · open vocabulary (local)";
      if (owl.status === "error" && !objects.length) {
        // fall back to the fast local detector so the app never goes blind
        const fallback = await detectObjects(target);
        objects = fallback.objects;
        engineLabel = "TensorFlow COCO-SSD · fallback";
      }
    } else {
      const coco = await detectObjects(target);
      objects = coco.objects;
      status = coco.status;
      error = coco.error;
    }

    // VIDEO + IMAGE fusion: run the detector on the live video thumbnail and
    // on the full captured image, then merge by agreement (rescaled boxes).
    if (target !== canvas) {
      try {
        const videoRaw = await detectObjects(canvas);
        if (videoRaw.objects.length) {
          const scaled = scaleDetections(videoRaw.objects, target.width / Math.max(canvas.width, 1), target.height / Math.max(canvas.height, 1));
          objects = combineDetections([
            { engine: "video", objects: scaled },
            { engine: "image", objects },
          ]).map((o) => ({ ...o }));
          engineLabel = `${engineLabel} · video+image fusion`;
        }
      } catch { /* fusion is best-effort */ }
      await yieldToUi();
    }

    if (status === "error" && !objects.length) {
      return { ...previous, quality, status: "error", error, ai: "local", busy: false, engineLabel, motion: null, composites: previous.composites ?? [] };
    }
    // stabilize across frames — kills jitter without a heavy tracker
    const smoothed = smoothDetections(previousObjects.length ? previousObjects : null, objects);
    const stable = stabilizeDetections(smoothed);
    previousObjects = stable;

    const scene = classifyScene(stable);
    const relationships = deriveRelationships(stable);

    const result: AnalysisResult = {
      timestamp: Date.now(),
      sharp: quality.sharp,
      scene,
      relationships,
      quality,
      status: "ok", busy: false,
      ai: getLocalEngine() === "florence" ? "florence" : getLocalEngine() === "owlvit" ? "owlvit" : "local",
      frameW: target.width, frameH: target.height,
      ocrText: lastOcrText, ocrWords: lastOcrWords, ocrBusy: ocrRunning, enhanced,
      objects: cleanObjects(stable),
      description: engineLabel.includes("Florence") ? florenceDescription : undefined,
      engineLabel,
      motion: null,
      composites: deriveComposites(stable, relationships),
    };

    await processSighting({
      canvas: target,
      ocrText: lastOcrText,
      objects: cleanObjects(stable),
      scene,
      timestamp: result.timestamp,
      frameSharp: quality.sharp,
      relationships: relationships.map((r) => ({ subject: r.subject, predicate: r.predicate, object: r.object, confidence: r.confidence })),
    }).catch(() => {});
    releaseCanvas(target); // temporary frame deleted after use; record kept

    return result;
  } catch (err: any) {
    return { ...previous, quality, status: "error", error: err?.message ?? String(err), ai: "local", busy: false, engineLabel: "TensorFlow COCO-SSD", motion: null, composites: previous.composites ?? [] };
  }
}
