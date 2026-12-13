import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * Operational exceptions follow the API contract: upper-case statuses and severities, assignment
 * to a listed administrator (open -> in progress), resolution notes sent in the query string, and
 * closing only after resolution. Synthetic data only.
 */
const ME = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
type Exception = { id: string; type: string; severity: string; status: string; source: string; source_type: string; details: Record<string, unknown>; assigned_to: string | null; created_at: string; resolved_at: string | null }
const exception = (id: string, type: string, severity: string, status: string, extra: Partial<Exception> = {}): Exception =>
  ({ id, type, severity, status, source: 'synthetic-source', source_type: 'payment', details: {}, assigned_to: null, created_at: '2030-07-08T08:00:00Z', resolved_at: null, ...extra })

async function prepare(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'admin')
  const state = {
    items: [
      exception('aaaaaaaa-0000-4000-8000-00000000a001', 'payment_failed', 'CRITICAL', 'PENDING'),
      exception('aaaaaaaa-0000-4000-8000-00000000a002', 'notification_failed', 'MEDIUM', 'IN_PROGRESS', { assigned_to: OTHER }),
      exception('aaaaaaaa-0000-4000-8000-00000000a003', 'payment_failed', 'LOW', 'RESOLVED', { assigned_to: ME, resolved_at: '2030-07-08T09:00:00Z', details: { resolution_notes: 'Synthetic refund issued.' } }),
    ],
    listQueries: [] as string[], calls: [] as string[],
  }
  await context.route('**/api/v1/**', route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/admin/admin-users/search') return route.fulfill({ json: {
      admin_users: [
        { id: 'a1', user_id: ME, full_name: 'Synthetic Admin One', email: 'admin.one@example.test', role: 'super_admin', status: 'ACTIVE', created_at: null, last_login_at: null },
        { id: 'a2', user_id: OTHER, full_name: 'Synthetic Admin Two', email: 'admin.two@example.test', role: 'operations_admin', status: 'ACTIVE', created_at: null, last_login_at: null },
      ], total: 2, limit: 100, offset: 0, can_manage: true, current_admin_id: ME } })
    if (path === '/api/v1/admin/exceptions/stats/summary') {
      const count = (key: 'status' | 'severity', value: string) => state.items.filter(item => item[key] === value).length
      return route.fulfill({ json: { total: state.items.length,
        by_status: Object.fromEntries(['PENDING', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].map(value => [value, count('status', value)])),
        by_severity: Object.fromEntries(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(value => [value, count('severity', value)])),
        by_type: { payment_failed: 2, notification_failed: 1 } } })
    }
    if (path === '/api/v1/admin/exceptions') {
      state.listQueries.push(url.search)
      const status = url.searchParams.get('status'), severity = url.searchParams.get('severity'), type = url.searchParams.get('type')
      if ([status, severity].some(value => value && value !== value.toUpperCase())) return route.fulfill({ status: 400, json: { detail: 'Invalid exception status' } })
      const items = state.items.filter(item => (!status || item.status === status) && (!severity || item.severity === severity) && (!type || item.type === type))
      return route.fulfill({ json: { total: items.length, limit: 50, offset: 0, exceptions: items } })
    }
    const action = /^\/api\/v1\/admin\/exceptions\/([^/]+)\/(assign|resolve|close)$/.exec(path)
    if (action && request.method() === 'PUT') {
      const item = state.items.find(entry => entry.id === action[1])!
      state.calls.push(`${action[2]}${url.search}`)
      if (action[2] === 'assign') { item.assigned_to = url.searchParams.get('assigned_to'); if (item.status === 'PENDING') item.status = 'IN_PROGRESS' }
      if (action[2] === 'resolve') { item.status = 'RESOLVED'; item.resolved_at = '2030-07-08T10:00:00Z'; item.details = { resolution_notes: url.searchParams.get('resolution_notes') } }
      if (action[2] === 'close') item.status = 'CLOSED'
      return route.fulfill({ json: item })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return state
}

test('statuses, counts and filters use the API values, and actions match each status', async ({ page, context }) => {
  await presetTheme(context, 'dark')
  const state = await prepare(context)
  await page.goto('/admin/exceptions')
  await expect(page.getByRole('heading', { name: 'Operational exceptions', level: 1 })).toBeVisible()
  const summary = page.getByRole('list', { name: 'Summary' })
  await expect(summary.getByRole('listitem').filter({ hasText: 'Open' })).toContainText('1')
  await expect(summary.getByRole('listitem').filter({ hasText: 'Critical' })).toContainText('1')
  const items = page.getByRole('list', { name: 'Exceptions' }).getByRole('listitem')
  await expect(items).toHaveCount(3)
  await expect(items.nth(0)).toContainText('Open')
  await expect(items.nth(0).getByRole('button', { name: 'Assign exception 0000a001' })).toBeVisible()
  await expect(items.nth(1)).toContainText('Assigned to Synthetic Admin Two')
  await expect(items.nth(1).getByRole('button', { name: 'Reassign exception 0000a002' })).toBeVisible()
  await expect(items.nth(2)).toContainText('Synthetic refund issued.')
  await expect(items.nth(2).getByRole('button', { name: 'Close exception 0000a003' })).toBeVisible()
  await expect(items.nth(2).getByRole('button', { name: /Resolve/ })).toHaveCount(0)
  await expectNoSeriousA11yIssues(page, 'dark')

  await page.getByLabel('Status', { exact: true }).selectOption({ label: 'In progress' })
  await expect(items).toHaveCount(1)
  expect(state.listQueries.at(-1)).toContain('status=IN_PROGRESS')
  await page.getByLabel('Status', { exact: true }).selectOption({ label: 'All statuses' })
  await page.getByLabel('Type', { exact: true }).selectOption('payment_failed')
  await expect(items).toHaveCount(2)
  await page.getByLabel('Severity', { exact: true }).selectOption({ label: 'High' })
  await expect(page.getByText('No exceptions match these filters.')).toBeVisible()
})

