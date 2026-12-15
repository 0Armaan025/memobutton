// Camera engine — getUserMedia, front/rear switch, pause/resume, capture.
// All processing is on-device. Frames never leave the device.

import { acquireCanvas } from "./canvasPool";

export type FacingMode = "front" | "rear";

/** Map our UI names to the values getUserMedia actually accepts. */
export function toBrowserFacingMode(facing: FacingMode): "user" | "environment" {
  return facing === "front" ? "user" : "environment";
}

export type CameraStatus = "idle" | "starting" | "active" | "paused" | "error";

export interface CameraState {
  status: CameraStatus;
  facing: FacingMode;
  resolution: { width: number; height: number } | null;
  fps: number | null;
  error: string | null;
  active: boolean;
}

export type CameraEventType = "state" | "error";

const listeners = new Set<(state: CameraState) => void>();
const state: CameraState = {
  status: "idle",
  facing: "rear",
  resolution: null,
  fps: null,
  error: null,
  active: false,
};

let stream: MediaStream | null = null;
let video: HTMLVideoElement | null = null;
let stopArmed = false;
let preferredWidth = 1280;
let preferredHeight = 720;

/** Set capture quality (720p / 1080p). Applied on next camera start. */
export function setCameraQuality(width: number, height: number): void {
  preferredWidth = width;
  preferredHeight = height;
}
export function getCameraQuality(): { width: number; height: number } {
  return { width: preferredWidth, height: preferredHeight };
}

function emit() {
  for (const fn of listeners) fn({ ...state });
}

export function onCameraState(fn: (state: CameraState) => void): () => void {
  listeners.add(fn);
  fn({ ...state });
  return () => listeners.delete(fn);
}

export function getCameraState(): CameraState {
  return { ...state };
}

export function attachVideo(el: HTMLVideoElement): void {
  video = el;
  if (stream) {
    el.srcObject = stream;
    void el.play?.().catch(() => {});
  }
}

export async function startCamera(facing: FacingMode = "rear"): Promise<MediaStream> {
  state.status = "starting";
  state.error = null;
  emit();

  const mode = toBrowserFacingMode(facing);
  const videoBase: MediaTrackConstraints = { width: { ideal: preferredWidth }, height: { ideal: preferredHeight } };

  try {
    // "ideal" (not "exact") so phones without the requested camera still open
    // a usable stream instead of failing outright.
    const constraints: MediaStreamConstraints = {
      video: { ...videoBase, facingMode: { ideal: mode } },
      audio: false,
    };
    let next: MediaStream;
    try {
      next = await navigator.mediaDevices.getUserMedia(constraints);
    } catch {
      // last resort: some devices reject any facingMode constraint
      next = await navigator.mediaDevices.getUserMedia({ video: videoBase, audio: false });
    }

    stopStream();
    stream = next;

    // Report the camera actually granted, not just what we asked for.
    const track = next.getVideoTracks()[0];
    const granted = track?.getSettings?.().facingMode;
    state.facing = granted === "user" ? "front" : granted === "environment" ? "rear" : facing;

    state.status = "active";
    state.active = true;
    state.error = null;
    attachVideoToStream();
    readSettings();
    emit();
    return stream;
  } catch (err: any) {
    state.status = "error";
    state.active = false;
    state.error = friendlyError(err);
    emit();
    throw err;
  }
}

/** Start with no facing constraint — let the device pick its default camera. */
export async function startCameraAuto(): Promise<MediaStream> {
  return startCameraWithFacing(null);
}

async function startCameraWithFacing(facing: FacingMode | null): Promise<MediaStream> {
  if (facing) return startCamera(facing);
  state.status = "starting";
  state.error = null;
  emit();
  try {
    const next = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: preferredWidth }, height: { ideal: preferredHeight } }, audio: false,
    });
    stopStream();
    stream = next;
    const settings = next.getVideoTracks()[0]?.getSettings?.();
    state.facing = settings?.facingMode === "user" ? "front" : settings?.facingMode === "environment" ? "rear" : "rear";
    state.status = "active";
    state.active = true;
    state.error = null;
    attachVideoToStream();
    readSettings();
    emit();
    return stream;
  } catch (err: any) {
    state.status = "error";
    state.active = false;
    state.error = friendlyError(err);
    emit();
    throw err;
  }
}

export async function switchFacing(facing: FacingMode): Promise<MediaStream> {
  await startCamera(facing);
  return stream!;
}

export function pauseCamera(): void {
  if (!stream) return;
  stream.getTracks().forEach((t) => (t.enabled = false));
  state.status = "paused";
  state.active = false;
  emit();
}

export function resumeCamera(): void {
  if (!stream) return;
  stream.getTracks().forEach((t) => (t.enabled = true));
  state.status = "active";
  state.active = true;
  readSettings();
  emit();
}

export function stopCamera(): void {
  stopStream();
  state.status = "idle";
  state.active = false;
  state.resolution = null;
  state.fps = null;
  emit();
}

export function captureFrame(maxW = 1280, maxH = 720): HTMLCanvasElement | null {
  if (!video || video.readyState < 2) return null;
  const srcW = video.videoWidth || 1280;
  const srcH = video.videoHeight || 720;
  const scale = Math.min(1, Math.min(maxW / srcW, maxH / srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  // Pooled canvas: reusing one avoids a fresh GPU-backed allocation per frame.
  // Because the pool can hand out several canvases of the same size, an async
  // model read is never invalidated by another capture resizing it.
  const made = acquireCanvas(w, h);
  if (!made || !made.canvas) return null;
  const canvas = made.canvas;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // Mirror front-facing camera for natural preview parity.
  if (state.facing === "front") {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, w, h);
  return canvas;
}

function attachVideoToStream(): void {
  if (video && stream) {
    video.srcObject = stream;
    void video.play?.().catch(() => {});
  }
}

function readSettings(): void {
  if (!video) return;
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (w && h) {
    state.resolution = { width: w, height: h };
    emit();
  }
}

function stopStream(): void {
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  if (video) {
    video.srcObject = null;
  }
}

function friendlyError(err: any): string {
  if (!navigator.mediaDevices?.getUserMedia) {
    return "Camera API unavailable. Use Chrome/Edge on a phone over HTTPS or localhost.";
  }
  const name = err?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission denied. Allow camera access in your browser settings and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera found on this device.";
  }
  if (name === "NotReadableError") {
    return "Camera is in use by another app. Close it and try again.";
  }
  return err?.message || "Camera could not be started.";
}

export { stopArmed };
