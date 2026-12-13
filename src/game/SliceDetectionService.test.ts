import { describe, expect, it } from 'vitest'
import { projectToStage } from './projection'
import { DEFAULT_TUNING, SliceDetectionService } from './SliceDetectionService'
import type { HandLabel, HandObservation } from './types'

function hand(
  tipX: number,
  tipY: number,
  label: HandLabel = 'Left',
  confidence = 0.95,
): HandObservation {
  return {
    label,
    confidence,
    palmX: tipX,
    palmY: tipY,
    palmSize: 0.12,
    tipX,
    tipY,
  }
}

describe('projectToStage', () => {
  it('mirrors the fingertip when no viewport is available', () => {
    expect(projectToStage(null, 0.2, 0.4)).toEqual({ x: 0.8, y: 0.4 })
  })

  it('mirrors and letterboxes exactly like a covered, flipped video', () => {
    // A 4:3 camera inside a tall 1:2 stage is cropped horizontally. Keeping
    // the projection consistent with `object-fit: cover` is what makes the
    // blade line up with the hand on screen.
    const projected = projectToStage(
      { videoWidth: 800, videoHeight: 600, stageWidth: 400, stageHeight: 800 },
      0.5,
      0.25,
    )
    expect(projected.y).toBeCloseTo(0.25, 5)
    expect(projected.x).toBeCloseTo(0.5, 5)
  })
})

describe('SliceDetectionService', () => {
  it('ignores a slow drift that never becomes a swipe', () => {
    const service = new SliceDetectionService()
    service.update([hand(0.2, 0.5)], 0)

    let fastest = 0
    for (let t = 40; t <= 1000; t += 40) {
      const x = 0.2 + (t / 1000) * 0.1
      const [frame] = service.update([hand(x, 0.5)], t)
      fastest = Math.max(fastest, ...frame.segments.map((segment) => segment.speed))
    }

    expect(fastest).toBeLessThan(DEFAULT_TUNING.minSwipeSpeed)
  })

  it('turns a fast flick into swipe segments and a trail', () => {
    const service = new SliceDetectionService()
    service.update([hand(0.2, 0.5)], 0)

    let frame = service.update([hand(0.2, 0.5)], 16)[0]
    const speeds: number[] = []
    for (let t = 32; t <= 160; t += 16) {
      const x = 0.2 + ((t - 16) / 144) * 0.6
      frame = service.update([hand(x, 0.5)], t)[0]
      speeds.push(...frame.segments.map((segment) => segment.speed))
    }

    expect(speeds.some((speed) => speed >= DEFAULT_TUNING.minSwipeSpeed)).toBe(true)
    expect(frame.trail.length).toBeGreaterThan(1)
    // Camera x is mirrored on stage, so the rightward camera flick ends left.
    expect(frame.x).toBeLessThan(0.4)
  })

  it('drops a teleport-sized jump instead of treating it as a slash', () => {
    const service = new SliceDetectionService()
    service.update([hand(0.1, 0.1)], 0)
    service.update([hand(0.12, 0.1)], 16)
    const [jump] = service.update([hand(0.9, 0.9)], 32)

    expect(jump.segments).toEqual([])
    expect(jump.speed).toBe(0)
  })

  it('keeps a blade state through a brief tracking gap and clears it after the grace period', () => {
    const service = new SliceDetectionService({ missingGraceMs: 300 })
    service.update([hand(0.3, 0.4)], 0)
    service.update([hand(0.32, 0.4)], 16)

    // No observation for a short gap: the state still exists for the next.
    service.update([], 120)
    expect(service.getDebugState()).toHaveLength(1)

    const afterGap = service.update([hand(0.32, 0.4)], 420)
    expect(afterGap[0].segments).toEqual([])

    service.update([], 1000)
    expect(service.getDebugState()[0].initialized).toBe(false)
  })

  it('keeps one continuous blade when MediaPipe swaps the handedness label', () => {
    const service = new SliceDetectionService()
    service.update([hand(0.2, 0.5, 'Left')], 0)
    const flipped = service.update([hand(0.22, 0.5, 'Right')], 33)

    expect(flipped).toHaveLength(1)
    expect(flipped[0].hand).toBe('Right')
    // Camera x is mirrored, so the track stays on the stage-right side instead
    // of jumping to the other hand's old position.
    expect(flipped[0].x).toBeGreaterThan(0.7)
    expect(flipped[0].segments.length).toBeGreaterThan(0)
    expect(service.getDebugState()).toHaveLength(1)
  })

  it('carries tracking confidence on the blade frame', () => {
    const service = new SliceDetectionService()
    service.update([hand(0.3, 0.4, 'Left', 0.42)], 0)
    const [frame] = service.update([hand(0.31, 0.4, 'Left', 0.42)], 33)
    expect(frame.confidence).toBeCloseTo(0.42, 5)
  })

  it('continues a swipe through a brief tracking gap without resetting', () => {
    const service = new SliceDetectionService()
    service.update([hand(0.3, 0.4)], 0)
    // A short drop-out inside the reset window should interpolate, not reset.
    service.update([], 70)
    const [frame] = service.update([hand(0.4, 0.4)], 120)

    expect(frame.segments.length).toBeGreaterThan(0)
    expect(frame.speed).toBeGreaterThan(0)
  })

  it('tracks both hands independently and keeps the highest confidence duplicate', () => {
    const service = new SliceDetectionService()
    service.update([hand(0.2, 0.4, 'Left'), hand(0.8, 0.6, 'Right')], 0)
    const frames = service.update(
      [
        hand(0.22, 0.4, 'Left', 0.4),
        hand(0.24, 0.4, 'Left', 0.9),
        hand(0.78, 0.6, 'Right'),
      ],
      16,
    )

    expect(frames.map((frame) => frame.hand).sort()).toEqual(['Left', 'Right'])
    const left = frames.find((frame) => frame.hand === 'Left')
    expect(left?.x).toBeGreaterThan(0.2)
  })
})
