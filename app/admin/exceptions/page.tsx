'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE } from '@/i18n/locale'
import {
  assignException, clearPortalSession, closeException, getAdminExceptions, getAdminUsers, getApiErrorDetail, getExceptionStats,
  isAdmin, isAuthError, readSessionMarker, resolveException, type AdminException, type AdminExceptionStats, type AdminUser,
} from '@/lib/api'
import {
  EXCEPTION_SEVERITIES, EXCEPTION_STATUSES, countFor, exceptionActions, exceptionKey, exceptionSeverity, exceptionStatus, resolutionNotes,
  type ExceptionSeverity, type ExceptionStatus,
} from '@/lib/admin-exceptions'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

const card = 'grid min-w-0 gap-3 rounded-2xl border border-theme bg-surface p-4 shadow-sm sm:p-5'
const select = 'mt-1.5 block min-h-11 w-full rounded-xl border border-theme bg-surface px-3 text-ink'
const DIALOG = 'm-auto w-[min(480px,calc(100%-24px))] rounded-3xl border border-theme bg-surface p-6 text-ink backdrop:bg-black/50'
const TONE: Record<ExceptionSeverity | ExceptionStatus, string> = {
  CRITICAL: 'border-[color-mix(in_srgb,var(--danger)_55%,transparent)] text-[var(--danger)]',
  HIGH: 'border-[color-mix(in_srgb,var(--warning)_60%,transparent)] text-[var(--warning)]',
  MEDIUM: 'border-theme text-ink',
  LOW: 'border-theme text-muted',
  PENDING: 'border-[color-mix(in_srgb,var(--danger)_55%,transparent)] text-[var(--danger)]',
  IN_PROGRESS: 'border-[color-mix(in_srgb,var(--warning)_60%,transparent)] text-[var(--warning)]',
  RESOLVED: 'border-[color-mix(in_srgb,var(--success)_55%,transparent)] text-[var(--success)]',
  CLOSED: 'border-theme text-muted',
}

type Dialog = { kind: 'assign' | 'resolve' | 'close'; exception: AdminException }
type Loaded = { stats: AdminExceptionStats; exceptions: AdminException[]; total: number }

function Badge({ value, label }: { value: ExceptionSeverity | ExceptionStatus | null; label: string }) {
  return <span className={`inline-flex min-h-7 items-center rounded-full border px-2.5 text-xs font-bold ${value ? TONE[value] : 'border-theme text-muted'}`}>{label}</span>
}

