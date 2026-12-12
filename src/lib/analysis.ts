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
import type { Sighting } from "./memory";

export interface AnalysisResult {
  timestamp: number;
  sharp: boolean;
  objects: DetectedObject[];
  scene: SceneAnalysis;
  relationships: Relationship[];
  quality: FrameQuality | null;
  status: "ok" | "blurry" | "error";
  ai: "nemotron" | "local";
  description?: string;
  error?: string;
  motion: MotionReading | null;
}

let latest: AnalysisResult | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let onResult: ((r: AnalysisResult) => void) | null = null;
let lastAnalyze = 0;
let previousObjects: DetectedObject[] = [];
const motionTracker = createMotionTracker();

const ANALYZE_INTERVAL = 900; // ms between detections
const TICK_INTERVAL = 120;
const CLOUD_INTERVAL = 4000; // ms between Nemotron calls (free tier is rate-limited)

export function getLatestAnalysis(): AnalysisResult | null {
  return latest;
}

export function startObservation(cb: (r: AnalysisResult) => void): void {
  if (running) return;
  running = true;
  onResult = cb;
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

        latest = {
          timestamp: Date.now(),
          sharp: quality.sharp,
          objects: latest?.objects ?? [],
          scene: latest?.scene ?? { label: "…", confidence: 0, heuristic: true, details: [] },
          relationships: latest?.relationships ?? [],
          quality,
          status: quality.sharp ? "ok" : "blurry",
          ai: latest?.ai ?? "local",
          motion,
        };
        onResult?.(latest);

        const now = Date.now();
        if (quality.sharp && now - lastAnalyze >= ANALYZE_INTERVAL) {
          lastAnalyze = now;
          const result = await runAnalysis(canvas, quality, latest);
          if (result) {
            latest = result;
            onResult?.(result);
          }
        }
      }
    }
  }

  scheduleNext();
}

async function runAnalysis(canvas: HTMLCanvasElement, quality: FrameQuality, previous: AnalysisResult): Promise<AnalysisResult | null> {
  // cloud path (opt-in, explicit consent)
  if (isNemotronEnabled()) {
    try {
      const key = getNemotronKey();
      const dataUri = canvasToJpegDataUri(canvas, 768, 576);
      if (dataUri && key) {
        const res = await analyzeWithNemotron(dataUri, key);
        if (res.status === "ready" && res.data) {
          const analysis = res.data;
          const objects = analysis.objects.map((o) => ({
            label: o.label,
            confidence: o.confidence,
            box: [0, 0, 0, 0] as [number, number, number, number], // boxes unknown; shown as scene context
            area: 0,
          }));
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
            ai: "nemotron",
            description: analysis.description,
            motion: null,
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
    const { objects, status, error } = await detectObjects(target);
    if (status === "error" && !objects.length) {
      return { ...previous, quality, status: "error", error, ai: "local", motion: null };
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
      objects: stable,
      scene,
      relationships,
      quality,
      status: "ok",
      ai: "local",
      motion: null,
    };

    processSighting({
      canvas: target,
      objects: stable,
      scene,
      timestamp: result.timestamp,
      frameSharp: quality.sharp,
      relationships: relationships.map((r) => ({ subject: r.subject, predicate: r.predicate, object: r.object, confidence: r.confidence })),
    }).catch(() => {});

    return result;
  } catch (err: any) {
    return { ...previous, quality, status: "error", error: err?.message ?? String(err), ai: "local", motion: null };
  }
}
