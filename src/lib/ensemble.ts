// Multi-model ensemble — combines every available engine's detections into one
// consensus list. Agreement between models raises confidence; single-model
// sightings stay lower. Pure functions, no DOM.

import type { DetectedObject } from "./scene";
import { sameFamily } from "./identity";

export interface ModelDetections {
  engine: string;
  objects: DetectedObject[];
}

export interface EnsembleObject extends DetectedObject {
  sources: string[];
  agreement: number;
}

const iou = (a: DetectedObject, b: DetectedObject): number => {
  const [ax, ay, aw, ah] = a.box, [bx, by, bw, bh] = b.box;
  const x1 = Math.max(ax, bx), y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw), y2 = Math.min(ay + ah, by + bh);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = aw * ah + bw * bh - inter;
  return union > 0 ? inter / union : 0;
};

export function combineDetections(sources: ModelDetections[], max = 40): EnsembleObject[] {
  const merged: EnsembleObject[] = [];

  // strongest detections first so they anchor the clusters
  const all = sources
    .flatMap((s) => s.objects.map((o) => ({ ...o, engine: s.engine })))
    .sort((a, b) => b.confidence - a.confidence);

  for (const item of all) {
    const match = merged.find((m) => sameFamily(m.label, item.label) && iou(m, item) >= 0.25);
    if (!match) {
      merged.push({ ...item, sources: [item.engine], agreement: 1 });
      continue;
    }
    // weighted box update + confidence: agreement boosts, disagreement lowers
    const w = Math.max(0.01, item.confidence);
    const mw = Math.max(0.01, match.confidence);
    match.box = [
      (match.box[0] * mw + item.box[0] * w) / (mw + w),
      (match.box[1] * mw + item.box[1] * w) / (mw + w),
      Math.max(match.box[2], item.box[2]),
      Math.max(match.box[3], item.box[3]),
    ];
    match.area = match.box[2] * match.box[3];
    const sum = match.confidence * match.sources.length + item.confidence;
    if (!match.sources.includes(item.engine)) match.sources.push(item.engine);
    // max raw score, then modest boost per extra agreeing model, capped at 1
    match.confidence = Math.min(1, Math.max(match.confidence, item.confidence) + 0.06 * (match.sources.length - 1));
    match.agreement = match.sources.length;
    void sum;
  }

  return merged
    .sort((a, b) => b.agreement - a.agreement || b.confidence - a.confidence)
    .slice(0, max);
}

/** Rescale boxes between two frame sizes (video thumbnail -> full frame). */
export function scaleDetections(objects: DetectedObject[], sx: number, sy: number): DetectedObject[] {
  return objects.map((o) => {
    const box: [number, number, number, number] = [o.box[0] * sx, o.box[1] * sy, o.box[2] * sx, o.box[3] * sy];
    return { ...o, box, area: box[2] * box[3] };
  });
}
