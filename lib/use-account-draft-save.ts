'use client'

import { useEffect, useState } from 'react'
import type { createAccountDraftStorage } from './account-storage'

type DraftStorage = ReturnType<typeof createAccountDraftStorage>
type SaveResult<T> = {
  storage: DraftStorage
  key: string
  form: T
  message: 'draftSaved' | 'autosaveFailed'
}

export function useAccountDraftSave<T extends object>(storage: DraftStorage, key: string, form: T, ready: boolean) {
  const [result, setResult] = useState<SaveResult<T> | null>(null)

  useEffect(() => {
    if (!ready) return
    let dismiss: number | undefined
    const save = window.setTimeout(() => {
      try {
        storage.setItem(key, JSON.stringify(form))
        setResult({ storage, key, form, message: 'draftSaved' })
        dismiss = window.setTimeout(() => setResult(null), 1400)
      } catch {
        setResult({ storage, key, form, message: 'autosaveFailed' })
      }
    }, 320)
    return () => {
      window.clearTimeout(save)
      window.clearTimeout(dismiss)
    }
  }, [storage, key, form, ready])

  // An edit immediately invalidates the previous confirmation, even before effects run.
  if (!ready || result?.storage !== storage || result.key !== key || result.form !== form) return 'draftAutosaves'
  return result.message
}
