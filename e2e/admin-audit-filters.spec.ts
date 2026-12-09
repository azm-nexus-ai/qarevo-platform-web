import { expect, test, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * The admin action log filters by the exact codes the API stores, shows each code as words in the
 * page language, and reads the API's zone-less UTC times as UTC. The browser runs on Berlin time, where
 * reading them as local time put every entry two hours early in summer. Synthetic data only.
 */
test.use({ timezoneId: 'Europe/Berlin' })

const ENTRIES = [
  { id: 'synthetic-audit-0001', admin_user_id: 'synthetic-owner', action: 'APPROVE_DOCTOR', target_type: 'PROVIDER', target_id: '11111111-1111-4111-8111-111111111111', created_at: '2030-07-08T09:00:00', changes: {} },
  { id: 'synthetic-audit-0002', admin_user_id: 'synthetic-owner', action: 'SUSPEND_ACCOUNT', target_type: 'USER', target_id: '22222222-2222-4222-8222-222222222222', created_at: '2030-07-08T10:30:00', changes: {} },
  { id: 'synthetic-audit-0003', admin_user_id: 'synthetic-owner', action: 'SOMETHING_NEW', target_type: 'SOMETHING_ELSE', created_at: '2030-07-08T11:00:00', changes: {} },
]

async function prepare(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'admin')
  const queries: URLSearchParams[] = []
  await context.route('**/api/v1/**', route => {
    const url = new URL(route.request().url()), path = url.pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/audit-logs/summary/actions')) return route.fulfill({ json: { actions: [{ action: 'APPROVE_DOCTOR', count: 2 }, { action: 'SUSPEND_ACCOUNT', count: 1 }, { action: 'SOMETHING_NEW', count: 1 }] } })
    if (path === '/api/v1/admin/audit-logs') {
      queries.push(url.searchParams)
      // Like the API: exact, case-sensitive matches.
      const action = url.searchParams.get('action'), target = url.searchParams.get('target_type')
      const logs = ENTRIES.filter(entry => (!action || entry.action === action) && (!target || entry.target_type === target))
      return route.fulfill({ json: { total: logs.length, limit: 50, offset: 0, logs } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return queries
}

test('filters send the stored codes and entries read as words on the Berlin clock', async ({ page, context }) => {
  const queries = await prepare(context)
  await page.goto('/admin/audit')
  const list = page.getByRole('main')
  await expect(list.getByText('Physician approved', { exact: true })).toBeVisible()
  await expect(list.getByText('Code APPROVE_DOCTOR', { exact: true })).toBeVisible()
  await expect(list.getByText('Target: Physician #11111111', { exact: true })).toBeVisible()
  // 09:00 UTC is 11:00 in Berlin in July.
  await expect(list.locator('time[datetime="2030-07-08T09:00:00.000Z"]')).toHaveText('8 Jul 2030, 11:00')
  // A code this web does not know yet is shown as it is, never hidden.
  await expect(list.getByText('SOMETHING_NEW', { exact: true }).first()).toBeVisible()
  await expect(list.getByText('Target: SOMETHING_ELSE', { exact: true })).toBeVisible()
  await expect(list.getByText('Physician approved: 2', { exact: true })).toBeVisible()

  const action = page.getByRole('combobox', { name: 'Filter by action' })
  await expect(action.getByRole('option')).toHaveText(['All Actions', 'Account suspended (1)', 'Physician approved (2)', 'SOMETHING_NEW (1)'])
  await action.selectOption({ label: 'Physician approved (2)' })
  await expect.poll(() => queries.at(-1)?.get('action')).toBe('APPROVE_DOCTOR')
  await expect(list.getByText('Account suspended', { exact: true })).toHaveCount(0)
  await expect(action).toBeVisible()
  await expect(action).toHaveValue('APPROVE_DOCTOR')

  await action.selectOption('')
  const target = page.getByRole('combobox', { name: 'Filter by target' })
  await target.selectOption({ label: 'Account' })
  await expect.poll(() => queries.at(-1)?.get('target_type')).toBe('USER')
  await expect(list.getByText('Account suspended', { exact: true })).toBeVisible()
  await expect(list.getByText('Physician approved', { exact: true })).toHaveCount(0)

  // One Berlin day, both ends included: from its midnight to its last second, in stored UTC.
  await page.getByLabel('From', { exact: true }).fill('2030-07-10')
  await page.getByLabel('To', { exact: true }).fill('2030-07-10')
  await expect.poll(() => [queries.at(-1)?.get('date_from'), queries.at(-1)?.get('date_to')]).toEqual(['2030-07-09T22:00:00', '2030-07-10T21:59:59'])
})

test('in German the action log reads in German and passes axe at 320 px in the dark theme', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await presetTheme(context, 'dark')
  await prepare(context)
  await page.setViewportSize({ width: 320, height: 900 })
  await page.goto('/admin/audit')
  const list = page.getByRole('main')
  await expect(list.getByText('Ärztin/Arzt freigegeben', { exact: true })).toBeVisible()
  await expect(list.getByText('Ziel: Ärztin/Arzt #11111111', { exact: true })).toBeVisible()
  await expect(list.locator('time[datetime="2030-07-08T09:00:00.000Z"]')).toHaveText('08.07.2030, 11:00')
  await expect(page.getByRole('combobox', { name: 'Nach Aktion filtern' }).getByRole('option', { name: 'Konto gesperrt (1)' })).toBeAttached()
  await expect(list.getByText('APPROVE_DOCTOR', { exact: true })).toHaveCount(0)
  await expectNoSeriousA11yIssues(page, 'dark')
})
