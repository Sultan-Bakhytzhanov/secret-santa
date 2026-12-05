import { useEffect, useRef } from 'react'
import { api, token } from './api'

// Поток событий сервера (SSE, /api/events). События только говорят «есть новое»,
// страница в ответ делает тот же запрос, что и при опросе. Пока поток жив, опрос редкий;
// если поток упал, страницы сами возвращаются к частому опросу
export type Thread = 'group' | 'recipient' | 'santa'
export type ServerEvent =
  | { type: 'message'; groupId: number; thread: Thread; change?: 'new' | 'deleted' | 'reaction' }
  | { type: 'notification'; unread: number }
  | { type: 'group'; groupId: number; status: string }
  | { type: 'support'; change?: 'new' }

const TYPES = ['message', 'notification', 'group', 'support'] as const
const listeners = new Set<(e: ServerEvent) => void>()
let es: EventSource | null = null
let live = false
let retry = 2000
let timer: ReturnType<typeof setTimeout> | undefined
let started = false

export const isLive = () => live

function close() {
  live = false
  es?.close()
  es = null
  clearTimeout(timer)
}

async function connect() {
  close()
  if (!token.get()) return
  try {
    // Одноразовый билет вместо токена в адресе: постоянный токен не попадает в логи
    const { ticket } = await api<{ ticket: string }>('/events/ticket', 'POST')
    const source = new EventSource('/api/events?ticket=' + ticket)
    es = source
    source.onopen = () => {
      live = true
      retry = 2000
    }
    for (const type of TYPES)
      source.addEventListener(type, (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as ServerEvent
          listeners.forEach((fn) => fn(data))
        } catch {
          /* битое событие пропускаем */
        }
      })
    // Билет одноразовый, поэтому браузерный автоповтор не поможет: переподключаемся сами с новым билетом
    source.onerror = () => {
      if (es !== source) return
      close()
      schedule()
    }
  } catch {
    schedule()
  }
}

function schedule() {
  clearTimeout(timer)
  timer = setTimeout(connect, retry)
  retry = Math.min(retry * 2, 30000)
}

function start() {
  if (started) return
  started = true
  window.addEventListener('santa-token', () => {
    retry = 2000
    void connect()
  })
  void connect()
}

// Подписка страницы на события. Обработчик можно менять между рендерами
export function useServerEvents(handler: (e: ServerEvent) => void) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    start()
    const fn = (e: ServerEvent) => ref.current(e)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])
}

// Опрос раз в ms, а пока поток жив — не чаще раза в liveMs (страховка от потерянных событий)
export function poll(fn: () => void, ms: number, liveMs = 30000) {
  let last = Date.now()
  const t = setInterval(() => {
    if (live && Date.now() - last < liveMs) return
    last = Date.now()
    fn()
  }, ms)
  return () => clearInterval(t)
}
