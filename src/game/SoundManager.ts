const MEME_FILE = 'audio/huss-meme.mp3'
const MUTE_KEY = 'huss-huss-huss:muted'
const VOLUME_KEY = 'huss-huss-huss:volume'
const DEFAULT_VOLUME = 0.9
const MAX_CONCURRENT_VOICES = 2
/** Safety cap for slices that arrive before the clip finishes decoding. */
const MAX_PENDING_PLAYS = 16
const VOICE_GAIN = 1

interface ActiveVoice {
  source: AudioBufferSourceNode
  gain: GainNode
}

export class SoundManager {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private compressor: DynamicsCompressorNode | null = null
  private memeBuffer: AudioBuffer | null = null
  private loadingPromise: Promise<void> | null = null
  private activeVoices: ActiveVoice[] = []
  private pendingPlays = 0
  private muted: boolean
  private volume: number

  constructor() {
    this.muted = readMutedPreference()
    this.volume = readVolumePreference()
  }

  isMuted(): boolean {
    return this.muted
  }

  getVolume(): number {
    return this.volume
  }

  /**
   * Starts creating the audio graph and decodes the authentic clip as early as
   * possible. The context stays suspended until a real gesture calls unlock.
   */
  prepare(): void {
    const context = this.ensureContext()
    if (!context) return
    if (!this.loadingPromise) {
      this.loadingPromise = this.loadAssets()
    }
  }

  async unlock(): Promise<void> {
    const context = this.ensureContext()
    if (!context) return

    if (context.state === 'suspended') {
      try {
        await context.resume()
      } catch {
        // The next user gesture will try again.
      }
    }

    if (!this.loadingPromise) {
      this.loadingPromise = this.loadAssets()
    }
    await this.loadingPromise
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    writeMutedPreference(muted)
    this.applyMasterGain()
  }

  setVolume(volume: number): void {
    this.volume = clampVolume(volume)
    writeVolumePreference(this.volume)
    this.applyMasterGain()
  }

