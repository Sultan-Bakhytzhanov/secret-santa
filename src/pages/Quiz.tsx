import { useLanguage } from '../language'
import { translate, locale, tr } from '../language'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, type User } from '../api'
import { useUser } from '../App'
import { CATEGORIES, DISLIKE_KEYS, LIKE_KEYS } from '../data'

const steps = () => [
  {
    title: translate('Чем ты увлекаешься?'),
    hint: translate('Отметь всё, что про тебя. Санта будет знать, в какую сторону смотреть.'),
  },
  {
    title: translate('Что тебе точно не дарить?'),
    hint: translate('Это Санта увидит красным. Можно ничего не отмечать.'),
  },
  {
    title: translate('Есть конкретные желания?'),
    hint: tr(
      'Расскажите о себе своими словами, а если уже знаете, что хотите, добавьте конкретные подарки ниже.',
      'Өзіңіз туралы өз сөзіңізбен жазыңыз, ал нақты не қалайтыныңызды білсеңіз, төменде сыйлықтарды қосыңыз.',
      'Describe yourself in your own words, and if you already know what you want, add specific gifts below.',
    ),
  },
]

export default function Quiz() {
  useLanguage()

  const STEPS = steps()
  const { user, setUser } = useUser()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const editing = params.get('from') === 'profile'
  const [err, setErr] = useState('')
  const [items, setItems] = useState(user?.wishItems ?? [])
  const [step, setStep] = useState(0)
  const [likes, setLikes] = useState<string[]>(user?.likes ?? [])
  const [dislikes, setDislikes] = useState<string[]>(user?.dislikes ?? [])
  const [note, setNote] = useState(user?.wishNote ?? '')
  const [busy, setBusy] = useState(false)

  const toggle = (list: string[], set: (v: string[]) => void, k: string) =>
    set(list.includes(k) ? list.filter((x) => x !== k) : [...list, k])

  async function finish() {
    setBusy(true)
    setErr('')
    try {
      const u = await api<User>('/me', 'PATCH', {
        likes,
        dislikes: dislikes.filter((x) => !likes.includes(x)),
        wishNote: note,
        wishItems: items.filter((x) => x.title.trim()),
        quizDone: true,
      })
      setUser(u)
      nav(editing ? '/wishlist' : '/', { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const next = () => (step < STEPS.length - 1 ? setStep(step + 1) : finish())

  const keys = step === 0 ? LIKE_KEYS : DISLIKE_KEYS.filter((k) => !likes.includes(k))
  const sel = step === 0 ? likes : dislikes

  return (
    <div className="screen">
      <header className="pad" style={{ paddingTop: 22, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          {step > 0 ? (
            <button className="link" onClick={() => setStep(step - 1)}>
              {translate('Назад')}
            </button>
          ) : (
            <span className="muted small">
              {translate('Вопрос 1 из ')}
              {STEPS.length}
            </span>
          )}
          <button className="link" onClick={editing ? () => nav('/wishlist') : finish}>
            {translate('Позже')}
          </button>
        </div>
        <div aria-hidden="true" style={{ display: 'flex', gap: 4 }}>
          {STEPS.map((_, i) => (
            <span
              key={i}
              style={{
                flex: 1,
                height: 12,
                background:
                  i <= step
                    ? 'repeating-conic-gradient(var(--red) 0 25%, var(--card) 0 50%) 0 0 / 8px 8px'
                    : 'var(--line)',
              }}
            />
          ))}
        </div>
        <h1 className="title" style={{ marginTop: 10 }}>
          {STEPS[step].title}
        </h1>
        <span className="muted" style={{ lineHeight: 1.4 }}>
          {STEPS[step].hint}
        </span>
      </header>

      <main className="scroll pad" style={{ paddingTop: 14, paddingBottom: 14 }}>
        {step < 2 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {keys.map((k) => (
              <button
                key={k}
                className={'chip' + (step === 1 ? ' no' : '')}
                aria-pressed={sel.includes(k)}
                onClick={() => toggle(sel, step === 0 ? setLikes : setDislikes, k)}
              >
                <span className="e" aria-hidden="true">
                  {CATEGORIES[k][0]}
                </span>
                <span className="t">{CATEGORIES[k][1]}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="stack">
            {/* Два поля путали: первое — общее описание словами, второе — список подарков со ссылками */}
            <h2>{tr('Пожелания своими словами', 'Өз сөзіңізбен тілектер', 'Wishes in your own words')}</h2>
            <span className="muted small" style={{ marginTop: -6 }}>
              {tr(
                'Что вам нравится, любимые цвета, размеры одежды',
                'Не ұнайды, сүйікті түстер, киім өлшемдері',
                'What you like, favorite colors, clothing sizes',
              )}
            </span>
            <textarea
              maxLength={5000}
              className="box-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={6}
              placeholder={tr(
                'Например: люблю уютные вещи и чай, размер одежды M',
                'Мысалы: жайлы заттар мен шайды жақсы көремін, киім өлшемі M',
                'For example: I love cozy things and tea, clothing size M',
              )}
              style={{ padding: 12, resize: 'vertical', lineHeight: 1.4, border: '2px solid var(--ink)' }}
            />
            <span className="muted small">{note.length}/5000</span>
            <h2>{translate('Конкретные подарки')}</h2>
            <span className="muted small" style={{ marginTop: -6 }}>
              {tr(
                'Необязательно. Название и, если есть, ссылка на магазин',
                'Міндетті емес. Атауы және болса, дүкенге сілтеме',
                'Optional. A name and, if you have one, a store link',
              )}
            </span>
            {items.map((item, i) => (
              <div className="card stack" key={i}>
                <input
                  className="box-input"
                  maxLength={200}
                  placeholder={translate('Название подарка')}
                  value={item.title}
                  onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                />
                <input
                  className="box-input"
                  maxLength={2000}
                  placeholder={translate('Ссылка (необязательно)')}
                  value={item.url}
                  onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
                />
                <button className="link" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                  {translate('Удалить')}
                </button>
              </div>
            ))}
            <button
              className="btn ghost block"
              disabled={items.length >= 20}
              onClick={() => setItems([...items, { title: '', url: '' }])}
            >
              {translate('+ Добавить желание')}
            </button>
          </div>
        )}
        {err && <div className="error">{translate(err)}</div>}
      </main>

      <div
        className="pad"
        style={{
          padding: '14px 20px 26px',
          display: 'flex',
          gap: 12,
          alignItems: 'center',
          background: 'var(--green)',
          color: 'var(--paper)',
        }}
      >
        <span style={{ flex: 1, fontWeight: 500 }}>
          {step < 2
            ? translate('Отмечено ') + String(sel.length) + ''
            : translate('Шаг ') + String(step + 1) + translate(' из ') + String(STEPS.length) + ''}
        </span>
        <button className="btn mustard" onClick={next} disabled={busy}>
          {step < STEPS.length - 1 ? translate('Дальше') : translate('Готово')}
        </button>
      </div>
    </div>
  )
}
