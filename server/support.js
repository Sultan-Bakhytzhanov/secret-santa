// Чат поддержки: пользователь пишет команде Gifto в приложении, сообщение уходит в Telegram-группу
// (SUPPORT_CHAT_ID). Кто-то из команды отвечает в группе через Reply, бот получает ответ
// long polling'ом (getUpdates), сохраняет его, кладёт уведомление в колокольчик и шлёт событие
// support в /api/events. Long polling работает только в одном экземпляре сервера.
import { db } from './db.js'
import { publish } from './events.js'
import { notify } from './lib.js'
import { callTelegram, forwardSupport } from './telegram.js'
import { handlePrivateMessage } from './identity.js'

const chatId = () => String(process.env.SUPPORT_CHAT_ID || '')
const FRESH_MS = 60 * 60 * 1000 // страница и устройство в группе показываются, если пользователь молчал час

export const supportOut = (m) => ({
  id: m.id,
  body: m.body,
  fromSupport: !!m.from_staff,
  mine: !m.from_staff,
  author: m.from_staff ? 'Команда Gifto' : 'Вы',
  createdAt: m.created_at,
})

export const supportHistory = (uid) =>
  db.prepare('select * from support_messages where user_id = ? order by id').all(uid).map(supportOut)

// Открыл чат поддержки: уведомления об ответах поддержки считаем прочитанными
export function markSupportSeen(uid) {
  const r = db.prepare("update notifications set seen = 1 where user_id = ? and kind = 'support' and seen = 0").run(uid)
  return r.changes > 0
}

// Сообщение пользователя: сохранить, показать в других вкладках, переслать в группу
export function userWrites(user, body, { page = '', userAgent = '' } = {}, telegramOpts) {
  const last = db
    .prepare('select created_at from support_messages where user_id = ? and from_staff = 0 order by id desc limit 1')
    .get(user.id)
  const first = !last || Date.now() - Date.parse(last.created_at.replace(' ', 'T') + 'Z') > FRESH_MS
  const r = db.prepare('insert into support_messages (user_id, body) values (?,?)').run(user.id, body)
  const msg = db.prepare('select * from support_messages where id = ?').get(Number(r.lastInsertRowid))
  publish(user.id, { type: 'support', change: 'new' })
  // Ответ пользователю не ждёт Telegram
  const sent = forwardSupport(
    { uid: user.id, name: user.name, email: user.email, body, page, userAgent, first },
    telegramOpts,
  ).then((t) => {
    if (t.ok && t.messageId)
      db.prepare('insert or ignore into support_tg (chat_id, message_id, user_id) values (?,?,?)').run(
        chatId(),
        t.messageId,
        user.id,
      )
    return t
  })
  return { msg: supportOut(msg), sent }
}

