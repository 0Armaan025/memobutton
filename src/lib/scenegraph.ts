// Scene graph: support surfaces, room zones and a deterministic narration.
// Pure geometry + templates. No randomness, no I/O — every claim is derived from
// the boxes/relations the detectors actually produced, and unknowns stay unknown.
//
// Overlap/containment ideas mirror the conventions in scene.ts / relationships.ts
// (boxes are [x, y, w, h] in pixels).

import type { DetectedObject } from "./scene";

/** Relation shape consumed here — structurally compatible with lib/relationships. */
export type SceneRelation = {
  subject: string;
  predicate: string;
  object: string;
  confidence: number;
};

const EPS = 6; // px tolerance (same order as relationships.ts)

/** Horizontal surface an object can rest on (or hang above). */
export interface SupportSurface {
  id: string;
  label: string;
  box: [number, number, number, number];
  insideX: [number, number];
  topY: number;
  kind: "table" | "shelf" | "counter" | "bed" | "ledge";
}

/** A cluster of objects that belong to one part of the room. */
export interface Zone {
  id: string;
  name: string;
  centroid: [number, number];
  size: [number, number];
  items: string[];
  confidence: number;
}

export interface SceneNarrative {
  paragraphs: string[];
}

// ---------------------------------------------------------------- text utils

const COLORS = ["blue", "red", "black", "white", "green", "brown", "yellow", "pink", "grey", "gray", "orange", "purple"];

/** Leading common colour word of a label ("blue bottle" → "blue"), else null. */
export function colorPrefixOf(label: string): string | null {
  const lower = label.trim().toLowerCase();
  for (const c of COLORS) {
    if (lower === c || lower.startsWith(c + " ")) return c;
  }
  return null;
}

/** "a" / "an" article for a phrase. */
function article(phrase: string): string {
  return /^[aeiou]/i.test(phrase.trim()) ? "an" : "a";
}

/** Lowercase only the first character — keeps "ON"/"INSIDE" style markers intact. */
function softLower(s: string): string {
  return s.length > 1 ? s[0].toLowerCase() + s.slice(1) : s.toLowerCase();
}

/** "a", "an" and final join for a list of already-built phrases. */
function oxfordJoin(phrases: string[]): string {
  if (phrases.length <= 1) return phrases[0] ?? "";
  return phrases.slice(0, -1).join(", ") + " and " + phrases[phrases.length - 1];
}

/** "a notebook", "blue bottle" (colour word already in the label). */
function nounPhrase(item: string): string {
  const trimmed = item.trim();
  const c = colorPrefixOf(trimmed);
  if (c) return c + trimmed.slice(c.length);
  return `${article(trimmed)} ${trimmed}`;
}

/** "a notebook and blue bottle". */
function listPhrases(items: string[], colorize: boolean): string {
  return oxfordJoin(items.map((it) => (colorize ? nounPhrase(it) : it.trim())));
}

/** Capitalise only the first character — keeps "ON"/"INSIDE" markers intact. */
function cap(s: string): string {
  return s.length > 0 ? s[0].toUpperCase() + s.slice(1) : s;
}

function norm(s: string): string {
  return s.trim().toLowerCase();
}

// ---------------------------------------------------------- support surfaces

const SURFACE_LABEL = /table|desk|shelf|counter|dresser/;

/** Surfaces we can talk about: table/desk/shelf/counter/bed/dresser. */
export function inferSupportSurfaces(objects: DetectedObject[], frameW: number, frameH: number): SupportSurface[] {
  const out: SupportSurface[] = [];
  const seen: number[] = [];
  for (const o of objects) {
    const label = o.label.toLowerCase();
    const isBed = /\bbed\b/.test(label);
    if (!isBed && !SURFACE_LABEL.test(label)) continue;
    const [x, y, w, h] = o.box;
    if (w <= 0 || h <= 0) continue;
    if (x >= frameW || y >= frameH || x + w <= 0 || y + h <= 0) continue;
    // dedupe identical boxes (some detectors emit a pair)
    if (seen.some((i) => i === (x * 31 + y * 17 + w * 13 + h * 7) / 1)) continue;
    seen.push((x * 31 + y * 17 + w * 13 + h * 7) / 1);
    let kind: SupportSurface["kind"];
    if (/shelf/.test(label)) kind = "shelf";
    else if (/counter/.test(label)) kind = "counter";
    else if (isBed) kind = "bed";
    else if (/dresser|drawer/.test(label)) kind = "ledge";
    else kind = "table";
    out.push({
      id: `surface-${out.length + 1}`,
      label: o.label,
      box: [x, y, w, h],
      insideX: [x, x + w],
      topY: y, // top edge: the plane objects rest on
      kind,
    });
  }
  return out;
}

