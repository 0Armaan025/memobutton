// Spatial relationships from detected boxes — pure geometry, honest confidence.

import type { DetectedObject } from "./scene";

export interface Relationship {
  subject: string;
  predicate: "ON" | "BESIDE" | "INSIDE" | "AROUND" | "ABOVE" | "BELOW";
  object: string;
  confidence: number;
}

const EPS = 6; // px tolerance

function center(o: DetectedObject): [number, number] {
  return [o.box[0] + o.box[2] / 2, o.box[1] + o.box[3] / 2];
}

function iou(a: DetectedObject, b: DetectedObject): number {
  const ax = a.box[0], ay = a.box[1], aw = a.box[2], ah = a.box[3];
  const bx = b.box[0], by = b.box[1], bw = b.box[2], bh = b.box[3];
  const x1 = Math.max(ax, bx), y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw), y2 = Math.min(ay + ah, by + bh);
  const w = Math.max(0, x2 - x1), h = Math.max(0, y2 - y1);
  const inter = w * h;
  const union = aw * ah + bw * bh - inter;
  return union > 0 ? inter / union : 0;
}

export function deriveRelationships(objects: DetectedObject[], max = 10): Relationship[] {
  const out: Relationship[] = [];

  for (let i = 0; i < objects.length; i++) {
    for (let j = 0; j < objects.length; j++) {
      if (i === j) continue;
      const a = objects[i], b = objects[j];
      const [ax, ay] = center(a);
      const [bx, by] = center(b);
      const aBottom = a.box[1] + a.box[3];
      const bBottom = b.box[1] + b.box[3];
      const aTop = a.box[1];
      const bTop = b.box[1];

      // INSIDE: b fully inside a
      const bInside = b.box[0] >= a.box[0] - EPS && b.box[1] >= a.box[1] - EPS
        && b.box[0] + b.box[2] <= a.box[0] + a.box[2] + EPS
        && b.box[1] + b.box[3] <= a.box[1] + a.box[3] + EPS;
      if (bInside && a !== b) {
        const overlap = Math.max(a.box[2] * a.box[3], 1);
        const frac = (b.box[2] * b.box[3]) / overlap;
        if (frac > 0.05 && frac < 0.98) {
          out.push({ subject: b.label, predicate: "INSIDE", object: a.label, confidence: 0.6 + 0.35 * Math.min(1, frac * 3) });
          continue;
        }
      }

      // ON: b's bottom rests on a's top (or a's interior)
      const onXOverlap = Math.abs(ax - bx) < Math.max(a.box[2], b.box[2]);
      const vertical = Math.abs(bBottom - aTop) < Math.max(14, Math.min(b.box[3], a.box[3]) * 0.6);
      if (onXOverlap && vertical && bBottom <= aTop + 20) {
        out.push({ subject: b.label, predicate: "ON", object: a.label, confidence: 0.55 + 0.35 * b.confidence });
        continue;
      }

      // AROUND: b near table-like object (A) but not ON it
      const isSupportLike = /table|desk|shelf|counter|bench/.test(b.label.toLowerCase());
      if (!isSupportLike && a && /table|desk|shelf|counter|bench/.test(a.label.toLowerCase())) {
        const dist = Math.hypot(ax - bx, ay - by);
        const radius = Math.max(a.box[2], a.box[3]) * 1.6;
        if (dist < radius && !vertical) {
          out.push({ subject: b.label, predicate: "AROUND", object: a.label, confidence: 0.4 + 0.3 * b.confidence });
          continue;
        }
      }

      // ABOVE / BELOW: clear vertical ordering + moderate vertical overlap
      if (Math.abs(ax - bx) < Math.max(a.box[2], b.box[2]) * 0.9) {
        if (by < ay - Math.max(a.box[3], b.box[3]) * 0.25 && by + b.box[3] < ay - 4) {
          out.push({ subject: b.label, predicate: "ABOVE", object: a.label, confidence: 0.5 + 0.3 * b.confidence });
          continue;
        }
        if (by > ay + Math.max(a.box[3], b.box[3]) * 0.25 && by - b.box[3] > ay + 4) {
          out.push({ subject: b.label, predicate: "BELOW", object: a.label, confidence: 0.5 + 0.3 * b.confidence });
          continue;
        }
      }

      // BESIDE: horizontal gap small + vertical overlap
      const gapX = Math.max(0, Math.max(a.box[0], b.box[0]) - Math.min(a.box[0] + a.box[2], b.box[0] + b.box[2]));
      const overlapY = Math.min(a.box[1] + a.box[3], b.box[1] + b.box[3]) - Math.max(a.box[1], b.box[1]);
      if (gapX < 60 && overlapY > Math.min(a.box[3], b.box[3]) * 0.35) {
        out.push({ subject: b.label, predicate: "BESIDE", object: a.label, confidence: 0.5 + 0.3 * b.confidence });
        continue;
      }

    }
  }

  // dedup + cap
  const seen = new Set<string>();
  const deduped: Relationship[] = [];
  for (const r of out) {
    const key = `${r.subject}|${r.predicate}|${r.object}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(r);
    }
  }
  return deduped
    .sort((x, y) => y.confidence - x.confidence)
    .slice(0, max);
}
