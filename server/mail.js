// Отправка писем через HTTP API (Railway на тарифе Hobby закрывает обычный SMTP).
// Провайдер выбирается переменными окружения:
//   RESEND_API_KEY + MAIL_FROM  (например "Gifto <no-reply@gifto.kz>", домен подтверждён в Resend)
//   BREVO_API_KEY  + MAIL_FROM  (адрес отправителя подтверждён в Brevo)
// Без ключа письма не отправляются, а регистрация работает без кода.
export const mailProvider = (env = process.env) =>
  env.RESEND_API_KEY && env.MAIL_FROM ? 'resend' : env.BREVO_API_KEY && env.MAIL_FROM ? 'brevo' : null

// "Gifto <no-reply@x.kz>" -> { name: 'Gifto', email: 'no-reply@x.kz' }
function parseFrom(from) {
  const m = String(from).match(/^\s*(.*?)\s*<([^>]+)>\s*$/)
  return m ? { name: m[1] || 'Gifto', email: m[2] } : { name: 'Gifto', email: String(from).trim() }
}

// Никогда не бросает исключение. Возвращает { ok } и пишет в лог только причину, без адреса и текста
export async function sendMail({ to, subject, text, html }, { env = process.env, fetchImpl = fetch } = {}) {
  const provider = mailProvider(env)
  if (!provider) return { ok: false, skipped: true }
  try {
    const r =
      provider === 'resend'
        ? await fetchImpl('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text, html }),
            signal: AbortSignal.timeout(10000),
          })
        : await fetchImpl('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({
              sender: parseFrom(env.MAIL_FROM),
              to: [{ email: to }],
              subject,
              textContent: text,
              htmlContent: html,
            }),
            signal: AbortSignal.timeout(10000),
          })
    if (!r.ok) {
      const data = await r.json().catch(() => ({}))
      console.error(`[mail] ${provider} ошибка`, r.status, data.message || data.name || data.code || '')
      return { ok: false }
    }
    return { ok: true }
  } catch (e) {
    console.error(`[mail] ${provider}: нет связи`, e?.cause?.code || e?.name || 'error')
    return { ok: false }
  }
}

export function codeMail(code) {
  const text = `Ваш код для входа в Gifto: ${code}\n\nКод действует 15 минут. Если вы не регистрировались в Gifto, просто удалите это письмо.`
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;color:#26352b">
<p>Ваш код для регистрации в Gifto:</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:6px;margin:16px 0">${code}</p>
<p style="color:#52634f">Код действует 15 минут. Если вы не регистрировались в Gifto, просто удалите это письмо.</p>
</div>`
  return { subject: `${code} — код подтверждения Gifto`, text, html }
}
