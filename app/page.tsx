"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import CameraFeed from "@/components/CameraFeed";
import ConsentGate from "@/components/ConsentGate";
import CameraIndicator from "@/components/CameraIndicator";
import { Skeleton as Skel, ConfidenceRing, EmptyState, StatusDot } from "@/components/ui";
import { getLatestAnalysis } from "@/lib/analysis";
import { getModelName } from "@/lib/detect";
import { getAllObjects, type StoredObject } from "@/lib/memory";
import { Brain, ShieldCheck, History, Camera, Sparkles, ArrowRight, Search, Sun } from "lucide-react";
import type { AnalysisResult } from "@/lib/analysis";

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Up late";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function todayCount(objects: StoredObject[]): number {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  return objects.filter((o) => o.lastSeenTimestamp >= start.getTime()).length;
}

export default function Dashboard() {
  const [objects, setObjects] = useState<StoredObject[]>([]);
  const [loading, setLoading] = useState(true);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [now, setNow] = useState<string>("");
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    getAllObjects()
      .then((all) => { if (!cancelled) setObjects(all); })
      .catch(() => setObjects([]))
      .finally(() => { if (!cancelled) setLoading(false); });
    const t = setInterval(() => setAnalysis(getLatestAnalysis()), 2000);
    setNow(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    return () => { cancelled = true; clearInterval(t); };
  }, []);

  useEffect(() => {
    const urls: string[] = [];
    const next: Record<string, string> = {};
    for (const o of objects.slice(0, 3)) {
      if (o.lastImageBlob) { const u = URL.createObjectURL(o.lastImageBlob); urls.push(u); next[o.objectId] = u; }
    }
    setThumbs(next);
    return () => { for (const u of urls) URL.revokeObjectURL(u); };
  }, [objects]);

  const recent = objects.slice(0, 3);
  const verified = objects.filter((o) => o.status === "VERIFIED").length;
  const today = todayCount(objects);
  const tfModel = getModelName();

  return (
    <>
      <CameraIndicator />

      <header className="mb-4 flex items-center justify-between gap-3 md:mb-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-[var(--muted)]">{greeting()}</p>
          <h1 className="mt-0.5 bg-gradient-to-r from-[#5eead4] via-[#a7f3d0] to-[#818cf8] bg-clip-text text-[1.75rem] font-black leading-none tracking-tight text-transparent md:text-[2.5rem]">
            MEMOBUTTON
          </h1>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--muted)] md:text-sm">
            <Sun className="h-3.5 w-3.5" /> {now || "—"} · on-device only
          </p>
        </div>
        <span className="chip"><ShieldCheck className="h-3.5 w-3.5 text-[#34d399]" /> Local-only</span>
      </header>

      <div className="grid gap-4 lg:gap-6 xl:grid-cols-[1.35fr_1fr]">
        {/* LEFT: camera + AI status */}
        <div className="space-y-4 md:space-y-5">
          {/* live camera hero */}
          <ConsentGate><CameraFeed /></ConsentGate>

          {/* AI status */}
          <section className="card card-hover p-4 md:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" /> AI status
              </h2>
              <span className="chip">
                <StatusDot tone={analysis?.ai === "nemotron" ? "accent" : "gray"} />
                {analysis?.engineLabel ?? `TensorFlow · ${tfModel.replace("_", " ")}`}
              </span>
            </div>
            {analysis ? (
              <div className="mt-3 flex items-center gap-4">
                <ConfidenceRing confidence={analysis.scene.confidence} size={56} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold md:text-lg">{analysis.scene.label}</p>
                  <p className="mt-0.5 truncate text-xs text-[var(--muted)] md:text-sm">
                    {analysis.objects.length > 0 ? analysis.objects.slice(0, 4).map((o) => o.label).join(" · ") : "No objects detected"}
                  </p>
                  <p className="mt-1 text-[10px] text-[var(--muted-2)]">
                    {analysis.motion?.viewpointDrift ? "Camera moving — paused" : analysis.sharp ? "Sharpest frame this second" : "Frame too blurry — detection paused"}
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
        </div>

        {/* RIGHT: memory */}
        <div className="space-y-4 md:space-y-5">
          <section className="card card-hover p-4 md:p-5">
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
                <div className="mb-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-3">
                    <p className="text-xl font-black md:text-2xl">{objects.length}</p>
                    <p className="mt-0.5 text-[10px] uppercase tracking-widest text-[var(--muted)]">Objects</p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-3">
                    <p className="text-xl font-black text-[var(--accent)] md:text-2xl">{verified}</p>
                    <p className="mt-0.5 text-[10px] uppercase tracking-widest text-[var(--muted)]">Verified</p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-3">
                    <p className="text-xl font-black text-[var(--accent-2)] md:text-2xl">{today}</p>
                    <p className="mt-0.5 text-[10px] uppercase tracking-widest text-[var(--muted)]">Today</p>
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

          <Link href="/memory" className="card card-hover flex items-center gap-3 p-4">
            <Search className="h-5 w-5 text-[var(--accent)]" />
            <div className="flex-1">
              <p className="text-sm font-bold">Search your memory</p>
              <p className="text-xs text-[var(--muted)]">&ldquo;Where is my blue bottle?&rdquo;</p>
            </div>
            <ArrowRight className="h-4 w-4 text-[var(--muted-2)]" />
          </Link>
        </div>
      </div>

      <footer className="mt-6 flex items-center justify-center gap-2 text-center text-[10px] text-[var(--muted-2)] md:hidden">
        <History className="h-3 w-3" />
        <span>Frames stay on your device · This is a personal prototype, not a science exhibit</span>
      </footer>
    </>
  );
}
