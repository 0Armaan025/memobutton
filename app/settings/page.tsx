"use client";
import { useEffect, useState } from "react";
import Nav from "@/components/Nav";
import { getObjectCount, getAllObjects, deleteAll, exportAll } from "@/lib/memory";
import { Settings, ShieldCheck, Download, Trash2, RotateCw, Camera } from "lucide-react";

export default function SettingsPage() {
  const [count, setCount] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    getObjectCount().then(setCount).catch(() => setCount(0));
  }, []);

  async function handleExport() {
    const json = await exportAll();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "memobutton-export.json";
    a.click();
    URL.revokeObjectURL(url);
    setMessage("Export ready — download started.");
  }

  async function handleDelete() {
    await deleteAll();
    setCount(0);
    setConfirmDelete(false);
    setMessage("All memories deleted.");
  }

  async function handleRefresh() {
    setCount(await getObjectCount().catch(() => 0));
    setMessage("Refreshed.");
  }

  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-24 pt-4">
      <header className="mb-4 flex items-center gap-3">
        <Settings className="h-6 w-6 text-[var(--accent)]" aria-hidden />
        <div>
          <h1 className="text-xl font-black tracking-tight">Settings</h1>
          <p className="text-xs text-[var(--muted)]">Privacy-first · local-only</p>
        </div>
      </header>

      <section className="card mb-3 p-4">
        <h2 className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-4 w-4 text-[var(--accent)]" /> Privacy</h2>
        <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--muted)]">
          <li>· Camera frames are analyzed on-device and never uploaded.</li>
          <li>· Memory stays in this browser&apos;s IndexedDB.</li>
          <li>· No audio recording. No telemetry. No accounts.</li>
          <li>· Clear consent is required before other people are recorded — pause before sharing space.</li>
        </ul>
      </section>

      <section className="card mb-3 p-4">
        <h2 className="flex items-center gap-2 text-sm font-bold"><Camera className="h-4 w-4 text-[var(--muted)]" /> Camera</h2>
        <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
          Live camera requires HTTPS or localhost on the phone. Camera errors are shown on-screen with a fix suggestion.
        </p>
      </section>

      <section className="card mb-3 p-4">
        <h2 className="text-sm font-bold">Storage</h2>
        <p className="mt-1 text-xs text-[var(--muted)]">{count === null ? "…" : `${count} object${count === 1 ? "" : "s"} stored`}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={handleRefresh} className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-2.5 text-xs font-semibold">
            <RotateCw className="h-4 w-4" /> Refresh
          </button>
          <button onClick={handleExport} className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-2.5 text-xs font-semibold">
            <Download className="h-4 w-4" /> Export JSON
          </button>
          {!confirmDelete ? (
            <button onClick={() => setConfirmDelete(true)} className="flex items-center gap-2 rounded-xl border border-red-900/50 bg-red-950/40 px-4 py-2.5 text-xs font-semibold text-red-300">
              <Trash2 className="h-4 w-4" /> Delete all
            </button>
          ) : (
            <button onClick={handleDelete} className="flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white">
              <Trash2 className="h-4 w-4" /> Confirm delete
            </button>
          )}
        </div>
        {message && <p className="mt-2 text-xs text-[var(--accent)]">{message}</p>}
      </section>

      <section className="card p-4">
        <h2 className="text-sm font-bold">Honest scope</h2>
        <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--muted)]">
          <li>· Detection: COCO-SSD (free, on-device). It knows common objects — not books, wallets, keys or headphones.</li>
          <li>· Scene understanding is heuristic (dining/study/bedroom/living/shelf) — labels are honestly marked as heuristic.</li>
          <li>· No cloud processing; no wearable-camera hardware integration yet.</li>
          <li>· No GPS or "current location" claims — only last-seen locations.</li>
        </ul>
      </section>

      <Nav />
    </main>
  );
}
