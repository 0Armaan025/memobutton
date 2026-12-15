import { describe, it, expect } from "vitest";
import {
  createTracker,
  boxIoU,
  centroid,
  signatureDistance,
  smoothBox,
  type Box,
  type TrackedDetection,
} from "../tracker";
import type { ColorSignature } from "../identity";

function det(
  label: string,
  confidence: number,
  box: Box,
  colorSignature?: ColorSignature
): TrackedDetection {
  return {
    label,
    confidence,
    box,
    area: box[2] * box[3],
    colorSignature,
  };
}

const RED: ColorSignature = { r: 200, g: 40, b: 40, warm: 0.8, dark: 0.1, bright: 0.3 };
const RED_SIMILAR: ColorSignature = { r: 190, g: 48, b: 48, warm: 0.77, dark: 0.12, bright: 0.31 };
const BLUE: ColorSignature = { r: 40, g: 60, b: 200, warm: 0.05, dark: 0.2, bright: 0.25 };

describe("boxIoU", () => {
  it("is 1 for identical boxes", () => {
    expect(boxIoU([10, 20, 30, 40], [10, 20, 30, 40])).toBe(1);
  });

  it("is 0 for disjoint boxes", () => {
    expect(boxIoU([0, 0, 10, 10], [100, 100, 10, 10])).toBe(0);
  });

  it("is 1/3 for exactly half-overlapping boxes", () => {
    // 10x10 boxes offset by 5: intersection 50, union 150
    expect(boxIoU([0, 0, 10, 10], [5, 0, 10, 10])).toBeCloseTo(1 / 3, 10);
    expect(boxIoU([0, 0, 10, 10], [5, 0, 10, 10])).toBeCloseTo(0.3333, 4);
  });

  it("is 0 when a box has no area", () => {
    expect(boxIoU([0, 0, 0, 10], [0, 0, 10, 10])).toBe(0);
  });
});

describe("centroid", () => {
  it("returns the box center", () => {
    expect(centroid([10, 20, 30, 40])).toEqual([25, 40]);
  });
});

describe("signatureDistance", () => {
  it("is 0 for identical signatures", () => {
    expect(signatureDistance(RED, RED)).toBe(0);
  });

  it("is 0 when both signatures are absent", () => {
    expect(signatureDistance(null, null)).toBe(0);
  });

  it("is 1 when only one signature is present", () => {
    expect(signatureDistance(RED, null)).toBe(1);
    expect(signatureDistance(undefined, RED)).toBe(1);
  });

  it("stays within 0..1 and separates red from blue", () => {
    const d = signatureDistance(RED, BLUE);
    expect(d).toBeGreaterThan(0.3);
    expect(d).toBeLessThanOrEqual(1);
    expect(d).toBeGreaterThanOrEqual(0);
    expect(signatureDistance(RED, RED_SIMILAR)).toBeLessThan(0.1);
  });
});

describe("smoothBox", () => {
  it("averages boxes at alpha 0.5", () => {
    expect(smoothBox([0, 0, 10, 10], [20, 10, 10, 10], 0.5)).toEqual([10, 5, 10, 10]);
  });

  it("returns prev at alpha 0 and next at alpha 1", () => {
    expect(smoothBox([0, 0, 10, 10], [20, 10, 12, 14], 0)).toEqual([0, 0, 10, 10]);
    expect(smoothBox([0, 0, 10, 10], [20, 10, 12, 14], 1)).toEqual([20, 10, 12, 14]);
  });
});

describe("createTracker — single object continuity", () => {
  it("keeps ONE track across 5 jittering frames with rising stability", () => {
    const t = createTracker();
    const jitter = [0, 2, -1, 1, -2];
    let last: ReturnType<typeof t.update> = [];
    const ids = new Set<string>();
    for (let f = 0; f < 5; f++) {
      const j = jitter[f];
      last = t.update([det("bottle", 0.6, [100 + j, 100 + j, 40, 40], RED)]);
      expect(last.length).toBe(1);
      ids.add(last[0].trackId);
    }
    expect(ids.size).toBe(1);
    const track = last[0];
    expect(track.age).toBe(5);
    expect(track.misses).toBe(0);
    // stability rises with consecutive matches
    expect(track.stable).toBe(true);
    expect(track.smearedConfidence).toBeCloseTo(0.6, 6);
    expect(track.box[0]).toBeGreaterThan(95);
    expect(track.box[0]).toBeLessThan(105);
    expect(track.dominEnce).toBe(1);
  });

  it("is not stable before 3 consecutive matched frames", () => {
    const t = createTracker();
    const f1 = t.update([det("bottle", 0.6, [100, 100, 40, 40], RED)]);
    const f2 = t.update([det("bottle", 0.6, [101, 100, 40, 40], RED)]);
    const f3 = t.update([det("bottle", 0.6, [102, 100, 40, 40], RED)]);
    expect(f1[0].stable).toBe(false);
    expect(f2[0].stable).toBe(false);
    expect(f3[0].stable).toBe(true);
  });
});

