'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { PortalBadge, PortalButton } from '@/components/patient/PatientPortalPrimitives'
import { ApiError, getApiErrorCode, getApiErrorDetail, getEpisodeTriage, setEpisodeTriage, type TriageAssessment, type TriageState } from '@/lib/api'
import { intlLocale } from '@/lib/intl-locale'
import { TRIAGE_LEVELS, TRIAGE_REASON_MAX, reasonRequired, triageLevelKey, triageProblem, triageTone, type TriageLevel } from '@/lib/triage'

const LEVEL_HINT = { urgent: 'urgentHint', in_person: 'inPersonHint', routine: 'routineHint' } as const

export function TriageLevelBadge({ level }: { level: unknown }) {
  const t = useTranslations('doctorTriage.level')
  return <PortalBadge tone={triageTone(level)}>{t(triageLevelKey(level))}</PortalBadge>
}

function Decision({ item, locale }: { item: TriageAssessment; locale: string }) {
  const t = useTranslations('doctorTriage.panel')
  return <div className='min-w-0'>
    <div className='flex flex-wrap items-center gap-2'>
      <TriageLevelBadge level={item.level} />
      <span className='text-sm text-muted'>{t('setOn', { date: new Date(item.assessed_at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) })}</span>
    </div>
    {item.reason && <p className='mt-2 whitespace-pre-line text-sm text-ink [overflow-wrap:anywhere]'>{item.reason}</p>}
  </div>
}

/**
 * The assigned physician reads and sets a case's urgency. Nothing is preselected: the level is
 * always the physician's own choice. A decision made on an outdated screen is refused by the
 * service and the panel offers to reload.
 */
