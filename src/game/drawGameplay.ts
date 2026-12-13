import { clearOverlay, drawHandSkeleton, prepareOverlay } from './drawHands'
import type {
  HandLabel,
  ObjectShape,
  ObjectVariant,
  RenderFragment,
  RenderObject,
  RenderParticle,
  RenderState,
  TrailPoint,
  TrackedHand,
} from './types'

const TRAIL_LIFE_MS = 240

const reducedMotionQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null

function prefersReducedMotion(): boolean {
  return reducedMotionQuery?.matches ?? false
}

const TRAIL_COLORS: Record<HandLabel, { rgb: string; core: string }> = {
  Left: { rgb: '216, 255, 62', core: '#f7ffd9' },
  Right: { rgb: '255, 63, 142', core: '#ffe3f1' },
}

export function drawGameplayFrame(
  canvas: HTMLCanvasElement,
  state: RenderState,
  hands: TrackedHand[],
  videoWidth: number,
  videoHeight: number,
): void {
  const overlay = prepareOverlay(canvas)
  if (!overlay) return

  const { context, cssWidth, cssHeight } = overlay
  clearOverlay(overlay)

  const reducedMotion = prefersReducedMotion()

  drawHandSkeleton(
    context,
    hands,
    videoWidth,
    videoHeight,
    cssWidth,
    cssHeight,
    0.32,
  )

  // Auras keep a static ring under reduced motion instead of pulsing/spinning.
  const auraTime = reducedMotion ? 0 : state.now

  for (const object of state.objects) {
    drawObject(context, object, auraTime, cssWidth, cssHeight)
  }
  for (const fragment of state.fragments) {
    drawFragment(context, fragment, state.now, cssWidth, cssHeight)
  }
  // Particles are pure flourish; skipping them keeps the canvas calm for
  // players who ask their system to reduce motion.
  if (!reducedMotion) {
    for (const particle of state.particles) {
      drawParticle(context, particle, cssWidth, cssHeight)
    }
  }

  for (const label of ['Left', 'Right'] as HandLabel[]) {
    const trail = state.trails[label]
    if (trail) drawTrail(context, trail, state.now, label, cssWidth, cssHeight)
    const tip = state.tips[label]
    if (tip?.visible) drawTip(context, tip, label, cssWidth, cssHeight)
  }
}

function drawObject(
  context: CanvasRenderingContext2D,
  object: RenderObject,
  now: number,
  cssWidth: number,
  cssHeight: number,
): void {
  const x = object.x * cssWidth
  const y = object.y * cssHeight
  const radius = Math.max(9, object.radius * cssHeight)

  if (
    x < -radius * 2 ||
    x > cssWidth + radius * 2 ||
    y < -radius * 2 ||
    y > cssHeight + radius * 2
  ) {
    return
  }

  context.save()
  context.translate(x, y)

  if (object.variant === 'golden') {
    drawGoldenAura(context, now, radius)
  } else if (object.variant === 'rainbow') {
    drawRainbowAura(context, now, radius)
  }

  context.rotate(object.rotation)
  if (object.variant === 'rainbow') {
    drawRainbowBody(context, radius)
  } else if (isSticker(object.variant)) {
    drawSticker(context, object.variant, radius)
  } else {
    drawFruitBody(context, object.shape, radius, object.color, object.accent)
  }

  // A soft bright rim keeps every object readable against a busy camera feed.
  if (object.variant !== 'rainbow') {
    context.save()
    traceShape(context, object.shape, radius * 1.01)
    context.lineWidth = Math.max(2, radius * 0.08)
    context.strokeStyle = 'rgba(255, 255, 255, 0.38)'
    context.stroke()
    context.restore()
  }

  context.restore()
}

