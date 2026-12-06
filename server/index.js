import express from 'express'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import { db } from './db.js'
import {
  bad,
  isV4,
  parse,
  newToken,
  newCode,
  AVATARS,
  AVATARS_V4,
  publicUser,
  wishItemsOf,
  sizesOf,
  tokenOf,
  auth,
  groupRow,
  groupOut,
  groupAccess,
  organizer,
  memberIds,
  checkGroupFields,
  notify,
  drawPairs,
  drawProblemText,
  applyDraw,
  clearDraw,
  almatyNow,
  REACTIONS,
  reactionsFor,
  CARD_DESIGNS,
  cardFromGiver,
  cardForReceiver,
  notifyCard,
} from './lib.js'
import { registerSpecRoutes } from './spec.js'
import { startScheduler } from './scheduler.js'
import { askElf, validHistory } from './elf.js'
import { recipientWishlist, recipientContext, localRecipientIdeas } from './elf-recipient.js'
import { insertDemo } from './demo.js'
import {
  PROVIDERS,
  authorizeUrl,
  checkEmailCode,
  finishAuthorize,
  issuePhoneLink,
  issueNotifyLink,
  verifyTelegramWidget,
  botInfo,
  loadBotInfo,
  issueLoginCode,
  mailDomainOk,
  mxCheckEnabled,
  normalizePhone,
  phoneTaken,
  phoneValid,
  providerOn,
  redeemLoginCode,
  startEmailCode,
  userFromGoogle,
  userFromTelegram,
} from './identity.js'
import { codeMail, mailProvider, sendMail } from './mail.js'
import { flushAll } from './tg-notify.js'
import { userWrites, supportHistory, markSupportSeen, startSupportBot, stopSupportBot } from './support.js'
import {
  subscribe,
  chatChanged,
  groupChanged,
  notificationsChanged,
  issueTicket,
  redeemTicket,
  closeAllStreams,
} from './events.js'

const app = express()
app.use((req, res, next) =>
  express.json({
    limit: req.method === 'POST' && /^\/api\/groups\/\d+\/moments$/.test(req.path || '') ? '700kb' : '256kb',
  })(req, res, next),
)

// Старые адреса, у которых в спецификации другой ответ, проверяют заголовок X-Api-Version: 4
// и пропускают такой запрос дальше, к обработчику из spec.js. Без заголовка всё как раньше.
const legacyOnly = (req, res, next) => (isV4(req) ? next('route') : next())
// Тред group есть только в спецификации, старый фронт пользуется general
const legacyChatOnly = (req, res, next) => (isV4(req) || req.params.kind === 'group' ? next('route') : next())

// ---------- поток событий (SSE) ----------
app.post('/api/events/ticket', auth, (req, res) => res.json({ ticket: issueTicket(req.user.id) }))
app.get('/api/events', (req, res) => {
  const { ticket, token } = req.query || {}
  const uid =
    (typeof ticket === 'string' && redeemTicket(ticket)) ||
    (typeof token === 'string' && db.prepare('select user_id from sessions where token = ?').get(token)?.user_id) ||
    null
  if (!uid) return bad(res, 'Нужно войти', 401)
  subscribe(uid, req, res)
})

// Любое успешное изменение группы (жеребьёвка, статусы, участники, настройки) — событие group участникам.
// Чаты шлют свои события message сами
app.use((req, res, next) => {
  const m = req.method !== 'GET' && req.path.match(/^\/api\/groups\/(\d+)(\/[^/]+)?/)
  if (m && !['/chats', '/messages'].includes(m[2]))
    res.on('finish', () => {
      if (res.statusCode < 400) groupChanged(Number(m[1]))
    })
  next()
})

// Версия фронта: хеш собранного index.html (в нём имена файлов с хешами), меняется с каждым деплоем.
// Открытая вкладка сравнивает её со своей и показывает плашку «Вышла новая версия»
const appVersion = (() => {
  try {
    const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'index.html'))
    return crypto.createHash('sha256').update(html).digest('hex').slice(0, 12)
  } catch {
    return 'dev'
  }
})()
app.get('/api/health', (req, res) =>
  res.json({
    ok: true,
    version: appVersion,
    users: db.prepare('select count(*) as n from users').get().n,
    // Фронт показывает кнопки демо-входа, пока на сервере включён SEED_DEMO=1
    demo: process.env.SEED_DEMO === '1',
    // Какие способы входа включены: фронт показывает только их
    auth: {
      google: providerOn('google'),
      telegram: !!botInfo(),
      telegramBot: botInfo()?.username || null,
      telegramBotId: botInfo()?.id || null,
      emailCode: !!mailProvider(),
    },
  }),
)

// ---------- вход ----------
// Регистрация. Почта: проверяем, что у домена есть почтовый сервер. Если настроена отправка писем
// (RESEND_API_KEY или BREVO_API_KEY + MAIL_FROM), аккаунт создаётся только после кода из письма:
// ответ { pending: true, email }, затем POST /api/register/confirm { email, code }
function createAccount(res, { name, phone, email, address, passHash, emailVerified }) {
  const info = db
    .prepare('insert into users (name, phone, email, address, pass_hash, email_verified) values (?,?,?,?,?,?)')
    .run(name, phone, email, address, passHash, emailVerified ? 1 : 0)
  const token = newToken()
  db.prepare('insert into sessions (token, user_id) values (?,?)').run(token, info.lastInsertRowid)
  res.json({ token, user: publicUser(db.prepare('select * from users where id = ?').get(info.lastInsertRowid)) })
}
app.post('/api/register', (req, res) => {
  const { name, phone, email, address, password, confirmPassword } = req.body || {}
  if (typeof name !== 'string' || !name.trim()) return bad(res, 'Заполните имя', 400, { field: 'name' })
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
    return bad(res, 'Заполните почту', 400, { field: 'email' })
  if (typeof password !== 'string' || password.length < 6)
    return bad(res, 'Пароль должен быть от 6 символов', 400, { field: 'password' })
  // Новый фронт присылает повтор пароля. В спецификации v4 поля нет, там проверяем только если прислали
  if ((confirmPassword !== undefined || !isV4(req)) && confirmPassword !== password)
    return bad(res, 'Пароли не совпадают', 400, { field: 'confirmPassword' })
  if ((phone != null && typeof phone !== 'string') || (address != null && typeof address !== 'string'))
    return bad(res, 'Телефон и адрес должны быть строками')
  if (phone?.trim() && !phoneValid(phone)) return bad(res, 'Проверьте номер телефона', 400, { field: 'phone' })
  if (db.prepare('select 1 from users where email = ?').get(email.trim()))
    return bad(res, 'Такая почта уже зарегистрирована', 409, { field: 'email' })
  if (phoneTaken(phone)) return bad(res, 'Этот номер уже зарегистрирован', 409, { field: 'phone' })
  const account = {
    name: name.trim(),
    phone: (phone || '').trim(),
    email: email.trim(),
    address: (address || '').trim(),
    passHash: bcrypt.hashSync(password, 10),
  }
  const finish = async () => {
    if (mxCheckEnabled() && !(await mailDomainOk(account.email)))
      return bad(res, 'Такой почты не существует: у домена нет почтового сервера', 400, { field: 'email' })
    if (!mailProvider()) return createAccount(res, account)
    const started = startEmailCode(account.email, account)
    if (started.error) return bad(res, started.error, started.status, { field: 'email' })
    const sent = await sendMail({ to: account.email, ...codeMail(started.code) })
    if (!sent.ok) {
      db.prepare('delete from email_codes where email = ?').run(account.email)
      return bad(res, 'Не удалось отправить письмо с кодом. Попробуйте позже.', 502, { field: 'email' })
    }
    res.json({ pending: true, email: account.email })
  }
  // Без проверки почты и без писем всё синхронно (так работают тесты с подменённым express)
  if (!mxCheckEnabled() && !mailProvider()) return createAccount(res, account)
  finish().catch((e) => {
    console.error('[register]', e?.message || e)
    bad(res, 'Что-то пошло не так', 500)
  })
})
app.post('/api/register/confirm', (req, res) => {
  const r = checkEmailCode(req.body?.email, req.body?.code)
  if (r.error) return bad(res, r.error, r.status, { field: r.field || 'code' })
  const a = r.payload
  if (db.prepare('select 1 from users where email = ?').get(a.email))
    return bad(res, 'Такая почта уже зарегистрирована', 409, { field: 'email' })
  if (phoneTaken(a.phone)) return bad(res, 'Этот номер уже зарегистрирован', 409, { field: 'phone' })
  createAccount(res, { ...a, emailVerified: true })
})

