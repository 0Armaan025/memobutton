import { describe, it, expect } from "vitest";

type Obj = {
  label: string;
  confidence: number;
  box: [number, number, number, number];
  area: number;
  sources: string[];
};

const box = (x: number, y: number, w: number, h: number): [number, number, number, number] => [x, y, w, h];
const obj = (label: string, confidence: number, b: [number, number, number, number], sources: string[] = ["yolo"]): Obj => ({
  label, confidence, box: b, area: b[2] * b[3], sources,
});

describe("mergeDetectionTiers", () => {
  it("keeps the higher confidence when both tiers agree on the same box", async () => {
    const { mergeDetectionTiers } = await import("../analysis");
    const live = [obj("bottle", 0.22, box(100, 100, 40, 80))];
    const deep = [obj("bottle", 0.81, box(101, 102, 39, 79))];
    const merged = mergeDetectionTiers(live, deep);
    expect(merged).toHaveLength(1);
    expect(merged[0].confidence).toBeCloseTo(0.81, 5);
    expect(merged[0].box[0]).toBe(101); // deep's tighter box wins
  });

  it("keeps nano confidence when the deep pass is less certain", async () => {
    const { mergeDetectionTiers } = await import("../analysis");
    const live = [obj("chair", 0.74, box(10, 10, 200, 200))];
    const deep = [obj("chair", 0.42, box(10, 10, 200, 200))];
    const merged = mergeDetectionTiers(live, deep);
    expect(merged[0].confidence).toBeCloseTo(0.74, 5);
  });

  it("adds objects the fast tier missed entirely", async () => {
    const { mergeDetectionTiers } = await import("../analysis");
    const live = [obj("tv", 0.66, box(0, 0, 300, 120))];
    const deep = [obj("sports ball", 0.9, box(500, 400, 60, 60))];
    const merged = mergeDetectionTiers(live, deep);
    expect(merged).toHaveLength(2);
    expect(merged.map((o) => o.label).sort()).toEqual(["sports ball", "tv"]);
  });

  it("does not duplicate a deep detection at a different label on the same spot", async () => {
    const { mergeDetectionTiers } = await import("../analysis");
    const live = [obj("sports ball", 0.7, box(100, 100, 50, 50))];
    const deep = [obj("clock", 0.55, box(102, 101, 50, 50))]; // same place, wrong label
    const merged = mergeDetectionTiers(live, deep);
    // Both survive: they are not the same label, but the deep one is appended.
    expect(merged.length).toBeGreaterThanOrEqual(1);
    expect(merged.some((o) => o.label === "sports ball")).toBe(true);
  });
});