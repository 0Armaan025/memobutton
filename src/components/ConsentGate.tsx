"use client";
// Consent is shown above the page content, never instead of it. The camera
// itself is gated by hasConsent() checks in the start handlers.
import { useEffect, useState } from "react";
import { ShieldCheck, Lock } from "lucide-react";

const CONSENT_KEY = "memobutton:consent";
const CONSENT_EVENT = "memobutton:consent-changed";

export function notifyConsentChanged(): void {
  try { window.dispatchEvent(new CustomEvent(CONSENT_EVENT)); } catch {}
}

export function hasConsent(): boolean {
  try { return localStorage.getItem(CONSENT_KEY) === "accepted"; } catch { return false; }
}

export function resetConsent(): void {
  try { localStorage.removeItem(CONSENT_KEY); } catch {}
  notifyConsentChanged();
}

export default function ConsentGate({ children }: { children: React.ReactNode }) {
  const [accepted, setAccepted] = useState<boolean | null>(null);
  const [checkbox, setCheckbox] = useState(false);

  useEffect(() => {
    const sync = () => setAccepted(hasConsent());
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CONSENT_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (accepted !== false) return <>{children}</>;

  return (
    <div className="space-y-4">
      <section className="card p-4 sm:p-5" role="region" aria-labelledby="camera-consent-title">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel-2)] text-[var(--accent)]" aria-hidden="true">
            <Lock className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="eyebrow mb-1.5">Camera permission</p>
            <h2 id="camera-consent-title" className="text-[var(--type-17)] font-bold tracking-[-0.012em]">Before the camera starts</h2>
            <p className="mt-1 max-w-2xl text-[var(--type-13)] leading-relaxed text-[var(--muted)]">
              Only observe your own belongings. Pause when other people are in frame. Nothing is uploaded unless you opt into cloud AI.
            </p>
            <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-[var(--line)] bg-white/[0.025] p-3 text-[var(--type-13)] leading-relaxed text-[var(--muted)] transition hover:border-[var(--line-strong)]">
              <input
                type="checkbox"
                checked={checkbox}
                onChange={(e) => setCheckbox(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]"
              />
              <span>I understand and will pause when others are present.</span>
            </label>
            <button
              type="button"
              disabled={!checkbox}
              onClick={() => {
                try { localStorage.setItem(CONSENT_KEY, "accepted"); } catch {}
                setAccepted(true);
                notifyConsentChanged();
              }}
              className="btn btn-primary mt-3"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Enable camera
            </button>
          </div>
        </div>
      </section>
      {children}
    </div>
  );
}
