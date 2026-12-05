import { useLanguage, setLanguage, tr, type Language } from '../language'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Header, TabBar } from '../components/ui'
import { SeasonPicker, useSeason } from './Seasonal'
const defaults = { theme: 'festive', motion: true, branches: true, snow: true } as const
type Prefs = { theme: 'festive' | 'dark' | 'light'; motion: boolean; branches: boolean; snow: boolean }
function read(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem('gifto-settings') || '{}')
    return {
      theme: ['festive', 'dark', 'light'].includes(p.theme) ? p.theme : defaults.theme,
      motion: typeof p.motion === 'boolean' ? p.motion : !matchMedia('(prefers-reduced-motion: reduce)').matches,
      branches: p.branches !== false,
      snow: p.snow !== false,
    }
  } catch {
    return { ...defaults }
  }
}
export function usePreferences() {
  const [p, S] = useState<Prefs>(read)
  useEffect(() => {
    const update = () => S(read())
    window.addEventListener('gifto-settings', update)
    return () => window.removeEventListener('gifto-settings', update)
  }, [])
  return [
    p,
    (n: Prefs) => {
      try {
        localStorage.setItem('gifto-settings', JSON.stringify(n))
      } catch {}
      S(n)
      window.dispatchEvent(new Event('gifto-settings'))
    },
  ] as const
}
export default function Settings() {
  const [p, S] = usePreferences()
  const nav = useNavigate()
  const [open, O] = useState(false)
  const lang = useLanguage()
  const season = useSeason()
  return (
    <div className="screen">
      <main className="scroll">
        <Header titleKey="Настройки" onBack={() => nav('/profile')} />
        <div className="pad stack">
          <div className="section-label">{tr('Язык приложения', 'Қолданба тілі', 'App language')}</div>
          <div className="card language-card">
            <button type="button" className="language-trigger" aria-expanded={open} onClick={() => O(!open)}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6">
                <circle cx="12" cy="12" r="9" />
                <ellipse cx="12" cy="12" rx="4" ry="9" />
                <path d="M3 12h18" />
              </svg>
              <span className="grow">{{ ru: 'Русский', kk: 'Қазақша', en: 'English' }[lang]}</span>
              <span aria-hidden="true">{open ? '⌃' : '⌄'}</span>
            </button>
            {open && (
              <div role="radiogroup" aria-label={tr('Язык', 'Тіл', 'Language')}>
                {(['ru', 'kk', 'en'] as Language[]).map((l, i) => (
                  <button
                    type="button"
                    className="language-option"
                    role="radio"
                    key={l}
                    aria-checked={lang === l}
                    onClick={() => {
                      setLanguage(l)
                      O(false)
                    }}
                  >
                    <span>{['Русский', 'Қазақша', 'English'][i]}</span>
                    <span className={'lang-radio ' + (lang === l ? 'on' : '')} />
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="section-label">{tr('Оформление', 'Безендіру', 'Appearance')}</div>
          <div className="card themechoices">
            {(['festive', 'dark', 'light'] as const).map((t, i) => (
              <button
                key={t}
                className={'btn ghost themechoice ' + (p.theme === t ? 'selected' : '')}
                aria-pressed={p.theme === t}
                onClick={() => S({ ...p, theme: t })}
              >
                <span className={'themesample ' + t} />
                {
                  [
                    tr('Праздничная', 'Мерекелік', 'Festive'),
                    tr('Тёмная', 'Қараңғы', 'Dark'),
                    tr('Светлая', 'Ашық', 'Light'),
                  ][i]
                }
              </button>
            ))}
          </div>
          <SeasonPicker />
          <div className="section-label">{tr('Праздничные эффекты', 'Мерекелік әсерлер', 'Festive effects')}</div>
          <div className="card">
            {(
              [
                [
                  'motion',
                  tr('Анимации', 'Анимациялар', 'Animations'),
                  tr(
                    'Отключает движение и заставку',
                    'Қозғалыс пен бастапқы экранды өшіреді',
                    'Turns off motion and intro',
                  ),
                ],
                [
                  'branches',
                  season === 'winter'
                    ? tr('Движение веточек', 'Бұтақтар қозғалысы', 'Branch motion')
                    : tr('Движение декора', 'Безендіру қозғалысы', 'Decor motion'),
                  tr('Лёгкое покачивание при прокрутке', 'Айналдырған кезде тербелу', 'Gentle movement on scroll'),
                ],
                [
                  'snow',
                  season === 'winter'
                    ? tr('Снег', 'Қар', 'Snow')
                    : tr('Праздничные частицы', 'Мерекелік бөлшектер', 'Festive particles'),
                  tr(
                    'Снежинки при прокрутке и приветствии',
                    'Айналдыру мен сәлемдесудегі қар',
                    'Snow during scrolling and intro',
                  ),
                ],
              ] as const
            ).map(([k, title, sub]) => (
              <div className="row" key={k}>
                <div className="grow">
                  <strong>{title}</strong>
                  <span className="muted small">{sub}</span>
                </div>
                <button
                  className="switch"
                  role="switch"
                  aria-label={title}
                  aria-checked={p[k]}
                  disabled={k !== 'motion' && !p.motion}
                  onClick={() => S({ ...p, [k]: !p[k] })}
                />
              </div>
            ))}
          </div>
          <p className="muted small">
            {tr(
              'Настройки сохраняются в этом браузере.',
              'Баптаулар осы браузерде сақталады.',
              'Settings are saved in this browser.',
            )}
          </p>
          <button className="btn ghost block" onClick={() => S({ ...defaults })}>
            {tr('Вернуть настройки по умолчанию', 'Әдепкі баптауларды қалпына келтіру', 'Restore defaults')}
          </button>
        </div>
      </main>
      <TabBar />
    </div>
  )
}
