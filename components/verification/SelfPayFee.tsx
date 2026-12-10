'use client'
import { useState, type FormEvent } from 'react'
import { apiPut } from '@/lib/api'
import { usePracticeAction } from '@/lib/use-practice-action'
import { object, practiceControl } from '@/lib/practice'
import { feeMinor, feeBasisProblem, type VerificationOverview } from '@/lib/treating-entity'
import { PortalBadge, PortalButton, PortalCard } from '@/components/patient/PatientPortalPrimitives'
import { FieldFeedback, ValidationSummary, focusValidation } from '@/components/ui/ValidationFeedback'
import { ActionFeedback } from '@/components/practice/PracticeShared'
import { useVerificationText } from './useVerificationText'

type Fee = { minor: number | null; basis: string; reference: boolean }

/** The price a self-pay patient sees and confirms before booking; the owner sets it or keeps the jurisdiction's reference. */
export default function SelfPayFee({ base, data, refresh }: { base: string; data: VerificationOverview; refresh: () => void }) {
  const { t, dateLocale } = useVerificationText(), entity = data.practice.entity, currency = entity.currency
  const suspended = data.practice.status === 'SUSPENDED', action = usePracticeAction(base + ':self-pay-fee')
  const shown: Fee = { minor: entity.self_pay_fee_minor ?? null, basis: entity.self_pay_fee_basis ?? '', reference: entity.self_pay_fee_is_reference !== false }
  const money = (minor: number) => new Intl.NumberFormat(dateLocale, { style: 'currency', currency }).format(minor / 100)
  const typed = (minor: number | null) => minor == null ? '' : (minor / 100).toFixed(2).replace('.', dateLocale === 'de-DE' ? ',' : '.')
  const [amount, setAmount] = useState(() => shown.reference ? '' : typed(shown.minor)), [basis, setBasis] = useState(() => shown.reference ? '' : shown.basis)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const save = (fee: number | null, feeBasis: string | null) => action.run(signal => apiPut(`${base}/self-pay-fee`, { fee_minor: fee, basis: feeBasis }, undefined, signal), result => {
    if (!object(result) || typeof result.self_pay_fee_is_reference !== 'boolean' || (fee !== null && (result.self_pay_fee_minor !== fee || result.self_pay_fee_is_reference))
      || (fee === null && !result.self_pay_fee_is_reference)) throw new Error(t('fee.unconfirmed'))
    setAmount(typed(fee)); setBasis(fee === null ? '' : feeBasis ?? '')
    return fee === null ? t('fee.restored') : t('fee.saved', { amount: money(fee) })
  }, refresh)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const minor = feeMinor(amount), next: Record<string, string> = {}
    if (minor === null) next.amount = t('fee.amountError')
    if (feeBasisProblem(basis)) next.basis = t('fee.basisError')
    setErrors(next); if (Object.keys(next).length) { focusValidation(event.currentTarget); return }
    void save(minor, basis.trim() || null)
  }
  return <PortalCard>
    <section aria-labelledby='self-pay-fee-title' className='grid gap-4'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h2 id='self-pay-fee-title' className='text-xl font-semibold text-ink'>{t('fee.title')}</h2>
          <p className='mt-2 text-sm leading-7 text-secondary'>{t('fee.intro')}</p>
        </div>
        <PortalBadge tone={shown.reference ? 'neutral' : 'success'}>{shown.reference ? t('fee.reference') : t('fee.own')}</PortalBadge>
      </div>
      <dl className='grid min-w-0 gap-3 text-sm sm:grid-cols-2'>
        <div className='min-w-0'><dt className='text-secondary'>{t('fee.current')}</dt><dd className='text-2xl font-extrabold text-ink'>{shown.minor != null ? money(shown.minor) : t('fee.none')}</dd></div>
        {shown.basis && <div className='min-w-0'><dt className='text-secondary'>{t('fee.basis')}</dt><dd className='break-words font-semibold text-ink'>{shown.basis}</dd></div>}
      </dl>
      {shown.reference && <p className='text-sm leading-7 text-secondary'>{shown.minor != null ? t('fee.referenceNote') : t('fee.noReference')}</p>}
      {suspended ? <p role='status' className='text-sm leading-7 text-ink'>{t('fee.suspended')}</p> : <form noValidate onSubmit={submit} aria-busy={action.busy} className='grid gap-4'>
        <ValidationSummary errors={errors} />
        <div className='grid min-w-0 gap-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]'>
          <div className='min-w-0'>
            <label htmlFor='self-pay-fee-amount' className='mb-2 block text-sm font-semibold text-ink'>{t('requiredLabel', { label: t('fee.amountLabel', { currency }) })}</label>
            <input id='self-pay-fee-amount' inputMode='decimal' autoComplete='off' maxLength={8} value={amount} onChange={event => setAmount(event.target.value)} className={practiceControl}
              aria-invalid={!!errors.amount} aria-describedby='self-pay-fee-amount-hint self-pay-fee-amount-error' />
            <FieldFeedback name='self-pay-fee-amount' error={errors.amount} hint={t('fee.amountHint')} />
          </div>
          <div className='min-w-0'>
            <label htmlFor='self-pay-fee-basis' className='mb-2 block text-sm font-semibold text-ink'>{t('optionalLabel', { label: t('fee.basis') })}</label>
            <input id='self-pay-fee-basis' maxLength={200} value={basis} onChange={event => setBasis(event.target.value)} className={practiceControl}
              aria-invalid={!!errors.basis} aria-describedby='self-pay-fee-basis-hint self-pay-fee-basis-error' />
            <FieldFeedback name='self-pay-fee-basis' error={errors.basis} hint={t('fee.basisHint')} />
          </div>
        </div>
        <ActionFeedback action={action} />
        <div className='flex flex-wrap gap-3'>
          <PortalButton type='submit' tone='primary' disabled={action.busy}>{action.busy ? t('fee.saving') : t('fee.save')}</PortalButton>
          {!shown.reference && <PortalButton type='button' disabled={action.busy} onClick={() => { setErrors({}); void save(null, null) }}>{t('fee.useReference')}</PortalButton>}
        </div>
      </form>}
    </section>
  </PortalCard>
}
