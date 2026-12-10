'use client'

import TileStack3D from '@/components/brand/TileStack3D'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useSearchParams, usePathname } from 'next/navigation'
import { T, Sh } from '@/lib/tokens'
import { ICONS } from '@/constants/icons'
import { PATIENT_ROUTES } from '@/constants/patient-navigation'
import Ico from '@/components/ui/Ico'
import HoverBtn from '@/components/buttons/HoverBtn'
import PatientPortalShell from '@/components/patient/PatientPortalShell'
import { deleteMedicalRecord, downloadMedicalRecord, getApiErrorDetail, getApiErrorRequestId, uploadMedicalRecord, type PatientHealthInfo, getApiErrorText } from '@/lib/api'
import { usePatientResource } from '@/lib/use-patient-resource'
import LabResultReviewStatus from '@/components/clinical/LabResultReviewStatus'
import { patientLabRequestHref } from '@/lib/lab-result-review'
import ClinicalStatusBadge from '@/components/ui/ClinicalStatusBadge'
import { PortalButton } from '@/components/patient/PatientPortalPrimitives'
import SupportReference from '@/components/ui/SupportReference'
import SecureDocumentAccessDialog from '@/components/ui/SecureDocumentAccessDialog'
import { validateDocumentAccess, documentPreviewType, type SecureDocumentAccess } from '@/lib/secure-document-access'
import { usePortalAction } from '@/lib/portal-action'
import { ACCOUNT_CHANGED, readAccountScope } from '@/lib/account-storage'
import { currentPortal } from '@/lib/portal-scope'
import { clinicalValidationErrors } from '@/lib/clinical-instructions'
import { medicalUploadFields, medicalRecordUploadAttempt, medicalRecordUploadReceipt, medicalRecordDeleteReceipt, MEDICAL_DOCUMENT_TYPES, MEDICAL_FILE_ACCEPT, type MedicalUploadFields, type MedicalUploadAttempt } from '@/lib/medical-record-lifecycle'
import { consultationSummaryHref, summaryPublicationTime } from '@/lib/patient-consultation-summary'

// ─── Types ────────────────────────────────────────────────────────────────────

type RecordType = 'Consultation' | 'Prescription' | 'Lab Request' | 'Lab Result' | 'Diagnosis' | 'Referral' | 'Medical Document'
type RecordStatus = 'Available' | 'Pending' | 'Archived'

type MedicalRecord = {
  id: string
  type: RecordType
  title: string
  provider: string
  specialty: string
  date: string
  status: RecordStatus
  lastUpdated: string
  fileType?: string // e.g. "PDF", "JPG"
  fileSize?: string
  summary?: string
  clinicalNotes?: string
  recommendations?: string
  canPreview: boolean
  canDownload: boolean
  canDelete: boolean // User-uploaded can be deleted, clinical cannot
  clinicalStatus?: string
  sourceType?: 'medication' | 'lab-request' | 'consultation-summary'
  sourceId?: string
  revision?: number
  publishedAt?: string
  sourceHref?: string
  resultReview?: unknown
  reviewFileId?: string
  uploadedBy?: 'patient' | 'care_team' | 'unknown'
}

type TimelineEvent = {
  id: string
  date: string
  event: string
  provider: string
  recordId?: string
}

type PreviewState = {
  record: MedicalRecord
  access: SecureDocumentAccess | null
  expired: boolean
  unsupported: boolean
  loading: boolean
  error: string | null
  requestId?: string | null
}

const CATEGORIES: RecordType[] = ['Consultation', 'Prescription', 'Lab Request', 'Lab Result', 'Diagnosis', 'Referral', 'Medical Document']
const TYPE_KEYS: Record<string, string> = { 'All Records': 'typeAll', Consultation: 'typeConsultation', Prescription: 'typePrescription', 'Lab Request': 'typeLabRequest',
  'Lab Result': 'typeLabResult', Diagnosis: 'typeDiagnosis', Referral: 'typeReferral', 'Medical Document': 'typeMedicalDocument' }
// Validation messages from lib/medical-record-lifecycle in the patient's language.
const UPLOAD_ERROR_KEYS: Record<string, string> = {
  'Enter the document name.': 'errTitle', 'Use 255 characters or fewer for the document name.': 'errTitleLong',
  'Choose a supported medical record type.': 'errType', 'Use 5,000 characters or fewer for the description.': 'errDescriptionLong',
  'Use 255 characters or fewer for the provider or facility.': 'errProviderLong', 'Enter a valid date of record (YYYY-MM-DD).': 'errDate',
  'Choose a medical document to upload.': 'errFile', 'Choose a PDF, DOC, DOCX, PNG, JPEG or WEBP file.': 'errFileType',
}
const UPLOAD_FIELD_ORDER = ['title', 'record_type', 'record_date', 'provider_name', 'description', 'file'] as const

// ─── Modals ───────────────────────────────────────────────────────────────────

function ModalOverlay({ onClose, children, width = '520px' }: { onClose: () => void; children: React.ReactNode; width?: string }) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 'var(--layer-modal)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div aria-hidden onClick={onClose} style={{ position: 'absolute', inset: 0, background: "var(--surface-hover)", backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }} />
      <div
        role="dialog"
        aria-modal="true"
        style={{ position: 'relative', zIndex: 1, width: '100%', maxWidth: width, background: "var(--surface-glass)", backdropFilter: 'blur(30px)', WebkitBackdropFilter: 'blur(30px)', borderRadius: '24px', border: "1px solid var(--border)", boxShadow: Sh.float, display: 'flex', flexDirection: 'column', maxHeight: '90vh' }}
      >
        {children}
      </div>
    </div>
  )
}

type Fallbacks = { title: string; provider: string; specialty: string; event: string; source: string }

function normalizeRecord(value: Record<string, unknown>, fallback: Fallbacks): MedicalRecord {
  const publishedSummary = value.sourceType === 'consultation-summary'
  return {
    id: String(value.id ?? ''),
    uploadedBy: value.is_patient_uploaded === true && value.is_clinical === false && value.uploaded_by === 'patient' ? 'patient' : value.is_patient_uploaded === false && value.is_clinical === true && value.uploaded_by === 'care_team' ? 'care_team' : 'unknown',
    type: (value.type as RecordType) ?? 'Medical Document',
    title: String(value.title ?? fallback.title),
    provider: String(value.provider ?? fallback.provider),
    specialty: String(value.specialty ?? fallback.specialty),
    date: String(value.date ?? ''),
    status: (value.status as RecordStatus) ?? 'Available',
    lastUpdated: String(value.lastUpdated ?? value.last_updated ?? ''),
    fileType: !publishedSummary && value.fileType ? String(value.fileType) : undefined,
    fileSize: !publishedSummary && value.fileSize ? String(value.fileSize) : undefined,
    summary: !publishedSummary && value.summary ? String(value.summary) : undefined,
    clinicalNotes: !publishedSummary && value.clinicalNotes ? String(value.clinicalNotes) : undefined,
    recommendations: !publishedSummary && value.recommendations ? String(value.recommendations) : undefined,
    canPreview: !publishedSummary && Boolean(value.canPreview),
    canDownload: !publishedSummary && Boolean(value.canDownload),
    canDelete: !publishedSummary && Boolean(value.canDelete),
    clinicalStatus: typeof value.clinicalStatus === 'string' ? value.clinicalStatus : undefined,
    sourceType: publishedSummary ? 'consultation-summary' : value.sourceType === 'medication' || value.sourceType === 'lab-request' ? value.sourceType : undefined,
    sourceId: typeof value.sourceId === 'string' ? value.sourceId : undefined,
    resultReview: value.result_review,
    reviewFileId: value.type === 'Lab Result' ? String(value.id ?? '') : typeof value.result_file_id === 'string' ? value.result_file_id : undefined,
    revision: publishedSummary && Number.isSafeInteger(value.revision) && Number(value.revision) > 0 ? Number(value.revision) : undefined,
    publishedAt: publishedSummary && typeof value.publishedAt === 'string' ? value.publishedAt : undefined,
    // Navigation comes from a finite set of clinical destinations, never an arbitrary payload URL.
    sourceHref: publishedSummary ? consultationSummaryHref(value.sourceId) : value.sourceType === 'medication' ? '/patient/prescription-care-plan'
      : value.sourceType === 'lab-request' ? patientLabRequestHref(value.sourceId) ?? '/patient/lab-requests' : value.type === 'Lab Result' ? patientLabRequestHref(value.lab_request_id) : undefined,
  }
}

