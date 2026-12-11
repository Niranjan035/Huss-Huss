# HUSS HUSS HUSS

The 30-second 6·7 challenge. Move your hands, make some noise, become a HUSS legend.

A local-only browser game built with React, TypeScript, Vite, Web Audio, and real MediaPipe hand tracking. No recording, no uploading, no fake scores.

## Quick start

```bash
npm install
npm run dev
```

Open the printed `http://localhost:5173` URL in Chrome, Edge, Firefox, or Safari and allow camera access. Camera access requires `localhost` or HTTPS.

> The MediaPipe WASM runtime and the 7.8 MB hand landmarker model are served locally from `public/wasm` and `public/models`. First load takes a few seconds while the hand engine wakes up.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Typecheck and produce a production build in `dist` |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | TypeScript strict check |
| `npm test` | Run the detector, engine, timer, and rank unit tests |
| `npm run smoke:hardware` | Verify the real webcam opens and MediaPipe initializes |

## How it plays

1. **Landing** — start the challenge.
2. **Camera check** — webcam preview, MediaPipe readiness, live hand detection, and optional detector tuning. `START CHALLENGE` stays disabled until tracking is ready.
3. **Countdown** — 3, 2, 1, HUSS! with audio beats.
4. **Gameplay** — 30 seconds. Every completed hand oscillation increments the score, fires “HUSS!”, shakes the score board, and grows the streak. Pause, resume, or restart from the HUD.
5. **Results** — total HUSS, best streak, HUSS per second, left/right split, rank, next-rank target, and a generated 1080×1350 share card. Play again, share, or go home.

The camera is released immediately when the round ends, when quitting, and on unmount.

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

`GestureDetectionService` consumes palm positions, not raw frames. A rep is only emitted when a hand completes a full down-stroke then up-stroke oscillation:

- amplitude gate (default 5.2% of frame height, measured on the palm),
- reversal hysteresis (must retrace 36% of the wave before a stroke confirms),
- minimum stroke duration and per-hand cycle cooldown,
- smoothing, missing-hand grace, and large-jump re-anchoring for occlusions,
- duplicate handedness dropped per frame so one physical hand cannot score twice,
- optional strict alternation between hands,
- monotonic timestamps, so stale frames are ignored.

Scoring, streaks, and hand splits live in `GameEngine`. The timer is wall-clock based, not tick-count based, so janky frames cannot extend the round.

## Architecture

```
src/
  App.tsx                       screen orchestration + session/sound lifecycle
  components/                   landing, setup, countdown, gameplay, results, brand, sound
  game/
    CameraManager.ts            permission/error mapping, stream lifecycle
    HandTrackingService.ts      MediaPipe HandLandmarker init + detection
    GestureDetectionService.ts  oscillation state machine
    GameEngine.ts               score, streak, hand split
    GameTimer.ts                wall-clock countdown
    GameSession.ts              orchestration + typed events
    SoundManager.ts             Web Audio samples, mute, speech fallback
    scoreCard.ts                canvas share-card renderer
    ranks.ts / results.ts       rank bands and result shaping
  styles/                       design system + per-screen styles
public/
  audio/                        generated HUSS samples
  models/                       local hand landmarker task
  wasm/                         local MediaPipe WASM runtime
```

## Privacy

- All camera inference happens on the device with MediaPipe.
- No frames are recorded, uploaded, or sent anywhere.
- No analytics or network calls at runtime, apart from loading the app and its local assets.
- The share card is generated locally in a canvas; sharing only happens when the player presses the share button.

## Verification

- `npm run typecheck` and `npm run build` pass.
- `npm test` covers 34 cases: gesture cycles, half strokes, jitter, duplicate observations, cooldown, occlusion, reset, alternation, scoring/streaks, timer pause/resume, rank boundaries, and results math.
- Headless Chrome smoke tests exercised the real MediaPipe pipeline against a synthetic camera feed built from MediaPipe's sample hand photo:
  - both hands detected and locked during setup,
  - score reached 36 with a 1.2 HUSS/sec average and a x36 best streak in a 30-second round,
  - results rank and 1080×1350 share card rendered,
  - camera tracks reported `ended` after the round,
  - pause froze the timer, resume continued it, restart reset the round,
  - quit released the camera and a new round reacquired it,
  - permission-denied, no-camera, tracking-failure, and dead-camera-during-setup screens all rendered,
  - no horizontal overflow at 1440, 1024, or 390 px widths.
- A physical webcam test on this machine opened the **HP Wide Vision HD Camera** through real `getUserMedia` at 1280×720, displayed live frames, and initialized MediaPipe hand tracking in Chrome.

**Physical hand-gesture caveat:** the physical webcam check confirmed camera capture and tracking initialization, but no human hands were in front of the camera during the automated run. Real-world hand counting was therefore validated with MediaPipe's sample hand photo on a synthetic moving camera feed, not with a live person. Detection thresholds are adjustable in the setup screen's “Tune the HUSS detector” panel.

Browser scripts require Chrome and `puppeteer-core` (already a dev dependency):

```bash
node scripts/smoke.mjs
node scripts/interaction.mjs
node scripts/errors.mjs
node scripts/layout.mjs
node scripts/hardware.mjs
```

They expect Chrome at the default Windows path and the sample image at `%TEMP%\woman_hands.jpg`; override with `CHROME_PATH`, `HAND_IMAGE`, and `SMOKE_URL`. `hardware.mjs` uses the real webcam and requires `--use-fake-ui-for-media-stream` permission handling built into the script.
