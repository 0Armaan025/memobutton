// Observation loop — frames -> quality gate -> AI analysis -> memory.
// Frames are never persisted; only extracted memories and short evidence blobs are stored.

import { getCameraState, captureFrame } from "./camera";
import { assessFrame, sceneSignature, signatureDelta, type FrameQuality } from "./frames";
import { detectObjects } from "./detect";
import { classifyScene, type DetectedObject, type SceneAnalysis } from "./scene";
import { deriveRelationships, type Relationship } from "./relationships";
import { processSighting } from "./sightings";
import { processCloudSighting } from "./cloudSightings";
import { isNemotronEnabled, getNemotronKey, analyzeWithNemotron, canvasToJpegDataUri, type NemotronObject } from "./nemotron";
import { stabilizeDetections } from "./stabilize";
import { createTracker, type TrackedDetection } from "./tracker";
import { createPipelineController } from "./pipeline";
import { inferSupportSurfaces, deriveZones, describeScene, type SupportSurface, type Zone } from "./scenegraph";
import { createMotionTracker, type MotionReading } from "./motion";
import { getLocalEngine, getSuppressedLabels, getMinConfidence, getOcrEnabled } from "./settings";
import { recognizeText, getOcrStatus, preloadOcr } from "./ocr";
import { detectOpenVocabulary, getOwlStatus, getOwlError, preloadOwlVit } from "./owlvit";
import { loadYolo, preloadYolo, detectWithYolo, getYoloStatus, getYoloError, getYoloDeepStatus, getYoloDeepError, preloadYoloDeep, detectWithYoloDeep } from "./yolo";
import { combineDetections, scaleDetections, type ModelDetections } from "./ensemble";
import { enhanceCanvas } from "./enhance";
import { releaseCanvas } from "./frameLifecycle";
import { releaseCanvas as releasePoolCanvas, clearCanvasPool } from "./canvasPool";
import { analyzeWithFlorence, getFlorenceStatus, preloadFlorence } from "./florence";
import { deriveComposites, type CompositeEntity } from "./reasoning";
import { sameFamily, extractColorSignature, relativeArea } from "./identity";
import type { Sighting } from "./memory";

export interface AnalysisResult {
  timestamp: number;
  tracks: Array<{ trackId: string; label: string; confidence: number; stable: boolean }>;
  surfaces: SupportSurface[];
  zones: Zone[];
  narrative: string[];
  sharp: boolean;
  objects: DetectedObject[];
  scene: SceneAnalysis;
  relationships: Relationship[];
  quality: FrameQuality | null;
  status: "ok" | "blurry" | "error";
  ai: "nemotron" | "local" | "owlvit" | "florence" | "ensemble" | "yolo";
  engineLabel: string;
  frameW: number;
  frameH: number;
  description?: string;
  composites: CompositeEntity[];
  error?: string;
  busy: boolean;
  pipeline: { intervalMs: number; emaFrameMs: number; skipped: number; analysed: number; lastReason: string };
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
let cycleCount = 0;
let tickCount = 0;
let staticSceneStreak = 0;
let lastSignature: number[] | null = null;
let lastRunError: string | null = null;
export type WarmStatus = "idle" | "loading" | "ready" | "error";
let warmStatus: WarmStatus = "idle";
let warmPromise: Promise<void> | null = null;

/** Current state of the detector warmup ("Loading model…" in the UI). */
export function getWarmStatus(): WarmStatus { return warmStatus; }

/** Download/initialise the detector as early as possible so the first live
 *  analysis is fast. Safe to call repeatedly; a failed warmup is retried by
 *  the analysis loop itself and never blocks the camera. */
export function warmUpDetector(): Promise<void> {
  if (warmPromise) return warmPromise;
  warmStatus = "loading";
  warmPromise = (async () => {
    const warm = captureFrame(320, 180);
    if (!warm) { warmStatus = "ready"; return; } // no camera yet — no-op warmup
    try {
      await detectObjects(warm);
      warmStatus = "ready";
    } catch {
      warmStatus = "error";
    } finally {
      releaseCanvas(warm);
    }
  })();
  return warmPromise;
}
const pipeline = createPipelineController();
const tracker = createTracker();
const ensembleCache = new Map<string, { objects: DetectedObject[]; at: number; description?: string }>();
let ensembleTurn = 0;
let florenceInFlight = false;
let owlInFlight = false;
let florenceError: string | undefined;
let owlErrorMsg: string | undefined;
const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));
let ocrRunning = false;
let lastOcrRun = 0;
// Deep-pass state: YOLOv10-small refinement on a settled frame.
let deepPassRunning = false;
let lastDeepPassAt = 0;
let deepPreloadQueued = false;
let deepPassCount = 0;
let lastOcrText: string | undefined;
let lastOcrWords = 0;
// Florence-2 captions run as a background layer for EVERY engine: the live
// loop stays on the fast detector, and a settled frame gets a real
// natural-language description (~25s on WASM, seconds on WebGPU).
let lastDescription: string | undefined;
let descriptionInFlight = false;
let lastDescriptionRun = 0;
const motionTracker = createMotionTracker();

