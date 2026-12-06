import { translate, locale } from './language'
export type WishItem = { title: string; url: string }
export type User = {
  id: number
  name: string
  phone: string
  email: string
  address: string
  showAddress: boolean
  avatar: string
  likes: string[]
  dislikes: string[]
  wishNote: string
  wishItems: WishItem[]
  quizDone: boolean
  emailVerified?: boolean
  phoneVerified?: boolean
  telegramLinked?: boolean
  tgNotify?: boolean
  googleLinked?: boolean
}
export type Group = {
  id: number
  name: string
  budget: number | null
  budgetMin: number | null
  corporate?: boolean
  capacity?: number
  drawVersion: number
  date: string | null
  code: string
  status: 'open' | 'drawn'
  members: number
  organizerName: string
  isOrganizer: boolean
  already?: boolean
  createdAt?: string
}
export type Member = { id: number; name: string; avatar: string; quizDone: boolean }
export type Recipient = {
  name: string
  avatar: string
  phone: string
  address: string | null
  likes: string[]
  dislikes: string[]
  wishNote: string
  wishItems: WishItem[]
}
export type SantaCardData = { body: string; design: 'snow' | 'gift' | 'tree' | 'heart' }
export type GroupFull = Group & {
  membersList: Member[]
  recipient: Recipient | null
  progress: number
  purchased: boolean
  received: boolean
  receivedCount: number
  revealConsent: boolean
  groupRevealConsent?: boolean
  groupRevealReady?: boolean
  groupRevealed?: boolean
  exchangeOpen: boolean
  santa: { name: string; avatar: string } | null
  myCard?: SantaCardData | null
  santaCard?: (SantaCardData & { from: string | null }) | null
  exclusions: { giver: number; receiver: number }[]
}

export const token = {
  get: () => localStorage.getItem('santa_token'),
  set: (t: string | null) => {
    if (t) localStorage.setItem('santa_token', t)
    else localStorage.removeItem('santa_token')
    // Поток событий переподключается под новым пользователем (или закрывается при выходе)
    window.dispatchEvent(new Event('santa-token'))
  },
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token.get() ? { Authorization: 'Bearer ' + token.get() } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('Нет связи с сайтом. Проверьте, что npm run dev запущен')
  }
  const data = await res.json().catch(() => null)
  if (data === null) {
    throw new Error(
      `Сервер API не отвечает (код ${res.status}). Посмотрите строки [api] в терминале: скорее всего сервер упал при запуске`,
    )
  }
  if (res.status === 401 && token.get()) {
    token.set(null)
    location.href = '/auth'
  }
  if (!res.ok) throw new Error(data.error || 'Что-то пошло не так')
  return data as T
}

export const fmtDate = (d: string | null) =>
  d
    ? new Date(d + 'T00:00:00').toLocaleDateString(locale(), { day: 'numeric', month: 'long' })
    : translate('дата не задана')
export const fmtMoney = (n: number | null, min?: number | null) =>
  n === null
    ? translate('без лимита')
    : (min == null ? translate('до ') : min.toLocaleString(locale()) + '–') + n.toLocaleString(locale()) + ' ₸'

// Какие способы входа включены на сервере (GET /api/health)
export type AuthOptions = { google: boolean; telegram: boolean; telegramBot?: string | null; telegramBotId?: number | null; emailCode: boolean }
