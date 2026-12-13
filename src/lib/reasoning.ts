// Relationship-driven scene reasoning — turns object lists + relations into
// higher-level identities (books in a cupboard => BOOKSHELF), with evidence.
// Pure functions, no DOM.

import type { DetectedObject } from "./scene";

export interface RelationLike {
  subject: string;
  predicate: string;
  object: string;
  confidence: number;
}

export interface CompositeEntity {
  label: string;
  evidence: string;
  confidence: number;
}

const has = (s: string, ...needles: string[]) => needles.some((n) => s.toLowerCase().includes(n));
const isFurniture = (s: string) => has(s, "cupboard", "cabinet", "shelf", "bookshelf", "wardrobe", "closet", "bookcase");
const isBook = (s: string) => has(s, "book", "novel", "textbook", "notebook", "folder", "magazine", "journal", "diary");
const isTable = (s: string) => has(s, "table", "desk");
const isChair = (s: string) => has(s, "chair", "seat", "stool");
const isFlower = (s: string) => has(s, "flower", "blossom", "bouquet", "plant");
const isDoor = (s: string) => has(s, "door", "gate", "entrance");
const isVase = (s: string) => has(s, "vase", "jar", "pot");
const isFrame = (s: string) => has(s, "frame", "photograph", "picture", "photo");

/** Derive composite objects from relationships. Honest, evidence-backed. */
export function deriveComposites(objects: DetectedObject[], relations: RelationLike[]): CompositeEntity[] {
  const out: CompositeEntity[] = [];
  const labels = objects.map((o) => o.label);
  const meanConf = objects.length ? objects.reduce((a, o) => a + o.confidence, 0) / objects.length : 0;
  const relBetween = (kind: "subject" | "object", predicate: string, targetTest: (s: string) => boolean) =>
    relations.filter((r) => r.predicate.toLowerCase() === predicate && targetTest(r[kind]));

  // BOOKSHELF: multiple books contained in / placed on a shelf-like structure
  const shelfCandidates = labels.filter(isFurniture);
  for (const shelf of shelfCandidates) {
    const books = relations.filter((r) =>
      isBook(r.subject) && (r.object === shelf || has(r.object, "shelf", "cupboard", "cabinet"))
      && ["inside", "on", "in", "beside"].some((p) => r.predicate.toLowerCase().includes(p))
    );
    const bookLabels = new Set(books.map((r) => r.subject));
    if (bookLabels.size >= 2) {
      out.push({
        label: "Bookshelf / bookcase",
        evidence: `${bookLabels.size} books ${books[0].predicate.toLowerCase()} the ${shelf}`,
        confidence: Math.min(0.93, meanConf * 0.6 + 0.35),
      });
    }
  }

  // DINING TABLE: a table surrounded by chairs
  const tables = labels.filter(isTable);
  for (const table of tables) {
    const chairs = new Set(
      relations.filter((r) => isChair(r.subject) && has(r.object, "table") && ["around", "beside", "near", "on"].some((p) => r.predicate.toLowerCase().includes(p))).map((r) => r.subject)
    );
    const chairObjects = labels.filter(isChair);
    if (chairObjects.length >= 1 && (chairs.size >= 1 || relations.some((r) => isChair(r.subject) && has(r.object, "table")))) {
      out.push({
        label: "Dining table / dining area",
        evidence: `${chairObjects.length} chair${chairObjects.length > 1 ? "s" : ""} around ${table}`,
        confidence: Math.min(0.9, meanConf * 0.6 + 0.3),
      });
    }
  }

  // FLORAL DOOR DECORATION: flowers attached to a door
  for (const r of relations) {
    if (isFlower(r.subject) && isDoor(r.object) && ["attached", "on", "hanging", "near", "beside"].some((p) => r.predicate.toLowerCase().includes(p))) {
      out.push({ label: "Floral door decoration", evidence: `${r.subject} ${r.predicate.toLowerCase()} ${r.object}`, confidence: Math.min(0.9, meanConf * 0.6 + 0.3) });
    }
  }

  // FLOWER ARRANGEMENT: flowers inside a vase
  for (const r of relations) {
    if (isFlower(r.subject) && isVase(r.object) && ["inside", "in", "on"].some((p) => r.predicate.toLowerCase().includes(p))) {
      out.push({ label: "Flower arrangement in vase", evidence: `${r.subject} ${r.predicate.toLowerCase()} ${r.object}`, confidence: Math.min(0.92, meanConf * 0.6 + 0.32) });
    }
  }

  // WALL PHOTO DISPLAY: multiple frames near each other on a wall
  const frames = labels.filter(isFrame);
  if (frames.length >= 2) {
    out.push({ label: "Wall photo display", evidence: `${frames.length} frames arranged together`, confidence: Math.min(0.85, meanConf * 0.6 + 0.25) });
  }

  // STUDY AREA: desk/laptop + books or notebooks
  if ((labels.some(isTable) || labels.some((l) => has(l, "laptop", "computer"))) && labels.some(isBook)) {
    out.push({ label: "Study area", evidence: "writing surface with books/notebooks", confidence: Math.min(0.82, meanConf * 0.6 + 0.22) });
  }

  // de-dupe
  return [...new Map(out.map((c) => [c.label, c])).values()];
}
