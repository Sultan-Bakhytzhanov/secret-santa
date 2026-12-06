// Общие помощники сервера: ошибки, пользователь, группа, жеребьёвка, уведомления
import crypto from 'node:crypto'
import { db } from './db.js'
import { groupChanged, notificationsChanged } from './events.js'
import { queueTelegram } from './tg-notify.js'

// ---------- ошибки в формате спецификации: { error, code, field?, details? } ----------
const CODES = {
  400: 'validation',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  422: 'draw_impossible',
  429: 'rate_limited',
  500: 'server',
}
export const bad = (res, msg, status = 400, extra = {}) =>
  res.status(status).json({
    error: msg,
    code: extra.code || CODES[status] || 'server',
    ...(extra.field ? { field: extra.field } : {}),
    ...(extra.details ? { details: extra.details } : {}),
  })

// Новые ответы по спецификации включаются заголовком X-Api-Version: 4.
// Без него старые адреса отвечают как раньше, чтобы текущий фронт не сломался.
export const isV4 = (req) => req.headers['x-api-version'] === '4'

// SQLite отдаёт '2026-12-04 17:20:00' в UTC, спецификация хочет '2026-12-04T17:20:00Z'
export const iso = (s) => (s ? s.replace(' ', 'T') + 'Z' : null)
export const parse = (s, fallback) => {
  try {
    return JSON.parse(s)
  } catch {
    return fallback
  }
}

export const newToken = () => crypto.randomBytes(24).toString('hex')
export const newCode = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let c = ''
  for (let i = 0; i < 6; i++) c += abc[crypto.randomInt(abc.length)]
  return c
}

// Сегодня и текущий час в Алматы (UTC+5 круглый год)
export function almatyNow(d = new Date()) {
  const t = new Date(d.getTime() + 5 * 3600 * 1000)
  return { date: t.toISOString().slice(0, 10), hour: t.getUTCHours() }
}
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

// ---------- профиль и вишлист ----------
// Старые ключи (tree, snow…) пока принимаем, потому что ими пользуется текущий фронт
export const AVATARS = ['tree', 'snow', 'star', 'mitten', 'bell', 'gift']
export const AVATARS_V4 = ['deer', 'snowman', 'penguin', 'gingerbread', 'cat', 'bear', 'fox', 'snowflake']
export const COVERS = ['tree', 'gift', 'cracker', 'wreath']

export const sizesOf = (u) => {
  const s = parse(u.sizes, {}) || {}
  return {
    clothes: typeof s.clothes === 'string' ? s.clothes : '',
    shoes: typeof s.shoes === 'string' ? s.shoes : '',
    ring: typeof s.ring === 'string' ? s.ring : '',
  }
}
export const wishItemOut = (w) => ({
  id: w.id,
  title: w.title,
  comment: w.comment,
  url: w.url,
  price: w.price ?? null,
  image: w.image ?? null,
})
export const wishItemsOf = (uid) =>
  db.prepare('select * from wish_items where user_id = ? order by id').all(uid).map(wishItemOut)

export const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  phone: u.phone,
  // У вошедших через Telegram без почты в базе служебный адрес, наружу его не отдаём
  email: /@telegram\.gifto$/i.test(u.email || '') ? '' : u.email,
  emailVerified: !!u.email_verified,
  phoneVerified: !!u.phone_verified,
  googleLinked: !!u.google_sub,
  address: u.address,
  showAddress: !!u.show_address,
  avatar: u.avatar,
  likes: parse(u.likes, []),
  dislikes: parse(u.dislikes, []),
  wishNote: u.wish_note,
  quizDone: !!u.quiz_done,
  wishItems: wishItemsOf(u.id), // старое поле текущего фронта, теперь из таблицы wish_items
  dontGift: u.dont_gift ?? '',
  sizes: sizesOf(u),
  telegramLinked: !!u.telegram_id,
  tgNotify: !!u.telegram_id && !!u.tg_notify,
})

