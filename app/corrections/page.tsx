"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, EmptyState, Notice, PageHeader, SectionHeader, Skeleton as Skel, StatusDot } from "@/components/ui";
import { getAllObjects, saveCorrection, setObjectStatus, type StoredObject } from "@/lib/memory";
import { buildCorrection, applyCorrection } from "@/lib/corrections";
import { Wrench, Check, ShieldCheck, CircleAlert, Sparkles, PencilLine, CircleHelp, X, ScanEye } from "lucide-react";

export default function CorrectionsPage() {
  const [objects, setObjects] = useState<StoredObject[]>([]);
  const [nameBusy, setNameBusy] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getAllObjects()
      .then(setObjects)
      .catch(() => setObjects([]))
      .finally(() => setLoading(false));
  }, []);

  function startRename(object: StoredObject) {
    setNameBusy(object.objectId);
    setNameInput(object.name);
  }

  async function setStatus(object: StoredObject, status: StoredObject["status"]) {
    await setObjectStatus(object.objectId, status);
    setObjects(objects.map((item) => (item.objectId === object.objectId ? { ...item, status, confidence: status === "VERIFIED" ? Math.max(item.confidence, 0.9) : item.confidence } : item)));
  }

  async function doRename(object: StoredObject) {
    const corrected = nameInput.trim();
    if (!corrected) return;
    const correction = buildCorrection(object.objectId, { originalName: object.name, correctedName: corrected, confirmVerified: true });
    await saveCorrection(correction);
    const updated = applyCorrection({ ...object, name: object.name, status: object.status, confidence: object.confidence, updatedAt: Date.now() }, { originalName: object.name, correctedName: corrected, confirmVerified: true });
    const next = objects.map((item) => (item.objectId === object.objectId ? { ...updated, lastSeenTimestamp: item.lastSeenTimestamp, lastSeenScene: item.lastSeenScene, history: item.history, lastImageBlob: item.lastImageBlob, lastLocations: item.lastLocations, createdAt: item.createdAt } : item));
    setObjects(next);
    setNameBusy(null);
    setToast(`Saved correction: "${object.name}" → "${corrected}" (applies to this object only)`);
    setTimeout(() => setToast(null), 3500);
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Correct and teach"
        title="Fix what the camera learned"
        description="Confirm a detection or rename one object. Every correction stays specific to that object."
        icon={Wrench}
        actions={
          <Link href="/analysis" className="btn btn-primary">
            <ScanEye className="h-4 w-4" aria-hidden="true" /> Capture an object
          </Link>
        }
      />

      {toast && (
        <Notice tone="success" title="Correction saved">
          {toast}
        </Notice>
      )}

      <section className="space-y-4" aria-labelledby="correction-list-heading">
        <SectionHeader
          eyebrow="Objects"
          title={loading ? "Loading saved objects" : `${objects.length} object${objects.length === 1 ? "" : "s"} to review`}
          titleId="correction-list-heading"
          description="Verify a confident detection or mark it uncertain when the name is wrong."
        />

        {loading ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label="Loading corrections">
            <Skel className="h-40" />
            <Skel className="h-40" />
            <Skel className="h-40" />
          </div>
        ) : objects.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title="Nothing to correct yet"
            message="Use the camera to build memory first. Then confirm, rename, or teach the system about your objects here."
            ctaLabel="Open live analysis"
            onCta={() => window.location.href = "/analysis"}
          />
        ) : (
          <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
            {objects.map((object) => (
              <Card key={object.objectId} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate text-[var(--type-15)] font-semibold">
                      {object.status === "VERIFIED" ? <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" /> : <CircleAlert className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />}
                      {object.name}
                    </p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[var(--type-12)] text-[var(--muted)]">
                      <StatusDot tone={object.status === "VERIFIED" ? "green" : object.status === "NEEDS VERIFICATION" ? "amber" : "gray"} />
                      {object.status.replace("_", " ")} · {Math.round(object.confidence * 100)}% · last seen {object.lastSeenScene}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2 border-t border-[var(--line)] pt-4 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
                  <button type="button" onClick={() => setStatus(object, "VERIFIED")} className="btn btn-primary" aria-label={`Confirm ${object.name}`} title="Confirm this object is right">
                    <Check className="h-4 w-4" aria-hidden="true" /> Verify
                  </button>
                  <button type="button" onClick={() => setStatus(object, "NEEDS VERIFICATION")} className="btn btn-secondary" aria-label={`Mark ${object.name} uncertain`} title="Mark this object as uncertain">
                    <CircleHelp className="h-4 w-4" aria-hidden="true" /> Uncertain
                  </button>
                  <button type="button" onClick={() => startRename(object)} className="btn btn-secondary">
                    <PencilLine className="h-4 w-4" aria-hidden="true" /> Rename
                  </button>
                </div>

                {nameBusy === object.objectId && (
                  <div className="mt-4 border-t border-[var(--line)] pt-4">
                    <label className="field__label" htmlFor={`rename-${object.objectId}`}>Correct name</label>
                    <div className="mt-2 flex gap-2">
                      <input
                        id={`rename-${object.objectId}`}
                        value={nameInput}
                        onChange={(event) => setNameInput(event.target.value)}
                        className="input min-w-0 flex-1"
                        autoFocus
                      />
                      <button type="button" onClick={() => doRename(object)} className="btn btn-primary !px-3.5" aria-label="Save correction">
                        <Check className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => setNameBusy(null)} className="btn btn-ghost !px-3.5" aria-label="Cancel rename">
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
