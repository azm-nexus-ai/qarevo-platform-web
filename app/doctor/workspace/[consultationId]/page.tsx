'use client'

import SupportReference from '@/components/ui/SupportReference'
import '@/components/doctor/doctor-clinical.css'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter, useParams } from 'next/navigation'
import ClinicalRecordEditor from '@/components/doctor/ClinicalRecordEditor'
import WorkCertificates from '@/components/doctor/WorkCertificates'
import CallAttendance from '@/components/doctor/CallAttendance'
import CaseStatusLine, { type RecordStage } from '@/components/doctor/CaseStatusLine'
import ConsultationNavigator from '@/components/doctor/ConsultationNavigator'
import ClinicalStatusBadge from '@/components/ui/ClinicalStatusBadge'
import { consultationModalityKey } from '@/lib/appointment-status'
import { billingStage, FEES_ANCHOR, getAppointmentFees, parseFeeState, type BillingStage } from '@/lib/fee-codes'
import {
  ApiError,
  clearPortalSession,
  getApiErrorDetail,
  getApiErrorRequestId,
  getDoctorConsultation,
  isAuthError,
  readSessionMarker,
  type DoctorConsultationDetailResponse,
} from '@/lib/api'

export default function ConsultationDetailPage() {
  const t = useTranslations('doctorConsultation'), tModality = useTranslations('consultationModality'), dateLocale = useLocale().startsWith('de') ? 'de-DE' : 'en-GB'
  const router = useRouter()
  const params = useParams()
  const consultationId = params.consultationId as string

  const [consultationData, setConsultationData] = useState<DoctorConsultationDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [errorReference, setErrorReference] = useState<string | null>(null)
  const [unverifiedStatusId, setUnverifiedStatusId] = useState<string | null>(null)
  const statusUnverified = unverifiedStatusId === consultationId
  const [recordStage, setRecordStage] = useState<RecordStage>('loading')
  const [billing, setBilling] = useState<{ appointmentId: string; stage: BillingStage } | null>(null)
  const appointmentId = consultationData?.consultation?.appointment_id ?? null

  // A consultation may be hidden behind a 404 after reassignment. Remove the
  // whole case, including any unsaved editor text, queue links and side panels.
  const closeIfInaccessible = useCallback((err: unknown) => {
    if (!(err instanceof ApiError) || ![401, 403, 404, 410].includes(err.status)) return false
    setConsultationData(null)
    setBilling(null)
    setRecordStage('unavailable')
    setError(t('caseUnavailable'))
    setErrorReference(getApiErrorRequestId(err))
    if (isAuthError(err)) {
      clearPortalSession('doctor')
      router.replace('/auth/doctor/login')
    }
    return true
  }, [router, t])

  useEffect(() => {
    if (!readSessionMarker()) {
      clearPortalSession()
      router.replace('/auth/doctor/login')
      return
    }

    let cancelled = false

    async function fetchConsultation() {
      try {
        const data = await getDoctorConsultation(consultationId)
        if (data?.consultation?.consultation_id !== consultationId) throw new Error('Unexpected consultation')
        if (!cancelled) { setConsultationData(data); setUnverifiedStatusId(null); setError(null); setErrorReference(null) }
      } catch (err) {
        if (cancelled || closeIfInaccessible(err)) return
        setError(getApiErrorDetail(err) || t('loadFailed'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchConsultation()

    return () => {
      cancelled = true
    }
  }, [consultationId, router, t, closeIfInaccessible])

  // Billing step of the case status line (D9): the appointment's GOÄ fee codes, where the API offers them.
  useEffect(() => {
    if (!appointmentId) return
    const controller = new AbortController()
    getAppointmentFees(appointmentId, controller.signal)
      .then(value => setBilling({ appointmentId, stage: billingStage(parseFeeState(value)) }))
      .catch(err => {
        if (controller.signal.aborted) return
        // 404: an API without fee codes, or a clinician not on this appointment.
        setBilling({ appointmentId, stage: { kind: err instanceof ApiError && err.status === 404 ? 'off' : 'failed' } })
      })
    return () => controller.abort()
  }, [appointmentId])
  const billingNow: BillingStage = !appointmentId ? { kind: 'off' }
    : billing?.appointmentId === appointmentId ? billing.stage : { kind: 'loading' }
  const feesHref = appointmentId ? `/doctor/appointments/${encodeURIComponent(appointmentId)}#${FEES_ANCHOR}` : null

  const formatDate = (dateString: string | null) => {
    if (!dateString) return t('notSet')
    return new Date(dateString).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' })
  }
  const modalityLabel = (value: string | null | undefined) => {
    const key = consultationModalityKey(value)
    return key ? tModality(key) : value?.replaceAll('_', ' ') || t('notSpecified')
  }

  const handleJoinVideo = useCallback(() => {
    router.push(`/doctor/video-consultation?consultationId=${encodeURIComponent(consultationId)}`)
  }, [router, consultationId])

  const handleBack = () => {
    router.push('/doctor/workspace')
  }

  const consultation = !loading && !error && consultationData?.consultation?.consultation_id === consultationId ? consultationData.consultation : null
  const canJoinVideo = Boolean(consultation && !statusUnverified && consultationData?.can_join_video)

  // One tree for loading and ready, so the patient navigator stays mounted while the next patient
  // loads: a shortcut pressed then (D for documentation) is not lost.
  return (
    <div className="space-y-6">
      {/* Header */}
      {consultation ? (
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div className="flex items-center space-x-4">
          <button type="button" onClick={handleBack} className="clinical-action">
            {t('back')}
          </button>
          <div>
            <h1 className="text-2xl font-bold text-ink">{t('title')}</h1>
            <p className="text-muted mt-1 break-all">ID: {consultation.consultation_id}</p>
          </div>
        </div>
        <div className="flex items-center space-x-3">
          {canJoinVideo && (
            <button
              onClick={handleJoinVideo}
              className="clinical-action clinical-action--primary"
            >
              {t('joinVideo')}
            </button>
          )}
          {consultation.episode_id && <button type="button" className="clinical-action clinical-action--ai" onClick={()=>router.push(`/doctor/episodes/${consultation.episode_id}`)}>{t('viewIntake')}</button>}
        </div>
      </div>
      ) : null}

      {error ? null : <ConsultationNavigator consultationId={consultationId} onJoinVideo={canJoinVideo ? handleJoinVideo : null} documentationId="clinical-record" />}

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="text-muted">{t('loading')}</div>
        </div>
      ) : error ? (
        <div role="alert" className="rounded-2xl border border-theme bg-surface-subtle p-5 text-ink">
          <p>{error}</p>
          <SupportReference requestId={errorReference} />
          <button type="button" onClick={handleBack} className="clinical-action mt-4">
            {t('backToWorkspace')}
          </button>
        </div>
      ) : consultation ? <>
      <CaseStatusLine consultationStatus={statusUnverified ? null : consultation.status} record={recordStage} billing={billingNow} feesHref={feesHref} />

      {/* Patient Information */}
      <div className="bg-surface rounded-lg shadow-sm border border-theme">
        <div className="p-6 border-b border-theme">
          <h3 className="text-lg font-semibold text-ink">{t('patient')}</h3>
        </div>
        <div className="p-6">
          <div className="flex items-start space-x-4">
            <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center">
              <span className="text-blue-600 font-bold text-xl">
                {consultation.patient_name.split(' ').map(n => n[0]).join('').toUpperCase()}
              </span>
            </div>
            <div className="flex-1">
              <h4 className="text-xl font-semibold text-ink">{consultation.patient_name}</h4>
              <div className="mt-2 space-y-1">
                {consultation.patient_email && (
                  <p className="text-sm text-secondary">
                    <span className="font-medium">{t('email')}</span> {consultation.patient_email}
                  </p>
                )}
                {consultation.patient_phone && (
                  <p className="text-sm text-secondary">
                    <span className="font-medium">{t('phone')}</span> {consultation.patient_phone}
                  </p>
                )}
                <p className="text-sm text-secondary">
                  <span className="font-medium">{t('patientId')}</span> {consultation.patient_id}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Consultation Details */}
      <div className="bg-surface rounded-lg shadow-sm border border-theme">
        <div className="p-6 border-b border-theme">
          <h3 className="text-lg font-semibold text-ink">{t('title')}</h3>
        </div>
        <div className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <p className="text-sm font-medium text-secondary">{t('status')}</p>
              <p className="mt-1">{statusUnverified ? t('caseStatus.unconfirmed') : <ClinicalStatusBadge status={consultation.status} domain='consultation' />}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-secondary">{t('modality')}</p>
              <p className="mt-1 text-ink">{modalityLabel(consultation.consultation_modality)}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-secondary">{t('scheduled')}</p>
              <p className="mt-1 text-ink">{formatDate(consultation.scheduled_time)}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-secondary">{t('started')}</p>
              <p className="mt-1 text-ink">{formatDate(consultation.started_at)}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-secondary">{t('ended')}</p>
              <p className="mt-1 text-ink">{formatDate(consultation.ended_at)}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-secondary">{t('appointmentId')}</p>
              <p className="mt-1 text-ink">{consultation.appointment_id || t('none')}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-secondary">{t('videoSessionId')}</p>
              <p className="mt-1 text-ink">{consultation.video_session_id || t('none')}</p>
            </div>
          </div>
        </div>
      </div>

      {/* In-person and phone consultations have no video attendance. */}
      {!['inPerson', 'phone'].includes(consultationModalityKey(consultation.consultation_modality) ?? '') && <CallAttendance consultationId={consultationId} />}

      <ClinicalRecordEditor key={consultationId} consultationId={consultationId} consultationStatus={consultation.status}
        episodeId={consultation.episode_id} onStage={setRecordStage} closeIfInaccessible={closeIfInaccessible}
        onRefreshStatus={async expectFinished => {
          setUnverifiedStatusId(consultationId)
          const next = await getDoctorConsultation(consultationId)
          if (next?.consultation?.consultation_id !== consultationId || next.consultation.patient_id !== consultation.patient_id ||
              (consultation.episode_id && next.consultation.episode_id !== consultation.episode_id) ||
              typeof next.consultation.patient_name !== 'string' || !next.consultation.status?.trim() ||
              (expectFinished && !['ENDED', 'COMPLETED'].includes(next.consultation.status))) throw new Error('Unexpected consultation')
          setConsultationData(current => current?.consultation.consultation_id === consultationId ? next : current)
          setUnverifiedStatusId(current => current === consultationId ? null : current)
        }} />
      <div className="mt-6"><WorkCertificates consultationId={consultationId} started={['STARTED', 'COMPLETED', 'ENDED'].includes(String(consultation.status).toUpperCase())} /></div>
      </> : null}
    </div>
  )
}
