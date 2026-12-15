// Insights over the local memory store — pure functions, no DOM, no storage access.
// Everything reported here is derived from stored sightings only; nothing is invented.

import type { StoredObject } from "./memory";

export interface DayBucket {
  date: string; // local YYYY-MM-DD
  label: string; // human label, e.g. "Sat, Dec 13"
  total: number;
  firstTs: number | null;
  lastTs: number | null;
  scenes: Array<{ scene: string; count: number }>;
}

export interface Hotspot {
  scene: string;
  count: number;
  share: number; // 0..1 of all counted sightings
}

export interface Habit {
  objectId: string;
  name: string;
  usualScene: string;
  usualShare: number; // 0..1 of that object's sightings
  moves: number; // scene changes observed in chronological order
}

export interface Digest {
  headline: string;
  bullets: string[];
}

interface FlatSighting {
  objectId: string;
  name: string;
  timestamp: number;
  sceneLabel: string;
}

/** Local-time day key for a timestamp. Falls back to `now` when ts is not finite. */
export function dayKey(ts: number, now: number = Date.now()): string {
  const d = new Date(Number.isFinite(ts) ? ts : now);
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Exact fraction n/total; 0 when there is nothing to divide by. */
export function share(n: number, total: number): number {
  if (!Number.isFinite(n) || !Number.isFinite(total) || total <= 0 || n <= 0) return 0;
  return n / total;
}

/** The scene with the highest count; alphabetical tie-break. null when empty. */
export function topScene(scenes: Array<{ scene: string; count: number }>): string | null {
  let best: { scene: string; count: number } | null = null;
  for (const s of scenes) {
    if (!best || s.count > best.count || (s.count === best.count && s.scene < best.scene)) best = s;
  }
  return best ? best.scene : null;
}

function historyOf(o: StoredObject): StoredObject["history"] {
  return Array.isArray(o.history) ? o.history : [];
}

function flatten(objects: StoredObject[]): FlatSighting[] {
  const out: FlatSighting[] = [];
  for (const o of objects) {
    for (const s of historyOf(o)) {
      out.push({
        objectId: o.objectId,
        name: s.name && s.name.length > 0 ? s.name : o.name,
        timestamp: s.timestamp,
        sceneLabel: s.sceneLabel,
      });
    }
  }
  return out;
}

function dayLabel(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

/** Sightings grouped into local calendar days — newest first, empty days skipped. */
export function groupByDay(objects: StoredObject[], now: number = Date.now()): DayBucket[] {
  const buckets = new Map<string, { total: number; firstTs: number; lastTs: number; scenes: Map<string, number> }>();
  for (const s of flatten(objects)) {
    const key = dayKey(s.timestamp, now);
    let b = buckets.get(key);
    if (!b) {
      b = { total: 0, firstTs: s.timestamp, lastTs: s.timestamp, scenes: new Map() };
      buckets.set(key, b);
    }
    b.total += 1;
    if (s.timestamp < b.firstTs) b.firstTs = s.timestamp;
    if (s.timestamp > b.lastTs) b.lastTs = s.timestamp;
    b.scenes.set(s.sceneLabel, (b.scenes.get(s.sceneLabel) ?? 0) + 1);
  }
  return [...buckets.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([date, b]) => ({
      date,
      label: dayLabel(date),
      total: b.total,
      firstTs: b.total > 0 ? b.firstTs : null,
      lastTs: b.total > 0 ? b.lastTs : null,
      scenes: [...b.scenes.entries()]
        .map(([scene, count]) => ({ scene, count }))
        .sort((x, y) => y.count - x.count || x.scene.localeCompare(y.scene)),
    }));
}

/** Scenes ranked by sighting count, with each scene's share of all sightings. */
export function locationHotspots(objects: StoredObject[], limit = 8): Hotspot[] {
  const sightings = flatten(objects);
  const counts = new Map<string, number>();
  for (const s of sightings) counts.set(s.sceneLabel, (counts.get(s.sceneLabel) ?? 0) + 1);
  const total = sightings.length;
  return [...counts.entries()]
    .map(([scene, count]) => ({ scene, count, share: share(count, total) }))
    .sort((a, b) => b.count - a.count || a.scene.localeCompare(b.scene))
    .slice(0, Math.max(0, limit));
}

/** Per-object scene habits — only objects seen in more than one scene are reported. */
export function habits(objects: StoredObject[]): Habit[] {
  const out: Habit[] = [];
  for (const o of objects) {
    const history = [...historyOf(o)].sort((a, b) => a.timestamp - b.timestamp);
    if (history.length === 0) continue;
    const counts = new Map<string, number>();
    for (const s of history) counts.set(s.sceneLabel, (counts.get(s.sceneLabel) ?? 0) + 1);
    if (counts.size < 2) continue; // never seen anywhere else — no habit to report

    let usualScene = "";
    let usualCount = 0;
    for (const [scene, count] of counts) {
      if (count > usualCount || (count === usualCount && (usualScene === "" || scene < usualScene))) {
        usualScene = scene;
        usualCount = count;
      }
    }

    let moves = 0;
    for (let i = 1; i < history.length; i++) {
      if (history[i].sceneLabel !== history[i - 1].sceneLabel) moves += 1;
    }

    out.push({
      objectId: o.objectId,
      name: o.name,
      usualScene,
      usualShare: share(usualCount, history.length),
      moves,
    });
  }
  return out.sort((a, b) => b.moves - a.moves || b.usualShare - a.usualShare || a.name.localeCompare(b.name));
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Honest summary of today's sightings. Never fills gaps with guesses. */
export function dailyDigest(objects: StoredObject[], now: number = Date.now()): Digest {
  const today = dayKey(now, now);
  const todays = flatten(objects).filter((s) => dayKey(s.timestamp, now) === today);

  if (todays.length === 0) {
    return {
      headline: "No sightings today.",
      bullets: [
        "Nothing was captured today — this digest only reports what the camera actually saw.",
        "No scene, object or habit is summarized until there is a sighting to summarize.",
      ],
    };
  }

  const sceneCounts = new Map<string, number>();
  const perObject = new Map<string, { name: string; count: number; lastTs: number }>();
  for (const s of todays) {
    sceneCounts.set(s.sceneLabel, (sceneCounts.get(s.sceneLabel) ?? 0) + 1);
    const cur = perObject.get(s.objectId);
    if (cur) {
      cur.count += 1;
      cur.lastTs = Math.max(cur.lastTs, s.timestamp);
    } else {
      perObject.set(s.objectId, { name: s.name, count: 1, lastTs: s.timestamp });
    }
  }

  const scenes = [...sceneCounts.entries()]
    .map(([scene, count]) => ({ scene, count }))
    .sort((a, b) => b.count - a.count || a.scene.localeCompare(b.scene));
  const bestScene = topScene(scenes);

  let topName = "";
  let topCount = 0;
  for (const v of perObject.values()) {
    if (v.count > topCount || (v.count === topCount && topName !== "" && v.name < topName)) {
      topName = v.name;
      topCount = v.count;
    }
  }

  const newToday = objects.filter((o) => o.createdAt !== undefined && o.createdAt !== null && dayKey(o.createdAt, now) === today);
  const newNames = newToday.map((o) => o.name).slice(0, 5);

  const bullets: string[] = [];
  if (bestScene) {
    bullets.push(`Most-seen scene today: ${bestScene} (${plural(sceneCounts.get(bestScene) ?? 0, "sighting")}).`);
  }
  if (topName) {
    bullets.push(`Top object today: ${topName} (${plural(topCount, "sighting")}).`);
  }
  bullets.push(
    newToday.length === 0
      ? "No new objects were discovered today."
      : `New objects discovered today: ${newToday.length} (${newNames.join(", ")}${newToday.length > newNames.length ? ", …" : ""}).`
  );
  const first = Math.min(...todays.map((s) => s.timestamp));
  const last = Math.max(...todays.map((s) => s.timestamp));
  bullets.push(`First sighting at ${timeLabel(first)}, latest at ${timeLabel(last)}.`);

  return {
    headline: `${plural(todays.length, "sighting")} today across ${plural(sceneCounts.size, "scene")}.`,
    bullets,
  };
}

function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Flat CSV export — one row per stored object, most recently seen first. */
export function exportCsv(objects: StoredObject[]): string {
  const header = ["objectId", "name", "label", "status", "confidence", "lastScene", "lastSeenISO", "sightingsCount"];
  const rows = [...objects]
    .sort((a, b) => b.lastSeenTimestamp - a.lastSeenTimestamp)
    .map((o) =>
      [
        o.objectId,
        o.name,
        o.label,
        o.status,
        o.confidence.toFixed(2),
        o.lastSeenScene,
        new Date(o.lastSeenTimestamp).toISOString(),
        historyOf(o).length,
      ]
        .map(csvCell)
        .join(",")
    );
  return [header.join(","), ...rows].join("\n");
}

/** JSON export — blobs stripped, counts kept. */
export function exportJson(objects: StoredObject[]): string {
  const cleaned = [...objects]
    .sort((a, b) => b.lastSeenTimestamp - a.lastSeenTimestamp)
    .map((o) => {
      const history = historyOf(o);
      return {
        objectId: o.objectId,
        name: o.name,
        label: o.label,
        status: o.status,
        confidence: o.confidence,
        lastSeenTimestamp: o.lastSeenTimestamp,
        lastSeenISO: new Date(o.lastSeenTimestamp).toISOString(),
        lastSeenScene: o.lastSeenScene,
        lastLocations: [...o.lastLocations],
        sightingsCount: history.length,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        signature: o.signature ?? null,
        history: history.map((s) => ({
          id: s.id,
          objectId: s.objectId,
          name: s.name,
          label: s.label,
          status: s.status,
          confidence: s.confidence,
          timestamp: s.timestamp,
          iso: new Date(s.timestamp).toISOString(),
          sceneLabel: s.sceneLabel,
          heuristic: s.heuristic,
          relationships: s.relationships.map((r) => ({ ...r })),
          ...(s.ocrText !== undefined ? { ocrText: s.ocrText } : {}),
          ...(s.notes !== undefined ? { notes: s.notes } : {}),
        })),
      };
    });
  return JSON.stringify(
    {
      exportedAt: Date.now(),
      objectCount: cleaned.length,
      sightingCount: cleaned.reduce((n, o) => n + o.sightingsCount, 0),
      objects: cleaned,
    },
    null,
    2
  );
}