"use client";
import { type SceneAnalysis } from "@/lib/scene";
import { type Relationship } from "@/lib/relationships";
import { ConfidenceRing, Pill } from "./ui";
import { Sparkles, Brain } from "lucide-react";

export default function SceneCard({
  scene,
  relationships,
  ai = "local",
  description,
}: {
  scene: SceneAnalysis;
  relationships: Relationship[];
  ai?: "nemotron" | "local";
  description?: string;
}) {
  const isCloud = ai === "nemotron";
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--muted)]">Scene</p>
          <h3 className="mt-0.5 truncate text-lg font-black tracking-tight">{scene.label}</h3>
        </div>
        <ConfidenceRing confidence={scene.confidence} size={46} />
      </div>

      <p className="mt-2 flex items-center gap-2 text-xs leading-relaxed text-[var(--muted)]">
        {isCloud ? <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" /> : <Brain className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />}
        <span>{description ?? scene.details.join(" · ")}</span>
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {isCloud ? <Pill tone="accent">Nemotron AI vision · NVIDIA free</Pill> : <Pill tone="neutral">Heuristic · local COCO-SSD</Pill>}
        {scene.confidence < 0.55 && <Pill tone="warn">Uncertain</Pill>}
      </div>

      {relationships.length > 0 && (
        <div className="mt-3 border-t border-[var(--line)] pt-3">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Relationships</p>
          <ul className="space-y-1.5">
            {relationships.slice(0, 6).map((r, i) => (
              <li key={i} className="flex items-center gap-2 text-sm">
                <span className="flex-1 truncate">
                  <span className="text-[var(--accent)]">{r.subject}</span>
                  <span className="text-[var(--muted)]"> {r.predicate.toLowerCase()} </span>
                  <span className="text-[var(--accent)]">{r.object}</span>
                </span>
                <span className="shrink-0 text-[10px] text-[var(--muted-2)]">{(r.confidence * 100).toFixed(0)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
