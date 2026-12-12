"use client";
import { useEffect, useRef, useState } from "react";
import { startCamera, stopCamera, pauseCamera, resumeCamera, switchFacing, captureFrame, attachVideo, onCameraState, type CameraState } from "@/lib/camera";
import { Camera as CameraIcon, Pause, Play, SwitchCamera, Aperture } from "lucide-react";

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

  function handlePause() {
    pauseCamera();
  }

  function handleResume() {
    resumeCamera();
  }

  async function handleSwitch() {
    setBusy(true);
    try {
      const next = state.facing === "rear" ? "front" : "rear";
      await switchFacing(next as "front" | "rear");
    } catch (e: any) {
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

  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-black">
      <div className="relative aspect-[4/3] w-full">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 h-full w-full object-cover"
          style={{ transform: state.facing === "front" ? "scaleX(-1)" : undefined }}
        />
        {!isActive && !isPaused && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-center px-6">
            <CameraIcon className="h-10 w-10 text-[var(--muted)]" aria-hidden />
            <p className="text-sm text-[var(--muted)]">Camera is off</p>
            {state.error && <p className="text-xs text-red-300">{state.error}</p>}
          </div>
        )}
        {state.status === "paused" && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <p className="rounded-full bg-black/70 px-4 py-2 text-xs font-semibold tracking-widest text-[var(--accent)]">
              PAUSED
            </p>
          </div>
        )}
        {state.status === "starting" && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40">
            <p className="text-xs text-[var(--muted)]">Starting camera…</p>
          </div>
        )}
      </div>

      {/* status bar */}
      <div className="flex items-center justify-between border-t border-[var(--line)] bg-[var(--panel)] px-3 py-2">
        <span className="chip">
          <span className={"h-2 w-2 rounded-full" + (isActive ? " bg-emerald-400" : isPaused ? " bg-amber-400" : " bg-gray-500")} />
          {state.status.toUpperCase()}
        </span>
        <span className="chip">
          {state.facing.toUpperCase()}
          {state.resolution ? ` · ${state.resolution.width}×${state.resolution.height}` : ""}
        </span>
      </div>

      {/* controls */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--panel-2)] px-3 py-2">
        {!isActive ? (
          <button
            onClick={() => handleStart()}
            disabled={busy}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[#0b0d12] disabled:opacity-50"
          >
            <Play className="h-4 w-4" /> Start camera
          </button>
        ) : (
          <button
            onClick={handlePause}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500/90 px-4 py-3 text-sm font-bold text-[#0b0d12]"
          >
            <Pause className="h-4 w-4" /> Pause
          </button>
        )}
        {isPaused && (
          <button
            onClick={handleResume}
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500/90 px-4 py-3 text-sm font-bold text-[#0b0d12]"
          >
            <Play className="h-4 w-4" /> Resume
          </button>
        )}
        <button
          onClick={handleSwitch}
          disabled={busy}
          className="flex items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-3 text-[var(--text)] disabled:opacity-50"
          aria-label="Switch camera"
        >
          <SwitchCamera className="h-5 w-5" />
        </button>
        <button
          onClick={handleCapture}
          disabled={!isActive}
          className="flex items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-3 text-[var(--text)] disabled:opacity-50"
          aria-label="Capture frame"
        >
          <Aperture className="h-5 w-5" />
        </button>
      </div>

      {captured && (
        <div className="absolute right-3 top-3 w-28 overflow-hidden rounded-lg border border-[var(--line)] bg-black/70">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={captured} alt="Captured frame" className="h-auto w-full" />
          <div className="flex justify-end p-1">
            <button onClick={() => setCaptured(null)} className="rounded-md bg-black/60 px-2 py-0.5 text-[10px] text-white">
              close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
