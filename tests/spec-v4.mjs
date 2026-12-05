// Проверка адресов из «Спецификации API» v4 настоящими HTTP-запросами.
// Поднимает server/index.js на временной базе и свободном порту, проходит сценарий и всё удаляет.
// Запуск: npm run test:spec
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'

const root = fileURLToPath(new URL('../', import.meta.url))
const dataDir = mkdtempSync(join(tmpdir(), 'santa-spec-'))
const port = 3900 + Math.floor(Math.random() * 90)
const base = `http://127.0.0.1:${port}/api`
const server = spawn(process.execPath, [join(root, 'server/index.js')], {
  env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), EMAIL_MX_CHECK: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
})

async function call(method, path, token, body, v4 = true) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(v4 ? { 'X-Api-Version': '4' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}
const ok = (r, status = 200) => {
  assert.equal(r.status, status, JSON.stringify(r.data))
  return r.data
}
let passed = 0
const step = (name) => console.log(`  ✓ ${name}`) || passed++

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base + '/health')).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('Сервер не поднялся за 5 секунд')
}

try {
  await waitForServer()

  // ---------- регистрация и ошибки ----------
  const names = ['Тимур', 'Айгерим', 'Марат', 'Дана', 'Ерлан']
  const users = []
  for (const [i, name] of names.entries()) {
    const d = ok(await call('POST', '/register', null, { name, email: `u${i}@test.kz`, password: '123456' }))
    users.push({ id: d.user.id, token: d.token, name })
  }
  const [timur, aigerim, marat, dana, erlan] = users
  let r = await call('POST', '/register', null, { name: 'X', email: 'u0@test.kz', password: '123456' })
  assert.equal(r.status, 409)
  assert.equal(r.data.code, 'conflict')
  r = await call('GET', '/me', 'wrong-token')
  assert.equal(r.status, 401)
  assert.equal(r.data.code, 'unauthorized')
  step('регистрация, 409 на занятую почту, 401 с code')

  // ---------- профиль ----------
  let me = ok(
    await call('PATCH', '/me', aigerim.token, {
      dontGift: 'Ничего с запахом',
      sizes: { clothes: 'S', shoes: '37', ring: '' },
    }),
  )
  assert.equal(me.dontGift, 'Ничего с запахом')
  assert.deepEqual(me.sizes, { clothes: 'S', shoes: '37', ring: '' })
  assert.equal(me.telegramLinked, false)
  r = await call('PATCH', '/me', aigerim.token, { name: '  ' })
  assert.equal(r.status, 400)
  assert.equal(r.data.field, 'name')
  step('PATCH /me: dontGift, sizes, пустое имя 400')

  // ---------- вишлист ----------
  const item = ok(await call('POST', '/wishlist', aigerim.token, { title: 'Шарф', comment: 'Без шерсти' }), 201)
  assert.deepEqual(Object.keys(item).sort(), ['comment', 'id', 'image', 'price', 'title', 'url'])
  ok(await call('POST', '/wishlist', aigerim.token, { title: 'Каркассон', url: 'https://kaspi.kz/x' }), 201)
  r = await call('POST', '/wishlist', aigerim.token, { title: 'Плохая ссылка', url: 'javascript:alert(1)' })
  assert.equal(r.status, 400)
  assert.equal(r.data.field, 'url')
  ok(await call('PATCH', `/wishlist/${item.id}`, aigerim.token, { comment: 'Зелёный' }))
  assert.equal((await call('PATCH', `/wishlist/${item.id}`, marat.token, { comment: 'чужое' })).status, 404)
  let list = ok(await call('GET', '/wishlist', aigerim.token))
  assert.equal(list.length, 2)
  assert.equal(list[0].comment, 'Зелёный')
  assert.equal(ok(await call('GET', '/me', aigerim.token)).wishItems.length, 2) // старое поле видит то же
  step('вишлист: POST 201, PATCH, чужая позиция 404, ссылка только http(s)')

  // ---------- группа ----------
  r = await call('POST', '/groups', timur.token, { name: 'Офис', budgetMin: 20000, budget: 10000 })
  assert.equal(r.status, 400)
  assert.equal(r.data.field, 'budgetMin')
  const g = ok(
    await call('POST', '/groups', timur.token, {
      name: 'Офис 2026',
      budgetMin: 5000,
      budget: 10000,
      date: '2099-12-27',
      rules: 'Без алкоголя',
      cover: 'gift',
    }),
    201,
  )
  assert.equal(g.cover, 'gift')
  assert.equal(g.rules, 'Без алкоголя')
  for (const u of [aigerim, marat, dana, erlan]) ok(await call('POST', '/groups/join', u.token, { code: g.code }))
  const notes = ok(await call('GET', '/notifications', timur.token))
  assert.equal(notes.unread, 4)
  assert.equal(notes.items[0].kind, 'member_joined')
  step('создание группы с вилкой и правилами, member_joined организатору')

  r = await call('PATCH', `/groups/${g.id}`, aigerim.token, { rules: 'x' })
  assert.equal(r.status, 403)
  assert.equal(
    ok(await call('PATCH', `/groups/${g.id}`, timur.token, { rules: 'Без алкоголя и сладкого' })).rules,
    'Без алкоголя и сладкого',
  )
  step('PATCH группы: только организатор')

  // ---------- исключения ----------
  // Марат не дарит никому и никто не дарит Марату: всё против него
  let ex = ok(
    await call('PUT', `/groups/${g.id}/exclusions`, timur.token, {
      sets: [
        [marat.id, timur.id],
        [marat.id, aigerim.id],
        [marat.id, dana.id],
        [marat.id, erlan.id],
      ],
    }),
  )
  assert.equal(ex.feasible, false)
  assert.equal(ex.problem.userId, marat.id)
  r = await call('POST', `/groups/${g.id}/draw`, timur.token)
  assert.equal(r.status, 422)
  assert.equal(r.data.code, 'draw_impossible')
  assert.equal(r.data.details.userId, marat.id)
  ex = ok(await call('PUT', `/groups/${g.id}/exclusions`, timur.token, { sets: [[marat.id, dana.id]] }))
  assert.equal(ex.feasible, true)
  assert.deepEqual(ex.exclusions, [[marat.id, dana.id]])
  r = await call('PUT', `/groups/${g.id}/exclusions`, timur.token, { sets: [[marat.id]] })
  assert.equal(r.status, 400)
  step('исключения наборами: feasible, problem, 422 draw_impossible')

  // ---------- группа до жеребьёвки ----------
  let full = ok(await call('GET', `/groups/${g.id}`, aigerim.token))
  assert.equal(full.recipient, null)
  assert.equal(full.myStatus, null)
  assert.equal(full.progress, null)
  assert.equal(full.exclusions, null)
  assert.equal(full.membersList.find((m) => m.id === aigerim.id).wishCount, 2)

  // ---------- жеребьёвка ----------
  assert.equal((await call('POST', `/groups/${g.id}/draw`, aigerim.token)).status, 403)
  ok(await call('POST', `/groups/${g.id}/draw`, timur.token))
  assert.equal((await call('POST', `/groups/${g.id}/draw`, timur.token)).status, 409)
  const recipientOf = {}
  for (const u of users) {
    const f = ok(await call('GET', `/groups/${g.id}`, u.token))
    assert.ok(f.recipient, 'у каждого есть получатель')
    assert.notEqual(f.recipient.name, u.name)
    recipientOf[u.name] = f.recipient.name
    assert.deepEqual(f.myStatus, { purchased: false, received: false })
    if (u.id === timur.id) {
      assert.deepEqual(f.progress, { total: 5, purchased: 0, received: 0 })
      assert.deepEqual(f.exclusions, [[marat.id, dana.id]])
    } else {
      assert.equal(f.progress, null)
      assert.equal(f.exclusions, null)
    }
    assert.ok(f.membersList.every((m) => Object.keys(m).sort().join() === 'avatar,id,name,quizDone,wishCount'))
  }
  assert.notEqual(recipientOf['Марат'], 'Дана')
  assert.notEqual(recipientOf['Дана'], 'Марат')
  assert.equal(new Set(Object.values(recipientOf)).size, 5)
  const n = ok(await call('GET', '/notifications', aigerim.token))
  assert.equal(n.items[0].kind, 'draw_done')
  assert.ok(!n.items[0].text.includes(recipientOf['Айгерим']), 'в draw_done нет имени получателя')
  step('жеребьёвка: 403, 409, у всех свой получатель, исключения соблюдены, progress только организатору')

  // ---------- старый ответ без заголовка остаётся прежним ----------
  const legacy = ok(await call('GET', `/groups/${g.id}`, timur.token, undefined, false))
  assert.equal(typeof legacy.progress, 'number')
  assert.ok(Array.isArray(legacy.exclusions) && legacy.exclusions.every((x) => 'giver' in x))
  assert.ok(Array.isArray(ok(await call('GET', '/notifications', timur.token, undefined, false))))
  step('без X-Api-Version: 4 старые ответы не изменились')

  // ---------- главная ----------
  const cards = ok(await call('GET', '/groups', aigerim.token))
  assert.equal(cards[0].myRecipient.name, recipientOf['Айгерим'])

  // ---------- статусы ----------
  ok(await call('POST', `/groups/${g.id}/status`, aigerim.token, { purchased: true }))
  const st = ok(await call('POST', `/groups/${g.id}/status`, marat.token, { received: true }))
  assert.deepEqual(st, { purchased: false, received: true })
  assert.equal((await call('POST', `/groups/${g.id}/status`, marat.token, {})).status, 400)
  full = ok(await call('GET', `/groups/${g.id}`, timur.token))
  assert.deepEqual(full.progress, { total: 5, purchased: 1, received: 1 })
  step('POST /status: purchased, received, прогресс у организатора')

  // ---------- чаты ----------
  const santaOfAigerim = users.find((u) => recipientOf[u.name] === 'Айгерим')
  let page = ok(await call('GET', `/groups/${g.id}/chats/santa`, aigerim.token))
  assert.deepEqual(page.peer, { name: 'Тайный Санта', avatar: 'santa' })
  const sent = ok(
    await call('POST', `/groups/${g.id}/chats/recipient`, santaOfAigerim.token, { text: 'Привет! Какой цвет любишь?' }),
    201,
  )
  assert.equal(sent.mine, true)
  assert.equal(sent.author, null)
  assert.match(sent.createdAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)
  let chats = ok(await call('GET', '/chats', aigerim.token))
  const santaRow = chats.find((c) => c.thread === 'santa')
  assert.equal(santaRow.unread, 1)
  assert.equal(santaRow.title, 'Тайный Санта')
  page = ok(await call('GET', `/groups/${g.id}/chats/santa`, aigerim.token))
  assert.equal(page.messages.length, 1)
  assert.equal(page.messages[0].mine, false)
  assert.equal(page.messages[0].author, null)
  assert.ok(!JSON.stringify(page).includes(santaOfAigerim.name), 'имя Санты не утекает в чат')
  chats = ok(await call('GET', '/chats', aigerim.token))
  assert.equal(chats.find((c) => c.thread === 'santa').unread, 0)
  const aNotes = ok(await call('GET', '/notifications', aigerim.token))
  assert.equal(aNotes.items[0].kind, 'new_message')
  assert.equal(aNotes.items[0].text, 'Тайный Санта написал вам')
  assert.ok(!JSON.stringify(aNotes).includes(santaOfAigerim.name))
  r = await call('POST', `/groups/${g.id}/chats/santa`, aigerim.token, { text: 'tree', kind: 'sticker' })
  assert.equal(r.status, 201)
  r = await call('POST', `/groups/${g.id}/chats/santa`, aigerim.token, { text: 'сразу ещё' })
  assert.equal(r.status, 429)
  assert.equal(r.data.code, 'rate_limited')
  page = ok(await call('GET', `/groups/${g.id}/chats/recipient?after=${sent.id}`, santaOfAigerim.token))
  assert.equal(page.messages.length, 1)
  assert.equal(page.messages[0].kind, 'sticker')
  assert.equal(page.peer.name, 'Айгерим')
  await new Promise((r) => setTimeout(r, 1100)) // лимит: одно сообщение в секунду с человека
  ok(await call('POST', `/groups/${g.id}/chats/group`, dana.token, { text: 'Всем привет' }), 201)
  page = ok(await call('GET', `/groups/${g.id}/chats/group`, timur.token))
  assert.equal(page.messages[0].author.name, 'Дана')
  assert.equal(page.myStatus, null)
  assert.equal((await call('GET', `/groups/${g.id}/chats/nope`, timur.token)).status, 400)
  step('чаты: анонимность пары, unread, стикер, 429, ?after, общий чат с автором')

  // ---------- уведомления прочитаны ----------
  assert.equal(
    ok(await call('POST', '/notifications/read', aigerim.token, { ids: [aNotes.items[0].id] })).unread,
    aNotes.unread - 1,
  )
  assert.equal(ok(await call('POST', '/notifications/read', aigerim.token)).unread, 0)
  step('notifications/read по ids и все сразу')

  // ---------- напоминание ----------
  assert.equal(ok(await call('POST', `/groups/${g.id}/remind`, timur.token)).sent, 5)
  assert.equal((await call('POST', `/groups/${g.id}/remind`, timur.token)).status, 429)
  step('remind: всем 5, повтор 429')

  // ---------- перезапуск ----------
  r = await call('POST', `/groups/${g.id}/redraw`, timur.token, { remove: [timur.id] })
  assert.equal(r.status, 400)
  ok(await call('POST', `/groups/${g.id}/redraw`, timur.token, { remove: [erlan.id] }))
  full = ok(await call('GET', `/groups/${g.id}`, timur.token))
  assert.equal(full.members, 4)
  assert.deepEqual(full.progress, { total: 4, purchased: 0, received: 0 })
  page = ok(await call('GET', `/groups/${g.id}/chats/group`, timur.token))
  assert.equal(page.messages.length, 1, 'общий чат остался')
  assert.equal(ok(await call('GET', '/notifications', aigerim.token)).items[0].kind, 'redrawn')
  assert.equal((await call('GET', `/groups/${g.id}`, erlan.token)).status, 404)
  step('redraw: убрать участника, пары и статусы сброшены, общий чат остался')

  // ---------- поток событий /events ----------
  assert.equal((await fetch(base + '/events')).status, 401)
  assert.equal((await fetch(base + '/events?ticket=nope')).status, 401)
  const { ticket } = ok(await call('POST', '/events/ticket', aigerim.token))
  const ctrl = new AbortController()
  const stream = await fetch(base + '/events?ticket=' + ticket, { signal: ctrl.signal })
  assert.equal(stream.status, 200)
  assert.match(stream.headers.get('content-type'), /text\/event-stream/)
  assert.equal(stream.headers.get('x-accel-buffering'), 'no')
  assert.equal((await fetch(base + '/events?ticket=' + ticket)).status, 401, 'билет одноразовый')
  const reader = stream.body.getReader()
  let buf = ''
  const events = []
  ;(async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += new TextDecoder().decode(value)
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i)
          buf = buf.slice(i + 2)
          const data = chunk.split('\n').find((l) => l.startsWith('data: '))
          if (data) events.push(JSON.parse(data.slice(6)))
        }
      }
    } catch {}
  })()
  const waitEvent = async (pred, what) => {
    for (let i = 0; i < 40; i++) {
      const e = events.find(pred)
      if (e) return e
      await new Promise((r) => setTimeout(r, 50))
    }
    throw new Error('нет события: ' + what)
  }
  await new Promise((r) => setTimeout(r, 1100)) // лимит 1 сообщение в секунду
  ok(await call('POST', `/groups/${g.id}/chats/group`, timur.token, { text: 'Всем привет ещё раз' }), 201)
  let ev = await waitEvent((e) => e.type === 'message' && e.thread === 'group', 'общий чат')
  assert.deepEqual(ev, { type: 'message', groupId: g.id, thread: 'group', change: 'new' })
  let santa2 = null
  for (const u of [timur, marat, dana])
    if (ok(await call('GET', `/groups/${g.id}`, u.token)).recipient?.name === 'Айгерим') santa2 = u
  assert(santa2, 'у Айгерим есть Санта')
  ok(await call('POST', `/groups/${g.id}/chats/recipient`, santa2.token, { text: 'Тсс' }), 201)
  ev = await waitEvent((e) => e.type === 'message' && e.thread === 'santa', 'чат с Сантой')
  assert.deepEqual(Object.keys(ev).sort(), ['change', 'groupId', 'thread', 'type'], 'в событии нет id и имён')
  ok(await call('POST', '/notifications/read', aigerim.token, {}))
  ev = await waitEvent((e) => e.type === 'notification' && e.unread === 0, 'уведомления прочитаны')
  ok(await call('POST', `/groups/${g.id}/status`, aigerim.token, { purchased: true }))
  ev = await waitEvent((e) => e.type === 'group', 'статус подарка')
  assert.deepEqual(ev, { type: 'group', groupId: g.id, status: 'drawn' })
  ctrl.abort()
  step('events: билет, 401, message с thread получателя без id, notification, group')

  // ---------- раскрытие ----------
  assert.equal((await call('POST', `/groups/${g.id}/reveal`, timur.token)).status, 409) // день не настал
  assert.equal((await call('GET', `/groups/${g.id}/reveal`, aigerim.token)).status, 409)
  assert.equal((await call('POST', `/groups/${g.id}/reveal`, timur.token, { force: true })).status, 409)
  const tempDb = new DatabaseSync(join(dataDir, 'santa.db'))
  tempDb.prepare("update groups set exchange_date='2020-01-01' where id=?").run(g.id)
  tempDb.close()
  assert.equal((await call('POST', `/groups/${g.id}/reveal`, timur.token)).status, 409)
  for (const u of [timur, aigerim, marat, dana])
    ok(await call('PATCH', `/groups/${g.id}/exchange`, u.token, { groupRevealConsent: true }))
  ok(await call('POST', `/groups/${g.id}/reveal`, timur.token))
  const pairs = ok(await call('GET', `/groups/${g.id}/reveal`, aigerim.token))
  assert.equal(pairs.length, 4)
  assert.equal(pairs[0].giver.name, 'Тимур')
  assert.equal(ok(await call('GET', `/groups/${g.id}`, aigerim.token)).status, 'revealed')
  assert.equal(ok(await call('GET', `/groups/${g.id}`, aigerim.token, undefined, false)).status, 'drawn')
  step('reveal: дата и отдельное согласие всех участников; force не обходит защиту')

  // ---------- неизвестный адрес ----------
  r = await call('GET', '/nope', timur.token)
  assert.equal(r.status, 404)
  assert.equal(r.data.code, 'not_found')

  console.log(`\nPASS: ${passed} блоков проверок`)
} catch (e) {
  console.error('\nFAIL:', e.message)
  process.exitCode = 1
} finally {
  server.kill()
  rmSync(dataDir, { recursive: true, force: true })
}
