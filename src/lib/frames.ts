// Frame quality assessment — pure functions, no DOM. Used to gate AI analysis.

export interface FrameData {
  data: Uint8ClampedArray | number[]; // RGBA bytes
  width: number;
  height: number;
}

export interface FrameQuality {
  score: number;             // 0..1, higher = better frame
  laplacianVariance: number; // sharpness metric; higher = sharper
  brightness: number;        // mean gray, 0..255
  isBlurry: boolean;         // true when variance is below the sharp threshold
  width: number;
  height: number;
  sharp: boolean;
}

export interface AssessOptions {
  maxSampleWidth?: number; // downsample before analysis
  threshold?: number;      // laplacianVariance below this => blurry
}

const DEFAULTS = {
  maxSampleWidth: 320,
  threshold: 40,
};

export function assessFrame(frame: FrameData, opts: AssessOptions = {}): FrameQuality {
  const maxW = opts.maxSampleWidth ?? DEFAULTS.maxSampleWidth;
  const threshold = opts.threshold ?? DEFAULTS.threshold;
  const { data, width, height } = frame;

  const scale = Math.min(1, maxW / Math.max(width, height));
  const sw = Math.max(1, Math.round(width * scale));
  const sh = Math.max(1, Math.round(height * scale));

  // downsample (bilinear-ish: nearest neighbor sampling) into grayscale
  const gray = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(width - 1, Math.floor(x / scale));
      const sy = Math.min(height - 1, Math.floor(y / scale));
      const i = (sy * width + sx) * 4;
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      gray[y * sw + x] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
  }

  // mean brightness
  let sum = 0;
  for (let i = 0; i < gray.length; i++) sum += gray[i];
  const brightness = sum / gray.length;

  if (sw < 3 || sh < 3) {
    return {
      score: 0,
      laplacianVariance: 0,
      brightness,
      isBlurry: true,
      width,
      height,
      sharp: false,
    };
  }

  // laplacian variance (4-neighbor)
  const lap = new Float32Array((sw - 2) * (sh - 2));
  let n = 0;
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const v = gray[(y - 1) * sw + x] + gray[(y + 1) * sw + x] + gray[y * sw + x - 1] + gray[y * sw + x + 1] - 4 * gray[y * sw + x];
      lap[n++] = v;
    }
  }
  const count = lap.length;
  let mean = 0;
  for (let i = 0; i < count; i++) mean += lap[i];
  mean /= count;
  let variance = 0;
  for (let i = 0; i < count; i++) variance += (lap[i] - mean) ** 2;
  variance /= count;

  const isBlurry = variance < threshold;
  const blurScore = Math.min(1, variance / 400); // saturates at strong sharpness
  const brightnessScore = brightness < 15 ? 0.4 : brightness > 245 ? 0.8 : 1;
  const score = Math.max(0, Math.min(1, 0.75 * blurScore + 0.25 * brightnessScore));

  return {
    score,
    laplacianVariance: variance,
    brightness,
    isBlurry,
    width,
    height,
    sharp: !isBlurry,
  };
}

/** Pick the best candidate. Sharp candidates always beat blurry ones. */
export function selectFrame(candidates: FrameQuality[]): FrameQuality | null {
  if (!candidates.length) return null;
  const sharp = candidates.filter((c) => !c.isBlurry);
  const pool = sharp.length ? sharp : candidates;
  return pool.reduce((a, b) => (b.score > a.score ? b : a));
}


/** Tiny 12x7 grayscale signature of a frame, used to skip re-inference on
 *  static scenes. Returns null when the frame is too small to compare. */
export function sceneSignature(frame: { data: Uint8ClampedArray | number[]; width: number; height: number }): number[] | null {
  const { data, width, height } = frame;
  const cols = 12, rows = 7;
  if (width < 24 || height < 24) return null;
  const out: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = Math.floor(((c + 0.5) / cols) * width);
      const y = Math.floor(((r + 0.5) / rows) * height);
      const i = (y * width + x) * 4;
      out.push(0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0));
    }
  }
  return out;
}

/** Mean absolute difference between two signatures, normalised to 0..1. */
export function signatureDelta(a: number[] | null | undefined, b: number[] | null | undefined): number {
  if (!a || !b || a.length !== b.length) return 1;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length / 255;
}
