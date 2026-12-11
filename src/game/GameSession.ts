import { CameraError, CameraManager } from './CameraManager'
import { GameEngine } from './GameEngine'
import { GameTimer } from './GameTimer'
import { HandTrackingService } from './HandTrackingService'
import { drawHandOverlay } from './drawHands'
import { buildResults } from './results'
import { CHALLENGE_DURATION_MS } from './results'
import type {
  GameResults,
  GestureTuning,
  HandLabel,
  HudState,
  RepEvent,
  SessionEvents,
  SessionFailure,
  SessionPhase,
  TrackedHand,
} from './types'

type ListenerMap = {
  [K in keyof SessionEvents]: Set<(payload: SessionEvents[K]) => void>
}

const DETECT_INTERVAL_MS = 33
const DEFAULT_DURATION_MS = CHALLENGE_DURATION_MS

export class GameSession {
  private camera = new CameraManager()
  private tracker: HandTrackingService | null = null
  private engine = new GameEngine()
  private timer = new GameTimer()
  private video: HTMLVideoElement | null = null
  private overlay: HTMLCanvasElement | null = null
  private rafId: number | null = null
  private phase: SessionPhase = 'idle'
  private durationMs = DEFAULT_DURATION_MS
  private initPromise: Promise<void> | null = null
  private generation = 0
  private lastDetectAt = 0
  private currentHands: TrackedHand[] = []
  private lastHandSignature = ''
  private lastHudSignature = ''
  private lastHudAt = 0
  private listeners: Partial<ListenerMap> = {}
  private paused = false
  private loopErrors = 0
  private lastLoopErrorMessage = ''

  constructor() {
    this.camera.onEnded = () => this.handleCameraEnded()
  }

  on<K extends keyof SessionEvents>(
    event: K,
    listener: (payload: SessionEvents[K]) => void,
  ): () => void {
    let set = this.listeners[event] as Set<(payload: SessionEvents[K]) => void> | undefined
    if (!set) {
      set = new Set()
      this.listeners[event] = set as never
    }
    set.add(listener)
    return () => {
      set?.delete(listener)
    }
  }

  getPhase(): SessionPhase {
    return this.phase
  }

  getTuning(): GestureTuning {
    return this.engine.getTuning()
  }

  setTuning(tuning: Partial<GestureTuning>): void {
    this.engine.setTuning(tuning)
  }

  setDuration(durationMs: number): void {
    this.durationMs = Math.max(5_000, durationMs)
  }

  setOverlay(canvas: HTMLCanvasElement | null): void {
    this.overlay = canvas
    if (canvas && this.video && this.currentHands.length > 0) {
      drawHandOverlay(
        canvas,
        this.currentHands,
        this.video.videoWidth,
        this.video.videoHeight,
      )
    }
  }

  async initialize(video: HTMLVideoElement): Promise<void> {
    this.video = video

    if (this.phase === 'ready' || this.phase === 'playing' || this.phase === 'paused') {
      return
    }
    if (this.initPromise) return this.initPromise

    const token = ++this.generation
    this.paused = false
    this.setPhase('requesting-camera')

    this.initPromise = this.runInitialization(video, token).finally(() => {
      if (token === this.generation) {
        this.initPromise = null
      }
    })

    return this.initPromise
  }

  startChallenge(durationMs = this.durationMs): void {
    if (!this.tracker || !this.camera.isActive()) return
    if (this.phase !== 'ready' && this.phase !== 'paused') return

    this.durationMs = durationMs
    const now = performance.now()
    this.engine.start(now)
    this.paused = false
    this.phase = 'playing'
    this.emit('phase', 'playing')
    this.publishHud(this.durationMs, true)

    this.timer.start(durationMs, {
      onTick: (remainingMs) => {
        const tickNow = performance.now()
        const streakExpired = this.engine.tick(tickNow)
        this.publishHud(remainingMs, true)
        if (streakExpired) {
          this.lastHudAt = tickNow
        }
      },
      onComplete: () => {
        this.completeRound()
      },
    })
  }

