import { describe, it, expect, beforeEach } from "vitest";
import { processSighting } from "../sightings";
import { setMemoryStorage, resetMemoryStorage, getAllObjects, type MemoryStorage, type StoredObject, type Sighting, type Correction } from "../memory";

function fakeCanvas(w: number, h: number, rgb: [number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgb[0]; data[i * 4 + 1] = rgb[1]; data[i * 4 + 2] = rgb[2]; data[i * 4 + 3] = 255;
  }
  return {
    width: w,
    height: h,
    getContext: () => ({
      getImageData: (_x: number, _y: number, bw: number, bh: number) => ({
        data: new Uint8ClampedArray(bw * bh * 4).fill(0).map((_v, i) => (i % 4 === 0 ? rgb[0] : i % 4 === 1 ? rgb[1] : i % 4 === 2 ? rgb[2] : 255)),
        width: bw, height: bh,
      }),
    }),
  } as unknown as HTMLCanvasElement;
}

function makeObjectsStore(): MemoryStorage {
  const objs = new Map<string, StoredObject>();
  const sightings = new Map<string, Sighting>();
  const corrections = new Map<string, Correction>();
  return {
    async deleteObject(id) {
      objs.delete(id);
      for (const [k, v] of sightings) if (v.objectId === id) sightings.delete(k);
    },
    async getObject(id) { return objs.get(id); },
    async putObject(obj) { objs.set(obj.objectId, obj); },
    async getAllObjects() { return [...objs.values()]; },
    async putSighting(s) { sightings.set(s.id, s); },
    async getSightingsFor(id) { return [...sightings.values()].filter((s) => s.objectId === id); },
    async getCorrections() { return [...corrections.values()]; },
    async putCorrection(c) { corrections.set(c.id, c); },
    async clear() { objs.clear(); sightings.clear(); corrections.clear(); },
  };
}

const blueBottleBox: [number, number, number, number] = [50, 50, 40, 80];

function bottleObj() {
  return { label: "bottle", confidence: 0.9, box: blueBottleBox, area: blueBottleBox[2] * blueBottleBox[3] };
}

describe("processSighting", () => {
  beforeEach(() => {
    setMemoryStorage(makeObjectsStore());
  });

  it("creates a new object on first sighting and remembers it", async () => {
    const canvas = fakeCanvas(200, 200, [40, 60, 200]);
    const out = await processSighting({
      canvas, objects: [bottleObj()],
      scene: { label: "Dining area", confidence: 0.8, heuristic: true, details: [] },
      timestamp: 1000, frameSharp: true, relationships: [],
    });
    expect(out.length).toBe(1);
    expect(out[0].isNewObject).toBe(true);
    const stored = await getAllObjects();
    expect(stored.length).toBe(1);
    expect(stored[0].name).toBe("bottle");
    expect(stored[0].status).toBe("NEEDS VERIFICATION");
  });

  it("updates the same object's timestamp in place (same location, <30s)", async () => {
    const canvas = fakeCanvas(200, 200, [40, 60, 200]);
    const scene = { label: "Dining area", confidence: 0.8, heuristic: true, details: [] };
    await processSighting({ canvas, objects: [bottleObj()], scene, timestamp: 1000, frameSharp: true, relationships: [] });
    await processSighting({ canvas, objects: [bottleObj()], scene, timestamp: 1200, frameSharp: true, relationships: [] });

    const stored = await getAllObjects();
    expect(stored.length).toBe(1);
    expect(stored[0].history.length).toBeLessThanOrEqual(1); // no duplicate sighting rows
    expect(stored[0].lastSeenTimestamp).toBe(1200);
  });

  it("records a new sighting and updates the location when the scene changes", async () => {
    const canvas = fakeCanvas(200, 200, [40, 60, 200]);
    await processSighting({ canvas, objects: [bottleObj()], scene: { label: "Dining area", confidence: 0.8, heuristic: true, details: [] }, timestamp: 1000, frameSharp: true, relationships: [] });
    await processSighting({ canvas, objects: [bottleObj()], scene: { label: "Bedroom", confidence: 0.8, heuristic: true, details: [] }, timestamp: 4000, frameSharp: true, relationships: [] });

    const stored = await getAllObjects();
    expect(stored.length).toBe(1);
    expect(stored[0].lastSeenScene).toBe("Bedroom");
    expect(stored[0].history.length).toBe(2);
    expect(stored[0].lastSeenTimestamp).toBe(4000);
  });

  it("does not merge objects with very different color", async () => {
    const blueCanvas = fakeCanvas(200, 200, [40, 60, 200]);
    const redCanvas = fakeCanvas(200, 200, [220, 40, 40]);
    const scene = { label: "Dining area", confidence: 0.8, heuristic: true, details: [] };
    await processSighting({ canvas: blueCanvas, objects: [bottleObj()], scene, timestamp: 1000, frameSharp: true, relationships: [] });
    await processSighting({ canvas: redCanvas, objects: [bottleObj()], scene, timestamp: 2000, frameSharp: true, relationships: [] });

    const stored = await getAllObjects();
    expect(stored.length).toBe(2); // blue bottle and red bottle are NOT the same object
  });
});
