import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const screenshotDir = path.join(projectRoot, '.smoke')
const baseUrl = process.env.SMOKE_URL ?? 'http://127.0.0.1:4173/'
const chromePath =
  process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const handImagePath =
  process.env.HAND_IMAGE ?? path.join(process.env.TEMP ?? '', 'woman_hands.jpg')

fs.mkdirSync(screenshotDir, { recursive: true })

const handImage = fs.existsSync(handImagePath)
  ? `data:image/jpeg;base64,${fs.readFileSync(handImagePath).toString('base64')}`
  : null

const consoleErrors = []
const pageErrors = []
const results = {}

function log(message) {
  process.stdout.write(`• ${message}\n`)
}

async function screenshot(page, name) {
  await page.screenshot({
    path: path.join(screenshotDir, `${name}.png`),
    fullPage: false,
  })
}

async function waitForText(page, selector, matcher, timeout = 90_000) {
  const handle = await page.waitForFunction(
    (sel, source) => {
      const node = document.querySelector(sel)
      if (!node) return false
      const text = node.textContent ?? ''
      return new RegExp(source, 'i').test(text)
    },
    { timeout, polling: 200 },
    selector,
    matcher.source,
  )
  return handle
}

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--autoplay-policy=no-user-gesture-required',
    '--enable-features=WebAssemblySimd',
    '--window-size=1440,900',
  ],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
})

