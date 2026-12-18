// Local user-preference flags — stored in localStorage, default ON.

const REC_INDICATOR_KEY = "memobutton:rec-indicator";
const AUTO_OBSERVE_KEY = "memobutton:auto-observe";

export function isRecIndicatorEnabled(): boolean {
  try { return localStorage.getItem(REC_INDICATOR_KEY) !== "off"; } catch { return true; }
}
export function setRecIndicatorEnabled(enabled: boolean): void {
  try { localStorage.setItem(REC_INDICATOR_KEY, enabled ? "on" : "off"); } catch {}
}

export function isAutoObserveEnabled(): boolean {
  try { return localStorage.getItem(AUTO_OBSERVE_KEY) === "on"; } catch { return false; }
}
export function setAutoObserveEnabled(enabled: boolean): void {
  try { localStorage.setItem(AUTO_OBSERVE_KEY, enabled ? "on" : "off"); } catch {}
}

// --- Local detection engine ---
export type LocalEngine = "coco" | "owlvit" | "florence" | "ensemble" | "yolo";
const LOCAL_ENGINE_KEY = "memobutton:local-engine";

export function getLocalEngine(): LocalEngine {
  try {
    const v = localStorage.getItem(LOCAL_ENGINE_KEY);
    return v === "florence" || v === "owlvit" || v === "coco" || v === "ensemble" || v === "yolo" ? v : "yolo";
  } catch { return "yolo"; } // SSR has no localStorage: must match the client default or React hydration breaks
}
export function setLocalEngine(engine: LocalEngine): void {
  try { localStorage.setItem(LOCAL_ENGINE_KEY, engine); } catch {}
}

// --- False-positive suppression ---
const SUPPRESSED_KEY = "memobutton:suppressed-labels";
export function getSuppressedLabels(): string[] {
  try { return JSON.parse(localStorage.getItem(SUPPRESSED_KEY) ?? "[]"); } catch { return []; }
}
export function suppressLabel(label: string): void {
  try {
    const set = new Set(getSuppressedLabels());
    set.add(label.toLowerCase().trim());
    localStorage.setItem(SUPPRESSED_KEY, JSON.stringify([...set].slice(0, 60)));
  } catch {}
}
export function unsuppressLabel(label: string): void {
  try { localStorage.setItem(SUPPRESSED_KEY, JSON.stringify(getSuppressedLabels().filter((l) => l !== label.toLowerCase().trim()))); } catch {}
}

// --- Minimum confidence ---
const MIN_CONF_KEY = "memobutton:min-confidence-v2";
export const DEFAULT_MIN_CONFIDENCE = 0.2;
export function getMinConfidence(): number {
  try {
    // NOTE: Number(null) is 0, which used to slip through the finite check and
    // hand every fresh install a 0% threshold (all noise shown). Check null first.
    const raw = localStorage.getItem(MIN_CONF_KEY);
    if (raw === null) return DEFAULT_MIN_CONFIDENCE;
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : DEFAULT_MIN_CONFIDENCE;
  } catch { return DEFAULT_MIN_CONFIDENCE; }
}
export function setMinConfidence(v: number): void {
  try { localStorage.setItem(MIN_CONF_KEY, String(Math.max(0, Math.min(1, v)))); } catch {}
}

// --- OCR ---
const OCR_KEY = "memobutton:ocr-enabled";
export function getOcrEnabled(): boolean {
  try { return localStorage.getItem(OCR_KEY) !== "off"; } catch { return true; }
}
export function setOcrEnabled(enabled: boolean): void {
  try { localStorage.setItem(OCR_KEY, enabled ? "on" : "off"); } catch {}
}

// --- Retention window (memory hygiene) ---
const RETENTION_DAYS_KEY = "memobutton:retention-days";
const DEFAULT_RETENTION_DAYS = 30;
/** Older memories are swept by applyRetention(). 0 = keep forever. */
export function getRetentionDays(): number {
  try {
    const v = Number(localStorage.getItem(RETENTION_DAYS_KEY));
    return Number.isFinite(v) && v >= 0 ? Math.floor(v) : DEFAULT_RETENTION_DAYS;
  } catch { return DEFAULT_RETENTION_DAYS; }
}
export function setRetentionDays(days: number): void {
  try { localStorage.setItem(RETENTION_DAYS_KEY, String(Math.max(0, Math.round(days)))); } catch {}
}
