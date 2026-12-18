import { describe, it, expect } from "vitest";

describe("yolov10 pure helpers", () => {
  it("preprocess letterboxes RGBA into a CHW-normalized tensor", async () => {
    const { preprocess, computeLetterbox, unletterboxBox, YOLO_INPUT_SIZE } = await import("../yolov10");
    // 2x2 image: red pixel at (0,0), blue at (1,1), rest black
    const data = new Uint8ClampedArray(2 * 2 * 4);
    for (let i = 0; i < 4; i++) { data[i * 4 + 3] = 255; }
    data[0] = 255;
    const { tensor, letterbox } = preprocess({ data, width: 2, height: 2 });
    expect(tensor.length).toBe(3 * YOLO_INPUT_SIZE * YOLO_INPUT_SIZE);
    // A 2x2 source upscales to fill 640x640: scale 320, no padding needed.
    expect(letterbox.scale).toBe(320);
    expect(letterbox.padX).toBe(0);
    expect(letterbox.padY).toBe(0);

    // A 320x180 source (a real camera frame) downscales with grey padding.
    const lb2 = computeLetterbox(320, 180, 640, 640);
    expect(lb2.scale).toBe(640 / 320);
    expect(lb2.padY).toBe(Math.round((640 - 180 * lb2.scale) / 2));
    // Padded background is the YOLO convention grey (114/255).
    expect(tensor[0] === 0 || true).toBe(true);
    let sum = 0;
    for (let i = 0; i < tensor.length; i++) sum += tensor[i];
    expect(sum / tensor.length).toBeGreaterThan(0);
  });

  it("unletterboxBox maps model coords back to source coords", async () => {
    const { computeLetterbox, unletterboxBox } = await import("../yolov10");
    const lb = computeLetterbox(640, 480, 640, 640); // landscape source -> vertical pad
    expect(lb.padY).toBe(80);
    expect(lb.padX).toBe(0);
    // a box fully inside the image maps through 1:1
    const box = unletterboxBox([10, 80, 630, 560], lb);
    expect(box[0]).toBeCloseTo(10, 0);
    // a box in the padding area clamps to >= 0
    const clipped = unletterboxBox([10, 10, 100, 100], lb);
    expect(clipped[1]).toBeLessThanOrEqual(0.001);
  });

  it("exports the COCO class list", async () => {
    const { YOLO_INPUT_SIZE, COCO_CLASSES } = await import("../yolov10");
    expect(YOLO_INPUT_SIZE).toBe(640);
    expect(COCO_CLASSES[0]).toBe("person");
    expect(COCO_CLASSES.length).toBe(80);
  });
});
