'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { usePortalResource } from '@/lib/use-portal-resource'
import { DOCTOR_ROUTES } from '@/constants/doctor-navigation'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

/** The physician's own measures (API /doctor/outcomes): visits, punctuality and documentation. No patient is named. */
type Bucket = { start: string; days: number; held: number; not_held: number; cancelled: number }
type Outcomes = {
  days: number
  visits: { held: number; to_document: number; not_held: number; cancelled: number }
  punctuality: { measured: number; on_time: number; on_time_minutes: number; median_start_delay_minutes: number | null }
  documentation: { measured: number; within_24_hours: number; median_minutes_after_end: number | null }
  series: Bucket[]
}
const PERIODS = [7, 30, 90] as const
const VISITS = [['held', 'held'], ['to_document', 'toDocument'], ['not_held', 'notHeld'], ['cancelled', 'cancelled']] as const
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0

function valid(value: unknown, days: number): value is Outcomes {
  const data = value as Outcomes | null
  return !!data && data.days === days && !!data.visits && ['held', 'to_document', 'not_held', 'cancelled'].every(key => count(data.visits[key as keyof Outcomes['visits']]))
    && !!data.punctuality && count(data.punctuality.measured) && count(data.punctuality.on_time)
    && !!data.documentation && count(data.documentation.measured) && count(data.documentation.within_24_hours)
    && Array.isArray(data.series) && data.series.every(bucket => typeof bucket?.start === 'string' && count(bucket.held) && count(bucket.days))
}

/** A clean top for the axis: 1, 2, 5 × 10ⁿ at or above the largest value. */
function niceMax(value: number) {
  if (value <= 4) return Math.max(1, value)
  const power = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 5, 10].map(step => step * power).find(step => step >= value) ?? value
}

const STYLE = `
.outcomes-viz { --viz-series: #226db5; --viz-track: #d9e7f5; }
:root[data-theme='dark'] .outcomes-viz { --viz-series: #4a9be0; --viz-track: #24425a; }
.outcomes-column:hover .outcomes-bar, .outcomes-column:focus-visible .outcomes-bar { filter: brightness(1.12); }
.outcomes-column:focus-visible { outline: 2px solid var(--focus-ring, #20B5DF); outline-offset: 2px; border-radius: 6px; }
@media (prefers-reduced-motion: no-preference) { .outcomes-frame { transition: opacity .2s ease; } }
`

