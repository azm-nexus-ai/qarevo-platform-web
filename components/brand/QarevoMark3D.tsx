'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import styles from './QarevoMark3D.module.css'

const LAYERS = 9

/**
 * The Qarevo mark with depth: stacked masked faces give it thickness, the front face carries the
 * brand gradient and a slow sheen, and it floats and turns gently. Starts as one flat mark (no
 * layout shift) and gains its layers once it scrolls into view. Paused off-screen; still and
 * without controls under reduced motion; otherwise a pause button (WCAG 2.2.2).
 */
export default function QarevoMark3D({ size = 96, className, controls = true, paused: pausedOutside = false }: {
  size?: number; className?: string
  /** false when a surrounding component offers one pause button for all of its motion. */
  controls?: boolean; paused?: boolean
}) {
  const t = useTranslations('brand3d')
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [ready, setReady] = useState(false)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    const node = ref.current
    if (!node || typeof IntersectionObserver === 'undefined') { setReady(true); return }
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting)
      if (entry.isIntersecting) setReady(true)
    }, { rootMargin: '120px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return <div ref={ref} className={`${styles.root} ${className ?? ''}`} style={{ '--size': `${size}px` } as React.CSSProperties}
    data-paused={paused || pausedOutside || !visible ? 'true' : 'false'}>
    <div className={styles.scene} aria-hidden='true'>
      <div className={styles.float}>
        <div className={styles.turn}>
          {ready && Array.from({ length: LAYERS }, (_, index) => <span key={index} className={styles.side} style={{ '--d': LAYERS - index } as React.CSSProperties} />)}
          <span className={styles.face} />
          {ready && <span className={styles.sheen} />}
        </div>
      </div>
      <span className={styles.shadow} />
    </div>
    {controls && <button type='button' className={styles.toggle} aria-pressed={paused} onClick={() => setPaused(value => !value)}
      aria-label={paused ? t('play') : t('pause')} title={paused ? t('play') : t('pause')}>
      <span aria-hidden='true'>{paused ? '▶' : '❚❚'}</span>
    </button>}
  </div>
}
