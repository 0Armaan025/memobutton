// Design-system primitives — premium, touch-first.
import React from "react";
import { type LucideIcon } from "lucide-react";

export function Card({ children, className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={"card " + className} {...rest}>
      {children}
    </div>
  );
}

export function Pill({ children, tone = "neutral", className = "" }: { children: React.ReactNode; tone?: "neutral" | "good" | "warn" | "bad" | "accent"; className?: string }) {
  const tones: Record<string, string> = {
    neutral: "border-[var(--line)] text-[var(--muted)]",
    good: "border-emerald-900/60 bg-emerald-950/50 text-emerald-300",
    warn: "border-amber-900/60 bg-amber-950/50 text-amber-300",
    bad: "border-red-900/60 bg-red-950/50 text-red-300",
    accent: "border-teal-900/60 bg-teal-950/50 text-[var(--accent)]",
  };
  return <span className={"chip " + tones[tone] + " " + className}>{children}</span>;
}

export function EmptyState({ icon: Icon, title, message, ctaLabel, onCta }: { icon: LucideIcon; title: string; message: string; ctaLabel?: string; onCta?: () => void }) {
  return (
    <div className="empty-state flex flex-col items-center gap-3">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)]">
        <Icon className="h-7 w-7 text-[var(--muted)]" aria-hidden />
      </div>
      <p className="text-sm font-bold">{title}</p>
      <p className="max-w-xs text-xs leading-relaxed text-[var(--muted)]">{message}</p>
      {ctaLabel && onCta && (
        <button onClick={onCta} className="btn btn-primary mt-1 text-xs">{ctaLabel}</button>
      )}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={"skeleton " + className} />;
}

export function ConfidenceRing({ confidence, size = 44 }: { confidence: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, confidence));
  const color = pct >= 0.8 ? "var(--accent)" : pct >= 0.5 ? "var(--amber)" : "var(--red)";
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="3" />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none"
        stroke={color} strokeWidth="3" strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dashoffset 0.5s ease" }}
      />
      <text x={size / 2} y={size / 2 + 3.5} textAnchor="middle" fontSize="9" fontWeight="800" fill={color}>
        {Math.round(pct * 100)}
      </text>
    </svg>
  );
}

export function StatusDot({ tone }: { tone: "green" | "amber" | "red" | "gray" | "accent" }) {
  const colors = { green: "#34d399", amber: "#fbbf24", red: "#f87171", gray: "#5d6579", accent: "#5eead4" };
  return <span className="status-dot inline-block" style={{ background: colors[tone] }} />;
}
