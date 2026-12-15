import { describe, it, expect } from "vitest";
import { searchMemories, honestNotFoundAnswer, suggest, explainResult, frequentLocations, type SearchableObject } from "../search";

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

// Deterministic clock for every filter/sort test.
const NOW = new Date("2026-12-14T12:00:00").getTime();
const EVENING_NOW = new Date("2026-12-14T23:00:00").getTime();
const DAY = 86_400_000;

type HistoryEntry = SearchableObject["history"][number];

const entry = (timestamp: number, sceneLabel: string, extra: { ocrText?: string; notes?: string } = {}): HistoryEntry => ({
  timestamp,
  sceneLabel,
  relationships: [],
  ...extra,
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

describe("ranked retrieval — attributes and explanation", () => {
  const blue = obj({
    objectId: "blue-1",
    lastSeenTimestamp: NOW - 3600_000,
    history: [entry(NOW - 3600_000, "Dining area")],
  });

  it("ranks the blue bottle first and explains the name and the colour", () => {
    const red = obj({ objectId: "red-1", name: "red bottle", label: "bottle", lastSeenScene: "Kitchen" });
    const results = searchMemories("where is my blue bottle", [blue, red], NOW);
    expect(results[0].objectId).toBe("blue-1");
    const matched = results[0].matched ?? [];
    expect(matched.some((m) => /^name 'bottle'$/.test(m))).toBe(true);
    expect(matched).toContain("colour 'blue'");
  });

  it("explains text hits from OCR/notes with the matched phrase", () => {
    const book = obj({
      objectId: "book-1",
      name: "paperback book",
      label: "book",
      lastSeenScene: "Desk",
      lastSeenTimestamp: NOW - 3600_000,
      history: [entry(NOW - 3600_000, "Desk", { ocrText: "chapter 3 summary", notes: "lent to Sam" })],
    });
    const results = searchMemories("chapter 3", [book], NOW);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].matched).toContain("text 'chapter 3'");
    expect(explainResult("chapter 3", book)).toContain("text 'chapter 3'");
  });

  it("explains scene hits with the scene label", () => {
    const keys = obj({ objectId: "scene-1", name: "keys", label: "key", lastSeenScene: "Dining area", lastSeenTimestamp: NOW - 3600_000, history: [entry(NOW - 3600_000, "Dining area")] });
    const results = searchMemories("dining area", [keys], NOW);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].matched).toContain("scene 'Dining area'");
  });
});

describe("ranked retrieval — colour hard filter", () => {
  it("never returns a red bottle for a 'blue bottle' query", () => {
    const blue = obj({ objectId: "blue-1", lastSeenTimestamp: NOW - 3600_000, history: [entry(NOW - 3600_000, "Dining area")] });
    const red = obj({ objectId: "red-1", name: "red bottle", label: "bottle", lastSeenScene: "Kitchen", lastSeenTimestamp: NOW - 2 * 3600_000, history: [entry(NOW - 2 * 3600_000, "Kitchen")] });
    const results = searchMemories("where is my blue bottle", [blue, red], NOW);
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => r.objectId !== "red-1")).toBe(true);
    expect(results[0].objectId).toBe("blue-1");
  });

  it("lets an object through when its OCR/notes mention the colour", () => {
    const blue = obj({ objectId: "blue-1", lastSeenTimestamp: NOW - 3600_000, history: [entry(NOW - 3600_000, "Dining area")] });
    const teal = obj({
      objectId: "teal-1",
      name: "green bottle",
      label: "bottle",
      lastSeenScene: "Kitchen",
      lastSeenTimestamp: NOW - 3600_000,
      history: [entry(NOW - 3600_000, "Kitchen", { notes: "the blue cap is chipped" })],
    });
    const results = searchMemories("where is my blue bottle", [blue, teal], NOW);
    expect(results.map((r) => r.objectId)).toContain("teal-1");
    expect(results[0].objectId).toBe("blue-1");
  });
});

describe("ranked retrieval — fuzzy matching", () => {
  it("still finds 'bottle' for the misspelling 'botle' (Levenshtein ≤ 1)", () => {
    const results = searchMemories("where is my botle", [obj()], NOW);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].name).toBe("blue bottle");
    expect(results[0].tag).toBe("TOKEN_MATCH");
    expect(results[0].matched?.some((m) => /name 'botle' ≈ 'bottle'/.test(m))).toBe(true);
  });
});

