import { MIN_SLICE_CONFIDENCE, SliceDetectionService } from './SliceDetectionService'
import type {
  BladeSegment,
  GameplayEvent,
  GameResults,
  HandLabel,
  HandObservation,
  ObjectShape,
  ObjectVariant,
  Particle,
  RenderFragment,
  RenderObject,
  RenderParticle,
  RenderState,
  SliceEvent,
  SliceFragment,
  SliceObject,
  SliceTuning,
  TrailPoint,
  TrackedHand,
  Viewport,
} from './types'
import { buildResults } from './results'

export interface EngineSnapshot {
  score: number
  combo: number
  bestCombo: number
  multiplier: number
  slicesByHand: Record<HandLabel, number>
  bonusCount: number
  doublePoints: boolean
  slowMotion: boolean
  elapsedMs: number
}

export interface EngineOptions {
  /** Disabled by tests that place their own objects. */
  autoSpawn?: boolean
  rng?: () => number
}

export interface SpawnOptions {
  x: number
  y: number
  vx?: number
  vy?: number
  gravity?: number
  radius?: number
  bonus?: boolean
  variant?: ObjectVariant
  kind?: string
  shape?: ObjectShape
  color?: string
  accent?: string
  bornAt?: number
  rotation?: number
  spin?: number
  basePoints?: number
}

interface PaletteEntry {
  kind: string
  shape: ObjectShape
  color: string
  accent: string
}

interface VariantSpec {
  kind: string
  shape: ObjectShape
  color: string
  accent: string
  points: number
}

const PALETTE: PaletteEntry[] = [
  { kind: 'LIME', shape: 'circle', color: '#d8ff3e', accent: '#6d8a00' },
  { kind: 'BERRY', shape: 'circle', color: '#ff3f8e', accent: '#8c0d3e' },
  { kind: 'ORANGE', shape: 'circle', color: '#ff8a2a', accent: '#a63f00' },
  { kind: 'PLUM', shape: 'hex', color: '#c084fc', accent: '#6b21a8' },
  { kind: 'KIWI', shape: 'diamond', color: '#38bdf8', accent: '#075985' },
  { kind: 'MELON', shape: 'ring', color: '#34d399', accent: '#065f46' },
  { kind: 'MANGO', shape: 'hex', color: '#fbbf24', accent: '#b45309' },
]

const VARIANT_SPECS: Record<ObjectVariant, VariantSpec> = {
  fruit: { kind: 'HUSS', shape: 'circle', color: '#d8ff3e', accent: '#6d8a00', points: 1 },
  golden: { kind: 'GOLDEN HUSS', shape: 'star', color: '#ffe066', accent: '#b45309', points: 5 },
  rainbow: { kind: 'RAINBOW HUSS', shape: 'ring', color: '#c084fc', accent: '#38bdf8', points: 10 },
  duck: { kind: 'RUBBER DUCK', shape: 'circle', color: '#fde047', accent: '#f59e0b', points: 2 },
  chicken: { kind: 'TINY CHICKEN', shape: 'circle', color: '#fff7d6', accent: '#f97316', points: 3 },
  sunglasses: { kind: 'FLYING SHADES', shape: 'hex', color: '#111827', accent: '#38bdf8', points: 2 },
  meme: { kind: 'MEME FACE', shape: 'circle', color: '#fbbf24', accent: '#b45309', points: 4 },
  star: { kind: 'SPINNING STAR', shape: 'star', color: '#fef08a', accent: '#f59e0b', points: 3 },
}

const FUNNY_VARIANTS: ObjectVariant[] = [
  'duck',
  'chicken',
  'sunglasses',
  'meme',
  'star',
]

const RAINBOW_COLORS = [
  '#ff3f8e',
  '#ff8a2a',
  '#fde047',
  '#34d399',
  '#38bdf8',
  '#c084fc',
]

