/**
 * Several admin endpoints write times from UTC columns without a zone ("2030-07-08T09:00:00"). JavaScript
 * reads such a string as the browser's local time, which put German readers one or two hours early. A time
 * without a zone is read as UTC; one with a zone is kept. Returns null for anything that is not a time.
 */
export function utcTime(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const text = value.trim()
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) || !text.includes('T') ? text : `${text}Z`
  const date = new Date(zoned)
  return Number.isNaN(date.getTime()) ? null : date
}
