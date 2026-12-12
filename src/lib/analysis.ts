// Observation loop — frames -> quality gate -> detection -> scene -> memory.
// Frames are never persisted; only extracted memories and short evidence blobs are stored.

import { getCameraState, captureFrame } from "./camera";
import { assessFrame, type FrameQuality } from "./frames";
import { detectObjects } from "./detect";
import { classifyScene, type DetectedObject, type SceneAnalysis } from "./scene";
import { deriveRelationships, type Relationship } from "./relationships";
import { processSighting } from "./sightings";
import type { Sighting } from "./memory";

export interface AnalysisResult {
  timestamp: number;
  sharp: boolean;
  objects: DetectedObject[];
  scene: SceneAnalysis;
  relationships: Relationship[];
  quality: FrameQuality | null;
  status: "ok" | "blurry" | "error";
  error?: string;
}

let latest: AnalysisResult | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let onResult: ((r: AnalysisResult) => void) | null = null;
let lastAnalyze = 0;

const ANALYZE_INTERVAL = 900; // ms between detections
const TICK_INTERVAL = 120;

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
        latest = {
          timestamp: Date.now(),
          sharp: quality.sharp,
          objects: latest?.objects ?? [],
          scene: latest?.scene ?? { label: "…", confidence: 0, heuristic: true, details: [] },
          relationships: latest?.relationships ?? [],
          quality,
          status: quality.sharp ? "ok" : "blurry",
        };
        onResult?.(latest);

        // run detection only on sharp frames, no more often than the interval allows
        const now = Date.now();
        if (quality.sharp && now - lastAnalyze >= ANALYZE_INTERVAL) {
          lastAnalyze = now;
          // detection runs on a larger frame (better object estimates)
          const big = captureFrame(1024, 576);
          if (big) {
            const result = await runAnalysis(big, quality, latest);
            if (result) {
              latest = result;
              onResult?.(result);
            }
          }
        }
      }
    }
  }

  scheduleNext();
}

async function runAnalysis(canvas: HTMLCanvasElement, quality: FrameQuality, previous: AnalysisResult): Promise<AnalysisResult | null> {
  try {
    const { objects, status, error } = await detectObjects(canvas);
    if (status === "error" && !objects.length) {
      return { ...previous, quality, status: "error", error };
    }
    const scene = classifyScene(objects);
    const relationships = deriveRelationships(objects);

    const result: AnalysisResult = {
      timestamp: Date.now(),
      sharp: quality.sharp,
      objects,
      scene,
      relationships,
      quality,
      status: "ok",
    };

    // feed the memory pipeline (errors must not crash the loop)
    processSighting({
      canvas,
      objects,
      scene,
      timestamp: result.timestamp,
      frameSharp: quality.sharp,
      relationships: relationships.map((r) => ({ subject: r.subject, predicate: r.predicate, object: r.object, confidence: r.confidence })),
    }).catch(() => {});

    return result;
  } catch (err: any) {
    return { ...previous, quality, status: "error", error: err?.message ?? String(err) };
  }
}
