import { describe, it, expect } from "vitest";
import {
  dayKey,
  share,
  topScene,
  groupByDay,
  locationHotspots,
  habits,
  dailyDigest,
  exportCsv,
  exportJson,
  type DayBucket,
  type Hotspot,
  type Habit,
  type Digest,
} from "../insights";
import type { StoredObject, Sighting } from "../memory";

// Local-time literals keep every assertion timezone-independent.
const ts = (local: string): number => new Date(local).getTime();

function sighting(over: Partial<Sighting> & { timestamp: number; sceneLabel: string }): Sighting {
  return {
    id: `s-${over.timestamp}-${over.sceneLabel}`,
    objectId: "obj-1",
    name: "blue bottle",
    label: "bottle",
    status: "VERIFIED",
    confidence: 0.9,
    imageBlob: null,
    relationships: [],
    heuristic: false,
    ...over,
  };
}

function obj(history: Sighting[], over: Partial<StoredObject> = {}): StoredObject {
  const last = history.length > 0 ? history[history.length - 1] : undefined;
  return {
    objectId: "obj-1",
    name: "blue bottle",
    label: "bottle",
    status: "VERIFIED",
    confidence: 0.9,
    lastSeenTimestamp: last ? last.timestamp : 0,
    lastSeenScene: last ? last.sceneLabel : "",
    lastLocations: [...new Set(history.map((h) => h.sceneLabel))],
    lastImageBlob: null,
    history,
    createdAt: history.length > 0 ? history[0].timestamp : 0,
    updatedAt: last ? last.timestamp : 0,
    ...over,
  };
}

describe("dayKey", () => {
  it("produces stable local date strings", () => {
    expect(dayKey(ts("2026-12-13T08:15:00"))).toBe("2026-12-13");
    expect(dayKey(ts("2026-01-05T09:00:00"))).toBe("2026-01-05");
  });

  it("maps any time on the same local day to one key and rolls over at local midnight", () => {
    const morning = dayKey(ts("2026-12-13T00:00:01"));
    const night = dayKey(ts("2026-12-13T23:59:59"));
    const next = dayKey(ts("2026-12-14T00:00:00"));
    expect(morning).toBe("2026-12-13");
    expect(night).toBe("2026-12-13");
    expect(next).toBe("2026-12-14");
  });
});

describe("share", () => {
  it("returns the exact fraction and 0 when there is nothing to divide by", () => {
    expect(share(1, 4)).toBe(0.25);
    expect(share(0, 4)).toBe(0);
    expect(share(3, 0)).toBe(0);
  });
});

describe("topScene", () => {
  it("returns the highest-count scene, or null when empty", () => {
    expect(topScene([{ scene: "Bedroom", count: 2 }, { scene: "Kitchen", count: 5 }])).toBe("Kitchen");
    expect(topScene([{ scene: "B", count: 1 }, { scene: "A", count: 1 }])).toBe("A");
    expect(topScene([])).toBeNull();
  });
});

describe("groupByDay", () => {
  const now = ts("2026-12-14T12:00:00");
  const objects: StoredObject[] = [
    obj(
      [
        sighting({ timestamp: ts("2026-12-13T09:00:00"), sceneLabel: "Bedroom" }),
        sighting({ timestamp: ts("2026-12-13T21:00:00"), sceneLabel: "Bedroom" }),
        sighting({ timestamp: ts("2026-12-13T22:00:00"), sceneLabel: "Kitchen" }),
        sighting({ timestamp: ts("2026-12-11T10:00:00"), sceneLabel: "Office" }),
      ],
      { objectId: "obj-1" }
    ),
  ];

  it("buckets sightings by day, newest first, skipping empty days", () => {
    const days: DayBucket[] = groupByDay(objects, now);
    expect(days.map((d) => d.date)).toEqual(["2026-12-13", "2026-12-11"]);
    expect(days[0].total).toBe(3);
    expect(days[1].total).toBe(1);
    expect(days[0].label.length).toBeGreaterThan(0);
  });

  it("carries first/last timestamps and scenes ranked by count", () => {
    const [d13] = groupByDay(objects, now);
    expect(d13.firstTs).toBe(ts("2026-12-13T09:00:00"));
    expect(d13.lastTs).toBe(ts("2026-12-13T22:00:00"));
    expect(d13.scenes).toEqual([
      { scene: "Bedroom", count: 2 },
      { scene: "Kitchen", count: 1 },
    ]);
  });

  it("returns an empty list when there is nothing stored", () => {
    expect(groupByDay([], now)).toEqual([]);
  });
});

