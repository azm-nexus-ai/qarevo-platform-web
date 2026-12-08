'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE } from '@/i18n/locale'
import { createHealthMetric, deleteHealthMetric, getApiErrorDetail, updateHealthMetric, type HealthMetric } from '@/lib/api'
import { usePatientResource } from '@/lib/use-patient-resource'
import { METRIC_TYPES, formatMetricValue, fromLocalInputValue, humanizeMetricType, isFutureReading, metricTypeFor, normalizeMetricValue, toLocalInputValue } from '@/lib/health-metrics'
import PatientPortalShell from '@/components/patient/PatientPortalShell'
import { PortalEmptyState } from '@/components/patient/PatientPortalPrimitives'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

const PATH = '/api/v1/patient/health-metrics'
type Editing = { mode: 'add' } | { mode: 'edit'; metric: HealthMetric }

function useMetricText() {
  const t = useTranslations('healthMetrics'), locale = useLocale()
  const english = locale.startsWith('en')
  return useMemo(() => ({
    t,
    locale,
    typeLabel: (type: string) => {
      const known = metricTypeFor(type)
      if (known) return t(known.key)
      // Unknown codes read as English, so other languages get a neutral label.
      return english ? humanizeMetricType(type) || t('otherType') : t('otherType')
    },
    time: (iso: string) => {
      const date = new Date(iso)
      return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE })
    },
    value: (metric: Pick<HealthMetric, 'value' | 'unit'>) => `${formatMetricValue(metric.value, locale)} ${metric.unit}`.trim(),
  }), [t, locale, english])
}

export default function HealthMetricsPage() {
  const text = useMetricText(), { t } = text
  const resource = usePatientResource<HealthMetric[]>(PATH, true)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [deleting, setDeleting] = useState<HealthMetric | null>(null)
  const [notice, setNotice] = useState('')
  const metrics = useMemo(() => (Array.isArray(resource.data) ? resource.data : []), [resource.data])
  const latest = useMemo(() => {
    const seen = new Map<string, HealthMetric>()
    for (const metric of metrics) if (!seen.has(metric.metric_type)) seen.set(metric.metric_type, metric)
    return [...seen.values()]
  }, [metrics])
  const invalid = !resource.loading && !resource.error && resource.data != null && !Array.isArray(resource.data)

  const addButton = <button type='button' onClick={() => { setNotice(''); setEditing({ mode: 'add' }) }}
    className='q-button q-button-primary'>{t('add')}</button>

  let body
  if (resource.loading) body = <LoadingSkeleton label={t('loading')} variant='cards' rows={4} />
  else if (resource.error || invalid) body = <div role='alert' className='rounded-2xl border border-theme bg-surface p-5'>
    <p className='font-semibold'>{t('loadFailed')}</p>
    <button type='button' onClick={resource.retry} className='mt-3 min-h-11 rounded-xl border border-theme px-4'>{t('retry')}</button>
  </div>
  else if (metrics.length === 0) body = <PortalEmptyState title={t('emptyTitle')} description={t('emptyText')} action={addButton} />
  else body = <>
    <section aria-labelledby='metrics-latest' className='grid gap-3'>
      <h2 id='metrics-latest' className='text-lg font-semibold'>{t('latest')}</h2>
      <ul className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
        {latest.map(metric => <li key={metric.metric_type} className='rounded-2xl border border-theme bg-surface p-4'>
          <p className='text-sm text-muted'>{text.typeLabel(metric.metric_type)}</p>
          <p className='mt-1 text-2xl font-bold'>{text.value(metric)}</p>
          <p className='mt-1 text-sm text-muted'>{text.time(metric.recorded_at)}</p>
        </li>)}
      </ul>
    </section>
    <section aria-labelledby='metrics-history' className='grid gap-3'>
      <h2 id='metrics-history' className='text-lg font-semibold'>{t('history')}</h2>
      <ul className='grid gap-3'>
        {metrics.map(metric => {
          const type = text.typeLabel(metric.metric_type), time = text.time(metric.recorded_at)
          return <li key={metric.id} className='flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-theme bg-surface p-4'>
            <div className='min-w-0'>
              <p className='font-semibold'>{type}: {text.value(metric)}</p>
              <p className='text-sm text-muted'>{time}</p>
              {metric.notes ? <p className='mt-2 whitespace-pre-line break-words'>{metric.notes}</p> : null}
            </div>
            <div className='flex gap-2'>
              <button type='button' aria-label={t('editNamed', { type, time })} onClick={() => { setNotice(''); setEditing({ mode: 'edit', metric }) }}
                className='q-button'>{t('edit')}</button>
              <button type='button' aria-label={t('deleteNamed', { type, time })} onClick={() => { setNotice(''); setDeleting(metric) }}
                className='q-button'>{t('delete')}</button>
            </div>
          </li>
        })}
      </ul>
    </section>
  </>

  return <PatientPortalShell eyebrow={t('eyebrow')} title={t('title')} description={t('description')} headerActions={metrics.length > 0 ? addButton : undefined}>
    <div className='grid gap-6'>
      <p className='rounded-2xl border border-theme bg-surface-subtle p-4 text-sm'>{t('safety')}</p>
      <p role='status' className={notice ? 'font-semibold text-[var(--success)]' : 'sr-only'}>{notice}</p>
      {body}
    </div>
    {editing && <MetricDialog editing={editing} onClose={() => setEditing(null)} onSaved={() => {
      setEditing(null); setNotice(t('saved')); resource.retry()
    }} />}
    {deleting && <DeleteMetricDialog metric={deleting} onClose={() => setDeleting(null)} onDeleted={() => {
      setDeleting(null); setNotice(t('deleted')); resource.retry()
    }} />}
  </PatientPortalShell>
}

