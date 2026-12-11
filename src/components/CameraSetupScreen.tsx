import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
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
import { TUNING_PRESETS } from '../game/GestureDetectionService'
import type {
  GestureTuning,
  HandLabel,
  HudState,
  SessionFailure,
  SessionPhase,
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
  onToggleSound: () => void
  onBack: () => void
  onRetry: () => void
  onStart: () => void
}

const EMPTY_HUD: HudState = {
  remainingMs: 30000,
  durationMs: 30000,
  score: 0,
  streak: 0,
  bestStreak: 0,
  handCount: 0,
  handLabels: [],
}

export function CameraSetupScreen({
  session,
  hostVideoRef,
  phase,
  stream,
  failure,
  muted,
  onToggleSound,
  onBack,
  onRetry,
  onStart,
}: CameraSetupScreenProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hud, setHud] = useState<HudState>(EMPTY_HUD)
  const [tuning, setTuning] = useState<GestureTuning>(() => loadTuning())

  const ready = phase === 'ready'
  const loading = phase === 'requesting-camera' || phase === 'loading-tracking'
  const errored = phase === 'error' || Boolean(failure)
  const handsDetected = hud.handCount > 0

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
    const video = videoRef.current
    if (!video || !stream) return
    video.srcObject = stream
    void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [stream])

  function applyTuning(next: GestureTuning, persist = true) {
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
        <SoundToggle muted={muted} onToggle={onToggleSound} compact />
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
                    <span>Step back. Show your palms. Big vertical moves.</span>
                  </div>
                )}

                {ready && handsDetected && (
                  <div className="hands-locked">
                    <Check size={15} />
                    {formatHandLabels(hud.handLabels)} LOCKED
                  </div>
                )}
              </div>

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
              </div>

              <div className="setup-tip">
                <Sparkles size={17} />
                <div>
                  <strong>THE HUSS STANCE</strong>
                  <p>
                    Palms facing each other. Alternate one hand up, one hand
                    down. Make it obvious.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="btn btn--primary btn--start"
                disabled={!ready}
                onClick={onStart}
              >
                <span>{ready ? 'START CHALLENGE' : loading ? 'GETTING READY…' : 'NOT READY'}</span>
                <span className="btn__icon">
                  {loading ? (
                    <LoaderCircle size={22} className="spin" />
                  ) : (
                    <ArrowRight size={22} />
                  )}
                </span>
              </button>

              {ready && !handsDetected && (
                <p className="setup__warning">
                  <AlertTriangle size={14} /> No hands yet — you can start, but
                  the score will stay very lonely.
                </p>
              )}

              <p className="setup__micro">
                <Timer size={13} /> 30 seconds once you start. Camera shuts off
                the moment the challenge ends.
              </p>

              <details className="tuning">
                <summary>
                  <SlidersHorizontal size={16} />
                  TUNE THE HUSS DETECTOR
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
                      WAVE SIZE <b>{(tuning.minAmplitude * 100).toFixed(1)}%</b>
                    </span>
                    <input
                      type="range"
                      min="2"
                      max="12"
                      step="0.2"
                      value={tuning.minAmplitude * 100}
                      onChange={(event) =>
                        applyTuning({
                          ...tuning,
                          minAmplitude: Number(event.target.value) / 100,
                        })
                      }
                    />
                  </label>

                  <label className="range-row">
                    <span>
                      MIN TIME BETWEEN HUSS <b>{tuning.minCycleMs}ms</b>
                    </span>
                    <input
                      type="range"
                      min="110"
                      max="420"
                      step="5"
                      value={tuning.minCycleMs}
                      onChange={(event) =>
                        applyTuning({
                          ...tuning,
                          minCycleMs: Number(event.target.value),
                        })
                      }
                    />
                  </label>

                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={tuning.requireAlternation}
                      onChange={(event) =>
                        applyTuning({
                          ...tuning,
                          requireAlternation: event.target.checked,
                        })
                      }
                    />
                    <span>
                      STRICT ALTERNATION
                      <small>Counts only left-right alternating reps.</small>
                    </span>
                  </label>

                  <div className="tuning__foot">
                    <span>
                      Smaller wave = easier. Longer cooldown = harder to spam.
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

function formatHandLabels(labels: HandLabel[]): string {
  if (labels.length === 0) return 'HANDS'
  if (labels.length === 2) return 'LEFT + RIGHT HANDS'
  return `${labels[0].toUpperCase()} HAND`
}

function isPreset(current: GestureTuning, preset: GestureTuning): boolean {
  return (
    Math.abs(current.minAmplitude - preset.minAmplitude) < 0.0001 &&
    Math.abs(current.minCycleMs - preset.minCycleMs) < 0.0001
  )
}
