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
import { getLocalEngine, getSuppressedLabels, getMinConfidence } from "./settings";
import { detectOpenVocabulary, getOwlStatus, getOwlError, preloadOwlVit } from "./owlvit";
import { combineDetections, type ModelDetections } from "./ensemble";
import { analyzeWithFlorence, getFlorenceStatus, preloadFlorence } from "./florence";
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
  motion: MotionReading | null;
}

let latest: AnalysisResult | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let onResult: ((r: AnalysisResult) => void) | null = null;
let lastAnalyze = 0;
let previousObjects: DetectedObject[] = [];
let analyzing = false;
const motionTracker = createMotionTracker();

const ANALYZE_INTERVAL = 900; // ms between detections
const TICK_INTERVAL = 120;
const CLOUD_INTERVAL = 4000; // ms between Nemotron calls (free tier is rate-limited)

export function getLatestAnalysis(): AnalysisResult | null {
  return latest;
}

export function startObservation(cb: (r: AnalysisResult) => void): void {
  onResult = cb; // always point the singleton loop at the newest mounted page
  // Warm the heavy local models in the background so the ensemble improves
  // itself over the first cycles; COCO-SSD answers immediately meanwhile.
  if (getLocalEngine() === "ensemble" || getLocalEngine() === "owlvit") preloadOwlVit();
  if (getLocalEngine() === "ensemble" || getLocalEngine() === "florence") preloadFlorence();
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
        const quality = assessFrame({ data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height });
        const motion = motionTracker.update({ data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height });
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
          motion,
          composites: latest?.composites ?? [],
        };
        onResult?.(latest);

        const now = Date.now();
        // Never stack model calls: heavy WASM inference blocks the UI thread.
        // Blur still gates detection, but ordinary handheld movement no longer
        // starves it — only violent motion pauses analysis.
        const interval = getLocalEngine() === "ensemble" ? 3500 : ANALYZE_INTERVAL;
        const usableMotion = motion.motion < 0.85;
        if (quality.sharp && usableMotion && !analyzing && now - lastAnalyze >= interval) {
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
          } finally {
            analyzing = false;
          }
        }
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
  // ENSEMBLE — every available model, combined by agreement
  if (getLocalEngine() === "ensemble") {
    // Ensemble models need detail: analyse a full-size frame, never the
    // 320px quality-gate thumbnail.
    const target = captureFrame(1024, 576) ?? canvas;
    const sources: ModelDetections[] = [];
    let description: string | undefined;
    const coco = await detectObjects(target);
    if (coco.objects.length) sources.push({ engine: "COCO-SSD", objects: coco.objects });
    preloadOwlVit();
    if (getOwlStatus() === "ready") {
      const owl = await detectOpenVocabulary(target, undefined, 0.05);
      if (owl.objects.length) sources.push({ engine: "OWL-ViT", objects: owl.objects });
    }
    preloadFlorence();
    if (getFlorenceStatus() === "ready") {
      const fl = await analyzeWithFlorence(target);
      if (fl.objects.length) sources.push({ engine: "Florence-2", objects: fl.objects });
      if (fl.description) description = fl.description;
    }
    if (isNemotronEnabled()) {
      try {
        const dataUri = canvasToJpegDataUri(target, 768, 576);
        const key = getNemotronKey();
        if (dataUri && key) {
          const res = await analyzeWithNemotron(dataUri, key);
          if (res.status === "ready" && res.data) {
            sources.push({
              engine: "Nemotron",
              objects: res.data.objects.map((o) => ({
                label: o.label, confidence: o.confidence, box: [0, 0, 0, 0] as [number, number, number, number], area: 0,
              })),
            });
            if (res.data.description) description = res.data.description;
          }
        }
      } catch { /* cloud failure never breaks local analysis */ }
    }

    const merged = combineDetections(sources.map((s) => ({ engine: s.engine, objects: cleanObjects(s.objects) })));
    const stable = stabilizeDetections(merged);
    const scene = classifyScene(stable);
    const relationships = deriveRelationships(stable);
    const timestamp = Date.now();
    const result: AnalysisResult = {
      timestamp, sharp: quality.sharp, objects: stable, scene, relationships, quality,
      status: "ok", ai: "ensemble", busy: false,
      engineLabel: sources.length
        ? `Ensemble · ${sources.length} model${sources.length === 1 ? "" : "s"} (${sources.map((s) => s.engine).join(" + ")})`
        : "Ensemble · loading local models…",
      description,
      frameW: target.width, frameH: target.height,
      motion: null,
      composites: deriveComposites(stable, relationships),
    };
    processSighting({ canvas: target, objects: stable, scene, timestamp, frameSharp: quality.sharp, relationships: relationships.map((r) => ({ subject: r.subject, predicate: r.predicate, object: r.object, confidence: r.confidence })) }).catch(() => {});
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
            engineLabel: "Nemotron VL 120B · NVIDIA free",
            description: analysis.description,
            motion: null,
            composites: [
              ...analysis.composites.map((c) => ({ label: c.label, evidence: c.evidence, confidence: c.confidence })),
              ...deriveComposites(objects as DetectedObject[], relationships).map((c) => ({ label: c.label, evidence: c.evidence, confidence: c.confidence })),
            ].filter((c, i, arr) => arr.findIndex((x) => x.label === c.label) === i),
          };
          // feed memory pipeline — cloud path
          processCloudSighting(canvas, analysis, timestamp).catch(() => {});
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
    const big = captureFrame(1024, 576);
    const target = big ?? canvas;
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
      objects: cleanObjects(stable),
      description: engineLabel.includes("Florence") ? florenceDescription : undefined,
      engineLabel,
      motion: null,
      composites: deriveComposites(stable, relationships),
    };

    processSighting({
      canvas: target,
      objects: cleanObjects(stable),
      scene,
      timestamp: result.timestamp,
      frameSharp: quality.sharp,
      relationships: relationships.map((r) => ({ subject: r.subject, predicate: r.predicate, object: r.object, confidence: r.confidence })),
    }).catch(() => {});

    return result;
  } catch (err: any) {
    return { ...previous, quality, status: "error", error: err?.message ?? String(err), ai: "local", busy: false, engineLabel: "TensorFlow COCO-SSD", motion: null, composites: previous.composites ?? [] };
  }
}
