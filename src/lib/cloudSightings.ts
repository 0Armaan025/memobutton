// Cloud-path sighting pipeline — Nemotron-detected objects (no boxes).
// Identity is via label family + scene + recency (honest, no box-geometry needed).
// Historical evidence is preserved; latest location is always updated.

import type { NemotronSceneAnalysis } from "./nemotron";
import { sameFamily } from "./identity";
import { getAllObjects, saveSighting, updateObject, newId, type Sighting, type StoredObject, type Status } from "./memory";
import { canvasToJpegDataUri } from "./nemotron";

export interface CloudSightingResult {
  objectId: string;
  isNewObject: boolean;
  status: Status;
  name: string;
  reason: string;
}

function dataUriToBlob(uri: string): Blob | null {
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
}

export async function processCloudSighting(
  canvas: HTMLCanvasElement,
  analysis: NemotronSceneAnalysis,
  timestamp: number,
  ocrText?: string,
  notes?: string
): Promise<CloudSightingResult[]> {
  const stored = await getAllObjects();
  const results: CloudSightingResult[] = [];

  for (const o of analysis.objects) {
    if (o.confidence < 0.35) continue;

    const family = o.label;
    // candidates: same label family (any scene)
    const candidates = stored.filter((s) => sameFamily(family, s.label));

    // most recent candidate wins
    const mostRecent = candidates.sort((a, b) => b.updatedAt - a.updatedAt)[0];

    let objectId: string;
    let isNewObject = false;
    let status: Status;
    let name: string;
    let existing: StoredObject | undefined;

    if (mostRecent) {
      existing = mostRecent;
      objectId = mostRecent.objectId;
      name = mostRecent.name; // never rename on sighting — keep the curated name
      const sameScene = mostRecent.lastSeenScene === analysis.scene.label;
      const sameRecency = timestamp - mostRecent.lastSeenTimestamp < 5 * 60_000;
      status = sameScene && sameRecency && o.confidence >= 0.72 ? "VERIFIED" : "NEEDS VERIFICATION";
    } else {
      isNewObject = true;
      objectId = newId("obj");
      // Honest: a plausible new object, not yet confirmed
      status = o.confidence >= 0.6 ? "NEEDS VERIFICATION" : "UNIDENTIFIED";
      name = o.label;
    }

    // evidence blob — small JPEG of the cloud-analyzed frame
    const evidence = (() => {
      const uri = canvasToJpegDataUri(canvas, 480, 360, 0.6);
      return uri ? dataUriToBlob(uri) : null;
    })();

    const lastSight = existing?.history?.slice(-1)[0];
    const sameLocation = lastSight && lastSight.sceneLabel === analysis.scene.label && timestamp - lastSight.timestamp < 30_000;

    if (sameLocation) {
      const updated = { ...existing!, lastSeenTimestamp: Math.max(existing!.lastSeenTimestamp, timestamp), updatedAt: timestamp };
      await updateObject(updated);
      results.push({ objectId, isNewObject: false, status, name, reason: "same location — timestamp updated" });
      continue;
    }

    const sighting: Sighting = {
      id: newId("sight"),
      objectId,
      name,
      label: family,
      status,
      confidence: o.confidence,
      timestamp,
      sceneLabel: analysis.scene.label,
      imageBlob: evidence,
      relationships: analysis.relationships.map((r) => ({ subject: r.subject, predicate: r.predicate, object: r.object, confidence: r.confidence })),
      ocrText: ocrText || undefined,
      notes: notes || (analysis.composites?.length ? analysis.composites.map((c) => c.label).join("; ") : undefined),
      heuristic: false,
    };

    await saveSighting(sighting, existing);

    results.push({ objectId, isNewObject, status, name, reason: existing ? "location updated" : "new provisional object" });
  }

  return results;
}
