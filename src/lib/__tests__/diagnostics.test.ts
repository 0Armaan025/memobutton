import { describe, it, expect } from "vitest";
import {
  collectDiagnostics,
  renderDiagnosticsText,
  exportDiagnostics,
  type Diagnostics,
} from "../diagnostics";

/** Temporarily delete globals so the "no browser at all" path is exercised. */
function withGlobalsMissing<T>(names: string[], fn: () => T): T {
  const saved = new Map<string, { descriptor: PropertyDescriptor | undefined; had: boolean }>();
  for (const name of names) {
    saved.set(name, {
      descriptor: Object.getOwnPropertyDescriptor(globalThis, name),
      had: name in globalThis,
    });
  }
  try {
    for (const name of names) {
      try {
        Reflect.deleteProperty(globalThis, name);
      } catch {
        /* non-configurable — withGlobalsMissing simply cannot hide it */
      }
    }
    return fn();
  } finally {
    for (const [name, entry] of saved) {
      if (entry.descriptor) Object.defineProperty(globalThis, name, entry.descriptor);
      else if (entry.had) Reflect.deleteProperty(globalThis, name);
    }
  }
}

const KEYS: (keyof Diagnostics)[] = [
  "userAgent",
  "cores",
  "memoryGb",
  "webgl",
  "webgpu",
  "wasm",
  "storageEstimateMb",
  "serviceWorker",
  "secureContext",
];

describe("collectDiagnostics", () => {
  it("returns every documented key", () => {
    const d = collectDiagnostics();
    for (const key of KEYS) expect(key in d).toBe(true);
    expect(typeof d.userAgent).toBe("string");
    expect(d.userAgent.length).toBeGreaterThan(0);
    expect(d.cores === null || (typeof d.cores === "number" && d.cores > 0)).toBe(true);
  });

  it("never throws when navigator and performance are undefined", () => {
    expect(() =>
      withGlobalsMissing(["navigator", "performance", "window", "document"], () => {
        const d = collectDiagnostics();
        expect(d.cores).toBeNull();
        expect(d.memoryGb).toBeNull();
        expect(d.userAgent).toBe("unknown");
        expect(d.webgl).toBe("unknown");
        expect(d.webgpu).toBe("unknown");
        expect(d.storageEstimateMb).toBeNull();
        expect(d.serviceWorker).toBe(false);
        expect(d.secureContext).toBe(false);
        // also renders + exports without throwing
        const text = renderDiagnosticsText(d);
        expect(text.includes("cores: unknown")).toBe(true);
        expect(() => exportDiagnostics()).not.toThrow();
      })
    ).not.toThrow();
  });

  it("degrades to unknown instead of throwing when a probe explodes", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "WebAssembly");
    try {
      Object.defineProperty(globalThis, "WebAssembly", {
        configurable: true,
        get() {
          throw new Error("boom");
        },
      });
      expect(() => collectDiagnostics()).not.toThrow();
    } finally {
      if (original) Object.defineProperty(globalThis, "WebAssembly", original);
      else Reflect.deleteProperty(globalThis, "WebAssembly");
    }
  });

  it("reads a stubbed navigator without throwing", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    try {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
          userAgent: "test-agent/1.0",
          hardwareConcurrency: 8,
          deviceMemory: 8,
          serviceWorker: {},
        },
      });
      const d = collectDiagnostics();
      expect(d.userAgent).toBe("test-agent/1.0");
      expect(d.cores).toBe(8);
      expect(d.memoryGb).toBe(8);
      expect(d.serviceWorker).toBe(true);
    } finally {
      if (original) Object.defineProperty(globalThis, "navigator", original);
      else Reflect.deleteProperty(globalThis, "navigator");
    }
  });
});

describe("renderDiagnosticsText", () => {
  const sample: Diagnostics = {
    userAgent: "agent/1.0",
    cores: 8,
    memoryGb: 16,
    webgl: true,
    webgpu: false,
    wasm: true,
    storageEstimateMb: 12.5,
    serviceWorker: true,
    secureContext: true,
  };

  it("is multi-line and contains the core count line", () => {
    const text = renderDiagnosticsText(sample);
    expect(text.split("\n").length).toBeGreaterThan(5);
    expect(text).toContain("cores: 8");
    expect(text).toContain("memory (GB): 16");
    expect(text).toContain("webgpu: no");
    expect(text).toContain("secure context: yes");
  });

  it("contains no URLs or path-like strings", () => {
    const text = renderDiagnosticsText({ ...sample, userAgent: "agent/1.0" });
    expect(/https?:\/\//i.test(text)).toBe(false);
    expect(/\/(home|Users|tmp|payload)/i.test(text)).toBe(false);
  });

  it("renders unknown values without crashing", () => {
    const text = renderDiagnosticsText({
      ...sample,
      cores: null,
      memoryGb: null,
      webgl: "unknown",
      webgpu: "unknown",
      wasm: "unknown",
      storageEstimateMb: null,
    });
    expect(text).toContain("cores: unknown");
    expect(text).toContain("webgl: unknown");
    expect(text).toContain("storage used (MB): unknown");
  });
});