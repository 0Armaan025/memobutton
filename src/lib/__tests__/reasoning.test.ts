import { describe, it, expect } from "vitest";
import { deriveComposites } from "../reasoning";
import type { DetectedObject } from "../scene";

const obj = (label: string): DetectedObject => ({ label, confidence: 0.88, box: [0, 0, 10, 10], area: 100 });

describe("deriveComposites", () => {
  it("recognizes a bookshelf from multiple books INSIDE a cupboard", () => {
    const objects = ["cupboard", "book", "book", "book"].map(obj);
    const relations = [
      { subject: "book", predicate: "INSIDE", object: "cupboard", confidence: 0.9 },
      { subject: "book (2)", predicate: "INSIDE", object: "cupboard", confidence: 0.9 },
    ];
    const result = deriveComposites(objects, relations);
    expect(result.some((c) => c.label.toLowerCase().includes("bookshelf"))).toBe(true);
  });

  it("does NOT claim bookshelf from a single book", () => {
    const result = deriveComposites(["cupboard", "book"].map(obj), [
      { subject: "book", predicate: "INSIDE", object: "cupboard", confidence: 0.9 },
    ]);
    expect(result.some((c) => c.label.toLowerCase().includes("bookshelf"))).toBe(false);
  });

  it("recognizes a dining table from chairs AROUND a table", () => {
    const result = deriveComposites(["table", "chair", "chair"].map(obj), [
      { subject: "chair", predicate: "AROUND", object: "table", confidence: 0.85 },
    ]);
    expect(result.some((c) => c.label.toLowerCase().includes("dining"))).toBe(true);
  });

  it("recognizes a floral door decoration from flowers ATTACHED TO a door", () => {
    const result = deriveComposites(["door", "flowers"].map(obj), [
      { subject: "flowers", predicate: "ATTACHED TO", object: "door", confidence: 0.8 },
    ]);
    expect(result.some((c) => c.label.toLowerCase().includes("floral door decoration"))).toBe(true);
  });
});
