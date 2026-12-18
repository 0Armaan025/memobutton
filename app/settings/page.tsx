"use client";
import { useEffect, useState } from "react";
import { Card, Field, Notice, PageHeader, Pill, SectionHeader, Toggle } from "@/components/ui";
import { DEFAULT_MIN_CONFIDENCE } from "@/lib/settings";
import { isNemotronEnabled, getNemotronKey, setNemotronEnabled, setNemotronKey } from "@/lib/nemotron";
import { isRecIndicatorEnabled, setRecIndicatorEnabled, isAutoObserveEnabled, setAutoObserveEnabled, getLocalEngine, setLocalEngine, getSuppressedLabels, unsuppressLabel, getMinConfidence, setMinConfidence, getOcrEnabled, setOcrEnabled, type LocalEngine } from "@/lib/settings";
import { loadYolo, getYoloStatus, getYoloError, preloadYoloDeep, getYoloDeepStatus } from "@/lib/yolo";
import { loadFlorence, getFlorenceStatus, getFlorenceProgress, getFlorenceError, type FlorenceProgress } from "@/lib/florence";
import { resetConsent } from "@/components/ConsentGate";
import { getObjectCount, deleteAll, exportAll } from "@/lib/memory";
import { Settings, ShieldCheck, Download, Trash2, RotateCw, Camera, Sparkles, KeyRound, Zap, AlertTriangle, Cpu } from "lucide-react";

type Tone = "good" | "warn" | "bad" | "neutral" | "accent";
function statusTone(s: string): Tone {
  if (s === "ready") return "good";
  if (s === "loading") return "warn";
  if (s === "error") return "bad";
  return "neutral";
}
function statusLabel(s: string): string {
  if (s === "ready") return "Ready";
  if (s === "loading") return "Loading";
  if (s === "error") return "Error";
  return "Off";
}

