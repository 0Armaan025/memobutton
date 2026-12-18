# MEMOBUTTON

AI-powered wearable visual memory assistant. Mobile-first PWA, local-first, privacy-first.

**Current engine stack** (free, on-device):
1. **YOLOv10-nano** via ONNX Runtime Web (live tier) — mAP 38.5, ~5MB, ~5-15ms inference in a Web Worker with WebGPU/WASM
2. **YOLOv10-small** (refinement tier) — mAP 46.5, ~7.6MB, runs once on a settled frame to catch small/ambiguous objects the fast tier misses
3. **TensorFlow COCO-SSD** — on-device fallback, always available
4. **Florence-2** (opt-in) — Microsoft VLM, 103MB, dense detection + captions
5. **Florence-2** (opt-in, ~200MB) — writes a real natural-language scene description ("A brown dog is looking at the camera..."). Works as a background caption layer with ANY engine, not just when selected.
6. **Nemotron VL 120B** (opt-in cloud) — NVIDIA free API
7. **OCR** — Tesseract.js in a Web Worker

**Key speed/accuracy improvements:**
- Two-tier detection: nano keeps the feed live, small refines the frame a memory is built from (the deep tier only loads when the live tier is fast enough to spare the worker; on a slow WASM-only device it stays off rather than stalling the feed)
- Motion-gated inference: zero CPU on static scenes, re-run only on movement
- Multi-frame confirmation: objects must appear in 3+ consecutive frames
- Color/size/location matching for persistent object identity
- Scene-change detection via 12x7 grayscale signatures
- Adaptive cadence: 180ms floor, stretches to 1.2s under load
- Throttled UI emits: no re-render unless something changed


AI-powered visual memory assistant — mobile-first PWA.

MEMOBUTTON observes the world around you with your phone camera, identifies objects and scene arrangements, and remembers where everything was last seen. Ask questions in plain language — "Where is my blue bottle?" — and get the latest verified location with the supporting frame.

**Everything runs on-device.** No accounts, no cloud, no keys, no telemetry. Camera frames never leave your device.

## What it does (today)

**First-run consent gate:** MEMOBUTTON never observes until you explicitly acknowledge it — a clear, high-contrast consent sheet appears before the camera can start. Resettable in Settings.

**Two AI paths (free):**
- **Local (default)** — TensorFlow.js COCO-SSD on-device: object detection, memory and scene understanding. Nothing leaves your phone.
- **Nemotron AI vision (opt-in, NVIDIA free)** — Nemotron 3.5 Super VL 120B: richer scene understanding for ANY object (not just COCO classes), relationships and description at frame level. Opt-in via Settings → Nemotron AI vision. The user pastes their own free NVIDIA API key (build.nvidia.com → API keys), stored only on-device. Frames WILL be sent to NVIDIA's free API when enabled — local-only is the default. Rate-limited free tier: the app waits 4s between calls automatically and falls back to local detection on rate limits, errors or offline.

- **Live camera** — rear-facing by default, front/rear switch, pause/resume, individual frame capture, visible REC indicator, proper permission-error handling.
- **First-run consent gate** — explicit acknowledgment before the camera may start; resettable any time.
- **Visible camera-active indicator** — a persistent REC dot (toggleable in Settings).
- **Auto-start observation** — optional setting (off by default) to start observation on the Live tab (requires consent + explicit opt-in).
- **Frame quality gating** — blur/sharpness analysis; blurry frames pause detailed analysis (never used as sole evidence).
- **Object detection** — on-device TensorFlow.js (`@tensorflow-models/coco-ssd`, free, ~5MB first-load, no keys). Bounding-box overlay with honest confidence.
- **Scene understanding** — honest heuristic labels over detected objects: dining area, study area, bedroom, living room, shelf/clutter area (never claims a "bookshelf" the model cannot see). Marked "heuristic" in the UI.
- **Spatial relationships** — ON / INSIDE / BESIDE / AROUND / ABOVE / BELOW relationships derived from box geometry.
- **Memory database** — per-object persistent identity, automatic location updates when an object is seen in a new scene, history preserved (never overwritten). Same-object same-location sightings update the timestamp without duplicating history.
- **Detection stabilization** — multi-frame dedupe/smoothing so objects don't jitter in the feed.
- **Natural-language search** — "where is my blue bottle?", "did I see my keys today?", "when did I last see my headphones?" — matched against object names, labels, scenes and synonyms. Honest "no reliable match" when nothing matches.
- **Corrections** — rename/confirm objects; corrections apply to that object only, never generalize to similar-looking ones.
- **Privacy** — local-only IndexedDB storage, export-to-JSON, delete-all, visible camera indicator. No audio, no uploads, no hidden recording.

## What it does NOT do (honest limits)

