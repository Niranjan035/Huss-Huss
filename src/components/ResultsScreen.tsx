import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  Flame,
  Gauge,
  Hand,
  Home,
  LoaderCircle,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react'
import { createScoreCardBlob } from '../game/scoreCard'
import type { GameResults } from '../game/types'
import { Brand } from './Brand'
import { SoundToggle } from './SoundToggle'

interface ResultsScreenProps {
  results: GameResults
  muted: boolean
  volume: number
  onToggleSound: () => void
  onVolumeChange: (volume: number) => void
  onPlayAgain: () => void
  onHome: () => void
}

type ShareState = 'idle' | 'sharing' | 'shared' | 'downloaded' | 'error'

const CONFETTI_COLORS = ['#d8ff3e', '#ff3f8e', '#f4f1e8', '#c084fc', '#38bdf8']

export function ResultsScreen({
  results,
  muted,
  volume,
  onToggleSound,
  onVolumeChange,
  onPlayAgain,
  onHome,
}: ResultsScreenProps) {
  const [cardUrl, setCardUrl] = useState<string | null>(null)
  const [shareState, setShareState] = useState<ShareState>('idle')
  const [displayScore, setDisplayScore] = useState(0)
  const cardBlobRef = useRef<Blob | null>(null)
  const cardUrlRef = useRef<string | null>(null)

  const confetti = useMemo(
    () =>
      Array.from({ length: 28 }, (_, index) => ({
        id: index,
        left: `${Math.random() * 100}%`,
        delay: `${Math.random() * 2.4}s`,
        duration: `${2.8 + Math.random() * 2.6}s`,
        color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
        rotate: `${Math.random() * 360}deg`,
        size: 6 + Math.random() * 9,
      })),
    [],
  )

  useEffect(() => {
    let cancelled = false
    void createScoreCardBlob(results)
      .then((blob) => {
        if (cancelled) return
        cardBlobRef.current = blob
        const url = URL.createObjectURL(blob)
        cardUrlRef.current = url
        setCardUrl(url)
      })
      .catch((error) => {
        console.error('Could not render score card', error)
        if (!cancelled) setShareState('error')
      })

    return () => {
      cancelled = true
      if (cardUrlRef.current) {
        URL.revokeObjectURL(cardUrlRef.current)
        cardUrlRef.current = null
      }
    }
  }, [results])

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplayScore(results.score)
      return
    }

    let frame = 0
    const start = performance.now()
    const duration = 900
    const animate = (now: number) => {
      const progress = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplayScore(Math.round(results.score * eased))
      if (progress < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [results.score])

  async function handleShare() {
    if (shareState === 'sharing') return
    setShareState('sharing')

    try {
      const blob = cardBlobRef.current ?? (await createScoreCardBlob(results))
      cardBlobRef.current = blob
      const safeScore = String(results.score).padStart(3, '0')
      const fileName = `huss-score-${safeScore}.png`
      const file = new File([blob], fileName, { type: 'image/png' })
      const shareText = `I scored ${results.score} HUSS points in 30 seconds. Rank: ${results.rank.name}. Think you can out-HUSS me?`

      const canShareFiles =
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        (() => {
          try {
            return navigator.canShare({ files: [file] })
          } catch {
            return false
          }
        })()

      if (canShareFiles) {
        try {
          await navigator.share({
            title: 'HUSS HUSS HUSS',
            text: shareText,
            files: [file],
          })
          setShareState('shared')
          return
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            setShareState('idle')
            return
          }
        }
      }

      downloadBlob(blob, fileName)
      try {
        await navigator.clipboard.writeText(
          `${shareText} ${window.location.href}`,
        )
      } catch {
        // Download still gives players a shareable card.
      }
      setShareState('downloaded')
    } catch (error) {
      console.error('Share failed', error)
      setShareState('error')
    }
  }

  const shareMessage =
    shareState === 'shared'
      ? 'Shared! Go collect your validation.'
      : shareState === 'downloaded'
        ? 'Score card downloaded + brag copied. Go start a group chat.'
        : shareState === 'error'
          ? 'Share card hit a snag. Screenshot the score and flex anyway.'
          : shareState === 'sharing'
            ? 'Rendering the evidence…'
            : 'A 1080×1350 certified score card is ready below.'

  return (
    <div className="screen results">
      <div className="results__glow results__glow--acid" />
      <div className="results__glow results__glow--pink" />
      <div className="confetti" aria-hidden="true">
        {confetti.map((piece) => (
          <span
            key={piece.id}
            className="confetti__piece"
            style={
              {
                left: piece.left,
                animationDelay: piece.delay,
                animationDuration: piece.duration,
                backgroundColor: piece.color,
                width: `${piece.size}px`,
                height: `${piece.size * 1.7}px`,
                '--confetti-rotate': piece.rotate,
              } as CSSProperties
            }
          />
        ))}
      </div>

      <header className="screen-nav results__nav">
        <Brand small onHome={onHome} />
        <div className="results__nav-actions">
          <span className="nav-note">THE EVIDENCE IS IN</span>
          <SoundToggle
            muted={muted}
            volume={volume}
            onToggle={onToggleSound}
            onVolumeChange={onVolumeChange}
            compact
          />
        </div>
      </header>

      <main className="results__main">
        <section className="results__copy">
          <div className="eyebrow">
            <span className="eyebrow__line" />
            CHALLENGE COMPLETE / 30 SECONDS
          </div>

          <h1 className="results__headline">{results.rank.headline}</h1>

          <div className="results__score-row">
            <div className="results__score">
              <span className="results__score-label">TOTAL POINTS</span>
              <span className="results__score-value" aria-label={`${results.score} HUSS points`}>
                {displayScore}
              </span>
            </div>
            <div
              className="rank-badge"
              style={{ '--rank-accent': results.rank.accent } as CSSProperties}
            >
              <span className="rank-badge__emoji">{results.rank.emoji}</span>
              <span>
                <small>YOUR RANK</small>
                <strong>{results.rank.name}</strong>
              </span>
            </div>
          </div>

          <p className="results__tagline">{results.rank.tagline}</p>

          <div className="results__stats">
            <div className="result-stat">
              <Flame size={18} />
              <span>BEST COMBO</span>
              <b>x{results.bestCombo}</b>
            </div>
            <div className="result-stat">
              <Gauge size={18} />
              <span>SLICES / SEC</span>
              <b>{results.slicesPerSecond.toFixed(1)}</b>
            </div>
            <div className="result-stat">
              <Hand size={18} />
              <span>L / R SPLIT</span>
              <b>
                {results.slicesByHand.Left} · {results.slicesByHand.Right}
              </b>
            </div>
          </div>

          <div className="next-rank">
            <Trophy size={16} />
            {results.nextRank ? (
              <span>
                <b>{results.toNextRank} more HUSS</b> to unlock{' '}
                <strong style={{ color: results.nextRank.accent }}>
                  {results.nextRank.name}
                </strong>
              </span>
            ) : (
              <span>
                Maximum rank. <b>There is nothing left to HUSS.</b>
              </span>
            )}
          </div>

          <div className="results__actions">
            <button type="button" className="btn btn--primary btn--wide" onClick={onPlayAgain}>
              PLAY AGAIN <RotateCcw size={19} />
            </button>
            <button
              type="button"
              className="btn btn--hot btn--wide"
              onClick={() => void handleShare()}
              disabled={shareState === 'sharing'}
            >
              {shareState === 'sharing' ? (
                <LoaderCircle size={19} className="spin" />
              ) : (
                <Share2 size={19} />
              )}
              SHARE SCORE
            </button>
            <button type="button" className="btn btn--ghost" onClick={onHome}>
              <Home size={17} /> HOME
            </button>
          </div>

          <p className={`share-message${shareState === 'error' ? ' is-error' : ''}`} aria-live="polite">
            <Sparkles size={14} /> {shareMessage}
          </p>
        </section>

        <aside className="results__card" aria-label="Shareable HUSS score card">
          <div className="score-card-frame">
            {cardUrl ? (
              <img
                src={cardUrl}
                alt={`Score card: ${results.score} HUSS, rank ${results.rank.name}`}
                className="score-card-image"
              />
            ) : (
              <div className="score-card-loading">
                <LoaderCircle size={28} className="spin" />
                <span>PRINTING THE EVIDENCE</span>
              </div>
            )}
            <span className="score-card-frame__tape">CERTIFIED</span>
          </div>
          <div className="results__card-caption">
            <span>
              <ShieldCheck size={14} /> MADE ON YOUR DEVICE
            </span>
            <button type="button" onClick={() => void handleShare()}>
              SAVE CARD
            </button>
          </div>
        </aside>
      </main>

      <footer className="results__footer">
        <span>HUSS HUSS HUSS · 6·7 FOREVER</span>
        <span className="results__footer-mid">
          {results.score >= 76
            ? 'TOUCH GRASS. YOU HAVE WON.'
            : 'THE ONLY WAY IS MORE HUSS.'}
        </span>
        <span>NO CAMERA FOOTAGE WAS SAVED</span>
      </footer>
    </div>
  )
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
