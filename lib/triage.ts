// Clinician triage: the assigned physician sets a case's urgency and the triage
// queue sorts by it. The software never proposes a level. Levels, their order and
// the reason rule are placeholders until the medical lead confirms them
// (architecture docs, roadmap/triage-concept.md; deliverable 57).

export const TRIAGE_LEVELS = ['urgent', 'in_person', 'routine'] as const
export type TriageLevel = typeof TRIAGE_LEVELS[number]

export const TRIAGE_REASON_MAX = 500
const REASON_REQUIRED: ReadonlySet<TriageLevel> = new Set(['urgent', 'in_person'])

// Mirrors the Clinical Workflow Service: no new urgency once care has ended or
// can no longer happen. The service decides; this only avoids offering a form
// that would be refused.
const CLOSED_STATUSES: ReadonlySet<string> = new Set([
  'cancelled', 'expired', 'terminal_non_care', 'care_completed', 'completed', 'outcome_pending', 'care_closed',
])

export const SAFETY_OUTCOMES = ['EMERGENCY', 'URGENT', 'IN_PERSON', 'CONTINUE'] as const
export type SafetyOutcome = typeof SAFETY_OUTCOMES[number]

export function isTriageLevel(value: unknown): value is TriageLevel {
  return typeof value === 'string' && (TRIAGE_LEVELS as readonly string[]).includes(value)
}

export function reasonRequired(level: TriageLevel | null | undefined): boolean {
  return Boolean(level && REASON_REQUIRED.has(level))
}

export function triageClosed(status: string | null | undefined): boolean {
  return CLOSED_STATUSES.has(String(status || '').toLowerCase())
}

/** Message key under `doctorTriage.level`; cases nobody has assessed are `notAssessed`. */
export function triageLevelKey(level: unknown): 'urgent' | 'inPerson' | 'routine' | 'notAssessed' {
  if (level === 'urgent') return 'urgent'
  if (level === 'in_person') return 'inPerson'
  if (level === 'routine') return 'routine'
  return 'notAssessed'
}

export function triageTone(level: unknown): 'danger' | 'warning' | 'info' | 'neutral' {
  if (level === 'urgent') return 'danger'
  if (level === 'in_person') return 'warning'
  if (level === 'routine') return 'info'
  return 'neutral'
}

/** Message key under `doctorTriage.safety`, or null for an outcome this page does not know. */
export function safetyOutcomeKey(outcome: unknown): 'emergency' | 'urgent' | 'inPerson' | 'noWarningSigns' | null {
  if (outcome === 'EMERGENCY') return 'emergency'
  if (outcome === 'URGENT') return 'urgent'
  if (outcome === 'IN_PERSON') return 'inPerson'
  if (outcome === 'CONTINUE') return 'noWarningSigns'
  return null
}

/** Message key under `doctorTriage.form` for what stops this decision, or null when it can be saved. */
export function triageProblem(level: TriageLevel | null, reason: string): 'chooseLevel' | 'reasonRequired' | 'reasonTooLong' | null {
  if (!level) return 'chooseLevel'
  const text = reason.trim()
  if (text.length > TRIAGE_REASON_MAX) return 'reasonTooLong'
  if (reasonRequired(level) && !text) return 'reasonRequired'
  return null
}
