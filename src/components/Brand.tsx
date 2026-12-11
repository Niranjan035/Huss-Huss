interface BrandProps {
  onHome?: () => void
  small?: boolean
}

export function Brand({ onHome, small = false }: BrandProps) {
  const content = (
    <>
      <span className="brand__mark" aria-hidden="true">
        H<sup>3</sup>
      </span>
      <span className="brand__word">
        HUSS<span className="brand__dot">·</span>HUSS<span className="brand__dot">·</span>HUSS
      </span>
    </>
  )

  if (onHome) {
    return (
      <button
        type="button"
        className={`brand brand--button${small ? ' brand--small' : ''}`}
        onClick={onHome}
        aria-label="Back to the HUSS home screen"
      >
        {content}
      </button>
    )
  }

  return <div className={`brand${small ? ' brand--small' : ''}`}>{content}</div>
}
