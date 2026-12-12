"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import CameraFeed from "@/components/CameraFeed";
import CameraIndicator from "@/components/CameraIndicator";
import Nav from "@/components/Nav";
import { Brain, Search, ShieldCheck, History } from "lucide-react";

export default function Dashboard() {
  const [objectCount, setObjectCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    import("@/lib/memory").then(({ getObjectCount }) => {
      getObjectCount().then((n) => !cancelled && setObjectCount(n)).catch(() => setObjectCount(0));
    }).catch(() => setObjectCount(0));
    return () => { cancelled = true; };
  }, []);

  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-24 pt-4">
      <CameraIndicator />

      <header className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight">MEMOBUTTON</h1>
          <p className="text-xs text-[var(--muted)]">Visual memory assistant · on-device only</p>
        </div>
        <span className="chip"><ShieldCheck className="h-3.5 w-3.5" /> Local-only</span>
      </header>

      <div className="space-y-4">
        <CameraFeed />

        <section className="card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold">Memory</h2>
            <Link href="/memory" className="text-xs font-semibold text-[var(--accent)]">Open</Link>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Brain className="h-8 w-8 text-[var(--accent)]" aria-hidden />
              <div>
                <p className="text-lg font-bold leading-tight">
                  {objectCount === null ? "…" : `${objectCount} object${objectCount === 1 ? "" : "s"}`}
                </p>
                <p className="text-xs text-[var(--muted)]">saved sightings</p>
              </div>
            </div>
            <Link
              href="/memory"
              className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-2.5 text-xs font-semibold text-[var(--text)]"
            >
              <Search className="h-4 w-4" /> Search
            </Link>
          </div>
        </section>

        <section className="card p-4">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-bold">
            <History className="h-4 w-4 text-[var(--muted)]" /> What this app does
          </h2>
          <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--muted)]">
            <li>· Live camera observation with blur/quality gating</li>
            <li>· On-device AI recognition (TensorFlow.js — free, no keys)</li>
            <li>· Scene + relationship understanding (heuristic, honest labels)</li>
            <li>· Timestamped, evidence-backed memory with automatic location updates</li>
            <li>· Natural-language search in your own words</li>
            <li>· Corrections that apply to the object, not every similar one</li>
          </ul>
        </section>
      </div>

      <Nav />
    </main>
  );
}
