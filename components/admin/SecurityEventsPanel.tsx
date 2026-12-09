'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { apiGet, getApiErrorDetail, getApiErrorRequestId, isAuthError } from '@/lib/api'
import { ACCOUNT_CHANGED, readAccountScope } from '@/lib/account-storage'
import { usePortalAction } from '@/lib/portal-action'
import SupportReference from '@/components/ui/SupportReference'
import { PortalBadge, PortalButton } from '@/components/patient/PatientPortalPrimitives'
import { intlLocale } from '@/lib/intl-locale'

/** Sign-ins and account security (API /admin/audit-logs/security-events): super and compliance admins only. */
type SecurityEvent = {
  id: string; created_at: string | null; event_type: string; success: boolean
  account_email: string | null; account_type: 'admin' | 'clinician' | 'practice' | 'patient' | null
  ip_address: string | null; device: string | null; details: Record<string, string>
}
type SecurityPage = { can_view: boolean; events: SecurityEvent[]; total_count: number; has_next: boolean; has_previous: boolean }
const PAGE_SIZE = 25
const ACCOUNTS = ['admin', 'clinician', 'practice', 'patient'] as const
const KNOWN_EVENTS = new Set(['LOGIN_SUCCESS', 'LOGIN_FAILURE', 'LOGOUT', 'REGISTER', 'REGISTER_FAILURE', 'PASSWORD_RESET_REQUEST',
  'PASSWORD_RESET_SUCCESS', 'PASSWORD_RESET_FAILURE', 'EMAIL_VERIFIED', 'EMAIL_VERIFICATION_FAILED', 'PHONE_VERIFIED',
  'PHONE_VERIFICATION_FAILED', 'TOKEN_REUSE_DETECTED', 'AUTH_PROVIDER_LINKED', 'PRACTICE_LOGIN_SUCCESS',
  'PRACTICE_LOGIN_CHALLENGE', 'PRACTICE_LOGIN_CODE_FAILURE', 'PRACTICE_LOGIN_LIMITED', 'PRACTICE_LOGOUT'])
const subscribeAccount = (changed: () => void) => {
  window.addEventListener(ACCOUNT_CHANGED, changed); window.addEventListener('storage', changed)
  return () => { window.removeEventListener(ACCOUNT_CHANGED, changed); window.removeEventListener('storage', changed) }
}
const adminScope = () => readAccountScope('admin')

export default function SecurityEventsPanel() {
  const scope = useSyncExternalStore(subscribeAccount, adminScope, () => null)
  return scope ? <SecurityEventsContent key={scope} /> : null
}

