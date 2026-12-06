// Проверка почты и телефона, вход через Google и Telegram.
//
// Почта: у домена должен быть почтовый сервер (MX), а если настроена отправка писем (server/mail.js),
// аккаунт создаётся только после кода из письма.
// Телефон: один номер — один аккаунт. Подтверждение номера — через бота: ссылка t.me/<бот>?start=<код>,
// человек жмёт «Поделиться номером», бот проверяет, что это его собственный контакт.
// Google: OpenID Connect, Authorization Code + PKCE через редирект.
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET — Google Cloud → Credentials → OAuth client
//   PUBLIC_URL (необязательно) — адрес сайта для redirect_uri, иначе берётся из запроса
// Telegram: классический Login Widget, подпись проверяется токеном бота TELEGRAM_BOT_TOKEN.
//   Домен сайта задаётся в @BotFather → бот → Bot Settings → Domain
import crypto from 'node:crypto'
import { promises as dns } from 'node:dns'
import { db } from './db.js'
import { newToken, notify } from './lib.js'
import { callTelegram } from './telegram.js'

// ---------- телефон ----------
// Казахстанские и прочие номера: только цифры, 8XXXXXXXXXX -> 7XXXXXXXXXX
export function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1)
  if (d.length === 10 && d.startsWith('7')) d = '7' + d
  return d
}
export const phoneValid = (raw) => {
  const d = normalizePhone(raw)
  return d.length >= 10 && d.length <= 15
}
// Номер уже занят другим аккаунтом? Пустой номер не занят никогда
export function phoneTaken(raw, exceptUid = 0) {
  const d = normalizePhone(raw)
  if (!d) return false
  return db
    .prepare("select id, phone from users where phone != '' and id != ?")
    .all(exceptUid)
    .some((u) => normalizePhone(u.phone) === d)
}

// ---------- почта ----------
export const mxCheckEnabled = (env = process.env) => env.EMAIL_MX_CHECK !== '0'
// true — у домена есть почтовый сервер. Если DNS недоступен, не блокируем регистрацию
export async function mailDomainOk(email, resolveMx = dns.resolveMx) {
  const domain = String(email).split('@').pop().toLowerCase()
  try {
    const mx = await resolveMx(domain)
    return mx.some((r) => r.exchange && r.exchange !== '.')
  } catch (e) {
    if (['ENOTFOUND', 'ENODATA', 'ENONAME', 'NXDOMAIN'].includes(e?.code)) return false
    console.error('[identity] DNS недоступен, почту не проверили:', e?.code || e?.message)
    return true
  }
}

const CODE_TTL = 15 * 60 * 1000
const RESEND_AFTER = 60 * 1000
const codeHash = (email, code) => crypto.createHash('sha256').update(`${email.toLowerCase()}:${code}`).digest('hex')

// Сохранить заявку на регистрацию и вернуть код (письмо отправляет вызывающий)
export function startEmailCode(email, payload, now = Date.now()) {
  const old = db.prepare('select sent_at from email_codes where email = ?').get(email)
  if (old && now - old.sent_at < RESEND_AFTER)
    return { error: 'Код уже отправлен. Повторить можно через минуту.', status: 429 }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
  db.prepare(
    `insert into email_codes (email, code_hash, payload, attempts, expires_at, sent_at) values (?,?,?,0,?,?)
     on conflict(email) do update set code_hash = excluded.code_hash, payload = excluded.payload, attempts = 0,
     expires_at = excluded.expires_at, sent_at = excluded.sent_at`,
  ).run(email, codeHash(email, code), JSON.stringify(payload), now + CODE_TTL, now)
  return { code }
}
// Проверить код: { payload } или { error, status }. Пять попыток, потом заново
export function checkEmailCode(email, code, now = Date.now()) {
  const row = db.prepare('select * from email_codes where email = ?').get(String(email || '').trim())
  if (!row || row.expires_at < now) return { error: 'Код устарел. Зарегистрируйтесь ещё раз.', status: 410 }
  if (row.attempts >= 5) return { error: 'Слишком много попыток. Запросите новый код.', status: 429 }
  if (codeHash(row.email, String(code || '').trim()) !== row.code_hash) {
    db.prepare('update email_codes set attempts = attempts + 1 where email = ?').run(row.email)
    return { error: 'Неверный код', status: 400, field: 'code' }
  }
  db.prepare('delete from email_codes where email = ?').run(row.email)
  return { payload: JSON.parse(row.payload) }
}

