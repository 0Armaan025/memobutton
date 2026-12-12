// Cloud-assisted scene understanding via NVIDIA's free API (Nemotron VL 120B).
// OPTIONAL and opt-in: the user enters their own NVIDIA key in Settings, stored
// on-device. Default off — local COCO-SSD remains the fallback. Frames uploaded
// only when the user explicitly enables this.

export interface NemotronObject {
  label: string;
  confidence: number;
}

export interface NemotronRelationship {
  subject: string;
  predicate: string;
  object: string;
  confidence: number;
}

export interface NemotronSceneAnalysis {
  objects: NemotronObject[];
  scene: { label: string; confidence: number; heuristic: boolean; details: string[] };
  relationships: NemotronRelationship[];
  description: string;
}

export type NemotronStatus = "off" | "loading" | "ready" | "error";

export interface NemotronResponse {
  status: NemotronStatus;
  data?: NemotronSceneAnalysis;
  error?: string;
}

const API_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";

const PROMPT = `You are a visual memory assistant for a wearable-camera app. Analyze the image and return ONLY a single valid JSON object (no prose, no markdown fences) with exactly this shape:
{
  "objects": [{"label": "...", "confidence": 0.0-1.0}],
  "scene": {"label": "Dining area|Study area|Bedroom|Living room|Shelf / clutter area|Home (indoor)|Empty scene", "confidence": 0.0-1.0, "details": ["short evidence statements"]},
  "relationships": [{"subject": "...", "predicate": "ON|INSIDE|BESIDE|ABOVE|BELOW|AROUND|NEAR", "object": "...", "confidence": 0.0-1.0}],
  "description": "one short sentence"
}
Rules:
- List every distinguishable object you can see with a rough confidence.
- Do NOT invent objects — if unsure, label it "unidentified object".
- The scene label must be one of the allowed values; pick the best match.
- Relationships must be geometric facts you can see (bottle ON table, keys INSIDE drawer).
- Confidence 0-1. Be honest: do not give 0.95 to guesses.`;

interface RawJsonObject {
  objects?: Array<{ label?: string; confidence?: number }>;
  scene?: { label?: string; confidence?: number; details?: string[] };
  relationships?: Array<{ subject?: string; predicate?: string; object?: string; confidence?: number }>;
  description?: string;
}

/** Strip markdown fences, parse JSON, validate shape, return normalized or null. */
export function parseNemotronJson(text: string): NemotronSceneAnalysis | null {
  if (!text) return null;
  let raw = text.trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  if (fence) raw = fence[1].trim();

  // extract the outermost JSON object
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < 0 || end <= start) return null;
  raw = raw.slice(start, end + 1);

  let parsed: RawJsonObject;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  const objects = Array.isArray(parsed.objects)
    ? parsed.objects
        .filter((o) => o && typeof o.label === "string" && o.label.trim().length > 0)
        .map((o) => ({
          label: o.label!.trim().toLowerCase(),
          confidence: Math.max(0, Math.min(1, typeof o.confidence === "number" ? o.confidence : 0.6)),
        }))
        .slice(0, 24)
    : [];

  const scene = parsed.scene;
  const sceneLabel = !scene ? "" : String(scene.label ?? "").trim();
  const allowed = ["Dining area", "Study area", "Bedroom", "Living room", "Shelf / clutter area", "Home (indoor)", "Empty scene"];
  const normScene = allowed.find((a) => a.toLowerCase() === sceneLabel.toLowerCase()) ?? (objects.length ? "Home (indoor)" : "Empty scene");

  const sceneConfidence = scene && typeof scene.confidence === "number" ? Math.max(0, Math.min(1, scene.confidence)) : objects.length ? 0.5 : 0;

  const details = Array.isArray(scene?.details) ? scene!.details.filter((d) => typeof d === "string").slice(0, 6) : objects.length ? [`${objects.length} object${objects.length > 1 ? "s" : ""} detected`] : [];

  const relationships = Array.isArray(parsed.relationships)
    ? parsed.relationships
        .filter((r) => r && typeof r.subject === "string" && typeof r.object === "string")
        .map((r) => ({
          subject: r.subject!.trim().toLowerCase(),
          predicate: String(r.predicate ?? "NEAR").trim().toUpperCase(),
          object: r.object!.trim().toLowerCase(),
          confidence: Math.max(0, Math.min(1, typeof r.confidence === "number" ? r.confidence : 0.5)),
        }))
        .slice(0, 12)
    : [];

  return {
    objects,
    scene: { label: normScene, confidence: sceneConfidence, heuristic: false, details },
    relationships,
    description: typeof parsed.description === "string" ? parsed.description.trim() : "",
  };
}

/** Convert a canvas to a small JPEG data-URI (bounded ~4MB). */
export function canvasToJpegDataUri(canvas: HTMLCanvasElement, maxW = 768, maxH = 576, quality = 0.75): string | null {
  try {
    const srcW = canvas.width, srcH = canvas.height;
    const scale = Math.min(1, maxW / srcW, maxH / srcH);
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const tmp = document.createElement("canvas");
    tmp.width = w; tmp.height = h;
    const ctx = tmp.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0, w, h);
    return tmp.toDataURL("image/jpeg", quality);
  } catch {
    return null;
  }
}

/**
 * Analyze a frame with Nemotron VL through NVIDIA's free API.
 * @param key — user-entered NVIDIA API key (from settings; never bundled).
 * @param imageDataUri — data:image/jpeg;base64,... frame.
 */
export async function analyzeWithNemotron(imageDataUri: string, key: string, timeoutMs = 45000): Promise<NemotronResponse> {
  if (!key || !imageDataUri) return { status: "off", error: "missing key or image" };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const body = {
      model: MODEL,
      max_tokens: 900,
      temperature: 0.0,
      messages: [
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: imageDataUri } },
            { type: "text", text: PROMPT },
          ],
        },
      ],
    };

    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (res.status === 401) return { status: "error", error: "NVIDIA API key rejected (401) — check your key in Settings." };
    if (res.status === 402) return { status: "error", error: "NVIDIA free tier quota exhausted — check your plan or use local detection." };
    if (res.status === 429) return { status: "error", error: "Rate limited by NVIDIA — try again in a moment, local detection continues." };
    if (!res.ok) return { status: "error", error: `NVIDIA API error ${res.status}` };

    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    const parsed = parseNemotronJson(text ?? "");
    if (!parsed) return { status: "error", error: "Model returned unusable output (no valid JSON)" };
    return { status: "ready", data: parsed };
  } catch (err: any) {
    if (err?.name === "AbortError") return { status: "error", error: "Request timed out — using local detection" };
    return { status: "error", error: err?.message ?? String(err) };
  }
}

/** Local opt-in flag storage — default OFF. */
export type NemotronMode = "off" | "on";

const FLAG_KEY = "memobutton:nemotron-enabled";
const KEY_KEY = "memobutton:nvidia-key";

export function isNemotronEnabled(): boolean {
  try { return localStorage.getItem(FLAG_KEY) === "on"; } catch { return false; }
}
export function getNemotronKey(): string {
  try { return localStorage.getItem(KEY_KEY) ?? ""; } catch { return ""; }
}
export function setNemotronEnabled(enabled: boolean): void {
  try { localStorage.setItem(FLAG_KEY, enabled ? "on" : "off"); } catch {}
}
export function setNemotronKey(key: string): void {
  try {
    if (key) localStorage.setItem(KEY_KEY, key);
    else localStorage.removeItem(KEY_KEY);
  } catch {}
}
