'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import PagerText from '@/components/ui/PagerText'
import TriagePanel, { TriageLevelBadge } from '@/components/doctor/TriagePanel'
import { PortalButton } from '@/components/patient/PatientPortalPrimitives'
import { ApiError, getApiErrorDetail, getDoctorEpisodes, isAuthError, type DoctorEpisodeListResponse, type DoctorEpisodeSummary } from '@/lib/api'
import { intlLocale } from '@/lib/intl-locale'
import { safetyOutcomeKey } from '@/lib/triage'

const PAGE_SIZE = 20

function when(value: string | null | undefined, locale: string) {
  return value ? new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : null
}

function Reported({ episode, locale }: { episode: DoctorEpisodeSummary; locale: string }) {
  const t = useTranslations('doctorTriage.case'), ts = useTranslations('doctorTriage.safety'), tSeverity = useTranslations('intakeAnswers.severity')
  const severity = typeof episode.severity_self_assessment === 'number' ? t('selfRated', { value: episode.severity_self_assessment })
    : episode.reported_severity ? tSeverity(episode.reported_severity) : null
  const screen = episode.safety_screen, screenKey = screen ? safetyOutcomeKey(screen.outcome) : null
  const rows: Array<[string, string]> = [
    [t('waitingSince'), when(episode.intake_submitted_at || episode.created_at, locale) || t('notProvided')],
    [t('duration'), episode.duration || t('notProvided')],
    [t('severity'), severity || t('notProvided')],
    [t('safetyScreen'), screen && screenKey ? ts('recorded', { result: ts(screenKey), date: when(screen.recorded_at, locale) || '' }) : ts('none')],
  ]
  return <dl className='mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2'>
    {rows.map(([label, value]) => <div key={label} className='min-w-0'>
      <dt className='text-xs font-semibold uppercase tracking-wide text-muted'>{label}</dt>
      <dd className='text-ink [overflow-wrap:anywhere]'>{value}</dd>
    </div>)}
  </dl>
}

function Case({ episode, locale, open, onToggle, onSaved }: {
  episode: DoctorEpisodeSummary; locale: string; open: boolean; onToggle: () => void; onSaved: () => void
}) {
  const t = useTranslations('doctorTriage.case')
  const panelId = `triage-${episode.episode_id}`, titleId = `case-${episode.episode_id}`
  return <li>
    <article aria-labelledby={titleId} className='rounded-2xl border border-theme bg-surface p-4 sm:p-5'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h2 id={titleId} className='text-base font-semibold text-ink'>{episode.patient.name}</h2>
          <p className='mt-1 text-sm text-ink [overflow-wrap:anywhere]'>{episode.chief_complaint || t('noComplaint')}</p>
        </div>
        <TriageLevelBadge level={episode.triage_level} />
      </div>
      <Reported episode={episode} locale={locale} />
      <div className='mt-4 flex flex-wrap gap-2'>
        <PortalButton tone={open ? 'secondary' : 'primary'} aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
          {open ? t('close') : episode.triage_level ? t('change') : t('assess')}
        </PortalButton>
        <Link href={`/doctor/episodes/${episode.episode_id}`} className='q-button q-button-secondary portal-button portal-button-secondary'>{t('open')}</Link>
      </div>
      {open && <div id={panelId} className='mt-4'><TriagePanel episodeId={episode.episode_id} onSaved={onSaved} /></div>}
    </article>
  </li>
}

/** Cases waiting for this physician, ordered by the urgency the physician set, then by waiting time. */
export default function DoctorTriagePage() {
  const t = useTranslations('doctorTriage'), locale = intlLocale(useLocale())
  const router = useRouter()
  const [page, setPage] = useState(1)
  const [reload, setReload] = useState(0)
  const [result, setResult] = useState<{ key: string; data: DoctorEpisodeListResponse | null; error: string } | null>(null)
  const [openCase, setOpenCase] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const key = `${page}:${reload}`
  const loading = result?.key !== key
  const data = result?.data ?? null

  useEffect(() => {
    let current = true
    getDoctorEpisodes(undefined, { page, page_size: PAGE_SIZE }, { sort: 'triage', openOnly: true })
      .then(response => {
        if (!response || !Array.isArray(response.episodes) || response.sort !== 'triage') throw new Error('Incomplete triage response')
        if (current) setResult({ key, data: response, error: '' })
      })
      .catch(failure => {
        if (!current) return
        if (isAuthError(failure)) { router.replace('/auth/doctor/login'); return }
        setResult(previous => ({ key, data: previous?.data ?? null, error: (failure instanceof ApiError ? getApiErrorDetail(failure) : null) || t('loadFailed') }))
      })
    return () => { current = false }
  }, [key, page, router, t])

  const saved = (name: string) => {
    setAnnouncement(t('savedFor', { name }))
    setOpenCase(null)
    setReload(value => value + 1)
  }

  return <div className='space-y-6'>
    <header>
      <h1 className='portal-h1'>{t('title')}</h1>
      <p className='mt-1 max-w-3xl text-muted'>{t('intro')}</p>
    </header>
    <p role='status' className='text-sm font-semibold text-ink'>{announcement}</p>
    <section aria-labelledby='triage-queue' aria-busy={loading} className='space-y-4'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h2 id='triage-queue' className='portal-h2'>{t('queue')}</h2>
        <PortalButton disabled={loading} onClick={() => { setAnnouncement(''); setReload(value => value + 1) }}>{t('refresh')}</PortalButton>
      </div>
      {loading && !data ? <p role='status' className='py-8 text-center text-muted'>{t('loading')}</p>
        : result?.error ? <div role='alert' className='rounded-xl border border-theme bg-surface-subtle p-5 text-ink'>
          <p>{result.error}</p>
          <PortalButton className='mt-3' onClick={() => setReload(value => value + 1)}>{t('retry')}</PortalButton>
        </div>
        : !data?.episodes.length ? <p className='rounded-2xl border border-theme bg-surface py-10 text-center text-muted'>{t('empty')}</p>
        : <ol className='grid gap-3' aria-label={t('queue')}>
          {data.episodes.map(episode => <Case key={episode.episode_id} episode={episode} locale={locale}
            open={openCase === episode.episode_id}
            onToggle={() => setOpenCase(current => current === episode.episode_id ? null : episode.episode_id)}
            onSaved={() => saved(episode.patient.name)} />)}
        </ol>}
      {data && data.episodes.length > 0 && <div className='flex flex-wrap items-center justify-between gap-3 border-t border-theme pt-4'>
        <p className='text-sm text-muted'><PagerText kind='showing' page={data.page} shown={data.episodes.length} total={data.filtered_count} /></p>
        <div className='flex gap-2'>
          <PortalButton disabled={!data.has_previous || loading} onClick={() => setPage(value => Math.max(1, value - 1))}>{t('previous')}</PortalButton>
          <PortalButton disabled={!data.has_next || loading} onClick={() => setPage(value => value + 1)}>{t('next')}</PortalButton>
        </div>
      </div>}
    </section>
  </div>
}
