import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getMinConfidence, setMinConfidence,
  getLocalEngine, setLocalEngine,
  getOcrEnabled, setOcrEnabled,
  DEFAULT_MIN_CONFIDENCE,
} from "../settings";

// The test environment is node (no DOM), so give settings a minimal localStorage.
function installStorage(seed: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(seed));
  const storage = {
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() { return map.size; },
  };
  vi.stubGlobal("localStorage", storage);
  return storage;
}

describe("settings persistence", () => {
  beforeEach(() => { installStorage(); });

  it("defaults minimum confidence when nothing is stored", () => {
    // Regression: Number(null) === 0 used to pass the finite check and give
    // every fresh install a 0% threshold (all noise shown).
    expect(getMinConfidence()).toBe(DEFAULT_MIN_CONFIDENCE);
    expect(getMinConfidence()).toBeGreaterThan(0);
  });

  it("round-trips a stored minimum confidence", () => {
    setMinConfidence(0.45);
    expect(getMinConfidence()).toBeCloseTo(0.45, 5);
  });

  it("clamps out-of-range stored values back to the default", () => {
    installStorage({ "memobutton:min-confidence-v2": "7" });
    expect(getMinConfidence()).toBe(DEFAULT_MIN_CONFIDENCE);
    installStorage({ "memobutton:min-confidence-v2": "not-a-number" });
    expect(getMinConfidence()).toBe(DEFAULT_MIN_CONFIDENCE);
  });

  it("defaults the engine to yolo and round-trips a choice", () => {
    expect(getLocalEngine()).toBe("yolo");
    setLocalEngine("coco");
    expect(getLocalEngine()).toBe("coco");
  });

  it("ignores an unknown stored engine instead of crashing", () => {
    installStorage({ "memobutton:local-engine": "nonsense" });
    expect(["yolo", "coco", "ensemble", "florence", "owlvit"]).toContain(getLocalEngine());
  });

  it("OCR is on by default and can be turned off", () => {
    expect(getOcrEnabled()).toBe(true);
    setOcrEnabled(false);
    expect(getOcrEnabled()).toBe(false);
  });
});