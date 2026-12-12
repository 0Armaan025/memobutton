import { describe, it, expect } from "vitest";
import { toBrowserFacingMode, type FacingMode } from "../camera";

describe("toBrowserFacingMode", () => {
  it("maps UI front/rear to the browser-facing user/environment values", () => {
    expect(toBrowserFacingMode("front")).toBe("user");
    expect(toBrowserFacingMode("rear")).toBe("environment");
  });

  it("never emits the invalid front/rear strings to getUserMedia", () => {
    const values: FacingMode[] = ["front", "rear"];
    for (const v of values) {
      const mapped = toBrowserFacingMode(v);
      expect(["user", "environment"]).toContain(mapped);
      expect(["front", "rear"]).not.toContain(mapped);
    }
  });
});
