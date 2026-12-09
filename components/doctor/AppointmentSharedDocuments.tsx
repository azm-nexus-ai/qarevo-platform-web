'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ApiError } from '@/lib/api'
import SecureDocumentAccessDialog from '@/components/ui/SecureDocumentAccessDialog'
import {
  clinicianAppointmentDocumentAccess, clinicianAppointmentDocuments, RECORD_TYPE_KEYS, sharedFileSize, type SharedDocument,
} from '@/lib/appointment-documents'

type Load = { status: 'loading' } | { status: 'hidden' } | { status: 'error' } | { status: 'ready'; documents: SharedDocument[] }

function parse(value: unknown): SharedDocument[] | null {
  if (!value || typeof value !== 'object' || (value as { enabled?: unknown }).enabled !== true) return null
  const items = (value as { documents?: unknown }).documents
  return (Array.isArray(items) ? items : []).flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>
    if (typeof row.file_id !== 'string' || !row.file_id) return []
    const size = row.file_size
    return [{ fileId: row.file_id, title: typeof row.title === 'string' ? row.title : '', recordType: typeof row.record_type === 'string' ? row.record_type : null,
      contentType: typeof row.content_type === 'string' ? row.content_type : null, fileSize: typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? size : null,
      sharedAt: typeof row.shared_at === 'string' ? row.shared_at : null }]
  })
}

/**
 * Documents the patient chose to share for this appointment. Each open asks the API for a
 * one-minute download link, which it records before handing it out. Hidden while the feature is off.
 */
export default function AppointmentSharedDocuments({ appointmentId }: { appointmentId: string }) {
  const t = useTranslations('doctorAppointment')
  const locale = useLocale(), dateLocale = locale.startsWith('de') ? 'de-DE' : 'en-GB'
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [open, setOpen] = useState<SharedDocument | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    clinicianAppointmentDocuments(appointmentId, controller.signal).then(value => {
      const documents = parse(value)
      setLoad(documents ? { status: 'ready', documents } : { status: 'hidden' })
    }).catch(error => {
      if (controller.signal.aborted) return
      // An API without this feature answers 404: nothing to show rather than an error.
      setLoad(error instanceof ApiError && error.status === 404 ? { status: 'hidden' } : { status: 'error' })
    })
    return () => controller.abort()
  }, [appointmentId, attempt])

  const loadDocument = useCallback(() => open ? clinicianAppointmentDocumentAccess(appointmentId, open.fileId) : Promise.reject(new Error('closed')), [appointmentId, open])
  const close = useCallback(() => setOpen(null), [])

  if (load.status === 'loading' || load.status === 'hidden') return null
  const typeLabel = (type: string | null) => type && RECORD_TYPE_KEYS[type] ? t(`documents.types.${RECORD_TYPE_KEYS[type]}`) : type
  const day = (value: string | null) => {
    const date = value ? new Date(value) : null
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' }) : null
  }

  return <section className="bg-surface rounded-lg shadow-sm border border-theme" aria-labelledby="appointment-shared-documents">
    <div className="p-6 border-b border-theme">
      <h3 id="appointment-shared-documents" className="text-lg font-semibold text-ink">{t('documents.title')}</h3>
      <p className="mt-1 text-sm text-muted">{t('documents.intro')}</p>
    </div>
    <div className="p-6">
      {load.status === 'error' ? <div role="alert" className="flex flex-wrap items-center gap-3">
        <p className="m-0 text-ink">{t('documents.loadFailed')}</p>
        <button className="clinical-action" onClick={() => { setLoad({ status: 'loading' }); setAttempt(value => value + 1) }}>{t('documents.retry')}</button>
      </div> : load.documents.length ? <ul className="grid gap-3">
        {load.documents.map(item => {
          const title = item.title || t('documents.untitled')
          const shared = day(item.sharedAt)
          const details = [typeLabel(item.recordType), sharedFileSize(item.fileSize, dateLocale), shared && t('documents.sharedOn', { date: shared })].filter(Boolean).join(' · ')
          return <li key={item.fileId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-theme p-4">
            <div className="min-w-0 flex-1" style={{ minWidth: 'min(100%, 220px)' }}>
              <p className="m-0 break-words font-medium text-ink">{title}</p>
              {details && <p className="m-0 mt-1 text-sm text-muted">{details}</p>}
            </div>
            <button className="clinical-action clinical-action--primary" aria-label={t('documents.openLabel', { title })} onClick={() => setOpen(item)}>{t('documents.open')}</button>
          </li>
        })}
      </ul> : <p className="m-0 text-sm text-muted">{t('documents.empty')}</p>}
    </div>
    {open && <SecureDocumentAccessDialog key={open.fileId} documentTitle={open.title || t('documents.untitled')} documentKind={t('documents.kind')}
      expectedFileId={open.fileId} loadDocument={loadDocument} onClose={close} />}
  </section>
}
