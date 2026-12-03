import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { test, expect, type BrowserContext } from '@playwright/test'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/** The physician's own measures on the Outcomes page. Synthetic data only. */
const bucket = (start: string, days: number, held: number, notHeld = 0, cancelled = 0) => ({ start, days, held, not_held: notHeld, cancelled })
const MONTH = {
  days: 30, since: '2030-07-01T22:00:00+00:00', until: '2030-07-31T10:00:00+00:00', time_zone: 'Europe/Berlin',
  visits: { held: 12, to_document: 2, not_held: 3, cancelled: 1, open: 0 },
  punctuality: { measured: 14, on_time: 11, on_time_minutes: 5, median_start_delay_minutes: 3 },
  documentation: { measured: 12, within_24_hours: 10, median_minutes_after_end: 95 },
  series: [bucket('2030-07-02', 7, 2, 1), bucket('2030-07-09', 7, 4), bucket('2030-07-16', 7, 1, 1, 1), bucket('2030-07-23', 7, 5, 1), bucket('2030-07-30', 2, 0)],
  patient_identity_visible: false,
}
const WEEK = {
  ...MONTH, days: 7, visits: { held: 4, to_document: 0, not_held: 1, cancelled: 0, open: 1 },
  punctuality: { measured: 0, on_time: 0, on_time_minutes: 5, median_start_delay_minutes: null },
  series: ['25', '26', '27', '28', '29', '30', '31'].map((day, index) => bucket(`2030-07-${day}`, 1, index % 3, index === 2 ? 1 : 0)),
}
const QUARTER = { ...MONTH, days: 90, series: Array.from({ length: 13 }, (_, index) => bucket(`2030-05-${String(index + 1).padStart(2, '0')}`, index === 12 ? 6 : 7, index)) }

async function prepare(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'doctor', { user_id: 'synthetic-clinician' })
  const state = { requests: [] as string[], weekReady: Promise.resolve(), failQuarter: 0 }
  await context.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname, method = route.request().method()
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ headers, json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ headers, json: { full_name: 'Synthetic Clinician', specialty: 'General Medicine' } })
    if (path === '/api/v1/doctor/outcomes') {
      const days = url.searchParams.get('days') ?? ''
      state.requests.push(days)
      if (days === '7') { await state.weekReady; return route.fulfill({ headers, json: WEEK }) }
      if (days === '90') {
        if (state.failQuarter > 0) { state.failQuarter--; return route.fulfill({ headers, status: 503, json: { detail: 'Synthetic measures unavailable' } }) }
        return route.fulfill({ headers, json: QUARTER })
      }
      return route.fulfill({ headers, json: MONTH })
    }
    return route.fulfill({ headers, status: 404, json: { detail: 'No synthetic record' } })
  })
  return state
}

test('the physician reads visits, punctuality and documentation for the last 30 days', async ({ page, context }) => {
  const state = await prepare(context)
  await page.goto('/doctor/outcomes')
  await expect(page.getByRole('heading', { name: 'Outcomes', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true')
  expect(state.requests).toEqual(['30'])
  const visits = page.getByRole('region', { name: 'Visits', exact: true })
  await expect(visits.getByRole('listitem').filter({ hasText: 'Visits held' })).toContainText('12')
  const toDocument = visits.getByRole('listitem').filter({ hasText: 'To document' })
  await expect(toDocument).toContainText('2')
  await expect(toDocument.getByRole('link', { name: 'Open the workspace' })).toHaveAttribute('href', '/doctor/workspace')
  await expect(page.getByRole('meter', { name: 'Started on time' })).toHaveAttribute('aria-valuetext', '11 of 14')
  await expect(page.getByText('Started within 5 minutes of the booked time. Median delay: 3 min.')).toBeVisible()
  await expect(page.getByRole('meter', { name: 'Published within 24 hours' })).toHaveAttribute('aria-valuenow', '10')
  await expect(page.getByText('Median time from the end of the visit to the published record: 1 h 35 min.')).toBeVisible()
  await expect(page.getByText(/coming soon/i)).toHaveCount(0)

  const chart = page.locator('section[aria-labelledby="outcomes-chart"]')
  await expect(chart.getByRole('heading', { name: 'Visits held per week' })).toBeVisible()
  const columns = chart.getByRole('list', { name: 'Visits held per week' }).getByRole('button')
  await expect(columns).toHaveCount(5)
  await columns.nth(2).focus()
  const tooltip = chart.getByRole('tooltip')
  await expect(tooltip).toContainText('16 Jul – 22 Jul')
  await expect(tooltip).toContainText('1 not held · 1 cancelled')
  await expect(columns.nth(3)).toHaveAccessibleName('23 Jul – 29 Jul: 5 held, 1 not held, 0 cancelled')
  await chart.getByText('Show as a table').click()
  await expect(chart.getByRole('table').getByRole('row')).toHaveCount(6)
  await expect(chart.getByRole('row', { name: /30 Jul – 31 Jul/ })).toContainText('0')
})

test('changing the period keeps the figures until the new ones arrive, and a failure offers a retry', async ({ page, context }) => {
  const state = await prepare(context)
  let release = () => {}
  state.weekReady = new Promise<void>(resolve => { release = resolve })
  await page.goto('/doctor/outcomes')
  const held = page.locator('section[aria-labelledby="outcomes-visits"]').getByRole('listitem').filter({ hasText: 'Visits held' })
  await expect(held).toContainText('12')
  await page.getByRole('button', { name: 'Last 7 days' }).click()
  await expect(page.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true')
  // The previous period stays readable, dimmed and marked busy, instead of flashing empty.
  await expect(held).toContainText('12')
  await expect(page.locator('.outcomes-frame')).toHaveAttribute('aria-busy', 'true')
  release()
  await expect(held).toContainText('4')
  await expect(page.locator('.outcomes-frame')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('heading', { name: 'Visits held per day' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Visits held per day' }).getByRole('button')).toHaveCount(7)
  await expect(page.getByText('No visit was started in this period.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the workspace' })).toHaveCount(0)

  state.failQuarter = 1
  await page.getByRole('button', { name: 'Last 90 days' }).click()
  const failure = page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Retry' }) })
  await expect(failure).toContainText('Synthetic measures unavailable')
  await failure.getByRole('button', { name: 'Retry' }).click()
  await expect(failure).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Visits held per week' }).getByRole('button')).toHaveCount(13)
  expect(state.requests).toEqual(['30', '7', '90', '90'])
})

test('the Outcomes page reads in German and fits a 320px phone', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await prepare(context)
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/doctor/outcomes')
  await expect(page.getByRole('heading', { name: 'Ergebnisse', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Letzte 30 Tage' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('meter', { name: 'Pünktlich begonnen' })).toHaveAttribute('aria-valuetext', '11 von 14')
  await expect(page.getByText('Median der Zeit vom Ende des Termins bis zur veröffentlichten Dokumentation: 1 Std. 35 Min.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Durchgeführte Termine pro Woche' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

for (const theme of ['light', 'dark'] as const) {
  test(`outcomes have no serious accessibility issues (${theme})`, async ({ page, context }) => {
    await presetTheme(context, theme)
    await prepare(context)
    await page.goto('/doctor/outcomes')
    await expect(page.getByRole('meter', { name: 'Started on time' })).toBeVisible()
    await expectNoSeriousA11yIssues(page, theme)
  })
}
