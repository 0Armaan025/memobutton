// Natural-language search over structured memories — pure, no DOM, no LLM.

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
}

const STOPWORDS = new Set([
  "a", "an", "the", "my", "me", "is", "are", "was", "were", "did", "do", "does",
  "where", "when", "what", "which", "find", "show", "tell", "look", "for", "at", "on",
  "in", "of", "to", "today", "last", "see", "seen", "was", "have", "has", "i", "?:", "?",
]);

const SYNONYMS: Record<string, string[]> = {
  keys: ["key", "keys"],
  wallet: ["purse", "wallet", "handbag"],
  phone: ["cell phone", "mobile phone", "smartphone"],
  backpack: ["bag", "handbag", "suitcase", "backpack"],
  headphones: ["headset", "headphones", "earphones"],
  laptop: ["computer", "notebook", "laptop"],
  glasses: ["eyewear", "glasses"],
  bottle: ["water bottle", "flask", "bottle", "cup"],
  shoes: ["shoe", "shoes", "sneaker", "footwear"],
  headphones2: ["headphones"],
};

function tokenize(text: string): string[] {
  const raw = text.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/);
  const tokens = raw.filter((t) => t && !STOPWORDS.has(t));
  // expand synonyms both ways
  const expanded = new Set<string>(tokens);
  for (const t of tokens) {
    for (const [key, values] of Object.entries(SYNONYMS)) {
      if (key === t || values.includes(t)) {
        expanded.add(key);
        values.forEach((v) => expanded.add(v));
      }
    }
  }
  return [...expanded];
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatFull(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function searchMemories(query: string, objects: SearchableObject[], now: number = Date.now()): SearchResult[] {
  const tokens = tokenize(query);
  if (!tokens.length) return [];

  const isWhere = /where|find|show|look/.test(query.toLowerCase());
  const isDidSee = /did|seen|saw|see/.test(query.toLowerCase());
  const isWhen = /when/.test(query.toLowerCase());

  const results: SearchResult[] = [];

  for (const o of objects) {
    const name = o.name.toLowerCase();
    const label = o.label.toLowerCase();
    const scene = (o.lastSeenScene || "").toLowerCase();
    const ocrAll = (o.history ?? []).map((h) => `${h.ocrText ?? ""} ${h.notes ?? ""}`).join(" ").toLowerCase();
    const toneWords = `${name} ${label} ${scene} ${ocrAll}`.split(/\s+/).filter((w) => w.length >= 2);

    const nameTokens = name.split(/\s+/);
    const labelTokens = label.split(/\s+/);
    const sceneTokens = scene.split(/\s+/);

    // exact name match
    if (name === tokens.join(" ") || nameTokens.every((t) => tokens.includes(t))) {
      results.push(buildResult(o, tokens, "EXACT_MATCH", isWhere, isDidSee, isWhen));
      continue;
    }

    // token overlap scoring
    let matched = 0;
    for (const t of tokens) {
      if (toneWords.some((x) => x === t || x.includes(t) || t.includes(x))) matched++;
    }
    if (matched === 0) continue;

    const score = matched / tokens.length;
    const tag = matched >= tokens.length ? "EXACT_MATCH" : matched >= tokens.length / 2 ? "TOKEN_MATCH" : "SCENE_MATCH";

    const r: SearchResult = buildResult(o, tokens, tag as any, isWhere, isDidSee, isWhen);
    r.score = score;
    results.push(r);
  }

  results.sort((a, b) => {
    const tagRank = { EXACT_MATCH: 3, TOKEN_MATCH: 2, SCENE_MATCH: 1, NOT_FOUND: 0 };
    const rankDiff = (tagRank[b.tag] ?? 0) - (tagRank[a.tag] ?? 0);
    if (rankDiff !== 0) return rankDiff;
    return b.score - a.score;
  });

  return results.slice(0, 5);
}

function buildResult(
  o: SearchableObject,
  _tokens: string[],
  tag: SearchResult["tag"],
  isWhere: boolean,
  isDidSee: boolean,
  isWhen: boolean
): SearchResult {
  const time = formatTime(o.lastSeenTimestamp);
  const scene = o.lastSeenScene || "somewhere";
  const full = formatFull(o.lastSeenTimestamp);

  let answer: string;
  if (isDidSee) {
    answer = `Yes — your ${o.name} was seen at ${time} in ${scene}.`;
  } else if (isWhen) {
    answer = `Your ${o.name} was last seen at ${time}.`;
  } else if (isWhere) {
    const recent = o.history?.[o.history.length - 1];
    const near = recent?.relationships?.[0]?.object;
    const suffix = near ? `, near ${near}` : "";
    answer = `Your ${o.name} was last seen on the ${scene.toLowerCase()} at ${time}${suffix}.`;
  } else {
    answer = `Your ${o.name} — last seen at ${time}, in ${scene}.`;
  }

  return {
    objectId: o.objectId,
    name: o.name,
    answer,
    scene: o.lastSeenScene,
    timestamp: o.lastSeenTimestamp,
    status: o.status,
    confidence: o.confidence,
    score: tag === "EXACT_MATCH" ? 1 : 0.6,
    tag,
  };
}

export function honestNotFoundAnswer(query: string): string {
  return `No reliable match found for "${query}". Try a simpler description, or check the memory list.`;
}
