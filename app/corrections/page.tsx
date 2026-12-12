"use client";
import { useEffect, useState } from "react";
import Nav from "@/components/Nav";
import { Card, EmptyState, StatusDot } from "@/components/ui";
import { getAllObjects, saveCorrection, setObjectStatus, type StoredObject } from "@/lib/memory";
import { buildCorrection, applyCorrection } from "@/lib/corrections";
import { Wrench, Check, ShieldCheck, CircleAlert, Sparkles } from "lucide-react";

export default function CorrectionsPage() {
  const [objects, setObjects] = useState<StoredObject[]>([]);
  const [nameBusy, setNameBusy] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    getAllObjects().then(setObjects).catch(() => setObjects([]));
  }, []);

  function startRename(o: StoredObject) {
    setNameBusy(o.objectId);
    setNameInput(o.name);
  }

  async function setStatus(o: StoredObject, status: StoredObject["status"]) {
    await setObjectStatus(o.objectId, status);
    setObjects(objects.map((x) => (x.objectId === o.objectId ? { ...x, status, confidence: status === "VERIFIED" ? Math.max(x.confidence, 0.9) : x.confidence } : x)));
  }

  async function doRename(o: StoredObject) {
    const corrected = nameInput.trim();
    if (!corrected) return;
    const c = buildCorrection(o.objectId, { originalName: o.name, correctedName: corrected, confirmVerified: true });
    await saveCorrection(c);
    const updated = applyCorrection({ ...o, name: o.name, status: o.status, confidence: o.confidence, updatedAt: Date.now() }, { originalName: o.name, correctedName: corrected, confirmVerified: true });
    const next = objects.map((x) => (x.objectId === o.objectId ? { ...updated, lastSeenTimestamp: x.lastSeenTimestamp, lastSeenScene: x.lastSeenScene, history: x.history, lastImageBlob: x.lastImageBlob, lastLocations: x.lastLocations, createdAt: x.createdAt } : x));
    setObjects(next);
    setNameBusy(null);
    setToast(`Saved correction: "${o.name}" → "${corrected}" (applies to this object only)`);
    setTimeout(() => setToast(null), 3500);
  }

  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-24 pt-5">
      <header className="mb-4 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)]">
          <Wrench className="h-5 w-5 text-[var(--accent)]" aria-hidden />
        </div>
        <div>
          <h1 className="text-xl font-black tracking-tight">Correct &amp; teach</h1>
          <p className="text-xs text-[var(--muted)]">Corrections apply to this object only — never generalize.</p>
        </div>
      </header>

      {toast && (
        <div className="mb-3 rounded-xl border border-emerald-900/50 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-300">
          {toast}
        </div>
      )}

      <div className="space-y-2">
        {objects.length === 0 && (
          <EmptyState
            icon={Sparkles}
            title="Nothing to correct yet"
            message="Use the camera to build memory first — then confirm, rename or teach the system about your objects here."
          />
        )}
        {objects.map((o) => (
          <Card key={o.objectId} className="p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                  {o.status === "VERIFIED" ? <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" /> : <CircleAlert className="h-4 w-4 shrink-0 text-amber-300" />}
                  {o.name}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-[10px] text-[var(--muted)]">
                  <StatusDot tone={o.status === "VERIFIED" ? "green" : o.status === "NEEDS VERIFICATION" ? "amber" : "gray"} />
                  {o.status.replace("_", " ")} · {Math.round(o.confidence * 100)}% · last seen {o.lastSeenScene}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button onClick={() => setStatus(o, "VERIFIED")} className="btn btn-primary !px-3 !py-2 !text-xs !h-9" aria-label={`Confirm ${o.name}`} title="Confirm this object is right">
                  ✓ Verify
                </button>
                <button onClick={() => setStatus(o, "NEEDS VERIFICATION")} className="btn btn-secondary !px-3 !py-2 !text-xs !h-9" aria-label={`Mark ${o.name} uncertain`} title="Mark this object as uncertain">
                  ? Check
                </button>
                <button onClick={() => startRename(o)} className="btn btn-secondary !px-3 !py-2 !text-xs !h-9">
                  Rename
                </button>
              </div>
            </div>
            {nameBusy === o.objectId && (
              <div className="mt-2 flex gap-2">
                <input
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="flex-1 rounded-xl border border-[var(--line)] bg-black/40 px-3 py-2.5 text-sm outline-none transition focus:border-[var(--accent)]"
                  autoFocus
                />
                <button onClick={() => doRename(o)} className="btn btn-primary !px-3.5" aria-label="Save correction">
                  <Check className="h-4 w-4" />
                </button>
                <button onClick={() => setNameBusy(null)} className="btn btn-ghost !px-3.5" aria-label="Cancel">✕</button>
              </div>
            )}
          </Card>
        ))}
      </div>

      <Nav />
    </main>
  );
}
