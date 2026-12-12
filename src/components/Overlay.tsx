"use client";
import type { DetectedObject } from "@/lib/scene";

export default function Overlay({ objects, frameRef }: { objects: DetectedObject[]; frameRef?: React.RefObject<HTMLVideoElement | null> }) {
  const w = frameRef?.current?.videoWidth || 1280;
  const h = frameRef?.current?.videoHeight || 720;
  return (
    <div className="pointer-events-none absolute inset-0">
      {objects.filter((o) => o.area > 0 && o.box[2] > 1 && o.box[3] > 1).map((o, i) => {
        const x = (o.box[0] / w) * 100;
        const y = (o.box[1] / h) * 100;
        const bw = (o.box[2] / w) * 100;
        const bh = (o.box[3] / h) * 100;
        const color = o.confidence >= 0.8 ? "var(--accent)" : o.confidence >= 0.5 ? "#fbbf24" : "var(--muted)";
        return (
          <div
            key={`${o.label}-${i}`}
            className="absolute border-2"
            style={{ left: `${x}%`, top: `${y}%`, width: `${bw}%`, height: `${bh}%`, borderColor: color }}
          >
            <span
              className="absolute -top-5 left-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold text-[#0b0d12]"
              style={{ background: color }}
            >
              {o.label} · {(o.confidence * 100).toFixed(0)}%
            </span>
          </div>
        );
      })}
    </div>
  );
}
