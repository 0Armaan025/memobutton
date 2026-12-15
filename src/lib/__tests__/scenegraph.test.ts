import { describe, it, expect } from "vitest";
import type { DetectedObject } from "../scene";
import type { Relationship } from "../relationships";
import {
  colorPrefixOf,
  deriveZones,
  describeScene,
  inferSupportSurfaces,
  itemsOnSurface,
  pointInZone,
  zoneNameFor,
  type SupportSurface,
  type Zone,
} from "../scenegraph";

const o = (label: string, conf = 0.85, box: [number, number, number, number] = [0, 0, 100, 200]): DetectedObject =>
  ({ label, confidence: conf, box, area: box[2] * box[3] });
const rel = (subject: string, predicate: Relationship["predicate"], object: string): Relationship =>
  ({ subject, predicate, object, confidence: 0.85 });
const emptyZones: Zone[] = [];

describe("inferSupportSurfaces", () => {
  it("takes the top edge of a table as the support plane and projects upward", () => {
    // study table drawn [x=100, y=300, w=240, h=60] → topY 300, band 204..300
    const table = o("study table", 0.9, [100, 300, 240, 60]);
    const surfaces = inferSupportSurfaces([table], 800, 600);
    expect(surfaces).toHaveLength(1);
    const s = surfaces[0];
    expect(s.topY).toBe(300);
    expect(s.insideX).toEqual([100, 340]);
    expect(s.kind).toBe("table");
    expect(s.box).toEqual([100, 300, 240, 60]);
  });

  it("captures an object resting ON a table by geometry (projected region)", () => {
    const table = o("study table", 0.9, [100, 300, 240, 60]);
    const notebook = o("notebook", 0.8, [140, 250, 80, 50]); // bottom == 300 == topY
    const surfaces = inferSupportSurfaces([table, notebook], 800, 600);
    const items = itemsOnSurface(surfaces[0], [table, notebook], []);
    expect(items).toEqual(["notebook"]);
  });

  it("captures an object ON a table from an explicit ON relation", () => {
    const table = o("study table", 0.9, [100, 300, 240, 60]);
    // notebook box floats above the table (nemotron-style relation, geometry disagrees)
    const notebook = o("notebook", 0.8, [140, 100, 80, 50]);
    const relations = [rel("notebook", "ON", "study table")];
    const surfaces = inferSupportSurfaces([table, notebook], 800, 600);
    const items = itemsOnSurface(surfaces[0], [table, notebook], relations);
    expect(items).toContain("notebook");
  });

  it("two tables in one frame produce two surfaces and attach items to the right one", () => {
    const study = o("study table", 0.88, [40, 300, 200, 60]);
    const dining = o("dining table", 0.82, [430, 300, 220, 70]);
    const notebook = o("notebook", 0.8, [90, 252, 70, 48]); // on study table
    const bowl = o("bowl", 0.75, [480, 250, 60, 50]); // on dining table
    const objects = [study, dining, notebook, bowl];
    const surfaces = inferSupportSurfaces(objects, 800, 600);
    expect(surfaces).toHaveLength(2);
    const s1 = surfaces.find((s) => s.label === "study table")!;
    const s2 = surfaces.find((s) => s.label === "dining table")!;
    expect(itemsOnSurface(s1, objects, [])).toEqual(["notebook"]);
    expect(itemsOnSurface(s2, objects, [])).toEqual(["bowl"]);
  });
});

describe("deriveZones", () => {
  it("names a books + cabinet cluster a reading / storage zone", () => {
    const objects = [
      o("cabboard", 0.8, [10, 10, 120, 300]),
      o("book", 0.85, [30, 40, 30, 40]),
      o("book (2)", 0.8, [30, 90, 30, 40]),
    ];
    const zones = deriveZones(objects, 800, 600);
    expect(zones).toHaveLength(1);
    expect(zones[0].name).toBe("Reading / storage zone");
    expect(zones[0].items).toContain("book");
    expect(zones[0].items).toContain("book (2)");
  });

  it("names a laptop + book cluster a study area", () => {
    const objects = [
      o("laptop", 0.9, [20, 20, 160, 100]),
      o("book", 0.85, [220, 20, 40, 60]),
    ];
    const zones = deriveZones(objects, 800, 600);
    expect(zones).toHaveLength(1);
    expect(zones[0].name).toBe("Study area");
  });

  it("names a bed + pillow cluster a bedroom / sleeping area", () => {
    const objects = [
      o("bed", 0.92, [60, 40, 400, 300]),
      o("pillow", 0.8, [120, 60, 90, 40]),
    ];
    const zones = deriveZones(objects, 800, 600);
    expect(zones).toHaveLength(1);
    expect(zones[0].name).toBe("Bedroom / sleeping area");
  });

  it("pointInZone tests the zone bounding box", () => {
    const zone = deriveZones([o("book", 0.8, [100, 100, 50, 50])], 800, 600)[0];
    expect(pointInZone(zone, 125, 125)).toBe(true);
    expect(pointInZone(zone, 700, 500)).toBe(false);
  });

  it("zoneNameFor priority: hardware beats generic books", () => {
    expect(zoneNameFor(["laptop", "book", "chair"])).toBe("Study area");
    expect(zoneNameFor(["book", "book"])).toBe("Reading / storage zone");
    expect(zoneNameFor(["couch", "tv", "remote"])).toBe("Living area");
    expect(zoneNameFor(["fridge", "bottle"])).toBe("Kitchen area");
    expect(zoneNameFor(["dining table", "chair"])).toBe("Dining area");
    expect(zoneNameFor(["cat"])).toBe("Objects zone");
  });

  it("colorPrefixOf reads a leading common colour word only", () => {
    expect(colorPrefixOf("blue bottle")).toBe("blue");
    expect(colorPrefixOf("red chair")).toBe("red");
    expect(colorPrefixOf("bottle")).toBeNull();
    expect(colorPrefixOf("dark blue bottle")).toBeNull();
  });
});

