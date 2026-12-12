"use client";
import { useEffect, useRef, useState } from "react";
import { startCamera, stopCamera, pauseCamera, resumeCamera, switchFacing, captureFrame, attachVideo, onCameraState, type CameraState } from "@/lib/camera";
import { Camera as CameraIcon, Pause, Play, SwitchCamera, Aperture, Loader2 } from "lucide-react";
import { StatusDot } from "./ui";

export default function CameraFeed() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<CameraState>({
    status: "idle", facing: "rear", resolution: null, fps: null, error: null, active: false,
  });
  const [captured, setCaptured] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const unsub = onCameraState(setState);
    return unsub;
  }, []);

  useEffect(() => {
    if (videoRef.current) attachVideo(videoRef.current);
  }, []);

  async function handleStart(facing?: "front" | "rear") {
    setBusy(true);
    try {
      await startCamera(facing ?? state.facing);
    } catch {
      // error surfaced through state
    } finally {
      setBusy(false);
    }
  }

  function handlePause() { pauseCamera(); }
  function handleResume() { resumeCamera(); }

  async function handleSwitch() {
    setBusy(true);
    try {
      const next = state.facing === "rear" ? "front" : "rear";
      await switchFacing(next as "front" | "rear");
    } catch {
      // surfaced via state
    } finally {
      setBusy(false);
    }
  }

  function handleCapture() {
    const canvas = captureFrame();
    if (canvas) {
      canvas.toBlob((blob) => {
        if (blob) setCaptured(URL.createObjectURL(blob));
      }, "image/jpeg", 0.9);
    }
  }

  const isActive = state.status === "active";
  const isPaused = state.status === "paused";
  const isStarting = state.status === "starting";

  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-black shadow-2xl shadow-black/50">
      <div className="relative aspect-[4/3] w-full">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 h-full w-full object-cover"
          style={{ transform: state.facing === "front" ? "scaleX(-1)" : undefined }}
        />
        {!isActive && !isPaused && !isStarting && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-center px-6">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)]">
              <CameraIcon className="h-8 w-8 text-[var(--muted)]" aria-hidden />
            </div>
            <p className="text-sm font-semibold text-[var(--text)]">Camera is off</p>
            {state.error && <p className="text-xs leading-relaxed text-red-300">{state.error}</p>}
          </div>
        )}
        {isPaused && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <span className="rounded-full bg-black/75 px-5 py-2 text-xs font-bold tracking-[0.3em] text-amber-300">PAUSED</span>
          </div>
        )}
        {isStarting && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
          </div>
        )}
        {isActive && (
          <div className="absolute right-3 top-3 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 backdrop-blur">
            <span className="rec-dot h-2 w-2 rounded-full bg-red-400" />
            <span className="text-[10px] font-bold tracking-widest text-white">REC</span>
          </div>
        )}
        {captured && (
          <div className="absolute left-3 bottom-3 w-24 overflow-hidden rounded-lg border border-[var(--line-strong)] bg-black/80">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={captured} alt="Captured frame" className="h-auto w-full" />
            <button onClick={() => setCaptured(null)} className="w-full bg-black/70 px-1 py-0.5 text-[10px] text-white">
              close
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-[var(--line)] bg-[var(--panel)] px-4 py-2.5">
        <span className="chip">
          <StatusDot tone={isActive ? "green" : isPaused ? "amber" : "gray"} />
          {state.status.toUpperCase()}
        </span>
        <span className="chip">
          {state.facing.toUpperCase()}
          {state.resolution ? ` · ${state.resolution.width}×${state.resolution.height}` : ""}
        </span>
      </div>

      <div className="flex items-center gap-2 border-t border-[var(--line)] bg-[var(--panel-2)] p-2.5">
        {!isActive && !isStarting && (
          <button onClick={() => handleStart()} disabled={busy} className="btn btn-primary flex-1">
            <Play className="h-4 w-4" /> Start camera
          </button>
        )}
        {isActive && (
          <button onClick={handlePause} className="btn btn-secondary flex-1 !text-amber-300" style={{ background: "rgba(251,191,36,0.12)", borderColor: "rgba(251,191,36,0.3)" }}>
            <Pause className="h-4 w-4" /> Pause
          </button>
        )}
        {isPaused && (
          <button onClick={handleResume} className="btn flex-1" style={{ background: "rgba(52,211,153,0.14)", color: "#34d399", borderColor: "rgba(52,211,153,0.3)" }}>
            <Play className="h-4 w-4" /> Resume
          </button>
        )}
        <button onClick={handleSwitch} disabled={busy} className="btn btn-secondary !px-3.5" aria-label="Switch camera">
          <SwitchCamera className="h-5 w-5" />
        </button>
        <button onClick={handleCapture} disabled={!isActive} className="btn btn-secondary !px-3.5" aria-label="Capture frame">
          <Aperture className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
