import './server/index.js'
import { call } from './server/fake-express.js'
import { db } from './server/db.js'
import assert from 'node:assert/strict'
assert.equal(
  call('post', '/api/register', '', {
    name: 'Mismatch',
    email: 'mismatch@test.invalid',
    password: '123456',
    confirmPassword: '654321',
  }).status,
  400,
)
assert.equal(
  call('post', '/api/register', '', { name: 'Missing', email: 'missing@test.invalid', password: '123456' }).status,
  400,
)
const users = Array.from(
    { length: 16 },
    (_, i) =>
      call('post', '/api/register', '', {
        name: 'Test ' + i,
        email: i + '@test.invalid',
        password: '123456',
        confirmPassword: '123456',
      }).data,
  ),
  T = users.map((x) => x.token)
assert(T.every(Boolean))
const g = call('post', '/api/groups', T[0], { name: 'Test', date: '2099-12-25' }).data,
  p = '/api/groups/' + g.id
for (const t of T.slice(1, 15)) assert.equal(call('post', '/api/groups/join', t, { code: g.code }).status, 200)
assert.equal(call('get', p, T[15]).status, 404)
assert.equal(call('post', p + '/draw', T[0]).status, 200)
const pairs = db.prepare('select * from assignments').all()
assert.equal(pairs.length, 15)
assert.equal(new Set(pairs.map((x) => x.receiver_id)).size, 15)
assert(pairs.every((x) => x.giver_id !== x.receiver_id))
assert(!('assignments' in call('get', p, T[0]).data))
assert.equal(call('post', p + '/chats/general', T[1], { body: 'hello' }).status, 200)
assert.equal(call('get', p + '/chats/general', T[0]).data[0].body, 'hello')
assert(call('get', '/api/notifications', T[1]).data.length)
assert.equal(call('post', '/api/notifications/read', T[1]).status, 200)
assert(call('get', '/api/notifications', T[1]).data.every((n) => n.seen))
assert.equal(call('patch', '/api/me', T[0], { avatar: 'data:image/svg+xml;base64,AAAA' }).status, 400)
const avatar = 'data:image/jpeg;base64,/9j/2Q=='
assert.equal(call('patch', '/api/me', T[0], { avatar }).status, 200)
assert.equal(call('get', '/api/me', T[0]).data.avatar, avatar)
assert.equal(call('patch', '/api/me', T[0], { avatar: 'tree' }).status, 200)
assert.equal(call('get', '/api/me', T[0]).data.avatar, 'tree')
assert.equal(call('patch', '/api/me', T[0], { wishNote: 'hello' }).status, 200)
// Свои категории вишлиста: обрезка пробелов и длины, без пустых и повторов, только строки
{
  const r = call('patch', '/api/me', T[0], {
    likes: ['books', '  Аниме  ', 'Аниме', '', 5, 'x'.repeat(60)],
    dislikes: ['Духи'],
  })
  assert.equal(r.status, 200)
  assert.deepEqual(r.data.likes, ['books', 'Аниме', 'x'.repeat(40)])
  assert.deepEqual(r.data.dislikes, ['Духи'])
  assert.equal(call('patch', '/api/me', T[0], { likes: [], dislikes: [] }).status, 200)
}
assert.equal(call('get', '/api/me', T[0]).data.wishNote, 'hello')
assert.equal(db.prepare('pragma integrity_check').get().integrity_check, 'ok')
assert.equal(db.prepare('pragma foreign_key_check').all().length, 0)
const notice = call('get', '/api/notifications', T[1]).data[0]
assert.equal(call('delete', '/api/notifications/' + notice.id, T[0]).status, 404)
assert.equal(call('patch', '/api/notifications/' + notice.id, T[0]).status, 404)
assert.equal(call('patch', '/api/notifications/' + notice.id, T[1]).status, 200)
assert.equal(call('delete', '/api/notifications/' + notice.id, T[1]).status, 200)
assert(!call('get', '/api/notifications', T[1]).data.some((n) => n.id === notice.id))
const mid = call('get', p + '/chats/general', T[1]).data[0].id
assert.equal(call('delete', p + '/chats/general/' + mid, T[2]).status, 404)
assert.equal(call('delete', p + '/chats/general/' + mid, T[1]).status, 200)
assert.equal(call('get', p + '/chats/general', T[0]).data.length, 0)
assert.equal(call('post', p + '/chats/recipient', T[1], { body: 'secret' }).status, 200)
const privateMid = call('get', p + '/chats/recipient', T[1]).data[0].id
assert.equal(call('delete', p + '/chats/general/' + privateMid, T[1]).status, 404)
assert.equal(call('delete', p + '/chats/recipient/' + privateMid, T[1]).status, 200)
console.log('PASS: notification ownership, deletion, own message deletion and private chat scope')
assert.equal(call('patch', p + '/exchange', T[0], { received: true }).status, 409)
assert.equal(call('patch', p + '/exchange', T[15], { received: true }).status, 404)
const pair = pairs[0],
  giver = T[users.findIndex((u) => u.user.id === pair.giver_id)],
  receiver = T[users.findIndex((u) => u.user.id === pair.receiver_id)]
