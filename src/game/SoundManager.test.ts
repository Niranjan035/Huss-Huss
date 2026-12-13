import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameSession } from './GameSession'
import { connectSliceAudio } from './sliceAudio'
import { SoundManager } from './SoundManager'
import type { SliceEvent } from './types'

class FakeParam {
  value = 0
  setValueAtTime(value: number): void {
    this.value = value
  }
  exponentialRampToValueAtTime(value: number): void {
    this.value = value
  }
  cancelScheduledValues(): void {}
  setTargetAtTime(value: number): void {
    this.value = value
  }
}

class FakeNode {
  connect(): void {}
  disconnect(): void {}
}

class FakeGain extends FakeNode {
  gain = new FakeParam()
}

class FakeCompressor extends FakeNode {
  threshold = new FakeParam()
  knee = new FakeParam()
  ratio = new FakeParam()
  attack = new FakeParam()
  release = new FakeParam()
}

class FakeSource extends FakeNode {
  buffer: { duration: number } | null = null
  playbackRate = new FakeParam()
  onended: (() => void) | null = null
  started = false
  stopped = false
  start(): void {
    this.started = true
    startedSources.push(this)
  }
  stop(): void {
    this.stopped = true
  }
}

class FakeOscillator extends FakeNode {
  type = ''
  frequency = new FakeParam()
  start(): void {}
  stop(): void {}
}

class FakeContext {
  state: AudioContextState = 'running'
  currentTime = 0
  destination = new FakeNode()
  createGain(): FakeGain {
    return new FakeGain()
  }
  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor()
  }
  createBufferSource(): FakeSource {
    return new FakeSource()
  }
  createOscillator(): FakeOscillator {
    return new FakeOscillator()
  }
  async decodeAudioData(): Promise<{ duration: number }> {
    return { duration: 1.02 }
  }
  async resume(): Promise<void> {
    this.state = 'running'
  }
  async close(): Promise<void> {
    this.state = 'closed'
  }
}

let startedSources: FakeSource[] = []
const storage = new Map<string, string>()

beforeEach(() => {
  startedSources = []
  storage.clear()
  vi.stubGlobal('window', {
    AudioContext: FakeContext as unknown as typeof AudioContext,
    location: { href: 'http://localhost/' },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value)
      },
    },
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(8),
    })),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SoundManager slice audio', () => {
  it('requests the authentic recording once per successful slice', async () => {
    const sound = new SoundManager()
    await sound.unlock()
    startedSources = []

    for (let index = 0; index < 10; index += 1) {
      sound.playHuss(index + 1)
    }

    expect(startedSources).toHaveLength(10)
    expect(startedSources.every((source) => source.started)).toBe(true)
    expect(startedSources.every((source) => source.playbackRate.value === 1)).toBe(true)
    sound.destroy()
  })

  it('never plays while muted or at zero volume', async () => {
    const sound = new SoundManager()
    await sound.unlock()
    startedSources = []

    sound.setMuted(true)
    sound.playHuss()
    expect(startedSources).toHaveLength(0)

    sound.setMuted(false)
    sound.setVolume(0)
    sound.playHuss()
    expect(startedSources).toHaveLength(0)

    sound.setVolume(0.4)
    sound.playHuss()
    expect(startedSources).toHaveLength(1)
    sound.destroy()
  })

  it('applies the requested volume to the master gain', async () => {
    const sound = new SoundManager()
    await sound.unlock()
    sound.setVolume(0.4)

    const master = (sound as unknown as { master: FakeGain }).master
    expect(master.gain.value).toBeCloseTo(0.4, 5)
    sound.destroy()
  })

  it('keeps at most two overlapping copies playing', async () => {
    const sound = new SoundManager()
    await sound.unlock()
    startedSources = []

    for (let index = 0; index < 6; index += 1) sound.playHuss()

    expect(startedSources).toHaveLength(6)
    expect(startedSources.filter((source) => !source.stopped)).toHaveLength(2)
    sound.destroy()
  })

  it('queues every slice while the clip is still decoding', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await gate
        return {
          ok: true,
          arrayBuffer: async () => new ArrayBuffer(8),
        }
      }),
    )

    const sound = new SoundManager()
    const unlocking = sound.unlock()
    for (let index = 0; index < 10; index += 1) sound.playHuss()
    release()
    await unlocking

    expect(startedSources).toHaveLength(10)
    sound.destroy()
  })

  it('connects every confirmed slice event to a playback request', async () => {
    const sound = new SoundManager()
    await sound.unlock()
    startedSources = []

    const listeners = new Set<(slice: SliceEvent) => void>()
    const session = {
      on: (event: string, listener: (slice: SliceEvent) => void) => {
        if (event === 'slice') listeners.add(listener)
        return () => listeners.delete(listener)
      },
    } as unknown as GameSession

    const disconnect = connectSliceAudio(session, sound)
    for (let index = 0; index < 10; index += 1) {
      const slice: SliceEvent = {
        hand: 'Left',
        timestamp: index,
        score: index + 1,
        combo: index + 1,
        bestCombo: index + 1,
        multiplier: 1,
        points: 1,
        bonus: false,
        variant: 'fruit',
        objectKind: 'LIME',
        color: '#d8ff3e',
        x: 0.5,
        y: 0.5,
        sliceAngle: 0,
      }
      for (const listener of [...listeners]) listener(slice)
    }

    expect(startedSources).toHaveLength(10)
    disconnect()
    expect(listeners.size).toBe(0)
    sound.destroy()
  })
})
