"use client";
import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { EmptyState, Pill, Skeleton as Skel, StatusDot } from "@/components/ui";
import { getAllObjects, getObject, deleteObject, type StoredObject } from "@/lib/memory";
import { searchMemories, honestNotFoundAnswer, type SearchableObject, type SearchResult } from "@/lib/search";
import { Brain, Search, Clock, MapPin, History, ShieldCheck, CircleAlert, ChevronLeft, ScanSearch, Sparkles, Trash2 } from "lucide-react";

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function ObjectDetail({ objectId, onBack, onClose }: { objectId: string; onBack: () => void; onClose?: () => void }) {
  const [obj, setObj] = useState<StoredObject | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getObject(objectId).then((o) => {
      if (cancelled) return;
      if (!o) { onBack(); return; }
      setObj(o);
      if (o.lastImageBlob) setImageUrl(URL.createObjectURL(o.lastImageBlob));
    }).catch(() => onBack());
    return () => { cancelled = true; };
  }, [objectId, onBack]);

  useEffect(() => {
    return () => { if (imageUrl) URL.revokeObjectURL(imageUrl); };
  }, [imageUrl]);

  if (!obj) return null;
  const latest = obj.history[obj.history.length - 1];

  return (
    <div className="space-y-3">
      <button onClick={onBack} className="flex items-center gap-1 text-xs text-[var(--muted)]" aria-label="Back to memory">
        <ChevronLeft className="h-4 w-4" /> Back
      </button>

      <header>
        <h1 className="text-[1.75rem] font-black tracking-tight md:text-[2rem]">{obj.name}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
          <Pill tone={obj.status === "VERIFIED" ? "good" : obj.status === "NEEDS VERIFICATION" ? "warn" : "neutral"}>
            {obj.status === "VERIFIED" ? <ShieldCheck className="h-3.5 w-3.5" /> : <CircleAlert className="h-3.5 w-3.5" />}
            {obj.status.replace("_", " ")}
          </Pill>
          <Pill tone="neutral">{Math.round(obj.confidence * 100)}% confidence</Pill>
        </p>
      </header>

      {imageUrl && (
        <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt={`${obj.name} — latest evidence`} className="h-auto w-full" />
        </div>
      )}

      <section className="card p-4">
        <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Latest location</p>
        <p className="mt-1 flex items-center gap-1.5 text-base font-semibold"><MapPin className="h-4 w-4 text-[var(--accent)]" /> {obj.lastSeenScene}</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--muted)]">
          <Clock className="h-3.5 w-3.5" />
          {new Date(obj.lastSeenTimestamp).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}
        </p>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><History className="h-4 w-4 text-[var(--muted)]" /> Sighting history</h2>
        <ol className="space-y-2.5">
          {[...obj.history].reverse().slice(0, 10).map((s) => (
            <li key={s.id} className="border-l-2 border-[var(--line)] pl-3">
              <p className="text-sm font-semibold">{s.sceneLabel}</p>
              <p className="text-xs text-[var(--muted)]">
                {new Date(s.timestamp).toLocaleString([], { hour: "numeric", minute: "2-digit", month: "short", day: "numeric" })}
                {" · "}{Math.round(s.confidence * 100)}% · {s.status.replace("_", " ")}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {latest?.notes && (
        <section className="card p-4">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Scene notes</p>
          <p className="text-sm text-[var(--text)]">{latest.notes}</p>
        </section>
      )}

      {latest?.relationships && latest.relationships.length > 0 && (
        <section className="card p-4">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Latest relationships</p>
          <ul className="space-y-1.5 text-sm">
            {latest.relationships.slice(0, 6).map((r, i) => (
              <li key={i}>
                <span className="text-[var(--accent)]">{r.subject}</span>
                <span className="text-[var(--muted)]"> {r.predicate.toLowerCase()} </span>
                <span className="text-[var(--accent)]">{r.object}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex gap-2">
        <button onClick={() => setConfirmDelete((v) => !v)} className="btn btn-secondary flex-1 !text-red-300" style={{ borderColor: "rgba(248,113,113,0.3)" }}>
          <Trash2 className="h-4 w-4" /> Remove this object
        </button>
        {onClose && <button onClick={onClose} className="btn btn-secondary">Close</button>}
      </div>
      {confirmDelete && (
        <p className="rounded-xl border border-red-900/50 bg-red-950/40 p-3 text-xs text-red-200">
          This permanently deletes "{obj.name}" and all its sightings.
          <button
            onClick={async () => { await deleteObject(obj.objectId); onBack(); }}
            className="btn btn-danger mt-2 w-full text-xs"
          >
            Confirm permanent delete
          </button>
        </p>
      )}
    </div>
  );
}

function MemoryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const detailId = searchParams.get("object");

  const [objects, setObjects] = useState<StoredObject[]>([]);
  const [query, setQuery] = useState("");
  const [resultIds, setResultIds] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getAllObjects()
      .then((all) => { if (!cancelled) setObjects(all); })
      .catch(() => setObjects([]))
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) { setResultIds([]); return; }
    const srch: SearchableObject[] = objects.map((o) => ({
      objectId: o.objectId,
      name: o.name,
      label: o.label,
      status: o.status,
      confidence: o.confidence,
      lastSeenTimestamp: o.lastSeenTimestamp,
      lastSeenScene: o.lastSeenScene,
      lastLocations: o.lastLocations,
      history: o.history.map((h) => ({ timestamp: h.timestamp, sceneLabel: h.sceneLabel, ocrText: h.ocrText, notes: h.notes, relationships: h.relationships })),
    }));
    setResultIds(searchMemories(q, srch));
  }, [query, objects]);

  const displayed = query.trim()
    ? objects.filter((o) => resultIds.some((r) => r.objectId === o.objectId))
    : objects;
  const firstAnswer = resultIds[0]?.answer;

  return (
    <div className="space-y-4 md:space-y-5">
      <header className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)] md:h-14 md:w-14">
          <Brain className="h-5 w-5 text-[var(--accent)] md:h-6 md:w-6" aria-hidden />
        </div>
        <div>
          <h1 className="text-xl font-black tracking-tight md:text-2xl">Memory</h1>
          <p className="text-xs text-[var(--muted)] md:text-sm">{objects.length} saved object{objects.length === 1 ? "" : "s"}</p>
        </div>
      </header>

      {/* search */}
      <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 shadow-lg shadow-black/30 transition focus-within:border-[var(--accent)]">
        <Search className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Where is my blue bottle?"
          className="w-full bg-transparent text-sm outline-none md:text-base"
          autoComplete="off"
        />
        {query && (
          <button onClick={() => setQuery("")} className="text-xs text-[var(--muted)] hover:text-[var(--text)]" aria-label="Clear search">✕</button>
        )}
      </div>

      {query.trim() && firstAnswer && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-3">
          <p className="text-sm font-semibold leading-relaxed md:text-base">{firstAnswer}</p>
          {resultIds[0] && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-[var(--muted)]">
              <Sparkles className="h-3 w-3" /> {resultIds[0].tag} · {Math.round(resultIds[0].confidence * 100)}% · {resultIds[0].status.replace("_", " ")}
            </p>
          )}
        </div>
      )}

      {query.trim() && !firstAnswer && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-3">
          <p className="text-sm text-[var(--muted)]">{honestNotFoundAnswer(query)}</p>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[1fr_1.1fr]">
        {/* list column */}
        <div className="space-y-2">
          {loading && (
            <div className="space-y-2"><Skel className="h-16" /><Skel className="h-16" /><Skel className="h-16" /></div>
          )}
          {!loading && displayed.length === 0 && !query.trim() && (
            <EmptyState
              icon={ScanSearch}
              title="No memories yet"
              message="Point the camera at your belongings — objects, scenes and relationships are saved automatically."
              ctaLabel="Start live analysis"
              onCta={() => router.push("/analysis")}
            />
          )}
          {displayed.map((o) => (
            <button key={o.objectId} onClick={() => router.push(`/memory?object=${o.objectId}`)} className="card card-hover block w-full p-3 text-left">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold md:text-base">{o.name}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--muted)]">
                    <MapPin className="h-3 w-3 shrink-0" /> <span className="truncate">{o.lastSeenScene}</span>
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <Pill tone={o.status === "VERIFIED" ? "good" : o.status === "NEEDS VERIFICATION" ? "warn" : "neutral"}>
                    {o.status === "VERIFIED" ? "✓ Verified" : o.status === "NEEDS VERIFICATION" ? "Needs check" : "Unidentified"}
                  </Pill>
                  <p className="flex items-center gap-1 text-[10px] text-[var(--muted-2)]">
                    <Clock className="h-3 w-3" /> {formatTime(o.lastSeenTimestamp)}
                  </p>
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* detail column (desktop) / full below (mobile) */}
        {detailId ? (
          <div className="md:sticky md:top-8 md:self-start">
            <ObjectDetail objectId={detailId} onBack={() => router.push("/memory")} onClose={() => router.push("/memory")} />
          </div>
        ) : (
          <div className="hidden md:block" aria-hidden>
            <div className="empty-state flex flex-col items-center gap-3 h-full justify-center">
              <ScanSearch className="h-10 w-10 text-[var(--muted-2)]" />
              <p className="text-sm font-bold text-[var(--muted)]">Pick an object</p>
              <p className="max-w-xs text-xs text-[var(--muted-2)]">Details, evidence image, timestamps and full history will appear here.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function MemoryPage() {
  return (
    <Suspense fallback={<p className="text-sm text-[var(--muted)]">Loading…</p>}>
      <MemoryContent />
    </Suspense>
  );
}
