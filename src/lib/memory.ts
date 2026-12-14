// Local-only memory database — IndexedDB via idb. No server, no uploads, no keys.
// All camera frames live here as blobs; nothing leaves the device.

import type { ColorSignature } from "./identity";

const DB_NAME = "memobutton-memory";
const DB_VERSION = 1;

export type Status = "VERIFIED" | "NEEDS VERIFICATION" | "UNIDENTIFIED";

export interface StoredObject {
  objectId: string;
  name: string;
  label: string;            // coco label family
  status: Status;
  confidence: number;
  lastSeenTimestamp: number;
  lastSeenScene: string;
  lastLocations: string[];
  lastImageBlob: Blob | null;
  history: Sighting[];
  signature?: { color: ColorSignature; relativeArea: number; aspect?: number };
  createdAt: number;
  updatedAt: number;
}

export interface Sighting {
  id: string;
  objectId: string;
  name: string;
  label: string;
  status: Status;
  confidence: number;
  timestamp: number;
  sceneLabel: string;
  imageBlob: Blob | null;
  relationships: Array<{ subject: string; predicate: string; object: string; confidence: number }>;
  signature?: { color: ColorSignature; relativeArea: number; aspect?: number };
  ocrText?: string;
  notes?: string;
  heuristic: boolean;
}

export interface Correction {
  id: string;
  objectId: string;
  originalName: string;
  correctedName: string;
  note?: string;
  timestamp: number;
}

// Minimal storage interface — injectable for tests.
export interface MemoryStorage {
  deleteObject(objectId: string): Promise<void>;
  getObject(objectId: string): Promise<StoredObject | undefined>;
  putObject(obj: StoredObject): Promise<void>;
  getAllObjects(): Promise<StoredObject[]>;
  putSighting(s: Sighting): Promise<void>;
  getSightingsFor(objectId: string): Promise<Sighting[]>;
  getCorrections(): Promise<Correction[]>;
  putCorrection(c: Correction): Promise<void>;
  clear(): Promise<void>;
}

// --- IndexedDB implementation ---
let idbPromise: Promise<any> | null = null;

async function getDB() {
  if (idbPromise) return idbPromise;
  idbPromise = import("idb").then(({ openDB }) =>
    openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("objects")) db.createObjectStore("objects", { keyPath: "objectId" });
        if (!db.objectStoreNames.contains("sightings")) {
          const os = db.createObjectStore("sightings", { keyPath: "id" });
          os.createIndex("by-objectId", "objectId");
        }
        if (!db.objectStoreNames.contains("corrections")) db.createObjectStore("corrections", { keyPath: "id" });
      },
    })
  );
  return idbPromise;
}

const indexedDBStorage: MemoryStorage = {
  async deleteObject(objectId) {
    const db = await getDB();
    const tx = db.transaction(["objects", "sightings", "corrections"], "readwrite");
    await tx.objectStore("objects").delete(objectId);
    const sightings = await tx.objectStore("sightings").index("by-objectId").getAllKeys(objectId);
    for (const key of sightings) await tx.objectStore("sightings").delete(key);
    return tx.done;
  },
  async getObject(objectId) {
    const db = await getDB();
    return db.get("objects", objectId);
  },
  async putObject(obj) {
    const db = await getDB();
    return db.put("objects", obj);
  },
  async getAllObjects() {
    const db = await getDB();
    return db.getAll("objects");
  },
  async putSighting(s) {
    const db = await getDB();
    return db.put("sightings", s);
  },
  async getSightingsFor(objectId) {
    const db = await getDB();
    const tx = db.transaction("sightings", "readonly");
    return tx.objectStore("sightings").index("by-objectId").getAll(objectId);
  },
  async getCorrections() {
    const db = await getDB();
    return db.getAll("corrections");
  },
  async putCorrection(c) {
    const db = await getDB();
    return db.put("corrections", c);
  },
  async clear() {
    const db = await getDB();
    const tx = db.transaction(["objects", "sightings", "corrections"], "readwrite");
    await tx.objectStore("objects").clear();
    await tx.objectStore("sightings").clear();
    await tx.objectStore("corrections").clear();
    return tx.done;
  },
};

let storage: MemoryStorage = indexedDBStorage;

/** Inject a storage backend (used by tests). */
export function setMemoryStorage(s: MemoryStorage): void {
  storage = s;
}

/** Reset to the default IndexedDB backend. */
export function resetMemoryStorage(): void {
  storage = indexedDBStorage;
}

function now(): number {
  return Date.now();
}

function newId(prefix: string): string {
  return `${prefix}-${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function getObjectCount(): Promise<number> {
  const all = await storage.getAllObjects();
  return all.length;
}

export async function getObject(objectId: string): Promise<StoredObject | undefined> {
  return storage.getObject(objectId);
}

export async function getAllObjects(): Promise<StoredObject[]> {
  const all = await storage.getAllObjects();
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getSightingsFor(objectId: string): Promise<Sighting[]> {
  return storage.getSightingsFor(objectId);
}

export async function saveSighting(sighting: Sighting, existing?: StoredObject): Promise<{ objectId: string; isNewObject: boolean }> {
  const now = sighting.timestamp ?? Date.now();
  const objectId = existing?.objectId ?? sighting.objectId;

  const existingSightings = existing?.history ?? [];
  const history = [...existingSightings, sighting].slice(-50);

  const obj: StoredObject = {
    objectId,
    name: sighting.name,
    label: sighting.label,
    status: sighting.status,
    confidence: sighting.confidence,
    lastSeenTimestamp: Math.max(existing?.lastSeenTimestamp ?? 0, now),
    lastSeenScene: sighting.sceneLabel,
    lastLocations: [...new Set([...(existing?.lastLocations ?? []), sighting.sceneLabel])].slice(-10),
    lastImageBlob: sighting.imageBlob ?? existing?.lastImageBlob ?? null,
    signature: sighting.signature ?? existing?.signature,
    history,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await storage.putObject(obj);
  await storage.putSighting(sighting);

  return { objectId, isNewObject: !existing };
}

/** Apply a correction (rename/confirm) to a single object — never generalizes. */
export async function saveCorrection(c: Correction): Promise<void> {
  await storage.putCorrection(c);
  const obj = await storage.getObject(c.objectId);
  if (obj) {
    obj.name = c.correctedName;
    obj.updatedAt = c.timestamp;
    await storage.putObject(obj);
  }
}

export async function getCorrections(): Promise<Correction[]> {
  return storage.getCorrections();
}

export async function deleteAll(): Promise<void> {
  await storage.clear();
}

/** Permanently remove one object and its sightings. */
export async function deleteObject(objectId: string): Promise<void> {
  await storage.deleteObject(objectId);
}

/** Set an object's verification status only (no rename). */
export async function setObjectStatus(objectId: string, status: StoredObject["status"]): Promise<void> {
  const obj = await storage.getObject(objectId);
  if (!obj) return;
  obj.status = status;
  if (status === "VERIFIED") obj.confidence = Math.max(obj.confidence, 0.9);
  obj.updatedAt = Date.now();
  await storage.putObject(obj);
}

/** Update an existing object without creating a new sighting row. */
export async function updateObject(obj: StoredObject): Promise<void> {
  await storage.putObject(obj);
}

export function exportAll(): Promise<string> {
  return getAllObjects().then((objects) =>
    JSON.stringify({ exportedAt: Date.now(), objects: objects.map(({ history, ...o }) => ({ ...o, historyCount: history.length })) }, null, 2)
  );
}

export { newId };