/** Native modal dialog: the browser keeps focus inside, Escape closes, focus returns to the opener. */
function useModalDialog() {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current, opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element?.showModal()
    return () => { element?.close(); if (opener?.isConnected) opener.focus() }
  }, [])
  return dialog
}

/** Escape closes the dialog unless a request is running. */
const cancelUnlessBusy = (busy: boolean, onClose: () => void) => (event: React.SyntheticEvent) => { event.preventDefault(); if (!busy) onClose() }

const DIALOG_CLASS = 'm-auto w-[min(480px,calc(100%-24px))] rounded-3xl border border-theme bg-surface p-6 text-[var(--ink)] backdrop:bg-black/50'
const FIELD_CLASS = 'mt-2 min-h-11 w-full rounded-xl border border-theme bg-surface-subtle px-3'

function MetricDialog({ editing, onClose, onSaved }: { editing: Editing; onClose: () => void; onSaved: () => void }) {
  const text = useMetricText(), { t } = text
  const existing = editing.mode === 'edit' ? editing.metric : null
  const [type, setType] = useState<string>(existing?.metric_type ?? METRIC_TYPES[0].type)
  const [value, setValue] = useState(existing ? formatMetricValue(existing.value, text.locale) : '')
  const [time, setTime] = useState(() => toLocalInputValue(existing?.recorded_at ?? new Date()))
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [errors, setErrors] = useState<{ value?: string; time?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)
  const [latestTime] = useState(() => toLocalInputValue(new Date()))
  const dialogRef = useModalDialog()
  const known = metricTypeFor(type)
  const unit = existing?.unit ?? known?.unit ?? ''
  const example = known ? formatMetricValue(known.example, text.locale) : ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const next: typeof errors = {}
    const normalized = known ? normalizeMetricValue(type, value) : value.trim() || null
    if (!normalized) next.value = known?.format === 'pair' ? t('errValuePair', { example }) : t('errValueNumber', { example })
    const recordedAt = existing ? existing.recorded_at : fromLocalInputValue(time)
    if (!existing && !recordedAt) next.time = t('errTime')
    else if (!existing && recordedAt && isFutureReading(recordedAt)) next.time = t('errFuture')
    setErrors(next)
    if (next.value || next.time) {
      document.getElementById(next.value ? 'metric-value' : 'metric-time')?.focus()
      return
    }
    setBusy(true)
    try {
      if (existing) await updateHealthMetric(existing.id, { value: normalized!, unit, notes: notes.trim() })
      else await createHealthMetric({ metric_type: type, value: normalized!, unit, recorded_at: recordedAt!, notes: notes.trim() || undefined })
      onSaved()
    } catch (failure) {
      setErrors({ form: getApiErrorDetail(failure) || t('saveFailed') })
    } finally { setBusy(false) }
  }

  return <dialog ref={dialogRef} onCancel={cancelUnlessBusy(busy, onClose)} aria-labelledby='metric-dialog-title' className={DIALOG_CLASS}>
    <form onSubmit={submit} noValidate aria-busy={busy}>
      <h2 id='metric-dialog-title' className='text-xl font-semibold'>{existing ? t('editTitle') : t('addTitle')}</h2>
      {existing ? <>
        <dl className='mt-4 grid gap-1 text-sm'>
          <dt className='text-muted'>{t('type')}</dt><dd className='font-semibold'>{text.typeLabel(existing.metric_type)}</dd>
          <dt className='mt-2 text-muted'>{t('time')}</dt><dd className='font-semibold'>{text.time(existing.recorded_at)}</dd>
        </dl>
        <p className='mt-3 text-sm text-muted'>{t('editFixed')}</p>
      </> : <>
        <label htmlFor='metric-type' className='mt-5 block font-medium'>{t('type')}</label>
        <select id='metric-type' value={type} onChange={event => { setType(event.target.value); setErrors({}) }} className={FIELD_CLASS}>
          {METRIC_TYPES.map(option => <option key={option.type} value={option.type}>{t(option.key)}</option>)}
        </select>
      </>}
      <label htmlFor='metric-value' className='mt-4 block font-medium'>{unit ? t('valueWithUnit', { unit }) : t('value')}</label>
      <p id='metric-value-hint' className='text-sm text-muted'>{known?.format === 'pair' ? t('hintPair', { example }) : known ? t('hintNumber', { example }) : ''}</p>
      <input id='metric-value' value={value} onChange={event => setValue(event.target.value)} inputMode={known?.format === 'pair' ? 'text' : 'decimal'} autoComplete='off' maxLength={20}
        aria-invalid={errors.value ? true : undefined} aria-describedby={errors.value ? 'metric-value-hint metric-value-error' : 'metric-value-hint'} className={FIELD_CLASS} />
      {errors.value && <p id='metric-value-error' className='mt-1 text-sm text-[var(--danger)]'>{errors.value}</p>}
      {!existing && <>
        <label htmlFor='metric-time' className='mt-4 block font-medium'>{t('time')}</label>
        <input id='metric-time' type='datetime-local' value={time} max={latestTime} onChange={event => setTime(event.target.value)}
          aria-invalid={errors.time ? true : undefined} aria-describedby={errors.time ? 'metric-time-error' : undefined} className={FIELD_CLASS} />
        {errors.time && <p id='metric-time-error' className='mt-1 text-sm text-[var(--danger)]'>{errors.time}</p>}
      </>}
      <label htmlFor='metric-notes' className='mt-4 block font-medium'>{t('notes')}</label>
      <textarea id='metric-notes' value={notes} maxLength={500} onChange={event => setNotes(event.target.value)} className='mt-2 min-h-20 w-full rounded-xl border border-theme bg-surface-subtle p-3' />
      {errors.form && <p role='alert' className='mt-3 text-[var(--danger)]'>{errors.form}</p>}
      <div className='mt-5 flex flex-wrap gap-3'>
        <button type='button' disabled={busy} onClick={onClose} className='q-button'>{t('cancel')}</button>
        <button type='submit' disabled={busy} className='q-button q-button-primary'>{busy ? t('saving') : t('save')}</button>
      </div>
    </form>
  </dialog>
}

