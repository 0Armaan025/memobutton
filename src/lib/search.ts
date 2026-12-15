// Natural-language search over structured memories — pure, no DOM, no LLM.
//
// A small ranked retrieval engine (no external dependencies):
//   1. query parsing  — stopwords, time filters ("today", "before 5pm"),
//                       colour/attribute filters ("blue"), sort hints ("first seen")
//   2. scoring        — TF-IDF over name/label/scene/OCR/notes/relation tokens
//                       (idf computed over the candidate set), full-name ×2.0,
//                       prefix ×1.5, Levenshtein-1 fuzzy ×1.2, relation field ×0.8,
//                       recency decay over 7 days, verified status ×1.15
//   3. explanation    — every result carries human-readable `matched` reasons
//   4. ranking        — tag, then score, then recency; at most 8 results
//   5. suggestions    — "did you mean" via edit distance over known names/labels

export interface SearchableObject {
  objectId: string;
  name: string;
  label: string;
  status: "VERIFIED" | "NEEDS VERIFICATION" | "UNIDENTIFIED";
  confidence: number;
  lastSeenTimestamp: number;
  lastSeenScene: string;
  lastLocations: string[];
  history: Array<{ timestamp: number; sceneLabel: string; ocrText?: string; notes?: string; relationships: Array<{ subject: string; predicate: string; object: string; confidence: number }> }>;
}

export interface SearchResult {
  objectId: string;
  name: string;
  answer: string;
  scene: string;
  timestamp: number;
  status: string;
  confidence: number;
  score: number;
  tag: "EXACT_MATCH" | "TOKEN_MATCH" | "SCENE_MATCH" | "NOT_FOUND";
  /** Why this object matched, in human-readable form: "name 'bottle'". */
  matched?: string[];
}

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  // articles / pronouns / determiners
  "a", "an", "the", "my", "me", "i", "it", "its", "this", "that", "these", "those",
  "there", "here", "you", "your", "yours", "any", "some", "such",
  // verbs / auxiliaries
  "is", "are", "was", "were", "be", "been", "being", "am", "do", "does", "did", "done",
  "has", "have", "had", "will", "would", "shall", "should", "can", "could",
  // question words + search verbs
  "where", "when", "what", "which", "who", "how", "find", "show", "tell", "look", "looking",
  "see", "seen", "saw", "go", "went", "gone",
  // prepositions / conjunctions / fillers
  "for", "at", "on", "in", "of", "to", "as", "by", "with", "from", "up", "down", "out",
  "off", "over", "under", "into", "about", "again", "then", "than", "now", "just", "only",
  "also", "and", "or", "but", "if", "so", "while", "during",
  // memory-chat filler
  "please", "hey", "hello", "hi", "ok", "okay", "thanks", "thank", "sorry",
  // time words (the time parser consumes them from the raw query first)
  "today", "yesterday", "tomorrow", "morning", "afternoon", "evening", "night", "tonight",
  "week", "month", "year", "since", "before", "after", "recent", "recently", "lately",
  // sort-hint words (consumed by the sort parser first)
  "first", "last", "latest", "earliest",
  // placement verbs whose object is the thing being searched for
  "keep", "kept", "put", "left", "leave", "usually", "always", "never", "sometimes",
]);

// Single-word synonym groups. A query token matches a document token when either
// side appears in the same group ("keys" ↔ "key", "wallet" ↔ "purse").
const SYNONYM_GROUPS: string[][] = [
  ["key", "keys"],
  ["wallet", "purse", "handbag"],
  ["phone", "cell", "mobile", "smartphone"],
  ["backpack", "bag", "rucksack", "suitcase"],
  ["headphones", "headset", "earphones", "earbuds"],
  ["laptop", "computer", "notebook"],
  ["glasses", "eyewear", "spectacles"],
  ["bottle", "flask", "canteen"],
  ["shoe", "shoes", "sneaker", "sneakers", "footwear"],
  ["umbrella", "brolly", "parasol"],
  ["book", "novel", "textbook"],
  ["charger", "cable", "adapter"],
  ["remote", "control"],
  ["watch", "wristwatch"],
  ["tv", "television"],
  ["keyring", "keychain"],
];

