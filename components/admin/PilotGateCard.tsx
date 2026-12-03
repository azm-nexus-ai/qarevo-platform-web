'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { usePortalResource } from '@/lib/use-portal-resource'
import { ADMIN_ROUTES } from '@/constants/admin-navigation'

/** The pilot gate at a glance on the admin dashboard; only for the roles that can open the full checklist. */
type Counts = { ready: number; missing: number; decision: number }
const valid = (value: unknown): value is { real_patient_data: boolean; counts: Counts } => {
  const data = value as { real_patient_data?: unknown; counts?: Record<string, unknown> } | null
  return !!data && typeof data.real_patient_data === 'boolean' && !!data.counts
    && ['ready', 'missing', 'decision'].every(key => typeof data.counts?.[key] === 'number')
}

export default function PilotGateCard() {
  const t = useTranslations('adminPilotReadiness')
  const resource = usePortalResource<unknown>('/api/v1/admin/pilot-readiness')
  // Compliance and support administrators cannot open the checklist (403), so they do not get the card either;
  // other refusals leave the dashboard as it was. Only an outage offers a retry here.
  if (resource.errorStatus !== null && resource.errorStatus < 500) return null
  const data = valid(resource.data) ? resource.data : null
  if (!data && !resource.error && resource.data === null) return null
  const open = data ? data.counts.missing + data.counts.decision : 0
  return <section aria-labelledby='pilot-gate-card' className='flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-theme bg-surface p-6'>
    <div className='min-w-0 flex-1' style={{ minWidth: 'min(100%, 260px)' }}>
      <h2 id='pilot-gate-card' className='m-0 text-base font-bold text-ink'>{t('checksTitle')}</h2>
      {data
        ? <p className='m-0 mt-1 text-sm text-secondary'>{data.real_patient_data ? t('declared') : t('synthetic')} {t('summary', data.counts)}</p>
        : <p role='alert' className='m-0 mt-1 text-sm text-secondary'>{resource.error ? resource.errorMessage || t('loadFailed') : t('unexpected')}{' '}
          <button type='button' className='min-h-11 text-link underline' onClick={() => resource.retry()}>{t('retry')}</button></p>}
    </div>
    {data && <Link href={ADMIN_ROUTES.pilotReadiness} className='inline-flex min-h-11 items-center rounded-xl border border-theme px-4 text-sm font-semibold text-link'>
      {open > 0 ? t('card.open', { count: open }) : t('card.view')}
    </Link>}
  </section>
}