function drawGoldenAura(
  context: CanvasRenderingContext2D,
  now: number,
  radius: number,
): void {
  const pulse = 1 + Math.sin(now / 130) * 0.08
  context.save()
  context.rotate(now / 900)
  context.globalAlpha = 0.55
  context.strokeStyle = '#ffe066'
  context.lineWidth = Math.max(2, radius * 0.07)
  context.shadowColor = '#ffe066'
  context.shadowBlur = 22
  for (let ray = 0; ray < 10; ray += 1) {
    const angle = (ray / 10) * Math.PI * 2
    context.beginPath()
    context.moveTo(Math.cos(angle) * radius * 1.24, Math.sin(angle) * radius * 1.24)
    context.lineTo(
      Math.cos(angle) * radius * (1.62 * pulse),
      Math.sin(angle) * radius * (1.62 * pulse),
    )
    context.stroke()
  }
  context.restore()

  context.save()
  context.beginPath()
  context.arc(0, 0, radius * 1.14, 0, Math.PI * 2)
  context.strokeStyle = 'rgba(255, 240, 150, 0.6)'
  context.lineWidth = Math.max(1.5, radius * 0.045)
  context.stroke()
  context.restore()
}

function drawRainbowAura(
  context: CanvasRenderingContext2D,
  now: number,
  radius: number,
): void {
  const colors = ['#ff3f8e', '#ff8a2a', '#fde047', '#34d399', '#38bdf8', '#c084fc']
  context.save()
  context.rotate(now / 700)
  context.globalAlpha = 0.85
  context.lineWidth = Math.max(2, radius * 0.09)
  context.shadowColor = '#c084fc'
  context.shadowBlur = 26
  for (let index = 0; index < colors.length; index += 1) {
    const start = (index / colors.length) * Math.PI * 2
    context.beginPath()
    context.arc(0, 0, radius * 1.32, start, start + Math.PI / colors.length - 0.05)
    context.strokeStyle = colors[index]
    context.stroke()
  }
  context.restore()
}

function drawRainbowBody(
  context: CanvasRenderingContext2D,
  radius: number,
): void {
  const colors = ['#ff3f8e', '#ff8a2a', '#fde047', '#34d399', '#38bdf8', '#c084fc']
  context.save()
  context.shadowColor = '#c084fc'
  context.shadowBlur = 24
  context.beginPath()
  context.arc(0, 0, radius * 0.94, 0, Math.PI * 2)
  context.fillStyle = 'rgba(12, 10, 22, 0.85)'
  context.fill()

  for (let index = 0; index < colors.length; index += 1) {
    const start = (index / colors.length) * Math.PI * 2
    context.beginPath()
    context.arc(0, 0, radius * 0.82, start, start + Math.PI / colors.length - 0.04)
    context.strokeStyle = colors[index]
    context.lineWidth = Math.max(3, radius * 0.16)
    context.stroke()
  }

  context.beginPath()
  context.arc(0, 0, radius * 0.38, 0, Math.PI * 2)
  context.fillStyle = '#ffffff'
  context.fill()
  context.restore()
}

function isSticker(variant: ObjectVariant): boolean {
  return (
    variant === 'duck' ||
    variant === 'chicken' ||
    variant === 'sunglasses' ||
    variant === 'meme' ||
    variant === 'star'
  )
}

