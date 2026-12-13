# HUSS HUSS HUSS

The 30-second 6·7 slicing challenge. Flick your index finger, cut the flying HUSS, become a legend.

A local-only browser game built with React, TypeScript, Vite, Web Audio, and real MediaPipe hand tracking. No recording, no uploading, no fake scores.

## Quick start

```bash
npm install
npm run dev
```

Open the printed `http://localhost:5174` URL in Chrome, Edge, Firefox, or Safari and allow camera access. Camera access requires `localhost` or HTTPS. The port is pinned to `5174` (strict), so Vite fails loudly instead of silently moving to another app's port.

> The MediaPipe WASM runtime and the 7.8 MB hand landmarker model are served locally from `public/wasm` and `public/models`. First load takes a few seconds while the hand engine wakes up.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Typecheck and produce a production build in `dist` |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | TypeScript strict check |
| `npm test` | Run the detector, engine, audio, timer, and rank unit tests |
| `npm run smoke:hardware` | Verify the real webcam opens and MediaPipe initializes |

## How it plays

1. **Landing** — start the challenge.
2. **Camera check** — webcam preview, MediaPipe readiness, a live index-fingertip reticle, and a simple ← → ↑ ↓ calibration sweep. A green/red status shows whether the finger is tracked, and `START CHALLENGE` stays disabled until a fingertip has actually been seen. Optional detector tuning lives in the same panel.
3. **Countdown** — 3, 2, 1, HUSS! with audio beats.
4. **Gameplay** — 30 seconds. Your index fingertip is the blade. Natural swipes cut flying fruit-like objects into pieces, throw sparks, and pop a score float at the cut. Beginner pacing starts with one slow, large object at a time and only gradually adds a second object later in the round. Every confirmed slice plays the original HUSS recording. Consecutive slices build a combo (x2 at 3, x3 at 5, x5 HUSS GOD MODE at 10) with rotating callouts. Golden HUSS, Rainbow HUSS, and a cast of tiny cartoon objects appear at random, and rare DOUBLE POINTS, GOLDEN RAIN, SLOW MOTION, and HUSS FRENZY events break up the round. Slow drift never scores and a sliced object cannot score twice. Low-confidence tracking draws the blade but cannot score. Pause, resume, or restart from the HUD.
5. **Results** — total points, best combo, slices per second, left/right split, rank, next-rank target, and a generated 1080×1350 share card. Play again, share, or go home.

The camera is released immediately when the round ends, when quitting, and on unmount.

### Surprise objects

| Object | Rarity | Points | Extra |
| --- | --- | --- | --- |
| Everyday HUSS | Common | 1 | Normal fruit-like targets |
| Golden HUSS | Rare | 5 | Gold burst particles, screen shake |
| Rainbow HUSS | Very rare | 10 | Rainbow screen flash, starts a short double-point window |
| Rubber duck | Occasional | 2 | Cartoon sticker target |
| Tiny chicken | Occasional | 3 | Cartoon sticker target |
| Flying shades | Occasional | 2 | Cartoon sticker target |
| Meme face | Occasional | 4 | Cartoon sticker target |
| Spinning star | Occasional | 3 | Cartoon sticker target |

Random events stay rare (usually one or two per round) and never spawn a wall of objects: **DOUBLE POINTS** doubles scoring for 8 seconds, **GOLDEN RAIN** drops up to three bonus HUSS, **SLOW MOTION** eases object speed for 6 seconds, and **HUSS FRENZY** adds a short burst of extra targets. Visual effects respect `prefers-reduced-motion`.

### Ranks

| Score | Rank |
| --- | --- |
| 0–10 | HUSS NOOB |
| 11–20 | HUSS APPRENTICE |
| 21–35 | HUSS ENJOYER |
| 36–50 | HUSS MASTER |
| 51–75 | HUSS LEGEND |
| 76+ | HUSS FINAL BOSS |

## Detection model

`SliceDetectionService` consumes index-fingertip landmarks (MediaPipe landmark 8), not palm waves:

- the normalized camera point is mirrored and projected with the same `object-fit: cover` math as the video, so the blade lines up with the hand on screen,
- short movement history (default 130 ms) is turned into swept segments,
- a segment must exceed the minimum swipe speed (default 0.42 stage heights/sec) before it can slice, so ordinary natural waves count while slow drift never does,
- speed-adaptive smoothing absorbs jitter when the finger is still but snaps almost instantly during a real swipe; setup and gameplay render the tip/trail at display rate,
- teleport-sized jumps re-anchor instead of scoring, a brief missing hand keeps its blade state, and a persistent handedness swap no longer teleports the blade,
- low-confidence observations (below 0.3) can draw the blade but never award points,
- duplicate handedness observations are dropped and each object is removed on its first confirmed hit,
- the newest path segments are tested against forgiving hitboxes, so one natural swipe can cut several objects.

