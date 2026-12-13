import { CameraError, CameraManager } from './CameraManager'
import { drawGameplayFrame } from './drawGameplay'
import { drawHandOverlay } from './drawHands'
import { GameEngine, type SpawnOptions } from './GameEngine'
import { GameTimer } from './GameTimer'
import { HandTrackingService } from './HandTrackingService'
import { projectToStage } from './projection'
import { CHALLENGE_DURATION_MS } from './results'
import type {
  GameResults,
  HandLabel,
  HudState,
  SessionEvents,
  SessionFailure,
  SessionPhase,
  SliceEvent,
  SliceTuning,
  TrackedHand,
  TrackingState,
  Viewport,
} from './types'

type ListenerMap = {
  [K in keyof SessionEvents]: Set<(payload: SessionEvents[K]) => void>
}

/**
 * Detection is limited to roughly one pass per display frame, not one per
 * camera frame. The video-frame guard inside the tracker prevents duplicate
 * work, so this only removes the old artificial 33ms delay.
 */
const DETECT_INTERVAL_MS = 16
/** Hold the HUD "hands locked" state briefly so one missed frame cannot flash. */
const HUD_HAND_GRACE_MS = 280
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
  private lastVisibleHands: TrackedHand[] = []
  private lastVisibleHandsAt = 0
  private lastHandSignature = ''
  private lastHudSignature = ''
  private lastHudAt = 0
  private listeners: Partial<ListenerMap> = {}
  private paused = false
  private loopErrors = 0
  private lastLoopErrorMessage = ''

  constructor() {
    this.camera.onEnded = () => this.handleCameraEnded()
    this.installDebugBridge()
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

  getTuning(): SliceTuning {
    return this.engine.getTuning()
  }

  setTuning(tuning: Partial<SliceTuning>): void {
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
    this.engine.start(now, this.durationMs)
    this.paused = false
    this.phase = 'playing'
    this.emit('phase', 'playing')
    this.publishHud(this.durationMs, true)

    this.timer.start(durationMs, {
      onTick: (remainingMs) => {
        const tickNow = performance.now()
        const comboExpired = this.engine.tick(tickNow)
        this.publishHud(remainingMs, true)
        if (comboExpired) {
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
    this.engine.pause(performance.now())
    this.emit('phase', 'paused')
    this.publishHud(this.timer.getRemainingMs(), true)
  }

  resume(): void {
    if (this.phase !== 'paused') return
    this.phase = 'playing'
    this.paused = false
    this.engine.resume(performance.now())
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
    this.lastVisibleHands = []
    this.lastVisibleHandsAt = 0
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

      if (this.phase === 'finished' || this.phase === 'error' || this.phase === 'idle') {
        return
      }
      if (!this.tracker || !this.video) return

      if (!this.paused && now - this.lastDetectAt >= DETECT_INTERVAL_MS) {
        this.lastDetectAt = now

        try {
          const frame = this.tracker.detect(this.video, now)
          if (frame) {
            this.currentHands = frame.hands
            const visibleHands = this.resolveVisibleHands(frame.hands, now)
            const viewport = this.getViewport()

            const signature = visibleHands
              .map((hand) => hand.label)
              .sort()
              .join('|')
            const handsChanged = signature !== this.lastHandSignature
            this.lastHandSignature = signature

            if (this.phase === 'playing') {
              const slices = this.engine.update(frame.hands, frame.timestamp, viewport)
              for (const slice of slices) {
                this.emit('slice', slice)
              }
              for (const event of this.engine.drainEvents()) {
                this.emit('event', event)
              }
            }

            this.emitTracking(frame.hands, visibleHands, viewport)

            if (handsChanged) {
              this.publishHud(
                this.timer.isRunning() ? this.timer.getRemainingMs() : this.durationMs,
                true,
              )
            } else if (this.phase === 'ready' && now - this.lastHudAt > 650) {
              this.publishHud(this.durationMs, false)
            }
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

      if (!this.paused) {
        this.renderFrame(now)
      }
    }

    this.rafId = requestAnimationFrame(loop)
  }

  private renderFrame(now: number): void {
    const overlay = this.overlay
    const video = this.video
    if (!overlay || !video) return

    if (this.phase === 'playing') {
      drawGameplayFrame(
        overlay,
        this.engine.getRenderState(now),
        this.currentHands,
        video.videoWidth,
        video.videoHeight,
      )
      return
    }

    drawHandOverlay(
      overlay,
      this.currentHands,
      video.videoWidth,
      video.videoHeight,
    )
  }

  /**
   * Browser tests can add `?slice-test=1` to place objects under the real
   * tracked fingertip. Slicing, scoring and audio still run through the normal
   * MediaPipe → detector → engine path.
   */
  private installDebugBridge(): void {
    if (typeof window === 'undefined') return
    if (!new URLSearchParams(window.location.search).has('slice-test')) return

    const bridge = {
      spawn: (
        x: number,
        y: number,
        options: Omit<SpawnOptions, 'x' | 'y'> = {},
      ) => {
        if (this.phase !== 'playing') return false
        this.engine.spawnObject({
          x,
          y,
          radius: 0.07,
          bornAt: performance.now(),
          ...options,
        })
        return true
      },
      tips: () => this.engine.getRenderState(performance.now()).tips,
      snapshot: () => this.engine.getSnapshot(performance.now()),
      tuning: () => this.engine.getTuning(),
      phase: () => this.phase,
    }

    ;(
      window as Window & { __hussDebug?: typeof bridge }
    ).__hussDebug = bridge
  }

  private getViewport(): Viewport | null {
    const overlay = this.overlay
    const video = this.video
    if (!overlay || !video) return null
    const stageWidth = overlay.clientWidth
    const stageHeight = overlay.clientHeight
    if (
      stageWidth <= 0 ||
      stageHeight <= 0 ||
      video.videoWidth <= 0 ||
      video.videoHeight <= 0
    ) {
      return null
    }
    return {
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
      stageWidth,
      stageHeight,
    }
  }

  /**
   * MediaPipe sometimes drops a hand for a single frame. Hold the last known
   * hand set for a short grace period so the HUD and status chip do not strobe.
   */
  private resolveVisibleHands(hands: TrackedHand[], now: number): TrackedHand[] {
    if (hands.length > 0) {
      this.lastVisibleHands = hands
      this.lastVisibleHandsAt = now
      return hands
    }
    if (
      this.lastVisibleHandsAt > 0 &&
      now - this.lastVisibleHandsAt <= HUD_HAND_GRACE_MS
    ) {
      return this.lastVisibleHands
    }
    return []
  }

  private emitTracking(
    hands: TrackedHand[],
    visibleHands: TrackedHand[],
    viewport: Viewport | null,
  ): void {
    // Prefer the debounced hand set so calibration and status chips stay steady
    // through a single dropped MediaPipe frame.
    const source = visibleHands.length > 0 ? visibleHands : hands
    const tips = source.flatMap((hand) => {
      const tip = hand.landmarks[8]
      if (!tip) return []
      const point = projectToStage(viewport, tip.x, tip.y)
      return [
        {
          label: hand.label,
          x: point.x,
          y: point.y,
          confidence: hand.confidence,
          visible: true,
        },
      ]
    })

    const state: TrackingState = {
      active: visibleHands.length > 0,
      handCount: visibleHands.length,
      hands: visibleHands.map((hand) => hand.label).sort(),
      tips,
    }
    this.emit('tracking', state)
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
    const results: GameResults = this.engine.getResults(now)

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
    this.lastVisibleHands = []
    this.lastVisibleHandsAt = 0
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
    const hands =
      this.currentHands.length > 0
        ? this.currentHands
        : this.lastVisibleHandsAt > 0 &&
            now - this.lastVisibleHandsAt <= HUD_HAND_GRACE_MS
          ? this.lastVisibleHands
          : []
    const handLabels = hands.map((hand) => hand.label).sort() as HandLabel[]
    const hud: HudState = {
      remainingMs: Math.max(0, remainingMs),
      durationMs: this.durationMs,
      score: snapshot.score,
      combo: snapshot.combo,
      bestCombo: snapshot.bestCombo,
      multiplier: snapshot.multiplier,
      bonusCount: snapshot.bonusCount,
      doublePoints: snapshot.doublePoints,
      slowMotion: snapshot.slowMotion,
      handCount: handLabels.length,
      handLabels,
    }

    const signature = `${hud.handCount}|${hud.score}|${hud.combo}|${hud.multiplier}|${hud.bonusCount}|${hud.doublePoints}|${hud.slowMotion}|${Math.ceil(hud.remainingMs / 100)}`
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

export type { SliceEvent }
