import { describe, it, expect } from "vitest";
import { detectObjects, type ObjectDetector } from "../detect";

const fakeDetector = (raw: Array<{ label: string; confidence: number; bbox: [number, number, number, number] }>): ObjectDetector => ({
  async detect() { return raw; },
});

const canvas = {} as HTMLCanvasElement;

describe("detectObjects", () => {
  it("filters out detections below the confidence threshold", async () => {
    const detector = fakeDetector([
      { label: "chair", confidence: 0.9, bbox: [0, 0, 10, 10] },
      { label: "bottle", confidence: 0.2, bbox: [0, 0, 10, 10] },
    ]);
    const res = await detectObjects(canvas, { minConfidence: 0.35 }, detector);
    expect(res.objects.length).toBe(1);
    expect(res.objects[0].label).toBe("chair");
    expect(res.objects[0].area).toBe(100);
    expect(res.status).toBe("ready");
  });

  it("returns an empty list (not a crash) when the detector throws", async () => {
    const detector: ObjectDetector = { async detect() { throw new Error("boom"); } };
    const res = await detectObjects(canvas, {}, detector);
    expect(res.objects).toEqual([]);
    expect(res.status).toBe("error");
    expect(res.error).toContain("boom");
  });
});