export default function TriagePanel({ episodeId, closed = false, headingLevel = 'h3', onSaved }: {
  episodeId: string
  closed?: boolean
  headingLevel?: 'h2' | 'h3'
  onSaved?: (assessment: TriageAssessment) => void
}) {
  const t = useTranslations('doctorTriage.panel'), tl = useTranslations('doctorTriage.level'), tf = useTranslations('doctorTriage.form')
  const locale = intlLocale(useLocale())
  const id = useId()
  const [state, setState] = useState<TriageState | null>(null)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [level, setLevel] = useState<TriageLevel | null>(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [stale, setStale] = useState(false)
  const [saved, setSaved] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const Heading = headingLevel

  useEffect(() => {
    let current = true
    getEpisodeTriage(episodeId)
      .then(data => { if (current) { setState(data); setLoadError('') } })
      .catch(error => { if (current) setLoadError((error instanceof ApiError ? getApiErrorDetail(error) : null) || t('loadFailed')) })
    return () => { current = false }
  }, [episodeId, reload, t])

  const refresh = useCallback(() => { setState(null); setLoadError(''); setStale(false); setSaveError(''); setReload(value => value + 1) }, [])

  const problem = triageProblem(level, reason)
  const save = async () => {
    setAttempted(true)
    setSaved(false)
    if (problem || !level || !state) return
    setSaving(true)
    setSaveError('')
    try {
      const assessment = await setEpisodeTriage(episodeId, { level, reason: reason.trim() || null, expected_sequence: state.latest_sequence })
      setState({ current: assessment, history: state.current ? [state.current, ...state.history] : state.history, latest_sequence: assessment.sequence })
      setLevel(null); setReason(''); setAttempted(false); setSaved(true)
      onSaved?.(assessment)
    } catch (error) {
      setStale(getApiErrorCode(error) === 'TRIAGE_STALE')
      setSaveError((error instanceof ApiError ? getApiErrorDetail(error) : null) || t('saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const headingId = `${id}-heading`, reasonId = `${id}-reason`, reasonHint = `${id}-reason-hint`, problemId = `${id}-problem`
  const showProblem = attempted && problem
  return <section aria-labelledby={headingId} aria-busy={!state && !loadError} className='rounded-xl border border-theme bg-canvas p-4 sm:p-5'>
    <Heading id={headingId} className='text-base font-semibold text-ink'>{t('title')}</Heading>
    {!state && !loadError && <p role='status' className='mt-3 text-sm text-muted'>{t('loading')}</p>}
    {loadError && <div role='alert' className='mt-3 rounded-lg border border-theme bg-surface-subtle p-3 text-sm text-ink'>
      <p>{loadError}</p>
      <PortalButton className='mt-3' onClick={refresh}>{t('retry')}</PortalButton>
    </div>}
    {state && <>
      <div className='mt-3'>
        {state.current ? <Decision item={state.current} locale={locale} /> : <p className='text-sm text-muted'>{t('notAssessedYet')}</p>}
      </div>
      {state.history.length > 0 && <details className='mt-3 text-sm'>
        <summary className='cursor-pointer font-semibold text-link'>{t('earlier', { count: state.history.length })}</summary>
        <ol className='mt-3 grid gap-3 border-l border-theme pl-4'>
          {state.history.map(item => <li key={item.id}><Decision item={item} locale={locale} /></li>)}
        </ol>
      </details>}
      {saved && <p role='status' className='mt-3 text-sm font-semibold text-ink'>{t('saved')}</p>}
      {closed ? <p className='mt-4 text-sm text-muted'>{t('closed')}</p> : <form className='mt-4 grid gap-4' noValidate onSubmit={event => { event.preventDefault(); void save() }}>
        <fieldset aria-describedby={showProblem === 'chooseLevel' ? problemId : undefined}>
          <legend className='text-sm font-semibold text-ink'>{state.current ? t('change') : t('set')}</legend>
          <div className='mt-2 grid gap-2 sm:grid-cols-3'>
            {TRIAGE_LEVELS.map(option => <label key={option} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${level === option ? 'border-[var(--link)] bg-surface' : 'border-theme bg-surface-subtle'}`}>
              <input type='radio' name={`${id}-level`} value={option} checked={level === option} onChange={() => { setLevel(option); setSaved(false) }} className='mt-1' />
              <span className='min-w-0'><span className='block font-semibold text-ink'>{tl(triageLevelKey(option))}</span><span className='block text-muted'>{tf(LEVEL_HINT[option])}</span></span>
            </label>)}
          </div>
        </fieldset>
        <div>
          <label htmlFor={reasonId} className='block text-sm font-semibold text-ink'>{reasonRequired(level) ? tf('reasonRequiredLabel') : tf('reasonOptionalLabel')}</label>
          <textarea id={reasonId} value={reason} maxLength={TRIAGE_REASON_MAX} rows={3} onChange={event => { setReason(event.target.value); setSaved(false) }}
            aria-describedby={[reasonHint, showProblem && showProblem !== 'chooseLevel' ? problemId : ''].filter(Boolean).join(' ')}
            aria-invalid={Boolean(showProblem && showProblem !== 'chooseLevel')} aria-required={reasonRequired(level)}
            className='mt-2 w-full rounded-lg border border-theme bg-surface p-3 text-sm text-ink' />
          <p id={reasonHint} className='mt-1 text-xs text-muted'>{tf('reasonHint', { count: reason.length, max: TRIAGE_REASON_MAX })}</p>
        </div>
        {showProblem && <p id={problemId} role='alert' className='text-sm font-semibold' style={{ color: 'var(--danger)' }}>{tf(showProblem)}</p>}
        {saveError && <div role='alert' className='rounded-lg border border-theme bg-surface-subtle p-3 text-sm text-ink'>
          <p>{saveError}</p>
          {stale && <PortalButton className='mt-3' onClick={refresh}>{t('reload')}</PortalButton>}
        </div>}
        <div><PortalButton type='submit' tone='primary' disabled={saving} aria-busy={saving}>{saving ? t('saving') : t('save')}</PortalButton></div>
      </form>}
    </>}
  </section>
}
