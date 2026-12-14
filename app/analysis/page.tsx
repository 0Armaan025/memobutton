"use client";
import { useEffect, useRef, useState } from "react";
import { startCamera, startCameraAuto, stopCamera, pauseCamera, resumeCamera, attachVideo, onCameraState, type CameraState } from "@/lib/camera";
import { startObservation, stopObservation, type AnalysisResult } from "@/lib/analysis";
import Overlay from "@/components/Overlay";
import SceneCard from "@/components/SceneCard";
import RoomReportCard from "@/components/RoomReportCard";
import CameraIndicator from "@/components/CameraIndicator";
import ConsentGate from "@/components/ConsentGate";
import { Pill, StatusDot } from "@/components/ui";
import { ScanEye, Play, Square, Activity, Camera as CameraIcon, Loader2, Sparkles, Brain, AlertCircle } from "lucide-react";
import { getModelName } from "@/lib/detect";
import { isAutoObserveEnabled } from "@/lib/settings";
import { hasConsent } from "@/components/ConsentGate";
import { suppressLabel, getOcrEnabled } from "@/lib/settings";
import { recognizeText } from "@/lib/ocr";
import { releaseCanvas } from "@/lib/frameLifecycle";
import { captureFrame } from "@/lib/camera";

export default function AnalysisPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cam, setCam] = useState<CameraState>({ status: "idle", facing: "rear", resolution: null, fps: null, error: null, active: false });
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [observing, setObserving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [ocrTextLocal, setOcrTextLocal] = useState<string | undefined>(undefined);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);
  const lastUiRef = useRef(0);
  const pushAnalysis = (r: AnalysisResult) => {
    const n = Date.now();
    if (n - lastUiRef.current >= 600) { lastUiRef.current = n; setAnalysis(r); }
  };

  useEffect(() => {
    const unsub = onCameraState(setCam);
    return unsub;
  }, []);

  useEffect(() => {
    if (videoRef.current) attachVideo(videoRef.current);
  }, []);

  useEffect(() => {
    return () => { stopObservation(); };
  }, []);

  // auto-start observation if the user opted in (and consent is granted)
  useEffect(() => {
    if (isAutoObserveEnabled() && hasConsent() && !observing) {
      handleStart();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // If the camera is already running (e.g. started on the dashboard), resume
  // observation here instead of forcing a restart.
  useEffect(() => {
    if (cam.status === "active" && hasConsent() && !observing) {
      startObservation(pushAnalysis);
      setObserving(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cam.status]);

  async function handleStart() {
    if (!hasConsent()) {
      setNotice("Accept the consent above first, then press Start analysis.");
      return;
    }
    setNotice(null);
    setStarting(true);
    try {
      let savedMode: string | null = null;
      try { savedMode = localStorage.getItem("memobutton:camera-mode"); } catch {}
      if (savedMode === "front" || savedMode === "rear") await startCamera(savedMode);
      else await startCameraAuto();
      startObservation(pushAnalysis);
      setObserving(true);
    } catch {
      // error surfaced through cam state
    } finally {
      setStarting(false);
    }
  }

  async function handleScanText() {
    if (!hasConsent()) { setNotice("Accept the consent above first, then scan text."); return; }
    if (!getOcrEnabled()) { setNotice("OCR is off — enable it in Settings → Detection tuning."); return; }
    if (ocrBusy) return;
    const c = captureFrame(1024, 576);
    if (!c) { setNotice("Camera is off — start analysis first, then scan text."); return; }
    setOcrBusy(true);
    try {
      const res = await recognizeText(c);
      setOcrTextLocal(res.text || "");
      if (res.status === "error") setNotice(`OCR failed: ${res.error ?? "unknown error"}`);
    } finally {
      releaseCanvas(c);
      setOcrBusy(false);
    }
  }

  function handleStop() {
    stopObservation();
    stopCamera();
    setObserving(false);
  }

  function handlePause() {
    stopObservation();
    setObserving(false);
    pauseCamera();
  }

  function handleResume() {
    if (!hasConsent()) {
      setNotice("Accept the consent above first, then resume.");
      return;
    }
    resumeCamera();
    setObserving(true);
    startObservation(pushAnalysis);
  }

  const isActive = cam.status === "active";
  const isPaused = cam.status === "paused";
  const isCloud = analysis?.ai === "nemotron";
  const isOwl = analysis?.ai === "owlvit" || analysis?.ai === "florence" || analysis?.ai === "ensemble";
  const tfModel = getModelName();
  const motion = analysis?.motion?.motion ?? 0;
  const drift = motion >= 0.85;

  return (
    <ConsentGate>
      <CameraIndicator />
      <header className="mb-4 flex flex-wrap items-center gap-3 md:mb-6">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] md:h-14 md:w-14">
          <ScanEye className="h-5 w-5 shrink-0 text-[var(--accent)] md:h-6 md:w-6" aria-hidden />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-black tracking-tight md:text-2xl">Live analysis</h1>
          <p className="truncate text-xs text-[var(--muted)] md:text-sm">AI object + scene understanding</p>
        </div>
        <div className="ml-auto">
          <Pill tone={isCloud || isOwl ? "accent" : "neutral"} className="text-[11px] md:text-xs">
            {isCloud ? <Sparkles className="h-3 w-3" /> : <Brain className="h-3 w-3" />}
            {analysis?.engineLabel ?? (isCloud ? "Nemotron AI" : `TensorFlow · ${tfModel.replace("_", " ")}`)}
          </Pill>
        </div>
      </header>

      <div className="grid gap-4 lg:gap-6 xl:grid-cols-[1.35fr_1fr]">
        {/* video + controls */}
        <div className="space-y-3">
          <div
            className="relative w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-black shadow-2xl shadow-black/50"
            style={{ aspectRatio: aspectRatio ?? "16 / 9" }}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth > 0 && v.videoHeight > 0) setAspectRatio(v.videoWidth / v.videoHeight);
              }}
              className="absolute inset-0 h-full w-full object-cover"
              style={{ transform: cam.facing === "front" ? "scaleX(-1)" : undefined }}
            />
            {observing && analysis && <Overlay objects={analysis.objects} frameW={analysis.frameW} frameH={analysis.frameH} />}

            {!isActive && !isPaused && !starting && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-center px-6">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)]">
                  <CameraIcon className="h-8 w-8 text-[var(--muted)]" aria-hidden />
                </div>
                <p className="text-sm font-semibold text-[var(--text)]">Camera is off</p>
                {cam.error && <p className="text-xs leading-relaxed text-red-300">{cam.error}</p>}
              </div>
            )}
            {isPaused && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                <span className="rounded-full bg-black/75 px-5 py-2 text-xs font-bold tracking-[0.3em] text-amber-300">PAUSED</span>
              </div>
            )}
            {starting && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" />
              </div>
            )}

            {drift && (
              <div className="pointer-events-none absolute left-3 top-3 max-w-[75%] rounded-xl border border-amber-900/50 bg-black/80 px-3 py-2 backdrop-blur">
                <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300">Camera moving</p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-amber-100/80">Hold still — detection paused until the frame stabilizes.</p>
              </div>
            )}

            <div className="absolute bottom-3 right-3 flex items-center gap-2 rounded-full bg-black/75 px-3.5 py-1.5 backdrop-blur">
              <Activity className="h-3 w-3 text-[var(--accent)]" />
              <span className="text-[10px] font-bold tracking-widest text-white">{analysis?.busy ? "ANALYZING…" : observing ? "OBSERVING" : "IDLE"}</span>
            </div>
          </div>

          {/* controls */}
          <div className="flex flex-wrap gap-2">
            {!observing && !isPaused && (
              <button onClick={handleStart} disabled={starting} className="btn btn-primary flex-1 min-w-[180px]">
                {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Start analysis
              </button>
            )}
            {observing && (
              <button onClick={handleStop} className="btn flex-1 min-w-[140px] text-red-300" style={{ background: "rgba(248,113,113,0.1)", borderColor: "rgba(248,113,113,0.25)" }}>
                <Square className="h-4 w-4" /> Stop
              </button>
            )}
            {isPaused && (
              <button onClick={handleResume} className="btn flex-1 min-w-[140px]" style={{ background: "rgba(52,211,153,0.14)", color: "#34d399", borderColor: "rgba(52,211,153,0.3)" }}>
                <Play className="h-4 w-4" /> Resume
              </button>
            )}
            {!isPaused && !observing && cam.status === "active" && (
              <button onClick={handlePause} className="btn flex-1 min-w-[140px]" style={{ background: "rgba(251,191,36,0.12)", color: "#fbbf24", borderColor: "rgba(251,191,36,0.25)" }}>
                Pause observation
              </button>
            )}
          </div>

          {analysis?.status === "error" && (
            <p className="flex items-start gap-2 rounded-xl border border-red-900/50 bg-red-950/40 px-4 py-2.5 text-xs text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              Analysis error: {analysis.error ?? "unknown"} — memory still updates on sharp frames.
            </p>
          )}
          {analysis?.enhanced && (
            <p className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-2.5 text-xs text-[var(--accent)]">
              <StatusDot tone="accent" /> Frame was shaky — enhanced (unsharp mask) before analysis.
            </p>
          )}
          {analysis?.quality && analysis.quality.laplacianVariance < 12 && !drift && (
            <p className="flex items-center gap-2 rounded-xl border border-amber-900/50 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-300">
              <StatusDot tone="amber" /> Frame too blurry even after enhancement — hold steadier for a clearer shot.
            </p>
          )}
        </div>

        {/* scene side */}
        <div className="space-y-3">
          <div className="card p-4 md:p-5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Frame stats</p>
            {(() => {
              const q = analysis?.quality;
              const rows = [
                { label: "Sharpness", value: q ? Math.round(q.score * 100) : 0, tone: "var(--accent)" },
                { label: "Motion", value: Math.round(motion * 100), tone: motion >= 0.35 ? "#fbbf24" : "var(--accent)" },
                { label: "Brightness", value: q ? Math.round((q.brightness / 255) * 100) : 0, tone: "#818cf8" },
              ];
              return (
                <div className="mt-3 space-y-2.5">
                  {rows.map((row) => (
                    <div key={row.label}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[var(--muted)]">{row.label}</span>
                        <span className="font-bold">{row.value}%</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--panel-3)]">
                        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(2, Math.min(100, row.value))}%`, background: row.tone }} />
                      </div>
                    </div>
                  ))}
                  <p className="pt-1 text-[11px] text-[var(--muted)]">
                    {analysis ? `${analysis.objects.length} objects · ${analysis.frameW}×${analysis.frameH} frame · updated ${new Date(analysis.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}` : "Start analysis to see live frame stats."}
                  </p>
                </div>
              );
            })()}
          </div>

          {notice && <p className="mt-3 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-2.5 text-xs text-[var(--accent)]">{notice}</p>}

      {analysis && <SceneCard
            scene={analysis.scene}
            relationships={analysis.relationships}
            ai={analysis.ai}
            engineLabel={analysis.engineLabel}
            description={analysis.description}
            composites={analysis.composites}
            objects={analysis.objects}
            ocrText={ocrTextLocal ?? analysis.ocrText}
            ocrWords={ocrTextLocal ? ocrTextLocal.split(/\s+/).filter(Boolean).length : analysis.ocrWords}
            ocrBusy={ocrBusy}
            onScanText={handleScanText}
            onReportFalse={(label) => {
              suppressLabel(label);
              setNotice(`Hidden "${label}" — it will no longer be detected. Undo in Settings.`);
              setTimeout(() => setNotice(null), 5000);
            }}
          />}

          {analysis && (
            <RoomReportCard
              objects={analysis.objects}
              relationships={analysis.relationships}
              frameW={analysis.frameW}
              frameH={analysis.frameH}
            />
          )}

        </div>
      </div>
    </ConsentGate>
  );
}
