import styles from './JourneyMotif.module.css'

export type Motif = 'patients' | 'physicians' | 'practices'

/* Heartbeat: two complexes either side of the mark, which sits in the middle of the stage. */
const ECG = 'M0 60 H38 l6 -5 l6 5 H62 l5 -32 l7 62 l6 -42 l5 12 H104 q10 -12 20 0 H276 l6 -5 l6 5 H300 l5 -32 l7 62 l6 -42 l5 12 H342 q10 -12 20 0 H400'
/* Network: practices, physicians and patients around the hub. */
const NODES = [[46, 30], [62, 96], [128, 18], [272, 102], [338, 26], [356, 88]] as const
const SLOTS = Array.from({ length: 11 }, (_, index) => index)

/**
 * The animated layer behind the 3D mark on each overview page, so each audience has its own scene:
 * a heartbeat for patients, sonar pulses over open consultation slots for physicians, and a
 * network sending data into the hub for practices. SVG and CSS only; colour from `currentColor`.
 */
export default function JourneyMotif({ kind }: { kind: Motif }) {
  return <span className={styles.motif} data-kind={kind}>
    <svg viewBox='0 0 400 120' preserveAspectRatio='xMidYMid meet' focusable='false'>
      {kind === 'patients' && <>
        <path d={ECG} className={styles.ecgBase} pathLength={1000} />
        <path d={ECG} className={styles.ecgTrace} pathLength={1000} />
      </>}
      {kind === 'physicians' && <>
        {[0, 1, 2].map(index => <circle key={index} cx='200' cy='60' r='34' className={styles.sonar} style={{ animationDelay: `${index * 1.3}s` }} />)}
        <circle cx='200' cy='60' r='50' className={styles.dial} />
        {SLOTS.map(index => <rect key={index} x={30 + index * 32} y='104' width='22' height='6' rx='3'
          className={index % 3 === 1 ? styles.slotOpen : styles.slot} style={{ animationDelay: `${index * 0.25}s` }} />)}
      </>}
      {kind === 'practices' && <>
        {NODES.map(([x, y], index) => <g key={index}>
          <line x1={x} y1={y} x2='200' y2='60' className={styles.link} />
          <line x1={x} y1={y} x2='200' y2='60' className={styles.flow} style={{ animationDelay: `${index * 0.35}s` }} />
          <circle cx={x} cy={y} r='6' className={styles.node} style={{ animationDelay: `${index * 0.5}s` }} />
          <circle cx={x} cy={y} r='2.2' className={styles.core} />
        </g>)}
      </>}
    </svg>
  </span>
}