test('assign to a listed administrator, resolve with notes, then close', async ({ page, context }) => {
  const state = await prepare(context)
  await page.goto('/admin/exceptions')
  const first = page.getByRole('list', { name: 'Exceptions' }).getByRole('listitem').first()

  await first.getByRole('button', { name: 'Assign exception 0000a001' }).click()
  const assign = page.getByRole('dialog', { name: 'Assign exception 0000a001' })
  await expect(assign.getByLabel('Administrator', { exact: true })).toHaveValue(ME)
  await expect(assign.getByLabel('Administrator', { exact: true }).locator('option', { hasText: 'Synthetic Admin One (you)' })).toHaveCount(1)
  await assign.getByLabel('Administrator', { exact: true }).selectOption({ label: 'Synthetic Admin Two' })
  await expectNoSeriousA11yIssues(page)
  await assign.getByRole('button', { name: 'Assign', exact: true }).click()
  await expect(assign).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Exception assigned to Synthetic Admin Two.' })).toBeVisible()
  expect(state.calls.at(-1)).toBe(`assign?assigned_to=${OTHER}`)
  await expect(first).toContainText('In progress')

  await first.getByRole('button', { name: 'Resolve exception 0000a001' }).click()
  const resolve = page.getByRole('dialog', { name: 'Resolve exception 0000a001' })
  await resolve.getByRole('button', { name: 'Mark as resolved' }).click()
  await expect(resolve.getByText('Describe what was done before resolving.')).toBeVisible()
  await expect(resolve.getByLabel('What was done')).toBeFocused()
  await resolve.getByLabel('What was done').fill('Synthetic gateway timeout; payment retried & confirmed.')
  await resolve.getByRole('button', { name: 'Mark as resolved' }).click()
  await expect(resolve).toHaveCount(0)
  const sent = new URLSearchParams(state.calls.at(-1)!.replace(/^resolve\?/, ''))
  expect(sent.get('resolution_notes')).toBe('Synthetic gateway timeout; payment retried & confirmed.')
  await expect(first).toContainText('Synthetic gateway timeout; payment retried & confirmed.')

  await first.getByRole('button', { name: 'Close exception 0000a001' }).click()
  const close = page.getByRole('dialog', { name: 'Close exception 0000a001?' })
  await close.getByRole('button', { name: 'Cancel' }).click()
  await expect(close).toHaveCount(0)
  await expect(first.getByRole('button', { name: 'Close exception 0000a001' })).toBeFocused()
  await first.getByRole('button', { name: 'Close exception 0000a001' }).click()
  await close.getByRole('button', { name: 'Close exception' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Exception closed.' })).toBeVisible()
  await expect(first).toContainText('Closed')
  await expect(first.getByRole('button')).toHaveCount(0)
})

test('German labels', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await prepare(context)
  await page.goto('/admin/exceptions')
  await expect(page.getByRole('heading', { name: 'Betriebsausnahmen', level: 1 })).toBeVisible()
  const items = page.getByRole('list', { name: 'Ausnahmen' }).getByRole('listitem')
  await expect(items.nth(0)).toContainText('Kritisch')
  await expect(items.nth(0)).toContainText('Offen')
  await expect(items.nth(1)).toContainText('In Bearbeitung')
  await items.nth(0).getByRole('button', { name: 'Ausnahme 0000a001 lösen' }).click()
  await expect(page.getByRole('dialog', { name: 'Ausnahme 0000a001 lösen' }).getByLabel('Was wurde getan')).toBeVisible()
})

test.describe('in Berlin', () => {
  test.use({ timezoneId: 'Europe/Berlin' })

  test('times the API sends without a zone are read as UTC', async ({ page, context }) => {
    const state = await prepare(context)
    state.items[0].created_at = '2030-07-08T08:00:00'
    state.items[2].resolved_at = '2030-07-08T09:00:00'
    await page.goto('/admin/exceptions')
    const items = page.getByRole('list', { name: 'Exceptions' }).getByRole('listitem')
    // 08:00 UTC is 10:00 in Berlin in summer; read as local time it would show 08:00.
    await expect(items.nth(0)).toContainText('8 Jul 2030, 10:00')
    await expect(items.nth(1)).toContainText('8 Jul 2030, 10:00')
    await expect(items.nth(2)).toContainText('Resolved 8 Jul 2030, 11:00')
  })
})
