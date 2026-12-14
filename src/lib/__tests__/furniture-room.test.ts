import { describe, it, expect } from "vitest";
import { classifyFurniture, nearestColorName } from "../furniture";
import { buildRoomReport } from "../roomReport";
import type { DetectedObject } from "../scene";
import type { Relationship } from "../relationships";

const o = (label: string, conf = 0.85, box: [number, number, number, number] = [0, 0, 100, 200]): DetectedObject =>
  ({ label, confidence: conf, box, area: box[2] * box[3] });
const rel = (subject: string, predicate: Relationship["predicate"], object: string): Relationship =>
  ({ subject, predicate, object, confidence: 0.85 });

describe("classifyFurniture", () => {
  it("bookshelf: tall structure with multiple books inside", () => {
    const objects = [o("cupboard", 0.8, [0, 0, 120, 300]), o("book"), o("book"), o("book", 0.8, [0, 0, 30, 40])];
    const rels = [rel("book", "INSIDE", "cupboard"), rel("book", "INSIDE", "cupboard")];
    const out = classifyFurniture(objects, rels, 800, 600);
    const shelf = out.find((f) => f.objectLabel === "cupboard");
    expect(shelf?.kind).toBe("bookshelf");
    expect(shelf?.contentsKnown).toBe(true);
  });

  it("almirah: tall enclosed unit with clothes visible", () => {
    const objects = [o("cupboard", 0.82, [0, 0, 140, 320]), o("shirt", 0.7, [0, 0, 40, 60])];
    const rels = [rel("shirt", "INSIDE", "cupboard")];
    const out = classifyFurniture(objects, rels, 800, 600);
    expect(out.find((f) => f.objectLabel === "cupboard")?.kind).toBe("almirah");
  });

  it("closed tall cupboard with no visible contents stays uncertain + unknown", () => {
    const objects = [o("cupboard", 0.85, [0, 0, 150, 350])];
    const out = classifyFurniture(objects, [], 800, 600);
    const f = out.find((x) => x.objectLabel === "cupboard");
    expect(f?.kind).toBe("storage cupboard (uncertain)");
    expect(f?.contentsKnown).toBe(false);
  });

  it("refrigerator detector class maps to refrigerator", () => {
    const out = classifyFurniture([o("refrigerator", 0.9, [0, 0, 120, 260])], [], 800, 600);
    expect(out[0]?.kind).toBe("refrigerator");
    expect(out[0]?.contentsKnown).toBe(false);
  });

  it("dining table from chairs around it", () => {
    const objects = [o("dining table", 0.85, [0, 0, 300, 40]), o("chair", 0.8, [0, 100, 50, 60])];
    const rels = [rel("chair", "AROUND", "dining table")];
    const out = classifyFurniture(objects, rels, 800, 600);
    expect(out.find((f) => f.objectLabel === "dining table")?.displayName).toContain("Dining");
  });
});

describe("nearestColorName", () => {
  it("names common colors", () => {
    expect(nearestColorName({ r: 20, g: 20, b: 20, warm: 0, dark: 1, bright: 0 })).toBe("black");
    expect(nearestColorName({ r: 240, g: 240, b: 240, warm: 0, dark: 0, bright: 1 })).toBe("white");
    expect(nearestColorName({ r: 120, g: 70, b: 30, warm: 0, dark: 0, bright: 0 })).toBe("brown");
  });
});

describe("buildRoomReport", () => {
  it("reports closed almirah contents as unknown and lists on-table items", () => {
    const objects = [
      o("cupboard", 0.85, [0, 0, 150, 350]),
      o("dining table", 0.85, [200, 100, 300, 40]),
      o("bottle", 0.9, [220, 60, 30, 40]),
    ];
    const rels = [rel("bottle", "ON", "dining table")];
    const report = buildRoomReport(objects, rels, 800, 600);
    const cupboard = report.entries.find((e) => e.label === "cupboard");
    expect(cupboard?.contents.known).toBe(false);
    expect(cupboard?.contents.note).toMatch(/unknown/i);
    const bottle = report.entries.find((e) => e.label === "bottle");
    expect(bottle?.insideOrOn.join(" ")).toMatch(/on dining table/i);
    expect(report.summary).toMatch(/3 objects/);
  });
});
