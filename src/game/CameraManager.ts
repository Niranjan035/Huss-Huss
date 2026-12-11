export type CameraErrorCode =
  | 'permission-denied'
  | 'no-camera'
  | 'camera-busy'
  | 'insecure-context'
  | 'unsupported'
  | 'camera-failed'

export class CameraError extends Error {
  code: CameraErrorCode

  constructor(code: CameraErrorCode, message: string) {
    super(message)
    this.name = 'CameraError'
    this.code = code
  }
}

export class CameraManager {
  private stream: MediaStream | null = null
  private video: HTMLVideoElement | null = null
  onEnded: (() => void) | null = null

  isActive(): boolean {
    return Boolean(this.stream?.active)
  }

  getStream(): MediaStream | null {
    return this.stream
  }

  async start(video: HTMLVideoElement): Promise<MediaStream> {
    if (!window.isSecureContext) {
      throw new CameraError(
        'insecure-context',
        "Camera access needs a secure connection. Use localhost or HTTPS.",
      )
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new CameraError(
        'unsupported',
        "This browser can't access the camera. Try the latest Chrome, Edge, or Safari.",
      )
    }

    this.stop()
    this.video = video

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 60 },
        },
      })
    } catch (error) {
      throw mapCameraError(error)
    }

    this.stream = stream

    for (const track of stream.getVideoTracks()) {
      track.addEventListener(
        'ended',
        () => {
          if (this.stream === stream) {
            this.onEnded?.()
          }
        },
        { once: true },
      )
    }

    video.muted = true
    video.playsInline = true
    video.srcObject = stream

    try {
      await waitForVideo(video)
      await video.play()
    } catch (error) {
      this.stop()
      throw new CameraError(
        'camera-failed',
        'The camera stream started but could not be displayed. Try reloading the page.',
      )
    }

    return stream
  }

  stop(): void {
    const stream = this.stream
    this.stream = null

    if (this.video) {
      try {
        this.video.pause()
      } catch {
        // noop
      }
      this.video.srcObject = null
      this.video = null
    }

    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop()
      }
    }
  }
}

function waitForVideo(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA && video.videoWidth > 0) {
    return Promise.resolve()
  }

  return new Promise((resolve, reject) => {
    let settled = false
    const timeout = window.setTimeout(() => {
      cleanup()
      reject(new Error('Camera metadata timeout'))
    }, 10000)

    const onReady = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve()
    }

    const onError = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error('Camera video element failed'))
    }

    const cleanup = () => {
      window.clearTimeout(timeout)
      video.removeEventListener('loadedmetadata', onReady)
      video.removeEventListener('canplay', onReady)
      video.removeEventListener('error', onError)
    }

    video.addEventListener('loadedmetadata', onReady, { once: true })
    video.addEventListener('canplay', onReady, { once: true })
    video.addEventListener('error', onError, { once: true })
  })
}

function mapCameraError(error: unknown): CameraError {
  if (error instanceof CameraError) return error

  const name = error instanceof DOMException ? error.name : ''

  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return new CameraError(
        'permission-denied',
        "Camera permission was blocked. Allow camera access in your browser settings, then try again.",
      )
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return new CameraError(
        'no-camera',
        "No camera was found. Plug one in, or open this on a phone with a front camera.",
      )
    case 'NotReadableError':
    case 'TrackStartError':
      return new CameraError(
        'camera-busy',
        "Your camera is busy in another app or tab. Close it, then try again.",
      )
    case 'OverconstrainedError':
      return new CameraError(
        'no-camera',
        "This camera can't provide a usable video feed. Try another camera.",
      )
    case 'TypeError':
      return new CameraError(
        'insecure-context',
        "Camera access needs a secure connection. Use localhost or HTTPS.",
      )
    case 'AbortError':
      return new CameraError(
        'camera-failed',
        'The camera stopped before it was ready. Give it another shot.',
      )
    default:
      return new CameraError(
        'camera-failed',
        'The camera could not be started. Check your browser permissions and try again.',
      )
  }
}