// Кому адресован Reply в группе: по сохранённой связке, иначе по метке #u<id> в тексте
// или по старому формату «Обращение в поддержку #<id>» (до появления чата)
function addressee(chat, reply) {
  const row = db
    .prepare('select user_id from support_tg where chat_id = ? and message_id = ?')
    .get(chat, reply.message_id)
  if (row) return row.user_id
  const text = reply.text || reply.caption || ''
  const tag = text.match(/#u(\d+)\b/)
  if (tag) return Number(tag[1])
  const old = text.match(/Обращение в поддержку #(\d+)/)
  if (old) return db.prepare('select user_id from support_tickets where id = ?').get(Number(old[1]))?.user_id ?? null
  return null
}

const preview = (s) => (s.length > 120 ? s.slice(0, 120) + '…' : s)

// Обработать один апдейт Telegram. Возвращает то, что сделали (для тестов и логов)
export async function handleUpdate(update, telegramOpts) {
  const m = update?.message
  // Личка с ботом: подтверждение номера телефона (server/identity.js)
  if (m?.chat?.type === 'private') return handlePrivateMessage(m, telegramOpts)
  const chat = chatId()
  if (!m || !chat || String(m.chat?.id) !== chat) return 'skip'
  if (m.migrate_to_chat_id) {
    console.error(`[support] группа стала супергруппой: поменяйте SUPPORT_CHAT_ID на ${m.migrate_to_chat_id}`)
    return 'migrated'
  }
  if (!m.reply_to_message || m.from?.is_bot) return 'skip'
  const uid = addressee(chat, m.reply_to_message)
  const user = uid && db.prepare('select id from users where id = ?').get(uid)
  if (!user) return 'unknown'
  const body = (m.text || m.caption || '').trim()
  if (!body) {
    await callTelegram(
      'sendMessage',
      {
        chat_id: chat,
        text: 'Пока передаю пользователю только текст. Напишите ответ словами.',
        reply_parameters: { message_id: m.message_id, allow_sending_without_reply: true },
      },
      telegramOpts,
    )
    return 'no-text'
  }
  const staff = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ')
  db.transaction(() => {
    db.prepare('insert into support_messages (user_id, body, from_staff, staff_name) values (?,?,1,?)').run(
      uid,
      body.slice(0, 5000),
      staff.slice(0, 100),
    )
    // Ответ тоже связан с пользователем: можно продолжать цепочку Reply на любое сообщение
    db.prepare('insert or ignore into support_tg (chat_id, message_id, user_id) values (?,?,?)').run(
      chat,
      m.message_id,
      uid,
    )
  })()
  notify(uid, null, 'Поддержка ответила: ' + preview(body), 'support', '/support')
  publish(uid, { type: 'support', change: 'new' })
  // Отметка в группе, что ответ доставлен
  void callTelegram(
    'setMessageReaction',
    { chat_id: chat, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: '👍' }] },
    { ...telegramOpts, quiet: true },
  )
  return 'delivered'
}

// ---------- long polling ----------
const kvGet = (k) => db.prepare('select value from kv where key = ?').get(k)?.value
const kvSet = (k, v) =>
  db.prepare('insert into kv (key, value) values (?,?) on conflict(key) do update set value = excluded.value').run(k, v)
const wait = (ms) => new Promise((r) => setTimeout(r, ms).unref?.())

let running = false
let stopper = null // AbortController текущего getUpdates
export function startSupportBot() {
  // Бот слушает и группу поддержки, и личку (подтверждение номера), поэтому нужен только токен
  if (running || !process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_POLLING === '0') return false
  running = true
  stopper = new AbortController()
  void (async () => {
    // getUpdates не работает, пока у бота стоит webhook
    await callTelegram('deleteWebhook', {}, { quiet: true })
    let offset = Number(kvGet('tg_offset') || 0)
    let backoff = 2000
    console.log(
      chatId()
        ? '[support] бот слушает группу поддержки и личку'
        : '[support] бот слушает личку (SUPPORT_CHAT_ID не задан)',
    )
    while (running) {
      const r = await callTelegram(
        'getUpdates',
        { offset, timeout: 25, allowed_updates: ['message'] },
        { timeoutMs: 35000, quiet: true, signal: stopper.signal },
      )
      if (!running) break
      if (!r.ok) {
        // 409: ещё жив старый экземпляр при передеплое или бот запущен где-то ещё с тем же токеном
        if (r.status === 409) console.error('[support] getUpdates 409: этот бот уже опрашивается в другом месте')
        else if (r.status) console.error('[support] getUpdates', r.status, r.description || '')
        await wait(r.retryAfter ? r.retryAfter * 1000 : backoff)
        backoff = Math.min(backoff * 2, 60000)
        continue
      }
      backoff = 2000
      for (const u of r.result || []) {
        offset = u.update_id + 1
        try {
          const what = await handleUpdate(u)
          if (what === 'delivered') console.log('[support] ответ передан пользователю')
          if (what === 'verified') console.log('[bot] номер подтверждён')
        } catch (e) {
          console.error('[support] не смог обработать апдейт:', e?.message || e)
        }
        kvSet('tg_offset', String(offset))
      }
    }
  })()
  return true
}
export const stopSupportBot = () => {
  running = false
  stopper?.abort()
}