describe("ranked retrieval — time filters", () => {
  it("filters 'today' queries to objects seen today", () => {
    const today = obj({ objectId: "k-today", name: "keys", label: "key", lastSeenScene: "Kitchen", lastSeenTimestamp: NOW - 2 * 3600_000, history: [entry(NOW - 2 * 3600_000, "Kitchen")] });
    const threeDaysAgo = obj({ objectId: "k-old", name: "keys", label: "key", lastSeenScene: "Office", lastSeenTimestamp: NOW - 3 * DAY, history: [entry(NOW - 3 * DAY, "Office")] });
    const results = searchMemories("did i see my keys today", [today, threeDaysAgo], NOW);
    expect(results.map((r) => r.objectId)).toEqual(["k-today"]);
    expect(results[0].answer).toMatch(/keys/i);
  });

  it("filters 'before 5pm' queries to earlier sightings today", () => {
    const morning = obj({ objectId: "k-am", name: "keys", label: "key", lastSeenScene: "Kitchen", lastSeenTimestamp: new Date("2026-12-14T08:15:00").getTime(), history: [entry(new Date("2026-12-14T08:15:00").getTime(), "Kitchen")] });
    const evening = obj({ objectId: "k-pm", name: "keys", label: "key", lastSeenScene: "Car", lastSeenTimestamp: new Date("2026-12-14T20:30:00").getTime(), history: [entry(new Date("2026-12-14T20:30:00").getTime(), "Car")] });
    const results = searchMemories("where are my keys before 5pm", [morning, evening], EVENING_NOW);
    expect(results.map((r) => r.objectId)).toEqual(["k-am"]);
  });

  it("filters 'since yesterday' to sightings from yesterday onward", () => {
    const yesterday = obj({ objectId: "k-y", name: "keys", label: "key", lastSeenScene: "Home", lastSeenTimestamp: new Date("2026-12-13T13:23:00").getTime(), history: [entry(new Date("2026-12-13T13:23:00").getTime(), "Home")] });
    const lastWeek = obj({ objectId: "k-w", name: "keys", label: "key", lastSeenScene: "Office", lastSeenTimestamp: new Date("2026-12-08T09:00:00").getTime(), history: [entry(new Date("2026-12-08T09:00:00").getTime(), "Office")] });
    const results = searchMemories("did i see my keys since yesterday", [yesterday, lastWeek], NOW);
    expect(results.map((r) => r.objectId)).toEqual(["k-y"]);
  });
});

describe("ranked retrieval — sort hints", () => {
  it("orders by first sighting when the query asks 'first seen'", () => {
    const early = obj({ objectId: "k-early", name: "keys", label: "key", lastSeenScene: "Garage", lastSeenTimestamp: NOW - 4 * DAY, history: [entry(NOW - 5 * DAY, "Garage"), entry(NOW - 4 * DAY, "Garage")] });
    const late = obj({ objectId: "k-late", name: "keys", label: "key", lastSeenScene: "Kitchen", lastSeenTimestamp: NOW - 3600_000, history: [entry(NOW - 3600_000, "Kitchen")] });
    const firstSeen = searchMemories("where are my keys first seen", [late, early], NOW);
    expect(firstSeen.map((r) => r.objectId)).toEqual(["k-early", "k-late"]);
    const lastSeen = searchMemories("where are my keys", [late, early], NOW);
    expect(lastSeen.map((r) => r.objectId)).toEqual(["k-late", "k-early"]);
  });
});

describe("ranked retrieval — limits, suggestions, honesty", () => {
  it("returns at most 8 results", () => {
    const many = Array.from({ length: 12 }, (_, i) => obj({ objectId: `k-${i}`, name: "keys", label: "key" }));
    const results = searchMemories("where are my keys", many, NOW);
    expect(results.length).toBe(8);
  });

  it("returns nothing for an empty query and stays honest about it", () => {
    expect(searchMemories("", [obj()])).toEqual([]);
    expect(searchMemories("   ", [obj()])).toEqual([]);
    expect(honestNotFoundAnswer("")).toMatch(/no reliable match/i);
  });

  it("suggests the closest known name and mentions it in the honest answer", () => {
    const suggestions = suggest("botle", [obj()]);
    expect(suggestions[0]).toBe("blue bottle");
    expect(honestNotFoundAnswer("botle", [obj()])).toMatch(/did you mean "blue bottle"/i);
    expect(honestNotFoundAnswer("botle", [obj()])).toMatch(/no reliable match/i);
    expect(suggest("helicopter", [obj()])).toEqual([]);
  });
});

describe("frequentLocations", () => {
  it("counts sightings per scene per object", () => {
    const o = obj({
      history: [
        entry(1, "Dining area"),
        entry(2, "Bedroom"),
        entry(3, "Dining area"),
        entry(4, "dining area"),
      ],
    });
    const locations = frequentLocations([o]);
    expect(locations[0]).toEqual({ objectId: "obj-1", scene: "Dining area", count: 3 });
    expect(locations.find((l) => l.scene === "Bedroom")?.count).toBe(1);
    expect(locations.length).toBe(2);
  });

  it("keeps per-object counts separate", () => {
    const first = obj({ history: [entry(1, "Dining area"), entry(2, "Bedroom")] });
    const second = obj({ objectId: "obj-2", history: [entry(1, "Dining area"), entry(2, "Dining area")] });
    const locations = frequentLocations([first, second]);
    expect(locations.filter((l) => l.objectId === "obj-2")).toEqual([{ objectId: "obj-2", scene: "Dining area", count: 2 }]);
    expect(locations.filter((l) => l.objectId === "obj-1").length).toBe(2);
  });
});