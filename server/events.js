// Поток событий /api/events (SSE). Один процесс, подписчики хранятся в памяти.
// События только сигнализируют «есть новое» и не несут текста, имён и id людей:
// фронт по событию делает тот же запрос, что и при опросе. Опрос остаётся запасным вариантом.
//   message      { groupId, thread, change }  thread с точки зрения получателя: group | recipient | santa
//   notification { unread }
//   group        { groupId, status }
//   support      { change }  новое сообщение в чате поддержки (server/support.js)
import { randomBytes } from 'node:crypto'
import { db } from './db.js'

const clients = new Map() // userId -> Set<res>
const PING_MS = 25000

export const isOnline = (uid) => !!clients.get(uid)?.size
export const onlineCount = () => [...clients.values()].reduce((n, s) => n + s.size, 0)

export function subscribe(uid, req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // Прокси (Railway, nginx) не должны копить поток в буфере
    'X-Accel-Buffering': 'no',
  })
  res.write('retry: 3000\n: connected\n\n')
  let set = clients.get(uid)
  if (!set) clients.set(uid, (set = new Set()))
  set.add(res)
  const ping = setInterval(() => res.write(': ping\n\n'), PING_MS)
  ping.unref?.()
  req.on('close', () => {
    clearInterval(ping)
    set.delete(res)
    if (!set.size) clients.delete(uid)
  })
}

// Завершение процесса: закрыть все потоки, иначе server.close() ждёт их вечно.
// Браузер сам переподключится к новому деплою (retry: 3000)
export function closeAllStreams() {
  for (const set of clients.values()) for (const res of set) res.end()
  clients.clear()
}

export function publish(uids, event) {
  const line = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
  for (const uid of new Set([].concat(uids))) for (const res of clients.get(uid) || []) res.write(line)
}

// ---------- кому и что слать ----------
const membersOf = (gid) =>
  db
    .prepare('select user_id from memberships where group_id = ?')
    .all(gid)
    .map((r) => r.user_id)

// Что-то изменилось в чате: новое сообщение, удаление, реакция.
// Общий чат: всем участникам. Чат пары: дарителю thread recipient, получателю thread santa
export function chatChanged(gid, giverId, change = 'new') {
  if (giverId == null) return publish(membersOf(gid), { type: 'message', groupId: gid, thread: 'group', change })
  const a = db.prepare('select receiver_id from assignments where group_id = ? and giver_id = ?').get(gid, giverId)
  publish(giverId, { type: 'message', groupId: gid, thread: 'recipient', change })
  if (a) publish(a.receiver_id, { type: 'message', groupId: gid, thread: 'santa', change })
}

export function groupChanged(gid, extraUids = []) {
  const g = db.prepare('select status, revealed_at from groups where id = ?').get(gid)
  const status = !g ? 'deleted' : g.revealed_at ? 'revealed' : g.status
  publish([...membersOf(gid), ...extraUids], { type: 'group', groupId: gid, status })
}

export function notificationsChanged(uid) {
  const { n } = db.prepare('select count(*) as n from notifications where user_id = ? and seen = 0').get(uid)
  publish(uid, { type: 'notification', unread: n })
}

// ---------- вход в поток ----------
// EventSource не умеет заголовки. Чтобы постоянный токен не попадал в логи адресов,
// фронт сначала берёт одноразовый билет на минуту: POST /api/events/ticket, затем GET /api/events?ticket=…
// Вариант из спецификации ?token= тоже работает.
const tickets = new Map() // ticket -> { uid, exp }
export function issueTicket(uid) {
  const now = Date.now()
  for (const [k, t] of tickets) if (t.exp < now) tickets.delete(k)
  const ticket = randomBytes(18).toString('hex')
  tickets.set(ticket, { uid, exp: now + 60000 })
  return ticket
}
export function redeemTicket(ticket) {
  const t = tickets.get(ticket)
  tickets.delete(ticket)
  return t && t.exp >= Date.now() ? t.uid : null
}
