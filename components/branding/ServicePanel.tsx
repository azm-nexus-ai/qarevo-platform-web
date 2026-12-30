import type { ReactNode } from 'react'
import styles from './ServicePanel.module.css'

/** Only the portal supplies presentation. Never spread a service payload onto the DOM. */
export default function ServicePanel({ titleId, busy, children, className }: {
  titleId: string
  busy: boolean
  children: ReactNode
  className?: string
}) {
  return <section className={[styles.panel, className].filter(Boolean).join(' ')}
    aria-labelledby={titleId} aria-busy={busy}>{children}</section>
}
