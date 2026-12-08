// System settings as the API stores them: a key, a JSON value and one of three
// categories. The helpers here are pure so they can be unit-tested.

export const CONFIG_CATEGORIES = ['FEATURE_FLAG', 'LIMIT', 'INTEGRATION'] as const
export type ConfigCategory = (typeof CONFIG_CATEGORIES)[number]

export const VALUE_KINDS = ['boolean', 'number', 'text', 'json'] as const
export type ValueKind = (typeof VALUE_KINDS)[number]

/** Lower-case letters, digits, dots, hyphens and underscores; the API allows up to 100 characters. */
export const KEY_PATTERN = /^[a-z][a-z0-9_.-]{1,99}$/
export const DESCRIPTION_MAX = 500

const CATEGORY_KEYS: Record<ConfigCategory, 'featureFlag' | 'limit' | 'integration'> = {
  FEATURE_FLAG: 'featureFlag',
  LIMIT: 'limit',
  INTEGRATION: 'integration',
}

/** The API names the identifier `id`; older responses used `config_id`. */
export function configId(config: { id?: unknown; config_id?: unknown }): string {
  if (typeof config.id === 'string' && config.id) return config.id
  return typeof config.config_id === 'string' ? config.config_id : ''
}

export function configCategory(value: unknown): ConfigCategory | null {
  const upper = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return (CONFIG_CATEGORIES as readonly string[]).includes(upper) ? upper as ConfigCategory : null
}

export function categoryKey(category: ConfigCategory) {
  return CATEGORY_KEYS[category]
}

export function valueKind(value: unknown): ValueKind {
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'number') return 'number'
  if (value === null || value === undefined || typeof value === 'string') return 'text'
  return 'json'
}

/** The text an editor starts with for a stored value. */
export function valueDraft(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'boolean' || typeof value === 'number') return String(value)
  return JSON.stringify(value, null, 2)
}

export type ParsedValue = { ok: true; value: unknown } | { ok: false; error: 'boolean' | 'number' | 'json' }

export function parseValue(kind: ValueKind, draft: string): ParsedValue {
  if (kind === 'text') return { ok: true, value: draft }
  const text = draft.trim()
  if (kind === 'boolean') {
    if (text === 'true' || text === 'false') return { ok: true, value: text === 'true' }
    return { ok: false, error: 'boolean' }
  }
  if (kind === 'number') {
    const normalized = text.replace(',', '.')
    if (!/^-?\d{1,12}(?:\.\d{1,6})?$/.test(normalized)) return { ok: false, error: 'number' }
    return { ok: true, value: Number(normalized) }
  }
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false, error: 'json' }
  }
}

export function keyProblem(key: string): 'required' | 'format' | null {
  const text = key.trim()
  if (!text) return 'required'
  return KEY_PATTERN.test(text) ? null : 'format'
}

/** A short one-line form of a JSON value for the list; the editor shows it in full. */
export function compactJson(value: unknown, max = 120): string {
  const text = JSON.stringify(value) ?? ''
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}
