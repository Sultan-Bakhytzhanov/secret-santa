import express from 'express'
import path from 'node:path'
import fs from 'node:fs'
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
} from './lib.js'
import { registerSpecRoutes } from './spec.js'
import { startScheduler } from './scheduler.js'
import { askElf, validHistory } from './elf.js'
import { insertDemo } from './demo.js'
import { userWrites, supportHistory, markSupportSeen, startSupportBot } from './support.js'
import { subscribe, chatChanged, groupChanged, notificationsChanged, issueTicket, redeemTicket } from './events.js'

const app = express()
app.use(express.json({ limit: '256kb' }))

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

app.get('/api/health', (req, res) =>
  res.json({
    ok: true,
    users: db.prepare('select count(*) as n from users').get().n,
    // Фронт показывает кнопки демо-входа, пока на сервере включён SEED_DEMO=1
    demo: process.env.SEED_DEMO === '1',
  }),
)

// ---------- вход ----------
app.post('/api/register', (req, res) => {
  const { name, phone, email, address, password, confirmPassword } = req.body || {}
  if (typeof name !== 'string' || !name.trim()) return bad(res, 'Заполните имя', 400, { field: 'name' })
  if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email.trim()))
    return bad(res, 'Заполните почту', 400, { field: 'email' })
  if (typeof password !== 'string' || password.length < 6)
    return bad(res, 'Пароль должен быть от 6 символов', 400, { field: 'password' })
  // Новый фронт присылает повтор пароля. В спецификации v4 поля нет, там проверяем только если прислали
  if ((confirmPassword !== undefined || !isV4(req)) && confirmPassword !== password)
    return bad(res, 'Пароли не совпадают', 400, { field: 'confirmPassword' })
  if ((phone != null && typeof phone !== 'string') || (address != null && typeof address !== 'string'))
    return bad(res, 'Телефон и адрес должны быть строками')
  if (db.prepare('select 1 from users where email = ?').get(email.trim()))
    return bad(res, 'Такая почта уже зарегистрирована', 409, { field: 'email' })
  const info = db
    .prepare('insert into users (name, phone, email, address, pass_hash) values (?,?,?,?,?)')
    .run(name.trim(), (phone || '').trim(), email.trim(), (address || '').trim(), bcrypt.hashSync(password, 10))
  const token = newToken()
  db.prepare('insert into sessions (token, user_id) values (?,?)').run(token, info.lastInsertRowid)
  res.json({ token, user: publicUser(db.prepare('select * from users where id = ?').get(info.lastInsertRowid)) })
})

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {}
  const u = db.prepare('select * from users where email = ?').get(typeof email === 'string' ? email.trim() : '')
  if (!u || !bcrypt.compareSync(typeof password === 'string' ? password : '', u.pass_hash))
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
  const next = {
    name: b.name?.trim() || u.name,
    phone: typeof b.phone === 'string' ? b.phone : u.phone,
    address: typeof b.address === 'string' ? b.address : u.address,
    show_address: b.showAddress === undefined ? u.show_address : b.showAddress ? 1 : 0,
    avatar: b.avatar === undefined ? u.avatar : b.avatar,
    likes: Array.isArray(b.likes) ? JSON.stringify(b.likes.filter((x) => typeof x === 'string')) : u.likes,
    dislikes: Array.isArray(b.dislikes) ? JSON.stringify(b.dislikes.filter((x) => typeof x === 'string')) : u.dislikes,
    wish_note: b.wishNote ?? u.wish_note,
    quiz_done: b.quizDone ? 1 : u.quiz_done,
    dont_gift: b.dontGift ?? u.dont_gift,
    sizes: b.sizes === undefined ? u.sizes : JSON.stringify(sizesOf({ sizes: JSON.stringify(b.sizes) })),
  }
  db.transaction(() => {
    db.prepare(
      `update users set name=@name, phone=@phone, address=@address, show_address=@show_address, avatar=@avatar,
       likes=@likes, dislikes=@dislikes, wish_note=@wish_note, quiz_done=@quiz_done, dont_gift=@dont_gift, sizes=@sizes
       where id=@id`,
    ).run({ ...next, id: u.id })
    if (b.wishItems !== undefined) {
      db.prepare('delete from wish_items where user_id = ?').run(u.id)
      const ins = db.prepare('insert into wish_items (user_id, title, comment, url) values (?,?,?,?)')
      for (const x of b.wishItems) ins.run(u.id, x.title.trim(), x.comment ?? '', x.url)
    }
  })()
  res.json(publicUser(db.prepare('select * from users where id = ?').get(u.id)))
})

app.delete('/api/me', auth, (req, res) => {
  const drawn = db
    .prepare(
      `select g.name from groups g join assignments a on a.group_id = g.id
       where a.giver_id = ? or a.receiver_id = ? limit 1`,
    )
    .get(req.user.id, req.user.id)
  if (drawn) return bad(res, `Нельзя удалить аккаунт: в группе «${drawn.name}» уже прошла жеребьёвка`, 409)
  db.prepare('delete from users where id = ?').run(req.user.id)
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
  db.prepare('insert into memberships (group_id, user_id) values (?,?)').run(g.id, req.user.id)
  notify(g.organizer_id, g.id, `${req.user.name} вступил(а) в «${g.name}»`, 'member_joined')
  groupChanged(g.id)
  res.json({ id: g.id })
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
    .prepare('select purchased, received, reveal_consent from memberships where group_id = ? and user_id = ?')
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
    exchangeOpen,
    santa: santa || null,
    exclusions:
      g.organizer_id === req.user.id
        ? db.prepare('select giver_id as giver, receiver_id as receiver from exclusions where group_id = ?').all(g.id)
        : [],
  })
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
  if (keys.length !== 1 || !['received', 'revealConsent'].includes(keys[0]) || typeof b[keys[0]] !== 'boolean')
    return bad(res, 'Некорректный статус')
  const col = keys[0] === 'received' ? 'received' : 'reveal_consent'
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

// ---------- эльф: без доступа к базе и группам, 6 вопросов в минуту ----------
const elfLimits = new Map()
app.get('/api/elf', auth, (req, res) => res.json({ mode: process.env.ANTHROPIC_API_KEY ? 'ai' : 'local' }))
app.post('/api/elf', auth, async (req, res) => {
  const history = req.body?.history
  if (!validHistory(history)) return bad(res, 'Некорректная история диалога')
  const now = Date.now()
  for (const [id, e] of elfLimits) if (now - e.start >= 60000 && !e.busy) elfLimits.delete(id)
  const entry = elfLimits.get(req.user.id) || { start: now, count: 0, busy: false }
  if (entry.busy || entry.count >= 6) return bad(res, 'Подождите немного перед следующим вопросом', 429)
  entry.count++
  entry.busy = true
  elfLimits.set(req.user.id, entry)
  try {
    res.json(await askElf(history, process.env, undefined, req.body?.language))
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
registerSpecRoutes(app, { removeMember })

app.use('/api', (req, res) => bad(res, 'Такого адреса в API нет', 404))

// Продакшен: тот же сервер отдаёт собранный фронт из dist (npm run build). В разработке фронт отдаёт Vite
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
if (fs.existsSync(path.join(dist, 'index.html'))) {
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

app.listen(PORT, HOST, () => {
  console.log(`API работает: http://${HOST}:${PORT}/api/health`)
  startScheduler()
  startSupportBot()
})
