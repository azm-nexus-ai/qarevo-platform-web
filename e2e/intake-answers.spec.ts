import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * A patient sees what they told the doctor as labelled answers, in their language, on the care
 * episode and on the appointment; the episode never shows raw data or internal codes. Synthetic data only.
 */
const EPISODE = '55555555-5555-4555-8555-555555555555'
const APPOINTMENT = '66666666-6666-4666-8666-666666666666'
const base = `/api/v1/patient/episodes/${EPISODE}`
const intake = {
  id: 'synthetic-intake', episode_id: EPISODE, pack_id: 'patient-booking-intake', pack_version: '1.0.0', submitted_at: '2030-07-08T08:15:00Z',
  responses: {
    chief_complaint: 'Synthetic headache since Monday', symptoms: 'Synthetic pressure behind the eyes', medical_history: '',
    reported_duration: '3 days', reported_severity: 'moderate', raw_text: 'Synthetic headache since Monday. Synthetic pressure behind the eyes. ',
  },
}
const episode = {
  id: EPISODE, patient_id: 'synthetic-patient', pack_id: 'patient-booking-intake', pack_version: '1.0.0', bundesland: 'general', insurance_type: 'self_pay',
  flow_type: 'rudimentary', matching_mode: 'patient_selects', consent_data_processing: true, consent_ai_assistance: true, status: 'ready_for_doctor', version: 3,
  created_at: '2030-07-08T08:00:00Z',
}
const fields = {
  episode_id: EPISODE, total_count: 2, fields: [
    { field_id: 'f1', field_name: 'chief_complaint', field_type: 'text', original_value: 'Synthetic headache', verified_value: null, verification_status: 'verified', verified_by_id: 'synthetic-doctor', verified_at: '2030-07-09T10:00:00Z', source: 'ai', created_at: '2030-07-08T08:16:00Z', updated_at: '2030-07-09T10:00:00Z' },
    { field_id: 'f2', field_name: 'symptomPattern', field_type: 'text', original_value: 'Synthetic evening pattern', verified_value: null, verification_status: 'pending', verified_by_id: null, verified_at: null, source: 'ai', created_at: '2030-07-08T08:16:00Z', updated_at: '2030-07-08T08:16:00Z' },
  ],
}
const event = (event_id: string, event_type: string, extra: Record<string, unknown> = {}) => ({
  event_id, event_type, timestamp: '2030-07-08T08:15:00Z', actor_id: null, actor_role: 'patient', entity_type: 'episode', entity_id: EPISODE,
  description: 'Synthetic internal description', from_status: null, to_status: null, reason: null, ...extra,
})
const timeline = {
  episode_id: EPISODE, total_count: 3, events: [
    event('e1', 'intake.submitted'),
    event('e2', 'episode.transitioned', { actor_role: 'system', from_status: 'intake_in_progress', to_status: 'ready_for_doctor' }),
    event('e3', 'synthetic.internal_step', { actor_role: 'doctor', description: 'Synthetic step from the clinical service' }),
  ],
}

type Reply = { status?: number; json: unknown }
async function prepare(context: BrowserContext, fixtures: Record<string, Reply | (() => Reply)>) {
  const identity = await seedPortalSession(context, 'patient')
  const calls: string[] = []
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    calls.push(path)
    const fixture = fixtures[path]
    if (fixture) { const reply = typeof fixture === 'function' ? fixture() : fixture; return route.fulfill({ status: reply.status ?? 200, json: reply.json }) }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return calls
}
const full = { [base]: { json: episode }, [`${base}/intake`]: { json: intake }, [`${base}/fields`]: { json: fields }, [`${base}/timeline`]: { json: timeline } }

