import { ArrowLeftRight, Hand } from 'lucide-react'

/** Purely decorative animated demo for the landing page. */
export function HandDemo() {
  return (
    <div className="hand-demo" aria-hidden="true">
      <div className="hand-demo__bar">
        <span className="live-chip">
          <span className="live-chip__dot" />
          LIVE DEMO
        </span>
        <span className="hand-demo__score">
          06<span>7</span>
        </span>
      </div>

      <div className="hand-demo__stage">
        <span className="hand-demo__ghost hand-demo__ghost--six">6</span>
        <span className="hand-demo__ghost hand-demo__ghost--seven">7</span>
        <span className="hand-demo__ring hand-demo__ring--one" />
        <span className="hand-demo__ring hand-demo__ring--two" />

        <div className="demo-hand demo-hand--left">
          <Hand strokeWidth={1.25} />
          <span className="demo-hand__shadow" />
          <span className="demo-hand__tag">UP</span>
        </div>

        <div className="demo-hand demo-hand--right">
          <Hand strokeWidth={1.25} />
          <span className="demo-hand__shadow" />
          <span className="demo-hand__tag">DOWN</span>
        </div>

        <span className="demo-huss demo-huss--one">HUSS!</span>
        <span className="demo-huss demo-huss--two">HUSS!</span>
        <span className="demo-huss demo-huss--three">HUSS!</span>

        <span className="hand-demo__streak">🔥 STREAK x7</span>
      </div>

      <div className="hand-demo__foot">
        <span>UP</span>
        <ArrowLeftRight size={18} />
        <span>DOWN</span>
        <small>REPEAT FOREVER</small>
      </div>
    </div>
  )
}
