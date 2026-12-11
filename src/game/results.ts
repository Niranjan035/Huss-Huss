import { nextRankDistance, nextRankForScore, rankForScore } from './ranks'
import type { GameResults, HandLabel } from './types'

export const CHALLENGE_DURATION_MS = 30_000

export function buildResults(
  score: number,
  bestStreak: number,
  durationMs: number,
  repsByHand: Record<HandLabel, number>,
): GameResults {
  const safeDuration = Math.max(1, durationMs)
  return {
    score,
    bestStreak,
    durationMs: safeDuration,
    repsPerSecond: score / (safeDuration / 1000),
    repsByHand: { ...repsByHand },
    rank: rankForScore(score),
    nextRank: nextRankForScore(score),
    toNextRank: nextRankDistance(score),
    completedAt: Date.now(),
  }
}
