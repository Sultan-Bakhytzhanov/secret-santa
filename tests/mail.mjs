import assert from 'node:assert/strict'
import { sendMail, mailProvider, codeMail } from '../server/mail.js'

// Без ключей писем нет; Resend важнее Brevo
assert.equal(mailProvider({}), null)
assert.equal(mailProvider({ RESEND_API_KEY: 'x' }), null)
assert.equal(mailProvider({ RESEND_API_KEY: 'x', BREVO_API_KEY: 'y', MAIL_FROM: 'a@b.kz' }), 'resend')
assert.deepEqual(await sendMail({ to: 'a@b.kz', subject: 's', text: 't' }, { env: {} }), { ok: false, skipped: true })

// Brevo: отправитель из MAIL_FROM, ключ в заголовке api-key
let req
const ok = await sendMail(
  { to: 'u@x.kz', ...codeMail('123456') },
  {
    env: { BREVO_API_KEY: 'bk', MAIL_FROM: 'Gifto <me@gmail.com>' },
    fetchImpl: async (url, o) => {
      req = { url, headers: o.headers, body: JSON.parse(o.body) }
      return { ok: true, json: async () => ({}) }
    },
  },
)
assert.deepEqual(ok, { ok: true })
assert.equal(req.url, 'https://api.brevo.com/v3/smtp/email')
assert.equal(req.headers['api-key'], 'bk')
assert.deepEqual(req.body.sender, { name: 'Gifto', email: 'me@gmail.com' })
assert.deepEqual(req.body.to, [{ email: 'u@x.kz' }])
assert.match(req.body.subject, /^123456/)

// Ошибка провайдера и сети не бросают исключений
const errLog = console.error
console.error = () => {}
const env = { RESEND_API_KEY: 'k', MAIL_FROM: 'no-reply@gifto.kz' }
assert.deepEqual(
  await sendMail(
    { to: 'a@b.kz', subject: 's', text: 't' },
    {
      env,
      fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ message: 'domain not verified' }) }),
    },
  ),
  { ok: false },
)
assert.deepEqual(
  await sendMail(
    { to: 'a@b.kz', subject: 's', text: 't' },
    {
      env,
      fetchImpl: async () => {
        throw new TypeError('fetch failed')
      },
    },
  ),
  { ok: false },
)
console.error = errLog

// Проверка домена почты: нет домена или MX — нельзя; DNS сломан — не блокируем
process.env.DATA_DIR = (await import('node:fs')).mkdtempSync((await import('node:os')).tmpdir() + '/gifto-mail-')
const { mailDomainOk, normalizePhone, phoneValid } = await import('../server/identity.js')
const err = (code) => async () => {
  throw Object.assign(new Error(code), { code })
}
assert.equal(
  await mailDomainOk('a@gmail.com', async () => [{ exchange: 'gmail-smtp-in.l.google.com', priority: 5 }]),
  true,
)
assert.equal(await mailDomainOk('a@gmial.com', err('ENOTFOUND')), false)
assert.equal(await mailDomainOk('a@nomail.kz', err('ENODATA')), false)
assert.equal(await mailDomainOk('a@null.kz', async () => [{ exchange: '.', priority: 0 }]), false)
console.error = () => {}
assert.equal(await mailDomainOk('a@x.kz', err('ETIMEOUT')), true)
console.error = errLog
assert.equal(normalizePhone('8 (701) 123-45-67'), '77011234567')
assert.equal(normalizePhone('+7 701 123 45 67'), '77011234567')
assert.equal(normalizePhone('7011234567'), '77011234567')
assert(phoneValid('+7 701 123 45 67'))
assert(!phoneValid('12345'))
console.log('PASS: mail via Resend and Brevo, MX check, phone normalization')
