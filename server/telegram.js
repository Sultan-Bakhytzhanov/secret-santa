// Telegram-бот Gifto. Сейчас пересылает обращения в поддержку в чат команды,
// дальше на нём же можно строить уведомления: sendTelegram(chatId, html).
// Токен только в окружении сервера (TELEGRAM_BOT_TOKEN), в логи и ответы он не попадает
const API = 'https://api.telegram.org'
const LIMIT = 4096 // предел длины сообщения в Telegram

export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

// Отправить сообщение с HTML-разметкой. Никогда не бросает исключение: ошибка Telegram не должна ломать запрос пользователя
export async function sendTelegram(chatId, html, { token = process.env.TELEGRAM_BOT_TOKEN, fetchImpl = fetch } = {}) {
  if (!token || !chatId) return { ok: false, skipped: true }
  try {
    const r = await fetchImpl(`${API}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: html.length > LIMIT ? html.slice(0, LIMIT - 1) + '…' : html,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    })
    const data = await r.json().catch(() => ({}))
    if (!r.ok || !data.ok) {
      console.error('[telegram] ошибка', r.status, data.description || '')
      return { ok: false }
    }
    return { ok: true }
  } catch (e) {
    console.error('[telegram] нет связи с Telegram:', e?.cause?.code || e?.name || 'error')
    return { ok: false }
  }
}

// Время по Алматы (UTC+5), как в остальном проекте
export function almatyStamp(d = new Date()) {
  const t = new Date(d.getTime() + 5 * 3600 * 1000).toISOString()
  return `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)} ${t.slice(11, 16)}`
}

export function supportMessage({ id, name, email, body, page, userAgent, at = new Date() }) {
  const text = body.length > 3300 ? body.slice(0, 3300) + '…' : body
  return [
    `<b>Обращение в поддержку #${id}</b>`,
    `От: ${esc(name)} &lt;${esc(email)}&gt;`,
    `Страница: ${esc(page || '—')}`,
    `Устройство: ${esc((userAgent || '—').slice(0, 300))}`,
    `Время: ${almatyStamp(at)} (Алматы)`,
    '',
    esc(text),
  ].join('\n')
}

// Переслать обращение в чат поддержки (SUPPORT_CHAT_ID). Без переменных ничего не делает
export const forwardSupport = (ticket, opts) => sendTelegram(process.env.SUPPORT_CHAT_ID, supportMessage(ticket), opts)
