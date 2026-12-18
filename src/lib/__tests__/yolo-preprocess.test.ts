import { describe, it, expect } from "vitest";

/**
 * Pixel-mapping tests for the letterbox preprocess. The earlier test only
 * checked tensor size; these verify source pixels LAND at the right model
 * coordinates (a transpose/bug here silently destroys detection).
 */
describe("yolov10 preprocess pixel mapping", () => {
  it("places a red source pixel at the letterboxed model position", async () => {
    const { preprocess, computeLetterbox, YOLO_INPUT_SIZE } = await import("../yolov10");
    // 4x2 RGBA image: pixel (0,0) is pure red, everything else black.
    const w = 4, h = 2;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data[i * 4 + 3] = 255;
    data[0] = 255; // R of pixel (0,0)

    const lb = computeLetterbox(w, h);
    const { tensor } = preprocess({ data, width: w, height: h });

    // Model-space position of source (0,0).
    const mx = Math.round(lb.padX);
    const my = Math.round(lb.padY);
    const S = YOLO_INPUT_SIZE;
    expect(lb.scale).toBe(S / w); // 4x2 upscales: scale 160

    const at = (x: number, y: number, c: number) => tensor[c * S * S + y * S + x];
    // R channel at the source position must be ~1, G/B ~0.
    expect(at(mx, my, 0)).toBeGreaterThan(0.9);
    expect(at(mx, my, 1)).toBeLessThan(0.1);
    expect(at(mx, my, 2)).toBeLessThan(0.1);

    // The corner that should still be grey padding.
    expect(at(S - 1, S - 1, 0)).toBeCloseTo(114 / 255, 2);

    // And the R channel at a far-away model pixel is padding grey, not red.
    expect(at(S - 2, S - 2, 0)).toBeCloseTo(114 / 255, 2);
  });

  it("maps a landscape frame with vertical padding symmetrically", async () => {
    const { preprocess, computeLetterbox, YOLO_INPUT_SIZE } = await import("../yolov10");
    const S = YOLO_INPUT_SIZE;
    const w = 320, h = 180;
    const data = new Uint8ClampedArray(w * h * 4);
    // Top-left quadrant white, everything else black, all opaque.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const white = x < w / 2 && y < h / 2;
        data[i] = white ? 255 : 0;
        data[i + 1] = white ? 255 : 0;
        data[i + 2] = white ? 255 : 0;
        data[i + 3] = 255;
      }
    }
    const lb = computeLetterbox(w, h, S, S);
    const { tensor } = preprocess({ data, width: w, height: h });
    const at = (x: number, y: number) => tensor[y * S + x];
    // Centre of the source quadrant lands bright in the model input.
    expect(at(Math.round(lb.padX + (w / 4) * lb.scale), Math.round(lb.padY + (h / 4) * lb.scale))).toBeGreaterThan(0.9);
    // Centre of the bottom-right (black) quadrant stays dark.
    expect(at(Math.round(lb.padX + (w * 0.75) * lb.scale), Math.round(lb.padY + (h * 0.75) * lb.scale))).toBeLessThan(0.1);
    // Row just below the image is grey padding.
    expect(at(Math.round(S / 2), Math.round(lb.padY + h * lb.scale) + 2)).toBeCloseTo(114 / 255, 1);
  });
});