// Открытка от Санты: пишет только даритель, получатель видит её только с дня вручения и без имени
{
  const notCards = () =>
    db
      .prepare("select count(*) n from notifications where user_id = ? and kind = 'card'")
      .get(users[T.indexOf(receiver)].user.id).n
  assert.equal(call('put', p + '/card', giver, { body: '' }).status, 400)
  assert.equal(call('put', p + '/card', giver, { body: 'x'.repeat(601) }).status, 400)
  assert.equal(call('put', p + '/card', T[15], { body: 'чужой' }).status, 404)
  const saved = call('put', p + '/card', giver, { body: '  С Новым годом!  ', design: 'tree' })
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.data, { body: 'С Новым годом!', design: 'tree' })
  assert.deepEqual(call('get', p, giver).data.myCard, { body: 'С Новым годом!', design: 'tree' })
  assert.equal(call('get', p, receiver).data.santaCard, null)
  assert.equal(call('put', p + '/card', giver, { body: 'С Новым годом, друг!', design: 'bogus' }).data.design, 'snow')
  assert.equal(notCards(), 0)
}
db.prepare("update groups set exchange_date='2020-01-01' where id=?").run(g.id)
{
  const notCards = () =>
    db
      .prepare("select count(*) n from notifications where user_id = ? and kind = 'card'")
      .get(users[T.indexOf(receiver)].user.id).n
  assert.deepEqual(call('get', p, receiver).data.santaCard, {
    body: 'С Новым годом, друг!',
    design: 'snow',
    from: null,
  })
  // Планировщик в день вручения присылает уведомление один раз, без имени Санты
  const { tick } = await import('./server/scheduler.js')
  tick(new Date('2026-12-06T07:00:00Z'))
  tick(new Date('2026-12-06T08:00:00Z'))
  assert.equal(notCards(), 1)
  const giverName = users.find((u) => u.user.id === pair.giver_id).user.name
  assert(
    !db
      .prepare("select body from notifications where user_id = ? and kind = 'card'")
      .get(users[T.indexOf(receiver)].user.id)
      .body.includes(giverName),
  )
  // Другие участники открытку не видят
  const other = T[users.findIndex((u) => u.user.id !== pair.giver_id && u.user.id !== pair.receiver_id)]
  assert.equal(call('get', p, other).data.santaCard?.body === 'С Новым годом, друг!', false)
}
assert.equal(call('get', p, receiver).data.santa, null)
assert.equal(call('patch', p + '/exchange', receiver, { received: true }).status, 200)
assert.equal(call('get', p, receiver).data.santa, null)
assert.equal(call('patch', p + '/exchange', giver, { revealConsent: true }).status, 200)
assert.equal(call('get', p, receiver).data.santa.name, users.find((u) => u.user.id === pair.giver_id).user.name)
assert.equal(call('get', p, receiver).data.santaCard.from, users.find((u) => u.user.id === pair.giver_id).user.name)
assert.equal(call('get', p, receiver).data.receivedCount, 1)
assert.equal(call('patch', p + '/exchange', giver, { revealConsent: false }).status, 200)
assert.equal(call('get', p, receiver).data.santa, null)
assert.equal(call('get', p, receiver).data.santaCard.from, null)
console.log('PASS: exchange date gate, consent, progress, outsider denial, Santa card')
// Реакции: переключение, счётчик и mine без user_id, границы чатов, каскад при удалении сообщения
assert.equal(call('post', p + '/chats/general', T[1], { body: 'react me' }).status, 200)
const rmid = call('get', p + '/chats/general', T[1]).data.at(-1).id
const react = (tok, kind, id, emoji) => call('post', p + '/chats/' + kind + '/' + id + '/reactions', tok, { emoji })
assert.equal(react(T[2], 'general', rmid, '🔥').status, 400)
assert.equal(react(T[15], 'general', rmid, '👍').status, 404)
assert.deepEqual(react(T[2], 'general', rmid, '👍').data.reactions, [{ emoji: '👍', count: 1, mine: true }])
react(T[3], 'general', rmid, '👍')
react(T[3], 'general', rmid, '❤️')
const seen = call('get', p + '/chats/general', T[1]).data.at(-1).reactions
assert.deepEqual(seen, [
  { emoji: '👍', count: 2, mine: false },
  { emoji: '❤️', count: 1, mine: false },
])
assert.deepEqual(react(T[2], 'general', rmid, '👍').data.reactions, [
  { emoji: '👍', count: 1, mine: false },
  { emoji: '❤️', count: 1, mine: false },
])
assert.equal(call('post', p + '/chats/santa', receiver, { body: 'спасибо, Санта' }).status, 200)
const pmid = call('get', p + '/chats/santa', receiver).data.at(-1).id
assert.equal(react(giver, 'general', pmid, '🎁').status, 404)
assert.equal(react(T[15], 'recipient', pmid, '🎁').status, 404)
assert.equal(react(giver, 'recipient', pmid, '🎁').status, 200)
const pr = call('get', p + '/chats/santa', receiver).data.at(-1).reactions
assert.deepEqual(pr, [{ emoji: '🎁', count: 1, mine: false }])
assert.deepEqual(Object.keys(pr[0]).sort(), ['count', 'emoji', 'mine'])
assert.equal(call('delete', p + '/chats/general/' + rmid, T[1]).status, 200)
assert.equal(db.prepare('select count(*) as n from message_reactions where message_id = ?').get(rmid).n, 0)
console.log('PASS: reactions toggle, counts without user ids, chat scope, cascade on delete')
// Поддержка: при заданном боте и упавшем Telegram обращение всё равно сохраняется и форма получает 200
{
  const realFetch = globalThis.fetch
  const errLog = console.error
  let tgCalls = 0
  console.error = () => {}
  globalThis.fetch = async () => {
    tgCalls++
    throw new TypeError('fetch failed')
  }
  process.env.TELEGRAM_BOT_TOKEN = 'test-token'
  process.env.SUPPORT_CHAT_ID = '-1'
  const r = call('post', '/api/support', T[1], { body: 'Помогите', page: 'https://x/support' })
  assert.equal(r.status, 200)
  assert(r.data.id)
  await new Promise((res) => setTimeout(res, 20))
  assert.equal(tgCalls, 1)
  assert.equal(call('get', '/api/support', T[1]).data[0].body, 'Помогите')
  delete process.env.TELEGRAM_BOT_TOKEN
  delete process.env.SUPPORT_CHAT_ID
  globalThis.fetch = realFetch
  console.error = errLog
  console.log('PASS: support ticket saved and forwarded, Telegram failure does not break the form')
}
{
  // Чат поддержки: сообщение уходит в группу, Reply из группы возвращается пользователю
  const { handleUpdate } = await import('./server/support.js')
  const realFetch = globalThis.fetch
  const calls = []
  let nextId = 500
  globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body)
    calls.push({ method: url.split('/').pop(), body })
    return { ok: true, json: async () => ({ ok: true, result: { message_id: nextId++ } }) }
  }
  process.env.TELEGRAM_BOT_TOKEN = 'test-token'
  process.env.SUPPORT_CHAT_ID = '-100777'
  const uid = users[2].user.id
  const sent = call('post', '/api/support/messages', T[2], { body: 'Не открывается группа <b>', page: 'https://x/g/1' })
  assert.equal(sent.status, 201)
  assert.equal(sent.data.mine, true)
  await new Promise((res) => setTimeout(res, 20))
  const fwd = calls.find((c) => c.method === 'sendMessage')
  assert.equal(fwd.body.chat_id, '-100777')
  assert.match(fwd.body.text, new RegExp('#u' + uid))
  assert.match(fwd.body.text, /Не открывается группа &lt;b&gt;/)
  assert.match(fwd.body.text, /Reply/)
  // Второе сообщение подряд без страницы и подсказки
  call('post', '/api/support/messages', T[2], { body: 'И ещё' })
  await new Promise((res) => setTimeout(res, 20))
  assert.doesNotMatch(calls.filter((c) => c.method === 'sendMessage')[1].body.text, /Reply/)
  const chat = { id: -100777, type: 'supergroup' }
  const staff = { id: 9, is_bot: false, first_name: 'Ди' }
  // Reply на пересланное сообщение (message_id 500)
  assert.equal(
    await handleUpdate({
      update_id: 1,
      message: { message_id: 900, chat, from: staff, text: 'Уже чиним', reply_to_message: { message_id: 500 } },
    }),
    'delivered',
  )
  // Reply на ответ команды тоже доходит, как и Reply на текст с меткой #u
  assert.equal(
    await handleUpdate({
      update_id: 2,
      message: { message_id: 901, chat, from: staff, text: 'Готово', reply_to_message: { message_id: 900 } },
    }),
    'delivered',
  )
  assert.equal(
    await handleUpdate({
      update_id: 3,
      message: {
        message_id: 902,
        chat,
        from: staff,
        text: 'Ещё',
        reply_to_message: { message_id: 1, text: `Х\n#u${uid} · …` },
      },
    }),
    'delivered',
  )
  // Чужой чат, сообщение без Reply, неизвестный адресат, бот, фото без подписи
  assert.equal(
    await handleUpdate({
      message: { message_id: 1, chat: { id: 5 }, from: staff, text: 'x', reply_to_message: { message_id: 500 } },
    }),
    'skip',
  )
  assert.equal(await handleUpdate({ message: { message_id: 2, chat, from: staff, text: 'просто болтаем' } }), 'skip')
  assert.equal(
    await handleUpdate({
      message: { message_id: 3, chat, from: staff, text: 'x', reply_to_message: { message_id: 4242 } },
    }),
    'unknown',
  )
  assert.equal(
    await handleUpdate({
      message: { message_id: 4, chat, from: { is_bot: true }, text: 'x', reply_to_message: { message_id: 500 } },
    }),
    'skip',
  )
  assert.equal(
    await handleUpdate({
      message: { message_id: 5, chat, from: staff, photo: [{}], reply_to_message: { message_id: 500 } },
    }),
    'no-text',
  )
  assert(calls.some((c) => c.method === 'setMessageReaction' && c.body.message_id === 900))
  // Пользователь видит переписку и уведомление; открыл чат — уведомления прочитаны
  const n = db.prepare("select * from notifications where user_id = ? and kind = 'support'").all(uid)
  assert.equal(n.length, 3)
  assert.equal(n[0].link, '/support')
  assert.match(n[0].body, /^Поддержка ответила: Уже чиним/)
  const hist = call('get', '/api/support/messages', T[2]).data
  assert.deepEqual(
    hist.map((m) => [m.body, m.fromSupport]),
    [
      ['Не открывается группа <b>', false],
      ['И ещё', false],
      ['Уже чиним', true],
      ['Готово', true],
      ['Ещё', true],
    ],
  )
  assert(!JSON.stringify(hist).includes('Ди'))
  assert.equal(
    db.prepare("select count(*) as c from notifications where user_id = ? and kind = 'support' and seen = 0").get(uid)
      .c,
    0,
  )
  // Другой пользователь чужую переписку не видит; лимит частоты
  assert.equal(call('get', '/api/support/messages', T[3]).data.length, 0)
  assert.equal(call('post', '/api/support/messages', T[3], { body: '' }).status, 400)
  for (let i = 0; i < 10; i++) call('post', '/api/support/messages', T[4], { body: 'спам ' + i })
  assert.equal(call('post', '/api/support/messages', T[4], { body: 'ещё' }).status, 429)
  await new Promise((res) => setTimeout(res, 20))
  delete process.env.TELEGRAM_BOT_TOKEN
  delete process.env.SUPPORT_CHAT_ID
  globalThis.fetch = realFetch
  console.log('PASS: support chat forwards to Telegram, Reply comes back with a notification, anonymity of staff names')
}
// Merged routes, with the existing fake Express harness and a temporary SQLite database.
assert.equal(call('post', '/api/groups', T[0], { name: 'Corporate', corporate: true, capacity: 200 }).status, 403)
assert.equal(call('post', '/api/business/demo', T[0]).status, 200)
assert.equal(call('post', '/api/groups', T[0], { name: 'Corporate', corporate: true, capacity: 201 }).status, 400)
assert.equal(call('post', '/api/groups', T[0], { name: 'Corporate', corporate: true, capacity: 50 }).status, 400)
// Обычная группа: лимит 50, присланный capacity игнорируется
{
  const plain = call('post', '/api/groups', T[0], { name: 'Plain', capacity: 120 }).data
  assert.equal(plain.capacity, 50)
  assert.equal(call('delete', '/api/groups/' + plain.id, T[0]).status, 200)
}
const corp = call('post', '/api/groups', T[0], { name: 'Corporate', corporate: true, capacity: 200 }).data
assert.equal(corp.capacity, 200)
assert.equal(corp.corporate, true)
const c = call('post', '/api/collections', T[0], { name: 'Birthday', target: 100, event_date: '2099-12-25' }).data
const cp = '/api/collections/' + c.id
const code = call('get', cp, T[0]).data.code
assert.equal(call('post', '/api/collections/join', T[1], { code }).status, 200)
assert.equal(call('post', '/api/collections/join', T[2], { code }).status, 200)
const people = call('get', cp, T[0]).data.people
assert.equal(
  people.reduce((a, x) => a + x.amount, 0),
  100,
)
assert.equal(call('get', cp, T[15]).status, 404)
assert.equal(call('patch', cp + '/contribution', T[1], { userId: users[1].user.id, state: 'pending' }).status, 200)
assert.equal(call('patch', cp + '/contribution', T[2], { userId: users[1].user.id, state: 'confirmed' }).status, 403)
assert.equal(call('patch', cp + '/contribution', T[0], { userId: users[1].user.id, state: 'confirmed' }).status, 200)
assert.equal(call('patch', cp + '/close', T[0]).status, 400)
assert.equal(call('get', p + '/moments', T[15]).status, 404)
assert.equal(call('post', p + '/moments', T[1], { body: 'Thanks' }).status, 200)
const post = call('get', p + '/moments', T[0]).data[0]
assert.equal(call('delete', p + '/moments/' + post.id, T[2]).status, 403)
assert.equal(call('put', p + '/moments/' + post.id + '/reaction', T[2], { kind: 0, active: true }).status, 200)
assert.equal(call('post', p + '/moments/' + post.id + '/comments', T[2], { body: 'Nice' }).status, 200)
assert.equal(call('get', p + '/moments', T[0]).data[0].reactions[0].count, 1)
// Фото не уходит в ленту, а отдаётся отдельным запросом
{
  const png = 'data:image/png;base64,' + Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]).toString('base64')
  assert.equal(call('post', p + '/moments', T[1], { body: 'С фото', photo: png }).status, 200)
  const withPhoto = call('get', p + '/moments', T[0]).data[0]
  assert.equal(withPhoto.hasPhoto, true)
  assert(!('photo' in withPhoto))
  assert.equal(call('get', p + '/moments/' + withPhoto.id + '/photo', T[2]).data.photo, png)
  assert.equal(call('get', p + '/moments/' + withPhoto.id + '/photo', T[15]).status, 404)
  assert.equal(call('get', p + '/moments/' + post.id + '/photo', T[0]).status, 404)
}
assert.equal(call('post', p + '/reveal', T[0], { force: true }).status, 409)
for (const t of T.slice(0, 15))
  assert.equal(call('patch', p + '/exchange', t, { groupRevealConsent: true }).status, 200)
