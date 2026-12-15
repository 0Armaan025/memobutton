// Render/lifecycle error boundary for the camera-first UI.
//
// React 19 still supports class error boundaries (no hook equivalent exists),
// so this stays a class component. It catches render and lifecycle errors
// anywhere below it, reports them loudly in dev (never swallowed), and gives
// the user two ways forward: reload, or copy a privacy-safe diagnostics block
// for a bug report. Dependency-free — styled with the project's design tokens.

import React from "react";
import { collectDiagnostics, renderDiagnosticsText } from "@/lib/diagnostics";

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Title shown on the fallback card. */
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function reloadApp(): void {
  if (typeof window !== "undefined" && window.location) {
    window.location.reload();
  }
}

async function copyDiagnostics(): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard) return false;
    await navigator.clipboard.writeText(renderDiagnosticsText(collectDiagnostics()));
    return true;
  } catch {
    return false;
  }
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    // Loud, even in production: an unhandled render crash with no trace is
    // undebuggable, and this boundary must never look like a silent handler.
    console.error("[ErrorBoundary] render crashed:", error, info.componentStack);
  }

  render(): React.ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    const message = error.message || String(error);

    return (
      <div className="flex min-h-[60vh] items-center justify-center p-4">
        <div className="card flex max-w-md flex-col gap-4 p-6" role="alert">
          <div>
            <h2 className="text-base font-bold text-[var(--text)]">
              {this.props.fallbackTitle ?? "Something broke"}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
              The view hit an unexpected error. Your memories and camera data on
              this device are untouched — nothing was uploaded or lost.
            </p>
          </div>
          <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--line)] bg-[var(--panel-2)] p-3 text-[11px] leading-relaxed text-[var(--muted)]">
            {message}
          </pre>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary text-xs" onClick={reloadApp}>
              Reload app
            </button>
            <CopyDiagnosticsButton />
          </div>
        </div>
      </div>
    );
  }
}

/** Separate component so "Copied" feedback does not remount the boundary. */
class CopyDiagnosticsButton extends React.Component<Record<string, never>, { copied: boolean }> {
  constructor(props: Record<string, never>) {
    super(props);
    this.state = { copied: false };
  }

  private onClick = (): void => {
    void copyDiagnostics().then((ok) => {
      if (ok) this.setState({ copied: true });
    });
  };

  render(): React.ReactNode {
    return (
      <button type="button" className="btn btn-secondary text-xs" onClick={this.onClick}>
        {this.state.copied ? "Copied" : "Copy diagnostics"}
      </button>
    );
  }
}

export default ErrorBoundary;