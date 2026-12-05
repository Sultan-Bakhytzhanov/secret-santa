import { useLanguage } from '../language'
import { translate, language } from '../language'
import { useEffect, useState } from 'react'

const plural = (n: number, [one, few, many]: string[]) =>
  language() === 'kk'
    ? one
    : language() === 'en'
      ? n === 1
        ? one
        : many
      : n % 10 === 1 && n % 100 !== 11
        ? one
        : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)
          ? few
          : many

// Отсчёт до дня вручения: дни, часы, минуты, секунды
export default function Countdown({ date }: { date: string | null }) {
  useLanguage()

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  if (!date) return null

  const left = Math.max(0, new Date(date + 'T00:00:00+05:00').getTime() - now)
  if (left === 0)
    return (
      <div className="countdown done">
        <span className="display" style={{ fontSize: 20 }}>
          {translate('Сегодня вручаем подарки!')}
        </span>
      </div>
    )
  const s = Math.floor(left / 1000)
  const parts: [number, string[]][] = [
    [Math.floor(s / 86400), [translate('день'), translate('дня'), translate('дней')]],
    [Math.floor(s / 3600) % 24, [translate('час'), translate('часа'), translate('часов')]],
    [Math.floor(s / 60) % 60, [translate('минута'), translate('минуты'), translate('минут')]],
    [s % 60, [translate('секунда'), translate('секунды'), translate('секунд')]],
  ]
  return (
    <div className="countdown" role="timer" aria-label={translate('До дня вручения')}>
      <span className="label" style={{ color: 'inherit', opacity: 0.9 }}>
        {translate('До дня вручения')}
      </span>
      <div className="cd-row">
        {parts.map(([n, w], i) => (
          <div key={i} className="cd-cell">
            <span className="display cd-num">{String(n).padStart(2, '0')}</span>
            <span className="cd-word">{plural(n, w)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