// ---------- авторизация ----------
export const tokenOf = (req) => (req.headers.authorization || '').replace('Bearer ', '')
export function auth(req, res, next) {
  const token = tokenOf(req)
  const row =
    token && db.prepare('select u.* from sessions s join users u on u.id = s.user_id where s.token = ?').get(token)
  if (!row) return bad(res, 'Нужно войти', 401)
  req.user = row
  next()
}

// ---------- группы ----------
export const groupRow = (gid, uid) =>
  db
    .prepare(
      `select g.*, (select count(*) from memberships m2 where m2.group_id = g.id) as members,
         u.name as organizer_name
       from groups g join memberships m on m.group_id = g.id and m.user_id = ?
       join users u on u.id = g.organizer_id where g.id = ?`,
    )
    .get(uid, gid)

export const groupOut = (g, uid, v4 = false) => ({
  id: g.id,
  corporate: !!g.corporate,
  capacity: g.capacity ?? 50,
  name: g.name,
  budget: g.budget,
  budgetMin: g.budget_min,
  drawVersion: g.draw_version,
  drawDate: g.draw_date ?? null,
  date: g.exchange_date,
  rules: g.rules ?? '',
  code: g.code,
  // revealed хранится отдельной меткой: старый фронт знает только open и drawn
  status: v4 && g.revealed_at ? 'revealed' : g.status,
  members: g.members,
  organizerName: g.organizer_name,
  isOrganizer: g.organizer_id === uid,
  cover: g.cover || 'tree',
  // Нужен фронту, чтобы отличать группы после пересоздания базы (id и drawVersion повторяются)
  createdAt: g.created_at,
})

export function groupAccess(req, res, next) {
  const g = groupRow(Number(req.params.id), req.user.id)
  if (!g) return bad(res, 'Группа не найдена', 404)
  req.group = g
  next()
}
export function organizer(req, res, next) {
  if (req.group.organizer_id !== req.user.id) return bad(res, 'Это может только организатор', 403)
  next()
}

export const memberIds = (gid) =>
  db
    .prepare('select user_id from memberships where group_id = ? order by joined_at')
    .all(gid)
    .map((r) => r.user_id)

// Проверка полей группы при создании и PATCH. Возвращает { error, field } или { values }
export function checkGroupFields(b, current = null) {
  const v = {}
  const has = (k) => b[k] !== undefined
  const num = (x) => (x === '' || x == null ? null : Number(x))
  const today = almatyNow().date
  if (!current || has('name')) {
    if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 60)
      return { error: 'Название группы: от 1 до 60 символов', field: 'name' }
    v.name = b.name.trim()
  }
  for (const [k, col] of [
    ['budget', 'budget'],
    ['budgetMin', 'budget_min'],
  ]) {
    if (!current || has(k)) {
      const n = num(b[k])
      if (n !== null && (!Number.isSafeInteger(n) || n < 0 || n > 10_000_000))
        return { error: 'Бюджет: целое число от 0 до 10 000 000 ₸', field: k }
      v[col] = n
    }
  }
  const min = 'budget_min' in v ? v.budget_min : (current?.budget_min ?? null)
  const max = 'budget' in v ? v.budget : (current?.budget ?? null)
  if (min !== null && (max === null || min > max))
    return { error: 'Нижняя граница бюджета больше верхней', field: 'budgetMin' }
  for (const [k, col] of [
    ['drawDate', 'draw_date'],
    ['date', 'exchange_date'],
  ]) {
    if (!current || has(k)) {
      const d = b[k] === '' || b[k] == null ? null : b[k]
      if (d !== null && (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d))))
        return { error: 'Дата в формате ГГГГ-ММ-ДД', field: k }
      v[col] = d
    }
  }
  if (has('drawDate') && v.draw_date && v.draw_date < today)
    return { error: 'Дата жеребьёвки уже прошла', field: 'drawDate' }
  const drawDate = 'draw_date' in v ? v.draw_date : (current?.draw_date ?? null)
  const date = 'exchange_date' in v ? v.exchange_date : (current?.exchange_date ?? null)
  if (drawDate && date && drawDate > date)
    return { error: 'Жеребьёвка должна быть не позже дня вручения', field: 'drawDate' }
  if (!current || has('rules')) {
    const r = b.rules ?? ''
    if (typeof r !== 'string' || r.length > 300) return { error: 'Правила: до 300 символов', field: 'rules' }
    v.rules = r.trim()
  }
  if (!current || has('cover')) {
    const c = b.cover ?? 'tree'
    if (!COVERS.includes(c)) return { error: 'Неизвестная картинка группы', field: 'cover' }
    v.cover = c
  }
  return { values: v }
}

