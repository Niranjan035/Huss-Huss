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
  /** Normalized index-fingertip position straight from landmark 8. */
  tipX: number
  tipY: number
}

/** Camera video and displayed stage dimensions used to project the fingertip. */
export interface Viewport {
  videoWidth: number
  videoHeight: number
  stageWidth: number
  stageHeight: number
}

export interface SliceTuning {
  /** Minimum fingertip speed, in stage heights per second, to count as a swipe. */
  minSwipeSpeed: number
  /** Blade tip radius, as a fraction of stage height. */
  tipRadius: number
  /** How much recent fingertip path is kept for slice intersection tests. */
  historyMs: number
  /** Low-pass time constant used to calm tracking noise without much lag. */
  smoothingMs: number
  /** How long a missing hand keeps its blade state. */
  missingGraceMs: number
  /** Consecutive slices inside this window keep the combo alive. */
  comboGraceMs: number
}

export interface TrailPoint {
  x: number
  y: number
  t: number
  speed: number
}

export interface BladeSegment {
  x1: number
  y1: number
  x2: number
  y2: number
  t: number
  dt: number
  speed: number
}

export interface BladeFrame {
  hand: HandLabel
  timestamp: number
  x: number
  y: number
  speed: number
  /** Tracking confidence for this hand; low values are not allowed to slice. */
  confidence: number
  segments: BladeSegment[]
  trail: TrailPoint[]
}

/** One tracked index fingertip in stage-normalized coordinates. */
export interface TrackingTip {
  label: HandLabel
  x: number
  y: number
  confidence: number
  visible: boolean
}

/** Lightweight tracking telemetry used for calibration and status chips. */
export interface TrackingState {
  active: boolean
  handCount: number
  hands: HandLabel[]
  tips: TrackingTip[]
}

export type ObjectShape = 'circle' | 'hex' | 'diamond' | 'star' | 'ring'

/**
 * Visual/score flavour of a spawned object. `fruit` is the everyday HUSS;
 * the rest are the rare surprises layered on top of the core loop.
 */
export type ObjectVariant =
  | 'fruit'
  | 'golden'
  | 'rainbow'
  | 'duck'
  | 'chicken'
  | 'sunglasses'
  | 'meme'
  | 'star'

/** One-shot gameplay announcement rendered by the HUD. */
export type GameplayEventType =
  | 'double'
  | 'slow'
  | 'golden-rain'
  | 'frenzy'
  | 'rainbow'

export interface GameplayEvent {
  id: number
  type: GameplayEventType
  title: string
  detail: string
  at: number
  durationMs: number
}

export interface SliceObject {
  id: number
  kind: string
  variant: ObjectVariant
  shape: ObjectShape
  color: string
  accent: string
  /** Initial stage position. */
  x0: number
  y0: number
  vx: number
  vy: number
  gravity: number
  /** Radius as a fraction of stage height. */
  radius: number
  bornAt: number
  rotation: number
  spin: number
  bonus: boolean
  basePoints: number
}

export interface SliceFragment {
  id: number
  shape: ObjectShape
  color: string
  accent: string
  x0: number
  y0: number
  vx: number
  vy: number
  gravity: number
  radius: number
  rotation: number
  spin: number
  bornAt: number
  life: number
  sliceAngle: number
  side: -1 | 1
}

export interface Particle {
  id: number
  x0: number
  y0: number
  vx: number
  vy: number
  gravity: number
  bornAt: number
  life: number
  size: number
  color: string
  spin: number
  rotation: number
}

export interface RenderObject {
  id: number
  kind: string
  variant: ObjectVariant
  shape: ObjectShape
  color: string
  accent: string
  x: number
  y: number
  radius: number
  rotation: number
  bonus: boolean
}

export interface RenderFragment extends SliceFragment {
  x: number
  y: number
  rotation: number
}

export interface RenderParticle extends Particle {
  x: number
  y: number
  rotation: number
  alpha: number
}

export interface RenderTip {
  x: number
  y: number
  speed: number
  visible: boolean
}

export interface RenderState {
  now: number
  elapsedMs: number
  objects: RenderObject[]
  fragments: RenderFragment[]
  particles: RenderParticle[]
  trails: Partial<Record<HandLabel, TrailPoint[]>>
  tips: Partial<Record<HandLabel, RenderTip>>
}

export interface SliceEvent {
  hand: HandLabel
  timestamp: number
  score: number
  combo: number
  bestCombo: number
  multiplier: number
  points: number
  bonus: boolean
  variant: ObjectVariant
  objectKind: string
  color: string
  /** Slice position in stage-normalized coordinates (0..1). */
  x: number
  y: number
  sliceAngle: number
}

export interface HudState {
  remainingMs: number
  durationMs: number
  score: number
  combo: number
  bestCombo: number
  multiplier: number
  bonusCount: number
  doublePoints: boolean
  slowMotion: boolean
  handCount: number
  handLabels: HandLabel[]
}

export interface GameResults {
  score: number
  bestCombo: number
  durationMs: number
  slicesPerSecond: number
  slicesByHand: Record<HandLabel, number>
  bonusCount: number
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
  tracking: TrackingState
  slice: SliceEvent
  event: GameplayEvent
  finish: GameResults
  error: SessionFailure
}