test('the care episode shows labelled intake answers, reviewed details and a readable history', async ({ page, context }) => {
  await prepare(context, full)
  await presetTheme(context, 'dark')
  await page.goto(`/patient/episodes/${EPISODE}`)
  const overview = page.getByRole('region', { name: 'Overview' })
  await expect(overview.getByText('Appointment booked', { exact: true })).toBeVisible()
  await expect(page.getByText('ready_for_doctor')).toHaveCount(0)
  await expect(page.getByText('rudimentary')).toHaveCount(0)

  const told = page.getByRole('region', { name: 'What you told your doctor' })
  await expect(told.getByText(/^Sent to your doctor on /)).toBeVisible()
  const answer = (label: string) => told.locator('dt', { hasText: label }).locator('xpath=following-sibling::dd[1]')
  await expect(answer('Main concern')).toHaveText('Synthetic headache since Monday')
  await expect(answer('Symptoms')).toHaveText('Synthetic pressure behind the eyes')
  await expect(answer('Duration')).toHaveText('3 days')
  await expect(answer('Severity')).toHaveText('Moderate')
  await expect(told.locator('dt', { hasText: 'Medical history' })).toHaveCount(0)
  await expect(page.getByText('"chief_complaint"')).toHaveCount(0)

  const details = page.getByRole('region', { name: 'Structured details' })
  await expect(details.getByText('Confirmed by your doctor', { exact: true })).toBeVisible()
  // The theme's own success colour, not a dark: variant that follows only the OS setting.
  await expect(details.getByText('Confirmed by your doctor', { exact: true })).toHaveCSS('color', 'rgb(119, 225, 178)')
  await expect(details.getByText('Awaiting review', { exact: true })).toBeVisible()
  await expect(details.getByText('Symptom pattern', { exact: true })).toBeVisible()
  await expect(details.getByText('Prepared with AI', { exact: true })).toHaveCount(2)

  const history = page.getByRole('region', { name: 'What has happened so far' })
  await expect(history.getByRole('listitem')).toHaveCount(3)
  await expect(history.getByText('Intake sent to your doctor', { exact: true })).toBeVisible()
  await expect(history.getByText('Now: Appointment booked', { exact: true })).toBeVisible()
  // An event this portal has no wording for keeps the service's English description in the English interface.
  await expect(history.getByText('Synthetic step from the clinical service', { exact: true })).toBeVisible()
  await expectNoSeriousA11yIssues(page, 'dark')
})

test('the care episode speaks German, including events it has no wording for', async ({ page, context, baseURL }) => {
  await prepare(context, full)
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await page.goto(`/patient/episodes/${EPISODE}`)
  await expect(page.getByRole('region', { name: 'Überblick' }).getByText('Termin gebucht', { exact: true })).toBeVisible()
  const told = page.getByRole('region', { name: 'Was Sie Ihrer Ärztin oder Ihrem Arzt mitgeteilt haben' })
  await expect(told.getByText('Hauptanliegen', { exact: true })).toBeVisible()
  await expect(told.locator('dt', { hasText: 'Schweregrad' }).locator('xpath=following-sibling::dd[1]')).toHaveText('Mittel')
  const history = page.getByRole('region', { name: 'Was bisher geschah' })
  await expect(history.getByText('Anamnese an Ihre Ärztin oder Ihren Arzt gesendet', { exact: true })).toBeVisible()
  await expect(history.getByText('Behandlungsfall aktualisiert', { exact: true })).toBeVisible()
  await expect(page.getByText('Synthetic step from the clinical service')).toHaveCount(0)
  await expect(page.getByText('Ärztlich bestätigt', { exact: true })).toBeVisible()
})

test('one failed section can be retried while the rest of the episode stays readable', async ({ page, context }) => {
  let timelineCalls = 0
  await prepare(context, { ...full, [`${base}/timeline`]: () => (++timelineCalls === 1 ? { status: 503, json: { detail: 'Synthetic outage' } } : { json: timeline }) })
  await page.goto(`/patient/episodes/${EPISODE}`)
  await expect(page.getByRole('region', { name: 'What you told your doctor' }).getByText('Synthetic headache since Monday')).toBeVisible()
  const history = page.getByRole('region', { name: 'What has happened so far' })
  await expect(history.getByRole('alert')).toContainText('The history could not be loaded.')
  await history.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(history.getByText('Intake sent to your doctor', { exact: true })).toBeVisible()
})

