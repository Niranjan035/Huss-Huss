import { describe, expect, it } from 'vitest'
import { GameEngine } from './GameEngine'
import { buildResults, CHALLENGE_DURATION_MS } from './results'
import { rankForScore, RANKS } from './ranks'
import type { TrackedHand } from './types'

const FRAME_MS = 1000 / 60

function trackedHand(y: number): TrackedHand {
  return {
    label: 'Left',
    confidence: 0.95,
    landmarks: [],
    palmX: 0.5,
    palmY: y,
    palmSize: 0.12,
  }
}

function sample(time: number): number {
  const keyframes: Array<[number, number]> = [
    [0, 0.5],
    [180, 0.51],
    [520, 0.72],
    [760, 0.73],
    [1260, 0.42],
    [1520, 0.55],
  ]
  for (let index = 1; index < keyframes.length; index += 1) {
    const [nextTime, nextY] = keyframes[index]
    if (time <= nextTime) {
      const [prevTime, prevY] = keyframes[index - 1]
      const progress = (time - prevTime) / (nextTime - prevTime)
      return prevY + (nextY - prevY) * progress
    }
  }
  return keyframes[keyframes.length - 1][1]
}

describe('GameEngine', () => {
  it('turns completed detector cycles into score, streak, and hand split', () => {
    const engine = new GameEngine({ smoothingMs: 34, minCycleMs: 150, minStrokeMs: 50 })
    engine.start(0)

    let reps = 0
    let lastTimestamp = 0
    for (let t = 0; t <= 1520; t += FRAME_MS) {
      reps += engine.update([trackedHand(sample(t))], t).length
      lastTimestamp = t
    }

    const snapshot = engine.getSnapshot(lastTimestamp)
    expect(reps).toBe(1)
    expect(snapshot.score).toBe(1)
    expect(snapshot.streak).toBe(1)
    expect(snapshot.bestStreak).toBe(1)
    expect(snapshot.repsByHand.Left).toBe(1)
    expect(snapshot.repsByHand.Right).toBe(0)
  })

  it('ignores frames before the round starts or after it stops', () => {
    const engine = new GameEngine({ smoothingMs: 34 })
    expect(engine.update([trackedHand(0.5)], 16)).toEqual([])

    engine.start(0)
    engine.stop()
    expect(engine.update([trackedHand(0.5)], 32)).toEqual([])
  })

  it('expires the visible streak after the grace period', () => {
    const engine = new GameEngine({ smoothingMs: 34, minCycleMs: 150, minStrokeMs: 50 })
    engine.start(0)

    for (let t = 0; t <= 1520; t += FRAME_MS) {
      engine.update([trackedHand(sample(t))], t)
    }

    expect(engine.getSnapshot(1520).streak).toBe(1)
    expect(engine.tick(1600)).toBe(false)
    expect(engine.tick(4000)).toBe(true)
    expect(engine.getSnapshot(4000).streak).toBe(0)
    expect(engine.getSnapshot(4000).bestStreak).toBe(1)
  })

  it('keeps a streak alive across a normal pause between reps', () => {
    const engine = new GameEngine({ smoothingMs: 34, minCycleMs: 150, minStrokeMs: 50 })
    engine.start(0)

    let lastTimestamp = 0
    for (let cycle = 0; cycle < 3; cycle += 1) {
      const startAt = cycle * 1620
      for (let t = 0; t <= 1520; t += FRAME_MS) {
        lastTimestamp = startAt + t
        engine.update([trackedHand(sample(t))], lastTimestamp)
      }
    }

    const snapshot = engine.getSnapshot(lastTimestamp)
    expect(snapshot.score).toBe(3)
    expect(snapshot.streak).toBe(3)
    expect(snapshot.bestStreak).toBe(3)
    expect(engine.tick(lastTimestamp + 1500)).toBe(false)
    expect(engine.getSnapshot(lastTimestamp + 1500).streak).toBe(3)
    expect(engine.tick(lastTimestamp + 2200)).toBe(true)
  })
})

describe('ranks and results', () => {
  it.each([
    [0, 'HUSS NOOB'],
    [10, 'HUSS NOOB'],
    [11, 'HUSS APPRENTICE'],
    [20, 'HUSS APPRENTICE'],
    [21, 'HUSS ENJOYER'],
    [35, 'HUSS ENJOYER'],
    [36, 'HUSS MASTER'],
    [50, 'HUSS MASTER'],
    [51, 'HUSS LEGEND'],
    [75, 'HUSS LEGEND'],
    [76, 'HUSS FINAL BOSS'],
    [500, 'HUSS FINAL BOSS'],
  ])('maps score %i to %s', (score, name) => {
    expect(rankForScore(score).name).toBe(name)
  })

  it('covers every score exactly once', () => {
    for (let score = 0; score <= 400; score += 1) {
      const matches = RANKS.filter(
        (rank) => score >= rank.min && (rank.max === null || score <= rank.max),
      )
      expect(matches).toHaveLength(1)
    }
  })

  it('builds average reps, next rank distance, and timestamped results', () => {
    const results = buildResults(20, 6, CHALLENGE_DURATION_MS, { Left: 12, Right: 8 })

    expect(results.score).toBe(20)
    expect(results.bestStreak).toBe(6)
    expect(results.repsPerSecond).toBeCloseTo(20 / 30, 5)
    expect(results.repsByHand).toEqual({ Left: 12, Right: 8 })
    expect(results.rank.name).toBe('HUSS APPRENTICE')
    expect(results.nextRank?.name).toBe('HUSS ENJOYER')
    expect(results.toNextRank).toBe(1)
    expect(results.completedAt).toBeGreaterThan(0)
  })

  it('returns no next rank at the top', () => {
    const results = buildResults(90, 42, CHALLENGE_DURATION_MS, { Left: 45, Right: 45 })
    expect(results.rank.name).toBe('HUSS FINAL BOSS')
    expect(results.nextRank).toBeNull()
    expect(results.toNextRank).toBe(0)
  })
})
