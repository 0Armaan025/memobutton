// Object identity matching — pure functions. No DOM.
// Answers: "is this the same physical object I already remember?"

export interface ColorSignature {
  r: number; g: number; b: number;  // 0..255
  warm: number;   // 0..1 fraction warmer-than-cool
  dark: number;   // 0..1 fraction of dark pixels
  bright: number; // 0..1 fraction of bright pixels
}

export interface ObjectCandidate {
  label: string;
  confidence: number;
  color: ColorSignature;
  relativeArea: number; // fraction of frame area
  aspect?: number; // height/width shape signature
  sharp: boolean;
}

export interface StoredObjectLike {
  objectId: string;
  name: string;
  label: string;
  status: "VERIFIED" | "NEEDS VERIFICATION" | "UNIDENTIFIED";
  confidence: number;
  signature?: { color: ColorSignature; relativeArea: number; aspect?: number };
  lastSeenTimestamp: number;
}

export interface IdentityMatch {
  match: boolean;
  objectId?: string;
  confidence: number;
  status: "VERIFIED" | "NEEDS VERIFICATION" | "UNIDENTIFIED";
  reason: string;
}

export function extractColorSignature(
  frame: { data: Uint8ClampedArray | number[]; width: number; height: number },
  box?: [number, number, number, number]
): ColorSignature {
  const w = frame.width, h = frame.height, d = frame.data;
  const x0 = box ? Math.max(0, Math.floor(box[0])) : 0;
  const y0 = box ? Math.max(0, Math.floor(box[1])) : 0;
  const x1 = box ? Math.min(w, Math.floor(box[0] + box[2])) : w;
  const y1 = box ? Math.min(h, Math.floor(box[1] + box[3])) : h;
  const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);

  // sample to a bounded grid for speed
  const stepX = Math.max(1, Math.floor(bw / 48));
  const stepY = Math.max(1, Math.floor(bh / 48));

  let sumR = 0, sumG = 0, sumB = 0, n = 0;
  let warm = 0, dark = 0, bright = 0;
  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const i = (y * w + x) * 4;
      const r = d[i] ?? 0, g = d[i + 1] ?? 0, b = d[i + 2] ?? 0;
      sumR += r; sumG += g; sumB += b; n++;
      if (r > g + 10 && r > b + 10) warm++;
      const mean = (r + g + b) / 3;
      if (mean < 60) dark++;
      if (mean > 180) bright++;
    }
  }
  if (n === 0) return { r: 0, g: 0, b: 0, warm: 0, dark: 0, bright: 0 };
  return {
    r: sumR / n,
    g: sumG / n,
    b: sumB / n,
    warm: warm / n,
    dark: dark / n,
    bright: bright / n,
  };
}

export function relativeArea(box: [number, number, number, number], frameW: number, frameH: number): number {
  const area = box[2] * box[3];
  const frame = frameW * frameH;
  return frame > 0 ? area / frame : 0;
}

const SYNONYMS: Record<string, string[]> = {
  "cell phone": ["mobile phone", "smartphone", "phone"],
  "mobile phone": ["cell phone", "smartphone", "phone"],
  "laptop": ["computer", "macbook"],
  "book": ["novel", "textbook", "magazine"],
  "notebook": ["notepad", "journal", "diary"],
  "bag": ["backpack", "handbag", "suitcase", "purse"],
  "bottle": ["water bottle", "flask"],
  "chair": ["stool", "seat"],
  "couch": ["sofa", "loveseat"],
  "shirt": ["clothing", "dress"],
};

export function sameFamily(a: string, b: string): boolean {
  const la = a.toLowerCase(), lb = b.toLowerCase();
  if (la === lb) return true;
  return (SYNONYMS[la] || []).some((s) => s === lb) || (SYNONYMS[lb] || []).some((s) => s === la);
}

function colorDistance(a: ColorSignature, b: ColorSignature): number {
  // normalise rgb to 0..1; ratios already 0..1
  const dr = (a.r - b.r) / 255;
  const dg = (a.g - b.g) / 255;
  const db = (a.b - b.b) / 255;
  const dw = a.warm - b.warm;
  const dd = a.dark - b.dark;
  const db_ = a.bright - b.bright;
  return Math.sqrt(dr * dr + dg * dg + db * db + dw * dw + dd * dd + db_ * db_);
}

export function matchObject(
  candidate: ObjectCandidate,
  stored: StoredObjectLike[],
  scene?: string
): IdentityMatch {
  if (!stored.length) {
    return { match: false, confidence: 0, status: "UNIDENTIFIED", reason: "no stored objects to compare" };
  }
  if (!stored || stored.length === 0) {
    return { match: false, confidence: 0, status: "UNIDENTIFIED", reason: "no stored objects" };
  }

  let best: { obj: StoredObjectLike; score: number; reason: string } | null = null;
  let sawSameFamily = false;

  for (const o of stored) {
    if (!sameFamily(candidate.label, o.label)) continue;
    sawSameFamily = true;

    const sig = o.signature;
    let colorDist = 0;
    let colorSim = 0.4;
    let sizeSim = 0.5;
    if (sig) {
      colorDist = colorDistance(candidate.color, sig.color);
      // Severe color mismatch cannot be the same physical object
      if (colorDist > 0.65) continue;
      colorSim = Math.max(0, Math.min(1, 1 - colorDist * 2.5));
      const sizeRatio = candidate.relativeArea / Math.max(sig.relativeArea, 1e-6);
      const logR = Math.abs(Math.log(sizeRatio));
      sizeSim = Math.max(0, Math.min(1, 1 - logR / 1.7));
      if (candidate.aspect && sig.aspect) {
        const aspectSim = Math.max(0, Math.min(1, 1 - Math.abs(Math.log(candidate.aspect / sig.aspect)) / 1.2));
        sizeSim = 0.6 * sizeSim + 0.4 * aspectSim;
      }
    }

    const labelSim = 1;
    const score = 0.45 * colorSim + 0.35 * sizeSim + 0.2 * labelSim;
    if (!best || score > best.score) {
      best = { obj: o, score, reason: `color ${colorSim.toFixed(2)} / size ${sizeSim.toFixed(2)}` };
    }
  }

  if (!best) {
    return { match: false, confidence: 0, status: "NEEDS VERIFICATION", reason: sawSameFamily ? "color mismatch with all same-family candidates" : "no same-family candidate" };
  }

  const { obj, score } = best;
  const sharpBoost = candidate.sharp ? 0.05 : -0.05;
  const finalScore = Math.max(0, Math.min(1, score + sharpBoost));

  if (finalScore >= 0.78 && candidate.sharp) {
    return { match: true, objectId: obj.objectId, confidence: finalScore, status: "VERIFIED", reason: `strong match (${best.reason})` };
  }
  if (finalScore >= 0.6) {
    return { match: true, objectId: obj.objectId, confidence: finalScore, status: "NEEDS VERIFICATION", reason: `plausible match (${best.reason})` };
  }
  return { match: false, confidence: finalScore, status: "UNIDENTIFIED", reason: `weak match (${best.reason})` };
}
