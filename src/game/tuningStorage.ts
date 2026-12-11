import { DEFAULT_TUNING } from './GestureDetectionService'
import type { GestureTuning } from './types'

const STORAGE_KEY = 'huss-huss-huss:tuning'

export function loadTuning(): GestureTuning {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_TUNING }
    const parsed = JSON.parse(raw) as Partial<GestureTuning>
    return sanitizeTuning({ ...DEFAULT_TUNING, ...parsed })
  } catch {
    return { ...DEFAULT_TUNING }
  }
}

export function saveTuning(tuning: GestureTuning): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tuning))
  } catch {
    // Storage can be unavailable; the round still works.
  }
}

export function sanitizeTuning(tuning: GestureTuning): GestureTuning {
  return {
    ...DEFAULT_TUNING,
    minAmplitude: clamp(tuning.minAmplitude, 0.02, 0.12),
    reversalRatio: clamp(tuning.reversalRatio, 0.2, 0.7),
    minCycleMs: clamp(tuning.minCycleMs, 110, 420),
    minStrokeMs: clamp(tuning.minStrokeMs, 40, 200),
    smoothingMs: clamp(tuning.smoothingMs, 20, 120),
    missingGraceMs: clamp(tuning.missingGraceMs, 200, 900),
    requireAlternation: Boolean(tuning.requireAlternation),
    alternationWindowMs: clamp(tuning.alternationWindowMs, 300, 1600),
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}
