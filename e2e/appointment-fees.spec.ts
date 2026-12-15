import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

// Synthetic data only: no real patient, physician or visit.
const alerts = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)')
const ID = 'eeeeeeee-6666-4666-8666-666666666666'
const PAGE = `/doctor/appointments/${ID}`
const FEES = `/api/v1/doctor/appointments/${ID}/fees`

const entry = (code: string, points: number, label: string, extra: Record<string, unknown> = {}) =>
  ({ code, points, kind: 'PERSONAL', label_de: label, threshold: '2.30', maximum: '3.50', fee_at_threshold_cents: 0, excludes: [], only_with: null, ...extra })
const CATALOG = {
  key: 'DE-GOAE-STARTER-2026-12', status: 'DRAFT_NOT_REVIEWED', point_value_cents: '5.82873',
  codes: [entry('1', 80, 'Beratung, auch mittels Fernsprecher'), entry('3', 150, 'Eingehende Beratung, mindestens 10 Minuten', { only_with: ['5', '6', '7', '8', '800', '801'] }),
    entry('5', 80, 'Symptombezogene Untersuchung'), entry('70', 40, 'Kurze Bescheinigung oder Arbeitsunfähigkeitsbescheinigung')],
}
const POINTS: Record<string, number> = { '1': 80, '3': 150, '5': 80, '70': 40 }
const total = (panel: ReturnType<Page['getByRole']>, label: string) => panel.locator('p').filter({ hasText: new RegExp(`^${label}`) })
const cents = (points: number, factor: string) => Math.round(points * 5.82873 * Number(factor))

type Item = { code: string; factor: string; justification: string | null }
type Options = { enabled?: boolean | null; eligible?: boolean; reason?: string | null; reviewGate?: boolean }