try {
  const page = await browser.newPage()

  page.on('console', (message) => {
    if (message.type() === 'error') {
      const text = message.text()
      if (!/favicon|Failed to load resource.*favicon/i.test(text)) {
        consoleErrors.push(text)
      }
    }
  })
  page.on('pageerror', (error) => pageErrors.push(error.message))

  if (handImage) {
    await page.evaluateOnNewDocument((dataUrl) => {
      const canvas = document.createElement('canvas')
      canvas.width = 720
      canvas.height = 1280
      const context = canvas.getContext('2d')
      const image = new Image()
      let loaded = false
      image.onload = () => {
        loaded = true
      }
      image.src = dataUrl

      if (context) {
        const startedAt = performance.now()
        const paint = () => {
          const t = (performance.now() - startedAt) / 1000
          context.fillStyle = '#242428'
          context.fillRect(0, 0, canvas.width, canvas.height)
          if (loaded && image.naturalHeight > 0) {
            const scale = 1280 / image.naturalHeight
            const width = image.naturalWidth * scale
            // Full-frame vertical movement, one full oscillation every 1.5s.
            const offset = Math.sin((t / 1.5) * Math.PI * 2) * 120
            context.drawImage(image, (720 - width) / 2, offset, width, 1280)
          }
          requestAnimationFrame(paint)
        }
        requestAnimationFrame(paint)
      }

      window.__smoke = { streams: [], getUserMediaCalls: 0 }
      let original = null
      try {
        original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      } catch {
        original = null
      }

      navigator.mediaDevices.getUserMedia = async (constraints) => {
        window.__smoke.getUserMediaCalls += 1
        if (constraints && constraints.video) {
          const stream = canvas.captureStream(30)
          window.__smoke.streams.push(stream)
          return stream
        }
        if (original) return original(constraints)
        throw new DOMException('No microphone', 'NotFoundError')
      }
    }, handImage)
  }

  log(`Opening ${baseUrl}`)
  await page.goto(baseUrl, { waitUntil: 'networkidle2', timeout: 60_000 })

  await page.waitForSelector('.landing', { timeout: 20_000 })
  await waitForText(page, '.hero-title', /huss/i)
  results.landingTitle = await page.$eval('.hero-title', (node) =>
    (node.textContent ?? '').replace(/\s+/g, ' ').trim(),
  )
  await screenshot(page, '01-landing')

  const desktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  results.desktopOverflow = desktopOverflow

  log('Starting challenge')
  await page.click('.btn--hero')
  await page.waitForSelector('.setup', { timeout: 20_000 })
  results.setupAppeared = true

  log('Waiting for MediaPipe hand tracking to initialize…')
  await waitForText(page, '.track-chip', /tracking on/i, 120_000)
  results.trackingReady = true
  results.getUserMediaCalls = await page.evaluate(() => window.__smoke?.getUserMediaCalls ?? -1)
  results.fakeCameraInjected = Boolean(handImage)

  // Give the detector a few frames to see the synthetic hands.
  await new Promise((resolve) => setTimeout(resolve, 2500))
  results.setupHandChip = await page.evaluate(() => {
    const locked = document.querySelector('.hands-locked')?.textContent ?? ''
    const hunt = document.querySelector('.hand-hunt')?.textContent ?? ''
    return (locked || hunt).replace(/\s+/g, ' ').trim()
  })
  results.setupLiveChip = await page.$eval('.camera-stage__top .live-chip', (node) =>
    (node.textContent ?? '').replace(/\s+/g, ' ').trim(),
  )
  await screenshot(page, '02-setup-ready')

  const startEnabled = await page.$eval('.btn--start', (node) => !node.disabled)
  results.startEnabled = startEnabled
  if (!startEnabled) throw new Error('Start button stayed disabled after tracking became ready')

  log('Starting countdown')
  await page.click('.btn--start')
  await page.waitForSelector('.countdown', { timeout: 10_000 })
  await screenshot(page, '03-countdown')

  log('Waiting for gameplay')
  await page.waitForSelector('.gameplay', { timeout: 15_000 })
  results.countdownToGameplay = true

  // Watch for at least one HUSS burst if the synthetic hands are detected.
  await new Promise((resolve) => setTimeout(resolve, 6000))
  results.gameplay = await page.evaluate(() => {
    const score = document.querySelector('.score-board__value')?.textContent ?? ''
    const timer = document.querySelector('.timer-box__value')?.textContent ?? ''
    const handChip = document.querySelector('.hand-chip')?.textContent ?? ''
    const hudCount = document.querySelectorAll('.huss-burst').length
    return {
      score: score.replace(/\s+/g, ' ').trim(),
      seconds: timer.replace(/\s+/g, ' ').trim(),
      handChip: handChip.replace(/\s+/g, ' ').trim(),
      visibleBursts: hudCount,
    }
  })
  await screenshot(page, '04-gameplay')

  log('Waiting for results (up to 40s)')
  await page.waitForSelector('.results', { timeout: 40_000 })
  await page.waitForFunction(
    () => Boolean(document.querySelector('.score-card-image')),
    { timeout: 20_000, polling: 250 },
  )
  results.results = await page.evaluate(() => {
    const text = (selector) =>
      (document.querySelector(selector)?.textContent ?? '').replace(/\s+/g, ' ').trim()
    const card = document.querySelector('.score-card-image')
    return {
      score: text('.results__score-value'),
      rank: text('.rank-badge strong'),
      headline: text('.results__headline'),
      stats: Array.from(document.querySelectorAll('.result-stat')).map((node) =>
        (node.textContent ?? '').replace(/\s+/g, ' ').trim(),
      ),
      cardWidth: card instanceof HTMLImageElement ? card.naturalWidth : 0,
      cardHeight: card instanceof HTMLImageElement ? card.naturalHeight : 0,
    }
  })

  results.cameraReleased = await page.evaluate(() => {
    const streams = window.__smoke?.streams ?? []
    return {
      streamCount: streams.length,
      allTracksEnded: streams.every((stream) =>
        stream.getTracks().every((track) => track.readyState === 'ended'),
      ),
      states: streams.flatMap((stream) => stream.getTracks().map((track) => track.readyState)),
    }
  })
  await screenshot(page, '05-results')

  log('Checking narrow viewport')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await new Promise((resolve) => setTimeout(resolve, 700))
  results.mobileResultsOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  await screenshot(page, '06-results-mobile')

  await page.evaluate(() => {
    const home = Array.from(document.querySelectorAll('.results__actions button')).find((node) =>
      /home/i.test(node.textContent ?? ''),
    )
    if (home instanceof HTMLButtonElement) home.click()
  })
  await page.waitForSelector('.landing', { timeout: 10_000 })
  await new Promise((resolve) => setTimeout(resolve, 400))
  results.mobileLandingOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  await screenshot(page, '07-landing-mobile')

  results.consoleErrors = consoleErrors
  results.pageErrors = pageErrors

  console.log('\n=== SMOKE RESULT ===')
  console.log(JSON.stringify(results, null, 2))

  const failures = []
  if (!results.trackingReady) failures.push('hand tracking never became ready')
  if (!results.countdownToGameplay) failures.push('countdown did not reach gameplay')
  if (!results.results) failures.push('results did not render')
  if (results.results?.cardWidth !== 1080 || results.results?.cardHeight !== 1350) {
    failures.push('share card did not render at 1080x1350')
  }
  if (!results.cameraReleased?.allTracksEnded) {
    failures.push('camera tracks were not released after the round')
  }
  if ((results.mobileResultsOverflow ?? 0) > 2) failures.push('results overflow on mobile')
  if ((results.mobileLandingOverflow ?? 0) > 2) failures.push('landing overflow on mobile')
  if (pageErrors.length > 0) failures.push(`page errors: ${pageErrors.join(' | ')}`)

  if (failures.length > 0) {
    console.error('\nSMOKE FAILURES:')
    for (const failure of failures) console.error(`- ${failure}`)
    process.exitCode = 1
  } else {
    console.log('\nSmoke test passed.')
  }
} catch (error) {
  console.error('Smoke test crashed:', error)
  console.error('Console errors:', consoleErrors)
  console.error('Page errors:', pageErrors)
  process.exitCode = 1
} finally {
  await browser.close()
}
