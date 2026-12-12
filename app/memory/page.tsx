"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Nav from "@/components/Nav";
import { getAllObjects, getObject, type StoredObject } from "@/lib/memory";
import { searchMemories, honestNotFoundAnswer, type SearchableObject, type SearchResult } from "@/lib/search";
import { Brain, Search, Clock, MapPin, History, ShieldCheck, CircleAlert, ChevronLeft, ScanSearch } from "lucide-react";
import { Suspense } from "react";

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function ObjectDetail({ objectId, onBack }: { objectId: string; onBack: () => void }) {
  const [obj, setObj] = useState<StoredObject | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);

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
        <h1 className="text-2xl font-black tracking-tight">{obj.name}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
          <span className="chip">
            {obj.status === "VERIFIED" ? <ShieldCheck className="h-3.5 w-3.5" /> : <CircleAlert className="h-3.5 w-3.5" />}
            {obj.status.replace("_", " ")}
          </span>
          <span className="chip">{Math.round(obj.confidence * 100)}% confidence</span>
        </p>
      </header>

      {imageUrl && (
        <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt={`${obj.name} — latest evidence`} className="h-auto w-full" />
        </div>
      )}

      <section className="card p-4">
        <p className="text-xs uppercase tracking-widest text-[var(--muted)]">Latest location</p>
        <p className="mt-1 flex items-center gap-1.5 text-base font-semibold"><MapPin className="h-4 w-4 text-[var(--accent)]" /> {obj.lastSeenScene}</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--muted)]">
          <Clock className="h-3.5 w-3.5" />
          {new Date(obj.lastSeenTimestamp).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}
        </p>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><History className="h-4 w-4 text-[var(--muted)]" /> Sighting history</h2>
        <ol className="space-y-2">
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

      {latest?.relationships && latest.relationships.length > 0 && (
        <section className="card p-4">
          <p className="mb-2 text-xs uppercase tracking-widest text-[var(--muted)]">Latest relationships</p>
          <ul className="space-y-1 text-sm">
            {latest.relationships.slice(0, 6).map((r, i) => (
              <li key={i}>
                <span className="text-[var(--accent)]">{r.subject}</span>
                {" "}{r.predicate.toLowerCase()}{" "}
                <span className="text-[var(--accent)]">{r.object}</span>
              </li>
            ))}
          </ul>
        </section>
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
      history: o.history.map((h) => ({ timestamp: h.timestamp, sceneLabel: h.sceneLabel, relationships: h.relationships })),
    }));
    setResultIds(searchMemories(q, srch));
  }, [query, objects]);

  const displayed = query.trim()
    ? objects.filter((o) => resultIds.some((r) => r.objectId === o.objectId))
    : objects;
  const firstAnswer = resultIds[0]?.answer;

  return (
    <div className="space-y-3">
      {detailId ? (
        <ObjectDetail objectId={detailId} onBack={() => router.push("/memory")} />
      ) : (
        <>
          <header className="mb-4 flex items-center gap-3">
            <Brain className="h-6 w-6 text-[var(--accent)]" aria-hidden />
            <div>
              <h1 className="text-xl font-black tracking-tight">Memory</h1>
              <p className="text-xs text-[var(--muted)]">{objects.length} saved object{objects.length === 1 ? "" : "s"}</p>
            </div>
          </header>

          <div className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
            <Search className="h-4 w-4 text-[var(--muted)]" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Where is my blue bottle?"
              className="w-full bg-transparent text-sm outline-none placeholder:text-[var(--muted)]"
              autoComplete="off"
            />
          </div>

          {query.trim() && firstAnswer && (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-3">
              <p className="text-sm font-semibold leading-relaxed">{firstAnswer}</p>
              {resultIds[0] && (
                <p className="mt-1 text-[10px] uppercase tracking-widest text-[var(--muted)]">
                  {resultIds[0].tag} · {Math.round(resultIds[0].confidence * 100)}% confidence · {resultIds[0].status.replace("_", " ")}
                </p>
              )}
            </div>
          )}

          {query.trim() && !firstAnswer && (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-3">
              <p className="text-sm text-[var(--muted)]">{honestNotFoundAnswer(query)}</p>
            </div>
          )}

          <div className="space-y-2">
            {loading && <p className="text-sm text-[var(--muted)]">Loading…</p>}
            {!loading && displayed.length === 0 && !query.trim() && (
              <p className="rounded-xl border border-dashed border-[var(--line)] p-6 text-center text-sm text-[var(--muted)]">
                No memories yet. Start the camera on the Live tab to begin.
              </p>
            )}
            {displayed.map((o) => (
              <button key={o.objectId} onClick={() => router.push(`/memory?object=${o.objectId}`)} className="card block w-full p-3 text-left transition hover:border-[var(--accent)]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold">{o.name}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--muted)]">
                      <MapPin className="h-3 w-3" /> {o.lastSeenScene}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="chip">
                      {o.status === "VERIFIED" ? "✓ Verified" : o.status === "NEEDS VERIFICATION" ? "Needs check" : "Unidentified"}
                    </span>
                    <p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[var(--muted)]">
                      <Clock className="h-3 w-3" />
                      {formatTime(o.lastSeenTimestamp)}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function MemoryPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 pb-24 pt-4">
      <Suspense fallback={<p className="text-sm text-[var(--muted)]">Loading…</p>}>
        <MemoryContent />
      </Suspense>
      <Nav />
    </main>
  );
}
