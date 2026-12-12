# MEMOBUTTON Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build MEMOBUTTON — a mobile-first PWA that continuously observes a live phone camera, identifies objects and scene arrangements, and stores searchable visual memories with timestamps and evidence, so a user can ask "where is my blue bottle?" and get the latest verified location with the supporting frame.

**Architecture:** Zero-backend static PWA (Next.js App Router, `output: "export"`, React 19, TypeScript, Tailwind). All processing is on-device: camera via `getUserMedia`, AI via TensorFlow.js (`@tensorflow-models/coco-ssd` for object detection — free, ~5MB, runs on the phone), scene understanding as an honestly-labelled heuristic over detected objects + simple spatial rules, object identity via visual-signature matching, memory in IndexedDB (local, no servers, no keys, no telemetry). No cloud uploads anywhere; camera frames never leave the device.

**Tech Stack:** Next.js 15, React 19, TypeScript, Tailwind CSS v4, @tensorflow/tfjs-core, @tensorflow/tfjs-backend-webgl, @tensorflow-models/coco-ssd, idb, vitest, jsdom/happy-dom. Free only.

**Spec:** `docs/spec.md` (user-provided PRD, in-repo). Honest scope: the free browser model cannot run true bookshelf-vs-cupboard or decoration scene understanding (those are not COCO classes). The app implements the PRD's *mechanism* — two-level understanding, temporal memory, identity tracking, honest confidence statuses, automated location updates — with heuristic scene labels explicitly marked "heuristic" in the UI, and unidentified objects saved as UNIDENTIFIED with evidence rather than invented names. Personal learning (Stage 6) is partial: user corrections are stored and applied only to the corrected object, never generalized.

## Global Constraints

- Free only: no API keys, no cloud services, no paid tiers, no accounts, no telemetry. All assets/dependencies free.
- No backend. The app is a static export served by any static server (`npx serve` / `python3 -m http.server` / any PWA host). Camera requires HTTPS or localhost — document this; local dev works over http://localhost.
- Camera frames never leave the device. No cloud uploads, ever. No audio recording.
- Mobile-first, Android + Chrome first, but must degrade gracefully elsewhere.
- Every identification must show an honest confidence and one of three statuses: VERIFIED / NEEDS VERIFICATION / UNIDENTIFIED. Never fabricate precision.
- The latest reliable sighting always wins in search results; history is preserved, never overwritten.
- Never claim an object's *current* location — only last-seen location — unless evidence is sufficiently recent.
- All timestamps and "last seen" values shown must come from actual saved records.
- Accessibility: visible camera-active indicator; easy pause; high-contrast dark theme.

## Review Focus

Five input classes the spec implies but no test exercises by default — each gets a test in the task that owns the code:

1. **Severely blurred / motion-blurred frame** — must be skipped for detailed analysis, not used as sole evidence. → Task 4 blur test.
2. **Similar-looking objects** (e.g. textbook vs book) — must not be merged into one identity. → Task 5 identity test.
3. **Partial visibility** (object hidden mid-stream) — identity must be retained, location must not be updated. → Task 5/6 test.
4. **Unrecognized object** (not in COCO classes, e.g. wallet/keys/headphones) — must be saved as UNIDENTIFIED with evidence, not named. → Task 4/6 test.
5. **Camera front/rear switch mid-observation** — stream must restart cleanly, no stale frame overlays. → Task 2 test.

---

## Tasks

### Task 1: Project scaffold + git + design foundation

**Files:**
- Create: `package.json` (Next.js 15, React 19, TS, Tailwind v4, deps below)
- Create: `app/layout.tsx`, `app/page.tsx` (placeholder home), `app/globals.css`, `next.config.ts` (`output: "export"`), `tsconfig.json`, `.gitignore`, `.env.example` (none needed — none used), `README.md` (product vision, honest scope, setup, "not yet built" list)
- Create: `public/manifest.webmanifest` (name MEMOBUTTON, icons, display standalone)
- Create: `docs/spec.md` (the user PRD, verbatim)
- Repo: `git init`

**Interfaces:**
- Produces: a buildable Next.js app (`npm run build` passes), static export in `out/`.

- [ ] Step 1: `git init` in `/home/armaan025/memobutton`; confirm `package.json` exists (Next 15 + React 19 + Tailwind v4 + lucide-react for icons + idb + tfjs/coco-ssd + vitest).
- [ ] Step 2: `npm install` (expect Pages-sized install; ~2-3 min).
- [ ] Step 3: `npm run build` — must pass; fix errors.
- [ ] Step 4: commit `feat: scaffold memobutton pwa`.

### Task 2: Camera engine + dashboard shell (Stage 1)