// ---------- вход через Google и Telegram (server/identity.js) ----------
const authBack = (res, hash) => res.redirect(302, '/auth#' + new URLSearchParams(hash))
app.get('/api/auth/:provider/start', (req, res) => {
  const name = req.params.provider
  if (!PROVIDERS[name] || !providerOn(name)) return authBack(res, { authError: 'Этот способ входа не настроен' })
  res.redirect(302, authorizeUrl(name, req))
})
app.get('/api/auth/:provider/callback', async (req, res) => {
  const name = req.params.provider
  if (!PROVIDERS[name]) return authBack(res, { authError: 'Неизвестный способ входа' })
  if (req.query?.error) return authBack(res, { authError: 'Вход отменён' })
  let result
  try {
    result = await finishAuthorize(name, req.query || {})
  } catch (e) {
    console.error(`[auth] ${name}:`, e?.message || e)
    return authBack(res, { authError: 'Не получилось войти. Попробуйте ещё раз.' })
  }
  const who = userFromGoogle(result.claims)
  if (who.error) return authBack(res, { authError: who.error })
  authBack(res, { login: issueLoginCode(who.uid) })
})
app.post('/api/auth/exchange', (req, res) => {
  const r = redeemLoginCode(req.body?.code)
  if (!r) return bad(res, 'Ссылка для входа устарела, войдите ещё раз', 401)
  res.json({ token: r.token, user: publicUser(db.prepare('select * from users where id = ?').get(r.uid)) })
})
// Вход через Telegram Login Widget: Telegram возвращает сюда поля пользователя и подпись hash
app.get('/api/auth/telegram/widget', (req, res) => {
  const t = verifyTelegramWidget(req.query || {})
  if (!t) return authBack(res, { authError: 'Не получилось войти через Telegram. Попробуйте ещё раз.' })
  authBack(res, { login: issueLoginCode(userFromTelegram(t).uid) })
})
// Подтвердить номер: ссылка на бота с одноразовым кодом, дальше бот просит поделиться контактом
app.post('/api/auth/telegram/link', auth, (req, res) => {
  const url = issuePhoneLink(req.user.id)
  if (!url) return bad(res, 'Бот Telegram не настроен', 503)
  res.json({ url })
})

// Уведомления в Telegram для тех, кто вошёл по почте: ссылка на бота, бот привязывает этот Telegram
app.post('/api/telegram/notify-link', auth, (req, res) => {
  const url = issueNotifyLink(req.user.id)
  if (!url) return bad(res, 'Бот Telegram не настроен', 503)
  res.json({ url })
})

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {}
  const u = db.prepare('select * from users where email = ?').get(typeof email === 'string' ? email.trim() : '')
  // У аккаунтов из Google и Telegram пароля нет (pass_hash пустой): по паролю в них не войти
  if (!u || !u.pass_hash || !bcrypt.compareSync(typeof password === 'string' ? password : '', u.pass_hash))
    return bad(res, 'Неверная почта или пароль')
  const token = newToken()
  db.prepare('insert into sessions (token, user_id) values (?,?)').run(token, u.id)
  res.json({ token, user: publicUser(u) })
})

app.post('/api/logout', auth, (req, res) => {
  db.prepare('delete from sessions where token = ?').run(tokenOf(req))
  res.json({ ok: true })
})

// ---------- профиль ----------
app.get('/api/me', auth, (req, res) => res.json(publicUser(req.user)))

const validAvatar = (v) =>
  typeof v === 'string' &&
  (AVATARS.includes(v) ||
    AVATARS_V4.includes(v) ||
    // своя картинка из ночной доработки: JPEG в base64, проверяем начало файла
    (v.length <= 150000 &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v) &&
      Buffer.from(v.split(',')[1], 'base64')
        .subarray(0, 3)
        .equals(Buffer.from([255, 216, 255]))))
const validUrl = (u) => u === '' || /^https?:\/\/[^\s]+$/i.test(u)

// Категории вишлиста: коды (books, tech…) и свои категории текстом. Без пустых и повторов, до 40 штук по 40 символов
const tagList = (list) => [
  ...new Set(
    list
      .filter((x) => typeof x === 'string')
      .map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 40))
      .filter(Boolean),
  ),
].slice(0, 40)
app.patch('/api/me', auth, (req, res) => {
  const u = req.user
  const b = req.body || {}
  if (b.name !== undefined && (typeof b.name !== 'string' || !b.name.trim()))
    return bad(res, 'Имя не может быть пустым', 400, { field: 'name' })
  if (b.wishNote !== undefined && (typeof b.wishNote !== 'string' || b.wishNote.length > 5000))
    return bad(res, 'Комментарий: до 5000 символов', 400, { field: 'wishNote' })
  if (b.dontGift !== undefined && (typeof b.dontGift !== 'string' || b.dontGift.length > 500))
    return bad(res, '«Что не дарить»: до 500 символов', 400, { field: 'dontGift' })
  if (
    b.sizes !== undefined &&
    (typeof b.sizes !== 'object' ||
      b.sizes === null ||
      ['clothes', 'shoes', 'ring'].some((k) => typeof b.sizes[k] !== 'string' || b.sizes[k].length > 20))
  )
    return bad(res, 'Размеры: clothes, shoes, ring строками до 20 символов', 400, { field: 'sizes' })
  // Старый способ задать вишлист целиком (текущий фронт). Новый способ: /api/wishlist
  if (
    b.wishItems !== undefined &&
    (!Array.isArray(b.wishItems) ||
      b.wishItems.length > 20 ||
      b.wishItems.some(
        (x) =>
          typeof x?.title !== 'string' ||
          !x.title.trim() ||
          x.title.length > 200 ||
          typeof x.url !== 'string' ||
          x.url.length > 2000 ||
          !validUrl(x.url) ||
          (x.comment !== undefined && (typeof x.comment !== 'string' || x.comment.length > 2000)),
      ))
  )
    return bad(res, 'До 20 желаний, ссылки только http/https', 400, { field: 'wishItems' })
  if (b.avatar !== undefined && !validAvatar(b.avatar))
    return bad(res, 'Некорректная аватарка', 400, { field: 'avatar' })
  if (b.tgNotify !== undefined && typeof b.tgNotify !== 'boolean')
    return bad(res, 'tgNotify: true или false', 400, { field: 'tgNotify' })
  const phoneChanged = typeof b.phone === 'string' && normalizePhone(b.phone) !== normalizePhone(u.phone)
  if (phoneChanged && b.phone.trim() && !phoneValid(b.phone))
    return bad(res, 'Проверьте номер телефона', 400, { field: 'phone' })
  if (phoneChanged && phoneTaken(b.phone, u.id))
    return bad(res, 'Этот номер уже привязан к другому аккаунту', 409, { field: 'phone' })
  const next = {
    name: b.name?.trim() || u.name,
    phone: typeof b.phone === 'string' ? b.phone : u.phone,
    address: typeof b.address === 'string' ? b.address : u.address,
    show_address: b.showAddress === undefined ? u.show_address : b.showAddress ? 1 : 0,
    avatar: b.avatar === undefined ? u.avatar : b.avatar,
    likes: Array.isArray(b.likes) ? JSON.stringify(tagList(b.likes)) : u.likes,
    dislikes: Array.isArray(b.dislikes) ? JSON.stringify(tagList(b.dislikes)) : u.dislikes,
    wish_note: b.wishNote ?? u.wish_note,
    quiz_done: b.quizDone ? 1 : u.quiz_done,
    dont_gift: b.dontGift ?? u.dont_gift,
    sizes: b.sizes === undefined ? u.sizes : JSON.stringify(sizesOf({ sizes: JSON.stringify(b.sizes) })),
    // Новый номер не подтверждён, пока его не подтвердят через Telegram
    phone_verified: phoneChanged ? 0 : u.phone_verified,
    tg_notify: b.tgNotify === undefined ? u.tg_notify : b.tgNotify ? 1 : 0,
  }
  db.transaction(() => {
    db.prepare(
      `update users set name=@name, phone=@phone, address=@address, show_address=@show_address, avatar=@avatar,
       likes=@likes, dislikes=@dislikes, wish_note=@wish_note, quiz_done=@quiz_done, dont_gift=@dont_gift, sizes=@sizes,
       phone_verified=@phone_verified, tg_notify=@tg_notify where id=@id`,
    ).run({ ...next, id: u.id })
    if (b.wishItems !== undefined) {
      db.prepare('delete from wish_items where user_id = ?').run(u.id)
      const ins = db.prepare('insert into wish_items (user_id, title, comment, url) values (?,?,?,?)')
      for (const x of b.wishItems) ins.run(u.id, x.title.trim(), x.comment ?? '', x.url)
    }
  })()
  res.json(publicUser(db.prepare('select * from users where id = ?').get(u.id)))
})