assert.equal(call('post', p + '/reveal', T[0]).status, 200)
assert.equal(call('get', p + '/reveal', T[15]).status, 404)
assert.equal(call('get', p + '/reveal', T[0]).data.length, 15)
assert.equal(db.prepare('pragma integrity_check').get().integrity_check, 'ok')
assert.equal(db.prepare('pragma foreign_key_check').all().length, 0)
console.log('PASS: business cap and entitlement, contributions, memories and unanimous group reveal')
// Corporate roster, voluntary exit, organizer deletion and account lifecycle.
const rp = '/api/groups/' + corp.id
const rows = Array.from({ length: 55 }, (_, i) => ({ name: 'Employee ' + i, email: `employee${i}@test.invalid` }))
rows[0] = { name: 'Test 1', email: '1@test.invalid' }
assert.equal(call('get', rp + '/import', T[1]).status, 404)
assert.equal(call('post', rp + '/import', T[0], { rows }).status, 200)
assert.equal(call('get', rp + '/import', T[0]).data.length, 55)
assert.equal(
  call('post', rp + '/import', T[0], { rows: [{ name: 'Updated', email: '1@TEST.INVALID' }] }).data.length,
  55,
)
assert.equal(call('post', rp + '/import', T[0], { rows: [{ name: 'Invalid', email: 'no' }] }).status, 400)
assert.equal(
  call('post', rp + '/import', T[0], {
    rows: Array.from({ length: 200 }, (_, i) => ({ name: 'Overflow', email: `over${i}@test.invalid` })),
  }).status,
  409,
)
assert.equal(call('get', rp + '/import', T[0]).data.length, 55)
assert.equal(call('post', '/api/groups/join', T[1], { code: corp.code }).status, 200)
assert.equal(call('get', rp + '/import', T[0]).data.find((r) => r.email === '1@test.invalid').joined, true)
assert.equal(call('get', rp + '/import', T[1]).status, 403)
assert.equal(call('post', rp + '/import', T[1], { rows }).status, 403)
assert.equal(call('post', rp + '/import', T[0], { rows: [{ name: 'Test 2', email: '2@test.invalid' }] }).status, 200)
assert.equal(call('post', '/api/groups/join', T[2], { code: corp.code }).status, 200)
const pending = call('get', rp + '/import', T[0]).data.find((r) => !r.joined)
assert.equal(call('delete', rp + '/import/' + pending.id, T[1]).status, 403)
assert.equal(call('delete', rp + '/import/' + pending.id, T[0]).status, 200)
assert.equal(call('delete', rp, T[1]).status, 403)
assert.equal(call('get', rp, T[0]).data.members, 3)
assert.equal(call('post', rp + '/draw', T[0]).status, 200)
assert.equal(call('post', rp + '/import', T[0], { rows }).status, 409)
assert.equal(call('post', rp + '/chats/recipient', T[1], { body: 'private previous draw' }).status, 200)
assert.equal(call('post', rp + '/chats/general', T[1], { body: 'keep common history' }).status, 200)
assert.equal(call('patch', rp + '/progress', T[1], { purchased: true }).status, 200)
assert.equal(call('post', rp + '/leave', T[15]).status, 404)
// После жеребьёвки выйти нельзя (решение Di): уход сломал бы пары. Организатор перезапускает без участника
assert.equal(call('post', rp + '/leave', T[1]).status, 409)
assert.equal(call('get', rp, T[0]).data.status, 'drawn')
assert.equal(call('post', rp + '/reset', T[0]).status, 200)
assert.equal(call('post', rp + '/leave', T[1]).status, 200)
assert.equal(call('get', rp, T[1]).status, 404)
assert.equal(call('get', rp + '/chats/general', T[1]).status, 404)
assert.equal(call('get', rp, T[0]).data.status, 'open')
assert.equal(call('get', rp, T[0]).data.members, 2)
assert.equal(call('get', rp, T[0]).data.progress, 0)
assert.equal(db.prepare('select count(*) n from assignments where group_id=?').get(corp.id).n, 0)
assert.equal(db.prepare('select count(*) n from messages where group_id=? and giver_id is not null').get(corp.id).n, 0)
assert.equal(call('get', rp + '/chats/general', T[0]).data.length, 1)
assert.equal(call('post', '/api/groups/join', T[1], { code: corp.code }).status, 200)
assert.equal(call('post', rp + '/draw', T[0]).status, 200)
assert.equal(call('post', rp + '/leave', T[0]).status, 409)
assert.equal(call('post', rp + '/reset', T[0]).status, 200)
assert.equal(call('post', rp + '/leave', T[0]).status, 200)
assert.equal(call('get', rp, T[0]).status, 404)
const newOwner = [T[1], T[2]].find((t) => call('get', rp, t).data.isOrganizer)
assert(newOwner)
assert.equal(call('get', rp, newOwner).data.status, 'open')
assert.equal(call('delete', rp, T[0]).status, 404)
assert.equal(call('delete', rp, newOwner).status, 200)
assert.equal(call('get', rp, T[1]).status, 404)
assert.equal(db.prepare('select count(*) n from corporate_invites where group_id=?').get(corp.id).n, 0)
// Exercise actual 50-person corporate membership, not only imported roster length.
const big = call('post', '/api/groups', T[0], {
  name: 'Corporate 51',
  corporate: true,
  capacity: 51,
  date: '2099-12-25',
}).data
const bp = '/api/groups/' + big.id
const bigRows = Array.from({ length: 50 }, (_, i) => ({ name: 'Staff ' + i, email: `staff${i}@example.invalid` }))
assert.equal(call('post', bp + '/import', T[0], { rows: bigRows }).status, 200)
assert.equal(call('post', '/api/groups/join', T[15], { code: big.code }).status, 409)
for (const row of bigRows) {
  const employee = call('post', '/api/register', '', {
    ...row,
    password: 'test-password',
    confirmPassword: 'test-password',
  }).data
  assert(employee.token)
  assert.equal(call('post', '/api/groups/join', employee.token, { code: big.code }).status, 200)
}
assert.equal(call('get', bp, T[0]).data.members, 51)
assert.equal(call('get', bp + '/import', T[0]).data.filter((r) => r.joined).length, 50)
assert.equal(call('post', bp + '/draw', T[0]).status, 200)
const bigPairs = db.prepare('select * from assignments where group_id=?').all(big.id)
assert.equal(bigPairs.length, 51)
assert.equal(new Set(bigPairs.map((x) => x.receiver_id)).size, 51)
assert(bigPairs.every((x) => x.giver_id !== x.receiver_id))
assert(!('assignments' in call('get', bp, T[0]).data))
assert.equal(call('delete', bp, T[0]).status, 200)
const solo = call('post', '/api/groups', T[0], { name: 'Solo' }).data
assert.equal(call('post', '/api/groups/' + solo.id + '/leave', T[0]).status, 200)
assert.equal(db.prepare('select count(*) n from groups where id=?').get(solo.id).n, 0)
console.log('PASS: 51 real registered members, reserved seats, full corporate draw, group and empty-room deletion')
// Удаление аккаунта: после жеребьёвки нельзя (решение Di), до неё роль организатора переходит другому
const g2 = call('post', '/api/groups', T[1], { name: 'Account deletion', date: '2099-12-25' }).data
const p2 = '/api/groups/' + g2.id
for (const t of [T[2], T[3], T[4]]) assert.equal(call('post', '/api/groups/join', t, { code: g2.code }).status, 200)
assert.equal(call('post', p2 + '/draw', T[1]).status, 200)
assert.equal(call('delete', '/api/me', T[1]).status, 409)
assert.equal(call('post', p2 + '/reset', T[1]).status, 200)
const fresh = call('post', '/api/register', '', {
  name: 'Leaver',
  email: 'leaver@example.invalid',
  password: 'test-password',
  confirmPassword: 'test-password',
}).data
const g3 = call('post', '/api/groups', fresh.token, { name: 'Owner leaves', date: '2099-12-25' }).data
const p3 = '/api/groups/' + g3.id
for (const t of [T[2], T[3], T[4]]) assert.equal(call('post', '/api/groups/join', t, { code: g3.code }).status, 200)
assert.equal(call('delete', '/api/me', fresh.token).status, 200)
assert.equal(call('get', '/api/me', fresh.token).status, 401)
assert.equal(call('get', p3, T[2]).data.members, 3)
assert.equal([T[2], T[3], T[4]].filter((t) => call('get', p3, t).data.isOrganizer).length, 1)
assert.equal(
  call(
    'post',
    p3 + '/draw',
    [T[2], T[3], T[4]].find((t) => call('get', p3, t).data.isOrganizer),
  ).status,
  200,
)
assert.equal(db.prepare('pragma integrity_check').get().integrity_check, 'ok')
assert.equal(db.prepare('pragma foreign_key_check').all().length, 0)
console.log(
  'PASS: corporate roster (55 entries), permissions, validation, duplicate handling, capacity, join status; no leave or account deletion after the draw, role transfer, group deletion, account deletion before the draw',
)
{
  // Регистрация с кодом из письма, телефон без дублей
  const realFetch = globalThis.fetch
  const tick = () => new Promise((r) => setTimeout(r, 30))
  const mails = []
  globalThis.fetch = async (url, opts) => {
    mails.push({ url, body: JSON.parse(opts.body), auth: opts.headers.Authorization })
    return { ok: true, json: async () => ({ id: 'm1' }) }
  }
  process.env.RESEND_API_KEY = 're_test'
  process.env.MAIL_FROM = 'Gifto <no-reply@gifto.test>'
  const form = {
    name: 'Код',
    email: 'Code@test.invalid',
    phone: '8 (701) 123-45-67',
    password: '123456',
    confirmPassword: '123456',
  }
  const r = call('post', '/api/register', '', form)
  await tick()
  assert.deepEqual(r.data, { pending: true, email: 'Code@test.invalid' })
  assert.equal(mails[0].url, 'https://api.resend.com/emails')
  assert.equal(mails[0].auth, 'Bearer re_test')
  assert.deepEqual(mails[0].body.to, ['Code@test.invalid'])
  const code = mails[0].body.text.match(/\d{6}/)[0]
  assert(!db.prepare('select 1 from users where email = ?').get('code@test.invalid'))
  const again = call('post', '/api/register', '', form)
  await tick()
  assert.equal(again.status, 429)
  const wrong = String((Number(code) + 1) % 1000000).padStart(6, '0')
  assert.equal(call('post', '/api/register/confirm', '', { email: 'code@test.invalid', code: wrong }).status, 400)
  const ok = call('post', '/api/register/confirm', '', { email: 'code@test.invalid', code })
  assert.equal(ok.status, 200)
  assert.equal(ok.data.user.emailVerified, true)
  assert.equal(ok.data.user.phoneVerified, false)
  assert.equal(call('post', '/api/register/confirm', '', { email: 'code@test.invalid', code }).status, 410)
  // Тот же номер в другом формате занят; кривой номер не принимаем
  const dup = call('post', '/api/register', '', { ...form, email: 'dup@test.invalid', phone: '+7 701 1234567' })
  assert.equal(dup.status, 409)
  assert.equal(dup.data.field, 'phone')
  assert.equal(call('post', '/api/register', '', { ...form, email: 'bad@test.invalid', phone: '12' }).status, 400)
  assert.equal(call('patch', '/api/me', T[7], { phone: '87011234567' }).status, 409)
  delete process.env.RESEND_API_KEY
  delete process.env.MAIL_FROM

  // Вход через Google и Telegram: редирект, обмен кода на id_token, подпись по JWKS
  const crypto = await import('node:crypto')
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }
  const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url')
  const idToken = (claims, key = privateKey) => {
    const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }) + '.' + b64(claims)
    return head + '.' + crypto.sign('sha256', Buffer.from(head), key).toString('base64url')
  }
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: 'gid.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'gsecret',
  })
  let nextClaims, tokenReq
  globalThis.fetch = async (url, opts = {}) => {
    if (/certs|jwks/.test(url)) return { ok: true, json: async () => ({ keys: [jwk] }) }
    tokenReq = { url, body: new URLSearchParams(String(opts.body)), auth: opts.headers?.Authorization }
    return { ok: true, json: async () => ({ id_token: nextClaims }) }
  }
  const now = Math.floor(Date.now() / 1000)
  async function signIn(provider, claims, extra = {}) {
    const start = call('get', `/api/auth/${provider}/start`, '', extra)
    assert.equal(start.status, 302)
    const q = new URL(start.redirect()).searchParams
    assert.equal(q.get('code_challenge_method'), 'S256')
    assert.equal(q.get('redirect_uri'), `http://gifto.test/api/auth/${provider}/callback`)
    nextClaims = typeof claims === 'function' ? claims(q) : idToken({ ...claims, nonce: q.get('nonce') })
    const cb = call('get', `/api/auth/${provider}/callback`, '', { code: 'abc', state: q.get('state') })
    await tick()
    return { to: cb.redirect(), state: q.get('state') }
  }
  const login = (to) => {
    const c = new URLSearchParams(to.split('#')[1]).get('login')
    return call('post', '/api/auth/exchange', '', { code: c })
  }
  const health = call('get', '/api/health', '').data
  assert.deepEqual(health.auth, {
    google: true,
    telegram: false,
    telegramBot: null,
    telegramBotId: null,
    emailCode: false,
  })
  // Google с почтой существующего аккаунта: входим в него и привязываем
  const g = await signIn('google', {
    iss: 'https://accounts.google.com',
    aud: 'gid.apps.googleusercontent.com',
    sub: 'g-1',
    email: '5@test.invalid',
    email_verified: true,
    name: 'Test 5',
    exp: now + 600,
  })
  assert.match(g.to, /^\/auth#login=/)
  assert.equal(tokenReq.body.get('client_secret'), 'gsecret')
  assert(tokenReq.body.get('code_verifier'))
  const gl = login(g.to)
  assert.equal(gl.data.user.id, users[5].user.id)
  assert.equal(gl.data.user.googleLinked, true)
  assert.equal(login(g.to).status, 401) // код входа одноразовый
  // Повтор state не проходит
  const quiet = console.error
  console.error = () => {}
  const replay = call('get', '/api/auth/google/callback', '', { code: 'abc', state: g.state })
  await tick()
  console.error = quiet
  assert.match(replay.redirect(), /authError/)
  // Google: неверная подпись, чужой aud, истёкший токен, чужой nonce
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  const gBase = {
    iss: 'https://accounts.google.com',
    aud: 'gid.apps.googleusercontent.com',
    sub: 'g-2',
    email: '9@test.invalid',
    email_verified: true,
  }
  for (const bad of [
    (q) => idToken({ ...gBase, exp: now + 600, nonce: q.get('nonce') }, other),
    (q) => idToken({ ...gBase, aud: 'other', exp: now + 600, nonce: q.get('nonce') }),
    (q) => idToken({ ...gBase, exp: now - 600, nonce: q.get('nonce') }),
    () => idToken({ ...gBase, exp: now + 600, nonce: 'other' }),
  ]) {
    const errLog = console.error
    console.error = () => {}
    const res = await signIn('google', bad)
    console.error = errLog
    assert.match(res.to, /authError/)
  }

  // Telegram Login Widget: подпись токеном бота
  const { verifyTelegramWidget, loadBotInfo, handlePrivateMessage } = await import('./server/identity.js')
  process.env.TELEGRAM_BOT_TOKEN = '42:BOT-TOKEN'
  const signWidget = (fields, token = '42:BOT-TOKEN') => {
    const check = Object.keys(fields)
      .sort()
      .map((k) => `${k}=${fields[k]}`)
      .join('\n')
    const key = crypto.createHash('sha256').update(token).digest()
    return { ...fields, hash: crypto.createHmac('sha256', key).update(check).digest('hex') }
  }
  const tgFields = { id: '777', first_name: 'Тимур', username: 'timur_tg', auth_date: String(now) }
  assert.deepEqual(verifyTelegramWidget(signWidget(tgFields)), { id: '777', name: 'Тимур' })
  assert.equal(verifyTelegramWidget({ ...signWidget(tgFields), first_name: 'Другой' }), null)
  // Подписаны все присланные поля: новое поле от Telegram проходит, подменённое лишнее поле нет
  assert.deepEqual(verifyTelegramWidget(signWidget({ ...tgFields, allows_write_to_pm: 'true' })), {
    id: '777',
    name: 'Тимур',
  })
  assert.equal(verifyTelegramWidget({ ...signWidget(tgFields), allows_write_to_pm: 'true' }), null)
  assert.equal(verifyTelegramWidget(signWidget(tgFields, '42:OTHER')), null)
  assert.equal(verifyTelegramWidget(signWidget({ ...tgFields, auth_date: String(now - 90000) })), null)
  const w = call('get', '/api/auth/telegram/widget', '', signWidget(tgFields))
  const tu = login(w.redirect()).data.user
  assert.equal(tu.name, 'Тимур')
  assert.equal(tu.email, '')
  assert.equal(tu.telegramLinked, true)
  assert.equal(tu.phoneVerified, false)
  assert.equal(login(call('get', '/api/auth/telegram/widget', '', signWidget(tgFields)).redirect()).data.user.id, tu.id)
  assert.match(call('get', '/api/auth/telegram/widget', '', { ...tgFields, hash: 'x' }).redirect(), /authError/)
  assert.equal(call('post', '/api/login', '', { email: 'tg777@telegram.gifto', password: '' }).status, 400)

  // Подтверждение номера через бота: /start <код>, затем свой контакт
  const sent = []
  let tgFail = null // { status, description } — ответ Telegram с ошибкой для следующих вызовов sendMessage
  globalThis.fetch = async (url, opts = {}) => {
    const method = url.split('/').pop()
    const body = opts.body ? JSON.parse(opts.body) : {}
    sent.push({ method, body })
    if (tgFail && method === 'sendMessage')
      return { ok: false, status: tgFail.status, json: async () => ({ ok: false, description: tgFail.description }) }
    return {
      ok: true,
      json: async () => ({
        ok: true,
        result: method === 'getMe' ? { id: 42, username: 'GiftoTSBot' } : { message_id: 1 },
      }),
    }
  }
  await loadBotInfo()
  assert.deepEqual(
    {
      telegram: call('get', '/api/health', '').data.auth.telegram,
      bot: call('get', '/api/health', '').data.auth.telegramBot,
      botId: call('get', '/api/health', '').data.auth.telegramBotId,
    },
    { telegram: true, bot: 'GiftoTSBot', botId: 42 },
  )
  const link = call('post', '/api/auth/telegram/link', T[6]).data.url
  const startCode = link.match(/^https:\/\/t\.me\/GiftoTSBot\?start=([\w-]+)$/)[1]
  const pm = (from, extra) => ({
    message_id: 1,
    chat: { id: from, type: 'private' },
    from: { id: from, is_bot: false },
    ...extra,
  })
  const { handleUpdate: botUpdate } = await import('./server/support.js')
  assert.equal(await botUpdate({ message: pm(888, { text: '/start wrong' }) }), 'hello')
  assert.equal(
    await botUpdate({ message: pm(888, { contact: { user_id: 888, phone_number: '77019998877' } }) }),
    'no-request',
  )
  assert.equal(await botUpdate({ message: pm(888, { text: '/start ' + startCode }) }), 'asked')
  assert(sent.at(-1).body.reply_markup.keyboard[0][0].request_contact)
  // Чужой контакт не принимаем
  assert.equal(
    await botUpdate({ message: pm(888, { contact: { user_id: 999, phone_number: '77010000000' } }) }),
    'foreign',
  )
  assert.equal(
    await handlePrivateMessage(pm(888, { contact: { user_id: 888, phone_number: '+7 701 999 88 77' } })),
    'verified',
  )
  const me6 = call('get', '/api/me', T[6]).data
  assert.equal(me6.phoneVerified, true)
  assert.equal(me6.phone, '+77019998877')
  assert.equal(me6.telegramLinked, true)
  assert(
    db
      .prepare("select 1 from notifications where user_id = ? and body like 'Номер телефона подтверждён%'")
      .get(users[6].user.id),
  )
  // Код одноразовый; номер, занятый другим аккаунтом, не привязывается; Telegram другого аккаунта тоже
  assert.equal(await botUpdate({ message: pm(888, { text: '/start ' + startCode }) }), 'hello')
  const code8 = call('post', '/api/auth/telegram/link', T[8]).data.url.split('start=')[1]
  assert.equal(await botUpdate({ message: pm(889, { text: '/start ' + code8 }) }), 'asked')
  assert.equal(
    await botUpdate({ message: pm(889, { contact: { user_id: 889, phone_number: '77019998877' } }) }),
    'phone-taken',
  )
  const code9 = call('post', '/api/auth/telegram/link', T[9]).data.url.split('start=')[1]
  assert.equal(await botUpdate({ message: pm(888, { text: '/start ' + code9 }) }), 'taken')

  // Уведомления в Telegram: копия колокольчика в личку, склейка, кнопка на сайт, онлайн, прочитанные, 403
  {
    const tgn = await import('./server/tg-notify.js')
    const { notify } = await import('./server/lib.js')
    const ev = await import('./server/events.js')
    process.env.PUBLIC_URL = 'https://gifto.test'
    const uid6 = users[6].user.id
    const last = () => sent.filter((x) => x.method === 'sendMessage').at(-1)?.body
    assert.equal(call('get', '/api/me', T[6]).data.tgNotify, true) // привязан через номер — включено по умолчанию
    notify(uid6, null, 'Тайный Санта написал вам', 'new_message', '/chats')
    assert.equal(await tgn.flush(uid6), 'sent')
    assert.equal(last().chat_id, '888')
    assert.match(last().text, /💬 Тайный Санта написал вам/)
    assert.equal(last().reply_markup.inline_keyboard[0][0].url, 'https://gifto.test/chats')
    // Несколько за время ожидания — одно сообщение
    notify(uid6, null, 'Тайный Санта написал вам', 'new_message', '/chats')
    notify(uid6, null, 'Поддержка ответила: <привет>', 'support', '/support')
    const before = sent.length
    assert.equal(await tgn.flush(uid6), 'sent')
    assert.equal(sent.length, before + 1)
    assert.match(last().text, /^<b>Gifto: 2 новых уведомления<\/b>/)
    assert.match(last().text, /&lt;привет&gt;/)
    assert.equal(last().reply_markup.inline_keyboard[0][0].url, 'https://gifto.test/notifications')
    // Прочитал на сайте до отправки — не шлём
    notify(uid6, null, 'x', 'info', '/')
    db.prepare('update notifications set seen = 1 where user_id = ?').run(uid6)
    assert.equal(await tgn.flush(uid6), 'seen')
    // Сайт открыт (есть поток SSE) — не шлём
    const fakeReq = { on: (e, f) => (fakeReq.close = f) }
    ev.subscribe(uid6, fakeReq, { writeHead() {}, write() {} })
    notify(uid6, null, 'y', 'info', '/')
    assert.equal(await tgn.flush(uid6), 'online')
    fakeReq.close()
    // Номер подтверждён — только в колокольчик
    assert.equal(await tgn.flush(uid6), 'none')
    // Выключил в профиле — не ставим в очередь
    assert.equal(call('patch', '/api/me', T[6], { tgNotify: false }).data.tgNotify, false)
    notify(uid6, null, 'z', 'info', '/')
    assert.equal(await tgn.flush(uid6), 'none')
    assert.equal(call('patch', '/api/me', T[6], { tgNotify: 'yes' }).status, 400)
    assert.equal(call('patch', '/api/me', T[6], { tgNotify: true }).data.tgNotify, true)
    // Пользователь заблокировал бота: 403 выключает уведомления, но Telegram остаётся привязан
    tgFail = { status: 403, description: 'Forbidden: bot was blocked by the user' }
    notify(uid6, null, 'w', 'info', '/')
    assert.equal(await tgn.flush(uid6), 'blocked')
    tgFail = null
    const after403 = call('get', '/api/me', T[6]).data
    assert.deepEqual([after403.tgNotify, after403.telegramLinked], [false, true])
    // /stop в боте выключает
    call('patch', '/api/me', T[6], { tgNotify: true })
    assert.equal(await botUpdate({ message: pm(888, { text: '/stop' }) }), 'stopped')
    assert.equal(call('get', '/api/me', T[6]).data.tgNotify, false)
    // Вход по почте: подключить бота ссылкой из профиля
    assert.equal(call('get', '/api/me', T[9]).data.tgNotify, false)
    const nl = call('post', '/api/telegram/notify-link', T[9]).data.url.split('start=')[1]
    assert.equal(await botUpdate({ message: pm(890, { text: '/start ' + nl }) }), 'notify-on')
    const me9 = call('get', '/api/me', T[9]).data
    assert.deepEqual([me9.telegramLinked, me9.tgNotify], [true, true])
    notify(users[9].user.id, null, 'Жеребьёвка прошла', 'draw_done', '/g/1')
    assert.equal(await tgn.flush(users[9].user.id), 'sent')
    assert.equal(last().chat_id, '890')
    assert.match(last().text, /^🎁 /)
    // Чужой Telegram ссылкой не привязать
    const nl8 = call('post', '/api/telegram/notify-link', T[8]).data.url.split('start=')[1]
    assert.equal(await botUpdate({ message: pm(890, { text: '/start ' + nl8 }) }), 'taken')
    // Без публичного адреса кнопку не ставим
    delete process.env.PUBLIC_URL
    assert.equal(tgn.buildMessage([{ body: 'a', kind: 'info', link: '/' }]).extra.reply_markup, undefined)
    tgn.dropPending()
  }
  delete process.env.TELEGRAM_BOT_TOKEN

  for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) delete process.env[k]
  assert.match(call('get', '/api/auth/google/start', '').redirect(), /authError/)
  globalThis.fetch = realFetch
  console.log(
    'PASS: email code registration, phone uniqueness, Google sign-in with JWKS, Telegram widget, phone via bot, Telegram notifications',
  )
}

