import { describe, expect, it } from 'vitest'
import { GameEngine } from './GameEngine'
import { buildResults, CHALLENGE_DURATION_MS } from './results'
import { rankForScore, RANKS } from './ranks'
import type { HandLabel, TrackedHand } from './types'

const FRAME_MS = 16

function handAt(
  tipX: number,
  tipY: number,
  label: HandLabel = 'Left',
  confidence = 0.95,
): TrackedHand {
  const landmarks = Array.from({ length: 21 }, (_, index) =>
    index === 8 ? { x: tipX, y: tipY } : { x: tipX, y: tipY },
  )
  return {
    label,
    confidence,
    landmarks,
    palmX: tipX,
    palmY: tipY,
    palmSize: 0.12,
  }
}

interface SwipeResult {
  endTime: number
  events: ReturnType<GameEngine['update']>
}

function swipe(
  engine: GameEngine,
  fromX: number,
  toX: number,
  startTime: number,
  duration = 128,
  y = 0.5,
): SwipeResult {
  const events: ReturnType<GameEngine['update']> = []
  let endTime = startTime
  for (let t = startTime; t <= startTime + duration; t += FRAME_MS) {
    const progress = Math.min(1, (t - startTime) / duration)
    const x = fromX + (toX - fromX) * progress
    events.push(...engine.update([handAt(x, y)], t))
    endTime = t
  }
  return { events, endTime }
}

describe('GameEngine slicing', () => {
  it('scores a fast swipe through an object exactly once', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)
    engine.spawnObject({
      x: 0.5,
      y: 0.5,
      radius: 0.06,
      bornAt: FRAME_MS,
    })

    const { events, endTime } = swipe(engine, 0.2, 0.8, 32)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      hand: 'Left',
      combo: 1,
      multiplier: 1,
      points: 1,
      bonus: false,
    })

    // Continued motion cannot score the same, already-sliced object again.
    const repeat = swipe(engine, 0.8, 0.2, endTime + FRAME_MS)
    expect(repeat.events).toHaveLength(0)

    const snapshot = engine.getSnapshot(endTime)
    expect(snapshot.score).toBe(1)
    expect(snapshot.combo).toBe(1)
    expect(snapshot.bestCombo).toBe(1)
    expect(snapshot.slicesByHand.Left).toBe(1)
    expect(snapshot.slicesByHand.Right).toBe(0)
  })

  it('does not score a slow hand drift through the same object', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.3, 0.5)], FRAME_MS)
    engine.spawnObject({ x: 0.5, y: 0.5, radius: 0.06, bornAt: FRAME_MS })

    let events: ReturnType<GameEngine['update']> = []
    for (let t = 32; t <= 2000; t += FRAME_MS) {
      const progress = (t - 32) / 1968
      events = events.concat(engine.update([handAt(0.3 + progress * 0.4, 0.5)], t))
    }

    expect(events).toHaveLength(0)
    expect(engine.getSnapshot(2000).score).toBe(0)
  })

  it('slices multiple objects touched by the same swipe', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)
    engine.spawnObject({ x: 0.42, y: 0.5, radius: 0.05, bornAt: FRAME_MS })
    engine.spawnObject({ x: 0.58, y: 0.5, radius: 0.05, bornAt: FRAME_MS })

    const { events } = swipe(engine, 0.2, 0.8, 32)
    expect(events).toHaveLength(2)
    expect(engine.getSnapshot(200).slicesByHand.Left).toBe(2)
    expect(engine.getSnapshot(200).score).toBe(2)
  })

  it('applies a combo multiplier and keeps the best combo in the results', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)
    let t = 32
    const all: ReturnType<GameEngine['update']> = []

    for (let index = 0; index < 3; index += 1) {
      engine.spawnObject({ x: 0.5, y: 0.5, radius: 0.06, bornAt: t })
      const leftToRight = index % 2 === 0
      const result = swipe(
        engine,
        leftToRight ? 0.2 : 0.8,
        leftToRight ? 0.8 : 0.2,
        t,
      )
      all.push(...result.events)
      t = result.endTime + FRAME_MS
    }

    expect(all.map((event) => event.combo)).toEqual([1, 2, 3])
    expect(all.map((event) => event.multiplier)).toEqual([1, 1, 2])
    expect(all.map((event) => event.points)).toEqual([1, 1, 2])

    const snapshot = engine.getSnapshot(t)
    expect(snapshot.score).toBe(4)
    expect(snapshot.bestCombo).toBe(3)
    expect(engine.getResults(t).bestCombo).toBe(3)
  })

  it('counts bonus objects and awards their base points', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)
    engine.spawnObject({
      x: 0.5,
      y: 0.5,
      radius: 0.056,
      bonus: true,
      basePoints: 3,
      bornAt: FRAME_MS,
    })

    const { events, endTime } = swipe(engine, 0.2, 0.8, 32)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ bonus: true, points: 3 })

    const snapshot = engine.getSnapshot(endTime)
    expect(snapshot.score).toBe(3)
    expect(snapshot.bonusCount).toBe(1)
  })

  it('mirrors the camera so a right-side hand slices a stage-left object', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.95, 0.5)], FRAME_MS)
    engine.spawnObject({ x: 0.2, y: 0.5, radius: 0.06, bornAt: FRAME_MS })

    // Camera-space tips travel right-to-left; mirrored stage space travels
    // left-to-right and crosses the stage-left object.
    const { events } = swipe(engine, 0.95, 0.7, 32)
    expect(events).toHaveLength(1)
  })

  it('expires the visible combo after the grace period without losing the best', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)
    engine.spawnObject({ x: 0.5, y: 0.5, radius: 0.06, bornAt: FRAME_MS })

    const { endTime } = swipe(engine, 0.2, 0.8, 32)
    expect(engine.getSnapshot(endTime).combo).toBe(1)
    expect(engine.tick(endTime + 400)).toBe(false)
    expect(engine.tick(endTime + 2000)).toBe(true)

    const snapshot = engine.getSnapshot(endTime + 2000)
    expect(snapshot.combo).toBe(0)
    expect(snapshot.bestCombo).toBe(1)
  })

  it('spawns objects over time and freezes them while paused', () => {
    const engine = new GameEngine({}, { autoSpawn: true, rng: () => 0.5 })
    engine.start(0)
    engine.update([], 500)
    engine.update([], 900)
    const beforePause = engine.getRenderState(900).objects.length
    expect(beforePause).toBeGreaterThan(0)

    engine.pause(1000)
    const frozenAt = engine.getRenderState(1000).objects[0]
    engine.resume(1600)
    const afterResume = engine.getRenderState(1600).objects[0]
    expect(afterResume.x).toBe(frozenAt.x)
    expect(afterResume.y).toBe(frozenAt.y)
  })

  it('ignores frames before the round starts or after it stops', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    expect(engine.update([handAt(0.5, 0.5)], FRAME_MS)).toEqual([])

    engine.start(0)
    engine.stop()
    expect(engine.update([handAt(0.5, 0.5)], 32)).toEqual([])
  })
})

