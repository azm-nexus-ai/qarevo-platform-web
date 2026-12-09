import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

const APPOINTMENT = 'eeeeeeee-5555-4555-8555-555555555555'
const EPISODE = 'ffffffff-6666-4666-8666-666666666666'
const JOB = 'aaaaaaaa-7777-4777-8777-777777777777'

const episode = {
  episode_id: EPISODE, patient: { patient_id: 'synthetic-patient', name: 'Synthetic Patient' }, consultation_id: null,
  status: 'physician_review', pack_id: 'general', pack_version: '1', flow_type: 'rudimentary', matching_mode: 'patient_selects',
  verification_verified_count: 1, verification_total_count: 2, veo_ready: false, doctor_notes_present: false,
  intake_submitted_at: '2030-07-09T08:00:00Z', chief_complaint: null, latest_ai_job_id: JOB, latest_ai_job_status: 'processing',
  ai_draft_ready: false, created_at: '2030-07-09T08:00:00Z', submitted_at: '2030-07-09T08:00:00Z', expires_at: null,
}

/** A synthetic clinician whose services answer with the raw workflow codes the services really send. */
async function clinician(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'doctor', { user_id: 'synthetic-clinician' })
  await context.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Clinician', specialty: 'General practice' } })
    if (path.endsWith('/doctor/dashboard')) return route.fulfill({ json: {
      stats: { today_appointments: 1, pending_patients: 0, assigned_episodes: 1, ai_drafts_ready: 0 },
      recent_appointments: [{ appointment_id: APPOINTMENT, patient_name: 'Synthetic Patient', scheduled_time: '2030-07-10T08:00:00Z', status: 'BOOKED' }],
      recent_consultations: [],
    } })
    if (path.endsWith('/doctor/episodes')) return route.fulfill({ json: { episodes: [episode], total_count: 1, page: 1, page_size: 5, has_next: false, has_previous: false } })
    if (path.endsWith(`/doctor/episodes/${EPISODE}/clinical-context`)) return route.fulfill({ json: {
      episode: { ...episode, latest_ai_job_status: 'failed' }, intake: null, ai_available: true, ai_error: null,
      field_values: [
        { id: 'field-1', field_id: 'symptom_duration', original_value: 'Two days', verification_status: 'unverified' },
        { id: 'field-2', field_id: 'temperature', original_value: '38.1', verification_status: 'verified' },
      ],
      ai_drafts: [{ job_id: JOB, status: 'failed', draft: null }],
    } })
    if (path.endsWith(`/doctor/episodes/${EPISODE}/timeline`)) return route.fulfill({ json: { episode_id: EPISODE, total_count: 2, events: [
      { event_id: 'event-1', event_type: 'status_transition', timestamp: '2030-07-09T09:00:00Z', actor_id: 'synthetic-clinician', actor_role: 'DOCTOR', entity_type: 'episode', entity_id: EPISODE, description: 'Synthetic review started', from_status: 'ready_for_doctor', to_status: 'physician_review', reason: null, metadata: {} },
      { event_id: 'event-2', event_type: 'draft_requested', timestamp: '2030-07-09T08:30:00Z', actor_id: null, actor_role: 'platform_api', entity_type: 'draft_job', entity_id: JOB, description: 'Synthetic draft requested', from_status: null, to_status: null, reason: null, metadata: {} },
    ] } })
    if (path.endsWith('/doctor/patients')) return route.fulfill({ json: { patients: [
      { patient_id: 'synthetic-patient', name: 'Synthetic Patient', email: null, phone: null, age: 41, gender: 'female', last_visit: '2030-07-01T08:00:00Z', total_consultations: 2, status: 'active' },
      { patient_id: 'synthetic-patient-2', name: 'Synthetic Former Patient', email: null, phone: null, age: 63, gender: 'male', last_visit: null, total_consultations: 0, status: 'inactive' },
    ], total_count: 2, filtered_count: 2, page: 1, page_size: 25, has_next: false, has_previous: false } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic record' } })
  })
}

/** Workflow codes such as PHYSICIAN_REVIEW or PROCESSING must never reach the screen as they are. */
async function expectNoRawCodes(page: Page) {
  const text = await page.getByRole('main').innerText()
  expect(text).not.toMatch(/\b(PHYSICIAN[ _]REVIEW|PROCESSING|FAILED|UNVERIFIED|VERIFIED|BOOKED|STATUS[ _]TRANSITION|ACTIVE|INACTIVE)\b/)
  expect(text).not.toMatch(/physician_review|platform_api|status_transition/)
}

test('the dashboard reads appointment, episode and draft states in English words', async ({ page, context }) => {
  await clinician(context)
  await page.goto('/doctor/dashboard')
  const main = page.getByRole('main')
  await expect(main.getByText('10 Jul 2030', { exact: false }).first()).toBeVisible()
  await expect(main.getByText('Booked', { exact: true })).toBeVisible()
  await expect(main.getByText('Physician review', { exact: true })).toBeVisible()
  await expect(main.getByText('Draft in progress', { exact: true })).toBeVisible()
  await expect(main.getByText(' at ', { exact: false })).toHaveCount(0)
  await expectNoRawCodes(page)
})

test.describe('in German', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  })

  test('the dashboard shows German dates and states', async ({ page, context }) => {
    await clinician(context)
    await page.goto('/doctor/dashboard')
    const main = page.getByRole('main')
    await expect(main.getByText('10.07.2030', { exact: false }).first()).toBeVisible()
    await expect(main.getByText('Gebucht', { exact: true })).toBeVisible()
    await expect(main.getByText('Ärztliche Prüfung', { exact: true })).toBeVisible()
    await expect(main.getByText('Entwurf wird erstellt', { exact: true })).toBeVisible()
    await expectNoRawCodes(page)
    await expectNoSeriousA11yIssues(page, 'light')
  })

  test('the episode page names its state, draft, checks and actors in German at 320 px in dark mode', async ({ page, context }) => {
    await presetTheme(context, 'dark')
    await clinician(context)
    await page.setViewportSize({ width: 320, height: 900 })
    await page.goto(`/doctor/episodes/${EPISODE}`)
    const main = page.getByRole('main')
    await expect(main.getByText('Ärztliche Prüfung', { exact: true })).toBeVisible()
    await expect(main.getByText(`Entwurfsauftrag ${JOB}`, { exact: true })).toBeVisible()
    await expect(main.getByText('Entwurf fehlgeschlagen', { exact: true }).first()).toBeVisible()
    await expect(main.getByText('Nicht geprüft', { exact: true })).toBeVisible()
    await expect(main.getByText('Bestätigt', { exact: true })).toBeVisible()
    await expect(main.getByText('durch Ärztin/Arzt', { exact: true })).toBeVisible()
    await expect(main.getByText('durch das System', { exact: true })).toBeVisible()
    await expect(main.getByText('Status transition', { exact: true })).toBeVisible()
    await expectNoRawCodes(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await expectNoSeriousA11yIssues(page, 'dark')
  })

  test('the patient list shows each status as a German word', async ({ page, context }) => {
    await clinician(context)
    await page.goto('/doctor/patients')
    const main = page.getByRole('main')
    await expect(main.getByText('Synthetic Former Patient')).toBeVisible()
    await expect(main.getByText('Aktiv', { exact: true })).toBeVisible()
    await expect(main.getByText('Inaktiv', { exact: true })).toBeVisible()
    await expectNoRawCodes(page)
  })
})
