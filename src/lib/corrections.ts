// Personal learning — corrections apply to the ONE object that was corrected.
// Never generalizes to every visually similar object.

export interface CorrectionInput {
  originalName: string;
  correctedName: string;
  note?: string;
  confirmVerified?: boolean;
}

export interface CorrectionLike {
  id: string;
  objectId: string;
  originalName: string;
  correctedName: string;
  note?: string;
  timestamp: number;
}

export interface CorrectableObject {
  objectId: string;
  name: string;
  label: string;
  status: "VERIFIED" | "NEEDS VERIFICATION" | "UNIDENTIFIED";
  confidence: number;
  updatedAt: number;
}

export function buildCorrection(objId: string, c: CorrectionInput, now: number = Date.now()): CorrectionLike {
  return {
    id: `corr-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    objectId: objId,
    originalName: c.originalName,
    correctedName: c.correctedName.trim() || c.originalName,
    note: c.note,
    timestamp: now,
  };
}

/** Produce the corrected object (returns a NEW object — never mutates others). */
export function applyCorrection<T extends CorrectableObject>(obj: T, c: CorrectionInput, now: number = Date.now()): T {
  return {
    ...obj,
    name: c.correctedName.trim() || obj.name,
    // a user-confirmed identity tightens status up — never down
    status: c.confirmVerified ? "VERIFIED" : obj.status === "UNIDENTIFIED" ? "NEEDS VERIFICATION" : obj.status,
    confidence: c.confirmVerified ? Math.max(obj.confidence, 0.9) : obj.confidence,
    updatedAt: now,
  };
}

/** A correction may only ever affect ONE object identity. */
export function shouldApplyToObject(targetId: string, correctionForId: string): boolean {
  return targetId === correctionForId;
}