/**
 * Items resting on a surface — explicit ON relations first, geometry as
 * backstop. A relation is only overruled when the same object's box clearly
 * rests on a different surface (pass `allSurfaces` for that check).
 */
export function itemsOnSurface(
  surface: SupportSurface,
  objects: DetectedObject[],
  relations: SceneRelation[],
  allSurfaces?: SupportSurface[],
): string[] {
  const items: string[] = [];
  const add = (label: string) => {
    const l = norm(label);
    if (!l) return;
    if (l === norm(surface.label)) return;
    if (SURFACE_LABEL.test(l) && l !== norm(surface.label)) return; // furniture is not an "item on"
    if (!items.some((i) => norm(i) === l)) items.push(label.trim());
  };

  const labelMatches = (subject: string): DetectedObject | undefined =>
    objects.find((o) => norm(o.label) === norm(subject))
    ?? objects.find((o) => norm(o.label).startsWith(norm(subject) + " ("));

  // 1) explicit ON relations naming this surface
  for (const r of relations) {
    if (norm(r.predicate) !== "on") continue;
    if (norm(r.object) !== norm(surface.label)) continue;
    const obj = labelMatches(r.subject);
    const onThis = obj ? restingOn(obj, surface) : false;
    const onOther = obj && allSurfaces
      ? allSurfaces.some((other) => other !== surface && restingOn(obj, other))
      : false;
    if (obj && !onThis && onOther) continue; // the box says it belongs elsewhere
    add(r.subject);
  }

  // 2) geometry: bottom of the object rests on the top edge, within the
  //    surface region projected 1.6x its height above the plane
  for (const o of objects) {
    if (norm(o.label) === norm(surface.label)) continue;
    if (SURFACE_LABEL.test(o.label.toLowerCase()) && !isItemLike(o.label)) continue;
    if (restingOn(o, surface)) add(o.label);
  }

  return items;
}

function isItemLike(label: string): boolean {
  // furniture-sized things that also get placed on surfaces (books, laptops...)
  return /book|laptop|monitor|tv|lamp|keyboard|tray|plate|bowl/.test(label.toLowerCase());
}

/** Does object o's bottom rest on the surface's top plane? */
function restingOn(o: DetectedObject, s: SupportSurface): boolean {
  const [x, y, w, h] = o.box;
  const cx = x + w / 2;
  const bottom = y + h;
  const cy = y + h / 2;
  const span = s.insideX[1] - s.insideX[0];
  const tolX = Math.max(10, span * 0.25);
  if (cx < s.insideX[0] - tolX || cx > s.insideX[1] + tolX) return false;
  const tolY = Math.max(12, h * 0.25);
  if (Math.abs(bottom - s.topY) > tolY) return false;
  // upward projection of the surface region (1.6x its height)
  const bandTop = s.topY - 1.6 * s.box[3];
  return cy <= s.topY + 2 && cy >= bandTop;
}

// ------------------------------------------------------------------- zones

/**
 * Deterministic name for a set of items, by dominant content.
 * Hardware-level study signals win over a generic "books" reading, so a
 * laptop + notebook is a study area, not a reading nook.
 */
export function zoneNameFor(items: string[]): string {
  const labels = items.map((l) => l.toLowerCase()).join(" | ");
  if (/laptop|keyboard|mouse|desk|study|computer|monitor/.test(labels)) return "Study area";
  if (/dining table|bowl|plate|cutlery/.test(labels)) return "Dining area";
  if (/\bbed\b|pillow|blanket|duvet|mattress/.test(labels)) return "Bedroom / sleeping area";
  if (/couch|sofa|tv|remote|armchair/.test(labels)) return "Living area";
  if (/fridge|refrigerator|bottle|cup|kettle|sink|oven/.test(labels)) return "Kitchen area";
  if (/\bbooks?\b|magazine|newspaper|cabboard|cabinet/.test(labels)) return "Reading / storage zone";
  return "Objects zone";
}

