'use client'

import { useEffect, useState } from 'react'
import TileStack3D from '@/components/brand/TileStack3D'
import { useLocale, useTranslations } from 'next-intl'
import { consultationModalityKey } from '@/lib/appointment-status'
import { useRouter } from 'next/navigation'
import { ApiError, getApiErrorDetail, getDoctorAppointments, isAuthError, type DoctorAppointmentsResponse } from '@/lib/api'
import ClinicalStatusBadge from '@/components/ui/ClinicalStatusBadge'
import { PortalButton } from '@/components/patient/PatientPortalPrimitives'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

export default function DoctorAppointments() {
  const t = useTranslations('doctorAppointmentList'), tModality = useTranslations('consultationModality')
  const dateLocale = useLocale().startsWith('de') ? 'de-DE' : 'en-GB'
  const formatDate = (value: string) => new Date(value).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' })
  const modalityLabel = (modality: string) => { const key = consultationModalityKey(modality); return key ? tModality(key) : modality.replaceAll('_', ' ') }
  const router = useRouter()
  const [result, setResult] = useState<{ key: string; data: DoctorAppointmentsResponse | null; error: string } | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const requestKey = `${statusFilter}:${page}:${revision}`
  const loading = result?.key !== requestKey
  const data = loading ? null : result?.data
  const error = loading ? '' : result?.error

  useEffect(() => {
    let current = true
    getDoctorAppointments(statusFilter || undefined, { page, page_size: 10 })
      .then(appointments => {
        if (!appointments || !Array.isArray(appointments.appointments)) throw new Error('Incomplete appointments response')
        if (current) setResult({ key: requestKey, data: appointments, error: '' })
      })
      .catch(failure => {
        if (!current) return
        if (isAuthError(failure)) { router.replace('/auth/doctor/login'); return }
        setResult({ key: requestKey, data: null, error: (failure instanceof ApiError ? getApiErrorDetail(failure) : null) || t('loadFailed') })
      })
    return () => { current = false }
  }, [router, statusFilter, page, requestKey, t])

  const refresh = () => setRevision(value => value + 1)
  const cards: [string, number | undefined][] = [
    [t('total'), data?.total_count],
    [t('filtered'), data?.filtered_count],
    [t('upcoming'), data?.upcoming_count],
  ]

  return <div className='space-y-6'>
    <header className='flex flex-wrap items-end justify-between gap-4'>
      <div className='min-w-0'><h1 className='text-2xl font-bold text-ink'>{t('title')}</h1><p className='mt-1 text-sm text-muted'>{t('intro')}</p></div>
      <div className='flex flex-wrap items-end gap-3'>
        <div className='grid gap-2'><label htmlFor='appointment-status' className='text-sm font-semibold text-secondary'>{t('statusLabel')}</label>
          <select id='appointment-status' value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1) }} className='min-h-11 max-w-full rounded-xl border border-theme bg-surface px-4 py-2 text-ink'>
            <option value=''>{t('all')}</option><option value='booked'>{t('booked')}</option><option value='scheduled'>{t('scheduled')}</option><option value='completed'>{t('completed')}</option><option value='cancelled'>{t('cancelled')}</option><option value='no_show'>{t('noShow')}</option>
          </select>
        </div>
        <PortalButton type='button' disabled={loading} onClick={refresh}>{t('refresh')}</PortalButton>
      </div>
    </header>

    <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>{cards.map(([label, count]) => <section key={label} aria-label={label} className='rounded-xl border border-theme bg-surface p-5'>
      <h2 className='text-sm font-medium text-secondary'>{label}</h2><p className='mt-2 text-3xl font-bold text-ink'>{count ?? '—'}</p>
      {label === t('upcoming') && <p className='mt-2 text-xs text-muted'>{t('upcomingHint')}</p>}
    </section>)}</div>

    <section aria-labelledby='appointments-title' aria-busy={loading} className='rounded-2xl border border-theme bg-surface p-5 sm:p-6'>
      <h2 id='appointments-title' className='portal-h2'>{t('list')}</h2>
      {loading ? <LoadingSkeleton label={t('loading')} className='mt-4' />
        : error ? <div role='alert' className='rounded-xl border border-theme bg-surface-subtle p-5 text-ink'><p className='mb-4'>{error}</p><PortalButton type='button' onClick={refresh}>{t('retry')}</PortalButton></div>
        : data && <>
          {!data.appointments.length ? <div className='py-8 text-center'>{!statusFilter && <div className='mb-3 flex justify-center'><TileStack3D size={96} /></div>}<h3 className='portal-h3'>{statusFilter ? t('noMatch') : t('none')}</h3><p className='text-muted'>{statusFilter ? t('chooseAll') : t('noneText')}</p>{statusFilter && <PortalButton type='button' onClick={() => { setStatusFilter(''); setPage(1) }}>{t('showAll')}</PortalButton>}</div>
            : <div className='grid gap-3'>{data.appointments.map(appointment => <button key={appointment.appointment_id} type='button' onClick={() => router.push(`/doctor/appointments/${appointment.appointment_id}`)} className='flex w-full flex-col items-start justify-between gap-4 rounded-xl border border-theme bg-canvas p-4 text-left transition-colors hover:bg-surface-subtle sm:flex-row sm:items-center'>
              <span className='flex min-w-0 items-center gap-3'><span aria-hidden className='grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-subtle font-semibold text-ink'>{appointment.patient_name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'PT'}</span>
                <span className='min-w-0'><span className='block break-words font-semibold text-ink'>{appointment.patient_name}</span><span className='block text-sm text-muted'>{formatDate(appointment.start_at)}</span>{appointment.consultation_modality && <span className='mt-1 block text-xs text-secondary'>{modalityLabel(appointment.consultation_modality)}</span>}</span>
              </span><span className='flex shrink-0 items-center gap-3'><ClinicalStatusBadge status={appointment.status} domain='appointment' /><span aria-hidden className='text-muted'>→</span></span>
            </button>)}</div>}
          <div className='mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-theme pt-4'><p className='text-sm text-muted'>{t('pageSummary', { page: data.page, shown: data.appointments.length, total: data.filtered_count })}</p>
            <div className='flex flex-wrap gap-2'><PortalButton type='button' disabled={!data.has_previous} onClick={() => setPage(current => Math.max(1, current - 1))}>{t('previous')}</PortalButton><PortalButton type='button' disabled={!data.has_next} onClick={() => setPage(current => current + 1)}>{t('next')}</PortalButton></div>
          </div>
        </>}
    </section>
  </div>
}
