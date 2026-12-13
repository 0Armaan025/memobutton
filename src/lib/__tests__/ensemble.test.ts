import { describe, it, expect } from "vitest";
import { combineDetections } from "../ensemble";
import type { DetectedObject } from "../scene";

const o = (label: string, confidence: number, box: [number, number, number, number]): DetectedObject => ({ label, confidence, box, area: box[2] * box[3] });

describe("combineDetections", () => {
  it("merges the same object seen by two models and boosts confidence", () => {
    const out = combineDetections([
      { engine: "coco", objects: [o("bottle", 0.8, [10, 10, 40, 60])] },
      { engine: "florence", objects: [o("water bottle", 0.75, [12, 11, 42, 62])] },
    ]);
    expect(out.length).toBe(1);
    expect(out[0].sources).toEqual(["coco", "florence"]);
    expect(out[0].confidence).toBeGreaterThan(0.8);
    expect(out[0].agreement).toBe(2);
  });

  it("keeps distinct objects separate", () => {
    const out = combineDetections([
      { engine: "coco", objects: [o("bottle", 0.8, [10, 10, 40, 60]), o("chair", 0.7, [200, 200, 50, 50])] },
    ]);
    expect(out.length).toBe(2);
  });

  it("does not merge different families that overlap", () => {
    const out = combineDetections([
      { engine: "coco", objects: [o("bottle", 0.8, [10, 10, 40, 60])] },
      { engine: "florence", objects: [o("cup", 0.7, [10, 10, 40, 60])] },
    ]);
    expect(out.length).toBe(2);
  });

  it("sorts agreement first", () => {
    const out = combineDetections([
      { engine: "a", objects: [o("bottle", 0.9, [10, 10, 40, 60])] },
      { engine: "b", objects: [o("bottle", 0.6, [10, 10, 40, 60])] },
      { engine: "a", objects: [o("chair", 0.99, [200, 200, 50, 50])] },
    ]);
    expect(out[0].label).toBe("bottle");
    expect(out[0].agreement).toBe(2);
  });
});