const TRAIL_LIFE_MS = 240
const MAX_TRAIL_POINTS = 28
/** Beginner-friendly cap: a handful of calm objects, never a wall of them. */
const MAX_ACTIVE_OBJECTS = 5
/** Events may briefly push past the cap, but only a little. */
const MAX_EVENT_OBJECTS = 7
const MAX_PARTICLES = 260
/** Extra collision slack, as a fraction of stage height. */
const HIT_FORGIVENESS = 0.014
const STREAK_GRACE_FALLBACK_MS = 1100
const FIRST_SPAWN_DELAY_MS = 750
const DOUBLE_POINTS_MS = 8_000
const SLOW_MOTION_MS = 6_000
/** Objects move at 52% speed while slow motion is active. */
const SLOW_MOTION_FACTOR = 0.52
const FIRST_EVENT_MIN_MS = 11_000
const FIRST_EVENT_MAX_MS = 17_000
const EVENT_GAP_MIN_MS = 15_000
const EVENT_GAP_MAX_MS = 24_000

export function comboMultiplier(combo: number): number {
  if (combo >= 10) return 5
  if (combo >= 5) return 3
  if (combo >= 3) return 2
  return 1
}

export function segmentHitsCircle(
  segment: BladeSegment,
  centerX: number,
  centerY: number,
  radius: number,
  viewport: Viewport | null,
): boolean {
  const width = viewport?.stageWidth ?? 1
  const height = viewport?.stageHeight ?? 1
  const pixelRadius = radius * height
  const distance = distanceToSegment(
    centerX * width,
    centerY * height,
    segment.x1 * width,
    segment.y1 * height,
    segment.x2 * width,
    segment.y2 * height,
  )
  return distance <= pixelRadius
}

export class GameEngine {
  private detector: SliceDetectionService
  private tuning: SliceTuning
  private rng: () => number
  private autoSpawn: boolean

  private score = 0
  private combo = 0
  private bestCombo = 0
  private slicesByHand: Record<HandLabel, number> = { Left: 0, Right: 0 }
  private bonusCount = 0
  private lastSliceAt = 0
  private startedAt = 0
  private durationMs = 30_000
  private running = false
  private pausedAt = 0
  private currentTimestamp = 0

  private objects: SliceObject[] = []
  private fragments: SliceFragment[] = []
  private particles: Particle[] = []
  private nextObjectId = 0
  private nextSpawnAt = 0

  private doubleUntil = 0
  private slowUntil = 0
  private lastTimeShiftAt = 0
  private nextEventAt = 0
  private nextEventId = 0
  private pendingEvents: GameplayEvent[] = []

  private visualTrails: Partial<Record<HandLabel, TrailPoint[]>> = {}
  private tips: Partial<Record<HandLabel, { x: number; y: number; speed: number }>> = {}
  private tipSeenAt: Partial<Record<HandLabel, number>> = {}

  constructor(tuning: Partial<SliceTuning> = {}, options: EngineOptions = {}) {
    this.detector = new SliceDetectionService(tuning)
    this.tuning = this.detector.getTuning()
    this.autoSpawn = options.autoSpawn ?? true
    this.rng = options.rng ?? Math.random
  }

  setTuning(tuning: Partial<SliceTuning>): void {
    this.detector.setTuning(tuning)
    this.tuning = this.detector.getTuning()
  }

  getTuning(): SliceTuning {
    return this.detector.getTuning()
  }

  start(now: number, durationMs = this.durationMs): void {
    this.score = 0
    this.combo = 0
    this.bestCombo = 0
    this.slicesByHand = { Left: 0, Right: 0 }
    this.bonusCount = 0
    this.lastSliceAt = 0
    this.startedAt = now
    this.durationMs = Math.max(5_000, durationMs)
    this.running = true
    this.pausedAt = 0
    this.currentTimestamp = now
    this.objects = []
    this.fragments = []
    this.particles = []
    this.nextObjectId = 0
    this.nextSpawnAt = now + FIRST_SPAWN_DELAY_MS
    this.doubleUntil = 0
    this.slowUntil = 0
    this.lastTimeShiftAt = now
    this.nextEventAt = now + FIRST_EVENT_MIN_MS + this.rng() * (FIRST_EVENT_MAX_MS - FIRST_EVENT_MIN_MS)
    this.nextEventId = 0
    this.pendingEvents = []
    this.visualTrails = {}
    this.tips = {}
    this.tipSeenAt = {}
    this.detector.reset()
  }

