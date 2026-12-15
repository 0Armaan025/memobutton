import { describe, it, expect } from "vitest";
import {
  COLOR_MATCH_MAX_DISTANCE,
  applyRetention,
  compactSightings,
  dedupeSightings,
  signatureDistance,
  summarizeMemory,
} from "../memoryHygiene";
import type { ColorSignature } from "../identity";
import type { Sighting, StoredObject } from "../memory";

const DAY = 86_400_000;
const NOW = 1_700_000_000_000; // fixed clock, no Date.now() dependency

const blueBottle: ColorSignature = { r: 40, g: 60, b: 200, warm: 0.1, dark: 0.2, bright: 0.6 };
const blueBottleAgain: ColorSignature = { r: 44, g: 64, b: 196, warm: 0.12, dark: 0.2, bright: 0.6 };
const redBottle: ColorSignature = { r: 200, g: 40, b: 40, warm: 0.9, dark: 0.05, bright: 0.4 };

function rel(subject: string, predicate: string, object: string, confidence: number) {
  return { subject, predicate, object, confidence };
}

function blobOfSize(bytes: number): Blob {
  return new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
}

function sighting(over: Partial<Sighting> = {}): Sighting {
  return {
    id: "s-1",
    objectId: "obj-1",
    name: "blue bottle",
    label: "bottle",
    status: "VERIFIED",
    confidence: 0.8,
    timestamp: NOW - 10_000,
    sceneLabel: "kitchen",
    imageBlob: null,
    relationships: [],
    signature: { color: blueBottle, relativeArea: 0.05 },
    heuristic: false,
    ...over,
  };
}

function storedObject(over: Partial<StoredObject> = {}): StoredObject {
  return {
    objectId: "obj-1",
    name: "blue bottle",
    label: "bottle",
    status: "VERIFIED",
    confidence: 0.9,
    lastSeenTimestamp: NOW,
    lastSeenScene: "kitchen",
    lastLocations: ["kitchen"],
    lastImageBlob: null,
    history: [],
    createdAt: NOW - 5 * DAY,
    updatedAt: NOW,
    ...over,
  };
}

describe("signatureDistance", () => {
  it("is 0 for identical signatures and larger for different colours", () => {
    expect(signatureDistance(blueBottle, blueBottle)).toBe(0);
    expect(signatureDistance(blueBottle, blueBottleAgain)).toBeLessThan(COLOR_MATCH_MAX_DISTANCE);
    expect(signatureDistance(blueBottle, redBottle)).toBeGreaterThan(COLOR_MATCH_MAX_DISTANCE);
  });
});

