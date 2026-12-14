// Structured room observation report — built only from detected objects,
// derived relationships and furniture insights. Unknowns are stated as
// unknown; nothing is invented about unobserved interiors.

import type { DetectedObject } from "./scene";
import type { Relationship } from "./relationships";
import { classifyFurniture, type FurnitureInsight } from "./furniture";

export interface RoomObjectEntry {
  label: string;
  displayName: string;
  confidence: number;
  kind: FurnitureInsight["kind"] | "object";
  evidence: string[];
  insideOrOn: string[];
  beside: string[];
  aboveBelow: string[];
  contents: { known: boolean; items: string[]; note: string };
}

export interface RoomReport {
  summary: string;
  entries: RoomObjectEntry[];
  relationships: Relationship[];
}

const ENCLOSED = new Set(["almirah", "refrigerator", "storage cabinet", "storage cupboard (uncertain)"]);

export function buildRoomReport(
  objects: DetectedObject[],
  relations: Relationship[],
  frameW: number,
  frameH: number
): RoomReport {
  const insights = new Map<string, FurnitureInsight>();
  for (const f of classifyFurniture(objects, relations, frameW, frameH)) {
    if (!insights.has(f.objectLabel)) insights.set(f.objectLabel, f);
  }

  const entries: RoomObjectEntry[] = objects.map((o) => {
    const insight = insights.get(o.label);
    const rels = relations.filter((r) => r.subject === o.label || r.object === o.label);
    const insideOrOn = rels
      .filter((r) => r.subject === o.label && ["inside", "on", "attached", "hanging"].some((p) => r.predicate.toLowerCase().includes(p)))
      .map((r) => `${r.predicate} ${r.object}`);
    const beside = rels
      .filter((r) => r.subject === o.label && ["beside", "near", "around"].some((p) => r.predicate.toLowerCase().includes(p)))
      .map((r) => `${r.predicate} ${r.object}`);
    const aboveBelow = rels
      .filter((r) => r.subject === o.label && ["above", "below", "under"].some((p) => r.predicate.toLowerCase().includes(p)))
      .map((r) => `${r.predicate} ${r.object}`);

    let contents: RoomObjectEntry["contents"];
    if (insight?.contentsKnown) {
      contents = { known: true, items: insight.contents, note: insight.contents.length ? "" : "none clearly visible" };
    } else if (insight && ENCLOSED.has(insight.kind)) {
      contents = { known: false, items: [], note: "Not visible — contents unknown (enclosed)" };
    } else if (insideOrOn.length) {
      contents = { known: true, items: [], note: "" };
    } else {
      contents = { known: false, items: [], note: "Not visible — contents unknown" };
    }

    return {
      label: o.label,
      displayName: insight?.displayName ?? o.label,
      confidence: insight?.confidence ?? o.confidence,
      kind: insight?.kind ?? "object",
      evidence: insight?.evidence ?? [],
      insideOrOn,
      beside,
      aboveBelow,
      contents,
    };
  });

  // Furniture first, then everything else.
  entries.sort((a, b) => {
    const rank = (e: RoomObjectEntry) => (e.kind === "object" ? 1 : 0);
    return rank(a) - rank(b) || b.confidence - a.confidence;
  });

  const furnitureCount = entries.filter((e) => e.kind !== "object").length;
  const summary = objects.length === 0
    ? "No objects detected in this frame."
    : `${objects.length} object${objects.length > 1 ? "s" : ""} detected${furnitureCount ? `, including ${furnitureCount} furniture item${furnitureCount > 1 ? "s" : ""}` : ""}.`;

  return { summary, entries, relationships: relations };
}
