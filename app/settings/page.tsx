"use client";
import { useEffect, useState } from "react";
import { Card, Pill, StatusDot } from "@/components/ui";
import { isNemotronEnabled, getNemotronKey, setNemotronEnabled, setNemotronKey } from "@/lib/nemotron";
import { isRecIndicatorEnabled, setRecIndicatorEnabled, isAutoObserveEnabled, setAutoObserveEnabled, getLocalEngine, setLocalEngine, getSuppressedLabels, unsuppressLabel, getMinConfidence, setMinConfidence, getOcrEnabled, setOcrEnabled, type LocalEngine } from "@/lib/settings";
import { getOwlStatus, loadOwlVit, getOwlError } from "@/lib/owlvit";
import { loadFlorence, getFlorenceStatus, getFlorenceProgress, getFlorenceError, type FlorenceProgress } from "@/lib/florence";
import { resetConsent } from "@/components/ConsentGate";
import { getObjectCount, getAllObjects, deleteAll, exportAll } from "@/lib/memory";
import { Settings, ShieldCheck, Download, Trash2, RotateCw, Camera, Sparkles, KeyRound, Zap, CheckCircle2, AlertTriangle } from "lucide-react";

export default function SettingsPage() {
  const [count, setCount] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Nemotron opt-in
  const [nemotronOn, setNemotronOn] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [keySaved, setKeySaved] = useState(false);
  const [recIndicator, setRecIndicator] = useState(true);
  const [autoObserve, setAutoObserve] = useState(false);
  const [localEngine, setEngine] = useState<LocalEngine>("coco");
  const [flStatus, setFlStatus] = useState<ReturnType<typeof getFlorenceStatus>>("idle");
  const [flProgress, setFlProgress] = useState<FlorenceProgress | null>(null);
  const [flError, setFlError] = useState<string | null>(null);
  const [owlUiStatus, setOwlUiStatus] = useState<string>("idle");
  const [suppressed, setSuppressed] = useState<string[]>([]);
  const [minConf, setMinConf] = useState(0.35);
  const [ocrOn, setOcrOn] = useState(true);

  useEffect(() => {
    getObjectCount().then(setCount).catch(() => setCount(0));
    setNemotronOn(isNemotronEnabled());
    setKeyInput(getNemotronKey());
    setRecIndicator(isRecIndicatorEnabled());
    setAutoObserve(isAutoObserveEnabled());
    setEngine(getLocalEngine());
    setFlStatus(getFlorenceStatus());
    setFlProgress(getFlorenceProgress());
    setFlError(getFlorenceError());
    setOwlUiStatus(getOwlStatus());
    setSuppressed(getSuppressedLabels());
    setMinConf(getMinConfidence());
    setOcrOn(getOcrEnabled());
  }, []);

  function toggleNemotron(on: boolean) {
    setNemotronOn(on);
    setNemotronEnabled(on);
    setMessage(on
      ? "Nemotron AI vision on — camera frames will be sent to NVIDIA's free API (their free tier terms) when you use the Live tab."
      : "Nemotron off — everything stays local.");
    setTimeout(() => setMessage(null), 6000);
  }

  function saveKey() {
    setNemotronKey(keyInput.trim());
    setKeySaved(true);
    setMessage(keyInput.trim() ? "Key saved on this device — stored only in this browser." : "Key removed.");
    setTimeout(() => setKeySaved(false), 3000);
  }

  async function handleExport() {
    const json = await exportAll();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "memobutton-export.json";
    a.click();
    URL.revokeObjectURL(url);
    setMessage("Export ready — download started.");
  }

  async function handleDelete() {
    await deleteAll();
    setCount(0);
    setConfirmDelete(false);
    setMessage("All memories deleted.");
    setTimeout(() => setMessage(null), 4000);
  }

  async function handleRefresh() {
    setCount(await getObjectCount().catch(() => 0));
    setMessage("Refreshed.");
  }

  async function handleLoadFlorence() {
    setFlStatus("loading");
    setFlError(null);
    const ok = await loadFlorence((p) => setFlProgress({ ...p }));
    setFlStatus(getFlorenceStatus());
    setFlError(getFlorenceError());
    setOwlUiStatus(getOwlStatus());
    setSuppressed(getSuppressedLabels());
    setMinConf(getMinConfidence());
    setOcrOn(getOcrEnabled());
    if (ok) {
      setMessage("Florence-2 ready — select it as the local engine and open the Live tab.");
      setTimeout(() => setMessage(null), 6000);
    }
    return ok;
  }

  async function handleApplyModels() {
    if ((localEngine === "florence" || localEngine === "ensemble") && getFlorenceStatus() !== "ready") {
      const ok = await handleLoadFlorence();
      if (!ok) return;
    }
    if (localEngine === "owlvit" || localEngine === "ensemble") {
      await loadOwlVit();
      setOwlUiStatus(getOwlStatus());
    }
    setFlStatus(getFlorenceStatus());
    setMessage(`Applied: ${localEngine.toUpperCase()} · Florence ${getFlorenceStatus()} · OWL-ViT ${getOwlStatus()} · Nemotron ${nemotronOn ? "ON" : "OFF"}`);
    setTimeout(() => setMessage(null), 7000);
  }

  function toggleRecIndicator(on: boolean) {
    setRecIndicator(on); setRecIndicatorEnabled(on);
  }

  function toggleAutoObserve(on: boolean) {
    setAutoObserve(on); setAutoObserveEnabled(on);
    setMessage(on ? "Auto-observe on — the camera will start recording automatically on the Live tab (you can pause at any time). Watch the indicator." : "Auto-observe off.");
    setTimeout(() => setMessage(null), 6000);
  }

  return (
    <>
      <header className="mb-4 flex items-center gap-3 md:mb-6">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] md:h-14 md:w-14">
          <Settings className="h-5 w-5 text-[var(--accent)] md:h-6 md:w-6" aria-hidden />
        </div>
        <div>
          <h1 className="text-xl font-black tracking-tight md:text-2xl">Settings</h1>
          <p className="text-xs text-[var(--muted)] md:text-sm">Privacy-first · local-first</p>
        </div>
      </header>

      {message && (
        <div className="mb-3 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-2.5 text-xs text-[var(--accent)]">
          {message}
        </div>
      )}

      {/* AI engine selection */}
      <Card className="mb-3 p-4 md:col-span-2 lg:col-span-3">
        <h2 className="flex items-center gap-2 text-sm font-bold"><Sparkles className="h-4 w-4 text-[var(--accent)]" /> Which AI is analyzing?</h2>
        <p className="mt-1 text-xs text-[var(--muted)]">Choose the engine used on the Live tab. The active one is marked.</p>
        <div className="mt-3 grid gap-2 md:grid-cols-3">
          {([
            { id: "ensemble", title: "Combined (all loaded models)", desc: "Runs COCO every cycle plus one heavy model per cycle in rotation (OWL-ViT / Florence-2 / Nemotron), merged by agreement. Load heavy models below first. Slower but deepest.", badge: "OPT-IN · COMBINED" },
            { id: "coco", title: "TensorFlow COCO-SSD", desc: "Fastest and safest default. 80 common classes. Runs instantly, offline, tiny download. Never freezes the UI.", badge: "DEFAULT · FAST" },
            { id: "owlvit", title: "OWL-ViT (open vocabulary)", desc: "Finds wallets, keys, headphones, books, shelves — anything you describe. Local, no key. First load ~184MB, then cached.", badge: "Best local detail" },
            { id: "florence", title: "Florence-2 (best local)", desc: "Microsoft vision-language model: dense detection with boxes + minute-detail caption + phrase grounding. Local, no key. ~103MB, load it below first.", badge: "Strongest local" },
            { id: "nemotron", title: "Nemotron VL 120B", desc: "Cloud, NVIDIA free API. Deepest scene + relationship reasoning and minute detail. Needs your key; frames go to NVIDIA.", badge: "Deepest · opt-in" },
          ] as const).map((e) => {
            const active = e.id === "nemotron" ? nemotronOn : localEngine === e.id;
            return (
              <button
                key={e.id}
                onClick={async () => {
                  if (e.id === "nemotron") { toggleNemotron(!nemotronOn); return; }
                  setEngine(e.id); setLocalEngine(e.id);
                  if (e.id === "florence" && getFlorenceStatus() !== "ready") await handleLoadFlorence();
                  if (e.id === "owlvit" && getOwlStatus() !== "ready") { setOwlUiStatus("loading"); await loadOwlVit(); setOwlUiStatus(getOwlStatus()); }
                }}
                className={"rounded-xl border p-3 text-left transition " + (active ? "border-[var(--accent)] bg-[rgba(94,234,212,0.08)]" : "border-[var(--line)] bg-[var(--panel-2)] hover:border-[var(--line-strong)]")}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold">{e.title}</p>
                  {active && <span className="chip !border-[var(--accent)] !text-[var(--accent)]">ACTIVE</span>}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">{e.desc}</p>
                <p className="mt-2 text-[10px] font-semibold uppercase tracking-widest text-[var(--muted-2)]">{e.badge}</p>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[10px] text-[var(--muted-2)]">If Nemotron is on, it takes priority. If it fails or is off, the selected local engine takes over automatically.</p>
      </Card>

      {/* Florence model manager — explicit load time */}
      <Card className="mb-3 p-4 md:col-span-2 lg:col-span-3">
        <h2 className="flex items-center gap-2 text-sm font-bold"><Zap className="h-4 w-4 text-[var(--accent)]" /> Local model manager</h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
          Florence-2 downloads once onto your device (~103MB quantized) and is cached. We wait for it to finish before analysis — take your time, keep this screen open.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={handleLoadFlorence} disabled={flStatus === "loading" || flStatus === "ready"} className="btn btn-primary text-xs">
            {flStatus === "loading" ? "Downloading…" : flStatus === "ready" ? "Loaded ✓" : flStatus === "error" ? "Retry download" : "Download & load Florence-2"}
          </button>
          <Pill tone={flStatus === "ready" ? "good" : flStatus === "loading" ? "warn" : flStatus === "error" ? "bad" : "neutral"}>
            {flStatus === "ready" ? "READY" : flStatus === "loading" ? "LOADING" : flStatus === "error" ? "ERROR" : "NOT LOADED"}
          </Pill>
        </div>
        {flProgress && flStatus === "loading" && (
          <div className="mt-3">
            <div className="h-2 overflow-hidden rounded-full bg-[var(--panel-3)]">
              <div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${Math.max(2, Math.round((flProgress.progress ?? (flProgress.total ? flProgress.loaded / flProgress.total : 0)) * 100))}%` }} />
            </div>
            <p className="mt-1 truncate text-[10px] text-[var(--muted)]">{flProgress.file} · {flProgress.status}</p>
          </div>
        )}
        {flError && <p className="mt-2 text-xs text-red-300">{flError}</p>}
      </Card>

      {/* Apply / refresh models */}
      <Card className="mb-3 p-4 md:col-span-2 lg:col-span-3">
        <h2 className="flex items-center gap-2 text-sm font-bold"><Zap className="h-4 w-4 text-[var(--accent)]" /> Apply / refresh models</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={handleApplyModels} className="btn btn-primary text-xs">Apply models now</button>
          <Pill tone="neutral">COCO-SSD · always ready</Pill>
          <Pill tone={owlUiStatus === "ready" ? "good" : "neutral"}>OWL-ViT · {owlUiStatus}</Pill>
          <Pill tone={flStatus === "ready" ? "good" : "neutral"}>Florence-2 · {flStatus}</Pill>
          <Pill tone={nemotronOn ? "accent" : "neutral"}>Nemotron · {nemotronOn ? "ON" : "OFF"}</Pill>
        </div>
        {owlUiStatus === "error" && getOwlError() && (
          <p className="mt-2 break-words text-[11px] text-red-300">OWL-ViT error: {getOwlError()}</p>
        )}
        <p className="mt-2 text-[10px] text-[var(--muted-2)]">Applying reloads the chosen engine state. The Live tab picks it up automatically — no page reload needed.</p>
      </Card>

      {/* detection tuning */}
      <Card className="mb-3 p-4 md:col-span-2 lg:col-span-3">
        <h2 className="text-sm font-bold">Detection tuning</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <label className="block text-xs text-[var(--muted)]">
            Minimum confidence: <strong className="text-[var(--text)]">{Math.round(minConf * 100)}%</strong>
            <input
              type="range" min="0" max="0.9" step="0.05"
              value={minConf}
              onChange={(e) => { const v = Number(e.target.value); setMinConf(v); setMinConfidence(v); }}
              className="mt-2 w-full accent-[#5eead4]"
            />
            <span className="text-[10px] text-[var(--muted-2)]">Raise it if you see false detections (e.g. a photo of a person being called a person).</span>
          </label>
          <div>
            <label className="flex items-center justify-between gap-3 text-xs text-[var(--muted)]">
              <span>Allow OCR text scanning (on-device)</span>
              <input
                type="checkbox"
                checked={ocrOn}
                onChange={(e) => { setOcrOn(e.target.checked); setOcrEnabled(e.target.checked); }}
                className="h-5 w-5 shrink-0 accent-[#5eead4]"
              />
            </label>
            <p className="mt-1 text-[10px] text-[var(--muted-2)]">On-demand only (Scan text button on Live) so it never slows observation. First use downloads the OCR engine (~10MB, cached).</p>
            <button
              onClick={async () => { const { preloadOcr } = await import("@/lib/ocr"); const ok = await preloadOcr(); setMessage(ok ? "OCR engine loaded and ready." : "OCR engine failed to load — check connection and retry."); setTimeout(() => setMessage(null), 5000); }}
              className="btn btn-secondary mt-2 !px-3 !py-1.5 text-[11px]"
            >
              Load OCR engine now
            </button>
            <p className="mt-3 text-xs text-[var(--muted)]">Hidden labels (false detections)</p>
            {suppressed.length === 0 ? (
              <p className="mt-1 text-[10px] text-[var(--muted-2)]">None. Tap an object label on the Live tab to hide it.</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suppressed.map((l) => (
                  <button key={l} onClick={() => { unsuppressLabel(l); setSuppressed(getSuppressedLabels()); }} className="chip hover:!border-red-900 hover:!text-red-300" title="Undo">
                    {l} ✕
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* settings grid */}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 md:gap-4">
      <Card className="p-4 md:h-full">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" /> Nemotron AI vision
          </h2>
          <span className="flex items-center justify-center">
            <label className="relative inline-flex cursor-pointer items-center" htmlFor="nemotron-toggle">
              <input id="nemotron-toggle" type="checkbox" checked={nemotronOn} onChange={(e) => toggleNemotron(e.target.checked)} className="sr-only peer" />
              <span className="h-6 w-11 rounded-full bg-[var(--panel-3)] border border-[var(--line)] transition-colors peer-checked:bg-[var(--accent)] peer-checked:border-[var(--accent)]" />
              <span className="absolute left-1 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
            </label>
          </span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
          Upload scene frames to NVIDIA&apos;s free Nemotron VL 120B API for richer scene understanding (any object, not just COCO classes).
        </p>
        <div className="mt-3 rounded-xl border border-amber-900/50 bg-amber-950/30 p-3">
          <p className="flex items-start gap-2 text-xs leading-relaxed text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              When enabled, camera frames WILL be sent to NVIDIA&apos;s free API (frames you shoot, not your whole session). Your key is stored only in this browser. Disable anytime.
            </span>
          </p>
        </div>

        <div className="mt-3 flex gap-2">
          <div className="relative flex-1">
            <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="Paste your NVIDIA API key (nvapi-……)"
              className="w-full rounded-xl border border-[var(--line)] bg-black/40 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-[var(--accent)]"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <button onClick={saveKey} className="btn btn-secondary !px-3.5" aria-label="Save key">
            {keySaved ? <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" /> : "Save"}
          </button>
        </div>

        <p className="mt-2 text-[10px] leading-relaxed text-[var(--muted-2)]">
          Get a free key at build.nvidia.com → API keys. Local COCO-SSD continues as fallback if the key is missing, rate-limited or the network fails. Free tier is rate-limited — the app waits 4s between calls automatically.
        </p>
      </Card>

      {/* privacy */}
      <Card className="p-4 md:h-full">
        <h2 className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-4 w-4 text-[var(--accent)]" /> Privacy</h2>
        <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--muted)]">
          <li>· Camera frames are analyzed on-device by default (COCO-SSD — free, no keys).</li>
          <li>· With Nemotron enabled, frames go to NVIDIA&apos;s free API — explicitly opt-in.</li>
          <li>· Memory stays in this browser&apos;s IndexedDB.</li>
          <li>· No audio recording. No telemetry. No accounts.</li>
          <li>· Clear consent is required before other people are recorded — pause before sharing space.</li>
        </ul>
      </Card>

      {/* camera */}
      <Card className="p-4 md:h-full">
        <h2 className="flex items-center gap-2 text-sm font-bold"><Camera className="h-4 w-4 text-[var(--muted)]" /> Camera</h2>
        <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
          Live camera requires HTTPS or localhost on the phone. Camera errors are shown on-screen with a fix suggestion.
        </p>
        <div className="mt-3 space-y-2 border-t border-[var(--line)] pt-3">
          <label className="flex items-center justify-between gap-3 text-xs text-[var(--muted)]">
            <span>Visible camera-active indicator</span>
            <input type="checkbox" checked={recIndicator} onChange={(e) => toggleRecIndicator(e.target.checked)} className="h-5 w-5 accent-[#5eead4]" />
          </label>
          <label className="flex items-center justify-between gap-3 text-xs text-[var(--muted)]">
            <span>Auto-start observation on Live tab</span>
            <input type="checkbox" checked={autoObserve} onChange={(e) => toggleAutoObserve(e.target.checked)} className="h-5 w-5 accent-[#5eead4]" />
          </label>
          <button onClick={() => { resetConsent(); setMessage("Consent reset — the app will ask again before the next camera start."); setTimeout(() => setMessage(null), 5000); }} className="btn btn-ghost !px-3 !py-2 text-[11px]">
            Reset consent (ask again)
          </button>
        </div>
      </Card>

      {/* storage */}
      <Card className="p-4 md:h-full">
        <h2 className="text-sm font-bold">Storage</h2>
        <p className="mt-1 text-xs text-[var(--muted)]">{count === null ? "…" : `${count} object${count === 1 ? "" : "s"} stored`}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={handleRefresh} className="btn btn-secondary !px-3.5 text-xs">
            <RotateCw className="h-4 w-4" /> Refresh
          </button>
          <button onClick={handleExport} className="btn btn-secondary !px-3.5 text-xs">
            <Download className="h-4 w-4" /> Export JSON
          </button>
          {!confirmDelete ? (
            <button onClick={() => setConfirmDelete(true)} className="btn btn-secondary !px-3.5 text-xs !text-red-300" style={{ borderColor: "rgba(248,113,113,0.3)" }}>
              <Trash2 className="h-4 w-4" /> Delete all
            </button>
          ) : (
            <button onClick={handleDelete} className="btn btn-danger !px-3.5 text-xs">
              <Trash2 className="h-4 w-4" /> Confirm delete
            </button>
          )}
        </div>
      </Card>

      {/* honest scope */}
      <Card className="p-4 md:col-span-2 lg:col-span-3 md:h-full">
        <h2 className="text-sm font-bold">Honest scope</h2>
        <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--muted)]">
          <li>· Local: COCO-SSD — common objects. Scene understanding is heuristic (dining/study/bedroom/living/shelf scenes).</li>
          <li>· Nemotron AI vision (opt-in): richer scenes + any object, frame-level confidence.</li>
          <li>· Memory is local, persistent and verifiable. No GPS, no &quot;current location&quot; claims.</li>
          <li>· Not a scientific instrument — a personal memory assistant prototype.</li>
        </ul>
      </Card>
      </div>

    </>
  );
}
