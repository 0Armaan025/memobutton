import { describe, it, expect } from "vitest";
import {
  createPipelineController,
  lerp,
  ema,
  stretchInterval,
  DEFAULT_PIPELINE_POLICY,
  type PipelineDecisionInput,
} from "../pipeline";

const POLICY = DEFAULT_PIPELINE_POLICY;

function decideInput(over: Partial<PipelineDecisionInput> = {}): PipelineDecisionInput {
  return {
    sharp: true,
    lightBlurVariance: 0,
    busy: false,
    motionHigh: false,
    sinceLastAnalyseMs: POLICY.maxIntervalMs,
    ...over,
  };
}

describe("pipeline policy defaults", () => {
  it("starts at minInterval with a neutral history", () => {
    const c = createPipelineController();
    const s = c.getState();
    expect(s.intervalMs).toBe(POLICY.minIntervalMs);
    expect(s.emaFrameMs).toBe(0);
    expect(s.skipped).toBe(0);
    expect(s.analysed).toBe(0);
    expect(s.lastReason).toBe("idle");
  });

  it("honours overrides and keeps state copies immutable", () => {
    const c = createPipelineController({ minIntervalMs: 900, maxIntervalMs: 5000, targetFrameMs: 60 });
    expect(c.policy.minIntervalMs).toBe(900);
    expect(c.policy.maxIntervalMs).toBe(5000);
    expect(c.policy.targetFrameMs).toBe(60);
    const s = c.getState();
    s.intervalMs = 99999;
    expect(c.getState().intervalMs).toBe(900);
  });
});

describe("sharp frames", () => {
  it("run and hold minInterval while cost stays under target", () => {
    const c = createPipelineController();
    for (let i = 0; i < 8; i++) c.record(8); // cheap analyses
    expect(c.getState().intervalMs).toBe(POLICY.minIntervalMs);
    const d = c.decide(decideInput({ sinceLastAnalyseMs: POLICY.minIntervalMs }));
    expect(d.run).toBe(true);
    expect(d.reason).toBe("sharp");
    expect(c.getState().analysed).toBe(1);
  });

  it("are throttled to idle (not run) before the interval elapses", () => {
    const c = createPipelineController();
    const d = c.decide(decideInput({ sinceLastAnalyseMs: POLICY.minIntervalMs - 1 }));
    expect(d.run).toBe(false);
    expect(d.reason).toBe("idle");
    expect(c.getState().skipped).toBe(1);
  });
});

describe("hard refusals", () => {
  it("never runs while busy", () => {
    const c = createPipelineController();
    const d = c.decide(decideInput({ busy: true }));
    expect(d.run).toBe(false);
    expect(d.reason).toBe("busy");
  });

  it("never runs while motion is high", () => {
    const c = createPipelineController();
    const d = c.decide(decideInput({ motionHigh: true }));
    expect(d.run).toBe(false);
    expect(d.reason).toBe("motion");
  });

  it("prefers the busy reason when both apply (busy checked first)", () => {
    const c = createPipelineController();
    const d = c.decide(decideInput({ busy: true, motionHigh: true }));
    expect(d.run).toBe(false);
    expect(d.reason).toBe("busy");
  });

  it("refuses severe blur", () => {
    const c = createPipelineController();
    const d = c.decide(decideInput({ sharp: false, lightBlurVariance: POLICY.lightBlurVariance - 1 }));
    expect(d.run).toBe(false);
    expect(d.reason).toBe("blurry");
  });

  it("still refuses blur/light-blur while busy (hard refusal wins)", () => {
    const c = createPipelineController();
    const d = c.decide(decideInput({ sharp: false, lightBlurVariance: 40, busy: true }));
    expect(d.run).toBe(false);
    expect(d.reason).toBe("busy");
  });
});

describe("light blur", () => {
  it("runs but on the longer interval", () => {
    const c = createPipelineController();
    // At/above the variance threshold a frame is light blur (still analysed,
    // just on a wider gap); below it the frame is gated as blurry.
    const atThreshold = POLICY.lightBlurVariance;
    expect(c.intervalFor(atThreshold)).toBe(POLICY.minIntervalMs * POLICY.lightBlurScale);
    expect(c.intervalFor(atThreshold - 1)).toBe(POLICY.minIntervalMs);

    const gated = c.decide(
      decideInput({ sharp: false, lightBlurVariance: atThreshold, sinceLastAnalyseMs: POLICY.minIntervalMs })
    );
    expect(gated.run).toBe(false);
    expect(gated.reason).toBe("light-blur");

    const long = c.intervalFor(atThreshold);
    const run = c.decide(decideInput({ sharp: false, lightBlurVariance: atThreshold, sinceLastAnalyseMs: long }));
    expect(run.run).toBe(true);
    expect(run.reason).toBe("light-blur");
  });
});

