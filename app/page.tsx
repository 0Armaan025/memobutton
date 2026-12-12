"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import CameraFeed from "@/components/CameraFeed";
import CameraIndicator from "@/components/CameraIndicator";
import Nav from "@/components/Nav";
import SceneCard from "@/components/SceneCard";
import { Skeleton as Skel, ConfidenceRing, EmptyState, StatusDot } from "@/components/ui";
import { getLatestAnalysis } from "@/lib/analysis";
import { getAllObjects, type StoredObject } from "@/lib/memory";
import { Brain, Search, ShieldCheck, History, Camera, Sparkles, ArrowRight } from "lucide-react";
import type { AnalysisResult } from "@/lib/analysis";

export default function Dashboard() {
  const [objects, setObjects] = useState<StoredObject[]>([]);
  const [loading, setLoading] = useState(true);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    getAllObjects()
      .then((all) => { if (!cancelled) setObjects(all); })
      .catch(() => setObjects([]))
      .finally(() => { if (!cancelled) setLoading(false); });
    const t = setInterval(() => setAnalysis(getLatestAnalysis()), 2000);
    return () => { cancelled = true; clearInterval(t); };
  }, []);

  const recent = objects.slice(0, 3);
  const verified = objects.filter((o) => o.status === "VERIFIED").length;

  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-24 pt-5">
      <CameraIndicator />

      <header className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="bg-gradient-to-r from-[#5eead4] via-[#a7f3d0] to-[#818cf8] bg-clip-text text-[1.75rem] font-black leading-none tracking-tight text-transparent">
            MEMOBUTTON
          </h1>
          <p className="mt-1.5 text-xs font-medium text-[var(--muted)]">Visual memory assistant · on-device only</p>
        </div>
        <span className="chip"><ShieldCheck className="h-3.5 w-3.5 text-[#34d399]" /> Local-only</span>
      </header>

      {/* live camera hero */}
      <CameraFeed />

      {/* AI status */}
      <section className="card card-hover mt-4 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" /> AI status
          </h2>
          <span className="chip">
            <StatusDot tone={analysis?.ai === "nemotron" ? "accent" : "gray"} />
            {analysis?.ai === "nemotron" ? "Nemotron AI vision" : "Local COCO-SSD"}
          </span>
        </div>
        {analysis ? (
          <div className="mt-3 flex items-center gap-4">
            <ConfidenceRing confidence={analysis.scene.confidence} size={52} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold">{analysis.scene.label}</p>
              <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                {analysis.objects.length > 0 ? analysis.objects.slice(0, 3).map((o) => o.label).join(" · ") : "No objects detected"}
              </p>
              <p className="mt-1 text-[10px] text-[var(--muted-2)]">
                {analysis.sharp ? "Sharpest frame this second" : "Frame too blurry — detection paused"}
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-xs text-[var(--muted)]">Start the camera on the Live tab to begin.</p>
        )}
        <Link href="/analysis" className="mt-3 block text-center text-xs font-semibold text-[var(--accent)]">
          Open live analysis →
        </Link>
      </section>

      {/* memory summary */}
      <section className="card card-hover mt-4 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-bold"><Brain className="h-4 w-4 text-[var(--accent)]" /> Memory</h2>
          <Link href="/memory" className="text-xs font-semibold text-[var(--accent)]">Open</Link>
        </div>

        {loading ? (
          <div className="space-y-2"><Skel className="h-14" /><Skel className="h-14" /></div>
        ) : objects.length === 0 ? (
          <EmptyState
            icon={Brain}
            title="No memories yet"
            message="Point the camera at your belongings — objects, scenes and relationships are saved automatically."
            ctaLabel="Start live analysis"
            onCta={() => window.location.href = "/analysis"}
          />
        ) : (
          <>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-3">
                <p className="text-2xl font-black">{objects.length}</p>
                <p className="text-[10px] uppercase tracking-widest text-[var(--muted)]">Objects</p>
              </div>
              <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-3">
                <p className="text-2xl font-black text-[var(--accent)]">{verified}</p>
                <p className="text-[10px] uppercase tracking-widest text-[var(--muted)]">Verified</p>
              </div>
            </div>
            <div className="space-y-2">
              {recent.map((o) => (
                <Link key={o.objectId} href={`/memory?object=${o.objectId}`} className="flex items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-2.5 transition hover:border-[var(--line-strong)]">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--panel-3)]">
                    <Camera className="h-4 w-4 text-[var(--muted)]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{o.name}</p>
                    <p className="truncate text-[10px] text-[var(--muted)]">{o.lastSeenScene} · {new Date(o.lastSeenTimestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[var(--muted-2)]" />
                </Link>
              ))}
            </div>
          </>
        )}
      </section>

      <footer className="mt-5 flex items-center justify-center gap-2 text-center text-[10px] text-[var(--muted-2)]">
        <History className="h-3 w-3" />
        <span>Frames stay on your device · This is a personal prototype, not a science exhibit</span>
      </footer>

      <Nav />
    </main>
  );
}
