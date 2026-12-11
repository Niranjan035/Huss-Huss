import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const screenshotDir = path.resolve(__dirname, '..', '.smoke')
const baseUrl = process.env.SMOKE_URL ?? 'http://127.0.0.1:4173/'
const chromePath =
  process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const handImagePath =
  process.env.HAND_IMAGE ?? path.join(process.env.TEMP ?? '', 'woman_hands.jpg')

fs.mkdirSync(screenshotDir, { recursive: true })
const handImage = fs.existsSync(handImagePath)
  ? `data:image/jpeg;base64,${fs.readFileSync(handImagePath).toString('base64')}`
  : null

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const report = {}

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,900'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
})

try {
  const page = await browser.newPage()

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
      const startedAt = performance.now()
      if (context) {
        const paint = () => {
          const t = (performance.now() - startedAt) / 1000
          context.fillStyle = '#242428'
          context.fillRect(0, 0, 720, 1280)
          if (loaded) {
            const scale = 1280 / image.naturalHeight
            const width = image.naturalWidth * scale
            const offset = Math.sin((t / 1.5) * Math.PI * 2) * 120
            context.drawImage(image, (720 - width) / 2, offset, width, 1280)
          }
          requestAnimationFrame(paint)
        }
        requestAnimationFrame(paint)
      }
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        if (constraints && constraints.video) return canvas.captureStream(30)
        return original(constraints)
      }
    }, handImage)
  }

  async function measure(label) {
    await sleep(300)
    report[label] = await page.evaluate(() => {
      const rect = (selector) => {
        const node = document.querySelector(selector)
        if (!node) return null
        const box = node.getBoundingClientRect()
        return {
          x: Math.round(box.x),
          y: Math.round(box.y),
          w: Math.round(box.width),
          h: Math.round(box.height),
          bottom: Math.round(box.bottom),
          right: Math.round(box.right),
        }
      }
      const style = (selector, property) => {
        const node = document.querySelector(selector)
        return node ? getComputedStyle(node).getPropertyValue(property) : null
      }
      return {
        viewport: { w: window.innerWidth, h: window.innerHeight },
        doc: {
          scrollW: document.documentElement.scrollWidth,
          scrollH: document.documentElement.scrollHeight,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        },
        bodyFont: style('body', 'font-family'),
        displayFont: style(
          '.hero-title, .screen-title, .results__headline, .countdown__number, .score-board__value, .pause-panel h2',
          'font-family',
        ),
        hero: rect('.hero-title'),
        heroCopy: rect('.landing__copy'),
        footer: rect('.landing__footer'),
        cta: rect('.btn--hero'),
        setupHeading: rect('.setup__heading'),
        camera: rect('.camera-stage'),
        setupSide: rect('.setup__side'),
        startButton: rect('.btn--start'),
        countdownNumber: rect('.countdown__number'),
        gameplayStage: rect('.gameplay__stage'),
        gameplayHud: rect('.gameplay__hud'),
        gameplayControls: rect('.gameplay__controls'),
        score: rect('.score-board'),
        timer: rect('.timer-box'),
        resultsCopy: rect('.results__copy'),
        resultsCard: rect('.score-card-frame'),
        resultsActions: rect('.results__actions'),
        resultsFooter: rect('.results__footer'),
        rankBadge: rect('.rank-badge'),
      }
    })
  }

  await page.goto(baseUrl, { waitUntil: 'networkidle2', timeout: 60_000 })
  await page.waitForSelector('.landing')
  await measure('landingDesktop')

  await page.setViewport({ width: 1024, height: 700, deviceScaleFactor: 1 })
  await measure('landingTablet')

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await measure('landingMobile')
  await page.screenshot({ path: path.join(screenshotDir, 'layout-landing-mobile.png') })

  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
  await page.click('.btn--hero')
  await page.waitForSelector('.setup')
  await page.waitForFunction(
    () => /tracking on/i.test(document.querySelector('.track-chip')?.textContent ?? ''),
    { timeout: 120_000, polling: 200 },
  )
  await measure('setupDesktop')

  await page.setViewport({ width: 1024, height: 768, deviceScaleFactor: 1 })
  await measure('setupTablet')

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await measure('setupMobile')
  await page.screenshot({ path: path.join(screenshotDir, 'layout-setup-mobile.png') })

  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
  await page.click('.btn--start')
  await page.waitForSelector('.countdown')
  await sleep(300)
  await measure('countdownDesktop')
  await page.screenshot({ path: path.join(screenshotDir, 'layout-countdown-desktop.png') })

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await measure('countdownMobile')
  await page.screenshot({ path: path.join(screenshotDir, 'layout-countdown-mobile.png') })

  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
  await page.waitForSelector('.gameplay', { timeout: 15_000 })
  await sleep(1500)
  await measure('gameplayDesktop')
  await page.screenshot({ path: path.join(screenshotDir, 'layout-gameplay-desktop.png') })

  await page.setViewport({ width: 1024, height: 700, deviceScaleFactor: 1 })
  await measure('gameplayTablet')

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await measure('gameplayMobile')
  await page.screenshot({ path: path.join(screenshotDir, 'layout-gameplay-mobile.png') })

  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
  await page.waitForSelector('.results', { timeout: 40_000 })
  await page.waitForFunction(() => Boolean(document.querySelector('.score-card-image')), {
    timeout: 20_000,
    polling: 250,
  })
  await measure('resultsDesktop')
  await page.screenshot({ path: path.join(screenshotDir, 'layout-results-desktop.png') })

  await page.setViewport({ width: 1024, height: 768, deviceScaleFactor: 1 })
  await measure('resultsTablet')

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await measure('resultsMobile')
  await page.screenshot({ path: path.join(screenshotDir, 'layout-results-mobile.png') })

  console.log('\n=== LAYOUT RESULT ===')
  console.log(JSON.stringify(report, null, 2))

  const failures = []
  for (const [label, data] of Object.entries(report)) {
    if (data.doc.overflowX > 2) failures.push(`${label}: horizontal overflow ${data.doc.overflowX}px`)
    if (!/Anton/i.test(data.displayFont ?? '')) failures.push(`${label}: display font missing`)
  }
  if ((report.gameplayDesktop?.gameplayStage.h ?? 0) < 320) {
    failures.push('desktop gameplay stage is too short')
  }
  if ((report.gameplayMobile?.gameplayStage.h ?? 0) < 300) {
    failures.push('mobile gameplay stage is too short')
  }
  if (
    (report.gameplayDesktop?.gameplayControls.bottom ?? 0) >
    (report.gameplayDesktop?.viewport.h ?? 0) + 2
  ) {
    failures.push('desktop gameplay controls fall below viewport')
  }
  if (
    (report.gameplayMobile?.gameplayControls.bottom ?? 0) >
    (report.gameplayMobile?.viewport.h ?? 0) + 2
  ) {
    failures.push('mobile gameplay controls fall below viewport')
  }
  if ((report.resultsDesktop?.resultsCard?.w ?? 0) < 280) {
    failures.push('desktop results card is too small')
  }
  if ((report.resultsMobile?.resultsCard?.w ?? 0) < 300) {
    failures.push('mobile results card is too small')
  }
  if ((report.landingMobile?.cta.w ?? 0) < 320) failures.push('mobile CTA too narrow')

  if (failures.length > 0) {
    console.error('\nLAYOUT FAILURES:')
    for (const failure of failures) console.error(`- ${failure}`)
    process.exitCode = 1
  } else {
    console.log('\nLayout audit passed.')
  }
} catch (error) {
  console.error('Layout audit crashed:', error)
  process.exitCode = 1
} finally {
  await browser.close()
}