/**
 * Grid-cluster object centroids (cell ~ frameW/4), merge adjacent occupied
 * cells (8-connected) into bounding-box zones.
 */
export function deriveZones(objects: DetectedObject[], frameW: number, frameH: number): Zone[] {
  if (!objects.length || frameW <= 0 || frameH <= 0) return [];
  const cell = Math.max(8, Math.round(frameW / 4));

  type Cell = { cx: number; cy: number; members: DetectedObject[] };
  const cells = new Map<string, Cell>();
  for (const o of objects) {
    const mx = o.box[0] + o.box[2] / 2;
    const my = o.box[1] + o.box[3] / 2;
    const key = `${Math.floor(mx / cell)}:${Math.floor(my / cell)}`;
    const c = cells.get(key);
    if (c) c.members.push(o);
    else cells.set(key, { cx: Math.floor(mx / cell), cy: Math.floor(my / cell), members: [o] });
  }

  // merge adjacent (8-connected) occupied cells
  const visited = new Set<string>();
  const groups: DetectedObject[][] = [];
  const keys = [...cells.keys()].sort();
  for (const key of keys) {
    if (visited.has(key)) continue;
    const queue = [key];
    visited.add(key);
    const group: DetectedObject[] = [];
    while (queue.length) {
      const k = queue.shift()!;
      const c = cells.get(k)!;
      group.push(...c.members);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const nk = `${c.cx + dx}:${c.cy + dy}`;
          if (cells.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            queue.push(nk);
          }
        }
      }
    }
    groups.push(group);
  }

  // deterministic zone order: top-to-bottom, left-to-right by first object box
  groups.sort((a, b) => {
    const ay = Math.min(...a.map((o) => o.box[1]));
    const by = Math.min(...b.map((o) => o.box[1]));
    if (ay !== by) return ay - by;
    const ax = Math.min(...a.map((o) => o.box[0]));
    const bx = Math.min(...b.map((o) => o.box[0]));
    return ax - bx;
  });

  return groups.map((group, i) => {
    const items: string[] = [];
    for (const o of group) {
      if (!items.some((l) => norm(l) === norm(o.label))) items.push(o.label);
    }
    const minX = Math.min(...group.map((o) => o.box[0]));
    const minY = Math.min(...group.map((o) => o.box[1]));
    const maxX = Math.max(...group.map((o) => o.box[0] + o.box[2]));
    const maxY = Math.max(...group.map((o) => o.box[1] + o.box[3]));
    const conf = group.reduce((a, o) => a + o.confidence, 0) / group.length;
    return {
      id: `zone-${i + 1}`,
      name: zoneNameFor(items),
      centroid: [(minX + maxX) / 2, (minY + maxY) / 2],
      size: [maxX - minX, maxY - minY],
      items,
      confidence: conf,
    };
  });
}

/** Is the point inside the zone's bounding box (inclusive)? */
export function pointInZone(zone: Zone, x: number, y: number): boolean {
  const [cx, cy] = zone.centroid;
  const [w, h] = zone.size;
  return x >= cx - w / 2 - EPS && x <= cx + w / 2 + EPS && y >= cy - h / 2 - EPS && y <= cy + h / 2 + EPS;
}

// --------------------------------------------------------------- narrative

const ENCLOSED = /cupboard|almirah|wardrobe|closet|cabinet|locker|drawer|fridge|refrigerator/;

/** Enclosed furniture whose contents are NOT visible (no INSIDE relation, nothing inside its box). */
function enclosedUnknown(
  objects: DetectedObject[],
  relations: SceneRelation[],
): DetectedObject[] {
  return objects.filter((o) => {
    if (!ENCLOSED.test(o.label.toLowerCase())) return false;
    const label = norm(o.label);
    const relInside = relations.some((r) => norm(r.predicate) === "inside" && norm(r.object) === label);
    if (relInside) return false;
    const [x, y, w, h] = o.box;
    const geo = objects.some(
      (p) =>
        p !== o
        && p.box[0] >= x - EPS
        && p.box[1] >= y - EPS
        && p.box[0] + p.box[2] <= x + w + EPS
        && p.box[1] + p.box[3] <= y + h + EPS
        && (p.box[2] * p.box[3]) / Math.max(1, w * h) > 0.05
        && !ENCLOSED.test(p.label.toLowerCase()),
    );
    return !geo;
  });
}