  stop(): void {
    this.running = false
    this.pausedAt = 0
    this.objects = []
    this.fragments = []
    this.particles = []
    this.pendingEvents = []
    this.doubleUntil = 0
    this.slowUntil = 0
    this.lastTimeShiftAt = 0
    this.nextEventAt = 0
    this.visualTrails = {}
    this.tips = {}
    this.tipSeenAt = {}
    this.detector.reset()
  }

  pause(now: number): void {
    if (!this.running || this.pausedAt > 0) return
    this.pausedAt = now
  }

  resume(now: number): void {
    if (!this.running || this.pausedAt <= 0) return
    const delta = Math.max(0, now - this.pausedAt)
    this.pausedAt = 0
    if (delta === 0) return

    this.startedAt += delta
    this.lastSliceAt += delta
    this.nextSpawnAt += delta
    this.doubleUntil += delta
    this.slowUntil += delta
    this.lastTimeShiftAt += delta
    this.nextEventAt += delta
    for (const object of this.objects) object.bornAt += delta
    for (const fragment of this.fragments) fragment.bornAt += delta
    for (const particle of this.particles) particle.bornAt += delta
    for (const label of ['Left', 'Right'] as HandLabel[]) {
      const trail = this.visualTrails[label]
      if (trail) for (const point of trail) point.t += delta
      if (this.tipSeenAt[label] !== undefined) {
        this.tipSeenAt[label] = (this.tipSeenAt[label] ?? 0) + delta
      }
    }
  }

  update(
    hands: TrackedHand[],
    timestamp: number,
    viewport: Viewport | null = null,
  ): SliceEvent[] {
    if (!this.running || this.pausedAt > 0) return []
    this.currentTimestamp = timestamp

    const observations: HandObservation[] = hands.map((hand) => {
      const tip = hand.landmarks[8]
      return {
        label: hand.label,
        confidence: hand.confidence,
        palmX: hand.palmX,
        palmY: hand.palmY,
        palmSize: hand.palmSize,
        tipX: tip?.x ?? hand.palmX,
        tipY: tip?.y ?? hand.palmY,
      }
    })

    const blades = this.detector.update(observations, timestamp, viewport)
    for (const blade of blades) {
      this.tips[blade.hand] = { x: blade.x, y: blade.y, speed: blade.speed }
      this.tipSeenAt[blade.hand] = timestamp

      if (blade.segments.length === 0) {
        this.visualTrails[blade.hand] = [
          { x: blade.x, y: blade.y, t: timestamp, speed: 0 },
        ]
      } else {
        const trail = this.visualTrails[blade.hand] ?? []
        trail.push({ x: blade.x, y: blade.y, t: timestamp, speed: blade.speed })
        while (trail.length > 1 && timestamp - trail[0].t > TRAIL_LIFE_MS) {
          trail.shift()
        }
        if (trail.length > MAX_TRAIL_POINTS) {
          trail.splice(0, trail.length - MAX_TRAIL_POINTS)
        }
        this.visualTrails[blade.hand] = trail
      }
    }

    this.applySlowMotion(timestamp)
    this.expireMissingTips(timestamp)
    this.cleanup(timestamp)
    this.maybeSpawn(timestamp)
    this.maybeRandomEvent(timestamp)

    const events: SliceEvent[] = []
    for (const blade of blades) {
      // A shaky/low-confidence track may still draw a blade, but it should not
      // award points or fire audio.
      if (blade.confidence < MIN_SLICE_CONFIDENCE) continue

      const swipeSegments = blade.segments.filter(
        (segment) => segment.speed >= this.tuning.minSwipeSpeed,
      )
      if (swipeSegments.length === 0) continue

      for (const object of [...this.objects]) {
        const position = objectPosition(object, timestamp)
        const hit = swipeSegments.some((segment) =>
          segmentHitsCircle(
            segment,
            position.x,
            position.y,
            object.radius + this.tuning.tipRadius + HIT_FORGIVENESS,
            viewport,
          ),
        )
        if (!hit) continue

        events.push(
          this.sliceObject(
            object,
            blade.hand,
            timestamp,
            swipeSegments,
            viewport,
          ),
        )
      }
    }

    return events
  }