// ---------- JWT (id_token) ----------
const b64url = (s) => Buffer.from(s, 'base64url')
const jwksCache = new Map() // url -> { keys, at }
async function jwks(url, fetchImpl, force = false) {
  const c = jwksCache.get(url)
  if (c && !force && Date.now() - c.at < 3600_000) return c.keys
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error('jwks ' + r.status)
  const { keys } = await r.json()
  jwksCache.set(url, { keys, at: Date.now() })
  return keys
}
const ALGS = {
  RS256: { hash: 'sha256' },
  ES256: { hash: 'sha256', dsaEncoding: 'ieee-p1363' },
  ES384: { hash: 'sha384', dsaEncoding: 'ieee-p1363' },
  EdDSA: { hash: null },
}
// Проверить подпись и поля id_token. Бросает ошибку, если что-то не так
export async function verifyIdToken(token, { jwksUrl, issuers, audience, nonce, fetchImpl = fetch, now = Date.now() }) {
  const parts = String(token).split('.')
  if (parts.length !== 3) throw new Error('bad token')
  const header = JSON.parse(b64url(parts[0]))
  const claims = JSON.parse(b64url(parts[1]))
  const alg = ALGS[header.alg]
  if (!alg) throw new Error('alg ' + header.alg)
  let keys = await jwks(jwksUrl, fetchImpl)
  let jwk = keys.find((k) => k.kid === header.kid)
  if (!jwk) {
    keys = await jwks(jwksUrl, fetchImpl, true)
    jwk = keys.find((k) => k.kid === header.kid)
  }
  if (!jwk) throw new Error('unknown key')
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' })
  const data = Buffer.from(parts[0] + '.' + parts[1])
  const sig = b64url(parts[2])
  const ok = alg.dsaEncoding
    ? crypto.verify(alg.hash, data, { key, dsaEncoding: alg.dsaEncoding }, sig)
    : crypto.verify(alg.hash, data, key, sig)
  if (!ok) throw new Error('bad signature')
  if (!issuers.includes(claims.iss)) throw new Error('bad iss')
  const aud = [].concat(claims.aud).map(String)
  if (!aud.includes(String(audience))) throw new Error('bad aud')
  if (!(claims.exp * 1000 > now - 60_000)) throw new Error('expired')
  if (nonce && claims.nonce !== nonce) throw new Error('bad nonce')
  return claims
}

// ---------- провайдеры ----------
export const PROVIDERS = {
  google: {
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
    scope: 'openid email profile',
    secretInBody: true,
  },
}
export const providerOn = (name, env = process.env) => PROVIDERS[name].env.every((k) => env[k])
const creds = (name, env = process.env) => {
  const [id, secret] = PROVIDERS[name].env
  return { clientId: env[id], clientSecret: env[secret] }
}

