import { describe, it, expect } from "vitest";
import { parseNemotronJson } from "../nemotron";

const valid = JSON.stringify({
  objects: [
    { label: "chair", confidence: 0.92 },
    { label: "dining table", confidence: 0.88 },
    { label: "bottle", confidence: 0.71 },
  ],
  scene: { label: "Dining area", confidence: 0.85, details: ["table with chairs and a bottle"] },
  relationships: [
    { subject: "bottle", predicate: "ON", object: "dining table", confidence: 0.8 },
  ],
  description: "A dining scene with a table, chairs and a bottle.",
});

describe("parseNemotronJson", () => {
  it("parses a valid response", () => {
    const parsed = parseNemotronJson(valid);
    expect(parsed).not.toBeNull();
    expect(parsed!.objects.length).toBe(3);
    expect(parsed!.scene.label).toBe("Dining area");
    expect(parsed!.scene.confidence).toBeCloseTo(0.85);
    expect(parsed!.relationships[0].predicate).toBe("ON");
    expect(parsed!.description).toContain("dining");
  });

  it("strips markdown fences", () => {
    const parsed = parseNemotronJson("```json\n" + valid + "\n```");
    expect(parsed).not.toBeNull();
    expect(parsed!.objects.length).toBe(3);
  });

  it("returns null for garbage", () => {
    expect(parseNemotronJson("not json at all")).toBeNull();
    expect(parseNemotronJson("")).toBeNull();
  });

  it("fills scene fallback for an out-of-vocabulary label", () => {
    const parsed = parseNemotronJson(valid.replace("Dining area", "Kitchen"));
    expect(parsed).not.toBeNull();
    expect(parsed!.scene.label).toBe("Home (indoor)"); // out-of-vocabulary label rejected
  });

  it("clamps confidences into [0,1]", () => {
    const noisy = valid.replace("0.92", "1.4");
    const parsed = parseNemotronJson(noisy);
    expect(parsed!.objects[0].confidence).toBeLessThanOrEqual(1);
  });

  it("drops malformed relationships", () => {
    const broken = JSON.stringify({ objects: [], scene: { label: "Home (indoor)", confidence: 0.5 }, relationships: [{ subject: "bottle" }, { subject: "bottle", predicate: "ON", object: "table", confidence: 0.7 }] });
    const parsed = parseNemotronJson(broken);
    expect(parsed!.relationships.length).toBe(1);
  });
});
