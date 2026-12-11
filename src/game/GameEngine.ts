import { GestureDetectionService } from './GestureDetectionService'
import type {
  GestureTuning,
  HandLabel,
  HandObservation,
  RepEvent,
  TrackedHand,
} from './types'

export interface EngineSnapshot {
  score: number
  streak: number
  bestStreak: number
  repsByHand: Record<HandLabel, number>
  elapsedMs: number
}

const STREAK_GRACE_MS = 2000

export class GameEngine {
  private detector: GestureDetectionService
  private score = 0
  private streak = 0
  private bestStreak = 0
  private repsByHand: Record<HandLabel, number> = { Left: 0, Right: 0 }
  private lastRepAt = 0
  private startedAt = 0
  private running = false

  constructor(tuning: Partial<GestureTuning> = {}) {
    this.detector = new GestureDetectionService(tuning)
  }

  setTuning(tuning: Partial<GestureTuning>): void {
    this.detector.setTuning(tuning)
  }

  getTuning(): GestureTuning {
    return this.detector.getTuning()
  }

  start(now: number): void {
    this.score = 0
    this.streak = 0
    this.bestStreak = 0
    this.repsByHand = { Left: 0, Right: 0 }
    this.lastRepAt = 0
    this.startedAt = now
    this.running = true
    this.detector.reset()
  }

  stop(): void {
    this.running = false
    this.detector.reset()
  }

  update(hands: TrackedHand[], timestamp: number): RepEvent[] {
    if (!this.running) return []

    const observations: HandObservation[] = hands.map((hand) => ({
      label: hand.label,
      confidence: hand.confidence,
      palmX: hand.palmX,
      palmY: hand.palmY,
      palmSize: hand.palmSize,
    }))

    const detections = this.detector.update(observations, timestamp)
    if (detections.length === 0) return []

    return detections.map((detection) => {
      this.score += 1
      this.repsByHand[detection.hand] += 1

      if (this.lastRepAt === 0 || timestamp - this.lastRepAt > STREAK_GRACE_MS) {
        this.streak = 1
      } else {
        this.streak += 1
      }

      this.bestStreak = Math.max(this.bestStreak, this.streak)
      this.lastRepAt = timestamp

      return {
        ...detection,
        score: this.score,
        streak: this.streak,
        bestStreak: this.bestStreak,
      }
    })
  }

  /** Expires the visible streak when the player stops moving. */
  tick(now: number): boolean {
    if (!this.running) return false
    if (this.streak > 0 && this.lastRepAt > 0 && now - this.lastRepAt > STREAK_GRACE_MS) {
      this.streak = 0
      return true
    }
    return false
  }

  getSnapshot(now: number): EngineSnapshot {
    return {
      score: this.score,
      streak: this.streak,
      bestStreak: this.bestStreak,
      repsByHand: { ...this.repsByHand },
      elapsedMs: this.startedAt > 0 ? Math.max(0, now - this.startedAt) : 0,
    }
  }
}