function drawSticker(
  context: CanvasRenderingContext2D,
  variant: ObjectVariant,
  radius: number,
): void {
  context.save()

  // Dark disc keeps the tiny cartoon readable over any camera frame.
  context.beginPath()
  context.arc(0, 0, radius, 0, Math.PI * 2)
  context.fillStyle = 'rgba(10, 10, 16, 0.78)'
  context.fill()
  context.lineWidth = Math.max(2, radius * 0.08)
  context.strokeStyle = 'rgba(255, 255, 255, 0.55)'
  context.stroke()

  const r = radius * 0.66

  switch (variant) {
    case 'duck': {
      context.beginPath()
      context.ellipse(0, r * 0.18, r * 0.62, r * 0.5, 0, 0, Math.PI * 2)
      context.fillStyle = '#fde047'
      context.fill()
      context.beginPath()
      context.arc(r * 0.18, -r * 0.32, r * 0.38, 0, Math.PI * 2)
      context.fill()
      context.beginPath()
      context.moveTo(r * 0.5, -r * 0.34)
      context.lineTo(r * 0.9, -r * 0.24)
      context.lineTo(r * 0.5, -r * 0.14)
      context.closePath()
      context.fillStyle = '#f97316'
      context.fill()
      context.beginPath()
      context.arc(r * 0.24, -r * 0.4, r * 0.07, 0, Math.PI * 2)
      context.fillStyle = '#0b0b10'
      context.fill()
      break
    }
    case 'chicken': {
      context.beginPath()
      context.arc(0, r * 0.12, r * 0.62, 0, Math.PI * 2)
      context.fillStyle = '#fff7d6'
      context.fill()
      context.beginPath()
      context.arc(r * 0.1, -r * 0.38, r * 0.36, 0, Math.PI * 2)
      context.fill()
      context.fillStyle = '#ef4444'
      for (const offset of [-0.18, 0, 0.18]) {
        context.beginPath()
        context.arc(r * offset, -r * 0.72, r * 0.13, 0, Math.PI * 2)
        context.fill()
      }
      context.beginPath()
      context.moveTo(r * 0.42, -r * 0.4)
      context.lineTo(r * 0.78, -r * 0.3)
      context.lineTo(r * 0.42, -r * 0.2)
      context.closePath()
      context.fillStyle = '#f97316'
      context.fill()
      context.beginPath()
      context.arc(r * 0.18, -r * 0.44, r * 0.07, 0, Math.PI * 2)
      context.fillStyle = '#0b0b10'
      context.fill()
      break
    }
    case 'sunglasses': {
      context.fillStyle = '#0b0b10'
      context.strokeStyle = '#38bdf8'
      context.lineWidth = Math.max(1.5, r * 0.1)
      for (const side of [-1, 1] as const) {
        context.beginPath()
        context.ellipse(
          side * r * 0.42,
          -r * 0.04,
          r * 0.34,
          r * 0.26,
          0,
          0,
          Math.PI * 2,
        )
        context.fill()
        context.stroke()
        context.beginPath()
        context.moveTo(side * r * 0.62, -r * 0.14)
        context.lineTo(side * r * 0.9, -r * 0.24)
        context.stroke()
      }
      context.beginPath()
      context.moveTo(-r * 0.12, -r * 0.08)
      context.lineTo(r * 0.12, -r * 0.08)
      context.stroke()

      context.strokeStyle = 'rgba(255, 255, 255, 0.7)'
      context.lineWidth = Math.max(1, r * 0.06)
      context.beginPath()
      context.moveTo(-r * 0.62, -r * 0.16)
      context.lineTo(-r * 0.42, -r * 0.22)
      context.moveTo(r * 0.22, -r * 0.16)
      context.lineTo(r * 0.42, -r * 0.22)
      context.stroke()
      break
    }
    case 'meme': {
      context.beginPath()
      context.arc(0, 0, r * 0.86, 0, Math.PI * 2)
      context.fillStyle = '#fbbf24'
      context.fill()
      context.fillStyle = '#0b0b10'
      context.beginPath()
      context.ellipse(-r * 0.28, -r * 0.2, r * 0.1, r * 0.16, 0, 0, Math.PI * 2)
      context.ellipse(r * 0.28, -r * 0.2, r * 0.1, r * 0.16, 0, 0, Math.PI * 2)
      context.fill()
      context.beginPath()
      context.ellipse(0, r * 0.25, r * 0.34, r * 0.26, 0, 0, Math.PI * 2)
      context.fill()
      context.fillStyle = '#ffffff'
      context.fillRect(-r * 0.26, r * 0.06, r * 0.52, r * 0.09)
      context.fillStyle = '#ef4444'
      context.beginPath()
      context.ellipse(0, r * 0.4, r * 0.16, r * 0.1, 0, 0, Math.PI * 2)
      context.fill()
      break
    }
    case 'star': {
      context.beginPath()
      for (let index = 0; index < 10; index += 1) {
        const angle = (index / 10) * Math.PI * 2 - Math.PI / 2
        const length = index % 2 === 0 ? r : r * 0.46
        const px = Math.cos(angle) * length
        const py = Math.sin(angle) * length
        if (index === 0) context.moveTo(px, py)
        else context.lineTo(px, py)
      }
      context.closePath()
      context.fillStyle = '#fef08a'
      context.fill()
      context.strokeStyle = '#f59e0b'
      context.lineWidth = Math.max(1.5, r * 0.08)
      context.stroke()
      context.fillStyle = '#0b0b10'
      context.beginPath()
      context.arc(-r * 0.18, -r * 0.06, r * 0.06, 0, Math.PI * 2)
      context.arc(r * 0.18, -r * 0.06, r * 0.06, 0, Math.PI * 2)
      context.fill()
      context.strokeStyle = '#0b0b10'
      context.lineWidth = Math.max(1.5, r * 0.06)
      context.beginPath()
      context.arc(0, r * 0.02, r * 0.2, 0.15, Math.PI - 0.15)
      context.stroke()
      break
    }
    default:
      break
  }

  context.restore()
}

