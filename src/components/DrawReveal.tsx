import { useLanguage } from '../language'
import { translate, locale } from '../language'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Avatar, Knit } from './ui'
import { usePreferences } from '../pages/Settings'

type Person = { name: string; avatar: string }
type Stage = 'spin' | 'box' | 'open'

const CAPTION: Record<Stage, string> = {
  spin: 'Перемешиваем имена…',
  box: 'Упаковываем…',
  open: 'Жребий брошен!',
}

export default function DrawReveal({
  members,
  recipient,
  budget,
  onClose,
}: {
  members: Person[]
  recipient: Person
  budget: string
  onClose: () => void
}) {
  useLanguage()

  const [prefs] = usePreferences()
  const reduce =
    !prefs.motion || (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  const [stage, setStage] = useState<Stage>(reduce ? 'open' : 'spin')

  useEffect(() => {
    if (reduce) {
      setStage('open')
      return
    }
    const a = setTimeout(() => setStage((s) => (s === 'spin' ? 'box' : s)), 2600)
    const b = setTimeout(() => setStage('open'), 4000)
    return () => {
      clearTimeout(a)
      clearTimeout(b)
    }
  }, [reduce])

  const flakes = useMemo(
    () =>
      Array.from(
        { length: 28 },
        (_, i) =>
          ({
            '--x': `${(i * 37) % 100}%`,
            '--d': `${4 + (i % 5)}s`,
            '--dl': `${(i % 7) * 0.45}s`,
            '--s': `${i % 3 === 0 ? 8 : 5}px`,
          }) as CSSProperties,
      ),
    [],
  )

  const ring = members.slice(0, 10)
  return (
    <div className="reveal" role="dialog" aria-modal="true" aria-label={translate('Жеребьёвка')}>
      <Knit />
      {stage === 'open' && (
        <div className="snow" aria-hidden="true">
          {flakes.map((st, i) => (
            <span key={i} className="flake" style={st} />
          ))}
        </div>
      )}
      <button className="reveal-skip" onClick={() => (stage === 'open' ? onClose() : setStage('open'))}>
        {stage === 'open' ? translate('Закрыть') : translate('Пропустить')}
      </button>

      <p key={stage} className="reveal-caption" aria-live="polite">
        {translate(CAPTION[stage])}
      </p>

      <div className="stage">
        <div className={'ring-wrap' + (stage === 'spin' ? '' : ' gone')} aria-hidden="true">
          <div className="ring">
            {ring.map((m, i) => (
              <div key={i} className="ring-item" style={{ '--a': `${(360 / ring.length) * i}deg` } as CSSProperties}>
                <div className="ring-face">
                  <Avatar name={m.avatar} size={58} />
                  <span>{m.name}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {stage !== 'spin' && (
          <div className={'gift' + (stage === 'open' ? ' open' : '')} aria-hidden="true">
            <svg className="gift-body" width="150" height="150" viewBox="0 0 150 150">
              <g className="lid">
                <path
                  d="M75 30 C55 0 35 14 55 30 Z M75 30 C95 0 115 14 95 30 Z"
                  fill="#E3B23C"
                  stroke="#1A1A17"
                  strokeWidth="3"
                />
                <rect x="14" y="30" width="122" height="30" rx="4" fill="#BE2A2F" stroke="#1A1A17" strokeWidth="3" />
                <rect x="66" y="30" width="18" height="30" fill="#E3B23C" />
              </g>
              <g className="box">
                <rect x="22" y="60" width="106" height="82" rx="4" fill="#BE2A2F" stroke="#1A1A17" strokeWidth="3" />
                <rect x="66" y="61.5" width="18" height="79" fill="#E3B23C" />
                <path
                  d="M30 76h12M30 92h12M30 108h12M108 76h12M108 92h12M108 108h12"
                  stroke="#F3C3C0"
                  strokeWidth="2"
                  strokeDasharray="4 4"
                />
              </g>
            </svg>
          </div>
        )}

        {stage === 'open' && (
          <div className="reveal-tag">
            <div className="tag-swing label-tag">
              <Avatar name={recipient.avatar} size={76} />
              <span className="muted" style={{ fontSize: 15, fontWeight: 500 }}>
                {translate('\n\t\t\t\t\t\t\t\tВы Тайный Санта для\n\t\t\t\t\t\t\t')}
              </span>
              <span className="display reveal-name" aria-label={recipient.name}>
                {[...recipient.name.toUpperCase()].map((ch, i) => (
                  <span key={i} className="ltr" style={{ '--i': i } as CSSProperties} aria-hidden="true">
                    {ch === ' ' ? ' ' : ch}
                  </span>
                ))}
              </span>
              <span className="muted small">{budget}</span>
            </div>
          </div>
        )}
      </div>

      <div className="reveal-foot">
        {stage === 'open' && (
          <button className="btn mustard block reveal-cta" onClick={onClose}>
            {translate('\n\t\t\t\t\t\tПосмотреть вишлист\n\t\t\t\t\t')}
          </button>
        )}
        <p className="small" style={{ margin: 0, opacity: 0.85, textAlign: 'center' }}>
          {translate('\n\t\t\t\t\tКто чей Санта, не знает никто, даже организатор.\n\t\t\t\t')}
        </p>
      </div>
      <Knit />
    </div>
  )
}
