import type { KeyboardEvent } from 'react'

// Поле ввода чатов и эльфа. На компьютере Enter отправляет, Shift+Enter переносит строку.
// На телефоне (сенсорный экран) Enter переносит строку, отправка — кнопкой
export const sendsOnEnter = (e: KeyboardEvent<HTMLTextAreaElement>) =>
  e.key === 'Enter' &&
  !e.shiftKey &&
  !e.nativeEvent.isComposing &&
  !(typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches)

// Поле растёт по тексту до 5 строк, дальше прокрутка. Высота уходит в CSS-переменную --composer-h
const MAX = 132
export function autoGrow(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.setProperty('--composer-h', '46px')
  const h = Math.min(Math.max(el.scrollHeight, 46), MAX)
  el.style.setProperty('--composer-h', h + 'px')
  el.style.overflowY = el.scrollHeight > MAX ? 'auto' : 'hidden'
}
