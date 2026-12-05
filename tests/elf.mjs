import assert from 'node:assert/strict'
import { askElf, validHistory } from '../server/elf.js'
const h = [{ role: 'user', content: 'Что подарить любителю книг?' }]
assert(validHistory(h))
assert(!validHistory([]))
assert(!validHistory([{ role: 'system', content: 'x' }]))
assert(!validHistory([{ role: 'user', content: 'x'.repeat(2001) }]))
assert(!validHistory([...h, ...h]))
const local = await askElf(h, {})
assert.equal(local.mode, 'local')
assert.match(local.reply, /книжный/)
const response = await askElf(h, { OPENAI_API_KEY: 'test-only', OPENAI_MODEL: 'test-model' }, async (url, opts) => {
  assert.equal(url, 'https://api.openai.com/v1/chat/completions')
  const body = JSON.parse(opts.body)
  assert.equal(body.model, 'test-model')
  assert.deepEqual(body.messages.slice(1), h)
  return { ok: true, json: async () => ({ choices: [{ message: { content: 'Идея: закладка' } }] }) }
})
assert.equal(response.mode, 'ai')
assert.equal(response.reply, 'Идея: закладка')
await assert.rejects(() => askElf(h, { OPENAI_API_KEY: 'test-only' }, async () => ({ ok: false })), /UPSTREAM_ERROR/)
console.log('PASS: elf validation, local answers, mocked AI request, upstream failure')
