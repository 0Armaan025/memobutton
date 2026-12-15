// Multi-object tracker — ByteTrack-lite. Pure functions + a small stateful factory.
// Keeps identity stable across frames for objects the vision stack detects, so the
// same physical object keeps the same trackId while it is visible or briefly occluded.
//
// Association, per frame:
//   1. greedy IoU match (highest score first) among high-confidence detections
//   2. greedy IoU match for the remaining (low-confidence) detections
//   3. appearance fallback: same label family + similar color signature (cosine-ish)
//      + centroid within 1.5x the object's linear size
// Every accepted match smooths the box (centered EMA, alpha 0.5) and the confidence.
// Unmatched detections open new tracks; unmatched tracks age out after `maxMisses`.

import type { DetectedObject } from "./scene";
import { sameFamily, type ColorSignature } from "./identity";

export type Box = [number, number, number, number];

/** A detection, optionally carrying an appearance signature used by the fallback pass. */
export interface TrackedDetection extends DetectedObject {
  colorSignature?: ColorSignature;
}

export interface Track {
  trackId: string;
  label: string;
  confidence: number;
  box: Box;
  /** Exponentially smoothed confidence across the track's matched frames. */
  smearedConfidence: number;
  /** Frames since the track was created. */
  age: number;
  /** Consecutive frames the track went unmatched. */
  misses: number;
  colorSignature?: ColorSignature;
  /** Matched for >= 3 consecutive frames with confidence >= 0.5. */
  stable: boolean;
  /** Fraction of the track's lifetime it was actually observed (0..1). */
  dominEnce: number;
}

export interface TrackerOptions {
  /** Misses tolerated before a track is dropped. Dropped when misses > maxMisses. Default 5. */
  maxMisses?: number;
  /** Minimum IoU for a box match. Default 0.3. */
  iouThreshold?: number;
  /** Detections at/above this confidence get the first IoU pass. Default 0.5. */
  highConfThreshold?: number;
  /** Hard cap on simultaneously tracked objects. Default 64. */
  maxTracks?: number;
}

export interface TrackerStats {
  activeTracks: number;
  newThisFrame: number;
  lostThisFrame: number;
  stableFraction: number;
}

export interface Tracker {
  update(objects: TrackedDetection[]): Track[];
  reset(): void;
  stats(): TrackerStats;
}

const STABLE_HITS = 3;
const STABLE_CONF = 0.5;
const SMOOTH_ALPHA = 0.5;
const APPEARANCE_MAX_DISTANCE = 0.35;
const CENTROID_RADIUS_FACTOR = 1.5;

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** Intersection-over-union of two axis-aligned boxes [x, y, w, h]. */
export function boxIoU(a: Box, b: Box): number {
  const ix1 = Math.max(a[0], b[0]);
  const iy1 = Math.max(a[1], b[1]);
  const ix2 = Math.min(a[0] + a[2], b[0] + b[2]);
  const iy2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  const union = a[2] * a[3] + b[2] * b[3] - inter;
  return union > 0 ? inter / union : 0;
}

/** Box center [cx, cy]. */
export function centroid(box: Box): [number, number] {
  return [box[0] + box[2] / 2, box[1] + box[3] / 2];
}

/**
 * Appearance distance between two color signatures, 0 (identical) .. 1 (unrelated).
 * Cosine distance over the normalized 6-vector [r/255, g/255, b/255, warm, dark, bright].
 * A missing signature on either side is maximally distant, except when both are missing
 * (nothing to compare — distance 0).
 */
export function signatureDistance(
  a: ColorSignature | null | undefined,
  b: ColorSignature | null | undefined
): number {
  if (!a && !b) return 0;
  if (!a || !b) return 1;
  const va = [a.r / 255, a.g / 255, a.b / 255, a.warm, a.dark, a.bright];
  const vb = [b.r / 255, b.g / 255, b.b / 255, b.warm, b.dark, b.bright];
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < va.length; i++) {
    dot += va[i] * vb[i];
    na += va[i] * va[i];
    nb += vb[i] * vb[i];
  }
  if (na === 0 && nb === 0) return 0;
  if (na === 0 || nb === 0) return 1;
  const cos = dot / (Math.sqrt(na) * Math.sqrt(nb));
  return Math.max(0, Math.min(1, 1 - cos));
}

/** Centered exponential moving average of two boxes; alpha 0 -> prev, alpha 1 -> next. */
export function smoothBox(prev: Box, next: Box, alpha: number): Box {
  const t = Math.max(0, Math.min(1, alpha));
  return [
    prev[0] + t * (next[0] - prev[0]),
    prev[1] + t * (next[1] - prev[1]),
    prev[2] + t * (next[2] - prev[2]),
    prev[3] + t * (next[3] - prev[3]),
  ];
}

