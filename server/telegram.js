const API = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org'
const LIMIT = 4096

export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

export async function callTelegram(method, params = {}, opts = {}) {
  const { token = process.env.TELEGRAM_BOT_TOKEN, fetchImpl = fetch, timeoutMs = 8000, quiet = false, signal } = opts
  if (!token) return { ok: false, skipped: true }
  try {
    const r = await fetchImpl(`${API}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    })
    const data = await r.json().catch(() => ({}))
    if (!r.ok || !data.ok) {
      if (!quiet) console.error('[telegram] ошибка', method, r.status, data.description || '')
      return {
        ok: false,
        status: r.status,
        description: data.description || '',
        retryAfter: data.parameters?.retry_after,
      }
    }
    return { ok: true, result: data.result }
  } catch (e) {
    if (!quiet) console.error('[telegram] нет связи с Telegram:', e?.cause?.code || e?.name || 'error')
    return { ok: false, status: 0 }
  }
}

export async function sendTelegram(chatId, html, { replyTo, ...opts } = {}) {
  if (!(opts.token ?? process.env.TELEGRAM_BOT_TOKEN) || !chatId) return { ok: false, skipped: true }
  const r = await callTelegram(
    'sendMessage',
    {
      chat_id: chatId,
      text: html.length > LIMIT ? html.slice(0, LIMIT - 1) + '…' : html,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
    },
    opts,
  )
  return r.ok ? { ok: true, messageId: r.result?.message_id } : { ok: false }
}

export function almatyStamp(d = new Date()) {
  const t = new Date(d.getTime() + 5 * 3600 * 1000).toISOString()
  return `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)} ${t.slice(11, 16)}`
}

export function supportMessage({ uid, name, email, body, page, userAgent, first = true, at = new Date() }) {
  const text = body.length > 3300 ? body.slice(0, 3300) + '…' : body
  const lines = [`<b>${esc(name)}</b> · ${esc(email)}`, `#u${uid} · ${almatyStamp(at)} (Алматы)`]
  if (first)
    lines.push(
      `Страница: ${esc(page || '—')}`,
      `Устройство: ${esc((userAgent || '—').slice(0, 300))}`,
      '<i>Ответьте на это сообщение через Reply, ответ придёт пользователю в приложение</i>',
    )
  return [...lines, '', esc(text)].join('\n')
}

export const forwardSupport = (msg, opts) => sendTelegram(process.env.SUPPORT_CHAT_ID, supportMessage(msg), opts)
