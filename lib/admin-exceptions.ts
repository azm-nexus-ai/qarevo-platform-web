/**
 * Operational exceptions as the API reports them: upper-case statuses and severities
 * (PENDING -> IN_PROGRESS on assignment -> RESOLVED -> CLOSED). Older fixtures and
 * clients used lower-case names ("open", "critical"); both are accepted when reading.
 */
export const EXCEPTION_STATUSES = ['PENDING', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const
export const EXCEPTION_SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const
export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number]
export type ExceptionSeverity = (typeof EXCEPTION_SEVERITIES)[number]
export type ExceptionAction = 'assign' | 'resolve' | 'close'

const STATUS_ALIASES: Record<string, ExceptionStatus> = { OPEN: 'PENDING', ACTIVE: 'PENDING', 'IN-PROGRESS': 'IN_PROGRESS' }

export function exceptionStatus(value: unknown): ExceptionStatus | null {
  if (typeof value !== 'string') return null
  const upper = value.trim().toUpperCase()
  return (EXCEPTION_STATUSES as readonly string[]).includes(upper) ? upper as ExceptionStatus : STATUS_ALIASES[upper] ?? null
}

export function exceptionSeverity(value: unknown): ExceptionSeverity | null {
  if (typeof value !== 'string') return null
  const upper = value.trim().toUpperCase()
  return (EXCEPTION_SEVERITIES as readonly string[]).includes(upper) ? upper as ExceptionSeverity : null
}

/** What an administrator can do next; the API refuses to close anything that is not resolved. */
export function exceptionActions(status: unknown): ExceptionAction[] {
  switch (exceptionStatus(status)) {
    case 'PENDING': case 'IN_PROGRESS': return ['assign', 'resolve']
    case 'RESOLVED': return ['close']
    default: return []
  }
}

/** Counts from the stats endpoint, whichever case its keys use. */
export function countFor(counts: Record<string, number> | undefined, key: string): number {
  if (!counts) return 0
  let total = 0
  for (const [name, value] of Object.entries(counts)) {
    if (typeof value === 'number' && (exceptionStatus(name) === key || exceptionSeverity(name) === key)) total += value
  }
  return total
}

/** Resolution notes live in the exception details on the API side. */
export function resolutionNotes(exception: { resolution_notes?: unknown; details?: Record<string, unknown> | null }): string {
  const value = exception.resolution_notes ?? exception.details?.resolution_notes
  return typeof value === 'string' ? value.trim() : ''
}

/** i18n key for a status or severity: IN_PROGRESS -> inProgress. */
export function exceptionKey(value: ExceptionStatus | ExceptionSeverity): string {
  return value.toLowerCase().replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())
}
