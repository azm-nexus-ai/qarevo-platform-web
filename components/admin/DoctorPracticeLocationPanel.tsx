'use client'

import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { apiPut, getApiErrorDetail, getApiErrorRequestId } from '@/lib/api'
import { ACCOUNT_CHANGED, readAccountScope } from '@/lib/account-storage'
import { currentPortal } from '@/lib/portal-scope'
import { usePortalAction } from '@/lib/portal-action'
import { usePortalResource } from '@/lib/use-portal-resource'
import { timeOffReference } from '@/lib/doctor-time-off'
import { draftFrom, locationPath, locationRequest, mapCheckUrl, practiceLocation, splitCoordinatePair, type LocationDraft, type LocationErrorKey, type PracticeLocation } from '@/lib/admin-practice-location'
import { FieldFeedback, ValidationSummary, focusValidation } from '@/components/ui/ValidationFeedback'
import SupportReference from '@/components/ui/SupportReference'

const readScope = () => readAccountScope('admin')
const subscribe = (changed: () => void) => {
  window.addEventListener(ACCOUNT_CHANGED, changed); window.addEventListener('storage', changed)
  return () => { window.removeEventListener(ACCOUNT_CHANGED, changed); window.removeEventListener('storage', changed) }
}
const ADDRESS_FIELDS = [['line1', 'street', 'address-line1'], ['line2', 'line2', 'address-line2'], ['zip', 'postcode', 'postal-code'], ['city', 'city', 'address-level2'],
  ['state', 'state', 'address-level1'], ['country', 'country', 'country-name']] as const

/**
 * Where patients find the practice: the address on the physician page and the map pin. Any
 * administrator can read it; super and operations administrators change it, with a reason that
 * goes into the audit trail. Nothing is geocoded: coordinates are typed or pasted from a map.
 */
export default function DoctorPracticeLocationPanel({ providerId }: { providerId: string }) {
  const pathname = usePathname(), scope = useSyncExternalStore(subscribe, readScope, () => null)
  if (!timeOffReference(providerId)) return null
  return <LocationView key={JSON.stringify([pathname, scope, providerId])} providerId={providerId} scope={scope} pathname={pathname} />
}

