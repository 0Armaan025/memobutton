import { describe, it, expect } from "vitest";
import { assessFrame, selectFrame, sceneSignature, signatureDelta, type FrameQuality } from "../frames";

function makeFrame(width: number, height: number, fill: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fill(x, y);
      const i = (y * width + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

// sharp: 1px checkerboard
const checker = makeFrame(160, 120, (x, y) => ((x + y) % 2 === 0 ? [255, 255, 255] : [0, 0, 0]) as [number, number, number]);
// blurred: flat mid-gray
const flat = makeFrame(160, 120, () => [128, 128, 128] as [number, number, number]);
// blurred: smooth sinusoidal low-frequency wave
const wave = makeFrame(160, 120, (x, y) => {
  const v = 128 + Math.sin(x / 30) * 8;
  return [v, v, v] as [number, number, number];
});

describe("assessFrame", () => {
  it("marks a high-frequency checkerboard as sharp", () => {
    const q = assessFrame(checker);
    expect(q.sharp).toBe(true);
    expect(q.isBlurry).toBe(false);
    expect(q.laplacianVariance).toBeGreaterThan(40);
    expect(q.score).toBeGreaterThan(0.3);
  });

  it("marks a flat frame as blurry", () => {
    const q = assessFrame(flat);
    expect(q.isBlurry).toBe(true);
    expect(q.sharp).toBe(false);
    expect(q.laplacianVariance).toBeLessThan(40);
  });

  it("marks a smooth low-frequency wave as blurry", () => {
    const q = assessFrame(wave);
    expect(q.isBlurry).toBe(true);
  });

  it("keeps brightness in range and reflects dark-frame penalty", () => {
    const dark = makeFrame(100, 100, () => [5, 5, 5] as [number, number, number]);
    const q = assessFrame(dark);
    expect(q.brightness).toBeLessThan(20);
    expect(q.sharp).toBe(false); // flat + dark => blurry
  });
});

describe("selectFrame", () => {
  it("prefers sharp frames over blurrier ones", () => {
    const a: FrameQuality = { score: 0.6, laplacianVariance: 100, brightness: 120, isBlurry: false, width: 10, height: 10, sharp: true };
    const b: FrameQuality = { score: 0.9, laplacianVariance: 5, brightness: 120, isBlurry: true, width: 10, height: 10, sharp: false };
    const best = selectFrame([a, b]);
    expect(best).not.toBeNull();
    expect(best!.sharp).toBe(true);
  });

  it("returns the best available frame even if all are blurry", () => {
    const a: FrameQuality = { score: 0.4, laplacianVariance: 5, brightness: 120, isBlurry: true, width: 10, height: 10, sharp: false };
    const b: FrameQuality = { score: 0.7, laplacianVariance: 8, brightness: 120, isBlurry: true, width: 10, height: 10, sharp: false };
    const best = selectFrame([a, b]);
    expect(best!.score).toBe(0.7);
  });

  it("returns null for an empty list", () => {
    expect(selectFrame([])).toBeNull();
  });
});

describe("sceneSignature / signatureDelta", () => {
  it("identical frames have ~zero delta", () => {
    const mk = () => makeFrame(96, 72, (x, y) => [x % 255, y % 255, 100] as [number, number, number]);
    expect(signatureDelta(sceneSignature(mk()), sceneSignature(mk()))).toBeLessThan(0.001);
  });

  it("a very different frame has a large delta", () => {
    const a = makeFrame(96, 72, () => [10, 10, 10] as [number, number, number]);
    const b = makeFrame(96, 72, () => [240, 240, 240] as [number, number, number]);
    expect(signatureDelta(sceneSignature(a), sceneSignature(b))).toBeGreaterThan(0.8);
  });

  it("a small movement is detected but stays below the same-scene threshold", () => {
    const a = makeFrame(96, 72, (x, y) => [128, 128, 128] as [number, number, number]);
    const b = makeFrame(96, 72, (x, y) => (x > 40 ? [150, 150, 150] : [128, 128, 128]) as [number, number, number]);
    const delta = signatureDelta(sceneSignature(a), sceneSignature(b));
    expect(delta).toBeGreaterThan(0);
    // Well under the identical-frame value, and under the same-scene cutoff
    // used to skip re-inference.
    expect(delta).toBeLessThan(0.08);
  });

  it("missing signatures always compare as changed (no false freeze)", () => {
    expect(signatureDelta(null, null)).toBe(1);
    expect(signatureDelta(null, [1, 2])).toBe(1);
  });
});
