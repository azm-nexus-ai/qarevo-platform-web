'use client'

import { useEffect, useRef, type SyntheticEvent } from 'react'

/**
 * Opens a native <dialog> as a modal when the component mounts. On unmount it
 * closes the dialog and returns focus to the control that opened it, or, when
 * that control is gone (for example after deleting the item it belonged to), to
 * the element with `fallbackId`.
 */
export function useModalDialog(fallbackId?: string) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element?.showModal()
    return () => {
      element?.close()
      const target = opener?.isConnected ? opener : fallbackId ? document.getElementById(fallbackId) : null
      target?.focus()
    }
  }, [fallbackId])
  return dialog
}

/** Escape closes the dialog unless a request is still running. */
export const cancelUnlessBusy = (busy: boolean, onClose: () => void) => (event: SyntheticEvent) => {
  event.preventDefault()
  if (!busy) onClose()
}