// All destructive membership changes run inside one transaction.
function deleteRoom(g) {
  for (const uid of memberIds(g.id)) notify(uid, null, `Группа «${g.name}» удалена`, 'group_deleted', '/')
  groupChanged(g.id) // пока участники ещё в базе: их открытые экраны обновятся
  db.prepare('delete from groups where id=?').run(g.id)
  for (const prefix of ['autodraw-few', 'autodraw-fail', 'soon'])
    db.prepare('delete from scheduler_log where key like ?').run(`${prefix}:${g.id}:%`)
}
// Выйти из группы можно только до жеребьёвки. После неё участника убирает организатор через перезапуск
function leaveRoom(g, uid) {
  const remaining = memberIds(g.id).filter((id) => id !== uid)
  if (!remaining.length) {
    deleteRoom(g)
    return
  }
  if (g.organizer_id === uid) {
    db.prepare('update groups set organizer_id=? where id=?').run(remaining[0], g.id)
    notify(remaining[0], g.id, `Вы теперь организатор группы «${g.name}»`, 'organizer_changed')
  }
  db.prepare('delete from memberships where group_id=? and user_id=?').run(g.id, uid)
  db.prepare('delete from exclusions where group_id=? and (giver_id=? or receiver_id=?)').run(g.id, uid, uid)
  db.prepare('delete from exclusion_sets where group_id=? and user_id=?').run(g.id, uid)
  db.prepare('delete from chat_reads where group_id=? and user_id=?').run(g.id, uid)
  db.prepare('delete from notifications where group_id=? and user_id=?').run(g.id, uid)
  db.prepare('delete from corporate_invites where group_id=? and email=(select email from users where id=?)').run(
    g.id,
    uid,
  )
  notify(
    g.organizer_id === uid ? remaining[0] : g.organizer_id,
    g.id,
    `Участник покинул группу «${g.name}»`,
    'member_left',
  )
}
app.delete('/api/me', auth, (req, res) => {
  // После жеребьёвки удалить аккаунт нельзя: это сломало бы пары у остальных (решение Di)
  const drawn = db
    .prepare(
      `select g.name from groups g join assignments a on a.group_id = g.id
       where a.giver_id = ? or a.receiver_id = ? limit 1`,
    )
    .get(req.user.id, req.user.id)
  if (drawn) return bad(res, `Нельзя удалить аккаунт: в группе «${drawn.name}» уже прошла жеребьёвка`, 409)
  db.transaction(() => {
    const uid = req.user.id
    // До жеребьёвки выходим из групп как обычно: роль организатора переходит другому, пустая группа удаляется
    const rooms = db
      .prepare('select g.* from groups g join memberships m on m.group_id=g.id where m.user_id=?')
      .all(uid)
    for (const g of rooms) if (g.status === 'open') leaveRoom(g, uid)
    db.prepare('delete from corporate_invites where email=?').run(req.user.email)
    db.prepare('delete from users where id=?').run(uid)
  })()
  res.json({ ok: true })
})

// ---------- группы ----------
app.get('/api/groups', auth, (req, res) => {
  const rows = db
    .prepare(
      `select g.*, (select count(*) from memberships m2 where m2.group_id = g.id) as members, u.name as organizer_name
       from groups g join memberships m on m.group_id = g.id and m.user_id = ?
       join users u on u.id = g.organizer_id order by m.joined_at desc`,
    )
    .all(req.user.id)
  const recipientOf = db.prepare(
    'select u.name, u.avatar from assignments a join users u on u.id = a.receiver_id where a.group_id = ? and a.giver_id = ?',
  )
  res.json(
    rows.map((g) => {
      const r = recipientOf.get(g.id, req.user.id)
      return {
        ...groupOut(g, req.user.id, isV4(req)),
        recipientName: r?.name ?? null, // старое поле текущего фронта
        myRecipient: r ? { name: r.name, avatar: r.avatar } : null,
      }
    }),
  )
})

app.post('/api/groups', auth, (req, res) => {
  const check = checkGroupFields(req.body || {})
  if (check.error) return bad(res, check.error, 400, { field: check.field })
  const v = check.values
  const corporate = req.body?.corporate === true
  // Обычная группа до 50 человек, больше только в Gifto Business (51–200)
  const capacity = corporate ? req.body.capacity : 50
  if (corporate && (!Number.isInteger(capacity) || capacity < 51 || capacity > 200))
    return bad(res, 'Лимит от 51 до 200 участников')
  if (corporate && !businessActive(req.user.id)) return bad(res, 'Требуется Gifto Business', 403)
  let code
  do code = newCode()
  while (db.prepare('select 1 from groups where code = ?').get(code))
  const id = db.transaction(() => {
    const info = db
      .prepare(
        `insert into groups (name, budget, budget_min, draw_date, exchange_date, rules, cover, code, organizer_id)
         values (?,?,?,?,?,?,?,?,?)`,
      )
      .run(v.name, v.budget, v.budget_min, v.draw_date, v.exchange_date, v.rules, v.cover, code, req.user.id)
    db.prepare('update groups set corporate=?, capacity=? where id=?').run(+corporate, capacity, info.lastInsertRowid)
    db.prepare('insert into memberships (group_id, user_id) values (?,?)').run(info.lastInsertRowid, req.user.id)
    return info.lastInsertRowid
  })()
  res.status(201).json(groupOut(groupRow(id, req.user.id), req.user.id, isV4(req)))
})

