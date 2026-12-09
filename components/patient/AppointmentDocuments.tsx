'use client'

import { useId, useMemo, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { getApiErrorDetail } from '@/lib/api'
import { usePatientResource } from '@/lib/use-patient-resource'
import {
  parseAppointmentDocuments, patientAppointmentDocumentsPath, RECORD_TYPE_KEYS, shareAppointmentDocument, sharedFileSize,
  withdrawAppointmentDocument, type AppointmentDocumentState, type SharedDocument,
} from '@/lib/appointment-documents'

type Upload = { id: string; title: string; recordType: string | null; date: string | null }
type RecordsResponse = { records?: unknown[] }

/** Documents the patient uploaded themselves: the only ones the API lets them share. */
function ownUploads(data: RecordsResponse | null): Upload[] {
  return (Array.isArray(data?.records) ? data.records : []).flatMap(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return []
    const item = value as Record<string, unknown>
    const own = item.uploaded_by === 'patient' && item.is_patient_uploaded === true && item.is_clinical === false
    if (!own || typeof item.id !== 'string' || !item.id) return []
    return [{ id: item.id, title: typeof item.title === 'string' ? item.title : '', recordType: typeof item.type === 'string' ? item.type : null, date: typeof item.date === 'string' && item.date ? item.date : null }]
  })
}

const button = 'inline-flex min-h-11 items-center rounded-xl border border-theme bg-surface px-4 text-link disabled:opacity-60'

/**
 * Documents shared with one appointment. The patient picks from their own uploads; only the
 * clinicians on this appointment can open them, and the patient can stop sharing at any time.
 * Hidden while the feature is off or the API does not offer it yet.
 */
