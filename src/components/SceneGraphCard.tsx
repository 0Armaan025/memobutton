"use client";
import type { DetectedObject } from "@/lib/scene";
import type { Relationship } from "@/lib/relationships";
import { describeScene, deriveZones, inferSupportSurfaces, itemsOnSurface } from "@/lib/scenegraph";
import { Pill } from "./ui";
import { AlignLeft, Layers, Table } from "lucide-react";

/**
 * Scene graph card — deterministic room narrative, zone chips and the
 * support-surface inventory. Everything shown here is derived geometry,
 * so the heuristic label always stays on.
 */
export default function SceneGraphCard({
  objects,
  relations,
  frameW,
  frameH,
}: {
  objects: DetectedObject[];
  relations: Relationship[];
  frameW: number;
  frameH: number;
}) {
  if (frameW <= 0 || frameH <= 0 || !objects.length) return null;

  const surfaces = inferSupportSurfaces(objects, frameW, frameH);
  const zones = deriveZones(objects, frameW, frameH);
  const narrative = describeScene(objects, relations, surfaces, zones);

  return (
    <div className="card card-hover p-4 md:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Scene graph</p>
          <h3 className="mt-0.5 truncate text-lg font-black tracking-tight md:text-xl">What is where</h3>
        </div>
        <Pill tone="neutral">Heuristic</Pill>
      </div>

      {/* Narrative — deterministic, honest about unknowns */}
      <div className="mt-3 space-y-2">
        {narrative.paragraphs.map((p, i) => (
          <p key={i} className="flex items-start gap-2 text-sm leading-relaxed text-[var(--muted)]">
            {i === 0 && <AlignLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
            <span className={i === 0 ? "" : "pl-5.5"}>{p}</span>
          </p>
        ))}
      </div>

      {/* Zones */}
      {zones.length > 0 && (
        <div className="mt-4 border-t border-[var(--line)] pt-3">
          <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--accent)]">
            <Layers className="h-3.5 w-3.5" /> Zones ({zones.length})
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {zones.map((z) => (
              <li key={z.id}>
                <span className="chip" title={z.items.join(", ")}>
                  {z.name} <span className="text-[var(--muted-2)]">· {z.items.length} item{z.items.length === 1 ? "" : "s"}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Support surfaces */}
      {surfaces.length > 0 && (
        <div className="mt-4 border-t border-[var(--line)] pt-3">
          <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">
            <Table className="h-3.5 w-3.5" /> Surfaces ({surfaces.length})
          </p>
          <ul className="space-y-1.5">
            {surfaces.map((s) => {
              const items = itemsOnSurface(s, objects, relations, surfaces);
              return (
                <li key={s.id} className="flex items-baseline gap-2 text-xs">
                  <span className="font-bold text-[var(--accent)]">{s.label}</span>
                  <span className="text-[var(--muted-2)]">→</span>
                  {items.length ? (
                    <span className="min-w-0 break-words text-[var(--muted)]">{items.join(", ")}</span>
                  ) : (
                    <span className="text-[var(--muted-2)]">nothing visible on it</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}