describe("createTracker — distinct objects", () => {
  it("keeps same-label objects at different positions separate", () => {
    const t = createTracker();
    let last: ReturnType<typeof t.update> = [];
    for (let f = 0; f < 4; f++) {
      const j = f % 2 === 0 ? 0 : 1;
      last = t.update([
        det("bottle", 0.7, [50 + j, 50, 40, 40], RED),
        det("bottle", 0.7, [400 + j, 50, 40, 40], BLUE),
      ]);
      expect(last.length).toBe(2);
    }
    const ids = last.map((x) => x.trackId);
    expect(ids[0]).not.toBe(ids[1]);
    const left = last.find((x) => centroid(x.box)[0] < 200);
    const right = last.find((x) => centroid(x.box)[0] > 200);
    expect(left).toBeDefined();
    expect(right).toBeDefined();
    // smoothed boxes track the jittered mean (0,1,0,1 -> 50.625 / 400.625)
    expect(centroid(left!.box)[0]).toBeCloseTo(70.625, 6);
    expect(centroid(right!.box)[0]).toBeCloseTo(420.625, 6);
    expect(left!.box[2]).toBeCloseTo(40, 6);
  });
});

describe("createTracker — occlusion", () => {
  it("survives a 2-frame occlusion (maxMisses=3) and resumes the same trackId", () => {
    const t = createTracker({ maxMisses: 3 });
    const f1 = t.update([det("bottle", 0.6, [100, 100, 40, 40], RED)]);
    const firstId = f1[0].trackId;

    const f2 = t.update([]);
    expect(f2.length).toBe(1);
    expect(f2[0].trackId).toBe(firstId);
    expect(f2[0].misses).toBe(1);

    const f3 = t.update([]);
    expect(f3[0].misses).toBe(2);
    expect(f3[0].trackId).toBe(firstId);

    const f4 = t.update([det("bottle", 0.6, [102, 100, 40, 40], RED)]);
    expect(f4.length).toBe(1);
    expect(f4[0].trackId).toBe(firstId);
    expect(f4[0].misses).toBe(0);
    expect(f4[0].dominEnce).toBeCloseTo(0.5, 6); // matched on frames 1 and 4 of 4
  });

  it("drops a track occluded longer than maxMisses and creates a new trackId", () => {
    const t = createTracker({ maxMisses: 3 });
    const f1 = t.update([det("bottle", 0.6, [100, 100, 40, 40], RED)]);
    const firstId = f1[0].trackId;

    t.update([]); // misses 1
    t.update([]); // misses 2
    const f4 = t.update([]); // misses 3 — still alive
    expect(f4.length).toBe(1);
    expect(f4[0].misses).toBe(3);

    const f5 = t.update([]); // misses 4 > maxMisses — dropped
    expect(f5.length).toBe(0);
    expect(t.stats().lostThisFrame).toBe(1);
    expect(t.stats().activeTracks).toBe(0);

    const f6 = t.update([det("bottle", 0.6, [100, 100, 40, 40], RED)]);
    expect(f6.length).toBe(1);
    expect(f6[0].trackId).not.toBe(firstId);
  });
});

describe("createTracker — appearance fallback", () => {
  it("resumes the same track for a same-family object that moved beyond IoU with similar color", () => {
    const t = createTracker({ iouThreshold: 0.4 });
    const f1 = t.update([det("bottle", 0.7, [100, 100, 40, 40], RED)]);
    const firstId = f1[0].trackId;
    const iou = boxIoU([100, 100, 40, 40], [155, 100, 40, 40]);
    expect(iou).toBe(0); // moved past the IoU threshold

    const f2 = t.update([det("bottle", 0.7, [155, 100, 40, 40], RED_SIMILAR)]);
    expect(f2.length).toBe(1);
    expect(f2[0].trackId).toBe(firstId);
    // centroid moved by 55 <= 1.5 * 40
    expect(centroid(f2[0].box)[0]).toBeGreaterThan(130);
    expect(f2[0].age).toBe(2);
  });

  it("does NOT resume the track when the color signature is dissimilar", () => {
    const t = createTracker({ iouThreshold: 0.4 });
    const f1 = t.update([det("bottle", 0.7, [100, 100, 40, 40], RED)]);
    const firstId = f1[0].trackId;

    const f2 = t.update([det("bottle", 0.7, [155, 100, 40, 40], BLUE)]);
    expect(f2.length).toBe(2);
    expect(t.stats().newThisFrame).toBe(1);
    // the old track is only coasting on its miss budget — the detection opened a new one
    const old = f2.find((x) => x.trackId === firstId);
    expect(old).toBeDefined();
    expect(old!.misses).toBe(1);
    const fresh = f2.find((x) => x.trackId !== firstId);
    expect(fresh).toBeDefined();
    expect(fresh!.age).toBe(1);
    expect(fresh!.colorSignature).toEqual(BLUE);
  });
});

