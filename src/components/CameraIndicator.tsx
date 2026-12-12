"use client";
import { useEffect, useState } from "react";
import { onCameraState, type CameraState } from "@/lib/camera";

export default function CameraIndicator() {
  const [state, setState] = useState<CameraState>({
    status: "idle", facing: "rear", resolution: null, fps: null, error: null, active: false,
  });
  useEffect(() => onCameraState(setState), []);
  if (state.status !== "active" && state.status !== "paused") return null;
  return (
    <div className="pointer-events-none fixed left-3 top-3 z-50 flex items-center gap-2 rounded-full border border-[var(--line)] bg-black/70 px-3 py-1.5 backdrop-blur">
      <span className={"relative flex h-2.5 w-2.5"}>
        {state.status === "active" && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
        )}
        <span className={"relative inline-flex h-2.5 w-2.5 rounded-full " + (state.status === "active" ? "bg-red-400" : "bg-amber-400")} />
      </span>
      <span className="text-[10px] font-bold tracking-widest text-white">
        {state.status === "active" ? "REC · CAMERA ON" : "PAUSED"}
      </span>
    </div>
  );
}