export default function AdminExceptionsPage() {
  const t = useTranslations('adminExceptions'), locale = useLocale()
  const router = useRouter()
  const [filters, setFilters] = useState({ status: '', severity: '', type: '' })
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [admins, setAdmins] = useState<{ list: AdminUser[]; currentId: string } | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState('')

  const leave = useCallback(() => { clearPortalSession(); router.replace('/auth/admin/login') }, [router])

  useEffect(() => {
    if (!readSessionMarker() || !isAdmin()) { leave(); return }
    let active = true
    Promise.all([getExceptionStats(), getAdminExceptions(filters.status, filters.severity, filters.type)]).then(([stats, list]) => {
      if (!stats || typeof stats !== 'object' || !Array.isArray(list?.exceptions)) throw new Error('Unexpected exceptions service response')
      if (active) { setLoaded({ stats, exceptions: list.exceptions, total: typeof list.total === 'number' ? list.total : list.exceptions.length }); setFailed(false) }
    }).catch(error => {
      if (isAuthError(error)) { leave(); return }
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [filters, attempt, leave])

  // Names for assignees and the assignment picker; the page works without them.
  useEffect(() => {
    let active = true
    getAdminUsers(undefined, 'ACTIVE', undefined, 100).then(data => {
      if (active) setAdmins({ list: data.admin_users, currentId: data.current_admin_id })
    }).catch(() => { if (active) setAdmins({ list: [], currentId: '' }) })
    return () => { active = false }
  }, [])

  const names = useMemo(() => new Map((admins?.list ?? []).map(admin => [admin.user_id, admin.full_name || admin.email])), [admins])
  const types = useMemo(() => Object.keys(loaded?.stats.by_type ?? {}).sort(), [loaded])
  const when = (iso?: string | null) => {
    if (!iso) return ''
    const date = new Date(iso)
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE })
  }
  const statusLabel = (value: unknown) => { const status = exceptionStatus(value); return status ? t(`status.${exceptionKey(status)}`) : t('status.unknown') }
  const severityLabel = (value: unknown) => { const severity = exceptionSeverity(value); return severity ? t(`severity.${exceptionKey(severity)}`) : t('severity.unknown') }
  const assigneeName = (id?: string | null) => (id ? names.get(id) ?? (id === admins?.currentId ? t('you') : t('anotherAdmin')) : '')
  const finished = (message: string) => { setDialog(null); setNotice(message); setAttempt(value => value + 1) }
  const setFilter = (key: keyof typeof filters, value: string) => { setNotice(''); setFilters(current => ({ ...current, [key]: value })) }

  let body: ReactNode
  if (failed) body = <div role='alert' className={card}>
    <p className='m-0 font-semibold'>{t('loadFailed')}</p>
    <div><button type='button' className='q-button' onClick={() => { setFailed(false); setLoaded(null); setAttempt(value => value + 1) }}>{t('tryAgain')}</button></div>
  </div>
  else if (!loaded) body = <LoadingSkeleton label={t('loadingExceptions')} rows={5} />
  else body = <>
    <ul aria-label={t('summary')} className='m-0 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4'>
      {([['open', countFor(loaded.stats.by_status, 'PENDING'), 'PENDING'], ['inProgress', countFor(loaded.stats.by_status, 'IN_PROGRESS'), 'IN_PROGRESS'],
        ['critical', countFor(loaded.stats.by_severity, 'CRITICAL'), 'CRITICAL'], ['high', countFor(loaded.stats.by_severity, 'HIGH'), 'HIGH']] as const).map(([key, count, tone]) =>
        <li key={key} className={card}>
          <span className='text-sm text-muted'>{t(`stats.${key}`)}</span>
          <strong className={`text-2xl ${count > 0 ? TONE[tone].split(' ').pop() : ''}`}>{count}</strong>
        </li>)}
    </ul>
    <div className='grid gap-3 sm:grid-cols-3'>
      <label className='min-w-0 text-sm font-bold'>{t('filterStatus')}
        <select className={select} value={filters.status} onChange={event => setFilter('status', event.target.value)}>
          <option value=''>{t('allStatuses')}</option>
          {EXCEPTION_STATUSES.map(status => <option key={status} value={status}>{t(`status.${exceptionKey(status)}`)}</option>)}
        </select>
      </label>
      <label className='min-w-0 text-sm font-bold'>{t('filterSeverity')}
        <select className={select} value={filters.severity} onChange={event => setFilter('severity', event.target.value)}>
          <option value=''>{t('allSeverities')}</option>
          {EXCEPTION_SEVERITIES.map(severity => <option key={severity} value={severity}>{t(`severity.${exceptionKey(severity)}`)}</option>)}
        </select>
      </label>
      <label className='min-w-0 text-sm font-bold'>{t('filterType')}
        <select className={select} value={filters.type} onChange={event => setFilter('type', event.target.value)}>
          <option value=''>{t('allTypes')}</option>
          {types.map(type => <option key={type} value={type}>{type}</option>)}
        </select>
      </label>
    </div>
    {loaded.exceptions.length === 0 ? <p className={`${card} m-0 text-center text-muted`}>{Object.values(filters).some(Boolean) ? t('noMatch') : t('noExceptions')}</p> :
      <ul aria-label={t('listLabel')} className='m-0 grid list-none gap-3 p-0'>
        {loaded.exceptions.map(exception => {
          const notes = resolutionNotes(exception), assignee = assigneeName(exception.assigned_to), actions = exceptionActions(exception.status)
          const reference = exception.id.slice(-8)
          return <li key={exception.id} className={card}>
            <div className='flex flex-wrap items-center gap-2'>
              <Badge value={exceptionSeverity(exception.severity)} label={severityLabel(exception.severity)} />
              <Badge value={exceptionStatus(exception.status)} label={statusLabel(exception.status)} />
              <span className='text-sm text-muted'>{when(exception.created_at)}</span>
              <span className='ml-auto font-mono text-xs text-muted'>#{reference}</span>
            </div>
            <div className='min-w-0'>
              <h2 className='m-0 font-mono text-base font-semibold [overflow-wrap:anywhere]'>{exception.type}</h2>
              <p className='m-0 mt-1 text-sm text-muted [overflow-wrap:anywhere]'>{t('sourceLine', { source: exception.source, sourceType: exception.source_type })}</p>
              {assignee && <p className='m-0 mt-1 text-sm'>{t('assignedTo', { name: assignee })}</p>}
              {exception.resolved_at && <p className='m-0 mt-1 text-sm text-muted'>{t('resolvedAt', { time: when(exception.resolved_at) })}</p>}
            </div>
            {notes && <div className='rounded-xl border border-theme bg-surface-subtle p-3 text-sm'>
              <p className='m-0 font-semibold'>{t('resolution')}</p>
              <p className='m-0 mt-1 whitespace-pre-line [overflow-wrap:anywhere]'>{notes}</p>
            </div>}
            {actions.length > 0 && <div className='flex flex-wrap justify-end gap-2'>
              {actions.includes('assign') && <button type='button' className='q-button' aria-label={t(exception.assigned_to ? 'reassignNamed' : 'assignNamed', { reference })}
                onClick={() => { setNotice(''); setDialog({ kind: 'assign', exception }) }}>{exception.assigned_to ? t('reassign') : t('assign')}</button>}
              {actions.includes('resolve') && <button type='button' className='q-button q-button-primary' aria-label={t('resolveNamed', { reference })}
                onClick={() => { setNotice(''); setDialog({ kind: 'resolve', exception }) }}>{t('resolve')}</button>}
              {actions.includes('close') && <button type='button' className='q-button' aria-label={t('closeNamed', { reference })}
                onClick={() => { setNotice(''); setDialog({ kind: 'close', exception }) }}>{t('close')}</button>}
            </div>}
          </li>
        })}
      </ul>}
    {loaded.total > loaded.exceptions.length && <p className='m-0 text-sm text-muted'>{t('showingFirst', { shown: loaded.exceptions.length, total: loaded.total })}</p>}
  </>

  return <div className='grid min-w-0 gap-6 text-ink'>
    <header className='min-w-0'>
      <h1 className='m-0 text-[clamp(1.5rem,3vw,1.85rem)] font-extrabold tracking-tight [overflow-wrap:anywhere]'>{t('title')}</h1>
      <p className='m-0 mt-1.5 max-w-[64ch] leading-relaxed text-secondary'>{t('intro')}</p>
    </header>
    <p role='status' className={notice ? 'm-0 font-semibold text-[var(--success)]' : 'sr-only'}>{notice}</p>
    {body}
    {dialog?.kind === 'assign' && <AssignDialog exception={dialog.exception} admins={admins} onClose={() => setDialog(null)}
      onDone={name => finished(t('assigned', { name }))} />}
    {dialog?.kind === 'resolve' && <ResolveDialog exception={dialog.exception} onClose={() => setDialog(null)} onDone={() => finished(t('resolvedNotice'))} />}
    {dialog?.kind === 'close' && <CloseDialog exception={dialog.exception} onClose={() => setDialog(null)} onDone={() => finished(t('closedNotice'))} />}
  </div>
}

/** Native modal dialog: focus stays inside, Escape closes unless busy, focus returns to the opener. */
function useModalDialog() {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current, opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element?.showModal()
    return () => { element?.close(); if (opener?.isConnected) opener.focus() }
  }, [])
  return dialog
}
const cancelUnlessBusy = (busy: boolean, onClose: () => void) => (event: React.SyntheticEvent) => { event.preventDefault(); if (!busy) onClose() }

