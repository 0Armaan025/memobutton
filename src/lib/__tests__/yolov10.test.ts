import { describe, it, expect } from "vitest";

describe("yolov10 pure helpers", () => {
  it("preprocess maps RGBA to NCHW-normalized RGB", async () => {
    const { preprocess } = await import("../yolov10");
    // 2x2 image: red pixel at (0,0), blue at (1,1), rest black
    const data = new Uint8ClampedArray(2 * 2 * 4);
    for (let i = 0; i < 4; i++) { data[i * 4 + 3] = 255; }
    data[0] = 255; data[1] = 0; data[2] = 0;
    const out = preprocess({ data, width: 2, height: 2 });
    // Tensor is padded to 640x640; the first pixel must be ~1/1/0 (red)
    expect(out[0]).toBeCloseTo(1, 1);
    const second = out[640 * 640 * 2]; // b channel first pixel
    expect(second).toBeCloseTo(0, 1);
    // tensor size: 3 * 640 * 640
    expect(out.length).toBe(3 * 640 * 640);
  });

  it("exports the COCO class list", async () => {
    const { YOLO_INPUT_SIZE, COCO_CLASSES } = await import("../yolov10");
    expect(YOLO_INPUT_SIZE).toBe(640);
    expect(COCO_CLASSES[0]).toBe("person");
    expect(COCO_CLASSES.length).toBe(80);
  });
});
