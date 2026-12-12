"use client";
import { useEffect, useRef, useState } from "react";
import { startCamera, stopCamera, pauseCamera, resumeCamera, attachVideo, onCameraState, type CameraState } from "@/lib/camera";
import { startObservation, stopObservation, type AnalysisResult } from "@/lib/analysis";
import Overlay from "@/components/Overlay";
import SceneCard from "@/components/SceneCard";
import CameraIndicator from "@/components/CameraIndicator";
import ConsentGate from "@/components/ConsentGate";
import { Pill, StatusDot } from "@/components/ui";
import { ScanEye, Play, Square, Activity, Camera as CameraIcon, Loader2, Sparkles, Brain, AlertCircle } from "lucide-react";
import { getModelName } from "@/lib/detect";
import { isAutoObserveEnabled } from "@/lib/settings";
import { hasConsent } from "@/components/ConsentGate";

export default function AnalysisPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cam, setCam] = useState<CameraState>({ status: "idle", facing: "rear", resolution: null, fps: null, error: null, active: false });
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [observing, setObserving] = useState(false);
  const [starting, setStarting] = useState(false);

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

  async function handleStart() {
    setStarting(true);
    try {
      await startCamera("rear");
      startObservation((r) => setAnalysis(r));
      setObserving(true);
    } catch {
      // error surfaced through cam state
    } finally {
      setStarting(false);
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
    resumeCamera();
    setObserving(true);
    startObservation((r) => setAnalysis(r));
  }

  const isActive = cam.status === "active";
  const isPaused = cam.status === "paused";
  const isCloud = analysis?.ai === "nemotron";
  const tfModel = getModelName();
  const drift = analysis?.motion?.viewpointDrift;
  const motion = analysis?.motion?.motion ?? 0;

  return (
    <ConsentGate>
      <CameraIndicator />
      <header className="mb-4 flex items-center gap-3 md:mb-6">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] md:h-14 md:w-14">
          <ScanEye className="h-5 w-5 text-[var(--accent)] md:h-6 md:w-6" aria-hidden />
        </div>
        <div>
          <h1 className="text-xl font-black tracking-tight md:text-2xl">Live analysis</h1>
          <p className="text-xs text-[var(--muted)] md:text-sm">AI object + scene understanding</p>
        </div>
        <div className="ml-auto">
          <Pill tone={isCloud ? "accent" : "neutral"} className="text-[11px] md:text-xs">
            {isCloud ? <Sparkles className="h-3 w-3" /> : <Brain className="h-3 w-3" />}
            {isCloud ? "Nemotron AI" : `TensorFlow · ${tfModel.replace("_", " ")}`}
          </Pill>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-2 md:gap-6 lg:grid-cols-[1.35fr_1fr]">
        {/* video + controls */}
        <div className="space-y-3">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-black shadow-2xl shadow-black/50">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 h-full w-full object-cover"
              style={{ transform: cam.facing === "front" ? "scaleX(-1)" : undefined }}
            />
            {observing && analysis && <Overlay objects={analysis.objects} frameRef={videoRef} />}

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
              <span className="text-[10px] font-bold tracking-widest text-white">{observing ? "OBSERVING" : "IDLE"}</span>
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
          {analysis?.quality && !analysis.quality.sharp && !drift && (
            <p className="flex items-center gap-2 rounded-xl border border-amber-900/50 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-300">
              <StatusDot tone="amber" /> Frame too blurry — detection paused until the camera stabilizes.
            </p>
          )}
        </div>

        {/* scene side */}
        <div className="space-y-3">
          <div className="card p-4 md:p-5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Motion</p>
            <div className="mt-3 flex items-end gap-1.5 h-16" aria-label={`Motion ${Math.round(motion * 100)}%`}>
              {Array.from({ length: 12 }).map((_, i) => {
                const level = Math.min(1, Math.max(0.08, motion + (i % 3) * 0.12));
                return <div key={i} className="flex-1 rounded-sm transition-all" style={{ height: `${Math.round(level * 100)}%`, background: level > 0.35 ? "#fbbf24" : "var(--accent)", opacity: level > 0.35 ? 1 : 0.75 }} />;
              })}
            </div>
            <p className="mt-2 text-xs font-semibold">{drift ? "Camera moving — paused" : motion > 0.2 ? "Slight movement — detecting" : "Stable"} <span className="text-[var(--muted)]">· {Math.round(motion * 100)}%</span></p>
          </div>

          {analysis && <SceneCard scene={analysis.scene} relationships={analysis.relationships} ai={isCloud ? "nemotron" : "local"} description={analysis.description} />}

          <div className="card p-4 md:p-5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Detected</p>
            {analysis && analysis.objects.length > 0 ? (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {analysis.objects.slice(0, 10).map((o, i) => (
                  <li key={i} className="chip">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: o.confidence >= 0.8 ? "var(--accent)" : o.confidence >= 0.5 ? "#fbbf24" : "#8b93a7" }} />
                    {o.label} <span className="text-[var(--muted-2)]">{Math.round(o.confidence * 100)}%</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-[var(--muted)]">No objects yet — point at your surroundings.</p>
            )}
          </div>
        </div>
      </div>
    </ConsentGate>
  );
}
