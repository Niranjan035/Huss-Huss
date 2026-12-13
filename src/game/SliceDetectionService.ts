import { projectToStage } from './projection'
import type {
  BladeFrame,
  BladeSegment,
  HandLabel,
  HandObservation,
  SliceTuning,
  TrailPoint,
  Viewport,
} from './types'

export const DEFAULT_TUNING: SliceTuning = {
  // A calm horizontal wave should count. This is intentionally far below the
  // old "flick only" threshold so natural finger movement can slice.
  minSwipeSpeed: 0.42,
  tipRadius: 0.06,
  historyMs: 130,
  smoothingMs: 16,
  missingGraceMs: 500,
  comboGraceMs: 1300,
}

export const TUNING_PRESETS = {
  chill: {
    label: 'Chill',
    description: 'Wider blade, gentle waves',
    values: {
      ...DEFAULT_TUNING,
      minSwipeSpeed: 0.3,
      tipRadius: 0.082,
      historyMs: 155,
      smoothingMs: 20,
      missingGraceMs: 650,
    },
  },
  standard: {
    label: 'Standard',
    description: 'Natural swipes, steady blade',
    values: { ...DEFAULT_TUNING },
  },
  gremlin: {
    label: 'Gremlin',
    description: 'Tiny blade, quick flicks',
    values: {
      ...DEFAULT_TUNING,
      minSwipeSpeed: 0.82,
      tipRadius: 0.045,
      historyMs: 100,
      smoothingMs: 10,
    },
  },
} satisfies Record<string, { label: string; description: string; values: SliceTuning }>

/** Below this confidence a hand is drawn but cannot score a slice. */
export const MIN_SLICE_CONFIDENCE = 0.3

/** A hand that vanishes for this long is re-acquired instead of interpolated. */
const TRACKING_GAP_RESET_MS = 240
/** A teleport larger than this is tracking noise, not a swipe. */
const TELEPORT_DISTANCE = 0.34
/** Clamp absurd frame gaps so a stalled tab cannot fabricate speed. */
const MAX_FRAME_DT_MS = 100
const MAX_HISTORY_POINTS = 20
/** Ignore microscopic jitter segments entirely. */
const MIN_SEGMENT_DISTANCE = 0.006
/** Never smooth more than this when the finger is moving quickly. */
const MIN_SMOOTHING_MS = 6
/** How far a flipped handedness label may be adopted by an existing track. */
const LABEL_ADOPT_DISTANCE = 0.34

interface BladeState {
  label: HandLabel
  initialized: boolean
  seen: boolean
  x: number
  y: number
  rawX: number
  rawY: number
  confidence: number
  lastTimestamp: number
  lastSeenAt: number
  speed: number
  history: TrailPoint[]
}

export class SliceDetectionService {
  private tuning: SliceTuning
  private states = new Map<HandLabel, BladeState>()
  private lastTimestamp = -1

  constructor(tuning: Partial<SliceTuning> = {}) {
    this.tuning = { ...DEFAULT_TUNING, ...tuning }
  }

  setTuning(tuning: Partial<SliceTuning>): void {
    this.tuning = { ...this.tuning, ...tuning }
    this.reset()
  }

  getTuning(): SliceTuning {
    return { ...this.tuning }
  }

  reset(): void {
    this.states.clear()
    this.lastTimestamp = -1
  }

  /**
   * Consumes one camera frame of index-fingertip positions.
   *
   * Emits a blade frame for every visible hand. Each frame carries the most
   * recent path segments so the engine can test multiple objects against the
   * real swept path rather than a single point. Slow drifting produces
   * segments with low speed and never scores.
   *
   * Observations are matched to existing tracks by proximity, not only by the
   * model's handedness label. MediaPipe occasionally swaps Left/Right when a
   * hand rotates; blindly trusting the label used to teleport the blade to the
   * other side of the screen and reset its history.
   */
  update(
    hands: HandObservation[],
    timestamp: number,
    viewport: Viewport | null = null,
  ): BladeFrame[] {
    if (!Number.isFinite(timestamp) || timestamp < 0) return []
    if (timestamp <= this.lastTimestamp) return []
    this.lastTimestamp = timestamp

    const unique = new Map<HandLabel, HandObservation>()
    for (const hand of hands) {
      if (hand.label !== 'Left' && hand.label !== 'Right') continue
      const tipX = Number.isFinite(hand.tipX) ? hand.tipX : hand.palmX
      const tipY = Number.isFinite(hand.tipY) ? hand.tipY : hand.palmY
      if (!Number.isFinite(tipX) || !Number.isFinite(tipY)) continue
      const previous = unique.get(hand.label)
      if (!previous || hand.confidence > previous.confidence) {
        unique.set(hand.label, { ...hand, tipX, tipY })
      }
    }

    for (const state of this.states.values()) {
      state.seen = false
    }

    const projected = new Map<HandLabel, { x: number; y: number }>()
    for (const [label, hand] of unique) {
      projected.set(label, projectToStage(viewport, hand.tipX, hand.tipY))
    }

    const unclaimed = new Set<BladeState>()
    for (const state of this.states.values()) {
      if (state.initialized) unclaimed.add(state)
    }

    const assignments: Array<{
      hand: HandObservation
      point: { x: number; y: number }
      state: BladeState
    }> = []

    for (const [label, hand] of unique) {
      const point = projected.get(label)
      if (!point) continue

      let best: BladeState | null = null
      let bestScore = Infinity
      for (const candidate of unclaimed) {
        const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y)
        // A tiny preference keeps stable labels stable without overriding a
        // genuinely closer track after hands cross.
        const score = distance + (candidate.label === label ? 0 : 0.04)
        if (score < bestScore) {
          bestScore = score
          best = candidate
        }
      }

      const sameLabel = this.states.get(label)
      if (best && (best.label === label || bestScore < LABEL_ADOPT_DISTANCE)) {
        if (best.label !== label) {
          this.states.delete(best.label)
          best.label = label
          this.states.set(label, best)
        }
        unclaimed.delete(best)
        assignments.push({ hand, point, state: best })
        continue
      }

      const state = sameLabel ?? this.createState(label)
      if (!sameLabel) this.states.set(label, state)
      unclaimed.delete(state)
      assignments.push({ hand, point, state })
    }

