// Адреса из «Спецификации API» v4, которых не было в MVP или у которых другой ответ.
// Старые адреса с другим ответом (GET группы, чаты recipient/santa, GET уведомлений)
// отвечают здесь только с заголовком X-Api-Version: 4. Остальное работает всегда.
import { db } from './db.js'
import { chatChanged, notificationsChanged } from './events.js'
import {
  bad,
  isV4,
  iso,
  parse,
  almatyNow,
  daysBetween,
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
  writeExclusionSets,
  exclusionSetsOf,
  wishItemOut,
  wishItemsOf,
  sizesOf,
} from './lib.js'

const WISH_LIMIT = 30

// node:sqlite падает на лишних именованных параметрах, поэтому отдаём только те, что есть в запросе
const pick = (sql, params) => Object.fromEntries(Object.entries(params).filter(([k]) => sql.includes('@' + k)))
const q = (sql) => ({
  get: (params) => db.prepare(sql).get(pick(sql, params)),
  all: (params) => db.prepare(sql).all(pick(sql, params)),
})
const validUrl = (u) => u === '' || (/^https?:\/\/[^\s]+$/i.test(u) && u.length <= 2000)

// Напоминание о вручении: для кнопки remind и планировщика
export function sendExchangeSoon(g) {
  const today = almatyNow().date
  const n = g.exchange_date ? daysBetween(today, g.exchange_date) : null
  const base =
    n === null || n < 0
      ? `Напоминание о вручении подарков в «${g.name}»`
      : n === 0
        ? `Сегодня вручение подарков в «${g.name}»`
        : `До вручения в «${g.name}» ${n} ${n === 1 ? 'день' : n < 5 ? 'дня' : 'дней'}`
  const rows = db.prepare('select user_id, purchased from memberships where group_id = ?').all(g.id)
  for (const m of rows)
    notify(m.user_id, g.id, base + (m.purchased ? '' : '. Вы ещё не отметили подарок'), 'exchange_soon', '/g/' + g.id)
  return rows.length
}