function drawFragment(
  context: CanvasRenderingContext2D,
  fragment: RenderFragment,
  now: number,
  cssWidth: number,
  cssHeight: number,
): void {
  const age = (now - fragment.bornAt) / (fragment.life * 1000)
  if (age < 0 || age > 1) return

  const alpha = 1 - age
  const radius = Math.max(9, fragment.radius * cssHeight)
  const x = fragment.x * cssWidth
  const y = fragment.y * cssHeight
  const normalX = -Math.sin(fragment.sliceAngle)
  const normalY = Math.cos(fragment.sliceAngle)
  const offset = radius * 0.9 * easeOut(age)

  context.save()
  context.globalAlpha = alpha
  context.translate(x, y)
  context.rotate(fragment.sliceAngle)
  context.beginPath()
  context.rect(
    -radius * 2.4,
    fragment.side < 0 ? -radius * 2.4 : 0,
    radius * 4.8,
    radius * 2.4,
  )
  context.clip()
  context.rotate(-fragment.sliceAngle)
  context.translate(normalX * offset * fragment.side, normalY * offset * fragment.side)
  context.rotate(fragment.rotation)
  drawFruitBody(context, fragment.shape, radius, fragment.color, fragment.accent)
  context.restore()
}

function drawFruitBody(
  context: CanvasRenderingContext2D,
  shape: ObjectShape,
  radius: number,
  color: string,
  accent: string,
): void {
  context.save()
  context.shadowColor = color
  context.shadowBlur = 18

  traceShape(context, shape, radius)
  const gradient = context.createRadialGradient(
    -radius * 0.34,
    -radius * 0.38,
    radius * 0.1,
    0,
    0,
    radius * 1.15,
  )
  gradient.addColorStop(0, color)
  gradient.addColorStop(0.62, color)
  gradient.addColorStop(1, accent)
  context.fillStyle = gradient
  context.fill()

  context.shadowBlur = 0
  context.lineWidth = Math.max(1.5, radius * 0.07)
  context.strokeStyle = accent
  context.stroke()

  traceShape(context, shape, radius)
  context.clip()
  context.beginPath()
  context.ellipse(
    -radius * 0.32,
    -radius * 0.38,
    radius * 0.28,
    radius * 0.18,
    -0.6,
    0,
    Math.PI * 2,
  )
  context.fillStyle = 'rgba(255, 255, 255, 0.55)'
  context.fill()

  context.beginPath()
  context.arc(radius * 0.18, radius * 0.22, radius * 0.1, 0, Math.PI * 2)
  context.fillStyle = 'rgba(8, 8, 10, 0.22)'
  context.fill()
  context.restore()
}

function traceShape(
  context: CanvasRenderingContext2D,
  shape: ObjectShape,
  radius: number,
): void {
  context.beginPath()
  switch (shape) {
    case 'hex':
      for (let index = 0; index < 6; index += 1) {
        const angle = (index / 6) * Math.PI * 2 + Math.PI / 6
        const x = Math.cos(angle) * radius
        const y = Math.sin(angle) * radius
        if (index === 0) context.moveTo(x, y)
        else context.lineTo(x, y)
      }
      context.closePath()
      break
    case 'diamond':
      context.moveTo(0, -radius)
      context.lineTo(radius * 0.74, 0)
      context.lineTo(0, radius)
      context.lineTo(-radius * 0.74, 0)
      context.closePath()
      break
    case 'star':
      for (let index = 0; index < 10; index += 1) {
        const angle = (index / 10) * Math.PI * 2 - Math.PI / 2
        const length = index % 2 === 0 ? radius : radius * 0.46
        const x = Math.cos(angle) * length
        const y = Math.sin(angle) * length
        if (index === 0) context.moveTo(x, y)
        else context.lineTo(x, y)
      }
      context.closePath()
      break
    case 'ring':
      context.arc(0, 0, radius, 0, Math.PI * 2)
      context.arc(0, 0, radius * 0.58, 0, Math.PI * 2, true)
      break
    case 'circle':
    default:
      context.arc(0, 0, radius, 0, Math.PI * 2)
      break
  }
}