const SYNONYMS = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  for (const word of group) {
    const others = group.filter((w) => w !== word);
    SYNONYMS.set(word, [...new Set([...(SYNONYMS.get(word) ?? []), ...others])]);
  }
}

function variantsOf(token: string): string[] {
  return [token, ...(SYNONYMS.get(token) ?? [])];
}

// Colour words hard-filter candidates: an object must carry the colour in its
// name/label, or the colour must appear in its OCR/notes text.
const COLOUR_WORDS = new Set([
  "blue", "red", "black", "white", "green", "brown", "yellow", "pink",
  "grey", "gray", "orange", "purple", "silver", "golden", "gold", "beige",
]);

// Size/material words are kept as ordinary content tokens (they still score),
// but they never hard-filter a candidate out.
const MATERIAL_WORDS = new Set([
  "small", "large", "big", "tiny", "huge", "giant", "mini", "medium",
  "plastic", "metal", "leather", "wooden",
]);

const ATTRIBUTE_WORDS = new Set<string>([...COLOUR_WORDS, ...MATERIAL_WORDS]);

// ---------------------------------------------------------------------------
// Local-date helpers (DST-safe: calendar arithmetic, not raw ms math)
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function addDays(ts: number, n: number): number {
  const d = new Date(ts);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function minutesOfDay(ts: number): number {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
}

function startOfWeek(ts: number): number {
  // Weeks run Monday → Sunday.
  const mondayIndex = (new Date(ts).getDay() + 6) % 7;
  return addDays(startOfDay(ts), -mondayIndex);
}

// ---------------------------------------------------------------------------
// Time filters and sort hints
// ---------------------------------------------------------------------------

interface TimePredicate {
  label: string;
  match: (ts: number, now: number) => boolean;
}

function parseClock(m: RegExpExecArray): number {
  let hour = parseInt(m[1], 10);
  const minute = m[2] ? parseInt(m[2], 10) : 0;
  const meridiem = m[3]?.toLowerCase();
  if (meridiem === "pm" && hour < 12) hour += 12;
  else if (meridiem === "am" && hour === 12) hour = 0;
  else if (!meridiem && hour <= 7) hour += 12; // "before 5" almost always means 5pm
  return hour * 60 + minute;
}

const TIME_RULES: Array<{ re: RegExp; build: (m: RegExpExecArray) => TimePredicate }> = [
  { re: /\bthis morning\b/i, build: () => ({ label: "this morning", match: (ts, now) => dayKey(ts) === dayKey(now) && minutesOfDay(ts) < 12 * 60 }) },
  { re: /\bthis afternoon\b/i, build: () => ({ label: "this afternoon", match: (ts, now) => dayKey(ts) === dayKey(now) && minutesOfDay(ts) >= 12 * 60 && minutesOfDay(ts) < 18 * 60 }) },
  { re: /\b(?:this evening|tonight)\b/i, build: () => ({ label: "this evening", match: (ts, now) => dayKey(ts) === dayKey(now) && minutesOfDay(ts) >= 18 * 60 }) },
  { re: /\bsince yesterday\b/i, build: () => ({ label: "since yesterday", match: (ts, now) => ts >= startOfDay(addDays(now, -1)) }) },
  { re: /\btoday\b/i, build: () => ({ label: "today", match: (ts, now) => dayKey(ts) === dayKey(now) }) },
  { re: /\byesterday\b/i, build: () => ({ label: "yesterday", match: (ts, now) => dayKey(ts) === dayKey(addDays(now, -1)) }) },
  { re: /\bthis week\b/i, build: () => ({ label: "this week", match: (ts, now) => ts >= startOfWeek(now) }) },
  { re: /\blast week\b/i, build: () => ({ label: "last week", match: (ts, now) => { const s = startOfWeek(now); return ts >= addDays(s, -7) && ts < s; } }) },
  { re: /\bthis month\b/i, build: () => ({ label: "this month", match: (ts, now) => { const a = new Date(ts); const b = new Date(now); return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth(); } }) },
  { re: /\b(?:recently|lately)\b/i, build: () => ({ label: "recently", match: (ts, now) => ts >= now - 3 * DAY_MS }) },
  {
    re: /\bbefore\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
    build: (m) => {
      const limit = parseClock(m);
      return { label: m[0].trim(), match: (ts, now) => dayKey(ts) === dayKey(now) && minutesOfDay(ts) < limit };
    },
  },
  {
    re: /\bafter\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
    build: (m) => {
      const limit = parseClock(m);
      return { label: m[0].trim(), match: (ts, now) => dayKey(ts) === dayKey(now) && minutesOfDay(ts) >= limit };
    },
  },
];

const FIRST_SEEN_RE = /\bfirst\s+(?:seen|sighted|spotted|appeared|noticed|found)\b/i;
const LAST_SEEN_RE = /\b(?:last|latest)\s+(?:seen|sighted|spotted|appeared|noticed)\b|\bmost\s+recent\b/i;

// ---------------------------------------------------------------------------
// Query parsing
// ---------------------------------------------------------------------------

interface ParsedQuery {
  raw: string;
  content: string[];
  colour: string | null;
  attributes: string[];
  time: TimePredicate[];
  sortFirst: boolean;
  sortLast: boolean;
}

function splitWords(text: string): string[] {
  return (text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

function tokenize(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const word of splitWords(text)) {
    if (STOPWORDS.has(word) || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
  }
  return out;
}

function parseTimeFilters(q: string): { filters: TimePredicate[]; rest: string } {
  const filters: TimePredicate[] = [];
  let rest = q;
  for (const rule of TIME_RULES) {
    const m = rule.re.exec(rest);
    if (!m) continue;
    filters.push(rule.build(m));
    rest = rest.slice(0, m.index) + " " + rest.slice(m.index + m[0].length);
  }
  return { filters, rest };
}

function cut(re: RegExp, q: string): { matched: boolean; rest: string } {
  const m = re.exec(q);
  if (!m) return { matched: false, rest: q };
  return { matched: true, rest: q.slice(0, m.index) + " " + q.slice(m.index + m[0].length) };
}

function parseQuery(query: string): ParsedQuery {
  let q = ` ${(query ?? "").toLowerCase()} `;
  const parsedTime = parseTimeFilters(q);
  q = parsedTime.rest;
  const first = cut(FIRST_SEEN_RE, q);
  q = first.rest;
  const last = cut(LAST_SEEN_RE, q);
  q = last.rest;

  const content = tokenize(q);
  const attributes = content.filter((t) => ATTRIBUTE_WORDS.has(t));
  const colour = content.find((t) => COLOUR_WORDS.has(t)) ?? null;
  return { raw: query ?? "", content, colour, attributes, time: parsedTime.filters, sortFirst: first.matched, sortLast: last.matched };
}

// ---------------------------------------------------------------------------
// Candidate index + TF-IDF
// ---------------------------------------------------------------------------

const FIELD_WEIGHTS = { name: 1.0, label: 0.7, scene: 0.5, text: 0.6, relation: 0.8 } as const;
type FieldKind = keyof typeof FIELD_WEIGHTS;

interface DocField {
  kind: FieldKind;
  weight: number;
  tf: Map<string, number>;
  len: number;
  unique: string[];
}

interface DocIndex {
  object: SearchableObject;
  nameSet: Set<string>;
  labelSet: Set<string>;
  fields: DocField[];
  colourTextWords: Set<string>;
  sceneLabels: string[];
  textEntries: Array<{ words: string[] }>;
  relations: Array<{ words: string[]; label: string }>;
  sightings: number[];
  firstSeen: number;
  lastSeen: number;
}

function buildField(kind: FieldKind, words: string[]): DocField {
  const tf = new Map<string, number>();
  for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
  return { kind, weight: FIELD_WEIGHTS[kind], tf, len: Math.max(1, words.length), unique: [...tf.keys()] };
}

function buildDocIndex(o: SearchableObject): DocIndex {
  const history = o.history ?? [];

  const nameWords = splitWords(o.name);
  const labelWords = splitWords(o.label);

  const sceneLabels: string[] = [];
  const pushScene = (scene: string) => {
    const text = (scene ?? "").trim();
    if (text && !sceneLabels.some((s) => s.toLowerCase() === text.toLowerCase())) sceneLabels.push(text);
  };
  pushScene(o.lastSeenScene);
  const sceneWords: string[] = [...splitWords(o.lastSeenScene)];
  for (const h of history) {
    pushScene(h.sceneLabel);
    sceneWords.push(...splitWords(h.sceneLabel));
  }

  const textEntries: Array<{ words: string[] }> = [];
  const textWords: string[] = [];
  for (const h of history) {
    const raw = `${h.ocrText ?? ""} ${h.notes ?? ""}`.trim();
    if (!raw) continue;
    const words = splitWords(raw);
    textEntries.push({ words });
    textWords.push(...words);
  }

  const relations = history.flatMap((h) =>
    (h.relationships ?? []).map((r) => ({
      words: splitWords(`${r.subject} ${r.predicate} ${r.object}`),
      label: `${r.subject} ${r.predicate} ${r.object}`,
    })),
  );
  const relationWords = relations.flatMap((r) => r.words);

  const sightings = [o.lastSeenTimestamp, ...history.map((h) => h.timestamp)].filter((t) => Number.isFinite(t));

  return {
    object: o,
    nameSet: new Set(nameWords),
    labelSet: new Set(labelWords),
    fields: [
      buildField("name", nameWords),
      buildField("label", labelWords),
      buildField("scene", sceneWords),
      buildField("text", textWords),
      buildField("relation", relationWords),
    ],
    colourTextWords: new Set(textWords),
    sceneLabels,
    textEntries,
    relations,
    sightings,
    firstSeen: sightings.length ? Math.min(...sightings) : o.lastSeenTimestamp,
    lastSeen: sightings.length ? Math.max(...sightings) : o.lastSeenTimestamp,
  };
}

function buildIdf(docs: DocIndex[]): (term: string) => number {
  const df = new Map<string, number>();
  for (const doc of docs) {
    const terms = new Set<string>();
    for (const field of doc.fields) for (const term of field.tf.keys()) terms.add(term);
    for (const term of terms) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const n = docs.length;
  return (term: string) => Math.log((n + 1) / ((df.get(term) ?? 0) + 1)) + 1;
}

// ---------------------------------------------------------------------------
// Edit distance
// ---------------------------------------------------------------------------

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1);
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// ---------------------------------------------------------------------------
// Per-token matching: exact, then prefix (×1.5), then Levenshtein-1 fuzzy (×1.2)
// ---------------------------------------------------------------------------

interface TokenMatch {
  contribution: number;
  exactNameLike: boolean;
  nameLikeHit: boolean;
  anyHit: boolean;
  nameLikeReasons: string[];
}

function matchToken(token: string, doc: DocIndex, idf: (term: string) => number): TokenMatch {
  const variants = variantsOf(token);

  // Pass 1 — exact term hits.
  let best = 0;
  let anyHit = false;
  let exactNameLike = false;
  let nameReason: string | null = null;
  for (const v of variants) {
    for (const field of doc.fields) {
      const count = field.tf.get(v) ?? 0;
      if (count <= 0) continue;
      anyHit = true;
      const contribution = (field.weight * count * idf(v)) / field.len;
      if (contribution > best) best = contribution;
      if (field.kind === "name" || field.kind === "label") {
        exactNameLike = true;
        if (!nameReason) nameReason = `${field.kind} '${v}'`;
      }
    }
  }
  if (best > 0) {
    return { contribution: best, exactNameLike, nameLikeHit: exactNameLike, anyHit, nameLikeReasons: nameReason ? [nameReason] : [] };
  }

  // Passes 2 and 3 — prefix, then fuzzy.
  const passes: Array<{ multiplier: number; prefix: boolean }> = [
    { multiplier: 1.5, prefix: true },
    { multiplier: 1.2, prefix: false },
  ];
  for (const pass of passes) {
    let passBest = 0;
    let passReason: string | null = null;
    let passNameLike = false;
    for (const v of variants) {
      if (pass.prefix ? v.length < 3 : v.length < 4) continue;
      for (const field of doc.fields) {
        const isNameLike = field.kind === "name" || field.kind === "label";
        for (const term of field.unique) {
          if (term === v) continue;
          if (pass.prefix) {
            if (term.length <= v.length || !term.startsWith(v)) continue;
          } else {
            if (term.length < 4 || Math.abs(term.length - v.length) > 1 || levenshtein(v, term) > 1) continue;
          }
          anyHit = true;
          if (isNameLike) passNameLike = true;
          const contribution = (field.weight * (field.tf.get(term) ?? 0) * idf(term) * pass.multiplier) / field.len;
          if (contribution > passBest) passBest = contribution;
          const reason = `${field.kind} '${v}'${pass.prefix ? " ~ " : " ≈ "}'${term}'`;
          if (isNameLike && !passReason) passReason = reason;
        }
      }
    }
    if (passBest > 0) {
      return { contribution: passBest, exactNameLike: false, nameLikeHit: passNameLike, anyHit, nameLikeReasons: passReason ? [passReason] : [] };
    }
  }

  return { contribution: 0, exactNameLike: false, nameLikeHit: false, anyHit, nameLikeReasons: [] };
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

function mentionsColour(colour: string, doc: DocIndex): boolean {
  return doc.nameSet.has(colour) || doc.labelSet.has(colour) || doc.colourTextWords.has(colour);
}

function scoreDoc(pq: ParsedQuery, doc: DocIndex, idf: (term: string) => number, now: number): { score: number; tag: SearchResult["tag"] } {
  let score = 0;
  let exactNameLike = 0;
  let nameLike = 0;
  let anyHit = false;

  for (const token of pq.content) {
    const m = matchToken(token, doc, idf);
    score += m.contribution;
    if (m.exactNameLike) exactNameLike++;
    if (m.nameLikeHit) nameLike++;
    if (m.anyHit) anyHit = true;
  }
  if (!anyHit || score <= 0) return { score: 0, tag: "NOT_FOUND" };

  const contentSet = new Set(pq.content);
  const isFullName = contentSet.size === doc.nameSet.size && doc.nameSet.size > 0 && [...contentSet].every((t) => doc.nameSet.has(t));
  if (isFullName) score *= 2;

  const ageDays = Math.max(0, (now - doc.lastSeen) / DAY_MS);
  score *= 1 + 0.4 * Math.exp(-ageDays / 7);

  if (doc.object.status === "VERIFIED") score *= 1.15;

  let tag: SearchResult["tag"];
  if (exactNameLike === pq.content.length) tag = "EXACT_MATCH";
  else if (nameLike > 0) tag = "TOKEN_MATCH";
  else tag = "SCENE_MATCH";
  return { score, tag };
}

// ---------------------------------------------------------------------------
// Explanations
// ---------------------------------------------------------------------------

function containsSubsequence(words: string[], run: string[]): boolean {
  outer: for (let i = 0; i + run.length <= words.length; i++) {
    for (let j = 0; j < run.length; j++) {
      if (words[i + j] !== run[j]) continue outer;
    }
    return true;
  }
  return false;
}

function longestRun(content: string[], words: string[]): string[] {
  let best: string[] = [];
  for (let i = 0; i < content.length; i++) {
    for (let len = content.length - i; len > best.length; len--) {
      const run = content.slice(i, i + len);
      if (containsSubsequence(words, run)) {
        best = run;
        break;
      }
    }
  }
  return best;
}

function explainDoc(pq: ParsedQuery, doc: DocIndex, idf: (term: string) => number): string[] {
  const reasons: string[] = [];
  const add = (reason: string) => {
    if (reason && !reasons.includes(reason)) reasons.push(reason);
  };

  if (pq.colour && mentionsColour(pq.colour, doc)) add(`colour '${pq.colour}'`);

  for (const token of pq.content) {
    for (const reason of matchToken(token, doc, idf).nameLikeReasons) add(reason);
  }

  const variantSet = new Set<string>();
  for (const token of pq.content) for (const v of variantsOf(token)) variantSet.add(v);

  for (const label of doc.sceneLabels) {
    if (splitWords(label).some((w) => variantSet.has(w))) add(`scene '${label}'`);
  }

  // OCR/notes: the longest contiguous query phrase first, leftover tokens after.
  const phraseTokens = new Set<string>();
  for (const entry of doc.textEntries) {
    const run = longestRun(pq.content, entry.words);
    if (!run.length) continue;
    add(`text '${run.join(" ")}'`);
    for (const token of run) phraseTokens.add(token);
  }
  for (const token of pq.content) {
    if (phraseTokens.has(token)) continue;
    if (variantsOf(token).some((v) => doc.colourTextWords.has(v))) add(`text '${token}'`);
  }

  for (const relation of doc.relations) {
    if (relation.words.some((w) => variantSet.has(w))) add(`relation '${relation.label}'`);
  }

  return reasons;
}

/** Human-readable reasons a query matches an object: "name 'bottle'", "colour 'blue'", ... */
export function explainResult(query: string, object: SearchableObject): string[] {
  const pq = parseQuery(query);
  if (pq.content.length === 0) return [];
  const doc = buildDocIndex(object);
  return explainDoc(pq, doc, buildIdf([doc]));
}

// ---------------------------------------------------------------------------
// Answer text
// ---------------------------------------------------------------------------

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

interface ChosenSighting {
  timestamp: number;
  sceneLabel: string;
  near?: string;
}

// When a time filter is present, answer from the newest sighting that satisfies
// it; otherwise answer from the object's last-seen sighting (old behaviour).
function chooseSighting(pq: ParsedQuery, doc: DocIndex, now: number): ChosenSighting {
  const history = doc.object.history ?? [];
  const lastHistory = history[history.length - 1];
  const fallback: ChosenSighting = {
    timestamp: doc.object.lastSeenTimestamp,
    sceneLabel: doc.object.lastSeenScene,
    near: lastHistory?.relationships?.[0]?.object,
  };
  if (pq.time.length === 0) return fallback;

  const inWindow = history
    .filter((h) => pq.time.every((p) => p.match(h.timestamp, now)))
    .sort((a, b) => b.timestamp - a.timestamp)[0];
  if (inWindow) {
    return { timestamp: inWindow.timestamp, sceneLabel: inWindow.sceneLabel, near: inWindow.relationships?.[0]?.object };
  }
  return fallback;
}

function buildAnswer(o: SearchableObject, chosen: ChosenSighting, isWhere: boolean, isDidSee: boolean, isWhen: boolean): string {
  const time = formatTime(chosen.timestamp);
  const scene = chosen.sceneLabel || o.lastSeenScene || "somewhere";
  if (isDidSee) {
    return `Yes — your ${o.name} was seen at ${time} in ${scene}.`;
  }
  if (isWhen) {
    return `Your ${o.name} was last seen at ${time}.`;
  }
  if (isWhere) {
    const suffix = chosen.near ? `, near ${chosen.near}` : "";
    return `Your ${o.name} was last seen on the ${scene.toLowerCase()} at ${time}${suffix}.`;
  }
  return `Your ${o.name} — last seen at ${time}, in ${scene}.`;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const TAG_RANK: Record<SearchResult["tag"], number> = { EXACT_MATCH: 3, TOKEN_MATCH: 2, SCENE_MATCH: 1, NOT_FOUND: 0 };
const MAX_RESULTS = 8;

export function searchMemories(query: string, objects: SearchableObject[], now: number = Date.now()): SearchResult[] {
  const pq = parseQuery(query);
  if (pq.content.length === 0) return [];

  const docs = (objects ?? []).map(buildDocIndex);
  const candidates = docs.filter((doc) => {
    if (pq.colour && !mentionsColour(pq.colour, doc)) return false;
    if (pq.time.length > 0 && !doc.sightings.some((ts) => pq.time.every((p) => p.match(ts, now)))) return false;
    return true;
  });
  if (candidates.length === 0) return [];

  const idf = buildIdf(candidates);
  const isWhere = /\b(?:where|find|show|look|locate|spot)\b/i.test(query);
  const isDidSee = /\b(?:did|seen|saw|see|spotted|noticed)\b/i.test(query);
  const isWhen = /\bwhen\b/i.test(query);

  const ranked: Array<{ result: SearchResult; firstSeen: number; lastSeen: number }> = [];
  for (const doc of candidates) {
    const { score, tag } = scoreDoc(pq, doc, idf, now);
    if (score <= 0) continue;
    const chosen = chooseSighting(pq, doc, now);
    ranked.push({
      result: {
        objectId: doc.object.objectId,
        name: doc.object.name,
        answer: buildAnswer(doc.object, chosen, isWhere, isDidSee, isWhen),
        scene: doc.object.lastSeenScene,
        timestamp: doc.object.lastSeenTimestamp,
        status: doc.object.status,
        confidence: doc.object.confidence,
        score,
        tag,
        matched: explainDoc(pq, doc, idf),
      },
      firstSeen: doc.firstSeen,
      lastSeen: doc.lastSeen,
    });
  }

  ranked.sort((a, b) => {
    const byTag = (TAG_RANK[b.result.tag] ?? 0) - (TAG_RANK[a.result.tag] ?? 0);
    if (byTag !== 0) return byTag;
    if (pq.sortFirst && a.firstSeen !== b.firstSeen) return a.firstSeen - b.firstSeen;
    if (pq.sortLast && a.lastSeen !== b.lastSeen) return b.lastSeen - a.lastSeen;
    if (b.result.score !== a.result.score) return b.result.score - a.result.score;
    return b.lastSeen - a.lastSeen;
  });

  return ranked.slice(0, MAX_RESULTS).map((r) => r.result);
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

/** Up to `limit` "did you mean" alternatives from known names/labels, closest edit distance first. */
export function suggest(query: string, objects: SearchableObject[], limit = 3): string[] {
  const pq = parseQuery(query);
  if (pq.content.length === 0) return [];
  const minLen = Math.min(...pq.content.map((t) => t.length));
  if (minLen <= 0) return [];

  const seen = new Set<string>();
  const pool: Array<{ name: string; words: string[]; kind: number }> = [];
  const addCandidate = (raw: string | undefined, kind: number) => {
    const name = (raw ?? "").trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    pool.push({ name, words: splitWords(name), kind });
  };
  for (const o of objects) addCandidate(o.name, 0); // names before labels
  for (const o of objects) addCandidate(o.label, 1);

  const scored: Array<{ name: string; dist: number; kind: number; length: number }> = [];
  for (const candidate of pool) {
    let bestDist = Infinity;
    for (const token of pq.content) {
      for (const word of candidate.words) bestDist = Math.min(bestDist, levenshtein(token, word));
    }
    if (bestDist !== Infinity && bestDist <= 2 && bestDist < minLen) {
      scored.push({ name: candidate.name, dist: bestDist, kind: candidate.kind, length: candidate.name.length });
    }
  }
  scored.sort((a, b) => a.dist - b.dist || a.kind - b.kind || a.length - b.length || a.name.localeCompare(b.name));
  return scored.slice(0, Math.max(0, limit)).map((s) => s.name);
}

/** Honest "no match" answer; mentions the best suggestion when one exists. */
export function honestNotFoundAnswer(query: string, objects: SearchableObject[] = []): string {
  const suggestions = suggest(query, objects);
  const base = `No reliable match found for "${query}".`;
  if (suggestions.length > 0) {
    return `${base} Did you mean "${suggestions[0]}"? Try a simpler description, or check the memory list.`;
  }
  return `${base} Try a simpler description, or check the memory list.`;
}

// ---------------------------------------------------------------------------
// Location frequency ("where do I usually keep X")
// ---------------------------------------------------------------------------

/** Sighting counts per object per scene, most frequent first. */
export function frequentLocations(objects: SearchableObject[]): Array<{ objectId: string; scene: string; count: number }> {
  const index = new Map<string, { objectId: string; scene: string; count: number }>();
  const order: Array<{ objectId: string; scene: string; count: number }> = [];
  for (const o of objects ?? []) {
    for (const h of o.history ?? []) {
      const scene = (h.sceneLabel ?? "").trim();
      if (!scene) continue;
      const key = `${o.objectId}\u0000${scene.toLowerCase()}`;
      const existing = index.get(key);
      if (existing) {
        existing.count += 1;
        continue;
      }
      const entry = { objectId: o.objectId, scene, count: 1 };
      index.set(key, entry);
      order.push(entry);
    }
  }
  return order.sort((a, b) => b.count - a.count || a.scene.localeCompare(b.scene));
}