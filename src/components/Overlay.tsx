"use client";
import type { DetectedObject } from "@/lib/scene";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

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
    <div className="pointer-events-none absolute inset-0" aria-hidden={!objects.length}>
      {objects
        .filter((o) => o.area > 0 && o.box[2] > 1 && o.box[3] > 1)
        .map((o, i) => {
          // Coordinates are normalized against the exact frame each model saw.
          // The wrapper's aspect ratio matches the video stream, so boxes align.
          const x1 = clamp((o.box[0] / frameW) * 100, 0, 100);
          const y1 = clamp((o.box[1] / frameH) * 100, 0, 100);
          const x2 = clamp(((o.box[0] + o.box[2]) / frameW) * 100, 0, 100);
          const y2 = clamp(((o.box[1] + o.box[3]) / frameH) * 100, 0, 100);
          const bw = x2 - x1;
          const bh = y2 - y1;
          if (bw < 0.4 || bh < 0.4) return null;
          const color = o.confidence >= 0.8 ? "var(--accent)" : o.confidence >= 0.5 ? "#fbbf24" : "var(--muted)";
          const sources = o.sources?.filter(Boolean) ?? [];
          return (
            <div
              key={`${o.label}-${o.box[0]}-${i}`}
              className="absolute rounded-md border-2 shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
              style={{ left: `${x1}%`, top: `${y1}%`, width: `${bw}%`, height: `${bh}%`, borderColor: color }}
            >
              <span
                className="absolute left-0 max-w-[220px] truncate whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold text-[#0b0d12] shadow"
                style={{
                  background: color,
                  top: y1 < 7 ? "2px" : "-20px",
                }}
              >
                {o.label} · {(o.confidence * 100).toFixed(0)}%
                {sources.length > 1 ? ` · ${sources.length} models` : ""}
              </span>
            </div>
          );
        })}
    </div>
  );
}
