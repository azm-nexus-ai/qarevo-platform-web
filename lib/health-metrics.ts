/**
 * Patient-recorded measurements. The API stores the type, value and unit as given, so the form
 * checks the format here (not clinical ranges) and keeps the unit fixed for each type.
 */
export const METRIC_TYPES = [
  { type: 'blood_pressure', key: 'bloodPressure', unit: 'mmHg', format: 'pair', example: '120/80' },
  { type: 'heart_rate', key: 'heartRate', unit: 'bpm', format: 'number', example: '72' },
  { type: 'weight', key: 'weight', unit: 'kg', format: 'number', example: '72.5' },
  { type: 'temperature', key: 'temperature', unit: '°C', format: 'number', example: '36.8' },
  { type: 'blood_sugar', key: 'bloodSugar', unit: 'mg/dL', format: 'number', example: '95' },
  { type: 'oxygen_saturation', key: 'oxygenSaturation', unit: '%', format: 'number', example: '98' },
] as const

export type MetricType = (typeof METRIC_TYPES)[number]

export function metricTypeFor(type: string): MetricType | null {
  return METRIC_TYPES.find(item => item.type === type) ?? null
}

/** "respiratory_rate" -> "Respiratory rate", for types this interface does not know yet. */
export function humanizeMetricType(type: string): string {
  const words = type.replace(/[_-]+/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1).toLowerCase() : ''
}

/**
 * Normalises what the patient typed: "120 / 80" -> "120/80", "36,8" -> "36.8".
 * Returns null when the format does not fit the type.
 */
export function normalizeMetricValue(type: string, raw: string): string | null {
  const value = raw.trim()
  if (metricTypeFor(type)?.format === 'pair') {
    const pair = /^(\d{2,3})\s*\/\s*(\d{2,3})$/.exec(value)
    return pair ? `${pair[1]}/${pair[2]}` : null
  }
  return /^\d{1,4}(?:[.,]\d{1,2})?$/.test(value) ? value.replace(',', '.') : null
}

/** Shows a stored number with the reader's decimal mark; anything else stays as recorded. */
export function formatMetricValue(value: string, locale: string): string {
  if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(value)) return value
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(Number(value))
}

const pad = (part: number) => String(part).padStart(2, '0')

/** ISO instant -> value for <input type="datetime-local"> on this device's clock. */
export function toLocalInputValue(iso: string | Date): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** <input type="datetime-local"> value on this device's clock -> UTC ISO instant, or null. */
export function fromLocalInputValue(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null
  const date = new Date(local)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** True when the reading is more than a few minutes ahead of this device's clock. */
export function isFutureReading(iso: string, now = Date.now()): boolean {
  return new Date(iso).getTime() > now + 5 * 60_000
}
