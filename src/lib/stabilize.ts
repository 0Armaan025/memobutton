// Multi-frame detection stabilization — pure functions.
// Merges duplicate/same-family detections within a sliding window so the
// UI doesn't jitter frame to frame. Pure, testable, no DOM.

import type { DetectedObject } from "./scene";
import { sameFamily } from "./identity";

export interface StabilizeOptions {
  mergeIoU?: number; // overlap fraction above which two boxes are merged
}

function boxIoU(a: DetectedObject, b: DetectedObject): number {
  const ax = a.box[0], ay = a.box[1], aw = a.box[2], ah = a.box[3];
  const bx = b.box[0], by = b.box[1], bw = b.box[2], bh = b.box[3];
  const x1 = Math.max(ax, bx), y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw), y2 = Math.min(ay + ah, by + bh);
  const w = Math.max(0, x2 - x1), h = Math.max(0, y2 - y1);
  const inter = w * h;
  const union = aw * ah + bw * bh - inter;
  return union > 0 ? inter / union : 0;
}

/** Merge duplicate detections and drop noise. Pure. */
export function stabilizeDetections(objects: DetectedObject[], opts: StabilizeOptions = {}): DetectedObject[] {
  const mergeIoU = opts.mergeIoU ?? 0.35;

  // sort by confidence so we always merge onto the strongest
  const sorted = [...objects].sort((a, b) => b.confidence - a.confidence);

  const kept: DetectedObject[] = [];

  for (const o of sorted) {
    let merged = false;
    for (let i = 0; i < kept.length; i++) {
      const k = kept[i];
      if (!sameFamily(o.label, k.label)) continue;
      const iouBox = boxIoU(o, k);
      if (iouBox >= mergeIoU) {
        // merge: keep the higher-confidence box but average position/size; 
        // take max confidence (strongest evidence), average area weighting
        const weight = o.area + k.area;
        const x = (o.box[0] * o.area + k.box[0] * k.area) / weight;
        const y = (o.box[1] * o.area + k.box[1] * k.area) / weight;
        const w = Math.max(o.box[2], k.box[2]);
        const h = Math.max(o.box[3], k.box[3]);
        kept[i] = {
          ...k,
          box: [x, y, w, h],
          confidence: Math.max(o.confidence, k.confidence),
          area: w * h,
        };
        merged = true;
        break;
      }
    }
    if (!merged) kept.push(o);
  }

  return kept.sort((a, b) => b.confidence - a.confidence).slice(0, 20);
}

/** Smooth a detection list with the previous frame's (pure, no DOM). */
export function smoothDetections(previous: DetectedObject[] | null, current: DetectedObject[]): DetectedObject[] {
  if (!previous || !previous.length) return current;
  return current.map((o) => {
    const match = previous.find((p) => sameFamily(p.label, o.label) && boxIoU(p, o) > 0.3);
    if (!match) return o;
    // exponential smoothing — stable confidence, gentle box pull
    return {
      ...o,
      confidence: Math.max(o.confidence, match.confidence * 0.6 + o.confidence * 0.4),
    };
  });
}
