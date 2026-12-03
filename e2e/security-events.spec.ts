import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`
async function prepare(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'admin')
  const control = { canView: true, fail: false, reads: [] as URL[] }
  const events = Array.from({ length: 27 }, (_, n) => ({
    id: id(n), created_at: '2030-01-01T10:00:00+00:00', event_type: n === 0 ? 'LOGIN_FAILURE' : n === 1 ? 'PRACTICE_LOGIN_SUCCESS' : 'LOGIN_SUCCESS',
    success: n !== 0, account_email: n === 0 ? null : `synthetic-${n}@example.com`, account_type: n === 1 ? 'practice' : 'admin',
    ip_address: '203.0.113.' + (n + 1), device: n === 2 ? null : 'Chrome on macOS', details: n === 3 ? { stage: 'code', mfa: 'totp' } : {},
  }))
  await context.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname
    if (path.endsWith('/browser-csrf')) return route.fallback()
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/audit-logs/security-events')) {
      control.reads.push(url)
      if (control.fail) return route.fulfill({ status: 503, json: { detail: 'Synthetic security log unavailable.' } })
      const offset = Number(url.searchParams.get('offset') || 0), outcome = url.searchParams.get('outcome')
      const matching = control.canView ? events.filter(event => !outcome || event.success === (outcome === 'success')) : []
      return route.fulfill({ json: { can_view: control.canView, events: matching.slice(offset, offset + 25), total_count: matching.length, limit: 25, offset, has_previous: offset > 0, has_next: offset + 25 < matching.length } })
    }
    if (path.includes('/audit-logs/clinical') || path.endsWith('/audit-logs/patient-documents'))
      return route.fulfill({ json: { can_view: false, events: [], total_count: 0, limit: 25, offset: 0, has_next: false, has_previous: false } })
    if (path.endsWith('/audit-logs/summary/actions')) return route.fulfill({ json: { actions: [] } })
    if (path.endsWith('/audit-logs')) return route.fulfill({ json: { logs: [], total: 0, limit: 50, offset: 0 } })
    return route.fulfill({ json: {} })
  })
  return control
}

test('owners see who signed in, from which address and device, with filters and pages', async ({ page, context }) => {
  const state = await prepare(context)
  await page.goto('/admin/audit')
  const panel = page.getByRole('region', { name: 'Sign-ins and account security', exact: true })
  const list = panel.getByRole('list', { name: 'Security events', exact: true })
  await expect(list.getByRole('listitem')).toHaveCount(25)
  const failure = list.getByRole('listitem').first()
  await expect(failure).toContainText('Sign-in failed')
  await expect(failure).toContainText('Failed')
  await expect(failure).toContainText('Unknown account')
  await expect(failure).toContainText('203.0.113.1')
  await expect(list.getByRole('listitem').nth(1)).toContainText('Practice sign-in')
  await expect(list.getByRole('listitem').nth(1)).toContainText('synthetic-1@example.com · Practice')
  await expect(list.getByRole('listitem').nth(2)).toContainText('Not recorded')
  await expect(list.getByRole('listitem').nth(3)).toContainText('Second step: totp')
  await panel.getByRole('button', { name: 'Older events', exact: true }).click()
  await expect(list.getByRole('listitem')).toHaveCount(2)
  expect(state.reads.at(-1)?.searchParams.get('offset')).toBe('25')
  await panel.getByLabel('Outcome', { exact: true }).selectOption('failure')
  await expect(panel.getByText('Showing 1 of 1', { exact: true })).toBeVisible()
  expect(state.reads.at(-1)?.searchParams.get('outcome')).toBe('failure')
  expect(state.reads.at(-1)?.searchParams.get('offset')).toBe('0')
})

test('other administrators are told the list is for owners, and an outage can be retried', async ({ page, context }) => {
  const state = await prepare(context); state.canView = false
  await page.goto('/admin/audit')
  const panel = page.getByRole('region', { name: 'Sign-ins and account security', exact: true })
  await expect(panel).toContainText('Only super and compliance administrators')
  await expect(panel.getByLabel('Outcome', { exact: true })).toHaveCount(0)
  state.canView = true; state.fail = true
  await panel.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(panel.getByRole('alert')).toContainText('Synthetic security log unavailable.')
  state.fail = false
  await panel.getByRole('button', { name: 'Retry security events', exact: true }).click()
  await expect(panel.getByRole('listitem')).toHaveCount(25)
})

test('the panel reads in German', async ({ page, context }) => {
  await prepare(context)
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: 'http://127.0.0.1:3100' }])
  await page.goto('/admin/audit')
  const panel = page.getByRole('region', { name: 'Anmeldungen und Kontosicherheit', exact: true })
  await expect(panel.getByRole('listitem').first()).toContainText('Anmeldung fehlgeschlagen')
  await expect(panel.getByRole('listitem').first()).toContainText('Unbekanntes Konto')
})

for (const theme of ['light', 'dark'] as const) {
  test(`the sign-in history has no serious accessibility issues (${theme})`, async ({ page, context }) => {
    await presetTheme(context, theme)
    await prepare(context)
    await page.goto('/admin/audit')
    await expect(page.getByRole('list', { name: 'Security events', exact: true }).getByRole('listitem')).toHaveCount(25)
    await expectNoSeriousA11yIssues(page, theme)
  })
}