- **No bookshelf-vs-cupboard or decoration scene understanding.** COCO-SSD is object detection — it does not have bookshelf, decoration-arrangement or flower classes. The heuristic labels cover dining/study/bedroom/living/shelf scenes; anything else reads as "Home (indoor)".
- **No wallets, keys, headphones, watches, laptops-as-belongings detection.** COCO classes are limited; unrecognized and weak detections are saved as UNIDENTIFIED with evidence, never invented.
- **No wearable-camera hardware integration** — this is the website; the wearable component is a future product.
- **No GPS or "current location" claims** — only last-seen locations, with timestamps.
- **Personal learning is partial** — corrections are stored and applied per-object; there is no cross-session model retraining (by design).
- **No 80–90% accuracy guarantee** — COCO-SSD + heuristics is a working prototype; accuracy is measured per-task, not claimed globally.

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000 (works on localhost for camera access)
```

Production build (static export → any static host/PWA installer):

```bash
npm run build        # writes ./out
npm start            # npx serve ./out
```

**Camera requires HTTPS or localhost** — on your phone: host on any static-HTTPS host (GitHub Pages, Cloudflare Pages, netlify, your own HTTPS server) and open the URL in Chrome. Local dev on `http://localhost` works on the same machine. on the phone. For a real Android phone: host on any static-HTTPS host (GitHub Pages, Cloudflare Pages, netlify, your own HTTPS server) and open the URL in Chrome. Local dev on `http://localhost` works on the same machine.

Install as PWA: open in Chrome → menu → "Add to Home screen".

## Tests

```bash
npm test             # vitest — 39 unit tests (frames, detection, scene, relationships, identity, memory, search, corrections)
npm run typecheck    # tsc --noEmit
```

## Architecture

```
camera → frame quality assessment → frame selection → COCO-SSD detection
       → scene understanding (heuristic) + spatial relationships
       → identity match (color signature + size + label + sharpness)
       → memory database (IndexedDB — local-only)
       → natural-language search over structured memories
```

| Layer | File |
|---|---|
| Camera engine | `src/lib/camera.ts` |
| Frame quality | `src/lib/frames.ts` |
| Detection (COCO-SSD) | `src/lib/detect.ts` |
| Scene (heuristic) | `src/lib/scene.ts` |
| Relationships | `src/lib/relationships.ts` |
| Identity matching | `src/lib/identity.ts` |
| Sighting pipeline | `src/lib/sightings.ts` |
| Memory (IndexedDB) | `src/lib/memory.ts` |
| Natural-language search | `src/lib/search.ts` |
| Personal learning | `src/lib/corrections.ts` |
| Observation loop | `src/lib/analysis.ts` + `src/lib/stabilize.ts` (multi-frame smoothing) |

## Documentation

- `docs/spec.md` — the user-provided PRD (verbatim)
- `docs/superpowers/plans/2026-12-13-memobutton.md` — the implementation plan

## Status

Stage 1–5 implemented end-to-end (camera, detection, scene, memory, search). Stage 6 (personal learning) partially implemented. Stage 4 motion/tracking: frame-quality gating + identity matching across frames is in; IMU/optical-flow/multi-angle viewpoint tracking is not yet implemented.


## Local model manager

Settings → "Local model manager" lets you explicitly download & load **Florence-2-base-ft** (~103MB quantized, cached by the browser) before using it. It shows download progress and retries on failure. Then select Florence-2 in "Which AI is analyzing?" — it gives dense object detection with boxes plus a minute-detail caption, fully on-device. COCO-SSD is the instant fallback if the model is not loaded or fails.


## Visual intelligence pipeline (offline-first)

MEMOBUTTON runs on-device by default (internet only for one-time model downloads, plus the opt-in Nemotron cloud path):

1. **Continuous scan** — 320px video thumbnails every 200ms for quality/motion; smaller 416px frames for analysis. Frames are only captured when motion is detected. Temporary frames live only in RAM and are released after use.
2. **Detection** — TensorFlow COCO-SSD (fast default), Florence-2 in a Web Worker (dense detection + captions), Nemotron VL (opt-in cloud). Video-thumbnail and full-image detections are fused without double-counting the same model.
3. **Hierarchical region inspection** — large furniture regions (cupboards, shelves, tables, beds) are cropped, upscaled, and re-scanned so small objects on/inside them are found.
3.5. **Motion-gated inference** — after ~1 second of no movement, AI inference stops entirely. CPU drops to zero; results are timestamp-refreshed until something moves. — structure + contents + context decide bookshelf vs almirah vs refrigerator vs storage cabinet. Closed units report "contents unknown" instead of inventing contents.
5. **Room report** — structured per-object report (type, evidence, contents, spatial relations) on the Live tab.
6. **Identity** — colour + size + aspect-ratio signatures match the same physical object across sightings; latest location updates automatically, history is preserved.
7. **OCR** — on-device Tesseract reads visible text (auto-scan in idle gaps + on-demand Scan button); stored on sightings and searchable.
8. **Shake handling** — mildly blurry frames are unsharp-enhanced before analysis; severe blur is gated; detections are stabilized across frames.

### Roadmap (not yet built)
- ~~**Custom YOLO detector**~~ — NOT planned: training it well enough for this use case needs a large, carefully labelled dataset of real rooms/objects from wearable-camera viewpoints, which is impractical here. The pipeline uses free pretrained models only (COCO-SSD, Florence-2, OWL-ViT, Tesseract OCR) plus deterministic reasoning (furniture rules, scene graph, tracker).
- **SAM-style segmentation** for exact object boundaries (currently bounding boxes + region crops).
- **PaddleOCR** evaluation against the current Tesseract stack.