app.get('/api/groups/code/:code', auth, (req, res) => {
  const g = db
    .prepare(
      `select g.*, u.name as organizer_name, (select count(*) from memberships m where m.group_id = g.id) as members
       from groups g join users u on u.id = g.organizer_id where g.code = ?`,
    )
    .get(req.params.code.trim().toUpperCase())
  if (!g) return bad(res, 'Группа с таким кодом не найдена', 404)
  const already = !!db.prepare('select 1 from memberships where group_id = ? and user_id = ?').get(g.id, req.user.id)
  res.json({ ...groupOut(g, req.user.id, isV4(req)), already })
})

app.post('/api/groups/join', auth, (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : ''
  const g = db.prepare('select * from groups where code = ?').get(code)
  if (!g) return bad(res, 'Группа с таким кодом не найдена', 404)
  if (db.prepare('select 1 from memberships where group_id = ? and user_id = ?').get(g.id, req.user.id))
    return res.json({ id: g.id })
  if (db.prepare('select 1 from removed_members where group_id = ? and user_id = ?').get(g.id, req.user.id))
    return bad(res, 'Организатор исключил вас из этой группы', 403)
  if (g.status !== 'open') return bad(res, 'В этой группе жеребьёвка уже прошла', 409)
  if (db.prepare('select count(*) n from memberships where group_id=?').get(g.id).n >= g.capacity)
    return bad(res, 'Группа заполнена', 409)
  if (g.corporate) {
    const pending = rosterRows(g.id).filter(
      (r) => !r.joined && r.email.toLowerCase() !== req.user.email.toLowerCase(),
    ).length
    if (db.prepare('select count(*) n from memberships where group_id=?').get(g.id).n + pending >= g.capacity)
      return bad(res, 'Группа заполнена', 409)
  }
  db.prepare('insert into memberships (group_id, user_id) values (?,?)').run(g.id, req.user.id)
  notify(g.organizer_id, g.id, `${req.user.name} вступил(а) в «${g.name}»`, 'member_joined')
  groupChanged(g.id)
  res.json({ id: g.id })
})

app.delete('/api/groups/:id', auth, groupAccess, organizer, (req, res) => {
  db.transaction(() => deleteRoom(req.group))()
  res.json({ ok: true })
})
app.post('/api/groups/:id/leave', auth, groupAccess, (req, res) => {
  if (req.group.status !== 'open')
    return bad(res, 'После жеребьёвки выйти нельзя. Попросите организатора перезапустить жеребьёвку без вас', 409)
  db.transaction(() => leaveRoom(req.group, req.user.id))()
  groupChanged(req.group.id, [req.user.id])
  res.json({ ok: true })
})
function corporateRoster(req, res, next) {
  if (!req.group.corporate) return bad(res, 'Требуется Gifto Business', 403)
  next()
}
const rosterRows = (gid) =>
  db
    .prepare(
      `select i.id,i.name,i.email,
  exists(select 1 from memberships m join users u on u.id=m.user_id where m.group_id=i.group_id and u.email=i.email) as joined
  from corporate_invites i where i.group_id=? order by i.id`,
    )
    .all(gid)
    .map((r) => ({ ...r, joined: !!r.joined }))
app.get('/api/groups/:id/import', auth, groupAccess, organizer, corporateRoster, (req, res) =>
  res.json(rosterRows(req.group.id)),
)
app.post('/api/groups/:id/import', auth, groupAccess, organizer, corporateRoster, (req, res) => {
  const g = req.group,
    rows = req.body?.rows
  if (g.status !== 'open') return bad(res, 'Импорт доступен до жеребьёвки', 409)
  if (!Array.isArray(rows) || !rows.length || rows.length > 200)
    return bad(res, 'Список должен содержать от 1 до 200 строк')
  const entries = new Map()
  for (const row of rows) {
    if (
      typeof row?.name !== 'string' ||
      !row.name.trim() ||
      row.name.trim().length > 100 ||
      typeof row.email !== 'string' ||
      row.email.length > 254 ||
      !/^\S+@[^\s@]+\.[^\s@]+$/.test(row.email.trim()) ||
      row.email.trim().split('@').length !== 2
    )
      return bad(res, 'Проверьте имена и адреса электронной почты в списке')
    entries.set(row.email.trim().toLowerCase(), row.name.trim())
  }
  const occupied = new Set([
    ...rosterRows(g.id).map((r) => r.email.toLowerCase()),
    ...db
      .prepare('select u.email from memberships m join users u on u.id=m.user_id where m.group_id=?')
      .all(g.id)
      .map((r) => r.email.toLowerCase()),
    ...entries.keys(),
  ])
  if (occupied.size > g.capacity) return bad(res, 'Список превышает лимит комнаты', 409)
  db.transaction(() => {
    const ins = db.prepare(
      'insert into corporate_invites(group_id,name,email) values(?,?,?) on conflict(group_id,email) do update set name=excluded.name',
    )
    for (const [email, name] of entries) ins.run(g.id, name, email)
  })()
  res.json(rosterRows(g.id))
})
app.delete('/api/groups/:id/import/:iid', auth, groupAccess, organizer, corporateRoster, (req, res) => {
  if (req.group.status !== 'open') return bad(res, 'Импорт доступен до жеребьёвки', 409)
  if (
    !db.prepare('delete from corporate_invites where group_id=? and id=?').run(req.group.id, Number(req.params.iid))
      .changes
  )
    return bad(res, 'Приглашение не найдено', 404)
  res.json(rosterRows(req.group.id))
})

// Старый ответ группы: progress числом, purchased, exclusions парами. Новый в spec.js
app.get('/api/groups/:id', auth, legacyOnly, groupAccess, (req, res) => {
  const g = req.group
  const members = db
    .prepare(
      `select u.id, u.name, u.avatar, u.quiz_done from memberships m join users u on u.id = m.user_id
       where m.group_id = ? order by m.joined_at`,
    )
    .all(g.id)
    .map((m) => ({ id: m.id, name: m.name, avatar: m.avatar, quizDone: !!m.quiz_done }))
  let recipient = null
  if (g.status === 'drawn') {
    // Получателя видит только даритель: запрос идёт строго по giver_id = текущий пользователь
    const r = db
      .prepare(
        `select u.* from assignments a join users u on u.id = a.receiver_id
         where a.group_id = ? and a.giver_id = ?`,
      )
      .get(g.id, req.user.id)
    if (r)
      recipient = {
        name: r.name,
        avatar: r.avatar,
        phone: r.phone,
        address: r.show_address ? r.address : null,
        likes: parse(r.likes, []),
        dislikes: parse(r.dislikes, []),
        wishNote: r.wish_note,
        wishItems: wishItemsOf(r.id),
      }
  }
  const progress = db.prepare('select sum(purchased) as n from memberships where group_id = ?').get(g.id).n || 0
  const own = db
    .prepare(
      'select purchased, received, reveal_consent, group_reveal_consent from memberships where group_id = ? and user_id = ?',
    )
    .get(g.id, req.user.id)
  const receivedCount = db.prepare('select sum(received) as n from memberships where group_id = ?').get(g.id).n || 0
  const exchangeOpen = exchangeStarted(g)
  // Дарителя видно, только если получатель отметил подарок и даритель сам согласился раскрыться
  const santa =
    exchangeOpen && own.received
      ? db
          .prepare(
            `select u.name, u.avatar from assignments a
             join memberships m on m.group_id = a.group_id and m.user_id = a.giver_id
             join users u on u.id = a.giver_id
             where a.group_id = ? and a.receiver_id = ? and m.reveal_consent = 1`,
          )
          .get(g.id, req.user.id)
      : null
  res.json({
    ...groupOut(g, req.user.id),
    membersList: members,
    recipient,
    progress,
    purchased: !!own.purchased,
    received: !!own.received,
    receivedCount,
    revealConsent: !!own.reveal_consent,
    groupRevealConsent: !!own.group_reveal_consent,
    groupRevealReady:
      exchangeOpen && !db.prepare('select 1 from memberships where group_id=? and group_reveal_consent=0').get(g.id),
    groupRevealed: !!g.revealed_at,
    exchangeOpen,
    santa: santa || null,
    // Открытка: даритель видит свою, получатель видит открытку от Санты с дня вручения.
    // Имя автора только там же, где раскрыт Санта (santa выше) или раскрыта вся группа
    myCard: recipient ? cardFromGiver(g.id, req.user.id) || null : null,
    santaCard: (() => {
      if (!exchangeOpen) return null
      const c = cardForReceiver(g.id, req.user.id)
      if (!c) return null
      const from = santa
        ? santa.name
        : g.revealed_at
          ? db.prepare('select name from users where id = ?').get(c.giver_id)?.name || null
          : null
      return { body: c.body, design: c.design, from }
    })(),
    exclusions:
      g.organizer_id === req.user.id
        ? db.prepare('select giver_id as giver, receiver_id as receiver from exclusions where group_id = ?').all(g.id)
        : [],
  })
})

