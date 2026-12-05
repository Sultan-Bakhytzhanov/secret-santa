import assert from 'node:assert/strict'
import { sendTelegram, supportMessage, forwardSupport, almatyStamp } from '../server/telegram.js'

// Без токена или чата ничего не отправляется
assert.deepEqual(await sendTelegram('', 'x', { token: 't' }), { ok: false, skipped: true })
assert.deepEqual(await sendTelegram('1', 'x', { token: '' }), { ok: false, skipped: true })

// Сообщение: экранирование HTML, время по Алматы, длинный текст обрезается
const msg = supportMessage({
  uid: 7,
  name: 'Ди <b>',
  email: 'di@x.kz',
  body: 'Не работает <script> & всё',
  page: 'https://gifto.app/support',
  userAgent: 'Mozilla/5.0',
  at: new Date('2026-12-05T13:55:00Z'),
})
assert.match(msg, /#u7 · /)
assert.match(msg, /<b>Ди &lt;b&gt;<\/b> · di@x.kz/)
assert.match(msg, /Страница: https:\/\/gifto.app\/support/)
assert.match(msg, /Reply/)
assert.doesNotMatch(supportMessage({ uid: 7, name: 'a', email: 'b', body: 'c', first: false }), /Страница|Reply/)
assert.match(msg, /Не работает &lt;script&gt; &amp; всё/)
assert.match(msg, /05\.12\.2026 18:55 \(Алматы\)/)
assert.equal(almatyStamp(new Date('2026-12-31T20:30:00Z')), '01.01.2027 01:30')
assert(supportMessage({ uid: 1, name: 'a', email: 'b', body: 'x'.repeat(5000) }).length < 4096)

// Отправка: правильный адрес и тело, токен не попадает в результат
let sent
const ok = await sendTelegram('-100500', 'hi', {
  token: 'SECRET',
  fetchImpl: async (url, opts) => {
    sent = { url, body: JSON.parse(opts.body) }
    return { ok: true, json: async () => ({ ok: true, result: { message_id: 77 } }) }
  },
})
assert.deepEqual(ok, { ok: true, messageId: 77 })
assert.equal(sent.url, 'https://api.telegram.org/botSECRET/sendMessage')
assert.equal(sent.body.chat_id, '-100500')
assert.equal(sent.body.parse_mode, 'HTML')

// Ошибки Telegram и сети не бросают исключений
const errLog = console.error
console.error = () => {}
assert.deepEqual(
  await sendTelegram('1', 'x', {
    token: 't',
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      json: async () => ({ ok: false, description: 'bot was blocked' }),
    }),
  }),
  { ok: false },
)
assert.deepEqual(
  await sendTelegram('1', 'x', {
    token: 't',
    fetchImpl: async () => {
      throw new TypeError('fetch failed')
    },
  }),
  { ok: false },
)
console.error = errLog

// forwardSupport берёт чат из SUPPORT_CHAT_ID
process.env.SUPPORT_CHAT_ID = '42'
let chat
await forwardSupport(
  { uid: 1, name: 'a', email: 'b', body: 'c' },
  {
    token: 't',
    fetchImpl: async (u, o) => {
      chat = JSON.parse(o.body).chat_id
      return { ok: true, json: async () => ({ ok: true, result: { message_id: 1 } }) }
    },
  },
)
assert.equal(chat, '42')
console.log('PASS: telegram support message with #u tag, escaping, Almaty time, send, failures do not throw')