`GameEngine` owns trajectories, gravity, spawning, combo scoring, bonus objects, fragments, particles, and per-hand slice counts. The timer is wall-clock based, not tick-count based, so janky frames cannot extend the round.

## Architecture

```
src/
  App.tsx                       screen orchestration + session/sound lifecycle
  components/                   landing, setup, countdown, gameplay, results, brand, sound
  game/
    CameraManager.ts            permission/error mapping, stream lifecycle
    HandTrackingService.ts      MediaPipe HandLandmarker init + detection
    SliceDetectionService.ts    fingertip history, smoothing, swipe segments
    projection.ts               mirrored cover-fit camera → stage projection
    GameEngine.ts               objects, slicing, combos, bonuses, score, particles
    drawGameplay.ts             blade trail, flying objects, fragments, particles
    drawHands.ts                mirrored hand skeleton + overlay helpers
    GameTimer.ts                wall-clock countdown
    GameSession.ts              orchestration + typed events
    SoundManager.ts             original recording playback, volume, mute
    scoreCard.ts                canvas share-card renderer
    ranks.ts / results.ts       rank bands and result shaping
  styles/                       design system + per-screen styles
public/
  audio/                        original HUSS recording (huss-meme.mp3)
  models/                       local hand landmarker task
  wasm/                         local MediaPipe WASM runtime
```

## Privacy

- All camera inference happens on the device with MediaPipe.
- No frames are recorded, uploaded, or sent anywhere.
- No analytics or network calls at runtime, apart from loading the app and its local assets.
- The share card is generated locally in a canvas; sharing only happens when the player presses the share button.

## Audio

- Every confirmed slice plays `public/audio/huss-meme.mp3` from the local build at its original pitch and tempo.
- The recording is bounded to a two-voice pool so rapid slices stay punchy instead of turning into overlapping mush.
- There is no text-to-speech, speech-synthesis fallback, or generated HUSS voice in the shipped app.
- The mute toggle and volume slider persist under `huss-huss-huss:muted` and `huss-huss-huss:volume`. Volume is available on every screen, including the pause panel.
- Audio is unlocked on the first user gesture for reliable desktop and mobile playback.

## Verification

- `npm run typecheck` and `npm run build` pass.
- The browser suites below were rerun against the production `vite preview` build, not just the dev server.
- `npm test` covers 58 cases: mirrored/cover projection, slow drift rejection, fast swipe segments, teleport re-anchoring, handedness-swap continuity, tracking-confidence propagation, tracking-loss grace, duplicate observations, object slicing, duplicate-slice prevention, multi-object swipes, combos and multipliers, bonus objects, pause/resume, spawning, timer pause/resume, rank boundaries, results math, Golden/Rainbow/funny object scoring, combo milestones, random events (double points, golden rain, slow motion, frenzy), and the slice→authentic-audio bridge (10 slices produce exactly 10 playback requests, mute/volume respected, two-voice cap).
- Headless Chrome smoke tests exercised the real MediaPipe pipeline against a synthetic camera feed built from MediaPipe's sample hand photo. A `?slice-test=1` bridge placed small objects under the real tracked fingertip while it moved naturally; detection, projection, scoring, and audio still ran through the normal pipeline.
  - both hands detected, and `START CHALLENGE` only enabled after a fingertip was tracked during setup,
  - the blade sliced 75 objects for 501 points with an x75 best combo in a 30-second round,
  - results rank and 1080×1350 share card rendered,
  - camera tracks reported `ended` after the round,
  - pause froze the timer, resume continued it, restart reset the round,
  - `huss-meme.mp3` was fetched, no generated WAVs were requested, and the original recording started for the countdown hit plus every confirmed slice at playback rate 1 (no speech synthesis),
  - quit released the camera and a new round reacquired it,
  - permission-denied, no-camera, tracking-failure, and dead-camera-during-setup screens all rendered,
  - no horizontal overflow at 1440, 1024, or 390 px widths.
- A physical webcam test on this machine opened the **HP Wide Vision HD Camera** through real `getUserMedia` at 1280×720, displayed live frames, and initialized MediaPipe hand tracking in Chrome.

**Physical hand-gesture caveat:** the physical webcam check confirmed camera capture and tracking initialization, but no human hands were in front of the camera during the automated run. Real-world slicing was therefore validated with MediaPipe's sample hand photo on a synthetic moving camera feed, not with a live person. Slice thresholds are adjustable in the setup screen's “Tune the slice detector” panel.

Browser scripts require Chrome and `puppeteer-core` (already a dev dependency):

```bash
node scripts/smoke.mjs
node scripts/interaction.mjs
node scripts/errors.mjs
node scripts/layout.mjs
node scripts/hardware.mjs
```

They expect Chrome at the default Windows path and the sample image at `%TEMP%\woman_hands.jpg`; override with `CHROME_PATH`, `HAND_IMAGE`, and `SMOKE_URL`. `hardware.mjs` uses the real webcam and requires `--use-fake-ui-for-media-stream` permission handling built into the script.
