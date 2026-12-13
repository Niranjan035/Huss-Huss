import { useEffect, useId, useRef, useState } from 'react'
import { SlidersHorizontal, Volume2, VolumeX } from 'lucide-react'

interface SoundToggleProps {
  muted: boolean
  volume: number
  onToggle: () => void
  onVolumeChange: (volume: number) => void
  compact?: boolean
}

export function SoundToggle({
  muted,
  volume,
  onToggle,
  onVolumeChange,
  compact = false,
}: SoundToggleProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const silent = muted || volume <= 0
  const Icon = silent ? VolumeX : Volume2
  const percent = Math.round(volume * 100)

  useEffect(() => {
    if (!open) return

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      event.stopPropagation()
    }

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  return (
    <div
      className={`sound-control${compact ? ' sound-control--compact' : ''}`}
      ref={rootRef}
    >
      <button
        type="button"
        className={`sound-toggle${silent ? ' is-muted' : ''}${
          compact ? ' sound-toggle--compact' : ''
        }`}
        onClick={onToggle}
        aria-label="Game sounds"
        aria-pressed={!silent}
      >
        <Icon size={17} strokeWidth={2.3} />
        {!compact && <span>{silent ? 'SOUND OFF' : 'SOUND ON'}</span>}
      </button>

      <button
        type="button"
        className="sound-volume-toggle"
        aria-label={`Volume, ${percent} percent`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <SlidersHorizontal size={15} strokeWidth={2.3} />
      </button>

      {open && (
        <div id={panelId} className="volume-popover" role="group" aria-label="Volume control">
          <div className="volume-popover__head">
            <span>VOLUME</span>
            <span>{percent}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={percent}
            aria-label="Game volume"
            onChange={(event) => onVolumeChange(Number(event.target.value) / 100)}
          />
        </div>
      )}
    </div>
  )
}
