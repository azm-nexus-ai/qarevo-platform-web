'use client'

import { useLocale, useNow, useTranslations } from 'next-intl'
import '@/components/doctor/doctor-clinical.css'
import AppointmentSharedDocuments from '@/components/doctor/AppointmentSharedDocuments'
import AppointmentFees from '@/components/doctor/AppointmentFees'
import ClinicalStatusBadge from '@/components/ui/ClinicalStatusBadge'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { PortalBadge } from '@/components/patient/PatientPortalPrimitives'

import { useEffect, useId, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import {
  clearPortalSession,
  getApiErrorDetail,
  getDoctorAppointment,
  isAuthError,
  readSessionMarker,
  updateDoctorAppointmentStatus,
  type DoctorAppointmentDetail,
} from '@/lib/api'
import { appointmentStatusKey, consultationModalityKey } from '@/lib/appointment-status'

/** Statuses a clinician can still cancel or record as a no-show; the API applies the same rule. */
const CHANGEABLE = new Set(['BOOKED', 'SCHEDULED', 'CONFIRMED'])
const REASON_LIMIT = 500

type Action = 'cancel' | 'noShow'

export default function AppointmentDetailPage() {
  const t = useTranslations('doctorAppointment')
  const tStatus = useTranslations('appointmentStatus')
  const tModality = useTranslations('consultationModality')
  const locale = useLocale(), dateLocale = locale.startsWith('de') ? 'de-DE' : 'en-GB'
  const now = useNow({ updateInterval: 30_000 })
  const router = useRouter()
  const params = useParams()
  const appointmentId = params.appointmentId as string
  const reasonId = useId()

  const [appointmentData, setAppointmentData] = useState<DoctorAppointmentDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [action, setAction] = useState<Action | null>(null)
  const [reason, setReason] = useState('')
  const [reasonMissing, setReasonMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!readSessionMarker()) {
      clearPortalSession()
      router.replace('/auth/doctor/login')
      return
    }

    let cancelled = false

    async function fetchAppointment() {
      try {
        const data = await getDoctorAppointment(appointmentId)
        if (!cancelled) { setAppointmentData(data); setLoadError(null) }
      } catch (err) {
        if (isAuthError(err)) {
          clearPortalSession()
          router.replace('/auth/doctor/login')
          return
        }
        if (!cancelled) setLoadError(getApiErrorDetail(err) || t('extra.loadFailed'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchAppointment()

    return () => {
      cancelled = true
    }
  }, [appointmentId, reload, router, t])

  const formatDate = (dateString: string) => new Date(dateString).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' })
  const statusLabel = (status: string | null | undefined) => {
    const key = appointmentStatusKey(status)
    return key ? tStatus(key) : status?.replaceAll('_', ' ') || tStatus('unavailable')
  }
  const modalityLabel = (modality: string | null | undefined) => {
    const key = consultationModalityKey(modality)
    return key ? tModality(key) : modality?.replaceAll('_', ' ') || t('extra.notSpecified')
  }

  const openAction = (next: Action) => {
    setAction(next); setReason(''); setReasonMissing(false); setActionError(''); setNotice('')
  }
  const closeAction = () => { if (!busy) setAction(null) }

  const confirmAction = async () => {
    if (!action || busy) return
    const text = reason.split(/\s+/).filter(Boolean).join(' ')
    if (action === 'cancel' && !text) {
      setReasonMissing(true)
      document.getElementById(reasonId)?.focus()
      return
    }
    setBusy(true); setActionError('')
    try {
      const data = action === 'cancel'
        ? await updateDoctorAppointmentStatus(appointmentId, 'CANCELLED', text)
        : await updateDoctorAppointmentStatus(appointmentId, 'NO_SHOW')
      setAppointmentData(data)
      setNotice(action === 'cancel' ? t('actions.cancelled') : t('actions.noShowRecorded'))
      setAction(null)
    } catch (err) {
      if (isAuthError(err)) {
        clearPortalSession()
        router.replace('/auth/doctor/login')
        return
      }
      setActionError(getApiErrorDetail(err) || t('extra.statusFailed'))
    } finally {
      setBusy(false)
    }
  }

  const handleBack = () => {
    router.push('/doctor/appointments')
  }

  const handleGoToConsultation = () => {
    if (appointmentData?.consultation_id) {
      router.push(`/doctor/workspace/${appointmentData.consultation_id}`)
    }
  }

  const handleGoToEpisode = () => {
    if (appointmentData?.episode_id) {
      router.push(`/doctor/episodes/${appointmentData.episode_id}`)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64" role="status">
        <div className="text-muted">{t('loadingAppointmentDetails')}</div>
      </div>
    )
  }

  if (loadError || !appointmentData) {
    return (
      <section role="alert" aria-labelledby="appointment-load-error" className="rounded-2xl border border-theme bg-surface p-6">
        <h1 id="appointment-load-error" className="m-0 text-xl font-semibold text-ink">{t('loadErrorTitle')}</h1>
        <p className="mt-2 text-[var(--danger)] [overflow-wrap:anywhere]">{loadError || t('extra.loadFailed')}</p>
        <div className="clinical-actions mt-4">
          <button type="button" className="clinical-action clinical-action--primary" onClick={() => { setLoading(true); setLoadError(null); setReload(value => value + 1) }}>
            {t('retry')}
          </button>
          <button type="button" className="clinical-action" onClick={handleBack}>{t('backToAppointments')}</button>
        </div>
      </section>
    )
  }

  const status = (appointmentData.status || '').trim().toUpperCase()
  const changeable = CHANGEABLE.has(status)
  const started = new Date(appointmentData.start_at).getTime() <= now.getTime()
  const initials = appointmentData.patient_name.split(/\s+/).filter(Boolean).map(part => part[0]).join('').slice(0, 3).toUpperCase()

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-4 flex-1 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            className="p-2 hover:bg-surface-subtle rounded-lg transition-colors flex-shrink-0"
          >
            {t('back')}
          </button>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-ink [overflow-wrap:anywhere]">{t('appointmentDetails')}</h1>
            <p className="text-muted mt-1 text-sm [overflow-wrap:anywhere]">{t('reference', { id: appointmentData.appointment_id })}</p>
          </div>
        </div>
        <div className="clinical-actions">
          {appointmentData.consultation_id && (
            <button
              type="button"
              onClick={handleGoToConsultation}
              className="clinical-action clinical-action--primary"
            >
              {t('goToConsultation')}
            </button>
          )}
          {appointmentData.episode_id && (
            <button
              type="button"
              onClick={handleGoToEpisode}
              className="clinical-action clinical-action--ai"
            >
              {appointmentData.ai_draft_ready ? t('extra.viewDraft') : t('extra.viewIntake')}
            </button>
          )}
        </div>
      </div>

      {appointmentData.ai_available === false && <p className="clinical-info" role="status">{t('extra.draftUnavailable')}</p>}
      {appointmentData.clinical_context_available === false && <p className="clinical-info" role="status">{t('extra.contextUnchecked')}</p>}
      {/* Patient Information */}
      <section aria-labelledby="appointment-patient" className="bg-surface rounded-lg shadow-sm border border-theme">
        <div className="p-6 border-b border-theme">
          <h2 id="appointment-patient" className="text-lg font-semibold text-ink">{t('patientInformation')}</h2>
        </div>
        <div className="p-6">
          <div className="flex items-start gap-4 flex-col sm:flex-row">
            <div aria-hidden className="w-16 h-16 flex-shrink-0 rounded-full flex items-center justify-center bg-[var(--primary-soft)] text-[var(--link)]">
              <span className="font-bold text-xl">{initials}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xl font-semibold text-ink [overflow-wrap:anywhere]">{appointmentData.patient_name}</p>
              <div className="mt-2 space-y-1">
                {appointmentData.patient_email && (
                  <p className="text-sm text-secondary [overflow-wrap:anywhere]">
                    <span className="font-medium">{t('email')}</span> {appointmentData.patient_email}
                  </p>
                )}
                {appointmentData.patient_phone && (
                  <p className="text-sm text-secondary">
                    <span className="font-medium">{t('phone')}</span> {appointmentData.patient_phone}
                  </p>
                )}
                <p className="text-sm text-secondary [overflow-wrap:anywhere]">
                  <span className="font-medium">{t('patientId')}</span> {appointmentData.patient_id}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Appointment Details */}
      <section aria-labelledby="appointment-facts" className="bg-surface rounded-lg shadow-sm border border-theme">
        <div className="p-6 border-b border-theme">
          <h2 id="appointment-facts" className="text-lg font-semibold text-ink">{t('appointmentDetails')}</h2>
        </div>
        <div className="p-6">
          <dl className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <dt className="text-sm font-medium text-secondary">{t('status')}</dt>
              <dd className="mt-1"><ClinicalStatusBadge status={appointmentData.status} domain="appointment" label={statusLabel(appointmentData.status)} /></dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-secondary">{t('consultationModality')}</dt>
              <dd className="mt-1 text-ink">{modalityLabel(appointmentData.consultation_modality)}</dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-secondary">{t('startTime')}</dt>
              <dd className="mt-1 text-ink">{formatDate(appointmentData.start_at)}</dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-secondary">{t('endTime')}</dt>
              <dd className="mt-1 text-ink">{formatDate(appointmentData.end_at)}</dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-secondary">{t('consultationId')}</dt>
              <dd className="mt-1 text-ink [overflow-wrap:anywhere]">{appointmentData.consultation_id || t('extra.none')}</dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-secondary">{t('consultationStatus')}</dt>
              <dd className="mt-1">{appointmentData.consultation_status ? <ClinicalStatusBadge status={appointmentData.consultation_status} domain="consultation" /> : <span className="text-ink">{t('extra.none')}</span>}</dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-secondary">{t('createdAt')}</dt>
              <dd className="mt-1 text-ink">{formatDate(appointmentData.created_at)}</dd>
            </div>
            {appointmentData.cancelled_at && (
              <div>
                <dt className="text-sm font-medium text-secondary">{t('cancelledAt')}</dt>
                <dd className="mt-1 text-ink">{formatDate(appointmentData.cancelled_at)}</dd>
              </div>
            )}
          </dl>
          {status === 'CANCELLED' && appointmentData.cancellation_reason && (
            <div className="mt-6 pt-6 border-t border-theme">
              <p className="text-sm font-medium text-secondary">{t('cancellationReason')}</p>
              <p className="mt-1 text-ink [overflow-wrap:anywhere]">{appointmentData.cancellation_reason}</p>
            </div>
          )}
        </div>
      </section>

      {/* Patient Intake Information */}
      {appointmentData.episode_id && (
        <section aria-labelledby="appointment-intake" className="bg-surface rounded-lg shadow-sm border border-theme">
          <div className="p-6 border-b border-theme">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 id="appointment-intake" className="text-lg font-semibold text-ink">{t('patientIntakeInformation')}</h2>
              {appointmentData.ai_draft_ready && <PortalBadge tone="success">{t('aiDraftReady')}</PortalBadge>}
            </div>
          </div>
          <div className="p-6">
            {appointmentData.chief_complaint ? (
              <div className="space-y-4">
                <div>
                  <p className="text-sm font-medium text-secondary">{t('chiefComplaint')}</p>
                  <p className="mt-1 text-ink [overflow-wrap:anywhere]">{appointmentData.chief_complaint}</p>
                </div>
                {appointmentData.intake_submitted_at && (
                  <div>
                    <p className="text-sm font-medium text-secondary">{t('intakeSubmitted')}</p>
                    <p className="mt-1 text-ink">{formatDate(appointmentData.intake_submitted_at)}</p>
                  </div>
                )}
                <div className="pt-4 border-t border-theme">
                  <button
                    type="button"
                    onClick={handleGoToEpisode}
                    className="clinical-action clinical-action--ai"
                  >
                    {t('viewFullIntakeAiDraft')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-muted text-sm">
                {t('extra.noIntakeInformationAvailableClick')}
              </div>
            )}
          </div>
        </section>
      )}

      <AppointmentSharedDocuments appointmentId={appointmentId} />
      <AppointmentFees appointmentId={appointmentId} />

      {/* Cancel or record a no-show; completion happens in the consultation workspace. */}
      <section aria-labelledby="appointment-actions" className="bg-surface rounded-lg shadow-sm border border-theme">
        <div className="p-6 border-b border-theme">
          <h2 id="appointment-actions" tabIndex={-1} className="text-lg font-semibold text-ink outline-none">{t('actions.title')}</h2>
        </div>
        <div className="p-6 space-y-4">
          {changeable ? (
            <>
              <div className="clinical-actions">
                {started && (
                  <button type="button" className="clinical-action" onClick={() => openAction('noShow')}>
                    {t('actions.recordNoShow')}
                  </button>
                )}
                <button type="button" className="clinical-action clinical-action--danger" onClick={() => openAction('cancel')}>
                  {t('actions.cancel')}
                </button>
              </div>
              {!started && <p className="text-sm text-secondary">{t('actions.noShowFrom', { time: formatDate(appointmentData.start_at) })}</p>}
              <p className="text-sm text-secondary">{t('actions.complete')}</p>
            </>
          ) : (
            <p className="text-sm text-secondary">{t('actions.closed', { status: statusLabel(appointmentData.status) })}</p>
          )}
          <p role="status" className={notice ? 'clinical-info m-0' : 'sr-only'}>{notice}</p>
        </div>
      </section>

      {action === 'cancel' && (
        <ConfirmDialog
          title={t('actions.cancelTitle')}
          tone="danger"
          busy={busy}
          error={actionError}
          confirmLabel={t('actions.cancelConfirm')}
          busyLabel={t('actions.cancelling')}
          cancelLabel={t('actions.keep')}
          fallbackId="appointment-actions"
          onConfirm={confirmAction}
          onCancel={closeAction}
          fields={<>
            <label htmlFor={reasonId} className="block font-medium text-ink">{t('actions.reasonLabel')}</label>
            <textarea
              id={reasonId}
              value={reason}
              maxLength={REASON_LIMIT}
              required
              aria-invalid={reasonMissing || undefined}
              aria-describedby={`${reasonId}-hint${reasonMissing ? ` ${reasonId}-error` : ''}`}
              onChange={event => { setReason(event.target.value); if (reasonMissing && event.target.value.trim()) setReasonMissing(false) }}
              className="mt-2 min-h-24 w-full rounded-xl border border-theme bg-surface-subtle p-3 text-ink"
            />
            <p id={`${reasonId}-hint`} className="m-0 mt-1 text-sm text-muted">{t('actions.reasonHint')}</p>
            {reasonMissing && <p id={`${reasonId}-error`} className="m-0 mt-1 text-sm text-[var(--danger)]">{t('actions.reasonRequired')}</p>}
          </>}
        >
          {t('actions.cancelText', { patient: appointmentData.patient_name, time: formatDate(appointmentData.start_at) })}
        </ConfirmDialog>
      )}

      {action === 'noShow' && (
        <ConfirmDialog
          title={t('actions.noShowTitle', { patient: appointmentData.patient_name })}
          busy={busy}
          error={actionError}
          confirmLabel={t('actions.noShowConfirm')}
          busyLabel={t('actions.recording')}
          cancelLabel={t('actions.goBack')}
          fallbackId="appointment-actions"
          onConfirm={confirmAction}
          onCancel={closeAction}
        >
          {t('actions.noShowText', { time: formatDate(appointmentData.start_at) })}
        </ConfirmDialog>
      )}
    </div>
  )
}