    const frames: BladeFrame[] = []

    for (const { hand, point, state } of assignments) {
      const gap = state.lastSeenAt >= 0 ? timestamp - state.lastSeenAt : Infinity
      const jump = Math.hypot(point.x - state.x, point.y - state.y)
      const reinitialize =
        !state.initialized || gap > TRACKING_GAP_RESET_MS || jump > TELEPORT_DISTANCE

      state.seen = true
      state.lastSeenAt = timestamp
      state.confidence = hand.confidence

      if (reinitialize) {
        this.reinitialize(state, point.x, point.y, hand.confidence, timestamp)
        frames.push(this.buildFrame(state, timestamp, []))
        continue
      }

      const dt = Math.min(MAX_FRAME_DT_MS, Math.max(1, timestamp - state.lastTimestamp))
      const rawDistance = Math.hypot(point.x - state.rawX, point.y - state.rawY)
      const rawSpeed = rawDistance / (dt / 1000)
      // One-Euro-style behaviour: calm the blade when the finger is still, but
      // let it snap almost instantly during a real swipe.
      const responsiveness = clamp(rawSpeed / 1.6, 0, 1)
      const timeConstant = Math.max(
        MIN_SMOOTHING_MS,
        this.tuning.smoothingMs * (1 - 0.7 * responsiveness),
      )
      const alpha = 1 - Math.exp(-dt / timeConstant)
      const previousX = state.x
      const previousY = state.y
      state.x += (point.x - state.x) * alpha
      state.y += (point.y - state.y) * alpha
      state.rawX = point.x
      state.rawY = point.y
      state.lastTimestamp = timestamp

      const distance = Math.hypot(state.x - previousX, state.y - previousY)
      const segmentSpeed = distance / (dt / 1000)
      // Keep the glow responsive without letting one noisy frame dominate it.
      state.speed = state.speed * 0.4 + segmentSpeed * 0.6

      state.history.push({
        x: state.x,
        y: state.y,
        t: timestamp,
        speed: segmentSpeed,
      })
      this.trimHistory(state, timestamp)

      frames.push(this.buildFrame(state, timestamp, buildSegments(state.history)))
    }

    for (const state of this.states.values()) {
      if (state.seen) continue
      if (timestamp - state.lastSeenAt > this.tuning.missingGraceMs) {
        this.clearState(state)
      }
    }

    return frames
  }

  getDebugState(): Array<{
    label: HandLabel
    seen: boolean
    initialized: boolean
    x: number
    y: number
    speed: number
    history: number
  }> {
    return Array.from(this.states.values()).map((state) => ({
      label: state.label,
      seen: state.seen,
      initialized: state.initialized,
      x: state.x,
      y: state.y,
      speed: state.speed,
      history: state.history.length,
    }))
  }

  private buildFrame(
    state: BladeState,
    timestamp: number,
    segments: BladeSegment[],
  ): BladeFrame {
    return {
      hand: state.label,
      timestamp,
      x: state.x,
      y: state.y,
      speed: state.speed,
      confidence: state.confidence,
      segments,
      trail: [...state.history],
    }
  }

  private createState(label: HandLabel): BladeState {
    return {
      label,
      initialized: false,
      seen: false,
      x: 0,
      y: 0,
      rawX: 0,
      rawY: 0,
      confidence: 0,
      lastTimestamp: 0,
      lastSeenAt: -1,
      speed: 0,
      history: [],
    }
  }

  private reinitialize(
    state: BladeState,
    x: number,
    y: number,
    confidence: number,
    timestamp: number,
  ): void {
    state.initialized = true
    state.x = x
    state.y = y
    state.rawX = x
    state.rawY = y
    state.confidence = confidence
    state.speed = 0
    state.lastTimestamp = timestamp
    state.history = [{ x, y, t: timestamp, speed: 0 }]
  }

  private clearState(state: BladeState): void {
    state.initialized = false
    state.speed = 0
    state.lastTimestamp = 0
    state.history = []
  }

  private trimHistory(state: BladeState, timestamp: number): void {
    const cutoff = timestamp - this.tuning.historyMs
    while (state.history.length > 1 && state.history[0].t < cutoff) {
      state.history.shift()
    }
    if (state.history.length > MAX_HISTORY_POINTS) {
      state.history.splice(0, state.history.length - MAX_HISTORY_POINTS)
    }
  }
}

function buildSegments(history: TrailPoint[]): BladeSegment[] {
  const segments: BladeSegment[] = []
  for (let index = 1; index < history.length; index += 1) {
    const from = history[index - 1]
    const to = history[index]
    const dt = to.t - from.t
    if (dt <= 0) continue
    const distance = Math.hypot(to.x - from.x, to.y - from.y)
    if (distance < MIN_SEGMENT_DISTANCE) continue
    segments.push({
      x1: from.x,
      y1: from.y,
      x2: to.x,
      y2: to.y,
      t: to.t,
      dt,
      speed: distance / (dt / 1000),
    })
  }
  return segments
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