// «Идеи для моего получателя»: эльф видит вишлист и бюджет, но не имя и контакты
{
  const tick = () => new Promise((r) => setTimeout(r, 20))
  const giver = users[2].user.id
  const rid = db
    .prepare('select receiver_id from assignments where group_id = ? and giver_id = ?')
    .get(g.id, giver).receiver_id
  db.prepare(
    `update users set likes = '["books","coffee"]', dislikes = '["candles"]', wish_note = 'Люблю детективы',
     dont_gift = 'Ничего с запахом', phone = '+77015550000', address = 'Секретная улица 1', sizes = '{"clothes":"M"}' where id = ?`,
  ).run(rid)
  db.prepare('insert into wish_items (user_id, title, comment, url) values (?,?,?,?)').run(
    rid,
    'Шерлок Холмс, подарочное издание',
    'в твёрдой обложке',
    'https://example.com/book',
  )
  const ask = (t, groupId) =>
    call('post', '/api/elf', t, { history: [{ role: 'user', content: 'Идеи для моего получателя' }], groupId })
  const own = ask(T[2], g.id)
  await tick()
  assert.equal(own.status, 200)
  assert.equal(own.data.mode, 'local')
  assert.match(own.data.reply, /Шерлок Холмс/)
  assert.match(own.data.reply, /кофе и чай/)
  assert.match(own.data.reply, /свечи, Ничего с запахом/)
  assert.match(own.data.reply, /одежда M/)
  const rname = db.prepare('select name, email from users where id = ?').get(rid)
  assert(
    !own.data.reply.includes(rname.name) && !own.data.reply.includes('Секретная') && !own.data.reply.includes('555'),
  )
  const outsider = ask(T[15], g.id)
  await tick()
  assert.equal(outsider.status, 404)
  // Контекст для Claude: вишлист и бюджет, без имени, почты, телефона и адреса
  const { recipientWishlist, recipientContext } = await import('./server/elf-recipient.js')
  const ctx = recipientContext(recipientWishlist(g.id, giver))
  assert.match(ctx, /Шерлок Холмс/)
  assert.match(ctx, /Бюджет группы:/)
  for (const secret of [rname.name, rname.email, '555', 'Секретная', 'example.com'])
    assert(!ctx.includes(secret), secret)
  console.log('PASS: elf recipient ideas use the wishlist and budget only, outsiders denied')
}
db.close()
console.log(
  'PASS: 15-person draw, outsider denial, group chat, notices, avatar validation and persistence, wishlist, SQLite integrity',
)
