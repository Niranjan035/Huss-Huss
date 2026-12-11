import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameTimer } from './GameTimer'

describe('GameTimer', () => {
  let clock: number
  let timer: GameTimer

  beforeEach(() => {
    vi.useFakeTimers()
    clock = 0
    timer = new GameTimer(() => clock)
  })

  afterEach(() => {
    timer.stop()
    vi.useRealTimers()
  })

  it('counts down from the injected wall clock', () => {
    const ticks: number[] = []
    const onComplete = vi.fn()

    timer.start(1000, {
      onTick: (remaining) => ticks.push(remaining),
      onComplete,
    })

    expect(ticks[0]).toBe(1000)

    clock = 400
    vi.advanceTimersByTime(100)
    expect(ticks.at(-1)).toBe(600)

    clock = 1000
    vi.advanceTimersByTime(100)
    expect(timer.isRunning()).toBe(false)
    expect(onComplete).toHaveBeenCalledTimes(1)

    clock = 5000
    vi.advanceTimersByTime(1000)
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('freezes remaining time while paused and resumes from that point', () => {
    const onComplete = vi.fn()
    timer.start(1000, { onTick: () => undefined, onComplete })

    clock = 300
    vi.advanceTimersByTime(100)
    timer.pause()
    expect(timer.isPaused()).toBe(true)
    expect(timer.getRemainingMs()).toBe(700)

    clock = 9000
    vi.advanceTimersByTime(2000)
    expect(onComplete).not.toHaveBeenCalled()
    expect(timer.getRemainingMs()).toBe(700)

    timer.resume()
    expect(timer.isPaused()).toBe(false)

    clock = 9300
    vi.advanceTimersByTime(100)
    expect(onComplete).not.toHaveBeenCalled()

    clock = 9700
    vi.advanceTimersByTime(100)
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('does not complete after stop is called', () => {
    const onComplete = vi.fn()
    timer.start(1000, { onTick: () => undefined, onComplete })

    clock = 400
    timer.stop()
    clock = 2000
    vi.advanceTimersByTime(2000)

    expect(onComplete).not.toHaveBeenCalled()
    expect(timer.isRunning()).toBe(false)
    expect(timer.getRemainingMs()).toBe(0)
  })

  it('derives progress from elapsed wall time', () => {
    const progress: number[] = []
    timer.start(2000, {
      onTick: (_remaining, ratio) => progress.push(ratio),
      onComplete: () => undefined,
    })

    clock = 500
    vi.advanceTimersByTime(100)
    expect(progress.at(-1)).toBeCloseTo(0.25, 5)

    clock = 1500
    vi.advanceTimersByTime(100)
    expect(progress.at(-1)).toBeCloseTo(0.75, 5)
  })
})
