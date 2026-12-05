import { useLanguage } from '../language'
import { translate, locale } from '../language'
import { useEffect, useState } from 'react'

export function GiftoLogo({ className = '' }: { className?: string }) {
  useLanguage()

  return (
    <span className={`gifto-brand ${className}`}>
      <img className="gifto-logo logo-original" src="/gifto/logo-3d-white.png" alt="Gifto" />
      <img className="gifto-logo logo-cream" src="/gifto/logo-3d.png" alt="Gifto" />
    </span>
  )
}

export default function GiftoIntro({ onDone }: { onDone: () => void }) {
  useLanguage()

  const [phase, setPhase] = useState(0)
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timers = reduced
      ? [window.setTimeout(onDone, 0)]
      : [
          window.setTimeout(() => setPhase(1), 450),
          window.setTimeout(() => setPhase(2), 950),
          window.setTimeout(() => setPhase(3), 1550),
          window.setTimeout(() => setPhase(4), 2900),
          window.setTimeout(onDone, 3350),
        ]
    return () => timers.forEach(window.clearTimeout)
  }, [onDone])
  return (
    <div
      className={`gifto-intro ${phase === 4 ? 'gifto-intro-out' : ''}`}
      role="status"
      aria-label={translate('Добро пожаловать в Gifto')}
    >
      <div className="gifto-intro-art" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <img key={i} src={`/gifto/intro-${i}.webp`} className={Math.min(phase, 2) === i ? 'visible' : ''} alt="" />
        ))}
      </div>
      <div className={`gifto-intro-brand ${phase >= 3 ? 'visible' : ''}`}>
        <GiftoLogo />
      </div>
      <div className="gifto-snow" aria-hidden="true">
        {Array.from({ length: 36 }, (_, i) => (
          <i
            key={i}
            style={{
              left: `${(i * 37 + 11) % 100}%`,
              width: `${3 + (i % 5)}px`,
              height: `${3 + (i % 5)}px`,
              animationDuration: `${2.4 + (i % 7) * 0.37}s`,
              animationDelay: `-${(i % 13) * 0.31}s`,
              opacity: 0.35 + (i % 5) * 0.13,
            }}
          />
        ))}
      </div>
      <button className="gifto-skip" onClick={onDone}>
        {translate('Пропустить')}
      </button>
    </div>
  )
}
