'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useNavigationGuard } from 'nextjs-nav-guard'
import SupportReference from '@/components/ui/SupportReference'
import UnsavedChangesDialog from '@/components/ui/UnsavedChangesDialog'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { ApiError, apiGet, apiPost, apiPut, completeDoctorConsultation, getApiErrorCode, getApiErrorDetail, getApiErrorRequestId } from '@/lib/api'
import { clinicalFields, contentOf, emptyRecord, matchesDraft, recordErrors, type ClinicalRecordState, type PublishedClinicalRecord, type RecordContent, type RecordProblem } from '@/lib/clinical-record'
import { intlLocale } from '@/lib/intl-locale'
import { publicationHref } from '@/lib/clinical-publications'
import { confirmedDraft, confirmedPublication, readRecordState, requiresRecordReload } from '@/lib/clinical-record-responses'
import type { RecordStage } from './CaseStatusLine'
import { usePortalAction } from '@/lib/portal-action'
import { isSaveChord } from '@/lib/doctor-queue'

type Props = {
  consultationId: string
  episodeId?: string | null
  consultationStatus: string
  onRefreshStatus: (expectFinished: boolean) => Promise<void>
  closeIfInaccessible: (err: unknown) => boolean
  onStage?: (stage: RecordStage) => void
}
const control = 'mt-2 w-full rounded-xl border border-theme bg-canvas px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-blue-500'
/** Pause after the last keystroke before a draft is saved automatically. */
const AUTOSAVE_DELAY_MS = 4000
const secondary = 'rounded-xl border border-theme bg-surface px-4 py-3 font-semibold text-ink hover:bg-surface-subtle disabled:opacity-60'

