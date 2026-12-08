import { test, expect } from '@playwright/test'
import { seedPortalSession, testSessionTiming, type TestPortal } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * While a page waits for its data it shows the shape of what is coming, in the theme's own colours,
 * and tells assistive technology once what it is loading. When the data (or an error) arrives the
 * placeholder goes away. Synthetic data only: every API call is held, then answered with an outage.
 */
const PAGES: { portal: TestPortal; path: string; label: string }[] = [
  { portal: 'admin', path: '/admin/dashboard', label: 'Loading admin dashboard…' },
  { portal: 'admin', path: '/admin/admin-users', label: 'Loading administrators…' },
  { portal: 'admin', path: '/admin/clinical-safety', label: 'Loading clinical safety governance…' },
  { portal: 'admin', path: '/admin/notifications', label: 'Loading…' },
  { portal: 'doctor', path: '/doctor/messages', label: 'Loading conversations…' },
  { portal: 'patient', path: '/patient/dashboard', label: 'Loading your dashboard…' },
  { portal: 'patient', path: '/patient/appointments', label: 'Loading your appointments…' },
  { portal: 'patient', path: '/patient/find-doctor', label: 'Loading doctors…' },
  { portal: 'patient', path: '/patient/messages', label: 'Loading conversations…' },
  { portal: 'patient', path: '/patient/health-metrics', label: 'Loading your measurements…' },
  { portal: 'patient', path: '/patient/lab-requests', label: 'Loading your lab requests…' },
]

for (const { portal, path, label } of PAGES) {
  test(`${path} shows the shape of its content while it loads`, async ({ page, context }) => {
    const identity = await seedPortalSession(context, portal)
    await presetTheme(context, 'dark')
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    await context.route('**/api/v1/**', async route => {
      const url = new URL(route.request().url()).pathname
      if (url.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
      if (url.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
      await held
      return route.fulfill({ status: 503, json: { detail: 'Synthetic outage.' } })
    })
    await page.goto(path)
    const busy = page.locator('[aria-busy="true"]').filter({ has: page.locator('.q-skeleton') })
    try {
      await expect(busy.getByRole('status').filter({ hasText: label })).toHaveCount(1)
      await expect(busy.locator('.q-skeleton').first()).toBeVisible()
      await expectNoSeriousA11yIssues(page, 'dark')
    } finally { release() }
    await expect(busy).toHaveCount(0)
  })
}

test('the accounts list shows placeholder rows while its count line announces the loading', async ({ page, context }) => {
  const identity = await seedPortalSession(context, 'admin')
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await context.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()).pathname
    if (url.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (url.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    await held
    return route.fulfill({ status: 503, json: { detail: 'Synthetic outage.' } })
  })
  await page.goto('/admin/accounts')
  try {
    await expect(page.getByRole('status').filter({ hasText: 'Loading accounts…' })).toHaveCount(1)
    await expect(page.locator('.q-skeleton').first()).toBeVisible()
  } finally { release() }
  await expect(page.locator('.q-skeleton')).toHaveCount(0)
})
