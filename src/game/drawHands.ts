import { projectToStage } from './projection'
import type { TrackedHand, Viewport } from './types'

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
]

const PALM_SHAPE = [0, 5, 9, 13, 17]

const HAND_COLORS = {
  Left: { line: '#d8ff3e', glow: 'rgba(216, 255, 62, 0.55)' },
  Right: { line: '#ff3f8e', glow: 'rgba(255, 63, 142, 0.55)' },
}

export interface OverlayContext {
  context: CanvasRenderingContext2D
  cssWidth: number
  cssHeight: number
  dpr: number
}

export function prepareOverlay(canvas: HTMLCanvasElement): OverlayContext | null {
  const cssWidth = canvas.clientWidth
  const cssHeight = canvas.clientHeight
  if (cssWidth === 0 || cssHeight === 0) return null

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const targetWidth = Math.round(cssWidth * dpr)
  const targetHeight = Math.round(cssHeight * dpr)

  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth
    canvas.height = targetHeight
  }

  const context = canvas.getContext('2d')
  if (!context) return null

  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  return { context, cssWidth, cssHeight, dpr }
}

export function clearOverlay(overlay: OverlayContext): void {
  overlay.context.clearRect(0, 0, overlay.cssWidth, overlay.cssHeight)
}

export function drawHandOverlay(
  canvas: HTMLCanvasElement,
  hands: TrackedHand[],
  videoWidth: number,
  videoHeight: number,
): void {
  const overlay = prepareOverlay(canvas)
  if (!overlay) return
  clearOverlay(overlay)
  drawHandSkeleton(
    overlay.context,
    hands,
    videoWidth,
    videoHeight,
    overlay.cssWidth,
    overlay.cssHeight,
  )
}

export function drawHandSkeleton(
  context: CanvasRenderingContext2D,
  hands: TrackedHand[],
  videoWidth: number,
  videoHeight: number,
  cssWidth: number,
  cssHeight: number,
  alpha = 1,
): void {
  if (hands.length === 0 || videoWidth === 0 || videoHeight === 0) return

  const viewport: Viewport = {
    videoWidth,
    videoHeight,
    stageWidth: cssWidth,
    stageHeight: cssHeight,
  }
  const toPixels = (x: number, y: number): [number, number] => {
    const projected = projectToStage(viewport, x, y)
    return [projected.x * cssWidth, projected.y * cssHeight]
  }

  context.save()
  context.globalAlpha = alpha

  for (const hand of hands) {
    const colors = HAND_COLORS[hand.label]
    const points = hand.landmarks.map((point) => toPixels(point.x, point.y))
    const [palmX, palmY] = toPixels(hand.palmX, hand.palmY)
    const palmRadius = Math.max(
      16,
      hand.palmSize * Math.min(videoWidth, videoHeight) *
        Math.max(cssWidth / videoWidth, cssHeight / videoHeight) *
        0.75,
    )

    const aura = context.createRadialGradient(
      palmX,
      palmY,
      palmRadius * 0.15,
      palmX,
      palmY,
      palmRadius,
    )
    aura.addColorStop(0, colors.glow.replace('0.55', '0.22'))
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)')
    context.fillStyle = aura
    context.beginPath()
    context.arc(palmX, palmY, palmRadius, 0, Math.PI * 2)
    context.fill()

    context.beginPath()
    PALM_SHAPE.forEach((index, pointIndex) => {
      const [x, y] = points[index]
      if (pointIndex === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    })
    context.closePath()
    context.fillStyle = `${colors.line}14`
    context.fill()

    context.save()
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.shadowColor = colors.line
    context.shadowBlur = 14
    context.strokeStyle = colors.line
    context.lineWidth = 3.2

    for (const [from, to] of HAND_CONNECTIONS) {
      const [x1, y1] = points[from]
      const [x2, y2] = points[to]
      context.beginPath()
      context.moveTo(x1, y1)
      context.lineTo(x2, y2)
      context.stroke()
    }

    context.restore()

    for (let index = 0; index < points.length; index += 1) {
      const [x, y] = points[index]
      const isTip = index === 4 || index === 8 || index === 12 || index === 16 || index === 20
      context.beginPath()
      context.arc(x, y, isTip ? 5.2 : 3.8, 0, Math.PI * 2)
      context.fillStyle = '#0a0a0c'
      context.fill()
      context.lineWidth = 2
      context.strokeStyle = colors.line
      context.stroke()

      context.beginPath()
      context.arc(x, y, isTip ? 2.1 : 1.5, 0, Math.PI * 2)
      context.fillStyle = '#ffffff'
      context.fill()
    }

    // Setup/calibration shows an unmistakable index-fingertip reticle so the
    // player can see exactly what the game is tracking. In gameplay the blade
    // itself is the indicator, so the skeleton stays faint and uncluttered.
    if (alpha >= 0.5 && hand.landmarks[8]) {
      const [tipX, tipY] = toPixels(hand.landmarks[8].x, hand.landmarks[8].y)
      const pulse = 1 + Math.sin(performance.now() / 160) * 0.12
      context.save()
      context.globalCompositeOperation = 'lighter'
      const halo = context.createRadialGradient(
        tipX,
        tipY,
        1,
        tipX,
        tipY,
        30 * pulse,
      )
      halo.addColorStop(0, colors.glow)
      halo.addColorStop(0.45, colors.glow.replace('0.55', '0.2'))
      halo.addColorStop(1, 'rgba(0, 0, 0, 0)')
      context.fillStyle = halo
      context.beginPath()
      context.arc(tipX, tipY, 30 * pulse, 0, Math.PI * 2)
      context.fill()
      context.restore()

      context.save()
      context.strokeStyle = colors.line
      context.lineWidth = 2
      context.shadowColor = colors.line
      context.shadowBlur = 10
      context.beginPath()
      context.arc(tipX, tipY, 11 * pulse, 0, Math.PI * 2)
      context.stroke()
      context.beginPath()
      context.moveTo(tipX - 17, tipY)
      context.lineTo(tipX - 6, tipY)
      context.moveTo(tipX + 6, tipY)
      context.lineTo(tipX + 17, tipY)
      context.moveTo(tipX, tipY - 17)
      context.lineTo(tipX, tipY - 6)
      context.moveTo(tipX, tipY + 6)
      context.lineTo(tipX, tipY + 17)
      context.stroke()
      context.beginPath()
      context.arc(tipX, tipY, 3.2, 0, Math.PI * 2)
      context.fillStyle = '#ffffff'
      context.fill()
      context.restore()
    }
  }

  context.restore()
}

export function clearHandOverlay(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, canvas.width, canvas.height)
}