describe("locationHotspots", () => {
  const objects: StoredObject[] = [
    obj(
      [
        sighting({ timestamp: ts("2026-12-13T09:00:00"), sceneLabel: "Bedroom" }),
        sighting({ timestamp: ts("2026-12-13T12:00:00"), sceneLabel: "Bedroom" }),
        sighting({ timestamp: ts("2026-12-13T13:00:00"), sceneLabel: "Kitchen" }),
        sighting({ timestamp: ts("2026-12-13T15:00:00"), sceneLabel: "Office" }),
      ],
      { objectId: "obj-1" }
    ),
  ];

  it("counts scenes and reports shares that sum to ~1", () => {
    const hotspots: Hotspot[] = locationHotspots(objects);
    expect(hotspots.map((h) => h.scene)).toEqual(["Bedroom", "Kitchen", "Office"]);
    expect(hotspots[0].count).toBe(2);
    expect(hotspots[0].share).toBeCloseTo(0.5, 5);
    const sum = hotspots.reduce((n, h) => n + h.share, 0);
    expect(sum).toBeCloseTo(1, 5);
  });

  it("honours the limit and returns nothing without sightings", () => {
    expect(locationHotspots(objects, 1).length).toBe(1);
    expect(locationHotspots([], 5)).toEqual([]);
  });
});

describe("habits", () => {
  it("reports the most frequent scene as usual and counts moves between scenes", () => {
    const bottle = obj(
      [
        sighting({ timestamp: ts("2026-12-11T09:00:00"), sceneLabel: "Bedroom", objectId: "obj-1", name: "blue bottle" }),
        sighting({ timestamp: ts("2026-12-12T09:00:00"), sceneLabel: "Bedroom", objectId: "obj-1", name: "blue bottle" }),
        sighting({ timestamp: ts("2026-12-13T09:00:00"), sceneLabel: "Kitchen", objectId: "obj-1", name: "blue bottle" }),
      ],
      { objectId: "obj-1", name: "blue bottle" }
    );
    const list: Habit[] = habits([bottle]);
    expect(list.length).toBe(1);
    expect(list[0].name).toBe("blue bottle");
    expect(list[0].usualScene).toBe("Bedroom");
    expect(list[0].usualShare).toBeCloseTo(2 / 3, 5);
    expect(list[0].moves).toBeGreaterThanOrEqual(1);
  });

  it("excludes objects seen in only one scene", () => {
    const keys = obj(
      [
        sighting({ timestamp: ts("2026-12-12T09:00:00"), sceneLabel: "Hallway", objectId: "obj-2", name: "keys" }),
        sighting({ timestamp: ts("2026-12-13T09:00:00"), sceneLabel: "Hallway", objectId: "obj-2", name: "keys" }),
      ],
      { objectId: "obj-2", name: "keys" }
    );
    expect(habits([keys])).toEqual([]);
  });

  it("ranks objects with more moves first", () => {
    const bottle = obj(
      [
        sighting({ timestamp: ts("2026-12-11T09:00:00"), sceneLabel: "Bedroom", objectId: "obj-1", name: "blue bottle" }),
        sighting({ timestamp: ts("2026-12-12T09:00:00"), sceneLabel: "Kitchen", objectId: "obj-1", name: "blue bottle" }),
        sighting({ timestamp: ts("2026-12-13T09:00:00"), sceneLabel: "Office", objectId: "obj-1", name: "blue bottle" }),
      ],
      { objectId: "obj-1", name: "blue bottle" }
    );
    const backpack = obj(
      [
        sighting({ timestamp: ts("2026-12-12T09:00:00"), sceneLabel: "Bedroom", objectId: "obj-2", name: "backpack" }),
        sighting({ timestamp: ts("2026-12-13T09:00:00"), sceneLabel: "Hallway", objectId: "obj-2", name: "backpack" }),
      ],
      { objectId: "obj-2", name: "backpack" }
    );
    const list = habits([backpack, bottle]);
    expect(list[0].name).toBe("blue bottle");
    expect(list[1].name).toBe("backpack");
  });
});

