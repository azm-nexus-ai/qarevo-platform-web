'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Check, HeartPulse, Mail, ShieldCheck, UserRound } from 'lucide-react'
import styles from './OnboardingDeck3D.module.css'

const CARDS = [
  { key: 'personal', Icon: UserRound },
  { key: 'contact', Icon: Mail },
  { key: 'health', Icon: HeartPulse },
  { key: 'coverage', Icon: ShieldCheck },
] as const

/**
 * The profile being built, as a deck of four glass cards in depth: finished steps are
 * lit and ticked, the current one lifts towards the viewer, the rest wait behind. It
 * leans towards a mouse pointer. Restrained by design: no endless motion (the entrance
 * settles within two seconds, so no pause control is needed), still under reduced
 * motion, flat on small screens, decorative (the page states the step in text).
 */
export default function OnboardingDeck3D({ current }: { current: 0 | 1 | 2 | 3 }) {
  const t = useTranslations('brand3d.deck')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = ref.current
    if (!node || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    const target = { x: 0, y: 0 }, now = { x: 0, y: 0 }
    const step = () => {
      now.x += (target.x - now.x) * 0.1; now.y += (target.y - now.y) * 0.1
      node.style.setProperty('--lean-x', `${(now.y * -8).toFixed(2)}deg`)
      node.style.setProperty('--lean-y', `${(now.x * 10).toFixed(2)}deg`)
      frame = Math.abs(target.x - now.x) + Math.abs(target.y - now.y) > 0.002 ? requestAnimationFrame(step) : 0
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const box = node.getBoundingClientRect()
      target.x = Math.max(-1, Math.min(1, (event.clientX - (box.left + box.width / 2)) / (window.innerWidth / 3)))
      target.y = Math.max(-1, Math.min(1, (event.clientY - (box.top + box.height / 2)) / (window.innerHeight / 3)))
      if (!frame) frame = requestAnimationFrame(step)
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(frame) }
  }, [])

  return <div ref={ref} className={styles.root} aria-hidden='true'>
    <div className={styles.deck}>
      {CARDS.map(({ key, Icon }, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'next'
        return <div key={key} className={styles.card} data-state={state} style={{ '--i': index, '--offset': index - current } as React.CSSProperties}>
          <span className={styles.icon}>{state === 'done' ? <Check size={18} strokeWidth={2.4} /> : <Icon size={18} strokeWidth={1.9} />}</span>
          <span className={styles.text}>
            <span className={styles.label}>{t(key)}</span>
            <span className={styles.state}>{t(state)}</span>
          </span>
          <span className={styles.bar}><span style={{ width: state === 'done' ? '100%' : state === 'current' ? '45%' : '0%' }} /></span>
        </div>
      })}
    </div>
  </div>
}