describe("dedupeSightings", () => {
  it("collapses same-object burst in one scene, keeping the earliest with merged evidence", () => {
    const earliest = sighting({
      id: "s-early",
      timestamp: NOW - 5_000,
      confidence: 0.62,
      relationships: [rel("blue bottle", "on", "table", 0.7)],
      ocrText: "aqua",
    });
    const later = sighting({
      id: "s-late",
      timestamp: NOW - 1_000,
      confidence: 0.94,
      status: "VERIFIED",
      signature: { color: blueBottleAgain, relativeArea: 0.05 },
      relationships: [rel("blue bottle", "near", "cup", 0.8), rel("blue bottle", "on", "table", 0.95)],
      notes: "preferred bottle",
    });
    const far = sighting({
      id: "s-far",
      timestamp: NOW - 60_000, // outside the 20s default window vs. the earliest
      confidence: 0.5,
    });

    const result = dedupeSightings([far, later, earliest]);

    expect(result).toHaveLength(2);
    const merged = result.find((s) => s.id === "s-early")!;
    expect(merged).toBeDefined();
    expect(merged.timestamp).toBe(NOW - 5_000); // earliest anchor kept
    expect(merged.confidence).toBe(0.94); // max confidence merged
    expect(merged.relationships).toEqual([
      rel("blue bottle", "on", "table", 0.95), // highest confidence per triple
      rel("blue bottle", "near", "cup", 0.8),
    ]);
    expect(merged.ocrText).toBe("aqua");
    expect(merged.notes).toBe("preferred bottle");
    expect(result.find((s) => s.id === "s-far")).toBeDefined(); // outside window survives
  });

  it("keeps the same object in different scenes separate", () => {
    const kitchen = sighting({ id: "k", sceneLabel: "kitchen", timestamp: NOW - 1_000 });
    const office = sighting({ id: "o", sceneLabel: "office", timestamp: NOW - 2_000 });
    expect(dedupeSightings([kitchen, office])).toHaveLength(2);
  });

  it("keeps the same object with dissimilar colours separate", () => {
    const blue = sighting({ id: "b", timestamp: NOW - 1_000 });
    const red = sighting({
      id: "r",
      timestamp: NOW - 2_000,
      confidence: 0.9,
      signature: { color: redBottle, relativeArea: 0.05 },
    });
    expect(dedupeSightings([blue, red])).toHaveLength(2);
  });

  it("keeps different objects separate", () => {
    const bottle = sighting({ id: "b", objectId: "obj-1", timestamp: NOW - 1_000 });
    const cup = sighting({
      id: "c",
      objectId: "obj-2",
      label: "cup",
      name: "blue cup",
      timestamp: NOW - 2_000,
    });
    expect(dedupeSightings([bottle, cup])).toHaveLength(2);
  });

  it("respects a custom withinSeconds window (boundary inclusive)", () => {
    const base = sighting({ id: "base", timestamp: NOW });
    const justInside = sighting({ id: "in", timestamp: NOW + 5_000 });
    const justOutside = sighting({ id: "out", timestamp: NOW + 5_001 });

    expect(dedupeSightings([base, justInside], 5)).toHaveLength(1);
    expect(dedupeSightings([base, justOutside], 5)).toHaveLength(2);
  });

  it("uses the 20s default window and is inclusive at the boundary", () => {
    const base = sighting({ id: "base", timestamp: NOW });
    const at20 = sighting({ id: "at20", timestamp: NOW + 20_000 });
    const at21 = sighting({ id: "at21", timestamp: NOW + 20_001 });
    expect(dedupeSightings([base, at20])).toHaveLength(1);
    expect(dedupeSightings([base, at21])).toHaveLength(2);
  });

  it("does not mutate its input", () => {
    const a = sighting({ id: "a", confidence: 0.5, relationships: [rel("x", "on", "y", 0.5)] });
    const b = sighting({ id: "b", timestamp: NOW - 1_000, confidence: 0.9 });
    const snapshot = JSON.stringify([a, b], (k, v) => (v instanceof Blob ? "<blob>" : v));
    dedupeSightings([a, b]);
    expect(JSON.stringify([a, b], (k, v) => (v instanceof Blob ? "<blob>" : v))).toBe(snapshot);
  });

  it("handles an empty list", () => {
    expect(dedupeSightings([])).toEqual([]);
  });
});

describe("applyRetention", () => {
  it("keeps records exactly maxAgeDays old and expires older ones", () => {
    const exactly = sighting({ id: "exact", timestamp: NOW - 30 * DAY });
    const inside = sighting({ id: "inside", timestamp: NOW - 29 * DAY });
    const older = sighting({ id: "older", timestamp: NOW - 30 * DAY - 1 });

    const { kept, expired } = applyRetention([exactly, inside, older], 30, NOW);

    expect(kept.map((s) => s.id)).toEqual(["exact", "inside"]);
    expect(expired.map((s) => s.id)).toEqual(["older"]);
  });

  it("keeps everything when maxAgeDays is 0 (keep forever)", () => {
    const ancient = [sighting({ id: "a", timestamp: NOW - 999 * DAY }), sighting({ id: "b", timestamp: NOW })];
    const { kept, expired } = applyRetention(ancient, 0, NOW);
    expect(kept).toHaveLength(2);
    expect(expired).toEqual([]);
  });

  it("treats a negative maxAgeDays as keep-forever and a bad value as keep-forever", () => {
    const list = [sighting({ id: "a", timestamp: 1 })];
    expect(applyRetention(list, -5, NOW).kept).toHaveLength(1);
    expect(applyRetention(list, Number.NaN, NOW).kept).toHaveLength(1);
  });

  it("uses the injected now, defaulting to Date.now()", () => {
    const fresh = sighting({ id: "d", timestamp: Date.now() - 3_600_000 });
    const ancient = sighting({ id: "old", timestamp: Date.now() - 40 * DAY });
    const result = applyRetention([fresh, ancient], 1);
    expect(result.kept.map((s) => s.id)).toEqual(["d"]);
    expect(result.expired.map((s) => s.id)).toEqual(["old"]);
  });

  it("handles an empty list", () => {
    expect(applyRetention([], 7, NOW)).toEqual({ kept: [], expired: [] });
  });
});

