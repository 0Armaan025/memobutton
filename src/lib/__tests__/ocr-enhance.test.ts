import { describe, it, expect } from "vitest";
import { cleanOcrText, binarizeFrame, reconstructOcrText, flattenOcrBlocks, normalizeOcrConfidence } from "../ocr";
import { enhanceImageData, estimateShift } from "../enhance";
import { FramePool, releaseCanvas } from "../frameLifecycle";

function frame(w: number, h: number, fill: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = fill(x, y);
    const i = (y * w + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}

describe("cleanOcrText", () => {
  it("trims, dedupes case-insensitively, drops empties", () => {
    expect(cleanOcrText("  Book Title \n\nbook title\nChapter 1  ")).toBe("Book Title\nChapter 1");
  });
  it("handles empty input", () => {
    expect(cleanOcrText("")).toBe("");
    expect(cleanOcrText("   \n ")).toBe("");
  });
});

describe("binarizeFrame", () => {
  it("produces only black/white pixels", () => {
    const f = frame(20, 20, (x) => (x < 10 ? [200, 200, 200] : [30, 30, 30]));
    const out = binarizeFrame(f);
    const vals = new Set<number>();
    for (let i = 0; i < out.length; i += 4) vals.add(out[i]);
    expect([...vals].every((v) => v === 0 || v === 255)).toBe(true);
  });
});

describe("enhanceImageData", () => {
  it("sharpens a soft step edge (gradient increases)", () => {
    // soft edge: 100 -> 120 -> 140 ramp
    const soft = frame(9, 9, (x) => { const v = x < 4 ? 100 : x === 4 ? 120 : 140; return [v, v, v]; });
    const out = enhanceImageData(soft);
    const grad = (buf: Uint8ClampedArray) => Math.abs(buf[(4 * 9 + 5) * 4] - buf[(4 * 9 + 3) * 4]);
    expect(grad(out)).toBeGreaterThan(grad(soft.data));
  });
  it("leaves a flat frame flat", () => {
    const flat = frame(8, 8, () => [128, 128, 128]);
    const out = enhanceImageData(flat);
    for (let i = 0; i < out.length; i += 4) expect(out[i]).toBe(128);
  });
});

describe("estimateShift", () => {
  it("finds a (2,-1) shift", () => {
    const base = frame(48, 36, (x, y) => { const v = (x * 7 + y * 13) % 200; return [v, v, v]; });
    const shifted = frame(48, 36, (x, y) => {
      const sx = x - 2, sy = y + 1;
      if (sx < 0 || sy < 0 || sx >= 48 || sy >= 36) return [0, 0, 0];
      const i = (sy * 48 + sx) * 4;
      return [base.data[i], base.data[i + 1], base.data[i + 2]];
    });
    const est = estimateShift(base, shifted, 4);
    expect(est.dx).toBe(2);
    expect(est.dy).toBe(-1);
  });
});

describe("FramePool lifecycle", () => {
  it("tracks acquire/release and clears canvas on release", () => {
    const cleared = { value: false };
    const fakeCanvas: any = {
      width: 10, height: 10,
      getContext: () => ({ clearRect: () => { cleared.value = true; } }),
    };
    const pool = new FramePool();
    const id = pool.acquire(fakeCanvas);
    expect(pool.activeCount()).toBe(1);
    expect(pool.release(id)).toBe(true);
    expect(pool.activeCount()).toBe(0);
    expect(cleared.value).toBe(true);
    expect(pool.release(id)).toBe(false);
  });
  it("releaseCanvas is safe on null/undefined", () => {
    expect(() => releaseCanvas(null)).not.toThrow();
    expect(() => releaseCanvas(undefined)).not.toThrow();
  });
});

describe("reconstructOcrText", () => {
  it("rebuilds lines from confident words grouped by line", () => {
    const out = reconstructOcrText([
      { text: "Operating", confidence: 90, block_num: 1, par_num: 1, line_num: 1 },
      { text: "Manual", confidence: 88, block_num: 1, par_num: 1, line_num: 1 },
      { text: "Page", confidence: 92, block_num: 1, par_num: 1, line_num: 2 },
      { text: "42", confidence: 95, block_num: 1, par_num: 1, line_num: 2 },
    ]);
    expect(out).toBe("Operating Manual\nPage 42");
  });
});

describe("flattenOcrBlocks (Tesseract v7)", () => {
  it("flattens blocks>paragraphs>lines>words with indices", () => {
    const flat = flattenOcrBlocks([
      { paragraphs: [{ lines: [{ words: [{ text: "Hello", confidence: 92 }, { text: "World", confidence: 88 }] }] }] },
    ]);
    expect(flat.length).toBe(2);
    expect(flat[0].text).toBe("Hello");
    expect(flat[1].line_num).toBe(0);
    expect(reconstructOcrText(flat)).toBe("Hello World");
  });
  it("normalizes 0..1 confidences to 0..100", () => {
    expect(normalizeOcrConfidence(0.9)).toBeCloseTo(90);
    expect(normalizeOcrConfidence(85)).toBe(85);
  });
});
