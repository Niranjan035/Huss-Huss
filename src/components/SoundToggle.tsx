import { Volume2, VolumeX } from 'lucide-react'

interface SoundToggleProps {
  muted: boolean
  onToggle: () => void
  compact?: boolean
}

export function SoundToggle({ muted, onToggle, compact = false }: SoundToggleProps) {
  const Icon = muted ? VolumeX : Volume2
  return (
    <button
      type="button"
      className={`sound-toggle${muted ? ' is-muted' : ''}${
        compact ? ' sound-toggle--compact' : ''
      }`}
      onClick={onToggle}
      aria-label="Game sounds"
      aria-pressed={!muted}
    >
      <Icon size={17} strokeWidth={2.3} />
      {!compact && <span>{muted ? 'SOUND OFF' : 'SOUND ON'}</span>}
    </button>
  )
}
