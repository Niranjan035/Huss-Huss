import type { RankInfo } from './ranks'

export type ScreenName = 'landing' | 'setup' | 'countdown' | 'playing' | 'results'

export type HandLabel = 'Left' | 'Right'

export interface NormalizedPoint {
  x: number
  y: number
  z?: number
}

export interface TrackedHand {
  label: HandLabel
  confidence: number
  landmarks: NormalizedPoint[]
  palmX: number
  palmY: number
  palmSize: number
}

export interface HandFrame {
  hands: TrackedHand[]
  timestamp: number
}

export interface HandObservation {
  label: HandLabel
  confidence: number
  palmX: number
  palmY: number
  palmSize: number
}

export interface GestureTuning {
  /** Vertical travel required to confirm a stroke, as a fraction of frame height. */
  minAmplitude: number
  /** How far the hand must retrace from an extreme before the stroke is confirmed. */
  reversalRatio: number
  /** Minimum time between counted cycles for one hand. Hard anti-duplicate gate. */
  minCycleMs: number
  /** Minimum duration of a meaningful stroke. */
  minStrokeMs: number
  /** Low-pass time constant used to smooth the palm position. */
  smoothingMs: number
  /** How long a missing hand keeps its tracking state. */
  missingGraceMs: number
  /** If enabled, consecutive reps must alternate between left and right hands. */
  requireAlternation: boolean
  /** Alternation gate resets after this much silence. */
  alternationWindowMs: number
}

export interface DetectionEvent {
  hand: HandLabel
  timestamp: number
  cycleMs: number
  amplitude: number
  velocity: number
}

export interface RepEvent extends DetectionEvent {
  score: number
  streak: number
  bestStreak: number
}

export interface HudState {
  remainingMs: number
  durationMs: number
  score: number
  streak: number
  bestStreak: number
  handCount: number
  handLabels: HandLabel[]
}

export interface GameResults {
  score: number
  bestStreak: number
  durationMs: number
  repsPerSecond: number
  repsByHand: Record<HandLabel, number>
  rank: RankInfo
  nextRank: RankInfo | null
  toNextRank: number
  completedAt: number
}

export type SessionPhase =
  | 'idle'
  | 'requesting-camera'
  | 'loading-tracking'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'finished'
  | 'error'

export interface SessionFailure {
  code:
    | 'permission-denied'
    | 'no-camera'
    | 'camera-busy'
    | 'insecure-context'
    | 'unsupported'
    | 'camera-failed'
    | 'tracking-failed'
    | 'unknown'
  title: string
  message: string
  detail?: string
}

export interface SessionEvents {
  phase: SessionPhase
  stream: MediaStream | null
  hud: HudState
  rep: RepEvent
  finish: GameResults
  error: SessionFailure
}
