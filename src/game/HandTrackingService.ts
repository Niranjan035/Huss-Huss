import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision'
import type { HandFrame, HandLabel, NormalizedPoint, TrackedHand } from './types'

export type HandTrackingProgress = (stage: 'wasm' | 'model' | 'ready') => void

export class HandTrackingService {
  private landmarker: HandLandmarker
  private lastTimestamp = -1
  private lastVideoTime = -1
  private delegate: 'GPU' | 'CPU' = 'CPU'

  private constructor(landmarker: HandLandmarker, delegate: 'GPU' | 'CPU') {
    this.landmarker = landmarker
    this.delegate = delegate
  }

  static async create(onProgress?: HandTrackingProgress): Promise<HandTrackingService> {
    const base = import.meta.env.BASE_URL
    const wasmPath = new URL(`${base}wasm`, window.location.href).href
    const modelPath = new URL(`${base}models/hand_landmarker.task`, window.location.href).href

    onProgress?.('wasm')
    const fileset = await FilesetResolver.forVisionTasks(wasmPath)

    onProgress?.('model')
    const options = {
      baseOptions: {
        modelAssetPath: modelPath,
      },
      runningMode: 'VIDEO' as const,
      numHands: 2,
      // Slightly more forgiving than the defaults: a hand at the edge of frame
      // or pointing toward the camera should keep tracking instead of blinking
      // out. False positives are filtered later by the slice-confidence gate.
      minHandDetectionConfidence: 0.4,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.35,
    }

    let landmarker: HandLandmarker
    let delegate: 'GPU' | 'CPU' = 'GPU'

    try {
      landmarker = await HandLandmarker.createFromOptions(fileset, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: 'GPU' },
      })
    } catch {
      delegate = 'CPU'
      landmarker = await HandLandmarker.createFromOptions(fileset, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: 'CPU' },
      })
    }

    onProgress?.('ready')
    return new HandTrackingService(landmarker, delegate)
  }

  getDelegate(): 'GPU' | 'CPU' {
    return this.delegate
  }

  /**
   * Runs one synchronous detection pass against the current video frame.
   * Returns null when there is no new frame to process.
   */
  detect(video: HTMLVideoElement, timestamp: number): HandFrame | null {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null
    if (video.videoWidth === 0 || video.videoHeight === 0) return null
    if (video.currentTime === this.lastVideoTime) return null

    this.lastVideoTime = video.currentTime
    const safeTimestamp =
      timestamp <= this.lastTimestamp ? this.lastTimestamp + 0.01 : timestamp
    this.lastTimestamp = safeTimestamp

    const result = this.landmarker.detectForVideo(video, safeTimestamp)
    return {
      hands: mapResult(result),
      timestamp: safeTimestamp,
    }
  }

  close(): void {
    try {
      this.landmarker.close()
    } catch {
      // The wasm task may already be torn down.
    }
  }
}

function mapResult(result: HandLandmarkerResult): TrackedHand[] {
  const hands: TrackedHand[] = []

  result.landmarks.forEach((landmarks, index) => {
    if (landmarks.length < 21) return

    const handedness = result.handedness[index]?.[0]
    const rawLabel = handedness?.categoryName
    const label: HandLabel =
      rawLabel === 'Left' || rawLabel === 'Right'
        ? rawLabel
        : index === 0
          ? 'Left'
          : 'Right'
    const confidence = handedness?.score ?? 0.5

    const points: NormalizedPoint[] = landmarks.map((point) => ({
      x: point.x,
      y: point.y,
      z: point.z,
    }))

    const palmPoints = [0, 5, 9, 13, 17]
    const palmX =
      palmPoints.reduce((sum, pointIndex) => sum + points[pointIndex].x, 0) /
      palmPoints.length
    const palmY =
      palmPoints.reduce((sum, pointIndex) => sum + points[pointIndex].y, 0) /
      palmPoints.length
    const palmSize = Math.max(
      0.02,
      Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y),
    )

    hands.push({
      label,
      confidence,
      landmarks: points,
      palmX,
      palmY,
      palmSize,
    })
  })

  // MediaPipe can briefly report the same handedness twice while hands cross.
  // Keep the most confident track so a single hand cannot be scored twice.
  const deduped = new Map<HandLabel, TrackedHand>()
  for (const hand of hands) {
    const existing = deduped.get(hand.label)
    if (!existing || hand.confidence > existing.confidence) {
      deduped.set(hand.label, hand)
    }
  }

  return Array.from(deduped.values())
}
