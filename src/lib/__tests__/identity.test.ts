import { describe, it, expect } from "vitest";
import { matchObject, extractColorSignature, sameFamily, type ColorSignature, type ObjectCandidate, type StoredObjectLike } from "../identity";
import { assessFrame } from "../frames";

const blueBottle: ColorSignature = { r: 40, g: 60, b: 200, warm: 0.1, dark: 0.2, bright: 0.6 };
const redBottle: ColorSignature = { r: 200, g: 40, b: 40, warm: 0.9, dark: 0.05, bright: 0.4 };

const baseStored = (over: Partial<StoredObjectLike> = {}): StoredObjectLike => ({
  objectId: "obj-1",
  name: "blue bottle",
  label: "bottle",
  status: "VERIFIED",
  confidence: 0.9,
  signature: { color: blueBottle, relativeArea: 0.05 },
  lastSeenTimestamp: Date.now(),
  ...over,
});

const candidate = (over: Partial<ObjectCandidate> = {}): ObjectCandidate => ({
  label: "bottle",
  confidence: 0.9,
  color: blueBottle,
  relativeArea: 0.05,
  sharp: true,
  ...over,
});

describe("sameFamily", () => {
  it("matches exact and synonym labels", () => {
    expect(sameFamily("bottle", "bottle")).toBe(true);
    expect(sameFamily("cell phone", "smartphone")).toBe(true);
    expect(sameFamily("laptop", "mouse")).toBe(false);
  });
});

describe("extractColorSignature", () => {
  it("averages mean rgb and detects warm/dark/bright pixels", () => {
    const w = 16, h = 16;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        // half warm red, half cool blue
        if (x < w / 2) { data[i] = 220; data[i + 1] = 40; data[i + 2] = 40; }
        else { data[i] = 40; data[i + 1] = 40; data[i + 2] = 220; }
        data[i + 3] = 255;
      }
    }
    const sig = extractColorSignature({ data, width: w, height: h });
    expect(sig.r).toBeCloseTo(130, 0);
    expect(sig.warm).toBeCloseTo(0.5, 1);
    expect(sig.dark).toBeLessThan(0.3);
  });
});

describe("matchObject", () => {
  it("matches the same blue bottle as VERIFIED when sharp", () => {
    const match = matchObject(candidate(), [baseStored()]);
    expect(match.match).toBe(true);
    expect(match.status).toBe("VERIFIED");
    expect(match.objectId).toBe("obj-1");
  });

  it("does NOT merge a red bottle with a stored blue bottle", () => {
    const match = matchObject(candidate({ color: redBottle, confidence: 0.9 }), [baseStored()]);
    expect(match.match).toBe(false);
    expect(match.status).not.toBe("VERIFIED");
    expect(match.status).toBe("NEEDS VERIFICATION"); // new provisional object, not a merge
  });

  it("downgrades to NEEDS VERIFICATION for a blurry (non-sharp) frame", () => {
    const match = matchObject(candidate({ sharp: false }), [baseStored()]);
    expect(match.status).not.toBe("VERIFIED");
  });

  it("does not match a different label family", () => {
    const match = matchObject(candidate({ label: "chair" }), [baseStored()]);
    expect(match.match).toBe(false);
    expect(match.status).toBe("NEEDS VERIFICATION");
  });

  it("returns UNIDENTIFIED when nothing is stored", () => {
    const match = matchObject(candidate(), []);
    expect(match.match).toBe(false);
    expect(match.status).toBe("UNIDENTIFIED");
  });
});
