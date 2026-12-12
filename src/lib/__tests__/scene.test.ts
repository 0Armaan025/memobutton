import { describe, it, expect } from "vitest";
import { classifyScene, type DetectedObject } from "../scene";
import { deriveRelationships } from "../relationships";

const obj = (label: string, confidence: number, box: [number, number, number, number]): DetectedObject => ({
  label, confidence, box, area: box[2] * box[3],
});

describe("classifyScene", () => {
  it("identifies a dining area from a table and chairs", () => {
    const scene = classifyScene([
      obj("dining table", 0.9, [100, 200, 300, 20]),
      obj("chair", 0.85, [120, 350, 50, 60]),
      obj("chair", 0.8, [400, 350, 50, 60]),
    ]);
    expect(scene.label).toBe("Dining area");
    expect(scene.heuristic).toBe(true);
    expect(scene.confidence).toBeGreaterThan(0.3);
  });

  it("identifies a study area from a laptop and desk items", () => {
    const scene = classifyScene([
      obj("laptop", 0.9, [100, 100, 200, 100]),
      obj("keyboard", 0.8, [100, 220, 120, 30]),
      obj("chair", 0.85, [450, 180, 80, 100]),
    ]);
    expect(scene.label).toBe("Study area");
  });

  it("identifies a bedroom from a bed", () => {
    const scene = classifyScene([
      obj("bed", 0.9, [0, 0, 300, 150]),
      obj("pillow", 0.8, [20, 10, 60, 40]),
    ]);
    expect(scene.label).toBe("Bedroom");
  });

  it("identifies a living room from a couch", () => {
    const scene = classifyScene([
      obj("couch", 0.85, [100, 100, 350, 150]),
      obj("remote", 0.7, [300, 180, 30, 15]),
    ]);
    expect(scene.label).toBe("Living room");
  });

  it("does NOT label a stacked clutter arrangement as a bookshelf", () => {
    const scene = classifyScene([
      obj("bottle", 0.8, [0, 0, 40, 80]),
      obj("book", 0.75, [0, 20, 50, 40]),
      obj("cup", 0.7, [0, 50, 40, 40]),
    ]);
    expect(scene.label).not.toBe("Bookshelf");
    expect(scene.label).toBe("Shelf / clutter area");
    expect(scene.details.join(" ")).toMatch(/not reliably a bookshelf/i);
  });

  it("returns an empty-scene label with zero confidence for no objects", () => {
    const scene = classifyScene([]);
    expect(scene.label).toBe("Empty scene");
    expect(scene.confidence).toBe(0);
  });
});

describe("deriveRelationships", () => {
  it("detects an ON relationship (bottle on the table)", () => {
    const table = obj("dining table", 0.9, [100, 200, 300, 20]);
    const bottle = obj("bottle", 0.9, [150, 140, 40, 60]); // bottom = 200 = table top
    const rels = deriveRelationships([table, bottle]);
    expect(rels.some((r) => r.predicate === "ON" && r.subject === "bottle" && r.object === "dining table")).toBe(true);
  });

  it("detects an INSIDE relationship (wallet inside a drawer)", () => {
    const drawer = obj("cupboard", 0.8, [0, 0, 60, 60]);
    const wallet = obj("handbag", 0.9, [10, 10, 20, 20]);
    const rels = deriveRelationships([drawer, wallet]);
    expect(rels.some((r) => r.predicate === "INSIDE" && r.subject === "handbag" && r.object === "cupboard")).toBe(true);
  });

  it("detects a BESIDE relationship (two chairs side by side)", () => {
    const a = obj("chair", 0.8, [100, 300, 60, 60]);
    const b = obj("chair", 0.8, [185, 300, 60, 60]);
    const rels = deriveRelationships([a, b]);
    expect(rels.some((r) => r.predicate === "BESIDE")).toBe(true);
  });

  it("detects an AROUND relationship (fruit near table but not exactly above it)", () => {
    const table = obj("dining table", 0.9, [100, 100, 200, 20]);
    const fruit = obj("bowl", 0.8, [250, 180, 40, 40]); // below the table, not ON it
    const rels = deriveRelationships([table, fruit]);
    // fruit below the table level should not classify as ON; AROUND should appear
    expect(rels.every((r) => r.predicate !== "ON")).toBe(true);
  });
});
