import { seedPortalSession } from './helpers/portal-session'
import { expectNoSeriousA11yIssues } from './helpers/axe'
import { test, expect, type BrowserContext } from '@playwright/test'

/*
 * The clinician's consultation page shows call attendance from the video service's events: joint time
 * (what settlement uses), each side's connected time, and whether the call has ended. Synthetic data only.
 */
const consultationId = '99999999-9999-4999-8999-999999999999'
const ended = { consultation_id: consultationId, provider: 'simulated', joint_seconds: 872, clinician_seconds: 900, patient_seconds: 875,
  first_joint_at: '2030-07-10T08:02:10Z', ended_at: '2030-07-10T08:16:45Z', final: true, event_count: 6, source: 'provider_events' }
const open = { ...ended, joint_seconds: 45, clinician_seconds: 120, patient_seconds: 45, ended_at: null, final: false, event_count: 3 }

type Answer = { status?: number; json: unknown }
async function prepare(context: BrowserContext, answers: Answer[], modality = 'VIDEO', certificates: Record<string, unknown>[] = []) {
  const identity = await seedPortalSession(context, 'doctor', { user_id: 'synthetic-clinician' })
  const state = { attendanceReads: 0 }
  await context.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname, method = route.request().method()
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ headers, json: { browser_session: identity, server_time: new Date().toISOString(), idle_expires_at: new Date(Date.now() + 900000).toISOString(), absolute_expires_at: new Date(Date.now() + 28800000).toISOString(), warning_seconds: 120, idle_timeout_seconds: 900 } })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ headers, json: { full_name: 'Synthetic Clinician', specialty: 'General Medicine' } })
    if (path.endsWith(`/workspace/${consultationId}`)) return route.fulfill({ headers, json: { consultation: { consultation_id: consultationId, patient_name: 'Synthetic Patient', status: 'COMPLETED', patient_id: 'synthetic-patient', consultation_modality: modality, scheduled_time: '2030-07-10T08:00:00Z' }, can_join_video: false, can_complete: false } })
    if (path.endsWith('/clinical-record')) return route.fulfill({ headers, json: { draft: null, published: null } })
    if (path === `/api/v1/consultations/${consultationId}/attendance`) {
      const answer = answers[Math.min(state.attendanceReads, answers.length - 1)]; state.attendanceReads += 1
      return route.fulfill({ headers: { ...headers, 'cache-control': 'no-store, private' }, status: answer.status ?? 200, json: answer.json })
    }
    if (path === `/api/v1/doctor/consultations/${consultationId}/work-certificates`) return route.fulfill({ headers, json: { certificates } })
    return route.fulfill({ headers, status: 404, json: { detail: 'No synthetic record' } })
  })
  return state
}

test('the clinician sees joint and individual call time once the call has ended', async ({ page, context }) => {
  await prepare(context, [{ json: { attendance: ended } }])
  await page.goto(`/doctor/workspace/${consultationId}`)
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'Call attendance' }) })
  await expect(card.getByText('Call ended', { exact: true })).toBeVisible()
  const terms = card.getByRole('term'), facts = card.getByRole('definition')
  await expect(terms).toHaveText(['Joint time (both connected)', 'Your connected time', 'Patient’s connected time', 'Both connected from', 'Call ended at'])
  await expect(facts.nth(0)).toHaveText('14 min 32 s')
  await expect(facts.nth(1)).toHaveText('15 min')
  await expect(facts.nth(2)).toHaveText('14 min 35 s')
  // Shown on Berlin time, day first: 08:02 UTC is 10:02 in July.
  await expect(facts.nth(3)).toHaveText(/^10\/07\/2030,? 10:02$/)
  await expect(facts.nth(4)).toHaveText(/^10\/07\/2030,? 10:16$/)
  await expect(card.getByText('Settlement uses the joint time. A call shorter than the fee schedule’s minimum is not billed.')).toBeVisible()
  await expectNoSeriousA11yIssues(page)
})

