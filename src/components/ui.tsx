// Shared presentation primitives. Behaviour and public prop contracts remain
// stable; pages compose these instead of repeating one-off inline styling.
import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  XCircle,
  type LucideIcon,
} from "lucide-react";

export function Card({ children, className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={"card " + className} {...rest}>
      {children}
    </div>
  );
}

export function Pill({ children, tone = "neutral", className = "" }: { children: React.ReactNode; tone?: "neutral" | "good" | "warn" | "bad" | "accent"; className?: string }) {
  const tones: Record<"neutral" | "good" | "warn" | "bad" | "accent", string> = {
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
    <div className="empty-state">
      <div className="empty-state__icon">
        <Icon className="h-7 w-7" aria-hidden />
      </div>
      <p className="empty-state__title">{title}</p>
      <p className="empty-state__message">{message}</p>
      {ctaLabel && onCta && (
        <button type="button" onClick={onCta} className="btn btn-primary mt-1">
          {ctaLabel}
        </button>
      )}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={"skeleton " + className} />;
}

export function ConfidenceRing({ confidence, size = 44 }: { confidence: number; size?: number }) {
  const radius = (size - 6) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(1, confidence));
  const color = pct >= 0.8 ? "var(--accent)" : pct >= 0.5 ? "var(--amber)" : "var(--red)";
  const fontSize = Math.max(9, Math.min(12, Math.round(size * 0.25)));

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="shrink-0"
      role="img"
      aria-label={`${Math.round(pct * 100)} percent confidence`}
    >
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="3" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - pct)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dashoffset 360ms cubic-bezier(0.2, 0.8, 0.2, 1)" }}
      />
      <text x={size / 2} y={size / 2 + fontSize * 0.36} textAnchor="middle" fontSize={fontSize} fontWeight="800" fill={color}>
        {Math.round(pct * 100)}
      </text>
    </svg>
  );
}

export function StatusDot({ tone }: { tone: "green" | "amber" | "red" | "gray" | "accent" }) {
  const colors = { green: "#34d399", amber: "#fbbf24", red: "#f87171", gray: "#737d93", accent: "#5eead4" };
  return <span aria-hidden="true" className="status-dot inline-block" style={{ background: colors[tone] }} />;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  icon: Icon,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  icon?: LucideIcon;
  actions?: React.ReactNode;
}) {
  return (
    <header className="page-header">
      {Icon && (
        <div className="page-header__icon" aria-hidden="true">
          <Icon className="h-6 w-6" />
        </div>
      )}
      <div className="page-header__copy">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="page-header__title">{title}</h1>
        <p className="page-header__description">{description}</p>
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  titleId,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  titleId?: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="section-header">
      <div className="section-header__copy">
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <h2 id={titleId} className="section-header__title">{title}</h2>
        {description && <p className="section-header__description">{description}</p>}
      </div>
      {actions && <div className="section-header__actions">{actions}</div>}
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
  className = "",
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={"field " + className}>
      <label className="field__label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <p className="field__hint">{hint}</p>}
    </div>
  );
}

export function Toggle({
  id,
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  id?: string;
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;

  return (
    <label className="toggle-row" htmlFor={inputId}>
      <span className="toggle-row__copy">
        <span className="toggle-row__label">{label}</span>
        {description && <span className="toggle-row__description block">{description}</span>}
      </span>
      <span className="switch">
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
      </span>
    </label>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
  className = "",
}: {
  tone?: "info" | "success" | "warning" | "danger";
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const Icon = tone === "success" ? CheckCircle2 : tone === "warning" ? AlertTriangle : tone === "danger" ? XCircle : Info;

  return (
    <div
      className={`notice notice--${tone} ${className}`}
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      aria-live={tone === "danger" || tone === "warning" ? "assertive" : "polite"}
    >
      <Icon className="notice__icon" aria-hidden="true" />
      <div>
        {title && <p className="mb-1 font-bold">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function SparkBar({
  label,
  value,
  valueLabel,
  tone = "accent",
}: {
  label: string;
  value: number;
  valueLabel?: string;
  tone?: "accent" | "amber" | "indigo" | "danger";
}) {
  const pct = Math.max(0, Math.min(1, value));
  const colors = {
    accent: "var(--accent)",
    amber: "var(--amber)",
    indigo: "var(--accent-2)",
    danger: "var(--red)",
  };

  return (
    <div className="sparkbar">
      <div className="sparkbar__header">
        <span>{label}</span>
        <span className="sparkbar__value">{valueLabel ?? `${Math.round(pct * 100)}%`}</span>
      </div>
      <div className="sparkbar__track" aria-hidden="true">
        <div className="sparkbar__fill" style={{ width: `${Math.max(1.5, pct * 100)}%`, background: colors[tone] }} />
      </div>
    </div>
  );
}
