import styles from './BrandLoader3D.module.css'

const Q = 'M159.782 0C145.075 0 133.152 11.5411 133.152 25.7778V109.556C133.152 120.233 124.21 128.889 113.179 128.889H26.6304C11.9228 128.889 0 140.43 0 154.667V375.989C0 382.826 2.80542 389.383 7.79993 394.216L125.352 508.006C130.347 512.839 137.12 515.556 144.183 515.556H255.274C262.336 515.556 269.11 518.272 274.104 523.105L325.08 572.45C330.075 577.284 336.848 580 343.911 580H388.426C395.488 580 402.262 577.284 407.256 572.45L509.877 473.114C518.266 464.994 512.325 451.111 500.462 451.111H410.487C403.424 451.111 396.651 448.395 391.656 443.562L340.68 394.216C335.686 389.383 328.912 386.667 321.85 386.667H159.782C145.075 386.667 133.152 375.126 133.152 360.889V154.667C133.152 140.43 145.075 128.889 159.782 128.889H372.826C387.534 128.889 399.456 140.43 399.456 154.667V360.889C399.456 375.126 411.379 386.667 426.087 386.667H505.978C520.686 386.667 532.608 375.126 532.608 360.889V139.566C532.608 132.729 529.803 126.173 524.808 121.339L407.256 7.54957C402.262 2.71623 395.488 0 388.426 0H159.782Z'
const LAYERS = 8

/**
 * A small solid Q. `turn` spins it while something loads (pair it with a text status); `float` sways it
 * gently as a brand badge. Decorative only, and still for reduced motion.
 */
export default function BrandLoader3D({ size = 64, motion = 'turn' }: { size?: number; motion?: 'turn' | 'float' }) {
  return <span aria-hidden='true' className={styles.loader} style={{ '--size': `${size}px` } as React.CSSProperties}>
    <span className={motion === 'float' ? styles.float : styles.spin}>
      {Array.from({ length: LAYERS }, (_, i) => LAYERS - 1 - i).map(i => (
        <svg key={i} className={styles.layer} viewBox='0 0 533 580' style={{ transform: `translateZ(${(LAYERS / 2 - i) * 1.6}px)` }}>
          <path d={Q} fill={i === 0 ? '#20B5DF' : i === LAYERS - 1 ? '#20B5DF' : `rgb(${26 - i * 2}, ${150 - i * 10}, ${190 - i * 12})`} />
        </svg>
      ))}
    </span>
  </span>
}
