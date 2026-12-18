"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import CameraFeed from "@/components/CameraFeed";
import ConsentGate from "@/components/ConsentGate";
import CameraIndicator from "@/components/CameraIndicator";
import { Skeleton as Skel, ConfidenceRing, EmptyState, StatusDot, PageHeader, SectionHeader } from "@/components/ui";
import { getLatestAnalysis, getWarmStatus } from "@/lib/analysis";
import { getLocalEngine } from "@/lib/settings";
import { getYoloStatus } from "@/lib/yolo";
import { getModelName } from "@/lib/detect";
import { getAllObjects, type StoredObject } from "@/lib/memory";
import { Brain, ShieldCheck, History, Camera, Sparkles, ArrowRight, Search, ScanEye } from "lucide-react";
import type { AnalysisResult } from "@/lib/analysis";

function greeting(hour: number): string {
  if (hour < 5) return "Up late";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function todayCount(objects: StoredObject[]): number {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return objects.filter((object) => object.lastSeenTimestamp >= start.getTime()).length;
}

export default function Dashboard() {
  const [objects, setObjects] = useState<StoredObject[]>([]);
  const [loading, setLoading] = useState(true);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [now, setNow] = useState<string>("");
  // Anything derived from the clock, localStorage or worker state must not
  // be read during the first render: SSR would produce different text than
  // the client and React tears the whole tree down on a hydration mismatch.
  const [mounted, setMounted] = useState(false);
  const [warm, setWarm] = useState(getWarmStatus());
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    let cancelled = false;
    getAllObjects()
      .then((all) => { if (!cancelled) setObjects(all); })
      .catch(() => setObjects([]))
      .finally(() => { if (!cancelled) setLoading(false); });
    const timer = setInterval(() => setAnalysis(getLatestAnalysis()), 2000);
    setNow(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    return () => { cancelled = true; clearInterval(timer); };
  }, []);

  useEffect(() => {
    const urls: string[] = [];
    const next: Record<string, string> = {};
    for (const object of objects.slice(0, 3)) {
      if (object.lastImageBlob) {
        const url = URL.createObjectURL(object.lastImageBlob);
        urls.push(url);
        next[object.objectId] = url;
      }
    }
    setThumbs(next);
    return () => { for (const url of urls) URL.revokeObjectURL(url); };
  }, [objects]);

  const recent = objects.slice(0, 3);
  const verified = objects.filter((object) => object.status === "VERIFIED").length;
  const today = todayCount(objects);
  const tfModel = getModelName();

  return (
    <div className="page-stack">
      <CameraIndicator />

      <PageHeader
        eyebrow="MEMOBUTTON · Today"
        title={`${mounted ? greeting(new Date().getHours()) : "Welcome"}.`}
        description="Review what you saw, search your visual memory, and keep the camera ready when you need it."
        icon={Brain}
        actions={
          <>
            <span className="chip"><ShieldCheck className="h-3.5 w-3.5 text-[var(--green)]" aria-hidden="true" /> Local-only</span>
            <Link href="/analysis" className="btn btn-primary">
              <ScanEye className="h-4 w-4" aria-hidden="true" /> Open live analysis
            </Link>
          </>
        }
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(20rem,1fr)]">
        <section className="space-y-4" aria-labelledby="camera-hero-title">
          <SectionHeader
            eyebrow="Camera"
            title="Keep the moment in view"
            titleId="camera-hero-title"
            description="Start the camera for live object detection and automatic memory capture."
          />
          <ConsentGate>
            <CameraFeed />
          </ConsentGate>
        </section>

        <aside className="card overflow-hidden" aria-label="Memory overview">
          <div className="p-4 md:p-5">
            <Link href="/memory" className="group flex min-h-12 items-center gap-3 rounded-xl border border-[var(--line)] bg-white/[0.025] p-3 transition hover:border-[var(--line-strong)] hover:bg-white/[0.045]">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)]/10 text-[var(--accent)]" aria-hidden="true">
                <Search className="h-4.5 w-4.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[var(--type-13)] font-bold">Search your memory</span>
                <span className="mt-0.5 block truncate text-[var(--type-12)] text-[var(--muted)]">Try “Where is my blue bottle?”</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-[var(--muted-2)] transition group-hover:translate-x-0.5 group-hover:text-[var(--text)]" aria-hidden="true" />
            </Link>
          </div>

          <hr className="divider" />

          <section className="p-4 md:p-5" aria-labelledby="ai-status-heading">
            <SectionHeader
              eyebrow="AI status"
              title="Live understanding"
              titleId="ai-status-heading"
            />
            <div className="mt-3 flex justify-end">
              <span className="chip">
                <StatusDot tone={analysis?.ai === "nemotron" ? "accent" : "gray"} />
                {analysis?.engineLabel ?? (warm === "loading" ? "Loading AI model…" : mounted && getLocalEngine() === "yolo" ? (getYoloStatus() === "ready" ? "YOLOv10-nano · ONNX Runtime" : "Loading YOLOv10-nano…") : `TensorFlow · ${tfModel.replace("_", " ")}`)}
              </span>
            </div>

            {analysis ? (
              <div className="mt-4 flex items-center gap-4">
                <ConfidenceRing confidence={analysis.scene.confidence} size={58} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[var(--type-17)] font-bold">{analysis.scene.label}</p>
                  <p className="mt-1 truncate text-[var(--type-13)] text-[var(--muted)]">
                    {analysis.objects.length > 0 ? analysis.objects.slice(0, 4).map((object) => object.label).join(" · ") : "No objects detected"}
                  </p>
                  <p className="mt-1.5 text-[var(--type-12)] text-[var(--muted-2)]">
                    {analysis.motion?.viewpointDrift ? "Camera moving — paused" : analysis.sharp ? "Sharpest frame this second" : "Frame too blurry — detection paused"}
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-[var(--line-strong)] p-4">
                <p className="text-[var(--type-13)] font-semibold">No live frame yet</p>
                <p className="mt-1 text-[var(--type-12)] leading-relaxed text-[var(--muted)]">Start the camera to see scene confidence and detected objects here.</p>
              </div>
            )}

            <Link href="/analysis" className="text-action mt-3">
              Open live analysis <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </section>

          <hr className="divider" />

          <section className="p-4 md:p-5" aria-labelledby="memory-summary-heading">
            <SectionHeader
              eyebrow="Memory"
              title="Recent remembers"
              titleId="memory-summary-heading"
              actions={
                <Link href="/memory" className="text-action">
                  View all <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              }
            />

            <div className="mt-4">
              {loading ? (
                <div className="space-y-2" aria-label="Loading memory summary">
                  <Skel className="h-[4.5rem]" />
                  <Skel className="h-[4.5rem]" />
                </div>
              ) : objects.length === 0 ? (
                <EmptyState
                  icon={Brain}
                  title="No memories yet"
                  message="Point the camera at your belongings. Objects, scenes, and relationships are saved automatically."
                  ctaLabel="Start live analysis"
                  onCta={() => window.location.href = "/analysis"}
                />
              ) : (
                <>
                  <div className="metric-grid">
                    <div className="metric">
                      <p className="metric__value">{objects.length}</p>
                      <p className="metric__label">Objects</p>
                    </div>
                    <div className="metric">
                      <p className="metric__value text-[var(--accent)]">{verified}</p>
                      <p className="metric__label">Verified</p>
                    </div>
                    <div className="metric">
                      <p className="metric__value text-[var(--accent-2)]">{today}</p>
                      <p className="metric__label">Today</p>
                    </div>
                  </div>

                  <div className="object-list mt-4">
                    {recent.map((object) => (
                      <Link key={object.objectId} href={`/memory?object=${object.objectId}`} className="object-row no-underline">
                        {thumbs[object.objectId] ? (
                          <span className="evidence-thumb">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={thumbs[object.objectId]} alt="" />
                          </span>
                        ) : (
                          <span className="evidence-thumb evidence-thumb__placeholder" aria-hidden="true">
                            <Camera className="h-4 w-4" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[var(--type-13)] font-semibold">{object.name}</span>
                          <span className="mt-1 block truncate text-[var(--type-12)] text-[var(--muted)]">
                            {object.lastSeenScene} · {new Date(object.lastSeenTimestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                          </span>
                        </span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[var(--muted-2)]" aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>
        </aside>
      </div>

      <footer className="flex items-center justify-center gap-2 pt-2 text-center text-[var(--type-12)] leading-relaxed text-[var(--muted-2)] md:hidden">
        <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Frames stay on your device. This is a personal prototype, not a science exhibit.</span>
      </footer>
    </div>
  );
}
