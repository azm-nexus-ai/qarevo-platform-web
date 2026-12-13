// The dashboard hands its chosen specialty to the doctor search through this
// tab's storage, never the URL: a specialty describes a health need, and URLs
// reach request logs and browser history (security register HRD-007).

const KEY = 'qarevo.findDoctor.specialty'
// Dashboard menu entries whose search filter has another name.
const ALIASES: Readonly<Record<string, string>> = { Psychiatry: 'Mental Health' }

type SessionStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function tabStorage(): SessionStore | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

export function handOffSpecialty(specialty: string, storage: SessionStore | null = tabStorage()): void {
  if (!storage || !specialty) return
  try {
    storage.setItem(KEY, specialty.slice(0, 80))
  } catch {
    // Without storage the search simply opens unfiltered.
  }
}

/** Read the handed-off specialty once; only a known search filter is returned. */
export function takeHandedOffSpecialty<T extends string>(allowed: readonly T[], storage: SessionStore | null = tabStorage()): T | null {
  if (!storage) return null
  try {
    const value = storage.getItem(KEY)
    storage.removeItem(KEY)
    if (!value) return null
    const name = ALIASES[value] ?? value
    return name !== 'All' && (allowed as readonly string[]).includes(name) ? (name as T) : null
  } catch {
    return null
  }
}

const NUMERIC_FIELDS = new Set(['page', 'page_size', 'rating', 'patient_lat', 'patient_lon'])

/** The doctor search filters as a request body; numbers travel as numbers. */
export function doctorSearchBody(params: URLSearchParams): Record<string, string | number> {
  const body: Record<string, string | number> = {}
  for (const [key, value] of params) {
    const number = Number(value)
    body[key] = NUMERIC_FIELDS.has(key) && value.trim() !== '' && Number.isFinite(number) ? number : value
  }
  return body
}