describe('surprise objects and random events', () => {
  it('emits exactly one slice event per object even after repeated swipes', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)

    for (let index = 0; index < 10; index += 1) {
      engine.spawnObject({
        x: 0.25 + index * 0.05,
        y: 0.5,
        radius: 0.05,
        bornAt: FRAME_MS,
        rotation: 0,
        spin: 0,
      })
    }

    const { events, endTime } = swipe(engine, 0.2, 0.8, 32)
    expect(events).toHaveLength(10)

    const repeat = swipe(engine, 0.8, 0.2, endTime + FRAME_MS)
    expect(repeat.events).toHaveLength(0)
    expect(engine.getSnapshot(endTime).slicesByHand.Left).toBe(10)
  })

  it('awards 5 points for a Golden HUSS and counts it as a bonus', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)
    engine.spawnObject({
      x: 0.5,
      y: 0.5,
      radius: 0.06,
      variant: 'golden',
      bornAt: FRAME_MS,
      rotation: 0,
      spin: 0,
    })

    const { events, endTime } = swipe(engine, 0.2, 0.8, 32)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      variant: 'golden',
      bonus: true,
      points: 5,
    })
    expect(engine.getSnapshot(endTime).bonusCount).toBe(1)
  })

  it('awards 10 points for a Rainbow HUSS and starts double points', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)
    engine.spawnObject({
      x: 0.5,
      y: 0.5,
      radius: 0.06,
      variant: 'rainbow',
      bornAt: FRAME_MS,
      rotation: 0,
      spin: 0,
    })

    const { events, endTime } = swipe(engine, 0.2, 0.8, 32)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      variant: 'rainbow',
      bonus: true,
      points: 10,
    })
    expect(engine.getSnapshot(endTime).doublePoints).toBe(true)
    expect(engine.drainEvents().map((event) => event.type)).toContain('rainbow')
  })

  it.each([
    ['duck', 2],
    ['chicken', 3],
    ['sunglasses', 2],
    ['meme', 4],
    ['star', 3],
  ] as const)('gives a sliced %s its own point value', (variant, points) => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)
    engine.spawnObject({
      x: 0.5,
      y: 0.5,
      radius: 0.06,
      variant,
      bornAt: FRAME_MS,
      rotation: 0,
      spin: 0,
    })

    const { events } = swipe(engine, 0.2, 0.8, 32)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ variant, points, bonus: false })
  })

  it('steps the multiplier at 3, 5, and 10 consecutive slices', () => {
    const engine = new GameEngine({}, { autoSpawn: false })
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], FRAME_MS)

    const multipliers: number[] = []
    let t = 32
    for (let index = 0; index < 10; index += 1) {
      engine.spawnObject({
        x: 0.5,
        y: 0.5,
        radius: 0.06,
        bornAt: t,
        rotation: 0,
        spin: 0,
      })
      const leftToRight = index % 2 === 0
      const result = swipe(
        engine,
        leftToRight ? 0.2 : 0.8,
        leftToRight ? 0.8 : 0.2,
        t,
      )
      multipliers.push(result.events[0]?.multiplier ?? 0)
      t = result.endTime + FRAME_MS
    }

    expect(multipliers).toEqual([1, 1, 2, 2, 3, 3, 3, 3, 3, 5])
    expect(engine.getSnapshot(t).bestCombo).toBe(10)
  })

  it('can trigger a rare double-points event that doubles a slice', () => {
    const engine = new GameEngine(
      {},
      {
        autoSpawn: false,
        rng: () => 0.1,
      },
    )
    engine.start(0)
    engine.update([handAt(0.2, 0.5)], 13_984)
    engine.spawnObject({
      x: 0.5,
      y: 0.5,
      radius: 0.06,
      bornAt: 14_000,
      rotation: 0,
      spin: 0,
    })

    const { events } = swipe(engine, 0.2, 0.8, 14_000)
    expect(engine.drainEvents().map((event) => event.type)).toContain('double')
    expect(events).toHaveLength(1)
    expect(events[0].points).toBe(2)
    expect(engine.getSnapshot(14_128).doublePoints).toBe(true)
  })

  it('spawns a golden rain of bonus objects', () => {
    let calls = 0
    const engine = new GameEngine(
      {},
      {
        autoSpawn: false,
        rng: () => {
          calls += 1
          return calls === 1 ? 0.5 : 0.7
        },
      },
    )
    engine.start(0)
    engine.update([], 14_000)

    expect(engine.drainEvents().map((event) => event.type)).toContain('golden-rain')
    const objects = engine.getRenderState(14_000).objects
    expect(objects).toHaveLength(3)
    expect(objects.every((object) => object.variant === 'golden')).toBe(true)
  })

  it('can trigger a short HUSS frenzy', () => {
    let calls = 0
    const engine = new GameEngine(
      {},
      {
        autoSpawn: false,
        rng: () => {
          calls += 1
          return calls === 1 ? 0.5 : 0.9
        },
      },
    )
    engine.start(0)
    engine.update([], 14_000)

    expect(engine.drainEvents().map((event) => event.type)).toContain('frenzy')
    expect(engine.getRenderState(14_000).objects).toHaveLength(4)
  })

  it('slows object motion during a slow-motion event', () => {
    const engine = new GameEngine({}, { autoSpawn: false, rng: () => 0.5 })
    engine.start(0)
    engine.spawnObject({
      x: 0.5,
      y: 0.5,
      vx: 0,
      vy: -0.2,
      gravity: 0,
      bornAt: 13_984,
      rotation: 0,
      spin: 0,
    })

    engine.update([], 14_000)
    expect(engine.drainEvents().map((event) => event.type)).toContain('slow')
    expect(engine.getSnapshot(14_500).slowMotion).toBe(true)

    engine.update([], 15_000)
    const y = engine.getRenderState(15_000).objects[0]?.y ?? 0
    // Full-speed motion would be near 0.30; slow motion leaves it higher.
    expect(y).toBeGreaterThan(0.38)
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

  it('builds slice averages, next rank distance, and timestamped results', () => {
    const results = buildResults(
      20,
      6,
      CHALLENGE_DURATION_MS,
      { Left: 12, Right: 8 },
      2,
    )

    expect(results.score).toBe(20)
    expect(results.bestCombo).toBe(6)
    expect(results.slicesPerSecond).toBeCloseTo(20 / 30, 5)
    expect(results.slicesByHand).toEqual({ Left: 12, Right: 8 })
    expect(results.bonusCount).toBe(2)
    expect(results.rank.name).toBe('HUSS APPRENTICE')
    expect(results.nextRank?.name).toBe('HUSS ENJOYER')
    expect(results.toNextRank).toBe(1)
    expect(results.completedAt).toBeGreaterThan(0)
  })

  it('derives slices per second from confirmed slices, not weighted points', () => {
    const results = buildResults(40, 5, CHALLENGE_DURATION_MS, { Left: 10, Right: 10 })
    expect(results.slicesPerSecond).toBeCloseTo(20 / 30, 5)
  })

  it('returns no next rank at the top', () => {
    const results = buildResults(
      90,
      42,
      CHALLENGE_DURATION_MS,
      { Left: 45, Right: 45 },
      0,
    )
    expect(results.rank.name).toBe('HUSS FINAL BOSS')
    expect(results.nextRank).toBeNull()
    expect(results.toNextRank).toBe(0)
  })
})
