// Patient-facing wording for a care episode. The Clinical Workflow Service
// tracks many internal states; a patient only needs to know which stage the
// episode is in, so the states are grouped into a few stages the portal can
// name in the reader's language.

export type EpisodeStage = 'preparing' | 'booked' | 'inConsultation' | 'finishing' | 'completed' | 'closed' | 'onHold'

const STAGES: Record<string, EpisodeStage> = {
  created: 'preparing',
  eligibility_pending: 'preparing',
  eligible: 'preparing',
  matched: 'preparing',
  intake_in_progress: 'preparing',
  booked: 'booked',
  upcoming: 'booked',
  ready_for_doctor: 'booked',
  ready_for_clinician: 'booked',
  in_consultation: 'inConsultation',
  physician_review: 'finishing',
  needs_documentation: 'finishing',
  payment_pending: 'finishing',
  payment_captured: 'finishing',
  outcome_pending: 'finishing',
  care_completed: 'completed',
  completed: 'completed',
  care_closed: 'completed',
  terminal_non_care: 'closed',
  cancelled: 'closed',
  expired: 'closed',
  no_show: 'closed',
  on_hold: 'onHold',
}

/** The stage a state belongs to, or null for a state this portal does not know. */
export function episodeStage(status: unknown): EpisodeStage | null {
  return typeof status === 'string' ? STAGES[status.trim().toLowerCase()] ?? null : null
}

export const TIMELINE_EVENTS = [
  'episode.created',
  'episode.transitioned',
  'episode.closed',
  'intake.draft_saved',
  'intake.submitted',
  'intake.reopened',
  'doctor.assigned',
  'consultation.reconciled',
  'follow_up.created',
  'follow_up.completed',
  'clinical_outcome.created',
  'clinical_outcome.completed',
  'clinical_outcome.cancelled',
  'recommendation.created',
  'recommendation.approved',
  'recommendation.rejected',
  'field.verified',
  'field.rejected',
  'field.verification_changed',
  'document.finalized',
  'billing.authorized',
  'billing.submitted',
  'billing.rejected',
] as const

export type TimelineEvent = typeof TIMELINE_EVENTS[number]

/** Message key for a timeline event, e.g. `intakeSubmitted`, or null when unknown. */
export function timelineEventKey(eventType: unknown): string | null {
  if (typeof eventType !== 'string') return null
  const type = eventType.trim().toLowerCase()
  return (TIMELINE_EVENTS as readonly string[]).includes(type) ? type.replace(/[._]([a-z])/g, (_, letter: string) => letter.toUpperCase()) : null
}

export type TimelineActor = 'you' | 'doctor' | 'careTeam'

/** Who acted, from the patient's point of view; null when no role is recorded. */
export function timelineActor(role: unknown): TimelineActor | null {
  if (typeof role !== 'string' || !role.trim()) return null
  const value = role.trim().toLowerCase()
  if (value === 'patient') return 'you'
  if (['doctor', 'physician', 'clinician'].includes(value)) return 'doctor'
  return 'careTeam'
}

export type FieldReview = 'confirmed' | 'notConfirmed' | 'pending'

/** How far the doctor has reviewed a structured field. */
export function fieldReview(status: unknown): FieldReview {
  const value = typeof status === 'string' ? status.trim().toLowerCase() : ''
  if (value === 'verified') return 'confirmed'
  if (value === 'rejected') return 'notConfirmed'
  return 'pending'
}

/** Readable fallback for a structured-field name the portal has no label for. */
export function humanizeFieldName(name: string): string {
  const words = name.replace(/[_.-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase()
  return words ? words[0].toUpperCase() + words.slice(1) : ''
}
