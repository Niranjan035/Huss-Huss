import type { GameResults } from './types'

const WIDTH = 1080
const HEIGHT = 1350

export async function createScoreCardBlob(results: GameResults): Promise<Blob> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await Promise.all([
        document.fonts.load('400 100px Anton'),
        document.fonts.load('500 40px "Space Grotesk"'),
        document.fonts.load('700 40px "Space Grotesk"'),
      ])
      await document.fonts.ready
    } catch {
      // System fallbacks still make a readable card.
    }
  }

  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')

  drawBackground(ctx, results)
  drawHeader(ctx)

  const scoreText = String(results.score)
  const scoreSize = fitFontSize(ctx, scoreText, 940, 390, 220)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `400 ${scoreSize}px Anton, Impact, sans-serif`
  ctx.fillStyle = '#d8ff3e'
  ctx.shadowColor = 'rgba(216, 255, 62, 0.3)'
  ctx.shadowBlur = 45
  ctx.fillText(scoreText, WIDTH / 2, 555)
  ctx.shadowBlur = 0

  ctx.font = '700 26px "Space Grotesk", sans-serif'
  ctx.fillStyle = '#a7a7b3'
  ctx.fillText('TOTAL POINTS', WIDTH / 2, 610)

  drawRankPill(ctx, results)
  drawHeadline(ctx, results)
  drawStats(ctx, results)
  drawFooter(ctx, results)

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Could not render score card'))
    }, 'image/png')
  })
}

function drawBackground(ctx: CanvasRenderingContext2D, results: GameResults): void {
  const background = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT)
  background.addColorStop(0, '#08080a')
  background.addColorStop(0.55, '#101015')
  background.addColorStop(1, '#08080a')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  // Oversized decorative 6·7.
  ctx.save()
  ctx.translate(WIDTH, HEIGHT * 0.49)
  ctx.rotate(Math.PI / 2)
  ctx.font = '400 560px Anton, Impact, sans-serif'
  ctx.fillStyle = 'rgba(255, 63, 142, 0.06)'
  ctx.textAlign = 'center'
  ctx.fillText('6·7', 0, 0)
  ctx.restore()

  // Dotted texture.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.045)'
  for (let y = 40; y < HEIGHT; y += 34) {
    for (let x = 28; x < WIDTH; x += 34) {
      ctx.beginPath()
      ctx.arc(x, y, 1.25, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Acid slash.
  ctx.save()
  ctx.globalAlpha = 0.09
  ctx.fillStyle = '#d8ff3e'
  ctx.beginPath()
  ctx.moveTo(-80, 860)
  ctx.lineTo(300, 850)
  ctx.lineTo(20, 960)
  ctx.lineTo(-80, 970)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  // Pink orb.
  const orb = ctx.createRadialGradient(930, 1230, 20, 930, 1230, 260)
  orb.addColorStop(0, 'rgba(255, 63, 142, 0.3)')
  orb.addColorStop(1, 'rgba(255, 63, 142, 0)')
  ctx.fillStyle = orb
  ctx.beginPath()
  ctx.arc(930, 1230, 260, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = results.rank.accent
  ctx.fillRect(0, 0, WIDTH, 14)
}

function drawHeader(ctx: CanvasRenderingContext2D): void {
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  ctx.font = '400 56px Anton, Impact, sans-serif'
  ctx.fillStyle = '#d8ff3e'
  ctx.fillText('HUSS HUSS HUSS', 72, 82)

  ctx.textAlign = 'right'
  ctx.font = '700 24px "Space Grotesk", sans-serif'
  ctx.fillStyle = '#f4f1e8'
  ctx.fillText('30-SECOND CHALLENGE', 1008, 78)
  ctx.fillStyle = '#666673'
  ctx.font = '500 21px "Space Grotesk", sans-serif'
  ctx.fillText('CERTIFIED 6·7 BEHAVIOR', 1008, 110)

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(72, 152)
  ctx.lineTo(1008, 152)
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.font = '700 24px "Space Grotesk", sans-serif'
  ctx.fillStyle = '#8c8c99'
  ctx.fillText('OFFICIAL HUSS SCORE', WIDTH / 2, 220)

  // Burst marks around the score.
  ctx.save()
  ctx.translate(WIDTH / 2, 465)
  ctx.strokeStyle = 'rgba(216, 255, 62, 0.42)'
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  for (let i = 0; i < 14; i += 1) {
    const angle = (i / 14) * Math.PI * 2 + 0.18
    const inner = 340 + (i % 3) * 15
    const outer = inner + 55 + (i % 4) * 20
    ctx.beginPath()
    ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner * 0.6)
    ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer * 0.6)
    ctx.stroke()
  }
  ctx.restore()
}

function drawRankPill(ctx: CanvasRenderingContext2D, results: GameResults): void {
  const label = `${results.rank.emoji}  ${results.rank.name}`
  ctx.font = '400 38px Anton, Impact, sans-serif'
  const textWidth = ctx.measureText(label).width
  const pillWidth = Math.min(820, textWidth + 110)
  const x = (WIDTH - pillWidth) / 2
  const y = 650

  ctx.fillStyle = results.rank.accent
  roundedRect(ctx, x, y, pillWidth, 78, 39)
  ctx.fill()

  ctx.fillStyle = '#09090b'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, WIDTH / 2, y + 42)
}

