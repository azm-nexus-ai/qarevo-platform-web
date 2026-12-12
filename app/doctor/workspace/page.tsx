'use client'

import PagerText from '@/components/ui/PagerText'
import { useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ApiError, getApiErrorDetail, getDoctorEpisodes, getDoctorWorkspace, isAuthError, type DoctorEpisodeListResponse, type DoctorWorkspaceResponse } from '@/lib/api'
import ClinicalStatusBadge from '@/components/ui/ClinicalStatusBadge'
import { TriageLevelBadge } from '@/components/doctor/TriagePanel'
import { PortalBadge, PortalButton } from '@/components/patient/PatientPortalPrimitives'
import { intlLocale } from '@/lib/intl-locale'

type PageMetadata = { page: number; filtered_count: number; has_previous: boolean; has_next: boolean }
function formatDate(value: string | null, empty: string, locale: string | undefined) {
  return value ? new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : empty
}
/** In the waiting room, due, missed or in progress. Older APIs send only minutes: more than 120 means missed. */
function QueueState({ state, minutes }: { state?: string | null; minutes: number | null }) {
  const t = useTranslations('doctorWorkspace')
  const resolved = state ?? (minutes === null ? null : minutes > 120 ? 'MISSED' : 'DUE')
  if (resolved === 'WAITING') return <span className='mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-link'><span aria-hidden className='h-2 w-2 rounded-full bg-emerald-500' />{t('inWaitingRoom', { minutes: minutes ?? 0 })}</span>
  if (resolved === 'DUE' && minutes !== null) return <span className='mt-1 block text-xs font-semibold text-ink'>{t('dueFor', { minutes })}</span>
  if (resolved === 'MISSED') return <span className='mt-1 block text-xs text-secondary'>{t('missed')}</span>
  if (resolved === 'IN_PROGRESS') return <span className='mt-1 block text-xs text-secondary'>{t('inProgress')}</span>
  return null
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'PT'
}
function QueueSection({ id, title, description, loading, error, retry, loadingLabel, retryLabel, children }: { id: string; title: string; description?: string; loading: boolean; error: string; retry: () => void; loadingLabel: string; retryLabel: string; children: ReactNode }) {
  const t = useTranslations('doctorWorkspace.extra')
  return <section aria-labelledby={id} aria-busy={loading} className='rounded-2xl border border-theme bg-surface p-5 sm:p-6'>
    <div className='mb-5 flex flex-wrap items-center justify-between gap-3'>
      <div><h2 id={id} className='portal-h2'>{title}</h2>{description && <p className='text-sm text-muted'>{description}</p>}</div>
      <PortalButton disabled={loading} onClick={retry}>{t('refresh', { title })}</PortalButton>
    </div>
    {loading ? <p role='status' className='py-8 text-center text-muted'>{loadingLabel}</p>
      : error ? <div role='alert' className='rounded-xl border border-theme bg-surface-subtle p-5 text-ink'><p>{error}</p><PortalButton onClick={retry}>{retryLabel}</PortalButton></div>
      : children}
  </section>
}
function Pagination({ data, count, name, onPage }: { data: PageMetadata; count: number; name: 'consultations' | 'episodes'; onPage: (page: number) => void }) {
  const t = useTranslations('doctorWorkspace.extra')
  return <div className='mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-theme pt-4'>
    <p className='text-sm text-muted'><PagerText kind='showing' page={data.page} shown={count} total={data.filtered_count} /></p>
    <div className='flex gap-2'><PortalButton disabled={!data.has_previous} onClick={() => onPage(Math.max(1, data.page - 1))}>{t(`previousPage.${name}`)}</PortalButton><PortalButton disabled={!data.has_next} onClick={() => onPage(data.page + 1)}>{t(`nextPage.${name}`)}</PortalButton></div>
  </div>
}

