// Furniture identification by STRUCTURE + CONTENTS + CONTEXT — never by
// appearance alone. A tall box is not called a bookshelf unless books are
// actually seen in/on it; a closed storage unit reports contents unknown.

import type { DetectedObject } from "./scene";
import type { Relationship } from "./relationships";
import type { ColorSignature } from "./identity";

export interface FurnitureInsight {
  objectLabel: string;
  kind: "bookshelf" | "almirah" | "refrigerator" | "storage cabinet" | "storage cupboard (uncertain)" | "table" | "bed" | "seating";
  displayName: string;
  confidence: number;
  evidence: string[];
  contentsKnown: boolean;
  contents: string[];
}

const has = (s: string, ...needles: string[]) => needles.some((n) => s.toLowerCase().includes(n));
const isBook = (s: string) => has(s, "book", "novel", "textbook", "notebook", "folder", "magazine", "journal", "diary");
const isClothing = (s: string) => has(s, "shirt", "jacket", "trousers", "pants", "dress", "cloth", "sweater", "hoodie", "fabric");
const isContainer = (s: string) => has(s, "box", "basket", "container", "bin", "bag", "suitcase");
const isStorageFurniture = (s: string) => has(s, "cupboard", "cabinet", "shelf", "bookshelf", "wardrobe", "almirah", "closet", "bookcase", "drawer");
const isTableLike = (s: string) => has(s, "dining table", "desk", "study table", "table") && !has(s, "sideboard");
const isFridgeLike = (s: string) => has(s, "refrigerator", "fridge", "freezer");

export function nearestColorName(c: ColorSignature): string {
  const { r, g, b } = c;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const lum = (r + g + b) / 3;
  if (lum < 45) return "black";
  if (lum > 215 && max - min < 28) return "white";
  if (max - min < 18) return lum > 150 ? "light grey" : "grey";
  const dominant = r === max ? "red" : g === max ? "green" : "blue";
  if (r > g + 25 && g > b + 10 && r < 200) return "brown";
  if (r > 180 && g > 150 && b < 110) return "yellow";
  if (r > 150 && b > 120 && g < 120) return "pink/purple";
  if (dominant === "green" && g > r + 25) return "green";
  if (dominant === "blue") return "blue";
  if (dominant === "red") return "red";
  return "brown";
}

interface ContentsInfo { books: string[]; clothes: string[]; containers: string[]; others: string[] }

function contentsOf(target: string, objects: DetectedObject[], relations: Relationship[]): ContentsInfo {
  const inside: string[] = [], on: string[] = [];
  const targetObj = objects.find((o) => o.label === target);
  for (const r of relations) {
    const pred = r.predicate.toLowerCase();
    if (r.object !== target) continue;
    if (pred.includes("inside")) inside.push(r.subject);
    else if (pred.includes("on") || pred.includes("above")) on.push(r.subject);
  }
  // Geometric containment rescues cases where relations dedupe identical
  // items (three "book" detections collapse into one relation triple).
  if (targetObj) {
    const [tx, ty, tw, th] = targetObj.box;
    for (const o of objects) {
      if (o === targetObj || o.label === target) continue;
      const cx = o.box[0] + o.box[2] / 2, cy = o.box[1] + o.box[3] / 2;
      const insideBox = cx >= tx && cx <= tx + tw && cy >= ty && cy <= ty + th;
      const bottom = o.box[1] + o.box[3];
      const restsOnTop = Math.abs(bottom - ty) <= Math.max(8, th * 0.12)
        && o.box[0] < tx + tw && o.box[0] + o.box[2] > tx;
      const name = o.label;
      if (insideBox && !inside.includes(name)) inside.push(name);
      else if (insideBox) inside.push(name); // count duplicates as separate items
      else if (restsOnTop && !on.includes(name)) on.push(name);
    }
  }
  const all = [...inside, ...on];
  return {
    books: all.filter(isBook),
    clothes: all.filter(isClothing),
    containers: all.filter(isContainer),
    others: all.filter((s) => !isBook(s) && !isClothing(s) && !isContainer(s)),
  };
}

