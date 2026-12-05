import assert from 'node:assert/strict'
import Anthropic from '@anthropic-ai/sdk'
import { askElf, validHistory, ELF_MODEL } from '../server/elf.js'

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
