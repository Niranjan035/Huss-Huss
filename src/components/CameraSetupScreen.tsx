import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  CircleDashed,
  Hand,
  LoaderCircle,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Timer,
} from 'lucide-react'
import type { GameSession } from '../game/GameSession'
import { TUNING_PRESETS } from '../game/SliceDetectionService'
import type {
  HandLabel,
  HudState,
  SessionFailure,
  SessionPhase,
  SliceTuning,
  TrackingState,
} from '../game/types'
import { loadTuning, saveTuning, sanitizeTuning } from '../game/tuningStorage'
import { Brand } from './Brand'
import { SoundToggle } from './SoundToggle'

interface CameraSetupScreenProps {
  session: GameSession
  hostVideoRef: RefObject<HTMLVideoElement | null>
  phase: SessionPhase
  stream: MediaStream | null
  failure: SessionFailure | null
  muted: boolean
  volume: number
  onToggleSound: () => void
  onVolumeChange: (volume: number) => void
  onBack: () => void
  onRetry: () => void
  onStart: () => void
}

const EMPTY_HUD: HudState = {
  remainingMs: 30000,
  durationMs: 30000,
  score: 0,
  combo: 0,
  bestCombo: 0,
  multiplier: 1,
  bonusCount: 0,
  doublePoints: false,
  slowMotion: false,
  handCount: 0,
  handLabels: [],
}

interface CalibrationCoverage {
  left: boolean
  right: boolean
  up: boolean
  down: boolean
}

const EMPTY_COVERAGE: CalibrationCoverage = {
  left: false,
  right: false,
  up: false,
  down: false,
}

/** How far the fingertip must travel from its starting point to register a direction. */
const CALIBRATION_TRAVEL = 0.08