function normalizeTimeline(value: Record<string, unknown>, fallback: Fallbacks): TimelineEvent {
  return {
    id: String(value.id ?? ''),
    date: String(value.date ?? ''),
    event: String(value.event ?? value.title ?? fallback.event),
    provider: String(value.provider ?? value.source ?? fallback.source),
    recordId: value.recordId ? String(value.recordId) : undefined,
  }
}

function DownloadRecordPicker({ records, onChoose, onClose }: { records: MedicalRecord[]; onChoose: (record: MedicalRecord) => void; onClose: () => void }) {
  const t = useTranslations('patientRecords')
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [])
  const close = () => { if (dialogRef.current?.open) dialogRef.current.close(); onClose() }
  return <dialog ref={dialogRef} aria-label={t('chooseARecordToDownload')} onCancel={event => { event.preventDefault(); close() }} className='m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-theme bg-surface p-5 text-ink shadow-2xl backdrop:bg-slate-950/60 sm:p-7'>
    <h2 className='portal-h2'>{t('chooseARecordToDownload')}</h2><p className='mb-5 text-sm leading-6 text-muted'>{t('requestAccessToOneAttachment')}</p>
    <div className='grid gap-3'>{records.map(record => <PortalButton key={record.id} type='button' style={{ flexDirection: 'column', alignItems: 'flex-start', whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'left' }} onClick={() => { if (dialogRef.current?.open) dialogRef.current.close(); onChoose(record) }}><span className='font-semibold'>{record.title}</span><span className='mt-1 text-xs font-normal text-secondary'>{record.date} · {record.provider} · {record.fileType || t('attachment')}{record.fileSize ? ` · ${record.fileSize}` : ''}</span></PortalButton>)}</div>
    <div className='mt-5 flex justify-end'><PortalButton autoFocus type='button' onClick={close}>{t('closeRecordSelection')}</PortalButton></div>
  </dialog>
}

function UploadRecordModal({ onClose, onResolved }: { onClose: () => void; onResolved: (message: string) => void }) {
  const t = useTranslations('patientRecords')
  const captureAction = usePortalAction(), scope = readAccountScope('patient'), path = usePathname(), query = useSearchParams().toString()
  const dialog = useRef<HTMLDialogElement>(null), pending = useRef(false), attempt = useRef<MedicalUploadAttempt | null>(null), controller = useRef<AbortController | null>(null)
  // Mirrors attempt.current for the button label: a saved attempt is retried with the same upload id.
  const [hasAttempt, setHasAttempt] = useState(false)
  const [values, setValues] = useState<MedicalUploadFields>({ title: '', record_type: 'Medical Document', description: '', provider_name: '', record_date: '' })
  const [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [errors, setErrors] = useState<Record<string, string>>({}), [error, setError] = useState(''), [requestId, setRequestId] = useState<string | null>(null), [changed, setChanged] = useState(false)
  const validContext = () => !!scope && scope === readAccountScope('patient') && currentPortal() === 'patient' && window.location.pathname === path && new URLSearchParams(window.location.search).toString() === query
  const message = (text?: string) => !text ? '' : UPLOAD_ERROR_KEYS[text] ? t(`upload.${UPLOAD_ERROR_KEYS[text]}`) : /3 MB/.test(text) ? t('upload.errFileSize') : text
  // After a failed check, move to the first field that needs attention (the dialog
  // scrolls internally on small screens, so the message would otherwise be hidden).
  const focusFirstError = (found: Record<string, string>) => window.requestAnimationFrame(() => {
    const first = UPLOAD_FIELD_ORDER.find(key => found[key])
    const element = first ? document.getElementById(first === 'file' ? 'medical-upload-file' : 'medical-upload-' + first) : null
    element?.scrollIntoView({ block: 'center' }); element?.focus()
  })
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => { controller.current?.abort(); attempt.current = null; node?.close() } }, [])
  const close = () => { if (!pending.current && validContext()) { dialog.current?.close(); onClose() } }
  const update = (field: keyof MedicalUploadFields, value: string) => { if (!pending.current && validContext()) { setValues(previous => ({ ...previous, [field]: value })); setErrors(previous => ({ ...previous, [field]: '' })); setChanged(true) } }
  const changeFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (pending.current || !validContext()) return
    const selected = event.target.files?.[0]; if (!selected) return
    const validation = medicalUploadFields(values, selected).errors.file
    setErrors(previous => ({ ...previous, file: validation || '' })); setChanged(true)
    if (validation) { event.target.value = ''; setFile(null) } else setFile(selected)
  }
  const upload = async () => {
    if (pending.current || !validContext()) return
    const validation = medicalUploadFields(values, file); setErrors(validation.errors as Record<string, string>); setError(''); setRequestId(null)
    if (Object.keys(validation.errors).length || !file) { focusFirstError(validation.errors as Record<string, string>); return }
    pending.current = true; setBusy(true); const action = captureAction(), cancel = new AbortController(); controller.current = cancel
    const isCurrent = () => action.isCurrent() && validContext() && !cancel.signal.aborted
    try {
      const savedAttempt = await medicalRecordUploadAttempt(attempt.current, JSON.stringify([action.scope, path, query]), file, validation.fields)
      if (!isCurrent()) return
      attempt.current = savedAttempt; setHasAttempt(true); setChanged(false)
      const body = new FormData(); body.set('file', file); body.set('upload_id', savedAttempt.uploadId)
      for (const [field, value] of Object.entries(validation.fields)) body.set(field, value)
      const response = await uploadMedicalRecord(body, cancel.signal)
      if (!isCurrent()) return
      const receipt = medicalRecordUploadReceipt(response.upload_receipt, savedAttempt.uploadId)
      const record = response.record && typeof response.record === 'object' && !Array.isArray(response.record) ? response.record : null
      if (!receipt || response.id !== receipt.fileId || (receipt.available ? record?.id !== receipt.fileId : response.record !== null)) throw new Error(t('uploadUnconfirmed'))
      attempt.current = null; setHasAttempt(false)
      onResolved(!receipt.available ? t('upload.resolvedUnavailable') : receipt.replayed ? t('upload.resolvedReplayed') : t('upload.resolvedSaved'))
    } catch (failure) {
      if (isCurrent()) {
        const detail = getApiErrorText(failure) || ''
        setErrors(clinicalValidationErrors(failure))
        // Say plainly that the file was not saved; the entered details stay for a retry.
        setError(/file storage is temporarily unavailable/i.test(detail) ? t('upload.notSaved') : getApiErrorDetail(failure) || t('upload.unconfirmed'))
        setRequestId(getApiErrorRequestId(failure))
      }
    } finally { pending.current = false; if (controller.current === cancel) controller.current = null; if (action.isCurrent() && validContext()) setBusy(false) }
  }
  const field = (key: keyof MedicalUploadFields, label: string, required: boolean, max: number, multiline = false) => <div><label htmlFor={'medical-upload-' + key} className='block text-sm font-semibold text-ink'>{label} ({required ? t('upload.required') : t('upload.optional')})</label>{multiline ? <textarea id={'medical-upload-' + key} className='mt-2 min-h-24 w-full rounded-xl border border-theme bg-surface px-3 py-2 text-ink' maxLength={max} rows={3} value={values[key]} onChange={event => update(key, event.target.value)} aria-required={required} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? 'medical-upload-' + key + '-error' : undefined} /> : <input autoFocus={key === 'title'} type={key === 'record_date' ? 'date' : 'text'} id={'medical-upload-' + key} className='mt-2 min-h-11 w-full rounded-xl border border-theme bg-surface px-3 py-2 text-ink' maxLength={max} value={values[key]} onChange={event => update(key, event.target.value)} aria-required={required} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? 'medical-upload-' + key + '-error' : undefined} />}{errors[key] && <p id={'medical-upload-' + key + '-error'} role='alert' className='mt-2 text-sm text-danger'>{message(errors[key])}</p>}</div>
  return <dialog ref={dialog} aria-labelledby='medical-upload-heading' onCancel={event => { event.preventDefault(); close() }} className='m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-theme bg-surface p-5 text-ink shadow-2xl backdrop:bg-slate-950/60 sm:p-7'>
    <h2 id='medical-upload-heading' className='portal-h2'>{t('uploadMedicalRecord')}</h2><p className='mb-5 text-sm leading-7 text-secondary'>{t('requiredFieldsAreLabelledSupported')}</p>
    <form noValidate onSubmit={event => { event.preventDefault(); void upload() }} aria-busy={busy}><fieldset disabled={busy} className='grid min-w-0 gap-5'>
      <div className='grid min-w-0 gap-5 sm:grid-cols-2'>{field('title', t('upload.docName'), true, 255)}<div><label htmlFor='medical-upload-record_type' className='block text-sm font-semibold text-ink'>{t('recordTypeRequired')}</label><select aria-required='true' id='medical-upload-record_type' className='mt-2 min-h-11 w-full rounded-xl border border-theme bg-surface px-3 py-2 text-ink' value={values.record_type} onChange={event => update('record_type', event.target.value)}>{MEDICAL_DOCUMENT_TYPES.map(type => <option key={type} value={type}>{t(`upload.${TYPE_KEYS[type]}`)}</option>)}</select>{errors.record_type && <p role='alert' className='mt-2 text-sm text-danger'>{message(errors.record_type)}</p>}</div>{field('record_date', t('upload.recordDate'), true, 10)}{field('provider_name', t('upload.provider'), false, 255)}</div>{field('description', t('upload.description'), false, 5000, true)}
      <div><label className='block text-sm font-semibold text-ink' htmlFor='medical-upload-file'>{t('fileRequired')}</label><input id='medical-upload-file' type='file' aria-required='true' accept={MEDICAL_FILE_ACCEPT} aria-label={t('chooseMedicalDocument')} aria-invalid={Boolean(errors.file)} aria-describedby='medical-upload-help medical-upload-file-error' className='mt-2 block min-h-11 w-full min-w-0 rounded-xl border border-theme bg-surface px-3 py-2 text-sm text-ink' onChange={changeFile} /><p id='medical-upload-help' className='mt-2 break-all text-sm text-secondary'>{file ? t('upload.fileChosen', { name: file.name }) : t('upload.fileHint')}</p>{errors.file && <p id='medical-upload-file-error' role='alert' className='mt-2 text-sm text-danger'>{message(errors.file)}</p>}</div>
      {error && <div role='alert' className='rounded-xl border border-theme bg-surface-subtle p-4'><p className='text-sm leading-7 text-danger'>{error}</p><p className='mt-2 text-sm leading-7 text-secondary'>{t('retryKeepsTheSameAttempt')}</p><SupportReference requestId={requestId} /></div>}
      <div className='flex flex-wrap gap-3'><PortalButton type='submit' tone='primary'>{error && hasAttempt && !changed ? t('upload.retry') : changed && hasAttempt ? t('upload.changed') : t('upload.save')}</PortalButton><PortalButton type='button' onClick={close}>{t('cancel')}</PortalButton></div>
    </fieldset>{busy && <p role='status' className='mt-4 text-sm leading-7 text-secondary'>{t('uploadingAndConfirmingYourRecord')}</p>}</form>
  </dialog>
}

