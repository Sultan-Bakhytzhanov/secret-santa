import assert from 'node:assert/strict'
import Anthropic from '@anthropic-ai/sdk'
import { askElf, validHistory, ELF_MODEL, nearestHoliday } from '../server/elf.js'

const h = [{ role: 'user', content: 'Что подарить любителю книг?' }]
assert(validHistory(h))
assert(!validHistory([]))
assert(!validHistory([{ role: 'system', content: 'x' }]))
assert(!validHistory([{ role: 'user', content: 'x'.repeat(2001) }]))
assert(!validHistory([...h, ...h]))

// Без ключа: готовые советы
const local = await askElf(h, {})
assert.equal(local.mode, 'local')
assert.match(local.reply, /книжный/)

// С ключом: запрос в Claude (клиент подменён, в сеть не ходим)
const fake = (handler) => (key) => ({ messages: { create: async (body) => handler(key, body) } })
const response = await askElf(
  h,
  { ANTHROPIC_API_KEY: 'test-only' },
  fake((key, body) => {
    assert.equal(key, 'test-only')
    assert.equal(body.model, ELF_MODEL)
    assert.equal(body.model, 'claude-haiku-5-5')
    assert.deepEqual(body.messages, h)
    assert.match(body.system, /Respond in English/)
    assert.match(body.system, /Повод по умолчанию: ближайший праздник/)
    return {
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text: 'Идея: закладка' },
      ],
    }
  }),
  'en',
)
assert.equal(response.mode, 'ai')
assert.equal(response.reply, 'Идея: закладка')

// Отказ модели: готовый совет вместо пустого ответа
const refused = await askElf(
  h,
  { ANTHROPIC_API_KEY: 'k' },
  fake(() => ({ stop_reason: 'refusal', content: [] })),
)
assert.equal(refused.mode, 'local')

// Ошибка API: UPSTREAM_ERROR, ключ не попадает в текст ошибки
const err = new Anthropic.APIConnectionError({ message: 'down' })
await assert.rejects(
  () =>
    askElf(
      h,
      { ANTHROPIC_API_KEY: 'test-only' },
      fake(() => {
        throw err
      }),
    ),
  /UPSTREAM_ERROR/,
)
console.log('PASS: elf validation, local answers, Claude request, refusal, upstream failure')

// Повод по умолчанию: ближайший праздник по времени Алматы
const at = (d) => nearestHoliday(new Date(d))
assert.deepEqual(at('2026-12-06T12:00:00+05:00'), { name: 'Новый год', inDays: 26 })
assert.deepEqual(at('2026-12-31T23:30:00+05:00'), { name: 'Новый год', inDays: 1 })
assert.deepEqual(at('2027-01-01T10:00:00+05:00'), { name: 'Новый год', inDays: 0 })
assert.deepEqual(at('2027-01-02T10:00:00+05:00'), { name: 'День всех влюблённых', inDays: 43 })
assert.deepEqual(at('2027-03-09T10:00:00+05:00'), { name: 'Наурыз', inDays: 12 })
assert.deepEqual(at('2027-03-23T10:00:00+05:00'), { name: 'Наурыз', inDays: 0 })
assert.deepEqual(at('2027-09-02T10:00:00+05:00'), { name: 'Новый год', inDays: 121 })
console.log('PASS: elf default occasion is the nearest gift holiday')

// Идеи для получателя: контекст вишлиста уходит в system, без ключа — готовые идеи из вишлиста
const recipient = { context: ' <wishlist>Любит: книги.</wishlist>', local: 'Идеи из вишлиста' }
await askElf(
  h,
  { ANTHROPIC_API_KEY: 'test-only' },
  fake((key, body) => {
    assert.match(body.system, /<wishlist>Любит: книги\.<\/wishlist> Respond in Russian/)
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] }
  }),
  'ru',
  recipient,
)
assert.equal((await askElf(h, {}, undefined, 'ru', recipient)).reply, 'Идеи из вишлиста')
console.log('PASS: elf recipient context goes to the system prompt')

// Календарь по стране: часовой пояс браузера определяет набор праздников
{
  assert.equal(nearestHoliday(new Date('2027-03-10T12:00:00Z'), 'Asia/Almaty').name, 'Наурыз')
  assert.equal(nearestHoliday(new Date('2027-03-10T12:00:00Z'), 'Europe/Moscow').name, 'День защиты детей')
  assert.equal(nearestHoliday(new Date('2027-03-10T12:00:00Z'), 'America/New_York').name, 'Новый год')
  assert.equal(nearestHoliday(new Date('2027-03-10T12:00:00Z'), 'Not/AZone').name, 'Наурыз')
  // 31 декабря 20:00 UTC: в Алматы уже 1 января, в Нью-Йорке ещё 31 декабря
  assert.equal(nearestHoliday(new Date('2026-12-31T20:00:00Z'), 'Asia/Almaty').inDays, 0)
  assert.equal(nearestHoliday(new Date('2026-12-31T20:00:00Z'), 'America/New_York').inDays, 1)
  console.log('elf region calendar checks passed')
}