/** A synthetic clinician appointment page whose fee API keeps one selection in memory; `enabled: null` answers 404. */
async function feeAppointment(context: BrowserContext, options: Options = {}) {
  const { enabled = true, eligible = true, reason = null, reviewGate = false } = options
  const identity = await seedPortalSession(context, 'doctor')
  const state = { selection: null as null | { status: string; version: number; items: Item[]; released_at: string | null }, writes: [] as Array<{ method: string; body: unknown; ifMatch: string | undefined }>, refuseNext: '' }
  const payload = () => {
    const selection = state.selection && {
      status: state.selection.status, version: state.selection.version, catalog_key: CATALOG.key, coverage_type: 'PKV', released_at: state.selection.released_at,
      total_cents: state.selection.items.reduce((sum, item) => sum + cents(POINTS[item.code], item.factor), 0),
      items: state.selection.items.map(item => ({ code: item.code, points: POINTS[item.code], factor: Number(item.factor).toFixed(2), amount_cents: cents(POINTS[item.code], item.factor),
        justification: item.justification, label_de: CATALOG.codes.find(code => code.code === item.code)?.label_de ?? null })),
    }
    return { enabled: true, eligible, reason, coverage_type: eligible ? 'PKV' : 'GKV', catalog: CATALOG, release_requires_review: reviewGate, selection }
  }
  await context.route('**/api/v1/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method()
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Clinician', specialty: 'General practice' } })
    if (path === `/api/v1/doctor/appointments/${ID}`) return route.fulfill({ json: { appointment_id: ID, patient_id: 'synthetic-patient', patient_name: 'Synthetic Patient', status: 'COMPLETED', start_at: '2026-12-01T08:00:00Z', end_at: '2026-12-01T08:30:00Z', created_at: '2026-11-30T08:00:00Z', consultation_id: null, episode_id: null } })
    if (path === FEES || path === `${FEES}/release`) {
      if (enabled === null) return route.fulfill({ status: 404, json: { detail: 'Not Found' } })
      if (!enabled) return route.fulfill({ json: { enabled: false } })
      if (method === 'GET') return route.fulfill({ json: payload() })
      state.writes.push({ method, body: request.postDataJSON(), ifMatch: request.headers()['if-match'] })
      if (state.refuseNext) {
        const code = state.refuseNext; state.refuseNext = ''
        return route.fulfill({ status: 412, json: { detail: { error_code: code, message: 'The fee codes changed. Reload them before saving.' } } })
      }
      if (method === 'PUT') {
        const items = (request.postDataJSON() as { items: Item[] }).items
        state.selection = { status: 'DRAFT', version: (state.selection?.version ?? 0) + 1, items, released_at: null }
      } else if (state.selection) {
        state.selection = { ...state.selection, status: 'RELEASED', version: state.selection.version + 1, released_at: '2026-12-01T09:00:00Z' }
      }
      return route.fulfill({ json: payload() })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  return state
}

test('a physician saves GOÄ codes as a draft and releases them', async ({ page, context }) => {
  const state = await feeAppointment(context)
  await page.goto(PAGE)
  const panel = page.getByRole('region', { name: 'Fee codes (GOÄ)' })
  await expect(panel.getByText('not been reviewed by a billing expert', { exact: false })).toBeVisible()
  await expect(panel.getByText('No codes chosen yet.')).toBeVisible()

  await panel.getByRole('button', { name: 'Add code' }).click()
  await panel.getByLabel('Code').selectOption('3')
  await expect(panel.getByRole('listitem').first()).toContainText('€20.11')
  await panel.getByRole('button', { name: 'Add code' }).click()
  await panel.getByLabel('Code').nth(1).selectOption('70')
  await panel.getByRole('button', { name: 'Save draft' }).click()
  // Nr. 3 is only billable alone or with an examination: nothing is sent.
  await expect(panel.getByRole('alert')).toHaveText('GOÄ 3 cannot be billed together with GOÄ 70.')
  expect(state.writes).toHaveLength(0)

  await panel.getByLabel('Code').nth(1).selectOption('5')
  await panel.getByLabel('Multiplier').nth(1).fill('3.5')
  await panel.getByRole('button', { name: 'Save draft' }).click()
  await expect(panel.getByText('A multiplier above 2.30 needs a reason.')).toBeVisible()
  await expect(panel.getByLabel('Multiplier').nth(1)).not.toHaveAttribute('aria-invalid', 'true')
  await expect(panel.getByLabel('Reason the patient can follow')).toHaveAttribute('aria-invalid', 'true')
  expect(state.writes).toHaveLength(0)
  await panel.getByLabel('Reason the patient can follow').fill('Synthetic reason for a longer examination')
  await panel.getByRole('button', { name: 'Save draft' }).click()
  await expect(panel.getByRole('status')).toHaveText('Draft saved.')
  expect(state.writes[0]).toEqual({ method: 'PUT', ifMatch: undefined, body: { items: [
    { code: '3', factor: '2.30', justification: null }, { code: '5', factor: '3.50', justification: 'Synthetic reason for a longer examination' }] } })
  await expect(panel.getByText('Draft', { exact: true })).toBeVisible()
  await expect(total(panel, 'Total')).toHaveText('Total€36.43')

  // An unsaved change must be saved before releasing.
  await panel.getByLabel('Multiplier').first().fill('1.8')
  await expect(panel.getByRole('button', { name: 'Release' })).toBeDisabled()
  await expect(panel.getByText('Save your changes before releasing.')).toBeVisible()
  await panel.getByRole('button', { name: 'Save draft' }).click()
  await expect(panel.getByRole('status')).toHaveText('Draft saved.')
  expect(state.writes[1].ifMatch).toBe('"1"')

  await panel.getByRole('button', { name: 'Release' }).click()
  await expect(panel.getByText('They can no longer be changed afterwards.', { exact: false })).toBeVisible()
  await expectNoSeriousA11yIssues(page)
  await panel.getByRole('button', { name: 'Release now' }).click()
  await expect(panel.getByText('Released', { exact: true })).toBeVisible()
  expect(state.writes[2]).toEqual({ method: 'POST', ifMatch: '"2"', body: {} })
  await expect(panel.getByText('Released on 1 Dec 2026.')).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Save draft' })).toHaveCount(0)
  await expect(panel.locator('[lang="de"]', { hasText: 'Symptombezogene Untersuchung' })).toBeVisible()
  await expect(alerts(page)).toHaveCount(0)
})

test('a statutory visit explains that GOÄ does not apply and offers no editor', async ({ page, context }) => {
  await feeAppointment(context, { eligible: false, reason: 'STATUTORY' })
  await page.goto(PAGE)
  const panel = page.getByRole('region', { name: 'Fee codes (GOÄ)' })
  await expect(panel.getByText('Statutory (GKV) visit: GOÄ codes do not apply.', { exact: false })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Add code' })).toHaveCount(0)
})

test('a changed selection is explained and can be reloaded', async ({ page, context }) => {
  const state = await feeAppointment(context)
  await page.goto(PAGE)
  const panel = page.getByRole('region', { name: 'Fee codes (GOÄ)' })
  await panel.getByRole('button', { name: 'Add code' }).click()
  await panel.getByLabel('Code').selectOption('1')
  state.refuseNext = 'FEE_SELECTION_CHANGED'
  await panel.getByRole('button', { name: 'Save draft' }).click()
  await expect(panel.getByRole('alert')).toContainText('The fee codes changed. Reload them before saving.')
  await panel.getByRole('button', { name: 'Reload' }).click()
  await expect(panel.getByText('No codes chosen yet.')).toBeVisible()
})

test('with real patient data the release waits for the catalog review', async ({ page, context }) => {
  const state = await feeAppointment(context, { reviewGate: true })
  state.selection = { status: 'DRAFT', version: 1, items: [{ code: '1', factor: '2.3', justification: null }], released_at: null }
  await page.goto(PAGE)
  const panel = page.getByRole('region', { name: 'Fee codes (GOÄ)' })
  await expect(panel.getByText('Releasing is blocked here until the catalog has been reviewed.', { exact: false })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Release' })).toHaveCount(0)
})

for (const enabled of [false, null]) {
  test(`the panel is absent while the feature is ${enabled === null ? 'missing' : 'off'}`, async ({ page, context }) => {
    await feeAppointment(context, { enabled })
    await page.goto(PAGE)
    await expect(page.getByRole('heading', { name: 'Patient Information' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Fee codes (GOÄ)' })).toHaveCount(0)
    await expect(alerts(page)).toHaveCount(0)
  })
}

test.describe('in German', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`the editor reads in German with German amounts (${theme})`, async ({ page, context, baseURL }) => {
      await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
      await presetTheme(context, theme)
      const state = await feeAppointment(context)
      await page.goto(PAGE)
      const panel = page.getByRole('region', { name: 'Gebührenziffern (GOÄ)' })
      await panel.getByRole('button', { name: 'Ziffer hinzufügen' }).click()
      await panel.getByLabel('Ziffer').selectOption('1')
      await panel.getByLabel('Steigerungsfaktor').fill('3,5')
      await expect(panel.getByRole('listitem').first()).toContainText('16,32 €')
      await expect(total(panel, 'Summe')).toContainText('16,32 €')
      await panel.getByRole('button', { name: 'Entwurf speichern' }).click()
      await expect(panel.getByText('Ein Faktor über 2,30 braucht eine Begründung.')).toBeVisible()
      await panel.getByLabel('Begründung, für den Zahlungspflichtigen nachvollziehbar').fill('Synthetische Begründung')
      await panel.getByRole('button', { name: 'Entwurf speichern' }).click()
      await expect(panel.getByRole('status')).toHaveText('Entwurf gespeichert.')
      expect((state.writes[0].body as { items: Item[] }).items[0].factor).toBe('3.50')
      await expectNoSeriousA11yIssues(page, theme)
    })
  }
})
