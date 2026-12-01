import styles from './JourneyStack3D.module.css'

/**
 * The four steps of an audience's journey as stacked cards in isometric 3D: the first step in
 * front, later steps rising behind it. Pure CSS (no WebGL, nothing to download). It mirrors the
 * numbered steps listed in text below it, so it is hidden from assistive technology. Under 640px
 * and with reduced motion it becomes a flat, still stack.
 */
export default function JourneyStack3D({ steps, label }: { steps: string[]; label: string }) {
  return <div aria-hidden='true' className={styles.scene} data-label={label}>
    <ol className={styles.stack}>
      {steps.map((title, index) => <li key={title} className={styles.card} style={{ '--i': index, '--n': steps.length } as React.CSSProperties}>
        <span className={styles.number}>{index + 1}</span>
        <span className={styles.title}>{title}</span>
      </li>)}
    </ol>
  </div>
}
