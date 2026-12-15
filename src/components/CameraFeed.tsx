"use client";
import { useEffect, useRef, useState } from "react";
import { startCamera, startCameraAuto, stopCamera, pauseCamera, resumeCamera, switchFacing, captureFrame, attachVideo, onCameraState, setCameraQuality, getCameraQuality, type CameraState, type FacingMode } from "@/lib/camera";
import { Camera as CameraIcon, Pause, Play, SwitchCamera, Aperture, Loader2, X } from "lucide-react";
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

  useEffect(() => {
    return () => {
      if (captured) URL.revokeObjectURL(captured);
    };
  }, [captured]);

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
    <section className="camera-shell" aria-label="Camera preview and controls">
      <div className="camera-surface" style={{ aspectRatio: aspectRatio ?? "16 / 9" }}>
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth > 0 && v.videoHeight > 0) setAspectRatio(v.videoWidth / v.videoHeight);
          }}
          style={{ transform: state.facing === "front" ? "scaleX(-1)" : undefined }}
        />
        {(isActive || isPaused) && analysis && (
          <Overlay objects={analysis.objects} frameW={analysis.frameW} frameH={analysis.frameH} />
        )}
        {isActive && analysis && (
          <div className="camera-overlay-chip">
            {analysis.objects.length} objects · {analysis.busy ? "ANALYZING" : analysis.engineLabel}
          </div>
        )}
        {isActive && (
          <div className="camera-overlay-chip camera-overlay-chip--right">
            <span className="rec-dot mr-1.5 inline-block h-2 w-2 rounded-full bg-red-400" aria-hidden="true" />
            REC
          </div>
        )}
        {consentWarning && !isActive && (
          <div className="absolute inset-x-3 bottom-3 z-20 rounded-xl border border-amber-900/60 bg-black/90 px-3 py-2 text-center text-[var(--type-13)] font-semibold text-amber-200">
            Accept the consent above first, then press Start camera.
          </div>
        )}
        {!isActive && !isPaused && !isStarting && (
          <div className="camera-empty">
            <div className="camera-empty__icon">
              <CameraIcon className="h-7 w-7" aria-hidden="true" />
            </div>
            <p className="text-[var(--type-15)] font-semibold text-[var(--text)]">Camera is off</p>
            <p className="max-w-sm text-[var(--type-13)] leading-relaxed text-[var(--muted)]">Start the camera to see live detection. Frames stay on this device.</p>
            {state.error && <p className="max-w-sm text-[var(--type-13)] leading-relaxed text-red-300">{state.error}</p>}
          </div>
        )}
        {isPaused && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/55">
            <span className="rounded-full border border-amber-400/30 bg-black/80 px-5 py-2 text-[var(--type-12)] font-bold tracking-[0.24em] text-amber-300">PAUSED</span>
          </div>
        )}
        {isStarting && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/45">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" aria-label="Starting camera" />
          </div>
        )}
        {captured && (
          <div className="absolute bottom-3 left-3 z-20 w-28 overflow-hidden rounded-lg border border-[var(--line-strong)] bg-black/85 shadow-xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={captured} alt="Captured frame" className="h-auto w-full" />
            <button
              type="button"
              onClick={() => setCaptured(null)}
              className="flex min-h-11 w-full items-center justify-center gap-1 bg-black/80 px-2 py-1 text-[var(--type-12)] font-bold text-white transition hover:bg-black"
              aria-label="Close captured frame"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" /> Close
            </button>
          </div>
        )}
      </div>

      <div className="camera-status-bar" aria-label="Camera status" aria-live="polite">
        <span className="chip camera-status-bar__lead">
          <StatusDot tone={isActive ? "green" : isPaused ? "amber" : "gray"} />
          {state.status.toUpperCase()}
        </span>
        <span className="chip">{state.facing.toUpperCase()}</span>
        {state.resolution && <span className="chip">{state.resolution.width}×{state.resolution.height}</span>}
        {state.fps !== null && <span className="chip">{Math.round(state.fps)} FPS</span>}
      </div>

      <div className="camera-options">
        <div className="camera-option-row">
          <span className="camera-option-label">Camera mode</span>
          <div className="segmented" role="group" aria-label="Camera mode">
            {(["auto", "front", "rear"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setCameraMode(m)}
                disabled={isActive}
                className="segmented__option capitalize"
                aria-pressed={mode === m}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <div className="camera-option-row">
          <span className="camera-option-label">Quality</span>
          <div className="segmented" role="group" aria-label="Camera quality">
            {(["720p", "1080p"] as const).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQualityMode(q)}
                disabled={isActive}
                className="segmented__option"
                aria-pressed={quality === q}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="camera-actions">
        {!isActive && !isStarting && (
          <button type="button" onClick={() => handleStart()} disabled={busy} className="btn btn-primary camera-actions__primary">
            <Play className="h-4 w-4" aria-hidden="true" /> Start camera
          </button>
        )}
        {isActive && (
          <button type="button" onClick={handlePause} className="btn btn-warning camera-actions__primary">
            <Pause className="h-4 w-4" aria-hidden="true" /> Pause
          </button>
        )}
        {isPaused && (
          <button type="button" onClick={handleResume} className="btn btn-success camera-actions__primary">
            <Play className="h-4 w-4" aria-hidden="true" /> Resume
          </button>
        )}
        <button type="button" onClick={handleSwitch} disabled={busy} className="btn btn-secondary" aria-label="Switch camera">
          <SwitchCamera className="h-5 w-5" aria-hidden="true" /> <span className="hidden sm:inline">Switch</span>
        </button>
        <button type="button" onClick={handleCapture} disabled={!isActive} className="btn btn-secondary" aria-label="Capture frame">
          <Aperture className="h-5 w-5" aria-hidden="true" /> <span className="hidden sm:inline">Capture</span>
        </button>
      </div>
    </section>
  );
}
