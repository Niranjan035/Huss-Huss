type SampleName = 'trio' | 'single' | 'hype'

const SAMPLE_FILES: Record<SampleName, string> = {
  trio: 'audio/huss-trio.wav',
  single: 'audio/huss-single.wav',
  hype: 'audio/huss-hype.wav',
}

const MUTE_KEY = 'huss-huss-huss:muted'

export class SoundManager {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private compressor: DynamicsCompressorNode | null = null
  private buffers = new Map<SampleName, AudioBuffer>()
  private loadingPromise: Promise<void> | null = null
  private activeSources = new Set<AudioBufferSourceNode>()
  private muted: boolean
  private lastVoiceAt = -1
  private useSpeechFallback = false

  constructor() {
    this.muted = readMutedPreference()
  }

  isMuted(): boolean {
    return this.muted
  }

  async unlock(): Promise<void> {
    if (!this.context) {
      const AudioContextClass =
        window.AudioContext ??
        (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioContextClass) {
        this.useSpeechFallback = true
        return
      }

      try {
        this.context = new AudioContextClass()
        this.master = this.context.createGain()
        this.compressor = this.context.createDynamicsCompressor()
        this.compressor.threshold.value = -16
        this.compressor.knee.value = 22
        this.compressor.ratio.value = 8
        this.compressor.attack.value = 0.003
        this.compressor.release.value = 0.22
        this.master.gain.value = this.muted ? 0 : 0.9
        this.master.connect(this.compressor)
        this.compressor.connect(this.context.destination)
      } catch {
        this.useSpeechFallback = true
        return
      }
    }

    if (this.context.state === 'suspended') {
      try {
        await this.context.resume()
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

    if (this.context && this.master) {
      const now = this.context.currentTime
      this.master.gain.cancelScheduledValues(now)
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, now, 0.015)
    }

    if (muted) {
      if (typeof window.speechSynthesis !== 'undefined') {
        window.speechSynthesis.cancel()
      }
    }
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted)
    return this.muted
  }

