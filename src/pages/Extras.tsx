import { useLanguage } from '../language'
import { translate, locale } from '../language'
import { useEffect, useState, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Header, Icon, ICONS } from '../components/ui'
import { poll, useServerEvents } from '../live'
import { autoGrow, sendsOnEnter } from '../components/composer'
type Notice = { id: number; groupId: number | null; body: string; seen: number; link?: string; createdAt: string }
type SupportMessage = { id: number; body: string; mine: boolean; fromSupport: boolean; createdAt: string }
export function Notifications() {
  useLanguage()

  const nav = useNavigate()
  const [list, L] = useState<Notice[]>([])
  const [err, E] = useState('')
  const [filter, F] = useState('all')
  const [busy, B] = useState(false)
  const [ready, R] = useState(false)
  const seq = useRef(0)
  async function load() {
    const n = ++seq.current
    try {
      const data = await api<Notice[]>('/notifications')
      if (n === seq.current) {
        L(data)
        R(true)
      }
    } catch (e) {
      if (n === seq.current) E((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
    const stop = poll(load, 10000)
    return () => {
      stop()
      seq.current++
    }
  }, [])
  useServerEvents((e) => {
    if (e.type === 'notification') void load()
  })
  async function act(path: string, method: string) {
    B(true)
    E('')
    try {
      await api(path, method)
      await load()
    } catch (e) {
      E((e as Error).message)
    } finally {
      B(false)
    }
  }
  const unread = list.filter((n) => !n.seen)
  const read = list.filter((n) => n.seen)
  const fmt = (s: string) =>
    new Date(/^\d{4}-\d{2}-\d{2} /.test(s) ? s.replace(' ', 'T') + 'Z' : s).toLocaleString(locale(), {
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    })
  function item(n: Notice) {
    return (
      <article className={'notice-item ' + (!n.seen ? 'is-new' : '')} key={n.id}>
        <span className="notice-symbol">
          <Icon d={n.body.includes('сообщение') || n.link === '/support' ? ICONS.chat : ICONS.bell} size={20} w={1.7} />
        </span>
        <div className="notice-content">
          <div className="notice-body">{translate(n.body)}</div>
          <time>{fmt(n.createdAt)}</time>
          <div className="notice-actions">
            {n.groupId && (
              <Link
                to={'/g/' + n.groupId}
                onClick={() => {
                  if (!n.seen) void act('/notifications/' + n.id, 'PATCH')
                }}
              >
                {translate('Открыть группу')}
              </Link>
            )}
            {n.link === '/support' && <Link to="/support">{translate('Открыть чат')}</Link>}
            {!n.seen && (
              <button disabled={busy} onClick={() => act('/notifications/' + n.id, 'PATCH')}>
                {translate('Прочитано')}
              </button>
            )}
          </div>
        </div>
        <button
          className="notice-delete"
          disabled={busy}
          aria-label={translate('Удалить уведомление')}
          title={translate('Удалить уведомление')}
          onClick={() => act('/notifications/' + n.id, 'DELETE')}
        >
          <Icon d={ICONS.trash} size={19} w={1.7} />
        </button>
      </article>
    )
  }
  return (
    <div className="screen">
      <Header titleKey="Уведомления" onBack={() => nav(-1)} />
      <main className="scroll pad stack notice-page">
        <div className="notice-toolbar">
          <div className="notice-filters" aria-label={translate('Фильтр уведомлений')}>
            <button aria-pressed={filter === 'all'} onClick={() => F('all')}>
              {translate('Все')}
            </button>
            <button aria-pressed={filter === 'new'} onClick={() => F('new')}>
              {translate('Новые · ')}
              {unread.length}
            </button>
          </div>
          {unread.length > 0 && (
            <button className="notice-read-all" disabled={busy} onClick={() => act('/notifications/read', 'POST')}>
              {translate('Прочитать все')}
            </button>
          )}
        </div>
        {err && (
          <div className="error" role="alert">
            {translate(err)}
          </div>
        )}
        {!ready && !err && <p>{translate('Загрузка…')}</p>}
        {ready && !list.length && <p>{translate('Уведомлений пока нет.')}</p>}
        <div className="notice-sections swap-in" key={filter}>
          {unread.length > 0 && (
            <div className="notice-section">
              <h2>{translate('Новые')}</h2>
              <div className="notice-list">{unread.map(item)}</div>
            </div>
          )}
          {filter === 'new' && ready && unread.length === 0 && list.length > 0 && (
            <p>{translate('Новых уведомлений нет.')}</p>
          )}
          {filter === 'all' && read.length > 0 && (
            <div className="notice-section">
              <h2>{translate('Прочитанные')}</h2>
              <div className="notice-list">{read.map(item)}</div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
// Чат поддержки с командой Gifto. Сообщения уходят в Telegram-группу команды,
// ответы приходят сюда и в колокольчик сразу через /api/events
const stamp = (s: string) => new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? s.replace(' ', 'T') + 'Z' : s)
const supportDay = (s: string) => stamp(s).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })
const supportTime = (s: string) => stamp(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
export function Support() {
  useLanguage()
  const nav = useNavigate()
  const [text, T] = useState('')
  const [list, L] = useState<SupportMessage[]>([])
  const [err, E] = useState('')
  const [busy, B] = useState(false)
  const scroll = useRef<HTMLElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const nearBottom = useRef(true)
  const count = useRef(0)
  const load = () =>
    api<SupportMessage[]>('/support/messages')
      .then((ms) => {
        L(ms)
        E('')
      })
      .catch((e) => E(e.message))
  useEffect(() => {
    load()
    return poll(load, 10000)
  }, [])
  useServerEvents((e) => {
    if (e.type === 'support') load()
  })
  // Новое сообщение: прокрутить вниз, если пользователь и так был внизу
  useEffect(() => {
    if (list.length !== count.current && (nearBottom.current || count.current === 0)) {
      const el = scroll.current
      if (el) el.scrollTop = el.scrollHeight
    }
    count.current = list.length
  }, [list])
  useEffect(() => autoGrow(input.current), [text])
  // Открыли чат поддержки: поле ввода сразу активно
  useEffect(() => {
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
  }, [])
  async function send() {
    const body = text.trim()
    if (!body || busy) return
    B(true)
    E('')
    try {
      const m = await api<SupportMessage>('/support/messages', 'POST', { body, page: window.location.href })
      T('')
      nearBottom.current = true
      L((ms) => (ms.some((x) => x.id === m.id) ? ms : [...ms, m]))
    } catch (e) {
      E((e as Error).message)
    } finally {
      B(false)
      input.current?.focus()
    }
  }
  return (
    <div className="screen chat-screen">
      <header className="pad stack" style={{ paddingTop: 20 }}>
        <div className="chat-heading">
          <button className="back-round" aria-label={translate('Назад')} onClick={() => nav('/profile')}>
            <Icon d={ICONS.back} w={1.8} />
          </button>
          <div>
            <h1 className="title">{translate('Поддержка')}</h1>
            <span className="small">{translate('Команда Gifto')}</span>
          </div>
        </div>
      </header>
      <main
        className="scroll"
        ref={scroll}
        onScroll={(e) => {
          const t = e.currentTarget
          nearBottom.current = t.scrollHeight - t.scrollTop - t.clientHeight < 90
        }}
      >
        <div className="pad chat-messages" style={{ paddingTop: 16 }}>
          <div className="message chat-bubble support-intro">
            <strong className="chat-sender">{translate('Команда Gifto')}</strong>
            <span className="multiline">
              {translate(
                'Здравствуйте! Напишите, что случилось, и мы ответим здесь. Не отправляйте пароли или секретные коды.',
              )}
            </span>
          </div>
          {list.map((m, i) => {
            const prev = list[i - 1]
            const newDay = !prev || supportDay(prev.createdAt) !== supportDay(m.createdAt)
            return (
              <div className="chat-entry" key={m.id}>
                {newDay && <div className="chat-date">{supportDay(m.createdAt)}</div>}
                <div
                  className={
                    'message chat-bubble' +
                    (m.mine ? ' mine' : '') +
                    (!newDay && prev.mine === m.mine ? ' consecutive' : '')
                  }
                >
                  {!m.mine && (newDay || prev.mine) && (
                    <strong className="chat-sender">{translate('Команда Gifto')}</strong>
                  )}
                  <span className="multiline">{m.body}</span>
                  <span className="chat-time">
                    {supportTime(m.createdAt)}
                    {m.mine && <span title={translate('Отправлено')}> ✓</span>}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
        {err && <div className="pad error">{translate(err)}</div>}
      </main>
      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
        style={{ paddingBottom: 12 }}
      >
        <textarea
          className="box-input"
          rows={1}
          aria-label={translate('Сообщение')}
          maxLength={5000}
          placeholder={translate('Сообщение')}
          ref={input}
          value={text}
          onChange={(e) => T(e.target.value)}
          onKeyDown={(e) => {
            if (sendsOnEnter(e)) {
              e.preventDefault()
              send()
            }
          }}
        />
        <button className="btn red" aria-label={translate('Отправить')} disabled={busy || !text.trim()}>
          <Icon d={ICONS.send} />
        </button>
      </form>
    </div>
  )
}