export default function PhysicianWorkspace() {
  const t = useTranslations('doctorWorkspace'), dateLocale = intlLocale(useLocale())
  const router = useRouter()
  const [workspace, setWorkspace] = useState<{key: string; data: DoctorWorkspaceResponse | null; error: string} | null>(null)
  const [episodes, setEpisodes] = useState<{key: string; data: DoctorEpisodeListResponse | null; error: string} | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [consultationPage, setConsultationPage] = useState(1)
  const [episodePage, setEpisodePage] = useState(1)
  const [consultationReload, setConsultationReload] = useState(0)
  const [episodeReload, setEpisodeReload] = useState(0)
  const consultationKey = `${statusFilter}:${consultationPage}:${consultationReload}`
  const episodeKey = `${episodePage}:${episodeReload}`
  const loading = workspace?.key !== consultationKey
  const episodesLoading = episodes?.key !== episodeKey
  const workspaceData = workspace?.data
  const episodeData = episodes?.data
  const error = loading ? '' : workspace?.error ?? ''
  const episodeError = episodesLoading ? '' : episodes?.error ?? ''
  const pageSize = 10

  useEffect(() => {
    let current = true
    getDoctorWorkspace(statusFilter || undefined, { page: consultationPage, page_size: pageSize })
      .then(data => {
        if (!data || !Array.isArray(data.consultations)) throw new Error('Incomplete workspace response')
        if (current) setWorkspace({key: consultationKey, data, error: ''})
      })
      .catch(failure => {
        if (!current) return
        if (isAuthError(failure)) { router.replace('/auth/doctor/login'); return }
        setWorkspace(previous => ({key: consultationKey, data: previous?.data ?? null, error: (failure instanceof ApiError ? getApiErrorDetail(failure) : null) || t('extra.consultationsFailed')}))
      })
    return () => { current = false }
  }, [router, statusFilter, consultationPage, consultationKey, t])

  // Arrivals in the waiting room show up without a manual refresh: re-read the open page quietly
  // every 30 seconds while the tab is visible (no loading state, errors keep the last good list).
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      getDoctorWorkspace(statusFilter || undefined, { page: consultationPage, page_size: pageSize })
        .then(data => { if (data && Array.isArray(data.consultations)) setWorkspace(previous => previous?.key === consultationKey ? { ...previous, data } : previous) })
        .catch(() => { /* keep the last list; the next tick tries again */ })
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [statusFilter, consultationPage, consultationKey])

  useEffect(() => {
    let current = true
    // CWS episodes have a separate lifecycle. A consultation status must never
    // be sent as an episode filter or hide unrelated assigned clinical work.
    getDoctorEpisodes(undefined, { page: episodePage, page_size: pageSize })
      .then(data => {
        if (!data || !Array.isArray(data.episodes)) throw new Error('Incomplete episodes response')
        if (current) setEpisodes({key: episodeKey, data, error: ''})
      })
      .catch(failure => {
        if (!current) return
        if (isAuthError(failure)) { router.replace('/auth/doctor/login'); return }
        setEpisodes(previous => ({key: episodeKey, data: previous?.data ?? null, error: (failure instanceof ApiError ? getApiErrorDetail(failure) : null) || t('extra.episodesFailed')}))
      })
    return () => { current = false }
  }, [router, episodePage, episodeKey, t])

  const options = workspaceData?.status_options ?? []
  const selectedLabel = options.find(option => option.value === statusFilter)?.label
  const cards: [string, number | null | undefined][] = [
    [t('extra.total'), workspaceData?.total_count],
    [t('extra.filtered'), loading ? null : workspaceData?.filtered_count],
    [t('extra.inProgress'), workspaceData?.active_consultation_count],
    [t('extra.assignedEpisodes'), episodeData?.total_count],
  ]
  return <div className='space-y-6'>
    <header className='flex flex-wrap items-end justify-between gap-4'>
      <div className='min-w-0'><h1 className='text-2xl font-bold text-ink'>{t('extra.title')}</h1><p className='mt-1 text-sm text-muted'>{t('extra.intro')}</p></div>
      <div className='grid gap-2'><label htmlFor='consultation-status-filter' className='text-sm font-semibold text-secondary'>{t('extra.statusLabel')}</label>
        <select id='consultation-status-filter' value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setConsultationPage(1) }} className='min-h-11 rounded-xl border border-theme bg-surface px-4 py-2 text-ink'>
          <option value=''>{t('extra.all')}</option>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
    </header>
    <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4'>{cards.map(([label, count]) => <div key={label} className='rounded-xl border border-theme bg-surface p-5'><p className='text-sm font-medium text-secondary'>{label}</p><p className='mt-2 text-3xl font-bold text-ink'>{count ?? '—'}</p></div>)}</div>

    {Boolean(workspaceData?.waiting_count) && <p role='status' className='flex items-center gap-3 rounded-2xl border border-[var(--primary-border)] bg-[var(--primary-soft)] px-5 py-4 font-semibold text-ink'>
      <span aria-hidden className='h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500' />{t('waitingRoomCount', { count: workspaceData!.waiting_count! })}</p>}

    <QueueSection id='consultations-title' title={t('extra.consultations')} loadingLabel={t('extra.loadingConsultations')} retryLabel={t('extra.retryConsultations')} loading={loading} error={error} retry={() => setConsultationReload(value => value + 1)}>
      {!workspaceData?.consultations.length ? <div className='py-8 text-center'><h3 className='portal-h3'>{statusFilter ? t('extra.noneWithStatus', { status: selectedLabel || statusFilter }) : t('extra.none')}</h3><p className='text-muted'>{statusFilter ? t('extra.chooseAll') : t('extra.noneText')}</p></div>
        : <div className='grid gap-3'>{workspaceData.consultations.map(consultation => <button key={consultation.consultation_id} type='button' onClick={() => router.push(`/doctor/workspace/${consultation.consultation_id}`)} className='flex w-full flex-col items-start justify-between gap-4 rounded-xl border border-theme bg-canvas p-4 text-left transition-colors hover:bg-surface-subtle sm:flex-row sm:items-center'>
          <span className='flex min-w-0 items-center gap-3'><span aria-hidden className='grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-subtle font-semibold text-ink'>{initials(consultation.patient_name)}</span>
            <span className='min-w-0'><span className='block font-semibold text-ink'>{consultation.patient_name}</span><span className='block text-sm text-muted'>{formatDate(consultation.scheduled_time, t('extra.notScheduled'), dateLocale)}</span><QueueState state={consultation.queue_state} minutes={consultation.waiting_duration_minutes} /><QueueState state={consultation.queue_state} minutes={consultation.waiting_duration_minutes} /></span>
          </span><span className='flex shrink-0 items-center gap-3'><ClinicalStatusBadge status={consultation.status} domain='consultation' /><span aria-hidden className='text-muted'>→</span></span>
        </button>)}</div>}
      {workspaceData && <Pagination data={workspaceData} count={workspaceData.consultations.length} name='consultations' onPage={setConsultationPage} />}
    </QueueSection>

    <QueueSection id='clinical-episodes-title' title={t('extra.episodes')} loadingLabel={t('extra.loadingEpisodes')} retryLabel={t('extra.retryEpisodes')} description={t('extra.episodesIntro')} loading={episodesLoading} error={episodeError} retry={() => setEpisodeReload(value => value + 1)}>
      {!episodeData?.episodes.length ? <p className='py-8 text-center text-muted'>{t('extra.noEpisodes')}</p>
        : <div className='grid gap-3'>{episodeData.episodes.map(episode => <button key={episode.episode_id} type='button' onClick={() => router.push(`/doctor/episodes/${episode.episode_id}`)} className='flex w-full flex-col items-start justify-between gap-4 rounded-xl border border-theme bg-canvas p-4 text-left transition-colors hover:bg-surface-subtle sm:flex-row sm:items-center'>
          <span className='flex min-w-0 items-center gap-3'><span aria-hidden className='grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-subtle font-semibold text-ink'>{initials(episode.patient.name)}</span><span className='min-w-0'><span className='block font-semibold text-ink'>{episode.patient.name}</span><span className='block text-sm text-muted'>{episode.chief_complaint || episode.status.replaceAll('_', ' ')}</span>{episode.intake_submitted_at && <span className='mt-1 block text-xs text-secondary'>{t('extra.intakeSubmitted', { date: formatDate(episode.intake_submitted_at, t('extra.notScheduled'), dateLocale) })}</span>}</span></span>
          <span className='flex flex-wrap items-center gap-2'>{episode.triage_level && <TriageLevelBadge level={episode.triage_level} />}<PortalBadge tone={episode.ai_draft_ready ? 'success' : 'neutral'}>{episode.ai_draft_ready ? t('extra.draftReady') : (episode.latest_ai_job_status ? t('extra.draftInProgress') : t('extra.noDraft'))}</PortalBadge><ClinicalStatusBadge status={episode.status} domain='episode' /><span aria-hidden className='text-muted'>→</span></span>
        </button>)}</div>}
      {episodeData && <Pagination data={episodeData} count={episodeData.episodes.length} name='episodes' onPage={setEpisodePage} />}
    </QueueSection>
  </div>
}