export default function AppointmentDocuments({ appointmentId, doctor, visitNotHeld = false }: { appointmentId: string; doctor: string; visitNotHeld?: boolean }) {
  const t = useTranslations('appointmentDocuments')
  const locale = useLocale(), dateLocale = locale.startsWith('de') ? 'de-DE' : 'en-GB'
  const resource = usePatientResource<unknown>(patientAppointmentDocumentsPath(appointmentId), true)
  // The API answers each change with the full list; it applies until the next load.
  const [latest, setLatest] = useState<{ base: unknown; value: AppointmentDocumentState } | null>(null)
  const state = latest && latest.base === resource.data ? latest.value : parseAppointmentDocuments(resource.data)
  const [picking, setPicking] = useState(false)
  const pickerId = useId(), headingId = useId()
  const uploads = usePatientResource<RecordsResponse>(picking ? '/api/v1/patient/medical-records' : null, true)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const sharedIds = useMemo(() => new Set(state?.documents.map(item => item.fileId)), [state])
  const available = useMemo(() => ownUploads(uploads.data).filter(item => !sharedIds.has(item.id)), [uploads.data, sharedIds])

  if (resource.loading) return null
  if (resource.error) return <section className="border-t border-theme py-6" aria-labelledby={headingId}>
    <h3 id={headingId} className="text-lg font-semibold">{t('title')}</h3>
    <div role="alert" className="mt-2 flex flex-wrap items-center gap-3">
      <p className="m-0">{t('loadFailed')}</p>
      <button className={button} onClick={resource.retry}>{t('retry')}</button>
    </div>
  </section>
  if (!state?.enabled || (!state.canShare && !state.documents.length)) return null

  const full = state.documents.length >= state.limit
  const typeLabel = (type: string | null) => type && RECORD_TYPE_KEYS[type] ? t(`types.${RECORD_TYPE_KEYS[type]}`) : type
  const day = (value: string | null) => {
    const date = value ? new Date(value) : null
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' }) : null
  }
  const run = async (fileId: string, title: string, change: () => Promise<unknown>, done: string) => {
    setBusy(fileId); setFailure(''); setNotice('')
    try {
      const next = parseAppointmentDocuments(await change())
      if (next) setLatest({ base: resource.data, value: next }); else resource.retry()
      setNotice(t(done, { title: title || t('untitled') }))
      setConfirming(null)
    } catch (error) {
      setFailure(getApiErrorDetail(error) || t('actionFailed'))
      resource.retry()
    } finally { setBusy(null) }
  }
  const share = (item: Upload) => run(item.id, item.title, () => shareAppointmentDocument(appointmentId, item.id), 'sharedNotice')
  const withdraw = (item: SharedDocument) => {
    // Once sharing has closed a withdrawn document cannot be shared again, so that case asks first.
    if (!state.canShare && confirming !== item.fileId) { setConfirming(item.fileId); return }
    return run(item.fileId, item.title, () => withdrawAppointmentDocument(appointmentId, item.fileId), 'withdrawnNotice')
  }

  return <section className="border-t border-theme py-6" aria-labelledby={headingId} aria-busy={busy !== null}>
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 id={headingId} className="text-lg font-semibold">{t('title')}</h3>
      {state.canShare && <p className="m-0 text-sm text-muted">{t('count', { count: state.documents.length, limit: state.limit })}</p>}
    </div>
    <p className="mt-2 max-w-2xl text-muted">{state.canShare ? t('intro', { doctor }) : visitNotHeld ? t('notHeldIntro') : t('closedIntro')}</p>
    <p role="status" className={notice ? 'mt-4 rounded-2xl border border-theme bg-surface-subtle p-3 text-sm' : 'sr-only'}>{notice}</p>
    {failure && <p role="alert" className="mt-4 rounded-2xl border p-3 text-sm" style={{ borderColor: 'var(--danger)' }}>{failure}</p>}
    {state.documents.length ? <ul className="mt-4 grid gap-3" aria-label={t('sharedList')}>
      {state.documents.map(item => {
        const title = item.title || t('untitled')
        const details = [typeLabel(item.recordType), sharedFileSize(item.fileSize, dateLocale), day(item.sharedAt) && t('sharedOn', { date: day(item.sharedAt) as string })].filter(Boolean).join(' · ')
        return <li key={item.fileId} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-theme bg-surface-subtle p-4">
          <div className="min-w-0 flex-1" style={{ minWidth: 'min(100%, 220px)' }}>
            <p className="m-0 break-words font-semibold">{title}</p>
            {details && <p className="m-0 mt-1 text-sm text-muted">{details}</p>}
            {confirming === item.fileId && <p className="m-0 mt-2 text-sm">{t('confirmWithdraw')}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {confirming === item.fileId && <button className={button} onClick={() => setConfirming(null)}>{t('keepSharing')}</button>}
            <button className={`${button} font-semibold text-[var(--danger)]`} disabled={busy !== null} aria-label={t('withdrawLabel', { title })} onClick={() => void withdraw(item)}>
              {busy === item.fileId ? t('saving') : t('withdraw')}
            </button>
          </div>
        </li>
      })}
    </ul> : <p className="mt-4 text-sm text-muted">{t('empty')}</p>}
    {state.canShare && (full ? <p className="mt-4 text-sm text-muted">{t('limit', { limit: state.limit })}</p>
      : <>
      <button className={`${button} mt-4`} aria-expanded={picking} aria-controls={pickerId} onClick={() => { setPicking(open => !open); setNotice(''); setFailure('') }}>{picking ? t('closePicker') : t('share')}</button>
      {picking && <div id={pickerId} className="mt-4 rounded-2xl border border-theme p-4">
        <h4 className="m-0 font-semibold">{t('pickerTitle')}</h4>
        <p className="mt-1 text-sm text-muted">{t('pickerHint')}</p>
        {uploads.loading ? <p role="status" className="mt-3">{t('loadingUploads')}</p>
          : uploads.error ? <div role="alert" className="mt-3 flex flex-wrap items-center gap-3"><p className="m-0">{t('uploadsFailed')}</p><button className={button} onClick={uploads.retry}>{t('retry')}</button></div>
          : available.length ? <ul className="mt-3 grid gap-2" aria-label={t('pickerTitle')}>
            {available.map(item => {
              const title = item.title || t('untitled')
              const details = [typeLabel(item.recordType), day(item.date)].filter(Boolean).join(' · ')
              return <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-subtle p-3">
                <div className="min-w-0 flex-1" style={{ minWidth: 'min(100%, 200px)' }}>
                  <p className="m-0 break-words font-medium">{title}</p>
                  {details && <p className="m-0 mt-1 text-sm text-muted">{details}</p>}
                </div>
                <button className={button} disabled={busy !== null} aria-label={t('shareLabel', { title })} onClick={() => void share(item)}>
                  {busy === item.id ? t('saving') : t('shareOne')}
                </button>
              </li>
            })}
          </ul>
          : <p className="mt-3 text-sm">{ownUploads(uploads.data).length ? t('allShared') : t('noUploads')}</p>}
        <Link className="mt-3 inline-flex min-h-11 items-center text-link underline" href="/patient/medical-records">{t('upload')}</Link>
      </div>}
    </>)}
  </section>
}
