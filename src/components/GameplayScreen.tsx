import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  Flame,
  Hand,
  Home,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Timer,
  Zap,
} from 'lucide-react'
import type { GameSession } from '../game/GameSession'
import type { GameplayEvent, HudState, SessionPhase, SliceEvent } from '../game/types'
import { Brand } from './Brand'
import { SoundToggle } from './SoundToggle'

interface GameplayScreenProps {
  session: GameSession
  stream: MediaStream | null
  phase: SessionPhase
  muted: boolean
  volume: number
  onToggleSound: () => void
  onVolumeChange: (volume: number) => void
  onRestart: () => void
  onQuit: () => void
}

interface BurstState {
  id: number
  word: string
  meta: string
  x: number
  y: number
  rotate: number
  drift: number
}

interface SliceFloat {
  id: number
  points: number
  x: number
  y: number
  bonus: boolean
  rainbow: boolean
}

interface ImpactState {
  id: number
  rainbow: boolean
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

export function GameplayScreen({
  session,
  stream,
  phase,
  muted,
  volume,
  onToggleSound,
  onVolumeChange,
  onRestart,
  onQuit,
}: GameplayScreenProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const effectId = useRef(0)
  const [hud, setHud] = useState<HudState>(EMPTY_HUD)
  const [burst, setBurst] = useState<BurstState | null>(null)
  const [floats, setFloats] = useState<SliceFloat[]>([])
  const [gameEvent, setGameEvent] = useState<GameplayEvent | null>(null)
  const [impact, setImpact] = useState<ImpactState | null>(null)

  const paused = phase === 'paused'
  const seconds = Math.ceil(hud.remainingMs / 1000)
  const progress =
    hud.durationMs > 0
      ? Math.min(1, Math.max(0, 1 - hud.remainingMs / hud.durationMs))
      : 0
  const urgent = hud.remainingMs <= 5500
  const scoreLabel = String(hud.score).padStart(3, '0')

  useEffect(() => {
    session.setOverlay(canvasRef.current)
    return () => {
      session.setOverlay(null)
    }
  }, [session])

  useEffect(() => {
    const unsubscribeHud = session.on('hud', setHud)
    const unsubscribeEvent = session.on('event', (event) => {
      setGameEvent(event)
      if (event.type === 'rainbow' || event.type === 'frenzy' || event.type === 'golden-rain') {
        effectId.current += 1
        setImpact({ id: effectId.current, rainbow: event.type === 'rainbow' })
      }
    })
    const unsubscribeSlice = session.on('slice', (slice: SliceEvent) => {
      effectId.current += 1
      const id = effectId.current
      const milestone =
        slice.combo === 3 ||
        slice.combo === 5 ||
        slice.combo === 7 ||
        slice.combo === 10

      setFloats((current) =>
        [
          ...current,
          {
            id,
            points: slice.points,
            x: slice.x,
            y: slice.y,
            bonus: slice.bonus,
            rainbow: slice.variant === 'rainbow',
          },
        ].slice(-10),
      )

      if (slice.bonus || milestone) {
        setImpact({ id, rainbow: slice.variant === 'rainbow' })
        setBurst({
          id,
          word:
            slice.variant === 'rainbow'
              ? 'RAINBOW!'
              : slice.variant === 'golden'
                ? 'GOLDEN!'
                : comboBurstWord(slice.combo),
          meta: `${slice.bonus ? 'BONUS' : slice.objectKind} · +${slice.points}${
            slice.multiplier > 1 ? ` · x${slice.multiplier}` : ''
          }`,
          x: Math.min(84, Math.max(16, slice.x * 100)),
          y: Math.min(72, Math.max(24, slice.y * 100)),
          rotate: (Math.random() - 0.5) * 10,
          drift: (Math.random() - 0.5) * 90,
        })
      }
    })
    return () => {
      unsubscribeHud()
      unsubscribeEvent()
      unsubscribeSlice()
    }
  }, [session])

  useEffect(() => {
    if (!gameEvent) return
    const timer = window.setTimeout(() => setGameEvent(null), 2_400)
    return () => window.clearTimeout(timer)
  }, [gameEvent])

  useEffect(() => {
    if (!impact) return
    const timer = window.setTimeout(
      () => setImpact(null),
      impact.rainbow ? 1_300 : 720,
    )
    return () => window.clearTimeout(timer)
  }, [impact])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !stream) return
    video.srcObject = stream
    void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [stream])

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden && session.getPhase() === 'playing') {
        session.pause()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [session])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const current = session.getPhase()
      if (current === 'playing') session.pause()
      else if (current === 'paused') session.resume()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [session])

  function togglePause() {
    if (session.getPhase() === 'playing') session.pause()
    else if (session.getPhase() === 'paused') session.resume()
  }

  return (
    <div className="screen gameplay">
      <header className="gameplay__hud">
        <div className="gameplay__hud-row">
          <div className="gameplay__brand">
            <Brand small />
          </div>

          <div className={`timer-box${urgent ? ' is-urgent' : ''}`}>
            <span className="hud-label">
              <Timer size={13} /> TIME LEFT
            </span>
            <span className="timer-box__value">
              {String(seconds).padStart(2, '0')}
              <small>s</small>
            </span>
          </div>

          <div className="score-board">
            <span className="hud-label">HUSS POINTS</span>
            <span key={hud.score} className="score-board__value">
              {scoreLabel}
            </span>
            <span className="score-board__tag">TOTAL</span>
            {hud.multiplier > 1 && (
              <span key={`multi-${hud.multiplier}`} className="score-board__multi">
                x{hud.multiplier}
              </span>
            )}
          </div>

          <div className={`streak-box${hud.combo > 0 ? ' is-hot' : ''}`}>
            <span className="hud-label">
              <Flame size={13} /> COMBO
            </span>
            <span className="streak-box__value">
              <span>x</span>
              {hud.combo || 0}
            </span>
            <span className="streak-box__best">BEST {hud.bestCombo}</span>
          </div>

          <div className="gameplay__actions">
            <SoundToggle
              muted={muted}
              volume={volume}
              onToggle={onToggleSound}
              onVolumeChange={onVolumeChange}
              compact
            />
            <button
              type="button"
              className="icon-button"
              onClick={togglePause}
              aria-label="Pause challenge"
            >
              <Pause size={19} fill="currentColor" />
            </button>
          </div>
        </div>

        <div className={`timer-track${urgent ? ' is-urgent' : ''}`}>
          <span style={{ width: `${progress * 100}%` }} />
        </div>
      </header>

      <main className="gameplay__stage-wrap">
        <div className={`gameplay__stage${impact ? ' is-shaking' : ''}`}>
          <video
            ref={videoRef}
            className="gameplay__video"
            muted
            playsInline
            autoPlay
          />
          <canvas ref={canvasRef} className="gameplay__canvas" />
          <div className="gameplay__vignette" />
          <div className="gameplay__scanline" />
          {impact?.rainbow && (
            <div
              key={`rainbow-${impact.id}`}
              className="rainbow-flash"
              aria-hidden="true"
            />
          )}
          <div className="stage-corners" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>

          <div className="gameplay__stage-top">
            <span className="live-chip">
              <span className="live-chip__dot" />
              LIVE · LOCAL
            </span>
            <div className="gameplay__stage-top-right">
              {hud.doublePoints && (
                <span className="mod-chip mod-chip--double">x2 POINTS</span>
              )}
              {hud.slowMotion && (
                <span className="mod-chip mod-chip--slow">SLOW-MO</span>
              )}
              <span
                className={`hand-chip${hud.handCount > 0 ? ' is-on' : ' is-off'}`}
              >
                <span className="hand-chip__dot" aria-hidden="true" />
                <Hand size={14} />
                {hud.handCount > 0
                  ? `TRACKING LIVE · ${hud.handCount} HAND${hud.handCount > 1 ? 'S' : ''}`
                  : 'TRACKING LOST · SHOW YOUR HANDS'}
              </span>
            </div>
          </div>

          {gameEvent && (
            <div
              key={gameEvent.id}
              className={`gameplay-event gameplay-event--${gameEvent.type}`}
              role="status"
            >
              <strong>{gameEvent.title}</strong>
              <span>{gameEvent.detail}</span>
            </div>
          )}

          {floats.map((float) => (
            <span
              key={float.id}
              className={`slice-float${float.bonus ? ' is-bonus' : ''}${
                float.rainbow ? ' is-rainbow' : ''
              }`}
              style={
                {
                  left: `${float.x * 100}%`,
                  top: `${float.y * 100}%`,
                } as CSSProperties
              }
              aria-hidden="true"
            >
              +{float.points}
            </span>
          ))}

          {burst && (
            <div
              key={burst.id}
              className="huss-burst"
              style={
                {
                  left: `${burst.x}%`,
                  top: `${burst.y}%`,
                  '--burst-rot': `${burst.rotate}deg`,
                  '--burst-drift': `${burst.drift}px`,
                } as CSSProperties
              }
              aria-hidden="true"
            >
              <span className="huss-burst__word">{burst.word}</span>
              <span className="huss-burst__meta">{burst.meta}</span>
              <span className="huss-burst__ring" />
              <span className="huss-burst__ring huss-burst__ring--two" />
            </div>
          )}

          {hud.combo >= 3 && (
            <div key={`combo-${hud.combo}`} className="combo-callout">
              <Flame size={16} /> {comboLabel(hud.combo)} · x{hud.multiplier}
            </div>
          )}

          {hud.handCount === 0 && !paused && (
            <div className="hands-lost">
              <Hand size={22} />
              <span>HANDS LOST — GET BACK IN FRAME</span>
            </div>
          )}

          {hud.score === 0 && hud.handCount > 0 && !paused && (
            <div className="start-prompt">
              <span className="start-prompt__line" />
              <strong>SLICE THE FLYING HUSS</strong>
              <span>Flick your index fingertip through the objects.</span>
              <span className="start-prompt__line" />
            </div>
          )}

          <div className="gameplay__stage-bottom">
            <span className="stage-hint">
              <Zap size={14} /> SWIPE · SLICE · HUSS
            </span>
            <span className="stage-privacy">
              <ShieldCheck size={13} /> NO RECORDING
            </span>
          </div>
        </div>
      </main>

      <footer className="gameplay__controls">
        <div className="gameplay__streak-readout">
          <span className={`streak-flame${hud.combo > 0 ? ' is-on' : ''}`}>
            <Flame size={18} />
          </span>
          <span>
            <b>{hud.combo > 0 ? `x${hud.combo} COMBO` : 'NO COMBO'}</b>
            <small>{hud.combo > 0 ? 'KEEP SLICING' : 'FIND THE FLOW'}</small>
          </span>
        </div>

        <span className="gameplay__microcopy">
          {urgent
            ? 'FINAL SECONDS. ABSOLUTE HUSS.'
            : 'INDEX FINGERTIP = BLADE · SLICE THE HUSS'}
        </span>

        <div className="gameplay__buttons">
          <button type="button" className="control-button" onClick={togglePause}>
            <Pause size={17} /> PAUSE
          </button>
          <button
            type="button"
            className="control-button control-button--restart"
            onClick={onRestart}
            title="Restart resets your score"
          >
            <RotateCcw size={17} /> RESTART
          </button>
        </div>
      </footer>

      {paused && (
        <div className="pause-overlay" role="dialog" aria-modal="true" aria-labelledby="pause-title">
          <div className="pause-panel">
            <span className="eyebrow">
              <span className="eyebrow__line" /> PAUSE MODE
            </span>
            <h2 id="pause-title">
              THE HUSS
              <br />
              CAN WAIT.
            </h2>
            <p className="pause-panel__copy">
              Timer stopped. The objects are frozen mid-air. The 6-7 will
              resume when you&apos;re ready.
            </p>

            <div className="pause-stats">
              <div>
                <span>POINTS</span>
                <b>{hud.score}</b>
              </div>
              <div>
                <span>TIME LEFT</span>
                <b>{seconds}s</b>
              </div>
              <div>
                <span>BEST COMBO</span>
                <b>x{hud.bestCombo}</b>
              </div>
            </div>

            <div className="pause-actions">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => session.resume()}
                autoFocus
              >
                KEEP HUSSING <Play size={17} fill="currentColor" />
              </button>
              <button type="button" className="btn btn--dark" onClick={onRestart}>
                <RotateCcw size={17} /> RESTART
              </button>
              <button type="button" className="btn btn--ghost" onClick={onQuit}>
                <Home size={16} /> QUIT
              </button>
            </div>

            <div className="pause-panel__footer">
              <SoundToggle
                muted={muted}
                volume={volume}
                onToggle={onToggleSound}
                onVolumeChange={onVolumeChange}
              />
              <span>ESC TO {paused ? 'RESUME' : 'PAUSE'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Word used for the one-shot milestone burst at 3, 5, 7, and 10 slices. */
function comboBurstWord(combo: number): string {
  if (combo >= 10) return 'UNSTOPPABLE!'
  if (combo >= 7) return 'BRO IS COOKING!'
  if (combo >= 5) return 'ABSOLUTE CINEMA!'
  return 'HUSS COMBO!'
}

/** Persistent combo readout shown under the spotlight. */
function comboLabel(combo: number): string {
  if (combo >= 10) return 'HUSS GOD MODE'
  if (combo >= 7) return 'BRO IS COOKING!'
  if (combo >= 5) return 'ABSOLUTE CINEMA!'
  if (combo >= 3) return 'UNSTOPPABLE!'
  return 'HUSS COMBO!'
}
