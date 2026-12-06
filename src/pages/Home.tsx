import { useLanguage } from '../language'
import { type HolidayId } from '../season-calendar'
import { useCalendar } from '../calendar-context'
import { translate, language, tr } from '../language'
import { HomeCollections } from './Seasonal'
import { usePreferences } from './Settings'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, fmtDate, fmtMoney, type Group } from '../api'
import { GiftoLogo } from '../components/GiftoIntro'
import { Icon, ICONS, Knit, TabBar } from '../components/ui'
import { poll, useServerEvents } from '../live'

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
  const [prefs] = usePreferences()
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
      const g = await api<Group>('/groups', 'POST', { ...f, corporate, capacity: corporate ? capacity : 50 })
      nav('/g/' + g.id)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  function byCode(e: FormEvent) {
    e.preventDefault()
    if (code.trim()) nav('/join/' + code.trim().toUpperCase())
  }
  const { occasion, season } = useCalendar()
  const holidayText: Record<HolidayId, [string, string]> = {
    newYear: [
      tr('До Нового года', 'Жаңа жылға дейін', 'Until New Year'),
      tr('С Новым годом!', 'Жаңа жыл құтты болсын!', 'Happy New Year!'),
    ],
    valentine: [
      tr('До Дня влюблённых', 'Ғашықтар күніне дейін', 'Until Valentine’s Day'),
      tr('С Днём влюблённых!', 'Ғашықтар күні құтты болсын!', 'Happy Valentine’s Day!'),
    ],
    women: [
      tr('До 8 Марта', '8 наурызға дейін', 'Until Women’s Day'),
      tr('С 8 Марта!', '8 наурыз құтты болсын!', 'Happy Women’s Day!'),
    ],
    nauryz: [
      tr('До Наурыза', 'Наурызға дейін', 'Until Nauryz'),
      tr('С Наурызом!', 'Наурыз құтты болсын!', 'Happy Nauryz!'),
    ],
    unity: [
      tr('До Дня единства', 'Бірлік күніне дейін', 'Until Unity Day'),
      tr('С Днём единства!', 'Бірлік күні құтты болсын!', 'Happy Unity Day!'),
    ],
    capital: [
      tr('До Дня столицы', 'Астана күніне дейін', 'Until Capital Day'),
      tr('С Днём столицы!', 'Астана күні құтты болсын!', 'Happy Capital Day!'),
    ],
    republic: [
      tr('До Дня Республики', 'Республика күніне дейін', 'Until Republic Day'),
      tr('С Днём Республики!', 'Республика күні құтты болсын!', 'Happy Republic Day!'),
    ],
    children: [
      tr('До Дня защиты детей', 'Балаларды қорғау күніне дейін', 'Until Children’s Day'),
      tr('С Днём защиты детей!', 'Балаларды қорғау күні құтты болсын!', 'Happy Children’s Day!'),
    ],
    knowledge: [
      tr('До Дня знаний', 'Білім күніне дейін', 'Until Knowledge Day'),
      tr('С Днём знаний!', 'Білім күні құтты болсын!', 'Happy Knowledge Day!'),
    ],
    independence: [
      tr('До Дня Независимости', 'Тәуелсіздік күніне дейін', 'Until Independence Day'),
      tr('С Днём Независимости!', 'Тәуелсіздік күні құтты болсын!', 'Happy Independence Day!'),
    ],
    halloween: [
      tr('До Хеллоуина', 'Хэллоуинге дейін', 'Until Halloween'),
      tr('Весёлого Хеллоуина!', 'Хэллоуин құтты болсын!', 'Happy Halloween!'),
    ],
  }
  const seasonalText = {
    winter: tr('Время новогодних чудес', 'Жаңа жылдық ғажайыптар уақыты', 'A season of New Year magic'),
    frost: tr('Тепла этой зимой', 'Қыста жылулық сыйлаңыз', 'Warm winter wishes'),
    valentine: tr('Дарите любовь', 'Сүйіспеншілік сыйлаңыз', 'Share the love'),
    spring: tr('Весна вдохновляет', 'Көктем шабыт сыйлайды', 'Spring brings joy'),
    ribbon: tr('Весна вдохновляет', 'Көктем шабыт сыйлайды', 'Spring brings joy'),
    nauryz: tr('Время обновления', 'Жаңару уақыты', 'A season of renewal'),
    unity: tr('Радость быть вместе', 'Бірге болу қуанышы', 'Joy in togetherness'),
    summer: tr('Лето ярких моментов', 'Жарқын жазғы сәттер', 'Bright summer moments'),
    capital: tr('Лето праздничных встреч', 'Мерекелік кездесулер жазы', 'Summer celebrations'),
    autumn: tr('Уютной осени', 'Жайлы күз тілейміз', 'Cozy autumn wishes'),
    republic: tr('Праздник единства и тепла', 'Бірлік пен жылулық мерекесі', 'A celebration of togetherness'),
    halloween: tr('Время приятных сюрпризов', 'Жағымды тосынсыйлар уақыты', 'A season of surprises'),
    children: tr('Детство — время чудес', 'Балалық шақ — ғажайыптар уақыты', 'Childhood is a time of wonder'),
    knowledge: tr('Время новых открытий', 'Жаңа жаңалықтар уақыты', 'A season of discovery'),
    independence: tr('Тепла и благополучия', 'Жылулық пен береке тілейміз', 'Warmth and prosperity'),
    evening: tr('Дарите радость', 'Қуаныш сыйлаңыз', 'Share the joy'),
  }[season]
  const label =
    occasion.kind === 'countdown'
      ? holidayText[occasion.holiday][0]
      : occasion.kind === 'greeting'
        ? tr('Сегодня праздник', 'Бүгін мереке', 'Celebrate today')
        : tr('Праздник круглый год', 'Жыл бойы мереке', 'Celebrate all year')
  const headline =
    occasion.kind === 'countdown'
      ? `${occasion.days} ${plural(occasion.days, [tr('день', 'күн', 'day'), tr('дня', 'күн', 'days'), tr('дней', 'күн', 'days')])}`
      : occasion.kind === 'greeting'
        ? holidayText[occasion.holiday][1]
        : seasonalText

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
            <div className="home-count" data-occasion={occasion.kind}>
              <span className="count-label">{label}</span>
              <h1 className="display home-days">{headline}</h1>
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
                <div
                  data-room-selector="v16-inline-final"
                  role="group"
                  aria-label={tr('Тип группы', 'Топ түрі', 'Group type')}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                    gap: 4,
                    padding: 4,
                    width: '100%',
                    boxSizing: 'border-box',
                    borderRadius: 14,
                    background: prefs.theme === 'dark' ? '#202b24' : '#e4dac5',
                    border: `1px solid ${prefs.theme === 'dark' ? '#526459' : '#cbbda5'}`,
                  }}
                >
                  {[false, true].map((isCorporate) => {
                    const selected = corporate === isCorporate
                    const dark = prefs.theme === 'dark'
                    return (
                      <button
                        key={String(isCorporate)}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => C(isCorporate)}
                        style={{
                          appearance: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          minWidth: 0,
                          minHeight: 44,
                          margin: 0,
                          padding: '8px 5px',
                          boxSizing: 'border-box',
                          border: 0,
                          borderRadius: 10,
                          background: selected ? (dark ? '#dce4cc' : '#31543d') : 'transparent',
                          color: selected ? (dark ? '#26352b' : '#fff8ea') : dark ? '#e5eadd' : '#31543d',
                          fontFamily: 'inherit',
                          fontSize: 14,
                          fontWeight: 650,
                          lineHeight: 1.25,
                          textAlign: 'center',
                          whiteSpace: 'normal',
                          cursor: 'pointer',
                          boxShadow: 'none',
                          textShadow: 'none',
                        }}
                      >
                        {isCorporate ? 'Gifto Business' : tr('Обычная', 'Қарапайым', 'Standard')}
                      </button>
                    )
                  })}
                </div>
                {!corporate && (
                  <span className="muted small group-limit-hint">
                    {tr(
                      'Обычная группа: от 3 до 50 участников. Если людей больше, выберите Gifto Business, там до 200.',
                      'Қарапайым топ: 3-тен 50 қатысушыға дейін. Адам көп болса, Gifto Business таңдаңыз, онда 200-ге дейін.',
                      'Standard group: 3 to 50 members. For more people, choose Gifto Business, up to 200.',
                    )}
                  </span>
                )}
                {corporate && (
                  <div className="corp-plan">
                    <strong>Gifto Business</strong>
                    <span className="corp-price">4 990 ₸ / {tr('месяц', 'ай', 'month')}</span>
                    <span>
                      {tr(
                        'От 51 до 200 участников. Демо-тариф, без списания денег.',
                        '51-ден 200 қатысушыға дейін. Демо, төлемсіз.',
                        'From 51 to 200 members. Demo, no charge.',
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
                        min={51}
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
                {/* Только потолок суммы: «Бюджет от» убрали по отзывам тестировщиков (решение Di) */}
                <label className="field">
                  {tr('Бюджет до, ₸', 'Бюджет, ₸ дейін', 'Budget up to, ₸')}
                  <input
                    inputMode="numeric"
                    value={f.budget}
                    onChange={(e) => setF({ ...f, budget: e.target.value.replace(/\D/g, '') })}
                    placeholder="10000"
                  />
                </label>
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