// Открытка получателю от Тайного Санты. Пишет только даритель после жеребьёвки; до 600 символов
app.put('/api/groups/:id/card', auth, groupAccess, (req, res) => {
  const g = req.group
  if (g.status !== 'drawn') return bad(res, 'Открытку можно написать после жеребьёвки', 409)
  const a = db.prepare('select receiver_id from assignments where group_id = ? and giver_id = ?').get(g.id, req.user.id)
  if (!a) return bad(res, 'Получатель не найден', 404)
  const body = typeof req.body?.body === 'string' ? req.body.body.replace(/\r\n/g, '\n').trim() : ''
  if (!body) return bad(res, 'Напишите пожелание', 400, { field: 'body' })
  if (body.length > 600) return bad(res, 'Открытка до 600 символов', 400, { field: 'body' })
  const design = CARD_DESIGNS.includes(req.body?.design) ? req.body.design : 'snow'
  db.prepare(
    `insert into santa_cards (group_id, giver_id, receiver_id, body, design) values (?,?,?,?,?)
     on conflict(group_id, giver_id) do update set receiver_id = excluded.receiver_id, body = excluded.body,
       design = excluded.design, updated_at = datetime('now')`,
  ).run(g.id, req.user.id, a.receiver_id, body, design)
  // Написана уже в день вручения: получатель узнаёт сразу
  if (exchangeStarted(g)) notifyCard(g, a.receiver_id)
  res.json({ body, design })
})
app.delete('/api/groups/:id/card', auth, groupAccess, (req, res) => {
  db.prepare('delete from santa_cards where group_id = ? and giver_id = ?').run(req.group.id, req.user.id)
  res.json({ ok: true })
})

// Один обработчик для старого и нового фронта: старый смотрит только на текст ошибки
app.post('/api/groups/:id/draw', auth, groupAccess, (req, res) => {
  const g = req.group
  if (g.organizer_id !== req.user.id) return bad(res, 'Жеребьёвку проводит только организатор', 403)
  if (g.status !== 'open') return bad(res, 'Жеребьёвка уже прошла', 409)
  const ids = memberIds(g.id)
  if (ids.length < 3) return bad(res, 'Нужно минимум 3 участника')
  const result = drawPairs(g.id, ids)
  if (result.problem) return bad(res, drawProblemText(result.problem), 422, { details: result.problem })
  db.transaction(() => applyDraw(g.id, result.pairs))()
  res.json({ ok: true })
})

// Отмена жеребьёвки (старый фронт). В спецификации вместо неё POST /redraw
app.post('/api/groups/:id/reset', auth, groupAccess, organizer, (req, res) => {
  const g = req.group
  if (g.status !== 'drawn' || g.revealed_at) return bad(res, 'Жеребьёвка ещё не проведена', 409)
  db.transaction(() => {
    clearDraw(g.id)
    db.prepare("update groups set status = 'open' where id = ?").run(g.id)
    for (const uid of memberIds(g.id))
      notify(
        uid,
        g.id,
        `Организатор отменил жеребьёвку в «${g.name}». Старый получатель больше не действителен`,
        'draw_cancelled',
      )
  })()
  res.json({ ok: true })
})

app.delete('/api/groups/:id/members/:uid', auth, groupAccess, organizer, (req, res) => {
  const g = req.group
  const u = Number(req.params.uid)
  if (u === req.user.id) return bad(res, 'Нельзя исключить себя')
  if (g.status !== 'open') return bad(res, 'После жеребьёвки участника убирают через перезапуск жеребьёвки', 409)
  if (!db.prepare('select 1 from memberships where group_id = ? and user_id = ?').get(g.id, u))
    return bad(res, 'Участник не найден', 404)
  db.transaction(() => removeMember(g, u))()
  res.json({ ok: true })
})
function removeMember(g, u) {
  db.prepare('delete from memberships where group_id = ? and user_id = ?').run(g.id, u)
  db.prepare('delete from exclusions where group_id = ? and (giver_id = ? or receiver_id = ?)').run(g.id, u, u)
  db.prepare('delete from exclusion_sets where group_id = ? and user_id = ?').run(g.id, u)
  db.prepare('delete from corporate_invites where group_id=? and email=(select email from users where id=?)').run(
    g.id,
    u,
  )
  db.prepare('delete from chat_reads where group_id=? and user_id=?').run(g.id, u)
  db.prepare('insert or ignore into removed_members values (?,?)').run(g.id, u)
  notify(u, null, `Организатор исключил вас из группы «${g.name}»`, 'removed', '/')
  groupChanged(g.id, [u])
}

// Старый способ отметить «куплен». В спецификации POST /status
// День вручения по календарю Алматы (UTC+5)
const exchangeStarted = (g) => g.status === 'drawn' && !!g.exchange_date && g.exchange_date <= almatyNow().date

// Получил подарок / согласен раскрыться получателю. Меняется одно поле за запрос
app.patch('/api/groups/:id/exchange', auth, groupAccess, (req, res) => {
  const g = req.group
  const b = req.body || {}
  if (!exchangeStarted(g)) return bad(res, 'День вручения ещё не наступил', 409)
  const keys = Object.keys(b)
  if (
    keys.length !== 1 ||
    !['received', 'revealConsent', 'groupRevealConsent'].includes(keys[0]) ||
    typeof b[keys[0]] !== 'boolean'
  )
    return bad(res, 'Некорректный статус')
  if (keys[0] === 'groupRevealConsent' && g.revealed_at) return bad(res, 'Групповое раскрытие уже состоялось', 409)
  const col =
    keys[0] === 'received' ? 'received' : keys[0] === 'groupRevealConsent' ? 'group_reveal_consent' : 'reveal_consent'
  db.prepare(`update memberships set ${col} = ? where group_id = ? and user_id = ?`).run(+b[keys[0]], g.id, req.user.id)
  res.json({ ok: true })
})

