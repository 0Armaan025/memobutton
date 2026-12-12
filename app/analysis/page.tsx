"use client";
import { useEffect, useRef, useState } from "react";
import { startCamera, stopCamera, pauseCamera, resumeCamera, attachVideo, onCameraState, type CameraState } from "@/lib/camera";
import { startObservation, stopObservation, type AnalysisResult } from "@/lib/analysis";
import Overlay from "@/components/Overlay";
import SceneCard from "@/components/SceneCard";
import Nav from "@/components/Nav";
import CameraIndicator from "@/components/CameraIndicator";
import ConsentGate from "@/components/ConsentGate";
import { EmptyState, Pill, StatusDot } from "@/components/ui";
import { ScanEye, Play, Square, Activity, Camera as CameraIcon, Loader2, Sparkles, Brain } from "lucide-react";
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

  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-24 pt-5">
      <CameraIndicator />
      <ConsentGate>
      <header className="mb-4 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)]">
          <ScanEye className="h-5 w-5 text-[var(--accent)]" aria-hidden />
        </div>
        <div>
          <h1 className="text-xl font-black tracking-tight">Live analysis</h1>
          <p className="text-xs text-[var(--muted)]">AI object + scene understanding</p>
        </div>
        <div className="ml-auto">
          <Pill tone={isCloud ? "accent" : "neutral"}>
            {isCloud ? <Sparkles className="h-3 w-3" /> : <Brain className="h-3 w-3" />}
            {isCloud ? "Nemotron AI" : `TensorFlow · ${tfModel.replace("_", " ")}`}
          </Pill>
        </div>
      </header>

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
            <CameraIcon className="h-10 w-10 text-[var(--muted)]" aria-hidden />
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

        <div className="absolute bottom-3 right-3 flex items-center gap-2 rounded-full bg-black/75 px-3.5 py-1.5 backdrop-blur">
          <Activity className="h-3 w-3 text-[var(--accent)]" />
          <span className="text-[10px] font-bold tracking-widest text-white">{observing ? "OBSERVING" : "IDLE"}</span>
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        {!observing && !isPaused && (
          <button onClick={handleStart} disabled={starting} className="btn btn-primary flex-1">
            {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Start analysis
          </button>
        )}
        {observing && (
          <button onClick={handleStop} className="btn btn-secondary flex-1 !text-red-300" style={{ background: "rgba(248,113,113,0.1)", borderColor: "rgba(248,113,113,0.25)" }}>
            <Square className="h-4 w-4" /> Stop
          </button>
        )}
        {isPaused && (
          <button onClick={handleResume} className="btn flex-1" style={{ background: "rgba(52,211,153,0.14)", color: "#34d399", borderColor: "rgba(52,211,153,0.3)" }}>
            <Play className="h-4 w-4" /> Resume
          </button>
        )}
        {!isPaused && !observing && cam.status === "active" && (
          <button onClick={handlePause} className="btn flex-1" style={{ background: "rgba(251,191,36,0.12)", color: "#fbbf24", borderColor: "rgba(251,191,36,0.25)" }}>
            Pause observation
          </button>
        )}
      </div>

      {analysis?.status === "error" && (
        <p className="mt-3 rounded-xl border border-red-900/50 bg-red-950/40 px-4 py-2.5 text-xs text-red-300">
          Analysis error: {analysis.error ?? "unknown"} — memory still updates on sharp frames.
        </p>
      )}
      {analysis?.quality && !analysis.quality.sharp && (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-amber-900/50 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-300">
          <StatusDot tone="amber" /> Frame too blurry — detection paused until the camera stabilizes.
        </p>
      )}

      {analysis && <div className="mt-3"><SceneCard scene={analysis.scene} relationships={analysis.relationships} ai={isCloud ? "nemotron" : "local"} description={analysis.description} /></div>}

      </ConsentGate>

      <Nav />
    </main>
  );
}
