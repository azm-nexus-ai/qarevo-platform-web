'use client'

import { useTranslations } from 'next-intl'

export function focusValidation(form: Element) {
  const before = document.activeElement
  // Wait for React to render the error state before moving keyboard focus.
  requestAnimationFrame(() => {
    // Never pull focus out of a field the person has already moved to since submitting.
    const now = document.activeElement
    if (now !== before && now instanceof HTMLElement && form.contains(now) && now.matches('input, select, textarea, [contenteditable="true"]')) return
    const target = form.querySelector<HTMLElement>('[aria-invalid="true"]')
      || form.querySelector<HTMLElement>('[data-validation-summary]')
    if (!target) return
    // One scroll, not two: focus() would jump first and the smooth scroll would
    // then keep moving the page under the next click or tap. Visitors who ask
    // for reduced motion get an instant scroll.
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  })
}

export function FieldFeedback({ name, error, hint }: { name: string; error?: string; hint?: string }) {
  return <>
    {hint && <p id={`${name}-hint`} className="field-hint">{hint}</p>}
    {error && <p id={`${name}-error`} className="field-error">{error}</p>}
  </>
}

export function ValidationSummary({ errors }: { errors: Record<string, string | undefined> }) {
  const t = useTranslations('common')
  const messages = [...new Set(Object.values(errors).filter(Boolean))]
  if (!messages.length) return null
  return <div role="alert" tabIndex={-1} data-validation-summary className="validation-summary">
    <strong>{t('validationSummary')}</strong>
    <ul>{messages.map(message => <li key={message}>{message}</li>)}</ul>
  </div>
}
