import { useLanguage } from '../language'
import { translate, language, tr } from '../language'
import { HomeCollections, useSeason } from './Seasonal'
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
  const season = useSeason()
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [sheet, setSheet] = useState<'new' | 'code' | null>(null)
  const [f, setF] = useState({ name: '', budget: '', budgetMin: '', date: '', drawDate: '' })
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [unread, setUnread] = useState(false)
  const [corporate, C] = useState(false),
    [plan, P] = useState(false),
    [capacity, K] = useState(100)
  useEffect(() => {
    api<{ active: boolean }>('/business')
      .then((x) => P(x.active))
      .catch(() => {})
  }, [])
  async function activate() {
    try {
      await api('/business/demo', 'POST')
      P(true)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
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
      const g = await api<Group>('/groups', 'POST', { ...f, corporate, capacity: corporate ? capacity : 49 })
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
              <span className="count-label">
                {season === 'winter'
                  ? translate('До Нового года')
                  : tr('Праздник круглый год', 'Жыл бойы мереке', 'Celebrate all year')}
              </span>
              <h1 className="display home-days">
                {season === 'winter'
                  ? `${d} ${plural(d, [translate('день'), translate('дня'), translate('дней')])}`
                  : tr('Дарите радость', 'Қуаныш сыйлаңыз', 'Share the joy')}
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

        <HomeCollections />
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
                {g.corporate && <span className="corp-mark">Business · {g.capacity}</span>}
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
                <div className="corp-choice">
                  <button type="button" className={!corporate ? 'selected' : ''} onClick={() => C(false)}>
                    {tr('Обычная', 'Қарапайым', 'Standard')}
                  </button>
                  <button type="button" className={corporate ? 'selected' : ''} onClick={() => C(true)}>
                    Gifto Business
                  </button>
                </div>
                {corporate && (
                  <div className="corp-plan">
                    <strong>Gifto Business</strong>
                    <span className="corp-price">4 990 ₸ / {tr('месяц', 'ай', 'month')}</span>
                    <span>
                      {tr(
                        'До 200 участников. Демо-тариф, без списания денег.',
                        '200 қатысушыға дейін. Демо, төлемсіз.',
                        'Up to 200 members. Demo, no charge.',
                      )}
                    </span>
                    {plan ? (
                      <strong>
                        {tr('Демо-подписка активна', 'Демо жазылым белсенді', 'Demo subscription active')}
                      </strong>
                    ) : (
                      <button type="button" className="btn pine" onClick={activate}>
                        {tr('Активировать демо-подписку', 'Демо жазылымды қосу', 'Activate demo subscription')}
                      </button>
                    )}
                    <label className="field">
                      {tr('Лимит участников', 'Қатысушылар шегі', 'Member limit')}
                      <input
                        type="number"
                        min={50}
                        max={200}
                        required
                        value={capacity}
                        onChange={(e) => K(Number(e.target.value))}
                      />
                    </label>
                  </div>
                )}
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
                <label className="field">
                  {tr('Дата жеребьёвки (необязательно)', 'Жеребе күні (міндетті емес)', 'Draw date (optional)')}
                  <input type="date" value={f.drawDate} onChange={(e) => setF({ ...f, drawDate: e.target.value })} />
                </label>
                <div>
                  <label className="field" style={{ flex: 1 }}>
                    {translate('Дата вручения')}
                    <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
                  </label>
                </div>
                {err && <div className="error">{translate(err)}</div>}
                <button className="btn pine block" disabled={corporate && !plan}>
                  {translate('Создать')}
                </button>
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
