// Heuristic scene understanding — honest labels, always marked heuristic.
// COCO classes are limited; this never claims a bookshelf/decoration it cannot see.

import type { ColorSignature } from "./identity";

export interface DetectedObject {
  label: string;
  confidence: number;
  box: [number, number, number, number]; // x,y,w,h
  area: number;
  sources?: string[];
  colorSignature?: ColorSignature;
  relArea?: number;
}

export interface SceneAnalysis {
  label: string;
  confidence: number;
  heuristic: boolean;
  details: string[];
}

const DINING = ["dining table", "chair"];

export function classifyScene(objects: DetectedObject[]): SceneAnalysis {
  if (!objects.length) {
    return { label: "Empty scene", confidence: 0, heuristic: true, details: ["No objects detected"] };
  }

  const labels = objects.map((o) => o.label.toLowerCase());
  const avg = objects.reduce((a, o) => a + o.confidence, 0) / objects.length;

  const has = (family: string) => objects.filter((o) => o.label.toLowerCase().includes(family));
  const avgConf = (family: string) => {
    const matching = has(family);
    return matching.length ? matching.reduce((a, o) => a + o.confidence, 0) / matching.length : 0;
  };

  // Dining area: dining table + chairs
  const table = has("dining table");
  const chairs = has("chair").length;
  if (table.length && chairs >= 1) {
    return {
      label: "Dining area",
      confidence: Math.min(0.9, avgConf("dining table") * 0.6 + 0.4 * (avgConf("chair") || avg)),
      heuristic: true,
      details: [`Dining table with ${chairs} chair${chairs > 1 ? "s" : ""}`],
    };
  }

  // Study area: laptop + keyboard/mouse/books + chair
  const laptop = has("laptop");
  const deskEquip = has("keyboard").length + has("mouse").length + has("remote").length + has("notebook").length;
  if (laptop.length && (deskEquip >= 1 || chairs >= 1)) {
    return {
      label: "Study area",
      confidence: Math.min(0.85, avgConf("laptop") * 0.7 + 0.3 * avg),
      heuristic: true,
      details: [`Laptop${deskEquip ? ` with ${deskEquip} desk item${deskEquip > 1 ? "s" : ""}` : ""}`],
    };
  }

  // Bedroom: bed detected
  if (has("bed").length) {
    const pillows = has("pillow");
    return {
      label: "Bedroom",
      confidence: Math.min(0.85, avgConf("bed") * 0.7 + 0.3 * (pillows.length ? avgConf("pillow") : avg)),
      heuristic: true,
      details: [`Bed${pillows.length ? ` with ${pillows.length} pillow${pillows.length > 1 ? "s" : ""}` : ""}`],
    };
  }

  // Living room: couch + side items
  if (has("couch").length || has("sofa").length) {
    return {
      label: "Living room",
      confidence: Math.min(0.85, avgConf("couch") * 0.7 + 0.3 * avg),
      heuristic: true,
      details: ["Couch / sofa"],
    };
  }

  // Shelf / clutter: stacked items with tight vertical gaps
  const packed = objects.filter((o) => o.box[3] > 0);
  const stacks = packed.filter((o) => objects.some((p) => p !== o && p.box[1] + p.box[3] > o.box[1] - 8 && p.box[1] < o.box[1] + o.box[3] + 8));
  if (objects.length >= 3 && stacks.length >= 2) {
    return {
      label: "Shelf / clutter area",
      confidence: Math.min(0.7, avg * 0.8),
      heuristic: true,
      details: [`${objects.length} items in a tight arrangement — not reliably a bookshelf`],
    };
  }

  return {
    label: "Home (indoor)",
    confidence: Math.min(0.6, avg),
    heuristic: true,
    details: [`${objects.length} object${objects.length > 1 ? "s" : ""} detected`],
  };
}