function useAction(fallback: string) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setError('')
    try { await action() } catch (failure) { setError(getApiErrorDetail(failure) || fallback) } finally { setBusy(false) }
  }
  return { busy, error, run }
}

function DialogFrame({ id, title, busy, error, onClose, onSubmit, submit, submitClass, children }: {
  id: string; title: string; busy: boolean; error: string; onClose: () => void; onSubmit: () => void; submit: string; submitClass: string; children: ReactNode
}) {
  const t = useTranslations('adminExceptions')
  const dialogRef = useModalDialog()
  return <dialog ref={dialogRef} onCancel={cancelUnlessBusy(busy, onClose)} aria-labelledby={`${id}-title`} className={DIALOG}>
    <form noValidate aria-busy={busy} onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit() }}>
      <h2 id={`${id}-title`} className='m-0 text-xl font-semibold'>{title}</h2>
      {children}
      {error && <p role='alert' className='m-0 mt-3 text-[var(--danger)]'>{error}</p>}
      <div className='mt-5 flex flex-wrap gap-3'>
        <button type='button' className='q-button' disabled={busy} onClick={onClose}>{t('cancel')}</button>
        <button type='submit' className={submitClass} disabled={busy}>{submit}</button>
      </div>
    </form>
  </dialog>
}

function AssignDialog({ exception, admins, onClose, onDone }: {
  exception: AdminException; admins: { list: AdminUser[]; currentId: string } | null; onClose: () => void; onDone: (name: string) => void
}) {
  const t = useTranslations('adminExceptions')
  const action = useAction(t('assignFailed'))
  const options = admins?.list ?? []
  const [choice, setChoice] = useState(() => exception.assigned_to && options.some(admin => admin.user_id === exception.assigned_to)
    ? exception.assigned_to : options.some(admin => admin.user_id === admins?.currentId) ? admins!.currentId : options[0]?.user_id ?? '')
  const [missing, setMissing] = useState(false)
  const chosen = options.find(admin => admin.user_id === choice)
  return <DialogFrame id='assign' title={t('assignTitle', { reference: exception.id.slice(-8) })} busy={action.busy} error={action.error} onClose={onClose}
    submit={action.busy ? t('assigning') : t('assignConfirm')} submitClass='q-button q-button-primary'
    onSubmit={() => {
      if (!choice) { setMissing(true); return }
      void action.run(async () => { await assignException(exception.id, choice); onDone(chosen?.full_name || chosen?.email || t('anotherAdmin')) })
    }}>
    <p className='m-0 mt-3 text-sm text-muted'>{t('assignText')}</p>
    {admins === null ? <p role='status' className='m-0 mt-4'>{t('loadingAdmins')}</p> : options.length === 0 ? <p role='alert' className='m-0 mt-4 text-[var(--danger)]'>{t('noAdmins')}</p> :
      <label className='mt-4 block text-sm font-bold'>{t('assignee')}
        <select className={select} value={choice} aria-invalid={missing || undefined} onChange={event => { setChoice(event.target.value); setMissing(false) }}>
          {options.map(admin => <option key={admin.user_id} value={admin.user_id}>{admin.user_id === admins.currentId ? t('meOption', { name: admin.full_name || admin.email }) : admin.full_name || admin.email}</option>)}
        </select>
      </label>}
  </DialogFrame>
}

