export interface GameTimerCallbacks {
  onTick: (remainingMs: number, progress: number) => void
  onComplete: () => void
}

/**
 * Wall-clock based countdown timer. It ticks for UI updates but always derives
 * remaining time from the clock, so janky frames or throttled intervals cannot
 * make the round run long.
 */
export class GameTimer {
  private now: () => number
  private callbacks: GameTimerCallbacks | null = null
  private intervalId: ReturnType<typeof setInterval> | null = null
  private durationMs = 0
  private remainingMs = 0
  private endAt = 0
  private running = false
  private paused = false
  private completed = false

  constructor(now: () => number = () => performance.now()) {
    this.now = now
  }

  start(durationMs: number, callbacks: GameTimerCallbacks): void {
    this.stop()
    this.durationMs = Math.max(0, durationMs)
    this.remainingMs = this.durationMs
    this.endAt = this.now() + this.durationMs
    this.callbacks = callbacks
    this.running = true
    this.paused = false
    this.completed = false
    this.tick()
    if (this.running && !this.paused) {
      this.intervalId = setInterval(() => this.tick(), 100)
    }
  }

  pause(): void {
    if (!this.running || this.paused || this.completed) return
    this.remainingMs = Math.max(0, this.endAt - this.now())
    this.paused = true
    this.clearInterval()
    this.callbacks?.onTick(this.remainingMs, this.progress())
  }

  resume(): void {
    if (!this.running || !this.paused || this.completed) return
    this.endAt = this.now() + this.remainingMs
    this.paused = false
    this.tick()
    if (this.running && !this.paused && !this.completed) {
      this.clearInterval()
      this.intervalId = setInterval(() => this.tick(), 100)
    }
  }

  stop(): void {
    this.clearInterval()
    this.running = false
    this.paused = false
    this.completed = false
    this.callbacks = null
    this.remainingMs = 0
    this.durationMs = 0
  }

  getRemainingMs(): number {
    if (!this.running || this.paused) return this.remainingMs
    return Math.max(0, this.endAt - this.now())
  }

  getDurationMs(): number {
    return this.durationMs
  }

  isRunning(): boolean {
    return this.running
  }

  isPaused(): boolean {
    return this.paused
  }

  private tick(): void {
    if (!this.running || this.paused || this.completed) return
    this.remainingMs = Math.max(0, this.endAt - this.now())
    this.callbacks?.onTick(this.remainingMs, this.progress())

    if (this.remainingMs <= 0) {
      this.complete()
    }
  }

  private complete(): void {
    if (this.completed) return
    this.completed = true
    this.running = false
    this.clearInterval()
    const callback = this.callbacks
    this.callbacks = null
    callback?.onComplete()
  }

  private progress(): number {
    if (this.durationMs <= 0) return 1
    return Math.min(1, Math.max(0, 1 - this.remainingMs / this.durationMs))
  }

  private clearInterval(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId)
      this.intervalId = null
    }
  }
}