export default function ClinicalRecordEditor({ consultationId, episodeId, consultationStatus, onRefreshStatus, closeIfInaccessible, onStage }: Props) {
  const t = useTranslations('recordEditor'), locale = useLocale(), timeLocale = intlLocale(locale)
  const problemText = (field: (typeof clinicalFields)[number], problem: RecordProblem | undefined) => !problem ? ''
    : problem === 'required' ? t('fieldRequired', { label: t(`fields.${field.message}.label`) })
      : t('fieldTooLong', { label: t(`fields.${field.message}.label`), max: field.max.toLocaleString(timeLocale) })
  const path = `/api/v1/doctor/workspace/${encodeURIComponent(consultationId)}/clinical-record`
  const captureAction = usePortalAction()
  const [state, setState] = useState<ClinicalRecordState>({ draft: null, published: null })
  const [form, setForm] = useState<RecordContent>({ ...emptyRecord })
  const [amendment, setAmendment] = useState('')
  const [editing, setEditing] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [reviewedDraft, setReviewedDraft] = useState<PublishedClinicalRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [refreshError, setRefreshError] = useState<{ requestId: string | null; expectFinished: boolean } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmingReload, setConfirmingReload] = useState(false)
  const [error, setError] = useState('')
  const [errorRequestId, setErrorRequestId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [errors, setErrors] = useState<ReturnType<typeof recordErrors>>({})
  const [amendmentError, setAmendmentError] = useState('')
  // Autosave: a quiet draft save a few seconds after typing stops. Fields stay editable; text typed
  // while it is in flight is kept (the response only updates the stored draft and its version).
  const [autosave, setAutosave] = useState<{ state: 'idle' | 'saving' | 'saved' | 'failed'; at?: string }>({ state: 'idle' })
  const [autosaveStopped, setAutosaveStopped] = useState(false)
  const latest = useRef({ form, amendment })
  const saving = useRef(false)
  const canReview = !unavailable && !dirty && !autosaveStopped && autosave.state !== 'saving' && matchesDraft(state.draft, consultationId, form, amendment)
  const reviewed = canReview && reviewedDraft === state.draft
  // Tell the page where documentation stands, for its case status line.
  const stage: RecordStage = loading ? 'loading' : unavailable ? 'unavailable'
    : editing && state.published ? 'amendment'
    : state.draft ? 'draft' : state.published ? 'published' : 'none'
  useEffect(() => { onStage?.(stage) }, [stage, onStage])
  useLayoutEffect(() => { latest.current = { form, amendment } }, [form, amendment])
  const navigation = useNavigationGuard({
    // Session expiry/logout must still remove clinical content from the screen.
    enabled: ({ to }) => (dirty || busy !== null || autosave.state === 'saving') && !to.startsWith('/auth/'),
  })

  // Reading the case status is independent of the confirmed clinical write.
  // A retry here must never publish or complete a second time.
  async function refreshStatus(expectFinished = ['ENDED', 'COMPLETED'].includes(consultationStatus)) {
    const action = captureAction()
    setBusy('refresh')
    try { await onRefreshStatus(expectFinished); setRefreshError(null) }
    catch (err) {
      if (!action.isCurrent() || closeIfInaccessible(err)) return
      setRefreshError({ expectFinished, requestId: getApiErrorRequestId(err) })
    }
    finally { setBusy(null) }
  }
  const refreshAfterReload = useEffectEvent(refreshStatus)
  const handleLoadError = useEffectEvent((err: unknown) => {
    if (closeIfInaccessible(err)) return
    // A temporary outage must still allow an explicit save against the last known version.
    // Autosave and approval remain paused until the server confirms the new draft.
    if (!dirty || (err instanceof ApiError && err.status >= 400 && err.status < 500)) setUnavailable(true)
    setError(getApiErrorDetail(err) || t('loadFailed')); setErrorRequestId(getApiErrorRequestId(err))
  })
  const checkReload = useEffectEvent((response: unknown) => readRecordState(response, consultationId, episodeId, state))

  useEffect(() => {
    let current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading state of the record request this effect starts
    setLoading(true); setError(''); setErrorRequestId(null); setNotice(''); setReviewedDraft(null)
    apiGet<unknown>(path).then(async response => {
      if (!current) return
      const data = checkReload(response)
      if (!data) { setUnavailable(true); setError(t('loadFailed')); return }
      setUnavailable(false)
      setState(data); setForm(contentOf(data.draft ?? data.published)); setDirty(false)
      setAmendment(data.draft?.amendment_reason ?? ''); setEditing(Boolean(data.draft) || !data.published)
      setErrors({}); setAmendmentError(''); setAutosave({ state: 'idle' }); setAutosaveStopped(false)
      if (attempt > 0 && data.published && !data.draft) await refreshAfterReload()
    }).catch(err => { if (current) handleLoadError(err) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [path, consultationId, episodeId, attempt, t])

  function changed() {
    setDirty(true); setReviewedDraft(null); setNotice('')
  }

  function handleWriteFailure(err: unknown, fallback: string) {
    if (closeIfInaccessible(err)) return
    const conflict = err instanceof ApiError && requiresRecordReload(err.status, getApiErrorCode(err))
    if (conflict) {
      setReviewedDraft(null)
      setUnavailable(true)
    }
    setError(conflict ? t('recordConflict') : getApiErrorDetail(err) || fallback)
    setErrorRequestId(getApiErrorRequestId(err))
  }

  // Every save path shares the same in-flight lock and server version. Only a
  // manual save locks the fields. Autosave must preserve subsequent typing.
  async function save(automatic = false) {
    if (saving.current || busy || loading || confirmingReload || unavailable) return
    if (automatic && (!dirty || autosaveStopped)) return
    const validation = recordErrors(form, false)
    const reasonError = state.published && amendment.trim().length < 4 ? t('amendmentReasonError') : ''
    if (!automatic) {
      setError(''); setErrorRequestId(null); setNotice('')
      setErrors(validation); setAmendmentError(reasonError)
    }
    if (Object.keys(validation).length || reasonError) return
    const action = captureAction()
    saving.current = true
    setReviewedDraft(null)
    if (automatic) setAutosave({ state: 'saving' })
    else setBusy('save')
    const base = state.draft ?? state.published
    try {
      const response = await apiPut<unknown>(path, { ...form, consultation_id: consultationId,
        record_id: base?.id ?? null, expected_version: base?.version ?? 0, amendment_reason: amendment.trim() || null })
      const draft = confirmedDraft(response, state, consultationId, episodeId, form, amendment)
      if (!draft) {
        setError(t('draftUnconfirmed')); setErrorRequestId(null)
        setAutosave({ state: 'failed' }); setAutosaveStopped(true)
        return
      }
      setState(previous => ({ ...previous, draft }))
      setAutosaveStopped(false)
      if (latest.current.form !== form || latest.current.amendment !== amendment) {
        setAutosave({ state: 'idle' })
        return
      }
      setDirty(false)
      if (!automatic) {
        setForm(contentOf(draft))
        setNotice(t('draftSavedAt', { time: new Date(draft.updated_at).toLocaleTimeString(timeLocale, { hour: '2-digit', minute: '2-digit' }) }))
      }
      setAutosave({ state: 'saved', at: draft.updated_at })
    } catch (err) {
      setAutosave({ state: 'failed' }); setAutosaveStopped(true)
      if (action.isCurrent()) handleWriteFailure(err, t('draftSaveFailed'))
    } finally {
      saving.current = false
      if (!automatic) setBusy(null)
    }
  }

  // Ctrl+S / Cmd+S saves the draft while documenting, anywhere on the page, instead of the
  // browser's "save page" dialog. Outside editing the browser keeps its own behaviour.
  const saveFromEffect = useEffectEvent(save)
  useEffect(() => {
    if (!editing) return
    const handle = (event: KeyboardEvent) => {
      if (!isSaveChord(event) || document.querySelector('dialog[open]')) return
      event.preventDefault()
      if (busy === null && dirty && autosave.state !== 'saving') void saveFromEffect()
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [editing, busy, dirty, autosave.state])

  useEffect(() => {
    if (!editing || !dirty || busy || loading || unavailable || confirmingReload || autosaveStopped || autosave.state === 'saving') return
    const timer = window.setTimeout(() => { void saveFromEffect(true) }, AUTOSAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [form, amendment, editing, dirty, busy, loading, unavailable, confirmingReload, autosaveStopped, autosave.state])

  async function publish() {
    setError(''); setErrorRequestId(null); setNotice('')
    const validation = recordErrors(form, true); setErrors(validation)
    if (Object.keys(validation).length) { setError(t('completeFields')); return }
    if (saving.current || !canReview || !state.draft) { setError(t('saveThenReview')); return }
    if (!reviewed) { setError(t('confirmReview')); return }
    const action = captureAction()
    setBusy('publish')
    try {
      const response = await apiPost<unknown>(`${path}/publish`, { record_id: state.draft.id, expected_version: state.draft.version, reviewed: true })
      if (!action.isCurrent()) return
      const published = confirmedPublication(response, state.draft)
      if (!published) {
        setReviewedDraft(null); setUnavailable(true); setError(t('publicationMismatch'))
        return
      }
      setState({ draft: null, published }); setEditing(false); setDirty(false); setReviewedDraft(null)
      setForm(contentOf(published)); setAutosave({ state: 'idle' })
      setNotice(t('published'))
      await refreshStatus()
    } catch (err) { if (action.isCurrent()) handleWriteFailure(err, t('publishUnconfirmed')) }
    finally { setBusy(null) }
  }

  async function reconcile() {
    const action = captureAction()
    setBusy('reconcile'); setError(''); setErrorRequestId(null)
    try {
      const result = await completeDoctorConsultation(consultationId)
      if (!action.isCurrent()) return
      if (result?.consultation?.consultation_id !== consultationId || !['ENDED', 'COMPLETED'].includes(result.consultation.status)) {
        setError(t('completeFailed')); return
      }
      setNotice(t('completed'))
      await refreshStatus(true)
    }
    catch (err) {
      if (!action.isCurrent() || closeIfInaccessible(err)) return
      setError(getApiErrorDetail(err) || t('completeFailed')); setErrorRequestId(getApiErrorRequestId(err))
    }
    finally { setBusy(null) }
  }

  if (loading) return <section className='rounded-2xl border border-theme bg-surface p-6' role='status'>{t('loading')}</section>
  return <><UnsavedChangesDialog open={navigation.active} busy={busy !== null}
    onKeepEditing={navigation.reject} onDiscard={navigation.accept} /><section id='clinical-record' tabIndex={-1} aria-labelledby='clinical-record-title' className='scroll-mt-24 rounded-2xl border border-theme bg-surface p-5 sm:p-8 focus:outline-none'>
    <div className='mb-6 flex flex-wrap items-start justify-between gap-4'>
      <div><p className='text-xs font-semibold uppercase tracking-widest text-muted'>{t('eyebrow')}</p>
        <h2 id='clinical-record-title' className='mt-2 text-2xl font-semibold text-ink'>{!editing && state.published ? t('publishedTitle') : t('title')}</h2>
        <p className='mt-2 max-w-2xl text-sm leading-6 text-secondary'>{t('intro')}</p></div>
      <div className='flex flex-wrap items-center gap-3'><span className='rounded-full border border-theme px-3 py-2 text-sm text-secondary'>{unavailable ? t('unavailable') : state.draft ? t('draftRevision', { revision: state.draft.revision }) : state.published ? t('publishedRevision', { revision: state.published.revision }) : t('notRecorded')}</span>
        {state.published && publicationHref('doctor', consultationId, state.published.id) && <Link href={publicationHref('doctor', consultationId, state.published.id)!} prefetch={false} className={secondary}>{t('viewVersions')}</Link>}</div>
    </div>
    {error && <div role='alert' className='mb-5 rounded-xl border border-red-400 bg-surface-subtle p-4 text-ink'><p>{error}</p><SupportReference requestId={errorRequestId} />
      <button type='button' className={`${secondary} mt-3`} disabled={Boolean(busy) || autosave.state === 'saving'} onClick={() => {
        if (dirty) { setConfirmingReload(true); return }
        setAttempt(value => value + 1)
      }}>{t('reload')}</button></div>}
    {confirmingReload && <ConfirmDialog title={t('reloadTitle')} tone='danger' confirmLabel={t('reloadDiscard')} cancelLabel={t('reloadKeep')}
      onCancel={() => setConfirmingReload(false)} onConfirm={() => { setConfirmingReload(false); setAutosaveStopped(true); setAttempt(value => value + 1) }}>
      {t('reloadText')}
    </ConfirmDialog>}
    {notice && <p role='status' className='mb-5 rounded-xl border border-theme bg-surface-subtle p-4 text-ink'>{notice}</p>}
    {refreshError && <div role='alert' className='mb-5 rounded-xl border border-red-400 bg-surface-subtle p-4 text-ink'>
      <p>{t('statusRefreshFailed')}</p><SupportReference requestId={refreshError.requestId} />
      <button type='button' className={`${secondary} mt-3`} disabled={Boolean(busy)} onClick={() => void refreshStatus(refreshError.expectFinished)}>{t('refreshStatus')}</button>
    </div>}
    {editing ? <form onSubmit={event => { event.preventDefault(); void save() }} noValidate>
      <fieldset disabled={Boolean(busy) || unavailable} className='space-y-6'>
        <div><label htmlFor='record-language' className='font-semibold text-ink'>{t('language')} <span className='text-sm font-normal text-muted'>{t('requiredSuffix')}</span></label>
          <select id='record-language' value={form.language} className={control} onChange={event => { setForm({ ...form, language: event.target.value as 'en' | 'de' }); changed() }}><option value='en'>English</option><option value='de'>Deutsch</option></select></div>
        {clinicalFields.map(field => <div key={field.key}>
          <label htmlFor={`record-${field.key}`} className='font-semibold text-ink'>{t(`fields.${field.message}.label`)} <span className='text-sm font-normal text-muted'>{t('requiredToPublish')}</span></label>
          <p id={`record-${field.key}-hint`} className='mt-1 text-sm leading-6 text-muted'>{t(`fields.${field.message}.hint`)}</p>
          <textarea id={`record-${field.key}`} rows={field.key === 'summary' ? 4 : 3} maxLength={field.max} value={form[field.key]}
            aria-invalid={Boolean(errors[field.key])} aria-describedby={`record-${field.key}-hint${errors[field.key] ? ` record-${field.key}-error` : ''}`}
            className={control} onChange={event => { setForm({ ...form, [field.key]: event.target.value }); changed(); setErrors(previous => ({ ...previous, [field.key]: undefined })) }} />
          {errors[field.key] && <p id={`record-${field.key}-error`} className='mt-2 text-sm font-semibold text-ink'>{problemText(field, errors[field.key])}</p>}
        </div>)}
        {state.published && <div><label htmlFor='record-amendment' className='font-semibold text-ink'>{t('amendmentReason')}</label>
          <p className='mt-1 text-sm text-muted'>{t('n4500CharactersTheOriginal')}</p>
          <textarea id='record-amendment' className={control} rows={2} minLength={4} maxLength={500} value={amendment} aria-invalid={Boolean(amendmentError)} aria-describedby={amendmentError ? 'record-amendment-error' : undefined}
            onChange={event => { setAmendment(event.target.value); changed(); setAmendmentError('') }} />
          {amendmentError && <p id='record-amendment-error' className='mt-2 font-semibold text-ink'>{amendmentError}</p>}</div>}
        <div className='rounded-xl border border-theme bg-canvas p-4'>
          <label className='flex items-start gap-3 text-sm leading-6 text-ink'><input type='checkbox' className='mt-1 h-5 w-5 shrink-0' disabled={!canReview} checked={reviewed} onChange={event => setReviewedDraft(event.target.checked ? state.draft : null)} />
            <span>{t('approval')}</span></label>
          <p className='mt-3 text-sm text-muted'>{dirty ? t('unsaved') : t('publishRequires')}</p>
          <p className='mt-2 text-sm font-medium text-secondary' aria-live='polite'>{unavailable ? t('unavailable') : autosave.state === 'saving' ? t('autosaving')
            : !dirty && autosave.state === 'saved' && autosave.at ? t('draftSavedAt', { time: new Date(autosave.at).toLocaleTimeString(timeLocale, { hour: '2-digit', minute: '2-digit' }) })
            : autosave.state === 'failed' ? t('autosaveStopped') : autosaveStopped ? '' : t('autosaveOn')}</p>
        </div>
        <div className='flex flex-wrap gap-3'><button type='submit' disabled={autosave.state === 'saving'} className={secondary}>{busy === 'save' ? t('savingDraft') : t('saveDraft')}</button>
          <button type='button' onClick={() => void publish()} className='rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700'>{busy === 'publish' ? t('publishing') : t('approvePublish')}</button></div>
      </fieldset>
    </form> : state.published && <>
      <p className='text-sm text-muted'>{t('approvedOn', { date: new Date(state.published.published_at!).toLocaleString(timeLocale, { dateStyle: 'medium', timeStyle: 'short' }) })} · {state.published.language === 'de' ? 'Deutsch' : 'English'}</p>
      <dl className='mt-6 space-y-6'>{clinicalFields.map(field => <div key={field.key}><dt className='font-semibold text-ink'>{t(`fields.${field.message}.label`)}</dt><dd className='mt-2 whitespace-pre-wrap break-words leading-7 text-secondary'>{state.published![field.key]}</dd></div>)}
        {state.published.amendment_reason && <div><dt className='font-semibold text-ink'>{t('publishedAmendmentReason')}</dt>
          <dd className='mt-2 whitespace-pre-wrap break-words leading-7 text-secondary'>{state.published.amendment_reason}</dd></div>}
      </dl>
      <div className='mt-6 flex flex-wrap gap-3'><button type='button' className={secondary} disabled={Boolean(busy) || unavailable || Boolean(refreshError)} onClick={() => { setEditing(true); setAmendment(''); setReviewedDraft(null); setNotice('') }}>{t('createAmendment')}</button>
        {!refreshError && busy !== 'refresh' && !unavailable && !['ENDED', 'COMPLETED'].includes(consultationStatus) && <button type='button' className={secondary} disabled={Boolean(busy)} onClick={() => void reconcile()}>{busy === 'reconcile' ? t('confirming') : t('confirmCompletion')}</button>}</div>
    </>}
  </section></>
}
