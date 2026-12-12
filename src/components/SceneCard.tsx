"use client";
import { type SceneAnalysis } from "@/lib/scene";
import { type Relationship } from "@/lib/relationships";

export default function SceneCard({ scene, relationships }: { scene: SceneAnalysis; relationships: Relationship[] }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold">{scene.label}</h3>
        <span className="chip">
          <span className="h-2 w-2 rounded-full" style={{ background: scene.confidence >= 0.7 ? "#34d399" : "#fbbf24" }} />
          {Math.round(scene.confidence * 100)}%
        </span>
      </div>
      {scene.heuristic && (
        <p className="mt-1 text-[10px] uppercase tracking-widest text-[var(--muted)]">Heuristic — not a guarantee</p>
      )}
      <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">{scene.details.join(" · ")}</p>
      {relationships.length > 0 && (
        <div className="mt-3 border-t border-[var(--line)] pt-3">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Relationships</p>
          <ul className="space-y-1">
            {relationships.slice(0, 6).map((r, i) => (
              <li key={i} className="text-xs text-[var(--text)]">
                <span className="text-[var(--accent)]">{r.subject}</span>
                {" "}{r.predicate.toLowerCase()}{" "}
                <span className="text-[var(--accent)]">{r.object}</span>
                <span className="ml-1 text-[var(--muted)]">({(r.confidence * 100).toFixed(0)}%)</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
