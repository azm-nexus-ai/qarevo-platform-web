import { TIME_ZONE } from '@/i18n/locale'

/**
 * The admin action log (`admin_audit_logs`). The API filters `action` and `target_type` by exact,
 * upper-case value, so the page offers the stored codes and shows each with a translated label.
 * Every code the API writes is listed here; `tests/admin-audit.test.cjs` checks each has an English
 * and a German label. An unknown code (a newer API) is shown as it is, never hidden.
 */
export const AUDIT_ACTIONS = [
  'APPROVE_DOCTOR', 'REJECT_DOCTOR', 'UPDATE_DOCTOR_PROFILE', 'UPDATE_DOCTOR_STATUS',
  'SET_DOCTOR_AVAILABILITY', 'CREATE_DOCTOR_AVAILABILITY_SLOT', 'UPDATE_DOCTOR_AVAILABILITY_SLOT', 'DELETE_DOCTOR_AVAILABILITY_SLOT',
  'REQUEST_DOCTOR_TIME_OFF', 'APPROVED_DOCTOR_TIME_OFF', 'REJECTED_DOCTOR_TIME_OFF', 'CANCELLED_DOCTOR_TIME_OFF',
  'UPDATE_PATIENT',
  'SUSPEND_ACCOUNT', 'REACTIVATE_ACCOUNT', 'REQUEST_ACCOUNT_DELETION', 'CANCEL_ACCOUNT_DELETION', 'ERASE_ACCOUNT_CONTACT_DATA',
  'INVITE_ADMIN_USER', 'RESEND_ADMIN_INVITATION', 'ACCEPT_ADMIN_INVITATION', 'OWNER_BOOTSTRAP_INVITATION', 'OWNER_RECOVERY_INVITATION',
  'UPDATE_ADMIN_USER', 'UPDATE_ADMIN_STATUS',
  'ADMIN_TWO_FACTOR_ENABLED', 'ADMIN_TWO_FACTOR_REPLACED', 'ADMIN_TWO_FACTOR_DISABLED', 'ADMIN_TWO_FACTOR_RESET',
  'ADMIN_TWO_FACTOR_POLICY_CHANGED', 'ADMIN_RECOVERY_CODES_REGENERATED',
  'ASSIGN_EXCEPTION', 'RESOLVE_EXCEPTION', 'CLOSE_EXCEPTION',
  'CREATE_SYSTEM_CONFIG', 'UPDATE_SYSTEM_CONFIG', 'DELETE_SYSTEM_CONFIG',
  'CREATE_API_KEY', 'ROTATE_API_KEY', 'REVOKE_API_KEY',
  'CREATE_MARKET_CELL', 'UPDATE_MARKET_CELL', 'TOGGLE_MARKET_CELL',
  'GRANT_CLINICAL_CONTENT_PERMISSION', 'REVOKE_CLINICAL_CONTENT_PERMISSION',
  'CREATE_SAFETY_SCREEN_DRAFT', 'UPDATE_SAFETY_SCREEN_DRAFT', 'APPROVE_SAFETY_SCREEN', 'PUBLISH_SAFETY_SCREEN', 'RETIRE_SAFETY_SCREEN',
  'TREATING_ENTITY_VERIFICATION_FIRST_APPROVED', 'TREATING_ENTITY_VERIFIED', 'TREATING_ENTITY_VERIFICATION_REJECTED',
  'VIEW_TREATING_ENTITY_EVIDENCE',
  'ISSUE_SETTLEMENT_INVOICE', 'RETRY_WORKFLOW_DELIVERY', 'RETRY_CLINICAL_NOTIFICATION_DELIVERY',
] as const

/** Target types the API stores, in the order the filter offers them. */
export const AUDIT_TARGETS = [
  'USER', 'PROVIDER', 'PATIENT', 'ADMIN_USER', 'ADMIN_SECURITY',
  'DOCTOR_AVAILABILITY', 'DOCTOR_TIME_OFF', 'TREATING_ENTITY_VERIFICATION', 'TREATING_ENTITY_EVIDENCE',
  'EXCEPTION', 'SYSTEM_CONFIG', 'API_KEY', 'MARKET_CELL',
  'SAFETY_SCREEN_VERSION', 'CLINICAL_CONTENT_GRANT', 'SETTLEMENT_STATEMENT', 'CONSULTATION', 'CLINICAL_NOTIFICATION',
] as const

const camel = (code: string) => code.toLowerCase().replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())
const ACTIONS = new Set<string>(AUDIT_ACTIONS), TARGETS = new Set<string>(AUDIT_TARGETS)

/** The message key for a stored action (`action.approveDoctor`), or null for a code this web does not know. */
export function auditActionKey(code: unknown): string | null {
  return typeof code === 'string' && ACTIONS.has(code) ? `action.${camel(code)}` : null
}

/** The message key for a stored target type (`target.provider`); older entries may be lower case. */
export function auditTargetKey(code: unknown): string | null {
  const value = typeof code === 'string' ? code.trim().toUpperCase() : ''
  return TARGETS.has(value) ? `target.${camel(value)}` : null
}

/**
 * The API writes `created_at` from a UTC column without a zone ("2030-07-08T09:00:00"). JavaScript reads
 * such a string as the browser's local time, which put German readers one or two hours early. A time
 * without a zone is read as UTC; one with a zone is kept.
 */
export function auditTime(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const text = value.trim()
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) || !text.includes('T') ? text : `${text}Z`
  const date = new Date(zoned)
  return Number.isNaN(date.getTime()) ? null : date
}

const WALL = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

/** Midnight at the start of a Berlin calendar day (YYYY-MM-DD), as a UTC instant. */
function berlinMidnight(day: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) return null
  const guess = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const parts = Object.fromEntries(WALL.formatToParts(new Date(guess)).map(part => [part.type, part.value]))
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second))
  return guess - (wall - guess)
}

/** The stored times are UTC without a zone, so the bounds go out the same way: "2030-07-09T22:00:00". */
const utcText = (instant: number) => new Date(instant).toISOString().slice(0, 19)

/**
 * The date inputs name Berlin calendar days, both included. The API compares `created_at >= from` and
 * `created_at <= to`, so "to" becomes the last second of that Berlin day, not its first instant.
 */
export function auditDayRange(from: string, to: string): { from?: string; to?: string } {
  const start = from ? berlinMidnight(from) : null
  const endDay = to ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(to) : null
  const next = endDay ? new Date(Date.UTC(Number(endDay[1]), Number(endDay[2]) - 1, Number(endDay[3]) + 1)).toISOString().slice(0, 10) : null
  const end = next ? berlinMidnight(next) : null
  return { ...(start !== null ? { from: utcText(start) } : {}), ...(end !== null ? { to: utcText(end - 1000) } : {}) }
}
