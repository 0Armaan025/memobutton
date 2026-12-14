"use client";
import { useMemo } from "react";
import { ClipboardList } from "lucide-react";
import { buildRoomReport } from "@/lib/roomReport";
import type { DetectedObject } from "@/lib/scene";
import type { Relationship } from "@/lib/relationships";
import { Pill } from "./ui";

export default function RoomReportCard({
  objects,
  relationships,
  frameW,
  frameH,
}: {
  objects: DetectedObject[];
  relationships: Relationship[];
  frameW: number;
  frameH: number;
}) {
  const report = useMemo(
    () => buildRoomReport(objects, relationships, frameW, frameH),
    [objects, relationships, frameW, frameH]
  );
  if (!objects.length) return null;

  const shown = report.entries.slice(0, 8);
  return (
    <div className="card p-4 md:p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold">
          <ClipboardList className="h-4 w-4 text-[var(--accent)]" /> Room report
        </h3>
        <Pill tone="neutral">structure + contents + context</Pill>
      </div>
      <p className="mt-1.5 text-xs text-[var(--muted)]">{report.summary}</p>

      <div className="mt-3 space-y-2">
        {shown.map((e, i) => (
          <div key={`${e.label}-${i}`} className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold">{e.displayName}</p>
              <span className="shrink-0 text-[10px] text-[var(--muted)]">{Math.round(e.confidence * 100)}%</span>
            </div>
            {e.evidence.length > 0 && (
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">{e.evidence.join(" · ")}</p>
            )}
            <p className="mt-1 text-[11px]">
              <span className="font-semibold text-[var(--muted)]">Contents: </span>
              {e.contents.known
                ? e.contents.items.length
                  ? <span>{e.contents.items.slice(0, 4).join(", ")}</span>
                  : <span className="text-[var(--muted)]">{e.contents.note || "none clearly visible"}</span>
                : <span className="text-amber-300">{e.contents.note}</span>}
            </p>
            {(e.insideOrOn.length > 0 || e.beside.length > 0 || e.aboveBelow.length > 0) && (
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                {[...e.insideOrOn, ...e.beside, ...e.aboveBelow].slice(0, 3).join(" · ")}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