describe("compactSightings", () => {
  it("releases superseded blobs and reports the released bytes", () => {
    const older = sighting({ id: "old", timestamp: NOW - 5_000, imageBlob: blobOfSize(2048) });
    const newer = sighting({ id: "new", timestamp: NOW, imageBlob: blobOfSize(4096) });
    const textOnly = sighting({ id: "text", objectId: "obj-2", timestamp: NOW, imageBlob: null });

    const result = compactSightings([older, newer, textOnly]);

    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(3);
    expect(result.releasedBytes).toBe(2048);
    expect(result.find((s) => s.id === "old")!.imageBlob).toBeNull();
    expect(result.find((s) => s.id === "new")!.imageBlob).not.toBeNull();
    expect(result.find((s) => s.id === "new")!.imageBlob!.size).toBe(4096);
    expect(result.find((s) => s.id === "text")!.imageBlob).toBeNull();
  });

  it("releases nothing when every object has a single image", () => {
    const a = sighting({ id: "a", objectId: "obj-1", imageBlob: blobOfSize(100) });
    const b = sighting({ id: "b", objectId: "obj-2", imageBlob: blobOfSize(250) });
    const result = compactSightings([a, b]);
    expect(result.releasedBytes).toBe(0);
    expect(result.map((s) => s.imageBlob?.size ?? null)).toEqual([100, 250]);
  });

  it("releases every superseded image when three sightings pile up", () => {
    const t1 = sighting({ id: "t1", timestamp: NOW - 9_000, imageBlob: blobOfSize(100) });
    const t2 = sighting({ id: "t2", timestamp: NOW - 3_000, imageBlob: blobOfSize(200) });
    const t3 = sighting({ id: "t3", timestamp: NOW, imageBlob: blobOfSize(300) });
    const result = compactSightings([t3, t2, t1]); // deliberately unsorted
    expect(result.releasedBytes).toBe(300);
    expect(result.find((s) => s.id === "t1")!.imageBlob).toBeNull();
    expect(result.find((s) => s.id === "t2")!.imageBlob).toBeNull();
    expect(result.find((s) => s.id === "t3")!.imageBlob!.size).toBe(300);
  });

  it("keeps a record whose blob has no sibling for that object", () => {
    const only = sighting({ id: "only", imageBlob: blobOfSize(512) });
    const result = compactSightings([only, sighting({ id: "none", objectId: "obj-2" })]);
    expect(result.releasedBytes).toBe(0);
    expect(result[0].imageBlob!.size).toBe(512);
  });

  it("does not mutate the input sightings", () => {
    const older = sighting({ id: "old", timestamp: NOW - 5_000, imageBlob: blobOfSize(64) });
    const newer = sighting({ id: "new", timestamp: NOW, imageBlob: blobOfSize(128) });
    compactSightings([older, newer]);
    expect(older.imageBlob).not.toBeNull();
    expect(older.imageBlob!.size).toBe(64);
  });

  it("releases nothing for an empty list", () => {
    const result = compactSightings([]);
    expect(result.releasedBytes).toBe(0);
    expect(result).toHaveLength(0);
  });
});

describe("summarizeMemory", () => {
  it("counts statuses, timestamps and scenes", () => {
    const objects: StoredObject[] = [
      storedObject({ objectId: "obj-1", status: "VERIFIED", createdAt: NOW - 5 * DAY, lastSeenTimestamp: NOW, updatedAt: NOW, lastSeenScene: "kitchen" }),
      storedObject({ objectId: "obj-2", name: "mug", status: "NEEDS VERIFICATION", createdAt: 1000, lastSeenTimestamp: 1000, updatedAt: 1000, lastSeenScene: "kitchen" }),
      storedObject({ objectId: "obj-3", name: "chair", status: "UNIDENTIFIED", createdAt: 4000, lastSeenTimestamp: 4000, updatedAt: 4000, lastSeenScene: "office" }),
      storedObject({ objectId: "obj-4", name: "lamp", status: "VERIFIED", createdAt: 3000, lastSeenTimestamp: 5000, updatedAt: 5000, lastSeenScene: "desk" }),
    ];

    const summary = summarizeMemory(objects);

    expect(summary.totalObjects).toBe(4);
    expect(summary.verified).toBe(2);
    expect(summary.needsVerification).toBe(1);
    expect(summary.unidentified).toBe(1);
    expect(summary.verified + summary.needsVerification + summary.unidentified).toBe(summary.totalObjects);
    expect(summary.oldestTimestamp).toBe(1000);
    expect(summary.newestTimestamp).toBe(NOW);
    expect(summary.scenes).toEqual([
      { scene: "kitchen", count: 2 },
      { scene: "desk", count: 1 },
      { scene: "office", count: 1 },
    ]);
  });

  it("returns null timestamps and no scenes for empty input", () => {
    expect(summarizeMemory([])).toEqual({
      totalObjects: 0,
      verified: 0,
      needsVerification: 0,
      unidentified: 0,
      oldestTimestamp: null,
      newestTimestamp: null,
      scenes: [],
    });
  });
});