function LocationView({ providerId, scope, pathname }: { providerId: string; scope: string | null; pathname: string }) {
  const t = useTranslations('doctorPracticeLocation')
  const id = useId(), captureAction = usePortalAction()
  const [open, setOpen] = useState(false), [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<LocationDraft | null>(null), [errors, setErrors] = useState<Partial<Record<LocationErrorKey, string>>>({})
  const [saving, setSaving] = useState(false), [notice, setNotice] = useState(''), [failure, setFailure] = useState(''), [reference, setReference] = useState<string | null>(null)
  // The save receipt stands in for the location until the next load replaces the data it was saved over.
  const [saved, setSaved] = useState<{ receipt: PracticeLocation; over: unknown } | null>(null)
  const resource = usePortalResource<unknown>(open && scope ? locationPath(providerId) : null, false, { abortOnCleanup: true, refreshOnFocus: !editing })
  const loaded = useMemo(() => practiceLocation(resource.data, providerId), [resource.data, providerId])
  const fresh = saved && saved.over === resource.data ? saved.receipt : null
  const location = fresh ?? loaded, invalid = !fresh && resource.data !== null && !loaded
  const inFlight = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => { inFlight.current?.abort(); inFlight.current = null }, [])
  const current = () => Boolean(scope && scope === readScope() && currentPortal() === 'admin' && window.location.pathname === pathname)
  const messages = {
    line1: t('err.line1'), line2: t('err.line2'), zip: t('err.zip'), city: t('err.city'), state: t('err.state'), country: t('err.country'),
    latitude: t('err.latitude'), longitude: t('err.longitude'), reason: t('err.reason'), pair: t('err.pair'), zero: t('err.zero'),
  }

  const startEditing = () => {
    if (!current() || !location?.canEdit || saving) return
    setDraft(draftFrom(location)); setErrors({}); setNotice(''); setFailure(''); setReference(null); setEditing(true)
  }
  const change = (field: keyof LocationDraft, value: string) => {
    setDraft(previous => previous ? { ...previous, [field]: value } : previous)
    setErrors(previous => ({ ...previous, [field]: undefined }))
  }
  // A pair copied from a map ("52.52001, 13.40495") fills both fields, whichever one it lands in.
  const pastePair = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const pair = splitCoordinatePair(event.clipboardData.getData('text'))
    if (!pair) return
    event.preventDefault()
    setDraft(previous => previous ? { ...previous, latitude: pair[0], longitude: pair[1] } : previous)
    setErrors(previous => ({ ...previous, latitude: undefined, longitude: undefined }))
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!draft || !current() || saving || inFlight.current || !location?.canEdit) return
    const result = locationRequest(draft, messages)
    setErrors(result.errors)
    if (!result.payload) { focusValidation(event.currentTarget); return }
    const captured = captureAction(), controller = new AbortController()
    if (!captured.isCurrent() || captured.portal !== 'admin' || captured.scope !== scope) return
    inFlight.current = controller; setSaving(true); setFailure(''); setReference(null); setNotice('')
    const stillCurrent = () => captured.isCurrent() && current() && !controller.signal.aborted
    try {
      const receipt = practiceLocation(await apiPut<unknown>(locationPath(providerId), result.payload, undefined, controller.signal), providerId)
      if (!stillCurrent()) return
      if (!receipt || receipt.line1 !== result.payload.address_line1 || receipt.latitude !== result.payload.latitude || receipt.longitude !== result.payload.longitude) throw new Error(t('unconfirmed'))
      setSaved({ receipt, over: resource.data }); setEditing(false); setDraft(null)
      setNotice(receipt.changed?.length ? t('savedNotice', { fields: receipt.changed.map(field => t(`field.${field.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase())}`)).join(', ') }) : t('unchangedNotice'))
    } catch (error) {
      if (!stillCurrent()) return
      setFailure(getApiErrorDetail(error) || t('saveFailed'))
      setReference(getApiErrorRequestId(error))
    } finally {
      if (stillCurrent()) setSaving(false)
      if (inFlight.current === controller) inFlight.current = null
    }
  }

  const addressLines = location ? [location.line1, location.line2, [location.zip, location.city].filter(Boolean).join(' '), location.state, location.country].filter(Boolean) : []
  const field = (key: LocationErrorKey, label: string, input: React.InputHTMLAttributes<HTMLInputElement>, hint?: string) => <div key={key} className='min-w-0'>
    <label htmlFor={`${id}-${key}`} className='block text-sm font-medium text-ink'>{label}</label>
    <input {...input} id={`${id}-${key}`} value={draft?.[key] ?? ''} disabled={saving} aria-invalid={Boolean(errors[key])} aria-describedby={[key === 'latitude' || key === 'longitude' ? `${id}-pin-hint` : '', hint ? `${id}-${key}-hint` : '', errors[key] ? `${id}-${key}-error` : ''].filter(Boolean).join(' ') || undefined}
      onChange={event => change(key, event.target.value)} className='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-theme bg-surface px-3 text-ink' />
    <FieldFeedback name={`${id}-${key}`} hint={hint} error={errors[key]} /></div>

  return <section aria-labelledby={`${id}-title`} className='mt-6 min-w-0 border-t border-theme pt-5'>
    <div className='flex flex-wrap items-start justify-between gap-3'>
      <div className='min-w-0' style={{ flex: '1 1 16rem' }}><h3 id={`${id}-title`} className='text-lg font-semibold text-ink'>{t('title')}</h3><p className='mt-2 text-sm leading-6 text-secondary'>{t('intro')}</p></div>
      <button type='button' className='q-button q-button-secondary' aria-expanded={open} aria-controls={`${id}-content`} disabled={saving} onClick={() => { if (!inFlight.current) { setOpen(value => !value); setEditing(false) } }}>{open ? t('hide') : t('show')}</button>
    </div>
    {open && <div id={`${id}-content`} aria-busy={resource.refreshing || saving} className='mt-4 min-w-0 space-y-4'>
      {resource.refreshing && !location && <p aria-live='polite' className='text-sm text-secondary'>{t('loading')}</p>}
      {(resource.error || invalid) && !fresh && <div role='alert' className='rounded-lg border border-theme bg-surface-subtle p-3 text-sm text-ink'><p>{invalid ? t('invalid') : resource.errorMessage}</p><SupportReference requestId={resource.errorRequestId} />
        <button type='button' className='q-button q-button-secondary mt-3' disabled={resource.refreshing} onClick={resource.retry}>{t('retry')}</button></div>}
      {notice && <p role='status' className='rounded-lg border border-theme bg-surface-subtle p-3 text-sm leading-6 text-ink'>{notice}</p>}
      {location && !editing && <>
        <dl className='grid min-w-0 gap-4 text-sm sm:grid-cols-2'>
          <div className='min-w-0'><dt className='text-muted'>{t('address')}</dt><dd className='mt-1 break-words text-ink'>{addressLines.length ? addressLines.map(line => <span key={line} className='block'>{line}</span>) : t('noAddress')}</dd></div>
          <div className='min-w-0'><dt className='text-muted'>{t('mapPin')}</dt><dd className='mt-1 break-words text-ink'>
            {location.coordinatesStatus === 'set' && location.latitude !== null && location.longitude !== null ? <>
              <span className='block font-mono'>{location.latitude}, {location.longitude}</span>
              <a className='text-link underline' href={mapCheckUrl(location.latitude, location.longitude)} target='_blank' rel='noopener noreferrer'>{t('checkOnMap')}<span className='sr-only'> {t('newTab')}</span></a>
            </> : <span className='block text-secondary'>{location.coordinatesStatus === 'invalid' ? t('pinInvalid') : t('pinMissing')}</span>}
          </dd></div>
        </dl>
        {location.canEdit ? <button type='button' className='q-button q-button-primary' onClick={startEditing}>{t('edit')}</button> : <p className='text-sm leading-6 text-secondary'>{t('readOnly')}</p>}
      </>}
      {location && editing && draft && <form noValidate onSubmit={submit} aria-busy={saving} className='min-w-0 rounded-xl border border-theme p-4'>
        <h4 className='font-semibold text-ink'>{t('editTitle')}</h4>
        <p className='mt-2 text-sm leading-6 text-secondary'>{t('editIntro')}</p>
        <ValidationSummary errors={errors} />
        <fieldset className='mt-4 min-w-0'><legend className='text-sm font-semibold text-ink'>{t('addressLegend')}</legend>
          <div className='mt-3 grid min-w-0 gap-4 sm:grid-cols-2'>{ADDRESS_FIELDS.map(([key, label, autoComplete]) => field(key, `${t(`label.${label}`)}${key === 'line2' || key === 'state' ? ` ${t('optional')}` : ''}`,
            { type: 'text', autoComplete, maxLength: key === 'zip' ? 20 : key === 'line1' || key === 'line2' ? 255 : 100 }))}</div>
        </fieldset>
        <fieldset className='mt-5 min-w-0'><legend className='text-sm font-semibold text-ink'>{t('pinLegend')}</legend>
          <p id={`${id}-pin-hint`} className='mt-2 text-sm leading-6 text-secondary'>{t('pinHint')}</p>
          <div className='mt-3 grid min-w-0 gap-4 sm:grid-cols-2'>
            {field('latitude', t('label.latitude'), { type: 'text', inputMode: 'decimal', autoComplete: 'off', spellCheck: false, maxLength: 24, onPaste: pastePair }, t('latitudeHint'))}
            {field('longitude', t('label.longitude'), { type: 'text', inputMode: 'decimal', autoComplete: 'off', spellCheck: false, maxLength: 24, onPaste: pastePair }, t('longitudeHint'))}
          </div>
        </fieldset>
        <div className='mt-5 min-w-0'><label htmlFor={`${id}-reason`} className='block text-sm font-medium text-ink'>{t('label.reason')}</label>
          <textarea id={`${id}-reason`} value={draft.reason} maxLength={500} rows={3} disabled={saving} aria-invalid={Boolean(errors.reason)} aria-describedby={`${id}-reason-hint${errors.reason ? ` ${id}-reason-error` : ''}`}
            onChange={event => change('reason', event.target.value)} className='mt-1 block w-full rounded-lg border border-theme bg-surface p-3 text-ink' />
          <FieldFeedback name={`${id}-reason`} hint={t('reasonHint')} error={errors.reason} /></div>
        {failure && <div role='alert' className='mt-4 rounded-lg border border-theme bg-surface-subtle p-3 text-sm text-ink'><p>{failure}</p><p className='mt-2'>{t('noAutoRetry')}</p><SupportReference requestId={reference} /></div>}
        <div className='mt-4 flex flex-wrap gap-2'>
          <button type='submit' className='q-button q-button-primary' disabled={saving}>{saving ? t('saving') : t('save')}</button>
          <button type='button' className='q-button q-button-secondary' disabled={saving} onClick={() => { setEditing(false); setDraft(null); setErrors({}); setFailure('') }}>{t('cancel')}</button>
        </div>
      </form>}
    </div>}
  </section>
}
