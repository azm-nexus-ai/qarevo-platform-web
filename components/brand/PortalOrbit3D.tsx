'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Building2, HeartPulse, Stethoscope } from 'lucide-react'
import styles from './PortalOrbit3D.module.css'

const ORBITS = [
  { key: 'patients', Icon: HeartPulse, tilt: 66, yaw: 0, start: 200, speed: 28 },
  { key: 'physicians', Icon: Stethoscope, tilt: 58, yaw: 62, start: 110, speed: 36 },
  { key: 'practices', Icon: Building2, tilt: 62, yaw: -60, start: 300, speed: 44 },
] as const

/** Fixed, deterministic depth field: no random values, so server and browser render the same. */
const PARTICLES = Array.from({ length: 26 }, (_, index) => ({
  x: (index * 37) % 100, y: (index * 61 + 13) % 100, z: ((index * 29) % 9) - 4, size: 2 + (index % 3), delay: (index % 7) * 0.9,
}))

/**
 * The care network in orbit: patients, physicians and practices circle a glowing Qarevo core on
 * three tilted orbits, light sweeps along each ring, and a field of points sits at different
 * depths. The scene leans towards a mouse pointer, and the option a visitor hovers or focuses on
 * the page lights up its orbit (CSS `:has`, no extra script). Decorative: hidden from assistive
 * technology except the pause button (WCAG 2.2.2); still under reduced motion; paused off-screen.
 */
export default function PortalOrbit3D({ size = 340 }: { size?: number }) {
  const t = useTranslations('brand3d')
  const ref = useRef<HTMLDivElement>(null)
  const [paused, setPaused] = useState(false)
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer?.observe(node)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => observer?.disconnect()
    let frame = 0
    const target = { x: 0, y: 0 }, current = { x: 0, y: 0 }
    const step = () => {
      current.x += (target.x - current.x) * 0.08
      current.y += (target.y - current.y) * 0.08
      node.style.setProperty('--lean-x', `${(current.y * -9).toFixed(2)}deg`)
      node.style.setProperty('--lean-y', `${(current.x * 12).toFixed(2)}deg`)
      frame = Math.abs(target.x - current.x) + Math.abs(target.y - current.y) > 0.001 ? requestAnimationFrame(step) : 0
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const box = node.getBoundingClientRect()
      target.x = Math.max(-1, Math.min(1, (event.clientX - (box.left + box.width / 2)) / (window.innerWidth / 2)))
      target.y = Math.max(-1, Math.min(1, (event.clientY - (box.top + box.height / 2)) / (window.innerHeight / 2)))
      if (!frame) frame = requestAnimationFrame(step)
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(frame); observer?.disconnect() }
  }, [])

  return <div ref={ref} className={styles.root} style={{ '--size': `${size}px` } as React.CSSProperties} data-paused={paused || !visible ? 'true' : 'false'}>
    <div className={styles.scene} aria-hidden='true'>
      <div className={styles.world}>
        <div className={styles.field}>
          {PARTICLES.map((particle, index) => <span key={index} className={styles.particle}
            style={{ left: `${particle.x}%`, top: `${particle.y}%`, '--z': particle.z, '--dot': `${particle.size}px`, animationDelay: `${particle.delay}s` } as React.CSSProperties} />)}
        </div>
        <div className={styles.core}>
          <span className={styles.glow} />
          <span className={styles.halo} />
          <span className={styles.halo} data-late='true' />
          <span className={styles.orb} />
          <span className={styles.mark} />
        </div>
        {ORBITS.map(({ key, Icon, tilt, yaw, start, speed }) => <div key={key} className={`${styles.orbit} ${styles[key]}`}
          style={{ '--tilt': `${tilt}deg`, '--yaw': `${yaw}deg`, '--start': `${start}deg`, '--speed': `${speed}s` } as React.CSSProperties}>
          <span className={styles.ring} />
          <span className={styles.sweep} />
          <span className={styles.satellite}>
            <span className={styles.chip}><Icon size={22} strokeWidth={1.8} /></span>
            <span className={styles.label}>{t(`orbit.${key}`)}</span>
          </span>
        </div>)}
      </div>
    </div>
    <button type='button' className={styles.toggle} aria-pressed={paused} onClick={() => setPaused(value => !value)}
      aria-label={paused ? t('play') : t('pause')} title={paused ? t('play') : t('pause')}>
      <span aria-hidden='true'>{paused ? '▶' : '❚❚'}</span>
    </button>
  </div>
}
