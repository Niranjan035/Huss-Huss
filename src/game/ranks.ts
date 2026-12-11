export interface RankInfo {
  id: string
  name: string
  min: number
  max: number | null
  emoji: string
  headline: string
  tagline: string
  accent: string
}

export const RANKS: RankInfo[] = [
  {
    id: 'noob',
    name: 'HUSS NOOB',
    min: 0,
    max: 10,
    emoji: '🧍',
    headline: 'RESPECTFULLY… WHAT WAS THAT? 💀',
    tagline: 'The hands were hand-ing. Barely.',
    accent: '#a3a3ad',
  },
  {
    id: 'apprentice',
    name: 'HUSS APPRENTICE',
    min: 11,
    max: 20,
    emoji: '🐣',
    headline: 'A HUSS HAS BEEN SPOTTED',
    tagline: "You've got the spirit. The hands need cardio.",
    accent: '#fbbf24',
  },
  {
    id: 'enjoyer',
    name: 'HUSS ENJOYER',
    min: 21,
    max: 35,
    emoji: '😎',
    headline: 'CERTIFIED HUSS ENJOYER',
    tagline: "You didn't come to watch. You came to HUSS.",
    accent: '#38bdf8',
  },
  {
    id: 'master',
    name: 'HUSS MASTER',
    min: 36,
    max: 50,
    emoji: '💀',
    headline: 'YOU ARE A HUSS MACHINE 💀',
    tagline: 'The 6-7 gods are taking notes.',
    accent: '#d8ff3e',
  },
  {
    id: 'legend',
    name: 'HUSS LEGEND',
    min: 51,
    max: 75,
    emoji: '⚡',
    headline: 'THE HUSS FLOWS THROUGH YOU ⚡',
    tagline: "This is no longer a game. It's a lifestyle.",
    accent: '#ff3f8e',
  },
  {
    id: 'final-boss',
    name: 'HUSS FINAL BOSS',
    min: 76,
    max: null,
    emoji: '👑',
    headline: 'HUSS FINAL BOSS. TOUCH GRASS. 👑',
    tagline: "Scientists are calling this 'unnecessary HUSS'.",
    accent: '#c084fc',
  },
]

export function rankForScore(score: number): RankInfo {
  return RANKS.find((rank) => score >= rank.min && (rank.max === null || score <= rank.max)) ?? RANKS[0]
}

export function nextRankForScore(score: number): RankInfo | null {
  const current = rankForScore(score)
  const index = RANKS.findIndex((rank) => rank.id === current.id)
  return RANKS[index + 1] ?? null
}

export function nextRankDistance(score: number): number {
  const next = nextRankForScore(score)
  return next ? Math.max(0, next.min - score) : 0
}
