import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * The pilot gate for administrators: each check with its status and deliverable, what is still
 * open listed first, and a plain refusal for roles that may not see it. Synthetic settings only.
 */
const readiness = {
  real_patient_data: false,
  counts: { ready: 2, missing: 2, decision: 2 },
  checks: [
    { key: 'clinical_safety', status: 'ready', deliverable: 1, facts: {} },
    { key: 'data_residency', status: 'missing', deliverable: 5, facts: { problems: ['DEPLOYMENT_DATA_REGION is not set for the API host and its database'] } },
    { key: 'legal_texts', status: 'decision', deliverable: 14, facts: { drafts: ['PLATFORM_AGREEMENT', 'PRIVACY_NOTICE'], versions: {} } },
    { key: 'file_storage', status: 'ready', deliverable: 28, facts: { region: 'eu-central-1' } },
    { key: 'video_provider', status: 'missing', deliverable: 15, facts: { provider: null } },
    { key: 'aws_access_key', status: 'decision', deliverable: 42, facts: {} },
  ],
}

async function prepare(context: BrowserContext, reply: { status?: number; json: unknown }) {
  const identity = await seedPortalSession(context, 'admin')
  const calls: string[] = []
  await context.route('**/api/v1/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/admin/pilot-readiness') { calls.push(request.headers()['x-qarevo-portal']); return route.fulfill({ status: reply.status ?? 200, json: reply.json }) }
    // The dashboard around the card: quiet synthetic figures, nothing else under test here.
    if (path.endsWith('/overview')) return route.fulfill({ json: { patients: { total: 1 }, doctors: { total: 1, verified: 1, pending_verification: 0 }, users: { total: 3 }, exceptions: { active: 0 }, generated_at: '2030-07-10T08:00:00Z' } })
    if (path.endsWith('/activity')) return route.fulfill({ json: { period_days: 7, date_from: '2030-07-03', date_to: '2030-07-10', new_patients: 1, new_doctors: 1, new_exceptions: 0 } })
    if (path.endsWith('/health')) return route.fulfill({ json: { status: 'healthy', pending_verifications: 0, critical_exceptions: 0, high_exceptions: 0, generated_at: '2030-07-10T08:00:00Z' } })
    if (path.endsWith('/doctors-summary')) return route.fulfill({ json: { total: 1, verified: 1, pending: 0, by_specialty: {} } })
    if (path.endsWith('/patients-summary')) return route.fulfill({ json: { total: 1, new_last_7_days: 1 } })
    if (path.endsWith('/workflow-delivery') || path.endsWith('/clinical-notification-delivery'))
      return route.fulfill({ json: { status: 'disabled', jobs: [], pending_count: 0, failed_count: 0, exhausted_count: 0, can_retry: false, automatic_delivery: true, limit: 25, offset: 0, total_count: 0, has_next: false, has_previous: false } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return calls
}

test('the pilot gate lists open items first with their deliverables', async ({ page, context }) => {
  const calls = await prepare(context, { json: readiness })
  await page.goto('/admin/pilot-readiness')
  await expect(page.getByRole('heading', { name: 'Pilot readiness', level: 1 })).toBeVisible()
  await expect(page.getByText('This deployment holds synthetic data only. 2 ready, 2 to complete, 2 waiting on a decision.')).toBeVisible()
  const items = page.getByRole('list', { name: 'Pilot gate' }).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) })
  await expect(items).toHaveCount(6)
  // Open items first: to complete, then decisions, then what is ready.
  await expect(items.nth(0).getByRole('heading')).toHaveText('Data stays in the EU')
  await expect(items.nth(0)).toContainText('To complete')
  await expect(items.nth(0)).toContainText('DEPLOYMENT_DATA_REGION is not set')
  await expect(items.nth(0)).toContainText('Deliverable 5')
  await expect(items.nth(2).getByRole('heading')).toHaveText('Final legal texts')
  await expect(items.nth(2)).toContainText('2 documents are drafts')
  await expect(items.nth(5).getByRole('heading')).toHaveText('Document storage')
  await expect(items.nth(5)).toContainText('Region: eu-central-1')
  expect(calls[0]).toBe('admin')
  await expect(page.getByRole('link', { name: 'Pilot Readiness' }).first()).toHaveAttribute('aria-current', 'page')
})

test('the sign-in limit and service-token checks read as plain sentences in English and German', async ({ page, context, baseURL }) => {
  const security = {
    real_patient_data: false,
    counts: { ready: 1, missing: 1, decision: 0 },
    checks: [
      { key: 'service_tokens', status: 'ready', deliverable: null, facts: {} },
      { key: 'shared_sign_in_limit', status: 'missing', deliverable: 61, facts: { store: 'memory' } },
    ],
  }
  await prepare(context, { json: security })
  await page.goto('/admin/pilot-readiness')
  const items = page.getByRole('list', { name: 'Pilot gate' }).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) })
  await expect(items.nth(0).getByRole('heading')).toHaveText('Shared sign-in limit')
  await expect(items.nth(0)).toContainText('Each API instance counts sign-in attempts on its own.')
  await expect(items.nth(0)).toContainText('Store: memory')
  await expect(items.nth(0)).toContainText('Deliverable 61')
  await expect(items.nth(1).getByRole('heading')).toHaveText('Service tokens between Qarevo services')
  await expect(items.nth(1)).toContainText('must name this API, their issuer and the patient')
  await expect(items.nth(1)).not.toContainText('Deliverable')

  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await page.reload()
  const german = page.getByRole('list', { name: 'Pilot-Freigabe' }).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) })
  await expect(german.nth(0).getByRole('heading')).toHaveText('Gemeinsames Anmelde-Limit')
  await expect(german.nth(0)).toContainText('Speicher: memory')
  await expect(german.nth(0)).toContainText('Lieferpunkt 61')
  await expect(german.nth(1).getByRole('heading')).toHaveText('Service-Tokens zwischen Qarevo-Diensten')
})

