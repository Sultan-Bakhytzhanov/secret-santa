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
db.prepare("update groups set exchange_date='2020-01-01' where id=?").run(g.id)
const pair = pairs[0],
  giver = T[users.findIndex((u) => u.user.id === pair.giver_id)],
  receiver = T[users.findIndex((u) => u.user.id === pair.receiver_id)]
assert.equal(call('get', p, receiver).data.santa, null)
assert.equal(call('patch', p + '/exchange', receiver, { received: true }).status, 200)
assert.equal(call('get', p, receiver).data.santa, null)
assert.equal(call('patch', p + '/exchange', giver, { revealConsent: true }).status, 200)
assert.equal(call('get', p, receiver).data.santa.name, users.find((u) => u.user.id === pair.giver_id).user.name)
assert.equal(call('get', p, receiver).data.receivedCount, 1)
assert.equal(call('patch', p + '/exchange', giver, { revealConsent: false }).status, 200)
assert.equal(call('get', p, receiver).data.santa, null)
console.log('PASS: exchange date gate, consent, progress, outsider denial')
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
db.close()
console.log(
  'PASS: 15-person draw, outsider denial, group chat, notices, avatar validation and persistence, wishlist, SQLite integrity',
)
