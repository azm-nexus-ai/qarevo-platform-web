'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ApiError, apiGet, getApiErrorDetail, getApiErrorRequestId, isAuthError } from '@/lib/api'
import { usePortalAction } from '@/lib/portal-action'
import SupportReference from '@/components/ui/SupportReference'
import { PortalBadge, PortalButton } from '@/components/patient/PatientPortalPrimitives'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

/** The pilot gate (API /admin/pilot-readiness): what is in place and who acts next. Super and operations admins. */
type Status = 'ready' | 'missing' | 'decision'
type Check = { key: string; status: Status; deliverable: number | null; facts: Record<string, unknown> }
type Readiness = { real_patient_data: boolean; counts: Record<Status, number>; checks: Check[] }
const KNOWN = new Set(['real_patient_data', 'data_residency', 'clinical_safety', 'video_provider', 'legal_texts',
  'account_erasure', 'file_storage', 'admin_two_factor', 'shared_sign_in_limit', 'service_tokens', 'service_signing_keys',
  'passkey_domain', 'aws_access_key'])
const STATUSES: Status[] = ['missing', 'decision', 'ready']
const TONE = { ready: 'success', missing: 'warning', decision: 'info' } as const
const camel = (key: string) => key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())

function valid(value: unknown): value is Readiness {
  const data = value as Readiness | null
  return !!data && typeof data.real_patient_data === 'boolean' && Array.isArray(data.checks)
    && data.checks.every(check => typeof check?.key === 'string' && STATUSES.includes(check.status))
}

export default function PilotReadinessPage() {
  const t = useTranslations('adminPilotReadiness')
  const router = useRouter()
  const captureAction = usePortalAction()
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ revision: number; data: Readiness | null; error: string; requestId: string | null; forbidden: boolean } | null>(null)
  const loading = result?.revision !== revision
  const data = loading ? null : result?.data

  useEffect(() => {
    let current = true
    const action = captureAction()
    apiGet<Readiness>('/api/v1/admin/pilot-readiness')
      .then(value => {
        if (!current || !action.isCurrent()) return
        if (!valid(value)) throw new Error(t('unexpected'))
        setResult({ revision, data: value, error: '', requestId: null, forbidden: false })
      })
      .catch(failure => {
        if (!current || !action.isCurrent()) return
        if (isAuthError(failure)) { router.replace('/auth/admin/login'); return }
        const forbidden = failure instanceof ApiError && failure.status === 403
        setResult({ revision, data: null, error: forbidden ? '' : getApiErrorDetail(failure) || t('loadFailed'), requestId: getApiErrorRequestId(failure), forbidden })
      })
    return () => { current = false }
  }, [captureAction, revision, router, t])

  const fact = (check: Check) => {
    const facts = check.facts ?? {}
    if (check.key === 'data_residency' && Array.isArray(facts.problems) && facts.problems.length)
      return <ul className='mt-2 list-disc space-y-1 pl-5 text-sm text-muted'>{facts.problems.map(problem => <li key={String(problem)} className='break-words'><code>{String(problem)}</code></li>)}</ul>
    if (check.key === 'video_provider' && facts.provider) return <p className='mt-2 text-sm text-muted'>{t('facts.provider', { provider: String(facts.provider) })}</p>
    if (check.key === 'file_storage' && facts.region) return <p className='mt-2 text-sm text-muted'>{t('facts.region', { region: String(facts.region) })}</p>
    if (check.key === 'shared_sign_in_limit' && facts.store) return <p className='mt-2 text-sm text-muted'>{t('facts.store', { store: String(facts.store) })}</p>
    if (check.key === 'passkey_domain' && facts.rp_id) return <p className='mt-2 text-sm text-muted break-words'>{t('facts.rpId', { rpId: String(facts.rp_id) })}</p>
    if (check.key === 'real_patient_data' && facts.environment) return <p className='mt-2 text-sm text-muted'>{t('facts.environment', { environment: String(facts.environment) })}</p>
    if (check.key === 'legal_texts' && Array.isArray(facts.drafts) && facts.drafts.length)
      return <p className='mt-2 text-sm text-muted'>{t('facts.drafts', { count: facts.drafts.length })}</p>
    return null
  }

  return <div className='grid gap-6'>
    <header className='flex flex-wrap items-start justify-between gap-3'>
      <div className='min-w-0'>
        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 1.85rem)', margin: 0, overflowWrap: 'anywhere' }}>{t('title')}</h1>
        <p className='mt-2 max-w-3xl text-sm leading-6 text-muted'>{t('description')}</p>
      </div>
      <PortalButton type='button' disabled={loading} onClick={() => setRevision(value => value + 1)}>{t('refresh')}</PortalButton>
    </header>
    <section aria-labelledby='pilot-checks-title' aria-busy={loading} className='rounded-2xl border border-theme bg-surface p-5 sm:p-6'>
      <h2 id='pilot-checks-title' className='portal-h2'>{t('checksTitle')}</h2>
      {loading ? <LoadingSkeleton label={t('loading')} rows={6} className='mt-4' />
        : result?.forbidden ? <p className='mt-3 text-sm text-muted'>{t('forbidden')}</p>
          : result?.error ? <div role='alert' className='mt-3 rounded-xl border border-theme bg-surface-subtle p-4'>
            <p className='mb-3 text-ink'>{result.error}</p><SupportReference requestId={result.requestId} />
            <PortalButton type='button' onClick={() => setRevision(value => value + 1)}>{t('retry')}</PortalButton>
          </div>
            : data && <>
              <p className='mt-2 text-sm text-muted' role='status'>
                {data.real_patient_data ? t('declared') : t('synthetic')} {t('summary', { ready: data.counts?.ready ?? 0, missing: data.counts?.missing ?? 0, decision: data.counts?.decision ?? 0 })}
              </p>
              <ul className='mt-5 grid gap-3' aria-label={t('checksTitle')}>
                {[...data.checks].sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)).map(check => {
                  const known = KNOWN.has(check.key), name = camel(check.key)
                  return <li key={check.key} className='min-w-0 rounded-xl border border-theme bg-canvas p-4'>
                    <div className='flex flex-wrap items-start justify-between gap-3'>
                      <h3 className='portal-h3 m-0 min-w-0'>{known ? t(`check.${name}.title`) : check.key.replaceAll('_', ' ')}</h3>
                      <PortalBadge tone={TONE[check.status]}>{t(`status.${check.status}`)}</PortalBadge>
                    </div>
                    {known && <p className='mt-2 text-sm leading-6 text-ink'>{t(`check.${name}.${check.status}`)}</p>}
                    {fact(check)}
                    {check.deliverable != null && <p className='mt-2 text-xs font-semibold text-muted'>{t('deliverable', { number: check.deliverable })}</p>}
                  </li>
                })}
              </ul>
            </>}
    </section>
  </div>
}
