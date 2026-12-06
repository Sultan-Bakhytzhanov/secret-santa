import { userPlace } from '../season-calendar'
import { useLanguage } from '../language'
import { translate, locale, tr } from '../language'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, type Group } from '../api'
import { useUser } from '../App'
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

  // Диалог сохраняется на этом устройстве (localStorage, отдельно для каждого аккаунта), очищается корзиной и при выходе
  const { user } = useUser()
  const storeKey = 'gifto-elf:' + (user?.id ?? 0)
  const saved = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(storeKey) || 'null')
      return v && Array.isArray(v.messages) ? (v as { messages: Message[]; group: number | null }) : null
    } catch {
      return null
    }
  })()
  const nav = useNavigate(),
    [messages, setMessages] = useState<Message[]>(() => saved?.messages ?? []),
    [draft, setDraft] = useState(''),
    [mode, setMode] = useState<Mode | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  // «Идеи для моего получателя»: с groupId сервер добавляет эльфу вишлист получателя и бюджет группы
  const [params] = useSearchParams()
  const [recipientGroup, setRecipientGroup] = useState<number | null>(
    () => Number(params.get('group')) || saved?.group || null,
  )
  useEffect(() => {
    try {
      if (messages.length)
        localStorage.setItem(storeKey, JSON.stringify({ messages: messages.slice(-40), group: recipientGroup }))
      else localStorage.removeItem(storeKey)
    } catch {
      /* хранилище недоступно: диалог просто не сохранится */
    }
  }, [messages, recipientGroup, storeKey])
  const [myGroups, setMyGroups] = useState<(Group & { recipientName: string | null })[]>([])
  const autoAsked = useRef(false)
  const recipientPrompt = () =>
    tr(
      'Подбери 3–5 идей для моего получателя по его вишлисту и бюджету группы',
      'Алушымның тілектер тізімі мен топ бюджеті бойынша 3–5 идея ұсын',
      'Suggest 3–5 ideas for my recipient based on their wishlist and the group budget',
    )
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
    api<(Group & { recipientName: string | null })[]>('/groups')
      .then((gs) => {
        if (active.current) setMyGroups(gs.filter((g) => g.recipientName))
      })
      .catch(() => {})
    return () => {
      active.current = false
    }
  }, [])
  // Пришли по кнопке со страницы группы: сразу спрашиваем идеи
  useEffect(() => {
    // Только по кнопке со страницы группы (?group=), а не при возврате к сохранённому диалогу
    if (params.get('group') && recipientGroup && !autoAsked.current) {
      autoAsked.current = true
      void send(recipientPrompt(), recipientGroup)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages, busy, error])
  useEffect(() => autoGrow(input.current), [draft])
  // Открыли эльфа: поле ввода сразу активно
  useEffect(() => {
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
  }, [])
  async function send(text: string, groupId: number | null = recipientGroup) {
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
        // Ближайший праздник эльф выбирает по стране: её определяем по часовому поясу браузера
        timeZone: userPlace().timeZone,
        ...(groupId ? { groupId } : {}),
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
        onBack={() => nav(params.get('group') ? '/g/' + params.get('group') : '/chats')}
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
              setRecipientGroup(null)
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
          {recipientGroup
            ? tr(
                'Для идей эльф видит вишлист вашего получателя и бюджет группы, без имени и контактов. ',
                'Идеялар үшін эльф алушының тілектер тізімі мен топ бюджетін көреді, атсыз және байланыссыз. ',
                'For ideas the elf sees your recipient’s wishlist and the group budget, without name or contacts. ',
              )
            : ''}
          {tr(
            'Диалог хранится только на этом устройстве, очистить его можно корзиной вверху.',
            'Диалог тек осы құрылғыда сақталады, оны жоғарыдағы себетпен тазалауға болады.',
            'The chat is kept only on this device; clear it with the trash icon at the top.',
          )}
        </p>
        {recipientGroup && (
          <div className="elf-recipient-mode">
            <span>
              {tr('Идеи для получателя', 'Алушыға идеялар', 'Ideas for my recipient')}
              {' · '}
              {myGroups.find((g) => g.id === recipientGroup)?.name ?? ''}
            </span>
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => setRecipientGroup(null)}
              aria-label={tr('Обычный режим', 'Қалыпты режим', 'Regular mode')}
            >
              ×
            </button>
          </div>
        )}
        {!messages.length && (
          <div className="elf-suggestions">
            {!recipientGroup &&
              myGroups.map((g) => (
                <button
                  type="button"
                  key={'g' + g.id}
                  className="elf-recipient-chip"
                  disabled={busy}
                  onClick={() => {
                    setRecipientGroup(g.id)
                    void send(recipientPrompt(), g.id)
                  }}
                >
                  {tr('Идеи для моего получателя', 'Алушыма идеялар', 'Ideas for my recipient')}
                  {myGroups.length > 1 ? ' · ' + g.name : ''}
                </button>
              ))}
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
