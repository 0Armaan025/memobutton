"use client";
import { useEffect, useRef, useState } from "react";
import { startCamera, stopCamera, pauseCamera, resumeCamera, attachVideo, onCameraState, type CameraState } from "@/lib/camera";
import { startObservation, stopObservation, getLatestAnalysis, type AnalysisResult } from "@/lib/analysis";
import Overlay from "@/components/Overlay";
import SceneCard from "@/components/SceneCard";
import Nav from "@/components/Nav";
import CameraIndicator from "@/components/CameraIndicator";
import { ScanEye, Play, Square, Activity, Camera as CameraIcon } from "lucide-react";

export default function AnalysisPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cam, setCam] = useState<CameraState>({ status: "idle", facing: "rear", resolution: null, fps: null, error: null, active: false });
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [observing, setObserving] = useState(false);

  useEffect(() => {
    const unsub = onCameraState(setCam);
    return unsub;
  }, []);

  useEffect(() => {
    if (videoRef.current) attachVideo(videoRef.current);
  }, []);

  useEffect(() => {
    return () => {
      stopObservation();
    };
  }, []);

  async function handleStart() {
    try {
      await startCamera("rear");
      startObservation((r) => setAnalysis(r));
      setObserving(true);
    } catch {
      // error surfaced through cam state
    }
  }

  function handleStop() {
    stopObservation();
    stopCamera();
    setObserving(false);
  }

  function handlePause() {
    if (observing) {
      stopObservation();
      setObserving(false);
    }
    pauseCamera();
  }

  function handleResume() {
    resumeCamera();
    setObserving(true);
    startObservation((r) => setAnalysis(r));
  }

  const isActive = cam.status === "active";
  const isPaused = cam.status === "paused";

  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-24 pt-4">
      <CameraIndicator />
      <header className="mb-4 flex items-center gap-3">
        <ScanEye className="h-6 w-6 text-[var(--accent)]" aria-hidden />
        <div>
          <h1 className="text-xl font-black tracking-tight">Live analysis</h1>
          <p className="text-xs text-[var(--muted)]">Objects and scene — processed on-device</p>
        </div>
      </header>

      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-black">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 h-full w-full object-cover"
          style={{ transform: cam.facing === "front" ? "scaleX(-1)" : undefined }}
        />
        {observing && analysis && <Overlay objects={analysis.objects} frameRef={videoRef} />}
        {!isActive && !isPaused && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-center px-6">
            <CameraIcon className="h-10 w-10 text-[var(--muted)]" aria-hidden />
            <p className="text-sm text-[var(--muted)]">Camera is off</p>
            {cam.error && <p className="text-xs text-red-300">{cam.error}</p>}
          </div>
        )}
        {isPaused && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <p className="rounded-full bg-black/70 px-4 py-2 text-xs font-semibold tracking-widest text-[var(--accent)]">PAUSED</p>
          </div>
        )}
        <div className="absolute bottom-2 right-2 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-[10px] text-white">
          <Activity className="h-3 w-3" />
          {observing ? "Observing" : "Idle"}
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        {!observing && !isPaused && cam.status === "idle" && (
          <button onClick={handleStart} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[#0b0d12]">
            <Play className="h-4 w-4" /> Start analysis
          </button>
        )}
        {observing && (
          <button onClick={handleStop} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-3 text-sm font-bold text-white">
            <Square className="h-4 w-4" /> Stop
          </button>
        )}
        {isPaused && (
          <button onClick={handleResume} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500/90 px-4 py-3 text-sm font-bold text-[#0b0d12]">
            <Play className="h-4 w-4" /> Resume
          </button>
        )}
        {!isPaused && !observing && cam.status === "active" && (
          <button onClick={handlePause} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-amber-500/80 px-4 py-3 text-sm font-bold text-[#0b0d12]">
            Pause observation
          </button>
        )}
      </div>

      {analysis?.status === "error" && (
        <p className="mt-3 rounded-lg border border-red-900/50 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          Analysis error: {analysis.error ?? "unknown"} — memory still updates on sharp frames.
        </p>
      )}

      {analysis?.quality && !analysis.quality.sharp && (
        <p className="mt-3 rounded-lg border border-amber-900/50 bg-amber-950/40 px-3 py-2 text-xs text-amber-300">
          Frame too blurry — detection paused until the camera stabilizes.
        </p>
      )}

      {analysis && <div className="mt-3"><SceneCard scene={analysis.scene} relationships={analysis.relationships} /></div>}

      <Nav />
    </main>
  );
}
