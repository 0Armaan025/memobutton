"use client";
import { useEffect, useRef, useState } from "react";
import { startCamera, startCameraAuto, stopCamera, pauseCamera, resumeCamera, attachVideo, onCameraState, type CameraState } from "@/lib/camera";
import { startObservation, stopObservation, type AnalysisResult, getWarmStatus } from "@/lib/analysis";
import Overlay from "@/components/Overlay";
import SceneCard from "@/components/SceneCard";
import SceneGraphCard from "@/components/SceneGraphCard";
import RoomReportCard from "@/components/RoomReportCard";
import CameraIndicator from "@/components/CameraIndicator";
import ConsentGate from "@/components/ConsentGate";
import { Notice, PageHeader, Pill, Skeleton as Skel, SparkBar, StatusDot } from "@/components/ui";
import { ScanEye, Play, Square, Activity, Camera as CameraIcon, Loader2, Sparkles, Brain } from "lucide-react";
import { getModelName } from "@/lib/detect";
import { isAutoObserveEnabled, getLocalEngine } from "@/lib/settings";
import { getYoloStatus } from "@/lib/yolo";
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
  const [warm, setWarm] = useState(getWarmStatus());
  const lastUiRef = useRef(0);

  const pushAnalysis = (result: AnalysisResult) => {
    const now = Date.now();
    if (now - lastUiRef.current >= 600) {
      lastUiRef.current = now;
      setAnalysis(result);
    }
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
    const canvas = captureFrame(1024, 576);
    if (!canvas) { setNotice("Camera is off — start analysis first, then scan text."); return; }
    setOcrBusy(true);
    try {
      const result = await recognizeText(canvas);
      setOcrTextLocal(result.text || "");
      if (result.status === "error") setNotice(`OCR failed: ${result.error ?? "unknown error"}`);
    } finally {
      releaseCanvas(canvas);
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
  // Engine/model names come from localStorage and worker state, which do not
  // exist during SSR. Reading them in the first render is what caused the
  // hydration mismatch that killed the whole page, so the pill renders a stable
  // placeholder until after mount and fills in on the client.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const engineLabel = !mounted
    ? "Starting…"
    : analysis?.engineLabel ?? (isCloud
      ? "Nemotron AI"
      : mounted && getLocalEngine() === "yolo"
        ? (getYoloStatus() === "ready" ? "YOLOv10-nano · ONNX Runtime" : getYoloStatus() === "error" ? "YOLO failed, retrying" : "Loading YOLOv10-nano…")
        : warm === "loading" ? "Loading AI model…" : `TensorFlow · ${getModelName().replace("_", " ")}`);
  const motion = analysis?.motion?.motion ?? 0;
  const drift = motion >= 0.85;

  return (
    <div className="page-stack">
      <CameraIndicator />

      <PageHeader
        eyebrow="Live"
        title="Live analysis"
        description="Watch the camera reason about objects, scenes, and spatial relationships in real time."
        icon={ScanEye}
        actions={
          <Pill tone={isCloud || isOwl ? "accent" : "neutral"}>
            {isCloud ? <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> : <Brain className="h-3.5 w-3.5" aria-hidden="true" />}
            {engineLabel}
          </Pill>
        }
      />

      <ConsentGate>
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(20rem,1fr)]">
          <section className="space-y-4" aria-label="Live camera workspace">
            <div className="camera-shell">
              <div className="camera-surface" style={{ aspectRatio: aspectRatio ?? "16 / 9" }}>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={(event) => {
                    const video = event.currentTarget;
                    if (video.videoWidth > 0 && video.videoHeight > 0) setAspectRatio(video.videoWidth / video.videoHeight);
                  }}
                  style={{ transform: cam.facing === "front" ? "scaleX(-1)" : undefined }}
                />
                {observing && analysis && <Overlay objects={analysis.objects} frameW={analysis.frameW} frameH={analysis.frameH} />}

                {!isActive && !isPaused && !starting && (
                  <div className="camera-empty">
                    <div className="camera-empty__icon">
                      <CameraIcon className="h-7 w-7" aria-hidden="true" />
                    </div>
                    <p className="text-[var(--type-15)] font-semibold text-[var(--text)]">Camera is off</p>
                    <p className="max-w-sm text-[var(--type-13)] leading-relaxed text-[var(--muted)]">Start analysis to detect objects and build memory from sharp frames.</p>
                    {cam.error && <p className="max-w-sm text-[var(--type-13)] leading-relaxed text-red-300">{cam.error}</p>}
                  </div>
                )}
                {isPaused && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                    <span className="rounded-full border border-amber-400/30 bg-black/80 px-5 py-2 text-[var(--type-12)] font-bold tracking-[0.24em] text-amber-300">PAUSED</span>
                  </div>
                )}
                {starting && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                    <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" aria-label="Starting camera" />
                  </div>
                )}
                {drift && (
                  <div className="camera-overlay-chip !max-w-[75%] !whitespace-normal !text-left">
                    <span className="block font-bold text-amber-300">Camera moving</span>
                    <span className="mt-0.5 block font-normal text-amber-100/85">Hold still. Detection resumes when the frame stabilizes.</span>
                  </div>
                )}
              </div>

              <div className="camera-status-bar" aria-label="Analysis status" aria-live="polite">
                <span className="chip camera-status-bar__lead">
                  <Activity className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  {analysis?.busy ? "ANALYZING" : observing ? "OBSERVING" : isPaused ? "PAUSED" : "IDLE"}
                </span>
                <span className="chip">{cam.facing.toUpperCase()}</span>
                {cam.resolution && <span className="chip">{cam.resolution.width}×{cam.resolution.height}</span>}
                {cam.fps !== null && <span className="chip">{Math.round(cam.fps)} FPS</span>}
              </div>

              <div className="camera-actions">
                {!observing && !isPaused && (
                  <button type="button" onClick={handleStart} disabled={starting} className="btn btn-primary camera-actions__primary">
                    {starting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                    Start analysis
                  </button>
                )}
                {observing && (
                  <button type="button" onClick={handleStop} className="btn btn-danger-quiet camera-actions__primary">
                    <Square className="h-4 w-4" aria-hidden="true" /> Stop
                  </button>
                )}
                {isPaused && (
                  <button type="button" onClick={handleResume} className="btn btn-success camera-actions__primary">
                    <Play className="h-4 w-4" aria-hidden="true" /> Resume
                  </button>
                )}
                {!isPaused && !observing && cam.status === "active" && (
                  <button type="button" onClick={handlePause} className="btn btn-warning camera-actions__primary">
                    Pause observation
                  </button>
                )}
              </div>
            </div>

            {notice && (
              <Notice tone={notice?.startsWith("OCR failed") ? "danger" : "info"}>
                {notice}
              </Notice>
            )}
            {analysis?.status === "error" && (
              <Notice tone="danger" title="Analysis error">
                {analysis.error ?? "unknown"} — memory still updates on sharp frames.
              </Notice>
            )}
            {analysis?.enhanced && (
              <Notice tone="info">
                <span className="inline-flex items-center gap-2"><StatusDot tone="accent" /> Frame was shaky and was enhanced before analysis.</span>
              </Notice>
            )}
            {analysis?.quality && analysis.quality.laplacianVariance < 12 && !drift && (
              <Notice tone="warning">
                Frame remains too blurry even after enhancement. Hold steadier for a clearer shot.
              </Notice>
            )}
          </section>

          <div className="space-y-4">
            <section className="card p-4 md:p-5" aria-labelledby="frame-stats-title">
              <p className="eyebrow mb-1.5">Frame stats</p>
              <h2 id="frame-stats-title" className="section-header__title">Live capture quality</h2>
              {starting ? (
                <div className="mt-4 space-y-3" aria-label="Loading frame stats">
                  <Skel className="h-4 w-full" />
                  <Skel className="h-4 w-full" />
                  <Skel className="h-4 w-full" />
                </div>
              ) : (
                <>
                  <div className="mt-4 space-y-3">
                    <SparkBar
                      label="Sharpness"
                      value={analysis?.quality ? analysis.quality.score : 0}
                      tone={analysis?.quality && analysis.quality.score < 0.5 ? "amber" : "accent"}
                    />
                    <SparkBar
                      label="Motion"
                      value={motion}
                      tone={motion >= 0.35 ? "amber" : "accent"}
                    />
                    <SparkBar
                      label="Brightness"
                      value={analysis?.quality ? analysis.quality.brightness / 255 : 0}
                      tone="indigo"
                    />
                  </div>
                  <p className="mt-4 border-t border-[var(--line)] pt-3 text-[var(--type-12)] leading-relaxed text-[var(--muted)]">
                    {analysis
                      ? `${analysis.objects.length} objects · ${analysis.frameW}×${analysis.frameH} frame · updated ${new Date(analysis.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}`
                      : "Start analysis to see live frame stats."}
                  </p>
                </>
              )}
            </section>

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
              <SceneGraphCard
                objects={analysis.objects}
                relations={analysis.relationships}
                frameW={analysis.frameW}
                frameH={analysis.frameH}
              />
            )}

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
    </div>
  );
}
