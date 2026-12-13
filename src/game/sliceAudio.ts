import type { GameSession } from './GameSession'
import type { SoundManager } from './SoundManager'
import type { SliceEvent } from './types'

/**
 * The single bridge between a confirmed slice and the authentic recording.
 *
 * `GameEngine` only emits a `slice` event after the blade has actually cut an
 * object, and it removes that object from play before returning. That means
 * this listener fires exactly once per sliced object — never for a fingertip
 * that merely brushes an object without a qualifying swipe.
 */
export function connectSliceAudio(
  session: GameSession,
  sound: SoundManager,
): () => void {
  return session.on('slice', (slice: SliceEvent) => {
    sound.playHuss(slice.combo)
  })
}
