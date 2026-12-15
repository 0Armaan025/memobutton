// Adaptive analysis budget for the camera loop.
//
// The observation loop (src/lib/analysis.ts) ticks every ~120ms and runs heavy
// ONNX/WASM models on the UI thread-adjacent workers. When a single analysis
// costs more than the frame budget, the loop must voluntarily slow down
// instead of stacking model calls and freezing the feed. This module is the
// pure decision layer for that: it holds no timers, touches no DOM, and is
// fully deterministic given its history (no Math.random anywhere), so the same
// input sequence always produces the same schedule — which also makes it
// testable without a browser.

export interface PipelinePolicy {
  /** Fastest cadence the loop may reach (never go below, even when idle-fast). */
  minIntervalMs: number;
  /** Slowest cadence allowed — the hard backstop when models stay expensive. */
  maxIntervalMs: number;
  /** Per-frame cost (ms) we consider "free". Above it the interval stretches. */
  targetFrameMs: number;
  /** Laplacian variance at or above which a frame is "light blur" (still analysed). */
  lightBlurVariance: number;
  /** Multiplier applied to the current interval while a frame is light-blurred. */
  lightBlurScale: number;
  /** Cost samples above this are cold-start noise, not per-frame cost. */
  maxSampleMs: number;
}

export interface PipelineState {
  /** Current gap (ms) the controller wants between two analyses. */
  intervalMs: number;
  /** Exponential moving average of measured analysis cost (ms). */
  emaFrameMs: number;
  /** Frames the controller refused to analyse (busy / motion / blur / throttle). */
  skipped: number;
  /** Frames the controller green-lit for analysis. */
  analysed: number;
  lastReason: "idle" | "sharp" | "light-blur" | "blurry" | "busy" | "motion";
}

export interface PipelineDecisionInput {
  /** Frame passed the sharpness gate. */
  sharp: boolean;
  /** Laplacian variance of the frame (>= policy.lightBlurVariance means light blur). */
  lightBlurVariance: number;
  /** A model call is already in flight — never stack another. */
  busy: boolean;
  /** Camera is moving violently — analysis would produce garbage anyway. */
  motionHigh: boolean;
  /** Milliseconds since the previous analysis finished / was attempted. */
  sinceLastAnalyseMs: number;
}

export interface PipelineDecision {
  run: boolean;
  reason: PipelineState["lastReason"];
}

export interface PipelineController {
  /** The effective policy (defaults merged with overrides, normalised). */
  readonly policy: PipelinePolicy;
  /** A copy of the internal state (mutating it cannot corrupt the controller). */
  getState(): PipelineState;
  /** Feed a measured analysis cost (ms); updates the EMA and the interval. */
  record(ms: number): void;
  /** Effective interval for a frame with the given blur variance. */
  intervalFor(lightBlurVariance: number): number;
  /** The gate: should this frame be analysed right now? */
  decide(input: PipelineDecisionInput): PipelineDecision;
  /** Back to a fresh controller (interval = policy.minIntervalMs, counters 0). */
  reset(): void;
}

export const DEFAULT_PIPELINE_POLICY: PipelinePolicy = {
  minIntervalMs: 180,
  maxIntervalMs: 2500,
  targetFrameMs: 70,
  // Matches the sharpness gate in frames.ts: a Laplacian variance below ~40 is
  // genuinely soft. Above it the frame is sharp and must run at full cadence.
  lightBlurVariance: 40,
  lightBlurScale: 1.6,
  /** Samples above this are model/cold-start noise, not per-frame cost. */
  maxSampleMs: 3000,
};

/** Weight of the newest sample in the frame-cost EMA (0..1). */
const EMA_ALPHA = 0.35;
/** Interval is scaled by this while costs stay under target (relax toward min). */
const RELAX_FACTOR = 0.85;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

/** Linear interpolation. Helper exported for tests. */
export function lerp(a: number, b: number, t: number): number {
  if (!Number.isFinite(t)) return a;
  const k = Math.min(Math.max(t, 0), 1);
  return a + (b - a) * k;
}

/** Exponential moving average step. Helper exported for tests. */
export function ema(prev: number, sample: number, alpha: number): number {
  if (!Number.isFinite(sample)) return prev;
  if (!Number.isFinite(prev) || prev <= 0) return sample;
  const k = Math.min(Math.max(Number.isFinite(alpha) ? alpha : 0, 0), 1);
  return prev + (sample - prev) * k;
}

/**
 * Adapt the analyse interval to the measured cost of one analysis.
 * Over target: stretch proportionally to the overage (monotone, capped at max).
 * At/under target: shrink by RELAX_FACTOR toward min (monotone, floored at min).
 * Unknown cost (0 / NaN / Infinity) leaves the interval where it is.
 */