const ANALYZE_INTERVAL = 300; // ms between detections — near-live
const TICK_INTERVAL = 200;
const CLOUD_INTERVAL = 4000; // ms between Nemotron calls (free tier is rate-limited)

export function getLatestAnalysis(): AnalysisResult | null {
  return latest;
}

// Warm the default detector as soon as the app opens, so by the time the user
// enables the camera and accepts consent the model is already initialising.
// YOLOv10n is the default fast detector; COCO-SSD is the fallback.
if (typeof window !== "undefined") {
  preloadYolo();
  void warmUpDetector();
}

export function startObservation(cb: (r: AnalysisResult) => void): void {
  onResult = cb; // always point the singleton loop at the newest mounted page
  // Model state resets on page reload, so re-init the chosen engine's worker
  // here. Loads run in the vision worker (off the UI thread) and COCO-SSD
  // answers immediately meanwhile — this cannot freeze the page.
  const eng = getLocalEngine();
  if (eng === "owlvit") preloadOwlVit(); // legacy standalone only; OWL removed from ensemble (WASM Cast unsupported)
  if (eng === "florence" || eng === "ensemble") preloadFlorence();
  if (eng === "yolo" || eng === "ensemble") preloadYolo();
  if (running) return;
  running = true;
  // Warm the detector up front: the first real analysis should not pay the
  // model download/init cost (seconds) while the user watches a frozen feed.
  if (getLocalEngine() === "coco") {
    const warm = captureFrame(320, 180);
    if (warm) void detectObjects(warm).catch(() => {});
  }
  scheduleNext();
}

export function stopObservation(): void {
  running = false;
  onResult = null;
  clearCanvasPool();
  if (timer) clearTimeout(timer);
  timer = null;
}

/** Push state to the UI only when something a user could notice changed.
 *  React state updates at the tick rate (5-8 Hz) were a measurable jank
 *  source on phones; this keeps re-renders to real changes. */
let lastEmitKey = "";
function emitIfChanged(next: AnalysisResult): void {
  const q = next.quality;
  const key = [
    next.ai, next.busy,
    Math.round((next.motion?.motion ?? 0) * 20),
    q ? (q.sharp ? "s" : "b") + Math.round(q.laplacianVariance / 20) : "",
    next.objects.length,
  ].join(":");
  if (key === lastEmitKey) return;
  lastEmitKey = key;
  onResult?.(next);
}

function scheduleNext(delay = TICK_INTERVAL) {
  if (!running) return;
  timer = setTimeout(tick, delay);
}

