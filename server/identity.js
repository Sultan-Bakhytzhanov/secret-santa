// Проверка почты и телефона, вход через Google и Telegram.
//
// Почта: у домена должен быть почтовый сервер (MX), а если настроена отправка писем (server/mail.js),
// аккаунт создаётся только после кода из письма.
// Телефон: один номер — один аккаунт. Подтверждённый номер даёт вход через Telegram (scope phone).
// Google и Telegram: OpenID Connect, Authorization Code + PKCE через редирект, без скриптов на фронте.
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET              — Google Cloud → Credentials → OAuth client
//   TELEGRAM_LOGIN_CLIENT_ID, TELEGRAM_LOGIN_CLIENT_SECRET — @BotFather → бот → Login Widget
//   PUBLIC_URL (необязательно) — адрес сайта для redirect_uri, иначе берётся из запроса
import crypto from 'node:crypto'
import { promises as dns } from 'node:dns'
import { db } from './db.js'
import { newToken } from './lib.js'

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
  telegram: {
    env: ['TELEGRAM_LOGIN_CLIENT_ID', 'TELEGRAM_LOGIN_CLIENT_SECRET'],
    authUrl: 'https://oauth.telegram.org/auth',
    tokenUrl: 'https://oauth.telegram.org/token',
    jwksUrl: 'https://oauth.telegram.org/.well-known/jwks.json',
    issuers: ['https://oauth.telegram.org'],
    scope: 'openid profile phone',
    secretInBody: false,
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
const pending = new Map() // state -> { provider, verifier, nonce, linkUid, redirectUri, exp }
const linkTickets = new Map() // ticket -> { uid, exp }
const loginCodes = new Map() // code -> { uid, exp }
const sweep = (m) => {
  const now = Date.now()
  for (const [k, v] of m) if (v.exp < now) m.delete(k)
}

export function issueLinkTicket(uid) {
  sweep(linkTickets)
  const t = crypto.randomBytes(18).toString('hex')
  linkTickets.set(t, { uid, exp: Date.now() + 60_000 })
  return t
}

export function authorizeUrl(name, req, { ticket } = {}, env = process.env) {
  sweep(pending)
  const p = PROVIDERS[name]
  let linkUid = null
  if (ticket) {
    const t = linkTickets.get(ticket)
    linkTickets.delete(ticket)
    if (!t || t.exp < Date.now()) return null
    linkUid = t.uid
  }
  const state = crypto.randomBytes(18).toString('base64url')
  const verifier = crypto.randomBytes(32).toString('base64url')
  const nonce = crypto.randomBytes(16).toString('base64url')
  const redirectUri = `${siteUrl(req, env)}/api/auth/${name}/callback`
  pending.set(state, { provider: name, verifier, nonce, linkUid, redirectUri, exp: Date.now() + 600_000 })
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

// Обменять code на id_token и проверить его. Возвращает { claims, linkUid } или бросает ошибку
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
  return { claims, linkUid: st.linkUid }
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

// Telegram: по telegram_id; при привязке из профиля — к этому аккаунту; иначе новый аккаунт.
// Номер из Telegram подтверждён, если пользователь им поделился
export function userFromTelegram(c, linkUid = null) {
  const tid = String(c.id ?? c.sub)
  const phone = c.phone_number ? '+' + normalizePhone(c.phone_number) : ''
  const phoneOk = !!phone && c.phone_number_verified !== false
  const found = db.prepare('select id from users where telegram_id = ?').get(tid)
  if (linkUid) {
    if (found && found.id !== linkUid) return { error: 'Этот Telegram уже привязан к другому аккаунту' }
    if (phoneOk && phoneTaken(phone, linkUid)) return { error: 'Этот номер уже привязан к другому аккаунту' }
    db.prepare(
      `update users set telegram_id = ?, phone = case when ? then ? else phone end,
       phone_verified = case when ? then 1 else phone_verified end where id = ?`,
    ).run(tid, +phoneOk, phone, +phoneOk, linkUid)
    return { uid: linkUid, linked: true, phoneVerified: phoneOk }
  }
  if (found) {
    if (phoneOk && !phoneTaken(phone, found.id))
      db.prepare('update users set phone = ?, phone_verified = 1 where id = ?').run(phone, found.id)
    return { uid: found.id }
  }
  if (phoneOk && phoneTaken(phone))
    return { error: 'Этот номер уже есть в Gifto. Войдите по почте и привяжите Telegram в профиле' }
  const name = String(
    c.name || [c.given_name, c.family_name].filter(Boolean).join(' ') || c.preferred_username || 'Гость',
  ).slice(0, 100)
  return {
    uid: createUser({
      name,
      email: telegramEmail(tid),
      phone: phoneOk ? phone : '',
      phoneVerified: +phoneOk,
      telegram: tid,
    }),
    created: true,
  }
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
