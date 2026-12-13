import { describe, it, expect } from "vitest";
import { mapFlorenceObjects } from "../florence";

describe("mapFlorenceObjects", () => {
  it("maps Florence bboxes to DetectedObject boxes", () => {
    const out = mapFlorenceObjects({
      labels: ["a blue bottle", "books", "chair"],
      bboxes: [[10, 20, 60, 100], [100, 30, 180, 90], [200, 100, 300, 200]],
    }, 400, 300);
    expect(out.length).toBe(3);
    expect(out[0].label).toBe("blue bottle");
    expect(out[0].box).toEqual([10, 20, 50, 80]);
    expect(out[1].label).toBe("books");
  });

  it("clamps boxes to frame bounds", () => {
    const out = mapFlorenceObjects({ labels: ["bottle"], bboxes: [[-5, -5, 1000, 1000]] }, 100, 100);
    expect(out[0].box[0]).toBe(0);
    expect(out[0].box[2]).toBeLessThanOrEqual(100);
  });

  it("returns empty for missing/malformed results", () => {
    expect(mapFlorenceObjects(null, 100, 100)).toEqual([]);
    expect(mapFlorenceObjects({ labels: [], bboxes: [] }, 100, 100)).toEqual([]);
  });
});
