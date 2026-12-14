"use client";
import { type SceneAnalysis } from "@/lib/scene";
import { type Relationship } from "@/lib/relationships";
import type { CompositeEntity } from "@/lib/reasoning";
import { ConfidenceRing, Pill } from "./ui";
import { useState } from "react";
import { Sparkles, Brain, Layers, ZoomIn, ScanText, Copy, Check, Loader2 } from "lucide-react";

export default function SceneCard({
  scene,
  relationships,
  ai = "local",
  engineLabel,
  description,
  composites = [],
  objects = [],
  onReportFalse,
  ocrText,
  ocrWords = 0,
  ocrBusy = false,
  onScanText,
}: {
  scene: SceneAnalysis;
  relationships: Relationship[];
  ai?: "nemotron" | "local" | "owlvit" | "florence" | "ensemble";
  engineLabel?: string;
  description?: string;
  composites?: CompositeEntity[];
  objects?: Array<{ label: string; confidence: number }>;
  onReportFalse?: (label: string) => void;
  ocrText?: string;
  ocrWords?: number;
  ocrBusy?: boolean;
  onScanText?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const isCloud = ai === "nemotron";
  const isOwl = ai === "owlvit" || ai === "florence" || ai === "ensemble";
  return (
    <div className="card p-4 md:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Scene</p>
          <h3 className="mt-0.5 truncate text-lg font-black tracking-tight md:text-xl">{scene.label}</h3>
        </div>
        <ConfidenceRing confidence={scene.confidence} size={46} />
      </div>

      <p className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-[var(--muted)]">
        {isCloud ? <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" /> : <Brain className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />}
        <span>{description || scene.details.join(" · ") || "No description"}</span>
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <Pill tone={isCloud || isOwl ? "accent" : "neutral"}>
          {engineLabel ?? (isCloud ? "Nemotron VL · NVIDIA free" : isOwl ? "OWL-ViT · local" : "Local · TensorFlow COCO-SSD")}
        </Pill>
        {scene.confidence < 0.55 && <Pill tone="warn">Uncertain</Pill>}
      </div>

      {/* Inferred higher-level identities — the bookshelf case */}
      {composites.length > 0 && (
        <div className="mt-4 border-t border-[var(--line)] pt-3">
          <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--accent)]">
            <Layers className="h-3.5 w-3.5" /> Inferred from relationships
          </p>
          <div className="space-y-1.5">
            {composites.slice(0, 6).map((c, i) => (
              <div key={i} className="rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold">{c.label}</p>
                  <span className="text-[10px] text-[var(--muted)]">{Math.round(c.confidence * 100)}%</span>
                </div>
                {c.evidence && <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">{c.evidence}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Exhaustive object list — minute details */}
      {objects.length > 0 && (
        <div className="mt-4 border-t border-[var(--line)] pt-3">
          <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">
            <ZoomIn className="h-3.5 w-3.5" /> All detected objects ({objects.length})
          </p>
          {onReportFalse && <p className="mb-2 text-[10px] text-[var(--muted-2)]">Tap a label to mark it as a false detection and hide it.</p>}
          <ul className="flex flex-wrap gap-1.5">
            {objects.slice(0, 30).map((o, i) => (
              <li key={i}>
                <button
                  onClick={() => onReportFalse?.(o.label)}
                  title={onReportFalse ? `Report "${o.label}" as a false detection` : undefined}
                  className="chip transition hover:!border-red-900 hover:!text-red-300"
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: o.confidence >= 0.8 ? "var(--accent)" : o.confidence >= 0.5 ? "#fbbf24" : "#8b93a7" }} />
                  {o.label} <span className="text-[var(--muted-2)]">{Math.round(o.confidence * 100)}%</span>
                  {onReportFalse && <span className="ml-0.5 text-[var(--muted-2)]">✕</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(ocrText !== undefined || onScanText) && (
        <div className="mt-4 border-t border-[var(--line)] pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--accent)]">
              <ScanText className="h-3.5 w-3.5" /> Text read in frame (OCR){ocrWords ? ` · ${ocrWords} words` : ""}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
            {onScanText && (
              <button
                onClick={onScanText}
                disabled={ocrBusy}
                className="chip transition hover:!border-[var(--accent)] hover:!text-[var(--accent)] disabled:opacity-60"
              >
                {ocrBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ScanText className="h-3 w-3" />}
                {ocrBusy ? "Reading…" : "Scan text"}
              </button>
            )}
            {ocrText && (
              <button
                onClick={async () => {
                  try { await navigator.clipboard.writeText(ocrText); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {}
                }}
                className="chip transition hover:!border-[var(--accent)] hover:!text-[var(--accent)]"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} {copied ? "Copied" : "Copy"}
              </button>
            )}
            </div>
          </div>
          {ocrBusy ? (
            <p className="flex items-center gap-2 text-xs text-[var(--muted)]"><Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" /> Reading text… first use downloads the OCR engine (~10MB, cached after).</p>
          ) : ocrText ? (
            <p className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--line)] bg-black/30 p-3 text-xs leading-relaxed">{ocrText}</p>
          ) : (
            <p className="text-xs text-[var(--muted)]">No readable text in this frame yet — point the camera at printed text, labels or book covers.</p>
          )}
        </div>
      )}

      {relationships.length > 0 && (
        <div className="mt-4 border-t border-[var(--line)] pt-3">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Spatial relationships</p>
          <ul className="space-y-1.5">
            {relationships.slice(0, 8).map((r, i) => (
              <li key={i} className="flex items-center gap-2 text-xs">
                <span className="text-[var(--accent)]">{r.subject}</span>
                <span className="text-[var(--muted)]">{r.predicate.toLowerCase()}</span>
                <span className="text-[var(--accent)]">{r.object}</span>
                <span className="ml-auto shrink-0 text-[10px] text-[var(--muted-2)]">{(r.confidence * 100).toFixed(0)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
