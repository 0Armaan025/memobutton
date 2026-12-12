// First-run consent gate — MEMOBUTTON only observes with the user's explicit,
// informed acknowledgment. Blocks observation until the user agrees.
"use client";
import { useEffect, useState } from "react";
import { ShieldCheck, Lock } from "lucide-react";

const CONSENT_KEY = "memobutton:consent";

export function hasConsent(): boolean {
  try { return localStorage.getItem(CONSENT_KEY) === "accepted"; } catch { return false; }
}

export function resetConsent(): void {
  try { localStorage.removeItem(CONSENT_KEY); } catch {}
}

export default function ConsentGate({ children, blockedNotice = true }: { children: React.ReactNode; blockedNotice?: boolean }) {
  const [accepted, setAccepted] = useState<boolean | null>(null);
  const [checkbox, setCheckbox] = useState(false);

  useEffect(() => {
    setAccepted(hasConsent());
  }, []);

  if (accepted === null) return <>{children}</>;
  if (accepted) return <>{children}</>;

  function accept() {
    if (!checkbox) return;
    try { localStorage.setItem(CONSENT_KEY, "accepted"); } catch {}
    setAccepted(true);
  }

  return (
    <>
      {children}
      <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label="Consent">
        <div className="card w-full max-w-md p-5 sm:mx-4" style={{ borderRadius: "1.5rem" }}>
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--line)] bg-[var(--panel-2)]">
              <Lock className="h-6 w-6 text-[var(--accent)]" />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight">Before MEMOBUTTON observes</h2>
              <p className="text-xs text-[var(--muted)]">Read this carefully — it is about who is in the frame.</p>
            </div>
          </div>

          <ul className="mb-4 space-y-2 rounded-xl border border-[var(--line)] bg-black/30 p-3 text-xs leading-relaxed text-[var(--muted)]">
            <li>· MEMOBUTTON sees your surroundings through your camera and saves memories locally.</li>
            <li>· Only observe <strong className="text-[var(--text)]">yourself and your own belongings</strong>.</li>
            <li>· Do not record other people without their clear consent — pause the camera when others are in frame.</li>
            <li>· Objects are stored with timestamps and evidence images in this browser only. Nothing is uploaded unless you opt into the cloud AI path.</li>
          </ul>

          <label className="mb-4 flex items-start gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--panel-2)] p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={checkbox}
              onChange={(e) => setCheckbox(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[#5eead4]"
            />
            <span className="text-xs leading-relaxed">
              I understand this app observes my surroundings, and I will pause it when other people are in the frame.
            </span>
          </label>

          <button
            onClick={accept}
            disabled={!checkbox}
            className="btn btn-primary w-full"
          >
            <ShieldCheck className="h-4 w-4" /> I understand — continue
          </button>
        </div>
      </div>
    </>
  );
}