  /**
   * Fires the iconic voice on every valid rep, plus a tiny synthesized impact.
   * A bounded voice pool keeps fast play punchy instead of turning into mush.
   */
  playHuss(streak = 1): void {
    if (this.muted) return

    const context = this.context
    if (!context) {
      this.speakHuss()
      return
    }

    if (context.state === 'suspended') {
      void context.resume()
    }

    if (!this.hasVoiceSample() || this.useSpeechFallback) {
      this.speakHuss()
      return
    }

    const now = context.currentTime
    const tooSoon = now - this.lastVoiceAt < 0.045
    this.punch(streak)

    if (tooSoon) return
    this.lastVoiceAt = now

    const rateJitter = 1 + (Math.random() - 0.5) * 0.06
    const streakLift = Math.min(0.22, Math.max(0, streak - 1) * 0.006)
    const activeCount = this.activeSources.size

    let sample: SampleName = 'trio'
    let gain = 0.72
    let rate = 1 + streakLift + rateJitter

    if (activeCount >= 5) {
      // Emergency feedback: a tight single syllable keeps every rep audible.
      sample = 'single'
      gain = 0.6
      rate = 1.32 + rateJitter
    } else if (activeCount >= 2) {
      sample = 'single'
      gain = 0.68
      rate = 1.08 + streakLift + rateJitter
    }

    const buffer = this.buffers.get(sample)
    if (!buffer) return

    this.playBuffer(buffer, gain, rate, (Math.random() - 0.5) * 0.12)

    // Mobile players get a little haptic high-five.
    if (streak === 1 && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10)
    }
  }

  playMilestone(): void {
    if (this.muted || !this.context) return
    const buffer = this.buffers.get('hype')
    if (buffer) {
      this.playBuffer(buffer, 0.4, 1.06, 0.25)
    }
  }

  playCountdownStep(step: 0 | 1 | 2 | 3): void {
    if (this.muted || !this.context) return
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

    // HUSS! — a riser plus the actual voice sample for impact.
    this.tone({
      frequency: 180,
      endFrequency: 720,
      duration: 0.5,
      type: 'sawtooth',
      gain: 0.09,
      at: now,
    })
    const single = this.buffers.get('single')
    if (single) {
      this.playBuffer(single, 0.85, 0.96, 0)
    } else {
      this.speakHuss()
    }
  }

  playUiClick(): void {
    if (this.muted || !this.context) return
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
    for (const source of this.activeSources) {
      try {
        source.stop()
      } catch {
        // noop
      }
    }
    this.activeSources.clear()
    if (this.context) {
      void this.context.close().catch(() => undefined)
      this.context = null
    }
  }

  private hasVoiceSample(): boolean {
    return this.buffers.has('trio') || this.buffers.has('single')
  }

  private async loadAssets(): Promise<void> {
    const context = this.context
    if (!context) return

    const names = Object.keys(SAMPLE_FILES) as SampleName[]
    await Promise.allSettled(
      names.map(async (name) => {
        const url = new URL(
          `${import.meta.env.BASE_URL}${SAMPLE_FILES[name]}`,
          window.location.href,
        ).href
        const response = await fetch(url, { cache: 'force-cache' })
        if (!response.ok) throw new Error(`Could not load ${name}`)
        const data = await response.arrayBuffer()
        const buffer = await context.decodeAudioData(data)
        this.buffers.set(name, buffer)
      }),
    )

    if (!this.hasVoiceSample()) {
      this.useSpeechFallback = true
    }
  }

  private punch(streak: number): void {
    if (!this.context) return
    const now = this.context.currentTime
    const pitch = 1 + Math.min(0.35, streak * 0.008)
    this.tone({
      frequency: 118 * pitch,
      endFrequency: 46,
      duration: 0.105,
      type: 'sine',
      gain: 0.14,
      at: now,
    })

    const noiseBuffer = this.context.createBuffer(1, 1000, this.context.sampleRate)
    const channel = noiseBuffer.getChannelData(0)
    for (let i = 0; i < channel.length; i += 1) {
      channel[i] = (Math.random() * 2 - 1) * (1 - i / channel.length)
    }
    const noise = this.context.createBufferSource()
    const filter = this.context.createBiquadFilter()
    const gain = this.context.createGain()
    noise.buffer = noiseBuffer
    filter.type = 'bandpass'
    filter.frequency.value = 1800
    filter.Q.value = 0.8
    gain.gain.setValueAtTime(0.055, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055)
    noise.connect(filter)
    filter.connect(gain)
    gain.connect(this.master ?? this.context.destination)
    noise.start(now)
    noise.stop(now + 0.06)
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

  private playBuffer(
    buffer: AudioBuffer,
    gainValue: number,
    rate: number,
    panValue: number,
  ): void {
    if (!this.context) return
    const source = this.context.createBufferSource()
    const gain = this.context.createGain()
    source.buffer = buffer
    source.playbackRate.value = Math.max(0.5, Math.min(2, rate))
    gain.gain.value = gainValue
    source.connect(gain)

    if (typeof this.context.createStereoPanner === 'function') {
      const panner = this.context.createStereoPanner()
      panner.pan.value = Math.max(-1, Math.min(1, panValue))
      gain.connect(panner)
      panner.connect(this.master ?? this.context.destination)
    } else {
      gain.connect(this.master ?? this.context.destination)
    }

    const sourceStart = this.context.currentTime
    this.activeSources.add(source)
    source.onended = () => {
      this.activeSources.delete(source)
      try {
        source.disconnect()
        gain.disconnect()
      } catch {
        // noop
      }
    }
    source.start(sourceStart)
    source.stop(sourceStart + buffer.duration / Math.max(0.5, Math.min(2, rate)) + 0.05)
  }

  private speakHuss(): void {
    if (this.muted) return
    if (typeof window.speechSynthesis === 'undefined') return
    try {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance('Huss! Huss! Huss!')
      utterance.rate = 1.35
      utterance.pitch = 1.1
      utterance.volume = 0.9
      window.speechSynthesis.speak(utterance)
    } catch {
      // Speech synthesis is a best-effort fallback.
    }
  }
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
