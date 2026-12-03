'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { usePortalResource } from '@/lib/use-portal-resource'
import { ADMIN_ROUTES } from '@/constants/admin-navigation'
import type { TwoFactorStatus } from './TwoFactorSettings'

const valid = (value: unknown): value is TwoFactorStatus => {
  const data = value as Partial<TwoFactorStatus> | null
  return !!data && typeof data.enabled === 'boolean' && typeof data.recovery_codes_remaining === 'number'
}

/** The administrator's second sign-in step on the settings page; set-up and recovery codes stay on the security page. */
export default function AdminTwoFactorSummary() {
  const t = useTranslations('adminSettings.twoFactor')
  const resource = usePortalResource<unknown>('/api/v1/admin/security/two-factor')
  const status = valid(resource.data) ? resource.data : null
  return <section aria-labelledby='admin-two-factor' className='grid gap-4 rounded-2xl border border-theme bg-surface p-4 shadow-sm sm:p-6'>
    <div className='flex flex-wrap items-start justify-between gap-3'>
      <h3 id='admin-two-factor' className='portal-h3 m-0'>{t('title')}</h3>
      {status && <span className='inline-flex min-h-7 items-center rounded-full border border-theme bg-surface-subtle px-2.5 text-xs font-bold text-secondary'>
        {status.enabled ? t('appOn') : t('emailOnly')}</span>}
    </div>
    {status
      ? <p className='m-0 max-w-[64ch] text-sm leading-relaxed text-secondary'>
        {status.enabled ? t('appOnBody', { count: status.recovery_codes_remaining }) : t('emailOnlyBody')}</p>
      : resource.loading
        ? <p role='status' className='m-0 text-sm text-secondary'>{t('loading')}</p>
        : <p role='alert' className='m-0 text-sm text-secondary'>{resource.error ? t('loadFailed') : t('unexpected')}{' '}
          <button type='button' className='min-h-11 text-link underline' onClick={() => resource.retry()}>{t('retry')}</button></p>}
    <div>
      <Link href={ADMIN_ROUTES.security} className='q-button q-button-secondary'>
        {status && !status.enabled ? t('setUp') : t('manage')}
      </Link>
    </div>
  </section>
}
