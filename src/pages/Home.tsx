import { useLanguage } from '../language'
import { translate, language } from '../language'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, fmtDate, fmtMoney, type Group } from '../api'
import { GiftoLogo } from '../components/GiftoIntro'
import { Icon, ICONS, Knit, TabBar } from '../components/ui'
import { poll, useServerEvents } from '../live'

function daysToNewYear() {
  const now = new Date()
  const ny = new Date(now.getFullYear() + 1, 0, 1)
  return Math.ceil((ny.getTime() - now.getTime()) / 86400000)
}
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

export default function Home() {
  useLanguage()

  const nav = useNavigate()
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [sheet, setSheet] = useState<'new' | 'code' | null>(null)
  const [f, setF] = useState({ name: '', budget: '', budgetMin: '', date: '' })
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [unread, setUnread] = useState(false)
  useEffect(() => {
    const load = () =>
      api<{ seen: number }[]>('/notifications')
        .then((n) => setUnread(n.some((x) => !x.seen)))
        .catch(() => {})
    load()
    return poll(load, 10000)
  }, [])

  const loadGroups = () =>
    api<Group[]>('/groups')
      .then(setGroups)
      .catch((e) => setErr(e.message))
  useEffect(() => {
    void loadGroups()
  }, [])
  // Колокольчик и список групп обновляются сразу по событиям сервера
  useServerEvents((e) => {
    if (e.type === 'notification') setUnread(e.unread > 0)
    if (e.type === 'group') void loadGroups()
  })

  async function create(e: FormEvent) {
    e.preventDefault()
    setErr('')
    try {
      const g = await api<Group>('/groups', 'POST', f)
      nav('/g/' + g.id)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  function byCode(e: FormEvent) {
    e.preventDefault()
    if (code.trim()) nav('/join/' + code.trim().toUpperCase())
  }
  const d = daysToNewYear()

  return (
    <div className="screen">
      <main className="scroll">
        <div className="knit-top">
          <header className="pad home-hero">
            <div className="gifto-head">
              <GiftoLogo className="homebrand" />
              <Link className="icon-btn glass-icon" aria-label={translate('Уведомления')} to="/notifications">
                <Icon d={ICONS.bell} />
                {unread && <i className="notice-dot" />}
              </Link>
            </div>
            <div className="home-count">
              <span className="count-label">{translate('До Нового года')}</span>
              <h1 className="display home-days">
                {d} {plural(d, [translate('день'), translate('дня'), translate('дней')])}
              </h1>
            </div>
          </header>
          <div className="pad" style={{ display: 'flex', gap: 10, paddingBottom: 20 }}>
            <button
              className="btn red"
              style={{ flex: 1.4, whiteSpace: 'nowrap', padding: '0 14px' }}
              onClick={() => {
                setSheet('new')
                setErr('')
              }}
            >
              <Icon d={ICONS.plus} size={18} w={3} />
              {translate('Новая группа\n            ')}
            </button>
            <button
              className="btn light"
              style={{ flex: 1, whiteSpace: 'nowrap', padding: '0 14px' }}
              onClick={() => setSheet('code')}
            >
              {translate('У меня код')}
            </button>
          </div>
        </div>

        <div className="section-label">{translate('Группы, где я участвую')}</div>
        {err && !sheet && <div className="pad error">{translate(err)}</div>}
        {groups?.length === 0 && (
          <div className="empty">
            <span style={{ fontSize: 20, fontWeight: 800, color: 'var(--ink)' }}>
              {translate('Пока ни одной группы')}
            </span>
            {translate('\n            Создайте свою или попросите у друзей код приглашения.\n          ')}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '0 18px 20px' }}>
          {groups?.map((g, i) => (
            <Link key={g.id} to={'/g/' + g.id} className={'patch ' + ['red', 'green', 'mustard'][i % 3]}>
              <span className="ini" aria-hidden="true">
                {g.name.trim()[0]?.toUpperCase()}
              </span>
              <span className="grow">
                <span className="name">{g.name}</span>
                <span className="meta">
                  {fmtDate(g.date)}, {fmtMoney(g.budget, g.budgetMin)}
                </span>
              </span>
              <span className="st group-status">
                <span className={'group-state ' + (g.status === 'drawn' ? 'drawn' : 'waiting')}>
                  <span className="state-dot" aria-hidden="true" />
                  {g.status === 'drawn' ? translate('Жребий брошен') : translate('До жеребьёвки')}
                </span>
                {g.isOrganizer && <span className="group-role">{translate('Вы организатор')}</span>}
              </span>
            </Link>
          ))}
        </div>
      </main>
      <TabBar />

      {sheet && (
        <div className="sheet-bg" onClick={() => setSheet(null)}>
          <div
            className="sheet"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={sheet === 'new' ? translate('Новая группа') : translate('Вход по коду')}
          >
            <Knit kind="zigzag" />
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <h2 style={{ fontSize: 22, fontWeight: 800, flex: 1 }}>
                {sheet === 'new' ? translate('Новая группа') : translate('Вход по коду')}
              </h2>
              <button className="icon-btn" aria-label={translate('Закрыть')} onClick={() => setSheet(null)}>
                <Icon d={ICONS.close} />
              </button>
            </div>
            {sheet === 'new' ? (
              <form onSubmit={create} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <label className="field">
                  {translate('Название')}
                  <input
                    required
                    autoFocus
                    value={f.name}
                    onChange={(e) => setF({ ...f, name: e.target.value })}
                    placeholder={translate('Офис 2026')}
                  />
                </label>
                <div style={{ display: 'flex', gap: 14 }}>
                  <label className="field" style={{ flex: 1 }}>
                    {translate('Бюджет от, ₸')}
                    <input
                      inputMode="numeric"
                      value={f.budgetMin}
                      onChange={(e) => setF({ ...f, budgetMin: e.target.value.replace(/\D/g, '') })}
                      placeholder="5000"
                    />
                  </label>
                  <label className="field" style={{ flex: 1 }}>
                    {translate('До, ₸')}
                    <input
                      inputMode="numeric"
                      value={f.budget}
                      onChange={(e) => setF({ ...f, budget: e.target.value.replace(/\D/g, '') })}
                      placeholder="10000"
                    />
                  </label>
                </div>
                <div>
                  <label className="field" style={{ flex: 1 }}>
                    {translate('Дата вручения')}
                    <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
                  </label>
                </div>
                {err && <div className="error">{translate(err)}</div>}
                <button className="btn pine block">{translate('Создать')}</button>
              </form>
            ) : (
              <form onSubmit={byCode} style={{ display: 'flex', gap: 8 }}>
                <input
                  className="box-input code"
                  autoFocus
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="DEMO26"
                  aria-label={translate('Код группы')}
                  style={{ fontSize: 22 }}
                />
                <button className="btn">{translate('Найти')}</button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
