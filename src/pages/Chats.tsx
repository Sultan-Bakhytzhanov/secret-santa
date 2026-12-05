import { useLanguage } from '../language'
import { translate, locale } from '../language'
import { useEffect, useState, useRef, type KeyboardEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, type Group } from '../api'
import { TabBar, Icon, ICONS } from '../components/ui'
import { autoGrow, sendsOnEnter } from '../components/composer'
import { dustAway, restore } from '../components/dust'
import { poll, useServerEvents } from '../live'
type Reaction = { emoji: string; count: number; mine: boolean }
type Message = { id: number; body: string; createdAt: string; mine: boolean; name: string; reactions?: Reaction[] }
const REACTIONS = ['👍', '❤️', '😂', '😮', '🎁', '🎄']
// SQLite datetime('now') is UTC; display dates and times in the viewer's local zone.
const stamp = (s: string) => new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? s.replace(' ', 'T') + 'Z' : s)
const day = (s: string) => stamp(s).toLocaleDateString(locale(), { year: 'numeric', month: 'numeric', day: 'numeric' })
const dateLabel = (s: string) =>
  stamp(s).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'long',
    ...(stamp(s).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  })
const timeLabel = (s: string) => stamp(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
export default function Chats() {
  useLanguage()

  const [params] = useSearchParams()
  const [groups, G] = useState<Group[]>([])
  const [active, A] = useState<number | null>(null)
  const [kind, K] = useState(params.get('kind') === 'santa' ? 'santa' : '')
  const [messages, M] = useState<Message[]>([])
  const [text, T] = useState('')
  const [err, E] = useState('')
  const [busy, B] = useState(false)
  const [previews, P] = useState<Record<string, Message>>({})
  const [menu, Q] = useState<number | null>(null)
  const previewRefresh = useRef<() => void>(() => {})
  const scroll = useRef<HTMLElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const nearBottom = useRef(true)
  const currentPath = useRef('')
  const request = useRef(0)
  useEffect(() => {
    api<Group[]>('/groups')
      .then((gs) => {
        G(gs)
        A(gs.find((x) => x.id === Number(params.get('group')))?.id ?? gs[0]?.id ?? null)
      })
      .catch((e) => E(e.message))
  }, [params])
  const g = groups.find((x) => x.id === active)
  const path = `/groups/${active}/chats/${kind}`
  currentPath.current = path
  // Сообщения, которые сейчас рассыпаются: пока идёт анимация, список не перерисовываем
  const dusting = useRef(new Set<number>())
  const shown = useRef<Message[]>([])
  shown.current = messages
  async function load(p = path) {
    const n = ++request.current
    try {
      const ms = await api<Message[]>(p)
      if (currentPath.current !== p || n !== request.current || dusting.current.size) return
      // Сообщение удалил кто-то другой: оно тоже рассыпается, а не пропадает
      const gone = shown.current.filter((x) => !ms.some((y) => y.id === x.id))
      const els = gone
        .map((x) => document.querySelector<HTMLElement>(`[data-mid="${x.id}"]`))
        .filter((el): el is HTMLElement => !!el)
      if (els.length && gone.length < 5) {
        gone.forEach((x) => dusting.current.add(x.id))
        await Promise.all(els.map(dustAway))
        gone.forEach((x) => dusting.current.delete(x.id))
      }
      if (currentPath.current === p) M(ms)
    } catch (e) {
      if (currentPath.current === p && n === request.current) E((e as Error).message)
    }
  }
  useEffect(() => {
    M([])
    E('')
    nearBottom.current = true
    if (!kind || !active) return
    let live = true
    const refresh = () => {
      if (live) void load(path)
    }
    refresh()
    const stop = poll(refresh, 3000)
    return () => {
      live = false
      stop()
      request.current++
    }
  }, [path])
  useEffect(() => {
    if (kind && nearBottom.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages, kind])
  useEffect(() => autoGrow(input.current), [text, kind])
  async function send() {
    if (!text.trim() || busy) return
    // Фокус остаётся в поле: можно сразу писать следующее сообщение
    input.current?.focus()
    B(true)
    E('')
    try {
      await api(path, 'POST', { body: text })
      if (currentPath.current === path) {
        T('')
        nearBottom.current = true
        await load()
      }
    } catch (e) {
      if (currentPath.current === path) E((e as Error).message)
    } finally {
      B(false)
      input.current?.focus()
    }
  }
  const canAct = (m: Message) => m.mine || (kind === 'general' && !!g?.isOrganizer)
  const rows = [
    { key: 'general', name: translate('Общий чат'), sub: translate('Все участники группы') },
    ...(g?.status === 'drawn'
      ? [
          { key: 'recipient', name: translate('Мой получатель'), sub: translate('Анонимный диалог') },
          { key: 'santa', name: translate('Мой Санта'), sub: translate('Анонимный диалог') },
        ]
      : []),
  ]
  useEffect(() => {
    if (!active || kind) return
    let live = true
    const keys = g?.status === 'drawn' ? ['general', 'recipient', 'santa'] : ['general']
    P({})
    const refresh = async () => {
      const result = await Promise.all(
        keys.map(async (key) => {
          try {
            const ms = await api<Message[]>(`/groups/${active}/chats/${key}`)
            return [key, ms[ms.length - 1]] as const
          } catch {
            return [key, undefined] as const
          }
        }),
      )
      if (live) {
        const next: Record<string, Message> = {}
        for (const [key, m] of result) if (m) next[key] = m
        P(next)
      }
    }
    previewRefresh.current = () => void refresh()
    void refresh()
    const stop = poll(refresh, 10000)
    return () => {
      live = false
      stop()
      previewRefresh.current = () => {}
    }
  }, [active, kind, g?.status])
  // Мгновенные обновления: новое сообщение, удаление, реакция, смена статуса группы
  useServerEvents((e) => {
    if (e.type === 'message' && e.groupId === active) {
      const thread = e.thread === 'group' ? 'general' : e.thread
      if (kind === thread) void load(path)
      else if (!kind) previewRefresh.current()
    }
    if (e.type === 'group')
      api<Group[]>('/groups')
        .then(G)
        .catch(() => {})
  })
  useEffect(() => {
    Q(null)
  }, [path])
  async function remove(m: Message) {
    if (!confirm(translate('Удалить сообщение для всех участников этого диалога?'))) return
    Q(null)
    const el = document.querySelector<HTMLElement>(`[data-mid="${m.id}"]`)
    // Анимация и запрос идут параллельно, список обновляем, когда пыль осела
    dusting.current.add(m.id)
    const dust = (el ? dustAway(el) : Promise.resolve()).finally(() => dusting.current.delete(m.id))
    try {
      await api(m.mine ? `${path}/${m.id}` : `/groups/${g?.id}/messages/${m.id}`, 'DELETE')
      await dust
      if (currentPath.current === path) {
        M((ms) => ms.filter((x) => x.id !== m.id))
        await load()
      }
    } catch (e) {
      await dust
      restore(el)
      if (currentPath.current === path) E((e as Error).message)
    }
  }
  async function react(m: Message, emoji: string) {
    Q(null)
    try {
      const r = await api<{ reactions: Reaction[] }>(`${path}/${m.id}/reactions`, 'POST', { emoji })
      if (currentPath.current === path) M((ms) => ms.map((x) => (x.id === m.id ? { ...x, reactions: r.reactions } : x)))
    } catch (e) {
      if (currentPath.current === path) E((e as Error).message)
    }
  }
  const selected = rows.find((x) => x.key === kind)
  return (
    <div className="screen chat-screen">
      <header className="pad stack" style={{ paddingTop: 20 }}>
        {kind ? (
          <div className="chat-heading">
            <button
              className="back-round"
              aria-label={translate('Назад')}
              onClick={() => {
                K('')
                T('')
              }}
            >
              <Icon d={ICONS.back} w={1.8} />
            </button>
            <div>
              <h1 className="title">{selected?.name}</h1>
              <span className="small">{selected?.sub}</span>
            </div>
          </div>
        ) : (
          <>
            <h1 className="title">{translate('Чаты')}</h1>
            <div className="tabs chat-group-tabs">
              {groups.map((x) => (
                <button
                  key={x.id}
                  aria-selected={active === x.id}
                  onClick={() => {
                    A(x.id)
                    K('')
                    T('')
                  }}
                >
                  {x.name}
                </button>
              ))}
            </div>
          </>
        )}
      </header>
      <main
        className="scroll"
        ref={scroll}
        onScroll={(e) => {
          const t = e.currentTarget
          nearBottom.current = t.scrollHeight - t.scrollTop - t.clientHeight < 90
        }}
      >
        {!kind && (
          <Link to="/elf" className="elf-home-link" style={{ margin: 16 }}>
            <span className="elf-symbol">
              <Icon d={ICONS.sparkle} size={22} />
            </span>
            <span className="elf-home-copy">
              <strong>{translate('Помощник-эльф')}</strong>
              <span>{translate('Идеи подарков и праздников')}</span>
            </span>
            <span>›</span>
          </Link>
        )}
        {!kind && (
          <Link to="/support" className="elf-home-link" style={{ margin: 16 }}>
            <span className="elf-symbol">
              <Icon d={ICONS.headset} size={22} />
            </span>
            <span className="elf-home-copy">
              <strong>{translate('Помощь и поддержка')}</strong>
              <span>{translate('Вопросы и обращения')}</span>
            </span>
            <span>›</span>
          </Link>
        )}
        {!g && <div className="empty">{translate('Вступите в группу, чтобы общаться.')}</div>}
        {g && !kind && (
          <div className="dialog-list swap-in" key={active}>
            {rows.map((r) => {
              const last = previews[r.key]
              return (
                <button className="dialog-row" key={r.key} onClick={() => K(r.key)}>
                  <span className="dialog-avatar">
                    <Icon
                      d={r.key === 'general' ? ICONS.users : r.key === 'recipient' ? ICONS.gift : ICONS.chat}
                      size={23}
                      w={1.7}
                    />
                  </span>
                  <span className="dialog-copy">
                    <span className="dialog-title">{r.name}</span>
                    <span className="dialog-preview">
                      {last
                        ? (last.mine ? translate('Вы: ') : r.key === 'general' ? last.name + ': ' : '') + last.body
                        : r.sub}
                    </span>
                  </span>
                  {last && (
                    <time className="dialog-time">
                      {day(last.createdAt) === day(new Date().toISOString())
                        ? timeLabel(last.createdAt)
                        : dateLabel(last.createdAt)}
                    </time>
                  )}
                </button>
              )
            })}
          </div>
        )}
        {kind && (
          <div className="pad chat-messages thread-in" key={active + kind} style={{ paddingTop: 16 }}>
            {!messages.length && <p className="muted">{translate('Начните разговор.')}</p>}
            {messages.map((m, i) => {
              const prev = messages[i - 1]
              const newDay = !prev || day(prev.createdAt) !== day(m.createdAt)
              return (
                <div className="chat-entry" key={m.id}>
                  {newDay && <div className="chat-date">{dateLabel(m.createdAt)}</div>}
                  <div
                    className={
                      'message chat-bubble ' +
                      (m.mine ? 'mine' : '') +
                      (!newDay && prev.mine === m.mine && prev.name === m.name ? ' consecutive' : '') +
                      ' actionable' +
                      (menu === m.id ? ' selected' : '')
                    }
                    // Действия открываются нажатием на само сообщение, без отдельной строки с ···
                    data-mid={m.id}
                    role="button"
                    tabIndex={0}
                    aria-label={translate('Действия с сообщением')}
                    aria-expanded={menu === m.id}
                    onClick={() => Q(menu === m.id ? null : m.id)}
                    onKeyDown={(e: KeyboardEvent) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault()
                        Q(menu === m.id ? null : m.id)
                      }
                    }}
                  >
                    {kind === 'general' && !m.mine && (newDay || prev.mine || prev.name !== m.name) && (
                      <strong className="chat-sender">{m.name}</strong>
                    )}
                    <span className="multiline">{m.body}</span>
                    <span className="chat-time">
                      {timeLabel(m.createdAt)}
                      {m.mine && (
                        <span aria-label={translate('Отправлено на сервер')} title={translate('Отправлено на сервер')}>
                          {' '}
                          ✓
                        </span>
                      )}
                    </span>
                    {!!m.reactions?.length && (
                      <span className="reaction-row">
                        {m.reactions.map((r) => (
                          <button
                            key={r.emoji}
                            type="button"
                            className={'reaction-chip' + (r.mine ? ' mine' : '')}
                            aria-pressed={r.mine}
                            aria-label={r.emoji + ' ' + r.count}
                            onClick={(e) => {
                              e.stopPropagation()
                              void react(m, r.emoji)
                            }}
                          >
                            {r.emoji}
                            {r.count > 1 && <span>{r.count}</span>}
                          </button>
                        ))}
                      </span>
                    )}
                  </div>
                  {menu === m.id && (
                    <div className={'message-actions' + (m.mine ? ' mine' : '')}>
                      <span className="reaction-picker" role="group" aria-label={translate('Реакции')}>
                        {REACTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            aria-pressed={!!m.reactions?.find((r) => r.emoji === emoji && r.mine)}
                            onClick={() => void react(m, emoji)}
                          >
                            {emoji}
                          </button>
                        ))}
                      </span>
                      {canAct(m) && (
                        <button className="message-remove" onClick={() => remove(m)}>
                          <Icon d={ICONS.trash} size={15} />
                          {translate('Удалить')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {err && <div className="pad error">{translate(err)}</div>}
      </main>
      {kind && (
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
            maxLength={4000}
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
      )}
      {!kind && <TabBar />}
    </div>
  )
}
