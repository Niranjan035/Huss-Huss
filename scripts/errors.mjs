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

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,900'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
})

const report = {}
const pageErrors = []

try {
  async function openScenario(name, setup) {
    const page = await browser.newPage()
    page.on('pageerror', (error) => pageErrors.push(`${name}: ${error.message}`))
    await setup(page)
    await page.goto(baseUrl, { waitUntil: 'networkidle2', timeout: 60_000 })
    await page.waitForSelector('.landing')
    await page.click('.btn--hero')
    await page.waitForSelector('.setup')
    await page.waitForSelector('.camera-error', { timeout: 120_000 })
    await new Promise((resolve) => setTimeout(resolve, 400))
    const data = await page.evaluate(() => ({
      title: (document.querySelector('.camera-error h2')?.textContent ?? '').trim(),
      message: (document.querySelector('.camera-error__copy > p')?.textContent ?? '').trim(),
      hint: (document.querySelector('.camera-error__hint')?.textContent ?? '').trim(),
      hasRetry: Array.from(document.querySelectorAll('.camera-error__actions button')).some(
        (node) => /try again/i.test(node.textContent ?? ''),
      ),
    }))
    await page.screenshot({ path: path.join(screenshotDir, `error-${name}.png`) })
    return { page, data }
  }

  const permission = await openScenario('permission', async (page) => {
    await page.evaluateOnNewDocument(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException('Permission denied by test', 'NotAllowedError')
      }
    })
  })
  report.permission = permission.data
  // The retry path should recover into a fresh attempt without crashing.
  await permission.page.evaluate(() => {
    const button = Array.from(document.querySelectorAll('.camera-error__actions button')).find(
      (node) => /try again/i.test(node.textContent ?? ''),
    )
    if (button instanceof HTMLButtonElement) button.click()
  })
  await new Promise((resolve) => setTimeout(resolve, 700))
  report.retryStillShowsError = await permission.page.evaluate(
    () => Boolean(document.querySelector('.camera-error')),
  )
  await permission.page.close()

  const noCamera = await openScenario('no-camera', async (page) => {
    await page.evaluateOnNewDocument(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException('No camera by test', 'NotFoundError')
      }
    })
  })
  report.noCamera = noCamera.data
  await noCamera.page.close()

  const tracking = await openScenario('tracking', async (page) => {
    await page.evaluateOnNewDocument(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const context = canvas.getContext('2d')
      context.fillStyle = '#222'
      context.fillRect(0, 0, 640, 480)
      const stream = canvas.captureStream(15)
      navigator.mediaDevices.getUserMedia = async () => stream
    })
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      if (request.url().includes('/models/hand_landmarker.task')) {
        void request.abort('failed')
      } else {
        void request.continue()
      }
    })
  })
  report.tracking = tracking.data
  await tracking.page.close()

  // A stream that dies while sitting on the setup screen must surface a
  // recoverable error instead of leaving a dead preview and an enabled Start.
  const stream = await browser.newPage()
  stream.on('pageerror', (error) => pageErrors.push(`stream-died: ${error.message}`))
  await stream.evaluateOnNewDocument(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    const context = canvas.getContext('2d')
    context.fillStyle = '#222'
    context.fillRect(0, 0, 640, 480)
    const mediaStream = canvas.captureStream(15)
    window.__fakeStream = mediaStream
    navigator.mediaDevices.getUserMedia = async () => mediaStream
  })
  await stream.goto(baseUrl, { waitUntil: 'networkidle2', timeout: 60_000 })
  await stream.waitForSelector('.landing')
  await stream.click('.btn--hero')
  await stream.waitForSelector('.setup')
  await stream.waitForFunction(
    () => /tracking on/i.test(document.querySelector('.track-chip')?.textContent ?? ''),
    { timeout: 120_000, polling: 200 },
  )
  await stream.evaluate(() => {
    for (const track of window.__fakeStream.getTracks()) {
      // MediaStreamTrack.stop() does not fire "ended", so simulate the camera
      // being unplugged the way browsers report an external disconnect.
      track.dispatchEvent(new Event('ended'))
    }
  })
  await stream.waitForSelector('.camera-error', { timeout: 10_000 })
  report.streamDied = await stream.evaluate(() => ({
    title: (document.querySelector('.camera-error h2')?.textContent ?? '').trim(),
    hasRetry: Array.from(document.querySelectorAll('.camera-error__actions button')).some(
      (node) => /try again/i.test(node.textContent ?? ''),
    ),
    tracksStopped: window.__fakeStream
      .getTracks()
      .every((track) => track.readyState === 'ended'),
  }))
  await stream.screenshot({ path: path.join(screenshotDir, 'error-stream-died.png') })
  await stream.close()

  report.pageErrors = pageErrors
  console.log('\n=== ERROR STATE RESULT ===')
  console.log(JSON.stringify(report, null, 2))

  const failures = []
  if (!/shy/i.test(report.permission?.title ?? '')) failures.push('permission title missing')
  if (!/allow camera/i.test(report.permission?.hint ?? '')) {
    failures.push('permission hint missing')
  }
  if (!report.retryStillShowsError) failures.push('retry did not re-run initialization')
  if (!/no camera/i.test(report.noCamera?.title ?? '')) failures.push('no-camera title missing')
  if (!/refused to wake up/i.test(report.tracking?.title ?? '')) {
    failures.push('tracking failure title missing')
  }
  if (!/left the chat/i.test(report.streamDied?.title ?? '')) {
    failures.push('dead camera during setup was not surfaced')
  }
  if (!report.streamDied?.hasRetry) failures.push('dead camera error has no retry')
  if (!report.streamDied?.tracksStopped) failures.push('dead camera stream was not stopped')
  if (pageErrors.length > 0) failures.push(`page errors: ${pageErrors.join(' | ')}`)

  if (failures.length > 0) {
    console.error('\nERROR STATE FAILURES:')
    for (const failure of failures) console.error(`- ${failure}`)
    process.exitCode = 1
  } else {
    console.log('\nError state test passed.')
  }
} catch (error) {
  console.error('Error state test crashed:', error)
  console.error('Page errors:', pageErrors)
  process.exitCode = 1
} finally {
  await browser.close()
}