function RecordDetailsModal({ record, onClose, onPreview, onDownload, onDeleteRequest }: { record: MedicalRecord; onClose: () => void; onPreview: () => void; onDownload: () => void; onDeleteRequest: () => void }) {
  const t = useTranslations('patientRecords')
  const locale = useLocale()
  return (
    <ModalOverlay onClose={onClose} width="640px">
      <div style={{ padding: '24px 28px', borderBottom: "1px solid var(--border)", display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <span style={{ display: 'inline-block', padding: '4px 10px', borderRadius: '999px', background: 'rgba(32,181,223,0.1)', color: T.link, fontSize: "13px", fontWeight: 700, marginBottom: '8px' }}>{record.type}</span>
          <h2 style={{ margin: '0 0 4px', fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '22px', fontWeight: 800, color: T.navy, letterSpacing: '-0.02em' }}>{record.title}</h2>
          <p style={{ margin: 0, fontSize: '13px', color: T.slate2 }}>{record.date} • {record.uploadedBy === 'patient' ? t('reportedProvider') + ' ' : ''}{record.provider} ({record.specialty})</p>
        </div>
        <button onClick={onClose} aria-label={t('close')} style={{ background: 'none', border: "1px solid var(--border)", borderRadius: '8px', cursor: 'pointer', padding: '6px 9px', color: T.slate, fontSize: '16px', lineHeight: 1 }}>✕</button>
      </div>

      <div style={{ padding: '28px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {(record.type === 'Lab Result' || record.sourceType === 'lab-request') && <LabResultReviewStatus review={record.resultReview} fileId={record.reviewFileId} />}
        {record.sourceType === 'consultation-summary' && <div><h3 className='portal-h3'>{t('publishedConsultationRecord')}</h3><p className='text-sm leading-7 text-secondary'>{record.revision ? t('lastRevision', { revision: record.revision }) + ' ' : ''}{summaryPublicationTime(record.publishedAt, locale) ? t('publishedAt', { time: summaryPublicationTime(record.publishedAt, locale) ?? '' }) + ' ' : t('publicationInSummary') + ' '}{t('openLatestSummary')}</p>{!record.sourceHref && <p className='mt-3 text-sm text-secondary'>{t('thisSummaryLinkIsUnavailable')}</p>}</div>}
        {record.summary && (
          <div>
            <h3 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 700, color: T.navy }}>{t('summary')}</h3>
            <div style={{ padding: '16px', borderRadius: '12px', background: "var(--surface-hover)", border: "1px solid var(--border)", fontSize: '14px', color: T.slate, lineHeight: 1.6 }}>{record.summary}</div>
          </div>
        )}

        {record.clinicalNotes && (
          <div>
            <h3 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 700, color: T.navy }}>{t('clinicalNotes')}</h3>
            <div style={{ padding: '16px', borderRadius: '12px', background: "var(--surface-hover)", border: "1px solid var(--border)", fontSize: '14px', color: T.slate, lineHeight: 1.6, whiteSpace: 'pre-line' }}>{record.clinicalNotes}</div>
          </div>
        )}

        {record.recommendations && (
          <div>
            <h3 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 700, color: T.navy }}>{t('recommendations')}</h3>
            <div style={{ padding: '16px', borderRadius: '12px', background: 'rgba(15,158,119,0.05)', border: '1px solid rgba(15,158,119,0.1)', fontSize: '14px', color: T.green, lineHeight: 1.6 }}>{record.recommendations}</div>
          </div>
        )}

        {record.fileType && (
          <div>
            <h3 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 700, color: T.navy }}>{t('attachments')}</h3>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px', borderRadius: '12px', background: "var(--surface)", border: "1px solid var(--border)", boxShadow: '0 2px 8px rgba(4,53,77,0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '44px', height: '44px', borderRadius: '10px', background: 'rgba(32,181,223,0.1)', color: T.link, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Ico p={ICONS.shield} size={22} sw={1.5} />
                </div>
                <div>
                  <p style={{ margin: '0 0 2px', fontSize: '14px', fontWeight: 700, color: T.navy }}>{record.title}.{record.fileType.toLowerCase()}</p>
                  <p style={{ margin: 0, fontSize: "13px", color: T.slate }}>{record.fileType} Document • {record.fileSize}</p>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                {record.canPreview && (
                  <HoverBtn onClick={onPreview} base={{ padding: '0 12px', minHeight: '36px', borderRadius: '8px', border: "1px solid var(--border)", background: "var(--surface)", color: T.navy, fontSize: "13px", fontWeight: 700, cursor: 'pointer' }} on={{ background: "var(--surface-glass)", transform: 'translateY(-1px)' }}>{t('preview')}</HoverBtn>
                )}
                {record.canDownload && (
                  <HoverBtn onClick={onDownload} base={{ padding: '0 12px', minHeight: '36px', borderRadius: '8px', border: 'none', background: T.blue, color: '#fff', fontSize: "13px", fontWeight: 700, cursor: 'pointer' }} on={{ background: '#348CEA', transform: 'translateY(-1px)' }}>{t('download')}</HoverBtn>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <div style={{ padding: '20px 28px', borderTop: "1px solid var(--border)", display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          {record.canDelete && (
            <button onClick={onDeleteRequest} style={{ background: 'none', border: 'none', color: T.red, fontSize: '13px', fontWeight: 700, cursor: 'pointer', padding: '8px 0', textDecoration: 'underline' }}>{t('deleteRecord')}</button>
          )}
        </div>
        <div style={{ display: 'flex', gap: '12px' }}>
          {record.sourceHref && <Link href={record.sourceHref} className='inline-flex min-h-11 items-center rounded-xl border border-theme bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle'>{record.sourceType === 'consultation-summary' ? t('viewSummary') : record.sourceType === 'medication' ? t('viewMedication') : t('viewLabRequest')}</Link>}
          <HoverBtn onClick={onClose} base={{ padding: '0 20px', minHeight: '44px', borderRadius: '12px', background: "var(--surface-glass)", border: "1px solid var(--border)", color: T.navy, fontSize: '13.5px', fontWeight: 600, cursor: 'pointer' }} on={{ background: "var(--surface-glass)", transform: 'translateY(-1px)' }}>{t('close')}</HoverBtn>
        </div>
      </div>
    </ModalOverlay>
  )
}

function PreviewModal({ preview, dialog, onClose, onDownload, onRetry, onEmbedError }: { preview: PreviewState; dialog: React.RefObject<HTMLDialogElement | null>; onClose: () => void; onDownload: () => void; onRetry: () => void; onEmbedError: (access: SecureDocumentAccess) => void }) {
  const t = useTranslations('patientRecords')
  const locale = useLocale()
  const { record, access, loading, error } = preview
  const format = access ? documentPreviewType(access.contentType) : null
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    // React autoFocus can run before a native dialog becomes focusable.
    node?.querySelector<HTMLButtonElement>('[data-preview-close]')?.focus()
    return () => { if (node?.open) node.close() }
  }, [dialog])
  return <dialog ref={dialog} aria-label={t('previewNamed', { title: record.title })} onCancel={event => { event.preventDefault(); onClose() }} className='m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto rounded-2xl border border-theme bg-surface p-5 text-ink shadow-2xl backdrop:bg-slate-950/60 sm:p-7'>
    <div className='flex flex-col gap-4 border-b border-theme pb-5 sm:flex-row sm:items-start sm:justify-between'><div data-preview-heading-panel className='w-full min-w-0 sm:w-auto sm:flex-1'><h2 className='portal-h2 break-words'>{access?.filename || record.title}</h2><p className='text-sm leading-6 text-secondary'>{record.date} · {record.uploadedBy === 'patient' ? t('reportedProvider') + ' ' : ''}{record.provider}</p></div><div className='flex w-full shrink-0 flex-wrap gap-3 sm:w-auto'>{record.canDownload && <PortalButton type='button' onClick={onDownload}>{t('download')}</PortalButton>}<PortalButton data-preview-close type='button' aria-label={t('closePreview')} onClick={onClose}>{t('close')}</PortalButton></div></div>
    <div className='min-w-0 pt-5' aria-busy={loading}>
      {loading ? <p role='status' className='rounded-xl bg-surface-subtle p-4 text-sm text-secondary'>{t('loadingSecurePreview')}</p>
        : preview.expired ? <div role='status' className='rounded-xl border border-theme bg-surface-subtle p-4'><p className='mb-4 text-sm leading-7'>{t('thisPreviewLinkHasExpired')}</p><PortalButton type='button' onClick={onRetry}>{t('requestFreshPreviewAccess')}</PortalButton></div>
        : error ? <div role='alert' className='rounded-xl border border-theme bg-surface-subtle p-4'><p className='mb-3 font-semibold'>{t('previewUnavailable')}</p><p className='text-sm leading-7'>{error}</p><SupportReference requestId={preview.requestId} /><PortalButton type='button' onClick={onRetry}>{t('retryPreview')}</PortalButton></div>
        : preview.unsupported ? <p role='status' className='rounded-xl bg-surface-subtle p-4 text-sm leading-7 text-secondary'>{t('thisFileFormatCannotBe')}</p>
        : access && format ? <><p className='mb-4 text-sm leading-7 text-secondary'>{t('previewAccessExpiresAt')} <time dateTime={new Date(access.expiresAt).toISOString()}>{new Date(access.expiresAt).toLocaleString(locale.startsWith('de') ? 'de-DE' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</time>{t('useDownloadIfYourBrowser')}</p>{format === 'image' ? <img src={access.downloadUrl} referrerPolicy='no-referrer' alt={record.title} onError={() => onEmbedError(access)} className='mx-auto max-h-[65dvh] max-w-full object-contain' /> : <iframe src={access.downloadUrl} referrerPolicy='no-referrer' title={record.title} onError={() => onEmbedError(access)} className='h-[65dvh] min-h-64 w-full rounded-xl border border-theme bg-surface' />}</>
        : <div className='grid gap-4'><h3 className='portal-h3'>{record.title}</h3>{[record.summary, record.clinicalNotes, record.recommendations].filter(Boolean).map((text, index) => <p key={`${record.id}-preview-text-${index}`} className='break-words rounded-xl border border-theme bg-surface-subtle p-4 text-sm leading-7 text-ink'>{text}</p>)}</div>}
    </div>
  </dialog>
}

function DeleteRecordModal({ record, busy, error, requestId, onClose, onConfirm }: { record: MedicalRecord; busy: boolean; error: string; requestId: string | null; onClose: () => void; onConfirm: () => void }) {
  const t = useTranslations('patientRecords')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { const node = dialog.current; node?.showModal(); return () => { node?.close() } }, [])
  return <dialog ref={dialog} aria-labelledby='medical-delete-title' onCancel={event => { event.preventDefault(); if (!busy) onClose() }} className='m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-theme bg-surface p-5 text-ink shadow-2xl backdrop:bg-slate-950/60 sm:p-7'><h2 id='medical-delete-title' className='portal-h2'>{t('deleteMedicalRecord')}</h2><p className='mb-5 break-words text-sm leading-7 text-secondary'>{t('deleteRecordExplanation', { title: record.title })}</p>{error && <div role='alert' className='mb-4 rounded-xl border border-theme bg-surface-subtle p-3'><p className='text-sm leading-7 text-danger'>{error}</p><p className='mt-2 text-sm leading-7 text-secondary'>{t('retryThisSameRecordTo')}</p><SupportReference requestId={requestId} /></div>}{busy && <p role='status' className='mb-4 text-sm text-secondary'>{t('confirmingRecordRemoval')}</p>}<div className='flex flex-wrap gap-3'><PortalButton autoFocus type='button' disabled={busy} onClick={onClose}>{t('cancel')}</PortalButton><PortalButton tone='danger' disabled={busy} onClick={onConfirm}>{busy ? t('deleting') : error ? t('retryDelete') : t('delete')}</PortalButton></div></dialog>
}

// ─── Main Page Inner ───────────────────────────────────────────────────────────

function MedicalRecordsPageInner() {
  const t = useTranslations('patientRecords')
  const locale = useLocale()
  const captureAction = usePortalAction()
  const accountScope = readAccountScope('patient'), renderedPath = usePathname(), renderedQuery = useSearchParams().toString()
  const isCurrentRecordsPage = () => !!accountScope && accountScope === readAccountScope('patient') && currentPortal() === 'patient' && window.location.pathname === renderedPath && new URLSearchParams(window.location.search).toString() === renderedQuery
  const [removedIds, setRemovedIds] = useState<string[]>([])
  const deleting = useRef<AbortController | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false), [deleteError, setDeleteError] = useState(''), [deleteRequestId, setDeleteRequestId] = useState<string | null>(null)
  useEffect(() => () => { deleting.current?.abort(); deleting.current = null }, [])
  const previewVersion = useRef(0)
  const previewDialog = useRef<HTMLDialogElement>(null)
  const previewRequest = useRef<{ version: number; fileId: string; action: ReturnType<typeof captureAction>; controller: AbortController; pending: boolean; path: string; query: string } | null>(null)
  const previewRestoreTarget = useRef<HTMLButtonElement | null>(null)
  const downloadNonce = useRef(0)
  const handledRecordLink = useRef<string | null>(null)
  const downloadRestoreTarget = useRef<HTMLButtonElement | null>(null)
  const downloadScopeRef = useRef<string | null>(null)
  const [downloadSelection, setDownloadSelection] = useState<{ recordId: string; scope: string | null; nonce: number } | null>(null)
  const [downloadPickerScope, setDownloadPickerScope] = useState<string | null>(null)
  const closeDownload = useCallback(() => {
    setDownloadSelection(null)
    const target = downloadRestoreTarget.current
    if (target?.isConnected && readAccountScope('patient') === downloadScopeRef.current) target.focus()
  }, [])
  const loadDownload = useCallback(() => {
    if (!downloadSelection || downloadSelection.scope !== accountScope || accountScope !== readAccountScope('patient') || currentPortal() !== 'patient' || window.location.pathname !== renderedPath || new URLSearchParams(window.location.search).toString() !== renderedQuery) return Promise.reject(new Error(t('scopeChanged')))
    return downloadMedicalRecord(downloadSelection.recordId, { disposition: 'attachment' })
  }, [downloadSelection, accountScope, renderedPath, renderedQuery, t])
  const searchParams = useSearchParams()
  const recordId = searchParams.get('recordId')
  const resource = usePatientResource<{records?: Record<string, unknown>[]; timeline?: Record<string, unknown>[]}>(
    '/api/v1/patient/medical-records', false, {refreshOnFocus: true, refreshIntervalMs: 30000},
  )
  const fallbacks = useMemo(() => ({ title: t('fallbackTitle'), provider: t('fallbackProvider'), specialty: t('fallbackSpecialty'), event: t('fallbackEvent'), source: 'Qarevo Health' }), [t])
  const records = useMemo(() => (Array.isArray(resource.data?.records) ? resource.data.records : []).filter(value => value && typeof value === 'object' && !Array.isArray(value) && (value.sourceType !== 'consultation-summary' || String(value.clinicalStatus).toLowerCase() === 'published')).map(value => normalizeRecord(value, fallbacks)).filter(record => !removedIds.includes(record.id)), [resource.data, removedIds, fallbacks])
  const timeline = useMemo(() => (Array.isArray(resource.data?.timeline) ? resource.data.timeline : []).map(value => normalizeTimeline(value, fallbacks)), [resource.data, fallbacks])
  const loadingRecords = resource.loading
  const [activeTab, setActiveTab] = useState<RecordType | 'All Records'>('All Records')
  const [search, setSearch] = useState('')

  // Modals
  const [isUploading, setIsUploading] = useState(false)
  const [selectedRecord, setSelectedRecord] = useState<MedicalRecord | null>(null)
  const [previewState, setPreviewState] = useState<PreviewState | null>(null)
  const closePreview = useCallback(() => {
    ++previewVersion.current; const request = previewRequest.current; request?.controller.abort(); previewRequest.current = null; if (previewDialog.current?.open) previewDialog.current.close(); setPreviewState(null)
    if (request?.action.isCurrent() && currentPortal() === 'patient' && window.location.pathname === request.path && new URLSearchParams(window.location.search).toString() === request.query && previewRestoreTarget.current?.isConnected) previewRestoreTarget.current.focus()
  }, [])
  useEffect(() => () => { ++previewVersion.current; previewRequest.current?.controller.abort(); previewRequest.current = null }, [])
  const [deleteRecord, setDeleteRecord] = useState<MedicalRecord | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const healthResource = usePatientResource<PatientHealthInfo>('/api/v1/patient/settings/health-info')
  const healthInfo = healthResource.data
  // Dialogs are resolved from the current account's current index on every render.
  // A logout, account change or deleted order cannot leave an old patient's data open.
  const activeRecord = selectedRecord ? records.find(record => record.id === selectedRecord.id) : null
  const activePreviewRecord = previewState && !resource.error ? records.find(record => record.id === previewState.record.id && record.canPreview && record.canDownload === previewState.record.canDownload && record.fileType === previewState.record.fileType && record.reviewFileId === previewState.record.reviewFileId && record.status === previewState.record.status) : null
  const activeDeleteRecord = isCurrentRecordsPage() && deleteRecord?.canDelete ? deleteRecord : null
  const activeDownloadRecord = downloadSelection?.scope === accountScope ? records.find(record => record.id === downloadSelection.recordId && record.canDownload) : null

  // Filters
  const filteredRecords = useMemo(() => {
    return records.filter(r => {
      const matchesSearch = r.title.toLowerCase().includes(search.toLowerCase()) ||
                            r.provider.toLowerCase().includes(search.toLowerCase()) ||
                            r.specialty.toLowerCase().includes(search.toLowerCase())
      const matchesTab = activeTab === 'All Records' || r.type === activeTab
      return matchesSearch && matchesTab
    })
  }, [records, search, activeTab])

  // Counts
  const counts = useMemo(() => {
    const c: Record<string, number> = { 'All Records': records.length }
    CATEGORIES.forEach(cat => { c[cat] = records.filter(r => r.type === cat).length })
    return c
  }, [records])

  const downloadableRecords = useMemo(
    () => records.filter((record) => record.canDownload),
    [records],
  )

  const pickerOpen = Boolean(downloadPickerScope && downloadPickerScope === accountScope && downloadableRecords.length > 0)
  const documentAccessOpen = Boolean(activeDownloadRecord) || pickerOpen

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(null), 4000)
  }, [])

  const handleUploadComplete = (message: string) => { if (!isCurrentRecordsPage()) return; setIsUploading(false); showToast(message); resource.retry() }
  const openUpload = () => { if (!isCurrentRecordsPage() || deleting.current) return; closePreview(); setSelectedRecord(null); setDownloadSelection(null); setDownloadPickerScope(null); setIsUploading(true) }
  const chooseDelete = (record: MedicalRecord) => {
    if (!isCurrentRecordsPage() || isUploading || deleting.current || !records.some(item => item.id === record.id && item.canDelete)) return
    closePreview(); setSelectedRecord(null); setDownloadSelection(null); setDownloadPickerScope(null); setDeleteError(''); setDeleteRequestId(null); setDeleteRecord(record)
  }

  const handleDownloadRecord = (record: MedicalRecord) => {
    if (!isCurrentRecordsPage()) return
    if (isUploading || activeDeleteRecord) { showToast(t('closeDialogBeforeDownload')); return }
    if (!record.canDownload || !accountScope || accountScope !== readAccountScope('patient') || !records.some(item => item.id === record.id && item.canDownload)) return
    if (recordId) handledRecordLink.current = `${accountScope}:${recordId}`
    closePreview(); setSelectedRecord(null); setDownloadPickerScope(null)
    const card = Array.from(document.querySelectorAll<HTMLElement>('[data-medical-record-id]')).find(element => element.dataset.medicalRecordId === record.id)
    const target = card?.querySelector<HTMLButtonElement>('button.medical-record-download') ?? document.querySelector<HTMLButtonElement>('button.record-download-selector')
    downloadRestoreTarget.current = target
    downloadScopeRef.current = accountScope
    target?.focus()
    const next = { recordId: record.id, scope: accountScope, nonce: ++downloadNonce.current }
    setDownloadSelection(current => current?.scope === accountScope && records.some(item => item.id === current.recordId && item.canDownload) ? current : next)
  }

  const handleDownloadRecords = () => {
    if (!isCurrentRecordsPage()) return
    if (isUploading || activeDeleteRecord) { showToast(t('closeDialogBeforeDownload')); return }
    if (downloadableRecords.length === 0) { showToast(t('noDownloadableAttachments')); return }
    if (downloadableRecords.length === 1) { handleDownloadRecord(downloadableRecords[0]); return }
    if (accountScope && accountScope === readAccountScope('patient')) {
      if (recordId) handledRecordLink.current = `${accountScope}:${recordId}`
      closePreview(); setSelectedRecord(null); setDownloadPickerScope(accountScope)
    }
  }

  const handlePreviewRecord = async (record: MedicalRecord) => {
    if (!isCurrentRecordsPage() || !record.canPreview || !records.some(item => item.id === record.id && item.canPreview)) return
    if (previewRequest.current?.pending && previewRequest.current.fileId === record.id) return
    previewRequest.current?.controller.abort()
    const version = ++previewVersion.current, action = captureAction(), controller = new AbortController()
    previewRequest.current = { version, fileId: record.id, action, controller, path: renderedPath, query: renderedQuery, pending: Boolean(record.canDownload && record.fileType) }
    if (recordId) handledRecordLink.current = `${accountScope}:${recordId}`
    const card = Array.from(document.querySelectorAll<HTMLElement>('[data-medical-record-id]')).find(element => element.dataset.medicalRecordId === record.id)
    previewRestoreTarget.current = card?.querySelector<HTMLButtonElement>('button.medical-record-preview') ?? null
    previewRestoreTarget.current?.focus()
    setPreviewState({ record, access: null, expired: false, unsupported: false, loading: Boolean(record.canDownload && record.fileType), error: null })
    if (!record.canDownload || !record.fileType) return
    const isCurrent = () => version === previewVersion.current && action.isCurrent() && isCurrentRecordsPage() && !controller.signal.aborted
    const requestedAt = Date.now()
    try {
      const response = await downloadMedicalRecord(record.id, { disposition: 'inline', signal: controller.signal })
      if (!isCurrent()) return
      const access = validateDocumentAccess(response, record.id, requestedAt, Date.now(), 3600)
      const supported = Boolean(documentPreviewType(access.contentType))
      setPreviewState({ record, access: supported ? access : null, expired: false, unsupported: !supported, loading: false, error: null })
    } catch (error) {
      if (!isCurrent()) return
      setPreviewState({ record, access: null, expired: false, unsupported: false, loading: false,
        error: getApiErrorDetail(error) ?? t('previewFailed'), requestId: getApiErrorRequestId(error) })
    } finally { if (previewRequest.current?.version === version) previewRequest.current.pending = false }
  }

  useEffect(() => {
    if (!previewState) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- closes the preview, its request and dialog once its record is gone
    if (!activePreviewRecord) { closePreview(); return }
    const access = previewState.access, request = previewRequest.current
    const check = (event?: Event) => {
      const expiredSession = event?.type === 'qarevo:auth-session-expired' && (event as CustomEvent<{ portal?: string }>).detail?.portal === 'patient'
      if (!request?.action.isCurrent() || currentPortal() !== 'patient' || window.location.pathname !== renderedPath || new URLSearchParams(window.location.search).toString() !== renderedQuery || expiredSession) { closePreview(); return }
      if (access && Date.now() >= access.expiresAt) setPreviewState(current => current?.access === access ? { ...current, access: null, expired: true } : current)
    }
    const timer = access ? window.setTimeout(check, Math.max(0, access.expiresAt - Date.now())) : null
    window.addEventListener(ACCOUNT_CHANGED, check); window.addEventListener('storage', check); window.addEventListener('focus', check); window.addEventListener('qarevo:auth-session-expired', check); document.addEventListener('visibilitychange', check)
    return () => { if (timer !== null) clearTimeout(timer); window.removeEventListener(ACCOUNT_CHANGED, check); window.removeEventListener('storage', check); window.removeEventListener('focus', check); window.removeEventListener('qarevo:auth-session-expired', check); document.removeEventListener('visibilitychange', check) }
  }, [previewState, activePreviewRecord, closePreview, renderedPath, renderedQuery])

  const previewEmbedError = (access: SecureDocumentAccess) => {
    const request = previewRequest.current
    if (!request?.action.isCurrent() || !isCurrentRecordsPage()) return
    setPreviewState(current => current?.access === access ? { ...current, access: null, error: t('displayFailed'), requestId: null } : current)
  }

  const handleDeleteConfirmed = async () => {
    if (!deleteRecord?.canDelete || !isCurrentRecordsPage() || deleting.current) return
    const targetId = deleteRecord.id, action = captureAction(), cancel = new AbortController(); deleting.current = cancel; setDeleteBusy(true); setDeleteError(''); setDeleteRequestId(null)
    const isCurrent = () => action.isCurrent() && isCurrentRecordsPage() && !cancel.signal.aborted
    try {
      const response = await deleteMedicalRecord(targetId, cancel.signal)
      if (!isCurrent()) return
      const receipt = medicalRecordDeleteReceipt(response, targetId)
      if (!receipt) throw new Error(t('removeUnconfirmedSafe'))
      setRemovedIds(previous => previous.includes(targetId) ? previous : [...previous, targetId]); closePreview(); setDeleteRecord(null); setSelectedRecord(null); setDownloadSelection(null); setDownloadPickerScope(null)
      resource.retry(); showToast(receipt.replayed ? t('removeReplayed') : t('removed'))
    } catch (failure) { if (isCurrent()) { setDeleteError(getApiErrorDetail(failure) || t('removeUnconfirmed')); setDeleteRequestId(getApiErrorRequestId(failure)) } }
    finally { if (deleting.current === cancel) deleting.current = null; if (action.isCurrent() && isCurrentRecordsPage()) setDeleteBusy(false) }
  }

  useEffect(() => {
    const linkKey = `${accountScope}:${recordId}`
    if (!recordId || handledRecordLink.current === linkKey || activeDownloadRecord || downloadPickerScope === accountScope) return

    const intent = previewVersion.current
    const timer = window.setTimeout(() => {
      if (intent !== previewVersion.current || handledRecordLink.current === linkKey) return
      const record = records.find((item) => item.id === recordId)
      if (record) {
        handledRecordLink.current = linkKey
        setActiveTab('All Records')
        setSelectedRecord(record)
      }
    }, 0)

    return () => window.clearTimeout(timer)
  }, [recordId, records, accountScope, activeDownloadRecord, downloadPickerScope])

  return (
    <PatientPortalShell
      eyebrow={t('patientPlatform')}
      title={t('medicalRecords')}
      description={t('securelyAccessAndManageYour')}
      headerActions={
        <>
          <PortalButton disabled={resource.refreshing} onClick={resource.retry}>{resource.refreshing ? t('refreshing') : t('refresh')}</PortalButton>
          <HoverBtn
            onClick={handleDownloadRecords}
            className='record-download-selector'
            base={{ minHeight: '44px', padding: '0 16px', borderRadius: '12px', border: "1px solid var(--border)", background: "var(--surface-glass)", color: T.navy, fontSize: '13.5px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px', boxShadow: '0 2px 8px rgba(4,53,77,0.06)', whiteSpace: 'nowrap' }}
            on={{ background: "var(--surface-glass)", transform: 'translateY(-1px)' }}
          >
            {t('chooseARecordToDownload')}
          </HoverBtn>
          <HoverBtn
            onClick={openUpload}
            base={{ minHeight: '44px', padding: '0 18px', borderRadius: '12px', border: 'none', background: `linear-gradient(135deg, ${T.blue} 0%, var(--primary-end) 100%)`, color: '#fff', fontSize: '13.5px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px', boxShadow: '0 5px 16px rgba(32,181,223,0.3)', whiteSpace: 'nowrap' }}
            on={{ transform: 'translateY(-1px)', boxShadow: '0 8px 22px rgba(52,140,234,0.34)' }}
          >
            {t('uploadMedicalRecord')}
          </HoverBtn>
        </>
      }
      rightRail={
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Important Medical Info */}
          <div style={{ background: "var(--surface-glass)", backdropFilter: 'blur(20px)', borderRadius: '20px', border: "1px solid var(--border)", padding: '20px', boxShadow: Sh.card }}>
            <h3 style={{ margin: '0 0 16px', fontSize: '16px', fontWeight: 800, color: T.navy, letterSpacing: '-0.02em' }}>{t('importantMedicalInfo')}</h3>
            {healthResource.error && <div role='alert'><p>{t('medicalProfileCouldNotBe')}</p><PortalButton onClick={healthResource.retry}>{t('retryMedicalProfile')}</PortalButton></div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: "1px solid var(--border)", paddingBottom: '8px' }}>
                <span style={{ fontSize: '13px', color: T.slate }}>{t('bloodGroup')}</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: healthInfo?.blood_type ? T.red : T.slate2 }}>{healthInfo?.blood_type || (healthResource.loading ? t('loading') : healthResource.error ? t('unavailable') : t('notSet'))}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: "1px solid var(--border)", paddingBottom: '8px' }}>
                <span style={{ fontSize: '13px', color: T.slate }}>{t('knownAllergies')}</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: T.navy, textAlign: 'right' }}>{healthInfo?.allergies || (healthResource.loading ? t('loading') : healthResource.error ? t('unavailable') : t('notRecorded'))}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: "1px solid var(--border)", paddingBottom: '8px' }}>
                <span style={{ fontSize: '13px', color: T.slate }}>{t('conditions')}</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: T.navy, textAlign: 'right' }}>{healthInfo?.medical_conditions || (healthResource.loading ? t('loading') : healthResource.error ? t('unavailable') : t('notRecorded'))}</span>
              </div>
            </div>
          </div>

          {/* Timeline */}
          <div style={{ background: "var(--surface-glass)", backdropFilter: 'blur(20px)', borderRadius: '20px', border: "1px solid var(--border)", padding: '20px', boxShadow: Sh.card }}>
            <h3 style={{ margin: '0 0 16px', fontSize: '16px', fontWeight: 800, color: T.navy, letterSpacing: '-0.02em' }}>{t('careTimeline')}</h3>
            {timeline.length === 0 ? (
              <p style={{ margin: 0, fontSize: '13px', color: T.slate, lineHeight: 1.6 }}>{t('yourUploadedRecordsAndClinical')}</p>
            ) : (
              <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '16px', paddingLeft: '8px' }}>
                <div style={{ position: 'absolute', left: '12px', top: '10px', bottom: '10px', width: '2px', background: "var(--surface-hover)" }} />
                {timeline.map((evt, idx) => (
                  <div key={evt.id} style={{ position: 'relative', paddingLeft: '24px' }}>
                    <div style={{ position: 'absolute', left: '0', top: '4px', width: '10px', height: '10px', borderRadius: '50%', background: idx === 0 ? T.blue : 'rgba(255,255,255,1)', border: `2px solid ${idx === 0 ? T.blue : "var(--border)"}`, boxShadow: idx === 0 ? '0 0 0 3px rgba(32,181,223,0.2)' : 'none' }} />
                    <p style={{ margin: '0 0 2px', fontSize: "13px", fontWeight: 700, color: T.slate2 }}>{evt.date}</p>
                    <p style={{ margin: '0 0 2px', fontSize: '13.5px', fontWeight: 700, color: T.navy }}>{evt.event}</p>
                    <p style={{ margin: 0, fontSize: "13px", color: T.slate }}>{evt.provider}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Security Notice */}
          <div style={{ background: 'linear-gradient(135deg, rgba(15,158,119,0.05) 0%, rgba(32,181,223,0.05) 100%)', borderRadius: '20px', border: '1px solid rgba(15,158,119,0.15)', padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <Ico p={ICONS.lock} size={16} sw={2} color={T.green} />
              <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: T.navy }}>{t('securePrivate')}</h4>
            </div>
            <p style={{ margin: '0 0 12px', fontSize: "13px", color: T.slate, lineHeight: 1.6 }}>{t('yourMedicalRecordsAreEncrypted')}</p>
            <Link href={PATIENT_ROUTES.settings} style={{ fontSize: "13px", fontWeight: 700, color: T.link, textDecoration: 'none' }}>{t('privacySettings')}</Link>
          </div>
        </div>
      }
    >
      <style>{`
        .mr-tabs::-webkit-scrollbar { display: none; }
        .mr-card-grid { display: grid; gap: 12px; }
        .mr-overview-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }

        @media (max-width: 900px) {
          .mr-overview-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 500px) {
          .mr-overview-grid { grid-template-columns: 1fr; }
        }
        /* Phones: a labelled select instead of a sideways-scrolling row of chips. */
        @media (max-width: 640px) {
          .mr-tabs { display: none !important; }
          .mr-type-select { display: block !important; }
        }
      `}</style>

      {/* Overview Cards */}
      <div className="mr-overview-grid">
        {[
          { label: t('totalRecords'), value: counts['All Records'], filter: 'All Records' },
          { label: t('consultations'), value: counts['Consultation'], filter: 'Consultation' },
          { label: t('labResults'), value: counts['Lab Result'], filter: 'Lab Result' },
          { label: t('prescriptions'), value: counts['Prescription'], filter: 'Prescription' },
        ].map(item => (
          <button
            key={item.label}
            onClick={() => setActiveTab(item.filter as RecordType | 'All Records')}
            style={{ textAlign: 'left', padding: '16px', borderRadius: '16px', border: `1px solid ${activeTab === item.filter ? 'rgba(32,181,223,0.3)' : "var(--border)"}`, background: activeTab === item.filter ? 'rgba(32,181,223,0.06)' : "var(--surface-glass)", boxShadow: activeTab === item.filter ? '0 4px 12px rgba(32,181,223,0.1)' : '0 2px 8px rgba(4,53,77,0.04)', cursor: 'pointer', transition: 'all 0.15s ease' }}
          >
            <p style={{ margin: '0 0 6px', fontSize: "13px", fontWeight: 700, textTransform: 'uppercase', color: activeTab === item.filter ? T.link : T.slate2 }}>{item.label}</p>
            <p style={{ margin: 0, fontSize: '24px', fontWeight: 800, color: T.navy }}>{item.value}</p>
          </button>
        ))}
      </div>

      <div style={{ background: "var(--surface-glass)", backdropFilter: 'blur(20px)', borderRadius: '20px', border: "1px solid var(--border)", boxShadow: Sh.card, padding: '20px' }}>

        {/* Search & Tabs */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '20px' }}>
          <div style={{ position: 'relative' }}>
            <span style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: T.slate2, pointerEvents: 'none' }}>
              <Ico p={ICONS.search} size={16} sw={1.8} />
            </span>
            <input
              type="search"
              placeholder={t('searchByDocumentNamePhysician')}
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ width: '100%', height: '46px', borderRadius: '14px', border: "1px solid var(--border)", padding: '0 16px 0 42px', fontSize: '14px', color: T.navy, background: "var(--surface)", outline: 'none' }}
            />
          </div>

          <div className="mr-type-select" style={{ display: 'none', fontSize: '13px', fontWeight: 600, color: 'var(--text)' }}>
            <label htmlFor="mr-type">{t('upload.documentType')}</label>
            <select id="mr-type" value={activeTab} onChange={event => setActiveTab(event.target.value as RecordType | 'All Records')} style={{ display: 'block', width: '100%', marginTop: '6px', minHeight: '44px', borderRadius: '12px', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', padding: '0 12px' }}>
              {['All Records', ...CATEGORIES].map(cat => <option key={cat} value={cat}>{t(`upload.${TYPE_KEYS[cat]}`)} ({counts[cat] ?? 0})</option>)}
            </select>
          </div>
          <div className="mr-tabs" style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px' }}>
            {['All Records', ...CATEGORIES].map(cat => (
              <button
                key={cat}
                onClick={() => setActiveTab(cat as RecordType | 'All Records')}
                style={{
                  padding: '8px 16px',
                  borderRadius: '999px',
                  border: `1px solid ${activeTab === cat ? T.blue : "var(--border)"}`,
                  background: activeTab === cat ? 'rgba(32,181,223,0.1)' : 'transparent',
                  color: activeTab === cat ? T.link : T.slate,
                  fontSize: '13px',
                  fontWeight: activeTab === cat ? 700 : 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                {t(`upload.${TYPE_KEYS[cat]}`)} ({counts[cat] ?? 0})
              </button>
            ))}
          </div>
        </div>

        {/* Record List */}
        {resource.error && <div role='alert' className='mb-4 rounded-xl border border-theme bg-surface-subtle p-4 text-ink'><p>{resource.errorMessage}</p><SupportReference requestId={resource.errorRequestId} /><PortalButton onClick={resource.retry}>{t('retryMedicalRecords')}</PortalButton></div>}
        <div className="mr-card-grid">
          {loadingRecords ? (
            <div style={{ padding: '48px 24px', textAlign: 'center', background: "var(--surface-hover)", borderRadius: '16px', border: "1px dashed var(--border)" }}>
              <p role='status' style={{ margin: 0, fontSize: '14px', color: T.slate }}>{t('loadingMedicalRecords')}</p>
            </div>
          ) : resource.error ? null : filteredRecords.length === 0 ? (
            <div style={{ padding: '48px 24px', textAlign: 'center', background: "var(--surface-hover)", borderRadius: '16px', border: "1px dashed var(--border)" }}>
              {search ? <div style={{ width: '56px', height: '56px', borderRadius: '18px', background: 'rgba(32,181,223,0.1)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '16px' }}><Ico p={ICONS.search} size={24} sw={1.5} /></div> : <div style={{ marginBottom: '12px' }}><TileStack3D size={110} /></div>}
              <h3 style={{ margin: '0 0 8px', fontSize: '16px', fontWeight: 700, color: T.navy }}>{search ? t('noMatch') : t('noRecords')}</h3>
              <p style={{ margin: '0 0 20px', fontSize: '14px', color: T.slate, maxWidth: '320px', marginLeft: 'auto', marginRight: 'auto' }}>
                {search ? t('adjustSearch') : t('recordsWillAppear')}
              </p>
              {search ? (
                <HoverBtn onClick={() => { setSearch(''); setActiveTab('All Records') }} base={{ padding: '0 20px', minHeight: '40px', borderRadius: '10px', border: "1px solid var(--border)", background: "var(--surface)", color: T.navy, fontSize: '13px', fontWeight: 600, cursor: 'pointer' }} on={{ transform: 'translateY(-1px)' }}>{t('clearFilters')}</HoverBtn>
              ) : (
                <HoverBtn onClick={openUpload} base={{ padding: '0 20px', minHeight: '40px', borderRadius: '10px', border: 'none', background: T.blue, color: '#fff', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }} on={{ background: '#348CEA', transform: 'translateY(-1px)' }}>{t('uploadMedicalRecord')}</HoverBtn>
              )}
            </div>
          ) : (
            filteredRecords.map(record => (
              <div key={record.id} data-medical-record-id={record.id} style={{ display: 'flex', flexDirection: 'column', padding: '16px', borderRadius: '16px', border: "1px solid var(--border)", background: "var(--surface)", boxShadow: '0 2px 8px rgba(4,53,77,0.03)', transition: 'all 0.15s ease' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '12px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '4px' }}>
                      <span style={{ fontSize: "13px", fontWeight: 700, padding: '3px 8px', borderRadius: '999px', background: 'rgba(32,181,223,0.1)', color: T.link }}>{record.type}</span>
                      <span style={{ fontSize: "13px", fontWeight: 600, color: T.slate2 }}>{record.date}</span>
                      <ClinicalStatusBadge status={record.clinicalStatus ?? record.status} domain={record.sourceType === 'medication' ? 'medication' : record.sourceType === 'lab-request' ? 'lab-request' : 'record'} />
                    </div>
                    <h3 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 800, color: T.navy }}>{record.title}</h3>
                    <p style={{ margin: 0, fontSize: '13px', color: T.slate }}>{record.uploadedBy === 'patient' ? t('reportedProvider') + ' ' : ''}{record.provider} <span style={{ color: T.slate2 }}>• {record.specialty}</span></p>
                  </div>
                </div>
                {!record.sourceType && (record.canDownload || record.canDelete || record.fileType) && <p className='mb-3 text-sm font-semibold text-secondary'>{record.uploadedBy === 'patient' ? t('sourcePatient') : record.uploadedBy === 'care_team' ? t('sourceCareTeam') : t('sourceUnknown')}</p>}
                {record.sourceType === 'consultation-summary' && <p className='mb-3 text-sm leading-6 text-secondary'>{record.revision ? t('lastRevision', { revision: record.revision }) + ' ' : ''}{summaryPublicationTime(record.publishedAt, locale) ? t('publishedAt', { time: summaryPublicationTime(record.publishedAt, locale) ?? '' }) : t('openSummaryDetails')}</p>}
                {(record.type === 'Lab Result' || record.sourceType === 'lab-request') && <div className='mb-3'><LabResultReviewStatus review={record.resultReview} fileId={record.reviewFileId} /></div>}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 'auto' }}>
                  {record.sourceType === 'consultation-summary' && record.sourceHref && <Link href={record.sourceHref} className='portal-button portal-button-primary q-button q-button-primary'>{t('viewConsultationSummary')}</Link>}
                  {record.sourceType === 'consultation-summary' && !record.sourceHref && <p className='text-sm leading-6 text-secondary'>{t('thisSummaryLinkIsUnavailable2')}</p>}
                  <HoverBtn
                    onClick={() => { if (recordId) handledRecordLink.current = `${accountScope}:${recordId}`; closePreview(); setSelectedRecord(record) }}
                    base={{ padding: '0 14px', minHeight: '36px', borderRadius: '10px', border: "1px solid var(--border)", background: "var(--surface)", color: T.navy, fontSize: "13px", fontWeight: 700, cursor: 'pointer', boxShadow: '0 2px 4px rgba(4,53,77,0.02)' }}
                    on={{ background: "var(--surface-glass)", transform: 'translateY(-1px)' }}
                  >
                    {t('viewDetails')}
                  </HoverBtn>
                  {record.canPreview && (
                    <HoverBtn
                      onClick={() => void handlePreviewRecord(record)}
                      className='medical-record-preview'
                      base={{ padding: '0 14px', minHeight: '36px', borderRadius: '10px', border: 'none', background: 'rgba(32,181,223,0.1)', color: T.link, fontSize: "13px", fontWeight: 700, cursor: 'pointer' }}
                      on={{ background: 'rgba(32,181,223,0.15)', transform: 'translateY(-1px)' }}
                    >
                      {record.fileType ? t('previewType', { type: record.fileType }) : t('preview')}
                    </HoverBtn>
                  )}
                  {record.canDownload && (
                    <HoverBtn
                      onClick={() => handleDownloadRecord(record)}
                      className='medical-record-download'
                      ariaLabel={t('downloadNamed', { title: record.title })}
                      base={{ padding: '0 14px', minHeight: '36px', borderRadius: '10px', border: "1px solid var(--border)", background: 'transparent', color: T.slate, fontSize: "13px", fontWeight: 600, cursor: 'pointer' }}
                      on={{ background: "var(--surface-hover)", color: T.navy, transform: 'translateY(-1px)' }}
                    >
                      {t('download')}
                    </HoverBtn>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {downloadPickerScope && downloadPickerScope === accountScope && downloadableRecords.length > 0 && <DownloadRecordPicker records={downloadableRecords} onChoose={handleDownloadRecord} onClose={() => setDownloadPickerScope(null)} />}
      {activeDownloadRecord && downloadSelection && <SecureDocumentAccessDialog key={`${downloadSelection.scope}:${downloadSelection.recordId}:${downloadSelection.nonce}`} documentTitle={activeDownloadRecord.title} documentKind={t('fallbackTitle')} expectedFileId={activeDownloadRecord.id} maxLifetimeSeconds={3600} loadDocument={loadDownload} onClose={closeDownload} />}
      {isUploading && <UploadRecordModal onClose={() => { if (isCurrentRecordsPage()) setIsUploading(false) }} onResolved={handleUploadComplete} />}
      {!documentAccessOpen && !isUploading && !activeDeleteRecord && activeRecord && (
        <RecordDetailsModal
          record={activeRecord}
          onClose={() => setSelectedRecord(null)}
          onPreview={() => { void handlePreviewRecord(activeRecord); setSelectedRecord(null) }}
          onDownload={() => void handleDownloadRecord(activeRecord)}
          onDeleteRequest={() => chooseDelete(activeRecord)}
        />
      )}
      {!documentAccessOpen && !isUploading && !activeDeleteRecord && previewState && activePreviewRecord && <PreviewModal dialog={previewDialog} preview={{...previewState, record: activePreviewRecord}} onClose={closePreview} onDownload={() => void handleDownloadRecord(activePreviewRecord)} onRetry={() => void handlePreviewRecord(activePreviewRecord)} onEmbedError={previewEmbedError} />}
      {!isUploading && !documentAccessOpen && activeDeleteRecord && <DeleteRecordModal record={activeDeleteRecord} busy={deleteBusy} error={deleteError} requestId={deleteRequestId} onClose={() => { if (!deleting.current && isCurrentRecordsPage()) setDeleteRecord(null) }} onConfirm={() => void handleDeleteConfirmed()} />}

      {/* Toast */}
      {toast && (
        <div role='status' aria-live='polite' style={{ position: 'fixed', bottom: '24px', right: '24px', zIndex: 1000, display: 'flex', alignItems: 'center', gap: '10px', padding: '14px 18px', borderRadius: '14px', background: "var(--surface-glass)", backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', border: '1px solid rgba(15,158,119,0.22)', boxShadow: '0 8px 28px rgba(4,53,77,0.14)', color: T.navy, fontSize: '13.5px', fontWeight: 600 }}>
          <span style={{ width: '22px', height: '22px', borderRadius: '50%', background: 'rgba(15,158,119,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Ico p={ICONS.check} size={13} sw={2.2} color={T.green} />
          </span>
          {toast}
        </div>
      )}
    </PatientPortalShell>
  )
}

const subscribeMedicalAccount = (changed: () => void) => { window.addEventListener(ACCOUNT_CHANGED, changed); window.addEventListener('storage', changed); return () => { window.removeEventListener(ACCOUNT_CHANGED, changed); window.removeEventListener('storage', changed) } }
function MedicalRecordsRoute() {
  const path = usePathname(), query = useSearchParams().toString(), scope = useSyncExternalStore(subscribeMedicalAccount, () => readAccountScope('patient'), () => null)
  return <MedicalRecordsPageInner key={JSON.stringify([scope, path, query])} />
}
export default function PatientMedicalRecordsPage() {
  const t = useTranslations('patientRecords'); return <Suspense fallback={<p role='status'>{t('loadingMedicalRecords2')}</p>}><MedicalRecordsRoute /></Suspense> }