function drawHeadline(ctx: CanvasRenderingContext2D, results: GameResults): void {
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '400 58px Anton, Impact, sans-serif'
  ctx.fillStyle = '#f4f1e8'

  const lines = wrapText(ctx, results.rank.headline, 870)
  const startY = 810 - ((lines.length - 1) * 62) / 2
  lines.slice(0, 3).forEach((line, index) => {
    ctx.fillText(line, WIDTH / 2, startY + index * 62)
  })

  ctx.font = '500 27px "Space Grotesk", sans-serif'
  ctx.fillStyle = '#9a9aa6'
  ctx.fillText(results.rank.tagline, WIDTH / 2, 920)
}

function drawStats(ctx: CanvasRenderingContext2D, results: GameResults): void {
  const top = 1015
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(72, top)
  ctx.lineTo(1008, top)
  ctx.stroke()

  const columns = [
    { label: 'BEST COMBO', value: `x${results.bestCombo}`, x: 230 },
    { label: 'SLICES / SECOND', value: results.slicesPerSecond.toFixed(1), x: 540 },
    {
      label: 'HAND SPLIT',
      value: `${results.slicesByHand.Left}L · ${results.slicesByHand.Right}R`,
      x: 850,
    },
  ]

  for (const column of columns) {
    ctx.textAlign = 'center'
    ctx.font = '700 20px "Space Grotesk", sans-serif'
    ctx.fillStyle = '#777784'
    ctx.fillText(column.label, column.x, top + 55)
    ctx.font = '400 44px Anton, Impact, sans-serif'
    ctx.fillStyle = '#f4f1e8'
    ctx.fillText(column.value, column.x, top + 115)
  }
}

function drawFooter(ctx: CanvasRenderingContext2D, results: GameResults): void {
  const date = new Date(results.completedAt)
  const dateLabel = date.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
  const host =
    typeof window !== 'undefined' && window.location.hostname
      ? window.location.hostname.replace(/^www\./, '')
      : 'huss-huss-huss'

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = '700 22px "Space Grotesk", sans-serif'
  ctx.fillStyle = '#d8ff3e'
  ctx.fillText('HUSS MACHINE VERIFIED', 72, 1252)
  ctx.font = '500 20px "Space Grotesk", sans-serif'
  ctx.fillStyle = '#6a6a76'
  ctx.fillText(`${dateLabel}  ·  ${host}`, 72, 1287)

  ctx.textAlign = 'right'
  ctx.font = '400 34px Anton, Impact, sans-serif'
  ctx.fillStyle = '#ff3f8e'
  ctx.fillText('6·7', 1008, 1265)
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''

  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line)
      line = word
    } else {
      line = test
    }
  }
  if (line) lines.push(line)
  return lines
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
): number {
  let size = startSize
  while (size > minSize) {
    ctx.font = `400 ${size}px Anton, Impact, sans-serif`
    if (ctx.measureText(text).width <= maxWidth) return size
    size -= 10
  }
  return minSize
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}
