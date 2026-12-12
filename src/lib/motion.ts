// Motion + viewpoint tracking — honest, local, vision-first.
// Frame-difference motion (no ML needed) + optional device-motion sensor.
// Everything is optional and degrades gracefully.

export interface MotionReading {
  motion: number;            // 0..1 — how much the scene is moving
  viewpointDrift: boolean;   // camera is rotating/moving a lot
  frameDelta: number;        // mean gray difference
  source: "frame-diff" | "imu" | "none";
}

export interface FrameSample {
  data: Uint8ClampedArray | number[];
  width: number;
  height: number;
}

/** Coarse grayscale average + a fixed-grid diff between two frames. */
export function computeMotion(prev: FrameSample, curr: FrameSample, gridSize = 16): number {
  const w = curr.width, h = curr.height;
  const d = curr.data;

  const cellW = Math.max(1, Math.floor(w / gridSize));
  const cellH = Math.max(1, Math.floor(h / gridSize));

  let total = 0, count = 0;
  for (let gy = 0; gy < gridSize; gy++) {
    for (let gx = 0; gx < gridSize; gx++) {
      const px = gx * cellW, py = gy * cellH;
      const ix = Math.min(w - 1, Math.max(0, Math.floor(px)));
      const iy = Math.min(h - 1, Math.max(0, Math.floor(py)));
      const i = (iy * w + ix) * 4;
      const prevVal = prev ? prev.data[(iy * prev.width + ix) * 4] : 0; // index into previous data (same size in practice)
      const currVal = d[i];
      total += Math.abs(currVal - (prevVal ?? 0));
      count++;
    }
  }
  const mean = count ? total / count : 0;
  // map 0..~60 mean gray diff to 0..1 (softer than binary, honest)
  return Math.min(1, Math.max(0, mean / 40));
}

export function viewpointDrift(motion: number): boolean {
  return motion >= 0.35;
}

export interface MotionTracker {
  update(frame: FrameSample): MotionReading;
  reset(): void;
  getReading(): MotionReading;
}

/** A simple rolling motion tracker — frame-difference based. */
export function createMotionTracker(): MotionTracker {
  let lastFrame: FrameSample | null = null;
  let lastReading: MotionReading = { motion: 0, viewpointDrift: false, frameDelta: 0, source: "none" };
  let stableCount = 0;

  return {
    update(frame: FrameSample): MotionReading {
      if (!lastFrame) {
        lastFrame = frame;
        lastReading = { motion: 0, viewpointDrift: false, frameDelta: 0, source: "frame-diff" };
        return lastReading;
      }
      const motion = computeMotion(lastFrame, frame);
      lastFrame = { data: frame.data, width: frame.width, height: frame.height };
      const drift = viewpointDrift(motion);
      stableCount = drift ? 0 : stableCount + 1;
      lastReading = { motion, viewpointDrift: drift, frameDelta: motion, source: "frame-diff" };
      return lastReading;
    },
    reset() { lastFrame = null; lastReading = { motion: 0, viewpointDrift: false, frameDelta: 0, source: "none" }; stableCount = 0; },
    getReading() { return lastReading; },
  };
}

// --- Optional device-motion (IMU) sensors — passive, local-only ---
export interface ImuReading {
  acceleration: number;     // 0..1 normalized (m/s^2 / 20)
  rotation: number;         // 0..1 normalized (deg/s / 200)
  available: boolean;
}

export type ImuListener = (reading: ImuReading) => void;

export function startImu(onReading: ImuListener): () => void {
  if (typeof DeviceMotionEvent === "undefined") return () => {};

  let last = { ax: 0, ay: 0, az: 0, rx: 0, ry: 0, rz: 0 };
  let lastTs = 0;

  const handler = (e: any) => {
    const acc = e.accelerationIncludingGravity;
    if (!acc || acc.x == null || acc.y == null || acc.z == null) return;
    const ax = acc.x ?? 0, ay = acc.y ?? 0, az = acc.z ?? 0;
    // simple normalized acceleration magnitude (1G gravity is ~9.8 m/s^2)
    const mag = Math.sqrt(ax * ax + ay * ay + az * az);
    const normalized = Math.min(1, Math.abs(mag - 9.8) / 20);
    const now = Date.now();
    const dt = lastTs ? Math.max(16, now - lastTs) / 1000 : 0.2;
    const rotation = Math.min(1, (Math.abs(ax - last.ax) + Math.abs(ay - last.ay) + Math.abs(az - last.az)) / dt / 20);
    last = { ax, ay, az, rx: 0, ry: 0, rz: 0 };
    lastTs = now;
    onReading({ acceleration: normalized, rotation, available: true });
  };

  window.addEventListener("devicemotion", handler as EventListener);
  return () => {
    window.removeEventListener("devicemotion", handler as EventListener);
  };
}

/** Can we use IMU? (iOS requires explicit permission — caller surfaces it.) */
export function imuSupported(): boolean {
  return typeof DeviceMotionEvent !== "undefined";
}
