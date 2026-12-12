import { describe, it, expect } from "vitest";
import { searchMemories, honestNotFoundAnswer, type SearchableObject } from "../search";

const obj = (over: Partial<SearchableObject> = {}): SearchableObject => ({
  objectId: "obj-1",
  name: "blue bottle",
  label: "bottle",
  status: "VERIFIED",
  confidence: 0.92,
  lastSeenTimestamp: new Date("2026-12-13T13:23:00").getTime(),
  lastSeenScene: "Dining area",
  lastLocations: ["Dining area"],
  history: [
    { timestamp: Date.now(), sceneLabel: "Dining area", relationships: [{ subject: "bottle", predicate: "ON", object: "dining table", confidence: 0.9 }] },
  ],
  ...over,
});

describe("searchMemories", () => {
  it("answers 'where is my blue bottle' with the last-seen location", () => {
    const results = searchMemories("where is my blue bottle", [obj()]);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].answer).toMatch(/blue bottle/i);
    expect(results[0].answer).toMatch(/dining area/i);
  });

  it("matches keys via the key/keys synonym", () => {
    const key = obj({ objectId: "obj-2", name: "keys", label: "key", lastSeenScene: "Home (indoor)" });
    const results = searchMemories("did i see my keys today", [key]);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].answer).toMatch(/keys/i);
  });

  it("returns an empty list (honest) when nothing matches", () => {
    const results = searchMemories("where is my helicopter", [obj()]);
    expect(results).toEqual([]);
    expect(honestNotFoundAnswer("helicopter")).toMatch(/no reliable match/i);
  });

  it("prioritizes exact name matches over incidental scene matches", () => {
    const bottle = obj({ objectId: "obj-1", name: "blue bottle" });
    const chair = obj({ objectId: "obj-3", name: "blue chair", label: "chair", lastSeenScene: "Dining area" });
    // query matches the bottle exactly and only 'blue' for the chair
    const results = searchMemories("where is my blue bottle", [bottle, chair]);
    expect(results[0].objectId).toBe("obj-1");
  });

  it("uses the latest sightings as the answer, not old ones", () => {
    const o = obj({
      objectId: "obj-1",
      history: [
        { timestamp: new Date("2026-12-13T10:00:00").getTime(), sceneLabel: "Bedroom", relationships: [] },
        { timestamp: new Date("2026-12-13T13:23:00").getTime(), sceneLabel: "Dining area", relationships: [] },
      ],
      lastSeenTimestamp: new Date("2026-12-13T13:23:00").getTime(),
      lastSeenScene: "Dining area",
    });
    const results = searchMemories("where is my bottle", [o]);
    expect(results[0].answer).toMatch(/dining area/i);
  });
});
