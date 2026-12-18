"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, EmptyState, Pill, Skeleton } from "@/components/ui";
import { getAllObjects, type StoredObject } from "@/lib/memory";
import {
  dailyDigest,
  dayKey,
  exportCsv,
  exportJson,
  groupByDay,
  habits,
  locationHotspots,
  type DayBucket,
  type Habit,
  type Hotspot,
} from "@/lib/insights";
import { Database, Download, FileJson, FileSpreadsheet, Lightbulb, MapPin, Repeat } from "lucide-react";

const DAY_STRIP = 14;
const HOTSPOT_LIMIT = 6;
const HABIT_LIMIT = 8;
const BAR_MAX_HEIGHT = 56;

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function shortDayLabel(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString([], { weekday: "short", day: "numeric" });
}

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function LoadingState() {
  return (
    <div className="space-y-4 md:space-y-5">
      <div className="card p-4 md:p-5">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-3 h-6 w-64" />
        <Skeleton className="mt-3 h-3 w-full" />
        <Skeleton className="mt-2 h-3 w-4/5" />
      </div>
      <div className="card p-4 md:p-5">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="mt-3 h-16 w-full" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="card p-4 md:p-5">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="mt-3 h-8 w-full" />
        </div>
        <div className="card p-4 md:p-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="mt-3 h-8 w-full" />
        </div>
      </div>
    </div>
  );
}

