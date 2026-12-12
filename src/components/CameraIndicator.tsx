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
    <div className="pointer-events-none fixed left-4 top-4 z-50 flex items-center gap-2 rounded-full border border-[var(--line)] bg-black/75 px-3.5 py-1.5 backdrop-blur">
      <span className="rec-dot h-2 w-2 rounded-full" style={{ background: active ? "#f87171" : "#fbbf24" }} />
      <span className="text-[10px] font-bold tracking-[0.2em] text-white">{active ? "REC · CAMERA ON" : "PAUSED"}</span>
    </div>
  );
}