export function classifyFurniture(
  objects: DetectedObject[],
  relations: Relationship[],
  frameW: number,
  frameH: number
): FurnitureInsight[] {
  const out: FurnitureInsight[] = [];
  const frameArea = Math.max(1, frameW * frameH);

  for (const obj of objects) {
    const label = obj.label.toLowerCase();
    const w = obj.box[2], h = obj.box[3];
    const aspect = w > 0 ? h / w : 1; // height / width
    const relArea = obj.area / frameArea;
    const contents = contentsOf(obj.label, objects, relations);
    const knownContents = [...contents.books, ...contents.clothes, ...contents.containers, ...contents.others];

    if (isFridgeLike(label)) {
      out.push({
        objectLabel: obj.label, kind: "refrigerator", displayName: "Refrigerator",
        confidence: Math.min(0.95, obj.confidence + 0.05),
        evidence: ["appliance form factor detected"],
        contentsKnown: false, contents: [],
      });
      continue;
    }

    if (isStorageFurniture(label)) {
      const tall = aspect > 1.25;
      const big = relArea > 0.06;
      if (contents.books.length >= 2) {
        out.push({
          objectLabel: obj.label, kind: "bookshelf", displayName: "Bookshelf / bookcase",
          confidence: Math.min(0.93, obj.confidence * 0.7 + 0.3),
          evidence: [`${contents.books.length} books visible in/on it`, tall ? "tall multi-level structure" : "shelf-like structure"],
          contentsKnown: true, contents: knownContents,
        });
      } else if (contents.clothes.length >= 1 && tall) {
        out.push({
          objectLabel: obj.label, kind: "almirah", displayName: "Almirah / wardrobe",
          confidence: Math.min(0.88, obj.confidence * 0.7 + 0.25),
          evidence: ["tall enclosed storage", `${contents.clothes.length} clothing item(s) visible`],
          contentsKnown: true, contents: knownContents,
        });
      } else if (contents.containers.length >= 1 && contents.books.length === 0 && contents.clothes.length === 0) {
        out.push({
          objectLabel: obj.label, kind: "storage cabinet", displayName: "Storage cabinet",
          confidence: Math.min(0.85, obj.confidence * 0.7 + 0.22),
          evidence: ["enclosed storage structure", `${contents.containers.length} container(s) visible`],
          contentsKnown: true, contents: knownContents,
        });
      } else if (tall && big) {
        out.push({
          objectLabel: obj.label, kind: "storage cupboard (uncertain)", displayName: "Storage cupboard (type uncertain)",
          confidence: 0.45,
          evidence: ["tall storage structure", "contents not visible — cannot distinguish bookshelf/almirah/cabinet"],
          contentsKnown: false, contents: [],
        });
      } else if (knownContents.length) {
        out.push({
          objectLabel: obj.label, kind: "storage cabinet", displayName: "Storage cabinet",
          confidence: Math.min(0.8, obj.confidence * 0.7 + 0.2),
          evidence: ["storage furniture with visible contents"],
          contentsKnown: true, contents: knownContents,
        });
      }
      continue;
    }

    if (isTableLike(label)) {
      const chairsBeside = relations.filter((r) => has(r.subject, "chair") && r.object === obj.label).length;
      const onTop = contentsOf(obj.label, objects, relations);
      const onItems = [...onTop.books, ...onTop.containers, ...onTop.others];
      out.push({
        objectLabel: obj.label, kind: "table",
        displayName: chairsBeside ? "Dining table" : "Table / desk",
        confidence: Math.min(0.9, obj.confidence + 0.05),
        evidence: [chairsBeside ? `${chairsBeside} chair(s) around it` : "flat work surface", onItems.length ? `on top: ${onItems.slice(0, 3).join(", ")}` : "surface contents not clearly visible"],
        contentsKnown: onItems.length > 0, contents: onItems,
      });
      continue;
    }

    if (has(label, "bed")) {
      const bedding = objects.filter((o) => has(o.label, "pillow", "blanket")).map((o) => o.label);
      out.push({
        objectLabel: obj.label, kind: "bed", displayName: "Bed",
        confidence: Math.min(0.92, obj.confidence + 0.04),
        evidence: [bedding.length ? `bedding visible: ${bedding.join(", ")}` : "bed frame/mattress detected"],
        contentsKnown: bedding.length > 0, contents: bedding,
      });
      continue;
    }

    if (has(label, "chair", "couch", "sofa", "bench", "stool")) {
      out.push({
        objectLabel: obj.label, kind: "seating", displayName: label,
        confidence: obj.confidence,
        evidence: ["seating furniture"],
        contentsKnown: false, contents: [],
      });
    }
  }

  return out;
}