**Files:**
- Create: `src/lib/camera.ts` — `startCamera({facing})`, `stopCamera()`, `switchFacing()`, `captureFrame()`, `getStatus()`, `getResolution()`; emits status via callback/event. Uses `navigator.mediaDevices.getUserMedia` with `{video: {facingMode, width: {ideal: 1280}, height: {ideal: 720}}}`; tracks `MediaStreamTrack`, `video.videoWidth/videoHeight`. Handles denial with a friendly state; supports `front`/`rear` switch (stops + restarts).
- Create: `src/components/CameraFeed.tsx` — `<video>` with mirrored rear feed, status pill (IDLE/ACTIVE/PAUSED/ERROR + resolution), front/rear switch button, pause/resume button, capture button.
- Modify: `app/page.tsx` — dashboard layout: left column live feed, right column status + time, start/pause observation card, recent memory teaser.

**Interfaces:**
- Consumes: `src/lib/camera.ts`, `app/globals.css`.
- Produces: `startCamera() → Promise<MediaStream>`, `switchFacing(facing: "front"|"rear") → Promise<MediaStream>`, `captureFrame() → Promise<HTMLCanvasElement>`; dashboard shell.

- [ ] Step 1: write `src/lib/camera.ts` (no DOM-dependent tests needed — logic tested via typecheck).
- [ ] Step 2: write `CameraFeed.tsx` + dashboard; `npm run build`.
- [ ] Step 3: smoke test over `http://localhost:3000` (dev server; getUserMedia works on localhost) — start/pause/switch/capture; confirm no crash. (Manual check — real phone camera can't be automated here.)
- [ ] Step 4: commit `feat: camera engine + dashboard`.

### Task 3: Frame analysis engine — quality, blur, selection (Stage 3)

**Files:**
- Create: `src/lib/frames.ts` — `assessFrame(canvas) → FrameQuality {score (0-1), laplacianVariance, blurScore, brightness, isBlurry, resolution}` using downscaled grayscale Laplacian variance (standard blur metric, threshold tuned to `>= 40` as "sharp"), plus `selectFrame(candidates: FrameQuality[]) → best`. All pure functions, testable.
- Create: `src/lib/analysis.ts` — the observation loop: every ~750ms, draw current video frame → assess quality → if sharp enough, keep; send to detector. Export `startObservation({onAnalysis})`, `stopObservation()`.

**Interfaces:**
- Produces: `assessFrame(canvas: HTMLCanvasElement) → FrameQuality`, `selectFrame(candidates: FrameQuality[]) → FrameQuality`, `startObservation(...)`.
- Test: `src/lib/__tests__/frames.test.ts` — blurry blur-check must reject a noise image and accept a sharp synthetic image (deterministic synthetic texture vs. blurred via canvas filter).

- [ ] Step 1: write `frames.ts` + failing test (synthetic sharp vs. blurred canvas).
- [ ] Step 2: run vitest — fail; implement; pass.
- [ ] Step 3: add `analysis.ts` loop (no unit test — wiring; verified via build + live smoke).
- [ ] Step 4: commit `feat: frame quality + selection`.

### Task 4: AI recognition engine (Stage 2)

**Files:**
- Create: `src/lib/detect.ts` — lazy-loads `coco-ssd` model (one-time ~5MB download, `tf.ready()` wait), `detectObjects(canvas) → DetectedObject[] {label, confidence, box:[x,y,w,h], area}`; returns `[]` + status `loading`/`error` honestly, never throws out of the loop.
- Create: `src/components/Overlay.tsx` — absolutely-positioned bounding boxes over the video (label + confidence, color by confidence tier).
- Modify: `src/lib/analysis.ts` — after selection, call `detectObjects`; store last result; expose `getLatestAnalysis()`.

**Interfaces:**
- Consumes: `frames.ts` (selection), `detect.ts` (detection).
- Produces: `detectObjects(canvas) → DetectedObject[]`; analysis loop returns `{frame, objects, scene}`.
- Test: `src/lib/__tests__/detect.test.ts` — synthetic canvas with no detectable objects returns `[]` (with model stubbed/mocked to avoid CI network fetch — model is injected as parameter `model?: CocoSsd`).

- [ ] Step 1: write test — inject a fake model returning a fixed detection; assert mapping/filtering (confidence >= 0.35).
- [ ] Step 2: implement `detect.ts`.
- [ ] Step 3: rewrite `analysis.ts` to consume detection results; verify build.
- [ ] Step 4: commit `feat: coco-ssd detection + overlay`.

### Task 5: Scene understanding + spatial relationships (Stage 3)

**Files:**
- Create: `src/lib/scene.ts` — `classifyScene(objects: DetectedObject[]) → SceneAnalysis {label, confidence, details: string[], heuristic: true}`. Rules (explicitly labelled heuristic, in code and UI):
  - "dining area": dining table detected + 1+ chairs → heuristic dining scene.
  - "study/desk area": laptop + keyboard/mouse/books + chair → heuristic study area.
  - "bedroom": bed detected (+ pillow/blanket heuristic from close-by items).
  - "living room": couch/sofa + side items (plants, tables, remote).
  - "shelf/clutter": stacked items (books/bottles/cups) near a vertical edge → heuristic shelf/clutter area (NOT bookshelf — honest label).
  - "home": anything else.
  Spatial relationships from detected boxes: `ON` (object bottom ≈ support top), `BESIDE` (centers close horizontally), `INSIDE` (box fully inside another), `AROUND` (objects clustered around table area), `NEAR` (small gap), `ATTACHED TO` (near door/wall region — heuristic, low confidence).
- Create: `src/lib/relationships.ts` — `deriveRelationships(objects) → Relationship[] {subject, predicate, object, confidence}`.
- Create: `src/components/SceneCard.tsx` — displays label + confidence + relationship list, with "heuristic" badge.
- Test: `src/lib/__tests__/scene.test.ts` — dining table + 2 chairs → "dining area"; laptop+keyboard → study; no objects → "home" at low confidence; bookshelf-like stack → shelf/clutter (NOT bookshelf); ON relationship computed for a bottle sitting on the table box; BESIDE computed for chairs.

**Interfaces:**
- Produces: `classifyScene(objects) → SceneAnalysis`, `deriveRelationships(objects) → Relationship[]`.

- [ ] Step 1: failing tests.
- [ ] Step 2: implement `scene.ts` + `relationships.ts`.
- [ ] Step 3: wire into analysis loop + analysis screen.
- [ ] Step 4: commit `feat: heuristic scene understanding + relationships`.

### Task 6: Memory database + identity tracking (Stage 5)

**Files:**
- Create: `src/lib/memory.ts` — IndexedDB wrapper (`idb`) with stores: `objects` (objectId, name, status, lastSeenTimestamp, lastScene, lastImageBlob, history[]), `sightings` (id, objectId, name, status, timestamp, sceneLabel, imageBlob, relationships, confidence, heuristic), `corrections` (id, objectId, originalName, correctedName, timestamp). `initMemoryDB()`, `saveSighting(sighting) → {objectId, isNewObject}`, `getObject(objectId)`, `getAllObjects()`, `searchObjects(query)`, `exportAll()`, `deleteAll()`.
- Create: `src/lib/identity.ts` — `matchObject(a: NewSighting, candidates: StoredObject[]) → {match: boolean, objectId: string, confidence: number, status}`. Matching: same label family (bottle vs bottle), size ratio within 0.4–2.5×, color-histogram similarity ≥ 0.75 (computed from captured image + stored image via canvas downsample → simple hue histogram). Returns NEEDS VERIFICATION (→ not merged; separate provisional object + correction prompt) rather than guessing.
- Create: `src/lib/sightings.ts` — `processSighting()`: takes latest analysis → finds/creates object → **updates latest location** from the new sighting (never overwrites history) → stores image evidence. Statuses: VERIFIED (match confidence ≥ 0.8 + sharp frame), NEEDS VERIFICATION (uncertain match or fuzzy frame), UNIDENTIFIED (no reliable object or confidence too low).
- Test: `src/lib/__tests__/identity.test.ts` — same-bottle match above threshold; similar-looking different bottles NOT merged; histogram similarity sanity; NEEDS VERIFICATION path.
- Test: `src/lib/__tests__/memory.test.ts` — using a mocked `idb`; assert history preserved across two sightings of the same object and that last-seen location updates.

**Interfaces:**
- Produces: `saveSighting()`, `getObject()`, `getAllObjects()`, `searchObjects()`, `exportAll()`, `deleteAll()`, `processSighting()`.

- [ ] Step 1: failing tests (identity + memory).
- [ ] Step 2: implement `memory.ts`, `identity.ts`, `sightings.ts`.
- [ ] Step 3: wire into analysis loop — every useful frame → `processSighting` → store.
- [ ] Step 4: commit `feat: memory database + identity tracking`.

### Task 7: Natural-language search + memory screen (Stage 5)

**Files:**
- Create: `src/lib/search.ts` — pure function `searchMemories(query, objects) → SearchResult[] {object, answer, excerpt, timestamp, scene, confidence, status, matches: string[]}`. Natural language: "where is my blue bottle" → tokenize (strip stopwords, simple synonyms map: keys→key, wallet→purse/wallet, headphones→headset, phone→mobile phone, backpack→bag), match against object name + description + scene + recent relationship text. Returns `answer` string in the PRD's exact voice ("Your blue bottle was last seen on the dining table at 1:23 PM."). `confidence` derived from the verification status + match quality. Never fabricate: no reliable match → honest "no reliable match found" result.
- Create: `app/memory/page.tsx` — saved-objects grid (image thumbnail, name, last-seen, status pill, match/confidence), search bar, detail view with sightings history (timeline, locations, images).
- Create: `app/memory/[objectId]/page.tsx` — detail: all sightings, latest location highlighted, history, confidence.
- Test: `src/lib/__tests__/search.test.ts` — "where is my blue bottle" matches object named "blue bottle" in dining area; "did I see my keys today" → object named "key" (synonym path); no-match case returns honest not-found; name-match precedence over incidental description match.

**Interfaces:**
- Produces: `searchMemories(query, objects) → SearchResult[]`; memory screen.

- [ ] Step 1: failing tests.
- [ ] Step 2: implement `search.ts` + memory screens.
- [ ] Step 3: build + verify.
- [ ] Step 4: commit `feat: search + memory screen`.

### Task 8: Analysis screen, corrections, settings, PWA polish (Stage 6 partial)

**Files:**
- Modify: `app/page.tsx` → dashboard (live feed, start/pause, status) now wired to full pipeline (detection → scene → memory processed → recent memories).
- Create: `app/analysis/page.tsx` — full-screen live feed with overlay boxes, scene card, relationships, verification status, heuristic badge, latest timestamp.
- Create: `app/corrections/page.tsx` — user corrections: rename object, mark verified/unverified, "teach" personal object (stores correction + applies to THIS object only — never generalizes to similar objects).
- Create: `app/settings/page.tsx` — camera settings (mirroring, quality), observation controls, storage (export JSON, delete all, count), privacy (local-only statement, no uploads, visible indicator), about/honest-scope list.
- Create: `public/sw.js` — minimal offline service worker (cache shell + manifest); `app/layout.tsx` registers it via `useEffect`.
- Create: `src/components/CameraIndicator.tsx` — persistent visible recording-active dot (top corners, safe-area).

**Interfaces:**
- Produces: full app navigation (dashboard / analysis / memory / corrections / settings).
- Test: `src/lib/__tests__/corrections.test.ts` — correction stored + applied only to the corrected object.

- [ ] Step 1: corrections module + test.
- [ ] Step 2: settings + corrections screens + service worker.
- [ ] Step 3: dashboard polish + camera indicator.
- [ ] Step 4: commit `feat: corrections + settings + PWA polish`.

### Task 9: README, install docs, final verification

**Files:**
- Create: `README.md` — product vision, honest scope, quickstart (`npm install && npm run dev`, `npm run build && npx serve out`), PWA install notes (HTTPS/localhost required), architecture, what is NOT yet built, how to run tests.
- Run: `npm run build && npm test` + manual smoke.
- Commit `docs: readme + final verification`.

**Interfaces:**
- Produces: a working, documented PWA.

---

## Plan self-review

- Spec coverage: camera (T2), frames/blur (T3), detection (T4), scene + relationships (T5), temporal memory + identity + location updates (T6), NLP search + memory (T7), corrections/settings (T8), README/scope (T9). Acceptance tests map to: bookshelf→shelf/clutter heuristic (T5), dining table (T5), chairs+fruit→chairs+table (T5), flowers→decoration heuristic (T5), pillow→bed scene (T5), bags vs laptops (T4/5: backpack ≠ laptop classes), individual objects (T4), relationships (T5/6), identity across angle changes (T6), blurred-frame rejection (T3), memory evidence (T6/7), NLP search (T7), honest UNIDENTIFIED (T5/7). Personal learning (Stage 6) is partial by design — corrections store + apply per-object (T8).
- Type consistency: `FrameQuality`, `DetectedObject`, `SceneAnalysis`, `Relationship`, `StoredObject`, `Sighting`, `Correction` defined once in their files and used consistently.
- Edge cases from Review Focus each have a test in the task that owns them (T3 blur, T6 identity, T6-7 partial visibility/identity retention, T3/T4 unidentified objects, T2 stream restart).
- Proportion: plan is ~1.5× the estimated code — acceptable for an app this size.
- Risks: (1) tfjs/coco-ssd model download in sandbox-less dev (first-load ~5MB, then cached); (2) `idb` IndexedDB in SSR — guarded by `useEffect`/`typeof window` checks; (3) `next.config.ts` static export with App Router — standard.
