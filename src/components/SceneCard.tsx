"use client";
import { type SceneAnalysis } from "@/lib/scene";
import { type Relationship } from "@/lib/relationships";
import type { CompositeEntity } from "@/lib/reasoning";
import { ConfidenceRing, Pill } from "./ui";
import { useState } from "react";
import { Sparkles, Brain, Layers, ZoomIn, ScanText, Copy, Check, Loader2, X } from "lucide-react";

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
  ai?: "nemotron" | "local" | "owlvit" | "florence" | "ensemble" | "yolo";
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
  const isOwl = ai === "owlvit" || ai === "florence" || ai === "ensemble" || ai === "yolo";

  return (
    <section className="card p-4 md:p-5" aria-labelledby="scene-analysis-title">
      <div className="section-header">
        <div className="section-header__copy">
          <p className="eyebrow mb-1.5">Scene understanding</p>
          <h3 id="scene-analysis-title" className="truncate text-[var(--type-22)] font-black tracking-[-0.025em]">{scene.label}</h3>
        </div>
        <ConfidenceRing confidence={scene.confidence} size={48} />
      </div>

      <p className="mt-3 flex items-start gap-2 text-[var(--type-13)] leading-relaxed text-[var(--muted)]">
        {isCloud ? <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" /> : <Brain className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />}
        <span>{description || scene.details.join(" · ") || "No description"}</span>
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <Pill tone={isCloud || isOwl ? "accent" : "neutral"}>
          {engineLabel ?? (isCloud ? "Nemotron VL · NVIDIA free" : isOwl ? "OWL-ViT · local" : "Local · TensorFlow COCO-SSD")}
        </Pill>
        {scene.confidence < 0.55 && <Pill tone="warn">Uncertain</Pill>}
      </div>

      {composites.length > 0 && (
        <div className="mt-5 border-t border-[var(--line)] pt-4">
          <p className="mb-2.5 flex items-center gap-1.5 eyebrow text-[var(--accent)]">
            <Layers className="h-4 w-4" aria-hidden="true" /> Inferred from relationships
          </p>
          <div className="space-y-2">
            {composites.slice(0, 6).map((composite) => (
              <div key={composite.label} className="surface-raised p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[var(--type-13)] font-bold">{composite.label}</p>
                  <span className="text-[var(--type-12)] text-[var(--muted)]">{Math.round(composite.confidence * 100)}%</span>
                </div>
                {composite.evidence && <p className="mt-1 text-[var(--type-12)] leading-relaxed text-[var(--muted)]">{composite.evidence}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {objects.length > 0 && (
        <div className="mt-5 border-t border-[var(--line)] pt-4">
          <p className="mb-2 flex items-center gap-1.5 eyebrow">
            <ZoomIn className="h-4 w-4" aria-hidden="true" /> All detected objects ({objects.length})
          </p>
          {onReportFalse && <p className="mb-2 text-[var(--type-12)] text-[var(--muted-2)]">Tap a label to mark it as a false detection and hide it.</p>}
          <ul className="flex flex-wrap gap-1.5">
            {objects.slice(0, 30).map((object) => (
              <li key={`${object.label}-${Math.round(object.confidence * 100)}`}>
                <button
                  type="button"
                  onClick={() => onReportFalse?.(object.label)}
                  title={onReportFalse ? `Report "${object.label}" as a false detection` : undefined}
                  className="chip transition hover:!border-red-900 hover:!text-red-300"
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: object.confidence >= 0.8 ? "var(--accent)" : object.confidence >= 0.5 ? "#fbbf24" : "#9aa3b8" }} aria-hidden="true" />
                  {object.label} <span className="text-[var(--muted-2)]">{Math.round(object.confidence * 100)}%</span>
                  {onReportFalse && <X className="ml-0.5 h-3 w-3 text-[var(--muted-2)]" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(ocrText !== undefined || onScanText) && (
        <div className="mt-5 border-t border-[var(--line)] pt-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 eyebrow text-[var(--accent)]">
              <ScanText className="h-4 w-4" aria-hidden="true" /> Text read in frame (OCR){ocrWords ? ` · ${ocrWords} words` : ""}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              {onScanText && (
                <button
                  type="button"
                  onClick={onScanText}
                  disabled={ocrBusy}
                  className="chip transition hover:!border-[var(--accent)] hover:!text-[var(--accent)] disabled:opacity-60"
                >
                  {ocrBusy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <ScanText className="h-3 w-3" aria-hidden="true" />}
                  {ocrBusy ? "Reading" : "Scan text"}
                </button>
              )}
              {ocrText && (
                <button
                  type="button"
                  onClick={async () => {
                    try { await navigator.clipboard.writeText(ocrText); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {}
                  }}
                  className="chip transition hover:!border-[var(--accent)] hover:!text-[var(--accent)]"
                >
                  {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />} {copied ? "Copied" : "Copy"}
                </button>
              )}
            </div>
          </div>
          {ocrBusy ? (
            <p className="flex items-center gap-2 text-[var(--type-13)] text-[var(--muted)]"><Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" aria-hidden="true" /> Reading text. First use downloads the OCR engine and keeps it cached.</p>
          ) : ocrText ? (
            <p className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--line)] bg-black/30 p-3 text-[var(--type-13)] leading-relaxed">{ocrText}</p>
          ) : (
            <p className="text-[var(--type-13)] text-[var(--muted)]">No readable text in this frame yet. Point the camera at printed text, labels, or book covers.</p>
          )}
        </div>
      )}

      {relationships.length > 0 && (
        <div className="mt-5 border-t border-[var(--line)] pt-4">
          <p className="mb-2 eyebrow">Spatial relationships</p>
          <ul className="space-y-2">
            {relationships.slice(0, 8).map((relationship) => (
              <li key={`${relationship.subject}-${relationship.predicate}-${relationship.object}-${relationship.confidence}`} className="flex items-center gap-2 text-[var(--type-13)]">
                <span className="text-[var(--accent)]">{relationship.subject}</span>
                <span className="text-[var(--muted)]">{relationship.predicate.toLowerCase()}</span>
                <span className="text-[var(--accent)]">{relationship.object}</span>
                <span className="ml-auto shrink-0 text-[var(--type-12)] text-[var(--muted-2)]">{(relationship.confidence * 100).toFixed(0)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
