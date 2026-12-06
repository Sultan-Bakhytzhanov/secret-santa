import { useLanguage } from '../language'
import { translate, locale, tr } from '../language'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, fmtDate, fmtMoney, type GroupFull } from '../api'
import { Avatar, Header, Icon, ICONS, TabBar } from '../components/ui'
import { MomentsLink } from './Seasonal'
import CorporateRoster from './CorporateRoster'
import QrCode, { qrSvg } from '../components/QrCode'
import { CardComposer, CardReveal } from '../components/SantaCard'
import { CategoryChip } from '../components/CategoryChips'
import { useUser } from '../App'
import Countdown from '../components/Countdown'
import DrawReveal from '../components/DrawReveal'
import { poll, useServerEvents } from '../live'

export function Tags({ likes, dislikes }: { likes: string[]; dislikes: string[] }) {
  useLanguage()

  return (
    <div className="stack">
      {likes.length > 0 && (
        <>
          <h2>{translate('Что нравится')}</h2>
          <div className="chips">
            {likes.map((k) => (
              <CategoryChip key={k} k={k} pressed />
            ))}
          </div>
        </>
      )}
      {dislikes.length > 0 && (
        <>
          <h2>{translate('Точно не дарить')}</h2>
          <div className="chips">
            {dislikes.map((k) => (
              <CategoryChip key={k} k={k} no pressed />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default function Group() {
  useLanguage()

  const { id } = useParams()
  const nav = useNavigate()
  const { user } = useUser()
  const [g, setG] = useState<GroupFull | null>(null)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)
  const [showQr, setShowQr] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reveal, setReveal] = useState(false)
  const [opened, setOpened] = useState(false)
  // createdAt в ключе: после пересоздания базы id группы и drawVersion повторяются, и анимация считалась бы уже показанной
  const seenKey = `santa_revealed_${id}_${user?.id}_${g?.createdAt ?? ''}_${g?.drawVersion ?? 0}`

  const load = useCallback(
    () =>
      api<GroupFull>('/groups/' + id)
        .then(setG)
        .catch((e) => setErr(e.message)),
    [id],
  )
  useEffect(() => {
    load()
    return poll(load, 10000)
  }, [load])
  // Жеребьёвка, статусы подарков, новые участники — сразу, без ожидания опроса
  useServerEvents((e) => {
    if (e.type === 'group' && e.groupId === Number(id)) void load()
  })
  // Анимацию показываем каждому участнику один раз, при первом открытии группы после жеребьёвки
  useEffect(() => {
    if (g?.recipient && !localStorage.getItem(seenKey)) setReveal(true)
    if (!g?.recipient) setReveal(false)
  }, [g, seenKey])
  const closeReveal = () => {
    localStorage.setItem(seenKey, '1')
    setReveal(false)
  }
  // Открытка от Санты: в день вручения сама открывается один раз, потом по кнопке
  const [showCard, setShowCard] = useState(false)
  const cardKey = `gifto_card_seen_${id}_${user?.id}_${g?.createdAt ?? ''}_${g?.drawVersion ?? 0}`
  useEffect(() => {
    // Сначала анимация жеребьёвки, если её ещё не видели, потом открытка: два окна сразу не показываем
    const drawPending = !!g?.recipient && !localStorage.getItem(seenKey)
    if (g?.santaCard && !reveal && !drawPending && !localStorage.getItem(cardKey)) setShowCard(true)
  }, [g?.santaCard, g?.recipient, reveal, seenKey, cardKey])
  const closeCard = useCallback(() => {
    localStorage.setItem(cardKey, '1')
    setShowCard(false)
  }, [cardKey])

  async function draw() {
    setErr('')
    setBusy(true)
    try {
      await api('/groups/' + id + '/draw', 'POST')
      await load()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function action(path: string, method = 'POST', body?: unknown) {
    setBusy(true)
    setErr('')
    try {
      await api('/groups/' + id + path, method, body)
      await load()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function depart(deleteGroup: boolean) {
    const warning = deleteGroup
      ? tr(
          'Удалить группу навсегда? Все участники, переписка и впечатления этой группы будут удалены.',
          'Топты біржола жою керек пе? Қатысушылар, хаттар және әсерлер жойылады.',
          'Delete this group forever? Memberships, chats and memories will be deleted.',
        )
      : tr(
          'Покинуть группу? Если вы организатор, роль перейдёт другому участнику, пустая группа удалится.',
          'Топтан шығу керек пе? Ұйымдастырушы болсаңыз, рөл басқа қатысушыға өтеді, бос топ жойылады.',
          'Leave the group? An organizer passes the role to another member; an empty group is deleted.',
        )
    if (!confirm(warning)) return
    setBusy(true)
    setErr('')
    try {
      await api('/groups/' + id + (deleteGroup ? '' : '/leave'), deleteGroup ? 'DELETE' : 'POST')
      nav('/', { replace: true })
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function copy() {
    if (!g) return
    const link = `${location.origin}/join/${g.code}`
    navigator.clipboard?.writeText(
      translate('Присоединяйся к Тайному Санте «') +
        String(g.name) +
        '»: ' +
        String(link) +
        translate(' (код ') +
        String(g.code) +
        ')',
    )
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  if (!g)
    return (
      <div className="screen">
        <Header titleKey="Группа" onBack={() => nav('/')} />
        {err && (
          <div className="pad" style={{ paddingTop: 20 }}>
            <div className="error">{translate(err)}</div>
          </div>
        )}
      </div>
    )
  const r = g.recipient

  return (
    <div className="screen">
      <Header
        tone={r ? 'red' : 'green'}
        title={g.name}
        sub={`${fmtDate(g.date)}, ${fmtMoney(g.budget, g.budgetMin)}`}
        onBack={() => nav('/')}
      />
      <main className="scroll" style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '20px 0 20px' }}>
        <section className="pad">
          <Countdown date={g.date} />
        </section>
        <MomentsLink g={g} />
        {g.corporate && g.isOrganizer && (
          <CorporateRoster id={g.id} code={g.code} open={g.status === 'open'} capacity={g.capacity ?? 200} />
        )}
        {g.santaCard && (
          <section className="pad">
            <button type="button" className="card santa-card-cta" onClick={() => setShowCard(true)}>
              <span className="envelope-mini" aria-hidden="true">
                💌
              </span>
              <span className="grow stack" style={{ gap: 2 }}>
                <strong>
                  {tr(
                    'Вам открытка от Тайного Санты',
                    'Сізге Құпия Аяз атадан ашықхат',
                    'A card from your Secret Santa',
                  )}
                </strong>
                <span className="muted small">
                  {tr('Нажмите, чтобы открыть конверт', 'Конвертті ашу үшін басыңыз', 'Tap to open the envelope')}
                </span>
              </span>
            </button>
          </section>
        )}
        {g.exchangeOpen && (
          <section className="pad">
            <div className="card stack exchange-card">
              <h2>{translate('Момент подарков')}</h2>
              {!opened ? (
                <>
                  <div className="exchange-gift">
                    <Icon d={ICONS.gift} size={64} w={1.5} />
                  </div>
                  <p>{translate('Время дарить радость!')}</p>
                  <button className="btn red block" onClick={() => setOpened(true)}>
                    {translate('Открыть праздничную коробку')}
                  </button>
                </>
              ) : (
                <>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={g.received}
                      disabled={busy}
                      onChange={(e) => action('/exchange', 'PATCH', { received: e.target.checked })}
                    />
                    {translate(' Я получил подарок')}
                  </label>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={g.revealConsent}
                      disabled={busy}
                      onChange={(e) => action('/exchange', 'PATCH', { revealConsent: e.target.checked })}
                    />
                    {translate(' Разрешить моему получателю узнать, кто его Санта')}
                  </label>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={!!g.groupRevealConsent}
                      disabled={busy || g.groupRevealed}
                      onChange={(e) => action('/exchange', 'PATCH', { groupRevealConsent: e.target.checked })}
                    />
                    {tr(
                      'Разрешить показать мою пару всем участникам группы',
                      'Менің жұбымды барлық топ мүшелеріне көрсетуге рұқсат беру',
                      'Allow everyone in the group to see my pair',
                    )}
                  </label>
                  {g.isOrganizer && g.groupRevealReady && !g.groupRevealed && (
                    <button className="btn ghost block" disabled={busy} onClick={() => action('/reveal', 'POST')}>
                      {tr(
                        'Раскрыть все пары (все согласны)',
                        'Барлық жұпты ашу (бәрі келісті)',
                        'Reveal all pairs (everyone consented)',
                      )}
                    </button>
                  )}
                  {g.santa ? (
                    <div className="row">
                      <Avatar name={g.santa.avatar} size={44} />
                      <div className="grow">
                        {translate('Твой Тайный Санта: ')}
                        <strong>{g.santa.name}</strong>
                      </div>
                    </div>
                  ) : (
                    <p className="muted small">
                      {translate('Имя дарителя появится после получения подарка и его согласия.')}
                    </p>
                  )}
                  {g.groupRevealed && (
                    <Link className="btn ghost block" to={'/g/' + g.id + '/reveal'}>
                      {tr('Посмотреть раскрытые пары', 'Ашылған жұптарды көру', 'View revealed pairs')}
                    </Link>
                  )}
                  <Link className="btn ghost block" to={'/chats?group=' + g.id + '&kind=santa'}>
                    {translate('Поблагодарить Санту')}
                  </Link>
                </>
              )}
            </div>
          </section>
        )}

        {r && (
          <section className="pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="label-tag">
              <Avatar name={r.avatar} size={64} />
              <span style={{ fontSize: 15, fontWeight: 500 }} className="muted">
                {translate('Вы Тайный Санта для')}
              </span>
              <span
                className="display"
                style={{ fontSize: 30, lineHeight: 1.1, color: 'var(--red)', overflowWrap: 'anywhere' }}
              >
                {r.name.toUpperCase()}
              </span>
              <span className="muted small">
                {r.address || translate('Адрес скрыт, уточните в анонимном чате')}
                {r.phone ? ' · ' + r.phone : ''}
              </span>
            </div>
            {r.likes.length + r.dislikes.length > 0 ? (
              <Tags likes={r.likes} dislikes={r.dislikes} />
            ) : (
              <span className="muted">{translate('Опрос пока не пройден')}</span>
            )}
            {r.wishNote && (
              <div className="wish">
                <span style={{ fontSize: 13, fontWeight: 700 }}>{translate('Пожелания')}</span>
                <span style={{ lineHeight: 1.35 }}>{r.wishNote}</span>
              </div>
            )}
            {r.wishItems.map((item, i) => (
              <div className="wish" key={i}>
                {item.title}
                {item.url && (
                  <a href={item.url} target="_blank" rel="noopener noreferrer">
                    {translate('Ссылка на подарок')}
                  </a>
                )}
              </div>
            ))}
            {/* Эльф подбирает идеи по вишлисту и бюджету; получатель об этом не узнаёт */}
            <Link className="btn pine block elf-ideas-btn" to={'/elf?group=' + g.id}>
              <Icon d={ICONS.sparkle} size={18} w={1.7} />{' '}
              {tr('Идеи для моего получателя', 'Алушыма идеялар', 'Ideas for my recipient')}
            </Link>
            <label className="card">
              <input
                type="checkbox"
                checked={g.purchased}
                disabled={busy}
                onChange={(e) => action('/progress', 'PATCH', { purchased: e.target.checked })}
              />
              {translate(' Подарок куплен')}
            </label>
            <CardComposer groupId={g.id} card={g.myCard} exchangeOpen={g.exchangeOpen} onSaved={load} />
            <Link className="btn ghost block" to={'/chats?group=' + g.id}>
              {translate('Написать получателю')}
            </Link>
            <span className="muted small" style={{ textAlign: 'center' }}>
              {translate('Кто чей Санта, не знает никто, даже организатор.')}
            </span>
            <button className="link" style={{ alignSelf: 'center', fontSize: 14 }} onClick={() => setReveal(true)}>
              {translate('Показать жеребьёвку ещё раз')}
            </button>
          </section>
        )}

        {g.status === 'open' && (
          <section className="pad">
            <div className="card invite-card" style={{ borderStyle: 'dashed' }}>
              <div>
                <span className="muted small">{translate('Код приглашения')}</span>
                <div className="code" style={{ color: 'var(--red)' }}>
                  {g.code}
                </div>
              </div>
              <div className="invite-actions">
                <button className="btn ghost" onClick={copy}>
                  <Icon d={ICONS.copy} size={16} />
                  {copied ? translate('Скопировано') : translate('Ссылка')}
                </button>
                <button className="btn ghost" onClick={() => setShowQr(true)}>
                  <Icon d={ICONS.qr} size={16} />
                  {tr('QR-код', 'QR-код', 'QR code')}
                </button>
              </div>
            </div>
          </section>
        )}

        {err && (
          <div className="pad">
            <div className="error">{translate(err)}</div>
          </div>
        )}
        {g.status === 'drawn' && (
          <section className="pad stack">
            <div className="card stack">
              <h2>{translate('Подготовка подарков')}</h2>
              <span>
                {translate('Куплено: ')}
                {g.progress}
                {translate(' из ')}
                {g.members}
              </span>
              <progress max={g.members} value={g.progress} />
              <span>
                {translate('Получено: ')}
                {g.receivedCount}
                {translate(' из ')}
                {g.members}
              </span>
              <progress max={g.members} value={g.receivedCount} />
            </div>
            {g.isOrganizer && (
              <button
                className="btn ghost block"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      translate(
                        'Отменить жеребьёвку? Все старые назначения и личные чаты будут удалены. Участники получат уведомление.',
                      ),
                    )
                  )
                    action('/reset')
                }}
              >
                {translate('Отменить жеребьёвку')}
              </button>
            )}
          </section>
        )}
        {g.isOrganizer && g.status === 'open' && (
          <section className="pad">
            <details className="card">
              <summary>{translate('Исключения жеребьёвки')}</summary>
              <p className="muted small">
                {translate('Выберите, кто кому не должен дарить. Это ограничения, а не результаты.')}
              </p>
              {g.membersList.map((a) => (
                <details key={a.id}>
                  <summary>
                    {tr(`${a.name} не дарит…`, `${a.name} сыйлық бермейді…`, `${a.name} cannot give to…`)}
                  </summary>
                  {g.membersList
                    .filter((b) => b.id !== a.id)
                    .map((b) => (
                      <label className="row" key={b.id}>
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={g.exclusions.some((x) => x.giver === a.id && x.receiver === b.id)}
                          onChange={(e) =>
                            action('/exclusions', 'PUT', {
                              exclusions: e.target.checked
                                ? [...g.exclusions, { giver: a.id, receiver: b.id }]
                                : g.exclusions.filter((x) => x.giver !== a.id || x.receiver !== b.id),
                            })
                          }
                        />
                        {b.name}
                      </label>
                    ))}
                </details>
              ))}
            </details>
          </section>
        )}
        <section className="participant-list">
          <div className="section-label">
            {translate('Участники · ')}
            {g.membersList.length}
          </div>
          {g.membersList.map((m) => (
            <div key={m.id} className="row" style={{ padding: '10px 20px' }}>
              <Avatar name={m.avatar} size={40} />
              <div className="grow">
                <span style={{ fontWeight: 700 }}>
                  {m.name}
                  {m.id === user?.id && (
                    <span className="muted" style={{ fontWeight: 400 }}>
                      {translate(' (вы)')}
                    </span>
                  )}
                </span>
              </div>
              <span className="small" style={{ color: m.quizDone ? 'var(--green)' : 'var(--muted)', fontWeight: 500 }}>
                {m.quizDone ? translate('вишлист готов') : translate('без вишлиста')}
              </span>
              {g.isOrganizer && g.status === 'open' && m.id !== user?.id && (
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => {
                    if (confirm(translate('Исключить участника?'))) action('/members/' + m.id, 'DELETE')
                  }}
                >
                  {translate('Исключить')}
                </button>
              )}
            </div>
          ))}
        </section>

        {g.status === 'open' && (
          <section className="pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {err && <div className="error">{translate(err)}</div>}
            {g.isOrganizer ? (
              <>
                <button className="btn red block" onClick={draw} disabled={busy || g.membersList.length < 3}>
                  <Icon d={ICONS.shuffle} size={20} />
                  {translate('Провести жеребьёвку\n                ')}
                </button>
                <span className="muted small" style={{ textAlign: 'center' }}>
                  {g.membersList.length < 3
                    ? translate('Нужно ещё ') + String(3 - g.membersList.length) + translate(', минимум 3 человека')
                    : translate('После жеребьёвки новые люди вступить не смогут')}
                </span>
              </>
            ) : (
              <span className="muted" style={{ textAlign: 'center' }}>
                {tr(
                  `Ждём, когда ${g.organizerName} проведёт жеребьёвку`,
                  `${g.organizerName} жеребе өткізгенін күтеміз`,
                  `Waiting for ${g.organizerName} to run the draw`,
                )}
              </span>
            )}
            <Link to="/quiz" className="btn ghost block" style={{ marginTop: 6 }}>
              {translate('Мой вишлист')}
            </Link>
          </section>
        )}
        <section className="pad">
          <details className="card stack group-manage-card">
            <summary>{tr('Управление участием', 'Қатысуды басқару', 'Manage membership')}</summary>
            <div className="group-manage-actions">
              {/* Выйти можно только до жеребьёвки: после неё уход сломал бы пары у остальных */}
              {g.status === 'open' ? (
                <button type="button" className="manage-action leave" disabled={busy} onClick={() => depart(false)}>
                  <span className="manage-icon">
                    <Icon d={ICONS.back} size={18} />
                  </span>
                  <span className="grow">
                    <strong>{tr('Покинуть группу', 'Топтан шығу', 'Leave group')}</strong>
                    <small>{tr('Можно до жеребьёвки', 'Жеребеге дейін болады', 'Possible before the draw')}</small>
                  </span>
                </button>
              ) : (
                !g.isOrganizer && (
                  <p className="muted small">
                    {tr(
                      'После жеребьёвки выйти нельзя. Если не можете участвовать, напишите организатору: он перезапустит жеребьёвку без вас.',
                      'Жеребеден кейін шығуға болмайды. Қатыса алмасаңыз, ұйымдастырушыға жазыңыз: ол жеребені сізсіз қайта өткізеді.',
                      'You cannot leave after the draw. If you cannot take part, ask the organizer to redraw without you.',
                    )}
                  </p>
                )
              )}
              {g.isOrganizer && (
                <button type="button" className="manage-action danger" disabled={busy} onClick={() => depart(true)}>
                  <span className="manage-icon">
                    <Icon d={ICONS.trash} size={18} />
                  </span>
                  <span className="grow">
                    <strong>{tr('Удалить группу', 'Топты жою', 'Delete group')}</strong>
                    <small>
                      {tr(
                        'Удалит участников, чаты и впечатления',
                        'Қатысушылар, чаттар және әсерлер жойылады',
                        'Deletes members, chats and memories',
                      )}
                    </small>
                  </span>
                </button>
              )}
            </div>
            {err && <div className="error">{translate(err)}</div>}
          </details>
        </section>
      </main>
      <TabBar />
      {showQr && g.status === 'open' && <InviteQr name={g.name} code={g.code} onClose={() => setShowQr(false)} />}
      {showCard && g.santaCard && <CardReveal card={g.santaCard} onClose={closeCard} />}
      {reveal && r && (
        <DrawReveal
          members={g.membersList}
          recipient={r}
          budget={fmtMoney(g.budget, g.budgetMin)}
          onClose={closeReveal}
        />
      )}
    </div>
  )
}

// Большой QR для показа на экране или слайде. Ссылка постоянная: код группы не меняется
function InviteQr({ name, code, onClose }: { name: string; code: string; onClose: () => void }) {
  const link = `${location.origin}/join/${code}`
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const download = () => {
    const url = URL.createObjectURL(new Blob([qrSvg(link)], { type: 'image/svg+xml' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `gifto-${code}.svg`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <div
      className="qr-bg"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={tr('QR-код группы', 'Топтың QR-коды', 'Group QR code')}
    >
      <div className="qr-card" onClick={(e) => e.stopPropagation()}>
        <div className="qr-title">{name}</div>
        <QrCode
          text={link}
          size={300}
          label={tr('QR-код для вступления в группу', 'Топқа қосылу QR-коды', 'QR code to join the group')}
        />
        <div className="qr-hint">
          {tr(
            'Наведите камеру телефона, чтобы вступить',
            'Қосылу үшін телефон камерасын бағыттаңыз',
            'Point your phone camera to join',
          )}
        </div>
        <div className="qr-code-line">
          {tr('или введите код', 'немесе кодты енгізіңіз', 'or enter the code')} <b>{code}</b>
        </div>
        <div className="qr-link">{link.replace(/^https?:\/\//, '')}</div>
        <div className="qr-actions">
          <button className="btn ghost" onClick={download}>
            {tr('Скачать для слайда', 'Слайдқа жүктеу', 'Download for slides')}
          </button>
          <button className="btn" onClick={onClose} autoFocus>
            {tr('Закрыть', 'Жабу', 'Close')}
          </button>
        </div>
      </div>
    </div>
  )
}
