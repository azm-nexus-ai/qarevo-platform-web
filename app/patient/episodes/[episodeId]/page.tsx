'use client'

import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import type { ReactNode } from 'react'
import { TIME_ZONE } from '@/i18n/locale'
import type { EpisodeResponse, PatientEpisodeFieldsResponse, PatientEpisodeTimelineResponse } from '@/lib/api'
import { PATIENT_ROUTES } from '@/constants/patient-navigation'
import { usePatientResource } from '@/lib/use-patient-resource'
import { intakeAnswers, intakeFieldFor, intakeFieldKey, intakeSubmittedAt } from '@/lib/intake-answers'
import { episodeStage, fieldReview, humanizeFieldName, timelineActor, timelineEventKey, type FieldReview } from '@/lib/episode-progress'
import PatientPortalShell from '@/components/patient/PatientPortalShell'
import IntakeAnswerList from '@/components/patient/IntakeAnswerList'
import { PortalEmptyState } from '@/components/patient/PatientPortalPrimitives'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { intlLocale } from '@/lib/intl-locale'

const card = 'rounded-3xl border border-theme bg-surface p-6 md:p-8'
const retryButton = 'min-h-11 rounded-xl border border-theme px-4 text-link'
const REVIEW_TONE: Record<FieldReview, string> = {
  // Theme tokens, not dark: variants: the portal's theme follows the person's choice, not only the OS.
  confirmed: 'border-[color-mix(in_srgb,var(--success)_45%,transparent)] text-[var(--success)]',
  notConfirmed: 'border-[color-mix(in_srgb,var(--danger)_45%,transparent)] text-[var(--danger)]',
  pending: 'border-theme text-muted',
}

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={card}>
      <p className="m-0 text-sm font-medium text-muted">{eyebrow}</p>
      <h2 id={id} className="m-0 mt-1 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Failure({ text, onRetry, retry }: { text: string; onRetry: () => void; retry: string }) {
  return (
    <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
      <p className="m-0">{text}</p>
      <button type="button" className={retryButton} onClick={onRetry}>{retry}</button>
    </div>
  )
}