app.patch('/api/groups/:id/progress', auth, groupAccess, (req, res) => {
  if (req.group.status !== 'drawn') return bad(res, 'Жеребьёвки ещё не было', 409)
  if (typeof req.body?.purchased !== 'boolean') return bad(res, 'Некорректный статус')
  db.prepare('update memberships set purchased = ? where group_id = ? and user_id = ?').run(
    +req.body.purchased,
    req.group.id,
    req.user.id,
  )
  res.json({ ok: true })
})

// ---------- старые чаты: general, recipient, santa. Новые в spec.js (thread group и заголовок v4) ----------
function legacyChat(req, res, next) {
  const k = req.params.kind
  if (k === 'general' || k === 'group') {
    req.giver = null
    return next()
  }
  if (!['recipient', 'santa'].includes(k) || req.group.status !== 'drawn') return bad(res, 'Чат недоступен', 404)
  const a = db
    .prepare(
      `select giver_id, receiver_id from assignments where group_id = ? and ${k === 'recipient' ? 'giver_id' : 'receiver_id'} = ?`,
    )
    .get(req.group.id, req.user.id)
  if (!a) return bad(res, 'Чат недоступен', 404)
  req.giver = a.giver_id
  req.other = k === 'recipient' ? a.receiver_id : a.giver_id
  next()
}
app.get('/api/groups/:id/chats/:kind', auth, legacyChatOnly, groupAccess, legacyChat, (req, res) => {
  const iAmGiver = req.giver === req.user.id
  const rows = db
    .prepare(
      `select m.id, m.sender_id, m.direction, m.body, m.kind, m.created_at, u.name from messages m
       left join users u on u.id = m.sender_id
       where m.group_id = ? and m.giver_id is ? order by m.id desc limit 200`,
    )
    .all(req.group.id, req.giver)
    .reverse()
  const reactions = reactionsFor(
    rows.map((m) => m.id),
    req.user.id,
  )
  res.json(
    rows.map((m) => {
      const mine = req.giver === null ? m.sender_id === req.user.id : (m.direction === 'to_receiver') === iAmGiver
      return {
        id: m.id,
        body: m.body,
        createdAt: m.created_at,
        reactions: reactions[m.id] || [],
        mine,
        name:
          req.giver === null
            ? (m.name ?? 'Удалённый участник')
            : mine
              ? 'Вы'
              : req.params.kind === 'santa'
                ? 'Тайный Санта'
                : 'Получатель',
      }
    }),
  )
})
app.post('/api/groups/:id/chats/:kind', auth, legacyChatOnly, groupAccess, legacyChat, (req, res) => {
  const b = req.body?.body
  if (typeof b !== 'string' || !b.trim() || b.length > 4000) return bad(res, 'Сообщение: от 1 до 4000 символов')
  db.transaction(() => {
    if (req.giver === null)
      db.prepare('insert into messages (group_id, giver_id, sender_id, body) values (?,?,?,?)').run(
        req.group.id,
        null,
        req.user.id,
        b.trim(),
      )
    else
      db.prepare('insert into messages (group_id, giver_id, direction, body) values (?,?,?,?)').run(
        req.group.id,
        req.giver,
        req.giver === req.user.id ? 'to_receiver' : 'to_santa',
        b.trim(),
      )
    if (req.other) {
      const prev = db
        .prepare("select 1 from notifications where user_id = ? and group_id = ? and seen = 0 and kind = 'new_message'")
        .get(req.other, req.group.id)
      if (!prev) notify(req.other, req.group.id, 'Новое личное сообщение', 'new_message')
    }
  })()
  chatChanged(req.group.id, req.giver, 'new')
  res.json({ ok: true })
})
// Поставить или снять реакцию (повторное нажатие снимает). Сообщение должно быть из этого же чата
app.post('/api/groups/:id/chats/:kind/:mid/reactions', auth, groupAccess, legacyChat, (req, res) => {
  const emoji = req.body?.emoji
  if (!REACTIONS.includes(emoji)) return bad(res, 'Такой реакции нет', 400, { field: 'emoji' })
  const mid = Number(req.params.mid)
  const msg = db
    .prepare('select id from messages where id = ? and group_id = ? and giver_id is ?')
    .get(mid, req.group.id, req.giver)
  if (!msg) return bad(res, 'Сообщение не найдено', 404)
  const key = [mid, req.user.id, emoji]
  const had = db
    .prepare('delete from message_reactions where message_id = ? and user_id = ? and emoji = ?')
    .run(...key).changes
  if (!had) db.prepare('insert into message_reactions (message_id, user_id, emoji) values (?,?,?)').run(...key)
  chatChanged(req.group.id, req.giver, 'reaction')
  res.json({ reactions: reactionsFor([mid], req.user.id)[mid] || [] })
})

// Удалить своё сообщение. В чате пары отправитель не хранится, своё = своё направление
app.delete('/api/groups/:id/chats/:kind/:mid', auth, groupAccess, legacyChat, (req, res) => {
  const mid = Number(req.params.mid)
  const r =
    req.giver === null
      ? db
          .prepare('delete from messages where id = ? and group_id = ? and giver_id is null and sender_id = ?')
          .run(mid, req.group.id, req.user.id)
      : db
          .prepare('delete from messages where id = ? and group_id = ? and giver_id = ? and direction = ?')
          .run(mid, req.group.id, req.giver, req.giver === req.user.id ? 'to_receiver' : 'to_santa')
  if (!r.changes) return bad(res, 'Сообщение не найдено', 404)
  chatChanged(req.group.id, req.giver, 'deleted')
  res.json({ ok: true })
})
app.delete('/api/groups/:id/messages/:mid', auth, groupAccess, organizer, (req, res) => {
  const r = db
    .prepare('delete from messages where id = ? and group_id = ? and giver_id is null')
    .run(Number(req.params.mid), req.group.id)
  if (r.changes) chatChanged(req.group.id, null, 'deleted')
  res.json({ ok: true })
})

// ---------- уведомления (старый ответ массивом; новый в spec.js) ----------
app.get('/api/notifications', auth, legacyOnly, (req, res) =>
  res.json(
    db
      .prepare(
        'select id, group_id as groupId, body, seen, link, created_at as createdAt from notifications where user_id = ? order by id desc limit 100',
      )
      .all(req.user.id),
  ),
)

app.patch('/api/notifications/:nid', auth, (req, res) => {
  const r = db
    .prepare('update notifications set seen = 1 where id = ? and user_id = ?')
    .run(Number(req.params.nid), req.user.id)
  if (!r.changes) return bad(res, 'Уведомление не найдено', 404)
  notificationsChanged(req.user.id)
  res.json({ ok: true })
})
app.delete('/api/notifications/:nid', auth, (req, res) => {
  const r = db
    .prepare('delete from notifications where id = ? and user_id = ?')
    .run(Number(req.params.nid), req.user.id)
  if (!r.changes) return bad(res, 'Уведомление не найдено', 404)
  notificationsChanged(req.user.id)
  res.json({ ok: true })
})

