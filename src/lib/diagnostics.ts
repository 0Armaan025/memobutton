// Runtime diagnostics for bug reports.
//
// Hard constraints (the app is a privacy-first wearable assistant — local-only
// processing, no keys, no telemetry):
//   - never throws, ever: every probe is guarded and degrades to "unknown";
//   - never touches the network: no requests, no image/script loads;
//   - never reads camera state, frames, memory contents or stored records;
//   - safe to import on the server: window/navigator/performance/document are
//     only read inside functions, after typeof guards, so module import itself
//     has no DOM dependency.

export interface Diagnostics {
  userAgent: string;
  cores: number | null;
  memoryGb: number | null;
  webgl: boolean | "unknown";
  webgpu: boolean | "unknown";
  wasm: boolean | "unknown";
  /** Storage used by this origin, in MB. Null until an estimate has been read. */
  storageEstimateMb: number | null;
  serviceWorker: boolean;
  secureContext: boolean;
}

interface NavigatorExtras {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  gpu?: unknown;
  storage?: { estimate?: () => Promise<{ usage?: number; quota?: number }> };
}

interface PerformanceMemoryExtras {
  memory?: { totalJSHeapSize?: number };
}

const UNKNOWN_AGENT = "unknown";

/** Last known storage usage (MB), filled by primeStorageEstimate(). */
let cachedStorageEstimateMb: number | null = null;

function safeNavigator(): NavigatorExtras | null {
  try {
    if (typeof navigator === "undefined" || navigator === null) return null;
    return navigator as unknown as NavigatorExtras;
  } catch {
    return null;
  }
}

function safePerformance(): Performance | null {
  try {
    if (typeof performance === "undefined" || performance === null) return null;
    return performance;
  } catch {
    return null;
  }
}

function readCores(nav: NavigatorExtras | null): number | null {
  const cores = nav?.hardwareConcurrency;
  return typeof cores === "number" && Number.isFinite(cores) && cores > 0 ? Math.round(cores) : null;
}

function readMemoryGb(nav: NavigatorExtras | null): number | null {
  const device = nav?.deviceMemory;
  if (typeof device === "number" && Number.isFinite(device) && device > 0) return device;
  // Chrome-only heap figure — a rough upper bound, never exact.
  const perf = safePerformance() as (Performance & PerformanceMemoryExtras) | null;
  const heap = perf?.memory?.totalJSHeapSize;
  if (typeof heap === "number" && Number.isFinite(heap) && heap > 0) {
    return Math.round((heap / (1024 * 1024 * 1024)) * 10) / 10;
  }
  return null;
}

function probeWebgl(): boolean | "unknown" {
  try {
    if (typeof document === "undefined" || !document) return "unknown";
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ??
      canvas.getContext("webgl") ??
      canvas.getContext("experimental-webgl");
    return Boolean(gl);
  } catch {
    return "unknown";
  }
}

function probeWebgpu(nav: NavigatorExtras | null): boolean | "unknown" {
  try {
    if (nav === null) return "unknown";
    return typeof nav.gpu !== "undefined";
  } catch {
    return "unknown";
  }
}

function probeWasm(): boolean | "unknown" {
  try {
    return typeof WebAssembly !== "undefined" && typeof WebAssembly.Module === "function";
  } catch {
    return "unknown";
  }
}

function readSecureContext(): boolean {
  try {
    if (typeof globalThis.isSecureContext === "boolean") return globalThis.isSecureContext;
    return typeof window !== "undefined" && Boolean((window as { isSecureContext?: boolean }).isSecureContext);
  } catch {
    return false;
  }
}

function readServiceWorker(): boolean {
  try {
    if (typeof navigator === "undefined" || navigator === null) return false;
    return "serviceWorker" in navigator;
  } catch {
    return false;
  }
}

/**
 * Collect a privacy-safe snapshot of the runtime environment. Synchronous by
 * design (safe to call from a click handler); storage usage is read separately
 * by primeStorageEstimate() because the Storage API only answers async.
 */
export function collectDiagnostics(): Diagnostics {
  const nav = safeNavigator();
  const agent = (() => {
    try {
      if (typeof navigator === "undefined" || navigator === null) return UNKNOWN_AGENT;
      const ua = navigator.userAgent;
      return typeof ua === "string" && ua.length > 0 ? ua : UNKNOWN_AGENT;
    } catch {
      return UNKNOWN_AGENT;
    }
  })();

  return {
    userAgent: agent,
    cores: readCores(nav),
    memoryGb: readMemoryGb(nav),
    webgl: probeWebgl(),
    webgpu: probeWebgpu(nav),
    wasm: probeWasm(),
    storageEstimateMb: cachedStorageEstimateMb,
    serviceWorker: readServiceWorker(),
    secureContext: readSecureContext(),
  };
}

/**
 * Read navigator.storage.estimate() once and remember the usage figure for
 * later collectDiagnostics() calls. Best-effort — rejects are swallowed so a
 * permission prompt can never surface as an unhandled rejection.
 */
export async function primeStorageEstimate(): Promise<void> {
  const estimate = safeNavigator()?.storage?.estimate;
  if (typeof estimate !== "function") return;
  try {
    const res = await estimate.call(safeNavigator()!.storage);
    const usage = res?.usage;
    if (typeof usage === "number" && Number.isFinite(usage) && usage >= 0) {
      cachedStorageEstimateMb = Math.round((usage / (1024 * 1024)) * 10) / 10;
    }
  } catch {
    /* private mode / denied — keep the previous value */
  }
}

function flag(value: boolean | "unknown"): string {
  if (value === "unknown") return "unknown";
  return value ? "yes" : "no";
}

/**
 * Compact multi-line block for pasting into a bug report. Deliberately contains
 * no URLs, no file paths, no tokens and no stored data — only capability
 * facts a maintainer cannot guess from a screenshot.
 */
export function renderDiagnosticsText(d: Diagnostics): string {
  const lines: string[] = [];
  lines.push("MemoButton diagnostics");
  lines.push(`user agent: ${d.userAgent}`);
  lines.push(`cores: ${d.cores ?? "unknown"}`);
  lines.push(`memory (GB): ${d.memoryGb ?? "unknown"}`);
  lines.push(`webgl: ${flag(d.webgl)}`);
  lines.push(`webgpu: ${flag(d.webgpu)}`);
  lines.push(`wasm: ${flag(d.wasm)}`);
  lines.push(`storage used (MB): ${d.storageEstimateMb ?? "unknown"}`);
  lines.push(`service worker: ${flag(d.serviceWorker)}`);
  lines.push(`secure context: ${flag(d.secureContext)}`);
  return lines.join("\n");
}

/** Collect + render in one call, e.g. for a "Copy diagnostics" button. */
export function exportDiagnostics(): string {
  return renderDiagnosticsText(collectDiagnostics());
}