// ---------- уведомления ----------
// push: false — только в колокольчик, без копии в Telegram
export function notify(uid, gid, body, kind = 'info', link = '', { push = true } = {}) {
  const r = db
    .prepare('insert into notifications (user_id, group_id, body, kind, link) values (?,?,?,?,?)')
    .run(uid, gid, body, kind, link || (gid ? '/g/' + gid : ''))
  notificationsChanged(uid)
  if (push) queueTelegram(uid, r.lastInsertRowid)
}

// ---------- жеребьёвка ----------
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
// Паросочетание дополняющими путями (алгоритм Куна): полином, без повторов наугад.
// Возвращает { pairs: [[giver, receiver]] } или { problem: { userId, name } }
export function drawPairs(gid, ids) {
  const blocked = new Set(
    db
      .prepare('select giver_id, receiver_id from exclusions where group_id = ?')
      .all(gid)
      .map((x) => `${x.giver_id}:${x.receiver_id}`),
  )
  const choices = new Map(ids.map((u) => [u, shuffle(ids.filter((v) => v !== u && !blocked.has(`${u}:${v}`)))]))
  const nameOf = (id) => db.prepare('select name from users where id = ?').get(id)?.name ?? ''
  const problem = (id) => ({ problem: { userId: id, name: nameOf(id) } })
  // Сначала очевидное: кому совсем некому дарить или кому никто не может подарить
  for (const u of ids) if (!choices.get(u).length) return problem(u)
  for (const v of ids) if (!ids.some((u) => choices.get(u).includes(v))) return problem(v)
  const owners = new Map()
  function visit(u, seen) {
    for (const v of choices.get(u)) {
      if (seen.has(v)) continue
      seen.add(v)
      if (!owners.has(v) || visit(owners.get(v), seen)) {
        owners.set(v, u)
        return true
      }
    }
    return false
  }
  for (const u of shuffle([...ids])) if (!visit(u, new Set())) return problem(u)
  return { pairs: [...owners].map(([v, u]) => [u, v]) }
}
export const drawProblemText = (p) =>
  `С такими исключениями жеребьёвка невозможна: ${p.name} некому дарить. Уберите одно из исключений с ним`

// Стереть прошлые пары, статусы и переписку пар (общий чат остаётся)
export function clearDraw(gid) {
  db.prepare('delete from messages where group_id = ? and giver_id is not null').run(gid)
  db.prepare("delete from chat_reads where group_id = ? and thread in ('recipient','santa')").run(gid)
  db.prepare('delete from assignments where group_id = ?').run(gid)
  db.prepare('delete from santa_cards where group_id = ?').run(gid)
  db.prepare(
    'update memberships set purchased = 0, received = 0, reveal_consent = 0, group_reveal_consent = 0 where group_id = ?',
  ).run(gid)
  groupChanged(gid)
}

// Записать пары. Вызывать внутри db.transaction. Повторный вызов не создаёт вторую жеребьёвку
export function applyDraw(gid, pairs, { kind = 'draw_done', text = null } = {}) {
  const g = db.prepare('select name from groups where id = ?').get(gid)
  const changed = db
    .prepare("update groups set status = 'drawn', draw_version = draw_version + 1 where id = ? and status = 'open'")
    .run(gid).changes
  if (!changed) throw Object.assign(new Error('Жеребьёвка уже прошла'), { status: 409 })
  clearDraw(gid)
  const insert = db.prepare('insert into assignments (group_id, giver_id, receiver_id) values (?,?,?)')
  for (const [u, v] of pairs) insert.run(gid, u, v)
  for (const [u] of pairs)
    notify(u, gid, text || `Жеребьёвка в «${g.name}» прошла. Узнайте, кому вы дарите`, kind, '/g/' + gid)
}

