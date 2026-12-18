"use client";
import { useEffect, useState } from "react";
import { Card, Field, Notice, PageHeader, Pill, SectionHeader, Skeleton as Skel, Toggle } from "@/components/ui";
import { isNemotronEnabled, getNemotronKey, setNemotronEnabled, setNemotronKey } from "@/lib/nemotron";
import { isRecIndicatorEnabled, setRecIndicatorEnabled, isAutoObserveEnabled, setAutoObserveEnabled, getLocalEngine, setLocalEngine, getSuppressedLabels, unsuppressLabel, getMinConfidence, setMinConfidence, getOcrEnabled, setOcrEnabled, type LocalEngine } from "@/lib/settings";
import { getOwlStatus } from "@/lib/owlvit";
import { loadYolo, getYoloStatus, getYoloError, preloadYoloDeep, getYoloDeepStatus } from "@/lib/yolo";
import { loadFlorence, getFlorenceStatus, getFlorenceProgress, getFlorenceError, type FlorenceProgress } from "@/lib/florence";
import { resetConsent } from "@/components/ConsentGate";
import { getObjectCount, deleteAll, exportAll } from "@/lib/memory";
import { Settings, ShieldCheck, Download, Trash2, RotateCw, Camera, Sparkles, KeyRound, Zap, CheckCircle2, AlertTriangle, X, CircleCheck, Cpu } from "lucide-react";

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
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "memobutton-export.json";
    anchor.click();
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
    const ok = await loadFlorence((progress) => setFlProgress({ ...progress }));
    setFlStatus(getFlorenceStatus());
    setFlError(getFlorenceError());
    setOwlUiStatus(getOwlStatus());
    setSuppressed(getSuppressedLabels());
    setMinConf(getMinConfidence());
    setOcrOn(getOcrEnabled());
    if (ok) {
      setMessage("Florence-2 ready — it will describe the scene on the Live tab (works with any engine).");
      setTimeout(() => setMessage(null), 6000);
    }
    return ok;
  }

  async function handleApplyModels() {
    if ((localEngine === "florence" || localEngine === "ensemble") && getFlorenceStatus() !== "ready") {
      const ok = await handleLoadFlorence();
      if (!ok) return;
    }
    setFlStatus(getFlorenceStatus());
    if (localEngine === "yolo" && getYoloStatus() !== "ready") { setMessage("Loading YOLOv10-nano…"); await loadYolo(); }
    if (localEngine === "yolo" && getYoloDeepStatus() === "idle") { preloadYoloDeep(); }
    setMessage(`Applied: ${localEngine.toUpperCase()} · YOLO ${getYoloStatus()} · Deep ${getYoloDeepStatus()} · Florence ${getFlorenceStatus()} · Nemotron ${nemotronOn ? "ON" : "OFF"}`);
    setTimeout(() => setMessage(null), 7000);
  }

  function toggleRecIndicator(on: boolean) {
    setRecIndicator(on);
    setRecIndicatorEnabled(on);
  }

  function toggleAutoObserve(on: boolean) {
    setAutoObserve(on);
    setAutoObserveEnabled(on);
    setMessage(on ? "Auto-observe on — the camera will start recording automatically on the Live tab (you can pause at any time). Watch the indicator." : "Auto-observe off.");
    setTimeout(() => setMessage(null), 6000);
  }

  const engines = [
    { id: "yolo", title: "YOLOv10-nano", desc: "Default. ONNX Runtime in a Web Worker with WebGPU/WASM acceleration. mAP 38.5 on COCO vs ~23 for COCO-SSD, at roughly half the inference time. About 5 MB, cached after first load.", badge: "Default · fastest and most accurate" },
    { id: "coco", title: "TensorFlow COCO-SSD", desc: "Older but proven fallback. 80 common classes. Runs on the main thread, smaller download. Keep as the fallback for YOLO failures.", badge: "Fallback" },
    { id: "ensemble", title: "Combined", desc: "Runs COCO every cycle plus one heavy model per cycle in rotation (OWL-ViT / Florence-2 / Nemotron), merged by agreement. Load heavy models first. Slower but deepest.", badge: "Opt-in · combined" },
    { id: "florence", title: "Florence-2", desc: "Microsoft's vision-language model. Writes a real natural-language description of the scene, such as a brown dog looking at the camera. About 200 MB; load it below first. Once loaded it also captions the scene for any other engine.", badge: "Scene captions" },
    { id: "nemotron", title: "Nemotron VL 120B", desc: "Cloud, NVIDIA free API. Deepest scene and relationship reasoning. Needs your key; frames go to NVIDIA.", badge: "Deepest · opt-in" },
  ] as const;

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Settings"
        title="Control the assistant"
        description="Choose an AI engine, tune detection, and manage what stays on this device."
        icon={Settings}
        actions={
          <button type="button" onClick={handleApplyModels} className="btn btn-primary">
            <Zap className="h-4 w-4" aria-hidden="true" /> Apply models
          </button>
        }
      />

      {message && (
        <Notice tone="success" title="Settings updated">
          {message}
        </Notice>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(20rem,0.75fr)]">
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader
                eyebrow="AI engine"
                title="Which AI analyzes the camera?"
                description="The active engine is marked. Nemotron takes priority when enabled; local analysis remains the fallback."
              />
              <div className="mt-4 grid gap-3 sm:grid-cols-2" role="group" aria-label="AI engine options">
                {engines.map((engine) => {
                  const active = engine.id === "nemotron" ? nemotronOn : localEngine === engine.id;
                  return (
                    <button
                      key={engine.id}
                      type="button"
                      aria-pressed={active}
                      onClick={async () => {
                        if (engine.id === "nemotron") { toggleNemotron(!nemotronOn); return; }
                        setEngine(engine.id);
                        setLocalEngine(engine.id);
                        if (engine.id === "florence" && getFlorenceStatus() !== "ready") await handleLoadFlorence();
                        if (engine.id === "yolo" && getYoloStatus() !== "ready") { setMessage("Loading YOLOv10-nano…"); await loadYolo(); setMessage(getYoloStatus() === "ready" ? "YOLOv10-nano ready." : "YOLO failed to load — COCO-SSD fallback."); setTimeout(() => setMessage(null), 4000); }
                      }}
                      className={
                        "flex min-h-40 flex-col rounded-xl border p-4 text-left transition " +
                        (active
                          ? "border-[var(--accent)]/50 bg-[var(--accent)]/10 shadow-[0_0_0_1px_rgba(94,234,212,0.08)]"
                          : "border-[var(--line)] bg-white/[0.025] hover:border-[var(--line-strong)] hover:bg-white/[0.04]")
                      }
                    >
                      <span className="flex w-full items-start justify-between gap-3">
                        <span className="text-[var(--type-15)] font-bold">{engine.title}</span>
                        {active && <Pill tone="accent">Active</Pill>}
                      </span>
                      <span className="mt-2 flex-1 text-[var(--type-12)] leading-relaxed text-[var(--muted)]">{engine.desc}</span>
                      <span className="mt-3 eyebrow text-[var(--muted-2)]">{engine.badge}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[var(--line)] p-4 md:p-5">
              <SectionHeader
                eyebrow="Model manager"
                title="Local models"
                description="Florence-2 downloads once onto this device and stays cached. Keep this screen open until the download finishes."
                actions={
                  <Pill tone={flStatus === "ready" ? "good" : flStatus === "loading" ? "warn" : flStatus === "error" ? "bad" : "neutral"}>
                    {flStatus === "ready" ? "Ready" : flStatus === "loading" ? "Loading" : flStatus === "error" ? "Error" : "Not loaded"}
                  </Pill>
                }
              />
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button type="button" onClick={handleLoadFlorence} disabled={flStatus === "loading" || flStatus === "ready"} className="btn btn-primary">
                  <Zap className="h-4 w-4" aria-hidden="true" />
                  {flStatus === "loading" ? "Downloading" : flStatus === "ready" ? "Florence-2 loaded" : flStatus === "error" ? "Retry download" : "Download and load Florence-2 (about 200 MB)"}
                </button>
                <button type="button" onClick={handleApplyModels} className="btn btn-secondary">
                  <CircleCheck className="h-4 w-4" aria-hidden="true" /> Apply models now
                </button>
              </div>
              {flProgress && flStatus === "loading" && (
                <div className="mt-4">
                  <div className="progress-track" role="progressbar" aria-label="Florence-2 download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(2, Math.round((flProgress.progress ?? (flProgress.total ? flProgress.loaded / flProgress.total : 0)) * 100))}>
                    <div className="progress-fill" style={{ width: `${Math.max(2, Math.round((flProgress.progress ?? (flProgress.total ? flProgress.loaded / flProgress.total : 0)) * 100))}%` }} />
                  </div>
                  <p className="mt-2 truncate text-[var(--type-12)] text-[var(--muted)]">{flProgress.file} · {flProgress.status}</p>
                </div>
              )}
              {flError && <Notice tone="danger" className="mt-4">{flError}</Notice>}
              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[var(--line)] pt-4">
                <Pill tone="neutral">COCO-SSD · always ready</Pill>
                <Pill tone={flStatus === "ready" ? "good" : "neutral"}>Florence-2 · {flStatus}</Pill>
                <Pill tone={nemotronOn ? "accent" : "neutral"}>Nemotron · {nemotronOn ? "on" : "off"}</Pill>
                <Pill tone="neutral">OWL-ViT · {owlUiStatus}</Pill>
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader
                eyebrow="Detection tuning"
                title="Balance accuracy and speed"
                description="Keep a higher confidence threshold if the camera reports objects that are not really there."
              />

              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <div className="rounded-xl border border-[var(--line)] bg-white/[0.025] p-4">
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
                    onChange={(event) => { const value = Number(event.target.value); setMinConf(value); setMinConfidence(value); }}
                    className="range-control mt-3"
                  />
                  <p className="mt-2 text-[var(--type-12)] leading-relaxed text-[var(--muted-2)]">Raise it if you see false detections, such as a photograph being called a person.</p>
                </div>

                <div className="rounded-xl border border-[var(--line)] bg-white/[0.025] p-4">
                  <Toggle
                    id="ocr-toggle"
                    label="Allow OCR text scanning"
                    description="On-device and on demand through Scan text. The OCR engine downloads about 10 MB on first use, then stays cached."
                    checked={ocrOn}
                    onChange={(checked) => { setOcrOn(checked); setOcrEnabled(checked); }}
                  />
                  <button
                    type="button"
                    onClick={async () => { const { preloadOcr } = await import("@/lib/ocr"); const ok = await preloadOcr(); setMessage(ok ? "OCR engine loaded and ready." : "OCR engine failed to load — check connection and retry."); setTimeout(() => setMessage(null), 5000); }}
                    className="btn btn-secondary mt-3"
                  >
                    Load OCR engine now
                  </button>
                </div>
              </div>

              <div className="mt-5 border-t border-[var(--line)] pt-4">
                <p className="text-[var(--type-13)] font-bold">Hidden labels</p>
                <p className="mt-1 text-[var(--type-12)] leading-relaxed text-[var(--muted-2)]">False detections you hid on the Live tab. Select a label to allow it again.</p>
                {suppressed.length === 0 ? (
                  <p className="mt-3 text-[var(--type-13)] text-[var(--muted)]">None hidden. Tap an object label on the Live tab to hide it.</p>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {suppressed.map((label) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => { unsuppressLabel(label); setSuppressed(getSuppressedLabels()); }}
                        className="chip hover:!border-red-900 hover:!text-red-300"
                        title="Allow this label again"
                        aria-label={`Allow ${label} again`}
                      >
                        {label} <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader
                eyebrow="Cloud opt-in"
                title="Nemotron AI vision"
                description="Optional scene understanding through NVIDIA's free API."
              />
              <div className="mt-4 border-t border-[var(--line)] pt-4">
                <Toggle
                  id="nemotron-toggle"
                  label="Use Nemotron when analyzing frames"
                  description="When enabled, camera frames are sent to NVIDIA's free API. Your key stays in this browser."
                  checked={nemotronOn}
                  onChange={toggleNemotron}
                />
              </div>

              <Notice tone="warning" title="Cloud processing warning" className="mt-4">
                When enabled, camera frames WILL be sent to NVIDIA's free API. This includes frames you shoot, not your whole session. Disable this any time.
              </Notice>

              <div className="mt-4">
                <Field label="NVIDIA API key" htmlFor="nemotron-key" hint="Get a free key from build.nvidia.com under API keys. COCO-SSD continues as fallback if the key is missing, rate-limited, or the network fails.">
                  <div className="flex gap-2">
                    <div className="relative min-w-0 flex-1">
                      <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden="true" />
                      <input
                        id="nemotron-key"
                        type="password"
                        value={keyInput}
                        onChange={(event) => setKeyInput(event.target.value)}
                        placeholder="Paste your NVIDIA API key"
                        className="input pl-9"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                    <button type="button" onClick={saveKey} className="btn btn-secondary" aria-label="Save NVIDIA API key">
                      {keySaved ? <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" /> : "Save"}
                    </button>
                  </div>
                </Field>
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader eyebrow="Camera" title="Capture behavior" />
              <div className="mt-4 space-y-1 border-t border-[var(--line)] pt-2">
                <Toggle
                  id="rec-indicator-toggle"
                  label="Visible camera-active indicator"
                  description="Shows a recording marker whenever the camera is active."
                  checked={recIndicator}
                  onChange={toggleRecIndicator}
                />
                <hr className="divider" />
                <Toggle
                  id="auto-observe-toggle"
                  label="Auto-start observation on Live tab"
                  description="Starts observation automatically when consent is already granted."
                  checked={autoObserve}
                  onChange={toggleAutoObserve}
                />
              </div>
              <button type="button" onClick={() => { resetConsent(); setMessage("Consent reset — the app will ask again before the next camera start."); setTimeout(() => setMessage(null), 5000); }} className="btn btn-ghost mt-4">
                Reset camera consent
              </button>
              <p className="mt-3 border-t border-[var(--line)] pt-4 text-[var(--type-12)] leading-relaxed text-[var(--muted-2)]">Live camera requires HTTPS or localhost on a phone. Camera errors appear on-screen with a fix suggestion.</p>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader eyebrow="Privacy" title="What leaves this device" />
              <ul className="mt-4 space-y-3 border-t border-[var(--line)] pt-4 text-[var(--type-13)] leading-relaxed text-[var(--muted)]">
                <li className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--green)]" aria-hidden="true" /><span>Camera frames are analyzed on-device by default with COCO-SSD.</span></li>
                <li className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--green)]" aria-hidden="true" /><span>With Nemotron enabled, frames go to NVIDIA's free API as an explicit opt-in.</span></li>
                <li className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--green)]" aria-hidden="true" /><span>Memory stays in this browser's IndexedDB.</span></li>
                <li className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--green)]" aria-hidden="true" /><span>No audio recording, telemetry, or accounts.</span></li>
                <li className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--green)]" aria-hidden="true" /><span>Consent is required before recording other people; pause before sharing space.</span></li>
              </ul>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader
                eyebrow="Storage"
                title="Saved memory"
                description={count === null ? undefined : `${count} object${count === 1 ? "" : "s"} stored on this device`}
              />
              {count === null && (
                <div className="mt-3" aria-label="Loading object count">
                  <Skel className="h-4 w-44" />
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
                <button type="button" onClick={handleRefresh} className="btn btn-secondary">
                  <RotateCw className="h-4 w-4" aria-hidden="true" /> Refresh
                </button>
                <button type="button" onClick={handleExport} className="btn btn-secondary">
                  <Download className="h-4 w-4" aria-hidden="true" /> Export JSON
                </button>
                {!confirmDelete ? (
                  <button type="button" onClick={() => setConfirmDelete(true)} className="btn btn-danger-quiet">
                    <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete all
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={handleDelete} className="btn btn-danger">
                      <Trash2 className="h-4 w-4" aria-hidden="true" /> Confirm delete
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(false)} className="btn btn-ghost">Cancel</button>
                  </>
                )}
              </div>
              {confirmDelete && (
                <Notice tone="danger" title="Delete every saved memory" className="mt-3">
                  This permanently removes all objects and sighting history from this browser.
                </Notice>
              )}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="p-4 md:p-5">
              <SectionHeader eyebrow="Honest scope" title="What this prototype can do" />
              <ul className="mt-4 space-y-3 border-t border-[var(--line)] pt-4 text-[var(--type-13)] leading-relaxed text-[var(--muted)]">
                <li className="flex items-start gap-2"><Cpu className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted-2)]" aria-hidden="true" /><span>Local COCO-SSD recognizes common objects. Scene categories are useful heuristics, not laboratory measurements.</span></li>
                <li className="flex items-start gap-2"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted-2)]" aria-hidden="true" /><span>Opt-in Nemotron vision provides richer scenes, broader object labels, and frame-level confidence.</span></li>
                <li className="flex items-start gap-2"><Camera className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted-2)]" aria-hidden="true" /><span>Memory is local, persistent, and verifiable. The app does not claim GPS or current-location knowledge.</span></li>
                <li className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted-2)]" aria-hidden="true" /><span>This is a personal memory assistant prototype, not a scientific instrument.</span></li>
              </ul>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
