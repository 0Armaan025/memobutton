import { describe, it, expect } from "vitest";
import { applyCorrection, buildCorrection, shouldApplyToObject } from "../corrections";

describe("corrections", () => {
  it("builds a correction with a stable id and timestamp", () => {
    const c = buildCorrection("obj-1", { originalName: "laptop", correctedName: "my bag" }, 123456);
    expect(c.objectId).toBe("obj-1");
    expect(c.correctedName).toBe("my bag");
    expect(c.timestamp).toBe(123456);
  });

  it("applies the correction to the target object only", () => {
    const bottle = { objectId: "obj-1", name: "blue bottle", label: "bottle", status: "VERIFIED" as const, confidence: 0.9, updatedAt: 100 };
    const chair = { objectId: "obj-2", name: "blue chair", label: "chair", status: "VERIFIED" as const, confidence: 0.85, updatedAt: 100 };
    const corrected = applyCorrection(bottle, { originalName: "blue bottle", correctedName: "blue water bottle", confirmVerified: true }, 200);
    expect(corrected.name).toBe("blue water bottle");
    expect(corrected.status).toBe("VERIFIED");
    // the chair is untouched
    expect(chair.name).toBe("blue chair");
  });

  it("confirmVerified tightens status but never drops below UNIDENTIFIED as verified", () => {
    const obj = { objectId: "obj-1", name: "unidentified object", label: "unknown", status: "UNIDENTIFIED" as const, confidence: 0.3, updatedAt: 100 };
    const corrected = applyCorrection(obj, { originalName: "unidentified object", correctedName: "red hoodie", confirmVerified: true }, 200);
    expect(corrected.status).toBe("VERIFIED");
    expect(corrected.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("does not apply a correction to a different object", () => {
    expect(shouldApplyToObject("obj-1", "obj-1")).toBe(true);
    expect(shouldApplyToObject("obj-1", "obj-2")).toBe(false);
  });
});
