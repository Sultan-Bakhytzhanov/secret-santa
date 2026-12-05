import { useLanguage } from '../language'
import { translate, locale } from '../language'
import { useEffect, useState, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Header, Icon, ICONS } from '../components/ui'
import { poll, useServerEvents } from '../live'
type Notice = { id: number; groupId: number | null; body: string; seen: number; createdAt: string }
type Ticket = { id: number; body: string; createdAt: string }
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
          <Icon d={n.body.includes('сообщение') ? ICONS.chat : ICONS.bell} size={20} w={1.7} />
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
      </main>
    </div>
  )
}
export function Support() {
  useLanguage()
  const nav = useNavigate()
  const [text, T] = useState('')
  const [list, L] = useState<Ticket[]>([])
  const [err, E] = useState('')
  const [busy, B] = useState(false)
  const [ok, O] = useState<number | null>(null)
  const load = () =>
    api<Ticket[]>('/support')
      .then(L)
      .catch((e) => E(e.message))
  useEffect(() => {
    load()
  }, [])
  async function send() {
    B(true)
    E('')
    try {
      const r = await api<{ id: number }>('/support', 'POST', { body: text, page: window.location.href })
      O(r.id)
      T('')
      await load()
    } catch (e) {
      E((e as Error).message)
    } finally {
      B(false)
    }
  }
  return (
    <div className="screen">
      <Header titleKey="Поддержка" onBack={() => nav('/profile')} />
      <main className="scroll pad stack" style={{ paddingTop: 20 }}>
        <p>{translate('Опишите проблему. Не отправляйте пароли или секретные коды.')}</p>
        <textarea
          className="box-input"
          rows={6}
          maxLength={5000}
          value={text}
          onChange={(e) => T(e.target.value)}
          placeholder={translate('Что произошло?')}
        />
        <button className="btn pine block" disabled={busy || !text.trim()} onClick={send}>
          {translate('Отправить обращение')}
        </button>
        {ok !== null && (
          <p>
            {translate('Обращение №')}
            {ok}
            {translate(' сохранено.')}
          </p>
        )}
        {err && <div className="error">{translate(err)}</div>}
        <h2>{translate('Мои обращения')}</h2>
        {list.map((x) => (
          <div className="card stack" key={x.id}>
            <strong>
              № {x.id}
              {translate(' · принято')}
            </strong>
            <span className="multiline">{x.body}</span>
            <span className="muted small">
              {new Date(
                /^\d{4}-\d{2}-\d{2} /.test(x.createdAt) ? x.createdAt.replace(' ', 'T') + 'Z' : x.createdAt,
              ).toLocaleString(locale())}
            </span>
          </div>
        ))}
      </main>
    </div>
  )
}
