import { describe, it, expect } from "vitest";
import { computeMotion, viewpointDrift, createMotionTracker, type FrameSample } from "../motion";

function frame(w: number, h: number, rgb: [number, number, number]): FrameSample {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgb[0]; data[i * 4 + 1] = rgb[1]; data[i * 4 + 2] = rgb[2]; data[i * 4 + 3] = 255;
  }
  return { data, width: w, height: h };
}

describe("computeMotion", () => {
  it("reports zero motion for identical frames", () => {
    const a = frame(64, 48, [100, 100, 100]);
    const b = frame(64, 48, [100, 100, 100]);
    expect(computeMotion(a, b)).toBe(0);
  });

  it("reports high motion for very different frames", () => {
    const a = frame(64, 48, [0, 0, 0]);
    const b = frame(64, 48, [255, 255, 255]);
    expect(computeMotion(a, b)).toBeGreaterThan(0.3);
  });

  it("viewpoint drift threshold", () => {
    expect(viewpointDrift(0.5)).toBe(true);
    expect(viewpointDrift(0.1)).toBe(false);
  });

  it("tracker: first frame is neutral, then reports motion", () => {
    const t = createMotionTracker();
    const a = frame(64, 48, [100, 100, 100]);
    const b = frame(64, 48, [200, 200, 200]);
    const r1 = t.update(a);
    expect(r1.source).toBe("frame-diff");
    expect(r1.motion).toBe(0);
    const r2 = t.update(b);
    expect(r2.motion).toBeGreaterThan(0);
  });
});
