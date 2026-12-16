'use client'

import { useEffect, useId, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { PortalBadge, PortalButton } from '@/components/patient/PatientPortalPrimitives'
import { ApiError, getApiErrorCode, getApiErrorDetail } from '@/lib/api'
import { intlLocale } from '@/lib/intl-locale'
import {
  checkDraft, draftRows, factorText, feeCents, FEES_ANCHOR, getAppointmentFees, hundredths, MAX_FEE_ITEMS, MAX_JUSTIFICATION, parseFeeState,
  releaseAppointmentFees, saveAppointmentFees, type FeeDraftRow, type FeeState,
} from '@/lib/fee-codes'

type Load = { status: 'loading' } | { status: 'hidden' } | { status: 'error' } | { status: 'ready'; state: FeeState }
type Notice = { kind: 'saved' } | { kind: 'error'; text: string; stale: boolean } | null

const STALE = new Set(['FEE_SELECTION_CHANGED', 'FEE_SELECTION_VERSION_REQUIRED', 'FEE_SELECTION_RELEASED'])
const REASON_KEY = { STATUTORY: 'statutory', NOT_STARTED: 'notStarted', VISIT_NOT_HELD: 'visitNotHeld' } as const
const STATUS_KEY = { DRAFT: 'draft', RELEASED: 'released' } as const

/**
 * GOÄ fee codes for a private or self-pay visit: the physician saves drafts, then releases them,
 * after which they no longer change. Hidden while the feature is off. Code descriptions are the
 * catalog's German summaries, marked as German in both interface languages.
 */
export default function AppointmentFees({ appointmentId }: { appointmentId: string }) {
  const t = useTranslations('doctorAppointment.fees')
  const locale = useLocale(), tag = intlLocale(locale)
  const id = useId()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [rows, setRows] = useState<FeeDraftRow[]>([])
  const [dirty, setDirty] = useState(false)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState<'save' | 'release' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  useEffect(() => {
    const controller = new AbortController()
    getAppointmentFees(appointmentId, controller.signal).then(value => {
      const state = parseFeeState(value)
      setLoad(state ? { status: 'ready', state } : { status: 'hidden' })
      setRows(draftRows(state?.selection ?? null, locale)); setDirty(false); setChecked(false); setConfirming(false)
    }).catch(error => {
      if (controller.signal.aborted) return
      // An API without this feature, or a clinician not on the appointment, answers 404: show nothing.
      setLoad(error instanceof ApiError && error.status === 404 ? { status: 'hidden' } : { status: 'error' })
    })
    return () => controller.abort()
  }, [appointmentId, attempt, locale])

  // The section appears only once the fees have loaded, after the browser has looked for the anchor:
  // a link from the case status line (#fee-codes) is honoured here instead.
  const shown = load.status === 'ready' || load.status === 'error'
  useEffect(() => {
    if (shown && window.location.hash === `#${FEES_ANCHOR}`) document.getElementById(FEES_ANCHOR)?.scrollIntoView({ block: 'start' })
  }, [shown])

  if (load.status === 'loading' || load.status === 'hidden') return null

  const money = (cents: number) => new Intl.NumberFormat(tag, { style: 'currency', currency: 'EUR' }).format(cents / 100)
  const reload = () => { setNotice(null); setLoad({ status: 'loading' }); setAttempt(value => value + 1) }
  const heading = `${id}-fees`

  if (load.status === 'error') return <section id={FEES_ANCHOR} className="scroll-mt-24 bg-surface rounded-lg shadow-sm border border-theme p-6" aria-labelledby={heading}>
    <h3 id={heading} className="text-lg font-semibold text-ink">{t('title')}</h3>
    <div role="alert" className="mt-3 flex flex-wrap items-center gap-3">
      <p className="m-0 text-ink">{t('loadFailed')}</p>
      <button className="clinical-action" onClick={reload}>{t('retry')}</button>
    </div>
  </section>

  const { state } = load
  const { catalog, selection } = state
  const byCode = new Map(catalog.codes.map(item => [item.code, item]))
  const released = selection?.status === 'RELEASED'
  const editable = state.eligible && !released
  const check = checkDraft(rows, catalog)
  const amount = (row: FeeDraftRow) => {
    const entry = byCode.get(row.code), factor = hundredths(row.factor)
    return entry && factor !== null && factor >= 100 && factor <= entry.maximum ? feeCents(entry.points, factor, catalog.pointValue) : null
  }
  const draftTotal = rows.reduce((sum, row) => sum + (amount(row) ?? 0), 0)
  const releasedDay = selection?.releasedAt ? new Date(selection.releasedAt) : null

  const change = (index: number, patch: Partial<FeeDraftRow>) => {
    setRows(current => current.map((row, at) => at === index ? { ...row, ...patch } : row)); setDirty(true); setNotice(null); setConfirming(false)
  }
  const remove = (index: number) => { setRows(current => current.filter((_, at) => at !== index)); setDirty(true); setNotice(null); setConfirming(false) }
  const add = () => { setRows(current => [...current, { code: '', factor: factorText(230, locale), justification: '' }]); setDirty(true); setNotice(null) }

  const failed = (error: unknown) => {
    const code = getApiErrorCode(error)
    setNotice({ kind: 'error', text: getApiErrorDetail(error) ?? t('saveFailed'), stale: Boolean(code && STALE.has(code)) })
  }
  const accept = (value: unknown) => {
    const next = parseFeeState(value)
    if (!next) throw new Error('unexpected answer')
    setLoad({ status: 'ready', state: next }); setRows(draftRows(next.selection, locale)); setDirty(false); setChecked(false)
  }
  const save = async () => {
    setChecked(true); setNotice(null)
    if (rows.length > MAX_FEE_ITEMS || check.problems.some(Boolean) || check.conflict) return
    setBusy('save')
    try { accept(await saveAppointmentFees(appointmentId, rows, selection?.version ?? null)); setNotice({ kind: 'saved' }) } catch (error) { failed(error) } finally { setBusy(null) }
  }
  const release = async () => {
    if (!selection) return
    setBusy('release'); setNotice(null)
    try { accept(await releaseAppointmentFees(appointmentId, selection.version)); setConfirming(false) } catch (error) { failed(error); setConfirming(false) } finally { setBusy(null) }
  }
  const canRelease = editable && !dirty && Boolean(selection?.items.length) && !state.releaseRequiresReview

  const problemText = (index: number) => {
    const problem = check.problems[index], entry = byCode.get(rows[index].code)
    if (!problem) return null
    const maximum = entry ? factorText(entry.maximum, locale) : '', threshold = entry ? factorText(entry.threshold, locale) : ''
    return t(`problem.${problem}`, { maximum, threshold })
  }

  return <section id={FEES_ANCHOR} className="scroll-mt-24 bg-surface rounded-lg shadow-sm border border-theme" aria-labelledby={heading}>
    <div className="p-6 border-b border-theme">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id={heading} className="m-0 text-lg font-semibold text-ink">{t('title')}</h3>
        {selection && <PortalBadge tone={released ? 'success' : 'neutral'}>{t(`status.${STATUS_KEY[selection.status]}`)}</PortalBadge>}
      </div>
      <p className="mt-1 text-sm text-muted">{t('intro')}</p>
      {!catalog.reviewed && <p className="mt-3 rounded-lg border border-theme bg-surface-subtle p-3 text-sm text-ink">
        {t('draftCatalog')}{state.releaseRequiresReview ? ` ${t('releaseNeedsReview')}` : ''}
      </p>}
    </div>
    <div className="p-6">
      {!state.eligible && state.reason && <p className="m-0 text-sm text-ink">{t(`reason.${REASON_KEY[state.reason]}`)}</p>}

      {(released || (!state.eligible && selection)) && selection && <>
        <ul className="mt-0 grid gap-2 p-0" style={{ listStyle: 'none' }}>
          {selection.items.map(item => <li key={item.code} className="flex flex-wrap items-baseline justify-between gap-3 rounded-lg border border-theme p-3">
            <span className="min-w-0 flex-1" style={{ minWidth: 'min(100%, 220px)' }}>
              <span className="font-semibold text-ink">GOÄ {item.code}</span>{item.labelDe && <> · <span lang="de" className="text-ink">{item.labelDe}</span></>}
              <span className="block text-sm text-muted">{t('factor')}: {factorText(item.factor, locale)}{item.justification ? ` · ${item.justification}` : ''}</span>
            </span>
            <span className="font-semibold text-ink">{money(item.amountCents)}</span>
          </li>)}
        </ul>
        <p className="mt-3 mb-0 flex justify-between font-semibold text-ink"><span>{t('total')}</span><span>{money(selection.totalCents)}</span></p>
        {releasedDay && !Number.isNaN(releasedDay.getTime()) && <p className="mt-2 mb-0 text-sm text-muted">{t('releasedOn', { date: releasedDay.toLocaleDateString(tag, { day: 'numeric', month: 'short', year: 'numeric' }) })}</p>}
      </>}

      {editable && <form noValidate className="grid gap-4" onSubmit={event => { event.preventDefault(); void save() }}>
        {rows.length === 0 && <p className="m-0 text-sm text-muted">{t('empty')}</p>}
        {rows.length > 0 && <ul className="m-0 grid gap-3 p-0" style={{ listStyle: 'none' }}>
          {rows.map((row, index) => {
            const entry = byCode.get(row.code), factor = hundredths(row.factor), value = amount(row)
            const base = `${id}-row-${index}`, problem = checked ? problemText(index) : null
            const problemKind = checked ? check.problems[index] : null
            const needsReason = Boolean(entry && factor !== null && factor > entry.threshold) || Boolean(row.justification)
            return <li key={index} className="grid gap-3 rounded-lg border border-theme p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
              <div className="min-w-0">
                <label htmlFor={`${base}-code`} className="block text-sm font-semibold text-ink">{t('code')}</label>
                <select id={`${base}-code`} value={row.code} onChange={event => change(index, { code: event.target.value })}
                  aria-invalid={problemKind === 'unknown' || problemKind === 'duplicate'} aria-describedby={problem ? `${base}-problem` : undefined}
                  className="mt-2 w-full rounded-lg border border-theme bg-surface p-3 text-sm text-ink">
                  <option value="">{t('chooseCode')}</option>
                  {catalog.codes.map(option => <option key={option.code} value={option.code} lang="de">GOÄ {option.code} · {option.labelDe}</option>)}
                </select>
              </div>
              <div className="min-w-0">
                <label htmlFor={`${base}-factor`} className="block text-sm font-semibold text-ink">{t('factor')}</label>
                <input id={`${base}-factor`} type="text" inputMode="decimal" autoComplete="off" value={row.factor} onChange={event => change(index, { factor: event.target.value })}
                  aria-invalid={problemKind === 'factor'} aria-describedby={[entry ? `${base}-hint` : '', problem ? `${base}-problem` : ''].filter(Boolean).join(' ') || undefined}
                  className="mt-2 w-full rounded-lg border border-theme bg-surface p-3 text-sm text-ink" />
                {entry && <p id={`${base}-hint`} className="mt-1 mb-0 text-xs text-muted">{t('factorHint', { maximum: factorText(entry.maximum, locale), threshold: factorText(entry.threshold, locale) })}</p>}
              </div>
              <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
                <p className="m-0 text-sm text-ink"><span className="sr-only">{t('amount')}: </span><span className="font-semibold">{value === null ? '–' : money(value)}</span></p>
                <button type="button" className="clinical-action" onClick={() => remove(index)}>{row.code ? t('remove', { code: row.code }) : t('removeRow')}</button>
              </div>
              {needsReason && <div className="sm:col-span-3">
                <label htmlFor={`${base}-reason`} className="block text-sm font-semibold text-ink">{t('justification')}</label>
                <textarea id={`${base}-reason`} rows={2} maxLength={MAX_JUSTIFICATION} value={row.justification} onChange={event => change(index, { justification: event.target.value })}
                  aria-invalid={problemKind === 'justification' || problemKind === 'tooLong'} aria-describedby={problem ? `${base}-problem` : undefined}
                  className="mt-2 w-full rounded-lg border border-theme bg-surface p-3 text-sm text-ink" />
              </div>}
              {problem && <p id={`${base}-problem`} className="m-0 text-sm font-semibold sm:col-span-3" style={{ color: 'var(--danger)' }}>{problem}</p>}
            </li>
          })}
        </ul>}
        <div><button type="button" className="clinical-action" onClick={add} disabled={rows.length >= MAX_FEE_ITEMS}>{t('add')}</button></div>
        {checked && rows.length > MAX_FEE_ITEMS && <p role="alert" className="m-0 text-sm font-semibold" style={{ color: 'var(--danger)' }}>{t('tooMany', { max: MAX_FEE_ITEMS })}</p>}
        {checked && check.conflict && <p role="alert" className="m-0 text-sm font-semibold" style={{ color: 'var(--danger)' }}>{t('conflict', { first: check.conflict[0], second: check.conflict[1] })}</p>}
        <p className="m-0 flex justify-between border-t border-theme pt-3 font-semibold text-ink"><span>{t('total')}</span><span>{money(draftTotal)}</span></p>
        {notice?.kind === 'saved' && <p role="status" className="m-0 text-sm font-semibold text-ink">{t('saved')}</p>}
        {notice?.kind === 'error' && <div role="alert" className="rounded-lg border border-theme bg-surface-subtle p-3 text-sm text-ink">
          <p className="m-0">{notice.text}</p>
          {notice.stale && <PortalButton type="button" className="mt-3" onClick={reload}>{t('reload')}</PortalButton>}
        </div>}
        {confirming ? <div role="group" aria-labelledby={`${id}-confirm`} className="grid gap-3 rounded-lg border border-theme bg-surface-subtle p-4">
          <p id={`${id}-confirm`} className="m-0 text-sm text-ink">{t('releaseConfirm')}</p>
          <div className="flex flex-wrap gap-3">
            <PortalButton type="button" tone="primary" onClick={() => void release()} disabled={busy !== null} aria-busy={busy === 'release'}>{busy === 'release' ? t('releasing') : t('releaseConfirmAction')}</PortalButton>
            <PortalButton type="button" onClick={() => setConfirming(false)} disabled={busy !== null}>{t('cancel')}</PortalButton>
          </div>
        </div> : <div className="flex flex-wrap items-center gap-3">
          <PortalButton type="submit" tone="primary" disabled={busy !== null} aria-busy={busy === 'save'}>{busy === 'save' ? t('saving') : t('save')}</PortalButton>
          {selection && !state.releaseRequiresReview && <PortalButton type="button" onClick={() => setConfirming(true)} disabled={!canRelease || busy !== null}
            aria-describedby={dirty ? `${id}-unsaved` : undefined}>{t('release')}</PortalButton>}
          {dirty && selection && <p id={`${id}-unsaved`} className="m-0 text-sm text-muted">{t('unsaved')}</p>}
        </div>}
      </form>}
      {(editable || released) && <p className="mt-4 mb-0 text-xs text-muted">{t('labelNote')}</p>}
    </div>
  </section>
}