export function stretchInterval(
  current: number,
  cost: number,
  target: number,
  min: number,
  max: number
): number {
  const safeMin = Math.max(0, min);
  const safeMax = Math.max(safeMin, max);
  const base = clamp(current, safeMin, safeMax);
  const safeTarget = Number.isFinite(target) && target > 0 ? target : DEFAULT_PIPELINE_POLICY.targetFrameMs;
  if (!Number.isFinite(cost) || cost <= 0) return base;
  if (cost > safeTarget) {
    const next = base * (1 + (cost - safeTarget) / safeTarget);
    return clamp(next, safeMin, safeMax);
  }
  return clamp(base * RELAX_FACTOR, safeMin, safeMax);
}

function normalisePolicy(overrides?: Partial<PipelinePolicy>): PipelinePolicy {
  const p = { ...DEFAULT_PIPELINE_POLICY, ...(overrides ?? {}) };
  const minIntervalMs = Math.max(0, p.minIntervalMs);
  const maxIntervalMs = Math.max(minIntervalMs, p.maxIntervalMs);
  const targetFrameMs = Number.isFinite(p.targetFrameMs) && p.targetFrameMs > 0 ? p.targetFrameMs : DEFAULT_PIPELINE_POLICY.targetFrameMs;
  const lightBlurVariance = Number.isFinite(p.lightBlurVariance) ? p.lightBlurVariance : DEFAULT_PIPELINE_POLICY.lightBlurVariance;
  const lightBlurScale = Number.isFinite(p.lightBlurScale) && p.lightBlurScale > 0 ? p.lightBlurScale : 1;
  const maxSampleMs = Number.isFinite(p.maxSampleMs) && p.maxSampleMs > 0 ? p.maxSampleMs : DEFAULT_PIPELINE_POLICY.maxSampleMs;
  return { minIntervalMs, maxIntervalMs, targetFrameMs, lightBlurVariance, lightBlurScale, maxSampleMs };
}

function freshState(policy: PipelinePolicy): PipelineState {
  return {
    intervalMs: policy.minIntervalMs,
    emaFrameMs: 0,
    skipped: 0,
    analysed: 0,
    lastReason: "idle",
  };
}

export function createPipelineController(overrides?: Partial<PipelinePolicy>): PipelineController {
  const policy = normalisePolicy(overrides);
  const state = freshState(policy);

  const intervalFor = (lightBlurVariance: number): number => {
    const blurred = Number.isFinite(lightBlurVariance) && lightBlurVariance >= policy.lightBlurVariance;
    // Light blur never blocks analysis — it just widens the gap so the
    // (cheap, unsharp-masked) pass can actually finish.
    const raw = blurred ? state.intervalMs * policy.lightBlurScale : state.intervalMs;
    return clamp(raw, policy.minIntervalMs, policy.maxIntervalMs);
  };

  return {
    policy,
    getState: () => ({ ...state }),
    record(ms: number) {
      // A duration cannot be negative or non-finite; a bogus sample must not
      // perturb the schedule (a lost timer or a discarded frame is not data).
      if (!Number.isFinite(ms) || ms < 0) return;
      // A sample far above any plausible per-frame cost is the one-off model
      // load, not steady-state inference — including it would pin the interval
      // to max for a minute and make the app feel dead.
      if (ms > policy.maxSampleMs) return;
      state.emaFrameMs = ema(state.emaFrameMs, ms, EMA_ALPHA);
      state.intervalMs = stretchInterval(
        state.intervalMs,
        state.emaFrameMs,
        policy.targetFrameMs,
        policy.minIntervalMs,
        policy.maxIntervalMs
      );
    },
    intervalFor,
    decide(input: PipelineDecisionInput): PipelineDecision {
      const busy = input.busy === true;
      const motionHigh = input.motionHigh === true;
      const sharp = input.sharp === true;
      const variance = Number.isFinite(input.lightBlurVariance) ? input.lightBlurVariance : 0;
      const lightBlur = variance >= policy.lightBlurVariance;
      const since = Number.isFinite(input.sinceLastAnalyseMs) ? Math.max(0, input.sinceLastAnalyseMs) : Number.MAX_SAFE_INTEGER;

      // Hard refusals first, then the frame gate, then the throttle.
      if (busy) {
        state.skipped += 1;
        state.lastReason = "busy";
        return { run: false, reason: "busy" };
      }
      if (motionHigh) {
        state.skipped += 1;
        state.lastReason = "motion";
        return { run: false, reason: "motion" };
      }
      if (!sharp && !lightBlur) {
        state.skipped += 1;
        state.lastReason = "blurry";
        return { run: false, reason: "blurry" };
      }

      const interval = intervalFor(variance);
      if (since < interval) {
        state.skipped += 1;
        state.lastReason = lightBlur ? "light-blur" : "idle";
        return { run: false, reason: state.lastReason };
      }

      state.analysed += 1;
      state.lastReason = lightBlur ? "light-blur" : "sharp";
      return { run: true, reason: state.lastReason };
    },
    reset() {
      const fresh = freshState(policy);
      state.intervalMs = fresh.intervalMs;
      state.emaFrameMs = fresh.emaFrameMs;
      state.skipped = 0;
      state.analysed = 0;
      state.lastReason = "idle";
    },
  };
}