function DeleteMetricDialog({ metric, onClose, onDeleted }: { metric: HealthMetric; onClose: () => void; onDeleted: () => void }) {
  const text = useMetricText(), { t } = text
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialogRef = useModalDialog()
  async function confirm(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await deleteHealthMetric(metric.id); onDeleted() }
    catch (failure) { setError(getApiErrorDetail(failure) || t('deleteFailed')) }
    finally { setBusy(false) }
  }
  return <dialog ref={dialogRef} onCancel={cancelUnlessBusy(busy, onClose)} aria-labelledby='metric-delete-title' aria-describedby='metric-delete-text' className={DIALOG_CLASS}>
    <form onSubmit={confirm} aria-busy={busy}>
      <h2 id='metric-delete-title' className='text-xl font-semibold'>{t('deleteTitle')}</h2>
      <p id='metric-delete-text' className='mt-3 text-muted'>{t('deleteText', { type: text.typeLabel(metric.metric_type), value: text.value(metric), time: text.time(metric.recorded_at) })}</p>
      {error && <p role='alert' className='mt-3 text-[var(--danger)]'>{error}</p>}
      <div className='mt-5 flex flex-wrap gap-3'>
        <button type='button' disabled={busy} onClick={onClose} className='q-button'>{t('keep')}</button>
        <button type='submit' disabled={busy} className='q-button q-button-danger'>{busy ? t('deleting') : t('confirmDelete')}</button>
      </div>
    </form>
  </dialog>
}