  /** Places an object directly. Used by tests and by the spawn scheduler. */
  spawnObject(options: SpawnOptions): SliceObject {
    const variant = options.variant ?? (options.bonus ? 'golden' : 'fruit')
    const spec = VARIANT_SPECS[variant]
    const palette = variant === 'fruit' ? this.pickPalette() : null
    const bonus =
      options.bonus ?? (variant === 'golden' || variant === 'rainbow')
    const object: SliceObject = {
      id: ++this.nextObjectId,
      kind: options.kind ?? palette?.kind ?? spec.kind,
      variant,
      shape: options.shape ?? palette?.shape ?? spec.shape,
      color: options.color ?? palette?.color ?? spec.color,
      accent: options.accent ?? palette?.accent ?? spec.accent,
      x0: options.x,
      y0: options.y,
      vx: options.vx ?? 0,
      vy: options.vy ?? 0,
      gravity: options.gravity ?? 0,
      // Roughly 40% larger than the original build: easy to read and slice.
      radius: options.radius ?? (bonus ? 0.078 : 0.068),
      bornAt: options.bornAt ?? this.currentTimestamp,
      rotation: options.rotation ?? this.rng() * Math.PI * 2,
      spin: options.spin ?? (this.rng() - 0.5) * 1.8,
      bonus,
      basePoints:
        options.basePoints ??
        (variant === 'golden'
          ? 5
          : variant === 'rainbow'
            ? 10
            : spec.points),
    }
    this.objects.push(object)
    return object
  }

  /** Hands queued announcements (random events, rainbow hits) to the session. */
  drainEvents(): GameplayEvent[] {
    if (this.pendingEvents.length === 0) return []
    const events = this.pendingEvents
    this.pendingEvents = []
    return events
  }

  /** Expires the visible combo after the player stops slicing. */
  tick(now: number): boolean {
    if (!this.running) return false
    const grace = this.tuning.comboGraceMs || STREAK_GRACE_FALLBACK_MS
    if (this.combo > 0 && this.lastSliceAt > 0 && now - this.lastSliceAt > grace) {
      this.combo = 0
      return true
    }
    return false
  }

  getSnapshot(now: number): EngineSnapshot {
    return {
      score: this.score,
      combo: this.combo,
      bestCombo: this.bestCombo,
      multiplier: comboMultiplier(this.combo),
      slicesByHand: { ...this.slicesByHand },
      bonusCount: this.bonusCount,
      doublePoints: this.doubleUntil > 0 && now <= this.doubleUntil,
      slowMotion: this.slowUntil > 0 && now <= this.slowUntil,
      elapsedMs: this.startedAt > 0 ? Math.max(0, now - this.startedAt) : 0,
    }
  }

  getResults(now: number): GameResults {
    const snapshot = this.getSnapshot(now)
    return buildResults(
      snapshot.score,
      snapshot.bestCombo,
      this.durationMs,
      snapshot.slicesByHand,
      snapshot.bonusCount,
    )
  }