test('an episode without intake says so, and an unknown episode is reported as not found', async ({ page, context }) => {
  await prepare(context, { [base]: { json: { ...episode, status: 'care_completed' } }, [`${base}/fields`]: { json: { episode_id: EPISODE, fields: [], total_count: 0 } }, [`${base}/timeline`]: { json: { episode_id: EPISODE, events: [], total_count: 0 } } })
  await page.goto(`/patient/episodes/${EPISODE}`)
  await expect(page.getByText('Completed', { exact: true })).toBeVisible()
  await expect(page.getByText('You have not shared any intake answers for this care episode.', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Structured details' })).toHaveCount(0)
  await expect(page.getByText('Nothing has happened yet', { exact: true })).toBeVisible()
  await page.goto('/patient/episodes/99999999-9999-4999-8999-999999999999')
  await expect(page.getByRole('alert').filter({ hasText: 'This care episode was not found.' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back to appointments', exact: true })).toHaveAttribute('href', '/patient/appointments')
})

test('the appointment shows what the patient told the doctor and links to the episode', async ({ page, context }) => {
  const start = new Date(Date.now() + 2 * 86_400_000), end = new Date(start.getTime() + 30 * 60_000)
  const appointment = { id: APPOINTMENT, consultation_id: null, episode_id: EPISODE, provider_id: 'p1', provider_name: 'Dr. Synthetic Doctor', specialty: 'Allgemeinmedizin', start_at: start.toISOString(), end_at: end.toISOString(), time_zone: 'Europe/Berlin', status: 'BOOKED' }
  await prepare(context, { [`/api/v1/patient/appointments/${APPOINTMENT}`]: { json: appointment }, [`${base}/intake`]: { json: intake } })
  await presetTheme(context, 'light')
  await page.goto(`/patient/appointment-details?appointmentId=${APPOINTMENT}`)
  await expect(page.getByRole('heading', { name: 'What you told your doctor', exact: true })).toBeVisible()
  await expect(page.getByText('Your doctor reads these answers before the appointment.', { exact: true })).toBeVisible()
  await expect(page.locator('dt', { hasText: 'Main concern' }).locator('xpath=following-sibling::dd[1]')).toHaveText('Synthetic headache since Monday')
  await expect(page.getByRole('link', { name: 'View your care episode', exact: true })).toHaveAttribute('href', `/patient/episodes/${EPISODE}`)
  await expectNoSeriousA11yIssues(page, 'light')
})

test('an appointment without saved intake shows no empty intake section', async ({ page, context }) => {
  const start = new Date(Date.now() + 2 * 86_400_000), end = new Date(start.getTime() + 30 * 60_000)
  const calls = await prepare(context, { [`/api/v1/patient/appointments/${APPOINTMENT}`]: { json: { id: APPOINTMENT, consultation_id: null, episode_id: EPISODE, provider_id: 'p1', provider_name: 'Dr. Synthetic Doctor', specialty: null, start_at: start.toISOString(), end_at: end.toISOString(), time_zone: 'Europe/Berlin', status: 'BOOKED' } } })
  await page.goto(`/patient/appointment-details?appointmentId=${APPOINTMENT}`)
  await expect(page.getByText('Prepare for your consultation', { exact: false }).first()).toBeVisible()
  await expect.poll(() => calls.includes(`${base}/intake`)).toBe(true)
  await expect(page.getByRole('heading', { name: 'What you told your doctor' })).toHaveCount(0)
})

test('the booking intake form speaks German and names the doctor once', async ({ page, context, baseURL }) => {
  await prepare(context, {
    '/api/v1/patient/doctors/synthetic-doctor': { json: { id: 'synthetic-doctor', name: 'Dr. Synthetic Clinician', insurance: [], languages: [], services: [] } },
    '/api/v1/patient/settings': { json: { first_name: 'Synthetic', last_name: 'Patient', emergency_contacts: [], insurance: { insurance_type: 'GKV', insurance_provider_name: 'Synthetic Kasse' } } },
  })
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await page.goto('/patient/consultation-booking/intake?physicianId=synthetic-doctor&service=video')
  await expect(page.getByText('damit sich Dr. Synthetic Clinician auf Ihren Termin vorbereiten kann', { exact: false })).toBeVisible()
  await expect(page.getByText('Dr. Dr.')).toHaveCount(0)
  await expect(page.getByText('Gesetzliche Krankenversicherung (GKV) · Synthetic Kasse.', { exact: false })).toBeVisible()
  await page.locator('#clinical-intake-form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  const summary = page.locator('[data-validation-summary]')
  await expect(summary).toContainText('Beschreiben Sie den Hauptgrund für Ihren Termin.')
  await expect(summary).toContainText('Bestätigen Sie die erforderliche Einwilligung zur Datenverarbeitung')
  await expect(summary).not.toContainText('Describe the main reason')
})