test('an open call is marked open and re-read until it ends', async ({ page, context }) => {
  const state = await prepare(context, [{ json: { attendance: open } }, { json: { attendance: ended } }])
  await page.clock.install()
  await page.goto(`/doctor/workspace/${consultationId}`)
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'Call attendance' }) })
  await expect(card.getByText('Call open', { exact: true })).toBeVisible()
  await expect(card.getByRole('definition')).toHaveText(['45 s', '2 min', '45 s', /10:02$/, 'Still open'])
  await expect(card.getByText('These figures update until the call ends. Settlement uses them only after that.')).toBeVisible()
  await page.clock.fastForward(31_000)
  await expect(card.getByText('Call ended', { exact: true })).toBeVisible()
  await expect(card.getByRole('definition').first()).toHaveText('14 min 32 s')
  const reads = state.attendanceReads
  await page.clock.fastForward(61_000)
  expect(state.attendanceReads).toBe(reads)
})

test('nothing recorded yet, a failed read with retry, and no card for an in-person consultation', async ({ page, context }) => {
  await prepare(context, [{ json: { attendance: null } }])
  await page.goto(`/doctor/workspace/${consultationId}`)
  await expect(page.getByText('No attendance recorded yet. It appears once the video service reports that someone joined the call.')).toBeVisible()

  await page.unrouteAll({ behavior: 'ignoreErrors' }); await context.unrouteAll({ behavior: 'ignoreErrors' })
  await prepare(context, [{ status: 503, json: { detail: 'Synthetic outage' } }, { json: { attendance: ended } }])
  await page.reload()
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'Call attendance' }) })
  await expect(card.getByRole('alert')).toHaveText('Attendance could not be loaded.')
  await card.getByRole('button', { name: 'Load attendance again' }).click()
  await expect(card.getByRole('definition').first()).toHaveText('14 min 32 s')
  await expect(card.getByRole('alert')).toHaveCount(0)

  await context.unrouteAll({ behavior: 'ignoreErrors' })
  await prepare(context, [{ json: { attendance: ended } }], 'IN_PERSON')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Work certificate' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Call attendance' })).toHaveCount(0)
})

test('a malformed answer is not shown as figures', async ({ page, context }) => {
  await prepare(context, [{ json: { attendance: { ...ended, joint_seconds: -5 } } }])
  await page.goto(`/doctor/workspace/${consultationId}`)
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'Call attendance' }) })
  await expect(card.getByRole('alert')).toHaveText('Attendance could not be loaded.')
  await expect(card.getByRole('definition')).toHaveCount(0)
})

test.describe('in German', () => {
  test('attendance, certificate dates and the required marker read in German', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
    const row = { id: 'synthetic-certificate', consultation_id: consultationId, kind: 'INITIAL', start_date: '2030-07-10', end_date: '2030-07-12', issued_at: '2030-07-10T09:00:00Z', valid_for_submission: false }
    await prepare(context, [{ json: { attendance: ended } }], 'VIDEO', [row])
    await page.goto(`/doctor/workspace/${consultationId}`)
    const card = page.locator('section', { has: page.getByRole('heading', { name: 'Anwesenheit im Videoanruf' }) })
    await expect(card.getByText('Anruf beendet', { exact: true })).toBeVisible()
    await expect(card.getByRole('term').first()).toHaveText('Gemeinsame Zeit (beide verbunden)')
    await expect(card.getByRole('definition')).toHaveText(['14 Min. 32 Sek.', '15 Min.', '14 Min. 35 Sek.', /^10\.07\.2030,? 10:02$/, /^10\.07\.2030,? 10:16$/])
    await expect(page.getByLabel('Bis einschließlich (Pflichtfeld)')).toBeVisible()
    await expect(page.getByText('Erstbescheinigung: 10.07.2030 – 12.07.2030', { exact: false })).toBeVisible()
  })
})

test('certificate dates follow the English day-first format', async ({ page, context }) => {
  const row = { id: 'synthetic-certificate', consultation_id: consultationId, kind: 'FOLLOW_UP', start_date: '2030-07-10', end_date: '2030-07-12', issued_at: '2030-07-10T09:00:00Z', valid_for_submission: false }
  await prepare(context, [{ json: { attendance: null } }], 'VIDEO', [row])
  await page.goto(`/doctor/workspace/${consultationId}`)
  await expect(page.getByText('Follow-up: 10/07/2030 – 12/07/2030')).toBeVisible()
})