  getRenderState(now: number): RenderState {
    const objects: RenderObject[] = this.objects.map((object) => {
      const position = objectPosition(object, now)
      return {
        id: object.id,
        kind: object.kind,
        variant: object.variant,
        shape: object.shape,
        color: object.color,
        accent: object.accent,
        x: position.x,
        y: position.y,
        radius: object.radius,
        rotation: position.rotation,
        bonus: object.bonus,
      }
    })

    const fragments: RenderFragment[] = this.fragments
      .filter((fragment) => now - fragment.bornAt <= fragment.life * 1000)
      .map((fragment) => {
        const position = fragmentPosition(fragment, now)
        return {
          ...fragment,
          x: position.x,
          y: position.y,
          rotation: position.rotation,
        }
      })

    const particles: RenderParticle[] = this.particles
      .filter((particle) => now - particle.bornAt <= particle.life * 1000)
      .map((particle) => {
        const position = particlePosition(particle, now)
        const age = Math.max(0, (now - particle.bornAt) / (particle.life * 1000))
        return {
          ...particle,
          x: position.x,
          y: position.y,
          rotation: position.rotation,
          alpha: Math.max(0, 1 - age),
        }
      })

    const trails: Partial<Record<HandLabel, TrailPoint[]>> = {}
    const tips: Partial<Record<HandLabel, { x: number; y: number; speed: number; visible: boolean }>> =
      {}

    for (const label of ['Left', 'Right'] as HandLabel[]) {
      const trail = this.visualTrails[label]
      if (trail) {
        trails[label] = trail.filter((point) => now - point.t <= TRAIL_LIFE_MS)
      }

      const tip = this.tips[label]
      const seenAt = this.tipSeenAt[label]
      if (tip && seenAt !== undefined) {
        tips[label] = {
          ...tip,
          visible: now - seenAt <= this.tuning.missingGraceMs,
        }
      }
    }

    return {
      now,
      elapsedMs: this.startedAt > 0 ? Math.max(0, now - this.startedAt) : 0,
      objects,
      fragments,
      particles,
      trails,
      tips,
    }
  }

  private sliceObject(
    object: SliceObject,
    hand: HandLabel,
    timestamp: number,
    segments: BladeSegment[],
    viewport: Viewport | null,
  ): SliceEvent {
    const position = objectPosition(object, timestamp)
    const width = viewport?.stageWidth ?? 1
    const height = viewport?.stageHeight ?? 1

    this.objects = this.objects.filter((entry) => entry !== object)

    const continuing =
      this.lastSliceAt > 0 &&
      timestamp - this.lastSliceAt <=
        (this.tuning.comboGraceMs || STREAK_GRACE_FALLBACK_MS)
    this.combo = continuing ? this.combo + 1 : 1
    this.bestCombo = Math.max(this.bestCombo, this.combo)
    this.lastSliceAt = timestamp

    const multiplier = comboMultiplier(this.combo)
    const doubleActive = this.doubleUntil > 0 && timestamp <= this.doubleUntil
    const eventMultiplier = doubleActive ? 2 : 1
    const points = object.basePoints * multiplier * eventMultiplier
    this.score += points
    this.slicesByHand[hand] += 1
    if (object.bonus) this.bonusCount += 1

    if (object.variant === 'rainbow') {
      this.doubleUntil = Math.max(this.doubleUntil, timestamp + 7_000)
      this.pushEvent(
        'rainbow',
        'RAINBOW HUSS!',
        '+10 BASE · DOUBLE POINTS',
        timestamp,
        7_000,
      )
    }

    const hitSegment = [...segments]
      .reverse()
      .find((segment) =>
        segmentHitsCircle(
          segment,
          position.x,
          position.y,
          object.radius + this.tuning.tipRadius + HIT_FORGIVENESS,
          viewport,
        ),
      )
    const sliceAngle = hitSegment
      ? Math.atan2(
          (hitSegment.y2 - hitSegment.y1) * height,
          (hitSegment.x2 - hitSegment.x1) * width,
        )
      : 0

    this.spawnFragments(object, position.x, position.y, timestamp, sliceAngle)
    this.spawnParticles(object, position, timestamp)

    return {
      hand,
      timestamp,
      score: this.score,
      combo: this.combo,
      bestCombo: this.bestCombo,
      multiplier,
      points,
      bonus: object.bonus,
      variant: object.variant,
      objectKind: object.kind,
      color: object.color,
      x: position.x,
      y: position.y,
      sliceAngle,
    }
  }

  private spawnFragments(
    object: SliceObject,
    x: number,
    y: number,
    timestamp: number,
    sliceAngle: number,
  ): void {
    const normalX = -Math.sin(sliceAngle)
    const normalY = Math.cos(sliceAngle)
    const age = Math.max(0, (timestamp - object.bornAt) / 1000)
    const objectVy = object.vy + object.gravity * age
    const eject = 0.2 + this.rng() * 0.14

    for (const side of [-1, 1] as const) {
      this.fragments.push({
        id: ++this.nextObjectId,
        shape: object.shape,
        color: object.color,
        accent: object.accent,
        x0: x,
        y0: y,
        vx: object.vx + normalX * eject * side,
        vy: objectVy + normalY * eject * side,
        gravity: object.gravity,
        radius: object.radius,
        rotation: object.rotation + age * object.spin,
        spin: object.spin + side * (0.7 + this.rng()),
        bornAt: timestamp,
        life: 0.62,
        sliceAngle,
        side,
      })
    }
  }

