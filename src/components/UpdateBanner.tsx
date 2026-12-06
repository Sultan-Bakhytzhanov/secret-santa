import { useEffect, useState } from 'react'
import { tr } from '../language'

// Плашка «Вышла новая версия»: запоминаем версию сервера при открытии вкладки и раз в 2 минуты
// (и при возвращении на вкладку) сверяем её с /api/health. После деплоя версия меняется
const CHECK_MS = 2 * 60 * 1000
async function serverVersion(): Promise<string | null> {
  try {
    const r = await fetch('/api/health', { cache: 'no-store' })
    const j = await r.json()
    return typeof j.version === 'string' ? j.version : null
  } catch {
    return null
  }
}

export default function UpdateBanner() {
  const [fresh, setFresh] = useState(false)
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    let mine: string | null = null
    let stop = false
    const check = async () => {
      const v = await serverVersion()
      if (stop || !v || v === 'dev') return
      if (!mine) mine = v
      else if (v !== mine) setFresh(true)
    }
    void check()
    const t = setInterval(check, CHECK_MS)
    const onVisible = () => document.visibilityState === 'visible' && void check()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stop = true
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  if (!fresh || hidden) return null
  return (
    <div className="update-banner" role="status">
      <span className="grow">
        <strong>{tr('Вышла новая версия Gifto', 'Gifto жаңа нұсқасы шықты', 'A new version of Gifto is out')}</strong>
        <span>
          {tr(
            'Обновите страницу, чтобы получить исправления',
            'Түзетулерді алу үшін бетті жаңартыңыз',
            'Reload to get the latest fixes',
          )}
        </span>
      </span>
      <button type="button" className="update-banner-btn" onClick={() => location.reload()}>
        {tr('Обновить', 'Жаңарту', 'Reload')}
      </button>
      <button
        type="button"
        className="update-banner-close"
        aria-label={tr('Закрыть', 'Жабу', 'Close')}
        onClick={() => setHidden(true)}
      >
        ×
      </button>
    </div>
  )
}
