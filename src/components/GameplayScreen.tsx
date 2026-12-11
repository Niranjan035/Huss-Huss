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
import type { HandLabel, HudState, RepEvent, SessionPhase } from '../game/types'
import { Brand } from './Brand'
import { SoundToggle } from './SoundToggle'

interface GameplayScreenProps {
  session: GameSession
  stream: MediaStream | null
  phase: SessionPhase
  muted: boolean
  onToggleSound: () => void
  onRestart: () => void
  onQuit: () => void
}

interface BurstState {
  id: number
  score: number
  streak: number
  hand: HandLabel
  rotate: number
  drift: number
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

export function GameplayScreen({
  session,
  stream,
  phase,
  muted,
  onToggleSound,
  onRestart,
  onQuit,
}: GameplayScreenProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const burstId = useRef(0)
  const [hud, setHud] = useState<HudState>(EMPTY_HUD)
  const [burst, setBurst] = useState<BurstState | null>(null)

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
    const unsubscribeRep = session.on('rep', (rep: RepEvent) => {
      burstId.current += 1
      setBurst({
        id: burstId.current,
        score: rep.score,
        streak: rep.streak,
        hand: rep.hand,
        rotate: (Math.random() - 0.5) * 14,
        drift: (Math.random() - 0.5) * 90,
      })
    })
    return () => {
      unsubscribeHud()
      unsubscribeRep()
    }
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
            <span className="hud-label">HUSS COUNT</span>
            <span key={hud.score} className="score-board__value">
              {scoreLabel}
            </span>
            <span className="score-board__tag">TOTAL</span>
            {burst && (
              <span key={`float-${burst.id}`} className="score-float" aria-hidden="true">
                +1
              </span>
            )}
          </div>

          <div className={`streak-box${hud.streak > 0 ? ' is-hot' : ''}`}>
            <span className="hud-label">
              <Flame size={13} /> STREAK
            </span>
            <span className="streak-box__value">
              <span>x</span>
              {hud.streak || 0}
            </span>
            <span className="streak-box__best">BEST {hud.bestStreak}</span>
          </div>

          <div className="gameplay__actions">
            <SoundToggle muted={muted} onToggle={onToggleSound} compact />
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
        <div className="gameplay__stage">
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
            <span
              className={`hand-chip${hud.handCount > 0 ? ' is-on' : ' is-off'}`}
            >
              <Hand size={14} />
              {hud.handCount > 0
                ? `${hud.handCount} HAND${hud.handCount > 1 ? 'S' : ''} LOCKED`
                : 'SHOW YOUR HANDS'}
            </span>
          </div>

          {burst && (
            <div
              key={burst.id}
              className="huss-burst"
              style={
                {
                  '--burst-rot': `${burst.rotate}deg`,
                  '--burst-drift': `${burst.drift}px`,
                } as CSSProperties
              }
              aria-hidden="true"
            >
              <span className="huss-burst__word">HUSS!</span>
              <span className="huss-burst__meta">
                {burst.hand.toUpperCase()} HAND · +1
              </span>
              <span className="huss-burst__ring" />
              <span className="huss-burst__ring huss-burst__ring--two" />
            </div>
          )}

          {hud.streak >= 5 && (
            <div key={`combo-${hud.streak}`} className="combo-callout">
              <Flame size={16} /> {comboLabel(hud.streak)}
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
              <strong>NOW ALTERNATE UP + DOWN</strong>
              <span>Big vertical moves. Complete the cycle.</span>
              <span className="start-prompt__line" />
            </div>
          )}

          <div className="gameplay__stage-bottom">
            <span className="stage-hint">
              <Zap size={14} /> UP · DOWN · HUSS
            </span>
            <span className="stage-privacy">
              <ShieldCheck size={13} /> NO RECORDING
            </span>
          </div>
        </div>
      </main>

      <footer className="gameplay__controls">
        <div className="gameplay__streak-readout">
          <span className={`streak-flame${hud.streak > 0 ? ' is-on' : ''}`}>
            <Flame size={18} />
          </span>
          <span>
            <b>{hud.streak > 0 ? `x${hud.streak}` : 'NO STREAK'}</b>
            <small>{hud.streak > 0 ? 'KEEP IT ROLLING' : 'MAKE IT WEIRD'}</small>
          </span>
        </div>

        <span className="gameplay__microcopy">
          {urgent ? 'FINAL SECONDS. ABSOLUTE HUSS.' : 'PALMS IN · HANDS ALTERNATING · NO MERCY'}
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
              Timer stopped. Hands off the clock. The 6-7 will resume when
              you&apos;re ready.
            </p>

            <div className="pause-stats">
              <div>
                <span>HUSS</span>
                <b>{hud.score}</b>
              </div>
              <div>
                <span>TIME LEFT</span>
                <b>{seconds}s</b>
              </div>
              <div>
                <span>BEST STREAK</span>
                <b>x{hud.bestStreak}</b>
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
              <SoundToggle muted={muted} onToggle={onToggleSound} />
              <span>ESC TO {paused ? 'RESUME' : 'PAUSE'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function comboLabel(streak: number): string {
  if (streak >= 30) return 'HUSS OVERLOAD'
  if (streak >= 20) return 'UNCLEAN HUSS'
  if (streak >= 10) return 'CERTIFIED MENACE'
  return 'HUSS COMBO'
}