  private spawnParticles(
    object: SliceObject,
    position: { x: number; y: number },
    timestamp: number,
  ): void {
    const golden = object.variant === 'golden'
    const rainbow = object.variant === 'rainbow'
    const funny = FUNNY_VARIANTS.includes(object.variant)
    const count = rainbow ? 30 : golden ? 26 : funny ? 16 : 11
    const colors = rainbow
      ? RAINBOW_COLORS
      : [object.color, object.accent, '#ffffff']

    for (let index = 0; index < count; index += 1) {
      const angle = this.rng() * Math.PI * 2
      const speed = 0.12 + this.rng() * (rainbow ? 0.7 : 0.5)
      this.particles.push({
        id: ++this.nextObjectId,
        x0: position.x,
        y0: position.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.1,
        gravity: 1.35,
        bornAt: timestamp,
        life: 0.35 + this.rng() * 0.35,
        size:
          (golden || rainbow ? 0.006 : 0.004) +
          this.rng() * (golden || rainbow ? 0.01 : 0.008),
        color: colors[index % colors.length],
        spin: (this.rng() - 0.5) * 12,
        rotation: this.rng() * Math.PI * 2,
      })
    }

    // Keep the canvas cheap even during a frantic golden rain.
    if (this.particles.length > MAX_PARTICLES) {
      this.particles.splice(0, this.particles.length - MAX_PARTICLES)
    }
  }

  private maybeSpawn(timestamp: number): void {
    if (!this.autoSpawn) return
    const progress = clamp(
      (timestamp - this.startedAt) / Math.max(1, this.durationMs),
      0,
      1,
    )
    // Beginner mode starts with one calm object at a time and only slowly
    // opens up to short two-object waves.
    const maxActive = Math.min(MAX_ACTIVE_OBJECTS, 3 + Math.round(progress * 2))

    let guard = 0
    while (timestamp >= this.nextSpawnAt && guard < 4) {
      if (this.objects.length < maxActive) {
        this.spawnWave(timestamp, progress, maxActive)
      }
      this.nextSpawnAt += this.spawnInterval(progress)
      guard += 1
    }

    if (this.nextSpawnAt < timestamp) {
      this.nextSpawnAt = timestamp + this.spawnInterval(progress)
    }
  }

  private spawnInterval(progress: number): number {
    // Comfortable 1.3–1.9s gaps early, easing to roughly 0.8–1.1s late.
    const base = lerp(1_600, 900, progress)
    return base * (0.82 + this.rng() * 0.36)
  }

  private spawnWave(timestamp: number, progress: number, maxActive: number): void {
    const secondChance = progress > 0.45 ? 0.18 + progress * 0.22 : 0
    const count =
      this.rng() < secondChance && this.objects.length + 1 < maxActive ? 2 : 1
    for (let index = 0; index < count; index += 1) {
      this.spawnRandom(timestamp, progress)
    }
  }