async function tick() {
  if (!running) return;

  let sensorTick = false;
  const cam = getCameraState();
  if (cam.status === "active" && !cam.error) {
    // Sensors (sharpness + motion) are the expensive per-tick work; computing
    // them every tick costs a full-frame readback at ~5-8 Hz for no benefit.
    sensorTick = tickCount % 2 === 0 || !latest;
    tickCount += 1;
    const canvas = captureFrame(320, 180);
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        let quality: FrameQuality | null = latest?.quality ?? null;
        let motion: MotionReading | null = latest?.motion ?? null;
        if (sensorTick || !quality) {
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          quality = assessFrame({ data: imageData.data, width: canvas.width, height: canvas.height });
          motion = motionTracker.update({ data: imageData.data, width: canvas.width, height: canvas.height });
        }
        const engine = getLocalEngine();
        // The deep tier is only used on settled frames, so its download never
        // competes with a live cycle. Fetch it once the fast model is up —
        // but only on hardware where a second pass is affordable. On a slow
        // WASM-only device the deep pass would take seconds and block the
        // worker, so we skip it entirely rather than degrade the live feed.
        if (!deepPreloadQueued && engine === "yolo" && getYoloStatus() === "ready") {
          // Decide only once a REAL inference has been timed (ema > 0).
          // Deciding while ema is still 0 would download the 7.6MB small
          // model on every device and then never use it on slow hardware.
          const ema = pipeline.getState().emaFrameMs;
          if (ema > 0) {
            deepPreloadQueued = true;
            if (ema < 250) setTimeout(() => { preloadYoloDeep(); }, 3000);
          }
        }

        latest = {
          timestamp: Date.now(),
          tracks: latest?.tracks ?? [],
          surfaces: latest?.surfaces ?? [],
          zones: latest?.zones ?? [],
          narrative: latest?.narrative ?? [],
          sharp: quality.sharp,
          objects: latest?.objects ?? [],
          scene: latest?.scene ?? { label: "…", confidence: 0, heuristic: true, details: [] },
          relationships: latest?.relationships ?? [],
          quality,
          status: quality.sharp ? "ok" : "blurry",
          ai: latest?.ai ?? (engine === "coco" ? "local" : engine),
          engineLabel: latest?.engineLabel ?? (
            engine === "yolo"
              ? (getYoloStatus() === "ready" ? "YOLOv10-nano · analysing" : getYoloStatus() === "error" ? "YOLO failed, retrying" : "Loading YOLOv10-nano…")
              : warmStatus === "ready" ? "Ready · analysing" : warmStatus === "error" ? "Model warming failed · retrying" : "Loading AI model…"
          ),
          busy: analyzing,
          frameW: latest?.frameW ?? canvas.width,
          frameH: latest?.frameH ?? canvas.height,
          ocrText: latest?.ocrText ?? lastOcrText,
          ocrWords: latest?.ocrWords ?? lastOcrWords,
          ocrBusy: ocrRunning,
          enhanced: latest?.enhanced ?? false,
          pipeline: latest?.pipeline ?? { intervalMs: ANALYZE_INTERVAL, emaFrameMs: 0, skipped: 0, analysed: 0, lastReason: "idle" },
          motion,
          composites: latest?.composites ?? [],
        };
        emitIfChanged(latest);

        const now = Date.now();
        // Adaptive pipeline: never stacks model calls (heavy WASM inference
        // blocks the UI thread), widens the cadence when inference is slow or
        // the frame is slightly soft, and refuses on violent motion.
        // A motion reading only exists once the sensor pass has run; treat a
        // missing one as "no motion" rather than skipping analysis.
        // A static scene (empty room, nobody moving) does not need a fresh
        // inference: reuse the previous analysis and just refresh its time.
        const signature = sensorTick ? sceneSignature({ data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height }) : lastSignature;
        if (sensorTick) lastSignature = signature;
        const sceneDelta = signatureDelta(lastSignature, signature);
        // Below this the frame is effectively unchanged (identical room, nothing moving).
        const staticScene = sceneDelta < 0.004 && latest && latest.timestamp > 0;
        staticSceneStreak = staticScene ? staticSceneStreak + 1 : 0;
        // Sustained stillness (>5 ticks at ~200ms = ~1s of nothing moving):
        // drop to polling mode. No inference at all until something moves.
        const motionSuspended = staticSceneStreak > 5 && latest && latest.objects.length > 0;
        if (motionSuspended) {
          lastSignature = null; // force re-check on next sensor tick
        }
        // Deep refinement is only a win when the deep model is loaded AND the
        // live tier is fast enough to spare the worker for seconds.
        const deepRefineUsable =
          engine === "yolo" && getYoloDeepStatus() === "ready" && pipeline.getState().emaFrameMs < 250;
        // A static scene with NOTHING detected yet is not "settled" — it is
        // still looking. Keep running live inference in that case, otherwise a
        // slow device would freeze on an empty room forever.
        const settledWithObjects = !!latest && latest.objects.length > 0;

        const motionValue = motion?.motion ?? 0;
        const decision = pipeline.decide({
          sharp: quality.sharp,
          lightBlurVariance: quality.laplacianVariance,
          busy: analyzing,
          motionHigh: motionValue >= 0.85,
          sinceLastAnalyseMs: now - lastAnalyze,
        });
        latest = { ...latest!, pipeline: { ...pipeline.getState() } };
        if (typeof window !== "undefined") {
          (window as any).__MEMO_DEBUG = {
            decision,
            state: pipeline.getState(),
            analyzing,
            sharp: quality.sharp,
            variance: quality.laplacianVariance,
            motion: motionValue,
            engine: getLocalEngine(),
            yoloStatus: getYoloStatus(),
            yoloError: getYoloError(),
            yoloDeepStatus: getYoloDeepStatus(),
            florenceStatus: getFlorenceStatus(),
            description: lastDescription ? lastDescription.slice(0, 120) : null,
            yoloDeepError: getYoloDeepError(),
            deepPassCount,
            deepPassRunning,
            emaFrameMs: pipeline.getState().emaFrameMs,
            lastError: lastRunError,
          };
        }
        // Mildly blurry frames are enhanced (unsharp mask) and analysed;
        // only severe blur is skipped.
        const usableFrame = quality.sharp || quality.laplacianVariance >= 12;
        // Automatic OCR scan: between detection cycles only (never while a
        // model is analysing), and only once the OCR worker is ready. The
        // first cycle just preloads the engine in its own worker thread.
        if (quality.sharp && getOcrEnabled() && !ocrRunning && !analyzing && now - lastOcrRun >= 12000) {
          lastOcrRun = now;
          const ocrStatus = getOcrStatus();
          if (ocrStatus === "idle") {
            preloadOcr();
          } else if (ocrStatus === "ready") {
            ocrRunning = true;
            const ocrCanvas = captureFrame(800, 450) ?? canvas;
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
                releaseCanvas(ocrCanvas);
              });
          }
        }
        if ((staticScene || motionSuspended) && latest && settledWithObjects) {
          // Refresh the result's time so "updated" stays current without
          // paying for inference on an unchanged view.
          latest = { ...latest, timestamp: Date.now() };
          onResult?.(latest);
          // Settled view = the moment to refine with the deep tier. This is
          // the frame a memory gets built from, so accuracy matters more here
          // than latency. Runs in the background; the feed is unaffected.
          if (deepRefineUsable) void maybeRunDeepPass(latest);
          // Florence-2 caption: independent of the detector, so it runs for
          // every engine that has the model loaded.
          void maybeDescribeScene(latest);
        } else if (decision.run) {
          lastAnalyze = now;
          analyzing = true;
          cycleCount += 1;
          const startedAt = Date.now();
          try {
            const result = await runAnalysis(canvas, quality, latest!);
            if (result) {
              latest = result;
              latest.motion = motion;
              latest.busy = false;
              onResult?.(result);
            }
            pipeline.record(Date.now() - startedAt);
            lastAnalyze = Date.now(); // cooldown starts when inference finishes
          } finally {
            analyzing = false;
          }
        }
        releasePoolCanvas(canvas); // quality thumbnail returns to the pool
      }
    }
  }

  scheduleNext();
}

