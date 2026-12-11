import type {
  DetectionEvent,
  GestureTuning,
  HandLabel,
  HandObservation,
} from './types'

export const DEFAULT_TUNING: GestureTuning = {
  minAmplitude: 0.052,
  reversalRatio: 0.36,
  minCycleMs: 175,
  minStrokeMs: 65,
  smoothingMs: 50,
  missingGraceMs: 400,
  requireAlternation: false,
  alternationWindowMs: 700,
}

export const TUNING_PRESETS = {
  chill: {
    label: 'Chill',
    description: 'Bigger waves, slower cadence',
    values: { ...DEFAULT_TUNING, minAmplitude: 0.075, minCycleMs: 220 },
  },
  standard: {
    label: 'Standard',
    description: 'The honest 6-7 experience',
    values: { ...DEFAULT_TUNING },
  },
  gremlin: {
    label: 'Gremlin',
    description: 'Tiny twitches, maximum HUSS',
    values: { ...DEFAULT_TUNING, minAmplitude: 0.035, minCycleMs: 125 },
  },
} satisfies Record<string, { label: string; description: string; values: GestureTuning }>

interface TrackState {
  label: HandLabel
  initialized: boolean
  seen: boolean
  y: number
  rawY: number
  lastTimestamp: number
  lastSeenAt: number
  velocity: number
  direction: -1 | 0 | 1
  anchorY: number
  anchorAt: number
  extremeY: number
  extremeAt: number
  lastTroughY: number | null
  lastTroughAt: number
  lastTopY: number | null
  lastTopAt: number
  lastCountAt: number
  counted: number
  lastEventAmp: number
}

export class GestureDetectionService {
  private tuning: GestureTuning
  private states = new Map<HandLabel, TrackState>()
  private lastCountHand: HandLabel | null = null
  private lastGlobalCountAt = 0
  private lastTimestamp = -1

  constructor(tuning: Partial<GestureTuning> = {}) {
    this.tuning = { ...DEFAULT_TUNING, ...tuning }
  }

  setTuning(tuning: Partial<GestureTuning>): void {
    this.tuning = { ...this.tuning, ...tuning }
    this.reset()
  }

  getTuning(): GestureTuning {
    return { ...this.tuning }
  }

  reset(): void {
    this.states.clear()
    this.lastCountHand = null
    this.lastGlobalCountAt = 0
    this.lastTimestamp = -1
  }

  /**
   * Consumes one camera frame's worth of hand positions.
   *
   * A repetition is only emitted when a hand completes a full oscillation:
   * a confirmed trough (down stroke) followed by a confirmed top (up stroke),
   * with hysteresis, amplitude, duration, and cooldown gates. Merely seeing a
   * hand never produces a point.
   */
  update(hands: HandObservation[], timestamp: number): DetectionEvent[] {
    if (!Number.isFinite(timestamp) || timestamp < 0) return []
    if (timestamp <= this.lastTimestamp) return []
    this.lastTimestamp = timestamp

    const events: DetectionEvent[] = []
    const unique = new Map<HandLabel, HandObservation>()

    for (const hand of hands) {
      if (
        hand.label !== 'Left' &&
        hand.label !== 'Right'
      ) {
        continue
      }
      if (!Number.isFinite(hand.palmY) || !Number.isFinite(hand.palmX)) continue
      const previous = unique.get(hand.label)
      if (!previous || hand.confidence > previous.confidence) {
        unique.set(hand.label, hand)
      }
    }

    for (const state of this.states.values()) {
      state.seen = false
    }

    for (const [label, hand] of unique) {
      let state = this.states.get(label)
      if (!state) {
        state = this.createState(label)
        this.states.set(label, state)
      }

      const gap = state.lastSeenAt > 0 ? timestamp - state.lastSeenAt : Infinity
      if (
        !state.initialized ||
        gap > this.tuning.missingGraceMs ||
        (gap > 55 && Math.abs(hand.palmY - state.rawY) > 0.22)
      ) {
        this.reinitialize(state, hand.palmY, timestamp)
      } else if (gap > 0 && gap <= this.tuning.missingGraceMs) {
        // Large jumps during short occlusions are usually a re-acquired hand,
        // not a real 20%-of-the-frame wave. Re-anchor instead of counting it.
        if (Math.abs(hand.palmY - state.rawY) > 0.16) {
          this.reinitialize(state, hand.palmY, timestamp)
        }
      }

      state.seen = true
      state.lastSeenAt = timestamp
      state.rawY = hand.palmY

      const dt = state.lastTimestamp > 0 ? Math.min(120, Math.max(1, timestamp - state.lastTimestamp)) : 16
      const alpha = 1 - Math.exp(-dt / Math.max(12, this.tuning.smoothingMs))
      const previousY = state.y
      state.y = state.initialized ? state.y + (hand.palmY - state.y) * alpha : hand.palmY
      state.velocity = (state.y - previousY) / dt
      state.lastTimestamp = timestamp

      this.advance(state, timestamp, events)
    }

    for (const state of this.states.values()) {
      if (state.seen) continue
      if (timestamp - state.lastSeenAt > this.tuning.missingGraceMs) {
        this.resetStateTracking(state, false)
      }
    }

    return events
  }

