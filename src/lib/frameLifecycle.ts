// Temporary frame lifecycle: analysis frames live only in RAM (never written
// to storage), are consumed, compared, and then released — pixels cleared and
// canvas reset so the buffer can be GC'd. Only the small evidence thumbnail
// attached to a saved sighting record persists.

type CanvasLike = {
  width: number;
  height: number;
  getContext?: (kind: string) => any;
};

let nextId = 1;

/** Clear a canvas's pixels and reset its backing store. Safe to call twice. */
export function releaseCanvas(canvas: CanvasLike | null | undefined): void {
  if (!canvas) return;
  try {
    const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    if (ctx && typeof ctx.clearRect === "function" && canvas.width > 0 && canvas.height > 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  } catch { /* releasing must never throw */ }
  try { canvas.width = canvas.width; } catch { /* noop */ }
}

export class FramePool {
  private live = new Map<number, { canvas: CanvasLike; acquiredAt: number }>();
  private releasedCount = 0;

  acquire(canvas: CanvasLike): number {
    const id = nextId++;
    this.live.set(id, { canvas, acquiredAt: Date.now() });
    return id;
  }

  release(id: number): boolean {
    const entry = this.live.get(id);
    if (!entry) return false;
    releaseCanvas(entry.canvas);
    this.live.delete(id);
    this.releasedCount++;
    return true;
  }

  /** Release a frame by canvas identity (used by the analysis loop). */
  releaseCanvasRef(canvas: CanvasLike): boolean {
    for (const [id, entry] of this.live) {
      if (entry.canvas === canvas) return this.release(id);
    }
    releaseCanvas(canvas);
    return false;
  }

  activeCount(): number { return this.live.size; }
  totalReleased(): number { return this.releasedCount; }

  /** Frames held longer than maxAgeMs (leak detector for tests/debugging). */
  stale(maxAgeMs: number, now: number = Date.now()): number[] {
    return [...this.live.entries()]
      .filter(([, e]) => now - e.acquiredAt > maxAgeMs)
      .map(([id]) => id);
  }
}
