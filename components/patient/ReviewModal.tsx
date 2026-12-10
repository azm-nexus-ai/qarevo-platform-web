'use client'

import { useId, useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { ICONS } from '@/constants/icons'
import Ico from '@/components/ui/Ico'
import { useModalDialog } from '@/lib/use-modal-dialog'

export const REVIEW_COMMENT_MAX = 2000

type ReviewModalProps = {
  onClose: () => void
  /** Resolves when the review is saved; rejects with the message to show in the dialog. */
  onSubmit: (rating: number, comment: string) => Promise<void>
  physicianName: string
}

const STARS = [1, 2, 3, 4, 5] as const

/**
 * Rate a completed visit. The stars are a radio group, so arrow keys move the rating; a failed
 * submission keeps the dialog, the rating and the text, and says why in the dialog.
 */
export default function ReviewModal({ onClose, onSubmit, physicianName }: ReviewModalProps) {
  const t = useTranslations('reviewModal')
  const dialog = useModalDialog()
  const id = useId()
  const [rating, setRating] = useState(0)
  const [hover, setHover] = useState(0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const verdict = [t('poor'), t('fair'), t('good'), t('veryGood'), t('excellent')]

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (rating === 0) { setError(t('chooseRating')); return }
    setBusy(true)
    setError('')
    try {
      await onSubmit(rating, comment.trim())
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : t('submitFailed'))
      setBusy(false)
    }
  }

  return <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-doctor`} className='qarevo-review-dialog'
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <style>{`
      .qarevo-review-dialog { margin: auto; width: min(480px, calc(100% - 24px)); max-height: 90dvh; overflow: auto; padding: clamp(20px, 4vw, 28px); border-radius: 24px; border: 1px solid var(--border); background: var(--surface); color: var(--ink); box-shadow: 0 24px 80px #0003; }
      .qarevo-review-dialog::backdrop { background: #061b2abb; backdrop-filter: blur(4px); }
      .qarevo-review-stars { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; padding: 0; border: 0; }
      .qarevo-review-stars legend, .qarevo-review-label { display: block; margin-bottom: 10px; font-size: 13px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; color: var(--muted, #5b6b78); }
      .qarevo-review-star { position: relative; display: inline-grid; place-items: center; width: 44px; height: 44px; border-radius: 10px; cursor: pointer; }
      .qarevo-review-star input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
      .qarevo-review-star:has(input:focus-visible) { outline: 3px solid var(--focus-ring, #1a73e8); outline-offset: 2px; }
      .qarevo-review-dialog textarea { width: 100%; min-height: 112px; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface-subtle); color: var(--ink); font: inherit; line-height: 1.6; resize: vertical; }
      .qarevo-review-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 24px; }
      .qarevo-review-actions button { min-height: 46px; padding: 0 18px; border-radius: 12px; font-weight: 700; cursor: pointer; }
      .qarevo-review-actions button:disabled { cursor: not-allowed; opacity: .7; }
      .qarevo-review-submit { flex: 1; border: 0; color: #fff; background: linear-gradient(135deg, var(--primary, #20b5df) 0%, var(--primary-end, #348cea) 100%); }
      .qarevo-review-cancel { border: 1px solid var(--border); background: var(--surface-subtle); color: var(--ink); }
    `}</style>
    <form onSubmit={submit} noValidate aria-busy={busy}>
      <div className='flex items-start justify-between gap-4'>
        <div className='min-w-0'>
          <h2 id={`${id}-title`} className='text-xl font-extrabold tracking-tight'>{t('writeAReview2')}</h2>
          <p id={`${id}-doctor`} className='mt-1 text-sm text-muted'>{physicianName}</p>
        </div>
        <button type='button' onClick={onClose} disabled={busy} aria-label={t('close')}
          className='min-h-11 min-w-11 rounded-lg border border-[var(--border)] text-base leading-none'>✕</button>
      </div>

      <fieldset className='qarevo-review-stars mt-6' onMouseLeave={() => setHover(0)}>
        <legend>{t('yourRating')}</legend>
        {STARS.map(star => <label key={star} className='qarevo-review-star' onMouseEnter={() => setHover(star)}>
          <input type='radio' name={`${id}-rating`} value={star} checked={rating === star} disabled={busy}
            aria-label={t('stars', { count: star })} onChange={() => { setRating(star); setError('') }} />
          <Ico p={ICONS.star} size={28} sw={1.8} color={(hover || rating) >= star ? '#FFB800' : 'rgba(4,53,77,0.28)'} />
        </label>)}
      </fieldset>
      <p className='mt-2 min-h-5 text-sm font-semibold text-[var(--link,#0b6aa2)]' aria-live='polite'>{rating ? verdict[rating - 1] : ''}</p>

      <label htmlFor={`${id}-comment`} className='qarevo-review-label mt-5'>{t('yourReviewOptional')}</label>
      <textarea id={`${id}-comment`} value={comment} maxLength={REVIEW_COMMENT_MAX} disabled={busy} rows={4}
        aria-describedby={`${id}-count`} placeholder={t('shareYourExperienceWithThis')} onChange={event => setComment(event.target.value)} />
      <p id={`${id}-count`} className='mt-1 text-right text-xs text-muted'>{t('characters', { count: comment.length, max: REVIEW_COMMENT_MAX })}</p>

      {error && <p role='alert' className='mt-4 text-[var(--danger)]'>{error}</p>}
      <div className='qarevo-review-actions'>
        <button type='submit' className='qarevo-review-submit' disabled={busy}>{busy ? t('submitting') : t('submitReview')}</button>
        <button type='button' className='qarevo-review-cancel' onClick={onClose} disabled={busy}>{t('cancel')}</button>
      </div>
    </form>
  </dialog>
}
