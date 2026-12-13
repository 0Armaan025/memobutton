"use client";
import type { DetectedObject } from "@/lib/scene";

export default function Overlay({
  objects,
  frameW,
  frameH,
}: {
  objects: DetectedObject[];
  frameW: number;
  frameH: number;
}) {
  if (!frameW || !frameH) return null;
  return (
    <div className="pointer-events-none absolute inset-0">
      {objects.filter((o) => o.area > 0 && o.box[2] > 1 && o.box[3] > 1).map((o, i) => {
        // Coordinates are normalized against the exact frame the model saw.
        // The <video> uses object-contain, so overlay and pixels align.
        const x = (o.box[0] / frameW) * 100;
        const y = (o.box[1] / frameH) * 100;
        const bw = (o.box[2] / frameW) * 100;
        const bh = (o.box[3] / frameH) * 100;
        if (x < -1 || y < -1 || x + bw > 101 || y + bh > 101) return null;
        const color = o.confidence >= 0.8 ? "var(--accent)" : o.confidence >= 0.5 ? "#fbbf24" : "var(--muted)";
        return (
          <div
            key={`${o.label}-${i}`}
            className="absolute rounded-md border-2"
            style={{ left: `${x}%`, top: `${y}%`, width: `${bw}%`, height: `${bh}%`, borderColor: color }}
          >
            <span
              className="absolute -top-5 left-0 max-w-[180px] truncate whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold text-[#0b0d12]"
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
