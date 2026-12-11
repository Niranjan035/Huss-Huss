import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const screenshotDir = path.resolve(__dirname, '..', '.smoke')
const baseUrl = process.env.SMOKE_URL ?? 'http://127.0.0.1:4173/'
const chromePath =
  process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

fs.mkdirSync(screenshotDir, { recursive: true })

const report = {}
const pageErrors = []
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--use-fake-ui-for-media-stream',
    '--window-size=1440,900',
  ],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
})

try {
  const page = await browser.newPage()
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(`console: ${message.text()}`)
  })

  await page.goto(baseUrl, { waitUntil: 'networkidle2', timeout: 60_000 })
  await page.waitForSelector('.landing')
  await page.click('.btn--hero')
  await page.waitForSelector('.setup')

  const outcome = await page.waitForFunction(
    () =>
      Boolean(document.querySelector('.camera-error')) ||
      /tracking on|not ready|offline/i.test(
        document.querySelector('.track-chip')?.textContent ?? '',
      ),
    { timeout: 120_000, polling: 300 },
  )
  report.outcome = await outcome.jsonValue()

  const errored = await page.evaluate(() => Boolean(document.querySelector('.camera-error')))
  if (errored) {
    report.error = await page.evaluate(() => ({
      title: (document.querySelector('.camera-error h2')?.textContent ?? '').trim(),
      message: (document.querySelector('.camera-error__copy > p')?.textContent ?? '').trim(),
      hint: (document.querySelector('.camera-error__hint')?.textContent ?? '').trim(),
    }))
  } else {
    await sleep(2500)
    report.camera = await page.evaluate(() => {
      const video = document.querySelector('.camera-stage__video')
      return {
        stream: Boolean(video?.srcObject),
        videoWidth: video?.videoWidth ?? 0,
        videoHeight: video?.videoHeight ?? 0,
        readyState: video?.readyState ?? 0,
        liveChip: (document.querySelector('.camera-stage__top .live-chip')?.textContent ?? '')
          .replace(/\s+/g, ' ')
          .trim(),
        trackChip: (document.querySelector('.track-chip')?.textContent ?? '')
          .replace(/\s+/g, ' ')
          .trim(),
        hands: (document.querySelector('.hands-locked')?.textContent ??
          document.querySelector('.hand-hunt')?.textContent ??
          '')
          .replace(/\s+/g, ' ')
          .trim(),
        startEnabled: !(document.querySelector('.btn--start')?.disabled ?? true),
        devices: [],
      }
    })

    report.camera.devices = await page.evaluate(async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        return devices
          .filter((device) => device.kind === 'videoinput')
          .map((device) => ({ label: device.label, deviceId: Boolean(device.deviceId) }))
      } catch {
        return []
      }
    })
    await page.screenshot({ path: path.join(screenshotDir, 'hardware-setup.png') })
  }

  report.pageErrors = pageErrors
  console.log('\n=== HARDWARE CAMERA RESULT ===')
  console.log(JSON.stringify(report, null, 2))
} catch (error) {
  console.error('Hardware camera test crashed:', error)
  console.error('Page errors:', pageErrors)
  process.exitCode = 1
} finally {
  await browser.close()
}
