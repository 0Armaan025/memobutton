// Fast frame enhancement for shaky/blurry captures — pure functions.
// Unsharp masking recovers edge contrast lost to mild motion blur in a few
// milliseconds; it cannot undo severe blur (those frames are still gated).

export interface RgbaFrame {
  data: Uint8ClampedArray | number[];
  width: number;
  height: number;
}

export interface EnhanceOptions {
  amount?: number;   // unsharp strength (default 0.9)
  contrast?: number; // contrast multiplier (default 1.12)
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/** Box-blur (radius 1) of the luminance channel — the unsharp reference. */
function blurredLuminance(frame: RgbaFrame): Float32Array {
  const { data, width, height } = frame;
  const lum = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    lum[i] = 0.2126 * (data[i * 4] ?? 0) + 0.7152 * (data[i * 4 + 1] ?? 0) + 0.0722 * (data[i * 4 + 2] ?? 0);
  }
  const blur = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          sum += lum[ny * width + nx];
          n++;
        }
      }
      blur[y * width + x] = n ? sum / n : lum[y * width + x];
    }
  }
  return blur;
}

/** Unsharp mask + gentle contrast. Returns a new pixel buffer. */
export function enhanceImageData(frame: RgbaFrame, opts: EnhanceOptions = {}): Uint8ClampedArray {
  const amount = opts.amount ?? 0.9;
  const contrast = opts.contrast ?? 1.12;
  const { data, width, height } = frame;
  const blur = blurredLuminance(frame);
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < width * height; i++) {
    const lum = 0.2126 * (data[i * 4] ?? 0) + 0.7152 * (data[i * 4 + 1] ?? 0) + 0.0722 * (data[i * 4 + 2] ?? 0);
    const boost = lum + amount * (lum - blur[i]);
    const adjusted = 128 + (boost - 128) * contrast;
    const delta = adjusted - lum;
    out[i * 4] = clamp255((data[i * 4] ?? 0) + delta);
    out[i * 4 + 1] = clamp255((data[i * 4 + 1] ?? 0) + delta);
    out[i * 4 + 2] = clamp255((data[i * 4 + 2] ?? 0) + delta);
    out[i * 4 + 3] = data[i * 4 + 3] ?? 255;
  }
  return out;
}

/** Enhance a canvas in place. Returns false if the canvas is unavailable. */
export function enhanceCanvas(canvas: HTMLCanvasElement, opts: EnhanceOptions = {}): boolean {
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx || !canvas.width || !canvas.height) return false;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    img.data.set(enhanceImageData({ data: img.data, width: canvas.width, height: canvas.height }, opts));
    ctx.putImageData(img, 0, 0);
    return true;
  } catch {
    return false;
  }
}

function luminance(frame: RgbaFrame): Float32Array {
  const { data, width, height } = frame;
  const out = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    out[i] = 0.2126 * (data[i * 4] ?? 0) + 0.7152 * (data[i * 4 + 1] ?? 0) + 0.0722 * (data[i * 4 + 2] ?? 0);
  }
  return out;
}

/**
 * Estimate integer translation between two frames by SAD search.
 * Used to compensate camera shake when comparing/blending frames.
 * Returns the shift of `curr` relative to `prev` in pixels.
 */
export function estimateShift(
  prev: RgbaFrame,
  curr: RgbaFrame,
  maxShift = 6
): { dx: number; dy: number; score: number } {
  const w = Math.min(prev.width, curr.width);
  const h = Math.min(prev.height, curr.height);
  if (w < 8 || h < 8) return { dx: 0, dy: 0, score: 0 };
  const a = luminance({ data: prev.data, width: w, height: h });
  const b = luminance({ data: curr.data, width: w, height: h });

  let best = { dx: 0, dy: 0, score: Number.POSITIVE_INFINITY };
  for (let dy = -maxShift; dy <= maxShift; dy++) {
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      let sad = 0, n = 0;
      for (let y = 8; y < h - 8; y += 2) {
        const cy = y + dy;
        if (cy < 0 || cy >= h) continue;
        for (let x = 8; x < w - 8; x += 2) {
          const cx = x + dx;
          if (cx < 0 || cx >= w) continue;
          sad += Math.abs(a[y * w + x] - b[cy * w + cx]);
          n++;
        }
      }
      const score = n ? sad / n : Number.POSITIVE_INFINITY;
      if (score < best.score) best = { dx, dy, score };
    }
  }
  return best;
}
