'use client'
import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { usePortalResource } from '@/lib/use-portal-resource'
import { object } from '@/lib/practice'
import { useDates } from '@/i18n/format'
import { PortalBadge, PortalButton, PortalCard } from '@/components/patient/PatientPortalPrimitives'

type Attendance = { joint_seconds: number; clinician_seconds: number; patient_seconds: number; first_joint_at: string | null; ended_at: string | null; final: boolean }

const seconds = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0
const instant = (value: unknown): value is string | null => value === null || (typeof value === 'string' && !Number.isNaN(Date.parse(value)))

/** `undefined` when the response is not an attendance answer at all; `null` when nothing was recorded yet. */
function attendance(value: unknown): Attendance | null | undefined {
  if (!object(value) || !('attendance' in value)) return undefined
  const row = value.attendance
  if (row === null) return null
  if (!object(row) || !seconds(row.joint_seconds) || !seconds(row.clinician_seconds) || !seconds(row.patient_seconds)
    || !instant(row.first_joint_at) || !instant(row.ended_at) || typeof row.final !== 'boolean') return undefined
  return { joint_seconds: row.joint_seconds, clinician_seconds: row.clinician_seconds, patient_seconds: row.patient_seconds,
    first_joint_at: row.first_joint_at, ended_at: row.ended_at, final: row.final }
}

/** Who was connected and for how long, from the video service's join and leave events. */
export default function CallAttendance({ consultationId }: { consultationId: string }) {
  const t = useTranslations('callAttendance'), dates = useDates()
  // While a call is open the figures change, so they are re-read every 30 s (only while the page is visible).
  const [open, setOpen] = useState(false)
  const resource = usePortalResource<unknown>(`/api/v1/consultations/${encodeURIComponent(consultationId)}/attendance`, false,
    { refreshOnFocus: true, abortOnCleanup: true, refreshIntervalMs: open ? 30_000 : 0 })
  const record = useMemo(() => attendance(resource.data), [resource.data])
  const isOpen = Boolean(record && !record.final)
  if (isOpen !== open) setOpen(isOpen)
  const duration = (total: number) => total >= 3600 ? t('hours', { hours: Math.floor(total / 3600), minutes: Math.floor(total % 3600 / 60) })
    : total >= 60 ? (total % 60 ? t('minutes', { minutes: Math.floor(total / 60), seconds: total % 60 }) : t('minutesOnly', { minutes: total / 60 }))
    : t('seconds', { seconds: total })
  const failed = resource.error || (resource.data !== null && record === undefined)

  return <PortalCard>
    <section aria-labelledby='call-attendance-title'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h2 id='call-attendance-title' className='text-xl font-semibold text-ink'>{t('title')}</h2>
          <p className='mt-1 text-sm leading-7 text-secondary'>{t('intro')}</p>
        </div>
        {record ? <PortalBadge tone={record.final ? 'success' : 'info'}>{record.final ? t('ended') : t('open')}</PortalBadge> : null}
      </div>
      {failed ? <div className='mt-4 flex flex-wrap items-center gap-3'>
          <p role='alert' className='text-sm text-ink'>{t('loadFailed')}</p>
          <PortalButton type='button' onClick={resource.retry}>{t('retry')}</PortalButton>
        </div>
        : record === undefined ? <p className='mt-4 text-sm text-secondary'>{t('loading')}</p>
        : record === null ? <p className='mt-4 text-sm text-secondary'>{t('none')}</p>
        : <>
          <dl className='mt-4 grid gap-4 sm:grid-cols-2'>
            <div className='sm:col-span-2'><dt className='text-sm text-secondary'>{t('together')}</dt><dd className='text-3xl font-extrabold text-ink'>{duration(record.joint_seconds)}</dd></div>
            <div><dt className='text-sm font-medium text-secondary'>{t('you')}</dt><dd className='mt-1 text-ink'>{duration(record.clinician_seconds)}</dd></div>
            <div><dt className='text-sm font-medium text-secondary'>{t('patient')}</dt><dd className='mt-1 text-ink'>{duration(record.patient_seconds)}</dd></div>
            <div><dt className='text-sm font-medium text-secondary'>{t('firstJoint')}</dt><dd className='mt-1 text-ink'>{record.first_joint_at ? dates.dateTime(record.first_joint_at) : t('notYet')}</dd></div>
            <div><dt className='text-sm font-medium text-secondary'>{t('endedAt')}</dt><dd className='mt-1 text-ink'>{record.ended_at ? dates.dateTime(record.ended_at) : t('stillOpen')}</dd></div>
          </dl>
          <p className='mt-4 text-sm leading-7 text-secondary'>{record.final ? t('finalNote') : t('openNote')}</p>
        </>}
    </section>
  </PortalCard>
}
