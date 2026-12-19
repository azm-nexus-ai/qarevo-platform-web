import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'
import de from '../messages/de.json'
import en from '../messages/en.json'

const PATIENT = '11111111-1111-4111-8111-111111111111'
const ORDER = '22222222-2222-4222-8222-222222222222'
const TITLE = 'Synthetic diagnostic request'
const VERSION = 'qwv1_' + 'a'.repeat(43)
const STATUSES = ['Pending', 'Booked', 'Collected', 'Processing', 'Results Available', 'Completed']
const PRIORITIES = ['Routine', 'Urgent', 'High']

async function prepare(context: BrowserContext, legacy = false) {
  const doctor = await seedPortalSession(context, 'doctor'), patient = await seedPortalSession(context, 'patient')
  const row: Record<string, unknown> = { id: ORDER, patient_id: PATIENT, title: TITLE, status: legacy ? 'Synthetic external state' : 'Pending', priority: legacy ? 'Synthetic external priority' : 'Routine', write_version: VERSION, can_edit: true, can_delete: true, can_upload_result: true, result_file_id: null, result_review: { state: 'unavailable', file_id: null, review_id: null, reviewed_at: null, reviewer_provider_id: null, reviewer_name: null } }
  const state = { rows: legacy ? [row] : [] as Record<string, unknown>[], creates: [] as Record<string, unknown>[], updates: [] as Record<string, unknown>[] }
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method()
    expect(request.headers().authorization).toBeUndefined()
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(request.headers()['x-qarevo-portal'] === 'patient' ? patient : doctor) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Clinician' } })
    if (path.endsWith('/profile-image')) return route.fulfill({ json: { image: null } })
    if (path.endsWith('/patient/settings')) return route.fulfill({ json: { first_name: 'Synthetic', last_name: 'Patient', emergency_contacts: [] } })
    if (path.endsWith('/patient/settings/health-info')) return route.fulfill({ json: {} })
    if (path.endsWith('/doctor/patients') || path.endsWith('/doctor/patients/search')) {
      const body = path.endsWith('/search') ? request.postDataJSON() : null, size = Number(body?.page_size || url.searchParams.get('page_size') || 25)
      return route.fulfill({ json: { patients: [{ patient_id: PATIENT, name: 'Synthetic Patient' }], total_count: 1, filtered_count: 1, page: 1, page_size: size, has_next: false, has_previous: false } })
    }
    if (path.endsWith('/patient/lab-requests')) return route.fulfill({ json: { test_requests: state.rows, partner_labs: [], preparation: [], recent_uploads: [], summary: { requested_tests: state.rows.length, pending_tests: state.rows.length, completed_tests: 0 } } })
    if (path === `/api/v1/doctor/lab-orders/${PATIENT}` && method === 'GET') return route.fulfill({ json: { test_requests: state.rows } })
    if (path === '/api/v1/doctor/lab-orders' && ['POST', 'PUT'].includes(method)) {
      const body = request.postDataJSON()
      if (body.status && !STATUSES.includes(body.status) || body.priority && !PRIORITIES.includes(body.priority)) return route.fulfill({ status: 422, json: { detail: 'Synthetic service requires canonical choice values.' } })
      if (method === 'POST') { state.creates.push(body); Object.assign(row, body); state.rows = [row] }
      else { state.updates.push(body); Object.assign(row, body) }
      return route.fulfill({ json: { lab_test: row, test_requests: state.rows, ...(method === 'POST' ? { creation_receipt: { creation_id: body.creation_id, kind: 'lab_request', record_id: ORDER, replayed: false, available: true } } : {}) } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  return state
}

for (const locale of ['de', 'en'] as const) for (const theme of ['light', 'dark'] as const) for (const width of [320, 1280]) {
  test(`lab choices: ${locale} ${theme} ${width} preserve wire values through the physician and patient journey`, async ({ page, context, baseURL }) => {
    const c = (locale === 'de' ? de : en).doctorLabOrders
    await context.addCookies([{ name: 'qarevo_locale', value: locale, url: baseURL! }])
    await presetTheme(context, theme); await page.setViewportSize({ width, height: 900 })
    const state = await prepare(context)
    await page.goto('/doctor/lab-orders'); await page.locator('#clinical-patient-select').selectOption(PATIENT)
    await page.getByRole('button', { name: c.orderLabTest, exact: true }).click()
    await page.getByLabel(c.testTitleRequired, { exact: true }).fill(TITLE)
    const status = page.getByLabel(c.status, { exact: true }), priority = page.getByLabel(c.priority, { exact: true })
    const labels = [c.pending, c.booked, c.collected, c.processing, c.resultsAvailable, c.completed]
    for (const [index, value] of STATUSES.entries()) { await status.selectOption({ label: labels[index] }); await expect(status).toHaveValue(value) }
    for (const [index, label] of [c.routine, c.urgent, c.high].entries()) { await priority.selectOption({ label }); await expect(priority).toHaveValue(PRIORITIES[index]) }
    await status.selectOption('Processing'); await priority.selectOption('Urgent')
    await page.getByRole('button', { name: c.createRequest, exact: true }).click()
    const quick = page.getByRole('combobox', { name: c.statusFor.replace('{title}', TITLE), exact: true })
    await expect(quick).toHaveValue('Processing'); expect(state.creates[0]).toMatchObject({ patient_id: PATIENT, status: 'Processing', priority: 'Urgent' })
    await expect(quick.locator('option:checked')).toHaveText(c.processing)
    await quick.selectOption({ label: c.completed }); await expect.poll(() => state.updates.length).toBe(1)
    expect(state.updates[0].status).toBe('Completed')
    await page.getByRole('button', { name: c.edit, exact: true }).click()
    await expect(status).toHaveValue('Completed'); await expect(priority).toHaveValue('Urgent')
    await status.selectOption('Booked'); await priority.selectOption('High')
    await page.getByRole('button', { name: c.saveChanges, exact: true }).click()
    await expect.poll(() => state.updates.length).toBe(2); expect(state.updates[1]).toMatchObject({ status: 'Booked', priority: 'High' })
    await page.reload(); await page.locator('#clinical-patient-select').selectOption(PATIENT)
    await expect(quick).toHaveValue('Booked'); await expect(quick.locator('option:checked')).toHaveText(c.booked)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await expectNoSeriousA11yIssues(page, theme)
    await page.goto('/patient/lab-requests')
    await expect(page.getByRole('heading', { name: TITLE, exact: true })).toBeVisible()
    await expect(page.locator('[data-clinical-status="Booked"]')).toBeVisible()
    expect(state.creates).toHaveLength(1)
  })
}

for (const locale of ['de', 'en'] as const) test(`lab legacy choices: ${locale} preserves unknown saved values during unrelated edits`, async ({ page, context, baseURL }) => {
  const c = (locale === 'de' ? de : en).doctorLabOrders
  await context.addCookies([{ name: 'qarevo_locale', value: locale, url: baseURL! }])
  const state = await prepare(context, true)
  await page.goto('/doctor/lab-orders'); await page.locator('#clinical-patient-select').selectOption(PATIENT)
  await expect(page.getByRole('combobox', { name: c.statusFor.replace('{title}', TITLE), exact: true })).toHaveValue('Synthetic external state')
  await page.getByRole('button', { name: c.edit, exact: true }).click()
  await expect(page.getByLabel(c.status, { exact: true })).toHaveValue('Synthetic external state')
  await expect(page.getByLabel(c.priority, { exact: true })).toHaveValue('Synthetic external priority')
  await page.getByLabel(c.testTitleRequired, { exact: true }).fill('Synthetic corrected title')
  await page.getByRole('button', { name: c.saveChanges, exact: true }).click()
  await expect.poll(() => state.updates.length).toBe(1)
  expect(state.updates[0].status).toBeUndefined(); expect(state.updates[0].priority).toBeUndefined()
  expect(state.rows[0]).toMatchObject({ title: 'Synthetic corrected title', status: 'Synthetic external state', priority: 'Synthetic external priority' })
})
