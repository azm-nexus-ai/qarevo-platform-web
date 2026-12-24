import { expect, test, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'

const CONSULTATION = '66666666-6666-4666-8666-666666666666'

async function doctorWorkspace(context: BrowserContext, consultations: Record<string, unknown>[], waitingCount: number) {
  const identity = await seedPortalSession(context, 'doctor')
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Clinician', specialty: 'General medicine' } })
    if (path.endsWith('/doctor/workspace')) return route.fulfill({ json: { consultations, waiting_count: waitingCount, active_consultation_count: 0,
      total_count: consultations.length, filtered_count: consultations.length, page: 1, page_size: 10, has_previous: false, has_next: false, status_options: [] } })
    if (path.endsWith('/doctor/episodes')) return route.fulfill({ json: { episodes: [], total_count: 0, filtered_count: 0, page: 1, page_size: 10, has_previous: false, has_next: false } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
}

const row = (id: string, name: string, extra: Record<string, unknown>) => ({ consultation_id: id, patient_id: `patient-${id}`, patient_name: name,
  status: 'SCHEDULED', scheduled_time: new Date().toISOString(), priority: null, ...extra })

for (const [locale, banner, waiting, due] of [
  ['en', '1 patient is in the waiting room', 'In the waiting room · 4 min', 'Due 12 min ago'],
  ['de', '1 Patient wartet im Wartezimmer', 'Im Wartezimmer · seit 4 Min.', 'Seit 12 Min. fällig'],
] as const) {
  test(`the queue shows who is in the waiting room, counted from arrival (${locale})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: locale, url: baseURL! }])
    await doctorWorkspace(context, [
      row('a', 'Synthetic Waiting', { queue_state: 'WAITING', waiting_duration_minutes: 4, checked_in_at: new Date().toISOString() }),
      row('b', 'Synthetic Late', { queue_state: 'DUE', waiting_duration_minutes: 12 }),
    ], 1)
    await page.goto('/doctor/workspace')
    await expect(page.getByRole('status').filter({ hasText: banner })).toBeVisible()
    await expect(page.getByRole('button', { name: /Synthetic Waiting/ })).toContainText(waiting)
    await expect(page.getByRole('button', { name: /Synthetic Late/ })).toContainText(due)
  })
}

test('no waiting banner when nobody has checked in', async ({ page, context }) => {
  await doctorWorkspace(context, [row('c', 'Synthetic Upcoming', { queue_state: 'UPCOMING', waiting_duration_minutes: null })], 0)
  await page.goto('/doctor/workspace')
  await expect(page.getByRole('button', { name: /Synthetic Upcoming/ })).toBeVisible()
  await expect(page.getByText(/in the waiting room/)).toHaveCount(0)
})

test('the patient video room checks in once and says the clinician knows', async ({ page, context }) => {
  const identity = await seedPortalSession(context, 'patient')
  const checkIns: string[] = []
  const now = new Date()
  await context.route('**/api/v1/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === `/api/v1/consultations/${CONSULTATION}/check-in` && request.method() === 'POST') {
      checkIns.push(path)
      return route.fulfill({ json: { checked_in_at: now.toISOString(), opens_at: null, status: 'SCHEDULED' } })
    }
    if (path === `/api/v1/consultations/${CONSULTATION}`) return route.fulfill({ json: { consultation_id: CONSULTATION, status: 'SCHEDULED',
      scheduled_at: new Date(now.getTime() + 5 * 60_000).toISOString(), provider_names: ['Dr. Synthetic Doctor'] } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  await page.goto(`/patient/video-consultation/waiting-room?consultationId=${CONSULTATION}`)
  await expect(page.getByText('Your clinician has been told you are here', { exact: false })).toBeVisible()
  await page.waitForTimeout(500)
  expect(checkIns).toHaveLength(1)
})

test('before the room opens the patient is told when, and nothing is recorded', async ({ page, context }) => {
  const identity = await seedPortalSession(context, 'patient')
  const opens = new Date(Date.now() + 2 * 3_600_000)
  await context.route('**/api/v1/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/check-in')) return route.fulfill({ json: { checked_in_at: null, opens_at: opens.toISOString(), status: 'SCHEDULED' } })
    if (path === `/api/v1/consultations/${CONSULTATION}`) return route.fulfill({ json: { consultation_id: CONSULTATION, status: 'SCHEDULED',
      scheduled_at: new Date(opens.getTime() + 30 * 60_000).toISOString(), provider_names: ['Dr. Synthetic Doctor'] } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  await page.goto(`/patient/video-consultation/waiting-room?consultationId=${CONSULTATION}`)
  await expect(page.getByText('The waiting room opens at', { exact: false })).toBeVisible()
})

test('clinical drafts save themselves after a pause and keep text typed while saving', async ({ page, context }) => {
  const identity = await seedPortalSession(context, 'doctor', { user_id: 'synthetic-role-owner' })
  const saves: string[] = []
  let draft: Record<string, unknown> | null = null
  const consultation = { consultation_id: CONSULTATION, patient_name: 'Synthetic autosave patient', patient_id: 'synthetic-patient',
    status: 'STARTED', started_at: '2030-07-10T07:00:00Z', scheduled_time: '2030-07-10T07:00:00Z', waiting_duration_minutes: null }
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/clinical-record') && request.method() === 'PUT') {
      const body = request.postDataJSON()
      saves.push(body.summary)
      if (saves.length === 1) await new Promise(resolve => setTimeout(resolve, 1500))
      draft = { ...body, id: '77777777-7777-4777-8777-777777777777', episode_id: '88888888-8888-4888-8888-888888888888', revision: 1, version: saves.length, published_at: null,
        approved_by: null, updated_at: new Date().toISOString() }
      return route.fulfill({ json: draft })
    }
    if (path.endsWith('/clinical-record')) return route.fulfill({ json: { draft, published: null } })
    if (path.endsWith(`/workspace/${CONSULTATION}`)) return route.fulfill({ json: { consultation, can_join_video: false } })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Doctor', specialty: 'General Medicine' } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  await page.goto(`/doctor/workspace/${CONSULTATION}`)
  const caseStatus = page.getByRole('list', { name: 'Case status' })
  await expect(caseStatus.getByRole('listitem')).toHaveCount(3)
  await expect(caseStatus).toContainText('In progress')
  await expect(caseStatus).toContainText('Not started')
  await expect(caseStatus).toContainText('Not available yet')
  const summary = page.locator('#record-summary')
  await summary.fill('Synthetic first part')
  await expect(page.getByText('Saving draft…')).toBeVisible({ timeout: 8000 })
  await summary.pressSequentially(' and more', { delay: 20 })   // typed while the first save is in flight
  await expect(summary).toHaveValue('Synthetic first part and more')
  await expect.poll(() => saves, { timeout: 12_000 }).toEqual(['Synthetic first part', 'Synthetic first part and more'])
  await expect(page.getByText(/Draft saved at/)).toBeVisible()
  await expect(summary).toHaveValue('Synthetic first part and more')
  await expect(caseStatus).toContainText('Draft saved, not yet approved')
})