  /**
   * Fires the authentic recording on every confirmed slice. The clip is always
   * played at its original pitch and tempo; a small voice cap keeps rapid
   * slices from piling into an unlistenable wall of overlapping copies.
   */
  playHuss(combo = 1): void {
    if (this.muted || this.volume <= 0) return

    const context = this.ensureContext()
    if (!context) return

    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined)
    }

    if (!this.memeBuffer) {
      // Decode is still in flight. Queue every confirmed slice so none are
      // silently dropped; the two-voice cap still keeps playback polite.
      if (!this.loadingPromise) {
        this.loadingPromise = this.loadAssets()
      }
      this.pendingPlays = Math.min(MAX_PENDING_PLAYS, this.pendingPlays + 1)
      return
    }

    this.playMeme(this.memeBuffer)

    // Mobile players get a little haptic high-five on the first combo slice.
    if (
      combo === 1 &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate(10)
    }
  }

  playCountdownStep(step: 0 | 1 | 2 | 3): void {
    if (this.muted || this.volume <= 0 || !this.context) return
    const context = this.context
    const now = context.currentTime
    const frequencies = [392, 523.25, 659.25]

    if (step < 3) {
      this.tone({
        frequency: frequencies[step],
        endFrequency: frequencies[step],
        duration: 0.13,
        type: 'triangle',
        gain: 0.16,
        at: now,
      })
      this.tone({
        frequency: frequencies[step] * 2,
        endFrequency: frequencies[step] * 2,
        duration: 0.07,
        type: 'sine',
        gain: 0.06,
        at: now,
      })
      return
    }

    // HUSS! — a riser plus the original recording for impact.
    this.tone({
      frequency: 180,
      endFrequency: 720,
      duration: 0.5,
      type: 'sawtooth',
      gain: 0.09,
      at: now,
    })
    if (this.memeBuffer) {
      this.playMeme(this.memeBuffer, 0.85)
    }
  }

  playUiClick(): void {
    if (this.muted || this.volume <= 0 || !this.context) return
    this.tone({
      frequency: 620,
      endFrequency: 480,
      duration: 0.055,
      type: 'triangle',
      gain: 0.07,
      at: this.context.currentTime,
    })
  }

  destroy(): void {
    for (const voice of this.activeVoices) {
      try {
        voice.source.stop()
      } catch {
        // noop
      }
    }
    this.activeVoices = []
    this.pendingPlays = 0
    this.memeBuffer = null
    this.loadingPromise = null
    if (this.context) {
      void this.context.close().catch(() => undefined)
      this.context = null
      this.master = null
      this.compressor = null
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.context) return this.context
    if (typeof window === 'undefined') return null

    const AudioContextClass =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextClass) return null

    try {
      this.context = new AudioContextClass()
      this.master = this.context.createGain()
      this.compressor = this.context.createDynamicsCompressor()
      this.compressor.threshold.value = -1
      this.compressor.knee.value = 6
      this.compressor.ratio.value = 12
      this.compressor.attack.value = 0.003
      this.compressor.release.value = 0.18
      this.master.gain.value = this.muted ? 0 : this.volume
      this.master.connect(this.compressor)
      this.compressor.connect(this.context.destination)
    } catch {
      this.context = null
      this.master = null
      this.compressor = null
      return null
    }

    return this.context
  }

  private applyMasterGain(): void {
    if (!this.context || !this.master) return
    const now = this.context.currentTime
    this.master.gain.cancelScheduledValues(now)
    this.master.gain.setTargetAtTime(
      this.muted ? 0 : this.volume,
      now,
      0.015,
    )
  }

  private async loadAssets(): Promise<void> {
    const context = this.context
    if (!context) return

    try {
      const url = new URL(
        `${import.meta.env.BASE_URL}${MEME_FILE}`,
        window.location.href,
      ).href
      const response = await fetch(url, { cache: 'force-cache' })
      if (!response.ok) {
        throw new Error(`Could not load the HUSS recording (${response.status})`)
      }
      const data = await response.arrayBuffer()
      this.memeBuffer = await context.decodeAudioData(data)
      this.flushPendingPlays()
    } catch (error) {
      // Do not silently replace the original recording with speech or synth.
      this.loadingPromise = null
      console.warn('The HUSS recording could not be loaded.', error)
    }
  }

  private flushPendingPlays(): void {
    const buffer = this.memeBuffer
    if (!buffer || this.pendingPlays <= 0) return

    const queued = this.pendingPlays
    this.pendingPlays = 0
    if (this.muted || this.volume <= 0) return
    for (let index = 0; index < queued; index += 1) {
      this.playMeme(buffer)
    }
  }

  private playMeme(buffer: AudioBuffer, gainValue = VOICE_GAIN): void {
    const context = this.context
    if (!context) return

    const now = context.currentTime
    while (this.activeVoices.length >= MAX_CONCURRENT_VOICES) {
      const oldest = this.activeVoices.shift()
      if (oldest) this.stopVoice(oldest, now)
    }

    const source = context.createBufferSource()
    const gain = context.createGain()
    const voice: ActiveVoice = { source, gain }

    source.buffer = buffer
    // Keep the original pitch and timing intact.
    source.playbackRate.value = 1
    gain.gain.value = gainValue
    source.connect(gain)
    gain.connect(this.master ?? context.destination)

    this.activeVoices.push(voice)
    source.onended = () => {
      this.activeVoices = this.activeVoices.filter((entry) => entry !== voice)
      try {
        source.disconnect()
        gain.disconnect()
      } catch {
        // noop
      }
    }

    source.start(now + 0.005)
  }

  private stopVoice(voice: ActiveVoice, now: number): void {
    try {
      voice.gain.gain.cancelScheduledValues(now)
      voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), now)
      voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03)
      voice.source.stop(now + 0.035)
    } catch {
      // noop
    }
  }

  private tone(options: {
    frequency: number
    endFrequency: number
    duration: number
    type: OscillatorType
    gain: number
    at: number
  }): void {
    if (!this.context) return
    const { frequency, endFrequency, duration, type, gain, at } = options
    const oscillator = this.context.createOscillator()
    const envelope = this.context.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, at)
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(20, endFrequency),
      at + duration,
    )
    envelope.gain.setValueAtTime(0.0001, at)
    envelope.gain.exponentialRampToValueAtTime(gain, at + 0.008)
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration)
    oscillator.connect(envelope)
    envelope.connect(this.master ?? this.context.destination)
    oscillator.start(at)
    oscillator.stop(at + duration + 0.02)
  }
}

function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_VOLUME
  return Math.min(1, Math.max(0, volume))
}

function readMutedPreference(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

function writeMutedPreference(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
  } catch {
    // Storage can be unavailable in private modes.
  }
}

function readVolumePreference(): number {
  try {
    const stored = window.localStorage.getItem(VOLUME_KEY)
    if (stored === null) return DEFAULT_VOLUME
    return clampVolume(Number(stored))
  } catch {
    return DEFAULT_VOLUME
  }
}

function writeVolumePreference(volume: number): void {
  try {
    window.localStorage.setItem(VOLUME_KEY, String(volume))
  } catch {
    // Storage can be unavailable in private modes.
  }
}

export { DEFAULT_VOLUME }
