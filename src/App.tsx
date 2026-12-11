import { useEffect, useRef, useState } from 'react'
import { CameraSetupScreen } from './components/CameraSetupScreen'
import { CountdownScreen } from './components/CountdownScreen'
import { GameplayScreen } from './components/GameplayScreen'
import { LandingScreen } from './components/LandingScreen'
import { ResultsScreen } from './components/ResultsScreen'
import { GameSession } from './game/GameSession'
import { SoundManager } from './game/SoundManager'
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

  useEffect(() => {
    const unsubscribePhase = session.on('phase', setPhase)
    const unsubscribeStream = session.on('stream', setStream)
    const unsubscribeError = session.on('error', (nextFailure) => {
      setFailure(nextFailure)
    })
    const unsubscribeRep = session.on('rep', (rep) => {
      sound.playHuss(rep.streak)
      if (rep.streak > 0 && rep.streak % 10 === 0) {
        sound.playMilestone()
      }
    })
    const unsubscribeFinish = session.on('finish', (nextResults) => {
      setResults(nextResults)
      setScreen('results')
    })

    return () => {
      unsubscribePhase()
      unsubscribeStream()
      unsubscribeError()
      unsubscribeRep()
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
    const nextMuted = sound.toggleMuted()
    setMuted(nextMuted)
    if (!nextMuted) {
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
          onToggleSound={handleToggleSound}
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
          onToggleSound={handleToggleSound}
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
          onToggleSound={handleToggleSound}
          onDone={handleCountdownDone}
        />
      )}

      {screen === 'playing' && (
        <GameplayScreen
          session={session}
          stream={stream}
          phase={phase}
          muted={muted}
          onToggleSound={handleToggleSound}
          onRestart={handleGameplayRestart}
          onQuit={resetToHome}
        />
      )}

      {screen === 'results' && results && (
        <ResultsScreen
          results={results}
          muted={muted}
          onToggleSound={handleToggleSound}
          onPlayAgain={handlePlayAgain}
          onHome={resetToHome}
        />
      )}
    </div>
  )
}