  pause(): void {
    if (this.phase !== 'playing') return
    this.phase = 'paused'
    this.paused = true
    this.timer.pause()
    this.emit('phase', 'paused')
    this.publishHud(this.timer.getRemainingMs(), true)
  }

  resume(): void {
    if (this.phase !== 'paused') return
    this.phase = 'playing'
    this.paused = false
    this.engine.tick(performance.now())
    this.timer.resume()
    this.emit('phase', 'playing')
    this.publishHud(this.timer.getRemainingMs(), true)
  }

  /** Stops the round but keeps the camera ready for a fresh countdown. */
  abortRound(): void {
    this.timer.stop()
    this.engine.stop()
    this.paused = false
    this.phase = this.tracker ? 'ready' : 'idle'
    this.emit('phase', this.phase)
    this.publishHud(this.durationMs, true)
  }

  /** Stops the round early and produces a result — used if the camera vanishes. */
  finishEarly(): void {
    if (this.phase === 'playing' || this.phase === 'paused') {
      this.completeRound()
    }
  }

  release(): void {
    this.generation += 1
    this.initPromise = null
    this.timer.stop()
    this.engine.stop()
    this.stopLoop()
    this.tracker?.close()
    this.tracker = null
    this.camera.stop()
    this.video = null
    this.overlay = null
    this.currentHands = []
    this.lastHandSignature = ''
    this.paused = false
    this.phase = 'idle'
    this.emit('stream', null)
    this.emit('phase', 'idle')
  }

  dispose(): void {
    this.release()
    this.listeners = {}
  }

  private async runInitialization(video: HTMLVideoElement, token: number): Promise<void> {
    try {
      const stream = await this.camera.start(video)
      if (token !== this.generation) {
        this.camera.stop()
        return
      }

      this.emit('stream', stream)
      this.setPhase('loading-tracking')

      let tracker: HandTrackingService
      try {
        tracker = await HandTrackingService.create()
      } catch (error) {
        throw new TrackingInitError(error)
      }

      if (token !== this.generation) {
        tracker.close()
        this.camera.stop()
        return
      }

      this.tracker = tracker
      this.setPhase('ready')
      this.publishHud(this.durationMs, true)
      this.startLoop()
    } catch (error) {
      if (token !== this.generation) return

      this.camera.stop()
      this.tracker?.close()
      this.tracker = null
      this.currentHands = []
      this.emit('stream', null)
      const failure = toSessionFailure(error)
      this.setPhase('error')
      this.emit('error', failure)
    }
  }

