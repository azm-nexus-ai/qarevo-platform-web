'use client'
import { useTranslations } from 'next-intl'

export type RecordStage = 'loading' | 'none' | 'draft' | 'published'
type StepState = 'done' | 'current' | 'waiting' | 'unavailable'

/**
 * Where this case stands: consultation → documentation → billing. Billing release is shown as not yet
 * available until fee codes and invoicing are set up; it never suggests that anything was billed.
 */
export default function CaseStatusLine({ consultationStatus, record }: { consultationStatus: string; record: RecordStage }) {
  const t = useTranslations('doctorConsultation.caseStatus')
  const status = String(consultationStatus || '').toUpperCase()
  const finished = ['ENDED', 'COMPLETED'].includes(status), cancelled = status === 'CANCELLED'
  const steps: { key: string; label: string; detail: string; state: StepState }[] = [
    { key: 'consultation', label: t('consultation'),
      detail: cancelled ? t('cancelled') : finished ? t('finished') : status === 'STARTED' ? t('inProgress') : t('scheduled'),
      state: finished ? 'done' : cancelled ? 'unavailable' : 'current' },
    { key: 'documentation', label: t('documentation'),
      detail: record === 'loading' ? t('checking') : record === 'published' ? t('published') : record === 'draft' ? t('draftSaved') : t('notStarted'),
      state: record === 'published' ? 'done' : finished || record === 'draft' ? 'current' : 'waiting' },
    { key: 'billing', label: t('billing'), detail: t('billingUnavailable'), state: 'unavailable' },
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
      </span>
    </li>)}
  </ol>
}
