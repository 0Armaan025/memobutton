// Sighting pipeline — turn one analysis pass into persisted memories.
// Merges/persists objects, updates latest location automatically, updates
// repeated same-location sightings in place, never erases history.

import type { DetectedObject } from "./scene";
import type { SceneAnalysis } from "./scene";
import { extractColorSignature, relativeArea, matchObject, type ObjectCandidate, type ColorSignature } from "./identity";
import { getAllObjects, saveSighting, updateObject, newId, type Sighting, type StoredObject, type Status } from "./memory";
import { canvasToJpegDataUri } from "./nemotron";

function evidenceBlob(canvas: HTMLCanvasElement): Blob | null {
  try {
    const uri = canvasToJpegDataUri(canvas, 480, 360, 0.6);
    if (!uri) return null;
    try {
    const [, meta] = uri.split(",");
    const mime = (uri.match(/^data:([^;]+)/) || [])[1] ?? "image/jpeg";
    const bin = atob(meta.split(";").pop() ?? "");
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

export interface AnalysisInput {
  canvas: HTMLCanvasElement;
  objects: DetectedObject[];
  scene: SceneAnalysis;
  timestamp: number;
  frameSharp: boolean;
  ocrText?: string;
  composites?: string[];
  relationships: Array<{ subject: string; predicate: string; object: string; confidence: number }>;
}

export interface ProcessedSighting {
  objectId: string;
  isNewObject: boolean;
  status: Status;
  name: string;
  reason: string;
}

function colorFromFrame(canvas: HTMLCanvasElement, box: [number, number, number, number]): ColorSignature {
  try {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { r: 0, g: 0, b: 0, warm: 0, dark: 0, bright: 0 };
    const x = Math.max(0, Math.floor(box[0])), y = Math.max(0, Math.floor(box[1]));
    const bw = Math.min(w - x, Math.floor(box[2])), bh = Math.min(h - y, Math.floor(box[3]));
    if (bw < 4 || bh < 4) return { r: 0, g: 0, b: 0, warm: 0, dark: 0, bright: 0 };
    const data = ctx.getImageData(x, y, bw, bh).data;
    return extractColorSignature({ data, width: bw, height: bh });
  } catch {
    return { r: 0, g: 0, b: 0, warm: 0, dark: 0, bright: 0 };
  }
}

export async function processSighting(input: AnalysisInput): Promise<ProcessedSighting[]> {
  const w = input.canvas.width, h = input.canvas.height;
  const stored = await getAllObjects();
  const results: ProcessedSighting[] = [];

  for (const o of input.objects) {
    if (o.area < 200) continue; // ignore tiny detections

    const color = colorFromFrame(input.canvas, o.box);
    const relArea = relativeArea(o.box, w, h);
    const sharp = input.frameSharp && o.confidence >= 0.5;

    const candidate: ObjectCandidate = {
      label: o.label,
      confidence: o.confidence,
      color,
      relativeArea: relArea,
      aspect: o.box[2] > 0 ? o.box[3] / o.box[2] : 1,
      sharp,
    };

    const match = matchObject(candidate, stored as any, input.scene.label);

    // Skip extremely weak detections rather than remembering garbage
    if (o.confidence < 0.35) {
      results.push({ objectId: newId("obj"), isNewObject: false, status: "UNIDENTIFIED", name: "unidentified object", reason: "low confidence detection" });
      continue;
    }

    let objectId: string;
    let isNewObject = false;
    let status: Status;
    let name: string;
    let existing: StoredObject | undefined;

    if (match.match && match.objectId) {
      existing = stored.find((s) => s.objectId === match.objectId);
      objectId = match.objectId;
      status = match.status;
      name = existing?.name ?? o.label; // never rename on sighting — keep the curated name
    } else {
      isNewObject = true;
      objectId = newId("obj");
      // Honest: a plausible new object, not yet confirmed
      status = sharp ? "NEEDS VERIFICATION" : "UNIDENTIFIED";
      name = o.label;
    }

    const lastSight = existing?.history?.slice(-1)[0];
    const sameLocation = lastSight && lastSight.sceneLabel === input.scene.label && input.timestamp - lastSight.timestamp < 30_000;

    if (sameLocation) {
      // Same object, same location, recent → update time only, never duplicate history
      const updated = { ...existing!, lastSeenTimestamp: Math.max(existing!.lastSeenTimestamp, input.timestamp), updatedAt: input.timestamp };
      await updateObject(updated);
      results.push({ objectId, isNewObject: false, status, name, reason: "same location — timestamp updated" });
      continue;
    }

    // Location changed or new object → record new sighting, keep history
    const sighting: Sighting = {
      id: newId("sight"),
      objectId,
      name,
      label: o.label,
      status,
      confidence: o.confidence,
      timestamp: input.timestamp,
      sceneLabel: input.scene.label,
      imageBlob: evidenceBlob(input.canvas),
      relationships: input.relationships,
      signature: { color, relativeArea: relArea, aspect: o.box[2] > 0 ? o.box[3] / o.box[2] : 1 },
      ocrText: input.ocrText || undefined,
      notes: input.composites?.length ? input.composites.join("; ") : undefined,
      heuristic: true,
    };

    await saveSighting(sighting, existing);

    results.push({ objectId, isNewObject, status, name, reason: existing ? "location updated" : "new provisional object" });
  }

  return results;
}
