// Memory hygiene — pure functions over stored memory records.
//
// No DOM, no IndexedDB, no storage: every function takes its input and returns
// new values, so the same logic runs in the browser, in a worker and in node
// tests. Injected storage lives in ./memory; this module only decides what
// should be kept, merged or released.

import type { Sighting, StoredObject } from "./memory";
import type { ColorSignature } from "./identity";
import { sameFamily } from "./identity";

const MS_PER_DAY = 86_400_000;
const DEFAULT_WITHIN_SECONDS = 20;
/** 6-dim colour distance (see signatureDistance) below which counts as "same colour". */
export const COLOR_MATCH_MAX_DISTANCE = 0.25;

type Relationship = Sighting["relationships"][number];

export interface RetentionResult {
  kept: Sighting[];
  expired: Sighting[];
}

/** A Sighting[] that also reports how many blob bytes compaction released. */
export interface CompactedSightings extends Array<Sighting> {
  releasedBytes: number;
}

export interface SceneCount {
  scene: string;
  count: number;
}

export interface MemorySummary {
  totalObjects: number;
  verified: number;
  needsVerification: number;
  unidentified: number;
  oldestTimestamp: number | null;
  newestTimestamp: number | null;
  scenes: SceneCount[];
}

// --- local similarity helpers (identity.ts keeps its colorDistance private) ---

/** L2 distance over normalized rgb + warm/dark/bright fractions, 0 = identical. */
export function signatureDistance(a: ColorSignature, b: ColorSignature): number {
  const dr = (a.r - b.r) / 255;
  const dg = (a.g - b.g) / 255;
  const db = (a.b - b.b) / 255;
  const dw = a.warm - b.warm;
  const dd = a.dark - b.dark;
  const dbright = a.bright - b.bright;
  return Math.sqrt(
    dr * dr + dg * dg + db * db + dw * dw + dd * dd + dbright * dbright
  );
}

function signaturesClose(a: Sighting, b: Sighting): boolean {
  const sa = a.signature?.color;
  const sb = b.signature?.color;
  if (sa && sb) return signatureDistance(sa, sb) <= COLOR_MATCH_MAX_DISTANCE;
  // Both missing: nothing contradicts the match (same objectId + scene + window).
  // One missing: colour cannot be confirmed, so do not collapse.
  return sa === undefined && sb === undefined;
}

function relationshipKey(r: Relationship): string {
  return `${r.subject}|${r.predicate}|${r.object}`;
}

/** Deduplicates identical triples, keeping the highest-confidence variant. */
function unionRelationships(a: Relationship[], b: Relationship[]): Relationship[] {
  const byKey = new Map<string, Relationship>();
  for (const r of [...a, ...b]) {
    const key = relationshipKey(r);
    const existing = byKey.get(key);
    if (!existing || r.confidence > existing.confidence) byKey.set(key, r);
  }
  return [...byKey.values()];
}

/** Folds a later duplicate into the kept (earliest) record — mutates `target`. */
function mergeSightingInto(target: Sighting, incoming: Sighting): void {
  target.confidence = Math.max(target.confidence, incoming.confidence);
  target.relationships = unionRelationships(target.relationships, incoming.relationships);
  if (!target.ocrText && incoming.ocrText) target.ocrText = incoming.ocrText;
  if (!target.notes && incoming.notes) target.notes = incoming.notes;
  if (!target.imageBlob && incoming.imageBlob) target.imageBlob = incoming.imageBlob;
  target.heuristic = target.heuristic && incoming.heuristic;
  if (incoming.status === "VERIFIED") target.status = "VERIFIED";
}

/**
 * Collapses bursts of the same object seen in the same scene moments apart.
 *
 * Two sightings merge when they share objectId, sceneLabel and label family and
 * land within `withinSeconds` (default 20) of the cluster's earliest record, with
 * similar colour signatures. The earliest record is kept (its id/timestamp are the
 * anchor), confidence is raised to the max and relationships are unioned. Records
 * in different scenes, different families or far apart in time are untouched.
 */