// ---------- эльф: 6 вопросов в минуту; с groupId видит только вишлист своего получателя ----------
const elfLimits = new Map()
app.get('/api/elf', auth, (req, res) => res.json({ mode: process.env.ANTHROPIC_API_KEY ? 'ai' : 'local' }))
app.post('/api/elf', auth, async (req, res) => {
  const history = req.body?.history
  if (!validHistory(history)) return bad(res, 'Некорректная история диалога')
  // groupId: «Идеи для моего получателя» — эльф видит вишлист того, кому я дарю в этой группе
  let recipient = null
  if (req.body?.groupId !== undefined) {
    const w = recipientWishlist(Number(req.body.groupId), req.user.id)
    if (w.error) return bad(res, w.error, w.status)
    recipient = { context: recipientContext(w), local: localRecipientIdeas(w) }
  }
  const now = Date.now()
  for (const [id, e] of elfLimits) if (now - e.start >= 60000 && !e.busy) elfLimits.delete(id)
  const entry = elfLimits.get(req.user.id) || { start: now, count: 0, busy: false }
  if (entry.busy || entry.count >= 6) return bad(res, 'Подождите немного перед следующим вопросом', 429)
  entry.count++
  entry.busy = true
  elfLimits.set(req.user.id, entry)
  try {
    res.json(await askElf(history, process.env, undefined, req.body?.language, recipient, req.body?.timeZone))
  } catch {
    bad(res, 'Эльф временно недоступен. Попробуйте ещё раз.', 502)
  } finally {
    entry.busy = false
  }
})

// ---------- поддержка: чат с командой Gifto (server/support.js) ----------
const supportSent = new Map() // uid -> отметки времени, чтобы не залить группу Telegram
function supportWrite(req, res) {
  const b = req.body?.body
  if (typeof b !== 'string' || !b.trim() || b.length > 5000) {
    bad(res, 'Введите сообщение до 5000 символов')
    return null
  }
  const now = Date.now()
  const recent = (supportSent.get(req.user.id) || []).filter((t) => now - t < 60000)
  if (recent.length >= 10) {
    bad(res, 'Слишком много сообщений подряд. Подождите минуту.', 429)
    return null
  }
  supportSent.set(req.user.id, [...recent, now])
  const page = typeof req.body?.page === 'string' ? req.body.page.slice(0, 300) : ''
  return userWrites(req.user, b.trim(), {
    page: page || req.headers.referer || '',
    userAgent: req.headers['user-agent'] || '',
  }).msg
}
app.get('/api/support/messages', auth, (req, res) => {
  if (markSupportSeen(req.user.id)) notificationsChanged(req.user.id)
  res.json(supportHistory(req.user.id))
})
app.post('/api/support/messages', auth, (req, res) => {
  const m = supportWrite(req, res)
  if (m) res.status(201).json(m)
})
// Старые адреса формы обращений: работают поверх той же переписки
app.post('/api/support', auth, (req, res) => {
  const m = supportWrite(req, res)
  if (m) res.json({ id: m.id })
})
app.get('/api/support', auth, (req, res) =>
  res.json(
    supportHistory(req.user.id)
      .filter((m) => m.mine)
      .reverse()
      .map(({ id, body, createdAt }) => ({ id, body, createdAt })),
  ),
)

