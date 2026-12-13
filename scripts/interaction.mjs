import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const screenshotDir = path.join(projectRoot, '.smoke')
const baseUrl = process.env.SMOKE_URL ?? 'http://127.0.0.1:4173/'
const testUrl = (() => {
  const url = new URL(baseUrl)
  url.searchParams.set('slice-test', '1')
  return url.href
})()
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
const report = {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1440,900',
  ],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
})

try {
  const page = await browser.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => pageErrors.push(error.message))

  // Instrument the audio path before the app boots so the test can prove that
  // the original recording is started for each slice and that speech synthesis
  // is never used.
  await page.evaluateOnNewDocument(() => {
    // Make the test's synthetic hand movement qualify as a swipe, and quietly
    // place an object under the real tracked fingertip while it moves fast.
    try {
      window.localStorage.setItem(
        'huss-huss-huss:tuning',
        JSON.stringify({
          minSwipeSpeed: 0.35,
          tipRadius: 0.09,
          historyMs: 145,
          smoothingMs: 22,
          missingGraceMs: 420,
          comboGraceMs: 1500,
        }),
      )
    } catch {
      // Ignore storage restrictions in the test browser.
    }

    window.__sliceDriver = window.setInterval(() => {
      const debug = window.__hussDebug
      if (!debug) return
      const tips = debug.tips()
      const tip = tips.Left ?? tips.Right
      if (!tip || !tip.visible || tip.speed < 0.4) return
      debug.spawn(tip.x, tip.y)
    }, 150)
  })

  await page.evaluateOnNewDocument(() => {
    const probe = { starts: [], speechCalls: 0 }
    window.__audioProbe = probe

    const proto = window.AudioContext?.prototype
    if (proto) {
      const originalCreate = proto.createBufferSource
      proto.createBufferSource = function (...args) {
        const source = originalCreate.apply(this, args)
        const originalStart = source.start.bind(source)
        source.start = (...startArgs) => {
          probe.starts.push({
            at: performance.now(),
            duration: source.buffer?.duration ?? null,
            rate: source.playbackRate?.value ?? null,
          })
          return originalStart(...startArgs)
        }
        return source
      }
    }

    if (window.speechSynthesis) {
      const originalSpeak = window.speechSynthesis.speak.bind(window.speechSynthesis)
      window.speechSynthesis.speak = (...args) => {
        probe.speechCalls += 1
        return originalSpeak(...args)
      }
    }
  })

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
            const offset = Math.sin((t / 0.8) * Math.PI * 2) * 110
            context.drawImage(image, (720 - width) / 2, offset, width, 1280)
          }
          requestAnimationFrame(paint)
        }
        requestAnimationFrame(paint)
      }

      window.__smoke = { streams: [], calls: 0 }
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        window.__smoke.calls += 1
        if (constraints && constraints.video) {
          const stream = canvas.captureStream(30)
          window.__smoke.streams.push(stream)
          return stream
        }
        return original(constraints)
      }
    }, handImage)
  }

  await page.goto(testUrl, { waitUntil: 'networkidle2', timeout: 60_000 })
  await page.waitForSelector('.landing')

  const text = (selector) =>
    page.$eval(selector, (node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim())

  const clickText = async (selector, matcher) => {
    const clicked = await page.evaluate(
      (sel, source) => {
        const pattern = new RegExp(source, 'i')
        const node = Array.from(document.querySelectorAll(sel)).find((candidate) =>
          pattern.test(candidate.textContent ?? ''),
        )
        if (!(node instanceof HTMLElement)) return false
        node.click()
        return true
      },
      selector,
      matcher.source,
    )
    if (!clicked) throw new Error(`Could not find ${selector} matching ${matcher}`)
  }

  await page.click('.btn--hero')
  await page.waitForSelector('.setup')
  await page.waitForFunction(
    () => /tracking on/i.test(document.querySelector('.track-chip')?.textContent ?? ''),
    { timeout: 120_000, polling: 200 },
  )
  await sleep(1600)

  report.setup = await page.evaluate(() => ({
    hands: (document.querySelector('.hands-locked')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    video: (() => {
      const video = document.querySelector('.camera-stage__video')
      return video instanceof HTMLVideoElement
        ? { readyState: video.readyState, width: video.videoWidth, height: video.videoHeight }
        : null
    })(),
    startEnabled: !(document.querySelector('.btn--start')?.disabled ?? true),
  }))

  // Mute toggle persists and reports the correct accessible state.
  await page.click('.screen-nav .sound-toggle')
  await sleep(150)
  report.muted = await page.evaluate(() => {
    const toggle = document.querySelector('.screen-nav .sound-toggle')
    return {
      stored: window.localStorage.getItem('huss-huss-huss:muted'),
      label: toggle?.getAttribute('aria-label') ?? '',
      pressed: toggle?.getAttribute('aria-pressed') ?? '',
    }
  })
  await page.click('.screen-nav .sound-toggle')
  await sleep(150)
  report.unmuted = await page.evaluate(() => ({
    stored: window.localStorage.getItem('huss-huss-huss:muted'),
    label: document.querySelector('.screen-nav .sound-toggle')?.getAttribute('aria-label') ?? '',
    pressed: document.querySelector('.screen-nav .sound-toggle')?.getAttribute('aria-pressed') ?? '',
  }))

  // Volume control opens, persists the new level, and updates its label.
  await page.click('.screen-nav .sound-volume-toggle')
  await page.waitForSelector('.volume-popover')
  await page.$eval('.volume-popover input[type="range"]', (input) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, '45')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await sleep(150)
  report.volume = await page.evaluate(() => ({
    stored: window.localStorage.getItem('huss-huss-huss:volume'),
    slider: document.querySelector('.volume-popover input[type="range"]')?.value ?? '',
    label: document.querySelector('.sound-volume-toggle')?.getAttribute('aria-label') ?? '',
    percent: document.querySelector('.volume-popover__head span:last-child')?.textContent ?? '',
  }))
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.volume-popover'))

  // Pause / resume.
  await page.click('.btn--start')
  await page.waitForSelector('.gameplay', { timeout: 15_000 })
  await page.waitForFunction(
    () => {
      const snapshot = window.__hussDebug?.snapshot?.()
      if (!snapshot) return false
      return snapshot.slicesByHand.Left + snapshot.slicesByHand.Right >= 3
    },
    { timeout: 25_000, polling: 100 },
  )
  await sleep(300)
  const beforePauseScore = await text('.score-board__value')
  report.audio = await page.evaluate((scoreText) => {
    const audioEntries = performance
      .getEntriesByType('resource')
      .filter((entry) => /\/audio\/[^/]+$/.test(entry.name))
      .map((entry) => entry.name.split('/').pop())
    const assets = [...new Set(audioEntries)].sort()
    const probe = window.__audioProbe ?? { starts: [], speechCalls: 0 }
    const starts = probe.starts
    const memeStarts = starts.filter(
      (entry) => entry.duration !== null && entry.duration > 0.9 && entry.duration < 1.2,
    )
    const snapshot = window.__hussDebug?.snapshot?.()
    const slices = snapshot
      ? snapshot.slicesByHand.Left + snapshot.slicesByHand.Right
      : 0
    return {
      assets,
      count: assets.length,
      wavAssets: assets.filter((name) => /\.wav$/i.test(name)),
      scoreAtCheck: Number(scoreText.replace(/\D/g, '')) || 0,
      slicesAtCheck: slices,
      starts: starts.length,
      memeStarts: memeStarts.length,
      durations: [...new Set(memeStarts.map((entry) => Number(entry.duration.toFixed(3))))],
      rates: [...new Set(starts.map((entry) => entry.rate))],
      speechCalls: probe.speechCalls,
    }
  }, beforePauseScore)
  await page.click('.gameplay__hud .icon-button')
  await page.waitForSelector('.pause-overlay')
  const pausedAt = await text('.timer-box__value')
  await sleep(1600)
  const pausedLater = await text('.timer-box__value')
  report.pause = {
    beforePauseScore,
    pausedAt,
    pausedLater,
    frozen: pausedAt === pausedLater,
  }
  await page.screenshot({ path: path.join(screenshotDir, '08-pause.png') })

  await clickText('.pause-actions .btn', /keep hussing/i)
  await page.waitForFunction(() => !document.querySelector('.pause-overlay'))
  await sleep(1500)
  report.afterResume = {
    timer: await text('.timer-box__value'),
    resumed: (await text('.timer-box__value')) !== pausedAt,
  }

  // Escape key pauses again.
  await page.keyboard.press('Escape')
  await page.waitForSelector('.pause-overlay')
  report.escapePaused = true

  // Restart resets the round and reruns the countdown.
  await clickText('.pause-actions .btn', /restart/i)
  await page.waitForSelector('.countdown', { timeout: 8000 })
  report.restartCountdown = true
  await page.waitForSelector('.gameplay', { timeout: 12_000 })
  await sleep(400)
  report.restart = {
    timer: await text('.timer-box__value'),
    score: await text('.score-board__value'),
  }

  // Quit from pause returns home and releases the camera.
  await page.click('.gameplay__hud .icon-button')
  await page.waitForSelector('.pause-overlay')
  await clickText('.pause-actions .btn', /quit/i)
  await page.waitForSelector('.landing', { timeout: 8000 })
  report.quit = {
    screen: await text('.landing .hero-title'),
    releasedAfterQuit: await page.evaluate(() => {
      const streams = window.__smoke?.streams ?? []
      return streams.every((stream) =>
        stream.getTracks().every((track) => track.readyState === 'ended'),
      )
    }),
  }

  // Re-enter and confirm the camera is reacquired after a full release.
  await page.click('.btn--hero')
  await page.waitForSelector('.setup')
  await page.waitForFunction(
    () => /tracking on/i.test(document.querySelector('.track-chip')?.textContent ?? ''),
    { timeout: 120_000, polling: 200 },
  )
  report.reacquired = await page.evaluate(() => ({
    calls: window.__smoke?.calls ?? 0,
    scanning: /live/i.test(document.querySelector('.camera-stage__top .live-chip')?.textContent ?? ''),
  }))

  // Back home releases the second camera stream too.
  await page.click('.btn--nav')
  await page.waitForSelector('.landing')
  await sleep(300)
  report.finalRelease = await page.evaluate(() => {
    const streams = window.__smoke?.streams ?? []
    return {
      streamCount: streams.length,
      allEnded: streams.every((stream) =>
        stream.getTracks().every((track) => track.readyState === 'ended'),
      ),
    }
  })

  // Mobile nav/landing sanity.
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await sleep(500)
  report.mobile = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    ctaWidth: document.querySelector('.btn--hero')?.getBoundingClientRect().width ?? 0,
    viewport: window.innerWidth,
  }))
  await page.screenshot({ path: path.join(screenshotDir, '09-landing-mobile-interaction.png') })

  report.consoleErrors = consoleErrors
  report.pageErrors = pageErrors

  console.log('\n=== INTERACTION RESULT ===')
  console.log(JSON.stringify(report, null, 2))

  const failures = []
  if (!report.setup?.hands) failures.push('no hands detected in setup')
  if (!report.setup?.startEnabled) failures.push('start button not enabled')
  if (report.muted?.stored !== '1') failures.push('mute preference was not stored')
  if (!/game sounds/i.test(report.muted?.label ?? '')) failures.push('sound toggle label wrong')
  if (report.muted?.pressed !== 'false') failures.push('muted toggle state wrong')
  if (report.unmuted?.stored !== '0') failures.push('unmute preference was not stored')
  if (report.unmuted?.pressed !== 'true') failures.push('unmuted toggle state wrong')
  if (Math.abs(Number(report.volume?.stored) - 0.45) > 0.001) {
    failures.push('volume preference was not stored')
  }
  if (report.volume?.slider !== '45') failures.push('volume slider did not update')
  if (report.volume?.percent !== '45%') failures.push('volume percentage label wrong')
  if (!/volume/i.test(report.volume?.label ?? '')) failures.push('volume label wrong')
  if (!report.pause?.frozen) failures.push('timer kept running while paused')
  if (!report.afterResume?.resumed) failures.push('timer did not resume')
  if (!report.escapePaused) failures.push('escape did not pause')
  if (!report.restartCountdown) failures.push('restart did not rerun countdown')
  if (!report.audio?.assets?.includes('huss-meme.mp3')) {
    failures.push('original HUSS recording did not load')
  }
  if ((report.audio?.wavAssets ?? []).length > 0) {
    failures.push('generated HUSS WAV assets were still requested')
  }
  if (report.audio?.speechCalls !== 0) failures.push('speech synthesis was used for HUSS audio')
  // One extra start comes from the "HUSS!" countdown hit, so every slice must
  // push the count past `slices + 1`.
  const expectedMemeStarts = (report.audio?.slicesAtCheck ?? 0) + 1
  if ((report.audio?.memeStarts ?? 0) < expectedMemeStarts) {
    failures.push(
      `original recording started ${report.audio?.memeStarts ?? 0} times for ${
        report.audio?.slicesAtCheck ?? 0
      } slices (expected at least ${expectedMemeStarts})`,
    )
  }
  if ((report.audio?.rates ?? []).some((rate) => rate !== 1)) {
    failures.push('recording playback rate was altered')
  }
  if ((report.audio?.durations ?? []).length !== 1) {
    failures.push('recording duration was inconsistent')
  }
  if (!report.quit?.releasedAfterQuit) failures.push('camera not released on quit')
  if (report.reacquired?.calls !== 2) failures.push('camera was not reacquired after quit')
  if (!report.finalRelease?.allEnded) failures.push('camera tracks left running')
  if ((report.mobile?.overflow ?? 0) > 2) failures.push('mobile overflow')
  if (pageErrors.length > 0) failures.push(`page errors: ${pageErrors.join(' | ')}`)

  if (failures.length > 0) {
    console.error('\nINTERACTION FAILURES:')
    for (const failure of failures) console.error(`- ${failure}`)
    process.exitCode = 1
  } else {
    console.log('\nInteraction test passed.')
  }
} catch (error) {
  console.error('Interaction test crashed:', error)
  console.error('Console errors:', consoleErrors)
  console.error('Page errors:', pageErrors)
  process.exitCode = 1
} finally {
  await browser.close()
}