function relationSentence(r: SceneRelation): string | null {
  const p = norm(r.predicate);
  if (p === "on") return `${softLower(r.subject)} is ON the ${softLower(r.object)}`;
  if (p === "inside") return `${softLower(r.subject)} is INSIDE the ${softLower(r.object)}`;
  if (p === "beside") return `${softLower(r.subject)} is BESIDE the ${softLower(r.object)}`;
  return null;
}

/**
 * Deterministic room description. Honest about unknowns: closed furniture is
 * reported as closed, and nothing is claimed beyond the detected geometry.
 */
export function describeScene(
  objects: DetectedObject[],
  relations: SceneRelation[],
  surfaces: SupportSurface[],
  zones: Zone[],
): SceneNarrative {
  if (!objects.length) return { paragraphs: ["No objects are visible in this frame."] };

  const scope: string[] = [];
  const detail: string[] = [];

  // 1) zones: what part of the room this is
  if (zones.length) {
    const names = zones.map((z) => `${article(softLower(z.name))} ${softLower(z.name)}`);
    scope.push(cap(`The room contains ${oxfordJoin(names)}.`));
  }

  // 2) what is on each support surface
  for (const s of surfaces) {
    const items = itemsOnSurface(s, objects, relations, surfaces);
    if (!items.length) continue;
    const verb = items.length > 1 ? "are" : "is";
    scope.push(cap(`${listPhrases(items, true)} ${verb} placed on the ${softLower(s.label)}.`));
  }

  // 3) seating in front of a surface
  const seated = new Set<string>();
  for (const r of relations) {
    const subj = r.subject.toLowerCase();
    const obj = r.object.toLowerCase();
    const chairLike = /chair|stool|bench|seat/.test(subj);
    const surfaceLike = surfaces.some((s) => norm(s.label) === norm(r.object));
    if (!chairLike || !surfaceLike) continue;
    const key = `${norm(r.subject)}|${norm(r.object)}`;
    if (seated.has(key)) continue;
    seated.add(key);
    scope.push(cap(`${article(subj)} ${softLower(r.subject)} is positioned in front of the ${softLower(r.object)}.`));
  }

  // 4) enclosed furniture with nothing visible inside
  for (const o of enclosedUnknown(objects, relations)) {
    detail.push(`The ${softLower(o.label)} is closed; its contents are not visible.`);
  }

  // 5) leftover explicit relations
  for (const r of relations) {
    if (norm(r.predicate) === "on" && surfaces.some((s) => norm(s.label) === norm(r.object))) continue; // already in the surface sentence
    if (seated.has(`${norm(r.subject)}|${norm(r.object)}`)) continue; // front-of sentence
    const sentence = relationSentence(r);
    if (sentence && !detail.includes(sentence)) detail.push(sentence);
  }

  // 6) geometric containment inside enclosed furniture (which relations may miss)
  const seenInside = new Set(
    relations
      .filter((r) => norm(r.predicate) === "inside")
      .map((r) => `${norm(r.subject)}|${norm(r.object)}`),
  );
  for (const c of objects.filter((o) => ENCLOSED.test(o.label.toLowerCase()))) {
    const [cx, cy, cw, ch] = c.box;
    for (const p of objects) {
      if (p === c) continue;
      const inside =
        p.box[0] >= cx - EPS && p.box[1] >= cy - EPS
        && p.box[0] + p.box[2] <= cx + cw + EPS && p.box[1] + p.box[3] <= cy + ch + EPS
        && (p.box[2] * p.box[3]) / Math.max(1, cw * ch) > 0.05
        && !ENCLOSED.test(p.label.toLowerCase());
      if (!inside) continue;
      const key = `${norm(p.label)}|${norm(c.label)}`;
      if (seenInside.has(key)) continue;
      seenInside.add(key);
      const sentence = `${softLower(p.label)} is INSIDE the ${softLower(c.label)}`;
      if (!detail.includes(sentence)) detail.push(sentence);
    }
  }

  const paragraphs: string[] = [];
  if (scope.length) paragraphs.push(scope.join(" "));
  if (detail.length) paragraphs.push(detail.join(" "));
  if (!paragraphs.length) {
    paragraphs.push(
      `The frame shows ${listPhrases([...new Set(objects.map((o) => o.label))], true)}, but no arrangement can be described reliably.`,
    );
  }
  return { paragraphs };
}