describe("describeScene", () => {
  it("describes the study table in PRD example shape and order", () => {
    const objects = [
      o("study table", 0.9, [100, 300, 240, 60]),
      o("notebook", 0.8, [140, 250, 80, 50]),
      o("blue bottle", 0.78, [220, 255, 50, 45]),
      o("chair", 0.75, [120, 380, 60, 90]),
    ];
    const relations = [
      rel("notebook", "ON", "study table"),
      rel("blue bottle", "ON", "study table"),
      rel("chair", "BESIDE", "study table"),
    ];
    const surfaces = inferSupportSurfaces(objects, 800, 600);
    const zones = deriveZones(objects, 800, 600);
    const narrative = describeScene(objects, relations, surfaces, zones);

    expect(narrative.paragraphs[0]).toBe(
      "The room contains a study area. A notebook and blue bottle are placed on the study table. A chair is positioned in front of the study table.",
    );
    // zone sentence comes before the surface sentence
    const text = narrative.paragraphs.join(" ");
    expect(text.indexOf("study area")).toBeLessThan(text.indexOf("placed on the study table"));
  });

  it("reports a closed almirah without inventing its contents", () => {
    const objects = [o("almirah", 0.85, [0, 0, 140, 320])];
    const narrative = describeScene(objects, [], inferSupportSurfaces(objects, 800, 600), emptyZones);
    expect(narrative.paragraphs.join(" ")).toContain("The almirah is closed; its contents are not visible.");
  });

  it("does not call furniture closed when something is visibly inside it", () => {
    const cabinet = o("cupboard", 0.85, [0, 0, 140, 320]);
    const shirt = o("shirt", 0.7, [30, 60, 40, 60]);
    const objects = [cabinet, shirt];
    const narrative = describeScene(objects, [], inferSupportSurfaces(objects, 800, 600), emptyZones);
    expect(narrative.paragraphs.join(" ")).not.toContain("contents are not visible");
    expect(narrative.paragraphs.join(" ")).toContain("shirt is INSIDE the cupboard");
  });

  it("returns the no-objects sentence for an empty frame", () => {
    const narrative = describeScene([], [], [], []);
    expect(narrative).toEqual({ paragraphs: ["No objects are visible in this frame."] });
  });

  it("renders INSIDE and BESIDE relations as sentences", () => {
    const objects = [o("book", 0.8, [30, 60, 40, 60]), o("cupboard", 0.8, [0, 0, 140, 320])];
    const relations = [rel("book", "INSIDE", "cupboard"), rel("chair", "BESIDE", "cupboard")];
    const text = describeScene(objects, relations, [], []).paragraphs.join(" ");
    expect(text).toContain("book is INSIDE the cupboard");
    expect(text).toContain("chair is BESIDE the cupboard");
  });

  it("lists distinct surfaces without repeating ON relations", () => {
    const objects = [
      o("shelf", 0.8, [40, 120, 300, 20]),
      o("book", 0.85, [80, 72, 40, 48]),
      o("counter", 0.8, [40, 400, 300, 30]),
      o("cup", 0.8, [90, 354, 40, 46]),
    ];
    const surfaces = inferSupportSurfaces(objects, 800, 600);
    expect(surfaces.map((s) => s.kind)).toEqual(["shelf", "counter"]);
    const narrative = describeScene(objects, [], surfaces, []);
    const text = narrative.paragraphs.join(" ");
    expect(text).toContain("on the shelf");
    expect(text).toContain("on the counter");
  });
});