export default function SettingsPage() {
  const [count, setCount] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [nemotronOn, setNemotronOn] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [keySaved, setKeySaved] = useState(false);
  const [recIndicator, setRecIndicator] = useState(true);
  const [autoObserve, setAutoObserve] = useState(false);
  const [localEngine, setEngine] = useState<LocalEngine>("yolo");
  const [flStatus, setFlStatus] = useState<ReturnType<typeof getFlorenceStatus>>("idle");
  const [flProgress, setFlProgress] = useState<FlorenceProgress | null>(null);
  const [flError, setFlError] = useState<string | null>(null);
  const [yoloStatus, setYoloStatus] = useState<ReturnType<typeof getYoloStatus>>("idle");
  const [yoloDeep, setYoloDeep] = useState<ReturnType<typeof getYoloDeepStatus>>("idle");
  const [suppressed, setSuppressed] = useState<string[]>([]);
  const [minConf, setMinConf] = useState(DEFAULT_MIN_CONFIDENCE);
  const [ocrOn, setOcrOn] = useState(true);

  // One place to refresh every status pill after any load/apply action.
  function syncStatuses() {
    setFlStatus(getFlorenceStatus());
    setFlProgress(getFlorenceProgress());
    setFlError(getFlorenceError());
    setYoloStatus(getYoloStatus());
    setYoloDeep(getYoloDeepStatus());
    setNemotronOn(isNemotronEnabled());
    setSuppressed(getSuppressedLabels());
    setMinConf(getMinConfidence());
    setOcrOn(getOcrEnabled());
    setRecIndicator(isRecIndicatorEnabled());
    setAutoObserve(isAutoObserveEnabled());
  }

  useEffect(() => {
    getObjectCount().then(setCount).catch(() => setCount(0));
    setKeyInput(getNemotronKey());
    setEngine(getLocalEngine());
    syncStatuses();
  }, []);

  function say(text: string, ms = 6000) {
    setMessage(text);
    setTimeout(() => setMessage(null), ms);
  }

  async function handleLoadFlorence() {
    setFlStatus("loading");
    setFlError(null);
    const ok = await loadFlorence((p) => setFlProgress({ ...p }));
    syncStatuses();
    if (ok) say("Florence-2 ready — it now describes the scene on the Live tab.");
    return ok;
  }

  function chooseEngine(id: LocalEngine) {
    setEngine(id);
    setLocalEngine(id);
    if (id === "yolo" && getYoloStatus() !== "ready") {
      say("Loading YOLOv10-nano…");
      void loadYolo().then(() => {
        syncStatuses();
        say(getYoloStatus() === "ready" ? "YOLOv10-nano ready." : "YOLO failed to load — COCO-SSD is the fallback.", 4000);
      });
      return;
    }
    if (id === "florence" && getFlorenceStatus() !== "ready") { void handleLoadFlorence(); return; }
    syncStatuses();
  }

  function toggleNemotron(on: boolean) {
    setNemotronEnabled(on);
    syncStatuses();
    say(on
      ? "Nemotron on — frames go to NVIDIA's free API while the Live tab is open."
      : "Nemotron off — everything stays on this device.");
  }

  function saveKey() {
    setNemotronKey(keyInput.trim());
    setKeySaved(true);
    say(keyInput.trim() ? "Key saved on this device only." : "Key removed.", 3000);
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
    say("Export ready — download started.");
  }

  async function handleDelete() {
    await deleteAll();
    setCount(0);
    setConfirmDelete(false);
    say("All memories deleted.", 4000);
  }

  // The engine choice is one decision; everything else is an extra layer.
  const engines = [
    { id: "yolo" as const, title: "Fast", model: "YOLOv10-nano", line: "Best speed and accuracy. 5 MB, runs in the background.", tag: "Recommended" },
    { id: "coco" as const, title: "Lightweight", model: "COCO-SSD", line: "Smaller download, older model. Used automatically if Fast fails.", tag: "Fallback" },
    { id: "ensemble" as const, title: "Deep", model: "Combined", line: "Merges several models each cycle. Slower; needs the heavy models loaded.", tag: "Advanced" },
  ];

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Settings"
        title="Settings"
        description="Pick how it sees, then leave it alone. Everything runs on this device unless you turn on the cloud option."
        icon={Settings}
      />

      {message && <Notice tone="success" title="Saved">{message}</Notice>}

      {/* Live status strip: what is loaded right now, no digging required. */}
      <Card>
        <div className="flex flex-wrap items-center gap-2 p-3">
          <span className="eyebrow mr-1 text-[var(--muted-2)]">Loaded now</span>
          <Pill tone={statusTone(yoloStatus)}>YOLOv10 · {statusLabel(yoloStatus)}</Pill>
          <Pill tone={statusTone(yoloDeep)}>YOLOv10-smart · {statusLabel(yoloDeep)}</Pill>
          <Pill tone={statusTone(flStatus)}>Florence-2 · {statusLabel(flStatus)}</Pill>
          <Pill tone={nemotronOn ? "accent" : "neutral"}>Nemotron · {nemotronOn ? "on" : "off"}</Pill>
          <Pill tone="neutral">OCR · {ocrOn ? "on" : "off"}</Pill>
        </div>
      </Card>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(20rem,0.75fr)]">
        <div className="space-y-6">
          {/* 1. How it sees — one choice */}
          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader
                eyebrow="Vision"
                title="How should it see?"
                description="One setting. It switches automatically if a model fails to load."
              />
              <div className="mt-4 grid gap-3 sm:grid-cols-3" role="group" aria-label="Detection engine">
                {engines.map((e) => {
                  const active = localEngine === e.id;
                  return (
                    <button
                      key={e.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => chooseEngine(e.id)}
                      className={
                        "flex flex-col rounded-xl border p-4 text-left transition " +
                        (active
                          ? "border-[var(--accent)]/50 bg-[var(--accent)]/10"
                          : "border-[var(--line)] bg-white/[0.025] hover:border-[var(--line-strong)] hover:bg-white/[0.04]")
                      }
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-[var(--type-15)] font-bold">{e.title}</span>
                        {active && <Pill tone="accent">On</Pill>}
                      </span>
                      <span className="mt-1 text-[var(--type-12)] font-semibold text-[var(--muted)]">{e.model}</span>
                      <span className="mt-2 flex-1 text-[var(--type-12)] leading-relaxed text-[var(--muted)]">{e.line}</span>
                      <span className="mt-3 eyebrow text-[var(--muted-2)]">{e.tag}</span>
                    </button>
                  );
                })}
              </div>
              {/* A stored engine that is no longer offered up front still works —
                  say so instead of silently ignoring it. */}
              {(localEngine === "florence" || localEngine === "owlvit") && (
                <Notice tone="info" className="mt-4">
                  Advanced engine &ldquo;{localEngine}&rdquo; is selected. It still runs; the three cards above are the everyday choices.
                </Notice>
              )}
            </div>

            {/* 2. Extra layers — capabilities, not engines */}
            <div className="border-t border-[var(--line)] p-4 md:p-5">
              <SectionHeader
                eyebrow="Extras"
                title="Add understanding"
                description="Optional models that run on top of your engine choice."
              />
              <div className="mt-4 space-y-3">
                <div className="rounded-xl border border-[var(--line)] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                        <span className="text-[var(--type-13)] font-bold">Scene descriptions</span>
                        <Pill tone={statusTone(flStatus)}>{statusLabel(flStatus)}</Pill>
                      </div>
                      <p className="mt-1 text-[var(--type-12)] leading-relaxed text-[var(--muted)]">
                        Florence-2 writes a sentence about what is in front of you, e.g. &ldquo;a brown dog looking at the camera&rdquo;. About 200 MB, downloaded once. Works with every engine above.
                      </p>
                    </div>
                    <button type="button" onClick={handleLoadFlorence} disabled={flStatus === "loading" || flStatus === "ready"} className="btn btn-primary shrink-0">
                      <Download className="h-4 w-4" aria-hidden="true" />
                      {flStatus === "loading" ? "Downloading…" : flStatus === "ready" ? "Loaded" : flStatus === "error" ? "Retry" : "Download"}
                    </button>
                  </div>
                  {flProgress && flStatus === "loading" && (
                    <div className="mt-3">
                      <div className="progress-track" role="progressbar" aria-label="Florence-2 download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(2, Math.round((flProgress.progress ?? (flProgress.total ? flProgress.loaded / flProgress.total : 0)) * 100))}>
                        <div className="progress-fill" style={{ width: `${Math.max(2, Math.round((flProgress.progress ?? (flProgress.total ? flProgress.loaded / flProgress.total : 0)) * 100))}%` }} />
                      </div>
                      <p className="mt-2 truncate text-[var(--type-12)] text-[var(--muted)]">{flProgress.file} · {flProgress.status}</p>
                    </div>
                  )}
                  {flError && <Notice tone="danger" className="mt-3">{flError}</Notice>}
                </div>
              </div>
            </div>
          </Card>

          {/* 3. Detection behaviour */}
          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader
                eyebrow="Detection"
                title="Sensitivity"
                description="Raise the threshold if it reports things that are not there; lower it to catch small objects."
              />
              <div className="mt-4 rounded-xl border border-[var(--line)] bg-white/[0.025] p-4">
                <label className="flex items-center justify-between gap-3 text-[var(--type-13)] font-bold" htmlFor="minimum-confidence">
                  <span>Minimum confidence</span>
                  <output htmlFor="minimum-confidence" className="text-[var(--type-15)] text-[var(--accent)]">{Math.round(minConf * 100)}%</output>
                </label>
                <input
                  id="minimum-confidence"
                  type="range"
                  min="0"
                  max="0.9"
                  step="0.05"
                  value={minConf}
                  onChange={(e) => { const v = Number(e.target.value); setMinConf(v); setMinConfidence(v); }}
                  className="mt-3 w-full"
                />
                <p className="mt-2 text-[var(--type-12)] text-[var(--muted)]">
                  {minConf < 0.25 ? "Sees more, including some mistakes." : minConf > 0.55 ? "Only confident detections; may miss small items." : "Balanced — the recommended range."}
                </p>
              </div>

              <div className="mt-4 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-white/[0.025]">
                <Toggle
                  checked={ocrOn}
                  onChange={(v) => { setOcrOn(v); setOcrEnabled(v); }}
                  label="Read text in frame"
                  description="Recognises labels and screens so you can search for words you saw."
                />
                <Toggle
                  checked={autoObserve}
                  onChange={(v) => { setAutoObserve(v); setAutoObserveEnabled(v); say(v ? "Auto-observe on — the Live tab starts watching by itself." : "Auto-observe off."); }}
                  label="Start watching automatically"
                  description="Opens the camera as soon as you open the Live tab. You can pause at any time."
                />
                <Toggle
                  checked={recIndicator}
                  onChange={(v) => { setRecIndicator(v); setRecIndicatorEnabled(v); }}
                  label="Show the recording indicator"
                  description="A visible dot while the camera is live, so it is never watching silently."
                />
              </div>

              {suppressed.length > 0 && (
                <div className="mt-4">
                  <p className="text-[var(--type-12)] font-bold text-[var(--muted)]">Hidden labels</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {suppressed.map((label) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => { unsuppressLabel(label); setSuppressed(getSuppressedLabels()); }}
                        className="flex items-center gap-1 rounded-full border border-[var(--line)] bg-white/[0.025] px-2.5 py-1 text-[var(--type-12)] text-[var(--muted)] hover:border-[var(--line-strong)]"
                      >
                        {label} <span aria-hidden="true">×</span>
                        <span className="sr-only">Show again</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* Right rail: cloud, storage, honesty */}
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader eyebrow="Cloud" title="Optional only" description="Off by default. Nothing leaves this device unless you turn it on." />
              <div className="mt-4 space-y-3">
                <Toggle
                  checked={nemotronOn}
                  onChange={toggleNemotron}
                  label="Nemotron vision (NVIDIA)"
                  description="Deepest scene reasoning. Frames are sent to NVIDIA. Needs your own free API key."
                />
                {nemotronOn && (
                  <div className="rounded-xl border border-[var(--line)] bg-white/[0.025] p-3">
                    <label className="text-[var(--type-12)] font-bold" htmlFor="nemotron-key">API key</label>
                    <div className="mt-2 flex gap-2">
                      <input
                        id="nemotron-key"
                        type="password"
                        value={keyInput}
                        onChange={(e) => setKeyInput(e.target.value)}
                        placeholder="nvapi-…"
                        className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-black/20 px-3 py-2 text-[var(--type-13)] outline-none focus:border-[var(--accent)]/50"
                      />
                      <button type="button" onClick={saveKey} className="btn btn-secondary shrink-0">
                        <KeyRound className="h-4 w-4" aria-hidden="true" /> {keySaved ? "Saved" : "Save"}
                      </button>
                    </div>
                    <p className="mt-2 text-[var(--type-12)] text-[var(--muted)]">Stored in this browser only.</p>
                  </div>
                )}
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader eyebrow="Memory" title="Saved on this device" />
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-[var(--type-24)] font-bold">{count ?? "…"}</span>
                <span className="text-[var(--type-12)] text-[var(--muted)]">objects remembered</span>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={handleExport} className="btn btn-secondary">
                  <Download className="h-4 w-4" aria-hidden="true" /> Export
                </button>
                <button
                  type="button"
                  onClick={() => { getObjectCount().then(setCount).catch(() => setCount(0)); say("Refreshed.", 2000); }}
                  className="btn btn-secondary"
                >
                  <RotateCw className="h-4 w-4" aria-hidden="true" /> Refresh
                </button>
              </div>
              <div className="mt-4 border-t border-[var(--line)] pt-4">
                {confirmDelete ? (
                  <div className="space-y-2">
                    <p className="text-[var(--type-12)] text-[var(--muted)]">Delete every saved memory? This cannot be undone.</p>
                    <div className="flex gap-2">
                      <button type="button" onClick={handleDelete} className="btn btn-primary">Yes, delete all</button>
                      <button type="button" onClick={() => setConfirmDelete(false)} className="btn btn-secondary">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => setConfirmDelete(true)} className="btn btn-danger-quiet">
                    <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete all memories
                  </button>
                )}
              </div>
              <button type="button" onClick={resetConsent} className="mt-3 text-[var(--type-12)] text-[var(--muted)] underline hover:text-[var(--fg)]">
                Show the camera consent screen again
              </button>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader eyebrow="Honest limits" title="What it cannot do" />
              <ul className="mt-3 space-y-2 text-[var(--type-12)] leading-relaxed text-[var(--muted)]">
                <li className="flex gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> It reports where something was <b>last seen</b>, never where it is now.</li>
                <li className="flex gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Objects outside the trained list (keys, glasses, wallets) are not recognised on-device.</li>
                <li className="flex gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Unconfirmed sightings are marked NEEDS VERIFICATION rather than guessed.</li>
              </ul>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}