export default function OutcomesPage() {
  const t = useTranslations('doctorOutcomes')
  const locale = useLocale(), dateLocale = locale.startsWith('de') ? 'de-DE' : 'en-GB'
  const number = new Intl.NumberFormat(dateLocale)
  const [days, setDays] = useState<number>(30)
  const resource = usePortalResource<Outcomes>(`/api/v1/doctor/outcomes?days=${days}`)
  const fresh = valid(resource.data, days) ? resource.data : null
  // Changing the period keeps the previous figures, dimmed, until the new ones arrive.
  const [kept, setKept] = useState<Outcomes | null>(null)
  if (fresh && fresh !== kept) setKept(fresh)
  const shown = fresh ?? kept
  const stale = !fresh && !!kept
  const unexpected = resource.data != null && !fresh

  const duration = (minutes: number | null) => {
    if (minutes === null) return t('duration.none')
    if (minutes < 60) return t('duration.minutes', { minutes })
    if (minutes < 24 * 60) return t('duration.hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
    return t('duration.days', { days: Math.floor(minutes / 1440), hours: Math.floor((minutes % 1440) / 60) })
  }
  const day = (value: string, options: Intl.DateTimeFormatOptions) => new Date(`${value}T12:00:00Z`).toLocaleDateString(dateLocale, { ...options, timeZone: 'UTC' })
  const range = (bucket: Bucket) => {
    if (bucket.days === 1) return day(bucket.start, { weekday: 'short', day: 'numeric', month: 'short' })
    const last = new Date(Date.parse(`${bucket.start}T12:00:00Z`) + (bucket.days - 1) * 86_400_000).toISOString().slice(0, 10)
    return `${day(bucket.start, { day: 'numeric', month: 'short' })} – ${day(last, { day: 'numeric', month: 'short' })}`
  }

  return <div className='flex flex-col gap-6'>
    <style>{STYLE}</style>
    <header>
      <h1 className='m-0 text-2xl font-extrabold tracking-tight text-ink'>{t('title')}</h1>
      <p className='mt-1 max-w-3xl text-sm text-secondary'>{t('intro')}</p>
    </header>

    <div role='group' aria-label={t('period')} className='flex flex-wrap gap-2'>
      {PERIODS.map(period => <button key={period} type='button' aria-pressed={days === period} onClick={() => setDays(period)}
        className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${days === period ? 'border-transparent bg-[var(--primary)] text-white' : 'border-theme bg-surface text-ink'}`}>
        {t('lastDays', { days: period })}
      </button>)}
    </div>

    {!shown && resource.loading && <LoadingSkeleton label={t('loading')} variant='cards' />}
    {(resource.error || unexpected) && <div role='alert' className='rounded-2xl border border-theme bg-surface p-4'>
      <p className='m-0'>{unexpected ? t('unexpected') : resource.errorMessage || t('loadFailed')}</p>
      <button type='button' className='mt-3 min-h-11 text-link underline' onClick={() => resource.retry()}>{t('retry')}</button>
    </div>}

    {shown && <div className='outcomes-viz outcomes-frame flex flex-col gap-6' aria-busy={stale} style={{ opacity: stale ? 0.55 : 1 }}>
      <section aria-labelledby='outcomes-visits' className='flex flex-col gap-3'>
        <h2 id='outcomes-visits' className='m-0 text-lg font-bold text-ink'>{t('visits.title')}</h2>
        <ul className='m-0 grid list-none gap-3 p-0' style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))' }}>
          {VISITS.map(([key, label]) => <li key={key} className='rounded-2xl border border-theme bg-surface p-4'>
            <p className='m-0 text-sm font-medium text-secondary'>{t(`visits.${label}`)}</p>
            <p className='m-0 mt-1 text-3xl font-semibold text-ink'>{number.format(shown.visits[key])}</p>
            <p className='m-0 mt-1 text-xs text-secondary'>{t(`visits.${label}Text`)}</p>
            {key === 'to_document' && shown.visits.to_document > 0 && <Link href={DOCTOR_ROUTES.workspace} className='mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-link underline'>{t('visits.openWorkspace')}</Link>}
          </li>)}
        </ul>
      </section>

      <section aria-labelledby='outcomes-quality' className='grid gap-3' style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))' }}>
        <h2 id='outcomes-quality' className='sr-only'>{t('qualityTitle')}</h2>
        {[
          { key: 'punctuality', part: shown.punctuality.on_time, whole: shown.punctuality.measured,
            text: t('punctuality.text', { minutes: shown.punctuality.on_time_minutes, delay: duration(shown.punctuality.median_start_delay_minutes) }) },
          { key: 'documentation', part: shown.documentation.within_24_hours, whole: shown.documentation.measured,
            text: t('documentation.text', { time: duration(shown.documentation.median_minutes_after_end) }) },
        ].map(meter => <div key={meter.key} className='rounded-2xl border border-theme bg-surface p-4'>
          <p id={`outcomes-${meter.key}`} className='m-0 text-sm font-medium text-secondary'>{t(`${meter.key}.title`)}</p>
          {meter.whole > 0 ? <>
            <p className='m-0 mt-1 text-2xl font-semibold text-ink'>{t('partOf', { part: number.format(meter.part), whole: number.format(meter.whole) })}</p>
            <div role='meter' aria-labelledby={`outcomes-${meter.key}`} aria-valuemin={0} aria-valuemax={meter.whole} aria-valuenow={meter.part}
              aria-valuetext={t('partOf', { part: number.format(meter.part), whole: number.format(meter.whole) })}
              className='mt-3 h-2 overflow-hidden rounded-full' style={{ background: 'var(--viz-track)' }}>
              <div className='h-full rounded-full' style={{ width: `${(meter.part / meter.whole) * 100}%`, background: 'var(--viz-series)' }} />
            </div>
            <p className='m-0 mt-3 text-sm text-secondary'>{meter.text}</p>
          </> : <p className='m-0 mt-2 text-sm text-secondary'>{t(`${meter.key}.empty`)}</p>}
        </div>)}
      </section>

      <SeriesChart series={shown.series} perDay={shown.days === 7} range={range} short={bucket => shown.days === 7
        ? day(bucket.start, { weekday: 'short' }) : day(bucket.start, { day: 'numeric', month: 'short' })} number={number} />

      <p className='m-0 text-sm text-secondary'>{t('privacy')} {t('clinicalMeasures')}</p>
    </div>}
  </div>
}

function SeriesChart({ series, perDay, range, short, number }: { series: Bucket[]; perDay: boolean; range: (bucket: Bucket) => string; short: (bucket: Bucket) => string; number: Intl.NumberFormat }) {
  const t = useTranslations('doctorOutcomes')
  const [active, setActive] = useState<number | null>(null)
  const top = niceMax(Math.max(0, ...series.map(bucket => bucket.held)))
  const peak = series.reduce((best, bucket, index) => bucket.held > series[best].held ? index : best, 0)
  const labelled = (index: number) => series[index].held > 0 && (index === peak || index === series.length - 1)
  const describe = (bucket: Bucket) => t('chart.columnLabel', { range: range(bucket), held: bucket.held, notHeld: bucket.not_held, cancelled: bucket.cancelled })
  const title = perDay ? t('chart.titleDay') : t('chart.titleWeek')
  return <section aria-labelledby='outcomes-chart' className='rounded-2xl border border-theme bg-surface p-4'>
    <h2 id='outcomes-chart' className='m-0 text-lg font-bold text-ink'>{title}</h2>
    <p className='m-0 mt-1 text-sm text-secondary'>{t('chart.subtitle')}</p>
    <div className='mt-4 flex gap-2'>
      <div aria-hidden='true' className='flex h-36 flex-col justify-between text-right text-xs text-secondary' style={{ fontVariantNumeric: 'tabular-nums' }}>
        <span>{number.format(top)}</span><span>0</span>
      </div>
      <div className='relative min-w-0 flex-1'>
        <div aria-hidden='true' className='absolute inset-x-0 top-0 border-t' style={{ borderColor: 'var(--border-subtle, #dfe9ee)' }} />
        <ul className='relative m-0 flex h-36 list-none items-end gap-1 border-b p-0' style={{ borderColor: 'var(--border)' }} aria-label={title}>
          {series.map((bucket, index) => <li key={bucket.start} className='relative flex h-full min-w-0 flex-1 justify-center'>
            <button type='button' className='outcomes-column relative flex h-full w-full min-w-0 items-end justify-center' aria-label={describe(bucket)}
              onPointerEnter={() => setActive(index)} onPointerLeave={() => setActive(current => current === index ? null : current)}
              onFocus={() => setActive(index)} onBlur={() => setActive(current => current === index ? null : current)}>
              {labelled(index) && <span aria-hidden='true' className='absolute text-xs font-semibold text-ink' style={{ bottom: `calc(${(bucket.held / top) * 100}% + 4px)` }}>{number.format(bucket.held)}</span>}
              <span aria-hidden='true' className='outcomes-bar block' style={{ width: 'min(24px, 70%)', height: `${(bucket.held / top) * 100}%`, borderRadius: '4px 4px 0 0', background: 'var(--viz-series)' }} />
            </button>
            {active === index && <div role='tooltip' className='pointer-events-none absolute z-10 w-max max-w-[13rem] rounded-xl border border-theme bg-surface p-3 text-left text-xs shadow-lg'
              style={{ bottom: 'calc(100% + 8px)', ...(index < series.length / 3 ? { left: 0 } : index > (series.length * 2) / 3 ? { right: 0 } : { left: '50%', transform: 'translateX(-50%)' }) }}>
              <p className='m-0 text-secondary'>{range(bucket)}</p>
              <p className='m-0 mt-1 text-ink'><strong className='text-sm'>{number.format(bucket.held)}</strong> {t('chart.held')}</p>
              <p className='m-0 text-secondary'>{t('chart.notHeld', { count: bucket.not_held })} · {t('chart.cancelled', { count: bucket.cancelled })}</p>
            </div>}
          </li>)}
        </ul>
        {series.length <= 7
          ? <div aria-hidden='true' className='mt-1 flex gap-1 text-xs text-secondary'>
            {series.map(bucket => <span key={bucket.start} className='min-w-0 flex-1 truncate text-center'>{short(bucket)}</span>)}
          </div>
          // Too many columns to name each one: the first and last dates bracket the axis; the table and tooltips name the rest.
          : <div aria-hidden='true' className='mt-1 flex justify-between gap-2 text-xs text-secondary'>
            <span>{short(series[0])}</span><span>{short(series[series.length - 1])}</span>
          </div>}
      </div>
    </div>
    <details className='mt-4'>
      <summary className='min-h-11 cursor-pointer py-2 text-sm font-semibold text-link'>{t('chart.showTable')}</summary>
      <div className='overflow-x-auto'>
        <table className='mt-2 w-full border-collapse text-sm'>
          <caption className='sr-only'>{title}</caption>
          <thead><tr className='text-left text-secondary'>
            <th scope='col' className='py-2 pr-3 font-medium'>{t('chart.period')}</th>
            <th scope='col' className='py-2 pr-3 text-right font-medium'>{t('visits.held')}</th>
            <th scope='col' className='py-2 pr-3 text-right font-medium'>{t('visits.notHeld')}</th>
            <th scope='col' className='py-2 text-right font-medium'>{t('visits.cancelled')}</th>
          </tr></thead>
          <tbody style={{ fontVariantNumeric: 'tabular-nums' }}>
            {series.map(bucket => <tr key={bucket.start} className='border-t border-theme'>
              <th scope='row' className='py-2 pr-3 text-left font-normal'>{range(bucket)}</th>
              <td className='py-2 pr-3 text-right'>{number.format(bucket.held)}</td>
              <td className='py-2 pr-3 text-right'>{number.format(bucket.not_held)}</td>
              <td className='py-2 text-right'>{number.format(bucket.cancelled)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </details>
  </section>
}
