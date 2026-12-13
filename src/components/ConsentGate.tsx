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
    <div className="space-y-3">
      <div className="card p-3 sm:p-4" role="region" aria-label="Camera consent required">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel-2)]">
            <Lock className="h-4 w-4 text-[var(--accent)]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold">Before the camera starts</h2>
            <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
              Only observe your own belongings. Pause when other people are in frame. Nothing is uploaded unless you opt into cloud AI.
            </p>
            <label className="mt-3 flex items-start gap-2 text-xs text-[var(--muted)]">
              <input
                type="checkbox"
                checked={checkbox}
                onChange={(e) => setCheckbox(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#5eead4]"
              />
              <span>I understand and will pause when others are present.</span>
            </label>
            <button
              disabled={!checkbox}
              onClick={() => {
                try { localStorage.setItem(CONSENT_KEY, "accepted"); } catch {}
                setAccepted(true);
                notifyConsentChanged();
              }}
              className="btn btn-primary mt-3 text-xs"
            >
              <ShieldCheck className="h-4 w-4" /> Enable camera
            </button>
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}
