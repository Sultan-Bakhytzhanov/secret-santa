// Сообщение рассыпается в пыль слева направо: пузырь срезается clip-path, а на линии среза
// вылетают частицы цвета фона и текста. Около секунды. При «уменьшить движение» просто гаснет
type Particle = { x: number; y: number; vx: number; vy: number; start: number; color: string; size: number }

// Системная настройка или выключатель «Анимации» в настройках Gifto
function reduced() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  try {
    return JSON.parse(localStorage.getItem('gifto-settings') || '{}').motion === false
  } catch {
    return false
  }
}

export function dustAway(el: HTMLElement): Promise<void> {
  if (reduced()) {
    el.style.transition = 'opacity 200ms'
    el.style.opacity = '0'
    return new Promise((r) => setTimeout(r, 200))
  }
  const rect = el.getBoundingClientRect()
  const css = getComputedStyle(el)
  const bg = css.backgroundColor
  const fg = css.color
  const pad = { left: 20, right: 140, top: 110, bottom: 30 }
  const w = rect.width + pad.left + pad.right
  const h = rect.height + pad.top + pad.bottom
  const dpr = window.devicePixelRatio || 1
  const canvas = document.createElement('canvas')
  canvas.width = w * dpr
  canvas.height = h * dpr
  Object.assign(canvas.style, {
    position: 'fixed',
    left: rect.left - pad.left + 'px',
    top: rect.top - pad.top + 'px',
    width: w + 'px',
    height: h + 'px',
    pointerEvents: 'none',
    zIndex: '1000',
  })
  document.body.appendChild(canvas)
  const ctx = canvas.getContext('2d')!
  ctx.scale(dpr, dpr)

  const SWEEP = 650 // мс, за которые срез проходит пузырь
  const LIFE = 700 // мс полёта одной частицы
  const step = 3
  const parts: Particle[] = []
  for (let x = 0; x < rect.width; x += step)
    for (let y = 0; y < rect.height; y += step) {
      // скруглённые углы пузыря пропускаем грубо: отрезаем по 4 px с краёв
      if ((x < 4 || x > rect.width - 4) && (y < 4 || y > rect.height - 4)) continue
      parts.push({
        x: x + pad.left,
        y: y + pad.top,
        vx: 40 + Math.random() * 90,
        vy: -(25 + Math.random() * 90),
        start: (x / rect.width) * SWEEP + Math.random() * 90,
        color: Math.random() < 0.22 ? fg : bg,
        size: Math.random() < 0.3 ? 2.5 : 1.8,
      })
    }

  return new Promise((resolve) => {
    const t0 = performance.now()
    const frame = (now: number) => {
      const t = now - t0
      const cut = Math.min(1, t / SWEEP)
      el.style.clipPath = `inset(-2px -2px -2px ${cut * 100}%)`
      ctx.clearRect(0, 0, w, h)
      let alive = false
      for (const p of parts) {
        const age = t - p.start
        if (age < 0) {
          alive = true
          continue
        }
        if (age > LIFE) continue
        alive = true
        const k = age / 1000
        ctx.globalAlpha = 1 - age / LIFE
        ctx.fillStyle = p.color
        // лёгкий снос вверх-вправо с ускорением, как пепел на ветру
        ctx.fillRect(p.x + p.vx * k + 30 * k * k, p.y + p.vy * k - 40 * k * k, p.size, p.size)
      }
      if (alive || cut < 1) requestAnimationFrame(frame)
      else {
        canvas.remove()
        resolve()
      }
    }
    requestAnimationFrame(frame)
  })
}

// Вернуть сообщение, если удаление не удалось
export function restore(el: HTMLElement | null) {
  if (!el) return
  el.style.clipPath = ''
  el.style.opacity = ''
}