export function CameraSetupScreen({
  session,
  hostVideoRef,
  phase,
  stream,
  failure,
  muted,
  volume,
  onToggleSound,
  onVolumeChange,
  onBack,
  onRetry,
  onStart,
}: CameraSetupScreenProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hud, setHud] = useState<HudState>(EMPTY_HUD)
  const [tuning, setTuning] = useState<SliceTuning>(() => loadTuning())
  const [coverage, setCoverage] = useState<CalibrationCoverage>(EMPTY_COVERAGE)
  const [hasTracked, setHasTracked] = useState(false)
  const coverageRef = useRef<CalibrationCoverage>(EMPTY_COVERAGE)
  const originRef = useRef<{ x: number; y: number } | null>(null)
  const hasTrackedRef = useRef(false)

  const ready = phase === 'ready'
  const loading = phase === 'requesting-camera' || phase === 'loading-tracking'
  const errored = phase === 'error' || Boolean(failure)
  const handsDetected = hud.handCount > 0
  const directionsComplete =
    coverage.left && coverage.right && coverage.up && coverage.down
  // Calibration is optional, but a live finger must have been seen at least
  // once before the round can start.
  const canStart = ready && hasTracked

  useEffect(() => {
    const video = hostVideoRef.current
    if (!video) return

    session.setTuning(tuning)
    session.setOverlay(canvasRef.current)
    void session.initialize(video)

    return () => {
      session.setOverlay(null)
    }
    // Initialization deliberately runs once when this screen mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, hostVideoRef])

  useEffect(() => {
    const unsubscribe = session.on('hud', setHud)
    return unsubscribe
  }, [session])

  useEffect(() => {
    const unsubscribe = session.on('tracking', (state: TrackingState) => {
      const tip = state.tips[0]
      if (!tip || !tip.visible) return

      if (!hasTrackedRef.current) {
        hasTrackedRef.current = true
        setHasTracked(true)
      }

      if (!originRef.current) {
        originRef.current = { x: tip.x, y: tip.y }
      }
      const origin = originRef.current
      const dx = tip.x - origin.x
      const dy = tip.y - origin.y
      const next = { ...coverageRef.current }
      if (dx < -CALIBRATION_TRAVEL) next.left = true
      if (dx > CALIBRATION_TRAVEL) next.right = true
      if (dy < -CALIBRATION_TRAVEL) next.up = true
      if (dy > CALIBRATION_TRAVEL) next.down = true

      const changed =
        next.left !== coverageRef.current.left ||
        next.right !== coverageRef.current.right ||
        next.up !== coverageRef.current.up ||
        next.down !== coverageRef.current.down

      if (changed) {
        // Re-centre after each successful direction so all four are reachable
        // no matter where the finger first appeared.
        originRef.current = { x: tip.x, y: tip.y }
        coverageRef.current = next
        setCoverage(next)
      }
    })
    return unsubscribe
  }, [session])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !stream) return
    video.srcObject = stream
    void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [stream])

  function applyTuning(next: SliceTuning, persist = true) {
    const safe = sanitizeTuning(next)
    setTuning(safe)
    session.setTuning(safe)
    if (persist) saveTuning(safe)
  }

  function retry() {
    onRetry()
    const video = hostVideoRef.current
    if (video) {
      session.setOverlay(canvasRef.current)
      void session.initialize(video)
    }
  }

  return (
    <div className="screen setup">
      <header className="screen-nav">
        <button type="button" className="btn btn--ghost btn--nav" onClick={onBack}>
          <ArrowLeft size={17} /> BACK
        </button>
        <Brand small />
        <SoundToggle
          muted={muted}
          volume={volume}
          onToggle={onToggleSound}
          onVolumeChange={onVolumeChange}
          compact
        />
      </header>

      <main className="setup__main">
        <div className="setup__heading">
          <div className="eyebrow">
            <span className="eyebrow__line" />
            STEP 01 / CAMERA CHECK
          </div>
          <h1 className="screen-title">
            SHOW ME
            <br />
            YOUR <span className="text-acid">HANDS.</span>
          </h1>
          <p className="setup__intro">
            Stand back, get both hands in frame, and move like the algorithm is
            watching. Because it is.
          </p>
        </div>

        {errored ? (
          <ErrorPanel failure={failure} onRetry={retry} onBack={onBack} />
        ) : (
          <div className="setup__layout">
            <div className="camera-stage" aria-label="Live camera preview">
              <video
                ref={videoRef}
                className="camera-stage__video"
                muted
                playsInline
                autoPlay
              />
              <canvas ref={canvasRef} className="camera-stage__canvas" />
              <div className="camera-stage__vignette" />
              <div className="camera-stage__scan" />

              <div className="camera-stage__corners" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </div>

              <div className="camera-stage__top">
                <span className={`live-chip${stream ? '' : ' is-waiting'}`}>
                  <span className="live-chip__dot" />
                  {stream ? 'LIVE · LOCAL ONLY' : 'CAMERA WAKING UP'}
                </span>
                <span
                  className={`track-chip${
                    ready ? ' is-on' : loading ? ' is-loading' : ''
                  }`}
                >
                  {ready ? <Check size={14} /> : <LoaderCircle size={14} />}
                  {ready ? 'TRACKING ON' : loading ? 'LOADING' : 'OFFLINE'}
                </span>
              </div>

              <div className="camera-stage__center">
                {!stream && loading && (
                  <div className="camera-wait">
                    <span className="camera-wait__icon">
                      <Camera size={30} />
                    </span>
                    <strong>WAITING FOR THE CAMERA</strong>
                    <p>
                      If your browser asked for permission, hit <b>Allow</b>.
                      We&apos;ll keep the light on.
                    </p>
                    <span className="loading-bar">
                      <span />
                    </span>
                  </div>
                )}

                {stream && phase === 'loading-tracking' && (
                  <div className="camera-wait camera-wait--compact">
                    <span className="camera-wait__icon camera-wait__icon--spin">
                      <LoaderCircle size={30} />
                    </span>
                    <strong>WAKING UP THE HAND ENGINE</strong>
                    <p>
                      Local model loading. First run takes a moment — no video
                      is going anywhere.
                    </p>
                    <span className="loading-bar">
                      <span />
                    </span>
                  </div>
                )}

                {ready && !handsDetected && (
                  <div className="hand-hunt">
                    <div className="hand-hunt__icon">
                      <Hand size={40} />
                      <span className="hand-hunt__ping" />
                    </div>
                    <strong>I CAN&apos;T SEE YOUR HANDS</strong>
                    <span>Step back. Show your palms. Point your index finger.</span>
                  </div>
                )}

                {ready && handsDetected && (
                  <div className="hands-locked">
                    <Check size={15} />
                    {formatHandLabels(hud.handLabels)} LOCKED
                  </div>
                )}
              </div>

              {ready && (
                <div
                  className={`camera-stage__calibration${
                    handsDetected ? ' is-live' : ' is-waiting'
                  }`}
                >
                  <div className="calibration__head">
                    <span className="calibration__status">
                      <span className="calibration__dot" />
                      {handsDetected ? 'INDEX FINGER TRACKED' : 'NO FINGER DETECTED'}
                    </span>
                    <span className="calibration__count">
                      {directionsComplete
                        ? 'CALIBRATED'
                        : `${countCoverage(coverage)}/4`}
                    </span>
                  </div>
                  <p className="calibration__prompt">
                    {directionsComplete
                      ? 'Tracking confirmed — start when you are ready.'
                      : 'Point one index finger at the camera, then draw ← → ↑ ↓'}
                  </p>
                  <div className="calibration__directions" aria-hidden="true">
                    <span className={coverage.left ? 'is-done' : ''}>
                      <ArrowLeft size={13} /> LEFT
                    </span>
                    <span className={coverage.right ? 'is-done' : ''}>
                      RIGHT <ArrowRight size={13} />
                    </span>
                    <span className={coverage.up ? 'is-done' : ''}>
                      <ArrowUp size={13} /> UP
                    </span>
                    <span className={coverage.down ? 'is-done' : ''}>
                      DOWN <ArrowDown size={13} />
                    </span>
                  </div>
                </div>
              )}

              <div className="camera-stage__bottom">
                <span>
                  <ScanLine size={15} /> KEEP BOTH HANDS IN FRAME
                </span>
                <span className="camera-stage__privacy">
                  <ShieldCheck size={14} /> NEVER RECORDED
                </span>
              </div>
            </div>

            <aside className="setup__side">
              <div className="readiness">
                <span className="readiness__title">PRE-FLIGHT CHECK</span>
                <ReadinessRow
                  label="Camera"
                  state={stream ? 'done' : loading ? 'active' : 'idle'}
                  detail={stream ? 'LIVE' : loading ? 'WAITING' : 'OFF'}
                />
                <ReadinessRow
                  label="Hand tracking"
                  state={ready ? 'done' : loading ? 'active' : 'idle'}
                  detail={ready ? 'READY' : loading ? 'LOADING' : 'OFF'}
                />
                <ReadinessRow
                  label="Hands"
                  state={handsDetected ? 'done' : ready ? 'active' : 'idle'}
                  detail={
                    handsDetected
                      ? `${hud.handCount} DETECTED`
                      : ready
                        ? 'SHOW THEM'
                        : 'WAITING'
                  }
                />
                <ReadinessRow
                  label="Index finger"
                  state={hasTracked ? 'done' : ready ? 'active' : 'idle'}
                  detail={
                    hasTracked
                      ? directionsComplete
                        ? 'CALIBRATED'
                        : 'TRACKED'
                      : ready
                        ? 'POINT IT'
                        : 'WAITING'
                  }
                />
              </div>

              <div className="setup-tip">
                <Sparkles size={17} />
                <div>
                  <strong>THE HUSS STANCE</strong>
                  <p>
                    Point your index finger at the camera and flick it through
                    the flying objects. Slow hands barely graze.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="btn btn--primary btn--start"
                disabled={!canStart}
                onClick={onStart}
              >
                <span>
                  {loading
                    ? 'GETTING READY…'
                    : ready && !hasTracked
                      ? 'SHOW YOUR INDEX FINGER'
                      : ready
                        ? 'START CHALLENGE'
                        : 'NOT READY'}
                </span>
                <span className="btn__icon">
                  {loading || (ready && !hasTracked) ? (
                    <LoaderCircle size={22} className="spin" />
                  ) : (
                    <ArrowRight size={22} />
                  )}
                </span>
              </button>

              {ready && !handsDetected && (
                <p className="setup__warning">
                  <AlertTriangle size={14} />
                  {hasTracked
                    ? 'Finger lost — put your hand back in frame before starting.'
                    : 'Point your index finger at the camera to wake the blade.'}
                </p>
              )}

              <p className="setup__micro">
                <Timer size={13} /> 30 seconds once you start. Camera shuts off
                the moment the challenge ends.
              </p>

              <details className="tuning">
                <summary>
                  <SlidersHorizontal size={16} />
                  TUNE THE SLICE DETECTOR
                  <span>NERD MODE</span>
                </summary>
                <div className="tuning__body">
                  <div className="tuning__presets">
                    {Object.entries(TUNING_PRESETS).map(([key, preset]) => (
                      <button
                        key={key}
                        type="button"
                        className={`tuning__preset${
                          isPreset(tuning, preset.values) ? ' is-active' : ''
                        }`}
                        onClick={() => applyTuning(preset.values)}
                        title={preset.description}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <label className="range-row">
                    <span>
                      BLADE SIZE <b>{(tuning.tipRadius * 100).toFixed(1)}%</b>
                    </span>
                    <input
                      type="range"
                      min="3.5"
                      max="14"
                      step="0.2"
                      value={tuning.tipRadius * 100}
                      onChange={(event) =>
                        applyTuning({
                          ...tuning,
                          tipRadius: Number(event.target.value) / 100,
                        })
                      }
                    />
                  </label>

                  <label className="range-row">
                    <span>
                      MIN SWIPE SPEED <b>{tuning.minSwipeSpeed.toFixed(2)}x</b>
                    </span>
                    <input
                      type="range"
                      min="20"
                      max="200"
                      step="5"
                      value={tuning.minSwipeSpeed * 100}
                      onChange={(event) =>
                        applyTuning({
                          ...tuning,
                          minSwipeSpeed: Number(event.target.value) / 100,
                        })
                      }
                    />
                  </label>

                  <label className="range-row">
                    <span>
                      SMOOTHING <b>{tuning.smoothingMs}ms</b>
                    </span>
                    <input
                      type="range"
                      min="6"
                      max="60"
                      step="1"
                      value={tuning.smoothingMs}
                      onChange={(event) =>
                        applyTuning({
                          ...tuning,
                          smoothingMs: Number(event.target.value),
                        })
                      }
                    />
                  </label>

                  <div className="tuning__foot">
                    <span>
                      Bigger blade and lower speed = easier slices. Smoothing
                      trades responsiveness for calm.
                    </span>
                    <button
                      type="button"
                      className="tuning__reset"
                      onClick={() => applyTuning(TUNING_PRESETS.standard.values)}
                    >
                      RESET
                    </button>
                  </div>
                </div>
              </details>
            </aside>
          </div>
        )}
      </main>
    </div>
  )
}

function ReadinessRow({
  label,
  state,
  detail,
}: {
  label: string
  state: 'done' | 'active' | 'idle'
  detail: string
}) {
  return (
    <div className={`readiness__row is-${state}`}>
      <span className="readiness__icon">
        {state === 'done' ? (
          <Check size={13} />
        ) : state === 'active' ? (
          <LoaderCircle size={13} className="spin" />
        ) : (
          <CircleDashed size={13} />
        )}
      </span>
      <span>{label}</span>
      <b>{detail}</b>
    </div>
  )
}

function ErrorPanel({
  failure,
  onRetry,
  onBack,
}: {
  failure: SessionFailure | null
  onRetry: () => void
  onBack: () => void
}) {
  const code = failure?.code ?? 'unknown'
  return (
    <div className="camera-error">
      <div className="camera-error__icon">
        <AlertTriangle size={34} />
      </div>
      <div className="camera-error__copy">
        <span className="eyebrow">CAMERA CHECK FAILED</span>
        <h2>{failure?.title ?? 'The camera did a 6-7 and vanished'}</h2>
        <p>{failure?.message ?? 'The camera setup did not finish. Try again.'}</p>
        <div className="camera-error__hint">{hintForError(code)}</div>
        {failure?.detail && (
          <details className="camera-error__detail">
            <summary>Technical details</summary>
            <code>{failure.detail}</code>
          </details>
        )}
        <div className="camera-error__actions">
          <button type="button" className="btn btn--primary" onClick={onRetry}>
            TRY AGAIN <ArrowRight size={18} />
          </button>
          <button type="button" className="btn btn--ghost" onClick={onBack}>
            <ArrowLeft size={17} /> BACK HOME
          </button>
        </div>
      </div>
    </div>
  )
}

function hintForError(code: SessionFailure['code']): string {
  switch (code) {
    case 'permission-denied':
      return 'Click the lock or camera icon near the address bar → allow camera access → hit Try Again.'
    case 'no-camera':
      return 'No webcam detected. Try another device, or connect a camera and reload.'
    case 'camera-busy':
      return 'Close the tab or app that is currently using the camera, then hit Try Again.'
    case 'insecure-context':
      return 'Open the game on http://localhost or an HTTPS address. Camera access is blocked on plain HTTP and file:// pages.'
    case 'unsupported':
      return 'Use a recent version of Chrome, Edge, Firefox, or Safari on a device with a camera.'
    case 'tracking-failed':
      return 'The local MediaPipe files may be missing or blocked. Check that /wasm and /models are served, then reload.'
    default:
      return 'Give it one more try. If it keeps failing, reload the page and check your browser permissions.'
  }
}

function countCoverage(coverage: CalibrationCoverage): number {
  return (
    Number(coverage.left) +
    Number(coverage.right) +
    Number(coverage.up) +
    Number(coverage.down)
  )
}

function formatHandLabels(labels: HandLabel[]): string {
  if (labels.length === 0) return 'HANDS'
  if (labels.length === 2) return 'LEFT + RIGHT HANDS'
  return `${labels[0].toUpperCase()} HAND`
}

function isPreset(current: SliceTuning, preset: SliceTuning): boolean {
  return (
    Math.abs(current.minSwipeSpeed - preset.minSwipeSpeed) < 0.0001 &&
    Math.abs(current.tipRadius - preset.tipRadius) < 0.0001 &&
    Math.abs(current.historyMs - preset.historyMs) < 0.0001
  )
}