// Адрес сайта для redirect_uri: PUBLIC_URL или из заголовков прокси (Railway ставит X-Forwarded-Proto)
export function siteUrl(req, env = process.env) {
  if (env.PUBLIC_URL) return env.PUBLIC_URL.replace(/\/+$/, '')
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0] || 'http'
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`
}

// Состояние входа живёт 10 минут в памяти одного процесса (как и SSE)
const pending = new Map() // state -> { provider, verifier, nonce, redirectUri, exp }
const loginCodes = new Map() // code -> { uid, exp }
const sweep = (m) => {
  const now = Date.now()
  for (const [k, v] of m) if (v.exp < now) m.delete(k)
}

export function authorizeUrl(name, req, env = process.env) {
  sweep(pending)
  const p = PROVIDERS[name]
  const state = crypto.randomBytes(18).toString('base64url')
  const verifier = crypto.randomBytes(32).toString('base64url')
  const nonce = crypto.randomBytes(16).toString('base64url')
  const redirectUri = `${siteUrl(req, env)}/api/auth/${name}/callback`
  pending.set(state, { provider: name, verifier, nonce, redirectUri, exp: Date.now() + 600_000 })
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: creds(name, env).clientId,
    redirect_uri: redirectUri,
    scope: p.scope,
    state,
    nonce,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  })
  if (name === 'google') q.set('prompt', 'select_account')
  return `${p.authUrl}?${q}`
}

// Обменять code на id_token и проверить его. Возвращает { claims } или бросает ошибку
export async function finishAuthorize(name, { code, state }, { env = process.env, fetchImpl = fetch } = {}) {
  const st = pending.get(state)
  pending.delete(state)
  if (!st || st.provider !== name || st.exp < Date.now()) throw new Error('state')
  const p = PROVIDERS[name]
  const { clientId, clientSecret } = creds(name, env)
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: String(code || ''),
    redirect_uri: st.redirectUri,
    code_verifier: st.verifier,
    client_id: clientId,
  })
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', accept: 'application/json' }
  if (p.secretInBody) form.set('client_secret', clientSecret)
  else headers.Authorization = 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
  const r = await fetchImpl(p.tokenUrl, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(10000) })
  const data = await r.json().catch(() => ({}))
  if (!r.ok || !data.id_token) throw new Error('token ' + r.status + ' ' + (data.error || ''))
  const claims = await verifyIdToken(data.id_token, {
    jwksUrl: p.jwksUrl,
    issuers: p.issuers,
    audience: clientId,
    nonce: st.nonce,
    fetchImpl,
  })
  return { claims }
}

// ---------- кто вошёл ----------
const telegramEmail = (id) => `tg${id}@telegram.gifto` // почты нет, а колонка обязательная и уникальная
export const isPlaceholderEmail = (email) => /@telegram\.gifto$/i.test(email || '')

function createUser({ name, email, phone = '', emailVerified = 0, phoneVerified = 0, google = null, telegram = null }) {
  const r = db
    .prepare(
      `insert into users (name, email, phone, pass_hash, email_verified, phone_verified, google_sub, telegram_id)
       values (?,?,?,?,?,?,?,?)`,
    )
    .run(name, email, phone, '', emailVerified, phoneVerified, google, telegram)
  return Number(r.lastInsertRowid)
}

// Google: по google_sub, иначе по подтверждённой почте (привязываем), иначе новый аккаунт
export function userFromGoogle(c) {
  const sub = String(c.sub)
  const found = db.prepare('select id from users where google_sub = ?').get(sub)
  if (found) return { uid: found.id }
  if (!c.email || c.email_verified === false || c.email_verified === 'false')
    return { error: 'Google не подтвердил почту этого аккаунта' }
  const byEmail = db.prepare('select id, google_sub from users where email = ?').get(c.email)
  if (byEmail) {
    db.prepare('update users set google_sub = ?, email_verified = 1 where id = ?').run(sub, byEmail.id)
    return { uid: byEmail.id }
  }
  const name = String(c.name || c.given_name || c.email.split('@')[0]).slice(0, 100)
  return { uid: createUser({ name, email: c.email, emailVerified: 1, google: sub }), created: true }
}

// ---------- Telegram Login Widget ----------
// Проверка данных виджета: HMAC-SHA256(строка полей по алфавиту, SHA256(токен бота)) == hash, не старше суток
export function verifyTelegramWidget(query, token = process.env.TELEGRAM_BOT_TOKEN, now = Date.now()) {
  if (!token || !query?.hash || !query?.id || !query?.auth_date) return null
  // По документации Telegram подписаны все присланные поля, кроме hash, в алфавитном порядке
  const check = Object.keys(query)
    .filter((k) => k !== 'hash' && typeof query[k] === 'string' && query[k] !== '')
    .sort()
    .map((k) => `${k}=${query[k]}`)
    .join('\n')
  const secret = crypto.createHash('sha256').update(token).digest()
  const expected = crypto.createHmac('sha256', secret).update(check).digest('hex')
  const got = String(query.hash)
  if (got.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected))) return null
  if (now / 1000 - Number(query.auth_date) > 86400) return null
  return {
    id: String(query.id),
    name: [query.first_name, query.last_name].filter(Boolean).join(' ') || query.username || 'Гость',
  }
}

// Вход через виджет: по telegram_id, иначе новый аккаунт (номер потом подтверждается через бота)
export function userFromTelegram(t) {
  const found = db.prepare('select id from users where telegram_id = ?').get(t.id)
  if (found) return { uid: found.id }
  return { uid: createUser({ name: t.name.slice(0, 100), email: telegramEmail(t.id), telegram: t.id }), created: true }
}

// Имя бота для виджета: берём у Telegram по токену один раз (getMe), отдельная переменная не нужна
let bot = null
export const botInfo = () => bot
export async function loadBotInfo(opts) {
  if (!process.env.TELEGRAM_BOT_TOKEN && !opts?.token) return null
  const r = await callTelegram('getMe', {}, { quiet: true, ...opts })
  if (r.ok) bot = { id: r.result.id, username: r.result.username }
  return bot
}

// ---------- подтверждение номера через бота ----------
// Профиль → POST /api/auth/telegram/link → ссылка t.me/<бот>?start=<код>. Бот получает «/start <код>»,
// просит поделиться контактом и сохраняет номер, только если контакт принадлежит самому отправителю
const phoneCodes = new Map() // code -> { uid, exp }
const awaitingContact = new Map() // telegram user id -> { uid, exp }
export function issuePhoneLink(uid, purpose = 'phone') {
  sweep(phoneCodes)
  const code = crypto.randomBytes(12).toString('base64url') // в /start можно до 64 символов [A-Za-z0-9_-]
  phoneCodes.set(code, { uid, exp: Date.now() + 15 * 60_000, purpose })
  return bot ? `https://t.me/${bot.username}?start=${code}` : null
}
// Подключить уведомления в Telegram: та же ссылка, бот просто привязывает этот Telegram к аккаунту
export const issueNotifyLink = (uid) => issuePhoneLink(uid, 'notify')