function ResolveDialog({ exception, onClose, onDone }: { exception: AdminException; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('adminExceptions')
  const action = useAction(t('resolveFailed'))
  const [notes, setNotes] = useState('')
  const [missing, setMissing] = useState(false)
  return <DialogFrame id='resolve' title={t('resolveTitle', { reference: exception.id.slice(-8) })} busy={action.busy} error={action.error} onClose={onClose}
    submit={action.busy ? t('resolving') : t('resolveConfirm')} submitClass='q-button q-button-primary'
    onSubmit={() => {
      if (!notes.trim()) { setMissing(true); document.getElementById('resolution-notes')?.focus(); return }
      void action.run(async () => { await resolveException(exception.id, notes.trim()); onDone() })
    }}>
    <label htmlFor='resolution-notes' className='mt-4 block text-sm font-bold'>{t('notesLabel')}</label>
    <p id='resolution-notes-hint' className='m-0 mt-1 text-sm text-muted'>{t('notesHint')}</p>
    <textarea id='resolution-notes' value={notes} maxLength={1000} onChange={event => { setNotes(event.target.value); setMissing(false) }}
      aria-invalid={missing || undefined} aria-describedby={missing ? 'resolution-notes-hint resolution-notes-error' : 'resolution-notes-hint'}
      className='mt-2 min-h-28 w-full rounded-xl border border-theme bg-surface-subtle p-3' />
    {missing && <p id='resolution-notes-error' className='m-0 mt-1 text-sm text-[var(--danger)]'>{t('notesRequired')}</p>}
  </DialogFrame>
}

function CloseDialog({ exception, onClose, onDone }: { exception: AdminException; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('adminExceptions')
  const action = useAction(t('closeFailed'))
  return <DialogFrame id='close' title={t('closeTitle', { reference: exception.id.slice(-8) })} busy={action.busy} error={action.error} onClose={onClose}
    submit={action.busy ? t('closing') : t('closeConfirm')} submitClass='q-button q-button-primary'
    onSubmit={() => void action.run(async () => { await closeException(exception.id); onDone() })}>
    <p className='m-0 mt-3'>{t('closeText')}</p>
  </DialogFrame>
}
