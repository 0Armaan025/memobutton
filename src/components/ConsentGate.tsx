"use client";
// Inline consent — never covers the whole app. The camera will not start
// until the user explicitly acknowledges, but the rest of the UI stays usable.
import { useEffect, useState } from "react";
import { ShieldCheck, Lock } from "lucide-react";

const CONSENT_KEY = "memobutton:consent";

export function hasConsent(): boolean {
  try { return localStorage.getItem(CONSENT_KEY) === "accepted"; } catch { return false; }
}
export function resetConsent(): void {
  try { localStorage.removeItem(CONSENT_KEY); } catch {}
}

export default function ConsentGate({ children }: { children: React.ReactNode }) {
  const [accepted, setAccepted] = useState<boolean | null>(null);
  const [checkbox, setCheckbox] = useState(false);

  useEffect(() => { setAccepted(hasConsent()); }, []);

  if (accepted === null || accepted) return <>{children}</>;

  return (
    <div className="card p-4 md:p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel-2)]">
          <Lock className="h-5 w-5 text-[var(--accent)]" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold">Before the camera starts</h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
            Only observe your own belongings. Pause when other people are in frame. Nothing is uploaded unless you opt into cloud AI.
          </p>
          <label className="mt-3 flex items-start gap-2 text-xs text-[var(--muted)]">
            <input type="checkbox" checked={checkbox} onChange={(e) => setCheckbox(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#5eead4]" />
            <span>I understand and will pause when others are present.</span>
          </label>
          <button
            disabled={!checkbox}
            onClick={() => {
              try { localStorage.setItem(CONSENT_KEY, "accepted"); } catch {}
              setAccepted(true);
            }}
            className="btn btn-primary mt-3 text-xs"
          >
            <ShieldCheck className="h-4 w-4" /> Enable camera
          </button>
        </div>
      </div>
    </div>
  );
}
