/** Clinical-workflow codes mapped to `workflowLabels` message keys. Unknown codes return null so callers can show them as sent. */
const normalise = (value: unknown) => (typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s-]+/g, '_') : '')

const AI_JOB: Record<string, string> = {
  created: 'created', queued: 'queued', pending: 'queued', processing: 'processing', running: 'processing',
  completed: 'completed', cancelled: 'cancelled', canceled: 'cancelled', failed: 'failed', error: 'failed',
}
const VERIFICATION: Record<string, string> = { unverified: 'unverified', verified: 'verified', edited: 'edited', rejected: 'rejected' }
const PATIENT: Record<string, string> = { active: 'active', inactive: 'inactive' }
const ROLE: Record<string, string> = { doctor: 'physician', physician: 'physician', patient: 'patient', admin: 'admin', practice: 'practice', system: 'system', platform_api: 'system' }

export const aiJobStatusKey = (status: unknown) => (AI_JOB[normalise(status)] ? `aiJob.${AI_JOB[normalise(status)]}` : null)
export const fieldVerificationKey = (status: unknown) => (VERIFICATION[normalise(status)] ? `verification.${VERIFICATION[normalise(status)]}` : null)
export const patientStatusKey = (status: unknown) => (PATIENT[normalise(status)] ? `patient.${PATIENT[normalise(status)]}` : null)
export const actorRoleKey = (role: unknown) => (ROLE[normalise(role)] ? `role.${ROLE[normalise(role)]}` : null)

/** A code nobody translated yet, made readable ("physician_review" -> "Physician review") rather than shouted. */
export function readableCode(value: unknown): string {
  const text = typeof value === 'string' ? value.trim().replace(/_/g, ' ').toLowerCase() : ''
  return text ? text[0].toUpperCase() + text.slice(1) : ''
}