test('the signing-key and passkey checks name the setting to change in English and German', async ({ page, context, baseURL }) => {
  const keys = {
    real_patient_data: false,
    counts: { ready: 1, missing: 1, decision: 0 },
    checks: [
      { key: 'passkey_domain', status: 'ready', deliverable: null, facts: { rp_id: 'qarevo.example' } },
      { key: 'service_signing_keys', status: 'missing', deliverable: 59, facts: { legacy_allowed: true } },
    ],
  }
  await prepare(context, { json: keys })
  await page.goto('/admin/pilot-readiness')
  const items = page.getByRole('list', { name: 'Pilot gate' }).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) })
  await expect(items.nth(0).getByRole('heading')).toHaveText('Service signing keys')
  await expect(items.nth(0)).toContainText('still accepts legacy tokens signed with one shared secret')
  await expect(items.nth(0)).toContainText('JWT_ALLOW_LEGACY=false')
  await expect(items.nth(0)).toContainText('Deliverable 59')
  await expect(items.nth(1).getByRole('heading')).toHaveText('Passkey domain')
  await expect(items.nth(1)).toContainText('Domain: qarevo.example')
  await expect(items.nth(1)).not.toContainText('Deliverable')

  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await page.reload()
  const german = page.getByRole('list', { name: 'Pilot-Freigabe' }).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) })
  await expect(german.nth(0).getByRole('heading')).toHaveText('Signaturschlüssel der Dienste')
  await expect(german.nth(0)).toContainText('Lieferpunkt 59')
  await expect(german.nth(1).getByRole('heading')).toHaveText('Passkey-Domain')
  await expect(german.nth(1)).toContainText('Domain: qarevo.example')
})

test('administrators without access are told so instead of seeing an error', async ({ page, context }) => {
  await prepare(context, { status: 403, json: { detail: 'Super admin or operations admin access required' } })
  await page.goto('/admin/pilot-readiness')
  await expect(page.getByText('Only super and operations administrators can see the pilot gate.')).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: 'Super admin' })).toHaveCount(0)
})

test('the pilot gate reads in German and fits a 320px phone', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await prepare(context, { json: readiness })
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/admin/pilot-readiness')
  await expect(page.getByRole('heading', { name: 'Pilotbereitschaft', level: 1 })).toBeVisible()
  await expect(page.getByText('Lieferpunkt 42')).toBeVisible()
  await expect(page.getByText('Entscheidung nötig').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

test('the dashboard shows the pilot gate at a glance and links to the checklist', async ({ page, context }) => {
  await prepare(context, { json: readiness })
  await page.goto('/admin/dashboard')
  const card = page.getByRole('region', { name: 'Pilot gate' })
  await expect(card).toContainText('This deployment holds synthetic data only. 2 ready, 2 to complete, 2 waiting on a decision.')
  await card.getByRole('link', { name: 'Review 4 open items' }).click()
  await expect(page).toHaveURL(/\/admin\/pilot-readiness$/)
  await expect(page.getByRole('heading', { name: 'Pilot readiness', level: 1 })).toBeVisible()
})

test('the dashboard card offers the checklist once nothing is open, and stays away from roles without access', async ({ page, context }) => {
  const reply: { status?: number; json: unknown } = { json: { ...readiness, counts: { ready: 6, missing: 0, decision: 0 } } }
  await prepare(context, reply)
  await page.goto('/admin/dashboard')
  await expect(page.getByRole('region', { name: 'Pilot gate' }).getByRole('link', { name: 'Open the checklist' })).toBeVisible()
  Object.assign(reply, { status: 403, json: { detail: 'Super admin or operations admin access required' } })
  const refused = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/admin/pilot-readiness')
  await page.reload()
  expect((await refused).status()).toBe(403)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Pilot gate' })).toHaveCount(0)
  await expect(page.getByText('Super admin or operations admin')).toHaveCount(0)
})

test('an outage on the dashboard card can be retried in place', async ({ page, context }) => {
  const reply: { status?: number; json: unknown } = { status: 503, json: { detail: 'Synthetic readiness service unavailable.' } }
  await prepare(context, reply)
  await page.goto('/admin/dashboard')
  const card = page.getByRole('region', { name: 'Pilot gate' })
  await expect(card.getByRole('alert')).toBeVisible()
  Object.assign(reply, { status: 200, json: readiness })
  await card.getByRole('button', { name: 'Try again' }).click()
  await expect(card.getByRole('link', { name: 'Review 4 open items' })).toBeVisible()
  await expect(card.getByRole('alert')).toHaveCount(0)
})

for (const theme of ['light', 'dark'] as const) {
  test(`the checklist and the dashboard card have no serious accessibility issues (${theme})`, async ({ page, context }) => {
    await presetTheme(context, theme)
    await prepare(context, { json: readiness })
    await page.goto('/admin/pilot-readiness')
    await expect(page.getByRole('list', { name: 'Pilot gate' }).getByRole('heading', { level: 3 })).toHaveCount(6)
    await expectNoSeriousA11yIssues(page, theme)
    await page.goto('/admin/dashboard')
    await expect(page.getByRole('link', { name: 'Review 4 open items' })).toBeVisible()
    await expectNoSeriousA11yIssues(page, theme)
  })
}