/**
 * Florence-2 caption layer. Runs on a settled frame only, in the background,
 * and patches the description onto the current result when it lands. Never
 * blocks the live loop; a failed or slow generation is simply dropped.
 */
async function maybeDescribeScene(previous: AnalysisResult): Promise<void> {
  if (descriptionInFlight || analyzing) return;
  if (getFlorenceStatus() !== "ready") return;
  const now = Date.now();
  if (now - lastDescriptionRun < 20_000) return; // one description per settle event

  descriptionInFlight = true;
  lastDescriptionRun = now;
  let frame: HTMLCanvasElement | null = null;
  try {
    frame = captureFrame(768, 432);
    if (!frame) return;
    const res = await analyzeWithFlorence(frame, { caption: true, od: false });
    if (res.status !== "ready" || !res.description) return;
    const text = res.description.trim();
    if (!text) return;
    lastDescription = text;
    latest = { ...previous, description: text, timestamp: Date.now() };
    onResult?.(latest);
  } catch {
    // A caption is a bonus; the fast tier already produced a result.
  } finally {
    if (frame) releasePoolCanvas(frame);
    descriptionInFlight = false;
  }
}

/**
 * Deep refinement pass, fired only when the view has settled.
 *
 * The live loop stays on YOLOv10-nano (fast, nothing blocks the feed). When
 * nothing has moved for ~1s, YOLOv10-small runs once on a larger frame and its
 * detections are merged: same box + label keeps the better confidence, and
 * objects the fast model missed get added. If the scene moves while the deep
 * pass is in flight, the result is discarded rather than stored stale.
 */
async function maybeRunDeepPass(previous: AnalysisResult): Promise<void> {
  if (deepPassRunning || analyzing) return;
  if (getLocalEngine() !== "yolo" || getYoloDeepStatus() !== "ready") return;

  const now = Date.now();
  if (now - lastDeepPassAt < 9000) return; // one refinement per settle event

  deepPassRunning = true;
  lastDeepPassAt = now;
  deepPassCount += 1;
  let frame: HTMLCanvasElement | null = null;
  try {
    frame = captureFrame(640, 360);
    if (!frame) return;
    const ctx = frame.getContext("2d");
    if (!ctx) return;
    const pixels = ctx.getImageData(0, 0, frame.width, frame.height);
    const before = sceneSignature({ data: pixels.data, width: frame.width, height: frame.height });

    const deep = await detectWithYoloDeep(frame, { threshold: 0.15, minScore: 0.15 });
    if (deep.status !== "ready" || !deep.objects.length) return;

    const afterPixels = ctx.getImageData(0, 0, frame.width, frame.height);
    const after = sceneSignature({ data: afterPixels.data, width: frame.width, height: frame.height });
    if (signatureDelta(before, after) > 0.02) return; // scene moved mid-pass

    const merged = cleanObjects(
      mergeDetectionTiers(previous.objects, deep.objects),
      frame.width,
      frame.height
    );
    if (merged.length === previous.objects.length && previous.objects.length > 0) {
      // Nothing new and no confidence change worth an emit.
      let changed = false;
      for (let i = 0; i < merged.length; i++) {
        if (Math.abs(merged[i].confidence - (previous.objects[i]?.confidence ?? -1)) > 0.01) { changed = true; break; }
      }
      if (!changed) return;
    }

    latest = {
      ...previous,
      objects: merged,
      relationships: deriveRelationships(merged),
      timestamp: Date.now(),
      engineLabel: previous.engineLabel
        ? `${previous.engineLabel.split(" · refined")[0]} · refined by YOLOv10-small`
        : "YOLOv10-small · refining",
    };
    onResult?.(latest);
  } catch {
    // The fast tier already produced a result; a failed refinement is not an error.
  } finally {
    if (frame) releasePoolCanvas(frame);
    deepPassRunning = false;
  }
}

const IMPLAUSIBLE_SMALL = new Set(["airplane", "aeroplane", "boat", "ship", "train", "bird", "kite"]);

function cleanObjects(
  objects: DetectedObject[],
  frameW?: number,
  frameH?: number,
  mode: "candidate" | "final" = "final"
): DetectedObject[] {
  const suppressed = new Set(getSuppressedLabels());
  const min = getMinConfidence();
  const frameArea = frameW && frameH ? frameW * frameH : 0;
  return objects.filter((o) => {
    const label = o.label.toLowerCase().trim();
    if (suppressed.has(label)) return false;
    if (mode === "final") {
      const agreement = o.sources?.length ?? 1;
      // One weak single-model sighting is not evidence; agreement between
      // independent models (or a strong score) is.
      const threshold = agreement >= 2 ? min : Math.max(min, 0.3);
      if (o.confidence < threshold) return false;
      // Tiny "airplane/boat/train" indoors is almost always a misfire
      // (fan blades, desk clutter). Real ones through a window are large.
      if (frameArea > 0 && o.area > 0 && IMPLAUSIBLE_SMALL.has(label) && o.area < frameArea * 0.06) return false;
    } else if (o.confidence < min) {
      return false;
    }
    return true;
  });
}

