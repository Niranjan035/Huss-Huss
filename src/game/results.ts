import { nextRankDistance, nextRankForScore, rankForScore } from './ranks'
import type { GameResults, HandLabel } from './types'

export const CHALLENGE_DURATION_MS = 30_000

export function buildResults(
  score: number,
  bestCombo: number,
  durationMs: number,
  slicesByHand: Record<HandLabel, number>,
  bonusCount = 0,
): GameResults {
  const safeDuration = Math.max(1, durationMs)
  const totalSlices = slicesByHand.Left + slicesByHand.Right
  return {
    score,
    bestCombo,
    durationMs: safeDuration,
    slicesPerSecond: totalSlices / (safeDuration / 1000),
    slicesByHand: { ...slicesByHand },
    bonusCount,
    rank: rankForScore(score),
    nextRank: nextRankForScore(score),
    toNextRank: nextRankDistance(score),
    completedAt: Date.now(),
  }
}