  private spawnRandom(timestamp: number, progress: number): void {
    const variant = this.pickVariant(progress)
    const spec = VARIANT_SPECS[variant]
    const palette = variant === 'fruit' ? this.pickPalette() : null
    const bonus = variant === 'golden' || variant === 'rainbow'
    // Only a gentle ramp so difficulty never jumps between waves. Surprise
    // objects drift a little slower so they stay sliceable.
    const variantScale =
      variant === 'rainbow' ? 0.8 : variant === 'golden' ? 0.88 : 1
    const speedScale = (0.92 + progress * 0.24) * variantScale
    const lane = this.rng()

    let x: number
    let y: number
    let vx: number
    let vy: number
    let gravity: number

    if (lane < 0.75) {
      // Centre arc: starts fully inside the frame, rises, and hangs where the
      // hands naturally live.
      x = clamp(0.5 + (this.rng() - 0.5) * 0.5, 0.24, 0.76)
      y = 0.93
      vx = (0.5 - x) * (0.22 + this.rng() * 0.16) + (this.rng() - 0.5) * 0.05
      vy = -(0.98 + this.rng() * 0.22) * speedScale
      gravity = 0.9
    } else if (lane < 0.92) {
      // Side sweep: starts fully inside the frame and glides across the centre.
      const fromLeft = this.rng() < 0.5
      x = fromLeft ? 0.16 : 0.84
      vx = (fromLeft ? 1 : -1) * (0.18 + this.rng() * 0.1) * speedScale
      vy = -(0.52 + this.rng() * 0.22) * speedScale
      y = 0.58 + this.rng() * 0.22
      gravity = 0.55
    } else {
      // Overhead drift: floats down into the play area instead of past it.
      x = 0.3 + this.rng() * 0.4
      y = 0.1
      vx = (this.rng() - 0.5) * 0.12
      vy = (0.22 + this.rng() * 0.14) * speedScale
      gravity = 0.2
    }

    this.spawnObject({
      x,
      y,
      vx,
      vy,
      gravity,
      variant,
      bonus,
      kind: palette?.kind ?? spec.kind,
      shape: palette?.shape ?? spec.shape,
      color: palette?.color ?? spec.color,
      accent: palette?.accent ?? spec.accent,
      basePoints: spec.points,
      bornAt: timestamp,
    })
  }

  private pickVariant(progress: number): ObjectVariant {
    const roll = this.rng()
    if (progress > 0.12 && roll < 0.02) return 'rainbow'
    if (roll < 0.09) return 'golden'
    if (roll < 0.2) {
      return FUNNY_VARIANTS[Math.floor(this.rng() * FUNNY_VARIANTS.length) % FUNNY_VARIANTS.length]
    }
    return 'fruit'
  }

  /** Random events are rare: roughly one or two per 30-second round. */
  private maybeRandomEvent(timestamp: number): void {
    if (this.nextEventAt <= 0 || timestamp < this.nextEventAt) return

    const progress = clamp(
      (timestamp - this.startedAt) / Math.max(1, this.durationMs),
      0,
      1,
    )
    const reschedule = () => {
      this.nextEventAt =
        timestamp +
        EVENT_GAP_MIN_MS +
        this.rng() * (EVENT_GAP_MAX_MS - EVENT_GAP_MIN_MS)
    }

    // Never open a new event in the final seconds; let the round land.
    if (progress >= 0.9) {
      reschedule()
      return
    }

    const roll = this.rng()
    if (roll < 0.3) {
      this.doubleUntil = Math.max(this.doubleUntil, timestamp + DOUBLE_POINTS_MS)
      this.pushEvent(
        'double',
        'DOUBLE POINTS',
        '8 SECONDS · EVERY HUSS COUNTS TWICE',
        timestamp,
        DOUBLE_POINTS_MS,
      )
    } else if (roll < 0.55) {
      this.slowUntil = Math.max(this.slowUntil, timestamp + SLOW_MOTION_MS)
      this.lastTimeShiftAt = timestamp
      this.pushEvent(
        'slow',
        'SLOW MOTION',
        'EASY MODE ENGAGED',
        timestamp,
        SLOW_MOTION_MS,
      )
    } else if (roll < 0.8) {
      this.spawnGoldenRain(timestamp)
    } else {
      this.spawnFrenzy(timestamp, progress)
    }

    reschedule()
  }

  private spawnGoldenRain(timestamp: number): void {
    const slots = Math.min(3, Math.max(1, MAX_EVENT_OBJECTS - this.objects.length))
    for (let index = 0; index < slots; index += 1) {
      const spread = slots === 1 ? 0.5 : 0.24 + (index / (slots - 1)) * 0.52
      this.spawnObject({
        x: clamp(spread + (this.rng() - 0.5) * 0.08, 0.18, 0.82),
        y: 0.08 + this.rng() * 0.05,
        vx: (this.rng() - 0.5) * 0.08,
        vy: 0.06 + this.rng() * 0.06,
        gravity: 0.05,
        variant: 'golden',
        bornAt: timestamp,
        spin: (this.rng() - 0.5) * 2.4,
      })
    }
    this.pushEvent(
      'golden-rain',
      'GOLDEN RAIN',
      `${slots} GOLDEN HUSS INCOMING`,
      timestamp,
      3_000,
    )
  }

