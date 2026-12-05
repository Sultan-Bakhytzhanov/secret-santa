// Уведомления в Telegram: копия колокольчика в личку бота тем, у кого привязан Telegram и включён tg_notify.
//
// Как не спамить:
// - уведомление ждёт TG_NOTIFY_DELAY_MS (по умолчанию 30 с). Всё, что пришло за это время, уходит одним сообщением;
// - перед отправкой берём только непрочитанные: прочитал на сайте, значит в Telegram не шлём;
// - если у пользователя открыт сайт (есть поток SSE), в Telegram не шлём: колокольчик он и так видит;
// - общая очередь не чаще ~20 сообщений в секунду (лимит Telegram 30), на 429 ждём retry_after.
// Бот заблокирован пользователем (403) или чат недоступен (400 chat not found): выключаем tg_notify,
// но telegram_id не трогаем, он нужен для входа через Telegram. Включить снова можно в профиле.
import { db } from './db.js'
import { callTelegram, esc as escapeHtml } from './telegram.js'
import { isOnline } from './events.js'

const DELAY = () => Number(process.env.TG_NOTIFY_DELAY_MS ?? 30_000)
const GAP_MS = 50
const pending = new Map() // uid -> { ids: number[], timer }
let opts = {} // для тестов: token, fetchImpl

export const setTelegramNotifyOptions = (o) => {
  opts = o || {}
}

// Ссылка на сайт для кнопки. Без публичного адреса кнопку не ставим: Telegram не примет localhost
export function siteBase() {
  const u =
    process.env.PUBLIC_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '')
  return /^https:\/\//.test(u) ? u.replace(/\/+$/, '') : ''
}

const enabled = () => !!(opts.token ?? process.env.TELEGRAM_BOT_TOKEN) && process.env.TG_NOTIFY !== '0'

// Вызывается из notify() после записи уведомления
export function queueTelegram(uid, notificationId) {
  if (!enabled()) return
  const u = db.prepare('select telegram_id, tg_notify from users where id = ?').get(uid)
  if (!u?.telegram_id || !u.tg_notify) return
  let p = pending.get(uid)
  if (!p) {
    p = { ids: [], timer: null }
    pending.set(uid, p)
    p.timer = setTimeout(() => void flush(uid), DELAY())
    p.timer.unref?.()
  }
  p.ids.push(Number(notificationId))
}

const ICONS = {
  draw_done: '🎁',
  redrawn: '🎁',
  draw_cancelled: '↩️',
  new_message: '💬',
  support: '🛟',
  exchange_soon: '⏰',
  revealed: '🎉',
  member_joined: '👋',
  removed: '🚪',
}

// Текст и кнопка. Тексты уведомлений и так анонимны: Санта в них не раскрывается
export function buildMessage(rows) {
  const base = siteBase()
  const line = (n) => `${ICONS[n.kind] || '🔔'} ${escapeHtml(n.body)}`
  let text
  let link
  if (rows.length === 1) {
    text = line(rows[0])
    link = rows[0].link || '/notifications'
  } else {
    const shown = rows.slice(-5)
    text =
      `<b>Gifto: ${rows.length} ${plural(rows.length)}</b>\n` +
      shown.map(line).join('\n') +
      (rows.length > shown.length ? `\n…и ещё ${rows.length - shown.length}` : '')
    // Всё про один экран: открываем его, иначе список уведомлений
    const links = new Set(rows.map((r) => r.link || ''))
    link = links.size === 1 && rows[0].link ? rows[0].link : '/notifications'
  }
  const extra = base ? { reply_markup: { inline_keyboard: [[{ text: 'Открыть в Gifto', url: base + link }]] } } : {}
  return { text, extra }
}
const plural = (n) => {
  const d = n % 10
  const dd = n % 100
  if (d === 1 && dd !== 11) return 'новое уведомление'
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return 'новых уведомления'
  return 'новых уведомлений'
}

export async function flush(uid) {
  const p = pending.get(uid)
  pending.delete(uid)
  if (!p) return 'none'
  clearTimeout(p.timer)
  const u = db.prepare('select telegram_id, tg_notify from users where id = ?').get(uid)
  if (!u?.telegram_id || !u.tg_notify) return 'off'
  if (isOnline(uid)) return 'online'
  const marks = p.ids.map(() => '?').join(',')
  const rows = db
    .prepare(
      `select id, body, kind, link from notifications where user_id = ? and seen = 0 and id in (${marks}) order by id`,
    )
    .all(uid, ...p.ids)
  if (!rows.length) return 'seen'
  const { text, extra } = buildMessage(rows)
  return send(uid, u.telegram_id, text, extra)
}

// Общая очередь отправки, по одному сообщению
let chain = Promise.resolve()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
function send(uid, chatId, text, extra) {
  const job = chain.then(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await callTelegram(
        'sendMessage',
        { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra },
        { quiet: true, ...opts },
      )
      if (r.ok) return 'sent'
      if (r.status === 429) {
        await wait((r.retryAfter || 1) * 1000)
        continue
      }
      if (r.status === 403 || (r.status === 400 && /chat not found|user is deactivated/i.test(r.description || ''))) {
        db.prepare('update users set tg_notify = 0 where id = ?').run(uid)
        console.log('[tg-notify] бот недоступен пользователю, уведомления в Telegram выключены')
        return 'blocked'
      }
      if (r.status) console.error('[tg-notify] sendMessage', r.status, r.description || '')
      return 'failed'
    }
    return 'failed'
  })
  chain = job.then(() => wait(GAP_MS))
  return job
}

// Для тестов и остановки процесса: отправить всё, что ждёт, сразу
export async function flushAll() {
  return Promise.all([...pending.keys()].map((uid) => flush(uid)))
}
export function dropPending() {
  for (const p of pending.values()) clearTimeout(p.timer)
  pending.clear()
}