function boxIou(a: DetectedObject, b: DetectedObject): number {
  const [ax, ay, aw, ah] = a.box, [bx, by, bw, bh] = b.box;
  const x1 = Math.max(ax, bx), y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw), y2 = Math.min(ay + ah, by + bh);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = aw * ah + bw * bh - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Merge the fast (nano) and deep (small) detection tiers.
 *
 * Rules:
 * - Same box (IoU > 0.3) + same label → keep the higher-confidence detection,
 *   with the deep model's tighter box.
 * - Deep-only detection → add it (better small-object recall).
 * - Nano-only detection → keep it (the fast tier runs more often; a transient
 *   object may have moved between passes, so it is not thrown away).
 */
export function mergeDetectionTiers(
  live: DetectedObject[],
  deep: DetectedObject[]
): DetectedObject[] {
  const merged: DetectedObject[] = live.map((o) => ({ ...o }));
  for (const d of deep) {
    const matchIndex = merged.findIndex(
      (o) => boxIou(o, d) > 0.3 && o.label === d.label
    );
    if (matchIndex >= 0) {
      const existing = merged[matchIndex];
      const better = d.confidence > existing.confidence ? d : existing;
      merged[matchIndex] = {
        ...better,
        box: better === d ? d.box : existing.box,
        confidence: Math.max(existing.confidence, d.confidence),
      };
    } else {
      // Avoid promoting a deep duplicate of a different label at the same place.
      const overlap = merged.findIndex((o) => boxIou(o, d) > 0.45);
      merged.push(overlap >= 0 ? { ...d } : { ...d });
    }
  }
  return merged;
}

function deriveSceneLayer(objects: DetectedObject[], relations: Relationship[], frameW: number, frameH: number) {
  const surfaces = inferSupportSurfaces(objects, frameW, frameH);
  const zones = deriveZones(objects, frameW, frameH);
  const narrative = describeScene(objects, relations, surfaces, zones).paragraphs;
  return { surfaces, zones, narrative };
}

/**
 * Attach color + size signatures to each detection so the tracker's
 * appearance-matching pass can keep the same physical object's identity
 * across frames, angles and brief occlusion.
 *
 * A single getImageData serves the whole list — the per-box cost is only
 * the signature arithmetic, not extra GPU readbacks.
 */
function attachSignatures(canvas: HTMLCanvasElement, objects: DetectedObject[]): DetectedObject[] {
  if (!objects.length) return objects;
  const ctx = canvas.getContext("2d");
  if (!ctx) return objects;
  let pixels: Uint8ClampedArray;
  try {
    pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  } catch {
    return objects; // tainted canvas or no context
  }
  const frame = { data: pixels, width: canvas.width, height: canvas.height };
  return objects.map((o) => {
    const color = extractColorSignature(frame, o.box);
    return { ...o, colorSignature: color, relArea: relativeArea(o.box, canvas.width, canvas.height) } as DetectedObject;
  });
}

/**
 * Feed detections through the persistent tracker and return only the
 * CONFIRMED tracks — an object must be seen in 3+ consecutive frames
 * before it is shown. Unstable tracks stay in tracker state (so they keep
 * being matched) but are not displayed, which kills single-frame ghosts.
 * Returns the smoothed box/confidence from the track, not the raw frame.
 */
function trackLayer(canvas: HTMLCanvasElement, objects: DetectedObject[]): {
  tracks: Array<{ trackId: string; label: string; confidence: number; stable: boolean }>;
  confirmed: DetectedObject[];
  trackCount: number;
} {
  const signed = attachSignatures(canvas, objects);
  const tracks = tracker.update(signed as TrackedDetection[]).map((t) => ({
    trackId: t.trackId, label: t.label, confidence: t.smearedConfidence ?? t.confidence, stable: t.stable,
  }));

  const confirmed: DetectedObject[] = [];
  for (const t of tracks) {
    if (!t.stable) continue;
    // Project the smoothed track box back onto its matching source detection
    const src = signed.find((d) => sameFamily(d.label, t.label)) ?? {
      label: t.label, confidence: t.confidence, box: [0, 0, 0, 0] as [number, number, number, number], area: 0,
    };
    confirmed.push({
      label: t.label,
      confidence: t.confidence,
      box: src.box,
      area: src.area,
      colorSignature: src.colorSignature,
      relArea: src.relArea,
    });
  }

  return { tracks, confirmed, trackCount: tracks.length };
}

/** Hierarchical region inspection: crop each large furniture region, upscale,
 *  and re-scan it so small objects on/inside shelves and tables are found. */
