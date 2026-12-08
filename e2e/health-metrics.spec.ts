import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * Patients record home readings in their language: values are checked for format (not judged
 * clinically), the time is sent as a real instant, type and time stay fixed when editing, and
 * deleting asks first. Synthetic data only.
 */
type Metric = { id: string; metric_type: string; value: string; unit: string; recorded_at: string; notes?: string | null; created_at: string; updated_at: string }
const metric = (id: string, metric_type: string, value: string, unit: string, recorded_at: string, notes: string | null = null): Metric =>
  ({ id, metric_type, value, unit, recorded_at, notes, created_at: recorded_at, updated_at: recorded_at })

async function prepare(context: BrowserContext, initial: Metric[], options: { failFirstRead?: boolean } = {}) {
  const identity = await seedPortalSession(context, 'patient')
  const state = { metrics: [...initial], reads: 0, created: [] as Record<string, unknown>[], updated: [] as Record<string, unknown>[], deleted: [] as string[] }
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/patient/settings')) return route.fulfill({ json: { first_name: 'Synthetic', last_name: 'Patient' } })
    if (path === '/api/v1/patient/health-metrics' && request.method() === 'GET') {
      state.reads += 1
      if (options.failFirstRead && state.reads === 1) return route.fulfill({ status: 503, json: { detail: 'Synthetic outage.' } })
      return route.fulfill({ json: [...state.metrics].sort((a, b) => b.recorded_at.localeCompare(a.recorded_at)) })
    }
    if (path === '/api/v1/patient/health-metrics' && request.method() === 'POST') {
      const body = request.postDataJSON()
      state.created.push(body)
      const saved = metric(`m${state.metrics.length + 1}`, body.metric_type, body.value, body.unit, body.recorded_at, body.notes ?? null)
      state.metrics.push(saved)
      return route.fulfill({ json: saved })
    }
    const one = /^\/api\/v1\/patient\/health-metrics\/([^/]+)$/.exec(path)
    if (one && request.method() === 'PATCH') {
      const body = request.postDataJSON()
      state.updated.push(body)
      state.metrics = state.metrics.map(item => item.id === one[1] ? { ...item, ...body } : item)
      return route.fulfill({ json: state.metrics.find(item => item.id === one[1]) })
    }
    if (one && request.method() === 'DELETE') {
      state.deleted.push(one[1])
      state.metrics = state.metrics.filter(item => item.id !== one[1])
      return route.fulfill({ json: { message: 'Health metric deleted successfully' } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return state
}

const readings = [
  metric('m1', 'blood_pressure', '128/82', 'mmHg', '2030-07-08T06:15:00Z', 'Synthetic note after breakfast'),
  metric('m2', 'blood_pressure', '121/79', 'mmHg', '2030-07-01T06:15:00Z'),
  metric('m3', 'temperature', '36.8', '°C', '2030-07-07T18:00:00Z'),
  metric('m4', 'respiratory_rate', '16', '/min', '2030-07-06T18:00:00Z'),
]

test('measurements show the latest reading per type and the full history', async ({ page, context }) => {
  await presetTheme(context, 'dark')
  await prepare(context, readings)
  await page.goto('/patient/health-metrics')
  await expect(page.getByRole('heading', { name: 'Health measurements', level: 1 })).toBeVisible()
  await expect(page.getByText('In an emergency, call 112.', { exact: false })).toBeVisible()
  const latest = page.getByRole('region', { name: 'Latest readings' }).getByRole('listitem')
  await expect(latest).toHaveCount(3)
  await expect(latest.first()).toContainText('Blood pressure')
  await expect(latest.first()).toContainText('128/82 mmHg')
  await expect(latest.nth(2)).toContainText('Respiratory rate')
  const history = page.getByRole('region', { name: 'All measurements' }).getByRole('listitem')
  await expect(history).toHaveCount(4)
  await expect(history.first()).toContainText('Synthetic note after breakfast')
  await expect(page.getByRole('button', { name: /^Edit Blood pressure from / })).toHaveCount(2)
  await expectNoSeriousA11yIssues(page, 'dark')
})

test('adding checks the format, keeps the unit fixed and sends the reading time as an instant', async ({ page, context }) => {
  const state = await prepare(context, [])
  await page.goto('/patient/health-metrics')
  await expect(page.getByRole('heading', { name: 'No measurements yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Add measurement', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a measurement' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Type of measurement')).toBeFocused()
  await dialog.getByLabel('Reading in mmHg').fill('120')
  await dialog.getByRole('button', { name: 'Save measurement' }).click()
  await expect(dialog.getByText('Enter the blood pressure as two numbers, for example 120/80.')).toBeVisible()
  await expect(dialog.getByLabel('Reading in mmHg')).toBeFocused()
  await expect(dialog.getByLabel('Reading in mmHg')).toHaveAttribute('aria-invalid', 'true')
  await dialog.getByLabel('Type of measurement').selectOption({ label: 'Temperature' })
  await dialog.getByLabel('Reading in °C').fill('36,9')
  await dialog.getByLabel('Date and time').fill('2030-07-08T09:30')
  await dialog.getByLabel('Notes (optional)').fill('Synthetic evening reading')
  await expectNoSeriousA11yIssues(page)
  await dialog.getByRole('button', { name: 'Save measurement' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Measurement saved.' })).toBeVisible()
  const sent = state.created[0]
  expect(sent).toMatchObject({ metric_type: 'temperature', value: '36.9', unit: '°C', notes: 'Synthetic evening reading' })
  const expected = await page.evaluate(() => new Date('2030-07-08T09:30').toISOString())
  expect(sent.recorded_at).toBe(expected)
  await expect(page.getByRole('region', { name: 'All measurements' })).toContainText('36.9 °C')
  await expect(page.getByRole('button', { name: 'Add measurement', exact: true })).toBeVisible()
})

test('a reading time in the future is refused before anything is sent', async ({ page, context }) => {
  const state = await prepare(context, [])
  await page.goto('/patient/health-metrics')
  await page.getByRole('button', { name: 'Add measurement', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a measurement' })
  await dialog.getByLabel('Reading in mmHg').fill('120/80')
  await dialog.getByLabel('Date and time').fill('2099-01-01T08:00')
  await dialog.getByRole('button', { name: 'Save measurement' }).click()
  await expect(dialog.getByText('The time of the reading cannot be in the future.')).toBeVisible()
  expect(state.created).toHaveLength(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add measurement', exact: true })).toBeFocused()
})

test('editing keeps type and time, and deleting asks first', async ({ page, context }) => {
  const state = await prepare(context, readings)
  await page.goto('/patient/health-metrics')
  await page.getByRole('button', { name: /^Edit Temperature from / }).click()
  const edit = page.getByRole('dialog', { name: 'Edit measurement' })
  await expect(edit.getByLabel('Type of measurement')).toHaveCount(0)
  await expect(edit).toContainText('The type and time cannot be changed.')
  await expect(edit.getByLabel('Reading in °C')).toHaveValue('36.8')
  await edit.getByLabel('Reading in °C').fill('37.1')
  await edit.getByRole('button', { name: 'Save measurement' }).click()
  await expect(edit).toHaveCount(0)
  expect(state.updated).toEqual([{ value: '37.1', unit: '°C', notes: '' }])

  await page.getByRole('button', { name: /^Delete Respiratory rate from / }).click()
  const confirm = page.getByRole('dialog', { name: 'Delete this measurement?' })
  await expect(confirm).toContainText('Respiratory rate: 16 /min')
  await confirm.getByRole('button', { name: 'Keep it' }).click()
  await expect(confirm).toHaveCount(0)
  expect(state.deleted).toHaveLength(0)
  await page.getByRole('button', { name: /^Delete Respiratory rate from / }).click()
  await expectNoSeriousA11yIssues(page)
  await confirm.getByRole('button', { name: 'Delete measurement' }).click()
  await expect(confirm).toHaveCount(0)
  expect(state.deleted).toEqual(['m4'])
  await expect(page.getByRole('status').filter({ hasText: 'Measurement deleted.' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'All measurements' }).getByRole('listitem')).toHaveCount(3)
})

test('a failed load says so and recovers on retry', async ({ page, context }) => {
  await prepare(context, readings, { failFirstRead: true })
  await page.goto('/patient/health-metrics')
  const alert = page.getByRole('alert').filter({ hasText: 'Your measurements could not be loaded.' })
  await expect(alert).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No measurements yet' })).toHaveCount(0)
  await alert.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('region', { name: 'All measurements' }).getByRole('listitem')).toHaveCount(4)
})

test('German: labels, decimal comma, neutral label for unknown types and German validation', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await prepare(context, readings)
  await page.goto('/patient/health-metrics')
  await expect(page.getByRole('heading', { name: 'Messwerte', level: 1 })).toBeVisible()
  const latest = page.getByRole('region', { name: 'Letzte Werte' })
  await expect(latest).toContainText('36,8 °C')
  await expect(latest).toContainText('Weiterer Messwert')
  await expect(latest).not.toContainText('Respiratory')
  await page.getByRole('button', { name: 'Messwert hinzufügen', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Messwert hinzufügen' })
  await dialog.getByLabel('Art des Messwerts').selectOption({ label: 'Gewicht' })
  await expect(dialog.getByText('Eine Zahl, zum Beispiel 72,5')).toBeVisible()
  await dialog.getByLabel('Wert in kg').fill('zweiundsiebzig')
  await dialog.getByRole('button', { name: 'Messwert speichern' }).click()
  await expect(dialog.getByText('Geben Sie eine Zahl ein, zum Beispiel 72,5.')).toBeVisible()
})

test('the dashboard links to the measurements page', async ({ page, context }) => {
  const identity = await seedPortalSession(context, 'patient')
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/patient/dashboard') return route.fulfill({ json: { patient_name: 'Synthetic Patient', care_plans: [], medications: [], summary_cards: [], ai_insights: [], notifications: [], metrics: [] } })
    if (path.endsWith('/patient/settings')) return route.fulfill({ json: { first_name: 'Synthetic', last_name: 'Patient' } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  await page.goto('/patient/dashboard')
  const section = page.locator('details').filter({ has: page.getByRole('heading', { name: 'Health Metrics' }) })
  await section.locator('summary').click()
  const link = section.getByRole('link', { name: 'Record or view measurements' })
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(/\/patient\/health-metrics$/)
})
