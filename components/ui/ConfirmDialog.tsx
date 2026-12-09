'use client'

import { useId, type FormEvent, type ReactNode } from 'react'
import { cancelUnlessBusy, useModalDialog } from '@/lib/use-modal-dialog'

type Props = {
  title: string
  /** What happens if the person confirms. */
  children?: ReactNode
  /** Form fields the person fills in before confirming; kept out of the dialog's description. */
  fields?: ReactNode
  confirmLabel: string
  busyLabel?: string
  cancelLabel: string
  tone?: 'primary' | 'danger'
  busy?: boolean
  error?: string
  /** Where focus goes when the control that opened the dialog is gone afterwards. */
  fallbackId?: string
  onConfirm: () => void
  onCancel: () => void
}

/**
 * A modal confirmation in place of window.confirm(): translated, styled for both themes, keeps focus
 * inside, starts on the safe choice, closes with Escape unless a request is running and returns focus
 * to the opener. Render it only while it should be open.
 */
export default function ConfirmDialog({ title, children, fields, confirmLabel, busyLabel, cancelLabel, tone = 'primary', busy = false, error, fallbackId, onConfirm, onCancel }: Props) {
  const dialogRef = useModalDialog(fallbackId)
  const titleId = useId(), textId = useId()
  const submit = (event: FormEvent) => { event.preventDefault(); if (!busy) onConfirm() }
  return <dialog ref={dialogRef} onCancel={cancelUnlessBusy(busy, onCancel)} aria-labelledby={titleId} aria-describedby={children ? textId : undefined}
    className='m-auto w-[min(480px,calc(100%-24px))] rounded-3xl border border-theme bg-surface p-6 text-ink backdrop:bg-black/50'>
    <form noValidate aria-busy={busy} onSubmit={submit}>
      <h2 id={titleId} className='m-0 text-xl font-semibold [overflow-wrap:anywhere]'>{title}</h2>
      {children && <div id={textId} className='mt-3 text-sm leading-relaxed text-secondary'>{children}</div>}
      {fields && <div className='mt-4'>{fields}</div>}
      {error && <p role='alert' className='m-0 mt-4 text-[var(--danger)]'>{error}</p>}
      <div className='mt-5 flex flex-wrap justify-end gap-3'>
        <button type='button' className='q-button' disabled={busy} onClick={onCancel} autoFocus>{cancelLabel}</button>
        <button type='submit' className={`q-button ${tone === 'danger' ? 'q-button-danger' : 'q-button-primary'}`} disabled={busy}>
          {busy && busyLabel ? busyLabel : confirmLabel}
        </button>
      </div>
    </form>
  </dialog>
}