function drawParticle(
  context: CanvasRenderingContext2D,
  particle: RenderParticle,
  cssWidth: number,
  cssHeight: number,
): void {
  const size = Math.max(2, particle.size * cssHeight)
  context.save()
  context.globalAlpha = particle.alpha
  context.translate(particle.x * cssWidth, particle.y * cssHeight)
  context.rotate(particle.rotation)
  context.fillStyle = particle.color
  context.fillRect(-size / 2, -size / 2, size, size * 0.72)
  context.restore()
}

function drawTrail(
  context: CanvasRenderingContext2D,
  trail: TrailPoint[],
  now: number,
  label: HandLabel,
  cssWidth: number,
  cssHeight: number,
): void {
  const points = trail.filter((point) => now - point.t <= TRAIL_LIFE_MS)
  if (points.length < 2) return

  const colors = TRAIL_COLORS[label]
  context.save()
  context.globalCompositeOperation = 'lighter'
  context.lineCap = 'round'
  context.lineJoin = 'round'

  // Wide soft glow.
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]
    const to = points[index]
    const life = 1 - (now - to.t) / TRAIL_LIFE_MS
    if (life <= 0) continue
    const speed = Math.min(1, to.speed / 2.2)
    context.strokeStyle = `rgba(${colors.rgb}, ${0.16 * life})`
    context.lineWidth = 4 + 16 * life * (0.5 + speed)
    context.beginPath()
    context.moveTo(from.x * cssWidth, from.y * cssHeight)
    context.lineTo(to.x * cssWidth, to.y * cssHeight)
    context.stroke()
  }

  // Bright tapered core.
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]
    const to = points[index]
    const life = 1 - (now - to.t) / TRAIL_LIFE_MS
    if (life <= 0) continue
    const speed = Math.min(1, to.speed / 2.2)
    context.strokeStyle = `rgba(${colors.rgb}, ${0.9 * life})`
    context.lineWidth = 1.5 + 5 * life * (0.55 + speed)
    context.shadowColor = `rgb(${colors.rgb})`
    context.shadowBlur = 14 * life
    context.beginPath()
    context.moveTo(from.x * cssWidth, from.y * cssHeight)
    context.lineTo(to.x * cssWidth, to.y * cssHeight)
    context.stroke()
  }

  context.restore()
}

function drawTip(
  context: CanvasRenderingContext2D,
  tip: { x: number; y: number; speed: number },
  label: HandLabel,
  cssWidth: number,
  cssHeight: number,
): void {
  const colors = TRAIL_COLORS[label]
  const x = tip.x * cssWidth
  const y = tip.y * cssHeight
  const speed = Math.min(1, tip.speed / 2.2)
  const radius = 20 + speed * 18

  context.save()
  context.globalCompositeOperation = 'lighter'
  const glow = context.createRadialGradient(x, y, 1, x, y, radius)
  glow.addColorStop(0, `rgba(${colors.rgb}, 0.9)`)
  glow.addColorStop(0.35, `rgba(${colors.rgb}, 0.35)`)
  glow.addColorStop(1, `rgba(${colors.rgb}, 0)`)
  context.fillStyle = glow
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.fill()

  context.fillStyle = colors.core
  context.shadowColor = `rgb(${colors.rgb})`
  context.shadowBlur = 18
  context.beginPath()
  context.arc(x, y, 4 + speed * 3, 0, Math.PI * 2)
  context.fill()
  context.restore()
}

function easeOut(value: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, value)), 3)
}
