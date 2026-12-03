import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'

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