// ---------------------------------------------------------------------------
// Stateful tracker
// ---------------------------------------------------------------------------

interface InternalTrack {
  trackId: string;
  label: string;
  confidence: number;
  box: Box;
  smearedConfidence: number;
  age: number;
  misses: number;
  hits: number;
  matchedFrames: number;
  colorSignature?: ColorSignature;
}

interface Pair {
  trackIdx: number;
  detIdx: number;
  score: number;
}

function linearSize(box: Box): number {
  return Math.max(box[2], box[3]);
}

export function createTracker(opts: TrackerOptions = {}): Tracker {
  const maxMisses = opts.maxMisses ?? 5;
  const iouThreshold = opts.iouThreshold ?? 0.3;
  const highConfThreshold = opts.highConfThreshold ?? 0.5;
  const maxTracks = Math.max(1, opts.maxTracks ?? 64);

  let tracks: InternalTrack[] = [];
  let nextId = 1;
  let lastStats: TrackerStats = { activeTracks: 0, newThisFrame: 0, lostThisFrame: 0, stableFraction: 0 };

  function toTrack(t: InternalTrack): Track {
    return {
      trackId: t.trackId,
      label: t.label,
      confidence: t.confidence,
      box: [t.box[0], t.box[1], t.box[2], t.box[3]],
      smearedConfidence: t.smearedConfidence,
      age: t.age,
      misses: t.misses,
      colorSignature: t.colorSignature ? { ...t.colorSignature } : undefined,
      stable: t.hits >= STABLE_HITS && t.smearedConfidence >= STABLE_CONF,
      dominEnce: t.age > 0 ? Math.min(1, t.matchedFrames / t.age) : 0,
    };
  }

  /** Greedy first-fit on descending score; pairs must be pre-sorted. */
  function assignGreedy(
    pairs: Pair[],
    claimedTracks: boolean[],
    claimedDets: boolean[],
    minScore: number,
    out: Map<number, number>
  ): void {
    for (const p of pairs) {
      if (p.score < minScore) break; // sorted descending — nothing else can qualify
      if (claimedTracks[p.trackIdx] || claimedDets[p.detIdx]) continue;
      claimedTracks[p.trackIdx] = true;
      claimedDets[p.detIdx] = true;
      out.set(p.trackIdx, p.detIdx);
    }
  }

  function update(objects: TrackedDetection[]): Track[] {
    const dets = objects;
    const claimedTracks = new Array<boolean>(tracks.length).fill(false);
    const claimedDets = new Array<boolean>(dets.length).fill(false);
    const matches = new Map<number, number>();

    for (const t of tracks) t.age += 1;

    // Pass 1: high-confidence detections, greedy by IoU.
    const highPairs: Pair[] = [];
    for (let d = 0; d < dets.length; d++) {
      if (dets[d].confidence < highConfThreshold) continue;
      for (let t = 0; t < tracks.length; t++) {
        if (!sameFamily(tracks[t].label, dets[d].label)) continue;
        const iou = boxIoU(tracks[t].box, dets[d].box);
        if (iou >= iouThreshold) highPairs.push({ trackIdx: t, detIdx: d, score: iou });
      }
    }
    highPairs.sort(
      (a, b) => b.score - a.score || a.trackIdx - b.trackIdx || a.detIdx - b.detIdx
    );
    assignGreedy(highPairs, claimedTracks, claimedDets, iouThreshold, matches);

    // Pass 2: remaining (lower-confidence) detections, greedy by IoU.
    const lowPairs: Pair[] = [];
    for (let d = 0; d < dets.length; d++) {
      if (claimedDets[d]) continue;
      for (let t = 0; t < tracks.length; t++) {
        if (claimedTracks[t] || !sameFamily(tracks[t].label, dets[d].label)) continue;
        const iou = boxIoU(tracks[t].box, dets[d].box);
        if (iou >= iouThreshold) lowPairs.push({ trackIdx: t, detIdx: d, score: iou });
      }
    }
    lowPairs.sort(
      (a, b) => b.score - a.score || a.trackIdx - b.trackIdx || a.detIdx - b.detIdx
    );
    assignGreedy(lowPairs, claimedTracks, claimedDets, iouThreshold, matches);

    // Pass 3: appearance fallback — same label family, similar color, centroid close.
    const fallbackPairs: Pair[] = [];
    for (let d = 0; d < dets.length; d++) {
      if (claimedDets[d]) continue;
      const dc = centroid(dets[d].box);
      for (let t = 0; t < tracks.length; t++) {
        if (claimedTracks[t] || !sameFamily(tracks[t].label, dets[d].label)) continue;
        const dist = signatureDistance(tracks[t].colorSignature, dets[d].colorSignature);
        if (dist > APPEARANCE_MAX_DISTANCE) continue;
        const tc = centroid(tracks[t].box);
        const cd = Math.hypot(dc[0] - tc[0], dc[1] - tc[1]);
        const radius =
          CENTROID_RADIUS_FACTOR * (linearSize(tracks[t].box) + linearSize(dets[d].box)) / 2;
        if (cd > radius) continue;
        // Prefer the closest appearance with the nearest centroid.
        const score = (1 - dist) * 0.75 + (1 - Math.min(1, cd / radius)) * 0.25;
        fallbackPairs.push({ trackIdx: t, detIdx: d, score });
      }
    }
    fallbackPairs.sort(
      (a, b) => b.score - a.score || a.trackIdx - b.trackIdx || a.detIdx - b.detIdx
    );
    assignGreedy(fallbackPairs, claimedTracks, claimedDets, 0, matches);

    // Apply matches.
    for (const [t, d] of matches) {
      const track = tracks[t];
      const det = dets[d];
      track.box = smoothBox(track.box, det.box, SMOOTH_ALPHA);
      track.confidence = det.confidence;
      track.smearedConfidence =
        track.smearedConfidence + SMOOTH_ALPHA * (det.confidence - track.smearedConfidence);
      if (det.colorSignature) {
        if (track.colorSignature) {
          const a = track.colorSignature;
          const b = det.colorSignature;
          track.colorSignature = {
            r: a.r + SMOOTH_ALPHA * (b.r - a.r),
            g: a.g + SMOOTH_ALPHA * (b.g - a.g),
            b: a.b + SMOOTH_ALPHA * (b.b - a.b),
            warm: a.warm + SMOOTH_ALPHA * (b.warm - a.warm),
            dark: a.dark + SMOOTH_ALPHA * (b.dark - a.dark),
            bright: a.bright + SMOOTH_ALPHA * (b.bright - a.bright),
          };
        } else {
          track.colorSignature = { ...det.colorSignature };
        }
      }
      track.hits += 1;
      track.matchedFrames += 1;
      track.misses = 0;
    }

    // Unmatched tracks age out; unmatched detections open new tracks.
    let lostThisFrame = 0;
    const survivors: InternalTrack[] = [];
    for (let t = 0; t < tracks.length; t++) {
      if (matches.has(t)) {
        survivors.push(tracks[t]);
        continue;
      }
      tracks[t].misses += 1;
      if (tracks[t].misses > maxMisses) {
        lostThisFrame += 1;
      } else {
        survivors.push(tracks[t]);
      }
    }
    tracks = survivors;

    let newThisFrame = 0;
    for (let d = 0; d < dets.length; d++) {
      if (claimedDets[d]) continue;
      const det = dets[d];
      tracks.push({
        trackId: `t${nextId++}`,
        label: det.label,
        confidence: det.confidence,
        box: [det.box[0], det.box[1], det.box[2], det.box[3]],
        smearedConfidence: det.confidence,
        age: 1,
        misses: 0,
        hits: 1,
        matchedFrames: 1,
        colorSignature: det.colorSignature ? { ...det.colorSignature } : undefined,
      });
      newThisFrame += 1;
    }

    // Enforce the hard cap: drop the least-established tracks first.
    if (tracks.length > maxTracks) {
      const ranked = [...tracks].sort((a, b) => {
        if (a.matchedFrames !== b.matchedFrames) return b.matchedFrames - a.matchedFrames;
        const da = a.age > 0 ? a.matchedFrames / a.age : 0;
        const db = b.age > 0 ? b.matchedFrames / b.age : 0;
        if (da !== db) return db - da;
        return a.trackId < b.trackId ? -1 : 1;
      });
      const keep = new Set(ranked.slice(0, maxTracks).map((t) => t.trackId));
      tracks = tracks.filter((t) => keep.has(t.trackId));
    }

    const out = tracks.map(toTrack);
    const stableCount = out.filter((t) => t.stable).length;
    lastStats = {
      activeTracks: out.length,
      newThisFrame,
      lostThisFrame,
      stableFraction: out.length ? stableCount / out.length : 0,
    };
    return out;
  }

  function reset(): void {
    tracks = [];
    nextId = 1;
    lastStats = { activeTracks: 0, newThisFrame: 0, lostThisFrame: 0, stableFraction: 0 };
  }

  function stats(): TrackerStats {
    return { ...lastStats };
  }

  return { update, reset, stats };
}