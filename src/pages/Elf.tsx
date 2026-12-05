import { useLanguage } from '../language'
import { translate, locale } from '../language'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Header, Icon, ICONS } from '../components/ui'
import Markdown from '../components/Markdown'
import { autoGrow, sendsOnEnter } from '../components/composer'

type Message = { role: 'user' | 'assistant'; content: string }
type Mode = 'ai' | 'local'
const suggestions = () => [
  translate('Что подарить другу?'),
  translate('Идеи до 5 000 ₸'),
  translate('Как красиво упаковать подарок?'),
  translate('Помоги написать поздравление'),
]
export default function Elf() {
  useLanguage()

  const nav = useNavigate(),
    [messages, setMessages] = useState<Message[]>([]),
    [draft, setDraft] = useState(''),
    [mode, setMode] = useState<Mode | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null),
    scroll = useRef<HTMLElement>(null),
    pending = useRef(false),
    active = useRef(true)
  useEffect(() => {
    active.current = true
    api<{ mode: Mode }>('/elf')
      .then((r) => {
        if (active.current) setMode(r.mode)
      })
      .catch(() => {
        if (active.current) setError('Не удалось проверить режим помощника. Можно повторить запрос.')
      })
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages, busy, error])
  useEffect(() => autoGrow(input.current), [draft])
  async function send(text: string) {
    const content = text.trim()
    if (!content || content.length > 2000 || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setDraft('')
    const next: Message[] = [...messages, { role: 'user', content }]
    setMessages(next)
    try {
      const r = await api<{ reply: string; mode: Mode }>('/elf', 'POST', {
        history: next.slice(-15),
        language: document.documentElement.lang,
      })
      if (active.current) {
        setMessages([...next, { role: 'assistant', content: r.reply }])
        setMode(r.mode)
      }
    } catch (e) {
      if (active.current) {
        setMessages(messages)
        setDraft(content)
        setError((e as Error).message)
      }
    } finally {
      pending.current = false
      if (active.current) {
        setBusy(false)
        // Фокус обратно в поле, чтобы сразу задать следующий вопрос
        requestAnimationFrame(() => input.current?.focus())
      }
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    void send(draft)
  }
  return (
    <div className="screen elf-screen">
      <Header
        titleKey="Помощник-эльф"
        subKey="Подарки и праздничные идеи"
        onBack={() => nav('/chats')}
        right={
          <button
            className="icon-btn elf-reset"
            disabled={busy || !messages.length}
            aria-label={translate('Очистить диалог')}
            title={translate('Очистить диалог')}
            onClick={() => {
              setMessages([])
              setDraft('')
              setError('')
            }}
          >
            <Icon d={ICONS.trash} size={19} w={1.7} />
          </button>
        }
      />
      <main ref={scroll} className="scroll chat-messages elf-messages" aria-label={translate('Диалог с эльфом')}>
        <div className="elf-intro">
          <span className="elf-symbol">
            <Icon d={ICONS.sparkle} size={26} w={1.6} />
          </span>
          <div>
            <h2>{translate('Привет! Я Эльф.')}</h2>
            <p>{translate('Помогу выбрать подарок, придумать упаковку или поздравление.')}</p>
            <span className="elf-mode">
              {mode === 'ai'
                ? translate('ИИ-помощник')
                : mode === 'local'
                  ? translate('Офлайн-советник · без ИИ')
                  : translate('Подключение…')}
            </span>
          </div>
        </div>
        <p className="elf-privacy">
          {translate('Не указывайте имена, адреса, телефоны или секреты жеребьёвки. ')}
          {mode !== 'local' ? translate('В режиме ИИ текст диалога отправляется внешнему ИИ-сервису. ') : ''}
          {translate('Диалог не сохраняется после выхода из раздела.')}
        </p>
        {!messages.length && (
          <div className="elf-suggestions">
            {suggestions().map((s) => (
              <button type="button" key={s} disabled={busy} onClick={() => void send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <div className="elf-transcript" aria-live="polite">
          {messages.map((m, i) => (
            <div key={i} className={'message chat-bubble' + (m.role === 'user' ? ' mine' : '')}>
              {m.role === 'assistant' ? (
                <Markdown className="elf-message-text elf-md" text={m.content} />
              ) : (
                <span className="elf-message-text">{m.content}</span>
              )}
            </div>
          ))}
          {busy && (
            <div className="message chat-bubble elf-thinking" role="status">
              {translate('Эльф готовит ответ…')}
            </div>
          )}
        </div>
        {error && (
          <div className="error elf-error" role="alert">
            {translate(error)}
          </div>
        )}
      </main>
      <form className="chat-composer elf-composer" onSubmit={submit}>
        <textarea
          ref={input}
          rows={1}
          className="box-input"
          aria-label={translate('Вопрос эльфу')}
          placeholder={translate('Спросить эльфа…')}
          value={draft}
          maxLength={2000}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (sendsOnEnter(e)) {
              e.preventDefault()
              void send(draft)
            }
          }}
        />
        <button className="btn red" type="submit" disabled={busy || !draft.trim()} aria-label={translate('Отправить')}>
          <Icon d={ICONS.send} size={22} w={1.7} />
        </button>
      </form>
    </div>
  )
}
