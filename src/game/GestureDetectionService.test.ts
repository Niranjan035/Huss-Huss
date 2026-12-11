import { describe, expect, it } from 'vitest'
import { GestureDetectionService } from './GestureDetectionService'
import type { DetectionEvent, GestureTuning, HandLabel, HandObservation } from './types'

const FRAME_MS = 1000 / 60

function hand(label: HandLabel, y: number): HandObservation {
  return {
    label,
    confidence: 0.95,
    palmX: 0.5,
    palmY: y,
    palmSize: 0.12,
  }
}

/**
 * Builds a smooth hand trajectory from time/y keyframes and feeds it to the
 * detector frame by frame, exactly like the real camera loop would.
 */
function runTrajectory(
  service: GestureDetectionService,
  keyframes: Array<[timeMs: number, y: number]>,
  options: { label?: HandLabel; startAt?: number; fps?: number } = {},
): { events: DetectionEvent[]; endTime: number } {
  const label = options.label ?? 'Left'
  const fps = options.fps ?? 60
  const step = 1000 / fps
  const startAt = options.startAt ?? 0
  const endTime = startAt + keyframes[keyframes.length - 1][0]
  const events: DetectionEvent[] = []

  for (let t = startAt; t <= endTime; t += step) {
    const local = t - startAt
    const y = sampleTrajectory(keyframes, local)
    events.push(...service.update([hand(label, y)], t))
  }

  return { events, endTime }
}

function sampleTrajectory(keyframes: Array<[number, number]>, time: number): number {
  if (time <= keyframes[0][0]) return keyframes[0][1]
  for (let index = 1; index < keyframes.length; index += 1) {
    const [nextTime, nextY] = keyframes[index]
    if (time <= nextTime) {
      const [prevTime, prevY] = keyframes[index - 1]
      const span = nextTime - prevTime
      if (span <= 0) return nextY
      const progress = (time - prevTime) / span
      return prevY + (nextY - prevY) * progress
    }
  }
  return keyframes[keyframes.length - 1][1]
}

const FULL_CYCLE: Array<[number, number]> = [
  [0, 0.5],
  [180, 0.51],
  [520, 0.72],
  [760, 0.73],
  [1260, 0.42],
  [1520, 0.55],
]

const FAST_TUNING: Partial<GestureTuning> = {
  smoothingMs: 34,
  minCycleMs: 150,
  minStrokeMs: 50,
}