export default function PatientEpisodeDetailPage() {
  const t = useTranslations('patientEpisode')
  const tIntake = useTranslations('intakeAnswers')
  const locale = useLocale()
  const params = useParams()
  const episodeId = typeof params.episodeId === 'string' ? params.episodeId : ''
  const base = episodeId ? `/api/v1/patient/episodes/${encodeURIComponent(episodeId)}` : null
  const episode = usePatientResource<EpisodeResponse>(base)
  const intake = usePatientResource<Record<string, unknown>>(base && `${base}/intake`, true)
  const fields = usePatientResource<PatientEpisodeFieldsResponse>(base && `${base}/fields`, true)
  const timeline = usePatientResource<PatientEpisodeTimelineResponse>(base && `${base}/timeline`, true)

  const format = (value: string | null | undefined, withTime = true) => {
    if (!value || Number.isNaN(Date.parse(value))) return ''
    return new Date(value).toLocaleString(intlLocale(locale), withTime ? { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE } : { dateStyle: 'medium', timeZone: TIME_ZONE })
  }
  const stageName = (status: unknown) => t(`stage.${episodeStage(status) ?? 'unknown'}`)
  const english = locale.startsWith('en')

  const shell = (children: ReactNode) => (
    <PatientPortalShell eyebrow={t('eyebrow')} title={t('title')} description={t('description')}>
      <div className="grid gap-6">
        {children}
        <Link className="inline-flex min-h-11 items-center text-link underline" href={PATIENT_ROUTES.appointments}>{t('backToAppointments')}</Link>
      </div>
    </PatientPortalShell>
  )

  const record = episode.data && typeof episode.data.id === 'string' ? episode.data : null
  if (!record) {
    const missing = !base || episode.errorStatus === 404 || episode.errorStatus === 403
    if (missing || episode.error) {
      return shell(
        <section role="alert" className={card}>
          <p className="m-0">{missing ? t('notFound') : t('loadFailed')}</p>
          {!missing && <button type="button" className={`${retryButton} mt-4`} onClick={episode.retry}>{t('retry')}</button>}
        </section>,
      )
    }
    return shell(<LoadingSkeleton label={t('loading')} variant="detail" rows={3} />)
  }

  const answers = intakeAnswers(intake.data)
  const sentAt = intakeSubmittedAt(intake.data)
  const structured = Array.isArray(fields.data?.fields) ? fields.data.fields : []
  const events = Array.isArray(timeline.data?.events) ? timeline.data.events : []

  return shell(
    <>
      <section aria-labelledby="episode-overview" className={card}>
        <h2 id="episode-overview" className="sr-only">{t('overview')}</h2>
        <dl className="m-0 grid gap-4 sm:grid-cols-3">
          <div><dt className="text-sm text-muted">{t('status')}</dt><dd className="m-0 mt-1 font-semibold">{stageName(record.status)}</dd></div>
          <div><dt className="text-sm text-muted">{t('opened')}</dt><dd className="m-0 mt-1 font-medium">{format(record.created_at, false)}</dd></div>
          <div className="min-w-0"><dt className="text-sm text-muted">{t('reference')}</dt><dd className="m-0 mt-1 break-all font-mono text-sm">{record.id}</dd></div>
        </dl>
      </section>

      <Section id="episode-intake" eyebrow={t('intakeEyebrow')} title={t('intakeTitle')}>
        {intake.loading ? <LoadingSkeleton className="mt-4" label={t('loading')} rows={2} />
          : intake.error ? <Failure text={t('intakeLoadFailed')} onRetry={intake.retry} retry={t('retry')} />
          : answers.length ? <>
            <p className="m-0 mt-2 text-muted">{sentAt ? t('intakeSent', { time: format(sentAt) }) : t('intakeDraft')}</p>
            <div className="mt-4"><IntakeAnswerList answers={answers} /></div>
          </>
          : <p className="m-0 mt-2 text-muted">{t('intakeEmpty')}</p>}
      </Section>

      {(fields.error || structured.length > 0) && (
        <Section id="episode-fields" eyebrow={t('fieldsEyebrow')} title={t('fieldsTitle')}>
          {fields.error ? <Failure text={t('fieldsLoadFailed')} onRetry={fields.retry} retry={t('retry')} /> : <>
            <p className="m-0 mt-2 max-w-2xl text-muted">{t('fieldsIntro')}</p>
            <ul className="m-0 mt-4 grid list-none gap-3 p-0">
              {structured.map(field => {
                const review = fieldReview(field.verification_status)
                const known = intakeFieldFor(field.field_name)
                const value = field.verified_value || field.original_value
                return (
                  <li key={field.field_id} className="min-w-0 rounded-2xl border border-theme bg-surface-subtle p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="m-0 text-sm font-medium text-muted">{known ? tIntake(`fields.${intakeFieldKey(known)}`) : humanizeFieldName(field.field_name)}</p>
                        <p className="m-0 mt-1 whitespace-pre-line break-words font-semibold">{value || t('notSet')}</p>
                      </div>
                      <span className={`inline-flex shrink-0 items-center rounded-full border px-3 py-1 text-sm font-semibold ${REVIEW_TONE[review]}`}>{t(`review.${review}`)}</span>
                    </div>
                    {field.source === 'ai' && <p className="m-0 mt-2 text-sm text-muted">{t('aiAssisted')}</p>}
                    {review !== 'pending' && field.verified_at && <p className="m-0 mt-1 text-sm text-muted">{t('reviewedOn', { time: format(field.verified_at) })}</p>}
                  </li>
                )
              })}
            </ul>
          </>}
        </Section>
      )}

      <Section id="episode-timeline" eyebrow={t('timelineEyebrow')} title={t('timelineTitle')}>
        {timeline.loading ? <LoadingSkeleton className="mt-4" label={t('loading')} rows={3} />
          : timeline.error ? <Failure text={t('timelineLoadFailed')} onRetry={timeline.retry} retry={t('retry')} />
          : events.length ? (
            <ol className="m-0 mt-5 grid list-none p-0">
              {events.map(event => {
                const key = timelineEventKey(event.event_type)
                const actor = timelineActor(event.actor_role)
                const stage = key === 'episodeTransitioned' && event.to_status ? stageName(event.to_status) : ''
                const title = key ? t(`event.${key}`) : (english && event.description) || t('event.unknown')
                return (
                  <li key={event.event_id} className="relative border-l-2 border-theme pb-6 pl-6 last:border-transparent last:pb-0">
                    <span aria-hidden="true" className="absolute -left-[7px] top-1.5 size-3 rounded-full bg-[var(--action-primary)]" />
                    <p className="m-0 text-sm text-muted">
                      <time dateTime={event.timestamp}>{format(event.timestamp)}</time>{actor && <> · {t(`actor.${actor}`)}</>}
                    </p>
                    <p className="m-0 mt-1 font-semibold">{title}</p>
                    {stage && <p className="m-0 mt-1 text-sm">{t('nowStage', { stage })}</p>}
                    {event.reason && <p className="m-0 mt-1 text-sm text-muted">{t('reasonLine', { reason: event.reason })}</p>}
                  </li>
                )
              })}
            </ol>
          )
          : <div className="mt-4"><PortalEmptyState title={t('timelineEmptyTitle')} description={t('timelineEmptyBody')} /></div>}
      </Section>
    </>,
  )
}
