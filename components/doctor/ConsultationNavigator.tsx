'use client'

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { apiGet } from '@/lib/api'
import { queuePath, queuePosition, readShortcutsEnabled, shortcutAction, SHORTCUTS, subscribeShortcutPreference, writeShortcutsEnabled, type QueueNeighbour, type QueuePosition, type ShortcutAction } from '@/lib/doctor-queue'

const REFRESH_MS = 60_000
const editable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('input, textarea, select, [contenteditable="true"]')))

/**
 * Moving between the day's patients without going back to the list: previous, next and the
 * patient waiting longest, plus single-key shortcuts (N, P, W, V, D; ? lists them) that can be
 * switched off on the device. Navigation goes through the router, so unsaved documentation still
 * asks before leaving.
 */
export default function ConsultationNavigator({ consultationId, onJoinVideo, documentationId }: { consultationId: string; onJoinVideo: (() => void) | null; documentationId: string }) {
  const t = useTranslations('doctorConsultation.navigator')
  const locale = useLocale().startsWith('de') ? 'de-DE' : 'en-GB'
  const router = useRouter(), id = useId(), dialog = useRef<HTMLDialogElement>(null)
  const [queue, setQueue] = useState<{ for: string; data: QueuePosition | null; failed: boolean } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const enabled = useSyncExternalStore(subscribeShortcutPreference, readShortcutsEnabled, () => true), [helpOpen, setHelpOpen] = useState(false)
  const position = queue?.for === consultationId ? queue.data : null
  const failed = queue?.for === consultationId && queue.failed

  useEffect(() => {
    let current = true
    const load = (quiet: boolean) => apiGet<unknown>(queuePath(consultationId))
      .then(raw => { if (current) { const data = queuePosition(raw, consultationId); setQueue(previous => quiet && !data && previous?.data ? previous : { for: consultationId, data, failed: !data }) } })
      .catch(() => { if (current && !quiet) setQueue({ for: consultationId, data: null, failed: true }) })
    void load(false)
    // Arrivals change who is waiting longest: re-read quietly while the tab is visible.
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(true) }, REFRESH_MS)
    return () => { current = false; window.clearInterval(timer) }
  }, [consultationId, attempt])

  const open = useCallback((neighbour: QueueNeighbour | null) => { if (neighbour) router.push(`/doctor/workspace/${encodeURIComponent(neighbour.id)}`) }, [router])
  const stopWaiting = useRef<() => void>(() => {})
  useEffect(() => () => stopWaiting.current(), [])
  const focusDocumentation = useCallback(() => {
    stopWaiting.current()
    const find = () => {
      const region = document.getElementById(documentationId)
      return region?.querySelector<HTMLElement>('select:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type=hidden])') ?? null
    }
    const place = (target: HTMLElement) => {
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
    const field = find()
    if (field) { place(field); return }
    // Right after moving to another patient the documentation is still loading: focus it once it
    // appears, unless the person has moved on to something else in the meantime.
    const before = document.activeElement
    const observer = new MutationObserver(() => {
      const active = document.activeElement
      if (active && active !== document.body && active !== before && active.isConnected) { stop(); return }
      const ready = find()
      if (ready) { stop(); place(ready) }
    })
    const timer = window.setTimeout(() => stop(), 5_000)
    function stop() { observer.disconnect(); window.clearTimeout(timer); stopWaiting.current = () => {} }
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] })
    stopWaiting.current = stop
  }, [documentationId])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (helpOpen && !element.open) element.showModal()
    if (!helpOpen && element.open) element.close()
  }, [helpOpen])

  useEffect(() => {
    if (!enabled) return
    const run: Record<ShortcutAction, () => void> = {
      next: () => open(position?.next ?? null), previous: () => open(position?.previous ?? null), waiting: () => open(position?.nextWaiting ?? null),
      video: () => onJoinVideo?.(), documentation: focusDocumentation, help: () => setHelpOpen(true),
    }
    const handle = (event: KeyboardEvent) => {
      // Another dialog (for example "unsaved changes") has the keyboard.
      if (document.querySelector('dialog[open]')) return
      const action = shortcutAction({ key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, isComposing: event.isComposing,
        repeat: event.repeat, defaultPrevented: event.defaultPrevented, editable: editable(event.target) })
      if (!action) return
      event.preventDefault(); run[action]()
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [enabled, position, open, onJoinVideo, focusDocumentation])

  const time = (value: string | null) => value && position ? new Date(value).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: position.timezone }) : ''
  const day = position ? new Date(`${position.day}T12:00:00Z`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : ''
  const key = (letter: string) => enabled ? <kbd aria-hidden='true' className='consultation-nav-key'>{letter}</kbd> : null
  const describe = (neighbour: QueueNeighbour) => [neighbour.patientName, neighbour.queueState === 'WAITING' ? t('inWaitingRoom') : time(neighbour.scheduledTime)].filter(Boolean).join(' · ')
  const descriptions: Record<ShortcutAction, string> = { next: t('help.next'), previous: t('help.previous'), waiting: t('help.waiting'), video: t('help.video'), documentation: t('help.documentation'), help: t('help.help') }

  return <>
    <style>{`.consultation-nav-key{display:inline-grid;place-items:center;min-width:22px;height:22px;padding:0 6px;border:1px solid var(--border);border-bottom-width:2px;border-radius:6px;background:var(--surface-subtle);color:var(--text-secondary);font:600 12px/1 var(--font-mono,ui-monospace,monospace)}
      @media (hover:none){.consultation-nav-key{display:none}}
      .consultation-nav-person{display:block;max-width:22ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:500;color:var(--text-secondary)}
      @media (max-width:520px){.consultation-nav-person{max-width:100%}}`}</style>
    <nav aria-labelledby={`${id}-title`} className='flex min-w-0 flex-col gap-3 rounded-2xl border border-theme bg-surface p-4 sm:flex-row sm:items-center sm:justify-between'>
      <div className='min-w-0'>
        <h2 id={`${id}-title`} className='text-sm font-semibold text-ink'>{position ? t('position', { position: position.position, total: position.total }) : t('title')}</h2>
        <p className='mt-0.5 text-sm text-secondary' aria-live='polite'>
          {position ? <>{day}{position.waitingCount > 0 && <> · <span className='inline-flex items-center gap-1.5 font-semibold text-link'><span aria-hidden className='h-2 w-2 rounded-full bg-emerald-500' />{t('waiting', { count: position.waitingCount })}</span></>}</>
            : failed ? <>{t('unavailable')} <button type='button' className='font-semibold text-link underline' onClick={() => setAttempt(value => value + 1)}>{t('retry')}</button></> : t('loading')}
        </p>
      </div>
      <div className='clinical-actions'>
        <button type='button' className='clinical-action' disabled={!position?.previous} onClick={() => open(position?.previous ?? null)} aria-label={position?.previous ? t('previousLabel', { patient: describe(position.previous) }) : undefined}>
          <span aria-hidden>←</span><span className='min-w-0 text-left'>{t('previous')}{position?.previous && <span className='consultation-nav-person'>{describe(position.previous)}</span>}</span>{key('P')}
        </button>
        <button type='button' className='clinical-action' disabled={!position?.next} onClick={() => open(position?.next ?? null)} aria-label={position?.next ? t('nextLabel', { patient: describe(position.next) }) : undefined}>
          <span className='min-w-0 text-left'>{t('next')}{position?.next && <span className='consultation-nav-person'>{describe(position.next)}</span>}</span><span aria-hidden>→</span>{key('N')}
        </button>
        {position?.nextWaiting && <button type='button' className='clinical-action clinical-action--primary' onClick={() => open(position.nextWaiting)}
          aria-label={t('waitingLongestLabel', { patient: position.nextWaiting.patientName, minutes: position.nextWaiting.waitingMinutes ?? 0 })}>
          <span className='min-w-0 text-left'>{t('waitingLongest')}<span className='consultation-nav-person' style={{ color: 'inherit', opacity: 0.85 }}>{position.nextWaiting.patientName} · {t('minutes', { minutes: position.nextWaiting.waitingMinutes ?? 0 })}</span></span>{key('W')}
        </button>}
        <button type='button' className='clinical-action' aria-haspopup='dialog' onClick={() => setHelpOpen(true)}>{t('shortcuts')}{key('?')}</button>
      </div>
    </nav>
    <dialog ref={dialog} aria-labelledby={`${id}-help-title`} onClose={() => setHelpOpen(false)} onCancel={() => setHelpOpen(false)}
      className='w-[min(460px,calc(100vw-24px))] rounded-2xl border border-theme bg-surface p-6 text-ink shadow-xl'>
      <h2 id={`${id}-help-title`} className='text-lg font-semibold'>{t('help.title')}</h2>
      <p className='mt-2 text-sm leading-6 text-secondary'>{t('help.intro')}</p>
      <dl className='mt-4 grid gap-2 text-sm'>
        {SHORTCUTS.map(shortcut => <div key={shortcut.key} className='flex items-center justify-between gap-4 border-b border-theme pb-2'><dt>{descriptions[shortcut.action]}</dt><dd><kbd className='consultation-nav-key' style={{ display: 'inline-grid' }}>{shortcut.key.toUpperCase()}</kbd></dd></div>)}
        <div className='flex items-center justify-between gap-4 pb-2'><dt>{t('help.save')}</dt><dd><kbd className='consultation-nav-key' style={{ display: 'inline-grid' }}>{t('help.saveKeys')}</kbd></dd></div>
      </dl>
      <label className='mt-4 flex items-start gap-3 text-sm leading-6'>
        <input type='checkbox' className='mt-1 h-4 w-4 shrink-0' checked={enabled} onChange={event => writeShortcutsEnabled(event.target.checked)} />
        <span>{t('help.toggle')}<span className='block text-secondary'>{t('help.toggleHint')}</span></span>
      </label>
      <div className='mt-5 flex justify-end'><button type='button' className='clinical-action clinical-action--primary' onClick={() => setHelpOpen(false)}>{t('help.close')}</button></div>
    </dialog>
  </>
}
