import QarevoMark3D from '@/components/brand/QarevoMark3D'
import styles from './JourneyStack3D.module.css'

/**
 * A journey card: the 3D Qarevo mark, the number of steps with a line that fits the page, and the
 * steps as a gently tilted stack. Each step card carries its own tilt (no shared 3D context that a
 * browser could flatten), so the text faces the reader. `decorative` hides the list from assistive
 * technology where the same steps follow as text; `current` marks the step the visitor is on;
 * `compact` suits narrow columns such as the registration side panel.
 */
export default function JourneyStack3D({ steps, headline, caption, current, decorative = false, tone = 'surface', compact = false }: {
  steps: string[]; headline: string; caption?: string; current?: number; decorative?: boolean; tone?: 'surface' | 'onDark'; compact?: boolean
}) {
  return <figure className={styles.card} data-tone={tone} data-compact={compact || undefined}>
    <figcaption className={styles.head}>
      <QarevoMark3D size={compact ? 56 : 76} />
      <div className={styles.summary}>
        <p className={styles.count}><span className={styles.number}>{steps.length}</span><span className={styles.headline}>{headline}</span></p>
        {caption && <p className={styles.caption}>{caption}</p>}
      </div>
    </figcaption>
    <ol className={styles.steps} aria-hidden={decorative || undefined}>
      {steps.map((title, index) => <li key={title} className={styles.step} data-current={index === current || undefined}
        aria-current={!decorative && index === current ? 'step' : undefined} style={{ '--i': index, '--n': steps.length } as React.CSSProperties}>
        <span className={styles.stepNumber} aria-hidden='true'>{index + 1}</span>
        <span className={styles.stepTitle}>{title}</span>
      </li>)}
    </ol>
  </figure>
}
