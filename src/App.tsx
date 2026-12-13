import { useEffect, useRef, useState } from 'react'
import { CameraSetupScreen } from './components/CameraSetupScreen'
import { CountdownScreen } from './components/CountdownScreen'
import { GameplayScreen } from './components/GameplayScreen'
import { LandingScreen } from './components/LandingScreen'
import { ResultsScreen } from './components/ResultsScreen'
import { GameSession } from './game/GameSession'
import { connectSliceAudio } from './game/sliceAudio'
import { DEFAULT_VOLUME, SoundManager } from './game/SoundManager'
import type {
  GameResults,
  ScreenName,
  SessionFailure,
  SessionPhase,
} from './game/types'

export default function App() {
  const [session] = useState(() => new GameSession())
  const [sound] = useState(() => new SoundManager())
  const hostVideoRef = useRef<HTMLVideoElement>(null)

  const [screen, setScreen] = useState<ScreenName>('landing')
  const [phase, setPhase] = useState<SessionPhase>('idle')
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [failure, setFailure] = useState<SessionFailure | null>(null)
  const [results, setResults] = useState<GameResults | null>(null)
  const [muted, setMuted] = useState(() => sound.isMuted())
  const [volume, setVolumeState] = useState(() => sound.getVolume())

  useEffect(() => {
    // Decode the authentic clip in the background so even the very first slice
    // has the real recording ready. Playback still waits for a real gesture.
    sound.prepare()

    // Unlock audio on the first real gesture so mobile browsers allow the
    // recording to play later, as soon as objects start getting sliced.
    const unlock = () => {
      void sound.unlock().catch(() => undefined)
    }
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => window.removeEventListener('pointerdown', unlock)
  }, [sound])

  useEffect(() => {
    const unsubscribePhase = session.on('phase', setPhase)
    const unsubscribeStream = session.on('stream', setStream)
    const unsubscribeError = session.on('error', (nextFailure) => {
      setFailure(nextFailure)
    })
    const unsubscribeSlice = connectSliceAudio(session, sound)
    const unsubscribeFinish = session.on('finish', (nextResults) => {
      setResults(nextResults)
      setScreen('results')
    })

    return () => {
      unsubscribePhase()
      unsubscribeStream()
      unsubscribeError()
      unsubscribeSlice()
      unsubscribeFinish()
      session.dispose()
      sound.destroy()
    }
  }, [session, sound])

  useEffect(() => {
    // If the camera dies during the countdown, get the player back to a
    // recoverable setup screen instead of dropping them into a dead round.
    if (failure && screen === 'countdown') {
      setScreen('setup')
    }
  }, [failure, screen])

  function handleToggleSound() {
    const silent = sound.isMuted() || sound.getVolume() <= 0

    if (silent) {
      if (sound.getVolume() <= 0) sound.setVolume(DEFAULT_VOLUME)
      sound.setMuted(false)
      setVolumeState(sound.getVolume())
      setMuted(false)
      void sound.unlock().catch(() => undefined)
      return
    }

    sound.setMuted(true)
    setMuted(true)
  }

  function handleVolumeChange(nextVolume: number) {
    sound.setVolume(nextVolume)
    setVolumeState(sound.getVolume())

    if (nextVolume > 0 && sound.isMuted()) {
      sound.setMuted(false)
      setMuted(false)
    }

    if (nextVolume > 0) {
      void sound.unlock().catch(() => undefined)
    }
  }

  function resetToHome() {
    session.release()
    setFailure(null)
    setResults(null)
    setScreen('landing')
  }

  function handleBeginChallenge() {
    void sound.unlock().catch(() => undefined)
    sound.playUiClick()
    session.release()
    setFailure(null)
    setResults(null)
    setScreen('setup')
  }

  function handleSetupBack() {
    sound.playUiClick()
    session.release()
    setFailure(null)
    setScreen('landing')
  }

  function handleSetupRetry() {
    setFailure(null)
    session.release()
  }

  function handleStartRound() {
    void sound.unlock().catch(() => undefined)
    sound.playUiClick()
    setScreen('countdown')
  }

  function handleCountdownDone() {
    session.startChallenge()
    setScreen('playing')
  }

  function handleGameplayRestart() {
    sound.playUiClick()
    session.abortRound()
    setScreen('countdown')
  }

  function handlePlayAgain() {
    sound.playUiClick()
    session.release()
    setFailure(null)
    setResults(null)
    setScreen('setup')
  }

  return (
    <div className={`app app--${screen}`}>
      <video
        ref={hostVideoRef}
        className="camera-host"
        muted
        playsInline
        autoPlay
        aria-hidden="true"
      />

      {screen === 'landing' && (
        <LandingScreen
          muted={muted}
          volume={volume}
          onToggleSound={handleToggleSound}
          onVolumeChange={handleVolumeChange}
          onStart={handleBeginChallenge}
        />
      )}

      {screen === 'setup' && (
        <CameraSetupScreen
          session={session}
          hostVideoRef={hostVideoRef}
          phase={phase}
          stream={stream}
          failure={failure}
          muted={muted}
          volume={volume}
          onToggleSound={handleToggleSound}
          onVolumeChange={handleVolumeChange}
          onBack={handleSetupBack}
          onRetry={handleSetupRetry}
          onStart={handleStartRound}
        />
      )}

      {screen === 'countdown' && (
        <CountdownScreen
          stream={stream}
          sound={sound}
          muted={muted}
          volume={volume}
          onToggleSound={handleToggleSound}
          onVolumeChange={handleVolumeChange}
          onDone={handleCountdownDone}
        />
      )}

      {screen === 'playing' && (
        <GameplayScreen
          session={session}
          stream={stream}
          phase={phase}
          muted={muted}
          volume={volume}
          onToggleSound={handleToggleSound}
          onVolumeChange={handleVolumeChange}
          onRestart={handleGameplayRestart}
          onQuit={resetToHome}
        />
      )}

      {screen === 'results' && results && (
        <ResultsScreen
          results={results}
          muted={muted}
          volume={volume}
          onToggleSound={handleToggleSound}
          onVolumeChange={handleVolumeChange}
          onPlayAgain={handlePlayAgain}
          onHome={resetToHome}
        />
      )}
    </div>
  )
}
