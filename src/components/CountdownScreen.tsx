import { useEffect, useRef, useState } from 'react'
import { Hand, ShieldCheck } from 'lucide-react'
import type { SoundManager } from '../game/SoundManager'
import { SoundToggle } from './SoundToggle'
import { Brand } from './Brand'

interface CountdownScreenProps {
  stream: MediaStream | null
  sound: SoundManager
  muted: boolean
  volume: number
  onToggleSound: () => void
  onVolumeChange: (volume: number) => void
  onDone: () => void
}

const STEPS = ['3', '2', '1'] as const
const TIMINGS = [0, 820, 1640, 2480, 3560]

export function CountdownScreen({
  stream,
  sound,
  muted,
  volume,
  onToggleSound,
  onVolumeChange,
  onDone,
}: CountdownScreenProps) {
  const [step, setStep] = useState(0)
  const videoRef = useRef<HTMLVideoElement>(null)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    void sound.unlock().catch(() => undefined)
    sound.playCountdownStep(0)

    const timers = [
      window.setTimeout(() => {
        setStep(1)
        sound.playCountdownStep(1)
      }, TIMINGS[1]),
      window.setTimeout(() => {
        setStep(2)
        sound.playCountdownStep(2)
      }, TIMINGS[2]),
      window.setTimeout(() => {
        setStep(3)
        sound.playCountdownStep(3)
      }, TIMINGS[3]),
      window.setTimeout(() => {
        doneRef.current()
      }, TIMINGS[4]),
    ]

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer))
    }
  }, [sound])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !stream) return
    video.srcObject = stream
    void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [stream])

  const isFinal = step === 3
  const label = isFinal ? 'HUSS!' : STEPS[step]

  return (
    <div className={`screen countdown${isFinal ? ' is-final' : ''}`}>
      {stream && (
        <video
          ref={videoRef}
          className="countdown__video"
          muted
          playsInline
          autoPlay
        />
      )}
      <div className="countdown__scrim" />
      <div className="countdown__grid" aria-hidden="true" />

      <header className="countdown__nav">
        <Brand small />
        <SoundToggle
          muted={muted}
          volume={volume}
          onToggle={onToggleSound}
          onVolumeChange={onVolumeChange}
          compact
        />
      </header>

      <main className="countdown__main">
        <div className="countdown__eyebrow">
          <span className="live-chip">
            <span className="live-chip__dot" />
            CAMERA LIVE
          </span>
          <span>GET IN POSITION</span>
        </div>

        <div className="countdown__stage">
          <span className="countdown__ring" aria-hidden="true" />
          <span key={step} className="countdown__number" aria-live="assertive">
            {label}
          </span>
          {isFinal && (
            <>
              <span className="countdown__burst countdown__burst--one" />
              <span className="countdown__burst countdown__burst--two" />
              <span className="countdown__burst countdown__burst--three" />
            </>
          )}
        </div>

        <div className="countdown__dots" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className={index <= step ? 'is-on' : ''} />
          ))}
        </div>

        <p className="countdown__copy">
          {isFinal ? (
            <>
              ALTERNATE THOSE HANDS. <strong>GO.</strong>
            </>
          ) : (
            <>
              <Hand size={17} /> PALMS IN. COMMIT TO THE BIT.
            </>
          )}
        </p>
      </main>

      <footer className="countdown__footer">
        <span>
          <ShieldCheck size={14} /> STAY IN FRAME · KEEP IT VERTICAL
        </span>
        <span>30 SECONDS ON THE CLOCK</span>
      </footer>
    </div>
  )
}
