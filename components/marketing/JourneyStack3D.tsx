'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import QarevoMark3D from '@/components/brand/QarevoMark3D'
import JourneyMotif, { type Motif } from './JourneyMotif'
import styles from './JourneyStack3D.module.css'

/**
 * A journey card in layers: a stage with the 3D Qarevo mark and an animated motif for the
 * audience (heartbeat, sonar or network), the number of steps with a line for the page, and the
 * steps as nodes on a glowing rail. The card leans towards a mouse pointer with a moving highlight,
 * and its layers sit at different depths, so they shift against each other. One button pauses all
 * of its motion (WCAG 2.2.2); it is still under reduced motion and pauses off-screen.
 * `decorative` hides the list from assistive technology where the same steps follow as text;
 * `current` marks the step the visitor is on; `compact` suits narrow columns.
 */
export default function JourneyStack3D({ steps, headline, caption, current, decorative = false, tone = 'surface', compact = false, motif }: {
  steps: string[]; headline: string; caption?: string; current?: number; decorative?: boolean
  tone?: 'surface' | 'onDark'; compact?: boolean; motif?: Motif
}) {
  const t = useTranslations('brand3d')
  const frame = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLElement>(null)
  const [paused, setPaused] = useState(false)
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    const node = card.current, area = frame.current
    if (!node || !area) return
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer?.observe(node)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => observer?.disconnect()
    let raf = 0
    const target = { x: 0, y: 0 }, current = { x: 0, y: 0 }
    const step = () => {
      current.x += (target.x - current.x) * 0.12
      current.y += (target.y - current.y) * 0.12
      node.style.setProperty('--tilt-x', `${(current.y * -7).toFixed(2)}deg`)
      node.style.setProperty('--tilt-y', `${(current.x * 9).toFixed(2)}deg`)
      node.style.setProperty('--glare-x', `${(50 + current.x * 50).toFixed(1)}%`)
      node.style.setProperty('--glare-y', `${(50 + current.y * 50).toFixed(1)}%`)
      raf = Math.abs(target.x - current.x) + Math.abs(target.y - current.y) > 0.002 ? requestAnimationFrame(step) : 0
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const box = area.getBoundingClientRect()
      target.x = Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width) * 2 - 1))
      target.y = Math.max(-1, Math.min(1, ((event.clientY - box.top) / box.height) * 2 - 1))
      node.dataset.active = 'true'
      if (!raf) raf = requestAnimationFrame(step)
    }
    const leave = () => { target.x = 0; target.y = 0; delete node.dataset.active; if (!raf) raf = requestAnimationFrame(step) }
    area.addEventListener('pointermove', move, { passive: true })
    area.addEventListener('pointerleave', leave)
    return () => { area.removeEventListener('pointermove', move); area.removeEventListener('pointerleave', leave); cancelAnimationFrame(raf); observer?.disconnect() }
  }, [])

  const still = paused || !visible
  return <div ref={frame} className={styles.frame}>
    <figure ref={card} className={styles.card} data-tone={tone} data-compact={compact || undefined} data-paused={still ? 'true' : 'false'}>
      <span className={styles.glare} aria-hidden='true' />
      {compact
        ? <figcaption className={styles.head}>
          <span className={styles.markLayer}><QarevoMark3D size={56} controls={false} paused={still} /></span>
          <Summary count={steps.length} headline={headline} caption={caption} />
        </figcaption>
        : <figcaption className={styles.headStacked}>
          <span className={styles.stage} aria-hidden='true'>
            {motif && <JourneyMotif kind={motif} />}
            <span className={styles.markLayer}><QarevoMark3D size={84} controls={false} paused={still} /></span>
          </span>
          <Summary count={steps.length} headline={headline} caption={caption} />
        </figcaption>}
      <ol className={styles.steps} aria-hidden={decorative || undefined}>
        {steps.map((title, index) => <li key={title} className={styles.step} data-current={index === current || undefined}
          aria-current={!decorative && index === current ? 'step' : undefined} style={{ '--i': index } as React.CSSProperties}>
          <span className={styles.node} aria-hidden='true'>{index + 1}</span>
          <span className={styles.pill}>{title}</span>
        </li>)}
      </ol>
      <button type='button' className={styles.toggle} aria-pressed={paused} onClick={() => setPaused(value => !value)}
        aria-label={paused ? t('play') : t('pause')} title={paused ? t('play') : t('pause')}>
        <span aria-hidden='true'>{paused ? '▶' : '❚❚'}</span>
      </button>
    </figure>
  </div>
}

function Summary({ count, headline, caption }: { count: number; headline: string; caption?: string }) {
  return <span className={styles.summary}>
    <span className={styles.count}><span className={styles.number}>{count}</span><span className={styles.headline}>{headline}</span></span>
    {caption && <span className={styles.caption}>{caption}</span>}
  </span>
}
