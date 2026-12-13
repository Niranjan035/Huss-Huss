import type { Viewport } from './types'

/**
 * Projects a normalized camera coordinate into stage-normalized space.
 *
 * The video is mirrored and displayed with `object-fit: cover`, so the blade
 * must be projected exactly like the video pixels are. Without a viewport we
 * fall back to a plain horizontal mirror, which keeps unit tests simple.
 */
export function projectToStage(
  viewport: Viewport | null,
  x: number,
  y: number,
): { x: number; y: number } {
  if (!isUsableViewport(viewport)) {
    return { x: 1 - x, y }
  }

  const scale = Math.max(
    viewport.stageWidth / viewport.videoWidth,
    viewport.stageHeight / viewport.videoHeight,
  )
  const displayedWidth = viewport.videoWidth * scale
  const displayedHeight = viewport.videoHeight * scale
  const offsetX = (viewport.stageWidth - displayedWidth) / 2
  const offsetY = (viewport.stageHeight - displayedHeight) / 2
  const displayX = offsetX + x * displayedWidth

  return {
    x: (viewport.stageWidth - displayX) / viewport.stageWidth,
    y: (offsetY + y * displayedHeight) / viewport.stageHeight,
  }
}

export function isUsableViewport(
  viewport: Viewport | null,
): viewport is Viewport {
  return Boolean(
    viewport &&
      viewport.videoWidth > 0 &&
      viewport.videoHeight > 0 &&
      viewport.stageWidth > 0 &&
      viewport.stageHeight > 0,
  )
}