  private startLoop(): void {
    if (this.rafId !== null) return

    const loop = () => {
      this.rafId = requestAnimationFrame(loop)
      const now = performance.now()

      if (this.paused) return
      if (this.phase === 'finished' || this.phase === 'error') return
      if (!this.tracker || !this.video) return
      if (now - this.lastDetectAt < DETECT_INTERVAL_MS) return

      this.lastDetectAt = now

      try {
        const frame = this.tracker.detect(this.video, now)
        if (!frame) return

        this.currentHands = frame.hands
        if (this.overlay) {
          drawHandOverlay(
            this.overlay,
            frame.hands,
            this.video.videoWidth,
            this.video.videoHeight,
          )
        }

        const signature = frame.hands
          .map((hand) => hand.label)
          .sort()
          .join('|')
        const handsChanged = signature !== this.lastHandSignature
        this.lastHandSignature = signature

        if (this.phase === 'playing') {
          const reps = this.engine.update(frame.hands, now)
          for (const rep of reps) {
            this.emit('rep', rep)
          }
        }

        if (handsChanged) {
          this.publishHud(this.timer.isRunning() ? this.timer.getRemainingMs() : this.durationMs, true)
        } else if (this.phase === 'ready' && now - this.lastHudAt > 650) {
          this.publishHud(this.durationMs, false)
        }

        this.loopErrors = 0
      } catch (error) {
        this.loopErrors += 1
        const message = error instanceof Error ? error.message : String(error)
        if (this.loopErrors === 1 || message !== this.lastLoopErrorMessage) {
          console.error('Hand tracking frame failed', error)
          this.lastLoopErrorMessage = message
        }
      }
    }

    this.rafId = requestAnimationFrame(loop)
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  private completeRound(): void {
    if (this.phase === 'finished') return

    const now = performance.now()
    const snapshot = this.engine.getSnapshot(now)
    const results: GameResults = buildResults(
      snapshot.score,
      snapshot.bestStreak,
      this.durationMs,
      snapshot.repsByHand,
    )

    this.phase = 'finished'
    this.paused = true
    this.timer.stop()
    this.engine.stop()
    this.emit('phase', 'finished')
    this.publishHud(0, true)
    this.releaseMedia()
    this.emit('finish', results)
  }

  private releaseMedia(): void {
    this.stopLoop()
    this.tracker?.close()
    this.tracker = null
    this.camera.stop()
    this.overlay = null
    this.currentHands = []
    this.lastHandSignature = ''
    this.emit('stream', null)
  }

  private handleCameraEnded(): void {
    if (this.phase === 'playing' || this.phase === 'paused') {
      this.completeRound()
      return
    }
    if (
      this.phase === 'requesting-camera' ||
      this.phase === 'loading-tracking' ||
      this.phase === 'ready'
    ) {
      this.release()
      this.emit('error', {
        code: 'camera-failed',
        title: 'The camera left the chat',
        message:
          'The camera feed stopped. Check the connection or permission, then try again.',
      })
    }
  }

  private publishHud(remainingMs: number, force: boolean): void {
    const now = performance.now()
    const snapshot = this.engine.getSnapshot(now)
    const handLabels = this.currentHands
      .map((hand) => hand.label)
      .sort() as HandLabel[]
    const hud: HudState = {
      remainingMs: Math.max(0, remainingMs),
      durationMs: this.durationMs,
      score: snapshot.score,
      streak: snapshot.streak,
      bestStreak: snapshot.bestStreak,
      handCount: handLabels.length,
      handLabels,
    }

    const signature = `${hud.handCount}|${hud.score}|${hud.streak}|${Math.ceil(hud.remainingMs / 100)}`
    if (!force && signature === this.lastHudSignature) return

    this.lastHudSignature = signature
    this.lastHudAt = now
    this.emit('hud', hud)
  }

  private setPhase(phase: SessionPhase): void {
    if (this.phase === phase) return
    this.phase = phase
    this.emit('phase', phase)
  }

  private emit<K extends keyof SessionEvents>(event: K, payload: SessionEvents[K]): void {
    const set = this.listeners[event] as Set<(payload: SessionEvents[K]) => void> | undefined
    if (!set) return
    for (const listener of set) {
      listener(payload)
    }
  }
}

class TrackingInitError extends Error {
  cause: unknown

  constructor(cause: unknown) {
    super('Hand tracking initialization failed')
    this.name = 'TrackingInitError'
    this.cause = cause
  }
}

function toSessionFailure(error: unknown): SessionFailure {
  if (error instanceof TrackingInitError) {
    return {
      code: 'tracking-failed',
      title: 'The hand engine refused to wake up',
      message:
        'Hand tracking could not start. Check your connection, reload the page, and try again.',
      detail: error.cause instanceof Error ? error.cause.message : undefined,
    }
  }

  if (error instanceof CameraError) {
    return {
      code: error.code,
      title: cameraFailureTitle(error.code),
      message: error.message,
    }
  }

  return {
    code: 'unknown',
    title: 'A wild glitch appeared',
    message:
      'Something broke while setting up the challenge. Reload the page and give it another shot.',
    detail: error instanceof Error ? error.message : undefined,
  }
}

function cameraFailureTitle(code: CameraError['code']): string {
  switch (code) {
    case 'permission-denied':
      return 'The camera is being shy'
    case 'no-camera':
      return 'No camera, no HUSS'
    case 'camera-busy':
      return 'The camera is booked'
    case 'insecure-context':
      return 'This page needs a secure connection'
    case 'unsupported':
      return 'This browser is not camera-ready'
    default:
      return 'The camera did a 6-7 and vanished'
  }
}

export type { RepEvent }
