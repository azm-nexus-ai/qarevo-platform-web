import styles from './TileStack3D.module.css'

/**
 * Three brand tiles stacked in isometric 3D (cyan, aqua, pale), for empty states and onboarding.
 * Pure CSS, decorative and hidden from assistive technology; floats gently unless reduced motion is preferred.
 */
export default function TileStack3D({ size = 120, className }: { size?: number; className?: string }) {
  return <div aria-hidden='true' className={`${styles.scene} ${className ?? ''}`} style={{ '--size': `${size}px` } as React.CSSProperties}>
    <div className={styles.iso}>
      <span className={`${styles.tile} ${styles.base}`} />
      <span className={`${styles.tile} ${styles.middle}`} />
      <span className={`${styles.tile} ${styles.top}`}><span className={styles.plus} /></span>
    </div>
  </div>
}