function SecurityEventsContent() {
  const t = useTranslations('securityEvents'), dateLocale = intlLocale(useLocale())
  const router = useRouter()
  const captureAction = usePortalAction()
  const [account, setAccount] = useState('')
  const [outcome, setOutcome] = useState('')
  const [offset, setOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; data: SecurityPage | null; error: string; requestId: string | null } | null>(null)
  const key = JSON.stringify([account, outcome, offset, revision])
  const loading = result?.key !== key
  const data = loading ? null : result?.data
  const error = loading ? '' : result?.error
  const time = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(dateLocale) : t('unavailable')
  const eventLabel = (type: string) => KNOWN_EVENTS.has(type) ? t(`event.${type.toLowerCase().replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())}`) : type.toLowerCase().replace(/_/g, ' ')

  useEffect(() => {
    let current = true
    const action = captureAction()
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) })
    if (account) params.set('account', account)
    if (outcome) params.set('outcome', outcome)
    apiGet<SecurityPage>('/api/v1/admin/audit-logs/security-events?' + params)
      .then(page => {
        if (!current || !action.isCurrent()) return
        if (typeof page?.can_view !== 'boolean' || !Array.isArray(page.events)) throw new Error(t('unexpected'))
        setResult({ key, data: page, error: '', requestId: null })
      })
      .catch(failure => {
        if (!current || !action.isCurrent()) return
        if (isAuthError(failure)) { router.replace('/auth/admin/login'); return }
        setResult({ key, data: null, error: getApiErrorDetail(failure) || t('loadFailed'), requestId: getApiErrorRequestId(failure) })
      })
    return () => { current = false }
  }, [account, captureAction, key, offset, outcome, router, t])

  const select = 'min-h-11 w-full rounded-xl border border-theme bg-canvas px-3 py-2 text-ink'
  return <section aria-labelledby='security-events-title' aria-busy={loading} className='rounded-2xl border border-theme bg-surface p-5 sm:p-6'>
    <div className='mb-5 flex flex-wrap items-start justify-between gap-3'>
      <div className='min-w-0'><h2 id='security-events-title' className='portal-h2'>{t('title')}</h2><p className='text-sm leading-6 text-muted'>{t('description')}</p></div>
      <PortalButton type='button' disabled={loading} onClick={() => setRevision(value => value + 1)}>{t('refresh')}</PortalButton>
    </div>
    {data?.can_view !== false && <div className='mb-5 grid gap-4 sm:grid-cols-2 lg:max-w-2xl'>
      <div><label htmlFor='security-account' className='mb-2 block text-sm font-semibold text-ink'>{t('accountLabel')}</label>
        <select id='security-account' value={account} onChange={event => { setAccount(event.target.value); setOffset(0) }} className={select}>
          <option value=''>{t('allAccounts')}</option>{ACCOUNTS.map(value => <option key={value} value={value}>{t(`account.${value}`)}</option>)}
        </select></div>
      <div><label htmlFor='security-outcome' className='mb-2 block text-sm font-semibold text-ink'>{t('outcomeLabel')}</label>
        <select id='security-outcome' value={outcome} onChange={event => { setOutcome(event.target.value); setOffset(0) }} className={select}>
          <option value=''>{t('allOutcomes')}</option><option value='success'>{t('succeeded')}</option><option value='failure'>{t('failed')}</option>
        </select></div>
    </div>}
    {loading ? <p role='status' className='py-6 text-muted'>{t('loading')}</p>
      : error ? <div role='alert' className='rounded-xl border border-theme bg-surface-subtle p-4'><p className='mb-3 text-ink'>{error}</p><SupportReference requestId={result?.requestId} /><PortalButton type='button' onClick={() => setRevision(value => value + 1)}>{t('retry')}</PortalButton></div>
        : data?.can_view === false ? <p className='text-sm text-muted'>{t('ownersOnly')}</p>
          : data && <>
            {!data.events.length ? <div className='rounded-xl border border-theme bg-canvas p-5'><h3 className='portal-h3'>{t('empty')}</h3><p className='text-sm text-muted'>{account || outcome ? t('noMatch') : t('emptyDescription')}</p></div>
              : <ul className='grid gap-3' aria-label={t('listLabel')}>{data.events.map(entry => <li key={entry.id} className='min-w-0 rounded-xl border border-theme bg-canvas p-4'>
                <div className='mb-3 flex flex-wrap items-center justify-between gap-3'>
                  <p className='min-w-0 font-semibold text-ink'>{eventLabel(entry.event_type)}</p>
                  <PortalBadge tone={entry.success ? 'success' : 'warning'}>{entry.success ? t('succeeded') : t('failed')}</PortalBadge>
                </div>
                <dl className='grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4'>
                  <div className='min-w-0'><dt className='text-xs font-semibold text-muted'>{t('when')}</dt><dd className='mt-1 text-sm text-ink'><time dateTime={entry.created_at ?? undefined}>{time(entry.created_at)}</time></dd></div>
                  <div className='min-w-0'><dt className='text-xs font-semibold text-muted'>{t('accountField')}</dt><dd className='mt-1 break-all text-sm text-ink'>{entry.account_email ?? t('unknownAccount')}{entry.account_type ? ` · ${t(`account.${entry.account_type}`)}` : ''}</dd></div>
                  <div className='min-w-0'><dt className='text-xs font-semibold text-muted'>{t('address')}</dt><dd className='mt-1 break-all text-sm text-ink'>{entry.ip_address ?? t('unavailable')}</dd></div>
                  <div className='min-w-0'><dt className='text-xs font-semibold text-muted'>{t('device')}</dt><dd className='mt-1 text-sm text-ink'>{entry.device ?? t('unavailable')}</dd></div>
                </dl>
                {entry.details?.mfa && <p className='mt-3 text-xs text-muted'>{t('mfaMethod', { method: entry.details.mfa })}</p>}
              </li>)}</ul>}
            <div className='mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-theme pt-4'>
              <p className='text-sm text-muted'>{t('showing', { shown: data.events.length, total: data.total_count })}</p>
              <div className='flex flex-wrap gap-2'>
                <PortalButton type='button' disabled={!data.has_previous} onClick={() => setOffset(value => Math.max(0, value - PAGE_SIZE))}>{t('previous')}</PortalButton>
                <PortalButton type='button' disabled={!data.has_next} onClick={() => setOffset(value => value + PAGE_SIZE)}>{t('next')}</PortalButton>
              </div>
            </div>
          </>}
  </section>
}