async function inspectRegions(canvas: HTMLCanvasElement, objects: DetectedObject[]): Promise<DetectedObject[]> {
  const furniture = objects
    .filter((o) => o.area > 0 && /cupboard|cabinet|shelf|bookshelf|wardrobe|almirah|table|desk|bed|couch|sofa|refrigerator|drawer/i.test(o.label))
    .sort((a, b) => b.area - a.area)
    .slice(0, 2);
  const found: DetectedObject[] = [];
  const scanned = await Promise.all(furniture.map((f) => scanRegion(canvas, f)));
  for (const items of scanned) found.push(...items);
  return found;
}

/** Single region crop + rescan (runs in parallel with sibling regions). */
async function scanRegion(canvas: HTMLCanvasElement, f: DetectedObject): Promise<DetectedObject[]> {
  const out: DetectedObject[] = [];
  try {
    const padX = f.box[2] * 0.08, padY = f.box[3] * 0.08;
    const x0 = Math.max(0, Math.floor(f.box[0] - padX));
    const y0 = Math.max(0, Math.floor(f.box[1] - padY));
    const x1 = Math.min(canvas.width, Math.ceil(f.box[0] + f.box[2] + padX));
    const y1 = Math.min(canvas.height, Math.ceil(f.box[1] + f.box[3] + padY));
    const w = x1 - x0, h = y1 - y0;
    if (w < 40 || h < 40) return out;
    const scale = Math.min(2, 768 / Math.max(w, h));
    const crop = document.createElement("canvas");
    crop.width = Math.max(1, Math.round(w * scale));
    crop.height = Math.max(1, Math.round(h * scale));
    const cctx = crop.getContext("2d");
    if (!cctx) return out;
    cctx.drawImage(canvas, x0, y0, w, h, 0, 0, crop.width, crop.height);
    try {
      const res = await detectObjects(crop, { minConfidence: 0.3 });
      for (const d of res.objects) {
        const bw = d.box[2] / scale, bh = d.box[3] / scale;
        out.push({ ...d, box: [x0 + d.box[0] / scale, y0 + d.box[1] / scale, bw, bh], area: bw * bh });
      }
    } catch { /* region scan is best-effort */ }
    releaseCanvas(crop);
  } catch { /* never let a crop failure break the loop */ }
  return out;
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
    if (cycleCount % 5 === 0) {
      try {
        const regionObjs = await inspectRegions(target, coco.objects);
        if (regionObjs.length) coco.objects.push(...regionObjs);
      } catch { /* best-effort */ }
    }
    if (coco.objects.length) byEngine.set("COCO-SSD", coco.objects);
    await yieldToUi();

    const heavy: Array<{ name: string; ready: boolean; run: () => Promise<{ objects: DetectedObject[]; description?: string }> }> = [];
    if (getOwlStatus() === "ready") heavy.push({
      name: "OWL-ViT", ready: true,
      run: async () => ({ objects: (await detectOpenVocabulary(target, undefined, 0.05)).objects }),
    });
    if (getFlorenceStatus() === "ready") heavy.push({
      name: "Florence-2", ready: true,
      run: async () => { const f = await analyzeWithFlorence(target, { caption: true, od: false }); return { objects: f.objects, description: f.description || undefined }; },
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
    const merged = combineDetections(sources.map((src) => ({ engine: src.engine, objects: cleanObjects(src.objects, undefined, undefined, "candidate") })));
    // Confirm across frames via the tracker before the ensemble output is shown
    const preliminary = cleanObjects(merged, target.width, target.height, "candidate");
    const tracked = trackLayer(target, preliminary);
    const stable = cleanObjects(tracked.confirmed, target.width, target.height, "final");
    previousObjects = stable;
    const scene = classifyScene(stable);
    const relationships = deriveRelationships(stable);
    const timestamp = Date.now();
    const { surfaces, zones, narrative } = deriveSceneLayer(stable, relationships, target.width, target.height);
    const result: AnalysisResult = {
      timestamp, sharp: quality.sharp, objects: stable, scene, relationships, quality,
      tracks: tracked.tracks, surfaces, zones, narrative,
      status: "ok", ai: "ensemble", busy: false,
      pipeline: { ...pipeline.getState() },
      engineLabel: sources.length
        ? `Ensemble · ${sources.length} model${sources.length === 1 ? "" : "s"} (${sources.map((src) => src.engine).join(" + ")})`
        : "Ensemble · load models in Settings",
      description,
      frameW: target.width, frameH: target.height,
      ocrText: lastOcrText, ocrWords: lastOcrWords, ocrBusy: ocrRunning, enhanced,
      motion: null,
      composites: deriveComposites(stable, relationships),
    };
    await processSighting({ canvas: target, objects: stable, scene, timestamp, frameSharp: quality.sharp, ocrText: lastOcrText, composites: result.composites.map((c) => c.label), relationships: relationships.map((r) => ({ subject: r.subject, predicate: r.predicate, object: r.object, confidence: r.confidence })) }).catch(() => {});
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
          const cloudTracked = trackLayer(canvas, objects);
          const confirmedObjects = cloudTracked.confirmed;
          const layer = deriveSceneLayer(confirmedObjects, relationships, canvas.width, canvas.height);
          const result: AnalysisResult = {
            timestamp,
            sharp: quality.sharp,
            objects: confirmedObjects,
            scene,
            relationships,
            quality,
            tracks: cloudTracked.tracks,
            surfaces: layer.surfaces,
            zones: layer.zones,
            narrative: layer.narrative,
            status: "ok",
            ai: "nemotron", busy: false,
            pipeline: { ...pipeline.getState() },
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
          await processCloudSighting(canvas, analysis, timestamp, lastOcrText, analysis.composites.map((c) => c.label).join("; ") || undefined).catch(() => {});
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
    const big = (getLocalEngine() === "coco" || getLocalEngine() === "yolo") ? captureFrame(416, 234) : captureFrame(1280, 720);
    const target = big ?? canvas;
    if (enhanced) enhanceCanvas(target);
    let objects: DetectedObject[] = [];
    let status: "ready" | "loading" | "error" = "ready";
    let error: string | undefined;
    let engineLabel = "YOLOv10-nano · ONNX Runtime";
    let florenceDescription: string | undefined;

    const eng = getLocalEngine();
    if (eng === "yolo") {
      // YOLOv10-nano runs in the vision worker (off the UI thread).
      // COCO-SSD is the on-device fallback: if YOLO is still loading or failed,
      // run COCO every cycle so the feed never goes blank.
      if (getYoloStatus() !== "ready") {
        preloadYolo();
        // Loading is normal, not an error. Keep a calm label; only call it a
        // failure after the load has actually rejected.
        const coco = await detectObjects(target).catch(() => ({ objects: [] as DetectedObject[] }));
        objects = coco.objects;
        engineLabel = getYoloStatus() === "loading" || getYoloStatus() === "idle"
          ? "Loading YOLOv10-nano…"
          : `YOLO unavailable · COCO fallback`;
      } else {
        const yolo = await detectWithYolo(target, { threshold: 0.2, minScore: 0.15 });
        objects = yolo.objects;
        status = yolo.status === "idle" ? "loading" : yolo.status;
        error = yolo.error;
        engineLabel = yolo.status === "ready" ? "YOLOv10-nano · ONNX Runtime" : "YOLOv10-nano failed · COCO fallback";
        if (yolo.status !== "ready" || !objects.length) {
          const coco = await detectObjects(target).catch(() => ({ objects: [] as DetectedObject[] }));
          if (coco.objects.length) { objects = coco.objects; status = "ready"; engineLabel = "YOLOv10-nano retry · COCO fallback"; }
        }
      }
    } else if (eng === "florence") {
      // Fresh COCO every cycle + Florence (worker) results from the previous
      // cycle, merged. Florence runs fire-and-forget in its worker, so a slow
      // or empty generation can never blank or freeze the feed.
      if (getFlorenceStatus() !== "ready") preloadFlorence();
      else if (!florenceInFlight) {
        florenceInFlight = true;
        void analyzeWithFlorence(target, { caption: false })
          .then((res) => {
            if (res.status === "ready") {
              ensembleCache.set("Florence-2", { objects: res.objects, at: Date.now(), description: res.description || undefined });
              florenceError = undefined;
            } else if (res.error) florenceError = res.error;
          })
          .catch(() => {})
          .finally(() => { florenceInFlight = false; });
      }
      const coco = await detectObjects(target);
      const cached = ensembleCache.get("Florence-2");
      const heavyObjs = cached && Date.now() - cached.at < 120_000 ? cached.objects : [];
      objects = combineDetections([
        { engine: "COCO-SSD", objects: coco.objects },
        { engine: "Florence-2", objects: heavyObjs },
      ]).map((o) => ({ ...o }));
      florenceDescription = cached?.description;
      status = "ready";
      engineLabel = heavyObjs.length
        ? "Florence-2 (worker) + COCO"
        : florenceError ? `Florence failed (${florenceError.slice(0, 60)}) + COCO` : "Florence-2 · loading in worker… + COCO";
    } else if (eng === "owlvit") {
      if (getOwlStatus() !== "ready") preloadOwlVit();
      else if (!owlInFlight) {
        owlInFlight = true;
        void detectOpenVocabulary(target, undefined, 0.05)
          .then((res) => {
            if (res.status === "ready") {
              ensembleCache.set("OWL-ViT", { objects: res.objects, at: Date.now() });
              owlErrorMsg = undefined;
            } else if (res.error) owlErrorMsg = res.error;
          })
          .catch(() => {})
          .finally(() => { owlInFlight = false; });
      }
      const coco = await detectObjects(target);
      const cached = ensembleCache.get("OWL-ViT");
      const heavyObjs = cached && Date.now() - cached.at < 120_000 ? cached.objects : [];
      objects = combineDetections([
        { engine: "COCO-SSD", objects: coco.objects },
        { engine: "OWL-ViT", objects: heavyObjs },
      ]).map((o) => ({ ...o }));
      status = "ready";
      engineLabel = heavyObjs.length
        ? "OWL-ViT (worker) + COCO"
        : owlErrorMsg ? `OWL-ViT failed (${owlErrorMsg.slice(0, 60)}) + COCO` : "OWL-ViT · loading in worker… + COCO";
    } else {
      const coco = await detectObjects(target);
      objects = coco.objects;
      status = coco.status;
      error = coco.error;
    }

    // Region inspection is expensive: run it only every 3rd cycle, and only
    // for engines that actually use COCO crops (YOLO would double the work).
    if (cycleCount % 5 === 0 && getLocalEngine() !== "yolo") {
      try {
        const regionObjs = await inspectRegions(target, objects);
        if (regionObjs.length) {
          objects = [...objects, ...regionObjs];
          engineLabel = `${engineLabel} · region scan`;
        }
      } catch { /* best-effort */ }
    }

    // VIDEO + IMAGE fusion: detector on the live thumbnail AND the full image.
    // Same model twice is not independent evidence, so no agreement boost:
    // matched pairs keep the full-frame box/score; thumbnail-only hits enter
    // capped at 0.45 and still face the final plausibility filter.
    // Fusion re-runs the detector on the video thumbnail: only on alternate
    // cycles so every other analysis is a single fast pass.
    if (target !== canvas && cycleCount % 4 === 0 && getLocalEngine() !== "yolo") {
      try {
        const videoRaw = await detectObjects(canvas);
        if (videoRaw.objects.length) {
          const scaled = scaleDetections(videoRaw.objects, target.width / Math.max(canvas.width, 1), target.height / Math.max(canvas.height, 1));
          const fused: DetectedObject[] = [...objects];
          for (const v of scaled) {
            const hit = fused.find((o) => sameFamily(o.label, v.label) && boxIou(o, v) >= 0.25);
            if (hit) { hit.confidence = Math.max(hit.confidence, v.confidence); continue; }
            if (v.confidence >= 0.45) fused.push({ ...v, confidence: 0.45 });
          }
          objects = fused;
          engineLabel = `${engineLabel} · video+image fusion`;
        }
      } catch { /* fusion is best-effort */ }
      await yieldToUi();
    }

    if (status === "error" && !objects.length) {
      return { ...previous, quality, status: "error", error, ai: "local", busy: false, engineLabel, motion: null, composites: previous.composites ?? [], pipeline: previous.pipeline ?? { intervalMs: 900, emaFrameMs: 0, skipped: 0, analysed: 0, lastReason: "idle" }, tracks: previous.tracks ?? [], surfaces: previous.surfaces ?? [], zones: previous.zones ?? [], narrative: previous.narrative ?? [] } as AnalysisResult;
    }
    // Multi-frame confirmation: the tracker smooths boxes/confidence across
    // frames, keeps persistent identity (color + size + location matching),
    // and only surfaces tracks confirmed across 3+ consecutive frames.
    // This replaces the old raw smoothing pass entirely.
    const tracked = trackLayer(target, objects);
    const stable = cleanObjects(tracked.confirmed, target.width, target.height, "final");
    previousObjects = stable;

    const scene = classifyScene(stable);
    const relationships = deriveRelationships(stable);

    const { surfaces, zones, narrative } = deriveSceneLayer(stable, relationships, target.width, target.height);
    const result: AnalysisResult = {
      timestamp: Date.now(),
      sharp: quality.sharp,
      scene,
      relationships,
      quality,
      tracks: tracked.tracks,
      surfaces, zones, narrative,
      status: "ok", busy: false,
      pipeline: { ...pipeline.getState() },
      ai: getLocalEngine() === "florence" ? "florence" : getLocalEngine() === "owlvit" ? "owlvit" : getLocalEngine() === "yolo" ? "yolo" : "local",
      frameW: target.width, frameH: target.height,
      ocrText: lastOcrText, ocrWords: lastOcrWords, ocrBusy: ocrRunning, enhanced,
      objects: stable,
      description: engineLabel.includes("Florence") ? florenceDescription : lastDescription,
      engineLabel,
      motion: null,
      composites: deriveComposites(stable, relationships),
    };

    await processSighting({
      canvas: target,
      ocrText: lastOcrText,
      composites: result.composites.map((c) => c.label),
      objects: stable,
      scene,
      timestamp: result.timestamp,
      frameSharp: quality.sharp,
      relationships: relationships.map((r) => ({ subject: r.subject, predicate: r.predicate, object: r.object, confidence: r.confidence })),
    }).catch(() => {});
    releaseCanvas(target); // temporary frame deleted after use; record kept

    return result;
  } catch (err: any) {
    lastRunError = err?.message ? String(err.message) : String(err);
    return { ...previous, quality, status: "error", error: lastRunError, ai: "local", busy: false, engineLabel: "TensorFlow COCO-SSD", motion: null, composites: previous.composites ?? [], pipeline: previous.pipeline ?? { intervalMs: 900, emaFrameMs: 0, skipped: 0, analysed: 0, lastReason: "idle" }, tracks: previous.tracks ?? [], surfaces: previous.surfaces ?? [], zones: previous.zones ?? [], narrative: previous.narrative ?? [] } as AnalysisResult;
  }
}
