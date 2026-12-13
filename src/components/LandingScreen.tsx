import { ArrowRight, Camera, Clock3, Hand, ShieldCheck, Sparkles } from 'lucide-react'
import { Brand } from './Brand'
import { HandDemo } from './HandDemo'
import { SoundToggle } from './SoundToggle'

interface LandingScreenProps {
  muted: boolean
  volume: number
  onToggleSound: () => void
  onVolumeChange: (volume: number) => void
  onStart: () => void
}

const TICKER_ITEMS = [
  'HUSS HUSS HUSS',
  'MOVE YOUR HANDS',
  '6 · 7',
  '30 SECONDS',
  'NO UPLOADS',
  'CERTIFIED MEME PHYSICS',
  'DIGNITY OPTIONAL',
]

export function LandingScreen({
  muted,
  volume,
  onToggleSound,
  onVolumeChange,
  onStart,
}: LandingScreenProps) {
  return (
    <div className="screen landing">
      <div className="landing__glow landing__glow--acid" />
      <div className="landing__glow landing__glow--pink" />

      <header className="landing__nav">
        <Brand />
        <div className="landing__nav-side">
          <span className="nav-note">CAMERA ON. DIGNITY OFF.</span>
          <SoundToggle
            muted={muted}
            volume={volume}
            onToggle={onToggleSound}
            onVolumeChange={onVolumeChange}
          />
        </div>
      </header>

      <main className="landing__hero">
        <section className="landing__copy">
          <div className="eyebrow-sticker">
            <span className="eyebrow-sticker__dot" />
            THE 6·7 CHALLENGE
            <span className="eyebrow-sticker__sup">™</span>
          </div>

          <h1 className="hero-title" aria-label="HUSS HUSS HUSS">
            <span className="hero-title__line hero-title__line--one">
              HUSS<span className="hero-title__bang">!</span>
            </span>
            <span className="hero-title__line hero-title__line--two">HUSS</span>
            <span className="hero-title__line hero-title__line--three">
              HUSS<span className="hero-title__star">✦</span>
            </span>
          </h1>

          <p className="landing__subtitle">
            Let&apos;s see how much <span>HUSS</span> you&apos;ve got.
          </p>
          <p className="landing__support">
            Move your hands. Make some noise. Become a HUSS legend.
          </p>

          <div className="landing__cta-wrap">
            <button type="button" className="btn btn--primary btn--hero" onClick={onStart}>
              <span>START CHALLENGE</span>
              <span className="btn__icon">
                <ArrowRight size={24} strokeWidth={2.6} />
              </span>
            </button>
            <span className="btn-note">
              <Sparkles size={15} />
              30 seconds of pure 6-7
            </span>
          </div>

          <div className="meta-row" aria-label="Challenge requirements">
            <span className="meta-pill">
              <Clock3 size={16} /> 30-SECOND CHALLENGE
            </span>
            <span className="meta-pill">
              <Camera size={16} /> CAMERA REQUIRED
            </span>
            <span className="meta-pill">
              <ShieldCheck size={16} /> 100% LOCAL
            </span>
          </div>

          <p className="landing__privacy">
            No video recording. No uploading. Just you, your hands, and the
            consequences.
          </p>
        </section>

        <section className="landing__visual" aria-label="Animated hand movement demo">
          <div className="visual-tape">CAUTION: EXTREME HUSS AHEAD</div>
          <HandDemo />
          <div className="visual-note">
            <Hand size={18} />
            <span>
              PALMS IN. EYES UP.
              <strong>COMMIT TO THE BIT.</strong>
            </span>
          </div>
          <div className="visual-badge" aria-hidden="true">
            <span>30</span>
            <small>SEC OF</small>
            <strong>HUSS</strong>
          </div>
        </section>
      </main>

      <footer className="landing__footer">
        <div className="ticker" aria-hidden="true">
          <div className="ticker__track">
            {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, index) => (
              <span key={`${item}-${index}`} className="ticker__item">
                {item}
                <span className="ticker__star">✦</span>
              </span>
            ))}
          </div>
        </div>
        <div className="landing__footer-row">
          <span>HUSS HUSS HUSS © {new Date().getFullYear()}</span>
          <span className="landing__footer-mid">MADE FOR THE 6-7 LORE</span>
          <span className="landing__footer-privacy">
            <ShieldCheck size={14} /> PROCESSED ON THIS DEVICE
          </span>
        </div>
      </footer>
    </div>
  )
}