export default function InsightsPage() {
  const router = useRouter();
  const [objects, setObjects] = useState<StoredObject[]>([]);
  const [loading, setLoading] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    let cancelled = false;
    getAllObjects()
      .then((all) => { if (!cancelled) setObjects(all); })
      .catch(() => { if (!cancelled) setObjects([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return (
      <div className="space-y-4 md:space-y-5">
        <header className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] md:h-14 md:w-14">
            <Lightbulb className="h-5 w-5 text-[var(--accent)] md:h-6 md:w-6" aria-hidden />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight md:text-2xl">Insights</h1>
            <p className="text-xs text-[var(--muted)] md:text-sm">Patterns in what your camera remembers.</p>
          </div>
        </header>
        <LoadingState />
      </div>
    );
  }

  const digest = dailyDigest(objects);
  const days: DayBucket[] = groupByDay(objects).slice(0, DAY_STRIP);
  const hotspots: Hotspot[] = locationHotspots(objects, HOTSPOT_LIMIT);
  const habitList: Habit[] = habits(objects).slice(0, HABIT_LIMIT);
  const maxTotal = days.reduce((m, d) => Math.max(m, d.total), 0);
  const totalSightings = days.reduce((n, d) => n + d.total, 0);
  // Never read the clock during render: the server's day and the
  // browser's day differ across timezones, which is a hydration mismatch.
  const stamp = mounted ? dayKey(Date.now()) : "";

  return (
    <div className="space-y-4 md:space-y-5">
      <header className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] md:h-14 md:w-14">
          <Lightbulb className="h-5 w-5 text-[var(--accent)] md:h-6 md:w-6" aria-hidden />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-black tracking-tight md:text-2xl">Insights</h1>
          <p className="text-xs text-[var(--muted)] md:text-sm">Patterns in what your camera remembers — daily digest, location hotspots and habits.</p>
        </div>
      </header>

      {objects.length === 0 ? (
        <EmptyState
          icon={Database}
          title="Nothing to analyze yet"
          message="Insights are built only from real sightings. Point the camera at your belongings and the digest, hotspots and habits fill in on their own."
          ctaLabel="Start live analysis"
          onCta={() => router.push("/analysis")}
        />
      ) : (
        <>
          {/* Today's digest */}
          <Card className="p-4 md:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Today&apos;s digest</p>
                <h2 className="mt-0.5 text-lg font-black tracking-tight md:text-xl">{digest.headline}</h2>
              </div>
              <Pill tone="accent">
                {new Date().toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}
              </Pill>
            </div>
            <ul className="mt-3 space-y-1.5">
              {digest.bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-2 text-xs leading-relaxed text-[var(--muted)] md:text-sm">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" aria-hidden />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </Card>

          {/* 14-day strip */}
          <Card className="p-4 md:p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Last 14 days with sightings</p>
              <Pill tone="neutral">{plural(days.length, "active day")}</Pill>
            </div>
            {days.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--muted)]">No sightings recorded in the last 14 days.</p>
            ) : (
              <div className="mt-3 flex items-end gap-1.5 overflow-x-auto pb-1">
                {days.map((d) => {
                  const barHeight = maxTotal > 0 ? Math.max(6, Math.round((d.total / maxTotal) * BAR_MAX_HEIGHT)) : 6;
                  const scenes = d.scenes.map((s) => `${s.scene} (${s.count})`).join(", ") || "no scene labels";
                  const tip = `${d.label} — ${plural(d.total, "sighting")} · ${scenes}`;
                  return (
                    <div key={d.date} tabIndex={0} title={tip} aria-label={tip} className="flex min-w-10 flex-1 flex-col items-center gap-1.5 rounded-md focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]">
                      <span className="text-[10px] font-bold text-[var(--muted)]">{d.total}</span>
                      <div className="flex h-14 w-full items-end rounded-md bg-[var(--panel-2)]">
                        <div className="w-full rounded-md bg-[var(--accent)]" style={{ height: barHeight }} />
                      </div>
                      <span className="whitespace-nowrap text-[9px] text-[var(--muted-2)]">{shortDayLabel(d.date)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            {/* Location hotspots */}
            <Card className="p-4 md:p-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Location hotspots</p>
                <Pill tone="neutral">{plural(totalSightings, "sighting")}</Pill>
              </div>
              {hotspots.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--muted)]">No scenes recorded yet.</p>
              ) : (
                <ol className="mt-3 flex flex-wrap gap-2">
                  {hotspots.map((h, i) => {
                    const tip = `${h.scene} — ${plural(h.count, "sighting")} · ${pct(h.share)} of all sightings`;
                    return (
                      <li key={h.scene}>
                        <span className="chip" title={tip}>
                          <span className="text-[var(--muted-2)]">{i + 1}</span>
                          <MapPin className="h-3 w-3 text-[var(--accent)]" aria-hidden />
                          <span className="font-semibold">{h.scene}</span>
                          <span className="text-[var(--muted-2)]">{h.count} · {pct(h.share)}</span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>

            {/* Habits */}
            <Card className="p-4 md:p-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Habits</p>
                <Pill tone="neutral">{plural(habitList.length, "roaming object")}</Pill>
              </div>
              {habitList.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--muted)]">No object has been seen in more than one scene yet.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {habitList.map((h) => (
                    <li key={h.objectId} className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-3 py-2">
                      <p className="text-sm font-semibold">
                        {h.name}{" "}
                        <span className="font-normal text-[var(--muted)]">
                          — usually {h.usualScene} ({pct(h.usualShare)}), {plural(h.moves, "move")}
                        </span>
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--muted-2)]">
                        <Repeat className="h-3 w-3" aria-hidden />
                        {h.usualScene} is the most frequent scene · {pct(h.usualShare)} of its sightings
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {/* Export */}
          <Card className="p-4 md:p-5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Export</p>
            <p className="mt-1 text-xs text-[var(--muted)]">Everything stays on this device — the files are generated in your browser and never uploaded.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={() => downloadFile(`memobutton-insights-${stamp}.csv`, exportCsv(objects), "text/csv;charset=utf-8")}
                className="btn btn-secondary text-xs"
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden /> Download CSV
              </button>
              <button
                onClick={() => downloadFile(`memobutton-insights-${stamp}.json`, exportJson(objects), "application/json")}
                className="btn btn-secondary text-xs"
              >
                <FileJson className="h-4 w-4" aria-hidden /> Download JSON
              </button>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}