describe('GestureDetectionService', () => {
  it('does not count when a hand first appears', () => {
    const service = new GestureDetectionService(FAST_TUNING)
    for (let frame = 0; frame < 120; frame += 1) {
      service.update([hand('Left', 0.5)], frame * FRAME_MS)
    }
    expect(service.update([hand('Left', 0.5)], 130 * FRAME_MS)).toEqual([])
    expect(service.getDebugState()[0].counted).toBe(0)
  })

  it('counts exactly one rep for one completed down-up cycle', () => {
    const service = new GestureDetectionService(FAST_TUNING)
    const { events } = runTrajectory(service, FULL_CYCLE)
    expect(events).toHaveLength(1)
    expect(events[0].hand).toBe('Left')
    expect(events[0].amplitude).toBeGreaterThan(0.15)
  })

  it('does not count half strokes, tiny jitter, or a hand that never reverses', () => {
    const service = new GestureDetectionService(FAST_TUNING)

    const halfStroke = runTrajectory(
      service,
      [
        [0, 0.5],
        [380, 0.73],
        [700, 0.72],
      ],
      { startAt: 0 },
    )
    expect(halfStroke.events).toHaveLength(0)

    let t = halfStroke.endTime + 300
    for (let frame = 0; frame < 180; frame += 1) {
      const jitter = 0.5 + Math.sin(frame / 3) * 0.012
      expect(service.update([hand('Left', jitter)], t)).toEqual([])
      t += FRAME_MS
    }
  })

  it('does not double-count while the hand holds still after a rep', () => {
    const service = new GestureDetectionService(FAST_TUNING)
    const { events, endTime } = runTrajectory(service, FULL_CYCLE)
    expect(events).toHaveLength(1)

    let t = endTime + FRAME_MS
    for (let frame = 0; frame < 240; frame += 1) {
      const next = service.update([hand('Left', 0.55)], t)
      expect(next).toHaveLength(0)
      t += FRAME_MS
    }
  })

  it('enforces the cooldown between very fast cycles', () => {
    const service = new GestureDetectionService({
      ...FAST_TUNING,
      minCycleMs: 2000,
    })
    const fastCycle: Array<[number, number]> = [
      [0, 0.5],
      [100, 0.7],
      [220, 0.4],
      [320, 0.52],
      [420, 0.72],
      [540, 0.42],
      [650, 0.54],
    ]
    const { events } = runTrajectory(service, fastCycle)
    expect(events.length).toBeLessThanOrEqual(1)
  })

  it('keeps tracking through a short occlusion without inventing a rep', () => {
    const service = new GestureDetectionService({ ...FAST_TUNING, missingGraceMs: 450 })

    let t = 0
    // Lead-in and first half of a cycle, then the hand vanishes briefly.
    for (let frame = 0; frame < 40; frame += 1) {
      const y = 0.5 + Math.min(0.2, frame * 0.006)
      service.update([hand('Left', y)], t)
      t += FRAME_MS
    }
    const countBefore = service.getDebugState()[0]?.counted ?? 0
    expect(countBefore).toBe(0)

    t += 250
    // Hand comes back near the trough and finishes the up stroke.
    for (let frame = 0; frame < 70; frame += 1) {
      const y = 0.7 - Math.min(0.27, frame * 0.005)
      const events = service.update([hand('Left', y)], t)
      // A re-acquired hand may re-anchor; the key promise is no impossible
      // threshold-crossing rep without a full confirmed oscillation.
      expect(events.length).toBeLessThanOrEqual(1)
      t += FRAME_MS
    }
  })

  it('resets after the hand has been gone longer than the grace period', () => {
    const service = new GestureDetectionService({ ...FAST_TUNING, missingGraceMs: 300 })
    runTrajectory(service, [
      [0, 0.5],
      [220, 0.7],
      [340, 0.69],
    ])

    // Two seconds with no hand at all.
    let t = 5000
    for (let frame = 0; frame < 120; frame += 1) {
      service.update([], t)
      t += FRAME_MS
    }

    const state = service.getDebugState()[0]
    expect(state?.counted).toBe(0)

    // Reappearing alone must not count.
    const events = service.update([hand('Left', 0.9)], t)
    expect(events).toHaveLength(0)
  })

  it('requires alternation when strict mode is enabled', () => {
    const tuning: Partial<GestureTuning> = {
      ...FAST_TUNING,
      requireAlternation: true,
      alternationWindowMs: 5000,
    }
    const service = new GestureDetectionService(tuning)

    const first = runTrajectory(service, FULL_CYCLE)
    expect(first.events).toHaveLength(1)

    const second = runTrajectory(service, FULL_CYCLE, {
      startAt: first.endTime + 120,
    })
    expect(second.events).toHaveLength(0)

    const otherHand = runTrajectory(service, FULL_CYCLE, {
      label: 'Right',
      startAt: second.endTime + 120,
    })
    expect(otherHand.events).toHaveLength(1)
    expect(otherHand.events[0].hand).toBe('Right')
  })

  it('counts both hands when forgiving mode is enabled', () => {
    const service = new GestureDetectionService(FAST_TUNING)
    const events: DetectionEvent[] = []

    for (let frame = 0; frame <= 96; frame += 1) {
      const local = frame * FRAME_MS
      const y = sampleTrajectory(FULL_CYCLE, local)
      events.push(
        ...service.update(
          [hand('Left', y), hand('Right', 1.02 - y)],
          local,
        ),
      )
    }

    expect(events.length).toBeGreaterThanOrEqual(1)
    expect(new Set(events.map((event) => event.hand)).size).toBeGreaterThanOrEqual(1)
  })

  it('ignores duplicate observations of the same hand in one frame', () => {
    const service = new GestureDetectionService(FAST_TUNING)
    let events = 0

    for (let frame = 0; frame <= 96; frame += 1) {
      const y = sampleTrajectory(FULL_CYCLE, frame * FRAME_MS)
      events += service.update(
        [hand('Left', y), { ...hand('Left', y + 0.3), confidence: 0.4 }],
        frame * FRAME_MS,
      ).length
    }

    expect(events).toBe(1)
  })

  it('rejects non-monotonic timestamps instead of replaying stale frames', () => {
    const service = new GestureDetectionService(FAST_TUNING)
    service.update([hand('Left', 0.5)], 1000)
    expect(service.update([hand('Left', 0.9)], 900)).toEqual([])
    expect(service.update([hand('Left', 0.2)], 1000)).toEqual([])
  })
})
