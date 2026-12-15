// Small rotating pool of canvases.
// Allocating a fresh canvas per capture is one of the most expensive per-frame
// costs on mobile (each one allocates a GPU-backed backing store and triggers
// GC). A pool bounded by size class avoids both the allocation and the
// use-after-clear hazard: a caller that is still reading a canvas gets a
// *different* canvas back rather than a cleared one.

const MAX_PER_SIZE = 4;

const pools = new Map<string, HTMLCanvasElement[]>();

function keyFor(w: number, h: number): string {
  return `${w}x${h}`;
}

export function acquireCanvas(w: number, h: number): { canvas: HTMLCanvasElement; owner: boolean } | null {
  if (w <= 0 || h <= 0) return null;
  const key = keyFor(w, h);
  const pool = pools.get(key);
  if (pool && pool.length > 0) {
    const canvas = pool.pop()!;
    // Clearing is safe here: the canvas is not referenced by anyone else.
    const ctx = canvas.getContext("2d");
    ctx?.clearRect(0, 0, w, h);
    return { canvas, owner: false };
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, owner: true };
}

export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  const key = keyFor(canvas.width, canvas.height);
  let pool = pools.get(key);
  if (!pool) {
    pool = [];
    pools.set(key, pool);
  }
  if (pool.length >= MAX_PER_SIZE) {
    // Pool is full: shrink the backing store so the memory is freed now.
    canvas.width = 0;
    canvas.height = 0;
    return;
  }
  pool.push(canvas);
}

/** Drop every pooled canvas (used when the camera stops / on deep cleanup). */
export function clearCanvasPool(): void {
  for (const pool of pools.values()) {
    for (const canvas of pool) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  pools.clear();
}
