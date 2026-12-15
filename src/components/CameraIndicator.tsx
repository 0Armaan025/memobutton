"use client";
import { useEffect, useState } from "react";
import { onCameraState, type CameraState } from "@/lib/camera";
import { isRecIndicatorEnabled } from "@/lib/settings";

export default function CameraIndicator() {
  const [state, setState] = useState<CameraState>({
    status: "idle", facing: "rear", resolution: null, fps: null, error: null, active: false,
  });
  const [indicatorEnabled, setIndicatorEnabled] = useState(true);

  useEffect(() => {
    setIndicatorEnabled(isRecIndicatorEnabled());
    return onCameraState(setState);
  }, []);

  if (!indicatorEnabled) return null;
  if (state.status !== "active" && state.status !== "paused") return null;
  const active = state.status === "active";

  return (
    <div className="mb-4 inline-flex min-h-8 items-center gap-2 rounded-full border border-[var(--line)] bg-black/65 px-3 py-1.5 text-white backdrop-blur" role="status" aria-live="polite">
      <span className="rec-dot h-2 w-2 rounded-full" style={{ background: active ? "#f87171" : "#fbbf24" }} aria-hidden="true" />
      <span className="text-[var(--type-12)] font-bold tracking-[0.14em]">{active ? "REC · CAMERA ON" : "PAUSED"}</span>
    </div>
  );
}
