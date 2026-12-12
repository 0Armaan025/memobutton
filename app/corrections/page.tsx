"use client";
import { useEffect, useState } from "react";
import Nav from "@/components/Nav";
import { getAllObjects, saveCorrection, type StoredObject } from "@/lib/memory";
import { buildCorrection, applyCorrection } from "@/lib/corrections";
import { Wrench, Check, ShieldCheck, CircleAlert } from "lucide-react";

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
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-24 pt-4">
      <header className="mb-4 flex items-center gap-3">
        <Wrench className="h-6 w-6 text-[var(--accent)]" aria-hidden />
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
          <p className="rounded-xl border border-dashed border-[var(--line)] p-6 text-center text-sm text-[var(--muted)]">
            Nothing to correct yet. Use the camera to build memory first.
          </p>
        )}
        {objects.map((o) => (
          <div key={o.objectId} className="card p-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold">{o.name}</p>
                <p className="mt-0.5 flex items-center gap-1 text-[10px] text-[var(--muted)]">
                  {o.status === "VERIFIED" ? <ShieldCheck className="h-3 w-3" /> : <CircleAlert className="h-3 w-3" />}
                  {o.status.replace("_", " ")} · {Math.round(o.confidence * 100)}% · last seen {o.lastSeenScene}
                </p>
              </div>
              <button onClick={() => startRename(o)} className="rounded-lg border border-[var(--line)] bg-[var(--panel-2)] px-3 py-2 text-xs font-semibold">
                Rename
              </button>
            </div>
            {nameBusy === o.objectId && (
              <div className="mt-2 flex gap-2">
                <input
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="flex-1 rounded-lg border border-[var(--line)] bg-black/40 px-3 py-2 text-sm outline-none"
                  autoFocus
                />
                <button onClick={() => doRename(o)} className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-bold text-[#0b0d12]" aria-label="Save correction">
                  <Check className="h-4 w-4" />
                </button>
                <button onClick={() => setNameBusy(null)} className="rounded-lg border border-[var(--line)] px-3 py-2 text-xs text-[var(--muted)]">
                  ✕
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <Nav />
    </main>
  );
}
