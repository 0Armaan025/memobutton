import { describe, it, expect } from "vitest";
import { normalizeOwlResults, OPEN_VOCAB_LABELS } from "../owlvit";

const raw = [
  { score: 0.42, label: "a wallet", box: { xmin: 10, ymin: 20, xmax: 60, ymax: 80 } },
  { score: 0.05, label: "a book", box: { xmin: 0, ymin: 0, xmax: 30, ymax: 30 } },
  { score: 0.31, label: "a set of keys", box: { xmin: 100, ymin: 100, xmax: 130, ymax: 120 } },
];

describe("normalizeOwlResults", () => {
  it("maps box coordinates and strips articles", () => {
    const out = normalizeOwlResults(raw);
    expect(out.length).toBe(2);
    expect(out[0].label).toBe("wallet");
    expect(out[0].box).toEqual([10, 20, 50, 60]);
    expect(out[0].confidence).toBe(0.42);
  });

  it("filters low-confidence detections", () => {
    const out = normalizeOwlResults(raw, 0.1);
    expect(out.every((o) => o.confidence >= 0.1)).toBe(true);
  });

  it("handles empty output", () => {
    expect(normalizeOwlResults(null)).toEqual([]);
  });
});

describe("OPEN_VOCAB_LABELS", () => {
  it("includes PRD personal belongings and composite furniture", () => {
    for (const needle of ["wallet", "keys", "headphones", "bookshelf", "flowers", "photo frame"]) {
      expect(OPEN_VOCAB_LABELS.some((l) => l.includes(needle))).toBe(true);
    }
  });
});