const say = (chatId, text, extra = {}, opts) => callTelegram('sendMessage', { chat_id: chatId, text, ...extra }, opts)
const CONTACT_KEYBOARD = {
  reply_markup: {
    keyboard: [[{ text: '📱 Поделиться номером', request_contact: true }]],
    resize_keyboard: true,
    one_time_keyboard: true,
  },
}
const NO_KEYBOARD = { reply_markup: { remove_keyboard: true } }

// Личное сообщение боту. Возвращает, что сделали (для тестов и логов)
export async function handlePrivateMessage(m, opts) {
  const from = m.from
  if (!from || from.is_bot) return 'skip'
  const tid = String(from.id)
  // /stop: выключить уведомления в Telegram (включить снова можно в профиле)
  if (/^\/stop(?:@\w+)?\b/.test(m.text || '')) {
    const off = db.prepare('update users set tg_notify = 0 where telegram_id = ?').run(tid).changes
    await say(
      m.chat.id,
      off
        ? 'Уведомления в Telegram выключены. Включить снова можно в профиле Gifto.'
        : 'Этот Telegram не привязан к аккаунту Gifto.',
      NO_KEYBOARD,
      opts,
    )
    return off ? 'stopped' : 'hello'
  }
  const start = (m.text || '').match(/^\/start(?:@\w+)?(?:\s+(\S+))?/)
  if (start) {
    const code = start[1]
    const link = code && phoneCodes.get(code)
    if (!link || link.exp < Date.now()) {
      await say(
        m.chat.id,
        'Здравствуйте! Это бот Gifto. Чтобы получать сюда уведомления или подтвердить номер, откройте профиль на сайте и нажмите нужную кнопку.',
        NO_KEYBOARD,
        opts,
      )
      return 'hello'
    }
    phoneCodes.delete(code)
    const other = db.prepare('select id from users where telegram_id = ? and id != ?').get(tid, link.uid)
    if (other) {
      await say(m.chat.id, 'Этот Telegram уже привязан к другому аккаунту Gifto.', NO_KEYBOARD, opts)
      return 'taken'
    }
    if (link.purpose === 'notify') {
      db.prepare('update users set telegram_id = ?, tg_notify = 1 where id = ?').run(tid, link.uid)
      await say(
        m.chat.id,
        'Готово! Уведомления Gifto будут приходить сюда. Выключить: /stop или переключатель в профиле.',
        NO_KEYBOARD,
        opts,
      )
      return 'notify-on'
    }
    sweep(awaitingContact)
    awaitingContact.set(tid, { uid: link.uid, exp: Date.now() + 15 * 60_000 })
    await say(
      m.chat.id,
      'Нажмите кнопку ниже, чтобы поделиться номером телефона. Мы сохраним его в профиле Gifto.',
      CONTACT_KEYBOARD,
      opts,
    )
    return 'asked'
  }
  if (m.contact) {
    const wait = awaitingContact.get(tid)
    if (!wait || wait.exp < Date.now()) {
      await say(m.chat.id, 'Сначала нажмите «Подтвердить номер через Telegram» в профиле на сайте.', NO_KEYBOARD, opts)
      return 'no-request'
    }
    // Контакт должен быть свой, а не пересланный чужой
    if (String(m.contact.user_id) !== tid) {
      await say(m.chat.id, 'Нужен ваш собственный номер: нажмите кнопку «Поделиться номером».', CONTACT_KEYBOARD, opts)
      return 'foreign'
    }
    const phone = '+' + normalizePhone(m.contact.phone_number)
    if (phoneTaken(phone, wait.uid)) {
      awaitingContact.delete(tid)
      await say(
        m.chat.id,
        'Этот номер уже привязан к другому аккаунту Gifto. Напишите в поддержку на сайте.',
        NO_KEYBOARD,
        opts,
      )
      return 'phone-taken'
    }
    awaitingContact.delete(tid)
    db.prepare('update users set phone = ?, phone_verified = 1, telegram_id = ? where id = ?').run(phone, tid, wait.uid)
    notify(wait.uid, null, 'Номер телефона подтверждён через Telegram', 'info', '/profile', { push: false })
    await say(m.chat.id, `Готово! Номер ${phone} подтверждён. Можно вернуться в Gifto.`, NO_KEYBOARD, opts)
    return 'verified'
  }
  return 'skip'
}

// Одноразовый код для фронта после редиректа: /auth#login=<code> -> POST /api/auth/exchange
export function issueLoginCode(uid) {
  sweep(loginCodes)
  const code = crypto.randomBytes(18).toString('base64url')
  loginCodes.set(code, { uid, exp: Date.now() + 120_000 })
  return code
}
export function redeemLoginCode(code) {
  const c = loginCodes.get(String(code || ''))
  loginCodes.delete(String(code || ''))
  if (!c || c.exp < Date.now()) return null
  const token = newToken()
  db.prepare('insert into sessions (token, user_id) values (?,?)').run(token, c.uid)
  return { token, uid: c.uid }
}