  getDebugState(): Array<{
    label: HandLabel
    seen: boolean
    direction: -1 | 0 | 1
    y: number
    amplitude: number
    counted: number
    sinceLastCount: number
  }> {
    return Array.from(this.states.values()).map((state) => ({
      label: state.label,
      seen: state.seen,
      direction: state.direction,
      y: state.y,
      amplitude: Math.abs(state.extremeY - state.anchorY),
      counted: state.counted,
      sinceLastCount: state.lastCountAt > 0 ? this.lastTimestamp - state.lastCountAt : -1,
    }))
  }

  private createState(label: HandLabel): TrackState {
    return {
      label,
      initialized: false,
      seen: false,
      y: 0,
      rawY: 0,
      lastTimestamp: 0,
      lastSeenAt: 0,
      velocity: 0,
      direction: 0,
      anchorY: 0,
      anchorAt: 0,
      extremeY: 0,
      extremeAt: 0,
      lastTroughY: null,
      lastTroughAt: 0,
      lastTopY: null,
      lastTopAt: 0,
      lastCountAt: 0,
      counted: 0,
      lastEventAmp: 0,
    }
  }

  private reinitialize(state: TrackState, y: number, timestamp: number): void {
    this.resetStateTracking(state, true)
    state.initialized = true
    state.y = y
    state.rawY = y
    state.lastTimestamp = timestamp
    state.lastSeenAt = timestamp
    state.anchorY = y
    state.anchorAt = timestamp
    state.extremeY = y
    state.extremeAt = timestamp
  }

  private resetStateTracking(state: TrackState, keepCooldown: boolean): void {
    if (!keepCooldown) {
      state.lastCountAt = 0
      state.counted = 0
    }
    state.initialized = false
    state.direction = 0
    state.anchorY = state.y
    state.extremeY = state.y
    state.lastTroughY = null
    state.lastTopY = null
    state.lastTopAt = 0
    state.velocity = 0
  }

  private advance(state: TrackState, timestamp: number, events: DetectionEvent[]): void {
    const { minAmplitude, reversalRatio } = this.tuning
    if (!state.initialized) return

    if (state.direction === 0) {
      const startThreshold = minAmplitude * 0.4
      if (state.y - state.anchorY >= startThreshold) {
        state.direction = 1
        state.extremeY = state.y
        state.extremeAt = timestamp
      } else if (state.anchorY - state.y >= startThreshold) {
        state.direction = -1
        state.extremeY = state.y
        state.extremeAt = timestamp
      }
      return
    }

    const reversalDistance = Math.max(0.008, minAmplitude * reversalRatio)

    if (state.direction === 1) {
      // Downward stroke (screen y grows down).
      if (state.y > state.extremeY) {
        state.extremeY = state.y
        state.extremeAt = timestamp
        return
      }

      if (state.extremeY - state.y < reversalDistance) return

      const amplitude = state.extremeY - state.anchorY
      const duration = state.extremeAt - state.anchorAt
      if (amplitude >= minAmplitude && duration >= this.tuning.minStrokeMs) {
        state.lastTroughY = state.extremeY
        state.lastTroughAt = state.extremeAt
        state.lastEventAmp = amplitude
      } else {
        // Never let an old trough pair with a future top.
        state.lastTroughY = null
      }

      this.flip(state, -1, timestamp)
      return
    }

    // Upward stroke.
    if (state.y < state.extremeY) {
      state.extremeY = state.y
      state.extremeAt = timestamp
      return
    }

    if (state.y - state.extremeY < reversalDistance) return

    const amplitude = state.anchorY - state.extremeY
    const duration = state.extremeAt - state.anchorAt
    if (amplitude >= minAmplitude && duration >= this.tuning.minStrokeMs) {
      this.confirmTop(state, timestamp, amplitude, events)
    }

    this.flip(state, 1, timestamp)
  }

  private flip(state: TrackState, direction: -1 | 1, timestamp: number): void {
    state.anchorY = state.extremeY
    state.anchorAt = state.extremeAt
    state.direction = direction
    state.extremeY = state.y
    state.extremeAt = timestamp
  }

  private confirmTop(
    state: TrackState,
    timestamp: number,
    amplitude: number,
    events: DetectionEvent[],
  ): void {
    const troughY = state.lastTroughY
    const troughAt = state.lastTroughAt
    const previousTopAt = state.lastTopAt
    // A top only counts if it belongs to a confirmed trough since the last top.
    state.lastTroughY = null

    if (troughY === null) return
    if (timestamp - state.lastCountAt < this.tuning.minCycleMs) return
    if (timestamp - troughAt > 2600) return

    if (this.tuning.requireAlternation) {
      const alternationExpired =
        this.lastGlobalCountAt === 0 ||
        timestamp - this.lastGlobalCountAt > this.tuning.alternationWindowMs
      if (!alternationExpired && this.lastCountHand === state.label) {
        return
      }
    }

    state.lastCountAt = timestamp
    state.counted += 1
    state.lastTopY = state.y
    state.lastTopAt = timestamp
    state.lastEventAmp = amplitude
    this.lastCountHand = state.label
    this.lastGlobalCountAt = timestamp

    const cycleMs = Math.max(
      0,
      timestamp - (previousTopAt > 0 ? previousTopAt : troughAt),
    )

    events.push({
      hand: state.label,
      timestamp,
      cycleMs,
      amplitude,
      velocity: Math.abs(state.velocity),
    })
  }
}
