import { useLanguage } from '../language'
import { translate, locale, tr } from '../language'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUser } from '../App'
import { api, type User } from '../api'
import { Header } from '../components/ui'
import { CATEGORIES, LIKE_KEYS, DISLIKE_KEYS } from '../data'
export default function Wishlist() {
  useLanguage()

  const { user, setUser } = useUser()
  const nav = useNavigate()
  const [editing, setEditing] = useState(false)
  const [likes, L] = useState(user!.likes)
  const [dislikes, D] = useState(user!.dislikes)
  const [note, N] = useState(user!.wishNote)
  const [items, I] = useState(user!.wishItems)
  const [err, E] = useState('')
  const [busy, B] = useState(false)
  const toggle = (
    k: string,
    list: string[],
    set: (v: string[]) => void,
    other: string[],
    setOther: (v: string[]) => void,
  ) => {
    set(list.includes(k) ? list.filter((x) => x !== k) : [...list, k])
    setOther(other.filter((x) => x !== k))
  }
  async function save() {
    B(true)
    E('')
    try {
      setUser(
        await api<User>('/me', 'PATCH', {
          likes,
          dislikes,
          wishNote: note,
          wishItems: items.filter((x) => x.title.trim()),
          quizDone: true,
        }),
      )
      setEditing(false)
    } catch (e) {
      E((e as Error).message)
    } finally {
      B(false)
    }
  }
  return (
    <div className="screen">
      <Header titleKey="Мой вишлист" subKey="Подсказки для твоего Санты" onBack={() => nav('/profile')} />
      <main className="scroll pad stack" style={{ paddingTop: 20 }}>
        <div className="letter-stripe" />
        <h2>{translate('Что нравится')}</h2>
        <div className="chips">
          {(editing ? LIKE_KEYS : likes).map((k) => (
            <button
              className="chip"
              key={k}
              aria-pressed={likes.includes(k)}
              disabled={!editing}
              onClick={() => toggle(k, likes, L, dislikes, D)}
            >
              {CATEGORIES[k]?.[1] ?? k}
            </button>
          ))}
          {!editing && !likes.length && <span className="muted">{translate('Не указано')}</span>}
        </div>
        <h2>{translate('Точно не дарить')}</h2>
        <div className="chips">
          {(editing ? DISLIKE_KEYS : dislikes).map((k) => (
            <button
              className="chip no"
              key={k}
              aria-pressed={dislikes.includes(k)}
              disabled={!editing}
              onClick={() => toggle(k, dislikes, D, likes, L)}
            >
              {CATEGORIES[k]?.[1] ?? k}
            </button>
          ))}
          {!editing && !dislikes.length && <span className="muted">{translate('Не указано')}</span>}
        </div>
        <h2>{tr('Пожелания своими словами', 'Өз сөзіңізбен тілектер', 'Wishes in your own words')}</h2>
        {editing ? (
          <>
            <textarea
              className="box-input"
              rows={6}
              maxLength={5000}
              value={note}
              placeholder={tr(
                'Что вам нравится, любимые цвета, размеры одежды',
                'Не ұнайды, сүйікті түстер, киім өлшемдері',
                'What you like, favorite colors, clothing sizes',
              )}
              onChange={(e) => N(e.target.value)}
            />
            <span className="muted small">{note.length}/5000</span>
          </>
        ) : (
          <div className="wish multiline">{note || translate('Пока нет комментария')}</div>
        )}
        {(editing || items.length > 0) && <h2>{translate('Конкретные подарки')}</h2>}
        {items.map((x, i) => (
          <div className="card stack" key={i}>
            {editing ? (
              <>
                <input
                  className="box-input"
                  maxLength={200}
                  placeholder={translate('Название')}
                  value={x.title}
                  onChange={(e) => I(items.map((v, j) => (j === i ? { ...v, title: e.target.value } : v)))}
                />
                <input
                  className="box-input"
                  maxLength={2000}
                  placeholder={translate('Ссылка (необязательно)')}
                  value={x.url}
                  onChange={(e) => I(items.map((v, j) => (j === i ? { ...v, url: e.target.value } : v)))}
                />
                <button className="link" onClick={() => I(items.filter((_, j) => j !== i))}>
                  {translate('Удалить')}
                </button>
              </>
            ) : (
              <>
                {x.title}
                {x.url && (
                  <a href={x.url} target="_blank" rel="noopener noreferrer">
                    {translate('Посмотреть подарок')}
                  </a>
                )}
              </>
            )}
          </div>
        ))}
        {editing && (
          <button
            className="btn ghost block"
            disabled={items.length >= 20}
            onClick={() => I([...items, { title: '', url: '' }])}
          >
            {translate('+ Добавить желание')}
          </button>
        )}
        {err && <div className="error">{translate(err)}</div>}
      </main>
      <div className="pad stack" style={{ paddingBottom: 16 }}>
        {editing ? (
          <>
            <button className="btn pine block" disabled={busy} onClick={save}>
              {translate('Сохранить')}
            </button>
            <button
              className="link"
              onClick={() => {
                L(user!.likes)
                D(user!.dislikes)
                N(user!.wishNote)
                I(user!.wishItems)
                setEditing(false)
              }}
            >
              {translate('Отменить изменения')}
            </button>
          </>
        ) : (
          <button className="btn pine block" onClick={() => setEditing(true)}>
            {translate('Редактировать вишлист')}
          </button>
        )}
      </div>
    </div>
  )
}
