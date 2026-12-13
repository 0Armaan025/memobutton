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
export type LocalEngine = "coco" | "owlvit" | "florence";
const LOCAL_ENGINE_KEY = "memobutton:local-engine";

export function getLocalEngine(): LocalEngine {
  try {
    const v = localStorage.getItem(LOCAL_ENGINE_KEY);
    return v === "florence" || v === "owlvit" ? v : "coco";
  } catch { return "coco"; }
}
export function setLocalEngine(engine: LocalEngine): void {
  try { localStorage.setItem(LOCAL_ENGINE_KEY, engine); } catch {}
}