  private spawnFrenzy(timestamp: number, progress: number): void {
    const slots = Math.min(4, Math.max(1, MAX_EVENT_OBJECTS - this.objects.length))
    for (let index = 0; index < slots; index += 1) {
      this.spawnRandom(timestamp, progress)
    }
    this.pushEvent(
      'frenzy',
      'HUSS FRENZY',
      `${slots} EXTRA OBJECTS`,
      timestamp,
      3_000,
    )
  }

  private applySlowMotion(timestamp: number): void {
    const delta = timestamp - this.lastTimeShiftAt
    if (delta <= 0) {
      this.lastTimeShiftAt = timestamp
      return
    }
    if (this.slowUntil > 0 && timestamp <= this.slowUntil) {
      // Re-anchor each object so it advances through only 52% of real time.
      const shift = delta * SLOW_MOTION_FACTOR
      for (const object of this.objects) object.bornAt += shift
    }
    this.lastTimeShiftAt = timestamp
  }

  private pushEvent(
    type: GameplayEvent['type'],
    title: string,
    detail: string,
    at: number,
    durationMs: number,
  ): void {
    this.pendingEvents.push({
      id: ++this.nextEventId,
      type,
      title,
      detail,
      at,
      durationMs,
    })
  }

  private pickPalette(): PaletteEntry {
    return PALETTE[Math.floor(this.rng() * PALETTE.length) % PALETTE.length]
  }

  private cleanup(timestamp: number): void {
    this.objects = this.objects.filter((object) => {
      const age = Math.max(0, (timestamp - object.bornAt) / 1000)
      const position = objectPosition(object, timestamp)
      return (
        age < 10 &&
        position.y < 1.4 &&
        position.x > -0.5 &&
        position.x < 1.5
      )
    })
    this.fragments = this.fragments.filter(
      (fragment) => timestamp - fragment.bornAt <= fragment.life * 1000,
    )
    this.particles = this.particles.filter(
      (particle) => timestamp - particle.bornAt <= particle.life * 1000,
    )
  }

  private expireMissingTips(timestamp: number): void {
    for (const label of ['Left', 'Right'] as HandLabel[]) {
      const seenAt = this.tipSeenAt[label]
      if (seenAt === undefined) continue
      if (timestamp - seenAt > this.tuning.missingGraceMs) {
        delete this.tips[label]
        delete this.tipSeenAt[label]
        delete this.visualTrails[label]
      }
    }
  }
}

function objectPosition(
  object: SliceObject,
  now: number,
): { x: number; y: number; rotation: number } {
  const age = Math.max(0, (now - object.bornAt) / 1000)
  return {
    x: object.x0 + object.vx * age,
    y: object.y0 + object.vy * age + 0.5 * object.gravity * age * age,
    rotation: object.rotation + object.spin * age,
  }
}

function fragmentPosition(
  fragment: SliceFragment,
  now: number,
): { x: number; y: number; rotation: number } {
  const age = Math.max(0, (now - fragment.bornAt) / 1000)
  return {
    x: fragment.x0 + fragment.vx * age,
    y: fragment.y0 + fragment.vy * age + 0.5 * fragment.gravity * age * age,
    rotation: fragment.rotation + fragment.spin * age,
  }
}

function particlePosition(
  particle: Particle,
  now: number,
): { x: number; y: number; rotation: number } {
  const age = Math.max(0, (now - particle.bornAt) / 1000)
  return {
    x: particle.x0 + particle.vx * age,
    y: particle.y0 + particle.vy * age + 0.5 * particle.gravity * age * age,
    rotation: particle.rotation + particle.spin * age,
  }
}

function distanceToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const lengthSquared = dx * dx + dy * dy
  let t = lengthSquared > 0 ? ((px - x1) * dx + (py - y1) * dy) / lengthSquared : 0
  t = Math.min(1, Math.max(0, t))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