export function registerSpecRoutes(app, { removeMember }) {
  // ---------- вишлист ----------
  app.get('/api/wishlist', auth, (req, res) => res.json(wishItemsOf(req.user.id)))

  function checkWish(b, partial) {
    const v = {}
    if (!partial || b.title !== undefined) {
      if (typeof b.title !== 'string' || !b.title.trim() || b.title.trim().length > 200)
        return { error: 'Название подарка: от 1 до 200 символов', field: 'title' }
      v.title = b.title.trim()
    }
    if (!partial || b.comment !== undefined) {
      const c = b.comment ?? ''
      if (typeof c !== 'string' || c.length > 2000) return { error: 'Комментарий: до 2000 символов', field: 'comment' }
      v.comment = c.trim()
    }
    if (!partial || b.url !== undefined) {
      const u = typeof b.url === 'string' ? b.url.trim() : b.url == null ? '' : null
      if (u === null || !validUrl(u)) return { error: 'Ссылка должна начинаться с http:// или https://', field: 'url' }
      v.url = u
    }
    return { values: v }
  }

  app.post('/api/wishlist', auth, (req, res) => {
    const c = checkWish(req.body || {}, false)
    if (c.error) return bad(res, c.error, 400, { field: c.field })
    const n = db.prepare('select count(*) as n from wish_items where user_id = ?').get(req.user.id).n
    if (n >= WISH_LIMIT) return bad(res, `В вишлисте может быть до ${WISH_LIMIT} подарков`, 400, { field: 'title' })
    const info = db
      .prepare('insert into wish_items (user_id, title, comment, url) values (?,?,?,?)')
      .run(req.user.id, c.values.title, c.values.comment, c.values.url)
    res.status(201).json(wishItemOut(db.prepare('select * from wish_items where id = ?').get(info.lastInsertRowid)))
  })

  const ownItem = (req) =>
    db.prepare('select * from wish_items where id = ? and user_id = ?').get(Number(req.params.id), req.user.id)

  app.patch('/api/wishlist/:id', auth, (req, res) => {
    const item = ownItem(req)
    if (!item) return bad(res, 'Подарок не найден', 404) // чужую позицию не выдаём даже как 403
    const c = checkWish(req.body || {}, true)
    if (c.error) return bad(res, c.error, 400, { field: c.field })
    const next = { ...item, ...c.values }
    db.prepare('update wish_items set title = ?, comment = ?, url = ? where id = ?').run(
      next.title,
      next.comment,
      next.url,
      item.id,
    )
    res.json(wishItemOut(db.prepare('select * from wish_items where id = ?').get(item.id)))
  })

  app.delete('/api/wishlist/:id', auth, (req, res) => {
    const item = ownItem(req)
    if (!item) return bad(res, 'Подарок не найден', 404)
    db.prepare('delete from wish_items where id = ?').run(item.id)
    res.json({ ok: true })
  })

  // ---------- группа целиком (GroupFull) ----------
  app.get('/api/groups/:id', auth, groupAccess, (req, res) => {
    const g = req.group
    const uid = req.user.id
    const isOrg = g.organizer_id === uid
    const drawn = g.status === 'drawn'
    const membersList = db
      .prepare(
        `select u.id, u.name, u.avatar, u.quiz_done,
           (select count(*) from wish_items w where w.user_id = u.id) as wish_count
         from memberships m join users u on u.id = m.user_id where m.group_id = ? order by m.joined_at`,
      )
      .all(g.id)
      .map((m) => ({ id: m.id, name: m.name, avatar: m.avatar, quizDone: !!m.quiz_done, wishCount: m.wish_count }))
    let recipient = null
    if (drawn) {
      // Получателя видит только даритель: запрос строго по giver_id = текущий пользователь
      const r = db
        .prepare(
          'select u.* from assignments a join users u on u.id = a.receiver_id where a.group_id = ? and a.giver_id = ?',
        )
        .get(g.id, uid)
      if (r)
        recipient = {
          name: r.name,
          avatar: r.avatar,
          phone: r.phone,
          address: r.show_address ? r.address : null,
          likes: parse(r.likes, []),
          dislikes: parse(r.dislikes, []),
          wishNote: r.wish_note,
          dontGift: r.dont_gift ?? '',
          sizes: sizesOf(r),
          items: wishItemsOf(r.id),
        }
    }
    const me = db
      .prepare('select purchased, received from memberships where group_id = ? and user_id = ?')
      .get(g.id, uid)
    const p = db
      .prepare(
        `select (select count(*) from assignments where group_id = ?) as total,
           coalesce(sum(purchased), 0) as purchased, coalesce(sum(received), 0) as received
         from memberships where group_id = ?`,
      )
      .get(g.id, g.id)
    res.json({
      ...groupOut(g, uid, true),
      membersList,
      recipient,
      myStatus: drawn ? { purchased: !!me.purchased, received: !!me.received } : null,
      progress: isOrg && drawn ? { total: p.total, purchased: p.purchased, received: p.received } : null,
      exclusions: isOrg ? exclusionSetsOf(g.id) : null,
    })
  })

  // ---------- изменить группу ----------
  app.patch('/api/groups/:id', auth, groupAccess, organizer, (req, res) => {
    const g = req.group
    const b = req.body || {}
    if (g.status !== 'open') {
      const locked = ['name', 'budget', 'budgetMin', 'drawDate'].find((k) => b[k] !== undefined)
      if (locked)
        return bad(res, 'После жеребьёвки можно менять только дату вручения, правила и картинку', 409, {
          field: locked,
        })
    }
    const c = checkGroupFields(b, g)
    if (c.error) return bad(res, c.error, 400, { field: c.field })
    const cols = Object.keys(c.values)
    if (cols.length)
      db.prepare(`update groups set ${cols.map((k) => `${k} = @${k}`).join(', ')} where id = @id`).run({
        ...c.values,
        id: g.id,
      })
    res.json(groupOut(groupRow(g.id, req.user.id), req.user.id, true))
  })

  // ---------- исключения: наборы по спецификации или пары старого фронта ----------
  app.put('/api/groups/:id/exclusions', auth, groupAccess, organizer, (req, res) => {
    const g = req.group
    if (g.status !== 'open') return bad(res, 'Исключения меняются только до жеребьёвки', 409)
    const ids = memberIds(g.id)
    const members = new Set(ids)
    const b = req.body || {}
    let sets
    if (Array.isArray(b.sets)) {
      if (b.sets.length > 20) return bad(res, 'Не больше 20 наборов исключений', 400, { field: 'sets' })
      for (const s of b.sets) {
        if (!Array.isArray(s) || s.length < 2)
          return bad(res, 'В наборе должно быть минимум 2 человека', 400, { field: 'sets' })
        if (new Set(s).size !== s.length) return bad(res, 'Человек повторяется в наборе', 400, { field: 'sets' })
        if (s.some((u) => !members.has(u))) return bad(res, 'В наборе человек не из группы', 400, { field: 'sets' })
      }
      sets = b.sets
      db.transaction(() => writeExclusionSets(g.id, sets))()
    } else if (Array.isArray(b.exclusions)) {
      // старый фронт: пары «даритель не дарит получателю» в одну сторону
      const list = b.exclusions
      if (
        list.length > ids.length ** 2 ||
        list.some((x) => !members.has(x?.giver) || !members.has(x?.receiver) || x.giver === x.receiver)
      )
        return bad(res, 'Некорректные исключения')
      db.transaction(() => {
        db.prepare('delete from exclusion_sets where group_id = ?').run(g.id)
        db.prepare('delete from exclusions where group_id = ?').run(g.id)
        const ins = db.prepare('insert or ignore into exclusions (group_id, giver_id, receiver_id) values (?,?,?)')
        for (const x of list) ins.run(g.id, x.giver, x.receiver)
      })()
    } else return bad(res, 'Передайте sets: [[id, id], …]', 400, { field: 'sets' })
    // Пробуем жеребьёвку вхолостую и сразу говорим, получится ли
    const dry = ids.length >= 2 ? drawPairs(g.id, ids) : { pairs: [] }
    res.json({
      ok: true,
      exclusions: exclusionSetsOf(g.id),
      feasible: !dry.problem,
      problem: dry.problem
        ? { ...dry.problem, error: `С такими исключениями ${dry.problem.name} некому дарить` }
        : null,
    })
  })

  // ---------- перезапуск жеребьёвки ----------
  app.post('/api/groups/:id/redraw', auth, groupAccess, organizer, (req, res) => {
    const g = req.group
    if (g.status !== 'drawn' || g.revealed_at) return bad(res, 'Перезапустить можно только после жеребьёвки', 409)
    const remove = req.body?.remove ?? []
    const ids = memberIds(g.id)
    if (!Array.isArray(remove) || remove.some((u) => !ids.includes(u) || u === g.organizer_id))
      return bad(res, 'Убрать можно только участников группы, кроме организатора', 400, { field: 'remove' })
    if (ids.length - new Set(remove).size < 3)
      return bad(res, 'Останется меньше 3 участников', 400, { field: 'remove' })
    let problem = null
    try {
      db.transaction(() => {
        for (const u of new Set(remove)) removeMember(g, u)
        db.prepare("update groups set status = 'open' where id = ?").run(g.id)
        const r = drawPairs(g.id, memberIds(g.id))
        if (r.problem) {
          problem = r.problem
          throw new Error('rollback')
        }
        applyDraw(g.id, r.pairs, {
          kind: 'redrawn',
          text: `Организатор перезапустил жеребьёвку в «${g.name}», у вас новый получатель`,
        })
      })()
    } catch (e) {
      if (!problem) throw e
    }
    if (problem) return bad(res, drawProblemText(problem), 422, { details: problem })
    res.json({ ok: true })
  })

  // ---------- «подарок куплен» / «подарок получен» ----------
  app.post('/api/groups/:id/status', auth, groupAccess, (req, res) => {
    const g = req.group
    if (g.status !== 'drawn') return bad(res, 'Жеребьёвки ещё не было', 409)
    const b = req.body || {}
    const set = {}
    for (const k of ['purchased', 'received']) {
      if (b[k] === undefined) continue
      if (typeof b[k] !== 'boolean') return bad(res, `${k} должен быть true или false`, 400, { field: k })
      set[k] = b[k] ? 1 : 0
    }
    if (!Object.keys(set).length) return bad(res, 'Передайте purchased или received', 400)
    db.prepare(
      `update memberships set ${Object.keys(set)
        .map((k) => `${k} = @${k}`)
        .join(', ')} where group_id = @g and user_id = @u`,
    ).run({ ...set, g: g.id, u: req.user.id })
    const me = db
      .prepare('select purchased, received from memberships where group_id = ? and user_id = ?')
      .get(g.id, req.user.id)
    res.json({ purchased: !!me.purchased, received: !!me.received })
  })

  // ---------- напоминание всем ----------
  const lastRemind = new Map()
  app.post('/api/groups/:id/remind', auth, groupAccess, organizer, (req, res) => {
    const g = req.group
    if (g.status !== 'drawn') return bad(res, 'Напоминать можно после жеребьёвки', 409)
    const last = lastRemind.get(g.id) || 0
    if (Date.now() - last < 60_000)
      return bad(res, 'Напоминание уже отправлено, подождите минуту', 429, {
        details: { retryAfter: Math.ceil((60_000 - (Date.now() - last)) / 1000) },
      })
    lastRemind.set(g.id, Date.now())
    res.json({ sent: sendExchangeSoon(g) })
  })

  // ---------- раскрытие пар ----------
  app.post('/api/groups/:id/reveal', auth, groupAccess, organizer, (req, res) => {
    const g = req.group
    if (g.status !== 'drawn' || g.revealed_at) return bad(res, 'Раскрыть можно только после жеребьёвки и один раз', 409)
    if (!g.exchange_date || almatyNow().date < g.exchange_date) return bad(res, 'День вручения ещё не настал', 409)
    if (db.prepare('select count(*) n from memberships where group_id=? and group_reveal_consent=0').get(g.id).n)
      return bad(res, 'Не все участники согласились на раскрытие', 409)
    db.transaction(() => {
      db.prepare("update groups set revealed_at = datetime('now') where id = ?").run(g.id)
      for (const uid of memberIds(g.id))
        notify(uid, g.id, `В «${g.name}» раскрыли, кто кому дарил`, 'revealed', `/g/${g.id}/reveal`)
    })()
    res.json({ ok: true })
  })

  app.get('/api/groups/:id/reveal', auth, groupAccess, (req, res) => {
    const g = req.group
    if (
      !g.revealed_at ||
      !g.exchange_date ||
      almatyNow().date < g.exchange_date ||
      db.prepare('select count(*) n from memberships where group_id=? and group_reveal_consent=0').get(g.id).n
    )
      return bad(res, 'Пары ещё не раскрыты', 409)
    const rows = db
      .prepare(
        `select a.giver_id, a.receiver_id, gu.name as gname, gu.avatar as gavatar, ru.name as rname, ru.avatar as ravatar
         from assignments a join users gu on gu.id = a.giver_id join users ru on ru.id = a.receiver_id
         where a.group_id = ?`,
      )
      .all(g.id)
    // По кругу: от организатора по цепочке «кто кому», потом оставшиеся круги
    const byGiver = new Map(rows.map((r) => [r.giver_id, r]))
    const order = []
    const seen = new Set()
    const starts = [g.organizer_id, ...memberIds(g.id)]
    for (const s of starts) {
      let cur = s
      while (byGiver.has(cur) && !seen.has(cur)) {
        seen.add(cur)
        const r = byGiver.get(cur)
        order.push({ giver: { name: r.gname, avatar: r.gavatar }, receiver: { name: r.rname, avatar: r.ravatar } })
        cur = r.receiver_id
      }
    }
    res.json(order)
  })

  // ---------- чаты ----------
  const THREADS = ['recipient', 'santa', 'group']
  // Пара для треда с точки зрения спрашивающего: recipient — я даритель, santa — я получатель
  const pairOf = (gid, uid, thread) =>
    db
      .prepare(
        `select giver_id, receiver_id from assignments where group_id = ? and ${thread === 'recipient' ? 'giver_id' : 'receiver_id'} = ?`,
      )
      .get(gid, uid)
  const isMine = (m, thread, uid) =>
    thread === 'group'
      ? m.sender_id === uid
      : thread === 'recipient'
        ? m.direction === 'to_receiver'
        : m.direction === 'to_santa'
  const messageOut = (m, thread, uid) => ({
    id: m.id,
    text: m.body,
    kind: m.kind,
    mine: isMine(m, thread, uid),
    createdAt: iso(m.created_at),
    // В переписке пары никогда нет имени и id Санты
    author:
      thread === 'group'
        ? { name: m.author_name ?? 'Удалённый участник', avatar: m.author_avatar ?? 'snowflake' }
        : null,
  })
  const convWhere = (thread) => (thread === 'group' ? 'giver_id is null' : 'giver_id = @giver')
  const lastReadOf = (uid, gid, thread) =>
    db.prepare('select last_id from chat_reads where user_id = ? and group_id = ? and thread = ?').get(uid, gid, thread)
      ?.last_id ?? 0
  function unreadOf(uid, gid, thread, giver) {
    const rows = q(
      `select id, sender_id, direction from messages where group_id = @gid and ${convWhere(thread)} and id > @last`,
    ).all({ gid, giver, last: lastReadOf(uid, gid, thread) })
    return rows.filter((m) => !isMine(m, thread, uid)).length
  }

  app.get('/api/chats', auth, (req, res) => {
    const uid = req.user.id
    const groups = db
      .prepare(
        'select g.* from groups g join memberships m on m.group_id = g.id and m.user_id = ? order by m.joined_at desc',
      )
      .all(uid)
    const out = []
    for (const g of groups) {
      const threads = []
      if (g.status === 'drawn') {
        const asSanta = pairOf(g.id, uid, 'santa')
        if (asSanta) threads.push({ thread: 'santa', giver: asSanta.giver_id, title: 'Тайный Санта', avatar: 'santa' })
        const asGiver = pairOf(g.id, uid, 'recipient')
        if (asGiver) {
          const r = db.prepare('select name, avatar from users where id = ?').get(asGiver.receiver_id)
          threads.push({ thread: 'recipient', giver: uid, title: r.name, avatar: r.avatar })
        }
      }
      threads.push({ thread: 'group', giver: null, title: g.name, avatar: g.cover || 'tree' })
      for (const t of threads) {
        const last = q(
          `select body, kind, created_at from messages where group_id = @gid and ${convWhere(t.thread)} order by id desc limit 1`,
        ).get({ gid: g.id, giver: t.giver })
        out.push({
          groupId: g.id,
          groupName: g.name,
          thread: t.thread,
          title: t.title,
          avatar: t.avatar,
          lastText: last ? (last.kind === 'sticker' ? 'Стикер' : last.body) : null,
          lastAt: last ? iso(last.created_at) : null,
          unread: unreadOf(uid, g.id, t.thread, t.giver),
        })
      }
    }
    // свежие сверху, чаты без сообщений в конце
    out.sort((a, b) => (b.lastAt || '').localeCompare(a.lastAt || ''))
    res.json(out)
  })

  // Доступ к треду. Старый фронт ходит сюда только за thread=group, recipient/santa без заголовка уходят в старый обработчик
  function threadAccess(req, res, next) {
    const thread = req.params.thread
    if (!THREADS.includes(thread)) return bad(res, 'Неизвестный чат', 400, { field: 'thread' })
    const g = req.group
    if (thread === 'group') {
      req.chat = { thread, giver: null, peer: { name: g.name, avatar: g.cover || 'tree' }, other: null }
      return next()
    }
    if (g.status !== 'drawn') return bad(res, 'Чат пары откроется после жеребьёвки', 409)
    const pair = pairOf(g.id, req.user.id, thread)
    if (!pair) return bad(res, 'Чат недоступен', 404)
    const peer =
      thread === 'recipient'
        ? db.prepare('select name, avatar from users where id = ?').get(pair.receiver_id)
        : { name: 'Тайный Санта', avatar: 'santa' }
    req.chat = {
      thread,
      giver: pair.giver_id,
      peer: { name: peer.name, avatar: peer.avatar },
      other: thread === 'recipient' ? pair.receiver_id : pair.giver_id,
    }
    next()
  }
  const onlySpec = (req, res, next) => (isV4(req) || req.params.thread === 'group' ? next() : next('route'))
  const selectMessages = (where) =>
    `select m.id, m.sender_id, m.direction, m.kind, m.body, m.created_at, u.name as author_name, u.avatar as author_avatar
     from messages m left join users u on u.id = m.sender_id
     where m.group_id = @gid and m.${where}`

  app.get('/api/groups/:id/chats/:thread', auth, onlySpec, groupAccess, threadAccess, (req, res) => {
    const { thread, giver, peer } = req.chat
    const g = req.group
    const uid = req.user.id
    const after = Number(req.query.after)
    const params = { gid: g.id, giver, after: Number.isSafeInteger(after) ? after : 0 }
    const rows =
      Number.isSafeInteger(after) && after > 0
        ? q(selectMessages(convWhere(thread)) + ' and m.id > @after order by m.id limit 200').all(params)
        : q(selectMessages(convWhere(thread)) + ' order by m.id desc limit 50')
            .all(params)
            .reverse()
    // Чтение чата обнуляет unread
    const maxId =
      q(`select max(id) as id from messages where group_id = @gid and ${convWhere(thread)}`).get(params).id ?? 0
    db.prepare(
      `insert into chat_reads (user_id, group_id, thread, last_id) values (?,?,?,?)
       on conflict (user_id, group_id, thread) do update set last_id = max(last_id, excluded.last_id)`,
    ).run(uid, g.id, thread, maxId)
    const me = db
      .prepare('select purchased, received from memberships where group_id = ? and user_id = ?')
      .get(g.id, uid)
    res.json({
      peer,
      canWrite: true,
      myStatus: thread === 'group' ? null : { purchased: !!me.purchased, received: !!me.received },
      messages: rows.map((m) => messageOut(m, thread, uid)),
    })
  })

  const lastSent = new Map()
  app.post('/api/groups/:id/chats/:thread', auth, onlySpec, groupAccess, threadAccess, (req, res) => {
    const { thread, giver, other } = req.chat
    const g = req.group
    const uid = req.user.id
    const b = req.body || {}
    const kind = b.kind ?? 'text'
    if (!['text', 'sticker'].includes(kind)) return bad(res, 'kind: text или sticker', 400, { field: 'kind' })
    if (typeof b.text !== 'string' || !b.text.trim() || b.text.length > 1000)
      return bad(res, 'Сообщение: от 1 до 1000 символов', 400, { field: 'text' })
    if (kind === 'sticker' && !/^[A-Za-z0-9_-]{1,32}$/.test(b.text))
      return bad(res, 'Неверный код стикера', 400, { field: 'text' })
    const now = Date.now()
    if (now - (lastSent.get(uid) || 0) < 1000) return bad(res, 'Не так быстро', 429, { details: { retryAfter: 1 } })
    lastSent.set(uid, now)
    const id = db.transaction(() => {
      const info =
        thread === 'group'
          ? db
              .prepare('insert into messages (group_id, giver_id, sender_id, kind, body) values (?,?,?,?,?)')
              .run(g.id, null, uid, kind, b.text.trim())
          : db
              .prepare('insert into messages (group_id, giver_id, direction, kind, body) values (?,?,?,?,?)')
              .run(g.id, giver, thread === 'recipient' ? 'to_receiver' : 'to_santa', kind, b.text.trim())
      if (other) {
        // Второй стороне пары: не чаще раза в 5 минут на чат, без имени Санты
        const link = `/g/${g.id}/chat/${thread === 'recipient' ? 'santa' : 'recipient'}`
        const recent = db
          .prepare(
            `select 1 from notifications where user_id = ? and kind = 'new_message' and link = ?
             and created_at > datetime('now', '-5 minutes')`,
          )
          .get(other, link)
        if (!recent)
          notify(
            other,
            g.id,
            thread === 'recipient' ? 'Тайный Санта написал вам' : `${req.user.name} ответил(а) вам`,
            'new_message',
            link,
          )
      }
      chatChanged(g.id, thread === 'group' ? null : giver, 'new')
      return info.lastInsertRowid
    })()
    const m = db.prepare(selectMessages('id = @id')).get({ gid: g.id, id })
    res.status(201).json(messageOut(m, thread, uid))
  })

  // ---------- уведомления ----------
  const unreadCount = (uid) =>
    db.prepare('select count(*) as n from notifications where user_id = ? and seen = 0').get(uid).n

  app.get('/api/notifications', auth, (req, res) => {
    const items = db
      .prepare('select * from notifications where user_id = ? order by id desc limit 30')
      .all(req.user.id)
      .map((n) => ({
        id: n.id,
        kind: n.kind,
        text: n.body,
        groupId: n.group_id,
        link: n.link || (n.group_id ? '/g/' + n.group_id : '/'),
        createdAt: iso(n.created_at),
        read: !!n.seen,
      }))
    res.json({ unread: unreadCount(req.user.id), items })
  })

  app.post('/api/notifications/read', auth, (req, res) => {
    const ids = req.body?.ids
    if (ids !== undefined && (!Array.isArray(ids) || ids.some((x) => !Number.isSafeInteger(x))))
      return bad(res, 'ids: массив чисел', 400, { field: 'ids' })
    if (ids?.length) {
      const mark = db.prepare('update notifications set seen = 1 where user_id = ? and id = ?')
      db.transaction(() => ids.forEach((id) => mark.run(req.user.id, id)))()
    } else if (ids === undefined) db.prepare('update notifications set seen = 1 where user_id = ?').run(req.user.id)
    notificationsChanged(req.user.id)
    res.json({ ok: true, unread: unreadCount(req.user.id) })
  })
}
