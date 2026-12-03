import Link from 'next/link'
import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, ReactNode } from 'react'
import { T, Sh } from '@/lib/tokens'
import { Skeleton } from '@/components/ui/LoadingSkeleton'

type PortalCardProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode
  style?: CSSProperties
}

type PortalButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode
  tone?: 'primary' | 'secondary' | 'danger'
  fullWidth?: boolean
}

type PortalLinkButtonProps = {
  children: ReactNode
  href: string
  tone?: 'primary' | 'secondary' | 'danger'
  fullWidth?: boolean
}

type PortalBadgeProps = {
  children: ReactNode
  tone?: 'info' | 'success' | 'warning' | 'neutral' | 'danger'
}

export function PortalCard({ children, style, ...props }: PortalCardProps) {
  const className = ['portal-card', props.className].filter(Boolean).join(' ')
  return (
    <div
      {...props}
      className={className}
      style={{
        background: "var(--surface-glass)",
        backdropFilter: 'blur(22px) saturate(180%)',
        WebkitBackdropFilter: 'blur(22px) saturate(180%)',
        borderRadius: 'var(--radius-xl, 24px)',
        border: "1px solid var(--border)",
        boxShadow: Sh.card,
        padding: 'var(--portal-card-padding, 20px)',
        ...style,
      }}
    >
      {children}
    </div>
  )
}

export function PortalButton({ children, tone = 'secondary', fullWidth = false, style, ...props }: PortalButtonProps) {
  const className = ['portal-button', `portal-button-${tone}`, 'q-button', `q-button-${tone}`, props.className].filter(Boolean).join(' ')
  return (
    <button
      {...props}
      className={className}
      style={{
        width: fullWidth ? '100%' : undefined,
        ...(props.disabled
          ? {
              opacity: 0.6,
              cursor: 'not-allowed',
              boxShadow: 'none',
            }
          : null),
        ...style,
      }}
    >
      {children}
    </button>
  )
}

export function PortalLinkButton({ children, href, tone = 'secondary', fullWidth = false }: PortalLinkButtonProps) {
  return (
    <Link href={href} className={`portal-button portal-button-${tone} q-button q-button-${tone}`} style={{width: fullWidth ? '100%' : undefined}}>
      {children}
    </Link>
  )
}

export function PortalBadge({ children, tone = 'neutral' }: PortalBadgeProps) {
  const tones: Record<NonNullable<PortalBadgeProps['tone']>, CSSProperties> = {
    info: { background: 'var(--primary-soft)', color: T.link },
    success: { background: 'var(--success-soft)', color: T.green },
    warning: { background: 'var(--warning-soft)', color: T.amber },
    neutral: { background: "var(--surface-hover)", color: T.slate },
    danger: { background: 'var(--danger-soft)', color: T.red },
  }

  return (
    <span
      className={`portal-badge portal-badge-${tone}`}
      style={{
        display: 'inline-flex',
        maxWidth: '100%',
        whiteSpace: 'normal',
        overflowWrap: 'anywhere',
        alignItems: 'center',
        gap: '6px',
        padding: '6px 10px',
        borderRadius: '999px',
        fontSize: "13px",
        fontWeight: 700,
        letterSpacing: '0.02em',
        ...tones[tone],
      }}
    >
      {children}
    </span>
  )
}

/** An empty list: what is missing, why, and the next step when there is one. */
export function PortalEmptyState({ title, description, action, visual }: { title: string; description?: string; action?: ReactNode; visual?: ReactNode }) {
  return (
    <div
      className='portal-empty-state'
      style={{
        borderRadius: '18px',
        border: "1px dashed var(--border)",
        background: "var(--surface-subtle)",
        padding: '20px',
        textAlign: 'center',
      }}
    >
      {visual ? <div aria-hidden='true' style={{ display: 'flex', justifyContent: 'center', marginBottom: '10px' }}>{visual}</div> : null}
      <p style={{ margin: '0 0 4px', fontSize: '14px', fontWeight: 700, color: T.navy }}>{title}</p>
      {description ? <p style={{ margin: '0 auto', maxWidth: '440px', fontSize: "13px", color: T.slate, lineHeight: 1.6 }}>{description}</p> : null}
      {action ? <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '8px' }}>{action}</div> : null}
    </div>
  )
}

/** A loading block in the theme's own colours; the page around it states what is loading. */
export function PortalSkeleton({ height = 92 }: { height?: number }) {
  return <Skeleton className='rounded-[18px]' style={{ height: `${height}px` }} />
}