// Перезаписать рабочие запреты из наборов: каждый набор не дарит друг другу в обе стороны
export function writeExclusionSets(gid, sets) {
  db.prepare('delete from exclusion_sets where group_id = ?').run(gid)
  db.prepare('delete from exclusions where group_id = ?').run(gid)
  const insSet = db.prepare('insert into exclusion_sets (group_id, set_no, user_id) values (?,?,?)')
  const insPair = db.prepare('insert or ignore into exclusions (group_id, giver_id, receiver_id) values (?,?,?)')
  sets.forEach((set, i) => {
    for (const u of set) {
      insSet.run(gid, i, u)
      for (const v of set) if (u !== v) insPair.run(gid, u, v)
    }
  })
}
// Наборы для ответа. Если исключения задавал старый фронт парами, отдаём каждую пару набором из двух
export function exclusionSetsOf(gid) {
  const rows = db.prepare('select set_no, user_id from exclusion_sets where group_id = ? order by set_no').all(gid)
  if (rows.length) {
    const sets = new Map()
    for (const r of rows) sets.set(r.set_no, [...(sets.get(r.set_no) || []), r.user_id])
    return [...sets.values()]
  }
  const seen = new Set()
  const out = []
  for (const x of db.prepare('select giver_id, receiver_id from exclusions where group_id = ?').all(gid)) {
    const key = [x.giver_id, x.receiver_id].sort((a, b) => a - b).join(':')
    if (!seen.has(key)) {
      seen.add(key)
      out.push([x.giver_id, x.receiver_id])
    }
  }
  return out
}

// ---------- реакции на сообщения ----------
export const REACTIONS = ['👍', '❤️', '😂', '😮', '🎁', '🎄']

// { [messageId]: [{ emoji, count, mine }] } в порядке REACTIONS. Без user_id: в чатах пары это раскрыло бы, кто есть кто
export function reactionsFor(ids, uid) {
  const out = {}
  if (!ids.length) return out
  const rows = db
    .prepare(
      `select message_id, emoji, count(*) as n, max(user_id = ?) as mine from message_reactions
       where message_id in (${ids.map(() => '?').join(',')}) group by message_id, emoji`,
    )
    .all(uid, ...ids)
  for (const r of rows) (out[r.message_id] ||= []).push({ emoji: r.emoji, count: r.n, mine: !!r.mine })
  for (const k in out) out[k].sort((a, b) => REACTIONS.indexOf(a.emoji) - REACTIONS.indexOf(b.emoji))
  return out
}

// ---------- открытка от Тайного Санты ----------
export const CARD_DESIGNS = ['snow', 'gift', 'tree', 'heart']
// Открытка, которую даритель написал своему текущему получателю
export function cardFromGiver(gid, giver) {
  const c = db
    .prepare(
      `select c.body, c.design from santa_cards c
       join assignments a on a.group_id = c.group_id and a.giver_id = c.giver_id and a.receiver_id = c.receiver_id
       where c.group_id = ? and c.giver_id = ?`,
    )
    .get(gid, giver)
  return c ? { body: c.body, design: c.design } : null
}
// Открытка для получателя: только от его настоящего Санты и только с дня вручения
export function cardForReceiver(gid, receiver) {
  return db
    .prepare(
      `select c.body, c.design, c.giver_id from santa_cards c
       join assignments a on a.group_id = c.group_id and a.giver_id = c.giver_id and a.receiver_id = c.receiver_id
       where c.group_id = ? and c.receiver_id = ?`,
    )
    .get(gid, receiver)
}
// Уведомить получателя один раз; имени Санты в тексте нет
export function notifyCard(g, receiver) {
  const r = db
    .prepare('update santa_cards set notified = 1 where group_id = ? and receiver_id = ? and notified = 0')
    .run(g.id, receiver)
  if (r.changes) notify(receiver, g.id, `Тайный Санта прислал вам открытку в «${g.name}». Откройте её!`, 'card')
}
