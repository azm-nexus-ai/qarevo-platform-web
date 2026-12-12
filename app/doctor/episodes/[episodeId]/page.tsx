'use client'

import { ApiError, getApiErrorDetail } from '@/lib/api'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import ClinicalStatusBadge from '@/components/ui/ClinicalStatusBadge'
import TriagePanel from '@/components/doctor/TriagePanel'
import { triageClosed } from '@/lib/triage'
import { PortalBadge } from '@/components/patient/PatientPortalPrimitives'
import { actorRoleKey, aiJobStatusKey, fieldVerificationKey, readableCode } from '@/lib/workflow-labels'
import type { ReactNode } from 'react'
import { useParams, useRouter } from 'next/navigation'
import {
  clearPortalSession,
  getDoctorEpisodeClinicalContext,
  performAIDraftAction,
  getEpisodeTimeline,
  isAuthError,
  readSessionMarker,
  type DoctorEpisodeClinicalContextResponse,
  type AIDraftActionRequest,
  type EpisodeTimelineResponse,
} from '@/lib/api'

function formatDate(value: string | null | undefined, empty: string, locale: string) {
  if (!value) return empty
  return new Date(value).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function displayValue(value: unknown, empty: string): string {
  if (value === null || value === undefined || value === '') return empty
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return JSON.stringify(value)
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="bg-surface rounded-lg shadow-sm border border-theme">
      <div className="p-6 border-b border-theme">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
      </div>
      <div className="p-6">{children}</div>
    </section>
  )
}