describe("adaptive interval", () => {
  it("stretches monotonically toward max under sustained slow cost", () => {
    const c = createPipelineController();
    const seen: number[] = [];
    // Far above target so the EMA saturates well past it (target is a policy
    // constant, not a hard-coded number).
    const slow = POLICY.targetFrameMs * 4;
    for (let i = 0; i < 40; i++) {
      c.record(slow);
      seen.push(c.getState().intervalMs);
    }
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    }
    expect(seen[0]).toBeGreaterThan(POLICY.minIntervalMs);
    expect(c.getState().intervalMs).toBe(POLICY.maxIntervalMs);
    expect(c.getState().emaFrameMs).toBeGreaterThan(POLICY.targetFrameMs);
  });

  it("relaxes back to min once the cost drops", () => {
    const c = createPipelineController();
    for (let i = 0; i < 3; i++) c.record(POLICY.targetFrameMs * 3);
    expect(c.getState().intervalMs).toBeGreaterThan(POLICY.minIntervalMs);
    for (let i = 0; i < 30; i++) c.record(4);
    expect(c.getState().intervalMs).toBe(POLICY.minIntervalMs);
    expect(c.getState().emaFrameMs).toBeLessThan(POLICY.targetFrameMs);
  });

  it("caps the interval at maxIntervalMs regardless of how slow", () => {
    const c = createPipelineController();
    // Slow but plausible per-frame cost (below the cold-start noise ceiling).
    for (let i = 0; i < 50; i++) c.record(POLICY.maxSampleMs - 1);
    expect(c.getState().intervalMs).toBe(POLICY.maxIntervalMs);
  });

  it("ignores impossible samples (NaN, negative, Infinity)", () => {
    const c = createPipelineController();
    c.record(POLICY.targetFrameMs * 3); // well above target: stretches
    const before = c.getState();
    expect(before.intervalMs).toBeGreaterThan(POLICY.minIntervalMs);
    c.record(Number.NaN);
    c.record(Number.POSITIVE_INFINITY);
    c.record(Number.NEGATIVE_INFINITY);
    c.record(-5);
    expect(c.getState().intervalMs).toBe(before.intervalMs);
    expect(c.getState().emaFrameMs).toBe(before.emaFrameMs);
  });

  it("treats a free (0ms) sample as a fast cost and relaxes back", () => {
    const c = createPipelineController();
    for (let i = 0; i < 3; i++) c.record(POLICY.targetFrameMs * 3);
    expect(c.getState().intervalMs).toBeGreaterThan(POLICY.minIntervalMs);
    for (let i = 0; i < 40; i++) c.record(0);
    expect(c.getState().intervalMs).toBe(POLICY.minIntervalMs);
    expect(c.getState().emaFrameMs).toBeLessThan(1); // converges to zero, asymptotically
  });
});

describe("determinism", () => {
  it("same history yields the same schedule", () => {
    const a = createPipelineController();
    const b = createPipelineController();
    const costs = [35, 42, 90, 15, 60, 61, 62, 8, 8, 8];
    const inputs = costs.map((_, i) =>
      decideInput({ sinceLastAnalyseMs: 100 + i * 137, lightBlurVariance: i % 3 === 0 ? 25 : 1 })
    );
    const outA: unknown[] = [];
    const outB: unknown[] = [];
    for (let i = 0; i < costs.length; i++) {
      a.record(costs[i]);
      b.record(costs[i]);
      outA.push(a.decide(inputs[i]));
      outB.push(b.decide(inputs[i]));
    }
    expect(outA).toEqual(outB);
    expect(a.getState()).toEqual(b.getState());
  });
});

describe("pure helpers", () => {
  it("lerp interpolates and clamps t", () => {
    expect(lerp(0, 10, 0.5)).toBe(5);
    expect(lerp(0, 10, 0)).toBe(0);
    expect(lerp(0, 10, 1)).toBe(10);
    expect(lerp(0, 10, 2)).toBe(10);
    expect(lerp(0, 10, -1)).toBe(0);
  });

  it("ema boots from the first sample and converges", () => {
    expect(ema(Number.NaN, 20, 0.5)).toBe(20);
    expect(ema(0, 20, 0.5)).toBe(20);
    expect(ema(20, 10, 0.5)).toBe(15);
    let v = 0;
    for (let i = 0; i < 50; i++) v = ema(v, 100, 0.2);
    expect(v).toBeCloseTo(100, 6);
  });

  it("stretchInterval is bounded and monotone in cost", () => {
    const args = [10, 40, 80, 160, 320, 1000, 100000] as const;
    let prev = stretchInterval(600, args[0], 40, 600, 6000);
    for (const cost of args) {
      const next = stretchInterval(prev, cost, 40, 600, 6000);
      expect(next).toBeLessThanOrEqual(6000);
      expect(next).toBeGreaterThanOrEqual(600);
      if (cost >= prev / 600 * 40) expect(next).toBeGreaterThanOrEqual(prev);
      prev = next;
    }
    expect(prev).toBe(6000);
    // below target it only ever shrinks
    let down = 6000;
    for (let i = 0; i < 40; i++) {
      const next = stretchInterval(down, 1, 40, 600, 6000);
      expect(next).toBeLessThanOrEqual(down);
      down = next;
    }
    expect(down).toBe(600);
  });
});
describe("cold-start noise", () => {
  it("does not let a one-off model-load sample pin the interval at max", () => {
    const c = createPipelineController();
    const coldStart = POLICY.maxSampleMs * 10;
    c.record(coldStart); // first run downloads/initialises the model
    expect(c.getState().intervalMs).toBe(POLICY.minIntervalMs);
    expect(c.getState().emaFrameMs).toBe(0);
    // a real (still slow) per-frame cost still stretches
    c.record(POLICY.maxSampleMs - 1);
    expect(c.getState().emaFrameMs).toBeGreaterThan(0);
  });

  it("ignores negative, NaN and infinite samples", () => {
    const c = createPipelineController();
    c.record(-5); c.record(Number.NaN); c.record(Number.POSITIVE_INFINITY);
    expect(c.getState().emaFrameMs).toBe(0);
    expect(c.getState().intervalMs).toBe(POLICY.minIntervalMs);
  });
});
