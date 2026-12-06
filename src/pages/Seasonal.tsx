import { useEffect, useState, type FormEvent, type ChangeEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, fmtDate, type GroupFull } from '../api'
import { tr, translate, useLanguage, locale } from '../language'
import { Header, TabBar, Icon, ICONS } from '../components/ui'
import { type Season } from '../season-calendar'
import { useCalendar } from '../calendar-context'
export function useSeason() {
  return useCalendar().season
}
export function SeasonPicker() {
  useLanguage()
  const s = useSeason()
  const labels: Record<Season, string> = {
    winter: tr('Новый год', 'Жаңа жыл', 'New Year'),
    ribbon: tr('Весна', 'Көктем', 'Spring'),
    evening: tr('Праздничный вечер', 'Мерекелік кеш', 'Celebration evening'),
    spring: tr('8 Марта', '8 наурыз', 'March 8'),
    halloween: tr('Хеллоуин', 'Хэллоуин', 'Halloween'),
    valentine: tr('День влюблённых', 'Ғашықтар күні', 'Valentine’s Day'),
    nauryz: tr('Наурыз', 'Наурыз', 'Nauryz'),
    summer: tr('Лето', 'Жаз', 'Summer'),
    autumn: tr('Осень', 'Күз', 'Autumn'),
    frost: tr('Зима', 'Қыс', 'Winter'),
    unity: tr('День единства', 'Бірлік күні', 'Unity Day'),
    capital: tr('День столицы', 'Астана күні', 'Capital Day'),
    republic: tr('День Республики', 'Республика күні', 'Republic Day'),
    children: tr('День защиты детей', 'Балаларды қорғау күні', 'Children’s Day'),
    knowledge: tr('День знаний', 'Білім күні', 'Knowledge Day'),
    independence: tr('День Независимости', 'Тәуелсіздік күні', 'Independence Day'),
  }
  return (
    <div className="stack">
      <div className="section-label">{tr('Сезонное оформление', 'Маусымдық безендіру', 'Seasonal style')}</div>
      <div className="card">
        <div className="row">
          <span className={'season-swatch ' + s} />
          <div className="grow">
            <strong>{labels[s]}</strong>
            <span className="muted small">
              {tr(
                'Автоматически по календарю Казахстана',
                'Қазақстан күнтізбесі бойынша автоматты түрде',
                'Automatic · Kazakhstan calendar',
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
export function Decor({
  season,
  motion,
  snow,
  branches = true,
}: {
  season: Season
  motion: boolean
  snow: boolean
  branches?: boolean
}) {
  const symbols: Record<Season, string[]> = {
    winter: ['❄'],
    ribbon: ['✿', '❀', '·', '❋'],
    evening: ['✦', '✧', '·', '⋆'],
    spring: ['✿', '❀', '·', '❋'],
    halloween: ['◆', '✦', '·', '✧'],
    valentine: ['♡', '·', '♥', '✧'],
    nauryz: ['✿', '◇', '·', '✧'],
    summer: ['✧', '·', '✦', '◇'],
    autumn: ['◆', '·', '◇', '✧'],
    frost: ['❄', '·', '✧', '❅'],
    unity: ['✧', '◇', '·', '✦'],
    capital: ['✧', '◇', '·', '✦'],
    republic: ['✧', '◇', '·', '✦'],
    children: ['✦', '●', '◇', '✧'],
    knowledge: ['✧', '◇', '·', '✦'],
    independence: ['✧', '◇', '·', '✦'],
  }
  return (
    <div className="season-decor" aria-hidden="true">
      <div className="season-corner left" style={{ animation: motion && branches ? undefined : 'none' }} />
      <div className="season-corner right" style={{ animation: motion && branches ? undefined : 'none' }} />
      {motion &&
        snow &&
        Array.from({ length: 9 }, (_, i) => (
          <i
            key={i}
            style={{
              left: ((i * 41) % 97) + '%',
              animationDelay: i * -1.9 + 's',
              animationDuration: 10 + (i % 4) * 3 + 's',
            }}
          >
            {symbols[season][i % symbols[season].length]}
          </i>
        ))}
    </div>
  )
}
export function HomeCollections() {
  useLanguage()
  return (
    <div className="pad" style={{ paddingBottom: 18 }}>
      <Link to="/collections" className="feature-link">
        <span className="feature-icon">
          <Icon d={ICONS.gift} />
        </span>
        <span className="grow">
          <strong>{tr('Складчины', 'Ортақ жинақтар', 'Gift collections')}</strong>
          <small>
            {tr(
              'Скинуться вместе на один большой подарок',
              'Бір үлкен сыйлыққа бірге жинау',
              'Chip in together for one big gift',
            )}
          </small>
        </span>
        <span>›</span>
      </Link>
    </div>
  )
}
type Person = { id: number; name: string; amount: number; state: 'none' | 'pending' | 'confirmed'; mine: boolean }
type Collection = {
  id: number
  name: string
  purpose: string
  target: number
  event_date: string
  closed: number
  code: string
  isOrganizer: boolean
  people: Person[]
}
const money = (n: number) => n.toLocaleString(locale()) + ' ₸'
const total = (c: Collection) => c.people.filter((p) => p.state === 'confirmed').reduce((a, p) => a + p.amount, 0)
export function Collections() {
  useLanguage()
  const nav = useNavigate(),
    { id } = useParams()
  const [all, A] = useState<Collection[]>([]),
    [c, C] = useState<Collection | null>(null),
    [err, E] = useState(''),
    [busy, B] = useState(false),
    [editing, Q] = useState(false),
    [code, K] = useState(''),
    [f, F] = useState({ name: '', purpose: '', target: '', event_date: '' })
  async function load() {
    try {
      if (id) C(await api<Collection>('/collections/' + id))
      else A(await api<Collection[]>('/collections'))
    } catch (e) {
      E((e as Error).message)
    }
  }
  useEffect(() => {
    C(null)
    E('')
    load()
    const tm = setInterval(load, 8000)
    return () => clearInterval(tm)
  }, [id])
  async function act(path: string, method: string, body?: unknown) {
    B(true)
    E('')
    try {
      const r = await api<{ id?: number }>(path, method, body)
      if (r.id) {
        Q(false)
        nav('/collections/' + r.id)
      } else await load()
    } catch (e) {
      E((e as Error).message)
    } finally {
      B(false)
    }
  }
  const title = tr('Складчины', 'Ортақ жинақтар', 'Gift collections')
  return (
    <div className="screen">
      <Header title={c?.name || title} onBack={() => nav(id ? '/collections' : '/')} />
      <main className="scroll pad stack new-page">
        {err && <div className="error">{translate(err)}</div>}
        {!id ? (
          <>
            {/* Тестировщики не поняли, что такое складчина: объясняем на самой странице */}
            <div className="card stack collection-intro">
              <strong>{tr('Что такое складчина', 'Ортақ жинақ деген не', 'What is a gift collection')}</strong>
              <p className="muted small">
                {tr(
                  'Когда несколько человек скидываются на один подарок: например, коллеги дарят начальнику или друзья дарят имениннику. Создайте складчину, укажите цель и сумму и отправьте код участникам. Каждый отмечает свой взнос, а все видят, сколько уже собрали. Деньги переводите как обычно, Gifto только ведёт учёт.',
                  'Бірнеше адам бір сыйлыққа ақша жинағанда: мысалы, әріптестер басшыға немесе достар туған күн иесіне сыйлайды. Жинақ құрып, мақсат пен соманы көрсетіп, кодты қатысушыларға жіберіңіз. Әркім өз жарнасын белгілейді, бәрі қанша жиналғанын көреді. Ақшаны әдеттегідей аударасыз, Gifto тек есеп жүргізеді.',
                  'Several people chip in for one gift: colleagues for their boss or friends for a birthday. Create a collection, set the goal and amount, and share the code. Everyone marks their contribution and sees the total. Money moves as usual, Gifto only keeps track.',
                )}
              </p>
            </div>
            <button className="btn pine block" onClick={() => Q(!editing)}>
              {editing ? translate('Отмена') : tr('Новая складчина', 'Жаңа жинақ', 'New collection')}
            </button>
            {editing && (
              <form
                className="card stack"
                onSubmit={(e) => {
                  e.preventDefault()
                  act('/collections', 'POST', { ...f, target: Number(f.target) })
                }}
              >
                {(
                  [
                    ['name', tr('Название', 'Атауы', 'Name'), 'text'],
                    ['purpose', tr('На что собираем', 'Мақсаты', 'Purpose'), 'text'],
                    ['target', tr('Целевая сумма, ₸', 'Мақсатты сома, ₸', 'Target amount, ₸'), 'number'],
                    ['event_date', tr('Дата праздника', 'Мереке күні', 'Event date'), 'date'],
                  ] as const
                ).map(([k, l, t]) => (
                  <label key={k} className="field">
                    {l}
                    <input
                      required={k !== 'purpose'}
                      type={t}
                      min={t === 'number' ? 1 : undefined}
                      max={t === 'number' ? 100000000 : undefined}
                      value={f[k]}
                      onChange={(e) => F({ ...f, [k]: e.target.value })}
                    />
                  </label>
                ))}
                <button disabled={busy} className="btn pine block">
                  {translate('Создать')}
                </button>
              </form>
            )}
            <form
              className="card stack"
              onSubmit={(e) => {
                e.preventDefault()
                act('/collections/join', 'POST', { code })
              }}
            >
              <label className="field">
                {tr('Код складчины', 'Жинақ коды', 'Collection code')}
                <input value={code} maxLength={6} required onChange={(e) => K(e.target.value.toUpperCase())} />
              </label>
              <button className="btn ghost block" disabled={busy}>
                {tr('Вступить', 'Қосылу', 'Join')}
              </button>
            </form>
            {all.map((x) => (
              <Link className="card collect-list" key={x.id} to={'/collections/' + x.id}>
                <strong>{x.name}</strong>
                <small>
                  {fmtDate(x.event_date)} · {x.people.length}
                </small>
                <progress max={x.target} value={total(x)} />
                {money(total(x))} / {money(x.target)}
              </Link>
            ))}
          </>
        ) : (
          c && (
            <>
              <div className="card stack">
                <small>{tr('Цель сбора', 'Жинақ мақсаты', 'Collection goal')}</small>
                <h2>{money(c.target)}</h2>
                <p>{c.purpose}</p>
                <progress max={c.target} value={total(c)} />
                <strong>
                  {money(total(c))} / {money(c.target)}
                </strong>
                <p>{fmtDate(c.event_date)}</p>
                <p className="collection-note">
                  {tr(
                    'Только учёт. Деньги остаются вне приложения.',
                    'Тек есеп. Ақша қолданбадан тыс.',
                    'Tracking only. No payments in the app.',
                  )}
                </p>
                <p>
                  {tr('Код приглашения', 'Шақыру коды', 'Invite code')}: <strong>{c.code}</strong>
                </p>
                <small>
                  {tr(
                    'Сумма делится поровну до первой отметки взноса.',
                    'Алғашқы жарна белгісіне дейін сома тең бөлінеді.',
                    'The total is split equally until the first contribution is marked.',
                  )}
                </small>
              </div>
              <div className="card stack">
                <h2>{tr('Взносы участников', 'Қатысушылар жарналары', 'Member contributions')}</h2>
                {c.people.map((p) => (
                  <div className="contrib-row" key={p.id}>
                    <span className="grow">
                      <strong>{p.name}</strong>
                      <small>{money(p.amount)}</small>
                    </span>
                    <span className={'contrib-status ' + p.state}>
                      {p.state === 'confirmed'
                        ? tr('Подтверждено', 'Расталды', 'Confirmed')
                        : p.state === 'pending'
                          ? tr('На проверке', 'Тексерілуде', 'Pending')
                          : tr('Ожидается', 'Күтілуде', 'Expected')}
                    </span>
                    {!c.closed && p.mine && p.state === 'none' && (
                      <button
                        disabled={busy}
                        className="mini-action"
                        onClick={() =>
                          act('/collections/' + id + '/contribution', 'PATCH', { userId: p.id, state: 'pending' })
                        }
                      >
                        {tr('Отметить взнос', 'Жарнаны белгілеу', 'Mark contribution')}
                      </button>
                    )}
                    {!c.closed && c.isOrganizer && p.state === 'pending' && (
                      <button
                        disabled={busy}
                        className="mini-action"
                        onClick={() =>
                          act('/collections/' + id + '/contribution', 'PATCH', { userId: p.id, state: 'confirmed' })
                        }
                      >
                        {tr('Подтвердить', 'Растау', 'Confirm')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {c.isOrganizer && !c.closed && (
                <button
                  className="btn pine block"
                  disabled={busy || total(c) < c.target}
                  onClick={() => act('/collections/' + id + '/close', 'PATCH')}
                >
                  {tr('Завершить сбор', 'Жинақты аяқтау', 'Close collection')}
                </button>
              )}
              {!!c.closed && <p>{tr('Сбор завершён', 'Жинақ аяқталды', 'Collection closed')}</p>}
            </>
          )
        )}
      </main>
      <TabBar />
    </div>
  )
}
export function MomentsLink({ g }: { g: GroupFull }) {
  useLanguage()
  return (
    <section className="pad">
      <Link className="feature-link" to={'/moments/' + g.id}>
        <span className="feature-icon">
          <Icon d={ICONS.gift} />
        </span>
        <span className="grow">
          <strong>{tr('Впечатления', 'Әсерлер', 'Memories')}</strong>
          <small>
            {g.exchangeOpen
              ? tr('Фото, благодарности и реакции', 'Фото, алғыс және реакциялар', 'Photos, thanks and reactions')
              : tr('Откроется в день вручения', 'Табыстау күні ашылады', 'Opens on gift day')}
          </small>
        </span>
        <span>›</span>
      </Link>
    </section>
  )
}
type Post = {
  id: number
  name: string
  body: string
  hasPhoto: boolean
  mine: boolean
  comments: { id: number; name: string; body: string }[]
  reactions: { count: number; mine: boolean }[]
}
// Фото поста грузится отдельным запросом и один раз: лента обновляется без тяжёлых картинок
const photoCache = new Map<string, Promise<string>>()
function MomentPhoto({ path }: { path: string }) {
  const [src, S] = useState('')
  useEffect(() => {
    let p = photoCache.get(path)
    if (!p) {
      p = api<{ photo: string }>(path).then((r) => r.photo)
      photoCache.set(path, p)
      p.catch(() => photoCache.delete(path))
    }
    let alive = true
    p.then((x) => alive && S(x)).catch(() => {})
    return () => {
      alive = false
    }
  }, [path])
  return src ? (
    <img className="memory-photo" src={src} alt={tr('Фото подарка', 'Сыйлық фотосы', 'Gift photo')} />
  ) : (
    <div className="memory-photo memory-photo-loading" aria-hidden="true" />
  )
}
async function shrinkPhoto(file: File, max = 1280): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * k)
  canvas.height = Math.round(bitmap.height * k)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (const q of [0.82, 0.7, 0.55]) {
    const url = canvas.toDataURL('image/jpeg', q)
    if (url.length < 600_000) return url
  }
  throw new Error('too big')
}
export function Moments() {
  useLanguage()
  const nav = useNavigate(),
    { id } = useParams()
  const [g, G] = useState<GroupFull | null>(null),
    [posts, S] = useState<Post[]>([]),
    [body, B] = useState(''),
    [photo, F] = useState(''),
    [err, E] = useState(''),
    [busy, Q] = useState(false),
    [comments, C] = useState<Record<number, string>>({})
  const base = '/groups/' + id + '/moments'
  async function load() {
    try {
      const group = await api<GroupFull>('/groups/' + id)
      G(group)
      if (group.exchangeOpen) S(await api<Post[]>(base))
    } catch (e) {
      E((e as Error).message)
    }
  }
  useEffect(() => {
    load()
    const tm = setInterval(load, 8000)
    return () => clearInterval(tm)
  }, [id])
  async function act(path: string, method: string, data?: unknown) {
    Q(true)
    E('')
    try {
      await api(base + path, method, data)
      await load()
      return true
    } catch (e) {
      E((e as Error).message)
      return false
    } finally {
      Q(false)
    }
  }
  // Фото с телефона обычно весит мегабайты: уменьшаем до 1280 px и JPEG прямо в браузере
  async function choose(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type) || f.size > 15_000_000) {
      E(tr('Фото JPG, PNG или WebP до 15 МБ', 'JPG, PNG немесе WebP 15 МБ дейін', 'JPG, PNG or WebP up to 15 MB'))
      return
    }
    try {
      F(await shrinkPhoto(f))
    } catch {
      E(tr('Не удалось прочитать фото', 'Фотоны оқу мүмкін болмады', 'Could not read the photo'))
    }
  }
  async function publish(e: FormEvent) {
    e.preventDefault()
    if (await act('', 'POST', { body, photo })) {
      B('')
      F('')
    }
  }
  return (
    <div className="screen">
      <Header title={tr('Впечатления', 'Әсерлер', 'Memories')} onBack={() => nav('/g/' + id)} />
      <main className="scroll pad stack new-page">
        {err && <div className="error">{translate(err)}</div>}
        {g && !g.exchangeOpen ? (
          <div className="card">{tr('Откроется в день вручения', 'Табыстау күні ашылады', 'Opens on gift day')}</div>
        ) : (
          g && (
            <>
              <form className="card stack" onSubmit={publish}>
                <h2>{tr('Поделиться впечатлениями', 'Әсерлермен бөлісу', 'Share a memory')}</h2>
                <textarea
                  maxLength={1500}
                  value={body}
                  onChange={(e) => B(e.target.value)}
                  placeholder={tr('Напишите благодарность', 'Алғыс жазыңыз', 'Write a thank you')}
                />
                <label className="photo-select">
                  {tr('Добавить фото', 'Фото қосу', 'Add photo')}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={choose} />
                </label>
                {photo && (
                  <>
                    <img className="memory-photo" src={photo} alt="" />
                    <button type="button" className="mini-action" onClick={() => F('')}>
                      {translate('Удалить')}
                    </button>
                  </>
                )}
                <button className="btn pine block" disabled={busy || (!body.trim() && !photo)}>
                  {tr('Опубликовать', 'Жариялау', 'Publish')}
                </button>
              </form>
              {posts.map((p) => (
                <article className="card stack" key={p.id}>
                  <div className="memory-head">
                    <strong className="grow">{p.name}</strong>
                    {p.mine && (
                      <button disabled={busy} className="mini-action" onClick={() => act('/' + p.id, 'DELETE')}>
                        {translate('Удалить')}
                      </button>
                    )}
                  </div>
                  <p className="memory-text">{p.body}</p>
                  {p.hasPhoto && <MomentPhoto path={base + '/' + p.id + '/photo'} />}
                  <div className="memory-reactions">
                    {p.reactions.map((r, i) => (
                      <button
                        key={i}
                        className="reaction"
                        aria-pressed={r.mine}
                        disabled={busy}
                        onClick={() => act('/' + p.id + '/reaction', 'PUT', { kind: i, active: !r.mine })}
                      >
                        {['♥', '✦', '🎁'][i]} {r.count}
                      </button>
                    ))}
                  </div>
                  <div className="memory-comments">
                    {p.comments.map((c) => (
                      <p key={c.id}>
                        <strong>{c.name}</strong> {c.body}
                      </p>
                    ))}
                    <form
                      className="comment-form"
                      onSubmit={async (e) => {
                        e.preventDefault()
                        if (await act('/' + p.id + '/comments', 'POST', { body: comments[p.id] }))
                          C({ ...comments, [p.id]: '' })
                      }}
                    >
                      <input
                        maxLength={500}
                        value={comments[p.id] || ''}
                        onChange={(e) => C({ ...comments, [p.id]: e.target.value })}
                        placeholder={tr('Комментарий', 'Пікір', 'Comment')}
                      />
                      <button className="mini-action" disabled={busy || !comments[p.id]?.trim()}>
                        {translate('Отправить')}
                      </button>
                    </form>
                  </div>
                </article>
              ))}
            </>
          )
        )}
      </main>
      <TabBar />
    </div>
  )
}

export function GroupReveal() {
  useLanguage()
  const { id } = useParams(),
    nav = useNavigate()
  const [pairs, P] = useState<{ giver: { name: string }; receiver: { name: string } }[]>([]),
    [error, E] = useState('')
  useEffect(() => {
    let live = true
    api<{ giver: { name: string }; receiver: { name: string } }[]>('/groups/' + id + '/reveal')
      .then((x) => {
        if (live) P(x)
      })
      .catch((e) => {
        if (live) E(e.message)
      })
    return () => {
      live = false
    }
  }, [id])
  return (
    <div className="screen">
      <Header title={tr('Раскрытие Сант', 'Санталарды ашу', 'Santa reveal')} onBack={() => nav('/g/' + id)} />
      <main className="scroll pad stack new-page">
        {error && <div className="error">{translate(error)}</div>}
        {pairs.map((p, i) => (
          <div key={i} className="card row">
            <span className="grow">{p.giver.name}</span>
            <span>→</span>
            <span className="grow">{p.receiver.name}</span>
          </div>
        ))}
      </main>
      <TabBar />
    </div>
  )
}
