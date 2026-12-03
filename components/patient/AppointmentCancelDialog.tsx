'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { getApiErrorDetail } from '@/lib/api'

type Props = {
  /** One line naming the appointment, e.g. "Dr Synthetic · 10 July · 09:00". */
  summary: string
  onClose: () => void
  /** Cancels the appointment; a rejection keeps the dialog open with the reason. */
  onConfirm: (reason: string) => Promise<void>
}

/** Asks before cancelling an appointment, with an optional reason. Shared by the list and the appointment page. */
export default function AppointmentCancelDialog({ summary, onClose, onConfirm }: Props) {
  const t = useTranslations('patientAppointments')
  const dialog = useRef<HTMLDialogElement>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current, opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element?.showModal()
    // The dialog leaves the page when it closes, so hand focus back to whatever opened it.
    return () => { element?.close(); if (opener?.isConnected) opener.focus() }
  }, [])
  async function confirm(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await onConfirm(reason.trim() || t('defaultCancelReason')) }
    catch (failure) { setError(getApiErrorDetail(failure) || t('cancelFailed')) }
    finally { setBusy(false) }
  }
  return <dialog ref={dialog} onCancel={event => { if (busy) event.preventDefault(); else onClose() }}
    aria-labelledby="cancel-appointment-title" className="qarevo-cancel-dialog">
    <style>{`.qarevo-cancel-dialog { margin: auto; width: min(460px, calc(100% - 24px)); padding: 28px; border: 1px solid var(--border); border-radius: 24px; background: var(--surface); color: var(--ink); } .qarevo-cancel-dialog::backdrop { background: #061b2abb; backdrop-filter: blur(4px); }`}</style>
    <form onSubmit={confirm} aria-busy={busy}>
      <h2 id="cancel-appointment-title" className="text-xl font-semibold">{t('cancelAppointment2')}</h2>
      <p className="mt-3 text-muted">{summary}</p>
      <label htmlFor="cancel-reason" className="mt-5 block font-medium">{t('reasonForCancellationOptional')}</label>
      <textarea id="cancel-reason" maxLength={500} value={reason} onChange={event => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-xl border border-theme bg-surface-subtle p-3" />
      {error && <p role="alert" className="mt-3 text-red-700 dark:text-red-300">{error}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={onClose} className="min-h-11 rounded-xl border border-theme px-4">{t('keepAppointment')}</button>
        <button type="submit" disabled={busy} className="min-h-11 rounded-xl border border-theme px-4 font-semibold text-red-700 dark:text-red-300">{busy ? t('cancelling') : t('confirmCancel')}</button>
      </div>
    </form>
  </dialog>
}
