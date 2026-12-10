'use client'
import { useMemo } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { usePortalResource } from '@/lib/use-portal-resource'
import { feeSchedules, type FeeSchedule } from '@/lib/settlement'
import { useDates, useMoney } from '@/i18n/format'
import { PortalBadge, PortalCard } from '@/components/patient/PatientPortalPrimitives'
import { PracticeReadState } from '@/components/practice/PracticeShared'

const SEGMENT_KEYS: Record<string, string> = { GKV_KNOWN: 'gkvKnown', GKV_UNKNOWN: 'gkvUnknown', PRIVATE: 'private' }

/** The platform fees treating entities are charged, read-only: a change is a new schedule with a later start date. */
export default function FeeSchedules({ path }: { path: string }) {
  const t = useTranslations('settlement.schedules')
  const resource = usePortalResource<unknown>(path, false, { abortOnCleanup: true })
  const rows = useMemo(() => feeSchedules(resource.data), [resource.data])
  return <PortalCard>
    <section aria-labelledby='fee-schedules-title' className='grid min-w-0 gap-4'>
      <div>
        <h2 id='fee-schedules-title' className='text-xl font-semibold text-ink'>{t('title')}</h2>
        <p className='mt-2 max-w-3xl text-sm leading-7 text-secondary'>{t('intro')}</p>
      </div>
      {!rows ? <PracticeReadState resource={resource} invalid={!!resource.data && !rows} />
        : rows.length === 0 ? <p className='text-sm text-secondary'>{t('none')}</p>
        : rows.map(row => <Schedule key={row.key} schedule={row} />)}
    </section>
  </PortalCard>
}

function Schedule({ schedule }: { schedule: FeeSchedule }) {
  const t = useTranslations('settlement.schedules'), segments = useTranslations('settlement.statement.segments'), money = useMoney(), dates = useDates(), format = useFormatter()
  const perMinute = schedule.model === 'PER_MINUTE', fees = perMinute ? schedule.per_minute_e4 : schedule.fees_e4
  const minutes = (value: string) => format.number(Number(value), { maximumFractionDigits: 2 })
  const segment = (code: string) => SEGMENT_KEYS[code] ? segments(SEGMENT_KEYS[code]) : code
  const titleId = 'fee-schedule-' + schedule.key.replace(/[^A-Za-z0-9-]/g, '')
  return <article aria-labelledby={titleId} className='grid min-w-0 gap-4 rounded-xl border border-theme p-4'>
    <div className='flex flex-wrap items-start justify-between gap-3'>
      <h3 id={titleId} className='min-w-0 break-words text-lg font-semibold text-ink'>{schedule.key}</h3>
      <PortalBadge tone='info'>{perMinute ? t('modelPerMinute') : schedule.model === 'BANDED_FIXED' ? t('modelFixed') : schedule.model}</PortalBadge>
    </div>
    <dl className='grid min-w-0 gap-3 text-sm sm:grid-cols-4'>
      <div><dt className='text-secondary'>{t('appliesFrom')}</dt><dd className='font-semibold text-ink'>{dates.date(schedule.effective_from + 'T12:00:00Z')}</dd></div>
      <div><dt className='text-secondary'>{t('jurisdiction')}</dt><dd className='font-semibold text-ink'>{schedule.jurisdiction} · {schedule.currency}</dd></div>
      <div><dt className='text-secondary'>{t('vat')}</dt><dd className='font-semibold text-ink'>{t('percent', { value: format.number(Number(schedule.vat_rate_percent), { maximumFractionDigits: 2 }) })}</dd></div>
      <div><dt className='text-secondary'>{t('minimum')}</dt><dd className='font-semibold text-ink'>{t('seconds', { count: schedule.minimum_billable_seconds })}</dd></div>
    </dl>
    {/* Scrolls at narrow widths, so keyboard users can reach it too. */}
    <div className='min-w-0 overflow-x-auto' role='region' aria-label={t('feesCaption', { key: schedule.key })} tabIndex={0}>
      <table className='w-full text-left text-sm'>
        <caption className='sr-only'>{t('feesCaption', { key: schedule.key })}</caption>
        <thead><tr className='text-secondary'><th scope='col' className='py-2 pr-3 font-semibold'>{t('segment')}</th><th scope='col' className='py-2 pr-3 font-semibold'>{perMinute ? t('ratePerMinute') : t('feePerConsultation')}</th><th scope='col' className='py-2 font-semibold'>{t('reference')}</th></tr></thead>
        <tbody>{Object.entries(fees).map(([code, value]) => <tr key={code} className='border-t border-theme text-ink'>
          <th scope='row' className='py-2 pr-3 font-normal'>{segment(code)}</th>
          <td className='py-2 pr-3 font-semibold'>{money.e4(value, schedule.currency)}</td>
          <td className='py-2'>{schedule.reference_e4[code] !== undefined ? money.e4(schedule.reference_e4[code], schedule.currency) : '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {schedule.bands.length > 0 && <div className='grid min-w-0 gap-2'>
      <p id={titleId + '-bands'} className='text-sm leading-7 text-secondary'>{perMinute ? t('bandsCaptionRate') : t('bandsCaption')}</p>
      <div className='min-w-0 overflow-x-auto' role='region' aria-labelledby={titleId + '-bands'} tabIndex={0}><table aria-labelledby={titleId + '-bands'} className='w-full text-left text-sm'>
        <thead><tr className='text-secondary'><th scope='col' className='py-2 pr-3 font-semibold'>{t('band')}</th><th scope='col' className='py-2 pr-3 font-semibold'>{t('jointTime')}</th><th scope='col' className='py-2 font-semibold'>{t('referenceMinutes')}</th></tr></thead>
        <tbody>{schedule.bands.map(band => <tr key={band.number} className='border-t border-theme text-ink'>
          <th scope='row' className='py-2 pr-3 font-normal'>{band.number}</th>
          <td className='py-2 pr-3'>{band.up_to_minutes === null ? t('over', { from: minutes(band.above_minutes) }) : t('range', { from: minutes(band.above_minutes), to: minutes(band.up_to_minutes) })}</td>
          <td className='py-2'>{t('minutes', { value: minutes(band.reference_minutes) })}</td>
        </tr>)}</tbody>
      </table></div>
    </div>}
    {schedule.pending_input && <p className='text-xs leading-6 text-secondary'>{t('pending', { reference: schedule.pending_input })}</p>}
  </article>
}
