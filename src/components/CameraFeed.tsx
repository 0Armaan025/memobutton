"use client";
import { useEffect, useRef, useState } from "react";
import { startCamera, startCameraAuto, stopCamera, pauseCamera, resumeCamera, switchFacing, captureFrame, attachVideo, onCameraState, setCameraQuality, getCameraQuality, type CameraState, type FacingMode } from "@/lib/camera";
import { Camera as CameraIcon, Pause, Play, SwitchCamera, Aperture, Loader2 } from "lucide-react";
import { StatusDot } from "./ui";
import Overlay from "./Overlay";
import { hasConsent } from "./ConsentGate";
import { startObservation, stopObservation, type AnalysisResult } from "@/lib/analysis";

export default function CameraFeed() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<CameraState>({
    status: "idle", facing: "rear", resolution: null, fps: null, error: null, active: false,
  });
  const [captured, setCaptured] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);
  const [consentWarning, setConsentWarning] = useState(false);
  const lastShownRef = useRef(0);
  const [mode, setMode] = useState<"auto" | FacingMode>(() => {
    try { const v = localStorage.getItem("memobutton:camera-mode"); return v === "front" || v === "rear" ? v : "auto"; } catch { return "auto"; }
  });
  const [quality, setQuality] = useState<"720p" | "1080p">(() => {
    try { return localStorage.getItem("memobutton:camera-quality") === "1080p" ? "1080p" : "720p"; } catch { return "720p"; }
  });

  useEffect(() => {
    const unsub = onCameraState(setState);
    return unsub;
  }, []);

  useEffect(() => {
    if (videoRef.current) attachVideo(videoRef.current);
    const q = getCameraQuality();
    if (q.width >= 1920) setCameraQuality(1920, 1080);
    return () => stopObservation();
  }, []);

  // Boxes on the dashboard too: observation follows the camera lifecycle.
  useEffect(() => {
    if (state.status === "active") {
      startObservation((r) => {
        const now = Date.now();
        if (now - lastShownRef.current >= 700) {
          lastShownRef.current = now;
          setAnalysis(r);
        }
      });
    } else if (state.status === "paused" || state.status === "idle" || state.status === "error") {
      stopObservation();
    }
  }, [state.status]);

  function setCameraMode(next: "auto" | FacingMode) {
    setMode(next);
    try { localStorage.setItem("memobutton:camera-mode", next); } catch {}
  }

  function setQualityMode(next: "720p" | "1080p") {
    setQuality(next);
    try { localStorage.setItem("memobutton:camera-quality", next); } catch {}
    if (next === "1080p") setCameraQuality(1920, 1080);
    else setCameraQuality(1280, 720);
  }

  async function handleStart(facing?: "front" | "rear") {
    if (!hasConsent()) {
      setConsentWarning(true);
      return;
    }
    setConsentWarning(false);
    setBusy(true);
    try {
      if (facing) await startCamera(facing);
      else if (mode === "auto") await startCameraAuto();
      else await startCamera(mode);
    } catch {
      // error surfaced through state
    } finally {
      setBusy(false);
    }
  }

  function handlePause() { pauseCamera(); }
  function handleResume() { resumeCamera(); }

  async function handleSwitch() {
    if (!hasConsent()) {
      setConsentWarning(true);
      return;
    }
    setConsentWarning(false);
    setBusy(true);
    try {
      const next = state.facing === "rear" ? "front" : "rear";
      setCameraMode(next);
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
      <div
        className="relative w-full"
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
          style={{ transform: state.facing === "front" ? "scaleX(-1)" : undefined }}
        />
        {(isActive || isPaused) && analysis && (
          <Overlay objects={analysis.objects} frameW={analysis.frameW} frameH={analysis.frameH} />
        )}
        {isActive && analysis && (
          <div className="absolute left-3 top-3 max-w-[72%] truncate rounded-full bg-black/70 px-3 py-1.5 text-[10px] font-bold tracking-wide text-white backdrop-blur">
            {analysis.objects.length} objects · {analysis.busy ? "ANALYZING…" : analysis.engineLabel}
          </div>
        )}
        {consentWarning && !isActive && (
          <div className="absolute inset-x-3 bottom-3 rounded-xl border border-amber-900/60 bg-black/85 px-3 py-2 text-center text-xs font-semibold text-amber-200">
            Accept the consent above first, then press Start camera.
          </div>
        )}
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

      {/* camera modes */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--line)] bg-[var(--panel)] px-3 py-2">
        <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted-2)]">Camera</span>
        {(["auto", "front", "rear"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setCameraMode(m)}
            disabled={isActive}
            className={"rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize transition disabled:opacity-50 " + (mode === m ? "bg-[var(--accent)] text-[#0b0d12]" : "bg-[var(--panel-3)] text-[var(--muted)]")}
          >
            {m}
          </button>
        ))}
        <span className="ml-auto text-[10px] font-bold uppercase tracking-widest text-[var(--muted-2)]">Quality</span>
        {(["720p", "1080p"] as const).map((q) => (
          <button
            key={q}
            onClick={() => setQualityMode(q)}
            disabled={isActive}
            className={"rounded-lg px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-50 " + (quality === q ? "bg-[var(--accent)] text-[#0b0d12]" : "bg-[var(--panel-3)] text-[var(--muted)]")}
          >
            {q}
          </button>
        ))}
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
