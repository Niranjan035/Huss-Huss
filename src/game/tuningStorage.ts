import { DEFAULT_TUNING } from './SliceDetectionService'
import type { SliceTuning } from './types'

const STORAGE_KEY = 'huss-huss-huss:tuning'

export function loadTuning(): SliceTuning {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_TUNING }
    const parsed = JSON.parse(raw) as Partial<SliceTuning>
    return sanitizeTuning({ ...DEFAULT_TUNING, ...parsed })
  } catch {
    return { ...DEFAULT_TUNING }
  }
}

export function saveTuning(tuning: SliceTuning): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tuning))
  } catch {
    // Storage can be unavailable; the round still works.
  }
}

export function sanitizeTuning(tuning: SliceTuning): SliceTuning {
  return {
    ...DEFAULT_TUNING,
    minSwipeSpeed: clamp(tuning.minSwipeSpeed, 0.2, 2),
    tipRadius: clamp(tuning.tipRadius, 0.035, 0.14),
    historyMs: clamp(tuning.historyMs, 70, 200),
    smoothingMs: clamp(tuning.smoothingMs, 6, 60),
    missingGraceMs: clamp(tuning.missingGraceMs, 250, 900),
    comboGraceMs: clamp(tuning.comboGraceMs, 600, 2200),
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}