export function dedupeSightings(
  sightings: Sighting[],
  withinSeconds: number = DEFAULT_WITHIN_SECONDS
): Sighting[] {
  const windowMs = Math.max(0, withinSeconds) * 1000;
  const sorted = [...sightings].sort((a, b) => a.timestamp - b.timestamp);
  const kept: Sighting[] = [];

  for (const s of sorted) {
    const match = kept.find(
      (k) =>
        k.objectId === s.objectId &&
        k.sceneLabel === s.sceneLabel &&
        sameFamily(k.label, s.label) &&
        s.timestamp - k.timestamp <= windowMs &&
        signaturesClose(k, s)
    );
    if (!match) {
      kept.push({ ...s, relationships: [...s.relationships] });
      continue;
    }
    mergeSightingInto(match, s);
  }

  return kept;
}

/**
 * Splits records by age. A record exactly `maxAgeDays` old is still kept
 * (the window is inclusive); `maxAgeDays <= 0` means keep forever.
 */
export function applyRetention(
  sightings: Sighting[],
  maxAgeDays: number,
  now: number = Date.now()
): RetentionResult {
  if (!Number.isFinite(maxAgeDays) || maxAgeDays <= 0) {
    return { kept: [...sightings], expired: [] };
  }
  const cutoff = now - maxAgeDays * MS_PER_DAY;
  const kept: Sighting[] = [];
  const expired: Sighting[] = [];
  for (const s of sightings) {
    if (s.timestamp < cutoff) expired.push(s);
    else kept.push(s);
  }
  return { kept, expired };
}

/**
 * Releases heavy evidence blobs that are superseded: when an object has more
 * than one image, only the newest sighting keeps its `imageBlob`; the older
 * records are kept but nulled out. Reports how many bytes were released.
 */
export function compactSightings(sightings: Sighting[]): CompactedSightings {
  const input = [...sightings];
  const newestIndexByObject = new Map<string, number>();
  const releasedIndices = new Set<number>();
  let releasedBytes = 0;

  for (let i = 0; i < input.length; i++) {
    const blob = input[i].imageBlob;
    if (!blob) continue;
    const prevIndex = newestIndexByObject.get(input[i].objectId);
    if (prevIndex === undefined) {
      newestIndexByObject.set(input[i].objectId, i);
      continue;
    }
    // Two blobs for one object: keep the later evidence, release the older.
    const releaseIndex = input[i].timestamp >= input[prevIndex].timestamp ? prevIndex : i;
    const releasedBlob = input[releaseIndex].imageBlob;
    if (releasedBlob) releasedBytes += releasedBlob.size;
    releasedIndices.add(releaseIndex);
    newestIndexByObject.set(input[i].objectId, releaseIndex === i ? i : prevIndex);
  }

  const out = input.map((s, i) =>
    releasedIndices.has(i) ? { ...s, imageBlob: null } : s
  ) as CompactedSightings;
  out.releasedBytes = releasedBytes;
  return out;
}

/** Counts stored objects by status and by the scenes they were last seen in. */
export function summarizeMemory(objects: StoredObject[]): MemorySummary {
  const scenes = new Map<string, number>();
  let verified = 0;
  let needsVerification = 0;
  let unidentified = 0;
  let oldestTimestamp: number | null = null;
  let newestTimestamp: number | null = null;

  for (const o of objects) {
    if (o.status === "VERIFIED") verified++;
    else if (o.status === "NEEDS VERIFICATION") needsVerification++;
    else unidentified++;

    if (o.lastSeenScene) scenes.set(o.lastSeenScene, (scenes.get(o.lastSeenScene) ?? 0) + 1);

    for (const t of [o.createdAt, o.updatedAt, o.lastSeenTimestamp]) {
      if (!Number.isFinite(t) || t <= 0) continue;
      if (oldestTimestamp === null || t < oldestTimestamp) oldestTimestamp = t;
      if (newestTimestamp === null || t > newestTimestamp) newestTimestamp = t;
    }
  }

  const sceneList: SceneCount[] = [...scenes.entries()]
    .map(([scene, count]) => ({ scene, count }))
    .sort((a, b) => b.count - a.count || a.scene.localeCompare(b.scene));

  return {
    totalObjects: objects.length,
    verified,
    needsVerification,
    unidentified,
    oldestTimestamp,
    newestTimestamp,
    scenes: sceneList,
  };
}