describe("createTracker — stats", () => {
  it("reflects new and lost counts across frames", () => {
    const t = createTracker({ maxMisses: 0 });
    t.update([det("bottle", 0.7, [50, 50, 40, 40], RED), det("cup", 0.7, [300, 50, 40, 40], BLUE)]);
    expect(t.stats()).toEqual({
      activeTracks: 2,
      newThisFrame: 2,
      lostThisFrame: 0,
      stableFraction: 0,
    });

    t.update([det("bottle", 0.7, [51, 50, 40, 40], RED)]);
    expect(t.stats().activeTracks).toBe(1);
    expect(t.stats().newThisFrame).toBe(0);
    expect(t.stats().lostThisFrame).toBe(1);

    t.update([det("bottle", 0.7, [52, 50, 40, 40], RED), det("cup", 0.7, [300, 50, 40, 40], BLUE)]);
    expect(t.stats().activeTracks).toBe(2);
    expect(t.stats().newThisFrame).toBe(1);
    expect(t.stats().lostThisFrame).toBe(0);
  });

  it("reports stableFraction 1 once every active track is stable", () => {
    const t = createTracker();
    for (let f = 0; f < 3; f++) {
      t.update([det("bottle", 0.6, [100 + f, 100, 40, 40], RED)]);
    }
    expect(t.stats().stableFraction).toBe(1);
    expect(t.stats().activeTracks).toBe(1);
  });

  it("reset() clears tracks and restarts track ids", () => {
    const t = createTracker();
    const first = t.update([det("bottle", 0.6, [10, 10, 40, 40], RED)]);
    expect(first[0].trackId).toBe("t1");
    t.update([det("bottle", 0.6, [12, 10, 40, 40], RED)]);
    t.reset();
    expect(t.stats()).toEqual({
      activeTracks: 0,
      newThisFrame: 0,
      lostThisFrame: 0,
      stableFraction: 0,
    });
    const after = t.update([det("bottle", 0.6, [10, 10, 40, 40], RED)]);
    expect(after[0].trackId).toBe("t1");
    expect(after[0].age).toBe(1);
  });
});

describe("createTracker — association details", () => {
  it("prefers the highest-IoU track for a new detection", () => {
    const t = createTracker();
    t.update([det("bottle", 0.7, [100, 100, 40, 40], RED)]);
    const frames = t.update([det("bottle", 0.7, [101, 100, 40, 40], RED)]);
    expect(frames.length).toBe(1);
    expect(frames[0].age).toBe(2);
  });

  it("accepts low-confidence detections through the second IoU pass", () => {
    const t = createTracker();
    const f1 = t.update([det("bottle", 0.6, [100, 100, 40, 40], RED)]);
    const f2 = t.update([det("bottle", 0.3, [104, 100, 40, 40], RED)]);
    expect(f2.length).toBe(1);
    expect(f2[0].trackId).toBe(f1[0].trackId);
    expect(f2[0].confidence).toBe(0.3);
  });

  it("keeps cross-label detections as separate tracks", () => {
    const t = createTracker();
    t.update([det("bottle", 0.7, [100, 100, 40, 40], RED)]);
    const f = t.update([det("cup", 0.7, [100, 100, 40, 40], RED)]);
    expect(f.length).toBe(2);
    expect(t.stats().newThisFrame).toBe(1);
  });

  it("trims to maxTracks, keeping the most established tracks", () => {
    const t = createTracker({ maxTracks: 2 });
    t.update([det("bottle", 0.7, [50, 50, 40, 40], RED), det("cup", 0.7, [300, 50, 40, 40], BLUE)]);
    t.update([
      det("bottle", 0.7, [51, 50, 40, 40], RED),
      det("cup", 0.7, [301, 50, 40, 40], BLUE),
    ]);
    const f = t.update([
      det("bottle", 0.7, [52, 50, 40, 40], RED),
      det("cup", 0.7, [302, 50, 40, 40], BLUE),
      det("book", 0.7, [500, 50, 40, 40], RED),
    ]);
    expect(f.length).toBe(2);
    expect(f.some((x) => x.label === "book")).toBe(false);
    expect(t.stats().activeTracks).toBe(2);
  });
});