export default function DoctorEpisodeDetailPage() {
  const t = useTranslations('doctorEpisode'), dateLocale = useLocale().startsWith('de') ? 'de-DE' : 'en-GB'
  const tWorkflow = useTranslations('workflowLabels')
  const aiJobLabel = (status: unknown) => { const key = aiJobStatusKey(status); return key ? tWorkflow(key) : typeof status === 'string' && status ? readableCode(status) : t('noAiDraft') }
  const aiJobTone = (status: unknown) => aiJobStatusKey(status) === 'aiJob.failed' ? 'danger' as const : aiJobStatusKey(status) === 'aiJob.completed' ? 'success' as const : 'info' as const
  const verificationLabel = (status: unknown) => { const key = fieldVerificationKey(status || 'unverified'); return key ? tWorkflow(key) : readableCode(status) }
  const router = useRouter()
  const params = useParams()
  const episodeId = params.episodeId as string
  const [context, setContext] = useState<DoctorEpisodeClinicalContextResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [showRejectDialog, setShowRejectDialog] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [timeline, setTimeline] = useState<EpisodeTimelineResponse | null>(null)
  const [timelineLoading, setTimelineLoading] = useState(true)

  const handleAcceptDraft = async (draftId: string) => {
    setActionLoading(draftId)
    setActionError(null)
    try {
      const actionData: AIDraftActionRequest = {
        action: 'accept',
        draft_id: draftId,
      }
      await performAIDraftAction(episodeId, actionData)
      const [data, timelineData] = await Promise.all([
        getDoctorEpisodeClinicalContext(episodeId),
        getEpisodeTimeline(episodeId),
      ])
      setContext(data)
      setTimeline(timelineData)
    } catch (err) {
      setActionError((err instanceof ApiError ? getApiErrorDetail(err) : null) || t('acceptFailed'))
    } finally {
      setActionLoading(null)
    }
  }

  const handleRejectDraft = async (draftId: string) => {
    if (!rejectReason.trim()) {
      setActionError(t('reasonRequired'))
      return
    }
    setActionLoading(draftId)
    setActionError(null)
    try {
      const actionData: AIDraftActionRequest = {
        action: 'reject',
        draft_id: draftId,
        reason: rejectReason,
      }
      await performAIDraftAction(episodeId, actionData)
      setShowRejectDialog(null)
      setRejectReason('')
      const [data, timelineData] = await Promise.all([
        getDoctorEpisodeClinicalContext(episodeId),
        getEpisodeTimeline(episodeId),
      ])
      setContext(data)
      setTimeline(timelineData)
    } catch (err) {
      setActionError((err instanceof ApiError ? getApiErrorDetail(err) : null) || t('rejectFailed'))
    } finally {
      setActionLoading(null)
    }
  }

  useEffect(() => {
    if (!readSessionMarker()) {
      clearPortalSession()
      router.replace('/auth/doctor/login')
      return
    }

    let cancelled = false

    async function fetchData() {
      try {
        const [contextData, timelineData] = await Promise.all([
          getDoctorEpisodeClinicalContext(episodeId),
          getEpisodeTimeline(episodeId),
        ])
        if (!cancelled) {
          setContext(contextData)
          setTimeline(timelineData)
          setError(null)
        }
      } catch (err) {
        if (isAuthError(err)) {
          clearPortalSession()
          router.replace('/auth/doctor/login')
          return
        }
        setError((err instanceof ApiError ? getApiErrorDetail(err) : null) || t('loadFailed'))
      } finally {
        if (!cancelled) {
          setLoading(false)
          setTimelineLoading(false)
        }
      }
    }

    fetchData()

    return () => {
      cancelled = true
    }
  }, [episodeId, router, t])

  if (loading) {
    return <div className="flex items-center justify-center h-64 text-muted">{t('loading')}</div>
  }

  if (error) {
    return (
      <div role="alert" className="rounded-lg border p-4" style={{ background: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}>
        <p>{error}</p>
        <button
          type="button"
          onClick={() => router.push('/doctor/workspace')}
          className="q-button mt-4 min-h-11"
        >
          {t('backToWorkspace')}
        </button>
      </div>
    )
  }

  if (!context) return null

  const { episode, intake, field_values, ai_drafts, ai_available } = context
  const intakeResponses =
    intake && typeof intake.responses === 'object' && intake.responses !== null
      ? (intake.responses as Record<string, unknown>)
      : {}

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => router.push('/doctor/workspace')}
            className="mb-4 text-sm font-semibold text-[var(--link)] hover:underline"
          >
            <span aria-hidden='true'>← </span>{t('backToWorkspace')}
          </button>
          <h1 className="text-2xl font-bold text-ink">{t('title')}</h1>
          <p className="text-muted mt-1">{t('episodeId', { id: episode.episode_id })}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <ClinicalStatusBadge status={episode.status} domain="episode" />
          <PortalBadge tone={episode.ai_draft_ready ? 'success' : episode.latest_ai_job_status ? aiJobTone(episode.latest_ai_job_status) : 'neutral'}>
            {episode.ai_draft_ready ? t('aiDraftReady') : aiJobLabel(episode.latest_ai_job_status)}
          </PortalBadge>
        </div>
      </div>

      <Section title={t('sectionPatient')}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <p className="text-sm font-medium text-muted">{t('name')}</p>
            <p className="mt-1 font-semibold text-ink">{episode.patient.name}</p>
          </div>
          <div>
            <p className="text-sm font-medium text-muted">{t('email')}</p>
            <p className="mt-1 text-ink">{episode.patient.email || t('notAvailable')}</p>
          </div>
          <div>
            <p className="text-sm font-medium text-muted">{t('phone')}</p>
            <p className="mt-1 text-ink">{episode.patient.phone || t('notAvailable')}</p>
          </div>
          <div>
            <p className="text-sm font-medium text-muted">{t('consultation')}</p>
            <p className="mt-1 text-ink">{episode.consultation_id || t('notLinked')}</p>
          </div>
        </div>
      </Section>

      <Section title={t('sectionWorkflow')}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <p className="text-sm font-medium text-muted">{t('created')}</p>
            <p className="mt-1 text-ink">{formatDate(episode.created_at, t('notSet'), dateLocale)}</p>
          </div>
          <div>
            <p className="text-sm font-medium text-muted">{t('intakeSubmitted')}</p>
            <p className="mt-1 text-ink">{formatDate(episode.intake_submitted_at, t('notSet'), dateLocale)}</p>
          </div>
          <div>
            <p className="text-sm font-medium text-muted">{t('fieldVerification')}</p>
            <p className="mt-1 text-ink">
              {t('verifiedOfTotal', { verified: episode.verification_verified_count, total: episode.verification_total_count })}
            </p>
          </div>
        </div>
      </Section>

      <TriagePanel episodeId={episode.episode_id} closed={triageClosed(episode.status)} headingLevel="h2" />

      <Section title={t('sectionIntake')}>
        {Object.keys(intakeResponses).length === 0 ? (
          <p className="text-muted">{t('noIntake')}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Object.entries(intakeResponses).map(([key, value]) => (
              <div key={key} className="rounded-lg border border-theme p-4 bg-canvas">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">{key.replaceAll('_', ' ')}</p>
                <p className="mt-2 text-sm text-ink">{displayValue(value, t('notProvided'))}</p>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title={t('sectionDrafts')}>
        {!ai_available && <p className="mb-4 text-sm text-amber-700">{t('aiUnavailable')}</p>}
        {actionError && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg">
            <p className="text-sm text-red-800">{actionError}</p>
          </div>
        )}
        {ai_drafts.length === 0 ? (
          <p className="text-muted">{t('noDraftJob')}</p>
        ) : (
          <div className="space-y-4">
            {ai_drafts.map((job) => {
              const draft = job.draft as Record<string, unknown> | null | undefined
              const jobId = String(job.job_id)
              const draftId = String(job.draft_id || jobId)
              const isReady = draft && job.status === 'completed'
              return (
                <div key={jobId} className="rounded-lg border border-theme p-4 bg-canvas">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-semibold text-ink [overflow-wrap:anywhere]">{tWorkflow('job', { id: jobId })}</p>
                    <PortalBadge tone={aiJobTone(job.status)}>{aiJobLabel(job.status)}</PortalBadge>
                  </div>
                  {draft ? (
                    <div className="mt-3 text-sm text-secondary">
                      <p className="font-medium text-ink">{t('reviewRequired')}</p>
                      <p className="mt-1">{displayValue(draft.summary_text, t('notProvided'))}</p>
                      {isReady && (
                        <div className="mt-4 flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleAcceptDraft(draftId)}
                            disabled={actionLoading === draftId}
                            className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium"
                          >
                            {actionLoading === draftId ? t('processing') : t('accept')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowRejectDialog(draftId)}
                            disabled={actionLoading === draftId}
                            className="q-button q-button-danger min-h-11 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {t('rejectDraft')}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-muted">{t('notReady')}</p>
                  )}
                  {showRejectDialog === draftId && (
                    <div className="mt-4 p-4 bg-surface border border-theme rounded-lg">
                      <label htmlFor={`reject-reason-${draftId}`} className="block text-sm font-medium text-ink mb-2">{t('rejectReason')}</label>
                      <textarea
                        id={`reject-reason-${draftId}`}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder={t('pleaseExplainWhyYouAre')}
                        className="w-full p-2 border border-theme rounded-lg text-sm"
                        rows={3}
                      />
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleRejectDraft(draftId)}
                          disabled={actionLoading === draftId}
                          className="q-button q-button-danger min-h-11 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {actionLoading === draftId ? t('processing') : t('reject')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowRejectDialog(null)
                            setRejectReason('')
                          }}
                          className="q-button min-h-11"
                        >
                          {t('cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Section>

      <Section title={t('sectionFields')}>
        {field_values.length === 0 ? (
          <p className="text-muted">{t('noFields')}</p>
        ) : (
          <div className="space-y-3">
            {field_values.map((field) => (
              <div key={String(field.id || field.field_id)} className="rounded-lg border border-theme p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold text-ink">{String(field.field_id || t('field'))}</p>
                  <span className="text-xs font-semibold text-muted">
                    {verificationLabel(field.verification_status)}
                  </span>
                </div>
                <p className="mt-2 text-sm text-secondary">{displayValue(field.verified_value ?? field.original_value, t('notProvided'))}</p>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title={t('sectionTimeline')}>
        {timelineLoading ? (
          <p className="text-muted">{t('loadingTimeline')}</p>
        ) : !timeline || timeline.events.length === 0 ? (
          <p className="text-muted">{t('noTimeline')}</p>
        ) : (
          <div className="space-y-4">
            {timeline.events.map((event) => (
              <div key={event.event_id} className="relative pl-8 pb-4 border-l-2 border-theme last:border-l-0 last:pb-0">
                <div aria-hidden className="absolute left-0 top-0 w-6 h-6 -ml-3 bg-[var(--primary-soft)] rounded-full border-2 border-[var(--surface)] flex items-center justify-center">
                  <div className="w-2 h-2 bg-[var(--link)] rounded-full" />
                </div>
                <div className="bg-canvas rounded-lg p-4">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-semibold text-ink">{event.description}</p>
                    <span className="text-xs text-muted">{formatDate(event.timestamp, t('notSet'), dateLocale)}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-secondary">
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-[var(--primary-soft)] text-[var(--link)]">
                      {readableCode(event.event_type)}
                    </span>
                    {event.actor_role && (
                      <span>{tWorkflow('byRole', { role: actorRoleKey(event.actor_role) ? tWorkflow(actorRoleKey(event.actor_role)!) : event.actor_role.replace(/_/g, ' ').toLowerCase() })}</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  )
}
