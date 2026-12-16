import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

// Synthetic data only: no real patient, physician or visit.
const CONSULTATION = 'cccccccc-9999-4999-8999-999999999999'
const APPOINTMENT = 'eeeeeeee-7777-4777-8777-777777777777'
const FEES = `/api/v1/doctor/appointments/${APPOINTMENT}/fees`
const alerts = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)')

const CATALOG = {
  key: 'DE-GOAE-STARTER-2026-12', status: 'DRAFT_NOT_REVIEWED', point_value_cents: '5.82873',
  codes: [{ code: '1', points: 80, kind: 'PERSONAL', label_de: 'Synthetische Beratung', threshold: '2.30', maximum: '3.50', fee_at_threshold_cents: 0, excludes: [], only_with: null }],
}
const feeState = (overrides: Record<string, unknown> = {}) =>
  ({ enabled: true, eligible: true, reason: null, coverage_type: 'PKV', release_requires_review: false, selection: null, catalog: CATALOG, ...overrides })
const chosen = (status: 'DRAFT' | 'RELEASED') => ({
  status, version: 2, catalog_key: CATALOG.key, coverage_type: 'PKV', released_at: status === 'RELEASED' ? '2026-12-14T09:30:00Z' : null, total_cents: 1072,
  items: [{ code: '1', points: 80, factor: '2.30', amount_cents: 1072, justification: null, label_de: 'Synthetische Beratung' }],
})

/** A synthetic consultation workspace whose appointment answers the fee request with `fees`. */
async function workspace(context: BrowserContext, fees: { status?: number; json: unknown }, consultationStatus = 'ENDED') {
  const identity = await seedPortalSession(context, 'doctor')
  const consultation = { consultation_id: CONSULTATION, appointment_id: APPOINTMENT, patient_name: 'Synthetic Patient', patient_id: 'synthetic-patient',
    status: consultationStatus, started_at: '2026-12-14T08:00:00Z', ended_at: consultationStatus === 'ENDED' ? '2026-12-14T08:25:00Z' : null,
    scheduled_time: '2026-12-14T08:00:00Z', waiting_duration_minutes: null }
  const feeRequests: string[] = []
  await context.route('**/api/v1/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Clinician', specialty: 'General practice' } })
    if (path === FEES) { feeRequests.push(request.method()); return route.fulfill({ status: fees.status ?? 200, json: fees.json }) }
    if (path === `/api/v1/doctor/appointments/${APPOINTMENT}`) return route.fulfill({ json: { appointment_id: APPOINTMENT, patient_id: 'synthetic-patient',
      patient_name: 'Synthetic Patient', status: 'COMPLETED', start_at: '2026-12-14T08:00:00Z', end_at: '2026-12-14T08:30:00Z', created_at: '2026-12-13T08:00:00Z',
      consultation_id: CONSULTATION, episode_id: null } })
    if (path.endsWith('/clinical-record')) return route.fulfill({ json: { draft: null, published: null } })
    if (path === `/api/v1/consultations/${CONSULTATION}/attendance`) return route.fulfill({ json: { attendance: null } })
    if (path.endsWith(`/workspace/${CONSULTATION}`)) return route.fulfill({ json: { consultation, can_join_video: false } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  return feeRequests
}

const billingStep = (page: Page, name = 'Case status') => page.getByRole('list', { name }).getByRole('listitem').nth(2)

test('a release shows as done with its date and links to the fee codes', async ({ page, context }) => {
  const feeRequests = await workspace(context, { json: feeState({ selection: chosen('RELEASED') }) })
  await page.goto(`/doctor/workspace/${CONSULTATION}`)
  const step = billingStep(page)
  await expect(step).toContainText('Billing release')
  await expect(step).toContainText('Fee codes released for invoicing on 14 Dec 2026')
  await expect(step).toContainText('✓')
  await expect(step).not.toHaveAttribute('aria-current', 'step')
  await step.getByRole('link', { name: 'Open fee codes' }).click()
  await expect(page).toHaveURL(new RegExp(`/doctor/appointments/${APPOINTMENT}#fee-codes$`))
  await expect(page.getByRole('region', { name: 'Fee codes (GOÄ)' })).toBeInViewport()
  expect(new Set(feeRequests)).toEqual(new Set(['GET']))
})

const CASES: Array<{ name: string; fees: { status?: number; json: unknown }; consultation?: string; text: string; current: boolean; link: boolean }> = [
  { name: 'an API without fee codes', fees: { status: 404, json: { detail: 'Not Found' } }, text: 'Not available yet', current: false, link: false },
  { name: 'fee codes switched off', fees: { json: { enabled: false } }, text: 'Not available yet', current: false, link: false },
  { name: 'a failed check', fees: { status: 503, json: { detail: 'Synthetic outage' } }, text: 'Could not be checked', current: false, link: false },
  { name: 'a statutory visit', fees: { json: feeState({ eligible: false, reason: 'STATUTORY', coverage_type: 'GKV' }) }, text: 'Statutory insurance: no GOÄ codes here', current: false, link: false },
  { name: 'a visit not yet started', fees: { json: feeState({ eligible: false, reason: 'NOT_STARTED' }) }, consultation: 'SCHEDULED', text: 'Possible once the appointment has started', current: false, link: false },
  { name: 'no codes after the visit', fees: { json: feeState() }, text: 'No fee codes chosen yet', current: true, link: true },
  { name: 'no codes during the visit', fees: { json: feeState() }, consultation: 'STARTED', text: 'No fee codes chosen yet', current: false, link: true },
  { name: 'a saved draft', fees: { json: feeState({ selection: chosen('DRAFT') }) }, text: 'Fee codes saved, not yet released', current: true, link: true },
]

for (const item of CASES) {
  test(`the billing step reads right for ${item.name}`, async ({ page, context }) => {
    await workspace(context, item.fees, item.consultation)
    await page.goto(`/doctor/workspace/${CONSULTATION}`)
    const step = billingStep(page)
    await expect(step).toContainText(item.text)
    if (item.current) await expect(step).toHaveAttribute('aria-current', 'step')
    else await expect(step).not.toHaveAttribute('aria-current', 'step')
    await expect(step.getByRole('link', { name: 'Open fee codes' })).toHaveCount(item.link ? 1 : 0)
    await expect(alerts(page)).toHaveCount(0)
  })
}

test.describe('in German', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`the billing step reads in German (${theme})`, async ({ page, context, baseURL }) => {
      await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
      await presetTheme(context, theme)
      await workspace(context, { json: feeState({ selection: chosen(theme === 'light' ? 'RELEASED' : 'DRAFT') }) })
      await page.goto(`/doctor/workspace/${CONSULTATION}`)
      const step = billingStep(page, 'Fallstatus')
      await expect(step).toContainText('Abrechnungsfreigabe')
      await expect(step).toContainText(theme === 'light' ? 'Gebührenziffern am 14.12.2026 zur Abrechnung freigegeben' : 'Gebührenziffern gespeichert, noch nicht freigegeben')
      await expect(step.getByRole('link', { name: 'Gebührenziffern öffnen' })).toBeVisible()
      await expectNoSeriousA11yIssues(page, theme)
    })
  }
})
