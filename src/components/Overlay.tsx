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
        .filter((object) => object.area > 0 && object.box[2] > 1 && object.box[3] > 1)
        .map((object) => {
          // Coordinates are normalized against the exact frame each model saw.
          // The wrapper's aspect ratio matches the video stream, so boxes align.
          const x1 = clamp((object.box[0] / frameW) * 100, 0, 100);
          const y1 = clamp((object.box[1] / frameH) * 100, 0, 100);
          const x2 = clamp(((object.box[0] + object.box[2]) / frameW) * 100, 0, 100);
          const y2 = clamp(((object.box[1] + object.box[3]) / frameH) * 100, 0, 100);
          const boxWidth = x2 - x1;
          const boxHeight = y2 - y1;
          if (boxWidth < 0.4 || boxHeight < 0.4) return null;

          const color = object.confidence >= 0.8 ? "var(--accent)" : object.confidence >= 0.5 ? "#fbbf24" : "var(--muted)";
          const sources = object.sources?.filter(Boolean) ?? [];

          return (
            <div
              key={`${object.label}-${object.box[0]}-${object.box[1]}`}
              className="absolute rounded-md border-2 shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
              style={{ left: `${x1}%`, top: `${y1}%`, width: `${boxWidth}%`, height: `${boxHeight}%`, borderColor: color }}
            >
              <span
                className="absolute left-0 max-w-[220px] truncate whitespace-nowrap rounded px-1.5 py-0.5 text-[var(--type-12)] font-bold text-[#0b0d12] shadow"
                style={{ background: color, top: y1 < 7 ? "2px" : "-20px" }}
              >
                {object.label} · {(object.confidence * 100).toFixed(0)}%
                {sources.length > 1 ? ` · ${sources.length} models` : ""}
              </span>
            </div>
          );
        })}
    </div>
  );
}
