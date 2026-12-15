"use client";
import { useCallback, useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { EmptyState, Notice, PageHeader, Pill, SectionHeader, Skeleton as Skel } from "@/components/ui";
import { getAllObjects, getObject, deleteObject, type StoredObject } from "@/lib/memory";
import { searchMemories, honestNotFoundAnswer, type SearchableObject, type SearchResult } from "@/lib/search";
import { Brain, Search, Clock, MapPin, History, ShieldCheck, CircleAlert, ChevronLeft, ScanSearch, Sparkles, Trash2, Camera, PencilLine, X, ScanEye } from "lucide-react";

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function EvidenceThumbnail({ blob, alt }: { blob: Blob | null; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  if (url) {
    return (
      <span className="evidence-thumb">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={alt} />
      </span>
    );
  }

  return (
    <span className="evidence-thumb evidence-thumb__placeholder" aria-hidden="true">
      <Camera className="h-4 w-4" />
    </span>
  );
}

function ObjectDetail({ objectId, onBack, onClose, onDeleted }: { objectId: string; onBack: () => void; onClose?: () => void; onDeleted: (objectId: string) => void }) {
  const [obj, setObj] = useState<StoredObject | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getObject(objectId).then((object) => {
      if (cancelled) return;
      if (!object) { onBack(); return; }
      setObj(object);
      setLoading(false);
      if (object.lastImageBlob) setImageUrl(URL.createObjectURL(object.lastImageBlob));
    }).catch(() => onBack());
    return () => { cancelled = true; };
  }, [objectId, onBack]);

  useEffect(() => {
    return () => { if (imageUrl) URL.revokeObjectURL(imageUrl); };
  }, [imageUrl]);

  if (loading) {
    return (
      <div className="card space-y-3 p-4" aria-label="Loading object details">
        <Skel className="h-6 w-1/3" />
        <Skel className="aspect-video w-full" />
        <Skel className="h-24 w-full" />
      </div>
    );
  }

  if (!obj) return null;
  const latest = obj.history[obj.history.length - 1];

  return (
    <article className="card overflow-hidden" aria-labelledby="memory-detail-title">
      <div className="p-4 md:p-5">
        <button type="button" onClick={onBack} className="text-action -ml-1 mb-3" aria-label="Back to memory">
          <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Back to memory
        </button>

        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="eyebrow mb-1.5">Object detail</p>
            <h2 id="memory-detail-title" className="truncate text-[var(--type-22)] font-black tracking-[-0.025em]">{obj.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Pill tone={obj.status === "VERIFIED" ? "good" : obj.status === "NEEDS VERIFICATION" ? "warn" : "neutral"}>
                {obj.status === "VERIFIED" ? <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> : <CircleAlert className="h-3.5 w-3.5" aria-hidden="true" />}
                {obj.status.replace("_", " ")}
              </Pill>
              <Pill tone="neutral">{Math.round(obj.confidence * 100)}% confidence</Pill>
            </div>
          </div>
        </header>

        {imageUrl && (
          <div className="mt-4 overflow-hidden rounded-xl border border-[var(--line)] bg-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl} alt={`${obj.name} — latest evidence`} className="aspect-video h-auto w-full object-cover" />
          </div>
        )}
      </div>

      <div className="space-y-5 border-t border-[var(--line)] p-4 md:p-5">
        <section className="detail-section" aria-labelledby="latest-location-title">
          <div>
            <p id="latest-location-title" className="eyebrow">Latest location</p>
            <p className="mt-1.5 flex items-center gap-1.5 text-[var(--type-17)] font-semibold"><MapPin className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" /> {obj.lastSeenScene}</p>
            <p className="mt-1 flex items-center gap-1.5 text-[var(--type-13)] text-[var(--muted)]">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {new Date(obj.lastSeenTimestamp).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}
            </p>
          </div>
        </section>

        <section className="detail-section border-t border-[var(--line)] pt-5" aria-labelledby="sighting-history-title">
          <h2 id="sighting-history-title" className="section-header__title flex items-center gap-2"><History className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" /> Sighting history</h2>
          {obj.history.length > 0 ? (
            <ol className="timeline">
              {[...obj.history].reverse().slice(0, 10).map((sighting) => (
                <li key={sighting.id} className="timeline__item">
                  <p className="text-[var(--type-13)] font-semibold">{sighting.sceneLabel}</p>
                  <p className="mt-0.5 text-[var(--type-12)] text-[var(--muted)]">
                    {new Date(sighting.timestamp).toLocaleString([], { hour: "numeric", minute: "2-digit", month: "short", day: "numeric" })}
                    {" · "}{Math.round(sighting.confidence * 100)}% · {sighting.status.replace("_", " ")}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[var(--type-13)] text-[var(--muted)]">No prior sightings recorded.</p>
          )}
        </section>

        {latest?.notes && (
          <section className="detail-section border-t border-[var(--line)] pt-5">
            <p className="eyebrow">Scene notes</p>
            <p className="text-[var(--type-13)] leading-relaxed text-[var(--text)]">{latest.notes}</p>
          </section>
        )}

        {latest?.relationships && latest.relationships.length > 0 && (
          <section className="detail-section border-t border-[var(--line)] pt-5">
            <p className="eyebrow">Latest relationships</p>
            <ul className="space-y-2 text-[var(--type-13)]">
              {latest.relationships.slice(0, 6).map((relationship) => (
                <li key={`${relationship.subject}-${relationship.predicate}-${relationship.object}`}>
                  <span className="text-[var(--accent)]">{relationship.subject}</span>
                  <span className="text-[var(--muted)]"> {relationship.predicate.toLowerCase()} </span>
                  <span className="text-[var(--accent)]">{relationship.object}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="border-t border-[var(--line)] pt-5">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setConfirmDelete((value) => !value)} className="btn btn-danger-quiet flex-1">
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove object
            </button>
            <Link href="/corrections" className="btn btn-secondary flex-1 no-underline">
              <PencilLine className="h-4 w-4" aria-hidden="true" /> Corrections
            </Link>
            {onClose && (
              <button type="button" onClick={onClose} className="btn btn-ghost">
                Close
              </button>
            )}
          </div>

          {confirmDelete && (
            <div className="mt-3">
              <Notice tone="danger" title="Permanent deletion">
                This removes “{obj.name}” and all of its sightings from this device.
              </Notice>
              <button
                type="button"
                onClick={async () => { await deleteObject(obj.objectId); onDeleted(obj.objectId); onBack(); }}
                className="btn btn-danger mt-3 w-full"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" /> Confirm permanent delete
              </button>
            </div>
          )}
        </section>
      </div>
    </article>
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
    const trimmedQuery = query.trim();
    if (!trimmedQuery) { setResultIds([]); return; }
    const searchableObjects: SearchableObject[] = objects.map((object) => ({
      objectId: object.objectId,
      name: object.name,
      label: object.label,
      status: object.status,
      confidence: object.confidence,
      lastSeenTimestamp: object.lastSeenTimestamp,
      lastSeenScene: object.lastSeenScene,
      lastLocations: object.lastLocations,
      history: object.history.map((history) => ({ timestamp: history.timestamp, sceneLabel: history.sceneLabel, ocrText: history.ocrText, notes: history.notes, relationships: history.relationships })),
    }));
    setResultIds(searchMemories(trimmedQuery, searchableObjects));
  }, [query, objects]);

  const displayed = query.trim()
    ? objects.filter((object) => resultIds.some((result) => result.objectId === object.objectId))
    : objects;
  const firstAnswer = resultIds[0]?.answer;
  const handleBack = useCallback(() => router.push("/memory"), [router]);
  const handleClose = useCallback(() => router.push("/memory"), [router]);
  const handleDeleted = useCallback((objectId: string) => {
    setObjects((current) => current.filter((object) => object.objectId !== objectId));
  }, []);

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Memory"
        title="Your visual memory"
        description="Search saved objects by name, place, or scene, then inspect the evidence behind every answer."
        icon={Brain}
      />

      <section className="card p-3 md:p-4" aria-labelledby="memory-search-title">
        <label id="memory-search-title" htmlFor="memory-search" className="sr-only">Search your memory</label>
        <div className="flex min-h-12 items-center gap-3 rounded-xl border border-[var(--line-strong)] bg-black/30 px-3 transition focus-within:border-[var(--accent)] focus-within:shadow-[0_0_0_3px_rgba(94,234,212,0.14)]">
          <Search className="h-5 w-5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
          <input
            id="memory-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Where is my blue bottle?"
            className="min-h-11 min-w-0 flex-1 bg-transparent text-[var(--type-15)] text-[var(--text)] outline-none placeholder:text-[var(--muted-2)]"
            autoComplete="off"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-white/[0.05] hover:text-[var(--text)]" aria-label="Clear search">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] px-1 pt-3">
          <p className="text-[var(--type-12)] text-[var(--muted-2)]">Search uses only details stored on this device.</p>
          <Link href="/analysis" className="text-action">
            <ScanEye className="h-3.5 w-3.5" aria-hidden="true" /> Capture more
          </Link>
        </div>
      </section>

      {query.trim() && firstAnswer && (
        <Notice tone="success" title="Best match">
          <p className="text-[var(--type-15)] font-semibold">{firstAnswer}</p>
          {resultIds[0] && (
            <p className="mt-1.5 flex items-center gap-1.5 eyebrow">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> {resultIds[0].tag.replace("_", " ")} · {Math.round(resultIds[0].confidence * 100)}% · {resultIds[0].status.replace("_", " ")}
            </p>
          )}
        </Notice>
      )}

      {query.trim() && !firstAnswer && (
        <Notice tone="warning" title="No reliable match">
          {honestNotFoundAnswer(query)}
        </Notice>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(18rem,0.9fr)_minmax(0,1.1fr)]">
        <section className="space-y-3" aria-labelledby="memory-list-heading">
          <SectionHeader
            eyebrow="Saved objects"
            title={query.trim() ? `${displayed.length} search result${displayed.length === 1 ? "" : "s"}` : `${objects.length} saved object${objects.length === 1 ? "" : "s"}`}
            titleId="memory-list-heading"
          />
          <div className="object-list">
            {loading && (
              <div className="space-y-2" aria-label="Loading saved objects">
                <Skel className="h-[4.5rem]" />
                <Skel className="h-[4.5rem]" />
                <Skel className="h-[4.5rem]" />
              </div>
            )}
            {!loading && displayed.length === 0 && !query.trim() && (
              <EmptyState
                icon={ScanSearch}
                title="No memories yet"
                message="Point the camera at your belongings. Objects, scenes, and relationships are saved automatically."
                ctaLabel="Start live analysis"
                onCta={() => router.push("/analysis")}
              />
            )}
            {!loading && displayed.length === 0 && query.trim() && (
              <EmptyState
                icon={ScanSearch}
                title="Nothing matched"
                message="Try a simpler object name, a scene such as “kitchen”, or a shorter phrase."
                ctaLabel="Clear search"
                onCta={() => setQuery("")}
              />
            )}
            {displayed.map((object) => (
              <button key={object.objectId} type="button" onClick={() => router.push(`/memory?object=${object.objectId}`)} className="object-row">
                <EvidenceThumbnail blob={object.lastImageBlob} alt={`${object.name} evidence`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[var(--type-15)] font-semibold">{object.name}</span>
                  <span className="mt-1 flex items-center gap-1.5 text-[var(--type-12)] text-[var(--muted)]">
                    <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> <span className="truncate">{object.lastSeenScene}</span>
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1.5">
                  <Pill tone={object.status === "VERIFIED" ? "good" : object.status === "NEEDS VERIFICATION" ? "warn" : "neutral"}>
                    {object.status === "VERIFIED" ? "Verified" : object.status === "NEEDS VERIFICATION" ? "Needs check" : "Unidentified"}
                  </Pill>
                  <span className="flex items-center gap-1 text-[var(--type-12)] text-[var(--muted-2)]">
                    <Clock className="h-3 w-3" aria-hidden="true" /> {formatTime(object.lastSeenTimestamp)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>

        {detailId ? (
          <div className="xl:sticky xl:top-8 xl:self-start">
            <ObjectDetail objectId={detailId} onBack={handleBack} onClose={handleClose} onDeleted={handleDeleted} />
          </div>
        ) : (
          <div className="hidden xl:block" aria-hidden="true">
            <div className="empty-state h-full min-h-[24rem]">
              <div className="empty-state__icon"><ScanSearch className="h-7 w-7" aria-hidden="true" /></div>
              <p className="empty-state__title">Pick an object</p>
              <p className="empty-state__message">Evidence, timestamps, relationships, and full sighting history appear here.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function MemoryPage() {
  return (
    <Suspense fallback={<div className="page-stack"><Skel className="h-12 w-64" /><Skel className="h-20 w-full" /><Skel className="h-72 w-full" /></div>}>
      <MemoryContent />
    </Suspense>
  );
}
