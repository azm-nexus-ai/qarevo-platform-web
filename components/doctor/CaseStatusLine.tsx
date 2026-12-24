'use client'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import type { BillingStage } from '@/lib/fee-codes'

export type RecordStage = 'loading' | 'none' | 'draft' | 'amendment' | 'published' | 'unavailable'
type StepState = 'done' | 'current' | 'waiting' | 'unavailable'

/**
 * Where this case stands: consultation → documentation → billing release. The billing step follows the
 * GOÄ fee codes of the appointment (D12) where the API offers them, and otherwise reads "not available
 * yet". "Released" means released for invoicing; it never suggests that anything was billed or paid.
 */
export default function CaseStatusLine({ consultationStatus, record, billing = { kind: 'off' }, feesHref = null }: {
  consultationStatus: string | null
  record: RecordStage
  billing?: BillingStage
  feesHref?: string | null
}) {
  const t = useTranslations('doctorConsultation.caseStatus')
  const dateLocale = useLocale().startsWith('de') ? 'de-DE' : 'en-GB'
  const status = String(consultationStatus || '').toUpperCase()
  const finished = ['ENDED', 'COMPLETED'].includes(status), cancelled = status === 'CANCELLED'
  const billingStep = billingView(billing, finished, dateLocale, t)
  const steps: { key: string; label: string; detail: string; state: StepState; href?: string | null }[] = [
    { key: 'consultation', label: t('consultation'),
      detail: consultationStatus === null ? t('unconfirmed') : cancelled ? t('cancelled') : finished ? t('finished') : status === 'STARTED' ? t('inProgress') : t('scheduled'),
      state: finished ? 'done' : consultationStatus === null || cancelled ? 'unavailable' : 'current' },
    { key: 'documentation', label: t('documentation'),
      detail: record === 'loading' ? t('checking') : record === 'unavailable' ? t('recordUnavailable')
        : record === 'amendment' ? t('amendmentPending') : record === 'published' ? t('published') : record === 'draft' ? t('draftSaved') : t('notStarted'),
      state: record === 'unavailable' ? 'unavailable' : record === 'published' ? 'done' : finished || record === 'draft' || record === 'amendment' ? 'current' : 'waiting' },
    { key: 'billing', label: t('billing'), ...billingStep,
      href: feesHref && ['none', 'draft', 'released'].includes(billing.kind) ? feesHref : null },
  ]
  const marker: Record<StepState, string> = { done: '✓', current: '●', waiting: '○', unavailable: '–' }
  return <ol aria-label={t('label')} className='grid gap-3 rounded-2xl border border-theme bg-surface p-4 sm:grid-cols-3 sm:p-5'>
    {steps.map((step, index) => <li key={step.key} aria-current={step.state === 'current' ? 'step' : undefined}
      className={`flex min-w-0 items-start gap-3 rounded-xl p-3 ${step.state === 'current' ? 'bg-[var(--primary-soft)]' : ''}`}>
      <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-bold ${step.state === 'done' ? 'bg-[var(--primary)] text-white' : step.state === 'current' ? 'border-2 border-[var(--primary)] text-link' : 'border border-theme text-muted'}`}>{marker[step.state]}</span>
      <span className='min-w-0'>
        <span className='block text-xs font-semibold uppercase tracking-wider text-muted'>{t('step', { number: index + 1 })}</span>
        <span className='block font-semibold text-ink'>{step.label}</span>
        <span className={`block text-sm ${step.state === 'unavailable' ? 'text-muted' : 'text-secondary'}`}>{step.detail}</span>
        {step.href && <Link href={step.href} className='mt-1 inline-block text-sm font-semibold text-link underline-offset-2 hover:underline'>{t('openFees')}</Link>}
      </span>
    </li>)}
  </ol>
}

function billingView(billing: BillingStage, finished: boolean, dateLocale: string,
  t: ReturnType<typeof useTranslations<'doctorConsultation.caseStatus'>>): { detail: string; state: StepState } {
  switch (billing.kind) {
    case 'loading': return { detail: t('checking'), state: 'waiting' }
    case 'failed': return { detail: t('billingCheckFailed'), state: 'unavailable' }
    case 'statutory': return { detail: t('billingStatutory'), state: 'unavailable' }
    case 'notHeld': return { detail: t('billingNotHeld'), state: 'unavailable' }
    case 'notStarted': return { detail: t('billingNotStarted'), state: 'waiting' }
    case 'none': return { detail: t('billingNone'), state: finished ? 'current' : 'waiting' }
    case 'draft': return { detail: t('billingDraft'), state: 'current' }
    case 'released': {
      const date = billing.releasedAt ? new Date(billing.releasedAt) : null
      return date && !Number.isNaN(date.getTime())
        ? { detail: t('billingReleasedOn', { date: date.toLocaleDateString(dateLocale, { dateStyle: 'medium' }) }), state: 'done' }
        : { detail: t('billingReleased'), state: 'done' }
    }
    default: return { detail: t('billingUnavailable'), state: 'unavailable' }
  }
}