describe("dailyDigest", () => {
  const now = ts("2026-12-14T18:00:00");

  it("says so explicitly when there is nothing stored at all", () => {
    const d: Digest = dailyDigest([], now);
    expect(d.headline).toMatch(/no sightings/i);
    expect(d.bullets.length).toBeGreaterThan(0);
    expect(d.bullets.join(" ")).toMatch(/nothing was captured/i);
  });

  it("says so explicitly when objects exist but nothing was seen today", () => {
    const older = obj(
      [sighting({ timestamp: ts("2026-12-12T09:00:00"), sceneLabel: "Bedroom" })],
      { objectId: "obj-1" }
    );
    const d: Digest = dailyDigest([older], now);
    expect(d.headline).toMatch(/no sightings/i);
  });

  it("mentions the most-seen scene, the top object and new objects", () => {
    const bottle = obj(
      [
        sighting({ timestamp: ts("2026-12-14T09:00:00"), sceneLabel: "Bedroom", objectId: "obj-1", name: "blue bottle" }),
        sighting({ timestamp: ts("2026-12-14T12:00:00"), sceneLabel: "Bedroom", objectId: "obj-1", name: "blue bottle" }),
        sighting({ timestamp: ts("2026-12-14T13:00:00"), sceneLabel: "Kitchen", objectId: "obj-1", name: "blue bottle" }),
      ],
      { objectId: "obj-1", name: "blue bottle", createdAt: ts("2026-12-14T09:00:00") }
    );
    const keys = obj(
      [sighting({ timestamp: ts("2026-12-14T15:00:00"), sceneLabel: "Kitchen", objectId: "obj-2", name: "keys" })],
      { objectId: "obj-2", name: "keys" }
    );
    const d: Digest = dailyDigest([bottle, keys], now);
    expect(d.headline).toMatch(/4 sightings/i);
    expect(d.headline).toMatch(/2 scenes/i);
    expect(d.bullets.join(" ")).toMatch(/Bedroom/);
    expect(d.bullets.join(" ")).toMatch(/blue bottle/);
    expect(d.bullets.join(" ")).toMatch(/new objects/i);
  });
});

describe("exportCsv", () => {
  const objects: StoredObject[] = [
    obj(
      [
        sighting({ timestamp: ts("2026-12-13T09:00:00"), sceneLabel: "Bedroom" }),
        sighting({ timestamp: ts("2026-12-13T21:00:00"), sceneLabel: "Kitchen" }),
      ],
      { objectId: "obj-1", name: "blue bottle" }
    ),
    obj(
      [sighting({ timestamp: ts("2026-12-12T10:00:00"), sceneLabel: "Hallway" })],
      { objectId: "obj-2", name: "keys, spare" }
    ),
  ];

  it("writes the header and one row per object", () => {
    const csv = exportCsv(objects);
    const lines = csv.split("\n");
    expect(lines[0]).toBe("objectId,name,label,status,confidence,lastScene,lastSeenISO,sightingsCount");
    expect(lines.length).toBe(3);
    expect(lines[1]).toContain("blue bottle");
    expect(lines[1]).toContain("Kitchen");
    expect(lines[1]).toContain("2026-12-13T");
    expect(lines[1]).toContain(",2");
  });

  it("quotes cells that contain commas", () => {
    const csv = exportCsv(objects);
    expect(csv).toContain('"keys, spare"');
  });
});

describe("exportJson", () => {
  const objects: StoredObject[] = [
    obj(
      [
        sighting({
          timestamp: ts("2026-12-13T09:00:00"),
          sceneLabel: "Bedroom",
          ocrText: "label text",
          imageBlob: new Blob(["x"]),
          relationships: [{ subject: "bottle", predicate: "ON", object: "desk", confidence: 0.8 }],
        }),
      ],
      { objectId: "obj-1", name: "blue bottle", lastImageBlob: new Blob(["y"]) }
    ),
  ];

  it("parses, keeps counts and excludes every blob", () => {
    const parsed = JSON.parse(exportJson(objects)) as {
      objectCount: number;
      sightingCount: number;
      objects: Array<Record<string, unknown>>;
    };
    expect(parsed.objectCount).toBe(1);
    expect(parsed.sightingCount).toBe(1);
    const first = parsed.objects[0];
    expect(first.lastImageBlob).toBeUndefined();
    expect(first.sightingsCount).toBe(1);
    expect(first.lastSeenISO).toBe(new Date(ts("2026-12-13T09:00:00")).toISOString());
    const history = first.history as Array<Record<string, unknown>>;
    expect(history[0].imageBlob).toBeUndefined();
    expect(history[0].ocrText).toBe("label text");
    expect(exportJson(objects)).not.toContain("imageBlob");
    expect(exportJson(objects)).not.toContain("Blob");
  });
});