// ---------- адреса из спецификации v4 ----------
function businessActive(uid) {
  return (db.prepare('select expires from business_plans where user_id=?').get(uid)?.expires || 0) > Date.now()
}
app.get('/api/business', auth, (req, res) => res.json({ active: businessActive(req.user.id), demo: true }))
app.post('/api/business/demo', auth, (req, res) => {
  if (process.env.NODE_ENV === 'production' && process.env.GIFTO_BUSINESS_DEMO !== '1')
    return bad(res, 'Демо-тариф отключён', 403)
  db.prepare('insert into business_plans values (?,?) on conflict(user_id) do update set expires=excluded.expires').run(
    req.user.id,
    Date.now() + 30 * 86400000,
  )
  res.json({ active: true, demo: true })
})
const collectionOut = (c, uid) => ({
  ...c,
  isOrganizer: c.owner === uid,
  people: db
    .prepare(
      'select u.id,u.name,k.amount,k.state from contributions k join users u on u.id=k.user_id where collection_id=? order by u.id',
    )
    .all(c.id)
    .map((p) => ({ ...p, mine: p.id === uid })),
})
function collectionAccess(req, res, next) {
  const c = db
    .prepare('select c.* from collections c join contributions k on c.id=k.collection_id where c.id=? and k.user_id=?')
    .get(Number(req.params.id), req.user.id)
  if (!c) return bad(res, 'Складчина не найдена', 404)
  req.collection = c
  next()
}
app.get('/api/collections', auth, (req, res) =>
  res.json(
    db
      .prepare(
        'select c.* from collections c join contributions k on c.id=k.collection_id where k.user_id=? order by c.id desc',
      )
      .all(req.user.id)
      .map((c) => collectionOut(c, req.user.id)),
  ),
)
app.post('/api/collections', auth, (req, res) => {
  const { name, purpose = '', target, event_date } = req.body || {}
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 100 ||
    typeof purpose !== 'string' ||
    purpose.length > 500 ||
    !Number.isSafeInteger(target) ||
    target < 1 ||
    target > 100000000 ||
    typeof event_date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(event_date)
  )
    return bad(res, 'Проверьте данные сбора')
  let code
  do code = newCode()
  while (db.prepare('select 1 from collections where code=?').get(code))
  const id = db.transaction(() => {
    const r = db
      .prepare('insert into collections(owner,name,purpose,target,event_date,code) values(?,?,?,?,?,?)')
      .run(req.user.id, name.trim(), purpose, target, event_date, code)
    db.prepare('insert into contributions(collection_id,user_id,amount) values(?,?,?)').run(
      r.lastInsertRowid,
      req.user.id,
      target,
    )
    return Number(r.lastInsertRowid)
  })()
  res.json({ id })
})
app.post('/api/collections/join', auth, (req, res) => {
  const c = db.prepare('select * from collections where code=?').get(
    String(req.body?.code || '')
      .trim()
      .toUpperCase(),
  )
  if (!c) return bad(res, 'Складчина не найдена', 404)
  const people = db.prepare('select * from contributions where collection_id=? order by user_id').all(c.id)
  if (people.some((p) => p.user_id === req.user.id)) return res.json({ id: c.id })
  if (c.closed || people.length >= 49 || people.length >= c.target || people.some((p) => p.state !== 'none'))
    return bad(res, 'Сбор закрыт для новых участников', 409)
  db.transaction(() => {
    db.prepare('insert into contributions(collection_id,user_id,amount) values(?,?,0)').run(c.id, req.user.id)
    const ids = [...people.map((p) => p.user_id), req.user.id].sort((a, b) => a - b)
    ids.forEach((id, i) =>
      db
        .prepare('update contributions set amount=? where collection_id=? and user_id=?')
        .run(Math.floor(c.target / ids.length) + (i < c.target % ids.length ? 1 : 0), c.id, id),
    )
  })()
  res.json({ id: c.id })
})
app.get('/api/collections/:id', auth, collectionAccess, (req, res) =>
  res.json(collectionOut(req.collection, req.user.id)),
)
app.patch('/api/collections/:id/contribution', auth, collectionAccess, (req, res) => {
  const c = req.collection,
    { userId, state } = req.body || {}
  if (c.closed || !Number.isInteger(userId) || !['none', 'pending', 'confirmed'].includes(state))
    return bad(res, 'Некорректный статус')
  const p = db.prepare('select state from contributions where collection_id=? and user_id=?').get(c.id, userId)
  if (!p) return bad(res, 'Участник не найден', 404)
  if (
    state === 'confirmed'
      ? c.owner !== req.user.id || p.state !== 'pending'
      : userId !== req.user.id || p.state === 'confirmed'
  )
    return bad(res, 'Недоступное действие', 403)
  db.prepare('update contributions set state=? where collection_id=? and user_id=?').run(state, c.id, userId)
  res.json({ ok: true })
})
app.patch('/api/collections/:id/close', auth, collectionAccess, (req, res) => {
  const c = req.collection
  if (c.owner !== req.user.id) return bad(res, 'Только организатор', 403)
  if (
    db.prepare("select count(*) n from contributions where collection_id=? and state!='confirmed'").get(c.id).n ||
    db
      .prepare("select coalesce(sum(amount),0) n from contributions where collection_id=? and state='confirmed'")
      .get(c.id).n !== c.target
  )
    return bad(res, 'Не все взносы подтверждены')
  db.prepare('update collections set closed=1 where id=?').run(c.id)
  res.json({ ok: true })
})
function memoriesOpen(req, res, next) {
  const g = req.group
  if (!exchangeStarted(g)) return bad(res, 'День вручения ещё не наступил', 403)
  next()
}
function postAccess(req, res, next) {
  const p = db.prepare('select * from moments where id=? and group_id=?').get(Number(req.params.pid), req.group.id)
  if (!p) return bad(res, 'Публикация не найдена', 404)
  req.post = p
  next()
}
app.get('/api/groups/:id/moments', auth, groupAccess, memoriesOpen, (req, res) => {
  const rows = db
    .prepare(
      'select p.id,p.body,length(p.photo) > 0 as hasPhoto,p.created_at,u.name,p.user_id from moments p join users u on u.id=p.user_id where group_id=? order by p.id desc limit 30',
    )
    .all(req.group.id)
  res.json(
    rows.map(({ user_id, hasPhoto, ...p }) => ({
      ...p,
      hasPhoto: !!hasPhoto,
      mine: user_id === req.user.id,
      comments: db
        .prepare(
          'select c.id,c.body,u.name from moment_comments c join users u on u.id=c.user_id where post_id=? order by c.id limit 100',
        )
        .all(p.id),
      reactions: [0, 1, 2].map((kind) => ({
        count: db.prepare('select count(*) n from moment_reactions where post_id=? and kind=?').get(p.id, kind).n,
        mine: !!db
          .prepare('select 1 from moment_reactions where post_id=? and user_id=? and kind=?')
          .get(p.id, req.user.id, kind),
      })),
    })),
  )
})
// Фото отдельно от ленты: список постов остаётся лёгким, картинка грузится один раз
app.get('/api/groups/:id/moments/:pid/photo', auth, groupAccess, memoriesOpen, postAccess, (req, res) => {
  if (!req.post.photo) return bad(res, 'У публикации нет фото', 404)
  res.json({ photo: req.post.photo })
})
app.post('/api/groups/:id/moments', auth, groupAccess, memoriesOpen, (req, res) => {
  const { body = '', photo = '' } = req.body || {}
  if (
    typeof body !== 'string' ||
    body.length > 1500 ||
    typeof photo !== 'string' ||
    photo.length > 650000 ||
    (!body.trim() && !photo) ||
    (photo && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))
  )
    return bad(res, 'Проверьте публикацию')
  if (photo) {
    const b = Buffer.from(photo.split(',')[1], 'base64')
    if (
      !(
        (b[0] === 255 && b[1] === 216) ||
        b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP')
      )
    )
      return bad(res, 'Некорректное фото')
  }
  db.prepare('insert into moments(group_id,user_id,body,photo) values(?,?,?,?)').run(
    req.group.id,
    req.user.id,
    body.trim(),
    photo,
  )
  res.json({ ok: true })
})
app.delete('/api/groups/:id/moments/:pid', auth, groupAccess, memoriesOpen, postAccess, (req, res) => {
  if (req.post.user_id !== req.user.id) return bad(res, 'Недоступное действие', 403)
  db.prepare('delete from moments where id=?').run(req.post.id)
  res.json({ ok: true })
})
app.post('/api/groups/:id/moments/:pid/comments', auth, groupAccess, memoriesOpen, postAccess, (req, res) => {
  const b = req.body?.body
  if (typeof b !== 'string' || !b.trim() || b.length > 500) return bad(res, 'Проверьте комментарий')
  db.prepare('insert into moment_comments(post_id,user_id,body) values(?,?,?)').run(req.post.id, req.user.id, b.trim())
  res.json({ ok: true })
})
app.put('/api/groups/:id/moments/:pid/reaction', auth, groupAccess, memoriesOpen, postAccess, (req, res) => {
  const { kind, active } = req.body || {}
  if (![0, 1, 2].includes(kind) || typeof active !== 'boolean') return bad(res, 'Некорректный статус')
  db.prepare(
    active
      ? 'insert or ignore into moment_reactions values(?,?,?)'
      : 'delete from moment_reactions where post_id=? and user_id=? and kind=?',
  ).run(req.post.id, req.user.id, kind)
  res.json({ ok: true })
})

registerSpecRoutes(app, { removeMember })

app.use('/api', (req, res) => bad(res, 'Такого адреса в API нет', 404))

// Продакшен: тот же сервер отдаёт собранный фронт из dist (npm run build). В разработке фронт отдаёт Vite
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
if (fs.existsSync(path.join(dist, 'index.html'))) {
  // Service worker и манифест всегда свежие: иначе телефон держал бы старую версию приложения до часа
  app.get(['/sw.js', '/manifest.webmanifest'], (req, res, next) => {
    res.set('Cache-Control', 'no-cache')
    if (req.path === '/manifest.webmanifest') res.type('application/manifest+json')
    next()
  })
  app.use(express.static(dist, { index: false, maxAge: '1h' }))
  // Любой другой адрес (/g/1, /profile…) открывает приложение, маршрут разбирает React Router
  app.get('*', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')))
}
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return bad(res, 'Тело запроса не JSON', 400)
  if (err.type === 'entity.too.large') return bad(res, 'Слишком большой запрос', 400)
  if (err.status && err.status < 500) return bad(res, err.message, err.status)
  console.error(err)
  bad(res, 'Что-то пошло не так', 500)
})

const PORT = process.env.PORT || 3001
// Railway (и любой хостинг) задаёт PORT и ждёт сервер на всех интерфейсах. Локально без PORT — только 127.0.0.1
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1')

// SEED_DEMO=1: добавить демо-аккаунты и группу DEMO26, если их ещё нет. Остальные данные не трогаем
if (process.env.SEED_DEMO === '1') insertDemo()

const server = app.listen(PORT, HOST, () => {
  console.log(`API работает: http://${HOST}:${PORT}/api/health`)
  startScheduler()
  startSupportBot()
  void loadBotInfo()
})

// Корректная остановка. При каждом деплое Railway шлёт старому контейнеру SIGTERM.
// Без обработчика Node умирает по сигналу (код 143), и Railway пишет «Deploy Crashed».
// Останавливаем бота, закрываем SSE и HTTP, закрываем базу и выходим с кодом 0
let stopping = false
function shutdown(signal) {
  if (stopping) return
  stopping = true
  console.log(`[server] ${signal}: останавливаюсь`)
  stopSupportBot()
  // Уведомления, которые ждали склейки, отправляем сразу, иначе они пропадут
  const flushing = flushAll().catch(() => {})
  closeAllStreams()
  const finish = () => {
    try {
      db.close()
    } catch {}
    process.exit(0)
  }
  // Запросы в работе получают до 5 секунд, потом выходим всё равно
  setTimeout(finish, 5000).unref()
  const closed = new Promise((r) => server.close(r))
  server.closeIdleConnections?.()
  Promise.all([flushing, closed]).then(finish)
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
