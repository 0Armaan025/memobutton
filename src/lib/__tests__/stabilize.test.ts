import { describe, it, expect } from "vitest";
import { stabilizeDetections, smoothDetections } from "../stabilize";
import type { DetectedObject } from "../scene";

const obj = (label: string, confidence: number, box: [number, number, number, number]): DetectedObject => ({
  label, confidence, box, area: box[2] * box[3],
});

describe("stabilizeDetections", () => {
  it("merges duplicate same-family boxes (two overlapping bottles)", () => {
    const a = obj("bottle", 0.9, [100, 100, 40, 80]);
    const b = obj("bottle", 0.7, [102, 101, 40, 80]);
    const out = stabilizeDetections([a, b]);
    expect(out.length).toBe(1);
    expect(out[0].confidence).toBeCloseTo(0.9);
  });

  it("keeps distinct same-family boxes (two chairs side by side)", () => {
    const a = obj("chair", 0.8, [100, 300, 60, 60]);
    const b = obj("chair", 0.75, [220, 300, 60, 60]);
    const out = stabilizeDetections([a, b]);
    expect(out.length).toBe(2);
  });

  it("keeps distinct families (bottle + chair)", () => {
    const bottle = obj("bottle", 0.9, [100, 100, 40, 80]);
    const chair = obj("chair", 0.8, [100, 100, 40, 80]);
    const out = stabilizeDetections([bottle, chair]);
    expect(out.length).toBe(2);
  });

  it("sorts by confidence and caps at 20", () => {
    const many = Array.from({ length: 25 }, (_, i) => obj("chair", 0.9 - i * 0.01, [i * 100, 0, 10, 10]));
    const out = stabilizeDetections(many);
    expect(out.length).toBe(20);
    expect(out[0].confidence).toBeGreaterThanOrEqual(out[19].confidence);
  });
});

describe("smoothDetections", () => {
  it("boosts confidence when the same object was seen the previous frame", () => {
    const prev = [obj("bottle", 0.85, [100, 100, 40, 80])];
    const curr = [obj("bottle", 0.6, [100, 100, 40, 80])];
    const out = smoothDetections(prev, curr);
    expect(out[0].confidence).toBeGreaterThan(0.6);
  });

  it("leaves a genuinely new object as-is", () => {
    const prev = [obj("bottle", 0.85, [100, 100, 40, 80])];
    const curr = [obj("chair", 0.6, [300, 300, 40, 80])];
    const out = smoothDetections(prev, curr);
    expect(out[0].confidence).toBe(0.6);
  });
});
