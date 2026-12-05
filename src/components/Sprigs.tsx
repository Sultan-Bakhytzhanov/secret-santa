import { useEffect, useRef } from 'react'
export default function Sprigs({ motion, snow }: { motion: boolean; snow: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !motion || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const shell = el.parentElement!
    let last = 0,
      angle = 0,
      v = 0,
      raf = 0
    const positions = new WeakMap<HTMLElement, number>()
    const branches = el.querySelectorAll<HTMLElement>('.sprig-anchor')
    const animate = () => {
      v = (v - angle * 0.12) * 0.8
      angle += v
      branches[0].style.transform = `rotate(${angle}deg)`
      branches[1].style.transform = `rotate(${-angle * 0.8}deg)`
      if (Math.abs(angle) + Math.abs(v) > 0.035) raf = requestAnimationFrame(animate)
      else {
        raf = 0
        angle = v = 0
        branches.forEach((b) => (b.style.transform = ''))
      }
    }
    const scroll = (e: Event) => {
      const t = e.target
      if (!(t instanceof HTMLElement) || !t.classList.contains('scroll')) return
      const delta = t.scrollTop - (positions.get(t) ?? 0)
      positions.set(t, t.scrollTop)
      if (Math.abs(delta) < 2) return
      v = Math.max(-0.5, Math.min(0.5, v + delta * 0.012))
      if (!raf) raf = requestAnimationFrame(animate)
      if (snow && Math.abs(delta) > 5 && performance.now() - last > 240) {
        last = performance.now()
        for (let i = 0; i < 2; i++) {
          const n = document.createElement('i')
          n.className = 'sprig-particle'
          const right = i % 2 === 0
          n.style.cssText = `left:${right ? el.clientWidth - 12 - Math.random() * 75 : 12 + Math.random() * 75}px;top:${13 + Math.random() * 17}px;width:4px;height:4px`
          el.append(n)
          n.animate(
            [
              { transform: 'translate(0,0)', opacity: 0.85 },
              { transform: `translate(${right ? -15 : 15}px,70px)`, opacity: 0 },
            ],
            { duration: 950, easing: 'ease-out' },
          ).onfinish = () => n.remove()
        }
      }
    }
    shell.addEventListener('scroll', scroll, true)
    return () => {
      shell.removeEventListener('scroll', scroll, true)
      cancelAnimationFrame(raf)
      branches.forEach((b) => (b.style.transform = ''))
      el.querySelectorAll('i').forEach((n) => n.remove())
    }
  }, [motion, snow])
  return (
    <div ref={ref} className="sprig-decor" aria-hidden="true">
      <span className="sprig-anchor left">
        <img className="sprig" src="/gifto/sprig.svg" alt="" />
      </span>
      <span className="sprig-anchor right">
        <img className="sprig" src="/gifto/sprig.svg" alt="" />
      </span>
    </div>
  )
}
