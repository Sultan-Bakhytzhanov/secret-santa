import { useEffect, useState } from 'react'

// Установка Gifto как приложения (PWA). Android и Chrome присылают beforeinstallprompt: сохраняем его
// и показываем свою кнопку. На iPhone такого события нет, там подсказка «Поделиться → На экран Домой»
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: InstallPrompt | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())

export function setupPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPrompt
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    emit()
  })
  // В разработке (Vite) service worker не нужен: он мешал бы горячей перезагрузке
  if ('serviceWorker' in navigator && import.meta.env.PROD)
    window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}))
}

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true
const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

// 'prompt' — можно показать системное окно установки; 'ios' — нужна подсказка; null — кнопка не нужна
export function useInstall() {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick((n) => n + 1)
    listeners.add(f)
    return () => void listeners.delete(f)
  }, [])
  const mode: 'prompt' | 'ios' | null = isStandalone() ? null : deferred ? 'prompt' : isIos() ? 'ios' : null
  const install = async () => {
    if (!deferred) return
    const d = deferred
    deferred = null
    await d.prompt()
    await d.userChoice.catch(() => null)
    emit()
  }
  return { mode, install }
}
