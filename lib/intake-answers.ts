// The answers a patient gave in a booking intake, in the order the form asks
// for them, ready to show back to the patient. The Clinical Workflow Service
// keeps every answer in `responses`; a few older rows carry them at the top
// level or under shorter names, so those are read as a fallback.

export const INTAKE_FIELDS = [
  'chief_complaint',
  'symptoms',
  'medical_history',
  'reported_duration',
  'reported_location',
  'reported_onset',
  'reported_severity',
  'associated_factors',
] as const

export type IntakeField = typeof INTAKE_FIELDS[number]
export type IntakeAnswer = { field: IntakeField; value: string }

const ALIASES: Record<IntakeField, readonly string[]> = {
  chief_complaint: ['chiefComplaint', 'medical_concern', 'medicalConcern'],
  symptoms: [],
  medical_history: ['medicalHistory'],
  reported_duration: ['duration'],
  reported_location: ['location'],
  reported_onset: ['onset'],
  reported_severity: ['severity', 'severity_self_assessment'],
  associated_factors: ['associatedFactors'],
}

export const SEVERITY_LEVELS = ['mild', 'moderate', 'severe'] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function answerText(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

/** Labelled answers in form order; empty answers are left out. */
export function intakeAnswers(intake: unknown): IntakeAnswer[] {
  if (!isRecord(intake)) return []
  const responses = isRecord(intake.responses) ? intake.responses : {}
  const answers: IntakeAnswer[] = []
  for (const field of INTAKE_FIELDS) {
    for (const key of [field, ...ALIASES[field]]) {
      const value = answerText(responses[key]) || answerText(intake[key])
      if (value) {
        answers.push({ field, value })
        break
      }
    }
  }
  return answers
}

/** Message key for a field, e.g. `chiefComplaint`. */
export function intakeFieldKey(field: IntakeField): string {
  return field.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())
}

/** The intake field a stored name stands for, including the older short names. */
export function intakeFieldFor(name: unknown): IntakeField | null {
  if (typeof name !== 'string') return null
  return INTAKE_FIELDS.find(field => field === name || ALIASES[field].includes(name)) ?? null
}

/** When the intake was sent to the doctor, or null while it is still a draft. */
export function intakeSubmittedAt(intake: unknown): string | null {
  if (!isRecord(intake) || typeof intake.submitted_at !== 'string') return null
  return Number.isNaN(Date.parse(intake.submitted_at)) ? null : intake.submitted_at
}

/** A severity the form offers, so the page can show it in the reader's language. */
export function knownSeverity(value: string): typeof SEVERITY_LEVELS[number] | null {
  const level = value.trim().toLowerCase()
  return (SEVERITY_LEVELS as readonly string[]).includes(level) ? level as typeof SEVERITY_LEVELS[number] : null
}
