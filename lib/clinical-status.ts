/** Wire values stay independent of the portal language; older saved choices remain visible separately. */
export const LAB_REQUEST_FORM_CHOICES = {
  status: [
    { value: 'Pending', messageKey: 'pending' }, { value: 'Booked', messageKey: 'booked' },
    { value: 'Collected', messageKey: 'collected' }, { value: 'Processing', messageKey: 'processing' },
    { value: 'Results Available', messageKey: 'resultsAvailable' }, { value: 'Completed', messageKey: 'completed' },
  ],
  priority: [
    { value: 'Routine', messageKey: 'routine' }, { value: 'Urgent', messageKey: 'urgent' }, { value: 'High', messageKey: 'high' },
  ],
} as const

export type ClinicalStatusDomain = 'appointment' | 'consultation' | 'medication' | 'care-plan' | 'lab-request' | 'record' | 'episode'
export type ClinicalStatusTone = 'info' | 'success' | 'warning' | 'neutral' | 'danger'
type StatusDescription = { label: string; tone: ClinicalStatusTone }

const common: Record<string, StatusDescription> = {
  PENDING: { label: 'Pending', tone: 'warning' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  ARCHIVED: { label: 'Archived', tone: 'neutral' },
  FAILED: { label: 'Failed', tone: 'danger' },
}
const domains: Record<ClinicalStatusDomain, Record<string, StatusDescription>> = {
  appointment: {
    BOOKED: { label: 'Booked', tone: 'info' },
    SCHEDULED: { label: 'Scheduled', tone: 'info' },
    COMPLETED: { label: 'Completed', tone: 'success' },
    NO_SHOW: { label: 'Not attended', tone: 'warning' },
  },
  consultation: {
    SCHEDULED: { label: 'Scheduled', tone: 'info' },
    STARTED: { label: 'In progress', tone: 'info' },
    IN_PROGRESS: { label: 'In progress', tone: 'info' },
    ENDED: { label: 'Ended', tone: 'neutral' },
    COMPLETED: { label: 'Completed', tone: 'success' },
  },
  medication: {
    ACTIVE: { label: 'Active', tone: 'success' },
    ON_HOLD: { label: 'On hold', tone: 'warning' },
    STOPPED: { label: 'Stopped', tone: 'neutral' },
    DISCONTINUED: { label: 'Discontinued', tone: 'neutral' },
    COMPLETED: { label: 'Completed', tone: 'neutral' },
  },
  'care-plan': {
    MONITORING: { label: 'Monitoring', tone: 'info' },
    ACTIVE: { label: 'Active', tone: 'info' },
    COMPLETED: { label: 'Completed', tone: 'success' },
    ON_HOLD: { label: 'On hold', tone: 'warning' },
    DRAFT: { label: 'Draft', tone: 'neutral' },
  },
  'lab-request': {
    BOOKED: { label: 'Booked', tone: 'info' },
    COLLECTED: { label: 'Collected', tone: 'info' },
    PROCESSING: { label: 'Processing', tone: 'info' },
    REQUESTED: { label: 'Requested', tone: 'info' },
    ORDERED: { label: 'Ordered', tone: 'info' },
    SCHEDULED: { label: 'Scheduled', tone: 'info' },
    IN_PROGRESS: { label: 'In progress', tone: 'info' },
    RESULTS_AVAILABLE: { label: 'Results available', tone: 'success' },
    COMPLETED: { label: 'Completed', tone: 'success' },
  },
  record: { AVAILABLE: { label: 'Available', tone: 'success' }, PUBLISHED: { label: 'Published', tone: 'info' } },
  // Clinical workflow service episode states (CONFIG_EPISODE.STATUS); amber marks a step that waits on someone.
  episode: {
    CREATED: { label: 'Created', tone: 'neutral' },
    ELIGIBILITY_PENDING: { label: 'Eligibility check', tone: 'warning' },
    ELIGIBLE: { label: 'Eligible', tone: 'info' },
    MATCHED: { label: 'Matched', tone: 'info' },
    BOOKED: { label: 'Booked', tone: 'info' },
    INTAKE_IN_PROGRESS: { label: 'Intake in progress', tone: 'info' },
    UPCOMING: { label: 'Upcoming', tone: 'info' },
    READY_FOR_DOCTOR: { label: 'Ready for physician', tone: 'warning' },
    READY_FOR_CLINICIAN: { label: 'Ready for physician', tone: 'warning' },
    IN_CONSULTATION: { label: 'In consultation', tone: 'info' },
    PHYSICIAN_REVIEW: { label: 'Physician review', tone: 'warning' },
    NEEDS_DOCUMENTATION: { label: 'Needs documentation', tone: 'warning' },
    PAYMENT_PENDING: { label: 'Payment pending', tone: 'warning' },
    PAYMENT_CAPTURED: { label: 'Payment received', tone: 'success' },
    CARE_COMPLETED: { label: 'Care completed', tone: 'success' },
    COMPLETED: { label: 'Completed', tone: 'success' },
    OUTCOME_PENDING: { label: 'Outcome pending', tone: 'warning' },
    CARE_CLOSED: { label: 'Care closed', tone: 'neutral' },
    TERMINAL_NON_CARE: { label: 'Closed without care', tone: 'neutral' },
    EXPIRED: { label: 'Expired', tone: 'neutral' },
    NO_SHOW: { label: 'Not attended', tone: 'warning' },
    ON_HOLD: { label: 'On hold', tone: 'warning' },
  },
}

/** An unknown state is visible and neutral, never an inferred success. */
export function clinicalStatus(value: unknown, domain: ClinicalStatusDomain): StatusDescription {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return { label: 'Status unavailable', tone: 'neutral' }
  const key = text.toUpperCase().replace(/[\s-]+/g, '_')
  return domains[domain][key] ?? common[key] ?? { label: text.replace(/_/g, ' '), tone: 'neutral' }
}
